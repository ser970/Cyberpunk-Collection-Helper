import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Script } from 'node:vm';

test('the actual offline HTML contains runnable, uncorrupted application code', () => {
  execFileSync(process.execPath, ['scripts/package-standalone.mjs'], {
    cwd: new URL('../', import.meta.url), stdio: 'pipe'
  });
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const html = read('release/Choom-Deck-Lab.html');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)];
  assert.equal(scripts.length, 1);
  const bundled = scripts[0][1];
  assert.doesNotThrow(() => new Script(bundled));
  const app = read('dist/app.js').replace(/^import[^\n]+\n/gm, '');
  assert.ok(bundled.includes(app), 'Bundler must preserve every application character, including $$ and $&');
  const css = read('dist/style.css').replace(/^@import[^;]+;\s*/, '');
  assert.ok(html.includes(css), 'Bundler must preserve stylesheet characters');
  assert.equal((bundled.match(/data:image\/webp;base64,/g) || []).length, 152);
  assert.ok(!html.includes('src="app.js"'));
  assert.ok(!html.includes('href="style.css"'));
});
