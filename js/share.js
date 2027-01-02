// =========================================================
// SHARING: PUBLIC APP LINK, SECURE HOUSEHOLD INVITES & QR,
// AND MONTHLY SUMMARY PNG GENERATOR
// =========================================================

let pendingInviteToken = '';
let pendingInvitePromptShown = false;

const SHARE_APP_TEXT = 'Te comparto mi app de finanzas personales. Se abre e instala desde el navegador.';
const INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{24,64}$/;

// =========================================================
// 1. PUBLIC APP URL & NATIVE SHARE
// =========================================================
function getPublicAppUrl(loc = (typeof window !== 'undefined' ? window.location : null)) {
  if (!loc) return '';
  try {
    const origin = String(loc.origin || '').trim();
    const pathname = String(loc.pathname || '/').trim() || '/';
    if (!origin || origin === 'null') return '';
    return `${origin}${pathname}`;
  } catch (_) {
    return '';
  }
}

async function copyTextWithFallback(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  if (!ok) throw new Error('No se pudo copiar al portapapeles.');
  return true;
}

async function shareApp() {
  const url = getPublicAppUrl();
  if (!url) {
    showToast('Publica la app en una URL web para poder compartir el enlace.');
    return { mode: 'unavailable', url: '' };
  }
  if (navigator.share && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'Finanzas Personales',
        text: SHARE_APP_TEXT,
        url
      });
      return { mode: 'share', url };
    } catch (err) {
      if (err && err.name === 'AbortError') return { mode: 'cancelled', url };
    }
  }
  try {
    await copyTextWithFallback(url);
    showToast('Enlace de la app copiado al portapapeles');
    return { mode: 'clipboard', url };
  } catch (_) {
    showToast(`Enlace público: ${url}`);
    return { mode: 'fallback_toast', url };
  }
}

// =========================================================
// 2. HOUSEHOLD PERMISSIONS & SECURE INVITES
// =========================================================
function isValidInviteTokenClient(token) {
  return typeof token === 'string' && INVITE_TOKEN_REGEX.test(token);
}

function generateInviteToken() {
  const bytes = new Uint8Array(32);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Tu navegador no admite generación segura de enlaces.');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function buildInviteUrl(token) {
  const base = getPublicAppUrl();
  if (!base || !isValidInviteTokenClient(token)) return '';
  return `${base}?invite=${encodeURIComponent(token)}`;
}

function extractPendingInviteFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('invite') || '').trim();
    if (!raw) {
      // v179: sin ?invite= igual se recupera la guardada en sesión
      // (redirect de Google / recarga tras limpiar la URL).
      const saved = sessionStorage.getItem('economia_pending_invite') || '';
      if (isValidInviteTokenClient(saved)) { pendingInviteToken = saved; return saved; }
      return '';
    }
    params.delete('invite');
    const cleanQuery = params.toString();
    const cleanUrl = window.location.pathname + (cleanQuery ? `?${cleanQuery}` : '') + window.location.hash;
    history.replaceState(null, '', cleanUrl);
    if (isValidInviteTokenClient(raw)) {
      pendingInviteToken = raw;
      try { sessionStorage.setItem('economia_pending_invite', raw); } catch (_) {}
      return raw;
    }
    // v179: token inválido en la URL no cae al guardado en sesión.
    clearPendingInviteToken();
    showToast('El enlace de invitación no tiene un formato válido.');
    return '';
  } catch (_) {}
  // v178: recuperar tras redirect de Google / recarga.
  try {
    const saved = sessionStorage.getItem('economia_pending_invite') || '';
    if (isValidInviteTokenClient(saved)) { pendingInviteToken = saved; return saved; }
  } catch (_) {}
  return '';
}
function clearPendingInviteToken() {
  pendingInviteToken = '';
  pendingInvitePromptShown = false;
  try { sessionStorage.removeItem('economia_pending_invite'); } catch (_) {}
}

function isHouseholdMetaProtected() {
  return Boolean(cloudState.user && getMembershipHouseholdCode() && cloudState.householdMetaExists);
}

function isCurrentUserHouseholdOwner() {
  if (!cloudState.user || !getMembershipHouseholdCode()) return false;
  // v178: sin meta cargada no asumir titular (un viewer veía controles
  // de titular antes de precargar la membresía). v311: la excepción es
  // la prueba local de titular ya confirmado en este dispositivo.
  return typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown();
}

function isCurrentSectionReadOnly(sectionKey) {
  // v175: en vista Propio householdCode efectivo es '' y todo es editable.
  if (!cloudState.user || !cloudState.householdCode) return false;
  // v178: calendario no está en sections; su nivel manda igual.
  if (sectionKey !== 'calendar' && sectionKey !== 'supermarkets' && !isSectionShared(sectionKey)) return false;
  if (sectionKey === 'calendar' && getEffectiveShareLevels().calendar === 'none') return false;
  if (sectionKey === 'supermarkets' && getEffectiveShareLevels().supermarkets === 'none') return false;
  // v311: el titular nunca es solo-ver, ni con la meta todavía sin
  // cargar (prueba local de titular confirmado en este dispositivo).
  if (cloudState.householdOwnerUid === cloudState.user.uid) return false;
  if (typeof isHouseholdOwnerKnown === 'function' && isHouseholdOwnerKnown()) return false;
  // v179: hay membresía pero meta/rol no cargaron: solo ver.
  if (!cloudState.householdMetaExists) return true;
  if (cloudState.householdRole === 'viewer') return true;
  // v177: con nivel «solo total» no se edita lo que no se ve en detalle.
  // En finance, si sueldo o presupuesto no son detalle, la vista es
  // filtrada y tampoco se edita (pisaría el detalle del titular).
  const lv = getEffectiveShareLevels();
  if (sectionKey === 'finance') return !(lv.salary === 'detail' && lv.budget === 'detail');
  const tab = SECTION_TO_TAB[sectionKey];
  return tab ? lv[tab] !== 'detail' : false;
}

function getOwnerDisplayLabel(user) {
  if (!user) return 'Titular del hogar';
  const name = String(user.displayName || '').trim();
  if (name) return name.slice(0, 80);
  const email = String(user.email || '').trim();
  if (email && email.includes('@')) {
    return email.split('@')[0].slice(0, 80);
  }
  return 'Titular del hogar';
}

function getRoleLabelEs(role) {
  if (role === 'owner') return 'Titular';
  if (role === 'editor') return 'Puede editar';
  return 'Solo ver';
}

function formatSectionsSummaryEs(sectionsMap, levelsMap = null) {
  if (levelsMap || (sectionsMap && SHAREABLE_TABS.some(t => SHARE_LEVELS.includes(sectionsMap[t.key])))) {
    return formatShareLevelsSummaryEs(levelsMap || sectionsMap, sectionsMap);
  }
  const norm = normalizeSharedSections(sectionsMap);
  const labels = SHAREABLE_SECTIONS.filter(s => norm[s.key]).map(s => s.label);
  if (labels.length === 0) return 'Ninguna sección';
  if (labels.length === SHAREABLE_SECTIONS.length) return 'Todas las secciones';
  return labels.join(', ');
}

function formatInviteExpiryEs(expiresAt) {
  const ms = expiresAt?.toMillis ? expiresAt.toMillis() : (expiresAt instanceof Date ? expiresAt.getTime() : Number(expiresAt) || 0);
  if (!ms) return '';
  const diff = ms - Date.now();
  if (diff <= 0) return 'Vencida';
  const hours = Math.round(diff / 3600000);
  if (hours < 24) return hours <= 1 ? 'Vence en menos de 1 h' : `Vence en ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Vence en 1 día' : `Vence en ${days} días`;
}

function householdOpTimeout(promise, label, ms = 12000) {
  // v315: ninguna lectura/escritura del hogar puede dejar el modal
  // en «Cargando hogar…» para siempre; si tarda, error visible.
  return Promise.race([promise, new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`El hogar tardó demasiado (${label}). Revisá tu conexión y volvé a guardar.`)), ms))]);
}

async function ensureHouseholdMetaAndOwner(householdCode) {
  if (!fb.ready || !fb.db || !cloudState.user) {
    throw new Error('Debes iniciar sesión con Google.');
  }
  const cleanCode = normalizeHouseholdCode(householdCode);
  if (!isValidHouseholdCode(cleanCode)) {
    throw new Error('Código de Hogar inválido.');
  }
  const fns = fb.fns;
  const user = cloudState.user;
  const metaRef = fns.doc(fb.db, 'households', cleanCode, 'meta', 'config');
  const memberRef = fns.doc(fb.db, 'households', cleanCode, 'members', user.uid);
  const metaSnap = await householdOpTimeout(fns.getDoc(metaRef), 'leer configuración');

  if (metaSnap.exists()) {
    const data = metaSnap.data() || {};
    cloudState.householdMetaExists = true;
    cloudState.householdOwnerUid = data.ownerUid || '';
    if (data.ownerUid !== user.uid) {
      if (typeof clearHouseholdOwnerProof === 'function') clearHouseholdOwnerProof(user.uid, cleanCode);
      throw new Error('Solo la persona titular del espacio compartido puede gestionar invitaciones y accesos.');
    }
    cloudState.householdRole = 'owner';
    if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(user.uid, cleanCode);
    if (data.shareLevels) {
      cloudState.householdShareLevels = normalizeShareLevels(data.shareLevels, data.sections);
    } else {
      // Migración v177/v178: derivar de sections guardadas, nunca del
      // estado local (podía ser detalle en todo y abrir de más).
      cloudState.householdShareLevels = normalizeShareLevels(null, data.sections);
      fns.updateDoc(metaRef, {
        shareLevels: cloudState.householdShareLevels,
        sections: shareLevelsToSections(cloudState.householdShareLevels),
        updatedAt: fns.serverTimestamp()
      }).catch(() => {});
    }
    // Si el documento del titular se borró, recrearlo: la lista de
    // personas y el respaldo de niveles dependen de él.
    const memberSnap = await householdOpTimeout(fns.getDoc(memberRef), 'leer membresía');
    if (!memberSnap.exists()) {
      await householdOpTimeout(fns.setDoc(memberRef, {
        userId: user.uid,
        displayName: getOwnerDisplayLabel(user),
        email: String(user.email || '').slice(0, 120),
        role: 'owner',
        sections: shareLevelsToSections(cloudState.householdShareLevels),
        shareLevels: normalizeShareLevels(cloudState.householdShareLevels),
        inviteToken: '',
        status: 'active',
        accessCustomized: false,
        joinedAt: fns.serverTimestamp(),
        updatedAt: fns.serverTimestamp()
      }), 'recrear titular');
    }
    return data;
  }

  // v179: sin meta solo reclama el titular legado (su documento de
  // miembro role=owner). Sin ese documento el hogar puede existir con
  // miembros/datos ajenos: no se reclama a ciegas.
  const existingMemberSnap = await householdOpTimeout(fns.getDoc(memberRef), 'leer membresía');
  if (!existingMemberSnap.exists() || existingMemberSnap.data()?.role !== 'owner'
      || existingMemberSnap.data()?.status !== 'active') {
    throw new Error('Este espacio compartido está protegido. Pide un enlace de invitación o código QR al titular.');
  }
  const claimLevels = normalizeShareLevels(
    existingMemberSnap.data().shareLevels, existingMemberSnap.data().sections);
  cloudState.householdShareLevels = claimLevels;
  const batch = fns.writeBatch(fb.db);
  const ownerLabel = getOwnerDisplayLabel(user);
  batch.set(metaRef, {
    ownerUid: user.uid,
    ownerLabel,
    shareLevels: claimLevels,
    sections: shareLevelsToSections(claimLevels),
    createdAt: fns.serverTimestamp(),
    updatedAt: fns.serverTimestamp()
  });
  batch.set(memberRef, {
    userId: user.uid,
    displayName: ownerLabel,
    email: String(user.email || '').slice(0, 120),
    role: 'owner',
    sections: shareLevelsToSections(claimLevels),
    shareLevels: claimLevels,
    inviteToken: '',
    status: 'active',
    accessCustomized: false,
    joinedAt: existingMemberSnap.data().joinedAt || fns.serverTimestamp(),
    updatedAt: fns.serverTimestamp()
  });
  await householdOpTimeout(batch.commit(), 'crear configuración');

  cloudState.householdMetaExists = true;
  cloudState.householdOwnerUid = user.uid;
  cloudState.householdRole = 'owner';
  if (typeof rememberHouseholdOwnerProof === 'function') rememberHouseholdOwnerProof(user.uid, cleanCode);
  return { ownerUid: user.uid, ownerLabel };
}

async function createHouseholdInvite({ role, sections, shareLevels, singleUse, expiresHours }) {
  if (!fb.ready || !fb.db || !cloudState.user) {
    throw new Error('Debes iniciar sesión con Google para crear invitaciones.');
  }
  const householdCode = getMembershipHouseholdCode();
  if (!isValidHouseholdCode(householdCode)) {
    throw new Error('Primero activa un Espacio Compartido / Hogar.');
  }
  const cleanLevels = normalizeShareLevels(shareLevels, sections);
  const cleanSections = shareLevelsToSections(cleanLevels);
  if (countSharedLevels(cleanLevels) === 0) {
    throw new Error('Selecciona al menos una sección para compartir en la invitación.');
  }

  await ensureHouseholdMetaAndOwner(householdCode);

  const fns = fb.fns;
  const user = cloudState.user;
  const token = generateInviteToken();
  const safeRole = role === 'editor' ? 'editor' : 'viewer';
  const safeSingle = Boolean(singleUse);
  const safeMaxUses = safeSingle ? 1 : 5;
  // v179: tope 29 días, con margen frente al límite de 30 de las
  // reglas si el reloj del dispositivo va adelantado.
  const safeHours = clamp(Math.round(Number(expiresHours) || 48), 1, 24 * 29);
  const expiresAtDate = new Date(Date.now() + safeHours * 3600000);

  const inviteUrl = buildInviteUrl(token);
  if (!inviteUrl) throw new Error('Publica la app en una URL web para poder invitar con enlace y QR.');
  const inviteRef = fns.doc(fb.db, 'householdInvites', token);
  await fns.setDoc(inviteRef, {
    householdId: householdCode,
    ownerUid: user.uid,
    ownerLabel: getOwnerDisplayLabel(user),
    role: safeRole,
    sections: cleanSections,
    shareLevels: cleanLevels,
    accessCustomized: getShareLevelsSignature(cleanLevels) !== getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels)),
    ...(getShareLevelsSignature(cleanLevels) !== getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels))
      ? { accessCeilingLevels: cleanLevels } : {}),
    singleUse: safeSingle,
    maxUses: safeMaxUses,
    usedCount: 0,
    status: 'active',
    lastAcceptedBy: '',
    expiresAt: fns.Timestamp.fromDate(expiresAtDate),
    createdAt: fns.serverTimestamp(),
    updatedAt: fns.serverTimestamp()
  });

  if (typeof scheduleHouseholdSummaryPublish === 'function') scheduleHouseholdSummaryPublish(true);
  if (typeof scheduleCalendarCloudSave === 'function') scheduleCalendarCloudSave(true);
  return {
    token,
    url: inviteUrl,
    role: safeRole,
    sections: cleanSections,
    shareLevels: cleanLevels,
    accessCustomized: getShareLevelsSignature(cleanLevels) !== getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels)),
    ...(getShareLevelsSignature(cleanLevels) !== getShareLevelsSignature(normalizeShareLevels(cloudState.householdShareLevels))
      ? { accessCeilingLevels: cleanLevels } : {}),
    singleUse: safeSingle,
    maxUses: safeMaxUses,
    expiresAt: expiresAtDate
  };
}

async function listOwnerInvites(householdCode) {
  if (!fb.ready || !fb.db || !cloudState.user || !isValidHouseholdCode(householdCode)) return [];
  const fns = fb.fns;
  const q = fns.query(
    fns.collection(fb.db, 'householdInvites'),
    fns.where('ownerUid', '==', cloudState.user.uid)
  );
  const snap = await fns.getDocs(q);
  const list = [];
  snap.forEach(d => {
    const data = d.data() || {};
    if (data.householdId === householdCode) {
      list.push({ token: d.id, ...data });
    }
  });
  return list.sort((a, b) => {
    const am = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
    const bm = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
    return bm - am;
  });
}

async function revokeHouseholdInvite(token) {
  if (!fb.ready || !fb.db || !cloudState.user || !isValidInviteTokenClient(token)) {
    throw new Error('Invitación no válida.');
  }
  const fns = fb.fns;
  const ref = fns.doc(fb.db, 'householdInvites', token);
  await fns.updateDoc(ref, {
    status: 'revoked',
    updatedAt: fns.serverTimestamp()
  });
}

async function listHouseholdMembers(householdCode) {
  if (!fb.ready || !fb.db || !cloudState.user || !isValidHouseholdCode(householdCode)) return [];
  const fns = fb.fns;
  const col = fns.collection(fb.db, 'households', householdCode, 'members');
  const snap = await fns.getDocs(col);
  const list = [];
  snap.forEach(d => list.push({ id: d.id, ...(d.data() || {}) }));
  return list.sort((a, b) => {
    if (a.role === 'owner' && b.role !== 'owner') return -1;
    if (b.role === 'owner' && a.role !== 'owner') return 1;
    if (a.status === 'active' && b.status !== 'active') return -1;
    if (b.status === 'active' && a.status !== 'active') return 1;
    return String(a.displayName || '').localeCompare(String(b.displayName || ''));
  });
}

async function updateHouseholdMemberAccess(householdCode, memberUid, updates) {
  if (!fb.ready || !fb.db || !cloudState.user) throw new Error('Sesión requerida.');
  const fns = fb.fns;
  const ref = fns.doc(fb.db, 'households', householdCode, 'members', memberUid);
  const payload = { updatedAt: fns.serverTimestamp() };
  if (updates.role === 'viewer' || updates.role === 'editor') payload.role = updates.role;
  if (updates.status === 'active' || updates.status === 'revoked') payload.status = updates.status;
  if (updates.shareLevels) {
    payload.shareLevels = normalizeShareLevels(updates.shareLevels, updates.sections);
    payload.sections = shareLevelsToSections(payload.shareLevels);
    // v179: guardar sin cambiar niveles (solo el rol) no personaliza
    // ni destruye el techo: se conserva lo que ya tenía la persona.
    let preserved = false;
    if (typeof updates.accessCustomized !== 'boolean') {
      try {
        const curSnap = await fns.getDoc(ref);
        if (curSnap.exists()) {
          const cur = curSnap.data() || {};
          const curLevels = normalizeShareLevels(cur.shareLevels, cur.sections);
          if (getShareLevelsSignature(curLevels) === getShareLevelsSignature(payload.shareLevels)) {
            payload.accessCustomized = Boolean(cur.accessCustomized);
            if (payload.accessCustomized && cur.accessCeilingLevels) {
              payload.accessCeilingLevels = normalizeShareLevels(cur.accessCeilingLevels, cur.sections);
            }
            preserved = true;
          }
        }
      } catch (_) { /* sin lectura previa se trata como cambio */ }
    }
    if (!preserved) payload.accessCustomized = updates.accessCustomized !== false;
  } else if (updates.sections) {
    payload.sections = normalizeSharedSections(updates.sections);
    payload.shareLevels = sectionsToShareLevels(payload.sections);
    payload.accessCustomized = updates.accessCustomized !== false;
  } else {
    // v179: revocar/cambiar rol a un miembro legado sin shareLevels
    // incluía solo status y las reglas lo denegaban por inconsistente.
    try {
      const curSnap = await fns.getDoc(ref);
      if (curSnap.exists()) {
        const cur = curSnap.data() || {};
        payload.shareLevels = normalizeShareLevels(cur.shareLevels, cur.sections);
        payload.sections = shareLevelsToSections(payload.shareLevels);
        if (typeof updates.accessCustomized === 'boolean') {
          payload.accessCustomized = updates.accessCustomized;
        } else if (typeof cur.accessCustomized === 'boolean') {
          payload.accessCustomized = cur.accessCustomized;
        }
        if (payload.accessCustomized && cur.accessCeilingLevels) {
          payload.accessCeilingLevels = normalizeShareLevels(cur.accessCeilingLevels, cur.sections);
        }
      }
    } catch (_) { /* las reglas permiten pasar a revoked sin esto */ }
    if (typeof updates.accessCustomized === 'boolean' && !('accessCustomized' in payload)) {
      payload.accessCustomized = updates.accessCustomized;
    }
  }
  if (payload.accessCustomized && payload.shareLevels && !payload.accessCeilingLevels) {
    payload.accessCeilingLevels = payload.shareLevels;
  } else if (payload.accessCustomized === false && typeof fns.deleteField === 'function') {
    payload.accessCeilingLevels = fns.deleteField();
  }
  await fns.updateDoc(ref, payload);
}

async function removeHouseholdMember(householdCode, memberUid) {
  await updateHouseholdMemberAccess(householdCode, memberUid, { status: 'revoked' });
}


/* v177: editar en vivo qué se comparte. Actualiza meta, TODOS los
   miembros activos y las invitaciones activas en un batch: nadie tiene
   que salir ni volver a aceptar nada; el listener de membresía de cada
   cuenta re-alcanza sus datos al instante.
   Antes de subir una sección a detalle se siembra el hogar con los
   datos actuales del titular (si estaba en «no compartir», vivían en
   su cuenta propia y el miembro vería el hogar vacío). */
async function seedHouseholdSectionsForLevels(prevLevels, nextLevels, householdCode) {
  const user = cloudState.user;
  if (!user) return;
  // v179: sembrar espera la primera carga del alcance; sembrar desde
  // estado sin cargar pisaba el hogar con datos locales viejos y el
  // barrido de obsoletos borraba docs que aún no habían llegado.
  if (typeof householdFirstLoadPending !== 'undefined'
      && householdFirstLoadPending && householdFirstLoadPending.size > 0) {
    const deadline = Date.now() + 15000;
    while (householdFirstLoadPending.size > 0 && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 250));
    }
    if (householdFirstLoadPending.size > 0) {
      throw new Error('Todavía se están cargando los datos del hogar. Esperá unos segundos y volvé a guardar.');
    }
  }
  // v178: sembrar solo none->detalle (el detalle ya vive en el hogar si
  // estaba en solo total; resembrar pisaba datos del hogar con el estado
  // local). Calendario summary->detalle sí siembra: su resumen no tiene días.
  const newlyDetail = tab => prevLevels[tab] === 'none' && nextLevels[tab] === 'detail';
  const jobs = [];
  if ((newlyDetail('salary') || newlyDetail('budget')) && typeof saveConfigToCloud === 'function') {
    jobs.push(saveConfigToCloud('current', financeState, householdCode, null, nextLevels)
      .then(ok => { if (!ok) throw new Error('No se pudo sembrar sueldo/presupuesto en el hogar.'); }));
  }
  const seedCollection = (tab, colName, list, saveFn) => {
    if (!newlyDetail(tab)) return;
    (list || []).forEach(x => jobs.push(saveFn(x, householdCode, nextLevels)
      .then(ok => { if (ok === false) throw new Error(`No se pudo sembrar ${tab} en el hogar.`); })));
    // Borrar ítems viejos del hogar que ya no existen: si no, al volver
    // a compartir detalle resucitan deudas/metas eliminadas.
    if (fb.ready && fb.db) {
      const keep = new Set((list || []).map(x => safeCollectionDocId(x.id)));
      jobs.push(fb.fns.getDocs(fb.fns.collection(fb.db, 'households', householdCode, colName))
        .then(snap => {
          const stale = [];
          snap.forEach(d => { if (!keep.has(d.id)) stale.push(d.ref); });
          if (!stale.length) return null;
          // v179: borrado de obsoletos troceado (límite de 500/batch).
          return (async () => {
            for (let i = 0; i < stale.length; i += 400) {
              const batch = fb.fns.writeBatch(fb.db);
              stale.slice(i, i + 400).forEach(ref => batch.delete(ref));
              await batch.commit();
            }
          })();
        }));
    }
  };
  seedCollection('payslips', 'payslips', payslips, savePayslipToCloud);
  seedCollection('debts', 'debts', debts, saveDebtToCloud);
  seedCollection('savings', 'savingsGoals', savingsGoals, saveSavingsGoalToCloud);
  if (prevLevels.calendar !== 'detail' && nextLevels.calendar === 'detail' && fb.ready && fb.db) {
    const payload = sanitizeCalendarForCloud(calendarState);
    jobs.push(fb.fns.setDoc(
      fb.fns.doc(fb.db, 'households', householdCode, 'calendar', 'main'),
      { userId: user.uid, tags: payload.tags, days: payload.days, paydayRule: payload.paydayRule, warranties: payload.warranties, updatedAt: fb.fns.serverTimestamp() },
      { merge: true }
    ));
  }
  // v178: los fallos se propagan; antes se concedía detalle con el
  // hogar vacío o viejo y nadie se enteraba.
  if (jobs.length) await Promise.all(jobs);
}

async function applyHouseholdShareLevelsLive(nextLevelsInput) {
  if (!fb.ready || !fb.db || !cloudState.user) throw new Error('Sesión requerida.');
  const householdCode = getMembershipHouseholdCode();
  if (!isValidHouseholdCode(householdCode)) throw new Error('No hay un hogar activo.');
  await ensureHouseholdMetaAndOwner(householdCode);
  const prevLevels = normalizeShareLevels(cloudState.householdShareLevels);
  const nextLevels = normalizeShareLevels(nextLevelsInput);
  const nextSections = shareLevelsToSections(nextLevels);
  await seedHouseholdSectionsForLevels(prevLevels, nextLevels, householdCode);
  const fns = fb.fns;
  // v179: listar invitaciones falla cerrado: si no se pueden leer,
  // no se aplica la bajada a medias dejando invitaciones con el
  // acceso anterior.
  const [members, invites] = await householdOpTimeout(Promise.all([
    listHouseholdMembers(householdCode),
    listOwnerInvites(householdCode)
  ]), 'leer personas e invitaciones');
  // v179: edición en vivo troceada (límite de 500 escrituras/batch).
  const pendingWrites = [];
  const batchUpdate = (ref, data) => { pendingWrites.push({ ref, data }); };
  // La meta va última: si un trozo falla, el global no queda bajado
  // con miembros/invitaciones todavía sin bajar.
  const metaWrite = {
    ref: fns.doc(fb.db, 'households', householdCode, 'meta', 'config'),
    data: {
      shareLevels: nextLevels,
      sections: nextSections,
      updatedAt: fns.serverTimestamp()
    }
  };
  // v178: acceso personalizado por persona/invitación no se pisa al
  // editar el global: nunca sube por encima de lo personalizado, pero
  // sí baja (privacidad). Quien no está personalizado sigue al global.
  const rank = { none: 0, summary: 1, detail: 2 };
  const ceilingOf = current => normalizeShareLevels(
    current?.accessCeilingLevels || current?.shareLevels, current?.sections);
  const cappedLevels = current => {
    // v179: el techo personalizado sobrevive a una bajada global.
    const cur = ceilingOf(current);
    const out = {};
    SHAREABLE_TABS.forEach(t => {
      out[t.key] = rank[cur[t.key]] <= rank[nextLevels[t.key]] ? cur[t.key] : nextLevels[t.key];
    });
    // v314: las reglas exigen las 8 claves (incl. simulator); sin ella
    // el batch entero denegaba con miembros personalizados.
    out.simulator = 'none';
    return out;
  };
  members.forEach(m => {
    if (!m.id) return;
    if (m.role !== 'owner' && m.status !== 'active') return;
    const customized = Boolean(m.role !== 'owner' && m.accessCustomized);
    const levels = customized ? cappedLevels(m) : nextLevels;
    batchUpdate(fns.doc(fb.db, 'households', householdCode, 'members', m.id), {
      sections: shareLevelsToSections(levels),
      shareLevels: levels,
      // v179: no perder la marca aunque hoy coincida con el global.
      accessCustomized: customized,
      ...(customized ? { accessCeilingLevels: ceilingOf(m) }
        : (typeof fns.deleteField === 'function' ? { accessCeilingLevels: fns.deleteField() } : {})),
      updatedAt: fns.serverTimestamp()
    });
  });
  invites.filter(inv => {
    const expMs = inv.expiresAt?.toMillis ? inv.expiresAt.toMillis() : 0;
    return inv.status === 'active' && (!expMs || expMs > Date.now())
      && (Number(inv.usedCount) || 0) < (Number(inv.maxUses) || 1);
  }).forEach(inv => {
    const levels = inv.accessCustomized ? cappedLevels(inv) : nextLevels;
    batchUpdate(fns.doc(fb.db, 'householdInvites', inv.token), {
      sections: shareLevelsToSections(levels),
      shareLevels: levels,
      accessCustomized: Boolean(inv.accessCustomized),
      ...(inv.accessCustomized ? { accessCeilingLevels: ceilingOf(inv) }
        : (typeof fns.deleteField === 'function' ? { accessCeilingLevels: fns.deleteField() } : {})),
      updatedAt: fns.serverTimestamp()
    });
  });
  pendingWrites.push(metaWrite);
  // v179: pestaña que baja a «no compartir» borra su resumen viejo.
  SHAREABLE_TABS.forEach(t => {
    if (nextLevels[t.key] === 'none' && prevLevels[t.key] !== 'none') {
      pendingWrites.push({
        ref: fns.doc(fb.db, 'households', householdCode, 'summaries', t.key),
        delete: true
      });
    }
  });
  for (let i = 0; i < pendingWrites.length; i += 400) {
    const batch = fns.writeBatch(fb.db);
    pendingWrites.slice(i, i + 400).forEach(w => {
      if (w.delete) batch.delete(w.ref);
      else batch.update(w.ref, w.data);
    });
    await householdOpTimeout(batch.commit(), 'guardar niveles');
  }
  // v315: verificar en la nube antes de decir «guardado». Si la meta
  // no refleja la selección, error visible en vez de perderla al salir.
  const verifySnap = await householdOpTimeout(
    fns.getDoc(fns.doc(fb.db, 'households', householdCode, 'meta', 'config')),
    'verificar niveles');
  const savedLevels = verifySnap.exists()
    ? normalizeShareLevels(verifySnap.data()?.shareLevels, verifySnap.data()?.sections)
    : null;
  if (!savedLevels || getShareLevelsSignature(savedLevels) !== getShareLevelsSignature(nextLevels)) {
    throw new Error('La selección no quedó guardada en la nube. Volvé a guardar.');
  }
  cloudState.householdMetaExists = true;
  cloudState.householdOwnerUid = cloudState.user.uid;
  cloudState.householdShareLevels = nextLevels;
  // El puntero propio del titular guarda su acceso (detalle en todo),
  // no lo que comparte: si no, su propia app se filtraría a sí mismo.
  if (typeof saveUserHouseholdCode === 'function') {
    await saveUserHouseholdCode(householdCode,
      shareLevelsToSections(detailShareLevels()), detailShareLevels());
  }
  if (typeof scheduleHouseholdSummaryPublish === 'function') {
    scheduleHouseholdSummaryPublish(true);
  }
  return { levels: nextLevels, membersUpdated: members.filter(m => m.status === 'active' && m.role !== 'owner').length };
}

/* v177: panel «solo total» de una pestaña. Lee únicamente el documento
   resumen; el detalle ni siquiera llega a esta cuenta. */
const SUMMARY_TAB_BY_UI_TAB = {
  NOMINAS: 'payslips', DEUDAS: 'debts', AHORROS: 'savings',
  CALENDARIO: 'calendar', SUPERMERCADOS: 'supermarkets'
};
function summaryTabForUiTab(uiTab) {
  if (!cloudState.householdCode || isOwnDataView()) return null;
  if (cloudState.householdOwnerUid === cloudState.user?.uid || isHouseholdOwnerKnown()) return null;
  const tab = SUMMARY_TAB_BY_UI_TAB[uiTab];
  if (!tab) return null;
  return getEffectiveShareLevels()[tab] === 'summary' ? tab : null;
}
function renderHouseholdSummaryPanel(tabKey) {
  const meta = SHAREABLE_TABS.find(t => t.key === tabKey) || { label: 'Sección' };
  const sum = (typeof householdSummary !== 'undefined' && householdSummary) ? householdSummary : null;
  const data = sum ? sum[tabKey] : null;
  let body = '';
  if (!data) {
    body = `<p style="font-size:0.88rem;color:var(--text-muted);line-height:1.5">
      Todavía no llegó el resumen. El titular tiene que abrir la app una vez
      para publicarlo; después se actualiza en vivo.</p>`;
  } else if (tabKey === 'payslips') {
    body = summaryStatRows([
      ['Nóminas guardadas', String(data.count || 0)],
      ['Última nómina', data.lastPeriod || '—'],
      ['Neto de la última', fmt(data.lastNet || 0)]
    ]);
  } else if (tabKey === 'debts') {
    body = summaryStatRows([
      ['Deudas activas', String(data.count || 0)],
      ['Total pendiente', fmt(data.totalRemaining || 0)],
      ['Cuota mensual total', fmt(data.totalMonthly || 0)]
    ]);
  } else if (tabKey === 'savings') {
    const pct = data.totalTarget > 0 ? Math.min(100, Math.round((data.totalSaved / data.totalTarget) * 100)) : 0;
    body = summaryStatRows([
      ['Metas de ahorro', String(data.count || 0)],
      ['Total ahorrado', fmt(data.totalSaved || 0)],
      ['Objetivo total', fmt(data.totalTarget || 0)],
      ['Progreso', `${pct} %`]
    ]);
  } else if (tabKey === 'supermarkets') {
    body = summaryStatRows([
      ['Tickets guardados', String(data.ticketCount || 0)],
      ['Gasto del último mes', formatEuro(data.monthTotal || 0)],
      ['Último ticket', data.lastDate || '—']
    ]);
  } else if (tabKey === 'calendar') {
    const tagRows = Array.isArray(data.tagCounts)
      ? data.tagCounts.map(t => [String(t?.name || 'Etiqueta'), Number(t?.count) || 0])
      : Object.entries(data.tagCounts || {});
    const rows = tagRows
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => [name, `${count} día${count === 1 ? '' : 's'}`]);
    body = summaryStatRows([['Días marcados', String(data.markedDays || 0)], ...rows]);
  }
  return `
    <div class="card" style="margin:12px">
      <div class="card-header"><span>${esc(meta.label)} · Solo total</span></div>
      <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.5;margin:0 0 10px">
        El titular comparte solo el resumen de esta pestaña, sin el detalle.
        Tus datos propios están en la vista «Propio».</p>
      ${body}
    </div>`;
}
function summaryStatRows(rows) {
  return `<div style="display:flex;flex-direction:column;gap:8px">${rows.map(([label, value]) => `
    <div style="display:flex;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid var(--border);border-radius:12px;background:var(--bg-subtle)">
      <span style="font-size:0.86rem;color:var(--text-muted)">${esc(label)}</span>
      <strong style="font-size:0.95rem;color:var(--text-main)">${esc(value)}</strong>
    </div>`).join('')}</div>`;
}

function renderInviteShareResultModal(invite) {
  const root = document.getElementById('modal-root');
  let qrSvg = '';
  try {
    qrSvg = window.QRCodeGen ? window.QRCodeGen.renderSvg(invite.url, 210) : '';
  } catch (err) {
    qrSvg = `<div style="font-size:0.78rem;color:var(--rose);padding:12px">No se pudo generar el QR: ${esc(err.message)}</div>`;
  }

  root.innerHTML = `
    <div class="modal-backdrop" id="inv-res-backdrop">
      <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
        <div class="share-modal-head">
          <div>
            <div class="modal-title">Invitación lista</div>
            <div class="share-modal-sub">${esc(getRoleLabelEs(invite.role))} · ${esc(formatInviteExpiryEs(invite.expiresAt))} · ${invite.singleUse ? 'Un solo uso' : `Hasta ${invite.maxUses} usos`}</div>
          </div>
          <button class="icon-btn" id="inv-res-close" type="button" aria-label="Cerrar">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>

        <div class="invite-qr-frame">
          ${qrSvg}
        </div>

        <div class="invite-summary-chips">
          <span class="pill-badge badge-emerald">${esc(getRoleLabelEs(invite.role))}</span>
          <span class="pill-badge" style="background:var(--bg-subtle);color:var(--text-main);border:1px solid var(--border)">${esc(formatSectionsSummaryEs(invite.sections, invite.shareLevels))}</span>
        </div>

        <div class="invite-url-note">
          Este enlace usa un token privado y <strong>no expone tu código de hogar</strong>. Quien lo abra deberá iniciar sesión con Google y aceptar la invitación.
        </div>

        <input class="input" type="text" readonly value="${esc(invite.url)}" id="inv-res-url" aria-label="Enlace de invitación" style="font-size:0.78rem" />

        <div class="modal-actions share-actions-stack">
          <button class="btn btn-primary" id="inv-res-share" type="button">Compartir enlace</button>
          <button class="btn btn-tonal" id="inv-res-copy" type="button">Copiar enlace</button>
          <button class="btn btn-ghost" id="inv-res-manage" type="button">Ver invitaciones y accesos</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('inv-res-close').onclick = closeModal;
  document.getElementById('inv-res-backdrop').onclick = e => { if (e.target.id === 'inv-res-backdrop') closeModal(); };
  document.getElementById('inv-res-url').onclick = e => e.target.select();
  document.getElementById('inv-res-copy').onclick = async () => {
    try {
      await copyTextWithFallback(invite.url);
      showToast('Enlace de invitación copiado');
    } catch (_) {
      showToast('No se pudo copiar el enlace.');
    }
  };
  document.getElementById('inv-res-share').onclick = async () => {
    if (navigator.share && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Invitación a espacio compartido',
          text: `Te invito a mi espacio compartido en Finanzas Personales (${getRoleLabelEs(invite.role)}).`,
          url: invite.url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    try {
      await copyTextWithFallback(invite.url);
      showToast('Enlace de invitación copiado');
    } catch (_) {}
  };
  document.getElementById('inv-res-manage').onclick = () => openHouseholdModal();
}

function openCreateInviteModal() {
  if (!cloudState.user || !getMembershipHouseholdCode()) {
    showToast('Activa primero un Espacio Compartido / Hogar.');
    return;
  }
  const root = document.getElementById('modal-root');
  const draftLevels = normalizeShareLevels(cloudState.householdShareLevels);
  let draftRole = 'viewer';
  let draftSingleUse = true;
  let draftExpiryHours = 48;

  const sectionsHtml = SHAREABLE_TABS.map(tab => `
    <div class="hh-share-row" data-inv-sec="${tab.key}" style="align-items:center">
      <div style="flex:1;min-width:0">
        <div style="font-size:0.84rem;font-weight:700;color:var(--text-main)">${esc(tab.label)}</div>
        <div style="font-size:0.74rem;color:var(--text-muted)">${esc(tab.summaryDesc)}</div>
      </div>
      <select class="input inv-level-sel" data-tab="${tab.key}" aria-label="Nivel para ${esc(tab.label)}" style="width:auto;min-width:132px">
        <option value="none" ${draftLevels[tab.key] === 'none' ? 'selected' : ''}>No compartir</option>
        <option value="summary" ${draftLevels[tab.key] === 'summary' ? 'selected' : ''}>Solo total</option>
        <option value="detail" ${draftLevels[tab.key] === 'detail' ? 'selected' : ''}>Detalle completo</option>
      </select>
    </div>
  `).join('');

  root.innerHTML = `
    <div class="modal-backdrop" id="inv-cfg-backdrop">
      <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
        <div class="share-modal-head">
          <div>
            <div class="modal-title">Invitar a mi espacio</div>
            <div class="share-modal-sub">Crea un enlace seguro con código QR</div>
          </div>
          <button class="icon-btn" id="inv-cfg-close" type="button" aria-label="Cerrar">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main)">Permiso de la persona invitada</div>
          <div class="pill-row">
            <button type="button" class="choice-pill selected" data-inv-role="viewer">Solo ver</button>
            <button type="button" class="choice-pill" data-inv-role="editor">Editar</button>
          </div>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main)">Qué se comparte por pestaña</div>
          <p style="font-size:0.78rem;color:var(--text-muted);line-height:1.45;margin:0 0 8px">
            «Solo total» manda únicamente el resumen: el detalle nunca llega a la otra cuenta.
            Después podés cambiarlo en vivo desde el hogar, sin volver a invitar.</p>
          <div style="display:flex;flex-direction:column;gap:6px">${sectionsHtml}</div>
        </div>

        <div class="field-group">
          <div class="field-label" style="color:var(--text-main)">Vencimiento y uso</div>
          <div class="pill-row">
            <button type="button" class="choice-pill" data-inv-exp="24">24 h</button>
            <button type="button" class="choice-pill selected" data-inv-exp="48">48 h</button>
            <button type="button" class="choice-pill" data-inv-exp="168">7 días</button>
          </div>
          <label class="share-toggle-row">
            <input type="checkbox" id="inv-single-use" checked style="width:20px;height:20px;accent-color:var(--primary)" />
            <span>Un solo uso (se desactiva al aceptarse)</span>
          </label>
        </div>

        <div id="inv-cfg-err" class="alert-box alert-error hidden"></div>

        <div class="modal-actions">
          <button class="btn btn-ghost" id="inv-cfg-back" type="button">Volver</button>
          <button class="btn btn-primary" id="inv-cfg-create" type="button">Generar enlace y QR</button>
        </div>
      </div>
    </div>
  `;

  const errBox = document.getElementById('inv-cfg-err');
  const showErr = msg => { errBox.textContent = msg; errBox.classList.remove('hidden'); };

  document.getElementById('inv-cfg-close').onclick = closeModal;
  document.getElementById('inv-cfg-back').onclick = () => openHouseholdModal();
  document.getElementById('inv-cfg-backdrop').onclick = e => { if (e.target.id === 'inv-cfg-backdrop') closeModal(); };

  root.querySelectorAll('[data-inv-role]').forEach(btn => {
    btn.onclick = () => {
      draftRole = btn.dataset.invRole === 'editor' ? 'editor' : 'viewer';
      root.querySelectorAll('[data-inv-role]').forEach(b => b.classList.toggle('selected', b === btn));
    };
  });

  root.querySelectorAll('[data-inv-exp]').forEach(btn => {
    btn.onclick = () => {
      draftExpiryHours = Number(btn.dataset.invExp) || 48;
      root.querySelectorAll('[data-inv-exp]').forEach(b => b.classList.toggle('selected', b === btn));
    };
  });

  root.querySelectorAll('.inv-level-sel').forEach(sel => {
    sel.onchange = () => {
      draftLevels[sel.dataset.tab] = sel.value;
      errBox.classList.add('hidden');
    };
  });

  const singleCb = document.getElementById('inv-single-use');
  singleCb.onchange = () => { draftSingleUse = singleCb.checked; };

  const createBtn = document.getElementById('inv-cfg-create');
  createBtn.onclick = async () => {
    createBtn.disabled = true;
    createBtn.textContent = 'Generando...';
    errBox.classList.add('hidden');
    try {
      const invite = await createHouseholdInvite({
        role: draftRole,
        shareLevels: draftLevels,
        singleUse: draftSingleUse,
        expiresHours: draftExpiryHours
      });
      renderInviteShareResultModal(invite);
    } catch (err) {
      createBtn.disabled = false;
      createBtn.textContent = 'Generar enlace y QR';
      showErr(err?.message || 'No se pudo generar la invitación.');
    }
  };
}

async function acceptPendingInvite(token, inviteData) {
  if (!fb.ready || !fb.db || !cloudState.user) {
    throw new Error('Debes iniciar sesión con Google para aceptar la invitación.');
  }
  const fns = fb.fns;
  const user = cloudState.user;
  // v179: releer antes de aceptar; si el titular cambió rol/niveles
  // desde que se mostró el aviso, no se acepta a ciegas: se vuelve a
  // mostrar con lo nuevo.
  const freshInviteSnap = await fns.getDoc(fns.doc(fb.db, 'householdInvites', token));
  if (!freshInviteSnap.exists()) {
    throw new Error('Esta invitación ya no existe.');
  }
  const freshInviteData = freshInviteSnap.data() || {};
  const inviteTerms = (d = {}) => [
    d.householdId || '', d.role === 'editor' ? 'editor' : 'viewer',
    getShareLevelsSignature(normalizeShareLevels(d.shareLevels, d.sections)),
    d.accessCustomized ? 'custom' : 'global',
    d.accessCustomized
      ? getShareLevelsSignature(normalizeShareLevels(d.accessCeilingLevels || d.shareLevels, d.sections))
      : ''
  ].join('|');
  if (inviteTerms(freshInviteData) !== inviteTerms(inviteData)) {
    const changedErr = new Error('La invitación cambió desde que se mostró. Revisá el acceso nuevo antes de aceptar.');
    changedErr.code = 'invite-changed';
    throw changedErr;
  }
  inviteData = freshInviteData;
  const householdId = inviteData.householdId;
  const inviteRef = fns.doc(fb.db, 'householdInvites', token);
  const memberRef = fns.doc(fb.db, 'households', householdId, 'members', user.uid);
  const settingsRef = fns.doc(fb.db, 'users', user.uid, 'profile', 'settings');
  const inviteLevels = normalizeShareLevels(inviteData.shareLevels, inviteData.sections);
  const inviteSections = shareLevelsToSections(inviteLevels);
  const inviteRole = inviteData.role === 'editor' ? 'editor' : 'viewer';

  const previousCode = (typeof getMembershipHouseholdCode === 'function')
    ? getMembershipHouseholdCode() : '';
  const wasPreviousOwner = Boolean(previousCode && previousCode !== householdId
    && cloudState.householdOwnerUid === user.uid);
  // Lote B: confirmar pendientes y cachear Propio antes de entrar.
  try {
    await Promise.race([
      flushAllPendingCloudOps(),
      new Promise(resolve => setTimeout(resolve, 3500))
    ]);
  } catch (_) {}
  if (typeof cacheOwnScopeBeforeEnter === 'function') cacheOwnScopeBeforeEnter(householdId);
  const existingMember = await fns.getDoc(memberRef);
  const existing = existingMember.exists() ? (existingMember.data() || {}) : null;
  const existingLevels = existing ? normalizeShareLevels(existing.shareLevels, existing.sections) : null;
  const sameAccess = Boolean(existing && existing.status === 'active'
    && existing.role === inviteRole
    && getShareLevelsSignature(existingLevels) === getShareLevelsSignature(inviteLevels));

  // Lote B: salir del hogar anterior sin tragar el error. Si falla,
  // se avisa, se bloquea ese código (opt-out) y se purgan sus
  // pendientes para no re-entrar ni escribir huérfano.
  const leavePreviousHousehold = async () => {
    if (!previousCode || previousCode === householdId || wasPreviousOwner) return '';
    if (typeof purgeHouseholdPendings === 'function') {
      purgeHouseholdPendings(user.uid, previousCode);
    }
    try {
      await fns.deleteDoc(fns.doc(fb.db, 'households', previousCode, 'members', user.uid));
      return '';
    } catch (err) {
      if (typeof setHouseholdOptOut === 'function') setHouseholdOptOut(user.uid, previousCode);
      console.warn('No se pudo salir del hogar anterior:', err?.code || err);
      return err?.message || 'No se pudo salir del hogar anterior.';
    }
  };

  if (sameAccess) {
    // Ya es miembro con el mismo acceso: solo reparar el puntero, sin
    // consumir la invitación.
    if (typeof saveUserHouseholdCode === 'function') {
      await saveUserHouseholdCode(householdId, inviteSections, inviteLevels);
    }
    const previousLeaveError = await leavePreviousHousehold();
    if (typeof rememberDataView === 'function') rememberDataView(user.uid, 'shared', householdId);
    if (typeof clearHouseholdOptOut === 'function') clearHouseholdOptOut(user.uid, householdId);
    if (typeof writeHouseholdIndex === 'function') writeHouseholdIndex(user.uid, householdId, inviteSections, inviteLevels);
    if (typeof rememberHouseholdPointer === 'function') rememberHouseholdPointer(user.uid, householdId, inviteSections, inviteLevels);
    cloudState.pendingTransitionMode = 'switch_to_household';
    clearPendingInviteToken();
    pendingInvitePromptShown = false;
    if (typeof recoverHouseholdMembershipIfNeeded === 'function') {
      householdRecoveryAttemptedKey = '';
      recoverHouseholdMembershipIfNeeded(user, true);
    }
    return { householdId, role: inviteRole, sections: inviteSections, shareLevels: inviteLevels, wasPreviousOwner, previousCode, previousLeaveError };
  }

  // v177: miembro nuevo, revocado que vuelve con invitación nueva, o
  // miembro activo cuyo acceso cambia con esta invitación. Todo en una
  // transacción que relee la invitación: dos aceptaciones simultáneas
  // de un enlace de un solo uso ya no pueden entrar las dos.
  const settingsSnap = await fns.getDoc(settingsRef);
  const existingSettings = settingsSnap.exists() ? (settingsSnap.data() || {}) : {};
  // v178: rol/niveles salen de la invitación FRESCA releída en la
  // transacción, no de la captura del prompt: si el titular editó en
  // vivo entre el aviso y la aceptación, manda lo último.
  let accepted = { role: inviteRole, sections: inviteSections, shareLevels: inviteLevels };
  const applyWrites = (writer, freshInvite) => {
    const freshLevels = normalizeShareLevels(freshInvite.shareLevels, freshInvite.sections);
    const freshSections = shareLevelsToSections(freshLevels);
    const freshRole = freshInvite.role === 'editor' ? 'editor' : 'viewer';
    accepted = { role: freshRole, sections: freshSections, shareLevels: freshLevels };
    const settingsPayload = {
      userId: user.uid,
      householdCode: householdId,
      sharedSections: freshSections,
      shareLevels: freshLevels,
      updatedAt: fns.serverTimestamp()
    };
    if (!existingSettings.createdAt) settingsPayload.createdAt = fns.serverTimestamp();
    const memberPayload = {
      userId: user.uid,
      displayName: getOwnerDisplayLabel(user),
      email: String(user.email || '').slice(0, 120),
      role: freshRole,
      sections: freshSections,
      shareLevels: freshLevels,
      accessCustomized: Boolean(freshInvite.accessCustomized),
      ...(freshInvite.accessCustomized
        ? { accessCeilingLevels: normalizeShareLevels(freshInvite.accessCeilingLevels || freshInvite.shareLevels, freshInvite.sections) }
        : (typeof fns.deleteField === 'function' ? { accessCeilingLevels: fns.deleteField() } : {})),
      inviteToken: token,
      status: 'active',
      updatedAt: fns.serverTimestamp()
    };
    if (!existing || !existing.joinedAt) memberPayload.joinedAt = fns.serverTimestamp();
    const nextUsed = (Number(freshInvite.usedCount) || 0) + 1;
    const nextStatus = (freshInvite.singleUse || nextUsed >= (Number(freshInvite.maxUses) || 1)) ? 'used' : 'active';
    writer.update(inviteRef, {
      usedCount: nextUsed,
      status: nextStatus,
      lastAcceptedBy: user.uid,
      updatedAt: fns.serverTimestamp()
    });
    writer.set(memberRef, memberPayload, { merge: true });
    writer.set(settingsRef, settingsPayload, { merge: true });
  };

  if (typeof fns.runTransaction === 'function') {
    await fns.runTransaction(fb.db, async tx => {
      const freshSnap = await tx.get(inviteRef);
      if (!freshSnap.exists()) throw new Error('Esta invitación ya no existe.');
      const fresh = freshSnap.data() || {};
      const expMs = fresh.expiresAt?.toMillis ? fresh.expiresAt.toMillis() : 0;
      if (fresh.status !== 'active' || (expMs && expMs <= Date.now())
          || (Number(fresh.usedCount) || 0) >= (Number(fresh.maxUses) || 1)) {
        throw new Error('Esta invitación ya venció, fue cancelada o ya alcanzó su límite de usos.');
      }
      if (fresh.householdId !== householdId) throw new Error('Invitación no válida para este hogar.');
      if (inviteTerms(fresh) !== inviteTerms(inviteData)) {
        const changedErr = new Error('La invitación cambió desde que se mostró. Revisá el acceso nuevo antes de aceptar.');
        changedErr.code = 'invite-changed';
        throw changedErr;
      }
      applyWrites(tx, fresh);
    });
  } else {
    const batch = fns.writeBatch(fb.db);
    applyWrites(batch, inviteData);
    await batch.commit();
  }

  // v178 + lote B: cambiar de hogar sale del anterior (salvo titular)
  // y el error no se traga: vuelve en el resultado y se avisa.
  const previousLeaveError = await leavePreviousHousehold();
  if (typeof rememberDataView === 'function') rememberDataView(user.uid, 'shared', householdId);
  cloudState.pendingTransitionMode = 'switch_to_household';
  if (typeof clearHouseholdOptOut === 'function') clearHouseholdOptOut(user.uid, householdId);
  if (typeof writeHouseholdIndex === 'function') writeHouseholdIndex(user.uid, householdId, inviteSections, inviteLevels);
  if (typeof rememberHouseholdPointer === 'function') {
    rememberHouseholdPointer(user.uid, householdId, inviteSections, inviteLevels);
  }
  if (typeof recoverHouseholdMembershipIfNeeded === 'function') {
    householdRecoveryAttemptedKey = '';
    recoverHouseholdMembershipIfNeeded(user, true);
  }
  clearPendingInviteToken();
  pendingInvitePromptShown = false;
  return { householdId, role: accepted.role, sections: accepted.sections, shareLevels: accepted.shareLevels, wasPreviousOwner, previousCode, previousLeaveError };
}

function showInviteUnavailableModal(message) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="inv-err-backdrop">
      <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
        <div class="modal-title">Invitación no disponible</div>
        <div class="alert-box alert-error" style="line-height:1.45">${esc(message)}</div>
        <div class="modal-actions">
          <button class="btn btn-primary" id="inv-err-ok" type="button">Entendido</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('inv-err-ok').onclick = closeModal;
  document.getElementById('inv-err-backdrop').onclick = e => { if (e.target.id === 'inv-err-backdrop') closeModal(); };
}

let pendingInviteRetryCount = 0;
async function processPendingInviteIfReady() {
  if (!pendingInviteToken) return;
  if (pendingInvitePromptShown) {
    // v179: prompt trabado (otro modal lo reemplazó o el inicio de
    // sesión no prosperó): si ya no está en pantalla, re-procesar.
    const root = document.getElementById('modal-root');
    if (root && root.querySelector('#inv-auth-backdrop, #inv-acc-backdrop')) return;
    pendingInvitePromptShown = false;
  }
  const token = pendingInviteToken;

  if (!cloudState.user) {
    pendingInvitePromptShown = true;
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" id="inv-auth-backdrop">
        <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
          <div class="modal-title">Te invitaron a un espacio compartido</div>
          <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.45">
            Para ver y aceptar esta invitación necesitas iniciar sesión con tu cuenta de Google. No se permite entrar sin cuenta.
          </p>
          <div class="modal-actions">
            <button class="btn btn-ghost" id="inv-auth-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="inv-auth-google" type="button">Iniciar sesión con Google</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('inv-auth-cancel').onclick = () => {
      clearPendingInviteToken();
      pendingInvitePromptShown = false;
      closeModal();
    };
    document.getElementById('inv-auth-google').onclick = async () => {
      pendingInvitePromptShown = false;
      closeModal();
      await handleGoogleSignIn();
      // v179: si no quedó sesión, el aviso puede volver a procesarse.
      if (!cloudState.user && pendingInviteToken) pendingInvitePromptShown = false;
    };
    document.getElementById('inv-auth-backdrop').onclick = e => {
      if (e.target.id !== 'inv-auth-backdrop') return;
      clearPendingInviteToken();
      closeModal();
    };
    return;
  }

  if (!fb.ready || !fb.db) {
    // v179: reintentar si Firebase todavía no está listo.
    if (pendingInviteRetryCount < 20) {
      pendingInviteRetryCount += 1;
      setTimeout(() => processPendingInviteIfReady(), 800);
    }
    return;
  }
  pendingInviteRetryCount = 0;
  pendingInvitePromptShown = true;

  try {
    const fns = fb.fns;
    const invRef = fns.doc(fb.db, 'householdInvites', token);
    const snap = await fns.getDoc(invRef);
    if (!snap.exists()) {
      clearPendingInviteToken();
      showInviteUnavailableModal('Esta invitación no existe, ya fue utilizada, cancelada o venció.');
      return;
    }
    const data = snap.data() || {};
    const expMs = data.expiresAt?.toMillis ? data.expiresAt.toMillis() : 0;
    if (data.status !== 'active' || (expMs && expMs <= Date.now()) || (Number(data.usedCount) || 0) >= (Number(data.maxUses) || 1)) {
      clearPendingInviteToken();
      showInviteUnavailableModal('Esta invitación ya venció, fue cancelada o ya alcanzó su límite de usos.');
      return;
    }
    if (data.ownerUid === cloudState.user.uid) {
      clearPendingInviteToken();
      showToast('Esta invitación fue creada por tu propia cuenta.');
      return;
    }

    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop" id="inv-acc-backdrop">
        <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
          <div class="modal-title">Invitación a espacio compartido</div>
          <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.45">
            <strong>${esc(data.ownerLabel || 'Un usuario')}</strong> te invitó a su espacio compartido en Finanzas Personales.
          </p>
          <div class="invite-detail-box">
            <div class="invite-detail-row">
              <span>Permiso</span>
              <strong>${esc(getRoleLabelEs(data.role))}</strong>
            </div>
            <div class="invite-detail-row">
              <span>Secciones</span>
              <strong>${esc(formatSectionsSummaryEs(data.sections, data.shareLevels))}</strong>
            </div>
            <div class="invite-detail-row">
              <span>Vigencia</span>
              <strong>${esc(formatInviteExpiryEs(data.expiresAt))}</strong>
            </div>
          </div>
          <div id="inv-acc-err" class="alert-box alert-error hidden"></div>
          <div class="modal-actions">
            <button class="btn btn-ghost" id="inv-acc-decline" type="button">Rechazar</button>
            <button class="btn btn-primary" id="inv-acc-accept" type="button">Aceptar invitación</button>
          </div>
        </div>
      </div>
    `;

    const errBox = document.getElementById('inv-acc-err');
    document.getElementById('inv-acc-backdrop').onclick = e => {
      if (e.target.id !== 'inv-acc-backdrop') return;
      clearPendingInviteToken();
      closeModal();
    };
    document.getElementById('inv-acc-decline').onclick = () => {
      clearPendingInviteToken();
      closeModal();
      showToast('Invitación rechazada');
    };
    const acceptBtn = document.getElementById('inv-acc-accept');
    acceptBtn.onclick = async () => {
      acceptBtn.disabled = true;
      acceptBtn.textContent = 'Entrando...';
      errBox.classList.add('hidden');
      try {
        const res = await acceptPendingInvite(token, data);
        closeModal();
        showToast(res.wasPreviousOwner ? `Te uniste al espacio compartido. Tu hogar anterior ${res.previousCode} sigue existiendo y sos su titular.` : `Te uniste al espacio compartido (${getRoleLabelEs(res.role)})`);
        if (res.previousLeaveError) {
          showToast(`Ojo: no se pudo salir del hogar anterior ${res.previousCode}. Quedó bloqueado en esta cuenta para no volver a entrar solo.`);
        }
      } catch (err) {
        if (err?.code === 'invite-changed') {
          // v179: re-mostrar el aviso con los términos nuevos.
          pendingInvitePromptShown = false;
          closeModal();
          showToast(err.message);
          processPendingInviteIfReady();
          return;
        }
        acceptBtn.disabled = false;
        acceptBtn.textContent = 'Aceptar invitación';
        errBox.textContent = err?.message || 'No se pudo aceptar la invitación. Puede haber vencido o haber sido cancelada.';
        errBox.classList.remove('hidden');
      }
    };
  } catch (err) {
    // v178: error transitorio de red no quema la invitación.
    pendingInvitePromptShown = false;
    showInviteUnavailableModal('No se pudo comprobar la invitación ahora. Revisá tu conexión y volvé a abrir el enlace.');
  }
}

async function hydrateHouseholdAccessPanel(householdCode) {
  const panel = document.getElementById('hh-access-panel');
  if (!panel || !cloudState.user || !householdCode) return;

  if (!cloudState.householdMetaExists || !isCurrentUserHouseholdOwner()) {
    const roleText = cloudState.householdMetaExists ? getRoleLabelEs(cloudState.householdRole) : 'Titular / legado';
    panel.innerHTML = cloudState.householdMetaExists
      ? `<div class="hh-role-note">Tu acceso en este espacio: <strong>${esc(roleText)}</strong> · Secciones: ${esc(formatSectionsSummaryEs(getMembershipSharedSections(), getMembershipShareLevels()))}</div>`
      : '';
    return;
  }

  panel.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted);padding:6px 0">Cargando invitaciones y personas con acceso...</div>`;
  try {
    const [invites, members] = await Promise.all([
      listOwnerInvites(householdCode),
      listHouseholdMembers(householdCode)
    ]);

    const activeInvites = invites.filter(inv => {
      const expMs = inv.expiresAt?.toMillis ? inv.expiresAt.toMillis() : 0;
      return inv.status === 'active' && (!expMs || expMs > Date.now()) && (inv.usedCount || 0) < (inv.maxUses || 1);
    });

    const membersHtml = members.length === 0
      ? `<div class="hh-empty-line">Todavía no hay otras personas con acceso.</div>`
      : members.map(m => {
          const isOwner = m.role === 'owner' || m.id === cloudState.user.uid;
          const isRevoked = m.status === 'revoked';
          return `
            <div class="hh-person-row ${isRevoked ? 'is-revoked' : ''}">
              <div style="flex:1;min-width:0">
                <div class="hh-person-name">${esc(m.displayName || m.email || 'Usuario')} ${isOwner ? '<span class="pill-badge badge-emerald" style="font-size:0.65rem">Tú</span>' : ''}</div>
                <div class="hh-person-sub">
                  ${isRevoked ? 'Acceso quitado' : esc(getRoleLabelEs(m.role))} · ${esc(formatSectionsSummaryEs(m.sections, m.shareLevels))}${m.accessCustomized && !isRevoked ? ' · personalizado' : ''}
                </div>
              </div>
              ${!isOwner && !isRevoked ? `
                <button type="button" class="btn btn-ghost" data-edit-member="${esc(m.id)}" style="flex-shrink:0">Editar</button>
                <button type="button" class="btn hh-remove-btn" data-remove-member="${esc(m.id)}">Quitar</button>
              ` : ''}
            </div>
            ${!isOwner && !isRevoked ? `
            <div class="hh-member-editor hidden" data-member-editor="${esc(m.id)}" style="padding:10px 2px 14px">
              <div style="font-size:0.78rem;color:var(--text-muted);line-height:1.45;margin-bottom:8px">
                Cambios en vivo para esta persona, sin cerrar el hogar ni volver a invitarla.</div>
              <label style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px">
                <span style="font-size:0.84rem;font-weight:700">Permiso</span>
                <select class="input" data-member-role="${esc(m.id)}" style="width:auto;min-width:132px">
                  <option value="viewer" ${m.role !== 'editor' ? 'selected' : ''}>Solo ver</option>
                  <option value="editor" ${m.role === 'editor' ? 'selected' : ''}>Puede editar</option>
                </select>
              </label>
              ${SHAREABLE_TABS.map(tab => {
                const lv = normalizeShareLevels(m.shareLevels, m.sections)[tab.key];
                return `<label style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px">
                  <span style="font-size:0.84rem">${esc(tab.label)}</span>
                  <select class="input" data-member-level="${esc(m.id)}:${tab.key}" style="width:auto;min-width:132px">
                    <option value="none" ${lv === 'none' ? 'selected' : ''}>No compartir</option>
                    <option value="summary" ${lv === 'summary' ? 'selected' : ''}>Solo total</option>
                    <option value="detail" ${lv === 'detail' ? 'selected' : ''}>Detalle completo</option>
                  </select>
                </label>`;
              }).join('')}
              <button type="button" class="btn btn-primary" data-save-member="${esc(m.id)}" style="width:100%;margin-top:6px">Guardar en vivo</button>
            </div>` : ''}
          `;
        }).join('');

    const invitesHtml = activeInvites.length === 0
      ? `<div class="hh-empty-line">Sin invitaciones activas.</div>`
      : activeInvites.map(inv => `
          <div class="hh-person-row">
            <div style="flex:1;min-width:0">
              <div class="hh-person-name">${esc(getRoleLabelEs(inv.role))} · ${inv.singleUse ? '1 uso' : `${inv.usedCount || 0}/${inv.maxUses} usos`}</div>
              <div class="hh-person-sub">${esc(formatInviteExpiryEs(inv.expiresAt))} · ${esc(formatSectionsSummaryEs(inv.sections, inv.shareLevels))}</div>
            </div>
            <button type="button" class="btn btn-ghost" data-show-invite="${esc(inv.token)}" style="flex-shrink:0">Ver QR</button>
            <button type="button" class="btn hh-remove-btn" data-revoke-invite="${esc(inv.token)}">Cancelar</button>
          </div>
        `).join('');

    panel.innerHTML = `
      <div class="hh-access-section">
        <div class="hh-access-title">Personas con acceso</div>
        <div class="hh-access-list">${membersHtml}</div>
      </div>
      <div class="hh-access-section">
        <div class="hh-access-title">Invitaciones activas</div>
        <div class="hh-access-list">${invitesHtml}</div>
      </div>
    `;

    panel.querySelectorAll('[data-show-invite]').forEach(btn => {
      btn.onclick = () => {
        const inv = activeInvites.find(i => i.token === btn.dataset.showInvite);
        if (!inv) return;
        renderInviteShareResultModal({
          token: inv.token, url: buildInviteUrl(inv.token), role: inv.role,
          sections: inv.sections, shareLevels: inv.shareLevels,
          singleUse: inv.singleUse, maxUses: inv.maxUses,
          expiresAt: inv.expiresAt?.toDate ? inv.expiresAt.toDate() : inv.expiresAt
        });
      };
    });
    panel.querySelectorAll('[data-revoke-invite]').forEach(btn => {
      btn.onclick = async () => {
        const tok = btn.dataset.revokeInvite;
        btn.disabled = true;
        btn.textContent = '...';
        try {
          await revokeHouseholdInvite(tok);
          showToast('Invitación cancelada');
          hydrateHouseholdAccessPanel(householdCode);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Cancelar';
          showToast(err?.message || 'No se pudo cancelar la invitación.');
        }
      };
    });

    panel.querySelectorAll('[data-remove-member]').forEach(btn => {
      btn.onclick = () => {
        const memberUid = btn.dataset.removeMember;
        showConfirmDialog({
          title: '¿Quitar acceso a esta persona?',
          message: 'Perderá inmediatamente el acceso. Si tiene un enlace de invitación de varios usos vigente, podría volver a entrar: cancelá también las invitaciones activas.',
          confirmLabel: 'Quitar acceso',
          isDestructive: true,
          // v179: el confirm reemplaza el modal Hogar; reabrirlo.
          onCancel: () => { if (typeof openHouseholdModal === 'function') openHouseholdModal(); },
          onConfirm: async () => {
            try {
              await removeHouseholdMember(householdCode, memberUid);
              showToast('Acceso revocado correctamente');
            } catch (err) {
              showToast(err?.message || 'No se pudo quitar el acceso.');
            }
            if (typeof openHouseholdModal === 'function') openHouseholdModal();
          }
        });
      };
    });
    panel.querySelectorAll('[data-edit-member]').forEach(btn => {
      btn.onclick = () => {
        const ed = panel.querySelector(`[data-member-editor="${btn.dataset.editMember}"]`);
        if (ed) ed.classList.toggle('hidden');
      };
    });
    panel.querySelectorAll('[data-save-member]').forEach(btn => {
      btn.onclick = async () => {
        const memberUid = btn.dataset.saveMember;
        const member = members.find(m => m.id === memberUid);
        const nextLevels = {};
        SHAREABLE_TABS.forEach(tab => {
          const sel = panel.querySelector(`[data-member-level="${memberUid}:${tab.key}"]`);
          nextLevels[tab.key] = sel ? sel.value : 'none';
        });
        const roleSel = panel.querySelector(`[data-member-role="${memberUid}"]`);
        btn.disabled = true;
        btn.textContent = 'Guardando...';
        try {
          await seedHouseholdSectionsForLevels(
            normalizeShareLevels(member?.shareLevels, member?.sections),
            normalizeShareLevels(nextLevels), householdCode);
          // v179: si solo cambió el rol, no mandar niveles: guardar
          // niveles iguales personalizaba y destruía el techo.
          const levelsChanged = getShareLevelsSignature(normalizeShareLevels(nextLevels))
            !== getShareLevelsSignature(normalizeShareLevels(member?.shareLevels, member?.sections));
          await updateHouseholdMemberAccess(householdCode, memberUid, {
            role: roleSel && roleSel.value === 'editor' ? 'editor' : 'viewer',
            ...(levelsChanged ? { shareLevels: nextLevels } : {})
          });
          if (typeof scheduleHouseholdSummaryPublish === 'function') scheduleHouseholdSummaryPublish(true);
          showToast('Acceso actualizado en vivo');
          hydrateHouseholdAccessPanel(householdCode);
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Guardar en vivo';
          showToast(err?.message || 'No se pudo actualizar el acceso.');
        }
      };
    });
  } catch (err) {
    panel.innerHTML = `<div style="font-size:0.76rem;color:var(--text-muted)">No se pudo cargar la lista de accesos en este momento.</div>`;
  }
}

// =========================================================
// 3. MONTHLY SUMMARY IMAGE GENERATOR (PNG)
// =========================================================
function buildSummaryCardData(showAmounts = true, sourceData = null) {
  const data = sourceData || computeHomeSummaryData();
  const savOv = data.savingsOverview || { totalSaved: 0, withTargetSum: 0, withTargetSaved: 0 };
  const savPct = savOv.withTargetSum > 0
    ? clamp(round2((savOv.withTargetSaved / savOv.withTargetSum) * 100), 0, 100)
    : 0;
  const maskMoney = val => (showAmounts ? val : '•••• €');

  const rawFmtSigned = typeof formatSignedEuroRaw === 'function'
    ? formatSignedEuroRaw(data.free)
    : formatSignedEuro(data.free);
  const rawFmt = n => (typeof formatEuroRaw === 'function' ? formatEuroRaw(n) : formatEuro(n));

  // Ensure privacyMode doesn't accidentally double-mask when user explicitly toggled showAmounts = true
  const safeSigned = rawFmtSigned.includes('•') ? `${data.free >= 0 ? '+' : '-'}${Math.abs(data.free).toFixed(2).replace('.', ',')} €` : rawFmtSigned;
  const safeEuro = n => {
    const s = rawFmt(n);
    return s.includes('•') ? `${Number(n || 0).toFixed(2).replace('.', ',')} €` : s;
  };

  return {
    monthLabel: data.monthLabel || 'Mes actual',
    showAmounts: Boolean(showAmounts),
    netIncomeNum: data.netIncome,
    budgetedNum: data.budgeted,
    freeNum: data.free,
    usedPct: clamp(round2(data.usedPct || 0), 0, 999),
    savingsPct: savPct,
    hasSavingsTarget: savOv.withTargetSum > 0,
    netIncomeText: maskMoney(safeEuro(data.netIncome)),
    budgetedText: maskMoney(safeEuro(data.budgeted)),
    freeText: maskMoney(safeSigned),
    savingsDetailText: savOv.withTargetSum > 0
      ? (showAmounts
        ? `${safeEuro(savOv.totalSaved)} de ${safeEuro(savOv.withTargetSum)}`
        : 'Importes ocultos')
      : (showAmounts
        ? `${safeEuro(savOv.totalSaved)} ahorrados`
        : 'Importes ocultos'),
    isFreePositive: data.free >= 0
  };
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function renderSummaryShareCanvas(canvas, showAmounts = true, sourceData = null) {
  const card = buildSummaryCardData(showAmounts, sourceData);
  const w = 1080;
  const h = 1350;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Read active theme palette cleanly without exposing private info
  const styles = getComputedStyle(document.documentElement);
  const primary = (styles.getPropertyValue('--primary') || '').trim() || '#4F46E5';
  const onPrimary = (styles.getPropertyValue('--on-primary') || '').trim() || '#FFFFFF';
  const secondary = (styles.getPropertyValue('--secondary') || '').trim() || '#059669';
  const rose = (styles.getPropertyValue('--rose') || '').trim() || '#DC2626';
  const isDark = document.documentElement.classList.contains('is-dark')
    || document.documentElement.getAttribute('data-theme') === 'dark';

  const bgTop = (styles.getPropertyValue('--bg-page') || '').trim() || (isDark ? '#0B1120' : '#F4F6F9');
  const bgBot = (styles.getPropertyValue('--bg-card') || '').trim() || (isDark ? '#111827' : '#FFFFFF');
  const surface = (styles.getPropertyValue('--bg-card') || '').trim() || (isDark ? '#111827' : '#FFFFFF');
  const surfaceAlt = (styles.getPropertyValue('--bg-subtle') || '').trim() || (isDark ? '#1A2436' : '#F6F8FB');
  const textMain = (styles.getPropertyValue('--text-main') || '').trim() || (isDark ? '#F8FAFC' : '#0F172A');
  const textMuted = (styles.getPropertyValue('--text-muted') || '').trim() || (isDark ? '#A9B7CA' : '#475569');
  const borderCol = (styles.getPropertyValue('--border') || '').trim() || (isDark ? '#243247' : '#E2E8F0');
  const accentFree = card.isFreePositive ? secondary : rose;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative glow
  ctx.save();
  ctx.globalAlpha = isDark ? 0.18 : 0.12;
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.arc(920, 140, 260, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = secondary;
  ctx.beginPath();
  ctx.arc(140, 1220, 240, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const pad = 72;
  const innerW = w - pad * 2;

  // Header badge + app title
  drawRoundedRect(ctx, pad, 76, 72, 72, 20);
  ctx.fillStyle = primary;
  ctx.fill();
  ctx.fillStyle = onPrimary;
  ctx.font = '800 42px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('€', pad + 36, 114);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = textMain;
  ctx.font = '800 38px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Resumen del mes', pad + 96, 78);

  ctx.fillStyle = textMuted;
  ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(`${card.monthLabel} · Presupuesto planeado`, pad + 96, 124);

  // Hero card: Free after budget
  const heroY = 200;
  const heroH = 310;
  drawRoundedRect(ctx, pad, heroY, innerW, heroH, 34);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = card.isFreePositive ? borderCol : rose;
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('LIBRE DESPUÉS DEL PRESUPUESTO', pad + 48, heroY + 48);

  ctx.fillStyle = accentFree;
  ctx.font = '800 88px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(card.freeText, pad + 48, heroY + 106);

  const usedLabel = card.netIncomeNum > 0
    ? `${card.usedPct.toFixed(1).replace('.', ',')}% del cobro asignado`
    : 'Sin cobro registrado este mes';
  ctx.fillStyle = textMuted;
  ctx.font = '600 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(usedLabel, pad + 48, heroY + 216);

  // Progress bar inside hero
  const barX = pad + 48;
  const barY = heroY + 262;
  const barW = innerW - 96;
  drawRoundedRect(ctx, barX, barY, barW, 18, 9);
  ctx.fillStyle = surfaceAlt;
  ctx.fill();
  const fillFrac = Math.min(1, Math.max(0, card.usedPct / 100));
  if (fillFrac > 0) {
    drawRoundedRect(ctx, barX, barY, Math.max(18, barW * fillFrac), 18, 9);
    ctx.fillStyle = card.isFreePositive ? primary : rose;
    ctx.fill();
  }

  // Two KPI cards: Cobro & Presupuestado
  const kpiY = heroY + heroH + 38;
  const kpiGap = 32;
  const kpiW = (innerW - kpiGap) / 2;
  const kpiH = 228;

  const drawKpi = (x, title, val, sub, valColor) => {
    drawRoundedRect(ctx, x, kpiY, kpiW, kpiH, 30);
    ctx.fillStyle = surface;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = borderCol;
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(title, x + 38, kpiY + 40);

    ctx.fillStyle = valColor;
    ctx.font = '800 50px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(val, x + 38, kpiY + 96);

    ctx.fillStyle = textMuted;
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(sub, x + 38, kpiY + 168);
  };

  drawKpi(pad, 'COBRO DEL MES', card.netIncomeText, 'Ingreso neto planeado', secondary);
  drawKpi(pad + kpiW + kpiGap, 'PRESUPUESTADO', card.budgetedText, card.monthLabel, textMain);

  // Savings Progress Card
  const savY = kpiY + kpiH + 38;
  const savH = 264;
  drawRoundedRect(ctx, pad, savY, innerW, savH, 32);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = borderCol;
  ctx.stroke();

  ctx.fillStyle = textMuted;
  ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('PROGRESO DE AHORRO', pad + 48, savY + 44);

  ctx.textAlign = 'right';
  ctx.fillStyle = primary;
  ctx.font = '800 56px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(card.hasSavingsTarget ? `${card.savingsPct.toFixed(1).replace('.', ',')}%` : '—', w - pad - 48, savY + 38);

  ctx.textAlign = 'left';
  ctx.fillStyle = textMain;
  ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(card.savingsDetailText, pad + 48, savY + 118);

  // Savings bar
  const sBarY = savY + 190;
  drawRoundedRect(ctx, barX, sBarY, barW, 24, 12);
  ctx.fillStyle = surfaceAlt;
  ctx.fill();
  const sFrac = Math.min(1, Math.max(0, card.savingsPct / 100));
  if (sFrac > 0) {
    drawRoundedRect(ctx, barX, sBarY, Math.max(24, barW * sFrac), 24, 12);
    ctx.fillStyle = secondary;
    ctx.fill();
  }

  // Privacy / Footer strip
  ctx.textAlign = 'center';
  ctx.fillStyle = textMuted;
  ctx.font = '600 23px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText(
    card.showAmounts
      ? 'Finanzas Personales · Sin nóminas, deudas ni datos personales'
      : 'Finanzas Personales · Importes ocultos · Sin datos personales',
    w / 2,
    h - 118
  );
  ctx.font = '500 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.fillText('Presupuesto mensual planeado', w / 2, h - 80);

  return card;
}

function openShareSummaryModal() {
  const root = document.getElementById('modal-root');
  let showAmounts = !Boolean(uiPrefs.privacyMode);

  root.innerHTML = `
    <div class="modal-backdrop" id="sum-share-backdrop">
      <div class="modal-card share-modal-card" role="dialog" aria-modal="true">
        <div class="share-modal-head">
          <div>
            <div class="modal-title">Compartir resumen</div>
            <div class="share-modal-sub">Imagen lista para compartir sin nóminas ni datos personales</div>
          </div>
          <button class="icon-btn" id="sum-share-close" type="button" aria-label="Cerrar">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>

        <div class="pill-row">
          <button type="button" class="choice-pill ${showAmounts ? 'selected' : ''}" id="sum-opt-show">Mostrar importes</button>
          <button type="button" class="choice-pill ${!showAmounts ? 'selected' : ''}" id="sum-opt-hide">Ocultar importes</button>
        </div>

        <div class="summary-share-preview-wrap">
          <canvas id="summary-share-canvas" class="summary-share-canvas"></canvas>
        </div>

        <div class="modal-actions share-actions-stack">
          <button class="btn btn-primary" id="sum-share-send" type="button">Compartir imagen (WhatsApp / apps)</button>
          <button class="btn btn-tonal" id="sum-share-download" type="button">Descargar PNG</button>
        </div>
      </div>
    </div>
  `;

  const canvas = document.getElementById('summary-share-canvas');
  const btnShow = document.getElementById('sum-opt-show');
  const btnHide = document.getElementById('sum-opt-hide');
  const redraw = () => {
    renderSummaryShareCanvas(canvas, showAmounts);
    btnShow.classList.toggle('selected', showAmounts);
    btnHide.classList.toggle('selected', !showAmounts);
  };
  redraw();

  document.getElementById('sum-share-close').onclick = closeModal;
  document.getElementById('sum-share-backdrop').onclick = e => { if (e.target.id === 'sum-share-backdrop') closeModal(); };
  btnShow.onclick = () => { showAmounts = true; redraw(); };
  btnHide.onclick = () => { showAmounts = false; redraw(); };

  const getFileName = () => {
    const slug = String(computeHomeSummaryData().monthLabel || 'mes').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mes';
    return `resumen-${slug}.png`;
  };

  const toBlob = () => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

  const downloadPng = async () => {
    const blob = await toBlob();
    if (!blob) { showToast('No se pudo generar la imagen.'); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = getFileName();
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('Imagen descargada');
  };

  document.getElementById('sum-share-download').onclick = downloadPng;
  document.getElementById('sum-share-send').onclick = async () => {
    const blob = await toBlob();
    if (!blob) { showToast('No se pudo generar la imagen.'); return; }
    const file = new File([blob], getFileName(), { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: 'Resumen del mes',
          text: `Mi resumen de presupuesto planeado (${computeHomeSummaryData().monthLabel}).`,
          files: [file]
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await downloadPng();
  };
}

// Extract pending invite token immediately so URL bar stays clean
if (typeof window !== 'undefined') {
  extractPendingInviteFromUrl();
}
