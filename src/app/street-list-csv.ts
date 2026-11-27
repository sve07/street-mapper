import Papa from 'papaparse';
import { DUISBURG_STARTER } from './duisburg-starter';
import { Translate } from './i18n';
import { Group, GROUP_COLORS, orderGroups, parseHouseCount, Street, StreetShape, Workspace } from './workspace';

const columns = ['Name', 'Houses', 'GroupName'];
const maxStreets = 50;

export interface StreetListRow {
  record: number;
  name: string;
  houses: number | null;
  groupName: string;
  municipality: string;
}

function nameKey(value: string) {
  return value.trim().replace(/\s+/g, ' ').normalize('NFC').toLocaleLowerCase('nl-BE');
}

function streetSpellingKey(value: string) {
  return nameKey(value.replace(/\p{Dash_Punctuation}/gu, ' '));
}

function rowError(t: Translate, record: number, error: string) {
  return new Error(t('CSV record {row}: {error}', { row: record, error }));
}

export function parseStreetList(csv: string, t: Translate, defaultMunicipality = ''): StreetListRow[] {
  const { data: [rawHeader, ...rows], errors } = Papa.parse<string[]>(csv, {
    delimitersToGuess: [',', ';'], skipEmptyLines: 'greedy',
  });
  if (errors.length) throw new Error(t('Could not read the CSV. Check that its cells and quotes are intact.'));
  const header = rawHeader?.map((name) => name.trim());
  const municipalityIndex = header?.indexOf('Municipality') ?? -1;
  if (header?.length !== columns.length + Number(municipalityIndex >= 0) ||
      !columns.every((name) => header.includes(name))) {
    throw new Error(t('Use Name, Houses, GroupName and optionally Municipality as CSV columns.'));
  }
  if (!rows.length) throw new Error(t('The CSV has no streets to import.'));
  if (rows.length > maxStreets) throw new Error(t('Import at most {count} streets per file.', { count: maxStreets }));
  const indexes = columns.map((name) => header.indexOf(name));
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const record = index + 2;
    if (row.length !== header.length) throw rowError(t, record, t('Wrong number of columns.'));
    const [name, rawHouses, groupName] = indexes.map((i) => row[i].trim());
    const municipality = row[municipalityIndex]?.trim() || defaultMunicipality.trim();
    if (name.length < 2 || name.length > 120 || /\p{Cc}/u.test(name)) {
      throw rowError(t, record, t('Name must contain 2–120 characters on one line.'));
    }
    if (groupName.length > 48 || /\p{Cc}/u.test(groupName)) {
      throw rowError(t, record, t('GroupName must contain at most 48 characters on one line.'));
    }
    const houses = parseHouseCount(rawHouses);
    if (houses === undefined) throw rowError(t, record, t('Houses must be blank or a whole number from 0 to 999,999.'));
    if (municipality.length < 2 || municipality.length > 120 || /\p{Cc}/u.test(municipality)) {
      throw rowError(t, record, t('Enter Municipality in this row or set a default municipality (2–120 characters on one line).'));
    }
    const key = JSON.stringify([nameKey(municipality), nameKey(name)]);
    if (seen.has(key)) throw rowError(t, record, t('Duplicate street name "{name}".', { name }));
    seen.add(key);
    return { record, name, houses, groupName, municipality };
  });
}

interface ResolvedStreet {
  row: StreetListRow;
  shape: StreetShape;
}

export async function resolveStreetList(
  rows: StreetListRow[], state: Workspace, t: Translate,
  progress: (current: number) => void, lookup: (name: string, municipality: string) => Promise<StreetShape[]>,
): Promise<ResolvedStreet[]> {
  const resolved: ResolvedStreet[] = [];
  const ids = new Set<string>();
  for (const [index, row] of rows.entries()) {
    progress(index + 1);
    const key = nameKey(row.name);
    const municipalityKey = nameKey(row.municipality);
    const matchesRow = (street: StreetShape) =>
      nameKey(street.locality) === municipalityKey && nameKey(street.name) === key;
    let matches: StreetShape[] = state.streets.filter(matchesRow);
    if (!matches.length) {
      matches = DUISBURG_STARTER.filter(matchesRow).map(({ osmWayIds, ...street }) => street);
    }
    if (!matches.length) {
      try {
        const spelling = streetSpellingKey(row.name);
        matches = (await lookup(row.name, row.municipality)).filter((street) => streetSpellingKey(street.name) === spelling);
      } catch (error) {
        console.warn('Street CSV lookup failed.', error);
        const detail = error instanceof TypeError || error instanceof SyntaxError
          ? t('Could not reach street search. Check your connection and try again.')
          : error instanceof Error ? error.message : t('Search failed. Try again shortly.');
        throw rowError(t, row.record, t('Could not look up "{name}": {error}', { name: row.name, error: detail }));
      }
    }
    if (matches.length !== 1) {
      const message = matches.length
        ? 'Multiple mapped matches for "{name}". Add the right match using street search first.'
        : 'No mapped street found for "{name}". Check the street and municipality spelling.';
      throw rowError(t, row.record, t(message, { name: row.name }));
    }
    const [shape] = matches;
    if (ids.has(shape.id)) throw rowError(t, row.record, t('More than one row identifies the same mapped street: "{name}".', { name: row.name }));
    ids.add(shape.id);
    resolved.push({ row, shape });
  }
  return resolved;
}

export function mergeStreetList(state: Workspace, resolved: ResolvedStreet[], t: Translate): Workspace {
  const streets = new Map(state.streets.map((street) => [street.id, street]));
  const imported = new Set(resolved.map(({ shape }) => shape.id));
  const groups = state.groups.map((group) => ({
    ...group, streetIds: group.streetIds.filter((id) => !imported.has(id)),
  }));
  const byName = new Map<string, Group[]>();
  for (const group of groups) {
    const key = nameKey(group.name);
    byName.set(key, [...(byName.get(key) ?? []), group]);
  }
  for (const { row, shape } of resolved) {
    const prior = streets.get(shape.id);
    const street: Street = { ...(prior ?? shape), houses: row.houses };
    streets.set(street.id, street);
    if (!row.groupName) continue;
    const key = nameKey(row.groupName);
    const matches = byName.get(key) ?? [];
    if (matches.length > 1) {
      throw rowError(t, row.record, t('More than one group is named "{name}". Rename a group and try again.', { name: row.groupName }));
    }
    let group = matches[0];
    if (!group) {
      group = { id: `group-${crypto.randomUUID()}`, name: row.groupName, color: GROUP_COLORS[0].hex, streetIds: [] };
      groups.push(group);
      byName.set(key, [group]);
    }
    group.streetIds.push(street.id);
  }
  return orderGroups({ ...state, streets: [...streets.values()], groups });
}
