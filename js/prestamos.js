// =========================================================
// TAB 6: PRÉSTAMOS (SIMULADOR, COMPARADOR & AMORTIZACIÓN)
// =========================================================
function defaultLoanOffer(overrides = {}) {
  return {
    amount: 0,
    termMonths: 12,
    tinPct: 0,
    feeType: 'pct',
    feeValue: 0,
    ...overrides
  };
}

function formatLoanRawNum(val, allowEmptyZero = true) {
  const n = Number(val);
  if (!Number.isFinite(n) || (allowEmptyZero && n === 0)) return '';
  return String(n);
}

function getOfferRaw(slot) {
  const key = slot === 'B' ? 'rawB' : 'rawA';
  if (!loanDraftState[key]) {
    const o = slot === 'B' ? loanDraftState.offerB : loanDraftState.offerA;
    loanDraftState[key] = {
      amount: formatLoanRawNum(o.amount, true),
      termMonths: String(o.termMonths || 12),
      tinPct: formatLoanRawNum(o.tinPct, true),
      feeValue: formatLoanRawNum(o.feeValue, true)
    };
  }
  return loanDraftState[key];
}

function validateLoanOfferInputs(slot) {
  const offer = slot === 'B' ? loanDraftState.offerB : loanDraftState.offerA;
  const raw = getOfferRaw(slot);
  const errors = {};
  const parseStrict = str => {
    const trimmed = String(str ?? '').trim();
    if (trimmed === '') return { empty: true, num: 0 };
    const cleaned = trimmed.replace(',', '.');
    if (!/^-?\d*(\.\d+)?$/.test(cleaned) || cleaned === '-' || cleaned === '.') {
      return { empty: false, invalid: true, num: NaN };
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? { empty: false, invalid: false, num: n } : { empty: false, invalid: true, num: NaN };
  };

  const pAmt = parseStrict(raw.amount);
  if (pAmt.invalid) errors.amount = 'Introduce un importe válido';
  else if (pAmt.num < 0) errors.amount = 'El importe no puede ser negativo';
  else if (pAmt.num > 10000000) errors.amount = 'Máximo 10.000.000,00 €';

  const pTerm = parseStrict(raw.termMonths);
  if (pTerm.empty || pTerm.invalid) errors.termMonths = 'Introduce un plazo en meses';
  else if (pTerm.num <= 0) errors.termMonths = 'El plazo debe ser al menos 1 mes';
  else if (!Number.isInteger(pTerm.num)) errors.termMonths = 'Usa un número entero de meses';
  else if (pTerm.num > 600) errors.termMonths = 'Máximo 600 meses (50 años)';

  const pTin = parseStrict(raw.tinPct);
  if (pTin.invalid) errors.tinPct = 'Introduce un TIN válido';
  else if (pTin.num < 0) errors.tinPct = 'El TIN no puede ser negativo';
  else if (pTin.num > 100) errors.tinPct = 'El TIN no puede superar el 100 %';

  const pFee = parseStrict(raw.feeValue);
  if (pFee.invalid) errors.feeValue = 'Introduce una comisión válida';
  else if (pFee.num < 0) errors.feeValue = 'La comisión no puede ser negativa';
  else if (offer.feeType === 'pct' && pFee.num > 100) errors.feeValue = 'La comisión en % no puede superar el 100 %';
  else if (offer.feeType === 'eur' && pFee.num > 1000000) errors.feeValue = 'Máximo 1.000.000,00 €';

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    parsed: {
      amount: pAmt.invalid ? 0 : round2(Math.max(0, pAmt.num)),
      termMonths: (!pTerm.empty && !pTerm.invalid && pTerm.num >= 1) ? Math.round(pTerm.num) : 0,
      tinPct: pTin.invalid ? 0 : round2(Math.max(0, pTin.num)),
      feeType: offer.feeType === 'eur' ? 'eur' : 'pct',
      feeValue: pFee.invalid ? 0 : round2(Math.max(0, pFee.num))
    }
  };
}

function computeLoanMetrics(offer) {
  const amount = Number.isFinite(offer.amount) ? Math.max(0, round2(offer.amount)) : 0;
  const termMonths = Number.isInteger(offer.termMonths) && offer.termMonths >= 1 ? Math.min(offer.termMonths, 600) : 0;
  const tinPct = Number.isFinite(offer.tinPct) ? Math.max(0, Math.min(100, offer.tinPct)) : 0;
  const feeType = offer.feeType === 'eur' ? 'eur' : 'pct';
  const feeValue = Number.isFinite(offer.feeValue) ? Math.max(0, offer.feeValue) : 0;
  const feeAmount = feeType === 'pct' ? round2(amount * (Math.min(100, feeValue) / 100)) : round2(feeValue);

  if (amount <= 0 || termMonths <= 0) {
    return {
      hasLoan: false,
      amount,
      termMonths,
      tinPct,
      feeType,
      feeValue,
      feeAmount,
      monthlyQuota: 0,
      totalInterest: 0,
      totalInstallments: 0,
      totalCost: feeAmount,
      taePct: 0,
      taeInvalid: false,
      schedule: []
    };
  }

  const r = (tinPct / 100) / 12;
  let monthlyQuota;
  if (r === 0) {
    monthlyQuota = round2(amount / termMonths);
  } else {
    const factor = Math.pow(1 + r, termMonths);
    monthlyQuota = round2(amount * (r * factor) / (factor - 1));
  }

  const schedule = [];
  let balance = amount;
  let totalInterest = 0;
  let totalPrincipal = 0;
  let totalInstallments = 0;

  for (let m = 1; m <= termMonths; m++) {
    const interest = r === 0 ? 0 : round2(balance * r);
    let principal = m === termMonths ? round2(balance) : round2(monthlyQuota - interest);
    if (principal < 0) principal = 0;
    if (principal > balance) principal = round2(balance);
    const payment = round2(principal + interest);
    balance = Math.max(0, round2(balance - principal));
    totalInterest = round2(totalInterest + interest);
    totalPrincipal = round2(totalPrincipal + principal);
    totalInstallments = round2(totalInstallments + payment);
    schedule.push({ month: m, payment, interest, principal, balance });
  }

  const totalCost = round2(totalInstallments + feeAmount);

  // TAE aproximada (TIR mensual anualizada según importe neto recibido = capital - comisión)
  const netDisbursement = round2(amount - feeAmount);
  let taePct = 0;
  let taeInvalid = false;
  if (netDisbursement <= 0) {
    taePct = null;
    taeInvalid = true;
  } else if (tinPct === 0 && feeAmount === 0) {
    taePct = 0;
  } else {
    const pvAtRate = (i) => {
      if (i <= 0) return totalInstallments;
      let pv = 0;
      for (let m = 0; m < schedule.length; m++) {
        pv += schedule[m].payment / Math.pow(1 + i, m + 1);
      }
      return pv;
    };
    if (pvAtRate(0) <= netDisbursement) {
      taePct = 0;
    } else {
      let low = 0;
      let high = 1.0;
      let guard = 0;
      while (pvAtRate(high) > netDisbursement && high < 100 && guard < 16) {
        high *= 2;
        guard++;
      }
      for (let iter = 0; iter < 55; iter++) {
        const mid = (low + high) / 2;
        if (pvAtRate(mid) > netDisbursement) low = mid;
        else high = mid;
      }
      const monthlyEff = (low + high) / 2;
      const annualEff = (Math.pow(1 + monthlyEff, 12) - 1) * 100;
      taePct = Number.isFinite(annualEff) ? round2(annualEff) : null;
      if (taePct === null) taeInvalid = true;
    }
  }

  return {
    hasLoan: true,
    amount,
    termMonths,
    tinPct,
    feeType,
    feeValue,
    feeAmount,
    monthlyQuota,
    totalInterest,
    totalPrincipal,
    totalInstallments,
    totalCost,
    taePct,
    taeInvalid,
    schedule
  };
}

function buildLoanDtiMarkup(monthlyQuota, hasValidLoan) {
  const sm = computeSalaryMetrics(financeState);
  const netSalary = sm.activeSyncedIncome;
  const modeLabel = financeState.incomeMode === 'solo' ? 'tu sueldo neto' : 'el sueldo neto conjunto';

  if (!hasValidLoan || monthlyQuota <= 0) {
    return `
      <div class="loan-dti-card info">
        <div class="loan-dti-header">
          <svg style="width:16px;height:16px;flex-shrink:0;color:var(--text-muted)" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
          <span>Esfuerzo sobre sueldo neto</span>
        </div>
        <div style="color:var(--text-muted);font-size:0.78rem">
          Introduce un importe válido para ver qué porcentaje de ${netSalary > 0 ? `${modeLabel} (${formatEuro(netSalary)})` : 'tu sueldo neto'} representaría la cuota.
        </div>
      </div>
    `;
  }

  if (netSalary <= 0) {
    return `
      <div class="loan-dti-card info">
        <div class="loan-dti-header">
          <svg style="width:16px;height:16px;flex-shrink:0;color:var(--primary)" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>
          <span>Sin sueldo neto cargado</span>
        </div>
        <div style="color:var(--text-muted);font-size:0.78rem;display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">
          <span>Carga tu sueldo en la pestaña Sueldo para comprobar si la cuota supera el 35 %.</span>
          <button class="btn btn-secondary" type="button" data-loan-jump-salary="1" style="padding:0.28rem 0.65rem;font-size:0.74rem;min-height:36px">Ir a Sueldo</button>
        </div>
      </div>
    `;
  }

  const pct = round2((monthlyQuota / netSalary) * 100);
  const isHigh = pct > 35;
  const barWidth = Math.min(100, Math.max(0, pct));
  const remaining = round2(netSalary - monthlyQuota);
  const barColor = isHigh ? 'var(--rose)' : 'var(--secondary)';

  return `
    <div class="loan-dti-card ${isHigh ? 'warning' : 'healthy'}">
      <div class="loan-dti-header">
        ${isHigh
          ? `<svg style="width:18px;height:18px;flex-shrink:0;color:var(--rose)" viewBox="0 0 24 24" fill="currentColor"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>`
          : `<svg style="width:18px;height:18px;flex-shrink:0;color:var(--secondary)" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`
        }
        <span class="loan-dti-title tabular">
          ${isHigh
            ? `Aviso: ${formatPercent(pct)} % de ${modeLabel} (supera el 35 %)`
            : `Esfuerzo saludable: ${formatPercent(pct)} % de ${modeLabel}`
          }
        </span>
      </div>
      <div class="loan-dti-bar-track" aria-hidden="true">
        <div class="loan-dti-bar-fill" style="width:${barWidth}%;background:${barColor}"></div>
        <div class="loan-dti-bar-mark-35" title="Límite recomendado: 35 %"></div>
      </div>
      <div style="display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;font-size:0.74rem;color:var(--text-muted)">
        <span>Neto: <strong class="tabular" style="color:var(--text-main)">${formatEuro(netSalary)}</strong></span>
        <span>Libre tras cuota: <strong class="tabular" style="color:${remaining >= 0 ? 'var(--secondary)' : 'var(--rose)'}">${formatEuro(remaining)}</strong></span>
      </div>
      ${isHigh ? `<div style="font-size:0.74rem;color:var(--rose);font-weight:600">Se recomienda no destinar más del 35 % del sueldo neto a cuotas de préstamos para proteger tu margen mensual.</div>` : ''}
    </div>
  `;
}

function buildLoanOfferCardMarkup(slot) {
  const isB = slot === 'B';
  const offer = isB ? loanDraftState.offerB : loanDraftState.offerA;
  const raw = getOfferRaw(slot);
  const title = loanDraftState.isComparing ? (isB ? 'Oferta B' : 'Oferta A') : 'Datos del préstamo';
  const amtChips = [3000, 5000, 10000, 15000, 20000, 30000];
  const termChips = [12, 24, 36, 48, 60, 84];

  return `
    <div class="loan-offer-card" id="loan-card-${slot}">
      <div class="loan-card-head">
        <div class="loan-card-title">
          <span>${title}</span>
          <span id="loan-badge-${slot}"></span>
        </div>
        ${isB ? `
          <button class="btn btn-secondary" type="button" id="btn-loan-copy-a-to-b" style="padding:0.3rem 0.65rem;font-size:0.74rem;min-height:36px">
            Copiar de A
          </button>
        ` : ''}
      </div>

      <div class="loan-inputs-grid">
        <div class="field-group">
          <label class="field-label" for="loan-${slot}-amount">Importe a pedir (€)</label>
          <input class="input tabular" id="loan-${slot}-amount" type="text" inputmode="decimal" placeholder="Ej. 10000" value="${esc(raw.amount)}" data-loan-slot="${slot}" data-loan-field="amount" />
          <div class="loan-field-error hidden" id="loan-err-${slot}-amount"></div>
          <div class="loan-quick-chips">
            ${amtChips.map(v => `<button type="button" class="loan-quick-chip ${offer.amount === v ? 'active' : ''}" data-loan-chip-slot="${slot}" data-loan-chip-field="amount" data-loan-chip-val="${v}">${(v / 1000)}k €</button>`).join('')}
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="loan-${slot}-term">Plazo (meses)</label>
          <input class="input tabular" id="loan-${slot}-term" type="text" inputmode="numeric" placeholder="Ej. 48" value="${esc(raw.termMonths)}" data-loan-slot="${slot}" data-loan-field="termMonths" />
          <div class="loan-field-error hidden" id="loan-err-${slot}-termMonths"></div>
          <div class="loan-quick-chips">
            ${termChips.map(m => `<button type="button" class="loan-quick-chip ${offer.termMonths === m ? 'active' : ''}" data-loan-chip-slot="${slot}" data-loan-chip-field="termMonths" data-loan-chip-val="${m}">${m} m</button>`).join('')}
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="loan-${slot}-tin">TIN anual (%)</label>
          <input class="input tabular" id="loan-${slot}-tin" type="text" inputmode="decimal" placeholder="Ej. 6,50" value="${esc(raw.tinPct)}" data-loan-slot="${slot}" data-loan-field="tinPct" />
          <div class="loan-field-error hidden" id="loan-err-${slot}-tinPct"></div>
        </div>

        <div class="field-group">
          <label class="field-label" for="loan-${slot}-fee">Comisión de apertura (opcional)</label>
          <div class="loan-fee-input-row">
            <input class="input tabular" id="loan-${slot}-fee" type="text" inputmode="decimal" placeholder="0" value="${esc(raw.feeValue)}" data-loan-slot="${slot}" data-loan-field="feeValue" style="flex:1;min-width:0" />
            <div class="loan-fee-unit-toggle" role="group" aria-label="Unidad de comisión de apertura">
              <button type="button" class="loan-fee-unit-btn ${offer.feeType === 'pct' ? 'active' : ''}" data-loan-fee-type="${slot}" data-fee-unit="pct">%</button>
              <button type="button" class="loan-fee-unit-btn ${offer.feeType === 'eur' ? 'active' : ''}" data-loan-fee-type="${slot}" data-fee-unit="eur">€</button>
            </div>
          </div>
          <div class="loan-field-error hidden" id="loan-err-${slot}-feeValue"></div>
        </div>
      </div>

      <div class="loan-kpi-grid" id="loan-kpis-${slot}"></div>
      <div id="loan-dti-${slot}"></div>
    </div>
  `;
}

function renderLoanResultsForSlot(slot, validation, metrics) {
  const cardEl = document.getElementById(`loan-card-${slot}`);
  if (!cardEl) return;

  // Inline field errors
  ['amount', 'termMonths', 'tinPct', 'feeValue'].forEach(f => {
    const errEl = document.getElementById(`loan-err-${slot}-${f}`);
    const inputMap = { amount: 'amount', termMonths: 'term', tinPct: 'tin', feeValue: 'fee' };
    const inputEl = document.getElementById(`loan-${slot}-${inputMap[f]}`);
    const msg = validation.errors[f] || '';
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.toggle('hidden', !msg);
    }
    if (inputEl) {
      inputEl.classList.toggle('is-invalid', Boolean(msg));
    }
  });

  // Quick chip active states
  cardEl.querySelectorAll('[data-loan-chip-field="amount"]').forEach(btn => {
    btn.classList.toggle('active', validation.valid && metrics.amount === Number(btn.dataset.loanChipVal));
  });
  cardEl.querySelectorAll('[data-loan-chip-field="termMonths"]').forEach(btn => {
    btn.classList.toggle('active', validation.valid && metrics.termMonths === Number(btn.dataset.loanChipVal));
  });

  const kpiHost = document.getElementById(`loan-kpis-${slot}`);
  if (kpiHost) {
    const ok = validation.valid && metrics.hasLoan;
    const taeText = !validation.valid
      ? '—'
      : (!metrics.hasLoan
        ? '0,00 %'
        : (metrics.taeInvalid ? 'N/D' : `${formatPercent(metrics.taePct)} %`));
    const feeSub = metrics.feeAmount > 0 ? `Incluye ${formatEuro(metrics.feeAmount)} comisión` : 'Sin comisión de apertura';
    const years = ok ? round2(metrics.termMonths / 12) : 0;
    const termSub = ok ? `${metrics.termMonths} ${metrics.termMonths === 1 ? 'cuota' : 'cuotas'}${metrics.termMonths >= 12 ? ` (${formatPercent(years)} ${years === 1 ? 'año' : 'años'})` : ''}` : 'Introduce importe y plazo';

    kpiHost.innerHTML = `
      <div class="loan-kpi-tile featured">
        <div class="loan-kpi-label">Cuota mensual</div>
        <div class="loan-kpi-val">${validation.valid ? formatEuro(metrics.monthlyQuota) : '—'}</div>
        <div class="loan-kpi-sub">${validation.valid ? termSub : 'Corrige los campos marcados'}</div>
      </div>
      <div class="loan-kpi-tile">
        <div class="loan-kpi-label">Total de intereses</div>
        <div class="loan-kpi-val" style="color:${ok && metrics.totalInterest > 0 ? 'var(--rose)' : 'var(--text-main)'}">${validation.valid ? formatEuro(metrics.totalInterest) : '—'}</div>
        <div class="loan-kpi-sub">TIN ${validation.valid ? formatPercent(metrics.tinPct) : '—'} % anual</div>
      </div>
      <div class="loan-kpi-tile">
        <div class="loan-kpi-label">Coste total</div>
        <div class="loan-kpi-val">${validation.valid ? formatEuro(metrics.totalCost) : '—'}</div>
        <div class="loan-kpi-sub">${validation.valid ? feeSub : 'Capital + intereses + comisión'}</div>
      </div>
      <div class="loan-kpi-tile" style="grid-column:1 / -1">
        <div class="loan-kpi-label">TAE aproximada</div>
        <div class="loan-kpi-val tabular" style="color:var(--primary)">${taeText}</div>
        <div class="loan-kpi-sub">Estimación anualizada con intereses y comisión de apertura</div>
      </div>
    `;
  }

  const dtiHost = document.getElementById(`loan-dti-${slot}`);
  if (dtiHost) {
    dtiHost.innerHTML = buildLoanDtiMarkup(metrics.monthlyQuota, validation.valid && metrics.hasLoan);
    dtiHost.querySelector('[data-loan-jump-salary]')?.addEventListener('click', () => switchTab('SUELDO'));
  }
}

function renderLoanAmortizationSection(valA, metA, valB, metB) {
  const bodyHost = document.getElementById('loan-amort-body');
  const toggleBtn = document.getElementById('btn-loan-toggle-amort');
  const tabsHost = document.getElementById('loan-amort-tabs-host');
  if (!bodyHost || !toggleBtn) return;

  const isComparing = loanDraftState.isComparing;
  if (!isComparing) loanDraftState.activeAmortOffer = 'A';
  const activeSlot = loanDraftState.activeAmortOffer === 'B' && isComparing ? 'B' : 'A';
  const activeVal = activeSlot === 'B' ? valB : valA;
  const activeMet = activeSlot === 'B' ? metB : metA;

  toggleBtn.textContent = loanDraftState.amortExpanded ? 'Ocultar tabla' : 'Desplegar tabla';
  toggleBtn.setAttribute('aria-expanded', loanDraftState.amortExpanded ? 'true' : 'false');

  if (tabsHost) {
    if (isComparing) {
      tabsHost.innerHTML = `
        <div class="loan-amort-tabs" role="group" aria-label="Seleccionar tabla de amortización">
          <button type="button" class="loan-amort-tab-btn ${activeSlot === 'A' ? 'active' : ''}" data-loan-amort-tab="A">Oferta A</button>
          <button type="button" class="loan-amort-tab-btn ${activeSlot === 'B' ? 'active' : ''}" data-loan-amort-tab="B">Oferta B</button>
        </div>
      `;
      tabsHost.querySelectorAll('[data-loan-amort-tab]').forEach(btn => {
        btn.onclick = () => {
          loanDraftState.activeAmortOffer = btn.dataset.loanAmortTab === 'B' ? 'B' : 'A';
          refreshLoansLiveTotals();
        };
      });
    } else {
      tabsHost.innerHTML = '';
    }
  }

  bodyHost.classList.toggle('hidden', !loanDraftState.amortExpanded);
  if (!loanDraftState.amortExpanded) return;

  if (!activeVal.valid) {
    bodyHost.innerHTML = `<div class="empty-box">Corrige los campos inválidos de ${isComparing ? `la Oferta ${activeSlot}` : 'la simulación'} para ver el cuadro de amortización.</div>`;
    return;
  }
  if (!activeMet.hasLoan || activeMet.schedule.length === 0) {
    bodyHost.innerHTML = `<div class="empty-box">Introduce un importe mayor que 0 € para generar la tabla de amortización mes a mes.</div>`;
    return;
  }

  bodyHost.innerHTML = `
    <div style="font-size:0.78rem;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.4rem">
      <span>Sistema francés · <strong>${activeMet.schedule.length} ${activeMet.schedule.length === 1 ? 'mes' : 'meses'}</strong>${isComparing ? ` · Mostrando Oferta ${activeSlot}` : ''}</span>
      <span class="tabular">Capital: <strong>${formatEuro(activeMet.amount)}</strong>${activeMet.feeAmount > 0 ? ` · Comisión inicial: <strong>${formatEuro(activeMet.feeAmount)}</strong>` : ''}</span>
    </div>
    <div class="loan-table-wrap">
      <table class="loan-table">
        <thead>
          <tr>
            <th>Mes</th>
            <th>Cuota</th>
            <th>Intereses</th>
            <th>Capital amort.</th>
            <th>Pendiente</th>
          </tr>
        </thead>
        <tbody>
          ${activeMet.schedule.map(row => `
            <tr>
              <td class="tabular" style="font-weight:700;color:var(--text-muted)">${row.month}</td>
              <td class="tabular" style="font-weight:700">${formatEuro(row.payment)}</td>
              <td class="tabular" style="color:var(--rose)">${formatEuro(row.interest)}</td>
              <td class="tabular" style="color:var(--secondary)">${formatEuro(row.principal)}</td>
              <td class="tabular">${formatEuro(row.balance)}</td>
            </tr>
          `).join('')}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td class="tabular">${formatEuro(activeMet.totalInstallments)}</td>
            <td class="tabular">${formatEuro(activeMet.totalInterest)}</td>
            <td class="tabular">${formatEuro(activeMet.totalPrincipal)}</td>
            <td class="tabular">${formatEuro(0)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

function refreshLoansLiveTotals() {
  const valA = validateLoanOfferInputs('A');
  loanDraftState.offerA = { ...valA.parsed };
  const metA = computeLoanMetrics(loanDraftState.offerA);

  const valB = validateLoanOfferInputs('B');
  loanDraftState.offerB = { ...valB.parsed };
  const metB = computeLoanMetrics(loanDraftState.offerB);

  renderLoanResultsForSlot('A', valA, metA);
  if (loanDraftState.isComparing) {
    renderLoanResultsForSlot('B', valB, metB);
  }

  // Winner highlight & comparison summary
  const cardA = document.getElementById('loan-card-A');
  const cardB = document.getElementById('loan-card-B');
  const badgeA = document.getElementById('loan-badge-A');
  const badgeB = document.getElementById('loan-badge-B');
  const compSummary = document.getElementById('loan-compare-summary-host');

  if (cardA) cardA.classList.remove('is-winner');
  if (cardB) cardB.classList.remove('is-winner');
  if (badgeA) badgeA.innerHTML = '';
  if (badgeB) badgeB.innerHTML = '';

  if (loanDraftState.isComparing && valA.valid && valB.valid && metA.hasLoan && metB.hasLoan) {
    const diff = round2(metB.totalCost - metA.totalCost);
    const diffQuota = round2(metB.monthlyQuota - metA.monthlyQuota);
    const diffInt = round2(metB.totalInterest - metA.totalInterest);
    const diffFee = round2(metB.feeAmount - metA.feeAmount);
    const diffTae = (!metA.taeInvalid && !metB.taeInvalid) ? round2(metB.taePct - metA.taePct) : null;

    if (Math.abs(diff) < 0.01) {
      const tieBadge = `<span class="loan-winner-badge" style="background:var(--bg-subtle);color:var(--text-main);border-color:var(--border)">Empate</span>`;
      if (badgeA) badgeA.innerHTML = tieBadge;
      if (badgeB) badgeB.innerHTML = tieBadge;
    } else if (diff > 0) {
      if (cardA) cardA.classList.add('is-winner');
      if (badgeA) badgeA.innerHTML = `<span class="loan-winner-badge">★ Conviene más · Ahorras ${formatEuro(diff)}</span>`;
      if (badgeB) badgeB.innerHTML = `<span class="loan-cost-diff-pill">+${formatEuro(diff)}</span>`;
    } else {
      const savings = Math.abs(diff);
      if (cardB) cardB.classList.add('is-winner');
      if (badgeB) badgeB.innerHTML = `<span class="loan-winner-badge">★ Conviene más · Ahorras ${formatEuro(savings)}</span>`;
      if (badgeA) badgeA.innerHTML = `<span class="loan-cost-diff-pill">+${formatEuro(savings)}</span>`;
    }

    if (compSummary) {
      const winnerText = Math.abs(diff) < 0.01
        ? 'Ambas ofertas tienen exactamente el mismo coste total.'
        : (diff > 0
          ? `La Oferta A es ${formatEuro(diff)} más barata en coste total que la Oferta B.`
          : `La Oferta B es ${formatEuro(Math.abs(diff))} más barata en coste total que la Oferta A.`);
      compSummary.classList.remove('hidden');
      compSummary.innerHTML = `
        <div class="loan-compare-summary">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">
            <div style="font-size:0.9rem;font-weight:800;color:var(--text-main)">Resumen comparativo (A vs B)</div>
            <div style="font-size:0.78rem;font-weight:700;color:${Math.abs(diff) < 0.01 ? 'var(--text-muted)' : 'var(--secondary)'}">${winnerText}</div>
          </div>
          <div class="loan-compare-summary-grid">
            <div class="loan-compare-metric">
              <div class="loan-compare-metric-label">Diferencia cuota/mes</div>
              <div class="loan-compare-metric-val">${diffQuota === 0 ? formatEuro(0) : (diffQuota > 0 ? `A ahorra ${formatEuro(diffQuota)}` : `B ahorra ${formatEuro(Math.abs(diffQuota))}`)}</div>
            </div>
            <div class="loan-compare-metric">
              <div class="loan-compare-metric-label">Diferencia intereses</div>
              <div class="loan-compare-metric-val">${diffInt === 0 ? formatEuro(0) : (diffInt > 0 ? `A ahorra ${formatEuro(diffInt)}` : `B ahorra ${formatEuro(Math.abs(diffInt))}`)}</div>
            </div>
            <div class="loan-compare-metric">
              <div class="loan-compare-metric-label">Diferencia comisión</div>
              <div class="loan-compare-metric-val">${diffFee === 0 ? formatEuro(0) : (diffFee > 0 ? `A ahorra ${formatEuro(diffFee)}` : `B ahorra ${formatEuro(Math.abs(diffFee))}`)}</div>
            </div>
            <div class="loan-compare-metric">
              <div class="loan-compare-metric-label">Diferencia TAE</div>
              <div class="loan-compare-metric-val">${diffTae === null ? 'N/D' : (Math.abs(diffTae) < 0.01 ? '0,00 pp' : (diffTae > 0 ? `A −${formatPercent(diffTae)} pp` : `B −${formatPercent(Math.abs(diffTae))} pp`))}</div>
            </div>
          </div>
        </div>
      `;
    }
  } else if (compSummary) {
    compSummary.classList.add('hidden');
    compSummary.innerHTML = '';
  }

  renderLoanAmortizationSection(valA, metA, valB, metB);
}

function renderSavedLoanSimulations() {
  const host = document.getElementById('loan-saved-list-host');
  if (!host) return;
  const countEl = document.getElementById('loan-saved-count');
  if (countEl) {
    countEl.textContent = `${loanSimulations.length} ${loanSimulations.length === 1 ? 'guardada' : 'guardadas'}`;
  }

  if (loanSimulations.length === 0) {
    host.innerHTML = `<div class="empty-box">Todavía no has guardado ninguna simulación. Configura un préstamo y pulsa <strong>Guardar simulación</strong> para recuperarlo más adelante.</div>`;
    return;
  }

  host.innerHTML = `
    <div class="loan-saved-list">
      ${loanSimulations.map(sim => {
        const mA = computeLoanMetrics(sim.offerA);
        const mB = sim.isComparing && sim.offerB ? computeLoanMetrics(sim.offerB) : null;
        const dateStr = sim.updatedAtMillis || sim.createdAtMillis
          ? new Date(sim.updatedAtMillis || sim.createdAtMillis).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' })
          : '';
        let metaLine = `A: ${formatEuro(mA.amount)} · ${mA.termMonths} m · ${formatPercent(mA.tinPct)} % TIN → ${formatEuro(mA.monthlyQuota)}/mes (Total: ${formatEuro(mA.totalCost)})`;
        if (mB) {
          const winner = Math.abs(mB.totalCost - mA.totalCost) < 0.01 ? 'Empate' : (mA.totalCost < mB.totalCost ? 'Mejor A' : 'Mejor B');
          metaLine += ` · B: ${formatEuro(mB.amount)} · ${mB.termMonths} m · ${formatPercent(mB.tinPct)} % → ${formatEuro(mB.monthlyQuota)}/mes (${winner})`;
        }
        return `
          <div class="loan-saved-item">
            <div class="loan-saved-info">
              <div class="loan-saved-name">
                <span>${esc(sim.name)}</span>
                ${sim.isComparing ? `<span class="loan-winner-badge" style="font-size:0.68rem;padding:0.12rem 0.5rem">Comparativa A vs B</span>` : ''}
              </div>
              <div class="loan-saved-meta tabular">${esc(metaLine)}${dateStr ? ` · ${esc(dateStr)}` : ''}</div>
            </div>
            <div class="loan-saved-actions">
              <button class="btn btn-secondary" type="button" data-loan-load="${esc(sim.id)}" style="min-height:40px;padding:0.35rem 0.75rem;font-size:0.78rem">Cargar</button>
              ${loansReadOnly() ? '' : `<button class="trash-del-btn" type="button" data-loan-delete="${esc(sim.id)}" aria-label="Eliminar simulación ${esc(sim.name)}" title="Eliminar">
                <svg viewBox="0 0 24 24" fill="currentColor" style="width:18px;height:18px"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
              </button>`}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  host.querySelectorAll('[data-loan-load]').forEach(btn => {
    btn.onclick = () => {
      const sim = loanSimulations.find(s => s.id === btn.dataset.loanLoad);
      if (!sim) return;
      loanDraftState.isComparing = Boolean(sim.isComparing && sim.offerB);
      loanDraftState.offerA = normalizeLoanOffer(sim.offerA);
      loanDraftState.offerB = sim.offerB ? normalizeLoanOffer(sim.offerB) : defaultLoanOffer();
      loanDraftState.rawA = {
        amount: formatLoanRawNum(loanDraftState.offerA.amount, true),
        termMonths: String(loanDraftState.offerA.termMonths),
        tinPct: formatLoanRawNum(loanDraftState.offerA.tinPct, true),
        feeValue: formatLoanRawNum(loanDraftState.offerA.feeValue, true)
      };
      loanDraftState.rawB = {
        amount: formatLoanRawNum(loanDraftState.offerB.amount, true),
        termMonths: String(loanDraftState.offerB.termMonths),
        tinPct: formatLoanRawNum(loanDraftState.offerB.tinPct, true),
        feeValue: formatLoanRawNum(loanDraftState.offerB.feeValue, true)
      };
      renderLoansTab();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast(`Simulación «${sim.name}» cargada`);
    };
  });

  host.querySelectorAll('[data-loan-delete]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.loanDelete;
      const sim = loanSimulations.find(s => s.id === id);
      if (!sim) return;
      showConfirmDialog({
        title: '¿Eliminar simulación?',
        message: `Se eliminará «${sim.name}» de tus simulaciones guardadas.`,
        confirmLabel: 'Eliminar',
        isDestructive: true,
        onConfirm: () => {
          if (loansReadOnly()) { showToast('Solo ver: no puedes eliminar simulaciones compartidas.'); return; }
          loanSimulations = loanSimulations.filter(s => s.id !== id);
          saveLoanSimulations();
          if (cloudState.user) deleteLoanSimulationFromCloud(id);
          renderSavedLoanSimulations();
          showToast(`«${sim.name}» eliminada`);
        }
      });
    };
  });
}

function loansReadOnly() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('loans');
}
function openSaveLoanSimulationModal() {
  if (loansReadOnly()) { showToast('Solo ver: no puedes guardar simulaciones compartidas.'); return; }
  const valA = validateLoanOfferInputs('A');
  const valB = loanDraftState.isComparing ? validateLoanOfferInputs('B') : { valid: true };
  if (!valA.valid || !valB.valid) {
    showToast('Corrige los campos marcados antes de guardar la simulación');
    return;
  }
  if (valA.parsed.amount <= 0) {
    showToast('Introduce un importe mayor que 0 € para guardar la simulación');
    document.getElementById('loan-A-amount')?.focus();
    return;
  }

  const root = document.getElementById('modal-root');
  const mA = computeLoanMetrics(valA.parsed);
  root.innerHTML = `
    <div class="modal-backdrop" id="loan-save-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:440px">
        <div class="modal-title">Guardar simulación</div>
        <div style="font-size:0.8rem;color:var(--text-muted);line-height:1.4">
          ${loanDraftState.isComparing
            ? 'Se guardará la comparativa completa (Oferta A y Oferta B).'
            : `Oferta actual: ${formatEuro(mA.amount)} · ${mA.termMonths} m · ${formatEuro(mA.monthlyQuota)}/mes.`
          }
          ${cloudState.user ? ' Sincronizada con tu cuenta de Google.' : ' Guardada localmente en este dispositivo.'}
        </div>
        <div class="field-group">
          <label class="field-label" for="loan-save-name-input">Nombre de la simulación</label>
          <input class="input" id="loan-save-name-input" type="text" maxlength="100" placeholder="Ej. Coche nuevo, Reforma cocina, Banco vs Financiera" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" id="loan-save-cancel">Cancelar</button>
          <button class="btn btn-primary" type="button" id="loan-save-confirm">Guardar</button>
        </div>
      </div>
    </div>
  `;

  const close = () => { root.innerHTML = ''; };
  document.getElementById('loan-save-cancel').onclick = close;
  document.getElementById('loan-save-backdrop').onclick = e => {
    if (e.target.id === 'loan-save-backdrop') close();
  };

  const doSave = () => {
    if (loansReadOnly()) { showToast('Solo ver: no puedes guardar simulaciones compartidas.'); close(); return; }
    const nameInput = document.getElementById('loan-save-name-input');
    const name = String(nameInput?.value || '').trim().slice(0, 100);
    if (!name) {
      showToast('Escribe un nombre para identificar la simulación');
      nameInput?.focus();
      return;
    }
    const now = Date.now();
    const newSim = normalizeLoanSimulation({
      id: uid('loan'),
      name,
      offerA: { ...valA.parsed },
      offerB: loanDraftState.isComparing ? { ...valB.parsed } : null,
      isComparing: loanDraftState.isComparing,
      createdAtMillis: now,
      updatedAtMillis: now
    });
    if (!newSim) return;
    loanSimulations = [newSim, ...loanSimulations];
    saveLoanSimulations();
    if (cloudState.user) saveLoanSimulationToCloud(newSim);
    close();
    renderSavedLoanSimulations();
    showToast(`Simulación «${name}» guardada`);
  };

  document.getElementById('loan-save-confirm').onclick = doSave;
  document.getElementById('loan-save-name-input')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doSave();
    }
  });
  setTimeout(() => document.getElementById('loan-save-name-input')?.focus(), 40);
}

function renderLoansTab() {
  const container = document.getElementById('tab-prestamos');
  if (!container) return;

  container.innerHTML = `
    <div class="loans-layout">
      <div class="loans-toolbar">
        <div class="loans-toolbar-left">
          <div class="loans-toolbar-title">
            <span>Préstamos</span>
          </div>
        </div>
        <div class="loans-toolbar-actions">
          <button class="btn ${loanDraftState.isComparing ? 'btn-tonal' : 'btn-secondary'}" type="button" id="btn-loan-toggle-compare" style="min-height:38px;padding:0.35rem 0.78rem">
            ${loanDraftState.isComparing ? '1 oferta' : 'Comparar'}
          </button>
          ${loansReadOnly() ? '<span class="subtle-meta-text">Solo ver</span>' : `<button class="btn btn-primary" type="button" id="btn-loan-save-sim" style="min-height:38px;padding:0.35rem 0.85rem">
            Guardar
          </button>`}
          <div class="overflow-menu-wrap">
            <button class="overflow-menu-btn" type="button" data-overflow-toggle aria-expanded="false" aria-label="Opciones de préstamos" title="Más opciones">${DOTS_ICON_SVG}</button>
            <div class="overflow-menu-popover">
              <button class="overflow-menu-item" type="button" id="btn-loan-reset-draft" style="color:var(--rose)">
                <svg class="ico" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"/></svg>
                Limpiar campos
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="loans-compare-grid ${loanDraftState.isComparing ? 'is-comparing' : ''}">
        ${buildLoanOfferCardMarkup('A')}
        ${loanDraftState.isComparing ? buildLoanOfferCardMarkup('B') : ''}
      </div>

      <div id="loan-compare-summary-host" class="hidden"></div>

      <div class="loan-amortization-card">
        <div class="loan-amortization-head">
          <div>
            <div style="font-size:0.96rem;font-weight:800;color:var(--text-main)">Amortización</div>
          </div>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap">
            <div id="loan-amort-tabs-host"></div>
            <button class="btn btn-secondary" type="button" id="btn-loan-toggle-amort" aria-expanded="${loanDraftState.amortExpanded ? 'true' : 'false'}" style="min-height:40px">
              ${loanDraftState.amortExpanded ? 'Ocultar tabla' : 'Desplegar tabla'}
            </button>
          </div>
        </div>
        <div id="loan-amort-body" class="${loanDraftState.amortExpanded ? '' : 'hidden'}"></div>
      </div>

      <div class="loan-saved-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">
          <div>
            <div style="font-size:0.96rem;font-weight:800;color:var(--text-main)">Simulaciones guardadas</div>
          </div>
          <span class="subtle-meta-text" id="loan-saved-count">0 guardadas</span>
        </div>
        <div id="loan-saved-list-host"></div>
      </div>
    </div>
  `;

  // Toolbar handlers
  document.getElementById('btn-loan-toggle-compare').onclick = () => {
    loanDraftState.isComparing = !loanDraftState.isComparing;
    if (loanDraftState.isComparing && loanDraftState.offerB.amount === 0 && loanDraftState.offerA.amount > 0) {
      loanDraftState.offerB = { ...loanDraftState.offerA };
      loanDraftState.rawB = { ...getOfferRaw('A') };
    }
    renderLoansTab();
  };

  const saveSimBtn = document.getElementById('btn-loan-save-sim');
  if (saveSimBtn) saveSimBtn.onclick = openSaveLoanSimulationModal;

  document.getElementById('btn-loan-reset-draft').onclick = () => {
    loanDraftState.offerA = defaultLoanOffer();
    loanDraftState.offerB = defaultLoanOffer();
    loanDraftState.rawA = { amount: '', termMonths: '12', tinPct: '', feeValue: '' };
    loanDraftState.rawB = { amount: '', termMonths: '12', tinPct: '', feeValue: '' };
    renderLoansTab();
    showToast('Campos de préstamo reiniciados');
  };

  const copyBtn = document.getElementById('btn-loan-copy-a-to-b');
  if (copyBtn) {
    copyBtn.onclick = () => {
      loanDraftState.offerB = { ...loanDraftState.offerA };
      loanDraftState.rawB = { ...getOfferRaw('A') };
      renderLoansTab();
      showToast('Oferta A copiada en Oferta B');
    };
  }

  document.getElementById('btn-loan-toggle-amort').onclick = () => {
    loanDraftState.amortExpanded = !loanDraftState.amortExpanded;
    refreshLoansLiveTotals();
  };

  // Inputs binding (live update without losing focus)
  container.querySelectorAll('[data-loan-slot][data-loan-field]').forEach(input => {
    input.addEventListener('input', e => {
      const slot = e.target.dataset.loanSlot;
      const field = e.target.dataset.loanField;
      const raw = getOfferRaw(slot);
      raw[field] = e.target.value;
      refreshLoansLiveTotals();
    });
  });

  // Quick chips
  container.querySelectorAll('[data-loan-chip-slot]').forEach(btn => {
    btn.addEventListener('mousedown', e => e.preventDefault());
    btn.onclick = () => {
      const slot = btn.dataset.loanChipSlot;
      const field = btn.dataset.loanChipField;
      const val = Number(btn.dataset.loanChipVal);
      const raw = getOfferRaw(slot);
      raw[field] = String(val);
      const inputMap = { amount: 'amount', termMonths: 'term' };
      const inputEl = document.getElementById(`loan-${slot}-${inputMap[field]}`);
      if (inputEl) inputEl.value = String(val);
      refreshLoansLiveTotals();
    };
  });

  // Fee unit toggle (% or €)
  container.querySelectorAll('[data-loan-fee-type]').forEach(btn => {
    btn.onclick = () => {
      const slot = btn.dataset.loanFeeType;
      const unit = btn.dataset.feeUnit === 'eur' ? 'eur' : 'pct';
      const offer = slot === 'B' ? loanDraftState.offerB : loanDraftState.offerA;
      offer.feeType = unit;
      const parent = btn.closest('.loan-fee-unit-toggle');
      if (parent) {
        parent.querySelectorAll('[data-loan-fee-type]').forEach(b => {
          b.classList.toggle('active', b.dataset.feeUnit === unit);
        });
      }
      refreshLoansLiveTotals();
    };
  });

  refreshLoansLiveTotals();
  renderSavedLoanSimulations();
}


