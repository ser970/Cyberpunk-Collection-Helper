import test from 'node:test';
import assert from 'node:assert/strict';
import { combineCollections, allocateDeck } from '../dist/collections.js';
import { validateBackup } from '../dist/core.js';

const cards = [{ id: 'card-a' }, { id: 'card-b' }];
const collections = [
  { id: 'mine', name: 'Mine', cards: { 'card-a': 2, 'card-b': 1 } },
  { id: 'alex', name: 'Alex', cards: { 'card-a': 2, 'card-b': 4 } }
];
const deck = overrides => ({ id: 'deck', name: 'Shared deck', cards: { 'card-a': 3 }, collectionIds: ['mine', 'alex'], assignments: {}, ...overrides });
const backup = d => ({ schemaVersion: 2, collections, activeCollection: 'alex', decks: [d], activeDeck: d.id });

test('combines only selected collections and does not mutate either collection', () => {
  assert.deepEqual(combineCollections(collections, ['mine', 'alex']), { 'card-a': 4, 'card-b': 5 });
  assert.deepEqual(combineCollections(collections, ['alex']), { 'card-a': 2, 'card-b': 4 });
  assert.deepEqual(combineCollections(collections, []), {});
  assert.deepEqual(collections[0].cards, { 'card-a': 2, 'card-b': 1 });
});
test('auto allocation splits copies between owners and respects their order', () => {
  const a = allocateDeck(deck(), collections);
  assert.deepEqual(a.rows['card-a'].supplied, { mine: 2, alex: 1 });
  assert.deepEqual(a.totals, { mine: 2, alex: 1 });
  assert.equal(a.missing, 0); assert.equal(a.unassigned, 0);
  assert.deepEqual(allocateDeck(deck({ collectionIds: ['alex', 'mine'] }), collections).rows['card-a'].supplied, { alex: 2, mine: 1 });
});
test('excluding a collection recalculates shortages without dropping deck cards', () => {
  const d = deck({ collectionIds: ['mine'] }), a = allocateDeck(d, collections);
  assert.deepEqual(a.rows['card-a'].supplied, { mine: 2 });
  assert.equal(a.missing, 1); assert.equal(a.unassigned, 0);
  assert.equal(d.cards['card-a'], 3);
  assert.equal(allocateDeck(deck({ collectionIds: [] }), collections).missing, 3);
});
test('manual assignments choose exact owners independently of source order', () => {
  const a = allocateDeck(deck({ assignments: { 'card-a': { mine: 1, alex: 2 } } }), collections);
  assert.deepEqual(a.rows['card-a'].supplied, { mine: 1, alex: 2 });
  assert.equal(a.rows['card-a'].manual, true);
  assert.equal(a.missing, 0); assert.equal(a.unassigned, 0);
});
test('distinguishes unavailable copies from available but unassigned copies', () => {
  const a = allocateDeck(deck({ assignments: { 'card-a': { mine: 1 } } }), collections);
  assert.equal(a.missing, 0); assert.equal(a.unassigned, 2);
  const changed = structuredClone(collections); changed[0].cards['card-a'] = 0;
  const b = allocateDeck(deck({ assignments: { 'card-a': { mine: 1, alex: 2 } } }), changed);
  assert.deepEqual(b.rows['card-a'].supplied, { alex: 2 });
  assert.equal(b.missing, 1); assert.equal(b.unassigned, 0);
});
test('saved decks are independent and never reserve or consume collection stock', () => {
  const before = structuredClone(collections);
  assert.deepEqual(allocateDeck(deck(), collections), allocateDeck(deck({ id: 'other' }), collections));
  assert.deepEqual(collections, before);
});
test('legacy backups migrate every quantity and deck into a named collection', () => {
  const old = { schemaVersion: 1, collection: { 'card-a': 4, 'card-b': 7 }, decks: [{ id: 'old', name: 'Old deck', cards: { 'card-a': 3 } }], activeDeck: 'old' };
  const migrated = validateBackup(old, cards);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.collections[0].name, 'My collection');
  assert.deepEqual(migrated.collections[0].cards, old.collection);
  assert.deepEqual(migrated.decks[0].cards, old.decks[0].cards);
  assert.deepEqual(migrated.decks[0].collectionIds, [migrated.collections[0].id]);
  assert.deepEqual(migrated.decks[0].assignments, {});
  assert.deepEqual(old.collection, { 'card-a': 4, 'card-b': 7 });
});
test('new backups preserve named collections, per-deck sources and copy assignments', () => {
  const original = backup(deck({ assignments: { 'card-a': { mine: 1, alex: 2 } } }));
  original.planDeckIds = ['deck'];
  original.planCollectionIds = ['alex'];
  original.planShareCards = false;
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(original)), cards), original);
  const emptySources = backup(deck({ collectionIds: [] }));
  assert.deepEqual(validateBackup(emptySources, cards).decks[0].collectionIds, []);
});
test('backups from before Build plans select the active deck and its sources', () => {
  const restored = validateBackup(backup(deck()), cards);
  assert.deepEqual(restored.planDeckIds, ['deck']);
  assert.deepEqual(restored.planCollectionIds, ['mine', 'alex']);
  assert.equal(restored.planShareCards, true);
});
test('old multi-deck plans keep their totals until sharing is enabled', () => {
  const old = backup(deck());
  old.decks.push(deck({ id: 'second' }));
  old.planDeckIds = ['deck', 'second'];
  const restored = validateBackup(old, cards);
  assert.equal(restored.planShareCards, false);
  assert.equal(validateBackup({ ...restored, planShareCards: true }, cards).planShareCards, true);
});
test('rejects duplicate owners, missing sources, invalid assignments and corrupt stock', () => {
  assert.throws(() => validateBackup({ ...backup(deck()), collections: [collections[0], collections[0]] }, cards));
  assert.throws(() => validateBackup(backup(deck({ collectionIds: ['mine', 'mine'] })), cards));
  assert.throws(() => validateBackup(backup(deck({ collectionIds: ['unknown'] })), cards));
  assert.throws(() => validateBackup(backup(deck({ assignments: { 'card-a': { mine: 2, alex: 2 } } })), cards));
  assert.throws(() => validateBackup(backup(deck({ assignments: { 'card-a': { unknown: 1 } } })), cards));
  assert.throws(() => validateBackup(backup(deck({ assignments: { 'card-b': { mine: 1 } } })), cards));
  assert.throws(() => validateBackup({ ...backup(deck()), collections: [{ ...collections[0], cards: { 'card-a': 1.5 } }] }, cards));
});
