import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const env = typeof process === 'undefined' ? {} : process.env;
const require = createRequire(import.meta.url);
const stable = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const same = (actual, expected) => assert.equal(stable(actual), stable(expected));
export async function runCollectionBrowserTests({ chromium, executablePath, appUrl } = {}) {
  const engine = chromium || require(env.PLAYWRIGHT_MODULE || 'playwright').chromium;
  const browser = await engine.launch({ headless: true, ...((executablePath || env.BROWSER_EXECUTABLE) ? { executablePath: executablePath || env.BROWSER_EXECUTABLE } : {}) });
  const output = await mkdtemp(path.join(tmpdir(), 'choom-collections-'));
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  const errors = [], passed = [];
  page.on('pageerror', e => errors.push(e.message));
  const click = selector => page.locator(selector).first().click();
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('choom-deck-lab-v1')));
  const ready = () => page.waitForSelector('body[data-ready="true"]');
  const close = () => click('#modal [data-close]');
  const catalog = JSON.parse(await readFile(new URL('../dist/data/cards.json', import.meta.url), 'utf8'));
  const bonnie = catalog.cards.find(c => c.displayName === 'Bonnie and Clyde').id;
  const detonate = catalog.cards.find(c => c.displayName === 'Detonate').id;
  const memory = catalog.cards.find(c => c.displayName === 'Memory Relapse').id;
  const legacy = { schemaVersion: 1, collection: { [bonnie]: 2, [detonate]: 1 }, decks: [{ id: 'legacy', name: 'Legacy deck', cards: { [bonnie]: 3 } }], activeDeck: 'legacy' };
  try {
    await page.goto(appUrl || env.APP_URL || new URL('../release/Choom-Deck-Lab.html', import.meta.url).href); await ready();
    await page.evaluate(old => localStorage.setItem('choom-deck-lab-v1', JSON.stringify(old)), legacy);
    await page.reload(); await ready();
    let s = await state(); const mine = s.collections[0].id;
    assert.equal(s.schemaVersion, 2); same(s.collections[0].cards, legacy.collection);
    assert.equal(s.decks[0].cards[bonnie], 3);
    assert.ok(await page.evaluate(() => localStorage.getItem('choom-deck-lab-v1-before-collections')));
    passed.push('automatic migration preserves existing stock, deck cards and original saved data');

    await click('#new-collection'); await page.locator('#collection-name').fill('Alex'); await page.locator('#collection-name').press('Enter');
    await page.locator('#import-text').fill('2 Bonnie and Clyde\n2 Memory Relapse'); await click('#apply-import');
    s = await state(); const alex = s.collections.find(c => c.name === 'Alex').id;
    assert.equal(s.collections.length, 2); assert.equal(s.collections[0].cards[bonnie], 2);
    assert.equal(s.collections.find(c => c.id === alex).cards[bonnie], 2);
    same(s.decks[0].collectionIds, [mine, alex]);
    await page.locator('#search').fill('Bonnie and Clyde');
    assert.match(await page.locator('.card-flag').first().innerText(), /4 AVAILABLE/);
    assert.equal(await page.locator('.qty-edit').inputValue(), '2');
    assert.match(await page.locator('.deck-copy-sources').textContent(), /My collection.*2.*Alex.*1/);
    await click('[data-action="own-plus"]');
    assert.equal((await state()).collections.find(c => c.id === mine).cards[bonnie], 2);
    assert.equal((await state()).collections.find(c => c.id === alex).cards[bonnie], 3);
    await click('[data-action="own-minus"]');
    await click('.card-image'); assert.equal(await page.locator('.detail-stock-row').count(), 2); await close();
    passed.push('separate imports, combined counts, editing only one owner and per-owner card details');

    await page.locator('#search').fill(''); await click('[data-owner="owned"]');
    assert.equal(await page.locator('.card').count(), 3);
    await page.locator('#filter-collection').selectOption(alex);
    assert.equal(await page.locator('.card').count(), 2);
    await click('#reset-filters');
    assert.equal(await page.locator('[data-deck-source]:checked').count(), 2);
    await page.locator(`[data-deck-source="${mine}"]`).uncheck();
    assert.match(await page.locator('.missing-banner').innerText(), /1 copies missing/);
    assert.equal((await state()).decks[0].cards[bonnie], 3);
    await page.locator(`[data-deck-source="${mine}"]`).check();
    assert.match(await page.locator('.deck-copy-sources').textContent(), /Alex.*2.*My collection.*1/);
    await click(`[data-action="source-up"][data-id="${mine}"]`);
    assert.match(await page.locator('.deck-copy-sources').textContent(), /My collection.*2.*Alex.*1/);
    passed.push('source filters, exclusion shortages, persistent source checkboxes and allocation priority');

    await click('.deck-copy-sources');
    await page.locator(`[data-assign-source="${mine}"]`).fill('1');
    await page.locator(`[data-assign-source="${alex}"]`).fill('2'); await click('#save-assignment');
    same((await state()).decks[0].assignments[bonnie], { [mine]: 1, [alex]: 2 });
    await click('[data-action="deck-sources"]');
    await page.locator('#deck-source-filter').selectOption('source:' + alex);
    assert.equal(await page.locator('.source-report-row').count(), 1);
    const pendingList = page.waitForEvent('download'); await click('#download-source-list');
    const ownerList = await pendingList, listPath = path.join(output, 'alex.txt'); await ownerList.saveAs(listPath);
    assert.equal((await readFile(listPath, 'utf8')).trim(), '2 Bonnie and Clyde');
    await click('[data-source-return="true"]');
    await page.locator(`[data-assign-source="${mine}"]`).fill('2');
    await page.locator(`[data-assign-source="${alex}"]`).fill('2'); await click('#save-assignment');
    assert.match(await page.locator('#assignment-error').innerText(), /at most 3/);
    await page.locator(`[data-assign-source="${alex}"]`).fill('0'); await click('#save-assignment');
    await page.locator('#deck-source-filter').selectOption('unassigned');
    assert.equal(await page.locator('.source-report-row').count(), 1);
    assert.match(await page.locator('.source-report-row').innerText(), /Unassigned 1/);
    await click('#auto-all-sources'); assert.equal(await page.locator('.source-report-row').count(), 0);
    await page.locator('#deck-source-filter').selectOption('');
    await click('[data-source-return="true"]');
    await page.locator(`[data-assign-source="${mine}"]`).fill('1'); await page.locator(`[data-assign-source="${alex}"]`).fill('2'); await click('#save-assignment');
    await close();
    passed.push('manual copy splits, owner-filtered final decks, owner pull-list export and unassigned/invalid quantities');

    const pendingBackup = page.waitForEvent('download'); await click('#backup'); const file = await pendingBackup;
    const backupPath = path.join(output, 'collections.json'); await file.saveAs(backupPath);
    const backup = JSON.parse(await readFile(backupPath, 'utf8'));
    assert.equal(backup.schemaVersion, 2); assert.equal(backup.collections.length, 2);
    same(backup.decks[0].assignments[bonnie], { [mine]: 1, [alex]: 2 });
    await click('#duplicate-deck');
    let copied = (await state()).decks.find(d => d.id !== 'legacy');
    same(copied.assignments[bonnie], { [mine]: 1, [alex]: 2 });
    await page.locator(`[data-deck-source="${alex}"]`).uncheck();
    same((await state()).decks.find(d => d.id === 'legacy').collectionIds, [mine, alex]);
    await page.locator('#deck-select').selectOption('legacy');
    await page.reload(); await ready();
    same((await state()).decks.find(d => d.id === 'legacy').assignments[bonnie], { [mine]: 1, [alex]: 2 });
    await page.locator('#restore-file').setInputFiles(backupPath); await page.waitForSelector('#confirm-restore');
    assert.match(await page.locator('.modal-body').innerText(), /2 collections/); await click('#confirm-restore');
    assert.equal((await state()).decks.length, 1); assert.equal((await state()).collections.length, 2);
    passed.push('independent saved decks, deep duplication, reload persistence and multi-collection backup/restore');

    await page.locator('#restore-file').setInputFiles({ name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
    await page.waitForSelector('#confirm-restore'); await click('#confirm-restore');
    assert.equal((await state()).collections.length, 1); assert.equal((await state()).collections[0].cards[bonnie], 2);
    await click('#import-collection'); await page.locator('#import-collection-target').selectOption('__new__');
    await page.locator('#import-new-name').fill('Chris'); await page.locator('#import-text').fill('1 Memory Relapse'); await click('#apply-import');
    assert.equal((await state()).collections.length, 2);
    assert.equal((await state()).collections.find(c => c.name === 'Chris').cards[memory], 1);
    await click('#rename-collection'); await page.locator('#collection-name').fill('Chris cards'); await click('#save-collection');
    assert.match(await page.locator('#deck-source-choices').innerText(), /Chris cards/);
    await click('#delete-collection'); await click('#confirm-delete-collection');
    assert.equal((await state()).collections.length, 1); assert.equal((await state()).decks[0].cards[bonnie], 3);
    passed.push('legacy backup restore, new target within import, collection rename and safe deletion');

    for (const width of [1440, 1024, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await click('#mobile-filters'); assert.ok(await page.locator('#deck-source-choices').isVisible()); await click('#mobile-filters');
    await click('#mobile-deck'); await click('[data-action="deck-sources"]');
    assert.ok(await page.locator('#deck-source-filter').isVisible()); await close(); await click('#mobile-deck');
    await click('[data-tab="collection"]'); assert.ok(await page.locator('.deck-sources-field').isHidden());
    assert.equal(await page.locator('#collection-editor').inputValue(), mine);
    same(errors, []); passed.push('small-screen source controls, mobile deck inspector and collection browsing');
    return { passed, pageErrors: errors };
  } finally { await browser.close(); }
}
if (typeof process !== 'undefined' && process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) console.log(await runCollectionBrowserTests());
