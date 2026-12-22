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

function isColorLight(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58;
}

function hexAlpha(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function resolveThemePaletteSnapshot() {
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = customization.themeMode === 'DARK' || (customization.themeMode === 'SYSTEM' && prefersDark);
  const pal = PALETTES[customization.palette] || PALETTES.INDIGO_EMERALD;

  const customBtnHex = parseHexColor(customization.customButtonColorHex);
  const customPosHex = parseHexColor(customization.customPositiveColorHex);
  const customNegHex = parseHexColor(customization.customNegativeColorHex);
  const customNumHex = parseHexColor(customization.customNumberColorHex);
  const customTextHex = parseHexColor(customization.customTextColorHex);
  const customCardHex = parseHexColor(customization.customCardColorHex);
  const customPageHex = parseHexColor(customization.customPageBgColorHex);
  const customAccHex = parseHexColor(customization.customAccentColorHex);

  const primary = customBtnHex || (isDark ? pal.dark.primary : pal.light.primary);
  const secondary = customPosHex || (isDark ? pal.dark.secondary : pal.light.secondary);
  const secondaryVibrant = customPosHex || pal.dark.secondary;
  const rose = customNegHex || (isDark ? '#FB7185' : '#E11D48');
  const roseVibrant = customNegHex || '#FB7185';
  const violet = customAccHex || (isDark ? '#C084FC' : '#7C3AED');
  const textMain = customTextHex || (isDark ? '#F8FAFC' : '#0F172A');
  const cardBg = customCardHex || (isDark ? '#111827' : '#FFFFFF');
  const pageBg = customPageHex || (isDark ? '#0B1120' : pal.light.pageBg);

  return {
    isDark, pal,
    customBtnHex, customPosHex, customNegHex, customNumHex,
    customTextHex, customCardHex, customPageHex, customAccHex,
    primary, secondary, secondaryVibrant, rose, roseVibrant, violet,
    textMain, cardBg, pageBg
  };
}

function applyCustomizationStyles() {
  const t = resolveThemePaletteSnapshot();
  const {
    isDark, pal,
    customBtnHex, customPosHex, customNegHex, customNumHex,
    customTextHex, customCardHex, customAccHex,
    primary, secondary, secondaryVibrant, rose, roseVibrant, violet,
    textMain, cardBg, pageBg
  } = t;

  const onPrimary = isColorLight(primary) ? '#0F172A' : '#FFFFFF';
  const primaryHover = customBtnHex ? primary : (isDark ? pal.dark.primary : pal.light.primaryHover);
  const primaryTint = customBtnHex ? hexAlpha(customBtnHex, isDark ? 0.22 : 0.11) : (isDark ? pal.dark.tint : pal.light.tint);
  const primaryBorder = customBtnHex ? hexAlpha(customBtnHex, isDark ? 0.45 : 0.28) : (isDark ? pal.dark.border : pal.light.border);

  const secondaryBg = customPosHex ? hexAlpha(secondary, isDark ? 0.22 : 0.12) : (isDark ? '#064e3b' : pal.light.secondaryBg);
  const secondaryBorder = customPosHex ? hexAlpha(secondary, isDark ? 0.45 : 0.30) : (isDark ? '#047857' : pal.light.secondaryBorder);
  const roseBg = customNegHex ? hexAlpha(rose, isDark ? 0.24 : 0.10) : (isDark ? '#4c0519' : '#fff1f2');
  const violetBg = customAccHex ? hexAlpha(violet, isDark ? 0.24 : 0.12) : (isDark ? '#2e1065' : '#f3e8ff');
  const violetText = customAccHex ? violet : (isDark ? '#c084fc' : '#6d28d9');

  const textMuted = customTextHex ? hexAlpha(textMain, 0.72) : (isDark ? '#94a3b8' : '#64748b');
  const textSubtle = customTextHex ? hexAlpha(textMain, 0.52) : (isDark ? '#64748b' : '#94a3b8');

  const cardIsDark = !isColorLight(cardBg);
  const bgSubtle = customCardHex
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 90%, #ffffff)` : `color-mix(in srgb, ${cardBg} 95%, #0f172a)`)
    : (isDark ? '#1e293b' : '#f8fafc');
  const borderCol = customCardHex
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 78%, #ffffff)` : `color-mix(in srgb, ${cardBg} 84%, #0f172a)`)
    : (isDark ? '#1e293b' : '#e2e8f0');
  const borderStrong = customCardHex
    ? (cardIsDark ? `color-mix(in srgb, ${cardBg} 64%, #ffffff)` : `color-mix(in srgb, ${cardBg} 72%, #0f172a)`)
    : (isDark ? '#334155' : '#cbd5e1');

  const root = document.documentElement.style;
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
  root.setProperty('--violet-vibrant', customAccHex || '#c084fc');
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

  // High-contrast neutral/balanced donut chart slice palette adapting to light/dark themes
  root.setProperty('--chart-c2', isDark ? '#94a3b8' : '#475569');
  root.setProperty('--chart-c3', isDark ? '#38bdf8' : '#0284c7');
  root.setProperty('--chart-c4', isDark ? '#fbbf24' : '#d97706');
  root.setProperty('--chart-c5', isDark ? '#a78bfa' : '#7c3aed');
  root.setProperty('--chart-c6', isDark ? '#64748b' : '#94a3b8');

  root.setProperty('--radius-sm', '8px');
  root.setProperty('--radius-md', '12px');
  root.setProperty('--radius-lg', '16px');
  root.setProperty('--radius-xl', '20px');

  // Background layer
  const bgLayer = document.getElementById('bg-layer');
  const bgImg = document.getElementById('bg-layer-image');
  const bgOverlay = document.getElementById('bg-layer-overlay');
  bgImg.style.display = 'none';
  bgOverlay.style.display = 'none';

  const isGated = document.body.classList.contains('app-gated');
  const hasWallpaperActive = !isGated && customization.backgroundMode === 'IMAGE' && Boolean(customization.wallpaperDataUrl || customization.wallpaperSourceUrl);
  document.body.classList.toggle('has-wallpaper', hasWallpaperActive);

  if (customization.backgroundMode === 'GRADIENT' && !isGated) {
    const c1 = hexAlpha(primary, isDark ? 0.25 : 0.14);
    const c3 = hexAlpha(secondary, isDark ? 0.18 : 0.12);
    bgLayer.style.background = `linear-gradient(180deg, ${c1} 0%, ${pageBg} 50%, ${c3} 100%)`;
    bgImg.style.backgroundImage = '';
  } else if (hasWallpaperActive) {
    bgLayer.style.background = '';
    const src = customization.wallpaperDataUrl || customization.wallpaperSourceUrl;
    bgImg.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`;
    bgImg.style.display = 'block';
    bgOverlay.style.display = 'block';
    bgOverlay.style.opacity = String(clamp(customization.wallpaperOverlayAlpha, 0, 0.92));
  } else {
    bgLayer.style.background = '';
    bgImg.style.backgroundImage = '';
  }

  // Header & entry gate logo + PWA theme-color
  renderBrandLogo(document.getElementById('header-app-logo'));
  renderBrandLogo(document.getElementById('entry-gate-logo'));
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', cardBg);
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
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
  window._redrawCustomSheet = null;
}

function showConfirmDialog({ title, message, confirmLabel = 'Confirmar', isDestructive = true, onConfirm }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="confirm-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true">
        <div class="modal-title">${esc(title)}</div>
        <p style="font-size:0.88rem;color:var(--text-muted)">${esc(message)}</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="confirm-cancel">Cancelar</button>
          <button class="btn ${isDestructive ? 'btn-danger' : 'btn-primary'}" id="confirm-ok">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('confirm-cancel').onclick = closeModal;
  document.getElementById('confirm-backdrop').onclick = e => { if (e.target.id === 'confirm-backdrop') closeModal(); };
  document.getElementById('confirm-ok').onclick = () => { closeModal(); onConfirm(); };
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

