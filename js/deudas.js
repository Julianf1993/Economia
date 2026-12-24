// =========================================================
// TAB 5: DEUDAS (MANUAL + AUTO/1-TAP REDUCTION + EDITABLE)
// =========================================================
function getCurrentMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthKeyEs(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return '';
  const [y, m] = ym.split('-').map(Number);
  const label = MONTH_SUGGESTIONS[(m - 1) % 12] || '';
  return `${label} ${y}`;
}

function normalizeSubDebt(raw) {
  const remaining = clamp(round2(Number(raw?.remainingAmount) || 0), 0, 1e7);
  const origRaw = clamp(round2(Number(raw?.originalAmount) || 0), 0, 1e7);
  const original = Math.max(origRaw, remaining);
  const reduction = clamp(round2(Number(raw?.reductionAmount) || 0), 0, 1e7);
  const freq = raw?.frequency === 'monthly' ? 'monthly' : 'manual';
  const payDay = Math.round(clamp(Number(raw?.payDay) || 1, 1, 28));
  const lastApplied = /^\d{4}-\d{2}$/.test(String(raw?.lastAppliedMonth || '')) ? String(raw.lastAppliedMonth) : '';
  const safeId = String(raw?.id || uid('sub')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || `sub_${Date.now()}`;
  return {
    id: safeId,
    name: String(raw?.name || 'Concepto').trim().slice(0, 80) || 'Concepto',
    remainingAmount: remaining,
    originalAmount: original,
    reductionAmount: reduction,
    frequency: freq,
    payDay,
    lastAppliedMonth: lastApplied,
    notes: String(raw?.notes || '').slice(0, 300)
  };
}

function syncParentFromSubDebts(debt) {
  if (!debt || !Array.isArray(debt.subDebts) || debt.subDebts.length === 0) return debt;
  const totalRem = round2(debt.subDebts.reduce((s, x) => s + clamp(x.remainingAmount, 0, 1e7), 0));
  const totalOrig = round2(debt.subDebts.reduce((s, x) => s + Math.max(clamp(x.originalAmount, 0, 1e7), clamp(x.remainingAmount, 0, 1e7)), 0));
  const activeRed = round2(debt.subDebts
    .filter(x => x.remainingAmount > 0.005)
    .reduce((s, x) => s + clamp(x.reductionAmount, 0, 1e7), 0));
  debt.remainingAmount = clamp(totalRem, 0, 1e7);
  debt.originalAmount = clamp(Math.max(totalOrig, totalRem), 0, 1e7);
  debt.reductionAmount = clamp(activeRed, 0, 1e7);
  debt.frequency = debt.subDebts.some(x => x.remainingAmount > 0.005 && x.frequency === 'monthly') ? 'monthly' : 'manual';
  return debt;
}

function normalizeDebt(raw) {
  const subDebts = Array.isArray(raw?.subDebts)
    ? raw.subDebts.slice(0, 40).map(normalizeSubDebt)
    : [];
  const remaining = clamp(round2(Number(raw?.remainingAmount) || 0), 0, 1e7);
  const origRaw = clamp(round2(Number(raw?.originalAmount) || 0), 0, 1e7);
  const original = Math.max(origRaw, remaining);
  const reduction = clamp(round2(Number(raw?.reductionAmount) || 0), 0, 1e7);
  const freq = raw?.frequency === 'monthly' ? 'monthly' : 'manual';
  const payDay = Math.round(clamp(Number(raw?.payDay) || 1, 1, 28));
  const lastApplied = /^\d{4}-\d{2}$/.test(String(raw?.lastAppliedMonth || '')) ? String(raw.lastAppliedMonth) : '';
  const safeId = String(raw?.id || uid('debt')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `debt_${Date.now()}`;
  const debt = {
    id: safeId,
    name: String(raw?.name || 'Deuda').trim().slice(0, 80) || 'Deuda',
    remainingAmount: remaining,
    originalAmount: original,
    reductionAmount: reduction,
    frequency: freq,
    payDay,
    lastAppliedMonth: lastApplied,
    notes: String(raw?.notes || '').slice(0, 500),
    interestRate: (() => {
      const rawRate = raw?.interestRate ?? raw?.interestPercent ?? raw?.apr ?? raw?.tasaInteres ?? raw?.tin ?? raw?.interest;
      const parsed = Number(rawRate);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    })(),
    subDebts,
    createdAtMillis: Number(raw?.createdAtMillis) || Date.now(),
    updatedAtMillis: Number(raw?.updatedAtMillis) || Date.now()
  };
  if (debt.subDebts.length > 0) syncParentFromSubDebts(debt);
  return debt;
}

function computeSubDebtStats(sub) {
  const s = normalizeSubDebt(sub);
  const paid = round2(Math.max(0, s.originalAmount - s.remainingAmount));
  const pct = s.originalAmount > 0 ? clamp(round2((paid / s.originalAmount) * 100), 0, 100) : (s.remainingAmount === 0 ? 100 : 0);
  const isPaid = s.remainingAmount <= 0.005;
  const stepsLeft = (!isPaid && s.reductionAmount > 0) ? Math.ceil(s.remainingAmount / s.reductionAmount) : 0;
  let payoffLabel = '';
  if (isPaid) {
    payoffLabel = 'Cancelada';
  } else if (stepsLeft > 0) {
    if (s.frequency === 'monthly') {
      const target = new Date();
      target.setDate(1);
      target.setMonth(target.getMonth() + stepsLeft);
      const monthName = MONTH_SUGGESTIONS[target.getMonth()] || '';
      payoffLabel = `${stepsLeft} ${stepsLeft === 1 ? 'cuota' : 'cuotas'} · ${monthName} ${target.getFullYear()}`;
    } else {
      payoffLabel = `${stepsLeft} ${stepsLeft === 1 ? 'descuento' : 'descuentos'}`;
    }
  } else {
    payoffLabel = 'Sin reducción definida';
  }
  return { paid, pct, isPaid, stepsLeft, payoffLabel };
}

function buildDebtNextInstallmentPillHtml(payDay, amount = 0) {
  const safeDay = Math.round(clamp(Number(payDay) || 1, 1, 28));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let due = new Date(now.getFullYear(), now.getMonth(), safeDay);
  if (due < today) due = new Date(now.getFullYear(), now.getMonth() + 1, safeDay);
  const label = due.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  const daysUntil = Math.max(0, Math.round((due.getTime() - today.getTime()) / 86400000));
  const countdownLabel = daysUntil === 0 ? 'Hoy' : (daysUntil === 1 ? 'Mañana' : `En ${daysUntil} días`);
  const isThisWeek = daysUntil <= 7;
  const amountLabel = ` · ${formatEuro(Math.max(0, Number(amount) || 0))}`;
  return `<span class="debt-next-installment-pill debt-next-installment-countdown" title="Próxima cuota: ${label} · ${countdownLabel}"><strong>Próxima cuota</strong> · ${esc(label)} <b class="debt-countdown-label">${countdownLabel}</b>${isThisWeek ? '<span class="debt-this-week-badge">Esta semana</span>' : ''}${amountLabel}</span>`;
}

function buildDebtCardNextInstallmentHtml(debt) {
  const d = normalizeDebt(debt);
  const candidates = d.subDebts.length
    ? d.subDebts.filter(s => s.frequency === 'monthly' && s.remainingAmount > 0.005 && s.reductionAmount > 0.005)
    : (d.frequency === 'monthly' && d.remainingAmount > 0.005 && d.reductionAmount > 0.005 ? [d] : []);
  if (!candidates.length) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dueItems = candidates.map(item => {
    const day = Math.round(clamp(Number(item.payDay) || 1, 1, 28));
    let due = new Date(now.getFullYear(), now.getMonth(), day);
    if (due < today) due = new Date(now.getFullYear(), now.getMonth() + 1, day);
    return { due, amount: Math.min(Number(item.reductionAmount) || 0, Number(item.remainingAmount) || 0) };
  }).sort((a, b) => a.due - b.due);
  const next = dueItems[0];
  const amount = round2(dueItems.filter(item => item.due.getTime() === next.due.getTime()).reduce((sum, item) => sum + item.amount, 0));
  return `<div class="debt-card-next-installment" data-debt-next-installment>${buildDebtNextInstallmentPillHtml(next.due.getDate(), amount)}</div>`;
}

function buildDebtInstallmentDotsHtml(debt, stats) {
  const d = normalizeDebt(debt);
  if (d.subDebts.length > 0 || d.reductionAmount <= 0 || d.originalAmount <= 0) return '';
  const totalSteps = Math.max(1, Math.ceil(d.originalAmount / d.reductionAmount));
  const remainingSteps = Math.max(0, Number(stats.stepsLeft) || 0);
  const visibleSteps = Math.min(totalSteps, 12);
  const paidSteps = totalSteps <= 12
    ? clamp(totalSteps - remainingSteps, 0, visibleSteps)
    : clamp(Math.round(((totalSteps - remainingSteps) / totalSteps) * visibleSteps), 0, visibleSteps);
  return `<div class="debt-installment-dots-wrap" aria-label="${remainingSteps} cuotas restantes">
    <div class="debt-installment-dots" aria-hidden="true">${Array.from({ length: visibleSteps }, (_, index) => `<span class="debt-installment-dot ${index < paidSteps ? 'is-paid' : ''}"></span>`).join('')}</div>
    <span class="debt-installment-label">${remainingSteps} ${remainingSteps === 1 ? 'cuota restante' : 'cuotas restantes'}</span>
  </div>`;
}

function computeDebtStats(debt) {
  const d = normalizeDebt(debt);
  const hasSubs = d.subDebts.length > 0;
  const paid = round2(Math.max(0, d.originalAmount - d.remainingAmount));
  const pct = d.originalAmount > 0 ? clamp(round2((paid / d.originalAmount) * 100), 0, 100) : (d.remainingAmount === 0 ? 100 : 0);
  const isPaid = d.remainingAmount <= 0.005;
  let stepsLeft = 0;
  let payoffLabel = '';
  let finishMonthKey = '';
  let activeSubsCount = 0;

  if (hasSubs) {
    activeSubsCount = d.subDebts.filter(s => s.remainingAmount > 0.005).length;
    if (isPaid) {
      payoffLabel = '¡Todas canceladas!';
    } else {
      const maxMonthly = d.subDebts
        .filter(s => s.remainingAmount > 0.005 && s.frequency === 'monthly' && s.reductionAmount > 0)
        .reduce((mx, s) => Math.max(mx, Math.ceil(s.remainingAmount / s.reductionAmount)), 0);
      if (maxMonthly > 0) {
        stepsLeft = maxMonthly;
        const today = new Date();
        const t = new Date(today.getFullYear(), today.getMonth() + maxMonthly, 1);
        finishMonthKey = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
        const monthName = MONTH_SUGGESTIONS[t.getMonth()] || '';
        payoffLabel = `${activeSubsCount}/${d.subDebts.length} activas · última aprox. ${monthName} ${t.getFullYear()}`;
      } else {
        payoffLabel = `${activeSubsCount} de ${d.subDebts.length} sub-deudas activas`;
      }
    }
  } else {
    stepsLeft = (!isPaid && d.reductionAmount > 0) ? Math.ceil(d.remainingAmount / d.reductionAmount) : 0;
    if (isPaid) {
      payoffLabel = '¡Liquidada!';
    } else if (stepsLeft > 0) {
      if (d.frequency === 'monthly') {
        const today = new Date();
        const t = new Date(today.getFullYear(), today.getMonth() + stepsLeft, 1);
        finishMonthKey = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
        const monthName = MONTH_SUGGESTIONS[t.getMonth()] || '';
        payoffLabel = `${stepsLeft} ${stepsLeft === 1 ? 'cuota' : 'cuotas'} · aprox. ${monthName} ${t.getFullYear()}`;
      } else {
        payoffLabel = `${stepsLeft} ${stepsLeft === 1 ? 'descuento' : 'descuentos'} de ${formatEuro(d.reductionAmount)}`;
      }
    } else {
      payoffLabel = 'Define una reducción para estimar el plazo';
    }
  }
  return { paid, pct, isPaid, stepsLeft, payoffLabel, finishMonthKey, hasSubs, activeSubsCount };
}

function getSubDebtFinishRank(sub) {
  const s = normalizeSubDebt(sub);
  const isPaid = s.remainingAmount <= 0.005;
  if (isPaid) return { tier: 3, steps: Infinity, payDay: 99, remaining: 0, name: s.name };
  if (s.reductionAmount > 0) {
    const steps = Math.ceil(s.remainingAmount / s.reductionAmount);
    if (s.frequency === 'monthly') {
      return { tier: 0, steps, payDay: s.payDay || 1, remaining: s.remainingAmount, name: s.name };
    }
    return { tier: 1, steps, payDay: 99, remaining: s.remainingAmount, name: s.name };
  }
  return { tier: 2, steps: Infinity, payDay: 99, remaining: s.remainingAmount, name: s.name };
}

function compareFinishRanks(ra, rb) {
  if (ra.tier !== rb.tier) return ra.tier - rb.tier;
  if (ra.steps !== rb.steps) return ra.steps - rb.steps;
  if (ra.payDay !== rb.payDay) return ra.payDay - rb.payDay;
  if (ra.remaining !== rb.remaining) return ra.remaining - rb.remaining;
  return String(ra.name || '').localeCompare(String(rb.name || ''), 'es', { sensitivity: 'base' });
}

function compareAmountRanks(ra, rb) {
  const aPaid = ra.tier === 3;
  const bPaid = rb.tier === 3;
  if (aPaid !== bPaid) return aPaid ? 1 : -1;
  if (ra.remaining !== rb.remaining) return ra.remaining - rb.remaining; // Ascendente: menor a mayor
  if (ra.steps !== rb.steps) return ra.steps - rb.steps;
  if (ra.payDay !== rb.payDay) return ra.payDay - rb.payDay;
  return String(ra.name || '').localeCompare(String(rb.name || ''), 'es', { sensitivity: 'base' });
}

function compareSubDebtsByFinish(a, b) {
  return (uiPrefs.debtSortMode === 'AMOUNT')
    ? compareAmountRanks(getSubDebtFinishRank(a), getSubDebtFinishRank(b))
    : compareFinishRanks(getSubDebtFinishRank(a), getSubDebtFinishRank(b));
}

function getDebtFinishRank(debt) {
  const d = normalizeDebt(debt);
  const isPaid = d.remainingAmount <= 0.005;
  if (isPaid) return { tier: 3, steps: Infinity, payDay: 99, remaining: 0, name: d.name };
  if (d.subDebts.length > 0) {
    const activeSubs = d.subDebts.filter(s => s.remainingAmount > 0.005);
    const monthlySubs = activeSubs.filter(s => s.frequency === 'monthly' && s.reductionAmount > 0);
    if (monthlySubs.length > 0) {
      let maxSteps = 0;
      let lastPayDay = 1;
      monthlySubs.forEach(s => {
        const steps = Math.ceil(s.remainingAmount / s.reductionAmount);
        if (steps > maxSteps || (steps === maxSteps && (s.payDay || 1) > lastPayDay)) {
          maxSteps = steps;
          lastPayDay = s.payDay || 1;
        }
      });
      return { tier: 0, steps: maxSteps, payDay: lastPayDay, remaining: d.remainingAmount, name: d.name };
    }
    const manualSubs = activeSubs.filter(s => s.reductionAmount > 0);
    if (manualSubs.length > 0) {
      const maxSteps = manualSubs.reduce((mx, s) => Math.max(mx, Math.ceil(s.remainingAmount / s.reductionAmount)), 0);
      return { tier: 1, steps: maxSteps, payDay: 99, remaining: d.remainingAmount, name: d.name };
    }
    return { tier: 2, steps: Infinity, payDay: 99, remaining: d.remainingAmount, name: d.name };
  }
  return getSubDebtFinishRank(d);
}

function compareDebtsByFinish(a, b) {
  return (uiPrefs.debtSortMode === 'AMOUNT')
    ? compareAmountRanks(getDebtFinishRank(a), getDebtFinishRank(b))
    : compareFinishRanks(getDebtFinishRank(a), getDebtFinishRank(b));
}

function getOrderedDebtsList(sourceDebts = debts) {
  const list = Array.isArray(sourceDebts) ? sourceDebts : [];
  if (uiPrefs.debtSortMode === 'CUSTOM') {
    const order = Array.isArray(uiPrefs.debtOrder) ? uiPrefs.debtOrder : [];
    const indexMap = new Map(order.map((id, idx) => [id, idx]));
    return [...list].sort((a, b) => {
      const ia = indexMap.has(a.id) ? indexMap.get(a.id) : Number.MAX_SAFE_INTEGER;
      const ib = indexMap.has(b.id) ? indexMap.get(b.id) : Number.MAX_SAFE_INTEGER;
      if (ia !== ib) return ia - ib;
      return compareFinishRanks(getDebtFinishRank(a), getDebtFinishRank(b));
    });
  }
  return [...list].sort(compareDebtsByFinish);
}

function computeAllDebtsSummary() {
  const totalRemaining = round2(debts.reduce((s, d) => s + clamp(d.remainingAmount, 0, 1e7), 0));
  const totalOriginal = round2(debts.reduce((s, d) => s + Math.max(clamp(d.originalAmount, 0, 1e7), clamp(d.remainingAmount, 0, 1e7)), 0));
  const totalPaid = round2(Math.max(0, totalOriginal - totalRemaining));
  const globalPct = totalOriginal > 0 ? clamp(round2((totalPaid / totalOriginal) * 100), 0, 100) : 0;
  const activeCount = debts.filter(d => d.remainingAmount > 0.005).length;
  const paidCount = debts.length - activeCount;

  let autoMonthlyTotal = 0;
  let batchDiscountTotal = 0;
  let reducibleActiveCount = 0;
  let maxMonthlySteps = 0;

  debts.forEach(d => {
    if (Array.isArray(d.subDebts) && d.subDebts.length > 0) {
      d.subDebts.forEach(s => {
        if (s.remainingAmount <= 0.005 || s.reductionAmount <= 0) return;
        const step = Math.min(s.remainingAmount, s.reductionAmount);
        batchDiscountTotal += step;
        reducibleActiveCount++;
        if (s.frequency === 'monthly') {
          autoMonthlyTotal += step;
          maxMonthlySteps = Math.max(maxMonthlySteps, Math.ceil(s.remainingAmount / s.reductionAmount));
        }
      });
    } else if (d.remainingAmount > 0.005 && d.reductionAmount > 0) {
      const step = Math.min(d.remainingAmount, d.reductionAmount);
      batchDiscountTotal += step;
      reducibleActiveCount++;
      if (d.frequency === 'monthly') {
        autoMonthlyTotal += step;
        maxMonthlySteps = Math.max(maxMonthlySteps, Math.ceil(d.remainingAmount / d.reductionAmount));
      }
    }
  });

  return {
    totalRemaining,
    totalOriginal,
    totalPaid,
    globalPct,
    activeCount,
    paidCount,
    autoMonthlyTotal: round2(autoMonthlyTotal),
    batchDiscountTotal: round2(batchDiscountTotal),
    reducibleActiveCount,
    maxMonthlySteps
  };
}

function cloneDebtDeep(d) {
  return normalizeDebt({
    ...d,
    subDebts: Array.isArray(d.subDebts) ? d.subDebts.map(s => ({ ...s })) : []
  });
}

function purgeSettledDebts(pushCloud = true) {
  const deletedDebtIds = [];
  const deletedDebtNames = [];
  const deletedSubNames = [];
  const updatedParents = [];
  const nextDebts = [];
  let changed = false;

  debts.forEach(d => {
    if (Array.isArray(d.subDebts) && d.subDebts.length > 0) {
      const keptSubs = [];
      let subRemoved = false;
      d.subDebts.forEach(s => {
        if ((Number(s.remainingAmount) || 0) <= 0.005) {
          subRemoved = true;
          deletedSubNames.push(s.name || 'concepto');
        } else {
          keptSubs.push(s);
        }
      });
      if (subRemoved) {
        changed = true;
        if (keptSubs.length === 0) {
          d.subDebts = [];
          d.remainingAmount = 0;
          d.updatedAtMillis = Date.now();
          updatedParents.push(d);
          nextDebts.push(d);
          return;
        }
        d.subDebts = keptSubs;
        syncParentFromSubDebts(d);
        d.updatedAtMillis = Date.now();
        updatedParents.push(d);
      }
      nextDebts.push(d);
    } else {
      // Las deudas saldadas se conservan para mostrarlas al final con su insignia.
      nextDebts.push(d);
    }
  });

  if (changed) {
    debts = nextDebts;
    saveUiPrefs();
    saveDebts();
    if (pushCloud && cloudState.user) {
      deletedDebtIds.forEach(id => deleteDebtFromCloud(id));
      updatedParents.forEach(p => saveDebtToCloud(p));
    }
  }
  return { changed, deletedDebtIds, deletedDebtNames, deletedSubNames, updatedParents };
}

function applyDueMonthlyDebtReductions(pushCloud = true) {
  if (!debts.length) return 0;
  const now = new Date();
  const curMonth = getCurrentMonthKey(now);
  const today = now.getDate();
  let appliedCount = 0;
  let totalSubtracted = 0;
  const changed = [];

  debts.forEach(d => {
    if (Array.isArray(d.subDebts) && d.subDebts.length > 0) {
      let parentTouched = false;
      d.subDebts.forEach(s => {
        if (s.frequency !== 'monthly') return;
        if (s.remainingAmount <= 0.005 || s.reductionAmount <= 0) return;
        if (today < (s.payDay || 1)) return;
        if (s.lastAppliedMonth && s.lastAppliedMonth >= curMonth) return;

        const sub = round2(Math.min(s.remainingAmount, s.reductionAmount));
        if (sub <= 0) return;
        s.remainingAmount = round2(Math.max(0, s.remainingAmount - sub));
        s.lastAppliedMonth = curMonth;
        appliedCount++;
        totalSubtracted = round2(totalSubtracted + sub);
        parentTouched = true;
      });
      if (parentTouched) {
        syncParentFromSubDebts(d);
        d.updatedAtMillis = Date.now();
        changed.push(d);
      }
      return;
    }

    if (d.frequency !== 'monthly') return;
    if (d.remainingAmount <= 0.005 || d.reductionAmount <= 0) return;
    if (today < (d.payDay || 1)) return;
    if (d.lastAppliedMonth && d.lastAppliedMonth >= curMonth) return;

    const sub = round2(Math.min(d.remainingAmount, d.reductionAmount));
    if (sub <= 0) return;
    d.remainingAmount = round2(Math.max(0, d.remainingAmount - sub));
    d.lastAppliedMonth = curMonth;
    d.updatedAtMillis = Date.now();
    appliedCount++;
    totalSubtracted = round2(totalSubtracted + sub);
    changed.push(d);
  });

  if (appliedCount > 0) {
    const purged = purgeSettledDebts(pushCloud);
    const purgedSet = new Set([...purged.deletedDebtIds, ...purged.updatedParents.map(p => p.id)]);
    if (!purged.changed) saveDebts();
    if (pushCloud && cloudState.user) {
      changed.forEach(d => {
        if (!purgedSet.has(d.id)) saveDebtToCloud(d);
      });
    }
    const removedTotal = purged.deletedDebtIds.length + purged.deletedSubNames.length;
    showToast(removedTotal > 0
      ? `Cuota mensual aplicada (−${formatEuro(totalSubtracted)}) · ${purged.deletedDebtIds.length ? `${purged.deletedDebtIds.length} deuda(s) ` : ''}${purged.deletedSubNames.length ? `${purged.deletedSubNames.length} ítem(s) ` : ''}eliminados al saldarse`
      : `Cuota mensual aplicada a ${appliedCount} ${appliedCount === 1 ? 'concepto' : 'conceptos'} (−${formatEuro(totalSubtracted)})`);
  }
  return appliedCount;
}

function applySingleDebtReduction(debtId) {
  const d = debts.find(item => item.id === debtId);
  if (!d) return;
  const curMonth = getCurrentMonthKey();

  if (Array.isArray(d.subDebts) && d.subDebts.length > 0) {
    const activeSubs = d.subDebts.filter(s => s.frequency !== 'monthly' && s.remainingAmount > 0.005 && s.reductionAmount > 0);
    if (!activeSubs.length) {
      showToast('No hay sub-deudas en modo manual con reducción configurada');
      return;
    }
    lastDebtActionUndo = [cloneDebtDeep(d)];
    let totalSub = 0;
    activeSubs.forEach(s => {
      const sub = round2(Math.min(s.remainingAmount, s.reductionAmount));
      s.remainingAmount = round2(Math.max(0, s.remainingAmount - sub));
      if (s.frequency === 'monthly') s.lastAppliedMonth = curMonth;
      totalSub = round2(totalSub + sub);
    });
    syncParentFromSubDebts(d);
    d.updatedAtMillis = Date.now();
    const purged = purgeSettledDebts(true);
    const handled = purged.deletedDebtIds.includes(d.id) || purged.updatedParents.some(p => p.id === d.id);
    if (!handled) {
      saveDebts();
      scheduleDebtCloudSave(d, true);
    }
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    if (purged.deletedDebtIds.includes(d.id)) {
      if (typeof triggerAchievementCelebration === 'function') {
        triggerAchievementCelebration(`debt_${d.id}`, `¡Deuda "${d.name}" saldada por completo!`);
      } else {
        showToast(`"${d.name}" saldada (−${formatEuro(totalSub)})`);
      }
    } else if (purged.deletedSubNames.length > 0) {
      if (typeof triggerAchievementCelebration === 'function') {
        triggerAchievementCelebration(`subdebt_${d.id}_${purged.deletedSubNames.join('_')}`, `¡"${purged.deletedSubNames[0]}" liquidada en "${d.name}"!`);
      } else {
        showToast(`−${formatEuro(totalSub)} descontados en "${d.name}" · ${purged.deletedSubNames.length} ítem(s) saldado(s) eliminado(s)`);
      }
    } else {
      showToast(`−${formatEuro(totalSub)} descontados en "${d.name}" (${activeSubs.length} ${activeSubs.length === 1 ? 'concepto' : 'conceptos'})`);
    }
    return;
  }

  const sub = round2(Math.min(d.remainingAmount, d.reductionAmount));
  if (sub <= 0) {
    showToast('Configura una cantidad a reducir mayor que 0 €');
    return;
  }
  lastDebtActionUndo = [cloneDebtDeep(d)];
  d.remainingAmount = round2(Math.max(0, d.remainingAmount - sub));
  if (d.frequency === 'monthly') {
    d.lastAppliedMonth = curMonth;
  }
  d.updatedAtMillis = Date.now();
  const purged = purgeSettledDebts(true);
  const deleted = purged.deletedDebtIds.includes(d.id);
  if (!deleted) {
    saveDebts();
    scheduleDebtCloudSave(d, true);
  }
  renderDebtsTab();
    refreshDebtActiveCountHeader();
  if (deleted && typeof triggerAchievementCelebration === 'function') {
    triggerAchievementCelebration(`debt_${d.id}`, `¡Deuda "${d.name}" saldada por completo!`);
  } else {
    showToast(deleted
      ? `"${d.name}" saldada y eliminada automáticamente (−${formatEuro(sub)})`
      : `−${formatEuro(sub)} descontados en "${d.name}"`);
  }
}

function applySubDebtReduction(debtId, subId) {
  const d = debts.find(item => item.id === debtId);
  const s = d?.subDebts?.find(item => item.id === subId);
  if (!d || !s) return;
  const sub = round2(Math.min(s.remainingAmount, s.reductionAmount));
  if (sub <= 0) {
    showToast('Configura una cantidad a reducir mayor que 0 €');
    return;
  }
  const subName = s.name;
  const parentName = d.name;
  lastDebtActionUndo = [cloneDebtDeep(d)];
  s.remainingAmount = round2(Math.max(0, s.remainingAmount - sub));
  if (s.frequency === 'monthly') s.lastAppliedMonth = getCurrentMonthKey();
  syncParentFromSubDebts(d);
  d.updatedAtMillis = Date.now();
  const purged = purgeSettledDebts(true);
  const parentDeleted = purged.deletedDebtIds.includes(d.id);
  const handled = parentDeleted || purged.updatedParents.some(p => p.id === d.id);
  if (!handled) {
    saveDebts();
    scheduleDebtCloudSave(d, true);
  }
  renderDebtsTab();
    refreshDebtActiveCountHeader();
  if (parentDeleted) {
    if (typeof triggerAchievementCelebration === 'function') {
      triggerAchievementCelebration(`debt_${d.id}`, `¡Deuda "${parentName}" saldada por completo!`);
    } else {
      showToast(`"${subName}" y "${parentName}" saldadas y eliminadas automáticamente`);
    }
  } else if (purged.deletedSubNames.length > 0) {
    if (typeof triggerAchievementCelebration === 'function') {
      triggerAchievementCelebration(`subdebt_${s.id}`, `¡"${subName}" liquidada en "${parentName}"!`);
    } else {
      showToast(`"${subName}" saldada y eliminada automáticamente de "${parentName}"`);
    }
  } else {
    showToast(`−${formatEuro(sub)} descontados en "${subName}"`);
  }
}

function markSubDebtPaid(debtId, subId) {
  const d = debts.find(item => item.id === debtId);
  const s = d?.subDebts?.find(item => item.id === subId);
  if (!d || !s || s.remainingAmount <= 0.005) return;
  const subName = s.name;
  const parentName = d.name;
  lastDebtActionUndo = [cloneDebtDeep(d)];
  s.remainingAmount = 0;
  syncParentFromSubDebts(d);
  d.updatedAtMillis = Date.now();
  const purged = purgeSettledDebts(true);
  const parentDeleted = purged.deletedDebtIds.includes(d.id);
  renderDebtsTab();
    refreshDebtActiveCountHeader();
  if (typeof triggerAchievementCelebration === 'function') {
    triggerAchievementCelebration(
      parentDeleted ? `debt_${d.id}` : `subdebt_${s.id}`,
      parentDeleted ? `¡Deuda "${parentName}" saldada por completo!` : `¡"${subName}" liquidada!`
    );
  } else {
    showToast(parentDeleted
      ? `"${subName}" y "${parentName}" saldadas y eliminadas automáticamente`
      : `"${subName}" saldada y eliminada automáticamente`);
  }
}

function undoLastDebtReduction() {
  if (!lastDebtActionUndo || !lastDebtActionUndo.length) return;
  const restored = [];
  lastDebtActionUndo.forEach(snap => {
    const restoredDebt = cloneDebtDeep(snap);
    restoredDebt.updatedAtMillis = Date.now();
    const idx = debts.findIndex(item => item.id === restoredDebt.id);
    if (idx >= 0) {
      debts[idx] = restoredDebt;
    } else {
      debts.push(restoredDebt);
    }
    restored.push(restoredDebt);
  });
  lastDebtActionUndo = null;
  if (restored.length) {
    saveDebts();
    restored.forEach(d => scheduleDebtCloudSave(d, true));
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    showToast('Último descuento deshecho');
  }
}

function buildDebtLedgerHtml() {
  const sum = computeAllDebtsSummary();
  const curMonth = getCurrentMonthKey();
  const curMonthLabel = formatMonthKeyEs(curMonth);
  const heroSub = debts.length === 0
    ? 'Añade tu primera deuda para empezar'
    : `${sum.activeCount} ${sum.activeCount === 1 ? 'activa' : 'activas'} · ${formatPercent(sum.globalPct)}% pagado`;

  const etaText = sum.maxMonthlySteps > 0
    ? `${sum.maxMonthlySteps} ${sum.maxMonthlySteps === 1 ? 'mes' : 'meses'} (máx. auto)`
    : '—';

  const debtRulesHelp = `Las deudas en modo Automática mensual se descuentan una sola vez al mes al llegar su día (${esc(curMonthLabel)}). Cuando una deuda o ítem llega a 0 €, se elimina automáticamente.`;

  return `
    <div class="ledger-card primary-surface mobile-collapsible ${isMobileLedgerOpen('debts') ? 'is-open' : ''}" id="debt-ledger-card">
      ${renderMobileLedgerToggle('debts', 'Resumen de Deudas', formatEuro(sum.totalRemaining), heroSub)}
      <div class="ledger-collapsible-body">
        <div class="ledger-header">
          <div style="display:flex;align-items:center;gap:0.35rem;min-width:0">
            <div class="ledger-title">Resumen de Deudas</div>
            ${renderHelpQBtn('Descuento automático', debtRulesHelp, 'is-on-dark')}
          </div>
          <button class="btn-ledger-outline" id="btn-copy-debts" type="button">
            <svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
            Copiar
          </button>
        </div>

        <div class="ledger-hero ${sum.totalRemaining === 0 && debts.length > 0 ? '' : 'sim-hero-neutral'}">
          <div>
            <div class="ledger-hero-kicker">DEUDA PENDIENTE TOTAL</div>
            <div class="ledger-hero-sub">${esc(heroSub)}${debts.length > 0 && sum.activeCount === 0 ? ' <span class="debt-free-trophy" role="status">🏆 ¡Libre de deudas!</span>' : ''}</div>
          </div>
          <div class="ledger-hero-amount tabular" style="color:${sum.totalRemaining === 0 && debts.length > 0 ? 'var(--secondary-vibrant)' : 'var(--ledger-text)'}">${formatEuro(sum.totalRemaining)}</div>
          <div class="debt-ledger-global-progress">
            <div class="debt-ledger-global-ring" style="--debt-global-pct:${sum.globalPct}%" role="img" aria-label="${formatPercent(sum.globalPct)} por ciento de deuda pagada"><span><strong>${formatPercent(sum.globalPct)}%</strong><small>pagado</small></span></div>
            <div class="debt-ledger-global-copy"><strong>Progreso global</strong><span class="tabular">${formatEuro(sum.totalPaid)} de ${formatEuro(sum.totalOriginal)}</span><small>${sum.activeCount} ${sum.activeCount === 1 ? 'deuda activa' : 'deudas activas'}</small></div>
          </div>
          <div class="debt-ledger-hero-paid"><span>Total pagado histórico</span><strong class="tabular">${formatEuro(sum.totalPaid)}</strong></div>
        </div>

        <div class="debt-ledger-list tabular">
          <div class="debt-ledger-row">
            <span>Total inicial registrado</span>
            <strong>${formatEuro(sum.totalOriginal)}</strong>
          </div>
          <div class="debt-ledger-row">
            <span>Total ya reducido</span>
            <strong style="color:var(--secondary-vibrant)">${formatEuro(sum.totalPaid)}</strong>
          </div>
          <div class="debt-ledger-row">
            <span>Cuotas automáticas / mes</span>
            <strong>${formatEuro(sum.autoMonthlyTotal)}</strong>
          </div>
          <div class="debt-ledger-row">
            <span>Plazo estimado (auto)</span>
            <strong>${esc(etaText)}</strong>
          </div>
        </div>

        ${lastDebtActionUndo ? `
          <button class="btn-ledger-outline" id="btn-undo-debt-action" type="button" style="width:100%;justify-content:center">
            Deshacer último descuento
          </button>
        ` : ''}
      </div>
    </div>
  `;
}

function refreshDebtLiveTotals() {
  const ledgerHost = document.getElementById('debt-ledger-host');
  if (ledgerHost) {
    ledgerHost.innerHTML = buildDebtLedgerHtml();
    bindDebtLedgerEvents();
  }
  debts.forEach(d => {
    const card = document.querySelector(`.debt-card[data-debt-id="${d.id}"]`);
    if (!card) return;
    const st = computeDebtStats(d);
    card.classList.toggle('is-paid', st.isPaid);
    const headMain = card.querySelector('.debt-head-main');
    let paidBadge = card.querySelector('.debt-card-paid-badge');
    if (st.isPaid && headMain && !paidBadge) {
      paidBadge = document.createElement('span');
      paidBadge.className = 'debt-badge debt-badge-paid debt-card-paid-badge';
      paidBadge.textContent = 'Saldada';
      headMain.appendChild(paidBadge);
    } else if (!st.isPaid && paidBadge) {
      paidBadge.remove();
    }
    const balEl = card.querySelector('.debt-balance-big');
    if (balEl) balEl.textContent = formatEuro(d.remainingAmount);
    const etaEl = card.querySelector('.debt-eta-text');
    if (etaEl) etaEl.textContent = st.payoffLabel;
    const fillEl = card.querySelector('.debt-progress-wrap .debt-progress-fill');
    if (fillEl) fillEl.style.width = `${st.pct}%`;
    const miniFillEl = card.querySelector('.debt-card-progress-mini > span');
    if (miniFillEl) miniFillEl.style.width = `${st.pct}%`;
    const installmentDotsEl = card.querySelector('.debt-installment-dots-wrap');
    if (installmentDotsEl) installmentDotsEl.outerHTML = buildDebtInstallmentDotsHtml(d, st);
    const nextInstallmentEl = card.querySelector('[data-debt-next-installment]');
    if (nextInstallmentEl) nextInstallmentEl.outerHTML = buildDebtCardNextInstallmentHtml(d) || '<span></span>';
    const ringEl = card.querySelector('.debt-mini-ring');
    if (ringEl) ringEl.style.setProperty('--debt-pct', `${st.pct}%`);
    if (ringEl) ringEl.querySelector('span').textContent = `${Math.round(st.pct)}%`;
    const headPctEl = card.querySelector('.debt-head-paid-pct');
    if (headPctEl) headPctEl.textContent = `${formatPercent(st.pct)}% pagado`;
    const metaPctEl = card.querySelector('.debt-meta-pct');
    if (metaPctEl) metaPctEl.textContent = `${formatPercent(st.pct)}% pagado (${formatEuro(st.paid)} de ${formatEuro(d.originalAmount)})`;

    if (st.hasSubs) {
      const rolledRem = card.querySelector('[data-rolled="remaining"]');
      if (rolledRem) rolledRem.textContent = formatEuro(d.remainingAmount);
      const rolledOrig = card.querySelector('[data-rolled="original"]');
      if (rolledOrig) rolledOrig.textContent = formatEuro(d.originalAmount);
      const rolledRed = card.querySelector('[data-rolled="reduction"]');
      if (rolledRed) rolledRed.textContent = formatEuro(d.reductionAmount);

      d.subDebts.forEach(s => {
        const subEl = card.querySelector(`.subdebt-item[data-sub-id="${s.id}"]`);
        if (!subEl) return;
        const sst = computeSubDebtStats(s);
        subEl.classList.toggle('is-paid', sst.isPaid);
        const sBal = subEl.querySelector('.subdebt-bal');
        if (sBal) sBal.textContent = formatEuro(s.remainingAmount);
        const sFill = subEl.querySelector('.subdebt-progress-fill');
        if (sFill) sFill.style.width = `${sst.pct}%`;
        const sMeta = subEl.querySelector('.subdebt-meta-text');
        if (sMeta) sMeta.textContent = `${formatPercent(sst.pct)}% pagado · ${sst.payoffLabel}`;
        const sBtnDisc = subEl.querySelector('[data-sub-discount]');
        if (sBtnDisc) {
          const subStep = round2(Math.min(s.remainingAmount, s.reductionAmount));
          sBtnDisc.disabled = sst.isPaid || subStep <= 0;
          sBtnDisc.textContent = sst.isPaid ? 'Cancelada' : (subStep > 0 ? `Descontar ${formatEuro(subStep)}` : 'Sin reducción');
        }
        const sBtnPay = subEl.querySelector('[data-sub-payoff]');
        if (sBtnPay) sBtnPay.disabled = sst.isPaid;
      });

      const batchSum = round2(d.subDebts.filter(s => s.frequency !== 'monthly' && s.remainingAmount > 0.005 && s.reductionAmount > 0).reduce((acc, s) => acc + Math.min(s.remainingAmount, s.reductionAmount), 0));
      const btnDiscount = card.querySelector('[data-debt-discount]');
      if (btnDiscount) {
        btnDiscount.disabled = st.isPaid || batchSum <= 0;
        btnDiscount.textContent = st.isPaid ? 'Pagada' : (batchSum > 0 ? `Descontar cuotas (${formatEuro(batchSum)})` : 'Sin cuotas');
      }
    } else {
      const btnDiscount = card.querySelector('[data-debt-discount]');
      if (btnDiscount) {
        const sub = round2(Math.min(d.remainingAmount, d.reductionAmount));
        btnDiscount.disabled = st.isPaid || sub <= 0;
        btnDiscount.textContent = st.isPaid ? 'Pagada' : (sub > 0 ? `Descontar ${formatEuro(sub)}` : 'Sin reducción');
      }
    }
  });
}

function bindDebtLedgerEvents() {
  const copyBtn = document.getElementById('btn-copy-debts');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const sum = computeAllDebtsSummary();
      const lines = [
        `RESUMEN DE DEUDAS (${formatMonthKeyEs(getCurrentMonthKey())})`,
        `Total pendiente: ${formatEuro(sum.totalRemaining)}`,
        `Total ya pagado: ${formatEuro(sum.totalPaid)} (${formatPercent(sum.globalPct)}%)`,
        `Cuotas automáticas mensuales: ${formatEuro(sum.autoMonthlyTotal)}`,
        ''
      ];
      debts.forEach(d => {
        if (Array.isArray(d.subDebts) && d.subDebts.length > 0) {
          lines.push(`• ${d.name}: ${formatEuro(d.remainingAmount)} pendientes (${d.subDebts.length} conceptos)`);
          d.subDebts.forEach(s => {
            const smode = s.frequency === 'monthly' ? `Auto día ${s.payDay}` : 'Manual';
            const status = s.remainingAmount <= 0.005 ? 'Cancelada' : `${formatEuro(s.remainingAmount)} · reduce ${formatEuro(s.reductionAmount)} · ${smode}`;
            lines.push(`   - ${s.name}: ${status}`);
          });
        } else {
          const mode = d.frequency === 'monthly' ? `Auto día ${d.payDay}` : 'Manual';
          lines.push(`• ${d.name}: ${formatEuro(d.remainingAmount)} pendientes (reduce ${formatEuro(d.reductionAmount)} · ${mode})`);
        }
      });
      try {
        await navigator.clipboard.writeText(lines.join('\n'));
        showToast('Resumen de deudas copiado');
      } catch (_) {
        showToast('No se pudo copiar al portapapeles');
      }
    };
  }

  const undoBtn = document.getElementById('btn-undo-debt-action');
  if (undoBtn) undoBtn.onclick = undoLastDebtReduction;
}

function openAddDebtModal() {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="debt-modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
        <div class="modal-title">Nueva deuda</div>
        <div class="field-group">
          <label class="field-label" for="new-debt-name">Concepto / nombre</label>
          <input class="input" id="new-debt-name" type="text" maxlength="80" placeholder="Ej. Tarjeta principal, Préstamo coche, Banco" />
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="new-debt-remaining">Saldo pendiente (€)</label>
            <input class="input tabular" id="new-debt-remaining" type="number" step="0.01" min="0" placeholder="0" />
          </div>
          <div class="field-group">
            <label class="field-label" for="new-debt-original">Importe inicial (€)</label>
            <input class="input tabular" id="new-debt-original" type="number" step="0.01" min="0" placeholder="Igual al pendiente" />
          </div>
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="new-debt-reduction">Se reduce cada vez (€)</label>
            <input class="input tabular" id="new-debt-reduction" type="number" step="0.01" min="0" placeholder="Ej. 150" />
          </div>
          <div class="field-group" id="new-debt-day-wrap">
            <label class="field-label" for="new-debt-day">Día del mes (1–28)</label>
            <input class="input tabular" id="new-debt-day" type="number" min="1" max="28" value="1" />
          </div>
        </div>
        <div class="field-group">
          <span class="field-label">Modo de reducción</span>
          <div class="pill-row">
            <button class="choice-pill selected" type="button" data-new-debt-freq="monthly">Automática mensual</button>
            <button class="choice-pill" type="button" data-new-debt-freq="manual">Manual (1 toque)</button>
          </div>
        </div>
        <label id="new-debt-skip-month-wrap" style="display:flex;align-items:center;gap:0.5rem;font-size:0.82rem;color:var(--text-muted);cursor:pointer">
          <input type="checkbox" id="new-debt-skip-month" checked />
          <span>Empezar el descuento automático el próximo mes (no restar hoy)</span>
        </label>
        <div class="field-group">
          <label class="field-label" for="new-debt-interest">Interés anual (%) · opcional</label>
          <input class="input tabular" id="new-debt-interest" type="number" step="0.01" min="0" max="100" placeholder="Ej. 7,5" />
        </div>
        <div class="field-group">
          <label class="field-label" for="new-debt-notes">Notas (opcional)</label>
          <input class="input" id="new-debt-notes" type="text" maxlength="500" placeholder="Ej. Luego puedes desglosarla en sub-deudas dentro" />
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="new-debt-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="new-debt-save" type="button">Añadir deuda</button>
        </div>
      </div>
    </div>
  `;

  let selectedFreq = 'monthly';
  const dayWrap = document.getElementById('new-debt-day-wrap');
  const skipWrap = document.getElementById('new-debt-skip-month-wrap');
  root.querySelectorAll('[data-new-debt-freq]').forEach(btn => {
    btn.onclick = () => {
      selectedFreq = btn.dataset.newDebtFreq;
      root.querySelectorAll('[data-new-debt-freq]').forEach(b => b.classList.toggle('selected', b === btn));
      dayWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
      skipWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
    };
  });

  document.getElementById('new-debt-cancel').onclick = closeModal;
  document.getElementById('debt-modal-backdrop').onclick = e => {
    if (e.target.id === 'debt-modal-backdrop') closeModal();
  };

  document.getElementById('new-debt-save').onclick = () => {
    const name = (document.getElementById('new-debt-name').value || '').trim();
    const remaining = clamp(round2(Number(document.getElementById('new-debt-remaining').value) || 0), 0, 1e7);
    const rawOrig = Number(document.getElementById('new-debt-original').value);
    const original = Number.isFinite(rawOrig) && rawOrig > 0 ? Math.max(round2(rawOrig), remaining) : remaining;
    const reduction = clamp(round2(Number(document.getElementById('new-debt-reduction').value) || 0), 0, 1e7);
    const payDay = Math.round(clamp(Number(document.getElementById('new-debt-day').value) || 1, 1, 28));
    const skipMonth = document.getElementById('new-debt-skip-month').checked;
    const notes = (document.getElementById('new-debt-notes').value || '').trim().slice(0, 500);
    const interestRate = clamp(round2(Number(document.getElementById('new-debt-interest')?.value) || 0), 0, 100);

    if (!name) {
      showToast('Escribe un nombre para la deuda');
      document.getElementById('new-debt-name').focus();
      return;
    }
    if (remaining <= 0.005) {
      showToast('El saldo pendiente debe ser mayor que 0 €');
      document.getElementById('new-debt-remaining').focus();
      return;
    }

    const newDebt = normalizeDebt({
      id: uid('debt'),
      name,
      remainingAmount: remaining,
      originalAmount: original,
      reductionAmount: reduction,
      frequency: selectedFreq,
      payDay,
      lastAppliedMonth: (selectedFreq === 'monthly' && skipMonth) ? getCurrentMonthKey() : '',
      notes,
      interestRate,
      subDebts: [],
      createdAtMillis: Date.now(),
      updatedAtMillis: Date.now()
    });

    debts.unshift(newDebt);
    if (!uiPrefs.expandedDebtIds || typeof uiPrefs.expandedDebtIds !== 'object') uiPrefs.expandedDebtIds = {};
    uiPrefs.expandedDebtIds[newDebt.id] = true;
    saveUiPrefs();
    saveDebts();
    if (cloudState.user) saveDebtToCloud(newDebt);
    closeModal();
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    showToast(`Deuda "${newDebt.name}" añadida`);
  };

  setTimeout(() => document.getElementById('new-debt-name')?.focus(), 40);
}

function openAddSubDebtModal(debtId) {
  const parent = debts.find(item => item.id === debtId);
  if (!parent) return;
  const hadNoSubs = !Array.isArray(parent.subDebts) || parent.subDebts.length === 0;
  const showCarryOver = hadNoSubs && parent.remainingAmount > 0.005;

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="subdebt-modal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
        <div class="modal-title">Desglosar en "${esc(parent.name)}"</div>
        <p style="font-size:0.82rem;color:var(--text-muted);margin-top:-0.25rem">
          Cada concepto tiene su propia cuota y fecha de cancelación. Al bajar o liquidarse, la deuda general baja sola.
        </p>
        ${showCarryOver ? `
          <label style="display:flex;align-items:flex-start;gap:0.5rem;font-size:0.82rem;color:var(--text-main);background:var(--bg-subtle);padding:0.55rem 0.7rem;border-radius:var(--radius-sm);border:1px solid var(--border);cursor:pointer">
            <input type="checkbox" id="new-sub-carryover" checked style="margin-top:2px" />
            <span>Conservar el saldo anterior (<strong>${formatEuro(parent.remainingAmount)}</strong>) como un concepto separado</span>
          </label>
        ` : ''}
        <div class="field-group">
          <label class="field-label" for="new-sub-name">Nombre del concepto</label>
          <input class="input" id="new-sub-name" type="text" maxlength="80" placeholder="Ej. Móvil financiado, Viaje, Compra electrodoméstico" />
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="new-sub-remaining">Saldo pendiente (€)</label>
            <input class="input tabular" id="new-sub-remaining" type="number" step="0.01" min="0" placeholder="0" />
          </div>
          <div class="field-group">
            <label class="field-label" for="new-sub-original">Importe inicial (€)</label>
            <input class="input tabular" id="new-sub-original" type="number" step="0.01" min="0" placeholder="Igual al pendiente" />
          </div>
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="new-sub-reduction">Se reduce cada vez (€)</label>
            <input class="input tabular" id="new-sub-reduction" type="number" step="0.01" min="0" placeholder="Ej. 50" />
          </div>
          <div class="field-group" id="new-sub-day-wrap">
            <label class="field-label" for="new-sub-day">Día del mes (1–28)</label>
            <input class="input tabular" id="new-sub-day" type="number" min="1" max="28" value="${parent.payDay || 1}" />
          </div>
        </div>
        <div class="field-group">
          <span class="field-label">Modo de reducción</span>
          <div class="pill-row">
            <button class="choice-pill selected" type="button" data-new-sub-freq="monthly">Automática mensual</button>
            <button class="choice-pill" type="button" data-new-sub-freq="manual">Manual (1 toque)</button>
          </div>
        </div>
        <label id="new-sub-skip-month-wrap" style="display:flex;align-items:center;gap:0.5rem;font-size:0.82rem;color:var(--text-muted);cursor:pointer">
          <input type="checkbox" id="new-sub-skip-month" checked />
          <span>Empezar el descuento automático el próximo mes (no restar hoy)</span>
        </label>
        <div class="field-group">
          <label class="field-label" for="new-sub-notes">Notas (opcional)</label>
          <input class="input" id="new-sub-notes" type="text" maxlength="300" placeholder="Ej. Quedan 6 meses, sin intereses..." />
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="new-sub-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="new-sub-save" type="button">Añadir concepto</button>
        </div>
      </div>
    </div>
  `;

  let selectedFreq = 'monthly';
  const dayWrap = document.getElementById('new-sub-day-wrap');
  const skipWrap = document.getElementById('new-sub-skip-month-wrap');
  root.querySelectorAll('[data-new-sub-freq]').forEach(btn => {
    btn.onclick = () => {
      selectedFreq = btn.dataset.newSubFreq;
      root.querySelectorAll('[data-new-sub-freq]').forEach(b => b.classList.toggle('selected', b === btn));
      dayWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
      skipWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
    };
  });

  document.getElementById('new-sub-cancel').onclick = closeModal;
  document.getElementById('subdebt-modal-backdrop').onclick = e => {
    if (e.target.id === 'subdebt-modal-backdrop') closeModal();
  };

  document.getElementById('new-sub-save').onclick = () => {
    const name = (document.getElementById('new-sub-name').value || '').trim();
    const remaining = clamp(round2(Number(document.getElementById('new-sub-remaining').value) || 0), 0, 1e7);
    const rawOrig = Number(document.getElementById('new-sub-original').value);
    const original = Number.isFinite(rawOrig) && rawOrig > 0 ? Math.max(round2(rawOrig), remaining) : remaining;
    const reduction = clamp(round2(Number(document.getElementById('new-sub-reduction').value) || 0), 0, 1e7);
    const payDay = Math.round(clamp(Number(document.getElementById('new-sub-day').value) || 1, 1, 28));
    const skipMonth = document.getElementById('new-sub-skip-month').checked;
    const notes = (document.getElementById('new-sub-notes').value || '').trim().slice(0, 300);

    if (!name) {
      showToast('Escribe un nombre para el concepto');
      document.getElementById('new-sub-name').focus();
      return;
    }
    if (remaining <= 0.005) {
      showToast('El saldo pendiente debe ser mayor que 0 €');
      document.getElementById('new-sub-remaining').focus();
      return;
    }

    if (!Array.isArray(parent.subDebts)) parent.subDebts = [];
    if (parent.subDebts.length >= 40) {
      showToast('Máximo 40 sub-deudas por deuda general');
      return;
    }

    const carryEl = document.getElementById('new-sub-carryover');
    if (showCarryOver && carryEl?.checked) {
      parent.subDebts.push(normalizeSubDebt({
        id: uid('sub'),
        name: 'Saldo anterior',
        remainingAmount: parent.remainingAmount,
        originalAmount: Math.max(parent.originalAmount, parent.remainingAmount),
        reductionAmount: parent.reductionAmount,
        frequency: parent.frequency,
        payDay: parent.payDay,
        lastAppliedMonth: parent.lastAppliedMonth,
        notes: ''
      }));
    }

    const newSub = normalizeSubDebt({
      id: uid('sub'),
      name,
      remainingAmount: remaining,
      originalAmount: original,
      reductionAmount: reduction,
      frequency: selectedFreq,
      payDay,
      lastAppliedMonth: (selectedFreq === 'monthly' && skipMonth) ? getCurrentMonthKey() : '',
      notes
    });

    parent.subDebts.push(newSub);
    syncParentFromSubDebts(parent);
    parent.updatedAtMillis = Date.now();
    if (!uiPrefs.expandedDebtIds || typeof uiPrefs.expandedDebtIds !== 'object') uiPrefs.expandedDebtIds = {};
    uiPrefs.expandedDebtIds[parent.id] = true;
    saveUiPrefs();
    saveDebts();
    if (cloudState.user) saveDebtToCloud(parent);
    closeModal();
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    showToast(`"${newSub.name}" añadido dentro de "${parent.name}"`);
  };

  setTimeout(() => document.getElementById('new-sub-name')?.focus(), 40);
}

function openEditDebtModal(debtId) {
  const debt = debts.find(item => item.id === debtId);
  if (!debt) return;
  const hasSubs = Array.isArray(debt.subDebts) && debt.subDebts.length > 0;
  let selectedFreq = debt.frequency === 'monthly' ? 'monthly' : 'manual';

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="edit-debt-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
        <div class="modal-title">Editar deuda</div>
        <div class="field-group">
          <label class="field-label" for="edit-debt-name">Nombre</label>
          <input class="input" id="edit-debt-name" type="text" maxlength="80" value="${esc(debt.name)}" placeholder="Nombre de la deuda" />
        </div>
        ${hasSubs ? `
          <div class="debt-rolled-summary tabular">
            <div class="debt-rolled-cell">
              <span class="debt-rolled-label">Pendiente</span>
              <span class="debt-rolled-val">${formatEuro(debt.remainingAmount)}</span>
            </div>
            <div class="debt-rolled-cell">
              <span class="debt-rolled-label">Inicial</span>
              <span class="debt-rolled-val">${formatEuro(debt.originalAmount)}</span>
            </div>
            <div class="debt-rolled-cell">
              <span class="debt-rolled-label">Cuotas activas</span>
              <span class="debt-rolled-val">${formatEuro(debt.reductionAmount)}</span>
            </div>
          </div>
          <div style="font-size:0.76rem;color:var(--text-muted);line-height:1.4">
            Los importes y cuotas de esta deuda se calculan automáticamente desde su desglose. Para editar un concepto individual, despliega la deuda y pulsa su lápiz.
          </div>
        ` : `
          <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            <div class="field-group">
              <label class="field-label" for="edit-debt-remaining">Saldo pendiente (€)</label>
              <input class="input tabular" id="edit-debt-remaining" type="number" step="0.01" min="0" value="${debt.remainingAmount}" />
            </div>
            <div class="field-group">
              <label class="field-label" for="edit-debt-original">Importe inicial (€)</label>
              <input class="input tabular" id="edit-debt-original" type="number" step="0.01" min="0" value="${debt.originalAmount}" />
            </div>
          </div>
          <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            <div class="field-group">
              <label class="field-label" for="edit-debt-reduction">Se reduce cada vez (€)</label>
              <input class="input tabular" id="edit-debt-reduction" type="number" step="0.01" min="0" value="${debt.reductionAmount}" />
            </div>
            <div class="field-group ${selectedFreq !== 'monthly' ? 'hidden' : ''}" id="edit-debt-day-wrap">
              <label class="field-label" for="edit-debt-day">Día del mes (1–28)</label>
              <input class="input tabular" id="edit-debt-day" type="number" min="1" max="28" value="${debt.payDay}" />
            </div>
          </div>
          <div class="field-group">
            <span class="field-label">Modo de reducción</span>
            <div class="pill-row">
              <button class="choice-pill ${selectedFreq === 'monthly' ? 'selected' : ''}" type="button" data-edit-debt-freq="monthly">Automática mensual</button>
              <button class="choice-pill ${selectedFreq === 'manual' ? 'selected' : ''}" type="button" data-edit-debt-freq="manual">Manual (1 toque)</button>
            </div>
          </div>
        `}
        <div class="field-group">
          <label class="field-label" for="edit-debt-interest">Interés anual (%) · opcional</label>
          <input class="input tabular" id="edit-debt-interest" type="number" step="0.01" min="0" max="100" value="${Number(debt.interestRate) || 0}" />
        </div>
        <div class="field-group">
          <label class="field-label" for="edit-debt-notes">Notas (opcional)</label>
          <input class="input" id="edit-debt-notes" type="text" maxlength="500" value="${esc(debt.notes)}" placeholder="Notas opcionales de la deuda general..." />
        </div>
        <div class="modal-actions split">
          <button class="btn btn-ghost" id="edit-debt-delete" type="button" style="color:var(--rose)">Eliminar</button>
          <div class="modal-actions-right">
            <button class="btn btn-ghost" id="edit-debt-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="edit-debt-save" type="button">Guardar</button>
          </div>
        </div>
      </div>
    </div>
  `;

  if (!hasSubs) {
    const dayWrap = document.getElementById('edit-debt-day-wrap');
    root.querySelectorAll('[data-edit-debt-freq]').forEach(btn => {
      btn.onclick = () => {
        selectedFreq = btn.dataset.editDebtFreq === 'monthly' ? 'monthly' : 'manual';
        root.querySelectorAll('[data-edit-debt-freq]').forEach(b => b.classList.toggle('selected', b === btn));
        if (dayWrap) dayWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
      };
    });
  }

  document.getElementById('edit-debt-cancel').onclick = closeModal;
  document.getElementById('edit-debt-backdrop').onclick = e => {
    if (e.target.id === 'edit-debt-backdrop') closeModal();
  };

  document.getElementById('edit-debt-delete').onclick = () => {
    showConfirmDialog({
      title: 'Eliminar deuda',
      message: `¿Seguro que quieres eliminar "${debt.name}"${debt.subDebts.length ? ' junto con todo su desglose' : ''}? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      isDestructive: true,
      onConfirm: () => {
        debts = debts.filter(item => item.id !== debtId);
        if (uiPrefs.expandedDebtIds && uiPrefs.expandedDebtIds[debtId]) {
          delete uiPrefs.expandedDebtIds[debtId];
          saveUiPrefs();
        }
        saveDebts();
        if (cloudState.user) deleteDebtFromCloud(debtId);
        renderDebtsTab();
    refreshDebtActiveCountHeader();
        showToast('Deuda eliminada');
      }
    });
  };

  document.getElementById('edit-debt-save').onclick = () => {
    const name = (document.getElementById('edit-debt-name').value || '').trim().slice(0, 80);
    if (!name) {
      showToast('Escribe un nombre para la deuda');
      document.getElementById('edit-debt-name').focus();
      return;
    }
    debt.name = name;
    debt.notes = (document.getElementById('edit-debt-notes').value || '').trim().slice(0, 500);
    debt.interestRate = clamp(round2(Number(document.getElementById('edit-debt-interest')?.value) || 0), 0, 100);
    if (!hasSubs) {
      const remaining = clamp(round2(Number(document.getElementById('edit-debt-remaining').value) || 0), 0, 1e7);
      const rawOrig = Number(document.getElementById('edit-debt-original').value);
      const original = Number.isFinite(rawOrig) && rawOrig >= 0 ? Math.max(round2(rawOrig), remaining) : remaining;
      const reduction = clamp(round2(Number(document.getElementById('edit-debt-reduction').value) || 0), 0, 1e7);
      const payDay = Math.round(clamp(Number(document.getElementById('edit-debt-day')?.value) || 1, 1, 28));
      debt.remainingAmount = remaining;
      debt.originalAmount = original;
      debt.reductionAmount = reduction;
      debt.frequency = selectedFreq;
      debt.payDay = payDay;
      if (selectedFreq === 'monthly' && !debt.lastAppliedMonth) {
        debt.lastAppliedMonth = getCurrentMonthKey();
      }
    }
    debt.updatedAtMillis = Date.now();
    // Un saldo de 0 € es un estado válido: conservarlo permite reactivar la deuda al editarla.
    saveDebts();
    scheduleDebtCloudSave(debt, true);
    closeModal();
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    showToast(debt.remainingAmount <= 0.005 && !hasSubs
      ? `Deuda "${debt.name}" marcada como saldada`
      : `Deuda "${debt.name}" actualizada`);
  };

  setTimeout(() => document.getElementById('edit-debt-name')?.focus(), 40);
}

function openEditSubDebtModal(debtId, subId) {
  const parent = debts.find(item => item.id === debtId);
  if (!parent || !Array.isArray(parent.subDebts)) return;
  const sub = parent.subDebts.find(item => item.id === subId);
  if (!sub) return;
  let selectedFreq = sub.frequency === 'monthly' ? 'monthly' : 'manual';

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="edit-sub-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
        <div class="modal-title">Editar concepto en "${esc(parent.name)}"</div>
        <div class="field-group">
          <label class="field-label" for="edit-sub-name">Nombre del concepto</label>
          <input class="input" id="edit-sub-name" type="text" maxlength="80" value="${esc(sub.name)}" placeholder="Nombre del concepto" />
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="edit-sub-remaining">Saldo pendiente (€)</label>
            <input class="input tabular" id="edit-sub-remaining" type="number" step="0.01" min="0" value="${sub.remainingAmount}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="edit-sub-original">Importe inicial (€)</label>
            <input class="input tabular" id="edit-sub-original" type="number" step="0.01" min="0" value="${sub.originalAmount}" />
          </div>
        </div>
        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="edit-sub-reduction">Se reduce cada vez (€)</label>
            <input class="input tabular" id="edit-sub-reduction" type="number" step="0.01" min="0" value="${sub.reductionAmount}" />
          </div>
          <div class="field-group ${selectedFreq !== 'monthly' ? 'hidden' : ''}" id="edit-sub-day-wrap">
            <label class="field-label" for="edit-sub-day">Día del mes (1–28)</label>
            <input class="input tabular" id="edit-sub-day" type="number" min="1" max="28" value="${sub.payDay}" />
          </div>
        </div>
        <div class="field-group">
          <span class="field-label">Modo de reducción</span>
          <div class="pill-row">
            <button class="choice-pill ${selectedFreq === 'monthly' ? 'selected' : ''}" type="button" data-edit-sub-freq="monthly">Automática mensual</button>
            <button class="choice-pill ${selectedFreq === 'manual' ? 'selected' : ''}" type="button" data-edit-sub-freq="manual">Manual (1 toque)</button>
          </div>
        </div>
        <div class="field-group">
          <label class="field-label" for="edit-sub-notes">Notas (opcional)</label>
          <input class="input" id="edit-sub-notes" type="text" maxlength="300" value="${esc(sub.notes)}" placeholder="Nota opcional..." />
        </div>
        <div class="modal-actions split">
          <button class="btn btn-ghost" id="edit-sub-delete" type="button" style="color:var(--rose)">Quitar</button>
          <div class="modal-actions-right">
            <button class="btn btn-ghost" id="edit-sub-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="edit-sub-save" type="button">Guardar</button>
          </div>
        </div>
      </div>
    </div>
  `;

  const dayWrap = document.getElementById('edit-sub-day-wrap');
  root.querySelectorAll('[data-edit-sub-freq]').forEach(btn => {
    btn.onclick = () => {
      selectedFreq = btn.dataset.editSubFreq === 'monthly' ? 'monthly' : 'manual';
      root.querySelectorAll('[data-edit-sub-freq]').forEach(b => b.classList.toggle('selected', b === btn));
      if (dayWrap) dayWrap.classList.toggle('hidden', selectedFreq !== 'monthly');
    };
  });

  document.getElementById('edit-sub-cancel').onclick = closeModal;
  document.getElementById('edit-sub-backdrop').onclick = e => {
    if (e.target.id === 'edit-sub-backdrop') closeModal();
  };

  document.getElementById('edit-sub-delete').onclick = () => {
    showConfirmDialog({
      title: 'Quitar concepto',
      message: `¿Seguro que quieres quitar "${sub.name}" de "${parent.name}"? El total de la deuda general se recalculará automáticamente.`,
      confirmLabel: 'Quitar',
      isDestructive: true,
      onConfirm: () => {
        parent.subDebts = parent.subDebts.filter(item => item.id !== subId);
        if (parent.subDebts.length > 0) {
          syncParentFromSubDebts(parent);
        }
        parent.updatedAtMillis = Date.now();
        saveDebts();
        scheduleDebtCloudSave(parent, true);
        renderDebtsTab();
    refreshDebtActiveCountHeader();
        showToast(`"${sub.name}" quitado`);
      }
    });
  };

  document.getElementById('edit-sub-save').onclick = () => {
    const name = (document.getElementById('edit-sub-name').value || '').trim().slice(0, 80);
    if (!name) {
      showToast('Escribe un nombre para el concepto');
      document.getElementById('edit-sub-name').focus();
      return;
    }
    const remaining = clamp(round2(Number(document.getElementById('edit-sub-remaining').value) || 0), 0, 1e7);
    const rawOrig = Number(document.getElementById('edit-sub-original').value);
    const original = Number.isFinite(rawOrig) && rawOrig >= 0 ? Math.max(round2(rawOrig), remaining) : remaining;
    const reduction = clamp(round2(Number(document.getElementById('edit-sub-reduction').value) || 0), 0, 1e7);
    const payDay = Math.round(clamp(Number(document.getElementById('edit-sub-day')?.value) || 1, 1, 28));
    sub.name = name;
    sub.remainingAmount = remaining;
    sub.originalAmount = original;
    sub.reductionAmount = reduction;
    sub.frequency = selectedFreq;
    sub.payDay = payDay;
    sub.notes = (document.getElementById('edit-sub-notes').value || '').trim().slice(0, 300);
    if (selectedFreq === 'monthly' && !sub.lastAppliedMonth) {
      sub.lastAppliedMonth = getCurrentMonthKey();
    }
    const subName = sub.name;
    const parentName = parent.name;
    syncParentFromSubDebts(parent);
    parent.updatedAtMillis = Date.now();
    const purged = purgeSettledDebts(true);
    const parentDeleted = purged.deletedDebtIds.includes(parent.id);
    const handled = parentDeleted || purged.updatedParents.some(p => p.id === parent.id);
    if (!handled) {
      saveDebts();
      scheduleDebtCloudSave(parent, true);
    }
    closeModal();
    renderDebtsTab();
    refreshDebtActiveCountHeader();
    if (parentDeleted) {
      showToast(`"${subName}" y "${parentName}" saldadas y eliminadas automáticamente`);
    } else if (purged.deletedSubNames.length > 0) {
      showToast(`"${subName}" saldada y eliminada automáticamente de "${parentName}"`);
    } else {
      showToast(`"${subName}" actualizado`);
    }
  };

  setTimeout(() => document.getElementById('edit-sub-name')?.focus(), 40);
}

function buildDebtTimelineData(debtList = debts, refDate = new Date()) {
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const nodes = [];
  let maxFinishMonths = 0;
  let maxFinishLabel = '';

  const safeList = Array.isArray(debtList) ? debtList : [];
  safeList.forEach(raw => {
    const d = normalizeDebt(raw);
    if (d.remainingAmount <= 0.005) return;
    if (d.subDebts && d.subDebts.length > 0) {
      d.subDebts.forEach(sub => {
        if (sub.remainingAmount <= 0.005 || sub.frequency !== 'monthly' || sub.reductionAmount <= 0) return;
        const safeDay = Math.round(clamp(Number(sub.payDay) || 1, 1, 28));
        let due = new Date(today.getFullYear(), today.getMonth(), safeDay);
        if (due < today) due = new Date(today.getFullYear(), today.getMonth() + 1, safeDay);
        const diffDays = Math.round((due - today) / 86400000);
        const steps = Math.ceil(sub.remainingAmount / sub.reductionAmount);
        if (steps > maxFinishMonths) {
          maxFinishMonths = steps;
          const t = new Date(today.getFullYear(), today.getMonth() + steps, 1);
          maxFinishLabel = `${MONTH_SUGGESTIONS[t.getMonth()] || ''} ${t.getFullYear()}`;
        }
        nodes.push({
          id: `${d.id}__${sub.id}`,
          kind: 'due',
          name: `${d.name} · ${sub.name}`,
          amount: round2(Math.min(sub.reductionAmount, sub.remainingAmount)),
          remaining: sub.remainingAmount,
          dateShort: `${safeDay} ${(MONTH_SUGGESTIONS[due.getMonth()] || '').slice(0, 3)}`,
          diffDays,
          stepsLeft: steps,
          payDay: safeDay
        });
      });
    } else if (d.frequency === 'monthly' && d.reductionAmount > 0) {
      const safeDay = Math.round(clamp(Number(d.payDay) || 1, 1, 28));
      let due = new Date(today.getFullYear(), today.getMonth(), safeDay);
      if (due < today) due = new Date(today.getFullYear(), today.getMonth() + 1, safeDay);
      const diffDays = Math.round((due - today) / 86400000);
      const steps = Math.ceil(d.remainingAmount / d.reductionAmount);
      if (steps > maxFinishMonths) {
        maxFinishMonths = steps;
        const t = new Date(today.getFullYear(), today.getMonth() + steps, 1);
        maxFinishLabel = `${MONTH_SUGGESTIONS[t.getMonth()] || ''} ${t.getFullYear()}`;
      }
      nodes.push({
        id: d.id,
        kind: 'due',
        name: d.name,
        amount: round2(Math.min(d.reductionAmount, d.remainingAmount)),
        remaining: d.remainingAmount,
        dateShort: `${safeDay} ${(MONTH_SUGGESTIONS[due.getMonth()] || '').slice(0, 3)}`,
        diffDays,
        stepsLeft: steps,
        payDay: safeDay
      });
    }
  });

  nodes.sort((a, b) => (a.diffDays - b.diffDays) || a.name.localeCompare(b.name));
  if (nodes.length > 0) {
    nodes.unshift({ id:'__today__', kind:'today', name:'Hoy', amount:0, remaining:0, dateShort:'Hoy', diffDays:0, stepsLeft:0, payDay:null });
  }
  if (nodes.length > 0 && maxFinishMonths > 0) {
    nodes.push({
      id: '__debt_free__',
      kind: 'free',
      name: 'Libre de deudas',
      amount: 0,
      remaining: 0,
      dateShort: maxFinishLabel || `${maxFinishMonths} m`,
      diffDays: maxFinishMonths * 30,
      stepsLeft: maxFinishMonths,
      payDay: null
    });
  }
  return nodes;
}

function buildDebtTimelineHtml(debtList = debts) {
  const nodes = buildDebtTimelineData(debtList);
  if (!nodes.length) return '';
  const debtProgress=computeAllDebtsSummary(), freeNode=nodes.find(node=>node.kind==='free');
  const freeLabel=freeNode?.dateShort||(debtProgress.maxMonthlySteps>0?`~${debtProgress.maxMonthlySteps} meses`:'Sin fecha estimable');
  return `
    <div class="debt-timeline-card flat-section">
      <div class="debt-timeline-head">
        <span class="debt-timeline-title">Línea de tiempo de vencimientos</span>
        ${renderHelpQBtn('Línea de tiempo', 'Desliza horizontalmente y toca cualquier punto para ver su próxima cuota y tu fecha estimada libre de deudas.')}
      </div>
      <div class="debt-free-progress" aria-label="Progreso global de deuda pagada">
        <div class="debt-free-progress-meta"><span>Camino para quedar libre</span><strong class="tabular">${formatPercent(debtProgress.globalPct)}%</strong></div>
        <div class="debt-free-progress-track"><i style="width:${clamp(debtProgress.globalPct,0,100)}%"></i></div>
        <div class="debt-free-progress-foot">${debtProgress.totalRemaining>0.005?`Fecha estimada · ${esc(freeLabel)}`:'¡Ya estás libre de deudas!'}</div>
      </div>
      <div class="debt-timeline-scroll" role="list" aria-label="Próximos vencimientos de deudas">
        <div class="debt-timeline-track">
          ${nodes.map((n, idx) => `
            <button type="button"
              class="debt-tl-node ${n.kind === 'today' ? 'is-today' : (n.kind === 'free' ? 'is-free' : (n.diffDays <= 7 ? 'is-soon' : ''))}"
              role="listitem"
              data-tl-idx="${idx}"
              data-tl-name="${esc(n.name)}"
              data-tl-kind="${n.kind}"
              data-tl-date="${esc(n.dateShort)}"
              data-tl-amt="${esc(n.kind === 'free' ? '0,00 €' : formatEuro(n.amount))}"
              data-tl-rem="${esc(formatEuro(n.remaining))}"
              data-tl-steps="${n.stepsLeft}">
              <span class="debt-tl-date tabular">${esc(n.dateShort)}</span>
              <span class="debt-tl-dot" aria-hidden="true"></span>
              <span class="debt-tl-amt tabular">${n.kind === 'free' ? '0 €' : (n.kind === 'today' ? 'HOY' : esc(formatEuro(n.amount)))}</span>
              <span class="debt-tl-name">${esc(n.name)}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="debt-tl-detail hidden" id="debt-tl-detail" role="status" aria-live="polite"></div>
    </div>
  `;
}

function refreshDebtActiveCountHeader() {
  const countEl = document.querySelector('#tab-deudas #toggle-debts-list .subtle-meta-text');
  if (!countEl) return;
  const activeCount = debts.filter(d => Number(d.remainingAmount) > 0.005).length;
  countEl.textContent = `${activeCount} ${activeCount === 1 ? 'activa' : 'activas'}`;
}

function renderDebtsTab() {
  const container = document.getElementById('tab-deudas');
  if (!container) return;
  const curMonth = getCurrentMonthKey();
  const isReadOnlyDebts = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('debts');

  const sortedDebts = getOrderedDebtsList(debts).sort((a, b) => {
    const paidA = computeDebtStats(a).isPaid;
    const paidB = computeDebtStats(b).isPaid;
    if (paidA !== paidB) return paidA ? 1 : -1;
    const getNextDue = debt => {
      const d = normalizeDebt(debt);
      if (d.remainingAmount <= 0.005) return null;
      const payDays = d.subDebts.length
        ? d.subDebts.filter(sub => sub.frequency === 'monthly' && sub.remainingAmount > 0.005).map(sub => sub.payDay)
        : (d.frequency === 'monthly' ? [d.payDay] : []);
      if (!payDays.length) return null;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      return payDays.map(payDay => {
        const day = Math.max(1, Math.min(28, Number(payDay) || 1));
        let due = new Date(today.getFullYear(), today.getMonth(), day);
        if (due < today) due = new Date(today.getFullYear(), today.getMonth() + 1, day);
        return due;
      }).sort((x, y) => x - y)[0];
    };
    const dueA = getNextDue(a);
    const dueB = getNextDue(b);
    if (dueA && dueB) return dueA - dueB;
    if (dueA) return -1;
    if (dueB) return 1;
    return 0;
  });

  const interestCandidates = sortedDebts
    .filter(debt => !computeDebtStats(debt).isPaid && Number(debt.interestRate) > 0)
    .sort((a, b) => Number(b.interestRate) - Number(a.interestRate));
  const topInterestDebtId = interestCandidates[0]?.id || null;

  const cardsHtml = sortedDebts.length === 0 ? `
    <div class="debt-empty-state empty-state-box">
      ${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('deudas') : ''}
      <div class="empty-state-title">Sin deudas registradas</div>
      <p class="empty-state-sub">Añade préstamos, tarjetas o financiaciones para seguir cada cuota y fecha de cierre.</p>
      <button class="btn btn-primary" id="btn-add-debt-empty" type="button">+ Añadir primera deuda</button>
    </div>
  ` : sortedDebts.map(d => {
    const st = computeDebtStats(d);
    const hasSubs = st.hasSubs;
    const sortedSubDebts = hasSubs ? [...d.subDebts].sort(compareSubDebtsByFinish) : [];
    const manualActiveSubs = hasSubs
      ? d.subDebts.filter(s => s.frequency !== 'monthly' && s.remainingAmount > 0.005 && s.reductionAmount > 0)
      : [];
    const batchSum = hasSubs
      ? round2(manualActiveSubs.reduce((acc, s) => acc + Math.min(s.remainingAmount, s.reductionAmount), 0))
      : round2(Math.min(d.remainingAmount, d.reductionAmount));
    const isManualDebt = !hasSubs && d.frequency !== 'monthly';
    const showParentDiscountRow = !st.isPaid && (hasSubs ? manualActiveSubs.length > 0 && batchSum > 0 : isManualDebt);
    const appliedThisMonth = !hasSubs && d.frequency === 'monthly' && d.lastAppliedMonth === curMonth;

    const subDebtsHtml = hasSubs ? `
      <div class="subdebts-section">
        <div class="subdebts-header">
          <span class="subdebts-title">Desglose de esta deuda (${st.activeSubsCount}/${d.subDebts.length} activas)</span>
        </div>
        ${sortedSubDebts.map(s => {
          const sst = computeSubDebtStats(s);
          const sStep = round2(Math.min(s.remainingAmount, s.reductionAmount));
          const sIsManual = s.frequency !== 'monthly';
          const sApplied = s.frequency === 'monthly' && s.lastAppliedMonth === curMonth;
          return `
            <div class="subdebt-item ${sst.isPaid ? 'is-paid' : ''}" data-sub-id="${esc(s.id)}">
              <div class="subdebt-head">
                <span class="subdebt-name-text">${esc(s.name)}</span>
                <div class="debt-head-right">
                  <div class="debt-badges">
                    ${sst.isPaid
                      ? `<span class="debt-badge debt-badge-paid">Cancelada</span>`
                      : (s.frequency === 'monthly'
                          ? `<span class="debt-meta-inline">Auto día ${s.payDay}${sApplied ? ' · aplicado' : ''}</span>`
                          : `<span class="debt-meta-inline">Manual</span>`)}
                  <span class="subdebt-bal tabular">${formatEuro(s.remainingAmount)}</span>
                  </div>
                  <div class="overflow-menu-wrap">
                    <button class="overflow-menu-btn" type="button" data-overflow-toggle aria-expanded="false" aria-label="Opciones de ${esc(s.name)}" title="Más opciones">${DOTS_ICON_SVG}</button>
                    <div class="overflow-menu-popover">
                      <button class="overflow-menu-item" type="button" data-sub-edit="${esc(s.id)}">
                        ${PENCIL_ICON_SVG}
                        Editar concepto
                      </button>
                      <button class="overflow-menu-item" type="button" data-sub-del="${esc(s.id)}" style="color:var(--rose)">
                        ${TRASH_ICON_SVG}
                        Eliminar concepto
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div class="subdebt-progress-bar">
                <div class="subdebt-progress-fill" style="width:${sst.pct}%"></div>
              </div>
              <div class="subdebt-meta-text tabular" style="font-size:0.72rem;color:var(--text-muted)">
                ${formatPercent(sst.pct)}% pagado · ${s.reductionAmount > 0 ? `reduce ${formatEuro(s.reductionAmount)}/vez · ` : ''}${esc(sst.payoffLabel)}
              </div>
              ${s.notes ? `<div class="subdebt-note-text">${esc(s.notes)}</div>` : ''}

              ${!sst.isPaid ? `
                <div class="subdebt-actions">
                  <div class="subdebt-actions-group">
                    ${sIsManual ? `
                      <button class="btn btn-tonal" type="button" data-sub-discount="${esc(s.id)}" ${sStep <= 0 ? 'disabled' : ''}>
                        ${sStep > 0 ? `Descontar ${formatEuro(sStep)}` : 'Sin reducción'}
                      </button>
                    ` : ''}
                    <button class="btn btn-ghost" type="button" data-sub-payoff="${esc(s.id)}" style="color:var(--secondary)">Liquidar</button>
                  </div>
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    ` : '';

    const isExpanded = !!(uiPrefs.expandedDebtIds && uiPrefs.expandedDebtIds[d.id]);
    return `
      <div class="swipe-card-shell" data-debt-shell="${esc(d.id)}" data-debt-id="${esc(d.id)}">
        ${!isReadOnlyDebts ? `
          <div class="swipe-card-underlay" aria-hidden="true">
            <div class="swipe-underlay-action is-edit">
              ${PENCIL_ICON_SVG}
              <span>Editar</span>
            </div>
            <div class="swipe-underlay-action is-delete">
              <span>Eliminar</span>
              ${TRASH_ICON_SVG}
            </div>
          </div>
        ` : ''}
        <article class="debt-card flat-row swipe-card-face ${st.isPaid ? 'is-paid' : ''} ${isExpanded ? 'is-expanded' : 'is-collapsed'}" data-debt-id="${esc(d.id)}">
          <div class="debt-card-head">
          <div class="debt-head-main" data-debt-toggle-head="${esc(d.id)}">
            <span class="debt-card-icon" aria-hidden="true">${renderCategoryIconSvg(d.name, 18)}</span>
            <button class="debt-collapse-btn" type="button" data-debt-toggle="${esc(d.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}" aria-label="${isExpanded ? 'Contraer deuda' : 'Desplegar deuda'}" title="${isExpanded ? 'Contraer' : 'Desplegar'}">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
            </button>
            <span class="debt-name-text">${esc(d.name)}</span>
            ${d.id === topInterestDebtId ? `<span class="debt-highest-interest-badge" title="Mayor tipo de interés registrado">${formatPercent(d.interestRate)}% interés</span>` : ""}
            ${st.isPaid ? '<span class="debt-badge debt-badge-paid debt-card-paid-badge">Saldada</span>' : ''}
          </div>
          <div class="debt-head-summary-right">
            <div class="debt-balance-big tabular" data-debt-toggle-area="${esc(d.id)}">${formatEuro(d.remainingAmount)}</div>
            <span class="debt-mini-ring" style="--debt-pct:${st.pct}%" role="img" aria-label="${formatPercent(st.pct)}% pagado"><span>${Math.round(st.pct)}%</span></span>
            <span class="debt-head-paid-pct tabular">${formatPercent(st.pct)}% pagado</span>
            <div class="debt-head-right">
              <div class="overflow-menu-wrap">
                <button class="overflow-menu-btn" type="button" data-overflow-toggle aria-expanded="false" aria-label="Opciones de ${esc(d.name)}" title="Más opciones">${DOTS_ICON_SVG}</button>
                <div class="overflow-menu-popover">
                  <button class="overflow-menu-item" type="button" data-debt-add-sub="${esc(d.id)}">
                    <svg class="ico" style="width:15px;height:15px" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>
                    Añadir concepto
                  </button>
                  <button class="overflow-menu-item" type="button" data-debt-edit="${esc(d.id)}">
                    ${PENCIL_ICON_SVG}
                    Editar deuda
                  </button>
                  <button class="overflow-menu-item" type="button" data-debt-del="${esc(d.id)}" style="color:var(--rose)">
                    ${TRASH_ICON_SVG}
                    Eliminar deuda
                  </button>
                </div>
              </div>
            </div>
          </div>
          ${buildDebtCardNextInstallmentHtml(d)}
          ${!st.isPaid ? `<span class="debt-finish-date-pill">${st.finishMonthKey ? `Fin estimado · ${esc(formatMonthKeyEs(st.finishMonthKey))}` : 'Fin estimado · sin fecha automática'}</span>` : ''}
        </div>
        <div class="debt-card-progress-mini" role="progressbar" aria-valuenow="${Math.round(st.pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(d.name)}: ${formatPercent(st.pct)}% pagado">
          <span style="width:${st.pct}%"></span>
        </div>
        ${buildDebtInstallmentDotsHtml(d, st)}

        <div class="debt-card-body">
          <div class="accordion-inner" style="display:flex;flex-direction:column;gap:0.75rem">
            <div class="debt-progress-wrap">
              <div class="debt-progress-top">
                
                ${hasSubs ? `<span class="subtle-meta-text">${d.subDebts.length} ${d.subDebts.length === 1 ? 'ítem' : 'ítems'}</span>` : ''}
              </div>
              <div class="debt-progress-bar" role="progressbar" aria-valuenow="${Math.round(st.pct)}" aria-valuemin="0" aria-valuemax="100" aria-label="${esc(d.name)}: ${formatPercent(st.pct)}% pagado">
                <div class="debt-progress-fill" style="width:${st.pct}%"></div>
              </div>
            </div>
            <div class="debt-card-eta-row tabular">
              <span class="debt-eta-text">${esc(st.payoffLabel)}</span>
              <span class="debt-meta-pct">${formatPercent(st.pct)}% pagado (${formatEuro(st.paid)} de ${formatEuro(d.originalAmount)})</span>
            </div>
            ${!hasSubs ? `
              <div class="debt-card-eta-row tabular" style="margin-top:-0.35rem">
                <span class="debt-meta-inline">${d.frequency === 'monthly' ? `Auto día ${d.payDay}${appliedThisMonth ? ' · aplicado' : ''}` : 'Manual'}</span>

                ${d.frequency === 'monthly' && st.finishMonthKey ? `<span>Últ. cuota: ${esc(formatMonthKeyEs(st.finishMonthKey))}</span>` : ''}
              </div>
            ` : ''}
            ${hasSubs ? `
              <div class="debt-rolled-summary cols-2 tabular">
                <div class="debt-rolled-cell">
                  <span class="debt-rolled-label">Inicial total</span>
                  <span class="debt-rolled-val" data-rolled="original">${formatEuro(d.originalAmount)}</span>
                </div>
                <div class="debt-rolled-cell">
                  <span class="debt-rolled-label">Cuotas activas</span>
                  <span class="debt-rolled-val" data-rolled="reduction">${formatEuro(d.reductionAmount)}</span>
                </div>
              </div>
              ${d.notes ? `<div class="debt-note-text">${esc(d.notes)}</div>` : ''}
              ${subDebtsHtml}
            ` : `
              <div class="debt-rolled-summary cols-2 tabular">
                <div class="debt-rolled-cell">
                  <span class="debt-rolled-label">Inicial</span>
                  <span class="debt-rolled-val" data-rolled="original">${formatEuro(d.originalAmount)}</span>
                </div>
                <div class="debt-rolled-cell">
                  <span class="debt-rolled-label">Reduce / vez</span>
                  <span class="debt-rolled-val" data-rolled="reduction">${formatEuro(d.reductionAmount)}</span>
                </div>
              </div>
              ${d.notes ? `<div class="debt-note-text">${esc(d.notes)}</div>` : ''}
            `}

            ${showParentDiscountRow ? `
              <div class="debt-actions-row">
                <div class="debt-actions-left">
                  <button class="btn btn-tonal" type="button" data-debt-discount="${esc(d.id)}" ${batchSum <= 0 ? 'disabled' : ''}>
                    ${hasSubs
                      ? `Descontar cuotas (${formatEuro(batchSum)})`
                      : (batchSum > 0 ? `Descontar ${formatEuro(batchSum)}` : 'Sin reducción')}
                  </button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      </article>
      </div>
    `;
  }).join('');

  const debtsSectionOpen = Boolean(uiPrefs.debtsExpanded);
  container.innerHTML = `
    <div class="salary-grid">
      <div class="stack">
        ${buildDebtTimelineHtml(debts)}
        <div class="card flat-section allow-popover-overflow">
          <div class="card-header" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem">
            <div style="display:flex;align-items:center;gap:0.5rem;min-width:0;cursor:pointer;flex:1" id="toggle-debts-list">
              <div class="card-header-title">Deudas</div>
              <span class="subtle-meta-text tabular">${debts.filter(d => d.remainingAmount > 0.005).length} ${debts.filter(d => d.remainingAmount > 0.005).length === 1 ? 'activa' : 'activas'}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
              <button class="btn btn-primary" id="btn-add-debt" type="button" style="min-height:44px;padding:0.35rem 0.85rem">+ Nueva deuda</button>
              <svg class="ico collapse-chevron ${debtsSectionOpen ? 'open' : ''}" id="toggle-debts-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted);cursor:pointer">
                <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
              </svg>
            </div>
          </div>
          <div class="accordion-body ${debtsSectionOpen ? '' : 'is-collapsed'}" id="debts-collapse">
            <div class="accordion-inner">
              <div class="debt-toolbar-card" style="display:flex;align-items:center;justify-content:space-between;gap:0.45rem;flex-wrap:wrap;padding:0.35rem 1rem 0.15rem">
                <div class="budget-mode-seg" role="radiogroup" aria-label="Orden de deudas">
                  <button type="button" class="${(uiPrefs.debtSortMode !== 'AMOUNT' && uiPrefs.debtSortMode !== 'CUSTOM') ? 'active' : ''}" data-debt-sort="FINISH">Plazo</button>
                  <button type="button" class="${uiPrefs.debtSortMode === 'AMOUNT' ? 'active' : ''}" data-debt-sort="AMOUNT" title="Ordenar de menor a mayor saldo restante">Menor importe</button>
                  <button type="button" class="${uiPrefs.debtSortMode === 'CUSTOM' ? 'active' : ''}" data-debt-sort="CUSTOM" title="Orden manual (mantén apretado y arrastra)">Manual</button>
                </div>
              </div>
              <div class="debt-flat-list">
                ${cardsHtml}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div id="debt-ledger-host">${buildDebtLedgerHtml()}</div>
    </div>
  `;

  // Interactive debt timeline detail popover
  const tlDetail = document.getElementById('debt-tl-detail');
  let activeTlIdx = -1;
  container.querySelectorAll('.debt-tl-node').forEach(node => {
    node.onclick = () => {
      const idx = Number(node.dataset.tlIdx);
      if (!tlDetail) return;
      if (activeTlIdx === idx) {
        activeTlIdx = -1;
        container.querySelectorAll('.debt-tl-node').forEach(n => n.classList.remove('is-selected'));
        tlDetail.classList.add('hidden');
        return;
      }
      activeTlIdx = idx;
      container.querySelectorAll('.debt-tl-node').forEach(n => n.classList.toggle('is-selected', Number(n.dataset.tlIdx) === idx));
      if (node.dataset.tlKind === 'free') {
        tlDetail.innerHTML = `<strong>${esc(node.dataset.tlName)}</strong><span class="tabular">Fecha estimada: ${esc(node.dataset.tlDate)} (${esc(node.dataset.tlSteps)} cuotas restantes)</span>`;
      } else {
        tlDetail.innerHTML = `<strong>${esc(node.dataset.tlName)}</strong><span class="tabular">Próxima cuota: ${esc(node.dataset.tlAmt)} · ${esc(node.dataset.tlDate)} · Pendiente: ${esc(node.dataset.tlRem)}</span>`;
      }
      tlDetail.classList.remove('hidden');
    };
  });

  const toggleDebtsBtn = document.getElementById('toggle-debts-list');
  const chevClickEl = document.getElementById('toggle-debts-chevron');
  const doToggleDebts = () => {
    uiPrefs.debtsExpanded = !Boolean(uiPrefs.debtsExpanded);
    saveUiPrefs();
    const bodyEl = document.getElementById('debts-collapse');
    const chevEl = document.getElementById('toggle-debts-chevron');
    if (bodyEl) bodyEl.classList.toggle('is-collapsed', !uiPrefs.debtsExpanded);
    if (chevEl) chevEl.classList.toggle('open', uiPrefs.debtsExpanded);
  };
  if (toggleDebtsBtn) toggleDebtsBtn.onclick = doToggleDebts;
  if (chevClickEl) chevClickEl.onclick = e => { e.stopPropagation(); doToggleDebts(); };

  container.querySelectorAll('[data-debt-sort]').forEach(btn => {
    btn.onclick = () => {
      const m = btn.dataset.debtSort;
      uiPrefs.debtSortMode = (m === 'AMOUNT' || m === 'CUSTOM') ? m : 'FINISH';
      if (uiPrefs.debtSortMode === 'CUSTOM' && (!Array.isArray(uiPrefs.debtOrder) || uiPrefs.debtOrder.length === 0)) {
        uiPrefs.debtOrder = sortedDebts.map(item => item.id);
      }
      saveUiPrefs();
      renderDebtsTab();
    refreshDebtActiveCountHeader();
    };
  });

  const addBtn = document.getElementById('btn-add-debt');
  if (addBtn) addBtn.onclick = openAddDebtModal;
  const addEmptyBtn = document.getElementById('btn-add-debt-empty');
  if (addEmptyBtn) addEmptyBtn.onclick = openAddDebtModal;

  bindDebtLedgerEvents();

  const debtListEl = container.querySelector('.debt-flat-list');
  const confirmDeleteDebtById = (debtId, debtObj) => {
    if (!debtObj) return;
    showConfirmDialog({
      title: '¿Eliminar deuda?',
      message: `¿Seguro que quieres eliminar "${debtObj.name}"${debtObj.subDebts.length ? ' junto con todo su desglose' : ''}? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar',
      isDestructive: true,
      onConfirm: () => {
        debts = debts.filter(item => item.id !== debtId);
        if (Array.isArray(uiPrefs.debtOrder)) {
          uiPrefs.debtOrder = uiPrefs.debtOrder.filter(id => id !== debtId);
        }
        if (uiPrefs.expandedDebtIds && uiPrefs.expandedDebtIds[debtId]) {
          delete uiPrefs.expandedDebtIds[debtId];
        }
        saveUiPrefs();
        saveDebts();
        if (cloudState.user) deleteDebtFromCloud(debtId);
        renderDebtsTab();
    refreshDebtActiveCountHeader();
        showToast('Deuda eliminada');
      }
    });
  };

  container.querySelectorAll('.debt-card').forEach(card => {
    const debtId = card.dataset.debtId;
    const debt = debts.find(item => item.id === debtId);
    if (!debt) return;
    const shell = card.closest('.swipe-card-shell') || card;

    const toggleThisDebt = () => {
      if (!uiPrefs.expandedDebtIds || typeof uiPrefs.expandedDebtIds !== 'object') uiPrefs.expandedDebtIds = {};
      const nextOpen = !uiPrefs.expandedDebtIds[debtId];
      uiPrefs.expandedDebtIds[debtId] = nextOpen;
      saveUiPrefs();
      card.classList.toggle('is-expanded', nextOpen);
      card.classList.toggle('is-collapsed', !nextOpen);
      const tBtn = card.querySelector('[data-debt-toggle]');
      if (tBtn) {
        tBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        tBtn.setAttribute('aria-label', nextOpen ? 'Contraer deuda' : 'Desplegar deuda');
        tBtn.setAttribute('title', nextOpen ? 'Contraer' : 'Desplegar');
      }
    };

    const toggleHead = card.querySelector('[data-debt-toggle-head]');
    if (toggleHead) toggleHead.onclick = toggleThisDebt;
    const toggleArea = card.querySelector('[data-debt-toggle-area]');
    if (toggleArea) toggleArea.onclick = toggleThisDebt;

    const editBtn = card.querySelector('[data-debt-edit]');
    if (editBtn) {
      editBtn.onclick = e => {
        e.stopPropagation();
        openEditDebtModal(debtId);
      };
    }

    const delBtn = card.querySelector('[data-debt-del]');
    if (delBtn) {
      delBtn.onclick = e => {
        e.stopPropagation();
        confirmDeleteDebtById(debtId, debt);
      };
    }

    if (typeof bindCardGestureSuite === 'function') {
      const dst = computeDebtStats(debt);
      bindCardGestureSuite({
        surfaceEl: card,
        rowEl: shell,
        listContainerEl: debtListEl,
        siblingSelector: '.swipe-card-shell[data-debt-id]',
        ignoreClosest: '.overflow-menu-wrap, .row-action-btns, .subdebt-item, input, textarea, select, a, button:not(.debt-collapse-btn)',
        enableSwipe: !isReadOnlyDebts,
        enableLongPress: true,
        enableReorder: !isReadOnlyDebts && sortedDebts.length > 1,
        onSwipeEdit: () => openEditDebtModal(debtId),
        onSwipeDelete: () => confirmDeleteDebtById(debtId, debt),
        onHoldPreviewStart: () => {
          if (typeof showLongPressPreview !== 'function') return;
          const badgeText = dst.isPaid
            ? 'Pagada'
            : (debt.frequency === 'monthly' ? `Día ${debt.payDay}` : 'Manual');
          showLongPressPreview({
            title: debt.name,
            badge: badgeText,
            mainAmount: formatEuro(debt.remainingAmount),
            subtitle: dst.payoffLabel,
            progressPct: dst.pct,
            progressTone: dst.isPaid ? 'secondary' : 'primary',
            rows: [
              { label: 'Inicial', value: formatEuro(debt.originalAmount) },
              { label: 'Pagado', value: formatEuro(dst.paid) },
              { label: debt.subDebts?.length ? 'Desglose' : 'Cuota / vez', value: debt.subDebts?.length ? `${dst.activeSubsCount}/${debt.subDebts.length} activas` : formatEuro(debt.reductionAmount) }
            ],
            note: debt.notes || '',
            hint: (!isReadOnlyDebts && sortedDebts.length > 1) ? 'Suelta para cerrar · Arrastra para reordenar' : 'Suelta para cerrar'
          });
        },
        onHoldPreviewEnd: () => {
          if (typeof hideLongPressPreview === 'function') hideLongPressPreview();
        },
        onReorderComplete: (fromIdx, toIdx) => {
          const orderedIds = sortedDebts.map(item => item.id);
          if (fromIdx < 0 || fromIdx >= orderedIds.length || toIdx < 0 || toIdx >= orderedIds.length) return;
          const [movedId] = orderedIds.splice(fromIdx, 1);
          orderedIds.splice(toIdx, 0, movedId);
          uiPrefs.debtOrder = orderedIds;
          uiPrefs.debtSortMode = 'CUSTOM';
          const byId = new Map(debts.map(item => [item.id, item]));
          const reordered = orderedIds.map(id => byId.get(id)).filter(Boolean);
          debts.forEach(item => { if (!orderedIds.includes(item.id)) reordered.push(item); });
          debts = reordered;
          saveDebts();
          saveUiPrefs();
          renderDebtsTab();
    refreshDebtActiveCountHeader();
          showToast('Orden de deudas guardado');
        }
      });
    }

    card.querySelectorAll('[data-debt-add-sub]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        openAddSubDebtModal(debtId);
      };
    });

    card.querySelectorAll('.subdebt-item').forEach(subEl => {
      const subId = subEl.dataset.subId;
      const sub = debt.subDebts?.find(item => item.id === subId);

      const sEdit = subEl.querySelector('[data-sub-edit]');
      if (sEdit) sEdit.onclick = () => openEditSubDebtModal(debtId, subId);

      const sDel = subEl.querySelector('[data-sub-del]');
      if (sDel && sub) {
        sDel.onclick = e => {
          e.stopPropagation();
          showConfirmDialog({
            title: '¿Eliminar concepto?',
            message: `¿Seguro que quieres eliminar "${sub.name}" de "${debt.name}"? El total de la deuda general se recalculará automáticamente.`,
            confirmLabel: 'Eliminar',
            isDestructive: true,
            onConfirm: () => {
              debt.subDebts = debt.subDebts.filter(item => item.id !== subId);
              if (debt.subDebts.length > 0) {
                syncParentFromSubDebts(debt);
              }
              debt.updatedAtMillis = Date.now();
              saveDebts();
              scheduleDebtCloudSave(debt, true);
              renderDebtsTab();
    refreshDebtActiveCountHeader();
              showToast(`"${sub.name}" eliminado`);
            }
          });
        };
      }

      const sDisc = subEl.querySelector('[data-sub-discount]');
      if (sDisc) sDisc.onclick = () => applySubDebtReduction(debtId, subId);

      const sPay = subEl.querySelector('[data-sub-payoff]');
      if (sPay) sPay.onclick = () => markSubDebtPaid(debtId, subId);
    });

    const discountBtn = card.querySelector('[data-debt-discount]');
    if (discountBtn) {
      discountBtn.onclick = () => applySingleDebtReduction(debtId);
    }
  });
}

