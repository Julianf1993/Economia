# Economia — Finanzas Personales

PWA de presupuesto planeado: sueldo, presupuesto mensual, nóminas, deudas, ahorro, calendario, supermercados, simuladores y hogar compartido granular. Publicada en https://julianf1993.github.io/Economia/

## Arquitectura
- HTML/CSS/JS sin bundler; scripts con `defer` en `index.html` en orden de carga.
- Firebase Auth + Cloud Firestore para nube/hogar; reglas en `firestore.rules`.
- Service worker `sw.js` con versión `SW_ASSET_VERSION`; subir `?v=` y esa versión en cada publicación.
- Gemini opcional con clave del usuario en Ajustes (asistente, nóminas, tickets). La clave no se sincroniza.
- Scripts `mejoras-*`/`visual-*` activos son capas aditivas; no borrar sin verificar referencias en `index.html` y `sw.js`.

## Desarrollo y tests
```bash
node --test tests/unit.test.js
```
Tests locales: `node --test tests/unit.test.js` (sintaxis de scripts cargados, coherencia index/sw y unitarios). Existe `.github/workflows/tests.yml` preparado en local, pero **no está subido**: el permiso de GitHub de la integración no permite escribir workflows. El único workflow en el repo es `android.yml`, que corre en cada push a `main` y **falla (X roja)**: usa JDK 11 y el proyecto usa AGP 9.1.1 (`gradle/libs.versions.toml`), que requiere JDK 17+. Arreglo pendiente de quien tenga permiso de workflows: subir a JDK 17, añadir filtro `paths:` (app/**, gradle/**) para no recompilar Android en cambios solo JS/CSS, y subir `tests.yml`. Los tests de reglas Firestore (`firestore.test.js`) requieren emulador y dependencias de Firebase; no corren en el CI ligero.

## Despliegue
GitHub Pages desde `main`. Reglas Firestore se despliegan aparte (AI Studio/Firebase) cuando cambian.

## Mantenimiento seguro
- Antes de publicar: `node --test tests/unit.test.js` y `node --check` de los scripts en orden de carga de `index.html` más `sw.js`.
- Subir juntos `?v=` en `index.html`/`sw.js`, `SW_ASSET_VERSION` y el diagnóstico visible; los tests verifican que coincidan.
- No fusionar ni borrar capas `mejoras-*`/`visual-*` ni archivos grandes (`storage-sync.js`, `asistente-v117.js`) sin tanda chica y verificación en teléfono: son capas activas, no obsoletas.
- Cambios de reglas Firestore: desplegar aparte y confirmar líneas; el cliente conserva pendientes locales hasta entonces.

## Seguridad y auditoría Firestore (v263)
- `index.html` lleva CSP por meta: `script-src` solo propio, `www.gstatic.com` (Firebase) y el hash SHA-256 del único script inline inicial —sin `unsafe-inline` ni `unsafe-eval`—; `connect-src` limitado a Firebase/Auth/Firestore, Gemini, Open-Meteo, divisas, IVA, INE/Eurostat y Guía Fiscal; `object-src 'none'`. `style-src` conserva `unsafe-inline` porque el DOM generado usa estilos inline. Si cambia el script inline inicial, recalcular el hash (el test v263 falla si no coincide).
- Auditoría de índices/reglas: la única consulta que necesita índice especial es `collectionGroup('members') where userId == uid`, cubierta por el `fieldOverrides` de `firestore.indexes.json`; `where ownerUid == uid` y `orderBy createdAt` usan índices automáticos de un campo, sin compuestos. Las reglas legadas (miembro/secciones sin `shareLevels`, `summaries/current`/`simulator`, reclamo de hogar sin meta) se conservan a propósito para hogares viejos; no hay `allow ... if true`.
