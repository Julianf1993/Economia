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

function applyTabVisibility() {
  const visible = getVisibleTabs();
  const hiddenMap = uiPrefs.hiddenTabs && typeof uiPrefs.hiddenTabs === 'object' ? uiPrefs.hiddenTabs : {};
  document.querySelectorAll('.tab-btn[data-tab]').forEach(b => {
    b.classList.toggle('hidden', Boolean(hiddenMap[b.dataset.tab]));
  });
  if (!visible.some(t => t.key === uiPrefs.startupTab)) {
    uiPrefs.startupTab = visible[0].key;
  }
  if (!visible.some(t => t.key === uiPrefs.activeTab)) {
    switchTab(visible[0].key);
  } else {
    const activeBtn = document.querySelector('.main-tabs .tab-btn.active');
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
  const activeBtn = document.querySelector('.main-tabs .tab-btn.active');
  if (activeBtn) updateNavActivePill(activeBtn, true);
}, { passive: true });

function switchTab(tab) {
  const visible = getVisibleTabs();
  const targetTab = visible.some(t => t.key === tab) ? tab : visible[0].key;
  uiPrefs.activeTab = targetTab;
  saveUiPrefs(true);
  let activeTabBtn = null;
  document.querySelectorAll('.tab-btn').forEach(b => {
    const isMatch = b.dataset.tab === targetTab;
    b.classList.toggle('active', isMatch);
    b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    if (isMatch) activeTabBtn = b;
  });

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

  dismissNavBadgeForTab(targetTab);
  renderActiveTab();
  refreshNavBadges();

  if (activeSection && !(typeof prefersReducedMotion === 'function' && prefersReducedMotion())) {
    activeSection.classList.remove('tab-enter');
    void activeSection.offsetWidth;
    activeSection.classList.add('tab-enter');
  }

  if (activeTabBtn) {
    requestAnimationFrame(() => updateNavActivePill(activeTabBtn));
    const tabsScrollEl = activeTabBtn.closest('.main-tabs');
    if (tabsScrollEl && tabsScrollEl.scrollWidth > tabsScrollEl.clientWidth + 2) {
      const targetLeft = Math.max(0, activeTabBtn.offsetLeft - (tabsScrollEl.clientWidth - activeTabBtn.offsetWidth) / 2);
      const reduced = typeof prefersReducedMotion === 'function' && prefersReducedMotion();
      if (typeof tabsScrollEl.scrollTo === 'function') {
        tabsScrollEl.scrollTo({ left: targetLeft, behavior: reduced ? 'auto' : 'smooth' });
      } else {
        tabsScrollEl.scrollLeft = targetLeft;
      }
    }
  }
}

function renderSummaryStrip() {
  const host = document.getElementById('summary-strip');
  if (!host) return;
  const show = uiPrefs.activeTab === 'SUELDO' || uiPrefs.activeTab === 'PRESUPUESTO';
  host.classList.toggle('hidden', !show);
  if (!show) return;
  const sm = computeSalaryMetrics(financeState);
  const bm = computeMonthlyMetrics(financeState, sm.activeSyncedIncome);
  const focusIdx = typeof getBudgetFocusMonthIndex === 'function' ? getBudgetFocusMonthIndex() : 0;
  const monthName = (financeState.months[focusIdx] || '').trim() || 'Mes actual';
  const net = sm.activeSyncedIncome;
  const budgeted = bm.monthTotals[focusIdx] ?? 0;
  const free = round2(net - budgeted);
  const isPos = free >= 0;

  host.innerHTML = `
    <div class="summary-strip-wrap">
      <div class="summary-strip-bar">
        <button class="summary-metric-btn" type="button" data-summary-jump="SUELDO" title="Ir a Sueldo">
          <span class="summary-metric-label">Cobro neto</span>
          <span class="summary-metric-val tabular" style="color:var(--secondary)">${formatEuro(net)}</span>
        </button>
        <button class="summary-metric-btn" type="button" data-summary-jump="PRESUPUESTO" title="Ir a Presupuesto">
          <span class="summary-metric-label">Presup. · ${esc(monthName)}</span>
          <span class="summary-metric-val tabular">${formatEuro(budgeted)}</span>
        </button>
        <button class="summary-metric-btn" type="button" data-summary-jump="PRESUPUESTO" title="Ir a Presupuesto">
          <span class="summary-metric-label">Libre</span>
          <span class="summary-metric-val tabular" style="color:${free > 0.005 ? 'var(--secondary)' : (isPos ? 'var(--text-main)' : 'var(--rose)')}">${formatSignedEuro(free)}</span>
        </button>
      </div>
    </div>
  `;

  host.querySelectorAll('[data-summary-jump]').forEach(btn => {
    btn.onclick = () => {
      const target = btn.dataset.summaryJump;
      if (uiPrefs.hiddenTabs?.[target]) return;
      switchTab(target);
    };
  });
}


const NAV_BADGES_KEY = 'finanzas_nav_badges_seen_v1';
let skeletonTimedOut = false;
let skeletonSafetyTimer = null;
let lastRenderedWasSkeleton = false;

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
}

function shouldShowInitialSkeleton() {
  if (skeletonTimedOut) return false;
  if (typeof cloudState === 'undefined' || !cloudState.user) return false;
  return cloudState.status === 'syncing' && !cloudState.profileLoaded;
}

function buildTabSkeletonHtml(tabKey) {
  if (tabKey === 'RESUMEN') {
    return `
      <div class="skel-wrap" role="status" aria-label="Cargando datos...">
        <div class="skel-head">
          <div class="skel-line" style="width:42%;height:26px"></div>
          <div class="skel-line" style="width:62%;height:14px"></div>
        </div>
        <div class="skel-card skel-hero">
          <div class="skel-line" style="width:48%;height:13px"></div>
          <div class="skel-line" style="width:55%;height:40px"></div>
          <div class="skel-line" style="width:68%;height:13px"></div>
        </div>
        <div class="skel-grid-2">
          <div class="skel-card">
            <div class="skel-line" style="width:44%;height:14px"></div>
            <div class="skel-line" style="width:58%;height:28px"></div>
            <div class="skel-line" style="width:65%;height:12px"></div>
          </div>
          <div class="skel-card">
            <div class="skel-line" style="width:44%;height:14px"></div>
            <div class="skel-line" style="width:58%;height:28px"></div>
            <div class="skel-line" style="width:65%;height:12px"></div>
          </div>
        </div>
        <div class="skel-card">
          <div class="skel-line" style="width:46%;height:16px"></div>
          <div class="skel-line" style="width:100%;height:120px;border-radius:14px"></div>
        </div>
      </div>
    `;
  }
  return `
    <div class="skel-wrap" role="status" aria-label="Cargando datos...">
      <div class="skel-card">
        <div class="skel-line" style="width:45%;height:18px"></div>
        <div class="skel-line" style="width:72%;height:13px"></div>
        <div class="skel-line" style="width:100%;height:44px;border-radius:12px"></div>
        <div class="skel-line" style="width:100%;height:44px;border-radius:12px"></div>
      </div>
      <div class="skel-card">
        <div class="skel-line" style="width:38%;height:16px"></div>
        <div class="skel-line" style="width:100%;height:84px;border-radius:12px"></div>
      </div>
    </div>
  `;
}

function renderActiveTab() {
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

  if (shouldShowInitialSkeleton() && activeEl) {
    lastRenderedWasSkeleton = true;
    renderSummaryStrip();
    activeEl.innerHTML = buildTabSkeletonHtml(uiPrefs.activeTab);
    if (!skeletonSafetyTimer) {
      skeletonSafetyTimer = setTimeout(() => {
        skeletonSafetyTimer = null;
        if (!skeletonTimedOut) {
          skeletonTimedOut = true;
          renderActiveTab();
        }
      }, 3500);
    }
    return;
  }

  if (skeletonSafetyTimer && (!cloudState || cloudState.profileLoaded || cloudState.status !== 'syncing')) {
    clearTimeout(skeletonSafetyTimer);
    skeletonSafetyTimer = null;
  }

  renderSummaryStrip();
  if (uiPrefs.activeTab === 'RESUMEN') renderResumenTab();
  else if (uiPrefs.activeTab === 'SUELDO') renderSalaryTab();
  else if (uiPrefs.activeTab === 'PRESUPUESTO') renderBudgetTab();
  else if (uiPrefs.activeTab === 'AHORROS') renderSavingsTab();
  else if (uiPrefs.activeTab === 'SIMULADOR') renderSimulatorTab();
  else if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
  else if (uiPrefs.activeTab === 'CALENDARIO') renderCalendarTab();
  else renderPayslipsTab();

  if (lastRenderedWasSkeleton && activeEl && !(typeof prefersReducedMotion === 'function' && prefersReducedMotion())) {
    lastRenderedWasSkeleton = false;
    activeEl.classList.remove('tab-enter');
    void activeEl.offsetWidth;
    activeEl.classList.add('tab-enter');
  } else {
    lastRenderedWasSkeleton = false;
  }
  refreshNavBadges();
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
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (_) {}
  setTimeout(() => window.location.reload(), 250);
}

function initPwaSupport() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || swReloading) return;
      swReloading = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then(reg => {
        swRegistration = reg;
        reg.update().catch(() => {});
      })
      .catch(() => {});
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
  }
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
    btn.innerHTML = active ? EYE_OFF_SVG : EYE_OPEN_SVG;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  loadPreferencesFromStorage();
  loadGuestSessionData();
  applyCustomizationStyles();
  applyPrivacyModeUi();
  applyTabVisibility();
  updateUndoButton();

  const hasAuthHint = (() => { try { return localStorage.getItem(KEYS.AUTH_HINT) === '1'; } catch (_) { return false; } })();
  if (hasAuthHint && navigator.onLine !== false && window.location.protocol !== 'file:') {
    showEntryGate('checking');
    initialAuthCheckTimer = setTimeout(() => {
      if (!cloudState.user && !guestSessionActive) {
        loadGuestSessionData();
        showEntryGate('choose');
      }
    }, 2500);
  } else {
    loadGuestSessionData();
    showEntryGate('choose');
  }

  const gateGoogleBtn = document.getElementById('gate-btn-google');
  if (gateGoogleBtn) {
    gateGoogleBtn.onclick = async () => {
      gateGoogleBtn.disabled = true;
      await handleGoogleSignIn();
      gateGoogleBtn.disabled = false;
    };
  }

  const gateGuestBtn = document.getElementById('gate-btn-guest');
  if (gateGuestBtn) {
    gateGuestBtn.onclick = () => {
      enterAppSession('guest');
    };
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
          saveLoanSimulations();
          saveCalendarState(false, true);
          renderActiveTab();
          if (uiPrefs.activeTab === 'DEUDAS') renderDebtsTab();
          else if (uiPrefs.activeTab === 'NOMINAS') renderPayslipsTab();
          else if (uiPrefs.activeTab === 'SIMULADOR') renderSimulatorTab();
          else if (uiPrefs.activeTab === 'CALENDARIO') renderCalendarTab();
          showToast('Datos de invitado restablecidos a 0');
        }
      });
    };
  }

  initPwaSupport();
  initFirebaseCloud();
  if (typeof processPendingInviteIfReady === 'function' && typeof pendingInviteToken === 'string' && pendingInviteToken) {
    setTimeout(() => processPendingInviteIfReady(), 600);
  }

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (customization.themeMode === 'SYSTEM') applyCustomizationStyles();
    });
  }

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
  });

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
  const privacyBtn = document.getElementById('btn-privacy-toggle');
  if (privacyBtn) {
    privacyBtn.onclick = () => {
      uiPrefs.privacyMode = !uiPrefs.privacyMode;
      saveUiPrefs();
      applyPrivacyModeUi();
      showToast(uiPrefs.privacyMode ? 'Importes ocultos' : 'Importes visibles');
    };
  }

  const syncPillEl = document.getElementById('cloud-sync-pill');
  if (syncPillEl) {
    syncPillEl.onclick = async () => {
      if (cloudState.user && fb.ready && (
        cloudState.status === 'error' ||
        hasPendingAppearanceSync(cloudState.user.uid) ||
        hasPendingCalendarSync(cloudState.user.uid) ||
        hasPendingFinanceSyncForScope(cloudState.user.uid, cloudState.householdCode) ||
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
    dropdown.classList.toggle('hidden');
  };
  dropdown.onclick = e => e.stopPropagation();
  document.addEventListener('click', () => dropdown.classList.add('hidden'));

  dropdown.querySelectorAll('[data-menu]').forEach(item => {
    item.onclick = () => {
      dropdown.classList.add('hidden');
      const action = item.dataset.menu;
      if (action === 'settings') {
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
