import { expect, Locator, Page, test } from '@playwright/test';

async function drag(page: Page, handle: Locator, target: Locator, relativeY = .5) {
  await handle.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height * relativeY, { steps: 24 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
});

test('drag, reorder, move, count, persist, unassign and delete', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Map name').fill('Survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  await page.getByLabel('Street name').fill('Survey Street');
  await page.getByLabel('Municipality', { exact: true }).fill('Test Town');
  await page.getByRole('button', { name: 'Search OpenStreetMap' }).click();
  await page.getByRole('button', { name: 'Preview Survey Street, match 1' }).click();
  await expect(page.locator('path.leaflet-interactive')).toHaveAttribute('stroke-dasharray', '7 6');
  await page.getByRole('button', { name: 'Add Survey Street, match 1' }).click();
  await expect(page.getByRole('button', { name: 'Add Survey Street, match 1' })).toBeDisabled();
  await page.getByLabel('Street name').fill('Marker Lane');
  await page.getByRole('button', { name: 'Search OpenStreetMap' }).click();
  await page.getByRole('button', { name: 'Add Marker Lane, match 1' }).click();
  for (const name of ['North', 'South']) {
    await page.getByLabel('New group').fill(name);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
  }
  const library = page.getByRole('region', { name: 'Street library' });
  const north = page.getByRole('article', { name: 'North' });
  const south = page.getByRole('article', { name: 'South' });
  const northList = north.getByRole('list');
  const southList = south.getByRole('list');
  const surveyRow = library.locator('.street-row').filter({ hasText: 'Survey Street' });
  const markerRow = library.locator('.street-row').filter({ hasText: 'Marker Lane' });
  await drag(page, surveyRow.locator('.grip'), northList);
  await expect(northList.locator('.group-street')).toContainText('Survey Street');
  await expect(surveyRow.getByText('North', { exact: true })).toBeVisible();
  await page.getByLabel('House count for Survey Street').fill('7');
  await expect(north).toContainText('7 houses');
  await drag(page, markerRow.locator('.grip'), northList, .95);
  await expect(northList.locator('.group-street').first()).toContainText('Survey Street');
  await expect(north).toContainText('7 known houses · 1 street missing a count');
  await page.getByLabel('House count for Marker Lane').fill('0');
  await expect(north).toContainText('7 houses');
  await drag(page, northList.locator('.group-street').filter({ hasText: 'Marker Lane' }).locator('.grip'), northList, .08);
  await expect(northList.locator('.group-street').first()).toContainText('Marker Lane');
  await drag(page, northList.locator('.group-street').filter({ hasText: 'Survey Street' }).locator('.grip'), southList);
  await expect(south).toContainText('7 houses');
  await expect(page.locator('path[stroke="#a83e20"]')).toHaveCount(1);
  await page.reload();
  await expect(south).toContainText('7 houses');
  await expect(north).toContainText('0 houses');
  await expect(page.getByLabel('House count for Marker Lane')).toHaveValue('0');
  await south.getByLabel('Move or unassign Survey Street').selectOption({ label: 'Unassign' });
  await expect(surveyRow.getByLabel('Assign Survey Street to a group')).toBeVisible();
  await expect(page.locator('path[stroke-dasharray="7 6"]')).toHaveCount(1);
  await surveyRow.getByLabel('Assign Survey Street to a group').selectOption({ label: 'North' });
  await library.getByRole('button', { name: 'Permanently delete Survey Street' }).click();
  await page.getByRole('dialog', { name: 'Confirm deletion' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(northList).not.toContainText('Survey Street');
  await expect(surveyRow).toHaveCount(0);
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(1);
});

test('mobile layout, submit-only search, and provider error', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let requests = 0;
  await page.route('**/api/streets?*', (route) => {
    requests++;
    return route.fulfill({ status: 503, json: { error: 'Search provider is unavailable. Try again shortly.' } });
  });
  await page.goto('/');

  await page.getByLabel('Street name').fill('Survey Street');
  await page.getByLabel('Municipality', { exact: true }).fill('Test Town');
  expect(requests).toBe(0);
  await page.getByRole('button', { name: 'Search OpenStreetMap' }).click();
  await expect(page.getByRole('alert')).toHaveText('Search provider is unavailable. Try again shortly.');
  expect(requests).toBe(1);
  const dimensions = await page.locator('html').evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(dimensions[0]).toBe(dimensions[1]);
  await page.getByRole('button', { name: 'New map' }).click();
  await expect(page.getByLabel('Map name')).toBeFocused();
  expect(await page.locator('html').evaluate((element) => element.scrollWidth)).toBe(dimensions[1]);
  await page.getByLabel('Map name').press('Escape');
  await expect(page.getByRole('button', { name: 'New map' })).toBeFocused();
  await page.getByRole('link', { name: 'Groups', exact: true }).click();
  await expect(page.getByLabel('New group')).toBeInViewport();
  const name = 'A long group name for the south side of town';
  await page.getByLabel('New group').fill(name);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const title = (await page.getByRole('button', { name: `Collapse ${name}` }).boundingBox())!;
  const edit = (await page.getByRole('button', { name: `Rename group ${name}` }).boundingBox())!;
  const remove = (await page.getByRole('button', { name: `Delete group ${name}` }).boundingBox())!;
  expect(title.x + title.width).toBeLessThanOrEqual(edit.x);
  expect(edit.x + edit.width).toBeLessThanOrEqual(remove.x);
  expect(remove.x + remove.width).toBeLessThanOrEqual(dimensions[1]);
  expect([edit.width, edit.height, remove.width, remove.height]).toEqual([44, 44, 44, 44]);
});

test('migrates existing data and saves separate maps across reloads', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('street-mapper.workspace.v1')) return;
    localStorage.setItem('street-mapper.workspace.v1', JSON.stringify({
      duisburgStarterLoaded: true,
      streets: [{
        id: 'legacy-street', name: 'Legacy Street', locality: 'Tervuren', houses: 12,
        lines: [[[50.8, 4.52], [50.81, 4.53]]], sectionCount: 1,
      }],
      groups: [{ id: 'legacy-group', name: 'Legacy Round', color: '#1157a9', streetIds: ['legacy-street'] }],
    }));
    localStorage.setItem('street-mapper.preferences.v1', JSON.stringify({ language: 'en', collapsed: ['legacy-group'] }));
  });
  await page.goto('/');
  const maps = page.getByRole('combobox', { name: 'Saved maps' });
  const legacy = page.getByRole('article', { name: 'Legacy Round' });
  await expect(maps.locator('option:checked')).toHaveText('Duisburg (Tervuren)');
  await expect(legacy).toContainText('12 houses');
  await expect(legacy.getByRole('button', { name: 'Expand Legacy Round' })).toBeVisible();
  await page.getByRole('button', { name: 'New map' }).click();
  await page.getByLabel('Map name').fill('Second survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  await expect(maps.locator('option:checked')).toHaveText('Second survey');
  await expect(page.locator('.street-row')).toHaveCount(0);
  await expect(legacy).toHaveCount(0);
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(0);
  await page.getByLabel('Street name').fill('Survey Street');
  await page.getByLabel('Municipality', { exact: true }).fill('Test Town');
  await page.getByRole('button', { name: 'Search OpenStreetMap' }).click();
  await page.getByRole('button', { name: 'Add Survey Street, match 1' }).click();
  await page.getByLabel('New group').fill('Second Round');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByLabel('Assign Survey Street to a group').selectOption({ label: 'Second Round' });
  await page.getByLabel('House count for Survey Street').fill('4');
  const rename = page.getByRole('button', { name: 'Rename map' });
  await rename.click();
  const name = page.getByLabel('Map name');
  await expect(name).toHaveValue('Second survey');
  await expect(name).toBeFocused();
  await name.fill('Discarded name');
  await name.press('Escape');
  await expect(rename).toBeFocused();
  await expect(maps.locator('option:checked')).toHaveText('Second survey');
  await rename.click();
  await name.fill('  South survey  ');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(maps.locator('option:checked')).toHaveText('South survey');
  await page.reload();
  await expect(maps.locator('option:checked')).toHaveText('South survey');
  await expect(page.getByRole('article', { name: 'Second Round' })).toContainText('4 houses');
  await expect(page.getByLabel('House count for Legacy Street')).toHaveCount(0);
  await maps.selectOption({ label: 'Duisburg (Tervuren)' });
  await expect(legacy).toContainText('12 houses');
  await expect(legacy.getByRole('button', { name: 'Expand Legacy Round' })).toBeVisible();
  await expect(page.getByLabel('House count for Survey Street')).toHaveCount(0);
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(1);
});

test('confirms map deletion, preserves other maps and persists an empty collection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const name of ['New map', 'Rename map', 'Delete map']) {
    const control = page.getByRole('button', { name, exact: true });
    await expect(control).toHaveText('');
    await expect(control).toHaveAttribute('title', name);
    await expect(control.locator('svg')).toBeVisible();
    const box = (await control.boundingBox())!;
    expect([box.width, box.height]).toEqual([44, 44]);
  }
  const create = page.getByRole('button', { name: 'New map' });
  await create.click();
  await page.getByLabel('Map name').fill('Temporary survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  const maps = page.getByRole('combobox', { name: 'Saved maps' });
  const remove = page.getByRole('button', { name: 'Delete map' });
  const dialog = page.getByRole('dialog', { name: 'Confirm deletion' });
  await remove.click();
  await expect(dialog).toHaveAccessibleDescription('Permanently delete map "Temporary survey" and all its streets, groups and house counts?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(maps.locator('option:checked')).toHaveText('Temporary survey');
  await remove.click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(maps.locator('option')).toHaveText(['Duisburg (Tervuren)']);
  await expect(page.getByText('44 saved')).toBeVisible();

  await remove.click();
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(create).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No saved maps' })).toBeVisible();
  await expect(maps).toHaveCount(0);
  await create.click();
  await page.getByLabel('Map name').fill('Fresh survey');
  await page.getByRole('button', { name: 'Create map' }).click();
  await expect(maps.locator('option')).toHaveText(['Fresh survey']);
  await expect(page.getByText('0 saved')).toBeVisible();
});

test('opens with the Duisburg library and map without calling street search', async ({ page }) => {
  let searchCalls = 0;
  page.on('request', (request) => {
    if (request.url().includes('/api/streets')) searchCalls++;
  });
  await page.goto('/');
  const library = page.getByRole('region', { name: 'Street library' });
  await expect(library.getByText('44 saved')).toBeVisible();
  await expect(library.getByLabel('House count for Mechelsestraat')).toHaveValue('');
  await expect(library.getByText('Tot aan golf: Hertswegenstraat junction')).toHaveCount(1);
  await expect(library.getByText('Aan Olieweg: joins Oliestraat on OpenStreetMap')).toHaveCount(1);
  const paths = page.locator('path.leaflet-interactive');
  await expect(paths).toHaveCount(44);
  await expect(paths.first()).toHaveAttribute('d', /M[\d.-]+ [\d.-]+L/);
  expect(searchCalls).toBe(0);
  await library.getByRole('button', { name: 'Permanently delete Mechelsestraat' }).click();
  await page.getByRole('dialog', { name: 'Confirm deletion' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await page.reload();
  await expect(library.getByText('43 saved')).toBeVisible();
  await expect(library.getByLabel('House count for Mechelsestraat')).toHaveCount(0);
});
