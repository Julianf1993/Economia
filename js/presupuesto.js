// =========================================================
// TAB 2: BUDGET RENDER & LIVE UPDATE
// =========================================================
// v176: firma del último render para distinguir un re-renderizado por
// snapshot (mismo mes/vista/alcance) de un cambio real de mes o pestaña.
let lastBudgetRenderSignature = null;
/* Lote C: guardas solo-ver de Presupuesto en cada entrada y guardado
   (no solo en el click de la pestaña: los modales viven fuera). */
function budgetReadOnly() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
}
function guardBudgetEdit(what = 'editar el presupuesto') {
  if (!budgetReadOnly()) return false;
  showToast(`Solo ver: no puedes ${what} con tu acceso.`);
  return true;
}
function budgetScopeChangedSince(scopeAtOpen) {
  return Boolean(scopeAtOpen && typeof getUiScopeKey === 'function'
    && getUiScopeKey() !== scopeAtOpen);
}

/* v229 · Check cumplido + conexión a Deudas/Ahorro.
   Solo hojas: concepto sin subítems o cada subítem. Un concepto con
   subítems solo muestra el check general cuando todos sus subítems
   internos tienen check; su indicador no marca el conjunto. */
function ensureBudgetCheckFields(leaf) {
  if (!leaf || typeof leaf !== 'object') return leaf;
  const fields = normalizeBudgetCheckFields(leaf, financeState.months || []);
  Object.assign(leaf, fields);
  return leaf;
}
function budgetLeavesOfCategory(cat) {
  if (!cat) return [];
  return Array.isArray(cat.subItems) && cat.subItems.length ? cat.subItems : [cat];
}
function budgetLeafDone(leaf, mIdx) {
  return Boolean(leaf && Array.isArray(leaf.doneMonths) && leaf.doneMonths[mIdx]);
}
function encodeBudgetLink(linkType, linkId, linkSubId = '') {
  if (!['debt', 'savings'].includes(linkType) || !linkId) return '';
  return [linkType, String(linkId), linkType === 'debt' ? String(linkSubId || '') : ''].join('|');
}
function parseBudgetLink(value) {
  const parts = String(value || '').split('|');
  if (!['debt', 'savings'].includes(parts[0]) || !parts[1]) return null;
  return { type: parts[0], id: parts[1], subId: parts[0] === 'debt' ? (parts[2] || '') : '' };
}
function budgetLeafLinkValue(leaf, mIdx) {
  if (!leaf || !Number.isInteger(mIdx)) return '';
  ensureBudgetCheckFields(leaf);
  return String(leaf.monthLinks?.[mIdx] || '');
}
function resolveBudgetLinkTarget(link) {
  if (!link) return { ok: true, none: true };
  if (typeof isCurrentSectionReadOnly === 'function'
      && isCurrentSectionReadOnly(link.type === 'debt' ? 'debts' : 'savings')) {
    return { ok: false, message: link.type === 'debt'
      ? 'Deudas está en solo ver: no puedo descontar el check.'
      : 'Ahorro está en solo ver: no puedo sumar el check.' };
  }
  if (link.type === 'savings') {
    const goal = (Array.isArray(savingsGoals) ? savingsGoals : []).find(g => g && g.id === link.id);
    return goal
      ? { ok: true, type: 'savings', goal, label: `Ahorro · ${goal.name || 'Meta'}` }
      : { ok: false, message: 'La meta de ahorro conectada ya no está disponible en esta vista.' };
  }
  const debt = (Array.isArray(debts) ? debts : []).find(d => d && d.id === link.id);
  if (!debt) return { ok: false, message: 'La deuda conectada ya no está disponible en esta vista.' };
  const subs = Array.isArray(debt.subDebts) ? debt.subDebts : [];
  if (link.subId) {
    const sub = subs.find(s => s && s.id === link.subId);
    return sub
      ? { ok: true, type: 'debt', debt, sub, label: `Deuda · ${debt.name || 'Deuda'} · ${sub.name || 'Concepto'}` }
      : { ok: false, message: 'El concepto de deuda conectado ya no está disponible; reconectalo desde Editar.' };
  }
  if (subs.length) {
    return { ok: false, message: `«${debt.name || 'Deuda'}» tiene conceptos: elegí el concepto exacto desde Editar.` };
  }
  return { ok: true, type: 'debt', debt, sub: null, label: `Deuda · ${debt.name || 'Deuda'}` };
}
function budgetLinkLabel(leaf, mIdx) {
  const link = parseBudgetLink(budgetLeafLinkValue(leaf, mIdx));
  if (!link) return '';
  const target = resolveBudgetLinkTarget(link);
  return target.label || (link.type === 'debt' ? 'Deuda conectada' : 'Ahorro conectado');
}
function collectBudgetAppliedEntries(leaves, monthIdx = null) {
  const entries = [];
  (Array.isArray(leaves) ? leaves : []).forEach(leaf => {
    ensureBudgetCheckFields(leaf);
    (financeState.months || []).forEach((_, mIdx) => {
      if (monthIdx !== null && mIdx !== monthIdx) return;
      const amount = round2(Number(leaf.appliedAmounts?.[mIdx]) || 0);
      const link = parseBudgetLink(leaf.appliedLinks?.[mIdx]);
      if (amount > 0.005 && link) entries.push({ leaf, mIdx, amount, link });
    });
  });
  return entries;
}
function budgetAppliedTargetIds(entries, leaves = []) {
  const debtIds = new Set();
  const goalIds = new Set();
  (entries || []).forEach(entry => {
    if (entry.link.type === 'debt') debtIds.add(entry.link.id);
    else goalIds.add(entry.link.id);
  });
  (leaves || []).forEach(leaf => {
    ensureBudgetCheckFields(leaf);
    (leaf.monthLinks || []).forEach(value => {
      const link = parseBudgetLink(value);
      if (!link) return;
      if (link.type === 'debt') debtIds.add(link.id);
      else goalIds.add(link.id);
    });
  });
  return { debtIds, goalIds };
}
function pushBudgetLinkedUndoSnapshot(entries = [], leaves = []) {
  if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
  const { debtIds, goalIds } = budgetAppliedTargetIds(entries, leaves);
  const debtSnapshots = {};
  debtIds.forEach(id => {
    const found = (Array.isArray(debts) ? debts : []).find(d => d && d.id === id);
    debtSnapshots[id] = found ? clone(found) : null;
  });
  const goalSnapshots = {};
  goalIds.forEach(id => {
    const found = (Array.isArray(savingsGoals) ? savingsGoals : []).find(g => g && g.id === id);
    goalSnapshots[id] = found ? clone(found) : null;
  });
  pushUndoSnapshot({
    __budgetLinkedUndo: true,
    financeState: clone(financeState),
    debts: debtSnapshots,
    savingsGoals: goalSnapshots
  });
}
function persistBudgetLinkTargets(debtIds, goalIds) {
  if (debtIds && debtIds.size) {
    saveDebts();
    debtIds.forEach(id => {
      const debt = (Array.isArray(debts) ? debts : []).find(d => d && d.id === id);
      if (debt && typeof scheduleDebtCloudSave === 'function') scheduleDebtCloudSave(debt, true);
    });
  }
  if (goalIds && goalIds.size) {
    saveSavingsGoals();
    goalIds.forEach(id => {
      const goal = (Array.isArray(savingsGoals) ? savingsGoals : []).find(g => g && g.id === id);
      if (goal && typeof scheduleSavingsCloudSave === 'function') scheduleSavingsCloudSave(goal, true);
    });
  }
}
function applyBudgetLinkAmount(link, amount, direction) {
  /* direction 1 = check (descuenta deuda / suma ahorro);
     direction -1 = desmarcar (revierte el importe aplicado). */
  const target = resolveBudgetLinkTarget(link);
  if (!target.ok) return target;
  if (target.none) return { ok: true, applied: 0, label: '' };
  const wanted = clamp(round2(Number(amount) || 0), 0, 1e7);
  if (target.type === 'savings') {
    const goal = target.goal;
    const before = clamp(round2(Number(goal.currentAmount) || 0), 0, 1e7);
    const after = clamp(round2(before + direction * wanted), 0, 1e7);
    const applied = round2(Math.abs(after - before));
    if (applied > 0.005) {
      const at = Date.now();
      const date = new Date(at);
      goal.currentAmount = after;
      goal.movementHistory = [
        ...(Array.isArray(goal.movementHistory) ? goal.movementHistory : []),
        {
          month: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
          delta: direction > 0 ? applied : -applied,
          atMillis: at
        }
      ].slice(-120);
      goal.updatedAtMillis = at;
    }
    return { ok: true, applied, label: target.label, goalId: goal.id };
  }
  const debt = target.debt;
  const holder = target.sub || debt;
  const before = clamp(round2(Number(holder.remainingAmount) || 0), 0, 1e7);
  const after = clamp(round2(before - direction * wanted), 0, 1e7);
  const applied = round2(Math.abs(after - before));
  if (applied > 0.005) {
    holder.remainingAmount = after;
    holder.originalAmount = clamp(Math.max(round2(Number(holder.originalAmount) || 0), after), 0, 1e7);
    if (target.sub && typeof syncParentFromSubDebts === 'function') syncParentFromSubDebts(debt);
    debt.updatedAtMillis = Date.now();
  }
  return { ok: true, applied, label: target.label, debtId: debt.id };
}
function validateBudgetAppliedReversals(entries) {
  for (const entry of entries || []) {
    const target = resolveBudgetLinkTarget(entry.link);
    if (!target.ok) return target;
  }
  return { ok: true };
}
function reverseBudgetAppliedEntries(entries) {
  const validation = validateBudgetAppliedReversals(entries);
  if (!validation.ok) return validation;
  const debtIds = new Set();
  const goalIds = new Set();
  let reversed = 0;
  for (const entry of entries || []) {
    const result = applyBudgetLinkAmount(entry.link, entry.amount, -1);
    if (!result.ok) return result;
    reversed = round2(reversed + (result.applied || 0));
    if (result.debtId) debtIds.add(result.debtId);
    if (result.goalId) goalIds.add(result.goalId);
  }
  persistBudgetLinkTargets(debtIds, goalIds);
  return { ok: true, reversed, debtIds, goalIds };
}
/* Borrar un concepto no puede dejar el dinero aplicado huérfano:
   primero se revierte todo lo que sus checks movieron. */
function reverseBudgetCategoryApplications(cat, { pushUndo = true } = {}) {
  const leaves = budgetLeavesOfCategory(cat);
  const entries = collectBudgetAppliedEntries(leaves);
  const validation = validateBudgetAppliedReversals(entries);
  if (!validation.ok) {
    showToast(validation.message || 'No pude revertir lo aplicado por este concepto.');
    return false;
  }
  if (pushUndo) pushBudgetLinkedUndoSnapshot(entries, leaves);
  const result = reverseBudgetAppliedEntries(entries);
  if (!result.ok) {
    showToast(result.message || 'No pude revertir lo aplicado por este concepto.');
    return false;
  }
  return true;
}
function budgetMonthFullyDone(mIdx) {
  let positive = 0;
  for (const cat of financeState.categories || []) {
    for (const leaf of budgetLeavesOfCategory(cat)) {
      if (Number(leaf.values?.[mIdx] ?? 0) > 0.005) {
        positive++;
        if (!budgetLeafDone(leaf, mIdx)) return false;
      }
    }
  }
  return positive > 0;
}
function deleteCompletedBudgetMonth(mIdx) {
  const monthName = financeState.months[mIdx] || `Mes ${mIdx + 1}`;
  if (typeof saveSafetySnapshot === 'function') saveSafetySnapshot(`antes de eliminar el mes cumplido ${monthName}`);
  if (financeState.months.length > 1) {
    financeState.months.splice(mIdx, 1);
    if (Array.isArray(financeState.monthNotes)) financeState.monthNotes.splice(mIdx, 1);
    if (Array.isArray(financeState.monthSalaryProfileIds)) financeState.monthSalaryProfileIds.splice(mIdx, 1);
    (financeState.categories || []).forEach(cat => {
      ensureBudgetCheckFields(cat);
      cat.values.splice(mIdx, 1);
      cat.doneMonths.splice(mIdx, 1);
      cat.appliedAmounts.splice(mIdx, 1);
      cat.appliedLinks.splice(mIdx, 1);
      cat.monthLinks.splice(mIdx, 1);
      (Array.isArray(cat.subItems) ? cat.subItems : []).forEach(sub => {
        ensureBudgetCheckFields(sub);
        sub.values.splice(mIdx, 1);
        sub.doneMonths.splice(mIdx, 1);
        sub.appliedAmounts.splice(mIdx, 1);
        sub.appliedLinks.splice(mIdx, 1);
        sub.monthLinks.splice(mIdx, 1);
      });
      if (Array.isArray(cat.subItems) && cat.subItems.length) {
        syncCategoryFromSubItems(cat, financeState.months.length);
      }
    });
    uiPrefs.budgetFocusMonthIdx = Math.min(mIdx, financeState.months.length - 1);
  } else {
    /* Único mes: se borra el presupuesto de ese mes (importes y
       checks); quedan conceptos y conexiones para volver a cargar. */
    (financeState.categories || []).forEach(cat => {
      budgetLeavesOfCategory(cat).forEach(leaf => {
        ensureBudgetCheckFields(leaf);
        leaf.values[mIdx] = 0;
        leaf.doneMonths[mIdx] = false;
        leaf.appliedAmounts[mIdx] = 0;
        leaf.appliedLinks[mIdx] = '';
        leaf.monthLinks[mIdx] = '';
      });
      if (Array.isArray(cat.subItems) && cat.subItems.length) {
        syncCategoryFromSubItems(cat, financeState.months.length);
      } else {
        cat.values[mIdx] = 0;
      }
    });
  }
  if (typeof saveUiPrefs === 'function') saveUiPrefs();
  return monthName;
}
function toggleBudgetCheck(cIdx, subId, mIdx) {
  if (guardBudgetEdit('marcar gastos cumplidos')) return;
  const cat = financeState.categories[cIdx];
  if (!cat || !Number.isInteger(mIdx) || mIdx < 0 || mIdx >= financeState.months.length) return;
  // v229: el concepto padre no se marca de una vez; hay que marcar
  // cada subítem. Su botón solo despliega la lista (ver bindBudgetEvents).
  if (!subId && Array.isArray(cat.subItems) && cat.subItems.length) return;
  const leaves = subId
    ? (Array.isArray(cat.subItems) ? cat.subItems.filter(s => s.id === subId) : [])
    : budgetLeavesOfCategory(cat);
  if (!leaves.length) return;
  leaves.forEach(ensureBudgetCheckFields);
  const desired = !leaves.every(leaf => budgetLeafDone(leaf, mIdx));
  const toChange = leaves.filter(leaf => budgetLeafDone(leaf, mIdx) !== desired);

  /* Validar todos los destinos antes de mover un euro (bulk atómico). */
  for (const leaf of toChange) {
    const link = desired
      ? parseBudgetLink(budgetLeafLinkValue(leaf, mIdx))
      : parseBudgetLink(leaf.appliedLinks?.[mIdx]);
    if (!link) continue;
    const target = resolveBudgetLinkTarget(link);
    if (!target.ok) {
      showToast(target.message || 'La conexión no está disponible.');
      return;
    }
  }

  const entries = collectBudgetAppliedEntries(toChange, mIdx);
  pushBudgetLinkedUndoSnapshot(entries, toChange);
  const debtIds = new Set();
  const goalIds = new Set();
  const notes = [];
  for (const leaf of toChange) {
    if (desired) {
      const amount = clamp(round2(Number(leaf.values?.[mIdx] ?? 0)), 0, 1e6);
      const link = parseBudgetLink(budgetLeafLinkValue(leaf, mIdx));
      let applied = 0;
      if (link && amount > 0.005) {
        const result = applyBudgetLinkAmount(link, amount, 1);
        if (!result.ok) { showToast(result.message || 'No pude aplicar la conexión.'); return; }
        applied = result.applied || 0;
        if (result.debtId) debtIds.add(result.debtId);
        if (result.goalId) goalIds.add(result.goalId);
        notes.push(`${result.label}: ${link.type === 'debt' ? '−' : '+'}${formatEuro(applied)}`);
        if (applied < amount - 0.005) {
          notes.push(link.type === 'debt' ? 'saldo menor al importe' : 'tope de la meta');
        }
      }
      leaf.doneMonths[mIdx] = true;
      leaf.appliedAmounts[mIdx] = applied;
      leaf.appliedLinks[mIdx] = applied > 0.005 ? encodeBudgetLink(link.type, link.id, link.subId) : '';
    } else {
      const applied = round2(Number(leaf.appliedAmounts?.[mIdx]) || 0);
      const link = parseBudgetLink(leaf.appliedLinks?.[mIdx]);
      if (link && applied > 0.005) {
        const result = applyBudgetLinkAmount(link, applied, -1);
        if (!result.ok) { showToast(result.message || 'No pude revertir la conexión.'); return; }
        if (result.debtId) debtIds.add(result.debtId);
        if (result.goalId) goalIds.add(result.goalId);
        notes.push(`${result.label}: revertido ${formatEuro(result.applied || 0)}`);
      }
      leaf.doneMonths[mIdx] = false;
      leaf.appliedAmounts[mIdx] = 0;
      leaf.appliedLinks[mIdx] = '';
    }
  }
  persistBudgetLinkTargets(debtIds, goalIds);

  let completedMonthName = '';
  if (desired && budgetMonthFullyDone(mIdx)) {
    completedMonthName = deleteCompletedBudgetMonth(mIdx);
  }
  saveFinanceState(true);
  renderBudgetTab();
  renderSummaryStrip();
  if (completedMonthName) {
    showUndoToast(`✓ Presupuesto de ${completedMonthName} cumplido y eliminado.`, () => performUndo());
  } else if (notes.length) {
    showToast(`${desired ? '✓ Cumplido' : 'Check quitado'} · ${notes.join(' · ')}`);
  } else {
    showToast(desired ? '✓ Marcado como cumplido' : 'Check quitado');
  }
}
function buildBudgetCheckButtonHtml({ cIdx, subId = '', mIdx, done, partial = false, label, readOnly = false, aggregate = false }) {
  const stateLabel = aggregate
    ? (done ? 'Cumplido: todos los subítems marcados' : (partial ? 'Parcialmente cumplido: faltan subítems por marcar' : 'Marcar cada subítem para cumplirlo'))
    : (done ? 'Cumplido' : (partial ? 'Parcialmente cumplido' : 'Marcar cumplido'));
  return `<button type="button" class="budget-check-btn${done ? ' is-done' : ''}${partial ? ' is-partial' : ''}"
    ${aggregate ? `data-budget-check-aggregate="${cIdx}"` : `data-budget-check-c="${cIdx}" data-budget-check-sub="${esc(subId)}" data-budget-check-m="${mIdx}"`}
    role="checkbox" aria-checked="${partial ? 'mixed' : (done ? 'true' : 'false')}"
    aria-label="${stateLabel}: ${esc(label)}" title="${stateLabel}${readOnly ? ' (solo ver)' : ''}"
    ${readOnly && !aggregate ? 'disabled' : ''}>${done || partial ? '✓' : ''}</button>`;
}
function budgetLinkOptionsHtml(selectedValue) {
  const options = ['<option value="">Sin conexión</option>'];
  const seen = new Set(['']);
  (Array.isArray(debts) ? debts : []).forEach(debt => {
    if (!debt || !debt.id) return;
    const subs = Array.isArray(debt.subDebts) ? debt.subDebts : [];
    if (subs.length) {
      subs.forEach(sub => {
        const value = encodeBudgetLink('debt', debt.id, sub.id);
        seen.add(value);
        options.push(`<option value="${esc(value)}" ${value === selectedValue ? 'selected' : ''}>Deuda · ${esc(debt.name || 'Deuda')} · ${esc(sub.name || 'Concepto')}</option>`);
      });
    } else {
      const value = encodeBudgetLink('debt', debt.id);
      seen.add(value);
      options.push(`<option value="${esc(value)}" ${value === selectedValue ? 'selected' : ''}>Deuda · ${esc(debt.name || 'Deuda')}</option>`);
    }
  });
  (Array.isArray(savingsGoals) ? savingsGoals : []).forEach(goal => {
    if (!goal || !goal.id) return;
    const value = encodeBudgetLink('savings', goal.id);
    seen.add(value);
    options.push(`<option value="${esc(value)}" ${value === selectedValue ? 'selected' : ''}>Ahorro · ${esc(goal.name || 'Meta')}</option>`);
  });
  if (selectedValue && !seen.has(selectedValue)) {
    options.push(`<option value="${esc(selectedValue)}" selected>Conexión no disponible en esta vista</option>`);
  }
  return options.join('');
}
function buildBudgetLinkSelectHtml(attrs, selectedValue, monthLabel = '') {
  return `<div class="field-group budget-link-field">
    <label class="field-label">Al marcar cumplido${monthLabel ? ` en ${esc(monthLabel)}` : ''}, conectar con</label>
    <select class="input budget-link-select" ${attrs} aria-label="Conectar con deuda o ahorro${monthLabel ? ` en ${esc(monthLabel)}` : ''}">
      ${budgetLinkOptionsHtml(selectedValue)}
    </select>
    <small class="subtle-meta-text">Solo este mes: no se repite en los demás. Deuda: se descuenta el importe. Ahorro: se suma a la meta. Al desmarcar, se revierte.</small>
  </div>`;
}
function buildBudgetMonthLinkSelectHtml(attrs, leaf, mIdx, monthLabel) {
  return `<select class="input budget-link-select budget-link-select-month" ${attrs} aria-label="Conectar con deuda o ahorro en ${esc(monthLabel)}" title="Conexión solo para ${esc(monthLabel)}">
      ${budgetLinkOptionsHtml(budgetLeafLinkValue(leaf, mIdx))}
    </select>`;
}
/* v251: CSV del presupuesto planeado (todos los meses cargados). */
function buildBudgetCsvText(state) {
  const months = Array.isArray(state?.months) ? state.months : [];
  const rows = [['Concepto', 'Subítem', ...months.map((m, i) => String(m || `Mes ${i + 1}`)), 'Total']];
  const totals = months.map(() => 0);
  (Array.isArray(state?.categories) ? state.categories : []).forEach(cat => {
    const values = months.map((_, i) => Math.max(0, Number(cat?.values?.[i]) || 0));
    values.forEach((v, i) => { totals[i] += v; });
    rows.push([String(cat?.name || ''), '', ...values.map(csvAmount),
      csvAmount(values.reduce((s, v) => s + v, 0))]);
    (Array.isArray(cat?.subItems) ? cat.subItems : []).forEach(sub => {
      const subValues = months.map((_, i) => Math.max(0, Number(sub?.values?.[i]) || 0));
      rows.push([String(cat?.name || ''), String(sub?.name || ''), ...subValues.map(csvAmount),
        csvAmount(subValues.reduce((s, v) => s + v, 0))]);
    });
  });
  rows.push(['TOTAL', '', ...totals.map(csvAmount), csvAmount(totals.reduce((s, v) => s + v, 0))]);
  return buildCsvText(rows);
}

function renderBudgetTab() {
  const container = document.getElementById('tab-presupuesto');
  const sm = computeSalaryMetrics(financeState);
  const associations = getBudgetMonthAssociations(financeState);
  const bm = computeMonthlyMetrics(financeState, associations.map(a => a.income));
  const numMonths = financeState.months.length;
  const focusIdx = Math.min(Math.max(0, Number(uiPrefs.budgetFocusMonthIdx) || 0), Math.max(0, numMonths - 1));
  uiPrefs.budgetFocusMonthIdx = focusIdx;
  const focusAssociation = associations[focusIdx] || null;
  const salaryProfilesForBudget = typeof getSalaryProfilesList === 'function' ? getSalaryProfilesList() : [];
  const primarySalaryProfile = salaryProfilesForBudget.find(p => p.isPrimary) || salaryProfilesForBudget[0] || null;
  const isReadOnlyBudget = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
  const isFocusMode = numMonths > 1 && uiPrefs.budgetViewMode !== 'ALL';
  const visibleMonthIndices = isFocusMode ? [focusIdx] : financeState.months.map((_, i) => i);
  const previousMonthTotal = focusIdx > 0 ? round2(Number(bm.monthTotals[focusIdx - 1] ?? 0)) : null;
  const currentMonthTotal = round2(Number(bm.monthTotals[focusIdx] ?? 0));
  const budgetMonthDelta = previousMonthTotal === null ? null : round2(currentMonthTotal - previousMonthTotal);
  const annualizedBudgetEstimate = round2((bm.monthTotals.reduce((sum, total) => sum + Math.max(0, Number(total) || 0), 0) / Math.max(1, bm.monthTotals.length)) * 12);
  const budgetMonthVariationHtml = budgetMonthDelta === null
    ? '<span class="budget-month-variation is-neutral">Mes inicial · sin mes anterior</span>'
    : `<span class="budget-month-variation ${budgetMonthDelta > 0.005 ? 'is-up' : (budgetMonthDelta < -0.005 ? 'is-down' : 'is-neutral')}" title=\"Variación respecto al mes anterior\">${budgetMonthDelta > 0.005 ? '↑' : (budgetMonthDelta < -0.005 ? '↓' : '→')} ${formatEuro(Math.abs(budgetMonthDelta))} vs. anterior</span>`;
  const budgetCategoryPalette = ['var(--primary)', 'var(--chart-c2)', 'var(--chart-c3)', 'var(--chart-c4)'];
  const rankedBudgetCategories = financeState.categories
    .map(cat => ({ id: cat.id, value: Math.max(0, Number(cat.values?.[focusIdx] ?? 0)) }))
    .filter(item => item.value > 0.005)
    .sort((a, b) => b.value - a.value);
  const topBudgetCategoryId = rankedBudgetCategories[0]?.id || null;
  const growthCandidates = focusIdx > 0 ? financeState.categories.map(cat => ({
    id: cat.id,
    growth: round2(Number(cat.values?.[focusIdx] ?? 0) - Number(cat.values?.[focusIdx - 1] ?? 0))
  })).filter(item => item.growth > 0.005).sort((a, b) => b.growth - a.growth) : [];
  const topBudgetGrowthId = growthCandidates[0]?.id || null;
  const topBudgetGrowthAmount = growthCandidates[0]?.growth || 0;
  const budgetSortByAmount = Boolean(uiPrefs.budgetSortByAmount);
  const budgetCategoryOrder = financeState.categories.map((cat, cIdx) => ({ cat, cIdx }));
  if (budgetSortByAmount) budgetCategoryOrder.sort((a, b) => Number(b.cat.values?.[focusIdx] ?? 0) - Number(a.cat.values?.[focusIdx] ?? 0) || a.cIdx - b.cIdx);
  const budgetCategoryColors = new Map(financeState.categories.map((cat, index) => [
    cat.id,
    /^#[0-9a-f]{6}$/i.test(String(cat.color || '')) ? cat.color : budgetCategoryPalette[index % budgetCategoryPalette.length]
  ]));
  // v176: en solo-ver/compartido llegan snapshots (finance, membresía,
  // apariencia) que re-renderizan Presupuesto sin que ella toque nada.
  // Reemplazar el innerHTML colapsa la altura un instante y el navegador
  // recorta el scroll a 0; además el scrollIntoView de la pastilla del mes
  // subía la página para mostrarla. Si no cambió mes/vista/alcance, se
  // conserva la posición exacta en vez de volver arriba.
  const budgetRenderSignature = [
    focusIdx,
    isFocusMode ? 'FOCUS' : 'ALL',
    numMonths,
    (typeof cloudState !== 'undefined' && cloudState) ? (cloudState.activeScope || '') : '',
    (typeof cloudState !== 'undefined' && cloudState) ? (cloudState.dataView || '') : ''
  ].join('|');
  const isBudgetRerenderSameView = lastBudgetRenderSignature === budgetRenderSignature
    && Boolean(container.querySelector('.budget-card-header'));
  const prevPageScrollY = window.scrollY || document.documentElement.scrollTop || 0;
  const prevStripEl = container.querySelector('.budget-month-strip');
  const prevStripScrollLeft = prevStripEl ? prevStripEl.scrollLeft : null;
  const prevTableScrollEl = container.querySelector('.table-scroll');
  const prevTableScrollLeft = prevTableScrollEl ? prevTableScrollEl.scrollLeft : null;
  const prevTableScrollTop = prevTableScrollEl ? prevTableScrollEl.scrollTop : null;
  // v237: si un snapshot repinta Presupuesto mientras se edita el
  // Presupuesto objetivo, el input enfocado se destruía: el teclado
  // saltaba/cerraba y el valor borrado volvía como 0. Se captura el
  // campo, su texto crudo (puede estar vacío o a medio escribir) y el
  // cursor para restaurarlos tras el repintado.
  const prevTargetInput = (() => {
    const active = document.activeElement;
    if (!active || active.tagName !== 'INPUT' || !active.closest('#target-budget-card')) return null;
    /* v260: si Julian cerró el teclado, el repintado no le devuelve
       el foco a este campo (eso lo reabría solo). */
    if (typeof shouldSuppressFocusRestore === 'function'
        && shouldSuppressFocusRestore(active)) return null;
    const attr = ['data-target-name', 'data-target-value', 'data-target-sub-name', 'data-target-sub-value']
      .find(name => active.hasAttribute(name));
    if (!attr) return null;
    let selStart = null, selEnd = null;
    try { selStart = active.selectionStart; selEnd = active.selectionEnd; } catch (_) {}
    return { selector: `[${attr}="${CSS.escape(active.getAttribute(attr))}"]`, raw: active.value, selStart, selEnd };
  })();
  container.innerHTML = `
    <div class="card primary-surface">
      <div class="card-header budget-card-header" style="border-bottom:none;padding-bottom:0.65rem">
        <div class="budget-header-main">
          <div class="budget-title-row">
            <div class="card-header-title budget-card-title">Presupuesto</div>
            ${sm.partnerBreakdown.length > 0 ? `<span class="subtle-meta-text budget-income-mode">${financeState.incomeMode === 'solo' ? 'Solo' : 'Conjunto'}</span>` : ''}
          </div>
        </div>
        <div class="budget-menu-wrap">
          <button class="overflow-menu-btn" id="btn-budget-more" type="button" aria-haspopup="true" aria-expanded="false" aria-label="Opciones de meses y presupuesto" title="Opciones">
            <svg class="ico" style="width:18px;height:18px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>
          <div class="budget-options-popover hidden" id="budget-options-menu" role="menu">
            ${isReadOnlyBudget ? '' : `
            <button class="budget-opt-item" id="btn-add-month" type="button" role="menuitem">
              <span>+ Añadir mes</span>
            </button>
            <button class="budget-opt-item" id="btn-copy-month" type="button" role="menuitem">
              <span>Copiar mes</span>
            </button>
            <button class="budget-opt-item" type="button" role="menuitem" data-month-rename="${focusIdx}">
              <span>Renombrar ${esc(financeState.months[focusIdx] || `Mes ${focusIdx + 1}`)}</span>
            </button>`}
            ${numMonths > 1 ? `
              <button class="budget-opt-item" type="button" role="menuitem" data-budget-view="${isFocusMode ? 'ALL' : 'FOCUS'}">
                <span>${isFocusMode ? `Ver todos (${numMonths})` : 'Ver solo mes actual'}</span>
              </button>
            ` : ''}
            ${!isReadOnlyBudget && sm.partnerBreakdown.length > 0 ? `
              <div class="budget-opt-divider"></div>
              <button class="budget-opt-item" type="button" role="menuitem" data-income-mode="${financeState.incomeMode === 'solo' ? 'conjunto' : 'solo'}">
                <span>Cambiar a ingreso ${financeState.incomeMode === 'solo' ? 'Conjunto' : 'Solo'}</span>
              </button>
            ` : ''}
            ${!isReadOnlyBudget && numMonths > 1 ? `
              <div class="budget-opt-divider"></div>
              <button class="budget-opt-item is-danger" type="button" role="menuitem" data-month-del="${focusIdx}">
                <span>Eliminar ${esc(financeState.months[focusIdx] || `Mes ${focusIdx + 1}`)}</span>
              </button>
            ` : ''}
          </div>
        </div>
      </div>
      <div class="budget-toolbar-row">
        <div class="budget-toolbar-actions">
          ${isReadOnlyBudget ? '<span class="subtle-meta-text">Solo ver</span>' : '<button class="btn btn-primary" id="btn-add-concept" type="button" style="min-height:44px;padding:0.45rem 0.95rem">+ Concepto</button>'}
          <button class="btn btn-ghost budget-sort-amount-btn ${budgetSortByAmount ? 'is-active' : ''}" id="btn-budget-sort-amount" type="button" data-budget-sort-amount aria-pressed="${budgetSortByAmount ? 'true' : 'false'}" title="Ordenar categorías por importe del mes" aria-label="Ordenar categorías por importe del mes">${budgetSortByAmount ? 'Importe ↓' : 'Ordenar'}</button>
          <button class="btn btn-ghost" id="btn-budget-csv" type="button" title="Exportar el presupuesto a CSV (Excel)" aria-label="Exportar el presupuesto a CSV">CSV</button>
        </div>
        ${numMonths > 1 ? `
          <div class="budget-month-strip" role="tablist" aria-label="Seleccionar mes del presupuesto">
            ${financeState.months.map((month, idx) => `
              <button type="button" class="budget-month-chip ${idx === focusIdx ? 'active' : ''}" data-budget-month-select="${idx}" role="tab" aria-selected="${idx === focusIdx ? 'true' : 'false'}"><span class="budget-month-chip-name">${esc(month || `Mes ${idx + 1}`)}</span>${idx === focusIdx ? '' : `<small class="budget-month-chip-meta tabular" data-budget-month-meta="${idx}">Total ${formatEuro(bm.monthTotals[idx] ?? 0)} · ${bm.monthIncomes[idx] > 0.005 ? `Libre ${formatSignedEuro(bm.monthIncomes[idx] - Number(bm.monthTotals[idx] ?? 0))}` : 'Sin sueldo'}</small>`}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="budget-salary-assoc-row">
        <label class="budget-salary-assoc-label" for="budget-salary-assoc">Sueldo para ${esc(financeState.months[focusIdx] || `Mes ${focusIdx + 1}`)}</label>
        <select class="input budget-salary-assoc-select" id="budget-salary-assoc" data-budget-salary-assoc="${focusIdx}" ${isReadOnlyBudget ? 'disabled' : ''} aria-label="Sueldo asociado al presupuesto de ${esc(financeState.months[focusIdx] || `Mes ${focusIdx + 1}`)}">
          <option value="" ${!focusAssociation?.explicitId ? 'selected' : ''}>Sueldo actual${primarySalaryProfile ? ` · ${esc(primarySalaryProfile.name)}` : ''}</option>
          ${salaryProfilesForBudget.map(profile => `<option value="${esc(profile.id)}" ${focusAssociation?.explicitId === profile.id ? 'selected' : ''}>${esc(profile.name)}${profile.isPrimary ? ' (actual)' : ''}</option>`).join('')}
        </select>
        <span class="budget-salary-assoc-net tabular">${focusAssociation && focusAssociation.income > 0.005 ? formatEuro(focusAssociation.income) : 'Sin sueldo'}</span>
      </div>

      <div class="budget-month-variation-row" aria-label="Variación del total respecto al mes anterior">
        <span class="budget-total-label">TOTAL DEL MES</span>
        ${budgetMonthVariationHtml}
        <span class="budget-daily-equivalent">≈ ${formatEuro(round2(Number(bm.monthTotals[focusIdx] ?? 0) / 30))}/día</span>
        <span class="budget-annual-estimate" title="Promedio de los meses cargados multiplicado por 12">≈ ${formatEuro(annualizedBudgetEstimate)}/año</span>
      </div>

      <div class="budget-dist-wrap" id="budget-dist-wrap">
        ${buildBudgetDistHtml(bm, focusIdx, bm.monthIncomes[focusIdx] ?? 0)}
      </div>

      ${financeState.categories.length === 0 ? `
        <div class="empty-state-box">
          <div class="empty-state-illust" aria-hidden="true">
            ${typeof buildEmptyStateIllustrationSvg === 'function' ? buildEmptyStateIllustrationSvg('presupuesto') : ''}
          </div>
          <div class="empty-state-title">Tu presupuesto aún está vacío</div>
          <p class="empty-state-sub">Añade tu primer concepto (vivienda, comida, transporte…) para planificar tus meses.</p>
          ${isReadOnlyBudget ? '' : '<button class="btn btn-primary" type="button" id="btn-add-concept-empty">+ Añadir primer concepto</button>'}
        </div>
      ` : `
      <div class="table-scroll">
        <table class="budget-table ${isFocusMode ? 'is-focus' : ''}">
          <thead>
            <tr>
              <th class="sticky-col-cell">CONCEPTO</th>
              ${visibleMonthIndices.map(mIdx => {
                const mName = financeState.months[mIdx];
                const activeCls = mIdx === focusIdx ? 'is-active-month' : '';
                return `
                <th class="month-header-cell ${activeCls}">
                  <div class="budget-month-head-wrap">
                    ${isReadOnlyBudget
                      ? `<span class="month-header-btn" aria-label="Mes ${esc(mName)}">${esc(mName)}</span>`
                      : `<button type="button" class="month-header-btn" data-month-rename="${mIdx}" title="Toca para renombrar el mes">${esc(mName)}</button>`}
                  </div>
                </th>
              `;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${(() => {
              const focusMonthTotal = Number(bm.monthTotals[focusIdx] ?? 0);
              return budgetCategoryOrder.map(({ cat, cIdx }) => {
                const subs = Array.isArray(cat.subItems) ? cat.subItems : [];
                const subCount = subs.length;
                const hasSubs = subCount > 0;
                const isCatExpanded = hasSubs && expandedBudgetCatIds.has(cat.id);
                const focusCatVal = Number(cat.values[focusIdx] ?? 0);
                const pctNum = (focusMonthTotal > 0 && focusCatVal > 0) ? Math.min(100, Math.round((focusCatVal / focusMonthTotal) * 100)) : 0;
                const pctText = pctNum > 0 ? `${pctNum}%` : '';
                const isMajorShare = focusMonthTotal > 0.005 && (focusCatVal / focusMonthTotal) > 0.5;
                const chevronHtml = hasSubs
                  ? `<svg class="budget-cat-chevron${isCatExpanded ? ' open' : ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.29 6.71a.996.996 0 0 0 0 1.41L13.17 12l-3.88 3.88a.996.996 0 1 0 1.41 1.41l4.59-4.59a.996.996 0 0 0 0-1.41L10.7 6.7c-.38-.38-1.02-.38-1.41.01z"/></svg>`
                  : '';
                const isReadOnlyFinance = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
                const canDeleteCat = !isReadOnlyFinance && financeState.categories.length > 1;
                return `
              <tr data-cat-row="${cIdx}" data-cat-id="${esc(cat.id)}" style="--row-share:${pctNum}%;--budget-cat-color:${budgetCategoryColors.get(cat.id) || 'var(--text-muted)'}" class="${cat.id === topBudgetGrowthId ? 'is-growth-category' : ''} ${isMajorShare ? 'is-major-share' : ''}">
                <td class="sticky-col-cell">
                  <div class="cell-inline">
                    <div class="budget-cat-swipe-wrap" data-cat-swipe="${cIdx}">
                      ${!isReadOnlyFinance ? `
                        <div class="budget-cat-swipe-bg" aria-hidden="true">
                          <span class="budget-swipe-label is-edit">${PENCIL_ICON_SVG}<span>Editar</span></span>
                          <span class="budget-swipe-label is-delete ${canDeleteCat ? '' : 'is-disabled'}"><span>${canDeleteCat ? 'Eliminar' : 'Mín. 1'}</span>${TRASH_ICON_SVG}</span>
                        </div>
                      ` : ''}
                      <button type="button" class="budget-cat-trigger" id="budget-cat-trig-${cIdx}" style="--cat-pct:${pctNum}%" ${hasSubs ? `data-cat-toggle="${cIdx}" aria-expanded="${isCatExpanded ? 'true' : 'false'}"` : `data-cat-open="${cIdx}"`} title="${hasSubs ? (isCatExpanded ? `Ocultar subítems de ${esc(cat.name)}` : `Desplegar ${subCount} subítem(s) de ${esc(cat.name)}`) : `Editar ${esc(cat.name)} o añadir subítems`}">
                        <span style="display:inline-flex;align-items:center;gap:0.32rem;min-width:0;flex:1">
                          ${financeState.categories.length > 1 ? `<span class="cat-drag-handle" title="Mantén apretado y arrastra para reordenar" style="color:var(--text-muted);opacity:0.6;display:inline-flex;align-items:center;cursor:grab;padding:2px"><svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg></span>` : ''}
                          ${chevronHtml}
                          ${hasSubs ? '<span class="budget-sub-chevron" aria-hidden="true">⌄</span>' : ''}
                          <span class="budget-cat-icon" style="--budget-cat-icon-color:${cat.color || budgetCategoryColors.get(cat.id) || 'var(--text-muted)'};color:${cat.color || budgetCategoryColors.get(cat.id) || 'var(--text-muted)'}" aria-hidden="true">${cat.icon && cat.icon !== 'default' ? ({home:'⌂',food:'🍽️',car:'🚗',heart:'♥',shopping:'🛒',briefcase:'▣',plane:'✈',gift:'🎁',star:'★',wallet:'€',tag:'◆'}[cat.icon] || '◆') : renderCategoryIconSvg(cat.name, 17)}</span>
                          ${cat.id === topBudgetCategoryId ? '<span class="budget-top-category-crown" title="Categoría con mayor importe del mes" aria-label="Mayor categoría del mes">♛</span>' : ''}
                          <span class="budget-cat-trigger-name">${esc(cat.name)}</span>
                          ${!hasSubs && budgetLinkLabel(cat, focusIdx) ? `<span class="budget-link-badge" title="Conectado al marcar cumplido">↗ ${esc(budgetLinkLabel(cat, focusIdx))}</span>` : ''}
                          ${cat.id === topBudgetGrowthId ? '<span class="budget-growth-badge" title="Mayor aumento respecto al mes anterior">↑ ' + formatEuro(topBudgetGrowthAmount) + '</span>' : ''}
                          <span class="budget-major-share-badge" title="Esta categoría supera la mitad del presupuesto del mes">Más del 50%</span>
                        </span>
                        <span style="display:inline-flex;align-items:center;gap:0.35rem;flex-shrink:0">
                          <span class="budget-cat-pct hidden" id="budget-cat-pct-${cIdx}">${pctText}</span>
                          ${hasSubs ? `<span class="budget-sub-badge tabular" title="${subCount} subítems">${subCount} subítems</span>` : ''}
                        </span>
                      </button>
                    </div>
                    ${!isReadOnlyFinance ? `<button type="button" class="budget-cat-edit-btn" data-budget-cat-edit="${cIdx}" aria-label="Editar ${esc(cat.name)}" title="Editar categoría">Editar</button>` : ''}
                  </div>
                </td>
                ${visibleMonthIndices.map(mIdx => {
                  const v = cat.values[mIdx] ?? 0;
                  const activeCls = mIdx === focusIdx ? 'is-active-month' : '';
                  if (hasSubs) {
                    const cellTotal = Number(bm.monthTotals[mIdx] ?? 0);
                    const sharePct = cellTotal > 0 && Number(v) > 0 ? Math.min(100, Math.round((Number(v) / cellTotal) * 100)) : 0;
                    const shareColor = `color-mix(in srgb, var(--primary) ${Math.min(34, Math.max(8, sharePct))}%, var(--text-main))`;
                    const doneCount = subs.filter(sub => budgetLeafDone(sub, mIdx)).length;
                    const allDone = subs.length > 0 && doneCount === subs.length;
                    return `
                      <td class="${activeCls}${allDone ? ' is-budget-done' : ''}">
                        <div class="budget-cell-check-wrap">
                          ${buildBudgetCheckButtonHtml({ cIdx, mIdx, done: allDone, partial: doneCount > 0 && !allDone, label: `${cat.name} en ${financeState.months[mIdx] || ''}`, readOnly: isReadOnlyFinance, aggregate: true })}
                          <button type="button" class="budget-cell-sum" style="color:${shareColor}" data-cat-open="${cIdx}" title="Suma de ${subCount} subítem(s). Toca para gestionar">${formatEuro(v)}</button>
                        </div>
                      </td>
                    `;
                  }
                  const cellTotal = Number(bm.monthTotals[mIdx] ?? 0);
                  const sharePct = cellTotal > 0 && Number(v) > 0 ? Math.min(100, Math.round((Number(v) / cellTotal) * 100)) : 0;
                  const shareColor = `color-mix(in srgb, var(--primary) ${Math.min(34, Math.max(8, sharePct))}%, var(--text-main))`;
                  const catDone = budgetLeafDone(cat, mIdx);
                  return `
                    <td class="${activeCls}${catDone ? ' is-budget-done' : ''}">
                      <div class="budget-cell-check-wrap">
                        ${buildBudgetCheckButtonHtml({ cIdx, mIdx, done: catDone, label: `${cat.name} en ${financeState.months[mIdx] || ''}`, readOnly: isReadOnlyFinance })}
                        <input class="budget-cell-input" style="color:${shareColor}" type="number" step="0.01" min="0" value="${v}" data-cell-c="${cIdx}" data-cell-m="${mIdx}" ${isReadOnlyFinance ? 'readonly aria-readonly="true" tabindex="-1"' : ''} aria-label="${esc(cat.name)} en ${esc(financeState.months[mIdx] || '')}" />
                      </div>
                    </td>
                  `;
                }).join('')}
              </tr>
              ${isCatExpanded ? subs.map(sub => {
                const subFocusValue = Number(sub.values?.[focusIdx] ?? 0);
                const parentFocusValue = Number(cat.values?.[focusIdx] ?? 0);
                const subFocusSharePct = parentFocusValue > 0 ? Math.min(100, Math.max(0, (subFocusValue / parentFocusValue) * 100)) : 0;
                return `
              <tr class="budget-sub-row">
                <td class="sticky-col-cell">
                  <div class="budget-sub-row-inner">
                    <span class="budget-sub-row-label-wrap"><span class="budget-sub-row-name" title="${esc(sub.name)}">${esc(sub.name)}</span>${budgetLinkLabel(sub, focusIdx) ? `<span class="budget-link-badge" title="Conectado al marcar cumplido">↗ ${esc(budgetLinkLabel(sub, focusIdx))}</span>` : ''}<span class="budget-sub-proportion" role="img" aria-label="Proporción del subítem dentro de la categoría: ${subFocusSharePct.toFixed(0)}%"><i style="width:${subFocusSharePct.toFixed(1)}%"></i></span></span>
                    ${isReadOnlyFinance ? '' : `<button type="button" class="pencil-edit-btn bcat-pencil-sm" data-sub-quick-edit-c="${cIdx}" data-sub-quick-edit-id="${esc(sub.id)}" title="Editar ${esc(sub.name)}" aria-label="Editar ${esc(sub.name)}">
                      ${PENCIL_ICON_SVG}
                    </button>`}
                  </div>
                </td>
                ${visibleMonthIndices.map(mIdx => {
                  const sv = sub.values?.[mIdx] ?? 0;
                  const activeCls = mIdx === focusIdx ? 'is-active-month' : '';
                  const cellTotal = Number(bm.monthTotals[mIdx] ?? 0);
                  const sharePct = cellTotal > 0 && Number(sv) > 0 ? Math.min(100, Math.round((Number(sv) / cellTotal) * 100)) : 0;
                  const shareColor = `color-mix(in srgb, var(--primary) ${Math.min(34, Math.max(8, sharePct))}%, var(--text-main))`;
                  const subDone = budgetLeafDone(sub, mIdx);
                  return `
                    <td class="${activeCls}${subDone ? ' is-budget-done' : ''}">
                      <div class="budget-cell-check-wrap">
                        ${buildBudgetCheckButtonHtml({ cIdx, subId: sub.id, mIdx, done: subDone, label: `${sub.name} en ${financeState.months[mIdx] || ''}`, readOnly: isReadOnlyFinance })}
                        <button type="button" class="budget-sub-row-amt" style="color:${shareColor}" data-sub-quick-edit-c="${cIdx}" data-sub-quick-edit-id="${esc(sub.id)}" title="Editar ${esc(sub.name)}">${formatEuro(sv)}</button>
                      </div>
                    </td>
                  `;
                }).join('')}
              </tr>
              `;
              }).join('') : ''}
            `;
              }).join('');
            })()}
          </tbody>
          <tfoot>
            <tr class="budget-month-total-row">
              <td class="sticky-col-cell"><span class="budget-total-label">TOTAL MES</span>${buildBudgetMonthStatusHtml(bm, focusIdx, bm.monthIncomes[focusIdx] ?? 0)}</td>
              ${visibleMonthIndices.map(mIdx => {
                const tot = bm.monthTotals[mIdx] ?? 0;
                return `
                <td style="text-align:right" class="tabular ${mIdx === focusIdx ? 'is-active-month' : ''}" id="budget-col-tot-${mIdx}">${formatEuro(tot)}</td>
              `;
              }).join('')}
            </tr>
          </tfoot>
        </table>
      </div>
      `}
    </div>
    ${buildTargetBudgetHtml()}
    ${buildSubscriptionSimulatorHtml(bm, focusIdx)}
  `;

  if (window.__monthSlideDirection) { animateMonthChange(container, window.__monthSlideDirection); window.__monthSlideDirection = 0; }
  bindBudgetEvents();
  bindTargetBudget();
  bindSubscriptionSimulator();
  if (prevTargetInput) {
    const field = container.querySelector(`#target-budget-card ${prevTargetInput.selector}`);
    if (field) {
      if (field.value !== prevTargetInput.raw) field.value = prevTargetInput.raw;
      if (!(typeof shouldSuppressFocusRestore === 'function'
          && shouldSuppressFocusRestore(field))) {
        field.focus({ preventScroll: true });
        if (prevTargetInput.selStart !== null && prevTargetInput.selEnd !== null) {
          try { field.setSelectionRange(prevTargetInput.selStart, prevTargetInput.selEnd); } catch (_) {}
        }
      }
    }
  }
  // v176: centrar la pastilla del mes SOLO en horizontal dentro de su tira.
  // scrollIntoView también desplaza la página en vertical, y en cada
  // re-renderizado por snapshot le subía el scroll a quien estaba abajo.
  const monthStripEl = container.querySelector('.budget-month-strip');
  const activeBudgetMonthChip = container.querySelector('.budget-month-chip.active');
  if (monthStripEl && activeBudgetMonthChip) {
    if (isBudgetRerenderSameView && prevStripScrollLeft !== null) {
      monthStripEl.scrollLeft = prevStripScrollLeft;
    } else {
      monthStripEl.scrollLeft = Math.max(0,
        activeBudgetMonthChip.offsetLeft - (monthStripEl.clientWidth - activeBudgetMonthChip.offsetWidth) / 2);
    }
  }
  if (isBudgetRerenderSameView) {
    const restoreBudgetScroll = () => {
      const tableScrollEl = container.querySelector('.table-scroll');
      if (tableScrollEl) {
        if (prevTableScrollLeft !== null) tableScrollEl.scrollLeft = prevTableScrollLeft;
        if (prevTableScrollTop !== null) tableScrollEl.scrollTop = prevTableScrollTop;
      }
      if (prevPageScrollY > 0 && Math.abs((window.scrollY || 0) - prevPageScrollY) > 1) {
        window.scrollTo({ top: prevPageScrollY, left: 0, behavior: 'auto' });
      }
    };
    restoreBudgetScroll();
    requestAnimationFrame(restoreBudgetScroll);
  }
  lastBudgetRenderSignature = budgetRenderSignature;
}

function buildBudgetMonthStatusHtml(bm, focusIdx, netIncome) {
  const monthTotal = round2(Number(bm.monthTotals[focusIdx] ?? 0));
  const net = round2(Math.max(0, Number(netIncome) || 0));
  if (net <= 0) return `<span class="budget-total-status" id="budget-total-status"></span>`;
  const free = round2(net - monthTotal);
  return free >= 0
    ? `<span class="budget-total-status is-ok" id="budget-total-status">Libre <span class="budget-dist-val tabular">${formatSignedEuro(free)}</span></span>`
    : `<span class="budget-total-status is-over" id="budget-total-status">Exceso <span class="budget-dist-val tabular">${formatSignedEuro(free)}</span></span>`;
}

function buildBudgetDistHtml(bm, focusIdx, netIncome) {
  const monthName = (financeState.months[focusIdx] || '').trim() || `Mes ${focusIdx + 1}`;
  const monthTotal = round2(Number(bm.monthTotals[focusIdx] ?? 0));
  const net = round2(Math.max(0, Number(netIncome) || 0));
  const scale = Math.max(net, monthTotal);

  if (scale <= 0.005) {
    return `<div class="budget-dist-empty">Reparto · ${esc(monthName)}: añade importes en Sueldo o Presupuesto para ver la distribución visual.</div>`;
  }

  const palette = ['var(--primary)', 'var(--chart-c2)', 'var(--chart-c3)', 'var(--chart-c4)'];
  const nonZero = financeState.categories
    .map(cat => ({ name: (cat.name || '').trim() || 'Concepto', val: round2(Math.max(0, Number(cat.values?.[focusIdx] ?? 0))) }))
    .filter(x => x.val > 0.005)
    .sort((a, b) => b.val - a.val);

  const top = nonZero.slice(0, 4).map((item, idx) => ({
    label: item.name,
    val: item.val,
    color: palette[idx]
  }));
  const restSum = round2(nonZero.slice(4).reduce((s, x) => s + x.val, 0));
  if (restSum > 0.005) {
    top.push({ label: 'Otros', val: restSum, color: 'var(--chart-c5)' });
  }

  const free = round2(net - monthTotal);
  if (net > 0 && free > 0.005) {
    top.push({
      label: 'Libre',
      val: free,
      color: 'color-mix(in srgb, var(--secondary) 48%, transparent)',
      dotColor: 'var(--secondary)'
    });
  }


  return `
    <div class="budget-dist-top">
      <span class="budget-dist-title">
        <span>Reparto · ${esc(monthName)}</span>
      </span>
    </div>
    <div class="budget-dist-bar" role="img" aria-label="Distribución visual del presupuesto">
      ${top.map(seg => {
        const w = Math.max(1.5, (seg.val / scale) * 100);
        return `<span class="budget-dist-seg" style="width:${w.toFixed(2)}%;background:${seg.color}" title="${esc(seg.label)}: ${formatEuro(seg.val)}"></span>`;
      }).join('')}
    </div>
  `;
}


function refreshBudgetLiveTotals() {
  const associations = getBudgetMonthAssociations(financeState);
  const bm = computeMonthlyMetrics(financeState, associations.map(a => a.income));

  bm.monthTotals.forEach((tot, idx) => {
    const td = document.getElementById(`budget-col-tot-${idx}`);
    if (td) td.textContent = formatEuro(tot);
    const monthMeta = document.querySelector(`#tab-presupuesto [data-budget-month-meta="${idx}"]`);
    if (monthMeta) monthMeta.textContent = `Total ${formatEuro(tot)} · ${bm.monthIncomes[idx] > 0.005 ? `Libre ${formatSignedEuro(bm.monthIncomes[idx] - Number(tot || 0))}` : 'Sin sueldo'}`;
  });
  const focusIdx = Math.min(Math.max(0, Number(uiPrefs.budgetFocusMonthIdx) || 0), Math.max(0, financeState.months.length - 1));
  const focusTotal = Number(bm.monthTotals[focusIdx] ?? 0);
  const topLiveCategory = financeState.categories
    .map(cat => ({ id: cat.id, value: Math.max(0, Number(cat.values?.[focusIdx] ?? 0)) }))
    .filter(item => item.value > 0.005)
    .sort((a, b) => b.value - a.value)[0]?.id || null;
  document.querySelectorAll('#tab-presupuesto .budget-table tbody tr[data-cat-id]').forEach(row => {
    row.classList.toggle('is-top-category', row.dataset.catId === String(topLiveCategory || ''));
  });
  financeState.categories.forEach((cat, cIdx) => {
    const v = Number(cat.values[focusIdx] ?? 0);
    const row = Array.from(document.querySelectorAll('#tab-presupuesto .budget-table tbody tr[data-cat-id]')).find(el => el.dataset.catId === String(cat.id));
    if (row) row.classList.toggle('is-major-share', focusTotal > 0.005 && v / focusTotal > 0.5);
    const pctNum = (focusTotal > 0 && v > 0) ? Math.min(100, Math.round((v / focusTotal) * 100)) : 0;
    const pctEl = document.getElementById(`budget-cat-pct-${cIdx}`);
    if (pctEl) pctEl.textContent = pctNum > 0 ? `${pctNum}%` : '';
    const trigEl = document.getElementById(`budget-cat-trig-${cIdx}`);
    if (trigEl) trigEl.style.setProperty('--cat-pct', `${pctNum}%`);
  });
  const distEl = document.getElementById('budget-dist-wrap');
  if (distEl) distEl.innerHTML = buildBudgetDistHtml(bm, focusIdx, bm.monthIncomes[focusIdx] ?? 0);
  const statusEl = document.getElementById('budget-total-status');
  if (statusEl) statusEl.outerHTML = buildBudgetMonthStatusHtml(bm, focusIdx, bm.monthIncomes[focusIdx] ?? 0);
  renderSummaryStrip();
}

function openBudgetCategoryModal(cIdx, initialEditSubId = null) {
  if (guardBudgetEdit('abrir el editor de categoría')) return;
  const cat = financeState.categories[cIdx]; if (!cat) return;
  let root = document.getElementById('modal-root');
  if (!root) { root = document.createElement('div'); root.id = 'modal-root'; document.body.appendChild(root); }
  root.style.cssText = 'position:relative;z-index:10001;display:block;visibility:visible';
  try {
    openBudgetCategoryModalFull(cIdx, initialEditSubId);
    const backdrop = document.getElementById('bcat-modal-backdrop');
    if (!backdrop || !backdrop.isConnected) throw new Error('El editor no llegó a montar su capa visual');
    backdrop.style.cssText += ';z-index:10002;display:flex;visibility:visible;opacity:1;pointer-events:auto';
    const modal = backdrop.querySelector('.bcat-modal-card');
    if (!modal) throw new Error('No se encontró el panel del editor');
    modal.style.visibility = 'visible'; modal.style.opacity = '1';
  } catch (error) { console.error('[Budget editor] Error al abrir el editor completo:', error); renderBudgetCategoryFallbackEditor(cIdx, error); }
}
function renderBudgetCategoryFallbackEditor(cIdx, error) {
  if (guardBudgetEdit('abrir el editor de categoría')) return;
  const cat = financeState.categories[cIdx]; if (!cat) return;
  let root = document.getElementById('modal-root');
  if (!root) { root = document.createElement('div'); root.id = 'modal-root'; document.body.appendChild(root); }
  root.style.cssText = 'position:relative;z-index:10001;display:block;visibility:visible';
  const safeColor = /^#[0-9a-f]{6}$/i.test(String(cat.color || '')) ? cat.color : '#64748B';
  root.innerHTML = `
    <div class="modal-backdrop" id="bcat-modal-backdrop" style="z-index:10002;display:flex;visibility:visible;opacity:1;pointer-events:auto">
      <div class="modal-card bcat-modal-card" role="dialog" aria-modal="true" aria-labelledby="bcat-fallback-title" style="visibility:visible;opacity:1">
        <div class="modal-title" id="bcat-fallback-title">Editar «${esc(cat.name || 'Concepto')}»</div>
        <div class="bcat-appearance-fields">
          <div class="field-group"><label class="field-label" for="bcat-icon-select">Icono</label><select class="input" id="bcat-icon-select">${[['default','Automático'],['home','🏠 Hogar'],['food','🍽️ Comida'],['car','🚗 Transporte'],['heart','❤️ Salud'],['shopping','🛒 Compras'],['briefcase','💼 Trabajo'],['plane','✈️ Viajes'],['gift','🎁 Regalos'],['star','⭐ Favoritos'],['wallet','💶 Finanzas'],['tag','🏷️ General']].map(([v,l]) => `<option value="${v}" ${(cat.icon || 'default') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field-group"><label class="field-label" for="bcat-color-input">Color de categoría</label><input class="input bcat-color-input" id="bcat-color-input" type="color" value="${safeColor}" /></div>
        </div>
        <div class="field-group"><label class="field-label" for="bcat-fallback-name">Nombre del concepto</label><input class="input" id="bcat-fallback-name" maxlength="60" value="${esc(cat.name || '')}" /></div>
        <p class="subtle-meta-text">Editor de recuperación activado. El resto del presupuesto no se modifica.</p>
        <p class="subtle-meta-text" id="bcat-fallback-diagnostic" style="font-size:.68rem;overflow-wrap:anywhere">Obteniendo diagnóstico…</p>
        <div class="modal-actions"><button type="button" class="btn btn-ghost" id="bcat-fallback-cancel">Cancelar</button><button type="button" class="btn btn-primary" id="bcat-fallback-save">Guardar</button></div>
      </div>
    </div>`;
  const backdrop = root.querySelector('#bcat-modal-backdrop');
  backdrop.onclick = event => { if (event.target === backdrop) closeModal(); };
  root.querySelector('#bcat-fallback-cancel').onclick = closeModal;
  root.querySelector('#bcat-fallback-save').onclick = () => {
    if (guardBudgetEdit('guardar la categoría')) { closeModal(); return; }
    const name = root.querySelector('#bcat-fallback-name').value.trim().slice(0,60);
    if (!name) { showToast('Escribe un nombre para el concepto'); return; }
    cat.name=name; cat.icon=root.querySelector('#bcat-icon-select').value; cat.color=root.querySelector('#bcat-color-input').value;
    saveFinanceState(true); closeModal(); renderBudgetTab(); showToast('Apariencia de categoría guardada');
  };
  const subValue = cat.subItems ?? cat.subitems ?? cat.subcategories ?? cat.items ?? cat.children ?? null;
  const shape = subValue === null ? 'sin campo de subítems'
    : Array.isArray(subValue) ? `array(${subValue.length})`
    : typeof subValue === 'object' ? `objeto(${Object.keys(subValue).slice(0, 8).join(', ') || 'vacío'})`
    : typeof subValue;
  const firstShape = Array.isArray(subValue) && subValue[0] && typeof subValue[0] === 'object'
    ? Object.keys(subValue[0]).slice(0, 10).join(', ')
    : '';
  const diagnostic = root.querySelector('#bcat-fallback-diagnostic');
  if (diagnostic) diagnostic.textContent = `Error: ${error?.name || 'Error'} · ${error?.message || String(error)}. Datos: ${shape}${firstShape ? ` · campos: ${firstShape}` : ''}.`;
  console.warn('[Budget editor] Se mostró el editor de recuperación:', error, { categoryKeys: Object.keys(cat), subItemsShape: shape, firstSubItemKeys: firstShape });
}
function openBudgetCategoryModalFull(cIdx, initialEditSubId = null) {
  if (guardBudgetEdit('abrir el editor de categoría')) return;
  const cat = financeState.categories[cIdx];
  if (!cat) return;
  const scopeAtOpen = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  const targetCatId = cat.id;
  const months = financeState.months.slice();
  const budgetCategoryPalette = ['var(--primary)', 'var(--chart-c2)', 'var(--chart-c3)', 'var(--chart-c4)'];
  const draft = {
    name: String(cat.name || '').slice(0, 60),
    icon: cat.icon || 'default',
    color: /^#[0-9a-f]{6}$/i.test(String(cat.color || '')) ? cat.color : (budgetCategoryPalette[cIdx % budgetCategoryPalette.length] || '#64748B'),
    values: months.map((_, mIdx) => clamp(round2(parseNum(cat.values?.[mIdx] ?? 0)), 0, 1e6)),
    ...normalizeBudgetCheckFields(cat, months),
    subItems: Array.isArray(cat.subItems)
      ? cat.subItems.map((s, idx) => ({
          id: s.id || `subcat_${uid('sc')}_${idx}`,
          name: String(s.name || '').slice(0, 60),
          values: months.map((_, mIdx) => clamp(round2(parseNum(s.values?.[mIdx] ?? 0)), 0, 1e6)),
          ...normalizeBudgetCheckFields(s, months)
        }))
      : []
  };
  let pendingDelIdx = -1;
  let isDirty = false;
  let subSearchQuery = '';
  let subSortMode = 'manual';
  const initialSubOrder = draft.subItems.map(s => s.id);
  let directCopyFromIdx = 0;
  const subCopyFromIdx = {};
  const focusMonthIdx = Math.min(Math.max(0, Number(uiPrefs.budgetFocusMonthIdx) || 0), Math.max(0, months.length - 1));
  const expandedSubIds = new Set(
    initialEditSubId && draft.subItems.some(s => s.id === initialEditSubId) ? [initialEditSubId] : []
  );

  const computeDraftTotals = () => {
    if (draft.subItems.length === 0) return draft.values.slice();
    return months.map((_, mIdx) =>
      clamp(round2(draft.subItems.reduce((sum, s) => sum + clamp(round2(Number(s.values?.[mIdx] ?? 0)), 0, 1e6), 0)), 0, 1e6)
    );
  };

  const applySubSort = (mode) => {
    subSortMode = mode;
    if (mode === 'manual') {
      const rank = new Map(initialSubOrder.map((id, idx) => [id, idx]));
      draft.subItems.sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 9999) - (rank.has(b.id) ? rank.get(b.id) : 9999));
    } else if (mode === 'name_asc') {
      draft.subItems.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es', { sensitivity: 'base' }));
    } else if (mode === 'name_desc') {
      draft.subItems.sort((a, b) => String(b.name || '').localeCompare(String(a.name || ''), 'es', { sensitivity: 'base' }));
    } else if (mode === 'amount_desc' || mode === 'amount_asc') {
      const valOf = s => clamp(round2(parseNum(s.values?.[focusMonthIdx] ?? 0)), 0, 1e6);
      draft.subItems.sort((a, b) => mode === 'amount_desc' ? valOf(b) - valOf(a) : valOf(a) - valOf(b));
    }
    isDirty = true;
  };

  const applyCopySeries = (arr, fromIdx, mode) => {
    const safeFrom = Math.min(Math.max(0, Number(fromIdx) || 0), Math.max(0, months.length - 1));
    const sourceVal = clamp(round2(parseNum(arr[safeFrom] ?? 0)), 0, 1e6);
    const updatedLabels = [];
    if (mode === 'all') {
      for (let m = 0; m < months.length; m++) {
        arr[m] = sourceVal;
        updatedLabels.push(months[m]);
      }
    } else {
      for (let m = safeFrom; m < months.length; m += 2) {
        arr[m] = sourceVal;
        updatedLabels.push(months[m]);
      }
    }
    return { sourceVal, updatedLabels };
  };

  const root = document.getElementById('modal-root');

  const updateTotalsStrip = () => {
    const totals = computeDraftTotals();
    totals.forEach((tot, mIdx) => {
      const el = root.querySelector(`[data-bcat-tot="${mIdx}"]`);
      if (el) el.textContent = formatEuro(tot);
    });
  };

  const getVisibleSubEntries = () => {
    const q = subSearchQuery.trim().toLowerCase();
    return draft.subItems
      .map((sub, sIdx) => ({ sub, sIdx }))
      .filter(({ sub }) => !q || String(sub.name || '').toLowerCase().includes(q));
  };

  const updateSubSearchVisibility = () => {
    const q = subSearchQuery.trim().toLowerCase();
    let visibleCount = 0;
    root.querySelectorAll('[data-bcat-subcard]').forEach(card => {
      const sIdx = Number(card.dataset.bcatSubcard);
      const sub = draft.subItems[sIdx];
      const match = !q || String(sub?.name || '').toLowerCase().includes(q);
      card.style.display = match ? '' : 'none';
      if (match) visibleCount++;
    });
    const emptyEl = root.querySelector('#bcat-sub-empty-search');
    if (emptyEl) emptyEl.style.display = (draft.subItems.length > 0 && visibleCount === 0) ? '' : 'none';
  };

  const renderModalBody = (focusSelector = null) => {
    const prevScrollEl = root.querySelector('.bcat-modal-scroll');
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;
    const totals = computeDraftTotals();
    const hasSubs = draft.subItems.length > 0;
    const visibleSubs = getVisibleSubEntries();
    const showFilterBar = draft.subItems.length >= 2;
    const allExpanded = hasSubs && draft.subItems.every(s => expandedSubIds.has(s.id));
    const focusMonthLabel = months[focusMonthIdx] || `Mes ${focusMonthIdx + 1}`;
    root.innerHTML = `
      <div class="modal-backdrop" id="bcat-modal-backdrop">
        <div class="modal-card bcat-modal-card" role="dialog" aria-modal="true">
          <div>
            <div class="modal-title">${hasSubs ? `Desglose de "${esc(draft.name || 'Concepto')}"` : `Editar "${esc(draft.name || 'Concepto')}"`}</div>
          </div>

          <div class="bcat-appearance-fields">
            <div class="field-group">
              <label class="field-label" for="bcat-icon-select">Icono</label>
              <select class="input" id="bcat-icon-select">
                ${[['default','Automático'],['home','🏠 Hogar'],['food','🍽️ Comida'],['car','🚗 Transporte'],['heart','❤️ Salud'],['shopping','🛒 Compras'],['briefcase','💼 Trabajo'],['plane','✈️ Viajes'],['gift','🎁 Regalos'],['star','⭐ Favoritos'],['wallet','💶 Finanzas'],['tag','🏷️ General']].map(([v,l]) => `<option value="${v}" ${draft.icon===v?'selected':''}>${l}</option>`).join('')}
              </select>
            </div>
            <div class="field-group">
              <label class="field-label" for="bcat-color-input">Color de categoría</label>
              <input class="input bcat-color-input" id="bcat-color-input" type="color" value="${draft.color}" aria-label="Color de categoría" />
            </div>
          </div>

          <div class="bcat-modal-scroll">
            <div class="field-group">
              <label class="field-label" for="bcat-name-input">Nombre del concepto</label>
              <input class="input" id="bcat-name-input" type="text" maxlength="60" value="${esc(draft.name)}" placeholder="Ej. Servicios" />
            </div>
            <div>
              <div class="field-label" style="margin-bottom:0.3rem">${hasSubs ? 'Total mensual calculado' : 'Totales del concepto'}</div>
              <div class="bcat-totals-strip">
                ${months.map((mName, mIdx) => `
                  <div class="bcat-total-chip">
                    <span class="bcat-total-chip-label">${esc(mName)}</span>
                    <span class="bcat-total-chip-val" data-bcat-tot="${mIdx}">${formatEuro(totals[mIdx] ?? 0)}</span>
                  </div>
                `).join('')}
              </div>
            </div>

            ${hasSubs ? `
              <div style="display:flex;flex-direction:column;gap:0.5rem">
                <div class="bcat-sub-tools">
                  <div style="display:inline-flex;align-items:center;gap:0.45rem;flex-wrap:wrap">
                    <span class="field-label">Subítems (${draft.subItems.length})</span>
                    ${showFilterBar ? `
                      <button type="button" class="bcat-inline-link" id="bcat-toggle-all-subs">${allExpanded ? 'Contraer todos' : 'Expandir todos'}</button>
                    ` : ''}
                  </div>
                  <button type="button" class="btn btn-emerald" id="bcat-add-sub" style="min-height:36px;padding:0.3rem 0.7rem;font-size:0.8rem">+ Añadir subítem</button>
                </div>
                ${showFilterBar ? `
                  <div class="bcat-filter-row">
                    <input class="input" type="search" id="bcat-sub-search" value="${esc(subSearchQuery)}" placeholder="Buscar subítem..." aria-label="Buscar subítem" />
                    <select id="bcat-sub-sort" aria-label="Ordenar subítems">
                      <option value="manual" ${subSortMode === 'manual' ? 'selected' : ''}>Orden original</option>
                      <option value="name_asc" ${subSortMode === 'name_asc' ? 'selected' : ''}>Nombre A → Z</option>
                      <option value="name_desc" ${subSortMode === 'name_desc' ? 'selected' : ''}>Nombre Z → A</option>
                      <option value="amount_desc" ${subSortMode === 'amount_desc' ? 'selected' : ''}>Mayor importe (${esc(focusMonthLabel)})</option>
                      <option value="amount_asc" ${subSortMode === 'amount_asc' ? 'selected' : ''}>Menor importe (${esc(focusMonthLabel)})</option>
                    </select>
                  </div>
                ` : ''}
                <div id="bcat-sub-empty-search" class="bcat-empty-search" style="display:${visibleSubs.length === 0 ? '' : 'none'}">
                  No hay subítems que coincidan con «${esc(subSearchQuery)}».
                </div>
                ${draft.subItems.map((sub, sIdx) => {
                  const isMatch = !subSearchQuery.trim() || String(sub.name || '').toLowerCase().includes(subSearchQuery.trim().toLowerCase());
                  const fromIdx = Math.min(Math.max(0, Number(subCopyFromIdx[sub.id]) || 0), Math.max(0, months.length - 1));
                  const isExpanded = expandedSubIds.has(sub.id);
                  const displayName = (sub.name || '').trim() || 'Sin nombre';
                  const focusAmt = sub.values[focusMonthIdx] ?? 0;
                  const subFocusTotal = draft.subItems.reduce((sum, item) => sum + Math.max(0, Number(item.values?.[focusMonthIdx] ?? 0)), 0);
                  const subSharePct = subFocusTotal > 0.005 ? Math.min(100, Math.max(0, focusAmt) / subFocusTotal * 100) : 0;
                  return `
                  <div class="bcat-subitem-card${isExpanded ? ' is-expanded' : ''}" data-bcat-subcard="${sIdx}" style="${isMatch ? '' : 'display:none'}">
                    <div class="bcat-subitem-head">
                      <button type="button" class="bcat-subitem-toggle" data-bcat-subtoggle="${sIdx}" aria-expanded="${isExpanded ? 'true' : 'false'}" title="${isExpanded ? 'Contraer subítem' : 'Desplegar subítem'}">
                        <svg class="budget-cat-chevron${isExpanded ? ' open' : ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.29 6.71a.996.996 0 0 0 0 1.41L13.17 12l-3.88 3.88a.996.996 0 1 0 1.41 1.41l4.59-4.59a.996.996 0 0 0 0-1.41L10.7 6.7c-.38-.38-1.02-.38-1.41.01z"/></svg>
                        <span class="bcat-subitem-title" data-bcat-sublabel="${sIdx}">${esc(displayName)}</span>
                        <span class="bcat-subitem-sum" data-bcat-subsum="${sIdx}" title="${esc(focusMonthLabel)}">${formatEuro(focusAmt)}</span>
                      </button>
                      ${pendingDelIdx === sIdx ? `
                        <div class="bcat-del-confirm">
                          <button type="button" class="bcat-del-yes" data-bcat-subdel-yes="${sIdx}">Quitar</button>
                          <button type="button" data-bcat-subdel-no="${sIdx}">No</button>
                        </div>
                      ` : `
                        <div class="row-action-btns">
                          <button type="button" class="pencil-edit-btn bcat-pencil-sm" data-bcat-subedit="${sIdx}" title="${isExpanded ? 'Cerrar edición' : 'Editar subítem'}" aria-label="Editar ${esc(displayName)}" style="${isExpanded ? 'background:var(--primary-tint);border-color:var(--primary-border);color:var(--primary);opacity:1' : ''}">
                            ${PENCIL_ICON_SVG}
                          </button>
                          <button type="button" class="mini-del-btn" data-bcat-subdel="${sIdx}" title="Quitar subítem" aria-label="Quitar ${esc(displayName)}">
                            ${TRASH_ICON_SVG}
                          </button>
                        </div>
                      `}
                    </div>
                    <div class="bcat-subitem-share" aria-label="${formatPercent(subSharePct)}% del total de subítems">
                      <span class="bcat-subitem-share-track"><span data-bcat-subshare="${sIdx}" style="width:${subSharePct.toFixed(2)}%"></span></span>
                      <small data-bcat-subshare-label="${sIdx}">${formatPercent(subSharePct)}%</small>
                    </div>
                    ${isExpanded ? `
                      <div class="bcat-subitem-body">
                        <div class="field-group" style="gap:0.2rem">
                          <label class="field-label" style="font-size:0.7rem">Nombre del subítem</label>
                          <input class="input" type="text" maxlength="60" value="${esc(sub.name)}" placeholder="Ej. Netflix, Luz, Gimnasio..." data-bcat-subname="${sIdx}" style="min-height:38px" />
                        </div>
                        <div class="bcat-months-grid">
                          ${months.map((mName, mIdx) => `
                            <div class="bcat-month-field">
                              <label>${esc(mName)}</label>
                              <input class="input tabular" type="number" step="0.01" min="0" value="${sub.values[mIdx] ?? 0}" data-bcat-subval-s="${sIdx}" data-bcat-subval-m="${mIdx}" />
                              ${buildBudgetMonthLinkSelectHtml(`data-bcat-sublink="${sIdx}" data-bcat-sublink-m="${mIdx}"`, sub, mIdx, mName)}
                            </div>
                          `).join('')}
                        </div>
                        ${months.length > 1 ? `
                          <div class="bcat-copy-bar">
                            <span class="bcat-copy-label">Repetir desde</span>
                            <select class="bcat-copy-select" data-bcat-subfrom="${sIdx}" aria-label="Mes de origen para repetir">
                              ${months.map((mName, mIdx) => `<option value="${mIdx}" ${mIdx === fromIdx ? 'selected' : ''}>${esc(mName)}</option>`).join('')}
                            </select>
                            <button type="button" class="bcat-copy-chip" data-bcat-subcopy="${sIdx}" data-bcat-copymode="all">Todos</button>
                            ${months.length > 2 ? `
                              <button type="button" class="bcat-copy-chip" data-bcat-subcopy="${sIdx}" data-bcat-copymode="alt" title="Copia desde el mes elegido saltando un mes (mes por medio)">Mes por medio</button>
                            ` : ''}
                          </div>
                        ` : ''}
                        <div class="bcat-subitem-done-row">
                          <button type="button" class="bcat-inline-link" data-bcat-subdone="${sIdx}">Listo</button>
                        </div>
                      </div>
                    ` : ''}
                  </div>
                `;
                }).join('')}
              </div>
            ` : `
              <div class="bcat-subitem-card is-direct">
                <div class="bcat-sub-tools">
                  <span class="field-label">Importes por mes</span>
                </div>
                <small class="subtle-meta-text">Conexión a deuda/ahorro debajo de cada importe: cada mes es independiente.</small>
                <div class="bcat-months-grid">
                  ${months.map((mName, mIdx) => `
                    <div class="bcat-month-field">
                      <label>${esc(mName)}</label>
                      <input class="input tabular" type="number" step="0.01" min="0" value="${draft.values[mIdx] ?? 0}" data-bcat-direct-m="${mIdx}" />
                      ${buildBudgetMonthLinkSelectHtml(`data-bcat-direct-link-m="${mIdx}"`, draft, mIdx, mName)}
                    </div>
                  `).join('')}
                </div>
                ${months.length > 1 ? `
                  <div class="bcat-copy-bar">
                    <span class="bcat-copy-label">Repetir desde</span>
                    <select class="bcat-copy-select" id="bcat-direct-from" aria-label="Mes de origen para repetir">
                      ${months.map((mName, mIdx) => `<option value="${mIdx}" ${mIdx === directCopyFromIdx ? 'selected' : ''}>${esc(mName)}</option>`).join('')}
                    </select>
                    <button type="button" class="bcat-copy-chip" data-bcat-directcopy="all">Todos</button>
                    ${months.length > 2 ? `
                      <button type="button" class="bcat-copy-chip" data-bcat-directcopy="alt" title="Copia desde el mes elegido saltando un mes (mes por medio)">Mes por medio</button>
                    ` : ''}
                  </div>
                ` : ''}
                <div style="display:flex;justify-content:flex-start;padding-top:0.2rem">
                  <button type="button" class="btn btn-emerald" id="bcat-add-sub" style="min-height:38px;font-size:0.82rem">+ Añadir subítem</button>
                </div>
              </div>
            `}
          </div>

          <div class="modal-actions" style="margin-top:0;justify-content:space-between;flex-wrap:wrap">
            ${financeState.categories.length > 1 ? `
              <button class="btn btn-ghost" id="bcat-delete-cat" type="button" style="color:var(--rose)">Eliminar concepto</button>
            ` : `<span></span>`}
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;justify-content:flex-end">
              <button class="btn btn-ghost" id="bcat-duplicate-cat" type="button" title="Crear una copia de este concepto con sus importes y subítems">⧉ Duplicar</button>
              <button class="btn btn-ghost" id="bcat-cancel" type="button">Cancelar</button>
              <button class="btn btn-primary" id="bcat-save" type="button">Guardar</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('bcat-modal-backdrop').onclick = e => {
      if (e.target.id === 'bcat-modal-backdrop') {
        if (isDirty) {
          showToast('Tienes cambios sin guardar. Pulsa Guardar o Cancelar.');
        } else {
          closeModal();
        }
      }
    };
    document.getElementById('bcat-cancel').onclick = closeModal;

    const delCatBtn = document.getElementById('bcat-delete-cat');
    if (delCatBtn) {
      delCatBtn.onclick = () => {
        const target = financeState.categories.find(c => c.id === targetCatId) || financeState.categories[cIdx];
        if (!target || financeState.categories.length <= 1) return;
        const cName = target.name || 'Concepto';
        const subCount = Array.isArray(target.subItems) ? target.subItems.length : 0;
        showConfirmDialog({
          title: '¿Eliminar concepto?',
          message: `Se eliminará la fila «${cName}»${subCount ? ` y sus ${subCount} subítem(s)` : ''} del presupuesto. Podrás revertirlo con Deshacer.`,
          confirmLabel: 'Eliminar',
          onConfirm: () => {
            if (guardBudgetEdit('eliminar conceptos') || budgetScopeChangedSince(scopeAtOpen)) return;
            if (!reverseBudgetCategoryApplications(target)) return;
            expandedBudgetCatIds.delete(target.id);
            const rmIdx = financeState.categories.findIndex(c => c.id === target.id);
            if (rmIdx >= 0) financeState.categories.splice(rmIdx, 1);
            saveFinanceState();
            renderBudgetTab();
            showUndoToast(`Concepto "${cName}" eliminado`, () => performUndo());
          }
        });
      };
    }

    const dupCatBtn = document.getElementById('bcat-duplicate-cat');
    if (dupCatBtn) {
      dupCatBtn.onclick = () => {
        if (typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance')) { showToast('Solo ver: no puedes duplicar conceptos'); return; }
        if (financeState.categories.length >= 50) { showToast('Máximo de 50 conceptos alcanzado'); return; }
        const srcIdx = financeState.categories.findIndex(c => c.id === targetCatId);
        const src = financeState.categories[srcIdx >= 0 ? srcIdx : cIdx];
        if (!src) return;
        commitPendingTypingSnapshot();
        pushUndoSnapshot(financeState);
        const copy = clone(src);
        copy.id = uid('cat');
        copy.name = `${String(src.name || 'Concepto').slice(0, 52)} (copia)`.slice(0, 60);
        copy.values = financeState.months.map((_, mIdx) => clamp(round2(parseNum(src.values?.[mIdx] ?? 0)), 0, 1e6));
        copy.doneMonths = financeState.months.map(() => false);
        copy.appliedAmounts = financeState.months.map(() => 0);
        copy.appliedLinks = financeState.months.map(() => '');
        copy.monthLinks = financeState.months.map((_, mIdx) => String(src.monthLinks?.[mIdx] || ''));
        copy.subItems = (Array.isArray(src.subItems) ? src.subItems : []).map(s => ({
          ...clone(s),
          id: uid('subcat'),
          values: financeState.months.map((_, mIdx) => clamp(round2(parseNum(s.values?.[mIdx] ?? 0)), 0, 1e6)),
          doneMonths: financeState.months.map(() => false),
          appliedAmounts: financeState.months.map(() => 0),
          appliedLinks: financeState.months.map(() => ''),
          monthLinks: financeState.months.map((_, mIdx) => String(s.monthLinks?.[mIdx] || ''))
        }));
        financeState.categories.splice((srcIdx >= 0 ? srcIdx : cIdx) + 1, 0, copy);
        saveFinanceState();
        closeModal();
        renderBudgetTab();
        showToast(`Concepto duplicado: «${copy.name}»`);
      };
    }

    const nameInp = document.getElementById('bcat-name-input');
    nameInp.oninput = e => { draft.name = e.target.value.slice(0, 60); isDirty = true; };
    const iconSelect = document.getElementById('bcat-icon-select');
    if (iconSelect) iconSelect.onchange = e => { draft.icon = e.target.value; isDirty = true; };
    const colorInput = document.getElementById('bcat-color-input');
    if (colorInput) colorInput.oninput = e => { draft.color = e.target.value; isDirty = true; };
    const applyDraftLink = (leaf, value, mIdx) => {
      if (!leaf || !Number.isInteger(mIdx) || mIdx < 0 || mIdx >= months.length) return;
      if (!Array.isArray(leaf.monthLinks)) leaf.monthLinks = months.map(() => '');
      leaf.monthLinks[mIdx] = parseBudgetLink(value) ? value : '';
      isDirty = true;
    };
    root.querySelectorAll('[data-bcat-direct-link-m]').forEach(sel => {
      sel.onchange = e => applyDraftLink(draft, e.target.value, Number(sel.dataset.bcatDirectLinkM));
    });
    root.querySelectorAll('[data-bcat-sublink]').forEach(sel => {
      sel.onchange = e => {
        const sub = draft.subItems[Number(sel.dataset.bcatSublink)];
        if (sub) applyDraftLink(sub, e.target.value, Number(sel.dataset.bcatSublinkM));
      };
    });

    const subSearchInp = document.getElementById('bcat-sub-search');
    if (subSearchInp) {
      subSearchInp.oninput = e => {
        subSearchQuery = e.target.value;
        updateSubSearchVisibility();
      };
    }

    const subSortSel = document.getElementById('bcat-sub-sort');
    if (subSortSel) {
      subSortSel.onchange = e => {
        applySubSort(e.target.value);
        renderModalBody();
      };
    }

    const toggleAllSubsBtn = document.getElementById('bcat-toggle-all-subs');
    if (toggleAllSubsBtn) {
      toggleAllSubsBtn.onclick = () => {
        const shouldExpand = !draft.subItems.every(s => expandedSubIds.has(s.id));
        if (shouldExpand) {
          draft.subItems.forEach(s => expandedSubIds.add(s.id));
        } else {
          expandedSubIds.clear();
        }
        renderModalBody();
      };
    }

    const addSubBtn = document.getElementById('bcat-add-sub');
    if (addSubBtn) {
      addSubBtn.onclick = () => {
        if (draft.subItems.length >= 40) { showToast('Máximo de 40 subítems por concepto'); return; }
        isDirty = true;
        pendingDelIdx = -1;
        subSearchQuery = '';
        if (draft.subItems.length === 0) {
          const hasExistingValue = draft.values.some(v => Number(v) > 0);
          if (hasExistingValue) {
            draft.subItems.push({
              id: uid('subcat'),
              name: 'General',
              values: draft.values.slice(),
              monthLinks: (draft.monthLinks || []).slice(),
              doneMonths: (draft.doneMonths || []).slice(),
              appliedAmounts: (draft.appliedAmounts || []).slice(),
              appliedLinks: (draft.appliedLinks || []).slice()
            });
            draft.monthLinks = months.map(() => '');
            draft.doneMonths = months.map(() => false);
            draft.appliedAmounts = months.map(() => 0);
            draft.appliedLinks = months.map(() => '');
          }
        }
        const newId = uid('subcat');
        draft.subItems.push({
          id: newId,
          name: '',
          values: new Array(months.length).fill(0),
          ...normalizeBudgetCheckFields(null, months)
        });
        initialSubOrder.push(newId);
        expandedSubIds.add(newId);
        renderModalBody(`[data-bcat-subname="${draft.subItems.length - 1}"]`);
      };
    }

    const directFromSel = document.getElementById('bcat-direct-from');
    if (directFromSel) {
      directFromSel.onchange = e => {
        directCopyFromIdx = Math.min(Math.max(0, Number(e.target.value) || 0), Math.max(0, months.length - 1));
      };
    }

    root.querySelectorAll('[data-bcat-directcopy]').forEach(btn => {
      btn.onclick = () => {
        const mode = btn.dataset.bcatDirectcopy === 'alt' ? 'alt' : 'all';
        const { sourceVal, updatedLabels } = applyCopySeries(draft.values, directCopyFromIdx, mode);
        isDirty = true;
        renderModalBody();
        showToast(mode === 'alt'
          ? `Mes por medio (${formatEuro(sourceVal)}): ${updatedLabels.join(', ')}`
          : `Copiado ${formatEuro(sourceVal)} a todos los meses`);
      };
    });

    root.querySelectorAll('[data-bcat-direct-m]').forEach(inp => {
      inp.oninput = e => {
        const mIdx = Number(e.target.dataset.bcatDirectM);
        draft.values[mIdx] = clamp(parseNum(e.target.value), 0, 1e6);
        isDirty = true;
        updateTotalsStrip();
      };
    });

    root.querySelectorAll('[data-bcat-subtoggle]').forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.dataset.bcatSubtoggle);
        const sub = draft.subItems[sIdx];
        if (!sub) return;
        if (expandedSubIds.has(sub.id)) expandedSubIds.delete(sub.id);
        else expandedSubIds.add(sub.id);
        renderModalBody();
      };
    });

    root.querySelectorAll('[data-bcat-subedit]').forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.dataset.bcatSubedit);
        const sub = draft.subItems[sIdx];
        if (!sub) return;
        if (expandedSubIds.has(sub.id)) {
          expandedSubIds.delete(sub.id);
          renderModalBody();
        } else {
          expandedSubIds.add(sub.id);
          renderModalBody(`[data-bcat-subname="${sIdx}"]`);
        }
      };
    });

    root.querySelectorAll('[data-bcat-subdone]').forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.dataset.bcatSubdone);
        const sub = draft.subItems[sIdx];
        if (sub) expandedSubIds.delete(sub.id);
        renderModalBody();
      };
    });

    root.querySelectorAll('[data-bcat-subname]').forEach(inp => {
      inp.oninput = e => {
        const sIdx = Number(e.target.dataset.bcatSubname);
        const val = e.target.value.slice(0, 60);
        draft.subItems[sIdx].name = val;
        isDirty = true;
        const lbl = root.querySelector(`[data-bcat-sublabel="${sIdx}"]`);
        if (lbl) lbl.textContent = val.trim() || 'Sin nombre';
      };
    });

    root.querySelectorAll('[data-bcat-subval-s]').forEach(inp => {
      inp.oninput = e => {
        const sIdx = Number(e.target.dataset.bcatSubvalS);
        const mIdx = Number(e.target.dataset.bcatSubvalM);
        const parsed = clamp(parseNum(e.target.value), 0, 1e6);
        draft.subItems[sIdx].values[mIdx] = parsed;
        isDirty = true;
        if (mIdx === focusMonthIdx) {
          const sumEl = root.querySelector(`[data-bcat-subsum="${sIdx}"]`);
          if (sumEl) sumEl.textContent = formatEuro(parsed);
          const subFocusTotal = draft.subItems.reduce((sum, item) => sum + Math.max(0, Number(item.values?.[focusMonthIdx] ?? 0)), 0);
          draft.subItems.forEach((item, index) => {
            const pct = subFocusTotal > 0.005 ? Math.min(100, Math.max(0, Number(item.values?.[focusMonthIdx] ?? 0)) / subFocusTotal * 100) : 0;
            const bar = root.querySelector(`[data-bcat-subshare="${index}"]`);
            const label = root.querySelector(`[data-bcat-subshare-label="${index}"]`);
            if (bar) bar.style.width = `${pct.toFixed(2)}%`;
            if (label) label.textContent = `${formatPercent(pct)}%`;
          });
        }
        updateTotalsStrip();
      };
    });

    root.querySelectorAll('[data-bcat-subfrom]').forEach(sel => {
      sel.onchange = e => {
        const sIdx = Number(sel.dataset.bcatSubfrom);
        const sub = draft.subItems[sIdx];
        if (sub) subCopyFromIdx[sub.id] = Math.min(Math.max(0, Number(e.target.value) || 0), Math.max(0, months.length - 1));
      };
    });

    root.querySelectorAll('[data-bcat-subcopy]').forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.dataset.bcatSubcopy);
        const sub = draft.subItems[sIdx];
        if (!sub) return;
        const mode = btn.dataset.bcatCopymode === 'alt' ? 'alt' : 'all';
        const fromIdx = Math.min(Math.max(0, Number(subCopyFromIdx[sub.id]) || 0), Math.max(0, months.length - 1));
        const { sourceVal, updatedLabels } = applyCopySeries(sub.values, fromIdx, mode);
        isDirty = true;
        renderModalBody();
        showToast(mode === 'alt'
          ? `Mes por medio (${formatEuro(sourceVal)}): ${updatedLabels.join(', ')}`
          : `Copiado ${formatEuro(sourceVal)} a todos los meses`);
      };
    });

    root.querySelectorAll('[data-bcat-subdel]').forEach(btn => {
      btn.onclick = () => {
        pendingDelIdx = Number(btn.dataset.bcatSubdel);
        renderModalBody();
      };
    });
    root.querySelectorAll('[data-bcat-subdel-no]').forEach(btn => {
      btn.onclick = () => {
        pendingDelIdx = -1;
        renderModalBody();
      };
    });
    root.querySelectorAll('[data-bcat-subdel-yes]').forEach(btn => {
      btn.onclick = () => {
        const sIdx = Number(btn.dataset.bcatSubdelYes);
        const removed = draft.subItems[sIdx];
        if (removed) expandedSubIds.delete(removed.id);
        draft.subItems.splice(sIdx, 1);
        pendingDelIdx = -1;
        isDirty = true;
        if (draft.subItems.length === 0) {
          draft.values = new Array(months.length).fill(0);
        }
        renderModalBody();
      };
    });

    document.getElementById('bcat-save').onclick = () => {
      if (guardBudgetEdit('guardar la categoría')) { closeModal(); return; }
      if (budgetScopeChangedSince(scopeAtOpen)) {
        closeModal();
        showToast('Cambió el acceso compartido; no guardé el editor abierto.');
        return;
      }
      const cleanName = (draft.name || '').trim().slice(0, 60);
      if (!cleanName) {
        showToast('Escribe un nombre para el concepto');
        nameInp.focus();
        return;
      }
      const cleanSubs = [];
      for (let i = 0; i < draft.subItems.length; i++) {
        const s = draft.subItems[i];
        const sName = (s.name || '').trim().slice(0, 60);
        const hasMoney = s.values.some(v => Number(v) > 0);
        if (!sName && !hasMoney) continue;
        cleanSubs.push({
          id: s.id || uid('subcat'),
          name: sName || `Subítem ${cleanSubs.length + 1}`,
          values: months.map((_, mIdx) => clamp(round2(parseNum(s.values?.[mIdx] ?? 0)), 0, 1e6)),
          ...normalizeBudgetCheckFields(s, months)
        });
      }

      const target = financeState.categories.find(c => c.id === targetCatId) || financeState.categories[cIdx];
      if (!target) {
        closeModal();
        showToast('No se encontró el concepto');
        return;
      }
      /* v226: si al editar desaparece una hoja con dinero ya aplicado
         (subítem quitado), se revierte ese importe. La herencia a
         «General» conserva la misma entrada y no se revierte. */
      const entryKey = entry => `${entry.mIdx}|${encodeBudgetLink(entry.link.type, entry.link.id, entry.link.subId)}|${entry.amount.toFixed(2)}`;
      const newLeaves = cleanSubs.length ? cleanSubs : [draft];
      const newEntryCounts = new Map();
      collectBudgetAppliedEntries(newLeaves).forEach(entry => {
        const key = entryKey(entry);
        newEntryCounts.set(key, (newEntryCounts.get(key) || 0) + 1);
      });
      const removedEntries = [];
      collectBudgetAppliedEntries(budgetLeavesOfCategory(target)).forEach(entry => {
        const key = entryKey(entry);
        const count = newEntryCounts.get(key) || 0;
        if (count > 0) newEntryCounts.set(key, count - 1);
        else removedEntries.push(entry);
      });
      const reversalValidation = validateBudgetAppliedReversals(removedEntries);
      if (!reversalValidation.ok) {
        showToast(reversalValidation.message || 'No pude revertir lo aplicado por el subítem quitado.');
        return;
      }
      pushBudgetLinkedUndoSnapshot(removedEntries, budgetLeavesOfCategory(target));
      const reversal = reverseBudgetAppliedEntries(removedEntries);
      if (!reversal.ok) {
        showToast(reversal.message || 'No pude revertir lo aplicado por el subítem quitado.');
        return;
      }
      target.name = cleanName;
      target.icon = draft.icon;
      target.color = draft.color;
      Object.assign(target, normalizeBudgetCheckFields(draft, months));
      target.subItems = cleanSubs;
      if (cleanSubs.length > 0) {
        syncCategoryFromSubItems(target, financeState.months.length);
      } else {
        target.values = financeState.months.map((_, mIdx) => clamp(round2(parseNum(draft.values?.[mIdx] ?? 0)), 0, 1e6));
      }
      const savedLocal = saveFinanceState(true);
      closeModal();
      renderBudgetTab();
      if (savedLocal) {
        showToast(cleanSubs.length > 0 ? `"${cleanName}" guardado (${cleanSubs.length} subítem${cleanSubs.length === 1 ? '' : 's'})` : `"${cleanName}" guardado`);
      }
    };

    if (focusSelector) {
      setTimeout(() => {
        const el = root.querySelector(focusSelector);
        if (el) { el.focus(); el.scrollIntoView({ behavior: (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) ? 'auto' : 'smooth', block: 'center' }); }
      }, 30);
    } else {
      const newScrollEl = root.querySelector('.bcat-modal-scroll');
      if (newScrollEl && prevScrollTop > 0) newScrollEl.scrollTop = prevScrollTop;
    }
  };

  const initFocusIdx = initialEditSubId ? draft.subItems.findIndex(s => s.id === initialEditSubId) : -1;
  renderModalBody(initFocusIdx >= 0 ? `[data-bcat-subname="${initFocusIdx}"]` : null);
}

function openCopyBudgetMonthModal() {
  if (guardBudgetEdit('copiar meses')) return;
  const scopeAtOpen = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  const months = financeState.months;
  if (!Array.isArray(months) || months.length === 0) return;
  const canAddMonth = months.length < 24;
  const defaultFrom = Math.min(Math.max(0, Number(uiPrefs.budgetFocusMonthIdx) || 0), months.length - 1);
  const defaultTo = defaultFrom + 1 < months.length
    ? String(defaultFrom + 1)
    : (canAddMonth ? 'NEW' : String(Math.max(0, defaultFrom - 1)));
  const nextSuggested = MONTH_SUGGESTIONS[months.length] || `Mes ${months.length + 1}`;
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="copy-month-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:420px">
        <div>
          <div class="modal-title">Copiar mes completo</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:0.75rem">
          <div class="field-group">
            <label class="field-label" for="copy-month-from">Mes de origen</label>
            <select class="input" id="copy-month-from">
              ${months.map((mName, mIdx) => `<option value="${mIdx}" ${mIdx === defaultFrom ? 'selected' : ''}>${esc(mName)}</option>`).join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="copy-month-to">Mes de destino</label>
            <select class="input" id="copy-month-to">
              ${canAddMonth ? `<option value="NEW" ${defaultTo === 'NEW' ? 'selected' : ''}>+ Crear mes nuevo (${esc(nextSuggested)})</option>` : ''}
              ${months.map((mName, mIdx) => `<option value="${mIdx}" ${String(mIdx) === defaultTo ? 'selected' : ''}>${esc(mName)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="copy-month-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="copy-month-confirm" type="button">Copiar</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('copy-month-backdrop').onclick = e => {
    if (e.target.id === 'copy-month-backdrop') closeModal();
  };
  document.getElementById('copy-month-cancel').onclick = closeModal;
  document.getElementById('copy-month-confirm').onclick = () => {
    if (guardBudgetEdit('copiar meses') || budgetScopeChangedSince(scopeAtOpen)) { closeModal(); return; }
    const fromIdx = Number(document.getElementById('copy-month-from').value);
    const toRaw = document.getElementById('copy-month-to').value;
    if (!Number.isInteger(fromIdx) || fromIdx < 0 || fromIdx >= financeState.months.length) return;
    if (toRaw !== 'NEW' && Number(toRaw) === fromIdx) {
      showToast('Elige un mes de destino distinto al de origen');
      return;
    }
    const existingTargetIdx = toRaw === 'NEW' ? -1 : Number(toRaw);
    const overwrittenEntries = existingTargetIdx >= 0
      ? (financeState.categories || []).flatMap(c => collectBudgetAppliedEntries(budgetLeavesOfCategory(c), existingTargetIdx))
      : [];
    const overwriteValidation = validateBudgetAppliedReversals(overwrittenEntries);
    if (!overwriteValidation.ok) {
      showToast(overwriteValidation.message || 'No pude revertir lo aplicado en el mes destino.');
      return;
    }
    pushBudgetLinkedUndoSnapshot(overwrittenEntries,
      (financeState.categories || []).flatMap(c => budgetLeavesOfCategory(c)));
    const overwriteReversal = reverseBudgetAppliedEntries(overwrittenEntries);
    if (!overwriteReversal.ok) {
      showToast(overwriteReversal.message || 'No pude revertir lo aplicado en el mes destino.');
      return;
    }
    let targetIdx;
    if (toRaw === 'NEW') {
      if (financeState.months.length >= 24) {
        showToast('Máximo de 24 meses alcanzado');
        return;
      }
      const newName = MONTH_SUGGESTIONS[financeState.months.length] || `Mes ${financeState.months.length + 1}`;
      financeState.months.push(newName);
      if (!Array.isArray(financeState.monthNotes)) financeState.monthNotes = [];
      financeState.monthNotes.push('');
      financeState.monthSalaryProfileIds = financeState.months.slice(0, -1).map((_, i) => String(financeState.monthSalaryProfileIds?.[i] || ''));
      financeState.monthSalaryProfileIds.push(String(financeState.monthSalaryProfileIds[fromIdx] || ''));
      targetIdx = financeState.months.length - 1;
      financeState.categories.forEach(c => {
        ensureBudgetCheckFields(c);
        c.values.push(0);
        c.doneMonths.push(false); c.appliedAmounts.push(0); c.appliedLinks.push(''); c.monthLinks.push('');
        if (Array.isArray(c.subItems)) {
          c.subItems.forEach(s => {
            ensureBudgetCheckFields(s);
            s.values.push(0);
            s.doneMonths.push(false); s.appliedAmounts.push(0); s.appliedLinks.push(''); s.monthLinks.push('');
          });
        }
      });
    } else {
      targetIdx = Number(toRaw);
    }

    financeState.categories.forEach(c => {
      budgetLeavesOfCategory(c).forEach(leaf => {
        ensureBudgetCheckFields(leaf);
        leaf.doneMonths[targetIdx] = false;
        leaf.appliedAmounts[targetIdx] = 0;
        leaf.appliedLinks[targetIdx] = '';
        leaf.monthLinks[targetIdx] = '';
      });
      if (Array.isArray(c.subItems) && c.subItems.length > 0) {
        c.subItems.forEach(s => {
          s.values[targetIdx] = clamp(round2(parseNum(s.values?.[fromIdx] ?? 0)), 0, 1e6);
        });
        syncCategoryFromSubItems(c, financeState.months.length);
      } else {
        c.values[targetIdx] = clamp(round2(parseNum(c.values?.[fromIdx] ?? 0)), 0, 1e6);
      }
    });

    uiPrefs.budgetFocusMonthIdx = targetIdx;
    saveUiPrefs();
    saveFinanceState(true);
    closeModal();
    renderBudgetTab();
    showToast(`Copiado "${financeState.months[fromIdx]}" en "${financeState.months[targetIdx]}"`);
  };
}

function bindBudgetEvents() {
  const container = document.getElementById('tab-presupuesto');
  if (container) container.querySelectorAll('[data-budget-check-c]').forEach(button => {
    button.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      toggleBudgetCheck(
        Number(button.dataset.budgetCheckC),
        button.dataset.budgetCheckSub || '',
        Number(button.dataset.budgetCheckM)
      );
    };
  });
  if (container) container.querySelectorAll('[data-budget-check-aggregate]').forEach(button => {
    button.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      const cIdx = Number(button.dataset.budgetCheckAggregate);
      const cat = financeState.categories[cIdx];
      if (!cat) return;
      // Solo despliega para marcar cada subítem; no cambia checks ni importes.
      expandedBudgetCatIds.add(cat.id);
      renderBudgetTab();
    };
  });
  const sortAmountBtn = container?.querySelector('[data-budget-sort-amount]');
  if (sortAmountBtn) sortAmountBtn.onclick = () => { uiPrefs.budgetSortByAmount = !Boolean(uiPrefs.budgetSortByAmount); saveUiPrefs(); renderBudgetTab(); };
  const budgetCsvBtn = container?.querySelector('#btn-budget-csv');
  if (budgetCsvBtn) budgetCsvBtn.onclick = () => {
    downloadCsvText(`presupuesto_${new Date().toISOString().slice(0, 10)}.csv`, buildBudgetCsvText(financeState));
    showToast('Presupuesto exportado a CSV');
  };
  const salaryAssocSelect = container?.querySelector('[data-budget-salary-assoc]');
  if (salaryAssocSelect) salaryAssocSelect.onchange = () => {
    if (guardBudgetEdit('asociar sueldos')) { renderBudgetTab(); return; }
    const mIdx = Number(salaryAssocSelect.dataset.budgetSalaryAssoc);
    if (!Number.isInteger(mIdx) || mIdx < 0 || mIdx >= financeState.months.length) return;
    commitPendingTypingSnapshot();
    pushUndoSnapshot(financeState);
    financeState.monthSalaryProfileIds = financeState.months.map((_, i) => i === mIdx ? String(salaryAssocSelect.value || '').slice(0, 64) : String(financeState.monthSalaryProfileIds?.[i] || ''));
    saveFinanceState();
    renderBudgetTab();
  };
  if (container) container.querySelectorAll('[data-budget-cat-edit]').forEach(button => {
    button.onclick = event => { event.preventDefault(); event.stopPropagation(); const cIdx=Number(button.dataset.budgetCatEdit); if(Number.isInteger(cIdx)&&financeState.categories[cIdx]) openBudgetCategoryModal(cIdx); };
  });
  if (container && !container.dataset.budgetCatEditBound) {
    container.dataset.budgetCatEditBound = 'true';
    container.addEventListener('click', event => {
      const editButton = event.target.closest('[data-budget-cat-edit]');
      if (!editButton || !container.contains(editButton)) return;
      event.preventDefault();
      event.stopPropagation();
      const cIdx = Number(editButton.dataset.budgetCatEdit);
      if (Number.isInteger(cIdx) && financeState.categories[cIdx]) openBudgetCategoryModal(cIdx);
    });
  }
  const moreBtn = document.getElementById('btn-budget-more');
  const moreMenu = document.getElementById('budget-options-menu');
  const setBudgetMenuLayer = open => {
    const wrap = moreBtn?.closest('.budget-menu-wrap');
    const hdr = moreBtn?.closest('.card-header');
    const card = moreBtn?.closest('.card');
    const container = moreBtn?.closest('.container');
    [wrap, hdr, card, container].forEach(el => {
      if (el) el.classList.toggle('has-open-overflow-menu', open);
    });
  };
  const closeBudgetMenu = () => {
    if (moreMenu) moreMenu.classList.add('hidden');
    if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
    setBudgetMenuLayer(false);
    if (window._budgetMenuOutsideClick) {
      document.removeEventListener('click', window._budgetMenuOutsideClick);
      window._budgetMenuOutsideClick = null;
    }
  };
  if (window._budgetMenuOutsideClick) {
    document.removeEventListener('click', window._budgetMenuOutsideClick);
    window._budgetMenuOutsideClick = null;
  }
  if (moreBtn && moreMenu) {
    moreBtn.onclick = e => {
      e.stopPropagation();
      const isOpen = !moreMenu.classList.contains('hidden');
      if (isOpen) {
        closeBudgetMenu();
      } else {
        if (typeof closeAllOverflowMenus === 'function') closeAllOverflowMenus();
        document.getElementById('toolbar-dropdown')?.classList.add('hidden');
        if (typeof closeNavMorePopover === 'function') closeNavMorePopover();
        moreMenu.classList.remove('hidden');
        moreBtn.setAttribute('aria-expanded', 'true');
        setBudgetMenuLayer(true);
        window._budgetMenuOutsideClick = () => closeBudgetMenu();
        document.addEventListener('click', window._budgetMenuOutsideClick);
      }
    };
    moreMenu.onclick = e => e.stopPropagation();
  }

  document.querySelectorAll('[data-income-mode]').forEach(btn => {
    btn.onclick = () => {
      closeBudgetMenu();
      if (guardBudgetEdit('cambiar el modo de ingreso')) return;
      commitPendingTypingSnapshot();
      pushUndoSnapshot(financeState);
      financeState.incomeMode = btn.dataset.incomeMode === 'solo' ? 'solo' : 'conjunto';
      saveFinanceState();
      renderSummaryStrip();
      renderBudgetTab();
    };
  });

  document.querySelectorAll('[data-budget-view]').forEach(btn => {
    btn.onclick = () => {
      closeBudgetMenu();
      uiPrefs.budgetViewMode = btn.dataset.budgetView === 'ALL' ? 'ALL' : 'FOCUS';
      saveUiPrefs();
      renderBudgetTab();
    };
  });

  // Delegación en el contenedor estable: las pastillas se recrean en cada render.
  // El listener en captura recibe el toque antes de cualquier manejador de los nodos hijos.
  if (!container.dataset.budgetMonthDelegationBound) {
    container.dataset.budgetMonthDelegationBound = 'true';
    container.addEventListener('click', e => {
      const btn = e.target.closest('[data-budget-month-select]');
      if (!btn || !container.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = Number(btn.dataset.budgetMonthSelect);
      if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= financeState.months.length) return;
      const previousIdx = Math.min(Math.max(0, Number(uiPrefs.budgetFocusMonthIdx) || 0), financeState.months.length - 1);
      if (nextIdx === previousIdx && uiPrefs.budgetViewMode !== 'ALL') return;
      uiPrefs.budgetFocusMonthIdx = nextIdx;
      uiPrefs.budgetViewMode = 'FOCUS';
      saveUiPrefs();
      window.__monthSlideDirection = nextIdx < previousIdx ? -1 : (nextIdx > previousIdx ? 1 : 0);
      renderBudgetTab();
    }, true);
  }

  const addConceptBtn = document.getElementById('btn-add-concept');
  const addConceptHandler = () => {
    closeBudgetMenu();
    if (guardBudgetEdit('añadir conceptos')) return;
    if (financeState.categories.length >= 50) { showToast('Máximo de 50 conceptos alcanzado'); return; }
    commitPendingTypingSnapshot();
    pushUndoSnapshot(financeState);
    financeState.categories.push({
      id: uid('cat'),
      name: `Concepto ${financeState.categories.length + 1}`,
      values: new Array(financeState.months.length).fill(0),
      subItems: []
    });
    saveFinanceState();
    renderBudgetTab();
    showToast('Nuevo concepto añadido');
  };
  if (addConceptBtn) addConceptBtn.onclick = addConceptHandler;
  const addConceptEmptyBtn = document.getElementById('btn-add-concept-empty');
  if (addConceptEmptyBtn) addConceptEmptyBtn.onclick = addConceptHandler;

  const copyMonthBtn = document.getElementById('btn-copy-month');
  if (copyMonthBtn) {
    copyMonthBtn.onclick = () => {
      closeBudgetMenu();
      openCopyBudgetMonthModal();
    };
  }

  const addMonthBtn = document.getElementById('btn-add-month');
  if (addMonthBtn) addMonthBtn.onclick = () => {
    closeBudgetMenu();
    if (guardBudgetEdit('añadir meses')) return;
    if (financeState.months.length >= 24) { showToast('Máximo de 24 meses alcanzado'); return; }
    commitPendingTypingSnapshot();
    pushUndoSnapshot(financeState);
    const idx = financeState.months.length;
    const suggested = MONTH_SUGGESTIONS[idx] || `Mes ${idx + 1}`;
    financeState.months.push(suggested);
    if (!Array.isArray(financeState.monthNotes)) financeState.monthNotes = [];
    financeState.monthNotes.push('');
    financeState.monthSalaryProfileIds = financeState.months.slice(0, -1).map((_, i) => String(financeState.monthSalaryProfileIds?.[i] || ''));
    financeState.monthSalaryProfileIds.push('');
    financeState.categories.forEach(c => {
      ensureBudgetCheckFields(c);
      c.values.push(0);
      c.doneMonths.push(false); c.appliedAmounts.push(0); c.appliedLinks.push(''); c.monthLinks.push('');
      if (Array.isArray(c.subItems)) {
        c.subItems.forEach(s => {
          ensureBudgetCheckFields(s);
          s.values.push(0);
          s.doneMonths.push(false); s.appliedAmounts.push(0); s.appliedLinks.push(''); s.monthLinks.push('');
        });
      }
    });
    saveFinanceState();
    renderBudgetTab();
    showToast(`Mes "${suggested}" añadido`);
  };

  document.querySelectorAll('[data-month-rename]').forEach(btn => {
    btn.onclick = () => {
      closeBudgetMenu();
      const mIdx = Number(btn.dataset.monthRename);
      openRenameBudgetMonthModal(mIdx);
    };
  });

  document.querySelectorAll('[data-month-del]').forEach(btn => {
    btn.onclick = () => {
      closeBudgetMenu();
      const mIdx = Number(btn.dataset.monthDel);
      if (financeState.months.length <= 1) return;
      const mName = financeState.months[mIdx] || 'Mes';
      if (guardBudgetEdit('eliminar meses')) return;
      showConfirmDialog({
        title: '¿Eliminar mes?',
        message: `Se eliminará la columna «${mName}» y sus gastos asociados. Podrás revertirlo con Deshacer.`,
        confirmLabel: 'Eliminar',
        onConfirm: () => {
          if (guardBudgetEdit('eliminar meses')) return;
          if (typeof saveSafetySnapshot === 'function') saveSafetySnapshot(`antes de eliminar el mes ${mName} de Presupuesto`);
          const monthEntries = (financeState.categories || [])
            .flatMap(c => collectBudgetAppliedEntries(budgetLeavesOfCategory(c), mIdx));
          const monthValidation = validateBudgetAppliedReversals(monthEntries);
          if (!monthValidation.ok) {
            showToast(monthValidation.message || 'No pude revertir lo aplicado en ese mes.');
            return;
          }
          pushBudgetLinkedUndoSnapshot(monthEntries,
            (financeState.categories || []).flatMap(c => budgetLeavesOfCategory(c)));
          const monthReversal = reverseBudgetAppliedEntries(monthEntries);
          if (!monthReversal.ok) {
            showToast(monthReversal.message || 'No pude revertir lo aplicado en ese mes.');
            return;
          }
          financeState.months.splice(mIdx, 1);
          if (Array.isArray(financeState.monthNotes)) financeState.monthNotes.splice(mIdx, 1);
          if (Array.isArray(financeState.monthSalaryProfileIds)) financeState.monthSalaryProfileIds.splice(mIdx, 1);
          financeState.categories.forEach(c => {
            ensureBudgetCheckFields(c);
            c.values.splice(mIdx, 1);
            c.doneMonths.splice(mIdx, 1);
            c.appliedAmounts.splice(mIdx, 1);
            c.appliedLinks.splice(mIdx, 1);
            c.monthLinks.splice(mIdx, 1);
            if (Array.isArray(c.subItems) && c.subItems.length > 0) {
              c.subItems.forEach(s => {
                ensureBudgetCheckFields(s);
                s.values.splice(mIdx, 1);
                s.doneMonths.splice(mIdx, 1);
                s.appliedAmounts.splice(mIdx, 1);
                s.appliedLinks.splice(mIdx, 1);
                s.monthLinks.splice(mIdx, 1);
              });
              syncCategoryFromSubItems(c, financeState.months.length);
            }
          });
          saveFinanceState();
          renderBudgetTab();
          showUndoToast(`Mes "${mName}" eliminado`, () => performUndo());
        }
      });
    };
  });

  document.querySelectorAll('[data-cat-toggle]:not(.budget-cat-trigger)').forEach(el => {
    el.onclick = () => openBudgetCategoryModal(Number(el.dataset.catToggle));
  });

  document.querySelectorAll('[data-sub-quick-edit-c]').forEach(el => {
    el.onclick = () => {
      const cIdx = Number(el.dataset.subQuickEditC);
      const subId = el.dataset.subQuickEditId || null;
      openBudgetCategoryModal(cIdx, subId);
    };
  });

  document.querySelectorAll('[data-cat-open]:not(.budget-cat-trigger)').forEach(el => {
    el.onclick = () => openBudgetCategoryModal(Number(el.dataset.catOpen));
  });
  document.querySelectorAll('#tab-presupuesto .budget-cat-trigger').forEach(trigger => {
    trigger.addEventListener('click', event => {
      const rawIndex = trigger.dataset.catOpen !== undefined ? trigger.dataset.catOpen : trigger.dataset.catToggle;
      const cIdx = Number(rawIndex);
      if (!Number.isInteger(cIdx) || !financeState.categories[cIdx]) return;
      event.preventDefault();
      const cat = financeState.categories[cIdx];
      if (Array.isArray(cat.subItems) && cat.subItems.length) {
        // v229: desplegar/contraer para ver y marcar cada subítem.
        // El editor queda en el botón Editar de la misma fila.
        if (expandedBudgetCatIds.has(cat.id)) expandedBudgetCatIds.delete(cat.id);
        else expandedBudgetCatIds.add(cat.id);
        renderBudgetTab();
        return;
      }
      if (budgetReadOnly()) return;
      openBudgetCategoryModal(cIdx);
    });
  });
  const confirmDeleteBudgetCategory = cIdx => {
    if (guardBudgetEdit('eliminar conceptos')) return;
    if (financeState.categories.length <= 1) {
      showToast('Debe quedar al menos un concepto en el presupuesto');
      return;
    }
    const cName = financeState.categories[cIdx]?.name || 'Concepto';
    const cId = financeState.categories[cIdx]?.id;
    const subCount = Array.isArray(financeState.categories[cIdx]?.subItems) ? financeState.categories[cIdx].subItems.length : 0;
    showConfirmDialog({
      title: '¿Eliminar concepto?',
      message: `Se eliminará la fila «${cName}»${subCount ? ` y sus ${subCount} subítem(s)` : ''} del presupuesto. Podrás revertirlo con Deshacer.`,
      confirmLabel: 'Eliminar',
      onConfirm: () => {
        if (guardBudgetEdit('eliminar conceptos')) return;
        const targetCat = financeState.categories[cIdx];
        if (!targetCat || !reverseBudgetCategoryApplications(targetCat)) return;
        if (cId) expandedBudgetCatIds.delete(cId);
        financeState.categories.splice(cIdx, 1);
        saveFinanceState();
        renderBudgetTab();
        showToast(`Concepto "${cName}" eliminado`);
      }
    });
  };

  document.querySelectorAll('[data-cat-del]').forEach(btn => {
    btn.onclick = () => confirmDeleteBudgetCategory(Number(btn.dataset.catDel));
  });

  const isReadOnlyFinance = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
  const budgetTbody = document.querySelector('#tab-presupuesto .budget-table tbody');
  if (!isReadOnlyFinance && budgetTbody && typeof bindCardGestureSuite === 'function') {
    budgetTbody.querySelectorAll('tr[data-cat-row]').forEach(rowEl => {
      const cIdx = Number(rowEl.dataset.catRow);
      if (!financeState.categories[cIdx]) return;
      bindCardGestureSuite({
        surfaceEl: rowEl,
        rowEl,
        listContainerEl: budgetTbody,
        siblingSelector: 'tr[data-cat-row]',
        ignoreClosest: 'input, textarea, select, a, .budget-cat-trigger, .budget-cat-edit-btn, .budget-check-btn, .overflow-menu-wrap, .row-action-btns',
        enableSwipe: false,
        enableLongPress: financeState.categories.length > 1,
        holdMs: 280,
        enableReorder: financeState.categories.length > 1,
        dragHandleSelector: '.cat-drag-handle',
        onSwipeEdit: () => openBudgetCategoryModal(cIdx),
        onSwipeDelete: () => confirmDeleteBudgetCategory(cIdx),
        onReorderComplete: (fromIdx, toIdx) => {
          if (fromIdx < 0 || fromIdx >= financeState.categories.length || toIdx < 0 || toIdx >= financeState.categories.length) return;
          commitPendingTypingSnapshot();
          pushUndoSnapshot(financeState);
          const [movedCat] = financeState.categories.splice(fromIdx, 1);
          financeState.categories.splice(toIdx, 0, movedCat);
          saveFinanceState();
          renderBudgetTab();
          showToast('Orden de categorías actualizado');
        }
      });
    });
  }

  document.querySelectorAll('[data-cell-c]').forEach(inp => {
    inp.oninput = e => {
      if (budgetReadOnly()) { renderBudgetTab(); return; }
      const cIdx = Number(e.target.dataset.cellC);
      const mIdx = Number(e.target.dataset.cellM);
      beginTypingSnapshot(financeState);
      financeState.categories[cIdx].values[mIdx] = clamp(parseNum(e.target.value), 0, 1e6);
      refreshBudgetLiveTotals();
      saveFinanceState();
    };
  });
}

function openRenameBudgetMonthModal(mIdx) {
  if (guardBudgetEdit('renombrar meses')) return;
  if (mIdx < 0 || mIdx >= financeState.months.length) return;
  const scopeAtOpen = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  const current = String(financeState.months[mIdx] || '');
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="rename-month-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:380px">
        <div class="modal-title">Renombrar mes</div>
        <input class="input" id="rename-month-input" type="text" maxlength="40" value="${esc(current)}" placeholder="Ej. Febrero" style="width:100%" />
        <div class="modal-actions">
          <button class="btn btn-ghost" id="rename-month-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="rename-month-save" type="button">Guardar</button>
        </div>
      </div>
    </div>
  `;
  const inp = document.getElementById('rename-month-input');
  const save = () => {
    if (guardBudgetEdit('renombrar meses') || budgetScopeChangedSince(scopeAtOpen)) { closeModal(); return; }
    const next = inp.value.trim().slice(0, 40);
    if (!next) { inp.focus(); return; }
    commitPendingTypingSnapshot();
    pushUndoSnapshot(financeState);
    financeState.months[mIdx] = next;
    saveFinanceState();
    closeModal();
    renderBudgetTab();
    renderSummaryStrip();
    showToast(`Mes renombrado a "${next}"`);
  };
  document.getElementById('rename-month-cancel').onclick = closeModal;
  document.getElementById('rename-month-backdrop').onclick = e => { if (e.target.id === 'rename-month-backdrop') closeModal(); };
  document.getElementById('rename-month-save').onclick = save;
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    else if (e.key === 'Escape') { closeModal(); }
  });
  setTimeout(() => { inp.focus(); inp.select(); }, 20);
}


// v187 · Simulador de suscripciones (Presupuesto, tarjeta desplegable).
// Precios España orientativos revisados en diciembre de 2026. La selección
// se guarda solo en este dispositivo: no se suma al presupuesto ni se
// sincroniza/comparte con el hogar.
const SUBSCRIPTION_CATALOG = [
  { id:'netflix', name:'Netflix', plans:[['Estándar con anuncios',8.99],['Estándar',14.99],['Premium 4K',21.99]] },
  { id:'disney', name:'Disney+', plans:[['Estándar con anuncios',6.99],['Estándar',10.99],['Premium 4K',15.99]] },
  { id:'hbo', name:'HBO Max', plans:[['Básico con anuncios',6.99],['Estándar',10.99],['Premium 4K',15.99]] },
  { id:'prime', name:'Amazon Prime', plans:[['Mensual',4.99],['Anual (49,90 €/año)',4.16],['Prime Video sin anuncios',6.98]] },
  { id:'spotify', name:'Spotify Premium', plans:[['Estudiantes',6.49],['Individual',11.99],['Duo',16.99],['Familiar',20.99]] },
  { id:'youtube', name:'YouTube Premium', plans:[['Lite',8.99],['Individual',15.99],['Familiar',29.99]] },
  { id:'appletv', name:'Apple TV', plans:[['Mensual',9.99]] },
  { id:'skyshowtime', name:'SkyShowtime', plans:[['Con anuncios',5.99],['Estándar',8.99],['Premium 4K',13.99]] },
  { id:'movistar', name:'Movistar Plus+', plans:[['Cine y Series',4.99],['Cine, Series y Deportes',9.99]] },
  { id:'dazn', name:'DAZN', plans:[['GO (desde)',4.99],['Baloncesto (desde)',5.99],['Fútbol (desde)',14.99],['Motor (desde)',19.99],['Premium (desde)',25.99]] },
  { id:'googleai', name:'Google AI / One', plans:[['One 100 GB',1.99],['AI Plus 400 GB',4.99],['AI Plus 2 TB',9.99],['AI Pro',21.99]] },
  { id:'icloud', name:'iCloud+', plans:[['50 GB',0.99],['200 GB',2.99],['2 TB',9.99],['6 TB',29.99]] },
  { id:'chatgpt', name:'ChatGPT', plans:[['Go',8],['Plus',23]] },
  { id:'microsoft365', name:'Microsoft 365', plans:[['Básico (20 €/año)',1.67],['Personal (99 €/año)',8.25],['Familia (129 €/año)',10.75]] },
  { id:'psplus', name:'PlayStation Plus', plans:[['Essential (desde)',9.99]] },
  { id:'gamepass', name:'Xbox Game Pass', plans:[['Essential (desde)',8.99]] }
];
function getToolsStorageKey() {
  const uid = (typeof cloudState !== 'undefined' && cloudState && cloudState.user && cloudState.user.uid) || 'guest';
  return `economia-tools-v187:${uid}`;
}
function loadToolsState() {
  const fallback = { simTab:'salary', subsExpanded:false, selected:{}, custom:[], paro:{ base:0, months:36, children:0, partTime:100 }, rent:{ netIncome:0, otherIncome:0, percent:30, housingCosts:0, proposedRent:0 }, despido:{ annualGross:0, years:5, months:0, type:'improcedente' }, irpf:{ annualGross:0, annualSs:0, community:'cataluna', children:0, under3:0 }, hours:{ annualGross:0, currentHours:40, newHours:44 }, fiscalExpanded:false, fiscalYear:0 };
  try {
    const raw = JSON.parse(localStorage.getItem(getToolsStorageKey()) || 'null');
    if (!raw || typeof raw !== 'object') return fallback;
    return {
      simTab: ['paro','rent','despido','irpf','hours'].includes(raw.simTab) ? raw.simTab : 'salary',
      subsExpanded: Boolean(raw.subsExpanded),
      selected: (raw.selected && typeof raw.selected === 'object') ? raw.selected : {},
      custom: Array.isArray(raw.custom) ? raw.custom.filter(x => x && x.id && x.name).slice(0, 30) : [],
      paro: { ...fallback.paro, ...(raw.paro && typeof raw.paro === 'object' ? raw.paro : {}) },
      rent: { ...fallback.rent, ...(raw.rent && typeof raw.rent === 'object' ? raw.rent : {}) },
      despido: { ...fallback.despido, ...(raw.despido && typeof raw.despido === 'object' ? raw.despido : {}) },
      irpf: { ...fallback.irpf, ...(raw.irpf && typeof raw.irpf === 'object' ? raw.irpf : {}) },
      hours: { ...fallback.hours, ...(raw.hours && typeof raw.hours === 'object' ? raw.hours : {}) },
      fiscalExpanded: Boolean(raw.fiscalExpanded),
      fiscalYear: Math.max(0, Math.round(Number(raw.fiscalYear) || 0))
    };
  } catch (_) { return fallback; }
}
function saveToolsState(state) {
  try { localStorage.setItem(getToolsStorageKey(), JSON.stringify(state)); } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('tools');
}
function computeSubscriptionTotal(state) {
  let total = 0; let count = 0;
  SUBSCRIPTION_CATALOG.forEach(service => {
    if (!(service.id in state.selected)) return;
    const idx = Math.min(Math.max(0, Number(state.selected[service.id]) || 0), service.plans.length - 1);
    total += Number(service.plans[idx][1]) || 0; count++;
  });
  state.custom.forEach(item => {
    if (item.id in state.selected) { total += Math.max(0, Number(item.monthly) || 0); count++; }
  });
  return { monthly: round2(total), count };
}
function buildSubscriptionSimulatorHtml(bm, focusIdx) {
  const state = loadToolsState();
  const { monthly, count } = computeSubscriptionTotal(state);
  const income = round2(Math.max(0, Number(bm.monthIncomes[focusIdx]) || 0));
  const budgetTotal = round2(Math.max(0, Number(bm.monthTotals[focusIdx]) || 0));
  const free = round2(income - budgetTotal);
  const freeAfter = round2(free - monthly);
  const pctIncome = income > 0.005 ? round2((monthly / income) * 100) : 0;
  const rows = SUBSCRIPTION_CATALOG.map(service => {
    const selected = service.id in state.selected;
    const idx = selected ? Math.min(Math.max(0, Number(state.selected[service.id]) || 0), service.plans.length - 1) : 0;
    return `<div class="subs-row ${selected ? 'is-selected' : ''}">
      <label class="subs-check"><input type="checkbox" data-sub-toggle="${service.id}" ${selected ? 'checked' : ''}><span>${esc(service.name)}</span></label>
      <select class="input subs-plan" data-sub-plan="${service.id}" aria-label="Plan de ${esc(service.name)}">
        ${service.plans.map((plan, i) => `<option value="${i}" ${i === idx ? 'selected' : ''}>${esc(plan[0])} · ${formatEuro(plan[1])}/mes</option>`).join('')}
      </select>
    </div>`;
  }).join('');
  const customRows = state.custom.map(item => {
    const selected = item.id in state.selected;
    return `<div class="subs-row ${selected ? 'is-selected' : ''}">
      <label class="subs-check"><input type="checkbox" data-sub-toggle="${esc(item.id)}" ${selected ? 'checked' : ''}><span>${esc(item.name)}</span></label>
      <span class="subs-custom-price tabular">${formatEuro(Math.max(0, Number(item.monthly) || 0))}/mes
        <button type="button" class="btn btn-ghost subs-delete" data-sub-delete="${esc(item.id)}" aria-label="Eliminar ${esc(item.name)}">×</button></span>
    </div>`;
  }).join('');
  return `<section class="card subs-card" aria-label="Simulador de suscripciones">
    <button type="button" class="subs-head" id="subs-toggle" aria-expanded="${state.subsExpanded ? 'true' : 'false'}">
      <span><strong>Simulador de suscripciones</strong><small>${count ? `${count} seleccionada${count === 1 ? '' : 's'}` : 'Marca servicios y planes para ver cuánto sumarían'}</small></span>
      <span class="subs-head-total tabular">${formatEuro(monthly)}<small>/mes</small></span>
      <span class="subs-chevron ${state.subsExpanded ? 'open' : ''}" aria-hidden="true">⌄</span>
    </button>
    ${state.subsExpanded ? `<div class="subs-body">
      <div class="subs-grid">${rows}${customRows}</div>
      <div class="subs-custom-add">
        <input class="input" id="subs-custom-name" type="text" maxlength="40" placeholder="Otro servicio (ej. gimnasio)" aria-label="Nombre de otro servicio">
        <input class="input" id="subs-custom-price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="€/mes" aria-label="Precio mensual de otro servicio">
        <button type="button" class="btn btn-tonal" id="subs-custom-add">Añadir</button>
      </div>
      <div class="subs-summary">
        <div><span>Al mes</span><strong class="tabular">${formatEuro(monthly)}</strong></div>
        <div><span>Al año</span><strong class="tabular">${formatEuro(round2(monthly * 12))}</strong></div>
        <div><span>Del ingreso</span><strong class="tabular">${income > 0.005 ? `${formatPercent(pctIncome)}%` : '—'}</strong></div>
        <div class="${freeAfter < -0.005 ? 'is-over' : ''}"><span>Libre si las sumas</span><strong class="tabular">${income > 0.005 ? formatSignedEuro(freeAfter) : '—'}</strong></div>
      </div>
      <p class="subs-note">Precios de España orientativos (dic. 2026; DAZN y consolas «desde», según permanencia/oferta). Es una simulación: no se suma a tu presupuesto, para no duplicar si ya las tienes cargadas como concepto.</p>
    </div>` : ''}
  </section>`;
}
function bindSubscriptionSimulator() {
  const toggle = document.getElementById('subs-toggle');
  if (!toggle) return;
  toggle.onclick = () => { const s = loadToolsState(); s.subsExpanded = !s.subsExpanded; saveToolsState(s); renderBudgetTab(); };
  document.querySelectorAll('[data-sub-toggle]').forEach(el => {
    el.onchange = () => {
      const s = loadToolsState(); const id = el.dataset.subToggle;
      if (el.checked) {
        const planEl = document.querySelector(`[data-sub-plan="${id}"]`);
        s.selected[id] = planEl ? Number(planEl.value) || 0 : 0;
      } else delete s.selected[id];
      saveToolsState(s); renderBudgetTab();
    };
  });
  document.querySelectorAll('[data-sub-plan]').forEach(el => {
    el.onchange = () => {
      const s = loadToolsState(); const id = el.dataset.subPlan;
      if (id in s.selected) { s.selected[id] = Number(el.value) || 0; saveToolsState(s); renderBudgetTab(); }
    };
  });
  document.querySelectorAll('[data-sub-delete]').forEach(el => {
    el.onclick = () => {
      const s = loadToolsState(); const id = el.dataset.subDelete;
      s.custom = s.custom.filter(x => x.id !== id); delete s.selected[id];
      saveToolsState(s); renderBudgetTab();
    };
  });
  const addBtn = document.getElementById('subs-custom-add');
  if (addBtn) addBtn.onclick = () => {
    const name = String(document.getElementById('subs-custom-name')?.value || '').trim().slice(0, 40);
    const monthly = round2(Math.max(0, parseNum(document.getElementById('subs-custom-price')?.value)));
    if (!name || monthly <= 0) { showToast('Escribe el servicio y su precio mensual'); return; }
    const s = loadToolsState();
    const id = `custom_${Date.now().toString(36)}`;
    s.custom.push({ id, name, monthly }); s.selected[id] = 0;
    saveToolsState(s); renderBudgetTab();
  };
}

/* v236 · Presupuesto objetivo.
   Borrador futuro separado de las demás pestañas: no se guarda en
   financeState ni se suma a Inicio, sueldo, deudas, ahorro ni a ningún
   total. Con cuenta sí viaja a la nube privada (accountData); como
   invitado queda local. No se comparte con el hogar. */
const TARGET_BUDGET_MAX_ITEMS = 50;
const TARGET_BUDGET_MAX_SUBITEMS = 50;
let targetBudgetSaveWarned = false;
function getTargetBudgetStorageKey() {
  const userId = (typeof cloudState !== 'undefined' && cloudState && cloudState.user && cloudState.user.uid) || 'guest';
  return `economia-presupuesto-objetivo-v236:${userId}`;
}
function normalizeTargetBudgetLeaf(raw, fallbackName) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    id: String(source.id || uid('obj')).slice(0, 80),
    name: String(source.name || fallbackName || '').slice(0, 60),
    value: clamp(round2(parseNum(source.value ?? 0)), 0, 1e6)
  };
}
function normalizeTargetBudgetState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const seenItemIds = new Set();
  const items = (Array.isArray(source.items) ? source.items : [])
    .slice(0, TARGET_BUDGET_MAX_ITEMS)
    .map((rawItem, itemIdx) => {
      const item = normalizeTargetBudgetLeaf(rawItem, `Ítem ${itemIdx + 1}`);
      while (seenItemIds.has(item.id)) item.id = uid('obj');
      seenItemIds.add(item.id);
      const seenSubIds = new Set();
      const subItems = (Array.isArray(rawItem?.subItems) ? rawItem.subItems : [])
        .slice(0, TARGET_BUDGET_MAX_SUBITEMS)
        .map((rawSub, subIdx) => {
          const sub = normalizeTargetBudgetLeaf(rawSub, `Subítem ${subIdx + 1}`);
          while (seenSubIds.has(sub.id)) sub.id = uid('objsub');
          seenSubIds.add(sub.id);
          return sub;
        });
      return { ...item, subItems };
    });
  return {
    expanded: source.expanded !== false,
    items
  };
}
function loadTargetBudgetState() {
  try {
    return normalizeTargetBudgetState(JSON.parse(localStorage.getItem(getTargetBudgetStorageKey()) || 'null'));
  } catch (_) {
    return normalizeTargetBudgetState(null);
  }
}
function saveTargetBudgetState(state) {
  try {
    localStorage.setItem(getTargetBudgetStorageKey(), JSON.stringify(normalizeTargetBudgetState(state)));
    targetBudgetSaveWarned = false;
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('targetBudget');
    return true;
  } catch (_) {
    if (!targetBudgetSaveWarned) {
      targetBudgetSaveWarned = true;
      showToast('No pude guardar el Presupuesto objetivo.');
    }
    return false;
  }
}
function targetBudgetItemTotal(item) {
  if (!item) return 0;
  if (Array.isArray(item.subItems) && item.subItems.length) {
    return clamp(round2(item.subItems.reduce((sum, sub) => sum + clamp(round2(parseNum(sub.value ?? 0)), 0, 1e6), 0)), 0, 1e7);
  }
  return clamp(round2(parseNum(item.value ?? 0)), 0, 1e6);
}
function targetBudgetTotal(state) {
  return clamp(round2((state?.items || []).reduce((sum, item) => sum + targetBudgetItemTotal(item), 0)), 0, 1e8);
}
function buildTargetBudgetHtml() {
  const state = loadTargetBudgetState();
  const total = targetBudgetTotal(state);
  const itemRows = state.items.map(item => {
    const hasSubs = Array.isArray(item.subItems) && item.subItems.length > 0;
    const itemTotal = targetBudgetItemTotal(item);
    const subRows = hasSubs ? item.subItems.map(sub => `
      <div class="target-budget-row is-subitem">
        <input class="input target-budget-name" type="text" maxlength="60" value="${esc(sub.name)}"
          data-target-sub-name="${esc(item.id)}|${esc(sub.id)}" aria-label="Nombre del subítem objetivo" placeholder="Subítem" />
        <input class="input target-budget-value tabular" type="number" min="0" step="0.01" inputmode="decimal" value="${sub.value || ''}" placeholder="0"
          data-target-sub-value="${esc(item.id)}|${esc(sub.id)}" aria-label="Valor objetivo de ${esc(sub.name || 'subítem')}" />
        <button type="button" class="btn btn-ghost target-budget-delete" data-target-sub-delete="${esc(item.id)}|${esc(sub.id)}"
          aria-label="Eliminar subítem ${esc(sub.name || '')}" title="Eliminar subítem">×</button>
      </div>`).join('') : '';
    return `
      <article class="target-budget-item" data-target-item-card="${esc(item.id)}">
        <div class="target-budget-row">
          <input class="input target-budget-name" type="text" maxlength="60" value="${esc(item.name)}"
            data-target-name="${esc(item.id)}" aria-label="Nombre del ítem objetivo" placeholder="Ítem" />
          ${hasSubs
            ? `<span class="target-budget-item-total tabular" data-target-item-total="${esc(item.id)}" title="Suma de sus subítems">${formatEuro(itemTotal)}</span>`
            : `<input class="input target-budget-value tabular" type="number" min="0" step="0.01" inputmode="decimal" value="${item.value || ''}" placeholder="0"
                data-target-value="${esc(item.id)}" aria-label="Valor objetivo de ${esc(item.name || 'ítem')}" />`}
          <button type="button" class="btn btn-ghost target-budget-delete" data-target-delete="${esc(item.id)}"
            aria-label="Eliminar ítem ${esc(item.name || '')}" title="Eliminar ítem">×</button>
        </div>
        ${subRows}
        <button type="button" class="btn btn-ghost target-budget-add-sub" data-target-add-sub="${esc(item.id)}">+ Subítem</button>
      </article>`;
  }).join('');
  return `<section class="card target-budget-card" id="target-budget-card" aria-label="Presupuesto objetivo">
    <button type="button" class="subs-head target-budget-head" id="target-budget-toggle" aria-expanded="${state.expanded ? 'true' : 'false'}">
      <span><strong>Presupuesto objetivo</strong><small>Borrador futuro separado · se guarda en tu nube</small></span>
      <span class="subs-head-total tabular" data-target-budget-total>${formatEuro(total)}<small>/mes</small></span>
      <span class="subs-chevron ${state.expanded ? 'open' : ''}" aria-hidden="true">⌄</span>
    </button>
    ${state.expanded ? `<div class="subs-body target-budget-body">
      <p class="subs-note target-budget-note">Armá acá el presupuesto que te gustaría tener a futuro, con ítems, subítems y valores como en el presupuesto normal. Se guarda en tu nube privada y no modifica ni se sincroniza con otras pestañas.</p>
      ${state.items.length ? `<div class="target-budget-list">${itemRows}</div>` : `
        <div class="empty-state-box target-budget-empty">
          <div class="empty-state-title">Todavía no hay ítems objetivo</div>
          <p class="empty-state-sub">Añadí el primer ítem de tu presupuesto futuro.</p>
        </div>`}
      <div class="target-budget-footer">
        <button type="button" class="btn btn-primary" id="target-budget-add">+ Ítem</button>
        <span class="target-budget-footer-total">Total objetivo <strong class="tabular" data-target-budget-total>${formatEuro(total)}/mes</strong></span>
      </div>
    </div>` : ''}
  </section>`;
}
function refreshTargetBudgetSection(focusSelector = null) {
  const current = document.getElementById('target-budget-card');
  if (!current) return;
  const template = document.createElement('template');
  template.innerHTML = buildTargetBudgetHtml().trim();
  const next = template.content.firstElementChild;
  if (!next) return;
  current.replaceWith(next);
  bindTargetBudget();
  if (focusSelector) {
    const field = next.querySelector(focusSelector);
    if (field) setTimeout(() => { field.focus(); if (typeof field.select === 'function') field.select(); }, 20);
  }
}
function updateTargetBudgetTotalsInDom(state) {
  const total = targetBudgetTotal(state);
  document.querySelectorAll('#target-budget-card [data-target-budget-total]').forEach(el => {
    el.innerHTML = el.closest('.target-budget-footer-total')
      ? `${formatEuro(total)}/mes`
      : `${formatEuro(total)}<small>/mes</small>`;
  });
  (state.items || []).forEach(item => {
    const el = document.querySelector(`#target-budget-card [data-target-item-total="${CSS.escape(item.id)}"]`);
    if (el) el.textContent = formatEuro(targetBudgetItemTotal(item));
  });
}
function bindTargetBudget() {
  const card = document.getElementById('target-budget-card');
  if (!card) return;
  const toggle = card.querySelector('#target-budget-toggle');
  if (toggle) toggle.onclick = () => {
    const state = loadTargetBudgetState();
    state.expanded = !state.expanded;
    saveTargetBudgetState(state);
    refreshTargetBudgetSection();
  };
  const addBtn = card.querySelector('#target-budget-add');
  if (addBtn) addBtn.onclick = () => {
    const state = loadTargetBudgetState();
    if (state.items.length >= TARGET_BUDGET_MAX_ITEMS) { showToast(`Máximo de ${TARGET_BUDGET_MAX_ITEMS} ítems objetivo alcanzado`); return; }
    const item = { id: uid('obj'), name: `Ítem ${state.items.length + 1}`, value: 0, subItems: [] };
    state.items.push(item);
    state.expanded = true;
    if (saveTargetBudgetState(state)) refreshTargetBudgetSection(`[data-target-name="${CSS.escape(item.id)}"]`);
  };
  card.querySelectorAll('[data-target-add-sub]').forEach(btn => {
    btn.onclick = () => {
      const state = loadTargetBudgetState();
      const item = state.items.find(entry => entry.id === btn.dataset.targetAddSub);
      if (!item) return;
      if (!Array.isArray(item.subItems)) item.subItems = [];
      if (item.subItems.length >= TARGET_BUDGET_MAX_SUBITEMS) { showToast(`Máximo de ${TARGET_BUDGET_MAX_SUBITEMS} subítems alcanzado`); return; }
      const sub = {
        id: uid('objsub'),
        name: `Subítem ${item.subItems.length + 1}`,
        value: item.subItems.length ? 0 : clamp(round2(parseNum(item.value ?? 0)), 0, 1e6)
      };
      if (!item.subItems.length) item.value = 0;
      item.subItems.push(sub);
      if (saveTargetBudgetState(state)) {
        refreshTargetBudgetSection(`[data-target-sub-name="${CSS.escape(`${item.id}|${sub.id}`)}"]`);
      }
    };
  });
  card.querySelectorAll('[data-target-name]').forEach(input => {
    input.oninput = () => {
      const state = loadTargetBudgetState();
      const item = state.items.find(entry => entry.id === input.dataset.targetName);
      if (!item) return;
      item.name = String(input.value || '').slice(0, 60);
      saveTargetBudgetState(state);
    };
  });
  card.querySelectorAll('[data-target-value]').forEach(input => {
    input.oninput = () => {
      const state = loadTargetBudgetState();
      const item = state.items.find(entry => entry.id === input.dataset.targetValue);
      if (!item) return;
      item.value = clamp(round2(parseNum(input.value)), 0, 1e6);
      if (saveTargetBudgetState(state)) updateTargetBudgetTotalsInDom(state);
    };
  });
  card.querySelectorAll('[data-target-sub-name]').forEach(input => {
    input.oninput = () => {
      const [itemId, subId] = String(input.dataset.targetSubName || '').split('|');
      const state = loadTargetBudgetState();
      const sub = state.items.find(entry => entry.id === itemId)?.subItems?.find(entry => entry.id === subId);
      if (!sub) return;
      sub.name = String(input.value || '').slice(0, 60);
      saveTargetBudgetState(state);
    };
  });
  card.querySelectorAll('[data-target-sub-value]').forEach(input => {
    input.oninput = () => {
      const [itemId, subId] = String(input.dataset.targetSubValue || '').split('|');
      const state = loadTargetBudgetState();
      const sub = state.items.find(entry => entry.id === itemId)?.subItems?.find(entry => entry.id === subId);
      if (!sub) return;
      sub.value = clamp(round2(parseNum(input.value)), 0, 1e6);
      if (saveTargetBudgetState(state)) updateTargetBudgetTotalsInDom(state);
    };
  });
  card.querySelectorAll('[data-target-delete]').forEach(btn => {
    btn.onclick = () => {
      const state = loadTargetBudgetState();
      const item = state.items.find(entry => entry.id === btn.dataset.targetDelete);
      if (!item) return;
      const remove = () => {
        const fresh = loadTargetBudgetState();
        fresh.items = fresh.items.filter(entry => entry.id !== item.id);
        if (saveTargetBudgetState(fresh)) {
          refreshTargetBudgetSection();
          showToast(`Ítem objetivo «${item.name || 'Ítem'}» eliminado`);
        }
      };
      if (typeof showConfirmDialog === 'function') {
        showConfirmDialog({
          title: '¿Eliminar ítem objetivo?',
          message: `Se eliminará «${item.name || 'Ítem'}»${item.subItems?.length ? ` y sus ${item.subItems.length} subítem(s)` : ''} del Presupuesto objetivo.`,
          confirmLabel: 'Eliminar',
          onConfirm: remove
        });
      } else remove();
    };
  });
  card.querySelectorAll('[data-target-sub-delete]').forEach(btn => {
    btn.onclick = () => {
      const [itemId, subId] = String(btn.dataset.targetSubDelete || '').split('|');
      const state = loadTargetBudgetState();
      const item = state.items.find(entry => entry.id === itemId);
      const sub = item?.subItems?.find(entry => entry.id === subId);
      if (!item || !sub) return;
      const remove = () => {
        const fresh = loadTargetBudgetState();
        const freshItem = fresh.items.find(entry => entry.id === itemId);
        if (!freshItem) return;
        freshItem.subItems = (freshItem.subItems || []).filter(entry => entry.id !== subId);
        if (saveTargetBudgetState(fresh)) {
          refreshTargetBudgetSection();
          showToast(`Subítem objetivo «${sub.name || 'Subítem'}» eliminado`);
        }
      };
      if (typeof showConfirmDialog === 'function') {
        showConfirmDialog({
          title: '¿Eliminar subítem objetivo?',
          message: `Se eliminará «${sub.name || 'Subítem'}» del Presupuesto objetivo.`,
          confirmLabel: 'Eliminar',
          onConfirm: remove
        });
      } else remove();
    };
  });
}
