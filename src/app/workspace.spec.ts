import { describe, expect, it } from 'vitest';
import { deleteStreet, Group, parseHouseCount, placeStreet, Street, summarize, Workspace } from './workspace';

const street = (id: string, houses: number | null): Street =>
  ({ id, houses, name: id, locality: 'Town', sectionCount: 1, lines: [[[50, 4], [50.1, 4.1]]] });
const group = (id: string, streetIds: string[]): Group =>
  ({ id, streetIds, name: id, color: '#1157a9' });
const initial: Workspace = {
  streets: [street('a', 4), street('b', null), street('c', 0)],
  groups: [group('one', ['a', 'b']), group('two', [])],
};

describe('street grouping', () => {
  it('reorders, then transfers without duplicating assignment, and unassigns without deleting', () => {
    const reordered = placeStreet(initial, 'a', 'one', 1);
    expect(reordered.groups[0].streetIds).toEqual(['b', 'a']);
    const moved = placeStreet(reordered, 'a', 'two', 0);
    expect(moved.groups.map(({ streetIds }) => streetIds)).toEqual([['b'], ['a']]);
    const unassigned = placeStreet(moved, 'a', null);
    expect(unassigned.groups[1].streetIds).toEqual([]);
    expect(unassigned.streets).toEqual(initial.streets);
  });

  it('permanently removes both geometry and group references', () => {
    const deleted = deleteStreet(initial, 'a');
    expect(deleted.groups[0].streetIds).toEqual(['b']);
    expect(deleted.streets.map(({ id }) => id)).toEqual(['b', 'c']);
  });

  it('distinguishes zero, missing and invalid counts in totals', () => {
    const index = new Map(initial.streets.map((item) => [item.id, item]));
    expect(summarize(['a', 'b', 'c'], index)).toEqual({ houses: 4, unknown: 1 });
    expect(['0', '', '-1', '4.2'].map(parseHouseCount)).toEqual([0, null, undefined, undefined]);
  });
});
