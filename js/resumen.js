// =========================================================
// TAB 0: RESUMEN DEL MES (INICIO) & GRÁFICOS SVG
// =========================================================

const HOME_ICONS = {
  home: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9 20v-6h6v6"/></svg>',
  income: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20"/><path d="M17 6.5c0-1.93-2.24-3.5-5-3.5S7 4.57 7 6.5 9.24 10 12 10s5 1.57 5 3.5S14.76 17 12 17s-5-1.57-5-3.5"/></svg>',
  budget: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/></svg>',
  balance: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><path d="M16 14h2"/></svg>',
  savings: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/></svg>',
  due: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="M8 14h4"/></svg>',
  chevron: '<svg class="ico home-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'
};

let homeCountUpPlayed = false;
let homeLastUserScrollAt = 0;
['touchstart','touchmove','pointerdown','wheel','keydown'].forEach(ev => window.addEventListener(ev, () => { homeLastUserScrollAt = Date.now(); }, { passive: true }));
let homeEntrancePlayed = false;
let homeDonutClickHandler = null;

function animateHomeCountUp(container) {
  if (!container || homeCountUpPlayed) return;
  if (document.body.classList.contains('app-gated') || document.body.classList.contains('app-lock-active')) return;
  if (document.body.classList.contains('privacy-mode')) return;
  if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) {
    homeCountUpPlayed = true;
    return;
  }
  const nodes = Array.from(container.querySelectorAll('[data-countup]'));
  if (!nodes.length) return;
  const targets = nodes.map(el => ({
    el,
    value: Number(el.dataset.countup) || 0,
    signed: el.dataset.countupSigned === '1',
    finalText: el.textContent
  }));
  if (!targets.some(t => Math.abs(t.value) > 0.01)) {
    homeCountUpPlayed = true;
    return;
  }
  // Set the starting values before the next paint to avoid a final-value flash.
  targets.forEach(item => {
    item.el.textContent = item.signed ? formatSignedEuro(0) : formatEuro(0);
  });
  homeCountUpPlayed = true;
  const duration = 520;
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    targets.forEach(item => {
      if (t >= 1) {
        item.el.textContent = item.finalText;
      } else {
        const cur = round2(item.value * eased);
        item.el.textContent = item.signed ? formatSignedEuro(cur) : formatEuro(cur);
      }
    });
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function playHomeEntrance(container) {
  /* v249: Inicio aparece directo con sus valores finales: sin
     tarjetas escalonadas ni conteo desde cero al ingresar. */
  homeEntrancePlayed = true;
  homeCountUpPlayed = true;
}

window.addEventListener('app:unlock-start', () => {
  if (uiPrefs.activeTab === 'RESUMEN') playHomeEntrance(document.getElementById('tab-resumen'));
});

const HOME_CHART_SLICE_COLORS = [
  'var(--primary)',
  'var(--chart-c2)',
  'var(--chart-c3)',
  'var(--chart-c4)',
  'var(--chart-c5)',
  'var(--chart-c6)'
];

function computeNextMonthlyDueDate(payDayRaw, refDate = new Date()) {
  const safeDay = Math.round(clamp(Number(payDayRaw) || 1, 1, 28));
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  let candidate = new Date(today.getFullYear(), today.getMonth(), safeDay);
  if (candidate < today) {
    candidate = new Date(today.getFullYear(), today.getMonth() + 1, safeDay);
  }
  const diffDays = Math.round((candidate - today) / 86400000);
  const iso = `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`;
  return { date: candidate, iso, diffDays, payDay: safeDay };
}

function formatDueRelativeEs(diffDays) {
  if (diffDays <= 0) return 'Hoy';
  if (diffDays === 1) return 'Mañana';
  return `En ${diffDays} días`;
}

function renderHomeDueDaysPill(diffDays, isDue = false) {
  const days = Number(diffDays) || 0;
  const tone = days <= 1 ? 'urgent' : days <= 3 ? 'soon' : days <= 7 ? 'week' : 'later';
  const label = days <= 0 ? (isDue ? 'Vence hoy' : 'Hoy') : days === 1 ? (isDue ? 'Vence mañana' : 'Mañana') : (isDue ? `Vence en ${days} días` : `En ${days} días`);
  return `<span class="home-due-days-pill is-${tone}">${label}</span>`;
}

function findNextHomePayday() {
  const days = calendarState?.days && typeof calendarState.days === 'object' ? calendarState.days : {};
  const tags = Array.isArray(calendarState?.tags) ? calendarState.tags : [];
  const paydayIds = new Set(tags.filter(tag => typeof getCalendarSemanticType === 'function' && getCalendarSemanticType(tag) === 'type-payday').map(tag => tag.id));
  if (!paydayIds.size) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = formatIsoDateLocal(today.getFullYear(), today.getMonth(), today.getDate());
  const upcoming = Object.entries(days).filter(([iso, day]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(iso) && iso >= todayIso &&
    Array.isArray(day?.tagIds) && day.tagIds.some(id => paydayIds.has(id))
  ).sort((a, b) => a[0].localeCompare(b[0]));
  if (!upcoming.length) return null;
  const [iso] = upcoming[0];
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const diffDays = Math.round((date - today) / 86400000);
  return { iso, diffDays, dateLabel: date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) };
}

function collectUpcomingHomeItems(maxItems = 5) {
  const items = [];
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayIso = formatIsoDateLocal(today.getFullYear(), today.getMonth(), today.getDate());
  const limitDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
  const limitIso = formatIsoDateLocal(limitDate.getFullYear(), limitDate.getMonth(), limitDate.getDate());

  const safeDebts = Array.isArray(debts) ? debts : [];
  safeDebts.forEach(raw => {
    const d = normalizeDebt(raw);
    if (d.remainingAmount <= 0.005) return;
    if (d.subDebts && d.subDebts.length > 0) {
      d.subDebts.forEach(sub => {
        if (sub.remainingAmount <= 0.005 || sub.frequency !== 'monthly' || sub.reductionAmount <= 0) return;
        const due = computeNextMonthlyDueDate(sub.payDay, today);
        items.push({
          source: 'DEUDAS',
          title: `${d.name} · ${sub.name}`,
          subtitle: `Día ${due.payDay} · ${formatDueRelativeEs(due.diffDays)}`,
          amount: Math.min(sub.reductionAmount, sub.remainingAmount),
          diffDays: due.diffDays,
          iso: due.iso,
          isDebt: true
        });
      });
    } else if (d.frequency === 'monthly' && d.reductionAmount > 0) {
      const due = computeNextMonthlyDueDate(d.payDay, today);
      items.push({
        source: 'DEUDAS',
        title: d.name,
        subtitle: `Día ${due.payDay} · ${formatDueRelativeEs(due.diffDays)}`,
        amount: Math.min(d.reductionAmount, d.remainingAmount),
        diffDays: due.diffDays,
        iso: due.iso,
        isDebt: true
      });
    }
  });

  const calDays = calendarState && calendarState.days && typeof calendarState.days === 'object'
    ? calendarState.days
    : {};
  Object.entries(calDays).forEach(([iso, day]) => {
    if (!day || typeof day !== 'object') return;
    if (iso < todayIso || iso > limitIso) return;
    const note = String(day.note || '').trim();
    if (!note) return;
    const [y, m, dNum] = iso.split('-').map(Number);
    const dObj = new Date(y, m - 1, dNum);
    const diffDays = Math.round((dObj - today) / 86400000);
    items.push({
      source: 'CALENDARIO',
      title: note,
      subtitle: `${formatShortIsoSpanish(iso)} · ${formatDueRelativeEs(diffDays)}`,
      amount: null,
      diffDays,
      iso,
      isDebt: false
    });
  });

  items.sort((a, b) => (a.diffDays - b.diffDays) || a.title.localeCompare(b.title));
  const seenUpcoming = new Set();
  const dedupedItems = items.filter(item => {
    const key = [item.source, item.iso, String(item.title || '').trim().toLowerCase(), item.amount ?? ''].join('|');
    if (seenUpcoming.has(key)) return false;
    seenUpcoming.add(key);
    return true;
  });
  return dedupedItems.slice(0, maxItems);
}

function getBudgetFocusMonthIndex() {
  const len = Array.isArray(financeState?.months) ? financeState.months.length : 0;
  if (len === 0) return 0;
  const raw = Math.round(Number(uiPrefs?.budgetFocusMonthIdx) || 0);
  return Math.max(0, Math.min(len - 1, raw));
}

function getHomeBudgetProgressMonthLabel(profileName, fallbackMonthLabel) {
  // v295: el mes del presupuesto en foco manda; el sueldo asociado
  // solo nombra el mes cuando la etiqueta del mes no trae nombre.
  const focusMatch = String(fallbackMonthLabel || '').match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i);
  if (focusMatch) return focusMatch[1].charAt(0).toLocaleUpperCase('es-ES') + focusMatch[1].slice(1).toLocaleLowerCase('es-ES');
  const match = String(profileName || '').match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i);
  if (!match) {
    const currentMonth = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date());
    return currentMonth.charAt(0).toLocaleUpperCase('es-ES') + currentMonth.slice(1).toLocaleLowerCase('es-ES');
  }
  return match[1].charAt(0).toLocaleUpperCase('es-ES') + match[1].slice(1).toLocaleLowerCase('es-ES');
}

function computeHomeSummaryData() {
  const sm = computeSalaryMetrics(financeState);
  const associations = getBudgetMonthAssociations(financeState);
  const bm = computeMonthlyMetrics(financeState, associations.map(a => a.income));
  const focusIdx = getBudgetFocusMonthIndex();
  const focusAssociation = associations[focusIdx] || null;
  const months = Array.isArray(financeState?.months) ? financeState.months : [];
  const monthLabel = (months[focusIdx] || '').trim() || 'Mes actual';
  const budgetProgressMonthLabel = getHomeBudgetProgressMonthLabel(focusAssociation?.profileName, monthLabel);

  const netIncome = round2(focusAssociation?.income ?? sm.activeSyncedIncome ?? 0);
  const budgeted = round2(bm.monthTotals[focusIdx] ?? 0);
  const free = round2(netIncome - budgeted);
  const usedPct = netIncome > 0 ? round2((budgeted / netIncome) * 100) : 0;

  // Categories for donut chart
  const rawCats = Array.isArray(financeState?.categories) ? financeState.categories : [];
  const activeSlices = rawCats
    .map(c => ({
      name: String(c?.name || 'Categoría').trim() || 'Categoría',
      amount: round2(clamp(Number(c?.values?.[focusIdx] ?? 0), 0, 1e6))
    }))
    .filter(x => x.amount > 0.005)
    .sort((a, b) => b.amount - a.amount);

  let slices = [];
  if (activeSlices.length > 6) {
    const top = activeSlices.slice(0, 5);
    const restSum = round2(activeSlices.slice(5).reduce((s, x) => s + x.amount, 0));
    slices = [...top, { name: 'Otras', amount: restSum }];
  } else {
    slices = activeSlices;
  }
  const donutTotal = round2(slices.reduce((s, x) => s + x.amount, 0));
  slices = slices.map((s, idx) => ({
    ...s,
    pct: donutTotal > 0 ? round2((s.amount / donutTotal) * 100) : 0,
    color: HOME_CHART_SLICE_COLORS[idx % HOME_CHART_SLICE_COLORS.length]
  }));

  // Last 6 months bar chart window
  const endIdx = months.length > 0 ? Math.min(months.length - 1, Math.max(focusIdx, Math.min(5, months.length - 1))) : 0;
  const startIdx = Math.max(0, endIdx - 5);
  const barSeries = [];
  const barMonthNames = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  const barNow = new Date();
  let barYearOffset = 0;
  let barPrevMonthNum = -1;
  for (let i = startIdx; i <= endIdx && i < months.length; i++) {
    const labelRaw = String(months[i] || `M${i + 1}`).trim() || `M${i + 1}`;
    const shortLabel = labelRaw.length > 8 ? labelRaw.slice(0, 3) : labelRaw;
    const monthMatch = labelRaw.toLocaleLowerCase('es-ES').match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
    const monthNum = monthMatch ? barMonthNames.indexOf(monthMatch[1] === 'setiembre' ? 'septiembre' : monthMatch[1]) : -1;
    if (monthNum >= 0 && barPrevMonthNum >= 0 && monthNum < barPrevMonthNum) barYearOffset++;
    if (monthNum >= 0) barPrevMonthNum = monthNum;
    const yearMatch = labelRaw.match(/\b(20\d{2})\b/);
    const labelYear = yearMatch ? Number(yearMatch[1]) : barNow.getFullYear() + barYearOffset;
    const isProjection = monthNum >= 0
      && (labelYear > barNow.getFullYear()
        || (labelYear === barNow.getFullYear() && monthNum > barNow.getMonth()));
    barSeries.push({
      label: shortLabel,
      fullLabel: labelRaw,
      income: round2(associations[i]?.income ?? netIncome),
      budget: round2(bm.monthTotals[i] ?? 0),
      isFocus: i === focusIdx,
      isProjection
    });
  }

  // Savings overview + goal list
  const savingsOverview = computeSavingsOverview();
  const goals = (Array.isArray(savingsGoals) ? savingsGoals : [])
    .map(raw => {
      const g = normalizeSavingsGoal(raw);
      const st = computeSavingsGoalStats(g);
      return { goal: g, stats: st };
    });
  const nearestSavingsGoal = goals
    .filter(item => item.stats.hasTarget && !item.stats.isCompleted)
    .sort((a, b) => b.stats.pct - a.stats.pct || a.stats.remaining - b.stats.remaining)[0] || null;

  // Upcoming items (debts + calendar notes)
  const upcomingAll = collectUpcomingHomeItems(50);
  const upcoming = upcomingAll.slice(0, 5);
  let debtSummary = typeof computeAllDebtsSummary === 'function' ? computeAllDebtsSummary() : { totalRemaining: 0 };
  // v178: en «solo total» las listas vienen vacías a propósito; Inicio
  // muestra los totales del resumen, no 0.
  const hhLevels = (typeof getEffectiveShareLevels === 'function' && typeof isOwnDataView === 'function' && !isOwnDataView())
    ? getEffectiveShareLevels() : null;
  const hhSummary = (typeof householdSummary !== 'undefined' && householdSummary) ? householdSummary : null;
  let savingsCount = goals.length;
  let savingsOverviewOut = savingsOverview;
  let debtsSummaryOnly = false;
  let savingsSummaryOnly = false;
  // Lote C: «solo total» sin resumen publicado todavía = esperando,
  // no cero. Inicio lo dice en vez de mostrar 0 € engañoso.
  const debtsSummaryWaiting = Boolean(hhLevels && hhLevels.debts === 'summary'
    && !(hhSummary && hhSummary.debts));
  const savingsSummaryWaiting = Boolean(hhLevels && hhLevels.savings === 'summary'
    && !(hhSummary && hhSummary.savings));
  const payslipsSummaryWaiting = Boolean(hhLevels && hhLevels.payslips === 'summary'
    && !(hhSummary && hhSummary.payslips));
  if (hhLevels && hhSummary) {
    if (hhLevels.debts === 'summary' && hhSummary.debts) {
      debtsSummaryOnly = true;
      debtSummary = { activeCount: Number(hhSummary.debts.count) || 0,
        totalRemaining: Number(hhSummary.debts.totalRemaining) || 0,
        totalPaid: 0, totalOriginal: Number(hhSummary.debts.totalRemaining) || 0, globalPct: 0 };
    }
    if (hhLevels.savings === 'summary' && hhSummary.savings) {
      savingsSummaryOnly = true;
      savingsCount = Number(hhSummary.savings.count) || 0;
      savingsOverviewOut = { ...savingsOverview,
        totalSaved: Number(hhSummary.savings.totalSaved) || 0,
        withTargetSum: Number(hhSummary.savings.totalTarget) || 0,
        withTargetSaved: Number(hhSummary.savings.totalSaved) || 0 };
    }
  }
  const nextDebtInstallment = upcomingAll.find(item => item.isDebt) || null;
  const nextPayday = findNextHomePayday();
  const nextDebtDue = upcoming.find(item => item.isDebt) || null;
  const nextDueCountdown = nextDebtDue && (!nextPayday || nextDebtDue.diffDays <= nextPayday.diffDays)
    ? { diffDays: nextDebtDue.diffDays, title: nextDebtDue.title, kind: 'Deuda' }
    : (nextPayday ? { diffDays: nextPayday.diffDays, title: nextPayday.dateLabel, kind: 'Cobro' } : null);

  // Recorded net payslips only: no estimates and no changes to income totals.
  const recordedPayslips = (Array.isArray(payslips) ? payslips : []).filter(item => Number(item?.netSalary) > 0.005).slice()
    .sort((a,b)=>(Number(a.createdAtMillis)||0)-(Number(b.createdAtMillis)||0));
  const latestPayslipRaw = recordedPayslips[recordedPayslips.length - 1] || null;
  let latestPayslip = latestPayslipRaw ? {
    label: String(latestPayslipRaw.periodLabel || 'Última nómina').trim().slice(0, 24),
    amount: round2(Number(latestPayslipRaw.netSalary) || 0)
  } : null;
  if (!latestPayslip && typeof getEffectiveShareLevels === 'function'
      && typeof isOwnDataView === 'function' && !isOwnDataView()
      && getEffectiveShareLevels().payslips === 'summary'
      && typeof householdSummary !== 'undefined' && householdSummary?.payslips?.count > 0) {
    latestPayslip = {
      label: String(householdSummary.payslips.lastPeriod || 'Última nómina').trim().slice(0, 24),
      amount: round2(Number(householdSummary.payslips.lastNet) || 0)
    };
  }
  const netHistory = recordedPayslips.slice(-6)
    .map(item=>({label:String(item.periodLabel||'Nómina').trim().slice(0,12),amount:round2(Number(item.netSalary)||0)}));
  const payslipCompare = recordedPayslips.slice(-6)
    .map(item=>({label:String(item.periodLabel||'Nómina').trim().slice(0,12),gross:round2(Math.max(0,Number(item.grossSalary)||0)),net:round2(Math.max(0,Number(item.netSalary)||0))}))
    .filter(item=>item.gross>0.005||item.net>0.005);
  const prevIdx = focusIdx > 0 ? focusIdx - 1 : -1;
  const categoryCompare = rawCats.map(c=>({
      name:String(c?.name||'Categoría').trim()||'Categoría',
      current:round2(clamp(Number(c?.values?.[focusIdx]??0),0,1e6)),
      prev:prevIdx>=0?round2(clamp(Number(c?.values?.[prevIdx]??0),0,1e6)):0
    })).filter(x=>x.current>0.005||x.prev>0.005)
    .sort((a,b)=>Math.max(b.current,b.prev)-Math.max(a.current,a.prev)).slice(0,6);
  const debtList = (Array.isArray(debts)?debts:[]).map(raw=>normalizeDebt(raw))
    .map(d=>({name:d.name,remaining:round2(Math.max(0,d.remainingAmount)),original:round2(Math.max(d.originalAmount,d.remainingAmount))}))
    .filter(d=>d.original>0.005)
    .sort((a,b)=>b.remaining-a.remaining).slice(0,6);
  // Draft salary indicator if user has another salary in progress
  const activeProfiles = typeof getSalaryProfilesList === 'function' ? getSalaryProfilesList() : [];
  const draftCount = activeProfiles.filter(p => !p.isPrimary).length;

  return {
    focusIdx,
    monthLabel,
    budgetProgressMonthLabel,
    netIncome,
    budgeted,
    free,
    usedPct,
    slices,
    donutTotal,
    barSeries,
    netHistory,
    payslipCompare,
    categoryCompare,
    categoryCompareLabels:{current:monthLabel,prev:prevIdx>=0?((months[prevIdx]||'').trim()||'Mes anterior'):'Sin mes anterior'},
    debtList,
    latestPayslip,
    savingsOverview: savingsOverviewOut,
    savingsCount,
    debtsSummaryOnly,
    savingsSummaryOnly,
    debtsSummaryWaiting,
    savingsSummaryWaiting,
    payslipsSummaryWaiting,
    goals,
    nearestSavingsGoal,
    debtSummary,
    nextDebtInstallment,
    upcoming,
    nextPayday,
    nextDueCountdown,
    draftCount,
    salaryProfileName: focusAssociation?.profileName || 'Sueldo actual',
    salaryIsDefault: focusAssociation ? focusAssociation.isDefault : true,
    incomeMode: financeState?.incomeMode === 'solo' ? 'solo' : 'conjunto',
    hasPartner: ((focusAssociation?.metrics || sm).partnerBreakdown || []).length > 0
  };
}


function buildHomeNetHistoryHtml(history) {
  const values=Array.isArray(history)?history:[]; if(!values.length)return '';
  const nums=values.map(item=>Math.max(0,Number(item.amount)||0)),max=Math.max(...nums,1);
  return `<section class="home-net-history flat-section" data-home-widget="chart-net-history" aria-label="Evolución del neto en las últimas nóminas">
    <div class="home-net-history-head"><strong>Neto · últimas nóminas</strong></div>
    <div class="home-net-history-bars">${values.map((item,index)=>`<div class="home-net-history-item" title="${esc(item.label)} · ${esc(formatEuro(item.amount))}">
      <span class="home-net-history-value tabular">${esc(formatEuro(item.amount))}</span><span class="home-net-history-track"><i style="height:${Math.max(4,nums[index]/max*100).toFixed(1)}%"></i></span><span class="home-net-history-label">${esc(item.label)}</span></div>`).join('')}</div></section>`;
}

function buildHomeDonutChartSvg(slices, total) {
  const size = 180;
  const stroke = 26;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;

  const grads = slices.map((s, idx) => `
    <linearGradient id="homeDonutGrad${idx}" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${s.color}" stop-opacity="1" />
      <stop offset="100%" stop-color="${s.color}" stop-opacity="0.72" />
    </linearGradient>
  `).join('');

  let offset = 0;
  const hitTargets = [];
  const segments = slices.map((s, idx) => {
    const frac = total > 0 ? s.amount / total : 0;
    const dash = Math.max(0, frac * circ);
    const gap = Math.max(0, circ - dash);
    const tipPct = `${formatPercent(s.pct)}%`;
    const hitDash = Math.max(dash, 22);
    const hitOffset = -(offset + dash / 2 - hitDash / 2);
    const seg = `<circle class="home-donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none"
      stroke="url(#homeDonutGrad${idx})" stroke-width="${stroke}"
      stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 ${cx} ${cy})"
      tabindex="0" role="button" data-donut-idx="${idx}"
      data-tip-title="${esc(s.name)}" data-tip-val="${esc(formatEuro(s.amount))}" data-tip-pct="${esc(tipPct)}"
      aria-label="${esc(s.name)}: ${esc(formatEuro(s.amount))} (${esc(tipPct)})"
      style="--seg-delay:${idx * 55}ms" />`;
    hitTargets.push(`<circle class="home-donut-hit" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="transparent" stroke-width="46"
      stroke-dasharray="${hitDash.toFixed(2)} ${(circ-hitDash).toFixed(2)}"
      stroke-dashoffset="${hitOffset.toFixed(2)}" transform="rotate(-90 ${cx} ${cy})"
      tabindex="0" role="button" data-donut-idx="${idx}"
      data-tip-title="${esc(s.name)}" data-tip-val="${esc(formatEuro(s.amount))}" data-tip-pct="${esc(tipPct)}"
      aria-label="${esc(s.name)}: ${esc(formatEuro(s.amount))} (${esc(tipPct)})" />`);
    offset += dash;
    return seg;
  }).join('');

  return `
    <div class="home-donut-wrap">
      <svg class="home-donut-svg" viewBox="0 0 ${size} ${size}" role="group" aria-label="Reparto del presupuesto por categoría">
        <defs>${grads}</defs>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="${stroke}" />
        ${segments}${hitTargets.join('')}
        <text id="home-donut-center-kicker" x="${cx}" y="${cy - 17}" text-anchor="middle" class="home-donut-kicker">PRESUPUESTO</text>
        <text id="home-donut-center-value" x="${cx}" y="${cy + 3}" text-anchor="middle" class="home-donut-total tabular">${slices.length} ${slices.length===1?'categoría':'categorías'}</text>
        <text id="home-donut-center-pct" x="${cx}" y="${cy + 20}" text-anchor="middle" class="home-donut-center-pct">Selecciona un tramo</text>
      </svg>
    </div>
  `;
}

function buildHomeBudgetMiniBarsHtml(series) {
  const values = (Array.isArray(series) ? series : []).map(item => ({
    label: item.label, fullLabel: item.fullLabel,
    budget: Math.max(0, Number(item.budget) || 0), isFocus: Boolean(item.isFocus)
  }));
  if (!values.length || !values.some(item => item.budget > 0.005)) return '';
  const maxBudget = Math.max(...values.map(item => item.budget), 1);
  return `
    <div class="home-budget-history-mini" aria-label="Presupuesto de los últimos meses">
      <div class="home-budget-history-head"><strong>Presupuesto · últimos meses</strong><span>por mes</span></div>
      <div class="home-budget-history-bars">
        ${values.map(item => `
          <div class="home-budget-history-item ${item.isFocus ? 'is-focus' : ''}" title="${esc(item.fullLabel)}: ${esc(formatEuro(item.budget))}">
            <span class="home-budget-history-value tabular">${item.budget > 0 ? esc(formatEuro(item.budget)) : '—'}</span>
            <span class="home-budget-history-track"><i style="height:${item.budget > 0 ? Math.max(3, item.budget / maxBudget * 100) : 0}%"></i></span>
            <span class="home-budget-history-label">${esc(item.label)}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function buildHomeSixMonthBarsSvg(series) {
  const hasAny = series.some(x => x.income > 0.005 || x.budget > 0.005);
  if (!series.length || !hasAny) return '';

  const maxVal = Math.max(...series.map(x => Math.max(x.income, x.budget)), 1);
  // Nice rounded ceiling
  const mag = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const niceMax = Math.ceil(maxVal / mag) * mag;

  const width = 360;
  const height = 196;
  const padLeft = 46;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const ticks = [0, 0.5, 1];
  const gridSvg = ticks.map(t => {
    const y = padTop + chartH - t * chartH;
    const val = niceMax * t;
    const shortVal = val >= 1000 ? `${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1).replace('.', ',')}k` : `${Math.round(val)}`;
    return `
      <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${t === 0 ? '' : '3 3'}" />
      <text x="${padLeft - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="home-bar-axis">${esc(shortVal)}</text>
    `;
  }).join('');

  const slotW = chartW / series.length;
  const barW = Math.min(18, Math.max(9, (slotW - 14) / 2));
  const barsSvg = series.map((d, i) => {
    const center = padLeft + slotW * i + slotW / 2;
    const incH = Math.max(d.income > 0 ? 2 : 0, (d.income / niceMax) * chartH);
    const budH = Math.max(d.budget > 0 ? 2 : 0, (d.budget / niceMax) * chartH);
    const incY = padTop + chartH - incH;
    const budY = padTop + chartH - budH;
    const incX = center - barW - 2;
    const budX = center + 2;
    const labelColor = d.isFocus ? 'var(--text-main)' : 'var(--text-muted)';
    const labelWeight = d.isFocus ? '700' : '500';
    const pctNum = d.income > 0 ? round2((d.budget / d.income) * 100) : 0;
    const pctText = d.income > 0 ? `${formatPercent(pctNum)}%` : '—';
    const projectionText = d.isProjection ? ' (proyección)' : '';
    const barOpacity = d.isProjection ? ' opacity="0.45"' : '';
    return `
      <g class="home-bar-group" tabindex="0" role="button"
        data-bar-idx="${i}"
        data-tip-title="${esc(d.fullLabel + projectionText)}"
        data-tip-inc="${esc(formatEuro(d.income))}"
        data-tip-bud="${esc(formatEuro(d.budget))}"
        data-tip-pct="${esc(pctText)}"
        aria-label="${esc(d.fullLabel + projectionText)}: Ingresos ${esc(formatEuro(d.income))}, Presupuesto ${esc(formatEuro(d.budget))} (${esc(pctText)})">
        <rect class="home-bar-hit" x="${(padLeft + slotW * i).toFixed(1)}" y="${padTop}" width="${slotW.toFixed(1)}" height="${chartH + padBottom}" fill="transparent" />
        <title>${esc(d.fullLabel + projectionText)}: Ingresos ${esc(formatEuro(d.income))} · Presupuesto ${esc(formatEuro(d.budget))}</title>
        <rect class="home-bar-rect" style="--bar-delay:${i * 45}ms" x="${incX.toFixed(1)}" y="${incY.toFixed(1)}" width="${barW.toFixed(1)}" height="${incH.toFixed(1)}" rx="4" fill="url(#homeBarGradInc)"${barOpacity} />
        <rect class="home-bar-rect" style="--bar-delay:${i * 45 + 30}ms" x="${budX.toFixed(1)}" y="${budY.toFixed(1)}" width="${barW.toFixed(1)}" height="${budH.toFixed(1)}" rx="4" fill="url(#homeBarGradBud)"${barOpacity} />
        <text x="${center.toFixed(1)}" y="${height - 12}" text-anchor="middle" class="home-bar-label" fill="${labelColor}" font-weight="${labelWeight}">${esc(d.label)}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="home-bar-wrap">
      <div class="home-chart-tip hidden" id="home-bar-tip" role="status" aria-live="polite"></div>
      <svg class="home-bar-svg" viewBox="0 0 ${width} ${height}" role="group" aria-label="Comparativa de ingresos y presupuesto de ${series.length} ${series.length === 1 ? 'mes' : 'meses'}">
        <defs>
          <linearGradient id="homeBarGradInc" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--secondary)" stop-opacity="1" />
            <stop offset="100%" stop-color="var(--secondary)" stop-opacity="0.62" />
          </linearGradient>
          <linearGradient id="homeBarGradBud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--primary)" stop-opacity="1" />
            <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.62" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${barsSvg}
      </svg>
    </div>
  `;
}

// v152 · Inicio personalizable: cada tarjeta/gráfico es un widget que se
// puede mostrar, ocultar y reordenar desde «Personalizar». La elección vive
// en uiPrefs (local + sincronizada como el resto de la apariencia).
const HOME_WIDGETS = [
  { key:'calendar', label:'Esta semana (calendario)', group:'Tarjetas', def:true },
  { key:'fx', label:'Conversor de moneda', group:'Tarjetas', def:true },
  { key:'hero', label:'Libre del mes', group:'Tarjetas', def:true },
  { key:'health', label:'Salud financiera 0-100', group:'Tarjetas', def:true },
  { key:'inflation', label:'Inflación en España (IPC)', group:'Tarjetas', def:true },
  { key:'vat', label:'Tipos de IVA en España', group:'Tarjetas', def:true },
  { key:'quick-edit', label:'Acceso rápido editable', group:'Tarjetas', def:true },
  { key:'debts', label:'Deudas', group:'Tarjetas', def:true },
  { key:'savings', label:'Progreso de ahorro', group:'Tarjetas', def:true },
  { key:'upcoming', label:'Próximos vencimientos', group:'Tarjetas', def:true },
  { key:'chart-donut', label:'Presupuesto por categoría', group:'Gráficos', def:true },
  { key:'chart-income-budget', label:'Ingresos vs. presupuesto', group:'Gráficos', def:true },
  { key:'chart-net-history', label:'Neto de últimas nóminas', group:'Gráficos', def:true },
  { key:'chart-free-months', label:'Libre por mes', group:'Gráficos comparativos', def:false },
  { key:'chart-category-compare', label:'Categorías: mes vs. anterior', group:'Gráficos comparativos', def:false },
  { key:'chart-savings-goals', label:'Ahorro por meta: actual vs. objetivo', group:'Gráficos comparativos', def:false },
  { key:'chart-debts-compare', label:'Deudas: pagado vs. restante', group:'Gráficos comparativos', def:false },
  { key:'chart-payslip-gross-net', label:'Nóminas: bruto vs. neto', group:'Gráficos comparativos', def:false },
  { key:'chart-budget-months', label:'Presupuesto por mes', group:'Gráficos comparativos', def:false }
];
const HOME_WIDGET_KEYS = HOME_WIDGETS.map(w => w.key);

function getHomeWidgetOrder() {
  const raw = Array.isArray(uiPrefs.homeWidgetLayout) ? uiPrefs.homeWidgetLayout.filter(k => HOME_WIDGET_KEYS.includes(k)) : [];
  const order = [...new Set(raw)];
  HOME_WIDGET_KEYS.forEach(k => { if (!order.includes(k)) order.push(k); });
  if (!raw.includes('health')) {
    order.splice(order.indexOf('health'), 1);
    order.splice(Math.max(0, order.indexOf('hero') + 1), 0, 'health');
  }
  if (!raw.includes('inflation')) {
    order.splice(order.indexOf('inflation'), 1);
    order.splice(Math.max(0, order.indexOf('health') + 1), 0, 'inflation');
  }
  if (!raw.includes('vat')) {
    order.splice(order.indexOf('vat'), 1);
    order.splice(Math.max(0, order.indexOf('inflation') + 1), 0, 'vat');
  }
  if (!raw.includes('quick-edit')) {
    order.splice(order.indexOf('quick-edit'), 1);
    order.splice(Math.max(0, order.indexOf('vat') + 1), 0, 'quick-edit');
  }
  return order;
}

function isHomeWidgetVisible(key) {
  const vis = uiPrefs.homeWidgetVisibility;
  if (vis && typeof vis === 'object' && key in vis) return vis[key] !== false;
  // Migración de la personalización anterior por bloques (v82).
  const legacy = uiPrefs.homeCardVisibility || {};
  if (key === 'hero' && legacy.hero === false) return false;
  if (['chart-donut','chart-income-budget','chart-net-history'].includes(key) && legacy.charts === false) return false;
  if (['savings','upcoming','debts'].includes(key) && legacy.bottom === false) return false;
  const widget = HOME_WIDGETS.find(w => w.key === key);
  return widget ? widget.def : true;
}

function buildHomeChartCard(key, title, innerHtml, emptyText) {
  return `<section class="home-card flat-section home-reveal" data-home-widget="${key}" aria-label="${esc(title)}">
    <div class="home-card-head"><div class="home-card-title-group"><h2 class="home-card-title"><span class="home-section-icon">${HOME_ICONS.budget}</span>${esc(title)}</h2></div></div>
    ${innerHtml || `<div class="home-empty"><p class="home-empty-title">${esc(emptyText)}</p></div>`}
  </section>`;
}

function buildHomeCompareLegend(aLabel, bLabel) {
  return `<div class="home-bars-visible-legend" aria-label="Leyenda del gráfico">
    <div class="home-bars-visible-legend-item"><span class="home-bars-visible-dot is-income"></span><span>${esc(aLabel)}</span></div>
    <div class="home-bars-visible-legend-item"><span class="home-bars-visible-dot is-budget"></span><span>${esc(bLabel)}</span></div>
  </div>`;
}

// Barras horizontales pareadas (comparativas): filas {name, a, b}.
function buildHomePairedBarsHtml(rows, aLabel, bLabel) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && (r.a > 0.005 || r.b > 0.005));
  if (!list.length) return '';
  const max = Math.max(...list.map(r => Math.max(r.a, r.b)), 1);
  return `${buildHomeCompareLegend(aLabel, bLabel)}
  <div class="home-compare-rows">${list.map(r => `
    <div class="home-compare-row">
      <div class="home-compare-row-head"><span class="home-compare-name">${esc(r.name)}</span><span class="home-compare-vals tabular">${esc(formatEuro(r.a))} · ${esc(formatEuro(r.b))}</span></div>
      <div class="home-compare-track"><i class="is-a" style="width:${(r.a / max * 100).toFixed(1)}%"></i></div>
      <div class="home-compare-track"><i class="is-b" style="width:${(r.b / max * 100).toFixed(1)}%"></i></div>
    </div>`).join('')}</div>`;
}

function buildHomeFreeMonthsHtml(series) {
  const values = (Array.isArray(series) ? series : []).map(item => ({
    label:item.label, fullLabel:item.fullLabel, isFocus:Boolean(item.isFocus),
    free:round2((Number(item.income) || 0) - (Number(item.budget) || 0))
  }));
  if (!values.length || !values.some(v => Math.abs(v.free) > 0.005)) return '';
  const max = Math.max(...values.map(v => Math.abs(v.free)), 1);
  return `<div class="home-free-months" aria-label="Libre por mes">${values.map(v => `
    <div class="home-free-month ${v.isFocus ? 'is-focus' : ''}" title="${esc(v.fullLabel)}: ${esc(formatSignedEuro(v.free))}">
      <span class="home-free-month-value tabular ${v.free < 0 ? 'is-negative' : ''}">${esc(formatSignedEuro(v.free))}</span>
      <span class="home-free-month-plot"><i class="${v.free < 0 ? 'is-negative' : 'is-positive'}" style="height:${Math.max(3, Math.abs(v.free) / max * 100).toFixed(1)}%"></i></span>
      <span class="home-free-month-label">${esc(v.label)}</span>
    </div>`).join('')}</div>`;
}

function buildHomeSavingsGoalsChartHtml(goals) {
  const rows = (Array.isArray(goals) ? goals : [])
    .map(({ goal }) => ({ name:String(goal.name || 'Objetivo'), a:round2(Math.max(0, Number(goal.currentAmount) || 0)), b:round2(Math.max(0, Number(goal.targetAmount) || 0)) }))
    .filter(r => r.b > 0.005).slice(0, 6);
  return buildHomePairedBarsHtml(rows, 'Ahorrado', 'Objetivo');
}

function buildHomeDebtsCompareHtml(debtList) {
  const rows = (Array.isArray(debtList) ? debtList : [])
    .map(d => ({ name:String(d.name || 'Deuda'), a:round2(Math.max(0, d.original - d.remaining)), b:round2(Math.max(0, d.remaining)) }));
  return buildHomePairedBarsHtml(rows, 'Pagado', 'Restante');
}

function buildHomePayslipGrossNetHtml(payslipCompare) {
  const rows = (Array.isArray(payslipCompare) ? payslipCompare : [])
    .map(item => ({ name:String(item.label || 'Nómina'), a:round2(Math.max(0, item.gross)), b:round2(Math.max(0, item.net)) }));
  return buildHomePairedBarsHtml(rows, 'Bruto', 'Neto');
}

function buildHomeCategoryCompareHtml(data) {
  const rows = (Array.isArray(data?.categoryCompare) ? data.categoryCompare : [])
    .map(c => ({ name:c.name, a:c.current, b:c.prev }));
  const labels = data?.categoryCompareLabels || { current:'Este mes', prev:'Mes anterior' };
  return buildHomePairedBarsHtml(rows, labels.current, labels.prev);
}

/* v299 · Inicio en widgets cuadrados tipo layout: activo por
   defecto a pedido de Julian, con vuelta a la vista anterior desde
   «Personalizar Inicio». La preferencia se sincroniza como el resto
   de la apariencia (sección mosaic); sin elección guardada = activo,
   y solo un «0» explícito lo apaga. Los tamaños 1x1 y 2x2 según la
   importancia de cada tarjeta viven en CSS. */
const HOME_MOSAIC_KEY = 'economia-home-square-v299';
function isHomeMosaicEnabled() {
  try { return localStorage.getItem(HOME_MOSAIC_KEY) !== '0'; } catch (_) { return true; }
}
function setHomeMosaicEnabled(on) {
  try { localStorage.setItem(HOME_MOSAIC_KEY, on ? '1' : '0'); } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('mosaic');
}


/* v301 · Widgets limpios: un dato grande, máximo dos líneas chicas,
   icono y color suave por tipo, título corto, detalle expandible al
   tocar y ojo para ocultar el que no se usa. Nada se elimina: todo el
   contenido original queda dentro del detalle expandible, y la página
   sigue desplazándose libre (sin scroll interno que atrape el gesto). */
const HOME_WIDGET_CLEAN_META = {
  calendar:{icon:'📅',title:'Semana',tone:'violet'},
  fx:{icon:'💱',title:'Conversor',tone:'cyan'},
  hero:{icon:'🟢',title:'Libre',tone:'green'},
  health:{icon:'❤️',title:'Salud',tone:'rose'},
  inflation:{icon:'📈',title:'Inflación',tone:'amber'},
  vat:{icon:'🧾',title:'IVA',tone:'slate'},
  'quick-edit':{icon:'⚡',title:'Acceso rápido',tone:'indigo'},
  debts:{icon:'🔴',title:'Deudas',tone:'red'},
  savings:{icon:'🔵',title:'Ahorro',tone:'blue'},
  upcoming:{icon:'⏰',title:'Vencimientos',tone:'orange'},
  'chart-donut':{icon:'🍩',title:'Presupuesto',tone:'teal'},
  'chart-income-budget':{icon:'⚖️',title:'Ingreso vs. gasto',tone:'green'},
  'chart-net-history':{icon:'💶',title:'Nóminas',tone:'cyan'},
  'chart-free-months':{icon:'📊',title:'Libre por mes',tone:'green'},
  'chart-category-compare':{icon:'📊',title:'Categorías',tone:'teal'},
  'chart-savings-goals':{icon:'🎯',title:'Metas',tone:'blue'},
  'chart-debts-compare':{icon:'📊',title:'Deudas',tone:'red'},
  'chart-payslip-gross-net':{icon:'💶',title:'Bruto vs. neto',tone:'cyan'},
  'chart-budget-months':{icon:'📊',title:'Presupuesto',tone:'teal'}
};
function homeWidgetCleanText(el, selectors) {
  for (const sel of selectors) {
    const node = el.querySelector(sel);
    const text = String(node?.textContent || '').replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return '';
}
/* v302 · Valor principal a elección por widget: Julian elige qué dato
   muestra cada mini widget entre las opciones relevantes de su tarjeta.
   La elección vive en uiPrefs.homeWidgetValueChoice y se sincroniza
   como el resto de la apariencia (sanitizeCloudUiPrefs). */
const HOME_WIDGET_VALUE_OPTIONS = {
  calendar:[
    {id:'worked',label:'Trabajados este mes',sel:'.home-calendar-worked-pill'},
    {id:'today',label:'Hoy',sel:'.home-calendar-today-mark'},
    {id:'next',label:'Próximo día marcado',sel:'.home-next-worked-pill'}],
  fx:[
    {id:'ars',label:'Pesos argentinos',sel:'#fx-ars'},
    {id:'usd',label:'Dólares',sel:'#fx-usd'},
    {id:'rate',label:'Tipo de cambio',sel:'.fx-meta'}],
  hero:[
    {id:'free',label:'Libre del mes',sel:'.home-hero-value'},
    {id:'used',label:'Presupuesto usado %',sel:'.home-budget-progress-meta strong'},
    {id:'formula',label:'Ingreso − presupuesto',sel:'.home-hero-formula'},
    {id:'payday',label:'Próximo cobro',sel:'.home-hero-payday'}],
  health:[
    {id:'score',label:'Puntuación /100',sel:'.health-score strong',suffix:'/100'},
    {id:'label',label:'Estado',sel:'.health-copy p'},
    {id:'margin',label:'Margen libre',sel:'.health-part strong',index:0},
    {id:'savings-part',label:'Ahorro (3 meses)',sel:'.health-part strong',index:3}],
  inflation:[
    {id:'annual',label:'IPC anual',sel:'#inflation-value'},
    {id:'detail',label:'Mes elegido',sel:'#inflation-detail'},
    {id:'meta',label:'Periodo y fuente',sel:'#inflation-meta'}],
  vat:[
    {id:'general',label:'IVA general',sel:'.vat-rate strong',index:0,suffix:' general'},
    {id:'reduced',label:'IVA reducido',sel:'.vat-rate strong',index:1,suffix:' reducido'},
    {id:'super',label:'IVA superreducido',sel:'.vat-rate strong',index:2,suffix:' superreducido'}],
  'quick-edit':[
    {id:'item',label:'Ítem elegido',sel:'.quick-edit-current strong,.quick-edit-picker-copy strong'},
    {id:'value',label:'Valor del ítem',sel:'.quick-edit-current span,.quick-edit-current small'},
    {id:'count',label:'Ítems disponibles',sel:'.quick-edit-picker-copy small'}],
  debts:[
    {id:'remaining',label:'Restante',sel:'.home-debt-shortcut-right > strong'},
    {id:'active',label:'Deudas activas',sel:'.home-debt-shortcut-sub'},
    {id:'paid',label:'Pagado',sel:'.home-debt-paid-mini small'}],
  savings:[
    {id:'total',label:'Total ahorrado',sel:'.header-inline-total'},
    {id:'nearest',label:'Meta más cercana',sel:'.home-nearest-savings-name'},
    {id:'nearest-pct',label:'% meta cercana',sel:'.home-nearest-savings-ring strong'}],
  upcoming:[
    {id:'next',label:'Próximo vencimiento',sel:'.home-upcoming-next strong,.home-due-title'},
    {id:'amount',label:'Importe próximo',sel:'.home-upcoming-next-meta strong,.home-due-amt'},
    {id:'when',label:'Cuándo vence',sel:'.home-due-sub'}],
  'chart-donut':[
    {id:'categories',label:'Categorías',sel:'#home-donut-center-value'},
    {id:'top',label:'Categoría mayor',sel:'.home-legend-name'},
    {id:'top-amount',label:'Importe mayor',sel:'.home-legend-amt'}],
  'chart-income-budget':[
    {id:'months',label:'Meses del gráfico',sel:'.subtle-meta-text'},
    {id:'legend',label:'Leyenda',sel:'.home-bars-visible-legend'}],
  'chart-net-history':[
    {id:'latest',label:'Última nómina',sel:'.home-last-payslip-amount,strong.tabular'},
    {id:'label',label:'Periodo última',sel:'.home-last-payslip-copy small,small'}],
  'chart-free-months':[
    {id:'focus',label:'Libre mes en foco',sel:'.home-free-month.is-focus .home-free-month-value,.home-free-month-value'},
    {id:'first',label:'Primer mes',sel:'.home-free-month-value',index:0}],
  'chart-category-compare':[
    {id:'top',label:'Categoría mayor',sel:'.home-compare-name'},
    {id:'values',label:'Mes vs. anterior',sel:'.home-compare-vals'}],
  'chart-savings-goals':[
    {id:'goal',label:'Primera meta',sel:'.home-compare-name'},
    {id:'values',label:'Ahorrado vs. objetivo',sel:'.home-compare-vals'}],
  'chart-debts-compare':[
    {id:'debt',label:'Primera deuda',sel:'.home-compare-name'},
    {id:'values',label:'Pagado vs. restante',sel:'.home-compare-vals'}],
  'chart-payslip-gross-net':[
    {id:'period',label:'Última nómina',sel:'.home-compare-name'},
    {id:'values',label:'Bruto vs. neto',sel:'.home-compare-vals'}],
  'chart-budget-months':[
    {id:'value',label:'Presupuesto del mes',sel:'strong.tabular,strong'},
    {id:'label',label:'Mes',sel:'small,.subtle-meta-text'}]
};
function homeWidgetValueOptions(key) {
  return HOME_WIDGET_VALUE_OPTIONS[key] || [{id:'main',label:'Dato principal',sel:'strong.tabular,strong'}];
}
function homeWidgetChosenOption(key) {
  const options = homeWidgetValueOptions(key);
  const chosen = uiPrefs.homeWidgetValueChoice && typeof uiPrefs.homeWidgetValueChoice === 'object'
    ? uiPrefs.homeWidgetValueChoice[key] : '';
  return options.find(o => o.id === chosen) || options[0];
}
function homeWidgetOptionValue(el, option) {
  if (!option) return '';
  const nodes = el.querySelectorAll(option.sel);
  const idx = Number.isInteger(option.index) ? option.index : 0;
  const node = nodes[idx] || nodes[0];
  let text = String(node?.textContent || '').replace(/\s+/g, ' ').trim();
  if (text && option.suffix && !text.includes(option.suffix.trim())) text += option.suffix;
  return text;
}
function homeWidgetCleanSummary(el, key) {
  const valueByKey = {
    calendar:['.home-calendar-worked-pill'],
    fx:['#fx-ars'],
    hero:['.home-hero-value'],
    health:['.health-score strong'],
    inflation:['#inflation-value'],
    vat:['.vat-rate strong'],
    'quick-edit':['.quick-edit-current strong','.quick-edit-picker-copy strong'],
    debts:['.home-debt-shortcut-right > strong'],
    savings:['.header-inline-total'],
    upcoming:['.home-upcoming-next strong','.home-due-amt'],
    'chart-donut':['#home-donut-center-value'],
    'chart-net-history':['.home-last-payslip-amount','strong.tabular']
  };
  let value = homeWidgetOptionValue(el, homeWidgetChosenOption(key));
  if (!value) value = homeWidgetCleanText(el, valueByKey[key] || ['strong.tabular','strong']);
  if (!value) value = '—';
  const lineSelectors = [
    '.home-hero-formula','.home-hero-payday','.home-debt-shortcut-sub',
    '.home-nearest-savings-name','.home-calendar-today-mark',
    '.health-copy p','#inflation-meta','.fx-meta','.subtle-meta-text',
    '.home-empty-title','small'
  ];
  const lines = [];
  for (const sel of lineSelectors) {
    el.querySelectorAll(sel).forEach(node => {
      const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text && text !== value && !lines.includes(text) && lines.length < 2) lines.push(text);
    });
    if (lines.length >= 2) break;
  }
  return { value, lines: lines.slice(0, 2) };
}

/* v303 · Acceso rápido sin desplegar: el importe del ítem elegido se
   ve y se edita en el mini widget, guardando en origen igual que el
   formulario del detalle (saveHomeQuickEditFromInput). */
function homeWidgetQuickEditMiniHtml() {
  const readOnly = homeQuickEditReadOnly();
  const config = getHomeQuickEditConfig();
  const target = config ? resolveHomeQuickEditTarget(config) : null;
  if (!target) {
    return '<div class="home-widget-quick-note">Elegí un ítem en «Ver detalle» y su importe queda editable acá.</div>';
  }
  const disabled = readOnly || !target.editable;
  const note = readOnly
    ? 'Solo ver con tu acceso actual.'
    : (target.reason || '');
  return `<form class="home-widget-quick-form" aria-label="Editar ${esc(target.title)} sin desplegar">
    <label class="home-widget-quick-field"><span>${esc(target.fieldLabel)} · ${esc(target.title)}</span>
      <span class="home-widget-quick-input-wrap"><input class="input tabular home-widget-quick-value" type="number" inputmode="decimal" step="0.01" min="0" max="${target.max}" value="${target.value}" ${disabled ? 'disabled' : ''} aria-label="${esc(target.fieldLabel)} de ${esc(target.title)}" /><span>${esc(target.unit)}</span></span>
    </label>
    <button type="submit" class="btn btn-primary home-widget-quick-save" ${disabled ? 'disabled' : ''}>Guardar</button>
    ${note ? `<span class="home-widget-quick-note">${esc(note)}</span>` : ''}
  </form>`;
}
function enhanceHomeCleanWidget(el) {
  if (!el || el.dataset.homeClean === '1') return el;
  const key = el.dataset.homeWidget;
  const meta = HOME_WIDGET_CLEAN_META[key] || {icon:'▦',title:'Widget',tone:'slate'};
  let widget = el;
  // Un <button> no puede contener los botones de expandir/ocultar:
  // se convierte en contenedor y el salto original queda en el detalle.
  if (widget.tagName === 'BUTTON') {
    const div = document.createElement('div');
    [...widget.attributes].forEach(attr => div.setAttribute(attr.name, attr.value));
    div.removeAttribute('type');
    const jump = widget.dataset.homeJump;
    while (widget.firstChild) div.appendChild(widget.firstChild);
    widget.replaceWith(div);
    widget = div;
    if (jump) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'home-widget-open-btn';
      open.dataset.homeJump = jump;
      open.textContent = 'Abrir →';
      widget.appendChild(open);
    }
    delete widget.dataset.homeJump;
  }
  const summaryData = homeWidgetCleanSummary(widget, key);
  const detail = document.createElement('div');
  detail.className = 'home-widget-detail';
  while (widget.firstChild) detail.appendChild(widget.firstChild);
  const expandedMap = (uiPrefs.homeWidgetExpanded && typeof uiPrefs.homeWidgetExpanded === 'object')
    ? uiPrefs.homeWidgetExpanded : {};
  const expanded = expandedMap[key] === true;
  const summary = document.createElement('div');
  summary.className = 'home-widget-summary';
  summary.innerHTML = `
    <div class="home-widget-summary-head">
      <span class="home-widget-icon" aria-hidden="true">${meta.icon}</span>
      <span class="home-widget-short-title">${esc(meta.title)}</span>
      <button type="button" class="home-widget-hide" aria-label="Ocultar ${esc(meta.title)} de Inicio" title="Ocultar de Inicio">🙈</button>
    </div>
    <label class="home-widget-value-picker"><span>Mostrar</span><select class="home-widget-value-select" aria-label="Qué valor muestra ${esc(meta.title)}">${homeWidgetValueOptions(key).map(o => `<option value="${esc(o.id)}" ${o.id === homeWidgetChosenOption(key).id ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>
    <div class="home-widget-big tabular">${esc(summaryData.value)}</div>
    ${summaryData.lines.map(line => `<div class="home-widget-line">${esc(line)}</div>`).join('')}
    <button type="button" class="home-widget-expand" aria-expanded="${expanded ? 'true' : 'false'}">${expanded ? 'Ver menos' : 'Ver detalle'}</button>`;
  if (key === 'quick-edit') {
    summary.querySelector('.home-widget-expand')
      .insertAdjacentHTML('beforebegin', homeWidgetQuickEditMiniHtml());
  }
  widget.append(summary, detail);
  widget.dataset.homeClean = '1';
  widget.classList.add('home-widget-clean', `home-widget-tone-${meta.tone}`);
  widget.classList.toggle('is-expanded', expanded);
  detail.hidden = !expanded;
  const expandBtn = summary.querySelector('.home-widget-expand');
  const toggle = () => {
    const next = !widget.classList.contains('is-expanded');
    widget.classList.toggle('is-expanded', next);
    detail.hidden = !next;
    expandBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    expandBtn.textContent = next ? 'Ver menos' : 'Ver detalle';
    if (!uiPrefs.homeWidgetExpanded || typeof uiPrefs.homeWidgetExpanded !== 'object') uiPrefs.homeWidgetExpanded = {};
    uiPrefs.homeWidgetExpanded[key] = next;
    saveUiPrefs(true);
  };
  expandBtn.onclick = event => { event.stopPropagation(); toggle(); };
  const miniQuickForm = summary.querySelector('.home-widget-quick-form');
  if (miniQuickForm) {
    const miniScope = homeQuickEditScopeKey();
    miniQuickForm.onclick = event => event.stopPropagation();
    miniQuickForm.onsubmit = event => {
      event.preventDefault();
      event.stopPropagation();
      saveHomeQuickEditFromInput(miniQuickForm.querySelector('.home-widget-quick-value'), miniScope);
    };
  }
  const valueSelect = summary.querySelector('.home-widget-value-select');
  if (valueSelect) {
    valueSelect.onclick = event => event.stopPropagation();
    valueSelect.onchange = () => {
      if (!uiPrefs.homeWidgetValueChoice || typeof uiPrefs.homeWidgetValueChoice !== 'object') uiPrefs.homeWidgetValueChoice = {};
      uiPrefs.homeWidgetValueChoice[key] = valueSelect.value;
      saveUiPrefs();
      const option = homeWidgetChosenOption(key);
      const nextValue = homeWidgetOptionValue(detail, option) || '—';
      summary.querySelector('.home-widget-big').textContent = nextValue;
    };
  }
  summary.querySelector('.home-widget-big').onclick = toggle;
  summary.querySelector('.home-widget-hide').onclick = event => {
    event.stopPropagation();
    if (!uiPrefs.homeWidgetVisibility || typeof uiPrefs.homeWidgetVisibility !== 'object') uiPrefs.homeWidgetVisibility = {};
    uiPrefs.homeWidgetVisibility[key] = false;
    saveUiPrefs(true);
    widget.classList.add('home-custom-hidden');
    const wrap = widget.closest('.home-wrap');
    const anyVisible = wrap && [...wrap.querySelectorAll('[data-home-widget]')]
      .some(node => !node.classList.contains('home-custom-hidden'));
    const emptyBox = document.getElementById('home-widgets-empty');
    if (emptyBox) emptyBox.classList.toggle('hidden', Boolean(anyVisible));
    if (typeof showToast === 'function') showToast(`${meta.title} oculto. Volvé a mostrarlo desde Personalizar.`);
  };
  return widget;
}
function enhanceHomeCleanWidgets(homeWrap) {
  if (!homeWrap || !isHomeMosaicEnabled()) return;
  homeWrap.classList.add('is-clean-widgets');
  [...homeWrap.querySelectorAll('[data-home-widget]')].forEach(enhanceHomeCleanWidget);
}

function openHomeCardsCustomizer() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  let mosaic = isHomeMosaicEnabled();
  let order = getHomeWidgetOrder();
  const visibility = {};
  HOME_WIDGET_KEYS.forEach(k => { visibility[k] = isHomeWidgetVisible(k); });
  const byKey = Object.fromEntries(HOME_WIDGETS.map(w => [w.key, w]));

  root.innerHTML = `<div class="modal-backdrop" id="home-cards-backdrop"><div class="modal-card home-cards-modal" role="dialog" aria-modal="true" aria-label="Personalizar Inicio">
    <div class="modal-title">Personalizar Inicio</div>
    <p class="modal-sub">Marcá qué se ve y ordenalo con las flechas. En Inicio cada widget se oculta también con el ojo 🙈 y se vuelve a mostrar desde acá.</p>
    <div class="home-card-sort-row home-mosaic-toggle-row">
      <label><input type="checkbox" id="home-mosaic-toggle" ${mosaic ? 'checked' : ''} /> Inicio en widgets cuadrados <small>grilla tipo layout, dato importante a la vista</small></label>
    </div>
    <div id="home-cards-slot"></div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="home-cards-reset" type="button">Restablecer</button>
      <button class="btn btn-ghost" id="home-cards-cancel" type="button">Cancelar</button>
      <button class="btn btn-primary" id="home-cards-save" type="button">Guardar</button>
    </div></div></div>`;

  const slot = document.getElementById('home-cards-slot');
  const renderList = () => {
    let lastGroup = '';
    slot.innerHTML = order.map((k, idx) => {
      const w = byKey[k];
      const groupHead = w.group !== lastGroup ? `<div class="home-cards-group">${esc(w.group)}</div>` : '';
      lastGroup = w.group;
      return `${groupHead}<div class="home-card-sort-row" data-home-sort="${k}">
        <label><input type="checkbox" data-home-visible="${k}" ${visibility[k] ? 'checked' : ''} /> ${esc(w.label)}</label>
        <span class="home-card-sort-move">
          <button type="button" class="home-card-move-btn" data-home-move="-1" data-home-key="${k}" ${idx === 0 ? 'disabled' : ''} aria-label="Subir ${esc(w.label)}">↑</button>
          <button type="button" class="home-card-move-btn" data-home-move="1" data-home-key="${k}" ${idx === order.length - 1 ? 'disabled' : ''} aria-label="Bajar ${esc(w.label)}">↓</button>
        </span></div>`;
    }).join('');
    slot.querySelectorAll('[data-home-visible]').forEach(box => {
      box.onchange = () => { visibility[box.dataset.homeVisible] = box.checked; };
    });
    slot.querySelectorAll('[data-home-move]').forEach(btn => {
      btn.onclick = () => {
        const idx = order.indexOf(btn.dataset.homeKey);
        const next = idx + Number(btn.dataset.homeMove);
        if (idx < 0 || next < 0 || next >= order.length) return;
        [order[idx], order[next]] = [order[next], order[idx]];
        renderList();
      };
    });
  };
  renderList();

  const backdrop = document.getElementById('home-cards-backdrop');
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  document.getElementById('home-cards-cancel').onclick = closeModal;
  const mosaicToggle = document.getElementById('home-mosaic-toggle');
  if (mosaicToggle) mosaicToggle.onchange = () => { mosaic = mosaicToggle.checked; };
  document.getElementById('home-cards-reset').onclick = () => {
    order = HOME_WIDGET_KEYS.slice();
    HOME_WIDGETS.forEach(w => { visibility[w.key] = w.def; });
    mosaic = true;
    if (mosaicToggle) mosaicToggle.checked = true;
    renderList();
  };
  document.getElementById('home-cards-save').onclick = () => {
    uiPrefs.homeWidgetLayout = order.slice();
    uiPrefs.homeWidgetVisibility = { ...visibility };
    setHomeMosaicEnabled(mosaic);
    saveUiPrefs();
    closeModal();
    renderResumenTab();
  };
}

function buildHomeCalendarPreviewHtml() {
  const days = calendarState?.days && typeof calendarState.days === 'object' ? calendarState.days : {};
  const tags = Array.isArray(calendarState?.tags) ? calendarState.tags : [];
  const tagsById = new Map(tags.map(tag => [tag.id, tag]));
  const today = new Date();
  const monthPrefix = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-`;
  const monthEntries = Object.entries(days).filter(([iso]) => iso.startsWith(monthPrefix));
  const workedTagInfo = typeof getWorkedAndHolidayTagIds === 'function'
    ? getWorkedAndHolidayTagIds(tags)
    : { workedIds: new Set(), holidayIds: new Set() };
  const workedDaysThisMonth = typeof computeHoursBucket === 'function'
    ? computeHoursBucket(monthEntries, workedTagInfo.workedIds, workedTagInfo.holidayIds, { active: false, start: '', end: '' }).workedDays
    : 0;
  const todayIso = formatIsoDateLocal(today.getFullYear(), today.getMonth(), today.getDate());
  const nextWorkedEntry = Object.entries(days)
    .filter(([iso, day]) => iso >= todayIso && /^\d{4}-\d{2}-\d{2}$/.test(iso)
      && Array.isArray(day?.tagIds)
      && day.tagIds.some(id => workedTagInfo.workedIds.has(id))
      && !day.tagIds.some(id => workedTagInfo.holidayIds.has(id)))
    .sort((a, b) => a[0].localeCompare(b[0]))[0] || null;
  let nextWorkedLabel = 'Sin próximo día marcado';
  if (nextWorkedEntry) {
    const [y, m, d] = nextWorkedEntry[0].split('-').map(Number);
    nextWorkedLabel = new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');
  }
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const previewDays = Array.from({ length: 7 }, (_, offset) => {
    const date = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + offset);
    const iso = formatIsoDateLocal(date.getFullYear(), date.getMonth(), date.getDate());
    const day = days[iso] || null;
    const dayTags = Array.isArray(day?.tagIds) ? day.tagIds.map(id => tagsById.get(id)).filter(Boolean) : [];
    const color = day?.color || dayTags[0]?.color || '';
    const marked = Boolean(day?.note || color || dayTags.length);
    const weekday = date.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
    const title = date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    const isToday = iso === todayIso;
    return `<button type="button" class="home-calendar-day ${marked ? 'is-marked' : ''} ${isToday ? 'is-today' : ''}" data-home-jump="CALENDARIO" ${isToday ? 'aria-current="date"' : ''} style="--home-day-color:${esc(color || 'var(--primary)')}" title="${esc(title)}${dayTags.length ? ' · ' + esc(dayTags.map(tag => tag.name).join(', ')) : ''}"><span>${esc(weekday)}</span><strong class="tabular">${date.getDate()}</strong><i aria-hidden="true"></i></button>`;
  }).join('');
  const todayDay = days[todayIso] || {};
  const todayTags = Array.isArray(todayDay.tagIds) ? todayDay.tagIds.map(id => tagsById.get(id)).filter(Boolean) : [];
  const todayMark = todayTags.map(tag => tag.name).join(' · ') || String(todayDay.note || '').trim();
  return `<div class="home-calendar-preview" data-home-widget="calendar"><div class="home-calendar-preview-head"><strong>Esta semana</strong>${todayMark ? `<span class="home-calendar-today-mark">Hoy · ${esc(todayMark)}</span>` : ''}<span class="home-calendar-worked-pill" title="Días con etiqueta de trabajo en el mes actual">${workedDaysThisMonth} trabajados este mes</span><button type="button" class="home-next-worked-pill" data-home-jump="CALENDARIO" title="Abrir calendario en el próximo día marcado como trabajado">Próximo día marcado · ${esc(nextWorkedLabel)}</button><button type="button" data-home-jump="CALENDARIO">Ver calendario →</button></div><div class="home-calendar-preview-days">${previewDays}</div></div>`;
}

// v114 · Conversor EUR -> ARS/USD (tipo editable, guardado local; API pública sin clave)
const FX_STORAGE_KEY = 'economia-currency-converter-v1';
const FX_CACHE_TTL_MS = 12 * 3600000; // v253: caché 12 h, usable sin conexión
const FX_RETRY_MS = 30 * 60000;
let fxFetchInFlight = false;
function loadFxState() {
  try {
    const raw = JSON.parse(localStorage.getItem(FX_STORAGE_KEY) || '{}');
    return {
      amount: Number(raw.amount) > 0 ? Number(raw.amount) : 100,
      arsRate: Number(raw.arsRate) > 0 ? Number(raw.arsRate) : 0,
      usdRate: Number(raw.usdRate) > 0 ? Number(raw.usdRate) : 0,
      rateDate: String(raw.rateDate || ''),
      source: String(raw.source || ''),
      manual: Boolean(raw.manual),
      fetchedAt: Number(raw.fetchedAt) || 0,
      lastAttemptAt: Number(raw.lastAttemptAt) || 0
    };
  } catch (_) { return { amount: 100, arsRate: 0, usdRate: 0, rateDate: '', source: '', manual: false, fetchedAt: 0, lastAttemptAt: 0 }; }
}
function saveFxState(state) { try { localStorage.setItem(FX_STORAGE_KEY, JSON.stringify(state)); } catch (_) {} if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('fx'); }
function formatFxMoney(value, code) {
  if (!(value > 0)) return '—';
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: code, maximumFractionDigits: code === 'ARS' ? 0 : 2 }).format(value);
}
function fxMetaLabel(fx) {
  if (!(fx.arsRate > 0)) return 'Sin tipo cargado: actualizalo o escribilo a mano.';
  const dateLabel = fx.rateDate ? new Date(fx.rateDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const cached = !fx.manual && fx.fetchedAt > 0;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return `1 € = ${fx.arsRate.toLocaleString('es-ES', { maximumFractionDigits: 2 })} ARS · ${fx.usdRate.toLocaleString('es-ES', { maximumFractionDigits: 4 })} USD${dateLabel ? ` · ${dateLabel}` : ''}${fx.manual ? ' · manual' : (cached ? ' · caché 12 h' : '')}${offline ? ' · sin conexión, último tipo guardado' : ''}`;
}
function buildCurrencyConverterHtml() {
  const fx = loadFxState();
  const meta = fxMetaLabel(fx);
  return `
      <details class="home-card flat-section home-reveal fx-card" data-home-widget="fx" ${isHomeMosaicEnabled() ? 'open' : ''} style="--stagger:2" aria-label="Conversor de euros a pesos y dólares">
        <summary class="fx-summary"><span class="home-card-title">💱 Euros a pesos y dólares</span><span class="fx-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="m6 9 6 6 6-6"/></svg></span></summary>
        <div class="fx-head"><span></span>
        <button type="button" class="btn btn-ghost fx-refresh" id="btn-fx-refresh" style="min-height:34px;padding:0.25rem 0.6rem;font-size:0.76rem">Actualizar tipo</button></div>
        <label class="fx-amount-label">Importe en euros
          <span class="fx-amount-wrap"><input type="number" inputmode="decimal" min="0" step="any" id="fx-amount" value="${fx.amount}" aria-label="Importe en euros"><span>€</span></span>
        </label>
        <div class="fx-results">
          <div class="fx-result"><small>Pesos argentinos</small><strong class="tabular" id="fx-ars">${formatFxMoney(fx.amount * fx.arsRate, 'ARS')}</strong></div>
          <div class="fx-result"><small>Dólares</small><strong class="tabular" id="fx-usd">${formatFxMoney(fx.amount * fx.usdRate, 'USD')}</strong></div>
        </div>
        <p class="fx-meta" id="fx-meta">${esc(meta)}</p>
        <details class="fx-manual"><summary>Editar tipo a mano</summary>
          <div class="fx-manual-grid">
            <label>1 € = ARS<input type="number" inputmode="decimal" min="0" step="any" id="fx-rate-ars" value="${fx.arsRate || ''}" placeholder="Ej.: 1500"></label>
            <label>1 € = USD<input type="number" inputmode="decimal" min="0" step="any" id="fx-rate-usd" value="${fx.usdRate || ''}" placeholder="Ej.: 1,08"></label>
          </div>
        </details>
      </details>`;
}
function refreshFxResults() {
  const fx = loadFxState();
  const ars = document.getElementById('fx-ars'); const usd = document.getElementById('fx-usd'); const meta = document.getElementById('fx-meta');
  if (ars) ars.textContent = formatFxMoney(fx.amount * fx.arsRate, 'ARS');
  if (usd) usd.textContent = formatFxMoney(fx.amount * fx.usdRate, 'USD');
  if (meta) {
    meta.textContent = fxMetaLabel(fx);
  }
  const ra = document.getElementById('fx-rate-ars'); const ru = document.getElementById('fx-rate-usd');
  if (ra && document.activeElement !== ra) ra.value = fx.arsRate || '';
  if (ru && document.activeElement !== ru) ru.value = fx.usdRate || '';
}
async function fetchFxRates(force) {
  if (fxFetchInFlight) return;
  const fx = loadFxState();
  const cacheAt = fx.fetchedAt || (fx.rateDate ? new Date(fx.rateDate).getTime() : 0);
  const stale = !cacheAt || (Date.now() - cacheAt > FX_CACHE_TTL_MS);
  const retryTooSoon = fx.lastAttemptAt > 0 && (Date.now() - fx.lastAttemptAt < FX_RETRY_MS);
  if (!force && (fx.manual || (fx.arsRate > 0 && !stale) || retryTooSoon)) {
    refreshFxResults();
    return;
  }
  if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) {
    refreshFxResults();
    return;
  }
  fxFetchInFlight = true;
  const btn = document.getElementById('btn-fx-refresh');
  if (btn) { btn.disabled = true; btn.textContent = 'Actualizando…'; }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 10000) : null;
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/EUR', {
      signal: controller ? controller.signal : undefined
    });
    const data = await resp.json();
    const ars = Number(data?.rates?.ARS); const usd = Number(data?.rates?.USD);
    if (!(ars > 0) || !(usd > 0)) throw new Error('sin tasas');
    const cur = loadFxState();
    saveFxState({ ...cur, arsRate: ars, usdRate: usd, rateDate: data.time_last_update_utc || new Date().toISOString(), source: 'open.er-api.com', manual: false, fetchedAt: Date.now(), lastAttemptAt: Date.now() });
    refreshFxResults();
  } catch (_) {
    const cur = loadFxState();
    saveFxState({ ...cur, lastAttemptAt: Date.now() });
    refreshFxResults();
    const meta = document.getElementById('fx-meta');
    if (meta && !(cur.arsRate > 0)) meta.textContent = 'No se pudo traer el tipo. Escribilo a mano abajo.';
    else if (meta) meta.textContent = `${fxMetaLabel(cur)} · no se pudo actualizar`;
  } finally {
    if (timeout) clearTimeout(timeout);
    fxFetchInFlight = false;
    const b = document.getElementById('btn-fx-refresh');
    if (b) { b.disabled = false; b.textContent = 'Actualizar tipo'; }
  }
}
function bindCurrencyConverter() {
  const amount = document.getElementById('fx-amount');
  if (!amount) return;
  amount.addEventListener('input', () => { const fx = loadFxState(); fx.amount = Math.max(0, Number(amount.value) || 0); saveFxState(fx); refreshFxResults(); });
  const bindRate = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const fx = loadFxState(); fx[key] = Math.max(0, Number(el.value) || 0);
      fx.manual = true; fx.rateDate = new Date().toISOString(); fx.source = 'manual'; fx.fetchedAt = Date.now(); fx.lastAttemptAt = Date.now();
      saveFxState(fx); refreshFxResults();
    });
  };
  bindRate('fx-rate-ars', 'arsRate'); bindRate('fx-rate-usd', 'usdRate');
  const btn = document.getElementById('btn-fx-refresh');
  if (btn) btn.onclick = () => fetchFxRates(true);
  fetchFxRates(false);
}

function renderResumenTab() {
  const container = document.getElementById('tab-resumen');
  if (!container) return;
  // v223: un repintado de Inicio no debe mover la página sola. Se
  // conserva la posición previa y se restaura tras el layout, salvo
  // que Julian haya tocado/desplazado en el medio.
  const prevHomeScrollY = window.scrollY || document.documentElement.scrollTop || 0;
  const homeWasRendered = Boolean(container.querySelector('.home-wrap'));
  const homeRenderStartedAt = Date.now();

  const data = computeHomeSummaryData();
  // v265: ritmo del mes, indicador visual independiente del presupuesto.
  const rhythmNow = new Date();
  const rhythmDaysTotal = new Date(rhythmNow.getFullYear(), rhythmNow.getMonth() + 1, 0).getDate();
  const rhythmDay = rhythmNow.getDate();
  const rhythmPct = Math.round((rhythmDay / rhythmDaysTotal) * 100);
  const rhythmMonthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(rhythmNow).toLocaleLowerCase('es-ES');
  const salaryMonthLabel = rhythmMonthLabel.charAt(0).toLocaleUpperCase('es-ES') + rhythmMonthLabel.slice(1);

  const isFreePositive = data.free >= 0;
  const freeTightThreshold = Math.max(50, Math.max(0, data.netIncome) * 0.05);
  const freeToneClass = data.free < -0.005 ? 'is-danger' : (data.free <= freeTightThreshold ? 'is-tight' : 'is-positive');
  const pctLabel = data.netIncome > 0
    ? `${formatPercent(data.usedPct)}% del ingreso`
    : 'Sin ingreso cargado';

  const hasIncome = data.netIncome > 0.005;
  const hasBudget = data.donutTotal > 0.005;
  const hasBars = data.barSeries.some(x => x.income > 0.005 || x.budget > 0.005);
  // Derive the home-card progress from the same normalized goals shown below.
  // This is a presentation-only aggregate; it does not change savings balances or totals.
  const savingsTargetTotal = data.goals.reduce((sum, item) => {
    const target = Math.max(0, Number(item.goal.targetAmount) || 0);
    return sum + (target > 0.005 ? target : 0);
  }, 0);
  const savingsTargetSaved = data.goals.reduce((sum, item) => {
    const target = Math.max(0, Number(item.goal.targetAmount) || 0);
    const saved = Math.max(0, Number(item.goal.currentAmount) || 0);
    return sum + (target > 0.005 ? Math.min(saved, target) : 0);
  }, 0);
  const savPct = savingsTargetTotal > 0
    ? clamp((savingsTargetSaved / savingsTargetTotal) * 100, 0, 100)
    : 0;

  const compareMax = Math.max(data.netIncome, data.budgeted, 1);
  const incomeComparePct = (data.netIncome / compareMax) * 100;
  const budgetComparePct = (data.budgeted / compareMax) * 100;
  const savTotalText = data.savingsSummaryWaiting ? 'Esperando resumen…' : formatEuro(data.savingsOverview.totalSaved);
  const paydayClosingText = data.nextPayday
    ? `Próximo cobro: ${data.nextPayday.diffDays === 0 ? 'hoy' : (data.nextPayday.diffDays === 1 ? 'mañana' : `el ${data.nextPayday.dateLabel}`)}.`
    : 'Aún no hay un próximo cobro marcado en el calendario.';
  const heroDetailText = !hasIncome && !hasBudget
    ? 'Carga tu sueldo y tu presupuesto planeado para ver cuánto te queda libre.'
    : `${isFreePositive ? `Te quedan ${formatEuro(data.free)} libres.` : `El presupuesto supera tus ingresos en ${formatEuro(Math.abs(data.free))}.`} ${paydayClosingText}`;

  const barFocusSeries = data.barSeries.find(item => item.isFocus) || data.barSeries[data.barSeries.length - 1] || null;
  const savExpanded = Boolean(uiPrefs.homeSavingsExpanded);
  const upExpanded = Boolean(uiPrefs.homeUpcomingExpanded);

  container.innerHTML = `
    <div class="home-wrap">
      <div class="home-head">
        <div class="home-greeting-row">
          ${(() => { const u = (typeof cloudState !== 'undefined' && cloudState.user) || {}; const name = String(u.displayName || u.name || '').trim().split(/\\s+/)[0]; const photo = u.photoURL || u.photoUrl || u.avatar || ''; const todayLabel = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date()); const month = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(new Date()); const status = data.free > 0.005 ? 'Tienes margen este mes' : (data.free < -0.005 ? 'El presupuesto supera tus ingresos' : 'Mes equilibrado'); const statusIcon = data.free < -0.005 ? '🔴' : (data.free <= freeTightThreshold ? '🟡' : '🟢'); const hour = new Date().getHours(); const greeting = hour >= 5 && hour < 12 ? 'Buenos días' : (hour >= 12 && hour < 20 ? 'Buenas tardes' : 'Buenas noches'); return `<span class="home-avatar">${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : `<span>${esc((name || 'T').charAt(0).toUpperCase())}</span>`}</span><span class="home-greeting-copy"><strong>${greeting}${name ? `, ${esc(name)}` : ''}</strong><small class="home-greeting-date">${esc(todayLabel)}</small><small class="home-greeting-status"><span class="home-greeting-status-icon" aria-hidden="true">${statusIcon}</span>${esc(status)}</small></span>`; })()}
        </div>
        <div class="home-head-title-row">
          <h1 class="home-title">Resumen del mes</h1>
          <span class="home-month-days-left">${Math.max(0, new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate() - new Date().getDate())} días restantes</span>
          ${(typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')) ? '<span class="subtle-meta-text">Solo ver</span>' : ''}
        </div>
        <div class="home-head-actions">
          <button type="button" class="btn btn-ghost" id="btn-home-customize">Personalizar</button>
          <button type="button" class="btn btn-tonal home-share-btn" id="btn-share-summary">
            <svg class="ico" style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span>Compartir</span>
          </button>
        </div>
      </div>
      <section class="home-month-rhythm" aria-label="Ritmo del mes: día ${rhythmDay} de ${rhythmDaysTotal}, ${rhythmPct}% transcurrido">
        <div class="home-month-rhythm-meta"><span><strong style="text-transform:none">Ritmo de ${esc(rhythmMonthLabel)}</strong><small>Día ${rhythmDay} de ${rhythmDaysTotal}</small></span><strong class="home-month-rhythm-pct tabular">${rhythmPct}%</strong></div>
        <div class="home-month-rhythm-track" role="img" aria-label="${rhythmPct}% del mes transcurrido"><span style="width:${rhythmPct}%"></span></div>
        <div class="home-month-rhythm-foot"><span>Mes iniciado</span><span>${rhythmDaysTotal - rhythmDay} días restantes</span></div>
      </section>
      ${buildHomeCalendarPreviewHtml()}
      ${buildCurrencyConverterHtml()}

      <!-- SINGLE PRIMARY HERO CARD -->
      <div class="home-hero-card primary-surface ${isFreePositive ? '' : 'is-alert'} home-reveal" data-home-widget="hero" style="--stagger:0">
        <div class="home-hero-top">
          <span class="home-hero-kicker">Te queda libre · ${esc(data.monthLabel)}</span>
          <div class="home-hero-top-actions">
            <button type="button" class="home-hero-link-btn home-salary-shortcut" data-home-jump="SUELDO">${esc(data.salaryProfileName || 'Sueldo')} ${HOME_ICONS.chevron}</button>
            <button type="button" class="home-hero-link-btn" data-home-jump="PRESUPUESTO">Presupuesto ${HOME_ICONS.chevron}</button>
          </div>
        </div>
        <div class="home-hero-main-row">
          <div class="home-hero-left">
            <div class="home-hero-value tabular ${freeToneClass}" data-countup="${data.free}" data-countup-signed="1">${formatSignedEuro(data.free)}</div>
            ${(hasIncome || hasBudget) ? `<div class="home-hero-formula tabular">${formatEuro(data.netIncome)} de ingreso − ${formatEuro(data.budgeted)} de presupuesto</div>` : ''}
            
            ${hasIncome ? `
                        <div class="home-budget-progress" aria-label="Presupuesto usado en ${esc(data.budgetProgressMonthLabel)}: ${formatPercent(data.usedPct)}% del ingreso neto">
                          <div class="home-budget-progress-meta"><span>Presupuesto usado · ${esc(data.budgetProgressMonthLabel)}</span><strong class="tabular">${formatPercent(data.usedPct)}%</strong></div>
                          <div class="home-budget-progress-track"><span class="${data.usedPct > 100 ? 'is-over' : ''}" style="width:${clamp(data.usedPct, 0, 100)}%"></span></div>
                        </div>
                      ` : ''}
            ${(!hasIncome && !hasBudget) ? `<div class="home-hero-meta">${esc(heroDetailText)}</div>` : ''}
          </div>
        </div>
        ${data.nextPayday ? `<p class="home-hero-payday">Próximo cobro · ${esc(data.nextPayday.dateLabel)} · ${data.nextPayday.diffDays <= 0 ? 'hoy' : data.nextPayday.diffDays === 1 ? 'mañana' : `en ${data.nextPayday.diffDays} días`}</p>` : ''}
      </div>

      ${buildFinancialHealthHtml(data)}
      ${buildInflationHtml()}
      ${buildVatHtml()}
      ${buildHomeQuickEditHtml()}

      <!-- TWO FLAT KPI ROWS (LEFT TITLE / RIGHT VALUE) -->
      <button type="button" class="home-debt-shortcut flat-section home-reveal" data-home-widget="debts" style="--stagger:2" data-home-jump="DEUDAS">
        <span class="home-debt-shortcut-icon">${HOME_ICONS.due}</span>
        <span class="home-debt-shortcut-main">
          <span class="home-debt-shortcut-title">Deudas</span>
          <span class="home-debt-shortcut-sub">${data.debtsSummaryWaiting ? 'Esperando el resumen compartido…' : (data.debtSummary.activeCount ? `${data.debtSummary.activeCount} activa${data.debtSummary.activeCount===1?'':'s'}` : 'Sin deudas activas')}</span>
        </span>
        <span class="home-debt-shortcut-right">
          <strong class="tabular">${data.debtsSummaryWaiting ? '—' : formatEuro(data.debtSummary.totalRemaining)}</strong>
          <small>${data.debtsSummaryWaiting ? 'solo total' : 'restante'}</small>
          ${data.debtsSummaryOnly ? '' : `<span class="home-debt-paid-mini" aria-label="${formatEuro(data.debtSummary.totalPaid)} pagadas de ${formatEuro(data.debtSummary.totalOriginal)}">
            <svg viewBox="0 0 24 24" role="img" aria-label="${formatPercent(data.debtSummary.globalPct || 0)}% pagado">
              <circle class="home-debt-paid-track" cx="12" cy="12" r="9"></circle>
              <circle class="home-debt-paid-fill" cx="12" cy="12" r="9" style="stroke-dasharray:56.55;stroke-dashoffset:${(56.55 * (1 - clamp(Number(data.debtSummary.globalPct) || 0, 0, 100) / 100)).toFixed(2)}"></circle>
            </svg>
            <small>${formatEuro(data.debtSummary.totalPaid)} pagadas · ${formatPercent(data.debtSummary.globalPct || 0)}%</small>
          </span>`}
          ${HOME_ICONS.chevron}
        </span>
      </button>
      ${data.latestPayslip && !data.netHistory.length ? `
        <button type="button" class="home-last-payslip-link flat-section" data-home-widget="chart-net-history" data-home-jump="NOMINAS" aria-label="Abrir Nóminas, última nómina ${esc(data.latestPayslip.label)} por ${formatEuro(data.latestPayslip.amount)}">
          <span class="home-last-payslip-icon">${HOME_ICONS.income}</span>
          <span class="home-last-payslip-copy"><strong>Última nómina</strong><small>${esc(data.latestPayslip.label)}</small></span>
          <strong class="home-last-payslip-amount tabular">${formatEuro(data.latestPayslip.amount)}</strong>
          ${HOME_ICONS.chevron}
        </button>
      ` : ""}
      ${buildHomeNetHistoryHtml(data.netHistory)}
      <!-- FLAT CHARTS SECTION -->
        <section class="home-card flat-section home-reveal" data-home-widget="chart-donut" style="--stagger:3">
          <div class="home-card-head">
            <div class="home-card-title-group">
              <h2 class="home-card-title"><span class="home-section-icon">${HOME_ICONS.budget}</span>Presupuesto por categoría</h2>
            </div>
            <button type="button" class="home-card-action" data-home-jump="PRESUPUESTO">Editar</button>
          </div>
          ${hasBudget ? `
            <div class="home-donut-layout is-single">
              ${buildHomeDonutChartSvg(data.slices, data.donutTotal)}
              <div class="home-donut-legend" aria-label="Seleccionar categoría del presupuesto">
                ${data.slices.map((s, idx) => `<button type="button" class="home-legend-row" data-donut-select="${idx}" aria-label="Ver ${esc(s.name)}: ${esc(formatEuro(s.amount))}, ${formatPercent(s.pct)} por ciento"><span class="home-legend-main"><i class="home-legend-dot" style="background:${s.color}"></i><span class="home-legend-name">${esc(s.name)}</span></span><span class="home-legend-meta"><strong class="home-legend-amt tabular">${formatEuro(s.amount)}</strong><span class="home-legend-pct tabular">${formatPercent(s.pct)}%</span></span></button>`).join('')}
              </div>
            </div>
          ` : `
            <div class="home-empty">
              <p class="home-empty-title">Sin presupuesto cargado</p>
              <button type="button" class="btn btn-tonal" data-home-jump="PRESUPUESTO">Ir a Presupuesto</button>
            </div>
          `}
        </section>

        <section class="home-card flat-section home-reveal" data-home-widget="chart-income-budget" style="--stagger:4">
          <div class="home-card-head">
            <div class="home-card-title-group">
              <h2 class="home-card-title"><span class="home-section-icon">${HOME_ICONS.balance}</span>Ingresos vs. presupuesto</h2>
            </div>
          </div>
          ${hasBars ? `
            <div class="home-bars-visible-legend" aria-label="Leyenda del gráfico">
              <div class="home-bars-visible-legend-item"><span class="home-bars-visible-dot is-income"></span><span>Ingresos netos</span></div>
              <div class="home-bars-visible-legend-item"><span class="home-bars-visible-dot is-budget"></span><span>Presupuesto</span></div>
            </div>
            ${buildHomeSixMonthBarsSvg(data.barSeries)}
            <p class="subtle-meta-text">${data.barSeries.length} ${data.barSeries.length === 1 ? 'mes' : 'meses'}${data.barSeries.some(x => x.isProjection) ? ' · barras claras = meses futuros, ingreso proyectado' : ''}</p>
          ` : `
            <div class="home-empty">
              <p class="home-empty-title">Aún no hay datos comparativos</p>
              <div class="home-empty-actions">
                <button type="button" class="btn btn-tonal" data-home-jump="SUELDO">Cargar Sueldo</button>
              </div>
            </div>
          `}
        </section>
      ${buildHomeChartCard('chart-free-months', 'Libre por mes', buildHomeFreeMonthsHtml(data.barSeries), 'Sin datos para comparar todavía')}
      ${buildHomeChartCard('chart-category-compare', 'Categorías: mes vs. anterior', buildHomeCategoryCompareHtml(data), 'Sin presupuesto cargado')}
      ${buildHomeChartCard('chart-savings-goals', 'Ahorro por meta', buildHomeSavingsGoalsChartHtml(data.goals), 'Sin metas con objetivo')}
      ${buildHomeChartCard('chart-debts-compare', 'Deudas: pagado vs. restante', buildHomeDebtsCompareHtml(data.debtList), 'Sin deudas cargadas')}
      ${buildHomeChartCard('chart-payslip-gross-net', 'Nóminas: bruto vs. neto', buildHomePayslipGrossNetHtml(data.payslipCompare), 'Sin nóminas guardadas')}
      ${buildHomeChartCard('chart-budget-months', 'Presupuesto por mes', buildHomeBudgetMiniBarsHtml(data.barSeries), 'Sin presupuesto cargado')}

      <!-- COLLAPSIBLE SAVINGS & UPCOMING SECTIONS (CLOSED BY DEFAULT) -->
        <section class="home-card flat-section home-reveal" data-home-widget="savings" style="--stagger:5">
          <div class="card-header collapsible ${savExpanded ? 'open' : ''}" id="toggle-home-savings" role="button" tabindex="0" aria-expanded="${savExpanded ? 'true' : 'false'}">
            <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
              <h2 class="home-card-title"><span class="home-section-icon">${HOME_ICONS.savings}</span>Progreso de ahorro</h2>
              <span class="subtle-meta-text tabular">${data.savingsCount ?? data.goals.length}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <span class="header-inline-total tabular">${savTotalText}</span>
              <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
            </div>
          </div>
          ${data.nearestSavingsGoal ? `
            <button type="button" class="home-nearest-savings" data-home-jump="AHORROS" aria-label="Abrir meta de ahorro más cercana">
              <span class="home-nearest-savings-copy">
                <strong><span class="home-nearest-savings-kicker">META DE AHORRO MÁS CERCANA</span><span class="home-nearest-savings-name">${esc(data.nearestSavingsGoal.goal.name || 'Objetivo')}</span></strong>
                <small>${String(data.nearestSavingsGoal.stats.etaLabel || '').toLocaleLowerCase('es').includes(formatEuro(data.nearestSavingsGoal.stats.remaining).toLocaleLowerCase('es')) ? data.nearestSavingsGoal.stats.etaLabel : (data.nearestSavingsGoal.stats.etaLabel + ' · faltan ' + formatEuro(data.nearestSavingsGoal.stats.remaining))}</small>
                <span class="home-nearest-savings-open">Abrir Ahorro →</span>
              </span>
              <span class="home-nearest-savings-ring" style="--progress-pct:${clamp(data.nearestSavingsGoal.stats.pct, 0, 100)}%" aria-label="Progreso ${formatPercent(data.nearestSavingsGoal.stats.pct)}%"><strong>${Math.round(clamp(data.nearestSavingsGoal.stats.pct, 0, 100))}%</strong></span>
            </button>
          ` : ''}
          <div class="accordion-body ${savExpanded ? '' : 'is-collapsed'}" id="home-savings-collapse">
            <div class="accordion-inner">
              <div class="home-collapse-content">
                ${data.savingsSummaryWaiting ? `
                  <div class="home-empty">
                    <p class="home-empty-title">Esperando el resumen de ahorro compartido…</p>
                    <p class="subtle-meta-text">El titular tiene que abrir la app una vez para publicarlo; después se actualiza en vivo.</p>
                  </div>
                ` : data.goals.length === 0 && data.savingsSummaryOnly ? `
                  <div class="home-empty">
                    <p class="home-empty-title">${data.savingsCount} meta${data.savingsCount === 1 ? '' : 's'} · ${formatEuro(data.savingsOverview.totalSaved)} ahorrados${data.savingsOverview.withTargetSum > 0 ? ` de ${formatEuro(data.savingsOverview.withTargetSum)}` : ''}</p>
                    <p class="subtle-meta-text">Solo total compartido; el detalle está en Ahorros.</p>
                  </div>
                ` : data.goals.length === 0 ? `
                  <div class="home-empty">
                    <p class="home-empty-title">Todavía no creaste objetivos</p>
                    <button type="button" class="btn btn-tonal" data-home-jump="AHORROS">Crear objetivo</button>
                  </div>
                ` : `
                  ${savingsTargetTotal > 0 ? `
                    <div class="home-sav-overall">
                      <div class="home-sav-overall-row">
                        <span>Avance global</span>
                        <strong class="tabular">${formatPercent(savPct)}%</strong>
                      </div>
                      <div class="home-progress-track">
                        <div class="home-progress-fill" style="width:${savPct.toFixed(1)}%"></div>
                      </div>
                    </div>
                  ` : ''}
                  <div class="home-goal-ring-strip" aria-label="Progreso de cada objetivo">
                    ${data.goals.filter(item => !data.nearestSavingsGoal || item.goal.id !== data.nearestSavingsGoal.goal.id).slice(0, 8).map(({ goal, stats }) => `
                      <button type="button" class="home-goal-ring-item" data-home-jump="AHORROS" title="${esc(goal.name || 'Objetivo')}: ${formatPercent(clamp(stats.pct, 0, 100))}%">
                        <span class="home-goal-mini-ring ${stats.pct >= 100 ? 'is-completed' : ''}" style="--progress-pct:${clamp(stats.pct, 0, 100)}%"><span>${formatPercent(clamp(stats.pct, 0, 100))}%</span></span>
                        <span class="home-goal-ring-name">${esc(goal.name || 'Objetivo')}</span>
                        <span class="home-goal-ring-saved tabular">${formatEuro(goal.currentAmount)}</span>
                      </button>
                    `).join('')}
                  </div>
                  <div style="display:flex;justify-content:flex-end;margin-top:0.5rem">
                    <button type="button" class="home-card-action" data-home-jump="AHORROS">Ver todo</button>
                  </div>
                `}
              </div>
            </div>
          </div>
        </section>

        <section class="home-card flat-section home-reveal home-upcoming-card" data-home-widget="upcoming" style="--stagger:6">
          <div class="card-header collapsible ${upExpanded ? 'open' : ''}" id="toggle-home-upcoming" role="button" tabindex="0" aria-expanded="${upExpanded ? 'true' : 'false'}">
            <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
              <h2 class="home-card-title"><span class="home-section-icon">${HOME_ICONS.due}</span>Próximos vencimientos</h2>
              <span class="subtle-meta-text tabular">${data.upcoming.length}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
            </div>
          </div>
          ${isHomeMosaicEnabled() && !upExpanded && data.upcoming.length ? `<button type="button" class="home-upcoming-next" data-home-jump="${esc(data.upcoming[0].source)}"><span><small>Próximo</small><strong>${esc(data.upcoming[0].title)}</strong></span><span class="home-upcoming-next-meta">${renderHomeDueDaysPill(data.upcoming[0].diffDays, data.upcoming[0].isDebt)}${data.upcoming[0].amount !== null ? `<strong class="tabular">${formatEuro(data.upcoming[0].amount)}</strong>` : ''}</span></button>` : ''}
          <div class="accordion-body ${upExpanded ? '' : 'is-collapsed'}" id="home-upcoming-collapse">
            <div class="accordion-inner">
              <div class="home-collapse-content">
                ${data.upcoming.length === 0 ? `
                  <div class="home-empty">
                    <p class="home-empty-title">Sin vencimientos cercanos</p>
                    <div class="home-empty-actions">
                      <button type="button" class="btn btn-tonal" data-home-jump="DEUDAS">Deudas</button>
                      <button type="button" class="btn btn-tonal" data-home-jump="CALENDARIO">Calendario</button>
                    </div>
                  </div>
                ` : `
                  <div class="home-due-list">
                    ${data.upcoming.map(item => `
                      <button type="button" class="home-due-row" data-home-jump="${esc(item.source)}">
                        <div class="home-due-info">
                          <span class="home-due-title">${esc(item.title)}</span>
                          <span class=\"home-due-sub ${item.diffDays <= 3 ? 'is-soon' : ''}\">${esc(String(item.subtitle).replace(/ · (En \d+ días|Hoy|Mañana)$/, ''))}</span>
                        </div>
                        <div class="home-due-right">
                          ${renderHomeDueDaysPill(item.diffDays, item.isDebt)}
                          ${item.amount !== null ? `<span class="home-due-amt tabular">${formatEuro(item.amount)}</span>` : `<span class="home-due-tag">Calendario</span>`}
                          ${HOME_ICONS.chevron}
                        </div>
                      </button>
                    `).join('')}
                  </div>
                `}
              </div>
            </div>
          </div>
        </section>
      <div class="home-empty home-widgets-empty hidden" id="home-widgets-empty">
        <p class="home-empty-title">Ocultaste todo el Inicio</p>
        <button type="button" class="btn btn-tonal" id="btn-home-customize-empty">Personalizar Inicio</button>
      </div>
    </div>
  `;

  // v152 · Orden y visibilidad de widgets según «Personalizar Inicio».
  const homeWrap = container.querySelector('.home-wrap');
  if (homeWrap) {
    homeWrap.classList.toggle('is-mosaic', isHomeMosaicEnabled());
    homeWrap.classList.toggle('is-square-widgets', isHomeMosaicEnabled());
    const order = getHomeWidgetOrder();
    const head = homeWrap.querySelector('.home-head');
    if (head) head.style.order = '-1';
    let visibleCount = 0;
    homeWrap.querySelectorAll('[data-home-widget]').forEach(el => {
      const key = el.dataset.homeWidget;
      const visible = isHomeWidgetVisible(key);
      el.style.order = String(order.indexOf(key));
      el.classList.toggle('home-custom-hidden', !visible);
      if (visible) visibleCount++;
    });
    enhanceHomeCleanWidgets(homeWrap);
    const emptyBox = document.getElementById('home-widgets-empty');
    if (emptyBox) {
      emptyBox.style.order = '99';
      emptyBox.classList.toggle('hidden', visibleCount > 0);
      const emptyBtn = document.getElementById('btn-home-customize-empty');
      if (emptyBtn) emptyBtn.onclick = openHomeCardsCustomizer;
    }
  }

  const homeCustomizeBtn=document.getElementById('btn-home-customize'); if(homeCustomizeBtn)homeCustomizeBtn.onclick=openHomeCardsCustomizer;
  bindCurrencyConverter();
  bindInflationWidget();
  bindVatWidget();
  bindHomeQuickEditWidget();
  const shareSumBtn = document.getElementById('btn-share-summary');
  if (shareSumBtn) {
    shareSumBtn.onclick = () => {
      if (typeof openShareSummaryModal === 'function') openShareSummaryModal();
    };
  }

  const bindHomeCollapse = (headId, bodyId, prefKey) => {
    const head = document.getElementById(headId);
    const body = document.getElementById(bodyId);
    if (!head || !body) return;
    const toggle = () => {
      const next = !Boolean(uiPrefs[prefKey]);
      uiPrefs[prefKey] = next;
      saveUiPrefs(true);
      head.classList.toggle('open', next);
      head.setAttribute('aria-expanded', next ? 'true' : 'false');
      body.classList.toggle('is-collapsed', !next);
    };
    head.onclick = toggle;
    head.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    };
  };
  bindHomeCollapse('toggle-home-savings', 'home-savings-collapse', 'homeSavingsExpanded');
  bindHomeCollapse('toggle-home-upcoming', 'home-upcoming-collapse', 'homeUpcomingExpanded');

  container.querySelectorAll('[data-home-jump]').forEach(btn => {
    btn.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      const target = btn.dataset.homeJump;
      if (target) switchTab(target);
    };
  });
  const lastPayslipShortcut = container.querySelector('.home-last-payslip-link[data-home-jump="NOMINAS"]');
  if (lastPayslipShortcut) {
    lastPayslipShortcut.style.pointerEvents = 'auto';
    lastPayslipShortcut.style.position = 'relative';
    lastPayslipShortcut.style.zIndex = '2';
    lastPayslipShortcut.onclick = event => {
      event.preventDefault();
      event.stopImmediatePropagation();
      switchTab('NOMINAS');
    };
  }

  // Interactive donut chart: selection shows in the center and legend only
  const donutCenterKicker = container.querySelector('#home-donut-center-kicker');
  const donutCenterValue = container.querySelector('#home-donut-center-value');
  const donutCenterPct = container.querySelector('#home-donut-center-pct');
  const donutDefaultTotal = donutCenterValue ? donutCenterValue.textContent : '';
  let activeDonutIdx = -1;
  const selectDonutIdx = idx => {
    const segs = container.querySelectorAll('.home-donut-seg');
    if (idx < 0 || idx === activeDonutIdx) {
      activeDonutIdx = -1;
      segs.forEach(s => s.classList.remove('is-active', 'is-muted'));
      if (donutCenterKicker) donutCenterKicker.textContent = 'PRESUPUESTO';
      if (donutCenterValue) donutCenterValue.textContent = donutDefaultTotal;
      if (donutCenterPct) donutCenterPct.textContent = 'Selecciona un tramo';
      document.querySelectorAll('[data-donut-select]').forEach(btn => {
        btn.classList.remove('is-active');
        btn.setAttribute('aria-pressed', 'false');
      });
      return;
    }
    const seg = container.querySelector(`.home-donut-seg[data-donut-idx="${idx}"]`);
    if (!seg) return;
    activeDonutIdx = idx;
    segs.forEach(s => {
      const match = Number(s.dataset.donutIdx) === idx;
      s.classList.toggle('is-active', match);
      s.classList.toggle('is-muted', !match);
    });
    if (donutCenterKicker) donutCenterKicker.textContent = seg.dataset.tipTitle;
    if (donutCenterValue) donutCenterValue.textContent = seg.dataset.tipVal;
    if (donutCenterPct) donutCenterPct.textContent = seg.dataset.tipPct;
    document.querySelectorAll('[data-donut-select]').forEach(btn => {
      btn.classList.toggle('is-active', Number(btn.dataset.donutSelect) === idx);
      btn.setAttribute('aria-pressed', Number(btn.dataset.donutSelect) === idx ? 'true' : 'false');
    });
  };
  if (homeDonutClickHandler) document.removeEventListener('click', homeDonutClickHandler, true);
  homeDonutClickHandler = e => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    const legendButton = target.closest('[data-donut-select]');
    if (legendButton) {
      const idx = Number(legendButton.dataset.donutSelect);
      if (Number.isInteger(idx)) {
        e.preventDefault();
        selectDonutIdx(idx);
      }
      return;
    }

    const svg = target.closest('.home-donut-svg');
    if (!svg || !container.contains(svg)) return;

    const directSegment = target.closest('.home-donut-hit, .home-donut-seg');
    if (directSegment && svg.contains(directSegment)) {
      selectDonutIdx(Number(directSegment.dataset.donutIdx));
      return;
    }

    // Some mobile browsers retarget taps on transparent SVG strokes to the SVG
    // itself. Resolve the slice from the tap's position on the ring in that case.
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((e.clientX - rect.left) / rect.width) * 180;
    const y = ((e.clientY - rect.top) / rect.height) * 180;
    const dx = x - 90;
    const dy = y - 90;
    const radius = Math.hypot(dx, dy);
    if (radius < 52 || radius > 103) return;

    const angle = ((Math.atan2(dy, dx) * 180 / Math.PI + 90) % 360 + 360) % 360;
    const total = Number(data.donutTotal) || 0;
    if (total <= 0) return;
    const targetAmount = angle / 360 * total;
    let accumulated = 0;
    for (let idx = 0; idx < data.slices.length; idx++) {
      accumulated += Math.max(0, Number(data.slices[idx].amount) || 0);
      if (targetAmount <= accumulated || idx === data.slices.length - 1) {
        selectDonutIdx(idx);
        return;
      }
    }
  };
  document.addEventListener('click', homeDonutClickHandler, true);

  // Interactive 6-month bar chart tooltips
  const barTip = document.getElementById('home-bar-tip');
  let activeBarIdx = -1;
  const selectBarIdx = idx => {
    const groups = container.querySelectorAll('.home-bar-group');
    if (idx < 0 || idx === activeBarIdx) {
      activeBarIdx = -1;
      groups.forEach(g => g.classList.remove('is-active', 'is-muted'));
      if (barTip) barTip.classList.add('hidden');
      return;
    }
    const grp = container.querySelector(`.home-bar-group[data-bar-idx="${idx}"]`);
    if (!grp || !barTip) return;
    activeBarIdx = idx;
    groups.forEach(g => {
      const match = Number(g.dataset.barIdx) === idx;
      g.classList.toggle('is-active', match);
      g.classList.toggle('is-muted', !match);
    });
    barTip.innerHTML = `<strong>${esc(grp.dataset.tipTitle)}</strong><span class="tabular is-inc">Ing: ${esc(grp.dataset.tipInc)}</span><span class="tabular is-bud">Pres: ${esc(grp.dataset.tipBud)}</span><span class="home-chart-tip-pct tabular">${esc(grp.dataset.tipPct)}</span>`;
    barTip.classList.remove('hidden');
  };
  container.querySelectorAll('.home-bar-group').forEach(grp => {
    grp.addEventListener('click', e => { e.stopPropagation(); selectBarIdx(Number(grp.dataset.barIdx)); });
    grp.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectBarIdx(Number(grp.dataset.barIdx)); } });
  });

  if (!document.body.classList.contains('app-lock-active') && !document.body.classList.contains('app-gated')) {
    playHomeEntrance(container);
  }
  if (homeWasRendered && prevHomeScrollY > 0) {
    const restoreHomeScroll = () => {
      if (homeLastUserScrollAt > homeRenderStartedAt) return;
      if (typeof uiPrefs !== 'undefined' && uiPrefs.activeTab !== 'RESUMEN') return;
      if (Math.abs((window.scrollY || 0) - prevHomeScrollY) > 1) {
        window.scrollTo({ top: prevHomeScrollY, left: 0, behavior: 'auto' });
      }
    };
    restoreHomeScroll();
    requestAnimationFrame(restoreHomeScroll);
    setTimeout(restoreHomeScroll, 140);
  }
}

// v187 · Salud financiera 0-100 (widget de Inicio, personalizable).
// Puntuación orientativa con datos ya cargados; no cambia ningún total.
function computeFinancialHealth(data) {
  const income = Math.max(0, Number(data.netIncome) || 0);
  const budgeted = Math.max(0, Number(data.budgeted) || 0);
  if (income <= 0.005 && budgeted <= 0.005) return null;
  const freePct = income > 0 ? (Number(data.free) || 0) / income : -1;
  const margin = clamp((freePct + 0.10) / 0.30, 0, 1) * 35;
  const usedPct = income > 0 ? Number(data.usedPct) || 0 : 110;
  const budgetScore = clamp((110 - usedPct) / 40, 0, 1) * 20;
  const debtRemaining = Math.max(0, Number(data.debtSummary?.totalRemaining) || 0);
  const debtRatio = income > 0 ? debtRemaining / (income * 12) : 1;
  const debtScore = clamp(1 - debtRatio, 0, 1) * 25;
  const saved = Math.max(0, Number(data.savingsOverview?.totalSaved) || 0);
  const emergencyTarget = Math.max(1, budgeted * 3);
  const savingsScore = clamp(saved / emergencyTarget, 0, 1) * 20;
  const parts = [
    { label:'Margen libre', points:margin, max:35 },
    { label:'Presupuesto', points:budgetScore, max:20 },
    { label:'Deudas', points:debtScore, max:25 },
    { label:'Ahorro (3 meses)', points:savingsScore, max:20 }
  ];
  const score = Math.round(parts.reduce((sum, p) => sum + p.points, 0));
  const label = score >= 80 ? 'Muy buena' : (score >= 65 ? 'Buena' : (score >= 50 ? 'Regular' : (score >= 35 ? 'Ajustada' : 'En riesgo')));
  return { score, label, parts };
}
function buildFinancialHealthHtml(data) {
  const health = computeFinancialHealth(data);
  if (!health) return `<section class="home-card flat-section home-reveal health-card" data-home-widget="health" aria-label="Salud financiera">
    <div class="home-card-head"><div class="home-card-title-group"><h2 class="home-card-title">Salud financiera</h2></div></div>
    <p class="health-empty">Carga tu sueldo y tu presupuesto para ver tu puntuación de 0 a 100.</p></section>`;
  const tone = health.score >= 65 ? 'is-good' : (health.score >= 50 ? 'is-mid' : 'is-low');
  return `<section class="home-card flat-section home-reveal health-card" data-home-widget="health" aria-label="Salud financiera: ${health.score} de 100, ${health.label}">
    <div class="health-main">
      <div class="health-score ${tone}" style="--health-pct:${health.score}%"><strong>${health.score}</strong><small>/100</small></div>
      <div class="health-copy"><h2 class="home-card-title">Salud financiera</h2><p>${health.label} · según tu margen, presupuesto, deudas y ahorro</p></div>
    </div>
    <div class="health-parts">${health.parts.map(p => `<div class="health-part"><span>${esc(p.label)}</span><span class="health-part-track"><i style="width:${clamp((p.points / p.max) * 100, 0, 100).toFixed(0)}%"></i></span><strong class="tabular">${Math.round(p.points)}/${p.max}</strong></div>`).join('')}</div>
  </section>`;
}



// v224/v225 · Tipos de IVA en España (widget de Inicio, personalizable).
// Los tipos principales se comprueban automáticamente una vez al día
// contra TEDB, la base de la Comisión Europea, a través de VATcomply
// (sin clave y con CORS; su servicio refresca TEDB a diario). Si la
// consulta falla o devuelve datos no válidos se conservan los últimos
// tipos conocidos. Los ejemplos son orientativos por categoría.
const VAT_STORAGE_KEY = 'economia-vat-es-v225';
const VAT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const VAT_RETRY_MS = 30 * 60 * 1000;
const VAT_CHECK_MS = 60 * 60 * 1000;
const VAT_DEFAULT_STATE = {
  standard: 21,
  reduced: [10],
  superReduced: 4,
  parking: null,
  fetchedAt: ''
};
let vatFetchInFlight = false;
let vatLastAttemptAt = 0;
let vatAutoRefreshBound = false;
function normalizeVatRate(value, min, max) {
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= min && rate <= max ? round2(rate) : null;
}
function normalizeVatState(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const standard = normalizeVatRate(raw.standard ?? raw.standard_rate, 15, 30);
  if (standard === null) return null;
  const reducedRaw = Array.isArray(raw.reduced) ? raw.reduced
    : (Array.isArray(raw.reduced_rates) ? raw.reduced_rates : []);
  const reduced = [...new Set(reducedRaw
    .map(value => normalizeVatRate(value, 0.01, standard - 0.01))
    .filter(value => value !== null))]
    .sort((a, b) => b - a);
  const superReduced = normalizeVatRate(raw.superReduced ?? raw.super_reduced_rate, 0.01, 4.99);
  const parking = normalizeVatRate(raw.parking ?? raw.parking_rate, 0.01, standard - 0.01);
  if (!reduced.length && superReduced === null) return null;
  return {
    standard,
    reduced: reduced.filter(value => value !== superReduced),
    superReduced,
    parking,
    fetchedAt: String(raw.fetchedAt || '')
  };
}
function loadVatState() {
  try {
    return normalizeVatState(JSON.parse(localStorage.getItem(VAT_STORAGE_KEY) || 'null'))
      || { ...VAT_DEFAULT_STATE, reduced: [...VAT_DEFAULT_STATE.reduced] };
  } catch (_) {
    return { ...VAT_DEFAULT_STATE, reduced: [...VAT_DEFAULT_STATE.reduced] };
  }
}
function saveVatState(state) {
  try { localStorage.setItem(VAT_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
}
function vatStateSignature(state) {
  if (!state) return '';
  return [state.standard, ...(state.reduced || []), state.superReduced, state.parking].join('|');
}
function formatVatRate(rate) {
  return `${Number.isInteger(rate) ? rate : formatPercent(rate)}%`;
}
function vatMetaText(state) {
  const fetched = state?.fetchedAt
    ? new Date(state.fetchedAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  return fetched
    ? `Península y Baleares · comprobado el ${fetched}. En Canarias se aplica el IGIC y en Ceuta y Melilla, el IPSI.`
    : 'Península y Baleares. En Canarias se aplica el IGIC y en Ceuta y Melilla, el IPSI.';
}
function buildVatHtml() {
  const state = loadVatState();
  const rates = [
    { rate:state.standard, name:'General', examples:'La mayoría de productos y servicios: ropa, electrónica, alcohol y tabaco.' },
    ...state.reduced.map((rate, index) => ({
      rate,
      name:index === 0 ? 'Reducido' : 'Reducido adicional',
      examples:index === 0
        ? 'Alimentación en general, hostelería, transporte de viajeros y vivienda nueva.'
        : 'Bienes y servicios incluidos expresamente en este tipo reducido.'
    })),
    ...(state.superReduced !== null ? [{
      rate:state.superReduced,
      name:'Superreducido',
      examples:'Pan, leche, huevos, fruta, verdura, aceite de oliva, libros y medicamentos.'
    }] : []),
    ...(state.parking !== null ? [{
      rate:state.parking,
      name:'Especial',
      examples:'Casos concretos previstos expresamente para este tipo.'
    }] : []),
    { rate:0, name:'Cero', examples:'Casos concretos, como ciertos donativos de bienes a entidades sin fines lucrativos.' }
  ];
  return `<section class="home-card flat-section home-reveal vat-card" data-home-widget="vat" aria-label="Tipos de IVA en España">
    <div class="vat-head"><div><h2 class="home-card-title">Tipos de IVA en España</h2>
    <p id="vat-meta">${esc(vatMetaText(state))}</p></div>
    <button type="button" class="btn btn-ghost vat-refresh" id="btn-vat-refresh">Actualizar</button></div>
    <div class="vat-rates">${rates.map(item => `<div class="vat-rate">
      <strong class="tabular">${formatVatRate(item.rate)}</strong>
      <div><h3>${item.name}</h3><p>${item.examples}</p></div>
    </div>`).join('')}</div>
    <p class="vat-note">Además, algunas operaciones están exentas de IVA, como ciertos servicios sanitarios y educativos o el alquiler de vivienda habitual. Los tipos se comprueban solos una vez al día en TEDB, la base de la Comisión Europea.</p>
  </section>`;
}
async function fetchVatRates(force) {
  if (vatFetchInFlight) return;
  const cached = loadVatState();
  const fetchedMs = cached.fetchedAt ? new Date(cached.fetchedAt).getTime() : NaN;
  const stale = !Number.isFinite(fetchedMs) || (Date.now() - fetchedMs > VAT_CACHE_TTL_MS);
  if (!force && cached.fetchedAt && !stale) return;
  if (!force && vatLastAttemptAt && Date.now() - vatLastAttemptAt < VAT_RETRY_MS) return;
  vatLastAttemptAt = Date.now();
  vatFetchInFlight = true;
  const btn = document.getElementById('btn-vat-refresh');
  if (btn) { btn.disabled = true; btn.textContent = 'Actualizando…'; }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 10000) : null;
  try {
    const resp = await fetch('https://api.vatcomply.com/vat_rates?country_code=ES', {
      signal: controller ? controller.signal : undefined,
      cache: 'no-store'
    });
    if (!resp.ok) throw new Error('VAT ' + resp.status);
    const payload = await resp.json();
    const row = Array.isArray(payload)
      ? payload.find(item => String(item?.country_code || '').toUpperCase() === 'ES')
      : payload;
    const next = normalizeVatState({ ...row, fetchedAt:new Date().toISOString() });
    if (!next) throw new Error('VAT datos no válidos');
    const unchanged = vatStateSignature(cached) === vatStateSignature(next);
    saveVatState(next);
    const card = document.querySelector('[data-home-widget="vat"]');
    if (card && unchanged) {
      const meta = document.getElementById('vat-meta');
      if (meta) meta.textContent = vatMetaText(next);
      const freshBtn = document.getElementById('btn-vat-refresh');
      if (freshBtn) { freshBtn.disabled = false; freshBtn.textContent = 'Actualizar'; }
    } else if (card) {
      const order = card.style.order;
      const hidden = card.classList.contains('home-custom-hidden');
      card.outerHTML = buildVatHtml();
      const fresh = document.querySelector('[data-home-widget="vat"]');
      let freshWidget = fresh; if (fresh) { fresh.style.order = order; fresh.classList.toggle('home-custom-hidden', hidden); if (isHomeMosaicEnabled()) freshWidget = enhanceHomeCleanWidget(fresh); }
      bindVatWidget(true);
    }
  } catch (_) {
    const meta = document.getElementById('vat-meta');
    if (meta && !loadVatState().fetchedAt) {
      meta.textContent = 'Península y Baleares · no se pudo comprobar ahora; se muestran los últimos tipos conocidos.';
    }
    const freshBtn = document.getElementById('btn-vat-refresh');
    if (freshBtn) { freshBtn.disabled = false; freshBtn.textContent = 'Actualizar'; }
  } finally {
    if (timeout) clearTimeout(timeout);
    vatFetchInFlight = false;
  }
}
function maybeRefreshVat() {
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  const card = document.querySelector('[data-home-widget="vat"]');
  if (!card || card.classList.contains('home-custom-hidden')) return;
  if (!isHomeWidgetVisible('vat')) return;
  fetchVatRates(false);
}
function bindVatWidget(skipFetch) {
  const btn = document.getElementById('btn-vat-refresh');
  if (btn) btn.onclick = () => fetchVatRates(true);
  if (!vatAutoRefreshBound) {
    vatAutoRefreshBound = true;
    document.addEventListener('visibilitychange', maybeRefreshVat);
    window.addEventListener('focus', maybeRefreshVat);
    window.addEventListener('online', maybeRefreshVat);
    setInterval(maybeRefreshVat, VAT_CHECK_MS);
  }
  if (!skipFetch) maybeRefreshVat();
}

// v193 · Inflación en España (widget de Inicio, personalizable).
// Último dato oficial mensual del IPC (INE, API pública sin clave), con
// Eurostat como respaldo si el INE no responde. Caché corta de 1 h y
// refresco al abrir Inicio, al volver a la app y cada 15 min con la app
// visible: apenas el INE publica el mes nuevo, la tarjeta lo toma sola.
// El IPC es mensual, así que «en tiempo real» = último dato publicado.
// OJO: la serie IPC251856 (base 2021) terminó en diciembre de 2025; la
// vigente es IPC290750 (base 2025). Usar la vieja mostraba 2025 en 2026.
const INFLATION_STORAGE_KEY = 'economia-inflation-es-v193';
const INFLATION_CACHE_TTL_MS = 60 * 60 * 1000;
const INFLATION_RETRY_MS = 5 * 60 * 1000;
const INFLATION_CHECK_MS = 15 * 60 * 1000;
let inflationFetchInFlight = false;
let inflationLastAttemptAt = 0;
let inflationSelectedPeriod = null;
let inflationAutoRefreshBound = false;
function loadInflationState() {
  try {
    const raw = JSON.parse(localStorage.getItem(INFLATION_STORAGE_KEY) || 'null');
    if (!raw || !Number.isFinite(Number(raw.annual))) return null;
    return {
      annual: Number(raw.annual),
      previous: Number.isFinite(Number(raw.previous)) ? Number(raw.previous) : null,
      periodLabel: String(raw.periodLabel || ''),
      series: Array.isArray(raw.series) ? raw.series.filter(x => x && Number.isFinite(Number(x.value))).slice(-12)
        .map(normalizeInflationSeriesItem) : [],
      source: String(raw.source || 'INE'),
      fetchedAt: String(raw.fetchedAt || '')
    };
  } catch (_) { return null; }
}
function saveInflationState(state) {
  try { localStorage.setItem(INFLATION_STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
}
function inflationMonthLabel(year, month) {
  const d = new Date(Number(year), Number(month) - 1, 1);
  return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
}
function inflationShortMonth(year, month) {
  const d = new Date(Number(year), Number(month) - 1, 1);
  const mon = d.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '');
  return `${mon} ${String(Number(year)).slice(-2)}`;
}
function inflationPeriodKey(year, month) { return Number(year) * 100 + Number(month); }
function normalizeInflationSeriesItem(x) {
  let year = Number(x.year ?? x.Anyo);
  let month = Number(x.month ?? x.FK_Periodo);
  const label = String(x.label || '');
  if (!(year > 0 && month >= 1 && month <= 12)) {
    // Caché vieja (v191/v193): solo guardaba «nov 26». Se recupera el
    // período de la etiqueta para poder mostrar mes y año al tocar.
    const m = label.trim().toLowerCase().match(/^([a-záéíóúñ]+)\.?\s+(\d{2}|\d{4})$/);
    const months = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12 };
    if (m && months[m[1]]) {
      month = months[m[1]];
      year = m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2]);
    }
  }
  const valid = year > 0 && month >= 1 && month <= 12;
  return {
    year: valid ? year : null,
    month: valid ? month : null,
    label: label || (valid ? inflationShortMonth(year, month) : ''),
    periodLabel: String(x.periodLabel || (valid ? inflationMonthLabel(year, month) : label)),
    value: Number(x.value)
  };
}
function inflationSeriesItem(year, month, value) {
  return normalizeInflationSeriesItem({ year: Number(year), month: Number(month), value: Number(value) });
}
function inflationSelectedIndex(series) {
  if (!series.length) return -1;
  const idx = series.findIndex(x => x.year && inflationPeriodKey(x.year, x.month) === inflationSelectedPeriod);
  return idx >= 0 ? idx : series.length - 1;
}
function inflationDetailHtml(st, idx) {
  const item = st?.series?.[idx];
  if (!item) return '';
  const period = item.periodLabel ? item.periodLabel.charAt(0).toUpperCase() + item.periodLabel.slice(1) : item.label;
  const prev = idx > 0 ? st.series[idx - 1] : null;
  const diff = prev ? round2(item.value - prev.value) : null;
  const diffLabel = diff === null ? '' : (Math.abs(diff) < 0.005
    ? ' · igual que el mes anterior'
    : ` · ${diff > 0 ? '▲' : '▼'} ${formatPercent(Math.abs(diff))} puntos vs. mes anterior`);
  return `<strong>${esc(period)}</strong> · inflación anual <strong class="tabular">${formatPercent(item.value)}%</strong>${esc(diffLabel)}`;
}
function inflationMetaText(st) {
  const fetched = st.fetchedAt ? new Date(st.fetchedAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '';
  return `Último dato oficial · ${st.periodLabel}${fetched ? ` · consultado el ${fetched}` : ''}`;
}
function inflationStateSignature(st) {
  if (!st) return '';
  return [st.annual, st.previous, st.periodLabel, st.source,
    st.series.map(x => `${x.year || ''}-${x.month || ''}:${x.value}`).join('|')].join('::');
}
function inflationIsStale(year, month) {
  // El IPC definitivo llega a mitad del mes siguiente: a 25 de diciembre
  // lo último es noviembre. Si el último período tiene más de 3 meses,
  // la serie quedó congelada (p. ej. cambio de base) y no hay que usarla.
  const now = new Date();
  const months = (now.getFullYear() - Number(year)) * 12 + (now.getMonth() + 1 - Number(month));
  return months > 3;
}
async function fetchInflationFromIne() {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 10000) : null;
  let data;
  try {
    const resp = await fetch('https://servicios.ine.es/wstempus/js/ES/DATOS_SERIE/IPC290750?nult=13', {
      signal: controller ? controller.signal : undefined
    });
    if (!resp.ok) throw new Error('INE ' + resp.status);
    data = await resp.json();
  } finally {
    if (timeout) clearTimeout(timeout);
  }
  const rows = (Array.isArray(data?.Data) ? data.Data : [])
    .filter(x => Number.isFinite(Number(x.Valor)) && Number(x.Anyo) > 0 && Number(x.FK_Periodo) >= 1 && Number(x.FK_Periodo) <= 12)
    .sort((a, b) => (Number(a.Anyo) * 100 + Number(a.FK_Periodo)) - (Number(b.Anyo) * 100 + Number(b.FK_Periodo)));
  if (!rows.length) throw new Error('INE sin datos');
  const last = rows[rows.length - 1];
  if (inflationIsStale(last.Anyo, last.FK_Periodo)) throw new Error('INE serie desactualizada');
  const prev = rows.length > 1 ? rows[rows.length - 2] : null;
  return {
    annual: Number(last.Valor),
    previous: prev ? Number(prev.Valor) : null,
    periodLabel: inflationMonthLabel(last.Anyo, last.FK_Periodo),
    series: rows.slice(-12).map(x => inflationSeriesItem(x.Anyo, x.FK_Periodo, x.Valor)),
    source: 'INE · IPC general (base 2025), variación anual',
    fetchedAt: new Date().toISOString()
  };
}
async function fetchInflationFromEurostat() {
  const since = new Date(); since.setMonth(since.getMonth() - 14);
  const sinceKey = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}`;
  const url = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_manr'
    + `?format=JSON&lang=ES&geo=ES&coicop=CP00&unit=RCH_A&sinceTimePeriod=${sinceKey}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 10000) : null;
  let data;
  try {
    const resp = await fetch(url, {
      signal: controller ? controller.signal : undefined
    });
    if (!resp.ok) throw new Error('Eurostat ' + resp.status);
    data = await resp.json();
  } finally {
    if (timeout) clearTimeout(timeout);
  }
  const index = data?.dimension?.time?.category?.index || {};
  const values = data?.value || {};
  const rows = Object.keys(index).sort()
    .map(key => ({ key, value: Number(values[String(index[key])]) }))
    .filter(x => Number.isFinite(x.value));
  if (!rows.length) throw new Error('Eurostat sin datos');
  const last = rows[rows.length - 1];
  const prev = rows.length > 1 ? rows[rows.length - 2] : null;
  const [y, m] = last.key.split('-').map(Number);
  if (inflationIsStale(y, m)) throw new Error('Eurostat serie desactualizada');
  return {
    annual: last.value,
    previous: prev ? prev.value : null,
    periodLabel: inflationMonthLabel(y, m),
    series: rows.slice(-12).map(x => {
      const [yy, mm] = x.key.split('-').map(Number);
      return inflationSeriesItem(yy, mm, x.value);
    }),
    source: 'Eurostat · IPCA España, variación anual',
    fetchedAt: new Date().toISOString()
  };
}
function buildInflationHtml() {
  const st = loadInflationState();
  if (!st) return `<section class="home-card flat-section home-reveal inflation-card" data-home-widget="inflation" aria-label="Inflación en España">
    <div class="inflation-head"><div><h2 class="home-card-title">Inflación en España</h2><p id="inflation-meta">Trayendo el último IPC oficial…</p></div>
    <button type="button" class="btn btn-ghost inflation-refresh" id="btn-inflation-refresh">Actualizar</button></div>
    <div class="inflation-main"><strong class="tabular" id="inflation-value">—</strong><span>IPC anual</span></div></section>`;
  const diff = st.previous === null ? null : round2(st.annual - st.previous);
  const diffLabel = diff === null ? '' : (Math.abs(diff) < 0.005
    ? 'igual que el mes anterior'
    : `${diff > 0 ? '▲' : '▼'} ${formatPercent(Math.abs(diff))} puntos vs. mes anterior`);
  const max = Math.max(...st.series.map(x => Math.abs(x.value)), 0.1);
  const selectedIdx = inflationSelectedIndex(st.series);
  const bars = st.series.map((x, i) => {
    const periodKey = x.year ? inflationPeriodKey(x.year, x.month) : i;
    const selected = i === selectedIdx;
    return `<button type="button" class="inflation-bar${selected ? ' is-selected' : ''}" data-inflation-period="${periodKey}" aria-pressed="${selected ? 'true' : 'false'}" aria-label="${esc(x.periodLabel || x.label)}: inflación anual ${formatPercent(x.value)} por ciento" title="${esc(x.periodLabel || x.label)}: ${formatPercent(x.value)}%">
      <i style="height:${Math.max(8, Math.abs(x.value) / max * 100).toFixed(0)}%"></i><small>${esc(x.label)}</small></button>`;
  }).join('');
  return `<section class="home-card flat-section home-reveal inflation-card" data-home-widget="inflation" aria-label="Inflación en España: IPC anual ${formatPercent(st.annual)} por ciento, ${esc(st.periodLabel)}">
    <div class="inflation-head"><div><h2 class="home-card-title">Inflación en España</h2>
    <p id="inflation-meta">${esc(inflationMetaText(st))}</p></div>
    <button type="button" class="btn btn-ghost inflation-refresh" id="btn-inflation-refresh">Actualizar</button></div>
    <div class="inflation-main"><strong class="tabular" id="inflation-value">${formatPercent(st.annual)}%</strong>
    <span>IPC anual${diffLabel ? ` · ${esc(diffLabel)}` : ''}</span></div>
    ${bars ? `<div class="inflation-bars" role="group" aria-label="IPC anual de los últimos 12 meses, tocá un mes para ver su dato">${bars}</div>
    <p class="inflation-detail" id="inflation-detail" aria-live="polite">${inflationDetailHtml(st, selectedIdx)}</p>` : ''}
    <p class="inflation-source">${esc(st.source)}. Tocá una barra para ver cada mes. El IPC se publica una vez al mes y la tarjeta se actualiza sola al salir el dato nuevo.</p>
  </section>`;
}
async function fetchInflation(force) {
  if (inflationFetchInFlight) return;
  const cached = loadInflationState();
  const fetchedMs = cached?.fetchedAt ? new Date(cached.fetchedAt).getTime() : NaN;
  const stale = !Number.isFinite(fetchedMs) || (Date.now() - fetchedMs > INFLATION_CACHE_TTL_MS);
  if (!force && cached && !stale) return;
  // Sin red no se reintenta en cada render: espera corta entre intentos.
  if (!force && inflationLastAttemptAt && Date.now() - inflationLastAttemptAt < INFLATION_RETRY_MS) return;
  inflationLastAttemptAt = Date.now();
  inflationFetchInFlight = true;
  const btn = document.getElementById('btn-inflation-refresh');
  if (btn) { btn.disabled = true; btn.textContent = 'Actualizando…'; }
  try {
    let next;
    try { next = await fetchInflationFromIne(); }
    catch (_) { next = await fetchInflationFromEurostat(); }
    const unchanged = inflationStateSignature(cached) === inflationStateSignature(next);
    saveInflationState(next);
    const card = document.querySelector('[data-home-widget="inflation"]');
    if (card && unchanged) {
      // Mismo dato: no se repinta la tarjeta, así no se pierde el mes
      // tocado ni salta la pantalla; solo se refresca la fecha consultada.
      const meta = document.getElementById('inflation-meta');
      if (meta) meta.textContent = inflationMetaText(next);
      const b = document.getElementById('btn-inflation-refresh');
      if (b) { b.disabled = false; b.textContent = 'Actualizar'; }
    } else if (card) {
      const order = card.style.order;
      const hidden = card.classList.contains('home-custom-hidden');
      card.outerHTML = buildInflationHtml();
      const fresh = document.querySelector('[data-home-widget="inflation"]');
      let freshWidget = fresh; if (fresh) { fresh.style.order = order; fresh.classList.toggle('home-custom-hidden', hidden); if (isHomeMosaicEnabled()) freshWidget = enhanceHomeCleanWidget(fresh); }
      bindInflationWidget(true);
    }
  } catch (_) {
    const meta = document.getElementById('inflation-meta');
    if (meta && !loadInflationState()) meta.textContent = 'No se pudo traer el IPC ahora. Probá Actualizar en un rato.';
    const b = document.getElementById('btn-inflation-refresh');
    if (b) { b.disabled = false; b.textContent = 'Actualizar'; }
  } finally { inflationFetchInFlight = false; }
}
function maybeRefreshInflation() {
  if (document.visibilityState && document.visibilityState !== 'visible') return;
  const card = document.querySelector('[data-home-widget="inflation"]');
  if (!card || card.classList.contains('home-custom-hidden')) return;
  if (!isHomeWidgetVisible('inflation')) return;
  fetchInflation(false);
}
function bindInflationWidget(skipFetch) {
  const btn = document.getElementById('btn-inflation-refresh');
  if (btn) btn.onclick = () => fetchInflation(true);
  document.querySelectorAll('.inflation-bar[data-inflation-period]').forEach(bar => {
    bar.onclick = () => {
      const st = loadInflationState();
      if (!st) return;
      const period = Number(bar.dataset.inflationPeriod);
      const idx = st.series.findIndex((x, i) => (x.year ? inflationPeriodKey(x.year, x.month) : i) === period);
      if (idx < 0) return;
      inflationSelectedPeriod = st.series[idx].year
        ? inflationPeriodKey(st.series[idx].year, st.series[idx].month) : null;
      document.querySelectorAll('.inflation-bar[data-inflation-period]').forEach((other, i) => {
        const selected = i === idx;
        other.classList.toggle('is-selected', selected);
        other.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      const detail = document.getElementById('inflation-detail');
      if (detail) detail.innerHTML = inflationDetailHtml(st, idx);
    };
  });
  if (!inflationAutoRefreshBound) {
    inflationAutoRefreshBound = true;
    // Al volver a la app, recuperar conexión o pasar el chequeo periódico,
    // si la caché corta venció se busca el dato nuevo sin tocar nada.
    document.addEventListener('visibilitychange', maybeRefreshInflation);
    window.addEventListener('focus', maybeRefreshInflation);
    window.addEventListener('online', maybeRefreshInflation);
    setInterval(maybeRefreshInflation, INFLATION_CHECK_MS);
  }
  if (!skipFetch) maybeRefreshInflation();
}

// v222 · Estado visual del desplegable: un snapshot/repintado de Inicio
// no debe cerrarlo ni mover la página mientras Julian lo está usando.
let homeQuickEditListOpen = false;
let homeQuickEditListScrollTop = 0;

// v192 · Acceso rápido editable (widget de Inicio, personalizable).
// Solo guarda una REFERENCIA al ítem elegido (fuente + ids) por alcance;
// el valor vive únicamente en Sueldo/Presupuesto y se edita en origen,
// sin duplicar datos. En hogar solo-ver o con nivel «solo total» la
// tarjeta no edita ni permite elegir sobre la vista filtrada.
function normalizeHomeQuickEditConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw.source === 'salary' || raw.source === 'budget' ? raw.source : '';
  const kind = ['earning', 'deduction', 'category'].includes(raw.kind) ? raw.kind : '';
  const itemId = String(raw.itemId || '').slice(0, 80);
  const subId = String(raw.subId || '').slice(0, 80);
  // v195: qué sueldo cargado (principal o cualquiera de los guardados).
  // Sin id = sueldo principal, como en las elecciones anteriores a v195.
  const salaryProfileId = source === 'salary' ? String(raw.salaryProfileId || '').slice(0, 80) : '';
  if (!source || !kind || !itemId) return null;
  if (source === 'salary' && kind === 'category') return null;
  if (source === 'budget' && kind !== 'category') return null;
  if (kind === 'deduction' && subId) return null;
  return { source, kind, itemId, subId, salaryProfileId };
}
// v196: ítems viejos o creados por IA pueden no tener id; sin id la
// opción era imposible de elegir (normalize la rechazaba en silencio).
// Se usa un id posicional estable como en el resto de la app
// (earn_0, cat_0…) y al resolver se acepta ese respaldo solo si el
// ítem en esa posición sigue sin id propio.
function homeQuickEditItemId(item, idx, prefix) {
  const id = String(item?.id || '');
  return id || `${prefix}_${idx}`;
}
function homeQuickEditFind(list, id, prefix) {
  const arr = Array.isArray(list) ? list : [];
  const exact = arr.find(x => x && String(x.id || '') === id && id);
  if (exact) return exact;
  const m = new RegExp(`^${prefix}_(\\d+)$`).exec(String(id || ''));
  if (!m) return null;
  const candidate = arr[Number(m[1])];
  return candidate && !String(candidate.id || '') ? candidate : null;
}
function homeQuickEditScopeKey() {
  const uid = cloudState?.user?.uid || (guestSessionActive ? 'guest' : 'anon');
  const membership = typeof getMembershipHouseholdCode === 'function' ? getMembershipHouseholdCode() : '';
  const own = typeof isOwnDataView === 'function' && isOwnDataView();
  // Propio e individual comparten alcance; lo compartido va por hogar.
  // Así un id repetido (cat_0, earn_0…) nunca edita el ítem equivocado
  // al cambiar entre Propio y Compartido.
  return membership && !own ? `hh:${membership}` : `own:${uid}`;
}
function getHomeQuickEditConfig() {
  const map = uiPrefs.homeQuickEditByScope;
  if (!map || typeof map !== 'object') return null;
  return normalizeHomeQuickEditConfig(map[homeQuickEditScopeKey()]);
}
function setHomeQuickEditConfig(config) {
  if (!uiPrefs.homeQuickEditByScope || typeof uiPrefs.homeQuickEditByScope !== 'object') {
    uiPrefs.homeQuickEditByScope = {};
  }
  const key = homeQuickEditScopeKey();
  const clean = normalizeHomeQuickEditConfig(config);
  if (clean) uiPrefs.homeQuickEditByScope[key] = clean;
  else delete uiPrefs.homeQuickEditByScope[key];
  // Acotar alcances guardados (cuenta/hogares viejos).
  const keys = Object.keys(uiPrefs.homeQuickEditByScope);
  if (keys.length > 12) {
    keys.filter(k => k !== key).slice(0, keys.length - 12)
      .forEach(k => { delete uiPrefs.homeQuickEditByScope[k]; });
  }
  saveUiPrefs();
}
function homeQuickEditReadOnly() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
}
function homeQuickEditSalaryProfiles() {
  // Todos los sueldos cargados: el principal (vive en financeState) y
  // cada sueldo guardado/borrador de salaryProfiles, con su nombre.
  let profiles = [];
  try {
    profiles = typeof getSalaryProfilesList === 'function'
      ? getSalaryProfilesList()
      : (Array.isArray(salaryProfiles) ? salaryProfiles : []);
  } catch (_) { profiles = Array.isArray(salaryProfiles) ? salaryProfiles : []; }
  profiles = (Array.isArray(profiles) ? profiles : []).filter(Boolean);
  if (!profiles.length) {
    profiles = [{ id: '', name: 'Sueldo actual', isPrimary: true,
      baremoGeneral: financeState?.baremoGeneral,
      earnings: financeState?.earnings, deductions: financeState?.deductions }];
  }
  return profiles.map(profile => ({
    id: String(profile.id || ''),
    name: String(profile.name || 'Sueldo'),
    isPrimary: Boolean(profile.isPrimary),
    baremoGeneral: profile.isPrimary ? financeState?.baremoGeneral : profile.baremoGeneral,
    // El principal se lee de financeState (siempre fresco); el resto,
    // de su propio perfil guardado.
    earnings: profile.isPrimary ? financeState?.earnings : profile.earnings,
    deductions: profile.isPrimary ? financeState?.deductions : profile.deductions,
    profile
  }));
}
function homeQuickEditOptionGroups() {
  const monthLabel = String(financeState?.months?.[getBudgetFocusMonthIndex()] || 'Mes actual');
  const groups = [];
  // v195: un grupo de devengos y otro de deducciones por CADA sueldo
  // cargado, no solo el principal.
  homeQuickEditSalaryProfiles().forEach(salary => {
    const salaryLabel = salary.isPrimary ? `${salary.name} (actual)` : salary.name;
    const earningOptions = [];
    (Array.isArray(salary.earnings) ? salary.earnings : []).forEach((earn, earnIdx) => {
      if (!earn) return;
      const parentName = String(earn.name || 'Devengo');
      const earnId = homeQuickEditItemId(earn, earnIdx, 'earn');
      earningOptions.push({
        config: { source: 'salary', kind: 'earning', itemId: earnId, subId: '', salaryProfileId: salary.id },
        label: parentName
      });
      (Array.isArray(earn.subItems) ? earn.subItems : []).forEach((sub, subIdx) => {
        if (!sub) return;
        earningOptions.push({
          config: { source: 'salary', kind: 'earning', itemId: earnId, subId: homeQuickEditItemId(sub, subIdx, 'sub'), salaryProfileId: salary.id },
          label: `${parentName} › ${String(sub.name || 'Subítem')}`
        });
      });
    });
    const deductionOptions = (Array.isArray(salary.deductions) ? salary.deductions : [])
      .map((ded, dedIdx) => ded ? { ded, dedIdx } : null)
      .filter(Boolean)
      .map(({ ded, dedIdx }) => ({
        config: { source: 'salary', kind: 'deduction', itemId: homeQuickEditItemId(ded, dedIdx, 'ded'), subId: '', salaryProfileId: salary.id },
        label: String(ded.name || 'Deducción')
      }));
    if (earningOptions.length) groups.push({ label: `${salaryLabel} · Devengos`, options: earningOptions });
    if (deductionOptions.length) groups.push({ label: `${salaryLabel} · Deducciones`, options: deductionOptions });
  });
  const budgetOptions = [];
  (Array.isArray(financeState?.categories) ? financeState.categories : []).forEach((cat, catIdx) => {
    if (!cat) return;
    const parentName = String(cat.name || 'Concepto');
    const catId = homeQuickEditItemId(cat, catIdx, 'cat');
    budgetOptions.push({
      config: { source: 'budget', kind: 'category', itemId: catId, subId: '', salaryProfileId: '' },
      label: parentName
    });
    (Array.isArray(cat.subItems) ? cat.subItems : []).forEach((sub, subIdx) => {
      if (!sub) return;
      budgetOptions.push({
        config: { source: 'budget', kind: 'category', itemId: catId, subId: homeQuickEditItemId(sub, subIdx, 'sub'), salaryProfileId: '' },
        label: `${parentName} › ${String(sub.name || 'Subítem')}`
      });
    });
  });
  if (budgetOptions.length) groups.push({ label: `Presupuesto · ${monthLabel}`, options: budgetOptions });
  return groups;
}
function resolveHomeQuickEditTarget(config) {
  const clean = normalizeHomeQuickEditConfig(config);
  if (!clean) return null;
  if (clean.source === 'budget') {
    const cat = homeQuickEditFind(financeState?.categories, clean.itemId, 'cat');
    if (!cat) return null;
    const monthIdx = getBudgetFocusMonthIndex();
    const monthLabel = String(financeState?.months?.[monthIdx] || 'Mes actual');
    const subs = Array.isArray(cat.subItems) ? cat.subItems : [];
    if (clean.subId) {
      const sub = homeQuickEditFind(subs, clean.subId, 'sub');
      if (!sub) return null;
      return {
        config: clean, cat, sub, monthIdx,
        title: `${String(cat.name || 'Concepto')} › ${String(sub.name || 'Subítem')}`,
        subtitle: `Presupuesto · ${monthLabel}`,
        fieldLabel: 'Importe', unit: '€', max: 1e6,
        value: clamp(round2(parseNum(sub.values?.[monthIdx] ?? 0)), 0, 1e6),
        computed: clamp(round2(parseNum(sub.values?.[monthIdx] ?? 0)), 0, 1e6),
        editable: true, reason: ''
      };
    }
    const total = clamp(round2(parseNum(cat.values?.[monthIdx] ?? 0)), 0, 1e6);
    return {
      config: clean, cat, sub: null, monthIdx,
      title: String(cat.name || 'Concepto'),
      subtitle: `Presupuesto · ${monthLabel}`,
      fieldLabel: 'Importe', unit: '€', max: 1e6,
      value: total, computed: total,
      editable: subs.length === 0,
      reason: subs.length ? 'Es la suma de sus subítems. Elegí un subítem para editarlo desde acá.' : ''
    };
  }
  const salaries = homeQuickEditSalaryProfiles();
  const salary = (clean.salaryProfileId
    ? salaries.find(x => x.id === clean.salaryProfileId)
    : salaries.find(x => x.isPrimary) || salaries[0]) || null;
  if (!salary) return null;
  const salaryLabel = salary.isPrimary ? `${salary.name} (actual)` : salary.name;
  if (clean.kind === 'deduction') {
    const ded = homeQuickEditFind(salary.deductions, clean.itemId, 'ded');
    if (!ded) return null;
    const isPct = ded.type !== 'fixed';
    return {
      config: clean, ded, salary,
      title: String(ded.name || 'Deducción'),
      subtitle: `${salaryLabel} · Deducciones`,
      fieldLabel: isPct ? 'Porcentaje' : 'Importe', unit: isPct ? '%' : '€',
      max: isPct ? 100 : 1e6,
      value: clamp(round2(parseNum(ded.value ?? 0)), 0, isPct ? 100 : 1e6),
      computed: null, editable: true, reason: ''
    };
  }
  const earn = homeQuickEditFind(salary.earnings, clean.itemId, 'earn');
  if (!earn) return null;
  const resolved = resolveEarningsCalculations(salary.earnings, salary.baremoGeneral);
  const subs = earn.type !== 'quantity_rate' && Array.isArray(earn.subItems) ? earn.subItems : [];
  const item = clean.subId ? homeQuickEditFind(subs, clean.subId, 'sub') : earn;
  if (!item) return null;
  const nodeId = String(item.id || clean.subId || clean.itemId);
  const computed = clamp(round2(parseNum(resolved.results.get(nodeId)?.value ?? item.amount ?? 0)), 0, 1e6);
  const title = clean.subId
    ? `${String(earn.name || 'Devengo')} › ${String(item.name || 'Subítem')}`
    : String(earn.name || 'Devengo');
  const base = {
    config: clean, earn, sub: clean.subId ? item : null, item, salary,
    title, subtitle: `${salaryLabel} · Devengos`, computed
  };
  if (!clean.subId && subs.length > 0) {
    return { ...base, fieldLabel: 'Importe', unit: '€', max: 1e6, value: computed,
      editable: false, reason: 'Es la suma de sus subítems. Elegí un subítem para editarlo desde acá.' };
  }
  const calcMode = item.type === 'quantity_rate' ? 'qty_rate'
    : (VALID_EARN_CALC_MODES.includes(item.calcMode) ? item.calcMode : 'fixed');
  if (calcMode === 'qty_rate') {
    return { ...base, fieldLabel: 'Cantidad', unit: `× ${formatEuro(item.rate)}`, max: 10000,
      value: clamp(round2(parseNum(item.quantity ?? 0)), 0, 10000), editable: true, reason: '' };
  }
  if (calcMode !== 'fixed') {
    return { ...base, fieldLabel: 'Importe calculado', unit: '€', max: 1e6, value: computed,
      editable: false, reason: 'Se calcula con una referencia o fórmula. Editalo desde Sueldo.' };
  }
  return { ...base,
    fieldLabel: item.baremoMode === 'mul' ? 'Importe base' : 'Importe', unit: '€', max: 1e6,
    value: clamp(round2(parseNum(item.amount ?? 0)), 0, 1e6), editable: true,
    reason: item.baremoMode === 'mul' ? `Con baremo suma ${formatEuro(computed)}.` : '' };
}
function buildHomeQuickEditHtml() {
  const readOnly = homeQuickEditReadOnly();
  const config = getHomeQuickEditConfig();
  const target = config ? resolveHomeQuickEditTarget(config) : null;
  const selectedValue = config ? JSON.stringify(config) : '';
  const groups = homeQuickEditOptionGroups();
  const optionCount = groups.reduce((sum, group) => sum + group.options.length, 0);
  // v195: desplegable propio dentro de la tarjeta. El <select> nativo
  // no desplegaba los ítems en el teléfono de Julian; esta lista se
  // abre siempre y muestra grupos, ítems y subítems con conteo.
  const optionsHtml = groups.length ? groups.map(group => `
    <div class="quick-edit-group" role="group" aria-label="${esc(group.label)}">
      <div class="quick-edit-group-title">${esc(group.label)}</div>
      ${group.options.map(opt => {
        const value = JSON.stringify(opt.config);
        // Elección anterior a v195 (sin sueldo): es el principal.
        const selected = value === selectedValue || Boolean(config && opt.config.source === 'salary'
          && !config.salaryProfileId && target?.salary?.isPrimary
          && opt.config.salaryProfileId === target.salary.id
          && opt.config.kind === config.kind && opt.config.itemId === config.itemId
          && opt.config.subId === config.subId);
        return `<button type="button" class="quick-edit-option ${selected ? 'is-selected' : ''}"
          data-quick-edit-config="${esc(value)}" role="option" aria-selected="${selected ? 'true' : 'false'}">
          <span>${esc(opt.label)}</span>${selected ? '<strong aria-hidden="true">✓</strong>' : ''}
        </button>`;
      }).join('')}
    </div>`).join('')
    : `<div class="quick-edit-empty">
        <strong>No hay ítems para mostrar todavía.</strong>
        <span>Si ya tenés sueldo o presupuesto cargado, tocá Actualizar lista.</span>
        <button type="button" class="btn btn-tonal" id="home-quick-edit-retry">Actualizar lista</button>
      </div>`;
  let body = '';
  if (readOnly) {
    body = `<p class="quick-edit-note">Solo ver con tu acceso actual: podés desplegar la lista, pero la edición rápida queda desactivada.</p>`
      + (target ? `<p class="quick-edit-current"><strong>${esc(target.title)}</strong><span class="tabular">${target.unit === '%' ? `${formatPercent(target.value)}%` : formatEuro(target.computed ?? target.value)}</span></p>` : '');
  } else if (!target) {
    body = `<p class="quick-edit-note">${config
      ? 'El ítem o el sueldo elegido ya no existe en este alcance. Elegí otro.'
      : 'Elegí un ítem o subítem de cualquiera de tus sueldos cargados o de Presupuesto y editalo desde Inicio.'}</p>`;
  } else {
    body = `<form class="quick-edit-form" id="home-quick-edit-form">
      <div class="quick-edit-current"><strong>${esc(target.title)}</strong><small>${esc(target.subtitle)}</small></div>
      <label class="quick-edit-field"><span>${esc(target.fieldLabel)}</span>
        <span class="quick-edit-input-wrap"><input class="input tabular" id="home-quick-edit-value" type="number" inputmode="decimal" step="0.01" min="0" max="${target.max}" value="${target.value}" ${target.editable ? '' : 'disabled'} aria-label="${esc(target.fieldLabel)} de ${esc(target.title)}" /><span>${esc(target.unit)}</span></span>
      </label>
      <button type="submit" class="btn btn-primary quick-edit-save" ${target.editable ? '' : 'disabled'}>Guardar</button>
    </form>
    ${target.reason ? `<p class="quick-edit-note">${esc(target.reason)}</p>` : ''}
    ${target.editable && target.computed !== null && target.unit !== '%' && Math.abs(target.computed - target.value) > 0.005 && !target.reason
      ? `<p class="quick-edit-note">Suma ${formatEuro(target.computed)} en Sueldo.</p>` : ''}`;
  }
  const pickerLabel = target
    ? (target.salary && homeQuickEditSalaryProfiles().length > 1
      ? `${target.salary.name} · ${target.title}` : target.title)
    : 'Elegir ítem o subítem…';
  return `<section class="home-card flat-section home-reveal quick-edit-card" data-home-widget="quick-edit" aria-label="Acceso rápido editable">
    <div class="home-card-head"><div class="home-card-title-group"><h2 class="home-card-title">Acceso rápido</h2></div></div>
    <div class="quick-edit-picker">
      <span id="home-quick-edit-label">Ítem</span>
      <button type="button" class="input quick-edit-picker-btn ${homeQuickEditListOpen ? 'is-open' : ''}" id="home-quick-edit-toggle"
        aria-haspopup="listbox" aria-expanded="${homeQuickEditListOpen ? 'true' : 'false'}" aria-controls="home-quick-edit-list"
        aria-labelledby="home-quick-edit-label home-quick-edit-toggle">
        <span class="quick-edit-picker-copy"><strong>${esc(pickerLabel)}</strong><small>${optionCount} ${optionCount === 1 ? 'ítem disponible' : 'ítems disponibles'}</small></span>
        <span class="quick-edit-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="m6 9 6 6 6-6"/></svg></span>
      </button>
      <div class="quick-edit-list ${homeQuickEditListOpen ? '' : 'hidden'}" id="home-quick-edit-list" role="listbox" aria-label="Ítems y subítems de todos los sueldos cargados y de Presupuesto">
        ${optionsHtml}
      </div>
    </div>
    ${body}
  </section>`;
}
/* v303: un solo guardado para el detalle y para el mini widget;
   edita en origen y sincroniza igual en ambos (saveFinanceState /
   saveSalaryProfilesLocal según el ítem). */
function saveHomeQuickEditFromInput(input, scopeAtBind) {
  // Revalidar alcance y permiso al guardar: un cambio de hogar,
  // vista o rol entre el render y el toque no debe editar otro dato.
  if (homeQuickEditScopeKey() !== scopeAtBind) {
    showToast('Cambió el alcance; revisá el ítem antes de guardar.');
    renderResumenTab();
    return;
  }
  if (homeQuickEditReadOnly()) {
    showToast('Solo ver: no puedes editar con tu acceso.');
    renderResumenTab();
    return;
  }
  const target = resolveHomeQuickEditTarget(getHomeQuickEditConfig());
  if (!target || !target.editable || !input) return;
  const raw = String(input.value || '').trim().replace(',', '.');
  const parsed = Number(raw);
  if (!raw || !Number.isFinite(parsed) || parsed < 0 || parsed > target.max) {
    showToast(`Ingresá un valor entre 0 y ${target.max}.`);
    input.focus();
    return;
  }
  const nextValue = clamp(round2(parsed), 0, target.max);
  if (Math.abs(nextValue - target.value) < 0.005) {
    showToast('Sin cambios.');
    return;
  }
  const editsDraftSalary = target.config.source === 'salary' && target.salary && !target.salary.isPrimary;
  if (!editsDraftSalary && typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
  if (target.config.source === 'budget') {
    if (!Array.isArray(target.cat.values)) target.cat.values = [];
    if (target.sub) {
      if (!Array.isArray(target.sub.values)) target.sub.values = [];
      target.sub.values[target.monthIdx] = nextValue;
      syncCategoryFromSubItems(target.cat, financeState.months.length);
    } else {
      target.cat.values[target.monthIdx] = nextValue;
    }
  } else if (target.config.kind === 'deduction') {
    target.ded.value = nextValue;
  } else {
    const calcMode = target.item.type === 'quantity_rate' ? 'qty_rate' : target.item.calcMode;
    if (calcMode === 'qty_rate') target.item.quantity = nextValue;
    else target.item.amount = nextValue;
    syncEarningsNormalizedValues(target.salary?.earnings || financeState.earnings,
      target.salary?.baremoGeneral ?? financeState.baremoGeneral);
  }
  if (editsDraftSalary) {
    // Sueldo guardado no principal: se persiste en su perfil,
    // igual que al editarlo desde la pestaña Sueldo.
    target.salary.profile.updatedAt = Date.now();
    if (typeof saveSalaryProfilesLocal === 'function') saveSalaryProfilesLocal();
    showToast(`Guardado en «${target.salary.name}».`);
  } else {
    saveFinanceState(true);
    showToast(target.config.source === 'budget' ? 'Guardado en Presupuesto.'
      : (target.salary ? `Guardado en «${target.salary.name}».` : 'Guardado en Sueldo.'));
  }
  if (typeof withScrollPreserved === 'function') withScrollPreserved(() => renderResumenTab());
  else renderResumenTab();
}
function bindHomeQuickEditWidget() {
  const toggle = document.getElementById('home-quick-edit-toggle');
  const list = document.getElementById('home-quick-edit-list');
  const form = document.getElementById('home-quick-edit-form');
  if (!toggle && !form) return;
  const scopeAtBind = homeQuickEditScopeKey();
  if (toggle && list) {
    // Restaurar solo el scroll interno tras un repintado; nunca usar
    // scrollIntoView acá porque también desplaza la página y da tirones.
    if (homeQuickEditListOpen) list.scrollTop = homeQuickEditListScrollTop;
    list.onscroll = () => { homeQuickEditListScrollTop = list.scrollTop; };
    toggle.onclick = () => {
      const willOpen = list.classList.contains('hidden');
      homeQuickEditListOpen = willOpen;
      list.classList.toggle('hidden', !willOpen);
      toggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      toggle.classList.toggle('is-open', willOpen);
      if (willOpen) {
        const selected = list.querySelector('.quick-edit-option.is-selected:not(:disabled)')
          || list.querySelector('.quick-edit-option:not(:disabled)');
        if (selected) {
          const targetTop = selected.offsetTop - Math.max(0, (list.clientHeight - selected.offsetHeight) / 2);
          list.scrollTop = Math.max(0, targetTop);
          homeQuickEditListScrollTop = list.scrollTop;
        }
      }
    };
    // v196: delegación y estado evaluado AL TOCAR. Antes cada opción
    // llevaba su onclick con el alcance capturado al renderizar: si la
    // membresía/sesión terminaba de cargar después (alcance propio ->
    // hogar) el toque se descartaba en silencio y no se seleccionaba
    // nada. La elección vale para el alcance actual, que es donde el
    // usuario está mirando la lista.
    list.onclick = event => {
      const optionBtn = event.target.closest?.('[data-quick-edit-config]');
      if (!optionBtn || !list.contains(optionBtn)) return;
      event.preventDefault();
      if (homeQuickEditReadOnly()) {
        showToast('Solo ver: no puedes elegir ítem con tu acceso actual.');
        return;
      }
      let next = null;
      try { next = JSON.parse(optionBtn.dataset.quickEditConfig || 'null'); } catch (_) { next = null; }
      const clean = normalizeHomeQuickEditConfig(next);
      const target = clean ? resolveHomeQuickEditTarget(clean) : null;
      if (!clean || !target) {
        showToast('No se pudo elegir ese ítem. Probá con otro.');
        return;
      }
      // Respuesta inmediata antes de repintar: marca, cierra y nombra.
      list.querySelectorAll('.quick-edit-option.is-selected')
        .forEach(el => { el.classList.remove('is-selected'); el.setAttribute('aria-selected', 'false'); });
      optionBtn.classList.add('is-selected');
      optionBtn.setAttribute('aria-selected', 'true');
      homeQuickEditListOpen = false;
      homeQuickEditListScrollTop = 0;
      list.classList.add('hidden');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.classList.remove('is-open');
      const pickerStrong = toggle.querySelector('.quick-edit-picker-copy strong');
      if (pickerStrong) pickerStrong.textContent = target.title;
      setHomeQuickEditConfig(clean);
      showToast(`Ítem elegido: ${target.title}`);
      if (typeof withScrollPreserved === 'function') withScrollPreserved(() => renderResumenTab());
      else renderResumenTab();
    };
    const retry = document.getElementById('home-quick-edit-retry');
    if (retry) retry.onclick = () => renderResumenTab();
  }
  if (form) {
    form.onsubmit = event => {
      event.preventDefault();
      saveHomeQuickEditFromInput(document.getElementById('home-quick-edit-value'), scopeAtBind);
    };
  }
}
