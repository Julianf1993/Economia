/* Mejoras v125: plantillas de Presupuesto (guardar el mes enfocado con
   nombre en localStorage y aplicarla a otro mes con vista previa y
   deshacer existente) y vista anual plegada (total por categoría en los
   meses cargados, sin repetir importes fuera del desplegable). Capa
   aditiva: no modifica cálculos ni totales existentes; nada se aplica
   sin confirmar la vista previa. Presupuesto planeado: sin registro de
   gastos. Las plantillas viven solo en este dispositivo (localStorage),
   no se sincronizan ni entran en la copia de seguridad de la app.
   v201: patrón de turnos eliminado a pedido de Julian. */
(() => {
  'use strict';

  /* ---------- Funciones puras (testeables en Node) ---------- */
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const clampAmount = v => Math.min(1e6, Math.max(0, round2(v)));
  const normName = s => String(s ?? '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const MAX_TEMPLATES = 20;

  /* Foto del mes indicado como plantilla. Incluye conceptos en 0 (la
     plantilla reproduce el mes) y subítems con su importe del mes. */
  function snapshotTemplate(categories, monthIdx, name, sourceLabel, createdAt) {
    const items = (categories || []).slice(0, 50).map(cat => {
      const subs = Array.isArray(cat?.subItems) ? cat.subItems : [];
      return {
        name: String(cat?.name || '').trim().slice(0, 60),
        amount: clampAmount(cat?.values?.[monthIdx] ?? 0),
        subItems: subs.slice(0, 40).map(sub => ({
          name: String(sub?.name || '').trim().slice(0, 60),
          amount: clampAmount(sub?.values?.[monthIdx] ?? 0)
        })).filter(s => s.name)
      };
    }).filter(i => i.name);
    return {
      id: `tpl-${createdAt || Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: String(name || '').trim().slice(0, 60) || 'Plantilla',
      sourceLabel: String(sourceLabel || '').slice(0, 40),
      createdAt: Number(createdAt) || Date.now(),
      items,
      total: round2(items.reduce((s, i) => s + i.amount, 0))
    };
  }

  /* Sanea lo leído de localStorage: nunca confiar en su forma. */
  function sanitizeTemplates(raw) {
    let list = raw;
    if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch (_) { return []; } }
    if (!Array.isArray(list)) return [];
    return list.slice(0, MAX_TEMPLATES).map(t => {
      if (!t || typeof t !== 'object') return null;
      const items = (Array.isArray(t.items) ? t.items : []).slice(0, 50).map(i => ({
        name: String(i?.name || '').trim().slice(0, 60),
        amount: clampAmount(i?.amount),
        subItems: (Array.isArray(i?.subItems) ? i.subItems : []).slice(0, 40).map(s => ({
          name: String(s?.name || '').trim().slice(0, 60), amount: clampAmount(s?.amount)
        })).filter(s => s.name)
      })).filter(i => i.name);
      if (!items.length) return null;
      return {
        id: String(t.id || `tpl-${Math.random().toString(36).slice(2, 10)}`),
        name: String(t.name || '').trim().slice(0, 60) || 'Plantilla',
        sourceLabel: String(t.sourceLabel || '').slice(0, 40),
        createdAt: Number(t.createdAt) || 0,
        items,
        total: round2(items.reduce((s, i) => s + i.amount, 0))
      };
    }).filter(Boolean);
  }

  /* Plan de aplicación sobre un mes destino, sin mutar nada. Empareja por
     nombre normalizado. No borra ni pone a cero conceptos que no estén en
     la plantilla. Salta (con motivo) lo que no se puede aplicar sin
     romper subítems existentes o pasar el máximo de 50 conceptos. */
  function planTemplateApply(template, categories, targetIdx, maxCategories = 50) {
    const cats = categories || [];
    const byName = new Map(cats.map(c => [normName(c?.name), c]));
    const totalFrom = round2(cats.reduce((s, c) => s + Math.max(0, Number(c?.values?.[targetIdx]) || 0), 0));
    let projected = totalFrom;
    let creates = 0;
    const changes = (template?.items || []).map(item => {
      const existing = byName.get(normName(item.name)) || null;
      const from = existing ? round2(existing.values?.[targetIdx] ?? 0) : 0;
      /* Con subítems en ambos lados, los subítems destino que no están en
         la plantilla conservan su importe: el «a» de la vista previa es
         el total real que quedará, no solo la suma de la plantilla. */
      let to = clampAmount(item.subItems?.length
        ? item.subItems.reduce((s, x) => s + clampAmount(x.amount), 0) : item.amount);
      if (existing && item.subItems?.length && Array.isArray(existing.subItems) && existing.subItems.length) {
        const tplSubNames = new Set(item.subItems.map(x => normName(x.name)));
        to = round2(to + existing.subItems
          .filter(sub => !tplSubNames.has(normName(sub.name)))
          .reduce((sum, sub) => sum + Math.max(0, Number(sub.values?.[targetIdx]) || 0), 0));
      }
      let kind = 'update'; let reason = '';
      if (!existing) {
        if (cats.length + creates >= maxCategories) { kind = 'skip'; reason = `máximo de ${maxCategories} conceptos`; }
        else { kind = 'create'; creates++; }
      } else if (Array.isArray(existing.subItems) && existing.subItems.length && !item.subItems?.length) {
        kind = 'skip'; reason = 'hoy se compone de subítems y la plantilla trae un importe único';
      } else if (Math.abs(to - from) <= 0.005 && !(item.subItems?.length && !(existing.subItems || []).length)
          && !(item.subItems || []).some(subItem => {
            const cur = (existing.subItems || []).find(x => normName(x.name) === normName(subItem.name));
            return !cur || Math.abs(clampAmount(subItem.amount) - round2(cur.values?.[targetIdx] ?? 0)) > 0.005;
          })) {
        kind = 'same';
      }
      if (kind === 'create' || kind === 'update') projected = round2(projected + (to - from));
      return { name: item.name, catId: existing?.id || null, from, to, kind, reason,
        subItems: item.subItems || [] };
    });
    return { changes, targetIdx, totalFrom, totalTo: projected,
      applicable: changes.filter(c => c.kind === 'create' || c.kind === 'update').length };
  }

  /* Total por categoría sumando los meses cargados (no inventa un año
     completo si hay menos de 12 meses). */
  function annualCategoryTotals(categories, monthsCount) {
    const n = Math.max(0, Number(monthsCount) || 0);
    return (categories || []).map(cat => {
      let total = 0; let monthsWithValue = 0;
      for (let i = 0; i < n; i++) {
        const v = Math.max(0, Number(cat?.values?.[i]) || 0);
        total += v;
        if (v > 0.005) monthsWithValue++;
      }
      return { name: cat?.name || '', total: round2(total), monthsWithValue, monthsCount: n };
    }).filter(r => r.total > 0.005).sort((a, b) => b.total - a.total);
  }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined')
      module.exports = { snapshotTemplate, sanitizeTemplates, planTemplateApply,
        annualCategoryTotals, MAX_TEMPLATES };
    return;
  }

  /* ---------- UI ---------- */
  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const signedEur = v => (typeof formatSignedEuro === 'function' ? formatSignedEuro(v)
    : `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v))}`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const readOnlyBudget = () => typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('finance');
  const focusIdx = () => {
    const len = financeState?.months?.length || 0;
    if (!len) return 0;
    return Math.min(Math.max(0, Number(typeof uiPrefs !== 'undefined' ? uiPrefs?.budgetFocusMonthIdx : 0) || 0), len - 1);
  };
  let scheduled = false;
  let annualOpen = false;

  const overlayShell = (id, label, inner) => {
    document.getElementById(id)?.remove();
    const overlay = document.createElement('div');
    overlay.id = id;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', label);
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:1rem';
    overlay.innerHTML = `<div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(520px,100%);max-height:86vh;display:flex;flex-direction:column;padding:.9rem;box-shadow:var(--shadow-md)">${inner}</div>`;
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') overlay.remove(); });
    return overlay;
  };
  const rowHtml = (left, right) => `
    <div style="display:flex;justify-content:space-between;gap:.7rem;border-bottom:1px solid var(--border);padding:.35rem 0">
      <span style="overflow-wrap:anywhere">${left}</span>
      <span class="tabular" style="white-space:nowrap">${right}</span>
    </div>`;

  /* ---------- 1. Plantillas de Presupuesto ---------- */
  const TEMPLATES_KEY = 'economia-budget-templates-v125';
  const loadTemplates = () => {
    try { return sanitizeTemplates(localStorage.getItem(TEMPLATES_KEY) || '[]'); }
    catch (_) { return []; }
  };
  const saveTemplates = list => {
    try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list.slice(0, MAX_TEMPLATES))); }
    catch (_) { return false; }
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('templates');
    return true;
  };

  function applyTemplatePlan(template, plan) {
    if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
    const monthsLen = financeState.months.length;
    plan.changes.forEach(change => {
      if (change.kind !== 'create' && change.kind !== 'update') return;
      let cat = change.catId
        ? (financeState.categories || []).find(c => c.id === change.catId) : null;
      if (!cat) {
        cat = { id: typeof uid === 'function' ? uid('cat') : `cat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: change.name, values: new Array(monthsLen).fill(0), subItems: [] };
        financeState.categories.push(cat);
      }
      if (!Array.isArray(cat.values)) cat.values = new Array(monthsLen).fill(0);
      if (change.subItems.length) {
        if (!Array.isArray(cat.subItems)) cat.subItems = [];
        change.subItems.forEach(subItem => {
          let sub = cat.subItems.find(s => normName(s.name) === normName(subItem.name));
          if (!sub) {
            if (cat.subItems.length >= 40) return;
            sub = { id: typeof uid === 'function' ? uid('sub') : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              name: subItem.name, values: new Array(monthsLen).fill(0) };
            cat.subItems.push(sub);
          }
          if (!Array.isArray(sub.values)) sub.values = new Array(monthsLen).fill(0);
          sub.values[plan.targetIdx] = clampAmount(subItem.amount);
        });
        if (typeof syncCategoryFromSubItems === 'function') syncCategoryFromSubItems(cat, monthsLen);
      } else {
        cat.values[plan.targetIdx] = change.to;
      }
    });
    if (typeof saveFinanceState === 'function') saveFinanceState();
    if (typeof renderBudgetTab === 'function') renderBudgetTab();
  }

  function openTemplates() {
    const idx = focusIdx();
    const monthName = financeState.months?.[idx] || 'este mes';
    const overlay = overlayShell('v125-templates-overlay', 'Plantillas de presupuesto', `
      <strong>🗂 Plantillas de Presupuesto</strong>
      <p style="margin:.45rem 0;color:var(--text-muted);font-size:.86rem">Guardá el mes que estás viendo (${escHtml(monthName)}) como plantilla y aplicala a otro mes cuando quieras, con vista previa. Quedan guardadas solo en este dispositivo.</p>
      <div style="display:flex;gap:.45rem;flex-wrap:wrap">
        <input id="v125-tpl-name" class="input" type="text" maxlength="60" style="flex:1;min-width:160px"
          value="${escHtml(monthName)}" aria-label="Nombre de la plantilla" />
        <button type="button" class="btn btn-primary" id="v125-tpl-save">Guardar ${escHtml(monthName)}</button>
      </div>
      <div id="v125-tpl-list" style="overflow-y:auto;margin-top:.7rem;font-size:.9rem"></div>
      <div id="v125-tpl-preview" style="overflow-y:auto;font-size:.9rem"></div>
      <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem">
        <button type="button" class="btn btn-ghost" id="v125-tpl-close">Cerrar</button>
      </div>`);
    const listEl = overlay.querySelector('#v125-tpl-list');
    const previewEl = overlay.querySelector('#v125-tpl-preview');
    overlay.querySelector('#v125-tpl-close').onclick = () => overlay.remove();

    const renderList = () => {
      const templates = loadTemplates();
      listEl.innerHTML = templates.length ? templates.map(t => `
        <div style="display:flex;align-items:center;gap:.5rem;border-bottom:1px solid var(--border);padding:.45rem 0;flex-wrap:wrap">
          <span style="flex:1;min-width:140px;overflow-wrap:anywhere"><strong>${escHtml(t.name)}</strong>
            <small style="color:var(--text-muted)"> · ${t.items.length} concepto${t.items.length === 1 ? '' : 's'} · ${eur(t.total)}</small></span>
          <label style="font-size:.82rem;color:var(--text-muted)">a
            <select class="input" data-v125-tpl-month="${escHtml(t.id)}" aria-label="Mes destino" style="padding:.25rem">
              ${(financeState.months || []).map((m, i) =>
                `<option value="${i}" ${i === focusIdx() ? 'selected' : ''}>${escHtml(m)}</option>`).join('')}
            </select></label>
          <button type="button" class="btn btn-ghost" data-v125-tpl-apply="${escHtml(t.id)}">Aplicar…</button>
          <button type="button" class="btn btn-ghost" data-v125-tpl-del="${escHtml(t.id)}" aria-label="Eliminar plantilla ${escHtml(t.name)}">🗑</button>
        </div>`).join('')
        : '<p style="color:var(--text-muted);margin:.3rem 0">Todavía no tenés plantillas. Guardá este mes y reutilizalo cuando armes otro.</p>';
      listEl.querySelectorAll('[data-v125-tpl-del]').forEach(btn => {
        btn.onclick = () => {
          saveTemplates(loadTemplates().filter(t => t.id !== btn.dataset.v125TplDel));
          previewEl.innerHTML = '';
          renderList();
        };
      });
      listEl.querySelectorAll('[data-v125-tpl-apply]').forEach(btn => {
        btn.onclick = () => {
          const template = loadTemplates().find(t => t.id === btn.dataset.v125TplApply);
          const targetIdx = Number(listEl.querySelector(`[data-v125-tpl-month="${CSS.escape(btn.dataset.v125TplApply)}"]`)?.value);
          if (template && Number.isInteger(targetIdx)) showPreview(template, targetIdx);
        };
      });
    };

    const showPreview = (template, targetIdx) => {
      if (readOnlyBudget()) {
        previewEl.innerHTML = '<p style="margin:.6rem 0">Presupuesto está en modo solo ver: no puedo aplicar la plantilla.</p>';
        return;
      }
      const plan = planTemplateApply(template, financeState.categories, targetIdx);
      const targetName = financeState.months?.[targetIdx] || 'ese mes';
      const kindLabel = { create: 'nuevo', update: '', same: 'sin cambio', skip: 'se salta' };
      const rows = plan.changes.map(c => rowHtml(
        `${escHtml(c.name)}${kindLabel[c.kind] ? ` <small style="color:var(--text-muted)">(${kindLabel[c.kind]}${c.reason ? `: ${escHtml(c.reason)}` : ''})</small>` : ''}`,
        c.kind === 'create' ? `<strong>${eur(c.to)}</strong>`
          : c.kind === 'same' ? eur(c.to)
          : `${eur(c.from)} → <strong>${eur(c.to)}</strong>`)).join('');
      previewEl.innerHTML = `
        <div style="margin-top:.7rem;border-top:1px solid var(--border);padding-top:.6rem">
          <strong>Aplicar «${escHtml(template.name)}» a ${escHtml(targetName)}</strong>
          <p style="margin:.4rem 0;color:var(--text-muted);font-size:.86rem">Total de ${escHtml(targetName)}: ${eur(plan.totalFrom)} → <strong>${eur(plan.totalTo)}</strong> (${signedEur(round2(plan.totalTo - plan.totalFrom))}). No borra ni pone a cero conceptos que no estén en la plantilla. Podés deshacerlo después.</p>
          <div style="max-height:32vh;overflow-y:auto">${rows}</div>
          <div id="v125-tpl-actions" style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.7rem">
            <button type="button" class="btn btn-ghost" id="v125-tpl-cancel">Cancelar</button>
            <button type="button" class="btn btn-primary" id="v125-tpl-confirm" ${plan.applicable ? '' : 'disabled'}>Aplicar plantilla</button>
          </div>
        </div>`;
      previewEl.querySelector('#v125-tpl-cancel').onclick = () => { previewEl.innerHTML = ''; };
      previewEl.querySelector('#v125-tpl-confirm').onclick = () => {
        applyTemplatePlan(template, plan);
        const actions = previewEl.querySelector('#v125-tpl-actions');
        actions.innerHTML = `
          <span style="flex:1;font-size:.88rem;align-self:center">Listo: «${escHtml(template.name)}» aplicada a ${escHtml(targetName)} (${eur(plan.totalTo)}).</span>
          <button type="button" class="btn btn-ghost" id="v125-tpl-undo">↺ Deshacer</button>
          <button type="button" class="btn btn-primary" id="v125-tpl-done">Cerrar</button>`;
        actions.querySelector('#v125-tpl-done').onclick = () => overlay.remove();
        actions.querySelector('#v125-tpl-undo').onclick = () => {
          if (typeof performUndo === 'function') performUndo();
          overlay.remove();
        };
      };
    };

    overlay.querySelector('#v125-tpl-save').onclick = () => {
      const name = overlay.querySelector('#v125-tpl-name').value.trim() || monthName;
      const templates = loadTemplates();
      const existing = templates.findIndex(t => normName(t.name) === normName(name));
      const tpl = snapshotTemplate(financeState.categories, focusIdx(), name, monthName, Date.now());
      if (existing >= 0) templates[existing] = tpl;
      else {
        if (templates.length >= MAX_TEMPLATES) {
          if (typeof showToast === 'function') showToast(`Máximo de ${MAX_TEMPLATES} plantillas: borrá una antes`);
          return;
        }
        templates.unshift(tpl);
      }
      if (!saveTemplates(templates)) {
        if (typeof showToast === 'function') showToast('No se pudo guardar la plantilla en este dispositivo');
        return;
      }
      previewEl.innerHTML = '';
      renderList();
      if (typeof showToast === 'function')
        showToast(existing >= 0 ? `Plantilla «${name}» actualizada` : `Plantilla «${name}» guardada`);
    };
    renderList();
  }

  function ensureTemplatesButton() {
    const host = document.getElementById('tab-presupuesto');
    const actions = host?.querySelector('.budget-toolbar-actions');
    let btn = host?.querySelector('#v125-templates-btn');
    if (!host || !actions || !Array.isArray(financeState?.categories) || !financeState.categories.length) {
      btn?.remove();
      return;
    }
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'v125-templates-btn';
    btn.className = 'btn btn-ghost';
    btn.textContent = '🗂 Plantillas';
    btn.title = 'Guardar este mes como plantilla y aplicarla a otro mes, con vista previa';
    btn.setAttribute('aria-label', btn.title);
    btn.onclick = openTemplates;
    actions.appendChild(btn);
  }

  /* ---------- 2. Vista anual plegada ---------- */
  function ensureAnnualView() {
    const host = document.getElementById('tab-presupuesto');
    const cardHost = host?.querySelector('.card');
    let card = host?.querySelector('#v125-annual');
    if (!host || !cardHost || !Array.isArray(financeState?.months)) return;
    const monthsCount = financeState.months.length;
    const rows = monthsCount >= 2 ? annualCategoryTotals(financeState.categories, monthsCount) : [];
    if (!rows.length) { card?.remove(); return; }
    const sig = `${monthsCount}|${rows.map(r => `${r.name}:${r.total}`).join(',')}|${annualOpen ? 1 : 0}`;
    if (card?.dataset.sig === sig) return;
    if (!card) { card = document.createElement('section'); card.id = 'v125-annual'; }
    cardHost.appendChild(card);
    card.dataset.sig = sig;
    card.style.cssText = 'margin-top:.7rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-main)';
    /* Sin importes en la cabecera: ningún total se repite fuera del desplegable. */
    card.innerHTML = `
      <button type="button" id="v125-annual-toggle" aria-expanded="${annualOpen ? 'true' : 'false'}"
        style="display:flex;justify-content:space-between;gap:.7rem;width:100%;background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
        <span>📅 Vista anual · total por categoría</span>
        <span style="color:var(--text-muted)">${monthsCount} meses cargados ${annualOpen ? '▴' : '▾'}</span>
      </button>
      ${annualOpen ? `
      <div style="margin-top:.55rem;font-size:.9rem">
        ${rows.map(r => rowHtml(
          `${escHtml(r.name)} <small style="color:var(--text-muted)">en ${r.monthsWithValue} de ${r.monthsCount} meses</small>`,
          `<strong>${eur(r.total)}</strong>`)).join('')}
        <p style="margin:.5rem 0 0;color:var(--text-muted);font-size:.82rem">Suma de tu presupuesto planeado en los ${monthsCount} meses cargados${monthsCount < 12 ? ' (todavía no es un año completo)' : ''}, por categoría.</p>
      </div>` : ''}`;
    card.querySelector('#v125-annual-toggle').onclick = () => {
      annualOpen = !annualOpen;
      card.dataset.sig = '';
      decorate();
    };
  }

  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { ensureTemplatesButton(); } catch (_) {}
      try { ensureAnnualView(); } catch (_) {}
    });
  }

  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
