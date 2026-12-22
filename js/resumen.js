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

function animateHomeCountUp(container) {
  if (!container || homeCountUpPlayed) return;
  if (document.body.classList.contains('app-gated')) return;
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
  return items.slice(0, maxItems);
}

function getBudgetFocusMonthIndex() {
  const len = Array.isArray(financeState?.months) ? financeState.months.length : 0;
  if (len === 0) return 0;
  const raw = Math.round(Number(uiPrefs?.budgetFocusMonthIdx) || 0);
  return Math.max(0, Math.min(len - 1, raw));
}

function computeHomeSummaryData() {
  const sm = computeSalaryMetrics(financeState);
  const bm = computeMonthlyMetrics(financeState, sm.activeSyncedIncome);
  const focusIdx = getBudgetFocusMonthIndex();
  const months = Array.isArray(financeState?.months) ? financeState.months : [];
  const monthLabel = (months[focusIdx] || '').trim() || 'Mes actual';

  const netIncome = round2(sm.activeSyncedIncome || 0);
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
  for (let i = startIdx; i <= endIdx && i < months.length; i++) {
    const labelRaw = String(months[i] || `M${i + 1}`).trim() || `M${i + 1}`;
    const shortLabel = labelRaw.length > 8 ? labelRaw.slice(0, 3) : labelRaw;
    barSeries.push({
      label: shortLabel,
      fullLabel: labelRaw,
      income: netIncome,
      budget: round2(bm.monthTotals[i] ?? 0),
      isFocus: i === focusIdx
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

  // Upcoming items (debts + calendar notes)
  const upcoming = collectUpcomingHomeItems(5);

  // Draft salary indicator if user has another salary in progress
  const activeProfiles = typeof getSalaryProfilesList === 'function' ? getSalaryProfilesList() : [];
  const draftCount = activeProfiles.filter(p => !p.isPrimary).length;

  return {
    focusIdx,
    monthLabel,
    netIncome,
    budgeted,
    free,
    usedPct,
    slices,
    donutTotal,
    barSeries,
    savingsOverview,
    goals,
    upcoming,
    draftCount,
    incomeMode: financeState?.incomeMode === 'solo' ? 'solo' : 'conjunto',
    hasPartner: (sm.partnerBreakdown || []).length > 0
  };
}

function buildSparklineSvg(values, strokeColor = 'var(--primary)', gradId = 'spk', ariaLabel = 'Tendencia') {
  const nums = (Array.isArray(values) ? values : []).map(v => Number(v) || 0);
  if (nums.length < 2) return '';
  const w = 96;
  const h = 28;
  const padY = 4;
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  const span = Math.max(0.01, maxVal - minVal);
  const pts = nums.map((v, i) => {
    const x = (i / (nums.length - 1)) * w;
    const y = (maxVal === minVal)
      ? h / 2
      : (h - padY) - ((v - minVal) / span) * (h - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePts = pts.join(' ');
  const areaPts = `0,${h} ${linePts} ${w},${h}`;
  const lastPt = pts[pts.length - 1].split(',');
  return `
    <svg class="home-sparkline" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(ariaLabel)}">
      <defs>
        <linearGradient id="${esc(gradId)}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.26" />
          <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <polygon points="${areaPts}" fill="url(#${esc(gradId)})" />
      <polyline points="${linePts}" fill="none" stroke="${strokeColor}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="2.6" fill="${strokeColor}" />
    </svg>
  `;
}

function buildHomeProgressRingSvg(usedPct, free, hasIncome) {
  const size = 116;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const safePct = hasIncome ? clamp(Number(usedPct) || 0, 0, 100) : 0;
  const dash = (safePct / 100) * circ;
  const gap = Math.max(0, circ - dash);
  const isOver = hasIncome && free < -0.005;
  const ringTone = !hasIncome ? 'is-empty' : (isOver ? 'is-danger' : 'is-positive');
  const ringStroke = !hasIncome ? 'var(--border-strong)' : (isOver ? 'url(#homeRingGradDanger)' : 'url(#homeRingGradOk)');
  const pctText = hasIncome ? `${formatPercent(clamp(usedPct, 0, 999))}%` : '—';

  return `
    <div class="home-ring-wrap ${ringTone}" aria-label="${hasIncome ? `${esc(pctText)} del ingreso asignado` : 'Sin ingreso cargado'}">
      <svg class="home-ring-svg" viewBox="0 0 ${size} ${size}" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="homeRingGradOk" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="var(--secondary)" stop-opacity="0.78" />
            <stop offset="100%" stop-color="var(--secondary)" />
          </linearGradient>
          <linearGradient id="homeRingGradDanger" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="var(--rose)" stop-opacity="0.78" />
            <stop offset="100%" stop-color="var(--rose)" />
          </linearGradient>
        </defs>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="${stroke}" />
        <circle class="home-ring-progress" cx="${cx}" cy="${cy}" r="${r}" fill="none"
          stroke="${ringStroke}" stroke-width="${stroke}" stroke-linecap="round"
          stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
          style="--ring-circ:${circ.toFixed(2)};--ring-dash:${dash.toFixed(2)}" />
      </svg>
      <div class="home-ring-center">
        <span class="home-ring-pct tabular">${esc(pctText)}</span>
        <span class="home-ring-free tabular">${esc(formatSignedEuro(free))}</span>
      </div>
    </div>
  `;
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
  const segments = slices.map((s, idx) => {
    const frac = total > 0 ? s.amount / total : 0;
    const dash = Math.max(0, frac * circ);
    const gap = Math.max(0, circ - dash);
    const tipPct = `${formatPercent(s.pct)}%`;
    const seg = `<circle class="home-donut-seg" cx="${cx}" cy="${cy}" r="${r}" fill="none"
      stroke="url(#homeDonutGrad${idx})" stroke-width="${stroke}"
      stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 ${cx} ${cy})"
      tabindex="0" role="button"
      data-donut-idx="${idx}"
      data-tip-title="${esc(s.name)}"
      data-tip-val="${esc(formatEuro(s.amount))}"
      data-tip-pct="${esc(tipPct)}"
      aria-label="${esc(s.name)}: ${esc(formatEuro(s.amount))} (${esc(tipPct)})"
      style="--seg-delay:${idx * 55}ms" />`;
    offset += dash;
    return seg;
  }).join('');

  return `
    <div class="home-donut-wrap">
      <svg class="home-donut-svg" viewBox="0 0 ${size} ${size}" role="group" aria-label="Reparto del presupuesto por categoría">
        <defs>${grads}</defs>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="${stroke}" />
        ${segments}
        <text x="${cx}" y="${cy - 6}" text-anchor="middle" class="home-donut-kicker">PRESUPUESTO</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="home-donut-total tabular">${esc(formatEuro(total))}</text>
      </svg>
      <div class="home-chart-tip hidden" id="home-donut-tip" role="status" aria-live="polite"></div>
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
    return `
      <g class="home-bar-group" tabindex="0" role="button"
        data-bar-idx="${i}"
        data-tip-title="${esc(d.fullLabel)}"
        data-tip-inc="${esc(formatEuro(d.income))}"
        data-tip-bud="${esc(formatEuro(d.budget))}"
        data-tip-pct="${esc(pctText)}"
        aria-label="${esc(d.fullLabel)}: Ingresos ${esc(formatEuro(d.income))}, Presupuesto ${esc(formatEuro(d.budget))} (${esc(pctText)})">
        <rect class="home-bar-hit" x="${(padLeft + slotW * i).toFixed(1)}" y="${padTop}" width="${slotW.toFixed(1)}" height="${chartH + padBottom}" fill="transparent" />
        <title>${esc(d.fullLabel)}: Ingresos ${esc(formatEuro(d.income))} · Presupuesto ${esc(formatEuro(d.budget))}</title>
        <rect class="home-bar-rect" style="--bar-delay:${i * 45}ms" x="${incX.toFixed(1)}" y="${incY.toFixed(1)}" width="${barW.toFixed(1)}" height="${incH.toFixed(1)}" rx="4" fill="url(#homeBarGradInc)" />
        <rect class="home-bar-rect" style="--bar-delay:${i * 45 + 30}ms" x="${budX.toFixed(1)}" y="${budY.toFixed(1)}" width="${barW.toFixed(1)}" height="${budH.toFixed(1)}" rx="4" fill="url(#homeBarGradBud)" />
        <text x="${center.toFixed(1)}" y="${height - 12}" text-anchor="middle" class="home-bar-label" fill="${labelColor}" font-weight="${labelWeight}">${esc(d.label)}</text>
      </g>
    `;
  }).join('');

  return `
    <div class="home-bar-wrap">
      <div class="home-chart-tip hidden" id="home-bar-tip" role="status" aria-live="polite"></div>
      <svg class="home-bar-svg" viewBox="0 0 ${width} ${height}" role="group" aria-label="Comparativa de ingresos y presupuesto de los últimos 6 meses">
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

function renderResumenTab() {
  const container = document.getElementById('tab-resumen');
  if (!container) return;

  const data = computeHomeSummaryData();
  const isFreePositive = data.free >= 0;
  const pctLabel = data.netIncome > 0
    ? `${formatPercent(clamp(data.usedPct, 0, 999))}% del ingreso`
    : 'Sin ingreso cargado';

  const hasIncome = data.netIncome > 0.005;
  const hasBudget = data.donutTotal > 0.005;
  const hasBars = data.barSeries.some(x => x.income > 0.005 || x.budget > 0.005);
  const savPct = data.savingsOverview.withTargetSum > 0
    ? clamp(round2((data.savingsOverview.withTargetSaved / data.savingsOverview.withTargetSum) * 100), 0, 100)
    : 0;

  const freeSeries = data.barSeries.map(d => round2(d.income - d.budget));
  const incomeSeries = data.barSeries.map(d => round2(d.income));
  const budgetSeries = data.barSeries.map(d => round2(d.budget));
  const freeSparkColor = data.free < -0.005
    ? 'var(--rose)'
    : (freeSeries.length >= 2 && freeSeries[freeSeries.length - 1] >= freeSeries[0] ? 'var(--secondary)' : 'var(--primary)');
  const incomeSparkColor = hasIncome ? 'var(--secondary)' : 'var(--primary)';
  const budgetSparkColor = (hasIncome && data.budgeted > data.netIncome + 0.005) ? 'var(--rose)' : 'var(--primary)';

  container.innerHTML = `
    <div class="home-wrap">
      <div class="home-head">
        <div>
          <h1 class="home-title">Resumen del mes</h1>
          <p class="home-sub">${esc(data.monthLabel)} · Vista de tu presupuesto planeado${(typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')) ? ' · <span class="readonly-pill">Solo ver</span>' : ''}</p>
        </div>
        <div class="home-head-actions">
          ${data.draftCount > 0 ? `
            <button type="button" class="home-draft-pill" data-home-jump="SUELDO">
              ${data.draftCount === 1 ? '1 borrador de sueldo' : `${data.draftCount} borradores de sueldo`}
            </button>
          ` : ''}
          <button type="button" class="btn btn-tonal home-share-btn" id="btn-share-summary">
            <svg class="ico" style="width:16px;height:16px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span>Compartir resumen</span>
          </button>
        </div>
      </div>

      <!-- HERO FREE BALANCE CARD -->
      <button type="button" class="home-hero-card ${isFreePositive ? '' : 'is-alert'} home-reveal" style="--stagger:0" data-home-jump="PRESUPUESTO">
        <div class="home-hero-top">
          <span class="home-hero-kicker">Libre después del presupuesto</span>
          <span class="home-hero-link">Ver presupuesto ${HOME_ICONS.chevron}</span>
        </div>
        <div class="home-hero-main-row">
          <div class="home-hero-left">
            <div class="home-hero-value tabular ${data.free > 0.005 ? 'is-positive' : (isFreePositive ? '' : 'is-danger')}" data-countup="${data.free}" data-countup-signed="1">${formatSignedEuro(data.free)}</div>
            <div class="home-hero-meta">
              ${!hasIncome && !hasBudget
                ? 'Carga tu sueldo y tu presupuesto planeado para ver cuánto te queda libre.'
                : (isFreePositive
                  ? `${esc(pctLabel)} asignado en ${esc(data.monthLabel)}`
                  : `Tu presupuesto supera tus ingresos en ${formatEuro(Math.abs(data.free))}`)}
            </div>
            ${(hasIncome || hasBudget) ? `<div class="home-spark-row">${buildSparklineSvg(freeSeries, freeSparkColor, 'spkFree', 'Tendencia de importe libre')}</div>` : ''}
          </div>
          ${buildHomeProgressRingSvg(data.usedPct, data.free, hasIncome)}
        </div>
      </button>

      <!-- TWO PRIMARY KPI CARDS -->
      <div class="home-kpi-grid">
        <button type="button" class="home-kpi-card home-reveal" style="--stagger:1" data-home-jump="SUELDO">
          <div class="home-kpi-top">
            <span class="home-kpi-icon ${hasIncome ? 'is-income' : ''}">${HOME_ICONS.income}</span>
            <span class="home-kpi-label">Cobro este mes</span>
            ${hasIncome ? `<span class="home-kpi-spark">${buildSparklineSvg(incomeSeries, incomeSparkColor, 'spkInc', 'Tendencia de cobro')}</span>` : ''}
          </div>
          <div class="home-kpi-val tabular ${hasIncome ? 'is-income' : ''}" data-countup="${data.netIncome}">${formatEuro(data.netIncome)}</div>
          <div class="home-kpi-sub">${data.hasPartner ? (data.incomeMode === 'solo' ? 'Solo tu nómina' : 'Sueldo neto conjunto') : 'Sueldo neto mensual'}</div>
        </button>

        <button type="button" class="home-kpi-card home-reveal" style="--stagger:2" data-home-jump="PRESUPUESTO">
          <div class="home-kpi-top">
            <span class="home-kpi-icon">${HOME_ICONS.budget}</span>
            <span class="home-kpi-label">Presupuestado</span>
            ${hasBudget ? `<span class="home-kpi-spark">${buildSparklineSvg(budgetSeries, budgetSparkColor, 'spkBud', 'Tendencia de presupuesto')}</span>` : ''}
          </div>
          <div class="home-kpi-val tabular" data-countup="${data.budgeted}">${formatEuro(data.budgeted)}</div>
          <div class="home-kpi-sub">${esc(data.monthLabel)} · ${esc(pctLabel)}</div>
        </button>
      </div>

      <!-- CHARTS GRID -->
      <div class="home-charts-grid">
        <section class="home-card home-reveal" style="--stagger:3">
          <div class="home-card-head">
            <div>
              <h2 class="home-card-title">Presupuesto por categoría</h2>
              <p class="home-card-sub">${esc(data.monthLabel)}</p>
            </div>
            <button type="button" class="home-card-action" data-home-jump="PRESUPUESTO">Editar</button>
          </div>
          ${hasBudget ? `
            <div class="home-donut-layout">
              ${buildHomeDonutChartSvg(data.slices, data.donutTotal)}
              <div class="home-legend">
                ${data.slices.map((s, idx) => `
                  <button type="button" class="home-legend-row" data-donut-legend-idx="${idx}">
                    <span class="home-legend-dot" style="background:${s.color}" aria-hidden="true"></span>
                    <span class="home-legend-name">${esc(s.name)}</span>
                    <span class="home-legend-pct tabular">${formatPercent(s.pct)}%</span>
                    <span class="home-legend-amt tabular">${formatEuro(s.amount)}</span>
                  </button>
                `).join('')}
              </div>
            </div>
          ` : `
            <div class="home-empty">
              <p class="home-empty-title">Sin presupuesto cargado para ${esc(data.monthLabel)}</p>
              <p class="home-empty-sub">Añade importes en tus categorías para ver cómo se reparte el mes.</p>
              <button type="button" class="btn btn-primary" data-home-jump="PRESUPUESTO">Ir a Presupuesto</button>
            </div>
          `}
        </section>

        <section class="home-card home-reveal" style="--stagger:4">
          <div class="home-card-head">
            <div>
              <h2 class="home-card-title">Ingresos vs. presupuesto</h2>
              <p class="home-card-sub">Últimos ${data.barSeries.length || 6} meses planeados</p>
            </div>
            <div class="home-bar-legend-inline">
              <span class="home-bar-legend-item"><i style="background:var(--secondary)"></i>Ingresos</span>
              <span class="home-bar-legend-item"><i style="background:var(--primary)"></i>Presup.</span>
            </div>
          </div>
          ${hasBars ? buildHomeSixMonthBarsSvg(data.barSeries) : `
            <div class="home-empty">
              <p class="home-empty-title">Aún no hay datos para comparar meses</p>
              <p class="home-empty-sub">Carga tu sueldo mensual o tu presupuesto para generar el gráfico.</p>
              <div class="home-empty-actions">
                <button type="button" class="btn btn-primary" data-home-jump="SUELDO">Cargar Sueldo</button>
                <button type="button" class="btn btn-tonal" data-home-jump="PRESUPUESTO">Presupuesto</button>
              </div>
            </div>
          `}
        </section>
      </div>

      <!-- SAVINGS & UPCOMING GRID -->
      <div class="home-bottom-grid">
        <section class="home-card home-reveal" style="--stagger:5">
          <div class="home-card-head">
            <div class="home-card-title-group">
              <span class="home-kpi-icon">${HOME_ICONS.savings}</span>
              <div>
                <h2 class="home-card-title">Progreso de ahorro</h2>
                <p class="home-card-sub tabular">
                  ${data.savingsOverview.withTargetSum > 0
                    ? `${formatEuro(data.savingsOverview.totalSaved)} ahorrados de ${formatEuro(data.savingsOverview.withTargetSum)}`
                    : `${formatEuro(data.savingsOverview.totalSaved)} ahorrados`}
                </p>
              </div>
            </div>
            <button type="button" class="home-card-action" data-home-jump="AHORROS">Ver todo</button>
          </div>

          ${data.goals.length === 0 ? `
            <div class="home-empty">
              <p class="home-empty-title">Todavía no creaste objetivos de ahorro</p>
              <p class="home-empty-sub">Crea tu primera meta o fondo de emergencia para seguir tu avance.</p>
              <button type="button" class="btn btn-primary" data-home-jump="AHORROS">Crear objetivo</button>
            </div>
          ` : `
            ${data.savingsOverview.withTargetSum > 0 ? `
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
            <div class="home-goal-list">
              ${data.goals.slice(0, 4).map(({ goal, stats }) => `
                <button type="button" class="home-goal-row" data-home-jump="AHORROS">
                  <div class="home-goal-top">
                    <span class="home-goal-name">${esc(goal.name || 'Objetivo')}</span>
                    <span class="home-goal-vals tabular">
                      ${formatEuro(goal.currentAmount)}${stats.hasTarget ? ` / ${formatEuro(goal.targetAmount)}` : ''}
                    </span>
                  </div>
                  <div class="home-progress-track">
                    <div class="home-progress-fill" style="width:${clamp(stats.pct, 0, 100).toFixed(1)}%"></div>
                  </div>
                </button>
              `).join('')}
            </div>
          `}
        </section>

        <section class="home-card home-reveal" style="--stagger:6">
          <div class="home-card-head">
            <div class="home-card-title-group">
              <span class="home-kpi-icon">${HOME_ICONS.due}</span>
              <div>
                <h2 class="home-card-title">Próximos vencimientos</h2>
                <p class="home-card-sub">Cuotas mensuales y notas próximas</p>
              </div>
            </div>
            <button type="button" class="home-card-action" data-home-jump="DEUDAS">Deudas</button>
          </div>

          ${data.upcoming.length === 0 ? `
            <div class="home-empty">
              <p class="home-empty-title">Sin vencimientos cercanos</p>
              <p class="home-empty-sub">Cuando cargues deudas mensuales o notas próximas en el calendario, aparecerán acá.</p>
              <div class="home-empty-actions">
                <button type="button" class="btn btn-tonal" data-home-jump="DEUDAS">Ver Deudas</button>
                <button type="button" class="btn btn-tonal" data-home-jump="CALENDARIO">Calendario</button>
              </div>
            </div>
          ` : `
            <div class="home-due-list">
              ${data.upcoming.map(item => `
                <button type="button" class="home-due-row" data-home-jump="${esc(item.source)}">
                  <div class="home-due-info">
                    <span class="home-due-title">${esc(item.title)}</span>
                    <span class="home-due-sub ${item.diffDays <= 3 ? 'is-soon' : ''}">${esc(item.subtitle)}</span>
                  </div>
                  <div class="home-due-right">
                    ${item.amount !== null ? `<span class="home-due-amt tabular">${formatEuro(item.amount)}</span>` : `<span class="home-due-tag">Calendario</span>`}
                    ${HOME_ICONS.chevron}
                  </div>
                </button>
              `).join('')}
            </div>
          `}
        </section>
      </div>
    </div>
  `;

  const shareSumBtn = document.getElementById('btn-share-summary');
  if (shareSumBtn) {
    shareSumBtn.onclick = () => {
      if (typeof openShareSummaryModal === 'function') openShareSummaryModal();
    };
  }

  container.querySelectorAll('[data-home-jump]').forEach(btn => {
    btn.onclick = () => {
      const target = btn.dataset.homeJump;
      if (target) switchTab(target);
    };
  });

  // Interactive donut chart tooltips
  const donutTip = document.getElementById('home-donut-tip');
  let activeDonutIdx = -1;
  const selectDonutIdx = idx => {
    const segs = container.querySelectorAll('.home-donut-seg');
    const rows = container.querySelectorAll('[data-donut-legend-idx]');
    if (idx < 0 || idx === activeDonutIdx) {
      activeDonutIdx = -1;
      segs.forEach(s => s.classList.remove('is-active', 'is-muted'));
      rows.forEach(r => r.classList.remove('is-active'));
      if (donutTip) donutTip.classList.add('hidden');
      return;
    }
    const seg = container.querySelector(`.home-donut-seg[data-donut-idx="${idx}"]`);
    if (!seg || !donutTip) return;
    activeDonutIdx = idx;
    segs.forEach(s => {
      const match = Number(s.dataset.donutIdx) === idx;
      s.classList.toggle('is-active', match);
      s.classList.toggle('is-muted', !match);
    });
    rows.forEach(r => r.classList.toggle('is-active', Number(r.dataset.donutLegendIdx) === idx));
    donutTip.innerHTML = `<strong>${esc(seg.dataset.tipTitle)}</strong><span class="tabular">${esc(seg.dataset.tipVal)}</span><span class="home-chart-tip-pct tabular">${esc(seg.dataset.tipPct)}</span>`;
    donutTip.classList.remove('hidden');
  };
  container.querySelectorAll('.home-donut-seg').forEach(seg => {
    seg.addEventListener('click', e => { e.stopPropagation(); selectDonutIdx(Number(seg.dataset.donutIdx)); });
    seg.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectDonutIdx(Number(seg.dataset.donutIdx)); } });
  });
  container.querySelectorAll('[data-donut-legend-idx]').forEach(row => {
    row.addEventListener('click', () => selectDonutIdx(Number(row.dataset.donutLegendIdx)));
  });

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

  animateHomeCountUp(container);
}
