import Papa from 'papaparse';
import { Language, translator } from './i18n';
import { Group, GROUP_COLORS, isStreetShape, isWorkspace, orderGroups, parseHouseCount, Street, Workspace } from './workspace';

const columns = ['Type', 'ID', 'Name', 'Municipality', 'Note', 'Houses', 'Group ID', 'Group position', 'Color', 'Lines JSON'];
const format = 'street-mapper-v1';
const formula = /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/u;

function spreadsheetSafe(value: string) {
  return value.startsWith("'") || formula.test(value) ? "'" + value : value;
}

function restoreText(value: string) {
  return value.startsWith("'") && (value[1] === "'" || formula.test(value.slice(1))) ? value.slice(1) : value;
}

export function exportWorkspaceCsv(state: Workspace, language: Language = 'en'): string {
  const t = translator(language);
  const memberships = new Map<string, { group: string; position: string }>();
  const rows = [columns.map((column) => t(column)), ['workspace', format, '', '', '', '', '', '', '', '']];
  for (const group of state.groups) {
    rows.push(['group', group.id, spreadsheetSafe(group.name), '', '', '', '', '', group.color, '']);
    group.streetIds.forEach((id, index) => memberships.set(id, { group: group.id, position: String(index + 1) }));
  }
  for (const street of state.streets) {
    const membership = memberships.get(street.id);
    rows.push([
      'street', street.id, spreadsheetSafe(street.name), spreadsheetSafe(street.locality),
      spreadsheetSafe(street.note ?? ''), String(street.houses ?? ''), membership?.group ?? '',
      membership?.position ?? '', '', JSON.stringify(street.lines),
    ]);
  }
  return '\uFEFF' + Papa.unparse(rows);
}

const validId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

export function importWorkspaceCsv(csv: string, language: Language = 'en'): Workspace {
  const t = translator(language);
  const { data, errors } = Papa.parse<string[]>(csv, { skipEmptyLines: 'greedy' });
  if (errors.length) throw new Error(t('Could not read the CSV. Check that its cells and quotes are intact.'));
  const [header, version, ...rows] = data;
  const localized = columns.map((column) => translator('nl')(column));
  const schema = [columns, localized].find((names) => header?.length === names.length && names.every((name) => header.includes(name)));
  if (!schema) {
    throw new Error(t('Use a Street Mapper CSV with the original column names. Export a CSV to get the format.'));
  }
  const ordered = (row: string[]) => schema.map((name) => row[header.indexOf(name)]);
  if (!version || version.length !== columns.length || ordered(version)[0] !== 'workspace' || ordered(version)[1] !== format) {
    throw new Error(t('This CSV is missing the Street Mapper workspace version row.'));
  }

  const streets: Street[] = [];
  const groups: Group[] = [];
  const groupRows = new Map<string, { id: string; position: number; row: number }[]>();
  const streetIds = new Set<string>();
  const groupIds = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const rowNumber = index + 3;
    const invalid = (message: string): never => {
      throw new Error(t('CSV record {row}: {error}', { row: rowNumber, error: t(message) }));
    };
    if (row.length !== columns.length) invalid('Wrong number of columns.');
    const [type, id, name, locality, note, houses, groupId, position, , geometry] = ordered(row);
    if (!validId.test(id) || !restoreText(name).trim()) invalid('An ID and a name are required.');
    if (type === 'group') {
      if (groupIds.has(id)) invalid('Duplicate group ID.');
      groups.push({ id, name: restoreText(name), color: GROUP_COLORS[0].hex, streetIds: [] });
      groupIds.add(id);
    } else if (type === 'street') {
      if (streetIds.has(id)) invalid('Duplicate street ID.');
      const count = parseHouseCount(houses);
      if (count === undefined) return invalid('Houses must be blank or a whole number from 0 to 999,999.');
      let lines: unknown;
      try { lines = JSON.parse(geometry); }
      catch { return invalid('Invalid Lines JSON. Keep the exported street geometry intact.'); }
      const street = {
        id, name: restoreText(name), locality: restoreText(locality),
        ...(note ? { note: restoreText(note) } : {}),
        lines, sectionCount: Array.isArray(lines) ? lines.length : 0,
      };
      if (!isStreetShape(street)) return invalid('Invalid street line coordinates.');
      streets.push({ ...street, houses: count });
      streetIds.add(id);
      if (groupId || position) {
        const rank = Number(position);
        if (!validId.test(groupId) || !/^[1-9]\d*$/.test(position) || !Number.isSafeInteger(rank)) {
          invalid('Assigned streets need a group ID and a positive group position.');
        }
        const members = groupRows.get(groupId) ?? [];
        members.push({ id, position: rank, row: rowNumber });
        groupRows.set(groupId, members);
      }
    } else {
      invalid('Unknown record type.');
    }
  }
  for (const [groupId, members] of groupRows) {
    if (!groupIds.has(groupId)) throw new Error(t('CSV record {row} references a missing group.', { row: members[0].row }));
  }
  for (const group of groups) {
    const members = (groupRows.get(group.id) ?? []).sort((a, b) => a.position - b.position);
    if (new Set(members.map(({ position }) => position)).size !== members.length) {
      throw new Error(t('Group "{name}" has duplicate positions.', { name: group.name }));
    }
    group.streetIds = members.map(({ id }) => id);
  }
  const state = { streets, groups, duisburgStarterLoaded: true } as const;
  if (!isWorkspace(state)) throw new Error(t('Invalid workspace.'));
  return orderGroups(state);
}
