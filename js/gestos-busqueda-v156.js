/* v156: atajos de pantalla de inicio (IA), bajar para actualizar
   con el avatar en todas las (deslizar entre pestañas pasó al
   carrusel con efecto de v164) y
   secciones) y búsqueda con IA sobre la búsqueda global existente.
   Capa aditiva: no modifica cálculos, datos ni sincronización. */
(() => {
  'use strict';

  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const reducedMotion = () => typeof prefersReducedMotion === 'function' && prefersReducedMotion();
  const appBlocked = () => document.body.classList.contains('app-gated')
    || document.body.classList.contains('app-lock-active')
    || document.body.classList.contains('v155-focus')
    || !!document.getElementById('v117-assistant-overlay')
    || !!document.getElementById('v116-search-overlay')
    || (document.getElementById('modal-root')?.children.length > 0);

  /* ---------- 1. Atajos: ?action=ia / ?action=buscar ----------
     Las pestañas (?tab=SUELDO, etc.) ya las resuelve getInitialTabKey.
     Acá solo se abren la IA y la búsqueda cuando la app ya entró
     (tras login/invitado y desbloqueo con huella). */
  function handleLaunchAction() {
    let action = '';
    try { action = typeof launchShortcutAction !== 'undefined' ? String(launchShortcutAction || '') : ''; } catch (_) {}
    if (action !== 'ia' && action !== 'buscar') return;
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (tries > 150) { clearInterval(timer); return; }
      if (document.body.classList.contains('app-gated')
        || document.body.classList.contains('app-lock-active')) return;
      if (action === 'ia') {
        if (!window.EconomiaAssistant?.open) return;
        clearInterval(timer);
        window.EconomiaAssistant.open();
      } else {
        const btn = document.getElementById('btn-global-search');
        if (!btn) return;
        clearInterval(timer);
        btn.click();
      }
    }, 400);
  }

  /* ---------- 2a. Deslizar entre pestañas ---------- */
  const SECTION_IDS = {
    RESUMEN: 'tab-resumen', SUELDO: 'tab-sueldo', PRESUPUESTO: 'tab-presupuesto',
    AHORROS: 'tab-ahorros', DEUDAS: 'tab-deudas', NOMINAS: 'tab-nominas',
    SIMULADOR: 'tab-simulador', CALENDARIO: 'tab-calendario'
  };
  let suppressClickUntil = 0;
  document.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  function visibleTabs() {
    try { return typeof getVisibleTabs === 'function' ? getVisibleTabs() : []; } catch (_) { return []; }
  }
  function neighbourTab(dir) {
    const tabs = visibleTabs();
    const idx = tabs.findIndex(t => t.key === uiPrefs?.activeTab);
    if (idx < 0) return null;
    return tabs[idx + dir] || null;
  }
  function startsInHorizontalScroller(target, root) {
    let el = target instanceof Element ? target : null;
    while (el && el !== root) {
      if (el.scrollWidth > el.clientWidth + 8) {
        const ox = getComputedStyle(el).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      el = el.parentElement;
    }
    return false;
  }
  const SWIPE_IGNORE = 'input, textarea, select, [contenteditable="true"], [type="range"], '
    + '.cat-drag-handle, [draggable="true"], .swipe-card-shell, .budget-cat-swipe-wrap, '
    + '.fab-root, .assistant-floating-btn, .main-tabs, canvas';

  function initTabSwipe() {
    const main = document.querySelector('main.container');
    if (!main || main.dataset.v156Swipe) return;
    main.dataset.v156Swipe = '1';
    const hint = document.createElement('div');
    hint.className = 'v156-swipe-hint';
    hint.setAttribute('aria-hidden', 'true');
    document.body.appendChild(hint);

    let start = null;
    main.addEventListener('touchstart', e => {
      start = null;
      hint.classList.remove('show');
      if (appBlocked() || !e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      /* Bordes: gesto de «atrás» del sistema, no competir. */
      if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;
      if (e.target.closest?.(SWIPE_IGNORE)) return;
      if (startsInHorizontalScroller(e.target, main)) return;
      start = { x: t.clientX, y: t.clientY, at: Date.now(), locked: false };
    }, { passive: true });

    main.addEventListener('touchmove', e => {
      if (!start || !e.touches || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (!start.locked) {
        if (Math.abs(dy) > 18 && Math.abs(dy) >= Math.abs(dx)) { start = null; hint.classList.remove('show'); return; }
        if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.6) start.locked = true;
        else return;
      }
      const dir = dx < 0 ? 1 : -1;
      const next = neighbourTab(dir);
      if (!next || Math.abs(dx) < 34) { hint.classList.remove('show'); return; }
      hint.textContent = dir > 0 ? `${next.label} ›` : `‹ ${next.label}`;
      hint.classList.toggle('is-left', dir < 0);
      hint.classList.toggle('is-ready', Math.abs(dx) >= 70);
      hint.classList.add('show');
    }, { passive: true });

    const finish = e => {
      hint.classList.remove('show');
      if (!start) return;
      const s = start;
      start = null;
      const t = e.changedTouches?.[0];
      if (!t || !s.locked) return;
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      /* Rápido y horizontal: la pulsación larga de reordenar en
         Presupuesto (vertical) nunca llega hasta acá. */
      if (Date.now() - s.at > 650 || Math.abs(dx) < 70 || Math.abs(dy) > 56) return;
      const next = neighbourTab(dx < 0 ? 1 : -1);
      if (!next || typeof switchTab !== 'function') return;
      suppressClickUntil = Date.now() + 350;
      try { navigator.vibrate?.(10); } catch (_) {}
      switchTab(next.key);
    };
    main.addEventListener('touchend', finish, { passive: true });
    main.addEventListener('touchcancel', () => { start = null; hint.classList.remove('show'); }, { passive: true });
  }

  /* ---------- 2b. Bajar para actualizar con el avatar ----------
     Inicio ya tenía pull-to-refresh: se le pone el avatar al
     indicador existente y el mismo gesto se extiende al resto de
     pestañas reutilizando ese indicador. */
  function decoratePtrAvatar() {
    const spinner = document.querySelector('#home-ptr-indicator .home-ptr-spinner');
    if (!spinner || spinner.querySelector('.v156-ptr-avatar')) return;
    const svg = window.EconomiaAssistant?.avatarSvg?.('ptr');
    if (!svg) return;
    spinner.innerHTML = `<span class="v156-ptr-avatar">${svg}</span>`;
  }

  function initPullToRefresh() {
    const main = document.querySelector('main.container');
    const indicator = document.getElementById('home-ptr-indicator');
    const labelEl = document.getElementById('home-ptr-label');
    if (!main || !indicator || main.dataset.v156Ptr) return;
    main.dataset.v156Ptr = '1';
    const TRIGGER = 68, MAX = 104;
    let pulling = false, refreshing = false, startX = 0, startY = 0, dist = 0;

    const setState = (px, busy) => {
      indicator.style.setProperty('--ptr-progress', Math.min(1, px / TRIGGER).toFixed(3));
      indicator.style.height = busy ? '64px' : (px > 0 ? `${Math.round(Math.min(80, px * 0.8))}px` : '0px');
      indicator.classList.toggle('is-pulling', px > 6 && !busy);
      indicator.classList.toggle('is-ready', px >= TRIGGER && !busy);
      indicator.classList.toggle('is-refreshing', !!busy);
      indicator.setAttribute('aria-hidden', (px > 6 || busy) ? 'false' : 'true');
      if (labelEl) labelEl.textContent = busy ? 'Actualizando…'
        : (px >= TRIGGER ? 'Suelta para actualizar' : 'Desliza para actualizar');
    };

    main.addEventListener('touchstart', e => {
      pulling = false;
      if (refreshing || appBlocked() || uiPrefs?.activeTab === 'RESUMEN') return;
      if (!e.touches || e.touches.length !== 1) return;
      if ((window.scrollY || document.documentElement.scrollTop || 0) > 2) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .cat-drag-handle')) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      dist = 0;
      pulling = true;
    }, { passive: true });

    main.addEventListener('touchmove', e => {
      if (!pulling || refreshing || !e.touches || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;
      if (dy <= 0) { if (dist > 0) { dist = 0; setState(0, false); } return; }
      if (dist === 0 && Math.abs(dx) > dy * 0.9) { pulling = false; return; }
      if ((window.scrollY || document.documentElement.scrollTop || 0) > 2) {
        pulling = false; dist = 0; setState(0, false); return;
      }
      if (e.cancelable && dy > 10) e.preventDefault();
      dist = Math.min(MAX, dy * 0.55);
      setState(dist, false);
    }, { passive: false });

    const finish = async () => {
      if (!pulling) return;
      pulling = false;
      const should = dist >= TRIGGER && !refreshing;
      dist = 0;
      if (!should) { setState(0, false); return; }
      refreshing = true;
      setState(TRIGGER, true);
      try { navigator.vibrate?.(12); } catch (_) {}
      const minWait = new Promise(r => setTimeout(r, 420));
      try {
        if (typeof cloudState !== 'undefined' && cloudState.user
          && typeof fb !== 'undefined' && fb.ready
          && typeof flushAllPendingCloudOps === 'function') {
          await Promise.all([flushAllPendingCloudOps(true), minWait]);
        } else await minWait;
        if (typeof renderActiveTab === 'function') renderActiveTab();
        if (typeof refreshNavBadges === 'function') refreshNavBadges();
        if (typeof showToast === 'function') showToast('Actualizado');
      } catch (_) {
        if (typeof showToast === 'function') showToast('Actualizado localmente');
      } finally {
        refreshing = false;
        setState(0, false);
      }
    };
    main.addEventListener('touchend', finish, { passive: true });
    main.addEventListener('touchcancel', () => {
      pulling = false; dist = 0;
      if (!refreshing) setState(0, false);
    }, { passive: true });
  }

  /* ---------- 3. Búsqueda con IA ----------
     Sobre la lupa existente: pregunta en lenguaje natural, elige el
     destino (local si es claro; Gemini con la clave de Ajustes si
     hay y hace falta, enviando solo nombres) y lleva ahí resaltando. */
  const DESTINATIONS = [
    { tab: 'RESUMEN', kind: 'Sección', name: 'Inicio', keywords: 'inicio resumen libre del mes graficos conversor euros pesos dolares' },
    { tab: 'SUELDO', kind: 'Sección', name: 'Sueldo', keywords: 'sueldo salario neto bruto devengos deducciones irpf baremo nocturnidad festivos incentivos' },
    { tab: 'PRESUPUESTO', kind: 'Sección', name: 'Presupuesto', keywords: 'presupuesto categorias conceptos meses reparto plantillas nota del mes' },
    { tab: 'AHORROS', kind: 'Sección', name: 'Ahorros', keywords: 'ahorro metas objetivos fondo de emergencia' },
    { tab: 'DEUDAS', kind: 'Sección', name: 'Deudas', keywords: 'deudas cuotas prestamos interes pagar extra' },
    { tab: 'NOMINAS', kind: 'Sección', name: 'Nóminas', keywords: 'nominas recibos sueldo historial bruto neto' },
    { tab: 'SIMULADOR', kind: 'Sección', name: 'Simulador', keywords: 'simulador oferta subida sueldo comparar' },
    { tab: 'CALENDARIO', kind: 'Sección', name: 'Calendario', keywords: 'calendario turnos vacaciones festivos cobro etiquetas dias trabajados' },
    { tab: null, action: 'settings', kind: 'Ajustes', name: 'Personalización y ajustes', keywords: 'ajustes personalizacion tema color acento densidad letra pestanas apariencia' },
    { tab: null, action: 'settings', kind: 'Ajustes', name: 'Clave de Gemini', keywords: 'clave api gemini google ia inteligencia artificial' },
    { tab: null, action: 'settings', kind: 'Ajustes', name: 'Copia de seguridad', keywords: 'copia seguridad backup exportar importar json datos' },
    { tab: null, action: 'assistant', kind: 'IA', name: 'Asistente IA y su avatar', keywords: 'asistente ia chat avatar ordenes voz adjuntar nomina' },
    { tab: 'RESUMEN', kind: 'Inicio', name: 'Conversor de moneda', keywords: 'conversor moneda euros pesos argentinos dolares cambio', highlight: 'pesos' },
    { tab: 'PRESUPUESTO', kind: 'Presupuesto', name: 'Sueldo asociado al presupuesto', keywords: 'asociar sueldo presupuesto mes libre sobra', highlight: 'Sueldo para' }
  ];
  const STOPWORDS = new Set('donde esta estan puse pongo tengo hay el la los las un una unos unas mi mis de del en a al y o que es se lo me quiero ver ir llevame busca buscar encontrar aparece guarde cargue anote'.split(' '));
  const SYNONYMS = {
    alquiler: ['alquiler', 'renta', 'vivienda', 'hipoteca'],
    renta: ['renta', 'alquiler', 'vivienda'],
    sueldo: ['sueldo', 'salario', 'nomina', 'devengo'],
    salario: ['salario', 'sueldo', 'nomina'],
    comida: ['comida', 'supermercado', 'alimentacion'],
    coche: ['coche', 'auto', 'vehiculo', 'gasolina', 'combustible'],
    auto: ['auto', 'coche', 'vehiculo'],
    luz: ['luz', 'electricidad', 'energia'],
    vacaciones: ['vacaciones', 'viaje', 'viajes'],
    viaje: ['viaje', 'viajes', 'vacaciones'],
    deuda: ['deuda', 'prestamo', 'cuota'],
    ahorro: ['ahorro', 'meta', 'objetivo'],
    meta: ['meta', 'ahorro', 'objetivo']
  };

  function buildAiIndex() {
    const items = DESTINATIONS.map(d => ({ ...d }));
    const push = (tab, kind, name, detail = '') => {
      if (String(name || '').trim()) items.push({ tab, kind, name: String(name), keywords: detail });
    };
    (typeof financeState !== 'undefined' ? financeState?.categories || [] : []).forEach(cat => {
      push('PRESUPUESTO', 'Categoría de Presupuesto', cat.name);
      (cat.subItems || []).forEach(sub => push('PRESUPUESTO', 'Subítem de Presupuesto', sub.name, cat.name));
    });
    (typeof financeState !== 'undefined' ? financeState?.earnings || [] : [])
      .forEach(e => push('SUELDO', 'Devengo de Sueldo', e.name));
    (typeof financeState !== 'undefined' ? financeState?.deductions || [] : [])
      .forEach(d => push('SUELDO', 'Deducción de Sueldo', d.name));
    (typeof savingsGoals !== 'undefined' ? savingsGoals : [])
      .forEach(g => push('AHORROS', 'Meta de ahorro', g.name));
    (typeof debts !== 'undefined' ? debts : []).forEach(d => {
      push('DEUDAS', 'Deuda', d.name);
      (d.subDebts || []).forEach(s => push('DEUDAS', 'Subdeuda', s.name, d.name));
    });
    (typeof payslips !== 'undefined' ? payslips : [])
      .forEach(p => push('NOMINAS', 'Nómina guardada', p.periodLabel));
    (typeof calendarState !== 'undefined' ? calendarState?.tags || [] : [])
      .forEach(t => push('CALENDARIO', 'Etiqueta de Calendario', t.name));
    return items;
  }

  function queryTokens(query) {
    return norm(query).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/)
      .filter(t => t.length > 1 && !STOPWORDS.has(t));
  }
  function editDistance(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 99;
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    return dp[a.length][b.length];
  }
  function scoreItem(item, tokens, rawQuery) {
    const name = norm(item.name);
    const hay = norm(`${item.name} ${item.kind} ${item.keywords || ''}`);
    let score = 0;
    if (name && norm(rawQuery).includes(name)) score += 120;
    tokens.forEach(tok => {
      const variants = SYNONYMS[tok] || [tok];
      variants.forEach(v => {
        if (name === v) score += 60;
        else if (name.split(/\s+/).includes(v)) score += 42;
        else if (name.includes(v)) score += 30;
        else if (hay.includes(v)) score += 14;
      });
      if (tok.length >= 5 && !hay.includes(tok)
        && name.split(/\s+/).some(w => editDistance(tok, w) <= 2)) score += 18;
    });
    return score;
  }
  function rankLocal(query) {
    const tokens = queryTokens(query);
    return buildAiIndex()
      .map(item => ({ item, score: scoreItem(item, tokens, query) }))
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score);
  }

  function highlightInSection(tab, text) {
    const section = document.getElementById(SECTION_IDS[tab] || '');
    const needle = norm(text || '').trim();
    if (!section || !needle) return;
    setTimeout(() => {
      const candidates = section.querySelectorAll('button, a, input, select, textarea, [role="button"], h1, h2, h3, strong, span, div, td, li, label');
      let best = null;
      candidates.forEach(el => {
        if (el.offsetParent === null && el.tagName !== 'INPUT') return;
        const txt = norm(el.textContent || el.value || el.placeholder || '');
        if (!txt.includes(needle) || txt.length > needle.length + 90) return;
        if (!best || txt.length < norm(best.textContent || '').length) best = el;
      });
      const target = best?.closest('tr, article, section, .card, .home-card, li') || best;
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      target.classList.add('v156-highlight');
      setTimeout(() => target.classList.remove('v156-highlight'), 2600);
    }, 380);
  }

  function goToItem(item) {
    if (!item) return;
    if (item.action === 'settings' && typeof openCustomizationSheet === 'function') {
      openCustomizationSheet();
      return;
    }
    if (item.action === 'assistant' && window.EconomiaAssistant?.open) {
      window.EconomiaAssistant.open();
      return;
    }
    if (item.tab && typeof switchTab === 'function') {
      switchTab(item.tab);
      highlightInSection(item.tab, item.highlight || item.name);
    }
  }

  async function askGeminiWhere(query, candidates) {
    let apiKey = '';
    try { apiKey = typeof customization !== 'undefined' ? String(customization?.geminiApiKey || '').trim() : ''; } catch (_) {}
    if (!apiKey || !candidates.length) return null;
    const model = (typeof GEMINI_MODEL !== 'undefined' && GEMINI_MODEL) ? GEMINI_MODEL : 'gemini-3.5-flash-lite';
    const list = candidates.map((c, i) => `${i}: ${c.kind} «${c.name}»${c.tab ? ` (pestaña ${c.tab})` : ''}`).join('\n');
    const prompt = `En una app de finanzas personales, el usuario pregunta dónde está algo: «${query}».\n`
      + `Elegí el destino más probable de esta lista (solo nombres, sin importes):\n${list}\n`
      + 'Respondé solo JSON: {"index": número, "reason": "frase corta en español rioplatense"}. '
      + 'Si ninguno encaja, {"index": -1, "reason": "…"}.';
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 }
      })
    });
    if (!resp.ok) throw new Error(`Gemini ${resp.status}`);
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    const parsed = JSON.parse(text);
    const idx = Number(parsed?.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= candidates.length) return null;
    return { item: candidates[idx], reason: String(parsed.reason || '').slice(0, 160) };
  }

  function decorateSearchOverlay() {
    const overlay = document.getElementById('v116-search-overlay');
    if (!overlay || overlay.querySelector('#v156-ai-search')) return;
    const input = overlay.querySelector('#v116-search-input');
    const results = overlay.querySelector('#v116-search-results');
    if (!input || !results) return;
    input.placeholder = 'Buscar o preguntar: ¿dónde puse el alquiler?';
    const bar = document.createElement('div');
    bar.className = 'v156-ai-search-bar';
    const avatar = window.EconomiaAssistant?.avatarSvg?.('search') || '';
    bar.innerHTML = `
      <button type="button" id="v156-ai-search" class="v156-ai-search-btn">
        <span class="v156-ai-search-avatar">${avatar}</span>
        <span>Preguntarle a la IA dónde está</span>
      </button>
      <p class="v156-ai-search-status" id="v156-ai-search-status" aria-live="polite"></p>`;
    results.insertAdjacentElement('beforebegin', bar);
    const btn = bar.querySelector('#v156-ai-search');
    const status = bar.querySelector('#v156-ai-search-status');

    btn.onclick = async () => {
      const query = input.value.trim();
      if (!query) {
        status.textContent = 'Escribí una pregunta, por ejemplo: ¿dónde puse el alquiler?';
        input.focus();
        return;
      }
      const ranked = rankLocal(query);
      const top = ranked[0];
      const clearLocal = top && top.score >= 70 && (ranked.length < 2 || top.score >= ranked[1].score + 25);
      btn.disabled = true;
      status.textContent = 'Pensando…';
      try {
        let chosen = null, reason = '';
        if (!clearLocal) {
          const candidates = (ranked.length ? ranked.slice(0, 14).map(r => r.item)
            : buildAiIndex().slice(0, DESTINATIONS.length));
          const ai = await askGeminiWhere(query, candidates).catch(() => null);
          if (ai) { chosen = ai.item; reason = ai.reason; }
        }
        if (!chosen && top) chosen = top.item;
        if (!chosen) {
          status.textContent = 'No encontré dónde está eso. Probá con otra palabra o revisá la lista de abajo.';
          return;
        }
        status.textContent = reason || `Está en ${chosen.kind}: «${chosen.name}». Te llevo ahí.`;
        setTimeout(() => { overlay.remove(); goToItem(chosen); }, 450);
      } finally {
        btn.disabled = false;
      }
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && /\b(donde|dónde)\b/i.test(input.value)) btn.click();
    });
  }

  /* ---------- Arranque ---------- */
  let scheduled = false;
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { decoratePtrAvatar(); } catch (_) {}
      try { decorateSearchOverlay(); } catch (_) {}
    });
  }
  function start() {
    /* initTabSwipe quedó reemplazado por el carrusel v164. */
    try { initPullToRefresh(); } catch (_) {}
    try { handleLaunchAction(); } catch (_) {}
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
