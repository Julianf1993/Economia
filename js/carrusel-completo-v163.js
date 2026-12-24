/* v163: carrusel COMPLETO (reemplaza las tarjetitas resumen de v162).
   - Sueldo: se ve el sueldo entero con todos sus datos y deslizar en
     horizontal pasa al sueldo anterior/siguiente (mismo cambio que
     tocar su pastilla, con su animación de deslizamiento).
   - Presupuesto: se ve el presupuesto entero del mes y deslizar pasa
     de un mes a otro (mismo cambio que tocar la pastilla del mes).
   - Ahorros y Deudas: una tarjeta completa por vez (la de siempre,
     desplegada), con flechas/puntos y deslizar; «Todas» vuelve a la
     lista completa. En Deudas el deslizar sobre la tarjeta sigue
     siendo editar/eliminar, así que ahí el gesto va sobre la barra
     del carrusel y las flechas.
   Solo se lee lo ya renderizado y se reutilizan los toques existentes:
   no se tocan cálculos, datos ni sincronización. */
(() => {
  'use strict';

  /* ---------- Lógica pura (probable en Node) ---------- */
  function clampIndex(index, count) {
    if (!count || count < 1) return 0;
    return Math.max(0, Math.min(count - 1, Math.round(Number(index) || 0)));
  }
  /* Dirección del cambio al soltar: 1 siguiente, -1 anterior, 0 nada.
     Exige recorrido claro o gesto rápido, y que mande lo horizontal
     (el scroll vertical y el arrastre vertical nunca llegan acá). */
  function swipeDirection(dx, dy, elapsedMs) {
    const ax = Math.abs(Number(dx) || 0);
    const ay = Math.abs(Number(dy) || 0);
    if (ax < 28 || ax <= ay * 1.35) return 0;
    const velocity = ax / Math.max(1, Number(elapsedMs) || 1);
    if (ax >= 58 || velocity >= 0.42) return dx < 0 ? 1 : -1;
    return 0;
  }
  /* Cuánto sigue el contenido al dedo, con resistencia en los bordes. */
  function dragOffset(dx, atStart, atEnd) {
    const raw = Number(dx) || 0;
    const resisted = (raw > 0 && atStart) || (raw < 0 && atEnd);
    const scaled = resisted ? raw * 0.28 : raw * 0.55;
    return Math.max(-72, Math.min(72, Math.round(scaled)));
  }
  function resolveSelectedIndex(keys, selectedKey) {
    const idx = (keys || []).indexOf(selectedKey);
    return idx >= 0 ? idx : 0;
  }
  function resolveCardsView(stored, legacyStored) {
    if (stored === 'todas' || stored === 'carrusel') return stored;
    if (legacyStored === 'lista') return 'todas';
    return 'carrusel';
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { clampIndex, swipeDirection, dragOffset, resolveSelectedIndex, resolveCardsView };
  }
  if (typeof document === 'undefined') return;

  const escHtml = s => (typeof esc === 'function'
    ? esc(s)
    : String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])));
  const reducedMotion = () => {
    try { return typeof prefersReducedMotion === 'function' && prefersReducedMotion(); } catch (_) { return false; }
  };
  const text = (root, sel) => (root?.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
  function textWithout(el, excludeSel) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone.querySelectorAll(excludeSel).forEach(n => n.remove());
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }
  const appBlocked = () => document.body.classList.contains('app-gated')
    || document.body.classList.contains('app-lock-active')
    || document.body.classList.contains('v155-focus')
    || !!document.getElementById('v117-assistant-overlay')
    || !!document.getElementById('v116-search-overlay')
    || (document.getElementById('modal-root')?.children.length > 0);

  /* ---------- Lectura de cada sección desde lo ya renderizado ---------- */
  function readSueldos(section) {
    const card = section.querySelector('.salary-profiles-card');
    const chips = card ? Array.from(card.querySelectorAll('.salary-profile-chip')) : [];
    if (!card || chips.length < 2) return null;
    const items = chips.map(chip => ({
      key: chip.dataset.salProfileSwitch || '',
      title: text(chip, '.salary-profile-chip-copy > span') || 'Sueldo'
    }));
    return {
      items,
      activeIndex: Math.max(0, chips.findIndex(c => c.classList.contains('active'))),
      host: section,
      insertAfter: card,
      go(index) { chips[clampIndex(index, chips.length)]?.click(); }
    };
  }

  function readPresupuestos(section) {
    const card = section.querySelector(':scope > .card');
    const strip = card?.querySelector('.budget-month-strip');
    const chips = strip ? Array.from(strip.querySelectorAll('.budget-month-chip')) : [];
    if (!card || chips.length < 2) return null;
    const items = chips.map(chip => ({
      key: chip.dataset.budgetMonthSelect || '',
      title: text(chip, '.budget-month-chip-name') || 'Mes'
    }));
    return {
      items,
      activeIndex: Math.max(0, chips.findIndex(c => c.classList.contains('active'))),
      host: card,
      insertAfter: card.querySelector('.budget-toolbar-row'),
      go(index) { chips[clampIndex(index, chips.length)]?.click(); }
    };
  }

  function readAhorros(section) {
    const groupCard = section.querySelector('.savings-group-card');
    const list = groupCard?.querySelector('.savings-goals-list');
    const cards = list ? Array.from(list.querySelectorAll(':scope > .savings-goal-item')) : [];
    if (!groupCard || !list || cards.length < 2) return null;
    const items = cards.map(card => ({
      key: card.dataset.savId || '',
      title: textWithout(card.querySelector('.savings-card-name'), '.savings-top-monthly-badge') || 'Meta',
      el: card
    }));
    return {
      items,
      context: section.querySelector('.savings-filter-pill.active')?.dataset.savFilter || '',
      host: groupCard,
      insertAfter: groupCard.querySelector(':scope > .card-header'),
      groupBody: groupCard.querySelector('#savings-group-collapse'),
      groupToggle: groupCard.querySelector('#toggle-savings-group'),
      expandEl: card => {
        if (card.classList.contains('is-collapsed')) card.querySelector('[data-sav-toggle]')?.click();
      }
    };
  }

  function readDeudas(section) {
    const collapse = section.querySelector('#debts-collapse');
    const list = collapse?.querySelector('.debt-flat-list');
    const shells = list ? Array.from(list.querySelectorAll(':scope > .swipe-card-shell')) : [];
    if (!collapse || !list || shells.length < 2) return null;
    const items = shells.map(shell => {
      const card = shell.querySelector('.debt-card');
      return {
        key: shell.dataset.debtId || card?.dataset.debtId || '',
        title: text(card, '.debt-name-text') || 'Deuda',
        el: shell,
        card
      };
    });
    return {
      items,
      context: section.querySelector('[data-debt-sort].active')?.dataset.debtSort || '',
      host: collapse.closest('.card') || collapse.parentElement,
      insertBefore: collapse,
      groupBody: collapse,
      groupToggle: section.querySelector('#toggle-debts-chevron'),
      expandEl: shell => {
        const card = shell.querySelector('.debt-card');
        if (card?.classList.contains('is-collapsed')) card.querySelector('[data-debt-toggle]')?.click();
      }
    };
  }

  const SECTIONS = [
    {
      id: 'sueldos', tabId: 'tab-sueldo', kind: 'full',
      noun: 'sueldo', label: 'Sueldos', hint: 'Deslizá para pasar de sueldo',
      read: readSueldos
    },
    {
      id: 'presupuestos', tabId: 'tab-presupuesto', kind: 'full',
      noun: 'mes', label: 'Presupuestos por mes', hint: 'Deslizá para pasar de mes',
      read: readPresupuestos
    },
    {
      id: 'ahorros', tabId: 'tab-ahorros', kind: 'cards', swipeOnCard: true,
      noun: 'meta', label: 'Metas de ahorro', hint: 'Deslizá la meta para pasar a otra',
      read: readAhorros
    },
    {
      id: 'deudas', tabId: 'tab-deudas', kind: 'cards', swipeOnCard: false,
      noun: 'deuda', label: 'Deudas', hint: 'Deslizá acá o usá las flechas',
      read: readDeudas
    }
  ];

  const state = new Map();
  function sectionState(def) {
    if (!state.has(def.id)) {
      let view = 'carrusel';
      let selectedKey = null;
      try {
        view = resolveCardsView(
          localStorage.getItem(`economia-carrusel-completo-${def.id}-v163-view`),
          localStorage.getItem(`economia-carrusel-${def.id}-v162`)
        );
        selectedKey = localStorage.getItem(`economia-carrusel-completo-${def.id}-v163-selected`);
      } catch (_) {}
      state.set(def.id, {
        view, selectedKey, scheduled: false,
        autoExpandedKey: null, autoOpenedGroup: false, suppressClickUntil: 0,
        prevKeys: [], prevContext: null
      });
    }
    return state.get(def.id);
  }
  function saveCardsState(def, st) {
    try {
      localStorage.setItem(`economia-carrusel-completo-${def.id}-v163-view`, st.view);
      if (st.selectedKey) {
        localStorage.setItem(`economia-carrusel-completo-${def.id}-v163-selected`, st.selectedKey);
      }
    } catch (_) {}
  }

  function activeIndexOf(def, st, found) {
    if (def.kind === 'full') return clampIndex(found.activeIndex, found.items.length);
    return resolveSelectedIndex(found.items.map(it => it.key), st.selectedKey);
  }

  function openGroupIfNeeded(found) {
    if (found.groupBody?.classList.contains('is-collapsed')) found.groupToggle?.click();
  }

  /* En Ahorros/Deudas se muestra la tarjeta completa elegida y se
     ocultan las demás solo en modo carrusel; «Todas» las devuelve. */
  function applyCardsVisibility(def, st, found, activeIndex) {
    if (def.kind !== 'cards') return;
    const carousel = st.view === 'carrusel';
    found.items.forEach((it, idx) => {
      const hide = carousel && idx !== activeIndex;
      if (it.el.classList.contains('v163-card-hidden') !== hide) {
        it.el.classList.toggle('v163-card-hidden', hide);
      }
      const ariaHidden = hide ? 'true' : 'false';
      if (it.el.getAttribute('aria-hidden') !== ariaHidden) {
        it.el.setAttribute('aria-hidden', ariaHidden);
      }
      if ('inert' in it.el && it.el.inert !== hide) it.el.inert = hide;
    });
    if (carousel) {
      const current = found.items[activeIndex];
      if (current && st.autoExpandedKey !== current.key) {
        st.autoExpandedKey = current.key;
        found.expandEl(current.el);
      }
    }
  }

  function clearCardsVisibility(section) {
    section.querySelectorAll('.v163-card-hidden').forEach(el => {
      el.classList.remove('v163-card-hidden');
      el.removeAttribute('aria-hidden');
      if ('inert' in el) el.inert = false;
    });
  }

  function navHtml(def, st, found, activeIndex) {
    const total = found.items.length;
    const dots = total <= 15
      ? `<div class="v163-dots" role="tablist" aria-label="Ir a un ${escHtml(def.noun)}">${found.items.map((it, idx) =>
          `<button class="v163-dot${idx === activeIndex ? ' is-active' : ''}" type="button" data-v163-dot="${idx}" aria-label="${escHtml(it.title)}" aria-current="${idx === activeIndex ? 'true' : 'false'}"></button>`).join('')}</div>`
      : '';
    const toggle = def.kind === 'cards' ? `
      <div class="v163-view-toggle" role="group" aria-label="Vista de ${escHtml(def.label.toLowerCase())}">
        <button type="button" data-v163-view="carrusel" aria-pressed="${st.view === 'carrusel'}">Carrusel</button>
        <button type="button" data-v163-view="todas" aria-pressed="${st.view === 'todas'}">Todas</button>
      </div>` : '';
    return `
      ${toggle}
      <div class="v163-nav" role="region" aria-roledescription="carrusel" aria-label="${escHtml(def.label)}">
        <button class="v163-nav-btn" type="button" data-v163-prev aria-label="${escHtml(def.noun)} anterior"${activeIndex <= 0 ? ' disabled' : ''}>‹</button>
        <div class="v163-nav-center">
          <span class="v163-counter tabular" aria-live="polite">${activeIndex + 1} de ${total}</span>
          ${dots}
          <span class="v163-hint">${escHtml(def.hint)}</span>
        </div>
        <button class="v163-nav-btn" type="button" data-v163-next aria-label="${escHtml(def.noun)} siguiente"${activeIndex >= total - 1 ? ' disabled' : ''}>›</button>
      </div>`;
  }

  function goTo(def, st, section, index, animateDir = 0) {
    const found = def.read(section);
    if (!found) return;
    const target = clampIndex(index, found.items.length);
    const current = activeIndexOf(def, st, found);
    if (target === current && def.kind === 'full') return;
    if (def.kind === 'full') {
      /* El clic en la pastilla re-renderiza la pestaña entera con el
         sueldo/mes nuevo y su animación de deslizamiento. */
      found.go(target);
      return;
    }
    st.view = 'carrusel';
    st.selectedKey = found.items[target].key;
    st.autoExpandedKey = null;
    saveCardsState(def, st);
    openGroupIfNeeded(found);
    decorate(def, true);
    const el = found.items[target]?.el;
    if (el && animateDir && !reducedMotion()) {
      el.classList.remove('v163-card-in-left', 'v163-card-in-right');
      void el.offsetWidth;
      el.classList.add(animateDir < 0 ? 'v163-card-in-left' : 'v163-card-in-right');
      setTimeout(() => el.classList.remove('v163-card-in-left', 'v163-card-in-right'), 340);
    }
  }

  function bindNav(def, st, section, root, found, activeIndex) {
    root.querySelector('[data-v163-prev]')?.addEventListener('click', () =>
      goTo(def, st, section, activeIndexOf(def, st, def.read(section) || found) - 1, -1));
    root.querySelector('[data-v163-next]')?.addEventListener('click', () =>
      goTo(def, st, section, activeIndexOf(def, st, def.read(section) || found) + 1, 1));
    root.querySelectorAll('[data-v163-dot]').forEach(dot => {
      dot.addEventListener('click', () => {
        const target = Number(dot.dataset.v163Dot);
        const current = activeIndexOf(def, st, def.read(section) || found);
        goTo(def, st, section, target, target < current ? -1 : 1);
      });
    });
    root.querySelectorAll('[data-v163-view]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.v163View === st.view) return;
        st.view = btn.dataset.v163View;
        if (st.view === 'carrusel') st.autoExpandedKey = null;
        saveCardsState(def, st);
        openGroupIfNeeded(def.read(section) || found);
        decorate(def, true);
      });
    });
  }

  function decorate(def, force = false) {
    const section = document.getElementById(def.tabId);
    if (!section) return;
    const st = sectionState(def);
    /* Fuera el carrusel de tarjetitas de v162 si quedara en el DOM. */
    section.querySelectorAll('.v162-root').forEach(n => n.remove());
    section.querySelectorAll('.v162-view-carrusel, .v162-view-lista').forEach(n =>
      n.classList.remove('v162-view-carrusel', 'v162-view-lista'));

    const found = def.read(section);
    if (!found || found.items.length < 2) {
      section.querySelectorAll(`.v163-root[data-v163-section="${def.id}"]`).forEach(n => n.remove());
      clearCardsVisibility(section);
      return;
    }
    if (def.kind === 'cards') {
      const keys = found.items.map(it => it.key);
      if (st.prevKeys.length && st.prevContext === (found.context || '')) {
        const fresh = keys.filter(k => !st.prevKeys.includes(k));
        if (fresh.length) {
          st.selectedKey = fresh[0];
          st.autoExpandedKey = null;
        }
      }
      st.prevKeys = keys;
      st.prevContext = found.context || '';
      const idx = activeIndexOf(def, st, found);
      if (st.selectedKey !== found.items[idx].key) {
        st.selectedKey = found.items[idx].key;
        saveCardsState(def, st);
      }
      /* «Mis metas»/«Deudas» vienen cerradas por defecto: sin abrir el
         grupo, el carrusel quedaría escondido (así fallaba en v162).
         Se abre una vez por sesión; si Julian lo cierra, se respeta y
         la barra del carrusel queda visible para volver a abrirlo. */
      if (!st.autoOpenedGroup && st.view === 'carrusel') {
        st.autoOpenedGroup = true;
        openGroupIfNeeded(found);
      }
    }
    const activeIndex = activeIndexOf(def, st, found);
    applyCardsVisibility(def, st, found, activeIndex);

    const signature = [
      st.view, activeIndex,
      found.items.map(it => `${it.key}~${it.title}`).join('|')
    ].join('::');
    let root = found.host.querySelector(`:scope > .v163-root[data-v163-section="${def.id}"]`)
      || section.querySelector(`.v163-root[data-v163-section="${def.id}"]`);
    if (root && !force && root.dataset.signature === signature && root.isConnected) return;
    if (!root || !root.isConnected) {
      root = document.createElement('div');
      root.className = 'v163-root';
      root.dataset.v163Section = def.id;
      if (found.insertBefore) found.insertBefore.before(root);
      else if (found.insertAfter) found.insertAfter.after(root);
      else found.host.prepend(root);
    }
    root.dataset.signature = signature;
    root.innerHTML = navHtml(def, st, found, activeIndex);
    bindNav(def, st, section, root, found, activeIndex);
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

  /* ---------- Gesto: deslizar para pasar al anterior/siguiente ---------- */
  const SWIPE_IGNORE = 'input, textarea, select, [contenteditable="true"], [type="range"], '
    + '.cat-drag-handle, [draggable="true"], .overflow-menu-wrap, .overflow-menu-popover, '
    + '.budget-options-popover, .salary-profiles-chips, .budget-month-strip, '
    + '.savings-card-actions, .savings-btn-row, .row-action-btns, .subdebt-item, '
    + '.v163-nav-btn, .v163-dot, .v163-view-toggle, .fab-root, .assistant-floating-btn, canvas';

  function startsInHorizontalScroller(def, section, target) {
    let el = target instanceof Element ? target : null;
    while (el && el !== section) {
      if (el.scrollWidth > el.clientWidth + 8) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') {
          /* La tabla de Presupuesto en modo un mes entra entera: ahí
             deslizar cambia de mes. En modo «todos» la tabla sí se
             desplaza en horizontal y el gesto la respeta. */
          const isFocusTable = def.id === 'presupuestos'
            && el.classList.contains('table-scroll')
            && section.querySelector('.budget-table.is-focus');
          if (!isFocusTable) return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  function swipeTargetEligible(def, st, section, target) {
    if (!(target instanceof Element)) return false;
    if (target.closest(SWIPE_IGNORE)) return false;
    if (startsInHorizontalScroller(def, section, target)) return false;
    if (def.kind === 'full') return true;
    if (st.view !== 'carrusel') return false;
    if (target.closest('.v163-root')) return true;
    /* Ahorros: deslizar sobre la meta completa. Deudas no: ahí el
       deslizar sobre la tarjeta es editar/eliminar. */
    return Boolean(def.swipeOnCard && target.closest('.savings-goal-item:not(.v163-card-hidden)'));
  }

  function dragSurface(def, section, target) {
    if (def.kind === 'full') return section;
    return target.closest('.savings-goal-item') || section.querySelector('.v163-root');
  }

  function bindSwipe(def, section) {
    if (section.dataset.v163Swipe) return;
    section.dataset.v163Swipe = '1';
    const st = sectionState(def);
    let gesture = null;

    section.addEventListener('click', e => {
      /* Solo clics reales del dedo: el clic programático en la
         pastilla del sueldo/mes (o en el toggle de la tarjeta) es
         justamente el que hace el cambio de carrusel. */
      if (!e.isTrusted) return;
      if (Date.now() < st.suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    section.addEventListener('touchstart', e => {
      gesture = null;
      if (appBlocked() || !e.touches || e.touches.length !== 1) return;
      const found = def.read(section);
      if (!found || found.items.length < 2) return;
      const t = e.touches[0];
      /* Bordes: gesto de «atrás» del sistema, no competir. */
      if (t.clientX < 20 || t.clientX > window.innerWidth - 20) return;
      if (!swipeTargetEligible(def, st, section, e.target)) return;
      gesture = {
        x: t.clientX, y: t.clientY, at: Date.now(), locked: false,
        target: e.target, surface: dragSurface(def, section, e.target)
      };
    }, { passive: true });

    section.addEventListener('touchmove', e => {
      if (!gesture || !e.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - gesture.x;
      const dy = e.touches[0].clientY - gesture.y;
      if (!gesture.locked) {
        /* Vertical manda: es scroll o arrastre, se suelta el gesto. */
        if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) { gesture = null; return; }
        if (Math.abs(dx) > 16 && Math.abs(dx) > Math.abs(dy) * 1.5) gesture.locked = true;
        else return;
      }
      /* Ya es deslizar de carrusel: que no lo tome el gesto de
         pestañas de v156 ni el scroll vertical. Los manejadores de
         la tarjeta (pulsación larga) ya recibieron el movimiento y
         cancelan su temporizador al ver el desplazamiento horizontal. */
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (gesture.surface && !reducedMotion()) {
        const found = def.read(section);
        const idx = found ? activeIndexOf(def, st, found) : 0;
        const total = found ? found.items.length : 1;
        const offset = dragOffset(dx, idx <= 0, idx >= total - 1);
        gesture.surface.style.transition = 'none';
        gesture.surface.style.transform = `translate3d(${offset}px, 0, 0)`;
        gesture.surface.classList.add('v163-dragging');
      }
    }, { passive: false });

    const finish = e => {
      if (!gesture) return;
      const g = gesture;
      gesture = null;
      if (g.surface) {
        g.surface.classList.remove('v163-dragging');
        g.surface.style.transition = reducedMotion() ? '' : 'transform .22s cubic-bezier(.22,1,.36,1)';
        g.surface.style.transform = '';
        setTimeout(() => { if (g.surface) g.surface.style.transition = ''; }, 240);
      }
      if (!g.locked) return;
      e.stopPropagation();
      const t = e.changedTouches?.[0];
      if (!t) return;
      if (Math.abs(t.clientX - g.x) > 28) st.suppressClickUntil = Date.now() + 380;
      const dir = swipeDirection(t.clientX - g.x, t.clientY - g.y, Date.now() - g.at);
      if (!dir) return;
      const found = def.read(section);
      if (!found) return;
      const current = activeIndexOf(def, st, found);
      const target = current + dir;
      if (target < 0 || target >= found.items.length) return;
      try { navigator.vibrate?.(10); } catch (_) {}
      goTo(def, st, section, target, dir);
    };
    section.addEventListener('touchend', finish, { passive: true });
    section.addEventListener('touchcancel', finish, { passive: true });
  }

  function init() {
    SECTIONS.forEach(def => {
      const section = document.getElementById(def.tabId);
      if (!section) return;
      bindSwipe(def, section);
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
