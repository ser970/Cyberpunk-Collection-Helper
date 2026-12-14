// Run after packaging. Uses an isolated browser profile; never touches user data.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const env = typeof process === 'undefined' ? {} : process.env;
export async function runBrowserSmoke({ chromium, executablePath, appUrl } = {}) {
const engine = chromium || require(env.PLAYWRIGHT_MODULE || 'playwright').chromium;
const browser = await engine.launch({
  headless: true,
  ...((executablePath || env.BROWSER_EXECUTABLE) ? { executablePath: executablePath || env.BROWSER_EXECUTABLE } : {})
});
const output = await mkdtemp(path.join(tmpdir(), 'choom-browser-'));
const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
const errors = [], passed = [];
page.on('pageerror', error => errors.push(error.message));
const click = selector => page.locator(selector).first().click();
const text = selector => page.locator(selector).innerText();
const download = async (selector, name) => {
  const pending = page.waitForEvent('download');
  await click(selector);
  const file = await pending;
  const location = path.join(output, name);
  await file.saveAs(location);
  return location;
};
try {
  const url = appUrl || env.APP_URL || pathToFileURL(fileURLToPath(new URL('../release/Choom-Deck-Lab.html', import.meta.url))).href;
  await page.goto(url);
  await page.waitForSelector('body[data-ready="true"]');
  assert.equal(await page.locator('.card').count(), 36);
  passed.push('actual artifact boots and renders the catalog');

  await click('#try-example');
  assert.match(await text('#import-preview'), /13 copies/);
  await click('#apply-import');
  assert.equal(await text('#collection-badge'), '13');
  await click('[data-owner="owned"]');
  assert.equal(await page.locator('.card').count(), 6);
  assert.equal(await page.locator('.card.unowned').count(), 0);
  await click('[data-owner="missing"]');
  assert.equal(await page.locator('.card:not(.unowned)').count(), 0);
  assert.match(await text('#result-count'), /146/);
  await click('#reset-filters');
  passed.push('example import and ownership filters');

  await page.locator('#search').fill('Bonnie and Clyde');
  assert.equal(await page.locator('.card').count(), 1);
  await click('[data-action="own-plus"]');
  assert.equal(await page.locator('.qty-edit').inputValue(), '3');
  await click('[data-action="own-minus"]');
  assert.equal(await page.locator('.qty-edit').inputValue(), '2');
  await page.locator('.qty-edit').fill('4');
  await page.locator('.qty-edit').press('Tab');
  assert.equal(await page.locator('.qty-edit').inputValue(), '4');
  for (let n = 0; n < 4; n++) await click('.add-card');
  assert.equal(await text('.row-quantity'), '3');
  await click('.deck-row [data-action="deck-minus"]');
  assert.equal(await text('.row-quantity'), '2');
  await page.locator('.qty-edit').fill('0');
  await page.locator('.qty-edit').press('Tab');
  await click('[data-action="missing"]');
  assert.match(await page.locator('#modal textarea').inputValue(), /2 Bonnie and Clyde/);
  await click('#modal [data-close]');
  await page.locator('.qty-edit').fill('4');
  await page.locator('.qty-edit').press('Tab');
  passed.push('manual quantities, deck controls, copy limits and missing copies');

  await page.locator('.card-image').hover();
  await page.locator('#card-hover-preview').waitFor({ state: 'visible' });
  assert.match(await text('#hover-card-name'), /Bonnie and Clyde/);
  assert.ok(await page.locator('#hover-card-image').evaluate(img => img.complete && img.naturalWidth > 0));
  assert.equal(await page.locator('#card-hover-preview').evaluate(e => getComputedStyle(e).pointerEvents), 'none');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#card-hover-preview').isHidden());
  passed.push('large hover artwork, unobstructed controls and Escape dismissal');
  await page.locator('.deck-row').hover();
  await page.locator('#card-hover-preview').waitFor({ state: 'visible' });
  assert.match(await text('#hover-card-name'), /Bonnie and Clyde/);
  await click('.card-image');
  assert.ok(await page.locator('#card-hover-preview').isHidden());
  assert.match(await text('#modal-title'), /Bonnie and Clyde/);
  assert.ok(await page.locator('.detail-image').evaluate(img => img.complete && img.naturalWidth > 0));
  await page.keyboard.press('Escape');
  await click('#list-view');
  assert.equal(await page.locator('#card-grid').getAttribute('class'), 'card-grid list-mode');
  await click('#grid-view');
  await page.locator('#cost-min').fill('99');
  await page.locator('#cost-min').dispatchEvent('change');
  await click('.empty-slot');
  assert.equal(await page.locator('#filter-type').inputValue(), 'Legend');
  assert.ok(await page.locator('.card').count() > 0);
  await click('#reset-filters');
  await page.locator('#sort').selectOption('cost-desc');
  await click('#reset-filters');
  passed.push('details, full artwork, views, sorting and Legend browsing');

  await click('#rename-deck');
  await page.locator('#deck-name').fill('Browser test deck');
  await page.locator('#deck-name').press('Enter');
  await click('#duplicate-deck');
  await click('[data-tab="decks"]');
  assert.equal(await page.locator('.saved-deck-card').count(), 2);
  await click('[data-action="open-deck"]');
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  assert.equal(await text('#deck-select option:checked'), 'Browser test deck');
  assert.equal(await text('#collection-badge'), '15');
  passed.push('rename, duplicate, saved decks, reopening and reload persistence');

  await click('#export-deck');
  assert.match(await page.locator('#export-text').inputValue(), /2 Bonnie and Clyde/);
  const deckFile = await download('#download-export', 'deck.txt');
  assert.match(await readFile(deckFile, 'utf8'), /2 Bonnie and Clyde/);
  await click('#copy-export');
  await click('#modal [data-close]');
  const backupFile = await download('#backup', 'backup.json');
  const backup = JSON.parse(await readFile(backupFile, 'utf8'));
  assert.equal(backup.schemaVersion, 2);
  assert.equal(backup.decks.length, 2);
  await click('#import-collection');
  await page.locator('#import-file').setInputFiles({ name: 'cards.txt', mimeType: 'text/plain', buffer: Buffer.from('1 Detonate\n2 Memory Relapse') });
  await page.waitForFunction(() => document.querySelector('#apply-import').textContent === 'Import 3 copies');
  await click('#apply-import');
  assert.equal(await text('#collection-badge'), '18');
  await page.locator('#restore-file').setInputFiles(backupFile);
  await page.waitForSelector('#confirm-restore');
  await click('#confirm-restore');
  assert.equal(await text('#collection-badge'), '15');
  await click('#import-collection');
  await page.locator('#import-text').fill('3 Not a Real Card');
  assert.ok(await page.locator('#apply-import').isDisabled());
  assert.match(await text('#import-preview'), /not found/);
  await click('#modal [data-close]');
  passed.push('text downloads, copy, file imports, backup, restore and invalid input');

  await click('#new-deck');
  await page.locator('#deck-name').fill('A new deck');
  await click('#save-name');
  await click('#import-deck');
  await page.locator('#import-text').fill('2 Detonate');
  await click('#apply-import');
  assert.equal(await text('.row-quantity'), '2');
  await click('[data-tab="decks"]');
  await page.locator('.saved-deck-card').last().locator('[data-action="delete"]').click();
  await click('#confirm-delete');
  assert.equal(await page.locator('.saved-deck-card').count(), 2);
  await click('[data-action="open-deck"]');
  await click('#about');
  assert.match(await text('#modal-title'), /database/);
  await click('#modal [data-close]');
  passed.push('new deck, deck import, deletion and credits');

  for (const width of [1440, 1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `No horizontal overflow at ${width}px`);
  }
  await click('#mobile-filters');
  assert.ok(await page.locator('#filters').isVisible());
  await click('#mobile-filters');
  await click('#mobile-deck');
  assert.equal(await page.locator('#mobile-deck').getAttribute('aria-expanded'), 'true');
  assert.ok(await page.locator('#deck-panel').isVisible());
  await click('#mobile-deck');
  await click('[data-tab="collection"]');
  assert.ok(await page.locator('#deck-panel').isHidden());
  assert.ok(await page.locator('#mobile-deck').isHidden());
  passed.push('responsive widths, phone filters, deck drawer and collection tab');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed, pageErrors: errors }, null, 2));
  return { passed, pageErrors: errors };
} finally {
  await browser.close();
}
}
if (typeof process !== 'undefined' && process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) await runBrowserSmoke();
