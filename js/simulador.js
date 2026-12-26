// =========================================================
// TAB 4: SALARY RAISE / JOB OFFER SIMULATOR
// =========================================================
function saveSimulatorState() {
  try {
    const key = (cloudState.user && cloudState.user.uid)
      ? getUserStorageKey(KEYS.SIMULATOR, cloudState.user.uid)
      : KEYS.GUEST_SIMULATOR;
    localStorage.setItem(key, JSON.stringify(simulatorState));
    if (cloudState.user) localStorage.setItem(KEYS.SIMULATOR, JSON.stringify(simulatorState));
  } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('simulator');
}

function computeJobScenario(grossAnnual, bonusAnnual, periods, ssPct, irpfMode, irpfManualPct, rules) {
  const baseGross = round2(Math.max(0, Number(grossAnnual) || 0));
  const bonusGross = round2(Math.max(0, Number(bonusAnnual) || 0));
  const totalGross = round2(baseGross + bonusGross);
  const safeSs = clamp(Number(ssPct) || 0, 0, 40);
  const annualSs = round2(totalGross * (safeSs / 100));
  const autoIrpf = computeSpanishIrpfQuota(totalGross, annualSs, rules);
  const annualIrpf = irpfMode === 'manual'
    ? round2(totalGross * (clamp(Number(irpfManualPct) || 0, 0, 75) / 100))
    : autoIrpf;
  const effectiveIrpfPct = totalGross > 0 ? round2((annualIrpf / totalGross) * 100) : 0;
  const annualNet = round2(Math.max(0, totalGross - annualSs - annualIrpf));
  const safePeriods = periods === 14 ? 14 : 12;
  const monthlyNetByPay = round2(annualNet / safePeriods);
  const monthlyNetProrated12 = round2(annualNet / 12);
  return {
    baseGross,
    bonusGross,
    totalGross,
    annualSs,
    annualIrpf,
    autoIrpf,
    effectiveIrpfPct,
    annualNet,
    periods: safePeriods,
    monthlyNetByPay,
    monthlyNetProrated12
  };
}

function formatSimItemFormula(item, ctx = null) {
  if (!item) return '';
  if (item.mode === 'baremo_ratio') {
    const p = item.periods === 14 ? 14 : 12;
    if (!ctx || ctx.baremoGeneral <= 0) return `Baremo · Falta baremo general`;
    if ((Number(item.baremo) || 0) <= 0) return `Baremo · Falta baremo del ítem`;
    if (ctx.anticipo <= 0) return `Baremo · Falta anticipo laboral`;
    const m = computeSimulatorItemMonthly(item, ctx);
    return `Ant ${formatEuro(ctx.anticipo)} × (${formatBaremo(item.baremo)}/${formatBaremo(ctx.baremoGeneral)}) = ${formatEuro(m)} × ${p}`;
  }
  if (item.mode === 'extra_prorrateada') {
    const a = ctx ? ctx.anticipo : 0;
    const c = ctx ? ctx.complementos : 0;
    const m = computeSimulatorItemMonthly(item, ctx);
    return `(${formatEuro(a)} + ${formatEuro(c)}) ÷ 4 = ${formatEuro(m)} × 12`;
  }
  if (item.mode === 'monthly') {
    return `Mensual · ${formatEuro(item.amount)} × ${item.periods === 14 ? 14 : 12} pagas`;
  }
  if (item.mode === 'qty_monthly') {
    return `Variable · ${formatPercent(item.quantity)}/mes × ${formatEuro(item.rate)} × 12`;
  }
  if (item.mode === 'qty_annual') {
    return `Variable · ${formatPercent(item.quantity)}/año × ${formatEuro(item.rate)}`;
  }
  return item.kind === 'variable' ? 'Variable · Anual' : 'Fijo · Anual';
}

function buildSimulatorBreakdownHtml(side) {
  const isCur = side === 'cur';
  const useBd = isCur ? simulatorState.currentUseBreakdown : simulatorState.offerUseBreakdown;
  const items = isCur ? simulatorState.currentItems : simulatorState.offerItems;
  const isOpen = isCur ? Boolean(uiPrefs.simCurBreakdownExpanded) : Boolean(uiPrefs.simOffBreakdownExpanded);
  const sidePeriods = isCur ? simulatorState.currentPeriods : simulatorState.offerPeriods;
  const sideBaremo = isCur ? simulatorState.currentBaremoGeneral : simulatorState.offerBaremoGeneral;

  if (!useBd) return '';

  const totals = computeSimulatorBreakdownTotals(items, sideBaremo);
  const ctx = totals.ctx;
  const fixedPct = totals.total > 0 ? Math.round((totals.fixed / totals.total) * 100) : 0;
  const varPct = totals.total > 0 ? Math.max(0, 100 - fixedPct) : 0;
  const splitLabel = items.length === 0
    ? 'Sin ítems'
    : (totals.variable > 0.005
        ? `Fijo ${fixedPct}% · Var ${varPct}%`
        : `${items.length} ${items.length === 1 ? 'ítem fijo' : 'ítems fijos'}`);

  const itemsHtml = items.length === 0
    ? `<div style="font-size:0.76rem;color:var(--text-muted);padding:0.2rem 0.1rem">Añade los conceptos que forman tu bruto (anticipo laboral, complementos, extra prorrateada, baremo, nocturnidad, festivos...):</div>`
    : items.map(it => {
        const ann = computeSimulatorItemAnnual(it, ctx);
        const monthlyVal = computeSimulatorItemMonthly(it, ctx);
        const isEditing = editingSimItemKey === `${side}:${it.id}`;
        const isVar = it.kind === 'variable';
        const modeGroup = it.mode === 'annual'
          ? 'annual'
          : (it.mode === 'monthly'
              ? 'monthly'
              : (it.mode === 'baremo_ratio'
                  ? 'baremo_ratio'
                  : (it.mode === 'extra_prorrateada' ? 'extra_prorrateada' : 'qty')));
        const effectiveRole = it.simRole && it.simRole !== 'none'
          ? it.simRole
          : (ctx.anticipoIds.has(it.id) ? 'anticipo' : (ctx.compIds.has(it.id) ? 'complemento' : 'none'));
        const roleBadge = it.mode === 'baremo_ratio'
          ? `<span class="sim-role-pill is-formula">Baremo</span>`
          : (it.mode === 'extra_prorrateada'
              ? `<span class="sim-role-pill is-formula">Extra/4</span>`
              : (effectiveRole === 'anticipo'
                  ? `<span class="sim-role-pill">Anticipo</span>`
                  : (effectiveRole === 'complemento' ? `<span class="sim-role-pill is-comp">Compl.</span>` : '')));
        return `
          <div class="sim-bd-item ${isEditing ? 'is-editing' : ''}" data-sim-item-box="${side}:${esc(it.id)}">
            <div class="sim-bd-item-row" data-sim-item-toggle="${side}:${esc(it.id)}" role="button" tabindex="0" aria-expanded="${isEditing ? 'true' : 'false'}">
              <div class="sim-bd-item-main">
                <span class="sim-item-dot ${isVar ? 'is-var' : ''}" data-sim-item-dot="${side}:${esc(it.id)}"></span>
                <div class="sim-item-text">
                  <span class="sim-item-name" data-sim-item-name="${side}:${esc(it.id)}">${esc(it.name || 'Concepto')}${roleBadge}</span>
                  <span class="sim-item-meta tabular" data-sim-item-meta="${side}:${esc(it.id)}">${esc(formatSimItemFormula(it, ctx))}</span>
                </div>
              </div>
              <div class="sim-bd-item-right">
                <div class="sim-item-amt-stack tabular">
                  <span class="sim-item-amt" data-sim-item-total="${side}:${esc(it.id)}">${formatEuro(ann)}</span>
                  <span class="sim-item-monthly" data-sim-item-monthly="${side}:${esc(it.id)}">${formatEuro(monthlyVal)}/mes</span>
                </div>
                <button class="sim-item-del-btn" type="button" data-sim-item-del="${side}:${esc(it.id)}" title="Eliminar ítem" aria-label="Eliminar ${esc(it.name || 'ítem')}">
                  <svg style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                </button>
              </div>
            </div>
            ${isEditing ? `
              <div class="sim-bd-editor">
                <div class="sim-bd-ed-row">
                  <input class="input" type="text" maxlength="60" value="${esc(it.name)}" placeholder="Nombre (ej. Anticipo laboral)" data-sim-item-field="name" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Nombre del concepto" />
                  <div class="sim-bd-seg" role="group" aria-label="Tipo de concepto">
                    <button type="button" class="${!isVar ? 'active' : ''}" data-sim-item-kind="${side}:${esc(it.id)}:fixed">Fijo</button>
                    <button type="button" class="${isVar ? 'active is-var' : ''}" data-sim-item-kind="${side}:${esc(it.id)}:variable">Variable</button>
                  </div>
                </div>
                <div class="sim-bd-ed-row">
                  <div class="sim-bd-seg wrap" role="group" aria-label="Fórmula de cálculo">
                    <button type="button" class="${modeGroup === 'annual' ? 'active' : ''}" data-sim-item-mode="${side}:${esc(it.id)}:annual">Anual</button>
                    <button type="button" class="${modeGroup === 'monthly' ? 'active' : ''}" data-sim-item-mode="${side}:${esc(it.id)}:monthly">Mensual</button>
                    <button type="button" class="${modeGroup === 'qty' ? 'active' : ''}" data-sim-item-mode="${side}:${esc(it.id)}:qty">Cant. × €</button>
                    <button type="button" class="${modeGroup === 'baremo_ratio' ? 'active' : ''}" data-sim-item-mode="${side}:${esc(it.id)}:baremo_ratio">Baremo (b/B)</button>
                    <button type="button" class="${modeGroup === 'extra_prorrateada' ? 'active' : ''}" data-sim-item-mode="${side}:${esc(it.id)}:extra_prorrateada">Extra (÷4)</button>
                  </div>
                </div>
                ${modeGroup !== 'extra_prorrateada' ? `
                  <div class="sim-bd-ed-row">
                    <span style="font-size:0.7rem;font-weight:700;color:var(--text-muted)">Rol en fórmulas:</span>
                    <div class="sim-bd-seg" role="group" aria-label="Rol del concepto en fórmulas">
                      <button type="button" class="${it.simRole === 'none' || !it.simRole ? 'active' : ''}" data-sim-item-role="${side}:${esc(it.id)}:none">Auto</button>
                      ${modeGroup !== 'baremo_ratio' ? `<button type="button" class="${it.simRole === 'anticipo' ? 'active' : ''}" data-sim-item-role="${side}:${esc(it.id)}:anticipo">Anticipo</button>` : ''}
                      <button type="button" class="${it.simRole === 'complemento' ? 'active' : ''}" data-sim-item-role="${side}:${esc(it.id)}:complemento">Complemento</button>
                    </div>
                  </div>
                ` : ''}
                ${modeGroup === 'annual' ? `
                  <div class="sim-bd-ed-row">
                    <input class="input tabular" type="number" step="50" min="0" value="${it.amount || ''}" placeholder="Importe anual (€)" data-sim-item-field="amount" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Importe anual en euros" />
                  </div>
                ` : (modeGroup === 'monthly' ? `
                  <div class="sim-bd-ed-row">
                    <input class="input tabular" type="number" step="10" min="0" value="${it.amount || ''}" placeholder="€/mes" data-sim-item-field="amount" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Importe mensual en euros" />
                    <div class="sim-bd-seg" role="group" aria-label="Pagas al año">
                      <button type="button" class="${it.periods !== 14 ? 'active' : ''}" data-sim-item-periods="${side}:${esc(it.id)}:12">× 12</button>
                      <button type="button" class="${it.periods === 14 ? 'active' : ''}" data-sim-item-periods="${side}:${esc(it.id)}:14">× 14</button>
                    </div>
                  </div>
                ` : (modeGroup === 'baremo_ratio' ? `
                  <div class="sim-bd-ed-row">
                    <input class="input tabular" type="number" step="any" min="0" value="${it.baremo || ''}" placeholder="Baremo específico del ítem" data-sim-item-field="baremo" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Baremo específico del ítem" />
                    <div class="sim-bd-seg" role="group" aria-label="Pagas al año">
                      <button type="button" class="${it.periods !== 14 ? 'active' : ''}" data-sim-item-periods="${side}:${esc(it.id)}:12">× 12</button>
                      <button type="button" class="${it.periods === 14 ? 'active' : ''}" data-sim-item-periods="${side}:${esc(it.id)}:14">× 14</button>
                    </div>
                  </div>
                  <div style="font-size:0.72rem;color:var(--text-muted);line-height:1.35" data-sim-item-formula-hint="${side}:${esc(it.id)}">
                    Fórmula: <strong>Anticipo (${formatEuro(ctx.anticipo)}) × (${esc(formatBaremo(it.baremo))} / ${esc(formatBaremo(ctx.baremoGeneral))})</strong> = <strong class="tabular">${formatEuro(monthlyVal)}/mes</strong>
                  </div>
                ` : (modeGroup === 'extra_prorrateada' ? `
                  <div style="font-size:0.73rem;color:var(--text-muted);line-height:1.4;padding:0.35rem 0.5rem;border-radius:var(--radius-sm);background:var(--bg-subtle);border:1px solid var(--border)" data-sim-item-formula-hint="${side}:${esc(it.id)}">
                    Se calcula automáticamente: <strong>(Anticipo ${formatEuro(ctx.anticipo)} + Complementos ${formatEuro(ctx.complementos)}) ÷ 4</strong> = <strong class="tabular" style="color:var(--primary)">${formatEuro(monthlyVal)}/mes</strong> (× 12 = ${formatEuro(ann)}/año).
                  </div>
                ` : `
                  <div class="sim-bd-ed-row">
                    <input class="input tabular" type="number" step="1" min="0" value="${it.quantity || ''}" placeholder="Cant." data-sim-item-field="quantity" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Cantidad" />
                    <span style="font-size:0.8rem;font-weight:700;color:var(--text-muted)">×</span>
                    <input class="input tabular" type="number" step="0.5" min="0" value="${it.rate || ''}" placeholder="€/ud" data-sim-item-field="rate" data-sim-item-target="${side}:${esc(it.id)}" aria-label="Euros por unidad" />
                    <div class="sim-bd-seg" role="group" aria-label="Periodo">
                      <button type="button" class="${it.mode === 'qty_monthly' ? 'active' : ''}" data-sim-item-qmode="${side}:${esc(it.id)}:qty_monthly">Al mes</button>
                      <button type="button" class="${it.mode === 'qty_annual' ? 'active' : ''}" data-sim-item-qmode="${side}:${esc(it.id)}:qty_annual">Al año</button>
                    </div>
                  </div>
                `)))}
                <div class="sim-bd-ed-foot" style="justify-content:flex-end">
                  <button class="btn btn-tonal" type="button" data-sim-item-done="${side}:${esc(it.id)}" style="min-height:34px;padding:0.25rem 0.72rem;font-size:0.76rem">Listo</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

  return `
    <div class="sim-bd-card ${isOpen ? 'is-open' : ''}" id="sim-bd-card-${side}">
      <button class="sim-bd-head" type="button" data-sim-bd-toggle="${side}" aria-expanded="${isOpen ? 'true' : 'false'}">
        <div class="sim-bd-head-left">
          <svg class="sim-bd-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
          <span class="sim-bd-title">Desglose (${items.length})</span>
          <span class="sim-bd-split-pill" data-sim-bd-split="${side}">${esc(splitLabel)}</span>
        </div>
        <div class="sim-item-amt-stack tabular">
          <span class="sim-bd-total" data-sim-bd-total="${side}">${formatEuro(totals.total)}</span>
          <span class="sim-item-monthly" data-sim-bd-monthly="${side}">${formatEuro(round2(totals.total / 12))}/mes</span>
        </div>
      </button>
      <div class="sim-bd-split-bar" aria-hidden="true">
        <span class="sim-bd-split-fixed" data-sim-bd-bar-fixed="${side}" style="width:${fixedPct}%"></span>
        <span class="sim-bd-split-var" data-sim-bd-bar-var="${side}" style="width:${varPct}%"></span>
      </div>
      <div class="sim-bd-body">
        <div class="sim-bd-inner">
          <div class="sim-bd-content">
            ${itemsHtml}
            <div class="sim-bd-footer">
              <div class="sim-bd-quick-chips">
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:custom" style="color:var(--primary);border-color:var(--primary-border);background:var(--primary-tint)">+ Ítem</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:anticipo">+ Anticipo (${sidePeriods}p)</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:baremo">+ Ítem baremo</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:extra">+ Extra prorr.</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:nocturnidad">+ Nocturnidad</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:festivos">+ Festivos</button>
                <button type="button" class="sim-bd-quick-chip" data-sim-quick-item="${side}:incentivos">+ Variable</button>
              </div>
              ${!isCur && simulatorState.currentItems.length > 0 ? `
                <button type="button" class="sim-bd-quick-chip" id="btn-sim-copy-bd-from-cur" style="color:var(--secondary);border-color:var(--secondary-border)">Copiar de Actual</button>
              ` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildSimulatorLedgerHtml(cur, off) {
  const diffAnnualGross = round2(off.totalGross - cur.totalGross);
  const diffAnnualNet = round2(off.annualNet - cur.annualNet);
  const diffMonthly12 = round2(off.monthlyNetProrated12 - cur.monthlyNetProrated12);
  const diffPctNet = cur.annualNet > 0 ? round2((diffAnnualNet / cur.annualNet) * 100) : (off.annualNet > 0 ? 100 : 0);
  // Escalas visuales independientes: no intervienen en los cálculos del simulador.
  const grossBarScale = Math.max(cur.totalGross, off.totalGross, 1);
  const netBarScale = Math.max(cur.monthlyNetProrated12, off.monthlyNetProrated12, 1);
  const grossCurrentBar = clamp((cur.totalGross / grossBarScale) * 100, 0, 100);
  const grossOfferBar = clamp((off.totalGross / grossBarScale) * 100, 0, 100);
  const netCurrentBar = clamp((cur.monthlyNetProrated12 / netBarScale) * 100, 0, 100);
  const netOfferBar = clamp((off.monthlyNetProrated12 / netBarScale) * 100, 0, 100);

  const curSplit = simulatorState.currentUseBreakdown && simulatorState.currentItems.length > 0
    ? computeSimulatorBreakdownTotals(simulatorState.currentItems, simulatorState.currentBaremoGeneral)
    : null;
  const offSplit = simulatorState.offerUseBreakdown && simulatorState.offerItems.length > 0
    ? computeSimulatorBreakdownTotals(simulatorState.offerItems, simulatorState.offerBaremoGeneral)
    : null;

  const isGain = diffAnnualNet > 0.005;
  const isLoss = diffAnnualNet < -0.005;
  const heroClass = isGain ? '' : (isLoss ? 'sim-hero-loss' : 'sim-hero-neutral');
  const diffSign = isGain ? '+ ' : (isLoss ? '− ' : '');
  const diffColor = isGain ? 'var(--secondary-vibrant)' : (isLoss ? 'var(--rose-vibrant)' : 'var(--ledger-text)');


  const pctBadge = cur.annualNet > 0 && (isGain || isLoss)
    ? ` (${isGain ? '+' : '−'}${formatPercent(Math.abs(diffPctNet))}% neto)`
    : '';


  return `
    <div class="ledger-card primary-surface mobile-collapsible hide-toggle-val-when-open ${isMobileLedgerOpen('sim') ? 'is-open' : ''}">
      ${renderMobileLedgerToggle('sim', 'Comparativa Neta Real', `${diffSign}${formatEuro(Math.abs(diffMonthly12))}`, 'Diferencia mensual · ver tabla')}
      <div class="ledger-collapsible-body">
        <div class="ledger-header">
          <div class="ledger-title">Comparativa Neta Real</div>
          <div style="display:flex;align-items:center;gap:0.25rem">
            <button class="btn-ledger-outline" id="btn-copy-sim" type="button">
              <svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
              Copiar
            </button>
          </div>
        </div>

        <div class="ledger-hero sim-result-hero ${heroClass}">
          <div>
            <div class="ledger-hero-kicker">DIFERENCIA NETA MENSUAL (PRORR. 12)</div>
            <div class="ledger-hero-sub"><span class="sim-annual-diff-badge ${isGain ? 'is-gain' : (isLoss ? 'is-loss' : 'is-neutral')}">Diferencia anual · ${diffSign}${formatEuro(Math.abs(diffAnnualNet))}${esc(pctBadge)}</span></div>
          </div>
          <div class="ledger-hero-amount tabular" style="color:${diffColor}">${diffSign}${formatEuro(Math.abs(diffMonthly12))}</div>
        </div>

        <div class="sim-compare-bars" aria-label="Comparación visual entre situación actual y nueva oferta">
          <div class="sim-compare-bars-title">Comparativa visual</div>
          <div class="sim-compare-bar-group">
            <div class="sim-compare-bar-label"><span>Bruto anual</span></div>
            <div class="sim-compare-bar-row"><span>Actual</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-current" style="width:${grossCurrentBar}%"></span></div></div>
            <div class="sim-compare-bar-row"><span>Oferta</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-offer" style="width:${grossOfferBar}%"></span></div></div>
          </div>
          <div class="sim-compare-bar-group">
            <div class="sim-compare-bar-label"><span>Neto mensual (12 meses)</span></div>
            <div class="sim-compare-bar-row"><span>Actual</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-current" style="width:${netCurrentBar}%"></span></div></div>
            <div class="sim-compare-bar-row"><span>Oferta</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-offer" style="width:${netOfferBar}%"></span></div></div>
          </div>
          <div class="sim-compare-bars-legend"><span><i class="is-current"></i> Actual</span><span><i class="is-offer"></i> Nueva oferta</span></div>
        </div>

        <table class="sim-compare-table">
          <thead>
            <tr>
              <th>Concepto</th>
              <th>Actual</th>
              <th>Oferta</th>
            </tr>
          </thead>
          <tbody class="tabular">
            <tr>
              <td>Bruto anual${off.bonusGross > 0 ? ' (incl. bonus)' : ''}</td>
              <td>${formatEuro(cur.totalGross)}</td>
              <td style="color:var(--secondary-vibrant)">${formatEuro(off.totalGross)}</td>
            </tr>
            ${(curSplit || offSplit) ? `
            <tr style="font-size:0.72rem;opacity:0.86">
              <td>↳ Fijo / Variable</td>
              <td>${curSplit ? `${formatEuro(curSplit.fixed)} / ${formatEuro(curSplit.variable)}` : 'Importe único'}</td>
              <td>${offSplit ? `${formatEuro(offSplit.fixed)} / ${formatEuro(offSplit.variable)}` : 'Importe único'}</td>
            </tr>
            ` : ''}
            <tr>
              <td>Seguridad Social</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(cur.annualSs)}</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(off.annualSs)}</td>
            </tr>
            <tr>
              <td>IRPF anual (${esc(getIrpfDatasetStatus(taxRules).community.label)} · ${taxRules.taxYear})</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(cur.annualIrpf)}</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(off.annualIrpf)}</td>
            </tr>
            <tr>
              <td>Tipo efectivo IRPF</td>
              <td>${formatPercent(cur.effectiveIrpfPct)}%</td>
              <td>${formatPercent(off.effectiveIrpfPct)}%</td>
            </tr>
            <tr>
              <td>Neto anual</td>
              <td>${formatEuro(cur.annualNet)}</td>
              <td style="color:var(--secondary-vibrant)">${formatEuro(off.annualNet)}</td>
            </tr>
            ${(cur.periods === 14 || off.periods === 14) ? `
            <tr>
              <td>Neto por paga (${cur.periods} vs ${off.periods})</td>
              <td>${formatEuro(cur.monthlyNetByPay)}</td>
              <td>${formatEuro(off.monthlyNetByPay)}</td>
            </tr>` : ''}
            <tr class="sim-highlight">
              <td>Neto mensual (12 meses)</td>
              <td>${formatEuro(cur.monthlyNetProrated12)}</td>
              <td style="color:var(--secondary-vibrant)">${formatEuro(off.monthlyNetProrated12)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function getCurrentSimScenarios() {
  const cur = computeJobScenario(
    simulatorState.currentGrossAnnual,
    0,
    simulatorState.currentPeriods,
    simulatorState.currentSsPct,
    simulatorState.currentIrpfMode,
    simulatorState.currentIrpfManualPct,
    taxRules
  );
  const off = computeJobScenario(
    simulatorState.offerGrossAnnual,
    simulatorState.offerBonusAnnual,
    simulatorState.offerPeriods,
    simulatorState.offerSsPct,
    simulatorState.offerIrpfMode,
    simulatorState.offerIrpfManualPct,
    taxRules
  );
  return { cur, off };
}

function refreshSimulatorLiveTotals() {
  const host = document.getElementById('sim-ledger-host');
  if (!host) return;
  const { cur, off } = getCurrentSimScenarios();
  host.innerHTML = buildSimulatorLedgerHtml(cur, off);
  bindCopySimBtn(cur, off);
}

function bindCopySimBtn(cur, off) {
  const btn = document.getElementById('btn-copy-sim');
  if (!btn) return;
  btn.onclick = () => {
    const diffNetYear = round2(off.annualNet - cur.annualNet);
    const diffNetMonth = round2(off.monthlyNetProrated12 - cur.monthlyNetProrated12);
    const sign = diffNetYear > 0 ? '+' : '';
    const lines = [
      `Comparativa salarial (${getIrpfDatasetStatus(taxRules).label}):`,
      `Actual: ${formatEuro(cur.totalGross)} brutos/año (${cur.periods} pagas) -> ${formatEuro(cur.monthlyNetProrated12)} netos/mes (prorr. 12) | IRPF ${formatPercent(cur.effectiveIrpfPct)}%`,
      `Oferta: ${formatEuro(off.totalGross)} brutos/año (${off.periods} pagas) -> ${formatEuro(off.monthlyNetProrated12)} netos/mes (prorr. 12) | IRPF ${formatPercent(off.effectiveIrpfPct)}%`,
      `Diferencia: ${sign}${formatEuro(diffNetMonth)}/mes (${sign}${formatEuro(diffNetYear)}/año)`
    ];
    const text = lines.join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast('Comparativa copiada al portapapeles')).catch(() => showToast('No se pudo copiar'));
    } else {
      showToast('Portapapeles no disponible');
    }
  };
}

function renderSimulatorTab() {
  // v178: el simulador de salario es privado y sigue disponible aunque
  // las simulaciones guardadas del hogar estén en «solo total».
  const container = document.getElementById('tab-simulador');
  if (!container) return;
  if (simulatorState.currentUseBreakdown) {
    simulatorState.currentGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.currentItems, simulatorState.currentBaremoGeneral).total;
  }
  if (simulatorState.offerUseBreakdown) {
    simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.offerItems, simulatorState.offerBaremoGeneral).total;
  }
  const { cur, off } = getCurrentSimScenarios();

  const curHasBd = Boolean(simulatorState.currentUseBreakdown);
  const offHasBd = Boolean(simulatorState.offerUseBreakdown);
  // v238: pestañas internas Sueldo | Paro | Alquiler | Despido | IRPF | Horas | Jubilación | Antigüedad.
  const simTab = loadToolsState().simTab;
  if (simTab === 'paro') { renderParoTab(container); return; }
  if (simTab === 'rent') { renderRentTab(container); return; }
  if (simTab === 'despido') { renderDespidoTab(container); return; }
  if (simTab === 'irpf') { renderIrpfCommunityTab(container); return; }
  if (simTab === 'hours') { renderHoursTab(container); return; }
  if (simTab === 'jubilacion') { renderJubilacionTab(container); return; }
  if (simTab === 'antiguedad') { renderAntiguedadTab(container); return; }
  container.innerHTML = `${buildSimulatorInnerTabs('salary')}
    <div class="salary-grid">
      <div class="stack">
        <!-- CURRENT JOB CARD -->
        <div class="card flat-section sim-current-card">
          <div class="card-header">
            <div>
              <div class="card-header-title">Situación actual</div>
            </div>
            <button class="btn btn-ghost" id="btn-sim-load-salary" type="button" style="min-height:44px;padding:0.3rem 0.65rem;font-size:0.78rem">
              Cargar de Sueldo
            </button>
          </div>
          <div class="card-body">
            <div class="field-group">
              <div class="sim-gross-head">
                <label class="field-label"${curHasBd ? '' : ' for="sim-cur-gross"'}>Bruto anual actual (€)</label>
                ${curHasBd ? `
                  <button class="sim-breakdown-pill-btn is-muted" type="button" data-sim-disable-bd="cur" title="Volver a introducir un único bruto manual">Importe único</button>
                ` : `
                  <button class="sim-breakdown-pill-btn" type="button" data-sim-enable-bd="cur">${simulatorState.currentItems.length > 0 ? `Usar desglose (${simulatorState.currentItems.length})` : 'Desglosar en ítems'}</button>
                `}
              </div>
              ${curHasBd ? '' : `<input class="input tabular" id="sim-cur-gross" type="number" step="100" min="0" value="${simulatorState.currentGrossAnnual}" />`}
            </div>

            ${buildSimulatorBreakdownHtml('cur')}

            <button class="sim-adv-toggle ${uiPrefs.simCurAdvExpanded ? 'is-open' : ''}" type="button" id="btn-sim-cur-adv">
              <span>Ajustes avanzados (${simulatorState.currentPeriods} pagas · IRPF ${simulatorState.currentIrpfMode === 'auto' ? 'auto' : formatPercent(simulatorState.currentIrpfManualPct) + '%'})</span>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
            </button>

            <div class="sim-adv-body ${uiPrefs.simCurAdvExpanded ? '' : 'is-collapsed'}" id="sim-cur-adv-body">
              <div class="accordion-inner" style="display:flex;flex-direction:column;gap:0.75rem">
                <div class="field-group">
                  <label class="field-label" for="sim-cur-ss">Seg. Social estimada (%)</label>
                  <input class="input tabular" id="sim-cur-ss" type="number" step="0.05" min="0" max="40" value="${simulatorState.currentSsPct}" />
                </div>

                <div class="field-group">
                  <span class="field-label">Pagas anuales</span>
                  <div class="pill-row">
                    <button class="choice-pill ${simulatorState.currentPeriods === 12 ? 'selected' : ''}" type="button" data-sim-cur-periods="12">12 pagas</button>
                    <button class="choice-pill ${simulatorState.currentPeriods === 14 ? 'selected' : ''}" type="button" data-sim-cur-periods="14">14 pagas</button>
                  </div>
                </div>

                <div class="field-group">
                  <span class="field-label">Cálculo de IRPF actual</span>
                  <div class="pill-row">
                    <button class="choice-pill ${simulatorState.currentIrpfMode === 'auto' ? 'selected' : ''}" type="button" data-sim-cur-irpf="auto">Automático (tramos)</button>
                    <button class="choice-pill ${simulatorState.currentIrpfMode === 'manual' ? 'selected' : ''}" type="button" data-sim-cur-irpf="manual">Manual (%)</button>
                  </div>
                  ${simulatorState.currentIrpfMode === 'manual' ? `
                    <div style="margin-top:4px;max-width:200px">
                      <input class="input tabular" id="sim-cur-irpf-pct" type="number" step="0.1" min="0" max="75" value="${simulatorState.currentIrpfManualPct}" placeholder="Ej. 18" />
                    </div>
                  ` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- OFFER / RAISE CARD -->
        <div class="card flat-section sim-offer-card">
          <div class="card-header">
            <div>
              <div class="card-header-title">Nueva oferta</div>
            </div>
          </div>
          <div class="card-body">
            <div>
              <div class="sim-raise-custom-row">
                <label class="field-label" for="sim-off-raise-pct" style="margin:0;white-space:nowrap">Subida manual:</label>
                <div class="sim-raise-input-wrap">
                  <input class="input tabular" id="sim-off-raise-pct" type="number" step="0.1" min="-90" max="500" value="${(() => {
                    const curB = simulatorState.currentBaremoGeneral;
                    const offB = simulatorState.offerBaremoGeneral;
                    if (simulatorState.currentUseBreakdown && simulatorState.offerUseBreakdown && simulatorState.currentItems.length > 0 && simulatorState.offerItems.length > 0) {
                      const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, curB);
                      const offCtx = resolveSimulatorSideContext(simulatorState.offerItems, offB);
                      if (curCtx.anticipo > 0 && offCtx.anticipo > 0) {
                        return round2(((offCtx.anticipo - curCtx.anticipo) / curCtx.anticipo) * 100);
                      }
                    }
                    return simulatorState.currentGrossAnnual > 0 ? round2(((simulatorState.offerGrossAnnual - simulatorState.currentGrossAnnual) / simulatorState.currentGrossAnnual) * 100) : '';
                  })()}" placeholder="Ej. 3" aria-label="Porcentaje de subida manual" />
                  <span class="sim-raise-suffix">%</span>
                </div>
                <button class="btn btn-tonal" id="btn-sim-apply-raise-pct" type="button" style="min-height:44px;padding:0.4rem 0.9rem;font-size:0.82rem">Aplicar</button>
              </div>
              <div id="sim-raise-impact-hint" class="tabular" style="font-size:0.72rem;color:var(--text-muted);margin-top:0.35rem;line-height:1.35"></div>

              <div class="sim-baremo-offer-box">
                <span style="font-size:0.75rem;font-weight:700;color:var(--primary)">Suba de baremo</span>
                <div class="sim-baremo-offer-row">
                  <div class="sim-baremo-field">
                    <label for="sim-baremo-cur-quick">Baremo actual</label>
                    <input class="input tabular" id="sim-baremo-cur-quick" type="number" step="any" min="0" value="${simulatorState.currentBaremoGeneral > 0 ? simulatorState.currentBaremoGeneral : ''}" placeholder="Ej. 1250" />
                  </div>
                  <div class="sim-baremo-field">
                    <label for="sim-baremo-off-quick">Baremo oferta</label>
                    <input class="input tabular" id="sim-baremo-off-quick" type="number" step="any" min="0" value="${simulatorState.offerBaremoGeneral > 0 ? simulatorState.offerBaremoGeneral : ''}" placeholder="Ej. 1300" />
                  </div>
                  <button class="btn btn-tonal" id="btn-sim-apply-baremo" type="button" style="min-height:38px;padding:0.35rem 0.78rem;font-size:0.78rem;align-self:flex-end">Aplicar</button>
                </div>
              </div>
            </div>

            <div class="field-group">
              <div class="sim-gross-head">
                <label class="field-label"${offHasBd ? '' : ' for="sim-off-gross"'}>Bruto anual oferta (€)</label>
                ${offHasBd ? `
                  <button class="sim-breakdown-pill-btn is-muted" type="button" data-sim-disable-bd="off" title="Volver a introducir un único bruto manual">Importe único</button>
                ` : `
                  <button class="sim-breakdown-pill-btn" type="button" data-sim-enable-bd="off">${simulatorState.offerItems.length > 0 ? `Usar desglose (${simulatorState.offerItems.length})` : 'Desglosar en ítems'}</button>
                `}
              </div>
              ${offHasBd ? '' : `<input class="input tabular" id="sim-off-gross" type="number" step="100" min="0" value="${simulatorState.offerGrossAnnual}" />`}
            </div>

            ${buildSimulatorBreakdownHtml('off')}

            <button class="sim-adv-toggle ${uiPrefs.simOffAdvExpanded ? 'is-open' : ''}" type="button" id="btn-sim-off-adv">
              <span>Bonus y ajustes avanzados (${simulatorState.offerPeriods} pagas · IRPF ${simulatorState.offerIrpfMode === 'auto' ? 'auto' : formatPercent(simulatorState.offerIrpfManualPct) + '%'})</span>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
            </button>

            <div class="sim-adv-body ${uiPrefs.simOffAdvExpanded ? '' : 'is-collapsed'}" id="sim-off-adv-body">
              <div class="accordion-inner" style="display:flex;flex-direction:column;gap:0.75rem">
                <div class="sim-grid-2">
                  <div class="field-group">
                    <label class="field-label" for="sim-off-bonus">Variable / bonus anual (€)</label>
                    <input class="input tabular" id="sim-off-bonus" type="number" step="100" min="0" value="${simulatorState.offerBonusAnnual}" />
                  </div>
                  <div class="field-group">
                    <label class="field-label" for="sim-off-ss">Seg. Social estimada (%)</label>
                    <input class="input tabular" id="sim-off-ss" type="number" step="0.05" min="0" max="40" value="${simulatorState.offerSsPct}" />
                  </div>
                </div>

                <div class="field-group">
                  <span class="field-label">Pagas anuales</span>
                  <div class="pill-row">
                    <button class="choice-pill ${simulatorState.offerPeriods === 12 ? 'selected' : ''}" type="button" data-sim-off-periods="12">12 pagas</button>
                    <button class="choice-pill ${simulatorState.offerPeriods === 14 ? 'selected' : ''}" type="button" data-sim-off-periods="14">14 pagas</button>
                  </div>
                </div>

                <div class="field-group">
                  <span class="field-label">Cálculo de IRPF en la oferta</span>
                  <div class="pill-row">
                    <button class="choice-pill ${simulatorState.offerIrpfMode === 'auto' ? 'selected' : ''}" type="button" data-sim-off-irpf="auto">Automático (tramos)</button>
                    <button class="choice-pill ${simulatorState.offerIrpfMode === 'manual' ? 'selected' : ''}" type="button" data-sim-off-irpf="manual">Manual (%)</button>
                  </div>
                  ${simulatorState.offerIrpfMode === 'manual' ? `
                    <div style="margin-top:4px;max-width:200px">
                      <input class="input tabular" id="sim-off-irpf-pct" type="number" step="0.1" min="0" max="75" value="${simulatorState.offerIrpfManualPct}" placeholder="Ej. 20" />
                    </div>
                  ` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>


      <div class="sticky-col" id="sim-ledger-host">
        ${buildSimulatorLedgerHtml(cur, off)}
      </div>
    </div>
  `;

  bindSimulatorEvents(cur, off);
}

function bindSimulatorEvents(cur, off) {
  bindCopySimBtn(cur, off);

  const syncRaiseImpactHint = () => {
    const hintEl = document.getElementById('sim-raise-impact-hint');
    if (!hintEl) return;
    const hasCurBd = simulatorState.currentUseBreakdown && simulatorState.currentItems.length > 0;
    const hasOffBd = simulatorState.offerUseBreakdown && simulatorState.offerItems.length > 0;
    if (hasCurBd && hasOffBd) {
      const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, simulatorState.currentBaremoGeneral);
      const offCtx = resolveSimulatorSideContext(simulatorState.offerItems, simulatorState.offerBaremoGeneral);
      if (curCtx.anticipo > 0 && offCtx.anticipo > 0) {
        const antPct = round2(((offCtx.anticipo - curCtx.anticipo) / curCtx.anticipo) * 100);
        const grossPct = simulatorState.currentGrossAnnual > 0
          ? round2(((simulatorState.offerGrossAnnual - simulatorState.currentGrossAnnual) / simulatorState.currentGrossAnnual) * 100)
          : 0;
        const sA = antPct > 0 ? '+' : '';
        const sG = grossPct > 0 ? '+' : '';
        hintEl.textContent = `Sube sobre anticipo laboral: ${formatEuro(curCtx.anticipo)} → ${formatEuro(offCtx.anticipo)}/m (${sA}${formatPercent(antPct)}%) · Bruto total: ${sG}${formatPercent(grossPct)}%`;
        return;
      }
    }
    if (hasCurBd) {
      const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, simulatorState.currentBaremoGeneral);
      if (curCtx.anticipo > 0) {
        hintEl.textContent = `El % se aplicará al anticipo laboral (${formatEuro(curCtx.anticipo)}/m) y recalculará baremo y extra prorrateada.`;
        return;
      }
    }
    hintEl.textContent = '';
  };

  const syncRaisePctField = () => {
    const pctEl = document.getElementById('sim-off-raise-pct');
    syncRaiseImpactHint();
    if (!pctEl || document.activeElement === pctEl) return;
    if (simulatorState.currentUseBreakdown && simulatorState.offerUseBreakdown && simulatorState.currentItems.length > 0 && simulatorState.offerItems.length > 0) {
      const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, simulatorState.currentBaremoGeneral);
      const offCtx = resolveSimulatorSideContext(simulatorState.offerItems, simulatorState.offerBaremoGeneral);
      if (curCtx.anticipo > 0 && offCtx.anticipo > 0) {
        pctEl.value = String(round2(((offCtx.anticipo - curCtx.anticipo) / curCtx.anticipo) * 100));
        return;
      }
    }
    if (simulatorState.currentGrossAnnual > 0) {
      const pct = round2(((simulatorState.offerGrossAnnual - simulatorState.currentGrossAnnual) / simulatorState.currentGrossAnnual) * 100);
      pctEl.value = String(pct);
    } else {
      pctEl.value = '';
    }
  };
  syncRaiseImpactHint();

  const getSideBaremo = side => side === 'off' ? simulatorState.offerBaremoGeneral : simulatorState.currentBaremoGeneral;

  const syncSideBreakdownLive = (side) => {
    const isCur = side === 'cur';
    const items = isCur ? simulatorState.currentItems : simulatorState.offerItems;
    const sideBaremo = getSideBaremo(side);
    const totals = computeSimulatorBreakdownTotals(items, sideBaremo);
    const ctx = totals.ctx;
    if (isCur) simulatorState.currentGrossAnnual = totals.total;
    else simulatorState.offerGrossAnnual = totals.total;

    const grossEl = document.getElementById(isCur ? 'sim-cur-gross' : 'sim-off-gross');
    if (grossEl) grossEl.value = String(totals.total);
    syncRaisePctField();

    const fixedPct = totals.total > 0 ? Math.round((totals.fixed / totals.total) * 100) : 0;
    const varPct = totals.total > 0 ? Math.max(0, 100 - fixedPct) : 0;
    const splitLabel = items.length === 0
      ? 'Sin ítems'
      : (totals.variable > 0.005
          ? `Fijo ${fixedPct}% · Var ${varPct}%`
          : `${items.length} ${items.length === 1 ? 'ítem fijo' : 'ítems fijos'}`);

    const bdTotEl = document.querySelector(`[data-sim-bd-total="${side}"]`);
    if (bdTotEl) bdTotEl.textContent = formatEuro(totals.total);
    const bdMonEl = document.querySelector(`[data-sim-bd-monthly="${side}"]`);
    if (bdMonEl) bdMonEl.textContent = `${formatEuro(round2(totals.total / 12))}/mes`;
    const bdSplitEl = document.querySelector(`[data-sim-bd-split="${side}"]`);
    if (bdSplitEl) bdSplitEl.textContent = splitLabel;
    const barFixed = document.querySelector(`[data-sim-bd-bar-fixed="${side}"]`);
    if (barFixed) barFixed.style.width = `${fixedPct}%`;
    const barVar = document.querySelector(`[data-sim-bd-bar-var="${side}"]`);
    if (barVar) barVar.style.width = `${varPct}%`;

    // Refresh every item row live so derived formulas (baremo_ratio, extra_prorrateada) update instantly
    items.forEach(it => {
      const key = `${side}:${it.id}`;
      const itemAnnual = computeSimulatorItemAnnual(it, ctx);
      const itemMonthly = computeSimulatorItemMonthly(it, ctx);
      const itTotEl = document.querySelector(`[data-sim-item-total="${key}"]`);
      if (itTotEl) itTotEl.textContent = formatEuro(itemAnnual);
      const itMonEl = document.querySelector(`[data-sim-item-monthly="${key}"]`);
      if (itMonEl) itMonEl.textContent = `${formatEuro(itemMonthly)}/mes`;
      const itMetaEl = document.querySelector(`[data-sim-item-meta="${key}"]`);
      if (itMetaEl) itMetaEl.textContent = formatSimItemFormula(it, ctx);
      const itNameEl = document.querySelector(`[data-sim-item-name="${key}"]`);
      if (itNameEl) {
        const effRole = it.simRole && it.simRole !== 'none'
          ? it.simRole
          : (ctx.anticipoIds.has(it.id) ? 'anticipo' : (ctx.compIds.has(it.id) ? 'complemento' : 'none'));
        const roleBadge = it.mode === 'baremo_ratio'
          ? `<span class="sim-role-pill is-formula">Baremo</span>`
          : (it.mode === 'extra_prorrateada'
              ? `<span class="sim-role-pill is-formula">Extra/4</span>`
              : (effRole === 'anticipo'
                  ? `<span class="sim-role-pill">Anticipo</span>`
                  : (effRole === 'complemento' ? `<span class="sim-role-pill is-comp">Compl.</span>` : '')));
        itNameEl.innerHTML = `${esc(it.name || 'Concepto')}${roleBadge}`;
      }
      const fHint = document.querySelector(`[data-sim-item-formula-hint="${key}"]`);
      if (fHint) {
        if (it.mode === 'baremo_ratio') {
          fHint.innerHTML = `Fórmula: <strong>Anticipo (${formatEuro(ctx.anticipo)}) × (${esc(formatBaremo(it.baremo))} / ${esc(formatBaremo(ctx.baremoGeneral))})</strong> = <strong class="tabular">${formatEuro(itemMonthly)}/mes</strong>`;
        } else if (it.mode === 'extra_prorrateada') {
          fHint.innerHTML = `Se calcula automáticamente: <strong>(Anticipo ${formatEuro(ctx.anticipo)} + Complementos ${formatEuro(ctx.complementos)}) ÷ 4</strong> = <strong class="tabular" style="color:var(--primary)">${formatEuro(itemMonthly)}/mes</strong> (× 12 = ${formatEuro(itemAnnual)}/año).`;
        }
      }
    });

    saveSimulatorState();
    refreshSimulatorLiveTotals();
  };

  const applyOfferBaremoRaise = (newBaremoRaw, notifyIfMissing = false) => {
    const curB = clamp(round4(simulatorState.currentBaremoGeneral || 0), 0, 1e6);
    const newB = clamp(round4(parseNum(newBaremoRaw)), 0, 1e6);
    if (curB <= 0) {
      if (notifyIfMissing) {
        showToast('Introduce primero el Baremo actual para calcular la suba');
        document.getElementById('sim-baremo-cur-quick')?.focus();
      }
      return false;
    }
    if (newB <= 0) {
      if (notifyIfMissing) {
        showToast('Introduce un Baremo de oferta mayor que 0');
        document.getElementById('sim-baremo-off-quick')?.focus();
      }
      return false;
    }
    const ratio = newB / curB;
    const pctDelta = round2((ratio - 1) * 100);
    simulatorState.offerBaremoGeneral = newB;

    const scaleBase = simulatorState.offerScaleBaseWithBaremo !== false;
    if (simulatorState.currentUseBreakdown && simulatorState.currentItems.length > 0) {
      simulatorState.offerItems = simulatorState.currentItems.map(it => {
        const cloned = defaultSimulatorItem({ ...it, id: uid('simi') });
        if (scaleBase && cloned.kind === 'fixed' && (cloned.mode === 'monthly' || cloned.mode === 'annual')) {
          cloned.amount = round2(cloned.amount * ratio);
        }
        return cloned;
      });
      simulatorState.offerUseBreakdown = true;
      uiPrefs.simOffBreakdownExpanded = true;
      simulatorState.offerPeriods = simulatorState.currentPeriods;
      simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.offerItems, newB).total;
      editingSimItemKey = null;
      saveUiPrefs();
    } else if (simulatorState.offerUseBreakdown && simulatorState.offerItems.length > 0) {
      if (scaleBase) {
        simulatorState.offerItems.forEach(it => {
          if (it.kind === 'fixed' && (it.mode === 'monthly' || it.mode === 'annual')) {
            it.amount = round2(it.amount * ratio);
          }
        });
      }
      simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.offerItems, newB).total;
    } else if (simulatorState.currentGrossAnnual > 0) {
      simulatorState.offerUseBreakdown = false;
      simulatorState.offerGrossAnnual = round2(simulatorState.currentGrossAnnual * ratio);
    }

    saveSimulatorState();
    renderSimulatorTab();
    const sign = pctDelta > 0 ? '+' : '';
    showToast(`Baremo aplicado: ${formatBaremo(curB)} → ${formatBaremo(newB)} (${sign}${formatPercent(pctDelta)}%)`);
    return true;
  };

  const curAdvBtn = document.getElementById('btn-sim-cur-adv');
  if (curAdvBtn) {
    curAdvBtn.onclick = () => {
      uiPrefs.simCurAdvExpanded = !uiPrefs.simCurAdvExpanded;
      saveUiPrefs();
      curAdvBtn.classList.toggle('is-open', uiPrefs.simCurAdvExpanded);
      document.getElementById('sim-cur-adv-body')?.classList.toggle('is-collapsed', !uiPrefs.simCurAdvExpanded);
    };
  }
  const offAdvBtn = document.getElementById('btn-sim-off-adv');
  if (offAdvBtn) {
    offAdvBtn.onclick = () => {
      uiPrefs.simOffAdvExpanded = !uiPrefs.simOffAdvExpanded;
      saveUiPrefs();
      offAdvBtn.classList.toggle('is-open', uiPrefs.simOffAdvExpanded);
      document.getElementById('sim-off-adv-body')?.classList.toggle('is-collapsed', !uiPrefs.simOffAdvExpanded);
    };
  }

  document.querySelectorAll('[data-sim-enable-bd]').forEach(btn => {
    btn.onclick = () => {
      const side = btn.dataset.simEnableBd === 'off' ? 'off' : 'cur';
      const isCur = side === 'cur';
      const items = isCur ? simulatorState.currentItems : simulatorState.offerItems;
      const curGross = isCur ? simulatorState.currentGrossAnnual : simulatorState.offerGrossAnnual;
      const periods = isCur ? simulatorState.currentPeriods : simulatorState.offerPeriods;

      if (isCur) {
        simulatorState.currentUseBreakdown = true;
        uiPrefs.simCurBreakdownExpanded = true;
      } else {
        simulatorState.offerUseBreakdown = true;
        uiPrefs.simOffBreakdownExpanded = true;
        if (items.length === 0 && simulatorState.currentItems.length > 0) {
          simulatorState.offerItems = simulatorState.currentItems.map(it => defaultSimulatorItem({ ...it, id: uid('simi') }));
          if (simulatorState.offerBaremoGeneral <= 0) {
            simulatorState.offerBaremoGeneral = simulatorState.currentBaremoGeneral;
          }
          simulatorState.offerPeriods = simulatorState.currentPeriods;
          simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.offerItems, simulatorState.offerBaremoGeneral).total;
        }
      }
      const targetItems = isCur ? simulatorState.currentItems : simulatorState.offerItems;
      if (targetItems.length === 0) {
        const seed = defaultSimulatorItem({
          name: 'Salario base',
          kind: 'fixed',
          mode: 'annual',
          amount: curGross > 0 ? curGross : 0,
          periods
        });
        targetItems.push(seed);
        if (curGross <= 0) editingSimItemKey = `${side}:${seed.id}`;
      }
      saveUiPrefs();
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-disable-bd]').forEach(btn => {
    btn.onclick = () => {
      const side = btn.dataset.simDisableBd === 'off' ? 'off' : 'cur';
      if (side === 'cur') {
        simulatorState.currentUseBreakdown = false;
      } else {
        simulatorState.offerUseBreakdown = false;
      }
      if (editingSimItemKey && editingSimItemKey.startsWith(`${side}:`)) {
        editingSimItemKey = null;
      }
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-bd-toggle]').forEach(btn => {
    btn.onclick = () => {
      const side = btn.dataset.simBdToggle === 'off' ? 'off' : 'cur';
      const prefKey = side === 'cur' ? 'simCurBreakdownExpanded' : 'simOffBreakdownExpanded';
      uiPrefs[prefKey] = !uiPrefs[prefKey];
      saveUiPrefs();
      document.getElementById(`sim-bd-card-${side}`)?.classList.toggle('is-open', uiPrefs[prefKey]);
      btn.setAttribute('aria-expanded', uiPrefs[prefKey] ? 'true' : 'false');
    };
  });

  const getSideItems = side => side === 'off' ? simulatorState.offerItems : simulatorState.currentItems;
  const parseItemKey = raw => {
    const idx = String(raw || '').indexOf(':');
    if (idx <= 0) return null;
    return { side: raw.slice(0, idx), rest: raw.slice(idx + 1) };
  };

  document.querySelectorAll('[data-sim-item-toggle]').forEach(row => {
    const handleRowToggle = e => {
      if (e.target.closest('[data-sim-item-del]')) return;
      const key = row.dataset.simItemToggle;
      editingSimItemKey = editingSimItemKey === key ? null : key;
      renderSimulatorTab();
    };
    row.onclick = handleRowToggle;
    row.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleRowToggle(e);
      }
    };
  });

  document.querySelectorAll('[data-sim-item-del]').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const parsed = parseItemKey(btn.dataset.simItemDel);
      if (!parsed) return;
      const list = getSideItems(parsed.side);
      const idx = list.findIndex(x => x.id === parsed.rest);
      if (idx < 0) return;
      list.splice(idx, 1);
      if (editingSimItemKey === btn.dataset.simItemDel) editingSimItemKey = null;
      const total = computeSimulatorBreakdownTotals(list, getSideBaremo(parsed.side)).total;
      if (parsed.side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-done]').forEach(btn => {
    btn.onclick = () => {
      editingSimItemKey = null;
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-kind]').forEach(btn => {
    btn.onclick = () => {
      const parts = String(btn.dataset.simItemKind || '').split(':');
      if (parts.length !== 3) return;
      const [side, itemId, kind] = parts;
      const item = getSideItems(side).find(x => x.id === itemId);
      if (!item) return;
      item.kind = kind === 'variable' ? 'variable' : 'fixed';
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-role]').forEach(btn => {
    btn.onclick = () => {
      const parts = String(btn.dataset.simItemRole || '').split(':');
      if (parts.length !== 3) return;
      const [side, itemId, role] = parts;
      const item = getSideItems(side).find(x => x.id === itemId);
      if (!item) return;
      item.simRole = VALID_SIM_ITEM_ROLES.includes(role) ? role : 'none';
      const total = computeSimulatorBreakdownTotals(getSideItems(side), getSideBaremo(side)).total;
      if (side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-mode]').forEach(btn => {
    btn.onclick = () => {
      const parts = String(btn.dataset.simItemMode || '').split(':');
      if (parts.length !== 3) return;
      const [side, itemId, modeGrp] = parts;
      const list = getSideItems(side);
      const item = list.find(x => x.id === itemId);
      if (!item) return;
      const sideBaremo = getSideBaremo(side);
      const prevCtx = resolveSimulatorSideContext(list, sideBaremo);
      const prevAnnual = computeSimulatorItemAnnual(item, prevCtx);
      const p = side === 'off' ? simulatorState.offerPeriods : simulatorState.currentPeriods;
      if (modeGrp === 'annual') {
        item.mode = 'annual';
        if (prevAnnual > 0) item.amount = prevAnnual;
      } else if (modeGrp === 'monthly') {
        item.periods = p === 14 ? 14 : 12;
        item.mode = 'monthly';
        if (prevAnnual > 0) item.amount = round2(prevAnnual / item.periods);
      } else if (modeGrp === 'baremo_ratio') {
        item.mode = 'baremo_ratio';
        if (item.simRole === 'anticipo') item.simRole = 'none';
        item.periods = p === 14 ? 14 : 12;
        if (item.baremo <= 0 && sideBaremo > 0 && prevCtx.anticipo > 0 && prevAnnual > 0) {
          const prevMonthly = prevAnnual / item.periods;
          item.baremo = round4((prevMonthly / prevCtx.anticipo) * sideBaremo);
        }
      } else if (modeGrp === 'extra_prorrateada') {
        item.mode = 'extra_prorrateada';
        item.simRole = 'none';
        item.kind = 'fixed';
        item.periods = 12;
      } else {
        item.mode = item.mode === 'qty_annual' ? 'qty_annual' : 'qty_monthly';
      }
      const total = computeSimulatorBreakdownTotals(list, sideBaremo).total;
      if (side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-periods]').forEach(btn => {
    btn.onclick = () => {
      const parts = String(btn.dataset.simItemPeriods || '').split(':');
      if (parts.length !== 3) return;
      const [side, itemId, pStr] = parts;
      const item = getSideItems(side).find(x => x.id === itemId);
      if (!item) return;
      item.periods = Number(pStr) === 14 ? 14 : 12;
      const total = computeSimulatorBreakdownTotals(getSideItems(side), getSideBaremo(side)).total;
      if (side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-qmode]').forEach(btn => {
    btn.onclick = () => {
      const parts = String(btn.dataset.simItemQmode || '').split(':');
      if (parts.length !== 3) return;
      const [side, itemId, qMode] = parts;
      const item = getSideItems(side).find(x => x.id === itemId);
      if (!item) return;
      item.mode = qMode === 'qty_annual' ? 'qty_annual' : 'qty_monthly';
      const total = computeSimulatorBreakdownTotals(getSideItems(side), getSideBaremo(side)).total;
      if (side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  document.querySelectorAll('[data-sim-item-field]').forEach(inp => {
    inp.oninput = e => {
      const field = inp.dataset.simItemField;
      const parsed = parseItemKey(inp.dataset.simItemTarget);
      if (!parsed) return;
      const item = getSideItems(parsed.side).find(x => x.id === parsed.rest);
      if (!item) return;
      if (field === 'name') {
        item.name = String(e.target.value || '').slice(0, 60);
      } else if (field === 'amount') {
        item.amount = clamp(parseNum(e.target.value), 0, 1e7);
      } else if (field === 'quantity') {
        item.quantity = clamp(parseNum(e.target.value), 0, 10000);
      } else if (field === 'rate') {
        item.rate = clamp(parseNum(e.target.value), 0, 1e6);
      } else if (field === 'baremo') {
        item.baremo = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      }
      syncSideBreakdownLive(parsed.side);
    };
  });

  document.querySelectorAll('[data-sim-quick-item]').forEach(btn => {
    btn.onclick = () => {
      const [sideRaw, preset] = String(btn.dataset.simQuickItem || '').split(':');
      const side = sideRaw === 'off' ? 'off' : 'cur';
      const list = getSideItems(side);
      const sidePeriods = side === 'off' ? simulatorState.offerPeriods : simulatorState.currentPeriods;
      let newItem = null;
      if (preset === 'anticipo' || preset === 'base') {
        newItem = defaultSimulatorItem({ name: 'Anticipo laboral', kind: 'fixed', mode: 'monthly', simRole: 'anticipo', amount: 0, periods: sidePeriods });
      } else if (preset === 'baremo') {
        newItem = defaultSimulatorItem({ name: 'Concepto baremo', kind: 'fixed', mode: 'baremo_ratio', simRole: 'complemento', baremo: 0, periods: sidePeriods });
      } else if (preset === 'extra') {
        newItem = defaultSimulatorItem({ name: 'Extra prorrateada', kind: 'fixed', mode: 'extra_prorrateada', simRole: 'none', periods: 12 });
      } else if (preset === 'nocturnidad') {
        newItem = defaultSimulatorItem({ name: 'Nocturnidad', kind: 'variable', mode: 'qty_monthly', quantity: 0, rate: 0 });
      } else if (preset === 'festivos') {
        newItem = defaultSimulatorItem({ name: 'Festivos', kind: 'variable', mode: 'qty_monthly', quantity: 0, rate: 0 });
      } else if (preset === 'incentivos') {
        newItem = defaultSimulatorItem({ name: 'Incentivos / Variable', kind: 'variable', mode: 'annual', amount: 0 });
      } else if (preset === 'horas') {
        newItem = defaultSimulatorItem({ name: 'Horas extra', kind: 'variable', mode: 'qty_monthly', quantity: 0, rate: 0 });
      } else {
        newItem = defaultSimulatorItem({ name: 'Nuevo concepto', kind: 'variable', mode: 'annual', amount: 0 });
      }
      list.push(newItem);
      if (side === 'cur') {
        simulatorState.currentUseBreakdown = true;
        uiPrefs.simCurBreakdownExpanded = true;
      } else {
        simulatorState.offerUseBreakdown = true;
        uiPrefs.simOffBreakdownExpanded = true;
      }
      editingSimItemKey = `${side}:${newItem.id}`;
      const total = computeSimulatorBreakdownTotals(list, getSideBaremo(side)).total;
      if (side === 'cur') simulatorState.currentGrossAnnual = total;
      else simulatorState.offerGrossAnnual = total;
      saveUiPrefs();
      saveSimulatorState();
      renderSimulatorTab();
      setTimeout(() => {
        const box = document.querySelector(`[data-sim-item-box="${side}:${newItem.id}"]`);
        const focusSel = preset === 'custom'
          ? '[data-sim-item-field="name"]'
          : (preset === 'baremo'
              ? '[data-sim-item-field="baremo"]'
              : (newItem.mode === 'qty_monthly' ? '[data-sim-item-field="quantity"]' : '[data-sim-item-field="amount"]'));
        box?.querySelector(focusSel)?.focus();
      }, 20);
    };
  });

  const copyBdBtn = document.getElementById('btn-sim-copy-bd-from-cur');
  if (copyBdBtn) {
    copyBdBtn.onclick = () => {
      if (simulatorState.currentItems.length === 0) return;
      simulatorState.offerItems = simulatorState.currentItems.map(it => defaultSimulatorItem({ ...it, id: uid('simi') }));
      simulatorState.offerUseBreakdown = true;
      simulatorState.offerBaremoGeneral = simulatorState.currentBaremoGeneral;
      uiPrefs.simOffBreakdownExpanded = true;
      simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.offerItems, simulatorState.offerBaremoGeneral).total;
      editingSimItemKey = null;
      saveUiPrefs();
      saveSimulatorState();
      renderSimulatorTab();
      showToast('Desglose copiado a Nueva oferta');
    };
  }

  document.getElementById('btn-sim-load-salary').onclick = () => {
    const m = computeSalaryMetrics(financeState);
    if (m.totalBruto <= 0) {
      showToast('Añade primero un importe en 1. Sueldo o escribe tu bruto anual directamente');
      return;
    }
    const periods = uiPrefs.annualPeriodsOverride === 14 ? 14 : 12;
    const salBaremo = clamp(round4(Number(m.baremoGeneral || financeState.baremoGeneral) || 0), 0, 1e6);
    const simFlatItems = [];
    m.earningsBreakdown.forEach(({ item, subtotal, subBreakdown }) => {
      if (subBreakdown && subBreakdown.length > 0) {
        subBreakdown.forEach(({ sub, subtotal: subAmt }) => {
          if (subAmt <= 0.005) return;
          const subName = sub.name || 'Concepto';
          const subBaremo = (sub.baremoMode && sub.baremoMode !== 'none') ? clamp(round4(Number(sub.baremo) || 0), 0, 1e6) : 0;
          if (sub.calcMode === 'qty_rate') {
            simFlatItems.push(defaultSimulatorItem({
              name: subName,
              kind: 'variable',
              mode: 'qty_monthly',
              quantity: Number(sub.quantity) || 0,
              rate: Number(sub.rate) || 0,
              baremo: subBaremo
            }));
          } else {
            const isVarName = /incentiv|bonus|comisi|variab|nocturn|festiv|guardi|hora\s*extra/i.test(subName);
            const isExtra = isExtraProrrateadaName(subName);
            simFlatItems.push(defaultSimulatorItem({
              name: subName,
              kind: isVarName ? 'variable' : 'fixed',
              mode: 'monthly',
              simRole: inferSimItemRoleByName(subName),
              amount: subAmt,
              periods: isExtra ? 12 : periods,
              baremo: subBaremo
            }));
          }
        });
      } else if (subtotal > 0.005) {
        const itemName = item.name || 'Concepto';
        const itemBaremo = (item.baremoMode && item.baremoMode !== 'none') ? clamp(round4(Number(item.baremo) || 0), 0, 1e6) : 0;
        if (item.type === 'quantity_rate') {
          simFlatItems.push(defaultSimulatorItem({
            name: itemName,
            kind: 'variable',
            mode: 'qty_monthly',
            quantity: Number(item.quantity) || 0,
            rate: Number(item.rate) || 0,
            baremo: itemBaremo
          }));
        } else {
          const isVarName = /incentiv|bonus|comisi|variab|nocturn|festiv|guardi|hora\s*extra/i.test(itemName);
          const isExtra = isExtraProrrateadaName(itemName);
          simFlatItems.push(defaultSimulatorItem({
            name: itemName,
            kind: isVarName ? 'variable' : 'fixed',
            mode: 'monthly',
            simRole: inferSimItemRoleByName(itemName),
            amount: subtotal,
            periods: isExtra ? 12 : periods,
            baremo: itemBaremo
          }));
        }
      }
    });
    if (salBaremo > 0) {
      simulatorState.currentBaremoGeneral = salBaremo;
      if (simulatorState.offerBaremoGeneral <= 0) simulatorState.offerBaremoGeneral = salBaremo;
    }
    const hasVariablesOrMulti = simFlatItems.length > 1 || simFlatItems.some(it => it.mode === 'qty_monthly');
    if (hasVariablesOrMulti) {
      simulatorState.currentItems = simFlatItems;
      simulatorState.currentUseBreakdown = true;
      uiPrefs.simCurBreakdownExpanded = true;
      simulatorState.currentGrossAnnual = computeSimulatorBreakdownTotals(simulatorState.currentItems, simulatorState.currentBaremoGeneral).total;
      editingSimItemKey = null;
    } else {
      simulatorState.currentUseBreakdown = false;
      simulatorState.currentGrossAnnual = round2(m.totalBruto * periods);
    }
    simulatorState.currentPeriods = periods;
    const ssSum = financeState.deductions
      .filter(d => d.type === 'percentage' && /contingencia|desempleo|formaci[oó]n|mei|seg\.?\s*social/i.test(d.name || ''))
      .reduce((s, d) => s + (Number(d.value) || 0), 0);
    if (ssSum > 0) {
      simulatorState.currentSsPct = round2(clamp(ssSum, 0, 40));
      simulatorState.offerSsPct = simulatorState.currentSsPct;
    }
    if (simulatorState.offerGrossAnnual <= 0) {
      simulatorState.offerGrossAnnual = simulatorState.currentGrossAnnual;
    }
    saveUiPrefs();
    saveSimulatorState();
    renderSimulatorTab();
    showToast(hasVariablesOrMulti
      ? `Cargados ${simulatorState.currentItems.length} ítems desde 1. Sueldo (${periods} pagas)`
      : `Bruto anual cargado desde 1. Sueldo (${periods} pagas)`);
  };

  const bindNum = (id, key, min, max) => {
    const el = document.getElementById(id);
    if (!el || el.readOnly) return;
    el.oninput = e => {
      simulatorState[key] = clamp(parseNum(e.target.value), min, max);
      if (key === 'currentGrossAnnual' || key === 'offerGrossAnnual') {
        syncRaisePctField();
      }
      saveSimulatorState();
      refreshSimulatorLiveTotals();
    };
  };

  bindNum('sim-cur-gross', 'currentGrossAnnual', 0, 1e7);
  bindNum('sim-cur-ss', 'currentSsPct', 0, 40);
  bindNum('sim-cur-irpf-pct', 'currentIrpfManualPct', 0, 75);
  bindNum('sim-off-gross', 'offerGrossAnnual', 0, 1e7);
  bindNum('sim-off-bonus', 'offerBonusAnnual', 0, 1e7);
  bindNum('sim-off-ss', 'offerSsPct', 0, 40);
  bindNum('sim-off-irpf-pct', 'offerIrpfManualPct', 0, 75);

  const applyOfferPercentRaise = (pct, { expandBreakdown = false, notifyIfMissingBase = false, focusBack = false } = {}) => {
    const hasCurBd = simulatorState.currentUseBreakdown && simulatorState.currentItems.length > 0;
    const hasOffBd = simulatorState.offerUseBreakdown && simulatorState.offerItems.length > 0;

    if (!hasCurBd && simulatorState.currentGrossAnnual <= 0) {
      if (notifyIfMissingBase) {
        showToast('Introduce primero tu bruto anual actual');
        document.getElementById('sim-cur-gross')?.focus();
      }
      return false;
    }

    const factor = Math.max(0, 1 + pct / 100);

    if (hasCurBd) {
      const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, simulatorState.currentBaremoGeneral);
      const hasAnticipo = curCtx.anticipoIds && curCtx.anticipoIds.size > 0;
      const targetBaremo = simulatorState.offerBaremoGeneral > 0
        ? simulatorState.offerBaremoGeneral
        : simulatorState.currentBaremoGeneral;
      const canReuseOfferRows = hasOffBd && simulatorState.offerItems.length === simulatorState.currentItems.length;

      const updatedItems = simulatorState.currentItems.map((src, idx) => {
        const cloned = defaultSimulatorItem({
          ...src,
          id: canReuseOfferRows ? simulatorState.offerItems[idx].id : uid('simi')
        });
        const shouldScale = hasAnticipo
          ? curCtx.anticipoIds.has(src.id)
          : (cloned.kind === 'fixed' && (cloned.mode === 'monthly' || cloned.mode === 'annual'));
        if (shouldScale) {
          if (cloned.mode === 'monthly' || cloned.mode === 'annual') {
            cloned.amount = round2(cloned.amount * factor);
          } else if (cloned.mode === 'qty_monthly' || cloned.mode === 'qty_annual') {
            cloned.rate = round2(cloned.rate * factor);
          }
        }
        return cloned;
      });

      simulatorState.offerItems = updatedItems;
      simulatorState.offerBaremoGeneral = targetBaremo;
      simulatorState.offerPeriods = simulatorState.currentPeriods;
      simulatorState.offerUseBreakdown = true;
      if (expandBreakdown) uiPrefs.simOffBreakdownExpanded = true;
      simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(updatedItems, targetBaremo).total;
      editingSimItemKey = null;
      if (expandBreakdown) saveUiPrefs();
      saveSimulatorState();

      if (!hasOffBd || !canReuseOfferRows || expandBreakdown) {
        renderSimulatorTab();
        if (focusBack) {
          const el = document.getElementById('sim-off-raise-pct');
          if (el) { el.focus(); const len = el.value.length; el.setSelectionRange?.(len, len); }
        }
      } else {
        syncSideBreakdownLive('off');
      }
      return true;
    }

    simulatorState.offerUseBreakdown = false;
    simulatorState.offerGrossAnnual = round2(Math.max(0, simulatorState.currentGrossAnnual * factor));
    saveSimulatorState();
    if (hasOffBd || expandBreakdown) {
      renderSimulatorTab();
    } else {
      const offGrossEl = document.getElementById('sim-off-gross');
      if (offGrossEl) offGrossEl.value = String(simulatorState.offerGrossAnnual);
      syncRaiseImpactHint();
      refreshSimulatorLiveTotals();
    }
    return true;
  };

  const raisePctEl = document.getElementById('sim-off-raise-pct');
  const applyRaisePct = (notifyIfMissingBase = false, expandBreakdown = false) => {
    if (!raisePctEl) return;
    const raw = String(raisePctEl.value || '').trim();
    if (raw === '' || raw === '-' || raw === '+') return;
    const pct = clamp(parseNum(raw), -90, 500);
    applyOfferPercentRaise(pct, {
      expandBreakdown,
      notifyIfMissingBase,
      focusBack: !expandBreakdown
    });
  };

  if (raisePctEl) {
    raisePctEl.oninput = () => applyRaisePct(false, false);
    raisePctEl.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        applyRaisePct(true, true);
      }
    };
  }
  const applyRaiseBtn = document.getElementById('btn-sim-apply-raise-pct');
  if (applyRaiseBtn) {
    applyRaiseBtn.onclick = () => {
      if (!raisePctEl || !String(raisePctEl.value || '').trim()) {
        showToast('Escribe un porcentaje de subida (ej. 3)');
        raisePctEl?.focus();
        return;
      }
      applyRaisePct(true, true);
    };
  }

  const baremoCurQuickEl = document.getElementById('sim-baremo-cur-quick');
  const baremoOffQuickEl = document.getElementById('sim-baremo-off-quick');

  if (baremoCurQuickEl) {
    baremoCurQuickEl.oninput = e => {
      const val = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      simulatorState.currentBaremoGeneral = val;
      if (simulatorState.currentUseBreakdown) syncSideBreakdownLive('cur');
      else { saveSimulatorState(); refreshSimulatorLiveTotals(); }
    };
  }
  if (baremoOffQuickEl) {
    baremoOffQuickEl.oninput = e => {
      const val = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      simulatorState.offerBaremoGeneral = val;
      if (simulatorState.offerUseBreakdown) syncSideBreakdownLive('off');
      else { saveSimulatorState(); refreshSimulatorLiveTotals(); }
    };
  }
  const applyBaremoBtn = document.getElementById('btn-sim-apply-baremo');
  if (applyBaremoBtn) {
    applyBaremoBtn.onclick = () => {
      const targetVal = baremoOffQuickEl ? baremoOffQuickEl.value : simulatorState.offerBaremoGeneral;
      applyOfferBaremoRaise(targetVal, true);
    };
  }
  document.querySelectorAll('[data-sim-cur-periods]').forEach(btn => {
    btn.onclick = () => {
      simulatorState.currentPeriods = Number(btn.dataset.simCurPeriods) === 14 ? 14 : 12;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });
  document.querySelectorAll('[data-sim-off-periods]').forEach(btn => {
    btn.onclick = () => {
      simulatorState.offerPeriods = Number(btn.dataset.simOffPeriods) === 14 ? 14 : 12;
      saveSimulatorState();
      renderSimulatorTab();
    };
  });
  document.querySelectorAll('[data-sim-cur-irpf]').forEach(btn => {
    btn.onclick = () => {
      simulatorState.currentIrpfMode = btn.dataset.simCurIrpf === 'manual' ? 'manual' : 'auto';
      saveSimulatorState();
      renderSimulatorTab();
    };
  });
  document.querySelectorAll('[data-sim-off-irpf]').forEach(btn => {
    btn.onclick = () => {
      simulatorState.offerIrpfMode = btn.dataset.simOffIrpf === 'manual' ? 'manual' : 'auto';
      saveSimulatorState();
      renderSimulatorTab();
    };
  });

  bindSimulatorInnerTabs();
}

// v187 · Calculadora de paro (pestaña interna del Simulador).
// Reglas prestación contributiva: 70% base reguladora primeros 180 días,
// 60% desde el 181; topes IPREM 2026 (600 € + 1/6 = 700 € de referencia).
function buildSimulatorInnerTabs(active) {
  return `<div class="sim-inner-tabs" role="tablist" aria-label="Tipo de simulador">
    <button type="button" role="tab" aria-selected="${active === 'salary'}" class="${active === 'salary' ? 'active' : ''}" data-sim-inner-tab="salary">Sueldo</button>
    <button type="button" role="tab" aria-selected="${active === 'paro'}" class="${active === 'paro' ? 'active' : ''}" data-sim-inner-tab="paro">Paro</button>
    <button type="button" role="tab" aria-selected="${active === 'rent'}" class="${active === 'rent' ? 'active' : ''}" data-sim-inner-tab="rent">Alquiler</button>
    <button type="button" role="tab" aria-selected="${active === 'despido'}" class="${active === 'despido' ? 'active' : ''}" data-sim-inner-tab="despido">Despido</button>
    <button type="button" role="tab" aria-selected="${active === 'irpf'}" class="${active === 'irpf' ? 'active' : ''}" data-sim-inner-tab="irpf">IRPF</button>
    <button type="button" role="tab" aria-selected="${active === 'hours'}" class="${active === 'hours' ? 'active' : ''}" data-sim-inner-tab="hours">Horas</button>
    <button type="button" role="tab" aria-selected="${active === 'jubilacion'}" class="${active === 'jubilacion' ? 'active' : ''}" data-sim-inner-tab="jubilacion">Jubilación</button>
    <button type="button" role="tab" aria-selected="${active === 'antiguedad'}" class="${active === 'antiguedad' ? 'active' : ''}" data-sim-inner-tab="antiguedad">Antigüedad</button>
  </div>`;
}
function bindSimulatorInnerTabs() {
  document.querySelectorAll('[data-sim-inner-tab]').forEach(btn => {
    btn.onclick = () => {
      const s = loadToolsState();
      s.simTab = ['paro','rent','despido','irpf','hours','jubilacion','antiguedad'].includes(btn.dataset.simInnerTab) ? btn.dataset.simInnerTab : 'salary';
      saveToolsState(s); renderSimulatorTab();
    };
  });
}
function computeParoEstimate(paro) {
  const base = Math.max(0, Number(paro.base) || 0);
  const months = Math.max(0, Number(paro.months) || 0);
  const children = Math.min(2, Math.max(0, Number(paro.children) || 0));
  const partTime = Math.min(100, Math.max(1, Number(paro.partTime) || 100)) / 100;
  const cotizedDays = Math.floor(months * 30);
  const durationDays = cotizedDays < 360 ? 0 : Math.min(720, Math.floor(cotizedDays / 180) * 60);
  const maxMonthly = [1225, 1400, 1575][children] * partTime;
  const minMonthly = (children > 0 ? 749 : 560) * partTime;
  const clampParo = value => round2(Math.min(maxMonthly, Math.max(minMonthly, value)));
  const gross1 = base > 0 ? clampParo(base * 0.70) : 0;
  const gross2 = base > 0 ? clampParo(base * 0.60) : 0;
  // Cotización del trabajador durante el paro: 4,85% de la base (2026).
  const ssDeduction = round2(base * 0.0485);
  const days1 = Math.min(180, durationDays);
  const days2 = Math.max(0, durationDays - 180);
  return {
    base, months, children, cotizedDays, durationDays,
    durationMonths: round2(durationDays / 30),
    maxMonthly: round2(maxMonthly), minMonthly: round2(minMonthly),
    gross1, gross2, ssDeduction,
    net1: round2(Math.max(0, gross1 - ssDeduction)),
    net2: round2(Math.max(0, gross2 - ssDeduction)),
    totalGross: round2((days1 * gross1 + days2 * gross2) / 30)
  };
}
function buildParoResultsHtml(paro) {
  const r = computeParoEstimate(paro);
  if (r.base <= 0) return `<div class="paro-empty">Escribe tu base reguladora o cárgala desde tu sueldo para ver la estimación.</div>`;
  if (r.durationDays === 0) return `<div class="paro-empty">Con ${formatPercent(r.months)} meses cotizados aún no llegas a los 360 días mínimos de la prestación contributiva. Te faltarían unos ${Math.max(0, 360 - r.cotizedDays)} días cotizados en los últimos 6 años.</div>`;
  return `<div class="paro-results">
    <div class="paro-result-main"><span>Primeros 180 días · 70%</span><strong class="tabular">${formatEuro(r.gross1)}<small>/mes bruto</small></strong><small>≈ ${formatEuro(r.net1)} tras cotización (sin IRPF)</small></div>
    ${r.durationDays > 180 ? `<div class="paro-result-main"><span>Desde el día 181 · 60%</span><strong class="tabular">${formatEuro(r.gross2)}<small>/mes bruto</small></strong><small>≈ ${formatEuro(r.net2)} tras cotización (sin IRPF)</small></div>` : ''}
    <div class="paro-result-grid">
      <div><span>Duración</span><strong>${r.durationDays} días · ${formatPercent(r.durationMonths)} meses</strong></div>
      <div><span>Total aprox.</span><strong class="tabular">${formatEuro(r.totalGross)} brutos</strong></div>
      <div><span>Tope máximo</span><strong class="tabular">${formatEuro(r.maxMonthly)}/mes</strong></div>
      <div><span>Tope mínimo</span><strong class="tabular">${formatEuro(r.minMonthly)}/mes</strong></div>
    </div>
  </div>`;
}
function renderParoTab(container) {
  const state = loadToolsState();
  const paro = state.paro;
  if (!(Number(paro.base) > 0)) {
    const salaryGross = (typeof computeSalaryMetrics === 'function') ? computeSalaryMetrics(financeState).totalBruto : 0;
    paro.base = round2(salaryGross > 0 ? salaryGross : (Number(simulatorState.currentGrossAnnual) || 0) / 12);
  }
  container.innerHTML = `${buildSimulatorInnerTabs('paro')}
    <div class="card flat-section paro-card">
      <div class="card-header"><div><div class="card-header-title">Calculadora de paro</div>
      <div class="subtle-meta-text">Prestación contributiva por desempleo · estimación</div></div>
      <button class="btn btn-ghost" id="btn-paro-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="paro-base">Base reguladora mensual (€)</label>
            <input class="input" id="paro-base" type="number" min="0" step="0.01" inputmode="decimal" value="${paro.base || ''}">
            <small class="paro-hint">Media de tus bases de cotización de los últimos 180 días (en la nómina, con pagas prorrateadas; sin horas extra).</small></div>
          <div class="field-group"><label class="field-label" for="paro-months">Meses cotizados (últimos 6 años)</label>
            <input class="input" id="paro-months" type="number" min="0" max="72" step="0.5" inputmode="decimal" value="${paro.months}"></div>
          <div class="field-group"><label class="field-label" for="paro-children">Hijos a cargo</label>
            <select class="input" id="paro-children">
              <option value="0" ${Number(paro.children) === 0 ? 'selected' : ''}>Sin hijos</option>
              <option value="1" ${Number(paro.children) === 1 ? 'selected' : ''}>1 hijo</option>
              <option value="2" ${Number(paro.children) >= 2 ? 'selected' : ''}>2 o más</option>
            </select></div>
          <div class="field-group"><label class="field-label" for="paro-parttime">Jornada (%)</label>
            <input class="input" id="paro-parttime" type="number" min="1" max="100" step="1" inputmode="numeric" value="${paro.partTime || 100}"></div>
        </div>
        <div id="paro-results">${buildParoResultsHtml(paro)}</div>
        <p class="subs-note">70% los primeros 180 días y 60% después, con topes según IPREM 2026 y jornada. Requiere situación legal de desempleo e inscripción como demandante; la cifra oficial es la que reconozca el SEPE. El neto descuenta solo la cotización del 4,85%, sin IRPF.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = () => {
    const s = loadToolsState();
    s.paro = {
      base: round2(Math.max(0, parseNum(document.getElementById('paro-base')?.value))),
      months: Math.max(0, parseNum(document.getElementById('paro-months')?.value)),
      children: Number(document.getElementById('paro-children')?.value) || 0,
      partTime: Math.min(100, Math.max(1, parseNum(document.getElementById('paro-parttime')?.value) || 100))
    };
    saveToolsState(s);
    const box = document.getElementById('paro-results');
    if (box) box.innerHTML = buildParoResultsHtml(s.paro);
  };
  ['paro-base','paro-months','paro-parttime'].forEach(id => {
    const el = document.getElementById(id); if (el) el.oninput = refresh;
  });
  const childrenEl = document.getElementById('paro-children');
  if (childrenEl) childrenEl.onchange = refresh;
  const loadBtn = document.getElementById('btn-paro-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = computeSalaryMetrics(financeState).totalBruto;
    const input = document.getElementById('paro-base');
    if (input && gross > 0) { input.value = gross; refresh(); }
    else showToast('No hay un bruto cargado en Sueldo');
  };
}


// v188 · Calculadora de alquiler máximo (pestaña interna del Simulador).
// Solo orienta con el ingreso neto que la persona decide usar: no se suma
// al presupuesto, no se sincroniza ni se comparte con el hogar.
function computeRentEstimate(rent) {
  const netIncome = Math.max(0, Number(rent?.netIncome) || 0);
  const otherIncome = Math.max(0, Number(rent?.otherIncome) || 0);
  const income = round2(netIncome + otherIncome);
  const percent = Math.min(60, Math.max(5, Number(rent?.percent) || 30));
  const housingCosts = Math.max(0, Number(rent?.housingCosts) || 0);
  const proposedRent = Math.max(0, Number(rent?.proposedRent) || 0);
  const housingBudget = round2(income * percent / 100);
  const maxRent = round2(Math.max(0, housingBudget - housingCosts));
  const ranges = [25, 30, 35].map(pct => ({
    pct,
    maxRent: round2(Math.max(0, income * pct / 100 - housingCosts))
  }));
  const proposedTotal = round2(proposedRent + housingCosts);
  const proposedPct = income > 0 ? round2(proposedTotal / income * 100) : 0;
  const remaining = round2(income - proposedTotal);
  const requiredIncome = proposedTotal > 0 ? round2(proposedTotal / (percent / 100)) : 0;
  const tone = proposedRent <= 0 ? '' : (proposedPct <= 30 ? 'is-good' : (proposedPct <= 35 ? 'is-mid' : 'is-over'));
  const verdict = proposedRent <= 0 ? '' : (proposedPct <= 30
    ? 'Dentro de la referencia prudente del 30%.'
    : (proposedPct <= 35 ? 'Entre el 30% y el 35%: viable si el resto del presupuesto va holgado.' : 'Por encima del 35%: deja poco margen para el resto del mes.'));
  return { netIncome, otherIncome, income, percent, housingCosts, proposedRent, housingBudget, maxRent, ranges, proposedTotal, proposedPct, remaining, requiredIncome, tone, verdict };
}
function buildRentResultsHtml(rent) {
  const r = computeRentEstimate(rent);
  if (r.income <= 0) return `<div class="paro-empty">Escribe el ingreso neto mensual del hogar o cárgalo desde Sueldo para ver el alquiler máximo orientativo.</div>`;
  return `<div class="paro-results rent-results">
    <div class="paro-result-main rent-result-main"><span>Alquiler máximo al ${formatPercent(r.percent)}%</span><strong class="tabular">${formatEuro(r.maxRent)}<small>/mes</small></strong><small>De un presupuesto de vivienda de ${formatEuro(r.housingBudget)}${r.housingCosts > 0 ? `, descontando ${formatEuro(r.housingCosts)} de suministros/comunidad` : ''}.</small></div>
    <div class="paro-result-grid rent-range-grid">
      ${r.ranges.map(x => `<div class="${x.pct === Math.round(r.percent) ? 'is-selected' : ''}"><span>Al ${x.pct}%</span><strong class="tabular">${formatEuro(x.maxRent)}/mes</strong></div>`).join('')}
    </div>
    ${r.proposedRent > 0 ? `<div class="rent-proposed ${r.tone}">
      <div><span>Alquiler que estás mirando</span><strong class="tabular">${formatEuro(r.proposedRent)}/mes · ${formatPercent(r.proposedPct)}% del ingreso</strong><small>${esc(r.verdict)}</small></div>
      <div class="paro-result-grid">
        <div><span>Te quedarían</span><strong class="tabular">${formatSignedEuro(r.remaining)}/mes</strong></div>
        <div><span>Ingreso para el ${formatPercent(r.percent)}%</span><strong class="tabular">${formatEuro(r.requiredIncome)}/mes</strong></div>
      </div>
    </div>` : ''}
  </div>`;
}
function renderRentTab(container) {
  const state = loadToolsState();
  const rent = state.rent;
  if (!(Number(rent.netIncome) > 0) && typeof computeSalaryMetrics === 'function') {
    rent.netIncome = round2(Math.max(0, computeSalaryMetrics(financeState).activeSyncedIncome || 0));
  }
  container.innerHTML = `${buildSimulatorInnerTabs('rent')}
    <div class="card flat-section paro-card rent-card">
      <div class="card-header"><div><div class="card-header-title">Alquiler máximo</div>
      <div class="subtle-meta-text">Según el ingreso neto mensual del hogar</div></div>
      <button class="btn btn-ghost" id="btn-rent-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="rent-net-income">Ingreso neto mensual (€)</label>
            <input class="input" id="rent-net-income" type="number" min="0" step="0.01" inputmode="decimal" value="${rent.netIncome || ''}">
            <small class="paro-hint">Usa el neto que entra en casa; si sois dos, suma ambos o carga el conjunto desde Sueldo.</small></div>
          <div class="field-group"><label class="field-label" for="rent-other-income">Otros ingresos netos (€/mes)</label>
            <input class="input" id="rent-other-income" type="number" min="0" step="0.01" inputmode="decimal" value="${rent.otherIncome || ''}"></div>
          <div class="field-group"><label class="field-label" for="rent-percent">Porcentaje máximo para vivienda (%)</label>
            <input class="input" id="rent-percent" type="number" min="5" max="60" step="1" inputmode="decimal" value="${rent.percent || 30}">
            <div class="rent-percent-presets" role="group" aria-label="Porcentajes rápidos">
              ${[25,30,35].map(pct => `<button type="button" class="choice-pill ${Number(rent.percent) === pct ? 'selected' : ''}" data-rent-percent="${pct}">${pct}%</button>`).join('')}
            </div></div>
          <div class="field-group"><label class="field-label" for="rent-housing-costs">Suministros y comunidad (€/mes)</label>
            <input class="input" id="rent-housing-costs" type="number" min="0" step="0.01" inputmode="decimal" value="${rent.housingCosts || ''}">
            <small class="paro-hint">Luz, agua, internet, comunidad… Se descuentan del máximo para no pasarte en total.</small></div>
          <div class="field-group"><label class="field-label" for="rent-proposed">Alquiler que estás mirando (€/mes, opcional)</label>
            <input class="input" id="rent-proposed" type="number" min="0" step="0.01" inputmode="decimal" value="${rent.proposedRent || ''}"></div>
        </div>
        <div id="rent-results">${buildRentResultsHtml(rent)}</div>
        <p class="subs-note">Referencia orientativa: vivienda hasta el 30% del ingreso neto. Ajusta el porcentaje a tu presupuesto real; esta calculadora no cambia tu presupuesto ni tus totales.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = () => {
    const s = loadToolsState();
    s.rent = {
      netIncome: round2(Math.max(0, parseNum(document.getElementById('rent-net-income')?.value))),
      otherIncome: round2(Math.max(0, parseNum(document.getElementById('rent-other-income')?.value))),
      percent: Math.min(60, Math.max(5, parseNum(document.getElementById('rent-percent')?.value) || 30)),
      housingCosts: round2(Math.max(0, parseNum(document.getElementById('rent-housing-costs')?.value))),
      proposedRent: round2(Math.max(0, parseNum(document.getElementById('rent-proposed')?.value)))
    };
    saveToolsState(s);
    document.querySelectorAll('[data-rent-percent]').forEach(btn => btn.classList.toggle('selected', Number(btn.dataset.rentPercent) === s.rent.percent));
    const box = document.getElementById('rent-results');
    if (box) box.innerHTML = buildRentResultsHtml(s.rent);
  };
  ['rent-net-income','rent-other-income','rent-percent','rent-housing-costs','rent-proposed'].forEach(id => {
    const el = document.getElementById(id); if (el) el.oninput = refresh;
  });
  document.querySelectorAll('[data-rent-percent]').forEach(btn => {
    btn.onclick = () => {
      const input = document.getElementById('rent-percent');
      if (input) input.value = btn.dataset.rentPercent;
      refresh();
    };
  });
  const loadBtn = document.getElementById('btn-rent-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const net = computeSalaryMetrics(financeState).activeSyncedIncome;
    const input = document.getElementById('rent-net-income');
    if (input && net > 0) { input.value = round2(net); refresh(); }
    else showToast('No hay un neto cargado en Sueldo');
  };
}

// v189 · Simulador de despido e indemnización por años (pestaña interna).
// Estimación local por cuenta/invitado: no se suma a ningún total, no se
// sincroniza ni se comparte con el hogar. Reglas generales en España para
// contratos desde el 12-02-2012: improcedente 33 días/año (máx. 720 días),
// objetivo 20 días/año (máx. 12 mensualidades), fin de temporal 12 días/año.
const DESPIDO_TYPES = {
  improcedente: { label:'Despido improcedente', daysPerYear:33, capDays:720, capLabel:'720 días de salario' },
  objetivo: { label:'Despido objetivo / ERE', daysPerYear:20, capDays:0, capMonths:12, capLabel:'12 mensualidades' },
  temporal: { label:'Fin de contrato temporal', daysPerYear:12, capDays:0, capLabel:'sin tope general' },
  procedente: { label:'Procedente / baja voluntaria', daysPerYear:0, capDays:0, capLabel:'sin indemnización' }
};
function computeDespidoEstimate(despido, typeKey) {
  const type = DESPIDO_TYPES[typeKey] || DESPIDO_TYPES[despido?.type] || DESPIDO_TYPES.improcedente;
  const annualGross = Math.max(0, Number(despido?.annualGross) || 0);
  const years = Math.min(60, Math.max(0, Math.floor(Number(despido?.years) || 0)));
  const months = Math.min(11, Math.max(0, Math.floor(Number(despido?.months) || 0)));
  const seniorityMonths = years * 12 + months;
  const seniorityYears = seniorityMonths / 12;
  const dailySalary = annualGross > 0 ? annualGross / 365 : 0;
  const rawDays = type.daysPerYear * seniorityYears;
  let cappedDays = type.capDays > 0 ? Math.min(rawDays, type.capDays) : rawDays;
  let amount = dailySalary * cappedDays;
  let capApplied = type.capDays > 0 && rawDays > type.capDays;
  if (type.capMonths > 0) {
    const capAmount = annualGross * type.capMonths / 12;
    if (amount > capAmount) { amount = capAmount; capApplied = true; cappedDays = dailySalary > 0 ? amount / dailySalary : cappedDays; }
  }
  amount = round2(amount);
  return {
    type, annualGross: round2(annualGross), years, months, seniorityMonths,
    seniorityYears: round2(seniorityYears), dailySalary: round2(dailySalary),
    rawDays: round2(rawDays), days: round2(cappedDays), amount, capApplied,
    equivalentMonths: annualGross > 0 ? round2(amount / (annualGross / 12)) : 0
  };
}
function buildDespidoResultsHtml(despido) {
  const r = computeDespidoEstimate(despido);
  if (r.annualGross <= 0) return `<div class="paro-empty">Escribe tu salario bruto anual o cárgalo desde Sueldo para estimar la indemnización.</div>`;
  if (r.seniorityMonths <= 0) return `<div class="paro-empty">Indica tu antigüedad en años y meses para estimar la indemnización.</div>`;
  const compare = ['improcedente','objetivo','temporal'].map(key => {
    const x = computeDespidoEstimate(despido, key);
    return `<div class="${key === despido.type ? 'is-selected' : ''}"><span>${esc(x.type.label)}</span><strong class="tabular">${formatEuro(x.amount)}</strong><small>${formatPercent(x.days)} días</small></div>`;
  }).join('');
  return `<div class="paro-results despido-results">
    <div class="paro-result-main despido-result-main"><span>${esc(r.type.label)} · indemnización estimada</span><strong class="tabular">${formatEuro(r.amount)}</strong><small>${formatPercent(r.days)} días de salario · equivale a ${formatPercent(r.equivalentMonths)} meses de sueldo bruto${r.capApplied ? ` · tope aplicado (${esc(r.type.capLabel)})` : ''}</small></div>
    <div class="paro-result-grid">
      <div><span>Salario diario</span><strong class="tabular">${formatEuro(r.dailySalary)}/día</strong></div>
      <div><span>Antigüedad</span><strong>${r.years} años${r.months ? ` y ${r.months} ${r.months === 1 ? 'mes' : 'meses'}` : ''}</strong></div>
      <div><span>Días por año</span><strong>${r.type.daysPerYear} días</strong></div>
      <div><span>Tope</span><strong>${esc(r.type.capLabel)}</strong></div>
    </div>
    <div class="despido-compare" aria-label="Comparación de tipos de extinción">${compare}</div>
  </div>`;
}
function renderDespidoTab(container) {
  const state = loadToolsState();
  const despido = state.despido;
  if (!(Number(despido.annualGross) > 0)) {
    const fromSimulator = Number(simulatorState.currentGrossAnnual) || 0;
    const fromSalary = (typeof computeSalaryMetrics === 'function') ? (computeSalaryMetrics(financeState).totalBruto || 0) * 12 : 0;
    despido.annualGross = round2(fromSimulator > 0 ? fromSimulator : fromSalary);
  }
  const typeOptions = Object.entries(DESPIDO_TYPES).map(([key, x]) =>
    `<option value="${key}" ${despido.type === key ? 'selected' : ''}>${esc(x.label)} · ${x.daysPerYear} días/año</option>`).join('');
  container.innerHTML = `${buildSimulatorInnerTabs('despido')}
    <div class="card flat-section paro-card despido-card">
      <div class="card-header"><div><div class="card-header-title">Simulador de despido</div>
      <div class="subtle-meta-text">Indemnización estimada según antigüedad</div></div>
      <button class="btn btn-ghost" id="btn-despido-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="despido-annual-gross">Salario bruto anual (€)</label>
            <input class="input" id="despido-annual-gross" type="number" min="0" step="0.01" inputmode="decimal" value="${despido.annualGross || ''}">
            <small class="paro-hint">Todo lo salarial del año, con pagas extra y variables habituales. El salario diario sale de dividir entre 365.</small></div>
          <div class="field-group"><label class="field-label" for="despido-type">Tipo de extinción</label>
            <select class="input" id="despido-type">${typeOptions}</select></div>
          <div class="field-group"><label class="field-label" for="despido-years">Antigüedad · años</label>
            <input class="input" id="despido-years" type="number" min="0" max="60" step="1" inputmode="numeric" value="${despido.years}"></div>
          <div class="field-group"><label class="field-label" for="despido-months">Antigüedad · meses extra</label>
            <input class="input" id="despido-months" type="number" min="0" max="11" step="1" inputmode="numeric" value="${despido.months}">
            <small class="paro-hint">La fracción de año se prorratea por meses.</small></div>
        </div>
        <div id="despido-results">${buildDespidoResultsHtml(despido)}</div>
        <p class="subs-note">Estimación general para contratos desde el 12-02-2012. No incluye finiquito, vacaciones no disfrutadas ni salarios de tramitación, y puede variar por convenio, mejora pactada o antigüedad anterior a esa fecha (tramo de 45 días). La indemnización obligatoria suele estar exenta de IRPF hasta el límite legal.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = () => {
    const s = loadToolsState();
    s.despido = {
      annualGross: round2(Math.max(0, parseNum(document.getElementById('despido-annual-gross')?.value))),
      years: Math.min(60, Math.max(0, Math.floor(parseNum(document.getElementById('despido-years')?.value)))),
      months: Math.min(11, Math.max(0, Math.floor(parseNum(document.getElementById('despido-months')?.value)))),
      type: DESPIDO_TYPES[document.getElementById('despido-type')?.value] ? document.getElementById('despido-type').value : 'improcedente'
    };
    saveToolsState(s);
    const box = document.getElementById('despido-results');
    if (box) box.innerHTML = buildDespidoResultsHtml(s.despido);
  };
  ['despido-annual-gross','despido-years','despido-months'].forEach(id => {
    const el = document.getElementById(id); if (el) el.oninput = refresh;
  });
  const typeEl = document.getElementById('despido-type');
  if (typeEl) typeEl.onchange = refresh;
  const loadBtn = document.getElementById('btn-despido-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = (Number(simulatorState.currentGrossAnnual) || 0) > 0
      ? Number(simulatorState.currentGrossAnnual)
      : computeSalaryMetrics(financeState).totalBruto * 12;
    const input = document.getElementById('despido-annual-gross');
    if (input && gross > 0) { input.value = round2(gross); refresh(); }
    else showToast('No hay un bruto cargado en Sueldo');
  };
}


// v190/v195 · Calculadora de IRPF por comunidad autónoma. Las escalas
// viven en taxRules (core.js) y se comprueban solas contra la fuente
// pública; acá solo se calcula. Régimen común + Ceuta/Melilla, mínimo
// personal/familiar autonómico cuando difiere del estatal. Navarra y
// País Vasco tienen IRPF foral propio y no se calculan aquí.
function currentIrpfRules() {
  const raw = (typeof taxRules !== 'undefined' && taxRules) ? taxRules : null;
  return sanitizeIrpfTaxRules(raw) || defaultIrpfTaxRules();
}
function irpfScaleQuota(base, scale) { return irpfPairScaleQuota(base, scale); }
function irpfMarginalRate(base, scale) { return irpfPairMarginalRate(base, scale); }
function irpfFamilyMinimum(minimum, children, under3) {
  const m = minimum || currentIrpfRules().stateMinimum;
  let total = m.taxpayer;
  for (let i = 0; i < children; i++) total += m.descendants[Math.min(i, 3)];
  total += under3 * m.under3;
  return round2(total);
}
function computeIrpfCommunityEstimate(irpf, communityKey) {
  const dataset = currentIrpfRules();
  const community = getIrpfCommunity(dataset, communityKey || irpf?.community || dataset.communityKey);
  const annualGross = Math.max(0, Number(irpf?.annualGross) || 0);
  const annualSs = Math.min(annualGross, Math.max(0, Number(irpf?.annualSs) || 0));
  const children = Math.min(10, Math.max(0, Math.floor(Number(irpf?.children) || 0)));
  const under3 = Math.min(children, Math.max(0, Math.floor(Number(irpf?.under3) || 0)));
  const rules = dataset;
  const otherExpenses = Math.min(Math.max(0, annualGross - annualSs), Number(rules.generalDeductibleExpenseEuro) || 2000);
  const netWork = Math.max(0, annualGross - annualSs - otherExpenses);
  // Reducción por rendimientos del trabajo (art. 20 LIRPF).
  const art20Full = Number(rules.art20MaxIncomeFullEuro) || 14852;
  const art20Zero = Number(rules.art20MaxIncomeZeroEuro) || 19747.5;
  const art20Max = Number(rules.art20MaxReductionEuro) || 7302;
  const art20Slope = Number(rules.art20Slope) || 1.4917;
  let workReduction = 0;
  if (netWork <= art20Full) workReduction = Math.min(netWork, art20Max);
  else if (netWork < art20Zero) workReduction = Math.max(0, art20Max - art20Slope * (netWork - art20Full));
  const taxableBase = Math.max(0, netWork - workReduction);
  const stateMinimum = irpfFamilyMinimum(dataset.stateMinimum, children, under3);
  const regionalMinimum = irpfFamilyMinimum(community.minimum, children, under3);
  const stateQuota = Math.max(0, irpfScaleQuota(taxableBase, dataset.stateScale)
    - irpfScaleQuota(Math.min(taxableBase, stateMinimum), dataset.stateScale));
  const regionalQuota = Math.max(0, irpfScaleQuota(taxableBase, community.scale)
    - irpfScaleQuota(Math.min(taxableBase, regionalMinimum), community.scale));
  const grossQuota = stateQuota + regionalQuota;
  const quotaDeduction = grossQuota * ((community.quotaDeductionPct || 0) / 100);
  const totalQuota = Math.max(0, grossQuota - quotaDeduction);
  return {
    community, annualGross: round2(annualGross), annualSs: round2(annualSs),
    children, under3, otherExpenses: round2(otherExpenses),
    workReduction: round2(workReduction), taxableBase: round2(taxableBase),
    stateMinimum, regionalMinimum,
    stateQuota: round2(stateQuota), regionalQuota: round2(regionalQuota),
    quotaDeduction: round2(quotaDeduction), totalQuota: round2(totalQuota),
    effectivePct: annualGross > 0 ? round2(totalQuota / annualGross * 100) : 0,
    marginalPct: round2(irpfMarginalRate(taxableBase, dataset.stateScale)
      + irpfMarginalRate(taxableBase, community.scale)),
    monthlyQuota: round2(totalQuota / 12),
    annualNet: round2(Math.max(0, annualGross - annualSs - totalQuota))
  };
}
function buildIrpfCommunityResultsHtml(irpf) {
  const r = computeIrpfCommunityEstimate(irpf);
  if (r.annualGross <= 0) return `<div class="paro-empty">Escribe tu bruto anual o cárgalo desde Sueldo para estimar el IRPF en cada comunidad.</div>`;
  const ranking = currentIrpfRules().communities
    .map(c => computeIrpfCommunityEstimate(irpf, c.key))
    .sort((a, b) => a.totalQuota - b.totalQuota);
  const cheapest = ranking[0];
  const priciest = ranking[ranking.length - 1];
  const position = ranking.findIndex(x => x.community.key === r.community.key) + 1;
  const rows = ranking.map((x, idx) => `<div class="irpf-rank-row ${x.community.key === r.community.key ? 'is-selected' : ''}">
      <span class="irpf-rank-pos">${idx + 1}</span>
      <span class="irpf-rank-name">${esc(x.community.label)}</span>
      <strong class="tabular">${formatEuro(x.totalQuota)}</strong>
      <small class="tabular">${x.totalQuota <= r.totalQuota + 0.005 && x.community.key !== r.community.key ? `−${formatEuro(round2(r.totalQuota - x.totalQuota))}` : (x.community.key === r.community.key ? 'tu comunidad' : `+${formatEuro(round2(x.totalQuota - r.totalQuota))}`)}</small>
    </div>`).join('');
  return `<div class="paro-results irpf-results">
    <div class="paro-result-main irpf-result-main"><span>IRPF estimado ${currentIrpfRules().taxYear} · ${esc(r.community.label)}</span><strong class="tabular">${formatEuro(r.totalQuota)}<small>/año</small></strong><small>${formatEuro(r.monthlyQuota)}/mes · tipo efectivo ${formatPercent(r.effectivePct)}% sobre el bruto · marginal ${formatPercent(r.marginalPct)}%</small></div>
    <div class="paro-result-grid">
      <div><span>Base liquidable</span><strong class="tabular">${formatEuro(r.taxableBase)}</strong></div>
      <div><span>Cuota estatal</span><strong class="tabular">${formatEuro(r.stateQuota)}</strong></div>
      <div><span>Cuota autonómica</span><strong class="tabular">${formatEuro(r.regionalQuota)}</strong></div>
      <div><span>Neto anual aprox.</span><strong class="tabular">${formatEuro(r.annualNet)}</strong></div>
      ${r.quotaDeduction > 0 ? `<div><span>Deducción Ceuta/Melilla 60%</span><strong class="tabular">−${formatEuro(r.quotaDeduction)}</strong></div>` : ''}
      <div><span>Posición</span><strong>${position} de ${ranking.length} · de menor a mayor</strong></div>
    </div>
    <p class="irpf-compare-note">Con los mismos datos, la menor cuota es ${esc(cheapest.community.label)} (${formatEuro(cheapest.totalQuota)}) y la mayor ${esc(priciest.community.label)} (${formatEuro(priciest.totalQuota)}): diferencia de ${formatEuro(round2(priciest.totalQuota - cheapest.totalQuota))}/año.</p>
    <div class="irpf-ranking" aria-label="Comparación de IRPF por comunidad">${rows}</div>
  </div>`;
}
function renderIrpfCommunityTab(container) {
  const state = loadToolsState();
  const irpf = state.irpf;
  // La comunidad elegida es una sola para toda la app (taxRules):
  // simulador, sueldo y resumen fiscal usan la misma.
  const dataset = currentIrpfRules();
  irpf.community = dataset.communityKey;
  if (!(Number(irpf.annualGross) > 0)) {
    const fromSimulator = Number(simulatorState.currentGrossAnnual) || 0;
    const fromSalary = (typeof computeSalaryMetrics === 'function') ? (computeSalaryMetrics(financeState).totalBruto || 0) * 12 : 0;
    irpf.annualGross = round2(fromSimulator > 0 ? fromSimulator : fromSalary);
    if (!(Number(irpf.annualSs) > 0) && irpf.annualGross > 0) {
      irpf.annualSs = round2(irpf.annualGross * (clamp(Number(simulatorState.currentSsPct) || 6.48, 0, 40) / 100));
    }
  }
  const options = dataset.communities.map(c =>
    `<option value="${c.key}" ${irpf.community === c.key ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  const status = getIrpfDatasetStatus(dataset);
  container.innerHTML = `${buildSimulatorInnerTabs('irpf')}
    <div class="card flat-section paro-card irpf-card">
      <div class="card-header"><div><div class="card-header-title">IRPF por comunidad</div>
      <div class="subtle-meta-text">Cuota anual estimada ${dataset.taxYear} y comparación entre comunidades</div></div>
      <button class="btn btn-ghost" id="btn-irpf-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="irpf-annual-gross">Bruto anual (€)</label>
            <input class="input" id="irpf-annual-gross" type="number" min="0" step="0.01" inputmode="decimal" value="${irpf.annualGross || ''}"></div>
          <div class="field-group"><label class="field-label" for="irpf-annual-ss">Seguridad Social anual (€)</label>
            <input class="input" id="irpf-annual-ss" type="number" min="0" step="0.01" inputmode="decimal" value="${irpf.annualSs || ''}">
            <small class="paro-hint">Cotizaciones del trabajador en el año. Al cargar de Sueldo se estima con tu % de Seg. Social del simulador.</small></div>
          <div class="field-group"><label class="field-label" for="irpf-community">Comunidad de residencia</label>
            <select class="input" id="irpf-community">${options}</select></div>
          <div class="field-group"><label class="field-label" for="irpf-children">Hijos a cargo</label>
            <input class="input" id="irpf-children" type="number" min="0" max="10" step="1" inputmode="numeric" value="${irpf.children || 0}">
            <small class="paro-hint">Se aplica el mínimo por descendientes completo, sin prorratear con el otro progenitor.</small></div>
          <div class="field-group"><label class="field-label" for="irpf-under3">De ellos, menores de 3 años</label>
            <input class="input" id="irpf-under3" type="number" min="0" max="10" step="1" inputmode="numeric" value="${irpf.under3 || 0}"></div>
        </div>
        <div id="irpf-results">${buildIrpfCommunityResultsHtml(irpf)}</div>
        <div class="alert-box" role="status"><strong>${esc(status.label)}</strong>
          ${status.warning ? `<span>${esc(status.warning)}</span>` : '<span>Escalas al día según la última comprobación.</span>'}
          ${dataset.updateError ? `<span>Último intento: ${esc(dataset.updateError)}</span>` : ''}
          <span>Las escalas estatal y autonómicas se comprueban automáticamente cada día en la fuente pública Guía Fiscal (CC BY 4.0, con la norma oficial de cada tramo). Si el Gobierno cambia los tipos, se aplican solos; si no hay red, se conservan las tablas anteriores y queda el aviso. Los mínimos y demás parámetros quedan versionados en la app.</span>
          <button class="btn btn-ghost" id="btn-irpf-check-tables" type="button" style="min-height:44px">Comprobar tablas ahora</button>
        </div>
        <p class="subs-note">Estimación para rendimientos del trabajo en tributación individual: escala estatal + autonómica ${dataset.taxYear}, gastos deducibles de 2.000 €, reducción por rendimientos del trabajo y mínimo personal/familiar (con el autonómico cuando difiere). No incluye deducciones autonómicas, otros ingresos, planes de pensiones ni situaciones especiales. Navarra y País Vasco tienen IRPF foral propio y no están incluidos. La retención de la nómina usa una escala única para toda España; la diferencia se regulariza en la Renta.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = () => {
    const s = loadToolsState();
    const children = Math.min(10, Math.max(0, Math.floor(parseNum(document.getElementById('irpf-children')?.value))));
    s.irpf = {
      annualGross: round2(Math.max(0, parseNum(document.getElementById('irpf-annual-gross')?.value))),
      annualSs: round2(Math.max(0, parseNum(document.getElementById('irpf-annual-ss')?.value))),
      community: currentIrpfRules().communities.some(c => c.key === document.getElementById('irpf-community')?.value)
        ? document.getElementById('irpf-community').value : 'cataluna',
      children,
      under3: Math.min(children, Math.max(0, Math.floor(parseNum(document.getElementById('irpf-under3')?.value))))
    };
    saveToolsState(s);
    if (typeof taxRules !== 'undefined' && taxRules && taxRules.communityKey !== s.irpf.community) {
      taxRules.communityKey = s.irpf.community;
      if (typeof saveTaxRules === 'function') saveTaxRules();
    }
    const box = document.getElementById('irpf-results');
    if (box) box.innerHTML = buildIrpfCommunityResultsHtml(s.irpf);
  };
  ['irpf-annual-gross','irpf-annual-ss','irpf-children','irpf-under3'].forEach(id => {
    const el = document.getElementById(id); if (el) el.oninput = refresh;
  });
  const communityEl = document.getElementById('irpf-community');
  if (communityEl) communityEl.onchange = refresh;
  const checkBtn = document.getElementById('btn-irpf-check-tables');
  if (checkBtn) checkBtn.onclick = async () => {
    checkBtn.disabled = true; checkBtn.textContent = 'Comprobando…';
    try { await refreshIrpfTablesFromPublicSource({ force: true, toast: true }); }
    finally { renderIrpfCommunityTab(container); }
  };
  const loadBtn = document.getElementById('btn-irpf-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = (Number(simulatorState.currentGrossAnnual) || 0) > 0
      ? Number(simulatorState.currentGrossAnnual)
      : computeSalaryMetrics(financeState).totalBruto * 12;
    const grossInput = document.getElementById('irpf-annual-gross');
    const ssInput = document.getElementById('irpf-annual-ss');
    if (grossInput && gross > 0) {
      grossInput.value = round2(gross);
      if (ssInput) ssInput.value = round2(gross * (clamp(Number(simulatorState.currentSsPct) || 6.48, 0, 40) / 100));
      refresh();
    } else showToast('No hay un bruto cargado en Sueldo');
  };
}


// v191 · Simulador de cambio de horas (pestaña interna del Simulador).
// Escala el bruto en proporción a las horas semanales y estima el neto
// con la misma Seg. Social e IRPF del simulador de sueldo. Es local:
// no toca totales, no se sincroniza ni se comparte con el hogar.
function computeHoursEstimate(hours) {
  const annualGross = Math.max(0, Number(hours?.annualGross) || 0);
  const currentHours = Math.min(80, Math.max(0, Number(hours?.currentHours) || 0));
  const newHours = Math.min(80, Math.max(0, Number(hours?.newHours) || 0));
  const ratio = currentHours > 0 ? newHours / currentHours : 0;
  const newAnnualGross = round2(annualGross * ratio);
  const ssPct = clamp(Number(simulatorState.currentSsPct) || 6.48, 0, 40);
  const periods = simulatorState.currentPeriods === 14 ? 14 : 12;
  const cur = computeJobScenario(annualGross, 0, periods, ssPct,
    simulatorState.currentIrpfMode, simulatorState.currentIrpfManualPct, taxRules);
  const next = computeJobScenario(newAnnualGross, 0, periods, ssPct,
    simulatorState.currentIrpfMode, simulatorState.currentIrpfManualPct, taxRules);
  const weeksPerYear = 52;
  return {
    annualGross, currentHours, newHours, ratio,
    pctChange: currentHours > 0 ? round2((ratio - 1) * 100) : 0,
    extraHoursWeek: round2(newHours - currentHours),
    extraHoursMonth: round2((newHours - currentHours) * weeksPerYear / 12),
    extraHoursYear: round2((newHours - currentHours) * weeksPerYear),
    cur, next,
    grossHourlyCur: currentHours > 0 ? round2(annualGross / (currentHours * weeksPerYear)) : 0,
    grossHourlyNew: newHours > 0 ? round2(newAnnualGross / (newHours * weeksPerYear)) : 0,
    netHourlyCur: currentHours > 0 ? round2(cur.annualNet / (currentHours * weeksPerYear)) : 0,
    netHourlyNew: newHours > 0 ? round2(next.annualNet / (newHours * weeksPerYear)) : 0,
    diffGrossMonthly: round2((next.totalGross - cur.totalGross) / 12),
    diffNetMonthly: round2(next.monthlyNetProrated12 - cur.monthlyNetProrated12),
    diffNetAnnual: round2(next.annualNet - cur.annualNet)
  };
}
function buildHoursResultsHtml(hours) {
  const r = computeHoursEstimate(hours);
  if (r.annualGross <= 0 || r.currentHours <= 0) return `<div class="paro-empty">Escribe tu bruto anual y tus horas semanales actuales, o cárgalo desde Sueldo, para ver cómo cambia el sueldo al variar las horas.</div>`;
  const sign = r.diffNetMonthly > 0 ? '+' : '';
  return `<div class="paro-results hours-results">
    <div class="paro-result-main hours-result-main"><span>Con ${formatPercent(r.newHours)} h/semana (${sign}${formatPercent(r.pctChange)}% de horas)</span>
      <strong class="tabular">${formatEuro(r.next.monthlyNetProrated12)}<small>/mes neto</small></strong>
      <small>${sign}${formatEuro(r.diffNetMonthly)}/mes netos · ${sign}${formatEuro(r.diffNetAnnual)}/año frente a ${formatPercent(r.currentHours)} h/semana</small></div>
    <div class="paro-result-grid">
      <div><span>Ahora · bruto</span><strong class="tabular">${formatEuro(r.cur.totalGross / 12)}/mes</strong><small class="tabular">${formatEuro(r.cur.totalGross)}/año</small></div>
      <div><span>Con el cambio · bruto</span><strong class="tabular">${formatEuro(r.next.totalGross / 12)}/mes</strong><small class="tabular">${formatEuro(r.next.totalGross)}/año · ${sign}${formatEuro(r.diffGrossMonthly)}/mes</small></div>
      <div><span>Ahora · neto</span><strong class="tabular">${formatEuro(r.cur.monthlyNetProrated12)}/mes</strong><small class="tabular">${formatEuro(r.cur.annualNet)}/año</small></div>
      <div><span>Con el cambio · neto</span><strong class="tabular">${formatEuro(r.next.monthlyNetProrated12)}/mes</strong><small class="tabular">${formatEuro(r.next.annualNet)}/año</small></div>
      <div><span>Hora bruta</span><strong class="tabular">${formatEuro(r.grossHourlyNew)}/h</strong><small>ahora ${formatEuro(r.grossHourlyCur)}/h</small></div>
      <div><span>Hora neta aprox.</span><strong class="tabular">${formatEuro(r.netHourlyNew)}/h</strong><small>ahora ${formatEuro(r.netHourlyCur)}/h</small></div>
      <div><span>Horas de diferencia</span><strong class="tabular">${sign}${formatPercent(r.extraHoursWeek)} h/semana</strong><small class="tabular">${sign}${formatPercent(r.extraHoursMonth)} h/mes · ${sign}${formatPercent(r.extraHoursYear)} h/año</small></div>
      <div><span>IRPF efectivo</span><strong class="tabular">${formatPercent(r.next.effectiveIrpfPct)}%</strong><small>ahora ${formatPercent(r.cur.effectiveIrpfPct)}%</small></div>
    </div>
  </div>`;
}
function renderHoursTab(container) {
  const state = loadToolsState();
  const hours = state.hours;
  if (!(Number(hours.annualGross) > 0)) {
    const fromSimulator = Number(simulatorState.currentGrossAnnual) || 0;
    const fromSalary = (typeof computeSalaryMetrics === 'function') ? (computeSalaryMetrics(financeState).totalBruto || 0) * 12 : 0;
    hours.annualGross = round2(fromSimulator > 0 ? fromSimulator : fromSalary);
  }
  container.innerHTML = `${buildSimulatorInnerTabs('hours')}
    <div class="card flat-section paro-card hours-card">
      <div class="card-header"><div><div class="card-header-title">Cambio de horas</div>
      <div class="subtle-meta-text">Cómo cambia tu sueldo si aumentás o reducís la jornada</div></div>
      <button class="btn btn-ghost" id="btn-hours-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="hours-annual-gross">Bruto anual actual (€)</label>
            <input class="input" id="hours-annual-gross" type="number" min="0" step="0.01" inputmode="decimal" value="${hours.annualGross || ''}"></div>
          <div class="field-group"><label class="field-label" for="hours-current">Horas semanales actuales</label>
            <input class="input" id="hours-current" type="number" min="0" max="80" step="0.5" inputmode="decimal" value="${hours.currentHours || ''}"></div>
          <div class="field-group"><label class="field-label" for="hours-new">Horas semanales nuevas</label>
            <input class="input" id="hours-new" type="number" min="0" max="80" step="0.5" inputmode="decimal" value="${hours.newHours || ''}">
            <div class="rent-percent-presets" aria-label="Atajos de horas">
              <button type="button" class="choice-pill" data-hours-delta="-4">−4 h</button>
              <button type="button" class="choice-pill" data-hours-delta="2">+2 h</button>
              <button type="button" class="choice-pill" data-hours-delta="4">+4 h</button>
              <button type="button" class="choice-pill" data-hours-delta="8">+8 h</button>
              <button type="button" class="choice-pill" data-hours-set="40">40 h</button>
            </div></div>
        </div>
        <label class="hours-slider-label" for="hours-new-range">Ajustá las horas nuevas
          <input type="range" id="hours-new-range" min="0" max="60" step="0.5" value="${Math.min(60, Number(hours.newHours) || 0)}">
        </label>
        <div id="hours-results">${buildHoursResultsHtml(hours)}</div>
        <p class="subs-note">Supone que el bruto escala en proporción a las horas, con la misma Seg. Social e IRPF (${esc(getIrpfDatasetStatus(taxRules).label)}) que tenés en el simulador de sueldo. Complementos fijos, nocturnidad, festivos o un cambio de grupo pueden hacer que el cambio real sea distinto.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = () => {
    const s = loadToolsState();
    s.hours = {
      annualGross: round2(Math.max(0, parseNum(document.getElementById('hours-annual-gross')?.value))),
      currentHours: Math.min(80, Math.max(0, parseNum(document.getElementById('hours-current')?.value))),
      newHours: Math.min(80, Math.max(0, parseNum(document.getElementById('hours-new')?.value)))
    };
    saveToolsState(s);
    const range = document.getElementById('hours-new-range');
    if (range && document.activeElement !== range) range.value = Math.min(60, s.hours.newHours);
    const box = document.getElementById('hours-results');
    if (box) box.innerHTML = buildHoursResultsHtml(s.hours);
  };
  ['hours-annual-gross','hours-current','hours-new'].forEach(id => {
    const el = document.getElementById(id); if (el) el.oninput = refresh;
  });
  const range = document.getElementById('hours-new-range');
  if (range) range.oninput = () => {
    const input = document.getElementById('hours-new');
    if (input) input.value = range.value;
    refresh();
  };
  container.querySelectorAll('[data-hours-delta]').forEach(btn => {
    btn.onclick = () => {
      const current = parseNum(document.getElementById('hours-current')?.value);
      const input = document.getElementById('hours-new');
      if (input) input.value = Math.min(80, Math.max(0, current + Number(btn.dataset.hoursDelta)));
      refresh();
    };
  });
  container.querySelectorAll('[data-hours-set]').forEach(btn => {
    btn.onclick = () => {
      const input = document.getElementById('hours-new');
      if (input) input.value = btn.dataset.hoursSet;
      refresh();
    };
  });
  const loadBtn = document.getElementById('btn-hours-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = (Number(simulatorState.currentGrossAnnual) || 0) > 0
      ? Number(simulatorState.currentGrossAnnual)
      : computeSalaryMetrics(financeState).totalBruto * 12;
    const input = document.getElementById('hours-annual-gross');
    if (input && gross > 0) { input.value = round2(gross); refresh(); }
    else showToast('No hay un bruto cargado en Sueldo');
  };
}


// v238 · Jubilación estimada y antigüedad laboral (pestañas internas
// del Simulador). Viajan en la nube privada dentro de «tools»
// (accountData), sin compartirse con el hogar ni tocar totales.
function pensionPercentForMonths(totalMonths) {
  const months = Math.max(0, Math.floor(Number(totalMonths) || 0));
  if (months < 180) return 0;
  const extra = months - 180;
  // Escala general desde 2027: 50% a los 15 años, +0,19% por cada uno
  // de los 248 meses siguientes y +0,18% por los 16 restantes (100%
  // a los 37 años cotizados).
  return round2(Math.min(100, 50 + Math.min(extra, 248) * 0.19 + Math.max(0, extra - 248) * 0.18));
}
function parseSimDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}
function addYearsToDate(date, years) {
  const d = new Date(date.getFullYear() + years, date.getMonth(), date.getDate());
  return d;
}
function formatSimDate(date) {
  return date ? date.toLocaleDateString('es-ES', { day:'numeric', month:'long', year:'numeric' }) : '—';
}
function monthsBetweenDates(from, to) {
  return Math.max(0, Math.floor((to - from) / (30.4375 * 86400000)));
}
function formatYearsMonths(totalMonths) {
  const m = Math.max(0, Math.round(Number(totalMonths) || 0));
  const y = Math.floor(m / 12), r = m % 12;
  return `${y} ${y === 1 ? 'año' : 'años'}${r ? ` y ${r} ${r === 1 ? 'mes' : 'meses'}` : ''}`;
}
function computeJubilacionEstimate(jub, now = new Date()) {
  const birth = parseSimDate(jub?.birthDate);
  const years = Math.min(60, Math.max(0, Math.floor(Number(jub?.years) || 0)));
  const months = Math.min(11, Math.max(0, Math.floor(Number(jub?.months) || 0)));
  const cotizedMonths = years * 12 + months;
  const baseMonthly = Math.max(0, Number(jub?.baseMonthly) || 0);
  const increasePct = clamp(Number(jub?.annualIncreasePct) || 0, -5, 20);
  if (!birth || birth > now) return { valid:false, cotizedMonths, baseMonthly };
  const date65 = addYearsToDate(birth, 65);
  const date67 = addYearsToDate(birth, 67);
  const monthsTo65 = monthsBetweenDates(now, date65);
  const monthsTo67 = monthsBetweenDates(now, date67);
  const cotizedAt65 = cotizedMonths + monthsTo65;
  // Edad ordinaria general: 65 con 38 años y 6 meses cotizados
  // (régimen desde 2027), si no 67.
  const retireAt65 = cotizedAt65 >= 462;
  const retireDate = retireAt65 ? date65 : date67;
  const retireAge = retireAt65 ? 65 : 67;
  const monthsToRetire = retireAt65 ? monthsTo65 : monthsTo67;
  const cotizedAtRetire = cotizedMonths + monthsToRetire;
  const futureBase = baseMonthly * Math.pow(1 + increasePct / 100, monthsToRetire / 12);
  const pctContinue = pensionPercentForMonths(cotizedAtRetire);
  const pctStop = pensionPercentForMonths(cotizedMonths);
  const pensionContinue = round2(futureBase * pctContinue / 100);
  const pensionStop = round2(baseMonthly * pctStop / 100);
  return {
    valid:true, birth, cotizedMonths, baseMonthly: round2(baseMonthly), increasePct,
    retireAt65, retireDate, retireAge, monthsToRetire, cotizedAtRetire,
    cotizedAt65, missingFor65: Math.max(0, 462 - cotizedAt65),
    missingMinimum: Math.max(0, 180 - cotizedMonths),
    missingFull: Math.max(0, 444 - cotizedAtRetire),
    futureBase: round2(futureBase), pctContinue, pctStop,
    pensionContinue, pensionAnnualContinue: round2(pensionContinue * 14),
    pensionStop, pensionAnnualStop: round2(pensionStop * 14),
    replacementPct: baseMonthly > 0 ? round2(pensionContinue / baseMonthly * 100) : 0
  };
}
function buildJubilacionResultsHtml(jub) {
  const r = computeJubilacionEstimate(jub);
  if (!r.valid) return `<div class="paro-empty">Poné tu fecha de nacimiento para estimar a qué edad te jubilarías y cuánto cobrarías.</div>`;
  if (r.baseMonthly <= 0) return `<div class="paro-empty">Poné tu base de cotización mensual (o cargala desde Sueldo) para estimar el importe.</div>`;
  return `<div class="paro-results jubilacion-results">
    <div class="paro-result-main"><span>Jubilación ordinaria estimada · a los ${r.retireAge} años</span>
      <strong class="tabular">${formatEuro(r.pensionContinue)}<small>/mes × 14 pagas</small></strong>
      <small>${formatEuro(r.pensionAnnualContinue)}/año · ${formatPercent(r.pctContinue)}% de la base reguladora estimada (${formatEuro(r.futureBase)}/mes)</small></div>
    <div class="paro-result-grid">
      <div><span>Fecha estimada</span><strong>${esc(formatSimDate(r.retireDate))}</strong><small>faltan ${formatYearsMonths(r.monthsToRetire)}</small></div>
      <div><span>Cotizado hoy</span><strong>${formatYearsMonths(r.cotizedMonths)}</strong><small>${r.missingMinimum > 0 ? `faltan ${formatYearsMonths(r.missingMinimum)} para el mínimo de 15 años` : 'mínimo de 15 años alcanzado'}</small></div>
      <div><span>Al jubilarte, si seguís cotizando</span><strong>${formatYearsMonths(r.cotizedAtRetire)}</strong><small>${r.missingFull > 0 ? `te faltarían ${formatYearsMonths(r.missingFull)} para el 100% (37 años)` : '100% de la base alcanzado'}</small></div>
      <div><span>Para jubilarte a los 65</span><strong>${r.retireAt65 ? 'Cumplís el requisito' : `Faltarían ${formatYearsMonths(r.missingFor65)}`}</strong><small>a los 65 llevarías ${formatYearsMonths(r.cotizedAt65)}; hacen falta 38 años y 6 meses</small></div>
      <div><span>Si dejaras de cotizar hoy</span><strong class="tabular">${r.pctStop > 0 ? `${formatEuro(r.pensionStop)}/mes × 14` : 'Sin pensión contributiva'}</strong><small>${r.pctStop > 0 ? `${formatPercent(r.pctStop)}% de la base actual · ${formatEuro(r.pensionAnnualStop)}/año` : 'no llegás a los 15 años mínimos'}</small></div>
      <div><span>Reemplazo de tu base actual</span><strong class="tabular">${formatPercent(r.replacementPct)}%</strong><small>pensión estimada frente a ${formatEuro(r.baseMonthly)}/mes de base hoy</small></div>
    </div>
  </div>`;
}
// v240: una fecha elegida no se pierde si otro refresco/repintado
// recrea el input vacío antes de que llegue el change del selector
// de Android. Solo un change explícito sobre esa fecha puede borrarla.
function resolveSimDateValue(inputId, saved, event) {
  // El selector puede devolver la fecha a un input ya recreado por un
  // repintado: el valor del evento manda sobre el input actual vacío.
  const eventValue = event?.target?.id === inputId ? String(event.target.value || '') : '';
  const value = eventValue || String(document.getElementById(inputId)?.value || '');
  if (value) return value;
  if (event?.target?.id === inputId && event.type === 'change') return '';
  return String(saved || '');
}
function restoreSimDateValue(inputId, value, event) {
  const el = document.getElementById(inputId);
  if (el && value && !el.value && event?.target?.id !== inputId) el.value = value;
}
function renderJubilacionTab(container) {
  const state = loadToolsState();
  const jub = state.jubilacion;
  const pendingBirth = String(container.querySelector('#jub-birth')?.value || '');
  if (pendingBirth && pendingBirth !== jub.birthDate) {
    jub.birthDate = pendingBirth;
    saveToolsState(state);
  }
  if (!(Number(jub.baseMonthly) > 0) && typeof computeSalaryMetrics === 'function') {
    jub.baseMonthly = round2(Math.max(0, computeSalaryMetrics(financeState).totalBruto || 0));
  }
  container.innerHTML = `${buildSimulatorInnerTabs('jubilacion')}
    <div class="card flat-section paro-card jubilacion-card">
      <div class="card-header"><div><div class="card-header-title">Jubilación estimada</div>
      <div class="subtle-meta-text">Años cotizados, edad ordinaria e importe orientativo</div></div>
      <button class="btn btn-ghost" id="btn-jubilacion-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="jub-birth">Fecha de nacimiento</label>
            <input class="input" id="jub-birth" type="date" value="${esc(jub.birthDate || '')}"></div>
          <div class="field-group"><label class="field-label" for="jub-years">Años cotizados</label>
            <input class="input" id="jub-years" type="number" min="0" max="60" step="1" inputmode="numeric" value="${jub.years || 0}">
            <small class="paro-hint">Todo lo cotizado en España (y países con convenio, si te lo reconocen). Sale en tu vida laboral.</small></div>
          <div class="field-group"><label class="field-label" for="jub-months">Meses cotizados extra</label>
            <input class="input" id="jub-months" type="number" min="0" max="11" step="1" inputmode="numeric" value="${jub.months || 0}"></div>
          <div class="field-group"><label class="field-label" for="jub-base">Base de cotización mensual (€)</label>
            <input class="input" id="jub-base" type="number" min="0" step="0.01" inputmode="decimal" value="${jub.baseMonthly || ''}">
            <small class="paro-hint">En la nómina, «base de cotización» (con pagas prorrateadas). La base reguladora real promedia los últimos 25 años.</small></div>
          <div class="field-group"><label class="field-label" for="jub-increase">Subida anual de la base (%)</label>
            <input class="input" id="jub-increase" type="number" min="-5" max="20" step="0.1" inputmode="decimal" value="${jub.annualIncreasePct || 0}">
            <small class="paro-hint">0 = base constante en euros de hoy.</small></div>
        </div>
        <div id="jubilacion-results">${buildJubilacionResultsHtml(jub)}</div>
        <p class="subs-note">Estimación orientativa con la escala general desde 2027 (50% a los 15 años, 100% a los 37) y edad ordinaria de 65 años con 38 años y 6 meses cotizados, o 67 en caso contrario. Supone que seguís cotizando sin huecos hasta jubilarte. No incluye topes de pensión máxima/mínima futuros, complementos, jubilación anticipada ni el requisito de 2 años cotizados en los últimos 15. La cifra oficial es la del simulador de la Seguridad Social con tu vida laboral.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = event => {
    const s = loadToolsState();
    s.jubilacion = {
      birthDate: resolveSimDateValue('jub-birth', s.jubilacion.birthDate, event),
      years: Math.min(60, Math.max(0, Math.floor(parseNum(document.getElementById('jub-years')?.value)))),
      months: Math.min(11, Math.max(0, Math.floor(parseNum(document.getElementById('jub-months')?.value)))),
      baseMonthly: round2(Math.max(0, parseNum(document.getElementById('jub-base')?.value))),
      annualIncreasePct: clamp(parseNum(document.getElementById('jub-increase')?.value), -5, 20)
    };
    saveToolsState(s);
    restoreSimDateValue('jub-birth', s.jubilacion.birthDate, event);
    const box = document.getElementById('jubilacion-results');
    if (box) box.innerHTML = buildJubilacionResultsHtml(s.jubilacion);
  };
  ['jub-years','jub-months','jub-base','jub-increase'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.oninput = refresh; el.onchange = refresh; }
  });
  // v240: guardar en cuanto el selector entrega una fecha completa
  // (input/change/blur); un valor vacío transitorio nunca pisa la
  // fecha guardada, solo el change explícito de borrado lo hace.
  const birthEl = document.getElementById('jub-birth');
  if (birthEl) { birthEl.oninput = refresh; birthEl.onchange = refresh; birthEl.onblur = refresh; }
  const loadBtn = document.getElementById('btn-jubilacion-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = computeSalaryMetrics(financeState).totalBruto;
    const input = document.getElementById('jub-base');
    if (input && gross > 0) { input.value = round2(gross); refresh(); }
    else showToast('No hay un bruto cargado en Sueldo');
  };
}

// v238 · Antigüedad laboral y próximo salto, con empresa/convenio
// configurables: cada convenio paga los tramos distinto (trienios,
// quinquenios, % o € fijos, topes y fecha de efecto), así que la
// regla la define la persona y la app solo calcula fechas e importes.
function seniorityEffectiveDate(anniversary, effective) {
  if (effective === 'nextMonth') return new Date(anniversary.getFullYear(), anniversary.getMonth() + 1, 1);
  if (effective === 'nextJanuary') return new Date(anniversary.getFullYear() + 1, 0, 1);
  return anniversary;
}
function computeAntiguedadEstimate(ant, now = new Date()) {
  const start = parseSimDate(ant?.recognizedDate) || parseSimDate(ant?.startDate);
  const everyYears = Math.min(20, Math.max(1, Math.floor(Number(ant?.everyYears) || 3)));
  const mode = ant?.mode === 'euro' ? 'euro' : 'percent';
  const amount = Math.max(0, Number(ant?.amount) || 0);
  const maxSteps = Math.min(50, Math.max(0, Math.floor(Number(ant?.maxSteps) || 0)));
  const baseMonthly = Math.max(0, Number(ant?.baseMonthly) || 0);
  const effective = ['nextMonth','nextJanuary'].includes(ant?.effective) ? ant.effective : 'anniversary';
  if (!start || start > now) return { valid:false, everyYears, mode, amount, maxSteps, baseMonthly, effective };
  const elapsedMonths = monthsBetweenDates(start, now);
  const elapsedDays = Math.floor((now - start) / 86400000);
  const stepAmount = mode === 'euro' ? amount : round2(baseMonthly * amount / 100);
  const stepsAt = date => {
    let steps = 0;
    while (steps < 100) {
      const anniversary = addYearsToDate(start, (steps + 1) * everyYears);
      if (seniorityEffectiveDate(anniversary, effective) > date) break;
      steps++;
    }
    return maxSteps > 0 ? Math.min(steps, maxSteps) : steps;
  };
  const currentSteps = stepsAt(now);
  const capped = maxSteps > 0 && currentSteps >= maxSteps;
  const nextStep = capped ? null : currentSteps + 1;
  const nextAnniversary = nextStep ? addYearsToDate(start, nextStep * everyYears) : null;
  const nextDate = nextAnniversary ? seniorityEffectiveDate(nextAnniversary, effective) : null;
  const currentMonthly = round2(stepAmount * currentSteps);
  const nextMonthly = nextStep ? round2(stepAmount * nextStep) : currentMonthly;
  const upcoming = [];
  for (let step = currentSteps + 1; step <= currentSteps + 5; step++) {
    if (maxSteps > 0 && step > maxSteps) break;
    const anniversary = addYearsToDate(start, step * everyYears);
    upcoming.push({
      step, years: step * everyYears,
      date: seniorityEffectiveDate(anniversary, effective),
      monthly: round2(stepAmount * step)
    });
  }
  return {
    valid:true, start, everyYears, mode, amount, maxSteps, baseMonthly, effective,
    elapsedMonths, elapsedDays, currentSteps, capped, nextStep, nextAnniversary, nextDate,
    daysToNext: nextDate ? Math.ceil((nextDate - now) / 86400000) : null,
    stepAmount: round2(stepAmount), currentMonthly, nextMonthly,
    diffMonthly: round2(nextMonthly - currentMonthly),
    currentAnnual: round2(currentMonthly * 12), nextAnnual: round2(nextMonthly * 12),
    currentPct: mode === 'percent' ? round2(amount * currentSteps) : (baseMonthly > 0 ? round2(currentMonthly / baseMonthly * 100) : 0),
    nextPct: mode === 'percent' && nextStep ? round2(amount * nextStep) : (baseMonthly > 0 ? round2(nextMonthly / baseMonthly * 100) : 0),
    upcoming
  };
}
function buildAntiguedadResultsHtml(ant) {
  const r = computeAntiguedadEstimate(ant);
  if (!r.valid) return `<div class="paro-empty">Poné tu fecha de ingreso (o la de antigüedad reconocida) y la regla de tu convenio para ver tu antigüedad y el próximo salto.</div>`;
  const who = [ant.company, ant.agreement].map(x => String(x || '').trim()).filter(Boolean).join(' · ');
  const upcoming = r.upcoming.map(x => `<div><span>Tramo ${x.step} · ${x.years} años</span><strong>${esc(formatSimDate(x.date))}</strong><small class="tabular">${formatEuro(x.monthly)}/mes</small></div>`).join('');
  return `<div class="paro-results antiguedad-results">
    <div class="paro-result-main"><span>${r.capped ? 'Antigüedad · tope de tramos alcanzado' : `Próximo salto · tramo ${r.nextStep} (${r.nextStep * r.everyYears} años)`}</span>
      <strong>${r.capped ? formatYearsMonths(r.elapsedMonths) : esc(formatSimDate(r.nextDate))}</strong>
      <small>${r.capped ? `Llevás ${formatYearsMonths(r.elapsedMonths)}${who ? ` en ${esc(who)}` : ''} y ya cobrás el máximo configurado.` : `Faltan ${formatYearsMonths(Math.floor(r.daysToNext / 30.4375))} (${r.daysToNext} días)${who ? ` · ${esc(who)}` : ''}`}</small></div>
    <div class="paro-result-grid">
      <div><span>Antigüedad hoy</span><strong>${formatYearsMonths(r.elapsedMonths)}</strong><small>desde el ${esc(formatSimDate(r.start))} · ${r.elapsedDays} días</small></div>
      <div><span>Tramo actual</span><strong>${r.currentSteps} de ${r.maxSteps > 0 ? r.maxSteps : 'sin tope'}</strong><small>cada ${r.everyYears} ${r.everyYears === 1 ? 'año' : 'años'} · ${r.mode === 'euro' ? `${formatEuro(r.amount)} por tramo` : `${formatPercent(r.amount)}% por tramo`}</small></div>
      <div><span>Complemento actual estimado</span><strong class="tabular">${formatEuro(r.currentMonthly)}/mes</strong><small class="tabular">${formatEuro(r.currentAnnual)}/año · ${formatPercent(r.currentPct)}% de la base</small></div>
      ${r.capped ? '' : `<div><span>Complemento tras el salto</span><strong class="tabular">${formatEuro(r.nextMonthly)}/mes</strong><small class="tabular">+${formatEuro(r.diffMonthly)}/mes · ${formatEuro(r.nextAnnual)}/año · ${formatPercent(r.nextPct)}% de la base</small></div>`}
    </div>
    ${upcoming ? `<div class="paro-result-grid antiguedad-upcoming">${upcoming}</div>` : ''}
  </div>`;
}
function renderAntiguedadTab(container) {
  const state = loadToolsState();
  const ant = state.antiguedad;
  const pendingStart = String(container.querySelector('#ant-start')?.value || '');
  const pendingRecognized = String(container.querySelector('#ant-recognized')?.value || '');
  if ((pendingStart && pendingStart !== ant.startDate)
      || (pendingRecognized && pendingRecognized !== ant.recognizedDate)) {
    if (pendingStart) ant.startDate = pendingStart;
    if (pendingRecognized) ant.recognizedDate = pendingRecognized;
    saveToolsState(state);
  }
  if (!(Number(ant.baseMonthly) > 0) && typeof computeSalaryMetrics === 'function') {
    ant.baseMonthly = round2(Math.max(0, computeSalaryMetrics(financeState).totalBruto || 0));
  }
  container.innerHTML = `${buildSimulatorInnerTabs('antiguedad')}
    <div class="card flat-section paro-card antiguedad-card">
      <div class="card-header"><div><div class="card-header-title">Antigüedad laboral</div>
      <div class="subtle-meta-text">Próximo salto según tu empresa y convenio</div></div>
      <button class="btn btn-ghost" id="btn-antiguedad-load-salary" type="button" style="min-height:44px">Cargar de Sueldo</button></div>
      <div class="card-body">
        <div class="paro-fields">
          <div class="field-group"><label class="field-label" for="ant-company">Empresa</label>
            <input class="input" id="ant-company" type="text" maxlength="60" value="${esc(ant.company || '')}" placeholder="Ej. Consum"></div>
          <div class="field-group"><label class="field-label" for="ant-agreement">Convenio</label>
            <input class="input" id="ant-agreement" type="text" maxlength="80" value="${esc(ant.agreement || '')}" placeholder="Ej. Convenio de empresa / sector"></div>
          <div class="field-group"><label class="field-label" for="ant-start">Fecha de ingreso</label>
            <input class="input" id="ant-start" type="date" value="${esc(ant.startDate || '')}"></div>
          <div class="field-group"><label class="field-label" for="ant-recognized">Antigüedad reconocida desde (opcional)</label>
            <input class="input" id="ant-recognized" type="date" value="${esc(ant.recognizedDate || '')}">
            <small class="paro-hint">Si te reconocen antigüedad de otra empresa o contrato anterior, poné esa fecha; si no, dejala vacía.</small></div>
          <div class="field-group"><label class="field-label" for="ant-every">Salto cada (años)</label>
            <input class="input" id="ant-every" type="number" min="1" max="20" step="1" inputmode="numeric" value="${ant.everyYears || 3}">
            <div class="rent-percent-presets" aria-label="Atajos de tramo">
              <button type="button" class="choice-pill" data-ant-every="1">Cada año</button>
              <button type="button" class="choice-pill" data-ant-every="3">Trienios</button>
              <button type="button" class="choice-pill" data-ant-every="4">Cuatrienios</button>
              <button type="button" class="choice-pill" data-ant-every="5">Quinquenios</button>
            </div></div>
          <div class="field-group"><label class="field-label" for="ant-mode">Tipo de incremento por tramo</label>
            <select class="input" id="ant-mode">
              <option value="percent" ${ant.mode !== 'euro' ? 'selected' : ''}>% sobre la base</option>
              <option value="euro" ${ant.mode === 'euro' ? 'selected' : ''}>€ fijos al mes</option>
            </select></div>
          <div class="field-group"><label class="field-label" for="ant-amount" id="ant-amount-label">${ant.mode === 'euro' ? 'Importe por tramo (€/mes)' : 'Porcentaje por tramo (%)'}</label>
            <input class="input" id="ant-amount" type="number" min="0" step="0.01" inputmode="decimal" value="${ant.amount || 0}"></div>
          <div class="field-group"><label class="field-label" for="ant-max">Tope de tramos (0 = sin tope)</label>
            <input class="input" id="ant-max" type="number" min="0" max="50" step="1" inputmode="numeric" value="${ant.maxSteps || 0}"></div>
          <div class="field-group"><label class="field-label" for="ant-base">Base salarial mensual (€)</label>
            <input class="input" id="ant-base" type="number" min="0" step="0.01" inputmode="decimal" value="${ant.baseMonthly || ''}">
            <small class="paro-hint">La base sobre la que tu convenio calcula el % (suele ser el salario base, no todo el bruto).</small></div>
          <div class="field-group"><label class="field-label" for="ant-effective">El salto se cobra desde</label>
            <select class="input" id="ant-effective">
              <option value="anniversary" ${ant.effective === 'anniversary' || !ant.effective ? 'selected' : ''}>El aniversario</option>
              <option value="nextMonth" ${ant.effective === 'nextMonth' ? 'selected' : ''}>El mes siguiente</option>
              <option value="nextJanuary" ${ant.effective === 'nextJanuary' ? 'selected' : ''}>El 1 de enero siguiente</option>
            </select></div>
        </div>
        <div id="antiguedad-results">${buildAntiguedadResultsHtml(ant)}</div>
        <p class="subs-note">Cada empresa y convenio regula la antigüedad distinto: hay convenios sin complemento, otros con trienios o quinquenios en % o en €, con topes y fechas de efecto propias. Configurá acá la regla de tu convenio y la app calcula tu antigüedad, el próximo salto y el importe estimado. No cambia tu sueldo ni tus totales; si tu convenio absorbe o compensa el complemento con otros conceptos, el efecto real puede ser menor.</p>
      </div>
    </div>`;
  bindSimulatorInnerTabs();
  const refresh = event => {
    const s = loadToolsState();
    s.antiguedad = {
      company: String(document.getElementById('ant-company')?.value || '').slice(0, 60),
      agreement: String(document.getElementById('ant-agreement')?.value || '').slice(0, 80),
      startDate: resolveSimDateValue('ant-start', s.antiguedad.startDate, event),
      recognizedDate: resolveSimDateValue('ant-recognized', s.antiguedad.recognizedDate, event),
      everyYears: Math.min(20, Math.max(1, Math.floor(parseNum(document.getElementById('ant-every')?.value)) || 3)),
      mode: document.getElementById('ant-mode')?.value === 'euro' ? 'euro' : 'percent',
      amount: Math.max(0, parseNum(document.getElementById('ant-amount')?.value)),
      maxSteps: Math.min(50, Math.max(0, Math.floor(parseNum(document.getElementById('ant-max')?.value)))),
      baseMonthly: round2(Math.max(0, parseNum(document.getElementById('ant-base')?.value))),
      effective: ['nextMonth','nextJanuary'].includes(document.getElementById('ant-effective')?.value)
        ? document.getElementById('ant-effective').value : 'anniversary'
    };
    saveToolsState(s);
    restoreSimDateValue('ant-start', s.antiguedad.startDate, event);
    restoreSimDateValue('ant-recognized', s.antiguedad.recognizedDate, event);
    const label = document.getElementById('ant-amount-label');
    if (label) label.textContent = s.antiguedad.mode === 'euro' ? 'Importe por tramo (€/mes)' : 'Porcentaje por tramo (%)';
    const box = document.getElementById('antiguedad-results');
    if (box) box.innerHTML = buildAntiguedadResultsHtml(s.antiguedad);
  };
  ['ant-company','ant-agreement','ant-every','ant-mode','ant-amount','ant-max','ant-base','ant-effective'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.oninput = refresh; el.onchange = refresh; }
  });
  // v240: igual que Jubilación: guardar al recibir la fecha completa
  // y nunca pisarla con un vacío transitorio o de un input recreado.
  ['ant-start','ant-recognized'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.oninput = refresh; el.onchange = refresh; el.onblur = refresh; }
  });
  container.querySelectorAll('[data-ant-every]').forEach(btn => {
    btn.onclick = () => {
      const input = document.getElementById('ant-every');
      if (input) input.value = btn.dataset.antEvery;
      refresh();
    };
  });
  const loadBtn = document.getElementById('btn-antiguedad-load-salary');
  if (loadBtn) loadBtn.onclick = () => {
    const gross = computeSalaryMetrics(financeState).totalBruto;
    const input = document.getElementById('ant-base');
    if (input && gross > 0) { input.value = round2(gross); refresh(); }
    else showToast('No hay un bruto cargado en Sueldo');
  };
}
