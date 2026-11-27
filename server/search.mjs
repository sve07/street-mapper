import { readFileSync } from 'node:fs';

const DEFAULT_PROVIDER = 'https://overpass-api.de/api/interpreter';
const DEFAULT_FALLBACK = 'https://overpass.kumi.systems/api/interpreter';
const TRANSIENT_HTTP = new Set([502, 503, 504]);
const ROAD_TYPES = '^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian|service|road|track|busway|footway|cycleway|path|steps)(_(link))?$';
const roadType = new RegExp(ROAD_TYPES);

export function isRoadType(value) {
  return typeof value === 'string' && roadType.test(value);
}

function text(value) {
  return typeof value === 'string' && !/[\p{Cc}]/u.test(value)
    ? value.trim().replace(/\s+/g, ' ').normalize('NFC')
    : '';
}

function streetSpellingKey(value) {
  return text(value.replace(/\p{Dash_Punctuation}/gu, ' ')).toLowerCase();
}

export function buildQuery(street, locality) {
  return `[out:json][timeout:12][maxsize:33554432];
area["boundary"="administrative"]["name"=${JSON.stringify(locality)}]->.locality;
way(area.locality)["highway"~"${ROAD_TYPES}"]["name"=${JSON.stringify(street)}];
out geom 201;`;
}

export function readStreets(payload, locality) {
  if (!Array.isArray(payload?.elements) || payload.remark) {
    throw new Error('Overpass returned incomplete data.');
  }
  if (payload.elements.length > 200) {
    throw new Error('Too many mapped sections. Try a smaller municipality or a more specific street name.');
  }

  const ways = payload.elements.filter((way) =>
    way.type === 'way' && Number.isSafeInteger(way.id) && typeof way.tags?.name === 'string' &&
    Array.isArray(way.nodes) && Array.isArray(way.geometry) && way.nodes.length === way.geometry.length &&
    way.nodes.length >= 2 && way.geometry.every((p) =>
      Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p?.lon) && Math.abs(p.lon) <= 180));
  if (ways.length !== payload.elements.length) {
    throw new Error('Overpass returned a street section without complete line geometry.');
  }

  const parents = ways.map((_, i) => i);
  function root(i) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  // Join connected ways by OSM node identity, never by drawing a line between endpoints.
  const seen = new Map();
  ways.forEach((way, i) => {
    for (const node of way.nodes) {
      const other = seen.get(node);
      if (other !== undefined) parents[root(i)] = root(other);
      else seen.set(node, i);
    }
  });
  const components = new Map();
  ways.forEach((way, i) => {
    const key = root(i);
    if (!components.has(key)) components.set(key, []);
    components.get(key).push(way);
  });
  return [...components.values()].map((connected) => {
    connected.sort((a, b) => a.id - b.id);
    return {
      id: `way-${connected[0].id}`,
      name: connected[0].tags.name,
      locality,
      lines: connected.map((way) => way.geometry.map(({ lat, lon }) => [lat, lon])),
      sectionCount: connected.length,
    };
  }).sort((a, b) => b.sectionCount - a.sectionCount || a.id.localeCompare(b.id));
}

export function createSearch({
  provider = DEFAULT_PROVIDER,
  fallback = provider === DEFAULT_PROVIDER ? DEFAULT_FALLBACK : undefined,
  fetcher = fetch,
} = {}) {
  const endpoints = [...new Set(fallback ? [provider, fallback] : [provider])].map((url) => new URL(url));
  if (endpoints.some(({ protocol }) => protocol !== 'http:' && protocol !== 'https:')) {
    throw new Error('Overpass endpoints must use HTTP(S).');
  }

  const localStreets = new Map();
  const localSpellings = new Map();
  const indexKey = (locality, street) => JSON.stringify([locality, street]);
  for (const municipality of ['tervuren', 'bertem']) {
    const snapshot = JSON.parse(readFileSync(new URL(`./${municipality}-streets.json`, import.meta.url), 'utf8'));
    for (const street of snapshot) {
      const key = indexKey(municipality, text(street.name).toLowerCase());
      if (!localStreets.has(key)) localStreets.set(key, []);
      localStreets.get(key).push(street);
      const spelling = indexKey(municipality, streetSpellingKey(street.name));
      if (!localSpellings.has(spelling)) localSpellings.set(spelling, []);
      localSpellings.get(spelling).push(street);
    }
  }
  const cache = new Map();
  const pending = new Map();
  let lastStart = 0;
  let tail = Promise.resolve();
  return async (rawStreet, rawLocality) => {
    const street = text(rawStreet);
    const locality = text(rawLocality);
    if (street.length < 2 || street.length > 120 || locality.length < 2 || locality.length > 120) {
      return { status: 400, body: { error: 'Enter a street name and municipality (2–120 characters each).' } };
    }
    const municipality = locality.toLowerCase();
    const local = localStreets.get(indexKey(municipality, street.toLowerCase()))
      ?? localSpellings.get(indexKey(municipality, streetSpellingKey(street)));
    if (local) {
      return { status: 200, body: { streets: local.map((match) => ({ ...match, locality })) } };
    }

    const key = JSON.stringify([street, locality]);
    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.result;
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 6) {
      return { status: 429, body: { error: 'Search is busy. Please try again in a moment.' } };
    }

    const job = tail.then(async () => {
      let failure;
      for (const endpoint of endpoints) {
        const wait = lastStart + 1100 - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        lastStart = Date.now();
        let response;
        try {
          response = await fetcher(endpoint, {
            method: 'POST',
            headers: { 'User-Agent': 'StreetMapper/1.0 (personal OpenStreetMap street organizer)' },
            body: new URLSearchParams({ data: buildQuery(street, locality) }),
            signal: AbortSignal.timeout(30000),
          });
        } catch (error) {
          console.warn(`[street-search] ${endpoint.host}:`, error instanceof Error ? error.message : String(error));
          const timedOut = error instanceof Error && error.name === 'TimeoutError';
          failure = { status: 503, body: { error: timedOut
            ? 'OpenStreetMap search timed out. Try again shortly.'
            : 'Search provider is unavailable. Try again shortly.' } };
          if (timedOut || error instanceof TypeError) continue;
          return failure;
        }
        if (!response.ok) {
          await response.body?.cancel();
          console.warn(`[street-search] ${endpoint.host}: HTTP ${response.status}`);
          failure = {
            status: 503,
            body: { error: `OpenStreetMap search is unavailable (HTTP ${response.status}). Try again shortly.` },
          };
          if (TRANSIENT_HTTP.has(response.status)) continue;
          return failure;
        }
        try {
          const result = { status: 200, body: { streets: readStreets(await response.json(), locality) } };
          if (cache.size >= 200) cache.delete(cache.keys().next().value);
          cache.set(key, { result, expires: Date.now() + 60 * 60 * 1000 });
          return result;
        } catch (error) {
          console.warn(`[street-search] ${endpoint.host}:`, error instanceof Error ? error.message : String(error));
          if (error instanceof Error && error.name === 'TimeoutError') {
            failure = { status: 503, body: { error: 'OpenStreetMap search timed out. Try again shortly.' } };
            continue;
          }
          const tooBroad = error instanceof Error && error.message.startsWith('Too many mapped sections.');
          return {
            status: tooBroad ? 422 : 503,
            body: { error: tooBroad ? error.message : 'Search could not return complete street lines. Try again shortly.' },
          };
        }
      }
      return failure;
    });
    tail = job.then(() => undefined, () => undefined);
    pending.set(key, job);
    try {
      return await job;
    } finally {
      pending.delete(key);
    }
  };
}
