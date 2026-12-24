/* Asistente interno v119 (v117 + coincidencia exacta v119): órdenes en español sobre los datos reales de la app.
   Capa aditiva: reutiliza guardado, sincronización y deshacer existentes.
   No inventa importes: si falta un dato, lo pide con ejemplos. */
(() => {
  'use strict';

  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const cap = s => { const t = String(s || '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
  const cleanName = s => cap(String(s || '').replace(/^(el|la|los|las|un|una|de|del)\s+/i, '').replace(/[«»"']/g, '').trim().slice(0, 60));

  /* ---------- Parser (puro, testeable en Node) ---------- */
  function parseAmountToken(tok) {
    if (!tok) return null;
    let t = String(tok).replace(/[€$]/g, '').trim();
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d+,\d+$/.test(t)) t = t.replace(',', '.');
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }
  const AMT = '(\\d[\\d.]*(?:,\\d+)?)\\s*(?:€|euros?|eur)?';
  const MONTHS = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11 };

  function parseAssistantCommand(raw, now = new Date()) {
    const text = norm(raw).replace(/[¿?¡!]/g, '').replace(/\.$/, '');
    if (!text) return { type: 'unknown' };

    // Consultas
    if (/\b(cuanto|cuanta).*(libre|queda|sobra)\b/.test(text) || text === 'libre') return { type: 'query', query: 'libre' };
    if (/patrimonio/.test(text)) return { type: 'query', query: 'patrimonio' };
    if (/(cuando|cuanto falta).*(cobro|cobrar|nomina|sueldo)/.test(text) || /proximo cobro/.test(text)) return { type: 'query', query: 'cobro' };
    if (/(cuanto|cuanta).*(debo|deuda|deudas)/.test(text)) return { type: 'query', query: 'deudas' };
    if (/(cuanto|cuanta).*(ahorr|guardado)/.test(text)) return { type: 'query', query: 'ahorro' };
    if (/^(ayuda|que podes hacer|que puedes hacer|ejemplos?)$/.test(text)) return { type: 'help' };

    // Calendario: «marcá mañana como Vacaciones», «marca el 30 como Festivo»
    let m = text.match(/^(?:marca|marcar|pone|pon|anota)\s+(.+?)\s+como\s+(.+)$/);
    if (m) {
      const when = m[1].trim();
      const tag = cleanName(m[2]);
      let date = null;
      const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (when === 'hoy') date = base;
      else if (when === 'manana') { date = new Date(base); date.setDate(date.getDate() + 1); }
      else if (when === 'pasado manana') { date = new Date(base); date.setDate(date.getDate() + 2); }
      else {
        const dm = when.match(/^(?:el\s+)?(\d{1,2})(?:\s*(?:\/|de)\s*(\d{1,2}|[a-z]+))?$/);
        if (dm) {
          const day = Number(dm[1]);
          let month = base.getMonth();
          let year = base.getFullYear();
          if (dm[2]) {
            month = /^\d+$/.test(dm[2]) ? Number(dm[2]) - 1 : MONTHS[dm[2]];
            if (month === undefined || month < 0 || month > 11) return { type: 'unknown' };
            if (month < base.getMonth()) year += 1;
          } else if (day < base.getDate()) {
            month += 1; if (month > 11) { month = 0; year += 1; }
          }
          date = new Date(year, month, day);
          if (date.getDate() !== day) return { type: 'invalid', message: `El ${day} no existe en ese mes.` };
        }
      }
      if (date && tag) {
        const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        return { type: 'calendar_mark', iso, tag };
      }
      return { type: 'unknown' };
    }

    // Subítem: «agregá subítem Luz 80 en Servicios»
    m = text.match(new RegExp(`^(?:agrega|anade|crea|pone|pon)\\s+(?:un\\s+)?subitem\\s+(.+?)\\s+${AMT}\\s+en\\s+(.+)$`));
    if (m) return { type: 'budget_subitem_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), category: cleanName(m[3]) };

    // Ahorro: crear meta / sumar / eliminar meta
    m = text.match(new RegExp(`^(?:crea|agrega|anade|nueva?)\\s+(?:una\\s+)?(?:meta|objetivo)(?:\\s+de\\s+ahorro)?\\s+(.+?)\\s+${AMT}$`));
    if (m) return { type: 'goal_create', name: cleanName(m[1]), amount: parseAmountToken(m[2]) };
    m = text.match(new RegExp(`^(?:suma|aporta|agrega|anade|pone|pon)\\s+${AMT}\\s+(?:a|en)\\s+(?:la\\s+)?(?:meta\\s+)?(.+)$`));
    if (m && !/^(presupuesto|deuda)/.test(m[2])) return { type: 'goal_add', amount: parseAmountToken(m[1]), name: cleanName(m[2]) };

    // Deudas: «agregá deuda Tarjeta 500 cuota 50»
    m = text.match(new RegExp(`^(?:agrega|anade|crea|nueva?)\\s+(?:una\\s+)?deuda\\s+(.+?)\\s+${AMT}(?:\\s+cuota\\s+${AMT})?$`));
    if (m) return { type: 'debt_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), cuota: m[3] ? parseAmountToken(m[3]) : 0 };

    // Eliminar (con tipo explícito o genérico de presupuesto)
    m = text.match(/^(?:elimina|borra|quita|saca|suprime)\s+(?:la\s+|el\s+)?(?:meta|objetivo)(?:\s+de\s+ahorro)?\s+(.+)$/);
    if (m) return { type: 'goal_delete', name: cleanName(m[1]) };
    m = text.match(/^(?:elimina|borra|quita|saca|suprime)\s+(?:la\s+)?deuda\s+(.+)$/);
    if (m) return { type: 'debt_delete', name: cleanName(m[1]) };
    m = text.match(/^(?:elimina|borra|quita|saca|suprime)\s+(?:el\s+|la\s+)?(?:concepto\s+|categoria\s+)?(.+)$/);
    if (m) return { type: 'budget_delete', name: cleanName(m[1]) };

    // Modificar importe: «cambiá Alquiler a 700», «poné Comida en 350»
    m = text.match(new RegExp(`^(?:cambia|modifica|actualiza|pone|pon|deja)\\s+(?:el\\s+|la\\s+)?(.+?)\\s+(?:a|en)\\s+${AMT}$`));
    if (m) return { type: 'budget_set', name: cleanName(m[1]), amount: parseAmountToken(m[2]) };

    // Agregar concepto: «agregá Comida 300»
    m = text.match(new RegExp(`^(?:agrega|anade|crea|nuevo|nueva|pone|pon)\\s+(?:un\\s+|una\\s+)?(?:concepto\\s+|categoria\\s+)?(.+?)\\s+${AMT}$`));
    if (m) return { type: 'budget_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]) };

    return { type: 'unknown' };
  }


  /* Coincidencia por nombre: exacta normalizada primero. Parcial solo si el
     nombre pedido es prefijo claro (>=3 letras) de UNA sola candidata.
     Nunca al revés: pedir «PruebaMeta» no coincide con «Prueba». */
  function resolveByName(list, name) {
    const items = (list || []).filter(x => x && x.name);
    const q = norm(name);
    if (!q) return { item: null, candidates: [], ambiguous: false };
    const exact = items.filter(x => norm(x.name) === q);
    if (exact.length === 1) return { item: exact[0], candidates: exact, ambiguous: false, exact: true };
    if (exact.length > 1) return { item: null, candidates: exact, ambiguous: true, exact: true };
    const prefix = q.length >= 3 ? items.filter(x => norm(x.name).startsWith(q)) : [];
    if (prefix.length === 1) return { item: prefix[0], candidates: prefix, ambiguous: false };
    if (prefix.length > 1) return { item: null, candidates: prefix, ambiguous: true };
    const similar = items.filter(x => { const n = norm(x.name); return n.includes(q) || q.includes(n); });
    return { item: null, candidates: similar, ambiguous: false };
  }
  const exactByName = (list, name) => {
    const q = norm(name);
    return (list || []).find(x => x && norm(x.name) === q) || null;
  };
  const findByName = (list, name) => resolveByName(list, name).item;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseAssistantCommand, parseAmountToken, resolveByName, exactByName, findByName };
    return;
  }

  /* ---------- Ejecución sobre datos reales ---------- */
  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const readOnly = key => typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(key);
  const ambiguousMsg = (what, name, candidates) =>
    `Encontré varias ${what} parecidas a «${name}»: ${candidates.map(c => `«${c.name}»`).join(', ')}. Decime el nombre completo y lo hago.`;
  const notFoundMsg = (what, name, candidates, hint) =>
    `No encontré ${what} «${name}»${candidates && candidates.length ? ` (parecida: ${candidates.map(c => `«${c.name}»`).join(', ')}, pero no es la misma)` : ''}.${hint ? ' ' + hint : ''}`;
  const monthsLen = () => Math.max(1, financeState?.months?.length || 1);
  const allMonths = amount => new Array(monthsLen()).fill(amount);

  function budgetSnapshot() {
    if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
  }
  function afterBudget(msg) {
    if (typeof saveFinanceState === 'function') saveFinanceState();
    if (typeof renderBudgetTab === 'function') renderBudgetTab();
    return { message: msg, undo: () => { if (typeof performUndo === 'function') performUndo(); } };
  }

  function execute(cmd) {
    switch (cmd.type) {
      case 'help': return { message: 'Puedo agregar, modificar y eliminar conceptos, metas y deudas, marcar días y responder consultas. Probá con los ejemplos de abajo.' };
      case 'invalid': return { message: cmd.message };
      case 'query': return answerQuery(cmd.query);
      case 'budget_add': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        if (!cmd.name || cmd.amount === null) return { message: 'Decime nombre e importe, por ejemplo: «agregá Comida 300».' };
        const existing = exactByName(financeState.categories, cmd.name);
        if (existing) {
          if (Array.isArray(existing.subItems) && existing.subItems.length) {
            return { message: `«${existing.name}» ya existe y tiene subítems: cambialo desde su editor o agregá un subítem.` };
          }
          budgetSnapshot();
          existing.values = allMonths(cmd.amount);
          return afterBudget(`«${existing.name}» ya existía: lo dejé en ${eur(cmd.amount)} por mes.`);
        }
        if (financeState.categories.length >= 50) return { message: 'Llegaste al máximo de 50 conceptos.' };
        budgetSnapshot();
        financeState.categories.push({ id: uid('cat'), name: cmd.name, values: allMonths(cmd.amount), subItems: [] });
        return afterBudget(`Listo: agregué «${cmd.name}» con ${eur(cmd.amount)} por mes en Presupuesto.`);
      }
      case 'budget_set': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates, `Si querés crearla: «agregá ${cmd.name} ${cmd.amount ?? ''}».`) };
        if (Array.isArray(cat.subItems) && cat.subItems.length) {
          return { message: `«${cat.name}» se compone de subítems: modificá un subítem, por ejemplo «agregá subítem Luz 80 en ${cat.name}».` };
        }
        budgetSnapshot();
        cat.values = allMonths(cmd.amount);
        return afterBudget(`Listo: «${cat.name}» quedó en ${eur(cmd.amount)} por mes.`);
      }
      case 'budget_subitem_add': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const foundCat = resolveByName(financeState.categories, cmd.category);
        if (foundCat.ambiguous) return { message: ambiguousMsg('categorías', cmd.category, foundCat.candidates) };
        const cat = foundCat.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.category, foundCat.candidates, `Creala primero: «agregá ${cmd.category} ${cmd.amount}».`) };
        budgetSnapshot();
        if (!Array.isArray(cat.subItems)) cat.subItems = [];
        let note = '';
        if (!cat.subItems.length && (cat.values || []).some(v => Number(v) > 0.005)) {
          cat.subItems.push({ id: uid('sub'), name: 'General', values: (cat.values || []).slice(0, monthsLen()) });
          note = ' Conservé el importe anterior como subítem «General».';
        }
        const sub = exactByName(cat.subItems, cmd.name);
        if (sub) sub.values = allMonths(cmd.amount);
        else {
          if (cat.subItems.length >= 40) return { message: `«${cat.name}» llegó al máximo de 40 subítems.` };
          cat.subItems.push({ id: uid('sub'), name: cmd.name, values: allMonths(cmd.amount) });
        }
        if (typeof syncCategoryFromSubItems === 'function') syncCategoryFromSubItems(cat, monthsLen());
        return afterBudget(`Listo: subítem «${cmd.name}» de ${eur(cmd.amount)} en «${cat.name}».${note}`);
      }
      case 'budget_delete': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar «${cat.name}» de Presupuesto?`, run: () => {
          budgetSnapshot();
          financeState.categories = financeState.categories.filter(c => c.id !== cat.id);
          return afterBudget(`Eliminé «${cat.name}» de Presupuesto.`);
        } };
      }
      case 'goal_create': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const existingGoal = exactByName(savingsGoals, cmd.name);
        if (existingGoal) return { message: `Ya existe una meta llamada «${existingGoal.name}».` };
        const record = normalizeSavingsGoal({ id: uid('sav'), name: cmd.name, targetAmount: cmd.amount, currentAmount: 0, createdAtMillis: Date.now(), updatedAtMillis: Date.now() });
        savingsGoals.unshift(record);
        saveSavingsGoals();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(record, true);
        if (typeof renderSavingsTab === 'function') renderSavingsTab();
        return { message: `Listo: creé la meta «${record.name}» de ${eur(cmd.amount)}.`, undo: () => deleteGoal(record.id) };
      }
      case 'goal_add': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates, `Creala con: «creá meta ${cmd.name} 1000».`) };
        if (typeof applySavingsMovement === 'function') applySavingsMovement(goal.id, cmd.amount);
        const updated = savingsGoals.find(g => g.id === goal.id);
        return { message: `Listo: sumé ${eur(cmd.amount)} a «${goal.name}» (ahora ${eur(updated?.currentAmount ?? 0)}).`,
          undo: () => { if (typeof undoLastSavingsAction === 'function') undoLastSavingsAction(); } };
      }
      case 'goal_delete': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la meta «${goal.name}» (${eur(goal.currentAmount)} acumulados)?`, run: () => {
          const snapshot = JSON.parse(JSON.stringify(goal));
          deleteGoal(goal.id);
          return { message: `Eliminé la meta «${goal.name}».`, undo: () => restoreGoal(snapshot) };
        } };
      }
      case 'debt_add': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const existingDebt = exactByName(debts, cmd.name);
        if (existingDebt) return { message: `Ya existe una deuda llamada «${existingDebt.name}».` };
        const record = normalizeDebt({
          id: uid('debt'), name: cmd.name, remainingAmount: cmd.amount, originalAmount: cmd.amount,
          reductionAmount: cmd.cuota || 0, frequency: cmd.cuota > 0 ? 'monthly' : 'manual', payDay: 1,
          lastAppliedMonth: cmd.cuota > 0 && typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : '',
          subDebts: [], createdAtMillis: Date.now(), updatedAtMillis: Date.now()
        });
        debts.unshift(record);
        saveDebts();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(record, true);
        if (typeof renderDebtsTab === 'function') renderDebtsTab();
        if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
        return { message: `Listo: agregué la deuda «${record.name}» de ${eur(cmd.amount)}${cmd.cuota ? ` con cuota mensual de ${eur(cmd.cuota)}` : ''}.`,
          undo: () => deleteDebt(record.id) };
      }
      case 'debt_delete': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(debts, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('deudas', cmd.name, found.candidates) };
        const debt = found.item;
        if (!debt) return { message: notFoundMsg('la deuda', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la deuda «${debt.name}» (${eur(debt.remainingAmount)} pendientes)?`, run: () => {
          const snapshot = JSON.parse(JSON.stringify(debt));
          deleteDebt(debt.id);
          return { message: `Eliminé la deuda «${debt.name}».`, undo: () => restoreDebt(snapshot) };
        } };
      }
      case 'calendar_mark': {
        const foundTag = resolveByName(calendarState?.tags, cmd.tag);
        if (foundTag.ambiguous) return { message: ambiguousMsg('etiquetas', cmd.tag, foundTag.candidates) };
        const tag = foundTag.item;
        if (!tag) return { message: `No tenés una etiqueta «${cmd.tag}». Las tuyas: ${(calendarState?.tags || []).map(t => t.name).join(', ')}.` };
        if (!calendarState.days) calendarState.days = {};
        const prev = calendarState.days[cmd.iso] ? JSON.parse(JSON.stringify(calendarState.days[cmd.iso])) : null;
        const day = calendarState.days[cmd.iso] || { tagIds: [] };
        if (!Array.isArray(day.tagIds)) day.tagIds = [];
        if (!day.tagIds.includes(tag.id)) day.tagIds.push(tag.id);
        calendarState.days[cmd.iso] = day;
        if (typeof saveCalendarState === 'function') saveCalendarState(true);
        if (typeof renderCalendarTab === 'function') renderCalendarTab();
        const label = new Date(`${cmd.iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
        return { message: `Listo: marqué el ${label} como «${tag.name}».`, undo: () => {
          if (prev) calendarState.days[cmd.iso] = prev; else delete calendarState.days[cmd.iso];
          if (typeof saveCalendarState === 'function') saveCalendarState(true);
          if (typeof renderCalendarTab === 'function') renderCalendarTab();
        } };
      }
      default:
        return { message: 'No te entendí. Probá por ejemplo: «agregá Comida 300», «cambiá Alquiler a 700», «creá meta Viaje 2000», «sumá 100 a Viaje», «agregá deuda Tarjeta 500 cuota 50», «marcá mañana como Vacaciones» o «cuánto tengo libre».' };
    }
  }

  function deleteGoal(id) {
    savingsGoals = savingsGoals.filter(g => g.id !== id);
    saveSavingsGoals();
    if (typeof cloudState !== 'undefined' && cloudState.user && typeof deleteSavingsGoalFromCloud === 'function') deleteSavingsGoalFromCloud(id);
    if (typeof renderSavingsTab === 'function') renderSavingsTab();
  }
  function restoreGoal(snapshot) {
    const record = normalizeSavingsGoal({ ...snapshot, updatedAtMillis: Date.now() });
    savingsGoals.unshift(record);
    saveSavingsGoals();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(record, true);
    if (typeof renderSavingsTab === 'function') renderSavingsTab();
  }
  function deleteDebt(id) {
    debts = debts.filter(d => d.id !== id);
    saveDebts();
    if (typeof cloudState !== 'undefined' && cloudState.user && typeof deleteDebtFromCloud === 'function') deleteDebtFromCloud(id);
    if (typeof renderDebtsTab === 'function') renderDebtsTab();
    if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
  }
  function restoreDebt(snapshot) {
    const record = normalizeDebt({ ...snapshot, updatedAtMillis: Date.now() });
    debts.unshift(record);
    saveDebts();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(record, true);
    if (typeof renderDebtsTab === 'function') renderDebtsTab();
    if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
  }

  function answerQuery(query) {
    let data = null;
    try { if (typeof computeHomeSummaryData === 'function') data = computeHomeSummaryData(); } catch (_) {}
    const saved = data?.savingsOverview?.totalSaved
      ?? (savingsGoals || []).reduce((s, g) => s + (Number(g.currentAmount) || 0), 0);
    const debtTotal = data?.debtSummary?.totalRemaining
      ?? (debts || []).reduce((s, d) => s + (Number(d.remainingAmount) || 0), 0);
    if (query === 'libre') {
      if (!data) return { message: 'No pude calcular tu libre ahora.' };
      return { message: `En ${data.monthLabel} tenés ${eur(data.free)} libres (ingreso ${eur(data.netIncome)} − presupuesto ${eur(data.budgeted)}).` };
    }
    if (query === 'patrimonio') {
      const net = Math.round((saved - debtTotal) * 100) / 100;
      return { message: `Tu patrimonio neto es ${typeof formatSignedEuro === 'function' ? formatSignedEuro(net) : eur(net)} (ahorro ${eur(saved)} − deudas ${eur(debtTotal)}).` };
    }
    if (query === 'deudas') return { message: debtTotal > 0.005 ? `Debés ${eur(debtTotal)} en total.` : 'No tenés deudas pendientes cargadas. 🎉' };
    if (query === 'ahorro') return { message: `Tenés ${eur(saved)} ahorrados en tus metas.` };
    if (query === 'cobro') {
      const p = data?.nextPayday;
      if (!p) return { message: 'No tenés ningún día marcado como «Cobro» en el calendario. Marcá uno, por ejemplo: «marcá el 30 como Cobro».' };
      return { message: p.diffDays === 0 ? 'Cobrás hoy. 💶' : p.diffDays === 1 ? `Cobrás mañana (${p.dateLabel}).` : `Cobrás el ${p.dateLabel}, en ${p.diffDays} días.` };
    }
    return { message: 'No te entendí.' };
  }

  /* ---------- Panel ---------- */
  const EXAMPLES = ['Agregá Comida 300', 'Cambiá Alquiler a 700', 'Creá meta Viaje 2000', 'Sumá 100 a Viaje',
    'Agregá deuda Tarjeta 500 cuota 50', 'Marcá mañana como Vacaciones', '¿Cuánto tengo libre?', '¿Cuándo cobro?'];
  let lastUndo = null;

  function openAssistant() {
    document.getElementById('v117-assistant-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v117-assistant-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Asistente');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1250;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:1rem';
    overlay.innerHTML = `
      <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(540px,100%);max-height:82vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:var(--shadow-md)">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:.8rem .9rem;border-bottom:1px solid var(--border)">
          <strong>✨ Asistente</strong>
          <button type="button" class="btn btn-ghost" id="v117-close">Cerrar</button>
        </div>
        <div id="v117-log" style="overflow-y:auto;padding:.8rem .9rem;display:grid;gap:.55rem;font-size:.92rem">
          <p style="margin:0;color:var(--text-muted)">Decime qué agregar, modificar o eliminar y lo hago. Antes de borrar te pido confirmación.</p>
        </div>
        <div style="padding:.4rem .9rem;display:flex;flex-wrap:wrap;gap:.35rem">
          ${EXAMPLES.map(e => `<button type="button" class="btn btn-ghost" data-v117-example="${escHtml(e)}" style="font-size:.78rem;padding:.3rem .55rem">${escHtml(e)}</button>`).join('')}
        </div>
        <div style="display:flex;gap:.5rem;padding:.7rem .9rem;border-top:1px solid var(--border)">
          <input id="v117-input" class="input" type="text" autocomplete="off" enterkeyhint="send"
            placeholder="Ej.: agregá Comida 300" aria-label="Orden para el asistente" style="flex:1;min-width:0" />
          <button type="button" class="btn btn-primary" id="v117-send">Enviar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const log = overlay.querySelector('#v117-log');
    const input = overlay.querySelector('#v117-input');
    const close = () => overlay.remove();
    const addMsg = (text, mine = false) => {
      const p = document.createElement('p');
      p.style.cssText = `margin:0;padding:.55rem .7rem;border-radius:12px;max-width:92%;${mine
        ? 'justify-self:end;background:var(--primary);color:#fff'
        : 'justify-self:start;background:var(--bg-subtle);border:1px solid var(--border)'}`;
      p.textContent = text;
      log.appendChild(p);
      log.scrollTop = log.scrollHeight;
      return p;
    };
    const addActions = (buttons) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:.45rem;justify-self:start';
      buttons.forEach(({ label, danger, onClick }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = danger ? 'btn btn-primary' : 'btn btn-ghost';
        if (danger) b.style.background = 'var(--rose)';
        b.textContent = label;
        b.onclick = () => { row.remove(); onClick(); };
        row.appendChild(b);
      });
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
    };
    const showResult = result => {
      if (!result) return;
      if (result.confirm) {
        addMsg(result.confirm);
        addActions([
          { label: 'Sí, eliminar', danger: true, onClick: () => showResult(result.run()) },
          { label: 'Cancelar', onClick: () => addMsg('Cancelado, no toqué nada.') }
        ]);
        return;
      }
      addMsg(result.message);
      if (result.undo) {
        lastUndo = result.undo;
        addActions([{ label: '↺ Deshacer', onClick: () => { try { lastUndo(); } catch (_) {} lastUndo = null; addMsg('Deshecho.'); } }]);
      }
    };
    const send = () => {
      const text = input.value.trim();
      if (!text) return;
      addMsg(text, true);
      input.value = '';
      try { showResult(execute(parseAssistantCommand(text))); }
      catch (err) { addMsg('Algo falló al ejecutar eso; no cambié nada más. Probá con un ejemplo de abajo.'); }
      input.focus();
    };
    overlay.querySelector('#v117-send').onclick = send;
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    overlay.querySelectorAll('[data-v117-example]').forEach(b => {
      b.onclick = () => { input.value = b.dataset.v117Example; send(); };
    });
    overlay.querySelector('#v117-close').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    setTimeout(() => input.focus(), 30);
  }

  let scheduled = false;
  function ensureButton() {
    const actions = document.querySelector('.toolbar-actions');
    if (!actions || document.getElementById('btn-assistant')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.id = 'btn-assistant';
    btn.title = 'Asistente: pedile cambios en español';
    btn.setAttribute('aria-label', 'Abrir asistente');
    btn.style.cssText = 'font-size:1rem;line-height:1';
    btn.textContent = '✨';
    btn.onclick = openAssistant;
    actions.insertBefore(btn, document.getElementById('btn-global-search') || document.getElementById('btn-more-menu') || null);
  }
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; try { ensureButton(); } catch (_) {} });
  }
  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
