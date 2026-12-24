/* Mejoras v126: capacidad de cuota (Deudas) y recurrentes pequeños
   (Presupuesto). Capa aditiva, tarjetas
   plegadas: cerradas no repiten importes ya visibles; el detalle nuevo
   aparece a un toque. No modifica cálculos, totales ni datos. */
(() => {
  'use strict';
  const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* Cuotas mensuales activas frente al ingreso neto. Referencia orientativa
     35 %: no es una regla bancaria ni cambia ninguna cuota. */
  function debtCapacity(debtsList, netIncome) {
    const income = Math.max(0, Number(netIncome) || 0);
    let payments = 0, active = 0;
    (debtsList || []).forEach(d => {
      const subs = (d?.subDebts || []).filter(s => Number(s?.remainingAmount) > 0.005);
      if (subs.length) subs.forEach(s => { payments += Math.max(0, Number(s.reductionAmount) || 0); active++; });
      else if (Number(d?.remainingAmount) > 0.005) { payments += Math.max(0, Number(d.reductionAmount) || 0); active++; }
    });
    payments = round2(payments);
    if (!active || income <= 0.005) return null;
    const pct = round2(payments / income * 100);
    const reference = round2(income * 0.35);
    return { active, payments, income: round2(income), pct, reference,
      headroom: round2(reference - payments),
      level: pct <= 20 ? 'cómodo' : pct <= 35 ? 'controlado' : 'exigente' };
  }

  const SUB_WORDS = /(netflix|spotify|hbo|disney|prime|youtube|icloud|google one|suscrip|streaming|gimnasio|gym|seguro|internet|wifi|movil|telefono)/;
  /* Recurrentes pequeños: nombre típico de suscripción o mismo importe
     (≤60 €) repetido en al menos 3 meses cargados. Solo lectura. */
  function smallRecurring(categories, monthsCount) {
    const n = Math.max(0, Number(monthsCount) || 0);
    const found = [];
    const check = (name, values, parent) => {
      const vals = Array.from({ length: n }, (_, i) => round2(values?.[i] ?? 0)).filter(v => v > 0.005);
      if (!vals.length) return;
      const current = vals[vals.length - 1];
      const same = vals.filter(v => Math.abs(v - current) <= 0.005).length;
      const typical = SUB_WORDS.test(norm(name));
      if (current <= 60 && (typical || same >= 3))
        found.push({ name: parent ? `${parent} · ${name}` : name, monthly: current,
          yearly: round2(current * 12), monthsSeen: vals.length, typical });
    };
    (categories || []).forEach(cat => {
      const subs = Array.isArray(cat?.subItems) ? cat.subItems : [];
      if (subs.length) subs.forEach(s => check(s.name, s.values, cat.name));
      else check(cat.name, cat.values, '');
    });
    found.sort((a, b) => b.monthly - a.monthly);
    return { items: found.slice(0, 12),
      monthly: round2(found.reduce((s, x) => s + x.monthly, 0)),
      yearly: round2(found.reduce((s, x) => s + x.yearly, 0)) };
  }

  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined')
      module.exports = { debtCapacity, smallRecurring };
    return;
  }

  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const openState = {};
  let scheduled = false;
  const cardStyle = 'margin-top:.7rem;padding:.75rem .9rem;border:1px solid var(--border);border-radius:var(--radius-lg,16px);background:var(--bg-card);color:var(--text-main)';

  function ensureCard(hostId, id, title, right, bodyHtml) {
    const host = document.getElementById(hostId);
    if (!host || !host.children.length) return;
    let card = host.querySelector('#' + id);
    const signature = `${title}|${right}|${bodyHtml}|${openState[id] ? 1 : 0}`;
    if (card?.dataset.v126Sig === signature) return;
    if (!card) { card = document.createElement('section'); card.id = id; card.style.cssText = cardStyle; host.appendChild(card); }
    card.dataset.v126Sig = signature;
    const open = !!openState[id];
    card.innerHTML = `
      <button type="button" aria-expanded="${open}" style="display:flex;justify-content:space-between;gap:.7rem;width:100%;background:none;border:none;color:inherit;font:inherit;cursor:pointer;padding:0;text-align:left">
        <span>${title}</span><strong>${escHtml(right)} ${open ? '▴' : '▾'}</strong>
      </button>
      ${open ? `<div style="margin-top:.6rem;font-size:.9rem;line-height:1.5">${bodyHtml}</div>` : ''}`;
    card.querySelector('button').onclick = () => { openState[id] = !openState[id]; delete card.dataset.v126Sig; decorate(); };
  }
  const removeCard = (hostId, id) => document.getElementById(hostId)?.querySelector('#' + id)?.remove();

  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try {
        let data = null;
        try { if (typeof computeHomeSummaryData === 'function') data = computeHomeSummaryData(); } catch (_) {}
        const cap = debtCapacity(typeof debts !== 'undefined' ? debts : [], data?.netIncome);
        if (cap) ensureCard('tab-deudas', 'v126-debt-capacity', '🧭 Capacidad de cuota', cap.level,
          `Tus cuotas suman <strong>${eur(cap.payments)}/mes</strong>, el <strong>${String(cap.pct).replace('.', ',')} %</strong> de tu ingreso neto (${eur(cap.income)}).<br>` +
          (cap.headroom >= 0
            ? `Hasta una referencia orientativa del 35 % (${eur(cap.reference)}) te quedan <strong>${eur(cap.headroom)}/mes</strong> de margen.`
            : `Superás la referencia orientativa del 35 % (${eur(cap.reference)}) por <strong>${eur(-cap.headroom)}/mes</strong>.`) +
          `<br><span style="color:var(--text-muted)">Es una referencia para orientarte, no una regla del banco.</span>`);
        else removeCard('tab-deudas', 'v126-debt-capacity');
      } catch (_) {}
      try {
        const rec = smallRecurring(financeState?.categories, financeState?.months?.length);
        if (rec.items.length) ensureCard('tab-presupuesto', 'v126-recurring', '🔁 Recurrentes pequeños',
          `${rec.items.length} detectado${rec.items.length === 1 ? '' : 's'}`,
          rec.items.map(x => `• ${escHtml(x.name)}: <strong>${eur(x.monthly)}/mes</strong> (${eur(x.yearly)}/año)`).join('<br>') +
          `<br>Total: <strong>${eur(rec.monthly)}/mes · ${eur(rec.yearly)}/año</strong>.` +
          `<br><span style="color:var(--text-muted)">Detectados por nombre o por repetirse igual en varios meses; revisalos por si alguno ya no lo usás.</span>`);
        else removeCard('tab-presupuesto', 'v126-recurring');
      } catch (_) {}
    });
  }
  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
