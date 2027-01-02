// =========================================================
// TAB 3: PAYSLIPS, AI ASSISTANT (GEMINI 3.5 FLASH-LITE) & IRPF
// =========================================================
function renderPayslipsTab() {
  // v177: «solo total» -> panel resumen, nunca la lista (vacía) de detalle.
  if (typeof summaryTabForUiTab === 'function' && summaryTabForUiTab('NOMINAS')) {
    const _el = document.getElementById('tab-nominas');
    if (_el) _el.innerHTML = renderHouseholdSummaryPanel(summaryTabForUiTab('NOMINAS'));
    return;
  }
  const container = document.getElementById('tab-nominas');
  const rec = calculateIrpfRecommendation(payslips, uiPrefs.payersMode, uiPrefs.annualPeriodsOverride, taxRules);
  const avgSummary = computePayslipAveragesSummary(payslips, payslipBreakdowns);
  const payslipDisplayAmount = item => Number(item?.netSalary) || Number(item?.grossSalary) || 0;
  const highestNetPayslipIndex = payslips.reduce((bestIdx, item, idx, list) =>
    payslipDisplayAmount(item) > payslipDisplayAmount(list[bestIdx]) ? idx : bestIdx, 0);
  const recentPayslipAmounts = payslips.slice(0, 3).map(payslipDisplayAmount).filter(value => value > 0.005);
  const recentPayslipAverage = recentPayslipAmounts.length
    ? recentPayslipAmounts.reduce((sum, value) => sum + value, 0) / recentPayslipAmounts.length
    : 0;
  const payslipNetAverage = avgSummary ? (avgSummary.analyzedCount > 0 ? avgSummary.avgNetAnalyzed : avgSummary.allAvgNet) : null;
  const recentPayslipAverageHtml = recentPayslipAmounts.length > 1
    && (payslipNetAverage === null || Math.abs(recentPayslipAverage - payslipNetAverage) > 0.005)
    ? `<span class="payslip-average-badge"><span>Promedio últimas ${recentPayslipAmounts.length}</span><strong class="tabular">${formatEuro(recentPayslipAverage)}</strong></span>`
    : '';
  const payslipTotalsByYear = new Map();
  payslips.forEach(item => {
    const labelYear = String(item?.periodLabel || '').match(/\b(19|20)\d{2}\b/);
    const createdYear = Number(item?.createdAtMillis) > 0 ? new Date(Number(item.createdAtMillis)).getFullYear() : 0;
    const year = labelYear ? Number(labelYear[0]) : createdYear;
    const net = Math.max(0, Number(item?.netSalary) || 0);
    if (year && net > 0.005) payslipTotalsByYear.set(year, (payslipTotalsByYear.get(year) || 0) + net);
  });
  const preferredPayslipYear = payslipTotalsByYear.has(new Date().getFullYear()) ? new Date().getFullYear() : Math.max(0, ...payslipTotalsByYear.keys());
  const payslipYearTotal = preferredPayslipYear ? round2(payslipTotalsByYear.get(preferredPayslipYear) || 0) : 0;
  const payslipQuarterTotals = new Map();
  const payslipMonthNames = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  payslips.forEach(item => {
    const label = String(item?.periodLabel || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const yearMatch = label.match(/\b(19|20)\d{2}\b/);
    let year = yearMatch ? Number(yearMatch[0]) : 0;
    const monthMatch = label.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
    let monthIndex = monthMatch ? (monthMatch[1] === 'setiembre' ? 8 : payslipMonthNames.indexOf(monthMatch[1])) : -1;
    if (monthIndex < 0) {
      const numericMonth = label.match(/\b(0?[1-9]|1[0-2])[\/-](19|20)\d{2}\b/);
      if (numericMonth) { monthIndex = Number(numericMonth[1]) - 1; year = Number((numericMonth[0].match(/(19|20)\d{2}/) || [])[0]) || year; }
    }
    if (!year && Number(item?.createdAtMillis) > 0) year = new Date(Number(item.createdAtMillis)).getFullYear();
    if (monthIndex < 0 && Number(item?.createdAtMillis) > 0) monthIndex = new Date(Number(item.createdAtMillis)).getMonth();
    const net = Math.max(0, Number(item?.netSalary) || 0);
    if (year && monthIndex >= 0 && net > 0.005) {
      const key = `${year}-T${Math.floor(monthIndex / 3) + 1}`;
      payslipQuarterTotals.set(key, (payslipQuarterTotals.get(key) || 0) + net);
    }
  });
  const quarterCandidates = Array.from(payslipQuarterTotals.entries()).filter(([key]) => Number(key.slice(0, 4)) === preferredPayslipYear);
  const bestPayslipQuarter = quarterCandidates.sort((a, b) => b[1] - a[1])[0] || null;
  const bestPayslipQuarterHtml = bestPayslipQuarter ? `
    <div class="payslip-best-quarter flat-section" aria-label="Mejor trimestre: ${bestPayslipQuarter[0].replace('-', ' ')}">
      <span class="payslip-best-quarter-icon" aria-hidden="true">★</span>
      <span><small>Mejor trimestre · ${preferredPayslipYear}</small><strong>${bestPayslipQuarter[0].slice(-2)} · ${formatEuro(round2(bestPayslipQuarter[1]))}</strong></span>
    </div>` : '';
  const payslipYearTotalHtml = preferredPayslipYear ? `
    <div class="payslip-year-total flat-section" aria-label="Total neto acumulado de ${preferredPayslipYear}">
      <span><small>Acumulado neto · ${preferredPayslipYear}</small><strong class="tabular">${formatEuro(payslipYearTotal)}</strong></span>
      <i aria-hidden="true">Σ</i>
    </div>` : '';
  const payslipMonthlyTotals = new Array(12).fill(0);
  payslips.forEach(item => {
    const label = String(item?.periodLabel || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const yearMatch = label.match(/\b(19|20)\d{2}\b/);
    let year = yearMatch ? Number(yearMatch[0]) : 0;
    const monthMatch = label.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
    let monthIndex = monthMatch ? (monthMatch[1] === 'setiembre' ? 8 : payslipMonthNames.indexOf(monthMatch[1])) : -1;
    if (monthIndex < 0) {
      const numericMonth = label.match(/\b(0?[1-9]|1[0-2])[\/-](19|20)\d{2}\b/);
      if (numericMonth) { monthIndex = Number(numericMonth[1]) - 1; year = Number((numericMonth[0].match(/(19|20)\d{2}/) || [])[0]) || year; }
    }
    if (!year && Number(item?.createdAtMillis) > 0) year = new Date(Number(item.createdAtMillis)).getFullYear();
    if (monthIndex < 0 && Number(item?.createdAtMillis) > 0) monthIndex = new Date(Number(item.createdAtMillis)).getMonth();
    if (year === preferredPayslipYear && monthIndex >= 0) payslipMonthlyTotals[monthIndex] += Math.max(0, Number(item?.netSalary) || 0);
  });
  const monthlyChartMax = Math.max(0, ...payslipMonthlyTotals);
  const bestPayslipMonthIndex = payslipMonthlyTotals.reduce((bestIdx, value, idx, values) =>
    value > 0.005 && (bestIdx < 0 || value > values[bestIdx]) ? idx : bestIdx, -1);
  const payslipMonthlyChartHtml = preferredPayslipYear && payslipMonthlyTotals.some(value => value > 0.005) ? `
    <section class="payslip-monthly-chart flat-section" aria-label="Neto mensual de ${preferredPayslipYear}">
      <div class="payslip-monthly-chart-head"><strong>Neto por mes · ${preferredPayslipYear}</strong><span>Acumulado de nóminas registradas</span></div>
      <div class="payslip-monthly-chart-bars">
        ${payslipMonthlyTotals.map((value, idx) => {
          const height = monthlyChartMax > 0 ? Math.max(3, value / monthlyChartMax * 100) : 0;
          const isBestMonth = idx === bestPayslipMonthIndex;
          return `<div class="payslip-monthly-chart-item ${isBestMonth ? 'is-best-month' : ''}" title="${payslipMonthNames[idx]} · ${formatEuro(value)}${isBestMonth ? ' · Mejor mes del año' : ''}">
            ${isBestMonth ? '<span class="payslip-monthly-best-badge">★ MEJOR MES</span>' : ''}
            <span class="payslip-monthly-chart-value">${value > 0.005 ? formatEuro(value) : '—'}</span>
            <span class="payslip-monthly-chart-track"><i style="height:${height.toFixed(1)}%"></i></span>
            <small>${['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][idx]}</small>
          </div>`;
        }).join('')}
      </div>
    </section>` : '';
  const isAnalyzing = payslipAnalysisState.status === 'analyzing';
  const isAuditing = aiAuditState.status === 'loading';

  container.innerHTML = `
    <div class="payslips-container">
      <!-- AI ASSISTANT PANEL (GEMINI 3.5 FLASH-LITE) -->
      <div class="card primary-surface ai-assistant-card">
        <div class="card-header ai-header-bar">
          <div>
            <div class="card-header-title">Nóminas e IRPF</div>
          </div>
        </div>
        <div class="card-body">
          <div class="ai-actions-row">
            <button class="btn btn-primary" id="btn-upload-payslip" ${(isAnalyzing || isAuditing) ? 'disabled' : ''}>
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zM8 15.01l1.41 1.41L11 14.84V19h2v-4.16l1.59 1.59L16 15.01 12.01 11z"/></svg>
              Subir PDF / foto
            </button>
            <button class="btn btn-tonal ai-sec-btn" id="btn-add-manual-payslip" type="button">
              Manual
            </button>
            <button class="btn btn-violet-outline ai-sec-btn" id="btn-ai-audit-saved" ${(isAnalyzing || isAuditing || payslips.length === 0) ? 'disabled' : ''}>
              ${isAuditing ? 'Auditando...' : 'Auditar'}
            </button>
          </div>

          ${payslipAnalysisState.status === 'analyzing' ? `
            <div class="alert-box alert-info">
              <div style="display:flex;align-items:center;gap:10px;font-weight:600">
                <span class="spinner"></span>
                <span>Extrayendo conceptos y auditando IRPF (${Math.min(payslipAnalysisState.completed + 1, payslipAnalysisState.total)} de ${payslipAnalysisState.total})...</span>
              </div>
            </div>
          ` : ''}

          ${payslipAnalysisState.status === 'error' ? `
            <div class="alert-box alert-error">
              <span>${esc(payslipAnalysisState.error)}</span>
              <button class="icon-btn" id="btn-dismiss-analysis-err" style="width:32px;height:32px;color:var(--rose)">
                <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
              </button>
            </div>
          ` : ''}

          ${isAuditing ? `
            <div class="alert-box alert-info">
              <div style="display:flex;align-items:center;gap:10px;font-weight:600">
                <span class="spinner"></span>
                <span>Consultando a Gemini 3.5 Flash-Lite para auditar tus nóminas frente al IRPF español...</span>
              </div>
            </div>
          ` : ''}

          ${aiAuditState.status === 'error' ? `
            <div class="alert-box alert-error">
              <span>${esc(aiAuditState.error)}</span>
              <button class="icon-btn" id="btn-dismiss-audit-err" style="width:32px;height:32px;color:var(--rose)">
                <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
              </button>
            </div>
          ` : ''}

          ${aiLastExtraction ? buildAiExtractionHtml(aiLastExtraction) : ''}
          ${aiAuditState.report ? buildAiAuditReportHtml(aiAuditState.report) : ''}
        </div>
      </div>

      ${avgSummary ? buildPayslipAveragesHtml(avgSummary) : ''}
      ${payslipYearTotalHtml}
      ${payslipMonthlyChartHtml}
      ${bestPayslipQuarterHtml}
      ${buildFiscalSummaryHtml()}

      <!-- REGISTERED PAYSLIPS LIST (COLLAPSIBLE) -->
      <div class="card flat-section allow-popover-overflow">
        <div class="card-header collapsible ${uiPrefs.payslipsExpanded ? 'open' : ''}" id="toggle-payslips-list">
          <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
            <div class="card-header-title">Nóminas guardadas</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px">
            ${recentPayslipAverageHtml}
            <span class="subtle-meta-text tabular">${payslips.length}</span>
            <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
              <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
            </svg>
          </div>
        </div>
        <div class="accordion-body ${uiPrefs.payslipsExpanded ? '' : 'is-collapsed'}" id="payslips-collapse">
          <div class="accordion-inner">
            <div class="card-body">
              ${payslips.length === 0 ? `
                <div class="empty-state-box">
                  <div class="empty-state-illust" aria-hidden="true">
                    ${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('nominas') : ''}
                  </div>
                  <div class="empty-state-title">Sin nóminas registradas</div>
                  <p class="empty-state-sub">Sube una nómina o cárgala manualmente para ver tu media e historial anual.</p>
                  <button class="btn btn-primary" id="btn-empty-add-manual-payslip" type="button">+ Añadir nómina manual</button>
                </div>
              ` : payslips.map((p, idx) => {
                const hasBreakdown = Boolean(payslipBreakdowns[p.id]);
                const isLatest = idx === 0;
                const isHighestNet = idx === highestNetPayslipIndex;
                const pKey = p.id || String(idx);
                const isOpen = !!(uiPrefs.expandedPayslipIds && uiPrefs.expandedPayslipIds[pKey]);
                const previousNet = idx + 1 < payslips.length ? (Number(payslips[idx + 1].netSalary) || 0) : null;
                const netDelta = previousNet === null ? 0 : (Number(p.netSalary) || 0) - previousNet;
                const netTrendHtml = previousNet === null || Math.abs(netDelta) < 0.005 ? '' : `<span class="payslip-net-trend ${netDelta > 0 ? 'is-up' : 'is-down'}" title="${netDelta > 0 ? 'Subida' : 'Bajada'} de ${formatEuro(Math.abs(netDelta))} respecto a la nómina anterior" aria-label="${netDelta > 0 ? 'Subida' : 'Bajada'} de ${formatEuro(Math.abs(netDelta))} respecto a la nómina anterior"><span>${netDelta > 0 ? '↑' : '↓'}</span><small class="tabular">${formatEuro(Math.abs(netDelta))}</small></span>`;
                return `
                <div class="payslip-card flat-row ${isOpen ? 'is-expanded' : 'is-collapsed'} ${isLatest ? 'is-latest' : ''} ${isHighestNet ? 'is-highest' : ''}" data-payslip-card="${esc(pKey)}">
                  <div class="payslip-card-head" data-payslip-toggle="${esc(pKey)}">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0;flex:1">
                      <svg class="payslip-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
                      <strong style="font-size:0.93rem;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.periodLabel)}</strong>
                    </div>
                    <div class="payslip-card-head-meta" style="display:flex;align-items:center;justify-content:flex-end;gap:4px 6px;flex:0 1 auto;min-width:0;flex-wrap:wrap">
                      ${isLatest ? '<span class="payslip-latest-badge">Última</span>' : ''}
                      ${isHighestNet ? '<span class="payslip-highest-badge payslip-best-label" aria-label="Nómina más alta">★ Más alta</span>' : ''}
                      ${netTrendHtml}
                      <span class="tabular payslip-net" style="font-weight:800;font-size:0.95rem;color:var(--secondary)">${formatEuro(p.netSalary)}</span>
                    </div>
                  </div>
                  <div class="payslip-card-body">
                    <div class="accordion-inner" style="display:flex;flex-direction:column;gap:0.55rem">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                        <div style="font-size:0.76rem;color:var(--text-muted);overflow-wrap:anywhere">${esc(p.fileName)} · ${p.payPeriodsPerYear} pagas</div>
                        <div class="overflow-menu-wrap">
                          <button class="overflow-menu-btn" type="button" data-overflow-toggle aria-expanded="false" aria-label="Opciones de ${esc(p.periodLabel)}" title="Más opciones">${DOTS_ICON_SVG}</button>
                          <div class="overflow-menu-popover">
                            <button class="overflow-menu-item" type="button" data-payslip-edit="${idx}">
                              ${PENCIL_ICON_SVG}
                              Editar
                            </button>
                            ${hasBreakdown ? `
                              <button class="overflow-menu-item" type="button" data-payslip-load="${idx}">
                                <svg class="ico" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
                                Cargar en Sueldo
                              </button>
                            ` : ''}
                            <button class="overflow-menu-item" type="button" data-payslip-del="${idx}" style="color:var(--rose)" aria-label="Eliminar ${esc(p.periodLabel)}">
                              ${TRASH_ICON_SVG}
                              Eliminar
                            </button>
                          </div>
                        </div>
                      </div>
                      <div class="payslip-stats">
                        <div><div class="stat-label">Bruto</div><div class="stat-value tabular">${formatEuro(p.grossSalary)}</div></div>
                        <div><div class="stat-label">IRPF (${formatPercent(p.irpfRateApplied)}%)</div><div class="stat-value tabular" style="color:var(--rose)">${formatEuro(p.irpfWithheldAmount)}</div></div>
                        <div><div class="stat-label">Seg. Social</div><div class="stat-value tabular" style="color:var(--text-muted)">${formatEuro(p.socialSecurityAmount)}</div></div>
                      </div>
                      ${p.notes ? `<div style="font-size:0.76rem;color:var(--text-muted)">${esc(p.notes)}</div>` : ''}
                    </div>
                  </div>
                </div>
              `;
              }).join('')}
            </div>
          </div>
        </div>
      </div>

      <!-- IRPF RECOMMENDATION SECTION -->
      ${rec ? buildIrpfRecommendationHtml(rec) : `
        <div class="card flat-section">
          <div class="card-body">
            <div style="display:flex;align-items:center;gap:0.4rem">
              <div style="font-weight:700;font-size:1rem">IRPF recomendado para la Renta</div>
            </div>
            ${buildLegislationPanelHtml(false)}
          </div>
        </div>
      `}
    </div>
  `;

  bindPayslipsEvents(rec, avgSummary);
}

function normalizeConceptKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 60);
}

function classifyPayslipConceptKind(name, rawKind = '') {
  const k = String(rawKind || '').toLowerCase();
  if (k === 'fixed' || k === 'fijo') return 'fixed';
  if (k === 'variable' || k === 'var') return 'variable';
  const s = String(name || '');
  if (/nocturn|festiv|incentiv|comisi|hora\s*extra|horas\s*extra|bonus|prima|productiv|guardia|domingo|s[aá]bado|plus\s*turno|variable|otro/i.test(s)) {
    return 'variable';
  }
  return 'fixed';
}

function isExtraProrrateadaName(name) {
  return /extra\s*prorrat|paga\s*extra\s*prorrat|prorrat.*extra|p\.?\s*p\.?\s*extra/i.test(String(name || ''));
}

function normalizePayslipLineItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 60);
  if (!name) return null;
  const quantity = clamp(round2(Number(raw.quantity) || 0), 0, 10000);
  let rate = clamp(round4(Number(raw.rate) || 0), 0, 1e6);
  let amount = clamp(round2(Number(raw.amount) || 0), 0, 1e6);
  if (amount <= 0 && quantity > 0 && rate > 0) amount = round2(quantity * rate);
  else if (rate <= 0 && quantity > 0 && amount > 0) rate = round4(amount / quantity);
  if (amount <= 0.005) return null;
  const baremo = clamp(round4(Number(raw.baremo) || 0), 0, 1e6);
  const kind = classifyPayslipConceptKind(name, raw.kind);
  return { name, kind, amount, quantity, rate, baremo };
}

function extractNormalizedPayslipItems(bd, gross = 0) {
  if (!bd || typeof bd !== 'object') return [];
  const rawItems = Array.isArray(bd.items) ? bd.items : [];
  let items = rawItems.map(normalizePayslipLineItem).filter(Boolean);

  if (items.length === 0) {
    const base = clamp(round2(Number(bd.salarioBase) || 0), 0, 1e6);
    const comp = clamp(round2(Number(bd.complementos) || 0), 0, 1e6);
    const inc = clamp(round2(Number(bd.incentivos) || 0), 0, 1e6);
    const diasNoct = clamp(round2(Number(bd.diasNocturnidad) || 0), 0, 365);
    let rateNoct = clamp(round4(Number(bd.valorNocturnidad) || 0), 0, 1e5);
    let totNoct = clamp(round2(Number(bd.totalNocturnidad) || 0), 0, 1e6);
    if (totNoct <= 0 && diasNoct > 0 && rateNoct > 0) totNoct = round2(diasNoct * rateNoct);
    else if (rateNoct <= 0 && diasNoct > 0 && totNoct > 0) rateNoct = round4(totNoct / diasNoct);
    const diasFest = clamp(round2(Number(bd.diasFestivos) || 0), 0, 365);
    let rateFest = clamp(round4(Number(bd.valorFestivos) || 0), 0, 1e5);
    let totFest = clamp(round2(Number(bd.totalFestivos) || 0), 0, 1e6);
    if (totFest <= 0 && diasFest > 0 && rateFest > 0) totFest = round2(diasFest * rateFest);
    else if (rateFest <= 0 && diasFest > 0 && totFest > 0) rateFest = round4(totFest / diasFest);

    if (base > 0.005) items.push({ name: 'Salario base', kind: 'fixed', amount: base, quantity: 0, rate: 0, baremo: 0 });
    if (comp > 0.005) items.push({ name: 'Complementos fijos', kind: 'fixed', amount: comp, quantity: 0, rate: 0, baremo: 0 });
    if (inc > 0.005) items.push({ name: 'Incentivos / Otros', kind: 'variable', amount: inc, quantity: 0, rate: 0, baremo: 0 });
    if (totNoct > 0.005) items.push({ name: 'Nocturnidad', kind: 'variable', amount: totNoct, quantity: diasNoct, rate: rateNoct, baremo: 0 });
    if (totFest > 0.005) items.push({ name: 'Festivos', kind: 'variable', amount: totFest, quantity: diasFest, rate: rateFest, baremo: 0 });
  }

  const sumItems = round2(items.reduce((s, it) => s + it.amount, 0));
  if (items.length > 0 && gross > 0 && gross - sumItems > 1) {
    items.push({ name: 'Otros devengos', kind: 'variable', amount: round2(gross - sumItems), quantity: 0, rate: 0, baremo: 0 });
  }
  return items;
}

function computePayslipAveragesSummary(payslipsList, breakdownsMap) {
  const list = Array.isArray(payslipsList) ? payslipsList : [];
  if (list.length === 0) return null;

  let allGrossSum = 0;
  let allNetSum = 0;
  let allIrpfAmtSum = 0;
  let allSsSum = 0;
  let allIrpfRateSum = 0;
  let count12 = 0;
  let count14 = 0;

  let analyzedCount = 0;
  let sumBase = 0;
  let sumComp = 0;
  let sumInc = 0;
  let sumNoct = 0;
  let sumDiasNoct = 0;
  let sumRateNoct = 0;
  let rateNoctSamples = 0;
  let sumFest = 0;
  let sumDiasFest = 0;
  let sumRateFest = 0;
  let rateFestSamples = 0;
  let sumOtros = 0;
  let sumGrossA = 0;
  let sumNetA = 0;
  let sumIrpfAmtA = 0;
  let sumSsA = 0;
  let sumIrpfRateA = 0;
  let sumBaremoGeneral = 0;
  let baremoGeneralSamples = 0;

  const monthsWith = { base: 0, complementos: 0, incentivos: 0, nocturnidad: 0, festivos: 0, otros: 0 };
  const conceptBuckets = new Map();

  list.forEach(p => {
    const gross = clamp(Number(p.grossSalary) || 0, 0, 1e6);
    const net = clamp(Number(p.netSalary) || 0, 0, 1e6);
    const irpfAmt = clamp(Number(p.irpfWithheldAmount) || 0, 0, 1e6);
    const ssAmt = clamp(Number(p.socialSecurityAmount) || 0, 0, 1e6);
    const irpfRate = clamp(Number(p.irpfRateApplied) || 0, 0, 100);
    const per = Number(p.payPeriodsPerYear) === 14 ? 14 : 12;
    if (per === 14) count14++;
    else count12++;

    allGrossSum += gross;
    allNetSum += net;
    allIrpfAmtSum += irpfAmt;
    allSsSum += ssAmt;
    allIrpfRateSum += irpfRate;

    const bd = (breakdownsMap && p.id && breakdownsMap[p.id] && typeof breakdownsMap[p.id] === 'object')
      ? breakdownsMap[p.id]
      : null;
    if (!bd) return;

    const normalizedItems = extractNormalizedPayslipItems(bd, gross);
    if (normalizedItems.length === 0 && gross > 0) return;

    analyzedCount++;
    sumGrossA += gross;
    sumNetA += net;
    sumIrpfAmtA += irpfAmt;
    sumSsA += ssAmt;
    sumIrpfRateA += irpfRate;

    const bg = clamp(round4(Number(bd.baremoGeneral) || 0), 0, 1e6);
    if (bg > 0) { sumBaremoGeneral += bg; baremoGeneralSamples++; }

    // Deduplicate within the same payslip by normalized concept key so repeated lines merge cleanly
    const perSlipSeen = new Map();
    normalizedItems.forEach(it => {
      const key = `${it.kind}:${normalizeConceptKey(it.name)}`;
      const existing = perSlipSeen.get(key);
      if (existing) {
        existing.amount = round2(existing.amount + it.amount);
        existing.quantity = round2(existing.quantity + it.quantity);
        if (it.rate > 0 && existing.rate <= 0) existing.rate = it.rate;
        if (it.baremo > 0 && existing.baremo <= 0) existing.baremo = it.baremo;
      } else {
        perSlipSeen.set(key, { ...it, key });
      }
    });

    perSlipSeen.forEach(it => {
      let bucket = conceptBuckets.get(it.key);
      if (!bucket) {
        bucket = {
          key: it.key,
          name: it.name,
          kind: it.kind,
          sumAmount: 0,
          sumQty: 0,
          sumRateWeightedAmt: 0,
          sumRateWeightedQty: 0,
          sumRateSamples: 0,
          rateSamples: 0,
          sumBaremo: 0,
          baremoSamples: 0,
          count: 0
        };
        conceptBuckets.set(it.key, bucket);
      }
      bucket.sumAmount = round2(bucket.sumAmount + it.amount);
      bucket.count += 1;
      if (it.quantity > 0) {
        bucket.sumQty = round2(bucket.sumQty + it.quantity);
        bucket.sumRateWeightedAmt = round2(bucket.sumRateWeightedAmt + it.amount);
        bucket.sumRateWeightedQty = round2(bucket.sumRateWeightedQty + it.quantity);
      }
      if (it.rate > 0) {
        bucket.sumRateSamples = round4(bucket.sumRateSamples + it.rate);
        bucket.rateSamples += 1;
      }
      if (it.baremo > 0) {
        bucket.sumBaremo = round4(bucket.sumBaremo + it.baremo);
        bucket.baremoSamples += 1;
      }
    });

    // Maintain legacy summary buckets accurately
    const base = clamp(round2(Number(bd.salarioBase) || 0), 0, 1e6);
    const comp = clamp(round2(Number(bd.complementos) || 0), 0, 1e6);
    const inc = clamp(round2(Number(bd.incentivos) || 0), 0, 1e6);
    const diasNoct = clamp(round2(Number(bd.diasNocturnidad) || 0), 0, 365);
    const rateNoctRaw = clamp(round2(Number(bd.valorNocturnidad) || 0), 0, 1e5);
    let totalNoct = clamp(round2(Number(bd.totalNocturnidad) || 0), 0, 1e6);
    if (totalNoct <= 0 && diasNoct > 0 && rateNoctRaw > 0) totalNoct = round2(diasNoct * rateNoctRaw);
    const diasFest = clamp(round2(Number(bd.diasFestivos) || 0), 0, 365);
    const rateFestRaw = clamp(round2(Number(bd.valorFestivos) || 0), 0, 1e5);
    let totalFest = clamp(round2(Number(bd.totalFestivos) || 0), 0, 1e6);
    if (totalFest <= 0 && diasFest > 0 && rateFestRaw > 0) totalFest = round2(diasFest * rateFestRaw);
    const itemsSum = round2(base + comp + inc + totalNoct + totalFest);
    const otros = gross - itemsSum > 1 ? round2(gross - itemsSum) : 0;

    sumBase += base;
    sumComp += comp;
    sumInc += inc;
    sumNoct += totalNoct;
    sumDiasNoct += diasNoct;
    if (rateNoctRaw > 0) { sumRateNoct += rateNoctRaw; rateNoctSamples++; }
    sumFest += totalFest;
    sumDiasFest += diasFest;
    if (rateFestRaw > 0) { sumRateFest += rateFestRaw; rateFestSamples++; }
    sumOtros += otros;

    if (base > 0.005) monthsWith.base++;
    if (comp > 0.005) monthsWith.complementos++;
    if (inc > 0.005) monthsWith.incentivos++;
    if (totalNoct > 0.005) monthsWith.nocturnidad++;
    if (totalFest > 0.005) monthsWith.festivos++;
    if (otros > 0.005) monthsWith.otros++;
  });

  const totalCount = list.length;
  const periods = uiPrefs.annualPeriodsOverride === 14
    ? 14
    : (uiPrefs.annualPeriodsOverride === 12 ? 12 : (count14 > count12 ? 14 : 12));

  const allAvgGross = round2(allGrossSum / totalCount);
  const allAvgNet = round2(allNetSum / totalCount);
  const allAvgIrpfAmt = round2(allIrpfAmtSum / totalCount);
  const allAvgSsAmt = round2(allSsSum / totalCount);
  const allAvgIrpfPct = allGrossSum > 0 ? round2((allIrpfAmtSum / allGrossSum) * 100) : round2(allIrpfRateSum / totalCount);
  const allAvgSsPct = allGrossSum > 0 ? round2((allSsSum / allGrossSum) * 100) : 0;

  if (analyzedCount === 0) {
    return {
      totalCount,
      analyzedCount: 0,
      missingBreakdownCount: totalCount,
      periods,
      allAvgGross,
      allAvgNet,
      allAvgIrpfAmt,
      allAvgSsAmt,
      allAvgIrpfPct,
      allAvgSsPct,
      fixedItems: [],
      variableItems: [],
      avgBaremoGeneral: 0
    };
  }

  const fixedItems = [];
  const variableItems = [];
  conceptBuckets.forEach(b => {
    const avgMonthly = round2(b.sumAmount / analyzedCount);
    if (avgMonthly <= 0.005) return;
    const avgQty = b.sumQty > 0 ? round2(b.sumQty / analyzedCount) : 0;
    const avgRate = b.sumRateWeightedQty > 0
      ? round2(b.sumRateWeightedAmt / b.sumRateWeightedQty)
      : (b.rateSamples > 0 ? round2(b.sumRateSamples / b.rateSamples) : 0);
    const avgBaremo = b.baremoSamples > 0 ? round4(b.sumBaremo / b.baremoSamples) : 0;
    const isExtraProrrateada = isExtraProrrateadaName(b.name);
    const itemPeriods = (b.kind === 'fixed' && !isExtraProrrateada) ? periods : 12;
    const avgAnnual = (b.kind === 'variable' && avgQty > 0 && avgRate > 0)
      ? round2(avgQty * avgRate * 12)
      : round2(avgMonthly * itemPeriods);
    const inferredRole = inferSimItemRoleByName(b.name, isExtraProrrateada ? 'extra_prorrateada' : '');
    const entry = {
      key: b.key,
      name: b.name,
      kind: b.kind,
      avgMonthly,
      avgAnnual,
      periods: itemPeriods,
      count: b.count,
      totalAnalyzed: analyzedCount,
      avgQty,
      avgRate,
      avgBaremo,
      isExtraProrrateada,
      isAnticipo: inferredRole === 'anticipo',
      isComplemento: inferredRole === 'complemento'
    };
    if (b.kind === 'variable') variableItems.push(entry);
    else fixedItems.push(entry);
  });
  fixedItems.sort((a, b) => b.avgMonthly - a.avgMonthly);
  variableItems.sort((a, b) => b.avgMonthly - a.avgMonthly);

  const avgFixedTotal = round2(fixedItems.reduce((s, it) => s + it.avgMonthly, 0));
  const avgVariableTotal = round2(variableItems.reduce((s, it) => s + it.avgMonthly, 0));
  const avgItemsTotal = round2(avgFixedTotal + avgVariableTotal);
  const annFixed = round2(fixedItems.reduce((s, it) => s + it.avgAnnual, 0));
  const annVariable = round2(variableItems.reduce((s, it) => s + it.avgAnnual, 0));

  const avgBase = round2(sumBase / analyzedCount);
  const avgComplementos = round2(sumComp / analyzedCount);
  const avgIncentivos = round2(sumInc / analyzedCount);
  const avgTotalNoct = round2(sumNoct / analyzedCount);
  const avgDiasNoct = round2(sumDiasNoct / analyzedCount);
  const avgRateNoct = sumDiasNoct > 0
    ? round2(sumNoct / sumDiasNoct)
    : (rateNoctSamples > 0 ? round2(sumRateNoct / rateNoctSamples) : 0);
  const avgTotalFest = round2(sumFest / analyzedCount);
  const avgDiasFest = round2(sumDiasFest / analyzedCount);
  const avgRateFest = sumDiasFest > 0
    ? round2(sumFest / sumDiasFest)
    : (rateFestSamples > 0 ? round2(sumRateFest / rateFestSamples) : 0);
  const avgOtros = round2(sumOtros / analyzedCount);
  const avgGrossAnalyzed = round2(sumGrossA / analyzedCount);
  const avgNetAnalyzed = round2(sumNetA / analyzedCount);
  const avgIrpfPct = sumGrossA > 0 ? round2((sumIrpfAmtA / sumGrossA) * 100) : round2(sumIrpfRateA / analyzedCount);
  const avgSsPct = sumGrossA > 0 ? round2((sumSsA / sumGrossA) * 100) : allAvgSsPct;
  const avgBaremoGeneral = baremoGeneralSamples > 0 ? round4(sumBaremoGeneral / baremoGeneralSamples) : 0;

  const fixedPct = avgItemsTotal > 0 ? Math.round((avgFixedTotal / avgItemsTotal) * 100) : 0;
  const varPct = avgItemsTotal > 0 ? Math.max(0, 100 - fixedPct) : 0;

  const annBase = round2(avgBase * periods);
  const annComp = round2(avgComplementos * periods);
  const annInc = round2(avgIncentivos * 12);
  const annNoct = avgDiasNoct > 0 && avgRateNoct > 0 ? round2(avgDiasNoct * avgRateNoct * 12) : round2(avgTotalNoct * 12);
  const annFest = avgDiasFest > 0 && avgRateFest > 0 ? round2(avgDiasFest * avgRateFest * 12) : round2(avgTotalFest * 12);
  const annOtros = round2(avgOtros * 12);

  return {
    totalCount,
    analyzedCount,
    missingBreakdownCount: totalCount - analyzedCount,
    periods,
    allAvgGross,
    allAvgNet,
    allAvgIrpfAmt,
    allAvgSsAmt,
    allAvgIrpfPct,
    allAvgSsPct,
    fixedItems,
    variableItems,
    avgBaremoGeneral,
    avgBase,
    avgComplementos,
    avgFixedTotal,
    avgIncentivos,
    avgTotalNoct,
    avgDiasNoct,
    avgRateNoct,
    avgTotalFest,
    avgDiasFest,
    avgRateFest,
    avgOtros,
    avgVariableTotal,
    avgItemsTotal,
    avgGrossAnalyzed,
    avgNetAnalyzed,
    avgIrpfPct,
    avgSsPct,
    fixedPct,
    varPct,
    monthsWith,
    annualProjection: {
      base: annBase,
      complementos: annComp,
      fixed: annFixed,
      incentivos: annInc,
      nocturnidad: annNoct,
      festivos: annFest,
      otros: annOtros,
      variable: annVariable,
      total: round2(annFixed + annVariable)
    }
  };
}

function buildPayslipAveragesHtml(avg) {
  if (!avg) return '';
  const isOpen = Boolean(uiPrefs.payslipAveragesExpanded);
  const headerVal = avg.analyzedCount > 0 ? `${formatEuro(avg.avgGrossAnalyzed)}/mes` : `${formatEuro(avg.allAvgGross)}/mes`;
  const fmtUnits = n => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const renderGroupList = (items, emptyText, accentColor) => {
    if (!items || items.length === 0) {
      return `<div style="padding:0.55rem 0.7rem;font-size:0.76rem;color:var(--text-muted)">${esc(emptyText)}</div>`;
    }
    return items.map(it => {
      const metaParts = [];
      if (it.avgQty > 0 && it.avgRate > 0) metaParts.push(`${fmtUnits(it.avgQty)} u × ${formatEuro(it.avgRate)}/u`);
      if (it.avgBaremo > 0) metaParts.push(`Baremo ${formatBaremo(it.avgBaremo)}`);
      if (it.isExtraProrrateada) metaParts.push('Prorr. 12m');
      else if (it.kind === 'fixed' && it.periods === 14) metaParts.push('14 pagas');
      metaParts.push(`${it.count}/${it.totalAnalyzed} nóm.`);
      const tag = it.isAnticipo
        ? `<span class="subtle-meta-text"> · Anticipo</span>`
        : (it.isExtraProrrateada ? `<span class="subtle-meta-text"> · Extra</span>` : (it.isComplemento ? `<span class="subtle-meta-text"> · Compl.</span>` : ''));
      return `
        <div class="pay-avg-row">
          <div class="pay-avg-row-main">
            <div class="pay-avg-row-name">${esc(it.name)}${tag}</div>
            <div class="pay-avg-row-meta tabular">${esc(metaParts.join(' · '))}</div>
          </div>
          <div class="pay-avg-row-val tabular">
            <span class="pay-avg-row-amt" style="color:${accentColor}">${formatEuro(it.avgMonthly)}</span>
            <span class="pay-avg-row-ann">${formatEuro(it.avgAnnual)}/año</span>
          </div>
        </div>
      `;
    }).join('');
  };

  let bodyHtml = '';
  if (avg.analyzedCount > 0) {
    bodyHtml = `
      <div style="display:flex;flex-direction:column;gap:6px">
        <div style="display:flex;justify-content:space-between;font-size:0.75rem;color:var(--text-muted);gap:8px;flex-wrap:wrap">
          <span>Fijo <strong class="tabular" style="color:var(--primary)">${avg.fixedPct}%</strong></span>
          <span>Variable <strong class="tabular" style="color:var(--text-main)">${avg.varPct}%</strong></span>
        </div>
        <div style="height:8px;border-radius:999px;overflow:hidden;display:flex;background:var(--bg-subtle);border:1px solid var(--border)">
          <div style="width:${avg.fixedPct}%;background:var(--primary);transition:width 0.25s"></div>
          <div style="width:${avg.varPct}%;background:var(--chart-c3);transition:width 0.25s"></div>
        </div>
      </div>

      <div class="pay-avg-group">
        <div class="pay-avg-group-head">
          <span style="color:var(--primary)">Montos fijos (${avg.fixedItems.length})</span>
          <span class="tabular" style="color:var(--primary)">${formatEuro(avg.avgFixedTotal)}/mes · ${formatEuro(avg.annualProjection.fixed)}/año</span>
        </div>
        <div class="pay-avg-list">
          ${renderGroupList(avg.fixedItems, 'Sin conceptos fijos detectados.', 'var(--text)')}
        </div>
      </div>

      <div class="pay-avg-group">
        <div class="pay-avg-group-head">
          <span style="color:var(--text-main)">Ítems variables (${avg.variableItems.length})</span>
          <span class="tabular" style="color:var(--text-muted)">${formatEuro(avg.avgVariableTotal)}/mes · ${formatEuro(avg.annualProjection.variable)}/año</span>
        </div>
        <div class="pay-avg-list">
          ${renderGroupList(avg.variableItems, 'Sin conceptos variables detectados.', 'var(--text)')}
        </div>
      </div>

      <div class="ai-extract-grid">
        <div class="ai-stat-tile">
          <div class="stat-label">Bruto medio</div>
          <div class="stat-value tabular">${formatEuro(avg.avgGrossAnalyzed)}</div>
          <div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px">${formatEuro(avg.annualProjection.total)}/año est.</div>
        </div>
        <div class="ai-stat-tile">
          <div class="stat-label">Neto medio</div>
          <div class="stat-value tabular" style="color:var(--secondary)">${formatEuro(avg.avgNetAnalyzed)}</div>
          <div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px">IRPF ${formatPercent(avg.avgIrpfPct)}% · SS ${formatPercent(avg.avgSsPct)}%</div>
        </div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-emerald" id="btn-apply-avg-to-sim" type="button" style="flex:1;min-width:200px;min-height:48px">
          <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>
          Usar promedios en Simulador
        </button>
        <button class="btn btn-tonal" id="btn-copy-avg-summary" type="button" style="min-height:48px">
          Copiar resumen
        </button>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="ai-extract-grid">
        <div class="ai-stat-tile"><div class="stat-label">Bruto medio</div><div class="stat-value tabular">${formatEuro(avg.allAvgGross)}</div></div>
        <div class="ai-stat-tile"><div class="stat-label">IRPF (${formatPercent(avg.allAvgIrpfPct)}%)</div><div class="stat-value tabular" style="color:var(--rose)">${formatEuro(avg.allAvgIrpfAmt)}</div></div>
        <div class="ai-stat-tile"><div class="stat-label">Seg. Social (${formatPercent(avg.allAvgSsPct)}%)</div><div class="stat-value tabular" style="color:var(--text-muted)">${formatEuro(avg.allAvgSsAmt)}</div></div>
        <div class="ai-stat-tile"><div class="stat-label">Neto medio</div><div class="stat-value tabular" style="color:var(--secondary)">${formatEuro(avg.allAvgNet)}</div></div>
      </div>
    `;
  }

  return `
    <div class="card flat-section">
      <div class="card-header collapsible ${isOpen ? 'open' : ''}" id="toggle-payslip-averages">
        <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
          <div class="card-header-title">Promedios por concepto</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="payslip-annual-average tabular">Neto anual medio ${formatEuro((avg.analyzedCount > 0 ? avg.avgNetAnalyzed : avg.allAvgNet) * avg.periods)}</span>
          <span class="header-inline-total muted tabular">${esc(headerVal)}</span>
          <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
            <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
          </svg>
        </div>
      </div>
      <div class="accordion-body ${isOpen ? '' : 'is-collapsed'}" id="payslip-averages-collapse">
        <div class="accordion-inner">
          <div class="card-body">
            ${bodyHtml}
          </div>
        </div>
      </div>
    </div>
  `;
}

function applyPayslipAveragesToSimulator(avg) {
  if (!avg || avg.analyzedCount === 0) {
    showToast('Necesitas al menos una nómina analizada con desglose');
    return false;
  }
  const periods = avg.periods === 14 ? 14 : 12;
  const allGroups = [...(avg.fixedItems || []), ...(avg.variableItems || [])];
  const hasAnticipo = allGroups.some(it => it.isAnticipo && it.avgMonthly > 0.005);
  const hasBaremoGeneral = (Number(avg.avgBaremoGeneral) || 0) > 0;
  const items = [];

  allGroups.forEach(it => {
    if (!it || it.avgMonthly <= 0.005) return;
    const role = it.isAnticipo ? 'anticipo' : (it.isComplemento ? 'complemento' : 'none');

    if (it.isExtraProrrateada && hasAnticipo) {
      items.push(defaultSimulatorItem({
        name: it.name,
        kind: 'fixed',
        mode: 'extra_prorrateada',
        simRole: 'none',
        amount: it.avgMonthly,
        periods: 12
      }));
    } else if (hasBaremoGeneral && hasAnticipo && it.avgBaremo > 0 && !it.isAnticipo) {
      items.push(defaultSimulatorItem({
        name: it.name,
        kind: it.kind,
        mode: 'baremo_ratio',
        simRole: role,
        baremo: it.avgBaremo,
        amount: it.avgMonthly,
        periods: it.kind === 'fixed' && !it.isExtraProrrateada ? periods : 12
      }));
    } else if (it.kind === 'variable' && it.avgQty > 0 && it.avgRate > 0) {
      items.push(defaultSimulatorItem({
        name: it.name,
        kind: 'variable',
        mode: 'qty_monthly',
        simRole: 'none',
        quantity: it.avgQty,
        rate: it.avgRate
      }));
    } else {
      items.push(defaultSimulatorItem({
        name: it.name,
        kind: it.kind,
        mode: 'monthly',
        simRole: role,
        amount: it.avgMonthly,
        periods: it.kind === 'fixed' && !it.isExtraProrrateada ? periods : 12
      }));
    }
  });

  if (items.length === 0) {
    showToast('No se encontraron importes mayores a 0 € en el desglose');
    return false;
  }

  simulatorState.currentItems = items;
  simulatorState.currentUseBreakdown = true;
  simulatorState.currentPeriods = periods;
  if (hasBaremoGeneral) {
    simulatorState.currentBaremoGeneral = round4(avg.avgBaremoGeneral);
    if (simulatorState.offerBaremoGeneral <= 0) {
      simulatorState.offerBaremoGeneral = simulatorState.currentBaremoGeneral;
    }
  }
  simulatorState.currentGrossAnnual = computeSimulatorBreakdownTotals(items, simulatorState.currentBaremoGeneral).total;
  if (avg.avgSsPct > 0) {
    simulatorState.currentSsPct = round2(clamp(avg.avgSsPct, 0, 40));
    simulatorState.offerSsPct = simulatorState.currentSsPct;
  }
  if (simulatorState.offerGrossAnnual <= 0) {
    simulatorState.offerGrossAnnual = simulatorState.currentGrossAnnual;
  }
  editingSimItemKey = null;
  uiPrefs.simCurBreakdownExpanded = true;
  saveUiPrefs();
  saveSimulatorState();

  const simVisible = getVisibleTabs().some(t => t.key === 'SIMULADOR');
  if (simVisible) {
    switchTab('SIMULADOR');
    showToast(`Promedios de ${avg.analyzedCount} nómina(s) cargados en Simulador (${items.length} ítems)`);
  } else {
    showToast(`Promedios cargados en Simulador (${formatEuro(simulatorState.currentGrossAnnual)}/año)`);
  }
  return true;
}

function buildPayslipAveragesCopyText(avg) {
  if (!avg || avg.analyzedCount === 0) return '';
  const fmtU = n => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const lines = [`Promedios de nóminas (${avg.analyzedCount} con desglose automático):`];
  if (avg.avgBaremoGeneral > 0) lines.push(`- Baremo general medio: ${formatBaremo(avg.avgBaremoGeneral)}`);
  lines.push(`- Montos fijos (${formatEuro(avg.avgFixedTotal)}/mes · ${formatEuro(avg.annualProjection.fixed)}/año):`);
  (avg.fixedItems || []).forEach(it => {
    lines.push(`  · ${it.name}: ${formatEuro(it.avgMonthly)}/mes (${formatEuro(it.avgAnnual)}/año)`);
  });
  lines.push(`- Ítems variables (${formatEuro(avg.avgVariableTotal)}/mes · ${formatEuro(avg.annualProjection.variable)}/año):`);
  (avg.variableItems || []).forEach(it => {
    const qtyTxt = it.avgQty > 0 && it.avgRate > 0 ? ` (${fmtU(it.avgQty)} u × ${formatEuro(it.avgRate)}/u)` : '';
    lines.push(`  · ${it.name}: ${formatEuro(it.avgMonthly)}/mes${qtyTxt} [${it.count}/${it.totalAnalyzed}]`);
  });
  lines.push(`- Bruto medio: ${formatEuro(avg.avgGrossAnalyzed)}/mes · Proyección anual: ${formatEuro(avg.annualProjection.total)}`);
  lines.push(`- Neto medio: ${formatEuro(avg.avgNetAnalyzed)}/mes · IRPF ${formatPercent(avg.avgIrpfPct)}% · SS ${formatPercent(avg.avgSsPct)}%`);
  return lines.join('\n');
}

function buildAiExtractionHtml(ext) {
  const items = extractNormalizedPayslipItems(ext, Number(ext.grossSalary) || 0);
  const fixedList = items.filter(it => it.kind === 'fixed');
  const varList = items.filter(it => it.kind === 'variable');
  const fmtU = n => (Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  const renderMiniList = list => list.map(it => {
    const sub = [
      it.quantity > 0 && it.rate > 0 ? `${fmtU(it.quantity)} × ${formatEuro(it.rate)}` : '',
      it.baremo > 0 ? `baremo ${formatBaremo(it.baremo)}` : ''
    ].filter(Boolean).join(' · ');
    return `
      <div class="pay-avg-row">
        <div class="pay-avg-row-main">
          <div class="pay-avg-row-name">${esc(it.name)}</div>
          ${sub ? `<div class="pay-avg-row-meta tabular">${esc(sub)}</div>` : ''}
        </div>
        <div class="pay-avg-row-val tabular"><span class="pay-avg-row-amt">${formatEuro(it.amount)}</span></div>
      </div>
    `;
  }).join('');

  return `
    <div style="border-top:1px solid var(--border);padding-top:0.8rem;display:flex;flex-direction:column;gap:0.6rem">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div>
          <div style="font-weight:700;font-size:0.9rem">Desglose extraído: ${esc(ext.periodLabel)}</div>
          <div style="font-size:0.75rem;color:var(--text-muted)">${esc(ext.fileName)} · ${items.length} conceptos detectados automáticamente${Number(ext.baremoGeneral) > 0 ? ` · Baremo ${esc(formatBaremo(ext.baremoGeneral))}` : ''}</div>
        </div>
        <button class="btn btn-emerald" id="btn-load-extracted-to-salary" type="button">
          <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
          Cargar importes en 1. Sueldo
        </button>
      </div>
      ${fixedList.length > 0 ? `
        <div class="pay-avg-group">
          <div class="pay-avg-group-head">
            <span style="color:var(--primary)">Montos fijos (${fixedList.length})</span>
            <span class="tabular" style="color:var(--primary)">${formatEuro(fixedList.reduce((s, x) => s + x.amount, 0))}</span>
          </div>
          <div class="pay-avg-list">${renderMiniList(fixedList)}</div>
        </div>
      ` : ''}
      ${varList.length > 0 ? `
        <div class="pay-avg-group">
          <div class="pay-avg-group-head">
            <span style="color:var(--text-main)">Ítems variables (${varList.length})</span>
            <span class="tabular" style="color:var(--text-muted)">${formatEuro(varList.reduce((s, x) => s + x.amount, 0))}</span>
          </div>
          <div class="pay-avg-list">${renderMiniList(varList)}</div>
        </div>
      ` : ''}
      <div class="ai-extract-grid">
        <div class="ai-stat-tile"><div class="stat-label">Base cotización</div><div class="stat-value tabular">${formatEuro(ext.baseCotizacion)}</div></div>
      </div>
    </div>
  `;
}

function buildAiAuditReportHtml(rep) {
  const st = rep.auditStatus === 'BAJA' ? 'low' : (rep.auditStatus === 'EXCESIVA' ? 'high' : 'optimal');
  const badgeTitle = rep.auditStatus === 'BAJA'
    ? 'Atención: Retención IRPF baja (riesgo de pagar en la Renta)'
    : rep.auditStatus === 'EXCESIVA'
      ? 'Retención IRPF excesiva (te retienen de más mes a mes)'
      : 'Retención IRPF óptima (equilibrada con los tramos)';
  const badgeColor = rep.auditStatus === 'BAJA' ? 'var(--rose)' : (rep.auditStatus === 'EXCESIVA' ? 'var(--primary)' : 'var(--secondary)');

  return `
    <div class="ai-verdict-banner ${st}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <strong style="font-size:0.9rem;color:${badgeColor};flex:1;min-width:180px">${badgeTitle}</strong>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
          <span class="pill-badge badge-primary tabular">Óptimo empresa: ${formatPercent(rep.recommendedIrpfRate)}%</span>
          <button class="btn" id="btn-clear-ai-audit" type="button" title="Eliminar auditoría" style="min-height:30px;padding:0.2rem 0.55rem;font-size:0.74rem;color:var(--text-muted)">
            <svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
            Eliminar
          </button>
        </div>
      </div>
      <div style="font-size:0.83rem;line-height:1.45">${esc(rep.auditSummary)}</div>
      ${rep.bracketExplanation ? `<div style="font-size:0.78rem;color:var(--text-muted);line-height:1.4">${esc(rep.bracketExplanation)}</div>` : ''}
      ${rep.actionRecommendation ? `<div style="font-size:0.8rem;font-weight:600">Recomendación: ${esc(rep.actionRecommendation)}</div>` : ''}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px">
        <span style="font-size:0.75rem;color:var(--text-muted)">
          IRPF actual: <strong>${formatPercent(rep.currentAverageIrpfRate ?? 0)}%</strong> · Bruto anual proyectado: <strong class="tabular">${formatEuro(rep.projectedAnnualGross ?? 0)}</strong>
        </span>
        <button class="btn btn-primary" id="btn-apply-ai-optimal-irpf" type="button" style="min-height:36px;padding:0.35rem 0.8rem;font-size:0.78rem">
          Aplicar ${formatPercent(rep.recommendedIrpfRate)}% en 1. Sueldo
        </button>
      </div>
    </div>
  `;
}

function applyExtractedBreakdownToSalary(ext) {
  if (!ext) return;
  commitPendingTypingSnapshot();
  pushUndoSnapshot(financeState);

  const baseSalary = clamp(round2(Number(ext.salarioBase) || 0), 0, 1e6);
  const complements = clamp(round2(Number(ext.complementos) || 0), 0, 1e6);
  const daysNight = Math.round(clamp(Number(ext.diasNocturnidad) || 0, 0, 365));
  const totalNight = clamp(round2(Number(ext.totalNocturnidad) || 0), 0, 1e6);
  const rateNight = daysNight > 0
    ? clamp(round2(Number(ext.valorNocturnidad) || (totalNight / daysNight)), 0, 1e5)
    : clamp(round2(Number(ext.valorNocturnidad) || financeState.earnings[2]?.rate || 0), 0, 1e5);

  const daysHoliday = Math.round(clamp(Number(ext.diasFestivos) || 0, 0, 365));
  const totalHoliday = clamp(round2(Number(ext.totalFestivos) || 0), 0, 1e6);
  const rateHoliday = daysHoliday > 0
    ? clamp(round2(Number(ext.valorFestivos) || (totalHoliday / daysHoliday)), 0, 1e5)
    : clamp(round2(Number(ext.valorFestivos) || financeState.earnings[3]?.rate || 0), 0, 1e5);

  const incentives = clamp(round2(Number(ext.incentivos) || 0), 0, 1e6);

  // If Gemini returned only gross without base breakdown, fallback base = gross - other detected earnings
  const detectedSum = baseSalary + complements + (daysNight * rateNight) + (daysHoliday * rateHoliday) + incentives;
  const effectiveBase = (baseSalary === 0 && (Number(ext.grossSalary) || 0) > 0 && detectedSum < Number(ext.grossSalary))
    ? clamp(round2(Number(ext.grossSalary) - detectedSum), 0, 1e6)
    : baseSalary;

  const newEarnings = [
    { id: financeState.earnings[0]?.id || 'earn_0', name: 'Complementos', type: 'fixed', amount: complements, quantity: 0, rate: 0 },
    { id: financeState.earnings[1]?.id || 'earn_1', name: 'Salario base', type: 'fixed', amount: effectiveBase, quantity: 0, rate: 0 },
    { id: financeState.earnings[2]?.id || 'earn_2', name: 'Nocturnidad', type: 'quantity_rate', amount: 0, quantity: daysNight, rate: rateNight },
    { id: financeState.earnings[3]?.id || 'earn_3', name: 'Festivos', type: 'quantity_rate', amount: 0, quantity: daysHoliday, rate: rateHoliday },
    { id: financeState.earnings[4]?.id || 'earn_4', name: 'Incentivos / Otros', type: 'fixed', amount: incentives, quantity: 0, rate: 0 }
  ];
  financeState.earnings = newEarnings;

  const irpfPct = clamp(round2(Number(ext.irpfRateApplied) || 0), 0, 100);
  if (irpfPct > 0) {
    const idx = financeState.deductions.findIndex(d => d.name.toLowerCase().includes('irpf'));
    if (idx >= 0) {
      financeState.deductions[idx].type = 'percentage';
      financeState.deductions[idx].value = irpfPct;
    } else {
      financeState.deductions.unshift({ id: uid('ded'), name: 'IRPF', type: 'percentage', value: irpfPct });
    }
  }

  saveFinanceState(true);
  showToast('Importes cargados en 1. Sueldo y sincronizados');
}

function buildIrpfRecommendationHtml(rec) {
  const bal = rec.estimatedRentaBalanceWithCurrentRate;
  const balText = bal > 0 ? `+ ${formatEuro(bal)} (a pagar)` : (bal < 0 ? `− ${formatEuro(-bal)} (a devolver)` : '0,00 € (cuadrada)');
  const balColor = bal > 0 ? 'var(--rose-vibrant)' : 'var(--secondary-vibrant)';
  const showCatchUp = rec.catchUpIrpfRateRemainingYear !== null && rec.payslipCount < rec.annualPeriodsUsed && rec.catchUpIrpfRateRemainingYear > rec.recommendedIrpfRate + 0.05;


  return `
    <div class="ledger-card flat-section mobile-collapsible hide-toggle-val-when-open ${isMobileLedgerOpen('irpf') ? 'is-open' : ''}">
      ${renderMobileLedgerToggle('irpf', 'IRPF recomendado', `${formatPercent(rec.recommendedIrpfRate)}%`, 'Ver estimación de la Renta')}
      <div class="ledger-collapsible-body">
        <div class="ledger-header">
          <div style="display:flex;align-items:center;gap:0.4rem;min-width:0">
            <div class="ledger-title">IRPF recomendado para la Renta</div>
          </div>
        </div>

        <div>
          <div class="ledger-line-label" style="font-size:0.75rem;margin-bottom:6px">Situación de pagadores en el año</div>
          <div class="dark-pill-group">
            <button class="dark-pill ${uiPrefs.payersMode === 'ONE_PAYER' ? 'active' : ''}" data-payers="ONE_PAYER">1 pagador</button>
            <button class="dark-pill ${uiPrefs.payersMode === 'MULTIPLE_PAYERS' ? 'active' : ''}" data-payers="MULTIPLE_PAYERS">2 o más pagadores</button>
          </div>
        </div>

        <div>
          <div class="ledger-line-label" style="font-size:0.75rem;margin-bottom:6px">Pagas anuales estimadas</div>
          <div class="dark-pill-group">
            <button class="dark-pill ${(uiPrefs.annualPeriodsOverride ?? (rec.annualPeriodsUsed === 14 ? 14 : 12)) === 12 ? 'active' : ''}" data-periods="12">12 pagas</button>
            <button class="dark-pill ${(uiPrefs.annualPeriodsOverride ?? (rec.annualPeriodsUsed === 14 ? 14 : 12)) === 14 ? 'active' : ''}" data-periods="14">14 pagas</button>
          </div>
        </div>

        <div class="ledger-hero">
          <div>
            <div class="ledger-hero-kicker">IRPF RECOMENDADO EN NÓMINA</div>
            <div class="ledger-hero-sub">${rec.mustFileRentaByIncome ? 'Obligado a declarar' : 'No supera umbral general'}</div>
          </div>
          <div class="ledger-hero-amount tabular" style="font-size:1.75rem">${formatPercent(rec.recommendedIrpfRate)}%</div>
        </div>

        <div class="ledger-divider"></div>

        <div class="ledger-line">
          <span class="ledger-line-label">Bruto anual estimado (${rec.annualPeriodsUsed} pagas)</span>
          <span class="ledger-line-val tabular" style="color:var(--secondary-vibrant)">${formatEuro(rec.estimatedAnnualGross)}</span>
        </div>
        <div class="ledger-line">
          <span class="ledger-line-label">Seg. Social anual estimada</span>
          <span class="ledger-line-val tabular" style="color:var(--ledger-text-muted)">− ${formatEuro(rec.estimatedAnnualSocialSecurity)}</span>
        </div>
        <div class="ledger-line">
          <span class="ledger-line-label">Cuota IRPF anual estimada (${esc(getIrpfDatasetStatus(taxRules).label)})</span>
          <span class="ledger-line-val tabular">${formatEuro(rec.estimatedAnnualIrpfTax)}</span>
        </div>
        <div class="ledger-line">
          <span class="ledger-line-label">Retención media en tus nóminas</span>
          <span class="ledger-line-val tabular" style="color:var(--ledger-text)">${formatPercent(rec.currentAverageIrpfRate)}%</span>
        </div>
        <div class="ledger-line">
          <span class="ledger-line-label">Resultado Renta con la retención actual</span>
          <span class="ledger-line-val tabular" style="color:${balColor}">${esc(balText)}</span>
        </div>

        ${showCatchUp ? `
          <div class="ledger-line">
            <span class="ledger-line-label" style="color:var(--rose-vibrant)">Ajuste resto del año</span>
            <span class="ledger-line-val tabular" style="color:var(--rose-vibrant)">${formatPercent(rec.catchUpIrpfRateRemainingYear)}%</span>
          </div>
        ` : ''}

        <button class="btn btn-emerald btn-block" id="btn-apply-irpf">
          <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
          Aplicar ${formatPercent(rec.recommendedIrpfRate)}% de IRPF en Sueldo
        </button>

        ${buildLegislationPanelHtml(true)}
      </div>
    </div>
  `;
}

function buildLegislationPanelHtml(isDarkPanel) {
  const isChecking = legislationSyncState.status === 'checking';
  let prev = 0;
  const status = getIrpfDatasetStatus(taxRules);
  const bracketRows = combinedIrpfBrackets(taxRules).map(b => {
    let label = '';
    if (b.upToEuro === null) {
      label = `Desde ${formatEuro(prev)}`;
    } else {
      label = `De ${formatEuro(prev)} a ${formatEuro(b.upToEuro)}`;
      prev = b.upToEuro;
    }
    return `<div style="display:flex;justify-content:space-between;font-size:0.76rem">
      <span style="opacity:0.8">${esc(label)}</span>
      <strong class="tabular">${formatPercent(b.ratePercent)}%</strong>
    </div>`;
  }).join('');

  return `
    <div class="irpf-panel ${isDarkPanel ? '' : 'light'}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <div>
          <div style="font-weight:700;font-size:0.88rem">Normativa IRPF ${taxRules.taxYear} · ${esc(status.community.label)}</div>
          <div style="font-size:0.74rem;opacity:0.75">${esc(status.label)} · ${esc(taxRules.lastUpdatedLabel)}</div>
          ${status.warning ? `<div style="font-size:0.74rem;font-weight:700">${esc(status.warning)}</div>` : ''}
          ${taxRules.updateError ? `<div style="font-size:0.74rem;opacity:0.85">Último intento: ${esc(taxRules.updateError)}</div>` : ''}
          <div style="font-size:0.74rem;opacity:0.75">Escalas: comprobación automática diaria en Guía Fiscal (CC BY 4.0). Mínimos y parámetros: versionados en la app.</div>
        </div>
        <button class="${isDarkPanel ? 'btn-ledger-outline' : 'btn btn-tonal'}" id="btn-refresh-irpf" ${isChecking ? 'disabled' : ''}>
          ${isChecking ? `<span class="spinner"></span> Consultando...` : `
            <svg class="ico" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
            Comprobar tablas
          `}
        </button>
        <button class="${isDarkPanel ? 'btn-ledger-outline' : 'btn btn-ghost'}" id="btn-refresh-irpf-params" ${isChecking ? 'disabled' : ''} title="Consultar mínimos y parámetros con tu clave de Gemini">
          Parámetros con IA
        </button>
      </div>

      ${legislationSyncState.status === 'error' ? `
        <div class="alert-box alert-error">
          <span>${esc(legislationSyncState.error)}</span>
          <button class="icon-btn" id="btn-dismiss-leg-err" style="width:30px;height:30px;color:var(--rose)">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>
        </div>
      ` : ''}

      <button type="button" id="btn-toggle-brackets" style="appearance:none;border:none;background:transparent;color:${isDarkPanel ? 'var(--secondary-vibrant)' : 'var(--primary)'};font-size:0.8rem;font-weight:700;display:flex;align-items:center;justify-content:space-between;width:100%;cursor:pointer;padding:4px 0">
        <span>${uiPrefs.showBrackets ? 'Ocultar tramos y umbrales aplicados' : 'Ver tramos y umbrales aplicados'}</span>
        <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="${uiPrefs.showBrackets ? 'M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z' : 'M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z'}"/></svg>
      </button>

      ${uiPrefs.showBrackets ? `
        <div style="border-top:1px solid ${isDarkPanel ? 'var(--ledger-secondary)' : 'var(--border)'};padding-top:8px;display:flex;flex-direction:column;gap:5px">
          <div style="font-size:0.78rem;opacity:0.8">${esc(taxRules.sourceSummary)}</div>
          <div style="font-size:0.76rem;font-weight:600">Tramos combinados estatal + ${esc(status.community.label)} (ejercicio ${taxRules.taxYear})</div>
          <div style="font-size:0.76rem;font-weight:600">Umbral Renta: 1 pagador ${formatEuro(taxRules.onePayerThresholdEuro)} · 2+ pagadores ${formatEuro(taxRules.multiPayerThresholdEuro)}</div>
          <div style="font-size:0.76rem;font-weight:600">Mínimo personal: ${formatEuro(taxRules.personalMinimumEuro)} · Gasto trabajo: ${formatEuro(taxRules.generalDeductibleExpenseEuro)}</div>
          ${bracketRows}
          ${taxRules.sourceDomains.length ? `<div style="font-size:0.74rem;opacity:0.75">Fuentes: ${esc(taxRules.sourceDomains.join(', '))}</div>` : ''}
          ${taxRules.isSyncedFromLegislation ? `
            <div>
              <button type="button" id="btn-reset-irpf-tables" style="appearance:none;border:none;background:transparent;color:inherit;opacity:0.75;font-size:0.76rem;text-decoration:underline;cursor:pointer;padding:4px 0">Restaurar tabla base integrada</button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;
}

function bindPayslipsEvents(rec, avgSummary = null) {
  bindFiscalSummary();
  const toggleAvgBtn = document.getElementById('toggle-payslip-averages');
  if (toggleAvgBtn) {
    toggleAvgBtn.onclick = () => {
      uiPrefs.payslipAveragesExpanded = !Boolean(uiPrefs.payslipAveragesExpanded);
      saveUiPrefs();
      toggleAvgBtn.classList.toggle('open', uiPrefs.payslipAveragesExpanded);
      document.getElementById('payslip-averages-collapse')?.classList.toggle('is-collapsed', !uiPrefs.payslipAveragesExpanded);
    };
  }

  const applyAvgSimBtn = document.getElementById('btn-apply-avg-to-sim');
  if (applyAvgSimBtn && avgSummary) {
    applyAvgSimBtn.onclick = () => applyPayslipAveragesToSimulator(avgSummary);
  }

  const copyAvgBtn = document.getElementById('btn-copy-avg-summary');
  if (copyAvgBtn && avgSummary) {
    copyAvgBtn.onclick = async () => {
      const text = buildPayslipAveragesCopyText(avgSummary);
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast('Resumen de promedios copiado al portapapeles');
      } catch (_) {
        showToast('No se pudo copiar automáticamente');
      }
    };
  }

  document.getElementById('btn-upload-payslip').onclick = () => {
    if (!(customization.geminiApiKey || '').trim()) {
      showToast('Configura tu API Key de Google AI Studio en Ajustes y personalización (menú ⋮)');
      return;
    }
    document.getElementById('payslip-file-input').click();
  };

  document.getElementById('btn-add-manual-payslip').onclick = () => openManualPayslipModal(null);
  const emptyAddManualBtn = document.getElementById('btn-empty-add-manual-payslip');
  if (emptyAddManualBtn) emptyAddManualBtn.onclick = () => openManualPayslipModal(null);

  document.getElementById('btn-ai-audit-saved').onclick = runAiAuditOnSavedPayslips;

  const dismissAnalysisErr = document.getElementById('btn-dismiss-analysis-err');
  if (dismissAnalysisErr) {
    dismissAnalysisErr.onclick = () => {
      payslipAnalysisState = { status: 'idle', completed: 0, total: 0, error: '' };
      renderPayslipsTab();
    };
  }

  const dismissAuditErr = document.getElementById('btn-dismiss-audit-err');
  if (dismissAuditErr) {
    dismissAuditErr.onclick = () => {
      aiAuditState.status = 'idle';
      aiAuditState.error = '';
      renderPayslipsTab();
    };
  }

  const clearAuditBtn = document.getElementById('btn-clear-ai-audit');
  if (clearAuditBtn) {
    clearAuditBtn.onclick = () => {
      aiAuditState = { status: 'idle', error: '', report: null };
      saveAiAuditReport(null);
      renderPayslipsTab();
      showToast('Auditoría eliminada');
    };
  }

  const loadExtBtn = document.getElementById('btn-load-extracted-to-salary');
  if (loadExtBtn && aiLastExtraction) {
    loadExtBtn.onclick = () => applyExtractedBreakdownToSalary(aiLastExtraction);
  }

  const applyAiOptBtn = document.getElementById('btn-apply-ai-optimal-irpf');
  if (applyAiOptBtn && aiAuditState.report) {
    applyAiOptBtn.onclick = () => {
      const cleanRate = clamp(round2(Number(aiAuditState.report.recommendedIrpfRate) || 0), 0, 100);
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
      const idx = financeState.deductions.findIndex(d => d.name.toLowerCase().includes('irpf'));
      if (idx >= 0) {
        financeState.deductions[idx].type = 'percentage';
        financeState.deductions[idx].value = cleanRate;
      } else {
        financeState.deductions.unshift({ id: uid('ded'), name: 'IRPF', type: 'percentage', value: cleanRate });
      }
      saveFinanceState(true);
      showToast(`IRPF óptimo (${formatPercent(cleanRate)}%) aplicado en 1. Sueldo`);
    };
  }

  document.getElementById('toggle-payslips-list').onclick = () => {
    uiPrefs.payslipsExpanded = !uiPrefs.payslipsExpanded;
    saveUiPrefs();
    document.getElementById('toggle-payslips-list')?.classList.toggle('open', uiPrefs.payslipsExpanded);
    document.getElementById('payslips-collapse')?.classList.toggle('is-collapsed', !uiPrefs.payslipsExpanded);
  };

  document.querySelectorAll('[data-payslip-edit]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.payslipEdit);
      if (Number.isInteger(idx) && payslips[idx]) {
        openManualPayslipModal(idx);
      }
    };
  });

  document.querySelectorAll('[data-payslip-load]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.payslipLoad);
      const target = payslips[idx];
      if (target && payslipBreakdowns[target.id]) {
        applyExtractedBreakdownToSalary({ ...target, ...payslipBreakdowns[target.id] });
      }
    };
  });

  document.querySelectorAll('[data-payslip-toggle]').forEach(head => {
    head.onclick = e => {
      if (e.target.closest('[data-payslip-del]')) return;
      const key = head.dataset.payslipToggle;
      if (!uiPrefs.expandedPayslipIds || typeof uiPrefs.expandedPayslipIds !== 'object') uiPrefs.expandedPayslipIds = {};
      const next = !uiPrefs.expandedPayslipIds[key];
      uiPrefs.expandedPayslipIds[key] = next;
      saveUiPrefs();
      const card = head.closest('.payslip-card');
      if (card) {
        card.classList.toggle('is-expanded', next);
        card.classList.toggle('is-collapsed', !next);
      }
    };
  });

  document.querySelectorAll('[data-payslip-del]').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const idx = Number(btn.dataset.payslipDel);
      const target = payslips[idx];
      if (!target) return;
      showConfirmDialog({
        title: '¿Eliminar nómina?',
        message: `Se eliminará «${target.periodLabel}» (${target.fileName}) y se recalculará tu recomendación de IRPF.`,
        confirmLabel: 'Eliminar',
        isDestructive: true,

        onConfirm: () => {
          const removed = payslips.splice(idx, 1)[0];
          if (removed?.id && payslipBreakdowns[removed.id]) {
            delete payslipBreakdowns[removed.id];
            savePayslipBreakdowns();
          }
          savePayslips();
          if (removed?.id) deletePayslipFromCloud(removed.id);
          renderPayslipsTab();
          showToast('Nómina eliminada');
        }
      });
    };
  });

  document.querySelectorAll('[data-payers]').forEach(btn => {
    btn.onclick = () => {
      uiPrefs.payersMode = btn.dataset.payers;
      saveUiPrefs();
      renderPayslipsTab();
    };
  });

  document.querySelectorAll('[data-periods]').forEach(btn => {
    btn.onclick = () => {
      uiPrefs.annualPeriodsOverride = Number(btn.dataset.periods) === 14 ? 14 : 12;
      saveUiPrefs();
      renderPayslipsTab();
    };
  });

  const applyIrpfBtn = document.getElementById('btn-apply-irpf');
  if (applyIrpfBtn && rec) {
    applyIrpfBtn.onclick = () => {
      const cleanRate = clamp(round2(rec.recommendedIrpfRate), 0, 100);
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
      const idx = financeState.deductions.findIndex(d => d.name.toLowerCase().includes('irpf'));
      if (idx >= 0) {
        financeState.deductions[idx].type = 'percentage';
        financeState.deductions[idx].value = cleanRate;
      } else {
        financeState.deductions.unshift({ id: uid('ded'), name: 'IRPF', type: 'percentage', value: cleanRate });
      }
      saveFinanceState(true);
      showToast(`IRPF del ${formatPercent(cleanRate)}% aplicado en 1. Sueldo`);
    };
  }

  const refreshIrpfBtn = document.getElementById('btn-refresh-irpf');
  if (refreshIrpfBtn) refreshIrpfBtn.onclick = async () => {
    refreshIrpfBtn.disabled = true;
    try { await refreshIrpfTablesFromPublicSource({ force: true, toast: true }); }
    finally { renderPayslipsTab(); }
  };
  const refreshParamsBtn = document.getElementById('btn-refresh-irpf-params');
  if (refreshParamsBtn) refreshParamsBtn.onclick = refreshIrpfLegislationFromGemini;

  const dismissLegErr = document.getElementById('btn-dismiss-leg-err');
  if (dismissLegErr) {
    dismissLegErr.onclick = () => {
      legislationSyncState = { status: 'idle', error: '' };
      renderPayslipsTab();
    };
  }

  const toggleBracketsBtn = document.getElementById('btn-toggle-brackets');
  if (toggleBracketsBtn) {
    toggleBracketsBtn.onclick = () => {
      uiPrefs.showBrackets = !uiPrefs.showBrackets;
      saveUiPrefs();
      renderPayslipsTab();
    };
  }

  const resetIrpfBtn = document.getElementById('btn-reset-irpf-tables');
  if (resetIrpfBtn) {
    resetIrpfBtn.onclick = () => {
      const communityKey = taxRules.communityKey;
      taxRules = defaultIrpfTaxRules();
      taxRules.communityKey = communityKey;
      saveTaxRules();
      legislationSyncState = { status: 'idle', error: '' };
      renderPayslipsTab();
      showToast('Tablas IRPF restauradas a la base integrada');
    };
  }
}

function openManualPayslipModal(editIdx = null) {
  const isEdit = Number.isInteger(editIdx) && Boolean(payslips[editIdx]);
  const existing = isEdit ? payslips[editIdx] : null;
  const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const now = new Date();
  const defaultPeriod = `${monthNames[now.getMonth()]} ${now.getFullYear()}`;

  let draftPeriod = existing ? (existing.periodLabel || defaultPeriod) : defaultPeriod;
  let draftPeriods = existing
    ? (Number(existing.payPeriodsPerYear) === 14 ? 14 : 12)
    : (uiPrefs.annualPeriodsOverride === 14 ? 14 : 12);
  let draftGross = existing ? String(existing.grossSalary ?? '') : '';
  let draftIrpfPct = existing ? String(existing.irpfRateApplied ?? '') : '';
  let draftIrpfAmt = existing ? String(existing.irpfWithheldAmount ?? '') : '';
  let draftSs = existing ? String(existing.socialSecurityAmount ?? '') : '';
  let draftSsPct = (existing && Number(existing.grossSalary) > 0 && Number(existing.socialSecurityAmount) > 0)
    ? String(clamp(round2((Number(existing.socialSecurityAmount) / Number(existing.grossSalary)) * 100), 0, 100))
    : '';
  let draftNet = existing ? String(existing.netSalary ?? '') : '';
  let draftNotes = existing ? (existing.notes || '') : '';
  let netManuallyEdited = isEdit;
  const existingBd = (existing?.id && payslipBreakdowns[existing.id]) ? payslipBreakdowns[existing.id] : null;
  let draftBdBase = existingBd ? String(existingBd.salarioBase ?? '') : '';
  let draftBdComp = existingBd ? String(existingBd.complementos ?? '') : '';
  let draftBdInc = existingBd ? String(existingBd.incentivos ?? '') : '';
  let draftBdNoctDays = existingBd ? String(existingBd.diasNocturnidad ?? '') : '';
  let draftBdNoctRate = existingBd ? String(existingBd.valorNocturnidad ?? '') : '';
  let draftBdNoctTotal = existingBd ? String(existingBd.totalNocturnidad ?? '') : '';
  let draftBdFestDays = existingBd ? String(existingBd.diasFestivos ?? '') : '';
  let draftBdFestRate = existingBd ? String(existingBd.valorFestivos ?? '') : '';
  let draftBdFestTotal = existingBd ? String(existingBd.totalFestivos ?? '') : '';
  let bdEdited = false;

  const root = document.getElementById('modal-root');

  const recomputeSuggestedNet = () => {
    if (netManuallyEdited) return;
    const gross = clamp(parseNum(draftGross), 0, 1e6);
    const irpfAmt = clamp(parseNum(draftIrpfAmt), 0, 1e6);
    const ss = clamp(parseNum(draftSs), 0, 1e6);
    if (gross <= 0 && irpfAmt <= 0 && ss <= 0) {
      draftNet = '';
    } else {
      draftNet = String(Math.max(0, round2(gross - irpfAmt - ss)));
    }
    const netInput = document.getElementById('manual-pay-net');
    if (netInput) netInput.value = draftNet;
  };

  const renderModal = () => {
    root.innerHTML = `
      <div class="modal-backdrop" id="m-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <div class="modal-title">${isEdit ? 'Editar nómina' : 'Añadir nómina manual'}</div>
            ${!isEdit ? `
              <button class="btn btn-tonal" type="button" id="manual-pay-prefill-salary" style="min-height:36px;padding:0.25rem 0.65rem;font-size:0.75rem">
                Copiar de 1. Sueldo
              </button>
            ` : ''}
          </div>

          <div class="field-group">
            <label class="field-label" for="manual-pay-period">Periodo / Mes</label>
            <input class="input" id="manual-pay-period" type="text" maxlength="80" value="${esc(draftPeriod)}" placeholder="Ej. Marzo 2026" />
          </div>

          <div class="field-group">
            <span class="field-label">Pagas al año</span>
            <div class="pill-row">
              <button class="choice-pill ${draftPeriods === 12 ? 'selected' : ''}" type="button" data-manual-periods="12" style="min-height:44px">12 pagas</button>
              <button class="choice-pill ${draftPeriods === 14 ? 'selected' : ''}" type="button" data-manual-periods="14" style="min-height:44px">14 pagas</button>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="manual-pay-gross">Bruto mensual (€)</label>
            <input class="input tabular" id="manual-pay-gross" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftGross)}" placeholder="0,00" />
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div class="field-group">
              <label class="field-label" for="manual-pay-irpf-pct">IRPF (%)</label>
              <input class="input tabular" id="manual-pay-irpf-pct" type="number" step="0.01" min="0" max="100" inputmode="decimal" value="${esc(draftIrpfPct)}" placeholder="0,00" />
            </div>
            <div class="field-group">
              <label class="field-label" for="manual-pay-irpf-amt">IRPF retenido (€)</label>
              <input class="input tabular" id="manual-pay-irpf-amt" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftIrpfAmt)}" placeholder="0,00" />
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <div class="field-group">
              <label class="field-label" for="manual-pay-ss-pct">Seg. Social (%)</label>
              <input class="input tabular" id="manual-pay-ss-pct" type="number" step="0.01" min="0" max="100" inputmode="decimal" value="${esc(draftSsPct)}" placeholder="Ej. 6,48" />
            </div>
            <div class="field-group">
              <label class="field-label" for="manual-pay-ss">Seg. Social (€ auto)</label>
              <input class="input tabular is-computed" id="manual-pay-ss" type="number" step="0.01" min="0" value="${esc(draftSs)}" placeholder="0,00" readonly />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="manual-pay-net">Neto percibido (€)</label>
            <input class="input tabular" id="manual-pay-net" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftNet)}" placeholder="0,00" />
          </div>

          <div class="field-group">
            <label class="field-label" for="manual-pay-notes">Empresa / Notas (opcional)</label>
            <input class="input" id="manual-pay-notes" type="text" maxlength="500" value="${esc(draftNotes)}" placeholder="Ej. Paga normal, bonus, empresa..." />
          </div>

          <details ${existingBd ? 'open' : ''} style="border:1px solid var(--border);border-radius:12px;padding:8px 12px;background:var(--bg-subtle)">
            <summary style="cursor:pointer;font-size:0.82rem;font-weight:700;color:var(--text-main);min-height:32px;display:flex;align-items:center">
              Desglose por concepto (opcional · para promedios)
            </summary>
            <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                <div class="field-group">
                  <label class="field-label" for="manual-bd-base">Salario base (€)</label>
                  <input class="input tabular" id="manual-bd-base" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdBase)}" placeholder="0,00" />
                </div>
                <div class="field-group">
                  <label class="field-label" for="manual-bd-comp">Complementos fijos (€)</label>
                  <input class="input tabular" id="manual-bd-comp" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdComp)}" placeholder="0,00" />
                </div>
              </div>
              <div class="field-group">
                <label class="field-label" for="manual-bd-inc">Incentivos / Otros (€)</label>
                <input class="input tabular" id="manual-bd-inc" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdInc)}" placeholder="0,00" />
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
                <div class="field-group">
                  <label class="field-label" for="manual-bd-noct-d">Noct. (d/h)</label>
                  <input class="input tabular" id="manual-bd-noct-d" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdNoctDays)}" placeholder="0" />
                </div>
                <div class="field-group">
                  <label class="field-label" for="manual-bd-noct-r">€/u</label>
                  <input class="input tabular" id="manual-bd-noct-r" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdNoctRate)}" placeholder="0,00" />
                </div>
                <div class="field-group">
                  <label class="field-label" for="manual-bd-noct-t">Total (€)</label>
                  <input class="input tabular" id="manual-bd-noct-t" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdNoctTotal)}" placeholder="0,00" />
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
                <div class="field-group">
                  <label class="field-label" for="manual-bd-fest-d">Fest. (d/h)</label>
                  <input class="input tabular" id="manual-bd-fest-d" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdFestDays)}" placeholder="0" />
                </div>
                <div class="field-group">
                  <label class="field-label" for="manual-bd-fest-r">€/u</label>
                  <input class="input tabular" id="manual-bd-fest-r" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdFestRate)}" placeholder="0,00" />
                </div>
                <div class="field-group">
                  <label class="field-label" for="manual-bd-fest-t">Total (€)</label>
                  <input class="input tabular" id="manual-bd-fest-t" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draftBdFestTotal)}" placeholder="0,00" />
                </div>
              </div>
            </div>
          </details>

          <div class="modal-actions">
            <button class="btn btn-ghost" type="button" id="m-cancel" style="min-height:44px">Cancelar</button>
            <button class="btn btn-primary" type="button" id="m-ok" style="min-height:44px">${isEdit ? 'Guardar cambios' : 'Guardar nómina'}</button>
          </div>
        </div>
      </div>
    `;

    const periodInput = document.getElementById('manual-pay-period');
    const grossInput = document.getElementById('manual-pay-gross');
    const irpfPctInput = document.getElementById('manual-pay-irpf-pct');
    const irpfAmtInput = document.getElementById('manual-pay-irpf-amt');
    const ssPctInput = document.getElementById('manual-pay-ss-pct');
    const ssInput = document.getElementById('manual-pay-ss');
    const netInput = document.getElementById('manual-pay-net');
    const notesInput = document.getElementById('manual-pay-notes');

    periodInput.oninput = () => { draftPeriod = periodInput.value; };
    notesInput.oninput = () => { draftNotes = notesInput.value; };

    const bindBdInput = (id, setter) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.oninput = () => {
        bdEdited = true;
        setter(el.value);
      };
    };
    bindBdInput('manual-bd-base', v => { draftBdBase = v; });
    bindBdInput('manual-bd-comp', v => { draftBdComp = v; });
    bindBdInput('manual-bd-inc', v => { draftBdInc = v; });
    bindBdInput('manual-bd-noct-d', v => {
      draftBdNoctDays = v;
      const d = clamp(parseNum(v), 0, 365);
      const r = clamp(parseNum(draftBdNoctRate), 0, 1e5);
      if (d > 0 && r > 0) {
        draftBdNoctTotal = String(round2(d * r));
        const tEl = document.getElementById('manual-bd-noct-t');
        if (tEl) tEl.value = draftBdNoctTotal;
      }
    });
    bindBdInput('manual-bd-noct-r', v => {
      draftBdNoctRate = v;
      const d = clamp(parseNum(draftBdNoctDays), 0, 365);
      const r = clamp(parseNum(v), 0, 1e5);
      if (d > 0 && r > 0) {
        draftBdNoctTotal = String(round2(d * r));
        const tEl = document.getElementById('manual-bd-noct-t');
        if (tEl) tEl.value = draftBdNoctTotal;
      }
    });
    bindBdInput('manual-bd-noct-t', v => { draftBdNoctTotal = v; });
    bindBdInput('manual-bd-fest-d', v => {
      draftBdFestDays = v;
      const d = clamp(parseNum(v), 0, 365);
      const r = clamp(parseNum(draftBdFestRate), 0, 1e5);
      if (d > 0 && r > 0) {
        draftBdFestTotal = String(round2(d * r));
        const tEl = document.getElementById('manual-bd-fest-t');
        if (tEl) tEl.value = draftBdFestTotal;
      }
    });
    bindBdInput('manual-bd-fest-r', v => {
      draftBdFestRate = v;
      const d = clamp(parseNum(draftBdFestDays), 0, 365);
      const r = clamp(parseNum(v), 0, 1e5);
      if (d > 0 && r > 0) {
        draftBdFestTotal = String(round2(d * r));
        const tEl = document.getElementById('manual-bd-fest-t');
        if (tEl) tEl.value = draftBdFestTotal;
      }
    });
    bindBdInput('manual-bd-fest-t', v => { draftBdFestTotal = v; });

    document.querySelectorAll('[data-manual-periods]').forEach(btn => {
      btn.onclick = () => {
        draftPeriods = Number(btn.dataset.manualPeriods) === 14 ? 14 : 12;
        document.querySelectorAll('[data-manual-periods]').forEach(b => {
          b.classList.toggle('selected', Number(b.dataset.manualPeriods) === draftPeriods);
        });
      };
    });

    grossInput.oninput = () => {
      draftGross = grossInput.value;
      const gross = clamp(parseNum(draftGross), 0, 1e6);
      const pct = clamp(parseNum(draftIrpfPct), 0, 100);
      const amt = clamp(parseNum(draftIrpfAmt), 0, 1e6);
      if (gross > 0 && pct > 0) {
        draftIrpfAmt = String(round2(gross * (pct / 100)));
        irpfAmtInput.value = draftIrpfAmt;
      } else if (gross > 0 && amt > 0) {
        draftIrpfPct = String(round2((amt / gross) * 100));
        irpfPctInput.value = draftIrpfPct;
      }
      const ssPct = clamp(parseNum(draftSsPct), 0, 100);
      if (gross > 0 && draftSsPct.trim() !== '') {
        draftSs = String(round2(gross * (ssPct / 100)));
        ssInput.value = draftSs;
      } else if (gross <= 0 && draftSsPct.trim() !== '') {
        draftSs = '';
        ssInput.value = '';
      }
      recomputeSuggestedNet();
    };

    irpfPctInput.oninput = () => {
      draftIrpfPct = irpfPctInput.value;
      const gross = clamp(parseNum(draftGross), 0, 1e6);
      const pct = clamp(parseNum(draftIrpfPct), 0, 100);
      if (gross > 0) {
        draftIrpfAmt = draftIrpfPct.trim() === '' ? '' : String(round2(gross * (pct / 100)));
        irpfAmtInput.value = draftIrpfAmt;
      }
      recomputeSuggestedNet();
    };

    irpfAmtInput.oninput = () => {
      draftIrpfAmt = irpfAmtInput.value;
      const gross = clamp(parseNum(draftGross), 0, 1e6);
      const amt = clamp(parseNum(draftIrpfAmt), 0, 1e6);
      if (gross > 0) {
        draftIrpfPct = draftIrpfAmt.trim() === '' ? '' : String(clamp(round2((amt / gross) * 100), 0, 100));
        irpfPctInput.value = draftIrpfPct;
      }
      recomputeSuggestedNet();
    };

    ssPctInput.oninput = () => {
      draftSsPct = ssPctInput.value;
      const gross = clamp(parseNum(draftGross), 0, 1e6);
      const ssPct = clamp(parseNum(draftSsPct), 0, 100);
      if (draftSsPct.trim() === '') {
        draftSs = '';
        ssInput.value = '';
      } else if (gross > 0) {
        draftSs = String(round2(gross * (ssPct / 100)));
        ssInput.value = draftSs;
      } else {
        draftSs = '';
        ssInput.value = '';
      }
      recomputeSuggestedNet();
    };

    netInput.oninput = () => {
      draftNet = netInput.value;
      netManuallyEdited = draftNet.trim() !== '';
    };

    const prefillBtn = document.getElementById('manual-pay-prefill-salary');
    if (prefillBtn) {
      prefillBtn.onclick = () => {
        const sm = computeSalaryMetrics(financeState);
        const gross = round2(sm.totalBruto);
        let irpfPct = 0;
        let irpfAmt = 0;
        let ssAmt = 0;
        let ssPctSum = 0;
        sm.deductionBreakdown.forEach(d => {
          const nm = String(d.item?.name || '').toLowerCase();
          if (nm.includes('irpf')) {
            irpfAmt = round2(irpfAmt + d.amount);
            if (d.item?.type === 'percentage') irpfPct = round2(d.item.value);
          } else {
            ssAmt = round2(ssAmt + d.amount);
            if (d.item?.type === 'percentage') ssPctSum = round2(ssPctSum + (Number(d.item.value) || 0));
          }
        });
        if (irpfPct === 0 && irpfAmt > 0 && gross > 0) {
          irpfPct = clamp(round2((irpfAmt / gross) * 100), 0, 100);
        }
        let ssPct = ssPctSum > 0 ? clamp(round2(ssPctSum), 0, 100) : 0;
        if (ssPct === 0 && ssAmt > 0 && gross > 0) {
          ssPct = clamp(round2((ssAmt / gross) * 100), 0, 100);
        }
        draftGross = gross > 0 ? String(gross) : '';
        draftIrpfPct = irpfPct > 0 ? String(irpfPct) : '';
        draftIrpfAmt = irpfAmt > 0 ? String(irpfAmt) : '';
        draftSsPct = ssPct > 0 ? String(ssPct) : '';
        draftSs = (gross > 0 && ssPct > 0) ? String(round2(gross * (ssPct / 100))) : (ssAmt > 0 ? String(ssAmt) : '');
        draftNet = sm.tuNeto > 0 ? String(round2(sm.tuNeto)) : '';
        netManuallyEdited = false;

        grossInput.value = draftGross;
        irpfPctInput.value = draftIrpfPct;
        irpfAmtInput.value = draftIrpfAmt;
        ssPctInput.value = draftSsPct;
        ssInput.value = draftSs;
        netInput.value = draftNet;
        showToast('Importes copiados desde 1. Sueldo');
      };
    }

    document.getElementById('m-cancel').onclick = closeModal;
    document.getElementById('m-backdrop').onclick = e => { if (e.target.id === 'm-backdrop') closeModal(); };
    document.getElementById('m-ok').onclick = () => {
      const periodLabel = (String(draftPeriod || '')).trim().slice(0, 80);
      if (!periodLabel) {
        showToast('Indica el periodo o mes de la nómina');
        periodInput.focus();
        return;
      }
      const grossSalary = clamp(round2(parseNum(draftGross)), 0, 1e6);
      let irpfRateApplied = clamp(round2(parseNum(draftIrpfPct)), 0, 100);
      let irpfWithheldAmount = clamp(round2(parseNum(draftIrpfAmt)), 0, 1e6);
      if (irpfWithheldAmount === 0 && irpfRateApplied > 0 && grossSalary > 0) {
        irpfWithheldAmount = round2(grossSalary * (irpfRateApplied / 100));
      } else if (irpfRateApplied === 0 && irpfWithheldAmount > 0 && grossSalary > 0) {
        irpfRateApplied = clamp(round2((irpfWithheldAmount / grossSalary) * 100), 0, 100);
      }
      const ssPctVal = clamp(round2(parseNum(draftSsPct)), 0, 100);
      const socialSecurityAmount = (grossSalary > 0 && draftSsPct.trim() !== '')
        ? clamp(round2(grossSalary * (ssPctVal / 100)), 0, 1e6)
        : clamp(round2(parseNum(draftSs)), 0, 1e6);
      const netSalary = draftNet.trim() === ''
        ? Math.max(0, round2(grossSalary - irpfWithheldAmount - socialSecurityAmount))
        : clamp(round2(parseNum(draftNet)), 0, 1e6);

      if (grossSalary <= 0 && netSalary <= 0) {
        showToast('Introduce al menos el importe bruto o neto');
        grossInput.focus();
        return;
      }

      const record = {
        id: existing?.id || uid('pay'),
        fileName: existing?.fileName || 'Entrada manual',
        periodLabel,
        grossSalary,
        irpfRateApplied,
        irpfWithheldAmount,
        socialSecurityAmount,
        netSalary,
        payPeriodsPerYear: draftPeriods,
        notes: String(draftNotes || '').trim().slice(0, 500),
        createdAtMillis: existing?.createdAtMillis || Date.now()
      };

      if (isEdit) {
        payslips[editIdx] = record;
      } else {
        payslips.unshift(record);
      }
      if (bdEdited) {
        const bdBase = clamp(round2(parseNum(draftBdBase)), 0, 1e6);
        const bdComp = clamp(round2(parseNum(draftBdComp)), 0, 1e6);
        const bdInc = clamp(round2(parseNum(draftBdInc)), 0, 1e6);
        const bdND = clamp(round2(parseNum(draftBdNoctDays)), 0, 365);
        let bdNR = clamp(round2(parseNum(draftBdNoctRate)), 0, 1e5);
        let bdNT = clamp(round2(parseNum(draftBdNoctTotal)), 0, 1e6);
        if (bdNT <= 0 && bdND > 0 && bdNR > 0) bdNT = round2(bdND * bdNR);
        else if (bdNR <= 0 && bdND > 0 && bdNT > 0) bdNR = round2(bdNT / bdND);
        const bdFD = clamp(round2(parseNum(draftBdFestDays)), 0, 365);
        let bdFR = clamp(round2(parseNum(draftBdFestRate)), 0, 1e5);
        let bdFT = clamp(round2(parseNum(draftBdFestTotal)), 0, 1e6);
        if (bdFT <= 0 && bdFD > 0 && bdFR > 0) bdFT = round2(bdFD * bdFR);
        else if (bdFR <= 0 && bdFD > 0 && bdFT > 0) bdFR = round2(bdFT / bdFD);
        if (bdBase + bdComp + bdInc + bdNT + bdFT > 0) {
          payslipBreakdowns[record.id] = {
            salarioBase: bdBase,
            complementos: bdComp,
            diasNocturnidad: bdND,
            valorNocturnidad: bdNR,
            totalNocturnidad: bdNT,
            diasFestivos: bdFD,
            valorFestivos: bdFR,
            totalFestivos: bdFT,
            incentivos: bdInc,
            baseCotizacion: existingBd?.baseCotizacion || 0
          };
        } else if (payslipBreakdowns[record.id]) {
          delete payslipBreakdowns[record.id];
        }
        savePayslipBreakdowns();
      }
      uiPrefs.payslipsExpanded = true;
      if (!uiPrefs.expandedPayslipIds || typeof uiPrefs.expandedPayslipIds !== 'object') uiPrefs.expandedPayslipIds = {};
      uiPrefs.expandedPayslipIds[record.id] = true;
      saveUiPrefs();
      savePayslips();
      savePayslipToCloud(record);
      closeModal();
      renderPayslipsTab();
      showToast(isEdit ? `Nómina "${periodLabel}" actualizada` : `Nómina "${periodLabel}" añadida`);
    };
  };

  renderModal();
  setTimeout(() => document.getElementById(isEdit ? 'manual-pay-gross' : 'manual-pay-period')?.focus(), 40);
}

/* Extrae una nómina con Gemini SIN guardarla: devuelve el candidato
   (registro + desglose + auditoría) para que quien llama decida. El chat
   de la IA lo usa para proponer la carga con confirmación Sí/No; el
   archivo en sí nunca se guarda, solo viaja a Gemini para leerlo. */
async function extractPayslipFileWithGemini(file, apiKey) {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`El archivo «${file.name}» supera el límite de 15 MB.`);
  }
  const fileHash = await geminiFileHash(file);
  const cachedParsed = readGeminiFileCache('nomina', fileHash);
  const prompt = `Analiza detalladamente este documento o imagen de nómina española.
Usa los tramos generales vigentes del IRPF en España (${taxRules.taxYear}, pagadores: ${uiPrefs.payersMode === 'MULTIPLE_PAYERS' ? '2 o más pagadores' : '1 pagador'}).
Devuelve EXCLUSIVAMENTE un objeto JSON válido con estos campos exactos:
- isPayslip (boolean)
- periodLabel (string, ej. "Marzo 2026")
- baremoGeneral (number, baremo/valor general de referencia si aparece en la nómina, 0 si no aparece)
- items (array con TODOS los conceptos/devengos individuales impresos en la nómina, SIN agruparlos ni omitir ninguno: fijos como anticipo laboral, salario base, antigüedad, complementos fijos, extra prorrateada; y variables como incentivos, nocturnidad, festivos, pluses, horas extra, etc.). Cada elemento debe tener:
  { "name": string, "kind": "fixed" | "variable", "amount": number (importe total en €), "quantity": number (días/horas/unidades si aparecen, 0 si no), "rate": number (importe unitario €/u si aparece, 0 si no), "baremo": number (baremo específico si aparece para ese ítem, 0 si no) }
- salarioBase (number, salario base o anticipo laboral bruto en €)
- complementos (number, suma de complementos salariales fijos/pluses en € excluyendo nocturnidad, festivos, extra prorrateada e incentivos)
- diasNocturnidad (integer, cantidad de días/horas de nocturnidad, 0 si no aparece)
- valorNocturnidad (number, importe unitario nocturnidad si aparece, 0 si no)
- totalNocturnidad (number, total percibido por nocturnidad en €)
- diasFestivos (integer, cantidad de días/horas festivos, 0 si no aparece)
- valorFestivos (number, importe unitario festivos si aparece, 0 si no)
- totalFestivos (number, total percibido por festivos en €)
- incentivos (number, incentivos, comisiones o resto de devengos variables en €)
- baseCotizacion (number, base de cotización de contingencias comunes/profesionales en €)
- grossSalary (number, total devengado bruto en €)
- irpfRateApplied (number, % retención IRPF aplicada)
- irpfWithheldAmount (number, importe retenido IRPF en €)
- socialSecurityAmount (number, total deducciones Seguridad Social trabajador en €)
- netSalary (number, líquido total a percibir en €)
- payPeriodsPerYear (integer, 12 o 14)
- auditStatus (string: "BAJA", "OPTIMA" o "EXCESIVA")
- recommendedIrpfRate (number, porcentaje óptimo recomendado para no pagar ni que retengan de más en la Renta)
- auditSummary (string claro en español evaluando si la retención es baja con riesgo de pagar en la Renta, óptima o excesiva)
- bracketExplanation (string breve explicando el encaje frente a los tramos estatales/autonómicos según el bruto proyectado)
- actionRecommendation (string consejo concreto a solicitar a la empresa)
- notes (string resumen breve de los conceptos detectados)
- uncertainFields (array de strings con los nombres EXACTOS de los campos de esta lista que no pudiste leer con seguridad en el documento, por borroso, cortado o ambiguo: periodLabel, grossSalary, netSalary, irpfRateApplied, irpfWithheldAmount, socialSecurityAmount, salarioBase, complementos, incentivos, totalNocturnidad, totalFestivos, baseCotizacion, baremoGeneral. Array vacío si leíste todo con seguridad; no inventes dudas)`;

  let parsed = cachedParsed;
  if (!parsed) {
    const filePart = await prepareGeminiFilePart(file);
    const resp = await geminiFetch({ model: GEMINI_MODEL, apiKey, kind: 'nóminas', body: {
      contents: [{ parts: [filePart, { text: prompt }] }],
      generationConfig: geminiGenerationConfig(4096)
    } });
    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      const err = new Error(errData?.error?.message || `Error HTTP ${resp.status} al analizar con Gemini.`);
      err.status = resp.status;
      throw err;
    }
    const data = await resp.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    parsed = JSON.parse(rawText);
    writeGeminiFileCache('nomina', fileHash, parsed);
  }
  if (parsed.isPayslip === false) {
    throw new Error(`El archivo «${file.name}» no parece ser una nómina válida.`);
  }

  const gross = clamp(Number(parsed.grossSalary) || 0, 0, 1e6);
  let irpfPct = clamp(Number(parsed.irpfRateApplied) || 0, 0, 100);
  let irpfAmt = clamp(Number(parsed.irpfWithheldAmount) || 0, 0, 1e6);
  if (irpfAmt === 0 && irpfPct > 0 && gross > 0) irpfAmt = round2(gross * (irpfPct / 100));
  else if (irpfPct === 0 && irpfAmt > 0 && gross > 0) irpfPct = round2((irpfAmt / gross) * 100);

  const recId = uid('pay');
  const periods = Math.round(clamp(Number(parsed.payPeriodsPerYear) || 12, 1, 24));
  const newRec = {
    id: recId,
    fileName: file.name.slice(0, 160),
    periodLabel: String(parsed.periodLabel || 'Nómina').slice(0, 80),
    grossSalary: gross,
    irpfRateApplied: irpfPct,
    irpfWithheldAmount: irpfAmt,
    socialSecurityAmount: clamp(Number(parsed.socialSecurityAmount) || 0, 0, 1e6),
    netSalary: clamp(Number(parsed.netSalary) || 0, 0, 1e6),
    payPeriodsPerYear: periods,
    notes: String(parsed.notes || '').slice(0, 500),
    createdAtMillis: Date.now()
  };

  const diasNoct = clamp(round2(Number(parsed.diasNocturnidad) || 0), 0, 365);
  let valNoct = clamp(round2(Number(parsed.valorNocturnidad) || 0), 0, 1e5);
  let totNoct = clamp(round2(Number(parsed.totalNocturnidad) || 0), 0, 1e6);
  if (totNoct <= 0 && diasNoct > 0 && valNoct > 0) totNoct = round2(diasNoct * valNoct);
  else if (valNoct <= 0 && diasNoct > 0 && totNoct > 0) valNoct = round2(totNoct / diasNoct);

  const diasFest = clamp(round2(Number(parsed.diasFestivos) || 0), 0, 365);
  let valFest = clamp(round2(Number(parsed.valorFestivos) || 0), 0, 1e5);
  let totFest = clamp(round2(Number(parsed.totalFestivos) || 0), 0, 1e6);
  if (totFest <= 0 && diasFest > 0 && valFest > 0) totFest = round2(diasFest * valFest);
  else if (valFest <= 0 && diasFest > 0 && totFest > 0) valFest = round2(totFest / diasFest);

  const rawItems = Array.isArray(parsed.items)
    ? parsed.items.map(normalizePayslipLineItem).filter(Boolean)
    : [];
  const baremoGeneralVal = clamp(round4(Number(parsed.baremoGeneral) || 0), 0, 1e6);

  let parsedSalarioBase = clamp(round2(Number(parsed.salarioBase) || 0), 0, 1e6);
  let parsedComplementos = clamp(round2(Number(parsed.complementos) || 0), 0, 1e6);
  let parsedIncentivos = clamp(round2(Number(parsed.incentivos) || 0), 0, 1e6);

  if (rawItems.length > 0 && parsedSalarioBase <= 0) {
    const baseItem = rawItems.find(it => it.kind === 'fixed' && inferSimItemRoleByName(it.name) === 'anticipo');
    if (baseItem) parsedSalarioBase = baseItem.amount;
  }
  if (rawItems.length > 0 && parsedComplementos <= 0) {
    const compSum = rawItems
      .filter(it => it.kind === 'fixed' && inferSimItemRoleByName(it.name) === 'complemento')
      .reduce((s, it) => s + it.amount, 0);
    if (compSum > 0) parsedComplementos = round2(compSum);
  }
  if (rawItems.length > 0 && parsedIncentivos <= 0) {
    const incSum = rawItems
      .filter(it => it.kind === 'variable' && !/nocturn|festiv/i.test(it.name))
      .reduce((s, it) => s + it.amount, 0);
    if (incSum > 0) parsedIncentivos = round2(incSum);
  }

  const breakdown = {
    salarioBase: parsedSalarioBase,
    complementos: parsedComplementos,
    diasNocturnidad: diasNoct,
    valorNocturnidad: valNoct,
    totalNocturnidad: totNoct,
    diasFestivos: diasFest,
    valorFestivos: valFest,
    totalFestivos: totFest,
    incentivos: parsedIncentivos,
    baseCotizacion: clamp(round2(Number(parsed.baseCotizacion) || 0), 0, 1e6),
    baremoGeneral: baremoGeneralVal,
    items: rawItems
  };

  const projectedAnnualGross = round2(gross * periods);
  const recRate = clamp(round2(Number(parsed.recommendedIrpfRate) || irpfPct), 0, 75);
  const statusClean = ['BAJA', 'OPTIMA', 'EXCESIVA'].includes(String(parsed.auditStatus || '').toUpperCase())
    ? String(parsed.auditStatus).toUpperCase()
    : (irpfPct + 0.5 < recRate ? 'BAJA' : (irpfPct - 0.8 > recRate ? 'EXCESIVA' : 'OPTIMA'));

  const auditReport = {
    auditStatus: statusClean,
    recommendedIrpfRate: recRate,
    currentAverageIrpfRate: irpfPct,
    projectedAnnualGross,
    auditSummary: String(parsed.auditSummary || ''),
    bracketExplanation: String(parsed.bracketExplanation || ''),
    actionRecommendation: String(parsed.actionRecommendation || '')
  };
  // v315: campos que Gemini no leyó con seguridad, solo para
  // resaltarlos en la confirmación. No se guardan con la nómina.
  const uncertainFields = typeof normalizeUncertainFields === 'function'
    ? normalizeUncertainFields(parsed.uncertainFields) : [];
  return { record: newRec, breakdown, auditReport, uncertainFields };
}

/* Guarda una nómina ya extraída y devuelve una función para deshacerlo. */
function commitExtractedPayslip(candidate) {
  // Lote C: última guarda al guardar (adjuntar tarda: extracción +
  // confirmación; el acceso pudo bajar a solo-ver en el medio).
  if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) {
    throw new Error('Nóminas está en modo solo ver: no se guardó la nómina.');
  }
  const { record, breakdown, auditReport } = candidate;
  const previousExtraction = aiLastExtraction;
  const previousAuditState = aiAuditState;
  payslips.unshift(record);
  payslipBreakdowns[record.id] = breakdown;
  aiLastExtraction = { ...record, ...breakdown };
  aiAuditState = { status: 'done', error: '', report: auditReport };
  saveAiAuditReport(aiAuditState.report);
  savePayslips();
  savePayslipBreakdowns();
  savePayslipToCloud(record);
  return () => {
    if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('payslips')) return;
    const idx = payslips.findIndex(item => item.id === record.id);
    if (idx >= 0) payslips.splice(idx, 1);
    delete payslipBreakdowns[record.id];
    if (aiLastExtraction && aiLastExtraction.id === record.id) aiLastExtraction = previousExtraction;
    if (aiAuditState && aiAuditState.report === auditReport) {
      aiAuditState = previousAuditState;
      saveAiAuditReport(aiAuditState.report || null);
    }
    savePayslips();
    savePayslipBreakdowns();
    deletePayslipFromCloud(record.id);
    renderPayslipsTab();
  };
}

async function analyzePayslipFilesWithGemini(fileList) {
  const apiKey = (customization.geminiApiKey || '').trim();
  if (!apiKey) {
    payslipAnalysisState = {
      status: 'error',
      completed: 0,
      total: 0,
      error: 'Configura tu API Key gratuita de Google AI Studio en Ajustes y personalización (menú ⋮) para analizar PDF o fotos.'
    };
    renderPayslipsTab();
    return;
  }
  const files = Array.from(fileList);
  payslipAnalysisState = { status: 'analyzing', completed: 0, total: files.length, error: '' };
  renderPayslipsTab();

  try {
    let uncertainCount = 0;
    for (let i = 0; i < files.length; i++) {
      const candidate = await extractPayslipFileWithGemini(files[i], apiKey);
      uncertainCount += (candidate.uncertainFields || []).length;
      commitExtractedPayslip(candidate);
      payslipAnalysisState.completed = i + 1;
      renderPayslipsTab();
    }
    payslipAnalysisState = { status: 'idle', completed: 0, total: 0, error: '' };
    uiPrefs.payslipsExpanded = true;
    uiPrefs.payslipAveragesExpanded = true;
    saveUiPrefs();
    renderPayslipsTab();
    showToast(uncertainCount > 0
      ? `Nómina cargada con ${uncertainCount} importe${uncertainCount === 1 ? '' : 's'} leído${uncertainCount === 1 ? '' : 's'} con duda: revisalo${uncertainCount === 1 ? '' : 's'} en el detalle`
      : (files.length === 1 ? 'Nómina extraída y auditada con IA' : `${files.length} nóminas analizadas y auditadas`));
  } catch (err) {
    payslipAnalysisState = { status: 'error', completed: 0, total: 0, error: err.message || 'No se pudo analizar la nómina.' };
    renderPayslipsTab();
  }
}

async function runAiAuditOnSavedPayslips() {
  const apiKey = (customization.geminiApiKey || '').trim();
  if (!apiKey) {
    aiAuditState.status = 'error';
    aiAuditState.error = 'Configura tu API Key gratuita de Google AI Studio en Ajustes y personalización (menú ⋮) para auditar tus nóminas con IA.';
    renderPayslipsTab();
    return;
  }
  if (!payslips.length) {
    aiAuditState.status = 'error';
    aiAuditState.error = 'Sube al menos una nómina antes de auditar.';
    renderPayslipsTab();
    return;
  }

  const rec = calculateIrpfRecommendation(payslips, uiPrefs.payersMode, uiPrefs.annualPeriodsOverride, taxRules);
  aiAuditState = { status: 'loading', error: '', report: aiAuditState.report };
  renderPayslipsTab();

  try {
    const payslipsSummary = payslips.slice(0, 14).map(p => ({
      periodo: p.periodLabel,
      bruto: p.grossSalary,
      irpfPct: p.irpfRateApplied,
      irpfEuros: p.irpfWithheldAmount,
      segSocial: p.socialSecurityAmount,
      neto: p.netSalary,
      pagas: p.payPeriodsPerYear
    }));

    const prompt = `Actúa como asesor fiscal español experto en IRPF y nóminas.
Analiza estas nóminas guardadas del usuario:
${JSON.stringify(payslipsSummary)}

Parámetros del año:
- Situación: ${uiPrefs.payersMode === 'MULTIPLE_PAYERS' ? '2 o más pagadores' : '1 pagador'}
- Pagas anuales proyectadas: ${rec.annualPeriodsUsed}
- Bruto anual proyectado: ${rec.estimatedAnnualGross} €
- Seg. Social anual proyectada: ${rec.estimatedAnnualSocialSecurity} €
- Retención IRPF media actual: ${rec.currentAverageIrpfRate}%
- Estimación calculadora local según escala estatal+autonómica (${taxRules.taxYear}): cuota anual ${rec.estimatedAnnualIrpfTax} €, IRPF recomendado ${rec.recommendedIrpfRate}% (tramos: ${JSON.stringify(taxRules.brackets)})

Audita si el IRPF aplicado actual es BAJO (riesgo de tener que pagar en la Renta), OPTIMO o EXCESIVO (le retienen de más mensualmente), y qué porcentaje exacto debe solicitar a su empresa.
Devuelve EXCLUSIVAMENTE JSON válido con:
- auditStatus ("BAJA" | "OPTIMA" | "EXCESIVA")
- recommendedIrpfRate (number)
- auditSummary (string claro y directo en español, 2-3 frases)
- bracketExplanation (string breve detallando tramo marginal, mínimo personal y comparación estatal/autonómica)
- actionRecommendation (string concreto para pedir ajuste a RRHH / empresa)`;

    const resp = await geminiFetch({ model: GEMINI_MODEL, apiKey, kind: 'auditoría', body: {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: geminiGenerationConfig(1200)
      } });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `Error HTTP ${resp.status} al auditar con Gemini.`);
    }

    const data = await resp.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText);
    const recRate = clamp(round2(Number(parsed.recommendedIrpfRate) || rec.recommendedIrpfRate), 0, 75);
    const statusClean = ['BAJA', 'OPTIMA', 'EXCESIVA'].includes(String(parsed.auditStatus || '').toUpperCase())
      ? String(parsed.auditStatus).toUpperCase()
      : (rec.currentAverageIrpfRate + 0.5 < recRate ? 'BAJA' : (rec.currentAverageIrpfRate - 0.8 > recRate ? 'EXCESIVA' : 'OPTIMA'));

    const report = {
      auditStatus: statusClean,
      recommendedIrpfRate: recRate,
      currentAverageIrpfRate: rec.currentAverageIrpfRate,
      projectedAnnualGross: rec.estimatedAnnualGross,
      auditSummary: String(parsed.auditSummary || ''),
      bracketExplanation: String(parsed.bracketExplanation || ''),
      actionRecommendation: String(parsed.actionRecommendation || '')
    };

    aiAuditState = { status: 'done', error: '', report };
    uiPrefs.payslipAveragesExpanded = true;
    saveUiPrefs();
    saveAiAuditReport(report);
    renderPayslipsTab();
    showToast('Auditoría IRPF con IA completada');
  } catch (err) {
    aiAuditState = { status: 'error', error: err.message || 'No se pudo completar la auditoría con IA.', report: aiAuditState.report };
    renderPayslipsTab();
  }
}

async function refreshIrpfLegislationFromGemini() {
  const apiKey = (customization.geminiApiKey || '').trim();
  if (!apiKey) {
    legislationSyncState = {
      status: 'error',
      error: 'Configura tu API Key gratuita de Google AI Studio en Ajustes y personalización (menú ⋮) para consultar la normativa IRPF con búsqueda de Google.'
    };
    renderPayslipsTab();
    return;
  }
  legislationSyncState = { status: 'checking', error: '' };
  renderPayslipsTab();

  try {
    const year = Math.max(2025, new Date().getFullYear());
    const prompt = `Busca en fuentes oficiales españolas (Agencia Tributaria / AEAT, BOE, Ley del IRPF) los tramos y parámetros vigentes del IRPF en España para ${year} (o la última campaña aprobada hoy).
Devuelve EXCLUSIVAMENTE un JSON válido (sin texto adicional ni markdown) con las claves:
- taxYear (integer)
- sourceSummary (string breve en español)
- onePayerThresholdEuro (number, ej. 22000.0)
- multiPayerThresholdEuro (number, ej. 15876.0)
- generalDeductibleExpenseEuro (number, ej. 2000.0)
- personalMinimumEuro (number, ej. 5550.0)
- art20MaxIncomeFullEuro (number, ej. 14852.0)
- art20MaxIncomeZeroEuro (number, ej. 19747.50)
- art20MaxReductionEuro (number, ej. 7302.0)
- art20Slope (number, ej. 1.4917)
- brackets (array ordenado de { "upToEuro": number|null, "ratePercent": number })`;

    const resp = await geminiFetch({ model: GEMINI_MODEL, apiKey, kind: 'IRPF', body: {
        contents: [{ parts: [{ text: prompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: geminiGenerationConfig(1536, false)
      } });

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData?.error?.message || `Error HTTP ${resp.status} al consultar Gemini.`);
    }

    const data = await resp.json();
    const candidate = data?.candidates?.[0];
    const textPart = candidate?.content?.parts?.map(p => p.text || '').join('') || '';
    const jsonMatch = textPart.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('La respuesta de Gemini no incluyó una tabla JSON válida.');
    const rawObj = JSON.parse(jsonMatch[0]);

    const chunks = candidate?.groundingMetadata?.groundingChunks || [];
    const domains = [];
    chunks.forEach(c => {
      try {
        if (c.web?.uri) {
          const h = new URL(c.web.uri).hostname.replace(/^www\./, '');
          if (h && !domains.includes(h)) domains.push(h);
        }
      } catch (_) {}
    });

    const today = new Date().toLocaleDateString('es-ES');
    // Gemini solo actualiza parámetros: nunca pisa las escalas ni la
    // comunidad del dataset público ya comprobado.
    const sanitized = sanitizeIrpfTaxRules({
      ...rawObj,
      taxYear: taxRules.taxYear,
      datasetVersion: taxRules.datasetVersion,
      datasetSource: taxRules.datasetSource,
      sourceUrl: taxRules.sourceUrl,
      verifiedAt: taxRules.verifiedAt,
      checkedAt: taxRules.checkedAt,
      nextCheckAt: taxRules.nextCheckAt,
      updateError: taxRules.updateError,
      pendingScales: taxRules.pendingScales,
      communityKey: taxRules.communityKey,
      stateScale: taxRules.stateScale,
      stateMinimum: { ...taxRules.stateMinimum,
        taxpayer: Number(rawObj.personalMinimumEuro) > 0 ? Number(rawObj.personalMinimumEuro) : taxRules.stateMinimum.taxpayer },
      communities: taxRules.communities,
      brackets: taxRules.brackets,
      lastUpdatedLabel: `Parámetros comprobados ${today}`,
      sourceDomains: domains.slice(0, 5),
      isSyncedFromLegislation: true
    });
    if (!sanitized) throw new Error('Los datos recibidos de las tablas IRPF no superaron la validación.');

    taxRules = sanitized;
    saveTaxRules();
    legislationSyncState = { status: 'idle', error: '' };
    renderPayslipsTab();
    showToast(`Parámetros IRPF ${taxRules.taxYear} actualizados`);
  } catch (err) {
    legislationSyncState = { status: 'error', error: err.message || 'No se pudo consultar la normativa IRPF.' };
    renderPayslipsTab();
  }
}



// v188 · Resumen fiscal anual listo para la Renta (Nóminas, desplegable).
// Solo suma nóminas registradas del año elegido: no proyecta, no cambia
// totales y no sustituye el certificado de retenciones ni el borrador.
function parsePayslipPeriod(item) {
  const label = String(item?.periodLabel || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','setiembre','octubre','noviembre','diciembre'];
  let year = Number((label.match(/\b(19|20)\d{2}\b/) || [])[0]) || 0;
  const monthMatch = label.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/);
  let month = monthMatch ? (monthMatch[1] === 'setiembre' ? 8 : months.indexOf(monthMatch[1])) : -1;
  if (month < 0) {
    const numeric = label.match(/\b(0?[1-9]|1[0-2])[\/-](19|20)\d{2}\b/);
    if (numeric) { month = Number(numeric[1]) - 1; year = Number((numeric[0].match(/(19|20)\d{2}/) || [])[0]) || year; }
  }
  const created = Number(item?.createdAtMillis) || 0;
  if (!year && created > 0) year = new Date(created).getFullYear();
  if (month < 0 && created > 0) month = new Date(created).getMonth();
  return { year, month };
}
function computeFiscalSummary(yearWanted = 0) {
  const rows = (Array.isArray(payslips) ? payslips : []).map(item => ({ item, ...parsePayslipPeriod(item) })).filter(r => r.year > 0);
  const years = [...new Set(rows.map(r => r.year))].sort((a, b) => b - a);
  const currentYear = new Date().getFullYear();
  const year = years.includes(yearWanted) ? yearWanted : (years.includes(currentYear) ? currentYear : (years[0] || currentYear));
  const selected = rows.filter(r => r.year === year).sort((a, b) => a.month - b.month);
  const sum = fn => round2(selected.reduce((acc, r) => acc + Math.max(0, Number(fn(r.item)) || 0), 0));
  const gross = sum(p => p.grossSalary);
  const socialSecurity = sum(p => p.socialSecurityAmount);
  const withheld = round2(selected.reduce((acc, r) => {
    const p = r.item;
    const amount = Number(p.irpfWithheldAmount) > 0 ? Number(p.irpfWithheldAmount) : (Number(p.grossSalary) || 0) * (Number(p.irpfRateApplied) || 0) / 100;
    return acc + Math.max(0, amount);
  }, 0));
  const net = sum(p => p.netSalary);
  const monthsCovered = new Set(selected.filter(r => r.month >= 0).map(r => r.month));
  const complete = monthsCovered.size >= 12;
  const missingMonths = Math.max(0, 12 - monthsCovered.size);
  const quota = complete && gross > 0 && typeof computeSpanishIrpfQuota === 'function'
    ? computeSpanishIrpfQuota(gross, socialSecurity, taxRules) : null;
  return {
    years, year, count: selected.length, monthsCovered: monthsCovered.size, missingMonths, complete,
    gross, socialSecurity, withheld, net,
    withholdingRate: gross > 0 ? round2(withheld / gross * 100) : 0,
    quota,
    balance: quota === null ? null : round2(quota - withheld),
    firstLabel: selected[0]?.item?.periodLabel || '',
    lastLabel: selected[selected.length - 1]?.item?.periodLabel || ''
  };
}
function fiscalSummaryText(f) {
  const lines = [
    `Resumen fiscal ${f.year} · nóminas registradas`,
    `Nóminas: ${f.count} · meses cubiertos: ${f.monthsCovered}/12${f.complete ? ' · año completo' : ` · faltan ${f.missingMonths} meses`}`,
    `Ingresos íntegros (bruto): ${formatEuro(f.gross)}`,
    `Gastos deducibles · Seguridad Social: ${formatEuro(f.socialSecurity)}`,
    `Retenciones IRPF: ${formatEuro(f.withheld)} (${formatPercent(f.withholdingRate)}% medio)`,
    `Neto percibido registrado: ${formatEuro(f.net)}`
  ];
  const status = getIrpfDatasetStatus(taxRules);
  if (f.quota !== null) {
    lines.push(`Cuota IRPF estimada (${status.label}): ${formatEuro(f.quota)}`);
    if (f.year !== taxRules.taxYear) lines.push(`Aviso: el año fiscal ${f.year} no coincide con el ejercicio de las tablas (${taxRules.taxYear}); la cuota es orientativa.`);
    if (status.warning) lines.push(`Aviso de tablas: ${status.warning}`);
    lines.push(`Resultado estimado: ${f.balance > 0 ? `${formatEuro(f.balance)} a pagar` : (f.balance < 0 ? `${formatEuro(-f.balance)} a devolver` : '0,00 €')}`);
  } else {
    lines.push('Resultado: aún no cerrable, faltan nóminas del año.');
  }
  lines.push('Orientativo: contrasta con el certificado de retenciones y el borrador de la Renta. No incluye otros ingresos, deducciones ni situaciones familiares.');
  return lines.join('\n');
}
function buildFiscalSummaryHtml() {
  const state = typeof loadToolsState === 'function' ? loadToolsState() : { fiscalExpanded:false, fiscalYear:0 };
  const f = computeFiscalSummary(state.fiscalYear);
  const status = f.count === 0 ? 'Sin nóminas registradas' : (f.complete ? `${f.year} completo · listo para revisar` : `${f.year} parcial · ${f.monthsCovered}/12 meses`);
  const balanceHtml = f.balance === null
    ? `<div class="fiscal-pending"><strong>Aún no cerrable</strong><span>Faltan ${f.missingMonths} ${f.missingMonths === 1 ? 'mes' : 'meses'} para estimar el resultado sin proyectar.</span></div>`
    : `<div class="fiscal-balance ${f.balance > 0 ? 'is-pay' : 'is-refund'}"><span>Resultado estimado</span><strong class="tabular">${f.balance > 0 ? `${formatEuro(f.balance)} a pagar` : (f.balance < 0 ? `${formatEuro(-f.balance)} a devolver` : '0,00 €')}</strong><small>Cuota estimada ${formatEuro(f.quota)} · ${esc(getIrpfDatasetStatus(taxRules).label)}</small></div>`;
  return `<section class="card fiscal-card" aria-label="Resumen fiscal anual para la Renta">
    <button type="button" class="subs-head fiscal-head" id="fiscal-toggle" aria-expanded="${state.fiscalExpanded ? 'true' : 'false'}">
      <span><strong>Resumen fiscal anual</strong><small>${esc(status)}</small></span>
      <span class="fiscal-head-badge">Renta</span>
      <span class="subs-chevron ${state.fiscalExpanded ? 'open' : ''}" aria-hidden="true">⌄</span>
    </button>
    ${state.fiscalExpanded ? `<div class="subs-body fiscal-body">
      <div class="fiscal-toolbar">
        <label class="field-label" for="fiscal-year">Año</label>
        <select class="input fiscal-year" id="fiscal-year" ${f.years.length ? '' : 'disabled'}>
          ${(f.years.length ? f.years : [f.year]).map(y => `<option value="${y}" ${y === f.year ? 'selected' : ''}>${y}</option>`).join('')}
        </select>
        <span class="fiscal-coverage">${f.count} ${f.count === 1 ? 'nómina' : 'nóminas'} · ${f.monthsCovered}/12 meses</span>
      </div>
      ${f.count === 0 ? `<div class="paro-empty">Carga tus nóminas para armar el resumen del año.</div>` : `
      <div class="subs-summary fiscal-summary-grid">
        <div><span>Ingresos íntegros</span><strong class="tabular">${formatEuro(f.gross)}</strong></div>
        <div><span>Seg. Social deducible</span><strong class="tabular">${formatEuro(f.socialSecurity)}</strong></div>
        <div><span>Retenciones IRPF</span><strong class="tabular">${formatEuro(f.withheld)}</strong></div>
        <div><span>Retención media</span><strong class="tabular">${formatPercent(f.withholdingRate)}%</strong></div>
      </div>
      ${balanceHtml}
      <div class="fiscal-actions">
        <button type="button" class="btn btn-tonal" id="btn-copy-fiscal">Copiar resumen</button>
        <button type="button" class="btn btn-ghost" id="btn-download-fiscal">Descargar .txt</button>
      </div>`}
      ${(() => { const st = getIrpfDatasetStatus(taxRules); const warns = [];
        if (f.year !== taxRules.taxYear) warns.push(`El año fiscal ${f.year} no coincide con el ejercicio de las tablas (${taxRules.taxYear}); la cuota es orientativa.`);
        if (st.warning) warns.push(st.warning);
        return warns.length ? `<div class="alert-box" role="status">${warns.map(w => `<span>${esc(w)}</span>`).join('')}</div>` : ''; })()}
      <p class="subs-note">Suma solo nóminas registradas del año elegido, sin proyectar. Para la Renta contrasta ingresos, Seguridad Social y retenciones con el certificado de tu empresa y el borrador; no incluye otros ingresos ni deducciones.</p>
    </div>` : ''}
  </section>`;
}
function bindFiscalSummary() {
  const toggle = document.getElementById('fiscal-toggle');
  if (!toggle) return;
  toggle.onclick = () => {
    const s = loadToolsState(); s.fiscalExpanded = !s.fiscalExpanded; saveToolsState(s); renderPayslipsTab();
  };
  const yearEl = document.getElementById('fiscal-year');
  if (yearEl) yearEl.onchange = () => {
    const s = loadToolsState(); s.fiscalYear = Number(yearEl.value) || 0; saveToolsState(s); renderPayslipsTab();
  };
  const copyBtn = document.getElementById('btn-copy-fiscal');
  if (copyBtn) copyBtn.onclick = async () => {
    const text = fiscalSummaryText(computeFiscalSummary(loadToolsState().fiscalYear));
    try { await navigator.clipboard.writeText(text); showToast('Resumen fiscal copiado'); }
    catch (_) { showToast('No se pudo copiar el resumen'); }
  };
  const downloadBtn = document.getElementById('btn-download-fiscal');
  if (downloadBtn) downloadBtn.onclick = () => {
    const f = computeFiscalSummary(loadToolsState().fiscalYear);
    const blob = new Blob([fiscalSummaryText(f)], { type:'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `resumen-fiscal-${f.year}.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
}
