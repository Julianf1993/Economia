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
CI (`.github/workflows/tests.yml`) verifica sintaxis de todos los scripts cargados, coherencia index/sw y tests unitarios. Los tests de reglas Firestore (`firestore.test.js`) requieren emulador y dependencias de Firebase; no corren en el CI ligero.

## Despliegue
GitHub Pages desde `main`. Reglas Firestore se despliegan aparte (AI Studio/Firebase) cuando cambian.

## Mantenimiento seguro
- Antes de publicar: `node --test tests/unit.test.js` y `node --check` de los scripts en orden de carga de `index.html` más `sw.js`.
- Subir juntos `?v=` en `index.html`/`sw.js`, `SW_ASSET_VERSION` y el diagnóstico visible; los tests verifican que coincidan.
- No fusionar ni borrar capas `mejoras-*`/`visual-*` ni archivos grandes (`storage-sync.js`, `asistente-v117.js`) sin tanda chica y verificación en teléfono: son capas activas, no obsoletas.
- Cambios de reglas Firestore: desplegar aparte y confirmar líneas; el cliente conserva pendientes locales hasta entonces.
