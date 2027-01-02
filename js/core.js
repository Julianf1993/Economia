// =========================================================
// CONSTANTS & STORAGE KEYS
// =========================================================
const KEYS = {
  CURRENT: 'finanzas_app_state_v2',
  CURRENT_PENDING: 'finanzas_app_state_pending_v1',
  COLLECTION_PENDING: 'finanzas_collection_pending_v1',
  BASE: 'finanzas_app_base_v2',
  PAYSLIPS: 'finanzas_payslips_v2',
  PAYSLIP_BREAKDOWNS: 'finanzas_payslip_breakdowns_v2',
  AI_AUDIT: 'finanzas_ai_audit_v2',
  IRPF_RULES: 'finanzas_irpf_rules_v2',
  CUSTOMIZATION: 'finanzas_customization_v2',
  UI_PREFS: 'finanzas_ui_prefs_v2',
  APPEARANCE_PENDING: 'finanzas_appearance_pending_v1',
  HOUSEHOLD_POINTER: 'finanzas_household_pointer_v1',
  HIDDEN_TABS_LOCAL: 'finanzas_hidden_tabs_local_v1',
  DATA_VIEW_LOCAL: 'finanzas_data_view_local_v1',
  SCOPE_CACHE_LOCAL: 'finanzas_scope_cache_v1',
  SEED_MARKER_LOCAL: 'finanzas_seed_marker_v1',
  SIMULATOR: 'finanzas_simulator_v1',
  DEBTS: 'finanzas_debts_v1',
  SAVINGS: 'finanzas_savings_v1',
  CALENDAR: 'finanzas_calendar_v1',
  CALENDAR_PENDING: 'finanzas_calendar_pending_v1',
  SUPERMARKETS: 'finanzas_supermarkets_v1',
  SUPERMARKETS_PENDING: 'finanzas_supermarkets_pending_v1',
  AUTH_HINT: 'finanzas_auth_hint_v1',
  GUEST_CURRENT: 'finanzas_guest_state_v1',
  GUEST_DEBTS: 'finanzas_guest_debts_v1',
  GUEST_SAVINGS: 'finanzas_guest_savings_v1',
  GUEST_PAYSLIPS: 'finanzas_guest_payslips_v1',
  GUEST_PAYSLIP_BREAKDOWNS: 'finanzas_guest_payslip_breakdowns_v1',
  GUEST_SIMULATOR: 'finanzas_guest_simulator_v1',
  GUEST_AI_AUDIT: 'finanzas_guest_ai_audit_v1',
  GUEST_CALENDAR: 'finanzas_guest_calendar_v1',
  GUEST_SUPERMARKETS: 'finanzas_guest_supermarkets_v1',
  SALARY_PROFILES: 'finanzas_salary_profiles_v1',
  GUEST_SALARY_PROFILES: 'finanzas_guest_salary_profiles_v1',
  LEGACY_CURRENT: 'finanzas_personales_current_v1',
  LEGACY_BASE: 'finanzas_personales_base_v1'
};

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDr72qsSUQO0tOjiNOMCsB3gVca__cSY5U",
  authDomain: "gen-lang-client-0615511421.firebaseapp.com",
  projectId: "gen-lang-client-0615511421",
  storageBucket: "gen-lang-client-0615511421.firebasestorage.app",
  messagingSenderId: "614288997725",
  appId: "1:614288997725:android:196e7bfa85b7d5fffb7cb4"
};
const FIRESTORE_DATABASE_ID = "ai-studio-android-finanzas-7fd30b20-7420-4b77-b3fe-c6d780ff8d7e";
const GEMINI_MODEL = "gemini-3.5-flash-lite";
/* v252: configuración Gemini central (modelo, alternativos y
   endpoint en un solo sitio: asistente, nóminas, supermercados y
   búsqueda comparten esto; cambiar de modelo es tocar acá). */
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
const GEMINI_TIMEOUT_MS = 60000;
function geminiModels() {
  return [...new Set([GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS].filter(Boolean))];
}
function geminiEndpoint(model, apiKey) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey || '')}`;
}

/* v262: prueba mínima de clave. GET /v1beta/models no genera texto
   (consumo prácticamente cero) y confirma clave válida, permiso y
   disponibilidad del modelo principal antes de un ticket/nómina.
   La clave va en cabecera, no en la URL, y no suma al contador de
   generación. Devuelve {ok, status, message} ya en español. */
async function geminiTestApiKey(apiKey) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, status: 0, message: 'Pegá una clave primero.' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      method: 'GET',
      headers: { 'x-goog-api-key': key },
      ...(controller ? { signal: controller.signal } : {})
    });
    if (resp.ok) {
      let modelListed = null;
      try {
        const data = await resp.clone().json();
        const names = Array.isArray(data?.models) ? data.models.map(m => String(m?.name || '')) : [];
        if (names.length) modelListed = names.includes(`models/${GEMINI_MODEL}`);
      } catch (_) {}
      return { ok: true, status: resp.status,
        message: modelListed === false
          ? `Clave válida, pero ${GEMINI_MODEL} no aparece en tu proyecto.`
          : 'Clave válida: Gemini responde y el modelo principal está disponible.' };
    }
    if (resp.status === 429) return { ok: false, status: 429, message: 'La clave existe, pero Google responde sin cuota (429). Esperá a que se renueve (~09:00 en España).' };
    if ([400, 401, 403].includes(resp.status)) return { ok: false, status: resp.status, message: `Clave no aceptada (${resp.status}): revisá que esté completa y activa en AI Studio.` };
    return { ok: false, status: resp.status, message: `Gemini respondió ${resp.status}; probá de nuevo en un rato.` };
  } catch (err) {
    return { ok: false, status: 0, message: err?.name === 'AbortError'
      ? 'La prueba tardó demasiado; revisá la conexión y reintentá.'
      : 'No se pudo contactar a Gemini; revisá la conexión y reintentá.' };
  } finally { if (timer) clearTimeout(timer); }
}

/* v255: ahorro de cuota Gemini sin cambiar el orden del asistente.
   Contador local diario, anti doble toque (misma petición en curso),
   timeout, compresión de fotos, texto de PDF digital en local y
   caché por hash de archivos ya procesados. Todo queda en el
   dispositivo; la clave nunca se guarda en estas cachés. */
const GEMINI_USAGE_KEY = 'economia-gemini-usage-v255';
const GEMINI_FILE_CACHE_KEY = 'economia-gemini-file-cache-v255';
/* v259: límites diarios gratuitos estimados por modelo (peticiones/día).
   Google los aplica por proyecto, puede cambiarlos y el valor exacto de
   cada proyecto se ve en AI Studio; sirven como guía, no como garantía. */
const GEMINI_DAILY_LIMIT_ESTIMATES = {
  'gemini-3.5-flash-lite': 500,
  'gemini-3.5-flash': 20,
  'gemini-3.1-flash-lite': 500,
  'gemini-flash-latest': 20
};
const geminiInFlight = new Map();
function geminiTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function cleanGeminiUsageMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .map(([key, n]) => [String(key).slice(0, 80), Math.max(0, Math.floor(Number(n) || 0))])
    .filter(([, n]) => n > 0));
}
function geminiUsageToday() {
  try {
    const raw = JSON.parse(localStorage.getItem(GEMINI_USAGE_KEY) || 'null');
    if (raw && raw.date === geminiTodayKey()) {
      return { date: raw.date, total: Math.max(0, Math.floor(Number(raw.total) || 0)),
        byKind: cleanGeminiUsageMap(raw.byKind), byModel: cleanGeminiUsageMap(raw.byModel) };
    }
  } catch (_) {}
  return { date: geminiTodayKey(), total: 0, byKind: {}, byModel: {} };
}
function recordGeminiCall(kind, model) {
  const usage = geminiUsageToday();
  const cleanKind = String(kind || 'otros').slice(0, 40);
  const cleanModel = String(model || GEMINI_MODEL).slice(0, 80);
  usage.total += 1;
  usage.byKind[cleanKind] = (Number(usage.byKind[cleanKind]) || 0) + 1;
  usage.byModel[cleanModel] = (Number(usage.byModel[cleanModel]) || 0) + 1;
  try { localStorage.setItem(GEMINI_USAGE_KEY, JSON.stringify(usage)); } catch (_) {}
  return usage;
}
function geminiDailyLimitEstimate(model) {
  return GEMINI_DAILY_LIMIT_ESTIMATES[String(model || GEMINI_MODEL)] || null;
}
function geminiUsageLabel() {
  const usage = geminiUsageToday();
  const models = geminiModels();
  const modelDetail = models.map(model => {
    const used = Number(usage.byModel[model]) || 0;
    const limit = geminiDailyLimitEstimate(model);
    if (!limit) return `${model}: ${used}/sin estimación`;
    const pct = used > 0 && used / limit < 0.01 ? '<1%' : `${Math.round((used / limit) * 100)}%`;
    return `${model}: ${used}/~${limit} (${pct}, quedan ~${Math.max(0, limit - used)})`;
  }).join('\n');
  const kindDetail = Object.entries(usage.byKind)
    .sort((a, b) => b[1] - a[1])
    .map(([kind, n]) => `${kind}: ${n}`).join(' · ');
  const trackedByModel = Object.values(usage.byModel).reduce((sum, n) => sum + n, 0);
  const legacy = usage.total > trackedByModel
    ? ` Incluye ${usage.total - trackedByModel} petición(es) de hoy sin desglose por modelo.`
    : '';
  return `Peticiones a Gemini hoy: ${usage.total} en este dispositivo.\nUso por modelo:\n${modelDetail}${kindDetail ? `\nPor uso: ${kindDetail}.` : ''}${legacy}\nLímites gratuitos estimados por proyecto y modelo; Google puede cambiarlos y el exacto se ve en AI Studio. Se renuevan a medianoche del Pacífico (~09:00 en España).`;
}
async function geminiFetch({ model, apiKey, body, kind }) {
  const payload = JSON.stringify(body || {});
  let hash = 0;
  for (let i = 0; i < payload.length; i++) hash = ((hash << 5) - hash + payload.charCodeAt(i)) | 0;
  const flightKey = `${kind || 'gemini'}|${model || GEMINI_MODEL}|${payload.length}|${hash}`;
  if (geminiInFlight.has(flightKey)) {
    const shared = await geminiInFlight.get(flightKey);
    return shared.clone();
  }
  const run = (async () => {
    recordGeminiCall(kind, model || GEMINI_MODEL);
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS) : null;
    try {
      return await fetch(geminiEndpoint(model, apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        ...(controller ? { signal: controller.signal } : {})
      });
    } finally { if (timer) clearTimeout(timer); }
  })();
  geminiInFlight.set(flightKey, run);
  try {
    const resp = await run;
    return resp.clone();
  } finally {
    if (geminiInFlight.get(flightKey) === run) geminiInFlight.delete(flightKey);
  }
}
function geminiGenerationConfig(maxOutputTokens, json = true) {
  return {
    ...(json ? { responseMimeType: 'application/json' } : {}),
    temperature: 0,
    maxOutputTokens: Math.max(64, Math.min(8192, Number(maxOutputTokens) || 1024))
  };
}
async function geminiFileHash(file) {
  try {
    if (!crypto?.subtle?.digest) return '';
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (_) { return ''; }
}
function readGeminiFileCache(kind, hash) {
  if (!hash) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(GEMINI_FILE_CACHE_KEY) || '{}');
    const entry = raw?.[`${kind}:${hash}`];
    return entry && entry.result && typeof entry.result === 'object' ? entry.result : null;
  } catch (_) { return null; }
}
function writeGeminiFileCache(kind, hash, result) {
  if (!hash || !result || typeof result !== 'object') return;
  try {
    const raw = JSON.parse(localStorage.getItem(GEMINI_FILE_CACHE_KEY) || '{}');
    const entries = Object.entries(raw && typeof raw === 'object' ? raw : {})
      .filter(([key]) => key !== `${kind}:${hash}`)
      .sort((a, b) => (Number(b[1]?.at) || 0) - (Number(a[1]?.at) || 0))
      .slice(0, 11);
    const next = Object.fromEntries(entries);
    const clean = JSON.parse(JSON.stringify(result));
    if (JSON.stringify(clean).length <= 200000) {
      next[`${kind}:${hash}`] = { at: Date.now(), result: clean };
      localStorage.setItem(GEMINI_FILE_CACHE_KEY, JSON.stringify(next));
    }
  } catch (_) {}
}
function geminiBlobBase64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(new Error('No se pudo leer el archivo.'));
    r.readAsDataURL(blob);
  });
}
function decodePdfLiteral(value) {
  const bytes = [];
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch !== '\\') { bytes.push(ch.charCodeAt(0) & 255); continue; }
    const next = value[++i] || '';
    if (/[0-7]/.test(next)) {
      let octal = next;
      while (octal.length < 3 && /[0-7]/.test(value[i + 1] || '')) octal += value[++i];
      bytes.push(parseInt(octal, 8) & 255);
    } else if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next) bytes.push(next.charCodeAt(0) & 255);
  }
  if (bytes[0] === 254 && bytes[1] === 255) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  }
  return new TextDecoder('windows-1252').decode(new Uint8Array(bytes));
}
function pdfTextFromContent(content) {
  const pieces = [];
  const literal = /\((?:\\.|[^\\)])*\)\s*(?:Tj|'|")/g;
  let match;
  while ((match = literal.exec(content))) {
    pieces.push(decodePdfLiteral(match[0].slice(1, match[0].lastIndexOf(')'))));
  }
  const arrays = /\[((?:\\.|[^\]])*)\]\s*TJ/g;
  while ((match = arrays.exec(content))) {
    const inner = /\((?:\\.|[^\\)])*\)/g;
    let part;
    const words = [];
    while ((part = inner.exec(match[1]))) words.push(decodePdfLiteral(part[0].slice(1, -1)));
    if (words.length) pieces.push(words.join(''));
  }
  return pieces.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
async function extractPdfTextLocal(file) {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const raw = new TextDecoder('latin1').decode(bytes);
    const texts = [pdfTextFromContent(raw)];
    const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let match;
    while ((match = streamRe.exec(raw))) {
      const start = match.index + match[0].indexOf(match[1]);
      const chunk = bytes.slice(start, start + match[1].length);
      for (const format of ['deflate', 'deflate-raw']) {
        try {
          if (typeof DecompressionStream === 'undefined') break;
          const stream = new Blob([chunk]).stream().pipeThrough(new DecompressionStream(format));
          const decoded = await new Response(stream).text();
          const text = pdfTextFromContent(decoded);
          if (text) { texts.push(text); break; }
        } catch (_) {}
      }
    }
    const text = texts.filter(Boolean).join('\n').trim();
    const printable = text.replace(/[^\p{L}\p{N}\s.,;:€%()\/-]/gu, '').length;
    return text.length >= 400 && printable / Math.max(1, text.length) > 0.75
      ? text.slice(0, 24000) : '';
  } catch (_) { return ''; }
}
async function compressGeminiImage(file) {
  try {
    let bitmap = null, objectUrl = '';
    if (typeof createImageBitmap === 'function') bitmap = await createImageBitmap(file);
    else {
      objectUrl = URL.createObjectURL(file);
      bitmap = await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = objectUrl;
      });
    }
    const width = bitmap.naturalWidth || bitmap.width;
    const height = bitmap.naturalHeight || bitmap.height;
    const scale = Math.min(1, 1600 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.75));
    return blob && blob.size < file.size ? blob : file;
  } catch (_) { return file; }
}
async function prepareGeminiFilePart(file) {
  const name = String(file?.name || '').toLowerCase();
  const isPdf = file?.type === 'application/pdf' || name.endsWith('.pdf');
  if (isPdf) {
    const text = await extractPdfTextLocal(file);
    if (text) return { text: `Texto extraído localmente del PDF digital (sin enviar el archivo):\n${text}` };
    return { inlineData: { mimeType: 'application/pdf', data: await geminiBlobBase64(file) } };
  }
  const image = await compressGeminiImage(file);
  return { inlineData: {
    mimeType: image === file ? (file.type || 'image/jpeg') : 'image/jpeg',
    data: await geminiBlobBase64(image)
  } };
}

const MONTH_SUGGESTIONS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

const PALETTES = {
  INDIGO_EMERALD: {
    label: 'Índigo y Esmeralda',
    light: { primary: '#4F46E5', primaryHover: '#4338CA', tint: '#EEF2FF', border: '#C7D2FE', pageBg: '#F4F6F9', secondary: '#059669', secondaryBg: '#ECFDF5', secondaryBorder: '#A7F3D0' },
    dark: { primary: '#818CF8', tint: '#1E1B4B', border: '#4338CA', secondary: '#34D399' }
  },
  OCEAN_BLUE: {
    label: 'Océano y Cian',
    light: { primary: '#0369A1', primaryHover: '#075985', tint: '#E0F2FE', border: '#BAE6FD', pageBg: '#F0F9FF', secondary: '#0D9488', secondaryBg: '#CCFBF1', secondaryBorder: '#99F6E4' },
    dark: { primary: '#38BDF8', tint: '#0C4A6E', border: '#0369A1', secondary: '#2DD4BF' }
  },
  FOREST_MINT: {
    label: 'Bosque y Menta',
    light: { primary: '#15803D', primaryHover: '#166534', tint: '#DCFCE7', border: '#BBF7D0', pageBg: '#F2FBF5', secondary: '#0F766E', secondaryBg: '#CCFBF1', secondaryBorder: '#99F6E4' },
    dark: { primary: '#4ADE80', tint: '#14532D', border: '#166534', secondary: '#2DD4BF' }
  },
  VIOLET_BERRY: {
    label: 'Violeta y Fucsia',
    light: { primary: '#7E22CE', primaryHover: '#6B21A8', tint: '#F3E8FF', border: '#E9D5FF', pageBg: '#FAF5FF', secondary: '#DB2777', secondaryBg: '#FCE7F3', secondaryBorder: '#FBCFE8' },
    dark: { primary: '#C084FC', tint: '#3B0764', border: '#6B21A8', secondary: '#F472B6' }
  },
  AMBER_TERRACOTTA: {
    label: 'Ámbar y Terracota',
    light: { primary: '#B45309', primaryHover: '#92400E', tint: '#FEF3C7', border: '#FDE68A', pageBg: '#FFFBEB', secondary: '#0F766E', secondaryBg: '#CCFBF1', secondaryBorder: '#99F6E4' },
    dark: { primary: '#FBBF24', tint: '#451A03', border: '#B45309', secondary: '#2DD4BF' }
  },
  SLATE_MONO: {
    label: 'Grafito Clásico',
    light: { primary: '#334155', primaryHover: '#1E293B', tint: '#E2E8F0', border: '#CBD5E1', pageBg: '#F4F6F9', secondary: '#0F766E', secondaryBg: '#CCFBF1', secondaryBorder: '#99F6E4' },
    dark: { primary: '#CBD5E1', tint: '#1E293B', border: '#334155', secondary: '#5EEAD4' }
  },
  CRIMSON_GOLD: {
    label: 'Carmesí y Dorado',
    light: { primary: '#BE123C', primaryHover: '#9F1239', tint: '#FFE4E6', border: '#FECDD3', pageBg: '#FFF1F2', secondary: '#D97706', secondaryBg: '#FEF3C7', secondaryBorder: '#FDE68A' },
    dark: { primary: '#FB7185', tint: '#4C0519', border: '#9F1239', secondary: '#FBBF24' }
  },
  TEAL_CORAL: {
    label: 'Turquesa y Coral',
    light: { primary: '#0F766E', primaryHover: '#115E59', tint: '#CCFBF1', border: '#99F6E4', pageBg: '#F0FDFA', secondary: '#F43F5E', secondaryBg: '#FFE4E6', secondaryBorder: '#FECDD3' },
    dark: { primary: '#2DD4BF', tint: '#134E4A', border: '#115E59', secondary: '#FB7185' }
  },
  ROSE_COPPER: {
    label: 'Rosa y Cobre',
    light: { primary: '#BE185D', primaryHover: '#9D174D', tint: '#FCE7F3', border: '#FBCFE8', pageBg: '#FFF1F2', secondary: '#C2410C', secondaryBg: '#FFEDD5', secondaryBorder: '#FED7AA' },
    dark: { primary: '#F472B6', tint: '#500724', border: '#9D174D', secondary: '#FB923C' }
  },
  SUNSET_PURPLE: {
    label: 'Atardecer Neón',
    light: { primary: '#7E22CE', primaryHover: '#6B21A8', tint: '#F3E8FF', border: '#E9D5FF', pageBg: '#FAF5FF', secondary: '#EA580C', secondaryBg: '#FFEDD5', secondaryBorder: '#FED7AA' },
    dark: { primary: '#C084FC', tint: '#3B0764', border: '#6B21A8', secondary: '#FB923C' }
  },
  CYAN_LIME: {
    label: 'Cian y Lima',
    light: { primary: '#0284C7', primaryHover: '#0369A1', tint: '#E0F2FE', border: '#BAE6FD', pageBg: '#F0F9FF', secondary: '#65A30D', secondaryBg: '#ECFCCB', secondaryBorder: '#D9F99D' },
    dark: { primary: '#38BDF8', tint: '#0C4A6E', border: '#0369A1', secondary: '#A3E635' }
  },
  MIDNIGHT_ELECTRIC: {
    label: 'Medianoche Eléctrico',
    light: { primary: '#1D4ED8', primaryHover: '#1E40AF', tint: '#DBEAFE', border: '#BFDBFE', pageBg: '#EFF6FF', secondary: '#06B6D4', secondaryBg: '#CFFAFE', secondaryBorder: '#A5F3FC' },
    dark: { primary: '#60A5FA', tint: '#1E3A8A', border: '#1E40AF', secondary: '#22D3EE' }
  }
};

const ACCENT_PRESETS = [
  { key: 'INDIGO_EMERALD', label: 'Índigo', lightHex: '#4F46E5', darkHex: '#818CF8' },
  { key: 'OCEAN_BLUE', label: 'Océano', lightHex: '#0369A1', darkHex: '#38BDF8' },
  { key: 'TEAL_CORAL', label: 'Turquesa', lightHex: '#0F766E', darkHex: '#2DD4BF' },
  { key: 'FOREST_MINT', label: 'Esmeralda', lightHex: '#15803D', darkHex: '#4ADE80' },
  { key: 'VIOLET_BERRY', label: 'Violeta', lightHex: '#7E22CE', darkHex: '#C084FC' },
  { key: 'AMBER_TERRACOTTA', label: 'Ámbar', lightHex: '#B45309', darkHex: '#FBBF24' },
  { key: 'CRIMSON_GOLD', label: 'Carmesí', lightHex: '#BE123C', darkHex: '#FB7185' },
  { key: 'SLATE_MONO', label: 'Grafito', lightHex: '#334155', darkHex: '#CBD5E1' }
];

const FULL_THEMES = {
  MIDNIGHT: { key:'MIDNIGHT', label:'Medianoche', desc:'Azul profundo y cian', previewPrimary:'#60A5FA', previewSecondary:'#22D3EE',
    light:{pageBg:'#EEF4FC',cardBg:'#FFFFFF',textMain:'#17243A',textMuted:'#52647D',secondary:'#087E8B',chart:['#60A5FA','#22D3EE','#64748B','#94A3B8']},
    dark:{pageBg:'#071426',cardBg:'#10243C',textMain:'#E8F1FC',textMuted:'#A8BED8',secondary:'#45D6E8',chart:['#60A5FA','#22D3EE','#8BA8C7','#4B6686']} },
  SAND: { key:'SAND', label:'Arena', desc:'Calidez suave y terracota', previewPrimary:'#B77945', previewSecondary:'#6E8B74',
    light:{pageBg:'#F6F0E6',cardBg:'#FFFCF6',textMain:'#342C24',textMuted:'#75685A',secondary:'#63836D',chart:['#B77945','#D6A66E','#7F927C','#B7A58D']},
    dark:{pageBg:'#211D18',cardBg:'#302920',textMain:'#F4EBDD',textMuted:'#C4B6A3',secondary:'#9BC5A4',chart:['#D6A66E','#B77945','#9BC5A4','#A69A88']} },
  FOREST: { key:'FOREST', label:'Bosque', desc:'Verde profundo y salvia', previewPrimary:'#25845A', previewSecondary:'#A3B18A',
    light:{pageBg:'#EDF4EF',cardBg:'#FFFFFF',textMain:'#193329',textMuted:'#536C60',secondary:'#27835A',chart:['#25845A','#A3B18A','#4D806D','#9CB6A8']},
    dark:{pageBg:'#0D2119',cardBg:'#173328',textMain:'#E8F3EC',textMuted:'#A7C0B1',secondary:'#73C99B',chart:['#73C99B','#A3B18A','#4D9A78','#477260']} },
  PAPER: { key:'PAPER', label:'Papel', desc:'Textura suave y tinta', previewPrimary:'#315C8C', previewSecondary:'#6B5636',
    light:{pageBg:'#F3EAD8',cardBg:'#FFF9EC',textMain:'#2B2118',textMuted:'#5F5142',secondary:'#315C8C',chart:['#315C8C','#8A6D3B','#5F7A61','#9A5B4F']},
    dark:{pageBg:'#211B15',cardBg:'#2E261D',textMain:'#F7ECD8',textMuted:'#D8C6AA',secondary:'#9CC3E5',chart:['#9CC3E5','#D6B36A','#A9C7A2','#E0A08F']} }
};

const SEASONAL_THEMES = {
  NAVIDAD: {
    key: 'NAVIDAD',
    label: 'Navidad',
    desc: 'Carmesí y abeto festivo',
    palette: 'CRIMSON_GOLD',
    backgroundMode: 'GRADIENT',
    themeMode: 'SYSTEM',
    previewPrimary: '#BE123C',
    previewSecondary: '#15803D'
  },
  VERANO: {
    key: 'VERANO',
    label: 'Verano',
    desc: 'Turquesa solar luminoso',
    palette: 'TEAL_CORAL',
    backgroundMode: 'GRADIENT',
    themeMode: 'LIGHT',
    previewPrimary: '#0F766E',
    previewSecondary: '#F59E0B'
  },
  NEUTRO: {
    key: 'NEUTRO',
    label: 'Neutro',
    desc: 'Grafito limpio y sereno',
    palette: 'SLATE_MONO',
    backgroundMode: 'SOLID',
    themeMode: 'SYSTEM',
    previewPrimary: '#334155',
    previewSecondary: '#64748B'
  }
};

const FONT_FAMILIES = {
  DEFAULT: {
    key: 'DEFAULT',
    label: 'Moderna',
    desc: 'Sistema nítida',
    stack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
  },
  ROUNDED: {
    key: 'ROUNDED',
    label: 'Suave',
    desc: 'Redondeada amable',
    stack: 'ui-rounded, "SF Pro Rounded", "Nunito", "Quicksand", "Trebuchet MS", "Segoe UI", sans-serif'
  },
  SERIF: {
    key: 'SERIF',
    label: 'Editorial',
    desc: 'Clásica con remate',
    stack: 'ui-serif, "New York", "Cambria", "Noto Serif", Georgia, serif'
  },
  NUMERIC: {
    key: 'NUMERIC',
    label: 'Numérica',
    desc: 'Monoespaciada para importes',
    stack: 'ui-monospace, "SF Mono", "Roboto Mono", "DejaVu Sans Mono", monospace'
  },
  CONDENSED: {
    key: 'CONDENSED',
    label: 'Estrecha',
    desc: 'Condensada, más datos por línea',
    stack: '"Roboto Condensed", "Arial Narrow", "Helvetica Neue Condensed", sans-serif'
  }
};

const CURATED_BUTTON_COLORS = [
  { hex: '#4F46E5', name: 'Índigo Real' },
  { hex: '#2563EB', name: 'Azul Eléctrico' },
  { hex: '#0284C7', name: 'Azul Océano' },
  { hex: '#0891B2', name: 'Cian Vivo' },
  { hex: '#0D9488', name: 'Turquesa' },
  { hex: '#059669', name: 'Esmeralda' },
  { hex: '#16A34A', name: 'Verde Jade' },
  { hex: '#65A30D', name: 'Lima Ácida' },
  { hex: '#CA8A04', name: 'Dorado Intenso' },
  { hex: '#D97706', name: 'Ámbar Cálido' },
  { hex: '#EA580C', name: 'Naranja Fuego' },
  { hex: '#DC2626', name: 'Rojo Carmesí' },
  { hex: '#E11D48', name: 'Rosa Rubí' },
  { hex: '#DB2777', name: 'Fucsia Neón' },
  { hex: '#9333EA', name: 'Violeta Brillante' },
  { hex: '#7C3AED', name: 'Púrpura Profundo' },
  { hex: '#475569', name: 'Grafito Pizarra' },
  { hex: '#0F172A', name: 'Obsidiana Noche' },
  { hex: '#78350F', name: 'Bronce Café' },
  { hex: '#BE185D', name: 'Magenta Oscuro' }
];

const ALL_TABS = [
  { key: 'RESUMEN', label: 'Inicio', desc: 'Resumen del mes y gráficos principales' },
  { key: 'SUELDO', label: 'Sueldo', desc: 'Ingresos netos, deducciones e IRPF' },
  { key: 'PRESUPUESTO', label: 'Presupuesto', desc: 'Presupuesto mensual por categoría' },
  { key: 'AHORROS', label: 'Ahorros', desc: 'Metas, huchas y fondo de emergencia' },
  { key: 'DEUDAS', label: 'Deudas', desc: 'Seguimiento de préstamos y cuotas' },
  { key: 'NOMINAS', label: 'Nóminas', desc: 'Historial de recibos y análisis IA' },
  { key: 'SIMULADOR', label: 'Simulador', desc: 'Comparar subidas u ofertas' },
  { key: 'CALENDARIO', label: 'Calendario', desc: 'Días trabajados, vacaciones, festivos y notas' }
];

const COMPACT_COLOR_SWATCHES = [
  { hex: '#4F46E5', name: 'Índigo' },
  { hex: '#0284C7', name: 'Azul Océano' },
  { hex: '#0D9488', name: 'Turquesa' },
  { hex: '#059669', name: 'Esmeralda' },
  { hex: '#65A30D', name: 'Lima' },
  { hex: '#D97706', name: 'Ámbar' },
  { hex: '#EA580C', name: 'Naranja' },
  { hex: '#E11D48', name: 'Rubí' },
  { hex: '#9333EA', name: 'Violeta' },
  { hex: '#0F172A', name: 'Obsidiana' },
  { hex: '#FFFFFF', name: 'Blanco' }
];

const VECTOR_ICONS = {
  WALLET: { label: 'Cartera', path: 'M21 18v1c0 1.1-.9 2-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14c1.1 0 2 .9 2 2v1h-9a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9zm-9-2h10V8H12v8zm4-2.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z' },
  SAVINGS: { label: 'Ahorro', path: 'M19.83 7.5l-2.27-2.27c.07-.42.18-.81.32-1.15.23-.52-.15-1.08-.72-1.08H17c-1.1 0-2 .9-2 2H9c-3.87 0-7 3.13-7 7 0 2.09.92 3.97 2.38 5.25L4 19h3l.56-1.13c.79.23 1.62.36 2.44.36h4c.82 0 1.65-.13 2.44-.36L17 19h3l-.38-1.75c.86-.75 1.53-1.71 1.92-2.75H22v-4h-1.36c-.18-1.12-.52-2.13-.81-3zM15 11.5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z' },
  TRENDING: { label: 'Crecimiento', path: 'M16 6l2.29 2.29-4.88 4.88-4-4L2 16.59 3.41 18l6-6 4 4 6.3-6.29L22 12V6z' },
  BANK: { label: 'Banco', path: 'M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6l-9.5-5z' },
  PAYMENTS: { label: 'Pagos', path: 'M19 14V6c0-1.1-.9-2-2-2H3c-1.1 0-2 .9-2 2v8c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zm-9-1c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm13-6v11c0 1.1-.9 2-2 2H4v-2h17V7h2z' },
  GRAPH: { label: 'Gráfico', path: 'M11 2v20c-5.07-.5-9-4.79-9-10s3.93-9.5 9-10zm2.03 0v8.99H22c-.47-4.74-4.24-8.52-8.97-8.99zm0 11.01V22c4.74-.47 8.5-4.25 8.97-8.99h-8.97z' }
};

// =========================================================
// DEFAULTS & MODELS
// =========================================================
function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

function originalFinanceState() {
  return {
    incomeMode: 'solo',
    baremoGeneral: 0,
    earnings: [
      { id: 'earn_0', name: 'Adicional', type: 'fixed', amount: 0, quantity: 0, rate: 0 },
      { id: 'earn_1', name: 'Monto fijo', type: 'fixed', amount: 0, quantity: 0, rate: 0 },
      { id: 'earn_2', name: 'Nocturnidad', type: 'quantity_rate', amount: 0, quantity: 0, rate: 0 },
      { id: 'earn_3', name: 'Festivos', type: 'quantity_rate', amount: 0, quantity: 0, rate: 0 },
      { id: 'earn_4', name: 'Incentivos', type: 'fixed', amount: 0, quantity: 0, rate: 0 }
    ],
    deductions: [
      { id: 'ded_0', name: 'IRPF', type: 'percentage', value: 0 },
      { id: 'ded_1', name: 'Contingencias comunes', type: 'percentage', value: 0 },
      { id: 'ded_2', name: 'Desempleo', type: 'percentage', value: 0 },
      { id: 'ded_3', name: 'Formación profesional', type: 'percentage', value: 0 }
    ],
    partnerSalaries: [],
    months: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo'],
    monthNotes: ['', '', '', '', ''],
    // v153 · Sueldo asociado a cada mes de presupuesto ('' = sueldo actual).
    monthSalaryProfileIds: ['', '', '', '', ''],
    categories: [
      { id: 'cat_0', name: 'Servicios', values: [0, 0, 0, 0, 0] },
      { id: 'cat_1', name: 'Alquiler', values: [0, 0, 0, 0, 0] },
      { id: 'cat_2', name: 'Comida', values: [0, 0, 0, 0, 0] },
      { id: 'cat_3', name: 'Ahorro', values: [0, 0, 0, 0, 0] }
    ]
  };
}

const VALID_SIM_ITEM_MODES = ['annual', 'monthly', 'qty_monthly', 'qty_annual', 'baremo_ratio', 'extra_prorrateada'];
const VALID_SIM_ITEM_ROLES = ['none', 'anticipo', 'complemento'];

function defaultSimulatorItem(partial = {}) {
  const mode = VALID_SIM_ITEM_MODES.includes(partial.mode) ? partial.mode : 'annual';
  const simRole = VALID_SIM_ITEM_ROLES.includes(partial.simRole) ? partial.simRole : 'none';
  return {
    id: String(partial.id || uid('simi')).slice(0, 80),
    name: String(partial.name || 'Concepto').slice(0, 60),
    kind: partial.kind === 'variable' ? 'variable' : 'fixed',
    mode,
    simRole,
    amount: clamp(round2(Number(partial.amount) || 0), 0, 1e7),
    periods: Number(partial.periods) === 14 ? 14 : 12,
    quantity: clamp(round2(Number(partial.quantity) || 0), 0, 10000),
    rate: clamp(round2(Number(partial.rate) || 0), 0, 1e6),
    baremo: clamp(round4(Number(partial.baremo) || 0), 0, 1e6)
  };
}

function inferSimItemRoleByName(name, mode = '') {
  const s = String(name || '').trim();
  if (!s || mode === 'extra_prorrateada') return 'none';
  if (/extra\s*prorrat|paga\s*extra\s*prorrat|prorrat.*extra/i.test(s)) return 'none';
  if (/anticipo\s*laboral|\banticipo\b|salario\s*base|sueldo\s*base|\bbase\b/i.test(s)) return 'anticipo';
  if (/complemento|plus\s*fijo|antig[uü]edad/i.test(s)) return 'complemento';
  return 'none';
}

function getSimulatorItemMonthlyBase(item) {
  if (!item) return 0;
  if (item.mode === 'monthly') return round2(Number(item.amount) || 0);
  if (item.mode === 'qty_monthly') return round2((Number(item.quantity) || 0) * (Number(item.rate) || 0));
  if (item.mode === 'qty_annual') return round2(((Number(item.quantity) || 0) * (Number(item.rate) || 0)) / 12);
  if (item.mode === 'annual') {
    const p = item.periods === 14 ? 14 : 12;
    return round2((Number(item.amount) || 0) / p);
  }
  return 0;
}

function resolveSimulatorSideContext(items, baremoGeneralRaw = 0) {
  const list = Array.isArray(items) ? items : [];
  const baremoGeneral = clamp(round4(Number(baremoGeneralRaw) || 0), 0, 1e6);

  const explicitAnticipo = list.filter(it => it && it.simRole === 'anticipo' && it.mode !== 'extra_prorrateada' && it.mode !== 'baremo_ratio');
  const anticipoItems = explicitAnticipo.length > 0
    ? explicitAnticipo
    : list.filter(it => it && it.kind !== 'variable' && it.mode !== 'extra_prorrateada' && it.mode !== 'baremo_ratio' && inferSimItemRoleByName(it.name, it.mode) === 'anticipo');

  const anticipoIds = new Set(anticipoItems.map(it => it.id));
  const anticipo = round2(anticipoItems.reduce((sum, it) => sum + getSimulatorItemMonthlyBase(it), 0));

  const explicitComp = list.filter(it => it && it.simRole === 'complemento' && it.mode !== 'extra_prorrateada' && !anticipoIds.has(it.id));
  const compItems = explicitComp.length > 0
    ? explicitComp
    : list.filter(it => it && it.kind !== 'variable' && it.mode !== 'extra_prorrateada' && !anticipoIds.has(it.id) && inferSimItemRoleByName(it.name, it.mode) === 'complemento');

  const compIds = new Set(compItems.map(it => it.id));
  const complementos = round2(compItems.reduce((sum, it) => {
    if (it.mode === 'baremo_ratio') {
      return sum + (baremoGeneral > 0 && (Number(it.baremo) || 0) > 0 ? round2(anticipo * ((Number(it.baremo) || 0) / baremoGeneral)) : 0);
    }
    return sum + getSimulatorItemMonthlyBase(it);
  }, 0));

  return {
    baremoGeneral,
    anticipo,
    complementos,
    anticipoIds,
    compIds,
    anticipoCount: anticipoItems.length,
    complementosCount: compItems.length
  };
}

function computeSimulatorItemMonthly(item, ctx = null) {
  if (!item) return 0;
  if (item.mode === 'baremo_ratio') {
    if (!ctx || ctx.baremoGeneral <= 0 || (Number(item.baremo) || 0) <= 0 || ctx.anticipo <= 0) return 0;
    return round2(ctx.anticipo * ((Number(item.baremo) || 0) / ctx.baremoGeneral));
  }
  if (item.mode === 'extra_prorrateada') {
    if (!ctx) return 0;
    return round2((ctx.anticipo + ctx.complementos) / 4);
  }
  return getSimulatorItemMonthlyBase(item);
}

function computeSimulatorItemAnnual(item, ctx = null) {
  if (!item) return 0;
  if (item.mode === 'baremo_ratio') {
    return round2(computeSimulatorItemMonthly(item, ctx) * (item.periods === 14 ? 14 : 12));
  }
  if (item.mode === 'extra_prorrateada') {
    return round2(computeSimulatorItemMonthly(item, ctx) * 12);
  }
  if (item.mode === 'monthly') {
    return round2((Number(item.amount) || 0) * (item.periods === 14 ? 14 : 12));
  }
  if (item.mode === 'qty_monthly') {
    return round2((Number(item.quantity) || 0) * (Number(item.rate) || 0) * 12);
  }
  if (item.mode === 'qty_annual') {
    return round2((Number(item.quantity) || 0) * (Number(item.rate) || 0));
  }
  return round2(Number(item.amount) || 0);
}

function computeSimulatorBreakdownTotals(items, baremoGeneral = 0) {
  const list = Array.isArray(items) ? items : [];
  const ctx = resolveSimulatorSideContext(list, baremoGeneral);
  let fixed = 0;
  let variable = 0;
  list.forEach(it => {
    const val = computeSimulatorItemAnnual(it, ctx);
    if (it.kind === 'variable') variable = round2(variable + val);
    else fixed = round2(fixed + val);
  });
  return {
    fixed,
    variable,
    total: round2(fixed + variable),
    ctx
  };
}

function defaultSimulatorState() {
  return {
    currentGrossAnnual: 0,
    currentPeriods: 12,
    currentSsPct: 6.5,
    currentIrpfMode: 'auto',
    currentIrpfManualPct: 0,
    currentUseBreakdown: false,
    currentBaremoGeneral: 0,
    currentItems: [],
    offerGrossAnnual: 0,
    offerBonusAnnual: 0,
    offerPeriods: 12,
    offerSsPct: 6.5,
    offerIrpfMode: 'auto',
    offerIrpfManualPct: 0,
    offerUseBreakdown: false,
    offerBaremoGeneral: 0,
    offerScaleBaseWithBaremo: true,
    offerItems: []
  };
}

function normalizeSimulatorState(raw) {
  const base = defaultSimulatorState();
  const merged = raw && typeof raw === 'object' ? { ...base, ...raw } : base;
  merged.currentBaremoGeneral = clamp(round4(Number(merged.currentBaremoGeneral) || 0), 0, 1e6);
  merged.offerBaremoGeneral = clamp(round4(Number(merged.offerBaremoGeneral) || 0), 0, 1e6);
  merged.offerScaleBaseWithBaremo = merged.offerScaleBaseWithBaremo !== false;
  merged.currentItems = Array.isArray(merged.currentItems)
    ? merged.currentItems.map(it => defaultSimulatorItem(it))
    : [];
  merged.offerItems = Array.isArray(merged.offerItems)
    ? merged.offerItems.map(it => defaultSimulatorItem(it))
    : [];
  merged.currentUseBreakdown = Boolean(merged.currentUseBreakdown && merged.currentItems.length >= 0);
  merged.offerUseBreakdown = Boolean(merged.offerUseBreakdown && merged.offerItems.length >= 0);
  if (merged.currentUseBreakdown) {
    merged.currentGrossAnnual = computeSimulatorBreakdownTotals(merged.currentItems, merged.currentBaremoGeneral).total;
  }
  if (merged.offerUseBreakdown) {
    merged.offerGrossAnnual = computeSimulatorBreakdownTotals(merged.offerItems, merged.offerBaremoGeneral).total;
  }
  return merged;
}

// v195 · Dataset IRPF central y versionado. Las escalas se pueden
// refrescar desde un JSON público sin clave (Guía Fiscal, CC BY 4.0,
// con norma/fuente oficial por fila); mínimos y parámetros generales
// quedan versionados en la app porque esa fuente no los publica.
function defaultIrpfScaleDataset() {
  const stateScale = [[12450,9.5],[20200,12],[35200,15],[60000,18.5],[300000,22.5],[null,24.5]];
  const stateMinimum = { taxpayer:5550, descendants:[2400,2700,4000,4500], under3:2800 };
  // Cada escala: [límite superior de base liquidable, tipo autonómico %].
  const communities = [
    { key:'andalucia', label:'Andalucía', minimum:{ taxpayer:5790, descendants:[2510,2820,4170,4700], under3:2920 },
      scale:[[13000,9.5],[21100,12],[35200,15],[60000,18.5],[null,22.5]] },
    { key:'aragon', label:'Aragón',
      scale:[[13072.5,9.5],[21210,12],[36960,15],[52500,18.5],[60000,20.5],[80000,23],[90000,24],[130000,25],[null,25.5]] },
    { key:'asturias', label:'Asturias', minimum:{ taxpayer:6105, descendants:[2640,2970,4400,4950], under3:3080 },
      scale:[[12450,9],[17707.2,12],[33007.2,14],[53407.2,19.2],[70000,21.5],[90000,22.5],[175000,25],[null,26]] },
    { key:'baleares', label:'Illes Balears', minimum:{ taxpayer:5550, descendants:[2400,2970,4400,4950], under3:2800 },
      scale:[[10000,9],[18000,11.25],[30000,14.25],[48000,17.5],[70000,19],[90000,21.75],[120000,22.75],[175000,23.75],[null,24.75]] },
    { key:'canarias', label:'Canarias', minimum:{ taxpayer:5606, descendants:[2424,2727,4040,4545], under3:2828 },
      scale:[[13748,9],[19422,11.5],[35924,14],[57566,18.5],[93268,23.5],[123745,25],[null,26]] },
    { key:'cantabria', label:'Cantabria',
      scale:[[13000,8.5],[21000,11],[35200,14.5],[60000,18],[90000,22.5],[null,24.5]] },
    { key:'castilla-la-mancha', label:'Castilla-La Mancha',
      scale:[[12450,9.5],[20200,12],[35200,15],[60000,18.5],[null,22.5]] },
    { key:'castilla-y-leon', label:'Castilla y León',
      scale:[[12450,9],[20200,12],[35200,14],[53407.2,18.5],[null,21.5]] },
    { key:'cataluna', label:'Cataluña',
      scale:[[12500,9.5],[22000,12.5],[33000,16],[53000,19],[90000,21.5],[120000,23.5],[175000,24.5],[null,25.5]] },
    { key:'extremadura', label:'Extremadura',
      scale:[[12450,7.75],[20200,9.75],[24200,16],[35200,17.5],[60000,21],[80200,23.5],[99200,24],[120200,24.5],[null,25]] },
    { key:'galicia', label:'Galicia', minimum:{ taxpayer:5789, descendants:[2503,2816,4172,4694], under3:2920 },
      scale:[[12985.35,9],[21068.6,11.65],[35200,14.9],[60000,18.4],[null,22.5]] },
    { key:'madrid', label:'Comunidad de Madrid', minimum:{ taxpayer:5956.65, descendants:[2575.85,2897.83,4400,4950], under3:3005.16 },
      scale:[[13362.22,8.5],[19004.63,10.7],[35425.68,12.8],[57320.4,17.4],[null,20.5]] },
    { key:'murcia', label:'Región de Murcia',
      scale:[[12450,9.5],[20200,11.2],[34000,13.3],[60000,17.9],[null,22.5]] },
    { key:'rioja', label:'La Rioja',
      scale:[[12450,8],[20200,10.6],[35200,13.6],[40000,17.8],[50000,18.3],[60000,19],[120000,24.5],[null,27]] },
    { key:'valencia', label:'Comunitat Valenciana', minimum:{ taxpayer:6105, descendants:[2640,2970,4400,4950], under3:3080 },
      scale:[[12000,8.8],[22000,11.7],[32000,14.6],[42000,17],[52000,19.4],[62000,21.9],[72000,24.4],[100000,26.1],[150000,27.35],[200000,28.35],[null,29.35]] },
    { key:'ceuta-melilla', label:'Ceuta y Melilla', quotaDeductionPct:60,
      scale:[[12450,9.5],[20200,12],[35200,15],[60000,18.5],[null,22.5]] }
  ];
  return { stateScale, stateMinimum, communities };
}

function defaultIrpfTaxRules() {
  const dataset = defaultIrpfScaleDataset();
  return {
    // Ejercicio de las escalas integradas. No se renombra al año actual:
    // si el refresco público aún no trajo el ejercicio nuevo, la app lo
    // marca como pendiente en vez de fingir que ya está actualizado.
    taxYear: 2026,
    datasetVersion: '2026-integrada-v195',
    datasetSource: 'integrada',
    sourceUrl: 'https://guiafiscal.es/datos/',
    verifiedAt: '',
    checkedAt: '',
    nextCheckAt: 0,
    updateError: '',
    pendingTaxYear: 0,
    pendingDatasetVersion: '',
    pendingVerifiedAt: '',
    pendingScales: null,
    communityKey: 'cataluna',
    stateScale: dataset.stateScale,
    stateMinimum: dataset.stateMinimum,
    communities: dataset.communities,
    lastUpdatedLabel: 'Base integrada 2026 · pendiente de comprobación',
    sourceSummary: 'Escala estatal + autonómica de la comunidad elegida; mínimos y parámetros generales LIRPF versionados en la app',
    onePayerThresholdEuro: 22000.0,
    multiPayerThresholdEuro: 15876.0,
    generalDeductibleExpenseEuro: 2000.0,
    personalMinimumEuro: 5550.0,
    art20MaxIncomeFullEuro: 14852.0,
    art20MaxIncomeZeroEuro: 19747.5,
    art20MaxReductionEuro: 7302.0,
    art20Slope: 1.4917,
    brackets: [
      { upToEuro: 12450.0, ratePercent: 19.0 },
      { upToEuro: 20200.0, ratePercent: 24.0 },
      { upToEuro: 35200.0, ratePercent: 30.0 },
      { upToEuro: 60000.0, ratePercent: 37.0 },
      { upToEuro: 300000.0, ratePercent: 45.0 },
      { upToEuro: null, ratePercent: 47.0 }
    ],
    sourceDomains: [],
    isSyncedFromLegislation: false
  };
}

function defaultCustomization() {
  return {
    themeMode: 'SYSTEM',
    palette: 'INDIGO_EMERALD',
    seasonalTheme: 'NONE',
    fullTheme: 'NONE',
    fontFamily: 'DEFAULT',
    autoPrivacyOnBackground: false,
    autoPrivacyIdleSec: 0,
    customButtonColorHex: null,
    customPositiveColorHex: null,
    customNegativeColorHex: null,
    customNumberColorHex: null,
    customTextColorHex: null,
    customCardColorHex: null,
    customPageBgColorHex: null,
    customAccentColorHex: null,
    backgroundMode: 'SOLID',
    wallpaperDataUrl: null,
    wallpaperSourceUrl: '',
    wallpaperOverlayAlpha: 0.38,
    appIconMode: 'EURO_MONOGRAM',
    vectorIcon: 'WALLET',
    iconShape: 'ROUNDED',
    customIconDataUrl: null,
    customIconSourceUrl: '',
    geminiApiKey: '',
    densityMode: 'COMFORTABLE',
    fontScale: 'MD'
  };
}

function defaultUiPrefs() {
  return {
    activeTab: 'RESUMEN',
    startupTab: 'RESUMEN',
    homeTabMigrated: true,
    hiddenTabs: {},
    hiddenTabsUpdatedAt: 0,
    cleanSectionsHidden: {},
    earningsExpanded: false,
    deductionsExpanded: false,
    partnersExpanded: false,
    payslipsExpanded: false,
    payslipAveragesExpanded: false,
    expandedPayslipIds: {},
    showBrackets: false,
    payersMode: 'ONE_PAYER',
    annualPeriodsOverride: null,
    expandedEarningIds: {},
    expandedDebtIds: {},
    debtsExpanded: false,
    debtSortMode: 'FINISH',
    debtOrder: [],
    savingsFilter: 'ALL',
    savingsSortMode: 'PRIORITY',
    savingsGoalsExpanded: false,
    expandedSavingsIds: {},
    summaryStripCollapsed: false,
    homeCardLayout: ['hero','kpis','charts','bottom'],
    homeCardVisibility: {},
    homeWidgetLayout: [],
    homeWidgetVisibility: {},
    homeQuickEditByScope: {},
    simCurAdvExpanded: false,
    simOffAdvExpanded: false,
    simCurBreakdownExpanded: false,
    simOffBreakdownExpanded: false,
    budgetViewMode: 'FOCUS',
    budgetFocusMonthIdx: 0,
    mobileLedgersExpanded: {},
    privacyMode: false,
    calSyncEnabled: false,
    calSyncStart: '',
    calSyncEnd: '',
    calSyncExpanded: false
  };
}

function defaultCalendarTags() {
  return [
    { id: 'tag_worked', name: 'Trabajado', color: '#059669', emoji: '💼' },
    { id: 'tag_vacation', name: 'Vacaciones', color: '#0284C7', emoji: '🏖️' },
    { id: 'tag_holiday', name: 'Festivo', color: '#E11D48', emoji: '🎉' },
    { id: 'tag_night', name: 'Nocturnidad', color: '#8B5CF6', emoji: '🌙' },
    { id: 'tag_payday', name: 'Cobro', color: '#10B981', emoji: '💶' },
    { id: 'tag_due', name: 'Vencimiento', color: '#F59E0B', emoji: '⏰' },
    { id: 'tag_off', name: 'Libre / Descanso', color: '#0D9488', emoji: '🛋️' },
    { id: 'tag_medical', name: 'Médico / Baja', color: '#D97706', emoji: '🩺' },
    { id: 'tag_overtime', name: 'Horas extra', color: '#7C3AED', emoji: '⚡' }
  ];
}

function defaultCalendarState() {
  return {
    tags: defaultCalendarTags(),
    days: {},
    paydayRule: { mode: 'off', day: 1 },
    warranties: []
  };
}

/* v251: garantías y renovaciones enlazadas al calendario. Viven en
   calendarState: viajan en su nube (propia y, en detalle, del hogar)
   y en la copia de seguridad, como el resto del calendario. */
function normalizeCalendarWarranty(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 80);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : '';
  if (!name || !date) return null;
  const remindRaw = Math.round(Number(raw.remindDays) || 0);
  return {
    id: String(raw.id || `war_${idx}_${uid('w')}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60),
    name,
    kind: raw.kind === 'renovacion' ? 'renovacion' : 'garantia',
    date,
    remindDays: [0, 7, 15, 30, 60, 90].includes(remindRaw) ? remindRaw : 30,
    note: String(raw.note || '').trim().slice(0, 200)
  };
}
function normalizeCalendarWarranties(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, 100)
    .map((w, i) => normalizeCalendarWarranty(w, i))
    .filter(w => w && !seen.has(w.id) && seen.add(w.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/* v251: CSV para Excel en español (; y coma decimal, con BOM). */
function csvCell(value) {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // anti inyección de fórmulas
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function csvAmount(value) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  return n.toFixed(2).replace('.', ',');
}
function buildCsvText(rows) {
  return '\uFEFF' + (rows || []).map(row => (row || []).map(csvCell).join(';')).join('\r\n') + '\r\n';
}
function downloadCsvText(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeCalendarPaydayRule(raw) {
  const mode = raw && ['lastBusinessDay', 'fixedDay'].includes(raw.mode) ? raw.mode : 'off';
  const day = Math.min(31, Math.max(1, Math.round(Number(raw?.day) || 1)));
  return { mode, day };
}

function normalizeHex6(raw, fallback = '#4F46E5') {
  const s = String(raw || '').trim().toUpperCase();
  if (/^#[0-9A-F]{6}$/.test(s)) return s;
  if (/^[0-9A-F]{6}$/.test(s)) return `#${s}`;
  return fallback;
}

function getCalendarTagFallbackColor(index = 0) {
  const n = Math.max(0, Number(index) || 0);
  const hue = (n * 137.508) % 360;
  const lightness = n % 2 === 0 ? 46 : 56;
  const saturation = 72;
  const chroma = (1 - Math.abs(2 * lightness / 100 - 1)) * saturation / 100;
  const x = chroma * (1 - Math.abs((hue / 60) % 2 - 1));
  const m = lightness / 100 - chroma / 2;
  let rgb;
  if (hue < 60) rgb = [chroma, x, 0];
  else if (hue < 120) rgb = [x, chroma, 0];
  else if (hue < 180) rgb = [0, chroma, x];
  else if (hue < 240) rgb = [0, x, chroma];
  else if (hue < 300) rgb = [x, 0, chroma];
  else rgb = [chroma, 0, x];
  return '#' + rgb.map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function normalizeCalendarTag(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const safeId = String(raw.id || `tag_${idx}_${uid('t')}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const safeName = String(raw.name || '').trim().slice(0, 40);
  if (!safeId || !safeName) return null;
  const fallbackColor = getCalendarTagFallbackColor(idx);
  return {
    id: safeId,
    name: safeName,
    color: normalizeHex6(raw.color, fallbackColor),
    emoji: String(raw.emoji || '').trim().slice(0, 12)
  };
}

function getCalendarSemanticType(tag) {
  if (!tag || typeof tag !== 'object') return '';
  const id = String(tag.id || '').toLowerCase();
  const name = String(tag.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (id === 'tag_night' || /nocturn|noche|turno.?noche|night/.test(name)) return 'type-night';
  if (id === 'tag_holiday' || /festiv|feriado|fiesta|holiday/.test(name)) return 'type-holiday';
  if (id === 'tag_payday' || /cobro|nomina|salario|sueldo|payday|ingreso|paga/.test(name)) return 'type-payday';
  if (id === 'tag_due' || /vencim|factura|cuota|recibo|due|cargo|pago/.test(name)) return 'type-due';
  return '';
}

function normalizeCalendarDay(raw, validTagIds = null) {
  if (!raw || typeof raw !== 'object') return null;
  let tagIds = Array.isArray(raw.tagIds)
    ? raw.tagIds.map(x => String(x || '').trim().slice(0, 40)).filter(Boolean)
    : [];
  tagIds = Array.from(new Set(tagIds));
  if (validTagIds instanceof Set) {
    tagIds = tagIds.filter(id => validTagIds.has(id));
  }
  tagIds = tagIds.slice(0, 12);
  const colorRaw = String(raw.color || '').trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(colorRaw) ? colorRaw.toUpperCase() : '';
  const note = String(raw.note || '').trim().slice(0, 280);
  const autoPayday = raw.autoPayday === true && tagIds.length > 0;
  if (tagIds.length === 0 && !color && !note) return null;
  const out = { tagIds };
  if (color) out.color = color;
  if (note) out.note = note;
  if (autoPayday) out.autoPayday = true;
  return out;
}

function normalizeCalendarState(raw) {
  if (!raw || typeof raw !== 'object') return defaultCalendarState();
  const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
  const seenTagIds = new Set();
  const tags = [];
  rawTags.slice(0, 40).forEach((t, idx) => {
    const norm = normalizeCalendarTag(t, idx);
    if (norm && !seenTagIds.has(norm.id)) {
      seenTagIds.add(norm.id);
      tags.push(norm);
    }
  });
  const baseTags = tags.length > 0 ? tags : (Array.isArray(raw.tags) && raw.tags.length === 0 && raw.days && Object.keys(raw.days).length === 0 ? defaultCalendarTags() : (tags.length === 0 && raw.tags === undefined ? defaultCalendarTags() : []));
  // Preserve all user tags, but add any missing built-in semantic day types.
  // Existing custom labels such as "Turno noche" or "Día de pago" satisfy the
  // corresponding type and are never duplicated or replaced.
  const finalTags = [...baseTags];
  const semanticDefaults = defaultCalendarTags().filter(t => ['tag_night', 'tag_holiday', 'tag_payday', 'tag_due'].includes(t.id));
  semanticDefaults.forEach(defaultTag => {
    if (!finalTags.some(tag => getCalendarSemanticType(tag) === getCalendarSemanticType(defaultTag)) && finalTags.length < 40) {
      finalTags.push(defaultTag);
    }
  });
  const validTagIds = new Set(finalTags.map(t => t.id));
  const days = {};
  if (raw.days && typeof raw.days === 'object' && !Array.isArray(raw.days)) {
    const entries = Object.entries(raw.days).filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(String(k)));
    entries.sort((a, b) => a[0].localeCompare(b[0]));
    for (const [dateKey, dayVal] of entries.slice(-2000)) {
      const normDay = normalizeCalendarDay(dayVal, validTagIds);
      if (normDay) days[dateKey] = normDay;
    }
  }
  return { tags: finalTags, days, paydayRule: normalizeCalendarPaydayRule(raw.paydayRule),
    warranties: normalizeCalendarWarranties(raw.warranties) };
}

function formatIsoDateLocal(year, monthIdx, dayNum) {
  return `${String(year).padStart(4, '0')}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
}

function todayIsoLocal() {
  const d = new Date();
  return formatIsoDateLocal(d.getFullYear(), d.getMonth(), d.getDate());
}

// =========================================================
// STATE
// =========================================================
let financeState = originalFinanceState();
let salaryProfiles = [];
let activeSalaryProfileId = null;
let payslips = [];
let payslipBreakdowns = {};
let taxRules = defaultIrpfTaxRules();
let customization = defaultCustomization();
let uiPrefs = defaultUiPrefs();
let calendarState = defaultCalendarState();
let calendarUiState = {
  year: new Date().getFullYear(),
  month: new Date().getMonth(),
  brushMode: 'EDIT', // 'EDIT' | 'TAG' | 'ERASE' | 'MULTI'
  brushTagId: null,
  filterTagId: null,
  toolsExpanded: false,
  statsExpanded: false,
  hoursExpanded: false,
  listExpanded: false,
  rangeStart: '',
  rangeEnd: '',
  hoursRangeStart: '',
  hoursRangeEnd: '',
  selectedDates: [],
  multiTagId: null
};
let simulatorState = defaultSimulatorState();
let editingSimItemKey = null;
let debts = [];
let debtCloudMeta = {};
let debtCloudTimers = {};
let lastDebtActionUndo = null;
let payslipCloudMeta = {};
let payslipCloudTimers = {};
let savingsGoals = [];
let savingsCloudMeta = {};
let savingsCloudTimers = {};
let lastSavingsUndo = null;
let undoHistory = [];
let pendingTypingSnapshot = null;
let typingCommitTimer = null;

let payslipAnalysisState = { status: 'idle', completed: 0, total: 0, error: '' };
let aiAuditState = { status: 'idle', error: '', report: null };
let aiLastExtraction = null;
let showGeminiKeyPlain = false;
let legislationSyncState = { status: 'idle', error: '' };
let guestSessionActive = false;
let hasEnteredAppOnce = false;
let initialAuthCheckTimer = null;
let customSheetTab = 'APPEARANCE';
let activeColorRoleKey = null;
const expandedBudgetCatIds = new Set();
const initialUrlParams = new URLSearchParams(window.location.search);
const launchShortcutTab = (initialUrlParams.get('tab') || '').trim().toUpperCase();
const launchShortcutAction = (initialUrlParams.get('action') || '').trim().toLowerCase();
let shortcutActionHandled = false;
if (launchShortcutTab || launchShortcutAction) {
  try { history.replaceState(null, '', window.location.pathname + window.location.hash); } catch (_) {}
}

// v177: compartir personalizable por pestaña y nivel.
//  none    = no se comparte (la otra cuenta ve lo propio en esa pestaña)
//  summary = solo totales/resumen, en un documento resumen separado;
//            el detalle NUNCA viaja a la otra cuenta
//  detail  = detalle completo, como hasta v176
// Sueldo y Presupuesto viven en el mismo documento finance: si no son
// ambos detail, el miembro lee un documento filtrado (financeViews)
// generado por el titular, nunca el documento completo.
// Siempre privados: apariencia, clave Gemini, borrador del Simulador
// de salario y tablas IRPF locales.
const SHARE_LEVELS = ['none', 'summary', 'detail'];
const SHAREABLE_TABS = [
  { key: 'salary', label: 'Sueldo', desc: 'Total a ingresar o todos los ítems', summaryDesc: 'Solo el total neto a ingresar' },
  { key: 'budget', label: 'Presupuesto', desc: 'Total por mes o todas las categorías', summaryDesc: 'Solo el total de cada mes' },
  { key: 'payslips', label: 'Nóminas', desc: 'Última nómina o todo el historial', summaryDesc: 'Cantidad y neto de la última' },
  { key: 'debts', label: 'Deudas', desc: 'Total pendiente o cada deuda', summaryDesc: 'Total pendiente y cuota mensual' },
  { key: 'savings', label: 'Ahorros', desc: 'Total ahorrado o cada meta', summaryDesc: 'Total ahorrado y objetivo' },
  { key: 'calendar', label: 'Calendario', desc: 'Conteo por etiqueta o días y notas', summaryDesc: 'Cantidad de días por etiqueta, sin fechas ni notas' },
  { key: 'supermarkets', label: 'Supermercados', desc: 'Tickets y precios o solo el gasto', summaryDesc: 'Cantidad de tickets y gasto del último mes' }
];
// Secciones de almacenamiento legadas (compatibilidad con documentos y
// clientes anteriores): finance = sueldo+presupuesto. v187: loans queda
// solo como clave legada en false para compatibilidad con reglas ya
// desplegadas; el simulador de préstamos ya no existe en la app.
const SHAREABLE_SECTIONS = [
  { key: 'finance', label: 'Sueldo y Presupuesto', desc: 'Configuración de ingresos, gastos y meses' },
  { key: 'payslips', label: 'Nóminas', desc: 'Registros e importes de nóminas' },
  { key: 'debts', label: 'Deudas', desc: 'Deudas, saldos y pagos mensuales' },
  { key: 'savings', label: 'Ahorros', desc: 'Metas de ahorro y progreso' }
];

function defaultSharedSections() {
  return { finance: true, payslips: true, debts: true, savings: true, loans: false };
}

function normalizeSharedSections(raw) {
  if (!raw || typeof raw !== 'object') return noSharedSections();
  const out = {};
  SHAREABLE_SECTIONS.forEach(sec => {
    // v177 fail-closed: una clave ausente o inválida NO comparte.
    // Antes caía a true y una sección nueva quedaba compartida sola.
    out[sec.key] = raw[sec.key] === true;
  });
  out.loans = false; // v187: compatibilidad legada, sin simulador de préstamos.
  return out;
}

function defaultShareLevels() {
  // Como hasta v176 (detalle), salvo Calendario, que era privado.
  return { salary: 'detail', budget: 'detail', payslips: 'detail', debts: 'detail', savings: 'detail', calendar: 'none', supermarkets: 'none', simulator: 'none' };
}
function noShareLevels() {
  const out = {};
  SHAREABLE_TABS.forEach(t => { out[t.key] = 'none'; });
  out.simulator = 'none'; // v187: clave legada exigida por reglas desplegadas.
  return out;
}
function detailShareLevels() {
  const out = {};
  SHAREABLE_TABS.forEach(t => { out[t.key] = 'detail'; });
  out.simulator = 'none'; // v187: el simulador salarial es privado.
  return out;
}
function shareLevelsToSections(levels) {
  const lv = normalizeShareLevels(levels);
  return {
    finance: lv.salary !== 'none' || lv.budget !== 'none',
    payslips: lv.payslips !== 'none',
    debts: lv.debts !== 'none',
    savings: lv.savings !== 'none',
    loans: false
  };
}
function sectionsToShareLevels(sections) {
  // v179 fail-closed: sin mapa legado no se comparte nada.
  if (!sections || typeof sections !== 'object') return noShareLevels();
  const s = normalizeSharedSections(sections);
  return {
    salary: s.finance ? 'detail' : 'none',
    budget: s.finance ? 'detail' : 'none',
    payslips: s.payslips ? 'detail' : 'none',
    debts: s.debts ? 'detail' : 'none',
    savings: s.savings ? 'detail' : 'none',
    calendar: 'none',
    supermarkets: 'none',
    simulator: 'none'
  };
}
function normalizeShareLevels(raw, legacySections = null) {
  if (!raw || typeof raw !== 'object') {
    return legacySections ? sectionsToShareLevels(legacySections) : noShareLevels();
  }
  const hasAnyLevel = SHAREABLE_TABS.some(t => SHARE_LEVELS.includes(raw[t.key]));
  const legacy = (!hasAnyLevel && legacySections) ? sectionsToShareLevels(legacySections) : null;
  const out = {};
  SHAREABLE_TABS.forEach(t => {
    // Fail-closed: si el mapa trae algún nivel, el ausente/inválido es
    // none. El legado solo deriva niveles cuando no hay ninguno.
    out[t.key] = SHARE_LEVELS.includes(raw[t.key]) ? raw[t.key] : (legacy ? legacy[t.key] : 'none');
  });
  out.simulator = 'none'; // v187: aunque un documento viejo diga detail.
  return out;
}
function getShareLevelsSignature(raw, legacySections = null) {
  const lv = normalizeShareLevels(raw, legacySections);
  return SHAREABLE_TABS.map(t => lv[t.key][0]).join(''); // n/s/d por pestaña
}
function countSharedLevels(raw, legacySections = null) {
  const lv = normalizeShareLevels(raw, legacySections);
  return SHAREABLE_TABS.reduce((acc, t) => acc + (lv[t.key] !== 'none' ? 1 : 0), 0);
}
function shareLevelLabelEs(level) {
  return level === 'detail' ? 'Detalle completo' : (level === 'summary' ? 'Solo total' : 'No compartir');
}
function formatShareLevelsSummaryEs(levels, legacySections = null) {
  const lv = normalizeShareLevels(levels, legacySections);
  const parts = SHAREABLE_TABS.filter(t => lv[t.key] !== 'none')
    .map(t => lv[t.key] === 'summary' ? `${t.label} (solo total)` : t.label);
  return parts.length ? parts.join(', ') : 'Ninguna sección';
}

function getSharedSectionsSignature(raw) {
  const norm = normalizeSharedSections(raw);
  return SHAREABLE_SECTIONS.map(sec => (norm[sec.key] ? '1' : '0')).join('');
}

function countSharedSections(raw) {
  const norm = normalizeSharedSections(raw);
  return SHAREABLE_SECTIONS.reduce((acc, sec) => acc + (norm[sec.key] ? 1 : 0), 0);
}

function isSectionShared(sectionKey, sharedOverride = null) {
  // v178: el override puede ser mapa de niveles; antes 'detail' !== true
  // y la siembra escribía en la cuenta propia en vez del hogar.
  if (sharedOverride && typeof sharedOverride === 'object'
      && SHAREABLE_TABS.some(t => SHARE_LEVELS.includes(sharedOverride[t.key]))) {
    const lv = normalizeShareLevels(sharedOverride);
    if (sectionKey === 'finance') return lv.salary !== 'none' || lv.budget !== 'none';
    if (sectionKey === 'loans') return false;
    return lv[sectionKey] !== 'none' && lv[sectionKey] !== undefined;
  }
  const map = sharedOverride !== null ? normalizeSharedSections(sharedOverride) : normalizeSharedSections(cloudState.sharedSections);
  if (!Object.prototype.hasOwnProperty.call(map, sectionKey)) return false;
  return Boolean(map[sectionKey]);
}

function getMembershipHouseholdCode() {
  return cloudState.membershipHouseholdCode || cloudState.householdCode || '';
}
function getMembershipSharedSections() {
  return normalizeSharedSections(cloudState.membershipSharedSections || cloudState.sharedSections);
}
function getMembershipShareLevels() {
  return normalizeShareLevels(cloudState.membershipShareLevels, cloudState.membershipSharedSections);
}
function getEffectiveShareLevels() {
  if (isOwnDataView()) return noShareLevels();
  return normalizeShareLevels(cloudState.shareLevels, cloudState.sharedSections);
}
function getShareLevel(tabKey) {
  return getEffectiveShareLevels()[tabKey] || 'none';
}
/* Lote C: identidad del alcance en pantalla (cuenta + vista + hogar +
   niveles + rol). Todo lo efímero de UI que pueda tocar datos
   (deshacer global y del asistente, overlays, historiales, búsqueda,
   modales con guardado diferido, atajos) se etiqueta con esta clave y
   se invalida si cambia: un deshacer o un guardado pensado para el
   alcance anterior nunca debe caer sobre el nuevo. */
function getUiScopeParts() {
  const uid = cloudState.user?.uid || (guestSessionActive ? 'guest' : 'anon');
  const membership = getMembershipHouseholdCode() || '';
  const view = isOwnDataView() ? 'own' : 'shared';
  const levels = getEffectiveShareLevels();
  return {
    uid, membership, view, levels,
    role: cloudState.householdRole || 'viewer',
    owner: Boolean(cloudState.user && cloudState.householdOwnerUid === cloudState.user.uid),
    meta: Boolean(cloudState.householdMetaExists)
  };
}
function getUiScopeKey() {
  const p = getUiScopeParts();
  return [p.uid, p.view, p.membership || '-', getShareLevelsSignature(p.levels),
    p.role, p.owner ? 'owner' : 'member', p.meta ? 'meta' : 'nometa'].join('|');
}
/* ¿El alcance ya resolvió? Con sesión Google y membresía conocida pero
   meta sin cargar, el nivel/rol todavía puede cambiar solo: los atajos
   y overlays esperan a esto en vez de abrir sobre un alcance provisorio. */
function isUiScopeResolved() {
  if (!cloudState.user) return true; // invitado / sin sesión: alcance local
  if (!cloudState.profileLoaded) return false;
  if (getMembershipHouseholdCode() && !cloudState.householdMetaExists
      && !isHouseholdOwnerKnown()) return false;
  return true;
}
const SHARE_LEVEL_RANK = { none: 0, summary: 1, detail: 2 };
/* Baja de acceso entre dos claves de alcance: cambia cuenta/vista/hogar,
   se pierde la meta, el rol pasa a solo-ver o algún nivel baja. Subir
   de nivel no obliga a cerrar nada; bajar sí (lo abierto puede mostrar
   o guardar detalle que ya no corresponde). */
function uiScopeDowngraded(prevKey, nextKey) {
  if (!prevKey || prevKey === nextKey) return false;
  const a = String(prevKey).split('|'), b = String(nextKey).split('|');
  if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) return true;
  if (a[6] === 'meta' && b[6] !== 'meta') return true;
  if (a[4] !== 'viewer' && b[4] === 'viewer' && b[5] !== 'owner') return true;
  const sigA = a[3] || '', sigB = b[3] || '';
  const rankOf = ch => (ch === 'd' ? 2 : (ch === 's' ? 1 : 0));
  for (let i = 0; i < Math.max(sigA.length, sigB.length); i++) {
    if (rankOf(sigB[i]) < rankOf(sigA[i])) return true;
  }
  return false;
}
/* v311: prueba local de titular ya confirmado por la meta (o por el
   documento de miembro role=owner, que las reglas solo dejan crear al
   titular) en ESTE dispositivo y cuenta. Si la meta tarda o falla al
   abrir, el titular no cae a solo-ver: antes la pestaña se pintaba
   antes de precargar la meta, el listener de miembro lo bajaba a
   viewer y nadie repintaba al confirmarse el titular. La prueba no
   abre nada a un receptor: solo se escribe tras confirmación de la
   meta/miembro owner, se ignora si la meta dice otro titular y las
   reglas de Firestore siguen mandando en la nube. */
function householdOwnerProofKey(uid) {
  return `economia_household_owner_v311:${uid}`;
}
function rememberHouseholdOwnerProof(uid, code) {
  if (!uid || !isValidHouseholdCode(code)) return;
  try { localStorage.setItem(householdOwnerProofKey(uid), normalizeHouseholdCode(code)); } catch (_) {}
}
function clearHouseholdOwnerProof(uid, code = '') {
  if (!uid) return;
  try {
    const key = householdOwnerProofKey(uid);
    if (!code || localStorage.getItem(key) === normalizeHouseholdCode(code)) {
      localStorage.removeItem(key);
    }
  } catch (_) {}
}
function hasHouseholdOwnerProof(uid, code) {
  if (!uid || !isValidHouseholdCode(code)) return false;
  try {
    return localStorage.getItem(householdOwnerProofKey(uid)) === normalizeHouseholdCode(code);
  } catch (_) { return false; }
}
function isHouseholdOwnerKnown() {
  if (!cloudState.user) return false;
  if (cloudState.householdMetaExists
      && cloudState.householdOwnerUid === cloudState.user.uid) return true;
  // Meta aún sin cargar (o borrada para recrearla): vale la prueba
  // local, salvo que la meta ya haya dicho otro titular.
  return !cloudState.householdOwnerUid
    && hasHouseholdOwnerProof(cloudState.user.uid, getMembershipHouseholdCode());
}
function isOwnDataView() {
  // v178: el titular siempre ve lo suyo en el alcance del hogar; la
  // vista Propio es solo para quien recibe lo compartido.
  return cloudState.dataView === 'own' && Boolean(getMembershipHouseholdCode())
    && !isHouseholdOwnerKnown();
}
function noSharedSections() {
  const out = {};
  SHAREABLE_SECTIONS.forEach(sec => { out[sec.key] = false; });
  out.loans = false; // v187: compatibilidad legada.
  return out;
}

function normalizeFontScale(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'SM' || s === 'MD' || s === 'LG') return s;
  return 'MD';
}

// Firebase runtime & sync state
let fb = { ready: false, auth: null, db: null, fns: null };
let cloudState = {
  status: 'local',
  user: null,
  error: '',
  currentExists: false,
  baseExists: false,
  householdCode: '',
  // v175: householdCode/sharedSections son el alcance EFECTIVO en pantalla.
  // La membresía se guarda aparte para poder ver lo propio sin salir del hogar.
  membershipHouseholdCode: '',
  membershipSharedSections: noSharedSections(),
  // v177: niveles de acceso de ESTA cuenta (titular = detalle en todo) y
  // niveles que el titular comparte con los miembros (meta del hogar).
  // v179 fail-closed hasta resolver membresía (la precarga corrige
  // al titular a detalle; antes un receptor arrancaba como owner).
  membershipShareLevels: noShareLevels(),
  householdShareLevels: noShareLevels(),
  shareLevels: noShareLevels(),
  dataView: 'shared',
  householdMetaExists: false,
  householdOwnerUid: '',
  householdRole: 'viewer',
  sharedSections: noSharedSections(),
  profileLoaded: false,
  activeScope: null,
  pendingTransitionMode: 'initial'
};
let profileUnsub = null;
let appearanceUnsub = null;
let calendarUnsub = null;
let supermarketsUnsub = null;
let appearanceCloudTimer = null;
let appearanceCloudExists = false;
let appearanceCloudInFlight = false;
let appearanceCloudQueued = false;
let appearanceCloudErrorAt = 0;
let appearanceCloudErrorMsg = '';
let appearanceRetryCount = 0;
let appearanceRetryTimer = null;
let latestAppearanceSaveRev = 0;
let syncedAppearanceSaveRev = 0;
let calendarCloudTimer = null;
let calendarCloudExists = false;
let calendarCloudInFlight = false;
let calendarCloudQueued = false;
let calendarCloudErrorAt = 0;
let calendarCloudErrorMsg = '';
let calendarRetryCount = 0;
let calendarRetryTimer = null;
let latestCalendarSaveRev = 0;
let syncedCalendarSaveRev = 0;
let supermarketsCloudTimer = null;
let supermarketsCloudInFlight = false;
let supermarketsCloudQueued = false;
let supermarketsCloudErrorAt = 0;
let supermarketsRetryCount = 0;
let supermarketsRetryTimer = null;
let latestSupermarketsSaveRev = 0;
let syncedSupermarketsSaveRev = 0;
let cloudUnsubs = [];
let cloudSyncTimer = null;
let suppressCloudPushUntil = 0;
let scopeAttachGen = 0;
let latestFinanceSaveRev = 0;
let syncedFinanceSaveRev = 0;
let latestBaseSaveRev = 0;
let syncedBaseSaveRev = 0;
let currentCloudWriteInFlight = false;
let currentCloudWriteQueued = false;
let collectionsFlushInFlight = false;
let lastFinanceCloudErrorAt = 0;
let financeCloudErrorPermanent = false;
let financeRetryCount = 0;
let financeRetryTimer = null;
let lastCollectionCloudErrorAt = 0;
let lastCollectionCloudErrorMsg = '';
let profileSyncWatchdogTimer = null;
let currentSyncWatchdogTimer = null;
let activePendingCloudOps = new Map();
let syncDiagSeq = 0;
let syncDiagHistory = [];

// =========================================================
// NORMALIZATION & MATH
// =========================================================
function round2(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function round4(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function formatEuro(amount) {
  const safe = Number.isFinite(amount) ? round2(amount) : 0;
  const neg = safe < 0;
  const fixed = Math.abs(safe).toFixed(2);
  const [intRaw, dec] = fixed.split('.');
  const intFormatted = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (neg ? '−' : '') + `${intFormatted},${dec} €`;
}

function formatBaremo(val) {
  const n = clamp(round4(parseNum(val)), 0, 1e6);
  if (Math.abs(n - Math.round(n)) < 0.0001) return String(Math.round(n));
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function safeCssEscape(str) {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(str);
  }
  return String(str ?? '').replace(/["'\\]/g, '\\$&');
}

function formatSignedEuro(amount) {
  const r = round2(amount);
  if (r > 0) return `+${formatEuro(r)}`;
  if (r < 0) return `−${formatEuro(Math.abs(r))}`;
  return formatEuro(0);
}

function formatPercent(pct) {
  const safe = Number.isFinite(pct) ? pct : 0;
  return safe.toFixed(2).replace(/0+$/, '').replace(/\.$/, '.0').replace('.', ',');
}

function parseNum(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.trim().replace(',', '.');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function syncCategoryFromSubItems(cat, numMonths) {
  if (!cat || !Array.isArray(cat.subItems) || cat.subItems.length === 0) return;
  const len = Number.isInteger(numMonths) && numMonths > 0 ? numMonths : (cat.values?.length || 0);
  const rolled = new Array(len).fill(0);
  cat.subItems.forEach(s => {
    for (let m = 0; m < len; m++) {
      rolled[m] = round2(rolled[m] + clamp(round2(parseNum(s?.values?.[m] ?? 0)), 0, 1e6));
    }
  });
  cat.values = rolled.map(v => clamp(v, 0, 1e6));
}

const VALID_EARN_CALC_MODES = ['fixed', 'qty_rate', 'ref_op', 'formula'];
const VALID_EARN_REF_OPS = ['mul', 'div', 'pct', 'add', 'sub'];
const VALID_EARN_BAREMO_MODES = ['none', 'mul', 'ref'];
const BAREMO_GENERAL_REF_ID = '__baremo_general__';
const BAREMO_ITEM_REF_SUFFIX = '::baremo';

function formatCalcQty(val) {
  const n = clamp(round2(parseNum(val)), 0, 10000);
  if (Math.abs(n - Math.round(n)) < 0.001) return String(Math.round(n));
  return n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function defaultEarningSubItem(partial = {}) {
  const calcMode = VALID_EARN_CALC_MODES.includes(partial.calcMode) ? partial.calcMode : 'fixed';
  const refOp = VALID_EARN_REF_OPS.includes(partial.refOp) ? partial.refOp : 'mul';
  const baremoMode = VALID_EARN_BAREMO_MODES.includes(partial.baremoMode) ? partial.baremoMode : 'none';
  return {
    id: String(partial.id || uid('esub')).slice(0, 80),
    name: String(partial.name ?? 'Ítem').slice(0, 60),
    calcMode,
    amount: clamp(round2(parseNum(partial.amount ?? 0)), 0, 1e6),
    quantity: clamp(round2(parseNum(partial.quantity ?? 0)), 0, 10000),
    rate: clamp(round2(parseNum(partial.rate ?? 0)), 0, 1e5),
    refId: String(partial.refId || '').slice(0, 80),
    refOp,
    refVal: clamp(round2(parseNum(partial.refVal ?? 0)), -1e6, 1e6),
    formula: String(partial.formula || '').slice(0, 200),
    baremo: clamp(round4(parseNum(partial.baremo ?? 0)), 0, 1e6),
    baremoMode
  };
}

function evaluateEarningFormula(exprRaw, resolveRefFn) {
  const expr = String(exprRaw || '').trim();
  if (!expr) return { ok: false, value: 0, error: 'Escribe una fórmula' };

  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '[') {
      const closeIdx = expr.indexOf(']', i + 1);
      if (closeIdx < 0) return { ok: false, value: 0, error: 'Falta cerrar ]' };
      const refName = expr.slice(i + 1, closeIdx).trim();
      if (!refName) return { ok: false, value: 0, error: 'Referencia vacía []' };
      const res = resolveRefFn ? resolveRefFn(refName) : { ok: false, error: `No existe [${refName}]` };
      if (!res || !res.ok) return { ok: false, value: 0, error: res?.error || `No existe [${refName}]` };
      tokens.push({ type: 'num', val: Number(res.value) || 0 });
      i = closeIdx + 1;
      continue;
    }
    if (/[0-9.,]/.test(ch)) {
      let j = i;
      let dotCount = 0;
      while (j < expr.length && /[0-9.,]/.test(expr[j])) {
        if (expr[j] === '.' || expr[j] === ',') dotCount++;
        j++;
      }
      if (dotCount > 1) return { ok: false, value: 0, error: 'Número no válido' };
      const numStr = expr.slice(i, j).replace(',', '.');
      const numVal = parseFloat(numStr);
      if (!Number.isFinite(numVal)) return { ok: false, value: 0, error: 'Número no válido' };
      tokens.push({ type: 'num', val: numVal });
      i = j;
      continue;
    }
    const normOp = ch === '×' ? '*' : ch === '÷' ? '/' : ch === '−' ? '-' : ch;
    if ('+-*/()%'.includes(normOp)) {
      tokens.push({ type: 'op', val: normOp });
      i++;
      continue;
    }
    return { ok: false, value: 0, error: 'Usa [Nombre] para referenciar ítems' };
  }

  if (tokens.length === 0) return { ok: false, value: 0, error: 'Escribe una fórmula' };

  let pos = 0;
  let evalErr = '';
  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (!evalErr && peek() && peek().type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (!evalErr && peek() && peek().type === 'op' && (peek().val === '*' || peek().val === '/')) {
      const op = consume().val;
      const right = parseUnary();
      if (op === '/') {
        if (Math.abs(right) < 1e-9) {
          evalErr = 'División por 0';
          return 0;
        }
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  }

  function parseUnary() {
    if (peek() && peek().type === 'op' && (peek().val === '+' || peek().val === '-')) {
      const op = consume().val;
      const v = parseUnary();
      return op === '-' ? -v : v;
    }
    return parsePostfix();
  }

  function parsePostfix() {
    let val = parsePrimary();
    while (!evalErr && peek() && peek().type === 'op' && peek().val === '%') {
      consume();
      val = val / 100;
    }
    return val;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      evalErr = 'Fórmula incompleta';
      return 0;
    }
    if (tok.type === 'num') {
      consume();
      return tok.val;
    }
    if (tok.type === 'op' && tok.val === '(') {
      consume();
      const inner = parseExpr();
      if (!evalErr && (!peek() || peek().type !== 'op' || peek().val !== ')')) {
        evalErr = 'Falta cerrar )';
        return 0;
      }
      if (!evalErr) consume();
      return inner;
    }
    evalErr = 'Fórmula incompleta';
    return 0;
  }

  const rawVal = parseExpr();
  if (evalErr) return { ok: false, value: 0, error: evalErr };
  if (pos < tokens.length) return { ok: false, value: 0, error: 'Revisa los operadores' };
  if (!Number.isFinite(rawVal)) return { ok: false, value: 0, error: 'Resultado no válido' };
  return { ok: true, value: clamp(round2(rawVal), 0, 1e6), error: '' };
}

function resolveEarningsCalculations(earnings, baremoGeneralRaw = 0) {
  const list = Array.isArray(earnings) ? earnings : [];
  const baremoGeneral = clamp(round4(parseNum(baremoGeneralRaw)), 0, 1e6);
  const nodeById = new Map();
  const subsByParent = new Map();

  list.forEach((earn, idx) => {
    if (!earn) return;
    const eId = String(earn.id || `earn_${idx}`);
    nodeById.set(eId, { kind: 'earn', item: earn, id: eId, idx });
    const subs = earn.type !== 'quantity_rate' && Array.isArray(earn.subItems) ? earn.subItems : [];
    subsByParent.set(eId, subs);
    subs.forEach((sub, sIdx) => {
      if (!sub) return;
      const sId = String(sub.id || `${eId}_sub_${sIdx}`);
      nodeById.set(sId, { kind: 'sub', item: sub, parent: earn, parentId: eId, id: sId, sIdx });
    });
  });

  const memo = new Map();
  const visiting = new Set();

  function findRefByName(refName, preferredParentId, selfItem = null) {
    const needle = String(refName || '').trim().toLowerCase();
    if (!needle) return null;
    if (needle === 'baremo general') {
      return { kind: 'scalar', value: baremoGeneral };
    }
    if (needle === 'baremo') {
      const hasOwn = selfItem && VALID_EARN_BAREMO_MODES.includes(selfItem.baremoMode) && selfItem.baremoMode !== 'none';
      const val = hasOwn ? clamp(round4(parseNum(selfItem.baremo ?? 0)), 0, 1e6) : baremoGeneral;
      return { kind: 'scalar', value: val };
    }
    if (needle.endsWith('· baremo') || needle.endsWith(': baremo')) {
      const baseNeedle = needle.replace(/\s*[·:]\s*baremo$/, '').trim();
      if (baseNeedle) {
        if (preferredParentId) {
          const sibs = subsByParent.get(preferredParentId) || [];
          for (const s of sibs) {
            if (String(s.name || '').trim().toLowerCase() === baseNeedle && s.baremoMode && s.baremoMode !== 'none') {
              return { kind: 'scalar', value: clamp(round4(parseNum(s.baremo ?? 0)), 0, 1e6) };
            }
          }
        }
        for (const [id, node] of nodeById.entries()) {
          const itemName = String(node.item.name || '').trim().toLowerCase();
          if (itemName === baseNeedle && node.item.baremoMode && node.item.baremoMode !== 'none') {
            return { kind: 'scalar', value: clamp(round4(parseNum(node.item.baremo ?? 0)), 0, 1e6) };
          }
        }
      }
    }
    if (preferredParentId) {
      const sibs = subsByParent.get(preferredParentId) || [];
      for (const s of sibs) {
        if (String(s.name || '').trim().toLowerCase() === needle) return { kind: 'node', id: String(s.id) };
      }
    }
    for (const [id, node] of nodeById.entries()) {
      if (node.kind === 'sub' && String(node.item.name || '').trim().toLowerCase() === needle) {
        return { kind: 'node', id };
      }
    }
    for (const [id, node] of nodeById.entries()) {
      if (node.kind === 'earn' && String(node.item.name || '').trim().toLowerCase() === needle) {
        return { kind: 'node', id };
      }
    }
    return null;
  }

  function applyItemBaremo(val, item) {
    if (!item || item.baremoMode !== 'mul') return val;
    const factor = clamp(round4(parseNum(item.baremo ?? 0)), 0, 1e6);
    return clamp(round2(val * factor), 0, 1e6);
  }

  function resolveRefValue(targetId, currentItemId) {
    if (!targetId) return { ok: false, value: 0, error: 'Elige un ítem de referencia' };
    if (targetId === BAREMO_GENERAL_REF_ID) {
      return { ok: true, value: baremoGeneral, error: '' };
    }
    if (targetId.endsWith(BAREMO_ITEM_REF_SUFFIX)) {
      const baseId = targetId.slice(0, -BAREMO_ITEM_REF_SUFFIX.length);
      const targetNode = nodeById.get(baseId);
      if (!targetNode) return { ok: false, value: 0, error: 'Baremo no encontrado' };
      const bVal = clamp(round4(parseNum(targetNode.item.baremo ?? 0)), 0, 1e6);
      return { ok: true, value: bVal, error: '' };
    }
    if (!nodeById.has(targetId)) {
      return { ok: false, value: 0, error: 'Ítem no encontrado' };
    }
    if (targetId === currentItemId) {
      return { ok: false, value: 0, error: 'Referencia circular' };
    }
    return evalNode(targetId);
  }

  function evalCalcItem(item, itemId, preferredParentId) {
    const mode = VALID_EARN_CALC_MODES.includes(item.calcMode) ? item.calcMode : 'fixed';
    let computed = { ok: true, value: 0, error: '' };

    if (mode === 'qty_rate') {
      const q = clamp(parseNum(item.quantity), 0, 10000);
      const r = clamp(parseNum(item.rate), 0, 1e5);
      computed = { ok: true, value: clamp(round2(q * r), 0, 1e6), error: '' };
    } else if (mode === 'ref_op') {
      const targetId = String(item.refId || '').trim();
      const tRes = resolveRefValue(targetId, itemId);
      if (!tRes.ok) {
        computed = { ok: false, value: 0, error: tRes.error || 'Referencia con error' };
      } else {
        const baseVal = tRes.value;
        const op = VALID_EARN_REF_OPS.includes(item.refOp) ? item.refOp : 'mul';
        const factor = clamp(parseNum(item.refVal), -1e6, 1e6);
        let resVal = 0;
        if (op === 'mul') resVal = baseVal * factor;
        else if (op === 'div') {
          if (Math.abs(factor) < 1e-9) return { ok: false, value: 0, error: 'División por 0' };
          resVal = baseVal / factor;
        } else if (op === 'pct') resVal = baseVal * (factor / 100);
        else if (op === 'add') resVal = baseVal + factor;
        else if (op === 'sub') resVal = baseVal - factor;
        computed = { ok: true, value: clamp(round2(resVal), 0, 1e6), error: '' };
      }
    } else if (mode === 'formula') {
      computed = evaluateEarningFormula(item.formula, refName => {
        const refObj = findRefByName(refName, preferredParentId, item);
        if (!refObj) return { ok: false, error: `No existe [${refName}]` };
        if (refObj.kind === 'scalar') return { ok: true, value: refObj.value };
        const targetId = refObj.id;
        if (targetId === itemId) return { ok: false, error: 'Referencia circular' };
        const res = evalNode(targetId);
        if (!res.ok) return { ok: false, error: res.error || `Error en [${refName}]` };
        return { ok: true, value: res.value };
      });
    } else {
      computed = { ok: true, value: clamp(round2(parseNum(item.amount)), 0, 1e6), error: '' };
    }

    if (computed.ok) {
      computed.value = applyItemBaremo(computed.value, item);
    }
    return computed;
  }

  function evalNode(nodeId) {
    if (memo.has(nodeId)) return memo.get(nodeId);
    if (visiting.has(nodeId)) return { ok: false, value: 0, error: 'Referencia circular' };
    const node = nodeById.get(nodeId);
    if (!node) return { ok: false, value: 0, error: 'Ítem no encontrado' };
    visiting.add(nodeId);
    let result;
    if (node.kind === 'sub') {
      result = evalCalcItem(node.item, nodeId, node.parentId);
    } else {
      const earn = node.item;
      if (earn.type === 'quantity_rate') {
        const q = clamp(parseNum(earn.quantity), 0, 10000);
        const r = clamp(parseNum(earn.rate), 0, 1e5);
        const baseVal = clamp(round2(q * r), 0, 1e6);
        result = { ok: true, value: applyItemBaremo(baseVal, earn), error: '' };
      } else {
        const subs = subsByParent.get(nodeId) || [];
        if (subs.length > 0) {
          let sum = 0;
          subs.forEach((s, sIdx) => {
            const sId = String(s.id || `${nodeId}_sub_${sIdx}`);
            sum = round2(sum + evalNode(sId).value);
          });
          const totalSubs = clamp(sum, 0, 1e6);
          result = { ok: true, value: applyItemBaremo(totalSubs, earn), error: '' };
        } else {
          result = evalCalcItem(earn, nodeId, null);
        }
      }
    }
    visiting.delete(nodeId);
    memo.set(nodeId, result);
    return result;
  }

  list.forEach((earn, idx) => {
    if (!earn) return;
    const eId = String(earn.id || `earn_${idx}`);
    evalNode(eId);
  });

  return { nodeById, results: memo, baremoGeneral };
}

function syncEarningsNormalizedValues(earnings, baremoGeneralRaw = 0) {
  const list = Array.isArray(earnings) ? earnings : [];
  const { results } = resolveEarningsCalculations(list, baremoGeneralRaw);
  list.forEach((earn, idx) => {
    if (!earn) return;
    const eId = String(earn.id || `earn_${idx}`);
    if (earn.type !== 'quantity_rate') {
      const subs = Array.isArray(earn.subItems) ? earn.subItems : [];
      subs.forEach((sub, sIdx) => {
        const sId = String(sub.id || `${eId}_sub_${sIdx}`);
        const res = results.get(sId);
        if (res && (sub.calcMode !== 'fixed' || (sub.baremoMode === 'mul' && sub.baremo > 0))) {
          sub.amount = clamp(round2(res.value), 0, 1e6);
        }
      });
      const eRes = results.get(eId);
      if (eRes && (subs.length > 0 || (earn.calcMode && earn.calcMode !== 'fixed') || (earn.baremoMode === 'mul' && earn.baremo > 0))) {
        earn.amount = clamp(round2(eRes.value), 0, 1e6);
      }
    }
  });
  return results;
}

function formatEarningCalcMeta(item, resolved, nodeById, baremoGeneral = 0) {
  if (!item) return 'Importe fijo';
  const hasSubs = item.type !== 'quantity_rate' && Array.isArray(item.subItems) && item.subItems.length > 0;
  let baseMeta = '';
  if (hasSubs) {
    const n = item.subItems.length;
    baseMeta = `${n} ${n === 1 ? 'ítem sumado' : 'ítems sumados'}`;
  } else {
    const mode = item.type === 'quantity_rate'
      ? 'qty_rate'
      : (VALID_EARN_CALC_MODES.includes(item.calcMode) ? item.calcMode : 'fixed');
    if (mode === 'qty_rate') {
      baseMeta = `${formatCalcQty(item.quantity)} × ${formatEuro(item.rate)}`;
    } else if (mode === 'ref_op') {
      if (item.refId === BAREMO_GENERAL_REF_ID) {
        const op = VALID_EARN_REF_OPS.includes(item.refOp) ? item.refOp : 'mul';
        const valStr = formatCalcQty(item.refVal);
        baseMeta = op === 'pct' ? `${valStr}% de Baremo general` : op === 'div' ? `Baremo general ÷ ${valStr}` : op === 'add' ? `Baremo general + ${formatEuro(item.refVal)}` : op === 'sub' ? `Baremo general − ${formatEuro(item.refVal)}` : `Baremo general × ${valStr}`;
      } else if (item.refId && item.refId.endsWith(BAREMO_ITEM_REF_SUFFIX)) {
        const baseId = item.refId.slice(0, -BAREMO_ITEM_REF_SUFFIX.length);
        const target = nodeById ? nodeById.get(baseId) : null;
        const tName = (target?.item?.name || '').trim() || 'Ítem';
        baseMeta = `Baremo de ${tName}`;
      } else {
        const target = item.refId && nodeById ? nodeById.get(item.refId) : null;
        const tName = (target?.item?.name || '').trim() || 'Otro ítem';
        const op = VALID_EARN_REF_OPS.includes(item.refOp) ? item.refOp : 'mul';
        const valStr = formatCalcQty(item.refVal);
        if (op === 'pct') baseMeta = `${valStr}% de ${tName}`;
        else if (op === 'div') baseMeta = `${tName} ÷ ${valStr}`;
        else if (op === 'add') baseMeta = `${tName} + ${formatEuro(item.refVal)}`;
        else if (op === 'sub') baseMeta = `${tName} − ${formatEuro(item.refVal)}`;
        else baseMeta = `${tName} × ${valStr}`;
      }
    } else if (mode === 'formula') {
      const f = String(item.formula || '').trim();
      baseMeta = f ? `f(x): ${f}` : 'Fórmula personalizada';
    } else {
      baseMeta = 'Importe fijo';
    }
  }
  if (item.baremoMode === 'mul' && item.baremo > 0) {
    return `${baseMeta} · × ${formatBaremo(item.baremo)}`;
  }
  if (item.baremoMode === 'ref' && item.baremo > 0) {
    return `${baseMeta} · Baremo ${formatBaremo(item.baremo)}`;
  }
  return baseMeta;
}

function normalizeMonthSalaryProfileIds(raw, months) {
  const list = Array.isArray(months) ? months : [];
  const source = Array.isArray(raw) ? raw : [];
  return list.map((_, i) => String(source[i] || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64));
}

/* v227 · Check de Presupuesto conectado a Deudas/Ahorro por mes.
   monthLinks[i] = destino elegido SOLO para ese mes (cada mes es
   independiente). doneMonths = check por mes. appliedAmounts/
   appliedLinks = importe y destino REALMENTE aplicados en cada
   check, para revertir exacto al desmarcar aunque después cambien
   el importe o la conexión de ese mes. */
function normalizeBudgetCheckFields(raw, months) {
  const list = Array.isArray(months) ? months : [];
  const src = raw && typeof raw === 'object' ? raw : {};
  const cleanId = value => String(value || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const cleanLink = value => {
    const parts = String(value || '').split('|');
    if (!['debt', 'savings'].includes(parts[0]) || !parts[1]) return '';
    return [parts[0], cleanId(parts[1]), parts[0] === 'debt' ? cleanId(parts[2]) : ''].join('|');
  };
  const appliedLinks = list.map((_, i) => cleanLink(Array.isArray(src.appliedLinks) ? src.appliedLinks[i] : ''));
  let monthLinks;
  if (Array.isArray(src.monthLinks)) {
    monthLinks = list.map((_, i) => cleanLink(src.monthLinks[i]));
  } else {
    /* Migración v226: la conexión era global. Se conserva en UN solo
       mes (donde ya se aplicó, o el mes en foco), nunca en todos. */
    monthLinks = list.map(() => '');
    const legacyType = ['debt', 'savings'].includes(src.linkType) ? src.linkType : '';
    const legacy = legacyType && src.linkId
      ? cleanLink([legacyType, src.linkId, legacyType === 'debt' ? (src.linkSubId || '') : ''].join('|'))
      : '';
    if (legacy && list.length) {
      let targetIdx = appliedLinks.findIndex(v => v === legacy);
      if (targetIdx < 0) {
        const focus = (typeof uiPrefs !== 'undefined' && uiPrefs) ? Number(uiPrefs.budgetFocusMonthIdx) : 0;
        targetIdx = Math.min(Math.max(0, Number.isInteger(focus) ? focus : 0), list.length - 1);
      }
      monthLinks[targetIdx] = legacy;
    }
  }
  return {
    linkType: '',
    linkId: '',
    linkSubId: '',
    monthLinks,
    doneMonths: list.map((_, i) => Boolean(Array.isArray(src.doneMonths) && src.doneMonths[i])),
    appliedAmounts: list.map((_, i) => clamp(round2(parseNum(Array.isArray(src.appliedAmounts) ? src.appliedAmounts[i] : 0)), 0, 1e7)),
    appliedLinks
  };
}

function normalizeFinanceState(raw) {
  const base = originalFinanceState();
  if (!raw || typeof raw !== 'object') return base;
  const baremoGeneral = clamp(round4(parseNum(raw.baremoGeneral ?? 0)), 0, 1e6);

  // Legacy compatibility from old v1 structure
  if (raw.salary && !Array.isArray(raw.earnings)) {
    const s = raw.salary;
    const legacyEarnings = [
      { id: 'earn_0', name: String(s.etiquetaAdicional || 'Adicional').slice(0, 60), type: 'fixed', amount: clamp(s.conceptoAdicional, 0, 1e6), quantity: 0, rate: 0 },
      { id: 'earn_1', name: 'Monto fijo', type: 'fixed', amount: clamp(s.montoFijo, 0, 1e6), quantity: 0, rate: 0 },
      { id: 'earn_2', name: 'Nocturnidad', type: 'quantity_rate', amount: 0, quantity: Math.round(clamp(s.diasNocturnidad, 0, 1000)), rate: clamp(s.valorNocturnidad, 0, 1e5) },
      { id: 'earn_3', name: 'Festivos', type: 'quantity_rate', amount: 0, quantity: Math.round(clamp(s.diasFestivos, 0, 1000)), rate: clamp(s.valorFestivos, 0, 1e5) },
      { id: 'earn_4', name: 'Incentivos', type: 'fixed', amount: clamp(s.incentivos, 0, 1e6), quantity: 0, rate: 0 }
    ];
    const legacyDeductions = [
      { id: 'ded_0', name: 'IRPF', type: 'percentage', value: clamp(s.pctIrpf ?? 0, 0, 100) },
      { id: 'ded_1', name: 'Contingencias comunes', type: 'percentage', value: 4.85 },
      { id: 'ded_2', name: 'Desempleo', type: 'percentage', value: 1.55 },
      { id: 'ded_3', name: 'Formación profesional', type: 'percentage', value: 0.10 }
    ];
    const legacyPartners = Number(s.sueldoNovia) > 0
      ? [{ id: 'partner_0', name: String(s.etiquetaNovia || 'Nómina adicional').slice(0, 60), amount: clamp(s.sueldoNovia, 0, 1e6) }]
      : [];
    const bMonths = Array.isArray(raw.budget?.months) && raw.budget.months.length ? raw.budget.months.slice(0, 24).map((m, i) => String(m || `Mes ${i + 1}`).slice(0, 40)) : base.months;
    const bCats = Array.isArray(raw.budget?.categories) && raw.budget.categories.length ? raw.budget.categories.slice(0, 50).map((c0, idx) => { const c = c0 && typeof c0==='object' ? c0 : {};
      const categoryValues = bMonths.map((_, mIdx) => clamp(round2(parseNum(c.values?.[mIdx] ?? 0)), 0, 1e6));
      const sourceSubs = Array.isArray(c.subItems) ? c.subItems
        : (c.subItems && typeof c.subItems === 'object'
          ? Object.entries(c.subItems).map(([key, value]) => Array.isArray(value) ? { id: key, name: key, values: value } : (value && typeof value === 'object' ? { id: key, ...value } : { id: key, name: key, amount: value }))
          : (Array.isArray(c.subcategories) ? c.subcategories : (Array.isArray(c.items) ? c.items : [])));
      const subItems = sourceSubs.slice(0, 40).map((sub, subIdx) => {
        const sourceValues = sub?.values ?? sub?.monthlyValues ?? sub?.monthValues ?? sub?.amounts ?? null;
        const values = bMonths.map((monthName, mIdx) => {
          let rawValue = 0;
          if (Array.isArray(sourceValues)) rawValue = sourceValues[mIdx] ?? 0;
          else if (sourceValues && typeof sourceValues === 'object') rawValue = sourceValues[mIdx] ?? sourceValues[String(mIdx)] ?? sourceValues[monthName] ?? 0;
          else if (sourceValues != null) rawValue = sourceValues;
          else rawValue = sub?.amount ?? sub?.value ?? sub?.monthlyAmount ?? 0;
          return clamp(round2(parseNum(rawValue)), 0, 1e6);
        });
        return {
          id: String(sub?.id || `legacy_sub_${idx}_${subIdx}`),
          name: String(sub?.name ?? sub?.label ?? sub?.title ?? `Subítem ${subIdx + 1}`).slice(0, 60),
          values,
          ...normalizeBudgetCheckFields(sub, bMonths)
        };
      });
      return {
        id: c.id || `cat_${idx}`,
        name: String(c.name || `Concepto ${idx + 1}`).slice(0, 60),
        values: categoryValues,
        subItems,
        ...normalizeBudgetCheckFields(c, bMonths)
      };
    }) : base.categories.map(c => ({ ...c, subItems: [] }));
    return {
      incomeMode: raw.incomeMode === 'solo' ? 'solo' : 'conjunto',
      baremoGeneral,
      earnings: legacyEarnings,
      deductions: legacyDeductions,
      partnerSalaries: legacyPartners,
      months: bMonths,
      monthNotes: bMonths.map((_, i) => String(raw.monthNotes?.[i] || '').slice(0, 280)),
      monthSalaryProfileIds: normalizeMonthSalaryProfileIds(raw.monthSalaryProfileIds ?? raw.budget?.monthSalaryProfileIds, bMonths),
      categories: bCats
    };
  }

  const months = Array.isArray(raw.months) && raw.months.length
    ? raw.months.slice(0, 24).map((m, i) => String(m || `Mes ${i + 1}`).slice(0, 40))
    : base.months;

  const categories = Array.isArray(raw.categories) && raw.categories.length
    ? raw.categories.slice(0, 50).map((c0, i) => { const c = c0 && typeof c0==='object' ? c0 : {};
        // Accept current arrays and legacy keyed objects without discarding existing subitems.
        const rawSubItems = Array.isArray(c.subItems)
          ? c.subItems
          : (c.subItems && typeof c.subItems === 'object'
            ? Object.entries(c.subItems).map(([key, value]) => Array.isArray(value) ? { id: key, name: key, values: value } : (value && typeof value === 'object' ? { id: key, ...value } : { id: key, name: key, amount: value }))
            : []);
        const subItems = rawSubItems.slice(0, 40).map((s, sIdx) => {
          const sourceValues = s?.values ?? s?.monthlyValues ?? s?.monthValues ?? s?.amounts ?? null;
          const values = months.map((monthName, mIdx) => {
            let rawValue = 0;
            if (Array.isArray(sourceValues)) rawValue = sourceValues[mIdx] ?? 0;
            else if (sourceValues && typeof sourceValues === 'object') rawValue = sourceValues[mIdx] ?? sourceValues[String(mIdx)] ?? sourceValues[monthName] ?? 0;
            else if (sourceValues != null) rawValue = sourceValues;
            else rawValue = s?.amount ?? s?.value ?? s?.monthlyAmount ?? 0;
            return clamp(round2(parseNum(rawValue)), 0, 1e6);
          });
          return { id: String(s?.id || `subcat_${i}_${sIdx}_${uid('sc')}`), name: String(s?.name ?? s?.label ?? `Subítem ${sIdx + 1}`).slice(0, 60), values, ...normalizeBudgetCheckFields(s, months) };
        });
        const cat = {
          id: String(c.id || `cat_${i}_${uid('c')}`),
          name: String(c.name ?? `Concepto ${i + 1}`).slice(0, 60),
          icon: ['default','home','food','car','heart','shopping','briefcase','plane','gift','star','wallet','tag'].includes(c.icon) ? c.icon : 'default',
          color: /^#[0-9a-f]{6}$/i.test(String(c.color || '')) ? String(c.color) : '',
          values: months.map((_, mIdx) => clamp(round2(parseNum(c.values?.[mIdx] ?? 0)), 0, 1e6)),
          subItems,
          ...normalizeBudgetCheckFields(c, months)
        };
        // Preserve the existing category amount if legacy subitems contain no usable values.
        const hasSubAmounts = subItems.some(sub => sub.values.some(value => value > 0.005));
        const hasCategoryAmounts = cat.values.some(value => value > 0.005);
        if (subItems.length && !hasSubAmounts && hasCategoryAmounts) subItems[0].values = cat.values.slice();
        if (subItems.length) syncCategoryFromSubItems(cat, months.length);
        return cat;
      })
    : base.categories.map(c => ({ ...c, subItems: [] }));

  const earnings = Array.isArray(raw.earnings)
    ? raw.earnings.slice(0, 30).map((e0, i) => { const e = e0 && typeof e0==='object' ? e0 : {};
        const type = e.type === 'quantity_rate' ? 'quantity_rate' : 'fixed';
        const eId = String(e.id || `earn_${i}`);
        const calcMode = type === 'quantity_rate'
          ? 'qty_rate'
          : (VALID_EARN_CALC_MODES.includes(e.calcMode) ? e.calcMode : 'fixed');
        const baremoMode = VALID_EARN_BAREMO_MODES.includes(e.baremoMode) ? e.baremoMode : 'none';
        const baremo = clamp(round4(parseNum(e.baremo ?? 0)), 0, 1e6);
        const subItems = type === 'fixed' && Array.isArray(e.subItems)
          ? e.subItems.slice(0, 40).map((s, sIdx) => defaultEarningSubItem({
              ...s,
              id: s?.id || `${eId}_sub_${sIdx}`
            }))
          : [];
        return {
          id: eId.slice(0, 80),
          name: String(e.name ?? 'Devengo').slice(0, 60),
          type,
          amount: clamp(e.amount ?? 0, 0, 1e6),
          quantity: clamp(e.quantity ?? 0, 0, 10000),
          rate: clamp(e.rate ?? 0, 0, 1e5),
          calcMode,
          refId: String(e.refId || '').slice(0, 80),
          refOp: VALID_EARN_REF_OPS.includes(e.refOp) ? e.refOp : 'mul',
          refVal: clamp(round2(parseNum(e.refVal ?? 0)), -1e6, 1e6),
          formula: String(e.formula || '').slice(0, 200),
          baremo,
          baremoMode,
          subItems
        };
      })
    : base.earnings.map(e => ({
        ...e,
        calcMode: e.type === 'quantity_rate' ? 'qty_rate' : 'fixed',
        refId: '',
        refOp: 'mul',
        refVal: 0,
        formula: '',
        baremo: 0,
        baremoMode: 'none',
        subItems: []
      }));

  syncEarningsNormalizedValues(earnings, baremoGeneral);

  const deductions = Array.isArray(raw.deductions)
    ? raw.deductions.slice(0, 30).map((d0, i) => { const d = d0 && typeof d0==='object' ? d0 : {};
        const type = d.type === 'fixed' ? 'fixed' : 'percentage';
        return {
          id: String(d.id || `ded_${i}_${uid('d')}`),
          name: String(d.name ?? 'Deducción').slice(0, 60),
          type,
          value: clamp(d.value ?? 0, 0, type === 'fixed' ? 1e6 : 100)
        };
      })
    : base.deductions;

  const partnerSalaries = Array.isArray(raw.partnerSalaries)
    ? raw.partnerSalaries.slice(0, 20).map((p0, i) => { const p = p0 && typeof p0==='object' ? p0 : {}; return {
        id: String(p.id || `partner_${i}_${uid('p')}`),
        name: String(p.name ?? 'Nómina adicional').slice(0, 60),
        amount: clamp(p.amount ?? 0, 0, 1e6)
      }; })
    : base.partnerSalaries;

  return {
    incomeMode: raw.incomeMode === 'solo' ? 'solo' : 'conjunto',
    baremoGeneral,
    earnings,
    deductions,
    partnerSalaries,
    months,
    monthNotes: months.map((_, i) => String(raw.monthNotes?.[i] || '').slice(0, 280)),
    monthSalaryProfileIds: normalizeMonthSalaryProfileIds(raw.monthSalaryProfileIds, months),
    categories
  };
}

function computeSalaryMetrics(state) {
  const baremoGeneral = clamp(round4(parseNum(state.baremoGeneral ?? 0)), 0, 1e6);
  const resolved = resolveEarningsCalculations(state.earnings, baremoGeneral);
  const earningsBreakdown = state.earnings.map((item, idx) => {
    const eId = String(item.id || `earn_${idx}`);
    const eRes = resolved.results.get(eId);
    const subtotal = eRes
      ? round2(clamp(eRes.value, 0, 1e6))
      : (item.type === 'quantity_rate'
          ? round2(clamp(item.quantity, 0, 10000) * clamp(item.rate, 0, 1e5))
          : round2(clamp(item.amount, 0, 1e6)));
    const subs = item.type !== 'quantity_rate' && Array.isArray(item.subItems) ? item.subItems : [];
    const subBreakdown = subs.map((sub, sIdx) => {
      const sId = String(sub.id || `${eId}_sub_${sIdx}`);
      const sRes = resolved.results.get(sId) || { ok: true, value: sub.amount || 0, error: '' };
      return {
        sub,
        subtotal: round2(clamp(sRes.value, 0, 1e6)),
        error: sRes.error || '',
        meta: formatEarningCalcMeta(sub, sRes, resolved.nodeById, baremoGeneral)
      };
    });
    return {
      item,
      subtotal,
      subBreakdown,
      error: eRes?.error || '',
      meta: formatEarningCalcMeta(item, eRes, resolved.nodeById, baremoGeneral)
    };
  });
  const totalBruto = round2(earningsBreakdown.reduce((sum, x) => sum + x.subtotal, 0));

  const deductionBreakdown = state.deductions.map(item => {
    const amount = item.type === 'percentage'
      ? round2(totalBruto * (clamp(item.value, 0, 100) / 100))
      : round2(clamp(item.value, 0, 1e6));
    return { item, amount };
  });
  const totalDescuentos = round2(deductionBreakdown.reduce((sum, x) => sum + x.amount, 0));
  const tuNeto = round2(totalBruto - totalDescuentos);

  const partnerBreakdown = state.partnerSalaries.map(p => ({
    ...p,
    amount: round2(clamp(p.amount, 0, 1e6))
  }));
  const sueldoNovia = round2(partnerBreakdown.reduce((sum, p) => sum + p.amount, 0));
  const totalNetoConjunto = round2(tuNeto + sueldoNovia);
  const activeSyncedIncome = state.incomeMode === 'solo' ? tuNeto : totalNetoConjunto;

  return {
    baremoGeneral,
    earningsBreakdown,
    totalBruto,
    deductionBreakdown,
    totalDescuentos,
    tuNeto,
    partnerBreakdown,
    sueldoNovia,
    totalNetoConjunto,
    activeSyncedIncome
  };
}

// v153 · Asociación sueldo ↔ presupuesto: cada mes puede usar un sueldo
// guardado concreto (ej.: presupuesto de febrero con el sueldo de enero).
// '' o un id que ya no existe = sueldo actual, como hasta v152.
function getBudgetMonthAssociations(state = financeState) {
  const months = Array.isArray(state?.months) ? state.months : [];
  const ids = normalizeMonthSalaryProfileIds(state?.monthSalaryProfileIds, months);
  let profiles = [];
  try {
    profiles = typeof getSalaryProfilesList === 'function' ? getSalaryProfilesList() : (Array.isArray(salaryProfiles) ? salaryProfiles : []);
  } catch (_) { profiles = Array.isArray(salaryProfiles) ? salaryProfiles : []; }
  const primary = profiles.find(p => p && p.isPrimary) || profiles[0] || null;
  const metricsCache = new Map();
  const metricsFor = profile => {
    if (!profile || profile.isPrimary) return computeSalaryMetrics(state);
    if (!metricsCache.has(profile.id)) {
      metricsCache.set(profile.id, computeSalaryMetrics({
        incomeMode: state.incomeMode,
        baremoGeneral: profile.baremoGeneral,
        earnings: Array.isArray(profile.earnings) ? profile.earnings : [],
        deductions: Array.isArray(profile.deductions) ? profile.deductions : [],
        partnerSalaries: Array.isArray(profile.partnerSalaries) ? profile.partnerSalaries : []
      }));
    }
    return metricsCache.get(profile.id);
  };
  // v228: la asociación manda también en Inicio (sobra, salud y
  // gráfico), no solo en Presupuesto. Solo se ignora en vista compartida
  // sin detalle de sueldo, donde los perfiles en memoria pueden ser los
  // propios y un id coincidente mostraría un sueldo ajeno. Con detalle
  // (o siendo titular) los perfiles son los del hogar y el sueldo
  // asignado a cada mes se respeta aunque finance sea solo-ver.
  const sharedView = typeof isOwnDataView === 'function' && !isOwnDataView()
    && typeof getMembershipHouseholdCode === 'function' && Boolean(getMembershipHouseholdCode());
  const salaryDetail = !sharedView
    || (typeof getEffectiveShareLevels === 'function' && getEffectiveShareLevels().salary === 'detail')
    || (typeof isCurrentUserHouseholdOwner === 'function' && isCurrentUserHouseholdOwner());
  return months.map((_, idx) => {
    const explicitId = salaryDetail ? (ids[idx] || '') : '';
    const explicit = explicitId ? profiles.find(p => p && p.id === explicitId) || null : null;
    const profile = explicit || primary;
    const metrics = metricsFor(profile);
    return {
      monthIdx: idx,
      explicitId,
      isDefault: !explicit,
      profile,
      profileName: profile?.name || 'Sueldo actual',
      metrics,
      income: round2(metrics.activeSyncedIncome || 0)
    };
  });
}

function getBudgetMonthAssociation(state, monthIdx) {
  const list = getBudgetMonthAssociations(state || financeState);
  return list[Math.max(0, Math.min(list.length - 1, Number(monthIdx) || 0))] || null;
}

function computeMonthlyMetrics(state, syncedIncome) {
  const numMonths = state.months.length;
  if (numMonths === 0) {
    return { monthTotals: [], monthDiffs: [], monthIncomes: [], maxAmount: 0, maxMonth: '—', minAmount: 0, minMonth: '—' };
  }
  const monthIncomes = Array.isArray(syncedIncome)
    ? state.months.map((_, idx) => round2(Number(syncedIncome[idx]) || 0))
    : state.months.map(() => round2(Number(syncedIncome) || 0));
  const monthTotals = new Array(numMonths).fill(0);
  state.categories.forEach(cat => {
    for (let m = 0; m < numMonths; m++) {
      const v = clamp(cat.values[m] ?? 0, 0, 1e6);
      monthTotals[m] = round2(monthTotals[m] + round2(v));
    }
  });
  let maxAmount = -Infinity;
  let minAmount = Infinity;
  let maxMonth = '—';
  let minMonth = '—';
  const monthDiffs = monthTotals.map((tot, idx) => {
    const name = (state.months[idx] || '').trim() || `Mes ${idx + 1}`;
    if (tot > maxAmount) { maxAmount = tot; maxMonth = name; }
    if (tot < minAmount) { minAmount = tot; minMonth = name; }
    return round2(monthIncomes[idx] - tot);
  });
  return {
    monthTotals,
    monthDiffs,
    monthIncomes,
    maxAmount: maxAmount === -Infinity ? 0 : maxAmount,
    maxMonth,
    minAmount: minAmount === Infinity ? 0 : minAmount,
    minMonth
  };
}

// =========================================================
// SPANISH IRPF & RENTA CALCULATOR (1:1 Port)
// =========================================================
// v195 · Validación/estado del dataset IRPF. Una escala remota solo se
// acepta completa y contigua; si no, se conserva la anterior.
function sanitizeIrpfScale(candidate) {
  if (!Array.isArray(candidate) || candidate.length < 2 || candidate.length > 16) return null;
  const out = [];
  let prev = 0;
  for (let i = 0; i < candidate.length; i++) {
    const row = candidate[i];
    if (!Array.isArray(row) || row.length < 2) return null;
    const limit = row[0] === null ? null : Number(row[0]);
    const rate = Number(row[1]);
    if (!(rate >= 0 && rate <= 50)) return null;
    if (i === candidate.length - 1) {
      if (limit !== null) return null;
    } else if (!(limit > prev && limit <= 10000000)) return null;
    out.push([limit === null ? null : round2(limit), round2(rate)]);
    if (limit !== null) prev = limit;
  }
  return out;
}
function sanitizeIrpfMinimum(candidate, fallback) {
  const src = candidate && typeof candidate === 'object' ? candidate : fallback;
  if (!src) return null;
  const taxpayer = Number(src.taxpayer);
  const descendants = Array.isArray(src.descendants) ? src.descendants.slice(0, 4).map(Number) : [];
  const under3 = Number(src.under3);
  if (!(taxpayer >= 0 && taxpayer <= 50000) || descendants.length !== 4
      || descendants.some(v => !(v >= 0 && v <= 50000)) || !(under3 >= 0 && under3 <= 50000)) {
    return fallback ? sanitizeIrpfMinimum(fallback, null) : null;
  }
  return { taxpayer: round2(taxpayer), descendants: descendants.map(round2), under3: round2(under3) };
}
function sanitizeIrpfCommunities(candidate) {
  const bundled = defaultIrpfScaleDataset().communities;
  const byKey = new Map((Array.isArray(candidate) ? candidate : [])
    .filter(c => c && typeof c === 'object').map(c => [String(c.key || ''), c]));
  return bundled.map(base => {
    const raw = byKey.get(base.key) || {};
    const scale = sanitizeIrpfScale(raw.scale) || base.scale;
    const out = { key: base.key, label: base.label, scale };
    const minimum = sanitizeIrpfMinimum(raw.minimum, base.minimum || null);
    if (minimum) out.minimum = minimum;
    if (base.quotaDeductionPct) out.quotaDeductionPct = base.quotaDeductionPct;
    return out;
  });
}
function sanitizeIrpfPendingScales(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  const taxYear = Math.round(Number(candidate.taxYear) || 0);
  const stateScale = sanitizeIrpfScale(candidate.stateScale);
  if (!(taxYear >= 2024 && taxYear <= 2100) || !stateScale) return null;
  return {
    taxYear,
    datasetVersion: String(candidate.datasetVersion || '').slice(0, 80),
    verifiedAt: String(candidate.verifiedAt || '').slice(0, 20),
    stateScale,
    communities: sanitizeIrpfCommunities(candidate.communities)
  };
}
function getIrpfCommunity(rules, key) {
  const communities = Array.isArray(rules?.communities) && rules.communities.length
    ? rules.communities : defaultIrpfScaleDataset().communities;
  return communities.find(c => c.key === (key || rules?.communityKey))
    || communities.find(c => c.key === 'cataluna') || communities[0];
}
function irpfPairScaleQuota(base, scale) {
  let remaining = Math.max(0, Number(base) || 0);
  let prev = 0;
  let quota = 0;
  for (const [limit, rate] of (scale || [])) {
    if (remaining <= 0) break;
    const upper = limit === null ? Infinity : limit;
    const slice = Math.min(remaining, Math.max(0, upper - prev));
    quota += slice * (rate / 100);
    remaining -= slice;
    prev = upper;
  }
  return quota;
}
function irpfPairMarginalRate(base, scale) {
  for (const [limit, rate] of (scale || [])) {
    if (limit === null || base <= limit) return rate;
  }
  return scale?.length ? scale[scale.length - 1][1] : 0;
}
function combinedIrpfBrackets(rules) {
  const stateScale = sanitizeIrpfScale(rules?.stateScale);
  const community = getIrpfCommunity(rules);
  const regionalScale = sanitizeIrpfScale(community?.scale);
  if (!stateScale || !regionalScale) return Array.isArray(rules?.brackets) ? rules.brackets : [];
  const limits = [...new Set([...stateScale, ...regionalScale]
    .map(([limit]) => limit).filter(limit => limit !== null))].sort((a, b) => a - b);
  const rows = limits.map(limit => ({
    upToEuro: limit,
    ratePercent: round2(irpfPairMarginalRate(limit, stateScale) + irpfPairMarginalRate(limit, regionalScale))
  }));
  rows.push({
    upToEuro: null,
    ratePercent: round2(stateScale[stateScale.length - 1][1] + regionalScale[regionalScale.length - 1][1])
  });
  return rows;
}
function formatIrpfDateLabel(value) {
  const raw = String(value || '').slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${m[3]}/${m[2]}/${m[1]}`;
}
function getIrpfDatasetStatus(rules) {
  const currentYear = new Date().getFullYear();
  const checkedMs = Date.parse(rules?.checkedAt || '');
  const checkedAgeDays = Number.isFinite(checkedMs) ? (Date.now() - checkedMs) / 86400000 : Infinity;
  const yearMismatch = Number(rules?.taxYear) < currentYear;
  const stale = yearMismatch || !Number.isFinite(checkedMs) || checkedAgeDays > 7;
  const community = getIrpfCommunity(rules);
  const checkedLabel = formatIrpfDateLabel(rules?.checkedAt);
  const verifiedLabel = formatIrpfDateLabel(rules?.verifiedAt);
  let label = `Tablas IRPF ${rules?.taxYear || ''} · ${community?.label || ''}`;
  if (checkedLabel) label += ` · comprobadas ${checkedLabel}`;
  else label += ' · pendiente de comprobación';
  let warning = '';
  if (yearMismatch) warning = `Aún no se pudo traer el ejercicio ${currentYear}; se siguen usando las tablas ${rules.taxYear}.`;
  else if (!Number.isFinite(checkedMs)) warning = 'Todavía no se comprobó si hay cambios; se usa la base integrada.';
  else if (checkedAgeDays > 7) warning = 'Hace más de 7 días que no se comprueba si hay cambios.';
  if (rules?.pendingTaxYear > currentYear) {
    warning = `${warning ? warning + ' ' : ''}Tablas ${rules.pendingTaxYear} detectadas; se aplicarán desde el 1/1/${rules.pendingTaxYear}.`;
  }
  return { currentYear, checkedAgeDays, yearMismatch, stale, community, label, warning };
}

function sanitizeIrpfTaxRules(candidate) {
  if (!candidate || typeof candidate !== 'object') return null;
  if (!(candidate.onePayerThresholdEuro > 0) || !(candidate.multiPayerThresholdEuro > 0)) return null;
  if (candidate.personalMinimumEuro < 0 || candidate.generalDeductibleExpenseEuro < 0) return null;
  if (!Array.isArray(candidate.brackets) || candidate.brackets.length === 0) return null;

  const finite = candidate.brackets
    .filter(b => b.upToEuro !== null && b.upToEuro !== undefined && Number(b.upToEuro) > 0 && Number(b.ratePercent) >= 0.5 && Number(b.ratePercent) <= 75)
    .map(b => ({ upToEuro: Number(b.upToEuro), ratePercent: Number(b.ratePercent) }))
    .sort((a, b) => a.upToEuro - b.upToEuro);

  let top = candidate.brackets.find(b => b.upToEuro === null || b.upToEuro === undefined);
  if (!top) {
    const last = candidate.brackets[candidate.brackets.length - 1];
    top = { upToEuro: null, ratePercent: Number(last.ratePercent) };
  }
  if (!(top.ratePercent >= 0.5 && top.ratePercent <= 75)) return null;

  const seen = new Set();
  const normalized = [];
  for (const b of [...finite, { upToEuro: null, ratePercent: Number(top.ratePercent) }]) {
    const k = b.upToEuro === null ? 'null' : String(b.upToEuro);
    if (!seen.has(k)) {
      seen.add(k);
      normalized.push(b);
    }
  }

  const art20Full = Math.max(0, Number(candidate.art20MaxIncomeFullEuro) || 0);
  const art20Zero = Math.max(art20Full, Number(candidate.art20MaxIncomeZeroEuro) || art20Full);
  const art20Red = Math.max(0, Number(candidate.art20MaxReductionEuro) || 0);
  const span = art20Zero - art20Full;
  const slope = Number(candidate.art20Slope) > 0 ? Number(candidate.art20Slope) : (span > 0 && art20Red > 0 ? round2(art20Red / span) : 1.4917);

  const bundledDataset = defaultIrpfScaleDataset();
  const communities = sanitizeIrpfCommunities(candidate.communities);
  const communityKey = communities.some(c => c.key === candidate.communityKey)
    ? candidate.communityKey : 'cataluna';
  const pendingScales = sanitizeIrpfPendingScales(candidate.pendingScales);
  return {
    taxYear: Math.round(clamp(candidate.taxYear || 2026, 2024, 2100)),
    datasetVersion: String(candidate.datasetVersion || '2026-integrada-v195').slice(0, 80),
    datasetSource: String(candidate.datasetSource || 'integrada').slice(0, 80),
    sourceUrl: /^https:\/\//.test(String(candidate.sourceUrl || ''))
      ? String(candidate.sourceUrl).slice(0, 300) : 'https://guiafiscal.es/datos/',
    verifiedAt: String(candidate.verifiedAt || '').slice(0, 20),
    checkedAt: String(candidate.checkedAt || '').slice(0, 40),
    nextCheckAt: Math.max(0, Number(candidate.nextCheckAt) || 0),
    updateError: String(candidate.updateError || '').slice(0, 280),
    pendingTaxYear: pendingScales ? pendingScales.taxYear : 0,
    pendingDatasetVersion: pendingScales ? pendingScales.datasetVersion : '',
    pendingVerifiedAt: pendingScales ? pendingScales.verifiedAt : '',
    pendingScales,
    communityKey,
    stateScale: sanitizeIrpfScale(candidate.stateScale) || bundledDataset.stateScale,
    stateMinimum: sanitizeIrpfMinimum(candidate.stateMinimum, bundledDataset.stateMinimum),
    communities,
    lastUpdatedLabel: String(candidate.lastUpdatedLabel || 'Tabla vigente').slice(0, 160),
    sourceSummary: String(candidate.sourceSummary || '').slice(0, 280),
    onePayerThresholdEuro: round2(Number(candidate.onePayerThresholdEuro)),
    multiPayerThresholdEuro: round2(Number(candidate.multiPayerThresholdEuro)),
    generalDeductibleExpenseEuro: round2(Number(candidate.generalDeductibleExpenseEuro)),
    personalMinimumEuro: round2(Number(candidate.personalMinimumEuro)),
    art20MaxIncomeFullEuro: round2(art20Full),
    art20MaxIncomeZeroEuro: round2(art20Zero),
    art20MaxReductionEuro: round2(art20Red),
    art20Slope: slope,
    brackets: normalized,
    sourceDomains: Array.isArray(candidate.sourceDomains) ? candidate.sourceDomains.map(x => String(x).slice(0, 80)).slice(0, 5) : [],
    isSyncedFromLegislation: Boolean(candidate.isSyncedFromLegislation)
  };
}

function applyGeneralScale(base, brackets) {
  if (base <= 0 || !brackets.length) return 0;
  let remaining = base;
  let prevLimit = 0;
  let tax = 0;
  for (const b of brackets) {
    if (remaining <= 0) break;
    const upper = b.upToEuro === null ? Infinity : b.upToEuro;
    const sliceWidth = Math.max(0, upper - prevLimit);
    const slice = Math.min(remaining, sliceWidth);
    tax += slice * (b.ratePercent / 100);
    remaining -= slice;
    prevLimit = upper;
  }
  return tax;
}

function computeSpanishIrpfQuota(annualGross, annualSs, rules) {
  if (annualGross <= 0) return 0;
  const afterSs = Math.max(0, annualGross - annualSs);
  const genExp = Math.min(rules.generalDeductibleExpenseEuro, afterSs);
  const netWork = Math.max(0, afterSs - genExp);

  let art20 = 0;
  if (rules.art20MaxReductionEuro > 0) {
    if (netWork <= rules.art20MaxIncomeFullEuro) {
      art20 = Math.min(netWork, rules.art20MaxReductionEuro);
    } else if (netWork < rules.art20MaxIncomeZeroEuro) {
      art20 = Math.max(0, rules.art20MaxReductionEuro - rules.art20Slope * (netWork - rules.art20MaxIncomeFullEuro));
    }
  }

  const taxableBase = Math.max(0, netWork - art20);
  // v195: sueldo/simulador/fiscal usan la misma escala estatal +
  // autonómica elegida que la calculadora por comunidad. Sin hijos:
  // mínimo del contribuyente estatal y autonómico.
  const stateScale = sanitizeIrpfScale(rules.stateScale);
  const community = getIrpfCommunity(rules);
  const regionalScale = sanitizeIrpfScale(community?.scale);
  if (stateScale && regionalScale) {
    const stateMinimum = Math.max(0, Number(rules.stateMinimum?.taxpayer ?? rules.personalMinimumEuro) || 0);
    const regionalMinimum = Math.max(0, Number(community.minimum?.taxpayer ?? stateMinimum) || 0);
    const stateQuota = Math.max(0, irpfPairScaleQuota(taxableBase, stateScale)
      - irpfPairScaleQuota(Math.min(taxableBase, stateMinimum), stateScale));
    const regionalQuota = Math.max(0, irpfPairScaleQuota(taxableBase, regionalScale)
      - irpfPairScaleQuota(Math.min(taxableBase, regionalMinimum), regionalScale));
    const quota = (stateQuota + regionalQuota) * (1 - (Number(community.quotaDeductionPct) || 0) / 100);
    return Math.max(0, round2(quota));
  }
  if (taxableBase <= rules.personalMinimumEuro) return 0;
  const grossQuota = applyGeneralScale(taxableBase, rules.brackets);
  const minQuota = applyGeneralScale(Math.min(taxableBase, rules.personalMinimumEuro), rules.brackets);
  return Math.max(0, round2(grossQuota - minQuota));
}

function calculateIrpfRecommendation(list, payersMode, overridePeriods, rules) {
  if (!list.length) return null;
  const count = list.length;
  const periodsPerYear = Math.round(clamp(overridePeriods ?? list[0].payPeriodsPerYear ?? 12, 1, 24));
  const totalGross = list.reduce((s, p) => s + Math.max(0, p.grossSalary), 0);
  const totalSs = list.reduce((s, p) => s + Math.max(0, p.socialSecurityAmount), 0);
  const totalWithheld = list.reduce((s, p) => s + (p.irpfWithheldAmount > 0 ? p.irpfWithheldAmount : round2(p.grossSalary * (p.irpfRateApplied / 100))), 0);

  const scale = count >= periodsPerYear ? 1 : periodsPerYear / count;
  const annualGross = round2(totalGross * scale);
  const annualSs = round2(totalSs * scale);
  const annualWithheldCurrent = round2(totalWithheld * scale);

  const currentAvgRate = totalGross > 0
    ? round2((totalWithheld / totalGross) * 100)
    : round2(list.reduce((s, p) => s + p.irpfRateApplied, 0) / count);

  const estimatedTax = computeSpanishIrpfQuota(annualGross, annualSs, rules);
  const maxBracketRate = clamp(Math.max(...combinedIrpfBrackets(rules).map(b => b.ratePercent)), 20, 75);
  const recommendedRate = annualGross > 0 && estimatedTax > 0
    ? clamp(Math.ceil((estimatedTax / annualGross) * 1000) / 10, 0, maxBracketRate)
    : 0;

  const balanceWithCurrent = round2(estimatedTax - annualWithheldCurrent);
  let catchUp = null;
  if (count < periodsPerYear && annualGross > 0) {
    const remainingPeriods = periodsPerYear - count;
    const remainingGross = (totalGross / count) * remainingPeriods;
    const remainingTax = Math.max(0, estimatedTax - totalWithheld);
    if (remainingGross > 0) {
      catchUp = clamp(Math.ceil((remainingTax / remainingGross) * 1000) / 10, 0, maxBracketRate);
    }
  }

  const threshold = payersMode === 'MULTIPLE_PAYERS' ? rules.multiPayerThresholdEuro : rules.onePayerThresholdEuro;
  return {
    payslipCount: count,
    annualPeriodsUsed: periodsPerYear,
    estimatedAnnualGross: annualGross,
    estimatedAnnualSocialSecurity: annualSs,
    estimatedAnnualIrpfTax: estimatedTax,
    currentAverageIrpfRate: currentAvgRate,
    estimatedAnnualWithheldAtCurrentRate: annualWithheldCurrent,
    estimatedRentaBalanceWithCurrentRate: balanceWithCurrent,
    recommendedIrpfRate: recommendedRate,
    catchUpIrpfRateRemainingYear: catchUp,
    mustFileRentaByIncome: annualGross > threshold,
    filingThresholdEuro: threshold,
    taxYearUsed: rules.taxYear
  };
}


// v195 · Refresco automático de escalas IRPF sin clave.
// Fuente pública: Guía Fiscal (CC BY 4.0), JSON por ejercicio con la
// escala estatal y las 15 autonómicas de régimen común y la norma/
// fuente oficial de cada fila. No se encontró una API oficial AEAT/BOE
// que publique todas las escalas + mínimos + parámetros en formato
// máquina; por eso mínimos/art. 20/umbrales siguen versionados en la
// app (actualizables con el botón IA existente) y la tarjeta avisa la
// fecha de comprobación. Si la fuente falla o viene incompleta, se
// conserva la tabla anterior y se reintenta: nunca se inventan valores.
const IRPF_PUBLIC_DATASET_BASE = 'https://guiafiscal.es/datos/irpf-tramos-';
const IRPF_PUBLIC_SOURCE_URL = 'https://guiafiscal.es/datos/';
const IRPF_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const IRPF_RETRY_INTERVAL_MS = 6 * 60 * 60 * 1000;
const IRPF_REMOTE_CODE_ALIASES = { rioja: 'la-rioja' };
let irpfTableRefreshPromise = null;
let irpfTableAutoUpdateStarted = false;

function parseGuiaFiscalIrpfDataset(payload, expectedYear) {
  const meta = payload?.conjunto;
  const rows = payload?.registros;
  if (!meta || !Array.isArray(rows)) return null;
  if (String(meta.id || '') !== `irpf-tramos-${expectedYear}`) return null;
  if (Number(meta.ejercicio) !== expectedYear) return null;
  if (!/Creative Commons Reconocimiento 4\.0/i.test(String(meta.licencia || ''))) return null;
  const updatedAt = String(meta.actualizado || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedAt)) return null;

  const bundled = defaultIrpfScaleDataset();
  const required = [
    { key: 'estado', remoteCode: 'estado', regimen: 'estatal' },
    ...bundled.communities
      .filter(c => c.key !== 'ceuta-melilla')
      .map(c => ({ key: c.key, remoteCode: IRPF_REMOTE_CODE_ALIASES[c.key] || c.key, regimen: 'comun' }))
  ];
  const scales = {};
  const verifiedDates = [];
  for (const req of required) {
    const own = rows
      .filter(r => r && String(r.codigo || '') === req.remoteCode
        && String(r.regimen || '') === req.regimen
        && String(r.escala || '') === 'general'
        && Number(r.ejercicio) === expectedYear)
      .sort((a, b) => Number(a.tramo) - Number(b.tramo));
    if (own.length < 2 || own.length > 16) return null;
    let prevUntil = 0;
    const scale = [];
    for (let i = 0; i < own.length; i++) {
      const row = own[i];
      if (Number(row.tramo) !== i + 1) return null;
      const from = Number(row.desde_eur);
      const until = row.hasta_eur === null ? null : Number(row.hasta_eur);
      const rate = Number(row.tipo_pct);
      if (!Number.isFinite(from) || Math.abs(from - prevUntil) > 0.005) return null;
      if (!(rate >= 0 && rate <= 50)) return null;
      if (i === own.length - 1) {
        if (until !== null) return null;
      } else if (!(until > from && until <= 10000000)) return null;
      if (!String(row.fuente || '').trim() || !/^https:\/\//.test(String(row.fuente_url || ''))) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(row.verificado || ''))) verifiedDates.push(String(row.verificado));
      scale.push([until === null ? null : round2(until), round2(rate)]);
      if (until !== null) prevUntil = until;
    }
    if (!sanitizeIrpfScale(scale)) return null;
    scales[req.key] = scale;
  }
  const communities = bundled.communities.map(base => {
    const current = (taxRules?.communities || []).find(c => c.key === base.key) || base;
    const out = {
      key: base.key,
      label: base.label,
      // Ceuta/Melilla no viene como escala propia: usa la supletoria
      // estatal/autonómica general, igual que en la base integrada.
      scale: scales[base.key] || (base.key === 'ceuta-melilla'
        ? scales.estado.map(([limit, rate]) => [limit, rate]) : base.scale)
    };
    const minimum = sanitizeIrpfMinimum(current.minimum, base.minimum || null);
    if (minimum) out.minimum = minimum;
    if (base.quotaDeductionPct) out.quotaDeductionPct = base.quotaDeductionPct;
    return out;
  });
  return {
    taxYear: expectedYear,
    datasetVersion: `${expectedYear}.${updatedAt}`,
    verifiedAt: verifiedDates.sort().slice(-1)[0] || updatedAt,
    updatedAt,
    stateScale: scales.estado,
    communities
  };
}

function irpfScalesFingerprint(rulesOrDataset) {
  try {
    return JSON.stringify({
      taxYear: rulesOrDataset?.taxYear,
      stateScale: rulesOrDataset?.stateScale,
      communities: (rulesOrDataset?.communities || []).map(c => [c.key, c.scale])
    });
  } catch (_) { return ''; }
}

function applyIrpfScaleDataset(dataset, checkedAtIso) {
  const before = irpfScalesFingerprint(taxRules);
  taxRules = sanitizeIrpfTaxRules({
    ...taxRules,
    taxYear: dataset.taxYear,
    datasetVersion: dataset.datasetVersion,
    datasetSource: 'guia-fiscal-cc-by',
    sourceUrl: IRPF_PUBLIC_SOURCE_URL,
    verifiedAt: dataset.verifiedAt,
    checkedAt: checkedAtIso,
    nextCheckAt: Date.now() + IRPF_CHECK_INTERVAL_MS,
    updateError: '',
    pendingTaxYear: 0,
    pendingDatasetVersion: '',
    pendingVerifiedAt: '',
    pendingScales: null,
    stateScale: dataset.stateScale,
    communities: dataset.communities,
    lastUpdatedLabel: `Escalas comprobadas ${formatIrpfDateLabel(checkedAtIso)} · Guía Fiscal (CC BY 4.0)`,
    sourceSummary: 'Escala estatal + autonómica de la comunidad elegida (Guía Fiscal, CC BY 4.0; norma oficial por fila). Mínimos y parámetros generales versionados en la app.',
    sourceDomains: ['guiafiscal.es', 'boe.es', 'sede.agenciatributaria.gob.es'],
    isSyncedFromLegislation: true
  }) || taxRules;
  if (typeof saveTaxRules === 'function') saveTaxRules();
  return irpfScalesFingerprint(taxRules) !== before;
}

async function fetchIrpfPublicDataset(year) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
  try {
    const resp = await fetch(`${IRPF_PUBLIC_DATASET_BASE}${year}.json`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller ? controller.signal : undefined
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const payload = await resp.json();
    const dataset = parseGuiaFiscalIrpfDataset(payload, year);
    if (!dataset) throw new Error('dataset-incompleto');
    return dataset;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function rerenderAfterIrpfTableUpdate(changed) {
  if (!changed) return;
  const active = document.activeElement;
  const editing = active && ['INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName);
  if (!editing && ['SUELDO', 'NOMINAS', 'SIMULADOR'].includes(uiPrefs?.activeTab)
      && typeof renderActiveTab === 'function') {
    renderActiveTab();
  }
}

async function refreshIrpfTablesFromPublicSource(opts = {}) {
  const force = Boolean(opts.force);
  const now = Date.now();
  const currentYear = new Date().getFullYear();
  if (irpfTableRefreshPromise) return irpfTableRefreshPromise;
  if (!force && taxRules?.checkedAt && Number(taxRules.nextCheckAt) > now
      && Number(taxRules.taxYear) >= currentYear) {
    return { ok: true, changed: false, skipped: true };
  }
  irpfTableRefreshPromise = (async () => {
    let changed = false;
    // Ejercicio futuro ya detectado: al llegar el 1/1 se aplica aunque
    // ese día no haya red, y luego igual se comprueba la fuente.
    const pending = sanitizeIrpfPendingScales(taxRules?.pendingScales);
    if (pending && pending.taxYear <= currentYear && Number(taxRules.taxYear) < pending.taxYear) {
      changed = applyIrpfScaleDataset(pending, new Date().toISOString()) || changed;
    }
    try {
      const dataset = await fetchIrpfPublicDataset(currentYear);
      changed = applyIrpfScaleDataset(dataset, new Date().toISOString()) || changed;

      // Desde octubre se mira también el ejercicio siguiente. Si ya
      // está publicado se guarda en espera y NO se aplica antes de
      // tiempo; si aún no existe, no es un error.
      if (new Date().getMonth() >= 9) {
        try {
          const nextDataset = await fetchIrpfPublicDataset(currentYear + 1);
          taxRules = sanitizeIrpfTaxRules({
            ...taxRules,
            pendingTaxYear: nextDataset.taxYear,
            pendingDatasetVersion: nextDataset.datasetVersion,
            pendingVerifiedAt: nextDataset.verifiedAt,
            pendingScales: nextDataset
          }) || taxRules;
          if (typeof saveTaxRules === 'function') saveTaxRules();
        } catch (_) { /* aún no publicado o sin red: se reintenta mañana */ }
      }
      rerenderAfterIrpfTableUpdate(changed);
      if (opts.toast && typeof showToast === 'function') {
        showToast(changed
          ? `Tablas IRPF ${taxRules.taxYear} actualizadas`
          : `Tablas IRPF ${taxRules.taxYear} comprobadas, sin cambios`);
      }
      return { ok: true, changed, taxYear: taxRules.taxYear };
    } catch (err) {
      const detail = err?.name === 'AbortError' ? 'sin respuesta de la fuente'
        : (err?.message || 'no se pudo comprobar');
      taxRules = sanitizeIrpfTaxRules({
        ...taxRules,
        updateError: `No se pudo comprobar la fuente pública (${detail}). Se conservan las tablas ${taxRules.taxYear}.`,
        nextCheckAt: Date.now() + IRPF_RETRY_INTERVAL_MS
      }) || taxRules;
      if (typeof saveTaxRules === 'function') saveTaxRules();
      rerenderAfterIrpfTableUpdate(changed);
      if (opts.toast && typeof showToast === 'function') {
        showToast(`No se pudo comprobar IRPF; se conservan las tablas ${taxRules.taxYear}.`);
      }
      return { ok: false, changed, error: detail, taxYear: taxRules.taxYear };
    }
  })();
  try { return await irpfTableRefreshPromise; }
  finally { irpfTableRefreshPromise = null; }
}

function initIrpfTableAutoUpdate() {
  if (irpfTableAutoUpdateStarted) return;
  irpfTableAutoUpdateStarted = true;
  const maybeCheck = () => { refreshIrpfTablesFromPublicSource().catch(() => {}); };
  setTimeout(maybeCheck, 1500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') maybeCheck();
  });
  window.addEventListener('focus', maybeCheck);
  window.addEventListener('online', maybeCheck);
  setInterval(maybeCheck, 60 * 60 * 1000);
}
