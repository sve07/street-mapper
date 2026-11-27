import { readFileSync, writeFileSync } from 'node:fs';

const input = process.argv[2];
if (!input) throw new Error('Pass the OpenStreetMap map.json extract as the first argument.');

const { elements } = JSON.parse(readFileSync(input, 'utf8'));
const nodes = new Map(elements.filter(({ type }) => type === 'node').map(({ id, lat, lon }) => [id, [lat, lon]]));
const roads = new Map();
for (const way of elements) {
  const name = way.tags?.name;
  if (way.type !== 'way' || !name || !way.tags?.highway) continue;
  if (!roads.has(name)) roads.set(name, []);
  roads.get(name).push(way);
}

const names = [
  'Mechelsestraat', 'Zittekestraat', 'Achterstraat', 'Plantsoendal', 'Ruysveld', 'Glazemakerstraat',
  'Oliestraat', 'Veeweidestraat', 'Rootstraat', 'Bosweg', 'Beeldekensgatstraat', 'Molenweg',
  'Tervuursesteenweg', 'Heidepark', 'Heidestraat', 'Huldenbergstraat', 'Merenstraat', 'Begijnhofstraat',
  'Deromstraat', 'Duisburgstraat', 'Guldenbunderstraat', 'Hertswegenstraat', 'Hulststraat', 'Ijzerstraat',
  'Kapucienenstraat', 'Kerkplaats', 'Kleinveld', 'Kriekenbergstraat', 'Lancierstraat', 'Nekkedellestraat',
  'Oude Vrijheidsstraat', 'Overijsesteenweg', 'Pastorijstraat', 'Processieweg', 'Quabriestraat',
  'Roelandsheide', 'Rotweg', 'Schonenboomstraat', 'Sint-Katharinaweg', 'Terschurenstraat',
  'Vijfhuizenweg', 'Vitsenblok', 'Waaienberg', 'Zuerbergstraat',
];
const aliases = {
  Glazemakerstraat: 'Glazenmakerstraat',
  Tervuursesteenweg: 'Tervurensesteenweg',
  Duisburgstraat: 'IJzerstraat/Duisburgstraat',
  Ijzerstraat: 'IJzerstraat',
  Nekkedellestraat: 'Nekkedelle',
  'Oude Vrijheidsstraat': 'Oude-Vrijheidsstraat',
  Pastorijstraat: 'Pastoriestraat',
};

// The club is on Hertswegenstraat. The village-side segment ends at its junction.
const toGolf = new Set([32430481, 873118764, 174904538]);
const data = names.map((name) => {
  const mappedName = aliases[name] ?? name;
  let ways = roads.get(mappedName) ?? [];
  if (name === 'Tervuursesteenweg') {
    ways = ways.filter(({ id }) => toGolf.has(id));
    if (ways.length !== toGolf.size) throw new Error('The golf section no longer matches the reviewed OSM ways.');
  }
  if (!ways.length) throw new Error(`No OSM road matched ${name} (${mappedName}).`);
  ways.sort((a, b) => a.id - b.id);
  const note = name === 'Tervuursesteenweg' ? 'Tot aan golf: Hertswegenstraat junction'
    : name === 'Sint-Katharinaweg' ? 'Aan Olieweg: joins Oliestraat on OpenStreetMap'
    : mappedName !== name ? `OpenStreetMap: ${mappedName}` : undefined;
  return {
    id: `way-${ways[0].id}`,
    name,
    locality: 'Duisburg (Tervuren)',
    note,
    osmWayIds: ways.map(({ id }) => id),
    sectionCount: ways.length,
    lines: ways.map(({ id, nodes: ids }) => ids.map((node) => {
      const point = nodes.get(node);
      if (!point) throw new Error(`Way ${id} is missing node ${node}.`);
      return point;
    })),
  };
});

const output = new URL('../src/app/duisburg-streets.json', import.meta.url);
writeFileSync(output, `[\n${data.map((row) => `  ${JSON.stringify(row)}`).join(',\n')}\n]\n`);
console.log(`Prepared ${data.length} Duisburg streets from ${data.reduce((total, row) => total + row.sectionCount, 0)} OSM ways.`);
