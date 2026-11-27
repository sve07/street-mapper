import { Translate } from './i18n';
import { Street } from './workspace';

export interface ExportStreet {
  street: Street;
  color: string | null;
  groupName: string;
}

type Point = [number, number];
type Bounds = [west: number, south: number, east: number, north: number];
interface Basemap {
  bounds: Bounds;
  features: Record<'green' | 'water' | 'stream' | 'building' | 'path' | 'street' | 'main', Point[][]>;
  labels: [string, Point][];
}

let exportBasemap: Basemap | undefined;
const ink = '#202b34';
const muted = '#465861';
const font = '"Segoe UI", system-ui, sans-serif';

function mercator([lat, lon]: Point): Point {
  const rad = Math.PI / 180;
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return [6378137 * lon * rad, -6378137 * Math.asinh(Math.tan(clamped * rad))];
}

function unprojectMercator([x, y]: Point): Point {
  const degrees = 180 / Math.PI;
  return [Math.atan(Math.sinh(-y / 6378137)) * degrees, x / 6378137 * degrees];
}

export function canvasContext(width: number, height: number, t: Translate) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(t('Your browser could not create an export image.'));
  return ctx;
}

export async function renderMap(title: string, items: ExportStreet[], numbered: boolean, t: Translate) {
  if (!items.length) throw new Error(t('Add a street before exporting a map.'));
  if (!exportBasemap) {
    const response = await fetch('export-basemap.json');
    if (!response.ok) throw new Error(t('The export background could not be loaded. Try again.'));
    exportBasemap = await response.json() as Basemap;
  }
  const width = 1400;
  const groups = [...new Map(items.filter(({ color }) => color !== null)
    .map(({ groupName, color }) => [JSON.stringify([groupName, color]), { groupName, color }])).values()];
  const legend = numbered ? [] : groups.slice(0, 24);
  const overflow = !numbered && groups.length > legend.length;
  const height = 950 + 40 * Math.ceil((legend.length + Number(overflow)) / 4);
  const ctx = canvasContext(width, height, t);
  const lines = items.map(({ street }) => street.lines.map((line) => line.map(mercator)));
  let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
  for (const street of lines) for (const line of street) for (const [x, y] of line) {
    west = Math.min(west, x); east = Math.max(east, x);
    north = Math.min(north, y); south = Math.max(south, y);
  }
  const scale = Math.min(1190 / Math.max(25, east - west), 615 / Math.max(25, south - north));
  const midX = (west + east) / 2;
  const midY = (north + south) / 2;
  const project = ([x, y]: Point): Point => [700 + (x - midX) * scale, 491 + (y - midY) * scale];
  // Include a few extra pixels so strokes just outside the viewport still reach its edge.
  const [viewNorth, viewWest] = unprojectMercator([midX - 674 / scale, midY - 377 / scale]);
  const [viewSouth, viewEast] = unprojectMercator([midX + 674 / scale, midY + 377 / scale]);
  const paths = lines.map((street) => street.map((line) => line.map(project)));

  ctx.fillStyle = '#f7f9f8';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#e6eeeb';
  ctx.fillRect(36, 124, 1328, 734);
  ctx.strokeStyle = '#d1ded9';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 96; x < 1364; x += 60) { ctx.moveTo(x, 124); ctx.lineTo(x, 858); }
  for (let y = 184; y < 858; y += 60) { ctx.moveTo(36, y); ctx.lineTo(1364, y); }
  ctx.stroke();
  const background = drawBackground(ctx, project, exportBasemap, [viewWest, viewSouth, viewEast, viewNorth]);

  for (const [i, street] of paths.entries()) {
    ctx.beginPath();
    for (const line of street) {
      ctx.moveTo(...line[0]);
      for (const point of line.slice(1)) ctx.lineTo(...point);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 15;
    ctx.stroke();
    ctx.strokeStyle = items[i].color ?? muted;
    ctx.lineWidth = 8;
    ctx.setLineDash(items[i].color ? [] : [12, 10]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (numbered) drawNumbers(ctx, paths, items);
  ctx.fillStyle = ink;
  ctx.font = `700 40px ${font}`;
  ctx.fillText(title, 36, 65, 1328);
  ctx.fillStyle = muted;
  ctx.font = `23px ${font}`;
  const localities = new Set(items.map(({ street }) => street.locality).filter(Boolean));
  const locality = localities.size === 1 ? ` · ${[...localities][0]}` : '';
  const coverage = t(background === 'full' ? 'Base map: Tervuren and Leefdaal'
    : background === 'partial' ? 'Partial base map coverage' : 'No base map available for this area');
  ctx.fillText(`${items.length} ${t(items.length === 1 ? 'street' : 'streets')}${locality} · ${coverage}`, 36, 101, 1328);
  ctx.fillStyle = ink;
  ctx.font = `700 22px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText('N', 1326, 155);
  ctx.beginPath();
  ctx.moveTo(1326, 163); ctx.lineTo(1316, 188); ctx.lineTo(1326, 183); ctx.lineTo(1336, 188);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = 'left';

  const metresPerPixel = 1 / (Math.cosh(midY / 6378137) * scale);
  const target = metresPerPixel * 145;
  const power = 10 ** Math.floor(Math.log10(target));
  const distance = ([5, 2, 1].find((step) => step * power <= target) ?? 1) * power;
  ctx.fillStyle = '#f7f9f8';
  ctx.fillRect(50, 798, 190, 46);
  ctx.fillStyle = ink;
  ctx.font = `20px ${font}`;
  ctx.fillText(distance >= 1000 ? `${distance / 1000} km` : `${Number(distance.toPrecision(2))} m`, 60, 821);
  ctx.fillRect(60, 829, distance / metresPerPixel, 4);
  ctx.font = `20px ${font}`;
  legend.forEach(({ groupName, color }, index) => {
    const x = 36 + (index % 4) * 336;
    const y = 885 + Math.floor(index / 4) * 40;
    ctx.fillStyle = color ?? muted;
    ctx.fillRect(x, y - 10, 22, 5);
    ctx.fillStyle = ink;
    ctx.fillText(groupName, x + 32, y, 290);
  });
  if (overflow) ctx.fillText(t('+{count} more groups', { count: groups.length - legend.length }), 36, 885 + Math.floor(legend.length / 4) * 40);
  ctx.font = `18px ${font}`;
  ctx.fillText(`© ${t('OpenStreetMap contributors')} · openstreetmap.org/copyright`, 36, height - 32);
  ctx.textAlign = 'right';
  ctx.fillText(t(numbered ? 'Numbers match the group’s street order.' : 'Dashed lines: unassigned streets.'), 1364, height - 32);
  return ctx.canvas;
}

function intersectsView(feature: Point[], [west, south, east, north]: Bounds) {
  let outside = 15;
  for (const [lat, lon] of feature) {
    outside &= (lon < west ? 1 : 0) | (lat < south ? 2 : 0) | (lon > east ? 4 : 0) | (lat > north ? 8 : 0);
    if (!outside) return true;
  }
  return false;
}

function drawBackground(ctx: CanvasRenderingContext2D, project: (point: Point) => Point, basemap: Basemap, view: Bounds) {
  const [west, south, east, north] = basemap.bounds;
  const [left, top] = project(mercator([north, west]));
  const [right, bottom] = project(mercator([south, east]));
  const clipLeft = Math.max(36, left), clipTop = Math.max(124, top);
  const clipRight = Math.min(1364, right), clipBottom = Math.min(858, bottom);
  if (clipLeft >= clipRight || clipTop >= clipBottom) return 'none';
  ctx.save();
  ctx.beginPath();
  ctx.rect(clipLeft, clipTop, clipRight - clipLeft, clipBottom - clipTop);
  ctx.clip();
  ctx.fillStyle = '#f4f1e7';
  ctx.fillRect(36, 124, 1328, 734);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  function paint(kind: keyof typeof basemap.features, color: string, lineWidth?: number) {
    ctx.beginPath();
    for (const feature of basemap.features[kind]) {
      if (!intersectsView(feature, view)) continue;
      feature.forEach((coordinate, i) => {
        const point = project(mercator(coordinate));
        if (i === 0) ctx.moveTo(...point);
        else ctx.lineTo(...point);
      });
      if (!lineWidth) ctx.closePath();
    }
    if (lineWidth) {
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  }
  paint('green', '#d3e4cc');
  paint('water', '#bad9e5');
  paint('stream', '#bad9e5', 2);
  paint('building', '#dfd8cb');
  ctx.setLineDash([3, 4]);
  paint('path', '#a6ab94', 1.3);
  ctx.setLineDash([]);
  paint('street', '#cec3ae', 6);
  paint('street', '#fffdf8', 4);
  paint('main', '#d1b890', 9);
  paint('main', '#fff0c8', 6);
  ctx.font = `15px ${font}`;
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#fffdf6';
  ctx.fillStyle = '#556052';
  const placed: [number, number, number][] = [];
  for (const [name, point] of basemap.labels) {
    const [x, y] = project(mercator(point));
    const width = ctx.measureText(name).width;
    if (x < clipLeft + 8 || x + width > clipRight - 8 || y < clipTop + 20 || y > clipBottom - 12 ||
        placed.some(([left, top, w]) => Math.abs(y - top) < 24 && x < left + w + 16 && x + width + 16 > left)) continue;
    placed.push([x, y, width]);
    ctx.strokeText(name, x, y);
    ctx.fillText(name, x, y);
  }
  ctx.restore();
  return clipLeft === 36 && clipTop === 124 && clipRight === 1364 && clipBottom === 858 ? 'full' : 'partial';
}

function drawNumbers(ctx: CanvasRenderingContext2D, paths: Point[][][], items: ExportStreet[]) {
  const placed: Point[] = [];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 20px ${font}`;
  paths.forEach((lines, i) => {
    let length = -1;
    let anchor = lines[0][0];
    for (const line of lines) for (let j = 1; j < line.length; j++) {
      const [x, y] = line[j], [previousX, previousY] = line[j - 1];
      const distance = Math.hypot(x - previousX, y - previousY);
      if (distance > length) {
        length = distance;
        anchor = [(x + previousX) / 2, (y + previousY) / 2];
      }
    }
    let label = anchor;
    const offsets = [[0, -27], [27, 0], [0, 27], [-27, 0], [27, -27], [-27, 27], [45, 0], [0, -49]];
    for (const [dx, dy] of offsets) {
      const option: Point = [anchor[0] + dx, anchor[1] + dy];
      if (placed.every(([x, y]) => Math.hypot(x - option[0], y - option[1]) >= 39)) {
        label = option; break;
      }
    }
    placed.push(label);
    const background = items[i].color ?? muted;
    ctx.strokeStyle = background;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(...anchor);
    ctx.lineTo(...label);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(...label, 17, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.fillText(String(i + 1), ...label, 26);
  });
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
}

export function mapPng(canvas: HTMLCanvasElement, t: Translate): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error(t('The map image could not be generated.'))), 'image/png'));
}
