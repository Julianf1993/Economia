/* Mejoras v116: búsqueda global, nota del mes y fondo de emergencia en meses.
   Capa aditiva: no modifica cálculos ni totales existentes. */
(() => {
  'use strict';
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  let scheduled = false;

  /* ---------- 1. Búsqueda global ---------- */
  function buildSearchIndex() {
    const items = [];
    const focusIdx = Math.min(Math.max(0, Number(typeof uiPrefs !== 'undefined' ? uiPrefs?.budgetFocusMonthIdx : 0) || 0),
      Math.max(0, (financeState?.months?.length || 1) - 1));
    (financeState?.categories || []).forEach(cat => {
      items.push({ tab: 'PRESUPUESTO', kind: 'Presupuesto', name: cat.name,
        detail: eur(cat.values?.[focusIdx] ?? 0), budgetQuery: cat.name });
      (cat.subItems || []).forEach(sub => items.push({ tab: 'PRESUPUESTO', kind: 'Subítem',
        name: sub.name, detail: `${cat.name} · ${eur(sub.values?.[focusIdx] ?? 0)}`, budgetQuery: sub.name }));
    });
    (financeState?.earnings || []).forEach(e => items.push({ tab: 'SUELDO', kind: 'Devengo', name: e.name, detail: '' }));
    (financeState?.deductions || []).forEach(d => items.push({ tab: 'SUELDO', kind: 'Deducción', name: d.name, detail: '' }));
    (typeof savingsGoals !== 'undefined' ? savingsGoals : []).forEach(g =>
      items.push({ tab: 'AHORROS', kind: 'Meta de ahorro', name: g.name, detail: eur(g.currentAmount ?? 0) }));
    (typeof debts !== 'undefined' ? debts : []).forEach(d => {
      items.push({ tab: 'DEUDAS', kind: 'Deuda', name: d.name, detail: eur(d.remainingAmount ?? 0) });
      (d.subDebts || []).forEach(s => items.push({ tab: 'DEUDAS', kind: 'Subdeuda', name: s.name,
        detail: `${d.name} · ${eur(s.remainingAmount ?? 0)}` }));
    });
    (typeof payslips !== 'undefined' ? payslips : []).forEach(p =>
      items.push({ tab: 'NOMINAS', kind: 'Nómina', name: p.periodLabel, detail: eur(p.netSalary ?? 0) }));
    (typeof calendarState !== 'undefined' ? calendarState?.tags || [] : []).forEach(t =>
      items.push({ tab: 'CALENDARIO', kind: 'Etiqueta', name: t.name, detail: '' }));
    return items.filter(i => String(i.name || '').trim());
  }

  function openGlobalSearch() {
    document.getElementById('v116-search-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v116-search-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Búsqueda global');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:center;padding:4.5rem 1rem 1rem';
    overlay.innerHTML = `
      <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(520px,100%);max-height:75vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:var(--shadow-md)">
        <div style="display:flex;gap:.5rem;align-items:center;padding:.8rem .9rem;border-bottom:1px solid var(--border)">
          <input id="v116-search-input" class="input" type="search" autocomplete="off"
            placeholder="Buscar en toda la app…" aria-label="Buscar en toda la app" style="flex:1;min-width:0" />
          <button type="button" class="btn btn-ghost" id="v116-search-close">Cerrar</button>
        </div>
        <div id="v116-search-results" style="overflow-y:auto;padding:.4rem"></div>
      </div>`;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#v116-search-input');
    const results = overlay.querySelector('#v116-search-results');
    const index = buildSearchIndex();
    const close = () => overlay.remove();
    const render = () => {
      const q = norm(input.value).trim();
      if (!q) {
        results.innerHTML = `<p style="margin:.6rem;color:var(--text-muted);font-size:.85rem">Busca conceptos, subítems, devengos, metas, deudas, nóminas o etiquetas. Toca un resultado para ir a su pestaña.</p>`;
        return;
      }
      const hits = index.filter(i => norm(`${i.name} ${i.kind} ${i.detail}`).includes(q)).slice(0, 30);
      results.innerHTML = hits.length ? hits.map((h, i) => `
        <button type="button" data-v116-hit="${i}" style="display:flex;justify-content:space-between;gap:.7rem;width:100%;text-align:left;background:none;border:none;border-bottom:1px solid var(--border);color:var(--text-main);padding:.65rem .6rem;cursor:pointer;font:inherit">
          <span style="min-width:0"><strong style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(h.name)}</strong>
          <small style="color:var(--text-muted)">${escHtml(h.kind)}${h.detail ? ` · ${escHtml(h.detail)}` : ''}</small></span>
          <span aria-hidden="true" style="color:var(--text-muted)">›</span>
        </button>`).join('')
        : `<p style="margin:.6rem;color:var(--text-muted);font-size:.85rem">Sin resultados para «${escHtml(input.value.trim())}».</p>`;
      results.querySelectorAll('[data-v116-hit]').forEach(btn => {
        btn.onclick = () => {
          const hit = hits[Number(btn.dataset.v116Hit)];
          close();
          if (typeof switchTab === 'function') switchTab(hit.tab);
          if (hit.budgetQuery) setTimeout(() => {
            const search = document.getElementById('budget-category-search');
            if (search) { search.value = hit.budgetQuery; search.dispatchEvent(new Event('input', { bubbles: true })); }
          }, 80);
        };
      });
    };
    input.addEventListener('input', render);
    overlay.querySelector('#v116-search-close').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    render();
    setTimeout(() => input.focus(), 30);
  }

  function ensureSearchButton() {
    const actions = document.querySelector('.toolbar-actions');
    if (!actions || document.getElementById('btn-global-search')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.id = 'btn-global-search';
    btn.title = 'Buscar en toda la app';
    btn.setAttribute('aria-label', 'Buscar en toda la app');
    btn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
    btn.onclick = openGlobalSearch;
    actions.insertBefore(btn, document.getElementById('btn-more-menu') || null);
  }

  /* ---------- 2. Nota por mes en Presupuesto ---------- */
  function openMonthNoteEditor(monthIdx) {
    const monthName = financeState.months[monthIdx] || `Mes ${monthIdx + 1}`;
    const current = String(financeState.monthNotes?.[monthIdx] || '');
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `
      <div class="modal-backdrop" id="v116-note-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Nota de ${escHtml(monthName)}">
          <div class="modal-title">Nota de ${escHtml(monthName)}</div>
          <p style="font-size:.85rem;color:var(--text-muted);margin:.2rem 0 .7rem">Un apunte corto para este mes planeado (ej. «paga extra», «seguro del coche»).</p>
          <textarea id="v116-note-input" class="input" rows="3" maxlength="280" style="width:100%;resize:vertical" placeholder="Escribe la nota…">${escHtml(current)}</textarea>
          <div class="modal-actions" style="flex-wrap:wrap">
            ${current ? '<button type="button" class="btn btn-ghost" id="v116-note-delete" style="color:var(--rose)">Borrar nota</button>' : '<span></span>'}
            <span style="display:flex;gap:.5rem">
              <button type="button" class="btn btn-ghost" id="v116-note-cancel">Cancelar</button>
              <button type="button" class="btn btn-primary" id="v116-note-save">Guardar</button>
            </span>
          </div>
        </div>
      </div>`;
    const save = value => {
      if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
      if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
      financeState.monthNotes = financeState.months.map((_, i) =>
        i === monthIdx ? String(value).trim().slice(0, 280) : String(financeState.monthNotes?.[i] || ''));
      if (typeof saveFinanceState === 'function') saveFinanceState();
      if (typeof closeModal === 'function') closeModal();
      if (typeof renderBudgetTab === 'function') renderBudgetTab();
      if (typeof showToast === 'function') showToast(value.trim() ? `Nota guardada en ${monthName}` : `Nota borrada de ${monthName}`);
    };
    document.getElementById('v116-note-cancel').onclick = () => closeModal();
    document.getElementById('v116-note-backdrop').onclick = e => { if (e.target.id === 'v116-note-backdrop') closeModal(); };
    document.getElementById('v116-note-save').onclick = () => save(document.getElementById('v116-note-input').value);
    const del = document.getElementById('v116-note-delete');
    if (del) del.onclick = () => save('');
    setTimeout(() => document.getElementById('v116-note-input')?.focus(), 30);
  }

  function ensureMonthNoteChip() {
    const host = document.getElementById('tab-presupuesto');
    const anchor = host?.querySelector('.budget-month-variation-row');
    if (!host || !anchor || !Array.isArray(financeState?.months) || !financeState.months.length) return;
    const monthIdx = Math.min(Math.max(0, Number(typeof uiPrefs !== 'undefined' ? uiPrefs?.budgetFocusMonthIdx : 0) || 0), financeState.months.length - 1);
    const note = String(financeState.monthNotes?.[monthIdx] || '');
    const readOnly = typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
    const sig = `${monthIdx}|${note}|${readOnly ? 1 : 0}`;
    let chip = host.querySelector('#v116-month-note');
    if (chip?.dataset.sig === sig) return;
    if (readOnly && !note) { chip?.remove(); return; }
    if (!chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.id = 'v116-month-note';
      anchor.insertAdjacentElement('afterend', chip);
    }
    chip.dataset.sig = sig;
    chip.style.cssText = 'display:block;width:100%;text-align:left;margin:.45rem 0 0;padding:.5rem .7rem;border:1px dashed var(--border);border-radius:var(--radius-md,12px);background:var(--bg-subtle);color:var(--text-main);font:inherit;font-size:.84rem;cursor:pointer;overflow-wrap:anywhere';
    chip.textContent = note ? `📝 ${note}` : `+ Nota de ${financeState.months[monthIdx] || 'este mes'}`;
    chip.title = readOnly ? 'Nota del mes (solo ver)' : 'Toca para editar la nota de este mes';
    chip.onclick = readOnly ? null : () => openMonthNoteEditor(monthIdx);
  }

  /* ---------- 3. Fondo de emergencia en meses ---------- */
  function ensureEmergencyMonths() {
    const host = document.getElementById('tab-ahorros');
    const anchor = host?.querySelector('.savings-kpi-grid');
    if (!host || !anchor || typeof computeSavingsOverview !== 'function') return;
    let ov;
    try { ov = computeSavingsOverview(); } catch (_) { return; }
    const saved = Number(ov?.emergencySaved) || 0;
    const avg = Number(ov?.avgExpense) || 0;
    let card = host.querySelector('#v116-emergency-months');
    if (saved <= 0.005 || avg <= 0.005) { card?.remove(); return; }
    const months = saved / avg;
    const sig = `${saved}|${avg}`;
    if (card?.dataset.sig === sig) return;
    if (!card) {
      card = document.createElement('section');
      card.id = 'v116-emergency-months';
      card.className = 'flat-section';
      anchor.insertAdjacentElement('afterend', card);
    }
    card.dataset.sig = sig;
    const monthsLabel = months.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const falta3 = Math.max(0, avg * 3 - saved);
    const falta6 = Math.max(0, avg * 6 - saved);
    card.style.cssText = 'margin-top:.7rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-main)';
    card.innerHTML = `
      <button type="button" id="v116-emergency-toggle" aria-expanded="false"
        style="display:flex;justify-content:space-between;gap:.7rem;width:100%;background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
        <span>🛟 Fondo de emergencia</span>
        <strong class="tabular">${monthsLabel} ${months >= 0.95 && months < 1.05 ? 'mes' : 'meses'} de presupuesto</strong>
      </button>
      <div id="v116-emergency-detail" hidden style="margin-top:.55rem;font-size:.85rem;color:var(--text-muted);display:grid;gap:.3rem">
        <span>Base: tu presupuesto medio planeado, ${eur(avg)}/mes.</span>
        <span>${falta3 > 0.005 ? `Para cubrir 3 meses te faltan <strong class="tabular">${eur(falta3)}</strong>.` : 'Ya cubres 3 meses de presupuesto. ✓'}</span>
        <span>${falta6 > 0.005 ? `Para cubrir 6 meses te faltan <strong class="tabular">${eur(falta6)}</strong>.` : 'Ya cubres 6 meses de presupuesto. ✓'}</span>
      </div>`;
    const toggle = card.querySelector('#v116-emergency-toggle');
    const detail = card.querySelector('#v116-emergency-detail');
    toggle.onclick = () => {
      const open = detail.hidden;
      detail.hidden = !open;
      detail.style.display = open ? 'grid' : 'none';
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
  }

  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { ensureSearchButton(); } catch (_) {}
      try { ensureMonthNoteChip(); } catch (_) {}
      try { ensureEmergencyMonths(); } catch (_) {}
    });
  }

  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
