import { readFileSync } from 'node:fs';
import { createSearch as createSearchCore } from './search-core.mjs';

export { isRoadType, buildQuery, readStreets } from './search-core.mjs';

const snapshots = Object.fromEntries(['tervuren', 'bertem'].map((municipality) => [
  municipality, JSON.parse(readFileSync(new URL(`./${municipality}-streets.json`, import.meta.url), 'utf8')),
]));

export function createSearch(options) {
  return createSearchCore({
    ...options,
    snapshots,
    userAgent: 'StreetMapper/1.0 (personal OpenStreetMap street organizer)',
  });
}
