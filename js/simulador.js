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
                <div class="sim-bd-ed-foot">
                  <span class="sim-bd-editor-sub tabular" data-sim-ed-sub="${side}:${esc(it.id)}">${formatEuro(monthlyVal)}/mes · ${formatEuro(ann)}/año</span>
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
            <div class="sim-baremo-bar">
              <div class="sim-baremo-bar-label">
                <span class="sim-baremo-bar-title">Baremo general (${isCur ? 'actual' : 'oferta'})</span>
                <span class="sim-baremo-bar-hint tabular" data-sim-ctx-hint="${side}">Anticipo: ${formatEuro(ctx.anticipo)}/m · Compl.: ${formatEuro(ctx.complementos)}/m</span>
              </div>
              <input class="input tabular sim-baremo-bar-input" type="number" step="any" min="0" value="${sideBaremo > 0 ? sideBaremo : ''}" placeholder="0" data-sim-baremo-general="${side}" aria-label="Baremo general ${isCur ? 'actual' : 'de la oferta'}" />
            </div>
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

  let insightHtml = '';
  if (diffAnnualGross > 0) {
    const retainedPct = clamp(round2((diffAnnualNet / diffAnnualGross) * 100), 0, 100);
    insightHtml = `De cada <strong>+100 €</strong> brutos extra, te quedarían aproximadamente <strong>${formatEuro(retainedPct)}</strong> netos tras Seguridad Social e IRPF.`;
  } else if (diffAnnualGross < 0) {
    const netDropPct = cur.totalGross > 0 ? clamp(round2((Math.abs(diffAnnualNet) / Math.abs(diffAnnualGross)) * 100), 0, 100) : 0;
    insightHtml = `Aunque el bruto baja <strong>${formatEuro(Math.abs(diffAnnualGross))}</strong> al año, tu neto solo baja <strong>${formatEuro(Math.abs(diffAnnualNet))}</strong> (${formatPercent(netDropPct)}% del recorte) por el ajuste fiscal.`;
  } else {
    insightHtml = `Introduce tu bruto anual actual y el de la oferta (o desglósalo en fijo y variables) para ver cuánto cambiaría tu sueldo neto real.`;
  }

  const pctBadge = cur.annualNet > 0 && (isGain || isLoss)
    ? ` (${isGain ? '+' : '−'}${formatPercent(Math.abs(diffPctNet))}% neto)`
    : '';

  const simHelpHtml = `
    <p class="help-modal-text">${insightHtml}</p>
    <p class="help-modal-text">Estimación orientativa usando la tabla IRPF ${taxRules.taxYear} configurada en Nóminas (sin deducciones personales/autonómicas específicas ni tope máximo de cotización SS).</p>
  `;

  return `
    <div class="ledger-card primary-surface mobile-collapsible ${isMobileLedgerOpen('sim') ? 'is-open' : ''}">
      ${renderMobileLedgerToggle('sim', 'Comparativa Neta Real', `${diffSign}${formatEuro(Math.abs(diffMonthly12))}`, 'Diferencia mensual · ver tabla')}
      <div class="ledger-collapsible-body">
        <div class="ledger-header">
          <div class="ledger-title">Comparativa Neta Real</div>
          <div style="display:flex;align-items:center;gap:0.25rem">
            ${typeof renderHelpQBtn === 'function' ? renderHelpQBtn('Comparativa Neta Real', simHelpHtml, 'is-on-dark') : ''}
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
            <div class="sim-compare-bar-label"><span>Bruto anual</span><strong class="tabular">${formatEuro(cur.totalGross)} · ${formatEuro(off.totalGross)}</strong></div>
            <div class="sim-compare-bar-row"><span>Actual</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-current" style="width:${grossCurrentBar}%"></span></div></div>
            <div class="sim-compare-bar-row"><span>Oferta</span><div class="sim-compare-bar-track"><span class="sim-compare-bar-fill is-offer" style="width:${grossOfferBar}%"></span></div></div>
          </div>
          <div class="sim-compare-bar-group">
            <div class="sim-compare-bar-label"><span>Neto mensual (12 meses)</span><strong class="tabular">${formatEuro(cur.monthlyNetProrated12)} · ${formatEuro(off.monthlyNetProrated12)}</strong></div>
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
            ${(simulatorState.currentBaremoGeneral > 0 || simulatorState.offerBaremoGeneral > 0) ? `
            <tr style="font-size:0.72rem;opacity:0.86">
              <td>↳ Baremo general</td>
              <td>${simulatorState.currentBaremoGeneral > 0 ? esc(formatBaremo(simulatorState.currentBaremoGeneral)) : '—'}</td>
              <td>${simulatorState.offerBaremoGeneral > 0 ? esc(formatBaremo(simulatorState.offerBaremoGeneral)) : '—'}${simulatorState.currentBaremoGeneral > 0 && simulatorState.offerBaremoGeneral > 0 && simulatorState.offerBaremoGeneral !== simulatorState.currentBaremoGeneral ? ` (${simulatorState.offerBaremoGeneral > simulatorState.currentBaremoGeneral ? '+' : ''}${formatPercent(round2(((simulatorState.offerBaremoGeneral - simulatorState.currentBaremoGeneral) / simulatorState.currentBaremoGeneral) * 100))}%)` : ''}</td>
            </tr>
            ` : ''}
            <tr>
              <td>Seguridad Social</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(cur.annualSs)}</td>
              <td style="color:var(--rose-vibrant)">− ${formatEuro(off.annualSs)}</td>
            </tr>
            <tr>
              <td>IRPF anual (${taxRules.taxYear})</td>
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
            <tr>
              <td>Neto por paga (${cur.periods} vs ${off.periods})</td>
              <td>${formatEuro(cur.monthlyNetByPay)}</td>
              <td>${formatEuro(off.monthlyNetByPay)}</td>
            </tr>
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
      `Comparativa salarial (${taxRules.taxYear}):`,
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
  const baremoDeltaPct = simulatorState.currentBaremoGeneral > 0 && simulatorState.offerBaremoGeneral > 0
    ? round2(((simulatorState.offerBaremoGeneral - simulatorState.currentBaremoGeneral) / simulatorState.currentBaremoGeneral) * 100)
    : '';

  container.innerHTML = `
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
                <label class="field-label" for="sim-cur-gross">Bruto anual actual (€)</label>
                ${curHasBd ? `
                  <button class="sim-breakdown-pill-btn is-muted" type="button" data-sim-disable-bd="cur" title="Volver a introducir un único bruto manual">Importe único</button>
                ` : `
                  <button class="sim-breakdown-pill-btn" type="button" data-sim-enable-bd="cur">${simulatorState.currentItems.length > 0 ? `Usar desglose (${simulatorState.currentItems.length})` : 'Desglosar en ítems'}</button>
                `}
              </div>
              <input class="input tabular ${curHasBd ? 'is-computed' : ''}" id="sim-cur-gross" type="number" step="100" min="0" value="${simulatorState.currentGrossAnnual}" ${curHasBd ? 'readonly' : ''} />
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
              <div class="sim-preset-row">
                <button class="sim-preset-chip" type="button" data-sim-preset="pct:5">+5%</button>
                <button class="sim-preset-chip" type="button" data-sim-preset="pct:10">+10%</button>
                <button class="sim-preset-chip" type="button" data-sim-preset="pct:15">+15%</button>
                <button class="sim-preset-chip" type="button" data-sim-preset="pct:20">+20%</button>
                <button class="sim-preset-chip" type="button" data-sim-preset="add:3000">+3.000 €/año</button>
                <button class="sim-preset-chip" type="button" data-sim-preset="add:5000">+5.000 €/año</button>
              </div>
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
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <span style="font-size:0.75rem;font-weight:700;color:var(--primary)">Suba de baremo</span>
                  <div class="sim-bd-quick-chips">
                    <button type="button" class="sim-bd-quick-chip" data-sim-baremo-preset="2">+2%</button>
                    <button type="button" class="sim-bd-quick-chip" data-sim-baremo-preset="3">+3%</button>
                    <button type="button" class="sim-bd-quick-chip" data-sim-baremo-preset="4">+4%</button>
                    <button type="button" class="sim-bd-quick-chip" data-sim-baremo-preset="5">+5%</button>
                  </div>
                </div>
                <div class="sim-baremo-offer-row">
                  <div class="sim-baremo-field">
                    <label for="sim-baremo-cur-quick">Baremo actual</label>
                    <input class="input tabular" id="sim-baremo-cur-quick" type="number" step="any" min="0" value="${simulatorState.currentBaremoGeneral > 0 ? simulatorState.currentBaremoGeneral : ''}" placeholder="Ej. 1250" />
                  </div>
                  <div class="sim-baremo-field">
                    <label for="sim-baremo-off-quick">Baremo oferta</label>
                    <input class="input tabular" id="sim-baremo-off-quick" type="number" step="any" min="0" value="${simulatorState.offerBaremoGeneral > 0 ? simulatorState.offerBaremoGeneral : ''}" placeholder="Ej. 1300" />
                  </div>
                  <div class="sim-baremo-field" style="flex:0 1 92px;min-width:78px">
                    <label for="sim-baremo-raise-pct">Suba (%)</label>
                    <input class="input tabular" id="sim-baremo-raise-pct" type="number" step="0.1" min="-90" max="500" value="${baremoDeltaPct !== '' ? baremoDeltaPct : ''}" placeholder="Ej. 4" />
                  </div>
                  <button class="btn btn-tonal" id="btn-sim-apply-baremo" type="button" style="min-height:40px;padding:0.35rem 0.78rem;font-size:0.78rem;align-self:flex-end">Aplicar baremo</button>
                </div>
                <label class="sim-baremo-scale-check">
                  <input type="checkbox" id="sim-baremo-scale-base" ${simulatorState.offerScaleBaseWithBaremo !== false ? 'checked' : ''} />
                  <span>Escalar anticipo y fijos por la suba del baremo y recalcular fórmulas</span>
                </label>
              </div>
            </div>

            <div class="field-group">
              <div class="sim-gross-head">
                <label class="field-label" for="sim-off-gross">Bruto anual oferta (€)</label>
                ${offHasBd ? `
                  <button class="sim-breakdown-pill-btn is-muted" type="button" data-sim-disable-bd="off" title="Volver a introducir un único bruto manual">Importe único</button>
                ` : `
                  <button class="sim-breakdown-pill-btn" type="button" data-sim-enable-bd="off">${simulatorState.offerItems.length > 0 ? `Usar desglose (${simulatorState.offerItems.length})` : 'Desglosar en ítems'}</button>
                `}
              </div>
              <input class="input tabular ${offHasBd ? 'is-computed' : ''}" id="sim-off-gross" type="number" step="100" min="0" value="${simulatorState.offerGrossAnnual}" ${offHasBd ? 'readonly' : ''} />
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
    const ctxHint = document.querySelector(`[data-sim-ctx-hint="${side}"]`);
    if (ctxHint) ctxHint.textContent = `Anticipo: ${formatEuro(ctx.anticipo)}/m · Compl.: ${formatEuro(ctx.complementos)}/m`;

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
      const edSubEl = document.querySelector(`[data-sim-ed-sub="${key}"]`);
      if (edSubEl) edSubEl.textContent = `${formatEuro(itemMonthly)}/mes · ${formatEuro(itemAnnual)}/año`;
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

  document.querySelectorAll('[data-sim-baremo-general]').forEach(inp => {
    inp.oninput = e => {
      const side = inp.dataset.simBaremoGeneral === 'off' ? 'off' : 'cur';
      const val = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      if (side === 'cur') {
        simulatorState.currentBaremoGeneral = val;
        const q = document.getElementById('sim-baremo-cur-quick');
        if (q && document.activeElement !== q) q.value = val > 0 ? String(val) : '';
      } else {
        simulatorState.offerBaremoGeneral = val;
        const q = document.getElementById('sim-baremo-off-quick');
        if (q && document.activeElement !== q) q.value = val > 0 ? String(val) : '';
      }
      const pctQuick = document.getElementById('sim-baremo-raise-pct');
      if (pctQuick && document.activeElement !== pctQuick) {
        pctQuick.value = (simulatorState.currentBaremoGeneral > 0 && simulatorState.offerBaremoGeneral > 0)
          ? String(round2(((simulatorState.offerBaremoGeneral - simulatorState.currentBaremoGeneral) / simulatorState.currentBaremoGeneral) * 100))
          : '';
      }
      syncSideBreakdownLive(side);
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
  const baremoPctQuickEl = document.getElementById('sim-baremo-raise-pct');
  const baremoScaleCheckEl = document.getElementById('sim-baremo-scale-base');

  if (baremoScaleCheckEl) {
    baremoScaleCheckEl.onchange = () => {
      simulatorState.offerScaleBaseWithBaremo = Boolean(baremoScaleCheckEl.checked);
      saveSimulatorState();
    };
  }
  if (baremoCurQuickEl) {
    baremoCurQuickEl.oninput = e => {
      const val = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      simulatorState.currentBaremoGeneral = val;
      const inner = document.querySelector('[data-sim-baremo-general="cur"]');
      if (inner && document.activeElement !== inner) inner.value = val > 0 ? String(val) : '';
      if (baremoPctQuickEl && document.activeElement !== baremoPctQuickEl) {
        baremoPctQuickEl.value = (val > 0 && simulatorState.offerBaremoGeneral > 0)
          ? String(round2(((simulatorState.offerBaremoGeneral - val) / val) * 100))
          : '';
      }
      if (simulatorState.currentUseBreakdown) syncSideBreakdownLive('cur');
      else { saveSimulatorState(); refreshSimulatorLiveTotals(); }
    };
  }
  if (baremoOffQuickEl) {
    baremoOffQuickEl.oninput = e => {
      const val = clamp(round4(parseNum(e.target.value)), 0, 1e6);
      simulatorState.offerBaremoGeneral = val;
      const inner = document.querySelector('[data-sim-baremo-general="off"]');
      if (inner && document.activeElement !== inner) inner.value = val > 0 ? String(val) : '';
      if (baremoPctQuickEl && document.activeElement !== baremoPctQuickEl) {
        baremoPctQuickEl.value = (simulatorState.currentBaremoGeneral > 0 && val > 0)
          ? String(round2(((val - simulatorState.currentBaremoGeneral) / simulatorState.currentBaremoGeneral) * 100))
          : '';
      }
      if (simulatorState.offerUseBreakdown) syncSideBreakdownLive('off');
      else { saveSimulatorState(); refreshSimulatorLiveTotals(); }
    };
  }
  if (baremoPctQuickEl) {
    baremoPctQuickEl.oninput = e => {
      const raw = String(e.target.value || '').trim();
      if (raw === '' || raw === '-' || raw === '+') return;
      const curB = simulatorState.currentBaremoGeneral;
      if (curB <= 0) return;
      const pct = clamp(parseNum(raw), -90, 500);
      const targetB = round4(Math.max(0, curB * (1 + pct / 100)));
      simulatorState.offerBaremoGeneral = targetB;
      if (baremoOffQuickEl && document.activeElement !== baremoOffQuickEl) baremoOffQuickEl.value = String(targetB);
      const inner = document.querySelector('[data-sim-baremo-general="off"]');
      if (inner && document.activeElement !== inner) inner.value = String(targetB);
      saveSimulatorState();
    };
  }
  const applyBaremoBtn = document.getElementById('btn-sim-apply-baremo');
  if (applyBaremoBtn) {
    applyBaremoBtn.onclick = () => {
      const targetVal = baremoOffQuickEl ? baremoOffQuickEl.value : simulatorState.offerBaremoGeneral;
      applyOfferBaremoRaise(targetVal, true);
    };
  }
  document.querySelectorAll('[data-sim-baremo-preset]').forEach(btn => {
    btn.onclick = () => {
      const pct = Number(btn.dataset.simBaremoPreset) || 0;
      if (simulatorState.currentBaremoGeneral <= 0) {
        showToast('Introduce primero el Baremo actual para aplicar una suba %');
        document.getElementById('sim-baremo-cur-quick')?.focus();
        return;
      }
      const targetB = round4(simulatorState.currentBaremoGeneral * (1 + pct / 100));
      applyOfferBaremoRaise(targetB, true);
    };
  });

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

  document.querySelectorAll('[data-sim-preset]').forEach(btn => {
    btn.onclick = () => {
      const [kind, valStr] = btn.dataset.simPreset.split(':');
      const val = Number(valStr) || 0;
      if (kind === 'pct') {
        applyOfferPercentRaise(val, { expandBreakdown: true, notifyIfMissingBase: true });
        return;
      }
      const hasCurBd = simulatorState.currentUseBreakdown && simulatorState.currentItems.length > 0;
      const base = simulatorState.currentGrossAnnual > 0 ? simulatorState.currentGrossAnnual : simulatorState.offerGrossAnnual;
      if (!hasCurBd && base <= 0) {
        showToast('Introduce primero tu bruto anual actual');
        document.getElementById('sim-cur-gross')?.focus();
        return;
      }
      if (hasCurBd) {
        const curCtx = resolveSimulatorSideContext(simulatorState.currentItems, simulatorState.currentBaremoGeneral);
        const targetBaremo = simulatorState.offerBaremoGeneral > 0
          ? simulatorState.offerBaremoGeneral
          : simulatorState.currentBaremoGeneral;
        const cloned = simulatorState.currentItems.map(it => defaultSimulatorItem({ ...it, id: uid('simi') }));
        const antItem = cloned.find((_, idx) => curCtx.anticipoIds.has(simulatorState.currentItems[idx]?.id));
        if (antItem && antItem.mode === 'monthly') {
          const p = antItem.periods === 14 ? 14 : 12;
          antItem.amount = round2(antItem.amount + val / p);
        } else if (antItem && antItem.mode === 'annual') {
          antItem.amount = round2(antItem.amount + val);
        } else {
          cloned.push(defaultSimulatorItem({ name: 'Subida oferta', kind: 'fixed', mode: 'annual', amount: val }));
        }
        simulatorState.offerItems = cloned;
        simulatorState.offerBaremoGeneral = targetBaremo;
        simulatorState.offerPeriods = simulatorState.currentPeriods;
        simulatorState.offerUseBreakdown = true;
        uiPrefs.simOffBreakdownExpanded = true;
        simulatorState.offerGrossAnnual = computeSimulatorBreakdownTotals(cloned, targetBaremo).total;
        editingSimItemKey = null;
        saveUiPrefs();
      } else {
        simulatorState.offerUseBreakdown = false;
        simulatorState.offerGrossAnnual = round2(base + val);
      }
      saveSimulatorState();
      renderSimulatorTab();
    };
  });
}

