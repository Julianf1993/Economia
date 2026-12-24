/* v161: nóminas en carrusel deslizable mes a mes.
   Vista optativa dentro de «Nóminas guardadas»: alterna entre
   Carrusel y la lista existente (que no se quita ni se modifica).
   Solo lee lo ya renderizado en cada tarjeta de la lista, así que
   neto/bruto/IRPF se muestran una sola vez por vista y no se tocan
   cálculos, datos ni sincronización. La preferencia de vista se
   guarda solo en este dispositivo. */
(() => {
  'use strict';

  const VIEW_KEY = 'economia-payslips-view-v161';
  const VIEWS = ['carrusel', 'lista'];

  /* Sin preferencia guardada se muestra el carrusel (es lo que se
     pidió); la lista queda a un toque y la elección se recuerda. */
  function resolveView(stored) {
    return VIEWS.includes(stored) ? stored : 'carrusel';
  }
  function clampIndex(index, count) {
    if (!count || count < 1) return 0;
    return Math.max(0, Math.min(count - 1, Math.round(Number(index) || 0)));
  }
  function signatureOf(items, view) {
    return view + '|' + items.map(it =>
      [it.key, it.period, it.net, it.gross, it.irpfLabel, it.irpf, it.badges.join(','), it.trend].join('~')
    ).join('|');
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { resolveView, clampIndex, signatureOf, VIEW_KEY };
  }
  if (typeof document === 'undefined') return;

  const escHtml = s => (typeof esc === 'function'
    ? esc(s)
    : String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const reducedMotion = () => {
    try { return typeof prefersReducedMotion === 'function' && prefersReducedMotion(); } catch (_) { return false; }
  };

  let view = 'carrusel';
  try { view = resolveView(localStorage.getItem(VIEW_KEY)); } catch (_) {}
  let activeIndex = 0;
  let lastCount = 0;
  let scheduled = false;

  function saveView(next) {
    view = resolveView(next);
    try { localStorage.setItem(VIEW_KEY, view); } catch (_) {}
  }

  /* Lee cada nómina desde su tarjeta de la lista ya renderizada:
     mismos importes, sin recalcular nada. */
  function readItems(body) {
    return Array.from(body.querySelectorAll(':scope > .payslip-card')).map(card => {
      const stat = label => {
        const cell = Array.from(card.querySelectorAll('.payslip-stats > div'))
          .find(d => (d.querySelector('.stat-label')?.textContent || '').trim().startsWith(label));
        return {
          label: (cell?.querySelector('.stat-label')?.textContent || '').trim(),
          value: (cell?.querySelector('.stat-value')?.textContent || '').trim()
        };
      };
      const gross = stat('Bruto');
      const irpf = stat('IRPF');
      const trendEl = card.querySelector('.payslip-net-trend');
      return {
        key: card.dataset.payslipCard || '',
        period: (card.querySelector('.payslip-card-head strong')?.textContent || '').trim(),
        net: (card.querySelector('.payslip-net')?.textContent || '').trim(),
        gross: gross.value,
        irpfLabel: irpf.label || 'IRPF',
        irpf: irpf.value,
        badges: Array.from(card.querySelectorAll('.payslip-latest-badge, .payslip-highest-badge'))
          .map(b => b.textContent.trim()).filter(Boolean),
        trend: trendEl ? trendEl.textContent.replace(/\s+/g, ' ').trim() : '',
        trendUp: trendEl ? trendEl.classList.contains('is-up') : false,
        trendTitle: trendEl ? (trendEl.getAttribute('title') || '') : ''
      };
    }).filter(it => it.period || it.net);
  }

  function slideHtml(it, idx, total) {
    const badges = it.badges.map(b =>
      `<span class="v161-slide-badge">${escHtml(b)}</span>`).join('');
    const trend = it.trend
      ? `<span class="v161-slide-trend ${it.trendUp ? 'is-up' : 'is-down'}" title="${escHtml(it.trendTitle)}">${escHtml(it.trend)}</span>`
      : '';
    return `
      <article class="v161-slide" role="group" aria-roledescription="diapositiva"
        aria-label="Nómina ${idx + 1} de ${total}: ${escHtml(it.period)}" data-v161-slide="${idx}">
        <div class="v161-slide-top">
          <strong class="v161-slide-period">${escHtml(it.period)}</strong>
          ${badges}
        </div>
        <div class="v161-slide-net-label">Neto</div>
        <div class="v161-slide-net tabular">${escHtml(it.net)}</div>
        ${trend}
        <div class="v161-slide-stats">
          <div><span>Bruto</span><strong class="tabular">${escHtml(it.gross || '—')}</strong></div>
          <div><span>${escHtml(it.irpfLabel)}</span><strong class="tabular v161-slide-irpf">${escHtml(it.irpf || '—')}</strong></div>
        </div>
        <button class="v161-slide-detail" type="button" data-v161-detail="${escHtml(it.key)}">
          Ver detalle en la lista
        </button>
      </article>`;
  }

  function carouselHtml(items) {
    const total = items.length;
    const dots = total > 1 && total <= 15
      ? `<div class="v161-dots" role="tablist" aria-label="Ir a una nómina">${items.map((it, idx) =>
          `<button class="v161-dot" type="button" data-v161-dot="${idx}" aria-label="${escHtml(it.period)}"></button>`).join('')}</div>`
      : '';
    const nav = total > 1 ? `
      <div class="v161-carousel-nav">
        <button class="v161-nav-btn" type="button" data-v161-prev aria-label="Nómina anterior">‹</button>
        <span class="v161-counter tabular" aria-live="polite"></span>
        <button class="v161-nav-btn" type="button" data-v161-next aria-label="Nómina siguiente">›</button>
      </div>
      ${dots}` : '';
    return `
      <div class="v161-carousel" role="region" aria-roledescription="carrusel" aria-label="Nóminas mes a mes">
        <div class="v161-track" tabindex="0" aria-label="Deslizá para cambiar de mes">
          ${items.map((it, idx) => slideHtml(it, idx, total)).join('')}
        </div>
        ${nav}
      </div>`;
  }

  function toolbarHtml() {
    return `
      <div class="v161-view-toggle" role="group" aria-label="Vista de nóminas guardadas">
        <button type="button" data-v161-view="carrusel" aria-pressed="${view === 'carrusel'}">Carrusel</button>
        <button type="button" data-v161-view="lista" aria-pressed="${view === 'lista'}">Lista</button>
      </div>`;
  }

  function updateNav(root, total) {
    const counter = root.querySelector('.v161-counter');
    if (counter) counter.textContent = `${activeIndex + 1} de ${total}`;
    const prev = root.querySelector('[data-v161-prev]');
    const next = root.querySelector('[data-v161-next]');
    if (prev) prev.disabled = activeIndex <= 0;
    if (next) next.disabled = activeIndex >= total - 1;
    root.querySelectorAll('[data-v161-dot]').forEach((dot, idx) => {
      dot.classList.toggle('is-active', idx === activeIndex);
      dot.setAttribute('aria-current', idx === activeIndex ? 'true' : 'false');
    });
    root.querySelectorAll('[data-v161-slide]').forEach((slide, idx) => {
      slide.classList.toggle('is-active', idx === activeIndex);
    });
  }

  function scrollToIndex(root, idx, smooth) {
    const track = root.querySelector('.v161-track');
    const slide = root.querySelector(`[data-v161-slide="${idx}"]`);
    if (!track || !slide) return;
    const left = slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2;
    track.scrollTo({ left, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }

  function bind(root, body, total) {
    root.querySelectorAll('[data-v161-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.v161View === view) return;
        saveView(btn.dataset.v161View);
        decorate(true);
      });
    });

    const track = root.querySelector('.v161-track');
    if (!track) return;
    let ticking = false;
    track.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const slides = Array.from(track.querySelectorAll('[data-v161-slide]'));
        if (!slides.length) return;
        const center = track.scrollLeft + track.clientWidth / 2;
        let best = 0;
        let bestDist = Infinity;
        slides.forEach((slide, idx) => {
          const dist = Math.abs(slide.offsetLeft + slide.clientWidth / 2 - center);
          if (dist < bestDist) { bestDist = dist; best = idx; }
        });
        if (best !== activeIndex) {
          activeIndex = best;
          updateNav(root, total);
        }
      });
    }, { passive: true });

    track.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      activeIndex = clampIndex(activeIndex + (e.key === 'ArrowRight' ? 1 : -1), total);
      scrollToIndex(root, activeIndex, true);
      updateNav(root, total);
    });

    const go = dir => () => {
      activeIndex = clampIndex(activeIndex + dir, total);
      scrollToIndex(root, activeIndex, true);
      updateNav(root, total);
    };
    root.querySelector('[data-v161-prev]')?.addEventListener('click', go(-1));
    root.querySelector('[data-v161-next]')?.addEventListener('click', go(1));
    root.querySelectorAll('[data-v161-dot]').forEach(dot => {
      dot.addEventListener('click', () => {
        activeIndex = clampIndex(Number(dot.dataset.v161Dot), total);
        scrollToIndex(root, activeIndex, true);
        updateNav(root, total);
      });
    });

    /* Detalle: vuelve a la lista, expande esa nómina y la muestra.
       Editar/eliminar/cargar siguen viviendo en la lista de siempre. */
    root.querySelectorAll('[data-v161-detail]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.v161Detail;
        saveView('lista');
        decorate(true);
        const card = Array.from(body.querySelectorAll(':scope > .payslip-card'))
          .find(c => c.dataset.payslipCard === key);
        if (!card) return;
        if (card.classList.contains('is-collapsed')) {
          card.querySelector('[data-payslip-toggle]')?.click();
        }
        card.classList.add('v161-highlight');
        setTimeout(() => card.classList.remove('v161-highlight'), 1600);
        card.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      });
    });
  }

  function decorate(force = false) {
    const section = document.getElementById('tab-nominas');
    const collapse = section?.querySelector('#payslips-collapse');
    const body = collapse?.querySelector('.card-body');
    if (!body) return;
    const items = readItems(body);
    if (!items.length) return; /* sin nóminas: queda el estado vacío de siempre */

    const signature = signatureOf(items, view);
    let root = body.querySelector(':scope > .v161-root');
    if (root && !force && root.dataset.signature === signature) return;

    /* Nómina nueva cargada: el carrusel salta a la última. */
    if (lastCount > 0 && items.length > lastCount) activeIndex = 0;
    lastCount = items.length;
    activeIndex = clampIndex(activeIndex, items.length);
    if (!root) {
      root = document.createElement('div');
      root.className = 'v161-root';
      body.prepend(root);
    }
    root.dataset.signature = signature;
    root.innerHTML = toolbarHtml() + (view === 'carrusel' ? carouselHtml(items) : '');
    /* Una sola vista visible: el carrusel no repite lo que ya
       muestra la lista en el mismo lugar, y viceversa. */
    body.classList.toggle('v161-view-carrusel', view === 'carrusel');
    body.classList.toggle('v161-view-lista', view === 'lista');
    bind(root, body, items.length);
    if (view === 'carrusel') {
      updateNav(root, items.length);
      requestAnimationFrame(() => scrollToIndex(root, activeIndex, false));
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      decorate();
    });
  }

  function init() {
    const section = document.getElementById('tab-nominas');
    if (!section) return;
    new MutationObserver(schedule).observe(section, { childList: true, subtree: true });
    decorate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
