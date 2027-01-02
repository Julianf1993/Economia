const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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
  for (const f of fs.readdirSync(path.join(root, 'js')).filter(f => {
    if (!f.endsWith('.js')) return false;
    const source = fs.readFileSync(path.join(root, 'js', f), 'utf8').trim();
    // Archivos retirados explícitamente: conservados como marcadores vacíos
    // para no romper referencias históricas, pero no deben cargarse.
    return source.length > 0
      && !source.includes('v166: carruseles eliminados a pedido')
      && !source.includes('v187: simulador de préstamos eliminado');
  })) {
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

test('v251 plantillas/v123 en copia, ciudad clima, CSV y garantías', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const cal = fs.readFileSync(path.join(root, 'js/calendario.js'), 'utf8');
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(backup, /payload\.budgetTemplates/);
  assert.match(backup, /payload\.v123State/);
  assert.match(backup, /v\.rawTemplates/);
  assert.match(storage, /'templates'/);
  assert.match(storage, /'backupReminder'/);
  const clima = require('../js/calendario-clima-v159.js');
  assert.equal(clima.sanitizeWeatherCity({ name: 'X', latitude: 999, longitude: 0 }), null);
  const ba = clima.parseGeocodingResults({ results: [{ name: 'Buenos Aires', admin1: 'CABA', country: 'Argentina', latitude: -34.6, longitude: -58.38, timezone: 'America/Argentina/Buenos_Aires' }] });
  assert.equal(ba.length, 1);
  assert.match(clima.buildWeatherApiUrl(ba[0]), /latitude=-34\.6/);
  assert.match(storage, /weatherCity/);
  global.csvAmount = v => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2).replace('.', ',');
  global.csvCell = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  global.buildCsvText = rows => '\uFEFF' + rows.map(r => r.map(global.csvCell).join(';')).join('\r\n') + '\r\n';
  global.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  global.uid = p => `${p}_test`;
  delete require.cache[require.resolve('../js/supermercados.js')];
  const sup = require('../js/supermercados.js');
  const csv = sup.buildSupermarketsCsvText([{ date: '2026-12-20', store: 'Consum; Centro', total: 3.5, items: [{ name: '=Leche', qty: 2, unitPrice: 1.75, total: 3.5 }] }]);
  assert.match(csv, /Fecha;Supermercado;Producto/);
  assert.match(csv, /"Consum; Centro"/);
  assert.match(csv, /'=Leche/);
  assert.match(csv, /1,75/);
  const pres = fs.readFileSync(path.join(root, 'js/presupuesto.js'), 'utf8');
  assert.match(pres, /buildBudgetCsvText/);
  assert.match(pres, /btn-budget-csv/);
  assert.match(core, /normalizeCalendarWarranties/);
  assert.match(cal, /Garantías y renovaciones/);
  assert.match(storage, /warranties: payload\.warranties/);
  assert.match(rules, /isValidCalendarWarranties/);
});

test('v252: Gemini central, demo, novedades, táctil 44px y conflicto hogar', () => {
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  assert.match(core, /GEMINI_FALLBACK_MODELS/);
  assert.match(core, /function geminiEndpoint/);
  assert.match(core, /function geminiModels/);
  for (const f of ['js/asistente-v117.js', 'js/nominas.js', 'js/supermercados.js', 'js/gestos-busqueda-v156.js']) {
    assert.ok(fs.readFileSync(path.join(root, f), 'utf8').includes('geminiFetch'), f);
  }
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('gate-btn-demo'), 'botón demo');
  assert.ok(index.includes('menu-whats-new'), 'menú novedades');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /seedGuestDemoData/);
  assert.match(app, /GUEST_SUPERMARKETS/);
  assert.match(app, /showWhatsNewV25\d/);
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(sync, /noteHouseholdRemoteEdit/);
  assert.match(sync, /edición más nueva en la nube/);
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /\.dropdown-item, \.tab-btn \{ min-height: 44px; \}/);
  assert.match(css, /\.budget-check-btn \{ min-width: 44px; min-height: 44px; \}/);
  assert.match(css, /\.whats-new-card/);
});

test('v253: log errores, deshacer global, instantánea, caché divisas y movimiento reducido', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /economia-error-log-v253/);
  assert.match(index, /unhandledrejection/);
  assert.match(index, /btn-copy-error-log/);
  assert.match(index, /slice\(-MAX\)/);
  const ui = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  assert.match(ui, /function showUndoToast/);
  assert.match(ui, /duration: 5000/);
  assert.match(ui, /toast-action/);
  for (const f of ['js/presupuesto.js', 'js/supermercados.js', 'js/calendario.js']) {
    assert.ok(fs.readFileSync(path.join(root, f), 'utf8').includes('showUndoToast'), f);
  }
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /economia-safety-snapshot-v253/);
  assert.match(backup, /function saveSafetySnapshot/);
  assert.match(backup, /function restoreSafetySnapshot/);
  assert.match(backup, /antes de importar una copia/);
  assert.match(backup, /sheet-restore-safety/);
  assert.match(backup, /sheet-copy-error-log/);
  const pres = fs.readFileSync(path.join(root, 'js/presupuesto.js'), 'utf8');
  assert.match(pres, /antes de eliminar el mes/);
  const deudas = fs.readFileSync(path.join(root, 'js/deudas.js'), 'utf8');
  assert.match(deudas, /antes de depurar deudas saldadas/);
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  assert.match(resumen, /FX_CACHE_TTL_MS = 12 \* 3600000/);
  assert.match(resumen, /fetchedAt/);
  assert.match(resumen, /sin conexión, último tipo guardado/);
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /v253: log diagnóstico, toast Deshacer y movimiento reducido global/);
  assert.match(css, /animation-iteration-count: 1 !important/);
  assert.match(css, /\.toast\.has-action/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV253/);
});

test('v254: medidor localStorage en diagnóstico KB/MB y límite', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /__economiaStorageMeter/);
  assert.match(index, /LIMIT_BYTES = 5 \* 1024 \* 1024/);
  assert.match(index, /\(String\(key\)\.length \+ String\(value\)\.length\) \* 2/);
  assert.match(index, /formatBytes/);
  assert.match(index, /KB/);
  assert.match(index, /MB/);
  assert.match(index, /entry-storage-meter/);
  assert.match(index, /storage-meter-track/);
  assert.match(index, /percent >= 90/);
  assert.match(index, /percent >= 70/);
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /__economiaStorageMeter\?\.html/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /renderInto\?\.\(document\.getElementById\('entry-storage-meter'\)\)/);
  assert.match(app, /showWhatsNewV254/);
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /v254: medidor de uso de localStorage/);
  assert.match(css, /\.storage-meter-danger/);
});

test('v255: ahorro cuota Gemini sin cambiar orden asistente', () => {
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  assert.match(core, /economia-gemini-usage-v255/);
  assert.match(core, /function recordGeminiCall/);
  assert.match(core, /geminiInFlight/);
  assert.match(core, /maxOutputTokens/);
  assert.match(core, /1600 \/ Math\.max\(width, height\)/);
  assert.match(core, /image\/jpeg', 0\.75/);
  assert.match(core, /extractPdfTextLocal/);
  assert.match(core, /SHA-256/);
  assert.match(core, /readGeminiFileCache/);
  const assistant = fs.readFileSync(path.join(root, 'js/asistente-v117.js'), 'utf8');
  assert.match(assistant, /shouldUseGeminiFirst = hasGeminiKey => !!hasGeminiKey/);
  assert.match(assistant, /slice\(0, 30\)/);
  assert.match(assistant, /slice\(-4\)/);
  assert.match(assistant, /geminiGenerationConfig\(700\)/);
  assert.match(assistant, /err\?\.status === 429\) break/);
  const superJs = fs.readFileSync(path.join(root, 'js/supermercados.js'), 'utf8');
  assert.match(superJs, /filter\(p => !\(supermarketsState\.translations/);
  // v304: la caché de comparación externa se fue con esa función.
  assert.doesNotMatch(superJs, /48 \* 3600000/);
  assert.doesNotMatch(superJs, /Cuota de IA ocupada, reintento/);
  assert.match(superJs, /prepareGeminiFilePart\(file\)/);
  const nominas = fs.readFileSync(path.join(root, 'js/nominas.js'), 'utf8');
  assert.match(nominas, /readGeminiFileCache\('nomina'/);
  assert.match(nominas, /geminiGenerationConfig\(4096\)/);
  assert.match(nominas, /geminiGenerationConfig\(1200\)/);
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /geminiUsageLabel/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV255/);
});

test('v256: rendimiento 2 alturas, gutter, blur, listas y repintados', () => {
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /v256 · Rendimiento 2/);
  assert.match(css, /scrollbar-gutter: stable/);
  assert.match(css, /\.home-donut-wrap \{ aspect-ratio: 1 \/ 1; min-height: 184px; \}/);
  assert.match(css, /#tab-calendario \.cal-weather-detail \{ min-height: 54px; \}/);
  assert.match(css, /content-visibility: auto/);
  assert.match(css, /html\.is-scrolling \.card/);
  assert.match(css, /backdrop-filter: blur\(6px\)/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /coalescedRenderTimer/);
  assert.match(app, /renderActiveTab\(\{ coalesced: true \}\)/);
  assert.match(app, /ptrRafPending/);
  assert.match(app, /showWhatsNewV260/);
  assert.match(app, /showWhatsNewV259 = window\.showWhatsNewV263/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=259/);
});

test('v257: borrado cuenta seguro y README workflow correcto', () => {
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(sync, /deleteMyAccountAndData/);
  assert.match(sync, /typed !== 'BORRAR'/);
  assert.match(sync, /saveSafetySnapshot\('antes de borrar cuenta/);
  assert.doesNotMatch(sync.slice(sync.indexOf('deleteMyAccountAndData')), /\['households'/);
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /sheet-delete-account/);
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.match(readme, /\.github\/workflows\/tests\.yml/);
  assert.match(readme, /Node 22/);
  assert.doesNotMatch(readme, /workflows\/android\.yml|Android\/Gradle/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV257/);
});

test('v258: clave API editable y borrable sin repintado que la reponga', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /let geminiKeyDraft = null/);
  assert.match(backup, /geminiKeyDraft = prevGeminiKeyInput\.value/);
  assert.match(backup, /value="\$\{esc\(geminiKeyDraft \?\? customization\.geminiApiKey/);
  assert.match(backup, /id="btn-clear-gemini-key"/);
  assert.match(backup, /geminiKeyInput\.oninput/);
  assert.match(backup, /setSelectionRange/);
  assert.match(backup, /autocomplete="off" data-lpignore="true" data-1p-ignore="true" autocapitalize="none" autocorrect="off"/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV259/);
  assert.match(app, /showWhatsNewV258 = window\.showWhatsNewV263/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=259/);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /2026-12-27-web-audit-v264/);
});

test('v259: contador Gemini muestra límite diario estimado por modelo y uso', () => {
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const start = core.indexOf('const GEMINI_MODEL');
  const end = core.indexOf('async function geminiFetch');
  const store = new Map();
  const context = { localStorage: {
    getItem: key => store.get(key) || null,
    setItem: (key, value) => store.set(key, String(value))
  } };
  vm.createContext(context);
  vm.runInContext(core.slice(start, end), context);
  context.recordGeminiCall('asistente', 'gemini-3.5-flash-lite');
  context.recordGeminiCall('asistente', 'gemini-3.5-flash');
  const label = context.geminiUsageLabel();
  assert.match(label, /Peticiones a Gemini hoy: 2/);
  assert.match(label, /gemini-3\.5-flash-lite: 1\/~500 \(<1%, quedan ~499\)/);
  assert.match(label, /gemini-3\.5-flash: 1\/~20 \(5%, quedan ~19\)/);
  assert.match(label, /gemini-3\.1-flash-lite: 0\/~500/);
  assert.match(label, /Por uso: asistente: 2/);
  assert.match(label, /Límites gratuitos estimados por proyecto y modelo/);
  assert.match(label, /medianoche del Pacífico/);
  assert.match(core, /recordGeminiCall\(kind, model \|\| GEMINI_MODEL\)/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV259/);
  assert.match(app, /Límite Gemini/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=259/);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /2026-12-27-web-audit-v264/);
});

test('v260: cerrar el teclado no lo reabre un repintado ni un redibujo de modal', () => {
  const helpers = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  assert.match(helpers, /function shouldSuppressFocusRestore/);
  assert.match(helpers, /function markKeyboardDismissed/);
  assert.match(helpers, /visualViewport\.addEventListener\('resize'/);
  assert.match(helpers, /h - vvLowHeight >= 90/);
  assert.match(helpers, /!shouldSuppressFocusRestore\(active\)/);
  assert.match(helpers, /!shouldSuppressFocusRestore\(snap\.focus\.key\)/);
  assert.match(helpers, /removedBackdrop/);
  assert.match(helpers, /lastModalEditableFocus/);
  assert.doesNotMatch(helpers, /backdrop\.querySelector\('input:not\(\[type="hidden"\]\), textarea, select'\)/);
  assert.match(helpers, /!isKeyboardEditable\(modalReturnFocusEl\)/);
  const presupuesto = fs.readFileSync(path.join(root, 'js/presupuesto.js'), 'utf8');
  assert.match(presupuesto, /shouldSuppressFocusRestore\(active\)/);
  assert.match(presupuesto, /shouldSuppressFocusRestore\(field\)/);
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /shouldSuppressFocusRestore\(prevGeminiKeyInput\)/);
  assert.match(backup, /shouldSuppressFocusRestore\(geminiKeyInput\)/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV260/);
  assert.match(app, /showWhatsNewV259 = window\.showWhatsNewV263/);
  assert.match(app, /Teclado:/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=259/);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /2026-12-27-web-audit-v264/);
});

test('v261: reglas borrado cuenta, timeout SW y manifest', () => {
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(rules, /allow delete: if isOwner\(userId\) && isValidId\(docId\);/);
  assert.match(rules, /allow delete: if isHouseholdOwner\(householdId\) &&\s+docId == 'config' &&\s+!existsAfter/);
  assert.doesNotMatch(rules, /match \/households\/\{householdId\}\/meta\/\{docId\} \{[^}]*allow delete: if false;/s);
  assert.match(rules, /isOwner\(memberUid\) \|\|\s+\(existing\(\)\.role != 'owner' && isHouseholdOwner\(householdId\)\)/);
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(storage, /'loanSimulations'/);
  assert.doesNotMatch(storage, /\['users',uid,'loans'\]/);
  assert.match(storage, /householdInvites/);
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /async function fetchWithTimeout/);
  assert.match(sw, /clearTimeout\(timer\)/);
  assert.match(sw, /controller\.abort\(\)/);
  assert.doesNotMatch(sw, /Promise\.race/);
  assert.doesNotMatch(sw, /url\.pathname\.endsWith\('\/js\/asistente-v117\.js'\)/);
  assert.match(sw, /isCode && cached\s+\? fetchWithTimeout\(req\.url, \{ cache: 'no-store' \}, 4000\)/);
  assert.match(sw, /2026-12-27-web-audit-v264/);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.id, './');
  assert.equal(manifest.orientation, 'any');
  assert.deepEqual(manifest.shortcuts.slice(0, 4).map(s => s.name),
    ['Asistente IA', 'Presupuesto', 'Buscar con IA', 'Sueldo']); // v305: sin atajo Supermercados
  assert.ok(Array.isArray(manifest.screenshots ?? []));
  for (const shot of manifest.screenshots ?? []) {
    assert.ok(fs.existsSync(path.join(root, shot.src.replace('./', ''))), shot.src);
  }
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=261/);
});

test('v262: precache allSettled con reintento y botón Probar clave', async () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(sw, /Promise\.allSettled\(rest\.map\(url => cacheShellAsset\(cache, url\)\)\)/);
  assert.match(sw, /async function cacheShellAsset/);
  assert.match(sw, /for \(let attempt = 0; attempt < 2; attempt\+\+\)/);
  assert.match(sw, /isCriticalShellUrl\(rest\[i\]\)/);
  assert.match(sw, /2026-12-27-web-audit-v264/);
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const start = core.indexOf('const GEMINI_MODEL');
  const end = core.indexOf('/* v255: ahorro de cuota');
  const calls = [];
  const context = { fetch: async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, clone() { return this; },
      async json() { return { models: [{ name: 'models/gemini-3.5-flash-lite' }] }; } };
  } };
  vm.createContext(context);
  vm.runInContext(core.slice(start, end), context);
  const ok = await context.geminiTestApiKey('clave-de-prueba');
  assert.equal(ok.ok, true);
  assert.match(ok.message, /Clave válida/);
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models');
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'clave-de-prueba');
  assert.doesNotMatch(calls[0].url, /clave-de-prueba/);
  context.fetch = async () => ({ ok: false, status: 403, clone() { return this; } });
  const bad = await context.geminiTestApiKey('mala');
  assert.equal(bad.ok, false);
  assert.match(bad.message, /Clave no aceptada \(403\)/);
  const empty = await context.geminiTestApiKey('  ');
  assert.equal(empty.ok, false);
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /id="btn-test-gemini-key"/);
  assert.match(backup, /Probar clave/);
  assert.match(backup, /geminiTestApiKey\(val\)/);
  assert.match(backup, /id="gemini-key-test-status" aria-live="polite"/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /showWhatsNewV263/);
  assert.match(app, /showWhatsNewV261 = window\.showWhatsNewV263/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=261/);
});

test('v263: pagehide vacía debounce, theme-color dinámico, CSP e índices auditados', () => {
  const crypto = require('node:crypto');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const ui = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  const sueldo = fs.readFileSync(path.join(root, 'js/sueldo.js'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  assert.match(app, /window\.addEventListener\('pagehide'/);
  assert.match(sync, /v263: pagehide\/ocultar vacía también los debounce/);
  assert.match(sync, /accountDataTimerDueAt = Date\.now\(\) \+ 2500/);
  assert.match(sync, /householdSalaryTimerDueAt = Date\.now\(\) \+ 2500/);
  assert.match(sync, /parallelFlushes\.push\(Promise\.resolve\(flushAccountDataSync\(\)\)/);
  assert.match(sync, /parallelFlushes\.push\(Promise\.resolve\(flushHouseholdSalarySync\(\)\)/);
  assert.match(sync, /parallelFlushes\.push\(Promise\.resolve\(flushSupermarketsToCloud\(\)\)/);
  assert.match(sync, /parallelFlushes\.push\(Promise\.resolve\(publishHouseholdSummaryAndViews\(\)\)/);
  assert.match(sync, /queueCollectionOp\('payslips', id, 'upsert'/);
  assert.match(sync, /settleParallelFlushes/);
  assert.match(ui, /function blendHexColors/);
  assert.match(ui, /let statusBarColor = parseHexColor\(pageBg\)/);
  assert.match(ui, /metaTheme\.setAttribute\('content', statusBarColor\)/);
  assert.doesNotMatch(ui, /metaTheme\.setAttribute\('content', primary\)/);
  const csp = index.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const inline = index.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = crypto.createHash('sha256').update(inline).digest('base64');
  assert.ok(csp.includes(`'sha256-${hash}'`), 'hash CSP del script inline');
  const scriptSrc = csp.split(';').map(x => x.trim()).find(x => x.startsWith('script-src'));
  assert.doesNotMatch(scriptSrc, /unsafe-inline|unsafe-eval/);
  assert.match(scriptSrc, /https:\/\/www\.gstatic\.com/);
  assert.match(scriptSrc, /https:\/\/apis\.google\.com/);
  for (const origin of ['https://firestore.googleapis.com',
    'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com',
    'https://generativelanguage.googleapis.com', 'https://api.open-meteo.com',
    'https://geocoding-api.open-meteo.com', 'https://open.er-api.com',
    'https://api.vatcomply.com', 'https://servicios.ine.es',
    'https://ec.europa.eu', 'https://guiafiscal.es',
    'https://gen-lang-client-0615511421.firebaseapp.com']) {
    assert.ok(csp.includes(origin), origin);
  }
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-src https:\/\/gen-lang-client-0615511421\.firebaseapp\.com https:\/\/accounts\.google\.com/);
  assert.doesNotMatch(sueldo, /<script>window\.onload/);
  assert.match(sueldo, /win\.onload = \(\) =>/);
  const indexes = JSON.parse(fs.readFileSync(path.join(root, 'firestore.indexes.json'), 'utf8'));
  assert.deepEqual(indexes.indexes, []);
  assert.equal(indexes.fieldOverrides.length, 1);
  assert.equal(indexes.fieldOverrides[0].collectionGroup, 'members');
  assert.equal(indexes.fieldOverrides[0].fieldPath, 'userId');
  assert.ok(indexes.fieldOverrides[0].indexes.some(i => i.queryScope === 'COLLECTION_GROUP' && i.order === 'ASCENDING'));
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.doesNotMatch(rules, /allow [^:]+: if true;/);
  assert.match(rules, /isLegacyOwnerMember/);
  assert.match(rules, /summaries\/current/);
  assert.match(rules, /isValidAccountDataUpdate/);
  assert.equal(rules.split('\n').length - 1, 1853);
  assert.match(app, /showWhatsNewV263/);
  assert.match(app, /showWhatsNewV262 = window\.showWhatsNewV263/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=262/);
  assert.match(sw, /2026-12-27-web-audit-v264/);
});



test('v270: mes del progreso Libre sigue el mes del sueldo asociado y Ritmo conserva minúscula', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const match = resumen.match(/function getHomeBudgetProgressMonthLabel\(profileName, fallbackMonthLabel\) \{[\s\S]*?\n\}/);
  assert.ok(match);
  const label = vm.runInNewContext('(' + match[0] + ')');
  assert.equal(label('Sueldo diciembre', 'Febrero'), 'Febrero');
  assert.equal(label('Sueldo diciembre', 'Mes actual'), 'Diciembre');
  const currentMonthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date());
  assert.equal(label('Sueldo principal', 'Mes actual'), currentMonthLabel.charAt(0).toLocaleUpperCase('es-ES') + currentMonthLabel.slice(1).toLocaleLowerCase('es-ES'));
  assert.match(resumen, /Presupuesto usado · \${esc\(data\.budgetProgressMonthLabel\)}/);
  assert.doesNotMatch(resumen, /home-month-rhythm/); // Ritmo eliminado en v306
});


test('accountData: una sección que supera su límite no bloquea las demás', () => {
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const match = storage.match(/function filterAccountDataSectionsBySize\(payloadSections\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'helper de límites de accountData');
  const filter = vm.runInNewContext('(' + match[0] + ')');
  const result = filter({
    salaryProfiles: 's'.repeat(400000),
    assistant: 'a'.repeat(400001),
    simulator: 'x'.repeat(200001),
    tools: 't'.repeat(120)
  });
  assert.deepEqual(Object.keys(result.accepted).sort(), ['salaryProfiles', 'tools']);
  assert.deepEqual(Array.from(result.oversized, item => item.section).sort(), ['assistant', 'simulator']);
  assert.equal(result.oversized.find(item => item.section === 'simulator').limit, 200000);
  assert.equal(result.oversized.find(item => item.section === 'assistant').limit, 400000);
  assert.match(storage, /code === 'permission-denied'/);
  assert.match(storage, /revisa y publica firestore\.rules en Firebase Console/);
});

test('Inicio: el progreso sigue el mes del sueldo asociado y Ritmo conserva minúsculas', () => {
  const summary = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const match = summary.match(/function getHomeBudgetProgressMonthLabel\(profileName, fallbackMonthLabel\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'helper de etiqueta del mes asociado');
  const label = vm.runInNewContext('(' + match[0] + ')');
  assert.equal(label('Sueldo diciembre', 'Febrero'), 'Febrero');
  assert.equal(label('Sueldo diciembre', 'Mes actual'), 'Diciembre');
  const currentMonthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date());
  assert.equal(label('Sueldo principal', 'Mes actual'), currentMonthLabel.charAt(0).toLocaleUpperCase('es-ES') + currentMonthLabel.slice(1).toLocaleLowerCase('es-ES'));
  assert.match(summary, /Presupuesto usado · \${esc\(data\.budgetProgressMonthLabel\)}/);
  assert.doesNotMatch(summary, /home-month-rhythm/); // Ritmo eliminado en v306
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /window\.showWhatsNewV274/);
  assert.match(app, /window\.showWhatsNewV276 = window\.showWhatsNewV317/);
  assert.match(app, /Diagnóstico v317/);
  assert.match(app, /document\.body\.appendChild\(tabsMorePop\)/);
});

test('bump-version actualiza index, diagnóstico, precache y tests de forma coordinada', () => {
  const os = require('node:os');
  const { spawnSync } = require('node:child_process');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'economia-bump-'));
  try {
    fs.mkdirSync(path.join(temp, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(temp, 'tests'), { recursive: true });
    fs.copyFileSync(path.join(root, 'scripts/bump-version.js'), path.join(temp, 'scripts/bump-version.js'));
    for (const file of ['index.html', 'sw.js', 'tests/unit.test.js']) {
      fs.copyFileSync(path.join(root, file), path.join(temp, file));
    }
    const currentIndex = fs.readFileSync(path.join(temp, 'index.html'), 'utf8');
    const currentVersion = Number(currentIndex.match(/\?v=(\d+)/)[1]);
    const nextVersion = currentVersion + 1;
    const run = spawnSync(process.execPath, [path.join(temp, 'scripts/bump-version.js'), String(nextVersion)], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const index = fs.readFileSync(path.join(temp, 'index.html'), 'utf8');
    const sw = fs.readFileSync(path.join(temp, 'sw.js'), 'utf8');
    const tests = fs.readFileSync(path.join(temp, 'tests/unit.test.js'), 'utf8');
    assert.match(index, new RegExp(`\\?v=${nextVersion}`));
    assert.match(index, new RegExp(`>v${nextVersion} \\(`));
    assert.match(sw, new RegExp(`SW_ASSET_VERSION = '[^']*-v${nextVersion}'`));
    assert.match(sw, new RegExp(`\\?v=${nextVersion}`));
    assert.match(tests, new RegExp(`\\?v=${nextVersion}`));
    const rejected = spawnSync(process.execPath, [path.join(temp, 'scripts/bump-version.js'), String(currentVersion - 1)], { encoding: 'utf8' });
    assert.notEqual(rejected.status, 0);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});


test('asistente: avatar personalizado sincroniza configuración compacta, no imagen base64', () => {
  const assistant = fs.readFileSync(path.join(root, 'js/asistente-v117.js'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const avatarStart = assistant.indexOf('  /* ---------- Avatar editable (v143)');
  const avatarEnd = assistant.indexOf('  function getAssistantAvatar()', avatarStart);
  assert.ok(avatarStart >= 0 && avatarEnd > avatarStart, 'bloque del avatar editable');
  const avatarCode = assistant.slice(avatarStart, avatarEnd);
  assert.match(avatarCode, /function sanitizeAvatarConfig\(raw\)/);
  assert.match(avatarCode, /Object\.entries\(AVATAR_CHOICES\)/);
  assert.match(avatarCode, /Object\.keys\(AVATAR_COLORS\)/);
  assert.match(avatarCode, /localStorage\.setItem\(AVATAR_CUSTOM_STORAGE_KEY, JSON\.stringify\(cfg\)\)/);
  assert.doesNotMatch(avatarCode, /data:image|base64|toDataURL|toBlob|FileReader|createImageBitmap/i);
  assert.match(storage, /avatarCustom: adGet\('economia-assistant-avatar-custom-v143'\)/);
  assert.match(storage, /adSet\('economia-assistant-avatar-custom-v143', a\.avatarCustom\)/);
});

test('v281: Pendiente dice qué falta, Inicio cifra clara y Ajustes breve', () => {
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const ajustes = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const textFn = storage.match(/function pendingSyncText\(labels\) \{[\s\S]*?\n\}/);
  const shortFn = storage.match(/function pendingSyncShortText\(labels\) \{[\s\S]*?\n\}/);
  assert.ok(textFn && shortFn, 'helpers de pendiente con detalle');
  const pendingSyncText = vm.runInNewContext('(' + textFn[0] + ')');
  const pendingSyncShortText = vm.runInNewContext('(' + shortFn[0] + ')');
  assert.equal(pendingSyncText(['Calendario', 'Deudas']), 'Pendiente: Calendario, Deudas');
  assert.equal(pendingSyncShortText(['Calendario', 'Deudas', 'Ahorro']), 'Pendiente: Calendario, Deudas +1');
  assert.match(storage, /pendingSyncLabels\(cloudState\.user\.uid, cloudState\.householdCode\)/);
  assert.match(storage, /Falta subir a la nube:/);
  assert.match(resumen, /Te queda libre/);
  assert.match(resumen, /home-hero-formula/);
  assert.match(resumen, /de ingreso − .* de presupuesto/);
  assert.doesNotMatch(resumen, /Presupuesto · \$\{formatEuro\(data\.budgeted\)\}/);
  assert.match(css, /body\.privacy-mode \.home-hero-formula/);
  assert.match(ajustes, /Todos tus datos en un archivo JSON\./);
  assert.doesNotMatch(ajustes, /Guardá o restaurá en un archivo JSON todos tus datos/);
  // Sin sacar funciones de Ajustes:
  for (const id of ['sheet-export-json', 'sheet-import-json', 'sheet-copy-error-log', 'btn-test-gemini-key', 'btn-reset-customization']) {
    assert.ok(ajustes.includes(id), id);
  }
});

test('v283: writePayload declarado fuera del try para no enmascarar errores', () => {
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const fn = storage.slice(storage.indexOf('async function saveConfigToCloud'));
  const decl = fn.indexOf('let writePayload = null;');
  const tryPos = fn.indexOf('try {');
  assert.ok(decl >= 0 && decl < tryPos, 'writePayload antes del try');
  assert.equal((fn.match(/let writePayload/g) || []).length, 1);
});

test('v284: repintado externo no recrea la casilla de la clave mientras se escribe', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /let pendingExternalRedraw = false/);
  assert.match(backup, /document\.activeElement\?\.id === 'gemini-key-input'/);
  assert.match(backup, /pendingExternalRedraw = true/);
  assert.match(backup, /geminiKeyInput\.onblur/);
  assert.match(backup, /name="gemini-key-field"/);
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /\.sheet-card \{[^}]*max-height: 92svh;/s);
});

test('v285: divisas, inflación y búsqueda de ciudad tienen timeout de red', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const clima = fs.readFileSync(path.join(root, 'js/calendario-clima-v159.js'), 'utf8');
  // Ningún fetch de estos archivos queda sin señal de aborto (timeout):
  for (const src of [resumen, clima]) {
    const fetches = (src.match(/await fetch\(/g) || []).length;
    const signals = (src.match(/signal:/g) || []).length;
    assert.ok(fetches >= 2 && signals >= fetches, `${signals}/${fetches} fetch con signal`);
  }
  assert.match(resumen, /open\.er-api\.com[\s\S]{0,120}signal:/);
  assert.match(clima, /geocoding-api\.open-meteo\.com[\s\S]{0,300}signal:/);
});

test('v286: tocar la casilla de la clave enfoca y difiere repintados desde el toque', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /let geminiKeyTapAt = 0/);
  assert.match(backup, /addEventListener\('pointerdown', \(\) => \{ geminiKeyTapAt = Date\.now\(\); \}/);
  assert.match(backup, /Date\.now\(\) - geminiKeyTapAt < 2000/);
  assert.match(backup, /autocomplete="off" data-lpignore="true" data-1p-ignore="true"/);
  assert.doesNotMatch(backup, /autocomplete="new-password"/);
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /#gemini-key-input \{[^}]*pointer-events: auto !important;/s);
});

test('v287: guardar finance limpia claves legacy y repara userId/createdAt', () => {
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const save = sync.slice(sync.indexOf('async function saveConfigToCloud'));
  // Siempre lee el existente: sin lectura, una clave legacy bloqueaba todo update.
  assert.match(save, /const existingSnap = await runFirestoreWithTimeout\('getDoc'/);
  assert.doesNotMatch(save.slice(0, 4000), /canAssumeExists/);
  assert.match(save, /if \(!allowedKeys\.includes\(key\)\) writePayload\[key\] = fns\.deleteField\(\);/);
  assert.match(save, /scopeSegs\[0\] === 'users' \? existingData\.userId !== userId : !existingUserIdValid/);
  assert.match(save, /typeof existingData\.createdAt\.toMillis === 'function'/);
  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.match(rules, /req\.userId == cur\.userId \|\| req\.userId == userId/);
  assert.match(rules, /req\.userId == cur\.userId \|\| req\.userId == request\.auth\.uid/);
  assert.match(rules, /!\(cur\.createdAt is timestamp\)/);
});

test('v288: pastilla sync no tapa menú y sueldos hogar no queda pendiente falso', () => {
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(css, /\.cloud-sync-indicator \{[^}]*min-width: 0;[^}]*text-overflow: ellipsis;/s);
  assert.match(css, /#btn-more-menu \{ flex: 0 0 auto; \}/);
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(sync, /if \(householdSalaryPending\) add\('Sueldos del hogar'\)/);
  assert.doesNotMatch(sync, /if \(householdSalaryTimer\) add\('Sueldos del hogar'\)/);
  const flush = sync.slice(sync.indexOf('async function flushHouseholdSalarySync'));
  assert.match(flush.slice(0, 500), /householdSalaryTimer = null;/);
  assert.match(flush, /householdSalaryLastSig = sig;\s+householdSalaryPending = false;/);
});

test('v289: clave API se guarda al escribir y ticket JSON no se corta', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(backup, /customization\.geminiApiKey = geminiKeyInput\.value\.trim\(\); saveCustomization\(true\);/);
  const superJs = fs.readFileSync(path.join(root, 'js/supermercados.js'), 'utf8');
  assert.match(superJs, /geminiGenerationConfig\(8192\)/);
  assert.match(superJs, /finishReason === 'MAX_TOKENS'/);
  assert.match(superJs, /for \(const model of geminiModels\(\)\)/);
  assert.match(superJs, /GEMINI_JSON_TRUNCATED/);
});

test('v290/v311: gesto atrás cierra modal o doble atrás para salir', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  assert.match(ui, /function initBackGestureGuard\(\)/);
  assert.match(ui, /history\.pushState\(\{ economiaBackGuard: true \}/);
  assert.match(ui, /addEventListener\('popstate'/);
  assert.match(ui, /if \(closeTopOverlayForBack\(\)\) \{ pushBackGuard\(\); return; \}/);
  assert.doesNotMatch(ui, /title: '¿Desea salir\?'/);
  assert.match(ui, /Tocá atrás otra vez para salir/);
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(app, /safeBoot\('back-guard', \(\) => initBackGestureGuard\(\)\)/);
});

test('v291: gesto atrás cierra asistente con su botón (detiene dictado) y cierra menú', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  assert.match(ui, /getElementById\('v117-assistant-overlay'\)/);
  assert.match(ui, /querySelector\('#v117-close'\)/);
  assert.match(ui, /if \(closeBtn\) closeBtn\.click\(\); else assistant\.remove\(\);/);
  assert.doesNotMatch(ui, /\['v117-assistant-overlay','v116-search-overlay'/);
  assert.match(ui, /getElementById\('toolbar-dropdown'\)/);
  assert.match(ui, /dropdown\.classList\.add\('hidden'\); return true;/);
});

test('v293: nube vacía no pisa finance ni supermercados con datos locales', () => {
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const grab = name => {
    const m = storage.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
    assert.ok(m, name);
    return m[0];
  };
  const ctx = {
    financeState: { categories: [{ values: [100], subItems: [] }], earnings: [], partnerSalaries: [], baremoGeneral: 0 },
    supermarketsState: { tickets: [{ id: 't1' }] },
    latestFinanceSaveRev: 0,
    console,
    localStorage: { _d: {}, setItem(k, v) { this._d[k] = v; } },
    stableCollectionJson: v => JSON.stringify(v),
    markPendingFinanceSync() {}, scheduleCloudFinanceSave() {},
    scheduleSupermarketsCloudSave() {}
  };
  vm.createContext(ctx);
  vm.runInContext([grab('financeStateHasAmounts'), grab('guardEmptyCloudFinance'),
    grab('supermarketsTicketCount'), grab('guardEmptyCloudSupermarkets')].join('\n'), ctx);
  // nube todo en cero + local con importes => frena
  assert.equal(vm.runInContext("guardEmptyCloudFinance({categories:[{values:[0],subItems:[]}],earnings:[{amount:0}],partnerSalaries:[],baremoGeneral:0}, 'u1', '', null)", ctx), true);
  // nube con importes => aplica (y deja copia previa)
  assert.equal(vm.runInContext("guardEmptyCloudFinance({categories:[{values:[50],subItems:[]}],earnings:[],partnerSalaries:[],baremoGeneral:0}, 'u1', '', null)", ctx), false);
  assert.ok(ctx.localStorage._d['economia_finance_previo_v293:u1']);
  // supermercados: vacío frena, con tickets aplica
  assert.equal(vm.runInContext("guardEmptyCloudSupermarkets({tickets:[]}, 'u1')", ctx), true);
  assert.equal(vm.runInContext("guardEmptyCloudSupermarkets({tickets:[{id:'t2'}]}, 'u1')", ctx), false);
  assert.ok(ctx.localStorage._d['economia_supermercados_previo_v293:u1']);
  // guardas conectadas en los tres listeners
  assert.match(storage, /guardEmptyCloudFinance\(nextFinanceState, userId, householdCode, activeShared, !readOnlyFinance\)/);
  // v298: supermercados ya no pisa el documento entero; fusiona por ticket
  assert.match(storage, /applyMergedSupermarkets\(nextState, userId,/);
  assert.match(storage, /applyMergedSupermarkets\(nextOwnSuper, userId, true\)/);
});

test('v294: nube vacía no pisa nóminas/deudas/ahorro, accountData, base ni vista filtrada', () => {
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const grab = name => {
    const m = storage.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}'));
    assert.ok(m, name);
    return m[0];
  };
  const republished = [];
  const ctx = {
    console,
    financeState: { baremoGeneral: 1.34, earnings: [{ amount: 2000 }], partnerSalaries: [],
      categories: [{ values: [100], subItems: [] }] },
    localStorage: { _d: {}, setItem(k, v) { this._d[k] = v; } },
    stableCollectionJson: v => JSON.stringify(v),
    safeCollectionDocId: id => String(id),
    getPendingCollectionBucket: () => ({ upserts: [], deletes: [] }),
    isCurrentSectionReadOnly: () => false,
    saveConfigToCloud() {}
  };
  vm.createContext(ctx);
  vm.runInContext(['financeStateHasAmounts','accountSectionHasContent',
    'guardEmptyCloudAccountSection','guardEmptyCloudCollection',
    'guardEmptyCloudFinanceBase','financeSalaryHasAmounts',
    'financeBudgetHasAmounts','guardEmptyCloudFilteredFinance']
    .map(grab).join('\n'), ctx);
  ctx.republish = item => republished.push(item.id);
  // colección vacía frena y republica; con datos aplica + copia previa
  assert.equal(vm.runInContext("guardEmptyCloudCollection('debts', [], [{id:'d1'}], 'u1', '', null, republish)", ctx), true);
  assert.deepEqual(republished, ['d1']);
  assert.equal(vm.runInContext("guardEmptyCloudCollection('debts', [{id:'d2'}], [{id:'d1'}], 'u1', '', null, republish)", ctx), false);
  assert.ok(ctx.localStorage._d['economia_debts_previo_v294:u1']);
  // accountData: vacío/'[]'/'{}' frena, con contenido aplica + copia
  assert.equal(vm.runInContext("guardEmptyCloudAccountSection('templates', '[]', '[{\"id\":\"t1\"}]', 'u1')", ctx), true);
  assert.equal(vm.runInContext("guardEmptyCloudAccountSection('templates', '[{\"id\":\"t2\"}]', '[{\"id\":\"t1\"}]', 'u1')", ctx), false);
  assert.ok(ctx.localStorage._d['economia_account_previo_v294:u1:templates']);
  // finance base en cero frena
  assert.equal(vm.runInContext("guardEmptyCloudFinanceBase({categories:[{values:[0],subItems:[]}],earnings:[],partnerSalaries:[],baremoGeneral:0}, financeState, 'u1', '', null)", ctx), true);
  // vista filtrada: detalle vacío frena; resumen no se bloquea
  assert.equal(vm.runInContext("guardEmptyCloudFilteredFinance({categories:[{values:[0],subItems:[]}],earnings:[],partnerSalaries:[],baremoGeneral:0}, {salary:'detail',budget:'summary'}, 'u1')", ctx), true);
  assert.equal(vm.runInContext("guardEmptyCloudFilteredFinance({categories:[],earnings:[],partnerSalaries:[],baremoGeneral:0}, {salary:'summary',budget:'summary'}, 'u1')", ctx), false);
  // guardas conectadas en todos los listeners
  ['payslips','debts','savings'].forEach(col =>
    assert.match(storage, new RegExp(`guardEmptyCloudCollection\\('${col}'`)));
  assert.match(storage, /guardEmptyCloudAccountSection\(sec, cloudJson, localSections\[sec\], uid\)/);
  assert.match(storage, /guardEmptyCloudFinanceBase\(normBase, localBase/);
  assert.match(storage, /guardEmptyCloudFilteredFinance\(cloudOnlyFinance, activeLevels, userId\)/);
  assert.match(storage, /resumen vacío no borra/);
  assert.match(storage, /apariencia vacía no resetea/);
});


test('v295: novedades, Inicio mes/cuota, gráfico proyección, calendario histórico e IRPF año actual', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(app, /aria-label="Novedades v317"/);
  assert.match(app, /<h3>✨ Novedades v317<\/h3>/);
  assert.doesNotMatch(app, /Novedades v281|whats-new-v281/);
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  assert.match(resumen, /Te queda libre · \$\{esc\(data\.monthLabel\)\}/);
  // v306: el widget de gráfico se eliminó de Inicio a pedido de Julian.
  assert.doesNotMatch(resumen, /data-home-widget="chart-income-budget"/);
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(storage, /loadGuestSessionData\(\); \} catch \(err\) \{ console\.warn\('\[enter\] guest data', err\); \}\s+\/\/ v295:[^\n]+\s+try \{ applyDueMonthlyDebtReductions\(false\); \}/);
  assert.match(storage, /appliedDebtReductions > 0 && uiPrefs\.activeTab === 'RESUMEN'/);
  const cal = fs.readFileSync(path.join(root, 'js/calendario.js'), 'utf8');
  assert.match(cal, /Histórico completo/);
  assert.match(cal, /histórico \$\{stats\.totalMarkedAll\} días marcados/);
  const sim = fs.readFileSync(path.join(root, 'js/simulador.js'), 'utf8');
  const labelMatch = sim.match(/function irpfYearLabel\(dataset\) \{[\s\S]*?\n\}/);
  assert.ok(labelMatch);
  const irpfYearLabel = vm.runInNewContext('(' + labelMatch[0] + ')');
  const currentYear = new Date().getFullYear();
  assert.equal(irpfYearLabel({ taxYear: currentYear }), String(currentYear));
  assert.match(irpfYearLabel({ taxYear: currentYear - 1 }),
    new RegExp(`^${currentYear} · tablas ${currentYear - 1}`));
  assert.match(sim, /IRPF estimado \$\{esc\(irpfYearLabel\(currentIrpfRules\(\)\)\)\}/);
});


test('v296: supermercados precio por kilo/litro', () => {
  global.round2 = n => Math.round(n * 100) / 100;
  delete require.cache[require.resolve('../js/supermercados.js')];
  const s = require('../js/supermercados.js');
  assert.equal(s.supermarketUnitPriceLabel('Arroz largo 500 g', 0.8), '1,60 €/kg');
  assert.equal(s.supermarketUnitPriceLabel('Leche entera 1L', 0.95), '0,95 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Leche entera 1,5 l', 1.5), '1,00 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Cerveza pack 6 x 33 cl', 3.96), '2,00 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Refresco 33cl x 6', 3.96), '2,00 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Aceite de oliva 750 ml', 6), '8,00 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Queso curado 1 kg', 12.5), '12,50 €/kg');
  assert.equal(s.supermarketUnitPriceLabel('Pack 6 botellas de 33 cl', 3.96), '2,00 €/L');
  assert.equal(s.supermarketUnitPriceLabel('Huevos 12 unidades', 3), '');
  assert.equal(s.supermarketUnitPriceLabel('Yogur natural', 0.5), '');
  assert.equal(s.supermarketUnitPriceLabel('Leche 1L', 0), '');
  const superJs = fs.readFileSync(path.join(root, 'js/supermercados.js'), 'utf8');
  assert.match(superJs, /supermarketUnitPriceHtml\(supermarketDisplayName\(i\.name\), i\.unitPrice\)/);
  assert.match(superJs, /Precio por kg\/L/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
});


test('v311: sin cartel Salir falso, doble atrás natural', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui-helpers.js'), 'utf8');
  assert.doesNotMatch(ui, /function exitAppFromBackGuard/);
  assert.doesNotMatch(ui, /Android no permitió cerrar desde acá/);
  assert.match(ui, /backGuardExitArmedUntil = Date\.now\(\) \+ 2500/);
  assert.match(ui, /showToast\('Tocá atrás otra vez para salir\.'\)/);
  assert.match(ui, /'fx-converter-overlay'/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});


test('v298: supermercados fusiona por ticket y el borrado no resucita', () => {
  global.round2 = n => Math.round(n * 100) / 100;
  delete require.cache[require.resolve('../js/supermercados.js')];
  const s = require('../js/supermercados.js');
  const ticket = (id, createdAtMillis) => ({
    id, store: 'Consum', date: '2027-01-01', total: 10, createdAtMillis,
    items: [{ name: 'Leche 1L', qty: 1, unitPrice: 10, total: 10 }]
  });
  // Nube vieja sin el ticket nuevo: el nuevo sobrevive a la fusión.
  const localNew = { tickets: [ticket('nuevo', 2000), ticket('viejo', 1000)] };
  const cloudOld = { tickets: [ticket('viejo', 1000)] };
  assert.deepEqual(
    s.mergeSupermarketsStates(localNew, cloudOld).tickets.map(t => t.id).sort(),
    ['nuevo', 'viejo']);
  // Nube vieja con el ticket borrado: la marca de borrado lo frena.
  const localDeleted = {
    tickets: [ticket('viejo', 1000)],
    deletedTickets: [{ id: 'borrado', deletedAtMillis: 3000 }]
  };
  const cloudResurrect = { tickets: [ticket('borrado', 1500), ticket('viejo', 1000)] };
  const merged = s.mergeSupermarketsStates(localDeleted, cloudResurrect);
  assert.deepEqual(merged.tickets.map(t => t.id), ['viejo']);
  assert.deepEqual(merged.deletedTickets.map(d => d.id), ['borrado']);
  // Borrado en la nube (marca) también gana sobre lo local viejo.
  assert.deepEqual(
    s.mergeSupermarketsStates(cloudResurrect, localDeleted).tickets.map(t => t.id),
    ['viejo']);
  // Nube vacía no borra; duplicados por id se deduplican.
  assert.equal(s.mergeSupermarketsStates(localNew, { tickets: [] }).tickets.length, 2);
  assert.equal(s.normalizeSupermarketsState(
    { tickets: [ticket('a', 1), ticket('a', 2)] }).tickets.length, 1);
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(storage, /applyMergedSupermarkets\(nextState, userId,/);
  assert.match(storage, /applyMergedSupermarkets\(nextOwnSuper, userId, true\)/);
  assert.match(storage, /economia_supermercados_previo_v298/);
  assert.doesNotMatch(storage, /Supermercados del hogar no publicado/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});


test('v299: Inicio en widgets cuadrados por defecto, sin sacar datos', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  // Activo por defecto; solo un «0» explícito lo apaga, y se sincroniza.
  assert.match(resumen, /economia-home-square-v299/);
  assert.match(resumen, /localStorage\.getItem\(HOME_MOSAIC_KEY\) !== '0'/);
  assert.match(resumen, /Inicio en widgets cuadrados/);
  assert.match(storage, /adGet\('economia-home-square-v299'\) === '0' \? '0' : '1'/);
  assert.match(resumen, /classList\.toggle\('is-square-widgets', isHomeMosaicEnabled\(\)\)/);
  // Grilla cuadrada 1x1 y 2x2: el cuadrado es altura mínima (v300).
  assert.match(css, /\.home-wrap\.is-square-widgets\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /\.home-wrap\.is-square-widgets>\[data-home-widget\]\{[^}]*min-height:calc\(\(100cqw - \.7rem\)\/2\)/);
  assert.match(css, /\[data-home-widget="hero"\][\s\S]*?grid-column:1\/-1;\s*min-height:280px;\s*min-height:100cqw/);
  // Sin encabezados fijos ni carrusel, y Deudas no esconde su detalle.
  assert.match(css, /is-square-widgets \.card-header,[\s\S]*?position:static !important/);
  assert.match(css, /is-square-widgets \.home-free-months\{overflow-x:visible/);
  assert.match(css, /is-square-widgets>\[data-home-widget="debts"\] \.home-debt-shortcut-sub,[\s\S]*?display:block/);
  // Dato relevante a la vista: próximo vencimiento (conversor fuera
  // de Inicio desde v306, en la barra superior).
  assert.doesNotMatch(resumen, /data-home-widget="fx"/);
  assert.match(resumen, /home-upcoming-next/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});

test('v300: Inicio se desplaza, los widgets no atrapan el gesto', () => {
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  // Ningún widget cuadrado es caja de scroll: sin overflow interno ni
  // overscroll contain que mate el gesto antes de llegar a la página.
  const widgetRule = css.match(/\.home-wrap\.is-square-widgets>\[data-home-widget\]\{([^}]*)\}/)[1];
  assert.match(widgetRule, /overflow:visible/);
  assert.match(widgetRule, /overscroll-behavior:auto/);
  assert.match(widgetRule, /touch-action:pan-y/);
  assert.doesNotMatch(widgetRule, /overflow-y:auto|overscroll-behavior:contain|aspect-ratio/);
  // La lista interna tampoco atrapa: crece con la tarjeta.
  assert.match(css, /is-square-widgets \.quick-edit-list\{max-height:none;overflow:visible;overscroll-behavior:auto\}/);
  // Novedades y caché en v300.
  assert.match(app, /Inicio se desplaza/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=300/);
});


test('v301: widgets limpios con detalle expandible y ojo para ocultar', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  // Un dato grande, máximo dos líneas, icono+color y título corto.
  assert.match(resumen, /HOME_WIDGET_CLEAN_META/);
  assert.match(resumen, /home-widget-big/);
  assert.match(resumen, /lines\.slice\(0, 2\)/);
  assert.match(resumen, /title:'Libre'/);
  assert.match(css, /home-widget-tone-green\{--widget-tone:#16a34a\}/);
  assert.match(css, /home-widget-tone-red\{--widget-tone:#dc2626\}/);
  assert.match(css, /home-widget-tone-blue\{--widget-tone:#2563eb\}/);
  // Detalle expandible sin sacar información y estado guardado.
  assert.match(resumen, /home-widget-detail/);
  assert.match(resumen, /Ver detalle/);
  assert.match(resumen, /homeWidgetExpanded/);
  assert.match(css, /\.home-widget-detail\[hidden\]\{display:none !important\}/);
  // Ocultar solo desde Personalizar Inicio (v311, sin ojo).
  assert.doesNotMatch(resumen, /home-widget-hide/);
  assert.match(resumen, /Marcá qué se ve en Inicio/);
  // Scroll de página libre: sin caja interna que atrape el gesto.
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.home-widget-clean\{[\s\S]*?overflow:visible;[\s\S]*?touch-action:pan-y/);
  assert.match(app, /Widgets limpios/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=300/);
});

test('v302: contraste widgets y selector de valor por widget sincronizado', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  // Contraste: fondo y texto salen de variables que cambian con el tema;
  // nunca el fallback blanco de --surface inexistente.
  assert.doesNotMatch(css, /var\(--surface/);
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.home-widget-clean\{[\s\S]*?background:color-mix\(in srgb,var\(--widget-tone\) 9%,var\(--bg-card\)\);[\s\S]*?color:var\(--text-main\)/);
  assert.match(css, /\.home-widget-clean \.home-widget-big\{color:var\(--text-main\)\}/);
  assert.match(css, /\.home-widget-value-select\{[^}]*background:var\(--bg-card\);color:var\(--text-main\)/);
  // Selector por widget con opciones relevantes de cada tarjeta.
  assert.match(resumen, /HOME_WIDGET_VALUE_OPTIONS/);
  assert.match(resumen, /calendar:\[[\s\S]*?Trabajados este mes[\s\S]*?Próximo día marcado/);
  assert.match(resumen, /hero:\[[\s\S]*?Libre del mes[\s\S]*?Próximo cobro/);
  assert.doesNotMatch(resumen, /fx:\[/); // conversor fuera de Inicio (v306)
  assert.match(resumen, /home-widget-value-select/);
  assert.match(resumen, /uiPrefs\.homeWidgetValueChoice\[key\] = valueSelect\.value;\s+saveUiPrefs\(\);/);
  // Guardado/sincronizado como apariencia, con saneado en la nube.
  assert.match(storage, /homeWidgetValueChoice: \(\(\) =>/);
  assert.match(storage, /keepHomeWidgetValueChoice/);
  // Scroll libre sigue.
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.home-widget-clean\{[\s\S]*?overflow:visible;[\s\S]*?touch-action:pan-y/);
  // Al desplegar empuja la grilla, sin superponerse: el resumen ya no
  // pide el 100% de la altura (el detalle desbordaba sobre el widget
  // siguiente); tarjeta en flujo flex, altura automática, sin absolute.
  assert.doesNotMatch(css, /\.home-widget-summary\{[^}]*min-height:100%/);
  assert.match(css, /\.home-widget-summary\{display:flex;flex-direction:column;gap:\.35rem;flex:1 1 auto;min-height:0\}/);
  assert.match(css, /is-clean-widgets\{grid-auto-flow:row;align-items:start\}/);
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.is-expanded\{\s+grid-column:1\/-1;height:auto;min-height:0;align-self:start;overflow:visible;/);
  assert.match(css, /\.home-widget-clean \.home-widget-detail\{flex:0 0 auto;overflow:visible\}/);
  assert.match(app, /Widgets legibles y a tu elección/);
  assert.match(app, /el detalle empuja al resto sin superponerse/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});

test('v303: Libre y Vencimientos cuadrados 1x1 y Acceso rápido editable sin desplegar', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  // Libre (hero) y Vencimientos (upcoming) 1x1 como los demás, misma
  // altura mínima cuadrada; escritorio también 1 de 4 columnas.
  assert.match(css, /v303 · Libre y Vencimientos cuadrados[\s\S]*?\[data-home-widget="hero"\],\s+#tab-resumen \.home-wrap\.is-square-widgets>\[data-home-widget="upcoming"\]\{\s+grid-column:span 1;\s+min-height:150px;\s+min-height:calc\(\(100cqw - \.7rem\)\/2\);/);
  assert.match(css, /@media \(min-width:900px\)\{\s+#tab-resumen \.home-wrap\.is-square-widgets>\[data-home-widget="hero"\],[\s\S]*?grid-column:span 1;\s+min-height:calc\(\(100cqw - 2\.55rem\)\/4\);/);
  // La regla v303 va después de la 2x2 vieja, así la pisa; desplegar
  // sigue a todo el ancho empujando (v302) y el scroll es de página.
  assert.ok(css.indexOf('v303 · Libre') > css.indexOf('min-height:100cqw'));
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.is-expanded\{\s+grid-column:1\/-1;height:auto;min-height:0;align-self:start;overflow:visible;/);
  assert.match(css, /\[data-home-widget="upcoming"\]\{[\s\S]*?overflow:visible;overscroll-behavior:auto;touch-action:pan-y;/);
  // Acceso rápido: importe del ítem elegido visible y editable en el
  // mini widget, antes de «Ver detalle», sin desplegar.
  assert.match(resumen, /function homeWidgetQuickEditMiniHtml\(\)/);
  assert.match(resumen, /home-widget-quick-value[^>]*value="\$\{target\.value\}"/);
  assert.match(resumen, /key === 'quick-edit'[\s\S]*?insertAdjacentHTML\('beforebegin', homeWidgetQuickEditMiniHtml\(\)\)/);
  assert.match(css, /\.home-widget-quick-form\{display:flex;flex-wrap:wrap;[^}]*touch-action:pan-y\}/);
  assert.match(css, /\.home-widget-quick-value\{[^}]*background:var\(--bg-card\);color:var\(--text-main\)/);
  // Un solo guardado compartido con el detalle: edita en origen y
  // sincroniza igual (finance o perfil de sueldo guardado).
  assert.match(resumen, /function saveHomeQuickEditFromInput\(input, scopeAtBind\)/);
  assert.match(resumen, /saveHomeQuickEditFromInput\(miniQuickForm\.querySelector\('\.home-widget-quick-value'\), miniScope\)/);
  assert.match(resumen, /saveHomeQuickEditFromInput\(document\.getElementById\('home-quick-edit-value'\), scopeAtBind\)/);
  assert.match(resumen, /saveFinanceState\(true\)/);
  assert.match(resumen, /saveSalaryProfilesLocal\(\)/);
  // Solo-ver / no editable: importe visible pero deshabilitado.
  assert.match(resumen, /const disabled = readOnly \|\| !target\.editable;/);
  assert.match(app, /Libre y Vencimientos cuadrados/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=302/);
});


test('v304: sin comparación con otros supermercados, tickets y resto intactos', () => {
  const superJs = fs.readFileSync(path.join(root, 'js/supermercados.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.doesNotMatch(superJs, /compareSupermarketsExternal|btn-super-compare|Comparar con otros supermercados|Comparación con otros supermercados/);
  assert.doesNotMatch(superJs, /supermarketExternalCandidates|supermarketExternalSummary|google_search/);
  assert.doesNotMatch(css, /\.super-verdict/);
  assert.match(superJs, /Subir ticket/);
  assert.match(superJs, /Más baratos en otro súper de tus tickets/);
  assert.match(superJs, /Canasta comparable/);
  assert.match(superJs, /Traducir productos al español/);
  assert.match(superJs, /Exportar CSV/);
  assert.match(superJs, /supermarketUnitPriceLabel/);
  assert.match(superJs, /guardado se conserva tal cual/);
  assert.match(app, /Supermercados más simple/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=304/);
});


test('v305: sin pestaña Supermercados, datos y sync intactos', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const gestos = fs.readFileSync(path.join(root, 'js/gestos-busqueda-v156.js'), 'utf8');
  const manifest = fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  // UI fuera: botón, sección, lista de pestañas, búsqueda y atajo.
  assert.doesNotMatch(index, /data-tab="SUPERMERCADOS"|id="tab-supermercados"/);
  assert.doesNotMatch(core, /key: 'SUPERMERCADOS'/);
  assert.doesNotMatch(app, /SUPERMERCADOS: 'tab-supermercados'|activeTab === 'SUPERMERCADOS'\) renderSupermarketsTab/);
  assert.doesNotMatch(gestos, /tab: 'SUPERMERCADOS'/);
  assert.doesNotMatch(manifest, /tab=SUPERMERCADOS/);
  // Datos/sync/hogar intactos: script cargado, estado, fusión y niveles.
  assert.match(index, /js\/supermercados\.js\?v=317/);
  assert.match(core, /key: 'supermarkets', label: 'Supermercados'/);
  assert.match(storage, /mergeSupermarketsStates/);
  assert.match(storage, /supermarketsState/);
  assert.match(app, /Sin pestaña Supermercados/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=304/);
});


test('v305: Deudas en una línea, sin círculo y detalle completo', () => {
  const deudas = fs.readFileSync(path.join(root, 'js/deudas.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  // Fila simple: nombre + cuota corta + restante, sin anillo/porcentaje.
  assert.doesNotMatch(deudas, /debt-mini-ring|debt-head-paid-pct/);
  assert.match(deudas, /buildDebtNextInstallmentCompactHtml/);
  assert.match(deudas, /debt-next-compact/);
  assert.match(css, /\.debt-card-head\{flex-wrap:nowrap/);
  // Píldoras, barra mini y puntos dentro del cuerpo desplegable.
  const bodyAt = deudas.indexOf('class="debt-card-body"');
  assert.ok(bodyAt > 0);
  const body = deudas.slice(bodyAt);
  assert.match(body, /debt-detail-pills/);
  assert.match(body, /buildDebtCardNextInstallmentHtml\(d\)/);
  assert.match(body, /debt-finish-date-pill/);
  assert.match(body, /debt-card-progress-mini/);
  assert.match(body, /buildDebtInstallmentDotsHtml\(d, st\)/);
  assert.match(body, /% pagado/);
  // Controles más chicos y novedades coherentes.
  assert.match(deudas, /debt-add-btn/);
  assert.match(deudas, /debt-sort-seg/);
  assert.match(css, /\.debt-sort-seg button\{min-height:26px/);
  assert.match(app, /Deudas simple/);
});


test('v306: sin Ritmo ni gráficos en Inicio, conversor en barra superior', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const storage = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  // Ritmo del mes fuera de Inicio.
  assert.doesNotMatch(resumen, /home-month-rhythm|Ritmo de \$\{esc\(rhythmMonthLabel\)\}/);
  // Widgets de gráficos fuera: registro, render y personalizar.
  assert.doesNotMatch(resumen, /key:'chart-|data-home-widget="chart-|buildHomeChartCard\('chart-/);
  assert.doesNotMatch(resumen, /group:'Gráficos/);
  // Conversor fuera de Inicio y en la barra, al lado de la calculadora.
  assert.doesNotMatch(resumen, /key:'fx'|data-home-widget="fx"/);
  assert.match(resumen, /btn-currency-converter/);
  assert.match(resumen, /insertBefore\(btn, calc \|\| document\.getElementById\('btn-more-menu'\)/);
  assert.match(resumen, /function openCurrencyConverter\(\)/);
  assert.match(resumen, /bindCurrencyConverter\(\);/);
  // Mismos datos guardados del conversor, sin borrar nada.
  assert.match(resumen, /economia-currency-converter-v1/);
  assert.match(storage, /fx: 'Conversor'/);
  assert.match(app, /Inicio más simple/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=305/);
});


test('v307: conversor en panel sólido, fuera de Inicio', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // El contenido va dentro del panel del overlay, no suelto en Inicio:
  // una sola llamada a buildCurrencyConverterHtml y es la del panel.
  assert.equal((resumen.match(/\$\{buildCurrencyConverterHtml\(\)\}/g) || []).length, 1);
  const openFn = resumen.slice(resumen.indexOf('function openCurrencyConverter()'), resumen.indexOf('function ensureCurrencyConverterButton()'));
  assert.match(openFn, /fx-converter-panel/);
  assert.match(openFn, /\$\{buildCurrencyConverterHtml\(\)\}/);
  assert.match(openFn, /document\.body\.appendChild\(overlay\);\s*bindCurrencyConverter\(\);/);
  assert.match(openFn, /fx-converter-close/);
  assert.match(openFn, /if \(e\.target === overlay\) close\(\)/);
  // Widget de Inicio eliminado confirmado.
  assert.doesNotMatch(resumen, /key:'fx'|data-home-widget="fx"/);
  // Panel sólido encima de todo.
  assert.match(css, /\.fx-converter-overlay\{position:fixed;inset:0;z-index:10003/);
  assert.match(css, /\.fx-converter-panel\{background:var\(--bg-card\);color:var\(--text-main\)/);
  assert.match(css, /opacity:1/);
  assert.match(app, /Conversor arreglado/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=306/);
});

test('v308: Semana se oculta y Acceso rápido compacto', () => {
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // Semana: regla de oculto con más especificidad que display:block !important.
  assert.match(css, /#tab-resumen \.home-wrap>\[data-home-widget\]\.home-custom-hidden\{display:none !important\}/);
  // Acceso rápido: sin Mostrar/big/líneas, picker movido al resumen.
  assert.match(resumen, /const isQuickEdit = key === 'quick-edit';/);
  assert.match(resumen, /\$\{isQuickEdit \? '' : `<label class="home-widget-value-picker">/);
  assert.match(resumen, /detail\.querySelector\('\.quick-edit-picker'\)/);
  assert.match(resumen, /home-widget-quick-picker/);
  assert.doesNotMatch(resumen, /fieldLabel\} · \$\{esc\(target\.title\)\}/);
  assert.match(css, /data-home-widget="quick-edit"\] \.quick-edit-picker-copy small\{display:none\}/);
  assert.match(app, /Semana y Acceso rápido/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=308/);
});

test('v309: vista limpia, barra solo activa y bloques ocultables', () => {
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // Menos bordes/píldoras, fondo suave; un principal, resto ghost.
  assert.match(css, /v309 · Vista más limpia/);
  assert.match(css, /\.card,\.flat-section[\s\S]*?border-color:transparent !important/);
  assert.match(css, /\.btn:not\(\.btn-primary\)\{background:transparent !important/);
  // Misma altura de controles.
  assert.match(css, /\.btn,select\.input,input\.input[\s\S]*?min-height:44px/);
  // Barra inferior: nombre solo en la activa.
  assert.match(css, /\.main-tabs \.tab-btn \.tab-label-full,\.main-tabs \.tab-btn \.tab-label-short\{display:none !important\}/);
  assert.match(css, /\.main-tabs \.tab-btn\.active \.tab-label-short\{display:inline !important\}/);
  // Bloques ocultables Sueldo/Presupuesto, reversible desde Bloques.
  assert.match(app, /CLEAN_SECTION_BLOCKS/);
  assert.match(app, /SUELDO: \[/);
  assert.match(app, /PRESUPUESTO: \[/);
  assert.doesNotMatch(app, /clean-blocks-bar/);
  assert.match(app, /clean-section-hidden/);
  assert.match(app, /enhanceCleanSections\(activeEl\)/);
  // Más sin ojo: Personalizar abre Ajustes → Pestañas (hiddenTabs).
  assert.doesNotMatch(app, /data-nav-more-hide/);
  assert.doesNotMatch(app, /data-nav-more-customize/);
  assert.match(fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8'), /rememberLocalHiddenTabs/);
  // Preferencia guardada y sincronizada, nube vieja no la pisa.
  assert.match(core, /cleanSectionsHidden: \{\}/);
  assert.match(sync, /cleanSectionsHidden: \(\(\) =>/);
  assert.match(sync, /keepCleanSectionsHidden/);
  // Detalle al tocar sin sacar información.
  assert.match(app, /details\.className = 'clean-note'/);
  assert.match(app, /Vista más limpia/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=308/);
});

test('v310: ocultar solo desde Personalizar, sin ojos visibles', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const resumen = fs.readFileSync(path.join(root, 'js/resumen.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const custom = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const src of [app, resumen, css]) {
    assert.doesNotMatch(src, /🙈|👁|home-widget-hide|nav-more-hide|clean-section-hide/);
  }
  // Inicio: Personalizar existente elige visibilidad.
  assert.match(resumen, /Personalizar Inicio/);
  assert.match(resumen, /data-home-visible/);
  // Sueldo/Presupuesto: sección Personalizar con casillas, reversible.
  assert.match(app, /openCleanSectionsCustomizer/);
  assert.match(app, /Elegí qué se ve en esta pestaña/);
  assert.doesNotMatch(app, /clean-blocks-bar/);
  assert.match(app, /data-clean-block/);
  assert.match(app, /cleanSectionsHidden/);
  // Más: acceso Personalizar → Ajustes/Pestañas, hiddenTabs guardado/sync.
  assert.match(app, /openCurrentTabCustomizer/);
  assert.doesNotMatch(app, /openCustomizationSheet\('TABS'\)/);
  assert.match(index, /data-menu="customize-tab"/);
  assert.match(index, /Personalizar esta pestaña/);
  assert.doesNotMatch(resumen, /btn-home-customize/);
  assert.match(custom, /function openCustomizationSheet\(initialTab\)/);
  assert.match(custom, /data-toggle-tab/);
  assert.match(app, /Ocultar desde Personalizar/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=309/);
});

test('v311: titular nunca solo-ver con meta tardía o fallida', () => {
  const core = fs.readFileSync(path.join(root, 'js/core.js'), 'utf8');
  const share = fs.readFileSync(path.join(root, 'js/share.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const slice = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
  const store = new Map();
  const ctx = {
    console,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    },
    cloudState: { user: { uid: 'u1' }, householdCode: 'HOGAR-ABC123',
      householdMetaExists: false, householdOwnerUid: '', householdRole: 'viewer' },
    getMembershipHouseholdCode: () => 'HOGAR-ABC123',
    isValidHouseholdCode: c => /^HOGAR-[A-Z0-9]+$/.test(c || ''),
    normalizeHouseholdCode: c => String(c || '').trim().toUpperCase(),
    isSectionShared: () => true,
    getEffectiveShareLevels: () => ({ salary: 'detail', budget: 'detail', debts: 'detail', calendar: 'detail', supermarkets: 'detail' }),
    SECTION_TO_TAB: { finance: null, debts: 'debts', calendar: 'calendar', supermarkets: 'supermarkets' }
  };
  vm.createContext(ctx);
  vm.runInContext(slice(core, 'function householdOwnerProofKey', '\nfunction isOwnDataView'), ctx);
  vm.runInContext(slice(share, 'function isCurrentSectionReadOnly', '\nfunction getOwnerDisplayLabel'), ctx);
  // Receptor sin prueba y meta sin cargar: fail-closed solo-ver.
  assert.equal(ctx.isCurrentSectionReadOnly('finance'), true);
  // Titular confirmado antes en este dispositivo: editable aunque la
  // meta todavía no haya cargado.
  ctx.rememberHouseholdOwnerProof('u1', 'HOGAR-ABC123');
  assert.equal(ctx.isHouseholdOwnerKnown(), true);
  assert.equal(ctx.isCurrentSectionReadOnly('finance'), false);
  assert.equal(ctx.isCurrentSectionReadOnly('debts'), false);
  // Si la meta dice otro titular, manda la meta.
  ctx.cloudState.householdMetaExists = true;
  ctx.cloudState.householdOwnerUid = 'otro';
  assert.equal(ctx.isHouseholdOwnerKnown(), false);
  assert.equal(ctx.isCurrentSectionReadOnly('finance'), true);
  // Miembro role=owner no se baja a viewer ni purga pendientes, y al
  // confirmarse el titular la pestaña se repinta editable.
  assert.match(sync, /memberOwnerEvidence = md\.status === 'active' && md\.role === 'owner'/);
  assert.match(sync, /titular por documento de miembro/);
  assert.match(sync, /la pestaña pudo pintarse en solo-ver antes de precargar la/);
  assert.match(sync, /householdListenerRetryCount >= 6 && cloudState\.householdMetaExists/);
  assert.match(app, /Titular nunca solo-ver/);
});

test('v312: una lectura fallida del hogar no deja al titular solo-ver', () => {
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  assert.match(sync, /metaReadFailed = true/);
  assert.match(sync, /memberReadFailed = true/);
  assert.match(sync, /metaOwnerRecovery/);
  assert.match(sync, /ownerProof314/);
  assert.doesNotMatch(sync, /const show = Boolean\(cloudState\.user && membership && cloudState\.householdMetaExists/);
  assert.match(app, /Titular editable, de verdad/);
});

test('v313: borde uniforme y Personalizar en todas las pestañas', () => {
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  // Borde completo igual en todos los widgets, sin línea verde en Libre.
  assert.match(css, /v313 · Borde uniforme/);
  assert.match(css, /is-clean-widgets>\[data-home-widget\]\.home-widget-clean\{[^}]*border:1px solid[^}]*!important/);
  assert.match(css, /\.home-hero-card::before\{display:none !important/);
  // Bloques ocultables propios en cada pestaña restante.
  for (const tab of ['AHORROS', 'DEUDAS', 'NOMINAS', 'SIMULADOR', 'CALENDARIO']) {
    assert.ok(app.includes(tab + ': ['), tab);
    assert.ok(sync.includes(tab + ':['), tab);
  }
  assert.match(app, /savings-kpi-grid/);
  assert.match(app, /debt-timeline-card/);
  assert.match(app, /payslip-monthly-chart/);
  assert.match(app, /sim-current-card/);
  assert.match(app, /cal-collapse-card:has\(#btn-cal-toggle-hours\)/);
  // Sin caer al Personalizar general; explicación si no hubiera bloques.
  assert.doesNotMatch(app, /openCustomizationSheet\('TABS'\)/);
  assert.match(app, /no tiene bloques para ocultar/);
  assert.match(app, /Personalizar en todas las pestañas/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});

test('v314: auditoría nube/Firebase/sync', () => {
  const share = fs.readFileSync(path.join(root, 'js/share.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  // Niveles personalizados con las 8 claves que exigen las reglas.
  assert.match(share, /out\.simulator = 'none'/);
  assert.match(share, /isHouseholdOwnerKnown\(\)\) return null/);
  // Publicación hogar sin tragar errores + pendiente/reintento.
  assert.doesNotMatch(sync, /Calendario del hogar no publicado/);
  assert.match(sync, /householdSummaryPublishPending = true/);
  assert.match(sync, /householdSalaryInFlight/);
  assert.match(sync, /householdSalaryRetryCount/);
  // Titular con prueba en lectura fallida; salir sin borrar miembro.
  assert.match(sync, /ownerProof314/);
  assert.match(sync, /leaveReadFailed/);
  // No sembrar desde caché; finance no se descarta por error global.
  assert.ok((sync.match(/fromCache/g) || []).length >= 5);
  assert.match(sync, /un error global de otra sección no descarta/);
  assert.doesNotMatch(sync, /cloudState\.status !== 'error' && !financeCloudErrorPermanent/);
});

test('v315: vista previa del hogar respeta niveles y no filtra detalle', () => {
  const m = require('../js/mejoras-v315.js');
  const tabs = [
    { key: 'salary', label: 'Sueldo' },
    { key: 'budget', label: 'Presupuesto' },
    { key: 'debts', label: 'Deudas' }
  ];
  const summary = {
    salary: { net: 2100 },
    budget: { months: [{ label: 'Enero', total: 900 }] },
    debts: { count: 2, totalRemaining: 5000, totalMonthly: 200 }
  };
  const escFn = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const html = m.renderHouseholdPreviewHtml(
    { salary: 'summary', budget: 'none', debts: 'detail' },
    summary, tabs, escFn, n => `${n} €`);
  // Solo total: llegan los totales del resumen.
  assert.match(html, /Total neto a ingresar/);
  assert.match(html, /2100 €/);
  // No compartir: ni el total del mes ni su etiqueta.
  assert.doesNotMatch(html, /900 €/);
  assert.match(html, /No ve nada de esta pestaña/);
  // Detalle: se describe, sin copiar importes del detalle.
  assert.match(html, /Ve el detalle completo/);
  assert.doesNotMatch(html, /5000 €/);
  // Sin controles de edición en la vista previa.
  assert.doesNotMatch(html, /<input|<select|<button/);
  // Nivel inválido cae a no compartir (fail-closed).
  const bad = m.renderHouseholdPreviewHtml(
    { salary: 'todo' }, summary, tabs, escFn, n => `${n} €`);
  assert.doesNotMatch(bad, /2100 €/);
});

test('v315: campos dudosos de nómina normalizados y con importe', () => {
  const m = require('../js/mejoras-v315.js');
  assert.deepEqual(m.normalizeUncertainFields(null), []);
  assert.deepEqual(m.normalizeUncertainFields('netSalary'), []);
  assert.deepEqual(
    m.normalizeUncertainFields(['netSalary', 'netSalary', 'inventado', ' salarioBase ']),
    ['netSalary', 'salarioBase']);
  const entries = m.uncertainPayslipEntries({
    uncertainFields: ['netSalary', 'irpfRateApplied', 'complementos'],
    record: { netSalary: 1800.5, irpfRateApplied: 18 },
    breakdown: { complementos: 120 }
  });
  assert.deepEqual(entries.map(e => e.label), ['Neto', '% IRPF', 'Complementos']);
  assert.equal(entries[0].value, 1800.5);
  assert.equal(entries[1].isPercent, true);
  assert.deepEqual(m.uncertainPayslipEntries({ record: {}, breakdown: {} }), []);
  // Enganches: prompt pide uncertainFields y la confirmación resalta.
  const nominas = fs.readFileSync(path.join(root, 'js/nominas.js'), 'utf8');
  const asistente = fs.readFileSync(path.join(root, 'js/asistente-v117.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  assert.match(nominas, /uncertainFields \(array de strings/);
  assert.match(nominas, /normalizeUncertainFields\(parsed\.uncertainFields\)/);
  assert.match(asistente, /ai-uncertain/);
  assert.match(asistente, /no los leí con seguridad/);
  assert.match(sync, /Ver como lo ve la otra persona/);
  assert.match(sync, /renderHouseholdPreviewHtml\(/);
});

test('v315: negro OLED y texto grande ya existen en Apariencia', () => {
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
  assert.match(backup, /OLED_BLACK', 'Negro OLED'/);
  assert.match(backup, /\['LG', 'Grande'\]/);
  assert.match(css, /html\[data-font-scale="lg"\] \{\n  font-size: 19px;/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});

test('v316: registro de dispositivos, fusión y revocación', () => {
  const m = require('../js/mejoras-v316.js');
  const t0 = 1700000000000;
  // Registro del dispositivo actual y actualización de última vez.
  let reg = m.upsertCurrentDevice([], {
    id: 'dev-a', name: 'Android · Chrome (app instalada)',
    firstSeen: t0, lastSeen: t0
  });
  reg = m.upsertCurrentDevice(reg, {
    id: 'dev-a', name: 'Android · Chrome (app instalada)',
    firstSeen: t0 + 9999, lastSeen: t0 + 86400000
  });
  assert.equal(reg.length, 1);
  assert.equal(reg[0].firstSeen, t0);
  assert.equal(reg[0].lastSeen, t0 + 86400000);
  // Otro dispositivo y revocación desde el actual.
  reg = m.upsertCurrentDevice(reg, {
    id: 'dev-b', name: 'Windows · Edge', firstSeen: t0, lastSeen: t0 + 1000
  });
  const revoked = m.revokeDevice(reg, 'dev-b', 'dev-a', t0 + 2000);
  assert.equal(revoked.changed, true);
  assert.equal(m.isCurrentDeviceRevoked(revoked.registry, 'dev-b'), true);
  assert.equal(m.isCurrentDeviceRevoked(revoked.registry, 'dev-a'), false);
  // El dispositivo actual no se puede revocar desde la lista.
  const self = m.revokeDevice(revoked.registry, 'dev-a', 'dev-a', t0 + 3000);
  assert.equal(self.changed, false);
  assert.equal(m.isCurrentDeviceRevoked(self.registry, 'dev-a'), false);
  // Una copia vieja sin la revocación no la resucita al fusionar.
  const merged = m.mergeDeviceRegistries(reg, revoked.registry);
  assert.equal(m.isCurrentDeviceRevoked(merged, 'dev-b'), true);
  const mergedReverse = m.mergeDeviceRegistries(revoked.registry, reg);
  assert.equal(m.isCurrentDeviceRevoked(mergedReverse, 'dev-b'), true);
  // Registrar de nuevo un dispositivo revocado no limpia la marca.
  const reRegistered = m.upsertCurrentDevice(revoked.registry, {
    id: 'dev-b', name: 'Windows · Edge', firstSeen: t0, lastSeen: t0 + 5000
  });
  assert.equal(m.isCurrentDeviceRevoked(reRegistered, 'dev-b'), true);
  // Nombre legible sin IP ni ubicación.
  assert.equal(
    m.deviceDisplayName('Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile Safari/537.36', 'Linux', true),
    'Android · Chrome (app instalada)');
  assert.equal(
    m.deviceDisplayName('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0', 'Win32', false),
    'Windows · Edge');
});

test('v316: tarjeta de dispositivos en Ajustes e invitado', () => {
  const m = require('../js/mejoras-v316.js');
  const escFn = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const guest = m.renderDevicesHtml({ signedIn: false, escFn });
  assert.match(guest, /Estás como invitado/);
  assert.doesNotMatch(guest, /data-revoke-device/);
  const html = m.renderDevicesHtml({
    signedIn: true,
    currentId: 'dev-a',
    escFn,
    fmtDateFn: ts => `fecha-${ts}`,
    devices: [
      { id: 'dev-a', name: 'Android · Chrome', firstSeen: 1, lastSeen: 2 },
      { id: 'dev-b', name: 'Windows · Edge', firstSeen: 1, lastSeen: 3 },
      { id: 'dev-c', name: 'Mac · Safari', firstSeen: 1, lastSeen: 4, revokedAt: 5 }
    ]
  });
  assert.match(html, /este dispositivo/);
  // Botón solo en el otro dispositivo activo, nunca en el actual
  // ni en el ya revocado.
  assert.deepEqual(
    [...html.matchAll(/data-revoke-device="([^"]+)"/g)].map(x => x[1]),
    ['dev-b']);
  assert.match(html, /Sesión cerrada el fecha-5/);
  assert.match(html, /no es instantáneo/);
  assert.match(html, /no se comparte con el hogar/);
  // Enganches: viaja en uiSession, se fusiona al recibir la nube
  // y la tarjeta vive en Ajustes → IA y datos. Sin sección nueva
  // en accountData (las reglas publicadas la rechazarían).
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const backup = fs.readFileSync(path.join(root, 'js/customization-backup.js'), 'utf8');
  assert.match(sync, /devices: readDeviceRegistry\(uid\)/);
  assert.match(sync, /mergeCloudDevices\(uid, s\.devices\)/);
  assert.match(sync, /mergeCloudDevices\(uid, JSON\.parse\(cloudJson/);
  assert.match(sync, /registerCurrentDevice\(uid\);/);
  assert.match(sync, /signOutRevokedDevice/);
  assert.doesNotMatch(sync, /ACCOUNT_DATA_SECTIONS = \[[^\]]*'devices'/);
  assert.match(backup, /renderDevicesHtml\(\{/);
  assert.match(backup, /data-revoke-device/);
  assert.match(backup, /Versión de la app <strong[^>]*>v317<\/strong>/);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
});

test('v317: fusion niveles del hogar + vista previa + sesiones', () => {
  const share = fs.readFileSync(path.join(root, 'js/share.js'), 'utf8');
  const sync = fs.readFileSync(path.join(root, 'js/storage-sync.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  // Arreglo guardar niveles: titular conocido no bloqueado en Cargando hogar.
  assert.match(sync, /metaPending = Boolean\(activeCode && !cloudState\.householdMetaExists && !\(typeof isHouseholdOwnerKnown/);
  assert.match(sync, /lectura activa meta\/miembro al abrir/);
  assert.match(sync, /householdShareLevels = normalizeShareLevels\(member\.shareLevels, member\.sections\)/);
  assert.match(share, /function householdOpTimeout/);
  assert.match(share, /verificar niveles/);
  assert.match(share, /La selección no quedó guardada en la nube/);
  assert.match(share, /out\.simulator = 'none'/);
  // Vista previa v315 y sesiones v316 siguen cargadas y presentes.
  assert.match(index, /js\/mejoras-v315\.js\?v=317/);
  assert.match(index, /js\/mejoras-v316\.js\?v=317/);
  assert.match(sw, /js\/mejoras-v315\.js\?v=317/);
  assert.match(sw, /js\/mejoras-v316\.js\?v=317/);
  assert.match(sync, /btn-hh-preview/);
  assert.match(sync, /renderHhPreview/);
  assert.match(sync, /registerCurrentDevice/);
  assert.match(app, /Niveles del hogar que guardan/);
  assert.match(app, /Vista previa del hogar/);
  assert.match(app, /Sesiones y dispositivos/);
  assert.match(index, /Novedades v317/);
  assert.match(index, /\?v=317/);
  assert.doesNotMatch(index, /\?v=316/);
  assert.doesNotMatch(sw, /\?v=316/);
});
