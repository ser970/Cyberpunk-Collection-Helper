import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { parseList, filterCards, deckStats, exportList, validateBackup, quantity } from '../dist/core.js';
const catalog = JSON.parse(readFileSync(new URL('../dist/data/cards.json', import.meta.url)));
const cards = catalog.cards;
const find = name => cards.find(c => c.displayName === name);
const deck = quantities => ({ id: 'test', name: 'Test', cards: quantities });
const filters = overrides => ({ ownership: 'all', colors: [], costMin: '', costMax: '', ramMin: '', ramMax: '', ...overrides });
const sample = '2 Bonnie and Clyde\\\n3 Carnage at the Colosseum\\\n2 Detonate\\\n2 Industrial Assembly\\\n3 Memory Relapse\\\n1 Over the Edge';

test('complete catalog has all unique cards and a usable local image for each', () => {
  assert.equal(cards.length, 152);
  assert.equal(new Set(cards.map(c => c.id)).size, 152);
  assert.equal(cards.reduce((s, c) => s + c.printings.length, 0), 862);
  for (const c of cards) {
    assert.ok(c.displayName && c.source && c.type && c.color);
    assert.ok(statSync(new URL('../dist/' + c.image, import.meta.url)).size > 1000, c.id);
  }
});
test('imports the exact user sample including trailing backslashes', () => {
  const p = parseList(sample, cards);
  assert.equal(p.errors.length, 0);
  assert.equal(p.count, 13);
  assert.equal(Object.keys(p.quantities).length, 6);
  assert.equal(p.quantities[find('Memory Relapse').id], 3);
});
test('handles duplicates, prefixes, headers, Unicode punctuation and accents', () => {
  const name = find('Judy Álvarez: Nothing to Doubt');
  const p = parseList('Legends:\n# comment\n2x Bonnie and Clyde\nBonnie and Clyde x 1\n1 Judy Alvarez — Nothing to Doubt\n2 Afterparty at Lizzie’s', cards);
  assert.equal(p.errors.length, 0);
  assert.equal(p.quantities[find('Bonnie and Clyde').id], 3);
  assert.equal(p.quantities[name.id], 1);
});
test('rejects unknown cards, ambiguous names, bad counts, and quantity overflow', () => {
  for (const text of ['1 Not A Real Card', '1 V', '0 Detonate', '-1 Detonate', '1.5 Detonate', '10000 Detonate', '9999 Detonate\n1 Detonate']) {
    assert.ok(parseList(text, cards).errors.length, text);
  }
});
test('export and import round-trip every card without losing full names', () => {
  const quantities = Object.fromEntries(cards.map(c => [c.id, 2]));
  const p = parseList(exportList(quantities, cards), cards);
  assert.equal(p.errors.length, 0);
  assert.deepEqual(p.quantities, quantities);
});
test('ownership, missing, search, colors, numeric ranges and tags filter correctly', () => {
  const c = find('Bonnie and Clyde'), owned = { [c.id]: 2 }, d = deck({ [c.id]: 3 });
  assert.deepEqual(filterCards(cards, filters({ ownership: 'owned' }), owned, d).map(c => c.id), [c.id]);
  assert.equal(filterCards(cards, filters({ ownership: 'missing' }), owned, d).length, 151);
  assert.deepEqual(filterCards(cards, filters({ ownership: 'short' }), owned, d).map(c => c.id), [c.id]);
  assert.ok(filterCards(cards, filters({ search: 'bonnie clyde', colors: ['Red'], costMin: '3', costMax: '3', ramMin: '3', ramMax: '3' }), owned, d).some(x => x.id === c.id));
  assert.equal(filterCards(cards, filters({ search: 'bonnie', colors: ['Blue'] }), owned, d).length, 0);
  assert.ok(filterCards(cards, filters({ tag: 'Merc' }), owned, d).every(c => c.tags.includes('Merc')));
  assert.ok(filterCards(cards, filters({ sellable: true }), owned, d).every(c => c.sellable));
});
test('RAM caps come from Legends per color and missing copies remain buildable', () => {
  const legends = cards.filter(c => c.type === 'Legend' && c.color === 'Red' && c.legality !== 'not-legal').slice(0, 2);
  const green = cards.find(c => c.type === 'Legend' && c.color === 'Green');
  const c = find('Bonnie and Clyde'), m = find('Memory Relapse');
  const d = deck(Object.fromEntries([...legends.map(c => [c.id, 1]), [green.id, 1], [c.id, 3], [m.id, 2]]));
  const s = deckStats(d, cards, { [c.id]: 1 });
  assert.equal(s.ram.Red, 4); assert.equal(s.ram.Green, 2); assert.equal(s.ram.Blue, 0);
  assert.equal(s.missing.find(r => r.card.id === c.id).missing, 2);
  assert.equal(s.count, 5); assert.equal(s.legendCount, 3);
  assert.equal(s.issues.filter(x => x.includes('RAM')).length, 0);
  const compatible = filterCards(cards, filters({ compatible: true }), {}, d);
  assert.ok(compatible.every(c => c.type === 'Legend' || c.ram <= s.ram[c.color]));
});
test('deck validation catches illegal promo, copy limits, size, RAM, and duplicate Legends', () => {
  const legend = cards.find(c => c.type === 'Legend' && c.color === 'Red');
  const blue = cards.find(c => c.type !== 'Legend' && c.color === 'Blue');
  const rebecca = find('Rebecca: Having a Moment');
  const s = deckStats(deck({ [legend.id]: 2, [blue.id]: 4, [rebecca.id]: 1 }), cards);
  assert.ok(s.issues.some(i => i.includes('1-copy')));
  assert.ok(s.issues.some(i => i.includes('3-copy')));
  assert.ok(s.issues.some(i => i.includes('40–50')));
  assert.ok(s.issues.some(i => i.includes('RAM')));
  assert.ok(s.issues.some(i => i.includes('not legal')));
});
test('a valid 40-card mono-color deck passes construction checks', () => {
  const legends = cards.filter(c => c.type === 'Legend' && c.color === 'Red' && c.legality === 'legal').slice(0, 3);
  const main = cards.filter(c => c.type !== 'Legend' && c.color === 'Red' && c.legality === 'legal').slice(0, 14);
  const quantities = Object.fromEntries([...legends.map(c => [c.id, 1]), ...main.map((c, i) => [c.id, i === 13 ? 1 : 3])]);
  const s = deckStats(deck(quantities), cards, quantities);
  assert.equal(s.count, 40); assert.equal(s.legendCount, 3); assert.equal(s.ram.Red, 6);
  assert.deepEqual(s.issues, []); assert.deepEqual(s.missing, []);
});
test('backup round-trip preserves decks and rejects corrupt or unknown records', () => {
  const id = cards[0].id;
  const value = { schemaVersion: 1, collection: { [id]: 3 }, decks: [deck({ [id]: 1 })], activeDeck: 'test' };
  const r = validateBackup(JSON.parse(JSON.stringify(value)), cards);
  assert.deepEqual(r.collections[0].cards, value.collection);
  assert.equal(r.schemaVersion, 2);
  assert.deepEqual(r.decks[0].cards, value.decks[0].cards);
  assert.deepEqual(r.decks[0].collectionIds, [r.collections[0].id]);
  assert.throws(() => validateBackup({ ...value, collection: { fake: 3 } }, cards));
  assert.throws(() => validateBackup({ ...value, collection: { [id]: -2 } }, cards));
  assert.throws(() => validateBackup({ ...value, decks: [value.decks[0], value.decks[0]] }, cards));
  assert.throws(() => validateBackup({ ...value, schemaVersion: 2 }, cards));
  assert.equal(quantity('2.5'), 0); assert.equal(quantity(-3), 0); assert.equal(quantity(10000), 9999);
});
