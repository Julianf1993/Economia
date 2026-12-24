/* v165: carrusel moderno (base v164 efecto carrusel; v163 carrusel
   COMPLETO; reemplaza las tarjetitas resumen de v162).
   - Sueldo: se ve el sueldo entero con todos sus datos y deslizar en
     horizontal pasa al sueldo anterior/siguiente (mismo cambio que
     tocar su pastilla).
   - Presupuesto: se ve el presupuesto entero del mes y deslizar pasa
     de un mes a otro (mismo cambio que tocar la pastilla del mes).
   - Ahorros y Deudas: una tarjeta completa por vez (la de siempre,
     desplegada), con flechas/puntos y deslizar; «Todas» vuelve a la
     lista completa. En Deudas el deslizar sobre la tarjeta sigue
     siendo editar/eliminar, así que ahí el gesto va sobre la barra
     del carrusel y las flechas.
   - Deslizar también pasa de pestaña a pestaña (en el borde del
     carrusel interno, seguir deslizando cambia de pestaña).
   Transiciones v165: física spring real (integración con subpasos,
   velocidad del dedo conservada al soltar), seguimiento suavizado
   durante el arrastre, profundidad 3D leve (rotateY + perspectiva),
   desenfoque y escala de la que sale, sombra dinámica, velo de
   profundidad, parallax del contenido que asoma y snap elástico
   con leve sobrepaso. Sin transiciones CSS de duración fija en el
   gesto: todo sale del mismo resorte, así no hay tirones ni cortes
   entre la que sale, la que asoma y la pantalla real que entra.
   Respeta prefers-reduced-motion (cambio directo, sin efecto).
   Solo se lee lo ya renderizado y se reutilizan los toques existentes:
   no se tocan cálculos, datos ni sincronización. */
(() => {
  'use strict';

  /* ---------- Lógica pura (probable en Node) ---------- */
  function clampIndex(index, count) {
    if (!count || count < 1) return 0;
    return Math.max(0, Math.min(count - 1, Math.round(Number(index) || 0)));
  }
  const clampNum = (v, min, max) => Math.max(min, Math.min(max, Number(v) || 0));

  /* Dirección del cambio al soltar: 1 siguiente, -1 anterior, 0 nada.
     Como en iOS: se proyecta dónde terminaría el gesto con su
     velocidad (px/s) y se decide por esa proyección, no solo por la
     distancia. Un flick corto cambia; arrastrar lejos y volver con
     velocidad contraria cancela. Lo vertical nunca llega acá. */
  function swipeDirection(dx, dy, elapsedMs, width, velocityX) {
    const x = Number(dx) || 0;
    const ax = Math.abs(x);
    const ay = Math.abs(Number(dy) || 0);
    if (ax < 24 || ax <= ay * 1.2) return 0;
    const w = Math.max(240, Number(width) || 360);
    const v = Number.isFinite(Number(velocityX))
      ? Number(velocityX)
      : (x / Math.max(1, Number(elapsedMs) || 1)) * 1000;
    const projected = x + clampNum(v, -2600, 2600) * 0.22;
    const threshold = Math.min(72, Math.max(46, w * 0.17));
    if (Math.abs(projected) >= threshold && Math.sign(projected) === Math.sign(x)) {
      return x < 0 ? 1 : -1;
    }
    /* Arrastró más de media pantalla aunque suelte frenando: cambia. */
    if (ax >= w * 0.5) return x < 0 ? 1 : -1;
    return 0;
  }
  /* Resistencia de goma en el borde total (fórmula tipo iOS): sigue
     al dedo cada vez menos, sin pasar de ~96px. */
  function rubberBand(dx, width) {
    const raw = Number(dx) || 0;
    const d = Math.min(130, Math.max(96, (Number(width) || 360) * 0.36));
    const c = 0.55;
    return (raw * d * c) / (d + c * Math.abs(raw));
  }
  function dragOffset(dx, atStart, atEnd, width) {
    const raw = Number(dx) || 0;
    if ((raw > 0 && atStart) || (raw < 0 && atEnd)) return rubberBand(raw, width);
    return raw * 0.96;
  }

  /* ---------- Física spring ----------
     Resorte amortiguado integrado con Euler semi-implícito y
     subpasos a 240 Hz: estable con cualquier dt y sin depender de
     curvas CSS. zeta < 1 = leve sobrepaso elástico al encajar. */
  const SPRINGS = {
    /* Seguimiento del dedo: rígido y casi crítico, suaviza el
       muestreo del touch sin sentirse atrasado. */
    follow: { stiffness: 420, damping: 40 },
    /* Snap de compromiso: elástico, con la velocidad del dedo. */
    commit: { stiffness: 165, damping: 17.5 },
    /* Vuelta al cancelar: elástico suave, sobrepasa apenas el 0. */
    cancel: { stiffness: 190, damping: 18 },
    /* Entrada de la pantalla real: continúa el mismo movimiento. */
    enter: { stiffness: 210, damping: 19.5 }
  };
  function springStep(state, target, dtSeconds, params) {
    const k = params?.stiffness || 180;
    const c = params?.damping || 22;
    let remaining = clampNum(dtSeconds, 0, 0.05);
    const h = 1 / 240;
    while (remaining > 0) {
      const step = Math.min(h, remaining);
      const accel = -k * (state.x - target) - c * state.v;
      state.v += accel * step;
      state.x += state.v * step;
      remaining -= step;
    }
    return state;
  }
  function springSettled(state, target) {
    return Math.abs(state.x - target) < 0.6 && Math.abs(state.v) < 14;
  }
  /* Velocidad del dedo (px/s) desde las últimas muestras (~90 ms). */
  function gestureVelocity(samples, now) {
    const list = (samples || []).filter(s => now - s.t <= 110);
    if (list.length < 2) return 0;
    const first = list[0];
    const last = list[list.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt < 0.016) return 0;
    return clampNum((last.x - first.x) / dt, -2800, 2800);
  }

  /* ---------- Pintado según progreso (puro, probable) ----------
     offset: px que se desplazó la que sale (con signo). dir: 1 si va
     a la siguiente (la nueva entra por la derecha), -1 al revés. */
  function carouselPaint(offset, width, dir) {
    const w = Math.max(240, Number(width) || 360);
    const d = dir < 0 ? -1 : 1;
    const progress = clampNum(Math.abs(offset) / w, 0, 1);
    /* Suavizado del progreso para escala/opacidad: arranca y termina
       sin quiebres aunque el desplazamiento sea lineal. */
    const eased = progress * progress * (3 - 2 * progress);
    return {
      progress,
      current: {
        scale: 1 - eased * 0.055,
        rotateY: clampNum((-offset / w) * 9, -9, 9),
        opacity: 1 - eased * 0.3,
        blur: eased * 2.4,
        saturate: 1 - eased * 0.14,
        brightness: 1 - eased * 0.07,
        shadowAlpha: 0.1 + eased * 0.16,
        shadowBlur: 22 + eased * 34,
        shadowX: -d * eased * 26
      },
      peek: {
        x: d * w + offset,
        scale: 0.92 + eased * 0.08,
        rotateY: -d * (1 - eased) * 11,
        opacity: 0.3 + eased * 0.7,
        blur: (1 - eased) * 3,
        translateY: (1 - eased) * 14,
        innerX: d * (1 - eased) * -22,
        shadowAlpha: 0.12 + eased * 0.2,
        shadowBlur: 26 + eased * 40,
        shadowX: d * (1 - eased) * 30
      },
      scrim: eased * 0.2
    };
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
    module.exports = {
      clampIndex, swipeDirection, dragOffset, rubberBand,
      resolveSelectedIndex, resolveCardsView,
      SPRINGS, springStep, springSettled, gestureVelocity, carouselPaint
    };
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

  /* Cambio real sin animación (lo usa el snap al encajar y el modo
     reducir movimiento). */
  function rawGoTo(def, st, section, index) {
    const found = def.read(section);
    if (!found) return;
    const target = clampIndex(index, found.items.length);
    if (def.kind === 'full') {
      /* El clic en la pastilla re-renderiza la pestaña entera con el
         sueldo/mes nuevo. */
      found.go(target);
      return;
    }
    st.view = 'carrusel';
    st.selectedKey = found.items[target].key;
    st.autoExpandedKey = null;
    saveCardsState(def, st);
    openGroupIfNeeded(found);
    decorate(def, true);
  }

  function goTo(def, st, section, index, animateDir = 0) {
    const found = def.read(section);
    if (!found) return;
    const target = clampIndex(index, found.items.length);
    const current = activeIndexOf(def, st, found);
    if (target === current) return;
    const dir = animateDir || (target > current ? 1 : -1);
    /* Flechas y puntos animan con el mismo spring que el gesto
       (salvo reducir movimiento o vista «Todas», donde hay varias
       tarjetas en pantalla y el cambio es directo). */
    if (!reducedMotion() && (def.kind === 'full' || st.view === 'carrusel')) {
      const ctx = makeContext(def, st, section, found, current);
      const neighbour = {
        type: 'internal', index: target,
        kicker: dir > 0 ? `Siguiente ${def.noun}` : `${def.noun[0].toUpperCase()}${def.noun.slice(1)} anterior`,
        title: found.items[target].title
      };
      animateCommit(ctx, dir, neighbour, -dir * 1050);
      return;
    }
    rawGoTo(def, st, section, target);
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

  /* ---------- Gesto v165: spring moderno ----------
     La superficie sigue al dedo suavizada por un resorte, la
     siguiente asoma con profundidad 3D (rotateY, escala, desenfoque
     que se aclara, sombra y parallax interno) y al soltar el mismo
     resorte —con la velocidad del dedo— encaja con snap elástico o
     vuelve. Al encajar, la pantalla real entra continuando ese
     movimiento (misma posición y velocidad), sin corte. En los
     bordes del carrusel interno seguir deslizando pasa a la pestaña
     vecina con el mismo efecto, y en el resto de pestañas deslizar
     pasa de pestaña. Flechas y puntos usan el mismo resorte. */
  const SWIPE_IGNORE = 'input, textarea, select, [contenteditable="true"], [type="range"], '
    + '.cat-drag-handle, [draggable="true"], .overflow-menu-wrap, .overflow-menu-popover, '
    + '.budget-options-popover, .salary-profiles-chips, .budget-month-strip, '
    + '.budget-cat-swipe-wrap, .savings-card-actions, .savings-btn-row, .row-action-btns, '
    + '.subdebt-item, .v163-nav-btn, .v163-dot, .v163-view-toggle, '
    + '.fab-root, .assistant-floating-btn, .main-tabs, canvas';

  const TAB_SECTION_IDS = {
    RESUMEN: 'tab-resumen', SUELDO: 'tab-sueldo', PRESUPUESTO: 'tab-presupuesto',
    AHORROS: 'tab-ahorros', DEUDAS: 'tab-deudas', NOMINAS: 'tab-nominas',
    SIMULADOR: 'tab-simulador', CALENDARIO: 'tab-calendario'
  };
  let suppressClickUntil = 0;
  let carouselAnimating = false;
  let activeCtx = null;

  function neighbourTab(dir) {
    try {
      const tabs = typeof getVisibleTabs === 'function' ? getVisibleTabs() : [];
      const idx = tabs.findIndex(t => t.key === uiPrefs?.activeTab);
      if (idx < 0) return null;
      return tabs[idx + dir] || null;
    } catch (_) { return null; }
  }

  function startsInHorizontalScroller(def, section, target) {
    let el = target instanceof Element ? target : null;
    while (el && el !== section) {
      if (el.scrollWidth > el.clientWidth + 8) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') {
          /* La tabla de Presupuesto en modo un mes entra entera: ahí
             deslizar cambia de mes. En modo «todos» la tabla sí se
             desplaza en horizontal y el gesto la respeta. */
          const isFocusTable = def?.id === 'presupuestos'
            && el.classList.contains('table-scroll')
            && section.querySelector('.budget-table.is-focus');
          if (!isFocusTable) return true;
        }
      }
      el = el.parentElement;
    }
    return false;
  }

  /* Qué hay en la dirección dir: primero el vecino del carrusel
     interno; si no hay (borde o sección sin carrusel), la pestaña
     vecina. Null = borde total, efecto goma. */
  function resolveNeighbour(ctx, dir) {
    if (ctx.def && ctx.found && ctx.found.items.length >= 2
      && (ctx.def.kind === 'full' || ctx.st.view === 'carrusel')) {
      const target = ctx.index + dir;
      if (target >= 0 && target < ctx.found.items.length) {
        return {
          type: 'internal', index: target, id: `internal:${target}`,
          kicker: dir > 0 ? `Siguiente ${ctx.def.noun}` : `${ctx.def.noun[0].toUpperCase()}${ctx.def.noun.slice(1)} anterior`,
          title: ctx.found.items[target].title
        };
      }
    }
    const tab = neighbourTab(dir);
    if (tab) {
      return {
        type: 'tab', key: tab.key, id: `tab:${tab.key}`,
        kicker: dir > 0 ? 'Siguiente pestaña' : 'Pestaña anterior',
        title: tab.label
      };
    }
    return null;
  }

  function dragSurfaceFor(ctx) {
    if (ctx.def?.kind === 'cards' && ctx.st.view === 'carrusel') {
      return ctx.found?.items[ctx.index]?.el || ctx.section;
    }
    return ctx.section;
  }

  function makeContext(def, st, section, found, index) {
    const ctx = {
      def, st, section, found, index,
      surface: null, peek: null, peekInner: null, scrim: null,
      neighbour: null, dir: 1, width: 360, rect: null,
      spring: { x: 0, v: 0 }, anim: null, raf: 0,
      mode: 'idle', switched: false
    };
    ctx.surface = dragSurfaceFor(ctx);
    return ctx;
  }

  /* Medir una sola vez por gesto/animación: leer el rect en cada
     frame forzaba layout y era fuente de tirones. */
  function measure(ctx) {
    const rect = ctx.surface.getBoundingClientRect();
    ctx.rect = rect;
    ctx.width = Math.max(240, rect.width || window.innerWidth);
    return rect;
  }

  function removePeek(ctx) {
    ctx.peek?.remove();
    ctx.scrim?.remove();
    ctx.peek = null;
    ctx.peekInner = null;
    ctx.scrim = null;
  }

  function ensurePeek(ctx, neighbour, dir) {
    if (!neighbour || reducedMotion()) { removePeek(ctx); return; }
    if (ctx.peek && ctx.peek.dataset.neighbourId === neighbour.id) return;
    removePeek(ctx);
    const rect = ctx.rect || measure(ctx);
    const top = Math.max(rect.top, 0);
    const height = Math.min(rect.height, window.innerHeight - top - 84);
    const box = el => {
      el.style.top = `${Math.round(top)}px`;
      el.style.left = `${Math.round(rect.left)}px`;
      el.style.width = `${Math.round(rect.width)}px`;
      el.style.height = `${Math.max(180, Math.round(height))}px`;
    };
    const scrim = document.createElement('div');
    scrim.className = 'v165-scrim';
    scrim.setAttribute('aria-hidden', 'true');
    box(scrim);
    document.body.appendChild(scrim);
    const peek = document.createElement('div');
    peek.className = 'v165-peek';
    peek.dataset.neighbourId = neighbour.id || neighbour.title;
    peek.setAttribute('aria-hidden', 'true');
    peek.innerHTML = `
      <div class="v165-peek-inner">
        <span class="v165-peek-arrow">${dir > 0 ? '›' : '‹'}</span>
        <span class="v165-peek-kicker">${escHtml(neighbour.kicker)}</span>
        <span class="v165-peek-title">${escHtml(neighbour.title)}</span>
      </div>`;
    box(peek);
    document.body.appendChild(peek);
    ctx.peek = peek;
    ctx.peekInner = peek.querySelector('.v165-peek-inner');
    ctx.scrim = scrim;
  }

  const fmt = n => Math.round(n * 100) / 100;

  /* Pintado de un frame desde la posición del resorte. Solo
     transform/opacity/filter/box-shadow: nada que fuerce layout. */
  function paint(ctx) {
    if (reducedMotion()) return;
    const offset = ctx.spring.x;
    const p = carouselPaint(offset, ctx.width, ctx.dir);
    const s = ctx.surface;
    if (s) {
      const c = p.current;
      s.style.transition = 'none';
      s.style.transform = `perspective(1150px) translate3d(${fmt(offset)}px, 0, 0) `
        + `rotateY(${fmt(c.rotateY)}deg) scale(${fmt(c.scale)})`;
      s.style.opacity = String(fmt(c.opacity));
      s.style.filter = c.blur > 0.04
        ? `blur(${fmt(c.blur)}px) saturate(${fmt(c.saturate)}) brightness(${fmt(c.brightness)})`
        : '';
      s.style.boxShadow = p.progress > 0.01
        ? `${fmt(c.shadowX)}px 26px ${fmt(c.shadowBlur)}px rgb(10 15 35 / ${fmt(c.shadowAlpha)})`
        : '';
    }
    if (ctx.peek) {
      const k = p.peek;
      ctx.peek.style.transition = 'none';
      ctx.peek.style.transform = `perspective(1150px) translate3d(${fmt(k.x)}px, ${fmt(k.translateY)}px, 0) `
        + `rotateY(${fmt(k.rotateY)}deg) scale(${fmt(k.scale)})`;
      ctx.peek.style.opacity = String(fmt(k.opacity));
      ctx.peek.style.filter = k.blur > 0.04 ? `blur(${fmt(k.blur)}px)` : '';
      ctx.peek.style.boxShadow =
        `${fmt(k.shadowX)}px 30px ${fmt(k.shadowBlur)}px rgb(10 15 35 / ${fmt(k.shadowAlpha)})`;
      if (ctx.peekInner) {
        ctx.peekInner.style.transform = `translate3d(${fmt(k.innerX)}px, 0, 0)`;
      }
    }
    if (ctx.scrim) ctx.scrim.style.opacity = String(fmt(p.scrim));
  }

  function clearSurface(el) {
    if (!el) return;
    el.classList.remove('v165-dragging', 'v165-surface-card');
    el.style.transition = '';
    el.style.transform = '';
    el.style.opacity = '';
    el.style.filter = '';
    el.style.boxShadow = '';
  }

  function markSurface(ctx) {
    ctx.surface?.classList.add('v165-dragging');
    if (ctx.surface && ctx.surface !== ctx.section) {
      ctx.surface.classList.add('v165-surface-card');
    }
  }

  /* Bucle del resorte. ctx.anim puede reemplazarse en caliente
     (commit -> enter) conservando posición y velocidad. */
  function runSpring(ctx) {
    if (ctx.raf) return;
    let last = performance.now();
    const frame = now => {
      ctx.raf = 0;
      const anim = ctx.anim;
      if (!anim) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      springStep(ctx.spring, anim.target, dt, anim.params);
      paint(ctx);
      anim.onProgress?.(ctx);
      const current = ctx.anim;
      if (!current) return;
      const elapsed = now - current.startedAt;
      if (springSettled(ctx.spring, current.target) || elapsed > 1150) {
        ctx.spring.x = current.target;
        ctx.spring.v = 0;
        ctx.anim = null;
        current.onDone?.(ctx);
        return;
      }
      ctx.raf = requestAnimationFrame(frame);
    };
    ctx.raf = requestAnimationFrame(frame);
  }

  function startAnim(ctx, mode, params, target, onProgress, onDone) {
    ctx.mode = mode;
    ctx.anim = { params, target, onProgress, onDone, startedAt: performance.now() };
    runSpring(ctx);
  }

  function stopAnim(ctx) {
    if (ctx.raf) cancelAnimationFrame(ctx.raf);
    ctx.raf = 0;
    ctx.anim = null;
  }

  function finishAnimation(ctx) {
    stopAnim(ctx);
    removePeek(ctx);
    clearSurface(ctx.surface);
    ctx.mode = 'idle';
    ctx.spring = { x: 0, v: 0 };
    if (activeCtx === ctx) activeCtx = null;
    carouselAnimating = false;
  }

  /* Cambio real y superficie nueva que entra. */
  function performRawSwitch(ctx, neighbour) {
    if (neighbour.type === 'internal') {
      rawGoTo(ctx.def, ctx.st, ctx.section, neighbour.index);
      if (ctx.def.kind === 'cards') {
        const found = ctx.def.read(ctx.section);
        return found?.items[neighbour.index]?.el || ctx.section;
      }
      return ctx.section;
    }
    if (typeof switchTab === 'function') switchTab(neighbour.key);
    return document.getElementById(TAB_SECTION_IDS[neighbour.key] || '') || ctx.section;
  }

  /* Snap de compromiso con spring: la que sale y la que asoma se
     mueven con la velocidad del dedo; al llegar a ~90% se hace el
     cambio real y la pantalla nueva entra desde la posición y
     velocidad exactas en las que iba la que asomaba. */
  function animateCommit(ctx, dir, neighbour, initialVelocity) {
    if (!neighbour) { animateCancel(ctx, initialVelocity); return; }
    if (reducedMotion()) {
      performRawSwitch(ctx, neighbour);
      return;
    }
    if (carouselAnimating && activeCtx !== ctx) return;
    carouselAnimating = true;
    activeCtx = ctx;
    ctx.dir = dir;
    ctx.neighbour = neighbour;
    ctx.switched = false;
    /* En el gesto ya se midió sin transformar; volver a medir con la
       superficie desplazada correría la tarjeta que asoma. */
    if (!ctx.rect) measure(ctx);
    markSurface(ctx);
    ensurePeek(ctx, neighbour, dir);
    if (Number.isFinite(initialVelocity)) {
      ctx.spring.v = clampNum(initialVelocity, -2800, 2800);
    }
    /* Sin velocidad útil en la dirección del cambio, un empujón
       inicial para que el snap no arranque frenado. */
    if (ctx.spring.v * dir > -220) ctx.spring.v = -dir * 620;
    paint(ctx);
    startAnim(ctx, 'commit', SPRINGS.commit, -dir * ctx.width,
      c => {
        if (!c.switched && Math.abs(c.spring.x) >= c.width * 0.9) {
          c.switched = true;
          const residual = c.spring.x + dir * c.width;
          const velocity = c.spring.v;
          const oldSurface = c.surface;
          removePeek(c);
          clearSurface(oldSurface);
          c.surface = performRawSwitch(c, neighbour);
          if (c.surface !== c.section && neighbour.type === 'tab') {
            c.section = c.surface;
          }
          c.spring = { x: residual, v: velocity };
          markSurface(c);
          paint(c);
          startAnim(c, 'enter', SPRINGS.enter, 0, null, finishAnimation);
        }
      },
      c => {
        /* Respaldo: si el resorte encajó sin pasar el 90% en un
           frame (salto grande), cambiar igual y cerrar limpio. */
        if (!c.switched) {
          c.switched = true;
          const oldSurface = c.surface;
          removePeek(c);
          clearSurface(oldSurface);
          c.surface = performRawSwitch(c, neighbour);
        }
        finishAnimation(c);
      });
  }

  /* Vuelta elástica al cancelar: sobrepasa apenas el cero y asienta,
     con la velocidad con la que se soltó. */
  function animateCancel(ctx, initialVelocity) {
    if (reducedMotion() || (Math.abs(ctx.spring.x) < 1 && !ctx.peek)) {
      finishAnimation(ctx);
      return;
    }
    carouselAnimating = true;
    activeCtx = ctx;
    if (Number.isFinite(initialVelocity)) {
      ctx.spring.v = clampNum(initialVelocity, -2800, 2800);
    }
    startAnim(ctx, 'cancel', SPRINGS.cancel, 0, null, finishAnimation);
  }

  /* Agarrar de nuevo mientras vuelve o entra: se corta la animación
     y el gesto nuevo manda (como en las apps modernas). El commit
     antes del cambio no se interrumpe: dura ~300 ms. */
  function interruptAnimation() {
    if (!activeCtx) return true;
    if (activeCtx.mode === 'commit' && !activeCtx.switched) return false;
    finishAnimation(activeCtx);
    return true;
  }

  function bindCarouselGestures() {
    const main = document.querySelector('main.container');
    if (!main || main.dataset.v165Carousel) return;
    main.dataset.v165Carousel = '1';
    let gesture = null;

    document.addEventListener('click', e => {
      /* Solo clics reales del dedo: el clic programático en la
         pastilla del sueldo/mes es el que hace el cambio. */
      if (!e.isTrusted) return;
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);

    main.addEventListener('touchstart', e => {
      gesture = null;
      if (appBlocked() || !e.touches || e.touches.length !== 1) return;
      if (carouselAnimating && !interruptAnimation()) return;
      const t = e.touches[0];
      /* Bordes: gesto de «atrás» del sistema, no competir. */
      if (t.clientX < 20 || t.clientX > window.innerWidth - 20) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest(SWIPE_IGNORE)) return;
      const section = target.closest('section[id^="tab-"]');
      if (!section || section.classList.contains('hidden')) return;
      const def = SECTIONS.find(d => d.tabId === section.id) || null;
      /* Deudas: deslizar sobre la tarjeta es editar/eliminar. */
      if (def?.id === 'deudas' && target.closest('.swipe-card-shell')) return;
      if (!def && target.closest('.swipe-card-shell')) return;
      if (startsInHorizontalScroller(def, section, target)) return;
      const st = def ? sectionState(def) : null;
      const found = def ? def.read(section) : null;
      const ctx = makeContext(def, st, section, found,
        def && found ? activeIndexOf(def, st, found) : 0);
      gesture = {
        x: t.clientX, y: t.clientY, at: Date.now(), locked: false, ctx,
        samples: [{ x: t.clientX, t: performance.now() }]
      };
    }, { passive: true });

    main.addEventListener('touchmove', e => {
      if (!gesture || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      const now = performance.now();
      gesture.samples.push({ x: t.clientX, t: now });
      while (gesture.samples.length > 2 && now - gesture.samples[0].t > 140) {
        gesture.samples.shift();
      }
      const dx = t.clientX - gesture.x;
      const dy = t.clientY - gesture.y;
      if (!gesture.locked) {
        /* Vertical manda: es scroll o arrastre, se suelta el gesto.
           Umbral bajo y relación suave: en Ahorro el gesto antes
           moría acá o por tocar fuera de la tarjeta. */
        if (Math.abs(dy) > 16 && Math.abs(dy) >= Math.abs(dx) * 1.15) { gesture = null; return; }
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          gesture.locked = true;
          measure(gesture.ctx);
          markSurface(gesture.ctx);
        } else return;
      }
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      const ctx = gesture.ctx;
      const dir = dx < 0 ? 1 : -1;
      const neighbour = resolveNeighbour(ctx, dir);
      if (dir !== ctx.dir || neighbour?.id !== ctx.neighbour?.id) {
        ctx.dir = dir;
        ctx.neighbour = neighbour;
        ensurePeek(ctx, neighbour, dir);
      }
      const targetOffset = neighbour ? dx * 0.96 : rubberBand(dx, ctx.width);
      if (reducedMotion()) return;
      /* El dedo manda el destino; el resorte suaviza el camino. */
      if (ctx.anim && ctx.mode === 'drag') {
        ctx.anim.target = targetOffset;
      } else {
        startAnim(ctx, 'drag', SPRINGS.follow, targetOffset, null, () => {
          /* Asentado siguiendo al dedo: el próximo move reanuda. */
          if (ctx.mode === 'drag') ctx.mode = 'idle';
        });
      }
    }, { passive: false });

    const finish = e => {
      if (!gesture) return;
      const g = gesture;
      gesture = null;
      if (!g.locked) return;
      e.stopPropagation();
      const ctx = g.ctx;
      const t = e.changedTouches?.[0];
      if (!t) { stopAnim(ctx); animateCancel(ctx, 0); return; }
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (Math.abs(dx) > 24) suppressClickUntil = Date.now() + 380;
      const velocity = gestureVelocity(g.samples, performance.now());
      const dir = swipeDirection(dx, dy, Date.now() - g.at, ctx.width, velocity);
      const neighbour = dir ? resolveNeighbour(ctx, dir) : null;
      stopAnim(ctx);
      if (!dir || !neighbour) { animateCancel(ctx, velocity); return; }
      try { navigator.vibrate?.(10); } catch (_) {}
      animateCommit(ctx, dir, neighbour, velocity);
    };
    main.addEventListener('touchend', finish, { passive: true });
    main.addEventListener('touchcancel', () => {
      if (gesture?.locked) {
        stopAnim(gesture.ctx);
        animateCancel(gesture.ctx, 0);
      }
      gesture = null;
    }, { passive: true });
  }

  function init() {
    SECTIONS.forEach(def => {
      const section = document.getElementById(def.tabId);
      if (!section) return;
      new MutationObserver(() => schedule(def)).observe(section, { childList: true, subtree: true });
      decorate(def);
    });
    bindCarouselGestures();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
