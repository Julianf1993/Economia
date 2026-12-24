// =========================================================
// TAB 3: AHORROS Y METAS
// =========================================================
const SAVINGS_TEMPLATES = [
  {
    key: 'emergency',
    icon: '🛡️',
    name: 'Fondo de emergencia',
    category: 'emergencia',
    priority: 'high',
    desc: 'Colchón tranquilo para imprevistos (3 a 6 meses)',
    suggestTargetFromExpenseMonths: 3
  },
  {
    key: 'travel',
    icon: '✈️',
    name: 'Vacaciones / Viaje',
    category: 'viajes',
    priority: 'medium',
    desc: 'Escapada o viaje planificado sin tirar de tarjeta',
    defaultTarget: 1800
  },
  {
    key: 'home',
    icon: '🏠',
    name: 'Hogar / Entrada vivienda',
    category: 'hogar',
    priority: 'high',
    desc: 'Reforma, muebles o entrada de casa a medio plazo',
    defaultTarget: 15000
  },
  {
    key: 'invest',
    icon: '📈',
    name: 'Hucha inversión',
    category: 'inversion',
    priority: 'medium',
    desc: 'Capital reservado sin tope fijo para invertir',
    defaultTarget: 0
  }
];

function formatYearMonthLabel(ym) {
  if (!/^\d{4}-\d{2}$/.test(ym || '')) return '';
  const [yStr, mStr] = ym.split('-');
  const mIdx = Number(mStr) - 1;
  const mName = MONTH_SUGGESTIONS[mIdx] || mStr;
  return `${mName.slice(0, 3)} ${yStr}`;
}

function computeSavingsGoalStats(goal) {
  const g = normalizeSavingsGoal(goal);
  const hasTarget = g.targetAmount > 0.005;
  const remaining = hasTarget ? round2(Math.max(0, g.targetAmount - g.currentAmount)) : 0;
  const isCompleted = hasTarget && g.currentAmount >= g.targetAmount - 0.005;
  const pct = hasTarget ? clamp(round2((g.currentAmount / g.targetAmount) * 100), 0, 100) : 100;
  let monthsToGoal = null;
  let etaLabel = '';
  let etaDateLabel = '';

  if (isCompleted) {
    monthsToGoal = 0;
    etaLabel = 'Meta alcanzada';
  } else if (!hasTarget) {
    etaLabel = g.monthlyContribution > 0 ? `+${formatEuro(g.monthlyContribution)}/mes` : 'Hucha abierta';
  } else if (g.monthlyContribution > 0) {
    monthsToGoal = Math.ceil(remaining / g.monthlyContribution);
    const now = new Date();
    const etaDate = new Date(now.getFullYear(), now.getMonth() + monthsToGoal, 1);
    const etaYm = `${etaDate.getFullYear()}-${String(etaDate.getMonth() + 1).padStart(2, '0')}`;
    etaDateLabel = formatYearMonthLabel(etaYm);
    etaLabel = monthsToGoal === 1 ? `1 mes (${etaDateLabel})` : `~${monthsToGoal} meses (${etaDateLabel})`;
  } else if (g.targetDate) {
    etaDateLabel = formatYearMonthLabel(g.targetDate);
    const now = new Date();
    const [ty, tm] = g.targetDate.split('-').map(Number);
    const diffMonths = (ty - now.getFullYear()) * 12 + (tm - (now.getMonth() + 1));
    if (diffMonths > 0) {
      const neededPerMonth = round2(remaining / diffMonths);
      etaLabel = `Objetivo ${formatYearMonthLabel(g.targetDate)} (${formatEuro(neededPerMonth)}/mes)`;
    } else {
      etaLabel = `Objetivo ${formatYearMonthLabel(g.targetDate)}`;
    }
  } else {
    etaLabel = `Faltan ${formatEuro(remaining)}`;
  }

  return { hasTarget, remaining, isCompleted, pct, monthsToGoal, etaLabel, etaDateLabel };
}

function computeSavingsOverview() {
  const sm = computeSalaryMetrics(financeState);
  const bm = computeMonthlyMetrics(financeState, sm.activeSyncedIncome);
  const netIncome = round2(sm.activeSyncedIncome);
  const currentMonthExpense = round2(bm.monthTotals[0] ?? 0);
  const validMonthExpenses = bm.monthTotals.filter(v => Number.isFinite(v) && v > 0);
  const avgExpense = validMonthExpenses.length > 0
    ? round2(validMonthExpenses.reduce((a, b) => a + b, 0) / validMonthExpenses.length)
    : currentMonthExpense;
  const monthlyFree = round2(netIncome - currentMonthExpense);
  const effectiveFree = netIncome > 0
    ? round2(netIncome - (avgExpense > 0 ? avgExpense : currentMonthExpense))
    : 0;

  let totalSaved = 0;
  let emergencySaved = 0;
  let withTargetSaved = 0;
  let withTargetSum = 0;
  let allGoalsProgressSaved = 0;
  let allGoalsProgressTarget = 0;
  let plannedMonthly = 0;
  let activeCount = 0;
  let completedCount = 0;
  let datedRequiredMonthly = 0;
  let datedGoalCount = 0;
  let undatedRemaining = 0;
  const nowDate = new Date();

  savingsGoals.forEach(raw => {
    const g = normalizeSavingsGoal(raw);
    const st = computeSavingsGoalStats(g);
    totalSaved = round2(totalSaved + g.currentAmount);
    allGoalsProgressSaved = round2(allGoalsProgressSaved + (st.hasTarget ? Math.min(g.currentAmount, g.targetAmount) : g.currentAmount));
    allGoalsProgressTarget = round2(allGoalsProgressTarget + (st.hasTarget ? g.targetAmount : g.currentAmount));
    if (g.category === 'emergencia') emergencySaved = round2(emergencySaved + g.currentAmount);
    if (st.hasTarget) {
      withTargetSaved = round2(withTargetSaved + Math.min(g.currentAmount, g.targetAmount));
      withTargetSum = round2(withTargetSum + g.targetAmount);
    }
    if (st.isCompleted) {
      completedCount++;
    } else {
      activeCount++;
      plannedMonthly = round2(plannedMonthly + g.monthlyContribution);
      if (st.hasTarget && st.remaining > 0) {
        if (g.targetDate && /^\d{4}-\d{2}$/.test(g.targetDate)) {
          const [ty, tm] = g.targetDate.split('-').map(Number);
          const diffMonths = Math.max(1, (ty - nowDate.getFullYear()) * 12 + (tm - (nowDate.getMonth() + 1)));
          datedRequiredMonthly = round2(datedRequiredMonthly + (st.remaining / diffMonths));
          datedGoalCount++;
        } else {
          undatedRemaining = round2(undatedRemaining + st.remaining);
        }
      }
    }
  });

  const totalRemaining = round2(Math.max(0, withTargetSum - withTargetSaved));
  const globalPct = withTargetSum > 0 ? clamp(round2((withTargetSaved / withTargetSum) * 100), 0, 100) : (totalSaved > 0 ? 100 : 0);
  const allGoalsGlobalPct = allGoalsProgressTarget > 0 ? clamp(round2((allGoalsProgressSaved / allGoalsProgressTarget) * 100), 0, 100) : 0;

  // Compute monthly recommendation to reach the remaining target amount
  let recommendedMonthly = 0;
  let recommendedMonths = null;
  let adviceBadge = '';
  let adviceBadgeWarn = false;
  let adviceHeadline = '';
  let adviceDesc = '';
  let paceOptions = [];

  if (totalRemaining > 0) {
    let undatedMonthly = 0;
    if (undatedRemaining > 0) {
      const pace6 = round2(undatedRemaining / 6);
      const pace12 = round2(undatedRemaining / 12);
      const pace18 = round2(undatedRemaining / 18);
      const pace24 = round2(undatedRemaining / 24);
      if (effectiveFree > 0) {
        const marginAfterDated = Math.max(0, round2(effectiveFree - datedRequiredMonthly));
        const sustainableCap = round2(marginAfterDated * 0.55);
        if (undatedRemaining <= 300) {
          undatedMonthly = round2(undatedRemaining / 3);
        } else if (sustainableCap >= pace6) {
          undatedMonthly = pace6;
        } else if (sustainableCap >= pace12) {
          undatedMonthly = pace12;
        } else if (sustainableCap >= pace24 && sustainableCap > 0) {
          undatedMonthly = sustainableCap;
        } else {
          undatedMonthly = pace18;
        }
      } else {
        undatedMonthly = undatedRemaining <= 300 ? round2(undatedRemaining / 3) : pace12;
      }
    }

    recommendedMonthly = round2(datedRequiredMonthly + undatedMonthly);
    if (recommendedMonthly > totalRemaining) recommendedMonthly = totalRemaining;
    recommendedMonths = recommendedMonthly > 0 ? Math.max(1, Math.ceil(totalRemaining / recommendedMonthly)) : null;

    const etaDate = recommendedMonths
      ? new Date(nowDate.getFullYear(), nowDate.getMonth() + recommendedMonths, 1)
      : null;
    const etaYm = etaDate ? `${etaDate.getFullYear()}-${String(etaDate.getMonth() + 1).padStart(2, '0')}` : '';
    const etaWord = recommendedMonths === 1 ? '1 mes' : `${recommendedMonths} meses`;

    adviceHeadline = `Separa ${formatEuro(recommendedMonthly)}/mes`;

    if (effectiveFree > 0 && recommendedMonthly > effectiveFree) {
      adviceBadge = 'Ajustar plazo o gasto';
      adviceBadgeWarn = true;
      adviceDesc = `Para juntar los ${formatEuro(totalRemaining)} restantes en ~${etaWord}, esta cuota supera tu margen libre estimado (${formatEuro(effectiveFree)}/mes). Puedes elegir un ritmo de 18–24 meses para ir más holgado.`;
    } else if (datedGoalCount > 0 && undatedRemaining <= 0) {
      adviceBadge = `En ${etaWord} (${formatYearMonthLabel(etaYm)})`;
      adviceDesc = `Calculado según tus fechas objetivo para reunir los ${formatEuro(totalRemaining)} restantes y alcanzar ${formatEuro(withTargetSum)}.`;
    } else if (effectiveFree > 0) {
      const pctOfIncome = netIncome > 0 ? Math.round((recommendedMonthly / netIncome) * 100) : null;
      adviceBadge = `En ~${etaWord} (${formatYearMonthLabel(etaYm)})`;
      adviceDesc = `Para juntar los ${formatEuro(totalRemaining)} restantes y llegar a ${formatEuro(withTargetSum)}.${pctOfIncome !== null ? ` Equivale al ${pctOfIncome}% de tu ingreso neto y te deja margen libre (${formatEuro(effectiveFree)}/mes disponibles).` : ''}`;
    } else {
      adviceBadge = `Ritmo de ${etaWord}`;
      adviceDesc = `Aportando ${formatEuro(recommendedMonthly)} cada mes completarás los ${formatEuro(totalRemaining)} que te faltan para llegar a ${formatEuro(withTargetSum)} hacia ${formatYearMonthLabel(etaYm)}.`;
    }

    paceOptions = [
      { label: 'Rápido · 6m', amount: round2(totalRemaining / 6), months: 6 },
      { label: 'Equilibrado · 12m', amount: round2(totalRemaining / 12), months: 12 },
      { label: 'Suave · 24m', amount: round2(totalRemaining / 24), months: 24 }
    ];
    const closestPace = paceOptions.reduce((best, opt) =>
      Math.abs(opt.amount - recommendedMonthly) < Math.abs(best.amount - recommendedMonthly) ? opt : best
    , paceOptions[1]);
    closestPace.suggested = true;
  } else if (savingsGoals.length > 0) {
    if (netIncome > 0) {
      const minSug = round2(netIncome * 0.15);
      const maxSug = round2(netIncome * 0.20);
      adviceHeadline = `Separa ${formatEuro(minSug)} – ${formatEuro(maxSug)}/mes`;
      adviceBadge = '15%–20% de tu ingreso';
      adviceDesc = 'Tus metas con tope fijo ya están completadas. Mantén este hábito mensual en una hucha abierta o crea un nuevo objetivo.';
    } else {
      adviceHeadline = '¡Metas con objetivo completadas!';
      adviceBadge = 'Al día';
      adviceDesc = 'Ya alcanzaste el monto de tus metas fijas. Puedes seguir sumando a tus huchas abiertas o definir un nuevo objetivo.';
    }
  } else if (netIncome > 0) {
    const minSug = round2(netIncome * 0.15);
    const maxSug = round2(netIncome * 0.20);
    adviceHeadline = `Separa entre ${formatEuro(minSug)} y ${formatEuro(maxSug)}/mes`;
    adviceBadge = '15%–20% recomendado';
    adviceDesc = `Según tu ingreso neto (${formatEuro(netIncome)}/mes). Crea una meta con el monto que quieres alcanzar y calcularemos la cuota mensual exacta.`;
  } else {
    adviceHeadline = 'Define tu monto objetivo';
    adviceBadge = 'Calculadora de cuota';
    adviceDesc = 'Crea una meta con el importe que quieres juntar y te aconsejaremos exactamente cuánto separar cada mes.';
  }

  return {
    netIncome,
    currentMonthExpense,
    avgExpense,
    monthlyFree,
    effectiveFree,
    totalSaved,
    allGoalsGlobalPct,
    emergencySaved,
    withTargetSum,
    totalRemaining,
    globalPct,
    plannedMonthly,
    activeCount,
    completedCount,
    recommendedMonthly,
    recommendedMonths,
    adviceBadge,
    adviceBadgeWarn,
    adviceHeadline,
    adviceDesc,
    paceOptions
  };
}

function sortSavingsGoalsList(list, sortMode) {
  const prioWeight = { high: 0, medium: 1, low: 2 };
  return [...list].sort((a, b) => {
    const sa = computeSavingsGoalStats(a);
    const sb = computeSavingsGoalStats(b);
    if (sa.isCompleted !== sb.isCompleted) return sa.isCompleted ? 1 : -1;
    if (sortMode === 'PROGRESS') {
      if (Math.abs(sb.pct - sa.pct) > 0.01) return sb.pct - sa.pct;
      return sa.remaining - sb.remaining;
    }
    if (sortMode === 'BALANCE') {
      if (Math.abs(b.currentAmount - a.currentAmount) > 0.01) return b.currentAmount - a.currentAmount;
      return (prioWeight[a.priority] ?? 1) - (prioWeight[b.priority] ?? 1);
    }
    const pa = prioWeight[a.priority] ?? 1;
    const pb = prioWeight[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    return (b.updatedAtMillis || 0) - (a.updatedAtMillis || 0);
  });
}

function pushSavingsUndo(label, goalId, prevGoalSnapshot) {
  lastSavingsUndo = {
    label,
    goalId,
    snapshot: prevGoalSnapshot ? clone(prevGoalSnapshot) : null,
    at: Date.now()
  };
}

function undoLastSavingsAction() {
  if (!lastSavingsUndo) return;
  const u = lastSavingsUndo;
  lastSavingsUndo = null;
  if (u.snapshot) {
    const idx = savingsGoals.findIndex(g => g.id === u.goalId);
    const restored = normalizeSavingsGoal({ ...u.snapshot, updatedAtMillis: Date.now() });
    if (idx >= 0) savingsGoals[idx] = restored;
    else savingsGoals.unshift(restored);
    saveSavingsGoals();
    if (cloudState.user) scheduleSavingsCloudSave(restored, true);
  }
  renderSavingsTab();
  showToast('Último movimiento deshecho');
}

function applySavingsMovement(goalId, delta) {
  const idx = savingsGoals.findIndex(g => g.id === goalId);
  if (idx < 0) return;
  const cur = normalizeSavingsGoal(savingsGoals[idx]);
  const amount = round2(Number(delta));
  if (!Number.isFinite(amount) || amount === 0) return;

  const nextAmount = clamp(round2(cur.currentAmount + amount), 0, 1e7);
  if (Math.abs(nextAmount - cur.currentAmount) < 0.005) {
    showToast(amount < 0 ? 'La hucha ya está en 0,00 €' : 'Sin cambios');
    return;
  }

  pushSavingsUndo(`${amount > 0 ? '+' : '−'}${formatEuro(Math.abs(amount))} en ${cur.name}`, cur.id, cur);
  const movementAt = Date.now();
  const movementDate = new Date(movementAt);
  const movementMonth = movementDate.getFullYear() + '-' + String(movementDate.getMonth() + 1).padStart(2, '0');
  const updated = normalizeSavingsGoal({
    ...cur,
    currentAmount: nextAmount,
    movementHistory: [...(Array.isArray(cur.movementHistory) ? cur.movementHistory : []), { month: movementMonth, delta: amount, atMillis: movementAt }].slice(-120),
    updatedAtMillis: movementAt
  });
  savingsGoals[idx] = updated;
  saveSavingsGoals();
  if (cloudState.user) scheduleSavingsCloudSave(updated, true);
  renderSavingsTab();

  const st = computeSavingsGoalStats(updated);
  if (amount > 0 && st.isCompleted && cur.currentAmount < cur.targetAmount - 0.005) {
    if (typeof triggerAchievementCelebration === 'function') {
      triggerAchievementCelebration(`goal_${updated.id}`, `¡Objetivo "${updated.name}" completado al 100 %!`);
    } else {
      showToast(`¡Objetivo "${updated.name}" completado!`);
    }
  } else {
    showToast(amount > 0
      ? `+${formatEuro(round2(nextAmount - cur.currentAmount))} añadidos a "${updated.name}"`
      : `−${formatEuro(round2(cur.currentAmount - nextAmount))} retirados de "${updated.name}"`);
  }
}

function openSavingsMovementModal(goalId, initialMode = 'deposit') {
  const goal = savingsGoals.find(g => g.id === goalId);
  if (!goal) return;
  const g = normalizeSavingsGoal(goal);
  const st = computeSavingsGoalStats(g);
  let mode = initialMode === 'withdraw' ? 'withdraw' : 'deposit';

  const root = document.getElementById('modal-root');
  function draw() {
    const isDeposit = mode === 'deposit';
    const quickPresets = isDeposit
      ? [
          { label: '+25 €', val: 25 },
          { label: '+50 €', val: 50 },
          { label: '+100 €', val: 100 },
          ...(g.monthlyContribution > 0 ? [{ label: `Aporte (${formatEuro(g.monthlyContribution)})`, val: g.monthlyContribution }] : []),
          ...(st.hasTarget && st.remaining > 0 ? [{ label: `Completar (${formatEuro(st.remaining)})`, val: st.remaining }] : [])
        ]
      : [
          { label: '−25 €', val: 25 },
          { label: '−50 €', val: 50 },
          { label: '−100 €', val: 100 },
          ...(g.currentAmount > 0 ? [{ label: `Todo (${formatEuro(g.currentAmount)})`, val: g.currentAmount }] : [])
        ];

    root.innerHTML = `
      <div class="modal-backdrop" id="sav-move-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:420px">
          <div class="modal-title">${esc(g.icon)} ${esc(g.name)}</div>
          <div style="font-size:0.84rem;color:var(--text-muted);display:flex;justify-content:space-between;gap:0.5rem;flex-wrap:wrap">
            <span>Saldo actual: <strong class="tabular" style="color:var(--text-main)">${formatEuro(g.currentAmount)}</strong></span>
            ${st.hasTarget ? `<span>Meta: <strong class="tabular">${formatEuro(g.targetAmount)}</strong></span>` : '<span>Hucha abierta</span>'}
          </div>

          <div class="pill-row">
            <button class="choice-pill ${isDeposit ? 'selected' : ''}" type="button" data-sav-move-mode="deposit">+ Aportar</button>
            <button class="choice-pill ${!isDeposit ? 'selected' : ''}" type="button" data-sav-move-mode="withdraw" ${g.currentAmount <= 0 ? 'disabled' : ''}>− Retirar</button>
          </div>

          <div class="field-group">
            <label class="field-label" for="sav-move-amount">${isDeposit ? 'Importe a aportar (€)' : 'Importe a retirar (€)'}</label>
            <input class="input tabular" id="sav-move-amount" type="number" step="0.01" min="0" placeholder="0,00" value="${isDeposit && g.monthlyContribution > 0 ? g.monthlyContribution : ''}" />
          </div>

          <div class="savings-quick-chips">
            ${quickPresets.map(p => `<button class="savings-quick-chip tabular" type="button" data-sav-preset="${p.val}">${esc(p.label)}</button>`).join('')}
          </div>

          <div class="modal-actions">
            <button class="btn btn-ghost" id="sav-move-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="sav-move-confirm" type="button">${isDeposit ? 'Añadir a la hucha' : 'Retirar saldo'}</button>
          </div>
        </div>
      </div>
    `;

    const backdrop = document.getElementById('sav-move-backdrop');
    const inp = document.getElementById('sav-move-amount');
    backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
    document.getElementById('sav-move-cancel').onclick = closeModal;

    root.querySelectorAll('[data-sav-move-mode]').forEach(btn => {
      btn.onclick = () => {
        mode = btn.dataset.savMoveMode === 'withdraw' ? 'withdraw' : 'deposit';
        draw();
      };
    });

    root.querySelectorAll('[data-sav-preset]').forEach(btn => {
      btn.onclick = () => {
        const val = round2(Number(btn.dataset.savPreset));
        if (val > 0) {
          closeModal();
          applySavingsMovement(g.id, isDeposit ? val : -val);
        }
      };
    });

    const submit = () => {
      const val = clamp(round2(parseNum(inp.value)), 0, 1e7);
      if (val <= 0) {
        showToast('Introduce un importe mayor que 0');
        inp.focus();
        return;
      }
      closeModal();
      applySavingsMovement(g.id, isDeposit ? val : -val);
    };

    document.getElementById('sav-move-confirm').onclick = submit;
    inp.onkeydown = e => { if (e.key === 'Enter') submit(); };
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  draw();
}

function openSavingsGoalModal({ goalId = null, template = null } = {}) {
  const isEdit = Boolean(goalId);
  const existing = isEdit ? savingsGoals.find(g => g.id === goalId) : null;
  if (isEdit && !existing) return;

  const overview = computeSavingsOverview();
  let initialData;
  if (existing) {
    initialData = normalizeSavingsGoal(existing);
  } else if (template) {
    let suggestedTarget = template.defaultTarget ?? 0;
    if (template.suggestTargetFromExpenseMonths && overview.avgExpense > 0) {
      suggestedTarget = round2(overview.avgExpense * template.suggestTargetFromExpenseMonths);
    } else if (template.suggestTargetFromExpenseMonths) {
      suggestedTarget = 3000;
    }
    initialData = normalizeSavingsGoal({
      name: template.name,
      category: template.category,
      icon: template.icon,
      priority: template.priority,
      targetAmount: suggestedTarget,
      currentAmount: 0,
      monthlyContribution: overview.monthlyFree > 0 ? round2(Math.min(overview.monthlyFree * 0.4, 300)) : 0,
      notes: ''
    });
  } else {
    initialData = normalizeSavingsGoal({
      name: '',
      category: 'otro',
      icon: '🎯',
      priority: 'medium',
      currentAmount: 0,
      targetAmount: 0,
      monthlyContribution: 0,
      targetDate: '',
      notes: ''
    });
  }

  let selCat = initialData.category;
  let selPrio = initialData.priority;
  let customIconTouched = isEdit && initialData.icon !== (SAVINGS_CATEGORY_META[selCat]?.icon || '🎯');

  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="sav-goal-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:480px">
        <div class="modal-title">${isEdit ? 'Editar meta de ahorro' : 'Nueva meta o hucha'}</div>

        <div class="debt-fields-grid" style="grid-template-columns:82px minmax(0,1fr)">
          <div class="field-group">
            <label class="field-label" for="sav-goal-icon">Icono</label>
            <input class="input" id="sav-goal-icon" type="text" maxlength="12" value="${esc(initialData.icon)}" style="text-align:center;font-size:1.15rem" />
          </div>
          <div class="field-group">
            <label class="field-label" for="sav-goal-name">Nombre de la meta</label>
            <input class="input" id="sav-goal-name" type="text" maxlength="80" placeholder="Ej. Fondo de emergencia, Viaje Japón..." value="${esc(isEdit || template ? initialData.name : '')}" />
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">Categoría</span>
          <div class="pill-row savings-category-pills">
            ${VALID_SAVINGS_CATEGORIES.map(catKey => {
              const meta = SAVINGS_CATEGORY_META[catKey];
              return `<button class="choice-pill ${selCat === catKey ? 'selected' : ''}" type="button" data-sav-cat="${catKey}">${renderCategoryIconSvg(meta.label, 16)} ${esc(meta.label)}</button>`;
            }).join('')}
          </div>
        </div>

        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="sav-goal-current">Ya ahorrado (€)</label>
            <input class="input tabular" id="sav-goal-current" type="number" step="0.01" min="0" placeholder="0" value="${initialData.currentAmount > 0 ? initialData.currentAmount : ''}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="sav-goal-target">Objetivo (€ · 0 = sin tope)</label>
            <input class="input tabular" id="sav-goal-target" type="number" step="0.01" min="0" placeholder="Ej. 5000" value="${initialData.targetAmount > 0 ? initialData.targetAmount : ''}" />
          </div>
        </div>

        <div class="debt-fields-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          <div class="field-group">
            <label class="field-label" for="sav-goal-monthly">Aporte mensual (€/mes)</label>
            <input class="input tabular" id="sav-goal-monthly" type="number" step="0.01" min="0" placeholder="Ej. 200" value="${initialData.monthlyContribution > 0 ? initialData.monthlyContribution : ''}" />
          </div>
          <div class="field-group">
            <label class="field-label" for="sav-goal-date">Fecha objetivo (opcional)</label>
            <input class="input tabular" id="sav-goal-date" type="month" value="${esc(initialData.targetDate)}" />
          </div>
        </div>


        <div class="field-group">
          <label class="field-label" for="sav-goal-cover">Foto de fondo (opcional)</label>
          <input class="input" id="sav-goal-cover" type="file" accept="image/png,image/jpeg,image/webp" />
          <div class="subtle-meta-text">PNG, JPG o WebP · máximo 500 KB. El velo oscuro mantiene el texto legible.</div>
          <div id="sav-goal-cover-preview" class="sav-goal-cover-preview"></div>
          <button class="btn btn-ghost hidden" id="sav-goal-cover-clear" type="button">Quitar foto</button>
        </div>
        <div class="field-group">
          <span class="field-label">Prioridad</span>
          <div class="pill-row">
            <button class="choice-pill ${selPrio === 'high' ? 'selected' : ''}" type="button" data-sav-prio="high">Alta</button>
            <button class="choice-pill ${selPrio === 'medium' ? 'selected' : ''}" type="button" data-sav-prio="medium">Media</button>
            <button class="choice-pill ${selPrio === 'low' ? 'selected' : ''}" type="button" data-sav-prio="low">Baja</button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="sav-goal-notes">Notas (opcional)</label>
          <input class="input" id="sav-goal-notes" type="text" maxlength="400" placeholder="Ej. Cuenta remunerada al 3%, reserva para imprevistos" value="${esc(initialData.notes)}" />
        </div>

        <div class="modal-actions">
          <button class="btn btn-ghost" id="sav-goal-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="sav-goal-save" type="button">${isEdit ? 'Guardar cambios' : 'Crear meta'}</button>
        </div>
      </div>
    </div>
  `;

  const backdrop = document.getElementById('sav-goal-backdrop');
  const iconInp = document.getElementById('sav-goal-icon');
  const nameInp = document.getElementById('sav-goal-name');
  backdrop.onclick = e => { if (e.target === backdrop) closeModal(); };
  document.getElementById('sav-goal-cancel').onclick = closeModal;


  iconInp.oninput = () => { customIconTouched = true; };
  let coverImage = initialData.coverImage || '';
  const coverInput = document.getElementById('sav-goal-cover');
  const coverPreview = document.getElementById('sav-goal-cover-preview');
  const clearCover = document.getElementById('sav-goal-cover-clear');
  const paintCover = () => { if (coverPreview) coverPreview.style.backgroundImage = coverImage ? 'linear-gradient(rgba(0,0,0,.42),rgba(0,0,0,.42)),url("' + coverImage + '")' : ''; };
  paintCover();
  if (coverImage && clearCover) clearCover.classList.remove('hidden');
  if (clearCover) clearCover.onclick = () => { coverImage=''; paintCover(); clearCover.classList.add('hidden'); if(coverInput)coverInput.value=''; };
  if (coverInput) coverInput.onchange = () => {
    const file = coverInput.files && coverInput.files[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type) || file.size > 500000) { showToast('Elige una imagen PNG, JPG o WebP de hasta 500 KB'); coverInput.value=''; return; }
    const reader = new FileReader();
    reader.onload = () => { coverImage=String(reader.result||''); paintCover(); if(clearCover)clearCover.classList.remove('hidden'); };
    reader.readAsDataURL(file);
  };


  root.querySelectorAll('[data-sav-cat]').forEach(btn => {
    btn.onclick = () => {
      selCat = btn.dataset.savCat;
      root.querySelectorAll('[data-sav-cat]').forEach(b => b.classList.toggle('selected', b.dataset.savCat === selCat));
      if (!customIconTouched) {
        iconInp.value = SAVINGS_CATEGORY_META[selCat]?.icon || '🎯';
      }
    };
  });

  root.querySelectorAll('[data-sav-prio]').forEach(btn => {
    btn.onclick = () => {
      selPrio = btn.dataset.savPrio;
      root.querySelectorAll('[data-sav-prio]').forEach(b => b.classList.toggle('selected', b.dataset.savPrio === selPrio));
    };
  });

  document.getElementById('sav-goal-save').onclick = () => {
    const name = String(nameInp.value || '').trim().slice(0, 80);
    if (!name) {
      showToast('Escribe un nombre para la meta de ahorro');
      nameInp.focus();
      return;
    }
    const icon = String(iconInp.value || '').trim().slice(0, 12) || (SAVINGS_CATEGORY_META[selCat]?.icon || '🎯');
    const currentAmount = clamp(round2(parseNum(document.getElementById('sav-goal-current').value)), 0, 1e7);
    const targetAmount = clamp(round2(parseNum(document.getElementById('sav-goal-target').value)), 0, 1e7);
    const monthlyContribution = clamp(round2(parseNum(document.getElementById('sav-goal-monthly').value)), 0, 1e6);
    const rawDate = String(document.getElementById('sav-goal-date').value || '').trim();
    const targetDate = /^\d{4}-\d{2}$/.test(rawDate) ? rawDate : '';
    const notes = String(document.getElementById('sav-goal-notes').value || '').trim().slice(0, 400);

    const now = Date.now();
    const record = normalizeSavingsGoal({
      id: isEdit ? existing.id : uid('sav'),
      name,
      category: selCat,
      icon,
      currentAmount,
      targetAmount,
      monthlyContribution,
      priority: selPrio,
      targetDate,
      notes,
      coverImage,
      createdAtMillis: isEdit ? existing.createdAtMillis : now,
      updatedAtMillis: now
    });

    if (isEdit) {
      const idx = savingsGoals.findIndex(g => g.id === existing.id);
      if (idx >= 0) savingsGoals[idx] = record;
    } else {
      savingsGoals.unshift(record);
      uiPrefs.savingsGoalsExpanded = true;
      if (!uiPrefs.expandedSavingsIds || typeof uiPrefs.expandedSavingsIds !== 'object') uiPrefs.expandedSavingsIds = {};
      uiPrefs.expandedSavingsIds[record.id] = true;
      saveUiPrefs();
    }

    saveSavingsGoals();
    if (cloudState.user) scheduleSavingsCloudSave(record, true);
    closeModal();
    renderSavingsTab();
    showToast(isEdit ? 'Meta de ahorro actualizada' : 'Meta de ahorro creada');
  };

  setTimeout(() => nameInp.focus(), 35);
}

function buildSavingsMonthlyHistoryHtml(goal) {
  const history = Array.isArray(goal.movementHistory) ? goal.movementHistory : [];
  const months = [];
  const now = new Date();
  for (let offset = 5; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push(date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0'));
  }
  const values = months.map(month => ({
    month,
    amount: round2(history.filter(entry => entry.month === month && Number(entry.delta) > 0).reduce((sum, entry) => sum + Number(entry.delta), 0))
  }));
  if (!values.some(item => item.amount > 0.005)) return '';
  const max = Math.max(1, ...values.map(item => item.amount));
  return '<div class="savings-month-history" aria-label="Aportes por mes"><strong>Aportes · últimos 6 meses</strong><div class="savings-month-history-bars">' +
    values.map(item => '<span title="' + esc(formatYearMonthLabel(item.month)) + ' · ' + formatEuro(item.amount) + '"><i style="height:' + Math.max(3, item.amount / max * 100) + '%"></i><small>' + esc(item.month.slice(5)) + '</small></span>').join('') +
    '</div></div>';
}

function renderSavingsTab() {
  const container = document.getElementById('tab-ahorros');
  if (!container) return;

  const ov = computeSavingsOverview();
  const activeFilter = ['ALL', 'ACTIVE', 'COMPLETED'].includes(uiPrefs.savingsFilter) ? uiPrefs.savingsFilter : 'ALL';
  const sortMode = ['PRIORITY', 'PROGRESS', 'BALANCE'].includes(uiPrefs.savingsSortMode) ? uiPrefs.savingsSortMode : 'PRIORITY';

  const filteredGoals = savingsGoals.filter(raw => {
    const st = computeSavingsGoalStats(raw);
    if (activeFilter === 'ACTIVE') return !st.isCompleted;
    if (activeFilter === 'COMPLETED') return st.isCompleted;
    return true;
  });
  const sortedGoals = [...filteredGoals].sort((a, b) => {
    const sa = computeSavingsGoalStats(a);
    const sb = computeSavingsGoalStats(b);
    if (sa.isCompleted !== sb.isCompleted) return sa.isCompleted ? 1 : -1;
    if (Math.abs(sb.pct - sa.pct) > 0.01) return sb.pct - sa.pct;
    return sa.remaining - sb.remaining;
  });
  const completedSavingsGoalRaw = sortedGoals.find(raw => computeSavingsGoalStats(raw).isCompleted) || null;
  const maxMonthlyContribution = Math.max(0, ...savingsGoals.map(raw => Number(normalizeSavingsGoal(raw).monthlyContribution) || 0));
  const closestSavingsGoalRaw = filteredGoals
    .map(raw => {
      const stats = computeSavingsGoalStats(raw);
      const goal = normalizeSavingsGoal(raw);
      const explicitDate = /^\d{4}-\d{2}$/.test(String(goal.targetDate || '')) ? goal.targetDate : '';
      const eta = explicitDate
        ? new Date(Number(explicitDate.slice(0, 4)), Number(explicitDate.slice(5, 7)) - 1, 1)
        : (stats.monthsToGoal != null ? new Date(new Date().getFullYear(), new Date().getMonth() + stats.monthsToGoal, 1) : null);
      return { raw, stats, eta };
    })
    .filter(item => item.stats.hasTarget && !item.stats.isCompleted && item.eta instanceof Date && Number.isFinite(item.eta.getTime()))
    .sort((a, b) => a.eta - b.eta || a.stats.remaining - b.stats.remaining)[0]?.raw || null;

  const goalsGroupOpen = Boolean(uiPrefs.savingsGoalsExpanded);
  const expandedMap = uiPrefs.expandedSavingsIds && typeof uiPrefs.expandedSavingsIds === 'object' ? uiPrefs.expandedSavingsIds : {};

  const goalItemsHtml = sortedGoals.length === 0
    ? `
      <div class="empty-state-box savings-filter-empty" style="padding:1.65rem 1rem">
         <div class="empty-state-illust" aria-hidden="true">${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('ahorro') : ''}</div>
         <div class="empty-state-title">No hay metas en esta vista</div>
         <p class="empty-state-sub">Cambia el filtro superior o añade una nueva meta de ahorro.</p>
         <button class="btn btn-tonal" id="btn-reset-sav-filter" type="button">Ver todas (${savingsGoals.length})</button>
       </div>
    `
    : sortedGoals.map(raw => {
        const g = normalizeSavingsGoal(raw);
        const st = computeSavingsGoalStats(g);
        const catMeta = SAVINGS_CATEGORY_META[g.category] || SAVINGS_CATEGORY_META.otro;
        const prioLabels = { high: 'Alta', medium: 'Media', low: 'Baja' };
        const isClosestGoal = Boolean(closestSavingsGoalRaw && raw === closestSavingsGoalRaw);
        const isTopMonthlyContribution = maxMonthlyContribution > 0.005 && Math.abs(Number(g.monthlyContribution || 0) - maxMonthlyContribution) < 0.005;
        const isTrophyGoal = st.isCompleted;
        const summaryAmountLabel = isClosestGoal ? 'Te faltan' : (st.hasTarget ? 'Falta' : 'Ahorrado');
        const summaryAmountValue = st.hasTarget ? st.remaining : g.currentAmount;
        const canQuickStep = g.monthlyContribution > 0 && !st.isCompleted;
        const stepAmount = canQuickStep
          ? (st.hasTarget ? round2(Math.min(g.monthlyContribution, st.remaining)) : g.monthlyContribution)
          : 0;
        const twelveMonthSuggestion = st.hasTarget && !st.isCompleted ? round2(st.remaining / 12) : 0;
        const targetDateParts = /^\d{4}-\d{2}$/.test(String(g.targetDate || '')) ? g.targetDate.split('-').map(Number) : null;
        const nowForTarget = new Date();
        const targetDateMonthsLeft = targetDateParts
          ? (targetDateParts[0] - nowForTarget.getFullYear()) * 12 + (targetDateParts[1] - (nowForTarget.getMonth() + 1))
          : 0;
        const targetDateSuggestion = st.hasTarget && !st.isCompleted && targetDateMonthsLeft > 0
          ? round2(st.remaining / targetDateMonthsLeft)
          : null;
        const isExpanded = Boolean(expandedMap[g.id]);

        return `
          <article class="savings-goal-item flat-row ${isExpanded ? 'is-expanded' : 'is-collapsed'} ${isTrophyGoal ? 'is-completed' : ''} ${isClosestGoal ? 'is-closest-goal' : ''}" data-sav-id="${esc(g.id)}">
            <button class="savings-goal-summary" type="button" data-sav-toggle="${esc(g.id)}" aria-expanded="${isExpanded ? 'true' : 'false'}">
              <div class="savings-goal-summary-left">
                <div class="savings-card-icon" aria-hidden="true">${renderCategoryIconSvg(catMeta.label, 20)}</div>
                <div class="savings-goal-summary-text">
                  <div class="savings-card-name" title="${esc(g.name)}">${esc(g.name)}${isTrophyGoal ? ' <span class="savings-goal-trophy" aria-label="Meta completada">🏅</span>' : ''}${isTopMonthlyContribution ? ' <span class="savings-top-monthly-badge" title="Mayor aporte mensual planificado">★ Mayor aporte</span>' : ''}</div>
                  ${isClosestGoal && !st.isCompleted && (st.etaDateLabel || g.targetDate) ? `<span class="savings-closest-eta">Fecha estimada · ${esc(st.etaDateLabel || formatYearMonthLabel(g.targetDate))}</span>` : ''}
                </div>
              </div>
              <div class="savings-goal-summary-right">
                <div class="savings-goal-amounts-compact">
                  <span class="savings-goal-remaining-label">${isTrophyGoal ? '🎉 Meta completada' : summaryAmountLabel}</span>
                  <div class="savings-goal-cur-compact tabular">${formatEuro(summaryAmountValue)}</div>
                </div>
                <span class="savings-collapse-btn" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/></svg>
                </span>
              </div>
            </button>

            <div class="savings-goal-body">
              <div class="savings-goal-body-inner">
                <div class="savings-goal-detail-top">
                  <div class="savings-card-badges">
                    <span class="subtle-meta-text">${esc(catMeta.label)}</span>
                    ${isTrophyGoal
                      ? `<span class="savings-achievement-badge" aria-label="Objetivo cumplido">✦ Objetivo cumplido</span>`
                      : `<span class="subtle-meta-text">· Prioridad ${prioLabels[g.priority] || 'Media'}</span>`}
                  </div>
                  <div class="overflow-menu-wrap">
                    <button class="overflow-menu-btn" type="button" data-overflow-toggle aria-expanded="false" aria-label="Opciones de ${esc(g.name)}" title="Más opciones">${DOTS_ICON_SVG}</button>
                    <div class="overflow-menu-popover">
                      <button class="overflow-menu-item" type="button" data-sav-edit="${esc(g.id)}">
                        ${PENCIL_ICON_SVG}
                        Editar meta
                      </button>
                      <button class="overflow-menu-item" type="button" data-sav-del="${esc(g.id)}" style="color:var(--rose)">
                        ${TRASH_ICON_SVG}
                        Eliminar meta
                      </button>
                    </div>
                  </div>
                </div>

                <div class="savings-progress-wrap">
                  <span class="savings-progress-ring ${st.isCompleted ? 'is-completed' : ''} ${isClosestGoal ? 'is-closest-ring' : ''}" style="--progress-pct:${st.pct}%" role="img" aria-label="Progreso: ${formatPercent(st.pct)}%"></span>
                  <span class="savings-progress-pct">${formatPercent(st.pct)}%</span>
                  ${st.etaDateLabel || g.targetDate ? `<span class="savings-progress-date">${st.etaDateLabel ? `Fecha estimada · ${esc(st.etaDateLabel)}` : `Fecha objetivo · ${esc(formatYearMonthLabel(g.targetDate))}`}</span>` : ""}
                  <div class="savings-progress-milestones" role="img" aria-label="Barra de progreso con marcas al 25, 50 y 75 por ciento">
                    <div class="savings-progress-milestones-track"><span style="width:${st.pct}%"></span><i style="left:25%"></i><i style="left:50%"></i><i style="left:75%"></i></div>
                    <div class="savings-progress-milestones-labels"><span>25%</span><span>50%</span><span>75%</span></div>
                  </div>
                </div>

                <div class="savings-meta-footer tabular">
                  <span>${st.hasTarget ? `Objetivo ${formatEuro(g.targetAmount)} (${formatPercent(st.pct)}%)` : 'Meta abierta'}</span>
                  <span>${st.hasTarget && !st.isCompleted ? `Faltan ${formatEuro(st.remaining)}` : esc(st.etaLabel)}</span>
                </div>

                ${buildSavingsMonthlyHistoryHtml(g)}
                <div class="savings-meta-footer savings-plan-row tabular">
                  <span>${g.monthlyContribution > 0 ? `<span class="savings-monthly-plan"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.2"></rect><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17"></path></svg>Plan: +${formatEuro(g.monthlyContribution)}/mes</span>` : 'Aporte libre'}</span>
                  <span>${st.isCompleted ? 'Completada' : esc(st.etaLabel)}</span>
                  ${targetDateSuggestion !== null ? `<span class="savings-date-target-hint" title="Aporte mensual orientativo para alcanzar la meta antes de la fecha objetivo">Para llegar en fecha · ${formatEuro(targetDateSuggestion)}/mes</span>` : ''}
                  ${!st.isCompleted && twelveMonthSuggestion > 0 ? `<span class="savings-12m-hint" title="Aporte mensual orientativo para alcanzar la meta en 12 meses">En 12 meses · ${formatEuro(twelveMonthSuggestion)}/mes</span>` : ''}
                  ${!st.isCompleted && st.hasTarget && st.etaDateLabel ? `<span class="savings-eta-pill">Fecha estimada · ${esc(st.etaDateLabel)}</span>` : ''}
                </div>

                ${g.notes ? `<div class="savings-card-notes">${esc(g.notes)}</div>` : ''}

                <div class="savings-btn-row">
                  ${canQuickStep && stepAmount > 0 ? `
                    <button class="btn btn-tonal tabular" type="button" data-sav-quick="${esc(g.id)}" data-sav-quick-val="${stepAmount}">+ ${formatEuro(stepAmount)}</button>
                    <button class="btn btn-ghost" type="button" data-sav-move="${esc(g.id)}">± Ajustar</button>
                  ` : `
                    <button class="btn btn-tonal" type="button" data-sav-deposit="${esc(g.id)}">+ Aportar</button>
                    <button class="btn btn-ghost" type="button" data-sav-withdraw="${esc(g.id)}" ${g.currentAmount <= 0 ? 'disabled' : ''}>− Retirar</button>
                  `}
                </div>
              </div>
            </div>
          </article>
        `;
      }).join('');

  const goalsSectionHtml = savingsGoals.length === 0
    ? `
      <div class="savings-empty-state empty-state-box flat-section">
        ${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('ahorro') : ''}
        <div class="empty-state-title">Sin metas de ahorro todavía</div>
        <p class="empty-state-sub">Crea tu primera hucha para fondo de emergencia, viajes o proyectos.</p>
        <button class="btn btn-primary" id="btn-add-savings-empty" type="button">+ Crear mi primera meta</button>
        <div class="savings-template-grid">
          ${SAVINGS_TEMPLATES.map(t => `
            <button class="savings-template-card" type="button" data-sav-template="${t.key}">
              <div class="savings-template-name"><span>${t.icon}</span><span>${esc(t.name)}</span></div>
              <div class="savings-template-desc">${esc(t.desc)}</div>
            </button>
          `).join('')}
        </div>
      </div>
    `
    : `
      <section class="card flat-section allow-popover-overflow savings-group-card" aria-label="Metas de ahorro">
        <div class="card-header collapsible ${goalsGroupOpen ? 'open' : ''}" id="toggle-savings-group" role="button" tabindex="0" aria-expanded="${goalsGroupOpen ? 'true' : 'false'}">
          <div style="display:flex;align-items:center;gap:0.45rem;min-width:0">
            <div class="card-header-title">Mis metas</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0">
            <span class="subtle-meta-text tabular">${savingsGoals.length} ${savingsGoals.length === 1 ? 'hucha' : 'huchas'}</span>
            <svg class="ico collapse-chevron" viewBox="0 0 24 24" fill="currentColor" style="color:var(--text-muted)">
              <path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
            </svg>
          </div>
        </div>
        <div class="accordion-body ${goalsGroupOpen ? '' : 'is-collapsed'}" id="savings-group-collapse">
          <div class="accordion-inner">
            <div class="savings-group-toolbar">
              <div class="savings-filter-pills" role="group" aria-label="Filtrar metas">
                <button class="savings-filter-pill ${activeFilter === 'ALL' ? 'active' : ''}" type="button" data-sav-filter="ALL">Todas (${savingsGoals.length})</button>
                <button class="savings-filter-pill ${activeFilter === 'ACTIVE' ? 'active' : ''}" type="button" data-sav-filter="ACTIVE">En curso (${ov.activeCount})</button>
                <button class="savings-filter-pill ${activeFilter === 'COMPLETED' ? 'active' : ''}" type="button" data-sav-filter="COMPLETED">Completadas (${ov.completedCount})</button>
              </div>
              <div class="savings-sort-wrap">
                <select class="savings-sort-select" id="savings-sort-select" aria-label="Ordenar metas">
                  <option value="PRIORITY" ${sortMode === 'PRIORITY' ? 'selected' : ''}>Orden: Prioridad</option>
                  <option value="PROGRESS" ${sortMode === 'PROGRESS' ? 'selected' : ''}>Orden: Más cerca (%)</option>
                  <option value="BALANCE" ${sortMode === 'BALANCE' ? 'selected' : ''}>Orden: Mayor saldo</option>
                </select>
              </div>
            </div>
            <div class="savings-goals-list">
              ${goalItemsHtml}
            </div>
          </div>
        </div>
      </section>
    `;

  const savingsHeaderHelpText = savingsGoals.length === 0
    ? 'Organiza tus huchas por objetivo y calcula cuánto separar cada mes.'
    : `${ov.activeCount} en curso · ${ov.completedCount} completada${ov.completedCount === 1 ? '' : 's'}${ov.emergencySaved > 0 ? ` · Fondo de emergencia: ${formatEuro(ov.emergencySaved)}` : ''}`;
  const savingsAdviceHelpHtml = `
    <p class="help-modal-text">${esc(ov.adviceDesc)}</p>
    ${ov.adviceBadge ? `<p class="help-modal-text" style="margin-top:0.5rem"><strong>${esc(ov.adviceBadge)}</strong></p>` : ''}
  `;

  container.innerHTML = `
    <div class="savings-shell">
      <section class="savings-header-card primary-surface">
        <div class="savings-header-info">
          <div class="savings-header-title">
            <span>Ahorros y Metas</span>
            ${renderHelpQBtn('Ahorros y Metas', savingsHeaderHelpText)}
            ${cloudState.householdCode ? `<span class="subtle-meta-text" style="color:var(--primary)">· Hogar compartido</span>` : ''}
          </div>
        </div>
        <div class="savings-header-actions">
          ${lastSavingsUndo ? `<button class="btn btn-ghost" id="btn-savings-undo" type="button" title="Deshacer último movimiento">↺ Deshacer</button>` : ''}
          <button class="btn btn-primary" id="btn-add-savings" type="button">+ Nueva meta</button>
        </div>
      </section>

      <section class="savings-kpi-grid" aria-label="Resumen de ahorros">
        <div class="savings-kpi-card flat-section">
          <div class="savings-kpi-row">
            <span class="savings-kpi-label">Total ahorrado</span>
            <span class="savings-kpi-val tabular" style="color:var(--secondary)">${formatEuro(ov.totalSaved)}</span>
          </div>
          <div class="savings-global-ring-row" aria-label="Progreso global de todas las metas">
            <svg class="savings-global-ring" viewBox="0 0 48 48" role="img" aria-label="${formatPercent(ov.allGoalsGlobalPct)}% de progreso global">
              <circle class="savings-global-ring-track" cx="24" cy="24" r="19"></circle>
              <circle class="savings-global-ring-fill" cx="24" cy="24" r="19" stroke-dasharray="${(2 * Math.PI * 19).toFixed(2)}" stroke-dashoffset="${(2 * Math.PI * 19 * (1 - ov.allGoalsGlobalPct / 100)).toFixed(2)}"></circle>
              <text x="24" y="26.5" text-anchor="middle">${formatPercent(ov.allGoalsGlobalPct)}%</text>
            </svg>
            <span class="savings-total-progress-label">Progreso global de todas las metas</span>
          </div>
        </div>

        <div class="savings-kpi-card flat-section">
          <div class="savings-kpi-row">
            <span class="savings-kpi-label">Objetivo global ${ov.withTargetSum > 0 ? renderHelpQBtn('Objetivo global', `${formatPercent(ov.globalPct)}% completado · Faltan ${formatEuro(ov.totalRemaining)}`) : ''}</span>
            <span class="savings-kpi-val tabular">${ov.withTargetSum > 0 ? formatEuro(ov.withTargetSum) : formatEuro(ov.totalSaved)}</span>
          </div>
          ${ov.withTargetSum > 0 ? `<div class="savings-mini-bar"><div class="savings-mini-fill" style="width:${ov.globalPct}%"></div></div>` : ''}
        </div>
      </section>

      <section class="savings-advice-card flat-section" aria-label="Consejo mensual de ahorro">
        <div class="savings-advice-left">
          <div class="savings-advice-body">
            <div class="savings-advice-eyebrow">
              <span>Aporte mensual recomendado</span>
              ${renderHelpQBtn('Aporte mensual recomendado', savingsAdviceHelpHtml)}
            </div>
            <div class="savings-advice-val tabular">${esc(ov.adviceHeadline)}</div>
          </div>
        </div>
        ${ov.paceOptions.length > 0 ? `
          <div class="savings-advice-paces" aria-label="Opciones por plazo">
            ${ov.paceOptions.map(p => `
              <div class="savings-pace-pill ${p.suggested ? 'is-suggested' : ''}">
                <span class="savings-pace-horizon">${esc(p.label)}</span>
                <span class="savings-pace-amount tabular">${formatEuro(p.amount)}/mes</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </section>

      ${goalsSectionHtml}
    </div>
  `;


  container.querySelectorAll('.savings-goal-item[data-sav-id]').forEach(card => {
    const goal = savingsGoals.find(g => g.id === card.dataset.savId);
    const icon = card.querySelector('.savings-card-icon');
    if (goal && goal.coverImage && icon) {
      icon.classList.add('has-cover-image');
      icon.style.setProperty('--goal-cover-image', 'url("' + goal.coverImage + '")');
    }
  });

  const toggleGroupBtn = document.getElementById('toggle-savings-group');
  if (toggleGroupBtn) {
    const toggleGroup = () => {
      const next = !Boolean(uiPrefs.savingsGoalsExpanded);
      uiPrefs.savingsGoalsExpanded = next;
      saveUiPrefs();
      toggleGroupBtn.classList.toggle('open', next);
      toggleGroupBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
      document.getElementById('savings-group-collapse')?.classList.toggle('is-collapsed', !next);
    };
    toggleGroupBtn.onclick = toggleGroup;
    toggleGroupBtn.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleGroup();
      }
    };
  }

  container.querySelectorAll('[data-sav-toggle]').forEach(btn => {
    btn.onclick = () => {
      const goalId = btn.dataset.savToggle;
      const item = btn.closest('.savings-goal-item');
      if (!goalId || !item) return;
      if (!uiPrefs.expandedSavingsIds || typeof uiPrefs.expandedSavingsIds !== 'object') uiPrefs.expandedSavingsIds = {};
      const nextOpen = !uiPrefs.expandedSavingsIds[goalId];
      uiPrefs.expandedSavingsIds[goalId] = nextOpen;
      saveUiPrefs();
      item.classList.toggle('is-expanded', nextOpen);
      item.classList.toggle('is-collapsed', !nextOpen);
      btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    };
  });

  if (typeof bindCardGestureSuite === 'function') {
    container.querySelectorAll('.savings-goal-item').forEach(goalEl => {
      const goalId = goalEl.dataset.savId;
      const rawGoal = savingsGoals.find(item => item.id === goalId);
      if (!rawGoal) return;
      const g = normalizeSavingsGoal(rawGoal);
      const st = computeSavingsGoalStats(g);
      const catMeta = SAVINGS_CATEGORY_META[g.category] || SAVINGS_CATEGORY_META.otro;
      bindCardGestureSuite({
        surfaceEl: goalEl,
        rowEl: goalEl,
        ignoreClosest: '.overflow-menu-wrap, .savings-card-actions, .savings-btn-row, input, textarea, select, a',
        enableSwipe: false,
        enableLongPress: true,
        enableReorder: false,
        onHoldPreviewStart: () => {
          if (typeof showLongPressPreview !== 'function') return;
          showLongPressPreview({
            title: `${g.icon ? g.icon + ' ' : ''}${g.name}`,
            badge: st.isCompleted ? 'Completada' : catMeta.label,
            mainAmount: formatEuro(g.currentAmount),
            subtitle: st.hasTarget
              ? `Objetivo: ${formatEuro(g.targetAmount)} · ${st.isCompleted ? '100% alcanzado' : st.etaLabel}`
              : `Meta abierta · ${st.etaLabel}`,
            progressPct: st.hasTarget ? st.pct : null,
            progressTone: 'secondary',
            rows: [
              { label: 'Plan mensual', value: g.monthlyContribution > 0 ? `+${formatEuro(g.monthlyContribution)}/mes` : 'Aporte libre' },
              { label: st.hasTarget ? 'Falta' : 'Categoría', value: st.hasTarget ? formatEuro(st.remaining) : catMeta.label }
            ],
            note: g.notes || '',
            hint: 'Suelta para cerrar'
          });
        },
        onHoldPreviewEnd: () => {
          if (typeof hideLongPressPreview === 'function') hideLongPressPreview();
        }
      });
    });
  }

  const addBtn = document.getElementById('btn-add-savings');
  if (addBtn) addBtn.onclick = () => openSavingsGoalModal();

  const addEmptyBtn = document.getElementById('btn-add-savings-empty');
  if (addEmptyBtn) addEmptyBtn.onclick = () => openSavingsGoalModal();

  const undoBtn = document.getElementById('btn-savings-undo');
  if (undoBtn) undoBtn.onclick = undoLastSavingsAction;

  const resetFilterBtn = document.getElementById('btn-reset-sav-filter');
  if (resetFilterBtn) {
    resetFilterBtn.onclick = () => {
      uiPrefs.savingsFilter = 'ALL';
      saveUiPrefs();
      renderSavingsTab();
    };
  }

  container.querySelectorAll('[data-sav-template]').forEach(btn => {
    btn.onclick = () => {
      const tpl = SAVINGS_TEMPLATES.find(t => t.key === btn.dataset.savTemplate);
      if (tpl) openSavingsGoalModal({ template: tpl });
    };
  });

  container.querySelectorAll('[data-sav-filter]').forEach(btn => {
    btn.onclick = () => {
      uiPrefs.savingsFilter = btn.dataset.savFilter;
      saveUiPrefs();
      renderSavingsTab();
    };
  });

  const sortSel = document.getElementById('savings-sort-select');
  if (sortSel) {
    sortSel.onchange = e => {
      uiPrefs.savingsSortMode = e.target.value;
      saveUiPrefs();
      renderSavingsTab();
    };
  }

  container.querySelectorAll('[data-sav-edit]').forEach(btn => {
    btn.onclick = () => openSavingsGoalModal({ goalId: btn.dataset.savEdit });
  });

  container.querySelectorAll('[data-sav-del]').forEach(btn => {
    btn.onclick = () => {
      const goalId = btn.dataset.savDel;
      const g = savingsGoals.find(item => item.id === goalId);
      if (!g) return;
      showConfirmDialog({
        title: '¿Eliminar meta de ahorro?',
        message: `¿Seguro que quieres eliminar "${g.name}" (${formatEuro(g.currentAmount)} acumulados)?`,
        confirmLabel: 'Eliminar',
        isDestructive: true,
        onConfirm: () => {
          savingsGoals = savingsGoals.filter(item => item.id !== goalId);
          saveSavingsGoals();
          if (cloudState.user) deleteSavingsGoalFromCloud(goalId);
          renderSavingsTab();
          showToast('Meta de ahorro eliminada');
        }
      });
    };
  });

  container.querySelectorAll('[data-sav-quick]').forEach(btn => {
    btn.onclick = () => {
      const val = round2(Number(btn.dataset.savQuickVal));
      if (val > 0) applySavingsMovement(btn.dataset.savQuick, val);
    };
  });

  container.querySelectorAll('[data-sav-move]').forEach(btn => {
    btn.onclick = () => openSavingsMovementModal(btn.dataset.savMove, 'deposit');
  });

  container.querySelectorAll('[data-sav-deposit]').forEach(btn => {
    btn.onclick = () => openSavingsMovementModal(btn.dataset.savDeposit, 'deposit');
  });

  container.querySelectorAll('[data-sav-withdraw]').forEach(btn => {
    btn.onclick = () => openSavingsMovementModal(btn.dataset.savWithdraw, 'withdraw');
  });
}


