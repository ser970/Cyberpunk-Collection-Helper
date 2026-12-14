// Collection pools and copy allocation are pure: saved decks never consume stock.
export function combineCollections(collections, selectedIds) {
  const selected = new Set(selectedIds);
  const totals = {};
  for (const collection of collections) if (selected.has(collection.id)) {
    for (const [id, q] of Object.entries(collection.cards)) totals[id] = (totals[id] || 0) + q;
  }
  return totals;
}

export function allocateDeck(deck, collections) {
  const sources = (deck.collectionIds || []).map(id => collections.find(c => c.id === id)).filter(Boolean);
  const totals = Object.fromEntries(sources.map(c => [c.id, 0]));
  const rows = {};
  let missing = 0, unassigned = 0;
  for (const [id, required] of Object.entries(deck.cards)) {
    if (!required) continue;
    const manual = Object.hasOwn(deck.assignments || {}, id);
    const available = sources.reduce((n, c) => n + (c.cards[id] || 0), 0);
    let remaining = required;
    const suppliedEntries = [];
    for (const collection of sources) {
      const requested = manual ? (deck.assignments[id][collection.id] || 0) : remaining;
      const q = Math.max(0, Math.min(requested, collection.cards[id] || 0, remaining));
      if (q) suppliedEntries.push([collection.id, q]);
      totals[collection.id] += q;
      remaining -= q;
    }
    const shortage = Math.max(0, required - available);
    const unfilled = remaining - shortage;
    rows[id] = { required, supplied: Object.fromEntries(suppliedEntries), available, missing: shortage, unassigned: unfilled, manual };
    missing += shortage;
    unassigned += unfilled;
  }
  return { rows, totals, missing, unassigned };
}
