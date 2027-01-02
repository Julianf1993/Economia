// =========================================================
// NAVIGATION & GLOBAL EVENTS
// =========================================================
function getVisibleTabs() {
  const hiddenMap = uiPrefs.hiddenTabs && typeof uiPrefs.hiddenTabs === 'object' ? uiPrefs.hiddenTabs : {};
  const visible = ALL_TABS.filter(t => !hiddenMap[t.key]);
  if (visible.length === 0) {
    uiPrefs.hiddenTabs = {};
    return ALL_TABS;
  }
  return visible;
}

function getInitialTabKey() {
  const visible = getVisibleTabs();
  if (launchShortcutTab && visible.some(t => t.key === launchShortcutTab)) return launchShortcutTab;
  if (visible.some(t => t.key === uiPrefs.startupTab)) return uiPrefs.startupTab;
  return visible[0].key;
}

const MAX_PRIMARY_NAV_TABS = 5;

/* v249: al desbloquear se entra directo, sin animación de revelado. */

function partitionVisibleNavTabs(visibleTabs = getVisibleTabs()) {
  const primary = visibleTabs.slice(0, MAX_PRIMARY_NAV_TABS);
  const overflow = visibleTabs.slice(MAX_PRIMARY_NAV_TABS);
  return { primary, overflow };
}

function closeNavMorePopover() {
  const pop = document.getElementById('nav-more-popover');
  const moreBtn = document.getElementById('btn-tabs-more');
  if (pop) pop.classList.add('hidden');
  if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('nav-more-open');
}

function renderNavMorePopover(overflowTabs, badgeFlags = null) {
  const pop = document.getElementById('nav-more-popover');
  const moreBtn = document.getElementById('btn-tabs-more');
  if (!pop || !moreBtn) return;

  const hasOverflow = overflowTabs.length > 0;
  moreBtn.classList.toggle('hidden', !hasOverflow);
  if (!hasOverflow) {
    pop.innerHTML = '';
    closeNavMorePopover();
    return;
  }

  const flags = badgeFlags || computeNavBadgeFlags();
  pop.innerHTML = overflowTabs.map(t => {
    const srcBtn = document.querySelector(`.main-tabs .tab-btn[data-tab="${t.key}"]`);
    const icoEl = srcBtn ? srcBtn.querySelector('.tab-ico') : null;
    const icoSvg = icoEl ? icoEl.outerHTML : '';
    const isActive = uiPrefs.activeTab === t.key;
    const hasDot = Boolean(flags[t.key]) && !isActive;
    return `
      <div class="nav-more-row">
        <button type="button" class="nav-more-item ${isActive ? 'active' : ''}" data-nav-more-tab="${esc(t.key)}" role="menuitem">
          ${icoSvg}
          <span>${esc(t.label)}</span>
          ${hasDot ? `<span class="nav-more-badge-dot" aria-label="Aviso pendiente"></span>` : ''}
        </button>
      </div>
    `;
  }).join('');

  pop.querySelectorAll('[data-nav-more-tab]').forEach(item => {
    item.onclick = e => {
      e.stopPropagation();
      const target = item.dataset.navMoreTab;
      closeNavMorePopover();
      if (target) switchTab(target);
    };
  });
}

function applyTabVisibility() {
  const visible = getVisibleTabs();
  const { primary, overflow } = partitionVisibleNavTabs(visible);
  const primarySet = new Set(primary.map(t => t.key));

  document.querySelectorAll('.tab-btn[data-tab]').forEach(b => {
    b.classList.toggle('hidden', !primarySet.has(b.dataset.tab));
  });
  renderNavMorePopover(overflow);

  if (!visible.some(t => t.key === uiPrefs.startupTab)) {
    uiPrefs.startupTab = visible[0].key;
  }
  if (!visible.some(t => t.key === uiPrefs.activeTab)) {
    if (document.body.classList.contains('app-gated')) uiPrefs.activeTab = visible[0].key;
    else switchTab(visible[0].key);
  }
  if (visible.some(t => t.key === uiPrefs.activeTab)) {
    const overflowActive = overflow.some(t => t.key === uiPrefs.activeTab);
    const moreBtn = document.getElementById('btn-tabs-more');
    if (moreBtn) {
      moreBtn.classList.toggle('active', overflowActive);
      moreBtn.setAttribute('aria-selected', overflowActive ? 'true' : 'false');
    }
    const activeBtn = overflowActive ? moreBtn : document.querySelector('.main-tabs .tab-btn[data-tab].active');
    if (activeBtn) requestAnimationFrame(() => updateNavActivePill(activeBtn, true));
  }
}

function updateNavActivePill(activeBtn, instant = false) {
  const pill = document.getElementById('nav-active-pill');
  const tabsEl = pill?.parentElement;
  if (!pill || !tabsEl || !activeBtn || activeBtn.classList.contains('hidden')) {
    if (pill) pill.style.opacity = '0';
    return;
  }
  const w = activeBtn.offsetWidth;
  const h = activeBtn.offsetHeight;
  const x = activeBtn.offsetLeft;
  const y = activeBtn.offsetTop;
  if (w <= 0 || h <= 0) return;

  const noAnim = instant || (typeof prefersReducedMotion === 'function' && prefersReducedMotion());
  if (noAnim) {
    pill.style.transition = 'none';
  } else {
    pill.style.transition = '';
  }
  pill.style.width = `${w}px`;
  pill.style.height = `${h}px`;
  pill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  pill.style.opacity = '1';
  if (noAnim) {
    void pill.offsetWidth;
    pill.style.transition = '';
  }
}

window.addEventListener('resize', () => {
  const moreBtn = document.getElementById('btn-tabs-more');
  const activeBtn = (moreBtn && moreBtn.classList.contains('active') && !moreBtn.classList.contains('hidden'))
    ? moreBtn
    : document.querySelector('.main-tabs .tab-btn[data-tab].active');
  if (activeBtn) updateNavActivePill(activeBtn, true);
}, { passive: true });

function switchTab(tab) {
  const visible = getVisibleTabs();
  const { overflow } = partitionVisibleNavTabs(visible);
  const prevTab = uiPrefs.activeTab;
  const targetTab = visible.some(t => t.key === tab) ? tab : visible[0].key;
  const prevIdx = visible.findIndex(t => t.key === prevTab);
  const nextIdx = visible.findIndex(t => t.key === targetTab);
  let enterClass = 'tab-enter';
  if (prevTab && prevTab !== targetTab && prevIdx !== -1 && nextIdx !== -1) {
    enterClass = nextIdx > prevIdx ? 'tab-enter-from-right' : 'tab-enter-from-left';
  }

  uiPrefs.activeTab = targetTab;
  document.body.dataset.activeTab = String(targetTab).toLowerCase();
  if (typeof hideToast === 'function') hideToast();
  saveUiPrefs(true);
  closeNavMorePopover();

  const isInOverflow = overflow.some(t => t.key === targetTab);
  let activeTabBtn = null;
  document.querySelectorAll('.tab-btn[data-tab]').forEach(b => {
    const isMatch = b.dataset.tab === targetTab && !isInOverflow;
    b.classList.toggle('active', isMatch);
    b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    if (isMatch) activeTabBtn = b;
  });
  const moreBtn = document.getElementById('btn-tabs-more');
  if (moreBtn) {
    moreBtn.classList.toggle('active', isInOverflow);
    moreBtn.setAttribute('aria-selected', isInOverflow ? 'true' : 'false');
    if (isInOverflow) activeTabBtn = moreBtn;
  }
  renderNavMorePopover(overflow);

  const sections = {
    RESUMEN: 'tab-resumen',
    SUELDO: 'tab-sueldo',
    PRESUPUESTO: 'tab-presupuesto',
    AHORROS: 'tab-ahorros',
    DEUDAS: 'tab-deudas',
    NOMINAS: 'tab-nominas',
    SIMULADOR: 'tab-simulador',
    CALENDARIO: 'tab-calendario'
  };
  let activeSection = null;
  Object.entries(sections).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (!el) return;
    const isActive = key === targetTab;
    el.classList.toggle('hidden', !isActive);
    if (isActive) activeSection = el;
  });

  if (typeof hideLongPressPreview === 'function') hideLongPressPreview();
  dismissNavBadgeForTab(targetTab);
  renderActiveTab({ userInitiated: prevTab !== targetTab });
  // Cada pestaña comienza desde su encabezado; no hereda el scroll de la anterior.
  // v249: reentrar en la misma pestaña no debe subir la página otra vez.
  if (prevTab !== targetTab || !lastRenderedTabForScroll) requestAnimationFrame(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    const main = document.querySelector('main.container');
    if (main) main.scrollTop = 0;
    if (activeSection) activeSection.scrollTop = 0;
  });
  refreshNavBadges();
  if (typeof closeQuickFabMenu === 'function') closeQuickFabMenu();
  if (typeof refreshQuickFabVisibility === 'function') refreshQuickFabVisibility();

  if (activeSection && prevTab !== targetTab && !entrySettling
    && !document.body.classList.contains('app-lock-active')
    && !document.body.classList.contains('app-gated')
    && !(typeof prefersReducedMotion === 'function' && prefersReducedMotion())) {
    activeSection.classList.remove('tab-enter', 'tab-enter-from-right', 'tab-enter-from-left');
    void activeSection.offsetWidth;
    activeSection.classList.add(enterClass);
  }

  if (activeTabBtn) {
    requestAnimationFrame(() => updateNavActivePill(activeTabBtn, entrySettling));
  }
}

function renderSummaryStrip() {
  const host = document.getElementById('summary-strip');
  if (!host) return;
  // Simplified view: avoid repeating totals already shown inside each screen
  host.classList.add('hidden');
  host.innerHTML = '';
}


const NAV_BADGES_KEY = 'finanzas_nav_badges_seen_v1';

function readNavBadgesState() {
  try {
    const raw = localStorage.getItem(NAV_BADGES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function writeNavBadgesState(state) {
  try { localStorage.setItem(NAV_BADGES_KEY, JSON.stringify(state)); } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('navBadges');
}

function getTodayIsoLocalShort() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function computeNavBadgeFlags() {
  const stored = readNavBadgesState();
  const safePayslipsCount = Array.isArray(payslips) ? payslips.length : 0;
  let state = stored;
  if (!state) {
    state = { debtDismissedDate: '', lastSeenPayslipCount: safePayslipsCount };
    writeNavBadgesState(state);
  }
  const todayIso = getTodayIsoLocalShort();

  // Check if any monthly debt is due within the next 7 days
  let hasUpcomingDebt = false;
  if (state.debtDismissedDate !== todayIso && typeof collectUpcomingHomeItems === 'function') {
    const items = collectUpcomingHomeItems(12);
    hasUpcomingDebt = items.some(it => it && it.isDebt && Number(it.diffDays) <= 7);
  }

  const hasNewPayslip = safePayslipsCount > (Number(state.lastSeenPayslipCount) || 0);
  if (safePayslipsCount < (Number(state.lastSeenPayslipCount) || 0)) {
    state.lastSeenPayslipCount = safePayslipsCount;
    writeNavBadgesState(state);
  }

  return {
    DEUDAS: hasUpcomingDebt,
    NOMINAS: hasNewPayslip
  };
}

function dismissNavBadgeForTab(tabKey) {
  const safePayslipsCount = Array.isArray(payslips) ? payslips.length : 0;
  const state = readNavBadgesState() || { debtDismissedDate: '', lastSeenPayslipCount: safePayslipsCount };
  let changed = false;
  if (tabKey === 'DEUDAS') {
    const todayIso = getTodayIsoLocalShort();
    if (state.debtDismissedDate !== todayIso) {
      state.debtDismissedDate = todayIso;
      changed = true;
    }
  } else if (tabKey === 'NOMINAS') {
    if (state.lastSeenPayslipCount !== safePayslipsCount) {
      state.lastSeenPayslipCount = safePayslipsCount;
      changed = true;
    }
  }
  if (changed) writeNavBadgesState(state);
}

function refreshNavBadges() {
  const flags = computeNavBadgeFlags();
  const { overflow } = partitionVisibleNavTabs();
  document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
    const key = btn.dataset.tab;
    const show = Boolean(flags[key]) && uiPrefs.activeTab !== key;
    let dot = btn.querySelector('.nav-badge-dot');
    if (show && !dot) {
      dot = document.createElement('span');
      dot.className = 'nav-badge-dot';
      dot.setAttribute('aria-label', key === 'DEUDAS' ? 'Vencimiento próximo' : 'Nómina nueva');
      btn.appendChild(dot);
    } else if (!show && dot) {
      dot.remove();
    }
  });
  const moreBtn = document.getElementById('btn-tabs-more');
  if (moreBtn) {
    const hasOverflowDot = overflow.some(t => Boolean(flags[t.key]) && uiPrefs.activeTab !== t.key);
    let dot = moreBtn.querySelector('.nav-badge-dot');
    if (hasOverflowDot && !dot) {
      dot = document.createElement('span');
      dot.className = 'nav-badge-dot';
      dot.setAttribute('aria-label', 'Aviso pendiente en Más');
      moreBtn.appendChild(dot);
    } else if (!hasOverflowDot && dot) {
      dot.remove();
    }
  }
  renderNavMorePopover(overflow, flags);
}

let lastRenderedTabForScroll = '';
/* Lote C: repintado diferido mientras se escribe. Un snapshot que llega
   con un input enfocado no debe pisar el foco ni el valor a medio
   escribir: se marca pendiente y se repinta al salir del campo
   (focusout), salvo cambio de pestaña/alcance, que repinta ya. */
let deferredRenderPending = false;
let deferredRenderScopeKey = '';
let lastEditableInputAt = 0;
let deferredRenderTimer = null;
let coalescedRenderTimer = null;
let lastActiveRenderAt = 0;
document.addEventListener('input', e => {
  if (e.target?.closest?.('input, textarea, select, [contenteditable]')) {
    lastEditableInputAt = Date.now();
  }
}, true);
function isEditableFocused() {
  const el = document.activeElement;
  return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'
    || el.tagName === 'SELECT' || el.isContentEditable)
    && !el.closest?.('#modal-root'));
}
function flushDeferredRender() {
  if (!deferredRenderPending) return;
  /* v248: si Julian sigue desplazándose, esperar a que pare para
     repintar la misma pestaña (un innerHTML en pleno scroll es el
     sacudón clásico). Tope: el temporizador se reprograma solo
     mientras la clase is-scrolling siga puesta. */
  if (document.documentElement.classList.contains('is-scrolling')) {
    clearTimeout(deferredRenderTimer);
    deferredRenderTimer = setTimeout(flushDeferredRender, 180);
    return;
  }
  if (isEditableFocused() && Date.now() - lastEditableInputAt < 1000) {
    clearTimeout(deferredRenderTimer);
    deferredRenderTimer = setTimeout(flushDeferredRender, 1050);
    return;
  }
  deferredRenderPending = false;
  renderActiveTab({ force: true });
}
document.addEventListener('focusout', () => {
  if (!deferredRenderPending) return;
  setTimeout(flushDeferredRender, 60);
});
/* v249 · Ingreso directo estable.
   Antes: puerta -> skeleton -> datos locales -> ceros/solo-ver al
   resolver el alcance -> datos de nube, con un innerHTML (y sus
   animaciones) por snapshot. Ahora se pinta una vez con lo local y
   los repintados de la primera sincronización se coalescen en uno
   solo al asentarse el alcance (tope 4 s). Sin skeleton. */
let entrySettling = true;
let entryFirstRenderDone = false;
let entryRenderDirty = false;
let entrySettleTimer = null;
let entrySettleDeadline = 0;
let entryLastDirtyAt = 0;
let lastUserScrollInteractionAt = 0;
['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown'].forEach(ev => {
  window.addEventListener(ev, () => { lastUserScrollInteractionAt = Date.now(); }, { passive: true });
});
function initialCloudStillSettling() {
  if (typeof cloudState === 'undefined' || !cloudState.user) return false;
  if (!cloudState.profileLoaded) return true;
  try {
    if (typeof householdFirstLoadPending !== 'undefined'
        && householdFirstLoadPending && householdFirstLoadPending.size > 0) return true;
  } catch (_) {}
  return false;
}
function finishEntrySettling() {
  if (!entrySettling) return;
  /* El render final tampoco cae en pleno scroll/escritura. */
  if (entryRenderDirty && Date.now() < entrySettleDeadline + 2000
      && (document.documentElement.classList.contains('is-scrolling')
        || (typeof isEditableFocused === 'function' && isEditableFocused()
          && Date.now() - lastEditableInputAt < 1000))) {
    scheduleEntrySettleCheck(180);
    return;
  }
  entrySettling = false;
  clearTimeout(entrySettleTimer);
  entrySettleTimer = null;
  document.body.classList.remove('entry-settling');
  if (entryRenderDirty) {
    entryRenderDirty = false;
    renderActiveTab({ force: true, entryFinal: true });
  }
}
function scheduleEntrySettleCheck(delay = 180) {
  clearTimeout(entrySettleTimer);
  entrySettleTimer = setTimeout(() => {
    if (!entrySettling) return;
    const now = Date.now();
    const quietFor = now - entryLastDirtyAt;
    if ((!initialCloudStillSettling() && quietFor >= 320) || now >= entrySettleDeadline) {
      finishEntrySettling();
    } else {
      scheduleEntrySettleCheck(180);
    }
  }, delay);
}
function noteEntryFirstRender() {
  if (!entrySettling || entryFirstRenderDone) return;
  entryFirstRenderDone = true;
  entryLastDirtyAt = Date.now();
  entrySettleDeadline = Date.now() + 4000;
  document.body.classList.add('entry-settling', 'entry-direct');
  scheduleEntrySettleCheck(220);
  window.AppLocalLock?.appReady?.();
}

/* v313 · Vista limpia: bloques ocultables (reversible) en todas las
   pestañas (Inicio usa su Personalizar de widgets). La elección vive
   en uiPrefs.cleanSectionsHidden y se sincroniza como el resto de la
   apariencia; nada se borra. */
const CLEAN_SECTION_BLOCKS = {
  SUELDO: [
    ['perfiles', 'Perfiles', '.salary-profiles-card'],
    ['neto', 'Neto', '.salary-net-highlight'],
    ['devengos-concepto', 'Devengos por concepto', '.salary-earnings-mini'],
    ['historial', 'Últimas nóminas', '.salary-history-card'],
    ['devengos', 'Devengos', '.card:has(#toggle-earnings)'],
    ['deducciones', 'Deducciones', '.card:has(#toggle-deductions)'],
    ['adicionales', 'Nóminas adicionales', '.card:has(#toggle-partners)'],
    ['resumen', 'Resumen', '#salary-ledger-host']
  ],
  PRESUPUESTO: [
    ['principal', 'Presupuesto', '.card.primary-surface'],
    ['objetivo', 'Objetivo', '#target-budget-card'],
    ['suscripciones', 'Suscripciones', '.subs-card']
  ],
  AHORROS: [
    ['resumen', 'Resumen de ahorros', '.savings-kpi-grid'],
    ['metas', 'Mis metas', '.savings-group-card, .savings-empty-state']
  ],
  DEUDAS: [
    ['linea-tiempo', 'Línea de tiempo', '.debt-timeline-card'],
    ['lista', 'Lista de deudas', '.card:has(#toggle-debts-list)'],
    ['resumen', 'Resumen de deudas', '#debt-ledger-host']
  ],
  NOMINAS: [
    ['subir', 'Subir nómina', '.ai-assistant-card'],
    ['promedios', 'Promedios por concepto', '.card:has(#toggle-payslip-averages)'],
    ['acumulado', 'Acumulado neto', '.payslip-year-total'],
    ['grafico', 'Neto por mes', '.payslip-monthly-chart'],
    ['mejor-trimestre', 'Mejor trimestre', '.payslip-best-quarter'],
    ['fiscal', 'Resumen fiscal anual', '.fiscal-card'],
    ['guardadas', 'Nóminas guardadas', '.card:has(#toggle-payslips-list)'],
    ['irpf', 'IRPF recomendado', '.payslips-container > .ledger-card, .payslips-container > .card.flat-section:last-child']
  ],
  SIMULADOR: [
    ['actual', 'Situación actual', '.sim-current-card'],
    ['oferta', 'Nueva oferta', '.sim-offer-card'],
    ['resultado', 'Resultado', '#sim-ledger-host, #paro-results, #rent-results, #despido-results, #irpf-results, #hours-results'],
    ['notas', 'Notas explicativas', '.subs-note']
  ],
  CALENDARIO: [
    ['resumen-mes', 'Resumen del mes', '.cal-month-summary-pills'],
    ['leyenda', 'Etiquetas del mes', '.cal-type-legend'],
    ['garantias', 'Garantías y renovaciones', '.cal-collapse-card:has(#btn-cal-toggle-warranties)'],
    ['horas', 'Conteo de horas', '.cal-collapse-card:has(#btn-cal-toggle-hours)'],
    ['resumen-etiqueta', 'Resumen por etiqueta', '.cal-collapse-card:has(#btn-cal-toggle-stats)']
  ]
};
function cleanSectionHiddenMap(tab) {
  if (!uiPrefs.cleanSectionsHidden || typeof uiPrefs.cleanSectionsHidden !== 'object') uiPrefs.cleanSectionsHidden = {};
  if (!uiPrefs.cleanSectionsHidden[tab] || typeof uiPrefs.cleanSectionsHidden[tab] !== 'object') uiPrefs.cleanSectionsHidden[tab] = {};
  return uiPrefs.cleanSectionsHidden[tab];
}
function openCleanSectionsCustomizer(tab) {
  const defs = CLEAN_SECTION_BLOCKS[tab];
  const root = document.getElementById('modal-root');
  if (!defs || !root) return;
  const hidden = cleanSectionHiddenMap(tab);
  const label = (ALL_TABS.find(t => t.key === tab) || {}).label || tab;
  root.innerHTML = `<div class="modal-backdrop" id="clean-customize-backdrop"><div class="modal-card" role="dialog" aria-modal="true" aria-label="Personalizar ${label}">
    <div class="modal-title">Personalizar ${label}</div>
    <p class="modal-sub">Elegí qué se ve en esta pestaña. Lo oculto se puede volver a mostrar acá.</p>
    <div class="clean-blocks-list">${defs.map(([key, title]) =>
      `<label><input type="checkbox" data-clean-block="${key}" ${hidden[key] ? '' : 'checked'}> ${esc(title)}</label>`).join('')}</div>
    <div class="modal-actions"><button class="btn btn-primary" id="clean-customize-close" type="button">Listo</button></div>
  </div></div>`;
  root.querySelectorAll('[data-clean-block]').forEach(cb => {
    cb.addEventListener('change', () => {
      if (cb.checked) delete hidden[cb.dataset.cleanBlock];
      else hidden[cb.dataset.cleanBlock] = true;
      saveUiPrefs();
      renderActiveTab({ force: true });
    });
  });
  const backdrop = document.getElementById('clean-customize-backdrop');
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  document.getElementById('clean-customize-close').onclick = closeModal;
}
function openCurrentTabCustomizer() {
  const tab = uiPrefs.activeTab;
  if (tab === 'RESUMEN' && typeof openHomeCardsCustomizer === 'function') return openHomeCardsCustomizer();
  if (CLEAN_SECTION_BLOCKS[tab]) return openCleanSectionsCustomizer(tab);
  // Todas las pestañas tienen bloques propios; si alguna vez aparece
  // una sin bloques, se explica acá en vez de abrir el Personalizar
  // general de la web.
  const root = document.getElementById('modal-root');
  if (!root) return;
  const label = (ALL_TABS.find(t => t.key === tab) || {}).label || 'esta pestaña';
  root.innerHTML = `<div class="modal-backdrop" id="clean-customize-backdrop"><div class="modal-card" role="dialog" aria-modal="true" aria-label="Personalizar ${esc(label)}">
    <div class="modal-title">Personalizar ${esc(label)}</div>
    <p class="modal-sub">Esta pestaña no tiene bloques para ocultar: todo lo que se ve es necesario para usarla.</p>
    <div class="modal-actions"><button class="btn btn-primary" id="clean-customize-close" type="button">Listo</button></div>
  </div></div>`;
  const backdrop = document.getElementById('clean-customize-backdrop');
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  document.getElementById('clean-customize-close').onclick = closeModal;
}
function enhanceCleanSections(activeEl) {
  const tab = uiPrefs.activeTab;
  const defs = CLEAN_SECTION_BLOCKS[tab];
  if (!activeEl || !defs) return;
  const hidden = cleanSectionHiddenMap(tab);
  defs.forEach(([key, title, selector]) => {
    let els = [];
    try { els = [...activeEl.querySelectorAll(selector)]; } catch (_) {}
    els.forEach(el => el.classList.toggle('clean-section-hidden', Boolean(hidden[key])));
  });
  activeEl.querySelectorAll('.subs-note, .empty-state-sub').forEach(note => {
    if (note.closest('details.clean-note') || (note.textContent || '').trim().length < 90) return;
    const details = document.createElement('details');
    details.className = 'clean-note';
    const summary = document.createElement('summary');
    summary.textContent = 'Detalle';
    note.parentNode.insertBefore(details, note);
    details.append(summary, note);
  });
}
function renderActiveTab(opts = {}) {
  /* v249: durante el asentamiento inicial, los snapshots no repintan
     uno por uno (ceros/solo-ver/datos); se marca sucio y sale un solo
     render final. Cambiar de pestaña a mano sí pinta ya. */
  if (entrySettling && entryFirstRenderDone && !opts.entryFinal && !opts.userInitiated
      && typeof cloudState !== 'undefined' && cloudState.user) {
    entryRenderDirty = true;
    entryLastDirtyAt = Date.now();
    scheduleEntrySettleCheck(180);
    return;
  }
  /* v256: snapshots seguidos de nube se agrupan en un repintado.
     Solo pestaña visible (renderActiveTab ya no pinta las demás),
     sin diferir cambios de pestaña, ingreso ni pedidos forzados. */
  if (!opts.force && !opts.userInitiated && !opts.entryFinal && !opts.coalesced
      && lastRenderedTabForScroll === uiPrefs.activeTab
      && Date.now() - lastActiveRenderAt < 500) {
    clearTimeout(coalescedRenderTimer);
    coalescedRenderTimer = setTimeout(() => renderActiveTab({ coalesced: true }), 60);
    return;
  }
  clearTimeout(coalescedRenderTimer);
  coalescedRenderTimer = null;
  const renderStartedAt = Date.now();
  lastActiveRenderAt = renderStartedAt;
  const scopeKeyNow = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  if (!opts.force && deferredRenderScopeKey === scopeKeyNow
      && lastRenderedTabForScroll === uiPrefs.activeTab
      && !document.body.classList.contains('app-gated')
      && ((isEditableFocused() && Date.now() - lastEditableInputAt < 1000)
        || document.documentElement.classList.contains('is-scrolling'))) {
    /* v248: repintados de la misma pestaña que llegan escribiendo o
       en pleno scroll se coalescen en uno solo al parar; cambiar de
       pestaña o de alcance sigue repintando al instante. */
    deferredRenderPending = true;
    clearTimeout(deferredRenderTimer);
    deferredRenderTimer = setTimeout(flushDeferredRender, 180);
    return;
  }
  deferredRenderPending = false;
  deferredRenderScopeKey = scopeKeyNow;
  if (typeof checkUiScopeChange === 'function') checkUiScopeChange();
  const prevScrollY = window.scrollY || document.documentElement.scrollTop || 0;
  const sameTabRerender = lastRenderedTabForScroll === uiPrefs.activeTab;
  const sectionIds = {
    RESUMEN: 'tab-resumen',
    SUELDO: 'tab-sueldo',
    PRESUPUESTO: 'tab-presupuesto',
    AHORROS: 'tab-ahorros',
    DEUDAS: 'tab-deudas',
    NOMINAS: 'tab-nominas',
    SIMULADOR: 'tab-simulador',
    CALENDARIO: 'tab-calendario'
  };
  const activeEl = document.getElementById(sectionIds[uiPrefs.activeTab] || 'tab-resumen');

  renderSummaryStrip();
  // v177: pestaña en «solo total» muestra el panel resumen; el detalle
  // nunca llegó a esta cuenta y lo propio se ve en la vista Propio.
  const summaryTab = typeof summaryTabForUiTab === 'function'
    ? summaryTabForUiTab(uiPrefs.activeTab) : null;
  const doRender = () => {
    if (summaryTab && activeEl) {
      activeEl.innerHTML = renderHouseholdSummaryPanel(summaryTab);
    }
    else if (uiPrefs.activeTab === 'RESUMEN') renderResumenTab();
    else if (uiPrefs.activeTab === 'SUELDO') renderSalaryTab();
    else if (uiPrefs.activeTab === 'PRESUPUESTO') renderBudgetTab();
    else if (uiPrefs.activeTab === 'AHORROS') renderSavingsTab();
    else if (uiPrefs.activeTab === 'SIMULADOR') renderSimulatorTab();
    else if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
    else if (uiPrefs.activeTab === 'CALENDARIO') renderCalendarTab();
    else renderPayslipsTab();
  };
  // Lote C: repintar la misma pestaña conserva foco y scrolls internos
  // (tira de meses, tablas, listas) de forma genérica.
  if (sameTabRerender && activeEl && typeof withUiPreserved === 'function') {
    withUiPreserved(activeEl, doRender);
  } else {
    doRender();
  }
  if (typeof syncAriaPressed === 'function') syncAriaPressed(activeEl || document);
  enhanceCleanSections(activeEl);

  // v178: pestañas compartidas solo-ver no aceptan edición en pantalla
  // (antes el cambio vivía en local y revertía al sincronizar).
  if (activeEl && !activeEl.dataset.readOnlyTabGuard) {
    activeEl.dataset.readOnlyTabGuard = '1';
    const sectionByTab = { SUELDO: 'finance', PRESUPUESTO: 'finance', NOMINAS: 'payslips', DEUDAS: 'debts', AHORROS: 'savings', CALENDARIO: 'calendar' };
    const guard = e => {
      const sec = sectionByTab[uiPrefs.activeTab];
      if (!sec || typeof isCurrentSectionReadOnly !== 'function' || !isCurrentSectionReadOnly(sec)) return;
      // v179: superficies editables que no son botón (fila devengo div).
      const el = e.target.closest('button, input, select, textarea, [contenteditable], [data-earn-row-edit]');
      if (!el) return;
      /* Lote C: allowlist de mirar, explícita y cerrada. Antes
         `.month-header-btn` (renombrar mes), `[data-cat-toggle]`
         (abría el editor de categoría) y cualquier aria-expanded
         dejaban editar en solo-ver. Mirar sí: cambiar de mes,
         filtros, orden (incl. Ahorros), expandir/contraer, buscar. */
      const mirar = el.dataset.homeJump || el.type === 'search'
        || el.closest('[data-budget-month-select], .budget-month-chip')
        || el.closest('[data-sav-filter], #btn-reset-sav-filter, #savings-sort-select, [data-budget-sort-amount], #btn-budget-sort-amount, [data-debt-sort], [data-budget-view]')
        || el.closest('[data-earn-toggle], [data-debt-toggle], [data-debt-toggle-head], [data-debt-toggle-area], [data-payslip-toggle], [data-sav-toggle], [data-ledger-toggle]')
        || el.closest('.card-header.collapsible')
        // Categoría con subítems: expandir para mirar (el handler de
        // Presupuesto en solo-ver ya no abre el editor).
        || (el.classList.contains('budget-cat-trigger') && el.dataset.catToggle !== undefined)
        // Calendario mirar: hoy, mes, filtros, stats/horas/lista, día.
        || el.closest('#btn-cal-today, .cal-month-arrow, #btn-cal-month-picker, [data-cal-filter-tag], #btn-cal-clear-filter, [data-cal-date], [data-cal-edit-row], #btn-cal-toggle-stats, #btn-cal-toggle-hours, [data-cal-range-preset], [data-cal-hours-preset], #btn-cal-range-clear, #btn-cal-hours-range-clear, #cal-range-start, #cal-range-end, #cal-hours-range-start, #cal-hours-range-end')
        ;
      if (mirar) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'focusin') el.blur();
      else showToast('Solo ver: esta sección compartida no se puede editar con tu acceso.');
    };
    activeEl.addEventListener('click', guard, true);
    activeEl.addEventListener('focusin', guard, true);
  }
  lastRenderedTabForScroll = uiPrefs.activeTab;
  // v178: un snapshot en vivo no debe subir la página al repintar la
  // misma pestaña (pasaba en todas menos Presupuesto).
  if (sameTabRerender && prevScrollY > 0 && Math.abs((window.scrollY || 0) - prevScrollY) > 1
      && lastUserScrollInteractionAt <= renderStartedAt
      && !document.body.classList.contains('app-lock-active')) {
    window.scrollTo({ top: prevScrollY, left: 0, behavior: 'auto' });
  }
  refreshNavBadges();
  if (typeof refreshQuickFabVisibility === 'function') refreshQuickFabVisibility();
  // Rendering the initial tab is sufficient for unlock; never wait for cloud sync.
  noteEntryFirstRender();
  window.AppLocalLock?.appReady?.();
  if (typeof updateBackgroundParallax === 'function') updateBackgroundParallax();
}

// =========================================================
// OFFLINE SERVICE WORKER (PWA) & INSTALL HELPER
// =========================================================
let deferredInstallPrompt = null;

function isRunningStandalonePwa() {
  return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true;
}

function refreshInstallMenuUi() {
  const btn = document.getElementById('menu-install-pwa');
  const lbl = document.getElementById('menu-install-pwa-label');
  if (!btn) return;
  const standalone = isRunningStandalonePwa();
  btn.classList.toggle('hidden', standalone);
  if (lbl) {
    lbl.textContent = deferredInstallPrompt ? 'Instalar app ahora' : 'Instalar como app';
  }
}

function openInstallPwaGuideModal() {
  const inIframe = (() => { try { return window.self !== window.top; } catch (_) { return true; } })();
  const isPrivatePreview = /^ais-(dev|pre)-.*\.run\.app$/i.test(location.hostname);
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  let reasonHtml = '';
  if (inIframe) {
    reasonHtml = `
      <p style="font-size:0.86rem;color:var(--text-main);line-height:1.45">
        Estás viendo la web dentro de la vista previa incrustada. Chrome no permite instalar apps desde un marco incrustado.
      </p>
      <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.45">
        Abre esta dirección directamente en una pestaña propia de Chrome para poder instalarla.
      </p>
    `;
  } else if (isIos) {
    reasonHtml = `
      <p style="font-size:0.86rem;color:var(--text-main);line-height:1.45">
        En iPhone/iPad, abre esta página en <strong>Safari</strong>, pulsa el botón <strong>Compartir</strong> y elige <strong>Añadir a pantalla de inicio</strong> para abrirla sin barra de navegador.
      </p>
    `;
  } else if (isPrivatePreview) {
    reasonHtml = `
      <p style="font-size:0.86rem;color:var(--text-main);line-height:1.45">
        En los enlaces privados de vista previa (<code>ais-dev</code> / <code>ais-pre</code>), Android Chrome exige autenticación de Google para descargar el icono y el manifiesto desde los servidores de Play, por eso solo crea un acceso directo de Chrome.
      </p>
      <p style="font-size:0.84rem;color:var(--text-muted);line-height:1.45">
        Para instalarla en Android como app independiente (sin barra de Chrome): publícala en una URL pública HTTPS (por ejemplo <strong>Firebase Hosting</strong> con la carpeta <code>public</code>). En Chrome de ordenador también puedes ir a <strong>⋮ → Guardar y compartir → Instalar página como aplicación</strong>.
      </p>
    `;
  } else {
    reasonHtml = `
      <p style="font-size:0.86rem;color:var(--text-main);line-height:1.45">
        En Chrome (Android): abre el menú <strong>⋮ → Instalar aplicación</strong>. En Chrome (ordenador): pulsa el icono de instalar en la barra de direcciones o <strong>⋮ → Guardar y compartir → Instalar página como aplicación</strong>.
      </p>
    `;
  }

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="install-pwa-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-title">Instalar como aplicación</div>
        <div style="display:flex;flex-direction:column;gap:0.65rem">${reasonHtml}</div>
        <div class="modal-actions">
          <button class="btn btn-primary" id="install-pwa-ok" type="button">Entendido</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('install-pwa-ok').onclick = closeModal;
  document.getElementById('install-pwa-backdrop').onclick = e => {
    if (e.target.id === 'install-pwa-backdrop') closeModal();
  };
}

async function handleInstallAppClick() {
  if (deferredInstallPrompt) {
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        deferredInstallPrompt = null;
        refreshInstallMenuUi();
        showToast('Instalando Finanzas Personales...');
      }
    } catch (_) {
      openInstallPwaGuideModal();
    }
    return;
  }
  openInstallPwaGuideModal();
}

let swRegistration = null;
let swReloading = false;

async function handleCheckAppUpdate() {
  showToast('Buscando actualización...');
  try {
    if (swRegistration) {
      await swRegistration.update();
    } else if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    }
    // Lote C: no borrar cachés al buscar actualización; el SW nuevo
    // poda los viejos solo con el precache completo.
  } catch (_) {}
  setTimeout(() => window.location.reload(), 250);
}

function initPwaSupport() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    const consumePendingSwUpdate = () => {
      if (!window.__appSwUpdatePending || swReloading) return;
      if (window.AppLocalLock?.isLocked?.()) return;
      /* v183: recargar en plena ventana de Google la cancela y el
         ingreso muere sin error. En la puerta tampoco: primero entrar. */
      if (window.__googleAuthInFlight || document.body.classList.contains('app-gated')) {
        setTimeout(consumePendingSwUpdate, 4000);
        return;
      }
      // Una sola recarga por actualización: si tras recargar el worker
      // vuelve a cambiar, no entrar en bucle.
      try {
        const lastSwReload = Number(sessionStorage.getItem('economia_sw_update_reloaded')) || 0;
        if (lastSwReload && Date.now() - lastSwReload < 5 * 60 * 1000) {
          window.__appSwUpdatePending = false;
          return;
        }
        sessionStorage.setItem('economia_sw_update_reloaded', String(Date.now()));
      } catch (_) {}
      window.__appSwUpdatePending = false;
      swReloading = true;
      window.__appSwUpdateReloading = true;
      window.location.reload();
    };
    // Lote C: la actualización que llegó con la huella en pantalla no
    // se pierde: se consume apenas desbloquea (el marcador de
    // desbloqueo reciente evita pedir huella otra vez al recargar).
    window.addEventListener('app:unlock-start', () => {
      setTimeout(consumePendingSwUpdate, 700);
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      // A newly activated worker can take control while the biometric overlay
      // is visible or immediately after a successful unlock. Keep this session
      // intact until the unlock completes, then consume the update.
      if (window.AppLocalLock?.isLocked?.() || window.AppLocalLock?.isRecentlyUnlocked?.()) {
        window.__appSwUpdatePending = true;
        // Si ya desbloqueó y solo era la ventana de gracia, consumir
        // al vencerla en vez de esperar al próximo arranque.
        setTimeout(consumePendingSwUpdate, 8500);
        return;
      }
      window.__appSwUpdatePending = true;
      consumePendingSwUpdate();
    });
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then(reg => {
        swRegistration = reg;
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (swRegistration) swRegistration.update().catch(() => {});
      if (cloudState.user && fb.ready) {
        flushAllPendingCloudOps();
      }
    } else if (document.visibilityState === 'hidden') {
      if (cloudState.user && fb.ready) {
        flushAllPendingCloudOps();
      }
    }
  });
  window.addEventListener('pagehide', () => {
    if (cloudState.user && fb.ready) {
      flushAllPendingCloudOps();
    }
  });
  window.addEventListener('online', () => {
    if (cloudState.user && fb.ready) {
      flushAllPendingCloudOps(true);
    }
  });
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    refreshInstallMenuUi();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    refreshInstallMenuUi();
    showToast('Aplicación instalada correctamente');
  });
  refreshInstallMenuUi();
}

const EYE_OPEN_SVG = `<svg class="ico" style="width:16px;height:16px" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z"/></svg>`;
const EYE_OFF_SVG = `<svg class="ico" style="width:16px;height:16px" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 0 0 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78 3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z"/></svg>`;

function applyPrivacyModeUi() {
  const active = Boolean(uiPrefs.privacyMode);
  document.body.classList.toggle('privacy-mode', active);
  const btn = document.getElementById('btn-privacy-toggle');
  if (btn) {
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('aria-label', active ? 'Mostrar importes' : 'Ocultar importes');
    btn.title = active ? 'Modo privacidad activo (toca para mostrar importes)' : 'Modo privacidad: ocultar importes';
    const labelText = active ? 'Mostrar importes' : 'Ocultar importes';
    btn.innerHTML = `${active ? EYE_OFF_SVG : EYE_OPEN_SVG}<span>${labelText}</span>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  /* v181: la puerta de acceso se ata ANTES de cargar datos/renderizar y
     cada paso de arranque va aislado. Antes, cualquier excepción en
     preferencias/datos/tema/pestañas dejaba los botones Google/invitado
     sin handler y Firebase sin iniciar: pantalla de acceso muerta. */
  const safeBoot = (label, fn) => {
    try { return fn(); } catch (err) {
      console.warn('[boot]', label, err);
      return undefined;
    }
  };
  const gateGoogleBtn = document.getElementById('gate-btn-google');
  if (gateGoogleBtn) {
    gateGoogleBtn.onclick = async () => {
      if (gateGoogleBtn.disabled) return;
      gateGoogleBtn.disabled = true;
      try {
        await handleGoogleSignIn();
      } catch (err) {
        console.warn('[boot] Google sign-in', err);
        /* v184: nunca un toast genérico sin código. Si el error escapó
           de handleGoogleSignIn (o esa función no cargó), el código y
           el mensaje quedan escritos en la puerta y en el diagnóstico. */
        const code = err?.code || err?.name || 'sin-codigo';
        const detail = `No se pudo iniciar sesión con Google (${code}): ${err?.message || err}. Probá de nuevo o entrá como invitado.`;
        const errEl = document.getElementById('entry-gate-error');
        if (errEl) { errEl.textContent = detail; errEl.classList.remove('hidden'); }
        const diagEl = document.getElementById('entry-gate-diagnostic');
        if (diagEl) diagEl.textContent = `Diagnóstico v317 (v196 + todo nube + calendario→sueldo + calendario limpio + deudas resumen + inicio sin tirones + IVA actualizable + presupuesto check visible por subítems + fecha de cobro automática + falta para cobrar + supermercados arreglo comparación y desplegables + presupuesto objetivo separado + editar objetivo sin saltos + sin jubilación ni antigüedad en Simulador + revertir simuladores desde nóminas + asistente Gemini con contexto, reintento con modelos alternativos y error en español + limpieza técnica, tests e indicador de sincronización + tests y docs seguros + rendimiento sin lags + ingreso directo estable + auditoría rendimiento y fallas + plantillas/v123 en copia, ciudad del clima, CSV y garantías/renovaciones + conflictos hogar, Gemini central, novedades, zonas táctiles y demo invitado + log de errores, deshacer global, instantánea de seguridad, caché de divisas y movimiento reducido + medidor de uso de localStorage + ahorro de cuota Gemini + rendimiento 2 + borrado de cuenta y datos con confirmación + edición/borrado de clave API sin repintado + límite diario estimado de Gemini por modelo + teclado no se reabre solo + borrado de cuenta completo en reglas, timeout de red en la app y atajos de instalación + precache con reintento por archivo y botón Probar clave Gemini + vaciado al ocultar/cerrar, barra de estado según tema y CSP) · error al ingresar · ${code}`;
        safeBoot('toast-google', () => showToast(detail));
      } finally {
        gateGoogleBtn.disabled = false;
      }
    };
  }
  const gateBrowserBtn = document.getElementById('gate-btn-google-browser');
  if (gateBrowserBtn) {
    // En navegador no hace falta: el popup de arriba es el camino.
    try {
      const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
      if (!standalone) gateBrowserBtn.classList.add('hidden');
    } catch (_) {}
    gateBrowserBtn.onclick = () => { try { openGoogleSignInInBrowser(); } catch (_) {} };
  }
  const copyLogBtn = document.getElementById('btn-copy-error-log');
  if (copyLogBtn) {
    const refreshLogBtn = () => {
      const n = window.__economiaErrorLog?.read?.().length || 0;
      copyLogBtn.textContent = n ? `Copiar log (${n})` : 'Copiar log';
    };
    refreshLogBtn();
    window.__economiaStorageMeter?.renderInto?.(document.getElementById('entry-storage-meter'));
    window.addEventListener('storage', () => window.__economiaStorageMeter?.renderInto?.(document.getElementById('entry-storage-meter')));
    copyLogBtn.onclick = async () => {
      try { await window.__economiaErrorLog.copy(); showToast('Log de errores copiado'); }
      catch (_) { showToast('No se pudo copiar el log'); }
    };
    const clearLogBtn = document.getElementById('btn-clear-error-log');
    if (clearLogBtn) clearLogBtn.onclick = () => {
      window.__economiaErrorLog?.clear?.(); refreshLogBtn(); window.__economiaStorageMeter?.renderInto?.(document.getElementById('entry-storage-meter')); showToast('Log de errores borrado');
    };
  }
  const gateUpdateBtn = document.getElementById('gate-btn-force-update');
  if (gateUpdateBtn) gateUpdateBtn.onclick = () => { try { forceAppUpdateFromGate(); } catch (_) { window.location.reload(); } };
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth') === 'google') {
      params.delete('auth');
      const clean = window.location.pathname + (params.toString() ? `?${params}` : '') + window.location.hash;
      window.history.replaceState(null, '', clean);
      setTimeout(() => {
        if (!cloudState.user && !guestSessionActive) {
          showEntryGate('choose');
          showEntryGateError('Estás en el navegador: tocá «Iniciar sesión con Google». Cuando entre, reabrí la app instalada.');
          recordGoogleAuthDiag('ingreso desde navegador listo');
        }
      }, 400);
    }
  } catch (_) {}
  try { renderEntryGateDiagnostic(); } catch (err) {
    const diagEl = document.getElementById('entry-gate-diagnostic');
    if (diagEl) diagEl.textContent = `Diagnóstico v317 (v196 + todo nube + calendario→sueldo + calendario limpio + deudas resumen + inicio sin tirones + IVA actualizable + presupuesto check visible por subítems + fecha de cobro automática + falta para cobrar + supermercados arreglo comparación y desplegables + presupuesto objetivo separado + editar objetivo sin saltos + sin jubilación ni antigüedad en Simulador + revertir simuladores desde nóminas + asistente Gemini con contexto, reintento con modelos alternativos y error en español + limpieza técnica, tests e indicador de sincronización + tests y docs seguros + rendimiento sin lags + ingreso directo estable + auditoría rendimiento y fallas + plantillas/v123 en copia, ciudad del clima, CSV y garantías/renovaciones + conflictos hogar, Gemini central, novedades, zonas táctiles y demo invitado + log de errores, deshacer global, instantánea de seguridad, caché de divisas y movimiento reducido + medidor de uso de localStorage + ahorro de cuota Gemini + rendimiento 2 + borrado de cuenta y datos con confirmación + edición/borrado de clave API sin repintado + límite diario estimado de Gemini por modelo + teclado no se reabre solo + borrado de cuenta completo en reglas, timeout de red en la app y atajos de instalación + precache con reintento por archivo y botón Probar clave Gemini + vaciado al ocultar/cerrar, barra de estado según tema y CSP) · error de carga (${err?.name || 'sin-codigo'}): ${err?.message || err}`;
  }
  const gateGuestBtn = document.getElementById('gate-btn-guest');
  if (gateGuestBtn) {
    gateGuestBtn.onclick = () => {
      try {
        enterAppSession('guest');
      } catch (err) {
        console.warn('[boot] guest entry', err);
        // Salida segura: nunca dejar al usuario en la puerta.
        document.body.classList.remove('app-gated');
        document.getElementById('entry-gate')?.classList.add('hidden');
        safeBoot('render-guest-fallback', () => renderActiveTab());
      }
    };
  }

  /* v252: demo invitado con datos de ejemplo + novedades.
     La demo solo escribe las claves de invitado (nunca la cuenta) y
     pide confirmación si ya había datos de invitado cargados. */
  const seedGuestDemoData = () => {
    const demoFinance = originalFinanceState();
    demoFinance.earnings[1].amount = 1900;
    demoFinance.deductions[0].value = 12;
    demoFinance.deductions[1].value = 4.7;
    demoFinance.deductions[2].value = 1.55;
    demoFinance.deductions[3].value = 0.1;
    const demoCatValues = { Servicios: 120, Alquiler: 650, Comida: 320, Ahorro: 200 };
    demoFinance.categories.forEach(cat => {
      cat.values = cat.values.map(() => demoCatValues[cat.name] || 0);
    });
    const demoDebts = [
      normalizeDebt({ id: 'demo_debt_1', name: 'Tarjeta de ejemplo', remainingAmount: 850, originalAmount: 1200, reductionAmount: 100, frequency: 'monthly', payDay: 5 }),
      normalizeDebt({ id: 'demo_debt_2', name: 'Préstamo de ejemplo', remainingAmount: 2400, originalAmount: 3000, reductionAmount: 150, frequency: 'monthly', payDay: 10 })
    ];
    const demoSavings = [
      normalizeSavingsGoal({ id: 'demo_sav_1', name: 'Vacaciones (ejemplo)', category: 'viajes', currentAmount: 600, targetAmount: 3000, monthlyContribution: 200 })
    ];
    const demoPayslips = [{
      id: 'demo_payslip_1', fileName: 'nomina-ejemplo.pdf', periodLabel: 'Noviembre 2026',
      grossSalary: 2100, irpfRateApplied: 12, irpfWithheldAmount: 252,
      socialSecurityAmount: 133.35, netSalary: 1714.65, payPeriodsPerYear: 12,
      notes: 'Nómina de ejemplo de la demo'
    }];
    const demoSuper = normalizeSupermarketsState({ tickets: [
      { id: 'demo_ticket_1', store: 'Mercadona', date: '2026-12-20', source: 'manual', items: [
        { name: 'Leche entera 1 L', qty: 2, unitPrice: 0.95 },
        { name: 'Huevos 12 uds', qty: 1, unitPrice: 2.4 },
        { name: 'Arroz 1 kg', qty: 1, unitPrice: 1.15 }
      ] },
      { id: 'demo_ticket_2', store: 'Lidl', date: '2026-12-13', source: 'manual', items: [
        { name: 'Leche entera 1 L', qty: 2, unitPrice: 0.89 },
        { name: 'Huevos 12 uds', qty: 1, unitPrice: 2.25 }
      ] }
    ] });
    localStorage.setItem(KEYS.GUEST_CURRENT, JSON.stringify(demoFinance));
    localStorage.setItem(KEYS.GUEST_DEBTS, JSON.stringify(demoDebts));
    localStorage.setItem(KEYS.GUEST_SAVINGS, JSON.stringify(demoSavings));
    localStorage.setItem(KEYS.GUEST_PAYSLIPS, JSON.stringify(demoPayslips));
    localStorage.setItem(KEYS.GUEST_SUPERMARKETS, JSON.stringify(demoSuper));
  };
  const guestHasData = () => {
    try {
      const cur = JSON.parse(localStorage.getItem(KEYS.GUEST_CURRENT) || 'null');
      const catSum = (cur?.categories || []).reduce((a, c) => a + (c.values || []).reduce((x, v) => x + (Number(v) || 0), 0), 0);
      const earnSum = (cur?.earnings || []).reduce((a, e) => a + (Number(e.amount) || 0), 0);
      const debtsArr = JSON.parse(localStorage.getItem(KEYS.GUEST_DEBTS) || '[]');
      const paysArr = JSON.parse(localStorage.getItem(KEYS.GUEST_PAYSLIPS) || '[]');
      return catSum > 0 || earnSum > 0 || (Array.isArray(debtsArr) && debtsArr.length > 0)
        || (Array.isArray(paysArr) && paysArr.length > 0);
    } catch (_) { return false; }
  };
  const enterGuestDemo = () => {
    try { seedGuestDemoData(); } catch (err) { console.warn('[demo] seed', err); }
    enterAppSession('guest');
    setTimeout(() => { try { showToast('Datos de ejemplo cargados. Para borrarlos: menú → Restablecer todo a 0'); } catch (_) {} }, 350);
  };
  const gateDemoBtn = document.getElementById('gate-btn-demo');
  if (gateDemoBtn) {
    gateDemoBtn.onclick = () => {
      if (guestHasData()) {
        showConfirmDialog({
          title: '¿Reemplazar datos de invitado?',
          message: 'Ya hay datos de invitado en este dispositivo. La demo los reemplaza por datos de ejemplo (solo invitado, tu cuenta no se toca).',
          confirmLabel: 'Usar datos de ejemplo',
          isDestructive: true,
          onConfirm: enterGuestDemo
        });
      } else {
        enterGuestDemo();
      }
    };
  }

  /* v256: mini Novedades, una vez por versión y reabrible desde el menú. */
  window.showWhatsNewV317 = () => {
    try { localStorage.setItem('economia-novedades-v317', '1'); } catch (_) {}
    document.getElementById('whats-new-v317')?.remove();
    const wrap = document.createElement('div');
    wrap.id = 'whats-new-v317';
    wrap.className = 'whats-new-backdrop';
    wrap.innerHTML = `
      <div class="whats-new-card" role="dialog" aria-modal="true" aria-label="Novedades v317">
        <button class="whats-new-close" type="button" aria-label="Cerrar novedades">×</button>
        <h3>✨ Novedades v317</h3>
        <ul>
          <li><strong>Niveles del hogar que guardan:</strong> el titular ya no queda en «Cargando hogar…» con 0/7; al abrir se leen meta y membresía, Guardar queda habilitado y la selección se verifica en la nube antes de cerrar. Esta versión junta ese arreglo con la vista previa del hogar y Sesiones y dispositivos, que habían quedado fuera.</li>
          <li><strong>Sesiones y dispositivos:</strong> en Ajustes → IA y datos ves los dispositivos donde abriste tu cuenta, con primera y última vez, y podés cerrar sesión en otro dispositivo: ese la cierra cuando vuelva a abrir la app y sincronice, no al instante. La lista es privada de tu cuenta y no se comparte con el hogar.</li>
          <li><strong>Vista previa del hogar:</strong> en Hogar, «Ver como lo ve la otra persona» muestra por pestaña qué le llega con los niveles elegidos, antes de guardar: en «Solo total» ves los mismos totales que recibe, en «No compartir» no ve nada de esa pestaña y en «Detalle completo» ve todo. Es solo una vista previa, no cambia permisos ni datos.</li>
          <li><strong>Nómina con importes dudosos en amarillo:</strong> si Gemini no lee algún importe con seguridad al adjuntar una nómina, la confirmación lo resalta en amarillo para revisarlo antes de cargar; si la subís desde Nóminas, el aviso te dice cuántos importes quedaron con duda.</li>
          <li><strong>Negro puro y texto grande:</strong> ya estaban en Apariencia: tema «Negro OLED» y Tamaño de texto «Grande», opcionales y guardados como el resto de la apariencia.</li>
          <li><strong>Nube y sincronización revisadas:</strong> publicar calendario y resumen del hogar ya no traga errores (queda pendiente y reintenta), los sueldos del hogar reintentan si fallan, editar niveles con acceso personalizado ya no deniega, no se siembra desde caché vacía y un error de otra sección no descarta cambios de Sueldo/Presupuesto.</li>
          <li><strong>Personalizar en todas las pestañas:</strong> desde los tres puntitos ⋮ de Ahorro, Deudas, Nóminas, Simulador y Calendario también elegís qué bloques se ven de esa pestaña, igual que en Inicio, Sueldo y Presupuesto; y todos los widgets de Inicio tienen el mismo borde, sin la línea verde distinta en Libre.</li>
          <li><strong>Titular editable, de verdad:</strong> si una lectura del hogar falla, ya no te deja en solo-ver; y si el acceso compartido no se resuelve, el interruptor Compartido/Propio te deja editar lo tuyo.</li>
          <li><strong>Ocultar desde Personalizar:</strong> ya no hay ojos en widgets, bloques ni Más; en los tres puntitos ⋮ de cada pestaña, «Personalizar esta pestaña» te deja elegir qué se ve de esa pestaña, siempre reversible.</li>
          <li><strong>Vista más limpia:</strong> menos bordes y píldoras, un botón principal por pantalla y el resto como iconos, títulos cortos con cifras grandes y el detalle al tocar; la barra inferior muestra el nombre solo en la pestaña activa, los controles tienen la misma altura y en Sueldo, Presupuesto y Más podés ocultar lo que no usás desde los tres puntitos ⋮ de cada pestaña, siempre reversible y sin borrar nada.</li>
          <li><strong>Semana y Acceso rápido:</strong> Semana se oculta desde ⋮ → Personalizar esta pestaña en Inicio; Acceso rápido se ve como los demás cuadrados, con el desplegable para elegir el ítem y solo el valor editable, sin el título grande repetido.</li>
          <li><strong>Conversor arreglado:</strong> al tocar el icono de la barra superior se abre un panel sólido con todo el conversor adentro; ya no aparece mezclado sobre Inicio y el widget de Inicio quedó eliminado.</li>
          <li><strong>Inicio más simple:</strong> se eliminaron «Ritmo del mes» y los widgets de gráficos; el conversor de moneda ahora está en la barra superior, al lado de la calculadora, con el mismo importe y tipo guardados.</li>
          <li><strong>Deudas simple:</strong> cada deuda se ve en una línea (nombre, próxima cuota y restante), sin círculo ni porcentaje; las píldoras de vencimiento y fin estimado están al desplegar, y Orden y «Nueva deuda» son más chicos.</li>
          <li><strong>Sin pestaña Supermercados:</strong> se eliminó la pestaña y sus accesos; tus tickets guardados no se borran y la sincronización y el hogar quedan como estaban.</li>
          <li><strong>Supermercados más simple:</strong> se eliminó «Comparar con otros supermercados»; tus tickets, aumentos, precios entre tus súper, canasta, traducción, CSV y precio por kilo/litro quedan como estaban.</li>
          <li><strong>Libre y Vencimientos cuadrados:</strong> ahora ocupan un cuadrado como los demás mini widgets, y en Acceso rápido el importe del ítem elegido se ve y se edita sin desplegar, guardando igual que en el detalle.</li>
          <li><strong>Widgets legibles y a tu elección:</strong> corregido el fondo blanco con texto blanco en tema oscuro; cada mini widget tiene selector «Mostrar» para elegir qué valor se ve grande, y la elección se guarda y sincroniza; al desplegar un widget, el detalle empuja al resto sin superponerse.</li>
          <li><strong>Widgets limpios:</strong> cada tarjeta muestra un dato grande, máximo dos líneas, icono y color suave; tocá «Ver detalle» para expandir todo y ocultá lo que no usás desde ⋮ → Personalizar esta pestaña.</li>
          <li><strong>Inicio se desplaza:</strong> los widgets cuadrados ya no atrapan el gesto; la página se mueve arriba y abajo y cada tarjeta crece con su detalle, sin scroll interno.</li>
          <li><strong>Inicio en widgets cuadrados:</strong> las tarjetas se ordenan en una grilla tipo layout, con el dato importante a la vista y el detalle dentro de cada cuadrado; se puede volver a la vista anterior desde Personalizar.</li>
          <li><strong>Supermercados sin pérdidas:</strong> los tickets se fusionan uno por uno entre el dispositivo y la nube; un documento viejo ya no hace desaparecer el ticket nuevo ni resucita el que borraste.</li>
          <li><strong>Salir con atrás:</strong> ya no hay cartel «¿Desea salir?» que no podía cerrar la app instalada; tocá atrás dos veces seguidas y Android sale de forma natural.</li>
          <li><strong>Titular nunca solo-ver:</strong> si la meta del hogar tarda o falla al abrir, tu sesión ya no queda en solo-ver en tu propio hogar; al confirmarse el titular, la pestaña se repinta editable.</li>
        </ul>
        <ul>
          <li><strong>Supermercados:</strong> precio por kilo o por litro al lado de cada producto con peso o volumen en el nombre.</li>
          <li><strong>Inicio coherente:</strong> la cifra libre nombra el mes guardado que estás viendo y la cuota automática de deudas ya se refleja en la primera carga, sin tener que entrar a Deudas.</li>
          <li><strong>Gráfico claro:</strong> «Ingresos vs. presupuesto» dice cuántos meses muestra y marca los meses futuros como proyección.</li>
          <li><strong>Calendario e IRPF:</strong> las horas y etiquetas de todo el historial se nombran como histórico, y el Simulador muestra el año actual aclarando qué tablas usa.</li>
          <li><strong>Protección de datos:</strong> una nube vacía ya no pisa tus datos locales en ninguna sección; si pasa, se conserva lo tuyo y se vuelve a subir.</li>
          <li><strong>Pendiente con detalle:</strong> el aviso ahora dice qué falta subir (por ejemplo Calendario o Deudas), no solo «Pendiente».</li>
          <li><strong>Inicio y Ajustes:</strong> la cifra libre se lee con su cuenta (ingreso − presupuesto) y Ajustes tiene textos más cortos, sin sacar ninguna función.</li>
          <li><strong>Sincronización de cuenta:</strong> las secciones que superan 200 KB (400 KB para sueldos y asistente) se omiten sin bloquear las demás; si Firestore responde permiso denegado, el aviso indica revisar y publicar firestore.rules.</li>
          <li><strong>Cierre y seguridad:</strong> al ocultar o cerrar la app se vacían también los cambios pendientes de cuenta, sueldos del hogar, supermercados y resumen del hogar; la barra de estado sigue el fondo del tema/foto/hora y una CSP limita scripts y conexiones a los servicios que usa la app.</li>
          <li><strong>Actualización y clave:</strong> al actualizar, cada archivo de la app se reintenta por separado y un fallo menor ya no tira todo el caché nuevo; en Ajustes → IA y datos hay botón <strong>Probar clave</strong> para verificar la clave de Gemini con consumo casi cero, incluso antes de guardarla.</li>
          <li><strong>Arranque y borrado:</strong> si la red va mal la app cae antes a su copia guardada en vez de quedarse colgada; el borrado de cuenta ahora incluye documentos legados, simulaciones e invitaciones propias, y los atajos al mantener pulsado el icono ponen Supermercados y Buscar entre los primeros.</li>
          <li><strong>Teclado:</strong> al cerrar el teclado en una casilla editable ya no se reabre solo por un repintado o redibujo de modal; solo vuelve cuando tocás el campo.</li>
          <li><strong>Límite Gemini:</strong> en Ajustes → IA y datos el contador muestra uso de hoy, límite diario gratuito estimado por modelo, porcentaje y peticiones restantes aproximadas.</li>
          <li><strong>Clave API:</strong> en Ajustes → IA y datos podés corregir o borrar la clave de Gemini sin que un repintado reponga el valor anterior; también hay botón Borrar.</li>
          <li><strong>Cuenta y datos:</strong> en Ajustes → IA y datos podés borrar tu cuenta y tus datos propios con confirmación escrita; no borra el hogar compartido.</li>
          <li><strong>Cuota Gemini:</strong> fotos comprimidas, PDF digital leído en local, cachés de traducciones/precios/archivos, sin cascada ante 429 y contador diario en Ajustes → IA y datos.</li>
          <li><strong>Almacenamiento local:</strong> medidor en diagnóstico con KB/MB usados sobre ~5 MB y las claves más grandes.</li>
          <li><strong>Deshacer:</strong> aviso flotante de 5 segundos al borrar en Presupuesto, Supermercados y Calendario.</li>
          <li><strong>Instantánea de seguridad:</strong> antes de importar una copia o borrar en masa queda una recuperación local en Ajustes → IA y datos.</li>
          <li><strong>Diagnóstico:</strong> últimos 30 errores guardados en el dispositivo, con botón para copiar el log.</li>
          <li><strong>Divisas y movimiento:</strong> tipo EUR/ARS/USD en caché 12 h para usar sin conexión y respeto global a «reducir movimiento».</li>
          <li><strong>Antes:</strong> conflictos de Hogar, demo invitado y zonas táctiles de 44 px.</li>
        </ul>
        <button class="btn" type="button" id="whats-new-v317-close">Entendido</button>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector('#whats-new-v317-close')?.addEventListener('click', close);
    wrap.querySelector('.whats-new-close')?.addEventListener('click', close);
    wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  };
  window.maybeShowWhatsNewV317 = () => {
    try {
      if (localStorage.getItem('economia-novedades-v317') === '1') return;
    } catch (_) { return; }
    setTimeout(() => {
      if (!document.body.classList.contains('app-gated')) window.showWhatsNewV317();
    }, 900);
  };
  window.showWhatsNewV316 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV316 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV315 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV315 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV314 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV314 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV311 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV311 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV310 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV310 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV309 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV309 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV308 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV308 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV307 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV307 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV306 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV306 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV305 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV305 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV304 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV304 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV303 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV303 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV302 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV302 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV298 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV298 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV295 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV295 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV281 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV281 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV276 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV276 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV274 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV274 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV273 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV273 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV272 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV272 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV271 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV271 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV268 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV268 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV263 = window.showWhatsNewV317;
  window.maybeShowWhatsNewV263 = window.maybeShowWhatsNewV317;
  window.showWhatsNewV262 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV262 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV261 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV261 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV260 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV260 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV259 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV259 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV258 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV258 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV257 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV257 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV255 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV255 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV256 = window.showWhatsNewV263;
  window.showWhatsNewV254 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV254 = window.maybeShowWhatsNewV263;
  window.maybeShowWhatsNewV256 = window.maybeShowWhatsNewV263;
  window.showWhatsNewV253 = window.showWhatsNewV263;
  window.maybeShowWhatsNewV253 = window.maybeShowWhatsNewV263;
  const whatsNewMenuBtn = document.getElementById('menu-whats-new');
  if (whatsNewMenuBtn) {
    whatsNewMenuBtn.onclick = () => {
      document.getElementById('toolbar-dropdown')?.classList.add('hidden');
      window.showWhatsNewV317();
    };
  }

  document.body.addEventListener('pointerdown', e => {
    const control = e.target.closest('button, [role="button"], .tab-btn');
    if (!control || control.disabled || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
  }, { passive: true });
  const authHint = (() => { try { return localStorage.getItem(KEYS.AUTH_HINT); } catch (_) { return null; } })();
  // Resolve the guest scope before preferences are loaded so guest appearance settings persist.
  guestSessionActive = authHint === 'guest';

  if (typeof initModalA11yAndScopeWatch === 'function') safeBoot('modal-a11y', () => initModalA11yAndScopeWatch());
  if (typeof initBackGestureGuard === 'function') safeBoot('back-guard', () => initBackGestureGuard());
  safeBoot('preferences', () => loadPreferencesFromStorage());
  safeBoot('irpf-auto-update', () => initIrpfTableAutoUpdate());
  safeBoot('guest-data', () => loadGuestSessionData());
  safeBoot('customization', () => applyCustomizationStyles());
  safeBoot('privacy-ui', () => applyPrivacyModeUi());
  safeBoot('tab-visibility', () => applyTabVisibility());
  safeBoot('undo-button', () => updateUndoButton());
  if (authHint === 'guest') {
    guestSessionActive = true;
    safeBoot('guest-data-2', () => loadGuestSessionData());
    safeBoot('enter-guest', () => enterAppSession('guest'));
  } else if (authHint === '1' && navigator.onLine !== false && window.location.protocol !== 'file:') {
    safeBoot('gate-checking', () => showEntryGate('checking'));
    initialAuthCheckTimer = setTimeout(() => {
      if (!cloudState.user && !guestSessionActive) {
        safeBoot('guest-data-timeout', () => loadGuestSessionData());
        safeBoot('gate-choose-timeout', () => showEntryGate('choose'));
      }
    }, 2500);
  } else {
    safeBoot('guest-data-3', () => loadGuestSessionData());
    safeBoot('gate-choose', () => showEntryGate('choose'));
  }

  const resetGuestMenuBtn = document.getElementById('menu-reset-guest');
  if (resetGuestMenuBtn) {
    resetGuestMenuBtn.onclick = () => {
      document.getElementById('toolbar-dropdown')?.classList.add('hidden');
      showConfirmDialog({
        title: '¿Poner todos los datos en 0?',
        message: 'Se borrarán los datos locales de invitado y volverán a estar todos los ingresos, gastos, deudas y nóminas en 0 listos para editar.',
        confirmLabel: 'Poner en 0',
        isDestructive: true,
        onConfirm: () => {
          loadGuestSessionData(true);
          saveLocalFinanceState();
          saveDebts();
          savePayslips();
          savePayslipBreakdowns();
          saveSimulatorState();
          saveCalendarState(false, true);
          renderActiveTab();
          showToast('Datos de invitado restablecidos a 0');
        }
      });
    };
  }

  const modalRoot = document.getElementById('modal-root');
  let lastModalCloseTouch = null;
  document.addEventListener('click', e => {
    if (!lastModalCloseTouch) return;
    // Lote C: si el click cae dentro del modal (backdrop incluido),
    // es el click legítimo que cierra vía el handler del propio
    // modal (confirmación -> onCancel, etiquetas -> onDone): no
    // suprimirlo. Solo se suprime el click sintético reorientado a
    // un control de debajo tras cerrar.
    if (e.target.closest?.('#modal-root')) { lastModalCloseTouch = null; return; }
    const previousTouch = lastModalCloseTouch;
    lastModalCloseTouch = null;
    // Mobile browsers may retarget the synthetic click to a control underneath
    // the modal after touchend removed the backdrop. Suppress that first click
    // regardless of its new target/coordinates.
    const elapsedMs = Date.now() - previousTouch.time;
    const clickX = Number(e.clientX) || 0;
    const clickY = Number(e.clientY) || 0;
    const hasClickCoordinates = clickX !== 0 || clickY !== 0;
    const distance = hasClickCoordinates
      ? Math.hypot(clickX - previousTouch.x, clickY - previousTouch.y)
      : 0;
    // Retargeted synthetic clicks keep the touch coordinates even when their
    // target changes to the menu button underneath the dismissed backdrop.
    // A genuinely new tap elsewhere must not be swallowed if no synthetic
    // click was emitted by the browser.
    if (elapsedMs < 900 && (!hasClickCoordinates || distance < 90)) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      console.debug('[modal lifecycle] suppressed synthetic click after modal close', {
        elapsedMs,
        distance,
        target: e.target?.id || e.target?.className || e.target?.tagName
      });
    } else {
      console.debug('[modal lifecycle] preserved subsequent user click', {
        elapsedMs,
        distance,
        target: e.target?.id || e.target?.className || e.target?.tagName
      });
    }
  }, true);
  if (modalRoot) {
    // Observe the actual modal root so a sheet inserted after dismissal is
    // visible in the console, including its DOM identity and lifecycle state.
    const modalLifecycleObserver = new MutationObserver(records => {
      records.forEach(record => {
        record.addedNodes.forEach(node => {
          if (node.nodeType !== 1) return;
          const insertedSettings = node.id === 'sheet-backdrop' || Boolean(node.querySelector?.('#sheet-backdrop'));
          if (insertedSettings) {
            console.warn('[modal lifecycle] Ajustes inserted into modal-root', {
              expectedOpen: Boolean(window.__customSheetOpen),
              lifecycleId: window.__customSheetLifecycleId || null,
              nodeId: node.id || null,
              rootChildren: modalRoot.children.length
            });
            console.trace('[modal lifecycle] DOM insertion observer');
          }
        });
      });
    });
    modalLifecycleObserver.observe(modalRoot, { childList: true, subtree: true });

    /* Lote C: backdrop móvil. Solo cancela/cierra si el toque EMPEZÓ
       en el backdrop; empezar dentro de la tarjeta y soltar fuera no
       cierra. Y el cierre lo hace el click del propio backdrop (su
       onclick conoce onCancel/onDone), no un closeModal() genérico
       en touchend que se saltaba esas callbacks. */
    let modalPressStartedOnBackdrop = false;
    modalRoot.addEventListener('touchstart', e => {
      modalPressStartedOnBackdrop = Boolean(e.target.classList?.contains('modal-backdrop')
        || e.target.classList?.contains('sheet-backdrop'));
    }, { passive: true });
    modalRoot.addEventListener('pointerdown', e => {
      modalPressStartedOnBackdrop = Boolean(e.target.classList?.contains('modal-backdrop')
        || e.target.classList?.contains('sheet-backdrop'));
    });
    const handleModalCloseAction = e => {
      const closeBtn = e.target.closest('#sheet-close');
      const backdrop = e.target.closest('.modal-backdrop, .sheet-backdrop');
      const onBackdrop = Boolean(backdrop && e.target === backdrop);
      if (e.type === 'touchend') {
        // Registrar para suprimir el click fantasma SOLO si este toque
        // va a cerrar el modal (botón cerrar o backdrop válido).
        if ((closeBtn || (onBackdrop && modalPressStartedOnBackdrop))
            && e.changedTouches && e.changedTouches.length) {
          const touch = e.changedTouches[0];
          lastModalCloseTouch = { x: touch.clientX, y: touch.clientY, time: Date.now() };
        }
        if (onBackdrop && !modalPressStartedOnBackdrop) {
          // Empezó dentro: que el click sintético no cierre.
          e.preventDefault();
        }
        return;
      }
      if (closeBtn) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof closeModal === 'function') closeModal();
        return;
      }
      if (onBackdrop && !modalPressStartedOnBackdrop && e.detail !== 0) {
        // Click de ratón/táctil que no empezó en el backdrop.
        e.preventDefault();
        e.stopPropagation();
      }
      modalPressStartedOnBackdrop = false;
    };
    modalRoot.addEventListener('click', handleModalCloseAction, true);
    modalRoot.addEventListener('touchend', handleModalCloseAction, { passive: false });
  }

  // v181: Firebase se inicia sí o sí aunque otro init falle.
  safeBoot('pwa', () => initPwaSupport());
  safeBoot('firebase', () => { initFirebaseCloud(); });
  safeBoot('sheet-gestures', () => initBottomSheetGestures());
  safeBoot('quick-fab', () => initQuickFab());
  safeBoot('auto-privacy', () => initAutoPrivacy());
  safeBoot('parallax', () => initBackgroundParallax());
  safeBoot('pull-refresh', () => initHomePullToRefresh());
  if (typeof processPendingInviteIfReady === 'function' && typeof pendingInviteToken === 'string' && pendingInviteToken) {
    setTimeout(() => processPendingInviteIfReady(), 600);
  }

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (customization.themeMode === 'SYSTEM') applyCustomizationStyles();
    });
  }

  document.querySelectorAll('.tab-btn[data-tab]').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

  const tabsMoreBtn = document.getElementById('btn-tabs-more');
  const tabsMorePop = document.getElementById('nav-more-popover');
  if (tabsMoreBtn && tabsMorePop) {
    // La barra inferior móvil usa backdrop-filter, que crea un containing block
    // y puede atrapar los elementos fixed. El popover vive en body para
    // posicionarse respecto al viewport sin quedar recortado por la navegación.
    if (tabsMorePop.parentElement !== document.body) document.body.appendChild(tabsMorePop);
    const positionTabsMorePopover = () => {
      if (tabsMorePop.classList.contains('hidden')) return;
      const rect = tabsMoreBtn.getBoundingClientRect();
      const width = Math.min(tabsMorePop.offsetWidth || 220, window.innerWidth - 24);
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
      tabsMorePop.style.position = 'fixed';
      tabsMorePop.style.left = `${left}px`;
      tabsMorePop.style.right = 'auto';
      if (window.innerWidth <= 720) {
        tabsMorePop.style.top = 'auto';
        tabsMorePop.style.bottom = `${Math.max(12, window.innerHeight - rect.top + 10)}px`;
      } else {
        tabsMorePop.style.top = `${rect.bottom + 8}px`;
        tabsMorePop.style.bottom = 'auto';
      }
    };
    tabsMoreBtn.onclick = e => {
      e.stopPropagation();
      if (typeof closeAllOverflowMenus === 'function') closeAllOverflowMenus();
      dropdown?.classList.add('hidden');
      const willOpen = tabsMorePop.classList.contains('hidden');
      tabsMorePop.classList.toggle('hidden', !willOpen);
      document.body.classList.toggle('nav-more-open', willOpen);
      tabsMoreBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      if (willOpen) requestAnimationFrame(positionTabsMorePopover);
    };
    tabsMorePop.onclick = e => e.stopPropagation();
    window.addEventListener('resize', positionTabsMorePopover, { passive: true });
  }

  const moreBtn = document.getElementById('btn-more-menu');
  const dropdown = document.getElementById('toolbar-dropdown');

  document.getElementById('btn-undo').onclick = () => {
    dropdown.classList.add('hidden');
    performUndo();
  };
  document.getElementById('btn-household-space').onclick = () => {
    dropdown.classList.add('hidden');
    openHouseholdModal();
  };
  const householdChip = document.getElementById('btn-household-chip');
  if (householdChip) householdChip.onclick = () => openHouseholdModal();
  const privacyBtn = document.getElementById('btn-privacy-toggle');
  if (privacyBtn) {
    privacyBtn.onclick = () => {
      dropdown.classList.add('hidden');
      uiPrefs.privacyMode = !uiPrefs.privacyMode;
      saveUiPrefs();
      applyPrivacyModeUi();
      resetAutoPrivacyIdleTimer();
      showToast(uiPrefs.privacyMode ? 'Importes ocultos' : 'Importes visibles');
    };
  }

  const syncPillEl = document.getElementById('cloud-sync-pill');
  if (syncPillEl) {
    syncPillEl.onclick = async () => {
      dropdown.classList.add('hidden');
      if (cloudState.user && fb.ready && (
        cloudState.status === 'error' ||
        cloudState.status === 'syncing' ||
        hasPendingAppearanceSync(cloudState.user.uid) ||
        hasPendingCalendarSync(cloudState.user.uid) ||
        hasAnyPendingFinanceSync(cloudState.user.uid) ||
        hasAnyPendingCollectionOps(cloudState.user.uid, cloudState.householdCode)
      )) {
        const prevErr = cloudState.error;
        await flushAllPendingCloudOps(true);
        if (cloudState.status === 'synced') {
          showToast('Sincronizado con la nube');
        } else {
          showToast(cloudState.error || prevErr || syncPillEl.title || 'Guardado localmente');
        }
      } else {
        showToast(syncPillEl.title || 'Guardado localmente');
      }
    };
  }

  moreBtn.onclick = e => {
    e.stopPropagation();
    if (typeof closeAllOverflowMenus === 'function') closeAllOverflowMenus();
    closeNavMorePopover();
    dropdown.classList.toggle('hidden');
  };
  dropdown.onclick = e => e.stopPropagation();
  document.addEventListener('click', () => {
    dropdown.classList.add('hidden');
    closeNavMorePopover();
  });

  dropdown.querySelectorAll('[data-menu]').forEach(item => {
    item.onclick = () => {
      dropdown.classList.add('hidden');
      const action = item.dataset.menu;
      if (action === 'customize-tab') {
        openCurrentTabCustomizer();
      } else if (action === 'settings') {
        openCustomizationSheet();
      } else if (action === 'share-app') {
        if (typeof shareApp === 'function') shareApp();
      } else if (action === 'install-pwa') {
        handleInstallAppClick();
      } else if (action === 'check-update') {
        handleCheckAppUpdate();
      } else if (action === 'sign-out') {
        handleGoogleSignOut();
      }
    };
  });

  document.getElementById('json-import-input').onchange = e => {
    const f = e.target.files?.[0];
    if (f) importBackupJson(f);
    e.target.value = '';
  };

  document.getElementById('payslip-file-input').onchange = e => {
    if (e.target.files?.length) analyzePayslipFilesWithGemini(e.target.files);
    e.target.value = '';
  };

  document.getElementById('wallpaper-file-input').onchange = async e => {
    const f = e.target.files?.[0];
    if (f) {
      try {
        const dataUrl = await resizeImageFile(f, 1600);
        customization.wallpaperDataUrl = dataUrl;
        customization.wallpaperSourceUrl = '';
        customization.backgroundMode = 'IMAGE';
        if (customization.wallpaperOverlayAlpha >= 0.65) customization.wallpaperOverlayAlpha = 0.38;
        saveCustomization();
        applyCustomizationStyles();
        if (window._redrawCustomSheet) window._redrawCustomSheet();
        showToast('Fondo actualizado con tu imagen');
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la imagen');
      }
    }
    e.target.value = '';
  };

  document.getElementById('icon-file-input').onchange = async e => {
    const f = e.target.files?.[0];
    if (f) {
      try {
        const dataUrl = await resizeImageFile(f, 256);
        customization.customIconDataUrl = dataUrl;
        customization.customIconSourceUrl = '';
        customization.appIconMode = 'CUSTOM_IMAGE';
        saveCustomization();
        applyCustomizationStyles();
        if (window._redrawCustomSheet) window._redrawCustomSheet();
        showToast('Icono actualizado con tu imagen');
      } catch (err) {
        showToast(err.message || 'No se pudo cargar la imagen');
      }
    }
    e.target.value = '';
  };
});

// =========================================================
// THIRD VISUAL PASS: BOTTOM SHEET GESTURES & QUICK FAB
// =========================================================
function enhanceModalAsBottomSheet(backdrop) {
  if (!backdrop || backdrop.dataset.sheetBound === '1') return;
  const card = backdrop.querySelector('.modal-card');
  if (!card) return;
  backdrop.dataset.sheetBound = '1';

  if (!card.querySelector('.sheet-grab-handle')) {
    const handle = document.createElement('div');
    handle.className = 'sheet-grab-handle';
    handle.setAttribute('aria-hidden', 'true');
    handle.innerHTML = '<span></span>';
    card.insertBefore(handle, card.firstChild);
  }

  let startY = 0;
  let startX = 0;
  let startTime = 0;
  let dragY = 0;
  let dragging = false;
  let fromHandle = false;

  const isMobileSheetViewport = () => window.matchMedia && window.matchMedia('(max-width: 720px)').matches;

  const onTouchStart = e => {
    if (!isMobileSheetViewport()) return;
    if (!e.touches || e.touches.length !== 1) return;
    const target = e.target;
    fromHandle = Boolean(target && target.closest && target.closest('.sheet-grab-handle'));
    if (!fromHandle) {
      if (card.scrollTop > 2) return;
      if (target && target.closest && target.closest('input, textarea, select, button, [role="slider"], .share-canvas-wrap, .debt-timeline-scroll')) {
        return;
      }
    }
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startTime = Date.now();
    dragY = 0;
    dragging = false;
  };

  const onTouchMove = e => {
    if (!startY || !e.touches || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    if (!dragging) {
      if (dy < 8) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15 && !fromHandle) {
        startY = 0;
        return;
      }
      dragging = true;
      card.style.transition = 'none';
      backdrop.style.transition = 'none';
    }
    if (dy > 0) {
      dragY = dy;
      card.style.transform = `translate3d(0, ${dy}px, 0)`;
      const fade = Math.max(0.25, 1 - dy / 340);
      backdrop.style.backgroundColor = `rgba(15, 23, 42, ${(0.52 * fade).toFixed(3)})`;
      if (e.cancelable) e.preventDefault();
    }
  };

  const onTouchEnd = () => {
    if (!startY) return;
    const elapsed = Math.max(1, Date.now() - startTime);
    const velocity = dragY / elapsed;
    const shouldClose = dragging && (dragY > 90 || (dragY > 52 && velocity > 0.45));
    const wasDragging = dragging;
    startY = 0;
    dragging = false;
    fromHandle = false;

    if (!wasDragging) return;
    const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
    if (shouldClose) {
      if (reduced) {
        card.style.transform = '';
        backdrop.style.backgroundColor = '';
        if (typeof closeModal === 'function') closeModal();
        else backdrop.remove();
        return;
      }
      card.style.transition = 'transform 0.2s cubic-bezier(0.32, 0.72, 0, 1)';
      card.style.transform = 'translate3d(0, 100%, 0)';
      backdrop.style.transition = 'opacity 0.18s ease';
      backdrop.style.opacity = '0';
      setTimeout(() => {
        if (typeof closeModal === 'function') closeModal();
        else backdrop.remove();
      }, 190);
    } else {
      card.style.transition = reduced ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
      card.style.transform = '';
      backdrop.style.transition = reduced ? 'none' : 'background-color 0.2s ease';
      backdrop.style.backgroundColor = '';
      setTimeout(() => {
        card.style.transition = '';
        backdrop.style.transition = '';
      }, 240);
    }
    dragY = 0;
  };

  card.addEventListener('touchstart', onTouchStart, { passive: true });
  card.addEventListener('touchmove', onTouchMove, { passive: false });
  card.addEventListener('touchend', onTouchEnd, { passive: true });
  card.addEventListener('touchcancel', onTouchEnd, { passive: true });
}

function initBottomSheetGestures() {
  const root = document.getElementById('modal-root');
  if (!root || typeof MutationObserver === 'undefined') return;
  root.querySelectorAll('.modal-backdrop').forEach(enhanceModalAsBottomSheet);
  const observer = new MutationObserver(() => {
    root.querySelectorAll('.modal-backdrop').forEach(enhanceModalAsBottomSheet);
  });
  observer.observe(root, { childList: true });
}

let fabMenuOpen = false;

function getFabQuickActions() {
  const hiddenMap = uiPrefs.hiddenTabs && typeof uiPrefs.hiddenTabs === 'object' ? uiPrefs.hiddenTabs : {};
  const isReadOnly = sec => typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(sec);
  const all = [
    {
      id: 'concept',
      tab: 'PRESUPUESTO',
      section: 'finance',
      label: 'Nueva categoría',
      sub: 'Presupuesto',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
      run: () => {
        switchTab('PRESUPUESTO');
        setTimeout(() => {
          const btn = document.getElementById('btn-add-concept') || document.getElementById('btn-add-concept-empty');
          if (btn) btn.click();
        }, 40);
      }
    },
    {
      id: 'debt',
      tab: 'DEUDAS',
      section: 'debts',
      label: 'Nueva deuda',
      sub: 'Deudas',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>',
      run: () => {
        switchTab('DEUDAS');
        setTimeout(() => {
          if (typeof openAddDebtModal === 'function') openAddDebtModal();
        }, 40);
      }
    },
    {
      id: 'goal',
      tab: 'AHORROS',
      section: 'savings',
      label: 'Nuevo objetivo',
      sub: 'Ahorro',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
      run: () => {
        switchTab('AHORROS');
        setTimeout(() => {
          if (typeof openSavingsGoalModal === 'function') openSavingsGoalModal();
        }, 40);
      }
    },
    {
      id: 'payslip',
      tab: 'NOMINAS',
      section: 'payslips',
      label: 'Nueva nómina',
      sub: 'Nóminas',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 14h6M9 17h4"/></svg>',
      run: () => {
        switchTab('NOMINAS');
        setTimeout(() => {
          if (typeof openManualPayslipModal === 'function') openManualPayslipModal();
        }, 40);
      }
    }
  ];

  const available = all.filter(item => !hiddenMap[item.tab] && !isReadOnly(item.section));
  const activeTab = uiPrefs.activeTab;
  available.sort((a, b) => (a.tab === activeTab ? 1 : (b.tab === activeTab ? -1 : 0)));
  return available;
}

function renderQuickFabMenu() {
  const menu = document.getElementById('fab-menu');
  if (!menu) return;
  const actions = getFabQuickActions();
  const activeTab = uiPrefs.activeTab;
  menu.innerHTML = actions.map(item => `
    <button type="button" class="fab-action-item ${item.tab === activeTab ? 'is-contextual' : ''}" data-fab-action="${item.id}" role="menuitem">
      <span class="fab-action-label-wrap">
        <span class="fab-action-label">${esc(item.label)}</span>
        <span class="fab-action-sub">${esc(item.tab === activeTab ? 'Sección actual' : item.sub)}</span>
      </span>
      <span class="fab-action-icon" aria-hidden="true">${item.icon}</span>
    </button>
  `).join('');

  menu.querySelectorAll('[data-fab-action]').forEach(btn => {
    btn.onclick = () => {
      const target = actions.find(a => a.id === btn.dataset.fabAction);
      closeQuickFabMenu();
      if (!target || typeof target.run !== 'function') return;
      // Rechequear solo-ver al ejecutar: el acceso pudo bajar con el
      // menú abierto.
      if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(target.section)) {
        showToast('Solo ver: esa sección compartida no se puede editar con tu acceso.');
        return;
      }
      target.run();
    };
  });
}

function closeQuickFabMenu() {
  fabMenuOpen = false;
  const mainBtn = document.getElementById('fab-main-btn');
  const menu = document.getElementById('fab-menu');
  const backdrop = document.getElementById('fab-backdrop');
  if (mainBtn) {
    mainBtn.classList.remove('is-open');
    mainBtn.setAttribute('aria-expanded', 'false');
  }
  if (menu) menu.classList.add('hidden');
  if (backdrop) backdrop.classList.add('hidden');
}

function toggleQuickFabMenu() {
  if (fabMenuOpen) {
    closeQuickFabMenu();
    return;
  }
  renderQuickFabMenu();
  const actions = getFabQuickActions();
  if (!actions.length) return;
  fabMenuOpen = true;
  const root = document.getElementById('fab-root');
  const mainBtn = document.getElementById('fab-main-btn');
  const menu = document.getElementById('fab-menu');
  const backdrop = document.getElementById('fab-backdrop');
  if (root) root.classList.remove('is-hidden', 'is-collision-hidden');
  if (mainBtn) {
    mainBtn.classList.add('is-open');
    mainBtn.setAttribute('aria-expanded', 'true');
  }
  if (menu) menu.classList.remove('hidden');
  if (backdrop) backdrop.classList.remove('hidden');
}

function refreshQuickFabVisibility() {
  const root = document.getElementById('fab-root');
  if (!root) return;
  /* v186: el círculo + queda fijo a la vista. No se oculta al hacer
     scroll ni cuando el contenido pasa por debajo; solo desaparece
     en la puerta de acceso o si no hay ninguna acción disponible
     (todas las secciones ocultas o en solo ver). */
  const gated = document.body.classList.contains('app-gated');
  const hasActions = getFabQuickActions().length > 0;
  root.classList.toggle('is-unavailable', gated || !hasActions);
  root.classList.remove('is-hidden', 'is-collision-hidden');
}

function initQuickFab() {
  const mainBtn = document.getElementById('fab-main-btn');
  const backdrop = document.getElementById('fab-backdrop');
  if (!mainBtn) return;

  mainBtn.onclick = e => {
    e.stopPropagation();
    toggleQuickFabMenu();
  };
  if (backdrop) {
    backdrop.onclick = () => closeQuickFabMenu();
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && fabMenuOpen) closeQuickFabMenu();
  });

  window.addEventListener('resize', refreshQuickFabVisibility, { passive: true });

  refreshQuickFabVisibility();
}

// =========================================================
// FIFTH VISUAL PASS: AUTO PRIVACY, PARALLAX & PULL TO REFRESH
// =========================================================
let autoPrivacyIdleTimer = null;
let autoPrivacyLastActivityTs = 0;

function triggerAutoPrivacyBlur(reason = 'auto') {
  if (document.body.classList.contains('app-gated')) return false;
  if (uiPrefs.privacyMode) return false;
  uiPrefs.privacyMode = true;
  saveUiPrefs(true);
  applyPrivacyModeUi();
  if (reason === 'idle') {
    showToast('Importes difuminados por inactividad');
  }
  return true;
}

function resetAutoPrivacyIdleTimer() {
  clearTimeout(autoPrivacyIdleTimer);
  autoPrivacyIdleTimer = null;
  const idleSec = Number(customization.autoPrivacyIdleSec) || 0;
  if (idleSec <= 0 || uiPrefs.privacyMode || document.body.classList.contains('app-gated')) return;
  autoPrivacyIdleTimer = setTimeout(() => {
    triggerAutoPrivacyBlur('idle');
  }, idleSec * 1000);
}

function initAutoPrivacy() {
  const onActivity = () => {
    const now = Date.now();
    if (now - autoPrivacyLastActivityTs < 500) return;
    autoPrivacyLastActivityTs = now;
    if (Number(customization.autoPrivacyIdleSec) > 0 && !uiPrefs.privacyMode) {
      resetAutoPrivacyIdleTimer();
    }
  };
  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(evName => {
    window.addEventListener(evName, onActivity, { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (customization.autoPrivacyOnBackground) triggerAutoPrivacyBlur('background');
    } else if (document.visibilityState === 'visible') {
      resetAutoPrivacyIdleTimer();
    }
  });
  window.addEventListener('blur', () => {
    if (customization.autoPrivacyOnBackground) triggerAutoPrivacyBlur('background');
  });
  resetAutoPrivacyIdleTimer();
}

let parallaxRafPending = false;
let lastParallaxOffsetY = null;
let scrollingIdleTimer = null;
function computeParallaxOffsetY(scrollY, reducedMotion, isGated) {
  if (reducedMotion || isGated) return 0;
  const y = Number(scrollY) || 0;
  return Math.max(-100, Math.min(0, Math.round(-y * 0.16 * 10) / 10));
}

function updateBackgroundParallax() {
  /* v248: en pantallas táctiles el parallax obligaba a recalcular
     estilos de todo el documento en cada frame de scroll (variable
     en :root) y era una fuente directa de lags/sacudones en el
     teléfono. Ahí el fondo queda fijo; en escritorio sigue igual. */
  const coarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
  const isGated = document.body.classList.contains('app-gated');
  const offsetY = coarse ? 0 : computeParallaxOffsetY(window.scrollY || document.documentElement.scrollTop || 0, reduced, isGated);
  if (offsetY === lastParallaxOffsetY) return;
  lastParallaxOffsetY = offsetY;
  document.documentElement.style.setProperty('--bg-parallax-y', `${offsetY}px`);
}

function initBackgroundParallax() {
  updateBackgroundParallax();
  window.addEventListener('scroll', () => {
    /* v248: marca de scroll para pausar blur/animaciones caras y
       diferir repintados hasta que el dedo para. */
    if (!document.documentElement.classList.contains('is-scrolling')) {
      document.documentElement.classList.add('is-scrolling');
    }
    clearTimeout(scrollingIdleTimer);
    scrollingIdleTimer = setTimeout(() => {
      document.documentElement.classList.remove('is-scrolling');
      if (typeof flushDeferredRender === 'function') flushDeferredRender();
    }, 140);
    if (parallaxRafPending) return;
    parallaxRafPending = true;
    requestAnimationFrame(() => {
      parallaxRafPending = false;
      updateBackgroundParallax();
    });
  }, { passive: true });
}

function initHomePullToRefresh() {
  const container = document.querySelector('main.container');
  const indicator = document.getElementById('home-ptr-indicator');
  const labelEl = document.getElementById('home-ptr-label');
  if (!container || !indicator) return;

  let pulling = false;
  let refreshing = false;
  let startY = 0;
  let startX = 0;
  let pullDist = 0;
  let ptrRafPending = false;
  const TRIGGER_PX = 68;
  const MAX_PULL_PX = 104;

  const setIndicatorState = (px, isRefreshing) => {
    const progress = clamp(px / TRIGGER_PX, 0, 1);
    indicator.style.setProperty('--ptr-progress', progress.toFixed(3));
    indicator.style.height = isRefreshing ? '56px' : (px > 0 ? `${Math.round(Math.min(72, px * 0.72))}px` : '0px');
    indicator.classList.toggle('is-pulling', px > 6 && !isRefreshing);
    indicator.classList.toggle('is-ready', px >= TRIGGER_PX && !isRefreshing);
    indicator.classList.toggle('is-refreshing', Boolean(isRefreshing));
    indicator.setAttribute('aria-hidden', (px > 6 || isRefreshing) ? 'false' : 'true');
    if (labelEl) {
      labelEl.textContent = isRefreshing
        ? 'Actualizando resumen...'
        : (px >= TRIGGER_PX ? 'Suelta para actualizar' : 'Desliza para actualizar');
    }
  };

  container.addEventListener('touchstart', e => {
    if (refreshing) return;
    if (uiPrefs.activeTab !== 'RESUMEN') return;
    if (document.body.classList.contains('app-gated')) return;
    if (document.getElementById('modal-root')?.children.length > 0) return;
    if ((window.scrollY || document.documentElement.scrollTop || 0) > 2) return;
    if (!e.touches || e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    pullDist = 0;
    pulling = true;
  }, { passive: true });

  container.addEventListener('touchmove', e => {
    if (!pulling || refreshing || !e.touches || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    if (dy <= 0) {
      if (pullDist > 0) {
        pullDist = 0;
        setIndicatorState(0, false);
      }
      return;
    }
    if (pullDist === 0 && Math.abs(dx) > dy * 0.9) {
      pulling = false;
      return;
    }
    if ((window.scrollY || document.documentElement.scrollTop || 0) > 2) {
      pulling = false;
      pullDist = 0;
      setIndicatorState(0, false);
      return;
    }
    if (e.cancelable && dy > 10) e.preventDefault();
    pullDist = Math.min(MAX_PULL_PX, dy * 0.55);
    if (!ptrRafPending) { ptrRafPending = true; requestAnimationFrame(() => { ptrRafPending = false; setIndicatorState(pullDist, false); }); }
  }, { passive: false });

  const finishPull = async () => {
    if (!pulling) return;
    pulling = false;
    const shouldRefresh = pullDist >= TRIGGER_PX && !refreshing;
    pullDist = 0;
    if (!shouldRefresh) {
      setIndicatorState(0, false);
      return;
    }
    refreshing = true;
    setIndicatorState(TRIGGER_PX, true);
    const minWait = new Promise(r => setTimeout(r, 420));
    try {
      if (typeof cloudState !== 'undefined' && cloudState.user && typeof fb !== 'undefined' && fb.ready) {
        await Promise.all([flushAllPendingCloudOps(true), minWait]);
      } else {
        await minWait;
      }
      renderSummaryStrip();
      if (typeof renderResumenTab === 'function') renderResumenTab();
      if (typeof refreshNavBadges === 'function') refreshNavBadges();
      showToast('Resumen actualizado');
    } catch (_) {
      showToast('Resumen actualizado localmente');
    } finally {
      refreshing = false;
      setIndicatorState(0, false);
    }
  };

  container.addEventListener('touchend', finishPull, { passive: true });
  container.addEventListener('touchcancel', () => {
    pulling = false;
    pullDist = 0;
    if (!refreshing) setIndicatorState(0, false);
  }, { passive: true });
}

