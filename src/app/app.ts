import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, CdkDropList } from '@angular/cdk/drag-drop';
import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { withDuisburgStarter } from './duisburg-starter';
import { Language, translator } from './i18n';
import { StreetMap } from './street-map';
import { deleteStreet, Group, GROUP_COLORS, isMapCollection, isStreetShape, isWorkspace, MapCollection, MAPS_STORAGE_KEY, orderGroups, parseHouseCount, placeStreet, SavedMap, STORAGE_KEY, Street, StreetShape, summarize, Workspace } from './workspace';

@Component({
  selector: 'app-root',
  imports: [FormsModule, NgTemplateOutlet, CdkDrag, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview, CdkDropList, StreetMap],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private static readonly preferenceKey = 'street-mapper.preferences.v1';
  private static readonly emptyWorkspace: Workspace = { streets: [], groups: [] };
  private readonly injector = inject(Injector);
  private readonly deleteDialog = viewChild.required<ElementRef<HTMLDialogElement>>('deleteDialog');
  private readonly streetListFile = viewChild<ElementRef<HTMLInputElement>>('streetListFile');
  private pendingDelete?: () => void;
  private readonly savedPreferences = this.loadPreferences();
  private searchRequest?: AbortController;
  private unreadableMaps = false;
  readonly language = signal<Language>(this.savedPreferences.language);
  readonly translate = computed(() => translator(this.language()));
  readonly storageError = signal('');
  readonly deleteMessage = signal('');
  private readonly collection = signal(this.loadMaps());
  readonly maps = computed(() => this.collection().maps);
  readonly activeMap = computed(() => this.maps().find(({ id }) => id === this.collection().activeId));
  readonly workspace = computed(() => this.activeMap()?.workspace ?? App.emptyWorkspace);
  readonly collapsed = computed(() => new Set(this.activeMap()?.collapsed));
  readonly mapEditor = signal<'create' | 'rename' | null>(null);
  readonly editingGroupId = signal<string | null>(null);
  readonly streets = computed(() => this.workspace().streets);
  readonly groups = computed(() => this.workspace().groups);
  readonly streetIndex = computed(() => new Map(this.streets().map((street) => [street.id, street])));
  readonly assignments = computed(() => new Map(this.groups().flatMap((group) =>
    group.streetIds.map((id) => [id, group] as const))));
  readonly libraryQuery = signal('');
  readonly unassignedOnly = signal(false);
  readonly libraryFiltered = computed(() => !!this.libraryQuery().trim() || this.unassignedOnly());
  readonly visibleStreets = computed(() => {
    const terms = foldSearch(this.libraryQuery()).trim().split(/\s+/).filter(Boolean);
    const assignments = this.assignments();
    return this.streets().filter((street) => {
      if (this.unassignedOnly() && assignments.has(street.id)) return false;
      const text = foldSearch(`${street.name} ${street.locality} ${street.note ?? ''} ${this.t(street.note ?? '')}`);
      return terms.every((term) => text.includes(term));
    });
  });
  readonly dropLists = computed(() => this.groups().filter(({ id }) => !this.collapsed().has(id)).map(({ id }) => id));
  readonly totals = computed(() => new Map(this.groups().map((group) =>
    [group.id, summarize(group.streetIds, this.streetIndex())] as const)));
  readonly mapStreets = computed(() => [
    ...this.streets().map((street) => {
      const group = this.assignments().get(street.id);
      return { street, color: group?.color ?? null, groupName: group?.name ?? this.t('Unassigned') };
    }),
    ...this.results().filter((street) =>
      street.id === this.selectedId() && !this.streetIndex().has(street.id))
      .map((street) => ({ street, color: null, groupName: this.t('Search preview') })),
  ]);
  readonly results = signal<StreetShape[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly focus = signal<StreetShape | null>(null);
  readonly fitAll = signal(this.streets().length ? 1 : 0);
  readonly busy = signal(false);
  readonly searchMessage = signal('');
  readonly searchError = signal('');
  readonly feedback = signal('');
  readonly fileError = signal('');
  readonly fileToolsUnavailable = signal(false);
  readonly fileStatus = signal('');
  readonly importing = signal(false);
  readonly streetImportProgress = signal<{ current: number; total: number } | null>(null);
  readonly exporting = signal(false);
  readonly mapControlsBusy = computed(() => this.importing() || this.exporting());
  readonly countErrors = signal<Record<string, string>>({});
  readonly noEntry = () => false;
  streetQuery = '';
  localityQuery = '';
  importLocality = '';
  newGroup = '';
  mapNameDraft = '';
  groupNameDraft = '';

  constructor() {
    effect(() => { document.documentElement.lang = this.language(); });
  }

  t(text: string, values?: Record<string, string | number>) {
    return this.translate()(text, values);
  }

  setLanguage(value: string) {
    if (value !== 'en' && value !== 'nl') return;
    this.language.set(value);
    this.fileError.set('');
    this.fileStatus.set('');
    this.savePreferences();
  }

  toggleGroup(id: string) {
    const collapsed = new Set(this.collapsed());
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    this.updateActiveMap({ collapsed: [...collapsed] });
  }

  openMapEditor(mode: 'create' | 'rename') {
    this.mapEditor.set(mode);
    this.mapNameDraft = mode === 'rename' ? this.activeMap()?.name ?? '' : '';
    this.focusAfterRender('map-name');
  }

  cancelMapEditor() {
    const mode = this.mapEditor();
    this.mapEditor.set(null);
    this.focusAfterRender(mode === 'rename' ? 'rename-map-button' : 'new-map-button');
  }

  saveMapName() {
    const mode = this.mapEditor();
    const name = this.mapNameDraft.trim();
    if (!mode || !name || this.mapControlsBusy()) return;
    if (mode === 'rename') {
      const map = this.activeMap();
      if (!map || (name !== map.name && !this.updateActiveMap({ name }, true))) return;
      this.cancelMapEditor();
      return;
    }
    const map: SavedMap = { id: crypto.randomUUID(), name, workspace: { streets: [], groups: [] }, collapsed: [] };
    if (!this.activateMap({ activeId: map.id, maps: [...this.maps(), map] })) return;
    this.focusAfterRender('saved-map');
    this.feedback.set(this.t('{name} created.', { name }));
  }

  switchMap(select: HTMLSelectElement) {
    const id = select.value;
    const active = this.activeMap();
    if (!active || id === active.id) return;
    if (this.mapControlsBusy() || !this.maps().some((map) => map.id === id) ||
        !this.activateMap({ ...this.collection(), activeId: id })) {
      select.value = active.id;
    }
  }

  removeMap(map: SavedMap) {
    if (this.mapControlsBusy()) return;
    this.requestDelete(this.t('Permanently delete map "{name}" and all its streets, groups and house counts?', { name: map.name }), () => {
      const maps = this.maps().filter(({ id }) => id !== map.id);
      const next = maps[0];
      if (!this.activateMap({ activeId: next?.id ?? null, maps })) return;
      this.feedback.set(this.t('{name} deleted.', { name: map.name }));
      this.focusAfterRender(next ? 'saved-map' : 'new-map-button');
    });
  }

  private activateMap(state: MapCollection) {
    if (!this.persistMaps(state)) return false;
    this.collection.set(state);
    this.mapEditor.set(null);
    this.streetQuery = '';
    this.localityQuery = '';
    this.importLocality = '';
    const streetListFile = this.streetListFile();
    if (streetListFile) streetListFile.nativeElement.value = '';
    this.newGroup = '';
    this.editingGroupId.set(null);
    this.feedback.set('');
    this.fileError.set('');
    this.fileStatus.set('');
    this.searchRequest?.abort();
    this.searchRequest = undefined;
    this.busy.set(false);
    this.results.set([]);
    this.searchError.set('');
    this.searchMessage.set('');
    this.resetMapView();
    return true;
  }

  private resetMapView() {
    this.countErrors.set({});
    this.focus.set(null);
    this.showAll();
    this.libraryQuery.set('');
    this.unassignedOnly.set(false);
  }

  private focusAfterRender(id: string) {
    afterNextRender(() => document.getElementById(id)?.focus(), { injector: this.injector });
  }

  searchErrorText() {
    return this.translateSearchError(this.searchError());
  }

  private translateSearchError(error: string) {
    const status = /^OpenStreetMap search is unavailable \(HTTP (\d+)\)\. Try again shortly\.$/.exec(error);
    return status ? this.t('OpenStreetMap search is unavailable (HTTP {status}). Try again shortly.', { status: status[1] }) : this.t(error);
  }

  async search() {
    if (this.busy()) return;
    const street = this.streetQuery.trim();
    const locality = this.localityQuery.trim();
    this.searchError.set('');
    this.searchMessage.set('');
    this.clearPreview();
    this.results.set([]);
    if (street.length < 2 || locality.length < 2) {
      this.searchError.set('Enter at least two characters for both street and municipality.');
      return;
    }
    this.busy.set(true);
    const request = new AbortController();
    this.searchRequest = request;
    try {
      const params = new URLSearchParams({ street, locality });
      const response = await fetch(`/api/streets?${params}`, { signal: request.signal });
      const data = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) {
        this.searchError.set(typeof data?.error === 'string' ? data.error : 'Search failed. Try again shortly.');
        return;
      }
      if (!Array.isArray(data?.streets) || !data.streets.every(isStreetShape)) {
        this.searchError.set('Search returned invalid street lines. Try again shortly.');
        return;
      }
      this.results.set(data.streets);
      if (!data.streets.length) {
        this.searchMessage.set('No mapped street lines found. Check the exact local spelling of the street and municipality.');
      }
    } catch (error) {
      if (request.signal.aborted) return;
      console.warn('Street search failed.', error);
      this.searchError.set('Could not reach street search. Check your connection and try again.');
    } finally {
      if (this.searchRequest === request) {
        this.searchRequest = undefined;
        this.busy.set(false);
      }
    }
  }

  addStreet(street: StreetShape) {
    if (this.streetIndex().has(street.id)) return;
    this.save({ ...this.workspace(), streets: [...this.streets(), { ...street, houses: null }] });
    this.showStreet(street);
    this.feedback.set(this.t('{name} added to the street library.', { name: street.name }));
  }

  showStreet(street: StreetShape) {
    this.selectedId.set(street.id);
    this.focus.set({ ...street });
  }

  selectOnMap(id: string) {
    this.selectedId.set(id);
  }

  showAll() {
    this.selectedId.set(null);
    this.fitAll.update((value) => value + 1);
  }

  async exportCsv() {
    const map = this.activeMap();
    if (!map) return;
    const language = this.language();
    const filename = safeFileName(map.name);
    this.fileError.set('');
    this.fileStatus.set('');
    try {
      const { exportWorkspaceCsv } = await loadFileTools(() => import('./workspace-csv'));
      download(new Blob([exportWorkspaceCsv(map.workspace, language)], { type: 'text/csv;charset=utf-8' }), `street-mapper-${filename}.csv`);
      this.fileStatus.set(this.t('Workspace CSV downloaded.'));
    } catch (error) {
      this.reportFileFailure(error, this.t('The CSV could not be exported.'));
    }
  }

  async importCsv(input: HTMLInputElement) {
    const map = this.activeMap();
    const file = input.files?.[0];
    input.value = '';
    if (!map || !file || this.importing()) return;
    this.fileError.set('');
    this.fileStatus.set('');
    this.importing.set(true);
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error('Choose a CSV smaller than 4 MB.');
      const { importWorkspaceCsv } = await loadFileTools(() => import('./workspace-csv'));
      const state = importWorkspaceCsv(await file.text(), this.language());
      const summary = this.t('{streets} and {groups}', {
        streets: `${state.streets.length} ${this.t(state.streets.length === 1 ? 'street' : 'streets')}`,
        groups: `${state.groups.length} ${this.t(state.groups.length === 1 ? 'group' : 'groups')}`,
      });
      if (!window.confirm(this.t('Import {summary}? This replaces only the selected map, "{name}". Export a CSV first if you want a backup.', {
        summary, name: map.name,
      }))) return;
      if (!this.updateActiveMap({ workspace: state, collapsed: [] }, true)) {
        throw new Error('The import could not be saved. Free up browser storage and try again. Your workspace was not changed.');
      }

      this.editingGroupId.set(null);
      this.resetMapView();
      this.fileStatus.set(this.t('Imported {summary}.', { summary }));
    } catch (error) {
      this.reportFileFailure(error, this.t(error instanceof Error ? error.message : 'The CSV could not be imported.'));
    } finally {
      this.importing.set(false);
    }
  }

  async importStreetList(input: HTMLInputElement) {
    const file = input.files?.[0];
    const defaultMunicipality = this.importLocality;
    const map = this.activeMap();
    if (!map || this.mapControlsBusy()) return;
    this.fileError.set('');
    this.fileStatus.set('');
    if (!file) {
      this.fileError.set(this.t('Choose a street list CSV file.'));
      return;
    }
    this.importing.set(true);
    const t = this.translate();
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error(t('Choose a CSV smaller than 4 MB.'));
      const { parseStreetList, resolveStreetList, mergeStreetList } = await loadFileTools(() => import('./street-list-csv'));
      const rows = parseStreetList(await file.text(), t, defaultMunicipality);
      const resolved = await resolveStreetList(rows, map.workspace, t,
        (current) => this.streetImportProgress.set({ current, total: rows.length }),
        async (street, locality) => {
          const params = new URLSearchParams({ street, locality });
          const response = await fetch(`/api/streets?${params}`);
          const data = await response.json();
          if (!response.ok) throw new Error(typeof data?.error === 'string'
            ? this.translateSearchError(data.error) : t('Search failed. Try again shortly.'));
          if (!Array.isArray(data?.streets) || !data.streets.every(isStreetShape)) {
            throw new Error(t('Search returned invalid street lines. Try again shortly.'));
          }
          return data.streets;
        });
      if (this.workspace() !== map.workspace) {
        throw new Error(t('The map changed during lookup. Import the file again to use the latest data.'));
      }
      if (!this.updateActiveMap({ workspace: mergeStreetList(map.workspace, resolved, t) }, true)) {
        throw new Error(t('The import could not be saved. Free up browser storage and try again. Your workspace was not changed.'));
      }
      input.value = '';
      this.resetMapView();
      this.fileStatus.set(t(rows.length === 1 ? 'Imported 1 street into {name}.' : 'Imported {count} streets into {name}.', {
        count: rows.length, name: map.name,
      }));
    } catch (error) {
      this.reportFileFailure(error, error instanceof Error ? error.message : t('The CSV could not be imported.'));
    } finally {
      this.streetImportProgress.set(null);
      this.importing.set(false);
    }
  }

  async exportMap(group?: Group, pdf = false) {
    const map = this.activeMap();
    if (!map || this.exporting()) return;
    this.exporting.set(true);
    this.fileError.set('');
    this.fileStatus.set('');
    try {
      const language = this.language();
      const t = translator(language);
      const { mapPng, renderMap } = await loadFileTools(() => import('./map-export'));
      const index = this.streetIndex();
      const streets = group
        ? group.streetIds.map((id) => index.get(id)).filter((street): street is Street => !!street)
        : this.streets();
      const assignments = this.assignments();
      const title = group?.name ?? map.name;
      const canvas = await renderMap(title, streets.map((street) => {
        const assigned = group ?? assignments.get(street.id);
        return { street, color: assigned?.color ?? null, groupName: assigned?.name ?? t('Unassigned') };
      }), !!group, t);
      const blob = pdf && group
        ? (await loadFileTools(() => import('./group-pdf'))).groupPdf(group, streets, canvas, language)
        : await mapPng(canvas, t);
      download(blob, `street-mapper-${safeFileName(title)}.${pdf ? 'pdf' : 'png'}`);
      this.fileStatus.set(this.t(pdf ? '{name}: PDF downloaded.' : '{name}: map downloaded.', { name: title }));
    } catch (error) {
      this.reportFileFailure(error, error instanceof Error ? error.message : this.t('The download could not be created.'));
    } finally {
      this.exporting.set(false);
    }
  }

  private reportFileFailure(error: unknown, message: string) {
    if (error instanceof FileToolsLoadError) {
      console.warn(error.message, error.cause);
      this.fileToolsUnavailable.set(true);
    } else {
      this.fileError.set(message);
    }
  }

  reloadPage() {
    if (!this.storageError()) window.location.reload();
  }

  createGroup() {
    const name = this.newGroup.trim();
    if (!name) return;
    const group = { id: `group-${crypto.randomUUID()}`, name, color: GROUP_COLORS[0].hex, streetIds: [] };
    this.save({ ...this.workspace(), groups: [...this.groups(), group] });
    this.newGroup = '';
    this.feedback.set(this.t('{name} created.', { name }));
  }

  editGroup(group: Group) {
    if (this.editingGroupId() === group.id) {
      this.closeGroupEditor(group);
      return;
    }
    this.groupNameDraft = group.name;
    this.editingGroupId.set(group.id);
    this.focusAfterRender(`edit-name-${group.id}`);
  }

  closeGroupEditor(group: Group) {
    this.editingGroupId.set(null);
    this.focusAfterRender(`edit-button-${group.id}`);
  }

  renameGroup(group: Group) {
    const name = this.groupNameDraft.trim();
    if (!name) return;
    if (name !== group.name) {
      this.save({ ...this.workspace(), groups: this.groups().map((item) =>
        item.id === group.id ? { ...item, name } : item) });
    }
    this.closeGroupEditor(group);
  }

  removeGroup(group: Group) {
    const message = group.streetIds.length
      ? 'Delete "{name}"? Its streets will return to the library unassigned.'
      : 'Delete empty group "{name}"?';
    this.requestDelete(this.t(message, { name: group.name }), () => {
      this.updateActiveMap({
        workspace: orderGroups({ ...this.workspace(), groups: this.groups().filter(({ id }) => id !== group.id) }),
        collapsed: [...this.collapsed()].filter((id) => id !== group.id),
      });
      if (this.editingGroupId() === group.id) this.editingGroupId.set(null);
      this.feedback.set(this.t('{name} deleted.', { name: group.name }));
      this.focusAfterRender('new-group');
    });
  }

  drop(event: CdkDragDrop<string, string, string>) {
    if (!event.isPointerOverContainer) return;
    this.assign(event.item.data, event.container.data, event.currentIndex);
  }

  assign(id: string, targetId: string | null, index?: number) {
    const street = this.streetIndex().get(id);
    const group = targetId === null ? undefined : this.groups().find((value) => value.id === targetId);
    if (!street || (targetId !== null && !group)) return;
    this.save(placeStreet(this.workspace(), id, targetId, index));
    const placement = this.assignments().get(id);
    this.feedback.set(placement
      ? this.t('{street} is number {position} in {group}.', { street: street.name, position: placement.streetIds.indexOf(id) + 1, group: placement.name })
      : this.t('{name} is available in the library again.', { name: street.name }));
  }

  removeStreet(street: Street) {
    this.requestDelete(this.t('Permanently delete "{name}" from the library, groups and map?', { name: street.name }), () => {
      this.save(deleteStreet(this.workspace(), street.id));
      if (this.selectedId() === street.id) {
        this.selectedId.set(null);
        this.focus.set(null);
      }
      this.feedback.set(this.t('{name} permanently deleted from the workspace.', { name: street.name }));
      this.focusAfterRender('library-query');
    });
  }

  private requestDelete(message: string, action: () => void) {
    this.deleteMessage.set(message);
    this.pendingDelete = action;
    afterNextRender(() => this.deleteDialog().nativeElement.showModal(), { injector: this.injector });
  }

  closeDeleteDialog(confirmed: boolean) {
    const action = this.pendingDelete;
    this.pendingDelete = undefined;
    this.deleteDialog().nativeElement.close();
    if (confirmed) action?.();
  }

  setCount(street: Street, value: string) {
    const houses = parseHouseCount(value);
    this.countErrors.update((errors) => ({
      ...errors,
      [street.id]: houses === undefined ? 'Enter a whole number from 0 to 999,999, or leave blank.' : '',
    }));
    if (houses === undefined || street.houses === houses) return;
    this.save({ ...this.workspace(), streets: this.streets().map((item) =>
      item.id === street.id ? { ...item, houses } : item) });
  }

  private clearPreview() {
    if (this.selectedId() && !this.streets().some(({ id }) => id === this.selectedId())) {
      this.selectedId.set(null);
      this.focus.set(null);
    }
  }

  private loadMaps(): MapCollection {
    const initial = (workspace: Workspace): MapCollection => ({
      activeId: 'duisburg',
      maps: [{
        id: 'duisburg', name: 'Duisburg (Tervuren)',
        workspace: orderGroups(withDuisburgStarter(workspace)),
        collapsed: this.savedPreferences.collapsed,
      }],
    });
    const empty = App.emptyWorkspace;
    try {
      const saved = localStorage.getItem(MAPS_STORAGE_KEY);
      if (saved !== null) {
        this.unreadableMaps = true;
        const data: unknown = JSON.parse(saved);
        if (!isMapCollection(data)) throw new Error('Invalid saved map collection.');
        this.unreadableMaps = false;
        return data;
      }
      const raw = localStorage.getItem(STORAGE_KEY);
      const legacy: unknown = raw === null ? empty : JSON.parse(raw);
      if (!isWorkspace(legacy)) throw new Error('Invalid legacy workspace.');
      const state = initial(legacy);
      this.persistMaps(state);
      return state;
    } catch (error) {
      console.warn('Could not read the saved workspace.', error);
      this.storageError.set(this.unreadableMaps
        ? 'Saved maps could not be read. Changes will not be saved, to protect the stored data.'
        : 'Could not open the saved workspace. Browser storage may be unavailable.');
    }
    return initial(empty);
  }

  private save(state: Workspace) {
    this.updateActiveMap({ workspace: orderGroups(state) });
  }

  private updateActiveMap(changes: Partial<Pick<SavedMap, 'name' | 'workspace' | 'collapsed'>>, requireSaved = false) {
    const current = this.collection();
    const next = { ...current, maps: current.maps.map((map) => map.id === current.activeId ? { ...map, ...changes } : map) };
    const saved = this.persistMaps(next);
    if (saved || !requireSaved) this.collection.set(next);
    return saved;
  }

  private persistMaps(state: MapCollection) {
    if (this.unreadableMaps) return false;
    try {
      localStorage.setItem(MAPS_STORAGE_KEY, JSON.stringify(state));
      this.storageError.set('');
      return true;
    } catch (error) {
      console.warn('Could not save the workspace.', error);
      this.storageError.set('Changes are not saved. Keep this tab open or free up browser storage.');
      return false;
    }
  }

  private loadPreferences(): { language: Language; collapsed: string[] } {
    try {
      const data = JSON.parse(localStorage.getItem(App.preferenceKey) ?? 'null');
      return {
        language: data?.language === 'nl' ? 'nl' : 'en',
        collapsed: Array.isArray(data?.collapsed) ? data.collapsed.filter((id: unknown) => typeof id === 'string') : [],
      };
    } catch (error) {
      console.warn('Could not read user preferences.', error);
      return { language: 'en', collapsed: [] };
    }
  }

  private savePreferences() {
    try {
      localStorage.setItem(App.preferenceKey, JSON.stringify({ language: this.language(), collapsed: this.savedPreferences.collapsed }));
    } catch (error) {
      console.warn('Could not save user preferences.', error);
      this.fileError.set(this.t('The preference could not be saved. It applies until you reload.'));
    }
  }
}

class FileToolsLoadError extends Error {}

async function loadFileTools<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (cause) {
    throw new FileToolsLoadError('Could not load file tools.', { cause });
  }
}

function safeFileName(name: string) {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').trim().slice(0, 80) || 'map';
}

function foldSearch(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
