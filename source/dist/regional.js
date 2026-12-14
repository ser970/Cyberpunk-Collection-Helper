// The same renderer is used for the server and the single-file build.
export function createRegionalView(event, { getState, card, esc, color, download, getPlan, sharingOption, switchTab, addList }) {
  const host = document.getElementById('regional');
  const names = { R: 'Red', G: 'Green', B: 'Blue', Y: 'Yellow' };
  const total = map => Object.values(map).reduce((n, q) => n + q, 0);
  const original = row => 'https://melee.gg/Decklist/View/' + row.listId;
  const percent = rate => (100 * rate).toFixed(2) + '%';
  const count = n => n.toLocaleString('en-US');
  const rows = event.rows.map(r => ({
    ...r, share: r.decks / event.entrants, rate: r.wins / (r.wins + r.losses)
  }));
  const classified = rows.reduce((n, r) => n + r.decks, 0);
  const fromEvent = d => rows.some(row => row.listId === d.listId);
  const saved = row => getState().decks.find(d => d.listId === row.listId);
  const planned = row => getState().planDeckIds.includes(saved(row)?.id);
  const legendIds = row => Object.keys(row.cards).filter(id => card(id).type === 'Legend');
  const crew = row => legendIds(row).map(id => card(id).name).join(' / ');
  const colors = code => `<span class="eor-code" aria-label="${[...code].map(k => names[k]).join(', ')}" title="${[...code].map(k => names[k]).join(' + ')}">${[...code].map(k => `<b style="--ink:${color(names[k])}">${k}</b>`).join('')}</span>`;
  const ext = (href, text) => `<a class="eor-source" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)} ↗</a>`;
  let sort = 'decks', direction = -1, filter = '', lastViewed = '', scrollTop = 0;
  function visibleRows() {
    return rows.filter(r => !filter || r.combo.includes(filter)).sort((a, b) => {
      const n = sort === 'combo' ? a.combo.localeCompare(b.combo) : a[sort] - b[sort];
      return direction * n || a.rank - b.rank;
    });
  }
  function exportSheet() {
    const data = [['Color combo', 'Decks', '% of field', 'Match win rate', 'Best performer', 'Place', 'Player W-L-D', 'Melee decklist', 'Combo wins', 'Combo losses', 'Combo draws', 'Total field', 'Three Legends']];
    for (const r of visibleRows()) data.push([r.combo, r.decks, percent(r.share), percent(r.rate), r.player, r.rank, r.record, original(r), r.wins, r.losses, r.draws, event.entrants, crew(r)]);
    const csv = data.map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    download('Chicago-Regional-2026' + (filter ? '-' + names[filter] : '') + '.csv', '\ufeff' + csv, 'text/csv;charset=utf-8');
  }
  function planButton(plan = getPlan()) {
    const eventCount = plan.decks.filter(fromEvent).length;
    return `<button class="button ${eventCount ? 'yellow' : 'ghost'}" data-eor-plan>Build plans${eventCount ? ' · ' + plan.missingCopies + ' missing' : ''} →</button>`;
  }
  function imageTag(id, alt = '') {
    return `<img data-eor-image="${esc(id)}" alt="${esc(alt)}" loading="lazy" decoding="async" width="536" height="750">`;
  }
  function loadArt(scope) {
    for (const img of scope.querySelectorAll('img[data-eor-image]')) img.src = card(img.dataset.eorImage).image;
  }
  function rowHtml(r) {
    const badge = planned(r) ? '<span class="eor-added">✓ In plan</span>' : '';
    return `<tr>
      <td>${colors(r.combo)}</td>
      <td class="eor-num">${count(r.decks)}</td>
      <td class="eor-num"><div class="eor-share"><span class="eor-bar" aria-hidden="true"><i style="width:${r.share * 100}%"></i></span>${percent(r.share)}</div></td>
      <td class="eor-num"><strong class="${r.rate >= .5 ? 'eor-up' : ''}">${percent(r.rate)}</strong><small>${count(r.wins)}–${count(r.losses)}–${count(r.draws)}</small></td>
      <td><a class="eor-performer" href="#chicago/${r.combo}" aria-label="View ${r.combo} deck by ${esc(r.player)}, place ${r.rank}">
        <span class="eor-portraits" aria-hidden="true">${legendIds(r).map(id => imageTag(id)).join('')}</span>
        <span class="eor-pilot"><b><span class="eor-rank">#${r.rank}</span> ${esc(r.player)} ${badge}</b><small>${esc(crew(r))}</small></span><span class="eor-arrow">→</span>
      </a></td>
    </tr>`;
  }
  function renderTable() {
    const shown = visibleRows();
    const cols = [['combo', 'Colors'], ['decks', 'Decks'], ['share', '% of field'], ['rate', 'Win rate'], ['rank', 'Best performer']];
    host.querySelector('.eor-results').innerHTML = `
      <table aria-label="Chicago Regional by Legend colors"><thead><tr>${cols.map(([key, title]) => `<th scope="col" aria-sort="${sort === key ? direction === 1 ? 'ascending' : 'descending' : 'none'}"><button data-eor-sort="${key}">${title}<span>${sort === key ? direction === 1 ? ' ↑' : ' ↓' : ' ↕'}</span></button></th>`).join('')}</tr></thead>
      <tbody>${shown.map(rowHtml).join('')}</tbody></table>`;
    host.querySelector('.eor-count').textContent = shown.length + ' of ' + rows.length + ' combinations';
    loadArt(host.querySelector('.eor-results'));
  }
  function renderSummary() {
    const winner = rows.find(r => r.rank === 1);
    host.innerHTML = `<header class="eor-head">
      <div><p class="eyebrow">EDGERUNNER OPEN REGIONAL &nbsp; / &nbsp; DEC 12–13, 2026</p>
      <h1>Chicago <span>Regional</span></h1>
      <p>${count(event.entrants)} players · ${count(classified)} decks with known colors · ${rows.length} combinations</p></div>
      <div class="eor-actions"><button class="button ghost" data-eor-export>Download CSV ↓</button>${planButton()}</div>
    </header>
    <div class="eor-feature">
      <div><div class="eyebrow">CHAMPION &nbsp; / &nbsp; ${winner.record}</div>
        <a href="#chicago/${winner.combo}">${esc(winner.player)} <span>↗</span></a>
        <p>${esc(crew(winner))}</p>
      </div><div class="eor-band" aria-hidden="true">${legendIds(winner).map(id => imageTag(id)).join('')}</div>
    </div>
    <div class="eor-toolbar">
      <div class="eor-filters" role="group" aria-label="Filter by Legend color">${['', 'R', 'G', 'B', 'Y'].map(k => `<button data-eor-filter="${k}" aria-pressed="${filter === k}">${k ? `<i style="background:${color(names[k])}"></i>${names[k]}` : 'All colors'}</button>`).join('')}</div>
      <span class="eor-count"></span>
    </div>
    <div class="eor-results"></div>
    <div class="eor-notes">
      <p><b>Field share</b> uses all ${count(event.entrants)} final standings. Five entries had no list and two had empty lists. The GGG entry listed its three Legends in the main deck.</p>
      <p><b>Win rate</b> is total match wins divided by wins plus losses across the combo, including playoffs. Records show wins–losses–draws. Small groups can have extreme rates.</p>
      <p><b>Best performer</b> opens the highest finisher for each combination. The repeated color comes first, so GRR appears as RRG.</p>
      <p>${ext(event.url, 'Melee standings')} · ${ext('https://fixerstats.com/tournaments/465376/', 'Fixer Stats')} · ${ext('https://nightcitytracker.com/en/eor/chicago-2026', 'Night City Tracker')} · Results saved Dec 14, 2026</p>
    </div>`;
    loadArt(host.querySelector('.eor-feature'));
    renderTable();
    if (lastViewed) {
      host.querySelector(`.eor-performer[href="#chicago/${lastViewed}"]`)?.focus({ preventScroll: true });
      window.scrollTo(0, scrollTop);
      lastViewed = '';
    }
  }
  function renderList(row) {
    const plan = getPlan(), existing = saved(row), inPlan = planned(row);
    // Preview the same plan we would get after adding this list, including any saved edits.
    const short = inPlan ? 0 : getPlan(existing || row).missingCopies - plan.missingCopies;
    const groups = { Legends: [], Units: [], Programs: [], Gear: [], Sideboard: [] };
    const labels = { Legend: 'Legends', Unit: 'Units', Program: 'Programs', Gear: 'Gear' };
    for (const [zone, map] of [['main', row.cards], ['side', row.sideboard]]) {
      for (const [id, q] of Object.entries(map)) {
        const c = card(id);
        groups[zone === 'side' ? 'Sideboard' : labels[c.type]].push({ c, q });
      }
    }
    const sections = Object.entries(groups).filter(([, items]) => items.length).map(([name, items]) => {
      items.sort((a, b) => a.c.cost - b.c.cost || a.c.displayName.localeCompare(b.c.displayName));
      return `<section class="eor-zone"><h2>${name} <span>${items.reduce((n, item) => n + item.q, 0)}</span></h2><div class="eor-grid">
        ${items.map(({ c, q }) => `<button class="eor-tile" data-preview-card="${c.id}" data-eor-zoom="${c.id}" aria-label="Enlarge ${esc(c.displayName)}, ${q} copies">
          ${imageTag(c.id, c.displayName)}<b>×${q}</b><span>${esc(c.displayName)}</span></button>`).join('')}
      </div></section>`;
    }).join('');
    host.innerHTML = `<div class="eor-back"><a href="#chicago">← All results</a>${ext(original(row), 'Original on Melee')}</div>
      <header class="eor-head"><div><p class="eyebrow">CHICAGO &nbsp; / &nbsp; #${row.rank} &nbsp; / &nbsp; ${row.record} W–L–D</p>
        <h1>${esc(row.player)} ${colors(row.combo)}</h1>
        <p>3 Legends · ${total(row.cards) - 3} main deck · ${total(row.sideboard)} sideboard</p></div>
        <div class="eor-actions">${inPlan ? '' : `<button class="button yellow" data-eor-add="${row.combo}">${existing ? 'Add saved deck to plan' : '+ Add to builder &amp; plan'}</button>`}
          ${existing ? `<button class="button ghost" data-action="open-deck" data-id="${esc(existing.id)}">Open saved deck</button>` : ''}${planButton(plan)}</div>
      </header>
      <div class="eor-status">
        <div role="status">${inPlan
          ? '<b>✓ In Build plans</b> Your saved copy is selected. Changes in the builder stay on that copy.'
          : `<b>${short} additional ${short === 1 ? 'copy' : 'copies'} needed</b> with ${plan.collections.length} selected ${plan.collections.length === 1 ? 'collection' : 'collections'}. ${existing ? 'The plan uses your saved edits. ' : ''}${plan.includeSideboards ? 'Includes the sideboard.' : 'Sideboards are off in Build plans.'}`}
        </div>
        ${sharingOption(plan, 'regional-share-cards')}
      </div>
      <div class="eor-zones">${sections}</div>
      <a href="#chicago" class="eor-return">← All results</a>`;
    loadArt(host);
  }
  function render() {
    const combo = location.hash.split('/')[1];
    const row = rows.find(r => r.combo === combo && location.hash.startsWith('#chicago/'));
    if (row) {
      const opening = !host.querySelector('.eor-zones');
      renderList(row);
      if (opening) window.scrollTo(0, 0);
    } else renderSummary();
  }
  host.addEventListener('click', e => {
    const link = e.target.closest('a[href^="#chicago/"]');
    if (link) { lastViewed = link.hash.split('/')[1]; scrollTop = window.scrollY; }
    const button = e.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.eorSort) {
      direction = sort === data.eorSort ? -direction : ['combo', 'rank'].includes(data.eorSort) ? 1 : -1;
      sort = data.eorSort;
      renderTable();
      host.querySelector(`[data-eor-sort="${sort}"]`).focus({ preventScroll: true });
    } else if (data.eorFilter != null) {
      filter = data.eorFilter;
      host.querySelectorAll('[data-eor-filter]').forEach(b => b.setAttribute('aria-pressed', b.dataset.eorFilter === filter));
      renderTable();
    } else if (data.eorExport != null) exportSheet();
    else if (data.eorAdd) addList(rows.find(r => r.combo === data.eorAdd));
    else if (data.eorPlan != null) { switchTab('plans'); window.scrollTo(0, 0); }
    else if (data.eorZoom) {
      const c = card(data.eorZoom), dialog = document.createElement('dialog');
      dialog.className = 'eor-zoom';
      dialog.setAttribute('aria-label', c.displayName);
      dialog.innerHTML = `<button aria-label="Close enlarged card">${imageTag(c.id, c.displayName)}<span>×</span></button>`;
      document.body.append(dialog);
      loadArt(dialog);
      dialog.onclick = () => dialog.close();
      dialog.onclose = () => dialog.remove();
      dialog.showModal();
    }
  });
  return { render, clear() { host.replaceChildren(); lastViewed = ''; } };
}

