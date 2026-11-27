import { expect, it } from 'vitest';
import { exportWorkspaceCsv, importWorkspaceCsv } from './workspace-csv';
import { Workspace } from './workspace';

const workspace: Workspace = {
  duisburgStarterLoaded: true,
  groups: [
    { id: 'g1', name: '=ROUND(3,1)', color: '#1157a9', streetIds: ['s2', 's1'] },
    { id: 'g2', name: 'Empty', color: '#a83e20', streetIds: [] },
  ],
  streets: [
    { id: 's1', name: 'Rue "Église", Nord', locality: 'Duisburg', note: 'Two\nlines', houses: 0, sectionCount: 1, lines: [[[50, 4], [51, 4]]] },
    { id: 's2', name: "'@Street", locality: 'Tervuren', note: ' =2+2', houses: null, sectionCount: 2, lines: [[[50, 4], [51, 4]], [[50.5, 4.1], [50.6, 4.2]]] },
  ],
};

it('round-trips a spreadsheet-safe CSV including geometry, unknown vs zero, group order and empty groups', () => {
  const csv = exportWorkspaceCsv(workspace);
  expect(csv).toContain(`"'=ROUND(3,1)"`);
  expect(csv).toContain(`''@Street`);
  expect(importWorkspaceCsv(csv)).toEqual(workspace);
  expect(importWorkspaceCsv(exportWorkspaceCsv({ streets: [], groups: [] }))).toEqual({
    streets: [], groups: [], duisburgStarterLoaded: true,
  });
});

it('rejects malformed imported geometry and inconsistent group membership', () => {
  const csv = exportWorkspaceCsv(workspace);
  expect(() => importWorkspaceCsv(csv.replace('[[[50,4],[51,4]]]', '[]'))).toThrow(/line coordinates/);
  expect(() => importWorkspaceCsv(csv.replace(',0,g1,2,', ',0,unknown,2,'))).toThrow(/missing group/);
  expect(() => importWorkspaceCsv(csv.replace(',0,g1,2,', ',0,g1,1,'))).toThrow(/duplicate positions/);
});

it('imports either language regardless of the selected interface language', () => {
  expect(importWorkspaceCsv(exportWorkspaceCsv(workspace, 'nl'), 'en')).toEqual(workspace);
  expect(importWorkspaceCsv(exportWorkspaceCsv(workspace, 'en'), 'nl')).toEqual(workspace);
  expect(() => importWorkspaceCsv('invalid', 'nl')).toThrow(/CSV kon niet worden gelezen/);
});

it('ignores legacy manual CSV colors and recalculates them by group name', () => {
  const legacy = {
    ...workspace,
    groups: [...workspace.groups].reverse().map((group) => ({ ...group, color: '#007c8e' })),
  };
  expect(importWorkspaceCsv(exportWorkspaceCsv(legacy))).toEqual(workspace);
});
