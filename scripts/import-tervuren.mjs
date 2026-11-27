import { readFileSync, writeFileSync } from 'node:fs';
import { isRoadType, readStreets } from '../server/search.mjs';

const [boundaryFile, ...mapFiles] = process.argv.slice(2);
if (!boundaryFile || !mapFiles.length) throw new Error('Pass the Tervuren boundary JSON followed by the OSM map JSON tiles.');
const readElements = (file) => JSON.parse(readFileSync(file, 'utf8')).elements;
const boundary = readElements(boundaryFile);
const relation = boundary.find(({ type, id }) => type === 'relation' && id === 207264);
if (relation?.tags?.name !== 'Tervuren' || relation.tags.admin_level !== '8' ||
    relation.members.some(({ role }) => role === 'inner')) throw new Error('Unexpected Tervuren boundary.');

const boundaryWays = new Map(boundary.filter(({ type }) => type === 'way').map(({ id, nodes }) => [id, nodes]));
const boundaryNodes = new Map(boundary.filter(({ type }) => type === 'node').map(({ id, lat, lon }) => [id, [lon, lat]]));
const segments = relation.members.filter(({ role, type }) => role === 'outer' && type === 'way')
  .map(({ ref }) => boundaryWays.get(ref));
if (!segments.length || segments.some((segment) => !segment?.length)) throw new Error('Missing boundary segments.');
const ring = [...segments.pop()];
while (segments.length) {
  const last = ring.at(-1);
  const i = segments.findIndex((segment) => segment[0] === last || segment.at(-1) === last);
  if (i < 0) throw new Error('Could not join the Tervuren boundary segments.');
  const [segment] = segments.splice(i, 1);
  ring.push(...(segment[0] === last ? segment : [...segment].reverse()).slice(1));
}
if (ring[0] !== ring.at(-1)) throw new Error('The boundary ring is not closed.');
const polygon = ring.map((id) => {
  const point = boundaryNodes.get(id);
  if (!point) throw new Error(`Missing boundary node ${id}.`);
  return point;
});

function inside(lon, lat) {
  let contains = false;
  for (let i = 1; i < polygon.length; i++) {
    const [x, y] = polygon[i - 1];
    const [nextX, nextY] = polygon[i];
    const cross = (lon - x) * (nextY - y) - (lat - y) * (nextX - x);
    if (Math.abs(cross) < 1e-13 && lon >= Math.min(x, nextX) && lon <= Math.max(x, nextX) &&
        lat >= Math.min(y, nextY) && lat <= Math.max(y, nextY)) return true;
    if ((y > lat) !== (nextY > lat) && lon < x + ((lat - y) * (nextX - x)) / (nextY - y)) contains = !contains;
  }
  return contains;
}

const nodes = new Map();
const ways = new Map();
for (const file of mapFiles) {
  for (const element of readElements(file)) {
    if (element.type === 'node') nodes.set(element.id, { lat: element.lat, lon: element.lon });
    if (element.type === 'way' && element.tags?.name && isRoadType(element.tags.highway)) ways.set(element.id, element);
  }
}
const byName = new Map();
for (const way of ways.values()) {
  const geometry = way.nodes.map((id) => {
    const point = nodes.get(id);
    if (!point) throw new Error(`Missing node ${id} for way ${way.id}.`);
    return point;
  });
  if (!geometry.some(({ lat, lon }) => inside(lon, lat))) continue;
  if (!byName.has(way.tags.name)) byName.set(way.tags.name, []);
  byName.get(way.tags.name).push({ ...way, geometry });
}
const streets = [...byName].sort(([a], [b]) => a.localeCompare(b, 'nl-BE')).flatMap(([, elements]) =>
  readStreets({ elements }, 'Tervuren').map(({ locality, ...street }) => street));
if (!streets.length) throw new Error('The extracts did not contain streets in Tervuren.');
writeFileSync(new URL('../server/tervuren-streets.json', import.meta.url),
  `[\n${streets.map((street) => `  ${JSON.stringify(street)}`).join(',\n')}\n]\n`);
console.log(`Indexed ${byName.size} names across ${streets.length} connected street matches.`);
