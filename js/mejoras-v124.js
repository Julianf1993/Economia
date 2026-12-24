/* Mejoras v124: redondear importes de Presupuesto a 5 € (vista previa +
   deshacer) e inflación personal (mes enfocado vs. mismo mes del año
   anterior, solo si hay base). Capa aditiva: no modifica cálculos ni
   totales existentes; el redondeo solo actúa tras confirmar la vista
   previa y usa el deshacer existente. Detalle a un toque: botón discreto
   en la barra de Presupuesto y tarjeta plegada al final. Sin estado
   propio persistente. Presupuesto planeado: nada de registro de gastos. */
(() => {
  'use strict';

  /* ---------- Funciones puras (testeables en Node) ---------- */
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const roundToStep = (value, step = 5) => Math.max(0, Math.round((Number(value) || 0) / step) * step);

  /* Plan de redondeo del mes indicado: no muta nada. Categorías con
     subítems se redondean por subítem (el total se resincroniza al aplicar). */
  function planRounding(categories, monthIdx, step = 5) {
    const changes = [];
    let totalFrom = 0, totalTo = 0;
    (categories || []).forEach(cat => {
      const subs = Array.isArray(cat?.subItems) ? cat.subItems : [];
      if (subs.length) {
        subs.forEach(sub => {
          const from = round2(sub?.values?.[monthIdx] ?? 0);
          const to = roundToStep(from, step);
          totalFrom += from; totalTo += to;
          if (Math.abs(to - from) > 0.005)
            changes.push({ catId: cat.id, catName: cat.name, subId: sub.id, name: `${cat.name} · ${sub.name}`, from, to });
        });
      } else {
        const from = round2(cat?.values?.[monthIdx] ?? 0);
        const to = roundToStep(from, step);
        totalFrom += from; totalTo += to;
        if (Math.abs(to - from) > 0.005)
          changes.push({ catId: cat.id, catName: cat.name, subId: null, name: cat.name, from, to });
      }
    });
    return { changes, totalFrom: round2(totalFrom), totalTo: round2(totalTo),
      delta: round2(totalTo - totalFrom), monthIdx, step };
  }

  const MONTH_NAMES = ['enero','febrero','marzo','abril','mayo','junio','julio',
    'agosto','septiembre','octubre','noviembre','diciembre'];
  const normLabel = s => String(s ?? '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  /* «Diciembre 2026» -> {month:11, year:2026}; «Diciembre» -> {month:11, year:null} */
  function parseMonthLabel(label) {
    const text = normLabel(label);
    const name = MONTH_NAMES.find(n => text.includes(n)) || (text.includes('setiembre') ? 'septiembre' : null);
    const yearMatch = text.match(/\b(19|20)\d{2}\b/);
    return { month: name ? MONTH_NAMES.indexOf(name) : -1,
      year: yearMatch ? Number(yearMatch[0]) : null };
  }
  /* Índice del mismo mes un año antes: por etiqueta con año si la hay;
     si no, 12 posiciones atrás (meses secuenciales), exigiendo que el
     nombre del mes coincida cuando ambas etiquetas lo traen. */
  function findYearAgoIndex(months, focusIdx) {
    const list = months || [];
    if (!Number.isInteger(focusIdx) || focusIdx < 0 || focusIdx >= list.length) return -1;
    const focus = parseMonthLabel(list[focusIdx]);
    if (focus.month >= 0 && focus.year) {
      const idx = list.findIndex((label, i) => {
        if (i === focusIdx) return false;
        const p = parseMonthLabel(label);
        return p.month === focus.month && p.year === focus.year - 1;
      });
      if (idx >= 0) return idx;
    }
    const idx = focusIdx - 12;
    if (idx < 0) return -1;
    const base = parseMonthLabel(list[idx]);
    if (focus.month >= 0 && base.month >= 0 && focus.month !== base.month) return -1;
    if (focus.year && base.year && base.year !== focus.year - 1) return -1;
    return idx;
  }
  const monthTotalAt = (categories, monthIdx) =>
    round2((categories || []).reduce((sum, cat) => sum + Math.max(0, Number(cat?.values?.[monthIdx]) || 0), 0));

  /* Inflación personal: total planeado del mes enfocado vs. mismo mes del
     año anterior. null si no hay base (sin mes de hace un año o total 0). */
  function personalInflation(months, categories, focusIdx) {
    const baseIdx = findYearAgoIndex(months, focusIdx);
    if (baseIdx < 0) return null;
    const baseTotal = monthTotalAt(categories, baseIdx);
    const currentTotal = monthTotalAt(categories, focusIdx);
    if (baseTotal <= 0.005 || currentTotal <= 0.005) return null;
    const delta = round2(currentTotal - baseTotal);
    const movers = (categories || []).map(cat => {
      const from = round2(cat?.values?.[baseIdx] ?? 0);
      const to = round2(cat?.values?.[focusIdx] ?? 0);
      return { name: cat.name, from, to, delta: round2(to - from) };
    }).filter(m => Math.abs(m.delta) > 0.005)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 5);
    return { focusIdx, baseIdx, currentTotal, baseTotal, delta,
      pct: round2((delta / baseTotal) * 100), movers };
  }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined')
      module.exports = { roundToStep, planRounding, parseMonthLabel, findYearAgoIndex, monthTotalAt, personalInflation };
    return;
  }

  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const signedEur = v => (typeof formatSignedEuro === 'function' ? formatSignedEuro(v)
    : `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v))}`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const readOnly = () => typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
  const focusIdx = () => {
    const len = financeState?.months?.length || 0;
    if (!len) return 0;
    return Math.min(Math.max(0, Number(typeof uiPrefs !== 'undefined' ? uiPrefs?.budgetFocusMonthIdx : 0) || 0), len - 1);
  };
  let scheduled = false;
  let inflationOpen = false;

  /* ---------- 1. Redondear a 5 € con vista previa y deshacer ---------- */
  function applyRounding(plan) {
    if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
    plan.changes.forEach(change => {
      const cat = (financeState.categories || []).find(c => c.id === change.catId);
      if (!cat) return;
      if (change.subId) {
        const sub = (cat.subItems || []).find(s => s.id === change.subId);
        if (sub) { if (!Array.isArray(sub.values)) sub.values = []; sub.values[plan.monthIdx] = change.to; }
        if (typeof syncCategoryFromSubItems === 'function')
          syncCategoryFromSubItems(cat, financeState.months.length);
      } else {
        if (!Array.isArray(cat.values)) cat.values = [];
        cat.values[plan.monthIdx] = change.to;
      }
    });
    if (typeof saveFinanceState === 'function') saveFinanceState();
    if (typeof renderBudgetTab === 'function') renderBudgetTab();
  }

  function openRoundingPreview() {
    const idx = focusIdx();
    const plan = planRounding(financeState?.categories, idx, 5);
    if (!plan.changes.length) {
      if (typeof showToast === 'function') showToast('Ya está todo redondeado a 5 € en este mes');
      return;
    }
    document.getElementById('v124-round-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v124-round-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Redondear importes a 5 euros');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:1rem';
    const monthName = financeState.months?.[idx] || 'este mes';
    const rows = plan.changes.map(c => `
      <div style="display:flex;justify-content:space-between;gap:.7rem;border-bottom:1px solid var(--border);padding:.35rem 0">
        <span style="overflow-wrap:anywhere">${escHtml(c.name)}</span>
        <span class="tabular" style="white-space:nowrap">${eur(c.from)} → <strong>${eur(c.to)}</strong></span>
      </div>`).join('');
    overlay.innerHTML = `
      <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(480px,100%);max-height:82vh;display:flex;flex-direction:column;padding:.9rem;box-shadow:var(--shadow-md)">
        <strong>≈ Redondear a 5 € · ${escHtml(monthName)}</strong>
        <p style="margin:.45rem 0;color:var(--text-muted);font-size:.86rem">Solo cambia el mes que estás viendo (${plan.changes.length} importe${plan.changes.length === 1 ? '' : 's'}). Total: ${eur(plan.totalFrom)} → <strong>${eur(plan.totalTo)}</strong> (${signedEur(plan.delta)}). Podés deshacerlo después.</p>
        <div style="overflow-y:auto;font-size:.9rem">${rows}</div>
        <div id="v124-round-actions" style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem">
          <button type="button" class="btn btn-ghost" id="v124-round-cancel">Cancelar</button>
          <button type="button" class="btn btn-primary" id="v124-round-apply">Redondear</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('#v124-round-cancel').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    overlay.querySelector('#v124-round-apply').onclick = () => {
      applyRounding(plan);
      const actions = overlay.querySelector('#v124-round-actions');
      actions.innerHTML = `
        <span style="flex:1;font-size:.88rem;align-self:center">Listo: ${escHtml(monthName)} quedó en ${eur(plan.totalTo)}.</span>
        <button type="button" class="btn btn-ghost" id="v124-round-undo">↺ Deshacer</button>
        <button type="button" class="btn btn-primary" id="v124-round-done">Cerrar</button>`;
      actions.querySelector('#v124-round-done').onclick = close;
      actions.querySelector('#v124-round-undo').onclick = () => {
        if (typeof performUndo === 'function') performUndo();
        close();
      };
    };
  }

  function ensureRoundButton() {
    const host = document.getElementById('tab-presupuesto');
    const actions = host?.querySelector('.budget-toolbar-actions');
    let btn = host?.querySelector('#v124-round-btn');
    if (!host || !actions || !Array.isArray(financeState?.categories)) return;
    const idx = focusIdx();
    const plan = planRounding(financeState.categories, idx, 5);
    if (readOnly() || !plan.changes.length) { btn?.remove(); return; }
    const sig = `${idx}|${plan.changes.length}|${plan.totalFrom}|${plan.totalTo}`;
    if (btn?.dataset.sig === sig) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'v124-round-btn';
      btn.className = 'btn btn-ghost';
      btn.textContent = '≈ Redondear a 5 €';
      btn.onclick = openRoundingPreview;
      actions.style.flexWrap = 'wrap';
      actions.appendChild(btn);
    }
    btn.dataset.sig = sig;
    btn.title = `Redondear ${plan.changes.length} importe(s) de ${financeState.months?.[idx] || 'este mes'} al múltiplo de 5 € más cercano, con vista previa`;
    btn.setAttribute('aria-label', btn.title);
  }

  /* ---------- 2. Inflación personal (tarjeta plegada, solo con base) ---------- */
  function ensurePersonalInflation() {
    const host = document.getElementById('tab-presupuesto');
    const cardHost = host?.querySelector('.card');
    let card = host?.querySelector('#v124-inflation');
    if (!host || !cardHost || !Array.isArray(financeState?.months)) return;
    const idx = focusIdx();
    const data = personalInflation(financeState.months, financeState.categories, idx);
    if (!data) { card?.remove(); return; }
    const sig = `${idx}|${data.baseIdx}|${data.currentTotal}|${data.baseTotal}|${inflationOpen ? 1 : 0}`;
    if (card?.dataset.sig === sig) return;
    if (!card) { card = document.createElement('section'); card.id = 'v124-inflation'; }
    cardHost.appendChild(card);
    card.dataset.sig = sig;
    card.style.cssText = 'margin-top:.7rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-main)';
    const monthName = financeState.months[idx] || 'Este mes';
    const baseName = financeState.months[data.baseIdx] || 'mismo mes del año anterior';
    const pctLabel = `${data.pct > 0 ? '+' : ''}${data.pct.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`;
    const movers = data.movers.map(m => `
      <div style="display:flex;justify-content:space-between;gap:.7rem;border-bottom:1px solid var(--border);padding:.35rem 0">
        <span style="overflow-wrap:anywhere">${escHtml(m.name)}</span>
        <span class="tabular" style="white-space:nowrap">${eur(m.from)} → ${eur(m.to)} <strong style="color:${m.delta > 0 ? 'var(--rose)' : 'var(--emerald, #10b981)'}">${signedEur(m.delta)}</strong></span>
      </div>`).join('');
    card.innerHTML = `
      <button type="button" id="v124-inflation-toggle" aria-expanded="${inflationOpen ? 'true' : 'false'}"
        style="display:flex;justify-content:space-between;gap:.7rem;width:100%;background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
        <span>📊 Inflación personal · ${escHtml(monthName)} vs. año anterior</span>
        <strong class="tabular">${pctLabel} ${inflationOpen ? '▴' : '▾'}</strong>
      </button>
      ${inflationOpen ? `
      <div style="margin-top:.55rem;font-size:.88rem;display:grid;gap:.3rem">
        <span>Presupuesto planeado: <strong class="tabular">${eur(data.currentTotal)}</strong> en ${escHtml(monthName)} contra <strong class="tabular">${eur(data.baseTotal)}</strong> en ${escHtml(baseName)} (${signedEur(data.delta)}, ${pctLabel}).</span>
        ${movers ? `<div>${movers}</div>` : ''}
        <span style="color:var(--text-muted);font-size:.82rem">Compara tu presupuesto planeado, no gastos reales: refleja cuánto ajustaste tus importes en un año.</span>
      </div>` : ''}`;
    card.querySelector('#v124-inflation-toggle').onclick = () => {
      inflationOpen = !inflationOpen;
      card.dataset.sig = '';
      decorate();
    };
  }

  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { ensureRoundButton(); } catch (_) {}
      try { ensurePersonalInflation(); } catch (_) {}
    });
  }

  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
