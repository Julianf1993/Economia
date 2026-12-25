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

const SECTION_TO_TAB = { finance: null, payslips: 'payslips', debts: 'debts', savings: 'savings', loans: 'simulator', calendar: 'calendar' };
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
    && cloudState.householdOwnerUid === cloudState.user.uid
    && householdCode === getMembershipHouseholdCode());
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
// v179: publicar resumen/vistas solo tras la primera carga del alcance.
let householdFirstLoadScope = '';
let householdFirstLoadPending = new Set();
function householdPublishScopeKey() {
  const code = getMembershipHouseholdCode();
  return code ? `households:${code}|${getShareLevelsSignature(getMembershipShareLevels())}|${cloudState.dataView}` : '';
}
function noteHouseholdFirstLoad(part) {
  if (!householdFirstLoadPending.has(part)) return;
  householdFirstLoadPending.delete(part);
  if (householdFirstLoadPending.size === 0
      && householdFirstLoadScope === householdPublishScopeKey()
      && typeof scheduleHouseholdSummaryPublish === 'function') {
    scheduleHouseholdSummaryPublish(true);
  }
}
// v179: un snapshot repinta sin mover el scroll de la pestaña.
function withScrollPreserved(fn) {
  const y = window.scrollY || document.documentElement.scrollTop || 0;
  const out = fn();
  if (y > 0 && Math.abs((window.scrollY || 0) - y) > 1
      && !document.body.classList.contains('app-lock-active')
      && !document.body.classList.contains('app-gated')) {
    window.scrollTo({ top: y, left: 0, behavior: 'auto' });
  }
  return out;
}
function scheduleHouseholdListenerRetry(user, membershipCode) {
  if (!user || !membershipCode || householdListenerRetryCount >= 6) return;
  householdListenerRetryCount += 1;
  clearTimeout(householdListenerRetryTimer);
  const delay = Math.min(30000, 2000 * Math.pow(2, householdListenerRetryCount - 1));
  householdListenerRetryTimer = setTimeout(() => {
    householdListenerRetryTimer = null;
    if (cloudState.user && cloudState.user.uid === user.uid
        && getMembershipHouseholdCode() === membershipCode) {
      attachDataListeners(user, cloudState.householdCode,
        'update_shared_sections', cloudState.sharedSections);
    }
  }, delay);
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
  const lvSig = view === 'own' ? 'own' : getShareLevelsSignature(getMembershipShareLevels());
  return `${getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId)}_${dataViewScopeKey(view, membershipCode).replace(/[^A-Za-z0-9_-]/g, '_')}_${lvSig}`;
}
function clearScopeCaches(userId, membershipCode) {
  if (!userId) return;
  try {
    const prefix = getUserStorageKey(KEYS.SCOPE_CACHE_LOCAL, userId);
    Object.keys(localStorage).filter(k => k.startsWith(prefix)).forEach(k => localStorage.removeItem(k));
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
      loanSimulations: clone(loanSimulations || []),
      calendarState: (view !== 'own' && getMembershipShareLevels().calendar === 'summary')
        ? null : clone(calendarState || null),
      latestFinanceSaveRev, syncedFinanceSaveRev,
      latestBaseSaveRev, syncedBaseSaveRev,
      financeCloudErrorPermanent, lastFinanceCloudErrorAt
    }));
    return true;
  } catch (_) { return false; }
}
function pruneOldSharedScopeCaches(userId, membershipCode) {
  if (!userId || !membershipCode) return;
  try {
    // v179: la clave real es _household_<CODE>_<sig> (antes se buscaba
    // _shared_ y nunca podaba). Conservar firma vigente + vista Propio.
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
    const parsed = JSON.parse(localStorage.getItem(scopeCacheStorageKey(userId, view, membershipCode)) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) { return null; }
}
function restoreScopeState(view, membershipCode) {
  const shared = getMembershipSharedSections();
  const lv = getMembershipShareLevels();
  const cache = readScopeCache(view, membershipCode);
  if (shared.finance) {
    financeState = cache && cache.financeState
      ? normalizeFinanceState(cache.financeState)
      : originalFinanceState();
    try {
      if (cache && cache.baseRaw) localStorage.setItem(KEYS.BASE, cache.baseRaw);
      else localStorage.removeItem(KEYS.BASE);
    } catch (_) {}
    ensureSalaryProfilesInitialized();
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
    ensureSalaryProfilesInitialized();
    const primary = salaryProfiles.find(x => x.isPrimary);
    activeSalaryProfileId = (cache && cache.activeSalaryProfileId
      && salaryProfiles.some(x => x.id === cache.activeSalaryProfileId))
      ? cache.activeSalaryProfileId
      : (primary ? primary.id : activeSalaryProfileId);
    saveSalaryProfilesLocal();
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
    payslips = ((view !== 'own' && lv.payslips === 'summary') || !cache || !Array.isArray(cache.payslips)) ? [] : cache.payslips;
    payslipBreakdowns = (view !== 'own' && lv.payslips === 'summary')
      ? {}
      : (cache && cache.payslipBreakdowns && typeof cache.payslipBreakdowns === 'object'
        ? cache.payslipBreakdowns : {});
    savePayslips({ fromCloud: true });
    savePayslipBreakdowns({ fromCloud: true });
  }
  if (shared.debts) {
    debts = ((view !== 'own' && lv.debts === 'summary') || !cache || !Array.isArray(cache.debts)) ? [] : cache.debts.map(normalizeDebt);
    saveDebts({ fromCloud: true });
  }
  if (shared.savings) {
    savingsGoals = ((view !== 'own' && lv.savings === 'summary') || !cache || !Array.isArray(cache.savingsGoals))
      ? [] : cache.savingsGoals.map(normalizeSavingsGoal);
    saveSavingsGoals({ fromCloud: true });
  }
  if (shared.loans) {
    loanSimulations = ((view !== 'own' && lv.simulator === 'summary') || !cache || !Array.isArray(cache.loanSimulations))
      ? [] : cache.loanSimulations.map(normalizeLoanSimulation).filter(Boolean);
    saveLoanSimulations({ fromCloud: true });
  }
  if (lv.calendar !== 'none' || view === 'own') {
    if (view !== 'own' && lv.calendar === 'summary') {
      // v179: solo-total no restaura días/notas desde la caché.
      calendarState = defaultCalendarState();
    } else if (cache && cache.calendarState) {
      calendarState = normalizeCalendarState(cache.calendarState);
    } else if (view === 'own') {
      try {
        const rawCal = localStorage.getItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid));
        if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
      } catch (_) {}
    } else if (lv.calendar !== 'none') {
      calendarState = defaultCalendarState();
    }
    // v178: en Compartido no pisar la clave del calendario propio.
    if (view === 'own' || lv.calendar === 'none'
        || (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown())) {
      try { localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), JSON.stringify(calendarState)); } catch (_) {}
    }
  }
  undoHistory = [];
  pendingTypingSnapshot = null;
  lastDebtActionUndo = null;
  lastSavingsUndo = null;
  if (typeof updateUndoButton === 'function') updateUndoButton();
  return Boolean(cache);
}
/* v178: al bajar una pestaña a "No compartir" en vivo, lo que se veía
   del hogar tiene que salir de pantalla y volver lo propio (caché de
   vista Propio) o vacío. Sin esto el detalle compartido quedaba en
   memoria y podía mezclarse con lo propio. */
function resetDroppedSharedSections(prevLevels, nextLevels, membershipCode) {
  const own = readScopeCache('own', membershipCode);
  const financeWasShared = prevLevels.salary !== 'none' || prevLevels.budget !== 'none';
  const financeNowShared = nextLevels.salary !== 'none' || nextLevels.budget !== 'none';
  if (financeWasShared && !financeNowShared) {
    financeState = own && own.financeState ? normalizeFinanceState(own.financeState) : originalFinanceState();
    try {
      if (own && own.baseRaw) localStorage.setItem(KEYS.BASE, own.baseRaw);
      else localStorage.removeItem(KEYS.BASE);
    } catch (_) {}
    ensureSalaryProfilesInitialized();
    const primaryIdx = salaryProfiles.findIndex(x => x.isPrimary);
    if (primaryIdx >= 0) {
      salaryProfiles[primaryIdx] = own && own.primarySalary
        ? normalizeSalaryProfile({ ...own.primarySalary, isPrimary: true }, 0)
        : { ...salaryProfiles[primaryIdx], ...createEmptySalarySlice(), isPrimary: true, updatedAt: Date.now() };
    }
    ensureSalaryProfilesInitialized();
    saveSalaryProfilesLocal();
    saveLocalFinanceState();
  }
  if (prevLevels.payslips !== 'none' && nextLevels.payslips === 'none') {
    payslips = own && Array.isArray(own.payslips) ? own.payslips : [];
    payslipBreakdowns = own && own.payslipBreakdowns && typeof own.payslipBreakdowns === 'object' ? own.payslipBreakdowns : {};
    savePayslips({ fromCloud: true }); savePayslipBreakdowns({ fromCloud: true });
  }
  if (prevLevels.debts !== 'none' && nextLevels.debts === 'none') {
    debts = own && Array.isArray(own.debts) ? own.debts.map(normalizeDebt) : [];
    saveDebts({ fromCloud: true });
  }
  if (prevLevels.savings !== 'none' && nextLevels.savings === 'none') {
    savingsGoals = own && Array.isArray(own.savingsGoals) ? own.savingsGoals.map(normalizeSavingsGoal) : [];
    saveSavingsGoals({ fromCloud: true });
  }
  if (prevLevels.simulator !== 'none' && nextLevels.simulator === 'none') {
    loanSimulations = own && Array.isArray(own.loanSimulations)
      ? own.loanSimulations.map(normalizeLoanSimulation).filter(Boolean) : [];
    saveLoanSimulations({ fromCloud: true });
  }
  if (prevLevels.calendar !== 'none' && nextLevels.calendar === 'none') {
    calendarState = own && own.calendarState ? normalizeCalendarState(own.calendarState) : defaultCalendarState();
    try { localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), JSON.stringify(calendarState)); } catch (_) {}
  }
}
function leaveHouseholdToIndividual(userId, membershipCode, message) {
  if (message) showToast(message);
  if (membershipCode) setHouseholdOptOut(userId, membershipCode);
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
  const show = Boolean(cloudState.user && membership && cloudState.householdMetaExists
    && cloudState.householdOwnerUid !== cloudState.user.uid);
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

function saveFinanceState(immediateCloud = false) {
  const savedLocal = saveLocalFinanceState();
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

const PENDING_COLLECTIONS = ['payslips', 'debts', 'loans', 'savings'];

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
  const empty = { payslips: {}, debts: {}, loans: {}, savings: {} };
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
    const clean = { payslips: {}, debts: {}, loans: {}, savings: {} };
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

function saveLoanSimulations(options = {}) {
  return persistCollectionLocal('loans', loanSimulations, KEYS.LOANS, KEYS.GUEST_LOANS,
    'Error guardando simulaciones de préstamo localmente:', options);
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
}

function saveTaxRules() {
  try { localStorage.setItem(KEYS.IRPF_RULES, JSON.stringify(taxRules)); } catch (_) {}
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
    homeWidgetLayout: (() => { const allowed=['calendar','fx','hero','debts','savings','upcoming','chart-donut','chart-income-budget','chart-net-history','chart-free-months','chart-category-compare','chart-savings-goals','chart-debts-compare','chart-payslip-gross-net','chart-budget-months']; const raw=Array.isArray(src.homeWidgetLayout)?src.homeWidgetLayout:[]; return [...new Set(raw.filter(k=>allowed.includes(k)))].slice(0, allowed.length); })(),
    homeWidgetVisibility: (() => { const out={}; ['calendar','fx','hero','debts','savings','upcoming','chart-donut','chart-income-budget','chart-net-history','chart-free-months','chart-category-compare','chart-savings-goals','chart-debts-compare','chart-payslip-gross-net','chart-budget-months'].forEach(k=>{ if(src.homeWidgetVisibility && k in src.homeWidgetVisibility) out[k]=src.homeWidgetVisibility[k] !== false; }); return out; })(),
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
      if (entry.tagIds.length > 0 || entry.color || entry.note) {
        safeDays[k] = entry;
      }
    }
  });
  return { tags: safeTags, days: safeDays };
}

function hasPendingAppearanceSync(userId) {
  return readPendingDocSyncRev(KEYS.APPEARANCE_PENDING, userId) > 0;
}

function hasPendingCalendarSync(userId) {
  return readPendingDocSyncRev(KEYS.CALENDAR_PENDING, userId) > 0;
}

async function runFirestoreWithTimeout(opName, docPath, fn, timeoutMs = 10000) {
  const opId = `op_${++syncDiagSeq}_${Date.now()}`;
  const startTs = Date.now();
  console.log(`[SyncDiag] START ${opName} @ ${docPath} [opId: ${opId}]`);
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
    console.log(`[SyncDiag] SUCCESS ${opName} @ ${docPath} in ${elapsed}ms`);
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
  const queueEntry = readCalendarPendingQueue(userId)[0] || null;
  const payload = queueEntry ? queueEntry.payload : sanitizeCalendarForCloud(calendarState);
  const revAtStart = queueEntry ? (Number(queueEntry.rev) || 1)
    : Math.max(latestCalendarSaveRev, readPendingDocSyncRev(KEYS.CALENDAR_PENDING, userId), 1);
  latestCalendarSaveRev = Math.max(latestCalendarSaveRev, revAtStart);
  markPendingDocSync(KEYS.CALENDAR_PENDING, userId, revAtStart);
  calendarCloudInFlight = true;
  try {
    // v177: calendario compartido en detalle.
    const hhCode = queueEntry?.code || getMembershipHouseholdCode();
    const calLevel = getMembershipShareLevels().calendar;
    const inSharedView = queueEntry ? queueEntry.scope === 'household'
      : Boolean(hhCode && cloudState.dataView !== 'own' && calLevel !== 'none');
    if (inSharedView && !isHouseholdOwnerScope(hhCode)) {
      if (calLevel === 'detail' && cloudState.householdRole === 'editor') {
        await fns.setDoc(fns.doc(fb.db, 'households', hhCode, 'calendar', 'main'), {
          userId, tags: payload.tags, days: payload.days, updatedAt: fns.serverTimestamp()
        }, { merge: true });
      }
      // solo-ver / solo-total: nunca escribir el calendario del hogar
      // ni pisar el propio con el compartido.
      if (queueEntry) writeCalendarPendingQueue(userId,
        readCalendarPendingQueue(userId).filter(e => e.rev !== queueEntry.rev));
      syncedCalendarSaveRev = Math.max(syncedCalendarSaveRev, revAtStart);
      clearPendingDocSync(KEYS.CALENDAR_PENDING, userId, revAtStart);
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
        createdAt: fns.serverTimestamp(),
        updatedAt: fns.serverTimestamp()
      });
      calendarCloudExists = true;
    }
    // v179: titular con calendario en «no compartir» no lo publica
    // en el hogar (antes viajaba igual y pisaba lo propio al volver).
    if (hhCode && isHouseholdOwnerScope(hhCode)
        && normalizeShareLevels(cloudState.householdShareLevels).calendar !== 'none') {
      await fns.setDoc(fns.doc(fb.db, 'households', hhCode, 'calendar', 'main'), {
        userId, tags: payload.tags, days: payload.days, updatedAt: fns.serverTimestamp()
      }, { merge: true }).catch(err => console.warn('Calendario del hogar no publicado:', err?.code || err));
    }
    if (queueEntry) writeCalendarPendingQueue(userId,
      readCalendarPendingQueue(userId).filter(e => e.rev !== queueEntry.rev));
    syncedCalendarSaveRev = Math.max(syncedCalendarSaveRev, revAtStart);
    clearPendingDocSync(KEYS.CALENDAR_PENDING, userId, revAtStart);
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
    if (!calendarCloudErrorAt && (calendarCloudQueued || latestCalendarSaveRev > syncedCalendarSaveRev)) {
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
    code: sharedEditor ? hhCode : '',
    payload: sanitizeCalendarForCloud(calendarState),
    rev: latestCalendarSaveRev
  };
  const queue = readCalendarPendingQueue(userId).filter(e => e.scope !== entry.scope);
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
      localStorage.removeItem(KEYS.GUEST_LOANS);
      localStorage.removeItem(KEYS.GUEST_CALENDAR);
      localStorage.removeItem(KEYS.GUEST_SALARY_PROFILES);
    } catch (_) {}
    loanDraftState = {
      isComparing: false,
      offerA: { amount: 0, termMonths: 12, tinPct: 0, feeType: 'pct', feeValue: 0 },
      offerB: { amount: 0, termMonths: 12, tinPct: 0, feeType: 'pct', feeValue: 0 },
      activeAmortOffer: 'A',
      amortExpanded: false,
      rawA: { amount: '', termMonths: '12', tinPct: '', feeValue: '' },
      rawB: { amount: '', termMonths: '12', tinPct: '', feeValue: '' }
    };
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
    const rawLoans = localStorage.getItem(KEYS.GUEST_LOANS);
    if (rawLoans) {
      const arr = JSON.parse(rawLoans);
      loanSimulations = Array.isArray(arr) ? arr.map(normalizeLoanSimulation).filter(Boolean) : [];
    } else {
      loanSimulations = [];
    }
  } catch (_) { loanSimulations = []; }

  try {
    const rawCal = localStorage.getItem(KEYS.GUEST_CALENDAR);
    if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
    else calendarState = defaultCalendarState();
  } catch (_) { calendarState = defaultCalendarState(); }

  purgeSettledDebts(false);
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
  const uLoans = getUserStorageKey(KEYS.LOANS, user.uid);
  const uCalendar = getUserStorageKey(KEYS.CALENDAR, user.uid);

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
    const rawLoans = localStorage.getItem(uLoans) || localStorage.getItem(KEYS.LOANS);
    if (rawLoans) {
      const arr = JSON.parse(rawLoans);
      if (Array.isArray(arr)) loanSimulations = arr.map(normalizeLoanSimulation).filter(Boolean);
    } else {
      loanSimulations = [];
    }
  } catch (_) { loanSimulations = []; }

  try {
    const rawCal = localStorage.getItem(uCalendar) || localStorage.getItem(KEYS.CALENDAR);
    if (rawCal) calendarState = normalizeCalendarState(JSON.parse(rawCal));
    else calendarState = defaultCalendarState();
  } catch (_) { calendarState = defaultCalendarState(); }

  purgeSettledDebts(false);
  loadSalaryProfilesFromStorage(false);
  latestFinanceSaveRev = Math.max(latestFinanceSaveRev, maxPendingFinanceRev(user.uid, 'current'));
  // v179: el pendiente persistido por alcance manda; rev>synced de otro
  // alcance no debe disparar subida del estado local al hogar.
  syncedFinanceSaveRev = latestFinanceSaveRev;
  latestBaseSaveRev = Math.max(latestBaseSaveRev, maxPendingFinanceRev(user.uid, 'base'));
  syncedBaseSaveRev = latestBaseSaveRev;
  latestCalendarSaveRev = Math.max(latestCalendarSaveRev, readPendingDocSyncRev(KEYS.CALENDAR_PENDING, user.uid));
  syncedCalendarSaveRev = 0;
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
    if (Array.isArray(c.subItems) && c.subItems.length > 0) {
      out.subItems = c.subItems.slice(0, 40).map((s, sIdx) => ({
        id: clipUtf8(s?.id || `${out.id}_sub_${sIdx}`, 80),
        name: clipUtf8(s?.name ?? `Subítem ${sIdx + 1}`, 60),
        values: safeMonths.map((_, mIdx) => clamp(round2(Number(s?.values?.[mIdx] ?? 0)), 0, 1e6))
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
      if (Array.isArray(cat.subItems) && Array.isArray(localCat.subItems)) {
        cat.subItems.forEach((sub, sIdx) => {
          if (!rawCat.subItems?.[sIdx]?.id && localCat.subItems[sIdx]?.id) sub.id = localCat.subItems[sIdx].id;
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
  const cappedTagCounts = {};
  Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 50)
    .forEach(([name, count]) => { cappedTagCounts[name] = Math.round(count); });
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
    simulator: { count: (loanSimulations || []).length }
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
  if (!canPublishHouseholdSummary()) return;
  clearTimeout(householdSummaryPublishTimer);
  householdSummaryPublishTimer = setTimeout(() => {
    householdSummaryPublishTimer = null;
    publishHouseholdSummaryAndViews().catch(err =>
      console.warn('No se pudo publicar el resumen del hogar:', err?.code || err));
  }, immediate ? 60 : 700);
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
    if (isOwner) batch.delete(fns.doc(fb.db, 'households', code, 'summaries', 'current'));
    const sharedLevels = normalizeShareLevels(cloudState.householdShareLevels);
    SHAREABLE_TABS.forEach(t => {
      // v179: pestaña en «no compartir» no publica ni su total.
      if ((isOwner && sharedLevels[t.key] !== 'none') || myLevels[t.key] === 'detail') {
        batch.set(fns.doc(fb.db, 'households', code, 'summaries', t.key),
          { data: summary[t.key], updatedAt: fns.serverTimestamp(), updatedBy: userId });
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
            etiquetaAdicional: 'Adicional', conceptoAdicional: sl === 'summary' ? docPayload.salary.conceptoAdicional : 0,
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

function householdOptOutKey(userId) { return `economia_household_optout_${userId}`; }
function readHouseholdOptOut(userId) {
  try { return localStorage.getItem(householdOptOutKey(userId)) || ''; } catch (_) { return ''; }
}
function setHouseholdOptOut(userId, code) {
  try {
    if (code) localStorage.setItem(householdOptOutKey(userId), code);
    else localStorage.removeItem(householdOptOutKey(userId));
  } catch (_) {}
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
  const optOutCode = includeOptOut ? '' : readHouseholdOptOut(user.uid);
  const checked = new Set();
  const checkCandidates = async () => {
  for (const cand of candidates) {
    if (checked.has(cand.code)) continue;
    checked.add(cand.code);
    if (optOutCode && cand.code === optOutCode && cand.source !== 'esta sesión') {
      diag.code = cand.code; diag.source = cand.source;
      diag.status = 'salió en esta cuenta';
      continue;
    }
    try {
      const memSnap = await fns.getDoc(fns.doc(fb.db, 'households', cand.code, 'members', user.uid));
      if (!memSnap.exists()) { diag.status = `sin membresía en ${cand.code}`; continue; }
      const md = memSnap.data() || {};
      diag.code = cand.code; diag.source = cand.source;
      diag.role = md.role || cand.role || '';
      diag.sections = normalizeSharedSections(md.sections || cand.sections);
      diag.status = md.status === 'active' ? 'miembro activo' : `membresía ${md.status || 'inactiva'}`;
      if (md.status === 'active') {
        diag.error = '';
        // Autocuración: dejar el índice de cuenta escrito para que el
        // próximo descubrimiento no dependa de collectionGroup. Solo si
        // el índice falló o el dato vino de otra vía, para no escribir
        // en cada apertura del modal.
        if (softError || cand.source !== 'índice de cuenta') {
          writeHouseholdIndex(user.uid, cand.code, diag.sections,
            normalizeShareLevels(md.shareLevels, md.sections));
        }
        return true;
      }
    } catch (err) {
      diag.code = cand.code; diag.source = cand.source;
      diag.status = 'no se pudo comprobar';
      diag.error = err?.code || String(err?.message || err);
    }
  }
  return false;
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
  // v177: salir del hogar es una decisión; el descubrimiento automático
  // no debe volver a meter a la persona. Solo el botón manual (force).
  if (!force && user && readHouseholdOptOut(user.uid)) return false;
  if (!fb.ready || !fb.db || !user || householdRecoveryInFlight) return false;
  if (getMembershipHouseholdCode()) return false;
  let pointer = readHouseholdPointer(user.uid);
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
    if (!memberSnap.exists() || memberSnap.data()?.status !== 'active') {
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
    const n = countSharedSections(getMembershipSharedSections());
    chip.classList.add('is-active');
    lbl.textContent = `Hogar activo · ${n}/${SHAREABLE_SECTIONS.length}`;
    chip.title = `Espacio Compartido activo (${membership}, ${n}/${SHAREABLE_SECTIONS.length} secciones compartidas) · Pulsa para gestionar`;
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
    const sharedCount = membershipCode ? countSharedSections(getMembershipSharedSections()) : 0;
    const sharedLabels = membershipCode
      ? SHAREABLE_SECTIONS.filter(sec => getMembershipSharedSections()[sec.key]).map(sec => sec.label)
      : [];
    if (cloudState.status === 'syncing') {
      pill.classList.add('syncing');
      label.textContent = 'Sincronizando...';
      const accountLabel = cloudState.user.email || cloudState.user.uid;
      pill.title = isShared
        ? `Sincronizando con Espacio Compartido (${membershipCode})...`
        : `Sincronizando tus datos propios (${accountLabel})...`;
    } else if (cloudState.status === 'error') {
      pill.classList.add('error');
      label.textContent = 'Error nube';
      pill.title = cloudState.error || 'Error de sincronización';
    } else if (cloudState.status === 'local' && (!fb.ready || !fb.db)) {
      label.textContent = 'Sin conexión';
      pill.title = `Sesión iniciada (${cloudState.user.email || cloudState.user.uid}), sin conexión con la nube. Guardado localmente.`;
    } else {
      pill.classList.add('synced');
      if (ownView) {
        label.textContent = 'Propio';
        pill.title = `Viendo tus datos propios · Hogar ${membershipCode} oculto`;
      } else if (!isShared) {
        label.textContent = 'Nube activa';
        pill.title = `Sincronizado con Cloud Firestore (${cloudState.user.email || cloudState.user.uid})`;
      } else if (sharedCount === SHAREABLE_SECTIONS.length) {
        label.textContent = 'Compartido';
        pill.title = `Sincronizando todas las secciones en Espacio Compartido: ${membershipCode}`;
      } else {
        label.textContent = `Hogar (${sharedCount}/${SHAREABLE_SECTIONS.length})`;
        pill.title = sharedCount > 0
          ? `Hogar ${membershipCode} · Compartiendo: ${sharedLabels.join(', ')}`
          : `Hogar ${membershipCode} · Sin secciones compartidas (todo individual)`;
      }
    }

    if (subtitle) {
      const viewerTag = (isShared && cloudState.householdMetaExists && cloudState.householdOwnerUid !== cloudState.user.uid && cloudState.householdRole === 'viewer')
        ? ' · Solo ver'
        : '';
      subtitle.textContent = ownView
        ? `Datos propios · Hogar ${membershipCode} oculto`
        : isShared
          ? `Espacio Compartido · ${membershipCode} (${sharedCount}/${SHAREABLE_SECTIONS.length})${viewerTag}`
          : `Sincronizado con tu cuenta Google`;
    }

    if (householdBtn && householdLbl) {
      householdBtn.classList.toggle('active', Boolean(membershipCode));
      householdLbl.textContent = membershipCode
        ? `Hogar · ${membershipCode}${ownView ? ' (oculto)' : ''}` : 'Hogar';
      householdBtn.title = membershipCode
        ? `Espacio Compartido (${membershipCode}, ${sharedCount}/${SHAREABLE_SECTIONS.length} compartidas)${ownView ? ' · viendo lo propio' : ''} · Pulsa para gestionar`
        : 'Activar o unirse a un Espacio Compartido / Hogar';
    }

    const displayName = cloudState.user.displayName || cloudState.user.email || 'Cuenta Google';
    const initial = (displayName.trim()[0] || 'U').toUpperCase();
    const avatarHtml = cloudState.user.photoURL
      ? `<img src="${esc(cloudState.user.photoURL)}" alt="${esc(displayName)}" referrerpolicy="no-referrer" />`
      : esc(initial);
    const hasPendingSync = Boolean(
      cloudState.status === 'syncing' ||
      !fb.ready ||
      !fb.db ||
      hasPendingAppearanceSync(cloudState.user.uid) ||
      hasPendingCalendarSync(cloudState.user.uid) ||
      hasPendingFinanceSyncForScope(cloudState.user.uid, cloudState.householdCode) ||
      hasAnyPendingCollectionOps(cloudState.user.uid, cloudState.householdCode)
    );
    const syncStateLine = cloudState.status === 'error'
      ? 'Error al sincronizar'
      : cloudState.status === 'syncing'
        ? 'Sincronizando...'
        : (!fb.ready || !fb.db)
          ? 'Sin conexión (local)'
          : hasPendingSync
            ? 'Pendiente de sincronizar...'
            : (ownView ? 'Datos propios · hogar oculto' : isShared ? `Compartido (${sharedCount}/${SHAREABLE_SECTIONS.length})` : 'Sincronizado con la nube');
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

  // Protect existing households and automatically secure newly created ones
  if (cleanCode && cleanCode !== getMembershipHouseholdCode()) {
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
          // v178: entrar con código a un hogar ajeno donde ya sos
          // miembro: manda tu membresía, no el borrador del modal.
          const member = memberSnap.data() || {};
          nextLevels = normalizeShareLevels(member.shareLevels, member.sections);
          nextShared = shareLevelsToSections(nextLevels);
        } else if (options.applyShareLevelsToMeta) {
          // v178: cambiar a otro código propio aplica los niveles
          // elegidos a la meta y al documento del titular.
          const metaLevels = normalizeShareLevels(cloudState.householdShareLevels);
          const batch = fns.writeBatch(fb.db);
          batch.update(metaRef, {
            shareLevels: metaLevels,
            sections: shareLevelsToSections(metaLevels),
            updatedAt: fns.serverTimestamp()
          });
          batch.set(fns.doc(fb.db, 'households', cleanCode, 'members', userId), {
            sections: shareLevelsToSections(metaLevels),
            shareLevels: metaLevels,
            accessCustomized: false,
            ...(typeof fns.deleteField === 'function'
              ? { accessCeilingLevels: fns.deleteField() } : {}),
            updatedAt: fns.serverTimestamp()
          }, { merge: true });
          await batch.commit();
        }
      } else {
        // v179: sin meta, si ya hay membresía propia no titular el
        // hogar existe: no reclamarlo. Las reglas además bloquean
        // reclamar si hay datos y no sos el titular legado.
        const ownMemberSnap = await fns.getDoc(
          fns.doc(fb.db, 'households', cleanCode, 'members', userId));
        if (ownMemberSnap.exists() && ownMemberSnap.data()?.role !== 'owner') {
          throw new Error('Este espacio compartido está protegido. Pide un enlace de invitación o código QR al titular.');
        }
        const batch = fns.writeBatch(fb.db);
        const ownerLabel = typeof getOwnerDisplayLabel === 'function' ? getOwnerDisplayLabel(cloudState.user) : 'Titular';
        batch.set(metaRef, {
          ownerUid: userId,
          ownerLabel,
          shareLevels: normalizeShareLevels(cloudState.householdShareLevels),
          sections: shareLevelsToSections(cloudState.householdShareLevels),
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        batch.set(fns.doc(fb.db, 'households', cleanCode, 'members', userId), {
          userId,
          displayName: ownerLabel,
          email: String(cloudState.user.email || '').slice(0, 120),
          role: 'owner',
          sections: shareLevelsToSections(cloudState.householdShareLevels),
          shareLevels: normalizeShareLevels(cloudState.householdShareLevels),
          inviteToken: '',
          status: 'active',
          joinedAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        await batch.commit();
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = userId;
        cloudState.householdRole = 'owner';
      }
    } catch (err) {
      if (err?.code === 'permission-denied') {
        throw new Error('Este espacio compartido está protegido. Necesitas aceptar un enlace de invitación o código QR para entrar.');
      }
      throw err;
    }
  }

  const settingsRef = fns.doc(fb.db, 'users', userId, 'profile', 'settings');
  const snap = await fns.getDoc(settingsRef);
  const existing = snap.exists() ? (snap.data() || {}) : {};
  // v172: documentos legados sin userId/createdAt hacían fallar el update
  // contra las reglas (createdAt == existing.createdAt con campo ausente)
  // y el hogar nunca quedaba guardado. Completar solo lo que falta.
  const payload = {
    userId,
    householdCode: cleanCode,
    sharedSections: nextShared,
    shareLevels: nextLevels,
    updatedAt: fns.serverTimestamp()
  };
  if (!existing.createdAt) payload.createdAt = fns.serverTimestamp();
  await fns.setDoc(settingsRef, payload, { merge: true });
  if (cleanCode) {
    setHouseholdOptOut(userId, '');
    rememberHouseholdPointer(userId, cleanCode, nextShared, nextLevels);
  } else clearHouseholdPointer(userId);
  writeHouseholdIndex(userId, cleanCode, nextShared, nextLevels);
  return { code: cleanCode, sharedSections: nextShared, shareLevels: nextLevels };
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
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Espacio Compartido / Hogar" style="max-width:480px;max-height:90vh;overflow-y:auto;overscroll-behavior:contain">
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
        </div>
        ` : ''}

        <div id="household-modal-err" class="alert-box alert-error hidden"></div>

        <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap;position:sticky;bottom:0;background:var(--bg-card);padding-top:8px;z-index:2">
          ${activeCode
            ? `<button class="btn" id="btn-leave-household" type="button" style="min-height:48px;color:var(--rose);border-color:color-mix(in srgb, var(--rose) 35%, transparent)">Salir del espacio compartido</button>`
            : `<span></span>`}
          <div style="display:flex;gap:8px">
            <button class="btn btn-ghost" id="m-cancel" type="button" style="min-height:48px">Cancelar</button>
            <button class="btn btn-primary" id="btn-activate-household" type="button" style="min-height:48px">${activeCode ? 'Guardar cambios' : 'Activar Hogar'}</button>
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
    if (activateBtn && isOwnerView) activateBtn.textContent = getPrimaryLabel();
  };

  syncShareUi();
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
      if (activateBtn) activateBtn.textContent = getPrimaryLabel();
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
    const secLabels = diag.sections
      ? SHAREABLE_SECTIONS.filter(sec => diag.sections[sec.key]).map(sec => sec.label).join(', ') || 'ninguna'
      : '—';
    diagBody.innerHTML =
      `Código detectado: ${diag.code ? esc(diag.code) : 'ninguno'}${diag.source ? ` (${esc(diag.source)})` : ''}<br>` +
      `Estado de membresía: ${esc(diag.status)}${diag.role ? ` · rol ${esc(diag.role)}` : ''}<br>` +
      `Secciones de la membresía: ${esc(secLabels)}` +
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
      showModalErr(diag.code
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
      try {
        if (code === activeCode && typeof applyHouseholdShareLevelsLive === 'function') {
          // v177: edición en vivo para todos los miembros e invitaciones.
          const res = await applyHouseholdShareLevelsLive(nextLevels);
          closeModal();
          showToast(`Guardado en vivo · ${sharedCount} de ${SHAREABLE_TABS.length} pestañas · aplicado a ${res.membersUpdated} persona${res.membersUpdated === 1 ? '' : 's'}`);
          return;
        }
        cloudState.pendingTransitionMode = 'switch_to_household';
        rememberDataView(cloudState.user.uid, 'shared', code);
        cloudState.householdShareLevels = nextLevels;
        await saveUserHouseholdCode(code,
          shareLevelsToSections(detailShareLevels()), detailShareLevels(),
          { applyShareLevelsToMeta: true });
        closeModal();
        showToast(`Espacio Compartido ${code} activado (${sharedCount}/${SHAREABLE_TABS.length} pestañas compartidas)`);
      } catch (err) {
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
          const deniedSnap = { exists: () => false, data: () => ({}) };
          const [metaSnap, memberSnap] = await Promise.all([
            fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'meta', 'config')).catch(() => deniedSnap),
            fb.fns.getDoc(fb.fns.doc(fb.db, 'households', activeCode, 'members', cloudState.user.uid)).catch(() => deniedSnap)
          ]);
          iAmOwner = metaSnap.exists()
            ? metaSnap.data()?.ownerUid === cloudState.user.uid
            : (memberSnap.exists() && memberSnap.data()?.role === 'owner'
              && memberSnap.data()?.status === 'active');
          if (metaSnap.exists()) {
            cloudState.householdMetaExists = true;
            cloudState.householdOwnerUid = metaSnap.data()?.ownerUid || '';
          }
        }
        if (!iAmOwner && fb.ready && fb.db) {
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
  try {
    cloudState.status = 'syncing';
    cloudState.error = '';
    renderAuthAndSyncUI();
    suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 2500);
    const docRef = fns.doc(fb.db, ...scopeSegs, 'financeConfigs', configId);
    const docPath = [...scopeSegs, 'financeConfigs', configId].join('/');
    let writePayload = null;
    const canAssumeExists = scopeOverride === null && (
      (configId === 'current' && cloudState.currentExists === true) ||
      (configId === 'base' && cloudState.baseExists === true)
    );

    if (canAssumeExists) {
      try {
        writeOp = 'update';
        writePayload = buildFirestoreFinanceDoc(userId, state, false);
        console.log('[DIAGNÓSTICO SYNC FIRESTORE - INTENTO]', { path: docPath, op: writeOp, keys: Object.keys(writePayload || {}) });
        await fns.updateDoc(docRef, writePayload);
      } catch (updateErr) {
        const code = String(updateErr?.code || '');
        const msg = String(updateErr?.message || '').toLowerCase();
        if (code === 'not-found' || msg.includes('no document to update')) {
          writeOp = 'create';
          writePayload = buildFirestoreFinanceDoc(userId, state, true);
          console.log('[DIAGNÓSTICO SYNC FIRESTORE - REINTENTO CREATE]', { path: docPath, op: writeOp, keys: Object.keys(writePayload || {}) });
          await fns.setDoc(docRef, writePayload);
        } else {
          throw updateErr;
        }
      }
    } else {
      const existingSnap = await fns.getDoc(docRef);
      const isCreate = !existingSnap.exists();
      writeOp = isCreate ? 'create' : 'update';
      writePayload = buildFirestoreFinanceDoc(userId, state, isCreate);
      console.log('[DIAGNÓSTICO SYNC FIRESTORE - INTENTO]', { path: docPath, op: writeOp, keys: Object.keys(writePayload || {}) });
      suppressCloudPushUntil = Math.max(suppressCloudPushUntil, Date.now() + 2500);
      if (isCreate) {
        await fns.setDoc(docRef, writePayload);
      } else {
        await fns.updateDoc(docRef, writePayload);
      }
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

async function flushCurrentFinanceToCloud() {
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  if (cloudState.user && isFinanceReadOnlyScope()) {
    clearReadOnlyFinancePending(cloudState.user.uid, cloudState.householdCode, cloudState.sharedSections);
    return true;
  }
  if (!fb.ready || !cloudState.user || !fb.db) return false;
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
      if (!pending) break;
      const revToClear = Math.max(revAtStart, pending?.rev || 0, 1);
      latestFinanceSaveRev = Math.max(latestFinanceSaveRev, revToClear);
      const snapshot = clone(financeState);
      ok = await saveConfigToCloud('current', snapshot, flushHousehold, revToClear, flushShared);
      if (!ok) break;
      if (cloudState.householdCode !== flushHousehold) break;
    } while (currentCloudWriteQueued || latestFinanceSaveRev > syncedFinanceSaveRev);
  } finally {
    currentCloudWriteInFlight = false;
  }
  return ok;
}

async function flushBaseFinanceToCloud() {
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
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'payslips', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'payslips', safeId));
    clearCollectionOp('payslips', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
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
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('debts', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'debts', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'debts', safeId));
    clearCollectionOp('debts', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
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
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('savings', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'savings', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'savingsGoals', safeId));
    clearCollectionOp('savings', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    console.error('Error borrando meta de ahorro en Firestore:', err);
    return false;
  }
}

function normalizeLoanOffer(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const amount = Number.isFinite(Number(src.amount)) ? clamp(round2(Number(src.amount)), 0, 1e7) : 0;
  const termRaw = Math.round(Number(src.termMonths));
  const termMonths = Number.isFinite(termRaw) && termRaw >= 1 ? clamp(termRaw, 1, 600) : 12;
  const tinPct = Number.isFinite(Number(src.tinPct)) ? clamp(round2(Number(src.tinPct)), 0, 100) : 0;
  const feeType = src.feeType === 'eur' ? 'eur' : 'pct';
  const maxFee = feeType === 'pct' ? 100 : 1e6;
  const feeValue = Number.isFinite(Number(src.feeValue)) ? clamp(round2(Number(src.feeValue)), 0, maxFee) : 0;
  return { amount, termMonths, tinPct, feeType, feeValue };
}

function normalizeLoanSimulation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 100);
  if (!name) return null;
  const id = String(raw.id || uid('loan')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `loan_${Date.now()}`;
  const isComparing = Boolean(raw.isComparing);
  const offerA = normalizeLoanOffer(raw.offerA);
  const offerB = raw.offerB && typeof raw.offerB === 'object' ? normalizeLoanOffer(raw.offerB) : null;
  const createdAtMillis = Number.isFinite(Number(raw.createdAtMillis)) ? Number(raw.createdAtMillis) : Date.now();
  const updatedAtMillis = Number.isFinite(Number(raw.updatedAtMillis)) ? Number(raw.updatedAtMillis) : createdAtMillis;
  return { id, name, offerA, offerB, isComparing, createdAtMillis, updatedAtMillis };
}

function buildLoanSimulationMutablePayload(sim) {
  const clean = normalizeLoanSimulation(sim);
  if (!clean) return null;
  return {
    name: clean.name,
    offerA: {
      amount: clean.offerA.amount,
      termMonths: Math.round(clean.offerA.termMonths),
      tinPct: clean.offerA.tinPct,
      feeType: clean.offerA.feeType,
      feeValue: clean.offerA.feeValue
    },
    offerB: clean.offerB ? {
      amount: clean.offerB.amount,
      termMonths: Math.round(clean.offerB.termMonths),
      tinPct: clean.offerB.tinPct,
      feeType: clean.offerB.feeType,
      feeValue: clean.offerB.feeValue
    } : null,
    isComparing: Boolean(clean.isComparing)
  };
}

async function saveLoanSimulationToCloud(sim, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !sim) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('loans')) return false;
  const mutable = buildLoanSimulationMutablePayload(sim);
  if (!mutable) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(sim.id || uid('loan')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `loan_${Date.now()}`;
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('loans', safeId, 'upsert', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'loans', sharedOverride);
  try {
    const docRef = fns.doc(fb.db, ...scopeSegs, 'loanSimulations', safeId);
    const known = scopeOverride === null ? loanCloudMeta[safeId] : null;
    let exists = !!known?.exists;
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
          loanCloudMeta[safeId] = { exists: true, userId: snap.data()?.userId || userId };
        }
      } else {
        await fns.setDoc(docRef, {
          userId,
          ...mutable,
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        if (scopeOverride === null) {
          loanCloudMeta[safeId] = { exists: true, userId };
        }
      }
    }
    clearCollectionOp('loans', safeId, 'upsert', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    console.error('Error guardando simulación de préstamo en Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

async function deleteLoanSimulationFromCloud(loanId, scopeOverride = null, sharedOverride = null, pendingRev = null) {
  if (!cloudState.user || !loanId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('loans')) return false;
  delete loanCloudMeta[loanId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = safeCollectionDocId(loanId);
  if (!safeId) return false;
  const queuedRev = pendingRev !== null ? pendingRev : queueCollectionOp('loans', safeId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'loans', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'loanSimulations', safeId));
    clearCollectionOp('loans', safeId, 'delete', userId, activeHousehold, sharedOverride, queuedRev);
    return true;
  } catch (err) {
    console.error('Error borrando simulación de préstamo en Firestore:', err);
    return false;
  }
}

async function flushPendingCollectionOps(col, scopeOverride = null, sharedOverride = null) {
  if (!fb.ready || !cloudState.user || !fb.db) return;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const effectiveShared = sharedOverride !== null ? sharedOverride : cloudState.sharedSections;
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
      if (getFinanceScopeKey(userId, cloudState.householdCode, col, cloudState.sharedSections)
          !== getFinanceScopeKey(userId, activeHousehold, col, effectiveShared)) return;
      attempted.add(`d:${entry.id}:${entry.rev}`);
      if (col === 'payslips') await deletePayslipFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'debts') await deleteDebtFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'savings') await deleteSavingsGoalFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
      else if (col === 'loans') await deleteLoanSimulationFromCloud(entry.id, activeHousehold, effectiveShared, entry.rev);
    }
    for (const entry of upserts) {
      if (getFinanceScopeKey(userId, cloudState.householdCode, col, cloudState.sharedSections)
          !== getFinanceScopeKey(userId, activeHousehold, col, effectiveShared)) return;
      attempted.add(`u:${entry.id}:${entry.rev}`);
      const list = col === 'payslips' ? payslips : col === 'debts' ? debts : col === 'savings' ? savingsGoals : loanSimulations;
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
      else if (col === 'loans') await saveLoanSimulationToCloud(rec, activeHousehold, effectiveShared, entry.rev);
    }
  }
}

async function flushAllPendingCloudOps(forceRetry = false) {
  if (!fb.ready || !cloudState.user || !fb.db) return;
  const userId = cloudState.user.uid;
  const activeHousehold = cloudState.householdCode;
  if (forceRetry) {
    financeCloudErrorPermanent = false;
    lastFinanceCloudErrorAt = 0;
    lastCollectionCloudErrorAt = 0;
    appearanceCloudErrorAt = 0;
    calendarCloudErrorAt = 0;
  }
  const canRetryFinance = !financeCloudErrorPermanent && (forceRetry || Date.now() - lastFinanceCloudErrorAt > 15000);
  const hasPendingFinance = hasPendingFinanceSyncForScope(userId, activeHousehold, cloudState.sharedSections, 'current');
  if (canRetryFinance && (hasPendingFinance || (forceRetry && cloudState.status === 'error'))) {
    await flushCurrentFinanceToCloud();
  }
  if (hasPendingFinanceSyncForScope(userId, activeHousehold, cloudState.sharedSections, 'base')) {
    await flushBaseFinanceToCloud();
  }
  if ((appearanceCloudTimer || hasPendingAppearanceSync(userId)) && !appearanceCloudInFlight && (forceRetry || !appearanceRetryTimer)) {
    clearTimeout(appearanceCloudTimer);
    appearanceCloudTimer = null;
    await flushAppearanceToCloud();
  }
  if ((calendarCloudTimer || hasPendingCalendarSync(userId)) && (forceRetry || Date.now() - calendarCloudErrorAt > 15000)) {
    clearTimeout(calendarCloudTimer);
    calendarCloudTimer = null;
    await flushCalendarToCloud();
  }
  // Flush any debounced debt saves right away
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
  if (collectionsFlushInFlight) return;
  if (!forceRetry && Date.now() - lastCollectionCloudErrorAt <= 15000) return;
  collectionsFlushInFlight = true;
  try {
    await flushPendingCollectionOps('payslips', activeHousehold, cloudState.sharedSections);
    await flushPendingCollectionOps('debts', activeHousehold, cloudState.sharedSections);
    await flushPendingCollectionOps('savings', activeHousehold, cloudState.sharedSections);
    await flushPendingCollectionOps('loans', activeHousehold, cloudState.sharedSections);
  } finally {
    collectionsFlushInFlight = false;
  }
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
  loanCloudMeta = {};
}

function clearCloudListeners() {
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
  clearTimeout(appearanceCloudTimer);
  appearanceCloudTimer = null;
  appearanceCloudExists = false;
  clearTimeout(calendarCloudTimer);
  calendarCloudTimer = null;
  calendarCloudExists = false;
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
    try {
      // v179: meta solo la leen titular/miembro activo; a un revocado
      // le deniega y eso no debe impedir salir limpio.
      const deniedSnap = { exists: () => false, data: () => ({}) };
      const [metaSnap, memberSnap] = await Promise.all([
        fns.getDoc(fns.doc(fb.db, 'households', membershipCode, 'meta', 'config')).catch(() => deniedSnap),
        fns.getDoc(fns.doc(fb.db, 'households', membershipCode, 'members', userId))
      ]);
      if (gen !== scopeAttachGen) return;
      if (metaSnap.exists()) {
        const md = metaSnap.data() || {};
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = md.ownerUid || '';
        if (md.shareLevels) {
          cloudState.householdShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        }
        if (md.ownerUid === userId) {
          cloudState.householdRole = 'owner';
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
          cloudState.activeScope = `households:${membershipCode}|${getShareLevelsSignature(detailShareLevels())}|shared`;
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
        cloudState.householdShareLevels = normalizeShareLevels(
          memberSnap.data().shareLevels, memberSnap.data().sections);
        await ensureHouseholdMetaAndOwner(membershipCode);
        if (gen !== scopeAttachGen) return;
        cloudState.membershipShareLevels = detailShareLevels();
        cloudState.membershipSharedSections = shareLevelsToSections(cloudState.membershipShareLevels);
        activeShared = getMembershipSharedSections();
        cloudState.sharedSections = activeShared;
        cloudState.shareLevels = getMembershipShareLevels();
      } else {
        leaveHouseholdToIndividual(userId, membershipCode, '');
        return;
      }
    } catch (err) {
      if (gen !== scopeAttachGen) return;
      console.warn('No se pudo precargar meta/membresía del hogar:', err);
      // v179 fail-closed hasta reintentar: solo ver, sin sembrar.
      cloudState.householdMetaExists = false;
      cloudState.householdOwnerUid = '';
      cloudState.householdRole = 'viewer';
      scheduleHouseholdListenerRetry(user, membershipCode);
    }
  }
  const financeSegs = getSectionScopeSegments(userId, householdCode, 'finance', activeShared);
  const payslipsSegs = getSectionScopeSegments(userId, householdCode, 'payslips', activeShared);
  const debtsSegs = getSectionScopeSegments(userId, householdCode, 'debts', activeShared);
  const loansSegs = getSectionScopeSegments(userId, householdCode, 'loans', activeShared);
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
    ...(activeLevels.simulator !== 'summary' || iAmOwner ? ['loans'] : []),
    ...(activeLevels.savings !== 'summary' || iAmOwner ? ['savings'] : []),
    ...(!calendarFirstLoadDone ? ['calendarOwn'] : []),
    ...(cloudState.dataView !== 'own' && (activeLevels.calendar === 'detail'
      || (iAmOwner && normalizeShareLevels(cloudState.householdShareLevels).calendar !== 'none'))
      ? ['hhCalendar'] : [])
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
      if (metaSnap.exists()) {
        const md = metaSnap.data() || {};
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = md.ownerUid || '';
        if (md.shareLevels) {
          cloudState.householdShareLevels = normalizeShareLevels(md.shareLevels, md.sections);
        }
        if (md.ownerUid === userId) {
          cloudState.householdRole = 'owner';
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
            cloudState.activeScope = `households:${membershipCode}|${getShareLevelsSignature(getMembershipShareLevels())}|shared`;
            attachDataListeners(user, cloudState.householdCode,
              'update_shared_sections', cloudState.sharedSections);
            if (typeof renderActiveTab === 'function') {
              withScrollPreserved(() => renderActiveTab());
            }
            return;
          }
        }
      } else {
        // v179: meta borrada en vivo. Receptor: salir (antes quedaba
        // editable). Titular: solo ver hasta recrearla.
        const wasOwner = cloudState.householdOwnerUid === userId;
        cloudState.householdMetaExists = false;
        cloudState.householdRole = 'viewer';
        if (!wasOwner) {
          leaveHouseholdToIndividual(userId, membershipCode,
            'El espacio compartido ya no existe. Volviste al modo individual.');
          return;
        }
        cloudState.householdOwnerUid = '';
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
      // Guardar la vista compartida con la firma VIEJA antes de aplicar
      // niveles nuevos; si no, la caché nueva resucita el detalle bajado.
      if (cloudState.dataView !== 'own' && cloudState.householdOwnerUid !== userId) {
        cacheCurrentScopeState('shared', membershipCode);
      }
      const iAmOwnerNow = cloudState.householdOwnerUid === userId;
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
      if (uiPrefs.activeTab === 'RESUMEN') withScrollPreserved(() => renderResumenTab());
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
    if (activeLevels.simulator === 'summary') loanSimulations = [];
  }
  const seedPayslipsSnapshot = [...payslips];
  const seedDebtsSnapshot = debts.map(d => ({ ...d }));
  const seedSavingsSnapshot = savingsGoals.map(g => ({ ...g }));
  const seedLoansSnapshot = loanSimulations.map(l => ({ ...l }));
  let shouldSeedHousehold = false;

  if (transitionMode === 'switch_to_individual' || transitionMode === 'update_shared_sections') {
    shouldSeedHousehold = false;
  } else if (transitionMode === 'switch_to_household') {
    if (isInHousehold('finance')) {
      try {
        const probeRef = fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'current');
        const probeSnap = await fns.getDoc(probeRef);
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

  const shouldSeedSection = key => {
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
  let firstLoans = true;

  const currentRef = useFilteredFinance
    ? fns.doc(fb.db, 'households', householdCode, 'financeViews', `${activeLevels.salary}_${activeLevels.budget}`)
    : fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'current');
  cloudUnsubs.push(fns.onSnapshot(currentRef, snap => {
    if (gen !== scopeAttachGen) return;
    const readOnlyFinance = isFinanceReadOnlyScope(householdCode, activeShared);
    if (readOnlyFinance) clearReadOnlyFinancePending(userId, householdCode, activeShared);
    // v179: pendiente solo de este alcance.
    const hasPendingLocal = !readOnlyFinance && hasPendingFinanceSyncForScope(userId, householdCode, activeShared, 'current');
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
      if (readOnlyFinance || (cloudState.status !== 'error' && !financeCloudErrorPermanent)) {
        const cloudData = snap.data();
        let nextFinanceState = preserveLocalFinanceFields(cloudData, normalizeFinanceState(cloudData), financeState);
        if (useFilteredFinance) nextFinanceState = mergeOwnFinanceParts(nextFinanceState);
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
      // v179: solo el titular siembra finance del hogar.
      if (!readOnlyFinance && !useFilteredFinance && shouldSeedSection('finance')) {
        saveConfigToCloud('current', financeState, householdCode, null, activeShared);
      }
      return;
    }
    firstCurrent = false;
    noteHouseholdFirstLoad('finance');
    if (!hasPendingLocal && !currentCloudWriteInFlight && cloudState.status !== 'error' && !financeCloudErrorPermanent) {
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
    renderAuthAndSyncUI();
  }));

  // v178: parte finance en «no compartir» sin caché propia: leer el
  // finance propio de la nube y fusionar esa mitad.
  if (useFilteredFinance && (activeLevels.salary === 'none' || activeLevels.budget === 'none')) {
    const ownRef = fns.doc(fb.db, 'users', userId, 'financeConfigs', 'current');
    cloudUnsubs.push(fns.onSnapshot(ownRef, snap => {
      if (gen !== scopeAttachGen || !snap.exists()) return;
      const nextOwn = normalizeFinanceState(snap.data());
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
        try { localStorage.setItem(KEYS.BASE, JSON.stringify(normBase)); } catch (_) {}
      }
    } else if (firstBase && !readOnlyFinanceBase && shouldSeedSection('finance')) {
      cloudState.baseExists = false;
      const localBaseRaw = localStorage.getItem(KEYS.BASE) || localStorage.getItem(KEYS.LEGACY_BASE);
      if (localBaseRaw) {
        try {
          saveConfigToCloud('base', normalizeFinanceState(JSON.parse(localBaseRaw)), householdCode, null, activeShared);
        } catch (_) {}
      }
    }
    firstBase = false;
  }, err => {
    console.warn('Snapshot base error:', err);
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
      if (uiPrefs.activeTab === 'NOMINAS') withScrollPreserved(() => renderPayslipsTab());
      if (hasPendingPayslips && !collectionsFlushInFlight) {
        flushPendingCollectionOps('payslips', householdCode, activeShared);
      }
    }
    firstPayslips = false;
    noteHouseholdFirstLoad('payslips');
  }, err => {
    console.warn('Snapshot payslips error:', err);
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
      const purgedOnSync = purgeSettledDebts(true);
      if (!purgedOnSync.changed) saveDebts({ fromCloud: true });
      if (firstDebts) {
        applyDueMonthlyDebtReductions(true);
      }
      const activeTag = document.activeElement?.tagName;
      if (uiPrefs.activeTab === 'DEUDAS') {
        if (firstDebts || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA')) {
          withScrollPreserved(() => renderDebtsTab());
        } else {
          refreshDebtLiveTotals();
        }
      }
      if (hasPendingDebts && !collectionsFlushInFlight) {
        flushPendingCollectionOps('debts', householdCode, activeShared);
      }
    }
    firstDebts = false;
    noteHouseholdFirstLoad('debts');
  }, err => {
    console.warn('Snapshot debts error:', err);
  }));

  const loansCol = fns.collection(fb.db, ...loansSegs, 'loanSimulations');
  if (activeLevels.simulator !== 'summary' || iAmOwner) cloudUnsubs.push(fns.onSnapshot(loansCol, snap => {
    if (gen !== scopeAttachGen) return;
    const nextMeta = {};
    const cloudList = snap.docs.map(d => {
      const data = d.data();
      nextMeta[d.id] = { exists: true, userId: data.userId || userId };
      return normalizeLoanSimulation({
        id: d.id,
        name: data.name,
        offerA: data.offerA,
        offerB: data.offerB || null,
        isComparing: Boolean(data.isComparing),
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAtMillis: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      });
    }).filter(Boolean).sort((a, b) => (b.updatedAtMillis || b.createdAtMillis || 0) - (a.updatedAtMillis || a.createdAtMillis || 0));

    loanCloudMeta = nextMeta;

    if (firstLoans && cloudList.length === 0 && shouldSeedSection('loans') && seedLoansSnapshot.length > 0) {
      seedLoansSnapshot.forEach(l => saveLoanSimulationToCloud(l, householdCode, activeShared));
    } else {
      const hasPendingLoans = hasPendingCollectionOps('loans', userId, householdCode, activeShared);
      loanSimulations = applyPendingCollectionOverlay('loans', cloudList, loanSimulations, userId, householdCode, activeShared)
        .sort((a, b) => (b.updatedAtMillis || b.createdAtMillis || 0) - (a.updatedAtMillis || a.createdAtMillis || 0));
      saveLoanSimulations({ fromCloud: true });
      if (hasPendingLoans && !collectionsFlushInFlight) {
        flushPendingCollectionOps('loans', householdCode, activeShared);
      }
    }
    firstLoans = false;
    noteHouseholdFirstLoad('loans');
  }, err => {
    console.warn('Snapshot loanSimulations error:', err);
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
    firstSavings = false;
    noteHouseholdFirstLoad('savings');
  }, err => {
    console.warn('Snapshot savingsGoals error:', err);
  }));

  // v177: documento resumen (solo totales) + calendario del hogar.
  if (membershipCode && isValidHouseholdCode(membershipCode) && cloudState.dataView !== 'own') {
    householdSummary = {};
    SHAREABLE_TABS.filter(t => activeLevels[t.key] === 'summary').forEach(t => {
      const summaryRef = fns.doc(fb.db, 'households', membershipCode, 'summaries', t.key);
      cloudUnsubs.push(fns.onSnapshot(summaryRef, snap => {
        if (gen !== scopeAttachGen) return;
        const nextData = snap.exists() ? (snap.data()?.data || null) : null;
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
      }, err => console.warn('Snapshot resumen hogar error:', err?.code || err)));
    });
    // v179: titular solo escucha el calendario del hogar si lo
    // comparte (nivel != none); en none pisaba su calendario propio.
    if (activeLevels.calendar === 'detail'
        || (iAmOwner && normalizeShareLevels(cloudState.householdShareLevels).calendar !== 'none')) {
      const hhCalRef = fns.doc(fb.db, 'households', membershipCode, 'calendar', 'main');
      cloudUnsubs.push(fns.onSnapshot(hhCalRef, snap => {
        if (gen !== scopeAttachGen) return;
        noteHouseholdFirstLoad('hhCalendar');
        if (!snap.exists()) return;
        const data = snap.data() || {};
        const nextCal = normalizeCalendarState({ tags: data.tags, days: data.days });
        if (stableCollectionJson(nextCal) === stableCollectionJson(calendarState)) return;
        // v179: respetar pendientes también del titular.
        const hasPendingCal = latestCalendarSaveRev > syncedCalendarSaveRev
          || readCalendarPendingQueue(userId).length > 0;
        if (hasPendingCal) return;
        calendarState = nextCal;
        if (iAmOwner) {
          // Un editor cambió el calendario: reflejarlo en el propio sin
          // republicar en bucle (la comparación JSON corta el ciclo).
          saveCalendarState(false, true);
          scheduleCalendarCloudSave(false);
        }
        if (uiPrefs.activeTab === 'CALENDARIO') {
          withScrollPreserved(() => renderCalendarTab());
        }
      }, err => console.warn('Snapshot calendario hogar error:', err?.code || err)));
    }
    // v179: el titular republica al completar la primera carga del
    // alcance (noteHouseholdFirstLoad), no desde estado sin cargar.
  }
}

function attachCloudListeners(user) {
  clearCloudListeners();
  if (!fb.ready || !fb.db || !user) return;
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
          && readHouseholdOptOut(userId) !== pointer.code) {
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
            homeWidgetVisibility: Object.prototype.hasOwnProperty.call(data.uiPrefs, 'homeWidgetVisibility') ? cleanPrefs.homeWidgetVisibility : keepHomeWidgetVisibility
          };
        }
        saveCustomization(true);
        saveUiPrefs(true);
        if (data.uiPrefs && (Math.max(0, Number(uiPrefs.hiddenTabsUpdatedAt) || 0) >
            Math.max(0, Number(data.uiPrefs.hiddenTabsUpdatedAt) || 0) ||
            JSON.stringify(sanitizeHiddenTabsMap(uiPrefs.hiddenTabs)) !==
            JSON.stringify(sanitizeHiddenTabsMap(data.uiPrefs.hiddenTabs)))) {
          scheduleAppearanceCloudSave(false);
        }
        applyCustomizationStyles();
        applyPrivacyModeUi();
        applyTabVisibility();
        withScrollPreserved(() => renderActiveTab());
        if (window._redrawCustomSheet && document.getElementById('sheet-backdrop')) {
          window._redrawCustomSheet();
        }
      }
    } else if (firstAppearance) {
      appearanceCloudExists = false;
      flushAppearanceToCloud();
    }
    firstAppearance = false;
  }, err => {
    console.warn('Snapshot profile/appearance error:', err);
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
        calendarState = normalizeCalendarState(data);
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
      flushCalendarToCloud();
    }
    firstCalendar = false;
    calendarFirstLoadDone = true;
    noteHouseholdFirstLoad('calendarOwn');
  }, err => {
    console.warn('Snapshot calendar/main error:', err);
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

function showEntryGate(mode = 'choose') {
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
  if (noteEl) noteEl.classList.toggle('hidden', isChecking);
  if (subEl) {
    subEl.textContent = isChecking
      ? 'Verificando tu sesión guardada...'
      : 'Elige cómo quieres acceder a tus finanzas';
  }
}

function enterAppSession(via) {
  clearTimeout(initialAuthCheckTimer);
  initialAuthCheckTimer = null;
  if (via === 'guest') {
    guestSessionActive = true;
    try { localStorage.setItem(KEYS.AUTH_HINT, 'guest'); } catch (_) {}
    loadGuestSessionData();
  } else if (via === 'google') {
    guestSessionActive = false;
    try { localStorage.setItem(KEYS.AUTH_HINT, '1'); } catch (_) {}
  }

  document.body.classList.remove('app-gated');
  const gate = document.getElementById('entry-gate');
  if (gate) gate.classList.add('hidden');

  applyCustomizationStyles();
  applyPrivacyModeUi();
  const firstEntry = !hasEnteredAppOnce;
  const initialTabKey = firstEntry ? getInitialTabKey() : uiPrefs.activeTab;
  // Resolve the target before visibility updates so they cannot trigger a
  // hidden first render followed by a second render of the same screen.
  if (firstEntry) uiPrefs.activeTab = initialTabKey;
  applyTabVisibility();
  if (firstEntry) {
    hasEnteredAppOnce = true;
    switchTab(initialTabKey);
    if (!shortcutActionHandled && launchShortcutAction === 'add_debt' && uiPrefs.activeTab === 'DEUDAS') {
      shortcutActionHandled = true;
      setTimeout(() => { if (typeof openAddDebtModal === 'function') openAddDebtModal(); }, 60);
    }
  } else {
    // v179: renderActiveTab ya pinta la pestaña activa (doble render fuera).
    renderActiveTab();
  }
}

async function initFirebaseCloud() {
  renderAuthAndSyncUI();
  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js')
    ]);

    const app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(FIREBASE_CONFIG);
    const auth = authMod.getAuth(app);
    const db = fsMod.getFirestore(app, FIRESTORE_DATABASE_ID);

    fb = {
      ready: true,
      app,
      auth,
      db,
      fns: { ...authMod, ...fsMod }
    };

    authMod.getRedirectResult(auth).catch(() => {});

    authMod.onAuthStateChanged(auth, user => {
      clearTimeout(initialAuthCheckTimer);
      initialAuthCheckTimer = null;
      if (user) {
        window.AppLocalLock?.onGoogleAuthenticated?.();
        setAuthHint(true);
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
        loadUserSessionData(user);
        renderAuthAndSyncUI();
        enterAppSession('google');
        attachCloudListeners(user);
        if (typeof processPendingInviteIfReady === 'function') {
          setTimeout(() => processPendingInviteIfReady(), 350);
        }
      } else {
        setAuthHint(false);
        clearCloudListeners();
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
        renderAuthAndSyncUI();
        if (guestSessionActive) {
          if (applyDueMonthlyDebtReductions(false) > 0 && uiPrefs.activeTab === 'DEUDAS') {
            renderDebtsTab();
          }
        } else {
          loadGuestSessionData();
          showEntryGate('choose');
        }
      }
    });
  } catch (err) {
    console.warn('Firebase SDK no disponible (modo sin conexión):', err);
    clearTimeout(initialAuthCheckTimer);
    initialAuthCheckTimer = null;
    fb.ready = false;
    renderAuthAndSyncUI();
    if (guestSessionActive) {
      if (applyDueMonthlyDebtReductions(false) > 0 && uiPrefs.activeTab === 'DEUDAS') {
        renderDebtsTab();
      }
    } else {
      showEntryGate('choose');
    }
  }
}

async function handleGoogleSignIn() {
  if (window.location.protocol === 'file:') {
    showToast('El inicio de sesión con Google requiere abrir la web desde GitHub Pages o un servidor HTTPS/localhost.');
    return;
  }
  if (!fb.ready) {
    showToast('Conectando con Firebase... Inténtalo de nuevo en un segundo.');
    await initFirebaseCloud();
    if (!fb.ready) {
      showToast('Sin conexión con los servidores de Firebase. Puedes entrar como invitado con tus datos locales.');
      return;
    }
  }
  const provider = new fb.fns.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    cloudState.status = 'syncing';
    renderAuthAndSyncUI();
    await fb.fns.signInWithPopup(fb.auth, provider);
    showToast('Sesión iniciada. Sincronizando con la nube...');
  } catch (err) {
    cloudState.status = cloudState.user ? 'synced' : 'local';
    renderAuthAndSyncUI();
    if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
      try {
        setAuthHint(true);
        await fb.fns.signInWithRedirect(fb.auth, provider);
      } catch (err2) {
        setAuthHint(false);
        showToast(err2?.message || 'No se pudo iniciar sesión con Google.');
      }
    } else if (err?.code === 'auth/unauthorized-domain') {
      showConfirmDialog({
        title: 'Dominio pendiente de autorizar en Firebase',
        message: `Para usar Google Sign-In desde «${window.location.hostname}», añade este dominio en Firebase Console → Authentication → Settings → Authorized domains. Mientras tanto puedes entrar como invitado y usar exportación JSON.`,
        confirmLabel: 'Entendido',
        isDestructive: false,
        onConfirm: () => {}
      });
    } else if (err?.code !== 'auth/popup-closed-by-user' && err?.code !== 'auth/cancelled-popup-request') {
      showToast(err?.message || 'Error al iniciar sesión con Google.');
    }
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

function pushUndoSnapshot(snapshot) {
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
  pushUndoSnapshot(pendingTypingSnapshot);
  pendingTypingSnapshot = null;
  updateUndoButton();
}

function updateUndoButton() {
  const btn = document.getElementById('btn-undo');
  if (btn) btn.disabled = undoHistory.length === 0 && !pendingTypingSnapshot;
}

function performUndo() {
  clearTimeout(typingCommitTimer);
  if (pendingTypingSnapshot) {
    financeState = pendingTypingSnapshot;
    pendingTypingSnapshot = null;
    saveFinanceState(true);
    updateUndoButton();
    renderActiveTab();
    showToast('Último cambio deshecho');
    return;
  }
  if (undoHistory.length === 0) return;
  financeState = undoHistory.pop();
  saveFinanceState(true);
  updateUndoButton();
  renderActiveTab();
  showToast('Último cambio deshecho');
}

