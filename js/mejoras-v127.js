/* Mejoras v127: pulido profesional sin información repetida.
   Capa aditiva: retira duplicados inyectados, completa etiquetas
   accesibles/foco y marca estados vacíos. No crea funciones ni toca
   cálculos, totales o datos. */
(() => {
  'use strict';
  if (window.__economiaV127) return;
  window.__economiaV127 = true;

  const style = document.createElement('style');
  style.id = 'v127-polish-style';
  style.textContent = `
    :focus-visible{outline:3px solid var(--accent,#2563eb);outline-offset:2px}
    button,input,select,textarea{scroll-margin-block:5rem}
    @media (prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important}}
  `;
  document.head.appendChild(style);

  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  let lastFocus = null;

  function dedupeInjected() {
    // Si un rerender dejó dos copias de una tarjeta inyectada, queda la primera.
    ['v124-inflation', 'v125-annual'].forEach(id => {
      document.querySelectorAll(`#${id}`).forEach((el, i) => { if (i) el.remove(); });
    });
    document.querySelectorAll('[data-v126-card]').forEach(el => {
      const key = el.getAttribute('data-v126-card');
      const all = document.querySelectorAll(`[data-v126-card="${CSS.escape(key)}"]`);
      if (all.length > 1 && all[0] !== el) el.remove();
    });
    // Controles accesibles duplicados del gráfico: visualmente hay uno;
    // el duplicado exacto sale del orden de tabulación/lector.
    const seen = new Map();
    document.querySelectorAll('#tab-resumen button, #tab-inicio button').forEach(btn => {
      const label = clean(btn.getAttribute('aria-label') || btn.textContent);
      if (!label || !/€|%/.test(label)) return;
      const parent = btn.closest('section,article,.card') || document.body;
      const key = `${parent.className}|${label}`;
      if (seen.has(key)) {
        btn.setAttribute('aria-hidden', 'true');
        btn.tabIndex = -1;
      } else seen.set(key, btn);
    });
  }

  function polishA11y() {
    document.querySelectorAll('button').forEach(btn => {
      const text = clean(btn.textContent);
      if (!btn.getAttribute('aria-label') && (!text || text.length <= 2)) {
        const label = btn.title || btn.dataset.label || (text === '🗑' ? 'Eliminar' : text === '✕' || text === '×' ? 'Cerrar' : '');
        if (label) btn.setAttribute('aria-label', label);
      }
      if (btn.classList.contains('active') || btn.getAttribute('aria-selected') === 'true')
        btn.setAttribute('aria-current', 'page');
      else if (btn.hasAttribute('aria-current') && btn.closest('nav,.bottom-nav,.tab-bar'))
        btn.removeAttribute('aria-current');
    });
    document.querySelectorAll('input,select,textarea').forEach(field => {
      if (field.getAttribute('aria-label') || field.id && document.querySelector(`label[for="${CSS.escape(field.id)}"]`)) return;
      const label = field.placeholder || field.title || field.closest('label')?.textContent;
      if (clean(label)) field.setAttribute('aria-label', clean(label));
    });
    document.querySelectorAll('.empty-state-box,.home-empty,.empty-box,.budget-dist-empty').forEach(el => {
      if (!el.hasAttribute('role')) el.setAttribute('role', 'status');
    });
    document.querySelectorAll('[id$="-overlay"],.modal,.bottom-sheet').forEach(el => {
      if (!el.hasAttribute('role')) el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      const heading = el.querySelector('h1,h2,h3,strong');
      if (heading && !el.getAttribute('aria-label')) el.setAttribute('aria-label', clean(heading.textContent));
    });
  }

  let queued = false;
  function polish() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; dedupeInjected(); polishA11y(); });
  }

  document.addEventListener('focusin', e => {
    if (!e.target.closest('[id$="-overlay"],.modal,.bottom-sheet')) lastFocus = e.target;
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const dialog = document.querySelector('[id$="-overlay"],.modal.open,.bottom-sheet.open');
    const close = dialog?.querySelector('button[id$="-close"],button[aria-label="Cerrar"]');
    if (close) { close.click(); lastFocus?.focus?.(); }
  });

  new MutationObserver(polish).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', polish);
  else polish();
})();
