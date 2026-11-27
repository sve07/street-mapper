import { expect, it } from 'vitest';
import { DUISBURG_STARTER, withDuisburgStarter } from './duisburg-starter';
import { deleteStreet, isWorkspace, Workspace } from './workspace';

it('loads 44 unique, unassigned Duisburg streets with one or more real lines each', () => {
  const imported = withDuisburgStarter({ streets: [], groups: [] });
  expect(imported.streets).toHaveLength(44);
  expect(new Set(imported.streets.map(({ name }) => name)).size).toBe(44);
  expect(isWorkspace(imported)).toBe(true);
  expect(imported.groups).toEqual([]);
  expect(imported.streets.every(({ houses, lines }) =>
    houses === null && lines.every((line) => line.every(([lat, lon]) =>
      lat > 50.79 && lat < 50.84 && lon > 4.52 && lon < 4.59)))).toBe(true);
});

it('uses the local intersections for the two qualified entries', () => {
  const golf = DUISBURG_STARTER.find(({ name }) => name === 'Tervuursesteenweg')!;
  const hertswegen = DUISBURG_STARTER.find(({ name }) => name === 'Hertswegenstraat')!;
  expect(golf.lines.flat().reduce((min, point) => Math.min(min, point[1]), Infinity)).toBe(4.5340481);
  expect(hertswegen.lines.flat()).toContainEqual([50.8176014, 4.5340481]);
  const katharina = DUISBURG_STARTER.find(({ name }) => name === 'Sint-Katharinaweg')!;
  const oliestraat = DUISBURG_STARTER.find(({ name }) => name === 'Oliestraat')!;
  expect(katharina.lines.flat().some(([lat, lon]) => oliestraat.lines.flat().some(
    ([otherLat, otherLon]) => lat === otherLat && lon === otherLon))).toBe(true);
});

it('preserves existing section IDs, counts and groups without restoring a deleted starter street', () => {
  const { osmWayIds, ...first } = DUISBURG_STARTER[0];
  const saved = { ...first, id: `way-${osmWayIds[1]}`, houses: 12 };
  const state: Workspace = {
    streets: [saved],
    groups: [{ id: 'one', name: 'One', color: '#1157a9', streetIds: [saved.id] }],
  };
  const imported = withDuisburgStarter(state);
  expect(imported.streets).toHaveLength(44);
  expect(imported.streets[0]).toBe(saved);
  expect(imported.groups).toBe(state.groups);
  const deleted = deleteStreet(imported, saved.id);
  expect(withDuisburgStarter(JSON.parse(JSON.stringify(deleted))).streets).toHaveLength(43);
});
