// =========================================================
// STORAGE, CLOUD FIRESTORE SYNC & UNDO
// =========================================================
function getUserStorageKey(baseKey, uid) {
  return `${baseKey}_u_${uid}`;
}

/* v168: las pestañas visibles son una preferencia DE ESTE DISPOSITIVO.
   Antes vivían solo dentro de uiPrefs sincronizado: otra sesión de la
   misma cuenta (app instalada + navegador, o una sesión con código en
   caché) podía escribir una foto vieja de apariencia en la nube y el
   snapshot apagaba el interruptor que la persona acababa de encender.
   Ahora el cambio se guarda en un registro local propio y ningún
   snapshot de la nube puede pisarlo en este dispositivo. */
function sanitizeHiddenTabsMap(raw) {
  const out = {};
  if (raw && typeof raw === 'object') {
    ALL_TABS.forEach(t => { if (raw[t.key]) out[t.key] = true; });
    if (Object.keys(out).length >= ALL_TABS.length) delete out[ALL_TABS[0].key];
  }
  return out;
}
function hiddenTabsLocalKey(uidOverride = null) {
  const uid = uidOverride || (cloudState.user && cloudState.user.uid);
  return uid ? getUserStorageKey(KEYS.HIDDEN_TABS_LOCAL, uid) : KEYS.HIDDEN_TABS_LOCAL;
}
function readLocalHiddenTabs(uidOverride = null) {
  try {
    let parsed = JSON.parse(localStorage.getItem(hiddenTabsLocalKey(uidOverride)) || 'null');
    if (!parsed && hiddenTabsLocalKey(uidOverride) !== KEYS.HIDDEN_TABS_LOCAL) {
      // Migración: tocó las pestañas como invitada y después entró con Google.
      parsed = JSON.parse(localStorage.getItem(KEYS.HIDDEN_TABS_LOCAL) || 'null');
    }
    if (!parsed || typeof parsed !== 'object' || !parsed.hiddenTabs) return null;
    return { hiddenTabs: sanitizeHiddenTabsMap(parsed.hiddenTabs), at: Math.max(0, Number(parsed.at) || 0) };
  } catch (_) { return null; }
}
function rememberLocalHiddenTabs() {
  try {
    localStorage.setItem(hiddenTabsLocalKey(), JSON.stringify({
      hiddenTabs: sanitizeHiddenTabsMap(uiPrefs.hiddenTabs),
      at: Math.max(0, Number(uiPrefs.hiddenTabsUpdatedAt) || Date.now())
    }));
  } catch (_) {}
}
function applyLocalHiddenTabs(uidOverride = null) {
  const rec = readLocalHiddenTabs(uidOverride);
  if (!rec) return false;
  uiPrefs.hiddenTabs = { ...rec.hiddenTabs };
  uiPrefs.hiddenTabsUpdatedAt = Math.max(rec.at, Math.max(0, Number(uiPrefs.hiddenTabsUpdatedAt) || 0));
  return true;
}

const SECTION_TO_TAB = { finance: null, payslips: 'payslips', debts: 'debts', savings: 'savings', calendar: 'calendar', supermarkets: 'supermarkets' };
function levelsForScopeOverride(sharedOverride) {
  // sharedOverride puede ser mapa de niveles o mapa booleano legado.
  if (sharedOverride && typeof sharedOverride === 'object'
      && SHAREABLE_TABS.some(t => SHARE_LEVELS.includes(sharedOverride[t.key]))) {
    return normalizeShareLevels(sharedOverride);
  }
  if (sharedOverride && typeof sharedOverride === 'object') {
    return sectionsToShareLevels(sharedOverride);
  }
  return getEffectiveShareLevels();
}
function isHouseholdOwnerScope(householdCode) {
  return Boolean(householdCode && cloudState.user
    && householdCode === getMembershipHouseholdCode()
    && ((cloudState.householdOwnerUid === cloudState.user.uid)
      // v311: titular confirmado antes en este dispositivo, meta
      // todavía sin cargar: su alcance sigue siendo el del hogar.
      || (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())));
}
function sectionUsesHouseholdScope(sectionKey, sharedOverride = null, householdCode = null) {
  const lv = levelsForScopeOverride(sharedOverride);
  if (sectionKey === 'finance') return lv.salary !== 'none' || lv.budget !== 'none';
  const tab = SECTION_TO_TAB[sectionKey];
  if (!tab) return false;
  if (lv[tab] === 'detail') return true;
  // El titular trabaja siempre sobre el detalle del hogar aunque a los
  // miembros solo les llegue el total: si no, sus ediciones irían a su
  // cuenta propia y el resumen compartido nunca se actualizaría.
  return lv[tab] === 'summary' && isHouseholdOwnerScope(householdCode || cloudState.householdCode);
}
function getFinanceScopeKey(userId, householdCode, sectionKey = 'finance', sharedOverride = null) {
  const hasValidCode = Boolean(householdCode && isValidHouseholdCode(householdCode));
  return (hasValidCode && sectionUsesHouseholdScope(sectionKey, sharedOverride, householdCode))
    ? `households:${householdCode}`
    : `users:${userId}`;
}


/* v175: Compartido/Propio. La membresía del hogar no se toca: solo cambia
   el alcance efectivo de datos. householdCode/sharedSections pasan a ser
   ese alcance (en Propio: '' y ninguna sección compartida), así todos los
   guardados existentes escriben en users/{uid} y pueden editarse aunque el
   rol en el hogar sea «solo ver». La elección se guarda local por cuenta
   y por código de hogar. */
let dataViewSwitchInFlight = false;
// v179: salir desde otro dispositivo no se resucita reparando settings.
let sessionHadHouseholdCode = false;
let householdLeaveSavePendingCode = '';
let householdLeaveSaveInFlight = false;
let householdListenerRetryCount = 0;
let householdListenerRetryTimer = null;
let calendarFirstLoadDone = false;
let supermarketsFirstLoadDone = false;
// v179: publicar resumen/vistas solo tras la primera carga del alcance.
let householdFirstLoadScope = '';
let householdFirstLoadPending = new Set();
function householdPublishScopeKey() {
  const code = getMembershipHouseholdCode();
  return code ? `households:${code}|${getShareLevelsSignature(getMembershipShareLevels())}|${cloudState.dataView}` : '';
}
function noteHouseholdFirstLoad(part, fromError = false) {
  if (!householdFirstLoadPending.has(part)) return;
  householdFirstLoadPending.delete(part);
  // Lote B: un error de listener cuenta como primera carga (no bloquea
  // para siempre), pero no publica resumen desde estado incompleto:
  // el reintento por attach vuelve a cargar y ahí sí publica.
  if (!fromError && householdFirstLoadPending.size === 0
      && householdFirstLoadScope === householdPublishScopeKey()
      && typeof scheduleHouseholdSummaryPublish === 'function') {
    scheduleHouseholdSummaryPublish(true);
  }
}
function noteHouseholdFirstLoadError(part, user, membershipCode) {
  noteHouseholdFirstLoad(part, true);
  scheduleHouseholdListenerRetry(user, membershipCode);
}
// v179: un snapshot repinta sin mover el scroll de la pestaña.
function withScrollPreserved(fn) {
  const startedAt = Date.now();
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  const out = fn();
  if (y > 0 && Math.abs((window.scrollY || 0) - y) > 1
      && !(typeof lastUserScrollInteractionAt !== 'undefined'
        && lastUserScrollInteractionAt > startedAt)
      && !document.body.classList.contains('app-lock-active')
      && !document.body.classList.contains('app-gated')) {
    window.scrollTo({ top: y, left: 0, behavior: 'auto' });
  }
  return out;
}
function isUserEditingTextField() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}
let deferredCloudRenderFn = null;
let deferredCloudRenderBound = false;
function onCloudRenderFocusOut() {
  setTimeout(() => {
    if (isUserEditingTextField()) return;
    document.removeEventListener('focusout', onCloudRenderFocusOut);
    deferredCloudRenderBound = false;
    const fn = deferredCloudRenderFn;
    deferredCloudRenderFn = null;
    if (typeof fn === 'function') withScrollPreserved(fn);
  }, 180);
}
function renderFromCloudSafely(renderFn) {
  if (typeof renderFn !== 'function') return;
  if (!isUserEditingTextField()) {
    deferredCloudRenderFn = null;
    withScrollPreserved(renderFn);
    return;
  }
  deferredCloudRenderFn = renderFn;
  if (!deferredCloudRenderBound) {
    deferredCloudRenderBound = true;
    document.addEventListener('focusout', onCloudRenderFocusOut);
  }
}
function scheduleHouseholdListenerRetry(user, membershipCode) {
  if (!user) return;
  // v311: con la meta sin resolver no hay tope de reintentos: el tope
  // compartido (meta/miembro/base/resúmenes) se agotaba y la sesión
  // quedaba en solo-ver para siempre aunque fuera el titular.
  if (householdListenerRetryCount >= 6 && cloudState.householdMetaExists) return;
  householdListenerRetryCount += 1;
  clearTimeout(householdListenerRetryTimer);
  const delay = Math.min(30000, 2000 * Math.pow(2, Math.min(householdListenerRetryCount - 1, 4)));
  householdListenerRetryTimer = setTimeout(() => {
    householdListenerRetryTimer = null;
    if (cloudState.user && cloudState.user.uid === user.uid
        && getMembershipHouseholdCode() === (membershipCode || '')) {
      attachDataListeners(user, cloudState.householdCode,
        'update_shared_sections', cloudState.sharedSections);
    }
  }, delay);
}
/* Lote B: marcador de siembra por cuenta+alcance+sección. La siembra
   inicial solo crea si nunca se vio ese alcance en la nube; si el
   documento/colección existió y hoy está vacío/borrado, no resucita
   desde el estado local viejo. */
function seedMarkerStorageKey(userId, scopeKey, section) {
  return `${getUserStorageKey(KEYS.SEED_MARKER_LOCAL, userId)}_${String(scopeKey).replace(/[^A-Za-z0-9_-]/g, '_')}_${section}`;
}
function hasSeedMarker(userId, scopeKey, section) {
  try { return Boolean(localStorage.getItem(seedMarkerStorageKey(userId, scopeKey, section))); }
  catch (_) { return false; }
}
function markSeeded(userId, scopeKey, section) {
  try { localStorage.setItem(seedMarkerStorageKey(userId, scopeKey, section), String(Date.now())); }
  catch (_) {}
}


/* =========================================================
   v218 · TODO en la nube (sobre v196).
   Antes solo viajaban finance/nóminas/deudas/ahorro/calendario/
   apariencia/ajustes: los sueldos secundarios, simuladores,
   suscripciones, plantillas, avatar/chat del asistente, conversor,
   reglas IRPF, etc. vivían solo en el dispositivo (así se perdió
   «Enero»). Ahora todo lo de CUENTA viaja en UN documento privado
   users/{uid}/profile/accountData con secciones JSON y marca por
   sección: 1 listener + escrituras con debounce/dedupe, sin quemar
   cuota. Lo compartido del hogar sigue en sus documentos; los
   sueldos secundarios del hogar viajan en
   households/{code}/salaryProfiles/main SOLO con sueldo en detalle
   (con solo-total/no-compartir las reglas deniegan la lectura).
   Quedan locales a propósito: clave Gemini y bloqueo huella/PIN
   (secretos/dispositivo), invitado sin cuenta, cachés públicas
   (inflación/clima), pendientes/operativo y deshacer de sesión.
   ========================================================= */
const ACCOUNT_DATA_SECTIONS = ['salaryProfiles','simulator','tools','templates','assistant','fx','visual','mosaic','taxRules','aiAudit','payslipBreakdowns','backupReminder','navBadges','celebrations','hiddenTabs','dataView','householdOptOuts','quickEdit','uiSession','targetBudget'];

/* Límite preventivo por sección para que una sección grande no bloquee
   el resto del documento accountData. El tamaño se mide en caracteres JSON. */
function filterAccountDataSectionsBySize(payloadSections) {
  const accepted = {}, oversized = [];
  Object.keys(payloadSections || {}).forEach(section => {
    const size = String(payloadSections[section] ?? '').length;
    const limit = section === 'salaryProfiles' || section === 'assistant' ? 400000 : 200000;
    if (size > limit) oversized.push({ section, size, limit });
    else accepted[section] = payloadSections[section];
  });
  return { accepted, oversized };
}

/* v281: el aviso «Pendiente» dice qué falta subir, no solo que hay algo. */
const ACCOUNT_DATA_SECTION_LABELS = {
  salaryProfiles: 'Sueldos', simulator: 'Simulador', tools: 'Herramientas',
  templates: 'Plantillas', assistant: 'Asistente', fx: 'Conversor',
  visual: 'Apariencia', mosaic: 'Inicio', taxRules: 'IRPF',
  aiAudit: 'Auditoría IA', payslipBreakdowns: 'Nóminas',
  backupReminder: 'Recordatorio de copia', navBadges: 'Avisos',
  celebrations: 'Celebraciones', hiddenTabs: 'Pestañas', dataView: 'Vista hogar',
  householdOptOuts: 'Hogar', quickEdit: 'Acceso rápido', uiSession: 'Preferencias',
  targetBudget: 'Presupuesto objetivo'
};
function pendingSyncLabels(userId, householdCode) {
  if (!userId) return [];
  const labels = new Set();
  const add = label => { if (label) labels.add(label); };
  try {
    const meta = readAccountDataMeta(userId);
    ACCOUNT_DATA_SECTIONS.forEach(sec => {
      if (accountDataDirty.has(sec) || meta[sec]?.pending) add(ACCOUNT_DATA_SECTION_LABELS[sec] || sec);
    });
  } catch (_) {}
  if (hasPendingFinanceSyncForScope(userId, householdCode)) add('Sueldo y presupuesto');
  if (householdSalaryPending) add('Sueldos del hogar');
  const collectionLabels = { payslips: 'Nóminas', debts: 'Deudas', savings: 'Ahorro' };
  PENDING_COLLECTIONS.forEach(col => {
    if (hasPendingCollectionOps(col, userId, householdCode)) add(collectionLabels[col] || col);
  });
  if (hasPendingCalendarSync(userId)) add('Calendario');
  if (hasPendingSupermarketsSync(userId)) add('Supermercados');
  if (hasPendingAppearanceSync(userId)) add('Apariencia');
  return [...labels];
}
function pendingSyncText(labels) {
  return labels.length ? `Pendiente: ${labels.join(', ')}` : 'Pendiente de sincronizar';
}
function pendingSyncShortText(labels) {
  if (!labels.length) return 'Pendiente';
  if (labels.length <= 2) return `Pendiente: ${labels.join(', ')}`;
  return `Pendiente: ${labels[0]}, ${labels[1]} +${labels.length - 2}`;
}
let accountDataUnsub = null;
let householdSalaryUnsub = null;
let accountDataDirty = new Set();
let accountDataTimer = null;
let accountDataTimerDueAt = 0;
let accountDataInFlight = false;
let accountDataQueued = false;
let accountDataSyncError = '';
let accountDataSizeWarning = '';
let applyingAccountData = false;
let householdSalaryTimer = null;
let householdSalaryTimerDueAt = 0;
let householdSalaryLastSig = '';
let householdSalaryPending = false;
let householdSalaryInFlight = false;
let householdSalaryRetryCount = 0;
function accountDataMetaKey(uid) { return `economia_account_data_meta_v211:${uid}`; }
function readAccountDataMeta(uid) {
  try { const p = JSON.parse(localStorage.getItem(accountDataMetaKey(uid)) || '{}'); return p && typeof p === 'object' ? p : {}; }
  catch (_) { return {}; }
}
function writeAccountDataMeta(uid, meta) {
  try { localStorage.setItem(accountDataMetaKey(uid), JSON.stringify(meta)); } catch (_) {}
}
function accountHash(str) {
  let h = 0x811c9dc5; const s = String(str || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `${s.length}:${h.toString(16)}`;
}
function adGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
function adSet(key, val) { try { if (val === null || val === undefined || val === '') localStorage.removeItem(key); else localStorage.setItem(key, String(val)); } catch (_) {} }

/* v218: tombstones de sueldos borrados (antes bóveda v207, no está en v196). */
function salaryDeletedKey(uid) { return `economia_salary_deleted_v218:${uid || ''}`; }
function readSalaryDeletedTombstones(uid) {
  try { const p = JSON.parse(localStorage.getItem(salaryDeletedKey(uid)) || '{}'); return p && typeof p === 'object' ? p : {}; }
  catch (_) { return {}; }
}
function writeSalaryDeletedTombstones(uid, deleted) {
  try { localStorage.setItem(salaryDeletedKey(uid), JSON.stringify(deleted || {})); } catch (_) {}
}
/* v218: fusión de perfiles por id, nunca truncar; gana updatedAt mayor. */
function mergeRecoveredSalaryProfiles(base, lists, uid) {
  const deleted = readSalaryDeletedTombstones(uid);
  const byId = new Map();
  const add = list => (Array.isArray(list) ? list : []).forEach(raw => {
    const p = normalizeSalaryProfile(raw, byId.size);
    if (!p || deleted[p.id]) return;
    const prev = byId.get(p.id);
    if (!prev) { byId.set(p.id, p); return; }
    const winner = (Number(p.updatedAt) || 0) >= (Number(prev.updatedAt) || 0) ? p : prev;
    const loser = winner === p ? prev : p;
    // v219: la sincronización Calendario→Sueldo no se pierde en la
    // fusión aunque gane una copia con el ajuste apagado/vacío.
    const wcs = winner.calendarSync, lcs = loser.calendarSync;
    if (lcs && (lcs.enabled || lcs.start || lcs.end)
        && (!wcs || (!wcs.enabled && !wcs.start && !wcs.end))) {
      winner.calendarSync = { enabled: Boolean(lcs.enabled),
        start: String(lcs.start || ''), end: String(lcs.end || '') };
    }
    byId.set(p.id, winner);
  });
  add(base);
  (lists || []).forEach(add);
  const merged = [...byId.values()];
  const primaries = merged.filter(p => p.isPrimary);
  if (primaries.length > 1) {
    primaries.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    primaries.slice(1).forEach(p => { p.isPrimary = false; });
  }
  return merged;
}
/* v218: cortacircuitos de cuota SOLO para accountData/sueldos hogar,
   para no quemar lecturas reintentando (sin tocar el resto v196). */
let accountDataQuotaCooldownUntil = 0;
function firestoreQuotaCoolingDown() { return Date.now() < accountDataQuotaCooldownUntil; }
function noteFirestoreQuotaError(err) {
  if (err && (err.code === 'resource-exhausted' || /resource-exhausted/.test(String(err.message || err)))) {
    accountDataQuotaCooldownUntil = Date.now() + 3600000;
  }
}
function ownSalaryScopeActive() {
  const membership = getMembershipHouseholdCode();
  if (!membership) return true;
  if (cloudState.dataView === 'own' && !isHouseholdOwnerKnown()) return true;
  return isHouseholdOwnerKnown();
}
function collectAssistantSection() {
  const chat = {}, changes = {};
  try {
    Object.keys(localStorage).forEach(k => {
      if (k.startsWith('economia-assistant-chat-v145::')) chat[k] = adGet(k);
      if (k.startsWith('economia-assistant-changes-v157::')) changes[k] = adGet(k);
    });
  } catch (_) {}
  // Tope de tamaño del documento: recortar mensajes viejos por alcance.
  Object.keys(chat).forEach(k => {
    try {
      const p = JSON.parse(chat[k] || '{}');
      if (Array.isArray(p.messages) && p.messages.length > 60) {
        p.messages = p.messages.slice(-60); chat[k] = JSON.stringify(p);
      }
    } catch (_) {}
  });
  return JSON.stringify({ avatar: adGet('economia-assistant-avatar-v142'),
    avatarCustom: adGet('economia-assistant-avatar-custom-v143'),
    bubble: adGet('economia-assistant-bubble-v158'), chat, changes });
}

/* v316: sesiones y dispositivos. El registro privado de la cuenta
   viaja dentro de uiSession (sección ya aceptada por las reglas
   publicadas; una sección nueva sería rechazada) y nunca se
   comparte con el hogar. Al recibir la nube se fusiona siempre,
   incluso si uiSession local es más nueva, para que una copia
   vieja no pierda una revocación ni resucite una sesión cerrada. */
let revokedDeviceSignOutStarted = false;
function deviceIdStorageKey() { return 'economia-device-id-v316'; }
function deviceRegistryStorageKey(uid) { return `economia-devices-v316:${uid || ''}`; }
function newDeviceId() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  } catch (_) {}
  return `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function currentDeviceId() {
  let id = adGet(deviceIdStorageKey()) || '';
  if (!id) { id = newDeviceId(); adSet(deviceIdStorageKey(), id); }
  return id;
}
function readDeviceRegistry(uid) {
  try {
    const parsed = JSON.parse(adGet(deviceRegistryStorageKey(uid)) || '[]');
    return typeof normalizeDeviceRegistry === 'function'
      ? normalizeDeviceRegistry(parsed) : (Array.isArray(parsed) ? parsed : []);
  } catch (_) { return []; }
}
function writeDeviceRegistry(uid, registry) {
  adSet(deviceRegistryStorageKey(uid), JSON.stringify(registry || []));
}
function currentDeviceName() {
  const standalone = Boolean(
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone);
  return typeof deviceDisplayName === 'function'
    ? deviceDisplayName(window.navigator.userAgent, window.navigator.platform, standalone)
    : 'Dispositivo';
}
function registerCurrentDevice(uid) {
  if (!uid || typeof upsertCurrentDevice !== 'function') return;
  const id = currentDeviceId();
  const registry = readDeviceRegistry(uid);
  if (typeof isCurrentDeviceRevoked === 'function'
      && isCurrentDeviceRevoked(registry, id)) {
    signOutRevokedDevice(uid);
    return;
  }
  const now = Date.now();
  const name = currentDeviceName();
  const prev = registry.find(d => d.id === id);
  // No subir uiSession en cada apertura solo por la última vez:
  // se refresca como mucho cada 12 h o si cambia el nombre.
  if (prev && prev.name === name && now - (Number(prev.lastSeen) || 0) < 12 * 3600000) return;
  const next = upsertCurrentDevice(registry, {
    id, name, firstSeen: prev ? prev.firstSeen : now, lastSeen: now
  });
  writeDeviceRegistry(uid, next);
  scheduleAccountDataSync('uiSession');
}
function mergeCloudDevices(uid, cloudDevices) {
  if (!uid || !Array.isArray(cloudDevices)
      || typeof mergeDeviceRegistries !== 'function') return false;
  const local = readDeviceRegistry(uid);
  const merged = mergeDeviceRegistries(local, cloudDevices);
  const changed = JSON.stringify(merged) !== JSON.stringify(local);
  if (changed) writeDeviceRegistry(uid, merged);
  if (typeof isCurrentDeviceRevoked === 'function'
      && isCurrentDeviceRevoked(merged, currentDeviceId())) {
    signOutRevokedDevice(uid);
  }
  return changed;
}
function revokeOtherDevice(deviceId) {
  const uid = cloudState.user && cloudState.user.uid;
  if (!uid || typeof revokeDevice !== 'function') return false;
  const result = revokeDevice(readDeviceRegistry(uid), deviceId, currentDeviceId(), Date.now());
  if (!result.changed) return false;
  writeDeviceRegistry(uid, result.registry);
  scheduleAccountDataSync('uiSession');
  return true;
}
/* Este dispositivo fue revocado desde otro: cerrar la sesión de
   Google y volver a la puerta de acceso. Se rota el id local para
   que, si Julian vuelve a ingresar acá con su cuenta, este
   dispositivo se registre como nuevo y no quede en un bucle de
   cierre; la entrada revocada queda en la lista. */
function signOutRevokedDevice(uid) {
  if (revokedDeviceSignOutStarted) return;
  if (!cloudState.user || cloudState.user.uid !== uid) return;
  revokedDeviceSignOutStarted = true;
  try { showToast('Sesión cerrada desde otro dispositivo.'); } catch (_) {}
  explicitGoogleSignOut = true;
  setAuthHint(false);
  clearCloudListeners();
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    // Rotar el id solo al completar el cierre: si la red falla y
    // la sesión sigue, al reabrir se vuelve a intentar el cierre
    // en vez de registrarse como dispositivo nuevo.
    adSet(deviceIdStorageKey(), newDeviceId());
    try { window.location.reload(); } catch (_) {}
  };
  if (fb.ready && fb.auth && fb.fns && typeof fb.fns.signOut === 'function') {
    Promise.resolve(fb.fns.signOut(fb.auth)).then(finish, finish);
    setTimeout(finish, 2500);
  } else finish();
}
function collectAccountSections(uid) {
  const out = {};
  if (ownSalaryScopeActive()) {
    out.salaryProfiles = JSON.stringify({ profiles: salaryProfiles || [],
      activeId: activeSalaryProfileId || '',
      deleted: readSalaryDeletedTombstones(uid) });
  }
  out.simulator = adGet(getUserStorageKey(KEYS.SIMULATOR, uid)) || adGet(KEYS.SIMULATOR) || '';
  out.tools = adGet(`economia-tools-v187:${uid}`) || '';
  out.templates = adGet('economia-budget-templates-v125') || '';
  out.assistant = collectAssistantSection();
  out.fx = adGet('economia-currency-converter-v1') || '';
  out.visual = adGet('economia-visual-v155') || '';
  out.mosaic = adGet('economia-home-square-v299') === '0' ? '0' : '1';
  out.taxRules = adGet(KEYS.IRPF_RULES) || '';
  out.aiAudit = adGet(getUserStorageKey(KEYS.AI_AUDIT, uid)) || '';
  out.payslipBreakdowns = adGet(getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, uid)) || '';
  out.backupReminder = JSON.stringify({ last: adGet('v123_backup_last') || '',
    snooze: adGet('v123_backup_snooze') || '', first: adGet('v123_first_seen') || '' });
  out.navBadges = adGet('finanzas_nav_badges_seen_v1') || '';
  out.celebrations = adGet('finanzas_celebrations_seen_v1') || '';
  out.hiddenTabs = adGet(hiddenTabsLocalKey(uid)) || '';
  out.dataView = adGet(getUserStorageKey(KEYS.DATA_VIEW_LOCAL, uid)) || '';
  out.householdOptOuts = adGet(householdOptOutKey(uid)) || '';
  out.quickEdit = adGet('economia_home_quick_edit_v199') || '';
  out.targetBudget = adGet(`economia-presupuesto-objetivo-v236:${uid}`) || '';
  out.uiSession = JSON.stringify({ activeTab: uiPrefs.activeTab,
    budgetFocusMonthIdx: uiPrefs.budgetFocusMonthIdx,
    expandedEarningIds: uiPrefs.expandedEarningIds, expandedDebtIds: uiPrefs.expandedDebtIds,
    expandedSavingsIds: uiPrefs.expandedSavingsIds, expandedPayslipIds: uiPrefs.expandedPayslipIds,
    mobileLedgersExpanded: uiPrefs.mobileLedgersExpanded,
    calSyncExpanded: uiPrefs.calSyncExpanded, budgetSortByAmount: uiPrefs.budgetSortByAmount,
    homeSavingsExpanded: uiPrefs.homeSavingsExpanded, homeUpcomingExpanded: uiPrefs.homeUpcomingExpanded,
    calendarUiState: (typeof calendarUiState !== 'undefined' ? calendarUiState : null),
    weatherCity: adGet('economia-weather-city-v251') || '',
    devices: readDeviceRegistry(uid) });
  return out;
}
function mergeSalarySection(localJson, cloudJson, uid) {
  let local = {}, cloud = {};
  try { local = JSON.parse(localJson || '{}'); } catch (_) {}
  try { cloud = JSON.parse(cloudJson || '{}'); } catch (_) {}
  const deleted = { ...(cloud.deleted || {}), ...(local.deleted || {}) };
  Object.keys(deleted).forEach(id => {
    deleted[id] = Math.max(Number(local.deleted?.[id]) || 0, Number(cloud.deleted?.[id]) || 0);
  });
  writeSalaryDeletedTombstones(uid, deleted);
  const base = Array.isArray(local.profiles) && local.profiles.length ? local.profiles : (cloud.profiles || []);
  const merged = mergeRecoveredSalaryProfiles(base, [cloud.profiles || [], local.profiles || []], uid);
  return { profiles: merged, activeId: local.activeId || cloud.activeId || '', deleted };
}
function applyAccountSection(section, json, uid) {
  if (typeof json !== 'string') return;
  applyingAccountData = true;
  try {
    switch (section) {
      case 'salaryProfiles': {
        if (!ownSalaryScopeActive()) return;
        const localJson = JSON.stringify({ profiles: salaryProfiles || [],
          activeId: activeSalaryProfileId || '', deleted: readSalaryDeletedTombstones(uid) });
        const merged = mergeSalarySection(localJson, json, uid);
        if (merged.profiles.length) {
          salaryProfiles = merged.profiles;
          if (merged.activeId && salaryProfiles.some(p => p.id === merged.activeId)) {
            activeSalaryProfileId = merged.activeId;
          }
          ensureSalaryProfilesInitialized();
          syncPrimarySalaryProfileFromFinanceState(false);
          saveSalaryProfilesLocal();
          // v219: con los ajustes ya fusionados, reaplicar Calendario→Sueldo.
          if (typeof applyCalendarSyncToAllProfiles === 'function') {
            applyCalendarSyncToAllProfiles();
          }
        }
        break;
      }
      case 'simulator':
        adSet(getUserStorageKey(KEYS.SIMULATOR, uid), json); adSet(KEYS.SIMULATOR, json);
        try { if (json) simulatorState = normalizeSimulatorState(JSON.parse(json)); } catch (_) {}
        break;
      case 'tools': adSet(`economia-tools-v187:${uid}`, json); break;
      case 'templates': adSet('economia-budget-templates-v125', json); break;
      case 'assistant': {
        const a = JSON.parse(json || '{}');
        adSet('economia-assistant-avatar-v142', a.avatar);
        adSet('economia-assistant-avatar-custom-v143', a.avatarCustom);
        adSet('economia-assistant-bubble-v158', a.bubble);
        Object.entries(a.chat || {}).forEach(([k, v]) => adSet(k, v));
        Object.entries(a.changes || {}).forEach(([k, v]) => adSet(k, v));
        break;
      }
      case 'fx': adSet('economia-currency-converter-v1', json); break;
      case 'visual': adSet('economia-visual-v155', json); break;
      case 'mosaic': adSet('economia-home-square-v299', json === '0' ? '0' : '1'); break;
      case 'taxRules':
        adSet(KEYS.IRPF_RULES, json);
        try { if (json) taxRules = { ...defaultIrpfTaxRules(), ...JSON.parse(json) }; } catch (_) {}
        break;
      case 'aiAudit': adSet(getUserStorageKey(KEYS.AI_AUDIT, uid), json); break;
      case 'payslipBreakdowns':
        adSet(getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, uid), json);
        try { if (json) payslipBreakdowns = JSON.parse(json) || {}; } catch (_) {}
        break;
      case 'backupReminder': {
        const b = JSON.parse(json || '{}');
        adSet('v123_backup_last', b.last); adSet('v123_backup_snooze', b.snooze);
        adSet('v123_first_seen', b.first);
        break;
      }
      case 'navBadges': adSet('finanzas_nav_badges_seen_v1', json); break;
      case 'celebrations': adSet('finanzas_celebrations_seen_v1', json); break;
      case 'hiddenTabs':
        adSet(hiddenTabsLocalKey(uid), json);
        applyLocalHiddenTabs(uid);
        break;
      case 'dataView': adSet(getUserStorageKey(KEYS.DATA_VIEW_LOCAL, uid), json); break;
      case 'householdOptOuts': adSet(householdOptOutKey(uid), json); break;
      case 'quickEdit': adSet('economia_home_quick_edit_v199', json); break;
      case 'targetBudget': adSet(`economia-presupuesto-objetivo-v236:${uid}`, json); break;
      case 'uiSession': {
        const s = JSON.parse(json || '{}');
        ['budgetFocusMonthIdx','expandedEarningIds','expandedDebtIds','expandedSavingsIds',
         'expandedPayslipIds','mobileLedgersExpanded','calSyncExpanded','budgetSortByAmount',
         'homeSavingsExpanded','homeUpcomingExpanded'].forEach(k => {
          if (s[k] !== undefined) uiPrefs[k] = s[k];
        });
        if (s.calendarUiState && typeof calendarUiState !== 'undefined') {
          try { Object.assign(calendarUiState, s.calendarUiState); } catch (_) {}
        }
        // v251: ciudad del clima de la cuenta (viaja en uiSession).
        if (typeof s.weatherCity === 'string' && s.weatherCity) {
          adSet('economia-weather-city-v251', s.weatherCity);
          try { window.dispatchEvent(new CustomEvent('economia-weather-city')); } catch (_) {}
        }
        // v316: fusionar dispositivos aunque el resto de uiSession
        // no se aplique; una revocación nunca se pierde.
        if (Array.isArray(s.devices)) mergeCloudDevices(uid, s.devices);
        saveUiPrefs(true);
        break;
      }
    }
  } catch (err) { console.warn('accountData apply', section, err?.message || err); }
  finally { applyingAccountData = false; }
}
function scheduleAccountDataSync(section) {
  if (applyingAccountData || !cloudState.user) return;
  if (section) {
    accountDataDirty.add(section);
    const uid = cloudState.user.uid;
    if (uid && ACCOUNT_DATA_SECTIONS.includes(section)) {
      const meta = readAccountDataMeta(uid);
      const rec = meta[section] || {};
      meta[section] = {
        ...rec,
        at: Math.max(Date.now(), Number(rec.at) || 0),
        pending: true
      };
      writeAccountDataMeta(uid, meta);
    }
  }
  if (accountDataInFlight) { accountDataQueued = true; return; }
  clearTimeout(accountDataTimer);
  accountDataTimerDueAt = Date.now() + 2500;
  accountDataTimer = setTimeout(flushAccountDataSync, 2500);
}
async function flushAccountDataSync() {
  const user = cloudState.user;
  if (!user || !fb.ready || !fb.db) return;
  if (accountDataInFlight) { accountDataQueued = true; return; }
  if (firestoreQuotaCoolingDown(user.uid)) {
    const remainingMs = Math.max(1000, accountDataQuotaCooldownUntil - Date.now());
    cloudState.status = 'error';
    cloudState.error = `Cuota agotada (reintenta en ${Math.max(1, Math.ceil(remainingMs / 60000))} min)`;
    clearTimeout(accountDataTimer);
    accountDataTimerDueAt = Date.now() + remainingMs;
    accountDataTimer = setTimeout(flushAccountDataSync, remainingMs);
    try { renderAuthAndSyncUI(); } catch (_) {}
    return;
  }
  const uid = user.uid;
  const sections = collectAccountSections(uid);
  const meta = readAccountDataMeta(uid);
  const payloadSections = {}, payloadTimes = {};
  const now = Date.now();
  let metaCleared = false;
  ACCOUNT_DATA_SECTIONS.forEach(sec => {
    if (!(sec in sections)) return;
    const hash = accountHash(sections[sec]);
    const rec = meta[sec] || {};
    if (accountDataDirty.has(sec) || rec.pending || rec.syncedHash !== hash) {
      if (rec.syncedHash === hash && !accountDataDirty.has(sec)) {
        delete meta[sec].pending;
        metaCleared = true;
      } else {
        payloadSections[sec] = sections[sec];
        payloadTimes[sec] = Math.max(now, Number(rec.at) || 0);
        meta[sec] = { hash, at: payloadTimes[sec], syncedHash: rec.syncedHash || '', pending: true };
      }
    }
  });
  const sizeCheck = filterAccountDataSectionsBySize(payloadSections);
  accountDataSizeWarning = sizeCheck.oversized.map(item =>
    `${item.section} excede ${Math.round(item.limit / 1000)} KB (${(item.size / 1000).toFixed(1)} KB)`
  ).join('; ');
  sizeCheck.oversized.forEach(item => {
    delete payloadSections[item.section];
    delete payloadTimes[item.section];
    console.warn('accountData sección omitida por tamaño:', item.section, item.size, 'caracteres; límite', item.limit);
  });
  if (!Object.keys(payloadSections).length) {
    if (accountDataSizeWarning) {
      accountDataSyncError = accountDataSizeWarning;
      cloudState.status = 'error';
      cloudState.error = `accountData: ${accountDataSizeWarning}`;
    } else {
      accountDataDirty.clear();
      Object.keys(meta).forEach(sec => {
        if (meta[sec] && meta[sec].pending) {
          delete meta[sec].pending;
          metaCleared = true;
        }
      });
      if (metaCleared) writeAccountDataMeta(uid, meta);
      accountDataSyncError = '';
      if (cloudState.error && String(cloudState.error).startsWith('accountData:')) {
        cloudState.error = '';
        if (cloudState.status === 'error') cloudState.status = 'synced';
      }
    }
    try { renderAuthAndSyncUI(); } catch (_) {}
    return;
  }
  writeAccountDataMeta(uid, meta);
  accountDataInFlight = true;
  let accountDataFlushSucceeded = false;
  try {
    const fns = fb.fns;
    await fns.setDoc(fns.doc(fb.db, 'users', uid, 'profile', 'accountData'), {
      userId: uid, sections: payloadSections, sectionUpdatedAt: payloadTimes,
      updatedAt: fns.serverTimestamp()
    }, { merge: true });
    const meta2 = readAccountDataMeta(uid);
    Object.keys(payloadSections).forEach(sec => {
      if (meta2[sec] && meta2[sec].hash === accountHash(payloadSections[sec])) {
        meta2[sec].syncedHash = meta2[sec].hash;
        delete meta2[sec].pending;
      }
      accountDataDirty.delete(sec);
    });
    writeAccountDataMeta(uid, meta2);
    accountDataFlushSucceeded = true;
    accountDataSyncError = accountDataSizeWarning || '';
    if (accountDataSizeWarning) {
      cloudState.status = 'error';
      cloudState.error = `accountData: ${accountDataSizeWarning}`;
    } else if (cloudState.error && String(cloudState.error).startsWith('accountData:')) {
      cloudState.error = '';
      if (cloudState.status === 'error') cloudState.status = 'synced';
    }
  } catch (err) {
    noteFirestoreQuotaError(err, uid);
    const code = String(err?.code || '');
    const message = String(err?.message || '');
    const isQuota = code.includes('resource-exhausted') || /resource-exhausted|quota/i.test(message);
    if (isQuota) {
      const remainingMs = Math.max(1, accountDataQuotaCooldownUntil - Date.now());
      accountDataSyncError = `Cuota agotada (reintenta en ${Math.max(1, Math.ceil(remainingMs / 60000))} min)`;
      clearTimeout(accountDataTimer);
      accountDataTimerDueAt = Date.now() + remainingMs;
      accountDataTimer = setTimeout(flushAccountDataSync, remainingMs);
    } else if (code === 'permission-denied') {
      const attempted = Object.entries(payloadSections).map(([section, value]) =>
        `${section}=${(String(value ?? '').length / 1000).toFixed(1)} KB`
      );
      accountDataSyncError = 'Permiso denegado: revisa y publica firestore.rules en Firebase Console.';
      console.error('accountData permission-denied; revisar/publicar firestore.rules. Secciones intentadas:', attempted);
      clearTimeout(accountDataTimer);
      accountDataTimerDueAt = Date.now() + 600000;
      accountDataTimer = setTimeout(flushAccountDataSync, 600000);
    } else {
      accountDataSyncError = 'Error al subir';
      clearTimeout(accountDataTimer);
      accountDataTimerDueAt = Date.now() + 600000;
      accountDataTimer = setTimeout(flushAccountDataSync, 600000);
    }
    cloudState.status = 'error';
    cloudState.error = `accountData: ${accountDataSyncError}${code ? ` · ${code}` : message ? ` · ${message}` : ''}`;
    console.warn('accountData sync pendiente:', code || err);
  } finally {
    accountDataInFlight = false;
    try { renderAuthAndSyncUI(); } catch (_) {}
    const queued = accountDataQueued;
    accountDataQueued = false;
    if (queued && accountDataFlushSucceeded && cloudState.user?.uid === uid && fb.ready && fb.db) {
      clearTimeout(accountDataTimer);
      accountDataTimerDueAt = Date.now() + 250;
      accountDataTimer = setTimeout(flushAccountDataSync, 250);
    }
  }
}
function attachAccountDataListener(user) {
  if (accountDataUnsub) { try { accountDataUnsub(); } catch (_) {} accountDataUnsub = null; }
  if (!fb.ready || !fb.db || !user) return;
  const fns = fb.fns, uid = user.uid;
  registerCurrentDevice(uid);
  accountDataUnsub = fns.onSnapshot(fns.doc(fb.db, 'users', uid, 'profile', 'accountData'), snap => {
    if (!cloudState.user || cloudState.user.uid !== uid) return;
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    if (!snap.exists()) { if (!snap.metadata?.fromCache) scheduleAccountDataSync(); return; } // v314: no sembrar desde caché
    const data = snap.data() || {};
    const cloudSections = data.sections || {}, cloudTimes = data.sectionUpdatedAt || {};
    const meta = readAccountDataMeta(uid);
    let applied = false, needUpload = false;
    ACCOUNT_DATA_SECTIONS.forEach(sec => {
      if (!(sec in cloudSections)) {
        if (sec !== 'salaryProfiles' || ownSalaryScopeActive()) needUpload = true;
        return;
      }
      const cloudJson = String(cloudSections[sec] ?? '');
      const cloudAt = Number(cloudTimes[sec]) || 0;
      const rec = meta[sec] || {};
      const localDirty = accountDataDirty.has(sec)
        || Boolean(rec.pending)
        || (rec.hash && rec.syncedHash && rec.hash !== rec.syncedHash);
      // v228: el mes de presupuesto recién tocado no lo pisa una foto
      // vieja de uiSession; si no, Inicio volvía al mes principal.
      // v237: igual con targetBudget: aplicar el eco propio repintaba
      // Presupuesto, robaba el foco (teclado que salta) y el valor que
      // Julian estaba borrando volvía como 0.
      // v239: igual con tools: una foto vieja de la nube (sin
      // jubilación/antigüedad, o con la fecha de nacimiento vacía)
      // pisaba lo recién cargado en Simulador y repintaba la pestaña,
      // así que la fecha de nacimiento no quedaba cargada.
      if ((sec === 'uiSession' || sec === 'targetBudget' || sec === 'tools') && localDirty) {
        // v316: aunque uiSession local sea más nueva y no se aplique,
        // el registro de dispositivos de la nube se fusiona igual:
        // así una revocación hecha en otro dispositivo llega acá y
        // la subida local ya sale fusionada, sin pisarla.
        if (sec === 'uiSession') {
          try { mergeCloudDevices(uid, JSON.parse(cloudJson || '{}').devices); } catch (_) {}
        }
        needUpload = true; return;
      }
      // v236: una nube vacía no borra un Presupuesto objetivo local.
      if (sec === 'targetBudget' && !cloudJson && adGet(`economia-presupuesto-objetivo-v236:${uid}`)) {
        needUpload = true; return;
      }
      // v294: ninguna sección accountData vacía pisa contenido local.
      const localSections = collectAccountSections(uid);
      if (sec in localSections
          && guardEmptyCloudAccountSection(sec, cloudJson, localSections[sec], uid)) {
        accountDataDirty.add(sec);
        needUpload = true; return;
      }
      if (localDirty && (Number(rec.at) || 0) > cloudAt) { needUpload = true; return; }
      if (rec.syncedHash === accountHash(cloudJson)) return; // eco propio
      if (sec === 'salaryProfiles' || cloudAt >= (Number(rec.at) || 0) || !rec.at) {
        applyAccountSection(sec, cloudJson, uid);
        accountDataDirty.delete(sec);
        meta[sec] = { hash: accountHash(cloudJson), at: cloudAt, syncedHash: accountHash(cloudJson) };
        applied = true;
      } else needUpload = true;
    });
    writeAccountDataMeta(uid, meta);
    if (applied && typeof renderActiveTab === 'function') {
      renderFromCloudSafely(() => renderActiveTab());
    }
    if (needUpload) scheduleAccountDataSync();
    try { renderAuthAndSyncUI(); } catch (_) {}
  }, err => {
    console.warn('accountData listener:', err?.code || err);
    noteFirestoreQuotaError(err, uid);
  });
}
/* Sueldos secundarios del hogar: solo detalle de sueldo. */
function householdSalaryEditable() {
  const code = getMembershipHouseholdCode();
  if (!code || cloudState.dataView === 'own') return false;
  if (isHouseholdOwnerKnown()) return true;
  return cloudState.householdRole === 'editor'
    && getMembershipShareLevels().salary === 'detail';
}
function scheduleHouseholdSalarySync() {
  if (applyingAccountData || !householdSalaryEditable()) return;
  householdSalaryPending = true;
  clearTimeout(householdSalaryTimer);
  householdSalaryTimerDueAt = Date.now() + 2500;
  householdSalaryTimer = setTimeout(flushHouseholdSalarySync, 2500);
}
async function flushHouseholdSalarySync() {
  if (householdSalaryInFlight) { householdSalaryPending = true; return; }
  clearTimeout(householdSalaryTimer);
  householdSalaryTimer = null;
  householdSalaryTimerDueAt = 0;
  const user = cloudState.user, code = getMembershipHouseholdCode();
  if (!user || !code || !fb.ready || !fb.db || !householdSalaryEditable()) {
    householdSalaryPending = false;
    try { renderAuthAndSyncUI(); } catch (_) {}
    return;
  }
  if (firestoreQuotaCoolingDown(user.uid)) {
    householdSalaryPending = true;
    householdSalaryTimerDueAt = Date.now() + 60000;
    householdSalaryTimer = setTimeout(flushHouseholdSalarySync, 60000);
    return;
  }
  const dataJson = JSON.stringify({ profiles: salaryProfiles || [],
    deleted: readSalaryDeletedTombstones(user.uid) });
  const sig = `${code}|${accountHash(dataJson)}`;
  if (sig === householdSalaryLastSig) {
    householdSalaryPending = false;
    try { renderAuthAndSyncUI(); } catch (_) {}
    return;
  }
  householdSalaryInFlight = true;
  try {
    const fns = fb.fns;
    await fns.setDoc(fns.doc(fb.db, 'households', code, 'salaryProfiles', 'main'), {
      userId: user.uid, updatedBy: user.uid, dataJson,
      updatedAtMs: Date.now(), updatedAt: fns.serverTimestamp()
    }, { merge: true });
    householdSalaryLastSig = sig;
    householdSalaryPending = false;
    householdSalaryRetryCount = 0;
  } catch (err) {
    householdSalaryPending = true;
    noteFirestoreQuotaError(err, user.uid);
    console.warn('salaryProfiles hogar pendiente:', err?.code || err);
    // v314: reintento con backoff; antes quedaba pendiente sin timer.
    householdSalaryRetryCount = Math.min(householdSalaryRetryCount + 1, 8);
    const backoffMs = Math.min(60000, 2000 * Math.pow(2, householdSalaryRetryCount - 1));
    clearTimeout(householdSalaryTimer);
    householdSalaryTimerDueAt = Date.now() + backoffMs;
    householdSalaryTimer = setTimeout(flushHouseholdSalarySync, backoffMs);
  } finally {
    householdSalaryInFlight = false;
  }
  try { renderAuthAndSyncUI(); } catch (_) {}
}
function attachHouseholdSalaryListener(user, membershipCode) {
  if (householdSalaryUnsub) { try { householdSalaryUnsub(); } catch (_) {} householdSalaryUnsub = null; }
  if (!fb.ready || !fb.db || !user || !membershipCode) return;
  const canRead = isHouseholdOwnerKnown()
    || getMembershipShareLevels().salary === 'detail';
  if (!canRead || cloudState.dataView === 'own') return; // solo-total: ni leer
  const fns = fb.fns, uid = user.uid;
  householdSalaryUnsub = fns.onSnapshot(
    fns.doc(fb.db, 'households', membershipCode, 'salaryProfiles', 'main'), snap => {
      if (!cloudState.user || cloudState.user.uid !== uid
          || getMembershipHouseholdCode() !== membershipCode) return;
      if (!snap.exists()) { if (!snap.metadata?.fromCache) scheduleHouseholdSalarySync(); return; } // v314: no sembrar desde caché
      const data = snap.data() || {};
      const cloudJson = String(data.dataJson || '');
      if (!cloudJson) return;
      // v294: sueldos del hogar vacíos no pisan perfiles locales.
      const localSalaryJson = JSON.stringify({ profiles: salaryProfiles || [],
        activeId: activeSalaryProfileId || '',
        deleted: readSalaryDeletedTombstones(uid) });
      if (guardEmptyCloudAccountSection('householdSalaryProfiles', cloudJson, localSalaryJson, uid)) {
        if (householdSalaryEditable()) scheduleHouseholdSalarySync();
        return;
      }
      const localJson = JSON.stringify({ profiles: salaryProfiles || [],
        activeId: activeSalaryProfileId || '',
        deleted: readSalaryDeletedTombstones(uid) });
      const merged = mergeSalarySection(localJson, cloudJson, uid);
      const before = accountHash(JSON.stringify(salaryProfiles || []));
      if (merged.profiles.length) {
        applyingAccountData = true;
        salaryProfiles = merged.profiles;
        ensureSalaryProfilesInitialized();
        syncPrimarySalaryProfileFromFinanceState(false);
        saveSalaryProfilesLocal();
        applyingAccountData = false;
        if (typeof applyCalendarSyncToAllProfiles === 'function') {
          applyCalendarSyncToAllProfiles();
        }
      }
      householdSalaryLastSig = `${membershipCode}|${accountHash(JSON.stringify({
        profiles: salaryProfiles || [], deleted: merged.deleted }))}`;
      // v314: si la fusión difiere de la nube, republicarla; antes la
      // firma fusionada tapaba el pendiente y nunca subía.
      const mergedJson = JSON.stringify({ profiles: salaryProfiles || [], deleted: merged.deleted });
      if (accountHash(mergedJson) !== accountHash(cloudJson) && householdSalaryEditable()) {
        householdSalaryLastSig = '';
        scheduleHouseholdSalarySync();
      }
      if (accountHash(JSON.stringify(salaryProfiles || [])) !== before
          && typeof renderActiveTab === 'function') {
        renderFromCloudSafely(() => renderActiveTab());
      }
    }, err => {
      console.warn('salaryProfiles hogar listener:', err?.code || err);
      noteFirestoreQuotaError(err, uid);
    });
}


function readStoredDataView(userId, membershipCode) {
  if (!userId || !membershipCode) return 'shared';
  try {
    const parsed = JSON.parse(localStorage.getItem(getUserStorageKey(KEYS.DATA_VIEW_LOCAL, userId)) || 'null');
    if (parsed && parsed.code === membershipCode && parsed.view === 'own') return 'own';
  } catch (_) {}
  return 'shared';
}
function rememberDataView(userId, view, membershipCode) {
  if (!userId) return;
  try {
    if (view === 'own' && membershipCode) {
      localStorage.setItem(getUserStorageKey(KEYS.DATA_VIEW_LOCAL, userId),
        JSON.stringify({ view: 'own', code: membershipCode, at: Date.now() }));
    } else {
      localStorage.removeItem(getUserStorageKey(KEYS.DATA_VIEW_LOCAL, userId));
    }
  } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('dataView');
}
function applyEffectiveDataScope() {
  const membership = getMembershipHouseholdCode();
  if (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()) {
    cloudState.dataView = 'shared';
  }
  if (cloudState.dataView === 'own' && membership) {
    cloudState.householdCode = '';
    cloudState.sharedSections = noSharedSections();
    cloudState.shareLevels = noShareLevels();
  } else {
    cloudState.dataView = 'shared';
    cloudState.householdCode = membership;
    cloudState.membershipSharedSections = shareLevelsToSections(getMembershipShareLevels());
    cloudState.sharedSections = getMembershipSharedSections();
    cloudState.shareLevels = getMembershipShareLevels();
  }
}
function dataViewScopeKey(view, membershipCode) {
  return view === 'own' ? 'own' : `household:${membershipCode}`;
}
function scopeCacheStorageKey(userId, view, membershipCode) {
  // Lote B: clave estable por alcance (sin firma de niveles). Los
  // niveles con los que se escribió van DENTRO de la caché y cada
  // sección se restaura según su nivel: cambiar una pestaña ya no
  // invalida (ni resetea) las demás. Propio: única por cuenta.
  return `${getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId)}_${dataViewScopeKey(view, membershipCode).replace(/[^A-Za-z0-9_-]/g, '_')}`;
}
/* SHARE_LEVEL_RANK se define una sola vez en core.js: redeclararlo acá
   era un SyntaxError que impedía ejecutar TODO storage-sync.js (sin
   handleGoogleSignIn ni diagnóstico en la puerta). */
function shareLevelsFromSignature(sig) {
  const out = {};
  SHAREABLE_TABS.forEach((t, i) => {
    const c = String(sig || '')[i];
    out[t.key] = c === 'd' ? 'detail' : (c === 's' ? 'summary' : 'none');
  });
  return out;
}
function clearScopeCaches(userId, membershipCode) {
  // Lote B: salir/revocar borra solo la caché compartida de ese hogar;
  // la Propio (única por cuenta) se conserva siempre.
  if (!userId) return;
  try {
    const prefix = getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId);
    Object.keys(localStorage)
      .filter(k => k.startsWith(prefix) && !k.startsWith(`${prefix}_own`))
      .filter(k => !membershipCode || k.includes(`_household_${membershipCode}`) || k.includes('_shared_'))
      .forEach(k => localStorage.removeItem(k));
  } catch (_) {}
}
/* Caché local por alcance: al cambiar de vista, el snapshot del otro
   alcance pisa las listas globales. Sin caché, un pendiente sin confirmar
   perdería su contenido y, si el documento destino no existe en la nube,
   la siembra inicial copiaría datos del otro alcance (mezcla). Solo se
   restaura/resetea lo que cambia de alcance: las secciones no compartidas
   ya son propias en ambas vistas y no deben revertirse. */
function cacheCurrentScopeState(view, membershipCode) {
  const userId = cloudState.user && cloudState.user.uid;
  if (!userId || !membershipCode) return false;
  try {
    const primary = (salaryProfiles || []).find(x => x.isPrimary) || null;
    localStorage.setItem(scopeCacheStorageKey(userId, view, membershipCode), JSON.stringify({
      at: Date.now(),
      // Lote B: niveles con los que se escribió + perfiles secundarios
      // de sueldo de ESTE alcance (antes viajaban entre alcances).
      levels: view === 'own' ? detailShareLevels() : getMembershipShareLevels(),
      salaryProfiles: clone(salaryProfiles || []),
      financeState: clone(financeState),
      baseRaw: localStorage.getItem(KEYS.BASE) || null,
      primarySalary: primary ? clone(primary) : null,
      activeSalaryProfileId: activeSalaryProfileId || null,
      payslips: clone(payslips || []),
      // v179: en solo-total no cachear detalle de nóminas/calendario.
      payslipBreakdowns: (view !== 'own' && getMembershipShareLevels().payslips === 'summary')
        ? {} : clone(payslipBreakdowns || {}),
      debts: clone(debts || []),
      savingsGoals: clone(savingsGoals || []),
      calendarState: (view !== 'own' && getMembershipShareLevels().calendar === 'summary')
        ? null : clone(calendarState || null),
      supermarketsState: (view !== 'own' && getMembershipShareLevels().supermarkets === 'summary')
        ? null : clone(supermarketsState || null),
      latestFinanceSaveRev, syncedFinanceSaveRev,
      latestBaseSaveRev, syncedBaseSaveRev,
      financeCloudErrorPermanent, lastFinanceCloudErrorAt
    }));
    return true;
  } catch (_) { return false; }
}
/* Lote B: antes de entrar a un hogar, la caché Propio (única por
   cuenta) guarda el estado propio actual. En vista Compartido el
   estado en pantalla no es propio: no se cachea como Propio. */
function cacheOwnScopeBeforeEnter(membershipCode) {
  if (!cloudState.user || !membershipCode) return false;
  if (getMembershipHouseholdCode() && cloudState.dataView !== 'own') return false;
  return cacheCurrentScopeState('own', membershipCode);
}
function pruneOldSharedScopeCaches(userId, membershipCode) {
  if (!userId || !membershipCode) return;
  try {
    // Lote B: conservar clave estable compartida + Propio; podar las
    // legadas con firma de niveles de este hogar (ya migradas al leer).
    const keep = new Set([
      scopeCacheStorageKey(userId, 'shared', membershipCode),
      scopeCacheStorageKey(userId, 'own', membershipCode)
    ]);
    const prefix = getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId);
    Object.keys(localStorage)
      .filter(k => k.startsWith(prefix) && !keep.has(k)
        && (k.includes(`_household_${membershipCode}_`) || k.includes('_shared_')))
      .forEach(k => localStorage.removeItem(k));
  } catch (_) {}
}
function readScopeCache(view, membershipCode) {
  const userId = cloudState.user && cloudState.user.uid;
  if (!userId || !membershipCode) return null;
  try {
    const key = scopeCacheStorageKey(userId, view, membershipCode);
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    if (parsed && typeof parsed === 'object') return parsed;
    // Migración legada: claves con firma de niveles (_household_CODE_sig
    // o _own_own). Se toma la más reciente, se le asignan los niveles de
    // su firma y se reescribe en la clave estable sin tocar el contenido:
    // las secciones sin cambio de nivel se preservan tal cual.
    const prefix = getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId);
    const legacyPrefix = view === 'own' ? `${prefix}_own_` : `${prefix}_household_${membershipCode}_`;
    let best = null;
    Object.keys(localStorage).filter(k => k.startsWith(legacyPrefix)).forEach(k => {
      try {
        const cand = JSON.parse(localStorage.getItem(k) || 'null');
        if (!cand || typeof cand !== 'object') return;
        if (!best || (Number(cand.at) || 0) > (Number(best.cache.at) || 0)) {
          best = { cache: cand, sig: k.slice(legacyPrefix.length) };
        }
      } catch (_) {}
    });
    if (!best) return null;
    if (!best.cache.levels) {
      best.cache.levels = view === 'own' ? detailShareLevels() : shareLevelsFromSignature(best.sig);
    }
    try { localStorage.setItem(key, JSON.stringify(best.cache)); } catch (_) {}
    return best.cache;
  } catch (_) { return null; }
}
function scopeCacheLevels(cache, view) {
  if (view === 'own') return detailShareLevels();
  return normalizeShareLevels(cache && cache.levels);
}
// Lote B: finance restaurado vacío por cache miss (o subida de nivel
// sin detalle en caché) no se sube nunca: el flush espera el snapshot
// de ese alcance y el pendiente viejo se descarta al llegar.
let financeCacheMissScope = '';
function financeScopeKeyForView(view, membershipCode) {
  const uid = cloudState.user && cloudState.user.uid;
  return view === 'own' ? `users:${uid}` : `households:${membershipCode}`;
}
function applyFinanceHalf(state, source, half) {
  if (!source) return state;
  if (half === 'salary') {
    state.incomeMode = source.incomeMode;
    state.baremoGeneral = source.baremoGeneral;
    state.earnings = clone(source.earnings || []);
    state.deductions = clone(source.deductions || []);
    state.partnerSalaries = clone(source.partnerSalaries || []);
  } else {
    state.months = clone(source.months || state.months);
    state.categories = clone(source.categories || []);
    state.monthNotes = clone(source.monthNotes || []);
    state.monthSalaryProfileIds = clone(source.monthSalaryProfileIds || []);
  }
  return state;
}
function restoreSalaryProfilesFromCache(cache, salaryDetailScope) {
  ensureSalaryProfilesInitialized();
  // v219: ajustes Calendario→Sueldo vigentes, por si la caché trae
  // perfiles con la sincronización apagada/vacía.
  const prevCalSyncById = new Map((salaryProfiles || [])
    .filter(p => p && p.calendarSync
      && (p.calendarSync.enabled || p.calendarSync.start || p.calendarSync.end))
    .map(p => [p.id, { ...p.calendarSync }]));
  if (salaryDetailScope && cache && Array.isArray(cache.salaryProfiles) && cache.salaryProfiles.length) {
    // Perfiles secundarios de este alcance.
    salaryProfiles = cache.salaryProfiles.map((x, i) => normalizeSalaryProfile(x, i)).filter(Boolean);
    ensureSalaryProfilesInitialized();
  } else {
    const primaryIdx = salaryProfiles.findIndex(x => x.isPrimary);
    if (cache && cache.primarySalary) {
      const restored = normalizeSalaryProfile({ ...cache.primarySalary, isPrimary: true }, 0);
      if (restored && primaryIdx >= 0) salaryProfiles[primaryIdx] = restored;
    } else if (primaryIdx >= 0) {
      salaryProfiles[primaryIdx] = {
        ...salaryProfiles[primaryIdx],
        ...createEmptySalarySlice(),
        isPrimary: true,
        updatedAt: Date.now()
      };
    }
    if (salaryDetailScope) {
      // Sin secundarios en la caché de este alcance, los de memoria son
      // del alcance anterior: no viajan.
      const primary = salaryProfiles.find(x => x.isPrimary) || salaryProfiles[0];
      salaryProfiles = primary ? [primary] : salaryProfiles;
    }
    ensureSalaryProfilesInitialized();
  }
  salaryProfiles.forEach(p => {
    const prevCs = prevCalSyncById.get(p.id);
    if (prevCs && (!p.calendarSync
        || (!p.calendarSync.enabled && !p.calendarSync.start && !p.calendarSync.end))) {
      p.calendarSync = prevCs;
    }
  });
  const primary = salaryProfiles.find(x => x.isPrimary);
  activeSalaryProfileId = (cache && cache.activeSalaryProfileId
    && salaryProfiles.some(x => x.id === cache.activeSalaryProfileId))
    ? cache.activeSalaryProfileId
    : (primary ? primary.id : activeSalaryProfileId);
  saveSalaryProfilesLocal();
}
function restoreScopeState(view, membershipCode) {
  const shared = getMembershipSharedSections();
  const lv = getMembershipShareLevels();
  const cache = readScopeCache(view, membershipCode);
  const cachedLv = scopeCacheLevels(cache, view);
  const targetLv = view === 'own' ? detailShareLevels() : lv;
  // Sección usable si la caché se escribió con nivel >= destino. Una
  // subida (summary/none -> detail) no tiene detalle en caché: se
  // resetea SOLO esa sección y el snapshot la rellena. Las secciones
  // sin cambio se preservan aunque otra pestaña haya cambiado.
  const detailUsable = tab => Boolean(cache)
    && SHARE_LEVEL_RANK[cachedLv[tab]] >= SHARE_LEVEL_RANK.detail;
  if (shared.finance) {
    let financeMiss = false;
    let nextFinance = cache && cache.financeState
      ? normalizeFinanceState(cache.financeState)
      : originalFinanceState();
    if (view !== 'own') {
      const ownCache = readScopeCache('own', membershipCode);
      const ownFinance = ownCache && ownCache.financeState
        ? normalizeFinanceState(ownCache.financeState) : null;
      ['salary', 'budget'].forEach(half => {
        const cached = cachedLv[half];
        const target = targetLv[half];
        if (target === 'detail' && cached !== 'detail') {
          // Subida sin detalle en caché: mitad vacía hasta el snapshot.
          applyFinanceHalf(nextFinance, originalFinanceState(), half);
          financeMiss = true;
        } else if (target === 'summary' && cached === 'detail') {
          // Bajada a solo total: filtrar, nunca mostrar el detalle.
          nextFinance = filteredFinanceState(nextFinance,
            half === 'salary' ? 'summary' : 'detail',
            half === 'budget' ? 'summary' : 'detail');
        } else if (target === 'none' && cached !== 'none') {
          // Bajada a no compartir: vuelve lo propio o vacío.
          applyFinanceHalf(nextFinance, ownFinance || originalFinanceState(), half);
        }
      });
      if (!cache && (targetLv.salary === 'detail' || targetLv.budget === 'detail')) {
        financeMiss = true;
      }
    } else if (!cache || !cache.financeState) {
      financeMiss = true;
    }
    financeState = nextFinance;
    financeCacheMissScope = financeMiss
      ? financeScopeKeyForView(view, membershipCode) : '';
    try {
      if (cache && cache.baseRaw && !financeMiss) localStorage.setItem(KEYS.BASE, cache.baseRaw);
      else if (!cache || financeMiss) localStorage.removeItem(KEYS.BASE);
    } catch (_) {}
    restoreSalaryProfilesFromCache(cache,
      view === 'own' || targetLv.salary === 'detail');
    saveLocalFinanceState();
    const userId = cloudState.user.uid;
    const pendingCurrent = readPendingFinanceSync(userId, view === 'own' ? '' : membershipCode,
      view === 'own' ? noSharedSections() : shared, 'current');
    const pendingBase = readPendingFinanceSync(userId, view === 'own' ? '' : membershipCode,
      view === 'own' ? noSharedSections() : shared, 'base');
    latestFinanceSaveRev = Math.max(Number(cache?.latestFinanceSaveRev) || 0, pendingCurrent?.rev || 0);
    syncedFinanceSaveRev = pendingCurrent ? Math.min(Number(cache?.syncedFinanceSaveRev) || 0, latestFinanceSaveRev)
      : latestFinanceSaveRev;
    latestBaseSaveRev = Math.max(Number(cache?.latestBaseSaveRev) || 0, pendingBase?.rev || 0);
    syncedBaseSaveRev = pendingBase ? Math.min(Number(cache?.syncedBaseSaveRev) || 0, latestBaseSaveRev)
      : latestBaseSaveRev;
    financeCloudErrorPermanent = Boolean(cache && cache.financeCloudErrorPermanent && pendingCurrent);
    lastFinanceCloudErrorAt = financeCloudErrorPermanent ? (Number(cache.lastFinanceCloudErrorAt) || 0) : 0;
  }
  if (shared.payslips) {
    payslips = (view !== 'own' && lv.payslips === 'summary') || !detailUsable('payslips')
      || !Array.isArray(cache.payslips) ? [] : cache.payslips;
    payslipBreakdowns = (view !== 'own' && lv.payslips === 'summary') || !detailUsable('payslips')
      ? {}
      : (cache.payslipBreakdowns && typeof cache.payslipBreakdowns === 'object'
        ? cache.payslipBreakdowns : {});
    savePayslips({ fromCloud: true });
    savePayslipBreakdowns({ fromCloud: true });
  }
  if (shared.debts) {
    debts = (view !== 'own' && lv.debts === 'summary') || !detailUsable('debts')
      || !Array.isArray(cache.debts) ? [] : cache.debts.map(normalizeDebt);
    saveDebts({ fromCloud: true });
  }
  if (shared.savings) {
    savingsGoals = (view !== 'own' && lv.savings === 'summary') || !detailUsable('savings')
      || !Array.isArray(cache.savingsGoals) ? [] : cache.savingsGoals.map(normalizeSavingsGoal);
    saveSavingsGoals({ fromCloud: true });
  }
  if (lv.calendar !== 'none' || view === 'own') {
    if (view !== 'own' && lv.calendar === 'summary') {
      calendarState = defaultCalendarState();
    } else if (detailUsable('calendar') && cache.calendarState) {
      calendarState = normalizeCalendarState(cache.calendarState);
    } else if (view === 'own' && cache && cache.calendarState) {
      calendarState = normalizeCalendarState(cache.calendarState);
    } else if (view === 'own') {
      try {
        const rawCal = localStorage.getItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid));
        if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
        else calendarState = defaultCalendarState();
      } catch (_) { calendarState = defaultCalendarState(); }
    } else if (lv.calendar !== 'none') {
      calendarState = defaultCalendarState();
    }
    if (view === 'own' || lv.calendar === 'none'
        || (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())) {
      try { localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), JSON.stringify(calendarState)); } catch (_) {}
    }
  }
  if (lv.supermarkets !== 'none' || view === 'own') {
    if (view !== 'own' && lv.supermarkets === 'summary') {
      supermarketsState = defaultSupermarketsState();
    } else if (detailUsable('supermarkets') && cache.supermarketsState) {
      supermarketsState = normalizeSupermarketsState(cache.supermarketsState);
    } else if (view === 'own' && cache && cache.supermarketsState) {
      // v298: la caché de alcance puede ser vieja; fusionar con lo
      // propio guardado en el dispositivo en vez de pisarlo.
      let ownLocalSuper = null;
      try {
        const rawOwnSuper = localStorage.getItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid));
        if (rawOwnSuper) ownLocalSuper = JSON.parse(rawOwnSuper);
      } catch (_) {}
      supermarketsState = ownLocalSuper
        ? mergeSupermarketsStates(ownLocalSuper, cache.supermarketsState)
        : normalizeSupermarketsState(cache.supermarketsState);
    } else if (view === 'own') {
      try {
        const rawSuper = localStorage.getItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid));
        supermarketsState = rawSuper ? normalizeSupermarketsState(JSON.parse(rawSuper)) : defaultSupermarketsState();
      } catch (_) { supermarketsState = defaultSupermarketsState(); }
    } else if (lv.supermarkets !== 'none') {
      supermarketsState = defaultSupermarketsState();
    }
    if (view === 'own' || lv.supermarkets === 'none'
        || (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())) {
      try { localStorage.setItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid), JSON.stringify(supermarketsState)); } catch (_) {}
    }
  }
  undoHistory = [];
  pendingTypingSnapshot = null;
  lastDebtActionUndo = null;
  lastSavingsUndo = null;
  if (typeof updateUndoButton === 'function') updateUndoButton();
  return Boolean(cache);
}
/* v178 + lote B: al bajar una pestaña en vivo (a solo total o a no
   compartir), lo que se veía del hogar sale de pantalla y vuelve lo
   propio o el total filtrado. Solo se toca lo que bajó; lo que sube o
   no cambia se preserva (el snapshot rellena la subida). */
function resetDroppedSharedSections(prevLevels, nextLevels, membershipCode) {
  const own = readScopeCache('own', membershipCode);
  const dropped = tab => SHARE_LEVEL_RANK[nextLevels[tab]] < SHARE_LEVEL_RANK[prevLevels[tab]];
  const financeWasShared = prevLevels.salary !== 'none' || prevLevels.budget !== 'none';
  const financeNowShared = nextLevels.salary !== 'none' || nextLevels.budget !== 'none';
  if (financeWasShared && !financeNowShared) {
    financeState = own && own.financeState ? normalizeFinanceState(own.financeState) : originalFinanceState();
    try {
      if (own && own.baseRaw) localStorage.setItem(KEYS.BASE, own.baseRaw);
      else localStorage.removeItem(KEYS.BASE);
    } catch (_) {}
    restoreSalaryProfilesFromCache(own, true);
    saveLocalFinanceState();
    financeCacheMissScope = own && own.financeState ? '' : financeScopeKeyForView('own', membershipCode);
  } else if (financeWasShared && financeNowShared
      && (dropped('salary') || dropped('budget')
        || (nextLevels.salary === 'detail' && prevLevels.salary !== 'detail')
        || (nextLevels.budget === 'detail' && prevLevels.budget !== 'detail'))) {
    const ownFinance = own && own.financeState ? normalizeFinanceState(own.financeState) : null;
    let financeMiss = false;
    ['salary', 'budget'].forEach(half => {
      if (nextLevels[half] === 'detail' && prevLevels[half] !== 'detail') {
        applyFinanceHalf(financeState, originalFinanceState(), half);
        financeMiss = true;
      } else if (nextLevels[half] === 'summary' && prevLevels[half] === 'detail') {
        financeState = filteredFinanceState(financeState,
          half === 'salary' ? 'summary' : 'detail',
          half === 'budget' ? 'summary' : 'detail');
      } else if (nextLevels[half] === 'none' && prevLevels[half] !== 'none') {
        applyFinanceHalf(financeState, ownFinance || originalFinanceState(), half);
      }
    });
    if (financeMiss) financeCacheMissScope = financeScopeKeyForView('shared', membershipCode);
    saveLocalFinanceState();
  }
  if (dropped('payslips')) {
    if (nextLevels.payslips === 'none') {
      payslips = own && Array.isArray(own.payslips) ? own.payslips : [];
      payslipBreakdowns = own && own.payslipBreakdowns && typeof own.payslipBreakdowns === 'object' ? own.payslipBreakdowns : {};
    } else { payslips = []; payslipBreakdowns = {}; }
    savePayslips({ fromCloud: true }); savePayslipBreakdowns({ fromCloud: true });
  }
  if (dropped('debts')) {
    debts = nextLevels.debts === 'none'
      ? (own && Array.isArray(own.debts) ? own.debts.map(normalizeDebt) : []) : [];
    saveDebts({ fromCloud: true });
  }
  if (dropped('savings')) {
    savingsGoals = nextLevels.savings === 'none'
      ? (own && Array.isArray(own.savingsGoals) ? own.savingsGoals.map(normalizeSavingsGoal) : []) : [];
    saveSavingsGoals({ fromCloud: true });
  }
  if (dropped('calendar')) {
    calendarState = nextLevels.calendar === 'none'
      ? (own && own.calendarState ? normalizeCalendarState(own.calendarState) : defaultCalendarState())
      : defaultCalendarState();
    if (nextLevels.calendar === 'none') {
      try { localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), JSON.stringify(calendarState)); } catch (_) {}
    }
  }
  if (dropped('supermarkets')) {
    if (nextLevels.supermarkets === 'none' && own && own.supermarketsState) {
      // v298: fusionar la caché propia con lo propio local, sin pisar.
      let ownLocalSuper = null;
      try {
        const rawOwnSuper = localStorage.getItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid));
        if (rawOwnSuper) ownLocalSuper = JSON.parse(rawOwnSuper);
      } catch (_) {}
      supermarketsState = ownLocalSuper
        ? mergeSupermarketsStates(ownLocalSuper, own.supermarketsState)
        : normalizeSupermarketsState(own.supermarketsState);
    } else {
      supermarketsState = defaultSupermarketsState();
    }
    if (nextLevels.supermarkets === 'none') {
      try { localStorage.setItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid), JSON.stringify(supermarketsState)); } catch (_) {}
    }
  }
  // Pendientes de lo bajado quedan huérfanos: fuera (o cuarentena).
  if (typeof purgeDowngradedPendings === 'function' && cloudState.user) {
    purgeDowngradedPendings(cloudState.user.uid, membershipCode, nextLevels);
  }
}
function leaveHouseholdToIndividual(userId, membershipCode, message) {
  if (message) showToast(message);
  if (membershipCode) setHouseholdOptOut(userId, membershipCode);
  if (typeof clearHouseholdOwnerProof === 'function') clearHouseholdOwnerProof(userId, membershipCode);
  const wasOwnView = cloudState.dataView === 'own';
  const levels = getMembershipShareLevels();
  const sections = getMembershipSharedSections();
  cloudState.pendingTransitionMode = 'switch_to_individual';
  rememberDataView(userId, 'shared', membershipCode);
  householdSummary = null;
  clearTimeout(householdSummaryPublishTimer);
  householdSummaryPublishTimer = null;
  // v179: en vista Propio ya se ve lo propio; restaurar la caché vieja
  // revertía ediciones. Solo restaurar si se veía lo compartido.
  if (!wasOwnView && membershipCode) {
    try { restoreScopeState('own', membershipCode); } catch (_) {}
  }
  // v179: transición local inmediata aunque falle guardar settings:
  // cortar listeners del hogar y pasar a individual ya.
  cloudState.membershipHouseholdCode = '';
  cloudState.membershipShareLevels = noShareLevels();
  cloudState.membershipSharedSections = noSharedSections();
  cloudState.householdMetaExists = false;
  cloudState.householdOwnerUid = '';
  cloudState.householdRole = 'viewer';
  cloudState.dataView = 'shared';
  applyEffectiveDataScope();
  cloudState.activeScope = `users:${userId}`;
  householdFirstLoadScope = '';
  householdFirstLoadPending = new Set();
  purgeHouseholdPendings(userId, membershipCode);
  if (financeCacheMissScope === `households:${membershipCode}`) financeCacheMissScope = '';
  clearScopeCaches(userId, membershipCode);
  if (cloudState.user && cloudState.user.uid === userId) {
    attachDataListeners(cloudState.user, '', 'switch_to_individual', noSharedSections());
    renderAuthAndSyncUI();
    if (typeof renderActiveTab === 'function') withScrollPreserved(() => renderActiveTab());
  }
  // Niveles reales: salir no convierte summary en detail en settings.
  householdLeaveSavePendingCode = membershipCode || '';
  saveUserHouseholdCode('', sections, levels)
    .then(() => {
      if (householdLeaveSavePendingCode === membershipCode) {
        householdLeaveSavePendingCode = '';
      }
    })
    .catch(err =>
      console.warn('No se pudo guardar la salida del hogar:', err?.code || err));
}

function renderDataViewToggle() {
  const wrap = document.getElementById('data-view-toggle');
  if (!wrap) return;
  const membership = getMembershipHouseholdCode();
  // v178: solo quien recibe lo compartido puede ocultarlo. El titular
  // no ve el interruptor: sus datos son los del hogar.
  // v312: también sin meta cargada. Si el acceso compartido quedó
  // solo-ver sin resolver, Propio es la vía editable segura: no abre
  // lo compartido a un receptor, solo deja editar lo propio.
  const show = Boolean(cloudState.user && membership
    && cloudState.householdOwnerUid !== cloudState.user.uid
    && !(typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()));
  wrap.classList.toggle('hidden', !show);
  wrap.querySelectorAll('[data-data-view]').forEach(btn => {
    const active = btn.dataset.dataView === (cloudState.dataView === 'own' ? 'own' : 'shared');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.disabled = dataViewSwitchInFlight;
    btn.onclick = () => setDataView(btn.dataset.dataView);
  });
}
async function setDataView(nextView) {
  const user = cloudState.user;
  const membership = getMembershipHouseholdCode();
  const view = nextView === 'own' ? 'own' : 'shared';
  if (!user || !membership || dataViewSwitchInFlight) return false;
  if (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown() && view === 'own') {
    rememberDataView(user.uid, 'shared', membership);
    if (cloudState.dataView !== 'own') return true;
    // Titular que quedó en Propio con una versión anterior: volver a
    // Compartido abajo, sin tocar sus datos del hogar.
  } else if ((cloudState.dataView === 'own' ? 'own' : 'shared') === view) return true;
  dataViewSwitchInFlight = true;
  renderDataViewToggle();
  const prevView = cloudState.dataView === 'own' ? 'own' : 'shared';
  const effectiveView = (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()) ? 'shared' : view;
  const beforeFlush = {
    membership,
    levelsSig: getShareLevelsSignature(getMembershipShareLevels()),
    role: cloudState.householdRole,
    ownerUid: cloudState.householdOwnerUid
  };
  try {
    // Intentar confirmar lo pendiente del alcance actual; si no hay red,
    // queda persistido por alcance y su contenido en la caché de alcance.
    try {
      await Promise.race([
        flushAllPendingCloudOps(),
        new Promise(resolve => setTimeout(resolve, 3500))
      ]);
    } catch (_) {}
    if (!cloudState.user || cloudState.user.uid !== user.uid) return false;
    // Lote B: revalidar tras el flush; si el hogar cambió en vivo
    // mientras se confirmaba, no cambiar de vista sobre datos viejos.
    if (getMembershipHouseholdCode() !== beforeFlush.membership
        || getShareLevelsSignature(getMembershipShareLevels()) !== beforeFlush.levelsSig
        || cloudState.householdRole !== beforeFlush.role
        || cloudState.householdOwnerUid !== beforeFlush.ownerUid
        || (effectiveView === 'own' && typeof isHouseholdOwnerKnown === 'function'
          && isHouseholdOwnerKnown())) {
      showToast('El hogar cambió mientras se confirmaban los pendientes. Probá cambiar de vista de nuevo.');
      renderAuthAndSyncUI();
      if (typeof renderActiveTab === 'function') withScrollPreserved(() => renderActiveTab());
      return false;
    }
    if (!cacheCurrentScopeState(prevView, membership)) {
      showToast('No se pudo guardar la vista actual en este dispositivo; no se cambió de vista.');
      return false;
    }
    cloudState.dataView = effectiveView;
    rememberDataView(user.uid, effectiveView, membership);
    applyEffectiveDataScope();
    restoreScopeState(effectiveView, membership);
    cloudState.activeScope = `households:${membership}|${getShareLevelsSignature(getMembershipShareLevels())}|${effectiveView}`;
    cloudState.status = 'syncing';
    cloudState.error = '';
    renderAuthAndSyncUI();
    if (typeof renderActiveTab === 'function') renderActiveTab();
    await attachDataListeners(user, cloudState.householdCode,
      effectiveView === 'own' ? 'switch_to_individual' : 'update_shared_sections',
      cloudState.sharedSections);
    setTimeout(() => { flushAllPendingCloudOps().catch(() => {}); }, 900);
    showToast(effectiveView === 'own'
      ? 'Viendo tus datos propios · lo compartido queda oculto'
      : 'Viendo lo compartido del hogar');
    return true;
  } finally {
    dataViewSwitchInFlight = false;
    renderDataViewToggle();
    renderAuthAndSyncUI();
  }
}

function getPendingFinanceSyncKey(userId) {
  return getUserStorageKey(KEYS.CURRENT_PENDING, userId);
}

/* v148: pendiente persistido por alcance y por documento (current/base).
   Formato anterior {scope, rev} se migra en lectura. Así un cambio de
   hogar/secciones compartidas no deja un pendiente huérfano que un
   snapshot de otro alcance pueda pisar. */
function readAllPendingFinanceSync(userId) {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(getPendingFinanceSyncKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    const add = (scope, configId, rev, updatedAt) => {
      const cleanScope = String(scope || `users:${userId}`);
      const cleanRev = Number(rev) || 0;
      if (cleanRev <= 0) return;
      if (!out[cleanScope]) out[cleanScope] = {};
      out[cleanScope][configId] = { rev: cleanRev, updatedAt: Number(updatedAt) || 0 };
    };
    if (parsed.scopes && typeof parsed.scopes === 'object') {
      Object.entries(parsed.scopes).forEach(([scope, configs]) => {
        if (!configs || typeof configs !== 'object') return;
        ['current', 'base'].forEach(configId => {
          const entry = configs[configId];
          if (entry && typeof entry === 'object') add(scope, configId, entry.rev, entry.updatedAt);
        });
      });
    } else if (parsed.scope || parsed.rev) {
      add(parsed.scope, 'current', parsed.rev, parsed.updatedAt);
    }
    return out;
  } catch (_) {
    return {};
  }
}

function writeAllPendingFinanceSync(userId, scopes) {
  if (!userId) return;
  try {
    const hasAny = Object.values(scopes || {}).some(configs =>
      configs && Object.values(configs).some(entry => (Number(entry?.rev) || 0) > 0));
    if (hasAny) {
      localStorage.setItem(getPendingFinanceSyncKey(userId), JSON.stringify({ version: 2, scopes }));
    } else {
      localStorage.removeItem(getPendingFinanceSyncKey(userId));
    }
  } catch (_) {}
}

function readPendingFinanceSync(userId, householdCode = null, sharedOverride = null, configId = 'current') {
  const scopes = readAllPendingFinanceSync(userId);
  if (householdCode === null && sharedOverride === null) {
    // Compatibilidad: mayor revisión current entre alcances (carga inicial).
    let best = null;
    Object.entries(scopes).forEach(([scope, configs]) => {
      const entry = configs?.[configId];
      if (entry && (!best || entry.rev > best.rev)) best = { scope, rev: entry.rev, updatedAt: entry.updatedAt };
    });
    return best;
  }
  const scope = getFinanceScopeKey(userId, householdCode, 'finance', sharedOverride);
  const entry = scopes[scope]?.[configId];
  return entry ? { scope, rev: entry.rev, updatedAt: entry.updatedAt } : null;
}

function markPendingFinanceSync(userId, householdCode, rev, sharedOverride = null, configId = 'current') {
  if (!userId || !(Number(rev) > 0)) return;
  const scopes = readAllPendingFinanceSync(userId);
  const scope = getFinanceScopeKey(userId, householdCode, 'finance', sharedOverride);
  if (!scopes[scope]) scopes[scope] = {};
  const previousRev = Number(scopes[scope][configId]?.rev) || 0;
  scopes[scope][configId] = { rev: Math.max(previousRev, Number(rev) || 0), updatedAt: Date.now() };
  writeAllPendingFinanceSync(userId, scopes);
}

function clearPendingFinanceSync(userId, householdCode, confirmedRev, sharedOverride = null, configId = 'current') {
  if (!userId) return;
  const scopes = readAllPendingFinanceSync(userId);
  const scope = getFinanceScopeKey(userId, householdCode, 'finance', sharedOverride);
  const pending = scopes[scope]?.[configId];
  if (!pending || Number(confirmedRev) < pending.rev) return;
  delete scopes[scope][configId];
  if (Object.keys(scopes[scope]).length === 0) delete scopes[scope];
  writeAllPendingFinanceSync(userId, scopes);
}


/* v252: conflictos Hogar/multidispositivo sin tocar reglas ni payload.
   Si llega una edición de servidor mientras hay cambios locales
   pendientes de subir, se avisa una vez por edición (la última
   escritura pisa la anterior). La última edición queda en el título
   del chip Hogar y de la pastilla de sincronización. */
let householdConflictWarnedKey = '';
let householdLastEditLabel = '';
function noteHouseholdRemoteEdit(snap, userId, hasPendingLocal) {
  try {
    if (!snap || !snap.exists()) return;
    const data = snap.data() || {};
    const ts = data.updatedAt;
    const ms = ts && typeof ts.toMillis === 'function' ? ts.toMillis()
      : (ts && Number(ts.seconds) ? Number(ts.seconds) * 1000 : Number(data.updatedAtMs) || 0);
    if (ms > 0) {
      const when = new Date(ms).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const who = data.updatedBy && data.updatedBy !== userId ? 'otra persona' : 'vos/otro dispositivo';
      householdLastEditLabel = `Última edición del hogar: ${when} (${who})`;
      const chip = document.getElementById('btn-household-chip');
      if (chip) chip.title = `Espacio Compartido / Hogar · ${householdLastEditLabel}`;
      const pill = document.getElementById('cloud-sync-pill');
      if (pill) pill.title = `Estado de almacenamiento y sincronización · ${householdLastEditLabel}`;
    }
    const fromServer = !(snap.metadata && snap.metadata.hasPendingWrites);
    const otherEditor = data.updatedBy && data.updatedBy !== userId;
    if (hasPendingLocal && fromServer && ms > 0 && (otherEditor || !data.updatedBy)) {
      const key = `${ms}:${data.updatedBy || ''}`;
      if (householdConflictWarnedKey !== key) {
        householdConflictWarnedKey = key;
        if (typeof showToast === 'function') {
          showToast('⚠️ Hay una edición más nueva en la nube y cambios pendientes acá: al sincronizar, lo último que suba pisa lo anterior.');
        }
      }
    }
  } catch (_) {}
}

function hasPendingFinanceSyncForScope(userId, householdCode, sharedOverride = null, configId = 'current') {
  return Boolean(readPendingFinanceSync(userId, householdCode, sharedOverride, configId));
}

function hasAnyPendingFinanceSync(userId) {
  return Object.values(readAllPendingFinanceSync(userId)).some(configs =>
    configs && Object.values(configs).some(entry => (Number(entry?.rev) || 0) > 0));
}

function maxPendingFinanceRev(userId, configId = 'current') {
  let max = 0;
  Object.values(readAllPendingFinanceSync(userId)).forEach(configs => {
    max = Math.max(max, Number(configs?.[configId]?.rev) || 0);
  });
  return max;
}

/* Pendiente genérico versionado para documentos únicos (Calendario y
   Apariencia). El formato anterior era el booleano '1' (= revisión 1). */
function readPendingDocSyncRev(baseKey, userId) {
  if (!userId) return 0;
  try {
    const raw = localStorage.getItem(getUserStorageKey(baseKey, userId));
    if (!raw) return 0;
    if (raw === '1') return 1;
    const parsed = JSON.parse(raw);
    return Math.max(0, Number(parsed?.rev) || 0);
  } catch (_) {
    return 0;
  }
}

function markPendingDocSync(baseKey, userId, rev) {
  if (!userId || !(Number(rev) > 0)) return;
  try {
    const nextRev = Math.max(readPendingDocSyncRev(baseKey, userId), Number(rev) || 0);
    localStorage.setItem(getUserStorageKey(baseKey, userId), JSON.stringify({ rev: nextRev, updatedAt: Date.now() }));
  } catch (_) {}
}

function clearPendingDocSync(baseKey, userId, confirmedRev) {
  if (!userId) return;
  try {
    const pendingRev = readPendingDocSyncRev(baseKey, userId);
    if (pendingRev > 0 && Number(confirmedRev) >= pendingRev) {
      localStorage.removeItem(getUserStorageKey(baseKey, userId));
    }
  } catch (_) {}
}

function getSalaryProfilesStorageKey() {
  if (cloudState && cloudState.user && cloudState.user.uid) {
    return getUserStorageKey(KEYS.SALARY_PROFILES, cloudState.user.uid);
  }
  return KEYS.GUEST_SALARY_PROFILES;
}

function extractSalarySliceFromState(state = financeState) {
  const norm = normalizeFinanceState(state || originalFinanceState());
  return {
    baremoGeneral: clamp(round4(parseNum(norm.baremoGeneral ?? 0)), 0, 1e6),
    earnings: clone(norm.earnings || []),
    deductions: clone(norm.deductions || []),
    partnerSalaries: clone(norm.partnerSalaries || [])
  };
}

function createEmptySalarySlice() {
  return {
    baremoGeneral: 0,
    earnings: [
      { id: uid('earn'), name: 'Anticipo laboral', type: 'fixed', amount: 0, quantity: 0, rate: 0, calcMode: 'fixed', refId: '', refOp: 'mul', refVal: 1, formula: '', baremo: 0, baremoMode: 'none', subItems: [] },
      { id: uid('earn'), name: 'Nocturnidad', type: 'quantity_rate', amount: 0, quantity: 0, rate: 0 },
      { id: uid('earn'), name: 'Festivos', type: 'quantity_rate', amount: 0, quantity: 0, rate: 0 }
    ],
    deductions: [
      { id: uid('ded'), name: 'IRPF', type: 'percentage', value: 0 },
      { id: uid('ded'), name: 'Seguridad Social', type: 'percentage', value: 0 }
    ],
    partnerSalaries: []
  };
}

function normalizeSalaryProfile(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || `sal_${idx}_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const name = String(raw.name || (raw.isPrimary ? 'Sueldo actual' : `Sueldo ${idx + 1}`)).trim().slice(0, 48) || 'Sueldo';
  const tempState = normalizeFinanceState({
    incomeMode: financeState?.incomeMode || 'conjunto',
    baremoGeneral: raw.baremoGeneral ?? 0,
    earnings: Array.isArray(raw.earnings) ? raw.earnings : [],
    deductions: Array.isArray(raw.deductions) ? raw.deductions : [],
    partnerSalaries: Array.isArray(raw.partnerSalaries) ? raw.partnerSalaries : [],
    months: financeState?.months || ['Enero'],
    categories: financeState?.categories || []
  });
  return {
    id,
    name,
    isPrimary: Boolean(raw.isPrimary),
    updatedAt: Number(raw.updatedAt) || Date.now(),
    baremoGeneral: tempState.baremoGeneral,
    earnings: tempState.earnings,
    deductions: tempState.deductions,
    partnerSalaries: tempState.partnerSalaries,
    calendarSync: raw.calendarSync && typeof raw.calendarSync === 'object'
      ? {
          enabled: Boolean(raw.calendarSync.enabled),
          start: String(raw.calendarSync.start || ''),
          end: String(raw.calendarSync.end || '')
        }
      : null
  };
}

function saveSalaryProfilesLocal() {
  try {
    const key = getSalaryProfilesStorageKey();
    localStorage.setItem(key, JSON.stringify(salaryProfiles));
    if (!applyingAccountData && typeof scheduleAccountDataSync === 'function') {
      if (ownSalaryScopeActive()) scheduleAccountDataSync('salaryProfiles');
      scheduleHouseholdSalarySync();
    }
    return true;
  } catch (err) {
    console.error('Error guardando sueldos localmente:', err);
    return false;
  }
}

function ensureSalaryProfilesInitialized() {
  if (!Array.isArray(salaryProfiles)) salaryProfiles = [];
  salaryProfiles = salaryProfiles.map((p, i) => normalizeSalaryProfile(p, i)).filter(Boolean);
  if (salaryProfiles.length === 0) {
    const slice = extractSalarySliceFromState(financeState);
    salaryProfiles = [{
      id: 'sal_primary',
      name: 'Sueldo actual',
      isPrimary: true,
      updatedAt: Date.now(),
      ...slice
    }];
    activeSalaryProfileId = 'sal_primary';
    saveSalaryProfilesLocal();
    return salaryProfiles;
  }
  let primaryIdx = salaryProfiles.findIndex(p => p.isPrimary);
  if (primaryIdx === -1) {
    primaryIdx = 0;
    salaryProfiles[0].isPrimary = true;
  }
  salaryProfiles.forEach((p, idx) => { p.isPrimary = idx === primaryIdx; });
  if (!activeSalaryProfileId || !salaryProfiles.some(p => p.id === activeSalaryProfileId)) {
    activeSalaryProfileId = salaryProfiles[primaryIdx].id;
  }
  return salaryProfiles;
}

function syncPrimarySalaryProfileFromFinanceState(save = false) {
  ensureSalaryProfilesInitialized();
  const primary = salaryProfiles.find(p => p.isPrimary);
  if (!primary) return;
  const slice = extractSalarySliceFromState(financeState);
  primary.baremoGeneral = slice.baremoGeneral;
  primary.earnings = slice.earnings;
  primary.deductions = slice.deductions;
  primary.partnerSalaries = slice.partnerSalaries;
  primary.updatedAt = Date.now();
  if (save) saveSalaryProfilesLocal();
}

function loadSalaryProfilesFromStorage(reset = false) {
  const key = getSalaryProfilesStorageKey();
  if (reset) {
    try { localStorage.removeItem(key); } catch (_) {}
    salaryProfiles = [];
    activeSalaryProfileId = null;
  } else {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const arr = JSON.parse(raw);
        salaryProfiles = Array.isArray(arr) ? arr.map((p, i) => normalizeSalaryProfile(p, i)).filter(Boolean) : [];
      } else {
        salaryProfiles = [];
      }
    } catch (_) {
      salaryProfiles = [];
    }
  }
  ensureSalaryProfilesInitialized();
  syncPrimarySalaryProfileFromFinanceState(true);
}

function getSalaryProfilesList() {
  ensureSalaryProfilesInitialized();
  return salaryProfiles;
}

function getActiveSalaryProfile() {
  ensureSalaryProfilesInitialized();
  return salaryProfiles.find(p => p.id === activeSalaryProfileId) || salaryProfiles.find(p => p.isPrimary) || salaryProfiles[0];
}

function isEditingDraftSalary() {
  const active = getActiveSalaryProfile();
  return Boolean(active && !active.isPrimary);
}

function getEditingSalaryState() {
  const active = getActiveSalaryProfile();
  if (!active || active.isPrimary) return financeState;
  return {
    incomeMode: financeState?.incomeMode || 'conjunto',
    baremoGeneral: active.baremoGeneral,
    earnings: active.earnings,
    deductions: active.deductions,
    partnerSalaries: active.partnerSalaries,
    months: financeState?.months || [],
    categories: financeState?.categories || []
  };
}

function commitDraftSalaryFromState(draftState) {
  const active = getActiveSalaryProfile();
  if (!active || active.isPrimary || !draftState) return;
  active.baremoGeneral = clamp(round4(parseNum(draftState.baremoGeneral ?? 0)), 0, 1e6);
  active.earnings = draftState.earnings;
  active.deductions = draftState.deductions;
  active.partnerSalaries = draftState.partnerSalaries;
  active.updatedAt = Date.now();
  saveSalaryProfilesLocal();
}

function saveEditingSalaryState(immediateCloud = false, draftStateOverride = null) {
  const active = getActiveSalaryProfile();
  if (!active || active.isPrimary) {
    return saveFinanceState(immediateCloud);
  }
  if (draftStateOverride) {
    commitDraftSalaryFromState(draftStateOverride);
  } else {
    active.updatedAt = Date.now();
    saveSalaryProfilesLocal();
  }
  return true;
}

function createSalaryProfile({ name = '', copyFromCurrent = true, makePrimary = false } = {}) {
  ensureSalaryProfilesInitialized();
  if (salaryProfiles.length >= 12) {
    showToast('Máximo de 12 sueldos guardados');
    return null;
  }
  const source = getActiveSalaryProfile();
  const baseSlice = copyFromCurrent && source
    ? {
        baremoGeneral: source.baremoGeneral,
        earnings: clone(source.earnings || []),
        deductions: clone(source.deductions || []),
        partnerSalaries: clone(source.partnerSalaries || [])
      }
    : createEmptySalarySlice();
  const safeName = String(name || '').trim().slice(0, 48) || `Sueldo ${salaryProfiles.length + 1}`;
  const created = {
    id: `sal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: safeName,
    isPrimary: false,
    updatedAt: Date.now(),
    ...baseSlice,
    calendarSync: { enabled: false, start: '', end: '' }
  };
  salaryProfiles.push(created);
  activeSalaryProfileId = created.id;
  if (makePrimary) {
    promoteSalaryProfileToPrimary(created.id, { silent: true });
  } else {
    saveSalaryProfilesLocal();
  }
  return created;
}

function switchSalaryProfile(profileId) {
  ensureSalaryProfilesInitialized();
  const found = salaryProfiles.find(p => p.id === profileId);
  if (!found) return false;
  activeSalaryProfileId = found.id;
  return true;
}

function promoteSalaryProfileToPrimary(profileId, { silent = false } = {}) {
  ensureSalaryProfilesInitialized();
  const target = salaryProfiles.find(p => p.id === profileId);
  if (!target) return false;
  // Save current primary slice first so nothing is lost
  syncPrimarySalaryProfileFromFinanceState(false);
  salaryProfiles.forEach(p => { p.isPrimary = (p.id === target.id); });
  financeState.baremoGeneral = clamp(round4(parseNum(target.baremoGeneral ?? 0)), 0, 1e6);
  financeState.earnings = clone(target.earnings || []);
  financeState.deductions = clone(target.deductions || []);
  financeState.partnerSalaries = clone(target.partnerSalaries || []);
  syncEarningsNormalizedValues(financeState.earnings, financeState.baremoGeneral);
  activeSalaryProfileId = target.id;
  saveFinanceState(true);
  if (!silent) {
    showToast(`«${target.name}» ahora es tu sueldo actual`);
  }
  return true;
}

function renameSalaryProfile(profileId, newName) {
  ensureSalaryProfilesInitialized();
  const target = salaryProfiles.find(p => p.id === profileId);
  if (!target) return false;
  const clean = String(newName || '').trim().slice(0, 48);
  if (!clean) return false;
  target.name = clean;
  target.updatedAt = Date.now();
  saveSalaryProfilesLocal();
  return true;
}

function deleteSalaryProfile(profileId) {
  ensureSalaryProfilesInitialized();
  if (salaryProfiles.length <= 1) return false;
  const idx = salaryProfiles.findIndex(p => p.id === profileId);
  if (idx === -1) return false;
  const removed = salaryProfiles[idx];
  salaryProfiles.splice(idx, 1);
  if (cloudState.user && cloudState.user.uid) {
    const deleted = readSalaryDeletedTombstones(cloudState.user.uid);
    deleted[removed.id] = Date.now();
    writeSalaryDeletedTombstones(cloudState.user.uid, deleted);
  }
  if (removed.isPrimary) {
    const nextPrimary = salaryProfiles[0];
    nextPrimary.isPrimary = true;
    financeState.baremoGeneral = clamp(round4(parseNum(nextPrimary.baremoGeneral ?? 0)), 0, 1e6);
    financeState.earnings = clone(nextPrimary.earnings || []);
    financeState.deductions = clone(nextPrimary.deductions || []);
    financeState.partnerSalaries = clone(nextPrimary.partnerSalaries || []);
    syncEarningsNormalizedValues(financeState.earnings, financeState.baremoGeneral);
    activeSalaryProfileId = nextPrimary.id;
    saveFinanceState(true);
  } else {
    if (activeSalaryProfileId === removed.id) {
      const primary = salaryProfiles.find(p => p.isPrimary) || salaryProfiles[0];
      activeSalaryProfileId = primary.id;
    }
    saveSalaryProfilesLocal();
  }
  return true;
}

function saveLocalFinanceState() {
  try {
    const serialized = JSON.stringify(financeState);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.CURRENT, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.CURRENT, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_CURRENT, serialized);
    }
    syncPrimarySalaryProfileFromFinanceState(true);
    return true;
  } catch (err) {
    console.error('Error guardando estado financiero localmente:', err);
    showToast('No se pudo guardar en este dispositivo (espacio lleno)');
    return false;
  }
}

/* v174: miembro «solo ver» de Sueldo y Presupuesto. Antes, al entrar al
   hogar el rol todavía no había cargado (meta/membresía son listeners
   asíncronos) y la app trataba a la persona como editora: intentaba
   sembrar/guardar financeConfigs/current en el hogar, Firestore lo
   denegaba y quedaban un pendiente local + financeCloudErrorPermanent.
   El snapshot compartido se descartaba para siempre por esos guardas
   (hasPendingLocal / error permanente), así que Ahorro y Deudas —que
   no tienen ese guarda— se veían, pero Sueldo y Presupuesto quedaban
   en los datos locales vacíos. En solo-lectura no se marca pendiente,
   no se siembra, no se sube nada y el snapshot siempre se aplica. */
function isFinanceReadOnlyScope(householdCode = cloudState.householdCode, sharedOverride = null) {
  return Boolean(
    householdCode &&
    householdCode === cloudState.householdCode &&
    isSectionShared('finance', sharedOverride) &&
    typeof isCurrentSectionReadOnly === 'function' &&
    isCurrentSectionReadOnly('finance')
  );
}

/* v179: pendientes solo-ver con scopeOverride. El flush pasa el
   código del hogar como scopeOverride y antes eso saltaba el guarda
   de solo-ver: se intentaba escribir, Firestore denegaba y el
   pendiente envenenaba el overlay para siempre. Ahora: si el destino
   es el hogar y no sos titular editor en detalle, no se escribe y el
   pendiente se descarta; si la meta/rol aún no cargaron, no se
   escribe ni se descarta (queda para cuando se sepa el rol). */
function householdWriteBlock(sectionKey, householdCode, sharedOverride = null) {
  if (!householdCode || !isValidHouseholdCode(householdCode)) return null;
  if (!sectionUsesHouseholdScope(sectionKey, sharedOverride, householdCode)) return null;
  // Lote B: flush contra un hogar que ya no es la membresía (salida,
  // revocación o cambio de hogar) es huérfano: no escribe y se purga.
  if (householdCode !== getMembershipHouseholdCode()) return 'orphan';
  if (isHouseholdOwnerScope(householdCode)) return null;
  if (!cloudState.householdMetaExists) return 'unknown';
  const lv = levelsForScopeOverride(sharedOverride);
  const detail = sectionKey === 'finance'
    ? (lv.salary === 'detail' && lv.budget === 'detail')
    : lv[SECTION_TO_TAB[sectionKey]] === 'detail';
  return (detail && cloudState.householdRole === 'editor') ? null : 'readonly';
}
function discardPendingOnPermissionDenied(col, safeId, op, userId, householdCode, sharedOverride, queuedRev, err) {
  // v179: denegado en destino hogar sin ser titular (bajada de rol
  // aún no reflejada localmente): descartar, no reintentar en bucle.
  if (err?.code !== 'permission-denied') return false;
  if (!householdCode || !cloudState.householdMetaExists) return false;
  if (!sectionUsesHouseholdScope(col, sharedOverride, householdCode)) return false;
  if (isHouseholdOwnerScope(householdCode)) return false;
  clearCollectionOp(col, safeId, op, userId, householdCode, sharedOverride, queuedRev);
  return true;
}

function clearReadOnlyFinancePending(userId, householdCode, sharedOverride = null) {
  if (!userId) return;
  clearPendingFinanceSync(userId, householdCode, Number.MAX_SAFE_INTEGER, sharedOverride, 'current');
  clearPendingFinanceSync(userId, householdCode, Number.MAX_SAFE_INTEGER, sharedOverride, 'base');
  syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, latestFinanceSaveRev);
  syncedBaseSaveRev = Math.max(syncedBaseSaveRev, latestBaseSaveRev);
  financeCloudErrorPermanent = false;
  lastFinanceCloudErrorAt = 0;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  currentCloudWriteQueued = false;
}

let lastFinanceCloudSerialized = '';
function saveFinanceState(immediateCloud = false) {
  const savedLocal = saveLocalFinanceState();
  // v282: guardado idéntico sin pendiente no re-sube ni re-enciende
  // «Sincronizando» (evita bucles snapshot→render→guardado).
  try {
    const serializedNow = JSON.stringify(financeState);
    if (serializedNow === lastFinanceCloudSerialized && cloudState.user
        && !hasPendingFinanceSyncForScope(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections, 'current')) {
      return savedLocal;
    }
    lastFinanceCloudSerialized = serializedNow;
  } catch (_) {}
  if (cloudState.user && cloudState.user.uid && isFinanceReadOnlyScope()) {
    clearReadOnlyFinancePending(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
    return savedLocal;
  }
  if (cloudState.user && cloudState.user.uid) {
    latestFinanceSaveRev++;
    financeCloudErrorPermanent = false;
    lastFinanceCloudErrorAt = 0;
    markPendingFinanceSync(cloudState.user.uid, cloudState.householdCode, latestFinanceSaveRev, cloudState.sharedSections, 'current');
    scheduleCloudFinanceSave(immediateCloud);
    scheduleHouseholdSummaryPublish();
  }
  return savedLocal;
}

function getPendingCollectionsKey(userId) {
  return getUserStorageKey(KEYS.COLLECTION_PENDING, userId);
}

const PENDING_COLLECTIONS = ['payslips', 'debts', 'savings']; // v187: sin préstamos

function safeCollectionDocId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

/* v148: cada operación pendiente lleva revisión. Confirmar una escritura
   vieja ya no puede limpiar una edición posterior del mismo documento
   (ni un borrado posterior a una creación, ni al revés). El formato
   anterior (arrays de IDs) se migra en lectura con revisión 1. */
function normalizePendingEntry(entry) {
  if (typeof entry === 'string') return entry ? { id: safeCollectionDocId(entry), rev: 1 } : null;
  if (!entry || typeof entry !== 'object' || !entry.id) return null;
  return { id: safeCollectionDocId(entry.id), rev: Math.max(1, Number(entry.rev) || 1) };
}

function normalizePendingBucket(bucket) {
  const upserts = [];
  const deletes = [];
  let nextRev = Math.max(1, Number(bucket?.nextRev) || 1);
  const add = (list, entry) => {
    const normalized = normalizePendingEntry(entry);
    if (!normalized) return;
    nextRev = Math.max(nextRev, normalized.rev + 1);
    const idx = list.findIndex(x => x.id === normalized.id);
    if (idx >= 0) list[idx] = normalized; else list.push(normalized);
  };
  (Array.isArray(bucket?.upserts) ? bucket.upserts : []).forEach(e => add(upserts, e));
  (Array.isArray(bucket?.deletes) ? bucket.deletes : []).forEach(e => {
    const normalized = normalizePendingEntry(e);
    if (!normalized) return;
    const upIdx = upserts.findIndex(x => x.id === normalized.id);
    if (upIdx >= 0 && upserts[upIdx].rev > normalized.rev) return;
    if (upIdx >= 0) upserts.splice(upIdx, 1);
    add(deletes, normalized);
  });
  return { upserts, deletes, nextRev };
}

function readAllPendingCollections(userId) {
  const empty = { payslips: {}, debts: {}, savings: {} };
  if (!userId) return empty;
  try {
    const raw = localStorage.getItem(getPendingCollectionsKey(userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    PENDING_COLLECTIONS.forEach(col => {
      const scopes = parsed[col];
      if (!scopes || typeof scopes !== 'object') return;
      Object.entries(scopes).forEach(([scope, bucket]) => {
        const normalized = normalizePendingBucket(bucket);
        if (normalized.upserts.length || normalized.deletes.length) empty[col][scope] = normalized;
      });
    });
    return empty;
  } catch (_) {
    return empty;
  }
}

function writeAllPendingCollections(userId, map) {
  if (!userId) return;
  try {
    const clean = { payslips: {}, debts: {}, savings: {} };
    let hasAny = false;
    PENDING_COLLECTIONS.forEach(col => {
      Object.entries(map[col] || {}).forEach(([scope, bucket]) => {
        const normalized = normalizePendingBucket(bucket);
        if (normalized.upserts.length || normalized.deletes.length) {
          clean[col][scope] = normalized;
          hasAny = true;
        }
      });
    });
    if (hasAny) localStorage.setItem(getPendingCollectionsKey(userId), JSON.stringify(clean));
    else localStorage.removeItem(getPendingCollectionsKey(userId));
  } catch (_) {}
}

function getPendingCollectionBucket(col, userId, householdCode, sharedOverride = null) {
  const all = readAllPendingCollections(userId);
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  return normalizePendingBucket(all[col]?.[scopeKey]);
}

function hasPendingCollectionOps(col, userId, householdCode, sharedOverride = null) {
  const b = getPendingCollectionBucket(col, userId, householdCode, sharedOverride);
  return b.upserts.length > 0 || b.deletes.length > 0;
}

function hasAnyPendingCollectionOps(userId, householdCode, sharedOverride = null) {
  if (!userId) return false;
  return PENDING_COLLECTIONS.some(col => hasPendingCollectionOps(col, userId, householdCode, sharedOverride));
}

/* Lote B: pendientes huérfanos. Al salir, ser revocado, bajar de
   nivel/rol o cambiar de hogar, lo pendiente de ese alcance ya no
   puede escribirse: se borra (cuarentena = no resucita al volver ni
   envenena el overlay de otro alcance). */
function purgePendingScope(userId, scopeKey, sections = null) {
  if (!userId || !scopeKey) return;
  const want = key => !sections || sections.includes(key);
  if (want('finance')) {
    const scopes = readAllPendingFinanceSync(userId);
    if (scopes[scopeKey]) { delete scopes[scopeKey]; writeAllPendingFinanceSync(userId, scopes); }
  }
  const cols = PENDING_COLLECTIONS.filter(col => want(col));
  if (cols.length) {
    const all = readAllPendingCollections(userId);
    let changed = false;
    cols.forEach(col => {
      if (all[col] && all[col][scopeKey]) { delete all[col][scopeKey]; changed = true; }
    });
    if (changed) writeAllPendingCollections(userId, all);
  }
  if (want('calendar') && typeof readCalendarPendingQueue === 'function') {
    const queue = readCalendarPendingQueue(userId);
    const kept = queue.filter(e => {
      const entryScope = e.scope === 'household'
        ? `households:${e.code || ''}`
        : (e.code ? `households:${e.code}` : `users:${userId}`);
      return entryScope !== scopeKey;
    });
    if (kept.length !== queue.length) writeCalendarPendingQueue(userId, kept);
  }
  if (want('supermarkets') && typeof readSupermarketsPendingQueue === 'function') {
    const queue = readSupermarketsPendingQueue(userId);
    const kept = queue.filter(e => {
      const entryScope = e.scope === 'household'
        ? `households:${e.code || ''}`
        : (e.code ? `households:${e.code}` : `users:${userId}`);
      return entryScope !== scopeKey;
    });
    if (kept.length !== queue.length) writeSupermarketsPendingQueue(userId, kept);
  }
}
function purgeHouseholdPendings(userId, householdCode) {
  if (householdCode) purgePendingScope(userId, `households:${householdCode}`);
}
function purgeDowngradedPendings(userId, householdCode, levels, role = null) {
  if (!userId || !householdCode) return;
  if (isHouseholdOwnerScope(householdCode)) return;
  const lv = normalizeShareLevels(levels);
  // Sin meta cargada el rol no se conoce: solo purgar por nivel, no
  // por un rol por defecto que puede ser falso.
  const roleKnown = cloudState.householdMetaExists
    && householdCode === getMembershipHouseholdCode();
  const effectiveRole = role || (roleKnown ? cloudState.householdRole : 'editor');
  const sections = [];
  if (effectiveRole !== 'editor' || lv.salary !== 'detail' || lv.budget !== 'detail') {
    sections.push('finance');
  }
  [['payslips', 'payslips'], ['debts', 'debts'], ['savings', 'savings'],
   ['calendar', 'calendar'], ['supermarkets', 'supermarkets']].forEach(([tab, section]) => {
    if (effectiveRole !== 'editor' || lv[tab] !== 'detail') sections.push(section);
  });
  if (sections.length) purgePendingScope(userId, `households:${householdCode}`, sections);
}
function purgeOrphanPendings(userId) {
  if (!userId) return;
  const membership = getMembershipHouseholdCode();
  const scopes = new Set();
  Object.keys(readAllPendingFinanceSync(userId)).forEach(k => scopes.add(k));
  const all = readAllPendingCollections(userId);
  PENDING_COLLECTIONS.forEach(col => Object.keys(all[col] || {}).forEach(k => scopes.add(k)));
  if (typeof readCalendarPendingQueue === 'function') {
    readCalendarPendingQueue(userId).forEach(e => {
      if (e.code) scopes.add(`households:${e.code}`);
    });
  }
  if (typeof readSupermarketsPendingQueue === 'function') {
    readSupermarketsPendingQueue(userId).forEach(e => {
      if (e.code) scopes.add(`households:${e.code}`);
    });
  }
  scopes.forEach(scopeKey => {
    if (scopeKey.startsWith('households:') && scopeKey !== `households:${membership}`) {
      purgePendingScope(userId, scopeKey);
    }
  });
}

function queueCollectionOp(col, docId, op, userId, householdCode, sharedOverride = null) {
  if (!userId || !docId || !PENDING_COLLECTIONS.includes(col)) return 0;
  const safeId = safeCollectionDocId(docId);
  if (!safeId) return 0;
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  const all = readAllPendingCollections(userId);
  if (!all[col][scopeKey]) all[col][scopeKey] = { upserts: [], deletes: [], nextRev: 1 };
  const bucket = normalizePendingBucket(all[col][scopeKey]);
  const rev = bucket.nextRev;
  bucket.nextRev = rev + 1;
  bucket.upserts = bucket.upserts.filter(x => x.id !== safeId);
  bucket.deletes = bucket.deletes.filter(x => x.id !== safeId);
  if (op === 'upsert') bucket.upserts.push({ id: safeId, rev });
  else if (op === 'delete') bucket.deletes.push({ id: safeId, rev });
  else return 0;
  all[col][scopeKey] = bucket;
  writeAllPendingCollections(userId, all);
  return rev;
}

function clearCollectionOp(col, docId, op, userId, householdCode, sharedOverride = null, confirmedRev = null) {
  if (!userId || !docId || !PENDING_COLLECTIONS.includes(col)) return;
  const safeId = safeCollectionDocId(docId);
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  const all = readAllPendingCollections(userId);
  const bucket = all[col]?.[scopeKey];
  if (!bucket) return;
  const confirmed = confirmedRev === null || confirmedRev === undefined ? Infinity : Number(confirmedRev) || 0;
  if (op === 'upsert' || !op) {
    bucket.upserts = bucket.upserts.filter(x => !(x.id === safeId && x.rev <= confirmed));
  }
  if (op === 'delete' || !op) {
    bucket.deletes = bucket.deletes.filter(x => !(x.id === safeId && x.rev <= confirmed));
  }
  if (bucket.upserts.length === 0 && bucket.deletes.length === 0) delete all[col][scopeKey];
  else all[col][scopeKey] = bucket;
  writeAllPendingCollections(userId, all);
}

function applyPendingCollectionOverlay(col, cloudList, localList, userId, householdCode, sharedOverride = null) {
  const bucket = getPendingCollectionBucket(col, userId, householdCode, sharedOverride);
  if (bucket.upserts.length === 0 && bucket.deletes.length === 0) return cloudList;
  const upsertSet = new Set(bucket.upserts.map(x => x.id));
  const deleteSet = new Set(bucket.deletes.map(x => x.id));
  const localById = new Map();
  (Array.isArray(localList) ? localList : []).forEach(item => {
    if (item && item.id) localById.set(safeCollectionDocId(item.id), item);
  });
  const merged = [];
  const seen = new Set();
  (Array.isArray(cloudList) ? cloudList : []).forEach(item => {
    if (!item || !item.id) return;
    const id = safeCollectionDocId(item.id);
    if (deleteSet.has(id)) return;
    merged.push(upsertSet.has(id) && localById.has(id) ? localById.get(id) : item);
    seen.add(id);
  });
  bucket.upserts.forEach(entry => {
    if (seen.has(entry.id) || deleteSet.has(entry.id)) return;
    if (localById.has(entry.id)) {
      merged.push(localById.get(entry.id));
      seen.add(entry.id);
    }
  });
  return merged;
}

/* v148: protección central. Todo guardado local de una colección
   sincronizada compara la lista anterior persistida con la nueva y
   encola upserts/borrados, venga el cambio de la IA, de un editor, de
   una purga automática o de importar una copia. Los guardados que
   aplican un snapshot pasan { fromCloud: true } y no encolan. */
function stableCollectionJson(value) {
  try { return JSON.stringify(value) || ''; } catch (_) { return ''; }
}

function queueLocalCollectionDiff(col, previousList, nextList) {
  const user = cloudState.user;
  if (!user || !user.uid) return;
  if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(col)) return;
  const previousById = new Map();
  (Array.isArray(previousList) ? previousList : []).forEach(item => {
    if (item && item.id) previousById.set(safeCollectionDocId(item.id), item);
  });
  const nextIds = new Set();
  (Array.isArray(nextList) ? nextList : []).forEach(item => {
    if (!item || !item.id) return;
    const id = safeCollectionDocId(item.id);
    nextIds.add(id);
    const previous = previousById.get(id);
    if (!previous || stableCollectionJson(previous) !== stableCollectionJson(item)) {
      queueCollectionOp(col, id, 'upsert', user.uid, cloudState.householdCode, cloudState.sharedSections);
    }
  });
  previousById.forEach((item, id) => {
    if (!nextIds.has(id)) {
      queueCollectionOp(col, id, 'delete', user.uid, cloudState.householdCode, cloudState.sharedSections);
    }
  });
}

function readPersistedCollection(baseKey, guestKey) {
  try {
    const user = cloudState.user;
    const raw = (user && user.uid)
      ? (localStorage.getItem(getUserStorageKey(baseKey, user.uid)) ?? localStorage.getItem(baseKey))
      : localStorage.getItem(guestKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function persistCollectionLocal(col, list, baseKey, guestKey, errorMessage, options = {}) {
  const previous = options.fromCloud ? null : readPersistedCollection(baseKey, guestKey);
  try {
    const serialized = JSON.stringify(list);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(baseKey, cloudState.user.uid), serialized);
      localStorage.setItem(baseKey, serialized);
    } else {
      localStorage.setItem(guestKey, serialized);
    }
    if (!options.fromCloud) {
      queueLocalCollectionDiff(col, previous, list);
      scheduleHouseholdSummaryPublish();
    }
    return true;
  } catch (err) {
    console.error(errorMessage, err);
    showToast(errorMessage.replace('Error guardando ', 'No se pudieron guardar ').replace(' localmente:', ' en este dispositivo'));
    return false;
  }
}

function savePayslips(options = {}) {
  return persistCollectionLocal('payslips', payslips, KEYS.PAYSLIPS, KEYS.GUEST_PAYSLIPS,
    'Error guardando nóminas localmente:', options);
}

function saveDebts(options = {}) {
  return persistCollectionLocal('debts', debts, KEYS.DEBTS, KEYS.GUEST_DEBTS,
    'Error guardando deudas localmente:', options);
}

function saveSavingsGoals(options = {}) {
  return persistCollectionLocal('savings', savingsGoals, KEYS.SAVINGS, KEYS.GUEST_SAVINGS,
    'Error guardando ahorros localmente:', options);
}

function savePayslipBreakdowns(options = {}) {
  let previous = null;
  try {
    const user = cloudState.user;
    const raw = (user && user.uid)
      ? (localStorage.getItem(getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, user.uid)) ?? localStorage.getItem(KEYS.PAYSLIP_BREAKDOWNS))
      : null;
    previous = raw ? JSON.parse(raw) : {};
  } catch (_) { previous = {}; }
  try {
    const serialized = JSON.stringify(payslipBreakdowns);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.PAYSLIP_BREAKDOWNS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_PAYSLIP_BREAKDOWNS, serialized);
    }
    // El desglose viaja dentro del documento de la nómina: cambiarlo
    // encola el upsert de esa nómina hasta confirmación de nube.
    if (!options.fromCloud && cloudState.user && cloudState.user.uid
        && !(typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips'))) {
      const ids = new Set([...Object.keys(previous || {}), ...Object.keys(payslipBreakdowns || {})]);
      ids.forEach(id => {
        if (stableCollectionJson(previous?.[id] || null) === stableCollectionJson(payslipBreakdowns?.[id] || null)) return;
        if ((Array.isArray(payslips) ? payslips : []).some(p => safeCollectionDocId(p.id) === safeCollectionDocId(id))) {
          queueCollectionOp('payslips', id, 'upsert', cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
        }
      });
    }
    if (!options.fromCloud && typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('payslipBreakdowns');
    return true;
  } catch (err) {
    console.error('Error guardando desgloses de nómina localmente:', err);
    return false;
  }
}

function saveAiAuditReport(report) {
  try {
    const key = (cloudState.user && cloudState.user.uid)
      ? getUserStorageKey(KEYS.AI_AUDIT, cloudState.user.uid)
      : KEYS.GUEST_AI_AUDIT;
    if (report) {
      localStorage.setItem(key, JSON.stringify(report));
      if (cloudState.user) localStorage.setItem(KEYS.AI_AUDIT, JSON.stringify(report));
    } else {
      localStorage.removeItem(key);
      if (cloudState.user) localStorage.removeItem(KEYS.AI_AUDIT);
    }
  } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('aiAudit');
}

function saveTaxRules() {
  try { localStorage.setItem(KEYS.IRPF_RULES, JSON.stringify(taxRules)); } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('taxRules');
}

const CLOUD_CUSTOMIZATION_COLOR_KEYS = [
  'customButtonColorHex', 'customPositiveColorHex', 'customNegativeColorHex',
  'customNumberColorHex', 'customTextColorHex', 'customCardColorHex',
  'customPageBgColorHex', 'customAccentColorHex'
];

function sanitizeCloudCustomization(raw) {
  const def = defaultCustomization();
  const src = raw && typeof raw === 'object' ? raw : {};
  const validIdleValues = [0, 30, 60, 180];
  const parsedIdle = Number(src.autoPrivacyIdleSec);
  const out = {
    themeMode: ['SYSTEM', 'LIGHT', 'DARK', 'OLED_BLACK'].includes(src.themeMode) ? src.themeMode : def.themeMode,
    palette: PALETTES[src.palette] ? src.palette : def.palette,
    seasonalTheme: (src.seasonalTheme && SEASONAL_THEMES[src.seasonalTheme]) ? src.seasonalTheme : 'NONE',
    fullTheme: (src.fullTheme && FULL_THEMES[src.fullTheme]) ? src.fullTheme : 'NONE',
    fontFamily: (src.fontFamily && FONT_FAMILIES[src.fontFamily]) ? src.fontFamily : def.fontFamily,
    autoPrivacyOnBackground: Boolean(src.autoPrivacyOnBackground),
    autoPrivacyIdleSec: validIdleValues.includes(parsedIdle) ? parsedIdle : def.autoPrivacyIdleSec,
    backgroundMode: ['SOLID', 'GRADIENT', 'IMAGE'].includes(src.backgroundMode) ? src.backgroundMode : def.backgroundMode,
    wallpaperDataUrl: (typeof src.wallpaperDataUrl === 'string' && src.wallpaperDataUrl.length > 0 && src.wallpaperDataUrl.length <= 740000) ? src.wallpaperDataUrl : null,
    wallpaperSourceUrl: String(src.wallpaperSourceUrl || '').slice(0, 1024),
    wallpaperOverlayAlpha: clamp(Number(src.wallpaperOverlayAlpha ?? def.wallpaperOverlayAlpha), 0, 1),
    appIconMode: ['EURO_MONOGRAM', 'VECTOR_ICON', 'CUSTOM_IMAGE'].includes(src.appIconMode) ? src.appIconMode : def.appIconMode,
    vectorIcon: VECTOR_ICONS[src.vectorIcon] ? src.vectorIcon : def.vectorIcon,
    iconShape: ['ROUNDED', 'CIRCLE', 'SQUARE'].includes(src.iconShape) ? src.iconShape : def.iconShape,
    customIconDataUrl: (typeof src.customIconDataUrl === 'string' && src.customIconDataUrl.length > 0 && src.customIconDataUrl.length <= 175000) ? src.customIconDataUrl : null,
    customIconSourceUrl: String(src.customIconSourceUrl || '').slice(0, 1024),
    densityMode: ['COMFORTABLE', 'COMPACT'].includes(src.densityMode) ? src.densityMode : def.densityMode,
    fontScale: ['SM', 'MD', 'LG'].includes(src.fontScale) ? src.fontScale : def.fontScale
  };
  CLOUD_CUSTOMIZATION_COLOR_KEYS.forEach(k => {
    out[k] = parseHexColor(src[k]) || null;
  });
  if (out.backgroundMode === 'IMAGE' && !out.wallpaperDataUrl && !out.wallpaperSourceUrl) {
    out.backgroundMode = 'SOLID';
  }
  if (out.appIconMode === 'CUSTOM_IMAGE' && !out.customIconDataUrl && !out.customIconSourceUrl) {
    out.appIconMode = 'EURO_MONOGRAM';
  }
  return out;
}

function sanitizeCloudUiPrefs(raw) {
  const def = defaultUiPrefs();
  const src = raw && typeof raw === 'object' ? raw : {};
  const validTabKeys = new Set(ALL_TABS.map(t => t.key));
  const hiddenTabs = {};
  if (src.hiddenTabs && typeof src.hiddenTabs === 'object') {
    ALL_TABS.forEach(t => {
      if (src.hiddenTabs[t.key]) hiddenTabs[t.key] = true;
    });
    if (Object.keys(hiddenTabs).length >= ALL_TABS.length) {
      delete hiddenTabs[ALL_TABS[0].key];
    }
  }
  const rawPeriods = src.annualPeriodsOverride;
  const annualPeriodsOverride = (rawPeriods !== null && rawPeriods !== undefined && Number.isFinite(Number(rawPeriods)))
    ? Math.round(clamp(Number(rawPeriods), 1, 24))
    : null;
  const cloudMigrated = Boolean(src.homeTabMigrated);
  const resolvedStartupTab = validTabKeys.has(src.startupTab)
    ? ((!cloudMigrated && src.startupTab === 'SUELDO') ? def.startupTab : src.startupTab)
    : def.startupTab;
  const debtSortMode = ['FINISH', 'AMOUNT', 'CUSTOM'].includes(src.debtSortMode) ? src.debtSortMode : def.debtSortMode;
  const debtOrder = Array.isArray(src.debtOrder)
    ? Array.from(new Set(src.debtOrder.map(id => String(id || '').trim().slice(0, 80)).filter(Boolean))).slice(0, 150)
    : [];
  return {
    startupTab: resolvedStartupTab,
    homeTabMigrated: cloudMigrated,
    hiddenTabs,
    hiddenTabsUpdatedAt: Math.max(0, Number(src.hiddenTabsUpdatedAt) || 0),
    homeCardLayout: (() => { const allowed=['hero','kpis','charts','bottom']; const raw=Array.isArray(src.homeCardLayout)?src.homeCardLayout:[]; return [...new Set(raw.filter(k=>allowed.includes(k))), ...allowed.filter(k=>!raw.includes(k))]; })(),
    homeCardVisibility: (() => { const out={}; ['hero','kpis','charts','bottom'].forEach(k=>{ if(src.homeCardVisibility && src.homeCardVisibility[k] === false) out[k]=false; }); return out; })(),
    homeWidgetLayout: (() => { const allowed=['calendar','fx','hero','health','inflation','vat','quick-edit','debts','savings','upcoming','chart-donut','chart-income-budget','chart-net-history','chart-free-months','chart-category-compare','chart-savings-goals','chart-debts-compare','chart-payslip-gross-net','chart-budget-months']; const raw=Array.isArray(src.homeWidgetLayout)?src.homeWidgetLayout:[]; return [...new Set(raw.filter(k=>allowed.includes(k)))].slice(0, allowed.length); })(),
    homeWidgetVisibility: (() => { const out={}; ['calendar','fx','hero','health','inflation','vat','quick-edit','debts','savings','upcoming','chart-donut','chart-income-budget','chart-net-history','chart-free-months','chart-category-compare','chart-savings-goals','chart-debts-compare','chart-payslip-gross-net','chart-budget-months'].forEach(k=>{ if(src.homeWidgetVisibility && k in src.homeWidgetVisibility) out[k]=src.homeWidgetVisibility[k] !== false; }); return out; })(),
    cleanSectionsHidden: (() => { const out={}; const rawMap=src.cleanSectionsHidden; const allowed={SUELDO:['perfiles','neto','devengos-concepto','historial','devengos','deducciones','adicionales','resumen'],PRESUPUESTO:['principal','objetivo','suscripciones'],AHORROS:['resumen','metas'],DEUDAS:['linea-tiempo','lista','resumen'],NOMINAS:['subir','promedios','acumulado','grafico','mejor-trimestre','fiscal','guardadas','irpf'],SIMULADOR:['actual','oferta','resultado','notas'],CALENDARIO:['resumen-mes','leyenda','garantias','horas','resumen-etiqueta']}; if(rawMap && typeof rawMap==='object' && !Array.isArray(rawMap)){ Object.entries(allowed).forEach(([tab,keys])=>{ const m=rawMap[tab]; if(!m||typeof m!=='object') return; keys.forEach(k=>{ if(m[k]){ out[tab]=out[tab]||{}; out[tab][k]=true; } }); }); } return out; })(),
    homeWidgetValueChoice: (() => { const out={}; const rawMap=src.homeWidgetValueChoice; if(rawMap && typeof rawMap==='object' && !Array.isArray(rawMap)){ ['calendar','fx','hero','health','inflation','vat','quick-edit','debts','savings','upcoming','chart-donut','chart-income-budget','chart-net-history','chart-free-months','chart-category-compare','chart-savings-goals','chart-debts-compare','chart-payslip-gross-net','chart-budget-months'].forEach(k=>{ const v=String(rawMap[k]||'').trim(); if(/^[a-z0-9-]{1,32}$/.test(v)) out[k]=v; }); } return out; })(),
    homeQuickEditByScope: (() => { const out={}; const rawMap=src.homeQuickEditByScope; if(rawMap && typeof rawMap==='object' && !Array.isArray(rawMap)){ Object.entries(rawMap).slice(0,12).forEach(([scope,cfg])=>{ if(!cfg || typeof cfg!=='object') return; const source=cfg.source==='salary'||cfg.source==='budget'?cfg.source:''; const kind=['earning','deduction','category'].includes(cfg.kind)?cfg.kind:''; const itemId=String(cfg.itemId||'').slice(0,80); const subId=String(cfg.subId||'').slice(0,80); if(!source||!kind||!itemId) return; if(source==='salary'&&kind==='category') return; if(source==='budget'&&kind!=='category') return; if(kind==='deduction'&&subId) return; out[String(scope).slice(0,120)]={source,kind,itemId,subId,salaryProfileId:source==='salary'?String(cfg.salaryProfileId||'').slice(0,80):''}; }); } return out; })(),
    privacyMode: Boolean(src.privacyMode),
    payersMode: src.payersMode === 'MULTIPLE_PAYERS' ? 'MULTIPLE_PAYERS' : 'ONE_PAYER',
    annualPeriodsOverride,
    earningsExpanded: Boolean(src.earningsExpanded),
    deductionsExpanded: Boolean(src.deductionsExpanded),
    partnersExpanded: Boolean(src.partnersExpanded),
    payslipsExpanded: Boolean(src.payslipsExpanded),
    payslipAveragesExpanded: Boolean(src.payslipAveragesExpanded),
    showBrackets: Boolean(src.showBrackets),
    debtsExpanded: Boolean(src.debtsExpanded),
    debtSortMode,
    debtOrder,
    savingsFilter: String(src.savingsFilter || def.savingsFilter).slice(0, 24),
    savingsSortMode: String(src.savingsSortMode || def.savingsSortMode).slice(0, 24),
    savingsGoalsExpanded: Boolean(src.savingsGoalsExpanded),
    summaryStripCollapsed: Boolean(src.summaryStripCollapsed),
    budgetViewMode: String(src.budgetViewMode || def.budgetViewMode).slice(0, 24),
    budgetSortByAmount: Boolean(src.budgetSortByAmount),
    homeSavingsExpanded: Boolean(src.homeSavingsExpanded),
    homeUpcomingExpanded: Boolean(src.homeUpcomingExpanded),
    simCurAdvExpanded: Boolean(src.simCurAdvExpanded),
    simOffAdvExpanded: Boolean(src.simOffAdvExpanded),
    simCurBreakdownExpanded: Boolean(src.simCurBreakdownExpanded),
    simOffBreakdownExpanded: Boolean(src.simOffBreakdownExpanded),
    calSyncEnabled: Boolean(src.calSyncEnabled),
    calSyncStart: /^\d{4}-\d{2}-\d{2}$/.test(String(src.calSyncStart || '').trim()) ? String(src.calSyncStart).trim() : '',
    calSyncEnd: /^\d{4}-\d{2}-\d{2}$/.test(String(src.calSyncEnd || '').trim()) ? String(src.calSyncEnd).trim() : '',
    calSyncExpanded: Boolean(src.calSyncExpanded)
  };
}

function sanitizeCalendarForCloud(state) {
  const norm = normalizeCalendarState(state);
  const safeTags = norm.tags.slice(0, 40).map((t, i) => ({
    id: String(t.id || `tag_${i}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40),
    name: String(t.name || 'Etiqueta').trim().slice(0, 40) || 'Etiqueta',
    color: normalizeHex6(t.color, '#4F46E5'),
    emoji: String(t.emoji || '').slice(0, 12)
  }));
  const safeDays = {};
  Object.entries(norm.days || {}).slice(-2000).forEach(([k, v]) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') {
      const entry = { tagIds: Array.isArray(v.tagIds) ? v.tagIds.slice(0, 12) : [] };
      if (v.color && /^#[0-9A-Fa-f]{6}$/.test(v.color)) entry.color = v.color.toUpperCase();
      if (v.note) entry.note = String(v.note).slice(0, 280);
      if (v.autoPayday === true && entry.tagIds.length > 0) entry.autoPayday = true;
      if (entry.tagIds.length > 0 || entry.color || entry.note) {
        safeDays[k] = entry;
      }
    }
  });
  return { tags: safeTags, days: safeDays, paydayRule: normalizeCalendarPaydayRule(norm.paydayRule),
    warranties: normalizeCalendarWarranties(norm.warranties) };
}

function hasPendingAppearanceSync(userId) {
  return readPendingDocSyncRev(KEYS.APPEARANCE_PENDING, userId) > 0;
}

/* v292: un calendario de la nube SIN días nunca pisa uno local con
   días (documento vacío/viejo sembrado antes de que la sincronización
   funcionara borraba todo al aplicarse). Se conserva lo local y se
   republica. Antes de cualquier pisada con días, copia local previa. */
function calendarDayCount(state) {
  return state && state.days && typeof state.days === 'object'
    ? Object.keys(state.days).length : 0;
}
function guardEmptyCloudCalendar(nextCal, userId) {
  if (calendarDayCount(nextCal) === 0 && calendarDayCount(calendarState) > 0) {
    console.warn('Calendario nube vacío ignorado: se conserva el local con días');
    try { scheduleCalendarCloudSave(false); } catch (_) {}
    return true;
  }
  if (userId && calendarDayCount(calendarState) > 0
      && stableCollectionJson(nextCal) !== stableCollectionJson(calendarState)) {
    try {
      localStorage.setItem(`economia_calendar_previo_v292:${userId}`,
        JSON.stringify({ at: Date.now(), calendarState }));
    } catch (_) {}
  }
  return false;
}
/* v293: misma guarda que v292 para Sueldo/Presupuesto (finance
   current) y Supermercados: un documento de nube vacío/todo en cero
   nunca pisa datos locales con contenido; se conserva lo local y se
   republica. Antes de cualquier pisada con contenido distinto, copia
   local previa. Contrapartida (igual que Calendario): poner todo a
   cero o borrar todos los tickets en otro dispositivo no se
   propagaría a este. */
function financeStateHasAmounts(state) {
  if (!state || typeof state !== 'object') return false;
  const nz = v => Math.abs(Number(v) || 0) > 0.005;
  if (nz(state.baremoGeneral)) return true;
  if ((state.earnings || []).some(e => e && (nz(e.amount) || nz((Number(e.quantity) || 0) * (Number(e.rate) || 0))))) return true;
  if ((state.partnerSalaries || []).some(e => e && nz(e.amount))) return true;
  return (state.categories || []).some(c => c && ((c.values || []).some(nz)
    || (c.subItems || []).some(sub => sub && (sub.values || []).some(nz))));
}
function guardEmptyCloudFinance(nextState, userId, householdCode, activeShared, canRepublish = true) {
  if (!financeStateHasAmounts(nextState) && financeStateHasAmounts(financeState)) {
    console.warn('Finance nube vacío ignorado: se conserva el local con importes');
    if (canRepublish) try {
      latestFinanceSaveRev++;
      markPendingFinanceSync(userId, householdCode, latestFinanceSaveRev, activeShared, 'current');
      scheduleCloudFinanceSave(false);
    } catch (_) {}
    return true;
  }
  if (userId && financeStateHasAmounts(financeState)
      && stableCollectionJson(nextState) !== stableCollectionJson(financeState)) {
    try {
      localStorage.setItem(`economia_finance_previo_v293:${userId}`,
        JSON.stringify({ at: Date.now(), financeState }));
    } catch (_) {}
  }
  return false;
}
function supermarketsTicketCount(state) {
  return state && Array.isArray(state.tickets) ? state.tickets.length : 0;
}
function guardEmptyCloudSupermarkets(nextState, userId, canRepublish = true) {
  if (supermarketsTicketCount(nextState) === 0 && supermarketsTicketCount(supermarketsState) > 0) {
    console.warn('Supermercados nube vacío ignorado: se conserva el local con tickets');
    if (canRepublish) {
      try { scheduleSupermarketsCloudSave(false); } catch (_) {}
    }
    return true;
  }
  if (userId && supermarketsTicketCount(supermarketsState) > 0
      && stableCollectionJson(nextState) !== stableCollectionJson(supermarketsState)) {
    try {
      localStorage.setItem(`economia_supermercados_previo_v293:${userId}`,
        JSON.stringify({ at: Date.now(), supermarketsState }));
    } catch (_) {}
  }
  return false;
}

/* v298: aplicar la nube de Supermercados fusionando por ticket
   (mergeSupermarketsStates), nunca pisando el documento entero.
   Antes ganaba el último documento en llegar (propio u hogar, sin
   comparar antigüedad): una nube vieja hacía desaparecer el
   ticket nuevo y resucitaba el borrado. Con la fusión, lo que la
   nube no trae se conserva y se republica, y las marcas de
   borrado impiden la resurrección. Copia previa antes de cambiar
   lo local. Solo republica quien puede escribir. */
function supermarketsStatesEqual(a, b) {
  const strip = s => stableCollectionJson({ ...normalizeSupermarketsState(s), updatedAtMillis: 0 });
  return strip(a) === strip(b);
}
function applyMergedSupermarkets(cloudState, userId, canRepublish) {
  const merged = mergeSupermarketsStates(supermarketsState, cloudState);
  const localChanged = !supermarketsStatesEqual(merged, supermarketsState);
  if (localChanged) {
    if (userId && supermarketsTicketCount(supermarketsState) > 0) {
      try {
        localStorage.setItem(`economia_supermercados_previo_v298:${userId}`,
          JSON.stringify({ at: Date.now(), supermarketsState }));
      } catch (_) {}
    }
    supermarketsState = merged;
    saveSupermarketsState(false, true);
  }
  if (canRepublish && !supermarketsStatesEqual(merged, cloudState)) {
    try { scheduleSupermarketsCloudSave(false); } catch (_) {}
  }
  return localChanged;
}

/* v294: misma guarda que v292/v293 para el resto de secciones:
   Nóminas/Deudas/Ahorro, accountData, finance base y vista filtrada.
   Una nube vacía nunca pisa datos locales con contenido; se conserva
   lo local y se republica solo donde se puede escribir (nunca
   solo-ver). Antes de cualquier pisada distinta, copia local previa.
   Contrapartida aceptada: vaciar a propósito desde otro dispositivo
   no se propaga a un dispositivo que aún tiene los datos. */
function accountSectionHasContent(json) {
  const text = String(json ?? '').trim();
  if (!text || text === '0' || text === 'false' || text === 'null') return false;
  let value;
  try { value = JSON.parse(text); } catch (_) { return true; }
  const meaningful = v => {
    if (v === null || v === undefined || v === false) return false;
    if (typeof v === 'number') return v !== 0;
    if (typeof v === 'string') return v.trim() !== '' && v.trim() !== '0';
    if (Array.isArray(v)) return v.some(meaningful);
    if (typeof v === 'object') return Object.values(v).some(meaningful);
    return Boolean(v);
  };
  return meaningful(value);
}
function guardEmptyCloudAccountSection(section, cloudJson, localJson, userId) {
  if (!accountSectionHasContent(cloudJson) && accountSectionHasContent(localJson)) {
    console.warn('accountData nube vacía ignorada:', section);
    return true;
  }
  if (userId && accountSectionHasContent(localJson) && String(cloudJson ?? '') !== String(localJson ?? '')) {
    try {
      localStorage.setItem(`economia_account_previo_v294:${userId}:${section}`,
        JSON.stringify({ at: Date.now(), json: String(localJson) }));
    } catch (_) {}
  }
  return false;
}
function guardEmptyCloudCollection(col, cloudList, localList, userId, householdCode, activeShared, republish) {
  const local = Array.isArray(localList) ? localList : [];
  const bucket = getPendingCollectionBucket(col, userId, householdCode, activeShared);
  const deleteSet = new Set(bucket.deletes.map(x => x.id));
  const survivors = local.filter(item => item && item.id && !deleteSet.has(safeCollectionDocId(item.id)));
  if ((!Array.isArray(cloudList) || cloudList.length === 0) && survivors.length > 0) {
    console.warn(col, 'nube vacía ignorada: se conserva lo local');
    const readOnly = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(col);
    if (!readOnly && typeof republish === 'function') survivors.forEach(item => republish(item));
    return true;
  }
  if (userId && local.length > 0
      && stableCollectionJson(cloudList) !== stableCollectionJson(local)) {
    try {
      localStorage.setItem(`economia_${col}_previo_v294:${userId}`,
        JSON.stringify({ at: Date.now(), items: local }));
    } catch (_) {}
  }
  return false;
}
function guardEmptyCloudFinanceBase(nextBase, localBase, userId, householdCode, activeShared, canRepublish = true) {
  if (!financeStateHasAmounts(nextBase) && financeStateHasAmounts(localBase)) {
    console.warn('Finance base nube vacía ignorada: se conserva la local');
    if (canRepublish) {
      try { saveConfigToCloud('base', localBase, householdCode, null, activeShared); } catch (_) {}
    }
    return true;
  }
  if (userId && financeStateHasAmounts(localBase)
      && stableCollectionJson(nextBase) !== stableCollectionJson(localBase)) {
    try {
      localStorage.setItem(`economia_finance_base_previo_v294:${userId}`,
        JSON.stringify({ at: Date.now(), financeState: localBase }));
    } catch (_) {}
  }
  return false;
}
function financeSalaryHasAmounts(state) {
  if (!state) return false;
  const nz = v => Math.abs(Number(v) || 0) > 0.005;
  return nz(state.baremoGeneral)
    || (state.earnings || []).some(e => e && (nz(e.amount) || nz((Number(e.quantity) || 0) * (Number(e.rate) || 0))))
    || (state.partnerSalaries || []).some(e => e && nz(e.amount));
}
function financeBudgetHasAmounts(state) {
  if (!state) return false;
  const nz = v => Math.abs(Number(v) || 0) > 0.005;
  return (state.categories || []).some(c => c && ((c.values || []).some(nz)
    || (c.subItems || []).some(sub => sub && (sub.values || []).some(nz))));
}
/* Vista filtrada: solo se protegen las partes en detalle; un resumen
   (solo totales) puede venir sin ítems legítimamente. Nunca republica:
   quien mira filtrado no escribe el finance del hogar. */
function guardEmptyCloudFilteredFinance(cloudOnly, levels, userId) {
  const salaryWiped = levels?.salary === 'detail'
    && !financeSalaryHasAmounts(cloudOnly) && financeSalaryHasAmounts(financeState);
  const budgetWiped = levels?.budget === 'detail'
    && !financeBudgetHasAmounts(cloudOnly) && financeBudgetHasAmounts(financeState);
  if (salaryWiped || budgetWiped) {
    console.warn('Finance filtrado nube vacío ignorado: se conserva lo local');
    return true;
  }
  if (userId && financeStateHasAmounts(financeState)
      && stableCollectionJson(cloudOnly) !== stableCollectionJson(financeState)) {
    try {
      localStorage.setItem(`economia_finance_filtrado_previo_v294:${userId}`,
        JSON.stringify({ at: Date.now(), financeState }));
    } catch (_) {}
  }
  return false;
}
function hasPendingCalendarSync(userId) {
  return readPendingDocSyncRev(KEYS.CALENDAR_PENDING, userId) > 0
    || (typeof readCalendarPendingQueue === 'function'
      && readCalendarPendingQueue(userId).length > 0);
}

async function runFirestoreWithTimeout(opName, docPath, fn, timeoutMs = 10000) {
  const opId = `op_${++syncDiagSeq}_${Date.now()}`;
  const startTs = Date.now();
  activePendingCloudOps.set(opId, { op: opName, path: docPath, startedAt: startTs, status: 'running' });

  let timer = null;
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Timeout de sincronización (${timeoutMs}ms) en ${docPath}`));
      }, timeoutMs);
    });

    const res = await Promise.race([fn(), timeoutPromise]);
    const elapsed = Date.now() - startTs;
    activePendingCloudOps.delete(opId);
    return res;
  } catch (err) {
    const elapsed = Date.now() - startTs;
    activePendingCloudOps.delete(opId);
    console.warn(`[SyncDiag] ERROR/TIMEOUT ${opName} @ ${docPath} after ${elapsed}ms:`, err?.code || 'ERR', err?.message || err);
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function flushAppearanceToCloud() {
  if (!fb.ready || !fb.db || !cloudState.user || !cloudState.user.uid) return false;
  if (appearanceCloudInFlight) {
    appearanceCloudQueued = true;
    return false;
  }
  if (appearanceCloudTimer) {
    clearTimeout(appearanceCloudTimer);
    appearanceCloudTimer = null;
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const docRef = fns.doc(fb.db, 'users', userId, 'profile', 'appearance');
  const cloudCustom = sanitizeCloudCustomization(customization);
  const cloudPrefs = sanitizeCloudUiPrefs(uiPrefs);
  const revAtStart = Math.max(latestAppearanceSaveRev, readPendingDocSyncRev(KEYS.APPEARANCE_PENDING, userId), 1);
  latestAppearanceSaveRev = Math.max(latestAppearanceSaveRev, revAtStart);
  markPendingDocSync(KEYS.APPEARANCE_PENDING, userId, revAtStart);

  appearanceCloudInFlight = true;
  try {
    // One idempotent upsert replaces the existence read + update/set sequence.
    // Firestore owns its offline queue; do not race the write against a UI timeout.
    await fns.setDoc(docRef, {
      userId,
      customization: cloudCustom,
      uiPrefs: cloudPrefs,
      updatedAt: fns.serverTimestamp()
    }, { merge: true });
    appearanceCloudExists = true;

    
    syncedAppearanceSaveRev = Math.max(syncedAppearanceSaveRev, revAtStart);
    clearPendingDocSync(KEYS.APPEARANCE_PENDING, userId, revAtStart);
    appearanceCloudErrorAt = 0;
    appearanceCloudErrorMsg = '';
    appearanceRetryCount = 0;
    if (cloudState.status === 'error' && !hasPendingFinanceSyncForScope(userId, cloudState.householdCode)) {
      cloudState.status = 'synced';
      cloudState.error = '';
    }
    renderAuthAndSyncUI();
    if (typeof window.updateAppearanceSheetStatusBadge === 'function') {
      window.updateAppearanceSheetStatusBadge();
    }
    return true;
  } catch (err) {
    console.error('[SyncDiag] Error guardando apariencia en users/', userId, '/profile/appearance:', err);
    appearanceCloudErrorAt = Date.now();
    appearanceCloudErrorMsg = err?.message || 'Error al sincronizar apariencia';
    // Appearance sync is background-only: keep the local choice and retry quietly.
    appearanceRetryCount = Math.min(appearanceRetryCount + 1, 8);
    const backoffMs = Math.min(60000, 2000 * Math.pow(2, appearanceRetryCount - 1));
    clearTimeout(appearanceRetryTimer);
    appearanceRetryTimer = setTimeout(() => {
      appearanceRetryTimer = null;
      flushAppearanceToCloud();
    }, backoffMs);
    if (typeof window.updateAppearanceSheetStatusBadge === 'function') {
      window.updateAppearanceSheetStatusBadge();
    }
    return false;
  } finally {
    appearanceCloudInFlight = false;
    if (!appearanceCloudErrorAt && (appearanceCloudQueued || latestAppearanceSaveRev > syncedAppearanceSaveRev)) {
      appearanceCloudQueued = false;
      setTimeout(() => flushAppearanceToCloud(), 120);
    }
  }
}

function scheduleAppearanceCloudSave(immediate = false) {
  if (!cloudState.user || !cloudState.user.uid) return;
  latestAppearanceSaveRev = Math.max(latestAppearanceSaveRev, readPendingDocSyncRev(KEYS.APPEARANCE_PENDING, cloudState.user.uid)) + 1;
  markPendingDocSync(KEYS.APPEARANCE_PENDING, cloudState.user.uid, latestAppearanceSaveRev);
  appearanceCloudErrorAt = 0;
  appearanceCloudErrorMsg = '';
  clearTimeout(appearanceCloudTimer);
  clearTimeout(appearanceRetryTimer);
  appearanceRetryTimer = null;
  appearanceCloudTimer = setTimeout(() => {
    appearanceCloudTimer = null;
    flushAppearanceToCloud();
  }, immediate ? 50 : 500);
}

/* v178: pendiente de calendario por alcance con payload capturado al
   programar. Antes era único y un cambio Compartido/Propio confirmaba
   la edición contra el alcance equivocado. */
function calendarPendingQueueKey(userId) { return `${KEYS.CALENDAR_PENDING}_queue_${userId}`; }
function readCalendarPendingQueue(userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(calendarPendingQueueKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(e => e && e.payload) : [];
  } catch (_) { return []; }
}
function writeCalendarPendingQueue(userId, queue) {
  try {
    if (queue.length) localStorage.setItem(calendarPendingQueueKey(userId), JSON.stringify(queue));
    else localStorage.removeItem(calendarPendingQueueKey(userId));
  } catch (_) {}
}

function removeCalendarQueueEntry(userId, entry) {
  writeCalendarPendingQueue(userId, readCalendarPendingQueue(userId)
    .filter(e => !(e.scope === entry.scope && (e.code || '') === (entry.code || '')
      && Number(e.rev) === Number(entry.rev))));
}
function syncCalendarPendingRev(userId) {
  const queue = readCalendarPendingQueue(userId);
  if (queue.length) {
    markPendingDocSync(KEYS.CALENDAR_PENDING, userId,
      Math.max(...queue.map(e => Number(e.rev) || 1)));
  } else {
    clearPendingDocSync(KEYS.CALENDAR_PENDING, userId, Number.MAX_SAFE_INTEGER);
  }
}
async function flushCalendarToCloud() {
  if (!fb.ready || !fb.db || !cloudState.user || !cloudState.user.uid) return false;
  if (calendarCloudInFlight) {
    calendarCloudQueued = true;
    return false;
  }
  if (calendarCloudTimer) {
    clearTimeout(calendarCloudTimer);
    calendarCloudTimer = null;
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const docRef = fns.doc(fb.db, 'users', userId, 'calendar', 'main');
  // Lote B: cada entrada valida su alcance antes de escribir. Huérfana
  // (otro hogar) o bajada de nivel/rol: se purga y sigue la próxima.
  // Meta sin cargar: se conserva y se reintenta, no se descarta.
  let queueEntry = readCalendarPendingQueue(userId)[0] || null;
  while (queueEntry && queueEntry.scope === 'household') {
    const membership = getMembershipHouseholdCode();
    if (!queueEntry.code || queueEntry.code !== membership) {
      removeCalendarQueueEntry(userId, queueEntry);
      queueEntry = readCalendarPendingQueue(userId)[0] || null;
      continue;
    }
    if (!cloudState.householdMetaExists && !isHouseholdOwnerScope(queueEntry.code)) {
      syncCalendarPendingRev(userId);
      clearTimeout(calendarRetryTimer);
      calendarRetryTimer = setTimeout(() => {
        calendarRetryTimer = null;
        flushCalendarToCloud();
      }, 5000);
      return false;
    }
    if (!isHouseholdOwnerScope(queueEntry.code)
        && (getMembershipShareLevels().calendar !== 'detail'
          || cloudState.householdRole !== 'editor')) {
      removeCalendarQueueEntry(userId, queueEntry);
      queueEntry = readCalendarPendingQueue(userId)[0] || null;
      continue;
    }
    break;
  }
  syncCalendarPendingRev(userId);
  const rawPayload = queueEntry ? queueEntry.payload : sanitizeCalendarForCloud(calendarState);
  const payload = { ...rawPayload, paydayRule: normalizeCalendarPaydayRule(rawPayload?.paydayRule),
    warranties: normalizeCalendarWarranties(rawPayload?.warranties) };
  const revAtStart = queueEntry ? (Number(queueEntry.rev) || 1)
    : Math.max(latestCalendarSaveRev, readPendingDocSyncRev(KEYS.CALENDAR_PENDING, userId), 1);
  latestCalendarSaveRev = Math.max(latestCalendarSaveRev, revAtStart);
  markPendingDocSync(KEYS.CALENDAR_PENDING, userId, revAtStart);
  calendarCloudInFlight = true;
  try {
    const membership = getMembershipHouseholdCode();
    const calLevel = getMembershipShareLevels().calendar;
    const entryHousehold = Boolean(queueEntry && queueEntry.scope === 'household');
    const sharedViewNoEntry = !queueEntry && Boolean(membership
      && cloudState.dataView !== 'own' && calLevel !== 'none'
      && !isHouseholdOwnerScope(membership));
    if ((entryHousehold && !isHouseholdOwnerScope(queueEntry.code)) || sharedViewNoEntry) {
      const hhCode = entryHousehold ? queueEntry.code : membership;
      if (!cloudState.householdMetaExists) {
        calendarCloudErrorAt = Date.now(); // v314: evita bucle 120ms del finally
        clearTimeout(calendarRetryTimer);
        calendarRetryTimer = setTimeout(() => {
          calendarRetryTimer = null;
          flushCalendarToCloud();
        }, 5000);
        return false;
      }
      if (calLevel === 'detail' && cloudState.householdRole === 'editor') {
        await fns.setDoc(fns.doc(fb.db, 'households', hhCode, 'calendar', 'main'), {
          userId, tags: payload.tags, days: payload.days, paydayRule: payload.paydayRule, warranties: payload.warranties, updatedAt: fns.serverTimestamp()
        }, { merge: true });
      }
      // solo-ver / solo-total: nunca escribir el calendario del hogar
      // ni pisar el propio con el compartido.
      if (queueEntry) removeCalendarQueueEntry(userId, queueEntry);
      syncedCalendarSaveRev = Math.max(syncedCalendarSaveRev, revAtStart);
      syncCalendarPendingRev(userId);
      calendarCloudErrorAt = 0;
      calendarRetryCount = 0;
      return true;
    }
    let exists = calendarCloudExists;
    if (!exists) {
      const snap = await fns.getDoc(docRef);
      exists = snap.exists();
      calendarCloudExists = exists;
    }
    if (exists) {
      try {
        await fns.updateDoc(docRef, {
          tags: payload.tags,
          days: payload.days,
          paydayRule: payload.paydayRule,
          warranties: payload.warranties,
          updatedAt: fns.serverTimestamp()
        });
      } catch (updErr) {
        const code = String(updErr?.code || '');
        const msg = String(updErr?.message || '').toLowerCase();
        if (code === 'not-found' || msg.includes('no document to update')) {
          await fns.setDoc(docRef, {
            userId,
            tags: payload.tags,
            days: payload.days,
            paydayRule: payload.paydayRule,
            warranties: payload.warranties,
            createdAt: fns.serverTimestamp(),
            updatedAt: fns.serverTimestamp()
          });
          calendarCloudExists = true;
        } else {
          throw updErr;
        }
      }
    } else {
      await fns.setDoc(docRef, {
        userId,
        tags: payload.tags,
        days: payload.days,
        paydayRule: payload.paydayRule,
        warranties: payload.warranties,
        createdAt: fns.serverTimestamp(),
        updatedAt: fns.serverTimestamp()
      });
      calendarCloudExists = true;
    }
    // v179 + lote B: el titular publica el calendario del hogar solo
    // si la entrada es de ESE hogar (una entrada vieja de otro hogar
    // no se publica en el nuevo).
    const publishCode = queueEntry ? (queueEntry.code || '') : membership;
    if (publishCode && publishCode === membership && isHouseholdOwnerScope(publishCode)) {
      // v314: sin tragar el error (como supermercados v298): si la
      // publicación al hogar falla, la cola queda pendiente y reintenta.
      await fns.setDoc(fns.doc(fb.db, 'households', publishCode, 'calendar', 'main'), {
        userId, tags: payload.tags, days: payload.days, paydayRule: payload.paydayRule, warranties: payload.warranties, updatedAt: fns.serverTimestamp()
      }, { merge: true });
    }
    if (queueEntry) removeCalendarQueueEntry(userId, queueEntry);
    syncedCalendarSaveRev = Math.max(syncedCalendarSaveRev, revAtStart);
    syncCalendarPendingRev(userId);
    calendarCloudErrorAt = 0;
    calendarCloudErrorMsg = '';
    calendarRetryCount = 0;
    return true;
  } catch (err) {
    console.error('Error guardando calendario en Firestore:', err);
    calendarCloudErrorAt = Date.now();
    calendarCloudErrorMsg = err?.message || 'Error al sincronizar calendario';
    calendarRetryCount = Math.min(calendarRetryCount + 1, 8);
    const backoffMs = Math.min(60000, 2000 * Math.pow(2, calendarRetryCount - 1));
    clearTimeout(calendarRetryTimer);
    calendarRetryTimer = setTimeout(() => {
      calendarRetryTimer = null;
      flushCalendarToCloud();
    }, backoffMs);
    return false;
  } finally {
    calendarCloudInFlight = false;
    if (!calendarCloudErrorAt && (calendarCloudQueued
        || readCalendarPendingQueue(userId).length > 0
        || latestCalendarSaveRev > syncedCalendarSaveRev)) {
      calendarCloudQueued = false;
      setTimeout(() => flushCalendarToCloud(), 120);
    }
  }
}

function scheduleCalendarCloudSave(immediate = false) {
  if (!cloudState.user || !cloudState.user.uid) return;
  const userId = cloudState.user.uid;
  latestCalendarSaveRev = Math.max(latestCalendarSaveRev, readPendingDocSyncRev(KEYS.CALENDAR_PENDING, userId)) + 1;
  markPendingDocSync(KEYS.CALENDAR_PENDING, userId, latestCalendarSaveRev);
  const hhCode = getMembershipHouseholdCode();
  const sharedEditor = Boolean(hhCode && cloudState.dataView !== 'own'
    && getMembershipShareLevels().calendar === 'detail'
    && !isHouseholdOwnerScope(hhCode) && cloudState.householdRole === 'editor');
  const entry = {
    scope: sharedEditor ? 'household' : 'own',
    // Lote B: la entrada del titular lleva su hogar para no publicar
    // un calendario viejo en un hogar nuevo al cambiar.
    code: sharedEditor || (hhCode && isHouseholdOwnerScope(hhCode)) ? hhCode : '',
    payload: sanitizeCalendarForCloud(calendarState),
    rev: latestCalendarSaveRev
  };
  // Pendientes por alcance: una entrada por (alcance, hogar).
  const queue = readCalendarPendingQueue(userId)
    .filter(e => !(e.scope === entry.scope && (e.code || '') === entry.code));
  queue.push(entry);
  writeCalendarPendingQueue(userId, queue);
  calendarCloudErrorAt = 0;
  calendarCloudErrorMsg = '';
  clearTimeout(calendarCloudTimer);
  clearTimeout(calendarRetryTimer);
  calendarRetryTimer = null;
  calendarCloudTimer = setTimeout(() => {
    calendarCloudTimer = null;
    flushCalendarToCloud();
  }, immediate ? 80 : 600);
}

function saveCustomization(skipCloud = false) {
  try {
    const serialized = JSON.stringify(customization);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.CUSTOMIZATION, cloudState.user.uid), serialized);
    } else {
      localStorage.setItem(KEYS.CUSTOMIZATION, serialized);
    }
  } catch (_) {}
  if (!skipCloud && cloudState.user && cloudState.user.uid) {
    appearanceCloudErrorAt = 0;
    scheduleAppearanceCloudSave(false);
  }
  if (!skipCloud && typeof scheduleAccountDataSync === 'function') {
    scheduleAccountDataSync('uiSession');
    scheduleAccountDataSync('hiddenTabs');
  }
}

function saveUiPrefs(skipCloud = false) {
  if (!skipCloud) rememberLocalHiddenTabs();
  try {
    const serialized = JSON.stringify(uiPrefs);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.UI_PREFS, cloudState.user.uid), serialized);
    }
    localStorage.setItem(KEYS.UI_PREFS, serialized);
  } catch (_) {}
  if (!skipCloud && cloudState.user && cloudState.user.uid) {
    appearanceCloudErrorAt = 0;
    scheduleAppearanceCloudSave(false);
    // v228: budgetFocusMonthIdx viaja en uiSession; sin esto la nube
    // conservaba el mes anterior y lo reponía sobre el recién elegido.
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('uiSession');
  }
}

function saveCalendarState(immediateCloud = false, skipCloud = false) {
  // v177: en vista Compartido con calendario compartido, el calendario en
  // pantalla es el del hogar: no pisar el calendario propio guardado.
  const sharedCalendarView = Boolean(cloudState.user && getMembershipHouseholdCode()
    && cloudState.dataView !== 'own' && getMembershipShareLevels().calendar !== 'none'
    && !isHouseholdOwnerScope(getMembershipHouseholdCode()));
  try {
    const serialized = JSON.stringify(calendarState);
    if (sharedCalendarView) {
      // solo memoria; lo propio queda intacto en su clave
    } else if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.CALENDAR, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_CALENDAR, serialized);
    }
  } catch (err) {
    console.error('Error guardando calendario localmente:', err);
    showToast('No se pudo guardar el calendario en este dispositivo');
  }
  const calendarReadOnly = sharedCalendarView
    && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('calendar');
  if (!skipCloud && cloudState.user && cloudState.user.uid && !calendarReadOnly) {
    calendarCloudErrorAt = 0;
    scheduleCalendarCloudSave(immediateCloud);
    scheduleHouseholdSummaryPublish();
  }
  // v178: el calendario compartido solo-ver no debe sincronizar días
  // del titular sobre los perfiles de sueldo propios.
  if (!skipCloud && !calendarReadOnly && typeof applyCalendarSyncToAllProfiles === 'function') {
    applyCalendarSyncToAllProfiles();
  }
}

/* v233: supermercados, mismo patrón que calendario: documento propio
   users/{uid}/supermarkets/main y, en detalle, el del hogar
   households/{code}/supermarkets/main. El contenido viaja como
   dataJson acotado (como salaryProfiles); con solo-total/no-compartir
   las reglas deniegan la lectura del detalle. */
function supermarketsPendingQueueKey(userId) { return `${KEYS.SUPERMARKETS_PENDING}_queue_${userId}`; }
function readSupermarketsPendingQueue(userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(supermarketsPendingQueueKey(userId)) || '[]');
    return Array.isArray(parsed) ? parsed.filter(e => e && e.payload) : [];
  } catch (_) { return []; }
}
function writeSupermarketsPendingQueue(userId, queue) {
  try {
    if (queue.length) localStorage.setItem(supermarketsPendingQueueKey(userId), JSON.stringify(queue));
    else localStorage.removeItem(supermarketsPendingQueueKey(userId));
  } catch (_) {}
}
function removeSupermarketsQueueEntry(userId, entry) {
  writeSupermarketsPendingQueue(userId, readSupermarketsPendingQueue(userId)
    .filter(e => !(e.scope === entry.scope && (e.code || '') === (entry.code || '')
      && Number(e.rev) === Number(entry.rev))));
}
function syncSupermarketsPendingRev(userId) {
  const queue = readSupermarketsPendingQueue(userId);
  if (queue.length) {
    markPendingDocSync(KEYS.SUPERMARKETS_PENDING, userId,
      Math.max(...queue.map(e => Number(e.rev) || 1)));
  } else {
    clearPendingDocSync(KEYS.SUPERMARKETS_PENDING, userId, Number.MAX_SAFE_INTEGER);
  }
}
function hasPendingSupermarketsSync(userId) {
  return readPendingDocSyncRev(KEYS.SUPERMARKETS_PENDING, userId) > 0
    || readSupermarketsPendingQueue(userId).length > 0;
}
async function flushSupermarketsToCloud() {
  if (!fb.ready || !fb.db || !cloudState.user || !cloudState.user.uid) return false;
  if (supermarketsCloudInFlight) { supermarketsCloudQueued = true; return false; }
  if (supermarketsCloudTimer) { clearTimeout(supermarketsCloudTimer); supermarketsCloudTimer = null; }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  let queueEntry = readSupermarketsPendingQueue(userId)[0] || null;
  while (queueEntry && queueEntry.scope === 'household') {
    const membership = getMembershipHouseholdCode();
    if (!queueEntry.code || queueEntry.code !== membership) {
      removeSupermarketsQueueEntry(userId, queueEntry);
      queueEntry = readSupermarketsPendingQueue(userId)[0] || null;
      continue;
    }
    if (!cloudState.householdMetaExists && !isHouseholdOwnerScope(queueEntry.code)) {
      syncSupermarketsPendingRev(userId);
      clearTimeout(supermarketsRetryTimer);
      supermarketsRetryTimer = setTimeout(() => {
        supermarketsRetryTimer = null;
        flushSupermarketsToCloud();
      }, 5000);
      return false;
    }
    if (!isHouseholdOwnerScope(queueEntry.code)
        && (getMembershipShareLevels().supermarkets !== 'detail'
          || cloudState.householdRole !== 'editor')) {
      removeSupermarketsQueueEntry(userId, queueEntry);
      queueEntry = readSupermarketsPendingQueue(userId)[0] || null;
      continue;
    }
    break;
  }
  syncSupermarketsPendingRev(userId);
  const dataJson = queueEntry ? String(queueEntry.payload)
    : JSON.stringify(normalizeSupermarketsState(supermarketsState));
  const revAtStart = queueEntry ? (Number(queueEntry.rev) || 1)
    : Math.max(latestSupermarketsSaveRev, readPendingDocSyncRev(KEYS.SUPERMARKETS_PENDING, userId), 1);
  latestSupermarketsSaveRev = Math.max(latestSupermarketsSaveRev, revAtStart);
  markPendingDocSync(KEYS.SUPERMARKETS_PENDING, userId, revAtStart);
  supermarketsCloudInFlight = true;
  try {
    const membership = getMembershipHouseholdCode();
    const level = getMembershipShareLevels().supermarkets;
    const entryHousehold = Boolean(queueEntry && queueEntry.scope === 'household');
    const sharedViewNoEntry = !queueEntry && Boolean(membership
      && cloudState.dataView !== 'own' && level !== 'none'
      && !isHouseholdOwnerScope(membership));
    if ((entryHousehold && !isHouseholdOwnerScope(queueEntry.code)) || sharedViewNoEntry) {
      const hhCode = entryHousehold ? queueEntry.code : membership;
      if (!cloudState.householdMetaExists) {
        supermarketsCloudErrorAt = Date.now(); // v314: evita bucle 120ms del finally
        clearTimeout(supermarketsRetryTimer);
        supermarketsRetryTimer = setTimeout(() => {
          supermarketsRetryTimer = null;
          flushSupermarketsToCloud();
        }, 5000);
        return false;
      }
      if (level === 'detail' && cloudState.householdRole === 'editor') {
        await fns.setDoc(fns.doc(fb.db, 'households', hhCode, 'supermarkets', 'main'), {
          userId, updatedBy: userId, dataJson,
          updatedAtMs: Date.now(), updatedAt: fns.serverTimestamp()
        }, { merge: true });
      }
      // solo-ver / solo-total: nunca escribir lo del hogar ni pisar lo propio.
      if (queueEntry) removeSupermarketsQueueEntry(userId, queueEntry);
      syncedSupermarketsSaveRev = Math.max(syncedSupermarketsSaveRev, revAtStart);
      syncSupermarketsPendingRev(userId);
      supermarketsCloudErrorAt = 0;
      supermarketsRetryCount = 0;
      return true;
    }
    await fns.setDoc(fns.doc(fb.db, 'users', userId, 'supermarkets', 'main'), {
      userId, updatedBy: userId, dataJson,
      updatedAtMs: Date.now(), updatedAt: fns.serverTimestamp()
    }, { merge: true });
    const publishCode = queueEntry ? (queueEntry.code || '') : membership;
    // v298: publicar al hogar solo si el detalle está compartido, y
    // sin tragar el error: antes un fallo acá dejaba el hogar viejo
    // y la cola se daba por subida; al volver, ese documento viejo
    // pisaba lo nuevo. Si falla, la cola queda pendiente y reintenta.
    if (publishCode && publishCode === membership && isHouseholdOwnerScope(publishCode)
        && getMembershipShareLevels().supermarkets === 'detail') {
      await fns.setDoc(fns.doc(fb.db, 'households', publishCode, 'supermarkets', 'main'), {
        userId, updatedBy: userId, dataJson,
        updatedAtMs: Date.now(), updatedAt: fns.serverTimestamp()
      }, { merge: true });
    }
    if (queueEntry) removeSupermarketsQueueEntry(userId, queueEntry);
    syncedSupermarketsSaveRev = Math.max(syncedSupermarketsSaveRev, revAtStart);
    syncSupermarketsPendingRev(userId);
    supermarketsCloudErrorAt = 0;
    supermarketsRetryCount = 0;
    return true;
  } catch (err) {
    console.error('Error guardando supermercados en Firestore:', err);
    supermarketsCloudErrorAt = Date.now();
    supermarketsRetryCount = Math.min(supermarketsRetryCount + 1, 8);
    const backoffMs = Math.min(60000, 2000 * Math.pow(2, supermarketsRetryCount - 1));
    clearTimeout(supermarketsRetryTimer);
    supermarketsRetryTimer = setTimeout(() => {
      supermarketsRetryTimer = null;
      flushSupermarketsToCloud();
    }, backoffMs);
    return false;
  } finally {
    supermarketsCloudInFlight = false;
    if (!supermarketsCloudErrorAt && (supermarketsCloudQueued
        || readSupermarketsPendingQueue(userId).length > 0
        || latestSupermarketsSaveRev > syncedSupermarketsSaveRev)) {
      supermarketsCloudQueued = false;
      setTimeout(() => flushSupermarketsToCloud(), 120);
    }
  }
}
function scheduleSupermarketsCloudSave(immediate = false) {
  if (!cloudState.user || !cloudState.user.uid) return;
  const userId = cloudState.user.uid;
  supermarketsState = normalizeSupermarketsState({
    ...supermarketsState,
    updatedAtMillis: Math.max(Date.now(), supermarketsState.updatedAtMillis || 0)
  });
  try { saveSupermarketsState(false, true); } catch (_) {}
  latestSupermarketsSaveRev = Math.max(latestSupermarketsSaveRev,
    readPendingDocSyncRev(KEYS.SUPERMARKETS_PENDING, userId)) + 1;
  markPendingDocSync(KEYS.SUPERMARKETS_PENDING, userId, latestSupermarketsSaveRev);
  const hhCode = getMembershipHouseholdCode();
  const sharedEditor = Boolean(hhCode && cloudState.dataView !== 'own'
    && getMembershipShareLevels().supermarkets === 'detail'
    && !isHouseholdOwnerScope(hhCode) && cloudState.householdRole === 'editor');
  const entry = {
    scope: sharedEditor ? 'household' : 'own',
    code: sharedEditor || (hhCode && isHouseholdOwnerScope(hhCode)) ? hhCode : '',
    payload: JSON.stringify(normalizeSupermarketsState(supermarketsState)),
    rev: latestSupermarketsSaveRev
  };
  const queue = readSupermarketsPendingQueue(userId)
    .filter(e => !(e.scope === entry.scope && (e.code || '') === entry.code));
  queue.push(entry);
  writeSupermarketsPendingQueue(userId, queue);
  supermarketsCloudErrorAt = 0;
  clearTimeout(supermarketsCloudTimer);
  clearTimeout(supermarketsRetryTimer);
  supermarketsRetryTimer = null;
  supermarketsCloudTimer = setTimeout(() => {
    supermarketsCloudTimer = null;
    flushSupermarketsToCloud();
  }, immediate ? 80 : 600);
}
function saveSupermarketsState(immediateCloud = false, skipCloud = false) {
  const sharedView = Boolean(cloudState.user && getMembershipHouseholdCode()
    && cloudState.dataView !== 'own' && getMembershipShareLevels().supermarkets !== 'none'
    && !isHouseholdOwnerScope(getMembershipHouseholdCode()));
  try {
    const serialized = JSON.stringify(supermarketsState);
    if (sharedView) {
      // solo memoria; lo propio queda intacto en su clave
    } else if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.SUPERMARKETS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.SUPERMARKETS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_SUPERMARKETS, serialized);
    }
  } catch (err) {
    console.error('Error guardando supermercados localmente:', err);
    showToast('No se pudo guardar en este dispositivo');
  }
  const readOnly = sharedView
    && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('supermarkets');
  if (!skipCloud && cloudState.user && cloudState.user.uid && !readOnly) {
    supermarketsCloudErrorAt = 0;
    scheduleSupermarketsCloudSave(immediateCloud);
    scheduleHouseholdSummaryPublish();
  }
}

function loadPreferencesFromStorage(uidOverride = null) {
  // Restore the guest scope from durable storage before selecting the
  // customization key; this also covers later calls outside DOMContentLoaded.
  if (!uidOverride && !cloudState?.user?.uid) {
    try {
      if (localStorage.getItem(KEYS.AUTH_HINT) === 'guest') guestSessionActive = true;
    } catch (_) {}
  }
  try {
    const rawRules = localStorage.getItem(KEYS.IRPF_RULES);
    if (rawRules) {
      const sanitized = sanitizeIrpfTaxRules(JSON.parse(rawRules));
      if (sanitized) taxRules = sanitized;
    }
  } catch (_) { taxRules = defaultIrpfTaxRules(); }

  const activeUid = uidOverride || (cloudState.user && cloudState.user.uid) || null;
  const localApiKey = String(customization?.geminiApiKey || '');

  try {
    if (!activeUid && !guestSessionActive) {
      customization = { ...defaultCustomization(), geminiApiKey: localApiKey };
    } else {
      const userCustKey = activeUid ? getUserStorageKey(KEYS.CUSTOMIZATION, activeUid) : null;
      const userRawCust = userCustKey ? localStorage.getItem(userCustKey) : null;
      const legacyRawCust = localStorage.getItem(KEYS.CUSTOMIZATION);
      const rawCust = userRawCust || legacyRawCust;
      if (rawCust) {
        const parsedCust = JSON.parse(rawCust);
        customization = {
          ...defaultCustomization(),
          ...parsedCust,
          geminiApiKey: parsedCust?.geminiApiKey || localApiKey
        };
        if (!PALETTES[customization.palette]) customization.palette = 'INDIGO_EMERALD';
        // Migrate legacy global customization into the signed-in user's own key
        if (activeUid && !userRawCust && legacyRawCust) {
          localStorage.setItem(userCustKey, JSON.stringify(customization));
          localStorage.removeItem(KEYS.CUSTOMIZATION);
        }
      } else {
        customization = { ...defaultCustomization(), geminiApiKey: localApiKey };
      }
    }
  } catch (_) { customization = { ...defaultCustomization(), geminiApiKey: localApiKey }; }

  try {
    const rawUi = (activeUid && localStorage.getItem(getUserStorageKey(KEYS.UI_PREFS, activeUid)))
      || localStorage.getItem(KEYS.UI_PREFS);
    if (rawUi) {
      const parsedUi = JSON.parse(rawUi);
      const alreadyMigrated = Boolean(parsedUi && parsedUi.homeTabMigrated);
      uiPrefs = { ...defaultUiPrefs(), ...parsedUi };
      if (!alreadyMigrated) {
        uiPrefs.startupTab = 'RESUMEN';
        uiPrefs.activeTab = 'RESUMEN';
        uiPrefs.homeTabMigrated = true;
        saveUiPrefs(true);
      }
    }
  } catch (_) { uiPrefs = defaultUiPrefs(); }
  applyLocalHiddenTabs(activeUid);
}

function loadGuestSessionData(forceReset = false) {
  if (forceReset) {
    try {
      localStorage.removeItem(KEYS.GUEST_CURRENT);
      localStorage.removeItem(KEYS.GUEST_DEBTS);
      localStorage.removeItem(KEYS.GUEST_SAVINGS);
      localStorage.removeItem(KEYS.GUEST_PAYSLIPS);
      localStorage.removeItem(KEYS.GUEST_PAYSLIP_BREAKDOWNS);
      localStorage.removeItem(KEYS.GUEST_SIMULATOR);
      localStorage.removeItem(KEYS.GUEST_AI_AUDIT);
      localStorage.removeItem(KEYS.GUEST_CALENDAR);
      localStorage.removeItem(KEYS.GUEST_SUPERMARKETS);
      localStorage.removeItem(KEYS.GUEST_SALARY_PROFILES);
    } catch (_) {}
  }

  try {
    const rawCurrent = localStorage.getItem(KEYS.GUEST_CURRENT);
    if (rawCurrent) financeState = normalizeFinanceState(JSON.parse(rawCurrent));
    else financeState = originalFinanceState();
  } catch (_) { financeState = originalFinanceState(); }

  try {
    const rawPayslips = localStorage.getItem(KEYS.GUEST_PAYSLIPS);
    if (rawPayslips) {
      const arr = JSON.parse(rawPayslips);
      payslips = Array.isArray(arr) ? arr : [];
    } else {
      payslips = [];
    }
  } catch (_) { payslips = []; }

  try {
    const rawBreakdowns = localStorage.getItem(KEYS.GUEST_PAYSLIP_BREAKDOWNS);
    payslipBreakdowns = rawBreakdowns ? (JSON.parse(rawBreakdowns) || {}) : {};
  } catch (_) { payslipBreakdowns = {}; }

  try {
    const rawAudit = localStorage.getItem(KEYS.GUEST_AI_AUDIT);
    aiAuditState.report = rawAudit ? JSON.parse(rawAudit) : null;
  } catch (_) { aiAuditState.report = null; }

  try {
    const rawSim = localStorage.getItem(KEYS.GUEST_SIMULATOR);
    if (rawSim) simulatorState = normalizeSimulatorState(JSON.parse(rawSim));
    else simulatorState = defaultSimulatorState();
  } catch (_) { simulatorState = defaultSimulatorState(); }

  try {
    const rawDebts = localStorage.getItem(KEYS.GUEST_DEBTS);
    if (rawDebts) {
      const arr = JSON.parse(rawDebts);
      debts = Array.isArray(arr) ? arr.map(normalizeDebt) : [];
    } else {
      debts = [];
    }
  } catch (_) { debts = []; }

  try {
    const rawSavings = localStorage.getItem(KEYS.GUEST_SAVINGS);
    if (rawSavings) {
      const arr = JSON.parse(rawSavings);
      savingsGoals = Array.isArray(arr) ? arr.map(normalizeSavingsGoal) : [];
    } else {
      savingsGoals = [];
    }
  } catch (_) { savingsGoals = []; }

  try {
    const rawCal = localStorage.getItem(KEYS.GUEST_CALENDAR);
    if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
    else calendarState = defaultCalendarState();
  } catch (_) { calendarState = defaultCalendarState(); }

  try {
    const rawSuper = localStorage.getItem(KEYS.GUEST_SUPERMARKETS);
    supermarketsState = rawSuper ? normalizeSupermarketsState(JSON.parse(rawSuper)) : defaultSupermarketsState();
  } catch (_) { supermarketsState = defaultSupermarketsState(); }

  purgeSettledDebts(false, false);
  loadSalaryProfilesFromStorage(forceReset);
  undoHistory = [];
  pendingTypingSnapshot = null;
  updateUndoButton();
}

function loadUserSessionData(user) {
  if (!user || !user.uid) return;
  loadPreferencesFromStorage(user.uid);
  const uCurrent = getUserStorageKey(KEYS.CURRENT, user.uid);
  const uDebts = getUserStorageKey(KEYS.DEBTS, user.uid);
  const uSavings = getUserStorageKey(KEYS.SAVINGS, user.uid);
  const uPayslips = getUserStorageKey(KEYS.PAYSLIPS, user.uid);
  const uBreakdowns = getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, user.uid);
  const uAudit = getUserStorageKey(KEYS.AI_AUDIT, user.uid);
  const uSim = getUserStorageKey(KEYS.SIMULATOR, user.uid);
  const uCalendar = getUserStorageKey(KEYS.CALENDAR, user.uid);
  const uSupermarkets = getUserStorageKey(KEYS.SUPERMARKETS, user.uid);

  try {
    const raw = localStorage.getItem(uCurrent) || localStorage.getItem(KEYS.CURRENT);
    if (raw) financeState = normalizeFinanceState(JSON.parse(raw));
  } catch (_) {}

  try {
    const rawDebts = localStorage.getItem(uDebts) || localStorage.getItem(KEYS.DEBTS);
    if (rawDebts) {
      const arr = JSON.parse(rawDebts);
      if (Array.isArray(arr)) debts = arr.map(normalizeDebt);
    }
  } catch (_) {}

  try {
    const rawSavings = localStorage.getItem(uSavings) || localStorage.getItem(KEYS.SAVINGS);
    if (rawSavings) {
      const arr = JSON.parse(rawSavings);
      if (Array.isArray(arr)) savingsGoals = arr.map(normalizeSavingsGoal);
    }
  } catch (_) {}

  try {
    const rawPayslips = localStorage.getItem(uPayslips) || localStorage.getItem(KEYS.PAYSLIPS);
    if (rawPayslips) {
      const arr = JSON.parse(rawPayslips);
      if (Array.isArray(arr)) payslips = arr;
    }
  } catch (_) {}

  try {
    const rawBreakdowns = localStorage.getItem(uBreakdowns) || localStorage.getItem(KEYS.PAYSLIP_BREAKDOWNS);
    if (rawBreakdowns) payslipBreakdowns = JSON.parse(rawBreakdowns) || {};
  } catch (_) {}

  try {
    const rawAudit = localStorage.getItem(uAudit) || localStorage.getItem(KEYS.AI_AUDIT);
    if (rawAudit) aiAuditState.report = JSON.parse(rawAudit);
  } catch (_) {}

  try {
    const rawSim = localStorage.getItem(uSim) || localStorage.getItem(KEYS.SIMULATOR);
    if (rawSim) simulatorState = normalizeSimulatorState(JSON.parse(rawSim));
  } catch (_) {}

  try {
    const rawCal = localStorage.getItem(uCalendar) || localStorage.getItem(KEYS.CALENDAR);
    if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
    else calendarState = defaultCalendarState();
  } catch (_) { calendarState = defaultCalendarState(); }

  try {
    const rawSuper = localStorage.getItem(uSupermarkets) || localStorage.getItem(KEYS.SUPERMARKETS);
    supermarketsState = rawSuper ? normalizeSupermarketsState(JSON.parse(rawSuper)) : defaultSupermarketsState();
  } catch (_) { supermarketsState = defaultSupermarketsState(); }

  purgeSettledDebts(false, false);
  loadSalaryProfilesFromStorage(false);
  latestFinanceSaveRev = Math.max(latestFinanceSaveRev, maxPendingFinanceRev(user.uid, 'current'));
  // v179: el pendiente persistido por alcance manda; rev>synced de otro
  // alcance no debe disparar subida del estado local al hogar.
  syncedFinanceSaveRev = latestFinanceSaveRev;
  latestBaseSaveRev = Math.max(latestBaseSaveRev, maxPendingFinanceRev(user.uid, 'base'));
  syncedBaseSaveRev = latestBaseSaveRev;
  latestCalendarSaveRev = Math.max(latestCalendarSaveRev, readPendingDocSyncRev(KEYS.CALENDAR_PENDING, user.uid));
  syncedCalendarSaveRev = 0;
  latestSupermarketsSaveRev = Math.max(latestSupermarketsSaveRev, readPendingDocSyncRev(KEYS.SUPERMARKETS_PENDING, user.uid));
  syncedSupermarketsSaveRev = 0;
  latestAppearanceSaveRev = Math.max(latestAppearanceSaveRev, readPendingDocSyncRev(KEYS.APPEARANCE_PENDING, user.uid));
  syncedAppearanceSaveRev = 0;
  undoHistory = [];
  pendingTypingSnapshot = null;
  updateUndoButton();
}

function loadAllFromStorage() {
  loadPreferencesFromStorage();
  if (cloudState.user && cloudState.user.uid) {
    loadUserSessionData(cloudState.user);
  } else {
    loadGuestSessionData();
  }
}

function clipUtf8(str, maxBytes) {
  const s = String(str ?? '');
  if (typeof TextEncoder === 'undefined') return s.slice(0, maxBytes);
  const enc = new TextEncoder();
  if (enc.encode(s).length <= maxBytes) return s;
  let out = '';
  let bytes = 0;
  for (const ch of s) {
    const b = enc.encode(ch).length;
    if (bytes + b > maxBytes) break;
    out += ch;
    bytes += b;
  }
  return out;
}

function buildFirestoreFinanceDoc(userId, state, forCreate) {
  const norm = normalizeFinanceState(state);
  const fns = fb.fns;
  const safeMonths = (norm.months.length ? norm.months : ['Enero']).slice(0, 24).map((m, i) => clipUtf8(String(m || `Mes ${i + 1}`).trim(), 40) || `Mes ${i + 1}`);
  const safeCategories = (norm.categories.length ? norm.categories : originalFinanceState().categories).slice(0, 50).map((c, i) => {
    const out = {
      id: clipUtf8(c.id || `cat_${i}`, 80),
      name: clipUtf8(c.name ?? `Concepto ${i + 1}`, 60),
      icon: ['default','home','food','car','heart','shopping','briefcase','plane','gift','star','wallet','tag'].includes(c.icon) ? c.icon : 'default',
      color: /^#[0-9a-f]{6}$/i.test(String(c.color || '')) ? String(c.color) : '',
      values: safeMonths.map((_, mIdx) => clamp(round2(Number(c.values?.[mIdx] ?? 0)), 0, 1e6))
    };
    /* v227: check/conexión por mes viajan en el documento finance (detalle).
       Las categorías sintéticas de solo-total/no-compartir no llevan
       estos campos: las reglas exigen su forma exacta. */
    if (!['cat_total', 'cat_none'].includes(out.id)) {
      Object.assign(out, normalizeBudgetCheckFields(c, safeMonths));
    }
    if (Array.isArray(c.subItems) && c.subItems.length > 0) {
      out.subItems = c.subItems.slice(0, 40).map((s, sIdx) => ({
        id: clipUtf8(s?.id || `${out.id}_sub_${sIdx}`, 80),
        name: clipUtf8(s?.name ?? `Subítem ${sIdx + 1}`, 60),
        values: safeMonths.map((_, mIdx) => clamp(round2(Number(s?.values?.[mIdx] ?? 0)), 0, 1e6)),
        ...normalizeBudgetCheckFields(s, safeMonths)
      }));
    }
    return out;
  });
  const safeEarnings = norm.earnings.slice(0, 30).map((e, eIdx) => {
    const type = e.type === 'quantity_rate' ? 'quantity_rate' : 'fixed';
    const out = {
      id: clipUtf8(e.id || `earn_${eIdx}`, 80),
      name: clipUtf8(e.name ?? 'Devengo', 60),
      type,
      amount: clamp(round2(Number(e.amount ?? 0)), 0, 1e6),
      quantity: clamp(round2(Number(e.quantity ?? 0)), 0, 10000),
      rate: clamp(round2(Number(e.rate ?? 0)), 0, 1e5)
    };
    const eBaremoMode = VALID_EARN_BAREMO_MODES.includes(e.baremoMode) ? e.baremoMode : 'none';
    if (eBaremoMode !== 'none') {
      out.baremo = clamp(round4(Number(e.baremo ?? 0)), 0, 1e6);
      out.baremoMode = eBaremoMode;
    }
    if (type === 'fixed') {
      const subs = Array.isArray(e.subItems) ? e.subItems : [];
      if (subs.length > 0) {
        out.subItems = subs.slice(0, 40).map((s, sIdx) => {
          const subOut = {
            id: clipUtf8(s?.id || `${out.id}_sub_${sIdx}`, 80),
            name: clipUtf8(s?.name ?? 'Ítem', 60),
            calcMode: VALID_EARN_CALC_MODES.includes(s?.calcMode) ? s.calcMode : 'fixed',
            amount: clamp(round2(Number(s?.amount ?? 0)), 0, 1e6),
            quantity: clamp(round2(Number(s?.quantity ?? 0)), 0, 10000),
            rate: clamp(round2(Number(s?.rate ?? 0)), 0, 1e5),
            refId: clipUtf8(s?.refId || '', 80),
            refOp: VALID_EARN_REF_OPS.includes(s?.refOp) ? s.refOp : 'mul',
            refVal: clamp(round2(Number(s?.refVal ?? 0)), -1e6, 1e6),
            formula: clipUtf8(s?.formula || '', 200)
          };
          const sBaremoMode = VALID_EARN_BAREMO_MODES.includes(s?.baremoMode) ? s.baremoMode : 'none';
          if (sBaremoMode !== 'none') {
            subOut.baremo = clamp(round4(Number(s?.baremo ?? 0)), 0, 1e6);
            subOut.baremoMode = sBaremoMode;
          }
          return subOut;
        });
      } else if (e.calcMode && e.calcMode !== 'fixed' && VALID_EARN_CALC_MODES.includes(e.calcMode)) {
        out.calcMode = e.calcMode;
        if (e.calcMode === 'ref_op') {
          out.refId = clipUtf8(e.refId || '', 80);
          out.refOp = VALID_EARN_REF_OPS.includes(e.refOp) ? e.refOp : 'mul';
          out.refVal = clamp(round2(Number(e.refVal ?? 0)), -1e6, 1e6);
        } else if (e.calcMode === 'formula') {
          out.formula = clipUtf8(e.formula || '', 200);
        }
      }
    }
    return out;
  });
  const safeDeductions = norm.deductions.slice(0, 30).map((d, dIdx) => {
    const type = d.type === 'fixed' ? 'fixed' : 'percentage';
    return {
      id: clipUtf8(d.id || `ded_${dIdx}`, 80),
      name: clipUtf8(d.name ?? 'Deducción', 60),
      type,
      value: clamp(round2(Number(d.value ?? 0)), 0, type === 'fixed' ? 1e6 : 100)
    };
  });
  const safePartners = norm.partnerSalaries.slice(0, 20).map((p, pIdx) => ({
    id: clipUtf8(p.id || `partner_${pIdx}`, 80),
    name: clipUtf8(p.name ?? 'Nómina adicional', 60),
    amount: clamp(round2(Number(p.amount ?? 0)), 0, 1e6)
  }));

  const irpfDed = safeDeductions.find(d => d.type === 'percentage' && d.name.toLowerCase().includes('irpf'));
  const e0 = safeEarnings[0];
  const e1 = safeEarnings[1];
  const e2 = safeEarnings[2];
  const e3 = safeEarnings[3];
  const e4 = safeEarnings[4];
  const partnerTotal = clamp(round2(safePartners.reduce((s, p) => s + p.amount, 0)), 0, 1e6);

  const salaryMap = {
    etiquetaAdicional: clipUtf8(e0?.name || 'Adicional', 60),
    conceptoAdicional: e0?.type === 'fixed' ? e0.amount : 0,
    montoFijo: e1?.type === 'fixed' ? e1.amount : 0,
    diasNocturnidad: Math.round(clamp(e2?.quantity ?? 0, 0, 365)),
    valorNocturnidad: clamp(e2?.rate ?? 0, 0, 1e5),
    diasFestivos: Math.round(clamp(e3?.quantity ?? 0, 0, 365)),
    valorFestivos: clamp(e3?.rate ?? 0, 0, 1e5),
    incentivos: e4?.type === 'fixed' ? e4.amount : 0,
    pctIrpf: irpfDed ? irpfDed.value : 0,
    etiquetaNovia: clipUtf8(safePartners[0]?.name || 'Nómina adicional', 60),
    sueldoNovia: partnerTotal
  };

  const payload = {
    incomeMode: norm.incomeMode === 'solo' ? 'solo' : 'conjunto',
    salary: salaryMap,
    baremoGeneral: clamp(round4(Number(norm.baremoGeneral ?? 0)), 0, 1e6),
    earnings: safeEarnings,
    deductions: safeDeductions,
    partnerSalaries: safePartners,
    months: safeMonths,
    monthNotes: safeMonths.map((_, i) => clipUtf8(norm.monthNotes?.[i] || '', 280)),
    monthSalaryProfileIds: normalizeMonthSalaryProfileIds(norm.monthSalaryProfileIds, safeMonths),
    categories: safeCategories,
    updatedAt: fns.serverTimestamp()
  };

  if (forCreate) {
    payload.userId = userId;
    payload.createdAt = fns.serverTimestamp();
  }
  return payload;
}


/* Si el documento de nube es de una versión anterior y no trae notas de
   mes / icono / color / ids, se conservan los locales en vez de borrarlos. */
function preserveLocalFinanceFields(cloudRaw, normalized, localState) {
  if (!cloudRaw || typeof cloudRaw !== 'object' || !normalized || !localState) return normalized;
  if (!Array.isArray(cloudRaw.monthNotes) && Array.isArray(localState.monthNotes)) {
    normalized.monthNotes = normalized.months.map((_, i) => String(localState.monthNotes[i] || '').slice(0, 280));
  }
  if (!Array.isArray(cloudRaw.monthSalaryProfileIds) && Array.isArray(localState.monthSalaryProfileIds)) {
    normalized.monthSalaryProfileIds = normalizeMonthSalaryProfileIds(localState.monthSalaryProfileIds, normalized.months);
  }
  if (Array.isArray(cloudRaw.categories) && Array.isArray(localState.categories)) {
    normalized.categories.forEach((cat, i) => {
      const rawCat = cloudRaw.categories[i];
      const localCat = localState.categories.find(c => c && (c.id === cat.id || c.name === cat.name)) || localState.categories[i];
      if (!rawCat || !localCat) return;
      if (!rawCat.id && localCat.id) cat.id = localCat.id;
      if (!rawCat.icon && localCat.icon) cat.icon = localCat.icon;
      if (!rawCat.color && localCat.color) cat.color = localCat.color;
      if (!Array.isArray(rawCat.doneMonths)) {
        Object.assign(cat, normalizeBudgetCheckFields(localCat, normalized.months));
      }
      if (!Array.isArray(rawCat.monthLinks) && Array.isArray(localCat.monthLinks)
          && localCat.monthLinks.some(v => v)) {
        cat.monthLinks = normalizeBudgetCheckFields(localCat, normalized.months).monthLinks;
      }
      if (Array.isArray(cat.subItems) && Array.isArray(localCat.subItems)) {
        cat.subItems.forEach((sub, sIdx) => {
          const localSub = localCat.subItems.find(x => x && x.id === sub.id) || localCat.subItems[sIdx];
          if (!rawCat.subItems?.[sIdx]?.id && localCat.subItems[sIdx]?.id) sub.id = localCat.subItems[sIdx].id;
          if (localSub && !Array.isArray(rawCat.subItems?.[sIdx]?.doneMonths)) {
            Object.assign(sub, normalizeBudgetCheckFields(localSub, normalized.months));
          }
          if (localSub && !Array.isArray(rawCat.subItems?.[sIdx]?.monthLinks)
              && Array.isArray(localSub.monthLinks) && localSub.monthLinks.some(v => v)) {
            sub.monthLinks = normalizeBudgetCheckFields(localSub, normalized.months).monthLinks;
          }
        });
      }
    });
  }
  if (Array.isArray(cloudRaw.deductions) && Array.isArray(localState.deductions)) {
    normalized.deductions.forEach((ded, i) => {
      if (!cloudRaw.deductions[i]?.id && localState.deductions[i]?.id) ded.id = localState.deductions[i].id;
    });
  }
  if (Array.isArray(cloudRaw.partnerSalaries) && Array.isArray(localState.partnerSalaries)) {
    normalized.partnerSalaries.forEach((partner, i) => {
      if (!cloudRaw.partnerSalaries[i]?.id && localState.partnerSalaries[i]?.id) partner.id = localState.partnerSalaries[i].id;
    });
  }
  return normalized;
}


/* =========================================================
   v177: resumen compartido + vistas filtradas de finance.
   - summaries/{tab}: SOLO totales por pestaña. Es lo único que lee un miembro
     con nivel «summary» en nóminas/deudas/ahorros/calendario/simulador.
   - financeViews/{sueldo}_{presupuesto}: documento finance filtrado
     para combinaciones que no son detalle+detalle. El documento
     completo financeConfigs/current solo lo leen titular y miembros
     con sueldo Y presupuesto en detalle (reglas de Firestore).
   Publica el titular; un editor con detalle en una sección puede
   republicar el resumen de esa sección (merge por campo).
   ========================================================= */
let householdSummary = null;
let householdSummaryPublishTimer = null;
let householdSummaryPublishInFlight = false;
let householdSummaryPublishQueued = false;
let householdSummaryPublishPending = false;
let householdSummaryPublishRetryCount = 0;

function buildHouseholdSummary() {
  const sm = computeSalaryMetrics(financeState);
  const months = Array.isArray(financeState.months) ? financeState.months : [];
  const monthTotals = months.map((_, mIdx) => round2((financeState.categories || [])
    .reduce((acc, c) => acc + clamp(round2(Number(c.values?.[mIdx]) || 0), 0, 1e6), 0)));
  const sortedPayslips = [...(payslips || [])].sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
  const lastPay = sortedPayslips[0] || null;
  const activeDebts = (debts || []).filter(d => Number(d.remainingAmount) > 0.005);
  const tagCounts = {};
  const tagById = new Map((calendarState?.tags || []).map(t => [t.id, t.name || 'Etiqueta']));
  Object.values(calendarState?.days || {}).forEach(day => {
    (Array.isArray(day?.tagIds) ? day.tagIds : []).forEach(id => {
      const name = String(tagById.get(id) || 'Etiqueta').slice(0, 40);
      tagCounts[name] = (tagCounts[name] || 0) + 1;
    });
  });
  // v179: lista {name, count} (en mapa las reglas no pueden acotar
  // los valores y un count podía llevar texto libre).
  const cappedTagCounts = Object.entries(tagCounts)
    .sort((a, b) => b[1] - a[1]).slice(0, 50)
    .map(([name, count]) => ({ name: String(name).slice(0, 40), count: Math.round(count) }));
  return {
    // v179: solo el neto total; ownNet/jointNet exponían el reparto.
    salary: {
      net: round2(sm.activeSyncedIncome || 0)
    },
    budget: {
      months: months.slice(0, 24).map((m, i) => ({
        label: String(m || `Mes ${i + 1}`).slice(0, 40),
        total: monthTotals[i] || 0
      }))
    },
    payslips: {
      count: (payslips || []).length,
      lastPeriod: lastPay ? String(lastPay.periodLabel || '').slice(0, 80) : '',
      lastNet: lastPay ? round2(Number(lastPay.netSalary) || 0) : 0
    },
    debts: {
      count: activeDebts.length,
      totalRemaining: round2(activeDebts.reduce((a, d) => a + (Number(d.remainingAmount) || 0), 0)),
      totalMonthly: round2(activeDebts.filter(d => d.frequency === 'monthly')
        .reduce((a, d) => a + (Number(d.reductionAmount) || 0), 0))
    },
    savings: {
      count: (savingsGoals || []).length,
      totalSaved: round2((savingsGoals || []).reduce((a, g) => a + (Number(g.currentAmount) || 0), 0)),
      totalTarget: round2((savingsGoals || []).reduce((a, g) => a + (Number(g.targetAmount) || 0), 0))
    },
    calendar: {
      markedDays: Object.keys(calendarState?.days || {}).length,
      tagCounts: cappedTagCounts
    },
    supermarkets: (() => {
      const tickets = supermarketsState?.tickets || [];
      const monthly = typeof supermarketMonthlySpend === 'function'
        ? supermarketMonthlySpend(tickets) : null;
      const last = [...tickets].sort((a, b) =>
        String(b.date || '').localeCompare(String(a.date || '')))[0] || null;
      return {
        ticketCount: tickets.length,
        monthTotal: monthly ? round2(monthly.lastTotal) : 0,
        lastDate: last ? String(last.date || '').slice(0, 10) : ''
      };
    })(),
  };
}

function filteredFinanceState(state, salaryLevel, budgetLevel) {
  const norm = normalizeFinanceState(state);
  const sm = computeSalaryMetrics(norm);
  const out = clone(norm);
  if (salaryLevel === 'summary') {
    out.incomeMode = 'solo';
    out.baremoGeneral = 0;
    out.earnings = [{ id: 'earn_total', name: 'Total a ingresar', type: 'fixed', amount: round2(sm.activeSyncedIncome || 0), quantity: 0, rate: 0, calcMode: 'fixed', refId: '', refOp: 'mul', refVal: 0, formula: '', baremo: 0, baremoMode: 'none', subItems: [] }];
    out.deductions = [];
    out.partnerSalaries = [];
  } else if (salaryLevel === 'none') {
    out.incomeMode = 'solo';
    out.baremoGeneral = 0;
    out.earnings = [];
    out.deductions = [];
    out.partnerSalaries = [];
  }
  if (budgetLevel === 'summary') {
    const totals = norm.months.map((_, mIdx) => round2((norm.categories || [])
      .reduce((acc, c) => acc + clamp(round2(Number(c.values?.[mIdx]) || 0), 0, 1e6), 0)));
    out.categories = [{ id: 'cat_total', name: 'Presupuesto total', icon: 'wallet', color: '', values: totals, subItems: [] }];
    out.monthNotes = norm.months.map(() => '');
    out.monthSalaryProfileIds = norm.months.map(() => '');
  } else if (budgetLevel === 'none') {
    out.months = norm.months.map((_, i) => `Mes ${i + 1}`);
    out.categories = [{ id: 'cat_none', name: 'Sin compartir', icon: 'default', color: '', values: norm.months.map(() => 0), subItems: [] }];
    out.monthNotes = norm.months.map(() => '');
    out.monthSalaryProfileIds = norm.months.map(() => '');
  }
  if (salaryLevel !== 'detail') out.monthSalaryProfileIds = norm.months.map(() => '');
  return out;
}

function canPublishHouseholdSummary() {
  if (!fb.ready || !fb.db || !cloudState.user) return false;
  const code = getMembershipHouseholdCode();
  if (!code || cloudState.dataView === 'own') return false;
  // v179: nada de publicar desde estado no cargado de este alcance.
  if (!cloudState.profileLoaded || !cloudState.householdMetaExists) return false;
  if (householdFirstLoadScope !== householdPublishScopeKey()
      || householdFirstLoadPending.size > 0) return false;
  if (isHouseholdOwnerScope(code)) return true;
  // Editor: solo si tiene detalle en algo (republica ese campo).
  return cloudState.householdRole === 'editor'
    && SHAREABLE_TABS.some(t => getMembershipShareLevels()[t.key] === 'detail');
}

function scheduleHouseholdSummaryPublish(immediate = false) {
  // v314: pendiente con reintento; antes si no se podía publicar en
  // ese momento (meta tardía) o el batch fallaba, quedaba viejo.
  householdSummaryPublishPending = true;
  clearTimeout(householdSummaryPublishTimer);
  const delay = canPublishHouseholdSummary() ? (immediate ? 60 : 700) : 5000;
  householdSummaryPublishTimer = setTimeout(() => {
    householdSummaryPublishTimer = null;
    publishHouseholdSummaryAndViews().then(ok => {
      if (ok) { householdSummaryPublishPending = false; householdSummaryPublishRetryCount = 0; }
      else if (householdSummaryPublishPending) scheduleHouseholdSummaryPublish();
    }).catch(err => {
      console.warn('No se pudo publicar el resumen del hogar:', err?.code || err);
      householdSummaryPublishRetryCount = Math.min(householdSummaryPublishRetryCount + 1, 8);
      clearTimeout(householdSummaryPublishTimer);
      householdSummaryPublishTimer = setTimeout(() => {
        householdSummaryPublishTimer = null;
        scheduleHouseholdSummaryPublish(true);
      }, Math.min(60000, 2000 * Math.pow(2, householdSummaryPublishRetryCount - 1)));
    });
  }, delay);
}

async function publishHouseholdSummaryAndViews() {
  if (!canPublishHouseholdSummary()) return false;
  if (householdSummaryPublishInFlight) { householdSummaryPublishQueued = true; return false; }
  householdSummaryPublishInFlight = true;
  try {
    const fns = fb.fns;
    const code = getMembershipHouseholdCode();
    const userId = cloudState.user.uid;
    const isOwner = isHouseholdOwnerScope(code);
    const myLevels = getMembershipShareLevels();
    const summary = buildHouseholdSummary();
    // Editor: merge solo de las secciones donde tiene detalle, para no
    // pisar con datos propios las que no ve en detalle.
    const batch = fns.writeBatch(fb.db);
    // v178: un documento por pestaña. El legado summaries/current
    // contenía los totales de todo y se borra al publicar.
    if (isOwner) {
      batch.delete(fns.doc(fb.db, 'households', code, 'summaries', 'current'));
      // v187: resumen legado del simulador de préstamos eliminado.
      batch.delete(fns.doc(fb.db, 'households', code, 'summaries', 'simulator'));
    }
    const sharedLevels = normalizeShareLevels(cloudState.householdShareLevels);
    // v179: pestaña global en «no compartir» no publica su total y
    // el resumen viejo se borra al bajar, salvo que una persona o
    // invitación personalizada siga en «solo total» en esa pestaña.
    let neededSummaryTabs = new Set();
    let summaryNeedCheckFailed = false;
    if (isOwner && SHAREABLE_TABS.some(t => sharedLevels[t.key] === 'none')
        && typeof listHouseholdMembers === 'function'
        && typeof listOwnerInvites === 'function') {
      try {
        const [members, invites] = await Promise.all([
          listHouseholdMembers(code), listOwnerInvites(code)
        ]);
        const noteSummaryNeed = levels => {
          const lv = normalizeShareLevels(levels?.shareLevels, levels?.sections);
          SHAREABLE_TABS.forEach(t => { if (lv[t.key] === 'summary') neededSummaryTabs.add(t.key); });
        };
        members.filter(m => m.status === 'active' && m.role !== 'owner').forEach(noteSummaryNeed);
        invites.filter(inv => {
          const expMs = inv.expiresAt?.toMillis ? inv.expiresAt.toMillis() : 0;
          return inv.status === 'active' && (!expMs || expMs > Date.now())
            && (Number(inv.usedCount) || 0) < (Number(inv.maxUses) || 1);
        }).forEach(noteSummaryNeed);
      } catch (_) {
        // Sin poder listar no se publica ni se borra lo que está en
        // none; el resto sigue y la próxima publicación reintenta.
        summaryNeedCheckFailed = true;
      }
    }
    SHAREABLE_TABS.forEach(t => {
      if ((isOwner && (sharedLevels[t.key] !== 'none' || neededSummaryTabs.has(t.key)))
          || myLevels[t.key] === 'detail') {
        batch.set(fns.doc(fb.db, 'households', code, 'summaries', t.key),
          { data: summary[t.key], updatedAt: fns.serverTimestamp(), updatedBy: userId });
      } else if (isOwner && !summaryNeedCheckFailed) {
        batch.delete(fns.doc(fb.db, 'households', code, 'summaries', t.key));
      }
    });
    // Vistas filtradas finance: todas las combinaciones salvo detalle+detalle
    // (esa lee el documento completo) y nada+nada (no hay nada que ver).
    if (isOwner || (myLevels.salary === 'detail' && myLevels.budget === 'detail')) {
      SHARE_LEVELS.forEach(sl => SHARE_LEVELS.forEach(bl => {
        if ((sl === 'detail' && bl === 'detail') || (sl === 'none' && bl === 'none')) return;
        const filtered = filteredFinanceState(financeState, sl, bl);
        const docPayload = buildFirestoreFinanceDoc(userId, filtered, false);
        delete docPayload.userId;
        docPayload.updatedBy = userId;
        if (sl !== 'detail') {
          docPayload.baremoGeneral = 0;
          docPayload.salary = {
            etiquetaAdicional: 'Adicional', conceptoAdicional: 0,
            montoFijo: 0, diasNocturnidad: 0, valorNocturnidad: 0,
            diasFestivos: 0, valorFestivos: 0, incentivos: 0,
            pctIrpf: 0, etiquetaNovia: 'Nómina adicional', sueldoNovia: 0
          };
        }
        // Reemplazo completo, sin merge: ningún campo viejo sobrevive
        // a una bajada de nivel.
        batch.set(fns.doc(fb.db, 'households', code, 'financeViews', `${sl}_${bl}`), docPayload);
      }));
    }
    await batch.commit();
    return true;
  } finally {
    householdSummaryPublishInFlight = false;
    if (householdSummaryPublishQueued) {
      householdSummaryPublishQueued = false;
      scheduleHouseholdSummaryPublish(true);
    }
  }
}

function normalizeHouseholdCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

function isValidHouseholdCode(code) {
  return /^[A-Z0-9_-]{4,32}$/.test(code || '');
}

/* Puntero local de membresía (v167): la UI del hogar se deriva de
   users/{uid}/profile/settings.householdCode. Si ese documento no se
   escribió o su listener falló, la persona figura como miembro en el
   hogar pero en su app no aparece ningún hogar. Este puntero permite
   verificar la membresía y reparar settings sin depender del snapshot. */
let householdRecoveryInFlight = false;
let householdRecoveryAttemptedKey = '';
let householdRecoveryAttemptedAt = 0;
let profileListenerRetryCount = 0;
let profileListenerRetryTimer = null;
let cloudListenerRetryCount = 0;
let cloudListenerRetryTimer = null;
function scheduleCloudListenerRetry(user) {
  if (!user || cloudListenerRetryCount >= 6) return;
  cloudListenerRetryCount += 1;
  clearTimeout(cloudListenerRetryTimer);
  cloudListenerRetryTimer = setTimeout(() => {
    cloudListenerRetryTimer = null;
    if (cloudState.user && cloudState.user.uid === user.uid) attachCloudListeners(user);
  }, Math.min(30000, 2000 * Math.pow(2, cloudListenerRetryCount - 1)));
}

function householdOptOutKey(userId) { return `economia_household_optout_${userId}`; }
/* Lote B: opt-out por conjunto de códigos. Salir de un hogar no
   bloquea ni desbloquea los demás; el formato legado (un código
   suelto) se migra en lectura. */
function readHouseholdOptOuts(userId) {
  try {
    const raw = localStorage.getItem(householdOptOutKey(userId)) || '';
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map(normalizeHouseholdCode).filter(isValidHouseholdCode))];
      }
    } catch (_) {}
    const code = normalizeHouseholdCode(raw);
    return isValidHouseholdCode(code) ? [code] : [];
  } catch (_) { return []; }
}
function readHouseholdOptOut(userId) {
  return readHouseholdOptOuts(userId)[0] || '';
}
function isHouseholdOptedOut(userId, code) {
  return Boolean(code) && readHouseholdOptOuts(userId).includes(normalizeHouseholdCode(code));
}
function writeHouseholdOptOuts(userId, codes) {
  try {
    const clean = [...new Set((codes || []).map(normalizeHouseholdCode).filter(isValidHouseholdCode))];
    if (clean.length) localStorage.setItem(householdOptOutKey(userId), JSON.stringify(clean));
    else localStorage.removeItem(householdOptOutKey(userId));
  } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('householdOptOuts');
}
function setHouseholdOptOut(userId, code) {
  if (!code) { writeHouseholdOptOuts(userId, []); return; }
  writeHouseholdOptOuts(userId, [...readHouseholdOptOuts(userId), code]);
}
function clearHouseholdOptOut(userId, code) {
  if (!code) return;
  writeHouseholdOptOuts(userId,
    readHouseholdOptOuts(userId).filter(c => c !== normalizeHouseholdCode(code)));
}
function rememberHouseholdPointer(userId, code, sections, levels = null) {
  if (!userId || !isValidHouseholdCode(code)) return;
  try {
    localStorage.setItem(getUserStorageKey(KEYS.HOUSEHOLD_POINTER, userId),
      JSON.stringify({ code, sections: normalizeSharedSections(sections), shareLevels: levels ? normalizeShareLevels(levels, sections) : undefined, at: Date.now() }));
  } catch (_) {}
}

function readHouseholdPointer(userId) {
  if (!userId) return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(getUserStorageKey(KEYS.HOUSEHOLD_POINTER, userId)) || 'null');
    const code = normalizeHouseholdCode(parsed?.code);
    return isValidHouseholdCode(code)
      ? { code, sections: normalizeSharedSections(parsed.sections), shareLevels: normalizeShareLevels(parsed.shareLevels, parsed.sections) }
      : null;
  } catch (_) { return null; }
}

function clearHouseholdPointer(userId) {
  if (!userId) return;
  try { localStorage.removeItem(getUserStorageKey(KEYS.HOUSEHOLD_POINTER, userId)); } catch (_) {}
}

/* v172/v173: la recuperación v167/v168 dependía del puntero LOCAL. Si ella
   aceptó en otro navegador/dispositivo, borró datos, o settings fue
   pisado por otra sesión, no había forma de descubrir su membresía:
   el único índice era profile/settings.householdCode. Ahora se busca
   también en un índice inverso propio (householdMemberships/{uid}) y,
   como último recurso, por collectionGroup sobre members donde
   userId == uid (requiere la regla nueva de firestore.rules). */
let householdDiag = { code: '', source: '', status: 'sin comprobar', sections: null, role: '', error: '', at: 0 };

async function writeHouseholdIndex(userId, code, sections, levels = null) {
  if (!fb.ready || !fb.db || !userId) return;
  try {
    const fns = fb.fns;
    const ref = fns.doc(fb.db, 'householdMemberships', userId);
    if (code && isValidHouseholdCode(code)) {
      await fns.setDoc(ref, {
        userId, householdCode: code,
        sharedSections: normalizeSharedSections(sections),
        shareLevels: normalizeShareLevels(levels, sections),
        updatedAt: fns.serverTimestamp()
      }, { merge: true });
    } else {
      await fns.deleteDoc(ref).catch(() => {});
    }
  } catch (err) {
    // Reglas viejas sin desplegar: no romper el flujo principal.
    console.warn('Índice de hogar no escrito (¿reglas sin desplegar?):', err?.code || err);
  }
}

async function discoverHouseholdMembership(user, includeOptOut = false) {
  const diag = { code: '', source: '', status: 'sin membresía detectada', sections: null, role: '', error: '', at: Date.now() };
  if (!fb.ready || !fb.db || !user) { householdDiag = diag; return diag; }
  const fns = fb.fns;
  const pointer = readHouseholdPointer(user.uid);
  const candidates = [];
  // v173: errores del índice/collectionGroup son suaves. Si el hogar ya
  // está activo en esta sesión (o se verifica miembro activo por otra vía),
  // no se muestran: el índice es solo un atajo de descubrimiento y su
  // permission-denied (reglas sin desplegar en esta base) no es un fallo
  // del hogar.
  let softError = '';
  const sessionCode = (cloudState.user && cloudState.user.uid === user.uid)
    ? normalizeHouseholdCode(getMembershipHouseholdCode()) : '';
  if (isValidHouseholdCode(sessionCode)) {
    candidates.push({ code: sessionCode, source: 'esta sesión', sections: getMembershipSharedSections() });
  }
  if (pointer && !candidates.some(c => c.code === pointer.code)) {
    candidates.push({ code: pointer.code, source: 'puntero local', sections: pointer.sections });
  }
  try {
    const idxSnap = await fns.getDoc(fns.doc(fb.db, 'householdMemberships', user.uid));
    if (idxSnap.exists()) {
      const d = idxSnap.data() || {};
      const code = normalizeHouseholdCode(d.householdCode);
      if (isValidHouseholdCode(code) && !candidates.some(c => c.code === code)) {
        candidates.push({ code, source: 'índice de cuenta', sections: normalizeSharedSections(d.sharedSections) });
      }
    }
  } catch (err) { softError = `índice: ${err?.code || 'error'}`; }
  const collectFromCloud = async () => {
    try {
      const q = fns.query(fns.collectionGroup(fb.db, 'members'), fns.where('userId', '==', user.uid));
      const snap = await fns.getDocs(q);
      snap.forEach(d => {
        const parts = d.ref.path.split('/');
        const code = normalizeHouseholdCode(parts[1]);
        const md = d.data() || {};
        if (parts[0] === 'households' && isValidHouseholdCode(code) && md.status === 'active'
            && !candidates.some(c => c.code === code)) {
          candidates.push({ code, source: 'membresía en la nube', sections: normalizeSharedSections(md.sections), role: md.role || '' });
        }
      });
    } catch (err) {
      softError = softError || `búsqueda de membresía: ${err?.code || 'error'}`;
    }
  };
  if (!candidates.length && typeof fns.collectionGroup === 'function') await collectFromCloud();
  const optOutCodes = includeOptOut ? [] : readHouseholdOptOuts(user.uid);
  const checked = new Set();
  const activeResults = [];
  const checkCandidates = async () => {
  for (const cand of candidates) {
    if (checked.has(cand.code)) continue;
    checked.add(cand.code);
    if (optOutCodes.includes(cand.code) && cand.source !== 'esta sesión') {
      diag.code = cand.code; diag.source = cand.source;
      diag.status = 'salió en esta cuenta';
      continue;
    }
    try {
      const memSnap = await fns.getDoc(fns.doc(fb.db, 'households', cand.code, 'members', user.uid));
      if (!memSnap.exists()) { diag.status = `sin membresía en ${cand.code}`; continue; }
      const md = memSnap.data() || {};
      if (md.status === 'active') {
        activeResults.push({ cand, md });
      } else {
        diag.code = cand.code; diag.source = cand.source;
        diag.role = md.role || cand.role || '';
        diag.sections = normalizeSharedSections(md.sections || cand.sections);
        diag.levels = normalizeShareLevels(md.shareLevels, md.sections);
        diag.status = `membresía ${md.status || 'inactiva'}`;
      }
    } catch (err) {
      diag.code = cand.code; diag.source = cand.source;
      diag.status = 'no se pudo comprobar';
      diag.error = err?.code || String(err?.message || err);
    }
  }
  if (!activeResults.length) return false;
  // Lote B: descubrimiento no ambiguo en lo posible. Sesión/puntero/
  // índice son una elección explícita y mandan; si solo la nube trae
  // varios hogares activos, no se entra a uno al azar.
  const priority = activeResults.filter(r => r.cand.source !== 'membresía en la nube');
  if (!priority.length && activeResults.length > 1) {
    diag.code = '';
    diag.codes = activeResults.map(r => r.cand.code);
    diag.source = 'membresía en la nube';
    diag.status = 'múltiples hogares';
    diag.error = '';
    return false;
  }
  const chosen = priority[0] || activeResults[0];
  diag.code = chosen.cand.code; diag.source = chosen.cand.source;
  diag.codes = activeResults.map(r => r.cand.code);
  diag.role = chosen.md.role || chosen.cand.role || '';
  diag.sections = normalizeSharedSections(chosen.md.sections || chosen.cand.sections);
  diag.levels = normalizeShareLevels(chosen.md.shareLevels, chosen.md.sections);
  diag.status = 'miembro activo';
  diag.error = '';
  if (softError || chosen.cand.source !== 'índice de cuenta') {
    writeHouseholdIndex(user.uid, chosen.cand.code, diag.sections, diag.levels);
  }
  return true;
  };
  // v178: si el puntero/índice apuntan a un hogar revocado o borrado,
  // seguir buscando en la nube otro hogar activo.
  if (!(await checkCandidates()) && typeof fns.collectionGroup === 'function') {
    await collectFromCloud();
    await checkCandidates();
  }
  // Solo se muestra el error suave si no se encontró hogar activo:
  // con el hogar funcionando, un índice sin desplegar no es un problema.
  if (!diag.error && diag.status !== 'miembro activo' && softError) diag.error = softError;
  householdDiag = diag;
  if (typeof renderHouseholdChip === 'function') renderHouseholdChip();
  return diag;
}

async function recoverHouseholdMembershipIfNeeded(user, force = false) {
  // v177 + lote B: salir de un hogar es una decisión por código; el
  // descubrimiento automático no vuelve a meter en ESE hogar, pero
  // tampoco bloquea recuperar otro. Solo el botón manual (force)
  // re-entra a un hogar con opt-out.
  if (!fb.ready || !fb.db || !user || householdRecoveryInFlight) return false;
  if (getMembershipHouseholdCode()) return false;
  let pointer = readHouseholdPointer(user.uid);
  if (pointer && !force && isHouseholdOptedOut(user.uid, pointer.code)) return false;
  if (!pointer && force) {
    const diag = await discoverHouseholdMembership(user);
    if (diag.code && diag.status === 'miembro activo') {
      pointer = { code: diag.code, sections: diag.sections };
      rememberHouseholdPointer(user.uid, pointer.code, pointer.sections);
    }
  }
  if (!pointer) {
    // Sin puntero local: descubrir en segundo plano para el chip/modal,
    // sin bloquear; si aparece membresía activa, reintentar una vez.
    if (!force) {
      discoverHouseholdMembership(user).then(diag => {
        if (diag.code && diag.status === 'miembro activo' && !getMembershipHouseholdCode()
            && cloudState.user && cloudState.user.uid === user.uid) {
          rememberHouseholdPointer(user.uid, diag.code, diag.sections);
          householdRecoveryAttemptedKey = '';
          recoverHouseholdMembershipIfNeeded(user, true);
        }
      }).catch(() => {});
    }
    return false;
  }
  const attemptKey = `${user.uid}:${pointer.code}`;
  if (!force && householdRecoveryAttemptedKey === attemptKey &&
      Date.now() - householdRecoveryAttemptedAt < 30000) return false;
  householdRecoveryAttemptedKey = attemptKey;
  householdRecoveryAttemptedAt = Date.now();
  householdRecoveryInFlight = true;
  try {
    const fns = fb.fns;
    const [memberSnap, metaSnap] = await Promise.all([
      fns.getDoc(fns.doc(fb.db, 'households', pointer.code, 'members', user.uid)),
      fns.getDoc(fns.doc(fb.db, 'households', pointer.code, 'meta', 'config'))
        .catch(() => ({ exists: () => false, data: () => ({}) }))
    ]);
    const metaOwnerRecovery = metaSnap.exists() && metaSnap.data()?.ownerUid === user.uid;
    if (!metaOwnerRecovery && (!memberSnap.exists() || memberSnap.data()?.status !== 'active')) {
      clearHouseholdPointer(user.uid);
      return false;
    }
    const member = memberSnap.data() || {};
    // v179: role=owner en el documento no basta si la meta dice otro
    // titular; sin meta solo vale el titular legado.
    const isOwnerMember = metaSnap.exists()
      ? (metaSnap.data()?.ownerUid === user.uid)
      : member.role === 'owner';
    const levels = isOwnerMember ? detailShareLevels()
      : normalizeShareLevels(member.shareLevels, member.sections || pointer.sections);
    if (isOwnerMember) {
      cloudState.householdShareLevels = normalizeShareLevels(member.shareLevels, member.sections);
      // v311: titular confirmado (meta o miembro owner): prueba local
      // y estado titular ya, sin pasar por solo-ver al repintar.
      if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(user.uid, pointer.code);
      cloudState.householdOwnerUid = user.uid;
      cloudState.householdRole = 'owner';
      if (metaSnap.exists()) cloudState.householdMetaExists = true;
    } else if (metaSnap.exists() && typeof clearHouseholdOwnerProof === 'function') {
      clearHouseholdOwnerProof(user.uid, pointer.code);
    }
    const sections = shareLevelsToSections(levels);
    await saveUserHouseholdCode(pointer.code, sections, levels);
    if (!cloudState.user || cloudState.user.uid !== user.uid) return false;
    if (getMembershipHouseholdCode() === pointer.code) return true;
    cloudState.profileLoaded = true;
    cloudState.membershipHouseholdCode = pointer.code;
    cloudState.membershipShareLevels = levels;
    cloudState.membershipSharedSections = sections;
    cloudState.dataView = readStoredDataView(user.uid, pointer.code);
    applyEffectiveDataScope();
    if (cloudState.dataView === 'own') restoreScopeState('own', pointer.code);
    cloudState.activeScope = `households:${pointer.code}|${getShareLevelsSignature(getMembershipShareLevels())}|${cloudState.dataView}`;
    cloudState.status = 'syncing';
    renderAuthAndSyncUI();
    if (typeof renderActiveTab === 'function') renderActiveTab();
    attachDataListeners(user, cloudState.householdCode, 'switch_to_household', cloudState.sharedSections);
    return true;
  } catch (err) {
    console.warn('No se pudo recuperar la membresía del hogar:', err);
    return false;
  } finally {
    householdRecoveryInFlight = false;
  }
}

function generateHouseholdCode() {
  // v178: código nuevo más largo y con cripto (antes 6 chars con
  // Math.random). Los códigos existentes siguen valiendo.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(10);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let part = '';
  for (let i = 0; i < bytes.length; i++) part += alphabet[bytes[i] % alphabet.length];
  return `HOGAR-${part}`;
}

function getSectionScopeSegments(userId, householdCode, sectionKey, sharedOverride = null) {
  if (householdCode && isValidHouseholdCode(householdCode)
      && sectionUsesHouseholdScope(sectionKey, sharedOverride, householdCode)) {
    return ['households', householdCode];
  }
  return ['users', userId];
}

function getCloudScopeSegments(userId, householdCode, sectionKey = 'finance', sharedOverride = null) {
  return getSectionScopeSegments(userId, householdCode, sectionKey, sharedOverride);
}

/* Lote B: conteo de las 7 pestañas según rol. Titular: lo que
   comparte (meta). Receptor: lo que recibe (su membresía). */
function householdLevelsForCount() {
  if (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()) {
    return normalizeShareLevels(cloudState.householdShareLevels);
  }
  return getMembershipShareLevels();
}
function renderHouseholdChip() {
  const chip = document.getElementById('btn-household-chip');
  const lbl = document.getElementById('household-chip-label');
  if (!chip || !lbl) return;
  const pointer = cloudState.user ? readHouseholdPointer(cloudState.user.uid) : null;
  const membership = getMembershipHouseholdCode();
  chip.classList.remove('is-active', 'is-detected');
  if (!cloudState.user) {
    lbl.textContent = 'Hogar · sin sesión';
    chip.title = 'Hogar compartido: inicia sesión con Google para entrar';
  } else if (membership && typeof isOwnDataView === 'function' && isOwnDataView()) {
    chip.classList.add('is-active');
    lbl.textContent = 'Hogar oculto';
    chip.title = `Viendo tus datos propios · Hogar ${membership} oculto sin salir · Pulsa para gestionar`;
  } else if (membership) {
    chip.classList.add('is-active');
    if (!cloudState.householdMetaExists) {
      lbl.textContent = 'Hogar activo';
      chip.title = `Espacio Compartido activo (${membership}) · cargando acceso · Pulsa para gestionar`;
    } else {
      const n = countSharedLevels(householdLevelsForCount());
      lbl.textContent = `Hogar activo · ${n}/${SHAREABLE_TABS.length}`;
      chip.title = `Espacio Compartido activo (${membership}, ${n}/${SHAREABLE_TABS.length} pestañas ${isHouseholdOwnerKnown() ? 'compartidas' : 'recibidas'}) · Pulsa para gestionar`;
    }
  } else if (pointer || (householdDiag.code && householdDiag.status === 'miembro activo')) {
    chip.classList.add('is-detected');
    lbl.textContent = 'Hogar detectado';
    chip.title = `Sos miembro del hogar ${(pointer && pointer.code) || householdDiag.code} pero esta sesión todavía no entró · Pulsa para reparar el acceso`;
  } else {
    lbl.textContent = 'Hogar · individual';
    chip.title = 'Modo individual: pulsa para crear o unirte a un Hogar compartido';
  }
  chip.setAttribute('aria-label', chip.title);
  renderDataViewToggle();
}

function renderAuthAndSyncUI() {
  renderHouseholdChip();
  const pill = document.getElementById('cloud-sync-pill');
  const label = document.getElementById('cloud-sync-label');
  const slot = document.getElementById('auth-bar-slot');
  const syncIndicator = document.getElementById('cloud-sync-indicator');
  const householdBtn = document.getElementById('btn-household-space');
  const householdLbl = document.getElementById('household-btn-label');
  const subtitle = document.getElementById('brand-subtitle');
  const signOutItem = document.getElementById('menu-sign-out');
  const signOutDivider = document.getElementById('menu-signout-divider');
  const resetGuestItem = document.getElementById('menu-reset-guest');
  if (!pill || !label || !slot) return;

  if (signOutItem) signOutItem.classList.toggle('hidden', !cloudState.user);
  if (signOutDivider) signOutDivider.classList.toggle('hidden', !cloudState.user);
  if (resetGuestItem) resetGuestItem.classList.toggle('hidden', Boolean(cloudState.user));

  pill.classList.remove('synced', 'syncing', 'error');
  if (!cloudState.user) {
    if (syncIndicator) syncIndicator.classList.add('hidden');
    label.textContent = 'Solo local';
    pill.title = 'Guardado localmente en el navegador. Inicia sesión para sincronizar con la nube.';
    if (subtitle) subtitle.textContent = 'Guardado localmente en el navegador';
    if (householdBtn && householdLbl) {
      householdBtn.classList.remove('active');
      householdLbl.textContent = 'Hogar';
      householdBtn.title = 'Espacio Compartido / Hogar (inicia sesión con Google primero)';
    }
    slot.innerHTML = `
      <div class="dropdown-profile-card is-guest">
        <div class="user-avatar user-avatar-guest" aria-hidden="true">
          <svg class="ico" style="width:20px;height:20px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>
        </div>
        <div class="dropdown-profile-info">
          <span class="dropdown-profile-name">Invitado</span>
          <span class="dropdown-profile-email">Guardado en este dispositivo</span>
        </div>
      </div>
      <button class="dropdown-item" id="btn-google-signin" type="button" title="Iniciar sesión con Google para sincronizar en la nube">
        <svg style="width:18px;height:18px;flex-shrink:0" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
        <span>Iniciar sesión con Google</span>
      </button>
    `;
    document.getElementById('btn-google-signin').onclick = () => {
      document.getElementById('toolbar-dropdown')?.classList.add('hidden');
      handleGoogleSignIn();
    };
  } else {
    const isShared = Boolean(cloudState.householdCode);
    const membershipCode = getMembershipHouseholdCode();
    const ownView = Boolean(membershipCode && typeof isOwnDataView === 'function' && isOwnDataView());
    const sharedCount = membershipCode && cloudState.householdMetaExists
      ? countSharedLevels(householdLevelsForCount()) : 0;
    const sharedLabels = membershipCode && cloudState.householdMetaExists
      ? [formatShareLevelsSummaryEs(householdLevelsForCount())]
      : [];
    const pendingLabels = pendingSyncLabels(cloudState.user.uid, cloudState.householdCode);
    const pendingSync = pendingLabels.length > 0;
    if (syncIndicator) {
      const show = cloudState.status === 'error' || cloudState.status === 'syncing' || pendingSync;
      syncIndicator.classList.toggle('hidden', !show);
      syncIndicator.classList.toggle('is-error', cloudState.status === 'error');
      syncIndicator.classList.toggle('is-pending', cloudState.status !== 'error' && pendingSync);
      syncIndicator.textContent = cloudState.status === 'error'
        ? (String(cloudState.error || '').includes('Cuota agotada') ? '● Cuota agotada'
          : String(cloudState.error || '').startsWith('accountData:') ? '● Error al subir' : '● Error nube')
        : cloudState.status === 'syncing' ? '● Sincronizando' : `● ${pendingSyncShortText(pendingLabels)}`;
      syncIndicator.title = cloudState.status === 'error'
        ? (cloudState.error || 'Error de sincronización; los cambios quedan en este dispositivo')
        : `Falta subir a la nube: ${pendingLabels.join(', ') || 'cambios guardados en este dispositivo'}`;
    }
    if (cloudState.status === 'syncing') {
      if (!syncingSinceAt) syncingSinceAt = Date.now();
      scheduleSyncingWatchdog();
    } else {
      syncingSinceAt = 0;
      clearSyncingWatchdog();
    }
    if (cloudState.status === 'syncing') {
      pill.classList.add('syncing');
      label.textContent = 'Sincronizando...';
      const accountLabel = cloudState.user.email || cloudState.user.uid;
      pill.title = isShared
        ? `Sincronizando con Espacio Compartido (${membershipCode})...`
        : `Sincronizando tus datos propios (${accountLabel})...`;
    } else if (cloudState.status === 'error') {
      pill.classList.add('error');
      label.textContent = String(cloudState.error || '').includes('Cuota agotada') ? 'Cuota agotada'
        : String(cloudState.error || '').includes('permission-denied') ? 'Revisar reglas'
        : String(cloudState.error || '').startsWith('accountData:') ? (accountDataSizeWarning
          ? accountDataSizeWarning.split(';')[0].replace(' excede ', ' >').split(' (')[0]
          : 'Revisar sincronización') : 'Error nube';
      pill.title = String(cloudState.error || 'Error de sincronización').replace(/^accountData:\s*/, '');
    } else if (cloudState.status === 'local' && (!fb.ready || !fb.db)) {
      label.textContent = 'Sin conexión';
      pill.title = `Sesión iniciada (${cloudState.user.email || cloudState.user.uid}), sin conexión con la nube. Guardado localmente.`;
    } else if (pendingSync) {
      pill.classList.add('syncing');
      label.textContent = pendingSyncShortText(pendingLabels);
      pill.title = `Falta subir a la nube: ${pendingLabels.join(', ')}`;
    } else {
      pill.classList.add('synced');
      if (ownView) {
        label.textContent = 'Propio';
        pill.title = `Viendo tus datos propios · Hogar ${membershipCode} oculto`;
      } else if (!isShared) {
        label.textContent = 'Nube activa';
        pill.title = `Sincronizado con Cloud Firestore (${cloudState.user.email || cloudState.user.uid})`;
      } else if (sharedCount === SHAREABLE_TABS.length) {
        label.textContent = 'Compartido';
        pill.title = `Sincronizando todas las secciones en Espacio Compartido: ${membershipCode}`;
      } else {
        label.textContent = `Hogar (${sharedCount}/${SHAREABLE_TABS.length})`;
        pill.title = sharedCount > 0
          ? `Hogar ${membershipCode} · ${sharedLabels.join(', ')}`
          : `Hogar ${membershipCode} · Sin pestañas compartidas (todo individual)`;
      }
    }

    if (subtitle) {
      const viewerTag = (isShared && cloudState.householdMetaExists && cloudState.householdOwnerUid !== cloudState.user.uid && cloudState.householdRole === 'viewer')
        ? ' · Solo ver'
        : '';
      subtitle.textContent = ownView
        ? `Datos propios · Hogar ${membershipCode} oculto`
        : isShared
          ? `Espacio Compartido · ${membershipCode} (${sharedCount}/${SHAREABLE_TABS.length})${viewerTag}`
          : `Sincronizado con tu cuenta Google`;
    }

    if (householdBtn && householdLbl) {
      householdBtn.classList.toggle('active', Boolean(membershipCode));
      householdLbl.textContent = membershipCode
        ? `Hogar · ${membershipCode}${ownView ? ' (oculto)' : ''}` : 'Hogar';
      householdBtn.title = membershipCode
        ? `Espacio Compartido (${membershipCode}, ${sharedCount}/${SHAREABLE_TABS.length} pestañas)${ownView ? ' · viendo lo propio' : ''} · Pulsa para gestionar`
        : 'Activar o unirse a un Espacio Compartido / Hogar';
    }

    const displayName = cloudState.user.displayName || cloudState.user.email || 'Cuenta Google';
    const initial = (displayName.trim()[0] || 'U').toUpperCase();
    const avatarHtml = cloudState.user.photoURL
      ? `<img src="${esc(cloudState.user.photoURL)}" alt="${esc(displayName)}" referrerpolicy="no-referrer" />`
      : esc(initial);
    const hasPendingSync = Boolean(
      cloudState.status === 'syncing' || !fb.ready || !fb.db || pendingSync
    );
    const syncStateLine = cloudState.status === 'error'
      ? 'Error al sincronizar'
      : cloudState.status === 'syncing'
        ? 'Sincronizando...'
        : (!fb.ready || !fb.db)
          ? 'Sin conexión (local)'
          : hasPendingSync
            ? pendingSyncText(pendingLabels)
            : (ownView ? 'Datos propios · hogar oculto' : isShared ? `Compartido (${sharedCount}/${SHAREABLE_TABS.length})` : 'Sincronizado con la nube');
    const syncToneClass = cloudState.status === 'error'
      ? 'is-error'
      : (hasPendingSync ? 'is-syncing' : 'is-synced');
    const avatarRingClass = cloudState.status === 'error'
      ? 'avatar-ring-error'
      : (hasPendingSync ? 'avatar-ring-syncing' : 'avatar-ring-synced');

    slot.innerHTML = `
      <div class="dropdown-profile-card" title="${esc(cloudState.user.email || displayName)} · ${esc(syncStateLine)}">
        <div class="user-avatar ${avatarRingClass}" style="width:36px;height:36px" aria-label="Estado de sincronización: ${esc(syncStateLine)}">${avatarHtml}</div>
        <div class="dropdown-profile-info">
          <span class="dropdown-profile-name">${esc(displayName)}</span>
          <span class="dropdown-profile-sync ${syncToneClass}">
            <span class="sync-dot-inline" aria-hidden="true"></span>
            ${esc(syncStateLine)}
          </span>
        </div>
      </div>
    `;
  }
  if (typeof refreshNavBadges === 'function') refreshNavBadges();
  maybeRefreshHouseholdModal();
}

async function saveUserHouseholdCode(newCode, sharedSections = null, shareLevels = null, options = {}) {
  if (!fb.ready || !cloudState.user || !fb.db) {
    throw new Error('Debes iniciar sesión con Google para usar un Espacio Compartido.');
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const cleanCode = newCode ? normalizeHouseholdCode(newCode) : '';
  if (cleanCode && !isValidHouseholdCode(cleanCode)) {
    throw new Error('El Código de Hogar debe tener entre 4 y 32 caracteres (letras, números o guiones).');
  }
  let nextLevels = shareLevels !== null
    ? normalizeShareLevels(shareLevels, sharedSections)
    : (sharedSections !== null ? sectionsToShareLevels(sharedSections) : getMembershipShareLevels());
  let nextShared = shareLevelsToSections(nextLevels);
  const prevCode = getMembershipHouseholdCode();
  const prevLocal = {
    householdShareLevels: normalizeShareLevels(cloudState.householdShareLevels),
    householdMetaExists: cloudState.householdMetaExists,
    householdOwnerUid: cloudState.householdOwnerUid,
    householdRole: cloudState.householdRole
  };
  const prevWasOwner = Boolean(prevCode && cloudState.householdMetaExists
    && cloudState.householdOwnerUid === userId);
  // Lote B: edición completa = borrador de las 7 pestañas hecho sobre
  // la meta DESTINO. Un borrador del hogar anterior no se aplica a un
  // hogar propio existente: se carga su meta y manda ella.
  const levelsToApply = options.shareLevelsToApply
    ? normalizeShareLevels(options.shareLevelsToApply) : null;
  const completeEditForDest = Boolean(options.applyShareLevelsToMeta && levelsToApply
    && options.levelsBaseCode === cleanCode);
  let adoptHouseholdLevels = null;
  let destIsOwner = false;
  let rollbackMetaLevels = null;
  let createdMeta = false;
  let createdMemberDoc = false;

  if (cleanCode && cleanCode !== prevCode) {
    const metaRef = fns.doc(fb.db, 'households', cleanCode, 'meta', 'config');
    try {
      const metaSnap = await fns.getDoc(metaRef);
      if (metaSnap.exists()) {
        const meta = metaSnap.data() || {};
        if (meta.ownerUid !== userId) {
          const memberRef = fns.doc(fb.db, 'households', cleanCode, 'members', userId);
          const memberSnap = await fns.getDoc(memberRef);
          if (!memberSnap.exists() || memberSnap.data()?.status !== 'active') {
            throw new Error('Este espacio compartido está protegido. Pide un enlace de invitación o código QR al titular.');
          }
          const member = memberSnap.data() || {};
          nextLevels = normalizeShareLevels(member.shareLevels, member.sections);
          nextShared = shareLevelsToSections(nextLevels);
          adoptHouseholdLevels = normalizeShareLevels(meta.shareLevels, meta.sections);
        } else {
          const destLevels = normalizeShareLevels(meta.shareLevels, meta.sections);
          const memberRef = fns.doc(fb.db, 'households', cleanCode, 'members', userId);
          const memberSnap = await fns.getDoc(memberRef);
          if (completeEditForDest) {
            rollbackMetaLevels = destLevels;
            const batch = fns.writeBatch(fb.db);
            batch.update(metaRef, {
              shareLevels: levelsToApply,
              sections: shareLevelsToSections(levelsToApply),
              updatedAt: fns.serverTimestamp()
            });
            batch.set(memberRef, {
              sections: shareLevelsToSections(levelsToApply),
              shareLevels: levelsToApply,
              accessCustomized: false,
              ...(typeof fns.deleteField === 'function'
                ? { accessCeilingLevels: fns.deleteField() } : {}),
              updatedAt: fns.serverTimestamp()
            }, { merge: true });
            await batch.commit();
            adoptHouseholdLevels = levelsToApply;
          } else {
            adoptHouseholdLevels = destLevels;
            if (!memberSnap.exists()) {
              createdMemberDoc = true;
              await fns.setDoc(memberRef, {
                userId,
                displayName: getOwnerDisplayLabel(cloudState.user),
                email: String(cloudState.user.email || '').slice(0, 120),
                role: 'owner',
                sections: shareLevelsToSections(destLevels),
                shareLevels: destLevels,
                inviteToken: '',
                status: 'active',
                accessCustomized: false,
                joinedAt: fns.serverTimestamp(),
                updatedAt: fns.serverTimestamp()
              });
            }
          }
          destIsOwner = true;
          nextLevels = detailShareLevels();
          nextShared = shareLevelsToSections(nextLevels);
        }
      } else {
        const ownMemberSnap = await fns.getDoc(
          fns.doc(fb.db, 'households', cleanCode, 'members', userId));
        if (ownMemberSnap.exists() && ownMemberSnap.data()?.role !== 'owner') {
          throw new Error('Este espacio compartido está protegido. Pide un enlace de invitación o código QR al titular.');
        }
        const isLegacyOwner = ownMemberSnap.exists()
          && ownMemberSnap.data()?.role === 'owner'
          && ownMemberSnap.data()?.status === 'active';
        if (!isLegacyOwner && !/^HOGAR-[A-HJ-NP-Z2-9]{10,26}$/.test(cleanCode)) {
          throw new Error('Para crear un hogar nuevo usá el código generado (botón de generar), no uno corto tipeado. Si el hogar ya existe, pedí un enlace de invitación al titular.');
        }
        // Hogar nuevo: vale el borrador de creación. Legado: manda su
        // documento de titular salvo edición completa sobre este código.
        const createLevels = isLegacyOwner && !completeEditForDest
          ? normalizeShareLevels(ownMemberSnap.data().shareLevels, ownMemberSnap.data().sections)
          : (levelsToApply || normalizeShareLevels(cloudState.householdShareLevels));
        const batch = fns.writeBatch(fb.db);
        const ownerLabel = typeof getOwnerDisplayLabel === 'function' ? getOwnerDisplayLabel(cloudState.user) : 'Titular';
        batch.set(metaRef, {
          ownerUid: userId,
          ownerLabel,
          shareLevels: createLevels,
          sections: shareLevelsToSections(createLevels),
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        batch.set(fns.doc(fb.db, 'households', cleanCode, 'members', userId), {
          userId,
          displayName: ownerLabel,
          email: String(cloudState.user.email || '').slice(0, 120),
          role: 'owner',
          sections: shareLevelsToSections(createLevels),
          shareLevels: createLevels,
          inviteToken: '',
          status: 'active',
          joinedAt: ownMemberSnap.exists() && ownMemberSnap.data()?.joinedAt
            ? ownMemberSnap.data().joinedAt : fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        await batch.commit();
        createdMeta = true;
        createdMemberDoc = !ownMemberSnap.exists();
        adoptHouseholdLevels = createLevels;
        destIsOwner = true;
        nextLevels = detailShareLevels();
        nextShared = shareLevelsToSections(nextLevels);
      }
    } catch (err) {
      if (err?.code === 'permission-denied') {
        throw new Error('Este espacio compartido está protegido. Necesitas aceptar un enlace de invitación o código QR para entrar.');
      }
      throw err;
    }
  }

  const settingsRef = fns.doc(fb.db, 'users', userId, 'profile', 'settings');
  try {
    const snap = await fns.getDoc(settingsRef);
    const existing = snap.exists() ? (snap.data() || {}) : {};
    const payload = {
      userId,
      householdCode: cleanCode,
      sharedSections: nextShared,
      shareLevels: nextLevels,
      updatedAt: fns.serverTimestamp()
    };
    if (!existing.createdAt) payload.createdAt = fns.serverTimestamp();
    await fns.setDoc(settingsRef, payload, { merge: true });
  } catch (err) {
    // Lote B: rollback si falla activar/cambiar. La meta destino
    // vuelve a sus niveles; una meta recién creada se borra; el
    // estado local vuelve a como estaba.
    try {
      if (rollbackMetaLevels && cleanCode) {
        const batch = fns.writeBatch(fb.db);
        batch.update(fns.doc(fb.db, 'households', cleanCode, 'meta', 'config'), {
          shareLevels: rollbackMetaLevels,
          sections: shareLevelsToSections(rollbackMetaLevels),
          updatedAt: fns.serverTimestamp()
        });
        batch.set(fns.doc(fb.db, 'households', cleanCode, 'members', userId), {
          sections: shareLevelsToSections(rollbackMetaLevels),
          shareLevels: rollbackMetaLevels,
          accessCustomized: false,
          updatedAt: fns.serverTimestamp()
        }, { merge: true });
        await batch.commit();
      } else if (createdMeta && cleanCode) {
        const batch = fns.writeBatch(fb.db);
        batch.delete(fns.doc(fb.db, 'households', cleanCode, 'meta', 'config'));
        if (createdMemberDoc) {
          batch.delete(fns.doc(fb.db, 'households', cleanCode, 'members', userId));
        }
        await batch.commit();
      } else if (createdMemberDoc && cleanCode) {
        await fns.deleteDoc(fns.doc(fb.db, 'households', cleanCode, 'members', userId));
      }
    } catch (rollbackErr) {
      console.warn('Rollback del hogar no se pudo completar:', rollbackErr?.code || rollbackErr);
    }
    cloudState.householdShareLevels = prevLocal.householdShareLevels;
    cloudState.householdMetaExists = prevLocal.householdMetaExists;
    cloudState.householdOwnerUid = prevLocal.householdOwnerUid;
    cloudState.householdRole = prevLocal.householdRole;
    throw err;
  }
  if (adoptHouseholdLevels) cloudState.householdShareLevels = adoptHouseholdLevels;
  if (destIsOwner && cleanCode) {
    cloudState.householdMetaExists = true;
    cloudState.householdOwnerUid = userId;
    cloudState.householdRole = 'owner';
    if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(userId, cleanCode);
  }
  if (cleanCode) {
    clearHouseholdOptOut(userId, cleanCode);
    rememberHouseholdPointer(userId, cleanCode, nextShared, nextLevels);
  } else clearHouseholdPointer(userId);
  writeHouseholdIndex(userId, cleanCode, nextShared, nextLevels);

  // Cambiar de hogar: pendientes del anterior huérfanos fuera y, si
  // no era titular, salir de su membresía sin tragar el error.
  let previousLeaveError = '';
  if (prevCode && prevCode !== cleanCode) {
    purgeHouseholdPendings(userId, prevCode);
    if (cleanCode && !prevWasOwner && options.leavePrevious !== false) {
      try {
        let wasOwner = false;
        if (!cloudState.householdMetaExists || prevLocal.householdOwnerUid !== userId) {
          const prevMeta = await fns.getDoc(
            fns.doc(fb.db, 'households', prevCode, 'meta', 'config'))
            .catch(() => ({ exists: () => false, data: () => ({}) }));
          wasOwner = prevMeta.exists() && prevMeta.data()?.ownerUid === userId;
        }
        if (!wasOwner) {
          await fns.deleteDoc(fns.doc(fb.db, 'households', prevCode, 'members', userId));
        }
      } catch (err) {
        previousLeaveError = err?.message || 'No se pudo salir del hogar anterior.';
        setHouseholdOptOut(userId, prevCode);
        console.warn('No se pudo salir del hogar anterior:', err?.code || err);
      }
    }
  }
  return {
    code: cleanCode,
    sharedSections: nextShared,
    shareLevels: nextLevels,
    householdShareLevels: adoptHouseholdLevels
      ? normalizeShareLevels(adoptHouseholdLevels) : null,
    previousCode: prevCode,
    previousLeaveError
  };
}

/* Lote B: modal Hogar en vivo. Si niveles/rol/meta cambian con el
   modal abierto, sin borrador se re-renderiza; con borrador se
   invalida y guardar queda deshabilitado hasta reabrir. Sin meta
   cargada, guardar también queda deshabilitado. */
let householdModalLiveState = null;
function householdModalLiveSig() {
  return [
    getMembershipHouseholdCode(),
    getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels)),
    getShareLevelsSignature(getMembershipShareLevels()),
    cloudState.householdRole,
    cloudState.householdOwnerUid,
    cloudState.householdMetaExists ? 'meta' : 'sin-meta',
    cloudState.dataView
  ].join('|');
}
function maybeRefreshHouseholdModal() {
  const state = householdModalLiveState;
  if (!state) return;
  const activateBtn = document.getElementById('btn-activate-household');
  if (!activateBtn || !document.getElementById('m-backdrop')) return;
  if (/Guardando|Conectando|Saliendo/.test(activateBtn.textContent || '')) return;
  if (state.metaPending && (cloudState.householdMetaExists || (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()))) {
    state.metaPending = false;
    if (typeof state.refreshUi === 'function') state.refreshUi();
  }
  const sig = householdModalLiveSig();
  if (sig === state.sig) return;
  state.sig = sig;
  if (state.dirty) {
    state.invalidated = true;
    activateBtn.disabled = true;
    activateBtn.textContent = 'El hogar cambió en vivo';
    const errBox = document.getElementById('household-modal-err');
    if (errBox) {
      errBox.textContent = 'El acceso del hogar cambió mientras editabas. Cerrá y volvé a abrir el Hogar para guardar sobre los datos nuevos.';
      errBox.classList.remove('hidden');
    }
    return;
  }
  openHouseholdModal();
}
function openHouseholdModal() {
  const root = document.getElementById('modal-root');

  if (!cloudState.user) {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Espacio Compartido / Hogar" style="overscroll-behavior:contain">
          <div class="modal-title">Espacio Compartido / Hogar</div>
          <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.45">
            Sincroniza en tiempo real las secciones que elijas (sueldo y presupuesto, nóminas, deudas, ahorros o préstamos) con otra persona usando cuentas de Google distintas. Para crear o introducir un Código de Hogar primero inicia sesión con Google.
          </p>
          <div class="modal-actions">
            <button class="btn btn-ghost" id="m-cancel">Cerrar</button>
            <button class="btn btn-primary" id="m-signin">Iniciar sesión con Google</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
    document.getElementById('m-signin').onclick = async () => {
      closeModal();
      await handleGoogleSignIn();
    };
    return;
  }

  const activeCode = getMembershipHouseholdCode();
  const ownView = Boolean(activeCode && typeof isOwnDataView === 'function' && isOwnDataView());
  const detectedPointer = !activeCode && cloudState.user ? readHouseholdPointer(cloudState.user.uid) : null;
  const initialShared = getMembershipSharedSections();
  const iAmModalOwner = !activeCode || typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner();
  // v177: el titular edita lo que COMPARTE (meta del hogar), no su propio
  // acceso, que siempre es detalle completo.
  const initialLevels = activeCode && iAmModalOwner
    ? normalizeShareLevels(cloudState.householdShareLevels)
    : (activeCode ? getMembershipShareLevels() : defaultShareLevels());
  const draftLevels = { ...initialLevels };
  const initialSig = getShareLevelsSignature(initialLevels);
  householdModalLiveState = {
    sig: householdModalLiveSig(), activeCode, dirty: false, invalidated: false,
    metaPending: Boolean(activeCode && !cloudState.householdMetaExists && !(typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())),
    refreshUi: null
  };

  const sectionsHtml = SHAREABLE_TABS.map(tab => `
    <div class="hh-share-row" data-section="${tab.key}" style="display:flex;align-items:center;gap:12px;min-height:48px;padding:8px 12px;border:1px solid var(--border);border-radius:12px;background:var(--bg-card);transition:border-color 0.15s,background 0.15s">
      <div style="flex:1;min-width:0">
        <div style="font-size:0.86rem;font-weight:700;color:var(--text-main);line-height:1.25">${esc(tab.label)}</div>
        <div style="font-size:0.74rem;color:var(--text-muted);line-height:1.3;margin-top:2px">${esc(tab.desc)}</div>
      </div>
      <select class="input hh-level-sel" data-tab="${tab.key}" aria-label="Nivel para ${esc(tab.label)}" style="width:auto;min-width:138px;flex-shrink:0">
        <option value="none" ${draftLevels[tab.key] === 'none' ? 'selected' : ''}>No compartir</option>
        <option value="summary" ${draftLevels[tab.key] === 'summary' ? 'selected' : ''}>Solo total</option>
        <option value="detail" ${draftLevels[tab.key] === 'detail' ? 'selected' : ''}>Detalle completo</option>
      </select>
    </div>
  `).join('');

  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card hh-modal-card" role="dialog" aria-modal="true" aria-label="Espacio Compartido / Hogar">
       <div class="hh-modal-scroll">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <div>
            <div class="modal-title">Espacio Compartido / Hogar</div>
            <div style="font-size:0.78rem;color:var(--text-muted)">Sincronización en tiempo real entre dos cuentas Google</div>
          </div>
          <button class="icon-btn" id="m-close-x" title="Cerrar">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>

        <div class="alert-box ${activeCode ? 'alert-info' : ''}" style="${activeCode ? '' : 'background:var(--bg-subtle);border:1px solid var(--border);color:var(--text-main)'}">
          <div style="flex:1;min-width:0">
            <div style="font-size:0.74rem;font-weight:700;opacity:0.8">${activeCode ? (ownView ? 'HOGAR OCULTO · VIENDO LO PROPIO' : 'ESPACIO COMPARTIDO ACTIVO') : 'MODO ACTUAL'}</div>
            <div style="font-size:0.94rem;font-weight:800;margin-top:2px">${activeCode ? esc(activeCode) : (detectedPointer ? `Miembro de ${esc(detectedPointer.code)} (sin entrar en esta sesión)` : 'Individual (solo tu cuenta)')}</div>
            ${activeCode ? `<div style="font-size:0.78rem;margin-top:3px;opacity:0.85">Se comparte: ${esc(formatShareLevelsSummaryEs(initialLevels))}</div>` : ''}
            ${detectedPointer ? `<div style="font-size:0.78rem;margin-top:3px;opacity:0.85">Tu cuenta ya forma parte de este hogar, pero esta sesión quedó en modo individual. Repará el acceso para ver las secciones compartidas.</div>` : ''}
          </div>
          ${activeCode ? `<button class="btn btn-tonal" id="btn-copy-household" type="button" style="min-height:48px;padding:0.35rem 0.75rem;font-size:0.76rem">Copiar código</button>` : ''}
        </div>

        ${activeCode && cloudState.householdMetaExists && cloudState.householdOwnerUid !== cloudState.user.uid ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div style="font-size:0.8rem;line-height:1.4;flex:1;min-width:180px">
            <strong>Qué estás viendo</strong><br>
            <span style="color:var(--text-muted)">${ownView ? 'Tus datos propios, editables. Lo compartido queda oculto sin salir del hogar.' : 'Lo compartido del hogar según tu rol.'}</span>
          </div>
          <div class="data-view-toggle" role="group" aria-label="Ver datos compartidos o propios">
            <button type="button" data-modal-data-view="shared" aria-pressed="${ownView ? 'false' : 'true'}">Compartido</button>
            <button type="button" data-modal-data-view="own" aria-pressed="${ownView ? 'true' : 'false'}">Propio</button>
          </div>
        </div>` : ''}

        ${activeCode && (typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner()) ? `
          <button class="btn btn-primary btn-block" id="btn-open-invite-modal" type="button" style="min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px">
            <svg class="ico" style="width:18px;height:18px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3M14 20h6"/></svg>
            <span>Invitar con enlace y QR</span>
          </button>
        ` : ''}

        <div id="hh-diagnostic" style="font-size:0.76rem;line-height:1.5;background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px;padding:10px 12px">
          <div style="font-weight:800">Diagnóstico del hogar</div>
          <div>Cuenta actual: ${esc(cloudState.user.email || 'sin correo')} · uid …${esc(String(cloudState.user.uid).slice(-6))}</div>
          <div>Código en esta sesión: ${activeCode ? esc(activeCode) : 'ninguno (modo individual)'}${activeCode ? ` · vista ${ownView ? 'Propio (hogar oculto)' : 'Compartido'}` : ''}</div>
          <div id="hh-diagnostic-body">Comprobando membresía en la nube…</div>
        </div>
        <button class="btn ${detectedPointer ? 'btn-primary' : 'btn-tonal'} btn-block" id="btn-repair-household" type="button" style="min-height:48px">${detectedPointer ? `Reparar acceso al hogar ${esc(detectedPointer.code)}` : 'Buscar mi hogar y reparar acceso'}</button>
        ${activeCode ? `<div id="hh-access-panel"></div>` : ''}

        ${(!activeCode || typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner()) ? `
        <div class="field-group">
          <label class="field-label" style="color:var(--text-main)">Código de Hogar (para crear un espacio)</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="input" id="household-code-input" type="text" maxlength="32" placeholder="Ej: HOGAR-7K4M" value="${esc(activeCode)}" style="flex:1;min-width:170px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase" />
            <button class="btn btn-tonal" id="btn-gen-household" type="button" style="min-height:48px">Generar código</button>
          </div>
          <div style="font-size:0.76rem;color:var(--text-muted);line-height:1.4">
            Para invitar a otra persona de forma segura, usa <strong>Invitar con enlace y QR</strong>. Abajo elegís por pestaña si no se comparte, si va solo el total o el detalle completo.
          </div>
        </div>

        <div class="field-group" style="gap:8px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div>
              <div class="field-label" style="color:var(--text-main);margin:0">¿Qué quieres compartir con tu hogar?</div>
              <div id="hh-shared-count" style="font-size:0.74rem;color:var(--text-muted);margin-top:2px">${countSharedLevels(draftLevels)} de ${SHAREABLE_TABS.length} pestañas compartidas</div>
            </div>
            <div style="display:flex;gap:6px">
              <button class="btn btn-ghost" id="btn-hh-share-all" type="button" style="min-height:48px;padding:0 10px;font-size:0.76rem">Todo</button>
              <button class="btn btn-ghost" id="btn-hh-share-none" type="button" style="min-height:48px;padding:0 10px;font-size:0.76rem">Nada</button>
            </div>
          </div>
          <div id="hh-sections-list" style="display:flex;flex-direction:column;gap:8px">
            ${sectionsHtml}
          </div>
          <div style="font-size:0.73rem;color:var(--text-muted);line-height:1.4;background:var(--bg-subtle);border:1px solid var(--border);border-radius:10px;padding:8px 10px">
            <strong>«Solo total» es privado de verdad:</strong> a la otra cuenta le llega únicamente un resumen con totales; los ítems nunca salen de tu cuenta.
            <strong>Siempre privados:</strong> apariencia y preferencias, clave API de Gemini, borrador del Simulador de salario y tablas de IRPF locales.
            ${activeCode ? '<strong>Editar en vivo:</strong> al guardar, el cambio se aplica a las personas del hogar al instante, sin cerrar el hogar ni volver a invitar.' : ''}
          </div>
          <button class="btn btn-tonal btn-block" id="btn-hh-preview" type="button" style="min-height:48px" aria-expanded="false">Ver como lo ve la otra persona</button>
          <div id="hh-preview-box"></div>
        </div>
        ` : ''}

       </div>

        <div class="hh-modal-footer">
          <div id="household-modal-err" class="alert-box alert-error hidden"></div>
          <div class="modal-actions hh-modal-actions">
            ${activeCode
              ? `<button class="btn" id="btn-leave-household" type="button" style="min-height:48px;color:var(--rose);border-color:color-mix(in srgb, var(--rose) 35%, transparent)">Salir del espacio compartido</button>`
              : `<span></span>`}
            <div class="hh-modal-actions-main">
              <button class="btn btn-ghost" id="m-cancel" type="button" style="min-height:48px">Cancelar</button>
              <button class="btn btn-primary" id="btn-activate-household" type="button" style="min-height:48px">${activeCode ? 'Guardar cambios' : 'Activar Hogar'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const errBox = document.getElementById('household-modal-err');
  const countEl = document.getElementById('hh-shared-count');
  const codeInput = document.getElementById('household-code-input');
  const activateBtn = document.getElementById('btn-activate-household');

  const showModalErr = msg => {
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  };

  const isOwnerView = !activeCode || typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner();
  const getPrimaryLabel = () => {
    if (!activeCode) return 'Activar Hogar';
    const typed = codeInput ? normalizeHouseholdCode(codeInput.value) : activeCode;
    return (typed && typed !== activeCode) ? 'Cambiar / Activar' : 'Guardar cambios';
  };

  if (activateBtn && !isOwnerView) {
    activateBtn.classList.add('hidden');
  }

  /* v315: vista previa de solo lectura con los niveles del borrador.
     No muta permisos, datos ni sincronización; si está abierta y un
     nivel cambia, se repinta con el borrador nuevo. */
  let hhPreviewOpen = false;
  const renderHhPreview = () => {
    const box = document.getElementById('hh-preview-box');
    const btn = document.getElementById('btn-hh-preview');
    if (!box || !btn) return;
    btn.setAttribute('aria-expanded', hhPreviewOpen ? 'true' : 'false');
    btn.textContent = hhPreviewOpen
      ? 'Ocultar vista previa' : 'Ver como lo ve la otra persona';
    if (!hhPreviewOpen) { box.innerHTML = ''; return; }
    if (typeof renderHouseholdPreviewHtml !== 'function'
        || typeof buildHouseholdSummary !== 'function') {
      box.innerHTML = '<p style="font-size:0.8rem;color:var(--text-muted)">La vista previa no está disponible ahora.</p>';
      return;
    }
    try {
      box.innerHTML = renderHouseholdPreviewHtml(
        draftLevels, buildHouseholdSummary(), SHAREABLE_TABS, esc, formatEuro);
    } catch (_) {
      box.innerHTML = '<p style="font-size:0.8rem;color:var(--text-muted)">No se pudo armar la vista previa; no se tocó nada.</p>';
    }
  };

  const syncShareUi = () => {
    const n = countSharedLevels(draftLevels);
    if (countEl) {
      countEl.textContent = `${n} de ${SHAREABLE_TABS.length} pestañas compartidas`;
    }
    document.querySelectorAll('.hh-level-sel').forEach(sel => {
      sel.value = draftLevels[sel.dataset.tab];
    });
    document.querySelectorAll('.hh-share-row').forEach(row => {
      const on = draftLevels[row.dataset.section] !== 'none';
      row.style.borderColor = on ? 'color-mix(in srgb, var(--primary) 45%, var(--border))' : 'var(--border)';
      row.style.background = on ? 'color-mix(in srgb, var(--primary) 7%, var(--bg-card))' : 'var(--bg-subtle)';
    });
    if (householdModalLiveState) {
      const typed = codeInput ? normalizeHouseholdCode(codeInput.value) : activeCode;
      householdModalLiveState.dirty =
        getShareLevelsSignature(draftLevels) !== initialSig || typed !== activeCode;
    }
    if (activateBtn && isOwnerView) {
      const metaPending = Boolean(activeCode && !cloudState.householdMetaExists && !(typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()));
      activateBtn.disabled = metaPending || Boolean(householdModalLiveState?.invalidated);
      activateBtn.textContent = metaPending ? 'Cargando hogar…'
        : (householdModalLiveState?.invalidated ? 'El hogar cambió en vivo' : getPrimaryLabel());
      activateBtn.title = metaPending
        ? 'Esperando la configuración del hogar para poder guardar' : '';
    }
    if (hhPreviewOpen) renderHhPreview();
  };

  if (householdModalLiveState) householdModalLiveState.refreshUi = syncShareUi;
  syncShareUi();
  // v317: lectura activa meta/miembro al abrir (independientes, con
  // timeout). Antes se esperaba al listener y el titular activo
  // quedaba en «Cargando hogar…» con 0/7 aunque su membresía owner
  // ya trajera los niveles; su selección nunca se podía guardar.
  if (activeCode && fb.ready && fb.db && cloudState.user) {
    const denied315 = { exists: () => false, data: () => ({}) };
    Promise.all([
      runFirestoreWithTimeout('getDoc', 'households/meta', () => fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'meta', 'config')), 10000).catch(() => denied315),
      runFirestoreWithTimeout('getDoc', 'households/member', () => fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'members', cloudState.user.uid)), 10000).catch(() => denied315)
    ]).then(([metaSnap, memberSnap]) => {
      if (!document.getElementById('m-backdrop') || getMembershipHouseholdCode() !== activeCode) return;
      const member = memberSnap.exists() ? (memberSnap.data() || {}) : {};
      const meta = metaSnap.exists() ? (metaSnap.data() || {}) : null;
      const iAmOwner315 = Boolean((meta && meta.ownerUid === cloudState.user.uid)
        || (!meta && member.role === 'owner' && member.status === 'active')
        || (meta && !meta.ownerUid && member.role === 'owner' && member.status === 'active'));
      if (meta) {
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = meta.ownerUid || cloudState.householdOwnerUid;
        if (iAmOwner315) cloudState.householdShareLevels = normalizeShareLevels(meta.shareLevels, meta.sections);
      } else if (iAmOwner315) {
        cloudState.householdOwnerUid = cloudState.user.uid;
        cloudState.householdRole = 'owner';
        if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(cloudState.user.uid, activeCode);
        cloudState.householdShareLevels = normalizeShareLevels(member.shareLevels, member.sections);
      }
      if (iAmOwner315 && householdModalLiveState && !householdModalLiveState.dirty
          && getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels)) !== initialSig) {
        openHouseholdModal();
        return;
      }
      syncShareUi();
    }).catch(() => syncShareUi());
  }
  document.querySelectorAll('[data-modal-data-view]').forEach(btn => {
    btn.disabled = dataViewSwitchInFlight;
    btn.onclick = async () => {
      if (dataViewSwitchInFlight) return;
      btn.disabled = true;
      await setDataView(btn.dataset.modalDataView);
      openHouseholdModal();
    };
  });
  if (!window.__hhModalEscapeBound) {
    window.__hhModalEscapeBound = true;
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.getElementById('m-backdrop')) closeModal();
    });
  }

  document.getElementById('m-cancel').onclick = closeModal;
  document.getElementById('m-close-x').onclick = closeModal;
  document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };

  const hhPreviewBtn = document.getElementById('btn-hh-preview');
  if (hhPreviewBtn) {
    hhPreviewBtn.onclick = () => {
      hhPreviewOpen = !hhPreviewOpen;
      renderHhPreview();
    };
  }

  const inviteModalBtn = document.getElementById('btn-open-invite-modal');
  if (inviteModalBtn) {
    inviteModalBtn.onclick = () => {
      if (typeof openCreateInviteModal === 'function') openCreateInviteModal();
    };
  }

  if (activeCode && typeof hydrateHouseholdAccessPanel === 'function') {
    hydrateHouseholdAccessPanel(activeCode);
  }

  if (codeInput) {
    codeInput.oninput = e => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      errBox.classList.add('hidden');
      syncShareUi();
    };
  }

  document.querySelectorAll('.hh-level-sel').forEach(sel => {
    sel.onchange = () => {
      draftLevels[sel.dataset.tab] = sel.value;
      errBox.classList.add('hidden');
      syncShareUi();
    };
  });

  const shareAllBtn = document.getElementById('btn-hh-share-all');
  if (shareAllBtn) {
    shareAllBtn.onclick = () => {
      SHAREABLE_TABS.forEach(tab => { draftLevels[tab.key] = 'detail'; });
      errBox.classList.add('hidden');
      syncShareUi();
    };
  }

  const shareNoneBtn = document.getElementById('btn-hh-share-none');
  if (shareNoneBtn) {
    shareNoneBtn.onclick = () => {
      SHAREABLE_TABS.forEach(tab => { draftLevels[tab.key] = 'none'; });
      errBox.classList.add('hidden');
      syncShareUi();
    };
  }

  const diagBody = document.getElementById('hh-diagnostic-body');
  const paintDiag = diag => {
    if (!diagBody || !document.body.contains(diagBody)) return;
    const secLabels = diag.levels
      ? formatShareLevelsSummaryEs(diag.levels)
      : (diag.sections
        ? SHAREABLE_SECTIONS.filter(sec => diag.sections[sec.key]).map(sec => sec.label).join(', ') || 'ninguna'
        : '—');
    diagBody.innerHTML =
      `Código detectado: ${diag.code ? esc(diag.code) : (diag.codes?.length ? esc(diag.codes.join(', ')) : 'ninguno')}${diag.source ? ` (${esc(diag.source)})` : ''}<br>` +
      `Estado de membresía: ${esc(diag.status)}${diag.role ? ` · rol ${esc(diag.role)}` : ''}<br>` +
      (diag.status === 'múltiples hogares'
        ? 'Sos miembro de más de un hogar y no hay uno elegido en esta cuenta: escribí el código del hogar al que querés entrar o pedí una invitación nueva.<br>'
        : `Pestañas de la membresía: ${esc(secLabels)}`) +
      (diag.error && !activeCode && diag.status !== 'miembro activo' ? `<br><span style="color:var(--rose)">Error: ${esc(diag.error)}</span>` : '') +
      (!diag.code ? '<br>Si el titular te ve como miembro pero acá no aparece, casi seguro estás con otra cuenta Google distinta de la que aceptó la invitación: compará el correo de arriba con el que ve el titular en «Personas con acceso».' : '');
  };
  if (diagBody && typeof discoverHouseholdMembership === 'function') {
    discoverHouseholdMembership(cloudState.user, true).then(paintDiag).catch(() => paintDiag(householdDiag));
  }

  const repairBtn = document.getElementById('btn-repair-household');
  if (repairBtn) repairBtn.onclick = async () => {
    repairBtn.disabled = true;
    repairBtn.textContent = 'Buscando y reparando...';
    const diag = await discoverHouseholdMembership(cloudState.user, true);
    paintDiag(diag);
    if (diag.code && diag.status === 'miembro activo') {
      rememberHouseholdPointer(cloudState.user.uid, diag.code, diag.sections);
    }
    householdRecoveryAttemptedKey = '';
    if (getMembershipHouseholdCode() && cloudState.dataView === 'own') {
      await setDataView('shared');
    }
    const ok = await recoverHouseholdMembershipIfNeeded(cloudState.user, true);
    if (ok || getMembershipHouseholdCode()) {
      showToast('Hogar activo: ya estás en el espacio compartido');
      openHouseholdModal();
    } else {
      repairBtn.disabled = false;
      repairBtn.textContent = 'Reintentar buscar mi hogar';
      showModalErr(diag.status === 'múltiples hogares'
        ? `Sos miembro de varios hogares (${(diag.codes || []).join(', ')}) y ninguno está elegido en esta cuenta. Escribí el código del hogar al que querés entrar o pedí una invitación nueva.`
        : diag.code
          ? `Se detectó el hogar ${diag.code} (${diag.status}) pero no se pudo entrar. Revisá tu conexión.`
          : 'No se encontró ninguna membresía para esta cuenta. Revisá que sea la misma cuenta Google que aceptó la invitación, o pedí una invitación nueva y aceptala con esta cuenta.');
    }
  };

  const genBtn = document.getElementById('btn-gen-household');
  if (genBtn && codeInput) {
    genBtn.onclick = () => {
      codeInput.value = generateHouseholdCode();
      errBox.classList.add('hidden');
      if (activateBtn) activateBtn.textContent = getPrimaryLabel();
    };
  }

  const copyBtn = document.getElementById('btn-copy-household');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(activeCode);
        showToast(`Código ${activeCode} copiado al portapapeles`);
      } catch (_) {
        showToast(`Código activo: ${activeCode}`);
      }
    };
  }

  if (activateBtn && isOwnerView && codeInput) {
    activateBtn.onclick = async () => {
      if (activeCode && !cloudState.householdMetaExists
          && !(typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())) {
        showModalErr('Todavía se está cargando la configuración del hogar. Esperá unos segundos.');
        return;
      }
      if (householdModalLiveState?.invalidated) {
        showModalErr('El acceso del hogar cambió mientras editabas. Cerrá y volvé a abrir el Hogar.');
        return;
      }
      const code = normalizeHouseholdCode(codeInput.value);
      if (!isValidHouseholdCode(code)) {
        showModalErr('Introduce un código válido de entre 4 y 32 caracteres (letras, números o guiones).');
        return;
      }
      const nextLevels = normalizeShareLevels(draftLevels);
      const hasSharedChanged = getShareLevelsSignature(nextLevels) !== initialSig;
      const sharedCount = countSharedLevels(nextLevels);

      if (code === activeCode && !hasSharedChanged) {
        closeModal();
        showToast(`Sin cambios en el hogar ${code}`);
        return;
      }
      activateBtn.disabled = true;
      activateBtn.textContent = code === activeCode ? 'Guardando...' : 'Conectando...';
      const prevHouseholdLevels = normalizeShareLevels(cloudState.householdShareLevels);
      const prevTransitionMode = cloudState.pendingTransitionMode;
      const prevDataView = cloudState.dataView;
      try {
        if (code === activeCode && typeof applyHouseholdShareLevelsLive === 'function') {
          // v177: edición en vivo para todos los miembros e invitaciones.
          const res = await applyHouseholdShareLevelsLive(nextLevels);
          closeModal();
          showToast(`Guardado en vivo · ${sharedCount} de ${SHAREABLE_TABS.length} pestañas · aplicado a ${res.membersUpdated} persona${res.membersUpdated === 1 ? '' : 's'}`);
          return;
        }
        // Confirmar pendientes del alcance actual y cachear Propio
        // antes de entrar; si falla activar, rollback local completo.
        try {
          await Promise.race([
            flushAllPendingCloudOps(),
            new Promise(resolve => setTimeout(resolve, 3500))
          ]);
        } catch (_) {}
        cacheOwnScopeBeforeEnter(code);
        cloudState.pendingTransitionMode = 'switch_to_household';
        rememberDataView(cloudState.user.uid, 'shared', code);
        const res = await saveUserHouseholdCode(code,
          shareLevelsToSections(detailShareLevels()), detailShareLevels(),
          {
            applyShareLevelsToMeta: true,
            shareLevelsToApply: nextLevels,
            levelsBaseCode: activeCode
          });
        closeModal();
        const appliedCount = res.householdShareLevels
          ? countSharedLevels(res.householdShareLevels) : sharedCount;
        showToast(`Espacio Compartido ${code} activado (${appliedCount}/${SHAREABLE_TABS.length} pestañas compartidas)`);
        if (res.previousLeaveError) {
          showToast(`Ojo: no se pudo salir del hogar anterior ${res.previousCode}. Quedó bloqueado en esta cuenta para no volver a entrar solo.`);
        }
      } catch (err) {
        cloudState.householdShareLevels = prevHouseholdLevels;
        cloudState.pendingTransitionMode = prevTransitionMode;
        if (activeCode) rememberDataView(cloudState.user.uid, prevDataView, activeCode);
        activateBtn.disabled = false;
        activateBtn.textContent = getPrimaryLabel();
        showModalErr(err?.message || 'No se pudo guardar la configuración del hogar.');
      }
    };
  }

  const leaveBtn = document.getElementById('btn-leave-household');
  if (leaveBtn) {
    leaveBtn.onclick = async () => {
      leaveBtn.disabled = true;
      leaveBtn.textContent = 'Saliendo...';
      try {
        // v179: titular solo con meta cargada/verificada; sin meta no
        // se decide a ciegas (un receptor podía figurar titular).
        let iAmOwner = Boolean(cloudState.householdMetaExists
          && cloudState.householdOwnerUid === cloudState.user.uid);
        if (!cloudState.householdMetaExists && fb.ready && fb.db) {
          const deniedSnap = { exists: () => false, data: () => ({}), readFailed: true };
          const [metaSnap, memberSnap] = await Promise.all([
            fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'meta', 'config')).catch(() => deniedSnap),
            fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'members', cloudState.user.uid)).catch(() => deniedSnap)
          ]);
          // v314: no poder leer no es «no soy titular»: salir solo en
          // local, sin borrar el documento de miembro (podía ser el
          // del titular y quedar bloqueado para re-entrar).
          var leaveReadFailed = Boolean(metaSnap.readFailed || memberSnap.readFailed);
          iAmOwner = metaSnap.exists()
            ? metaSnap.data()?.ownerUid === cloudState.user.uid
            : (memberSnap.exists() && memberSnap.data()?.role === 'owner'
              && memberSnap.data()?.status === 'active');
          if (metaSnap.exists()) {
            cloudState.householdMetaExists = true;
            cloudState.householdOwnerUid = metaSnap.data()?.ownerUid || '';
          }
        }
        if (!iAmOwner && !(typeof leaveReadFailed !== 'undefined' && leaveReadFailed) && fb.ready && fb.db) {
          await fb.fns.deleteDoc(fb.fns.doc(fb.db, 'households', activeCode, 'members', cloudState.user.uid));
        }
        // Transición local inmediata + guardar settings con niveles
        // reales (leaveHouseholdToIndividual); si guardar falla, esta
        // sesión ya quedó en individual y sin listeners del hogar.
        leaveHouseholdToIndividual(cloudState.user.uid, activeCode, '');
        closeModal();
        showToast(iAmOwner
          ? 'Saliste del hogar en esta cuenta. El espacio sigue existiendo para las demás personas.'
          : 'Has salido del espacio compartido. Modo individual activo.');
      } catch (err) {
        leaveBtn.disabled = false;
        leaveBtn.textContent = 'Salir del espacio compartido';
        showModalErr(err?.message || 'No se pudo salir del espacio compartido.');
      }
    };
  }
}

async function saveConfigToCloud(configId, state, scopeOverride = null, targetRev = null, sharedOverride = null) {
  if (!cloudState.user) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  // v179: pendiente solo-ver con scopeOverride no escribe.
  const financeWriteBlock = householdWriteBlock('finance', activeHousehold, sharedOverride);
  if (financeWriteBlock === 'unknown') return false;
  if (financeWriteBlock === 'readonly' || financeWriteBlock === 'orphan') {
    clearReadOnlyFinancePending(userId, activeHousehold, sharedOverride);
    return false;
  }
  // v174: también la siembra inicial (scopeOverride = código del hogar)
  // debe respetar el solo-ver; si no, el intento denegado envenena el
  // pendiente y el snapshot compartido nunca se aplica.
  if (isFinanceReadOnlyScope(activeHousehold, sharedOverride)) {
    clearReadOnlyFinancePending(userId, activeHousehold, sharedOverride);
    return false;
  }
  const effectiveShared = sharedOverride !== null ? sharedOverride : cloudState.sharedSections;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'finance', effectiveShared);
  const pendingRev = readPendingFinanceSync(userId, activeHousehold, effectiveShared, configId)?.rev || 0;
  let effectiveTargetRev = typeof targetRev === 'number' ? targetRev : 0;
  if (!effectiveTargetRev) {
    if (configId === 'base') {
      latestBaseSaveRev = Math.max(latestBaseSaveRev, pendingRev) + 1;
      effectiveTargetRev = latestBaseSaveRev;
    } else {
      latestFinanceSaveRev = Math.max(latestFinanceSaveRev, pendingRev, 1);
      effectiveTargetRev = latestFinanceSaveRev;
    }
  }
  // Pendiente persistido antes de intentar: si falla o se cierra la app,
  // el snapshot viejo no pisa este estado.
  markPendingFinanceSync(userId, activeHousehold, effectiveTargetRev, effectiveShared, configId);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  let writeOp = 'init';
  // v283: fuera del try para que el catch pueda diagnosticar sin explotar
  // (writePayload is not defined enmascaraba el error real de Firestore).
  let writePayload = null;
  try {
    cloudState.status = 'syncing';
    cloudState.error = '';
    renderAuthAndSyncUI();
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 2500);
    const docRef = fns.doc(fb.db, ...scopeSegs, 'financeConfigs', configId);
    const docPath = [...scopeSegs, 'financeConfigs', configId].join('/');
    // v287: siempre leer el documento existente antes de guardar. Las
    // reglas validan el documento RESULTANTE del update: una clave
    // legacy de primer nivel (o un userId viejo distinto) que el
    // payload nuevo no trae quedaba para siempre y cada update era
    // permission-denied aunque el payload fuera válido. Con la
    // lectura se borran solo esas claves rechazadas y se repara el
    // userId/createdAt legacy; el resto del documento no se toca.
    const existingSnap = await runFirestoreWithTimeout('getDoc', docPath, () => fns.getDoc(docRef), 10000);
    const isCreate = !existingSnap.exists();
    writeOp = isCreate ? 'create' : 'update';
    writePayload = buildFirestoreFinanceDoc(userId, state, isCreate);
    if (!isCreate) {
      const existingData = existingSnap.data() || {};
      const allowedKeys = ['incomeMode', 'salary', 'baremoGeneral', 'earnings', 'deductions', 'partnerSalaries', 'months', 'monthNotes', 'monthSalaryProfileIds', 'categories', 'userId', 'createdAt', 'updatedAt'];
      if (typeof fns.deleteField === 'function') {
        Object.keys(existingData).forEach(key => {
          if (!allowedKeys.includes(key)) writePayload[key] = fns.deleteField();
        });
      }
      const existingUserIdValid = typeof existingData.userId === 'string'
        && existingData.userId.length >= 1 && existingData.userId.length <= 128;
      if (scopeSegs[0] === 'users' ? existingData.userId !== userId : !existingUserIdValid) {
        writePayload.userId = userId;
      }
      if ('createdAt' in existingData
          && !(existingData.createdAt && typeof existingData.createdAt.toMillis === 'function')) {
        writePayload.createdAt = fns.serverTimestamp();
      }
    }
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 2500);
    if (isCreate) {
      await runFirestoreWithTimeout('create', docPath, () => fns.setDoc(docRef, writePayload), 12000);
    } else {
      await runFirestoreWithTimeout('update', docPath, () => fns.updateDoc(docRef, writePayload), 12000);
    }

    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 1200);
    clearPendingFinanceSync(userId, activeHousehold, effectiveTargetRev, effectiveShared, configId);
    // v175: si cambió la vista mientras escribía, no tocar contadores ni
    // estado del alcance nuevo; el pendiente ya quedó limpio por alcance.
    const scopeStillCurrent = getFinanceScopeKey(userId, activeHousehold, 'finance', effectiveShared)
      === getFinanceScopeKey(userId, cloudState.householdCode, 'finance', cloudState.sharedSections);
    if (!scopeStillCurrent) return true;
    if (configId === 'current') {
      cloudState.currentExists = true;
      financeCloudErrorPermanent = false;
      lastFinanceCloudErrorAt = 0;
      syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, effectiveTargetRev);
    }
    if (configId === 'base') {
      syncedBaseSaveRev = Math.max(syncedBaseSaveRev, effectiveTargetRev);
      cloudState.baseExists = true;
    }
    if (configId === 'current') {
      if (!currentCloudWriteQueued && latestFinanceSaveRev <= syncedFinanceSaveRev) {
        cloudState.status = 'synced';
        cloudState.error = '';
      }
    } else if (cloudState.status !== 'error' && !currentCloudWriteQueued && latestFinanceSaveRev <= syncedFinanceSaveRev) {
      cloudState.status = 'synced';
      cloudState.error = '';
    }
    renderAuthAndSyncUI();
    return true;
  } catch (err) {
    const code = String(err?.code || '');
    const docPath = [...scopeSegs, 'financeConfigs', configId].join('/');
    console.error('[DIAGNÓSTICO SYNC FIRESTORE - ERROR]', { path: docPath, op: writeOp, keys: Object.keys(writePayload || {}), code, message: err?.message, err });
    console.error('Error guardando en Firestore:', configId, code, err);
    const errText = code
      ? `${configId} · ${code}: ${err?.message || 'Error al sincronizar en la nube'}`
      : (err?.message || 'Error al sincronizar en la nube');
    // v179: denegado en el hogar sin ser titular: descartar el
    // pendiente en vez de dejarlo envenenando el snapshot.
    const discardedReadonlyPending = code === 'permission-denied'
      && activeHousehold && cloudState.householdMetaExists
      && sectionUsesHouseholdScope('finance', effectiveShared, activeHousehold)
      && !isHouseholdOwnerScope(activeHousehold);
    if (discardedReadonlyPending) {
      clearPendingFinanceSync(userId, activeHousehold, effectiveTargetRev, effectiveShared, configId);
      financeCloudErrorPermanent = false;
      if (cloudState.status === 'error') cloudState.status = 'synced';
      renderAuthAndSyncUI();
      return false;
    }
    const scopeStillCurrentOnError = getFinanceScopeKey(userId, activeHousehold, 'finance', effectiveShared)
      === getFinanceScopeKey(userId, cloudState.householdCode, 'finance', cloudState.sharedSections);
    if (!scopeStillCurrentOnError) return false;
    if (configId === 'current') {
      lastFinanceCloudErrorAt = Date.now();
      financeCloudErrorPermanent = (code === 'permission-denied' || code === 'invalid-argument' || code === 'unauthenticated');
      cloudState.status = 'error';
      cloudState.error = errText;
    } else if (cloudState.status !== 'error') {
      cloudState.status = 'error';
      cloudState.error = errText;
    }
    renderAuthAndSyncUI();
    return false;
  }
}

let syncingWatchdogTimer = null;
let syncingSinceAt = 0;
function clearSyncingWatchdog() {
  if (syncingWatchdogTimer) {
    clearTimeout(syncingWatchdogTimer);
    syncingWatchdogTimer = null;
  }
}
function scheduleSyncingWatchdog() {
  if (syncingWatchdogTimer) return;
  syncingWatchdogTimer = setTimeout(() => {
    syncingWatchdogTimer = null;
    if (!cloudState.user || cloudState.status !== 'syncing') return;
    if (currentCloudWriteInFlight || cloudSyncTimer) {
      // v282: tope duro. Antes, si una escritura/temporizador quedaba
      // colgado, el watchdog se reprogramaba para siempre y el cartel
      // «Sincronizando» nunca salía. Pasados 20 s se corta el estado
      // trabado (el pendiente persistido no se pierde: queda «Pendiente»)
      // y se reintenta una vez.
      if (syncingSinceAt && Date.now() - syncingSinceAt > 20000) {
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer = null;
        currentCloudWriteInFlight = false;
        currentCloudWriteQueued = false;
        syncingSinceAt = 0;
        cloudState.status = 'synced';
        cloudState.error = '';
        renderAuthAndSyncUI();
        if (typeof flushAllPendingCloudOps === 'function') {
          setTimeout(() => flushAllPendingCloudOps().catch(() => {}), 800);
        }
        return;
      }
      scheduleSyncingWatchdog();
      return;
    }
    const uid = cloudState.user.uid;
    const hasPendingCurrent = hasPendingFinanceSyncForScope(uid, cloudState.householdCode, cloudState.sharedSections, 'current');
    if (!hasPendingCurrent) {
      syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, latestFinanceSaveRev);
      cloudState.status = 'synced';
      cloudState.error = '';
      renderAuthAndSyncUI();
      return;
    }
    if (navigator.onLine === false) {
      cloudState.status = 'synced';
      cloudState.error = '';
      renderAuthAndSyncUI();
      return;
    }
    if (!financeCloudErrorPermanent && Date.now() - lastFinanceCloudErrorAt > 15000) {
      flushCurrentFinanceToCloud().catch(() => {}).finally(() => {
        if (cloudState.status === 'syncing') scheduleSyncingWatchdog();
      });
    } else {
      cloudState.status = financeCloudErrorPermanent ? 'error' : 'synced';
      renderAuthAndSyncUI();
    }
  }, 12000);
}

async function flushCurrentFinanceToCloud() {
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  const clearStuckSyncingStatus = (alignRev = false, forceStatus = false) => {
    if (alignRev && !currentCloudWriteQueued) {
      syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, latestFinanceSaveRev);
    }
    if (cloudState.status === 'syncing' && !currentCloudWriteQueued && (alignRev || forceStatus || latestFinanceSaveRev <= syncedFinanceSaveRev)) {
      cloudState.status = 'synced';
      cloudState.error = '';
      renderAuthAndSyncUI();
    }
  };
  // Lote B: nunca flush finance vacío por cache miss; espera snapshot.
  if (financeCacheMissScope && cloudState.user
      && financeCacheMissScope === getFinanceScopeKey(cloudState.user.uid,
        cloudState.householdCode, 'finance', cloudState.sharedSections)) {
    clearStuckSyncingStatus(false, true);
    return false;
  }
  if (cloudState.user && isFinanceReadOnlyScope()) {
    clearReadOnlyFinancePending(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
    clearStuckSyncingStatus(true);
    return true;
  }
  if (!fb.ready || !cloudState.user || !fb.db) {
    clearStuckSyncingStatus(false, true);
    return false;
  }
  if (currentCloudWriteInFlight) {
    currentCloudWriteQueued = true;
    return false;
  }
  currentCloudWriteInFlight = true;
  let ok = true;
  const flushHousehold = cloudState.householdCode;
  const flushShared = cloudState.sharedSections;
  try {
    do {
      currentCloudWriteQueued = false;
      const userId = cloudState.user?.uid;
      if (!userId || !fb.ready || !fb.db) break;
      if (cloudState.householdCode !== flushHousehold) break; // v175: cambió la vista
      const revAtStart = latestFinanceSaveRev;
      const pending = readPendingFinanceSync(userId, cloudState.householdCode, cloudState.sharedSections, 'current');
      // v179: sin pendiente de ESTE alcance no subir el estado local
      // (podía ser de otro alcance y sembrarse en el hogar).
      if (!pending) {
        clearStuckSyncingStatus(true);
        break;
      }
      const revToClear = Math.max(revAtStart, pending?.rev || 0, 1);
      latestFinanceSaveRev = Math.max(latestFinanceSaveRev, revToClear);
      const snapshot = clone(financeState);
      ok = await saveConfigToCloud('current', snapshot, flushHousehold, revToClear, flushShared);
      if (!ok) break;
      if (cloudState.householdCode !== flushHousehold) break;
    } while (currentCloudWriteQueued || latestFinanceSaveRev > syncedFinanceSaveRev);
  } finally {
    currentCloudWriteInFlight = false;
    if (cloudState.status === 'syncing' && !currentCloudWriteQueued && !cloudSyncTimer
        && cloudState.user && !hasPendingFinanceSyncForScope(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections, 'current')) {
      syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, latestFinanceSaveRev);
      cloudState.status = 'synced';
      cloudState.error = '';
      renderAuthAndSyncUI();
    }
  }
  return ok;
}

async function flushBaseFinanceToCloud() {
  if (financeCacheMissScope && cloudState.user
      && financeCacheMissScope === getFinanceScopeKey(cloudState.user.uid,
        cloudState.householdCode, 'finance', cloudState.sharedSections)) return false;
  if (cloudState.user && isFinanceReadOnlyScope()) {
    clearReadOnlyFinancePending(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
    return true;
  }
  if (!fb.ready || !cloudState.user || !fb.db) return false;
  const userId = cloudState.user.uid;
  const pending = readPendingFinanceSync(userId, cloudState.householdCode, cloudState.sharedSections, 'base');
  if (!pending) return true;
  let localBase = null;
  try {
    const raw = localStorage.getItem(KEYS.BASE) || localStorage.getItem(KEYS.LEGACY_BASE);
    if (raw) localBase = normalizeFinanceState(JSON.parse(raw));
  } catch (_) {}
  if (!localBase) return false;
  return saveConfigToCloud('base', localBase, cloudState.householdCode, pending.rev, cloudState.sharedSections);
}

function scheduleCloudFinanceSave(immediate = false) {
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  if (!cloudState.user) return;
  if (isFinanceReadOnlyScope()) {
    clearReadOnlyFinancePending(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
    return;
  }
  if (!fb.ready || !fb.db) {
    cloudState.status = 'local';
    renderAuthAndSyncUI();
    return;
  }
  cloudState.status = 'syncing';
  renderAuthAndSyncUI();
  if (immediate) {
    flushCurrentFinanceToCloud();
  } else {
    cloudSyncTimer = setTimeout(() => {
      flushCurrentFinanceToCloud();
    }, 500);
  }
}

function sanitizePayslipBreakdown(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v, max) => clamp(round2(Number(v) || 0), 0, max);
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, 40).map(it => ({
    name: String(it?.name || '').trim().slice(0, 60),
    kind: ['fixed', 'variable'].includes(it?.kind) ? it.kind : 'variable',
    amount: num(it?.amount, 1e6),
    quantity: num(it?.quantity, 10000),
    rate: clamp(round4(Number(it?.rate) || 0), 0, 1e6),
    baremo: clamp(round4(Number(it?.baremo) || 0), 0, 1e6)
  })).filter(it => it.name && it.amount > 0.005);
  const out = {
    salarioBase: num(raw.salarioBase, 1e6),
    complementos: num(raw.complementos, 1e6),
    diasNocturnidad: num(raw.diasNocturnidad, 365),
    valorNocturnidad: num(raw.valorNocturnidad, 1e5),
    totalNocturnidad: num(raw.totalNocturnidad, 1e6),
    diasFestivos: num(raw.diasFestivos, 365),
    valorFestivos: num(raw.valorFestivos, 1e5),
    totalFestivos: num(raw.totalFestivos, 1e6),
    incentivos: num(raw.incentivos, 1e6),
    baseCotizacion: num(raw.baseCotizacion, 1e6),
    baremoGeneral: clamp(round4(Number(raw.baremoGeneral) || 0), 0, 1e6),
    items
  };
  const hasData = items.length > 0 || Object.entries(out).some(([k, v]) => k !== 'items' && Number(v) > 0.005);
  return hasData ? out : null;
}

function buildPayslipMutablePayload(record) {
  return {
    fileName: (String(record?.fileName || 'nomina').trim().slice(0, 160)) || 'nomina',
    periodLabel: (String(record?.periodLabel || 'Nómina').trim().slice(0, 80)) || 'Nómina',
    grossSalary: clamp(round2(Number(record?.grossSalary) || 0), 0, 1e6),
    irpfRateApplied: clamp(round2(Number(record?.irpfRateApplied) || 0), 0, 100),
    irpfWithheldAmount: clamp(round2(Number(record?.irpfWithheldAmount) || 0), 0, 1e6),
    socialSecurityAmount: clamp(round2(Number(record?.socialSecurityAmount) || 0), 0, 1e6),
    netSalary: clamp(round2(Number(record?.netSalary) || 0), 0, 1e6),
    payPeriodsPerYear: Math.round(clamp(Number(record?.payPeriodsPerYear) || 12, 1, 24)),
    notes: String(record?.notes || '').slice(0, 500),
    breakdownJson: (() => {
      const breakdown = sanitizePayslipBreakdown(payslipBreakdowns?.[record?.id]);
      return breakdown ? JSON.stringify(breakdown).slice(0, 20000) : '';
    })()
  };
}

async function savePayslipToCloud(record, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !record) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(record.id || uid('pay')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `pay_${Date.now()}`;
  const writeBlock = householdWriteBlock('payslips', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'payslips', sharedOverride);
  const mutable = buildPayslipMutablePayload(record);
  try {
    const docRef = fns.doc(fb.db, ...scopeSegs, 'payslips', safeId);
    const known = scopeOverride === null ? payslipCloudMeta[safeId] : null;
    let exists = !!known?.exists;
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 1800);
    if (exists) {
      try {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
      } catch (updateErr) {
        const code = String(updateErr?.code || '');
        const msg = String(updateErr?.message || '').toLowerCase();
        if (code === 'not-found' || msg.includes('no document to update')) {
          await fns.setDoc(docRef, {
            userId,
            ...mutable,
            createdAt: fns.serverTimestamp(),
            updatedAt: fns.serverTimestamp()
          });
        } else {
          throw updateErr;
        }
      }
    } else {
      const snap = await fns.getDoc(docRef);
      exists = snap.exists();
      if (exists) {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          payslipCloudMeta[safeId] = { exists: true, userId: snap.data()?.userId || userId };
        }
      } else {
        await fns.setDoc(docRef, {
          userId,
          ...mutable,
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          payslipCloudMeta[safeId] = { exists: true, userId };
        }
      }
    }
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 900);
    clearCollectionOp('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error subiendo nómina a Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

async function deletePayslipFromCloud(payslipId, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !payslipId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) return false;
  clearTimeout(payslipCloudTimers[payslipId]);
  delete payslipCloudTimers[payslipId];
  delete payslipCloudMeta[payslipId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = safeCollectionDocId(payslipId);
  if (!safeId) return false;
  const writeBlock = householdWriteBlock('payslips', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'payslips', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'payslips', safeId));
    clearCollectionOp('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error borrando nómina en Firestore:', err);
    return false;
  }
}

function buildDebtMutablePayload(debt) {
  const d = normalizeDebt(debt);
  const safeSubs = Array.isArray(d.subDebts) ? d.subDebts.slice(0, 40).map(s => {
    const ns = normalizeSubDebt(s);
    return {
      id: ns.id.slice(0, 80),
      name: (ns.name.trim().slice(0, 80)) || 'Concepto',
      remainingAmount: clamp(round2(ns.remainingAmount), 0, 1e7),
      originalAmount: clamp(round2(ns.originalAmount), 0, 1e7),
      reductionAmount: clamp(round2(ns.reductionAmount), 0, 1e7),
      frequency: ns.frequency === 'monthly' ? 'monthly' : 'manual',
      payDay: Math.round(clamp(Number(ns.payDay) || 1, 1, 28)),
      lastAppliedMonth: /^\d{4}-\d{2}$/.test(ns.lastAppliedMonth || '') ? ns.lastAppliedMonth : '',
      notes: String(ns.notes || '').slice(0, 300)
    };
  }) : [];
  return {
    name: (d.name.trim().slice(0, 80)) || 'Deuda',
    remainingAmount: clamp(round2(d.remainingAmount), 0, 1e7),
    originalAmount: clamp(round2(d.originalAmount), 0, 1e7),
    reductionAmount: clamp(round2(d.reductionAmount), 0, 1e7),
    frequency: d.frequency === 'monthly' ? 'monthly' : 'manual',
    payDay: Math.round(clamp(Number(d.payDay) || 1, 1, 28)),
    lastAppliedMonth: /^\d{4}-\d{2}$/.test(d.lastAppliedMonth || '') ? d.lastAppliedMonth : '',
    notes: String(d.notes || '').slice(0, 500),
    interestRate: clamp(round2(Number(d.interestRate) || 0), 0, 100),
    subDebts: safeSubs
  };
}

async function saveDebtToCloud(debt, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !debt) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('debts')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(debt.id || uid('debt')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `debt_${Date.now()}`;
  const writeBlock = householdWriteBlock('debts', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'debts', sharedOverride);
  const mutable = buildDebtMutablePayload(debt);
  try {
    const docRef = fns.doc(fb.db, ...scopeSegs, 'debts', safeId);
    const known = scopeOverride === null ? debtCloudMeta[safeId] : null;
    let exists = !!known?.exists;
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 1800);
    if (exists) {
      try {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
      } catch (updateErr) {
        const code = String(updateErr?.code || '');
        const msg = String(updateErr?.message || '').toLowerCase();
        if (code === 'not-found' || msg.includes('no document to update')) {
          await fns.setDoc(docRef, {
            userId,
            ...mutable,
            createdAt: fns.serverTimestamp(),
            updatedAt: fns.serverTimestamp()
          });
        } else {
          throw updateErr;
        }
      }
    } else {
      const snap = await fns.getDoc(docRef);
      exists = snap.exists();
      if (exists) {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          debtCloudMeta[safeId] = { exists: true, userId: snap.data()?.userId || userId };
        }
      } else {
        await fns.setDoc(docRef, {
          userId,
          ...mutable,
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          debtCloudMeta[safeId] = { exists: true, userId };
        }
      }
    }
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 900);
    clearCollectionOp('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error guardando deuda en Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

function scheduleDebtCloudSave(debt, immediate = false) {
  if (!debt || !debt.id) return;
  clearTimeout(debtCloudTimers[debt.id]);
  delete debtCloudTimers[debt.id];
  if (!cloudState.user) return;
  queueCollectionOp('debts', debt.id, 'upsert', cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
  if (!fb.ready || !fb.db) return;
  if (immediate) {
    const latest = debts.find(item => item.id === debt.id) || debt;
    saveDebtToCloud(latest);
  } else {
    debtCloudTimers[debt.id] = setTimeout(() => {
      delete debtCloudTimers[debt.id];
      const latest = debts.find(item => item.id === debt.id);
      if (latest) saveDebtToCloud(latest);
    }, 500);
  }
}

async function deleteDebtFromCloud(debtId, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !debtId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('debts')) return false;
  clearTimeout(debtCloudTimers[debtId]);
  delete debtCloudTimers[debtId];
  delete debtCloudMeta[debtId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = safeCollectionDocId(debtId);
  if (!safeId) return false;
  const writeBlock = householdWriteBlock('debts', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('debts', safeId, 'delete', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('debts', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'debts', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'debts', safeId));
    clearCollectionOp('debts', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('debts', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error borrando deuda en Firestore:', err);
    return false;
  }
}

const VALID_SAVINGS_CATEGORIES = ['emergencia', 'hogar', 'viajes', 'tecnologia', 'inversion', 'otro'];
const VALID_SAVINGS_PRIORITIES = ['high', 'medium', 'low'];
const SAVINGS_CATEGORY_META = {
  emergencia: { label: 'Emergencia', icon: '🛡️' },
  hogar: { label: 'Hogar', icon: '🏠' },
  viajes: { label: 'Viajes', icon: '✈️' },
  tecnologia: { label: 'Tecnología', icon: '💻' },
  inversion: { label: 'Inversión', icon: '📈' },
  otro: { label: 'Objetivo', icon: '🎯' }
};

function normalizeSavingsGoal(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const category = VALID_SAVINGS_CATEGORIES.includes(src.category) ? src.category : 'otro';
  const defaultIcon = (SAVINGS_CATEGORY_META[category] || SAVINGS_CATEGORY_META.otro).icon;
  const icon = String(src.icon ?? defaultIcon).trim().slice(0, 12) || defaultIcon;
  const priority = VALID_SAVINGS_PRIORITIES.includes(src.priority) ? src.priority : 'medium';
  const rawDate = String(src.targetDate || '').trim();
  const targetDate = /^\d{4}-\d{2}$/.test(rawDate) ? rawDate : '';
  return {
    id: String(src.id || uid('sav')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `sav_${Date.now()}`,
    name: String(src.name ?? 'Meta de ahorro').trim().slice(0, 80) || 'Meta de ahorro',
    category,
    icon,
    currentAmount: clamp(round2(Number(src.currentAmount ?? 0)), 0, 1e7),
    targetAmount: clamp(round2(Number(src.targetAmount ?? 0)), 0, 1e7),
    monthlyContribution: clamp(round2(Number(src.monthlyContribution ?? 0)), 0, 1e6),
    priority,
    targetDate,
    notes: String(src.notes ?? '').slice(0, 400),
    coverImage: (typeof src.coverImage === 'string' && /^data:image\/(png|jpeg|webp);base64,/i.test(src.coverImage) && src.coverImage.length <= 700000) ? src.coverImage : '',
    createdAtMillis: Number.isFinite(Number(src.createdAtMillis)) ? Number(src.createdAtMillis) : Date.now(),
    updatedAtMillis: Number.isFinite(Number(src.updatedAtMillis)) ? Number(src.updatedAtMillis) : Date.now(),
    movementHistory: (Array.isArray(src.movementHistory) ? src.movementHistory : []).slice(-120).map(entry => ({
      month: /^\d{4}-\d{2}$/.test(String(entry?.month || '')) ? String(entry.month) : '',
      delta: clamp(round2(Number(entry?.delta) || 0), -1e7, 1e7),
      atMillis: Number.isFinite(Number(entry?.atMillis)) ? Number(entry.atMillis) : Date.now()
    })).filter(entry => entry.month && Math.abs(entry.delta) > 0.005)
  };
}

function buildSavingsGoalMutablePayload(goal) {
  const g = normalizeSavingsGoal(goal);
  return {
    name: clipUtf8(g.name || 'Meta de ahorro', 80) || 'Meta de ahorro',
    category: g.category,
    icon: clipUtf8(g.icon || '🎯', 12),
    currentAmount: g.currentAmount,
    targetAmount: g.targetAmount,
    monthlyContribution: g.monthlyContribution,
    priority: g.priority,
    targetDate: g.targetDate,
    notes: clipUtf8(g.notes || '', 400),
    coverImage: g.coverImage || '',
    movementHistory: g.movementHistory
  };
}

async function saveSavingsGoalToCloud(goal, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !goal) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('savings')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(goal.id || uid('sav')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `sav_${Date.now()}`;
  const writeBlock = householdWriteBlock('savings', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'savings', sharedOverride);
  const mutable = buildSavingsGoalMutablePayload(goal);
  try {
    const docRef = fns.doc(fb.db, ...scopeSegs, 'savingsGoals', safeId);
    const known = scopeOverride === null ? savingsCloudMeta[safeId] : null;
    let exists = !!known?.exists;
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 1800);
    if (exists) {
      try {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
      } catch (updateErr) {
        const code = String(updateErr?.code || '');
        const msg = String(updateErr?.message || '').toLowerCase();
        if (code === 'not-found' || msg.includes('no document to update')) {
          await fns.setDoc(docRef, {
            userId,
            ...mutable,
            createdAt: fns.serverTimestamp(),
            updatedAt: fns.serverTimestamp()
          });
        } else {
          throw updateErr;
        }
      }
    } else {
      const snap = await fns.getDoc(docRef);
      exists = snap.exists();
      if (exists) {
        await fns.updateDoc(docRef, {
          ...mutable,
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          savingsCloudMeta[safeId] = { exists: true, userId: snap.data()?.userId || userId };
        }
      } else {
        await fns.setDoc(docRef, {
          userId,
          ...mutable,
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          savingsCloudMeta[safeId] = { exists: true, userId };
        }
      }
    }
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 900);
    clearCollectionOp('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error guardando meta de ahorro en Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

function scheduleSavingsCloudSave(goal, immediate = false) {
  if (!goal || !goal.id) return;
  clearTimeout(savingsCloudTimers[goal.id]);
  delete savingsCloudTimers[goal.id];
  if (!cloudState.user) return;
  queueCollectionOp('savings', goal.id, 'upsert', cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
  if (!fb.ready || !fb.db) return;
  if (immediate) {
    const latest = savingsGoals.find(item => item.id === goal.id) || goal;
    saveSavingsGoalToCloud(latest);
  } else {
    savingsCloudTimers[goal.id] = setTimeout(() => {
      delete savingsCloudTimers[goal.id];
      const latest = savingsGoals.find(item => item.id === goal.id);
      if (latest) saveSavingsGoalToCloud(latest);
    }, 500);
  }
}

async function deleteSavingsGoalFromCloud(goalId, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !goalId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('savings')) return false;
  clearTimeout(savingsCloudTimers[goalId]);
  delete savingsCloudTimers[goalId];
  delete savingsCloudMeta[goalId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = safeCollectionDocId(goalId);
  if (!safeId) return false;
  const writeBlock = householdWriteBlock('savings', activeHousehold, sharedOverride);
  if (writeBlock) {
    if (writeBlock === 'readonly' || writeBlock === 'orphan') clearCollectionOp('savings', safeId, 'delete', userId, activeHousehold, sharedOverride, pendingRev);
    return false;
  }
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('savings', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'savings', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'savingsGoals', safeId));
    clearCollectionOp('savings', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    discardPendingOnPermissionDenied('savings', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev, err);
    console.error('Error borrando meta de ahorro en Firestore:', err);
    return false;
  }
}

async function flushPendingCollectionOps(col, scopeOverride = null, sharedOverride = null, sourceList = null) {
  if (!fb.ready || !cloudState.user || !fb.db) return;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const effectiveShared = sharedOverride !== null ? sharedOverride : cloudState.sharedSections;
  // Lote B: flush valida membresía/rol/nivel del destino.
  const colWriteBlock = householdWriteBlock(col, activeHousehold, effectiveShared);
  if (colWriteBlock === 'unknown') return;
  if (colWriteBlock === 'readonly' || colWriteBlock === 'orphan') {
    purgePendingScope(userId,
      getFinanceScopeKey(userId, activeHousehold, col, effectiveShared), [col]);
    return;
  }
  const isActiveScope = getFinanceScopeKey(userId, activeHousehold, col, effectiveShared)
    === getFinanceScopeKey(userId, cloudState.householdCode, col, cloudState.sharedSections);
  const attempted = new Set();
  // Bucle dinámico: procesa también revisiones encoladas durante el flush,
  // sin reintentar en el mismo flush una revisión que ya falló.
  for (let round = 0; round < 20; round++) {
    const bucket = getPendingCollectionBucket(col, userId, activeHousehold, effectiveShared);
    const deletes = bucket.deletes.filter(e => !attempted.has(`d:${e.id}:${e.rev}`));
    const upserts = bucket.upserts.filter(e => !attempted.has(`u:${e.id}:${e.rev}`));
    if (deletes.length === 0 && upserts.length === 0) return;
    for (const entry of deletes) {
      if (isActiveScope && getFinanceScopeKey(userId, cloudState.householdCode, col, cloudState.sharedSections)
          !== getFinanceScopeKey(userId, activeHousehold, col, effectiveShared)) return;
      attempted.add(`d:${entry.id}:${entry.rev}`);
      if (col === 'payslips') await deletePayslipFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'debts') await deleteDebtFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'savings') await deleteSavingsGoalFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
    }
    for (const entry of upserts) {
      if (isActiveScope && getFinanceScopeKey(userId, cloudState.householdCode, col, cloudState.sharedSections)
          !== getFinanceScopeKey(userId, activeHousehold, col, effectiveShared)) return;
      attempted.add(`u:${entry.id}:${entry.rev}`);
      const list = sourceList || (col === 'payslips' ? payslips : col === 'debts' ? debts : savingsGoals);
      const rec = (Array.isArray(list) ? list : []).find(item => safeCollectionDocId(item.id) === entry.id);
      if (!rec) {
        // Si el alcance no es el activo, la lista local es de otro alcance:
        // no limpiar; queda pendiente hasta que ese alcance vuelva.
        if (isActiveScope) clearCollectionOp(col, entry.id, 'upsert', userId, activeHousehold, effectiveShared, entry.rev);
        continue;
      }
      if (col === 'payslips') await savePayslipToCloud(rec, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'debts') await saveDebtToCloud(rec, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'savings') await saveSavingsGoalToCloud(rec, activeHousehold, effectiveShared, entry.rev);
    }
  }
}

/* Lote B: pendientes del alcance oculto (Propio viendo Compartido o
   al revés) se confirman desde la caché de ese alcance, sin cambiar
   de vista. Sin caché no se inventa el contenido: aviso una vez y
   reintento programado. */
let hiddenScopeFlushInFlight = false;
let hiddenScopeFlushRetryTimer = null;
const hiddenScopeFlushWarned = new Set();
function warnHiddenScopePending(scopeKey, rev) {
  const warnKey = `${scopeKey}:${rev}`;
  if (!hiddenScopeFlushWarned.has(warnKey)) {
    hiddenScopeFlushWarned.add(warnKey);
    showToast('Hay cambios pendientes de la otra vista que todavía no se pudieron confirmar. Se reintentará solo.');
  }
  clearTimeout(hiddenScopeFlushRetryTimer);
  hiddenScopeFlushRetryTimer = setTimeout(() => {
    hiddenScopeFlushRetryTimer = null;
    flushHiddenScopePendings().catch(() => {});
  }, 30000);
}
async function flushHiddenScopePendings() {
  if (!fb.ready || !cloudState.user || !fb.db || hiddenScopeFlushInFlight) return;
  hiddenScopeFlushInFlight = true;
  try {
    const userId = cloudState.user.uid;
    const membership = getMembershipHouseholdCode();
    purgeOrphanPendings(userId);
    const cacheListFor = (cache, col) => {
      if (!cache) return null;
      const list = col === 'payslips' ? cache.payslips
        : col === 'debts' ? cache.debts
        : cache.savingsGoals;
      return Array.isArray(list) ? list : null;
    };
    // Finance oculto.
    const activeFinanceScope = getFinanceScopeKey(userId, cloudState.householdCode,
      'finance', cloudState.sharedSections);
    for (const [scopeKey, configs] of Object.entries(readAllPendingFinanceSync(userId))) {
      if (scopeKey === activeFinanceScope) continue;
      const isOwnScope = scopeKey === `users:${userId}`;
      const isMembershipScope = membership && scopeKey === `households:${membership}`;
      if (!isOwnScope && !isMembershipScope) { purgePendingScope(userId, scopeKey); continue; }
      const cache = readScopeCache(isOwnScope ? 'own' : 'shared', membership);
      const rev = Math.max(Number(configs?.current?.rev) || 0, Number(configs?.base?.rev) || 0);
      if (!cache || !cache.financeState) { warnHiddenScopePending(scopeKey, rev); continue; }
      if (isMembershipScope) {
        const block = householdWriteBlock('finance', membership, getMembershipShareLevels());
        if (block === 'unknown') { warnHiddenScopePending(scopeKey, rev); continue; }
        if (block) { purgePendingScope(userId, scopeKey, ['finance']); continue; }
      }
      if (configs?.current?.rev) {
        await saveConfigToCloud('current', normalizeFinanceState(cache.financeState),
          isOwnScope ? '' : membership, configs.current.rev,
          isOwnScope ? noSharedSections() : getMembershipShareLevels());
      }
      if (configs?.base?.rev && cache.baseRaw) {
        try {
          await saveConfigToCloud('base', normalizeFinanceState(JSON.parse(cache.baseRaw)),
            isOwnScope ? '' : membership, configs.base.rev,
            isOwnScope ? noSharedSections() : getMembershipShareLevels());
        } catch (_) { warnHiddenScopePending(scopeKey, rev); }
      }
    }
    // Colecciones ocultas.
    const allCols = readAllPendingCollections(userId);
    for (const col of PENDING_COLLECTIONS) {
      const activeColScope = getFinanceScopeKey(userId, cloudState.householdCode,
        col, cloudState.sharedSections);
      for (const scopeKey of Object.keys(allCols[col] || {})) {
        if (scopeKey === activeColScope) continue;
        const isOwnScope = scopeKey === `users:${userId}`;
        const isMembershipScope = membership && scopeKey === `households:${membership}`;
        if (!isOwnScope && !isMembershipScope) { purgePendingScope(userId, scopeKey, [col]); continue; }
        const cache = readScopeCache(isOwnScope ? 'own' : 'shared', membership);
        const list = cacheListFor(cache, col);
        const bucket = allCols[col][scopeKey];
        const rev = Math.max(0, ...(bucket.upserts || []).map(e => e.rev || 0),
          ...(bucket.deletes || []).map(e => e.rev || 0));
        if (!list && (bucket.upserts || []).length) {
          warnHiddenScopePending(`${scopeKey}:${col}`, rev);
          continue;
        }
        await flushPendingCollectionOps(col,
          isOwnScope ? '' : membership,
          isOwnScope ? noSharedSections() : getMembershipShareLevels(),
          list || []);
      }
    }
    // Calendario: la cola trae su alcance; se valida al confirmar.
    if (readCalendarPendingQueue(userId).length && !calendarCloudInFlight) {
      await flushCalendarToCloud();
    }
  } finally {
    hiddenScopeFlushInFlight = false;
  }
}

async function flushAllPendingCloudOps(forceRetry = false) {
  if (!fb.ready || !cloudState.user || !fb.db) return;
  const userId = cloudState.user.uid;
  const activeHousehold = cloudState.householdCode;
  /* v263: pagehide/ocultar vacía también los debounce que antes
     quedaban fuera (accountData, sueldos del hogar, supermercados y
     resumen del hogar). Se arrancan en paralelo al principio: en
     pagehide el navegador puede matar la página en cualquier
     momento y esperar a finance/colecciones dejaba el último toque
     sin enviar. Un reintento largo (cuota/error) no se fuerza salvo
     forceRetry, para no martillar Firestore al cerrar. */
  const parallelFlushes = [];
  const debounceDue = dueAt => forceRetry || !dueAt || dueAt <= Date.now() + 3000;
  const hasPersistedAccountPending = Boolean(
    userId && Object.values(readAccountDataMeta(userId)).some(rec =>
      rec && (rec.pending || (rec.hash && rec.syncedHash && rec.hash !== rec.syncedHash)))
  );
  const hasPendingAccountData = Boolean(
    accountDataTimer || accountDataDirty.size > 0 || hasPersistedAccountPending
  );
  if (hasPendingAccountData && !accountDataInFlight && (forceRetry || !accountDataTimer || debounceDue(accountDataTimerDueAt))) {
    clearTimeout(accountDataTimer);
    accountDataTimer = null;
    accountDataTimerDueAt = 0;
    parallelFlushes.push(Promise.resolve(flushAccountDataSync()).catch(() => {}));
  }
  if ((householdSalaryTimer || householdSalaryPending) && !householdSalaryInFlight && (forceRetry || debounceDue(householdSalaryTimerDueAt))) {
    clearTimeout(householdSalaryTimer);
    householdSalaryTimer = null;
    householdSalaryTimerDueAt = 0;
    parallelFlushes.push(Promise.resolve(flushHouseholdSalarySync()).catch(() => {}));
  }
  if ((supermarketsCloudTimer || hasPendingSupermarketsSync(userId))
      && !supermarketsCloudInFlight
      && (forceRetry || !supermarketsRetryTimer || Date.now() - supermarketsCloudErrorAt > 15000)) {
    clearTimeout(supermarketsCloudTimer);
    supermarketsCloudTimer = null;
    parallelFlushes.push(Promise.resolve(flushSupermarketsToCloud()).catch(() => {}));
  }
  if ((householdSummaryPublishTimer || householdSummaryPublishPending) && !householdSummaryPublishInFlight) {
    clearTimeout(householdSummaryPublishTimer);
    householdSummaryPublishTimer = null;
    parallelFlushes.push(Promise.resolve(publishHouseholdSummaryAndViews()).catch(() => {}));
  }
  if (forceRetry) {
    financeCloudErrorPermanent = false;
    lastFinanceCloudErrorAt = 0;
    lastCollectionCloudErrorAt = 0;
    appearanceCloudErrorAt = 0;
    calendarCloudErrorAt = 0;
  }
  const canRetryFinance = !financeCloudErrorPermanent && (forceRetry || Date.now() - lastFinanceCloudErrorAt > 15000);
  const hasPendingFinance = hasPendingFinanceSyncForScope(userId, activeHousehold, cloudState.sharedSections, 'current');
  if (canRetryFinance && (hasPendingFinance || (forceRetry && (cloudState.status === 'error' || cloudState.status === 'syncing')))) {
    parallelFlushes.push(Promise.resolve(flushCurrentFinanceToCloud()).catch(() => {}));
  }
  if (hasPendingFinanceSyncForScope(userId, activeHousehold, cloudState.sharedSections, 'base')) {
    parallelFlushes.push(Promise.resolve(flushBaseFinanceToCloud()).catch(() => {}));
  }
  if ((appearanceCloudTimer || hasPendingAppearanceSync(userId)) && !appearanceCloudInFlight && (forceRetry || !appearanceRetryTimer)) {
    clearTimeout(appearanceCloudTimer);
    appearanceCloudTimer = null;
    parallelFlushes.push(Promise.resolve(flushAppearanceToCloud()).catch(() => {}));
  }
  if ((calendarCloudTimer || hasPendingCalendarSync(userId)) && !calendarCloudInFlight && (forceRetry || Date.now() - calendarCloudErrorAt > 15000)) {
    clearTimeout(calendarCloudTimer);
    calendarCloudTimer = null;
    parallelFlushes.push(Promise.resolve(flushCalendarToCloud()).catch(() => {}));
  }
  // Flush any debounced debt/savings/payslip saves right away
  Object.keys(debtCloudTimers).forEach(id => {
    clearTimeout(debtCloudTimers[id]);
    delete debtCloudTimers[id];
    queueCollectionOp('debts', id, 'upsert', userId, activeHousehold, cloudState.sharedSections);
  });
  Object.keys(savingsCloudTimers).forEach(id => {
    clearTimeout(savingsCloudTimers[id]);
    delete savingsCloudTimers[id];
    queueCollectionOp('savings', id, 'upsert', userId, activeHousehold, cloudState.sharedSections);
  });
  Object.keys(payslipCloudTimers).forEach(id => {
    clearTimeout(payslipCloudTimers[id]);
    delete payslipCloudTimers[id];
    queueCollectionOp('payslips', id, 'upsert', userId, activeHousehold, cloudState.sharedSections);
  });
  if (!collectionsFlushInFlight && (forceRetry || Date.now() - lastCollectionCloudErrorAt > 15000)) {
    collectionsFlushInFlight = true;
    parallelFlushes.push((async () => {
      try {
        await Promise.allSettled([
          flushPendingCollectionOps('payslips', activeHousehold, cloudState.sharedSections),
          flushPendingCollectionOps('debts', activeHousehold, cloudState.sharedSections),
          flushPendingCollectionOps('savings', activeHousehold, cloudState.sharedSections)
        ]);
      } finally {
        collectionsFlushInFlight = false;
      }
    })());
  }
  const settleParallelFlushes = () => Promise.allSettled(parallelFlushes);
  parallelFlushes.push(Promise.resolve(flushHiddenScopePendings()).catch(() => {}));
  await settleParallelFlushes();
}

function clearDataListeners() {
  scopeAttachGen++;
  cloudUnsubs.forEach(fn => { try { fn(); } catch (_) {} });
  cloudUnsubs = [];
  Object.keys(debtCloudTimers).forEach(k => clearTimeout(debtCloudTimers[k]));
  debtCloudTimers = {};
  debtCloudMeta = {};
  Object.keys(savingsCloudTimers).forEach(k => clearTimeout(savingsCloudTimers[k]));
  savingsCloudTimers = {};
  savingsCloudMeta = {};
  Object.keys(payslipCloudTimers).forEach(k => clearTimeout(payslipCloudTimers[k]));
  payslipCloudTimers = {};
  payslipCloudMeta = {};
}

function clearCloudListeners() {
  if (typeof accountDataUnsub !== 'undefined' && accountDataUnsub) {
    try { accountDataUnsub(); } catch (_) {}
    accountDataUnsub = null;
  }
  if (typeof householdSalaryUnsub !== 'undefined' && householdSalaryUnsub) {
    try { householdSalaryUnsub(); } catch (_) {}
    householdSalaryUnsub = null;
  }
  if (profileUnsub) {
    try { profileUnsub(); } catch (_) {}
    profileUnsub = null;
  }
  if (appearanceUnsub) {
    try { appearanceUnsub(); } catch (_) {}
    appearanceUnsub = null;
  }
  if (calendarUnsub) {
    try { calendarUnsub(); } catch (_) {}
    calendarUnsub = null;
  }
  if (supermarketsUnsub) {
    try { supermarketsUnsub(); } catch (_) {}
    supermarketsUnsub = null;
  }
  clearTimeout(appearanceCloudTimer);
  appearanceCloudTimer = null;
  appearanceCloudExists = false;
  clearTimeout(calendarCloudTimer);
  calendarCloudTimer = null;
  calendarCloudExists = false;
  clearTimeout(supermarketsCloudTimer);
  supermarketsCloudTimer = null;
  clearDataListeners();
}

async function attachDataListeners(user, householdCode, transitionMode = 'initial', sharedSectionsInput = null) {
  clearDataListeners();
  if (!fb.ready || !fb.db || !user) return;
  const gen = scopeAttachGen;
  const fns = fb.fns;
  const userId = user.uid;
  let activeShared = normalizeSharedSections(sharedSectionsInput !== null ? sharedSectionsInput : cloudState.sharedSections);
  // v175: householdCode/activeShared son el alcance efectivo; la
  // membresía se sigue escuchando aunque la vista sea Propio.
  const membershipCode = getMembershipHouseholdCode() || householdCode || '';
  // v174: resolver meta + membresía ANTES de escuchar los datos. Sin
  // esto, un miembro «solo ver» arrancaba como editor (rol por defecto
  // 'owner', meta sin cargar), intentaba sembrar finance en el hogar,
  // Firestore lo denegaba y el snapshot compartido quedaba bloqueado.
  // Para no-titulares, las secciones de la membresía mandan: son las
  // que evalúan las reglas de Firestore.
  if (membershipCode && isValidHouseholdCode(membershipCode)) {
    const wasOwnerKnown = typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown();
    let memberOwnerEvidence = false;
    try {
      // v179: meta solo la leen titular/miembro activo; a un revocado
      // le deniega y eso no debe impedir salir limpio.
      const deniedSnap = { exists: () => false, data: () => ({}) };
      const metaPath = `households/${membershipCode}/meta/config`;
      const memberPath = `households/${membershipCode}/members/${userId}`;
      // v312: lecturas independientes. Antes Promise.all: si fallaba
      // el documento de miembro, se caía toda la precarga y el
      // titular quedaba solo-ver aunque la meta lo confirmara (y la
      // prueba local de v311 nunca llegaba a crearse).
      let metaReadFailed = false, memberReadFailed = false;
      const [metaSnap, memberSnap] = await Promise.all([
        runFirestoreWithTimeout('getDoc', metaPath, () => fns.getDoc(fns.doc(fb.db, 'households', membershipCode, 'meta', 'config')), 10000)
          .catch(() => { metaReadFailed = true; return deniedSnap; }),
        runFirestoreWithTimeout('getDoc', memberPath, () => fns.getDoc(fns.doc(fb.db, 'households', membershipCode, 'members', userId)), 10000)
          .catch(() => { memberReadFailed = true; return deniedSnap; })
      ]);
      if (gen !== scopeAttachGen) return;
      if (metaSnap.exists()) {
        const md = metaSnap.data() || {};
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = md.ownerUid || '';
        cloudState.householdShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        if (md.ownerUid === userId) {
          cloudState.householdRole = 'owner';
          if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(userId, membershipCode);
          if (cloudState.dataView === 'own') {
            // v178: titular que quedó en Propio: sus datos son los del
            // hogar. Guardar la caché propia y volver a Compartido.
            cacheCurrentScopeState('own', membershipCode);
            cloudState.dataView = 'shared';
            rememberDataView(userId, 'shared', membershipCode);
            householdCode = membershipCode;
            restoreScopeState('shared', membershipCode);
          }
          // v179: alcance efectivo y activeScope alineados con la UI
          // (antes escribía en la cuenta propia viendo Compartido).
          applyEffectiveDataScope();
          householdCode = cloudState.householdCode;
          // Mantener la firma de settings en activeScope para evitar que
          // profileUnsub detecte un falso cambio de alcance en bucle.
          if (typeof cloudState.activeScope === 'string' && cloudState.activeScope.startsWith(`households:${membershipCode}|`) && cloudState.activeScope.endsWith('|own')) {
            cloudState.activeScope = cloudState.activeScope.slice(0, -4) + '|shared';
          }
          // El titular siempre ve su detalle; lo que comparte es otra cosa.
          cloudState.membershipShareLevels = detailShareLevels();
          cloudState.membershipSharedSections = shareLevelsToSections(cloudState.membershipShareLevels);
          if (!md.shareLevels && memberSnap.exists()) {
            const ownMember = memberSnap.data() || {};
            if (ownMember.shareLevels) {
              cloudState.householdShareLevels = normalizeShareLevels(ownMember.shareLevels, ownMember.sections);
            }
          }
          if (!isOwnDataView()) {
            activeShared = getMembershipSharedSections();
            cloudState.sharedSections = activeShared;
            cloudState.shareLevels = getMembershipShareLevels();
          }
        } else if (memberSnap.exists() && memberSnap.data()?.status === 'active') {
          const member = memberSnap.data() || {};
          if (typeof clearHouseholdOwnerProof === 'function') clearHouseholdOwnerProof(userId, membershipCode);
          // v179: role=owner sin ser titular de la meta no da escritura.
          cloudState.householdRole = member.role === 'editor' ? 'editor' : 'viewer';
          cloudState.membershipShareLevels = normalizeShareLevels(member.shareLevels, member.sections);
          cloudState.membershipSharedSections = shareLevelsToSections(cloudState.membershipShareLevels);
          if (!md.shareLevels) cloudState.householdShareLevels = getMembershipShareLevels();
          if (!isOwnDataView()) {
            activeShared = getMembershipSharedSections();
            cloudState.sharedSections = activeShared;
            cloudState.shareLevels = getMembershipShareLevels();
          }
        } else {
          // v178: revocado o sin membresía al precargar: salir limpio
          // a individual en vez de escuchar un hogar denegado.
          leaveHouseholdToIndividual(userId, membershipCode,
            'Tu acceso al espacio compartido fue quitado. Volviste al modo individual.');
          return;
        }
      } else if (memberSnap.exists() && memberSnap.data()?.role === 'owner'
          && memberSnap.data()?.status === 'active'
          && typeof ensureHouseholdMetaAndOwner === 'function') {
        // Hogar legado sin meta: crearla (las reglas ya no dan acceso
        // sin meta) y seguir como titular.
        memberOwnerEvidence = true;
        cloudState.householdShareLevels = normalizeShareLevels(
          memberSnap.data().shareLevels, memberSnap.data().sections);
        try {
          await ensureHouseholdMetaAndOwner(membershipCode);
        } catch (ensureErr) {
          // v311: si la meta dice otro titular, manda la meta. Si
          // falló la red/lectura, el documento role=owner (que las
          // reglas solo dejan crear al titular) alcanza para no
          // dejar al titular en solo-ver mientras se reintenta.
          if (/Solo la persona titular/.test(String(ensureErr?.message || ensureErr))) throw ensureErr;
          console.warn('Meta del hogar sin confirmar; titular por documento de miembro:', ensureErr?.code || ensureErr);
          cloudState.householdMetaExists = false;
          cloudState.householdOwnerUid = userId;
          cloudState.householdRole = 'owner';
          if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(userId, membershipCode);
          scheduleHouseholdListenerRetry(user, membershipCode);
        }
        if (gen !== scopeAttachGen) return;
        cloudState.membershipShareLevels = detailShareLevels();
        cloudState.membershipSharedSections = shareLevelsToSections(cloudState.membershipShareLevels);
        activeShared = getMembershipSharedSections();
        cloudState.sharedSections = activeShared;
        cloudState.shareLevels = getMembershipShareLevels();
      } else if (metaReadFailed || memberReadFailed) {
        // v312: no se pudo leer, no es lo mismo que no existir.
        // v314: con prueba local de titular ya confirmado, sigue
        // titular editable (la rama catch ya lo respetaba, esta no).
        const ownerProof314 = typeof hasHouseholdOwnerProof === 'function'
          && hasHouseholdOwnerProof(userId, membershipCode);
        cloudState.householdMetaExists = false;
        if (ownerProof314) {
          cloudState.householdOwnerUid = userId;
          cloudState.householdRole = 'owner';
          cloudState.membershipShareLevels = detailShareLevels();
          cloudState.membershipSharedSections = shareLevelsToSections(detailShareLevels());
          if (!isOwnDataView()) {
            activeShared = getMembershipSharedSections();
            cloudState.sharedSections = activeShared;
            cloudState.shareLevels = getMembershipShareLevels();
          }
        } else {
          cloudState.householdOwnerUid = '';
          cloudState.householdRole = 'viewer';
        }
        scheduleHouseholdListenerRetry(user, membershipCode);
      } else {
        leaveHouseholdToIndividual(userId, membershipCode, '');
        return;
      }
    } catch (err) {
      if (gen !== scopeAttachGen) return;
      console.warn('No se pudo precargar meta/membresía del hogar:', err);
      const metaSaysOtherOwner = Boolean(cloudState.householdOwnerUid
        && cloudState.householdOwnerUid !== userId);
      if (metaSaysOtherOwner && typeof clearHouseholdOwnerProof === 'function') {
        clearHouseholdOwnerProof(userId, membershipCode);
      }
      const ownerProof = !metaSaysOtherOwner && (memberOwnerEvidence
        || (typeof hasHouseholdOwnerProof === 'function'
          && hasHouseholdOwnerProof(userId, membershipCode)));
      if (ownerProof) {
        // v311: titular ya confirmado antes (o miembro owner): la
        // precarga fallida no lo baja a solo-ver.
        cloudState.householdMetaExists = false;
        cloudState.householdOwnerUid = userId;
        cloudState.householdRole = 'owner';
        cloudState.membershipShareLevels = detailShareLevels();
        cloudState.membershipSharedSections = shareLevelsToSections(detailShareLevels());
        if (!isOwnDataView()) {
          activeShared = getMembershipSharedSections();
          cloudState.sharedSections = activeShared;
          cloudState.shareLevels = getMembershipShareLevels();
        }
      } else {
        // v179 fail-closed hasta reintentar: solo ver, sin sembrar.
        cloudState.householdMetaExists = false;
        cloudState.householdOwnerUid = '';
        cloudState.householdRole = 'viewer';
      }
      scheduleHouseholdListenerRetry(user, membershipCode);
    }
    // v311: la pestaña pudo pintarse en solo-ver antes de precargar la
    // meta; al confirmarse el titular se repinta editable ya.
    if (!wasOwnerKnown && cloudState.householdOwnerUid === userId
        && typeof renderActiveTab === 'function') {
      renderAuthAndSyncUI();
      withScrollPreserved(() => renderActiveTab());
    }
  }
  attachHouseholdSalaryListener(user, membershipCode);
  const financeSegs = getSectionScopeSegments(userId, householdCode, 'finance', activeShared);
  const payslipsSegs = getSectionScopeSegments(userId, householdCode, 'payslips', activeShared);
  const debtsSegs = getSectionScopeSegments(userId, householdCode, 'debts', activeShared);
  const savingsSegs = getSectionScopeSegments(userId, householdCode, 'savings', activeShared);
  const isInHousehold = key => Boolean(householdCode && isValidHouseholdCode(householdCode) && activeShared[key]);
  const activeLevels = isOwnDataView() ? noShareLevels() : getMembershipShareLevels();
  const iAmOwner = Boolean(membershipCode && cloudState.householdOwnerUid === userId);
  // v179: primera carga de este alcance antes de publicar resumen.
  householdFirstLoadScope = membershipCode ? householdPublishScopeKey() : '';
  householdFirstLoadPending = new Set(membershipCode ? [
    'finance',
    ...(activeLevels.payslips !== 'summary' || iAmOwner ? ['payslips'] : []),
    ...(activeLevels.debts !== 'summary' || iAmOwner ? ['debts'] : []),
    ...(activeLevels.savings !== 'summary' || iAmOwner ? ['savings'] : []),
    ...(!calendarFirstLoadDone ? ['calendarOwn'] : []),
    ...((cloudState.dataView !== 'own' && (activeLevels.calendar === 'detail' || iAmOwner))
      ? ['hhCalendar'] : []),
    ...(!supermarketsFirstLoadDone ? ['supermarketsOwn'] : []),
    ...((cloudState.dataView !== 'own' && (activeLevels.supermarkets === 'detail' || iAmOwner))
      ? ['hhSupermarkets'] : [])
  ] : []);
  if (membershipCode && cloudState.dataView !== 'own') {
    pruneOldSharedScopeCaches(userId, membershipCode);
  }
  const financeInHousehold = isInHousehold('finance');
  const financeBothDetail = activeLevels.salary === 'detail' && activeLevels.budget === 'detail';
  // v177: sin detalle+detalle, el miembro lee la vista filtrada, nunca
  // financeConfigs/current (que contiene todos los ítems).
  const useFilteredFinance = Boolean(financeInHousehold && !iAmOwner && !financeBothDetail);
  const ownFinanceCache = (() => {
    try {
      const c = readScopeCache('own', membershipCode);
      return c && c.financeState ? normalizeFinanceState(c.financeState) : null;
    } catch (_) { return null; }
  })();
  let ownFinanceCloud = null;
  const mergeOwnFinanceParts = (filtered) => {
    const ownSource = ownFinanceCloud || ownFinanceCache;
    if (!ownSource) return filtered;
    const out = clone(filtered);
    if (activeLevels.salary === 'none') {
      out.incomeMode = ownSource.incomeMode;
      out.baremoGeneral = ownSource.baremoGeneral;
      out.earnings = clone(ownSource.earnings);
      out.deductions = clone(ownSource.deductions);
      out.partnerSalaries = clone(ownSource.partnerSalaries);
    }
    if (activeLevels.budget === 'none') {
      out.categories = clone(ownSource.categories);
      out.monthNotes = clone(ownSource.monthNotes);
    }
    return out;
  };

  // Watch household metadata & current user's membership doc for live role/revocation updates
  if (membershipCode && isValidHouseholdCode(membershipCode)) {
    const metaRef = fns.doc(fb.db, 'households', membershipCode, 'meta', 'config');
    cloudUnsubs.push(fns.onSnapshot(metaRef, metaSnap => {
      if (gen !== scopeAttachGen) return;
      householdListenerRetryCount = 0;
      const wasOwnerBeforeMeta = cloudState.householdOwnerUid === userId
        && cloudState.householdRole === 'owner';
      if (metaSnap.exists()) {
        const md = metaSnap.data() || {};
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = md.ownerUid || '';
        cloudState.householdShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        if (md.ownerUid === userId) {
          cloudState.householdRole = 'owner';
          if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(userId, membershipCode);
          if (!wasOwnerBeforeMeta && cloudState.dataView !== 'own') {
            // v311: el listener de miembro pudo bajarlo a viewer y
            // pisar niveles con lo compartido antes de llegar la
            // meta. Titular confirmado: detalle completo, listeners
            // re-alcanzados y pestaña repintada editable.
            cloudState.membershipShareLevels = detailShareLevels();
            cloudState.membershipSharedSections = shareLevelsToSections(detailShareLevels());
            applyEffectiveDataScope();
            cloudState.activeScope = `households:${membershipCode}|${getShareLevelsSignature(getMembershipShareLevels())}|${cloudState.dataView}`;
            attachDataListeners(user, cloudState.householdCode,
              'update_shared_sections', cloudState.sharedSections);
            renderAuthAndSyncUI();
            if (typeof renderActiveTab === 'function') {
              withScrollPreserved(() => renderActiveTab());
            }
            return;
          }
          if (cloudState.dataView === 'own') {
            // v179: volver a Compartido de verdad: alcance efectivo,
            // activeScope y listeners del hogar (antes la UI decía
            // Compartido pero se escribía en la cuenta propia).
            cacheCurrentScopeState('own', membershipCode);
            cloudState.dataView = 'shared';
            rememberDataView(userId, 'shared', membershipCode);
            restoreScopeState('shared', membershipCode);
            cloudState.membershipShareLevels = detailShareLevels();
            cloudState.membershipSharedSections = shareLevelsToSections(detailShareLevels());
            applyEffectiveDataScope();
            if (typeof cloudState.activeScope === 'string' && cloudState.activeScope.startsWith(`households:${membershipCode}|`) && cloudState.activeScope.endsWith('|own')) {
              cloudState.activeScope = cloudState.activeScope.slice(0, -4) + '|shared';
            }
            attachDataListeners(user, cloudState.householdCode,
              'update_shared_sections', cloudState.sharedSections);
            if (typeof renderActiveTab === 'function') {
              withScrollPreserved(() => renderActiveTab());
            }
            return;
          }
        } else if (typeof clearHouseholdOwnerProof === 'function') {
          clearHouseholdOwnerProof(userId, membershipCode);
        }
      } else {
        // v179: meta borrada en vivo. Receptor: salir (antes quedaba
        // editable). v311: el titular sigue editable mientras se
        // recrea, nunca solo-ver en su propio hogar.
        const wasOwner = cloudState.householdOwnerUid === userId
          || (typeof hasHouseholdOwnerProof === 'function'
            && hasHouseholdOwnerProof(userId, membershipCode));
        cloudState.householdMetaExists = false;
        if (!wasOwner) {
          cloudState.householdRole = 'viewer';
          leaveHouseholdToIndividual(userId, membershipCode,
            'El espacio compartido ya no existe. Volviste al modo individual.');
          return;
        }
        cloudState.householdOwnerUid = userId;
        cloudState.householdRole = 'owner';
        if (typeof ensureHouseholdMetaAndOwner === 'function') {
          ensureHouseholdMetaAndOwner(membershipCode)
            .then(() => {
              if (getMembershipHouseholdCode() === membershipCode) {
                attachDataListeners(user, cloudState.householdCode,
                  'update_shared_sections', cloudState.sharedSections);
              }
            })
            .catch(() => scheduleHouseholdListenerRetry(user, membershipCode));
        }
      }
      renderAuthAndSyncUI();
    }, err => {
      if (gen !== scopeAttachGen) return;
      console.warn('Listener meta del hogar error:', err?.code || err);
      scheduleHouseholdListenerRetry(user, membershipCode);
    }));

    const myMemberRef = fns.doc(fb.db, 'households', membershipCode, 'members', userId);
    cloudUnsubs.push(fns.onSnapshot(myMemberRef, memSnap => {
      if (gen !== scopeAttachGen) return;
      householdListenerRetryCount = 0;
      if (!memSnap.exists()) {
        // v178: documento de miembro borrado = acceso quitado (salvo titular).
        const ownerEvidence = cloudState.householdOwnerUid === userId
          || (typeof hasHouseholdOwnerProof === 'function'
            && hasHouseholdOwnerProof(userId, membershipCode)
            && !cloudState.householdOwnerUid);
        if (ownerEvidence) {
          cloudState.householdOwnerUid = userId;
          cloudState.householdRole = 'owner';
          renderAuthAndSyncUI();
          return;
        }
        if (cloudState.householdOwnerUid && cloudState.householdOwnerUid !== userId) {
          leaveHouseholdToIndividual(userId, membershipCode,
            'Tu acceso al espacio compartido fue quitado. Volviste al modo individual.');
        }
        return;
      }
      const md = memSnap.data() || {};
      if (md.status === 'revoked') {
        leaveHouseholdToIndividual(userId, membershipCode,
          'Tu acceso al espacio compartido fue quitado. Volviste al modo individual.');
        return;
      }
      const prevMemberRole = cloudState.householdRole;
      const prevLevels = { ...getMembershipShareLevels() };
      const prevLevelsSig = getShareLevelsSignature(prevLevels);
      // v311: documento de miembro role=owner activo = titular (las
      // reglas solo dejan crearlo al titular), salvo que la meta ya
      // haya dicho otro titular. Antes, si este listener llegaba
      // antes que la meta, bajaba al titular a viewer, le pisaba los
      // niveles con lo compartido y purgaba pendientes propios.
      const memberOwnerEvidence = md.status === 'active' && md.role === 'owner'
        && !cloudState.householdOwnerUid;
      const ownerProof = typeof hasHouseholdOwnerProof === 'function'
        && hasHouseholdOwnerProof(userId, membershipCode)
        && !cloudState.householdOwnerUid;
      const iAmOwnerNow = cloudState.householdOwnerUid === userId
        || memberOwnerEvidence || ownerProof;
      if (iAmOwnerNow) {
        cloudState.householdOwnerUid = userId;
        if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(userId, membershipCode);
        if (!cloudState.householdMetaExists && md.shareLevels) {
          cloudState.householdShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        }
        cloudState.membershipShareLevels = detailShareLevels();
        cloudState.membershipSharedSections = shareLevelsToSections(detailShareLevels());
      }
      // Guardar la vista compartida con la firma VIEJA antes de aplicar
      // niveles nuevos; si no, la caché nueva resucita el detalle bajado.
      if (cloudState.dataView !== 'own' && !iAmOwnerNow) {
        cacheCurrentScopeState('shared', membershipCode);
      }
      if (md.status === 'active' && !iAmOwnerNow) {
        cloudState.membershipShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        cloudState.membershipSharedSections = shareLevelsToSections(cloudState.membershipShareLevels);
      }
      cloudState.householdRole = iAmOwnerNow ? 'owner'
        : (md.role === 'editor' ? 'editor' : 'viewer');
      const levelsChanged = !iAmOwnerNow
        && prevLevelsSig !== getShareLevelsSignature(getMembershipShareLevels());
      const roleChanged = prevMemberRole !== cloudState.householdRole;
      // v177: editar en vivo. Si el titular cambia niveles o rol, esta
      // cuenta se re-alcanza sola: nuevos listeners, sin recargar y sin
      // volver a invitar. El detalle que deja de compartirse se limpia
      // de pantalla y de la caché de alcance (clave por niveles).
      if ((levelsChanged || roleChanged) && md.status === 'active') {
        purgeDowngradedPendings(userId, membershipCode,
          getMembershipShareLevels(), cloudState.householdRole);
        applyEffectiveDataScope();
        if (levelsChanged && cloudState.dataView !== 'own') {
          restoreScopeState('shared', membershipCode);
          resetDroppedSharedSections(prevLevels, getMembershipShareLevels(), membershipCode);
          pruneOldSharedScopeCaches(userId, membershipCode);
        }
        cloudState.activeScope = `households:${membershipCode}|${getShareLevelsSignature(getMembershipShareLevels())}|${cloudState.dataView}`;
        attachDataListeners(user, cloudState.householdCode, 'update_shared_sections', cloudState.sharedSections);
        // Mantener el puntero propio alineado para que el listener de
        // ajustes no re-alcance con niveles viejos.
        saveUserHouseholdCode(membershipCode, getMembershipSharedSections(), getMembershipShareLevels()).catch(() => {});
        if (levelsChanged) showToast('El titular cambió qué se comparte. Se actualizó en vivo.');
        if (typeof renderActiveTab === 'function') withScrollPreserved(() => renderActiveTab());
        renderAuthAndSyncUI();
        return;
      }
      if (isFinanceReadOnlyScope(householdCode, activeShared)) {
        clearReadOnlyFinancePending(userId, householdCode, activeShared);
      }
      renderAuthAndSyncUI();
      // Lote C: snapshot de membresía sin cambio de niveles ni rol no
      // repinta Inicio (cada eco del listener movía scroll/foco).
      if ((levelsChanged || roleChanged) && uiPrefs.activeTab === 'RESUMEN') {
        withScrollPreserved(() => renderResumenTab());
      }
    }, err => {
      if (gen !== scopeAttachGen) return;
      console.warn('Listener membresía del hogar error:', err?.code || err);
      scheduleHouseholdListenerRetry(user, membershipCode);
    }));
  } else {
    cloudState.householdMetaExists = false;
    cloudState.householdOwnerUid = '';
    cloudState.householdRole = 'viewer';
  }

  if (!iAmOwner && cloudState.dataView !== 'own') {
    if (activeLevels.payslips === 'summary') payslips = [];
    if (activeLevels.debts === 'summary') debts = [];
    if (activeLevels.savings === 'summary') savingsGoals = [];
  }
  // Lote B: al entrar/cambiar de hogar la restauración puede dejar las
  // listas vacías (cache miss); la siembra sale de la caché Propio,
  // no del vacío ni de los datos del hogar anterior.
  const seedOwnCache = membershipCode ? readScopeCache('own', membershipCode) : null;
  const seedList = (current, cached) => (current.length ? current
    : (Array.isArray(cached) ? cached : current));
  const seedPayslipsSnapshot = [...seedList(payslips, seedOwnCache?.payslips)];
  const seedDebtsSnapshot = seedList(debts, seedOwnCache?.debts).map(d => ({ ...d }));
  const seedSavingsSnapshot = seedList(savingsGoals, seedOwnCache?.savingsGoals).map(g => ({ ...g }));
  const seedFinanceState = (financeCacheMissScope === `households:${membershipCode}`
      && seedOwnCache && seedOwnCache.financeState)
    ? normalizeFinanceState(seedOwnCache.financeState) : financeState;
  let shouldSeedHousehold = false;

  if (transitionMode === 'switch_to_individual' || transitionMode === 'update_shared_sections') {
    shouldSeedHousehold = false;
  } else if (transitionMode === 'switch_to_household') {
    if (isInHousehold('finance')) {
      try {
        const probePath = [...financeSegs, 'financeConfigs', 'current'].join('/');
        const probeRef = fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'current');
        const probeSnap = await runFirestoreWithTimeout('getDoc', probePath, () => fns.getDoc(probeRef), 10000);
        if (gen !== scopeAttachGen) return;
        shouldSeedHousehold = !probeSnap.exists();
      } catch (_) {
        if (gen !== scopeAttachGen) return;
        shouldSeedHousehold = false;
      }
    } else {
      shouldSeedHousehold = false;
    }
  } else {
    shouldSeedHousehold = true;
  }

  const seedScopeKey = key => getFinanceScopeKey(userId, householdCode, key, activeShared);
  const shouldSeedSection = (key, markerSection = key) => {
    // Lote B: con marcador, ese alcance ya existió en la nube: vacío
    // hoy = borrado, no se resiembra.
    if (hasSeedMarker(userId, seedScopeKey(key), markerSection)) return false;
    // v179: el hogar solo lo siembra el titular. Un receptor editor
    // sembraba sus datos propios si el documento del hogar no existía.
    if (isInHousehold(key)) {
      if (!iAmOwner) return false;
      return transitionMode === 'initial'
        || (transitionMode === 'switch_to_household' && shouldSeedHousehold);
    }
    return transitionMode === 'initial';
  };

  let firstCurrent = true;
  let firstBase = true;
  let firstPayslips = true;
  let firstDebts = true;
  let firstSavings = true;

  const currentRef = useFilteredFinance
    ? fns.doc(fb.db, 'households', householdCode, 'financeViews', `${activeLevels.salary}_${activeLevels.budget}`)
    : fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'current');
  cloudUnsubs.push(fns.onSnapshot(currentRef, snap => {
    if (gen !== scopeAttachGen) return;
    householdListenerRetryCount = 0;
    const readOnlyFinance = isFinanceReadOnlyScope(householdCode, activeShared);
    if (readOnlyFinance) clearReadOnlyFinancePending(userId, householdCode, activeShared);
    // Lote B: cache miss + pendiente viejo sin contenido local: manda
    // la nube; el pendiente se descarta en vez de subir el vacío.
    const financeMissHere = financeCacheMissScope
      && financeCacheMissScope === seedScopeKey('finance');
    if (financeMissHere && snap.exists()) {
      clearPendingFinanceSync(userId, householdCode, Number.MAX_SAFE_INTEGER, activeShared, 'current');
      financeCacheMissScope = '';
    }
    // v179: pendiente solo de este alcance.
    const hasPendingLocal = !readOnlyFinance && !financeMissHere
      && hasPendingFinanceSyncForScope(userId, householdCode, activeShared, 'current');
    if (householdCode) noteHouseholdRemoteEdit(snap, userId, hasPendingLocal);
    if (snap.exists()) {
      cloudState.currentExists = true;
      if (hasPendingLocal) {
        firstCurrent = false;
        noteHouseholdFirstLoad('finance');
        const canAutoRetry = !currentCloudWriteInFlight && !financeCloudErrorPermanent && (Date.now() - lastFinanceCloudErrorAt > 15000);
        if (canAutoRetry) {
          flushCurrentFinanceToCloud();
        } else if (!currentCloudWriteInFlight && cloudState.status !== 'error') {
          if (financeCloudErrorPermanent || lastFinanceCloudErrorAt > 0) {
            cloudState.status = 'error';
            if (!cloudState.error) {
              cloudState.error = 'current · Error pendiente al sincronizar. Toca para reintentar.';
            }
          }
          renderAuthAndSyncUI();
        }
        return;
      }
      if (true) { // v314: un error global de otra sección no descarta el snapshot de finance
        const cloudData = snap.data();
        const cloudOnlyFinance = normalizeFinanceState(cloudData);
        let nextFinanceState = preserveLocalFinanceFields(cloudData, cloudOnlyFinance, financeState);
        if (useFilteredFinance) nextFinanceState = mergeOwnFinanceParts(nextFinanceState);
        // v294: vista filtrada, partes en detalle vacías no pisan lo local.
        if (useFilteredFinance && !financeMissHere
            && guardEmptyCloudFilteredFinance(cloudOnlyFinance, activeLevels, userId)) {
          markSeeded(userId, seedScopeKey('finance'), 'finance');
          firstCurrent = false;
          noteHouseholdFirstLoad('finance');
          renderAuthAndSyncUI();
          return;
        }
        // v293/v294: nube vacía/todo en cero no pisa importes locales;
        // en solo-ver se conserva la vista local sin republicar.
        if (!useFilteredFinance && !financeMissHere
            && guardEmptyCloudFinance(nextFinanceState, userId, householdCode, activeShared, !readOnlyFinance)) {
          markSeeded(userId, seedScopeKey('finance'), 'finance');
          firstCurrent = false;
          noteHouseholdFirstLoad('finance');
          renderAuthAndSyncUI();
          return;
        }
        // v176: snapshot idéntico (metadata/reconexión) no re-renderiza:
        // repintar Presupuesto le devolvía el scroll arriba a la solo-ver.
        const financeSnapshotUnchanged = !firstCurrent
          && stableCollectionJson(nextFinanceState) === stableCollectionJson(financeState);
        financeState = nextFinanceState;
        saveLocalFinanceState();
        if (readOnlyFinance) {
          // v174: Sueldo debe mostrar el sueldo compartido (principal),
          // no un borrador local de la cuenta que solo mira. Las
          // asociaciones mes→sueldo del titular apuntan a perfiles
          // locales suyos que acá no existen.
          ensureSalaryProfilesInitialized();
          const primaryProfile = salaryProfiles.find(p => p.isPrimary) || salaryProfiles[0];
          if (primaryProfile) activeSalaryProfileId = primaryProfile.id;
          if (cloudState.status === 'error') cloudState.error = '';
        }
        const activeTag = document.activeElement?.tagName;
        if (!financeSnapshotUnchanged && (firstCurrent || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
          withScrollPreserved(() => renderActiveTab());
        } else if (!financeSnapshotUnchanged) {
          if (uiPrefs.activeTab === 'SUELDO') refreshSalaryLiveTotals();
          else if (uiPrefs.activeTab === 'PRESUPUESTO') refreshBudgetLiveTotals();
        }
      }
    } else if (firstCurrent) {
      cloudState.currentExists = false;
      firstCurrent = false;
      noteHouseholdFirstLoad('finance');
      // v179 + lote B: solo el titular siembra finance del hogar y
      // solo sin marcador (probe: el snapshot ya dijo que no existe).
      if (!snap.metadata?.fromCache && !readOnlyFinance && !useFilteredFinance && shouldSeedSection('finance')) { // v314
        saveConfigToCloud('current', seedFinanceState, householdCode, null, activeShared);
      } else {
        if (financeMissHere) {
          // Sin documento y sin siembra válida: no subir el vacío.
          clearPendingFinanceSync(userId, householdCode, Number.MAX_SAFE_INTEGER, activeShared, 'current');
          financeCacheMissScope = '';
        }
        if (!currentCloudWriteInFlight && cloudState.status === 'syncing') {
          cloudState.status = 'synced';
          cloudState.error = '';
          renderAuthAndSyncUI();
        }
      }
      markSeeded(userId, seedScopeKey('finance'), 'finance');
      return;
    }
    if (snap.exists()) markSeeded(userId, seedScopeKey('finance'), 'finance');
    firstCurrent = false;
    noteHouseholdFirstLoad('finance');
    if (!hasPendingLocal && !currentCloudWriteInFlight) { // v314: error global no descarta
      cloudState.status = 'synced';
      cloudState.error = '';
    } else if (!hasPendingLocal && !currentCloudWriteInFlight && financeCloudErrorPermanent && cloudState.status === 'syncing') {
      cloudState.status = 'error';
      if (!cloudState.error) {
        cloudState.error = 'current · Error de permisos o validación al sincronizar. Toca para reintentar.';
      }
    }
    renderAuthAndSyncUI();
  }, err => {
    if (gen !== scopeAttachGen) return;
    const code = String(err?.code || '');
    console.error('Snapshot current error:', code, err);
    cloudState.status = 'error';
    cloudState.error = code ? `lectura · ${code}: ${err?.message || 'Error de lectura en Firestore'}` : (err?.message || 'Error de lectura en Firestore');
    noteHouseholdFirstLoadError('finance', user, membershipCode);
    renderAuthAndSyncUI();
  }));

  // v178: parte finance en «no compartir» sin caché propia: leer el
  // finance propio de la nube y fusionar esa mitad.
  if (useFilteredFinance && (activeLevels.salary === 'none' || activeLevels.budget === 'none')) {
    const ownRef = fns.doc(fb.db, 'users', userId, 'financeConfigs', 'current');
    cloudUnsubs.push(fns.onSnapshot(ownRef, snap => {
      if (gen !== scopeAttachGen || !snap.exists()) return;
      const nextOwn = normalizeFinanceState(snap.data());
      // v294: finance propio vacío no borra la parte propia local.
      if (!financeStateHasAmounts(nextOwn)
          && financeStateHasAmounts(ownFinanceCloud || ownFinanceCache)) {
        console.warn('Finance propio nube vacío ignorado');
        return;
      }
      if (stableCollectionJson(nextOwn) === stableCollectionJson(ownFinanceCloud)) return;
      ownFinanceCloud = nextOwn;
      financeState = mergeOwnFinanceParts(financeState);
      saveLocalFinanceState();
      const activeTag = document.activeElement?.tagName;
      if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
        withScrollPreserved(() => renderActiveTab());
      }
    }, () => {}));
  }
  const baseRef = fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'base');
  if (!useFilteredFinance) cloudUnsubs.push(fns.onSnapshot(baseRef, snap => {
    if (gen !== scopeAttachGen) return;
    const readOnlyFinanceBase = isFinanceReadOnlyScope(householdCode, activeShared);
    if (readOnlyFinanceBase) clearReadOnlyFinancePending(userId, householdCode, activeShared);
    const hasPendingBase = !readOnlyFinanceBase
      && hasPendingFinanceSyncForScope(userId, householdCode, activeShared, 'base');
    if (snap.exists()) {
      cloudState.baseExists = true;
      if (hasPendingBase) {
        if (!collectionsFlushInFlight) flushBaseFinanceToCloud();
      } else {
        let localBase = null;
        try {
          const rawLocal = localStorage.getItem(KEYS.BASE) || localStorage.getItem(KEYS.LEGACY_BASE);
          if (rawLocal) localBase = normalizeFinanceState(JSON.parse(rawLocal));
        } catch (_) {}
        const normBase = preserveLocalFinanceFields(snap.data(), normalizeFinanceState(snap.data()), localBase);
        // v294: base vacía no pisa la base local con importes.
        if (!guardEmptyCloudFinanceBase(normBase, localBase, userId, householdCode, activeShared, !readOnlyFinanceBase)) {
          try { localStorage.setItem(KEYS.BASE, JSON.stringify(normBase)); } catch (_) {}
        }
      }
    } else if (firstBase && !snap.metadata?.fromCache && !readOnlyFinanceBase && shouldSeedSection('finance', 'base')) { // v314
      cloudState.baseExists = false;
      const localBaseRaw = localStorage.getItem(KEYS.BASE) || localStorage.getItem(KEYS.LEGACY_BASE)
        || seedOwnCache?.baseRaw;
      if (localBaseRaw) {
        try {
          saveConfigToCloud('base', normalizeFinanceState(JSON.parse(localBaseRaw)), householdCode, null, activeShared);
        } catch (_) {}
      }
    }
    if (firstBase) markSeeded(userId, seedScopeKey('finance'), 'base');
    firstBase = false;
  }, err => {
    if (gen !== scopeAttachGen) return;
    console.warn('Snapshot base error:', err);
    scheduleHouseholdListenerRetry(user, membershipCode);
  }));

  const payslipsQuery = fns.query(
    fns.collection(fb.db, ...payslipsSegs, 'payslips'),
    fns.orderBy('createdAt', 'desc')
  );
  if (activeLevels.payslips !== 'summary' || iAmOwner) cloudUnsubs.push(fns.onSnapshot(payslipsQuery, snap => {
    if (gen !== scopeAttachGen) return;
    const nextMeta = {};
    const cloudList = snap.docs.map(d => {
      const data = d.data();
      nextMeta[d.id] = { exists: true, userId: data.userId || userId };
      return {
        id: d.id,
        fileName: data.fileName || 'nomina',
        periodLabel: data.periodLabel || 'Nómina',
        grossSalary: Number(data.grossSalary) || 0,
        irpfRateApplied: Number(data.irpfRateApplied) || 0,
        irpfWithheldAmount: Number(data.irpfWithheldAmount) || 0,
        socialSecurityAmount: Number(data.socialSecurityAmount) || 0,
        netSalary: Number(data.netSalary) || 0,
        payPeriodsPerYear: Number(data.payPeriodsPerYear) || 12,
        notes: data.notes || '',
        breakdownJson: typeof data.breakdownJson === 'string' ? data.breakdownJson : null,
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now()
      };
    });
    payslipCloudMeta = nextMeta;

    if (firstPayslips && cloudList.length === 0 && shouldSeedSection('payslips') && seedPayslipsSnapshot.length > 0) {
      seedPayslipsSnapshot.forEach(p => savePayslipToCloud(p, householdCode, activeShared));
    } else if (guardEmptyCloudCollection('payslips', cloudList, payslips, userId, householdCode, activeShared,
        p => savePayslipToCloud(p, householdCode, activeShared))) {
      // v294: nube vacía, se conserva y republica lo local.
    } else {
      const hasPendingPayslips = hasPendingCollectionOps('payslips', userId, householdCode, activeShared);
      const pendingPayslipIds = new Set(getPendingCollectionBucket('payslips', userId, householdCode, activeShared).upserts.map(e => e.id));
      payslips = applyPendingCollectionOverlay('payslips', cloudList, payslips, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      let breakdownsChanged = false;
      payslips.forEach(rec => {
        if (pendingPayslipIds.has(safeCollectionDocId(rec.id))) return;
        if (typeof rec.breakdownJson === 'string') {
          let parsedBreakdown = null;
          try { parsedBreakdown = rec.breakdownJson ? sanitizePayslipBreakdown(JSON.parse(rec.breakdownJson)) : null; } catch (_) {}
          if (parsedBreakdown) {
            if (stableCollectionJson(payslipBreakdowns[rec.id] || null) !== stableCollectionJson(parsedBreakdown)) {
              payslipBreakdowns[rec.id] = parsedBreakdown;
              breakdownsChanged = true;
            }
          } else if (rec.breakdownJson === '' && payslipBreakdowns[rec.id]) {
            delete payslipBreakdowns[rec.id];
            breakdownsChanged = true;
          }
        }
        delete rec.breakdownJson;
      });
      if (breakdownsChanged) savePayslipBreakdowns({ fromCloud: true });
      savePayslips({ fromCloud: true });
      if (uiPrefs.activeTab === 'NOMINAS') renderFromCloudSafely(() => renderPayslipsTab());
      if (hasPendingPayslips && !collectionsFlushInFlight) {
        flushPendingCollectionOps('payslips', householdCode, activeShared);
      }
    }
    if (firstPayslips) markSeeded(userId, seedScopeKey('payslips'), 'payslips');
    firstPayslips = false;
    noteHouseholdFirstLoad('payslips');
  }, err => {
    if (gen !== scopeAttachGen) return;
    console.warn('Snapshot payslips error:', err);
    noteHouseholdFirstLoadError('payslips', user, membershipCode);
  }));

  const debtsCol = fns.collection(fb.db, ...debtsSegs, 'debts');
  if (activeLevels.debts !== 'summary' || iAmOwner) cloudUnsubs.push(fns.onSnapshot(debtsCol, snap => {
    if (gen !== scopeAttachGen) return;
    const nextMeta = {};
    const cloudList = snap.docs.map(d => {
      const data = d.data();
      nextMeta[d.id] = { exists: true, userId: data.userId || userId };
      return normalizeDebt({
        id: d.id,
        name: data.name,
        remainingAmount: data.remainingAmount,
        originalAmount: data.originalAmount,
        reductionAmount: data.reductionAmount,
        frequency: data.frequency,
        payDay: data.payDay,
        lastAppliedMonth: data.lastAppliedMonth,
        notes: data.notes,
        interestRate: data.interestRate,
        subDebts: Array.isArray(data.subDebts) ? data.subDebts : [],
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAtMillis: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      });
    }).sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));

    debtCloudMeta = nextMeta;

    if (firstDebts && cloudList.length === 0 && shouldSeedSection('debts') && seedDebtsSnapshot.length > 0) {
      seedDebtsSnapshot.forEach(d => saveDebtToCloud(d, householdCode, activeShared));
    } else if (guardEmptyCloudCollection('debts', cloudList, debts, userId, householdCode, activeShared,
        d => saveDebtToCloud(d, householdCode, activeShared))) {
      // v294: nube vacía, se conserva y republica lo local.
    } else {
      const hasPendingDebts = hasPendingCollectionOps('debts', userId, householdCode, activeShared);
      const localDebtsById = new Map(debts.map(d => [safeCollectionDocId(d.id), d]));
      cloudList.forEach(rec => {
        const local = localDebtsById.get(safeCollectionDocId(rec.id));
        if (local && !(Number(rec.interestRate) > 0) && Number(local.interestRate) > 0) {
          rec.interestRate = local.interestRate;
        }
      });
      debts = applyPendingCollectionOverlay('debts', cloudList, debts, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      const purgedOnSync = purgeSettledDebts(true, false);
      if (!purgedOnSync.changed) saveDebts({ fromCloud: true });
      let appliedDebtReductions = 0;
      if (firstDebts) {
        appliedDebtReductions = applyDueMonthlyDebtReductions(true);
      }
      const activeTag = document.activeElement?.tagName;
      if (uiPrefs.activeTab === 'DEUDAS') {
        if (firstDebts || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA')) {
          withScrollPreserved(() => renderDebtsTab());
        } else {
          refreshDebtLiveTotals();
        }
      } else if (appliedDebtReductions > 0 && uiPrefs.activeTab === 'RESUMEN'
          && typeof renderResumenTab === 'function') {
        // v295: la cuota del día ya aplicada se refleja en Inicio.
        renderResumenTab();
      }
      if (hasPendingDebts && !collectionsFlushInFlight) {
        flushPendingCollectionOps('debts', householdCode, activeShared);
      }
    }
    if (firstDebts) markSeeded(userId, seedScopeKey('debts'), 'debts');
    firstDebts = false;
    noteHouseholdFirstLoad('debts');
  }, err => {
    if (gen !== scopeAttachGen) return;
    console.warn('Snapshot debts error:', err);
    noteHouseholdFirstLoadError('debts', user, membershipCode);
  }));

  const savingsCol = fns.collection(fb.db, ...savingsSegs, 'savingsGoals');
  if (activeLevels.savings !== 'summary' || iAmOwner) cloudUnsubs.push(fns.onSnapshot(savingsCol, snap => {
    if (gen !== scopeAttachGen) return;
    const nextMeta = {};
    const cloudList = snap.docs.map(d => {
      const data = d.data();
      nextMeta[d.id] = { exists: true, userId: data.userId || userId };
      return normalizeSavingsGoal({
        id: d.id,
        name: data.name,
        category: data.category,
        icon: data.icon,
        currentAmount: data.currentAmount,
        targetAmount: data.targetAmount,
        monthlyContribution: data.monthlyContribution,
        priority: data.priority,
        targetDate: data.targetDate,
        notes: data.notes,
        coverImage: data.coverImage,
        movementHistory: data.movementHistory,
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAtMillis: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      });
    }).sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));

    savingsCloudMeta = nextMeta;

    if (firstSavings && cloudList.length === 0 && shouldSeedSection('savings') && seedSavingsSnapshot.length > 0) {
      seedSavingsSnapshot.forEach(g => saveSavingsGoalToCloud(g, householdCode, activeShared));
    } else if (guardEmptyCloudCollection('savings', cloudList, savingsGoals, userId, householdCode, activeShared,
        g => saveSavingsGoalToCloud(g, householdCode, activeShared))) {
      // v294: nube vacía, se conserva y republica lo local.
    } else {
      const hasPendingSavings = hasPendingCollectionOps('savings', userId, householdCode, activeShared);
      const localSavingsById = new Map(savingsGoals.map(g => [safeCollectionDocId(g.id), g]));
      cloudList.forEach(rec => {
        const local = localSavingsById.get(safeCollectionDocId(rec.id));
        if (!local) return;
        if (!rec.coverImage && local.coverImage) rec.coverImage = local.coverImage;
        if ((!Array.isArray(rec.movementHistory) || rec.movementHistory.length === 0)
            && Array.isArray(local.movementHistory) && local.movementHistory.length > 0) {
          rec.movementHistory = local.movementHistory;
        }
      });
      savingsGoals = applyPendingCollectionOverlay('savings', cloudList, savingsGoals, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      saveSavingsGoals({ fromCloud: true });
      const activeTag = document.activeElement?.tagName;
      if (uiPrefs.activeTab === 'AHORROS' && (firstSavings || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
        withScrollPreserved(() => renderSavingsTab());
      }
      if (hasPendingSavings && !collectionsFlushInFlight) {
        flushPendingCollectionOps('savings', householdCode, activeShared);
      }
    }
    if (firstSavings) markSeeded(userId, seedScopeKey('savings'), 'savings');
    firstSavings = false;
    noteHouseholdFirstLoad('savings');
  }, err => {
    if (gen !== scopeAttachGen) return;
    console.warn('Snapshot savingsGoals error:', err);
    noteHouseholdFirstLoadError('savings', user, membershipCode);
  }));

  // v177: documento resumen (solo totales) + calendario del hogar.
  if (membershipCode && isValidHouseholdCode(membershipCode) && cloudState.dataView !== 'own') {
    householdSummary = {};
    SHAREABLE_TABS.filter(t => activeLevels[t.key] === 'summary').forEach(t => {
      const summaryRef = fns.doc(fb.db, 'households', membershipCode, 'summaries', t.key);
      cloudUnsubs.push(fns.onSnapshot(summaryRef, snap => {
        if (gen !== scopeAttachGen) return;
        const nextData = snap.exists() ? (snap.data()?.data || null) : null;
        // v294: resumen vacío no borra el resumen local ya cargado.
        if (!nextData && householdSummary?.[t.key]) return;
        const unchanged = stableCollectionJson(householdSummary?.[t.key] || null) === stableCollectionJson(nextData);
        householdSummary = { ...(householdSummary || {}), [t.key]: nextData };
        if (unchanged) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
        const relevant = uiPrefs.activeTab === 'RESUMEN'
          || (typeof summaryTabForUiTab === 'function' && summaryTabForUiTab(uiPrefs.activeTab));
        if (relevant && typeof renderActiveTab === 'function') {
          withScrollPreserved(() => renderActiveTab());
        }
      }, err => {
        if (gen !== scopeAttachGen) return;
        console.warn('Snapshot resumen hogar error:', err?.code || err);
        scheduleHouseholdListenerRetry(user, membershipCode);
      }));
    });
    // v179: el titular siempre escucha el calendario del hogar
    // (personalizado en detalle con global en none incluido); las
    // reglas limitan la lectura a detalle.
    if (activeLevels.calendar === 'detail' || iAmOwner) {
      const hhCalRef = fns.doc(fb.db, 'households', membershipCode, 'calendar', 'main');
      let firstHhCalendar = true;
      cloudUnsubs.push(fns.onSnapshot(hhCalRef, snap => {
        if (gen !== scopeAttachGen) return;
        noteHouseholdFirstLoad('hhCalendar');
        if (!snap.exists()) {
          // Lote B: sembrar calendario del hogar solo sin marcador;
          // si existió y se borró, no resucita desde lo local.
          if (firstHhCalendar && iAmOwner
              && !hasSeedMarker(userId, `households:${membershipCode}`, 'calendar')) {
            scheduleCalendarCloudSave(true);
          }
          if (firstHhCalendar) markSeeded(userId, `households:${membershipCode}`, 'calendar');
          firstHhCalendar = false;
          return;
        }
        if (firstHhCalendar) markSeeded(userId, `households:${membershipCode}`, 'calendar');
        firstHhCalendar = false;
        const data = snap.data() || {};
        const nextCal = normalizeCalendarState({ tags: data.tags, days: data.days, paydayRule: data.paydayRule, warranties: data.warranties });
        if (stableCollectionJson(nextCal) === stableCollectionJson(calendarState)) return;
        // v179: respetar pendientes también del titular.
        const hasPendingCal = latestCalendarSaveRev > syncedCalendarSaveRev
          || readCalendarPendingQueue(userId).length > 0;
        if (hasPendingCal) return;
        if (guardEmptyCloudCalendar(nextCal, userId)) return;
        calendarState = nextCal;
        if (iAmOwner) {
          // Un editor cambió el calendario: reflejarlo en el propio sin
          // republicar en bucle (la comparación JSON corta el ciclo).
          saveCalendarState(false, true);
          scheduleCalendarCloudSave(false);
        }
        if (uiPrefs.activeTab === 'CALENDARIO') {
          renderFromCloudSafely(() => renderCalendarTab());
        }
      }, err => {
        if (gen !== scopeAttachGen) return;
        console.warn('Snapshot calendario hogar error:', err?.code || err);
        noteHouseholdFirstLoadError('hhCalendar', user, membershipCode);
      }));
    }

    // v233: supermercados del hogar, solo detalle (titular siempre).
    if (activeLevels.supermarkets === 'detail' || iAmOwner) {
      const hhSuperRef = fns.doc(fb.db, 'households', membershipCode, 'supermarkets', 'main');
      let firstHhSupermarkets = true;
      cloudUnsubs.push(fns.onSnapshot(hhSuperRef, snap => {
        if (gen !== scopeAttachGen) return;
        noteHouseholdFirstLoad('hhSupermarkets');
        if (!snap.exists()) {
          if (firstHhSupermarkets && iAmOwner
              && !hasSeedMarker(userId, `households:${membershipCode}`, 'supermarkets')) {
            scheduleSupermarketsCloudSave(true);
          }
          if (firstHhSupermarkets) markSeeded(userId, `households:${membershipCode}`, 'supermarkets');
          firstHhSupermarkets = false;
          return;
        }
        if (firstHhSupermarkets) markSeeded(userId, `households:${membershipCode}`, 'supermarkets');
        firstHhSupermarkets = false;
        let nextState = null;
        try { nextState = normalizeSupermarketsState(JSON.parse(snap.data()?.dataJson || 'null')); }
        catch (_) { return; }
        // v298: fusionar por ticket aunque haya pendientes: lo
        // pendiente se reencola ya fusionado, así una nube vieja
        // del hogar no borra el ticket nuevo ni resucita el
        // borrado. Solo republica titular o editor, nunca solo-ver.
        applyMergedSupermarkets(nextState, userId,
          iAmOwner || cloudState.householdRole === 'editor');
        if (uiPrefs.activeTab === 'SUPERMERCADOS') {
          renderFromCloudSafely(() => renderSupermarketsTab());
        }
      }, err => {
        if (gen !== scopeAttachGen) return;
        console.warn('Snapshot supermercados hogar error:', err?.code || err);
        noteHouseholdFirstLoadError('hhSupermarkets', user, membershipCode);
      }));
    }
    // v179: el titular republica al completar la primera carga del
    // alcance (noteHouseholdFirstLoad), no desde estado sin cargar.
  }
}

function attachCloudListeners(user) {
  clearCloudListeners();
  if (!fb.ready || !fb.db || !user) return;
  attachAccountDataListener(user);
  const fns = fb.fns;
  const userId = user.uid;
  const settingsRef = fns.doc(fb.db, 'users', userId, 'profile', 'settings');

  profileUnsub = fns.onSnapshot(settingsRef, snap => {
    profileListenerRetryCount = 0;
    const data = snap.exists() ? (snap.data() || {}) : {};
    const rawCode = normalizeHouseholdCode(data.householdCode);
    const nextCode = isValidHouseholdCode(rawCode) ? rawCode : '';
    const nextLevels = normalizeShareLevels(data.shareLevels, data.sharedSections);
    const nextShared = shareLevelsToSections(nextLevels);
    const nextSig = getShareLevelsSignature(nextLevels);
    // v175: nextCode es la MEMBRESÍA; el alcance de datos depende además
    // de la vista Compartido/Propio guardada en este dispositivo.
    const nextView = nextCode ? readStoredDataView(userId, nextCode) : 'shared';
    const nextScope = nextCode ? `households:${nextCode}|${nextSig}|${nextView}` : `users:${userId}`;

    // v179: salida local cuyo guardado falló: settings todavía trae
    // el código, pero no se vuelve al hogar; se reintenta limpiar.
    if (nextCode && householdLeaveSavePendingCode === nextCode
        && !getMembershipHouseholdCode()) {
      if (!householdLeaveSaveInFlight) {
        householdLeaveSaveInFlight = true;
        saveUserHouseholdCode('', nextShared, nextLevels)
          .then(() => { householdLeaveSavePendingCode = ''; })
          .catch(() => {})
          .finally(() => { householdLeaveSaveInFlight = false; });
      }
      renderAuthAndSyncUI();
      return;
    }
    if (nextCode) sessionHadHouseholdCode = true;
    else householdLeaveSavePendingCode = '';
    if (!nextCode && getMembershipHouseholdCode()) {
      const pointer = readHouseholdPointer(userId);
      // v179: si en esta sesión ya hubo código, settings vacío es una
      // salida (este u otro dispositivo): no reparar/resucitar.
      if (!sessionHadHouseholdCode && pointer
          && pointer.code === getMembershipHouseholdCode()
          && !isHouseholdOptedOut(userId, pointer.code)) {
        saveUserHouseholdCode(pointer.code, getMembershipSharedSections(),
          getMembershipShareLevels()).catch(err =>
          console.warn('No se pudo reparar profile/settings del hogar:', err));
        renderAuthAndSyncUI();
        return;
      }
    }
    if (!cloudState.profileLoaded || cloudState.activeScope !== nextScope) {
      const prevMembership = getMembershipHouseholdCode();
      const firstProfileLoad = !cloudState.profileLoaded;
      const membershipChanged = prevMembership !== nextCode;
      const transitionMode = cloudState.profileLoaded
        ? (cloudState.pendingTransitionMode !== 'initial' ? cloudState.pendingTransitionMode : (
            !nextCode ? 'switch_to_individual'
            : (prevMembership === nextCode ? 'update_shared_sections' : 'switch_to_household')
          ))
        : 'initial';
      cloudState.pendingTransitionMode = 'initial';
      // v179: cachear el alcance saliente y limpiar lo que el nuevo
      // alcance no comparte ANTES de escuchar (A->B o a individual sin
      // caché mezclaba datos del hogar anterior).
      const prevView = cloudState.dataView === 'own' ? 'own' : 'shared';
      const prevLevels = getMembershipShareLevels();
      if (!prevMembership && nextCode && !firstProfileLoad) {
        cacheOwnScopeBeforeEnter(nextCode);
      }
      if (prevMembership && membershipChanged) {
        purgeHouseholdPendings(userId, prevMembership);
      }
      if (prevMembership && (membershipChanged
          || getShareLevelsSignature(prevLevels) !== nextSig)) {
        cacheCurrentScopeState(prevView, prevMembership);
        if (!nextCode && prevView !== 'own') {
          try { restoreScopeState('own', prevMembership); } catch (_) {}
        } else if (prevView !== 'own') {
          resetDroppedSharedSections(prevLevels, nextLevels, prevMembership);
        }
      }
      cloudState.profileLoaded = true;
      cloudState.membershipHouseholdCode = nextCode;
      cloudState.membershipShareLevels = nextLevels;
      cloudState.membershipSharedSections = nextShared;
      cloudState.dataView = nextView;
      applyEffectiveDataScope();
      // Al abrir (o cambiar de hogar) con vista Propio, lo local puede ser
      // lo compartido de la sesión anterior: restaurar la caché propia o
      // resetear lo compartido, nunca sembrarlo en la cuenta propia.
      // En vista Compartido con caché del hogar, restaurarla; sin caché se
      // conserva el comportamiento inicial de migración al hogar.
      if (nextCode && (firstProfileLoad || membershipChanged)) {
        if (nextView === 'own') {
          // Ya en Propio: no revertir a la caché de otro hogar.
          if (firstProfileLoad || prevView !== 'own') restoreScopeState('own', nextCode);
        } else if (!firstProfileLoad) {
          // Cambio de hogar sin caché: resetear lo compartido entrante.
          restoreScopeState('shared', nextCode);
        } else if (readScopeCache('shared', nextCode)
          && !hasPendingFinanceSyncForScope(userId, nextCode, nextShared, 'current')
          && !hasPendingFinanceSyncForScope(userId, nextCode, nextShared, 'base')
          && !hasAnyPendingCollectionOps(userId, nextCode, nextShared)) {
          restoreScopeState('shared', nextCode);
        }
      }
      cloudState.activeScope = nextScope;
      cloudState.status = 'syncing';
      renderAuthAndSyncUI();
      if (typeof renderActiveTab === 'function') withScrollPreserved(() => renderActiveTab());
      attachDataListeners(user, cloudState.householdCode, transitionMode, cloudState.sharedSections);
    }
    if (nextCode) rememberHouseholdPointer(userId, nextCode, nextShared, nextLevels);
    else recoverHouseholdMembershipIfNeeded(user);
  }, err => {
    console.warn('Snapshot profile/settings error (usando modo individual):', err);
    if (!cloudState.profileLoaded) {
      cloudState.profileLoaded = true;
      cloudState.membershipHouseholdCode = '';
      cloudState.membershipShareLevels = noShareLevels();
      cloudState.membershipSharedSections = noSharedSections();
      cloudState.dataView = 'shared';
      applyEffectiveDataScope();
      cloudState.activeScope = `users:${userId}`;
      renderAuthAndSyncUI();
      if (typeof renderActiveTab === 'function') withScrollPreserved(() => renderActiveTab());
      attachDataListeners(user, '', 'initial', noSharedSections());
    }
    recoverHouseholdMembershipIfNeeded(user);
    // Un error del listener lo termina: sin reintento, la app queda en
    // modo individual para siempre aunque la membresía exista.
    if (profileListenerRetryCount < 6 && cloudState.user && cloudState.user.uid === userId) {
      profileListenerRetryCount += 1;
      clearTimeout(profileListenerRetryTimer);
      profileListenerRetryTimer = setTimeout(() => {
        if (cloudState.user && cloudState.user.uid === userId) attachCloudListeners(user);
      }, 5000 * profileListenerRetryCount);
    }
  });

  let firstAppearance = true;
  const appearanceRef = fns.doc(fb.db, 'users', userId, 'profile', 'appearance');
  appearanceUnsub = fns.onSnapshot(appearanceRef, snap => {
    if (!cloudState.user || cloudState.user.uid !== userId) return;
    if (snap.exists()) {
      appearanceCloudExists = true;
      if (hasPendingAppearanceSync(userId) || appearanceCloudTimer || appearanceCloudInFlight || latestAppearanceSaveRev > syncedAppearanceSaveRev) {
        firstAppearance = false;
        if (!appearanceCloudInFlight && (Date.now() - appearanceCloudErrorAt > 15000)) {
          flushAppearanceToCloud();
        }
        return;
      }
      if (!snap.metadata.hasPendingWrites) {
        const data = snap.data() || {};
        // v294: apariencia vacía no resetea personalización local.
        const appearanceEmpty = (!data.customization || !Object.keys(data.customization).length)
          && (!data.uiPrefs || !Object.keys(data.uiPrefs).length);
        if (appearanceEmpty) {
          console.warn('Apariencia nube vacía ignorada: se conserva la local');
          scheduleAppearanceCloudSave(false);
          if (firstAppearance) markSeeded(userId, `users:${userId}`, 'appearance');
          firstAppearance = false;
          return;
        }
        try {
          localStorage.setItem(`economia_appearance_previo_v294:${userId}`,
            JSON.stringify({ at: Date.now(), customization, uiPrefs }));
        } catch (_) {}
        const keepKey = customization.geminiApiKey;
        if (data.customization && typeof data.customization === 'object') {
          const incomingCust = sanitizeCloudCustomization(data.customization);
          customization = {
            ...defaultCustomization(),
            ...incomingCust,
            geminiApiKey: keepKey
          };
        }
        if (data.uiPrefs && typeof data.uiPrefs === 'object') {
          const keepActiveTab = uiPrefs.activeTab;
          const keepFocusMonth = uiPrefs.budgetFocusMonthIdx;
          const keepExpandedEarning = uiPrefs.expandedEarningIds;
          const keepExpandedDebt = uiPrefs.expandedDebtIds;
          const keepExpandedSavings = uiPrefs.expandedSavingsIds;
          const keepExpandedPayslip = uiPrefs.expandedPayslipIds;
          const keepMobileLedgers = uiPrefs.mobileLedgersExpanded;
          const keepCalSyncEnabled = Boolean(uiPrefs.calSyncEnabled);
          const keepCalSyncStart = uiPrefs.calSyncStart || '';
          const keepCalSyncEnd = uiPrefs.calSyncEnd || '';
          const keepCalSyncExpanded = Boolean(uiPrefs.calSyncExpanded);
          const keepBudgetSort = Boolean(uiPrefs.budgetSortByAmount);
          const keepHomeWidgetLayout = Array.isArray(uiPrefs.homeWidgetLayout) ? uiPrefs.homeWidgetLayout.slice() : [];
          const keepHomeWidgetVisibility = (uiPrefs.homeWidgetVisibility && typeof uiPrefs.homeWidgetVisibility === 'object') ? { ...uiPrefs.homeWidgetVisibility } : {};
          const keepHomeSavings = Boolean(uiPrefs.homeSavingsExpanded);
          const keepHomeUpcoming = Boolean(uiPrefs.homeUpcomingExpanded);
          const keepHomeQuickEdit = (uiPrefs.homeQuickEditByScope && typeof uiPrefs.homeQuickEditByScope === 'object') ? { ...uiPrefs.homeQuickEditByScope } : {};
          const keepHomeWidgetValueChoice = (uiPrefs.homeWidgetValueChoice && typeof uiPrefs.homeWidgetValueChoice === 'object') ? { ...uiPrefs.homeWidgetValueChoice } : {};
          const keepCleanSectionsHidden = (uiPrefs.cleanSectionsHidden && typeof uiPrefs.cleanSectionsHidden === 'object') ? JSON.parse(JSON.stringify(uiPrefs.cleanSectionsHidden)) : {};
          const hasCloudCalSync = Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncEnabled')
            || Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncStart')
            || Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncEnd');
          const keepHiddenTabs = (uiPrefs.hiddenTabs && typeof uiPrefs.hiddenTabs === 'object')
            ? { ...uiPrefs.hiddenTabs } : {};
          const keepHiddenTabsUpdatedAt = Math.max(0, Number(uiPrefs.hiddenTabsUpdatedAt) || 0);
          const keepStartupTab = uiPrefs.startupTab;
          const keepHomeMigrated = Boolean(uiPrefs.homeTabMigrated);
          const cleanPrefs = sanitizeCloudUiPrefs(data.uiPrefs);
          const localTabsRec = readLocalHiddenTabs();
          const localHiddenTabsNewer = Boolean(localTabsRec) || keepHiddenTabsUpdatedAt > (cleanPrefs.hiddenTabsUpdatedAt || 0);
          uiPrefs = {
            ...defaultUiPrefs(),
            ...cleanPrefs,
            hiddenTabs: localTabsRec ? { ...localTabsRec.hiddenTabs } : (localHiddenTabsNewer ? keepHiddenTabs : cleanPrefs.hiddenTabs),
            hiddenTabsUpdatedAt: Math.max(keepHiddenTabsUpdatedAt, localTabsRec ? localTabsRec.at : 0, cleanPrefs.hiddenTabsUpdatedAt || 0),
            startupTab: cleanPrefs.homeTabMigrated ? cleanPrefs.startupTab : keepStartupTab,
            homeTabMigrated: cleanPrefs.homeTabMigrated || keepHomeMigrated,
            activeTab: keepActiveTab,
            budgetFocusMonthIdx: keepFocusMonth,
            expandedEarningIds: keepExpandedEarning,
            expandedDebtIds: keepExpandedDebt,
            expandedSavingsIds: keepExpandedSavings,
            expandedPayslipIds: keepExpandedPayslip,
            mobileLedgersExpanded: keepMobileLedgers,
            calSyncEnabled: hasCloudCalSync ? cleanPrefs.calSyncEnabled : keepCalSyncEnabled,
            calSyncStart: hasCloudCalSync ? cleanPrefs.calSyncStart : keepCalSyncStart,
            calSyncEnd: hasCloudCalSync ? cleanPrefs.calSyncEnd : keepCalSyncEnd,
            calSyncExpanded: keepCalSyncExpanded,
            budgetSortByAmount: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'budgetSortByAmount') ? cleanPrefs.budgetSortByAmount : keepBudgetSort,
            homeSavingsExpanded: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeSavingsExpanded') ? cleanPrefs.homeSavingsExpanded : keepHomeSavings,
            homeUpcomingExpanded: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeUpcomingExpanded') ? cleanPrefs.homeUpcomingExpanded : keepHomeUpcoming,
            homeWidgetLayout: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeWidgetLayout') ? cleanPrefs.homeWidgetLayout : keepHomeWidgetLayout,
            homeWidgetVisibility: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeWidgetVisibility') ? cleanPrefs.homeWidgetVisibility : keepHomeWidgetVisibility,
            homeQuickEditByScope: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeQuickEditByScope') ? cleanPrefs.homeQuickEditByScope : keepHomeQuickEdit,
            homeWidgetValueChoice: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeWidgetValueChoice') ? cleanPrefs.homeWidgetValueChoice : keepHomeWidgetValueChoice,
            cleanSectionsHidden: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'cleanSectionsHidden') ? cleanPrefs.cleanSectionsHidden : keepCleanSectionsHidden
          };
        }
        saveCustomization(true);
        saveUiPrefs(true);
        if (data.uiPrefs && (Math.max(0, Number(uiPrefs.hiddenTabsUpdatedAt) || 0) >
            Math.max(0, Number(data.uiPrefs.hiddenTabsUpdatedAt) || 0) ||
            stableCollectionJson(sanitizeHiddenTabsMap(uiPrefs.hiddenTabs)) !==
            stableCollectionJson(sanitizeHiddenTabsMap(data.uiPrefs.hiddenTabs)))) {
          scheduleAppearanceCloudSave(false);
        }
        applyCustomizationStyles();
        applyPrivacyModeUi();
        applyTabVisibility();
        renderFromCloudSafely(() => renderActiveTab());
        if (window._redrawCustomSheet && document.getElementById('sheet-backdrop')) {
          window._redrawCustomSheet();
        }
      }
    } else if (firstAppearance) {
      appearanceCloudExists = false;
      // Lote B: sin marcador se siembra; borrado en la nube no resucita.
      if (!hasSeedMarker(userId, `users:${userId}`, 'appearance')) flushAppearanceToCloud();
    }
    if (firstAppearance) markSeeded(userId, `users:${userId}`, 'appearance');
    firstAppearance = false;
    cloudListenerRetryCount = 0;
  }, err => {
    console.warn('Snapshot profile/appearance error:', err);
    scheduleCloudListenerRetry(user);
  });

  let firstCalendar = true;
  const calendarRef = fns.doc(fb.db, 'users', userId, 'calendar', 'main');
  calendarUnsub = fns.onSnapshot(calendarRef, snap => {
    if (!cloudState.user || cloudState.user.uid !== userId) return;
    if (snap.exists()) {
      calendarCloudExists = true;
      if (hasPendingCalendarSync(userId) || calendarCloudTimer || calendarCloudInFlight || latestCalendarSaveRev > syncedCalendarSaveRev) {
        firstCalendar = false;
        calendarFirstLoadDone = true;
        noteHouseholdFirstLoad('calendarOwn');
        if (!calendarCloudInFlight && (Date.now() - calendarCloudErrorAt > 15000)) {
          flushCalendarToCloud();
        }
        return;
      }
      if (!snap.metadata.hasPendingWrites) {
        // v177: en vista Compartido con calendario compartido manda el
        // calendario del hogar; el propio no debe pisarlo en pantalla.
        const sharedCalActive = Boolean(getMembershipHouseholdCode()
          && cloudState.dataView !== 'own'
          && getMembershipShareLevels().calendar !== 'none'
          && !isHouseholdOwnerScope(getMembershipHouseholdCode()));
        if (sharedCalActive) {
          firstCalendar = false;
          calendarFirstLoadDone = true;
          noteHouseholdFirstLoad('calendarOwn');
          return;
        }
        const data = snap.data() || {};
        const nextOwnCal = normalizeCalendarState(data);
        if (guardEmptyCloudCalendar(nextOwnCal, userId)) {
          firstCalendar = false;
          calendarFirstLoadDone = true;
          noteHouseholdFirstLoad('calendarOwn');
          return;
        }
        calendarState = nextOwnCal;
        saveCalendarState(false, true);
        if (typeof applyCalendarSyncToAllProfiles === 'function') {
          applyCalendarSyncToAllProfiles();
        }
        const activeTag = document.activeElement?.tagName;
        if (uiPrefs.activeTab === 'CALENDARIO' && (firstCalendar || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
          withScrollPreserved(() => renderCalendarTab());
        }
      }
    } else if (firstCalendar) {
      calendarCloudExists = false;
      if (!snap.metadata?.fromCache && !hasSeedMarker(userId, `users:${userId}`, 'calendar')) flushCalendarToCloud(); // v314
    }
    if (firstCalendar) markSeeded(userId, `users:${userId}`, 'calendar');
    firstCalendar = false;
    calendarFirstLoadDone = true;
    cloudListenerRetryCount = 0;
    noteHouseholdFirstLoad('calendarOwn');
  }, err => {
    console.warn('Snapshot calendar/main error:', err);
    // Lote B: el error cuenta como primera carga y reintenta por attach.
    calendarFirstLoadDone = true;
    noteHouseholdFirstLoad('calendarOwn', true);
    scheduleCloudListenerRetry(user);
  });

  let firstSupermarkets = true;
  const supermarketsRef = fns.doc(fb.db, 'users', userId, 'supermarkets', 'main');
  supermarketsUnsub = fns.onSnapshot(supermarketsRef, snap => {
    if (!cloudState.user || cloudState.user.uid !== userId) return;
    if (snap.exists()) {
      {
        // v298: ya no se ignora la nube por haber pendientes ni se
        // pisa lo local con el documento entero: se fusiona por
        // ticket y lo pendiente se reencola fusionado. Antes, si
        // la subida del ticket nuevo ya había terminado, un
        // documento viejo que llegaba después lo hacía desaparecer
        // (y resucitaba el borrado).
        const sharedActive = Boolean(getMembershipHouseholdCode()
          && cloudState.dataView !== 'own'
          && getMembershipShareLevels().supermarkets !== 'none'
          && !isHouseholdOwnerScope(getMembershipHouseholdCode()));
        if (sharedActive) {
          firstSupermarkets = false;
          supermarketsFirstLoadDone = true;
          noteHouseholdFirstLoad('supermarketsOwn');
          return;
        }
        let nextOwnSuper = null;
        try {
          nextOwnSuper = normalizeSupermarketsState(JSON.parse(snap.data()?.dataJson || 'null'));
        } catch (_) { /* documento ilegible: conservar lo local */ }
        if (nextOwnSuper) applyMergedSupermarkets(nextOwnSuper, userId, true);
        const activeTag = document.activeElement?.tagName;
        if (uiPrefs.activeTab === 'SUPERMERCADOS'
            && (firstSupermarkets || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
          withScrollPreserved(() => renderSupermarketsTab());
        }
      }
    } else if (firstSupermarkets) {
      if (!snap.metadata?.fromCache && !hasSeedMarker(userId, `users:${userId}`, 'supermarkets')) flushSupermarketsToCloud(); // v314
    }
    if (firstSupermarkets) markSeeded(userId, `users:${userId}`, 'supermarkets');
    firstSupermarkets = false;
    supermarketsFirstLoadDone = true;
    cloudListenerRetryCount = 0;
    noteHouseholdFirstLoad('supermarketsOwn');
  }, err => {
    console.warn('Snapshot supermarkets/main error:', err);
    supermarketsFirstLoadDone = true;
    noteHouseholdFirstLoad('supermarketsOwn', true);
    scheduleCloudListenerRetry(user);
  });
}

function setAuthHint(isSignedIn) {
  try {
    if (isSignedIn) {
      localStorage.setItem(KEYS.AUTH_HINT, '1');
      return;
    }
    // The Firebase signed-out callback can run before/after other startup
    // work. Preserve an already persisted guest session even if the in-memory
    // flag has not been restored yet.
    const storedHint = localStorage.getItem(KEYS.AUTH_HINT);
    if (guestSessionActive || storedHint === 'guest') {
      guestSessionActive = true;
      localStorage.setItem(KEYS.AUTH_HINT, 'guest');
    } else {
      localStorage.removeItem(KEYS.AUTH_HINT);
    }
  } catch (_) {}
}

let lastEnteredSessionKey = '';
let attachedAuthUid = '';
function showEntryGate(mode = 'choose') {
  // v249: la puerta nace en «comprobando» si había sesión (index.html);
  // acá se mantiene ese estado sin mostrar botones por un instante.
  try {
    if (mode === 'checking') document.documentElement.dataset.entryState = 'checking';
    else delete document.documentElement.dataset.entryState;
  } catch (_) {}
  if (mode !== 'checking') lastEnteredSessionKey = '';
  const gate = document.getElementById('entry-gate');
  const checkingEl = document.getElementById('entry-gate-checking');
  const actionsEl = document.getElementById('entry-gate-actions');
  const subEl = document.getElementById('entry-gate-sub');
  const noteEl = document.getElementById('entry-gate-note');
  document.body.classList.add('app-gated');
  document.body.classList.remove('has-wallpaper');
  const bgImg = document.getElementById('bg-layer-image');
  const bgOverlay = document.getElementById('bg-layer-overlay');
  if (bgImg) {
    bgImg.style.backgroundImage = '';
    bgImg.style.display = 'none';
  }
  if (bgOverlay) {
    bgOverlay.style.display = 'none';
  }
  if (gate) gate.classList.remove('hidden');
  renderBrandLogo(document.getElementById('entry-gate-logo'));

  const isChecking = mode === 'checking';
  if (checkingEl) checkingEl.classList.toggle('hidden', !isChecking);
  if (actionsEl) actionsEl.classList.toggle('hidden', isChecking);
  document.getElementById('entry-gate-alt-actions')?.classList.toggle('hidden', isChecking);
  try { renderEntryGateDiagnostic(); } catch (_) {}
  if (noteEl) noteEl.classList.toggle('hidden', isChecking);
  if (subEl) {
    subEl.textContent = isChecking
      ? 'Verificando tu sesión guardada...'
      : 'Elige cómo quieres acceder a tus finanzas';
  }
}

function enterAppSession(via) {
  /* v249: entrar es idempotente. Popup de Google, onAuthStateChanged
     y el reintento de 1,2 s llamaban acá dos o tres veces y cada vez
     se repintaba todo (a veces dos veces seguidas). */
  const sessionKey = via === 'guest' ? 'guest' : 'google';
  if (hasEnteredAppOnce && lastEnteredSessionKey === sessionKey
      && !document.body.classList.contains('app-gated')) {
    clearTimeout(initialAuthCheckTimer);
    initialAuthCheckTimer = null;
    try { delete document.documentElement.dataset.entryState; } catch (_) {}
    try { window.AppLocalLock?.appReady?.(); } catch (_) {}
    return;
  }
  lastEnteredSessionKey = sessionKey;
  try { delete document.documentElement.dataset.entryState; } catch (_) {}
  clearTimeout(initialAuthCheckTimer);
  initialAuthCheckTimer = null;
  if (via === 'guest') {
    guestSessionActive = true;
    try { localStorage.setItem(KEYS.AUTH_HINT, 'guest'); } catch (_) {}
    try { loadGuestSessionData(); } catch (err) { console.warn('[enter] guest data', err); }
    // v295: cuota automática vencida aplicada antes del primer render.
    try { applyDueMonthlyDebtReductions(false); } catch (_) {}
  } else if (via === 'google') {
    guestSessionActive = false;
    try { localStorage.setItem(KEYS.AUTH_HINT, '1'); } catch (_) {}
  }

  /* v181: entrar es incondicional. La puerta se oculta antes de
     renderizar y cada paso va aislado: si tema/pestañas/render fallan,
     el usuario queda adentro con lo local y la sincronización sigue
     por su lado, nunca de vuelta en la pantalla de acceso. */
  document.body.classList.remove('app-gated');
  const gate = document.getElementById('entry-gate');
  if (gate) gate.classList.add('hidden');
  hasEnteredAppOnce = true;

  const safeEnter = (label, fn) => {
    try { return fn(); } catch (err) { console.warn('[enter]', label, err); return undefined; }
  };
  safeEnter('customization', () => applyCustomizationStyles());
  safeEnter('privacy-ui', () => applyPrivacyModeUi());
  const initialTabKey = safeEnter('initial-tab', () => getInitialTabKey()) || uiPrefs.activeTab || 'RESUMEN';
  if (uiPrefs.activeTab !== initialTabKey && !document.body.dataset.activeTab) {
    uiPrefs.activeTab = initialTabKey;
  }
  safeEnter('tab-visibility', () => applyTabVisibility());
  const rendered = safeEnter('switch-tab', () => { switchTab(uiPrefs.activeTab || initialTabKey); return true; });
  if (!rendered) safeEnter('render-fallback', () => renderActiveTab());
  if (!shortcutActionHandled && launchShortcutAction === 'add_debt' && uiPrefs.activeTab === 'DEUDAS') {
    shortcutActionHandled = true;
    setTimeout(() => { if (typeof openAddDebtModal === 'function') openAddDebtModal(); }, 60);
  }
  // La huella nunca espera sincronización: shell visible = listo.
  try { window.AppLocalLock?.appReady?.(); } catch (_) {}
  try { window.maybeShowWhatsNewV298?.(); } catch (_) {}
}

/* v181: acceso robusto.
   - init singleton: tocar Google mientras Firebase carga no registra
     onAuthStateChanged dos veces.
   - timeout de SDK: sin red, la puerta queda usable (invitado).
   - persistencia local explícita: la sesión sobrevive recargas/SW.
   - v182: popup primero también en standalone; el redirect de v181
     perdía el resultado por el authDomain cross-origin.
   - un null transitorio no echa a la puerta a quien ya estaba adentro. */
let firebaseInitPromise = null;
let explicitGoogleSignOut = false;
let nullAuthGraceTimer = null;

function isStandalonePwaForAuth() {
  try {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  } catch (_) { return false; }
}

/* v182: Google en PWA instalada.
   La app vive en julianf1993.github.io y el authDomain es
   gen-lang-client-0615511421.firebaseapp.com (cross-origin). Con
   signInWithRedirect, Chrome particiona el storage de terceros y el
   resultado del redirect se pierde al volver: getRedirectResult
   devuelve null y la puerta reaparece sin explicación. Por eso el
   camino principal vuelve a ser signInWithPopup (también en
   standalone: abre el handler y la credencial vuelve por mensaje a
   este origen, donde queda persistida en el IndexedDB de la PWA).
   El redirect queda solo como último recurso si el popup está
   bloqueado, marcado en localStorage para detectar la vuelta sin
   sesión y mostrar el error en la puerta, no en un toast tapado. */
const GOOGLE_REDIRECT_PENDING_KEY = 'finanzas_google_redirect_pending_v1';
/* v183: diagnóstico persistente del acceso. Si la ventana de Google se
   cierra, la PWA se recarga o el redirect vuelve sin sesión, el último
   evento y su código quedan en la puerta (no en un toast que se va). */
const GOOGLE_AUTH_DIAG_KEY = 'finanzas_google_auth_diag_v1';
const GOOGLE_AUTH_FLOW_KEY = 'finanzas_google_auth_flow_v1';
let googleAuthInFlight = false;

function recordGoogleAuthDiag(event, code = '') {
  const diag = {
    at: Date.now(), event, code,
    standalone: isStandalonePwaForAuth(),
    host: window.location.hostname
  };
  try { localStorage.setItem(GOOGLE_AUTH_DIAG_KEY, JSON.stringify(diag)); } catch (_) {}
  renderEntryGateDiagnostic();
  return diag;
}
function readGoogleAuthDiag() {
  try { return JSON.parse(localStorage.getItem(GOOGLE_AUTH_DIAG_KEY) || 'null'); } catch (_) { return null; }
}
function markGoogleAuthFlow() {
  googleAuthInFlight = true;
  window.__googleAuthInFlight = true;
  try { sessionStorage.setItem(GOOGLE_AUTH_FLOW_KEY, String(Date.now())); } catch (_) {}
}
function clearGoogleAuthFlow() {
  googleAuthInFlight = false;
  window.__googleAuthInFlight = false;
  try { sessionStorage.removeItem(GOOGLE_AUTH_FLOW_KEY); } catch (_) {}
}
function renderEntryGateDiagnostic() {
  const el = document.getElementById('entry-gate-diagnostic');
  if (!el) return;
  const diag = readGoogleAuthDiag();
  const mode = isStandalonePwaForAuth() ? 'app instalada' : 'navegador';
  const fbState = fb.ready ? 'Firebase listo' : 'Firebase cargando';
  const session = (cloudState.user || fb.auth?.currentUser) ? 'sesión detectada' : 'sin sesión';
  let last = 'sin intentos registrados';
  if (diag?.event) {
    const when = diag.at ? new Date(diag.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    last = `último intento ${when}: ${diag.event}${diag.code ? ` (${diag.code})` : ''}`;
  }
  el.textContent = `Diagnóstico v315 (v196 + todo nube + calendario→sueldo + calendario limpio + deudas resumen + inicio sin tirones + IVA actualizable + presupuesto check visible por subítems + fecha de cobro automática + falta para cobrar + supermercados arreglo comparación y desplegables + presupuesto objetivo separado + editar objetivo sin saltos + sin jubilación ni antigüedad en Simulador + revertir simuladores desde nóminas + asistente Gemini con contexto, reintento con modelos alternativos y error en español + limpieza técnica, tests e indicador de sincronización + tests y docs seguros + rendimiento sin lags + ingreso directo estable + auditoría rendimiento y fallas + plantillas/v123 en copia, ciudad del clima, CSV y garantías/renovaciones + conflictos hogar, Gemini central, novedades, zonas táctiles y demo invitado + log de errores, deshacer global, instantánea de seguridad, caché de divisas y movimiento reducido + medidor de uso de localStorage + ahorro de cuota Gemini + rendimiento 2 + borrado de cuenta y datos con confirmación + edición/borrado de clave API sin repintado + límite diario estimado de Gemini por modelo + teclado no se reabre solo + borrado de cuenta completo en reglas, timeout de red en la app y atajos de instalación + precache con reintento por archivo y botón Probar clave Gemini + vaciado al ocultar/cerrar, barra de estado según tema y CSP) · ${mode} · ${window.location.hostname} · ${fbState} · ${session} · ${last}`;
}
/* Salida que sí funciona si la ventana emergente no vuelve a la PWA:
   abrir la misma app en el navegador (popup normal ahí); en Android la
   sesión queda en el mismo origen y al reabrir la instalada se toma. */
function openGoogleSignInInBrowser() {
  recordGoogleAuthDiag('abriendo navegador para ingresar');
  const url = new URL(window.location.href);
  url.searchParams.set('auth', 'google');
  url.searchParams.set('v', '184');
  const opened = window.open(url.toString(), '_blank');
  if (!opened) {
    showEntryGateError('El navegador bloqueó abrir la pestaña de ingreso. Copiá la dirección de la app, abrila en Chrome e ingresá con Google desde ahí; después reabrí la app instalada.');
  } else {
    showEntryGateError('Se abrió la app en el navegador: ahí tocá «Iniciar sesión con Google». Cuando entre, volvé y reabrí esta app instalada; la sesión es del mismo sitio.');
  }
}
/* Escape de caché vieja sin borrar datos ni sesión: solo service
   worker y Cache Storage. localStorage/IndexedDB quedan intactos. */
async function forceAppUpdateFromGate() {
  recordGoogleAuthDiag('actualización forzada');
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister().catch(() => {})));
    }
    if (window.caches) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k).catch(() => {})));
    }
  } catch (_) {}
  const url = new URL(window.location.href);
  url.searchParams.set('actualizada', '184');
  window.location.replace(url.toString());
}

function showEntryGateError(message) {
  const el = document.getElementById('entry-gate-error');
  if (!el) return;
  if (message) {
    el.textContent = message;
    el.classList.remove('hidden');
    try { el.scrollIntoView({ block: 'nearest' }); } catch (_) {}
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function describeGoogleAuthError(err) {
  const code = err?.code || '';
  const host = window.location.hostname;
  switch (code) {
    case 'auth/unauthorized-domain':
      return `Google rechazó el dominio «${host}» (${code}). Hay que agregarlo en Firebase Console → Authentication → Settings → Authorized domains. Tus datos locales no se tocaron; podés entrar como invitado.`;
    case 'auth/popup-blocked':
      return `El navegador bloqueó la ventana de Google (${code}). Permití ventanas emergentes para este sitio y probá de nuevo.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return `La ventana de Google se cerró antes de terminar (${code}). Probá de nuevo y completá la elección de cuenta sin volver atrás.`;
    case 'auth/operation-not-allowed':
      return `El acceso con Google está deshabilitado en Firebase (${code}): Authentication → Sign-in method → Google.`;
    case 'auth/web-storage-unsupported':
      return `Este navegador/PWA no permite guardar la sesión (${code}). Revisá que las cookies y el almacenamiento del sitio estén permitidos.`;
    case 'auth/internal-error':
    case 'auth/network-request-failed':
      return `Google/Firebase cortó el ingreso (${code}). Probá «Ingresar desde el navegador» acá abajo; tus datos no se tocaron.`;
    case 'auth/app-not-authorized':
    case 'auth/invalid-api-key':
      return `Firebase rechazó la configuración de la app (${code}). Hay que revisar la clave/API y la app web del proyecto.`;
    default:
      return `Google no completó el inicio de sesión${code ? ` (${code})` : ''}. ${err?.message || ''} Tus datos no se tocaron; probá de nuevo o entrá como invitado.`;
  }
}

async function initFirebaseCloud() {
  if (fb.ready) return true;
  if (firebaseInitPromise) return firebaseInitPromise;
  firebaseInitPromise = (async () => {
    try { renderAuthAndSyncUI(); } catch (_) {}
    try {
      const sdkTimeout = new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Firebase SDK timeout')), 12000));
      const [appMod, authMod, fsMod] = await Promise.race([
        Promise.all([
          import('https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js'),
          import('https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js'),
          import('https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js')
        ]),
        sdkTimeout
      ]);

      const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      try {
        await Promise.race([
          authMod.setPersistence(auth, authMod.browserLocalPersistence),
          new Promise((_, reject) => setTimeout(() => reject(new Error('setPersistence timeout')), 3000))
        ]);
      } catch (err) {
        console.warn('Persistencia local de sesión:', err);
        recordGoogleAuthDiag('persistencia local no disponible', err?.code || err?.message || '');
        try {
          await Promise.race([
            authMod.setPersistence(auth, authMod.browserSessionPersistence),
            new Promise((_, reject) => setTimeout(() => reject(new Error('setPersistence session timeout')), 3000))
          ]);
        } catch (err2) { console.warn('Persistencia de sesión:', err2); }
      }
      const db = fsMod.getFirestore(app, FIRESTORE_DATABASE_ID);

      fb = {
        ready: true,
        app,
        auth,
        db,
        fns: { ...authMod, ...fsMod }
      };

      /* Resultado de un redirect anterior (solo si marcamos el intento).
         Si vuelve null sin sesión, el resultado se perdió por el
         authDomain cross-origin: error visible en la puerta y el
         próximo intento va por popup. */
      let redirectPendingAt = 0;
      try { redirectPendingAt = Number(localStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY)) || 0; } catch (_) {}
      const redirectWasPending = redirectPendingAt > 0 && (Date.now() - redirectPendingAt) < 15 * 60 * 1000;
      authMod.getRedirectResult(auth).then(result => {
        if (result?.user) {
          try { localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch (_) {}
          showEntryGateError('');
          return;
        }
        if (!redirectWasPending) return;
        // Dar tiempo a que onAuthStateChanged emita una sesión persistida.
        setTimeout(() => {
          try { localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch (_) {}
          if (!auth.currentUser && !cloudState.user && !guestSessionActive) {
            clearTimeout(initialAuthCheckTimer);
            initialAuthCheckTimer = null;
            setAuthHint(false);
            try { showEntryGate('choose'); } catch (_) {}
            showEntryGateError('Google volvió sin sesión: el redirect se pierde porque el dominio de acceso de Firebase es distinto al de la app. Tocá «Iniciar sesión con Google» de nuevo: ahora abre ventana emergente y la sesión queda guardada en la app instalada. Tus datos no se tocaron.');
          }
        }, 2500);
      }).catch(err => {
        console.warn('Redirect de Google:', err);
        try { localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch (_) {}
        clearTimeout(initialAuthCheckTimer);
        initialAuthCheckTimer = null;
        if (!cloudState.user && !guestSessionActive) {
          setAuthHint(false);
          try { showEntryGate('choose'); } catch (_) {}
          showEntryGateError(describeGoogleAuthError(err));
        }
      });

      authMod.onAuthStateChanged(auth, user => {
        clearTimeout(initialAuthCheckTimer);
        initialAuthCheckTimer = null;
        if (user) {
          /* v249: un segundo aviso de la misma sesión (popup + listener,
             refresh de token) no resetea el alcance ni reata listeners:
             eso era el doble ingreso con ceros/solo-ver en el medio. */
          if (attachedAuthUid === user.uid && cloudState.user?.uid === user.uid
              && hasEnteredAppOnce && !document.body.classList.contains('app-gated')) {
            cloudState.user = user;
            setAuthHint(true);
            try { renderAuthAndSyncUI(); } catch (_) {}
            return;
          }
          attachedAuthUid = user.uid;
          recordGoogleAuthDiag('sesión iniciada');
          clearGoogleAuthFlow();
          clearTimeout(nullAuthGraceTimer);
          nullAuthGraceTimer = null;
          explicitGoogleSignOut = false;
          try { window.AppLocalLock?.onGoogleAuthenticated?.(); } catch (_) {}
          setAuthHint(true);
          showEntryGateError('');
          try { localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch (_) {}
          financeCloudErrorPermanent = false;
          lastFinanceCloudErrorAt = 0;
          sessionHadHouseholdCode = false;
          householdLeaveSavePendingCode = '';
          calendarFirstLoadDone = false;
          householdFirstLoadScope = '';
          householdFirstLoadPending = new Set();
          cloudState = {
            status: 'syncing',
            user,
            error: '',
            currentExists: false,
            baseExists: false,
            householdCode: '',
            membershipHouseholdCode: '',
            membershipSharedSections: noSharedSections(),
            membershipShareLevels: noShareLevels(),
            householdShareLevels: noShareLevels(),
            shareLevels: noShareLevels(),
            dataView: 'shared',
            householdMetaExists: false,
            householdOwnerUid: '',
            householdRole: 'viewer',
            sharedSections: noSharedSections(),
            profileLoaded: false,
            activeScope: null,
            pendingTransitionMode: 'initial'
          };
          // Entrar primero con lo local; sincronizar después. Ningún
          // fallo de datos/listener puede dejarlo en la puerta.
          try { loadUserSessionData(user); } catch (err) { console.warn('[auth] datos locales', err); }
          try { renderAuthAndSyncUI(); } catch (_) {}
          try { enterAppSession('google'); } catch (err) {
            console.warn('[auth] enter', err);
            document.body.classList.remove('app-gated');
            document.getElementById('entry-gate')?.classList.add('hidden');
          }
          try { attachCloudListeners(user); } catch (err) {
            console.warn('[auth] listeners (sigue adentro, modo local)', err);
            cloudState.status = 'error';
            cloudState.error = 'Sin sincronización por ahora; tus datos locales están disponibles.';
            try { renderAuthAndSyncUI(); } catch (_) {}
          }
          if (typeof processPendingInviteIfReady === 'function') {
            setTimeout(() => { try { processPendingInviteIfReady(); } catch (_) {} }, 350);
          }
        } else {
          const applySignedOut = () => {
            attachedAuthUid = '';
            setAuthHint(false);
            try { clearCloudListeners(); } catch (_) {}
            financeCloudErrorPermanent = false;
            lastFinanceCloudErrorAt = 0;
            cloudState = {
              status: 'local',
              user: null,
              error: '',
              currentExists: false,
              baseExists: false,
              householdCode: '',
              membershipHouseholdCode: '',
              membershipSharedSections: noSharedSections(),
              membershipShareLevels: noShareLevels(),
              householdShareLevels: noShareLevels(),
              shareLevels: noShareLevels(),
              dataView: 'shared',
              householdMetaExists: false,
              householdOwnerUid: '',
              householdRole: 'viewer',
              sharedSections: noSharedSections(),
              profileLoaded: false,
              activeScope: null,
              pendingTransitionMode: 'initial'
            };
            try { renderAuthAndSyncUI(); } catch (_) {}
            if (guestSessionActive) {
              try {
                if (applyDueMonthlyDebtReductions(false) > 0) {
                  if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
                  else if (uiPrefs.activeTab === 'RESUMEN' && typeof renderResumenTab === 'function') renderResumenTab();
                }
              } catch (_) {}
            } else {
              try { loadGuestSessionData(); } catch (_) {}
              try { showEntryGate('choose'); } catch (_) {}
            }
          };
          /* Si ya estaba adentro y no cerró sesión él, un null puede ser
             transitorio (refresh de token / vuelta de redirect): gracia
             de 4 s adentro antes de mostrar la puerta. */
          if (hasEnteredAppOnce && !explicitGoogleSignOut && !guestSessionActive
              && !document.body.classList.contains('app-gated')) {
            clearTimeout(nullAuthGraceTimer);
            nullAuthGraceTimer = setTimeout(() => {
              nullAuthGraceTimer = null;
              if (!fb.auth?.currentUser) applySignedOut();
            }, 4000);
          } else {
            applySignedOut();
          }
        }
      });
      renderEntryGateDiagnostic();
      return true;
    } catch (err) {
      recordGoogleAuthDiag('Firebase no cargó', err?.code || err?.message || '');
      console.warn('Firebase SDK no disponible (modo sin conexión):', err);
      clearTimeout(initialAuthCheckTimer);
      initialAuthCheckTimer = null;
      fb.ready = false;
      try { renderAuthAndSyncUI(); } catch (_) {}
      if (!guestSessionActive && document.body.classList.contains('app-gated')) {
        try { showEntryGate('choose'); } catch (_) {}
      }
      return false;
    } finally {
      if (!fb.ready) firebaseInitPromise = null;
    }
  })();
  return firebaseInitPromise;
}

async function handleGoogleSignIn() {
  showEntryGateError('');
  if (window.location.protocol === 'file:') {
    recordGoogleAuthDiag('bloqueado: archivo local');
    showEntryGateError('El inicio de sesión con Google requiere abrir la web desde GitHub Pages o un servidor HTTPS/localhost.');
    return;
  }
  if (cloudState.user || fb.auth?.currentUser) {
    recordGoogleAuthDiag('sesión ya presente');
    enterAppSession('google');
    return;
  }
  if (!fb.ready) {
    /* v183: NO abrir el popup después de un await. Al salir de la
       activación del toque, Chrome/Android bloquea o cierra la ventana
       (auth/popup-blocked / popup-closed-by-user) y parece que Google
       "no funciona". Se prepara Firebase y el próximo toque abre la
       ventana dentro del gesto. */
    recordGoogleAuthDiag('preparando Firebase');
    showToast('Conectando con Firebase...');
    await initFirebaseCloud();
    if (!fb.ready) {
      showEntryGateError('Sin conexión con los servidores de Firebase. Podés entrar como invitado con tus datos locales y probar Google de nuevo con red.');
    } else if (cloudState.user || fb.auth?.currentUser) {
      enterAppSession('google');
    } else {
      recordGoogleAuthDiag('Firebase listo, falta un toque');
      showEntryGateError('Firebase ya está listo. Tocá «Iniciar sesión con Google» otra vez para abrir la ventana de Google.');
    }
    renderEntryGateDiagnostic();
    return;
  }
  const provider = new fb.fns.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  markGoogleAuthFlow();
  recordGoogleAuthDiag(isStandalonePwaForAuth() ? 'abriendo ventana Google (instalada)' : 'abriendo ventana Google (navegador)');
  try {
    cloudState.status = 'syncing';
    renderAuthAndSyncUI();
    /* Popup primero, también en la PWA instalada: el redirect pierde
       el resultado por el authDomain cross-origin (firebaseapp.com vs
       github.io) con el storage particionado. Nada de awaits antes de
       esta llamada: la ventana tiene que nacer del toque. */
    const result = await fb.fns.signInWithPopup(fb.auth, provider);
    try { localStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY); } catch (_) {}
    showEntryGateError('');
    recordGoogleAuthDiag('Google aceptó la cuenta');
    try { window.AppLocalLock?.onGoogleAuthenticated?.(); } catch (_) {}
    if (result?.user) {
      /* Entrar ya, sin esperar a que el listener reemita: si la
         ventana volvió a la PWA, la sesión existe en este origen. */
      if (!cloudState.user) cloudState.user = result.user;
      enterAppSession('google');
      setTimeout(() => {
        if (fb.auth?.currentUser && document.body.classList.contains('app-gated')) {
          enterAppSession('google');
        }
      }, 1200);
    }
    showToast('Sesión iniciada. Sincronizando con la nube...');
  } catch (err) {
    cloudState.status = cloudState.user ? 'synced' : 'local';
    renderAuthAndSyncUI();
    const code = err?.code || '';
    recordGoogleAuthDiag('Google no completó', code || err?.message || '');
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      try { sessionStorage.removeItem('finanzas_local_lock_google_recovery_v1'); } catch (_) {}
    }
    /* v183: ya no se cae solo al redirect, que en este dominio vuelve
       sin sesión. El error queda en la puerta con el código exacto y
       la salida que funciona: ingresar desde el navegador. */
    const base = describeGoogleAuthError(err);
    const hint = isStandalonePwaForAuth()
      ? ' Si la ventana se cierra sola en la app instalada, tocá «Ingresar desde el navegador» acá abajo, ingresá ahí y reabrí la instalada.'
      : '';
    showEntryGateError(base + hint);
    showToast(base);
  } finally {
    clearGoogleAuthFlow();
    renderEntryGateDiagnostic();
  }
}

function handleGoogleSignOut() {
  showConfirmDialog({
    title: '¿Cerrar sesión en la nube?',
    message: 'Se desconectará tu cuenta de Google. Para ingresar como invitado encontrarás todos los datos en 0 listos para editar.',
    confirmLabel: 'Cerrar sesión',
    isDestructive: false,
    onConfirm: async () => {
      try {
        const uid = cloudState.user?.uid;
        if (cloudState.user && fb.ready && navigator.onLine !== false && (
          cloudSyncTimer || currentCloudWriteInFlight ||
          appearanceCloudTimer || calendarCloudTimer ||
          hasPendingAppearanceSync(uid) || hasPendingCalendarSync(uid) ||
          hasAnyPendingFinanceSync(uid) ||
          hasAnyPendingCollectionOps(uid, cloudState.householdCode) ||
          Object.keys(debtCloudTimers).length > 0
        )) {
          await flushAllPendingCloudOps();
        }
        clearTimeout(cloudSyncTimer);
        cloudSyncTimer = null;
        latestFinanceSaveRev = 0;
        syncedFinanceSaveRev = 0;
        currentCloudWriteInFlight = false;
        currentCloudWriteQueued = false;
        collectionsFlushInFlight = false;
        guestSessionActive = false;
        explicitGoogleSignOut = true;
        clearTimeout(nullAuthGraceTimer);
        nullAuthGraceTimer = null;
        setAuthHint(false);
        clearCloudListeners();
        if (fb.ready && fb.auth) await fb.fns.signOut(fb.auth);
        if (uid) {
          try {
            localStorage.setItem(getUserStorageKey(KEYS.CUSTOMIZATION, uid), JSON.stringify(customization));
          } catch (_) {}
        }
        try {
          localStorage.removeItem(KEYS.CUSTOMIZATION);
        } catch (_) {}
        cloudState.user = null;
        cloudState.householdCode = '';
        cloudState.membershipHouseholdCode = '';
        cloudState.membershipSharedSections = noSharedSections();
        cloudState.membershipShareLevels = noShareLevels();
        cloudState.householdShareLevels = noShareLevels();
        cloudState.shareLevels = noShareLevels();
        cloudState.householdMetaExists = false;
        cloudState.householdOwnerUid = '';
        cloudState.householdRole = 'viewer';
        cloudState.dataView = 'shared';
        cloudState.sharedSections = noSharedSections();
        customization = defaultCustomization();
        loadPreferencesFromStorage(null);
        loadGuestSessionData(true);
        showEntryGate('choose');
        applyCustomizationStyles();
        applyPrivacyModeUi();
        applyTabVisibility();
        renderActiveTab();
        showToast('Sesión cerrada.');
      } catch (err) {
        showToast(err?.message || 'No se pudo cerrar sesión');
      }
    }
  });
}

/* Lote C: deshacer global etiquetado por alcance. Cada snapshot lleva
   la clave de alcance en que se creó; si cambió vista/cuenta/niveles
   o la sección pasó a solo-ver, no se aplica sobre los datos nuevos. */
let undoScopeKey = '';
let pendingTypingScopeKey = '';
function currentUndoScopeKey() {
  return typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
}
function financeUndoBlocked() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
}
function clearUndoForScopeChange() {
  undoHistory = [];
  undoScopeKey = '';
  pendingTypingSnapshot = null;
  pendingTypingScopeKey = '';
  clearTimeout(typingCommitTimer);
  updateUndoButton();
}
function pushUndoSnapshot(snapshot) {
  const scope = currentUndoScopeKey();
  if (undoScopeKey && undoScopeKey !== scope) undoHistory = [];
  undoScopeKey = scope;
  const last = undoHistory[undoHistory.length - 1];
  const snapStr = JSON.stringify(snapshot);
  if (last && JSON.stringify(last) === snapStr) return;
  undoHistory.push(clone(snapshot));
  if (undoHistory.length > 25) undoHistory.shift();
  updateUndoButton();
}

function beginTypingSnapshot(snapshotBefore) {
  if (!pendingTypingSnapshot) {
    pendingTypingSnapshot = clone(snapshotBefore);
    pendingTypingScopeKey = currentUndoScopeKey();
    updateUndoButton();
  }
  clearTimeout(typingCommitTimer);
  typingCommitTimer = setTimeout(() => {
    commitPendingTypingSnapshot();
  }, 650);
}

function commitPendingTypingSnapshot() {
  clearTimeout(typingCommitTimer);
  if (!pendingTypingSnapshot) return;
  // Si el alcance cambió mientras se escribía, el snapshot es de los
  // datos anteriores: se descarta en vez de etiquetarlo como nuevo.
  if (pendingTypingScopeKey && pendingTypingScopeKey !== currentUndoScopeKey()) {
    pendingTypingSnapshot = null;
    pendingTypingScopeKey = '';
    updateUndoButton();
    return;
  }
  pushUndoSnapshot(pendingTypingSnapshot);
  pendingTypingSnapshot = null;
  pendingTypingScopeKey = '';
  updateUndoButton();
}

function updateUndoButton() {
  const btn = document.getElementById('btn-undo');
  if (!btn) return;
  const stale = Boolean(undoScopeKey && undoScopeKey !== currentUndoScopeKey());
  btn.disabled = financeUndoBlocked() || stale
    || (undoHistory.length === 0 && !pendingTypingSnapshot);
}

function performUndo() {
  clearTimeout(typingCommitTimer);
  if (financeUndoBlocked()) {
    showToast('Solo ver: no puedes deshacer cambios en esta sección compartida.');
    return;
  }
  if ((undoScopeKey && undoScopeKey !== currentUndoScopeKey())
      || (pendingTypingScopeKey && pendingTypingScopeKey !== currentUndoScopeKey())) {
    clearUndoForScopeChange();
    showToast('Ese deshacer era de otro alcance (vista/cuenta/nivel) y ya no aplica.');
    return;
  }
  if (pendingTypingSnapshot) {
    financeState = pendingTypingSnapshot;
    pendingTypingSnapshot = null;
    pendingTypingScopeKey = '';
    saveFinanceState(true);
    updateUndoButton();
    renderActiveTab();
    showToast('Último cambio deshecho');
    return;
  }
  if (undoHistory.length === 0) return;
  const snapshot = undoHistory.pop();
  if (snapshot && snapshot.__budgetLinkedUndo) {
    /* v226: deshacer un check/borrado conectado restaura también la
       deuda/meta afectada, no solo Presupuesto. */
    financeState = snapshot.financeState;
    const restoreCollection = (listName, snapshots, saveFn, scheduleFn, deleteFn) => {
      let list = listName === 'debts' ? debts : savingsGoals;
      if (!Array.isArray(list)) list = [];
      Object.entries(snapshots || {}).forEach(([id, record]) => {
        const idx = list.findIndex(item => item && item.id === id);
        if (!record) {
          if (idx >= 0) list.splice(idx, 1);
        } else if (idx >= 0) {
          list[idx] = clone(record);
        } else {
          list.push(clone(record));
        }
      });
      if (listName === 'debts') debts = list;
      else savingsGoals = list;
      if (Object.keys(snapshots || {}).length) {
        saveFn();
        Object.entries(snapshots || {}).forEach(([id, record]) => {
          if (record) scheduleFn(record, true);
          else if (cloudState.user) deleteFn(id);
        });
      }
    };
    restoreCollection('debts', snapshot.debts, saveDebts, scheduleDebtCloudSave, deleteDebtFromCloud);
    restoreCollection('savingsGoals', snapshot.savingsGoals, saveSavingsGoals, scheduleSavingsCloudSave, deleteSavingsGoalFromCloud);
  } else {
    financeState = snapshot;
  }
  saveFinanceState(true);
  updateUndoButton();
  renderActiveTab();
  showToast('Último cambio deshecho');
}

/* v257: borrado completo de cuenta y datos propios, con confirmación
   escrita. Borra solo documentos del propio uid (las reglas ya lo
   permiten) y la membresía; NO borra el hogar compartido ni datos de
   otras personas. Instantánea local previa como salvavidas. */
async function deleteMyAccountAndData() {
  const user = fb.auth?.currentUser || cloudState.user;
  if (!user?.uid) { showToast('No hay sesión de Google activa'); return false; }
  const typed = window.prompt('Esto borra tu cuenta y TODOS tus datos propios en la nube y en este dispositivo. No borra el hogar compartido ni datos de otras personas. Escribí BORRAR para confirmar:');
  if (typed !== 'BORRAR') { showToast('Borrado cancelado'); return false; }
  try { if (typeof saveSafetySnapshot === 'function') saveSafetySnapshot('antes de borrar cuenta y datos'); } catch (_) {}
  const uid = user.uid, fns = fb.fns;
  const ownDocs = [['users',uid,'profile','accountData'],['users',uid,'profile','appearance'],['users',uid,'profile','settings'],['users',uid,'calendar','main'],['users',uid,'supermarkets','main'],['users',uid,'financeConfigs','current'],['users',uid,'financeConfigs','base']];
  // v261: la colección real es loanSimulations (antes decía loans y
  // esos docs quedaban sin borrar); profile se enumera entero para
  // incluir documentos legados, y se borra el propio doc de miembro
  // del hogar (no el meta ni los datos compartidos de otras personas).
  const ownCols = [['users',uid,'profile'],['users',uid,'payslips'],['users',uid,'debts'],['users',uid,'savingsGoals'],['users',uid,'loanSimulations']];
  try {
    let householdCode = '';
    try {
      const idx = await fns.getDoc(fns.doc(fb.db, 'householdMemberships', uid));
      if (idx.exists()) householdCode = String(idx.data()?.householdCode || '');
    } catch (_) {}
    for (const segs of ownCols) {
      try { const snap = await fns.getDocs(fns.collection(fb.db, ...segs)); for (const d of snap.docs) await fns.deleteDoc(d.ref).catch(()=>{}); } catch (_) {}
    }
    try {
      const invites = await fns.getDocs(fns.query(fns.collection(fb.db, 'householdInvites'), fns.where('ownerUid', '==', uid)));
      for (const d of invites.docs) await fns.deleteDoc(d.ref).catch(()=>{});
    } catch (_) {}
    if (householdCode) await fns.deleteDoc(fns.doc(fb.db, 'households', householdCode, 'members', uid)).catch(()=>{});
    await fns.deleteDoc(fns.doc(fb.db, 'householdMemberships', uid)).catch(()=>{});
    for (const segs of ownDocs) await fns.deleteDoc(fns.doc(fb.db, ...segs)).catch(()=>{});
    let accountDeleted = false;
    try { await user.delete(); accountDeleted = true; } catch (_) { try { await fns.signOut(fb.auth); } catch (_) {} }
    try { Object.keys(localStorage).filter(k=>/economia|finanzas/i.test(k)).forEach(k=>localStorage.removeItem(k)); } catch (_) {}
    showToast(accountDeleted ? 'Cuenta y datos borrados' : 'Datos borrados y sesión cerrada; la cuenta de acceso puede requerir reingresar para borrarse');
    setTimeout(()=>location.reload(), 800);
    return true;
  } catch (err) { showToast('No se pudo completar el borrado: '+(err?.message||err)); return false; }
}
window.deleteMyAccountAndData = deleteMyAccountAndData;
