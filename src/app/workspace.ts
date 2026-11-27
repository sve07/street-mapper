export interface StreetShape {
  id: string;
  name: string;
  locality: string;
  note?: string;
  lines: [number, number][][];
  sectionCount: number;
}

export interface Street extends StreetShape {
  houses: number | null;
}

export interface Group {
  id: string;
  name: string;
  color: string;
  streetIds: string[];
}

export interface Workspace {
  streets: Street[];
  groups: Group[];
  duisburgStarterLoaded?: true;
}

export interface SavedMap {
  id: string;
  name: string;
  workspace: Workspace;
  collapsed: string[];
}

export interface MapCollection {
  activeId: string | null;
  maps: SavedMap[];
}

export const GROUP_COLORS = [
  { name: 'Blue', hex: '#1157a9' },
  { name: 'Rust', hex: '#a83e20' },
  { name: 'Green', hex: '#14644e' },
  { name: 'Violet', hex: '#754196' },
  { name: 'Ochre', hex: '#855800' },
  { name: 'Magenta', hex: '#9b325d' },
  { name: 'Teal', hex: '#007c8e' },
  { name: 'Orange', hex: '#ca5700' },
  { name: 'Olive', hex: '#637d18' },
  { name: 'Slate', hex: '#414a60' },
  { name: 'Sky blue', hex: '#2883c4' },
  { name: 'Crimson', hex: '#b61e45' },
];

export const STORAGE_KEY = 'street-mapper.workspace.v1';
export const MAPS_STORAGE_KEY = 'street-mapper.maps.v1';

const groupNames = new Intl.Collator('nl-BE', { sensitivity: 'base', numeric: true });

export function orderGroups(state: Workspace): Workspace {
  const groups = [...state.groups]
    .sort((a, b) => groupNames.compare(a.name, b.name))
    .map((group, index) => {
      const { hex: color } = GROUP_COLORS[index % GROUP_COLORS.length];
      return group.color === color ? group : { ...group, color };
    });
  return groups.every((group, index) => group === state.groups[index]) ? state : { ...state, groups };
}

export function placeStreet(state: Workspace, streetId: string, targetId: string | null, index?: number): Workspace {
  if (!state.streets.some(({ id }) => id === streetId) ||
      (targetId !== null && !state.groups.some(({ id }) => id === targetId))) return state;

  return {
    ...state,
    groups: state.groups.map((group) => {
      const streetIds = group.streetIds.filter((id) => id !== streetId);
      if (group.id === targetId) streetIds.splice(index ?? streetIds.length, 0, streetId);
      if (streetIds.length === group.streetIds.length && streetIds.every((id, i) => group.streetIds[i] === id)) {
        return group;
      }
      return { ...group, streetIds };
    }),
  };
}

export function deleteStreet(state: Workspace, id: string): Workspace {
  const unassigned = placeStreet(state, id, null);
  return { ...unassigned, streets: unassigned.streets.filter((street) => street.id !== id) };
}

export function summarize(streetIds: string[], streets: Map<string, Street>) {
  let houses = 0;
  let unknown = 0;
  for (const id of streetIds) {
    const count = streets.get(id)?.houses;
    if (count == null) unknown++;
    else houses += count;
  }
  return { houses, unknown };
}

export function parseHouseCount(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const count = Number(trimmed);
  return /^\d+$/.test(trimmed) && Number.isSafeInteger(count) && count <= 999999 ? count : undefined;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isMapCollection(value: unknown): value is MapCollection {
  if (!record(value) || !Array.isArray(value['maps'])) return false;
  const ids = new Set<string>();
  for (const map of value['maps']) {
    if (!record(map) || typeof map['id'] !== 'string' || ids.has(map['id']) ||
        typeof map['name'] !== 'string' || !map['name'].trim() || !isWorkspace(map['workspace']) ||
        !Array.isArray(map['collapsed']) || !map['collapsed'].every((id: unknown) => typeof id === 'string')) return false;
    ids.add(map['id']);
  }
  const active = value['activeId'];
  return ids.size === 0 ? active === null : typeof active === 'string' && ids.has(active);
}

export function isStreetShape(value: unknown): value is StreetShape {
  return record(value) &&
    typeof value['id'] === 'string' && typeof value['name'] === 'string' && typeof value['locality'] === 'string' &&
    (value['note'] === undefined || typeof value['note'] === 'string') &&
    typeof value['sectionCount'] === 'number' && Number.isSafeInteger(value['sectionCount']) &&
    Array.isArray(value['lines']) && value['lines'].length > 0 && value['lines'].length === value['sectionCount'] &&
    value['lines'].every((line: unknown) => Array.isArray(line) && line.length >= 2 &&
      line.every((point: unknown) => Array.isArray(point) && point.length === 2 &&
        typeof point[0] === 'number' && Math.abs(point[0]) <= 90 &&
        typeof point[1] === 'number' && Math.abs(point[1]) <= 180));
}

function isStreet(value: unknown): value is Street {
  if (!isStreetShape(value) || !('houses' in value)) return false;
  const houses = value.houses;
  return houses === null || (typeof houses === 'number' && Number.isSafeInteger(houses) && houses >= 0 && houses <= 999999);
}

function isGroup(value: unknown): value is Group {
  return record(value) && typeof value['id'] === 'string' && typeof value['name'] === 'string' &&
    typeof value['color'] === 'string' && GROUP_COLORS.some(({ hex }) => hex === value['color']) &&
    Array.isArray(value['streetIds']) && value['streetIds'].every((id: unknown) => typeof id === 'string');
}

export function isWorkspace(value: unknown): value is Workspace {
  if (!record(value)) return false;
  const { streets, groups, duisburgStarterLoaded } = value;
  if (duisburgStarterLoaded !== undefined && duisburgStarterLoaded !== true) return false;
  if (!Array.isArray(streets) || !streets.every(isStreet) || !Array.isArray(groups) || !groups.every(isGroup)) {
    return false;
  }
  const streetIds = new Set(streets.map(({ id }) => id));
  if (streetIds.size !== streets.length || new Set(groups.map(({ id }) => id)).size !== groups.length) return false;
  const assigned = new Set<string>();
  for (const { streetIds: ids } of groups) {
    for (const id of ids) {
      if (!streetIds.has(id) || assigned.has(id)) return false;
      assigned.add(id);
    }
  }
  return true;
}
