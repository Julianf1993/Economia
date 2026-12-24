// =========================================================
// STORAGE, CLOUD FIRESTORE SYNC & UNDO
// =========================================================
function getUserStorageKey(baseKey, uid) {
  return `${baseKey}_u_${uid}`;
}

function getFinanceScopeKey(userId, householdCode, sectionKey = 'finance', sharedOverride = null) {
  const hasValidCode = Boolean(householdCode && isValidHouseholdCode(householdCode));
  return (hasValidCode && isSectionShared(sectionKey, sharedOverride))
    ? `households:${householdCode}`
    : `users:${userId}`;
}

function getPendingFinanceSyncKey(userId) {
  return getUserStorageKey(KEYS.CURRENT_PENDING, userId);
}

function readPendingFinanceSync(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(getPendingFinanceSyncKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      scope: String(parsed.scope || `users:${userId}`),
      rev: Number(parsed.rev) || 0,
      updatedAt: Number(parsed.updatedAt) || 0
    };
  } catch (_) {
    return null;
  }
}

function markPendingFinanceSync(userId, householdCode, rev) {
  if (!userId) return;
  try {
    localStorage.setItem(getPendingFinanceSyncKey(userId), JSON.stringify({
      scope: getFinanceScopeKey(userId, householdCode),
      rev: Number(rev) || 0,
      updatedAt: Date.now()
    }));
  } catch (_) {}
}

function clearPendingFinanceSync(userId, householdCode, confirmedRev) {
  if (!userId) return;
  try {
    const pending = readPendingFinanceSync(userId);
    if (!pending) return;
    const expectedScope = getFinanceScopeKey(userId, householdCode);
    if (pending.scope === expectedScope && confirmedRev >= pending.rev) {
      localStorage.removeItem(getPendingFinanceSyncKey(userId));
    }
  } catch (_) {}
}

function hasPendingFinanceSyncForScope(userId, householdCode) {
  const pending = readPendingFinanceSync(userId);
  if (!pending) return false;
  return pending.scope === getFinanceScopeKey(userId, householdCode);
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

function saveFinanceState(immediateCloud = false) {
  const savedLocal = saveLocalFinanceState();
  if (cloudState.user && cloudState.user.uid) {
    latestFinanceSaveRev++;
    financeCloudErrorPermanent = false;
    lastFinanceCloudErrorAt = 0;
    markPendingFinanceSync(cloudState.user.uid, cloudState.householdCode, latestFinanceSaveRev);
    scheduleCloudFinanceSave(immediateCloud);
  }
  return savedLocal;
}

function getPendingCollectionsKey(userId) {
  return getUserStorageKey(KEYS.COLLECTION_PENDING, userId);
}

function readAllPendingCollections(userId) {
  if (!userId) return { payslips: {}, debts: {}, loans: {}, savings: {} };
  try {
    const raw = localStorage.getItem(getPendingCollectionsKey(userId));
    if (!raw) return { payslips: {}, debts: {}, loans: {}, savings: {} };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { payslips: {}, debts: {}, loans: {}, savings: {} };
    return {
      payslips: parsed.payslips && typeof parsed.payslips === 'object' ? parsed.payslips : {},
      debts: parsed.debts && typeof parsed.debts === 'object' ? parsed.debts : {},
      loans: parsed.loans && typeof parsed.loans === 'object' ? parsed.loans : {},
      savings: parsed.savings && typeof parsed.savings === 'object' ? parsed.savings : {}
    };
  } catch (_) {
    return { payslips: {}, debts: {}, loans: {}, savings: {} };
  }
}

function writeAllPendingCollections(userId, map) {
  if (!userId) return;
  try {
    const hasAny = ['payslips', 'debts', 'loans', 'savings'].some(col => {
      const scopes = map[col] || {};
      return Object.values(scopes).some(b => (b?.upserts?.length || 0) > 0 || (b?.deletes?.length || 0) > 0);
    });
    if (hasAny) {
      localStorage.setItem(getPendingCollectionsKey(userId), JSON.stringify(map));
    } else {
      localStorage.removeItem(getPendingCollectionsKey(userId));
    }
  } catch (_) {}
}

function getPendingCollectionBucket(col, userId, householdCode, sharedOverride = null) {
  const all = readAllPendingCollections(userId);
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  const b = all[col]?.[scopeKey];
  return {
    upserts: Array.isArray(b?.upserts) ? b.upserts.slice() : [],
    deletes: Array.isArray(b?.deletes) ? b.deletes.slice() : []
  };
}

function hasPendingCollectionOps(col, userId, householdCode, sharedOverride = null) {
  const b = getPendingCollectionBucket(col, userId, householdCode, sharedOverride);
  return b.upserts.length > 0 || b.deletes.length > 0;
}

function hasAnyPendingCollectionOps(userId, householdCode, sharedOverride = null) {
  if (!userId) return false;
  return hasPendingCollectionOps('payslips', userId, householdCode, sharedOverride)
    || hasPendingCollectionOps('debts', userId, householdCode, sharedOverride)
    || hasPendingCollectionOps('loans', userId, householdCode, sharedOverride)
    || hasPendingCollectionOps('savings', userId, householdCode, sharedOverride);
}

function queueCollectionOp(col, docId, op, userId, householdCode, sharedOverride = null) {
  if (!userId || !docId || !['payslips', 'debts', 'loans', 'savings'].includes(col)) return;
  const safeId = String(docId);
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  const all = readAllPendingCollections(userId);
  if (!all[col][scopeKey]) all[col][scopeKey] = { upserts: [], deletes: [] };
  const bucket = all[col][scopeKey];
  bucket.upserts = Array.isArray(bucket.upserts) ? bucket.upserts.filter(x => x !== safeId) : [];
  bucket.deletes = Array.isArray(bucket.deletes) ? bucket.deletes.filter(x => x !== safeId) : [];
  if (op === 'upsert') bucket.upserts.push(safeId);
  else if (op === 'delete') bucket.deletes.push(safeId);
  writeAllPendingCollections(userId, all);
}

function clearCollectionOp(col, docId, op, userId, householdCode, sharedOverride = null) {
  if (!userId || !docId || !['payslips', 'debts', 'loans', 'savings'].includes(col)) return;
  const safeId = String(docId);
  const scopeKey = getFinanceScopeKey(userId, householdCode, col, sharedOverride);
  const all = readAllPendingCollections(userId);
  const bucket = all[col]?.[scopeKey];
  if (!bucket) return;
  if (op === 'upsert' || !op) {
    bucket.upserts = Array.isArray(bucket.upserts) ? bucket.upserts.filter(x => x !== safeId) : [];
  }
  if (op === 'delete' || !op) {
    bucket.deletes = Array.isArray(bucket.deletes) ? bucket.deletes.filter(x => x !== safeId) : [];
  }
  if ((!bucket.upserts || bucket.upserts.length === 0) && (!bucket.deletes || bucket.deletes.length === 0)) {
    delete all[col][scopeKey];
  }
  writeAllPendingCollections(userId, all);
}

function applyPendingCollectionOverlay(col, cloudList, localList, userId, householdCode, sharedOverride = null) {
  const bucket = getPendingCollectionBucket(col, userId, householdCode, sharedOverride);
  if (bucket.upserts.length === 0 && bucket.deletes.length === 0) return cloudList;
  const upsertSet = new Set(bucket.upserts);
  const deleteSet = new Set(bucket.deletes);
  const localById = new Map();
  (Array.isArray(localList) ? localList : []).forEach(item => {
    if (item && item.id) localById.set(String(item.id), item);
  });
  const merged = [];
  const seen = new Set();
  (Array.isArray(cloudList) ? cloudList : []).forEach(item => {
    if (!item || !item.id) return;
    const id = String(item.id);
    if (deleteSet.has(id)) return;
    if (upsertSet.has(id) && localById.has(id)) {
      merged.push(localById.get(id));
    } else {
      merged.push(item);
    }
    seen.add(id);
  });
  bucket.upserts.forEach(id => {
    if (seen.has(id) || deleteSet.has(id)) return;
    if (localById.has(id)) {
      merged.push(localById.get(id));
      seen.add(id);
    }
  });
  return merged;
}

function savePayslips() {
  try {
    const serialized = JSON.stringify(payslips);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.PAYSLIPS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.PAYSLIPS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_PAYSLIPS, serialized);
    }
    return true;
  } catch (err) {
    console.error('Error guardando nóminas localmente:', err);
    showToast('No se pudieron guardar las nóminas en este dispositivo');
    return false;
  }
}

function saveDebts() {
  try {
    const serialized = JSON.stringify(debts);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.DEBTS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.DEBTS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_DEBTS, serialized);
    }
    return true;
  } catch (err) {
    console.error('Error guardando deudas localmente:', err);
    showToast('No se pudieron guardar las deudas en este dispositivo');
    return false;
  }
}

function saveSavingsGoals() {
  try {
    const serialized = JSON.stringify(savingsGoals);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.SAVINGS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.SAVINGS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_SAVINGS, serialized);
    }
    return true;
  } catch (err) {
    console.error('Error guardando ahorros localmente:', err);
    showToast('No se pudieron guardar tus metas de ahorro en este dispositivo');
    return false;
  }
}

function saveLoanSimulations() {
  try {
    const serialized = JSON.stringify(loanSimulations);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.LOANS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.LOANS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_LOANS, serialized);
    }
    return true;
  } catch (err) {
    console.error('Error guardando simulaciones de préstamo localmente:', err);
    showToast('No se pudieron guardar los préstamos en este dispositivo');
    return false;
  }
}

function savePayslipBreakdowns() {
  try {
    const serialized = JSON.stringify(payslipBreakdowns);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.PAYSLIP_BREAKDOWNS, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.PAYSLIP_BREAKDOWNS, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_PAYSLIP_BREAKDOWNS, serialized);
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
    homeCardLayout: (() => { const allowed=['hero','kpis','charts','bottom']; const raw=Array.isArray(src.homeCardLayout)?src.homeCardLayout:[]; return [...new Set(raw.filter(k=>allowed.includes(k))), ...allowed.filter(k=>!raw.includes(k))]; })(),
    homeCardVisibility: (() => { const out={}; ['hero','kpis','charts','bottom'].forEach(k=>{ if(src.homeCardVisibility && src.homeCardVisibility[k] === false) out[k]=false; }); return out; })(),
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
  if (!userId) return false;
  try { return localStorage.getItem(getUserStorageKey(KEYS.APPEARANCE_PENDING, userId)) === '1'; } catch (_) { return false; }
}

function setPendingAppearanceSync(userId, flag) {
  if (!userId) return;
  try {
    const k = getUserStorageKey(KEYS.APPEARANCE_PENDING, userId);
    if (flag) localStorage.setItem(k, '1');
    else localStorage.removeItem(k);
  } catch (_) {}
}

function hasPendingCalendarSync(userId) {
  if (!userId) return false;
  try { return localStorage.getItem(getUserStorageKey(KEYS.CALENDAR_PENDING, userId)) === '1'; } catch (_) { return false; }
}

function setPendingCalendarSync(userId, flag) {
  if (!userId) return;
  try {
    const k = getUserStorageKey(KEYS.CALENDAR_PENDING, userId);
    if (flag) localStorage.setItem(k, '1');
    else localStorage.removeItem(k);
  } catch (_) {}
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
  const revAtStart = latestAppearanceSaveRev;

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
    if (syncedAppearanceSaveRev >= latestAppearanceSaveRev) {
      setPendingAppearanceSync(userId, false);
    }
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
  latestAppearanceSaveRev++;
  setPendingAppearanceSync(cloudState.user.uid, true);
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

async function flushCalendarToCloud() {
  if (!fb.ready || !fb.db || !cloudState.user || !cloudState.user.uid) return false;
  if (calendarCloudInFlight) return false;
  if (calendarCloudTimer) {
    clearTimeout(calendarCloudTimer);
    calendarCloudTimer = null;
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const docRef = fns.doc(fb.db, 'users', userId, 'calendar', 'main');
  const payload = sanitizeCalendarForCloud(calendarState);
  calendarCloudInFlight = true;
  try {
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
    setPendingCalendarSync(userId, false);
    calendarCloudErrorAt = 0;
    return true;
  } catch (err) {
    console.error('Error guardando calendario en Firestore:', err);
    calendarCloudErrorAt = Date.now();
    return false;
  } finally {
    calendarCloudInFlight = false;
  }
}

function scheduleCalendarCloudSave(immediate = false) {
  if (!cloudState.user || !cloudState.user.uid) return;
  clearTimeout(calendarCloudTimer);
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
    setPendingAppearanceSync(cloudState.user.uid, true);
    appearanceCloudErrorAt = 0;
    scheduleAppearanceCloudSave(false);
  }
}

function saveUiPrefs(skipCloud = false) {
  try {
    const serialized = JSON.stringify(uiPrefs);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.UI_PREFS, cloudState.user.uid), serialized);
    }
    localStorage.setItem(KEYS.UI_PREFS, serialized);
  } catch (_) {}
  if (!skipCloud && cloudState.user && cloudState.user.uid) {
    setPendingAppearanceSync(cloudState.user.uid, true);
    appearanceCloudErrorAt = 0;
    scheduleAppearanceCloudSave(false);
  }
}

function saveCalendarState(immediateCloud = false, skipCloud = false) {
  try {
    const serialized = JSON.stringify(calendarState);
    if (cloudState.user && cloudState.user.uid) {
      localStorage.setItem(getUserStorageKey(KEYS.CALENDAR, cloudState.user.uid), serialized);
      localStorage.setItem(KEYS.CALENDAR, serialized);
    } else {
      localStorage.setItem(KEYS.GUEST_CALENDAR, serialized);
    }
  } catch (err) {
    console.error('Error guardando calendario localmente:', err);
    showToast('No se pudo guardar el calendario en este dispositivo');
  }
  if (!skipCloud && cloudState.user && cloudState.user.uid) {
    setPendingCalendarSync(cloudState.user.uid, true);
    calendarCloudErrorAt = 0;
    scheduleCalendarCloudSave(immediateCloud);
  }
  if (!skipCloud && typeof applyCalendarSyncToAllProfiles === 'function') {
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
  const pendingSync = readPendingFinanceSync(user.uid);
  latestFinanceSaveRev = Math.max(latestFinanceSaveRev, pendingSync?.rev || 0);
  syncedFinanceSaveRev = 0;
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
      name: clipUtf8(c.name ?? `Concepto ${i + 1}`, 60),
      values: safeMonths.map((_, mIdx) => clamp(round2(Number(c.values?.[mIdx] ?? 0)), 0, 1e6))
    };
    if (Array.isArray(c.subItems) && c.subItems.length > 0) {
      out.subItems = c.subItems.slice(0, 40).map((s, sIdx) => ({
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
  const safeDeductions = norm.deductions.slice(0, 30).map(d => {
    const type = d.type === 'fixed' ? 'fixed' : 'percentage';
    return {
      name: clipUtf8(d.name ?? 'Deducción', 60),
      type,
      value: clamp(round2(Number(d.value ?? 0)), 0, type === 'fixed' ? 1e6 : 100)
    };
  });
  const safePartners = norm.partnerSalaries.slice(0, 20).map(p => ({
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
    categories: safeCategories,
    updatedAt: fns.serverTimestamp()
  };

  if (forCreate) {
    payload.userId = userId;
    payload.createdAt = fns.serverTimestamp();
  }
  return payload;
}

function normalizeHouseholdCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

function isValidHouseholdCode(code) {
  return /^[A-Z0-9_-]{4,32}$/.test(code || '');
}

function generateHouseholdCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `HOGAR-${part}`;
}

function getSectionScopeSegments(userId, householdCode, sectionKey, sharedOverride = null) {
  if (householdCode && isValidHouseholdCode(householdCode) && isSectionShared(sectionKey, sharedOverride)) {
    return ['households', householdCode];
  }
  return ['users', userId];
}

function getCloudScopeSegments(userId, householdCode, sectionKey = 'finance', sharedOverride = null) {
  return getSectionScopeSegments(userId, householdCode, sectionKey, sharedOverride);
}

function renderAuthAndSyncUI() {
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
    const sharedCount = isShared ? countSharedSections(cloudState.sharedSections) : 0;
    const sharedLabels = isShared
      ? SHAREABLE_SECTIONS.filter(sec => isSectionShared(sec.key)).map(sec => sec.label)
      : [];
    if (cloudState.status === 'syncing') {
      pill.classList.add('syncing');
      label.textContent = 'Sincronizando...';
      const accountLabel = cloudState.user.email || cloudState.user.uid;
      pill.title = isShared
        ? `Sincronizando con Espacio Compartido (${cloudState.householdCode})...`
        : `Sincronizando con tu cuenta Google (${accountLabel})...`;
    } else if (cloudState.status === 'error') {
      pill.classList.add('error');
      label.textContent = 'Error nube';
      pill.title = cloudState.error || 'Error de sincronización';
    } else if (cloudState.status === 'local' && (!fb.ready || !fb.db)) {
      label.textContent = 'Sin conexión';
      pill.title = `Sesión iniciada (${cloudState.user.email || cloudState.user.uid}), sin conexión con la nube. Guardado localmente.`;
    } else {
      pill.classList.add('synced');
      if (!isShared) {
        label.textContent = 'Nube activa';
        pill.title = `Sincronizado con Cloud Firestore (${cloudState.user.email || cloudState.user.uid})`;
      } else if (sharedCount === SHAREABLE_SECTIONS.length) {
        label.textContent = 'Hogar activo';
        pill.title = `Sincronizando todas las secciones en Espacio Compartido: ${cloudState.householdCode}`;
      } else {
        label.textContent = `Hogar (${sharedCount}/${SHAREABLE_SECTIONS.length})`;
        pill.title = sharedCount > 0
          ? `Hogar ${cloudState.householdCode} · Compartiendo: ${sharedLabels.join(', ')}`
          : `Hogar ${cloudState.householdCode} · Sin secciones compartidas (todo individual)`;
      }
    }

    if (subtitle) {
      const viewerTag = (isShared && cloudState.householdMetaExists && cloudState.householdOwnerUid !== cloudState.user.uid && cloudState.householdRole === 'viewer')
        ? ' · Solo ver'
        : '';
      subtitle.textContent = isShared
        ? `Espacio Compartido · ${cloudState.householdCode} (${sharedCount}/${SHAREABLE_SECTIONS.length})${viewerTag}`
        : `Sincronizado con tu cuenta Google`;
    }

    if (householdBtn && householdLbl) {
      householdBtn.classList.toggle('active', isShared);
      householdLbl.textContent = isShared ? `Hogar · ${cloudState.householdCode}` : 'Hogar';
      householdBtn.title = isShared
        ? `Espacio Compartido activo (${cloudState.householdCode}, ${sharedCount}/${SHAREABLE_SECTIONS.length} compartidas) · Pulsa para gestionar`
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
            : (isShared ? `Hogar activo (${sharedCount}/${SHAREABLE_SECTIONS.length})` : 'Sincronizado con la nube');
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

async function saveUserHouseholdCode(newCode, sharedSections = null) {
  if (!fb.ready || !cloudState.user || !fb.db) {
    throw new Error('Debes iniciar sesión con Google para usar un Espacio Compartido.');
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const cleanCode = newCode ? normalizeHouseholdCode(newCode) : '';
  if (cleanCode && !isValidHouseholdCode(cleanCode)) {
    throw new Error('El Código de Hogar debe tener entre 4 y 32 caracteres (letras, números o guiones).');
  }
  const nextShared = sharedSections !== null
    ? normalizeSharedSections(sharedSections)
    : normalizeSharedSections(cloudState.sharedSections);

  // Protect existing households and automatically secure newly created ones
  if (cleanCode && cleanCode !== cloudState.householdCode) {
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
        }
      } else {
        const batch = fns.writeBatch(fb.db);
        const ownerLabel = typeof getOwnerDisplayLabel === 'function' ? getOwnerDisplayLabel(cloudState.user) : 'Titular';
        batch.set(metaRef, {
          ownerUid: userId,
          ownerLabel,
          createdAt: fns.serverTimestamp(),
          updatedAt: fns.serverTimestamp()
        });
        batch.set(fns.doc(fb.db, 'households', cleanCode, 'members', userId), {
          userId,
          displayName: ownerLabel,
          email: String(cloudState.user.email || '').slice(0, 120),
          role: 'owner',
          sections: defaultSharedSections(),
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
  if (!snap.exists()) {
    await fns.setDoc(settingsRef, {
      userId,
      householdCode: cleanCode,
      sharedSections: nextShared,
      createdAt: fns.serverTimestamp(),
      updatedAt: fns.serverTimestamp()
    });
  } else {
    await fns.updateDoc(settingsRef, {
      householdCode: cleanCode,
      sharedSections: nextShared,
      updatedAt: fns.serverTimestamp()
    });
  }
  return { code: cleanCode, sharedSections: nextShared };
}

function openHouseholdModal() {
  const root = document.getElementById('modal-root');

  if (!cloudState.user) {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card">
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

  const activeCode = cloudState.householdCode || '';
  const initialShared = normalizeSharedSections(cloudState.sharedSections);
  const draftShared = { ...initialShared };
  const initialSig = getSharedSectionsSignature(initialShared);

  const sectionsHtml = SHAREABLE_SECTIONS.map(sec => `
    <label class="hh-share-row" data-section="${sec.key}" style="display:flex;align-items:center;gap:12px;min-height:48px;padding:8px 12px;border:1px solid var(--border);border-radius:12px;background:var(--bg-card);cursor:pointer;transition:border-color 0.15s,background 0.15s">
      <input type="checkbox" class="hh-section-cb" data-section="${sec.key}" ${draftShared[sec.key] ? 'checked' : ''} style="width:20px;height:20px;accent-color:var(--primary);flex-shrink:0;cursor:pointer" />
      <div style="flex:1;min-width:0">
        <div style="font-size:0.86rem;font-weight:700;color:var(--text-main);line-height:1.25">${esc(sec.label)}</div>
        <div style="font-size:0.74rem;color:var(--text-muted);line-height:1.3;margin-top:2px">${esc(sec.desc)}</div>
      </div>
    </label>
  `).join('');

  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card" style="max-width:480px;max-height:90vh;overflow-y:auto">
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
            <div style="font-size:0.74rem;font-weight:700;opacity:0.8">${activeCode ? 'ESPACIO COMPARTIDO ACTIVO' : 'MODO ACTUAL'}</div>
            <div style="font-size:0.94rem;font-weight:800;margin-top:2px">${activeCode ? esc(activeCode) : 'Individual (solo tu cuenta)'}</div>
          </div>
          ${activeCode ? `<button class="btn btn-tonal" id="btn-copy-household" type="button" style="min-height:48px;padding:0.35rem 0.75rem;font-size:0.76rem">Copiar código</button>` : ''}
        </div>

        ${activeCode && (typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner()) ? `
          <button class="btn btn-primary btn-block" id="btn-open-invite-modal" type="button" style="min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px">
            <svg class="ico" style="width:18px;height:18px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v3M14 20h6"/></svg>
            <span>Invitar con enlace y QR</span>
          </button>
        ` : ''}

        ${activeCode ? `<div id="hh-access-panel"></div>` : ''}

        ${(!activeCode || typeof isCurrentUserHouseholdOwner !== 'function' || isCurrentUserHouseholdOwner()) ? `
        <div class="field-group">
          <label class="field-label" style="color:var(--text-main)">Código de Hogar (para crear un espacio)</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="input" id="household-code-input" type="text" maxlength="32" placeholder="Ej: HOGAR-7K4M" value="${esc(activeCode)}" style="flex:1;min-width:170px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase" />
            <button class="btn btn-tonal" id="btn-gen-household" type="button" style="min-height:48px">Generar código</button>
          </div>
          <div style="font-size:0.76rem;color:var(--text-muted);line-height:1.4">
            Para invitar a otra persona de forma segura, usa <strong>Invitar con enlace y QR</strong>. Solo las secciones marcadas abajo se compartirán bajo <code>households/CÓDIGO</code>.
          </div>
        </div>

        <div class="field-group" style="gap:8px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div>
              <div class="field-label" style="color:var(--text-main);margin:0">¿Qué quieres compartir con tu hogar?</div>
              <div id="hh-shared-count" style="font-size:0.74rem;color:var(--text-muted);margin-top:2px">${countSharedSections(draftShared)} de ${SHAREABLE_SECTIONS.length} compartidas</div>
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
            <strong>Siempre privados (no se comparten):</strong> Calendario, apariencia y preferencias, clave API de Gemini, borrador del Simulador de salario y tablas de IRPF locales.
          </div>
        </div>
        ` : ''}

        <div id="household-modal-err" class="alert-box alert-error hidden"></div>

        <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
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
    const n = countSharedSections(draftShared);
    if (countEl) {
      countEl.textContent = `${n} de ${SHAREABLE_SECTIONS.length} compartidas`;
    }
    document.querySelectorAll('.hh-section-cb').forEach(cb => {
      const key = cb.dataset.section;
      cb.checked = Boolean(draftShared[key]);
    });
    document.querySelectorAll('.hh-share-row').forEach(row => {
      const on = Boolean(draftShared[row.dataset.section]);
      row.style.borderColor = on ? 'color-mix(in srgb, var(--primary) 45%, var(--border))' : 'var(--border)';
      row.style.background = on ? 'color-mix(in srgb, var(--primary) 7%, var(--bg-card))' : 'var(--bg-subtle)';
    });
    if (activateBtn && isOwnerView) activateBtn.textContent = getPrimaryLabel();
  };

  syncShareUi();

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

  document.querySelectorAll('.hh-section-cb').forEach(cb => {
    cb.onchange = () => {
      draftShared[cb.dataset.section] = cb.checked;
      errBox.classList.add('hidden');
      syncShareUi();
    };
  });

  const shareAllBtn = document.getElementById('btn-hh-share-all');
  if (shareAllBtn) {
    shareAllBtn.onclick = () => {
      SHAREABLE_SECTIONS.forEach(sec => { draftShared[sec.key] = true; });
      errBox.classList.add('hidden');
      syncShareUi();
    };
  }

  const shareNoneBtn = document.getElementById('btn-hh-share-none');
  if (shareNoneBtn) {
    shareNoneBtn.onclick = () => {
      SHAREABLE_SECTIONS.forEach(sec => { draftShared[sec.key] = false; });
      errBox.classList.add('hidden');
      syncShareUi();
    };
  }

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
      const nextShared = normalizeSharedSections(draftShared);
      const hasSharedChanged = getSharedSectionsSignature(nextShared) !== initialSig;
      const sharedCount = countSharedSections(nextShared);

      if (code === activeCode && !hasSharedChanged) {
        closeModal();
        showToast(`Sin cambios en el hogar ${code}`);
        return;
      }
      activateBtn.disabled = true;
      activateBtn.textContent = code === activeCode ? 'Guardando...' : 'Conectando...';
      try {
        cloudState.pendingTransitionMode = (code === activeCode) ? 'update_shared_sections' : 'switch_to_household';
        await saveUserHouseholdCode(code, nextShared);
        closeModal();
        if (code === activeCode) {
          showToast(`Preferencias guardadas · ${sharedCount} de ${SHAREABLE_SECTIONS.length} compartidas`);
        } else {
          showToast(`Espacio Compartido ${code} activado (${sharedCount}/${SHAREABLE_SECTIONS.length} compartidas)`);
        }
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
        cloudState.pendingTransitionMode = 'switch_to_individual';
        await saveUserHouseholdCode('', initialShared);
        closeModal();
        showToast('Has salido del espacio compartido. Modo individual activo.');
      } catch (err) {
        leaveBtn.disabled = false;
        leaveBtn.textContent = 'Salir del espacio compartido';
        showModalErr(err?.message || 'No se pudo salir del espacio compartido.');
      }
    };
  }
}

async function saveConfigToCloud(configId, state, scopeOverride = null, targetRev = null, sharedOverride = null) {
  if (!fb.ready || !cloudState.user || !fb.db) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')) {
    return false;
  }
  const userId = cloudState.user.uid;
  const fns = fb.fns;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'finance', sharedOverride);
  const effectiveTargetRev = typeof targetRev === 'number' ? targetRev : latestFinanceSaveRev;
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
    if (configId === 'current' && scopeOverride === null) {
      cloudState.currentExists = true;
      financeCloudErrorPermanent = false;
      lastFinanceCloudErrorAt = 0;
      if (typeof targetRev === 'number') {
        syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, targetRev);
        if (targetRev >= latestFinanceSaveRev) {
          clearPendingFinanceSync(userId, activeHousehold, targetRev);
        }
      } else {
        syncedFinanceSaveRev = Math.max(syncedFinanceSaveRev, effectiveTargetRev);
        if (effectiveTargetRev >= latestFinanceSaveRev) {
          clearPendingFinanceSync(userId, activeHousehold, effectiveTargetRev);
        }
      }
    }
    if (configId === 'base' && scopeOverride === null) cloudState.baseExists = true;
    if (configId === 'current' && scopeOverride === null) {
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
    if (configId === 'current' && scopeOverride === null) {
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
  if (!fb.ready || !cloudState.user || !fb.db) return false;
  if (currentCloudWriteInFlight) {
    currentCloudWriteQueued = true;
    return false;
  }
  currentCloudWriteInFlight = true;
  let ok = true;
  try {
    do {
      currentCloudWriteQueued = false;
      const userId = cloudState.user?.uid;
      if (!userId || !fb.ready || !fb.db) break;
      const revAtStart = latestFinanceSaveRev;
      const pending = readPendingFinanceSync(userId);
      const revToClear = Math.max(revAtStart, pending?.rev || 0);
      const snapshot = clone(financeState);
      ok = await saveConfigToCloud('current', snapshot, null, revToClear);
      if (!ok) break;
    } while (currentCloudWriteQueued || latestFinanceSaveRev > syncedFinanceSaveRev);
  } finally {
    currentCloudWriteInFlight = false;
  }
  return ok;
}

function scheduleCloudFinanceSave(immediate = false) {
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = null;
  if (!cloudState.user) return;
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
    notes: String(record?.notes || '').slice(0, 500)
  };
}

async function savePayslipToCloud(record, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !record) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(record.id || uid('pay')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `pay_${Date.now()}`;
  if (scopeOverride === null) queueCollectionOp('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
    if (scopeOverride === null) clearCollectionOp('payslips', safeId, 'upsert', userId, activeHousehold, sharedOverride);
    return true;
  } catch (err) {
    console.error('Error subiendo nómina a Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

async function deletePayslipFromCloud(payslipId, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !payslipId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) return false;
  clearTimeout(payslipCloudTimers[payslipId]);
  delete payslipCloudTimers[payslipId];
  delete payslipCloudMeta[payslipId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  if (!/^[a-zA-Z0-9_-]+$/.test(payslipId)) return false;
  if (scopeOverride === null) queueCollectionOp('payslips', payslipId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'payslips', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'payslips', payslipId));
    if (scopeOverride === null) clearCollectionOp('payslips', payslipId, 'delete', userId, activeHousehold, sharedOverride);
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
    subDebts: safeSubs
  };
}

async function saveDebtToCloud(debt, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !debt) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('debts')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(debt.id || uid('debt')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `debt_${Date.now()}`;
  if (scopeOverride === null) queueCollectionOp('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
    if (scopeOverride === null) clearCollectionOp('debts', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
  queueCollectionOp('debts', debt.id, 'upsert', cloudState.user.uid, cloudState.householdCode);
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

async function deleteDebtFromCloud(debtId, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !debtId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('debts')) return false;
  clearTimeout(debtCloudTimers[debtId]);
  delete debtCloudTimers[debtId];
  delete debtCloudMeta[debtId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  if (!/^[a-zA-Z0-9_-]+$/.test(debtId)) return false;
  if (scopeOverride === null) queueCollectionOp('debts', debtId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'debts', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'debts', debtId));
    if (scopeOverride === null) clearCollectionOp('debts', debtId, 'delete', userId, activeHousehold, sharedOverride);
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
    coverImage: g.coverImage || ''
  };
}

async function saveSavingsGoalToCloud(goal, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !goal) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('savings')) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(goal.id || uid('sav')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `sav_${Date.now()}`;
  if (scopeOverride === null) queueCollectionOp('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
    if (scopeOverride === null) clearCollectionOp('savings', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
  queueCollectionOp('savings', goal.id, 'upsert', cloudState.user.uid, cloudState.householdCode);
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

async function deleteSavingsGoalFromCloud(goalId, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !goalId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('savings')) return false;
  clearTimeout(savingsCloudTimers[goalId]);
  delete savingsCloudTimers[goalId];
  delete savingsCloudMeta[goalId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  if (!/^[a-zA-Z0-9_-]+$/.test(goalId)) return false;
  if (scopeOverride === null) queueCollectionOp('savings', goalId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'savings', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'savingsGoals', goalId));
    if (scopeOverride === null) clearCollectionOp('savings', goalId, 'delete', userId, activeHousehold, sharedOverride);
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

async function saveLoanSimulationToCloud(sim, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !sim) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('loans')) return false;
  const mutable = buildLoanSimulationMutablePayload(sim);
  if (!mutable) return false;
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  const safeId = String(sim.id || uid('loan')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `loan_${Date.now()}`;
  if (scopeOverride === null) queueCollectionOp('loans', safeId, 'upsert', userId, activeHousehold, sharedOverride);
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
    if (scopeOverride === null) clearCollectionOp('loans', safeId, 'upsert', userId, activeHousehold, sharedOverride);
    return true;
  } catch (err) {
    console.error('Error guardando simulación de préstamo en Firestore:', err);
    lastCollectionCloudErrorAt = Date.now();
    return false;
  }
}

async function deleteLoanSimulationFromCloud(loanId, scopeOverride = null, sharedOverride = null) {
  if (!cloudState.user || !loanId) return false;
  if (scopeOverride === null && typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('loans')) return false;
  delete loanCloudMeta[loanId];
  const userId = cloudState.user.uid;
  const activeHousehold = scopeOverride !== null ? scopeOverride : cloudState.householdCode;
  if (!/^[a-zA-Z0-9_-]+$/.test(loanId)) return false;
  if (scopeOverride === null) queueCollectionOp('loans', loanId, 'delete', userId, activeHousehold, sharedOverride);
  if (!fb.ready || !fb.db) return false;
  const fns = fb.fns;
  const scopeSegs = getSectionScopeSegments(userId, activeHousehold, 'loans', sharedOverride);
  try {
    await fns.deleteDoc(fns.doc(fb.db, ...scopeSegs, 'loanSimulations', loanId));
    if (scopeOverride === null) clearCollectionOp('loans', loanId, 'delete', userId, activeHousehold, sharedOverride);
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
  const bucket = getPendingCollectionBucket(col, userId, activeHousehold, sharedOverride);
  if (bucket.upserts.length === 0 && bucket.deletes.length === 0) return;

  for (const id of bucket.deletes) {
    if (col === 'payslips') await deletePayslipFromCloud(id, activeHousehold, sharedOverride);
    else if (col === 'debts') await deleteDebtFromCloud(id, activeHousehold, sharedOverride);
    else if (col === 'savings') await deleteSavingsGoalFromCloud(id, activeHousehold, sharedOverride);
    else if (col === 'loans') await deleteLoanSimulationFromCloud(id, activeHousehold, sharedOverride);
  }
  for (const id of bucket.upserts) {
    if (col === 'payslips') {
      const rec = payslips.find(p => String(p.id) === id);
      if (rec) await savePayslipToCloud(rec, activeHousehold, sharedOverride);
      else clearCollectionOp('payslips', id, 'upsert', userId, activeHousehold, sharedOverride);
    } else if (col === 'debts') {
      const rec = debts.find(d => String(d.id) === id);
      if (rec) await saveDebtToCloud(rec, activeHousehold, sharedOverride);
      else clearCollectionOp('debts', id, 'upsert', userId, activeHousehold, sharedOverride);
    } else if (col === 'savings') {
      const rec = savingsGoals.find(g => String(g.id) === id);
      if (rec) await saveSavingsGoalToCloud(rec, activeHousehold, sharedOverride);
      else clearCollectionOp('savings', id, 'upsert', userId, activeHousehold, sharedOverride);
    } else if (col === 'loans') {
      const rec = loanSimulations.find(l => String(l.id) === id);
      if (rec) await saveLoanSimulationToCloud(rec, activeHousehold, sharedOverride);
      else clearCollectionOp('loans', id, 'upsert', userId, activeHousehold, sharedOverride);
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
  const hasPendingFinance = cloudSyncTimer || hasPendingFinanceSyncForScope(userId, activeHousehold) || latestFinanceSaveRev > syncedFinanceSaveRev;
  if (canRetryFinance && (hasPendingFinance || (forceRetry && cloudState.status === 'error'))) {
    await flushCurrentFinanceToCloud();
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
    queueCollectionOp('debts', id, 'upsert', userId, activeHousehold);
  });
  Object.keys(savingsCloudTimers).forEach(id => {
    clearTimeout(savingsCloudTimers[id]);
    delete savingsCloudTimers[id];
    queueCollectionOp('savings', id, 'upsert', userId, activeHousehold);
  });
  if (collectionsFlushInFlight) return;
  if (!forceRetry && Date.now() - lastCollectionCloudErrorAt <= 15000) return;
  collectionsFlushInFlight = true;
  try {
    await flushPendingCollectionOps('payslips', activeHousehold);
    await flushPendingCollectionOps('debts', activeHousehold);
    await flushPendingCollectionOps('savings', activeHousehold);
    await flushPendingCollectionOps('loans', activeHousehold);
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
  const activeShared = normalizeSharedSections(sharedSectionsInput !== null ? sharedSectionsInput : cloudState.sharedSections);
  const financeSegs = getSectionScopeSegments(userId, householdCode, 'finance', activeShared);
  const payslipsSegs = getSectionScopeSegments(userId, householdCode, 'payslips', activeShared);
  const debtsSegs = getSectionScopeSegments(userId, householdCode, 'debts', activeShared);
  const loansSegs = getSectionScopeSegments(userId, householdCode, 'loans', activeShared);
  const savingsSegs = getSectionScopeSegments(userId, householdCode, 'savings', activeShared);
  const isInHousehold = key => Boolean(householdCode && isValidHouseholdCode(householdCode) && activeShared[key]);

  // Watch household metadata & current user's membership doc for live role/revocation updates
  if (householdCode && isValidHouseholdCode(householdCode)) {
    const metaRef = fns.doc(fb.db, 'households', householdCode, 'meta', 'config');
    cloudUnsubs.push(fns.onSnapshot(metaRef, metaSnap => {
      if (gen !== scopeAttachGen) return;
      if (metaSnap.exists()) {
        const md = metaSnap.data() || {};
        cloudState.householdMetaExists = true;
        cloudState.householdOwnerUid = md.ownerUid || '';
        if (md.ownerUid === userId) {
          cloudState.householdRole = 'owner';
        }
      } else {
        cloudState.householdMetaExists = false;
        cloudState.householdOwnerUid = '';
        cloudState.householdRole = 'owner';
      }
      renderAuthAndSyncUI();
    }, () => {}));

    const myMemberRef = fns.doc(fb.db, 'households', householdCode, 'members', userId);
    cloudUnsubs.push(fns.onSnapshot(myMemberRef, memSnap => {
      if (gen !== scopeAttachGen) return;
      if (!memSnap.exists()) return;
      const md = memSnap.data() || {};
      if (md.status === 'revoked') {
        showToast('Tu acceso al espacio compartido fue quitado. Volviste al modo individual.');
        cloudState.pendingTransitionMode = 'switch_to_individual';
        saveUserHouseholdCode('', defaultSharedSections()).catch(() => {});
        return;
      }
      if (md.role === 'owner' || md.role === 'editor' || md.role === 'viewer') {
        cloudState.householdRole = md.role;
      }
      renderAuthAndSyncUI();
      if (uiPrefs.activeTab === 'RESUMEN') renderResumenTab();
    }, () => {}));
  } else {
    cloudState.householdMetaExists = false;
    cloudState.householdOwnerUid = '';
    cloudState.householdRole = 'owner';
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
    if (transitionMode === 'initial') return true;
    if (transitionMode === 'switch_to_household') return isInHousehold(key) && shouldSeedHousehold;
    return false;
  };

  let firstCurrent = true;
  let firstBase = true;
  let firstPayslips = true;
  let firstDebts = true;
  let firstSavings = true;
  let firstLoans = true;

  const currentRef = fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'current');
  cloudUnsubs.push(fns.onSnapshot(currentRef, snap => {
    if (gen !== scopeAttachGen) return;
    const hasPendingLocal = hasPendingFinanceSyncForScope(userId, householdCode) || (latestFinanceSaveRev > syncedFinanceSaveRev);
    if (snap.exists()) {
      cloudState.currentExists = true;
      if (hasPendingLocal) {
        firstCurrent = false;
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
      if (!snap.metadata.hasPendingWrites && cloudState.status !== 'error' && !financeCloudErrorPermanent && (firstCurrent || Date.now() > suppressCloudPushUntil)) {
        const cloudData = snap.data();
        financeState = normalizeFinanceState(cloudData);
        saveLocalFinanceState();
        const activeTag = document.activeElement?.tagName;
        if (firstCurrent || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA')) {
          renderActiveTab();
        } else {
          if (uiPrefs.activeTab === 'SUELDO') refreshSalaryLiveTotals();
          else if (uiPrefs.activeTab === 'PRESUPUESTO') refreshBudgetLiveTotals();
        }
      }
    } else if (firstCurrent) {
      cloudState.currentExists = false;
      firstCurrent = false;
      saveConfigToCloud('current', financeState, householdCode, null, activeShared);
      return;
    }
    firstCurrent = false;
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

  const baseRef = fns.doc(fb.db, ...financeSegs, 'financeConfigs', 'base');
  cloudUnsubs.push(fns.onSnapshot(baseRef, snap => {
    if (gen !== scopeAttachGen) return;
    if (snap.exists()) {
      cloudState.baseExists = true;
      const normBase = normalizeFinanceState(snap.data());
      try { localStorage.setItem(KEYS.BASE, JSON.stringify(normBase)); } catch (_) {}
    } else if (firstBase && shouldSeedSection('finance')) {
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
  cloudUnsubs.push(fns.onSnapshot(payslipsQuery, snap => {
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
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now()
      };
    });
    payslipCloudMeta = nextMeta;

    if (firstPayslips && cloudList.length === 0 && shouldSeedSection('payslips') && seedPayslipsSnapshot.length > 0) {
      seedPayslipsSnapshot.forEach(p => savePayslipToCloud(p, householdCode, activeShared));
    } else {
      const hasPendingPayslips = hasPendingCollectionOps('payslips', userId, householdCode, activeShared);
      payslips = applyPendingCollectionOverlay('payslips', cloudList, payslips, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      savePayslips();
      if (uiPrefs.activeTab === 'NOMINAS') renderPayslipsTab();
      if (hasPendingPayslips && !collectionsFlushInFlight) {
        flushPendingCollectionOps('payslips', householdCode, activeShared);
      }
    }
    firstPayslips = false;
  }, err => {
    console.warn('Snapshot payslips error:', err);
  }));

  const debtsCol = fns.collection(fb.db, ...debtsSegs, 'debts');
  cloudUnsubs.push(fns.onSnapshot(debtsCol, snap => {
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
        subDebts: Array.isArray(data.subDebts) ? data.subDebts : [],
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAtMillis: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      });
    }).sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));

    debtCloudMeta = nextMeta;

    if (firstDebts && cloudList.length === 0 && shouldSeedSection('debts') && seedDebtsSnapshot.length > 0) {
      seedDebtsSnapshot.forEach(d => saveDebtToCloud(d, householdCode, activeShared));
    } else if (!snap.metadata.hasPendingWrites && (firstDebts || Date.now() > suppressCloudPushUntil)) {
      const hasPendingDebts = hasPendingCollectionOps('debts', userId, householdCode, activeShared);
      debts = applyPendingCollectionOverlay('debts', cloudList, debts, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      const purgedOnSync = purgeSettledDebts(true);
      if (!purgedOnSync.changed) saveDebts();
      if (firstDebts) {
        applyDueMonthlyDebtReductions(true);
      }
      const activeTag = document.activeElement?.tagName;
      if (uiPrefs.activeTab === 'DEUDAS') {
        if (firstDebts || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA')) {
          renderDebtsTab();
        } else {
          refreshDebtLiveTotals();
        }
      }
      if (hasPendingDebts && !collectionsFlushInFlight) {
        flushPendingCollectionOps('debts', householdCode, activeShared);
      }
    }
    firstDebts = false;
  }, err => {
    console.warn('Snapshot debts error:', err);
  }));

  const loansCol = fns.collection(fb.db, ...loansSegs, 'loanSimulations');
  cloudUnsubs.push(fns.onSnapshot(loansCol, snap => {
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
    } else if (!snap.metadata.hasPendingWrites) {
      const hasPendingLoans = hasPendingCollectionOps('loans', userId, householdCode, activeShared);
      loanSimulations = applyPendingCollectionOverlay('loans', cloudList, loanSimulations, userId, householdCode, activeShared)
        .sort((a, b) => (b.updatedAtMillis || b.createdAtMillis || 0) - (a.updatedAtMillis || a.createdAtMillis || 0));
      saveLoanSimulations();
      if (hasPendingLoans && !collectionsFlushInFlight) {
        flushPendingCollectionOps('loans', householdCode, activeShared);
      }
    }
    firstLoans = false;
  }, err => {
    console.warn('Snapshot loanSimulations error:', err);
  }));

  const savingsCol = fns.collection(fb.db, ...savingsSegs, 'savingsGoals');
  cloudUnsubs.push(fns.onSnapshot(savingsCol, snap => {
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
        createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
        updatedAtMillis: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now()
      });
    }).sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));

    savingsCloudMeta = nextMeta;

    if (firstSavings && cloudList.length === 0 && shouldSeedSection('savings') && seedSavingsSnapshot.length > 0) {
      seedSavingsSnapshot.forEach(g => saveSavingsGoalToCloud(g, householdCode, activeShared));
    } else if (!snap.metadata.hasPendingWrites && (firstSavings || Date.now() > suppressCloudPushUntil)) {
      const hasPendingSavings = hasPendingCollectionOps('savings', userId, householdCode, activeShared);
      savingsGoals = applyPendingCollectionOverlay('savings', cloudList, savingsGoals, userId, householdCode, activeShared)
        .sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));
      saveSavingsGoals();
      const activeTag = document.activeElement?.tagName;
      if (uiPrefs.activeTab === 'AHORROS' && (firstSavings || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
        renderSavingsTab();
      }
      if (hasPendingSavings && !collectionsFlushInFlight) {
        flushPendingCollectionOps('savings', householdCode, activeShared);
      }
    }
    firstSavings = false;
  }, err => {
    console.warn('Snapshot savingsGoals error:', err);
  }));
}

function attachCloudListeners(user) {
  clearCloudListeners();
  if (!fb.ready || !fb.db || !user) return;
  const fns = fb.fns;
  const userId = user.uid;
  const settingsRef = fns.doc(fb.db, 'users', userId, 'profile', 'settings');

  profileUnsub = fns.onSnapshot(settingsRef, snap => {
    const data = snap.exists() ? (snap.data() || {}) : {};
    const rawCode = normalizeHouseholdCode(data.householdCode);
    const nextCode = isValidHouseholdCode(rawCode) ? rawCode : '';
    const nextShared = normalizeSharedSections(data.sharedSections);
    const nextSig = getSharedSectionsSignature(nextShared);
    const nextScope = nextCode ? `households:${nextCode}|${nextSig}` : `users:${userId}`;

    if (!cloudState.profileLoaded || cloudState.activeScope !== nextScope) {
      const prevCode = cloudState.householdCode;
      const transitionMode = cloudState.profileLoaded
        ? (cloudState.pendingTransitionMode || (
            !nextCode ? 'switch_to_individual'
            : (prevCode === nextCode ? 'update_shared_sections' : 'switch_to_household')
          ))
        : 'initial';
      cloudState.pendingTransitionMode = 'initial';
      cloudState.profileLoaded = true;
      cloudState.householdCode = nextCode;
      cloudState.sharedSections = nextShared;
      cloudState.activeScope = nextScope;
      cloudState.status = 'syncing';
      renderAuthAndSyncUI();
      if (typeof renderActiveTab === 'function') renderActiveTab();
      attachDataListeners(user, nextCode, transitionMode, nextShared);
    }
  }, err => {
    console.warn('Snapshot profile/settings error (usando modo individual):', err);
    if (!cloudState.profileLoaded) {
      cloudState.profileLoaded = true;
      cloudState.householdCode = '';
      cloudState.sharedSections = defaultSharedSections();
      cloudState.activeScope = `users:${userId}`;
      renderAuthAndSyncUI();
      if (typeof renderActiveTab === 'function') renderActiveTab();
      attachDataListeners(user, '', 'initial', defaultSharedSections());
    }
  });

  let firstAppearance = true;
  const appearanceRef = fns.doc(fb.db, 'users', userId, 'profile', 'appearance');
  appearanceUnsub = fns.onSnapshot(appearanceRef, snap => {
    if (!cloudState.user || cloudState.user.uid !== userId) return;
    if (snap.exists()) {
      appearanceCloudExists = true;
      if (hasPendingAppearanceSync(userId) || appearanceCloudTimer) {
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
          const hasCloudCalSync = Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncEnabled')
            || Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncStart')
            || Object.prototype.hasOwnProperty.call(data.uiPrefs, 'calSyncEnd');
          const keepStartupTab = uiPrefs.startupTab;
          const keepHomeMigrated = Boolean(uiPrefs.homeTabMigrated);
          const cleanPrefs = sanitizeCloudUiPrefs(data.uiPrefs);
          uiPrefs = {
            ...defaultUiPrefs(),
            ...cleanPrefs,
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
            calSyncExpanded: keepCalSyncExpanded
          };
        }
        saveCustomization(true);
        saveUiPrefs(true);
        applyCustomizationStyles();
        applyPrivacyModeUi();
        applyTabVisibility();
        renderActiveTab();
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
      if (hasPendingCalendarSync(userId) || calendarCloudTimer) {
        firstCalendar = false;
        if (!calendarCloudInFlight && (Date.now() - calendarCloudErrorAt > 15000)) {
          flushCalendarToCloud();
        }
        return;
      }
      if (!snap.metadata.hasPendingWrites) {
        const data = snap.data() || {};
        calendarState = normalizeCalendarState(data);
        saveCalendarState(false, true);
        if (typeof applyCalendarSyncToAllProfiles === 'function') {
          applyCalendarSyncToAllProfiles();
        }
        const activeTag = document.activeElement?.tagName;
        if (uiPrefs.activeTab === 'CALENDARIO' && (firstCalendar || (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA'))) {
          renderCalendarTab();
        }
      }
    } else if (firstCalendar) {
      calendarCloudExists = false;
      flushCalendarToCloud();
    }
    firstCalendar = false;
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
    renderActiveTab();
    if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
    else if (uiPrefs.activeTab === 'NOMINAS') renderPayslipsTab();
    else if (uiPrefs.activeTab === 'SIMULADOR') renderSimulatorTab();
    else if (uiPrefs.activeTab === 'CALENDARIO') renderCalendarTab();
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
        cloudState = {
          status: 'syncing',
          user,
          error: '',
          currentExists: false,
          baseExists: false,
          householdCode: '',
          householdMetaExists: false,
          householdOwnerUid: '',
          householdRole: 'owner',
          sharedSections: defaultSharedSections(),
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
          householdMetaExists: false,
          householdOwnerUid: '',
          householdRole: 'owner',
          sharedSections: defaultSharedSections(),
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
          hasPendingFinanceSyncForScope(uid, cloudState.householdCode) ||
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
        cloudState.sharedSections = defaultSharedSections();
        customization = defaultCustomization();
        loadPreferencesFromStorage(null);
        loadGuestSessionData(true);
        showEntryGate('choose');
        applyCustomizationStyles();
        applyPrivacyModeUi();
        applyTabVisibility();
        renderActiveTab();
        if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
        else if (uiPrefs.activeTab === 'NOMINAS') renderPayslipsTab();
        else if (uiPrefs.activeTab === 'SIMULADOR') renderSimulatorTab();
        else if (uiPrefs.activeTab === 'CALENDARIO') renderCalendarTab();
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

