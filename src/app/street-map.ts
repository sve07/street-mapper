import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, input, output, signal, untracked, viewChild } from '@angular/core';
import * as L from 'leaflet';
import { Translate } from './i18n';
import { StreetShape } from './workspace';

const defaultCenter: L.LatLngTuple = [50.85, 4.35];
const defaultZoom = 12;

export interface MapStreet {
  street: StreetShape;
  color: string | null;
  groupName: string;
}

@Component({
  selector: 'app-street-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #surface class="map-surface" aria-label="OpenStreetMap"></div>
    @if (tilesUnavailable()) {
      <p class="map-warning" role="status">{{ t()('Base map tiles are unavailable. Street lines still work.') }}</p>
    }
  `,
})
export class StreetMap implements AfterViewInit, OnDestroy {
  readonly streets = input.required<MapStreet[]>();
  readonly focus = input<StreetShape | null>(null);
  readonly selectedId = input<string | null>(null);
  readonly fitAll = input(0);
  readonly t = input.required<Translate>();
  readonly streetSelected = output<string>();
  readonly tilesUnavailable = signal(false);
  private readonly surface = viewChild.required<ElementRef<HTMLDivElement>>('surface');
  private readonly ready = signal(false);
  private map?: L.Map;
  private layers?: L.FeatureGroup;
  private observer?: ResizeObserver;
  private attribution = '';

  constructor() {
    effect(() => {
      if (!this.ready()) return;
      const selected = this.selectedId();
      this.layers?.clearLayers();
      const streets = [...this.streets()].sort((a, b) =>
        Number(a.street.id === selected) - Number(b.street.id === selected));
      for (const item of streets) {
        const { street, color, groupName } = item;
        const focused = street.id === selected;
        L.polyline(street.lines, { color: '#fff', weight: focused ? 11 : 8, opacity: .9, interactive: false })
          .addTo(this.layers!);
        const text = document.createElement('span');
        text.textContent = `${street.name} · ${groupName}`;
        L.polyline(street.lines, {
          color: color ?? '#465861',
          weight: focused ? 7 : 4,
          opacity: 1,
          dashArray: color ? undefined : '7 6',
        }).bindTooltip(text).on('click', () => this.streetSelected.emit(street.id)).addTo(this.layers!);
      }
    });
    effect(() => {
      if (!this.ready()) return;
      const street = this.focus();
      if (street) this.fitBounds(L.latLngBounds(street.lines.flat()));
    });
    effect(() => {
      if (!this.ready() || !this.fitAll()) return;
      const bounds = L.latLngBounds([]);
      for (const { street } of untracked(this.streets)) {
        for (const line of street.lines) for (const point of line) bounds.extend(point);
      }
      if (bounds.isValid()) this.fitBounds(bounds);
      else this.map?.setView(defaultCenter, defaultZoom, { animate: false });
    });
    effect(() => {
      if (!this.ready()) return;
      const t = this.t();
      const surface = this.surface().nativeElement;
      for (const [selector, key] of [['.leaflet-control-zoom-in', 'Zoom in'], ['.leaflet-control-zoom-out', 'Zoom out']]) {
        const button = surface.querySelector<HTMLElement>(selector);
        button?.setAttribute('aria-label', t(key));
        button?.setAttribute('title', t(key));
      }
      const attribution = `&copy; <a href="https://www.openstreetmap.org/copyright">${t('OpenStreetMap contributors')}</a>`;
      if (this.attribution) this.map?.attributionControl.removeAttribution(this.attribution);
      this.map?.attributionControl.addAttribution(attribution);
      this.attribution = attribution;
    });
  }

  ngAfterViewInit() {
    const surface = this.surface().nativeElement;
    const map = L.map(surface, { zoomControl: false, scrollWheelZoom: false }).setView(defaultCenter, defaultZoom);
    L.control.zoom({ position: 'topright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    });
    let successful = false;
    tiles.on('loading', () => { successful = false; });
    tiles.on('tileload', () => { successful = true; });
    tiles.on('load', () => this.tilesUnavailable.set(!successful));
    tiles.addTo(map);
    this.map = map;
    this.layers = L.featureGroup().addTo(map);
    this.observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    this.observer.observe(surface);
    this.ready.set(true);
  }

  ngOnDestroy() {
    this.observer?.disconnect();
    this.map?.remove();
  }

  private fitBounds(bounds?: L.LatLngBounds) {
    if (bounds?.isValid()) this.map?.fitBounds(bounds, { padding: [45, 55], maxZoom: 17, animate: false });
  }
}
