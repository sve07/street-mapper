import { readFile } from 'node:fs/promises';
import { expect, Page, test } from '@playwright/test';

async function contents(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: download.suggestedFilename(), file: await readFile(await download.path()) };
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
  await page.goto('/');
});

test('creates ten distinct group colors and filters saved streets without affecting the map', async ({ page }) => {
  for (let n = 1; n <= 10; n++) {
    await page.getByLabel('New group').fill(`Round ${n}`);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
  }
  const swatches = await page.locator('.group-heading i').evaluateAll((nodes) => nodes.map(
    (node) => getComputedStyle(node).backgroundColor));
  expect(new Set(swatches).size).toBe(10);
  await page.getByLabel('Assign Mechelsestraat to a group').selectOption({ label: 'Round 10' });
  await page.getByLabel('Search saved streets').fill('MECHELS');
  await expect(page.getByText('1 of 44 shown')).toBeVisible();
  await page.getByLabel('Unassigned only').check();
  await expect(page.getByText('0 of 44 shown')).toBeVisible();
  await expect(page.getByText('No saved streets match these filters.')).toBeVisible();
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(44);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('.street-row')).toHaveCount(44);
});

test('sorts, recolors and confirms deletes without changing group membership', async ({ page }) => {
  const role = (name: string) => page.getByRole('article', { name, exact: true });
  await page.getByLabel('New group').fill('Zulu');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByLabel('Assign Mechelsestraat to a group').selectOption({ label: 'Zulu' });
  await expect(page.locator('path[stroke="#1157a9"]')).toHaveCount(1);
  await page.getByLabel('New group').fill('Alpha');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const headings = page.locator('.group-heading h3');
  await expect(headings).toHaveText(['Alpha', 'Zulu']);
  await expect(page.locator('path[stroke="#a83e20"]')).toHaveCount(1);
  await role('Zulu').getByRole('button', { name: 'Collapse Zulu' }).click();
  await role('Zulu').getByRole('button', { name: 'Rename group Zulu' }).click();
  await expect(role('Zulu').getByLabel('Name', { exact: true })).toBeFocused();
  await role('Zulu').getByLabel('Name', { exact: true }).fill('Aardvark');
  await role('Zulu').getByLabel('Name', { exact: true }).press('Enter');
  await expect(headings).toHaveText(['Aardvark', 'Alpha']);
  await expect(role('Aardvark').getByRole('button', { name: 'Rename group Aardvark' })).toBeFocused();
  await role('Aardvark').getByRole('button', { name: 'Expand Aardvark' }).click();
  await expect(page.locator('path[stroke="#1157a9"]')).toHaveCount(1);
  await expect(role('Aardvark').getByRole('list')).toContainText('Mechelsestraat');

  const dialog = page.getByRole('dialog', { name: 'Confirm deletion' });
  const deleteAlpha = role('Alpha').getByRole('button', { name: 'Delete group Alpha' });
  await deleteAlpha.click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription('Delete empty group "Alpha"?');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(role('Alpha')).toBeVisible();
  await expect(deleteAlpha).toBeFocused();
  await page.getByRole('button', { name: 'Permanently delete Mechelsestraat' }).click();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(role('Aardvark').getByRole('list')).toContainText('Mechelsestraat');
  await role('Aardvark').getByRole('button', { name: 'Collapse Aardvark' }).click();
  await role('Aardvark').getByRole('button', { name: 'Delete group Aardvark' }).click();
  await expect(dialog).toHaveAccessibleDescription('Delete "Aardvark"? Its streets will return to the library unassigned.');
  await expect(headings).toHaveText(['Aardvark', 'Alpha']);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(headings).toHaveText(['Alpha']);
  await expect(role('Alpha').locator('h3 i')).toHaveCSS('background-color', 'rgb(17, 87, 169)');
  await expect(page.getByLabel('Assign Mechelsestraat to a group')).toBeVisible();
  await deleteAlpha.click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.reload();
  await expect(headings).toHaveCount(0);
  await expect(page.getByLabel('House count for Mechelsestraat')).toBeVisible();
});

test('downloads real PNGs and multipage group PDF, then restores workspace from CSV', async ({ page }) => {
  await page.getByLabel('New group').fill('North Round');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByLabel('New group').fill('South Round');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const north = page.getByRole('article', { name: 'North Round' });
  const names = ['Mechelsestraat', 'Zittekestraat', 'Achterstraat', 'Plantsoendal', 'Ruysveld',
    'Glazemakerstraat', 'Oliestraat', 'Veeweidestraat', 'Rootstraat', 'Bosweg', 'Beeldekensgatstraat', 'Molenweg'];
  for (const name of names) {
    await page.getByLabel(`Assign ${name} to a group`).selectOption({ label: 'North Round' });
  }
  await page.getByLabel('Assign Tervuursesteenweg to a group').selectOption({ label: 'South Round' });
  await page.getByLabel('House count for Mechelsestraat').fill('0');
  await page.getByLabel('House count for Zittekestraat').fill('8');
  await expect(north).toContainText('8 known houses');
  const full = await contents(page, () => page.getByRole('button', { name: 'Export map PNG' }).click());
  const group = await contents(page, () => north.getByRole('button', { name: 'Export PNG map for North Round' }).click());
  for (const result of [full, group]) {
    expect(result.file.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(result.file.readUInt32BE(16)).toBe(1400);
  }
  const colors = await page.evaluate(async (buffers) => Promise.all(buffers.map(async (value) => {
    const image = await createImageBitmap(new Blob([new Uint8Array(value)], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    let rust = 0, blue = 0, greenery = 0, buildings = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] === 168 && pixels[i + 1] === 62 && pixels[i + 2] === 32) rust++;
      if (pixels[i] === 17 && pixels[i + 1] === 87 && pixels[i + 2] === 169) blue++;
      if (pixels[i] === 211 && pixels[i + 1] === 228 && pixels[i + 2] === 204) greenery++;
      if (pixels[i] === 223 && pixels[i + 1] === 216 && pixels[i + 2] === 203) buildings++;
    }
    return { rust, blue, greenery, buildings };
  })), [Array.from(full.file), Array.from(group.file)]);
  expect(colors[0].rust).toBeGreaterThan(100);
  expect(colors[1].rust).toBe(0);
  expect(colors[1].blue).toBeGreaterThan(100);
  for (const { greenery, buildings } of colors) {
    expect(greenery).toBeGreaterThan(100);
    expect(buildings).toBeGreaterThan(100);
  }
  const pdf = await contents(page, () => north.getByRole('button', { name: 'Export PDF for North Round' }).click());
  expect(pdf.name).toBe('street-mapper-North Round.pdf');
  const document = pdf.file.toString('latin1');
  expect(document).toMatch(/^%PDF-/);
  expect(document).toContain('/Title (North Round)');
  expect(document.match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);

  await page.getByText('Workspace CSV', { exact: true }).click();
  const csv = await contents(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  await page.getByLabel('House count for Mechelsestraat').fill('5');
  const upload = page.getByLabel('Workspace CSV file');
  await upload.setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('Not a backup') });
  await expect(page.getByRole('alert')).toContainText('CSV');
  await expect(page.getByLabel('House count for Mechelsestraat')).toHaveValue('5');
  page.once('dialog', (dialog) => dialog.accept());
  await upload.setInputFiles({ name: csv.name, mimeType: 'text/csv', buffer: csv.file });
  await expect(page.getByText('Imported 44 streets and 2 groups.')).toBeVisible();
  await expect(north).toContainText('8 known houses');
  await page.reload();
  await expect(page.getByLabel('House count for Mechelsestraat')).toHaveValue('0');
  await expect(page.getByLabel('House count for Achterstraat')).toHaveValue('');

  await page.getByLabel('House count for Mechelsestraat').fill('5');
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Map name').fill('Restored survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  await page.getByText('Workspace CSV', { exact: true }).click();
  page.once('dialog', async (dialog) => {
    expect(dialog.message()).toContain('only the selected map, "Restored survey"');
    await dialog.accept();
  });
  await upload.setInputFiles({ name: csv.name, mimeType: 'text/csv', buffer: csv.file });
  await expect(page.getByLabel('House count for Mechelsestraat')).toHaveValue('0');
  await page.getByRole('combobox', { name: 'Saved maps' }).selectOption({ label: 'Duisburg (Tervuren)' });
  await expect(page.getByLabel('House count for Mechelsestraat')).toHaveValue('5');
});

test('persists Dutch and collapsed groups and exports localized files', async ({ page }) => {
  await page.getByLabel('Language').selectOption('nl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await expect(page.getByRole('heading', { name: 'Stratenlijst' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Inzoomen' })).toBeVisible();
  await page.getByLabel('Nieuwe groep').fill('Ronde Noord');
  await page.getByRole('button', { name: 'Aanmaken' }).click();
  await page.getByLabel('Wijs Mechelsestraat toe aan een groep').selectOption({ label: 'Ronde Noord' });
  const group = page.getByRole('article', { name: 'Ronde Noord' });
  const list = group.getByRole('list', { name: 'Straten in Ronde Noord', includeHidden: true });
  await expect(list).toBeVisible();
  await group.getByRole('button', { name: 'Klap Ronde Noord in' }).press('Enter');
  await expect(list).toBeHidden();
  await expect(group.getByText('1 straat zonder aantal')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Taal')).toHaveValue('nl');
  await expect(group.getByRole('button', { name: 'Klap Ronde Noord open' })).toHaveAttribute('aria-expanded', 'false');
  const png = await contents(page, () => page.getByRole('button', { name: 'Kaart exporteren als PNG' }).click());
  expect(png.name).toBe('street-mapper-Duisburg (Tervuren).png');
  const pdf = await contents(page, () => group.getByRole('button', { name: 'Exporteer PDF voor Ronde Noord' }).click());
  expect(pdf.file.toString('latin1')).toContain('/Lang (nl-BE)');
  expect(pdf.file.toString('latin1')).toContain('/Subject (Street Mapper: groepskaart en stratenlijst)');
  await group.getByRole('button', { name: 'Klap Ronde Noord open' }).click();
  await expect(list).toContainText('Mechelsestraat');
  await page.getByText('Werkruimte-CSV', { exact: true }).click();
  const csv = await contents(page, () => page.getByRole('button', { name: 'CSV exporteren' }).click());
  expect(csv.file.toString('utf8')).toContain('Type,ID,Naam,Gemeente,Notitie,Huizen,Groeps-ID,Groepsvolgnummer,Kleur,Lijnen-JSON');
  await page.getByLabel('Taal').selectOption('en');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByLabel('Workspace CSV file').setInputFiles({ name: csv.name, mimeType: 'text/csv', buffer: csv.file });
  await expect(page.getByText('Imported 44 streets and 1 group.')).toBeVisible();
});

test('looks up street CSV geometry, reports missing rows without saving, and merges by street identity', async ({ page }) => {
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Map name').fill('CSV survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  const search = page.getByRole('form', { name: 'Find streets' });
  const streetImport = search.locator('xpath=following-sibling::*[1]');
  await streetImport.getByText('Import streets', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Import CSV', exact: true })).toBeHidden();
  await page.getByLabel('Default municipality for CSV').fill('Test Town');
  const file = page.getByLabel('Street list CSV file');
  const send = async (rows: string) => {
    await file.setInputFiles({ name: 'streets.csv', mimeType: 'text/csv', buffer: Buffer.from(`Name,Houses,GroupName\n${rows}`) });
    await streetImport.getByRole('button', { name: 'Import streets from CSV', exact: true }).click();
  };
  await send('Survey Street,7,North\nMissing Lane,0,North');
  await expect(page.getByRole('alert')).toContainText('CSV record 3: No mapped street found for "Missing Lane"');
  await expect(page.locator('.street-row')).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(0);

  await send('Survey Street,7,North\nMarker Lane,0,North');
  await expect(page.getByText('Imported 2 streets into CSV survey.')).toBeVisible();
  const north = page.getByRole('article', { name: 'North' });
  await expect(north).toContainText('7 houses');
  await expect(north.locator('.group-street button.street-link')).toHaveText(['Survey Street 7 houses', 'Marker Lane 0 houses']);
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(2);
  await expect(page.locator('path.leaflet-interactive').first()).toHaveAttribute('d', /M[\d.-]+ [\d.-]+L/);

  await send('Survey Street,9,');
  await expect(page.getByText('Imported 1 street into CSV survey.')).toBeVisible();
  await page.reload();
  await expect(page.locator('.street-row')).toHaveCount(2);
  await expect(page.getByLabel('House count for Survey Street')).toHaveValue('9');
  await expect(page.getByLabel('Assign Survey Street to a group')).toBeVisible();
  await expect(north.locator('.group-street')).toHaveCount(1);
  await page.getByRole('combobox', { name: 'Saved maps' }).selectOption({ label: 'Duisburg (Tervuren)' });
  await expect(page.locator('.street-row')).toHaveCount(44);
});

test('imports streets across municipalities in one CSV, using the offline indexes', async ({ page }) => {
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Map name').fill('Vossem survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  await page.getByText('Import streets', { exact: true }).click();
  await page.getByLabel('Street list CSV file').setInputFiles({
    name: 'vossem.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Name,Houses,GroupName,Municipality\nOude Voordelaan,12,Vossem,Tervuren\nKeiberg,8,Vossem,Tervuren\nSint Hubertuslaan,5,Vossem,Tervuren\nMarker Lane,2,Outside,Test Town\nHeggestraat,4,Leefdaal,Bertem'),
  });
  await page.getByRole('button', { name: 'Import streets from CSV' }).click();
  await expect(page.getByText('Imported 5 streets into Vossem survey.')).toBeVisible();
  await expect(page.getByRole('article', { name: 'Vossem' })).toContainText('25 houses');
  await expect(page.getByLabel('House count for Sint-Hubertuslaan')).toHaveValue('5');
  await expect(page.getByRole('article', { name: 'Outside' })).toContainText('2 houses');
  await expect(page.getByRole('article', { name: 'Leefdaal' })).toContainText('Heggestraat');
  await expect(page.getByLabel('House count for Heggestraat')).toHaveValue('4');
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(5);
});

test('exports Kolvenrodestraat and Heggestraat with a background across the whole map', async ({ page }) => {
  await page.getByText('Import streets', { exact: true }).click();
  await page.getByLabel('Street list CSV file').setInputFiles({
    name: 'rounds.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Name,Houses,GroupName,Municipality\nKolvenrodestraat,46,Ronde 7,Tervuren\nHeggestraat,4,Leefdaal,Bertem'),
  });
  await page.getByRole('button', { name: 'Import streets from CSV' }).click();
  await expect(page.getByText('Imported 2 streets into Duisburg (Tervuren).')).toBeVisible();
  for (const name of ['Ronde 7', 'Leefdaal']) {
    const group = page.getByRole('article', { name, exact: true });
    const png = await contents(page, () => group.getByRole('button', { name: `Export PNG map for ${name}` }).click());
    const coverage = await page.evaluate(async (file) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(file)], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(36, 124, 1328, 734).data;
      let grid = 0, upperBuildings = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
        if (r === 230 && g === 238 && b === 235) grid++;
        if (i < pixels.length / 2 && r === 223 && g === 216 && b === 203) upperBuildings++;
      }
      return { grid, upperBuildings };
    }, Array.from(png.file));
    expect(coverage.grid).toBe(0);
    expect(coverage.upperBuildings).toBeGreaterThan(100);
  }
  const pdf = await contents(page, () => page.getByRole('button', { name: 'Export PDF for Ronde 7' }).click());
  expect(pdf.file.toString('latin1')).toContain('/Width 1400');
});

test('recovers from a missing lazy chunk without losing saved data', async ({ page }) => {
  await page.getByLabel('House count for Mechelsestraat').fill('17');
  await page.getByText('Workspace CSV', { exact: true }).click();
  const chunks = '**/chunk-*.js';
  await page.route(chunks, (route) => route.fulfill({ status: 404 }));
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const error = page.getByRole('alert');
  await expect(error).toContainText('File tools could not load. Reload the app and try again.');
  await page.unroute(chunks);
  await error.getByRole('button', { name: 'Reload app' }).click();
  await expect(page.getByLabel('House count for Mechelsestraat')).toHaveValue('17');
  await expect(error).toHaveCount(0);
  await page.getByText('Workspace CSV', { exact: true }).click();
  const csv = await contents(page, () => page.getByRole('button', { name: 'Export CSV' }).click());
  expect(csv.file.toString('utf8')).toContain('Mechelsestraat,Duisburg (Tervuren),,17,');
});
