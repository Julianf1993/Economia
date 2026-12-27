#!/usr/bin/env node
'use strict';

// Actualiza en un solo paso la versión de recursos de la PWA.
// Uso: node scripts/bump-version.js 267

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const requested = process.argv[2];

function fail(message) {
  console.error(`bump-version: ${message}`);
  process.exit(1);
}

if (!requested || !/^\d+$/.test(requested)) {
  fail('indica una versión numérica. Ejemplo: node scripts/bump-version.js 267');
}

const nextVersion = Number(requested);
if (!Number.isSafeInteger(nextVersion) || nextVersion < 1) {
  fail('la versión debe ser un entero positivo.');
}

const indexPath = path.join(root, 'index.html');
const swPath = path.join(root, 'sw.js');
const testsPath = path.join(root, 'tests', 'unit.test.js');

for (const file of [indexPath, swPath, testsPath]) {
  if (!fs.existsSync(file)) fail(`no encuentro ${path.relative(root, file)}`);
}

let index = fs.readFileSync(indexPath, 'utf8');
let sw = fs.readFileSync(swPath, 'utf8');
let tests = fs.readFileSync(testsPath, 'utf8');

const versions = [...index.matchAll(/\?v=(\d+)/g)].map(match => Number(match[1]));
if (!versions.length) fail('index.html no contiene referencias ?v= numéricas.');

const currentVersions = [...new Set(versions)];
if (currentVersions.length !== 1) {
  fail(`index.html tiene versiones mezcladas: ${currentVersions.join(', ')}. Corrígelas antes de continuar.`);
}
const currentVersion = currentVersions[0];
if (nextVersion <= currentVersion) {
  fail(`la nueva versión (${nextVersion}) debe ser mayor que la actual (${currentVersion}).`);
}

const swVersionPattern = /const SW_ASSET_VERSION = '([^']+)';/;
const swVersionMatch = sw.match(swVersionPattern);
if (!swVersionMatch) fail('no encuentro SW_ASSET_VERSION en sw.js.');
if (!new RegExp(`-v${currentVersion}$`).test(swVersionMatch[1])) {
  fail(`SW_ASSET_VERSION no termina en -v${currentVersion}; no modifico archivos para evitar desalinearlos.`);
}

if (!index.includes(`>v${currentVersion} (`)) {
  fail(`no encuentro la etiqueta de diagnóstico >v${currentVersion} ( en index.html.`);
}
if (!tests.includes(`?v=${currentVersion}`)) {
  fail(`tests/unit.test.js no contiene la versión actual ?v=${currentVersion}; revisa los tests antes de continuar.`);
}

// Preparar todos los cambios en memoria y validar antes de escribir.
const nextIndex = index
  .replace(/\?v=\d+/g, `?v=${nextVersion}`)
  .replace(`>v${currentVersion} (`, `>v${nextVersion} (`)
  .replace(/✨ Novedades v\d+/g, `✨ Novedades v${nextVersion}`);
const nextSw = sw.replace(swVersionPattern,
  `const SW_ASSET_VERSION = '${swVersionMatch[1].replace(/-v\d+$/, `-v${nextVersion}`)}';`)
  .replace(/\?v=\d+/g, `?v=${nextVersion}`);
const nextTests = tests
  .replaceAll(`?v=${currentVersion}`, `?v=${nextVersion}`)
  .replace(/Diagnóstico v\d+/g, `Diagnóstico v${nextVersion}`);

const indexVersions = [...new Set([...nextIndex.matchAll(/\?v=(\d+)/g)].map(m => Number(m[1])))];
const swVersions = [...new Set([...nextSw.matchAll(/\?v=(\d+)/g)].map(m => Number(m[1])))];
if (indexVersions.length !== 1 || indexVersions[0] !== nextVersion) {
  fail('la validación posterior de index.html no coincide con la versión solicitada.');
}
if (swVersions.length !== 1 || swVersions[0] !== nextVersion) {
  fail('la validación posterior de sw.js no coincide con la versión solicitada.');
}
if (!nextSw.includes(`-v${nextVersion}'`)) fail('SW_ASSET_VERSION no quedó actualizado.');
if (!nextTests.includes(`?v=${nextVersion}`)) fail('los tests no quedaron actualizados.');

// Escrituras atómicas por archivo: primero temporales y luego reemplazo.
const changes = [[indexPath, nextIndex], [swPath, nextSw], [testsPath, nextTests]];
const optionalTargets = [
  ['js/customization-backup.js', c => c.replace(/(Versión de la app <strong[^>]*>)v\d+(<\/strong>)/g, `$1v${nextVersion}$2`)],
  ['js/app.js', c => c.replace(/Diagnóstico v\d+/g, `Diagnóstico v${nextVersion}`)],
  ['js/storage-sync.js', c => c.replace(/Diagnóstico v\d+/g, `Diagnóstico v${nextVersion}`)]
];
for (const [relPath, transform] of optionalTargets) {
  const fullPath = path.join(root, relPath);
  if (!fs.existsSync(fullPath)) continue;
  const before = fs.readFileSync(fullPath, 'utf8');
  const after = transform(before);
  if (after !== before) changes.push([fullPath, after]);
}
const staged = [];
try {
  for (const [file, content] of changes) {
    const temp = `${file}.bump-tmp`;
    fs.writeFileSync(temp, content, 'utf8');
    staged.push([temp, file]);
  }
  for (const [temp, file] of staged) fs.renameSync(temp, file);
} catch (error) {
  for (const [temp] of staged) {
    try { fs.rmSync(temp, { force: true }); } catch (_) {}
  }
  fail(`no pude completar la escritura: ${error.message}`);
}

console.log(`Versión actualizada: v${currentVersion} → v${nextVersion}`);
console.log('Actualizados: index.html, SW_ASSET_VERSION/precache de sw.js y tests/unit.test.js');
console.log('Revisa el diff y ejecuta la suite de tests antes de publicar.');
