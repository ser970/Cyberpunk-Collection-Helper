import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
async function json(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw Error(`${url}: HTTP ${r.status}`);
  return r.json();
}
const official = [];
let total = Infinity;
for (let offset = 0; offset < total;) {
  const page = await json(`https://api.netdeck.gg/api/cards/cyberpunk?limit=100&offset=${offset}`);
  if (!Array.isArray(page.items) || !Number.isInteger(page.total) || !page.items.length) throw Error('Official catalog pagination was incomplete.');
  if (total !== Infinity && total !== page.total) throw Error('Official catalog changed during refresh. Retry.');
  total = page.total; official.push(...page.items); offset += page.items.length;
}
if (official.length !== total || new Set(official.map(c => c.slug)).size !== total) throw Error('Official catalog is incomplete or has duplicate IDs.');
const choom = (await json('https://api.choombattler.com/trpc/cards.list')).result?.data?.json;
if (!Array.isArray(choom)) throw Error('ChoomBattler catalog was unavailable.');
const choomNames = new Set(choom.map(c => c.name));
if (choom.length !== official.length || official.some(c => !choomNames.has(c.display_name))) throw Error('The official and ChoomBattler card pools differ. Review before refreshing.');
const sim = await json('https://cyberpunk-tcg-sim.online/api/cards/catalog').catch(() => ({ cards: [] }));
const safe = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(id);
const cards = official.map(c => {
  if (!safe(c.slug) || !c.display_name || !['Legend', 'Unit', 'Gear', 'Program'].includes(c.card_type)) throw Error('Unexpected official card identity.');
  const mirrored = sim.cards.find(s => s.display_name === c.display_name);
  const row = choom.find(s => s.name === c.display_name);
  return {
    id: c.slug, name: c.name, subname: c.subname || '', displayName: c.display_name, color: c.color, type: c.card_type,
    cost: c.cost, power: c.power, ram: c.ram, sellable: c.is_eddiable, rarity: c.rarity, number: c.print_number,
    rules: (c.official_rules_text_en || c.rules_text || '').replaceAll('\\n', '\n'), tags: c.classifications || [], keywords: c.keywords || [],
    artist: c.artist, flavor: c.flavor_text || '', legality: row.data?.legality || 'unknown', set: c.set?.name || '',
    sets: [...new Set((c.printings || []).map(p => p.set?.name).filter(Boolean))],
    printings: (c.printings || []).map(p => ({ number: p.collector_number, set: p.set?.name, rarity: p.rarity, artist: p.artist, language: p.language })),
    image: `images/${c.slug}.webp`, source: `https://cyberpunktcg.com/cards/${c.slug}`,
    _download: mirrored?.assets?.image_url ? `https://cyberpunk-tcg-sim.online${mirrored.assets.image_url}` : c.image_url,
    _fallback: c.image_url,
  };
}).sort((a, b) => a.displayName.localeCompare(b.displayName));
const stage = path.join(root, `refresh-${Date.now()}.tmp`);
await mkdir(path.join(stage, 'images'), { recursive: true });
let work = [...cards], failures = [];
await Promise.all(Array.from({ length: 5 }, async () => {
  while (work.length) {
    const c = work.shift();
    try {
      let r = await fetch(c._download, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok && c._fallback !== c._download) r = await fetch(c._fallback, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw Error(`HTTP ${r.status}`);
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (bytes.length < 1000 || Buffer.from(bytes.slice(0, 4)).toString() !== 'RIFF') throw Error('Invalid WebP image.');
      await writeFile(path.join(stage, c.image), bytes);
    } catch (e) { failures.push(`${c.displayName}: ${e.message}`); }
  }
}));
if (failures.length) throw Error(`Refresh aborted. Existing catalog preserved.\n${failures.join('\n')}`);
const previous = JSON.parse(await readFile(path.join(dist, 'data/cards.json'), 'utf8'));
const next = { schemaVersion: 1, updatedAt: new Date().toISOString(), cardCount: cards.length, sources: previous.sources, cards: cards.map(({ _download, _fallback, ...c }) => c) };
// Stage every image before replacing the catalog, so failed downloads cannot produce missing cards.
await mkdir(path.join(dist, 'images'), { recursive: true });
for (const c of cards) await writeFile(path.join(dist, c.image), await readFile(path.join(stage, c.image)));
await writeFile(path.join(dist, 'data/cards.json.next'), JSON.stringify(next));
await rename(path.join(dist, 'data/cards.json.next'), path.join(dist, 'data/cards.json'));
const resolvedStage = path.resolve(stage);
if (path.dirname(resolvedStage) !== path.resolve(root) || !path.basename(resolvedStage).startsWith('refresh-')) throw Error('Unexpected staging directory.');
await rm(resolvedStage, { recursive: true });
console.log(`Refreshed ${cards.length} cards and images, ${cards.reduce((n, c) => n + c.printings.length, 0)} printings.`);
