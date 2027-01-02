// =========================================================
// THEME & CUSTOMIZATION ENGINE
// =========================================================
function parseHexColor(hex) {
  if (!hex || typeof hex !== 'string') return null;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return '#' + clean.toUpperCase();
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const srgb = [r, g, b].map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function isColorLight(hex) {
  return contrastRatio(hex, '#0F172A') >= contrastRatio(hex, '#FFFFFF');
}


function prefersReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
function animateMonthChange(container, direction = 1) {
  if (!container) return;
  if (prefersReducedMotion()) { container.classList.remove('month-slide-left','month-slide-right'); return; }
  container.classList.remove('month-slide-left','month-slide-right'); void container.offsetWidth;
  container.classList.add(Number(direction)<0?'month-slide-left':'month-slide-right');
  setTimeout(()=>container.classList.remove('month-slide-left','month-slide-right'),340);
}
function renderCategoryIconSvg(label, size = 18) {
  const s = String(label || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let p = '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>';
  if (/alquiler|vivienda|hogar|casa|hipoteca/.test(s)) p = '<path d="M3 11 12 4l9 7M5 10v10h14V10M9 20v-6h6v6"/>';
  else if (/comida|aliment|supermercado|restaurante/.test(s)) p = '<path d="M4 3v7m3-7v7M4 7h3m-1.5 3v11M14 3v18m0-18c4 2 5 6 0 8"/>';
  else if (/transporte|coche|gasolina|viaje/.test(s)) p = '<path d="m5 16-1-5 2-5h12l2 5-1 5M5 16h14v4H5zM7 11h10"/>';
  else if (/salud|medic|farmac/.test(s)) p = '<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/><path d="M12 8v7m-3.5-3.5h7"/>';
  else if (/ocio|entreten|deporte|gimnas/.test(s)) p = '<path d="M7 4h10v5a5 5 0 0 1-10 0V4Zm5 10v6m-4 0h8M7 6H4v2a4 4 0 0 0 4 4m9-6h3v2a4 4 0 0 1-4 4"/>';
  else if (/servicio|luz|agua|internet|telefono/.test(s)) p = '<path d="m13 2-8 11h6l-1 9 9-12h-6l1-8Z"/>';
  else if (/ahorro|objetivo|emergencia/.test(s)) p = '<circle cx="12" cy="12" r="8"/><path d="M12 7v10m-4-4 4 4 4-4"/>';
  else if (/educacion|formacion|libro/.test(s)) p = '<path d="M3 5.5A3.5 3.5 0 0 1 6.5 2H21v17H6.5A3.5 3.5 0 0 0 3 22V5.5Z"/><path d="M3 6h18"/>';
  else if (/tecnologia|electron/.test(s)) p = '<rect x="4" y="3" width="16" height="13" rx="2"/><path d="M2 20h20m-13-4-1 4m7-4 1 4"/>';
  else if (/inversion|financ/.test(s)) p = '<path d="m3 17 6-6 4 3 8-9m-6 0h6v6"/>';
  return '<svg class="ico category-icon-svg" style="width:' + size + 'px;height:' + size + 'px;flex:0 0 ' + size + 'px" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

function hexAlpha(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* v263: mezcla dos colores hex (weight = peso del segundo) para que
   la barra de estado siga el fondo real de la app. */
function blendHexColors(baseHex, tintHex, weight) {
  const base = parseHexColor(baseHex);
  const tint = parseHexColor(tintHex);
  if (!base) return tint || '#0F172A';
  if (!tint) return base;
  const w = Math.min(1, Math.max(0, Number(weight) || 0));
  const a = hexToRgb(base), b = hexToRgb(tint);
  const mix = (x, y) => Math.round(x + (y - x) * w).toString(16).padStart(2, '0');
  return ('#' + mix(a.r, b.r) + mix(a.g, b.g) + mix(a.b, b.b)).toUpperCase();
}

function resolveThemePaletteSnapshot() {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isOled = customization.themeMode === 'OLED_BLACK';
  const isDark = isOled || customization.themeMode === 'DARK' || (customization.themeMode === 'SYSTEM' && prefersDark);
  const pal = PALETTES[customization.palette] || PALETTES.INDIGO_EMERALD;
  const fullTheme = FULL_THEMES[customization.fullTheme] || null;
  const fullThemeColors = fullTheme ? fullTheme[isDark ? 'dark' : 'light'] : null;

  const customBtnHex = parseHexColor(customization.customButtonColorHex);
  const customPosHex = parseHexColor(customization.customPositiveColorHex);
  const customNegHex = parseHexColor(customization.customNegativeColorHex);
  const customNumHex = parseHexColor(customization.customNumberColorHex);
  const customTextHex = parseHexColor(customization.customTextColorHex);
  const customCardHex = parseHexColor(customization.customCardColorHex);
  const customPageHex = parseHexColor(customization.customPageBgColorHex);
  const customAccHex = parseHexColor(customization.customAccentColorHex);

  const primary = customBtnHex || (isDark ? pal.dark.primary : pal.light.primary);
  // Semantic green ONLY for positive values (unless user explicitly overrides it)
  const secondary = customPosHex || fullThemeColors?.secondary || (isDark ? '#34D399' : '#059669');
  const secondaryVibrant = customPosHex || fullThemeColors?.secondary || '#34D399';
  // Semantic red ONLY for real alerts/errors (unless user explicitly overrides it)
  const rose = customNegHex || (isDark ? '#F87171' : '#DC2626');
  const roseVibrant = customNegHex || '#F87171';
  // Harmonize non-semantic accent token to the single active accent (unless user explicitly overrides it)
  const violet = customAccHex || primary;
  const textMain = customTextHex || fullThemeColors?.textMain || (isDark ? '#F8FAFC' : '#0F172A');
  const cardBg = isOled ? (customCardHex || '#050505') : (customCardHex || fullThemeColors?.cardBg || (isDark ? '#111827' : '#FFFFFF'));
  const pageBg = isOled ? (customPageHex || '#000000') : (customPageHex || fullThemeColors?.pageBg || (isDark ? '#0B1120' : '#F4F6F9'));

  return {
    isDark, isOled, pal, fullThemeColors,
    customBtnHex, customPosHex, customNegHex, customNumHex,
    customTextHex, customCardHex, customPageHex, customAccHex,
    primary, secondary, secondaryVibrant, rose, roseVibrant, violet,
    textMain, cardBg, pageBg
  };
}

function applyCustomizationStyles() {
  const t = resolveThemePaletteSnapshot();
  const {
    isDark, isOled, pal, fullThemeColors,
    customBtnHex, customPosHex, customNegHex, customNumHex,
    customTextHex, customCardHex, customAccHex,
    primary, secondary, secondaryVibrant, rose, roseVibrant, violet,
    textMain, cardBg, pageBg
  } = t;

  const onPrimary = isColorLight(primary) ? '#0F172A' : '#FFFFFF';
  const primaryHover = customBtnHex ? primary : (isDark ? pal.dark.primary : pal.light.primaryHover);
  const primaryTint = customBtnHex ? hexAlpha(customBtnHex, isDark ? 0.22 : 0.11) : (isDark ? hexAlpha(primary, 0.20) : hexAlpha(primary, 0.10));
  const primaryBorder = customBtnHex ? hexAlpha(customBtnHex, isDark ? 0.45 : 0.28) : (isDark ? hexAlpha(primary, 0.42) : hexAlpha(primary, 0.26));

  const secondaryBg = (customPosHex || fullThemeColors?.secondary) ? hexAlpha(secondary, isDark ? 0.20 : 0.10) : (isDark ? 'rgba(52, 211, 153, 0.14)' : '#ECFDF5');
  const secondaryBorder = (customPosHex || fullThemeColors?.secondary) ? hexAlpha(secondary, isDark ? 0.42 : 0.28) : (isDark ? 'rgba(52, 211, 153, 0.34)' : '#A7F3D0');
  const roseBg = customNegHex ? hexAlpha(rose, isDark ? 0.22 : 0.09) : (isDark ? 'rgba(248, 113, 113, 0.14)' : '#FEF2F2');
  const violetBg = customAccHex ? hexAlpha(violet, isDark ? 0.22 : 0.10) : primaryTint;
  const violetText = customAccHex ? violet : primary;

  // Guaranteed WCAG AA >= 4.5:1 contrast for secondary & subtle labels in both light and dark modes
  const textMuted = customTextHex ? hexAlpha(textMain, 0.78) : (fullThemeColors?.textMuted || (isDark ? '#A9B7CA' : '#475569'));
  const textSubtle = customTextHex ? hexAlpha(textMain, 0.64) : (fullThemeColors?.textMuted ? hexAlpha(fullThemeColors.textMuted, 0.82) : (isDark ? '#8B9BB2' : '#5B6B82'));

  const cardIsDark = !isColorLight(cardBg);
  const bgSubtle = (customCardHex || fullThemeColors)
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 90%, #ffffff)` : `color-mix(in srgb, ${cardBg} 95%, #0f172a)`)
    : (isDark ? '#1A2436' : '#F6F8FB');
  const borderCol = (customCardHex || fullThemeColors)
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 78%, #ffffff)` : `color-mix(in srgb, ${cardBg} 84%, #0f172a)`)
    : (isDark ? '#243247' : '#E2E8F0');
  const borderStrong = (customCardHex || fullThemeColors)
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 64%, #ffffff)` : `color-mix(in srgb, ${cardBg} 72%, #0f172a)`)
    : (isDark ? '#33465E' : '#CBD5E1');

  const root = document.documentElement.style;
  document.documentElement.setAttribute('data-theme', isOled ? 'oled' : (isDark ? 'dark' : 'light'));
  document.documentElement.classList.toggle('is-dark', isDark);
  document.documentElement.classList.toggle('is-oled', isOled);
  const fontScaleRaw = normalizeFontScale ? normalizeFontScale(customization.fontScale) : (customization.fontScale || 'MD');
  const fontScaleAttr = fontScaleRaw === 'SM' ? 'sm' : (fontScaleRaw === 'LG' ? 'lg' : 'md');
  const fontKey = (typeof FONT_FAMILIES !== 'undefined' && FONT_FAMILIES[customization.fontFamily]) ? customization.fontFamily : 'DEFAULT';
  const fontMeta = typeof FONT_FAMILIES !== 'undefined' ? FONT_FAMILIES[fontKey] : null;
  const seasonalKey = (typeof SEASONAL_THEMES !== 'undefined' && SEASONAL_THEMES[customization.seasonalTheme]) ? customization.seasonalTheme : 'NONE';
  const densityRaw = String(customization?.densityMode || 'COMFORTABLE').toUpperCase();
  const densityAttr = densityRaw === 'COMPACT' ? 'compact' : 'comfortable';
  document.documentElement.setAttribute('data-density', densityAttr);
  document.documentElement.setAttribute('data-font-scale', fontScaleAttr);
  document.documentElement.setAttribute('data-font-family', fontKey.toLowerCase());
  document.documentElement.setAttribute('data-seasonal-theme', seasonalKey.toLowerCase());
  document.documentElement.setAttribute('data-full-theme', (customization.fullTheme || 'NONE').toLowerCase());
  if (fontMeta && fontMeta.stack) {
    root.setProperty('--app-font-family', fontMeta.stack);
  }

  root.setProperty('--primary', primary);
  root.setProperty('--primary-hover', primaryHover);
  root.setProperty('--on-primary', onPrimary);
  root.setProperty('--primary-tint', primaryTint);
  root.setProperty('--primary-border', primaryBorder);

  root.setProperty('--secondary', secondary);
  root.setProperty('--secondary-vibrant', secondaryVibrant);
  root.setProperty('--secondary-bg', secondaryBg);
  root.setProperty('--secondary-border', secondaryBorder);

  root.setProperty('--rose', rose);
  root.setProperty('--rose-vibrant', roseVibrant);
  root.setProperty('--rose-bg', roseBg);

  root.setProperty('--violet', violet);
  root.setProperty('--violet-vibrant', customAccHex || primary);
  root.setProperty('--violet-bg', violetBg);
  root.setProperty('--violet-text', violetText);

  root.setProperty('--bg-page', pageBg);
  root.setProperty('--bg-card', cardBg);
  root.setProperty('--bg-subtle', bgSubtle);
  root.setProperty('--border', borderCol);
  root.setProperty('--border-strong', borderStrong);
  root.setProperty('--text-main', textMain);
  root.setProperty('--text-muted', textMuted);
  root.setProperty('--text-subtle', textSubtle);

  root.setProperty('--num-color', customNumHex || 'inherit');
  root.setProperty('--ledger-num-color', (customNumHex && isColorLight(customNumHex)) ? customNumHex : 'inherit');

  // Cohesive monochromatic + neutral slate chart ramp derived from single accent (no rainbow clashes)
  root.setProperty('--chart-c2', fullThemeColors?.chart?.[0] || (isDark ? `color-mix(in srgb, ${primary} 68%, #94a3b8)` : `color-mix(in srgb, ${primary} 68%, #cbd5e1)`));
  root.setProperty('--chart-c3', fullThemeColors?.chart?.[1] || (isDark ? '#94A3B8' : '#475569'));
  root.setProperty('--chart-c4', fullThemeColors?.chart?.[2] || '#64748B');
  root.setProperty('--chart-c5', fullThemeColors?.chart?.[3] || (isDark ? '#475569' : '#94A3B8'));
  root.setProperty('--chart-c6', fullThemeColors?.chart?.[3] || (isDark ? '#334155' : '#CBD5E1'));

  root.setProperty('--radius-sm', '10px');
  root.setProperty('--radius-md', '12px');
  root.setProperty('--radius-lg', '16px');
  root.setProperty('--radius-xl', '20px');
  root.setProperty('--radius-card', '16px');
  root.setProperty('--card-pad', '1.15rem');

  // Background layer
  const bgLayer = document.getElementById('bg-layer');
  const bgImg = document.getElementById('bg-layer-image');
  const bgOverlay = document.getElementById('bg-layer-overlay');
  bgImg.style.display = 'none';
  bgOverlay.style.display = 'none';

  const isGated = document.body.classList.contains('app-gated');
  const hasWallpaperActive = !isGated && customization.backgroundMode === 'IMAGE' && Boolean(customization.wallpaperDataUrl || customization.wallpaperSourceUrl);
  document.body.classList.toggle('has-wallpaper', hasWallpaperActive);
  document.body.classList.toggle('has-ambient-glass', !isGated && !hasWallpaperActive);

  if (hasWallpaperActive) {
    bgLayer.style.background = '';
    const src = customization.wallpaperDataUrl || customization.wallpaperSourceUrl;
    bgImg.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`;
    bgImg.style.display = 'block';
    bgOverlay.style.display = 'block';
    bgOverlay.style.opacity = String(clamp(customization.wallpaperOverlayAlpha, 0, 0.92));
  } else if (!isGated) {
    const seasonalKey = (typeof SEASONAL_THEMES !== 'undefined' && SEASONAL_THEMES[customization.seasonalTheme]) ? customization.seasonalTheme : 'NONE';
    const ambientSecondary = seasonalKey === 'NAVIDAD'
      ? (isDark ? '#22C55E' : '#15803D')
      : seasonalKey === 'VERANO'
        ? (isDark ? '#FBBF24' : '#F59E0B')
        : secondary;
    // v155: el fondo según la hora es optativo (apagado por defecto).
    let v155TimeBg = false;
    try { v155TimeBg = JSON.parse(localStorage.getItem('economia-visual-v155') || '{}').timeBg === true; } catch (_) {}
    bgLayer.style.background = buildTimeOfDayAmbientGradient(primary, ambientSecondary, pageBg, isDark, customization.backgroundMode === 'GRADIENT', v155TimeBg ? null : 12);
    bgImg.style.backgroundImage = '';
  } else {
    bgLayer.style.background = '';
    bgImg.style.backgroundImage = '';
  }

  // Header & entry gate logo + dynamic SVG favicon + PWA theme-color
  renderBrandLogo(document.getElementById('header-app-logo'));
  renderBrandLogo(document.getElementById('entry-gate-logo'));
  const entryGateEl = document.getElementById('entry-gate');
  if (entryGateEl) {
    entryGateEl.style.setProperty('--entry-accent', primary);
    entryGateEl.style.setProperty('--entry-on-accent', onPrimary);
  }
  /* v263: theme-color = fondo de página del tema activo (foto,
     tema completo, OLED, claro/oscuro/sistema), no el acento: la
     barra de estado de Android queda a juego con la app. Con el
     fondo según la hora activo se tiñe levemente por fase; esta
     función ya se reaplica al cambiar tema/foto/sistema y cada
     10 min desde visual-v155 cuando el fondo horario está activo. */
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    let statusBarColor = parseHexColor(pageBg) || '#0F172A';
    let timeBgOn = false;
    try { timeBgOn = JSON.parse(localStorage.getItem('economia-visual-v155') || '{}').timeBg === true; } catch (_) {}
    if (timeBgOn && !hasWallpaperActive && !isGated) {
      const hour = new Date().getHours();
      if (hour >= 6 && hour < 12) statusBarColor = blendHexColors(statusBarColor, primary, 0.12);
      else if (hour >= 12 && hour < 18) statusBarColor = blendHexColors(statusBarColor, primary, 0.08);
      else if (hour >= 18 && hour < 22) statusBarColor = blendHexColors(statusBarColor, secondary, 0.14);
      else statusBarColor = blendHexColors(statusBarColor, '#000000', isDark ? 0.18 : 0.06);
    }
    metaTheme.setAttribute('content', statusBarColor);
  }
  const faviconEl = document.getElementById('favicon-svg') || document.querySelector('link[rel="icon"][type="image/svg+xml"]');
  if (faviconEl) {
    faviconEl.setAttribute('href', buildThemedFaviconDataUrl(primary, onPrimary, customization.iconShape === 'CIRCLE'));
  }
  if (typeof resetAutoPrivacyIdleTimer === 'function') resetAutoPrivacyIdleTimer();
}

function buildTimeOfDayAmbientGradient(primaryHex, secondaryHex, pageBgHex, isDark, strongMode = false, hourOverride = null) {
  const hour = (hourOverride !== null && Number.isFinite(Number(hourOverride)))
    ? Number(hourOverride)
    : new Date().getHours();
  // Subtle shift by time of day: morning (6-11), afternoon (12-17), evening (18-21), night (22-5)
  let x1 = 16, y1 = 12, x2 = 86, y2 = 86, tintBoost = 1;
  if (hour >= 6 && hour < 12) {
    x1 = 14; y1 = 8; x2 = 88; y2 = 72; tintBoost = 1.0;
  } else if (hour >= 12 && hour < 18) {
    x1 = 82; y1 = 10; x2 = 18; y2 = 88; tintBoost = 1.06;
  } else if (hour >= 18 && hour < 22) {
    x1 = 22; y1 = 18; x2 = 84; y2 = 78; tintBoost = 1.12;
  } else {
    x1 = 50; y1 = 6; x2 = 82; y2 = 92; tintBoost = 0.85;
  }
  const baseA = (isDark ? (strongMode ? 0.24 : 0.16) : (strongMode ? 0.16 : 0.10)) * tintBoost;
  const secA = (isDark ? (strongMode ? 0.14 : 0.085) : (strongMode ? 0.11 : 0.06)) * tintBoost;
  const cPrimary = hexAlpha(primaryHex, Math.min(0.28, baseA));
  const cSec = hexAlpha(secondaryHex, Math.min(0.18, secA));
  const cTrail = hexAlpha(primaryHex, Math.min(0.14, baseA * 0.48));
  return [
    `radial-gradient(68% 48% at ${x1}% ${y1}%, ${cPrimary} 0%, transparent 72%)`,
    `radial-gradient(56% 42% at ${x2}% ${y2}%, ${cSec} 0%, transparent 70%)`,
    `linear-gradient(180deg, ${cTrail} 0%, ${pageBgHex} 56%, ${pageBgHex} 100%)`
  ].join(', ');
}

function buildThemedFaviconDataUrl(primaryHex, inkHex = '#FFFFFF', isCircle = false) {
  const safePrimary = parseHexColor(primaryHex) || '#4F46E5';
  const safeInk = parseHexColor(inkHex) || '#FFFFFF';
  const radius = isCircle ? 32 : 16;
  const { r, g, b } = hexToRgb(safePrimary);
  const endHex = `#${Math.max(0, Math.round(r * 0.72)).toString(16).padStart(2, '0')}${Math.max(0, Math.round(g * 0.72)).toString(16).padStart(2, '0')}${Math.max(0, Math.round(b * 0.72)).toString(16).padStart(2, '0')}`.toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${safePrimary}"/><stop offset="100%" stop-color="${endHex}"/></linearGradient></defs><rect width="64" height="64" rx="${radius}" fill="url(#g)"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="800" font-size="34" fill="${safeInk}">€</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildEmptyStateIllustrationSvg(kind) {
  const baseStart = '<svg class="empty-illust-svg" viewBox="0 0 120 84" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
  const end = '</svg>';
  if (kind === 'presupuesto') {
    return `${baseStart}
      <ellipse cx="60" cy="70" rx="44" ry="8" fill="var(--primary)" opacity="0.1"/>
      <rect x="24" y="18" width="72" height="48" rx="10" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.35"/>
      <circle cx="48" cy="42" r="14" fill="var(--primary)" opacity="0.18"/>
      <path d="M48 28a14 14 0 0 1 13.4 10H48V28z" fill="var(--primary)" opacity="0.72"/>
      <rect x="68" y="31" width="18" height="5" rx="2.5" fill="var(--primary)" opacity="0.5"/>
      <rect x="68" y="41" width="14" height="5" rx="2.5" fill="var(--text-muted)" opacity="0.3"/>
      <rect x="68" y="51" width="16" height="5" rx="2.5" fill="var(--text-muted)" opacity="0.22"/>
    ${end}`;
  }
  if (kind === 'deudas') {
    return `${baseStart}
      <ellipse cx="60" cy="70" rx="44" ry="8" fill="var(--primary)" opacity="0.1"/>
      <rect x="22" y="22" width="76" height="42" rx="9" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.35"/>
      <rect x="22" y="32" width="76" height="8" fill="var(--primary)" opacity="0.2"/>
      <rect x="31" y="48" width="24" height="5" rx="2.5" fill="var(--primary)" opacity="0.55"/>
      <circle cx="84" cy="50" r="8" fill="var(--secondary)" opacity="0.22"/>
      <path d="M80 50l2.8 2.8L88 47.5" stroke="var(--secondary)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    ${end}`;
  }
  if (kind === 'ahorro') {
    return `${baseStart}
      <ellipse cx="60" cy="70" rx="44" ry="8" fill="var(--primary)" opacity="0.1"/>
      <path d="M36 52c0-13 10.7-22 24-22s24 9 24 22c0 8-5 14-14 14H50c-9 0-14-6-14-14z" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.4"/>
      <rect x="50" y="36" width="20" height="4" rx="2" fill="var(--primary)" opacity="0.45"/>
      <circle cx="60" cy="19" r="8" fill="var(--primary)" opacity="0.82"/>
      <text x="60" y="22.5" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="10" fill="var(--on-primary)">€</text>
      <circle cx="48" cy="49" r="2.2" fill="var(--primary)" opacity="0.5"/>
    ${end}`;
  }
  if (kind === 'nominas') {
    return `${baseStart}
      <ellipse cx="60" cy="70" rx="42" ry="8" fill="var(--primary)" opacity="0.1"/>
      <rect x="34" y="14" width="52" height="54" rx="8" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.35"/>
      <path d="M68 14v14h18" fill="var(--primary)" opacity="0.16"/>
      <rect x="43" y="32" width="34" height="4.5" rx="2.2" fill="var(--primary)" opacity="0.55"/>
      <rect x="43" y="42" width="26" height="4" rx="2" fill="var(--text-muted)" opacity="0.3"/>
      <rect x="43" y="51" width="30" height="4" rx="2" fill="var(--text-muted)" opacity="0.22"/>
      <circle cx="80" cy="54" r="10" fill="var(--primary)" opacity="0.88"/>
      <path d="M76 54h8M80 50v8" stroke="var(--on-primary)" stroke-width="2" stroke-linecap="round"/>
    ${end}`;
  }
  // calendario
  return `${baseStart}
    <ellipse cx="60" cy="70" rx="44" ry="8" fill="var(--primary)" opacity="0.1"/>
    <rect x="26" y="20" width="68" height="46" rx="9" fill="var(--bg-card)" stroke="var(--primary)" stroke-width="2" stroke-opacity="0.35"/>
    <rect x="26" y="20" width="68" height="12" rx="9" fill="var(--primary)" opacity="0.22"/>
    <line x1="44" y1="15" x2="44" y2="25" stroke="var(--primary)" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="76" y1="15" x2="76" y2="25" stroke="var(--primary)" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="36" y="40" width="9" height="8" rx="2.5" fill="var(--primary)" opacity="0.25"/>
    <rect x="50" y="40" width="9" height="8" rx="2.5" fill="var(--primary)" opacity="0.65"/>
    <rect x="64" y="40" width="9" height="8" rx="2.5" fill="var(--text-muted)" opacity="0.2"/>
    <rect x="36" y="52" width="9" height="8" rx="2.5" fill="var(--text-muted)" opacity="0.2"/>
    <rect x="50" y="52" width="9" height="8" rx="2.5" fill="var(--secondary)" opacity="0.5"/>
    <rect x="64" y="52" width="9" height="8" rx="2.5" fill="var(--primary)" opacity="0.4"/>
  ${end}`;
}

const CELEBRATIONS_SEEN_KEY = 'finanzas_celebrations_seen_v1';

function readSeenCelebrations() {
  try {
    const raw = localStorage.getItem(CELEBRATIONS_SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function triggerAchievementCelebration(achievementKey, message) {
  if (!achievementKey) return false;
  const seen = readSeenCelebrations();
  if (seen.includes(achievementKey)) return false;
  seen.push(achievementKey);
  try {
    localStorage.setItem(CELEBRATIONS_SEEN_KEY, JSON.stringify(seen.slice(-120)));
  } catch (_) {}
  if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('celebrations');

  showToast(message || '¡Logro completado!');

  if (typeof prefersReducedMotion === 'function' && prefersReducedMotion()) return true;
  if (typeof document === 'undefined' || !document.body) return true;

  let host = document.getElementById('confetti-layer');
  if (!host) {
    host = document.createElement('div');
    host.id = 'confetti-layer';
    host.className = 'confetti-layer';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
  }
  const styles = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  const primaryCol = (styles?.getPropertyValue('--primary') || '').trim() || '#4F46E5';
  const secCol = (styles?.getPropertyValue('--secondary') || '').trim() || '#10B981';
  const palette = [primaryCol, secCol, '#F59E0B', '#38BDF8', '#E2E8F0'];

  const frag = document.createDocumentFragment();
  for (let i = 0; i < 28; i++) {
    const p = document.createElement('span');
    p.className = 'confetti-piece';
    const leftPct = 10 + (i / 27) * 80 + ((i % 3) - 1) * 2.5;
    const dx = ((i % 2 === 0 ? 1 : -1) * (18 + (i % 5) * 14)).toFixed(0);
    const rot = (180 + (i % 6) * 95).toFixed(0);
    const delay = (i * 18).toFixed(0);
    p.style.left = `${leftPct.toFixed(1)}%`;
    p.style.background = palette[i % palette.length];
    p.style.setProperty('--dx', `${dx}px`);
    p.style.setProperty('--rot', `${rot}deg`);
    p.style.animationDelay = `${delay}ms`;
    frag.appendChild(p);
  }
  host.innerHTML = '';
  host.appendChild(frag);
  setTimeout(() => {
    if (host) host.innerHTML = '';
  }, 1850);
  return true;
}

function renderBrandLogo(el) {
  if (!el) return;
  el.classList.toggle('circle', customization.iconShape === 'CIRCLE');
  const imgUrl = customization.customIconDataUrl || customization.customIconSourceUrl;
  if (customization.appIconMode === 'CUSTOM_IMAGE' && imgUrl) {
    el.innerHTML = '';
    const img = document.createElement('img');
    img.src = imgUrl;
    img.alt = 'Icono de la app';
    el.appendChild(img);
  } else if (customization.appIconMode === 'VECTOR_ICON') {
    const vec = VECTOR_ICONS[customization.vectorIcon] || VECTOR_ICONS.WALLET;
    el.innerHTML = `<svg class="ico" style="width:22px;height:22px" viewBox="0 0 24 24" fill="currentColor"><path d="${vec.path}"/></svg>`;
  } else {
    el.textContent = '€';
  }
}

// =========================================================
// HELPERS & TOAST / DIALOGS
// =========================================================
let toastTimer = null;
let toastAction = null;
function hideToast() {
  const el = document.getElementById('toast');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = null;
  toastAction = null;
  if (el) {
    el.classList.remove('show');
    el.classList.remove('has-action');
    el.replaceChildren();
  }
}
/* v253: toast global con acción opcional. Sin opciones se comporta
   como siempre (3 s); con Deshacer dura 5 s y el botón es tocable. */
function showToast(msg, options = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  if (toastTimer) clearTimeout(toastTimer);
  const actionLabel = options && typeof options.onAction === 'function'
    ? String(options.actionLabel || 'Deshacer') : '';
  toastAction = actionLabel ? options.onAction : null;
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-atomic', 'true');
  el.classList.toggle('has-action', Boolean(actionLabel));
  el.replaceChildren();
  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = String(msg ?? '');
  el.appendChild(text);
  if (actionLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.onclick = () => {
      const fn = toastAction;
      hideToast();
      if (typeof fn === 'function') fn();
    };
    el.appendChild(btn);
  }
  el.classList.add('show');
  const duration = Number(options?.duration) > 0
    ? Number(options.duration) : (actionLabel ? 5000 : 3000);
  toastTimer = setTimeout(hideToast, duration);
}
function showUndoToast(msg, onUndo) {
  const scopeAtShow = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  showToast(msg, {
    actionLabel: 'Deshacer',
    duration: 5000,
    onAction: () => {
      if (scopeAtShow && typeof getUiScopeKey === 'function'
          && getUiScopeKey() !== scopeAtShow) {
        showToast('Cambió el acceso compartido; ese deshacer ya no aplica.');
        return;
      }
      if (typeof onUndo === 'function') onUndo();
    }
  });
}

/* Lote C: token de generación de modales. Cada apertura toma un token;
   cerrar (o abrir otro) lo invalida. Los callbacks diferidos que
   reabren/repintan un modal (redibujos de Ajustes, confirmaciones,
   guardados async) comprueban su token antes de tocar el DOM: así un
   modal cerrado no resucita como «fantasma» tras un snapshot tardío. */
let modalGeneration = 0;
let modalReturnFocusEl = null;
function nextModalToken() {
  modalGeneration += 1;
  const active = document.activeElement;
  if (active && active !== document.body && !active.closest?.('#modal-root')) {
    modalReturnFocusEl = active;
  }
  return modalGeneration;
}
function currentModalToken() { return modalGeneration; }
function isModalTokenCurrent(token) { return token === modalGeneration; }
function invalidateModalToken() { modalGeneration += 1; return modalGeneration; }

/* v260: el teclado no se reabre solo. En Android cerrar el teclado
   (atrás / flecha abajo) deja el campo enfocado; si después un
   repintado recrea ese campo y le devuelve el foco con focus(), el
   teclado vuelve a abrirse sin que Julian lo pida. Se registra el
   cierre (visualViewport crece, toque fuera o salida del campo) y
   ninguna restauración automática de foco vuelve a ese campo hasta
   que Julian lo toque de nuevo. */
function isKeyboardEditable(el) {
  if (!el || el === document.body) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  return !['hidden', 'checkbox', 'radio', 'file', 'color', 'range',
    'button', 'submit', 'reset', 'image'].includes(String(el.type || 'text').toLowerCase());
}
function editableFocusKey(el) {
  if (!el) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  if (el.dataset && Object.keys(el.dataset).length) {
    return Object.keys(el.dataset).slice(0, 2)
      .map(k => `[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(String(el.dataset[k]))}"]`).join('');
  }
  return null;
}
let keyboardDismissedFocusKey = null;
let lastModalEditableFocus = null;
function markKeyboardDismissed(el) {
  const key = editableFocusKey(el);
  if (key) keyboardDismissedFocusKey = key;
}
function clearKeyboardDismissed(el) {
  const key = editableFocusKey(el);
  if (key && key === keyboardDismissedFocusKey) keyboardDismissedFocusKey = null;
}
function shouldSuppressFocusRestore(elOrKey) {
  const key = typeof elOrKey === 'string' ? elOrKey : editableFocusKey(elOrKey);
  return Boolean(key && key === keyboardDismissedFocusKey);
}
function rememberModalEditableFocus(el) {
  if (!isKeyboardEditable(el) || !el.closest?.('#modal-root')) return;
  const key = editableFocusKey(el);
  if (!key) return;
  let selStart = null, selEnd = null;
  try { selStart = el.selectionStart; selEnd = el.selectionEnd; } catch (_) {}
  lastModalEditableFocus = { key, selStart, selEnd };
}
document.addEventListener('pointerdown', e => {
  const tapped = e.target?.closest?.('input, textarea, select, [contenteditable]');
  if (tapped && isKeyboardEditable(tapped)) { clearKeyboardDismissed(tapped); return; }
  const active = document.activeElement;
  if (isKeyboardEditable(active)) {
    const label = e.target?.closest?.('label');
    if (label && label.htmlFor && label.htmlFor === active.id) {
      clearKeyboardDismissed(active);
      return;
    }
    markKeyboardDismissed(active);
  }
}, true);
document.addEventListener('focusin', e => {
  if (isKeyboardEditable(e.target)) {
    clearKeyboardDismissed(e.target);
    rememberModalEditableFocus(e.target);
  } else if (e.target?.closest?.('#modal-root')) {
    lastModalEditableFocus = null;
  }
}, true);
document.addEventListener('input', e => {
  if (isKeyboardEditable(e.target)) {
    clearKeyboardDismissed(e.target);
    rememberModalEditableFocus(e.target);
  }
}, true);
document.addEventListener('focusout', e => {
  /* Salir del campo tocando otra cosa = teclado cerrado a propósito.
     Si el campo fue destruido por un repintado (isConnected false)
     no cuenta: ahí sí hay que devolverle el foco al recrearlo. */
  if (isKeyboardEditable(e.target) && e.target.isConnected
      && !isKeyboardEditable(e.relatedTarget)) {
    markKeyboardDismissed(e.target);
  }
}, true);
if (window.visualViewport) {
  let vvLastWidth = window.visualViewport.width;
  let vvLastHeight = window.visualViewport.height;
  let vvLowHeight = null;
  window.visualViewport.addEventListener('resize', () => {
    const w = window.visualViewport.width;
    const h = window.visualViewport.height;
    if (Math.abs(w - vvLastWidth) > 2) {
      vvLowHeight = null;
    } else {
      if (h < vvLastHeight - 90) vvLowHeight = h;
      else if (vvLowHeight !== null && h < vvLowHeight) vvLowHeight = h;
      const active = document.activeElement;
      if (isKeyboardEditable(active)
          && ((vvLowHeight !== null && h - vvLowHeight >= 90)
            || h - vvLastHeight >= 90)) {
        /* El viewport recuperó la altura del teclado: Julian lo
           cerró aunque el campo siga enfocado. */
        markKeyboardDismissed(active);
        vvLowHeight = null;
      }
    }
    vvLastWidth = w;
    vvLastHeight = h;
  });
}

/* Lote C: preservación genérica de foco y scrolls internos al repintar.
   Captura el elemento enfocado (por id o data-* estable), su selección
   y el scroll de cada contenedor interno identificable; tras el
   repintado los restaura si el elemento sigue existiendo. */
function captureUiFocusAndScrolls(root) {
  const scope = root || document;
  const active = document.activeElement;
  let focus = null;
  if (active && active !== document.body && scope.contains?.(active)
      && !shouldSuppressFocusRestore(active)) {
    const key = editableFocusKey(active);
    if (key) {
      focus = { key, value: 'value' in active ? active.value : null,
        selStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
        selEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null };
    }
  }
  const scrolls = [];
  scope.querySelectorAll?.('[id], .table-scroll, .budget-month-strip, .ai-chat-log').forEach(el => {
    if ((el.scrollTop > 0 || el.scrollLeft > 0) && (el.id || el.className)) {
      scrolls.push({ id: el.id || '', cls: String(el.className || '').split(' ')[0],
        top: el.scrollTop, left: el.scrollLeft });
    }
  });
  return { focus, scrolls, pageY: window.scrollY || 0 };
}
function restoreUiFocusAndScrolls(root, snap) {
  if (!snap) return;
  const scope = root || document;
  (snap.scrolls || []).forEach(s => {
    const el = s.id ? document.getElementById(s.id)
      : (s.cls ? scope.querySelector?.(`.${CSS.escape(s.cls)}`) : null);
    if (el) { el.scrollTop = s.top; el.scrollLeft = s.left; }
  });
  if (snap.focus && !shouldSuppressFocusRestore(snap.focus.key)) {
    let el = null;
    try { el = scope.querySelector?.(snap.focus.key); } catch (_) {}
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      if (snap.focus.selStart !== null && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(snap.focus.selStart, snap.focus.selEnd); } catch (_) {}
      }
    }
  }
}
function withUiPreserved(root, fn) {
  const snap = captureUiFocusAndScrolls(root);
  const out = fn();
  restoreUiFocusAndScrolls(root, snap);
  requestAnimationFrame(() => restoreUiFocusAndScrolls(root, snap));
  return out;
}

function closeModal() {
  // Lote C: invalidar el token primero; cualquier reapertura diferida
  // con el token viejo queda descartada.
  invalidateModalToken();
  // Invalidate the settings sheet before touching the DOM. This prevents a
  // pending cloud/UI callback from resurrecting it after another modal opens.
  if (typeof window._closeCustomSheet === 'function') {
    try { window._closeCustomSheet(); } catch (err) {
      console.warn('[modal lifecycle] settings close cleanup failed', err);
    }
  }
  window._closeCustomSheet = null;
  window._redrawCustomSheet = null;
  window.updateAppearanceSheetStatusBadge = null;
  const root = document.getElementById('modal-root');
  if (root) root.replaceChildren();
  try {
    document.querySelectorAll('#modal-root > .modal-backdrop, #modal-root > .sheet-backdrop, .modal-backdrop, .sheet-backdrop')
      .forEach(el => el.remove());
  } catch (_) {}
  lastModalEditableFocus = null;
  // Devolver el foco a quien abrió el modal, si sigue en pantalla.
  // v260: nunca a un campo editable, porque eso reabre el teclado
  // al cerrar el modal sin que Julian toque el campo.
  if (modalReturnFocusEl && modalReturnFocusEl.isConnected
      && !isKeyboardEditable(modalReturnFocusEl)
      && !document.body.classList.contains('app-lock-active')) {
    try { modalReturnFocusEl.focus({ preventScroll: true }); } catch (_) {}
  }
  modalReturnFocusEl = null;
}

/* Lote C: Escape cierra el modal abierto y el foco inicial entra en él.
   Se observa modal-root: cada backdrop nuevo toma token, recibe foco
   (primer control o la tarjeta) y queda etiquetado con el alcance. */
/* Lote C: aria-pressed genérico para chips/pills/toggles que marcan
   estado con clase (selected/is-active/active/on). */
function syncAriaPressed(root) {
  const scope = root && root.querySelectorAll ? root : document;
  scope.querySelectorAll('.choice-pill, .filter-pill, .chip, .switch-toggle, .toggle-chip, .cal-filter-chip, .cal-brush-chip').forEach(el => {
    const on = el.classList.contains('selected') || el.classList.contains('is-active')
      || el.classList.contains('active') || el.classList.contains('on');
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

let modalA11yObserverStarted = false;
function initModalA11yAndScopeWatch() {
  if (modalA11yObserverStarted) return;
  modalA11yObserverStarted = true;
  const root = document.getElementById('modal-root');
  if (root && typeof MutationObserver !== 'undefined') {
    new MutationObserver(mutations => {
      /* v260: si en el mismo lote salió un backdrop y entró otro, es
         un redibujo del mismo modal (drawSheet/draw reemplazan el
         innerHTML), no una apertura nueva. Antes cada redibujo
         enfocaba el primer input y el teclado se reabría solo tras
         cerrarlo. En redibujo solo se devuelve el foco al campo que
         Julian estaba editando, y solo si no cerró el teclado. */
      const removedBackdrop = mutations.some(m => Array.from(m.removedNodes || [])
        .some(n => n.nodeType === 1
          && (n.matches?.('.modal-backdrop, .sheet-backdrop')
            || n.querySelector?.('.modal-backdrop, .sheet-backdrop'))));
      root.querySelectorAll('.modal-backdrop, .sheet-backdrop').forEach(backdrop => {
        if (backdrop.dataset.loteCBound) return;
        backdrop.dataset.loteCBound = '1';
        backdrop.dataset.modalToken = String(nextModalToken());
        backdrop.dataset.uiScope = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
        const card = backdrop.querySelector('.modal-card, .sheet-card');
        if (card) {
          if (!card.hasAttribute('role')) card.setAttribute('role', 'dialog');
          card.setAttribute('aria-modal', 'true');
          if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
          const title = card.querySelector('.modal-title');
          if (title && !card.hasAttribute('aria-label') && !card.hasAttribute('aria-labelledby')) {
            if (!title.id) title.id = `modal-title-${backdrop.dataset.modalToken}`;
            card.setAttribute('aria-labelledby', title.id);
          }
        }
        syncAriaPressed(backdrop);
        // Foco inicial solo si el foco no está ya dentro del modal
        // (los redibujos internos no deben robarlo). v260: nunca al
        // primer input por defecto; los modales que quieren teclado
        // al abrir ya enfocan su campo explícitamente.
        if (!backdrop.contains(document.activeElement)) {
          let restoreEl = null;
          let restoreSel = null;
          if (removedBackdrop && lastModalEditableFocus
              && !shouldSuppressFocusRestore(lastModalEditableFocus.key)) {
            try { restoreEl = backdrop.querySelector(lastModalEditableFocus.key); } catch (_) {}
            if (restoreEl) restoreSel = lastModalEditableFocus;
          }
          const first = restoreEl
            || (removedBackdrop ? card
              : backdrop.querySelector('.modal-actions .btn-primary, .modal-actions .btn-danger') || card);
          if (first) requestAnimationFrame(() => {
            if (backdrop.isConnected && !backdrop.contains(document.activeElement)) {
              if (restoreEl && shouldSuppressFocusRestore(restoreEl)) return;
              try {
                first.focus({ preventScroll: true });
                if (restoreSel && restoreSel.selStart !== null
                    && typeof first.setSelectionRange === 'function') {
                  first.setSelectionRange(restoreSel.selStart, restoreSel.selEnd);
                }
              } catch (_) {}
            }
          });
        }
      });
    }).observe(root, { childList: true });
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const backdrop = document.querySelector('#modal-root .modal-backdrop, #modal-root .sheet-backdrop');
    if (!backdrop) return;
    // Confirmación: Escape = cancelar (dispara onCancel vía su botón).
    const cancelBtn = backdrop.querySelector('#confirm-cancel');
    if (cancelBtn) { e.preventDefault(); cancelBtn.click(); return; }
    e.preventDefault();
    closeModal();
  });
  startUiScopeWatcher();
}

/* Lote C: vigilante de alcance. Si cambia cuenta/vista/hogar/niveles/
   rol: se limpian los deshacer etiquetados y, si es una baja de
   acceso, se cierran overlays/historiales/modales abiertos sobre el
   alcance anterior. Corre por intervalo corto porque los cambios
   llegan por varios listeners; la comprobación es barata. */
let lastUiScopeKey = null;
let uiScopeWatcherTimer = null;
function closeScopeBoundOverlays() {
  ['v117-assistant-overlay', 'v116-search-overlay', 'v123-calc-overlay',
   'v125-templates-overlay'].forEach(id => document.getElementById(id)?.remove());
  if (typeof closeModal === 'function') closeModal();
  if (typeof closeQuickFabMenu === 'function') closeQuickFabMenu();
}
function checkUiScopeChange() {
  if (typeof document !== 'undefined' && document.hidden) return;
  if (typeof getUiScopeKey !== 'function') return;
  const next = getUiScopeKey();
  if (lastUiScopeKey === null) { lastUiScopeKey = next; return; }
  if (next === lastUiScopeKey) return;
  const prev = lastUiScopeKey;
  lastUiScopeKey = next;
  // Deshacer (global y asistente) quedan invalidados ante cualquier
  // cambio de alcance, también al subir de nivel.
  if (typeof clearUndoForScopeChange === 'function') clearUndoForScopeChange();
  hideToast();
  if (typeof window.__clearAssistantUndoForScope === 'function') {
    try { window.__clearAssistantUndoForScope(); } catch (_) {}
  }
  if (typeof uiScopeDowngraded === 'function' && uiScopeDowngraded(prev, next)) {
    closeScopeBoundOverlays();
  }
}
function startUiScopeWatcher() {
  if (uiScopeWatcherTimer) return;
  lastUiScopeKey = typeof getUiScopeKey === 'function' ? getUiScopeKey() : null;
  uiScopeWatcherTimer = setInterval(checkUiScopeChange, 700);
}

function showConfirmDialog({ title, message, confirmLabel = 'Confirmar', isDestructive = true, onConfirm, onCancel }) {
  const root = document.getElementById('modal-root');
  const token = nextModalToken();
  const scopeAtOpen = typeof getUiScopeKey === 'function' ? getUiScopeKey() : '';
  root.innerHTML = `
    <div class="modal-backdrop" id="confirm-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <div class="modal-title" id="confirm-title">${esc(title)}</div>
        <p style="font-size:0.88rem;color:var(--text-muted)">${esc(message)}</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="confirm-cancel" type="button">Cancelar</button>
          <button class="btn ${isDestructive ? 'btn-danger' : 'btn-primary'}" id="confirm-ok" type="button">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
  let settled = false;
  const cancelConfirm = () => {
    if (settled) return;
    settled = true;
    closeModal();
    if (typeof onCancel === 'function') onCancel();
  };
  document.getElementById('confirm-cancel').onclick = cancelConfirm;
  // Lote C: el toque debe EMPEZAR en el backdrop para cancelar; soltar
  // fuera tras empezar dentro de la tarjeta no cancela (móvil).
  const backdrop = document.getElementById('confirm-backdrop');
  let pressStartedOnBackdrop = false;
  backdrop.addEventListener('pointerdown', e => { pressStartedOnBackdrop = e.target === backdrop; });
  backdrop.addEventListener('touchstart', e => { pressStartedOnBackdrop = e.target === backdrop; }, { passive: true });
  backdrop.onclick = e => {
    if (e.target === backdrop && pressStartedOnBackdrop) cancelConfirm();
    pressStartedOnBackdrop = false;
  };
  document.getElementById('confirm-ok').onclick = () => {
    if (settled) return;
    settled = true;
    // Si el alcance cambió mientras el diálogo estaba abierto, la
    // confirmación ya no vale para los datos en pantalla.
    if (scopeAtOpen && typeof getUiScopeKey === 'function' && getUiScopeKey() !== scopeAtOpen) {
      closeModal();
      showToast('Cambió el acceso compartido; revisá de nuevo antes de confirmar.');
      if (typeof onCancel === 'function') onCancel();
      return;
    }
    closeModal();
    if (typeof onConfirm === 'function') onConfirm();
  };
  void token;
}


/* v290: gesto atrás. Una entrada guarda en el historial hace que el
   gesto/botón atrás llegue como popstate en vez de cerrar la PWA.
   Si hay modal u overlay abierto, atrás solo lo cierra (navegación
   interna intacta); sin nada abierto, pregunta ¿Desea salir? */
let backGuardStarted = false;
let backGuardExitConfirmed = false;
function pushBackGuard() {
  try { history.pushState({ economiaBackGuard: true }, '', window.location.href); } catch (_) {}
}
function closeTopOverlayForBack() {
  const confirmCancel = document.querySelector('#confirm-backdrop #confirm-cancel');
  if (confirmCancel) { confirmCancel.click(); return true; }
  if (document.querySelector('#modal-root .modal-backdrop, #modal-root .sheet-backdrop')) {
    closeModal(); return true;
  }
  /* v291: el asistente se cierra con su propio botón, no con remove():
     su cierre detiene el dictado por voz; borrar el nodo dejaba el
     micrófono escuchando y la orden podía enviarse con el chat cerrado. */
  const assistant = document.getElementById('v117-assistant-overlay');
  if (assistant) {
    const closeBtn = assistant.querySelector('#v117-close');
    if (closeBtn) closeBtn.click(); else assistant.remove();
    return true;
  }
  for (const id of ['v116-search-overlay','v123-calc-overlay','v125-templates-overlay']) {
    const el = document.getElementById(id);
    if (el) { el.remove(); return true; }
  }
  const dropdown = document.getElementById('toolbar-dropdown');
  if (dropdown && !dropdown.classList.contains('hidden')) {
    dropdown.classList.add('hidden'); return true;
  }
  const fabMenu = document.querySelector('.quick-fab-menu.open, #quick-fab-menu.open');
  if (fabMenu && typeof closeQuickFabMenu === 'function') { closeQuickFabMenu(); return true; }
  return false;
}
/* v297: en la PWA instalada no hay página anterior: tras consumir la
   entrada guarda estamos en la entrada inicial y history.back() es un
   no-op (por eso «Salir» no salía). En standalone se cierra la ventana
   de la app; en navegador se retrocede a la página anterior. Si el
   sistema no deja cerrar, se rearma la guarda y se avisa, en vez de
   dejar el botón muerto. */
function exitAppFromBackGuard() {
  backGuardExitConfirmed = true;
  const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
    || window.navigator.standalone === true;
  const tryClose = () => { try { window.close(); } catch (_) {} };
  const tryBack = () => { try { history.back(); } catch (_) {} };
  if (standalone) {
    tryClose();
    setTimeout(() => { if (document.visibilityState !== 'hidden') tryBack(); }, 350);
  } else {
    tryBack();
    setTimeout(() => { if (document.visibilityState !== 'hidden') tryClose(); }, 350);
  }
  setTimeout(() => {
    if (document.visibilityState === 'hidden') return;
    backGuardExitConfirmed = false;
    pushBackGuard();
    showToast('Android no permitió cerrar desde acá; salí con el gesto de inicio.');
  }, 900);
}
function initBackGestureGuard() {
  if (backGuardStarted) return;
  backGuardStarted = true;
  pushBackGuard();
  window.addEventListener('popstate', () => {
    if (backGuardExitConfirmed) return;
    if (closeTopOverlayForBack()) { pushBackGuard(); return; }
    showConfirmDialog({
      title: '¿Desea salir?',
      message: 'Vas a salir de Finanzas Personales.',
      confirmLabel: 'Salir',
      isDestructive: false,
      onCancel: () => pushBackGuard(),
      onConfirm: () => exitAppFromBackGuard()
    });
  });
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resizeImageFile(file, maxDim) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// =========================================================
// FIFTH VISUAL PASS: LONG-PRESS PREVIEW, SWIPE & REORDER
// =========================================================
function buildLongPressPreviewCardHtml(opts = {}) {
  const title = esc(opts.title || '');
  const badge = opts.badge ? `<span class="lpp-badge">${esc(opts.badge)}</span>` : '';
  const mainAmount = opts.mainAmount ? `<div class="lpp-amount tabular">${esc(opts.mainAmount)}</div>` : '';
  const subtitle = opts.subtitle ? `<div class="lpp-sub">${esc(opts.subtitle)}</div>` : '';
  const pct = Number.isFinite(Number(opts.progressPct)) ? clamp(Number(opts.progressPct), 0, 100) : null;
  const progressTone = opts.progressTone === 'secondary' ? 'var(--secondary)' : 'var(--primary)';
  const progressHtml = pct !== null ? `
    <div class="lpp-progress-wrap">
      <div class="lpp-progress-bar"><div class="lpp-progress-fill" style="width:${pct}%;background:${progressTone}"></div></div>
      <span class="lpp-progress-label tabular">${formatPercent(pct)}%</span>
    </div>
  ` : '';
  const rows = Array.isArray(opts.rows) ? opts.rows : [];
  const rowsHtml = rows.length ? `
    <div class="lpp-rows">
      ${rows.map(r => `
        <div class="lpp-row">
          <span class="lpp-row-lbl">${esc(r.label || '')}</span>
          <span class="lpp-row-val ${r.tabular !== false ? 'tabular' : ''}">${esc(r.value || '')}</span>
        </div>
      `).join('')}
    </div>
  ` : '';
  const noteHtml = opts.note ? `<div class="lpp-note">${esc(opts.note)}</div>` : '';
  const hintHtml = opts.hint ? `<div class="lpp-hint">${esc(opts.hint)}</div>` : '';
  return `
    <div class="long-press-preview-card" role="status" aria-live="polite">
      <div class="lpp-head">
        <div class="lpp-title">${title}</div>
        ${badge}
      </div>
      ${mainAmount}
      ${subtitle}
      ${progressHtml}
      ${rowsHtml}
      ${noteHtml}
      ${hintHtml}
    </div>
  `;
}

function showLongPressPreview(opts = {}) {
  let host = document.getElementById('long-press-preview');
  if (!host && document.body) {
    host = document.createElement('div');
    host.id = 'long-press-preview';
    host.className = 'long-press-preview hidden';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
  }
  if (!host) return;
  host.innerHTML = buildLongPressPreviewCardHtml(opts);
  host.classList.remove('hidden');
  host.setAttribute('aria-hidden', 'false');
}

function hideLongPressPreview() {
  const host = document.getElementById('long-press-preview');
  if (!host) return;
  host.classList.add('hidden');
  host.setAttribute('aria-hidden', 'true');
}

/**
 * Shared gesture binder for:
 *  - Horizontal swipe-to-action (right = edit, left = delete)
 *  - Long-press stationary floating preview
 *  - Long-press + vertical drag-to-reorder across siblings
 */
function bindCardGestureSuite(opts) {
  const {
    surfaceEl,
    rowEl,
    listContainerEl,
    siblingSelector,
    ignoreClosest = 'button, input, textarea, select, a, .overflow-menu-wrap, .row-action-btns',
    enableSwipe = true,
    swipeThreshold = 62,
    swipeMaxOffset = 104,
    enableLongPress = true,
    holdMs = 360,
    enableReorder = false,
    dragHandleSelector = null,
    onSwipeEdit = null,
    onSwipeDelete = null,
    onHoldPreviewStart = null,
    onHoldPreviewEnd = null,
    onReorderComplete = null,
    suppressClickCheckTarget = null
  } = opts || {};

  if (!surfaceEl) return;

  let mode = 'idle'; // 'idle' | 'swiping' | 'holding' | 'dragging'
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let holdTimer = null;
  let touchRecentTs = 0;
  let dropTargetEl = null;
  let dropPosition = 'before'; // 'before' | 'after'
  let suppressClickUntil = 0;
  const hostRow = rowEl || surfaceEl;

  const getClientXY = ev => {
    if (ev.touches && ev.touches.length > 0) {
      return { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
    }
    if (ev.changedTouches && ev.changedTouches.length > 0) {
      return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
    }
    return { x: ev.clientX || 0, y: ev.clientY || 0 };
  };

  const clearDropClasses = () => {
    if (!listContainerEl || !siblingSelector) return;
    listContainerEl.querySelectorAll(siblingSelector).forEach(el => {
      el.classList.remove('is-drop-before', 'is-drop-after');
    });
    dropTargetEl = null;
  };

  const resetVisualState = (animateSnap = true) => {
    clearTimeout(holdTimer);
    holdTimer = null;
    hostRow.classList.remove('is-drag-lifting');
    hostRow.style.transform = '';
    if (listContainerEl) listContainerEl.classList.remove('is-dragging-list');
    clearDropClasses();
    if (surfaceEl !== hostRow || mode === 'swiping') {
      surfaceEl.classList.remove('is-swiping');
      if (animateSnap && !(typeof prefersReducedMotion === 'function' && prefersReducedMotion())) {
        surfaceEl.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
        setTimeout(() => { surfaceEl.style.transition = ''; }, 240);
      } else {
        surfaceEl.style.transition = '';
      }
      surfaceEl.style.transform = '';
      surfaceEl.removeAttribute('data-swipe-dir');
    }
  };

  const updateDropTarget = clientY => {
    if (!listContainerEl || !siblingSelector) return;
    const siblings = Array.from(listContainerEl.querySelectorAll(siblingSelector));
    clearDropClasses();
    let best = null;
    let bestDist = Infinity;
    let bestPos = 'before';
    siblings.forEach(el => {
      if (el === hostRow) return;
      const r = el.getBoundingClientRect();
      const mid = r.top + r.height / 2;
      const d = Math.abs(clientY - mid);
      if (d < bestDist) {
        bestDist = d;
        best = el;
        bestPos = clientY < mid ? 'before' : 'after';
      }
    });
    if (best) {
      dropTargetEl = best;
      dropPosition = bestPos;
      best.classList.add(bestPos === 'before' ? 'is-drop-before' : 'is-drop-after');
    }
  };

  const onStart = (ev, isTouch) => {
    if (isTouch) {
      touchRecentTs = Date.now();
      if (ev.touches && ev.touches.length !== 1) return;
    } else if (Date.now() - touchRecentTs < 650 || ev.button !== 0) {
      return;
    }
    const target = ev.target;
    if (ignoreClosest && target && target.closest && target.closest(ignoreClosest)) {
      return;
    }

    const { x, y } = getClientXY(ev);
    startX = x;
    startY = y;
    lastX = x;
    lastY = y;
    const startsOnDragHandle = Boolean(enableReorder && dragHandleSelector && target && target.closest && target.closest(dragHandleSelector));
    mode = startsOnDragHandle ? 'holding' : 'pending';

    if (startsOnDragHandle) {
      clearTimeout(holdTimer);
      holdTimer = null;
      suppressClickUntil = Date.now() + 700;
      hostRow.classList.add('is-drag-lifting');
      if (typeof onHoldPreviewStart === 'function') onHoldPreviewStart();
      else if (listContainerEl) listContainerEl.classList.add('is-dragging-list');
      return;
    }

    if (enableLongPress) {
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => {
        if (mode !== 'pending') return;
        mode = 'holding';
        suppressClickUntil = Date.now() + 700;
        hostRow.classList.add('is-drag-lifting');
        if (typeof onHoldPreviewStart === 'function') {
          onHoldPreviewStart();
        } else if (enableReorder && listContainerEl) {
          listContainerEl.classList.add('is-dragging-list');
        }
      }, holdMs);
    }
  };

  const onMove = (ev, isTouch) => {
    if (mode === 'idle') return;
    if (!isTouch && Date.now() - touchRecentTs < 650) return;
    const { x, y } = getClientXY(ev);
    const dx = x - startX;
    const dy = y - startY;
    lastX = x;
    lastY = y;

    if (mode === 'pending') {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        clearTimeout(holdTimer);
        holdTimer = null;
        mode = 'idle';
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        clearTimeout(holdTimer);
        holdTimer = null;
        if (!enableSwipe) {
          /* Sin swipe propio (Ahorros/Presupuesto): ante un gesto
             horizontal claro no dejar la pulsación larga armada
             para que salte en mitad del movimiento. */
          mode = 'idle';
          return;
        }
        mode = 'swiping';
        surfaceEl.classList.add('is-swiping');
        surfaceEl.style.transition = 'none';
      } else {
        return;
      }
    }

    if (mode === 'swiping') {
      if (ev.cancelable) ev.preventDefault();
      const raw = x - startX;
      const sign = raw >= 0 ? 1 : -1;
      const abs = Math.abs(raw);
      const clamped = abs <= swipeThreshold ? abs : swipeThreshold + Math.min(swipeMaxOffset - swipeThreshold, (abs - swipeThreshold) * 0.45);
      const tx = sign * clamped;
      surfaceEl.style.transform = `translate3d(${tx.toFixed(1)}px, 0, 0)`;
      if (tx > 14) surfaceEl.setAttribute('data-swipe-dir', 'edit');
      else if (tx < -14) surfaceEl.setAttribute('data-swipe-dir', 'delete');
      else surfaceEl.removeAttribute('data-swipe-dir');
      return;
    }

    if (mode === 'holding') {
      if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        /* Deslizar horizontal tras mantener: cancela la vista previa. */
        if (typeof onHoldPreviewEnd === 'function') onHoldPreviewEnd();
        resetVisualState(false);
        mode = 'idle';
        return;
      }
      if (enableReorder && Math.abs(dy) > 12) {
        mode = 'dragging';
        if (typeof onHoldPreviewEnd === 'function') onHoldPreviewEnd();
        if (listContainerEl) listContainerEl.classList.add('is-dragging-list');
      } else if (!enableReorder && (Math.abs(dx) > 18 || Math.abs(dy) > 18)) {
        if (typeof onHoldPreviewEnd === 'function') onHoldPreviewEnd();
        resetVisualState(false);
        mode = 'idle';
        return;
      }
    }

    if (mode === 'dragging') {
      if (ev.cancelable) ev.preventDefault();
      hostRow.style.transform = `translate3d(0, ${Math.round(dy * 0.35)}px, 0) scale(1.015)`;
      updateDropTarget(y);
    }
  };

  const onEnd = (ev, isTouch) => {
    if (mode === 'idle') {
      resetVisualState(false);
      return;
    }
    if (!isTouch && Date.now() - touchRecentTs < 650) return;

    const currentMode = mode;
    const dx = lastX - startX;
    const savedDropTarget = dropTargetEl;
    const savedDropPos = dropPosition;
    mode = 'idle';

    if (currentMode === 'holding') {
      if (typeof onHoldPreviewEnd === 'function') onHoldPreviewEnd();
      suppressClickUntil = Date.now() + 450;
      resetVisualState(false);
      return;
    }

    if (currentMode === 'dragging') {
      if (typeof onHoldPreviewEnd === 'function') onHoldPreviewEnd();
      suppressClickUntil = Date.now() + 500;
      const siblings = (listContainerEl && siblingSelector)
        ? Array.from(listContainerEl.querySelectorAll(siblingSelector))
        : [];
      const fromIdx = siblings.indexOf(hostRow);
      let toIdx = fromIdx;
      if (savedDropTarget && siblings.includes(savedDropTarget)) {
        const targetIdx = siblings.indexOf(savedDropTarget);
        toIdx = savedDropPos === 'before'
          ? (fromIdx < targetIdx ? targetIdx - 1 : targetIdx)
          : (fromIdx < targetIdx ? targetIdx : targetIdx + 1);
      }
      resetVisualState(false);
      if (typeof document !== 'undefined' && document.getSelection) document.getSelection()?.removeAllRanges();
      if (fromIdx !== -1 && toIdx !== fromIdx && typeof onReorderComplete === 'function') {
        onReorderComplete(fromIdx, toIdx);
      }
      return;
    }

    if (currentMode === 'swiping') {
      suppressClickUntil = Date.now() + 420;
      resetVisualState(true);
      if (dx >= swipeThreshold && typeof onSwipeEdit === 'function') {
        onSwipeEdit();
      } else if (dx <= -swipeThreshold && typeof onSwipeDelete === 'function') {
        onSwipeDelete();
      }
      return;
    }

    resetVisualState(false);
  };

  surfaceEl.addEventListener('touchstart', e => onStart(e, true), { passive: true });
  surfaceEl.addEventListener('touchmove', e => onMove(e, true), { passive: false });
  surfaceEl.addEventListener('touchend', e => onEnd(e, true), { passive: true });
  surfaceEl.addEventListener('touchcancel', e => onEnd(e, true), { passive: true });

  surfaceEl.addEventListener('mousedown', e => {
    onStart(e, false);
    if (mode === 'idle') return;
    const moveListener = mv => onMove(mv, false);
    const upListener = up => {
      window.removeEventListener('mousemove', moveListener);
      window.removeEventListener('mouseup', upListener);
      onEnd(up, false);
    };
    window.addEventListener('mousemove', moveListener);
    window.addEventListener('mouseup', upListener);
  });

  if (enableLongPress) {
    surfaceEl.addEventListener('contextmenu', e => {
      if (mode === 'holding' || mode === 'dragging' || Date.now() < suppressClickUntil) {
        e.preventDefault();
      }
    });
  }

  const clickGuardRoot = suppressClickCheckTarget || surfaceEl;
  clickGuardRoot.addEventListener('click', e => {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}
