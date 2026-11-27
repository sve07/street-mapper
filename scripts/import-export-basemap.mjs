import { readFileSync, writeFileSync } from 'node:fs';

const [bbox, ...inputs] = process.argv.slice(2);
const bounds = bbox?.split(',').map(Number);
if (!inputs.length || bounds?.length !== 4 || !bounds.every(Number.isFinite) ||
    bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) {
  throw new Error('Pass the west,south,east,north bounding box followed by the OSM map.json tiles that cover it.');
}
const nodes = new Map();
const ways = new Map();
const labels = new Map();
const features = { green: [], water: [], stream: [], building: [], path: [], street: [], main: [] };
for (const input of inputs) {
  const { elements } = JSON.parse(readFileSync(input, 'utf8'));
  for (const item of elements) {
    if (item.type === 'way') ways.set(item.id, item);
    if (item.type !== 'node') continue;
    const point = [Number(item.lat.toFixed(6)), Number(item.lon.toFixed(6))];
    nodes.set(item.id, point);
    const { place, name } = item.tags ?? {};
    if (name && /^(village|town|suburb|hamlet)$/.test(place ?? '')) labels.set(name, point);
  }
}
for (const item of ways.values()) {
  const tags = item.tags ?? {};
  const closed = item.nodes[0] === item.nodes.at(-1);
  const kind = closed && (tags.natural === 'water' || tags.water || tags.leisure === 'swimming_pool') ? 'water'
    : closed && tags.building ? 'building'
    : closed && (/^(wood|scrub|grassland)$/.test(tags.natural ?? '') ||
      /^(forest|grass|meadow|orchard|recreation_ground)$/.test(tags.landuse ?? '') ||
      /^(park|garden|golf_course|pitch)$/.test(tags.leisure ?? '')) ? 'green'
    : /^(stream|river|canal)$/.test(tags.waterway ?? '') ? 'stream'
    : /^(motorway|trunk|primary|secondary|tertiary)(_link)?$/.test(tags.highway ?? '') ? 'main'
    : /^(residential|unclassified|service|living_street|pedestrian)$/.test(tags.highway ?? '') ? 'street'
    : /^(footway|cycleway|track|path|steps|bridleway)$/.test(tags.highway ?? '') ? 'path' : null;
  if (!kind) continue;
  const line = item.nodes.map((id) => nodes.get(id));
  if (!line.every(Boolean)) throw new Error(`Missing nodes for OSM way ${item.id}.`);
  features[kind].push(line);
  if (tags.name && /^(main|street)$/.test(kind) && !labels.has(tags.name) && line.length >= 3) {
    labels.set(tags.name, line[Math.floor(line.length / 2)]);
  }
}
const output = new URL('../public/export-basemap.json', import.meta.url);
writeFileSync(output, JSON.stringify({ bounds, features, labels: [...labels] }) + '\n');
console.log(Object.fromEntries(Object.entries(features).map(([kind, rows]) => [kind, rows.length])));
