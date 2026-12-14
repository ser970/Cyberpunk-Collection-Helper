export const COLORS = ['Red', 'Yellow', 'Green', 'Blue'];
export const TYPES = ['Legend', 'Unit', 'Program', 'Gear'];
export function normalize(s) {
  return String(s).normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[’‘`]/g, "'").replace(/[—–]/g, '-').toLowerCase().replace(/[^a-z0-9]/g, '');
}
export function quantity(value, max = 9999) {
  return Number.isSafeInteger(Number(value)) ? Math.max(0, Math.min(max, Number(value))) : 0;
}
export function parseList(text, cards) {
  const index = new Map();
  for (const card of cards) {
    for (const name of [card.displayName, card.id, card.number && `WNC-${card.number}`]) {
      if (name) index.set(normalize(name), card);
    }
  }
  const baseNames = new Map();
  for (const c of cards) { const n = normalize(c.name); baseNames.set(n, baseNames.has(n) ? null : c); }
  for (const [n, c] of baseNames) if (c && !index.has(n)) index.set(n, c);
  const quantities = {}, errors = [], matched = [];
  const lines = String(text).replace(/\\\s*(?:\r?\n|$)/g, '\n').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || /^(?:#|\/\/)/.test(line) || /^(?:legends?|main(?:board|deck)?|deck|units?|programs?|gear|collection)\s*:?$/i.test(line)) return;
    const m = line.match(/^(\d+)\s*(?:[x×]\s*)?(.+?)\s*$/i) || line.match(/^(.+?)\s+[x×]\s*(\d+)$/i)?.map((v, j, a) => j === 1 ? a[2] : j === 2 ? a[1] : v);
    if (!m || !Number.isSafeInteger(Number(m[1])) || Number(m[1]) < 1 || Number(m[1]) > 9999) {
      errors.push({ line: i + 1, text: line, message: 'Use a quantity from 1–9999 followed by a card name.' }); return;
    }
    let name = m[2].trim();
    let card = index.get(normalize(name));
    if (!card) { name = name.replace(/\s+\([^)]*\)\s*[A-Za-z]?\d+\s*$/, ''); card = index.get(normalize(name)); }
    if (!card) { errors.push({ line: i + 1, text: line, message: 'Card name not found. Use its full printed name.' }); return; }
    if ((quantities[card.id] || 0) + Number(m[1]) > 9999) { errors.push({ line: i + 1, text: line, message: 'Combined quantity exceeds 9999.' }); return; }
    quantities[card.id] = (quantities[card.id] || 0) + Number(m[1]);
    matched.push({ card, quantity: Number(m[1]), line: i + 1 });
  });
  return { quantities, errors, matched, count: Object.values(quantities).reduce((a, b) => a + b, 0) };
}
// Main-deck statistics exclude the sideboard. Inventory demand includes both zones.
export function deckCopies(deck) {
  const copies = { ...deck.cards };
  for (const [id, q] of Object.entries(deck.sideboard || {})) copies[id] = (copies[id] || 0) + q;
  return copies;
}
// Keep all copies in each deck together, including the sideboard, before comparing decks.
export function calculateBuildPlan(decks, collections, byId, { shareCards = true, includeSideboards = true } = {}) {
  const demand = new Map();
  for (const deck of decks) for (const [id, q] of Object.entries(includeSideboards ? deckCopies(deck) : deck.cards)) if (q > 0) {
    if (!demand.has(id)) demand.set(id, {});
    demand.get(id)[deck.id] = q;
  }
  const rows = [...demand].map(([id, perDeck]) => {
    const card = byId.get(id);
    if (!card) return null;
    const quantities = Object.values(perDeck);
    const separate = quantities.reduce((n, q) => n + q, 0);
    const required = shareCards ? Math.max(...quantities) : separate;
    const stock = Object.fromEntries(collections.map(c => [c.id, c.cards[id] || 0]));
    const available = Object.values(stock).reduce((n, q) => n + q, 0);
    const extraLimit = card.type === 'Legend' ? 1 : 3;
    const extra = collections.reduce((n, c) => n + Math.max(0, stock[c.id] - extraLimit), 0);
    return { id, card, perDeck, required, separate, stock, available, missing: Math.max(0, required - available), extra };
  }).filter(Boolean).sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0) || a.card.displayName.localeCompare(b.card.displayName));
  const requiredCopies = rows.reduce((n, r) => n + r.required, 0);
  const separateCopies = rows.reduce((n, r) => n + r.separate, 0);
  const missingCopies = rows.reduce((n, r) => n + r.missing, 0);
  const extraCopies = rows.reduce((n, r) => n + r.extra, 0);
  return { decks, collections, rows, includeSideboards, shareCards, separateCopies, requiredCopies, missingCopies, extraCopies, missing: Object.fromEntries(rows.filter(r => r.missing).map(r => [r.id, r.missing])) };
}
export function deckStats(deck, cards, owned = {}) {
  const byId = new Map(cards.map(c => [c.id, c]));
  const rows = Object.entries(deck.cards).filter(([id, q]) => byId.has(id) && q > 0).map(([id, q]) => ({ card: byId.get(id), quantity: q }));
  const legends = rows.filter(r => r.card.type === 'Legend');
  const main = rows.filter(r => r.card.type !== 'Legend');
  const ram = Object.fromEntries(COLORS.map(c => [c, 0]));
  legends.forEach(r => { ram[r.card.color] += (r.card.ram || 0) * r.quantity; });
  const count = main.reduce((n, r) => n + r.quantity, 0);
  const legendCount = legends.reduce((n, r) => n + r.quantity, 0);
  const sellable = main.filter(r => r.card.sellable).reduce((n, r) => n + r.quantity, 0);
  const supplyRows = Object.entries(deckCopies(deck)).filter(([id, q]) => byId.has(id) && q > 0).map(([id, quantity]) => ({ card: byId.get(id), quantity }));
  const missing = supplyRows.map(r => ({ ...r, missing: Math.max(0, r.quantity - (owned[r.card.id] || 0)) })).filter(r => r.missing);
  const issues = [];
  if (legendCount !== 3) issues.push(`Choose exactly 3 Legends (${legendCount}/3).`);
  if (count < 40 || count > 50) issues.push(`Draw deck needs 40–50 cards (${count} selected).`);
  supplyRows.forEach(({ card: c, quantity: q }) => {
    if (q > (c.type === 'Legend' ? 1 : 3)) issues.push(`${c.displayName}: exceeds the ${c.type === 'Legend' ? 1 : 3}-copy limit.`);
    if (c.legality === 'not-legal') issues.push(`${c.displayName}: not legal in the source catalog.`);
    if (c.type !== 'Legend' && (c.ram == null || c.ram > ram[c.color])) issues.push(`${c.displayName}: needs ${c.ram ?? 'unknown'} ${c.color} RAM; Legends supply ${ram[c.color]}.`);
  });
  const curve = Array.from({ length: 10 }, (_, cost) => ({ cost, quantity: main.filter(r => (r.card.cost ?? -1) === cost).reduce((s, r) => s + r.quantity, 0) }));
  return { rows, supplyRows, legends, main, ram, count, legendCount, sellable, missing, issues, curve, averageCost: count ? main.reduce((n, r) => n + (r.card.cost || 0) * r.quantity, 0) / count : 0 };
}
export function exportList(quantities, cards) {
  return cards.filter(c => quantities[c.id] > 0).sort((a, b) => (a.type === 'Legend' ? 0 : 1) - (b.type === 'Legend' ? 0 : 1) || a.displayName.localeCompare(b.displayName)).map(c => `${quantities[c.id]} ${c.displayName}`).join('\n');
}
export function filterCards(cards, f, owned, deck) {
  const stats = deckStats(deck, cards, owned), demand = deckCopies(deck);
  const terms = String(f.search || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return cards.filter(c => {
    const haystack = [c.displayName, c.rules, c.number, c.rarity, c.type, ...c.tags, ...c.keywords].join(' ').toLowerCase();
    return terms.every(t => haystack.includes(t)) &&
      (!f.colors?.length || f.colors.includes(c.color)) && (!f.type || c.type === f.type) &&
      (!f.rarity || c.rarity === f.rarity) && (!f.set || c.sets.includes(f.set)) &&
      (!f.tag || c.tags.includes(f.tag)) && (!f.keyword || c.keywords.includes(f.keyword)) &&
      (f.ownership !== 'owned' || owned[c.id] > 0) && (f.ownership !== 'missing' || !owned[c.id]) &&
      (f.ownership !== 'short' || (demand[c.id] || 0) > (owned[c.id] || 0)) &&
      (!f.sellable || c.sellable) && (!f.inDeck || demand[c.id] > 0) &&
      (!f.compatible || c.type === 'Legend' || c.ram != null && c.ram <= stats.ram[c.color]) &&
      (f.costMin === '' || f.costMin == null || c.cost != null && c.cost >= Number(f.costMin)) &&
      (f.costMax === '' || f.costMax == null || c.cost != null && c.cost <= Number(f.costMax)) &&
      (f.ramMin === '' || f.ramMin == null || c.ram != null && c.ram >= Number(f.ramMin)) &&
      (f.ramMax === '' || f.ramMax == null || c.ram != null && c.ram <= Number(f.ramMax));
  }).sort((a, b) => {
    let n = 0;
    switch (f.sort) {
      case 'name-desc': n = b.displayName.localeCompare(a.displayName); break;
      case 'cost': n = (a.cost ?? -1) - (b.cost ?? -1); break;
      case 'cost-desc': n = (b.cost ?? -1) - (a.cost ?? -1); break;
      case 'ram': n = (a.ram ?? -1) - (b.ram ?? -1); break;
      case 'power': n = (b.power ?? -1) - (a.power ?? -1); break;
      case 'owned': n = (owned[b.id] || 0) - (owned[a.id] || 0); break;
      case 'color': n = COLORS.indexOf(a.color) - COLORS.indexOf(b.color); break;
      case 'type': n = TYPES.indexOf(a.type) - TYPES.indexOf(b.type); break;
    }
    return n || a.displayName.localeCompare(b.displayName);
  });
}
export function validateBackup(data, cards) {
  if (![1, 2].includes(data?.schemaVersion) || !Array.isArray(data.decks) || !data.decks.length || data.decks.length > 200) throw Error('This is not a supported Choom Deckbuilder backup.');
  const ids = new Set(cards.map(c => c.id));
  const check = map => {
    if (!map || typeof map !== 'object' || Array.isArray(map)) throw Error('Invalid card quantities.');
    for (const [id, q] of Object.entries(map)) if (!ids.has(id) || !Number.isInteger(q) || q < 0 || q > 9999) throw Error(`Invalid card or quantity: ${id}`);
  };
  const validName = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100;
  const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !['__proto__', 'prototype', 'constructor'].includes(value);
  let collections;
  if (data.schemaVersion === 1) {
    check(data.collection);
    collections = [{ id: 'collection-default', name: 'My collection', cards: { ...data.collection } }];
  } else {
    if (!Array.isArray(data.collections) || !data.collections.length || data.collections.length > 100) throw Error('A backup must contain between 1 and 100 collections.');
    const seen = new Set();
    collections = data.collections.map(c => {
      if (!c || !validId(c.id) || seen.has(c.id) || !validName(c.name)) throw Error('Invalid or duplicate collection information.');
      seen.add(c.id); check(c.cards);
      return { id: c.id, name: c.name.trim(), cards: { ...c.cards } };
    });
  }
  const collectionIds = new Set(collections.map(c => c.id));
  const deckIds = new Set();
  const decks = data.decks.map(d => {
    if (!d || !validId(d.id) || deckIds.has(d.id) || typeof d.name !== 'string' || d.name.length > 100) throw Error('Invalid deck information.');
    deckIds.add(d.id); check(d.cards);
    const sideboard = d.sideboard ?? {};
    check(sideboard);
    const demand = deckCopies({ cards: d.cards, sideboard });
    const sourceIds = data.schemaVersion === 1 ? [collections[0].id] : d.collectionIds;
    if (!Array.isArray(sourceIds) || new Set(sourceIds).size !== sourceIds.length || sourceIds.some(id => !collectionIds.has(id))) throw Error('Invalid deck collection sources.');
    const rawAssignments = d.assignments ?? {};
    if (!rawAssignments || typeof rawAssignments !== 'object' || Array.isArray(rawAssignments)) throw Error('Invalid copy assignments.');
    const assignments = Object.fromEntries(Object.entries(rawAssignments).map(([id, values]) => {
      if (!ids.has(id) || !demand[id] || !values || typeof values !== 'object' || Array.isArray(values)) throw Error('Invalid assigned card.');
      let total = 0;
      for (const [sourceId, q] of Object.entries(values)) {
        if (!sourceIds.includes(sourceId) || !Number.isInteger(q) || q < 0 || q > 9999) throw Error('Invalid assigned collection or quantity.');
        total += q;
      }
      if (total > demand[id]) throw Error('Assigned copies exceed the deck quantity.');
      return [id, { ...values }];
    }));
    const deck = { id: d.id, name: d.name, cards: { ...d.cards }, collectionIds: [...sourceIds], assignments };
    if (d.sideboard != null) deck.sideboard = { ...sideboard };
    if (typeof d.listId === 'string' && /^[a-f0-9-]{36}$/.test(d.listId)) deck.listId = d.listId;
    return deck;
  });
  const activeDeck = deckIds.has(data.activeDeck) ? data.activeDeck : decks[0].id;
  const planDeckIds = data.planDeckIds == null ? [activeDeck] : data.planDeckIds;
  if (!Array.isArray(planDeckIds) || planDeckIds.some(id => typeof id !== 'string')) throw Error('Invalid build plan deck selection.');
  const validPlanDeckIds = [...new Set(planDeckIds.filter(id => deckIds.has(id)))];
  const defaultPlanCollections = decks.filter(d => validPlanDeckIds.includes(d.id)).flatMap(d => d.collectionIds);
  const planCollectionIds = data.planCollectionIds == null ? (defaultPlanCollections.length ? defaultPlanCollections : decks.find(d => d.id === activeDeck).collectionIds) : data.planCollectionIds;
  if (!Array.isArray(planCollectionIds) || planCollectionIds.some(id => typeof id !== 'string')) throw Error('Invalid build plan collection selection.');
  const validPlanCollectionIds = [...new Set(planCollectionIds.filter(id => collectionIds.has(id)))];
  // Preserve the shopping totals of multi-deck plans saved before sharing was available.
  const planShareCards = typeof data.planShareCards === 'boolean' ? data.planShareCards : validPlanDeckIds.length < 2;
  return { schemaVersion: 2, collections, activeCollection: collectionIds.has(data.activeCollection) ? data.activeCollection : collections[0].id, decks, activeDeck, planDeckIds: validPlanDeckIds, planCollectionIds: validPlanCollectionIds, planShareCards, ...(data.planSideboards === false ? { planSideboards: false } : {}) };
}
