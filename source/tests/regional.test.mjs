import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chicago } from '../dist/chicago.js';
import { deckCopies, deckStats, validateBackup } from '../dist/core.js';

const { cards } = JSON.parse(readFileSync(new URL('../dist/data/cards.json', import.meta.url), 'utf8'));
const total = map => Object.values(map).reduce((a, b) => a + b, 0);

test('Chicago field and all highest-finishing lists agree with the local catalog', () => {
  assert.equal(chicago.entrants, 1715);
  assert.equal(chicago.rows.reduce((n, row) => n + row.decks, 0), 1708);
  assert.equal(new Set(chicago.rows.map(r => r.combo)).size, 19);
  assert.equal(new Set(chicago.rows.map(r => r.listId)).size, chicago.rows.length);
  for (const row of chicago.rows) {
    const stats = deckStats(row, cards);
    assert.deepEqual(stats.issues, [], row.combo);
    assert.deepEqual(stats.legends.map(l => l.card.color[0]).sort(), [...row.combo].sort());
    assert.equal(total(row.sideboard), 7);
    assert.equal(stats.count, row.rank === 1702 ? 47 : row.rank === 167 ? 41 : 40);
    assert.equal(stats.missing.reduce((n, r) => n + r.missing, 0), stats.count + 3 + 7);
    assert.ok(row.wins + row.losses > 0);
  }
});

test('sideboards share inventory with the main deck and survive disabling them in the plan', () => {
  const decks = chicago.rows.map(({ cards, sideboard, listId, combo }) => ({
    id: combo, name: combo, cards, sideboard, listId, collectionIds: ['mine'], assignments: {}
  }));
  const backup = { schemaVersion: 2, collections: [{ id: 'mine', name: 'Mine', cards: {} }],
    activeCollection: 'mine', decks, activeDeck: 'BBG', planDeckIds: ['BBG', 'RRG'], planCollectionIds: ['mine'], planSideboards: false, planShareCards: true };
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(backup)), cards), backup);
  const deck = decks.find(d => Object.keys(d.sideboard).some(id => d.cards[id]));
  const id = Object.keys(deck.sideboard).find(id => deck.cards[id]);
  assert.equal(deckCopies(deck)[id], deck.cards[id] + deck.sideboard[id]);
  const missing = deckStats(deck, cards, { [id]: deck.cards[id] }).missing;
  assert.equal(missing.find(r => r.card.id === id).missing, deck.sideboard[id]);
});
