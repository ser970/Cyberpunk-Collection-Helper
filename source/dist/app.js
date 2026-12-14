import { COLORS, TYPES, quantity, parseList, deckStats, deckCopies, calculateBuildPlan, exportList, filterCards, validateBackup } from './core.js';
import { combineCollections, allocateDeck } from './collections.js';
import { chicago } from './chicago.js';
import { createRegionalView } from './regional.js';

const $ = (s, scope = document) => scope.querySelector(s);
const $$ = (s, scope = document) => [...scope.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = c => ({ Red: '#ef7772', Yellow: '#e6cd63', Green: '#78c693', Blue: '#76a7ed' }[c] || '#999');
const dot = c => `<i class="color-dot" style="--color:${color(c)}" aria-label="${esc(c)}"></i>`;
const ramBadge = (c, ram, extra = '') => `<span class="ram-badge ${extra}" style="--color:${color(c)}" title="${esc(c)} RAM: ${ram ?? 'unknown'}" aria-label="${esc(c)} RAM ${ram ?? 'unknown'}"><svg viewBox="0 0 28 22" aria-hidden="true"><path d="M7 2h13l6 5v10l-6 3H7l-5-5V7Z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="14" cy="11" r="7.4" fill="none" stroke="currentColor" stroke-width="1.1"/><text x="14" y="14.2" text-anchor="middle">&#215;${ram ?? '?'}</text></svg></span>`;
const uuid = () => globalThis.crypto?.randomUUID?.() || `deck-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const example = '2 Bonnie and Clyde\n3 Carnage at the Colosseum\n2 Detonate\n2 Industrial Assembly\n3 Memory Relapse\n1 Over the Edge';
const STORE = 'choom-deck-lab-v1';
let catalog, cards = [], byId = new Map(), state, tab = 'builder', limit = 36, listView = false, toastTimer;
let storageWarning = false;
let previewTimer, previewAnchor = null;
function hideCardPreview() {
  clearTimeout(previewTimer); previewAnchor = null;
  const preview = $('#card-hover-preview');
  if (preview) preview.hidden = true;
}
function showCardPreview(anchor) {
  const card = byId.get(anchor.dataset.previewCard), preview = $('#card-hover-preview');
  if (!card || !anchor.isConnected || $('#modal').open) return hideCardPreview();
  const image = $('#hover-card-image');
  image.src = card.image; image.alt = card.displayName;
  $('#hover-card-name').textContent = card.displayName;
  preview.hidden = false;
  const bounds = anchor.getBoundingClientRect(), box = preview.getBoundingClientRect(), gap = 14, margin = 12;
  const right = innerWidth - bounds.right - margin, left = bounds.left - margin;
  let x = right >= box.width + gap ? bounds.right + gap : bounds.left - box.width - gap;
  if (anchor.closest('#deck-panel') && left >= box.width + gap) x = bounds.left - box.width - gap;
  x = Math.max(margin, Math.min(x, innerWidth - box.width - margin));
  const y = Math.max(margin, Math.min(bounds.top + bounds.height / 2 - box.height / 2, innerHeight - box.height - margin));
  preview.style.left = `${Math.round(x)}px`; preview.style.top = `${Math.round(y)}px`;
}
function setupCardPreview() {
  const capable = () => innerWidth >= 720 && matchMedia('(hover: hover) and (pointer: fine)').matches;
  const schedule = anchor => {
    if (!anchor || !capable() || $('#modal').open) return hideCardPreview();
    if (previewAnchor === anchor) return;
    hideCardPreview(); previewAnchor = anchor;
    previewTimer = setTimeout(() => showCardPreview(anchor), 180);
  };
  document.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.target.closest('.card-controls, .deck-copy-sources, input, select, textarea')) return hideCardPreview();
    schedule(e.target.closest('[data-preview-card]'));
  });
  document.addEventListener('pointerout', e => { if (!e.relatedTarget) hideCardPreview(); });
  document.addEventListener('focusin', e => {
    if (e.target.matches('[data-action="detail"]:focus-visible, [data-eor-zoom]:focus-visible')) schedule(e.target.closest('[data-preview-card]'));
    else hideCardPreview();
  });
  document.addEventListener('focusout', hideCardPreview);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideCardPreview(); });
  window.addEventListener('scroll', hideCardPreview, true);
  window.addEventListener('resize', hideCardPreview);
  window.addEventListener('blur', hideCardPreview);
}
const freshFilters = () => ({ search: '', ownership: 'all', colors: [], type: '', rarity: '', tag: '', keyword: '', set: '', costMin: '', costMax: '', ramMin: '', ramMax: '', sellable: false, compatible: false, inDeck: false, sort: 'name', source: '' });
let filters = freshFilters();
const eventView = createRegionalView(chicago, {
  getState: () => state, card: id => byId.get(id), esc, color, notify, download,
  getPlan: buildPlanData, sharingOption, switchTab: setTab, addList: addRegionalList
});
const active = () => state.decks.find(d => d.id === state.activeDeck) || state.decks[0];
const editing = () => state.collections.find(c => c.id === state.activeCollection) || state.collections[0];
const deckPool = (deck = active()) => combineCollections(state.collections, deck.collectionIds);
const availableCards = () => tab === 'collection' ? editing().cards : deckPool();
const collectionName = id => state.collections.find(c => c.id === id)?.name || 'Removed collection';
const copyTotal = map => Object.values(map).reduce((sum, q) => sum + q, 0);
function refreshWorkspace() {
  persist(); updateCounts(); renderDeck(); renderCatalog();
  if (tab === 'decks') renderSavedDecks();
  if (tab === 'plans') renderBuildPlans();
}
function renderCollections() {
  const selected = active().collectionIds;
  const ordered = [...selected.map(id => state.collections.find(c => c.id === id)).filter(Boolean), ...state.collections.filter(c => !selected.includes(c.id))];
  $('#collection-editor').innerHTML = state.collections.map(c => `<option value="${esc(c.id)}" ${c.id === editing().id ? 'selected' : ''}>${esc(c.name)} (${copyTotal(c.cards)})</option>`).join('');
  $('#delete-collection').disabled = state.collections.length === 1;
  $('#collection-edit-note').textContent = tab === 'collection' ? `Browsing and editing ${editing().name}.` : `Owned controls edit ${editing().name}. Availability uses this deck's checked sources.`;
  $('#deck-source-choices').innerHTML = ordered.map(c => {
    const index = selected.indexOf(c.id);
    return `<div class="source-choice"><label><input type="checkbox" data-deck-source="${esc(c.id)}" ${index >= 0 ? 'checked' : ''}><span title="${esc(c.name)}">${esc(c.name)}</span><small>${copyTotal(c.cards)}</small></label>${index >= 0 ? `<button data-action="source-up" data-id="${esc(c.id)}" class="source-up" ${index === 0 ? 'disabled' : ''} aria-label="Use ${esc(c.name)} earlier" title="Move up: use this collection first">&#8593;</button>` : ''}</div>`;
  }).join('');
  $('#pool-summary').textContent = `${selected.length} selected / ${copyTotal(deckPool())} copies available`;
  if (filters.source && !selected.includes(filters.source)) filters.source = '';
  $('#filter-collection').innerHTML = '<option value="">Any selected source</option>' + selected.map(id => `<option value="${esc(id)}" ${filters.source === id ? 'selected' : ''}>${esc(collectionName(id))}</option>`).join('');
}
function editCollection(isNew = false) {
  if (isNew && state.collections.length >= 100) return notify('Maximum 100 collections.');
  modal(isNew ? 'Add a separate collection' : 'Rename collection', `<p>${isNew ? 'Give this collection a name, such as My cards or Alex. You can import its card list next.' : 'This changes the label everywhere, including deck source lists.'}</p><label class="field">Collection name<input id="collection-name" maxlength="100" value="${esc(isNew ? '' : editing().name)}" placeholder="For example: Alex's collection"></label>`, `<button class="button ghost" data-close>Cancel</button><button class="button yellow" id="save-collection">${isNew ? 'Create & import' : 'Save name'}</button>`);
  $('#save-collection').onclick = () => {
    const name = $('#collection-name').value.trim();
    if (!name) return $('#collection-name').focus();
    if (isNew) {
      const c = { id: uuid(), name, cards: {} };
      state.collections.push(c); state.activeCollection = c.id; active().collectionIds.push(c.id);
    } else editing().name = name;
    refreshWorkspace();
    if (isNew) openImport('collection'); else $('#modal').close();
  };
  $('#collection-name').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#save-collection').click(); } };
  $('#collection-name').focus(); $('#collection-name').select();
}
function deleteCollection() {
  if (state.collections.length < 2) return;
  const c = editing();
  modal('Delete collection?', `<p>Delete <strong>${esc(c.name)}</strong> and its ${copyTotal(c.cards)} owned copies? Deck card lists stay intact; their availability and source assignments will be recalculated. Download a Backup first to keep a copy.</p>`, '<button class="button ghost" data-close>Keep collection</button><button class="button ghost danger" id="confirm-delete-collection">Delete collection</button>');
  $('#confirm-delete-collection').onclick = () => {
    state.collections = state.collections.filter(item => item.id !== c.id);
    state.activeCollection = state.collections[0].id;
    state.planCollectionIds = state.planCollectionIds.filter(id => id !== c.id);
    for (const d of state.decks) {
      d.collectionIds = d.collectionIds.filter(id => id !== c.id);
      for (const [id, assignment] of Object.entries(d.assignments)) if (Object.hasOwn(assignment, c.id)) delete d.assignments[id];
    }
    refreshWorkspace(); $('#modal').close(); notify('Collection deleted; deck cards kept.');
  };
}
function sourceLabels(row) {
  if (!row) return '';
  const pieces = Object.entries(row.supplied).map(([id, q]) => `<span class="source-pill" title="From ${esc(collectionName(id))}">${esc(collectionName(id))} &times;${q}</span>`);
  if (row.missing) pieces.push(`<span class="source-pill shortage">Missing ${row.missing}</span>`);
  if (row.unassigned) pieces.push(`<span class="source-pill shortage">Unassigned ${row.unassigned}</span>`);
  return pieces.join('');
}
function openAssignments(id, returnToSources = false, sourceFilter = '') {
  const c = byId.get(id), d = active(), row = allocateDeck({ ...d, cards: deckCopies(d) }, state.collections).rows[id];
  if (!c || !row) return;
  const sourceIds = d.collectionIds;
  modal(`Assign copies: ${c.displayName}`, `<p>This deck needs <strong>${row.required}</strong>. Enter how many copies to use from each selected collection. Unassigned copies stay visible until you assign them. Auto uses sources from top to bottom.</p><div class="assignment-fields">${sourceIds.map(sourceId => `<label class="assignment-field"><span>${esc(collectionName(sourceId))}<small>${state.collections.find(item => item.id === sourceId).cards[id] || 0} available</small></span><input type="number" data-assign-source="${esc(sourceId)}" aria-label="Copies from ${esc(collectionName(sourceId))}" min="0" max="${Math.min(row.required, state.collections.find(item => item.id === sourceId).cards[id] || 0)}" value="${row.supplied[sourceId] || 0}"></label>`).join('') || '<p class="inline-note">Select a collection in Deck sources first.</p>'}</div><p id="assignment-total" class="inline-note"></p><p id="assignment-error" class="error-note" role="alert" hidden></p>`, '<button class="button ghost" id="cancel-assignment">Cancel</button><button class="button ghost" id="auto-assignment">Use auto</button><button class="button yellow" id="save-assignment">Save assignment</button>');
  const finish = () => { if (returnToSources) openDeckSources(sourceFilter); else $('#modal').close(); };
  const update = () => {
    const sum = $$('[data-assign-source]').reduce((n, input) => n + Math.max(0, Number(input.value) || 0), 0);
    $('#assignment-total').textContent = `${sum} of ${row.required} assigned${sum <= row.required ? ` / ${row.required - sum} unfilled` : ' / too many copies'}`;
  };
  $$('[data-assign-source]').forEach(input => input.oninput = update); update();
  $('#cancel-assignment').onclick = finish;
  $('#auto-assignment').onclick = () => { delete d.assignments[id]; refreshWorkspace(); finish(); };
  $('#save-assignment').onclick = () => {
    const values = {}, error = $('#assignment-error'); let total = 0;
    for (const input of $$('[data-assign-source]')) {
      const n = Number(input.value), sourceId = input.dataset.assignSource;
      if (!Number.isInteger(n) || n < 0 || n > Number(input.max)) { error.hidden = false; error.textContent = 'Use whole quantities within each collection\'s available copies.'; return; }
      if (n) values[sourceId] = n; total += n;
    }
    if (total > row.required) { error.hidden = false; error.textContent = `Assign at most ${row.required} copies in total.`; return; }
    d.assignments[id] = values; refreshWorkspace(); finish();
  };
}
function openDeckSources(filter = '') {
  const d = active(), allocation = allocateDeck({ ...d, cards: deckCopies(d) }, state.collections), rows = deckStats(d, cards, deckPool()).supplyRows;
  const selectedId = filter.startsWith('source:') ? filter.slice(7) : null;
  const shown = rows.filter(({ card }) => {
    const r = allocation.rows[card.id];
    return selectedId ? r.supplied[selectedId] > 0 : filter === 'missing' ? r.missing > 0 : filter === 'unassigned' ? r.unassigned > 0 : true;
  });
  modal('Sources & copies', `<p>Where the cards in <strong>${esc(d.name)}</strong> come from. Each saved deck keeps its own source selection and assignments. Stock is not reserved across different saved decks.</p><div class="source-summary">${d.collectionIds.map(id => `<span class="source-pill">${esc(collectionName(id))}: ${allocation.totals[id] || 0} used</span>`).join('') || '<span class="inline-note">No collections selected.</span>'}</div><label class="field">Show deck cards from<select id="deck-source-filter"><option value="">All selected collections</option>${d.collectionIds.map(id => `<option value="source:${esc(id)}" ${selectedId === id ? 'selected' : ''}>${esc(collectionName(id))}</option>`).join('')}<option value="missing" ${filter === 'missing' ? 'selected' : ''}>Missing copies</option><option value="unassigned" ${filter === 'unassigned' ? 'selected' : ''}>Unassigned copies</option></select></label><div class="deck-source-table">${shown.map(({ card, quantity: q }) => `<div class="source-report-row"><div><strong>${esc(card.displayName)}</strong><small>${card.type} / ${q} in deck${allocation.rows[card.id].manual ? ' / manual assignment' : ''}</small><div class="source-summary">${sourceLabels(allocation.rows[card.id])}</div></div><button class="button ghost small" data-action="assign-source" data-id="${card.id}" data-source-return="true" data-source-filter="${esc(filter)}">Assign</button></div>`).join('') || '<p class="inline-note">No deck cards match this source.</p>'}</div><p class="inline-note">Missing: ${allocation.missing} / available but unassigned: ${allocation.unassigned}. Auto fills from checked collections in their displayed order. Use Assign to choose exact copies.</p>`, `<button class="button ghost" data-close>Close</button><button class="button ghost" id="auto-all-sources">Auto assign all</button><button class="button yellow" id="download-source-list">${selectedId ? 'Download collection list' : 'Download source report'}</button>`);
  $('#deck-source-filter').onchange = e => { const value = e.target.value; openDeckSources(value); $('#deck-source-filter').focus(); };
  $('#auto-all-sources').onclick = () => { d.assignments = {}; refreshWorkspace(); openDeckSources(filter); };
  $('#download-source-list').onclick = () => {
    const mapFor = sourceId => Object.fromEntries(Object.entries(allocation.rows).filter(([, r]) => r.supplied[sourceId] > 0).map(([id, r]) => [id, r.supplied[sourceId]]));
    let text;
    if (selectedId) text = exportList(mapFor(selectedId), cards);
    else if (filter === 'missing' || filter === 'unassigned') text = exportList(Object.fromEntries(Object.entries(allocation.rows).filter(([, r]) => r[filter]).map(([id, r]) => [id, r[filter]])), cards);
    else text = `# ${d.name} - sources\n\n` + d.collectionIds.map(id => `# ${collectionName(id)}\n${exportList(mapFor(id), cards) || '# No copies used'}`).join('\n\n') + ['missing', 'unassigned'].map(key => `\n\n# ${key.toUpperCase()}\n${exportList(Object.fromEntries(Object.entries(allocation.rows).filter(([, r]) => r[key]).map(([id, r]) => [id, r[key]])), cards) || '# None'}`).join('');
    download(`${safeName(d.name)}-${safeName(selectedId ? collectionName(selectedId) : filter || 'sources')}.txt`, text);
  };
}
function notify(text) { $('#toast').textContent = text; $('#toast').classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3300); }
function persist() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ schemaVersion: 2, ...state }));
    $('#save-state').innerHTML = '<i></i> Saved on this device';
  } catch {
    $('#save-state').textContent = 'SAVE FAILED — EXPORT BACKUP';
    if (!storageWarning) { notify('Browser storage unavailable. Export a backup before leaving.'); storageWarning = true; }
  }
}
function updateCounts() {
  const all = combineCollections(state.collections, state.collections.map(c => c.id));
  const owned = editing().cards;
  $('#collection-badge').textContent = copyTotal(all);
  $('#decks-badge').textContent = state.decks.length;
  $('#plan-badge').textContent = state.planDeckIds.length;
  $('#onboarding').hidden = tab === 'regional' || tab === 'plans' || Boolean(copyTotal(all) || state.dismissed);
  if (tab === 'collection') $('#page-description').textContent = `${editing().name}: ${copyTotal(owned)} copies / ${Object.values(owned).filter(q => q > 0).length} unique cards. Other collections stay separate.`;
  renderCollections();
}
function setTab(next, fromLink = false) {
  hideCardPreview();
  if (!fromLink && location.hash.startsWith('#chicago')) {
    try { history.replaceState(null, '', location.href.split('#')[0]); }
    catch { location.hash = ''; }
  }
  if (next !== 'regional') eventView.clear();
  if (tab !== next) window.scrollTo(0, 0);
  tab = next;
  document.body.classList.remove('mobile-deck-open');
  $('#mobile-deck').setAttribute('aria-expanded', 'false');
  $('#mobile-deck-label').textContent = 'View deck';
  $$('.nav [data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.body.classList.toggle('collection-mode', tab === 'collection');
  $('#workbench').hidden = !['builder', 'collection'].includes(tab);
  $('#saved-decks').hidden = tab !== 'decks';
  $('#build-plans').hidden = tab !== 'plans';
  $('#regional').hidden = tab !== 'regional';
  $('.workspace-title').hidden = tab === 'regional';
  $('#collection-manager').hidden = $('#workbench').hidden;
  $('#workspace-actions').hidden = $('#workbench').hidden;
  $('#page-title').innerHTML = tab === 'collection' ? 'My collections<span>.</span>' : tab === 'decks' ? 'Saved decks<span>.</span>' : tab === 'plans' ? 'Plan several builds<span>.</span>' : 'Build your next deck<span>.</span>';
  $('#page-description').textContent = tab === 'decks' ? 'Every deck saves automatically as you build.' : tab === 'plans' ? 'Combine decks and collections to see the real shared shopping list.' : 'Your collection, the full card pool, and your next winning deck.';
  updateCounts();
  if (tab === 'decks') renderSavedDecks();
  else if (tab === 'plans') renderBuildPlans();
  else if (tab === 'regional') eventView.render();
  else renderCatalog();
}
function fillSelect(id, values) { $(id).insertAdjacentHTML('beforeend', values.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('')); }
function setupFilters() {
  fillSelect('#filter-type', TYPES);
  fillSelect('#filter-rarity', [...new Set(cards.map(c => c.rarity).filter(Boolean))].sort());
  fillSelect('#filter-set', [...new Set(cards.flatMap(c => c.sets))].sort());
  fillSelect('#filter-tag', [...new Set(cards.flatMap(c => c.tags))].sort());
  fillSelect('#filter-keyword', [...new Set(cards.flatMap(c => c.keywords))].sort());
  $('#color-filters').innerHTML = COLORS.map(c => `<button class="color-filter" data-color="${c}" style="--color:${color(c)}" aria-pressed="false"><span></span>${c}</button>`).join('');
  for (const [id, key] of Object.entries({ '#filter-collection': 'source', '#filter-type': 'type', '#filter-rarity': 'rarity', '#filter-set': 'set', '#filter-tag': 'tag', '#filter-keyword': 'keyword', '#cost-min': 'costMin', '#cost-max': 'costMax', '#ram-min': 'ramMin', '#ram-max': 'ramMax', '#sort': 'sort' })) {
    $(id).addEventListener('change', e => { filters[key] = e.target.value; limit = 36; renderCatalog(); });
  }
  for (const [id, key] of Object.entries({ '#filter-sellable': 'sellable', '#filter-compatible': 'compatible', '#filter-in-deck': 'inDeck' })) {
    $(id).addEventListener('change', e => { filters[key] = e.target.checked; limit = 36; renderCatalog(); });
  }
  $('#color-filters').addEventListener('click', e => {
    const b = e.target.closest('[data-color]'); if (!b) return;
    const c = b.dataset.color;
    filters.colors = filters.colors.includes(c) ? filters.colors.filter(v => v !== c) : [...filters.colors, c];
    b.classList.toggle('active', filters.colors.includes(c)); b.setAttribute('aria-pressed', filters.colors.includes(c)); limit = 36; renderCatalog();
  });
  $('#ownership').addEventListener('click', e => { const b = e.target.closest('[data-owner]'); if (!b) return; filters.ownership = b.dataset.owner; limit = 36; syncOwnership(); renderCatalog(); });
  $('#search').addEventListener('input', e => { filters.search = e.target.value; limit = 36; renderCatalog(); });
  $('#reset-filters').onclick = $('#empty-reset').onclick = resetFilters;
  $('#mobile-filters').onclick = () => { $('#filters').classList.toggle('open'); $('#mobile-filters').setAttribute('aria-expanded', $('#filters').classList.contains('open')); };
  $('#grid-view').onclick = () => setView(false);
  $('#list-view').onclick = () => setView(true);
  $('#load-more').onclick = () => { limit += 36; renderCatalog(); };
}
function syncOwnership() { $$('#ownership button').forEach(b => { const selected = filters.ownership === b.dataset.owner; b.classList.toggle('active', selected); b.setAttribute('aria-pressed', selected); }); }
function resetFilters() {
  filters = freshFilters(); limit = 36;
  $$('#filters select').forEach(s => s.value = '');
  $$('#filters input[type=number]').forEach(s => s.value = '');
  $$('.check-filters input[type=checkbox]').forEach(s => s.checked = false);
  $$('#color-filters button').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
  $('#search').value = ''; $('#sort').value = 'name'; syncOwnership(); renderCatalog();
}
function setView(list) { listView = list; $('#grid-view').setAttribute('aria-pressed', !list); $('#list-view').setAttribute('aria-pressed', list); $('#grid-view').classList.toggle('active', !list); $('#list-view').classList.toggle('active', list); renderCatalog(); }
function collectionStock(c) {
  return state.collections.map(col => `<div class="detail-stock-row"><span>${esc(col.name)}${active().collectionIds.includes(col.id) ? ' <small>(deck source)</small>' : ''}</span><strong>${col.cards[c.id] || 0}</strong></div>`).join('');
}
function ownedControls(c, modal = false) {
  const q = editing().cards[c.id] || 0;
  return `<div class="owned-control"><span>Owned</span><button class="step" data-action="own-minus" data-id="${c.id}" aria-label="Remove owned copy of ${esc(c.displayName)}" ${q ? '' : 'disabled'}>−</button><input class="qty-edit" data-owned="${c.id}" type="number" min="0" max="9999" value="${q}" aria-label="Owned quantity of ${esc(c.displayName)} in ${esc(editing().name)}"><button class="step" data-action="own-plus" data-id="${c.id}" aria-label="Add owned copy of ${esc(c.displayName)}">+</button></div>`;
}
function renderCatalog() {
  hideCardPreview();
  const owned = availableCards();
  const candidates = filters.source && tab !== 'collection' ? cards.filter(c => (state.collections.find(item => item.id === filters.source)?.cards[c.id] || 0) > 0) : cards;
  const results = filterCards(candidates, filters, owned, active()), currentCopies = deckCopies(active());
  $('#result-count').innerHTML = `<strong>${results.length}</strong> / ${cards.length} cards`;
  $('#card-grid').classList.toggle('list-mode', listView);
  $('#card-grid').innerHTML = results.slice(0, limit).map(c => {
    const q = owned[c.id] || 0, d = currentCopies[c.id] || 0;
    return `<article class="card ${q ? '' : 'unowned'}" data-card="${c.id}" data-preview-card="${c.id}"><button class="card-image" data-action="detail" data-id="${c.id}" aria-label="View ${esc(c.displayName)}"><img src="${c.image}" alt="${esc(c.displayName)}" loading="lazy" width="536" height="750"><span class="card-flag ${q ? 'owned' : ''}">${q ? `${q} ${tab === 'collection' ? 'OWNED' : 'AVAILABLE'}` : 'NOT AVAILABLE'}</span>${d ? `<span class="card-flag in-deck">${d} IN DECK</span>` : ''}</button><div class="card-info"><button class="card-title" data-action="detail" data-id="${c.id}" title="${esc(c.displayName)}">${esc(c.name)}</button><span class="card-subname">${esc(c.subname || '')}</span><div class="card-meta">${ramBadge(c.color, c.ram)}<span class="card-type-label">${c.type.toUpperCase()}</span><span class="cost">${c.cost == null ? '-' : `€$ ${c.cost}`}</span></div></div><div class="card-collection-sources">${state.collections.filter(col => col.cards[c.id] > 0).slice(0, 3).map(col => `<span class="source-pill ${(tab === 'collection' ? col.id !== editing().id : !active().collectionIds.includes(col.id)) ? 'excluded' : ''}" title="${esc(col.name)} owns ${col.cards[c.id]}${active().collectionIds.includes(col.id) ? ' / selected deck source' : ' / not a selected deck source'}">${esc(col.name)}: ${col.cards[c.id]}</span>`).join('') || '<span class="no-owner">No tracked copies</span>'}</div><div class="card-controls">${ownedControls(c)}<button class="add-card" data-action="deck-plus" data-id="${c.id}" aria-label="Add ${esc(c.displayName)} to deck">＋ Deck</button></div></article>`;
  }).join('');
  $('#empty-results').hidden = results.length > 0;
  $('#load-more').hidden = results.length <= limit;
  $('#load-more').textContent = `Load more cards (${Math.max(0, results.length - limit)} remaining)`;
}
function updateOwnership(id, value) {
  const q = quantity(value);
  if (q) editing().cards[id] = q; else delete editing().cards[id];
  persist(); updateCounts(); renderCatalog(); renderDeck();
  if ($('#modal [data-detail-id]')?.dataset.detailId === id) { const input = $('#modal [data-owned]'); if (input) input.value = q; if ($('#detail-collection-stock')) $('#detail-collection-stock').innerHTML = collectionStock(byId.get(id)); const minus = $('#modal [data-action="own-minus"]'); if (minus) minus.disabled = !q; }
}
function changeDeck(id, delta, side = false) {
  const c = byId.get(id), d = active(), zone = side ? (d.sideboard ??= {}) : d.cards, q = zone[id] || 0;
  if (!c) return;
  if (delta > 0) {
    if (side && (c.type === 'Legend' || copyTotal(zone) >= 7)) return notify('Sideboards hold up to seven non-Legend cards.');
    if ((deckCopies(d)[id] || 0) >= (c.type === 'Legend' ? 1 : 3)) return notify(c.type === 'Legend' ? 'This Legend is already in your deck.' : 'Maximum 3 copies of a card per deck.');
    if (c.type === 'Legend' && deckStats(d, cards).legendCount >= 3) return notify('Remove a Legend before adding another (3 maximum).');
    if (!side && c.type !== 'Legend' && deckStats(d, cards).count >= 50) return notify('Draw deck has reached 50 cards. Remove a card first.');
  }
  const next = Math.max(0, q + delta);
  delete d.assignments[id];
  if (next) zone[id] = next; else delete zone[id];
  persist(); renderCatalog(); renderDeck();
  if (delta > 0) notify(`Added ${c.displayName}`);
}
function deckCardRow(c, q, sourceRow, owned, side = false) {
  const legend = c.type === 'Legend', max = legend ? 1 : 3;
  const remaining = Math.max(0, (owned[c.id] || 0) - (side ? active().cards[c.id] || 0 : 0));
  const split = (active().sideboard?.[c.id] || 0) > 0 && active().cards[c.id] > 0;
  return `<div class="deck-card ${legend ? 'deck-legend' : ''}" data-deck-card="${c.id}"><div class="deck-row" data-preview-card="${c.id}">
    <img class="deck-row-art" src="${esc(c.image)}" alt="" aria-hidden="true" draggable="false" loading="lazy">
    <span class="row-cost" title="Cost: ${c.cost ?? 'unpublished'}">${c.cost ?? '&ndash;'}</span>
    ${ramBadge(c.color, c.ram, 'row-ram')}
    <button class="row-name" data-action="detail" data-id="${c.id}" title="${esc(c.displayName)}">${esc(c.displayName)}</button>
    ${q > remaining ? `<span class="missing-indicator" title="Copies missing from selected collections">-${q - remaining}</span>` : ''}
    <button class="step ${legend ? 'legend-remove' : ''}" data-action="deck-minus" data-side="${side}" data-id="${c.id}" aria-label="Remove ${esc(c.displayName)} from ${side ? 'sideboard' : 'deck'}">${legend ? '&times;' : '&minus;'}</button>
    <span class="row-quantity">${q}</span>
    <button class="step" data-action="deck-plus" data-side="${side}" data-id="${c.id}" aria-label="Add ${esc(c.displayName)} to ${side ? 'sideboard' : 'deck'}" ${sourceRow.required >= max || (side && copyTotal(active().sideboard) >= 7) ? 'disabled' : ''}>+</button>
  </div><button class="deck-copy-sources" data-action="assign-source" data-id="${c.id}" aria-label="Assign sources for ${esc(c.displayName)}">${split ? '<span class="inline-note">Both zones</span>' : ''}${sourceLabels(sourceRow)}<span class="assign-hint">Edit</span></button></div>`;
}
function renderDeck() {
  hideCardPreview();
  const d = active(), owned = deckPool(), s = deckStats(d, cards, owned), supply = allocateDeck({ ...d, cards: deckCopies(d) }, state.collections);
  renderCollections();
  $('#mobile-deck-count').textContent = s.count + s.legendCount;
  $('#deck-select').innerHTML = state.decks.map(deck => `<option value="${esc(deck.id)}" ${deck.id === d.id ? 'selected' : ''}>${esc(deck.name)}</option>`).join('');
  const slots = s.legends.slice(0, 3).map(({ card: c, quantity: q }) => deckCardRow(c, q, supply.rows[c.id], owned));
  for (let i = slots.length; i < 3; i++) slots.push(`<button class="legend-slot empty-slot" data-action="find-legends"><span>+</span>Choose Legend ${i + 1}</button>`);
  let groups = '';
  for (const type of TYPES.filter(t => t !== 'Legend')) {
    const rows = s.main.filter(r => r.card.type === type).sort((a, b) => (a.card.cost ?? 0) - (b.card.cost ?? 0) || a.card.displayName.localeCompare(b.card.displayName));
    if (!rows.length) continue;
    groups += `<div class="deck-group"><h3>${type.toUpperCase()}${type === 'Gear' ? '' : 'S'}<span>${rows.reduce((n, r) => n + r.quantity, 0)}</span></h3>${rows.map(({ card: c, quantity: q }) => deckCardRow(c, q, supply.rows[c.id], owned)).join('')}</div>`;
  }
  if (d.sideboard) {
    const sideRows = Object.entries(d.sideboard).filter(([, q]) => q > 0);
    groups += `<div class="deck-group"><h3>SIDEBOARD<span>${copyTotal(d.sideboard)} / 7</span></h3>${sideRows.map(([id, q]) => deckCardRow(byId.get(id), q, supply.rows[id], owned, true)).join('')}<button class="text-button" data-action="edit-sideboard">Edit sideboard</button></div>`;
  }
  const peak = Math.max(1, ...s.curve.map(c => c.quantity));
  $('#deck-content').innerHTML = `
    <div class="deck-progress"><span><b>${s.count}</b> / 40-50 cards</span><small>${s.legendCount}/3 Legends${d.sideboard ? ` · ${copyTotal(d.sideboard)} side` : ''}</small></div>
    <div class="progress-track"><span style="width:${Math.min(100, s.count / 40 * 100)}%"></span></div>
    <div class="deck-supply-summary"><div class="supply-heading"><span>COLLECTIONS USED</span><button class="text-button" data-action="deck-sources">Sources &amp; copies</button></div><div class="source-summary">${d.collectionIds.map(id => `<span class="source-pill">${esc(collectionName(id))}: ${supply.totals[id] || 0}</span>`).join('') || '<span class="inline-note">Select a collection under Deck sources.</span>'}</div>${supply.unassigned ? `<button class="text-button unassigned-note" data-action="deck-sources">${supply.unassigned} available copies still unassigned</button>` : ''}</div>
    <div class="section-heading">LEGENDS<span>YOUR CREW'S RAM</span></div><div class="legend-slots">${slots.join('')}</div>
    <div class="ram-strip"><span>RAM LIMIT</span>${COLORS.map(c => `<span class="ram-value">${dot(c)}${s.ram[c]}</span>`).join('')}</div>
    ${groups || '<div class="deck-empty"><p>Your deck is ready to build.<br>Add cards using <strong>+ Deck</strong>.</p><button class="text-button" data-action="find-legends">Choose your Legends &rarr;</button></div>'}
    <div class="deck-health ${s.issues.length ? '' : 'valid'}">${s.issues.length ? `<details><summary class="health-title"><span>!</span> ${s.issues.length} deck check${s.issues.length === 1 ? '' : 's'} to resolve</summary><ul>${s.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul></details>` : '<div class="health-title"><span>&#10003;</span> Deck passes construction checks</div>'}</div>
    ${s.missing.length ? `<div class="missing-banner"><span>${s.missing.reduce((n, r) => n + r.missing, 0)} copies missing from selected collections</span><button class="text-button" data-action="missing">View list</button></div>` : s.rows.length && !supply.unassigned ? '<p class="inline-note">All copies are supplied by the selected collections.</p>' : ''}
    <div class="stats"><div class="stats-heading"><span>COST CURVE</span><span>AVG <b>${s.averageCost.toFixed(1)}</b></span></div><div class="curve" role="img" aria-label="Cost distribution: ${s.curve.map(c => `${c.cost} cost: ${c.quantity}`).join(', ')}">${s.curve.map(c => `<div class="curve-column" title="Cost ${c.cost}: ${c.quantity} cards"><small>${c.quantity || ''}</small><div class="curve-bar" style="height:${Math.max(2, c.quantity / peak * 40)}px"></div><span>${c.cost}</span></div>`).join('')}</div><div class="stats-bottom"><span>SELLABLE <b>${s.sellable}/${s.count}</b></span><span><b>${s.count ? Math.round(s.sellable / s.count * 100) : 0}%</b> OF DRAW DECK</span></div></div>`;
}
function modal(title, body, actions = '') {
  hideCardPreview();
  $('#modal-content').innerHTML = `<div class="modal-head"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button" data-close aria-label="Close dialog">×</button></div><div class="modal-body">${body}${actions ? `<div class="modal-actions">${actions}</div>` : ''}</div>`;
  if (!$('#modal').open) $('#modal').showModal();
}
function detail(id) {
  const c = byId.get(id); if (!c) return;
  modal(c.displayName, `<div class="card-detail" data-detail-id="${c.id}"><img class="detail-image" src="${c.image}" alt="${esc(c.displayName)}"><div><div class="detail-meta"><span class="pill color" style="--color:${color(c.color)}">${c.color}</span><span class="pill">${c.type}</span><span class="pill">${esc(c.rarity)}</span></div><div class="detail-stats"><div>COST<strong>${c.cost ?? '—'}</strong></div><div>POWER<strong>${c.power ?? '—'}</strong></div><div>RAM<strong>${c.ram ?? '—'}</strong></div><div>SELLABLE<strong>${c.sellable ? '€$' : '—'}</strong></div></div><p class="rules-text">${esc(c.rules || 'No rules text published in the source catalog.').replace(/\{([^}]+)\}/g, '<strong>$1</strong>')}</p>${c.tags.length ? `<div class="detail-meta" style="margin-top:17px">${c.tags.map(t => `<span class="pill">${esc(t)}</span>`).join('')}</div>` : ''}${c.legality === 'not-legal' ? '<div class="error-note">This card is marked not legal in the source catalog. You can still track it in your collection.</div>' : ''}<div id="detail-collection-stock" class="detail-collection-stock">${collectionStock(c)}</div><div class="detail-controls">${ownedControls(c, true)}<button class="button yellow" data-action="deck-plus" data-id="${c.id}">＋ Add to deck</button></div><p class="detail-artist">${esc(c.set)} · #${esc(c.number)}<br>Artist: ${esc(c.artist || 'Unlisted')}<br><a href="${esc(c.source)}" target="_blank" rel="noopener noreferrer">Official card page ↗</a></p></div></div><details class="printings"><summary>${c.printings.length} printings · Collection counts combine all versions</summary><div class="table-scroll"><table><thead><tr><th>NUMBER</th><th>SET</th><th>RARITY</th><th>LANGUAGE</th></tr></thead><tbody>${c.printings.map(p => `<tr><td>${esc(p.number)}</td><td>${esc(p.set)}</td><td>${esc(p.rarity)}</td><td>${esc(p.language)}</td></tr>`).join('')}</tbody></table></div></details>`);
}
function openImport(target = 'collection', text = '') {
  const collection = target === 'collection';
  const destinationFields = collection ? `<label class="field">Import into collection<select id="import-collection-target">${state.collections.map(c => `<option value="${esc(c.id)}" ${c.id === editing().id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="__new__">+ New separate collection</option></select></label><label class="field" id="import-new-name-field" hidden>New collection name<input id="import-new-name" maxlength="100" placeholder="For example: Alex"></label>` : '';
  modal(collection ? 'Import your collection' : 'Import a deck', `<p>Paste a list or upload a text file. Each line uses <strong>quantity + full card name</strong>. Duplicate lines are combined. Review matches before applying.</p>${destinationFields}<label class="file-drop">↑ Upload a .txt or .dek card list<input type="file" id="import-file" accept=".txt,.dek,text/plain"></label><textarea id="import-text" rows="7" spellcheck="false" aria-label="Card list" placeholder="2 Bonnie and Clyde&#10;3 Carnage at the Colosseum&#10;2 Detonate">${esc(text)}</textarea>${collection ? '<div class="import-options"><label><input type="radio" name="import-mode" value="add" checked> Add to existing quantities</label><label><input type="radio" name="import-mode" value="replace"> Replace only this collection</label></div>' : '<p class="inline-note">This replaces the current deck. Your collection quantities stay the same.</p>'}<div id="import-preview" class="import-preview" hidden></div>`, '<button class="button ghost" data-close>Cancel</button><button class="button yellow" id="apply-import" disabled>Import cards</button>');
  if (collection) $('#import-collection-target').onchange = e => { $('#import-new-name-field').hidden = e.target.value !== '__new__'; };
  let parsed;
  const preview = () => {
    const raw = $('#import-text').value;
    const parts = collection ? [raw] : raw.split(/^\s*sideboard\s*:?\s*$/im);
    parsed = parseList(parts[0], cards);
    if (parts.length > 1) {
      const side = parseList(parts.slice(1).join('\n'), cards);
      parsed.sideboard = side.quantities; parsed.count += side.count;
      parsed.errors.push(...side.errors);
      if (side.count > 7 || side.matched.some(r => r.card.type === 'Legend')) parsed.errors.push({line: 'SB', text: 'Sideboard', message: 'Choose up to seven non-Legend cards.'});
    }
    const node = $('#import-preview'); node.hidden = !$('#import-text').value.trim();
    node.innerHTML = `<div class="preview-summary">${parsed.count} copies · ${Object.keys(deckCopies({ cards: parsed.quantities, sideboard: parsed.sideboard })).length} cards matched${parsed.sideboard ? ` · ${copyTotal(parsed.sideboard)} in sideboard` : ''}${parsed.errors.length ? ` · ${parsed.errors.length} problem lines` : ''}</div>${parsed.errors.map(e => `<div class="error-row">Line ${e.line}: ${esc(e.text)}<br>${esc(e.message)}</div>`).join('')}${Object.entries(deckCopies({ cards: parsed.quantities, sideboard: parsed.sideboard })).map(([id, q]) => `<div class="preview-row"><span>${esc(byId.get(id).displayName)}</span><strong>×${q}</strong></div>`).join('')}`;
    $('#apply-import').disabled = !parsed.count || parsed.errors.length > 0;
    $('#apply-import').textContent = parsed.errors.length ? 'Fix problem lines to import' : `Import ${parsed.count} copies`;
  };
  $('#import-text').oninput = preview;
  $('#import-file').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 2_000_000) return notify('Choose a card list under 2 MB.');
    try { $('#import-text').value = await file.text(); preview(); } catch { notify('Could not read this file.'); }
  };
  $('#apply-import').onclick = () => {
    if (!parsed || parsed.errors.length || !parsed.count) return;
    if (collection) {
      const targetId = $('#import-collection-target').value, isNew = targetId === '__new__';
      if (isNew && state.collections.length >= 100) return notify('Maximum 100 collections.');
      const name = isNew ? $('#import-new-name').value.trim() : '';
      if (isNew && !name) { $('#import-new-name').focus(); return notify('Name the new collection first.'); }
      const destination = isNew ? { id: uuid(), name, cards: {} } : state.collections.find(c => c.id === targetId);
      if (!destination) return;
      const replace = $('input[name="import-mode"]:checked').value === 'replace';
      const next = replace ? {} : { ...destination.cards };
      for (const [id, q] of Object.entries(parsed.quantities)) {
        if ((next[id] || 0) + q > 9999) return notify(`${byId.get(id).displayName}: total would exceed 9999.`);
        next[id] = (next[id] || 0) + q;
      }
      destination.cards = next;
      if (isNew) { state.collections.push(destination); active().collectionIds.push(destination.id); }
      state.activeCollection = destination.id;
    } else {
      active().cards = { ...parsed.quantities }; active().assignments = {};
      delete active().listId; delete active().sideboard;
      if (parsed.sideboard) active().sideboard = { ...parsed.sideboard };
    }
    persist(); updateCounts(); renderCatalog(); renderDeck(); if (tab === 'decks') renderSavedDecks(); $('#modal').close(); notify(`Imported ${parsed.count} copies into ${collection ? editing().name : 'the current deck'}.`);
  };
  preview();
}
function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const safeName = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'deck';
function openExport(target = 'deck') {
  const isDeck = target === 'deck';
  const text = exportList(isDeck ? active().cards : editing().cards, cards) + (isDeck && copyTotal(active().sideboard || {}) ? '\n\nSideboard\n' + exportList(active().sideboard, cards) : '');
  modal(isDeck ? 'Export your deck' : `Export: ${editing().name}`, `<p>Standard quantity-and-name format. Copy the list or download it as a text file.</p><textarea id="export-text" rows="13" readonly aria-label="Exported card list">${esc(text)}</textarea>`, '<button class="button ghost" data-close>Close</button><button class="button ghost" id="copy-export">Copy list</button><button class="button yellow" id="download-export">↓ Download .txt</button>');
  $('#copy-export').onclick = async () => {
    try { await navigator.clipboard.writeText(text); notify('Card list copied.'); } catch { $('#export-text').focus(); $('#export-text').select(); notify('Text selected. Press Ctrl+C to copy.'); }
  };
  $('#download-export').onclick = () => download(`${isDeck ? safeName(active().name) : safeName(editing().name)}.txt`, text);
}
function tcgplayerMassEntryList(quantityById) {
  return cards.filter(c => quantityById[c.id] > 0)
    .sort((a, b) => (a.type === 'Legend' ? 0 : 1) - (b.type === 'Legend' ? 0 : 1) || a.displayName.localeCompare(b.displayName))
    .map(c => {
      const plain = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '');
      const name = `${plain(c.name)}${c.subname ? ` - ${plain(c.subname)}` : ''}`;
      const sameSet = c.printings.filter(p => p.set === c.set);
      const rarityOptions = new Set(sameSet.map(p => p.rarity).filter(Boolean));
      const numberRarity = sameSet.find(p => p.number === c.number)?.rarity || c.rarity;
      const letterVariant = c.number.match(/\d+([a-z])$/i)?.[1];
      const rarityLabels = { 'Iconic Legend': 'ILegend', 'Iconic Other': 'IO', 'Iconic Secret': 'ISecret' };
      const variant = letterVariant ? ` (${letterVariant})` : rarityOptions.size > 1 ? ` (${rarityLabels[numberRarity] || numberRarity})` : '';
      return `${quantityById[c.id]} ${name}${variant}`;
    }).join('\n');
}
function showMissing() {
  const s = deckStats(active(), cards, deckPool());
  const missing = Object.fromEntries(s.missing.map(r => [r.card.id, r.missing]));
  const tcgplayerList = tcgplayerMassEntryList(missing);
  const appList = exportList(missing, cards);
  const tcgplayerLink = s.missing.length ? `<a class="button yellow" id="shop-missing-tcg" href="https://www.tcgplayer.com/massentry?productline=Cyberpunk%20TCG" target="_blank" rel="noopener noreferrer">Copy list &amp; open TCGplayer</a>` : '';
  modal('Missing from selected collections', `<p>Extra copies needed to build <strong>${esc(active().name)}</strong>. This button copies the list and opens Cyberpunk TCG Mass Entry. Paste the list, then review the results before adding to your cart.</p><textarea id="tcgplayer-missing-list" rows="10" readonly aria-label="TCGplayer missing card list">${esc(tcgplayerList || 'You own every card in this deck.')}</textarea>`, `<button class="button ghost" data-close>Close</button><button class="button ghost" id="download-app-missing">Download app list</button><button class="button ghost" id="download-tcgplayer-missing">Download TCGplayer list</button>${tcgplayerLink}`);
  $('#download-app-missing').onclick = () => download(`${safeName(active().name)}-missing.txt`, appList);
  $('#download-tcgplayer-missing').onclick = () => download(`${safeName(active().name)}-tcgplayer-missing.txt`, tcgplayerList);
  $('#shop-missing-tcg')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(tcgplayerList); notify('List copied. Paste it into TCGplayer Mass Entry.'); }
    catch { const field = $('#tcgplayer-missing-list'); field.focus(); field.select(); notify('List selected. Press Ctrl+C, then paste it into TCGplayer Mass Entry.'); }
  });
}
function renameDeck(isNew = false) {
  if (isNew && state.decks.length >= 200) return notify('Maximum 200 saved decks. Export a backup before removing old decks.');
  modal(isNew ? 'Create a deck' : 'Rename deck', `<label class="field">Deck name<input class="rename-input" id="deck-name" maxlength="100" value="${esc(isNew ? '' : active().name)}" placeholder="Enter a deck name"></label>`, '<button class="button ghost" data-close>Cancel</button><button class="button yellow" id="save-name">Save deck</button>');
  $('#save-name').onclick = () => {
    const name = $('#deck-name').value.trim(); if (!name) return $('#deck-name').focus();
    if (isNew) { const d = { id: uuid(), name, cards: {}, collectionIds: [...active().collectionIds], assignments: {} }; state.decks.push(d); state.activeDeck = d.id; if (tab === 'plans') state.planDeckIds.push(d.id); }
    else active().name = name;
    persist(); updateCounts(); renderDeck(); renderCatalog(); if (tab === 'decks') renderSavedDecks(); if (tab === 'plans') renderBuildPlans(); $('#modal').close();
  };
  $('#deck-name').onkeydown = e => {
    if (e.key === 'Enter') { e.preventDefault(); $('#save-name').click(); }
  };
  $('#deck-name').focus(); $('#deck-name').select();
}
function duplicateDeck(id = active().id) {
  if (state.decks.length >= 200) return notify('Maximum 200 saved decks. Export a backup before removing old decks.');
  const original = state.decks.find(d => d.id === id); if (!original) return;
  const d = { id: uuid(), name: `${original.name.slice(0, 90)} (copy)`, cards: { ...original.cards }, collectionIds: [...original.collectionIds], assignments: Object.fromEntries(Object.entries(original.assignments).map(([id, map]) => [id, { ...map }])) };
  if (original.sideboard) d.sideboard = { ...original.sideboard };
  state.decks.push(d); if (tab === 'plans') state.planDeckIds.push(d.id); state.activeDeck = d.id; persist(); updateCounts(); renderCatalog(); renderDeck(); if (tab === 'decks') renderSavedDecks(); if (tab === 'plans') renderBuildPlans(); notify('Deck duplicated.');
}
function renderSavedDecks() {
  $('#saved-decks').innerHTML = `<div class="saved-decks-heading"><p>${state.decks.length} saved deck${state.decks.length === 1 ? '' : 's'} · Stored on this device</p><button class="button yellow" data-action="new">＋ New deck</button></div><div class="saved-deck-grid">${state.decks.map(d => {
    const s = deckStats(d, cards, deckPool(d));
    return `<article class="saved-deck-card"><h2>${esc(d.name)}</h2><div class="source-summary saved-source-summary">${d.collectionIds.map(id => `<span class="source-pill">${esc(collectionName(id))}</span>`).join('') || '<span class="inline-note">No sources selected</span>'}</div><div class="saved-legends">${s.legends.map(r => `<img src="${r.card.image}" alt="${esc(r.card.displayName)}">`).join('') || '<span class="inline-note">No Legends selected yet.</span>'}</div><p>${s.count} draw cards · ${s.legendCount}/3 Legends${d.sideboard ? ` · ${copyTotal(d.sideboard)} side` : ''}<br>${s.issues.length ? `${s.issues.length} construction checks to resolve` : '✓ Construction checks passed'} · ${s.missing.reduce((n, r) => n + r.missing, 0)} missing copies</p><div class="actions"><button class="button yellow" data-action="open-deck" data-id="${d.id}">Open deck ↗</button><button class="button ghost" data-action="duplicate" data-id="${d.id}">Duplicate</button><button class="button ghost danger" data-action="delete" data-id="${d.id}">Delete</button></div></article>`;
  }).join('')}</div>`;
}
function addRegionalList(row) {
  // A repeated selection reopens the saved copy without undoing local edits.
  let deck = state.decks.find(d => d.listId === row.listId);
  if (!deck) {
    if (state.decks.length >= 200) return notify('You have 200 saved decks. Remove a deck before adding another.');
    deck = {
      id: uuid(), listId: row.listId, name: `Chicago #${row.rank} · ${row.combo} · ${row.player}`,
      cards: { ...row.cards }, sideboard: { ...row.sideboard },
      collectionIds: [...state.planCollectionIds], assignments: {}
    };
    state.decks.push(deck);
    if (state.planDeckIds.length === 1 && state.decks.length === 2 && state.decks[0].name === 'Untitled deck' && !copyTotal(deckCopies(state.decks[0]))) state.planDeckIds = [];
  }
  state.activeDeck = deck.id;
  if (!state.planDeckIds.includes(deck.id)) state.planDeckIds.push(deck.id);
  persist(); updateCounts(); renderDeck();
  eventView.render();
  notify(`${deck.name} is active in the builder and included in Build plans.`);
}
function editSideboard() {
  const deck = active();
  modal('Edit sideboard', `<p>Enter up to seven cards, one quantity and name per line. Clear the list to plan for the main deck and Legends only.</p>
    <textarea id="side-list" aria-label="Sideboard card list" rows="8">${esc(exportList(deck.sideboard || {}, cards))}</textarea><p id="side-error" role="alert"></p>`,
    '<button class="button ghost" data-close>Cancel</button><button class="button yellow" id="side-save">Save sideboard</button>');
  $('#side-save').onclick = () => {
    const parsed = parseList($('#side-list').value, cards);
    const problem = parsed.matched.find(({ card }) => card.type === 'Legend' || (deck.cards[card.id] || 0) + parsed.quantities[card.id] > 3);
    const error = parsed.errors.length ? `Line ${parsed.errors[0].line} · ${parsed.errors[0].message}` :
      parsed.count > 7 ? 'The sideboard can hold up to seven cards.' :
      problem ? `Check ${problem.card.displayName}. Use non-Legends and at most three copies across both sections.` : '';
    if (error) { $('#side-error').textContent = error; return; }
    for (const id of new Set([...Object.keys(deck.sideboard || {}), ...Object.keys(parsed.quantities)])) {
      if (deck.sideboard?.[id] !== parsed.quantities[id]) delete deck.assignments[id];
    }
    deck.sideboard = parsed.quantities;
    $('#modal').close(); refreshWorkspace();
  };
}
function buildPlanData(candidate) {
  const decks = state.planDeckIds.map(id => state.decks.find(d => d.id === id)).filter(Boolean);
  const collections = state.planCollectionIds.map(id => state.collections.find(c => c.id === id)).filter(Boolean);
  // An unsaved event list has no ID. Saved deck IDs are always nonempty.
  if (candidate && !decks.some(d => d.id === candidate.id)) decks.push({ ...candidate, id: candidate.id ?? '' });
  return calculateBuildPlan(decks, collections, byId, {
    shareCards: state.planShareCards, includeSideboards: state.planSideboards
  });
}
function sharingOption(plan, id) {
  return `<div class="plan-sharing">
    <label><input type="checkbox" id="${id}" data-plan-sharing aria-describedby="${id}-hint" ${plan.shareCards ? 'checked' : ''}> Share cards across decks</label>
    <small id="${id}-hint">${plan.shareCards
      ? 'Move cards between decks. Count the most copies any one deck needs.'
      : 'Keep all decks assembled at once. Each deck needs its own copies.'}</small>
  </div>`;
}
function renderBuildPlans() {
  const plan = buildPlanData();
  const rows = plan.rows.map(r => {
    const demand = plan.decks.filter(d => r.perDeck[d.id]).map(d => `<span>${esc(d.name)} <b>&times;${r.perDeck[d.id]}</b></span>`).join('');
    const sources = plan.collections.map(c => {
      const q = r.stock[c.id] || 0, extra = Math.max(0, q - (r.card.type === 'Legend' ? 1 : 3));
      return `<span class="plan-stock-pill">${esc(c.name)} <b>${q}</b>${extra ? `<em>+${extra} extra</em>` : ''}</span>`;
    }).join('') || '<span class="inline-note">No collections selected</span>';
    return `<article class="plan-card-row ${r.missing ? 'has-shortage' : ''}"><div class="plan-card-name"><strong>${esc(r.card.displayName)}</strong><small>${esc(r.card.type)} / ${r.required} needed${r.separate > r.required ? ` <em class="plan-shared-count">${r.separate} if kept separate</em>` : ''}</small><small>${demand}</small></div><div class="plan-card-stock">${sources}</div><div class="plan-card-total"><span>${r.available} available</span>${r.missing ? `<b class="plan-missing">Need ${r.missing} more</b>` : `<b class="plan-covered">Covered</b>`}${r.extra ? `<small>${r.extra} copies beyond a single-deck limit</small>` : ''}</div></article>`;
  }).join('');
  const missingText = tcgplayerMassEntryList(plan.missing);
  $('#build-plans').innerHTML = `<div class="build-plan-grid"><aside class="build-plan-controls"><section class="plan-control-card"><div class="plan-section-heading"><div><span class="eyebrow">CURRENT BUILD</span><h2>Decks in this plan</h2></div><button id="plan-new-deck" class="button yellow small">+ New deck</button></div>
    ${sharingOption(plan, 'plan-share-cards')}
    ${state.decks.some(d => d.sideboard) ? `<label class="plan-sideboard-option"><input type="checkbox" id="plan-sideboards" ${plan.includeSideboards ? 'checked' : ''}> Include sideboards in totals and shopping list</label>` : ''}<div class="plan-choice-list">${state.decks.map(d => {
    const stats = deckStats(d, cards, deckPool(d)), checked = state.planDeckIds.includes(d.id);
    return `<div class="plan-choice"><label><input type="checkbox" data-plan-deck="${esc(d.id)}" ${checked ? 'checked' : ''}><span><strong>${esc(d.name)}</strong><small>${stats.count} cards · ${stats.legendCount}/3 Legends${d.sideboard ? ` · ${copyTotal(d.sideboard)} side` : ''}</small></span></label><button class="text-button" data-action="open-deck" data-id="${esc(d.id)}">Open</button></div>`;
  }).join('')}</div></section><section class="plan-control-card"><div class="plan-section-heading"><div><span class="eyebrow">SHARED CARD POOL</span><h2>Collections</h2></div></div><p class="plan-help">The plan uses all copies in the checked collections. Your inventory stays unchanged.</p><div class="plan-choice-list">${state.collections.map(c => `<label class="plan-collection-choice"><input type="checkbox" data-plan-collection="${esc(c.id)}" ${state.planCollectionIds.includes(c.id) ? 'checked' : ''}><span><strong>${esc(c.name)}</strong><small>${copyTotal(c.cards)} copies tracked</small></span></label>`).join('')}</div></section></aside><section class="build-plan-report"><div class="plan-summary-cards"><div><small>DECKS</small><strong>${plan.decks.length}</strong></div><div class="${plan.missingCopies ? 'shortage-summary' : ''}"><small>MISSING COPIES</small><strong>${plan.missingCopies}</strong></div><div><small>COPIES NEEDED</small><strong>${plan.requiredCopies}</strong>${plan.separateCopies > plan.requiredCopies ? `<small class="plan-shared-count">${plan.separateCopies} if kept separate</small>` : ''}</div><div><small>EXTRA OVER ONE-DECK LIMIT</small><strong>${plan.extraCopies}</strong></div></div><div class="plan-report-heading"><div><span class="eyebrow">COMBINED INVENTORY</span><h2>Cards these decks need</h2></div>${plan.missingCopies ? `<a class="button yellow" id="plan-copy-tcg" href="https://www.tcgplayer.com/massentry?productline=Cyberpunk%20TCG" target="_blank" rel="noopener noreferrer">Copy missing &amp; open TCGplayer</a>` : ''}</div>${plan.missingCopies ? `<p class="plan-help">The shopping list includes Legends and main decks${plan.includeSideboards && plan.decks.some(d => d.sideboard) ? ', plus sideboards' : ''}. ${plan.shareCards ? 'Overlapping cards use the highest count in one deck.' : 'Copies are added across all selected decks.'}</p><details class="plan-list-fallback"><summary>View or copy the TCGplayer list</summary><textarea id="plan-tcg-list" rows="8" readonly aria-label="Combined missing cards for TCGplayer">${esc(missingText)}</textarea></details>` : ''}<div class="plan-card-list">${rows || `<div class="plan-empty">${plan.decks.length ? 'No cards in the selected decks yet. Open a deck and add cards to start planning.' : 'Select one or more decks to see a combined build plan.'}</div>`}</div></section></div>`;
  $('#plan-new-deck').onclick = () => renameDeck(true);
  $('#plan-copy-tcg')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(missingText); notify('Combined missing-card list copied. Paste it into Cyberpunk TCG Mass Entry.'); }
    catch { const field = $('#plan-tcg-list'); field.closest('details').open = true; field.focus(); field.select(); notify('List selected. Press Ctrl+C, then paste it into Cyberpunk TCG Mass Entry.'); }
  });
}
function deleteDeck(id) {
  const d = state.decks.find(d => d.id === id); if (!d) return;
  modal('Delete this deck?', `<p>Delete <strong>${esc(d.name)}</strong>? Export a backup first if you want to keep it. Your collection quantities will remain available.</p>`, '<button class="button ghost" data-close>Keep deck</button><button class="button ghost danger" id="confirm-delete">Delete deck</button>');
  $('#confirm-delete').onclick = () => {
    state.decks = state.decks.filter(d => d.id !== id);
    state.planDeckIds = state.planDeckIds.filter(deckId => deckId !== id);
    if (!state.decks.length) {
      const replacement = { id: uuid(), name: 'Untitled deck', cards: {}, collectionIds: state.collections.map(c => c.id), assignments: {} };
      state.decks.push(replacement);
      if (tab === 'plans') state.planDeckIds.push(replacement.id);
    }
    if (state.activeDeck === id) state.activeDeck = state.decks[0].id;
    persist(); updateCounts(); renderDeck(); renderCatalog(); renderSavedDecks(); if (tab === 'plans') renderBuildPlans(); $('#modal').close(); notify('Deck deleted.');
  };
}
function showSources() {
  modal('Card database & credits', `<p>A personal, unofficial Cyberpunk TCG deck workshop. Collection quantities combine all printings of a card. Data and the standard English artwork are stored with this app.</p><div class="source-list">${catalog.sources.map(s => `<div><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.name)} ↗</a></div>`).join('')}<small>Official portal: card identities, rules, stats, tags, and printings.<br>Simulator: artwork mirror and catalog cross-check.<br>ChoomBattler: complete-pool cross-check, legality, and deck construction reference.</small></div><p><strong>${cards.length} unique cards · ${cards.reduce((n, c) => n + c.printings.length, 0)} printings</strong><br>Catalog retrieved ${esc(new Date(catalog.updatedAt).toLocaleDateString())}. This snapshot does not update automatically.</p><p>Deck checks: exactly 3 distinct full-name Legends; 40–50 other cards; up to 3 copies of a non-Legend; each card's RAM must fit the Legends' total for its color. Source cards marked not legal are flagged. These checks do not cover future tournament-specific restrictions.</p><p>Your collection and decks are saved in this browser on this device. Use <strong>Backup</strong> to move them to another device or protect them before clearing browser data.</p><p>All card artwork, names, and associated marks belong to their respective owners. This free personal fan tool is not affiliated with or endorsed by CD PROJEKT RED or WeirdCo.</p>`, '<button class="button yellow" data-close>Back to the lab</button>');
}
function bindActions() {
  $('#collection-editor').onchange = e => { state.activeCollection = e.target.value; filters.source = ''; refreshWorkspace(); };
  $('#new-collection').onclick = () => editCollection(true);
  $('#rename-collection').onclick = () => editCollection();
  $('#delete-collection').onclick = deleteCollection;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('mobile-deck-open') && !$('#modal').open) {
      e.preventDefault(); $('#mobile-deck').click();
    }
  });
  $('#mobile-deck').onclick = () => {
    const open = document.body.classList.toggle('mobile-deck-open');
    $('#mobile-deck').setAttribute('aria-expanded', open);
    $('#mobile-deck-label').textContent = open ? 'Back to cards' : 'View deck';
  };
  document.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { $('#modal').close(); return; }
    const button = e.target.closest('[data-action]'); if (!button) return;
    const { action, id } = button.dataset;
    if (action === 'deck-sources') openDeckSources();
    if (action === 'assign-source') openAssignments(id, button.dataset.sourceReturn === 'true', button.dataset.sourceFilter || '');
    if (action === 'source-up') {
      const selected = active().collectionIds, index = selected.indexOf(id);
      if (index > 0) { [selected[index - 1], selected[index]] = [selected[index], selected[index - 1]]; refreshWorkspace(); }
    }
    if (action === 'detail') detail(id);
    if (action === 'own-plus') updateOwnership(id, (editing().cards[id] || 0) + 1);
    if (action === 'own-minus') updateOwnership(id, (editing().cards[id] || 0) - 1);
    if (action === 'deck-plus') changeDeck(id, 1, button.dataset.side === 'true');
    if (action === 'deck-minus') changeDeck(id, -1, button.dataset.side === 'true');
    if (action === 'edit-sideboard') editSideboard();
    if (action === 'missing') showMissing();
    if (action === 'new') renameDeck(true);
    if (action === 'duplicate') duplicateDeck(id);
    if (action === 'delete') deleteDeck(id);
    if (action === 'open-deck') { state.activeDeck = id; persist(); renderDeck(); setTab('builder'); $('#deck-panel').scrollTop = 0; }
    if (action === 'find-legends') { resetFilters(); filters.type = 'Legend'; $('#filter-type').value = 'Legend'; renderCatalog(); if (innerWidth < 720) $('.catalog').scrollIntoView({ behavior: 'smooth' }); }
  });
  document.addEventListener('change', e => {
    if (e.target.matches('[data-plan-sharing]')) {
      const id = e.target.id;
      state.planShareCards = e.target.checked;
      persist();
      if (tab === 'regional') eventView.render();
      else renderBuildPlans();
      document.getElementById(id)?.focus({ preventScroll: true });
      return;
    }
    if (e.target.id === 'plan-sideboards') {
      state.planSideboards = e.target.checked;
      persist(); renderBuildPlans(); $('#plan-sideboards').focus({ preventScroll: true }); return;
    }
    if (e.target.matches('[data-plan-deck]')) {
      const id = e.target.dataset.planDeck;
      state.planDeckIds = e.target.checked ? [...new Set([...state.planDeckIds, id])] : state.planDeckIds.filter(value => value !== id);
      persist(); updateCounts(); renderBuildPlans(); return;
    }
    if (e.target.matches('[data-plan-collection]')) {
      const id = e.target.dataset.planCollection;
      state.planCollectionIds = e.target.checked ? [...new Set([...state.planCollectionIds, id])] : state.planCollectionIds.filter(value => value !== id);
      persist(); renderBuildPlans(); return;
    }
    if (e.target.matches('[data-deck-source]')) {
      const id = e.target.dataset.deckSource, d = active();
      d.collectionIds = e.target.checked ? [...d.collectionIds, id] : d.collectionIds.filter(value => value !== id);
      d.assignments = {};
      refreshWorkspace(); notify('Deck sources updated; copies reassigned automatically.'); return;
    }
    if (!e.target.matches('[data-owned]')) return;
    const n = Number(e.target.value), id = e.target.dataset.owned;
    if (!Number.isSafeInteger(n) || n < 0 || n > 9999) { e.target.value = editing().cards[id] || 0; return notify('Use a whole quantity from 0 to 9999.'); }
    updateOwnership(id, n);
  });
  document.addEventListener('keydown', e => { if (['builder', 'collection'].includes(tab) && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !$('#modal').open) { e.preventDefault(); $('#search').focus(); } });
  $$('.nav [data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#home').onclick = e => { e.preventDefault(); setTab('builder'); };
  $('#deck-select').onchange = e => { state.activeDeck = e.target.value; persist(); renderDeck(); renderCatalog(); };
  $('#new-deck').onclick = () => renameDeck(true);
  $('#rename-deck').onclick = () => renameDeck();
  $('#duplicate-deck').onclick = () => duplicateDeck();
  $('#import-collection').onclick = () => openImport('collection');
  $('#try-example').onclick = () => openImport('collection', example);
  $('#import-deck').onclick = () => openImport('deck');
  $('#export-deck').onclick = () => openExport('deck');
  $('#export-collection').onclick = () => openExport('collection');
  $('#dismiss-onboarding').onclick = () => { state.dismissed = true; persist(); updateCounts(); };
  $('#sources').onclick = showSources;
  $('#about').onclick = e => { e.preventDefault(); showSources(); };
  $('#backup').onclick = () => { download(`choom-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ schemaVersion: 2, exportedAt: new Date().toISOString(), ...state }, null, 2), 'application/json'); notify('Backup downloaded. Keep this file to restore on any device.'); };
  $('#restore').onclick = () => $('#restore-file').click();
  $('#restore-file').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      if (file.size > 5_000_000) throw Error('Choose a backup smaller than 5 MB.');
      const restored = validateBackup(JSON.parse(await file.text()), cards);
      modal('Restore this backup?', `<p>Replace the collection and saved decks on this device with <strong>${restored.collections.reduce((n, c) => n + copyTotal(c.cards), 0)} owned copies</strong> across <strong>${restored.collections.length} collections</strong> and <strong>${restored.decks.length} decks</strong> from ${esc(file.name)}. Download a backup of your current work first if you want to keep it.</p>`, '<button class="button ghost" data-close>Cancel</button><button class="button ghost" id="backup-before-restore">Backup current work</button><button class="button yellow" id="confirm-restore">Restore backup</button>');
      $('#backup-before-restore').onclick = () => $('#backup').click();
      $('#confirm-restore').onclick = () => { state = { ...restored, dismissed: false }; persist(); updateCounts(); renderCatalog(); renderDeck(); if (tab === 'decks') renderSavedDecks(); if (tab === 'plans') renderBuildPlans(); if (tab === 'regional') eventView.render(); $('#modal').close(); notify('Backup restored.'); };
    } catch (error) { modal('Could not restore backup', `<p>${esc(error.message)}</p><p>Your current collection and decks have been preserved.</p>`, '<button class="button yellow" data-close>Close</button>'); }
  };
  $('#modal').addEventListener('click', e => { if (e.target === $('#modal')) { const r = $('#modal').getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('#modal').close(); } });
}
async function init() {
  try {
    if (globalThis.CHOOM_CATALOG) catalog = globalThis.CHOOM_CATALOG;
    else {
      const response = await fetch('data/cards.json'); if (!response.ok) throw Error('Could not load the card database.');
      catalog = await response.json();
    }
    cards = catalog.cards; byId = new Map(cards.map(c => [c.id, c]));
    let existing;
    try { existing = localStorage.getItem(STORE); } catch { storageWarning = true; $('#save-state').textContent = 'STORAGE UNAVAILABLE — USE BACKUP'; }
    const id = uuid(); state = { schemaVersion: 2, collections: [{ id: 'collection-default', name: 'My collection', cards: {} }], activeCollection: 'collection-default', decks: [{ id, name: 'Untitled deck', cards: {}, collectionIds: ['collection-default'], assignments: {} }], activeDeck: id, planDeckIds: [id], planCollectionIds: ['collection-default'], planShareCards: true, dismissed: false };
    let loadError;
    if (existing) { try { const parsed = JSON.parse(existing); state = { ...validateBackup(parsed, cards), dismissed: Boolean(parsed.dismissed) }; if (parsed.schemaVersion === 1) { try { if (!localStorage.getItem(STORE + '-before-collections')) localStorage.setItem(STORE + '-before-collections', existing); } catch {} } } catch (e) { loadError = e; } }
    setupFilters(); setupCardPreview(); bindActions(); updateCounts(); renderCatalog(); renderDeck(); document.body.dataset.ready = 'true';
    window.addEventListener('hashchange', () => {
      if (location.hash.startsWith('#chicago') || tab === 'regional') setTab('regional', true);
    });
    if (location.hash.startsWith('#chicago')) setTab('regional', true);
    if (existing && !loadError) persist();
    $('#database-count').textContent = `${cards.length} cards · ${cards.reduce((n, c) => n + c.printings.length, 0)} printings`;
    $('#database-date').textContent = `Snapshot ${new Date(catalog.updatedAt).toLocaleDateString()}`;
    if (loadError) {
      modal('Saved data needs attention', '<p>The saved data in this browser could not be loaded. Download the original data before making changes so it can be recovered.</p>', '<button class="button yellow" id="recover-data">Download original data</button><button class="button ghost" data-close>Continue</button>');
      $('#recover-data').onclick = () => download('choom-original-data.json', existing, 'application/json');
    }
  } catch (error) { $('main').innerHTML = `<div class="fatal"><h1>Connection interrupted.</h1><p>${esc(error.message)} Start the local server or reload the hosted app to try again.</p><button class="button yellow" onclick="location.reload()">Reload</button></div>`; }
}
init();
