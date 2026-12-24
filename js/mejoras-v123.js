/* Mejoras v123: simulador de pago extra en deudas, historial de baremo,
   recordatorio de copia de seguridad y calculadora rápida.
   Capa aditiva: no modifica cálculos, totales ni datos existentes.
   Todo el detalle vive a un toque (tarjetas plegadas / botón en barra);
   lo único visible sin tocar es el aviso de copia cuando toca (>30 días).
   Estado propio solo en localStorage (claves v123_*), nunca en financeState. */
(() => {
  'use strict';

  /* ---------- Funciones puras (testeables en Node) ---------- */

  /* Calculadora: + - * / paréntesis, % posfijo, coma decimal. Sin eval(). */
  function evalExpr(raw) {
    /* Formato es-ES: 1.234,56 -> 1234.56 (punto de miles fuera, coma decimal a punto). */
    const s = String(raw ?? '').replace(/€/g, '').replace(/\s+/g, '')
      .replace(/\.(?=\d{3}(\D|$))/g, '').replace(/,/g, '.').replace(/[x×]/gi, '*').replace(/÷/g, '/');
    if (!s) return null;
    let i = 0;
    const peek = () => s[i];
    function parseExpr() {
      let v = parseTerm();
      while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = parseTerm(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    function parseTerm() {
      let v = parseFactor();
      while (peek() === '*' || peek() === '/') {
        const op = s[i++]; const r = parseFactor();
        if (op === '/' && r === 0) throw new Error('div0');
        v = op === '*' ? v * r : v / r;
      }
      return v;
    }
    function parseFactor() {
      let v;
      if (peek() === '-') { i++; v = -parseFactor(); }
      else if (peek() === '+') { i++; v = parseFactor(); }
      else if (peek() === '(') { i++; v = parseExpr(); if (peek() !== ')') throw new Error('paren'); i++; }
      else {
        const m = /^\d+(?:\.\d+)?/.exec(s.slice(i));
        if (!m) throw new Error('num');
        i += m[0].length; v = Number(m[0]);
      }
      while (peek() === '%') { i++; v /= 100; }
      return v;
    }
    const value = parseExpr();
    if (i !== s.length || !Number.isFinite(value)) throw new Error('trailing');
    return Math.round(value * 100) / 100;
  }

  /* Pago extra: items [{name, balance, payment, rate(% anual)}].
     Presupuesto mensual fijo = suma de cuotas + extra; cuando una deuda
     termina, su cuota se reaplica a la de mayor interés (avalancha).
     No toca las deudas reales: simula sobre copias. */
  function simulatePayoff(items, extra) {
    const debtsSim = items
      .filter(d => d.balance > 0.005 && d.payment > 0.005)
      .map(d => ({ name: d.name, balance: d.balance, payment: d.payment, rate: Math.max(0, Number(d.rate) || 0) }));
    if (!debtsSim.length) return null;
    const budget = debtsSim.reduce((sum, d) => sum + d.payment, 0) + Math.max(0, Number(extra) || 0);
    let months = 0, totalInterest = 0;
    while (debtsSim.some(d => d.balance > 0.005)) {
      if (++months > 600) return { months: null, totalInterest, budget };
      let available = budget;
      debtsSim.forEach(d => {
        if (d.balance <= 0.005) return;
        const interest = d.balance * d.rate / 1200;
        d.balance += interest; totalInterest += interest;
      });
      /* Primero la cuota de cada una… */
      debtsSim.forEach(d => {
        if (d.balance <= 0.005 || available <= 0) return;
        const pay = Math.min(d.balance, d.payment, available);
        d.balance -= pay; available -= pay;
      });
      /* …y el sobrante (extra + cuotas liberadas) a la de mayor interés. */
      debtsSim.filter(d => d.balance > 0.005)
        .sort((a, b) => b.rate - a.rate || b.balance - a.balance)
        .forEach(d => {
          if (available <= 0) return;
          const pay = Math.min(d.balance, available);
          d.balance -= pay; available -= pay;
        });
    }
    return { months, totalInterest: Math.round(totalInterest * 100) / 100, budget };
  }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports = { evalExpr, simulatePayoff };
    return;
  }

  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const lsGet = k => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const DAY = 86400000;
  let scheduled = false;
  let debtSimOpen = false, baremoOpen = false, debtExtra = 50;

  const cardStyle = 'margin-top:.7rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-main)';
  const toggleBtn = (id, label, right, open) => `
    <button type="button" id="${id}" aria-expanded="${open ? 'true' : 'false'}"
      style="display:flex;justify-content:space-between;gap:.7rem;width:100%;background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
      <span>${label}</span><strong class="tabular">${right} ${open ? '▴' : '▾'}</strong>
    </button>`;

  /* ---------- 1. Simulador de pago extra en Deudas ---------- */
  function debtSimItems() {
    const items = []; let excluded = 0;
    (typeof debts !== 'undefined' ? debts : []).forEach(d => {
      const subs = (d.subDebts || []).filter(s => s.remainingAmount > 0.005);
      const list = subs.length
        ? subs.map(s => ({ name: s.name, balance: s.remainingAmount, payment: s.reductionAmount, rate: d.interestRate }))
        : (d.remainingAmount > 0.005 ? [{ name: d.name, balance: d.remainingAmount, payment: d.reductionAmount, rate: d.interestRate }] : []);
      list.forEach(it => { if (it.payment > 0.005) items.push(it); else excluded++; });
    });
    return { items, excluded };
  }

  function payoffDateLabel(months) {
    if (months == null) return 'más de 50 años';
    const d = new Date(); d.setMonth(d.getMonth() + months);
    return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  }

  function renderDebtSimResult(host, items, excluded) {
    const base = simulatePayoff(items, 0);
    const withExtra = simulatePayoff(items, debtExtra);
    if (!base || !withExtra) { host.innerHTML = ''; return; }
    const savedMonths = (base.months != null && withExtra.months != null) ? base.months - withExtra.months : null;
    const savedInterest = Math.round((base.totalInterest - withExtra.totalInterest) * 100) / 100;
    host.innerHTML = `
      <div style="display:grid;gap:.3rem">
        <span>Sin extra: libre de deudas en <strong>${base.months == null ? 'más de 50 años' : `${base.months} ${base.months === 1 ? 'mes' : 'meses'}`}</strong> (${payoffDateLabel(base.months)}).</span>
        <span>Con <strong class="tabular">${eur(debtExtra)}/mes</strong> extra: <strong>${withExtra.months == null ? 'más de 50 años' : `${withExtra.months} ${withExtra.months === 1 ? 'mes' : 'meses'}`}</strong> (${payoffDateLabel(withExtra.months)})${savedMonths > 0 ? ` · <strong>te ahorras ${savedMonths} ${savedMonths === 1 ? 'mes' : 'meses'}</strong>` : ''}.</span>
        ${savedInterest > 0.005 ? `<span>Intereses que te ahorras: <strong class="tabular">${eur(savedInterest)}</strong>.</span>` : ''}
        <span style="color:var(--text-muted)">Simulación sobre tu presupuesto planeado: la cuota liberada al terminar una deuda se reaplica a la de mayor interés. No cambia tus deudas.${excluded ? ` ${excluded} deuda(s) sin cuota definida quedan fuera.` : ''}</span>
      </div>`;
  }

  function ensureDebtSim() {
    const host = document.getElementById('tab-deudas');
    const stack = host?.querySelector('.stack');
    if (!host || !stack) return;
    const { items, excluded } = debtSimItems();
    let card = host.querySelector('#v123-debt-sim');
    if (!items.length) { card?.remove(); return; }
    const sig = `${JSON.stringify(items)}|${excluded}|${debtSimOpen ? 1 : 0}`;
    if (card?.dataset.sig === sig) return;
    if (!card) { card = document.createElement('section'); card.id = 'v123-debt-sim'; card.className = 'flat-section'; }
    stack.appendChild(card); /* siempre al final de la columna, tras la lista */
    card.dataset.sig = sig;
    card.style.cssText = cardStyle;
    const totalPayment = items.reduce((s, d) => s + d.payment, 0);
    card.innerHTML = toggleBtn('v123-debt-sim-toggle', '⚡ ¿Y si pago un extra?', `${eur(totalPayment)}/mes en cuotas`, debtSimOpen) + (debtSimOpen ? `
      <div style="margin-top:.65rem;display:grid;gap:.6rem;font-size:.88rem">
        <label style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap">Extra por mes
          <input id="v123-debt-extra" class="input tabular" type="number" min="0" step="5" value="${debtExtra}" style="width:110px" inputmode="decimal" /> €
          ${[25, 50, 100, 200].map(v => `<button type="button" class="choice-pill${debtExtra === v ? ' selected' : ''}" data-v123-extra="${v}">${v} €</button>`).join('')}
        </label>
        <div id="v123-debt-sim-result" aria-live="polite"></div>
      </div>` : '');
    card.querySelector('#v123-debt-sim-toggle').onclick = () => { debtSimOpen = !debtSimOpen; card.dataset.sig = ''; decorate(); };
    if (debtSimOpen) {
      const input = card.querySelector('#v123-debt-extra');
      const result = card.querySelector('#v123-debt-sim-result');
      const update = () => { debtExtra = Math.max(0, Number(input.value) || 0); renderDebtSimResult(result, items, excluded); };
      input.addEventListener('input', update);
      card.querySelectorAll('[data-v123-extra]').forEach(btn => btn.onclick = () => { input.value = btn.dataset.v123Extra; update(); card.dataset.sig = ''; decorate(); });
      renderDebtSimResult(result, items, excluded);
    }
  }

  /* ---------- 2. Historial de baremo en Sueldo ---------- */
  const BAREMO_KEY = 'v123_baremo_history';
  let baremoPending = null, baremoTimer = null;
  function baremoHistory() {
    try { const h = JSON.parse(lsGet(BAREMO_KEY) || '[]'); return Array.isArray(h) ? h : []; } catch (_) { return []; }
  }
  function observeBaremo() {
    /* Como invitado no se registra: los datos de prueba no ensucian el historial real. */
    if (typeof guestSessionActive !== 'undefined' && guestSessionActive) return;
    const value = Number(typeof financeState !== 'undefined' ? financeState?.baremoGeneral : 0) || 0;
    if (value <= 0) return;
    const history = baremoHistory();
    const last = history[history.length - 1];
    if (last && Math.abs(last.value - value) < 0.00005) { baremoPending = null; return; }
    if (baremoPending === value) return; /* ya esperando a que se asiente */
    baremoPending = value;
    clearTimeout(baremoTimer);
    /* Debounce: escribir 1,34 pasa por 1 y 1,3; solo se guarda el valor final. */
    baremoTimer = setTimeout(() => {
      const settled = Number(financeState?.baremoGeneral) || 0;
      baremoPending = null;
      if (settled <= 0 || (typeof guestSessionActive !== 'undefined' && guestSessionActive)) return;
      const h = baremoHistory();
      const prev = h[h.length - 1];
      if (prev && Math.abs(prev.value - settled) < 0.00005) return;
      h.push({ at: new Date().toISOString(), value: Math.round(settled * 10000) / 10000, seed: !prev });
      lsSet(BAREMO_KEY, JSON.stringify(h.slice(-24)));
      decorate();
    }, 4000);
  }

  function ensureBaremoHistory() {
    observeBaremo();
    const host = document.getElementById('tab-sueldo');
    if (!host) return;
    const history = baremoHistory();
    const current = Number(typeof financeState !== 'undefined' ? financeState?.baremoGeneral : 0) || 0;
    let card = host.querySelector('#v123-baremo-history');
    if (!history.length || (current <= 0 && history.length < 2)) { card?.remove(); return; }
    const fmt = v => (typeof formatBaremo === 'function' ? formatBaremo(v) : String(v));
    const sig = `${JSON.stringify(history)}|${current}|${baremoOpen ? 1 : 0}`;
    if (card?.dataset.sig === sig) return;
    if (!card) { card = document.createElement('section'); card.id = 'v123-baremo-history'; card.className = 'flat-section'; }
    (host.querySelector('.stack') || host).appendChild(card);
    card.dataset.sig = sig;
    card.style.cssText = cardStyle;
    const rows = [...history].reverse().map((entry, idx, arr) => {
      const prev = arr[idx + 1];
      const delta = prev && prev.value > 0 ? ((entry.value - prev.value) / prev.value) * 100 : null;
      const date = new Date(entry.at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
      return `<div style="display:flex;justify-content:space-between;gap:.7rem;border-bottom:1px solid var(--border);padding:.35rem 0">
        <span>${escHtml(date)}${entry.seed ? ' <small style="color:var(--text-muted)">(primer registro)</small>' : ''}</span>
        <span class="tabular"><strong>${escHtml(fmt(entry.value))}</strong>${delta != null && Math.abs(delta) >= 0.005 ? ` <small style="color:${delta > 0 ? 'var(--emerald, #10b981)' : 'var(--rose)'}">${delta > 0 ? '+' : ''}${delta.toLocaleString('es-ES', { maximumFractionDigits: 2 })}%</small>` : ''}</span>
      </div>`;
    }).join('');
    card.innerHTML = toggleBtn('v123-baremo-toggle', '📈 Historial de baremo', current > 0 ? fmt(current) : '', baremoOpen) + (baremoOpen ? `
      <div style="margin-top:.5rem;font-size:.88rem">${rows}
        <p style="margin:.5rem 0 0;color:var(--text-muted);font-size:.82rem">Se registra solo, en este dispositivo, cada vez que tu baremo general cambia. No se puede reconstruir el pasado anterior a hoy.</p>
      </div>` : '');
    card.querySelector('#v123-baremo-toggle').onclick = () => { baremoOpen = !baremoOpen; card.dataset.sig = ''; decorate(); };
  }

  /* ---------- 3. Recordatorio de copia de seguridad ---------- */
  const BACKUP_LAST = 'v123_backup_last', BACKUP_SNOOZE = 'v123_backup_snooze', FIRST_SEEN = 'v123_first_seen';
  if (!lsGet(FIRST_SEEN)) lsSet(FIRST_SEEN, String(Date.now()));
  document.addEventListener('click', e => {
    if (e.target.closest?.('#sheet-export-json')) {
      lsSet(BACKUP_LAST, String(Date.now()));
      document.getElementById('v123-backup-banner')?.remove();
    }
  }, true);

  function ensureBackupReminder() {
    const host = document.getElementById('tab-resumen');
    if (!host || !host.children.length) return;
    const now = Date.now();
    const last = Number(lsGet(BACKUP_LAST)) || 0;
    const snoozedUntil = Number(lsGet(BACKUP_SNOOZE)) || 0;
    const hasData = (typeof payslips !== 'undefined' && payslips.length > 0)
      || (typeof debts !== 'undefined' && debts.length > 0)
      || (typeof financeState !== 'undefined' && (financeState?.categories || []).some(c => (c.values || []).some(v => Number(v) > 0.005)));
    const due = hasData && now > snoozedUntil
      && (last ? now - last > 30 * DAY : now - (Number(lsGet(FIRST_SEEN)) || now) > 30 * DAY);
    let banner = host.querySelector('#v123-backup-banner');
    if (!due) { banner?.remove(); return; }
    if (banner) return;
    banner = document.createElement('section');
    banner.id = 'v123-backup-banner';
    banner.className = 'flat-section';
    banner.style.cssText = 'margin-bottom:.7rem;padding:.7rem .9rem;border:1px dashed var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-subtle);color:var(--text-main);display:flex;gap:.6rem;align-items:center;flex-wrap:wrap';
    banner.innerHTML = `
      <span style="flex:1;min-width:200px;font-size:.88rem">💾 ${last
        ? `Tu última copia de seguridad fue hace ${Math.floor((now - last) / DAY)} días.`
        : 'Todavía no hiciste una copia de seguridad de tus datos.'}</span>
      <button type="button" class="btn btn-tonal" id="v123-backup-now">Hacer copia</button>
      <button type="button" class="btn btn-ghost" id="v123-backup-later">Ahora no</button>`;
    host.prepend(banner);
    banner.querySelector('#v123-backup-later').onclick = () => { lsSet(BACKUP_SNOOZE, String(Date.now() + 7 * DAY)); banner.remove(); };
    banner.querySelector('#v123-backup-now').onclick = () => {
      try { customSheetTab = 'AI_DATA'; } catch (_) {}
      if (typeof openCustomizationSheet === 'function') openCustomizationSheet();
    };
  }

  /* ---------- 4. Calculadora rápida (botón en la barra) ---------- */
  function openCalculator() {
    document.getElementById('v123-calc-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v123-calc-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Calculadora rápida');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.45);display:flex;align-items:flex-start;justify-content:center;padding:4.5rem 1rem 1rem';
    overlay.innerHTML = `
      <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(420px,100%);padding:.9rem;box-shadow:var(--shadow-md)">
        <div style="display:flex;gap:.5rem;align-items:center">
          <input id="v123-calc-input" class="input tabular" type="text" inputmode="text" autocomplete="off"
            placeholder="Ej. 1200/12 · 850*21% · (300+150)/2" aria-label="Expresión a calcular" style="flex:1;min-width:0;font-size:1.05rem" />
          <button type="button" class="btn btn-ghost" id="v123-calc-close">Cerrar</button>
        </div>
        <div id="v123-calc-result" aria-live="polite" style="min-height:2.2rem;display:flex;align-items:center;justify-content:space-between;gap:.6rem;margin-top:.5rem">
          <strong class="tabular" id="v123-calc-value" style="font-size:1.35rem"></strong>
          <button type="button" class="btn btn-tonal" id="v123-calc-copy" hidden>Copiar resultado</button>
        </div>
        <p style="margin:0;font-size:.8rem;color:var(--text-muted)">Admite + − × ÷, paréntesis, % y coma decimal. El resultado se copia sin €, listo para pegar en cualquier importe.</p>
      </div>`;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#v123-calc-input');
    const valueEl = overlay.querySelector('#v123-calc-value');
    const copyBtn = overlay.querySelector('#v123-calc-copy');
    let lastResult = null;
    const update = () => {
      if (!input.value.trim()) { valueEl.textContent = ''; copyBtn.hidden = true; lastResult = null; return; }
      try {
        lastResult = evalExpr(input.value);
        valueEl.textContent = `= ${lastResult.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        valueEl.style.color = '';
        copyBtn.hidden = false;
      } catch (_) {
        lastResult = null;
        valueEl.textContent = 'Expresión no válida';
        valueEl.style.color = 'var(--rose)';
        copyBtn.hidden = true;
      }
    };
    input.addEventListener('input', update);
    copyBtn.onclick = async () => {
      if (lastResult == null) return;
      const text = lastResult.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      try { await navigator.clipboard.writeText(text); if (typeof showToast === 'function') showToast(`Copiado: ${text}`); }
      catch (_) { if (typeof showToast === 'function') showToast('No se pudo copiar automáticamente'); }
    };
    const close = () => overlay.remove();
    overlay.querySelector('#v123-calc-close').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    setTimeout(() => input.focus(), 30);
  }

  function ensureCalcButton() {
    const actions = document.querySelector('.toolbar-actions');
    if (!actions || document.getElementById('btn-quick-calc')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.id = 'btn-quick-calc';
    btn.title = 'Calculadora rápida';
    btn.setAttribute('aria-label', 'Calculadora rápida');
    btn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M8.5 6.5h7M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01"/></svg>';
    btn.onclick = openCalculator;
    actions.insertBefore(btn, document.getElementById('btn-more-menu') || null);
  }

  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { ensureCalcButton(); } catch (_) {}
      try { ensureBackupReminder(); } catch (_) {}
      try { ensureDebtSim(); } catch (_) {}
      try { ensureBaremoHistory(); } catch (_) {}
    });
  }

  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
