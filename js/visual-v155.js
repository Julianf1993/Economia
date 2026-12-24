/* v155 · Visual total: modo enfoque, tema desde foto, fondo según hora
   (optativo, apagado por defecto), iconos SVG en vez de emojis, números
   que cuentan al cambiar de mes y tilde breve al guardar.
   Solo presentación: no toca cálculos ni sincronización. Las preferencias
   nuevas viven en localStorage de este dispositivo. */
(() => {
  'use strict';
  const PREF_KEY = 'economia-visual-v155';

  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      return { timeBg: raw && raw.timeBg === true };
    } catch (_) { return { timeBg: false }; }
  }
  function savePrefs(prefs) {
    try { localStorage.setItem(PREF_KEY, JSON.stringify({ timeBg: prefs.timeBg === true })); } catch (_) {}
  }
  const prefs = loadPrefs();

  function phaseForHour(hour) {
    const h = ((Number(hour) % 24) + 24) % 24;
    if (h >= 6 && h < 12) return 'amanecer';
    if (h >= 12 && h < 18) return 'dia';
    if (h >= 18 && h < 22) return 'atardecer';
    return 'noche';
  }

  /* ---------- Tema desde foto: paleta desde píxeles (puro, testeable) ---------- */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
    return { h, s, l };
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = Math.min(1, Math.max(0, s)); l = Math.min(1, Math.max(0, l));
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    const to = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
    return ('#' + to(r) + to(g) + to(b)).toUpperCase();
  }
  // data: RGBA plano. Devuelve {primary, accent, pageBg, cardBg} o null.
  function extractPaletteFromPixels(data, isDark) {
    if (!data || data.length < 4) return null;
    const buckets = new Map();
    let count = 0, sumL = 0;
    for (let i = 0; i + 3 < data.length; i += 16) { // muestreo cada 4 píxeles
      const a = data[i + 3];
      if (a < 200) continue;
      const { h, s, l } = rgbToHsl(data[i], data[i + 1], data[i + 2]);
      count++; sumL += l;
      if (s < 0.12 || l < 0.04 || l > 0.97) continue; // grises/extremos no tiñen
      const key = Math.round(h / 15) * 15 % 360;
      const bucket = buckets.get(key) || { weight: 0, s: 0, l: 0, n: 0 };
      bucket.weight += s * (1 - Math.abs(l - 0.5));
      bucket.s += s; bucket.l += l; bucket.n++;
      buckets.set(key, bucket);
    }
    if (!count || !buckets.size) return null;
    const sorted = [...buckets.entries()].sort((a, b) => b[1].weight - a[1].weight);
    const [hue, main] = sorted[0];
    const second = sorted.find(([h]) => {
      const d = Math.abs(h - hue);
      return Math.min(d, 360 - d) >= 60;
    });
    const accentHue = second ? second[0] : (hue + 40) % 360;
    const sat = Math.min(0.85, Math.max(0.45, main.s / main.n));
    const primary = hslToHex(hue, sat, isDark ? 0.68 : 0.42);
    const accent = hslToHex(accentHue, Math.min(0.8, Math.max(0.4, sat)), isDark ? 0.66 : 0.44);
    const avgL = sumL / count;
    const pageBg = isDark ? hslToHex(hue, 0.35, 0.07) : hslToHex(hue, 0.45, Math.min(0.96, Math.max(0.92, avgL)));
    const cardBg = isDark ? hslToHex(hue, 0.28, 0.11) : '#FFFFFF';
    return { primary, accent, pageBg, cardBg };
  }

  /* ---------- Números que cuentan (parseo es-ES, puro) ---------- */
  function parseEuroText(text) {
    const m = String(text || '').replace(/[\u00a0\s]/g, '').match(/([+-]?\d{1,3}(?:\.\d{3})*(?:,\d+)?|[+-]?\d+(?:,\d+)?)/);
    if (!m) return null;
    const value = Number(m[1].replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(value) ? value : null;
  }

  const api = { phaseForHour, extractPaletteFromPixels, parseEuroText, PREF_KEY };
  if (typeof window !== 'undefined') window.__visualV155 = api;
  if (typeof document === 'undefined') return;

  const reducedMotion = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];

  /* ---------- 7 · Fondo según la hora (optativo) ---------- */
  let timeTimer = null;
  function applyTimeBg() {
    document.documentElement.dataset.timeBg = prefs.timeBg ? 'on' : 'off';
    document.documentElement.dataset.timePhase = phaseForHour(new Date().getHours());
    if (timeTimer) { clearInterval(timeTimer); timeTimer = null; }
    if (prefs.timeBg) {
      timeTimer = setInterval(() => {
        document.documentElement.dataset.timePhase = phaseForHour(new Date().getHours());
        if (typeof applyCustomizationStyles === 'function') applyCustomizationStyles();
      }, 10 * 60 * 1000);
    }
    if (typeof applyCustomizationStyles === 'function') applyCustomizationStyles();
  }

  /* ---------- 1 · Modo enfoque ---------- */
  let focusOn = false;
  function markFocusKeep() {
    $$('.v155-focus-keep').forEach(el => el.classList.remove('v155-focus-keep'));
    if (!focusOn) return;
    const keep = $('.home-hero-card') || $('main.container section:not(.hidden) .card, main.container section:not(.hidden) .home-card');
    if (keep) keep.classList.add('v155-focus-keep');
  }
  function setFocus(on) {
    focusOn = Boolean(on);
    document.body.classList.toggle('v155-focus', focusOn);
    const btn = $('#btn-v155-focus');
    if (btn) {
      btn.setAttribute('aria-pressed', focusOn ? 'true' : 'false');
      btn.classList.toggle('is-on', focusOn);
      btn.title = focusOn ? 'Salir del modo enfoque' : 'Modo enfoque: solo el importe principal';
    }
    const sheetToggle = $('#toggle-v155-focus');
    if (sheetToggle) {
      sheetToggle.classList.toggle('on', focusOn);
      sheetToggle.setAttribute('aria-pressed', focusOn ? 'true' : 'false');
    }
    markFocusKeep();
    if (focusOn) $('.v155-focus-keep')?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  function ensureFocusButton() {
    if ($('#btn-v155-focus')) return;
    const actions = $('.toolbar-actions');
    if (!actions) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-v155-focus';
    btn.className = 'icon-btn v155-focus-btn';
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-label', 'Modo enfoque');
    btn.title = 'Modo enfoque: solo el importe principal';
    btn.innerHTML = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="3 4"/></svg>';
    btn.addEventListener('click', () => setFocus(!focusOn));
    actions.insertBefore(btn, document.getElementById('btn-more-menu') || null);
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && focusOn) setFocus(false);
  });

  /* ---------- 2 · Tema desde foto ---------- */
  function applyPaletteFromImage(img) {
    const size = 72;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, size, size);
    let pixels;
    try { pixels = ctx.getImageData(0, 0, size, size).data; } catch (_) { return false; }
    const isDark = document.documentElement.classList.contains('is-dark');
    const palette = extractPaletteFromPixels(pixels, isDark);
    if (!palette || typeof customization === 'undefined') return false;
    customization.customButtonColorHex = palette.primary;
    customization.customAccentColorHex = palette.accent;
    // Negro OLED se respeta: la foto tiñe acentos, no levanta el negro.
    if (customization.themeMode !== 'OLED_BLACK') {
      customization.customPageBgColorHex = palette.pageBg;
      customization.customCardColorHex = palette.cardBg;
    }
    customization.seasonalTheme = 'NONE';
    customization.fullTheme = 'NONE';
    if (typeof saveCustomization === 'function') saveCustomization();
    if (typeof applyCustomizationStyles === 'function') applyCustomizationStyles();
    return true;
  }
  function pickPhotoForTheme() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.className = 'hidden';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      input.remove();
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const ok = applyPaletteFromImage(img);
        URL.revokeObjectURL(url);
        if (typeof showToast === 'function') {
          showToast(ok ? 'Tema creado desde tu foto' : 'No pude sacar colores de esa foto');
        }
        if (ok && typeof window._redrawCustomSheet === 'function') window._redrawCustomSheet();
      };
      img.onerror = () => { URL.revokeObjectURL(url); };
      img.src = url;
    });
    input.click();
  }

  /* ---------- Controles en Personalización (solo lo nuevo) ---------- */
  function ensureSheetControls() {
    const sheet = $('#sheet-backdrop .sheet-card');
    if (!sheet || $('#v155-visual-group')) return;
    if (!sheet.querySelector('[data-density-mode]')) return; // solo pestaña Apariencia
    const group = document.createElement('div');
    group.className = 'field-group';
    group.id = 'v155-visual-group';
    group.innerHTML = `
      <div class="field-label" style="color:var(--text-main);font-size:0.84rem">Visual</div>
      <div class="tab-pref-row">
        <div style="min-width:0">
          <div style="font-size:0.84rem;font-weight:700">Modo enfoque</div>
          <div style="font-size:0.73rem;color:var(--text-muted)">Un toque y solo se ve el importe principal; el resto se difumina</div>
        </div>
        <button type="button" class="switch-toggle ${focusOn ? 'on' : ''}" id="toggle-v155-focus" aria-pressed="${focusOn ? 'true' : 'false'}" aria-label="Modo enfoque"></button>
      </div>
      <div class="tab-pref-row">
        <div style="min-width:0">
          <div style="font-size:0.84rem;font-weight:700">Fondo según la hora</div>
          <div style="font-size:0.73rem;color:var(--text-muted)">Amanecer, día, atardecer y noche, sutil. Apagado por defecto</div>
        </div>
        <button type="button" class="switch-toggle ${prefs.timeBg ? 'on' : ''}" id="toggle-v155-timebg" aria-pressed="${prefs.timeBg ? 'true' : 'false'}" aria-label="Fondo según la hora"></button>
      </div>
      <div class="tab-pref-row">
        <div style="min-width:0">
          <div style="font-size:0.84rem;font-weight:700">Tema desde una foto</div>
          <div style="font-size:0.73rem;color:var(--text-muted)">La app saca los colores de la imagen que elijas; la foto no se guarda</div>
        </div>
        <button type="button" class="btn btn-tonal" id="btn-v155-photo-theme">Elegir foto</button>
      </div>`;
    const reset = $('#btn-reset-customization', sheet);
    if (reset) sheet.insertBefore(group, reset);
    else sheet.appendChild(group);
    $('#toggle-v155-focus', group).addEventListener('click', () => setFocus(!focusOn));
    $('#toggle-v155-timebg', group).addEventListener('click', e => {
      prefs.timeBg = !prefs.timeBg;
      savePrefs(prefs);
      e.currentTarget.classList.toggle('on', prefs.timeBg);
      e.currentTarget.setAttribute('aria-pressed', prefs.timeBg ? 'true' : 'false');
      applyTimeBg();
    });
    $('#btn-v155-photo-theme', group).addEventListener('click', pickPhotoForTheme);
  }

  /* ---------- 6 · Iconos propios en vez de emojis ---------- */
  const ICON_PATHS = {
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    shield: '<path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
    home: '<path d="M3 11 12 4l9 7M5 10v10h14V10M9 20v-6h6v6"/>',
    chart: '<path d="m3 17 6-6 4 3 8-9m-6 0h6v6"/>',
    party: '<path d="M5 21 9.5 9.5 14 14 5 21Z"/><path d="M14 5.5c.8-1.6 2.6-2 4-1.4M17 9c1.7.2 2.8 1.5 3 3.2M12 3.5c.4 1.4-.2 2.6-1.4 3.4"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm5 10v3m-4 3h8m-8 0 1.2-3h5.6L16 20M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/>',
    beach: '<path d="M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9Zm0 9v6a2.5 2.5 0 0 0 5 0"/>',
    briefcase: '<rect x="3" y="7.5" width="18" height="12" rx="2"/><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5M3 13h18"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
    euro: '<path d="M18.5 6.5A8 8 0 1 0 18.5 17.5M4 10h9M4 14h8"/>',
    sofa: '<path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3M3 13a2 2 0 0 1 4 0v1h10v-1a2 2 0 0 1 4 0v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3Zm2 7v-2m14 2v-2"/>',
    medical: '<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/><path d="M12 8v7m-3.5-3.5h7"/>',
    bolt: '<path d="m13 2-8 11h6l-1 9 9-12h-6l1-8Z"/>',
    school: '<path d="m12 4 10 5-10 5L2 9l10-5Zm-6 7.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5M22 9v5"/>',
    plane: '<path d="M10.5 13.5 3 11l1.5-1.5 6 .5L15 4.5a2.1 2.1 0 0 1 3 3L13.5 12l.5 6L12.5 19.5l-2-6Z"/>',
    car: '<path d="m5 16-1-5 2-5h12l2 5-1 5M5 16h14v4H5v-4Zm2-5h10M7.5 18.5h.01M16.5 18.5h.01"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z"/>',
    food: '<path d="M4 3v7m3-7v7M4 7h3m-1.5 3v11M14 3v18m0-18c4 2 5 6 0 8"/>',
    cart: '<path d="M3 4h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h8.9a1.5 1.5 0 0 0 1.5-1.2L21 8H6"/><circle cx="10" cy="21" r="1"/><circle cx="18" cy="21" r="1"/>',
    gift: '<rect x="3.5" y="8" width="17" height="4"/><path d="M5.5 12v8h13v-8M12 8v12M12 8a3 3 0 1 1 3-3c0 2-3 3-3 3Zm0 0a3 3 0 1 0-3-3c0 2 3 3 3 3Z"/>',
    heart: '<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/>',
    note: '<path d="M6 3h9l4 4v14H6V3Zm9 0v4h4M9 12h6M9 16h4"/>',
    lifebuoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6m5.6 5.6 3.6 3.6m0-12.8-3.6 3.6m-5.6 5.6-3.6 3.6"/>',
    save: '<path d="M5 3h11l3 3v15H5V3Zm3 0v5h8V3M8 21v-7h8v7"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6m4-6v6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4m8-4v4"/>',
    repeat: '<path d="m17 2.5 3 3-3 3M20 5.5H8a4 4 0 0 0-4 4M7 21.5l-3-3 3-3M4 18.5h12a4 4 0 0 0 4-4"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
    laptop: '<rect x="4" y="4" width="16" height="11" rx="2"/><path d="M2.5 19h19l-1.8-4H4.3L2.5 19Z"/>',
    swap: '<path d="m7 4-3 3 3 3M4 7h13M17 20l3-3-3-3m3 3H7"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5m0 14v2.5M2.5 12H5m14 0h2.5M5 5l1.8 1.8m10.4 10.4L19 19M19 5l-1.8 1.8M7.8 16.2 5 19"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    clip: '<path d="m20 12.5-8.2 8.2a5 5 0 0 1-7-7L13 5.5a3.3 3.3 0 0 1 4.7 4.7l-8.2 8.2a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/>',
    spark: '<path d="M12 3l1.8 5.7L19.5 10l-5.7 1.8L12 17.5l-1.8-5.7L4.5 10l5.7-1.3L12 3Z"/>'
  };
  const EMOJI_ICON = {
    '🎯': 'target', '🛡️': 'shield', '🛡': 'shield', '🏠': 'home', '📈': 'chart',
    '🎉': 'party', '🏆': 'trophy', '🏖️': 'beach', '🏖': 'beach', '💼': 'briefcase',
    '🌙': 'moon', '🌜': 'moon', '🌛': 'moon', '🌃': 'moon', '💶': 'euro', '🛋️': 'sofa',
    '🛋': 'sofa', '🩺': 'medical', '⚡': 'bolt', '🎓': 'school', '✈️': 'plane', '✈': 'plane',
    '🚗': 'car', '⭐': 'star', '★': 'star', '🍽️': 'food', '🍽': 'food', '🛒': 'cart',
    '🎁': 'gift', '❤️': 'heart', '❤': 'heart', '📝': 'note', '🛟': 'lifebuoy',
    '💾': 'save', '📊': 'chart', '🗂': 'folder', '🗂️': 'folder', '🗑': 'trash', '🗑️': 'trash',
    '📅': 'calendar', '🔁': 'repeat', '🧭': 'compass', '💻': 'laptop', '💱': 'swap',
    '☀️': 'sun', '☀': 'sun', '⏰': 'clock', '📎': 'clip', '📋': 'note', '✨': 'spark',
    '🔴': 'target', '🟡': 'target', '🟢': 'target'
  };
  const EMOJI_RE = new RegExp('(' + Object.keys(EMOJI_ICON).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g');
  function iconSvg(name) {
    return `<svg class="v155-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ICON_PATHS.spark}</svg>`;
  }
  function replaceEmojis(root) {
    if (!root) return;
    // Opciones de select: no admiten SVG; se quita el emoji y queda la etiqueta.
    $$('option', root).forEach(opt => {
      if (EMOJI_RE.test(opt.textContent)) opt.textContent = opt.textContent.replace(EMOJI_RE, '').replace(/\s+/g, ' ').trim();
      EMOJI_RE.lastIndex = 0;
    });
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || parent.closest('input, textarea, select, script, style, .v155-ico')) return NodeFilter.FILTER_REJECT;
        EMOJI_RE.lastIndex = 0;
        return EMOJI_RE.test(node.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      const parts = node.nodeValue.split(EMOJI_RE);
      if (parts.length < 2) return;
      const frag = document.createDocumentFragment();
      parts.forEach(part => {
        const iconName = EMOJI_ICON[part];
        if (iconName) {
          const span = document.createElement('span');
          span.className = 'v155-ico';
          span.setAttribute('aria-hidden', 'true');
          span.innerHTML = iconSvg(iconName);
          frag.appendChild(span);
        } else if (part) {
          frag.appendChild(document.createTextNode(part));
        }
      });
      node.replaceWith(frag);
    });
  }

  /* ---------- 4 · Números que cuentan al cambiar de mes ---------- */
  const COUNT_SELECTORS = '.budget-dist-val, [id^="budget-col-tot-"], .budget-salary-assoc-net, .home-hero-value, .cal-type-legend-count';
  function captureCounts() {
    return $$(COUNT_SELECTORS).map(el => ({ key: el.id || el.className, value: parseEuroText(el.textContent) }));
  }
  function animateCounts(before) {
    if (reducedMotion() || !before.length) return;
    const els = $$(COUNT_SELECTORS);
    els.forEach((el, idx) => {
      const from = before[idx] && before[idx].key === (el.id || el.className) ? before[idx].value : null;
      const finalText = el.textContent;
      const to = parseEuroText(finalText);
      if (from === null || to === null || Math.abs(to - from) < 0.005) return;
      const signed = /[+-]/.test(finalText);
      const hasEuro = finalText.includes('€');
      const prefix = finalText.slice(0, finalText.search(/[\d+-]/));
      const start = performance.now();
      const duration = 450;
      const fmt = v => {
        const body = hasEuro && typeof formatEuro === 'function'
          ? (signed && typeof formatSignedEuro === 'function' ? formatSignedEuro(v) : formatEuro(v))
          : Math.round(v).toLocaleString('es-ES');
        return prefix + body;
      };
      const tick = now => {
        if (!el.isConnected) return;
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = t >= 1 ? finalText : fmt(from + (to - from) * eased);
        if (t < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-budget-month-select], #btn-cal-prev-month, #btn-cal-next-month')) return;
    const before = captureCounts();
    setTimeout(() => animateCounts(before), 70);
    setTimeout(() => animateCounts(before), 260);
  }, true);

  /* ---------- 10 · Tilde breve al guardar, donde tocaste ---------- */
  let lastTap = null;
  document.addEventListener('pointerdown', e => {
    lastTap = { x: e.clientX, y: e.clientY, at: Date.now() };
  }, true);
  const SAVE_RE = /guardad|actualizad|cread|añadid|agregad|aplicad|registrad/i;
  function showSaveCheck(message) {
    const now = Date.now();
    const x = lastTap && now - lastTap.at < 4000 ? lastTap.x : window.innerWidth / 2;
    const y = lastTap && now - lastTap.at < 4000 ? lastTap.y : window.innerHeight - 120;
    const pill = document.createElement('div');
    pill.className = 'v155-save-check';
    pill.setAttribute('role', 'status');
    pill.innerHTML = `<span class="v155-save-tick" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m4.5 12.5 5 5 10-11"/></svg></span><span class="v155-save-msg"></span>`;
    pill.querySelector('.v155-save-msg').textContent = message;
    pill.style.left = Math.min(Math.max(12, x - 20), window.innerWidth - 240) + 'px';
    pill.style.top = Math.max(12, y - 56) + 'px';
    document.body.appendChild(pill);
    requestAnimationFrame(() => pill.classList.add('show'));
    setTimeout(() => {
      pill.classList.remove('show');
      setTimeout(() => pill.remove(), reducedMotion() ? 0 : 220);
    }, 1600);
  }
  const originalToast = typeof window.showToast === 'function' ? window.showToast : null;
  if (originalToast) {
    window.showToast = function (msg) {
      if (typeof msg === 'string' && SAVE_RE.test(msg) && !document.body.classList.contains('app-gated')) {
        showSaveCheck(msg);
        return;
      }
      return originalToast.call(this, msg);
    };
  }

  /* ---------- Arranque y observador ---------- */
  let scheduled = false;
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      ensureFocusButton();
      ensureSheetControls();
      replaceEmojis($('main.container'));
      replaceEmojis($('#modal-root'));
      if (focusOn) markFocusKeep();
    });
  }
  function start() {
    applyTimeBg();
    decorate();
    const observer = new MutationObserver(decorate);
    observer.observe(document.body, { subtree: true, childList: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
