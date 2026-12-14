import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
const root = fileURLToPath(new URL('../', import.meta.url));
const data = JSON.parse(await readFile(root + 'dist/data/cards.json', 'utf8'));
for (const c of data.cards) c.image = 'data:image/webp;base64,' + (await readFile(root + 'dist/' + c.image)).toString('base64');
const css = (await readFile(root + 'dist/style.css', 'utf8')).replace(/^@import[^;]+;\s*/, '');
const core = (await readFile(root + 'dist/core.js', 'utf8')).replace(/^export /gm, '');
const collections = (await readFile(root + 'dist/collections.js', 'utf8')).replace(/^export /gm, '');
const chicago = (await readFile(root + 'dist/chicago.js', 'utf8')).replace(/^export /gm, '');
const regional = (await readFile(root + 'dist/regional.js', 'utf8')).replace(/^export /gm, '');
const app = (await readFile(root + 'dist/app.js', 'utf8')).replace(/^import[^\n]+\n/gm, '');
const json = JSON.stringify(data).replace(/</g, '\\u003c');
const script = `globalThis.CHOOM_CATALOG=${json};\n${core}\n${collections}\n${chicago}\n${regional}\n${app}`;
// Check the exact bundled code, not just the unbundled source.
new Script(script, { filename: 'Choom-Deck-Lab.html' });
let html = await readFile(root + 'dist/index.html', 'utf8');
html = html.replace('<link rel="stylesheet" href="style.css">', () => `<style>${css}</style>`);
html = html.replace('href="favicon.svg"', 'href="data:image/svg+xml;base64,' + (await readFile(root + 'dist/favicon.svg')).toString('base64') + '"');
// String replacements interpret $$, $&, $` and $'. A callback preserves code.
html = html.replace('<script type="module" src="app.js"></script>', () => `<script type="module">${script.replace(/<\/script/gi, '<\\/script')}</script>`);
// Opening this file directly is supported; all card images and data are embedded.
await mkdir(root + 'release', { recursive: true });
await writeFile(root + 'release/Choom-Deck-Lab.html', html);
console.log(`Created standalone Choom-Deck-Lab.html (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MiB), ${data.cards.length} embedded card images.`);
