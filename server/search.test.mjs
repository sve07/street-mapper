import assert from 'node:assert/strict';
import test from 'node:test';
import { createSearch, readStreets } from './search.mjs';

const way = (id, nodes) => ({
  id, type: 'way', tags: { name: 'Test Street' }, nodes,
  geometry: nodes.map((node) => ({ lat: 50 + node / 100, lon: 4 + node / 100 })),
});

test('preserves actual way lines and keeps disconnected matches separate', () => {
  const streets = readStreets({ elements: [way(20, [3, 2]), way(30, [4, 5]), way(10, [1, 2])] }, 'City');
  assert.deepEqual(streets.map(({ id, sectionCount }) => [id, sectionCount]), [['way-10', 2], ['way-30', 1]]);
  assert.deepEqual(streets[0].lines, [[[50.01, 4.01], [50.02, 4.02]], [[50.03, 4.03], [50.02, 4.02]]]);
});

test('does not display partial geometry as a complete result', () => {
  assert.throws(() => readStreets({ elements: [], remark: 'timeout' }, 'City'), /incomplete data/);
  assert.throws(() => readStreets({ elements: [{ ...way(10, [1, 2]), geometry: [{}] }] }, 'City'), /complete line/);
});

test('validates input and collapses simultaneous and repeated searches', async () => {
  let calls = 0;
  const search = createSearch({ provider: 'https://example.test/overpass', fetcher: async (url, init) => {
    calls++;
    assert.equal(url.hostname, 'example.test');
    assert.ok(init.body.get('data').includes('["name"="Rue \\"A\\""]'));
    return Response.json({ elements: [way(1, [1, 2])] });
  } });
  assert.equal((await search(['Rue'], 'City')).status, 400);
  const [a, b] = await Promise.all([search('Rue "A"', 'City'), search(' Rue  "A" ', 'City')]);
  assert.equal(a.status, 200);
  assert.deepEqual(a, b);
  assert.deepEqual(await search('Rue "A"', 'City'), a);
  assert.equal(calls, 1);
});

test('looks up Tervuren streets from the snapshot without needing a provider', async () => {
  const search = createSearch({ fetcher: async () => assert.fail('The local match should not call Overpass') });
  const response = await search('Oude Voordelaan', 'Tervuren');
  assert.equal(response.status, 200);
  const [street] = response.body.streets;
  assert.equal(response.body.streets.length, 1);
  assert.equal(street.id, 'way-23117221');
  assert.equal(street.sectionCount, 6);
  assert.deepEqual(street.lines.at(-1), [[50.8393216, 4.5555492], [50.8392538, 4.5554434]]);
  const keiberg = await search('keiberg', 'Tervuren');
  assert.equal(keiberg.status, 200);
  assert.deepEqual(keiberg.body.streets.map(({ id, name, sectionCount }) => [id, name, sectionCount]),
    [['way-33461566', 'Keiberg', 2]]);
  assert.deepEqual(keiberg.body.streets[0].lines[0][0], [50.8413051, 4.5610726]);
  const hyphenated = await search('Sint-Hubertuslaan', 'Tervuren');
  const withSpace = await search('Sint Hubertuslaan', 'Tervuren');
  assert.deepEqual(withSpace, hyphenated);
  assert.deepEqual(withSpace.body.streets.map(({ id, name }) => [id, name]),
    [['way-33218310', 'Sint-Hubertuslaan']]);
});

test('looks up Heggestraat offline only in Bertem', async () => {
  const calls = [];
  const search = createSearch({ fetcher: async (_url, init) => {
    calls.push(init.body.get('data'));
    return Response.json({ elements: [] });
  } });
  const response = await search('Heggestraat', 'Bertem');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.streets.map(({ id, locality }) => [id, locality]), [['way-4003649', 'Bertem']]);
  assert.equal(response.body.streets[0].lines[0].length, 5);
  assert.equal(calls.length, 0);
  assert.deepEqual((await search('Heggestraat', 'Tervuren')).body.streets, []);
  assert.equal(calls.length, 1);
});

test('tries a second endpoint after HTTP 502 and caches the successful geometry', async () => {
  const calls = [];
  const search = createSearch({
    provider: 'https://primary.example.test/overpass',
    fallback: 'https://alternate.example.test/overpass',
    fetcher: async (endpoint) => {
      calls.push(endpoint.hostname);
      return calls.length === 1 ? new Response('Bad Gateway', { status: 502 }) : Response.json({ elements: [way(1, [1, 2])] });
    },
  });
  const result = await search('Test Street', 'City');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.streets.map(({ id }) => id), ['way-1']);
  assert.deepEqual(await search('Test Street', 'City'), result);
  assert.deepEqual(calls, ['primary.example.test', 'alternate.example.test']);
});

test('does not fall back on a provider rate limit', async () => {
  const calls = [];
  const search = createSearch({
    provider: 'https://primary.example.test/overpass',
    fallback: 'https://alternate.example.test/overpass',
    fetcher: async (endpoint) => {
      calls.push(endpoint.hostname);
      return new Response(null, { status: 429 });
    },
  });
  assert.match((await search('Test Street', 'City')).body.error, /HTTP 429/);
  assert.deepEqual(calls, ['primary.example.test']);
});
