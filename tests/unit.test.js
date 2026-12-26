const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');

test('index y sw cargan los mismos scripts y existen', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const scripts = [...index.matchAll(/src="\.\/(js\/[^"?]+)\?v=(\d+)"/g)].map(m => [m[1], m[2]]);
  assert.ok(scripts.length >= 20);
  for (const [file, v] of scripts) {
    assert.ok(fs.existsSync(path.join(root, file)), file);
    assert.ok(sw.includes(`./${file}?v=${v}`), `sw ${file}`);
  }
  const versions = new Set(scripts.map(s => s[1]));
  assert.equal(versions.size, 1);
});

test('no quedan scripts js sin cargar', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const f of fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js'))) {
    assert.ok(index.includes(`./js/${f}?v=`), `${f} no se carga`);
  }
});

test('asistente: meta Vacaciones 3000 no es calendario', () => {
  const a = require('../js/asistente-v117.js');
  const prompt = a.buildGeminiPrompt('Agregar como meta de ahorro Vacaciones con un valor de 3000', {}, '2026-12-26', null);
  assert.match(prompt, /goal_create/);
  const parsed = a.parseGeminiResponse({ candidates: [{ content: { parts: [{ text: '{"actions":[{"type":"goal_create","name":"Vacaciones","amount":3000}]}' }] } }] });
  assert.ok(JSON.stringify(parsed).includes('Vacaciones'));
});

test('supermercados: variación porcentual', () => {
  global.round2 = n => Math.round(n * 100) / 100; // definido en core.js en navegador
  const s = require('../js/supermercados.js');
  assert.equal(Math.round(s.supermarketPctChange(1, 1.1)), 10);
});

test('mejoras: calculadora y capacidad de cuota', () => {
  const m = require('../js/mejoras-v123.js');
  assert.equal(m.evalExpr('2+3*4'), 14);
  const c = require('../js/mejoras-v126.js');
  assert.ok(c.debtCapacity);
});

test('versión uniforme index/sw/diagnóstico y css precacheado', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const versions = new Set([...index.matchAll(/\?v=(\d+)/g)].map(m => m[1]));
  assert.equal(versions.size, 1);
  const [v] = versions;
  assert.ok(sw.includes(`-v${v}'`), 'SW_ASSET_VERSION coincide con ?v=');
  assert.ok(index.includes(`>v${v} (`), 'diagnóstico index coincide');
  for (const css of [...index.matchAll(/href="\.\/(css\/[^"?]+)\?v=\d+"/g)].map(m => m[1])) {
    assert.ok(fs.existsSync(path.join(root, css)), css);
    assert.ok(sw.includes(`./${css}?v=${v}`), `sw ${css}`);
  }
});

test('manifest válido e iconos existentes', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.ok(manifest.name && manifest.start_url);
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(root, icon.src.replace('./', ''))), icon.src);
  }
});

test('ningún script cargado está vacío', () => {
  for (const f of fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js'))) {
    assert.ok(fs.statSync(path.join(root, 'js', f)).size > 0, f);
  }
});

test('v248 rendimiento: scroll sin parallax táctil ni repintado en pleno desplazamiento', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(app, /pointer: coarse/);
  assert.match(app, /is-scrolling/);
  assert.match(css, /html\.is-scrolling \.topbar/);
  assert.match(css, /content-visibility: auto/);
  assert.match(css, /overflow-anchor: none/);
});

test('v249 ingreso directo: sin skeleton ni doble entrada, repintados coalescidos', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(index, /data-entry-state|entryState = 'checking'/);
  assert.doesNotMatch(app, /shouldShowInitialSkeleton|buildTabSkeletonHtml/);
  assert.match(app, /entryRenderDirty = true/);
  assert.match(app, /entryFinal: true/);
  assert.match(storage, /lastEnteredSessionKey === sessionKey/);
  assert.match(storage, /attachedAuthUid === user\.uid/);
  assert.match(resumen, /homeCountUpPlayed = true/);
  assert.doesNotMatch(resumen, /wrap\.classList\.add\('home-entry-animate'\)/);
  assert.match(css, /html\[data-entry-state="checking"\] #entry-gate-actions/);
  assert.match(css, /body\.entry-direct \.tab-enter/);
});

test('v250 auditoría: nulos, SW offline y polling oculto', () => {
  const core=fs.readFileSync(path.join(root,'js/core.js'),'utf8');
  const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
  const ui=fs.readFileSync(path.join(root,'js/ui-helpers.js'),'utf8');
  assert.match(core,/c0 && typeof c0==='object'/);
  assert.match(sw,/Response\.error\(\)/);
  assert.match(ui,/document\.hidden/);
  assert.doesNotMatch(ui,/FontScaleDiag/);
});
