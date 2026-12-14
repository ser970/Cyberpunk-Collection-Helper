import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateBuildPlan } from '../dist/core.js';

const byId = new Map(['unit', 'legend', 'gear'].map(id =>
  [id, { id, displayName: id, type: id === 'legend' ? 'Legend' : 'Unit' }]));
const decks = [
  { id: 'A', cards: { unit: 2, legend: 1 }, sideboard: { unit: 1 } },
  { id: 'B', cards: { unit: 2, legend: 1, gear: 2 } }
];
const collections = [{ id: 'mine', cards: { unit: 1, legend: 1 } }, { id: 'friend', cards: { unit: 1, gear: 2 } }];

test('sharing compares whole decks and subtracts pooled inventory once', () => {
  const before = structuredClone({ decks, collections });
  const plan = calculateBuildPlan(decks, collections, byId);
  assert.equal(plan.requiredCopies, 6);
  assert.equal(plan.separateCopies, 9);
  assert.equal(plan.missingCopies, 1);
  assert.deepEqual(plan.missing, { unit: 1 });
  assert.deepEqual(plan.rows[0].perDeck, { A: 3, B: 2 });
  assert.deepEqual(calculateBuildPlan([...decks].reverse(), collections, byId).missing, plan.missing);
  assert.deepEqual(calculateBuildPlan(decks, collections, byId, { includeSideboards: false }).missing, {});
  assert.deepEqual({ decks, collections }, before);
});

test('keeping decks assembled charges for each copy, even duplicate Legends', () => {
  const plan = calculateBuildPlan(decks, collections, byId, { shareCards: false });
  assert.equal(plan.requiredCopies, 9);
  assert.deepEqual(plan.missing, { unit: 3, legend: 1 });
  assert.equal(plan.missingCopies, 4);
});

test('existing shortages only increase when another deck needs more copies', () => {
  const initial = calculateBuildPlan(decks.slice(0, 1), [], byId);
  const both = calculateBuildPlan(decks, [], byId);
  assert.equal(both.missingCopies - initial.missingCopies, 2);
  assert.deepEqual(both.missing, { unit: 3, legend: 1, gear: 2 });
  assert.equal(calculateBuildPlan([], collections, byId).requiredCopies, 0);
});
