// =========================================================
// TAB 1: SUELDO RENDER & LIVE UPDATE
// =========================================================
const PENCIL_ICON_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1.003 1.003 0 0 0 0-1.42l-2.34-2.34a1.003 1.003 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.84-1.82z"/></svg>`;
const TRASH_ICON_SVG = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>`;
const DOTS_ICON_SVG = `<svg class="ico" style="width:18px;height:18px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>`;
const CHEVRON_DOWN_SVG = `<svg class="ledger-mobile-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>`;

function isMobileLedgerOpen(key) {
  return !!(uiPrefs.mobileLedgersExpanded && uiPrefs.mobileLedgersExpanded[key]);
}

function renderMobileLedgerToggle(key, title, valueText, subtitle = 'Ver resumen') {
  const open = isMobileLedgerOpen(key);
  return `
    <button class="ledger-mobile-toggle" type="button" data-ledger-toggle="${esc(key)}" aria-expanded="${open ? 'true' : 'false'}">
      <div class="ledger-mobile-toggle-left">
        <span class="ledger-mobile-toggle-title">${esc(title)}</span>
        <span class="ledger-mobile-toggle-kicker">${esc(subtitle)}</span>
      </div>
      <div class="ledger-mobile-toggle-right">
        <span class="ledger-mobile-toggle-val tabular">${esc(valueText)}</span>
        ${CHEVRON_DOWN_SVG}
      </div>
    </button>
  `;
}

function closeAllOverflowMenus() {
  document.querySelectorAll('.overflow-menu-popover.is-open').forEach(pop => {
    pop.classList.remove('is-open');
    const btn = pop.parentElement?.querySelector('[data-overflow-toggle]');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
  const budgetMenu = document.getElementById('budget-options-menu');
  const budgetBtn = document.getElementById('btn-budget-more');
  if (budgetMenu && !budgetMenu.classList.contains('hidden')) {
    budgetMenu.classList.add('hidden');
    if (budgetBtn) budgetBtn.setAttribute('aria-expanded', 'false');
  }
  document.querySelectorAll('.has-open-overflow-menu').forEach(el => {
    el.classList.remove('has-open-overflow-menu');
  });
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeAllOverflowMenus();
});

document.addEventListener('click', e => {
  const toggleBtn = e.target.closest('[data-overflow-toggle]');
  if (toggleBtn) {
    e.stopPropagation();
    const wrap = toggleBtn.closest('.overflow-menu-wrap');
    const pop = wrap?.querySelector('.overflow-menu-popover');
    if (!pop) return;
    const willOpen = !pop.classList.contains('is-open');
    closeAllOverflowMenus();
    document.getElementById('toolbar-dropdown')?.classList.add('hidden');
    if (typeof closeNavMorePopover === 'function') closeNavMorePopover();
    if (willOpen) {
      pop.classList.add('is-open');
      toggleBtn.setAttribute('aria-expanded', 'true');
      wrap.classList.add('has-open-overflow-menu');
      let node = wrap.parentElement;
      while (node && node !== document.body) {
        if (
          node.classList.contains('salary-profiles-card') ||
          node.classList.contains('salary-profiles-meta-row') ||
          node.classList.contains('salary-profiles-actions') ||
          node.classList.contains('card') ||
          node.classList.contains('card-header') ||
          node.classList.contains('accordion-body') ||
          node.classList.contains('earn-row-group') ||
          node.classList.contains('item-row') ||
          node.classList.contains('debt-card') ||
          node.classList.contains('swipe-card-shell') ||
          node.classList.contains('subdebt-item') ||
          node.classList.contains('ledger-card') ||
          node.classList.contains('savings-goal-item') ||
          node.classList.contains('payslip-card') ||
          node.classList.contains('cal-grid-card') ||
          node.classList.contains('flat-section') ||
          node.classList.contains('container')
        ) {
          node.classList.add('has-open-overflow-menu');
        }
        node = node.parentElement;
      }
    }
    return;
  }
  if (e.target.closest('.overflow-menu-item')) {
    closeAllOverflowMenus();
  } else if (!e.target.closest('.overflow-menu-popover')) {
    closeAllOverflowMenus();
  }
  const ledgerBtn = e.target.closest('[data-ledger-toggle]');
  if (ledgerBtn) {
    const key = ledgerBtn.dataset.ledgerToggle;
    if (!uiPrefs.mobileLedgersExpanded || typeof uiPrefs.mobileLedgersExpanded !== 'object') {
      uiPrefs.mobileLedgersExpanded = {};
    }
    const next = !uiPrefs.mobileLedgersExpanded[key];
    uiPrefs.mobileLedgersExpanded[key] = next;
    saveUiPrefs();
    ledgerBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    const card = ledgerBtn.closest('.ledger-card.mobile-collapsible');
    if (card) card.classList.toggle('is-open', next);
  }
});

let isApplyingCalendarSync = false;

function normalizeSalarySyncName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function computeCalendarPayrollCounts(rangeStart = '', rangeEnd = '') {
  const range = normalizeDateRange(rangeStart, rangeEnd);
  const { workedIds, holidayIds, nightIds } = getWorkedAndHolidayTagIds(calendarState?.tags || []);
  const daysEntries = Object.entries(calendarState?.days || {});
  const bucket = computeHoursBucket(daysEntries, workedIds, holidayIds, range, nightIds);
  return {
    range,
    rangeLabel: formatDateRangeLabel(range),
    workedDays: bucket.workedDays,
    holidayDays: bucket.holidayDays,
    bothDays: bucket.bothDays,
    nocturnidadDays: bucket.nocturnidadDays,
    nightDays: bucket.nightDays,
    festivosDays: bucket.holidayDays,
    hasWorkedTag: workedIds.size > 0,
    hasHolidayTag: holidayIds.size > 0,
    hasNightTag: nightIds.size > 0
  };
}

function findCalendarSyncSalaryTargets(state = financeState) {
  const earnings = Array.isArray(state?.earnings) ? state.earnings : [];
  const noctTargets = [];
  const festTargets = [];
  earnings.forEach((earn, idx) => {
    if (!earn || typeof earn !== 'object') return;
    const earnNameNorm = normalizeSalarySyncName(earn.name);
    if (earn.type === 'quantity_rate') {
      if (earnNameNorm.includes('nocturn') || (!earnNameNorm && earn.id === 'earn_2')) {
        noctTargets.push({ kind: 'top', item: earn, parentIdx: idx, label: earn.name || 'Nocturnidad' });
      } else if (earnNameNorm.includes('festiv') || (!earnNameNorm && earn.id === 'earn_3')) {
        festTargets.push({ kind: 'top', item: earn, parentIdx: idx, label: earn.name || 'Festivos' });
      }
    } else if (Array.isArray(earn.subItems)) {
      earn.subItems.forEach(sub => {
        if (!sub || typeof sub !== 'object' || sub.calcMode !== 'qty_rate') return;
        const subNameNorm = normalizeSalarySyncName(sub.name);
        const fullLabel = `${earn.name || 'Devengo'} › ${sub.name || 'Ítem'}`;
        if (subNameNorm.includes('nocturn')) {
          noctTargets.push({ kind: 'sub', item: sub, parentIdx: idx, label: fullLabel });
        } else if (subNameNorm.includes('festiv')) {
          festTargets.push({ kind: 'sub', item: sub, parentIdx: idx, label: fullLabel });
        }
      });
    }
  });
  return { noctTargets, festTargets };
}

function refreshEarningsDomRows() {
  const editState = getEditingSalaryState();
  const m = computeSalaryMetrics(editState);
  m.earningsBreakdown.forEach(({ subtotal, subBreakdown, meta }, idx) => {
    const amtEl = document.querySelector(`[data-earn-row-amt="${idx}"]`);
    if (amtEl) amtEl.textContent = formatEuro(subtotal);
    const metaEl = document.querySelector(`[data-earn-row-meta="${idx}"]`);
    if (metaEl) metaEl.textContent = meta;
    (subBreakdown || []).forEach(({ sub, subtotal: subAmt, error, meta: subMeta }) => {
      const sAmtEl = document.querySelector(`[data-earn-sub-row-amt="${safeCssEscape(sub.id)}"]`);
      if (sAmtEl) sAmtEl.textContent = formatEuro(subAmt);
      const sMetaEl = document.querySelector(`[data-earn-sub-row-meta="${safeCssEscape(sub.id)}"]`);
      if (sMetaEl) {
        sMetaEl.textContent = error || subMeta;
        sMetaEl.style.color = error ? 'var(--rose)' : '';
      }
    });
  });
  refreshSalaryLiveTotals();
}

function refreshSalaryCalendarSyncPreview() {
  const host = document.getElementById('cal-sync-box-host');
  if (!host) return;
  const syncSettings = getSalaryCalendarSyncSettings();
  const counts = computeCalendarPayrollCounts(syncSettings.start, syncSettings.end);
  const targets = findCalendarSyncSalaryTargets(getEditingSalaryState());
  const pill = document.getElementById('cal-sync-pill-summary');
  if (pill) pill.textContent = `Noc. ${counts.nocturnidadDays} · Fest. ${counts.festivosDays}`;
  const sub = document.getElementById('cal-sync-head-sub');
  if (sub) sub.textContent = `${counts.rangeLabel} · Trabajados + Festivos + Nocturnidad → Nocturnidad`;
  const nocVal = document.getElementById('cal-sync-noc-val');
  if (nocVal) nocVal.textContent = `${counts.nocturnidadDays} ${counts.nocturnidadDays === 1 ? 'día' : 'días'}`;
  const nocNote = document.getElementById('cal-sync-noc-note');
  if (nocNote) {
    const bothNote = counts.bothDays > 0 ? ` · ${counts.bothDays} ambos (1×)` : '';
    nocNote.textContent = `${counts.workedDays} trabaj. + ${counts.holidayDays} fest. + ${counts.nightDays || 0} noct.${bothNote}`;
  }
  const festVal = document.getElementById('cal-sync-fest-val');
  if (festVal) festVal.textContent = `${counts.festivosDays} ${counts.festivosDays === 1 ? 'día' : 'días'}`;
  const festNote = document.getElementById('cal-sync-fest-note');
  if (festNote) {
    festNote.textContent = targets.festTargets.length > 0
      ? `${targets.festTargets.map(t => `${t.label} (${formatEuro(clamp(parseNum(t.item.rate), 0, 1e5))}/u)`).join(' · ')}`
      : 'Añade un devengo Cantidad × Tarifa «Festivos»';
    festNote.classList.toggle('is-warn', targets.festTargets.length === 0);
  }
  const nocTargetNote = document.getElementById('cal-sync-noc-target');
  if (nocTargetNote) {
    nocTargetNote.textContent = targets.noctTargets.length > 0
      ? `${targets.noctTargets.map(t => `${t.label} (${formatEuro(clamp(parseNum(t.item.rate), 0, 1e5))}/u)`).join(' · ')}`
      : 'Añade un devengo Cantidad × Tarifa «Nocturnidad»';
    nocTargetNote.classList.toggle('is-warn', targets.noctTargets.length === 0);
  }
}

function getSalaryCalendarSyncSettings(profile = getActiveSalaryProfile()) {
  if (!profile) return { enabled: false, start: '', end: '' };
  // v219: si el perfil quedó con la sincronización apagada/vacía tras
  // una restauración o fusión, recuperar el ajuste guardado en uiPrefs.
  if (profile.isPrimary && profile.calendarSync && !profile.calendarSync.enabled
      && !profile.calendarSync.start && !profile.calendarSync.end
      && uiPrefs && (uiPrefs.calSyncEnabled || uiPrefs.calSyncStart || uiPrefs.calSyncEnd)) {
    profile.calendarSync = {
      enabled: Boolean(uiPrefs.calSyncEnabled),
      start: String(uiPrefs.calSyncStart || ''),
      end: String(uiPrefs.calSyncEnd || '')
    };
    if (typeof saveSalaryProfilesLocal === 'function') saveSalaryProfilesLocal();
  }
  if (!profile.calendarSync || typeof profile.calendarSync !== 'object') {
    const legacy = profile.isPrimary ? uiPrefs : null;
    profile.calendarSync = {
      enabled: Boolean(legacy?.calSyncEnabled),
      start: String(legacy?.calSyncStart || ''),
      end: String(legacy?.calSyncEnd || '')
    };
    if (typeof saveSalaryProfilesLocal === 'function') saveSalaryProfilesLocal();
  }
  return profile.calendarSync;
}

function saveSalaryCalendarSyncSettings(profileId = activeSalaryProfileId, settingsOverride = null) {
  const profile = getSalaryProfilesList().find(item => item.id === profileId);
  if (!profile) return;
  const current = settingsOverride || getSalaryCalendarSyncSettings(profile);
  profile.calendarSync = {
    enabled: Boolean(current.enabled),
    start: String(current.start || ''),
    end: String(current.end || '')
  };
  profile.updatedAt = Date.now();
  // v219: espejo en uiPrefs (viaja en apariencia) para que el ajuste
  // sobreviva aunque el perfil se recree o se fusione con una copia vieja.
  if (profile.isPrimary && typeof uiPrefs === 'object' && uiPrefs) {
    uiPrefs.calSyncEnabled = profile.calendarSync.enabled;
    uiPrefs.calSyncStart = profile.calendarSync.start;
    uiPrefs.calSyncEnd = profile.calendarSync.end;
    if (typeof saveUiPrefs === 'function') saveUiPrefs();
  }
  if (typeof saveSalaryProfilesLocal === 'function') saveSalaryProfilesLocal();
}

function applyCalendarSyncToSalary({ silent = false, pushUndo = true, source = 'manual', profileId = null, syncSettingsOverride = null } = {}) {
  if (isApplyingCalendarSync) return { changed: false, updatedNoct: 0, updatedFest: 0, counts: null };
  const profile = profileId
    ? getSalaryProfilesList().find(p => p.id === profileId)
    : getActiveSalaryProfile();
  if (!profile) return { changed: false, updatedNoct: 0, updatedFest: 0, counts: null };
  isApplyingCalendarSync = true;
  try {
    const storedSettings = getSalaryCalendarSyncSettings(profile);
    const syncSettings = syncSettingsOverride
      ? { enabled: Boolean(syncSettingsOverride.enabled), start: String(syncSettingsOverride.start || ''), end: String(syncSettingsOverride.end || '') }
      : { enabled: Boolean(storedSettings.enabled), start: String(storedSettings.start || ''), end: String(storedSettings.end || '') };
    const targetState = profile.isPrimary ? financeState : {
      incomeMode: financeState?.incomeMode || 'conjunto',
      baremoGeneral: profile.baremoGeneral,
      earnings: profile.earnings,
      deductions: profile.deductions,
      partnerSalaries: profile.partnerSalaries,
      months: financeState?.months || [],
      categories: financeState?.categories || []
    };
    const counts = computeCalendarPayrollCounts(syncSettings.start, syncSettings.end);
    const { noctTargets, festTargets } = findCalendarSyncSalaryTargets(targetState);
    const nextNoct = Math.round(clamp(counts.nocturnidadDays, 0, 10000));
    const nextFest = Math.round(clamp(counts.festivosDays, 0, 10000));
    let changed = false;

    const pendingNoctChange = noctTargets.some(t => Math.round(clamp(parseNum(t.item.quantity), 0, 10000)) !== nextNoct);
    const pendingFestChange = festTargets.some(t => Math.round(clamp(parseNum(t.item.quantity), 0, 10000)) !== nextFest);

    if ((pendingNoctChange || pendingFestChange) && profile.isPrimary && pushUndo && typeof pushUndoSnapshot === 'function') {
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
    }

    noctTargets.forEach(t => {
      const cur = Math.round(clamp(parseNum(t.item.quantity), 0, 10000));
      if (cur !== nextNoct) {
        t.item.quantity = nextNoct;
        changed = true;
      }
    });
    festTargets.forEach(t => {
      const cur = Math.round(clamp(parseNum(t.item.quantity), 0, 10000));
      if (cur !== nextFest) {
        t.item.quantity = nextFest;
        changed = true;
      }
    });

    if (changed) {
      syncEarningsNormalizedValues(targetState.earnings, targetState.baremoGeneral);
      if (profile.isPrimary) {
        saveFinanceState(false);
      } else {
        profile.baremoGeneral = targetState.baremoGeneral;
        profile.earnings = targetState.earnings;
        profile.deductions = targetState.deductions;
        profile.partnerSalaries = targetState.partnerSalaries;
        profile.updatedAt = Date.now();
        saveSalaryProfilesLocal();
      }
      if (uiPrefs?.activeTab === 'SUELDO' && getActiveSalaryProfile()?.id === profile.id) {
        if (!silent) renderSalaryTab();
        else {
          refreshEarningsDomRows();
          refreshSalaryCalendarSyncPreview();
        }
      }
    }

    if (!silent) {
      if (noctTargets.length === 0 && festTargets.length === 0) {
        showToast('No se encontraron devengos «Nocturnidad» o «Festivos» de tipo Cantidad × Tarifa');
      } else if (!changed) {
        showToast(`Ya estaba sincronizado · Noc.: ${nextNoct} d · Fest.: ${nextFest} d`);
      } else {
        showToast(`Sincronizado desde Calendario · Noc.: ${nextNoct} d · Fest.: ${nextFest} d`);
      }
    }
    return { changed, updatedNoct: noctTargets.length, updatedFest: festTargets.length, nextNoct, nextFest, counts };
  } finally {
    isApplyingCalendarSync = false;
  }
}

function applyCalendarSyncToAllProfiles() {
  const profileIds = getSalaryProfilesList().map(profile => profile.id);
  const results = [];
  profileIds.forEach(profileId => {
    const profile = getSalaryProfilesList().find(item => item.id === profileId);
    if (!profile) return;
    const settings = { ...getSalaryCalendarSyncSettings(profile) };
    if (!settings.enabled) return;
    results.push(applyCalendarSyncToSalary({
      silent: true,
      pushUndo: false,
      source: 'calendar',
      profileId,
      syncSettingsOverride: settings
    }));
  });
  return results;
}

function buildSalaryCalendarSyncHtml() {
  const syncSettings = getSalaryCalendarSyncSettings();
  const counts = computeCalendarPayrollCounts(syncSettings.start, syncSettings.end);
  const targets = findCalendarSyncSalaryTargets(getEditingSalaryState());
  const isOpen = Boolean(uiPrefs.calSyncExpanded);
  const isAuto = Boolean(syncSettings.enabled);
  const hasRange = counts.range.active;
  const bothNote = counts.bothDays > 0 ? ` · ${counts.bothDays} ambos (1×)` : '';
  const noctTargetText = targets.noctTargets.length > 0
    ? targets.noctTargets.map(t => `${t.label} (${formatEuro(clamp(parseNum(t.item.rate), 0, 1e5))}/u)`).join(' · ')
    : 'Añade un devengo Cantidad × Tarifa «Nocturnidad»';
  const festTargetText = targets.festTargets.length > 0
    ? targets.festTargets.map(t => `${t.label} (${formatEuro(clamp(parseNum(t.item.rate), 0, 1e5))}/u)`).join(' · ')
    : 'Añade un devengo Cantidad × Tarifa «Festivos»';
  return `
    <div class="cal-sync-box ${isOpen ? 'is-open' : ''} ${isAuto ? 'is-enabled' : ''}" id="cal-sync-box-host">
      <button type="button" class="cal-sync-head" id="btn-cal-sync-toggle" aria-expanded="${isOpen ? 'true' : 'false'}">
        <div class="cal-sync-head-info">
          <div class="cal-sync-title-row">
            <span>Sincronizar con Calendario</span>
            <span class="subtle-meta-text">${isAuto ? 'Auto' : 'Manual'}</span>
          </div>
        </div>
        <div class="cal-sync-head-right">
          ${isOpen ? '' : `<span class="cal-sync-pill-summary tabular" id="cal-sync-pill-summary">Noc. ${counts.nocturnidadDays} · Fest. ${counts.festivosDays}</span>`}
          <svg class="cal-sync-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
          </svg>
        </div>
      </button>
      ${isOpen ? `
        <div class="cal-sync-body">
          <div class="cal-sync-stats-grid">
            <div class="cal-sync-stat">
              <span class="cal-sync-stat-label">Nocturnidad</span>
              <span class="cal-sync-stat-val tabular" id="cal-sync-noc-val">${counts.nocturnidadDays} ${counts.nocturnidadDays === 1 ? 'día' : 'días'}</span>
              <span class="cal-sync-stat-note tabular" id="cal-sync-noc-note">${counts.workedDays} trabaj. + ${counts.holidayDays} fest. + ${counts.nightDays || 0} noct.${bothNote}</span>
              <span class="cal-sync-stat-note tabular ${targets.noctTargets.length === 0 ? 'is-warn' : ''}" id="cal-sync-noc-target">${esc(noctTargetText)}</span>
            </div>
            <div class="cal-sync-stat">
              <span class="cal-sync-stat-label">Festivos</span>
              <span class="cal-sync-stat-val tabular" id="cal-sync-fest-val">${counts.festivosDays} ${counts.festivosDays === 1 ? 'día' : 'días'}</span>
              <span class="cal-sync-stat-note">Etiqueta «Festivo» en el tramo</span>
              <span class="cal-sync-stat-note tabular ${targets.festTargets.length === 0 ? 'is-warn' : ''}" id="cal-sync-fest-note">${esc(festTargetText)}</span>
            </div>
          </div>

          <div class="cal-sync-dates">
            <div class="cal-range-field">
              <label for="cal-sync-start">Desde</label>
              <input type="date" id="cal-sync-start" value="${esc(syncSettings.start || '')}" />
            </div>
            <div class="cal-range-field">
              <label for="cal-sync-end">Hasta</label>
              <input type="date" id="cal-sync-end" value="${esc(syncSettings.end || '')}" />
            </div>
          </div>

          <div class="cal-sync-presets">
            <button type="button" class="cal-mini-btn ${!hasRange ? 'active' : ''}" data-cal-sync-preset="ALL">Todo</button>
            <button type="button" class="cal-mini-btn" data-cal-sync-preset="THIS_MONTH">Este mes</button>
            <button type="button" class="cal-mini-btn" data-cal-sync-preset="PREV_MONTH">Mes ant.</button>
          </div>

          <label class="cal-sync-toggle-row" for="cal-sync-auto-chk">
            <span class="cal-sync-toggle-text">
              <span class="cal-sync-toggle-title">Sincronización automática</span>
              <span class="cal-sync-toggle-sub">Actualiza Nocturnidad y Festivos al editar el calendario</span>
            </span>
            <input type="checkbox" id="cal-sync-auto-chk" ${isAuto ? 'checked' : ''} />
          </label>

          <div class="cal-sync-actions">
            <button type="button" class="btn btn-primary" id="btn-cal-sync-apply">
              Aplicar a Sueldo
            </button>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function buildSalaryProfilesBarHtml() {
  const profiles = getSalaryProfilesList();
  const active = getActiveSalaryProfile();
  const isDraft = Boolean(active && !active.isPrimary);
  const canDelete = profiles.length > 1;
  return `
    <div class="salary-profiles-card flat-section">
      <div class="salary-profiles-top">
        <div class="salary-profiles-chips" role="tablist" aria-label="Sueldos guardados">
          ${profiles.map(p => {
            const isActive = p.id === active.id;
            return `
              <button type="button" class="salary-profile-chip ${isActive ? 'active' : ''}" data-sal-profile-switch="${esc(p.id)}" role="tab" aria-selected="${isActive ? 'true' : 'false'}">
                <span class="salary-profile-dot ${p.isPrimary ? 'is-primary' : ''}" aria-hidden="true"></span>
                <span class="salary-profile-chip-copy"><span>${esc(p.name)}</span>${isActive ? '' : `<small class="salary-profile-net tabular">${formatEuro(computeSalaryMetrics({ incomeMode: financeState?.incomeMode || 'conjunto', baremoGeneral: p.baremoGeneral, earnings: p.earnings, deductions: p.deductions, partnerSalaries: p.partnerSalaries, months: financeState?.months || [], categories: financeState?.categories || [] }).totalNetoConjunto)}</small>`}</span>
              </button>
            `;
          }).join('')}
        </div>
        <div class="salary-profiles-actions">
          <button type="button" class="btn btn-tonal salary-profile-new-btn" id="btn-new-salary-profile">
            <svg class="ico" style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
            Nuevo
          </button>
          ${isDraft ? `<button type="button" class="btn btn-primary salary-profile-act-btn" id="btn-promote-salary-profile">Usar como actual</button>` : ''}
          <div class="overflow-menu-wrap">
            <button type="button" class="overflow-menu-btn salary-profile-menu-btn" data-overflow-toggle aria-haspopup="true" aria-expanded="false" aria-label="Opciones del sueldo" title="Más opciones del sueldo">${DOTS_ICON_SVG}</button>
            <div class="overflow-menu-popover" role="menu">
              <button type="button" class="overflow-menu-item" id="btn-rename-salary-profile" role="menuitem">
                <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
                <span>Renombrar</span>
              </button>
              <button type="button" class="overflow-menu-item" id="btn-dup-salary-profile" role="menuitem">
                <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>Duplicar</span>
              </button>
              ${canDelete ? `
                <div class="overflow-menu-divider" role="separator"></div>
                <button type="button" class="overflow-menu-item is-danger" id="btn-del-salary-profile" role="menuitem">
                  <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                  <span>Eliminar</span>
                </button>
              ` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function openNewSalaryProfileModal() {
  const root = document.getElementById('modal-root');
  const nextMonth = MONTH_SUGGESTIONS[(new Date().getMonth() + 1) % 12] || 'Siguiente';
  let copyMode = 'COPY';
  let makePrimary = false;
  let draftName = `${nextMonth} ${new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear()}`;
  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-title">Nuevo sueldo</div>
          <p class="modal-sub" style="margin:-0.2rem 0 0.75rem;font-size:0.84rem;color:var(--text-muted)">Crea un sueldo nuevo sin borrar el actual para preparar el próximo mes con calma.</p>
          <div class="field-group">
            <label class="field-label" for="m-sal-prof-name">Nombre</label>
            <input class="input" id="m-sal-prof-name" type="text" maxlength="48" value="${esc(draftName)}" placeholder="Ej. Próximo mes" />
          </div>
          <div class="field-group">
            <span class="field-label">Punto de partida</span>
            <div class="pill-row">
              <button class="choice-pill ${copyMode === 'COPY' ? 'selected' : ''}" type="button" id="m-sal-copy">Copiar del actual</button>
              <button class="choice-pill ${copyMode === 'EMPTY' ? 'selected' : ''}" type="button" id="m-sal-empty">Empezar en blanco</button>
            </div>
          </div>
          <label class="cal-sync-toggle-row" for="m-sal-make-primary" style="margin-top:0.35rem">
            <span class="cal-sync-toggle-text">
              <span class="cal-sync-toggle-title">Usar como sueldo actual</span>
              <span class="cal-sync-toggle-sub">Desmarcado = se guarda como borrador sin cambiar Inicio ni Presupuesto</span>
            </span>
            <input type="checkbox" id="m-sal-make-primary" ${makePrimary ? 'checked' : ''} />
          </label>
          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary" type="button" id="m-ok">Crear sueldo</button>
          </div>
        </div>
      </div>
    `;
    const sync = () => {
      draftName = document.getElementById('m-sal-prof-name')?.value || draftName;
      makePrimary = Boolean(document.getElementById('m-sal-make-primary')?.checked);
    };
    document.getElementById('m-sal-copy').onclick = () => { sync(); copyMode = 'COPY'; draw(); };
    document.getElementById('m-sal-empty').onclick = () => { sync(); copyMode = 'EMPTY'; draw(); };
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
    document.getElementById('m-ok').onclick = () => {
      sync();
      const created = createSalaryProfile({
        name: draftName,
        copyFromCurrent: copyMode === 'COPY',
        makePrimary
      });
      if (!created) return;
      uiPrefs.earningsExpanded = true;
      saveUiPrefs();
      closeModal();
      renderSalaryTab();
      renderSummaryStrip();
      showToast(makePrimary ? `«${created.name}» creado y activado` : `Borrador «${created.name}» creado`);
    };
  }
  draw();
  setTimeout(() => document.getElementById('m-sal-prof-name')?.focus(), 30);
}

function openRenameSalaryProfileModal(profile) {
  if (!profile) return;
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-title">Renombrar sueldo</div>
        <div class="field-group">
          <label class="field-label" for="m-sal-ren-name">Nombre</label>
          <input class="input" id="m-sal-ren-name" type="text" maxlength="48" value="${esc(profile.name)}" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" type="button" id="m-cancel">Cancelar</button>
          <button class="btn btn-primary" type="button" id="m-ok">Guardar</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('m-cancel').onclick = closeModal;
  document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
  document.getElementById('m-ok').onclick = () => {
    const val = document.getElementById('m-sal-ren-name')?.value || '';
    if (renameSalaryProfile(profile.id, val)) {
      closeModal();
      renderSalaryTab();
      showToast('Nombre actualizado');
    } else {
      showToast('Escribe un nombre válido');
    }
  };
  setTimeout(() => document.getElementById('m-sal-ren-name')?.focus(), 30);
}

function buildSalaryEarningsMiniChartHtml(earningsBreakdown) {
  const totals = new Map();
  (Array.isArray(earningsBreakdown) ? earningsBreakdown : []).forEach(row => {
    const name = String(row?.item?.name || row?.name || 'Devengo').trim() || 'Devengo';
    totals.set(name, (totals.get(name) || 0) + Math.max(0, Number(row?.subtotal) || 0));
  });
  const entries = [...totals.entries()].filter(([, value]) => value > 0.005).sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (!entries.length) return '';
  const max = Math.max(...entries.map(([, value]) => value), 1);
  return '<details class="salary-earnings-mini"><summary class="salary-earnings-mini-head"><strong>Devengos por concepto</strong><span>Este mes</span></summary><div class="salary-earnings-mini-body">' +
    entries.map(([name, value], index) => '<div class="salary-earnings-mini-row ' + (index === 0 ? 'is-highest' : '') + '" title="' + esc(name) + ' · ' + formatEuro(value) + '"><span>' + esc(name) + (index === 0 ? '<small class="salary-earnings-highest">Mayor</small>' : '') + '</span><i><b style="width:' + (value / max * 100).toFixed(1) + '%"></b></i><strong class="tabular">' + formatEuro(value) + '</strong></div>').join('') +
    '</div></details>';
}

function buildSalaryPayslipMiniChartHtml() {
  if (!Array.isArray(payslips) || payslips.length === 0) return '';
  const entries = payslips.slice(0, 6).reverse();
  const displayAmount = item => Math.max(0, Number(item?.netSalary) || Number(item?.grossSalary) || 0);
  const highestItem = payslips.reduce((best, item) => displayAmount(item) > displayAmount(best) ? item : best, payslips[0]);
  const maxNet = Math.max(0, ...entries.map(displayAmount));
  const now = new Date();
  const monthLabel = `${MONTH_SUGGESTIONS[now.getMonth()] || ''} ${now.getFullYear()}`.trim().toLocaleLowerCase('es');
  const bars = entries.map(item => {
    const value = displayAmount(item);
    const isHighest = item === highestItem;
    const period = String(item.periodLabel || 'Nómina').trim();
    const parts = period.split(/\\s+/);
    const shortLabel = `${(parts[0] || 'Mes').slice(0, 3)}${parts[1] ? ` '${parts[1].slice(-2)}` : ''}`;
    const isCurrent = period.toLocaleLowerCase('es') === monthLabel;
    const height = maxNet > 0 ? Math.max(6, (value / maxNet) * 100) : 6;
    return `<div class="salary-history-bar-item ${isCurrent ? 'is-current' : ''} ${isHighest ? 'is-highest' : ''}" title="${esc(period)} · ${formatEuro(value)}">
      ${isHighest ? '<span class="salary-history-highest-badge">Más alta</span>' : ''}
      <span class="salary-history-bar-value">${formatEuro(value)}</span>
      <span class="salary-history-bar-track"><span class="salary-history-bar-fill" style="height:${height.toFixed(1)}%"></span></span>
      <span class="salary-history-bar-label">${esc(shortLabel)}</span>
    </div>`;
  }).join('');
  return `<section class="salary-history-card" aria-label="Historial de nóminas guardadas">
    <div class="salary-history-title">Últimas nóminas guardadas</div>
    <div class="salary-history-bars">${bars}</div>
  </section>`;
}

function buildSalaryMonthComparisonHtml() {
  if (!Array.isArray(payslips) || payslips.length < 2) return '';
  const periodKey = item => {
    const label = String(item?.periodLabel || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const names = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
    const m = label.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
    const y = label.match(/\b(19|20)\d{2}\b/);
    if (m) return (y ? Number(y[0]) : new Date().getFullYear()) * 12 + (m[1] === 'setiembre' ? 8 : names.indexOf(m[1]));
    const created = Number(item?.createdAtMillis) || 0;
    return created ? new Date(created).getFullYear() * 12 + new Date(created).getMonth() : -1;
  };
  const ordered = payslips.slice().sort((a, b) => (periodKey(b) - periodKey(a)) || ((Number(b?.createdAtMillis) || 0) - (Number(a?.createdAtMillis) || 0)));
  const latest = ordered[0];
  const previous = ordered[1];
  if (!latest || !previous || !latest.periodLabel || !previous.periodLabel) return '';
  const latestNet = Number(latest.netSalary) || 0;
  const previousNet = Number(previous.netSalary) || 0;
  if (previousNet <= 0) return '';
  const delta = latestNet - previousNet;
  const pct = (delta / previousNet) * 100;
  const direction = Math.abs(delta) < 0.005 ? 'flat' : delta > 0 ? 'up' : 'down';
  const arrow = direction === 'up' ? '↑' : direction === 'down' ? '↓' : '→';
  const label = direction === 'flat' ? 'Sin cambios' : `${arrow} ${formatPercent(Math.abs(pct))}%`;
  const amountLabel = direction === 'flat' ? formatEuro(0) : `${delta > 0 ? '+' : '−'}${formatEuro(Math.abs(delta))}`;
  return `<span class="salary-month-comparison is-${direction}" title="${esc(latest.periodLabel)} frente a ${esc(previous.periodLabel)}">${label} <strong class="salary-month-difference">${amountLabel}</strong> <small>vs. mes anterior</small></span>`;
}

function buildSalaryProfileComparisonHtml() {
  const profiles = getSalaryProfilesList();
  if (!Array.isArray(profiles) || profiles.length < 2) return '';
  const active = getActiveSalaryProfile();
  const primary = profiles.find(p => p.isPrimary) || profiles[0];
  const other = active && active.id !== primary.id ? active : profiles.find(p => p.id !== primary.id);
  if (!other) return '';
  const netOf = p => computeSalaryMetrics({ incomeMode: financeState?.incomeMode || 'conjunto', baremoGeneral: p.baremoGeneral, earnings: p.earnings, deductions: p.deductions, partnerSalaries: p.partnerSalaries, months: financeState?.months || [], categories: financeState?.categories || [] }).totalNetoConjunto;
  const primaryNet = netOf(primary);
  const otherNet = netOf(other);
  if (!(primaryNet > 0.005)) return '';
  const delta = round2(otherNet - primaryNet);
  const pct = (delta / primaryNet) * 100;
  const direction = Math.abs(delta) < 0.005 ? 'flat' : delta > 0 ? 'up' : 'down';
  const arrow = direction === 'up' ? '↑' : direction === 'down' ? '↓' : '→';
  const amountLabel = direction === 'flat' ? formatEuro(0) : `${delta > 0 ? '+' : '−'}${formatEuro(Math.abs(delta))}`;
  return `<span class="salary-month-comparison salary-profile-comparison is-${direction}" title="${esc(other.name)} frente a ${esc(primary.name)}">${arrow} ${formatPercent(Math.abs(pct))}% <strong class="salary-month-difference">${amountLabel}</strong> <small>«${esc(other.name)}» vs. sueldo actual</small></span>`;
}

function renderSalaryTab() {
  const container = document.getElementById('tab-sueldo');
  const editState = getEditingSalaryState();
  const m = computeSalaryMetrics(editState);
  const salaryNow = new Date();
  const salaryMonthBounds = getMonthPresetBounds(salaryNow.getFullYear(), salaryNow.getMonth());
  const salaryHourRange = normalizeDateRange(salaryMonthBounds.start, salaryMonthBounds.end);
  const salaryWorkTags = getWorkedAndHolidayTagIds(calendarState?.tags || []);
  const salaryCalendarBucket = computeHoursBucket(
    Object.entries(calendarState?.days || {}),
    salaryWorkTags.workedIds,
    salaryWorkTags.holidayIds,
    salaryHourRange
  );
  const salaryCalendarHours = salaryCalendarBucket.hours;
  const salaryWorkedDays = Number(salaryCalendarBucket.workedDays) || 0;
  const estimatedNetPerHour = salaryCalendarHours > 0 ? round2(m.totalNetoConjunto / salaryCalendarHours) : null;
  const estimatedNetPerDay = salaryWorkedDays > 0 ? round2(m.totalNetoConjunto / salaryWorkedDays) : null;

  container.innerHTML = `
    ${buildSalaryProfilesBarHtml()}
    <div class="salary-net-highlight" aria-label="Sueldo neto del mes">
      ${m.partnerBreakdown.length > 0 ? `
      <div class="salary-net-figures">
        <div class="salary-net-figure is-primary">
          <span class="salary-net-highlight-label">NETO NÓMINA PRINCIPAL</span>
          <span class="salary-net-highlight-amount tabular" id="salary-net-primary-amount">${formatEuro(m.tuNeto)}</span>
        </div>
        <div class="salary-net-figure is-total">
          <span class="salary-net-highlight-label">NETO TOTAL</span>
          <span class="salary-net-highlight-amount tabular" id="salary-net-highlight-amount">${formatEuro(m.totalNetoConjunto)}</span>
          <span class="salary-net-figure-note">con ${m.partnerBreakdown.length} ${m.partnerBreakdown.length === 1 ? 'nómina adicional' : 'nóminas adicionales'}</span>
        </div>
      </div>` : `
      <span class="salary-net-highlight-label">NETO DEL MES</span>
      <span class="salary-net-highlight-amount tabular" id="salary-net-highlight-amount">${formatEuro(m.totalNetoConjunto)}</span>`}
      <span class="salary-net-annual-estimate" id="salary-net-annual-estimate">Neto anual estimado${m.partnerBreakdown.length > 0 ? ' (total)' : ''} · ${formatEuro(round2(m.totalNetoConjunto * 12))} (proyección × 12)</span>
      ${buildSalaryProfileComparisonHtml()}
      ${buildSalaryMonthComparisonHtml()}
      ${estimatedNetPerDay !== null ? `<div class="salary-net-daily">≈ ${formatEuro(estimatedNetPerDay)}/día trabajado · ${salaryWorkedDays} días en calendario</div>` : ''}
      ${estimatedNetPerHour !== null ? `<div class="salary-net-hourly">≈ ${formatEuro(estimatedNetPerHour)}/h estimados · ${formatHoursSpanish(salaryCalendarHours)} en calendario</div>` : ''}
      <div class="salary-proportion" aria-label="Proporción de devengos y deducciones">
        <div class="salary-proportion-track" role="img" aria-label="Barra de proporción de devengos y deducciones">
          <span class="salary-proportion-earnings" style="width:${(Math.max(0, Number(m.totalBruto) || 0) + Math.max(0, Number(m.totalDescuentos) || 0)) > 0 ? (Math.max(0, Number(m.totalBruto) || 0) / (Math.max(0, Number(m.totalBruto) || 0) + Math.max(0, Number(m.totalDescuentos) || 0)) * 100).toFixed(2) : 0}%"></span>
          <span class="salary-proportion-deductions" style="width:${(Math.max(0, Number(m.totalBruto) || 0) + Math.max(0, Number(m.totalDescuentos) || 0)) > 0 ? (Math.max(0, Number(m.totalDescuentos) || 0) / (Math.max(0, Number(m.totalBruto) || 0) + Math.max(0, Number(m.totalDescuentos) || 0)) * 100).toFixed(2) : 0}%"></span>
        </div>
        <div class="salary-proportion-legend">
          <span><i class="is-earnings"></i> Devengos</span>
          <span><i class="is-deductions"></i> Deducciones</span>
        </div>
      </div>
    </div>
    ${buildSalaryEarningsMiniChartHtml(m.earningsBreakdown)}
    ${buildSalaryPayslipMiniChartHtml()}
    <div class="salary-grid">
      <div class="stack">
        <!-- EARNINGS SECTION (FLAT COLLAPSIBLE) -->
        <div class="card flat-section allow-popover-overflow">
          <div class="card-header collapsible ${uiPrefs.earningsExpanded ? 'open' : ''}" id="toggle-earnings">
            <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
              <span class="salary-section-icon is-earnings" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></span><div class="card-header-title">Devengos</div>
              <span class="subtle-meta-text tabular">${m.earningsBreakdown.length}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <span class="header-inline-total emerald tabular" id="earn-header-badge">${formatEuro(m.totalBruto)}</span>
              <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
                <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
              </svg>
            </div>
          </div>
          <div class="accordion-body ${uiPrefs.earningsExpanded ? '' : 'is-collapsed'}" id="earnings-collapse">
            <div class="accordion-inner">
              <div class="card-body" id="earnings-body">
                <div class="baremo-general-bar">
                  <div class="baremo-general-info">
                    <div class="baremo-general-title">
                      <span>Baremo general</span>
                    </div>
                  </div>
                  <div class="baremo-general-input-wrap">
                    <input class="input tabular baremo-general-input" id="baremo-general-input" type="number" step="any" min="0" max="1000000" value="${m.baremoGeneral > 0 ? m.baremoGeneral : ''}" placeholder="0" aria-label="Baremo general" />
                  </div>
                </div>
                ${buildSalaryCalendarSyncHtml()}
                ${m.earningsBreakdown.length === 0 ? `<div class="empty-box"><strong>Todavía no hay devengos cargados</strong><span>Pulsa «Añadir devengo» para empezar a calcular tu nómina.</span></div>` : m.earningsBreakdown.map(({ item, subtotal, subBreakdown, meta }, idx) => {
                  const itemName = (item.name || '').trim() || 'Devengo';
                  const maxEarningRowValue = Math.max(1, ...m.earningsBreakdown.map(row => Math.max(0, Number(row.subtotal) || 0)));
                  const earningRowPct = Math.max(0, Math.min(100, (Math.max(0, Number(subtotal) || 0) / maxEarningRowValue) * 100));
                  const hasSubs = subBreakdown && subBreakdown.length > 0;
                  const isOpen = hasSubs && Boolean(uiPrefs.expandedEarningIds && uiPrefs.expandedEarningIds[item.id]);
                  return `
                  <div class="earn-row-group ${isOpen ? 'is-open' : ''}">
                    <div class="item-row" data-earn-row-edit="${idx}">
                      <div class="item-row-info">
                        ${hasSubs ? `
                          <button class="earn-row-trigger" type="button" data-earn-toggle="${esc(item.id)}" aria-expanded="${isOpen ? 'true' : 'false'}" title="${isOpen ? 'Contraer ítems' : 'Desplegar ítems'}">
                            <div class="earn-row-title-line">
                              <svg class="earn-row-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.29 6.71a.996.996 0 0 0 0 1.41L13.17 12l-3.88 3.88a.996.996 0 1 0 1.41 1.41l4.59-4.59a.996.996 0 0 0 0-1.41L10.7 6.7c-.38-.38-1.02-.38-1.41.01z"/></svg>
                              <span class="item-row-name">${esc(itemName)}</span>
                              <span class="subtle-meta-text tabular">${subBreakdown.length}</span>
                            </div>
                          </button>
                        ` : `
                          <div style="display:flex;align-items:center;gap:0.35rem;flex-wrap:wrap">
                            <div class="item-row-name">${esc(itemName)}</div>
                          </div>
                        `}
                      </div>
                      <div class="item-row-right">
                        <span class="item-row-amount emerald tabular" data-earn-row-amt="${idx}">${formatEuro(subtotal)}</span>
                        <div class="overflow-menu-wrap">
                          <button type="button" class="overflow-menu-btn" data-overflow-toggle aria-haspopup="true" aria-expanded="false" aria-label="Opciones de ${esc(itemName)}">${DOTS_ICON_SVG}</button>
                          <div class="overflow-menu-popover" role="menu">
                            <button type="button" class="overflow-menu-item" data-earn-edit="${idx}" role="menuitem">${PENCIL_ICON_SVG}<span>Editar</span></button>
                            ${!hasSubs && item.type === 'fixed' ? `<button type="button" class="overflow-menu-item" data-earn-split="${idx}" role="menuitem"><span>Dividir en ítems</span></button>` : ''}
                            <div class="overflow-menu-divider" role="separator"></div>
                            <button type="button" class="overflow-menu-item is-danger" data-earn-del="${idx}" role="menuitem">${TRASH_ICON_SVG}<span>Eliminar</span></button>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div class="earn-row-mini-track" role="img" aria-label="Peso de ${esc(itemName)} dentro de los devengos"><span style="width:${earningRowPct.toFixed(1)}%"></span></div>
                    ${hasSubs ? `
                      <div class="earn-sub-drawer">
                        <div class="earn-sub-drawer-inner">
                          <div class="earn-sub-list">
                            ${subBreakdown.map(({ sub, subtotal: subAmt, error, meta: subMeta }) => {
                              const dotCls = sub.calcMode === 'qty_rate' ? 'is-qty' : (sub.calcMode === 'ref_op' || sub.calcMode === 'formula' ? 'is-calc' : '');
                              return `
                                <button class="earn-sub-row" type="button" data-earn-sub-edit="${idx}" data-earn-sub-id="${esc(sub.id)}">
                                  <div class="earn-sub-left">
                                    <span class="earn-mode-dot ${dotCls}"></span>
                                    <div class="earn-sub-text">
                                      <span class="earn-sub-name">${esc((sub.name || '').trim() || 'Ítem')}</span>
                                      <span class="earn-sub-meta tabular" data-earn-sub-row-meta="${esc(sub.id)}"${error ? ' style="color:var(--rose)"' : ''}>${esc(error || subMeta)}</span>
                                    </div>
                                  </div>
                                  <span class="earn-sub-amt tabular" data-earn-sub-row-amt="${esc(sub.id)}">${formatEuro(subAmt)}</span>
                                </button>
                              `;
                            }).join('')}
                            <div class="earn-sub-foot">
                              <button class="earn-sub-foot-btn" type="button" data-earn-sub-add="${idx}">
                                <svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                                Añadir ítem
                              </button>
                              <button class="earn-sub-foot-btn" type="button" data-earn-edit="${idx}" style="color:var(--text-muted)">
                                Gestionar
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ` : ''}
                  </div>
                  `;
                }).join('')}
                <button class="btn btn-tonal btn-block" id="btn-add-earning" type="button">
                  <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                  Añadir devengo
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- DEDUCTIONS SECTION (FLAT COLLAPSIBLE) -->
        <div class="card flat-section allow-popover-overflow">
          <div class="card-header collapsible ${uiPrefs.deductionsExpanded ? 'open' : ''}" id="toggle-deductions">
            <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
              <span class="salary-section-icon is-deductions" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg></span><div class="card-header-title">Deducciones</div>
              <span class="subtle-meta-text tabular">${m.deductionBreakdown.length}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <span class="header-inline-total tabular" id="ded-header-badge">${formatEuro(m.totalDescuentos)}</span>
              <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
                <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
              </svg>
            </div>
          </div>
          <div class="accordion-body ${uiPrefs.deductionsExpanded ? '' : 'is-collapsed'}" id="deductions-collapse">
            <div class="accordion-inner">
              <div class="card-body" id="deductions-body">
                <p class="subs-note">${esc(getIrpfDatasetStatus(taxRules).label)}${getIrpfDatasetStatus(taxRules).warning ? ` · ${esc(getIrpfDatasetStatus(taxRules).warning)}` : ''} El % de IRPF de esta tarjeta es el de tu nómina y no cambia solo: las tablas actualizadas alimentan el simulador, la recomendación de Nóminas y el resumen fiscal.</p>
                ${m.deductionBreakdown.length === 0 ? `<div class="empty-box"><strong>Sin deducciones cargadas</strong><span>Añade IRPF, Seguridad Social u otros descuentos si corresponde.</span></div>` : m.deductionBreakdown.map(({ item, amount }, idx) => {
                  const dedName = (item.name || '').trim() || 'Deducción';
                  return `
                  <div class="item-row">
                    <div class="item-row-info">
                      <div style="display:flex;align-items:center;gap:0.35rem">
                        <div class="item-row-name">${esc(dedName)}</div>
                      </div>
                      <div class="salary-deduction-mini-track ${amount <= 0.005 || m.totalDescuentos <= 0.005 ? 'is-zero' : ''}" role="img" aria-label="${formatPercent(m.totalDescuentos > 0 ? amount / m.totalDescuentos * 100 : 0)}% del total de deducciones"><span class="${amount <= 0.005 || m.totalDescuentos <= 0.005 ? 'is-zero' : ''}" style="width:${m.totalDescuentos > 0 ? Math.min(100, amount / m.totalDescuentos * 100).toFixed(2) : 0}%"></span></div>
                    </div>
                    <div class="item-row-right">
                      <span class="item-row-amount rose tabular">− ${formatEuro(amount)}</span>
                      <div class="overflow-menu-wrap">
                        <button type="button" class="overflow-menu-btn" data-overflow-toggle aria-haspopup="true" aria-expanded="false" aria-label="Opciones de ${esc(dedName)}">${DOTS_ICON_SVG}</button>
                        <div class="overflow-menu-popover" role="menu">
                          <button type="button" class="overflow-menu-item" data-ded-edit="${idx}" role="menuitem">${PENCIL_ICON_SVG}<span>Editar</span></button>
                          <div class="overflow-menu-divider" role="separator"></div>
                          <button type="button" class="overflow-menu-item is-danger" data-ded-del="${idx}" role="menuitem">${TRASH_ICON_SVG}<span>Eliminar</span></button>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
                }).join('')}
                <button class="btn btn-tonal btn-block" id="btn-add-deduction" type="button">
                  <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                  Añadir deducción
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- PARTNER SALARIES SECTION (FLAT COLLAPSIBLE) -->
        <div class="card flat-section allow-popover-overflow">
          <div class="card-header collapsible ${uiPrefs.partnersExpanded ? 'open' : ''}" id="toggle-partners">
            <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
              <div class="card-header-title">Nóminas adicionales</div>
              <span class="subtle-meta-text tabular">${m.partnerBreakdown.length}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <span class="header-inline-total tabular" id="partner-header-badge">${formatEuro(m.sueldoNovia)}</span>
              <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
                <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
              </svg>
            </div>
          </div>
          <div class="accordion-body ${uiPrefs.partnersExpanded ? '' : 'is-collapsed'}" id="partners-collapse">
            <div class="accordion-inner">
              <div class="card-body" id="partners-body">
                ${m.partnerBreakdown.length === 0 ? `
                   <div class="empty-box empty-state-box salary-partners-empty">
                     <div class="empty-state-illust" aria-hidden="true">${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('nominas') : ''}</div>
                     <strong>Sin nóminas adicionales</strong>
                     <span>Puedes sumar otra nómina del hogar para ver el total conjunto.</span>
                   </div>
                 ` : m.partnerBreakdown.map((item, idx) => {
                  const pName = (item.name || '').trim() || 'Nómina adicional';
                  return `
                  <div class="item-row">
                    <div class="item-row-info">
                      <div class="item-row-name">${esc(pName)}</div>
                    </div>
                    <div class="item-row-right">
                      <span class="item-row-amount emerald tabular">+ ${formatEuro(item.amount)}</span>
                      <div class="overflow-menu-wrap">
                        <button type="button" class="overflow-menu-btn" data-overflow-toggle aria-haspopup="true" aria-expanded="false" aria-label="Opciones de ${esc(pName)}">${DOTS_ICON_SVG}</button>
                        <div class="overflow-menu-popover" role="menu">
                          <button type="button" class="overflow-menu-item" data-partner-edit="${idx}" role="menuitem">${PENCIL_ICON_SVG}<span>Editar</span></button>
                          <div class="overflow-menu-divider" role="separator"></div>
                          <button type="button" class="overflow-menu-item is-danger" data-partner-del="${idx}" role="menuitem">${TRASH_ICON_SVG}<span>Eliminar</span></button>
                        </div>
                      </div>
                    </div>
                  </div>
                `;
                }).join('')}
                <button class="btn btn-tonal btn-block" id="btn-add-partner" type="button">
                  <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                  Añadir nómina adicional
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>


      <!-- PRIMARY SUMMARY LEDGER CARD -->
      <div class="sticky-col" id="salary-ledger-host">
        ${buildLedgerHtml(m)}
      </div>
    </div>
  `;

  if (window.__monthSlideDirection) { animateMonthChange(container, window.__monthSlideDirection); window.__monthSlideDirection = 0; }
  bindSalaryEvents();
}

function buildLedgerHtml(m) {
  const grossLabel = m.earningsBreakdown.length === 0 ? 'Total Bruto (sin devengos)' : (m.earningsBreakdown.length === 1 ? 'Total Bruto (1 devengo)' : `Total Bruto (${m.earningsBreakdown.length} devengos)`);
  const irpfDed = m.deductionBreakdown.find(d => d.item.type === 'percentage' && d.item.name.toLowerCase().includes('irpf'));
  const discountsLabel = irpfDed
    ? `Total Descuentos (IRPF ${formatPercent(irpfDed.item.value)}%)`
    : m.deductionBreakdown.length === 0 ? 'Total Descuentos (sin deducciones)'
    : m.deductionBreakdown.length === 1 ? 'Total Descuentos (1 concepto)'
    : `Total Descuentos (${m.deductionBreakdown.length} conceptos)`;

  const partnerSubtitle = m.partnerBreakdown.length === 0
    ? 'Tu sueldo neto mensual'
    : m.partnerBreakdown.length === 1
      ? `Tu sueldo neto + ${m.partnerBreakdown[0].name.trim() || 'Nómina adicional'}`
      : `Tu sueldo neto + ${m.partnerBreakdown.length} nóminas adicionales`;

  return `
    <div class="ledger-card primary-surface mobile-collapsible ${isMobileLedgerOpen('salary') ? 'is-open' : ''}">
      ${renderMobileLedgerToggle('salary', 'Resumen', '', 'Ver desglose')}
      <div class="ledger-collapsible-body">
        <div class="ledger-header">
          <div class="ledger-title">Resumen</div>
          <div style="display:flex;align-items:center;gap:6px">
            <button class="btn-ledger-outline" id="btn-copy-summary" type="button">
              <svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
              Copiar
            </button>
            <div class="overflow-menu-wrap">
              <button class="overflow-menu-btn on-dark" type="button" data-overflow-toggle aria-expanded="false" aria-label="Más opciones" title="Más opciones">${DOTS_ICON_SVG}</button>
              <div class="overflow-menu-popover">
                <button class="overflow-menu-item" id="btn-download-salary-summary" type="button">
                  <svg class="ico" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                  Descargar resumen
                </button>
              </div>
            </div>
          </div>
        </div>
        <div class="ledger-divider"></div>
        <div class="ledger-line">
          <span class="ledger-line-label">${esc(grossLabel)}</span>
          <span class="ledger-line-val tabular" style="color:var(--secondary-vibrant)">${formatEuro(m.totalBruto)}</span>
        </div>
        <div class="ledger-line">
          <span class="ledger-line-label">${esc(discountsLabel)}</span>
          <span class="ledger-line-val tabular" style="color:var(--rose-vibrant)">− ${formatEuro(m.totalDescuentos)}</span>
        </div>
        ${m.partnerBreakdown.map(p => `
          <div class="ledger-line">
            <span class="ledger-line-label">(+) ${esc((p.name || '').trim() || 'Nómina adicional')}</span>
            <span class="ledger-line-val tabular" style="color:var(--secondary-vibrant)">+ ${formatEuro(p.amount)}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function refreshSalaryLiveTotals() {
  const m = computeSalaryMetrics(getEditingSalaryState());
  const eb = document.getElementById('earn-header-badge');
  const ef = document.getElementById('earn-total-footer');
  const db = document.getElementById('ded-header-badge');
  const df = document.getElementById('ded-total-footer');
  const pb = document.getElementById('partner-header-badge');
  const lh = document.getElementById('salary-ledger-host');
  if (eb) eb.textContent = formatEuro(m.totalBruto);
  if (ef) ef.textContent = formatEuro(m.totalBruto);
  if (db) db.textContent = formatEuro(m.totalDescuentos);
  if (df) df.textContent = formatEuro(m.totalDescuentos);
  if (pb) pb.textContent = formatEuro(m.sueldoNovia);
  const netHighlight = document.getElementById('salary-net-highlight-amount');
  if (netHighlight) netHighlight.textContent = formatEuro(m.totalNetoConjunto);
  const netPrimary = document.getElementById('salary-net-primary-amount');
  if (netPrimary) netPrimary.textContent = formatEuro(m.tuNeto);
  const netAnnual = document.getElementById('salary-net-annual-estimate');
  if (netAnnual) netAnnual.textContent = `Neto anual estimado${m.partnerBreakdown.length > 0 ? ' (total)' : ''} · ${formatEuro(round2(m.totalNetoConjunto * 12))} (proyección × 12)`;
  if (lh) {
    lh.innerHTML = buildLedgerHtml(m);
    bindCopySummaryBtn();
  }
  renderSummaryStrip();
}

function getDefaultPeriodLabel() {
  const d = new Date();
  const m = MONTH_SUGGESTIONS[d.getMonth()] || 'Mes';
  return `${m} ${d.getFullYear()}`;
}

function slugifyFilename(str) {
  return String(str || 'resumen')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'resumen';
}

function buildSalarySummaryText(m, periodLabel, notes) {
  const lines = [];
  lines.push(m.partnerBreakdown.length > 0 ? 'RESUMEN DE NÓMINA Y TOTAL CONJUNTO' : 'RESUMEN DE NÓMINA');
  if (periodLabel) lines.push(`Periodo / Parte: ${periodLabel}`);
  lines.push(`Fecha de cierre: ${new Date().toLocaleDateString('es-ES')}`);
  lines.push('------------------------------');
  lines.push('DEVENGOS (INGRESOS BRUTOS)');
  if (m.baremoGeneral > 0) {
    lines.push(`Baremo general: ${formatBaremo(m.baremoGeneral)}`);
  }
  if (m.earningsBreakdown.length === 0) {
    lines.push('• Sin devengos');
  } else {
    m.earningsBreakdown.forEach(({ item, subtotal, subBreakdown, meta }) => {
      const n = (item.name || '').trim() || 'Devengo';
      if (subBreakdown && subBreakdown.length > 0) {
        const parentTag = item.baremoMode && item.baremoMode !== 'none' ? ` (${meta})` : '';
        lines.push(`• ${n}${parentTag}: ${formatEuro(subtotal)}`);
        subBreakdown.forEach(({ sub, subtotal: subAmt, meta: subMeta }) => {
          const sn = (sub.name || '').trim() || 'Ítem';
          const hasNote = sub.calcMode !== 'fixed' || (sub.baremoMode && sub.baremoMode !== 'none');
          lines.push(`   - ${sn}${hasNote ? ` (${subMeta})` : ''}: ${formatEuro(subAmt)}`);
        });
      } else {
        const plainFixed = item.type === 'fixed' && (!item.calcMode || item.calcMode === 'fixed') && (!item.baremoMode || item.baremoMode === 'none');
        lines.push(plainFixed ? `• ${n}: ${formatEuro(subtotal)}` : `• ${n} (${meta}): ${formatEuro(subtotal)}`);
      }
    });
  }
  lines.push(`TOTAL BRUTO: ${formatEuro(m.totalBruto)}`);
  lines.push('------------------------------');
  lines.push('DEDUCCIONES');
  if (m.deductionBreakdown.length === 0) {
    lines.push('• Sin deducciones');
  } else {
    m.deductionBreakdown.forEach(({ item, amount }) => {
      const n = (item.name || '').trim() || 'Deducción';
      const suf = item.type === 'percentage' ? `${formatPercent(item.value)}%` : 'Cuota fija';
      lines.push(`• ${n} (${suf}): -${formatEuro(amount)}`);
    });
  }
  lines.push(`TOTAL DESCUENTOS: -${formatEuro(m.totalDescuentos)}`);
  lines.push('------------------------------');
  lines.push(`TU SUELDO NETO: ${formatEuro(m.tuNeto)}`);
  if (m.partnerBreakdown.length > 0) {
    lines.push('------------------------------');
    m.partnerBreakdown.forEach(p => {
      lines.push(`(+) ${(p.name || '').trim() || 'Nómina adicional'}: ${formatEuro(p.amount)}`);
    });
    lines.push(`TOTAL NETO CONJUNTO: ${formatEuro(m.totalNetoConjunto)}`);
  }
  if (notes) {
    lines.push('------------------------------');
    lines.push(`Notas: ${notes}`);
  }
  return lines.join('\n');
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function downloadSalarySummaryTxt(m, periodLabel, notes) {
  const text = buildSalarySummaryText(m, periodLabel, notes);
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `resumen_sueldo_${slugifyFilename(periodLabel)}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Resumen descargado en formato TXT');
}

function downloadSalarySummaryPng(m, periodLabel, notes) {
  const scale = 2;
  const width = 760;
  const padX = 40;
  const innerW = width - padX * 2;
  const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  const earnRows = m.earningsBreakdown.length
    ? [
        ...(m.baremoGeneral > 0 ? [{ label: `Baremo general (referencia)`, val: formatBaremo(m.baremoGeneral) }] : []),
        ...m.earningsBreakdown.flatMap(({ item, subtotal, subBreakdown, meta }) => {
          const name = (item.name || '').trim() || 'Devengo';
          if (subBreakdown && subBreakdown.length > 0) {
            return [
              { label: item.baremoMode && item.baremoMode !== 'none' ? `${name} (${meta})` : name, val: formatEuro(subtotal) },
              ...subBreakdown.map(({ sub, subtotal: subAmt }) => ({
                label: `   · ${(sub.name || '').trim() || 'Ítem'}`,
                val: formatEuro(subAmt)
              }))
            ];
          }
          const plainFixed = item.type === 'fixed' && (!item.calcMode || item.calcMode === 'fixed') && (!item.baremoMode || item.baremoMode === 'none');
          return [{
            label: plainFixed ? name : `${name} (${meta})`,
            val: formatEuro(subtotal)
          }];
        })
      ]
    : [{ label: 'Sin devengos registrados', val: formatEuro(0) }];

  const dedRows = m.deductionBreakdown.length
    ? m.deductionBreakdown.map(({ item, amount }) => ({
        label: `${(item.name || '').trim() || 'Deducción'} (${item.type === 'percentage' ? formatPercent(item.value) + '%' : 'fija'})`,
        val: `− ${formatEuro(amount)}`
      }))
    : [{ label: 'Sin deducciones registradas', val: formatEuro(0) }];

  const partnerRows = m.partnerBreakdown.map(p => ({
    label: `(+) ${(p.name || '').trim() || 'Nómina adicional'}`,
    val: `+ ${formatEuro(p.amount)}`
  }));

  const notesLines = [];
  if (notes) {
    const words = String(notes).split(/\s+/);
    let cur = '';
    words.forEach(w => {
      const test = cur ? `${cur} ${w}` : w;
      if (test.length > 74) {
        if (cur) notesLines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    });
    if (cur) notesLines.push(cur);
  }

  const headerH = 128;
  const rowH = 30;
  const earnBlockH = 36 + earnRows.length * rowH + 40;
  const dedBlockH = 36 + dedRows.length * rowH + 40;
  const partnerBlockH = partnerRows.length ? (30 + partnerRows.length * rowH + 14) : 0;
  const heroH = 104;
  const notesH = notesLines.length ? (28 + notesLines.length * 22 + 12) : 0;
  const footerH = 44;
  const height = headerH + earnBlockH + 22 + dedBlockH + partnerBlockH + 24 + heroH + notesH + footerH;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  const pal = PALETTES[customization.palette] || PALETTES.INDIGO_EMERALD;
  const primary = parseHexColor(customization.customButtonColorHex) || pal.light.primary;
  const secondary = pal.light.secondary;

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  // Top accent bar
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, primary);
  grad.addColorStop(1, secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, 8);

  // Header
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 12px ${fontFamily}`;
  ctx.fillText('FINANZAS PERSONALES · RESUMEN DE LIQUIDACIÓN', padX, 42);

  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 30px ${fontFamily}`;
  ctx.fillText((periodLabel || getDefaultPeriodLabel()).slice(0, 34), padX, 80);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 13px ${fontFamily}`;
  ctx.fillText(`Guardado el ${new Date().toLocaleDateString('es-ES')}`, padX, 104);

  // Divider
  let y = headerH;
  const drawDivider = yy => {
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, yy);
    ctx.lineTo(width - padX, yy);
    ctx.stroke();
  };

  const fitLabel = (txt, maxPx) => {
    let s = String(txt || '');
    while (s.length > 3 && ctx.measureText(s).width > maxPx) {
      s = s.slice(0, -2) + '…';
    }
    return s;
  };

  const drawSection = (title, rows, totalLabel, totalVal, totalColor) => {
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 12px ${fontFamily}`;
    ctx.fillText(title, padX, y + 16);
    y += 32;
    rows.forEach(r => {
      ctx.font = `500 15px ${fontFamily}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'left';
      ctx.fillText(fitLabel(r.label, innerW - 150), padX, y + 16);
      ctx.font = `600 15px ${fontFamily}`;
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'right';
      ctx.fillText(r.val, width - padX, y + 16);
      ctx.textAlign = 'left';
      y += rowH;
    });
    y += 6;
    drawDivider(y);
    ctx.font = `700 15px ${fontFamily}`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(totalLabel, padX, y + 25);
    ctx.font = `800 17px ${fontFamily}`;
    ctx.fillStyle = totalColor;
    ctx.textAlign = 'right';
    ctx.fillText(totalVal, width - padX, y + 25);
    ctx.textAlign = 'left';
    y += 38;
  };

  drawDivider(y - 8);
  drawSection('DEVENGOS (INGRESOS BRUTOS)', earnRows, 'Total Bruto', formatEuro(m.totalBruto), '#34d399');
  y += 18;
  drawSection('DEDUCCIONES', dedRows, 'Total Descuentos', `− ${formatEuro(m.totalDescuentos)}`, '#fb7185');

  if (partnerRows.length) {
    y += 12;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 12px ${fontFamily}`;
    ctx.fillText('NÓMINAS ADICIONALES', padX, y + 14);
    y += 28;
    partnerRows.forEach(r => {
      ctx.font = `500 15px ${fontFamily}`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(fitLabel(r.label, innerW - 150), padX, y + 16);
      ctx.font = `600 15px ${fontFamily}`;
      ctx.fillStyle = '#c084fc';
      ctx.textAlign = 'right';
      ctx.fillText(r.val, width - padX, y + 16);
      ctx.textAlign = 'left';
      y += rowH;
    });
  }

  // Hero net box
  y += 20;
  drawRoundedRectPath(ctx, padX, y, innerW, heroH, 16);
  ctx.fillStyle = 'rgba(5, 150, 105, 0.22)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const hasPartners = m.partnerBreakdown.length > 0;
  ctx.fillStyle = '#a7f3d0';
  ctx.font = `700 12px ${fontFamily}`;
  ctx.fillText(hasPartners ? 'TOTAL NETO CONJUNTO' : 'TU SUELDO NETO MENSUAL', padX + 24, y + 36);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `500 13px ${fontFamily}`;
  ctx.fillText(hasPartners ? `Tu neto: ${formatEuro(m.tuNeto)} + ${m.partnerBreakdown.length} adicional(es)` : 'Importe neto tras deducciones', padX + 24, y + 60);

  ctx.fillStyle = '#34d399';
  ctx.font = `800 34px ${fontFamily}`;
  ctx.textAlign = 'right';
  ctx.fillText(formatEuro(hasPartners ? m.totalNetoConjunto : m.tuNeto), width - padX - 24, y + 64);
  ctx.textAlign = 'left';
  y += heroH;

  if (notesLines.length) {
    y += 18;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 11px ${fontFamily}`;
    ctx.fillText('NOTAS', padX, y + 10);
    y += 22;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `400 13px ${fontFamily}`;
    notesLines.forEach(line => {
      ctx.fillText(line, padX, y + 10);
      y += 20;
    });
  }

  ctx.fillStyle = '#64748b';
  ctx.font = `500 11px ${fontFamily}`;
  ctx.fillText('Generado por Finanzas Personales', padX, height - 18);

  canvas.toBlob(blob => {
    if (!blob) {
      showToast('No se pudo generar la imagen PNG');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `resumen_sueldo_${slugifyFilename(periodLabel)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Resumen descargado como imagen PNG');
  }, 'image/png');
}

function printSalarySummaryPdf(m, periodLabel, notes) {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) {
    showToast('Permite las ventanas emergentes para imprimir o guardar como PDF');
    return;
  }
  const earnRowsHtml = m.earningsBreakdown.length
    ? (m.baremoGeneral > 0 ? `<tr><td style="color:#475569;font-size:12.5px">Baremo general</td><td class="num" style="color:#475569;font-size:12.5px">${esc(formatBaremo(m.baremoGeneral))}</td></tr>` : '') +
      m.earningsBreakdown.map(({ item, subtotal, subBreakdown, meta }) => {
        const name = (item.name || '').trim() || 'Devengo';
        if (subBreakdown && subBreakdown.length > 0) {
          const head = `<tr><td><strong>${esc(name)}</strong>${item.baremoMode && item.baremoMode !== 'none' ? ` <span style="color:#475569;font-size:12px">(${esc(meta)})</span>` : ''}</td><td class="num">${formatEuro(subtotal)}</td></tr>`;
          const subsHtml = subBreakdown.map(({ sub, subtotal: subAmt, meta: subMeta }) => {
            const sn = (sub.name || '').trim() || 'Ítem';
            const hasNote = sub.calcMode !== 'fixed' || (sub.baremoMode && sub.baremoMode !== 'none');
            const lbl = hasNote ? `${sn} (${subMeta})` : sn;
            return `<tr><td style="padding-left:18px;color:#475569;font-size:12.5px">· ${esc(lbl)}</td><td class="num" style="color:#475569;font-size:12.5px">${formatEuro(subAmt)}</td></tr>`;
          }).join('');
          return head + subsHtml;
        }
        const plainFixed = item.type === 'fixed' && (!item.calcMode || item.calcMode === 'fixed') && (!item.baremoMode || item.baremoMode === 'none');
        const label = plainFixed ? name : `${name} (${meta})`;
        return `<tr><td>${esc(label)}</td><td class="num">${formatEuro(subtotal)}</td></tr>`;
      }).join('')
    : `<tr><td>Sin devengos registrados</td><td class="num">${formatEuro(0)}</td></tr>`;

  const dedRowsHtml = m.deductionBreakdown.length
    ? m.deductionBreakdown.map(({ item, amount }) => {
        const label = `${(item.name || '').trim() || 'Deducción'} (${item.type === 'percentage' ? formatPercent(item.value) + '%' : 'Cuota fija'})`;
        return `<tr><td>${esc(label)}</td><td class="num red">− ${formatEuro(amount)}</td></tr>`;
      }).join('')
    : `<tr><td>Sin deducciones registradas</td><td class="num">${formatEuro(0)}</td></tr>`;

  const partnerHtml = m.partnerBreakdown.length ? `
    <h2>Nóminas adicionales</h2>
    <table>
      <tbody>
        ${m.partnerBreakdown.map(p => `<tr><td>(+) ${esc((p.name || '').trim() || 'Nómina adicional')}</td><td class="num violet">+ ${formatEuro(p.amount)}</td></tr>`).join('')}
      </tbody>
    </table>
  ` : '';

  const hasPartners = m.partnerBreakdown.length > 0;
  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Resumen de Sueldo - ${esc(periodLabel)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 32px; background: #fff; }
    .sheet { max-width: 680px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; padding: 28px; }
    .kicker { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; color: #64748b; text-transform: uppercase; }
    h1 { margin: 4px 0 6px; font-size: 26px; }
    .meta { font-size: 13px; color: #64748b; margin-bottom: 20px; }
    h2 { font-size: 12px; letter-spacing: 0.05em; text-transform: uppercase; color: #475569; margin: 20px 0 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    td { padding: 7px 0; border-bottom: 1px solid #f1f5f9; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
    tr.total td { border-top: 1px solid #cbd5e1; border-bottom: none; font-weight: 800; padding-top: 9px; }
    .green { color: #059669; }
    .red { color: #e11d48; }
    .violet { color: #7c3aed; }
    .hero { margin-top: 22px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 12px; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; }
    .hero-label { font-size: 12px; font-weight: 700; color: #065f46; text-transform: uppercase; }
    .hero-sub { font-size: 12px; color: #047857; margin-top: 2px; }
    .hero-val { font-size: 28px; font-weight: 800; color: #059669; font-variant-numeric: tabular-nums; }
    .notes { margin-top: 18px; padding: 12px 14px; background: #f8fafc; border-radius: 8px; font-size: 13px; color: #334155; }
    .foot { margin-top: 18px; font-size: 11px; color: #94a3b8; text-align: center; }
    @media print { body { padding: 0; } .sheet { border: none; padding: 12px; } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="kicker">Finanzas Personales · Resumen de Liquidación</div>
    <h1>${esc(periodLabel)}</h1>
    <div class="meta">Fecha de cierre: ${esc(new Date().toLocaleDateString('es-ES'))}</div>

    <h2>Devengos (Ingresos brutos)</h2>
    <table>
<tbody>
  ${earnRowsHtml}
  <tr class="total"><td>Total Bruto</td><td class="num green">${formatEuro(m.totalBruto)}</td></tr>
</tbody>
    </table>

    <h2>Deducciones</h2>
    <table>
<tbody>
  ${dedRowsHtml}
  <tr class="total"><td>Total Descuentos</td><td class="num red">− ${formatEuro(m.totalDescuentos)}</td></tr>
</tbody>
    </table>

    ${partnerHtml}

    <div class="hero">
<div>
  <div class="hero-label">${hasPartners ? 'Total neto conjunto' : 'Tu sueldo neto mensual'}</div>
  <div class="hero-sub">${hasPartners ? `Tu neto: ${formatEuro(m.tuNeto)} + ${m.partnerBreakdown.length} adicional(es)` : 'Importe neto tras deducciones'}</div>
</div>
<div class="hero-val">${formatEuro(hasPartners ? m.totalNetoConjunto : m.tuNeto)}</div>
    </div>

    ${notes ? `<div class="notes"><strong>Notas:</strong> ${esc(notes)}</div>` : ''}
    <div class="foot">Generado por Finanzas Personales</div>
  </div>
</body>
</html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  /* v263: sin script inline en la ventana de impresión (CSP); el
     onload se asigna desde la app. */
  win.onload = () => { setTimeout(() => { try { win.print(); } catch (_) {} }, 250); };
}

function openDownloadSalarySummaryModal() {
  const m = computeSalaryMetrics(financeState);
  const root = document.getElementById('modal-root');
  const defaultPeriod = getDefaultPeriodLabel();

  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card">
        <div class="modal-title">Descargar resumen del sueldo</div>
        <div style="font-size:0.82rem;color:var(--text-muted);line-height:1.4">
          Guarda una copia del parte actual (${formatEuro(m.tuNeto)} neto${m.partnerBreakdown.length ? ` · ${formatEuro(m.totalNetoConjunto)} conjunto` : ''}) antes de editar el siguiente. Tus datos actuales no se modificarán.
        </div>
        <div class="field-group">
          <label class="field-label" for="m-sum-period">Nombre del parte / periodo</label>
          <input class="input" id="m-sum-period" type="text" maxlength="60" value="${esc(defaultPeriod)}" placeholder="Ej. Diciembre 2026" />
        </div>
        <div class="field-group">
          <label class="field-label" for="m-sum-notes">Notas (opcional)</label>
          <input class="input" id="m-sum-notes" type="text" maxlength="200" placeholder="Ej. Parte cerrado día 25" />
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
          <button class="btn btn-primary btn-block" id="m-dl-png" type="button">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z"/></svg>
            Descargar imagen (PNG)
          </button>
          <div class="btn-row">
            <button class="btn btn-tonal" id="m-dl-pdf" type="button">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z"/></svg>
              PDF / Imprimir
            </button>
            <button class="btn" id="m-dl-txt" type="button">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
              Texto (.txt)
            </button>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="m-cancel" type="button">Cerrar</button>
        </div>
      </div>
    </div>
  `;

  const readMeta = () => ({
    periodLabel: (document.getElementById('m-sum-period')?.value || '').trim() || defaultPeriod,
    notes: (document.getElementById('m-sum-notes')?.value || '').trim()
  });

  document.getElementById('m-cancel').onclick = closeModal;
  document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
  document.getElementById('m-dl-png').onclick = () => {
    const { periodLabel, notes } = readMeta();
    downloadSalarySummaryPng(m, periodLabel, notes);
    closeModal();
  };
  document.getElementById('m-dl-pdf').onclick = () => {
    const { periodLabel, notes } = readMeta();
    printSalarySummaryPdf(m, periodLabel, notes);
    closeModal();
  };
  document.getElementById('m-dl-txt').onclick = () => {
    const { periodLabel, notes } = readMeta();
    downloadSalarySummaryTxt(m, periodLabel, notes);
    closeModal();
  };
}

function bindCopySummaryBtn() {
  const dlBtn = document.getElementById('btn-download-salary-summary');
  if (dlBtn) {
    dlBtn.onclick = openDownloadSalarySummaryModal;
  }
  const copyBtn = document.getElementById('btn-copy-summary');
  if (!copyBtn) return;
  copyBtn.onclick = async () => {
    const m = computeSalaryMetrics(getEditingSalaryState());
    const text = buildSalarySummaryText(m, getDefaultPeriodLabel(), '');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Desglose copiado al portapapeles');
    } catch (_) {
      showToast('No se pudo acceder al portapapeles');
    }
  };
}

function bindSalaryEvents() {
  document.querySelectorAll('[data-sal-profile-switch]').forEach(btn => {
    btn.onclick = () => {
      const fromIndex = salaryProfiles.findIndex(p => p.id === activeSalaryProfileId);
      const toIndex = salaryProfiles.findIndex(p => p.id === btn.dataset.salProfileSwitch);
      if (switchSalaryProfile(btn.dataset.salProfileSwitch)) {
        window.__monthSlideDirection = toIndex < fromIndex ? -1 : 1;
        renderSalaryTab();
      }
    };
  });
  document.getElementById('btn-new-salary-profile')?.addEventListener('click', openNewSalaryProfileModal);
  document.getElementById('btn-rename-salary-profile')?.addEventListener('click', () => {
    openRenameSalaryProfileModal(getActiveSalaryProfile());
  });
  document.getElementById('btn-dup-salary-profile')?.addEventListener('click', () => {
    const cur = getActiveSalaryProfile();
    const created = createSalaryProfile({
      name: `${cur.name} (copia)`.slice(0, 48),
      copyFromCurrent: true,
      makePrimary: false
    });
    if (created) {
      renderSalaryTab();
      showToast(`Copia «${created.name}» creada como borrador`);
    }
  });
  document.getElementById('btn-promote-salary-profile')?.addEventListener('click', () => {
    const cur = getActiveSalaryProfile();
    if (!cur || cur.isPrimary) return;
    showConfirmDialog({
      title: '¿Usar como sueldo actual?',
      message: `«${cur.name}» pasará a alimentar Inicio y Presupuesto. Tu sueldo actual anterior seguirá guardado como borrador sin borrarse.`,
      confirmLabel: 'Usar como actual',
      onConfirm: () => {
        promoteSalaryProfileToPrimary(cur.id);
        renderSalaryTab();
        renderSummaryStrip();
      }
    });
  });
  document.getElementById('btn-del-salary-profile')?.addEventListener('click', () => {
    const cur = getActiveSalaryProfile();
    if (!cur || getSalaryProfilesList().length <= 1) return;
    showConfirmDialog({
      title: '¿Eliminar este sueldo?',
      message: `Se eliminará «${cur.name}». El resto de tus sueldos guardados permanecerá intacto.`,
      confirmLabel: 'Eliminar',
      isDestructive: true,
      onConfirm: () => {
        deleteSalaryProfile(cur.id);
        renderSalaryTab();
        renderSummaryStrip();
        showToast(`«${cur.name}» eliminado`);
      }
    });
  });

  const baremoGenInput = document.getElementById('baremo-general-input');
  if (baremoGenInput) {
    baremoGenInput.oninput = () => {
      const s = getEditingSalaryState();
      if (!isEditingDraftSalary()) beginTypingSnapshot(financeState);
      s.baremoGeneral = clamp(round4(parseNum(baremoGenInput.value)), 0, 1e6);
      syncEarningsNormalizedValues(s.earnings, s.baremoGeneral);
      saveEditingSalaryState(false, s);
      refreshEarningsDomRows();
    };
    baremoGenInput.onchange = () => {
      if (!isEditingDraftSalary()) commitPendingTypingSnapshot();
      saveEditingSalaryState(false, getEditingSalaryState());
    };
    baremoGenInput.onblur = () => {
      if (!isEditingDraftSalary()) commitPendingTypingSnapshot();
    };
  }

  const calSyncToggle = document.getElementById('btn-cal-sync-toggle');
  if (calSyncToggle) {
    calSyncToggle.onclick = () => {
      uiPrefs.calSyncExpanded = !uiPrefs.calSyncExpanded;
      saveUiPrefs();
      renderSalaryTab();
    };
  }
  const calSyncStart = document.getElementById('cal-sync-start');
  if (calSyncStart) {
    calSyncStart.onchange = () => {
      const profileId = getActiveSalaryProfile()?.id;
      const settings = { ...getSalaryCalendarSyncSettings() };
      settings.start = calSyncStart.value || '';
      saveSalaryCalendarSyncSettings(profileId, settings);
      refreshSalaryCalendarSyncPreview();
      if (settings.enabled) applyCalendarSyncToSalary({ silent: true, pushUndo: true, source: 'range', profileId, syncSettingsOverride: settings });
    };
  }
  const calSyncEnd = document.getElementById('cal-sync-end');
  if (calSyncEnd) {
    calSyncEnd.onchange = () => {
      const profileId = getActiveSalaryProfile()?.id;
      const settings = { ...getSalaryCalendarSyncSettings() };
      settings.end = calSyncEnd.value || '';
      saveSalaryCalendarSyncSettings(profileId, settings);
      refreshSalaryCalendarSyncPreview();
      if (settings.enabled) applyCalendarSyncToSalary({ silent: true, pushUndo: true, source: 'range', profileId, syncSettingsOverride: settings });
    };
  }
  document.querySelectorAll('[data-cal-sync-preset]').forEach(btn => {
    btn.onclick = () => {
      const profileId = getActiveSalaryProfile()?.id;
      const settings = { ...getSalaryCalendarSyncSettings() };
      const preset = btn.dataset.calSyncPreset;
      const now = new Date();
      if (preset === 'ALL') {
        settings.start = '';
        settings.end = '';
      } else if (preset === 'THIS_MONTH') {
        const bounds = getMonthPresetBounds(now.getFullYear(), now.getMonth());
        settings.start = bounds.start;
        settings.end = bounds.end;
      } else if (preset === 'PREV_MONTH') {
        const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const bounds = getMonthPresetBounds(prev.getFullYear(), prev.getMonth());
        settings.start = bounds.start;
        settings.end = bounds.end;
      }
      saveSalaryCalendarSyncSettings(profileId, settings);
      if (settings.enabled) applyCalendarSyncToSalary({ silent: true, pushUndo: true, source: 'preset', profileId, syncSettingsOverride: settings });
      renderSalaryTab();
    };
  });
  const calSyncAutoChk = document.getElementById('cal-sync-auto-chk');
  if (calSyncAutoChk) {
    calSyncAutoChk.onchange = () => {
      const profileId = getActiveSalaryProfile()?.id;
      const settings = { ...getSalaryCalendarSyncSettings() };
      settings.enabled = Boolean(calSyncAutoChk.checked);
      saveSalaryCalendarSyncSettings(profileId, settings);
      if (settings.enabled) {
        const res = applyCalendarSyncToSalary({ silent: true, pushUndo: true, source: 'toggle', profileId, syncSettingsOverride: settings });
        if (res.updatedNoct > 0 || res.updatedFest > 0) {
          showToast(`Sincronización automática activada · Noc.: ${res.nextNoct} d · Fest.: ${res.nextFest} d`);
        } else showToast('Sincronización automática activada');
      } else showToast('Sincronización automática desactivada');
      renderSalaryTab();
    };
  }
  const calSyncApplyBtn = document.getElementById('btn-cal-sync-apply');
  if (calSyncApplyBtn) {
    calSyncApplyBtn.onclick = () => {
      const profileId = getActiveSalaryProfile()?.id;
      const settings = { ...getSalaryCalendarSyncSettings() };
      applyCalendarSyncToSalary({ silent: false, pushUndo: true, source: 'manual', profileId, syncSettingsOverride: settings });
    };
  }

  document.getElementById('toggle-earnings').onclick = () => {
    uiPrefs.earningsExpanded = !uiPrefs.earningsExpanded;
    saveUiPrefs();
    document.getElementById('toggle-earnings')?.classList.toggle('open', uiPrefs.earningsExpanded);
    document.getElementById('earnings-collapse')?.classList.toggle('is-collapsed', !uiPrefs.earningsExpanded);
  };
  document.getElementById('toggle-deductions').onclick = () => {
    uiPrefs.deductionsExpanded = !uiPrefs.deductionsExpanded;
    saveUiPrefs();
    document.getElementById('toggle-deductions')?.classList.toggle('open', uiPrefs.deductionsExpanded);
    document.getElementById('deductions-collapse')?.classList.toggle('is-collapsed', !uiPrefs.deductionsExpanded);
  };
  document.getElementById('toggle-partners').onclick = () => {
    uiPrefs.partnersExpanded = !uiPrefs.partnersExpanded;
    saveUiPrefs();
    document.getElementById('toggle-partners')?.classList.toggle('open', uiPrefs.partnersExpanded);
    document.getElementById('partners-collapse')?.classList.toggle('is-collapsed', !uiPrefs.partnersExpanded);
  };

  document.querySelectorAll('[data-earn-toggle]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.earnToggle;
      if (!id) return;
      if (!uiPrefs.expandedEarningIds || typeof uiPrefs.expandedEarningIds !== 'object') uiPrefs.expandedEarningIds = {};
      const next = !uiPrefs.expandedEarningIds[id];
      uiPrefs.expandedEarningIds[id] = next;
      saveUiPrefs();
      const grp = btn.closest('.earn-row-group');
      if (grp) grp.classList.toggle('is-open', next);
      btn.setAttribute('aria-expanded', next ? 'true' : 'false');
    };
  });
  document.querySelectorAll('[data-earn-split]').forEach(btn => {
    btn.onclick = () => openEarningModal({ idx: Number(btn.dataset.earnSplit), startSplit: true });
  });
  document.querySelectorAll('[data-earn-sub-edit]').forEach(btn => {
    btn.onclick = () => openEarningModal({ idx: Number(btn.dataset.earnSubEdit), initialSubId: btn.dataset.earnSubId });
  });
  document.querySelectorAll('[data-earn-sub-add]').forEach(btn => {
    btn.onclick = () => openEarningModal({ idx: Number(btn.dataset.earnSubAdd), startSplit: true, addNewSub: true });
  });
  document.querySelectorAll('[data-earn-edit]').forEach(btn => {
    btn.onclick = e => { e.stopPropagation(); openEditEarningModal(Number(btn.dataset.earnEdit)); };
  });
  document.querySelectorAll('[data-earn-row-edit]').forEach(row => {
    const open = e => {
      if (e.target.closest('button, a, input, [data-overflow-toggle], .overflow-menu-wrap')) return;
      openEditEarningModal(Number(row.dataset.earnRowEdit));
    };
    row.addEventListener('click', open);
  });
  document.querySelectorAll('[data-earn-del]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.earnDel);
      const s = getEditingSalaryState();
      const itemName = s.earnings[idx]?.name || 'Devengo';
      showConfirmDialog({
        title: '¿Eliminar devengo?',
        message: `Se eliminará «${itemName}» de tus devengos.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
        confirmLabel: 'Eliminar',
        isDestructive: true,
        onConfirm: () => {
          if (!isEditingDraftSalary()) {
            commitPendingTypingSnapshot();
            pushUndoSnapshot(financeState);
          }
          s.earnings.splice(idx, 1);
          saveEditingSalaryState(false, s);
          renderSalaryTab();
          showToast(`Devengo "${itemName}" eliminado`);
        }
      });
    };
  });
  document.querySelectorAll('[data-ded-edit]').forEach(btn => {
    btn.onclick = () => openEditDeductionModal(Number(btn.dataset.dedEdit));
  });
  document.querySelectorAll('[data-ded-del]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.dedDel);
      const s = getEditingSalaryState();
      const itemName = s.deductions[idx]?.name || 'Deducción';
      showConfirmDialog({
        title: '¿Eliminar deducción?',
        message: `Se eliminará «${itemName}» de tus deducciones.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
        confirmLabel: 'Eliminar',
        isDestructive: true,
        onConfirm: () => {
          if (!isEditingDraftSalary()) {
            commitPendingTypingSnapshot();
            pushUndoSnapshot(financeState);
          }
          s.deductions.splice(idx, 1);
          saveEditingSalaryState(false, s);
          renderSalaryTab();
          showToast(`Deducción "${itemName}" eliminada`);
        }
      });
    };
  });
  document.querySelectorAll('[data-partner-edit]').forEach(btn => {
    btn.onclick = () => openEditPartnerModal(Number(btn.dataset.partnerEdit));
  });
  document.querySelectorAll('[data-partner-del]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.partnerDel);
      const s = getEditingSalaryState();
      const itemName = s.partnerSalaries[idx]?.name || 'Nómina adicional';
      showConfirmDialog({
        title: '¿Eliminar nómina adicional?',
        message: `Se eliminará «${itemName}» del cálculo conjunto.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
        confirmLabel: 'Eliminar',
        isDestructive: true,
        onConfirm: () => {
          if (!isEditingDraftSalary()) {
            commitPendingTypingSnapshot();
            pushUndoSnapshot(financeState);
          }
          s.partnerSalaries.splice(idx, 1);
          saveEditingSalaryState(false, s);
          renderSalaryTab();
          showToast(`Nómina "${itemName}" eliminada`);
        }
      });
    };
  });

  document.getElementById('btn-add-earning').onclick = openAddEarningModal;
  document.getElementById('btn-add-deduction').onclick = openAddDeductionModal;
  document.getElementById('btn-add-partner').onclick = openAddPartnerModal;
  bindCopySummaryBtn();
}

function openEarningModal({ idx = null, initialSubId = null, startSplit = false, addNewSub = false } = {}) {
  const editState = getEditingSalaryState();
  const isCreate = idx === null || idx < 0 || !editState.earnings[idx];
  if (isCreate && editState.earnings.length >= 30) {
    showToast('Máximo de 30 devengos alcanzado');
    return;
  }
  const curBaremoGen = clamp(round4(parseNum(editState.baremoGeneral ?? 0)), 0, 1e6);
  const draftEarnings = JSON.parse(JSON.stringify(editState.earnings || []));
  let workingIdx = idx;
  if (isCreate) {
    const fresh = {
      id: uid('earn'),
      name: '',
      type: 'fixed',
      amount: 0,
      quantity: 0,
      rate: 0,
      calcMode: 'fixed',
      refId: '',
      refOp: 'mul',
      refVal: 1,
      formula: '',
      baremo: 0,
      baremoMode: 'none',
      subItems: []
    };
    draftEarnings.push(fresh);
    workingIdx = draftEarnings.length - 1;
  }
  const draft = draftEarnings[workingIdx];
  if (!Array.isArray(draft.subItems)) draft.subItems = [];
  if (!VALID_EARN_BAREMO_MODES.includes(draft.baremoMode)) draft.baremoMode = 'none';
  draft.baremo = clamp(round4(parseNum(draft.baremo ?? 0)), 0, 1e6);

  let isSplit = draft.type !== 'quantity_rate' && (startSplit || addNewSub || draft.subItems.length > 0);
  if (!isSplit && draft.type === 'quantity_rate') {
    draft.calcMode = 'qty_rate';
  } else if (!VALID_EARN_CALC_MODES.includes(draft.calcMode)) {
    draft.calcMode = 'fixed';
  }

  let editingSubId = null;
  if (isSplit) {
    if (draft.subItems.length === 0) {
      const curVal = resolveEarningsCalculations(draftEarnings, curBaremoGen).results.get(draft.id)?.value || clamp(parseNum(draft.amount), 0, 1e6);
      if (curVal > 0.005) {
        const first = defaultEarningSubItem({ id: uid('esub'), name: 'Salario base', calcMode: 'fixed', amount: curVal });
        draft.subItems.push(first);
        if (addNewSub) {
          const second = defaultEarningSubItem({ id: uid('esub'), name: '', calcMode: 'fixed', amount: 0 });
          draft.subItems.push(second);
          editingSubId = second.id;
        } else {
          editingSubId = first.id;
        }
      } else {
        const first = defaultEarningSubItem({ id: uid('esub'), name: '', calcMode: 'fixed', amount: 0 });
        draft.subItems.push(first);
        editingSubId = first.id;
      }
    } else if (addNewSub && draft.subItems.length < 40) {
      const added = defaultEarningSubItem({ id: uid('esub'), name: '', calcMode: 'fixed', amount: 0 });
      draft.subItems.push(added);
      editingSubId = added.id;
    } else if (initialSubId && draft.subItems.some(s => s.id === initialSubId)) {
      editingSubId = initialSubId;
    } else {
      editingSubId = draft.subItems[0]?.id || null;
    }
  }

  const root = document.getElementById('modal-root');

  const getRefCandidates = (excludeId) => {
    const resolved = resolveEarningsCalculations(draftEarnings, curBaremoGen);
    const list = [];
    // 1. Baremo general + item baremos
    list.push({
      id: BAREMO_GENERAL_REF_ID,
      name: 'Baremo general',
      refToken: 'Baremo general',
      group: 'Baremo',
      value: curBaremoGen,
      isBaremo: true
    });
    // 2. Other sub-items inside the same devengo
    draft.subItems.forEach((s, sIdx) => {
      if (s.id === excludeId) return;
      const val = resolved.results.get(s.id)?.value ?? 0;
      const label = (s.name || '').trim() || `Ítem ${sIdx + 1}`;
      list.push({ id: s.id, name: label, group: 'En este devengo', value: val });
      if (s.baremoMode && s.baremoMode !== 'none') {
        list.push({
          id: `${s.id}${BAREMO_ITEM_REF_SUFFIX}`,
          name: `${label} · Baremo`,
          refToken: `${label} · Baremo`,
          group: 'Baremo',
          value: clamp(round4(parseNum(s.baremo ?? 0)), 0, 1e6),
          isBaremo: true
        });
      }
    });
    // 3. Other devengos and their sub-items
    draftEarnings.forEach((e, eIdx) => {
      if (e.id === draft.id || e.id === excludeId) return;
      const eName = (e.name || '').trim() || `Devengo ${eIdx + 1}`;
      const eVal = resolved.results.get(e.id)?.value ?? 0;
      list.push({ id: e.id, name: eName, group: 'Otros devengos', value: eVal });
      if (e.baremoMode && e.baremoMode !== 'none') {
        list.push({
          id: `${e.id}${BAREMO_ITEM_REF_SUFFIX}`,
          name: `${eName} · Baremo`,
          refToken: `${eName} · Baremo`,
          group: 'Baremo',
          value: clamp(round4(parseNum(e.baremo ?? 0)), 0, 1e6),
          isBaremo: true
        });
      }
      if (e.type !== 'quantity_rate' && Array.isArray(e.subItems)) {
        e.subItems.forEach(s => {
          if (s.id === excludeId) return;
          const sv = resolved.results.get(s.id)?.value ?? 0;
          const sn = (s.name || '').trim() || 'Ítem';
          list.push({ id: s.id, name: `${eName} · ${sn}`, refToken: sn, group: 'Otros devengos', value: sv });
          if (s.baremoMode && s.baremoMode !== 'none') {
            list.push({
              id: `${s.id}${BAREMO_ITEM_REF_SUFFIX}`,
              name: `${sn} · Baremo`,
              refToken: `${sn} · Baremo`,
              group: 'Baremo',
              value: clamp(round4(parseNum(s.baremo ?? 0)), 0, 1e6),
              isBaremo: true
            });
          }
        });
      }
    });
    return list;
  };

  const opMeta = {
    mul: { label: '×', field: 'Multiplicar por (número)', hint: 'Multiplica el ítem elegido por este número' },
    div: { label: '÷', field: 'Dividir entre (número)', hint: 'Divide el ítem elegido entre este número' },
    pct: { label: '%', field: 'Porcentaje (%)', hint: 'Calcula este % sobre el ítem elegido' },
    add: { label: '+', field: 'Sumar importe (€)', hint: 'Suma esta cantidad al ítem elegido' },
    sub: { label: '−', field: 'Restar importe (€)', hint: 'Resta esta cantidad al ítem elegido' }
  };

  const quickOpChips = {
    mul: [
      { label: '× 0,25', val: 0.25 },
      { label: '× 0,5', val: 0.5 },
      { label: '× 1,25', val: 1.25 },
      { label: '× 1,5', val: 1.5 },
      { label: '× 2', val: 2 }
    ],
    div: [
      { label: '÷ 2', val: 2 },
      { label: '÷ 12', val: 12 },
      { label: '÷ 14', val: 14 },
      { label: '÷ 30', val: 30 }
    ],
    pct: [
      { label: '5%', val: 5 },
      { label: '10%', val: 10 },
      { label: '15%', val: 15 },
      { label: '20%', val: 20 }
    ],
    add: [
      { label: '+ 50 €', val: 50 },
      { label: '+ 100 €', val: 100 },
      { label: '+ 150 €', val: 150 }
    ],
    sub: [
      { label: '− 50 €', val: 50 },
      { label: '− 100 €', val: 100 }
    ]
  };

  const renderBaremoEditorHtml = (target, scopeAttr, titleText = 'Baremo del ítem') => {
    const bMode = VALID_EARN_BAREMO_MODES.includes(target.baremoMode) ? target.baremoMode : 'none';
    return `
      <div class="earn-baremo-box">
        <div class="earn-baremo-head">
          <span class="field-label" style="font-size:0.71rem;margin:0">${esc(titleText)}</span>
          <div class="earn-baremo-seg">
            <button type="button" class="${bMode === 'none' ? 'active' : ''}" data-earn-baremo-mode-${scopeAttr}="none">No</button>
            <button type="button" class="${bMode === 'mul' ? 'active' : ''}" data-earn-baremo-mode-${scopeAttr}="mul" title="Multiplica el resultado de este ítem por su baremo">× Multiplica</button>
            <button type="button" class="${bMode === 'ref' ? 'active' : ''}" data-earn-baremo-mode-${scopeAttr}="ref" title="Guarda un baremo propio para usarlo en fórmulas con [Baremo]">En fórmula</button>
          </div>
        </div>
        ${bMode !== 'none' ? `
          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap">
            <input class="input tabular" type="number" step="any" min="0" max="1000000" value="${target.baremo ?? 0}" data-earn-in-${scopeAttr}="baremo" placeholder="Ej. 1,05" style="min-height:36px;flex:1 1 110px" />
            ${curBaremoGen > 0 ? `<button type="button" class="sim-bd-quick-chip" data-earn-use-gbar-${scopeAttr}="${curBaremoGen}">Usar general (${formatBaremo(curBaremoGen)})</button>` : ''}
          </div>
          <div style="font-size:0.68rem;color:var(--text-muted)">${bMode === 'mul' ? 'El importe calculado se multiplica por este baremo.' : 'Disponible en la Calculadora como [Baremo] y desde otros ítems.'}</div>
        ` : ''}
      </div>
    `;
  };

  const renderCalcEditorHtml = (target, targetId, scopeAttr) => {
    const mode = VALID_EARN_CALC_MODES.includes(target.calcMode) ? target.calcMode : 'fixed';
    const cands = getRefCandidates(targetId);
    if (mode === 'ref_op' && (!target.refId || !cands.some(c => c.id === target.refId)) && cands.length > 0) {
      target.refId = cands[0].id;
    }
    const resolved = resolveEarningsCalculations(draftEarnings, curBaremoGen);
    const res = resolved.results.get(targetId) || { ok: true, value: 0, error: '' };
    const curOp = VALID_EARN_REF_OPS.includes(target.refOp) ? target.refOp : 'mul';
    const curOpInfo = opMeta[curOp] || opMeta.mul;
    const chips = quickOpChips[curOp] || [];

    const sameCands = cands.filter(c => c.group === 'En este devengo');
    const otherCands = cands.filter(c => c.group === 'Otros devengos');
    const baremoCands = cands.filter(c => c.group === 'Baremo');
    const formulaRefChips = cands.filter(c => c.id !== BAREMO_GENERAL_REF_ID).slice(0, 7);
    const bMode = VALID_EARN_BAREMO_MODES.includes(target.baremoMode) ? target.baremoMode : 'none';
    const showPreview = mode !== 'fixed' || bMode === 'mul';

    return `
      <div class="earn-calc-tabs" role="tablist">
        <button type="button" class="${mode === 'fixed' ? 'active' : ''}" data-earn-mode-${scopeAttr}="fixed">Fijo (€)</button>
        <button type="button" class="${mode === 'qty_rate' ? 'active' : ''}" data-earn-mode-${scopeAttr}="qty_rate">Cant. × €</button>
        <button type="button" class="${mode === 'ref_op' ? 'active' : ''}" data-earn-mode-${scopeAttr}="ref_op">Otro ítem</button>
        <button type="button" class="${mode === 'formula' ? 'active' : ''}" data-earn-mode-${scopeAttr}="formula">Calculadora</button>
      </div>
      ${mode === 'fixed' ? `
        <div class="field-group" style="gap:0.2rem">
          <label class="field-label" style="font-size:0.71rem">Importe (€)</label>
          <input class="input tabular" type="number" step="0.01" min="0" value="${target.amount ?? 0}" data-earn-in-${scopeAttr}="amount" placeholder="0,00" />
        </div>
      ` : mode === 'qty_rate' ? `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.45rem">
          <div class="field-group" style="gap:0.2rem">
            <label class="field-label" style="font-size:0.71rem">Cantidad</label>
            <input class="input tabular" type="number" step="0.01" min="0" max="10000" value="${target.quantity ?? 0}" data-earn-in-${scopeAttr}="quantity" />
          </div>
          <div class="field-group" style="gap:0.2rem">
            <label class="field-label" style="font-size:0.71rem">Valor unitario (€)</label>
            <input class="input tabular" type="number" step="0.01" min="0" value="${target.rate ?? 0}" data-earn-in-${scopeAttr}="rate" />
          </div>
        </div>
      ` : mode === 'ref_op' ? `
        <div style="display:flex;flex-direction:column;gap:0.45rem">
          <div class="field-group" style="gap:0.2rem">
            <label class="field-label" style="font-size:0.71rem">Tomar valor de</label>
            <select class="input" data-earn-in-${scopeAttr}="refId" style="min-height:38px;padding:0.35rem 0.55rem;font-size:0.82rem">
              ${sameCands.length ? `<optgroup label="En este devengo">${sameCands.map(c => `<option value="${esc(c.id)}" ${target.refId === c.id ? 'selected' : ''}>${esc(c.name)} (${formatEuro(c.value)})</option>`).join('')}</optgroup>` : ''}
              ${otherCands.length ? `<optgroup label="Otros devengos">${otherCands.map(c => `<option value="${esc(c.id)}" ${target.refId === c.id ? 'selected' : ''}>${esc(c.name)} (${formatEuro(c.value)})</option>`).join('')}</optgroup>` : ''}
              ${baremoCands.length ? `<optgroup label="Baremo">${baremoCands.map(c => `<option value="${esc(c.id)}" ${target.refId === c.id ? 'selected' : ''}>${esc(c.name)} (${formatBaremo(c.value)})</option>`).join('')}</optgroup>` : ''}
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:0.45rem;align-items:end">
            <div class="field-group" style="gap:0.2rem">
              <label class="field-label" style="font-size:0.71rem">Operación</label>
              <div class="earn-op-seg">
                ${VALID_EARN_REF_OPS.map(op => `<button type="button" class="${curOp === op ? 'active' : ''}" data-earn-op-${scopeAttr}="${op}" title="${esc(opMeta[op].hint)}">${opMeta[op].label}</button>`).join('')}
              </div>
            </div>
            <div class="field-group" style="gap:0.2rem">
              <label class="field-label" style="font-size:0.71rem">${esc(curOpInfo.field)}</label>
              <input class="input tabular" type="number" step="0.01" value="${target.refVal ?? 0}" data-earn-in-${scopeAttr}="refVal" style="min-height:36px" />
            </div>
          </div>
          ${chips.length ? `
            <div class="sim-bd-quick-chips">
              ${chips.map(ch => `<button type="button" class="sim-bd-quick-chip" data-earn-qval-${scopeAttr}="${ch.val}">${ch.label}</button>`).join('')}
            </div>
          ` : ''}
        </div>
      ` : `
        <div style="display:flex;flex-direction:column;gap:0.42rem">
          <div class="field-group" style="gap:0.2rem">
            <label class="field-label" style="font-size:0.71rem">Fórmula o cálculo rápido</label>
            <input class="input" type="text" maxlength="200" value="${esc(target.formula || '')}" data-earn-in-${scopeAttr}="formula" placeholder="Ej: [Salario base] * [Baremo general]  o  1800 / 30 * 5" style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.81rem" />
          </div>
          <div class="earn-kbd-strip">
            ${['+', '−', '×', '÷', '(', ')', '%'].map(sym => `<button type="button" class="earn-kbd-btn" data-earn-sym-${scopeAttr}="${sym === '−' ? '-' : sym === '×' ? '*' : sym === '÷' ? '/' : sym}">${sym}</button>`).join('')}
            <button type="button" class="earn-kbd-btn" data-earn-sym-${scopeAttr}="CLEAR" style="color:var(--text-muted);font-size:0.7rem">Limpiar</button>
          </div>
          <div class="sim-bd-quick-chips">
            <span style="font-size:0.68rem;color:var(--text-muted);font-weight:700">Insertar:</span>
            <button type="button" class="earn-ref-chip" data-earn-reftok-${scopeAttr}="Baremo general">+ Baremo general (${formatBaremo(curBaremoGen)})</button>
            ${bMode !== 'none' ? `<button type="button" class="earn-ref-chip" data-earn-reftok-${scopeAttr}="Baremo">+ Baremo (${formatBaremo(target.baremo)})</button>` : ''}
            ${formulaRefChips.map(c => `<button type="button" class="earn-ref-chip" data-earn-reftok-${scopeAttr}="${esc(c.refToken || c.name)}">+ ${esc(c.refToken || c.name)}</button>`).join('')}
          </div>
        </div>
      `}
      ${renderBaremoEditorHtml(target, scopeAttr, 'Baremo del ítem')}
      ${showPreview ? `
        <div class="earn-calc-preview ${res.ok ? '' : 'is-error'}" data-earn-preview-box="${esc(targetId)}">
          <span data-earn-ed-msg="${esc(targetId)}">${esc(res.ok ? formatEarningCalcMeta(target, res, resolved.nodeById, curBaremoGen) : res.error)}</span>
          <span class="earn-calc-preview-val tabular" data-earn-ed-res="${esc(targetId)}">${formatEuro(res.value)}</span>
        </div>
      ` : ''}
    `;
  };

  const syncLiveCalculations = () => {
    // Ensure top-level type mirrors isSplit cleanly before resolving
    draft.type = 'fixed';
    const tempSubBackup = draft.subItems;
    if (!isSplit) {
      draft.subItems = [];
      if (draft.calcMode === 'qty_rate') draft.type = 'quantity_rate';
    }
    const resolved = resolveEarningsCalculations(draftEarnings, curBaremoGen);
    const total = resolved.results.get(draft.id)?.value ?? 0;
    const totalEl = root.querySelector('#earn-modal-total');
    if (totalEl) totalEl.textContent = formatEuro(total);

    if (isSplit) {
      draft.subItems.forEach(s => {
        const sRes = resolved.results.get(s.id) || { ok: true, value: 0, error: '' };
        const amtEl = root.querySelector(`[data-earn-sub-amt="${safeCssEscape(s.id)}"]`);
        if (amtEl) amtEl.textContent = formatEuro(sRes.value);
        const metaEl = root.querySelector(`[data-earn-sub-meta="${safeCssEscape(s.id)}"]`);
        if (metaEl) {
          metaEl.textContent = sRes.error || formatEarningCalcMeta(s, sRes, resolved.nodeById, curBaremoGen);
          metaEl.style.color = sRes.error ? 'var(--rose)' : '';
        }
        const nameEl = root.querySelector(`[data-earn-sub-name="${safeCssEscape(s.id)}"]`);
        if (nameEl) nameEl.textContent = (s.name || '').trim() || 'Ítem sin nombre';

        const prevBox = root.querySelector(`[data-earn-preview-box="${safeCssEscape(s.id)}"]`);
        if (prevBox) prevBox.classList.toggle('is-error', !sRes.ok);
        const edMsg = root.querySelector(`[data-earn-ed-msg="${safeCssEscape(s.id)}"]`);
        if (edMsg) edMsg.textContent = sRes.ok ? formatEarningCalcMeta(s, sRes, resolved.nodeById, curBaremoGen) : sRes.error;
        const edRes = root.querySelector(`[data-earn-ed-res="${safeCssEscape(s.id)}"]`);
        if (edRes) edRes.textContent = formatEuro(sRes.value);
      });
    } else {
      const dRes = resolved.results.get(draft.id) || { ok: true, value: 0, error: '' };
      const prevBox = root.querySelector(`[data-earn-preview-box="${safeCssEscape(draft.id)}"]`);
      if (prevBox) prevBox.classList.toggle('is-error', !dRes.ok);
      const edMsg = root.querySelector(`[data-earn-ed-msg="${safeCssEscape(draft.id)}"]`);
      if (edMsg) edMsg.textContent = dRes.ok ? formatEarningCalcMeta(draft, dRes, resolved.nodeById, curBaremoGen) : dRes.error;
      const edRes = root.querySelector(`[data-earn-ed-res="${safeCssEscape(draft.id)}"]`);
      if (edRes) edRes.textContent = formatEuro(dRes.value);
    }

    draft.type = 'fixed';
    draft.subItems = tempSubBackup;
  };

  const bindBaremoEvents = (target, scopeAttr) => {
    const cap = scopeAttr.charAt(0).toUpperCase() + scopeAttr.slice(1);
    root.querySelectorAll(`[data-earn-baremo-mode-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        const nextMode = btn.dataset[`earnBaremoMode${cap}`];
        if (!VALID_EARN_BAREMO_MODES.includes(nextMode)) return;
        target.baremoMode = nextMode;
        if (nextMode !== 'none' && (!target.baremo || target.baremo <= 0)) {
          target.baremo = curBaremoGen > 0 ? curBaremoGen : 1;
        }
        draw(nextMode !== 'none' ? `[data-earn-in-${scopeAttr}="baremo"]` : null);
      };
    });
    root.querySelectorAll(`[data-earn-use-gbar-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        const val = clamp(round4(parseNum(btn.dataset[`earnUseGbar${cap}`])), 0, 1e6);
        target.baremo = val;
        const inp = root.querySelector(`[data-earn-in-${scopeAttr}="baremo"]`);
        if (inp) inp.value = val;
        syncLiveCalculations();
      };
    });
    const bInp = root.querySelector(`[data-earn-in-${scopeAttr}="baremo"]`);
    if (bInp) {
      bInp.oninput = () => {
        target.baremo = clamp(round4(parseNum(bInp.value)), 0, 1e6);
        syncLiveCalculations();
      };
    }
  };

  const bindCalcWidgetEvents = (target, targetId, scopeAttr) => {
    const cap = scopeAttr.charAt(0).toUpperCase() + scopeAttr.slice(1);
    root.querySelectorAll(`[data-earn-mode-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        const nextMode = btn.dataset[`earnMode${cap}`];
        if (!VALID_EARN_CALC_MODES.includes(nextMode)) return;
        target.calcMode = nextMode;
        if (nextMode === 'ref_op' && !target.refVal) target.refVal = 1;
        draw(nextMode === 'ref_op' ? `[data-earn-in-${scopeAttr}="refVal"]` : `[data-earn-in-${scopeAttr}]`);
      };
    });
    root.querySelectorAll(`[data-earn-op-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        target.refOp = btn.dataset[`earnOp${cap}`] || 'mul';
        draw(`[data-earn-in-${scopeAttr}="refVal"]`);
      };
    });
    root.querySelectorAll(`[data-earn-qval-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        target.refVal = parseNum(btn.dataset[`earnQval${cap}`]);
        const inp = root.querySelector(`[data-earn-in-${scopeAttr}="refVal"]`);
        if (inp) inp.value = target.refVal;
        syncLiveCalculations();
      };
    });
    root.querySelectorAll(`[data-earn-sym-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        const sym = btn.dataset[`earnSym${cap}`];
        const inp = root.querySelector(`[data-earn-in-${scopeAttr}="formula"]`);
        if (!inp) return;
        if (sym === 'CLEAR') {
          target.formula = '';
          inp.value = '';
          inp.focus();
          syncLiveCalculations();
          return;
        }
        const insert = sym === '%' ? '%' : (sym === '(' || sym === ')') ? sym : ` ${sym} `;
        const start = Number.isInteger(inp.selectionStart) ? inp.selectionStart : inp.value.length;
        const end = Number.isInteger(inp.selectionEnd) ? inp.selectionEnd : inp.value.length;
        inp.value = inp.value.slice(0, start) + insert + inp.value.slice(end);
        target.formula = inp.value.slice(0, 200);
        inp.focus();
        const caret = start + insert.length;
        try { inp.setSelectionRange(caret, caret); } catch (_) {}
        syncLiveCalculations();
      };
    });
    root.querySelectorAll(`[data-earn-reftok-${scopeAttr}]`).forEach(btn => {
      btn.onclick = () => {
        const tok = `[${btn.dataset[`earnReftok${cap}`]}]`;
        const inp = root.querySelector(`[data-earn-in-${scopeAttr}="formula"]`);
        if (!inp) return;
        const start = Number.isInteger(inp.selectionStart) ? inp.selectionStart : inp.value.length;
        const end = Number.isInteger(inp.selectionEnd) ? inp.selectionEnd : inp.value.length;
        const needSpaceBefore = start > 0 && !/[\s(+\-*/]/.test(inp.value[start - 1]);
        const insert = (needSpaceBefore ? ' ' : '') + tok;
        inp.value = inp.value.slice(0, start) + insert + inp.value.slice(end);
        target.formula = inp.value.slice(0, 200);
        inp.focus();
        const caret = start + insert.length;
        try { inp.setSelectionRange(caret, caret); } catch (_) {}
        syncLiveCalculations();
      };
    });
    root.querySelectorAll(`[data-earn-in-${scopeAttr}]`).forEach(el => {
      const field = el.dataset[`earnIn${cap}`];
      if (field === 'baremo') return;
      const handler = () => {
        if (field === 'amount') target.amount = clamp(parseNum(el.value), 0, 1e6);
        else if (field === 'quantity') target.quantity = clamp(parseNum(el.value), 0, 10000);
        else if (field === 'rate') target.rate = clamp(parseNum(el.value), 0, 1e5);
        else if (field === 'refId') target.refId = String(el.value || '').slice(0, 80);
        else if (field === 'refVal') target.refVal = clamp(parseNum(el.value), -1e6, 1e6);
        else if (field === 'formula') target.formula = String(el.value || '').slice(0, 200);
        syncLiveCalculations();
      };
      el.oninput = handler;
      if (el.tagName === 'SELECT') el.onchange = handler;
    });
    bindBaremoEvents(target, scopeAttr);
  };

  const modeTagMeta = {
    fixed: { label: 'Fijo', cls: '' },
    qty_rate: { label: 'Cant.×€', cls: 'is-qty' },
    ref_op: { label: '×/÷/%', cls: 'is-calc' },
    formula: { label: 'f(x)', cls: 'is-calc' }
  };

  function draw(focusSelector = null) {
    const scrollEl = root.querySelector('.bcat-modal-scroll');
    const prevScroll = scrollEl ? scrollEl.scrollTop : 0;

    // Evaluate live total for current mode
    const tempBackup = draft.subItems;
    draft.type = 'fixed';
    if (!isSplit) {
      draft.subItems = [];
      if (draft.calcMode === 'qty_rate') draft.type = 'quantity_rate';
    }
    const resolved = resolveEarningsCalculations(draftEarnings, curBaremoGen);
    const totalVal = resolved.results.get(draft.id)?.value ?? 0;
    draft.type = 'fixed';
    draft.subItems = tempBackup;

    const quickPresets = ['Salario base', 'Complemento', 'Antigüedad', 'Pagas extra', 'Transporte', 'Plus convenio'];
    const showQuickPresets = isSplit && draft.subItems.length < 4;

    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card bcat-modal-card earn-editor-redesign" role="dialog" aria-modal="true">
          <div class="earn-editor-heading">
            <div class="modal-title">${isCreate ? 'Nuevo devengo' : 'Editar devengo'}</div>
            <input class="input earn-editor-name" id="m-earn-name" type="text" maxlength="60" value="${esc(draft.name || '')}" placeholder="Nombre del concepto" aria-label="Nombre del concepto" />
          </div>
          <div class="bcat-modal-scroll earn-editor-scroll">
            <div class="earn-editor-primary">
              ${!isSplit ? (draft.calcMode === 'fixed' ? `
                <label class="earn-editor-amount-label" for="m-earn-primary-amount">Importe</label>
                <div class="earn-editor-amount-wrap"><span>€</span><input id="m-earn-primary-amount" class="earn-editor-amount tabular" type="number" inputmode="decimal" step="0.01" min="0" value="${draft.amount ?? 0}" aria-label="Importe del devengo" /></div>
              ` : `<div class="earn-editor-live-total"><span>Importe calculado</span><strong class="tabular">${formatEuro(totalVal)}</strong></div>`) : `
                <div class="earn-editor-live-total"><span>Suma de ${draft.subItems.length} ${draft.subItems.length === 1 ? 'ítem' : 'ítems'}</span><strong class="tabular" id="earn-modal-total">${formatEuro(totalVal)}</strong></div>
              `}
            </div>
            <div class="earn-editor-calc-row" role="group" aria-label="Tipo de cálculo">
              ${[['fixed','Fijo (€)'],['qty_rate','Cant. × €'],['ref_op','Otro ítem'],['formula','Calculadora']].map(([mode,label])=>`<button type="button" class="${draft.calcMode === mode && !isSplit ? 'active' : ''}" data-earn-primary-mode="${mode}" ${isSplit ? 'disabled' : ''}>${label}</button>`).join('')}
            </div>
            ${isSplit ? `
              <section class="earn-editor-items" aria-label="Ítems del devengo">
                ${draft.subItems.map((sub,sIdx)=>{
                  const sRes=resolved.results.get(sub.id)||{ok:true,value:0,error:''};
                  return `<div class="earn-editor-item-row">
                    <input class="earn-editor-item-name" type="text" maxlength="60" value="${esc(sub.name||'')}" data-earn-subname="${esc(sub.id)}" data-earn-sub-name="${esc(sub.id)}" aria-label="Nombre del ítem" placeholder="Nombre del ítem" />
                    <button type="button" class="earn-editor-item-amount tabular" data-earn-inline-amount="${esc(sub.id)}" data-earn-sub-amt="${esc(sub.id)}" aria-label="Editar importe de ${esc(sub.name||'ítem')}">${formatEuro(sRes.value)}</button>
                    <button class="sim-item-del-btn" type="button" data-earn-sub-del="${sIdx}" title="Quitar ítem" aria-label="Quitar ítem">×</button>
                  </div>`;
                }).join('')}
              </section>
            ` : ''}
            <details class="earn-editor-advanced">
              <summary>Opciones avanzadas <span aria-hidden="true">⌄</span></summary>
              <div class="earn-editor-advanced-body">
                <div class="pill-row">
                  <button class="choice-pill ${!isSplit ? 'selected' : ''}" type="button" id="m-struct-single">Importe único / cálculo</button>
                  <button class="choice-pill ${isSplit ? 'selected' : ''}" type="button" id="m-struct-split">Dividir en ítems</button>
                </div>
                ${!isSplit ? `
                  <div class="earn-advanced-calc">
                    ${draft.calcMode === 'fixed' ? renderBaremoEditorHtml(draft,'parent','Baremo sobre el devengo') : renderCalcEditorHtml(draft,draft.id,'single')}
                  </div>
                ` : `
                  <div class="earn-advanced-calc">
                    ${renderBaremoEditorHtml(draft,'parent','Baremo sobre el devengo')}
                    ${draft.subItems.map(sub=>{
                      const sRes=resolved.results.get(sub.id)||{ok:true,value:0,error:''};
                      return `<div class="earn-editor-sub-advanced">
                        <strong>${esc((sub.name||'').trim()||'Ítem sin nombre')}</strong>
                        ${renderCalcEditorHtml(sub,sub.id,`sub_${sub.id}`)}
                      </div>`;
                    }).join('')}
                    <div class="earn-editor-add-actions">
                      <button class="btn btn-emerald-outline" type="button" id="m-earn-add-sub">＋ Añadir ítem</button>
                      <button class="btn btn-tonal" type="button" id="m-earn-add-calc">＋ Ítem calculado</button>
                    </div>
                    ${showQuickPresets ? `<div class="sim-bd-quick-chips"><span>Rápidos:</span>${quickPresets.filter(p=>!draft.subItems.some(x=>(x.name||'').trim().toLowerCase()===p.toLowerCase())).slice(0,4).map(p=>`<button type="button" class="sim-bd-quick-chip" data-earn-quickadd="${esc(p)}">+ ${esc(p)}</button>`).join('')}</div>` : ''}
                  </div>
                `}
              </div>
            </details>
          </div>
          <div class="modal-actions earn-editor-actions">
            ${isCreate ? '' : `<button class="btn btn-ghost earn-editor-delete" type="button" id="m-del">Eliminar</button>`}
            <div class="modal-actions-right">
              <button class="btn btn-ghost" type="button" id="m-cancel">Cancelar</button>
              <button class="btn btn-emerald" type="button" id="m-ok">${isCreate ? 'Añadir' : 'Guardar'}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const newScroll = root.querySelector('.bcat-modal-scroll');
    if (newScroll && prevScroll > 0) newScroll.scrollTop = prevScroll;

    const nameInput = document.getElementById('m-earn-name');
    if (nameInput) {
      nameInput.oninput = e => {
        draft.name = String(e.target.value || '').slice(0, 60);
      };
    }

    const primaryAmount = document.getElementById('m-earn-primary-amount');
    if (primaryAmount) {
      primaryAmount.oninput = e => {
        draft.amount = clamp(round2(parseNum(e.target.value)), 0, 1e6);
        syncLiveCalculations();
      };
    }
    root.querySelectorAll('[data-earn-primary-mode]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.earnPrimaryMode;
        if (!VALID_EARN_CALC_MODES.includes(mode) || isSplit) return;
        draft.calcMode = mode;
        if (mode === 'qty_rate') draft.type = 'quantity_rate';
        else draft.type = 'fixed';
        draw();
      };
    });

    document.getElementById('m-struct-single').onclick = () => {
      if (!isSplit) return;
      const sum = resolveEarningsCalculations(draftEarnings, curBaremoGen).results.get(draft.id)?.value ?? 0;
      if (draft.calcMode === 'fixed') draft.amount = round2(sum);
      isSplit = false;
      draw('#m-earn-name');
    };

    document.getElementById('m-struct-split').onclick = () => {
      if (isSplit) return;
      isSplit = true;
      if (draft.subItems.length === 0) {
        const curVal = resolveEarningsCalculations(draftEarnings, curBaremoGen).results.get(draft.id)?.value ?? clamp(parseNum(draft.amount), 0, 1e6);
        if (curVal > 0.005) {
          const first = defaultEarningSubItem({ id: uid('esub'), name: 'Salario base', calcMode: 'fixed', amount: curVal });
          draft.subItems.push(first);
          editingSubId = first.id;
        } else {
          const first = defaultEarningSubItem({ id: uid('esub'), name: '', calcMode: 'fixed', amount: 0 });
          draft.subItems.push(first);
          editingSubId = first.id;
        }
      } else if (!editingSubId || !draft.subItems.some(s => s.id === editingSubId)) {
        editingSubId = draft.subItems[0].id;
      }
      draw(editingSubId ? `[data-earn-subname="${editingSubId}"]` : null);
    };

    if (!isSplit) {
      bindCalcWidgetEvents(draft, draft.id, 'single');
    } else {
      bindBaremoEvents(draft, 'parent');
      root.querySelectorAll('[data-earn-sub-head]').forEach(head => {
        head.onclick = e => {
          if (e.target.closest('[data-earn-sub-del]')) return;
          const sId = head.dataset.earnSubHead;
          editingSubId = editingSubId === sId ? null : sId;
          draw(editingSubId ? `[data-earn-subname="${editingSubId}"]` : null);
        };
      });

      root.querySelectorAll('[data-earn-sub-del]').forEach(btn => {
        btn.onclick = e => {
          e.stopPropagation();
          const sIdx = Number(btn.dataset.earnSubDel);
          const removed = draft.subItems[sIdx];
          draft.subItems.splice(sIdx, 1);
          if (removed && editingSubId === removed.id) {
            editingSubId = draft.subItems[0]?.id || null;
          }
          if (draft.subItems.length === 0) {
            draft.amount = 0;
            isSplit = false;
          }
          draw();
        };
      });

      draft.subItems.forEach(activeSub => {
        const sNameInp = root.querySelector(`[data-earn-subname="${safeCssEscape(activeSub.id)}"]`);
        if (sNameInp) {
          let prevSubName = String(activeSub.name || '').trim();
          sNameInp.oninput = e => {
            const nextRaw = String(e.target.value || '').slice(0, 60);
            const nextTrim = nextRaw.trim();
            if (prevSubName && nextTrim && prevSubName.toLowerCase() !== nextTrim.toLowerCase()) {
              const escRe = prevSubName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const rx = new RegExp(`\\\\[${escRe}\\\\]`, 'gi');
              draft.subItems.forEach(sib => {
                if (sib.id !== activeSub.id && sib.calcMode === 'formula' && sib.formula) {
                  sib.formula = sib.formula.replace(rx, `[${nextTrim}]`).slice(0, 200);
                }
              });
            }
            activeSub.name = nextRaw;
            if (nextTrim) prevSubName = nextTrim;
            syncLiveCalculations();
          };
        }
        bindCalcWidgetEvents(activeSub, activeSub.id, `sub_${activeSub.id}`);
      });
      root.querySelectorAll('[data-earn-inline-amount]').forEach(btn => {
        btn.onclick = () => {
          const sub = draft.subItems.find(item => item.id === btn.dataset.earnInlineAmount);
          if (!sub) return;
          const input = document.createElement('input');
          input.type = 'number';
          input.inputMode = 'decimal';
          input.step = '0.01';
          input.min = '0';
          input.className = 'earn-editor-inline-amount tabular';
          input.value = String(sub.amount ?? 0);
          input.setAttribute('aria-label', `Importe de ${sub.name || 'ítem'}`);
          btn.replaceWith(input);
          input.focus();
          input.select();
          input.oninput = () => {
            sub.amount = clamp(round2(parseNum(input.value)), 0, 1e6);
            syncLiveCalculations();
          };
          input.onblur = () => draw();
          input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
        };
      });

      const addSubItem = (calcMode, presetName = '') => {
        if (draft.subItems.length >= 40) {
          showToast('Máximo de 40 ítems alcanzado');
          return;
        }
        const refCandidate = draft.subItems[0]?.id || draftEarnings.find(e => e.id !== draft.id)?.id || BAREMO_GENERAL_REF_ID;
        const nextSub = defaultEarningSubItem({
          id: uid('esub'),
          name: presetName,
          calcMode,
          amount: 0,
          refId: calcMode === 'ref_op' ? refCandidate : '',
          refOp: 'mul',
          refVal: calcMode === 'ref_op' ? 1 : 0
        });
        draft.subItems.push(nextSub);
        editingSubId = nextSub.id;
        draw(`[data-earn-subname="${nextSub.id}"]`);
      };

      const addSubBtn = document.getElementById('m-earn-add-sub');
      if (addSubBtn) addSubBtn.onclick = () => addSubItem('fixed', '');
      const addCalcBtn = document.getElementById('m-earn-add-calc');
      if (addCalcBtn) addCalcBtn.onclick = () => addSubItem('ref_op', '');
      root.querySelectorAll('[data-earn-quickadd]').forEach(btn => {
        btn.onclick = () => addSubItem('fixed', btn.dataset.earnQuickadd || '');
      });
    }

    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };

    const delBtn = document.getElementById('m-del');
    if (delBtn) {
      delBtn.onclick = () => {
        const s = getEditingSalaryState();
        const itemName = s.earnings[idx]?.name || 'Devengo';
        showConfirmDialog({
          title: '¿Eliminar devengo?',
          message: `Se eliminará «${itemName}» de tus devengos.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
          confirmLabel: 'Eliminar',
          isDestructive: true,
          onConfirm: () => {
            if (!isEditingDraftSalary()) {
              commitPendingTypingSnapshot();
              pushUndoSnapshot(financeState);
            }
            s.earnings.splice(idx, 1);
            saveEditingSalaryState(false, s);
            renderSalaryTab();
            showToast(`Devengo "${itemName}" eliminado`);
          }
        });
      };
    }

    document.getElementById('m-ok').onclick = () => {
      const s = getEditingSalaryState();
      const finalName = (String(draft.name || '')).trim().slice(0, 60) || 'Devengo';
      draft.name = finalName;
      draft.baremoMode = VALID_EARN_BAREMO_MODES.includes(draft.baremoMode) ? draft.baremoMode : 'none';
      draft.baremo = draft.baremoMode === 'none' ? 0 : clamp(round4(parseNum(draft.baremo ?? 0)), 0, 1e6);
      if (!isEditingDraftSalary()) {
        commitPendingTypingSnapshot();
        pushUndoSnapshot(financeState);
      }

      if (isSplit && draft.subItems.length > 0) {
        draft.type = 'fixed';
        draft.calcMode = 'fixed';
        draft.quantity = 0;
        draft.rate = 0;
        draft.refId = '';
        draft.formula = '';
        draft.subItems = draft.subItems.map((sItem, sIdx) => ({
          ...defaultEarningSubItem(sItem),
          name: (String(sItem.name || '')).trim().slice(0, 60) || `Ítem ${sIdx + 1}`
        }));
      } else {
        draft.subItems = [];
        if (draft.calcMode === 'qty_rate') {
          draft.type = 'quantity_rate';
          draft.amount = 0;
          draft.quantity = clamp(parseNum(draft.quantity), 0, 10000);
          draft.rate = clamp(parseNum(draft.rate), 0, 1e5);
        } else {
          draft.type = 'fixed';
          draft.quantity = 0;
          draft.rate = 0;
        }
      }

      if (isCreate) {
        s.earnings.push(draft);
      } else {
        s.earnings[idx] = draft;
      }
      syncEarningsNormalizedValues(s.earnings, s.baremoGeneral);
      uiPrefs.earningsExpanded = true;
      if (draft.subItems.length > 0) {
        if (!uiPrefs.expandedEarningIds || typeof uiPrefs.expandedEarningIds !== 'object') uiPrefs.expandedEarningIds = {};
        uiPrefs.expandedEarningIds[draft.id] = true;
      }
      saveUiPrefs();
      saveEditingSalaryState(false, s);
      closeModal();
      renderSalaryTab();
      showToast(isCreate ? `Devengo "${finalName}" añadido` : `Devengo "${finalName}" actualizado`);
    };

    if (focusSelector) {
      setTimeout(() => {
        const el = root.querySelector(focusSelector);
        if (el) {
          el.focus();
          if (typeof el.select === 'function' && el.type === 'text') el.select();
        }
      }, 25);
    }
  }

  draw(addNewSub || !isSplit ? (editingSubId ? `[data-earn-subname="${editingSubId}"]` : '#m-earn-name') : null);
}

function openEditEarningModal(idx) {
  // v179: solo-ver no abre el editor (salvo borrador propio).
  if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')
      && !(typeof isEditingDraftSalary === 'function' && isEditingDraftSalary())) {
    showToast('Solo ver: esta sección compartida no se puede editar con tu acceso.');
    return;
  }
  openEarningModal({ idx });
}

function openEditDeductionModal(idx) {
  if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')
      && !(typeof isEditingDraftSalary === 'function' && isEditingDraftSalary())) {
    showToast('Solo ver: esta sección compartida no se puede editar con tu acceso.');
    return;
  }
  const editState = getEditingSalaryState();
  const current = editState.deductions[idx];
  if (!current) return;
  let isPct = current.type !== 'fixed';
  let draftName = current.name || '';
  let draftVal = current.value ?? 0;
  const root = document.getElementById('modal-root');

  const syncDraftFromDom = () => {
    const n = document.getElementById('m-ded-name');
    if (n) draftName = n.value;
    const v = document.getElementById('m-ded-val');
    if (v) draftVal = v.value;
  };

  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true">
          <div class="modal-title">Editar deducción</div>
          <div class="field-group">
            <label class="field-label" for="m-ded-name">Nombre</label>
            <input class="input" id="m-ded-name" type="text" maxlength="60" value="${esc(draftName)}" placeholder="Ej. Seguro médico o MEI" />
          </div>
          <div class="pill-row">
            <button class="choice-pill ${isPct ? 'selected' : ''}" type="button" id="m-type-pct">Porcentaje (%)</button>
            <button class="choice-pill ${!isPct ? 'selected' : ''}" type="button" id="m-type-fix">Cuota fija (€)</button>
          </div>
          <div class="field-group">
            <label class="field-label" for="m-ded-val">${isPct ? 'Porcentaje (%)' : 'Importe (€)'}</label>
            <input class="input tabular" id="m-ded-val" type="number" step="0.01" min="0" max="${isPct ? 100 : 1000000}" value="${esc(draftVal)}" />
          </div>
          <div class="modal-actions split">
            <button class="btn btn-ghost" type="button" id="m-del" style="color:var(--rose)">Eliminar</button>
            <div class="modal-actions-right">
              <button class="btn btn-ghost" type="button" id="m-cancel">Cancelar</button>
              <button class="btn btn-primary" type="button" id="m-ok">Guardar</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('m-type-pct').onclick = () => { syncDraftFromDom(); isPct = true; draw(); };
    document.getElementById('m-type-fix').onclick = () => { syncDraftFromDom(); isPct = false; draw(); };
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
    document.getElementById('m-del').onclick = () => {
      const itemName = current.name || 'Deducción';
      showConfirmDialog({
        title: '¿Eliminar deducción?',
        message: `Se eliminará «${itemName}» de tus deducciones.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
        confirmLabel: 'Eliminar',
        onConfirm: () => {
          if (!isEditingDraftSalary()) {
            commitPendingTypingSnapshot();
            pushUndoSnapshot(financeState);
          }
          editState.deductions.splice(idx, 1);
          saveEditingSalaryState(false, editState);
          renderSalaryTab();
          showToast(`Deducción "${itemName}" eliminada`);
        }
      });
    };
    document.getElementById('m-ok').onclick = () => {
      syncDraftFromDom();
      const name = (String(draftName || '')).trim().slice(0, 60) || 'Deducción';
      const value = clamp(parseNum(draftVal), 0, isPct ? 100 : 1e6);
      if (!isEditingDraftSalary()) {
        commitPendingTypingSnapshot();
        pushUndoSnapshot(financeState);
      }
      editState.deductions[idx] = { ...current, name, type: isPct ? 'percentage' : 'fixed', value };
      saveEditingSalaryState(false, editState);
      closeModal();
      renderSalaryTab();
      showToast(`Deducción "${name}" actualizada`);
    };
  }
  draw();
  setTimeout(() => document.getElementById('m-ded-name')?.focus(), 40);
}

function openEditPartnerModal(idx) {
  const editState = getEditingSalaryState();
  const current = editState.partnerSalaries[idx];
  if (!current) return;
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-title">Editar nómina adicional</div>
        <div class="field-group">
          <label class="field-label" for="m-p-name">Nombre</label>
          <input class="input" id="m-p-name" type="text" maxlength="60" value="${esc(current.name || '')}" placeholder="Ej. Sueldo pareja" />
        </div>
        <div class="field-group">
          <label class="field-label" for="m-p-amt">Importe neto mensual (€)</label>
          <input class="input tabular" id="m-p-amt" type="number" step="0.01" min="0" value="${current.amount ?? 0}" />
        </div>
        <div class="modal-actions split">
          <button class="btn btn-ghost" type="button" id="m-del" style="color:var(--rose)">Eliminar</button>
          <div class="modal-actions-right">
            <button class="btn btn-ghost" type="button" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary" type="button" id="m-ok">Guardar</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.getElementById('m-cancel').onclick = closeModal;
  document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
  document.getElementById('m-del').onclick = () => {
    const itemName = current.name || 'Nómina adicional';
    showConfirmDialog({
      title: '¿Eliminar nómina adicional?',
      message: `Se eliminará «${itemName}» del cálculo conjunto.${isEditingDraftSalary() ? '' : ' Si te equivocas, podrás revertirlo con Deshacer.'}`,
      confirmLabel: 'Eliminar',
      onConfirm: () => {
        if (!isEditingDraftSalary()) {
          commitPendingTypingSnapshot();
          pushUndoSnapshot(financeState);
        }
        editState.partnerSalaries.splice(idx, 1);
        saveEditingSalaryState(false, editState);
        renderSalaryTab();
        showToast(`Nómina "${itemName}" eliminada`);
      }
    });
  };
  document.getElementById('m-ok').onclick = () => {
    const name = (document.getElementById('m-p-name').value || '').trim().slice(0, 60) || 'Nómina adicional';
    const amount = clamp(parseNum(document.getElementById('m-p-amt').value), 0, 1e6);
    if (!isEditingDraftSalary()) {
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
    }
    editState.partnerSalaries[idx] = { ...current, name, amount };
    saveEditingSalaryState(false, editState);
    closeModal();
    renderSalaryTab();
    showToast(`Nómina "${name}" actualizada`);
  };
  setTimeout(() => document.getElementById('m-p-name')?.focus(), 40);
}

function openAddEarningModal() {
  openEarningModal({ idx: null });
}

function openAddDeductionModal() {
  let isPct = true;
  const root = document.getElementById('modal-root');
  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card">
          <div class="modal-title">Nueva deducción</div>
          <div class="field-group">
            <label class="field-label">Nombre</label>
            <input class="input" id="m-ded-name" type="text" maxlength="60" placeholder="Ej. Seguro médico o MEI" />
          </div>
          <div class="pill-row">
            <button class="choice-pill ${isPct ? 'selected' : ''}" id="m-type-pct">Porcentaje (%)</button>
            <button class="choice-pill ${!isPct ? 'selected' : ''}" id="m-type-fix">Cuota fija (€)</button>
          </div>
          <div class="field-group">
            <label class="field-label">${isPct ? 'Porcentaje (%)' : 'Importe (€)'}</label>
            <input class="input tabular" id="m-ded-val" type="number" step="0.01" min="0" value="0" />
          </div>
          <div class="modal-actions">
            <button class="btn btn-ghost" id="m-cancel">Cancelar</button>
            <button class="btn btn-primary" id="m-ok">Añadir</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('m-type-pct').onclick = () => { isPct = true; draw(); };
    document.getElementById('m-type-fix').onclick = () => { isPct = false; draw(); };
    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
    document.getElementById('m-ok').onclick = () => {
      const s = getEditingSalaryState();
      if (s.deductions.length >= 30) { showToast('Máximo de 30 deducciones alcanzado'); return; }
      const name = (document.getElementById('m-ded-name').value || '').trim() || 'Deducción';
      const value = clamp(parseNum(document.getElementById('m-ded-val').value), 0, isPct ? 100 : 1e6);
      if (!isEditingDraftSalary()) {
        commitPendingTypingSnapshot();
        pushUndoSnapshot(financeState);
      }
      s.deductions.push({
        id: uid('ded'),
        name: name.slice(0, 60),
        type: isPct ? 'percentage' : 'fixed',
        value
      });
      uiPrefs.deductionsExpanded = true;
      saveUiPrefs();
      saveEditingSalaryState(false, s);
      closeModal();
      renderSalaryTab();
      showToast(`Deducción "${name}" añadida`);
    };
  }
  draw();
}

function openAddPartnerModal() {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="m-backdrop">
      <div class="modal-card">
        <div class="modal-title">Nueva nómina adicional</div>
        <div class="field-group">
          <label class="field-label">Nombre</label>
          <input class="input" id="m-p-name" type="text" maxlength="60" placeholder="Ej. Sueldo pareja" />
        </div>
        <div class="field-group">
          <label class="field-label">Importe neto mensual (€)</label>
          <input class="input tabular" id="m-p-amt" type="number" step="0.01" min="0" value="0" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="m-cancel">Cancelar</button>
          <button class="btn btn-primary" id="m-ok">Añadir</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('m-cancel').onclick = closeModal;
  document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
  document.getElementById('m-ok').onclick = () => {
    const s = getEditingSalaryState();
    if (s.partnerSalaries.length >= 20) { showToast('Máximo de 20 nóminas adicionales alcanzado'); return; }
    const name = (document.getElementById('m-p-name').value || '').trim() || 'Nómina adicional';
    const amount = clamp(parseNum(document.getElementById('m-p-amt').value), 0, 1e6);
    if (!isEditingDraftSalary()) {
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
    }
    s.partnerSalaries.push({ id: uid('partner'), name: name.slice(0, 60), amount });
    uiPrefs.partnersExpanded = true;
    saveUiPrefs();
    saveEditingSalaryState(false, s);
    closeModal();
    renderSalaryTab();
    showToast(`Nómina "${name}" añadida`);
  };
}

