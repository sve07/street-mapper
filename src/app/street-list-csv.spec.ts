import { expect, it } from 'vitest';
import { translator } from './i18n';
import { parseStreetList } from './street-list-csv';

const t = translator('en');

it('accepts spreadsheet CSV while keeping zero distinct from an unknown count', () => {
  expect(parseStreetList('\uFEFFGroupName;Name;Houses\n"Round; North";Survey Street;0\n;Marker Lane;', t, 'Test Town')).toEqual([
    { record: 2, name: 'Survey Street', houses: 0, groupName: 'Round; North', municipality: 'Test Town' },
    { record: 3, name: 'Marker Lane', houses: null, groupName: '', municipality: 'Test Town' },
  ]);
});

it('rejects duplicate names, invalid counts and unexpected columns with useful errors', () => {
  expect(() => parseStreetList('Name,Houses,GroupName,Municipality\nSurvey Street,5,North,Test Town\nsurvey  street,0,West,', t, 'test town'))
    .toThrow('CSV record 3: Duplicate street name');
  expect(() => parseStreetList('Name,Houses,GroupName\nSurvey Street,1.5,North', t))
    .toThrow('CSV record 2: Houses must be blank or a whole number');
  expect(() => parseStreetList('ID,Name,Houses,GroupName\n1,Survey Street,1,North', t))
    .toThrow('Use Name, Houses, GroupName and optionally Municipality');
});

it('allows the same street name in different municipalities and flags rows with no municipality', () => {
  const csv = 'Name,Houses,GroupName,Municipality\nKerkstraat,5,North,Bertem\nKerkstraat,0,West,';
  expect(parseStreetList(csv, t, 'Tervuren').map((row) => row.municipality)).toEqual(['Bertem', 'Tervuren']);
  expect(() => parseStreetList(csv, t)).toThrow('CSV record 3: Enter Municipality');
});
