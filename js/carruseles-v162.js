/* v162: carrusel también para sueldos, presupuestos, ahorros y deudas,
   como el de nóminas v161.
   Vista optativa Carrusel|Lista en cada sección: la lista existente no
   se quita ni se modifica, y nunca se ven las dos a la vez (sin datos
   repetidos en el mismo lugar). Solo se lee lo ya renderizado en cada
   tarjeta/pastilla, así que no se tocan cálculos, datos ni
   sincronización. La preferencia de vista se guarda solo en este
   dispositivo, una por sección.
   - Sueldos: una tarjeta por sueldo guardado; «Ver este sueldo» lo pone
     en pantalla (mismo toque que su pastilla). El sueldo en pantalla no
     repite su neto, que ya se ve en la tarjeta principal de abajo.
   - Presupuestos: una tarjeta por mes; «Ver este presupuesto» lo pone
     en pantalla. El mes en pantalla no repite su total, que ya se ve
     en la fila de total y en la tabla.
   - Ahorros: una tarjeta por meta; el detalle vuelve a la lista.
   - Deudas: una tarjeta por deuda; el detalle vuelve a la lista. */
(() => {
  'use strict';

  const VIEWS = ['carrusel', 'lista'];
  const viewKey = id => `economia-carrusel-${id}-v162`;

  /* Sin preferencia guardada se muestra el carrusel (es lo que se
     pidió); la lista queda a un toque y la elección se recuerda. */
  function resolveView(stored) {
    return VIEWS.includes(stored) ? stored : 'carrusel';
  }
  function clampIndex(index, count) {
    if (!count || count < 1) return 0;
    return Math.max(0, Math.min(count - 1, Math.round(Number(index) || 0)));
  }
  /* «Total 1.200,00 € · Libre 300,00 €» -> { total, libre };
     «Total 1.200,00 € · Sin sueldo» -> { total, libre: 'Sin sueldo' }. */
  function parseBudgetMeta(meta) {
    const parts = String(meta || '').split('·').map(p => p.trim()).filter(Boolean);
    const total = (parts[0] || '').replace(/^Total\s+/i, '').trim();
    const second = parts[1] || '';
    const libre = /^Libre\s+/i.test(second) ? second.replace(/^Libre\s+/i, '').trim() : second;
    return { total, libre };
  }
  function signatureOf(items, view) {
    return view + '|' + items.map(it => [
      it.key, it.title, it.badges.join(','), it.mainLabel, it.main,
      it.stats.map(s => `${s.label}:${s.value}`).join(','),
      it.isCurrent ? '1' : '0', it.detailLabel
    ].join('~')).join('|');
  }
  /* Qué tarjeta mostrar tras un re-render: la que se estaba mirando si
     sigue existiendo; si apareció una nueva, esa; si no, la que está en
     pantalla en la sección (sueldo/mes activo) o la primera. */
  function resolveIndex(items, prevKeys, indexKey) {
    if (!items.length) return 0;
    if (prevKeys && prevKeys.length && items.length > prevKeys.length) {
      const fresh = items.findIndex(it => !prevKeys.includes(it.key));
      if (fresh >= 0) return fresh;
    }
    const kept = items.findIndex(it => it.key === indexKey);
    if (kept >= 0) return kept;
    const current = items.findIndex(it => it.isCurrent);
    return current >= 0 ? current : 0;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { resolveView, clampIndex, parseBudgetMeta, signatureOf, resolveIndex, viewKey };
  }
  if (typeof document === 'undefined') return;

  const escHtml = s => (typeof esc === 'function'
    ? esc(s)
    : String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const reducedMotion = () => {
    try { return typeof prefersReducedMotion === 'function' && prefersReducedMotion(); } catch (_) { return false; }
  };
  const text = (root, sel) => (root?.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
  /* Texto de un elemento sin el de un hijo (ej. nombre sin su insignia). */
  function textWithout(el, excludeSel) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll(excludeSel).forEach(n => n.remove());
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  /* ---------- Lectura de cada sección desde lo ya renderizado ---------- */

  function readSueldos(section) {
    const card = section.querySelector('.salary-profiles-card');
    const chips = card ? Array.from(card.querySelectorAll('.salary-profile-chip')) : [];
    if (!card || !chips.length) return null;
    const items = chips.map(chip => {
      const isCurrent = chip.classList.contains('active');
      const isPrimary = Boolean(chip.querySelector('.salary-profile-dot.is-primary'));
      const net = text(chip, '.salary-profile-net');
      const badges = [];
      if (isPrimary) badges.push('Actual');
      if (isCurrent) badges.push('En pantalla');
      return {
        key: chip.dataset.salProfileSwitch || '',
        title: text(chip, '.salary-profile-chip-copy > span') || 'Sueldo',
        badges,
        /* El sueldo en pantalla no repite su neto: ya está en la
           tarjeta principal de la pestaña. */
        mainLabel: isCurrent ? 'Estado' : 'Neto',
        main: isCurrent ? 'En pantalla' : (net || '—'),
        stats: [],
        isCurrent,
        detailLabel: isCurrent ? 'Ya estás viendo este sueldo' : 'Ver este sueldo',
        detailDisabled: isCurrent
      };
    });
    return { host: card, items, insertAfter: card.querySelector('.salary-profiles-top') };
  }

  function readPresupuestos(section) {
    const card = section.querySelector(':scope > .card');
    const strip = card?.querySelector('.budget-month-strip');
    const chips = strip ? Array.from(strip.querySelectorAll('.budget-month-chip')) : [];
    if (!card || !chips.length) return null; /* un solo mes: no hay tira ni carrusel */
    const items = chips.map(chip => {
      const isCurrent = chip.classList.contains('active');
      const meta = parseBudgetMeta(text(chip, '.budget-month-chip-meta'));
      return {
        key: chip.dataset.budgetMonthSelect || '',
        title: text(chip, '.budget-month-chip-name') || 'Mes',
        badges: isCurrent ? ['En pantalla'] : [],
        /* El mes en pantalla no repite su total: ya está en la fila
           de total del mes y en la tabla de abajo. */
        mainLabel: isCurrent ? 'Estado' : 'Total del mes',
        main: isCurrent ? 'En pantalla' : (meta.total || '—'),
        stats: !isCurrent && meta.libre
          ? [{ label: meta.libre === 'Sin sueldo' ? 'Sueldo' : 'Libre', value: meta.libre }]
          : [],
        isCurrent,
        detailLabel: isCurrent ? 'Ya estás viendo este presupuesto' : 'Ver este presupuesto',
        detailDisabled: isCurrent
      };
    });
    return { host: card, items, insertAfter: card.querySelector('.budget-toolbar-row') };
  }

  function readAhorros(section) {
    const inner = section.querySelector('.savings-group-card .accordion-inner');
    const list = inner?.querySelector('.savings-goals-list');
    const cards = list ? Array.from(list.querySelectorAll(':scope > .savings-goal-item')) : [];
    if (!inner || !list || !cards.length) return null;
    const items = cards.map(card => {
      const nameEl = card.querySelector('.savings-card-name');
      const badges = [];
      const topBadge = text(card, '.savings-top-monthly-badge');
      if (topBadge) badges.push(topBadge);
      const objetivo = text(card, '.savings-meta-footer:not(.savings-plan-row)');
      const stats = [];
      const pct = text(card, '.savings-progress-pct');
      if (pct) stats.push({ label: 'Progreso', value: pct });
      if (objetivo) {
        stats.push({
          label: 'Objetivo',
          value: objetivo.replace(/^Objetivo\s+/i, '').trim() || objetivo
        });
      }
      return {
        key: card.dataset.savId || '',
        title: textWithout(nameEl, '.savings-top-monthly-badge') || 'Meta',
        badges,
        mainLabel: text(card, '.savings-goal-remaining-label') || 'Ahorrado',
        main: text(card, '.savings-goal-cur-compact') || '—',
        stats,
        isCurrent: false,
        detailLabel: 'Ver detalle en la lista',
        detailDisabled: false
      };
    });
    return { host: inner, items, insertBefore: list };
  }

  function readDeudas(section) {
    const inner = section.querySelector('#debts-collapse .accordion-inner');
    const list = inner?.querySelector('.debt-flat-list');
    const cards = list ? Array.from(list.querySelectorAll('.debt-card')) : [];
    if (!inner || !list || !cards.length) return null;
    const items = cards.map(card => {
      const badges = [];
      const paid = text(card, '.debt-card-paid-badge');
      if (paid) badges.push(paid);
      const interest = text(card, '.debt-highest-interest-badge');
      if (interest) badges.push(interest);
      const stats = [];
      const pct = text(card, '.debt-head-paid-pct');
      if (pct) stats.push({ label: 'Pagado', value: pct.replace(/\s*pagado$/i, '').trim() || pct });
      const fin = text(card, '.debt-finish-date-pill');
      if (fin) {
        stats.push({
          label: 'Fin estimado',
          value: fin.replace(/^Fin estimado\s*·\s*/i, '').trim() || fin
        });
      }
      return {
        key: card.dataset.debtId || '',
        title: text(card, '.debt-name-text') || 'Deuda',
        badges,
        mainLabel: 'Pendiente',
        main: text(card, '.debt-balance-big') || '—',
        stats,
        isCurrent: false,
        detailLabel: 'Ver detalle en la lista',
        detailDisabled: false
      };
    });
    return { host: inner, items, insertBefore: list };
  }

  /* Qué hace el botón de cada tarjeta. Sueldos y presupuestos ponen ese
     elemento en pantalla con el mismo toque que su pastilla; ahorros y
     deudas vuelven a la lista, despliegan la tarjeta y la resaltan. */
  const SECTIONS = [
    {
      id: 'sueldos', tabId: 'tab-sueldo', noun: 'sueldo', nounPlural: 'Sueldos guardados',
      read: readSueldos,
      onDetail(section, key) {
        section.querySelector(`[data-sal-profile-switch="${CSS.escape(key)}"]`)?.click();
      }
    },
    {
      id: 'presupuestos', tabId: 'tab-presupuesto', noun: 'presupuesto', nounPlural: 'Presupuestos por mes',
      read: readPresupuestos,
      onDetail(section, key) {
        section.querySelector(`[data-budget-month-select="${CSS.escape(key)}"]`)?.click();
      }
    },
    {
      id: 'ahorros', tabId: 'tab-ahorros', noun: 'meta', nounPlural: 'Metas de ahorro',
      read: readAhorros, detailToList: true,
      findCard(section, key) {
        return Array.from(section.querySelectorAll('.savings-goal-item'))
          .find(c => c.dataset.savId === key) || null;
      },
      expand(card) {
        if (card.classList.contains('is-collapsed')) card.querySelector('[data-sav-toggle]')?.click();
      }
    },
    {
      id: 'deudas', tabId: 'tab-deudas', noun: 'deuda', nounPlural: 'Deudas',
      read: readDeudas, detailToList: true,
      findCard(section, key) {
        return Array.from(section.querySelectorAll('.debt-card'))
          .find(c => c.dataset.debtId === key) || null;
      },
      expand(card) {
        if (card.classList.contains('is-collapsed')) card.querySelector('[data-debt-toggle]')?.click();
      }
    }
  ];

  const state = new Map();
  function sectionState(def) {
    if (!state.has(def.id)) {
      let view = 'carrusel';
      try { view = resolveView(localStorage.getItem(viewKey(def.id))); } catch (_) {}
      state.set(def.id, { view, activeIndex: 0, indexKey: null, prevKeys: [], scheduled: false });
    }
    return state.get(def.id);
  }
  function saveView(def, st, next) {
    st.view = resolveView(next);
    try { localStorage.setItem(viewKey(def.id), st.view); } catch (_) {}
  }

  function slideHtml(def, it, idx, total) {
    const badges = it.badges.map(b =>
      `<span class="v162-slide-badge">${escHtml(b)}</span>`).join('');
    const stats = it.stats.length ? `
        <div class="v162-slide-stats">
          ${it.stats.map(s => `<div><span>${escHtml(s.label)}</span><strong class="tabular">${escHtml(s.value)}</strong></div>`).join('')}
        </div>` : '';
    return `
      <article class="v162-slide" role="group" aria-roledescription="diapositiva"
        aria-label="${escHtml(def.noun)} ${idx + 1} de ${total}: ${escHtml(it.title)}" data-v162-slide="${idx}">
        <div class="v162-slide-top">
          <strong class="v162-slide-title">${escHtml(it.title)}</strong>
          ${badges}
        </div>
        <div class="v162-slide-main-label">${escHtml(it.mainLabel)}</div>
        <div class="v162-slide-main tabular">${escHtml(it.main)}</div>
        ${stats}
        <button class="v162-slide-detail" type="button" data-v162-detail="${escHtml(it.key)}"${it.detailDisabled ? ' disabled' : ''}>
          ${escHtml(it.detailLabel)}
        </button>
      </article>`;
  }

  function carouselHtml(def, items) {
    const total = items.length;
    const dots = total > 1 && total <= 15
      ? `<div class="v162-dots" role="tablist" aria-label="Ir a un ${escHtml(def.noun)}">${items.map((it, idx) =>
          `<button class="v162-dot" type="button" data-v162-dot="${idx}" aria-label="${escHtml(it.title)}"></button>`).join('')}</div>`
      : '';
    const nav = total > 1 ? `
      <div class="v162-carousel-nav">
        <button class="v162-nav-btn" type="button" data-v162-prev aria-label="${escHtml(def.noun)} anterior">‹</button>
        <span class="v162-counter tabular" aria-live="polite"></span>
        <button class="v162-nav-btn" type="button" data-v162-next aria-label="${escHtml(def.noun)} siguiente">›</button>
      </div>
      ${dots}` : '';
    return `
      <div class="v162-carousel" role="region" aria-roledescription="carrusel" aria-label="${escHtml(def.nounPlural)}">
        <div class="v162-track" tabindex="0" aria-label="Deslizá para cambiar de ${escHtml(def.noun)}">
          ${items.map((it, idx) => slideHtml(def, it, idx, total)).join('')}
        </div>
        ${nav}
      </div>`;
  }

  function toolbarHtml(def, st) {
    return `
      <div class="v162-view-toggle" role="group" aria-label="Vista de ${escHtml(def.nounPlural.toLowerCase())}">
        <button type="button" data-v162-view="carrusel" aria-pressed="${st.view === 'carrusel'}">Carrusel</button>
        <button type="button" data-v162-view="lista" aria-pressed="${st.view === 'lista'}">Lista</button>
      </div>`;
  }

  function updateNav(root, st, total) {
    const counter = root.querySelector('.v162-counter');
    if (counter) counter.textContent = `${st.activeIndex + 1} de ${total}`;
    const prev = root.querySelector('[data-v162-prev]');
    const next = root.querySelector('[data-v162-next]');
    if (prev) prev.disabled = st.activeIndex <= 0;
    if (next) next.disabled = st.activeIndex >= total - 1;
    root.querySelectorAll('[data-v162-dot]').forEach((dot, idx) => {
      dot.classList.toggle('is-active', idx === st.activeIndex);
      dot.setAttribute('aria-current', idx === st.activeIndex ? 'true' : 'false');
    });
    root.querySelectorAll('[data-v162-slide]').forEach((slide, idx) => {
      slide.classList.toggle('is-active', idx === st.activeIndex);
    });
  }

  function scrollToIndex(root, idx, smooth) {
    const track = root.querySelector('.v162-track');
    const slide = root.querySelector(`[data-v162-slide="${idx}"]`);
    if (!track || !slide) return;
    const left = slide.offsetLeft - (track.clientWidth - slide.clientWidth) / 2;
    track.scrollTo({ left, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }

  function bind(def, st, section, root, items) {
    const total = items.length;
    root.querySelectorAll('[data-v162-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.v162View === st.view) return;
        saveView(def, st, btn.dataset.v162View);
        decorate(def, true);
      });
    });

    const track = root.querySelector('.v162-track');
    if (track) {
      let ticking = false;
      track.addEventListener('scroll', () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          const slides = Array.from(track.querySelectorAll('[data-v162-slide]'));
          if (!slides.length) return;
          const center = track.scrollLeft + track.clientWidth / 2;
          let best = 0;
          let bestDist = Infinity;
          slides.forEach((slide, idx) => {
            const dist = Math.abs(slide.offsetLeft + slide.clientWidth / 2 - center);
            if (dist < bestDist) { bestDist = dist; best = idx; }
          });
          if (best !== st.activeIndex) {
            st.activeIndex = best;
            st.indexKey = items[best]?.key ?? null;
            updateNav(root, st, total);
          }
        });
      }, { passive: true });

      track.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        st.activeIndex = clampIndex(st.activeIndex + (e.key === 'ArrowRight' ? 1 : -1), total);
        st.indexKey = items[st.activeIndex]?.key ?? null;
        scrollToIndex(root, st.activeIndex, true);
        updateNav(root, st, total);
      });

      const go = dir => () => {
        st.activeIndex = clampIndex(st.activeIndex + dir, total);
        st.indexKey = items[st.activeIndex]?.key ?? null;
        scrollToIndex(root, st.activeIndex, true);
        updateNav(root, st, total);
      };
      root.querySelector('[data-v162-prev]')?.addEventListener('click', go(-1));
      root.querySelector('[data-v162-next]')?.addEventListener('click', go(1));
      root.querySelectorAll('[data-v162-dot]').forEach(dot => {
        dot.addEventListener('click', () => {
          st.activeIndex = clampIndex(Number(dot.dataset.v162Dot), total);
          st.indexKey = items[st.activeIndex]?.key ?? null;
          scrollToIndex(root, st.activeIndex, true);
          updateNav(root, st, total);
        });
      });
    }

    root.querySelectorAll('[data-v162-detail]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.v162Detail;
        st.indexKey = key;
        if (!def.detailToList) {
          /* Poner ese sueldo/mes en pantalla; el carrusel se queda
             en esa tarjeta tras el re-render. */
          def.onDetail(section, key);
          return;
        }
        saveView(def, st, 'lista');
        decorate(def, true);
        const card = def.findCard(section, key);
        if (!card) return;
        def.expand(card);
        card.classList.add('v162-highlight');
        setTimeout(() => card.classList.remove('v162-highlight'), 1600);
        card.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      });
    });
  }

  function decorate(def, force = false) {
    const section = document.getElementById(def.tabId);
    if (!section) return;
    const st = sectionState(def);
    const found = def.read(section);
    if (!found || !found.items.length) {
      /* Sin elementos (o un solo mes en Presupuesto): queda el estado
         vacío / la vista de siempre, sin carrusel viejo dando vueltas. */
      section.querySelectorAll(`.v162-root[data-v162-section="${def.id}"]`).forEach(n => n.remove());
      section.querySelectorAll('.v162-view-carrusel, .v162-view-lista').forEach(n => {
        n.classList.remove('v162-view-carrusel', 'v162-view-lista');
      });
      st.prevKeys = [];
      st.indexKey = null;
      return;
    }
    const { host, items } = found;
    const signature = signatureOf(items, st.view);
    let root = host.querySelector(`:scope > .v162-root[data-v162-section="${def.id}"]`);
    if (root && !force && root.dataset.signature === signature) return;

    st.activeIndex = resolveIndex(items, st.prevKeys, st.indexKey);
    st.indexKey = items[st.activeIndex]?.key ?? null;
    st.prevKeys = items.map(it => it.key);

    if (!root) {
      root = document.createElement('div');
      root.className = 'v162-root';
      root.dataset.v162Section = def.id;
      if (found.insertBefore) found.insertBefore.before(root);
      else if (found.insertAfter) found.insertAfter.after(root);
      else host.prepend(root);
    }
    root.dataset.signature = signature;
    root.innerHTML = toolbarHtml(def, st) + (st.view === 'carrusel' ? carouselHtml(def, items) : '');
    /* Una sola vista visible: el carrusel no repite lo que ya muestra
       la lista en el mismo lugar, y viceversa. */
    host.classList.toggle('v162-view-carrusel', st.view === 'carrusel');
    host.classList.toggle('v162-view-lista', st.view === 'lista');
    bind(def, st, section, root, items);
    if (st.view === 'carrusel') {
      updateNav(root, st, items.length);
      requestAnimationFrame(() => scrollToIndex(root, st.activeIndex, false));
    }
  }

  function schedule(def) {
    const st = sectionState(def);
    if (st.scheduled) return;
    st.scheduled = true;
    requestAnimationFrame(() => {
      st.scheduled = false;
      decorate(def);
    });
  }

  function init() {
    SECTIONS.forEach(def => {
      const section = document.getElementById(def.tabId);
      if (!section) return;
      new MutationObserver(() => schedule(def)).observe(section, { childList: true, subtree: true });
      decorate(def);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
