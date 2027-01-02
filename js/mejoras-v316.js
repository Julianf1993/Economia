'use strict';
/* v316: sesiones y dispositivos de la cuenta.
   Firebase Auth desde el cliente no lista ni revoca sesiones de
   otros dispositivos sin backend. Variante solo-app: un registro
   privado de dispositivos que abrieron la cuenta viaja dentro de
   la sección uiSession ya sincronizada de accountData (las reglas
   publicadas solo aceptan las 20 secciones actuales; una sección
   nueva sería rechazada). Nunca se comparte con el hogar.
   Cerrar sesión en otro dispositivo lo marca revocado: ese
   dispositivo cierra su sesión cuando vuelve a abrir/sincronizar
   y ve la marca. No es revocación instantánea tipo banco.
   Funciones puras: no leen ni escriben estado. */

const DEVICE_REGISTRY_MAX = 20;

function normalizeDeviceEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim().slice(0, 80);
  if (!id) return null;
  const firstSeen = Number(raw.firstSeen) || 0;
  const lastSeen = Number(raw.lastSeen) || firstSeen;
  return {
    id,
    name: String(raw.name || 'Dispositivo').trim().slice(0, 60) || 'Dispositivo',
    firstSeen: firstSeen || lastSeen,
    lastSeen: Math.max(lastSeen, firstSeen),
    revokedAt: Number(raw.revokedAt) || 0
  };
}

function normalizeDeviceRegistry(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const byId = new Map();
  for (const item of list) {
    const entry = normalizeDeviceEntry(item);
    if (!entry) continue;
    const prev = byId.get(entry.id);
    byId.set(entry.id, prev ? mergeDeviceEntry(prev, entry) : entry);
  }
  return [...byId.values()]
    .sort((a, b) => (b.lastSeen - a.lastSeen) || (b.firstSeen - a.firstSeen))
    .slice(0, DEVICE_REGISTRY_MAX);
}

/* Fusión de dos copias del mismo dispositivo: la revocación
   siempre gana (una copia vieja nunca resucita una sesión
   cerrada), primera vez la más antigua, última vez la más
   reciente y nombre el de la copia más reciente. */
function mergeDeviceEntry(a, b) {
  const newer = (Number(b.lastSeen) || 0) >= (Number(a.lastSeen) || 0) ? b : a;
  return {
    id: a.id,
    name: newer.name || a.name || b.name || 'Dispositivo',
    firstSeen: Math.min(a.firstSeen || Infinity, b.firstSeen || Infinity) === Infinity
      ? 0 : Math.min(a.firstSeen || Infinity, b.firstSeen || Infinity),
    lastSeen: Math.max(Number(a.lastSeen) || 0, Number(b.lastSeen) || 0),
    revokedAt: Math.max(Number(a.revokedAt) || 0, Number(b.revokedAt) || 0)
  };
}

function mergeDeviceRegistries(localRaw, cloudRaw) {
  return normalizeDeviceRegistry([
    ...(Array.isArray(localRaw) ? localRaw : []),
    ...(Array.isArray(cloudRaw) ? cloudRaw : [])
  ]);
}

/* Registra/actualiza el dispositivo actual. No limpia una
   revocación: si este dispositivo fue revocado, el registro lo
   conserva y el cierre de sesión se encarga del resto (al volver
   a ingresar se genera un id nuevo, ver storage-sync). */
function upsertCurrentDevice(registryRaw, device) {
  const registry = normalizeDeviceRegistry(registryRaw);
  const entry = normalizeDeviceEntry(device);
  if (!entry) return registry;
  const prev = registry.find(d => d.id === entry.id);
  if (prev) {
    return normalizeDeviceRegistry(registry.map(d => d.id === entry.id
      ? mergeDeviceEntry(d, { ...entry, revokedAt: d.revokedAt })
      : d));
  }
  return normalizeDeviceRegistry([entry, ...registry]);
}

/* Marca revocado otro dispositivo. El actual no se puede revocar
   desde la lista: para eso ya está Cerrar sesión. */
function revokeDevice(registryRaw, targetId, currentId, now) {
  const registry = normalizeDeviceRegistry(registryRaw);
  const target = String(targetId || '');
  if (!target || target === String(currentId || '')) return { registry, changed: false };
  let changed = false;
  const next = registry.map(d => {
    if (d.id !== target || d.revokedAt) return d;
    changed = true;
    return { ...d, revokedAt: Number(now) || Date.now() };
  });
  return { registry: normalizeDeviceRegistry(next), changed };
}

function isCurrentDeviceRevoked(registryRaw, currentId) {
  const id = String(currentId || '');
  if (!id) return false;
  return normalizeDeviceRegistry(registryRaw)
    .some(d => d.id === id && d.revokedAt > 0);
}

/* Nombre legible desde el navegador/sistema. Sin IP ni ubicación. */
function deviceDisplayName(userAgent, platform, standalone) {
  const ua = String(userAgent || '');
  const plat = String(platform || '');
  let os = '';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = /iPad/i.test(ua) ? 'iPad' : 'iPhone';
  else if (/Windows/i.test(ua) || /Win/i.test(plat)) os = 'Windows';
  else if (/Macintosh|Mac OS/i.test(ua) || /Mac/i.test(plat)) os = 'Mac';
  else if (/Linux/i.test(ua) || /Linux/i.test(plat)) os = 'Linux';
  let browser = '';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\//i.test(ua) || /CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  const base = [os, browser].filter(Boolean).join(' · ') || 'Dispositivo';
  return standalone ? `${base} (app instalada)` : base;
}

/* HTML de la tarjeta en Ajustes → IA y datos. Invitado: explica
   que hace falta cuenta. Con cuenta: lista con «Este dispositivo»
   marcado y botón de cierre solo en los demás no revocados. */
function renderDevicesHtml(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const esc = typeof o.escFn === 'function' ? o.escFn : (s => String(s == null ? '' : s));
  const fmtDate = typeof o.fmtDateFn === 'function'
    ? o.fmtDateFn : (ts => ts ? new Date(ts).toLocaleString('es-ES') : '—');
  const head = `
    <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Sesiones y dispositivos</div>`;
  if (!o.signedIn) {
    return `
      <div class="field-group" id="devices-settings">
        ${head}
        <div style="font-size:0.78rem;color:var(--text-muted)">Estás como invitado, sin cuenta: no hay sesiones que mostrar. Al ingresar con Google, acá vas a ver los dispositivos donde abriste tu cuenta y podrás cerrar sesión en los que ya no uses.</div>
      </div>`;
  }
  const currentId = String(o.currentId || '');
  const devices = normalizeDeviceRegistry(o.devices);
  const rows = devices.map(d => {
    const isCurrent = d.id === currentId;
    const status = d.revokedAt
      ? `<span style="color:var(--danger,#e5484d)">Sesión cerrada el ${esc(fmtDate(d.revokedAt))}</span>`
      : (isCurrent
        ? ''
        : `<button class="btn btn-ghost" type="button" data-revoke-device="${esc(d.id)}" style="padding:0.35rem 0.65rem;color:var(--danger,#e5484d)">Cerrar sesión</button>`);
    return `
      <div class="device-row" data-device-id="${esc(d.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0.55rem 0;border-top:1px solid var(--border)">
        <div style="min-width:0">
          <div style="font-size:0.84rem;color:var(--text-main);font-weight:650">${esc(d.name)}${isCurrent ? ' · este dispositivo' : ''}</div>
          <div style="font-size:0.74rem;color:var(--text-muted)">Primera vez: ${esc(fmtDate(d.firstSeen))} · Última vez: ${esc(fmtDate(d.lastSeen))}</div>
        </div>
        <div style="font-size:0.78rem;text-align:right;flex:none">${status}</div>
      </div>`;
  }).join('');
  return `
    <div class="field-group" id="devices-settings">
      ${head}
      <div style="font-size:0.78rem;color:var(--text-muted)">Dispositivos donde abriste tu cuenta. Si cerrás sesión en otro, ese dispositivo la cierra cuando vuelva a abrir la app y sincronice; no es instantáneo como en un banco. Esta lista es privada de tu cuenta: no se comparte con el hogar.</div>
      ${rows || '<div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.5rem">Todavía no hay dispositivos registrados; este se registra al sincronizar.</div>'}
    </div>`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEVICE_REGISTRY_MAX,
    normalizeDeviceEntry,
    normalizeDeviceRegistry,
    mergeDeviceEntry,
    mergeDeviceRegistries,
    upsertCurrentDevice,
    revokeDevice,
    isCurrentDeviceRevoked,
    deviceDisplayName,
    renderDevicesHtml
  };
}
