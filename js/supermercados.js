// =========================================================
// TAB: SUPERMERCADOS (v235)
// Tickets de compra (foto/PDF con Gemini o carga manual),
// aumentos en % de productos repetidos y comparación de
// precios entre supermercados con recomendación del más barato.
// El archivo del ticket nunca se guarda: solo viaja a Gemini
// para leerlo (igual que las nóminas). Lo que se guarda y
// sincroniza es el ticket ya leído: súper, fecha e ítems.
// =========================================================
let supermarketsState = { tickets: [], deletedTickets: [], translations: {}, external: null, updatedAtMillis: 0 };
const supermarketsUiState = { expandedTicketId: '', query: '', busy: false, comparing: false, translating: false, compareProgress: '', sections: {} };

function defaultSupermarketsState() { return { tickets: [], deletedTickets: [], translations: {}, external: null, updatedAtMillis: 0 }; }

function normalizeSupermarketItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim().slice(0, 80);
  if (!name) return null;
  const qty = clamp(round2(Number(raw.qty) || 1), 0.01, 999);
  let total = clamp(round2(Number(raw.total) || 0), 0, 100000);
  let unitPrice = clamp(round2(Number(raw.unitPrice) || 0), 0, 100000);
  if (unitPrice <= 0 && total > 0) unitPrice = round2(total / qty);
  if (total <= 0 && unitPrice > 0) total = round2(unitPrice * qty);
  if (unitPrice <= 0) return null;
  return { name, qty, unitPrice, total };
}

function normalizeSupermarketTicket(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const items = (Array.isArray(raw.items) ? raw.items : [])
    .map(normalizeSupermarketItem).filter(Boolean).slice(0, 200);
  if (!items.length) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : '';
  const itemsTotal = round2(items.reduce((s, i) => s + i.total, 0));
  const total = clamp(round2(Number(raw.total) || 0), 0, 1000000) || itemsTotal;
  return {
    id: String(raw.id || uid('ticket')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80),
    store: String(raw.store || 'Supermercado').trim().slice(0, 60) || 'Supermercado',
    date,
    total,
    items,
    source: raw.source === 'manual' ? 'manual' : 'ticket',
    createdAtMillis: Math.max(0, Number(raw.createdAtMillis) || 0)
  };
}

function normalizeSupermarketTranslations(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  Object.entries(raw).slice(0, 400).forEach(([key, value]) => {
    const cleanKey = String(key || '').trim().slice(0, 120);
    const cleanValue = String(value || '').trim().slice(0, 100);
    if (cleanKey && cleanValue) out[cleanKey] = cleanValue;
  });
  return out;
}

function normalizeSupermarketExternal(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) return null;
  const items = raw.items.map(item => {
    if (!item || typeof item !== 'object') return null;
    const name = String(item.name || '').trim().slice(0, 100);
    const currentStore = String(item.currentStore || '').trim().slice(0, 60);
    const currentPrice = clamp(round2(Number(item.currentPrice) || 0), 0, 100000);
    if (!name || !currentStore || currentPrice <= 0) return null;
    const alternatives = (Array.isArray(item.alternatives) ? item.alternatives : [])
      .map(alt => {
        if (!alt || typeof alt !== 'object') return null;
        const store = String(alt.store || '').trim().slice(0, 60);
        const productName = String(alt.productName || name).trim().slice(0, 120);
        const price = clamp(round2(Number(alt.price) || 0), 0, 100000);
        let url = String(alt.url || '').trim().slice(0, 500);
        try {
          const parsed = new URL(url);
          if (!['http:', 'https:'].includes(parsed.protocol)) url = '';
        } catch (_) { url = ''; }
        if (!store || price <= 0) return null;
        const match = alt.match === 'casi' ? 'casi'
          : (alt.match === 'exacto' || alt.exact === true ? 'exacto' : '');
        if (!match) return null;
        return { store, productName, price, url, match, exact: match === 'exacto' };
      })
      .filter(Boolean)
      .filter(alt => supermarketStoreKey(alt.store) !== supermarketStoreKey(currentStore))
      .sort((a, b) => a.price - b.price)
      .slice(0, 6);
    return {
      key: String(item.key || supermarketProductKey(name)).slice(0, 120),
      name, currentStore, currentPrice, alternatives
    };
  }).filter(Boolean).slice(0, 40);
  if (!items.length) return null;
  return {
    checkedAtMillis: Math.max(0, Number(raw.checkedAtMillis) || 0),
    items
  };
}

/* v298: marcas de borrado (tombstones). Sin ellas, un documento
   viejo de la nube (propio u hogar) que todavía traía el ticket
   borrado lo resucitaba al aplicarse entero, y uno al que le
   faltaba el ticket nuevo lo hacía desaparecer. */
function normalizeSupermarketDeletedTickets(raw) {
  const byId = new Map();
  (Array.isArray(raw) ? raw : []).forEach(entry => {
    if (!entry || typeof entry !== 'object') return;
    const id = String(entry.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    if (!id) return;
    const deletedAtMillis = Math.max(0, Number(entry.deletedAtMillis) || 0);
    const prev = byId.get(id);
    if (!prev || deletedAtMillis > prev.deletedAtMillis) byId.set(id, { id, deletedAtMillis });
  });
  return [...byId.values()]
    .sort((a, b) => b.deletedAtMillis - a.deletedAtMillis).slice(0, 300);
}
function normalizeSupermarketsState(raw) {
  const deletedTickets = normalizeSupermarketDeletedTickets(raw && raw.deletedTickets);
  const deletedById = new Map(deletedTickets.map(d => [d.id, d.deletedAtMillis]));
  const byId = new Map();
  (raw && Array.isArray(raw.tickets) ? raw.tickets : [])
    .map(normalizeSupermarketTicket).filter(Boolean)
    .forEach(ticket => {
      const deletedAt = deletedById.get(ticket.id);
      if (deletedAt !== undefined && deletedAt >= ticket.createdAtMillis) return;
      const prev = byId.get(ticket.id);
      if (!prev || ticket.createdAtMillis > prev.createdAtMillis) byId.set(ticket.id, ticket);
    });
  const tickets = [...byId.values()].slice(0, 120);
  tickets.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))
    || (b.createdAtMillis - a.createdAtMillis));
  return {
    tickets,
    deletedTickets,
    translations: normalizeSupermarketTranslations(raw && raw.translations),
    external: normalizeSupermarketExternal(raw && raw.external),
    updatedAtMillis: Math.max(0, Number(raw && raw.updatedAtMillis) || 0)
  };
}
/* v298: fusión por ticket entre lo local y la nube, en vez de que
   el último documento entero pise al otro. Unión de tickets y de
   marcas de borrado: un ticket nuevo local sobrevive a una nube
   vieja que no lo trae, y un ticket borrado no resucita desde una
   nube vieja que todavía lo trae. */
function mergeSupermarketsStates(localRaw, cloudRaw) {
  const local = normalizeSupermarketsState(localRaw);
  const cloud = normalizeSupermarketsState(cloudRaw);
  const localNewer = local.updatedAtMillis >= cloud.updatedAtMillis;
  const external = !local.external ? cloud.external
    : !cloud.external ? local.external
    : (local.external.checkedAtMillis >= cloud.external.checkedAtMillis
      ? local.external : cloud.external);
  return normalizeSupermarketsState({
    tickets: [...cloud.tickets, ...local.tickets],
    deletedTickets: [...cloud.deletedTickets, ...local.deletedTickets],
    translations: localNewer
      ? { ...cloud.translations, ...local.translations }
      : { ...local.translations, ...cloud.translations },
    external,
    updatedAtMillis: Math.max(local.updatedAtMillis, cloud.updatedAtMillis)
  });
}

function supermarketsReadOnly() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('supermarkets');
}

// Clave de producto: sin acentos/mayúsculas/puntuación, para que el
// mismo producto repetido en tickets distintos se reconozca.
function supermarketProductKey(name) {
  return String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function supermarketStoreKey(store) { return supermarketProductKey(store); }

function supermarketPctChange(from, to) {
  if (!(from > 0)) return 0;
  return round2(((to - from) / from) * 100);
}
function supermarketPctLabel(pct) {
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}
function supermarketEuro(n) {
  return `${(Number(n) || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
// v296: precio por kilo/litro cuando el nombre trae peso/volumen.
// Ej.: «Arroz 500 g» a 0,80 € -> 1,60 €/kg; «Pack 6 x 33 cl» a
// 3,96 € -> 2,00 €/L. Sin tamaño detectable no se inventa nada.
function supermarketUnitPriceInfo(name, price) {
  const amountPrice = Number(price) || 0;
  if (!(amountPrice > 0)) return null;
  const text = String(name || '').toLowerCase().replace(/,/g, '.');
  const unitPattern = '(kg|kilos?|g|gr|gramos?|l|lt|litros?|cl|ml)';
  let count = 1;
  let m = text.match(new RegExp('(\\d+)\\s*[x×]\\s*(\\d+(?:\\.\\d+)?)\\s*' + unitPattern + '\\b'));
  if (!m) {
    m = text.match(new RegExp('(?:pack|paquete|caja)\\s*(?:de\\s*)?(\\d+)\\b[^0-9]{0,24}?(\\d+(?:\\.\\d+)?)\\s*' + unitPattern + '\\b'))
      || text.match(new RegExp('(\\d+)\\s+(?:unidades|uds?|botellas|latas|envases|bricks?)\\s+(?:de\\s+)?(\\d+(?:\\.\\d+)?)\\s*' + unitPattern + '\\b'));
  }
  if (m) { count = Number(m[1]); }
  else {
    m = text.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + unitPattern + '\\b(?:\\s*[x×]\\s*(\\d+))?'));
    if (!m) return null;
    count = m[3] ? Number(m[3]) : 1;
    m = [m[0], count, m[1], m[2]];
  }
  const size = Number(m[2]);
  const rawUnit = m[3];
  if (!(count >= 1 && count <= 100) || !(size > 0)) return null;
  const isWeight = /^(kg|kilo|g|gr|gramo)/.test(rawUnit);
  const factor = rawUnit.startsWith('kg') || rawUnit.startsWith('kilo') || rawUnit === 'l' || rawUnit === 'lt' || rawUnit.startsWith('litro')
    ? 1 : (rawUnit === 'cl' ? 0.01 : 0.001);
  const totalAmount = count * size * factor;
  if (!(totalAmount >= 0.01 && totalAmount <= 50)) return null;
  return {
    amount: totalAmount,
    unit: isWeight ? 'kg' : 'L',
    perUnit: round2(amountPrice / totalAmount)
  };
}
function supermarketUnitPriceLabel(name, price) {
  const info = supermarketUnitPriceInfo(name, price);
  if (!info || !(info.perUnit > 0)) return '';
  return `${info.perUnit.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/${info.unit}`;
}
function supermarketUnitPriceHtml(name, price) {
  const label = supermarketUnitPriceLabel(name, price);
  return label ? ` <span class="super-unit-price">${esc(label)}</span>` : '';
}
function supermarketDisplayName(name) {
  const key = supermarketProductKey(name);
  return (supermarketsState.translations && supermarketsState.translations[key]) || name;
}
function supermarketDateLabel(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
function supermarketMonthLabel(month) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(month || '');
  const names = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
    'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return `${names[Number(m[2]) - 1] || m[2]} de ${m[1]}`;
}

// Ocurrencias por producto (precio unitario), de la más vieja a la nueva.
function supermarketProductHistory(tickets) {
  const byKey = new Map();
  const sorted = [...tickets].sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))
    || (a.createdAtMillis - b.createdAtMillis));
  sorted.forEach(t => {
    t.items.forEach(item => {
      const key = supermarketProductKey(item.name);
      if (!key) return;
      if (!byKey.has(key)) byKey.set(key, { key, name: item.name, occurrences: [] });
      const entry = byKey.get(key);
      entry.name = item.name;
      entry.occurrences.push({
        store: t.store, date: t.date, unitPrice: item.unitPrice, ticketId: t.id
      });
    });
  });
  return [...byKey.values()];
}

// Aumentos: última compra vs la anterior del mismo producto.
function supermarketPriceChanges(tickets) {
  return supermarketProductHistory(tickets)
    .filter(p => p.occurrences.length >= 2)
    .map(p => {
      // Aumento = par más reciente dentro del mismo súper; entre
      // súper distintos manda la recomendación, no el aumento.
      let last = null, prev = null, first = null;
      for (let i = p.occurrences.length - 1; i >= 1 && !last; i--) {
        const cand = p.occurrences[i];
        const sameStore = p.occurrences.slice(0, i).filter(o =>
          supermarketStoreKey(o.store) === supermarketStoreKey(cand.store));
        if (sameStore.length) {
          last = cand;
          prev = sameStore[sameStore.length - 1];
          first = sameStore[0];
        }
      }
      if (!last) return null;
      return {
        name: p.name, last, prev,
        pct: supermarketPctChange(prev.unitPrice, last.unitPrice),
        pctSinceFirst: supermarketPctChange(first.unitPrice, last.unitPrice),
        times: p.occurrences.length
      };
    })
    .filter(c => c && Math.abs(c.pct) >= 0.5)
    .sort((a, b) => b.pct - a.pct);
}

// Último precio conocido de cada producto en cada súper.
function supermarketLatestByStore(tickets) {
  const byProduct = new Map();
  supermarketProductHistory(tickets).forEach(p => {
    const stores = new Map();
    p.occurrences.forEach(o => stores.set(supermarketStoreKey(o.store), o));
    byProduct.set(p.key, { name: p.name, stores: [...stores.values()] });
  });
  return [...byProduct.values()];
}

// Recomendaciones: mismo producto más barato en otro súper.
function supermarketRecommendations(tickets) {
  return supermarketLatestByStore(tickets)
    .filter(p => p.stores.length >= 2)
    .map(p => {
      const sorted = [...p.stores].sort((a, b) => a.unitPrice - b.unitPrice);
      const best = sorted[0];
      const worst = sorted[sorted.length - 1];
      return {
        name: p.name, best, worst,
        saving: round2(worst.unitPrice - best.unitPrice),
        pct: supermarketPctChange(worst.unitPrice, best.unitPrice)
      };
    })
    .filter(r => r.saving >= 0.05 && r.pct <= -3)
    .sort((a, b) => a.pct - b.pct);
}

// Canasta comparable: productos con precio en todos los súper con datos.
function supermarketBasketComparison(tickets) {
  const latest = supermarketLatestByStore(tickets);
  const storeNames = new Map();
  latest.forEach(p => p.stores.forEach(o => storeNames.set(supermarketStoreKey(o.store), o.store)));
  if (storeNames.size < 2) return null;
  const common = latest.filter(p => p.stores.length >= storeNames.size);
  if (common.length < 2) return null;
  const totals = [...storeNames.entries()].map(([key, label]) => ({
    store: label,
    total: round2(common.reduce((s, p) =>
      s + (p.stores.find(o => supermarketStoreKey(o.store) === key)?.unitPrice || 0), 0))
  })).sort((a, b) => a.total - b.total);
  return { count: common.length, totals };
}

function supermarketMonthlySpend(tickets) {
  const byMonth = new Map();
  tickets.forEach(t => {
    if (!t.date) return;
    const month = t.date.slice(0, 7);
    byMonth.set(month, round2((byMonth.get(month) || 0) + t.total));
  });
  const months = [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  if (!months.length) return null;
  const [lastMonth, lastTotal] = months[months.length - 1];
  const prev = months.length >= 2 ? months[months.length - 2] : null;
  return {
    lastMonth, lastTotal,
    prevMonth: prev ? prev[0] : '', prevTotal: prev ? prev[1] : 0,
    pct: prev ? supermarketPctChange(prev[1], lastTotal) : 0
  };
}

// Productos a comparar fuera: último precio pagado de cada producto,
// empezando por la compra más reciente (máximo 30 por consulta).
function supermarketExternalCandidates(tickets, limit = 30) {
  return supermarketProductHistory(tickets)
    .map(p => {
      const last = p.occurrences[p.occurrences.length - 1];
      return {
        key: p.key, name: p.name, nameEs: supermarketDisplayName(p.name),
        currentStore: last.store, currentPrice: last.unitPrice, date: last.date || ''
      };
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.currentPrice - a.currentPrice)
    .slice(0, limit);
}

// Resumen de la comparación externa: ahorro producto a producto y
// mejor supermercado único según los productos que cubre.
function supermarketExternalSummary(external) {
  const items = (external && external.items ? external.items : [])
    .map(item => {
      const best = item.alternatives.length ? item.alternatives[0] : null;
      return {
        ...item, best,
        saving: best ? round2(item.currentPrice - best.price) : 0,
        pct: best ? supermarketPctChange(item.currentPrice, best.price) : 0,
        worthIt: Boolean(best && item.currentPrice - best.price >= 0.10
          && supermarketPctChange(item.currentPrice, best.price) <= -5)
      };
    })
    .sort((a, b) => (b.worthIt - a.worthIt) || a.pct - b.pct);
  const withBest = items.filter(i => i.best);
  const currentTotal = round2(withBest.reduce((sum, i) => sum + i.currentPrice, 0));
  const bestTotal = round2(withBest.reduce((sum, i) => sum + i.best.price, 0));
  const byStore = new Map();
  items.forEach(item => item.alternatives.forEach(alt => {
    const key = supermarketStoreKey(alt.store);
    if (!byStore.has(key)) byStore.set(key, { store: alt.store, count: 0, current: 0, total: 0 });
    const entry = byStore.get(key);
    entry.count += 1;
    entry.current = round2(entry.current + item.currentPrice);
    entry.total = round2(entry.total + alt.price);
  }));
  const stores = [...byStore.values()].map(entry => ({
    ...entry,
    saving: round2(entry.current - entry.total),
    pct: supermarketPctChange(entry.current, entry.total)
  })).sort((a, b) => (b.count - a.count) || (a.pct - b.pct));
  return {
    items, stores,
    compared: withBest.length,
    worthItCount: items.filter(i => i.worthIt).length,
    currentTotal, bestTotal,
    saving: round2(currentTotal - bestTotal),
    pct: supermarketPctChange(currentTotal, bestTotal)
  };
}

function supermarketGeminiKeyOrToast() {
  const apiKey = (customization.geminiApiKey || '').trim();
  if (!apiKey) {
    showToast('Configurá tu clave gratuita de Google AI Studio en Ajustes (menú ⋮) para usar esta función.');
  }
  return apiKey;
}

function supermarketSleep(ms) { return new Promise(res => setTimeout(res, ms)); }

function parseGeminiJsonText(text) {
  const clean = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const start = clean.indexOf('{'); const end = clean.lastIndexOf('}');
  if (start < 0) throw new Error('La respuesta no trajo datos válidos. Probá de nuevo.');
  const candidate = end > start ? clean.slice(start, end + 1) : clean.slice(start);
  try { return JSON.parse(candidate); } catch (_) {
    const err = new Error('La respuesta de la IA quedó cortada. Probá de nuevo; si es un ticket muy largo, subilo en dos fotos.');
    err.code = 'GEMINI_JSON_TRUNCATED'; throw err;
  }
}
function geminiResponseText(data) {
  return (data?.candidates?.[0]?.content?.parts || []).map(part => part.text || '').join('');
}
async function supermarketGeminiJson(apiKey, prompt, useSearch, maxOutputTokens) {
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: geminiGenerationConfig(maxOutputTokens || (useSearch ? 3072 : 2048), !useSearch)
  };
  if (useSearch) body.tools = [{ google_search: {} }];
  const resp = await geminiFetch({ model: GEMINI_MODEL, apiKey,
    kind: useSearch ? 'precios' : 'traducciones', body });
  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    const err = new Error(resp.status === 429
      ? 'Se agotó por ahora la cuota gratuita de la inteligencia artificial (código 429). Tus tickets y aumentos quedan como están; probá la comparación de nuevo en unos minutos.'
      : `No se pudo consultar la inteligencia artificial (código ${resp.status}). Probá de nuevo en un rato.`);
    err.status = resp.status;
    const retryInfo = (errData?.error?.details || [])
      .find(d => String(d?.['@type'] || '').includes('RetryInfo'));
    const retrySecs = parseFloat(retryInfo?.retryDelay) || parseFloat(resp.headers?.get?.('retry-after')) || 0;
    err.retryDelayMs = retrySecs > 0 ? retrySecs * 1000 : 0;
    throw err;
  }
  const data = await resp.json();
  return parseGeminiJsonText(geminiResponseText(data));
}

async function translateSupermarketProducts() {
  if (supermarketsUiState.translating || supermarketsReadOnly()) return;
  const allProducts = supermarketProductHistory(supermarketsState.tickets || []).slice(0, 150);
  const products = allProducts.filter(p => !(supermarketsState.translations || {})[p.key]);
  if (!allProducts.length) return;
  if (!products.length) { showToast('Todos los productos ya están traducidos (caché local)'); return; }
  const apiKey = supermarketGeminiKeyOrToast();
  if (!apiKey) return;
  supermarketsUiState.translating = true;
  renderSupermarketsTab();
  try {
    const list = products.map((p, i) => `${i}: ${p.name}`).join('\n');
    const parsed = await supermarketGeminiJson(apiKey, `Traducí al español claro los nombres de estos productos de supermercado.
Conservá la marca, el formato y el tamaño si figuran. Desarrollá las abreviaturas.
Si un nombre ya está en español, devolvelo igual o más claro.
Devolvé exclusivamente un objeto JSON válido: {"items":[{"index":0,"nameEs":"nombre en español"}]}
Productos:
${list}`, false, 4096);
    const translations = { ...(supermarketsState.translations || {}) };
    (Array.isArray(parsed.items) ? parsed.items : []).forEach(item => {
      const product = products[Number(item.index)];
      const nameEs = String(item.nameEs || '').trim().slice(0, 100);
      if (product && nameEs) translations[product.key] = nameEs;
    });
    supermarketsState = normalizeSupermarketsState({ ...supermarketsState, translations });
    saveSupermarketsState(true);
    showToast('Productos traducidos al español');
  } catch (err) {
    showToast(err.message || 'No se pudieron traducir los productos.');
  } finally {
    supermarketsUiState.translating = false;
    if (uiPrefs.activeTab === 'SUPERMERCADOS') renderSupermarketsTab();
  }
}

async function compareSupermarketsExternal() {
  if (supermarketsUiState.comparing || supermarketsReadOnly()) return;
  const candidates = supermarketExternalCandidates(supermarketsState.tickets || []);
  if (!candidates.length) return;
  const cachedExternal = supermarketsState.external;
  if (cachedExternal && Date.now() - cachedExternal.checkedAtMillis < 48 * 3600000
      && candidates.every(c => cachedExternal.items.some(i => i.key === c.key
        && i.currentStore === c.currentStore && i.currentPrice === c.currentPrice))) {
    showToast('Precios comparados en caché (menos de 48 h); no se gastó cuota de Gemini');
    return;
  }
  const apiKey = supermarketGeminiKeyOrToast();
  if (!apiKey) return;
  supermarketsUiState.comparing = true;
  supermarketsUiState.compareProgress = `Comparando precios… 0/${candidates.length}`;
  renderSupermarketsTab();
  const translations = { ...(supermarketsState.translations || {}) };
  const items = [];
  let partialError = null;
  try {
    const today = new Date().toLocaleDateString('es-ES');
    // Tandas chicas y secuenciales: una sola consulta gigante con
    // búsqueda para 30 productos agotaba la cuota gratuita (429) y
    // se perdía todo. Así cada consulta es liviana y, si una tanda
    // falla, se guarda lo ya comparado.
    const BATCH = 8;
    for (let start = 0; start < candidates.length; start += BATCH) {
      const batch = candidates.slice(start, start + BATCH);
      const list = batch.map((c, i) =>
        `${i}: «${c.name}» — pagado ${c.currentPrice} € en ${c.currentStore}`).join('\n');
      const prompt = `Hoy es ${today}. Buscá en internet los precios actuales en línea en España
(preferentemente Barcelona o Cataluña) de estos productos en supermercados DISTINTOS
al que figura como pagado: Mercadona, Lidl, Aldi, Carrefour, Dia, Alcampo, Consum,
Bonpreu, Caprabo u otros supermercados españoles con precio público en línea.
Reglas:
- Solo el mismo producto exacto (misma marca, tipo, sabor, formato y tamaño) o casi
  idéntico (mismo tipo, sabor, formato y tamaño, aunque cambie la marca).
- Nunca variantes distintas: no compares, por ejemplo, leche entera con desnatada,
  un tamaño con otro, un sabor con otro ni un producto con su versión «light»,
  integral, sin azúcar o con otra característica. Si solo hay variantes distintas,
  omití ese supermercado.
- Marcá match como "exacto" o "casi" según corresponda.
- Solo precios reales encontrados en la búsqueda, con la dirección de la fuente.
  Si no encontrás un precio fiable y actual, omití ese supermercado. No inventes precios.
- Hasta 2 supermercados alternativos por producto, del más barato al más caro.
- Todo en español: nameEs y productNameEs traducidos al español claro, con marca y tamaño.
Devolvé exclusivamente un objeto JSON válido con esta forma:
{"items":[{"index":0,"nameEs":"nombre en español","alternatives":[{"store":"Lidl","productNameEs":"nombre en español","price":1.25,"url":"https://...","match":"exacto"}]}]}
Productos:
${list}`;
      // v255: ante 429 no se reintenta ni se encadenan llamadas.
      const parsed = await supermarketGeminiJson(apiKey, prompt, true);
      batch.forEach((candidate, i) => {
        const found = (Array.isArray(parsed.items) ? parsed.items : [])
          .find(item => Number(item.index) === i);
        const nameEs = String(found?.nameEs || candidate.nameEs).trim().slice(0, 100) || candidate.nameEs;
        translations[candidate.key] = nameEs;
        const alternatives = (Array.isArray(found?.alternatives) ? found.alternatives : [])
          .map(alt => ({
            store: alt.store,
            productName: String(alt.productNameEs || alt.productName || nameEs).trim(),
            price: alt.price, url: alt.url, match: alt.match, exact: alt.exact
          }))
          .filter(alt => Number(alt.price) > 0 && Number(alt.price) <= candidate.currentPrice * 3);
        items.push({
          key: candidate.key, name: nameEs,
          currentStore: candidate.currentStore, currentPrice: candidate.currentPrice,
          alternatives
        });
      });
      supermarketsUiState.compareProgress =
        `Comparando precios… ${Math.min(start + BATCH, candidates.length)}/${candidates.length}`;
      if (uiPrefs.activeTab === 'SUPERMERCADOS') renderSupermarketsTab();
      if (start + BATCH < candidates.length) await supermarketSleep(2500);
    }
  } catch (err) {
    partialError = err;
  }
  try {
    const external = normalizeSupermarketExternal({ checkedAtMillis: Date.now(), items });
    if (!external || !external.items.some(i => i.alternatives.length)) {
      throw partialError
        || new Error('No se encontraron precios fiables en otros supermercados. Probá de nuevo en un rato.');
    }
    supermarketsState = normalizeSupermarketsState({ ...supermarketsState, translations, external });
    saveSupermarketsState(true);
    showToast(partialError
      ? `Comparación parcial (${items.length} de ${candidates.length} productos): la cuota de IA se agotó, probá de nuevo en unos minutos para completarla.`
      : 'Comparación con otros supermercados lista');
  } catch (err) {
    showToast(err.message || 'No se pudo comparar con otros supermercados.');
  } finally {
    supermarketsUiState.comparing = false;
    supermarketsUiState.compareProgress = '';
    if (uiPrefs.activeTab === 'SUPERMERCADOS') renderSupermarketsTab();
  }
}

async function extractTicketFileWithGemini(file, apiKey) {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`El archivo «${file.name}» supera el límite de 15 MB.`);
  }
  const fileHash = await geminiFileHash(file);
  const cachedParsed = readGeminiFileCache('ticket', fileHash);
  const prompt = `Analiza este ticket de compra de supermercado.
Devuelve EXCLUSIVAMENTE un objeto JSON válido con estos campos exactos:
- isTicket (boolean)
- store (string, nombre del supermercado)
- date (string, fecha de la compra en formato YYYY-MM-DD, "" si no se ve)
- total (number, importe total pagado en €)
- items (array con TODOS los productos del ticket, sin omitir ninguno). Cada elemento:
  { "name": string (nombre del producto traducido al español claro, con marca, formato y tamaño si figuran; desarrollá las abreviaturas), "qty": number (cantidad, 1 si no figura; para peso usa los kg), "unitPrice": number (precio por unidad en €), "total": number (importe de la línea en €) }
No incluyas líneas de IVA, subtotales, descuentos generales ni el total como producto.`;
  let parsed = cachedParsed;
  if (!parsed) {
    const filePart = await prepareGeminiFilePart(file);
    let lastErr = null;
    for (const model of geminiModels()) {
      try {
        const resp = await geminiFetch({ model, apiKey, kind: 'tickets', body: {
          contents: [{ parts: [filePart, { text: prompt + '\nSé compacto: sin espacios innecesarios y nombres cortos, para que el JSON entre completo.' }] }],
          generationConfig: geminiGenerationConfig(8192)
        } });
        if (!resp.ok) throw new Error(`No se pudo analizar el ticket (código ${resp.status}). Probá de nuevo en un rato.`);
        const data = await resp.json();
        if (data?.candidates?.[0]?.finishReason === 'MAX_TOKENS') {
          const err = new Error('La respuesta de la IA quedó cortada. Probá de nuevo; si es un ticket muy largo, subilo en dos fotos.');
          err.code = 'GEMINI_JSON_TRUNCATED'; throw err;
        }
        parsed = parseGeminiJsonText(geminiResponseText(data));
        break;
      } catch (err) {
        lastErr = err;
        if (err.code !== 'GEMINI_JSON_TRUNCATED') throw err;
      }
    }
    if (!parsed) throw lastErr;
    writeGeminiFileCache('ticket', fileHash, parsed);
  }
  if (parsed.isTicket === false) {
    throw new Error(`El archivo «${file.name}» no parece ser un ticket de compra válido.`);
  }
  const ticket = normalizeSupermarketTicket({
    store: parsed.store, date: parsed.date, total: parsed.total,
    items: parsed.items, source: 'ticket', createdAtMillis: Date.now()
  });
  if (!ticket) throw new Error(`No se pudieron leer productos en «${file.name}».`);
  return ticket;
}

function commitSupermarketTicket(ticket) {
  if (supermarketsReadOnly()) {
    throw new Error('Supermercados está en modo solo ver: no se guardó el ticket.');
  }
  supermarketsState = normalizeSupermarketsState({
    ...supermarketsState,
    tickets: [ticket, ...supermarketsState.tickets],
    deletedTickets: (supermarketsState.deletedTickets || [])
      .filter(d => d.id !== ticket.id),
    updatedAtMillis: Date.now()
  });
  saveSupermarketsState(true);
}

function openSupermarketTicketPreview(ticket) {
  const root = document.getElementById('modal-root');
  if (!root) { commitSupermarketTicket(ticket); renderSupermarketsTab(); return; }
  root.innerHTML = `
    <div class="modal-backdrop" id="super-preview-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:520px">
        <div class="modal-title">Ticket leído</div>
        <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:6px 0 10px">
          ${esc(ticket.store)}${ticket.date ? ` · ${esc(supermarketDateLabel(ticket.date))}` : ''} ·
          ${ticket.items.length} producto${ticket.items.length === 1 ? '' : 's'} ·
          total ${esc(supermarketEuro(ticket.total))}. Revisalo antes de guardarlo.</p>
        <div class="super-items-list">
          ${ticket.items.map(i => `
            <div class="super-item-row">
              <span>${esc(supermarketDisplayName(i.name))}${i.qty !== 1 ? ` × ${esc(String(i.qty).replace('.', ','))}` : ''}</span>
              <strong>${esc(supermarketEuro(i.unitPrice))}${supermarketUnitPriceHtml(supermarketDisplayName(i.name), i.unitPrice)}</strong>
            </div>`).join('')}
        </div>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="super-preview-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="super-preview-save" type="button">Guardar ticket</button>
        </div>
      </div>
    </div>`;
  document.getElementById('super-preview-cancel').onclick = () => closeModal();
  document.getElementById('super-preview-save').onclick = () => {
    try {
      commitSupermarketTicket(ticket);
      closeModal();
      renderSupermarketsTab();
      showToast('Ticket guardado');
    } catch (err) { showToast(err.message || 'No se pudo guardar el ticket.'); }
  };
}

async function handleSupermarketTicketFiles(fileList) {
  const files = [...(fileList || [])];
  if (!files.length || supermarketsUiState.busy) return;
  if (supermarketsReadOnly()) {
    showToast('Solo ver: esta sección compartida no se puede editar con tu acceso.');
    return;
  }
  const apiKey = (customization.geminiApiKey || '').trim();
  if (!apiKey) {
    showToast('Configurá tu clave gratuita de Google AI Studio en Ajustes (menú ⋮) para leer tickets, o cargalo a mano.');
    return;
  }
  supermarketsUiState.busy = true;
  renderSupermarketsTab();
  try {
    for (const file of files) {
      const ticket = await extractTicketFileWithGemini(file, apiKey);
      supermarketsUiState.busy = false;
      openSupermarketTicketPreview(ticket);
      return;
    }
  } catch (err) {
    showToast(err.message || 'No se pudo leer el ticket.');
  } finally {
    supermarketsUiState.busy = false;
    if (uiPrefs.activeTab === 'SUPERMERCADOS') renderSupermarketsTab();
  }
}

// Carga manual: una línea por producto «Nombre | cantidad | precio unidad»
// o simplemente «Nombre 1,25».
function parseSupermarketManualItems(text) {
  return String(text || '').split('\n').map(line => {
    const clean = line.trim();
    if (!clean) return null;
    const parts = clean.split('|').map(p => p.trim());
    if (parts.length >= 2) {
      const nums = parts.slice(1).map(p => Number(p.replace(',', '.')) || 0);
      const qty = parts.length >= 3 ? (nums[0] || 1) : 1;
      const unitPrice = parts.length >= 3 ? nums[1] : nums[0];
      return normalizeSupermarketItem({ name: parts[0], qty, unitPrice });
    }
    const m = clean.match(/^(.*?)\s+(\d+(?:[.,]\d+)?)\s*€?$/);
    if (!m) return null;
    return normalizeSupermarketItem({ name: m[1], qty: 1, unitPrice: Number(m[2].replace(',', '.')) });
  }).filter(Boolean);
}

function openSupermarketManualModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  root.innerHTML = `
    <div class="modal-backdrop" id="super-manual-backdrop">
      <div class="modal-card" role="dialog" aria-modal="true" style="max-width:520px">
        <div class="modal-title">Cargar compra a mano</div>
        <label class="super-field"><span>Supermercado</span>
          <input class="input" id="super-manual-store" type="text" placeholder="Ej. Mercadona" maxlength="60" /></label>
        <label class="super-field"><span>Fecha</span>
          <input class="input" id="super-manual-date" type="date" value="${todayIso}" /></label>
        <label class="super-field"><span>Productos, uno por línea</span>
          <textarea class="input" id="super-manual-items" rows="7"
            placeholder="Leche entera 1L | 2 | 0,95&#10;Pan de molde | 1,20"></textarea></label>
        <p style="font-size:0.8rem;color:var(--text-muted);line-height:1.45;margin:6px 0 0">
          Formato: nombre | cantidad | precio por unidad. La cantidad se puede omitir.</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" id="super-manual-cancel" type="button">Cancelar</button>
          <button class="btn btn-primary" id="super-manual-save" type="button">Guardar</button>
        </div>
      </div>
    </div>`;
  document.getElementById('super-manual-cancel').onclick = () => closeModal();
  document.getElementById('super-manual-save').onclick = () => {
    const items = parseSupermarketManualItems(document.getElementById('super-manual-items').value);
    if (!items.length) { showToast('Cargá al menos un producto con su precio.'); return; }
    const ticket = normalizeSupermarketTicket({
      store: document.getElementById('super-manual-store').value,
      date: document.getElementById('super-manual-date').value,
      items, source: 'manual', createdAtMillis: Date.now()
    });
    try {
      commitSupermarketTicket(ticket);
      closeModal();
      renderSupermarketsTab();
      showToast('Compra guardada');
    } catch (err) { showToast(err.message || 'No se pudo guardar.'); }
  };
}

/* v251: CSV de tickets (una fila por producto). */
function buildSupermarketsCsvText(tickets) {
  const rows = [['Fecha', 'Supermercado', 'Producto', 'Cantidad', 'Precio unidad', 'Precio por kg/L', 'Total ítem', 'Total ticket']];
  [...(Array.isArray(tickets) ? tickets : [])]
    .sort((a, b) => String(a?.date || '').localeCompare(String(b?.date || '')))
    .forEach(ticket => {
      (Array.isArray(ticket?.items) ? ticket.items : []).forEach(item => {
        rows.push([
          String(ticket?.date || ''),
          String(ticket?.store || ''),
          typeof supermarketDisplayName === 'function' ? supermarketDisplayName(item?.name || '') : String(item?.name || ''),
          csvAmount(item?.qty ?? 1),
          csvAmount(item?.unitPrice ?? 0),
          supermarketUnitPriceLabel(
            typeof supermarketDisplayName === 'function' ? supermarketDisplayName(item?.name || '') : String(item?.name || ''),
            item?.unitPrice ?? 0),
          csvAmount(item?.total ?? 0),
          csvAmount(ticket?.total ?? 0)
        ]);
      });
    });
  return buildCsvText(rows);
}

function renderSupermarketsTab() {
  const container = document.getElementById('tab-supermercados');
  if (!container) return;
  // Conservar qué secciones están plegadas antes de repintar: los
  // snapshots de la nube repintan la pestaña y, sin esto, todas las
  // secciones volvían a abrirse solas (plegar una «desplegaba» otra).
  container.querySelectorAll('[data-super-section]').forEach(el => {
    supermarketsUiState.sections[el.dataset.superSection] = el.open;
  });
  if (typeof summaryTabForUiTab === 'function' && summaryTabForUiTab('SUPERMERCADOS')) {
    container.innerHTML = renderHouseholdSummaryPanel(summaryTabForUiTab('SUPERMERCADOS'));
    return;
  }
  const readOnly = supermarketsReadOnly();
  const tickets = supermarketsState.tickets || [];
  const changes = supermarketPriceChanges(tickets);
  const increases = changes.filter(c => c.pct > 0);
  const decreases = changes.filter(c => c.pct < 0);
  const recommendations = supermarketRecommendations(tickets);
  const basket = supermarketBasketComparison(tickets);
  const monthly = supermarketMonthlySpend(tickets);
  const external = supermarketsState.external
    ? supermarketExternalSummary(supermarketsState.external) : null;
  const externalDate = supermarketsState.external?.checkedAtMillis
    ? new Date(supermarketsState.external.checkedAtMillis).toLocaleDateString('es-ES') : '';
  const query = supermarketsUiState.query.trim().toLowerCase();
  const visibleTickets = query
    ? tickets.filter(t => t.store.toLowerCase().includes(query)
        || t.items.some(i => i.name.toLowerCase().includes(query)
          || supermarketDisplayName(i.name).toLowerCase().includes(query)))
    : tickets;

  const section = (id, title, body) => `
    <details class="card super-section" data-super-section="${id}" ${supermarketsUiState.sections[id] === false ? '' : 'open'}>
      <summary class="super-section-head"><span>${esc(title)}</span><span aria-hidden="true">▾</span></summary>
      <div class="super-section-body">${body}</div>
    </details>`;

  const changeRow = c => `
    <div class="super-row">
      <div class="super-row-main">
        <strong>${esc(supermarketDisplayName(c.name))}</strong>
        <span>${esc(supermarketEuro(c.prev.unitPrice))} → ${esc(supermarketEuro(c.last.unitPrice))}${supermarketUnitPriceHtml(supermarketDisplayName(c.name), c.last.unitPrice)}
          · ${esc(c.last.store)}${c.last.date ? ` · ${esc(supermarketDateLabel(c.last.date))}` : ''}</span>
      </div>
      <span class="super-pct ${c.pct > 0 ? 'is-up' : 'is-down'}">${esc(supermarketPctLabel(c.pct))}</span>
    </div>`;

  const externalBody = external ? `
    <p class="super-note">Precios en línea consultados el ${esc(externalDate)} en otros
      supermercados, aunque no tengas tickets de ellos. Solo se compara el mismo producto
      exacto o casi idéntico, nunca variantes distintas. Pueden variar según la tienda y la zona.</p>
    ${external.compared ? `
      <div class="super-verdict">
        ${external.saving > 0
          ? `Cambiando estos ${external.compared} productos al precio más barato de cada uno
             ahorrarías <strong>${esc(supermarketEuro(external.saving))}</strong>
             (<strong>${esc(supermarketPctLabel(external.pct))}</strong>).`
          : `Con los precios encontrados no te conviene cambiar: no hay ahorro en conjunto.`}
        ${external.stores.length && external.stores[0].saving > 0
          ? `<span>En un solo supermercado, el mejor es <strong>${esc(external.stores[0].store)}</strong>:
             ${esc(supermarketEuro(external.stores[0].total))} frente a
             ${esc(supermarketEuro(external.stores[0].current))} en ${external.stores[0].count}
             productos (${esc(supermarketPctLabel(external.stores[0].pct))}).</span>` : ''}
      </div>` : ''}
    ${external.items.map(item => `
      <div class="super-row">
        <div class="super-row-main">
          <strong>${esc(item.name)}</strong>
          <span>Pagaste ${esc(supermarketEuro(item.currentPrice))}${supermarketUnitPriceHtml(item.name, item.currentPrice)} en ${esc(item.currentStore)}</span>
          ${item.alternatives.map(alt => `
            <span>${esc(alt.store)}: ${esc(supermarketEuro(alt.price))}${supermarketUnitPriceHtml(alt.productName || item.name, alt.price)}
              · ${alt.match === 'exacto' ? 'producto exacto' : 'casi el mismo producto'}
              ${alt.productName && supermarketProductKey(alt.productName) !== supermarketProductKey(item.name)
                ? `· ${esc(alt.productName)}` : ''}
              ${alt.url ? `· <a href="${esc(alt.url)}" target="_blank" rel="noopener noreferrer">ver fuente</a>` : ''}</span>`).join('')
            || '<span>Sin precio fiable en otros supermercados.</span>'}
          ${item.best ? `<span>${item.worthIt
            ? `Te conviene cambiarlo a ${esc(item.best.store)}: ahorrás ${esc(supermarketEuro(item.saving))}.`
            : 'No compensa cambiarlo por esta diferencia.'}</span>` : ''}
        </div>
        ${item.best ? `<span class="super-pct ${item.pct < 0 ? 'is-down' : 'is-up'}">${esc(supermarketPctLabel(item.pct))}</span>` : ''}
      </div>`).join('')}` : `
    <p class="super-note">Tocá «Comparar con otros supermercados» y busco los precios actuales
      en línea de los productos de tus tickets en otros supermercados, aunque no tengas
      tickets cargados de ellos, para decirte si te conviene cambiar.</p>`;

  container.innerHTML = `
    <div class="super-wrap">
      <div class="card">
        <div class="card-header"><span>Supermercados</span></div>
        <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:0 0 12px">
          Subí tus tickets de compra: todo se muestra en español, detecto aumentos en % de los
          productos que se repiten y comparo sus precios con otros supermercados.</p>
        ${readOnly ? '<p style="font-size:0.84rem;color:var(--text-muted);margin:0 0 12px">Solo ver: esta sección compartida no se puede editar con tu acceso.</p>' : ''}
        <div class="super-actions">
          <button class="btn btn-primary" id="btn-super-upload" type="button" ${readOnly || supermarketsUiState.busy ? 'disabled' : ''}>
            ${supermarketsUiState.busy ? 'Leyendo ticket…' : 'Subir ticket'}</button>
          <button class="btn btn-tonal" id="btn-super-manual" type="button" ${readOnly ? 'disabled' : ''}>Cargar a mano</button>
          ${tickets.length ? `
          <button class="btn btn-tonal" id="btn-super-compare" type="button" ${readOnly || supermarketsUiState.comparing ? 'disabled' : ''}>
            ${supermarketsUiState.comparing ? esc(supermarketsUiState.compareProgress || 'Comparando precios…') : 'Comparar con otros supermercados'}</button>
          <button class="btn btn-ghost" id="btn-super-translate" type="button" ${readOnly || supermarketsUiState.translating ? 'disabled' : ''}>
            ${supermarketsUiState.translating ? 'Traduciendo…' : 'Traducir productos al español'}</button>
          <button class="btn btn-ghost" id="btn-super-csv" type="button" title="Exportar tickets a CSV (Excel)">Exportar CSV</button>` : ''}
          <input type="file" id="super-ticket-input" accept="application/pdf,image/*" class="hidden" />
        </div>
        ${monthly ? `
          <div class="super-monthly">
            <span>Gasto en súper en ${esc(supermarketMonthLabel(monthly.lastMonth))}: <strong>${esc(supermarketEuro(monthly.lastTotal))}</strong></span>
            ${monthly.prevMonth ? `<span class="super-pct ${monthly.pct > 0 ? 'is-up' : 'is-down'}">${esc(supermarketPctLabel(monthly.pct))} frente a ${esc(supermarketMonthLabel(monthly.prevMonth))}</span>` : ''}
          </div>` : ''}
      </div>

      ${tickets.length ? section('externa',
        `Comparación con otros supermercados${external ? ` · ${external.compared} productos` : ''}`,
        externalBody) : ''}

      ${increases.length ? section('subieron', `Subieron de precio · ${increases.length}`,
        increases.map(changeRow).join('')) : ''}

      ${decreases.length ? section('bajaron', `Bajaron de precio · ${decreases.length}`,
        decreases.map(changeRow).join('')) : ''}

      ${recommendations.length ? section('recomendaciones',
        `Más baratos en otro súper de tus tickets · ${recommendations.length}`,
        recommendations.map(r => `
          <div class="super-row">
            <div class="super-row-main">
              <strong>${esc(supermarketDisplayName(r.name))}</strong>
              <span>En ${esc(r.best.store)} ${esc(supermarketEuro(r.best.unitPrice))}${supermarketUnitPriceHtml(supermarketDisplayName(r.name), r.best.unitPrice)}
                frente a ${esc(supermarketEuro(r.worst.unitPrice))} en ${esc(r.worst.store)}</span>
            </div>
            <span class="super-pct is-down">${esc(supermarketPctLabel(r.pct))}</span>
          </div>`).join('')) : ''}

      ${basket ? section('canasta', `Canasta comparable · ${basket.count} productos`,
        basket.totals.map((t, i) => `
          <div class="super-row">
            <div class="super-row-main"><strong>${esc(t.store)}</strong>
              ${i === 0 ? '<span>El más barato para esta canasta</span>' : ''}</div>
            <span class="super-basket-total">${esc(supermarketEuro(t.total))}
              ${i > 0 ? `<small>${esc(supermarketPctLabel(supermarketPctChange(basket.totals[0].total, t.total)))}</small>` : ''}</span>
          </div>`).join('')) : ''}

      ${section('tickets', `Tickets guardados · ${tickets.length}`, tickets.length ? `
          <input class="input" id="super-search" type="search" placeholder="Buscar producto o súper"
            value="${esc(supermarketsUiState.query)}" style="margin-bottom:10px" />
          ${visibleTickets.map(t => `
            <div class="super-ticket">
              <button type="button" class="super-ticket-head" data-super-toggle="${esc(t.id)}">
                <span><strong>${esc(t.store)}</strong>${t.date ? ` · ${esc(supermarketDateLabel(t.date))}` : ''}
                  <small>${t.items.length} producto${t.items.length === 1 ? '' : 's'}</small></span>
                <strong>${esc(supermarketEuro(t.total))}</strong>
              </button>
              ${supermarketsUiState.expandedTicketId === t.id ? `
                <div class="super-items-list">
                  ${t.items.map(i => `
                    <div class="super-item-row">
                      <span>${esc(supermarketDisplayName(i.name))}${i.qty !== 1 ? ` × ${esc(String(i.qty).replace('.', ','))}` : ''}</span>
                      <strong>${esc(supermarketEuro(i.unitPrice))}${supermarketUnitPriceHtml(supermarketDisplayName(i.name), i.unitPrice)}</strong>
                    </div>`).join('')}
                </div>
                ${readOnly ? '' : `<button type="button" class="btn btn-ghost super-delete" data-super-delete="${esc(t.id)}">Borrar ticket</button>`}
              ` : ''}
            </div>`).join('') || '<p style="font-size:0.86rem;color:var(--text-muted);margin:0">Ningún ticket coincide con la búsqueda.</p>'}
        ` : '<p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:0">Todavía no hay tickets. Subí el primero y, al repetir productos en el siguiente, acá vas a ver los aumentos en %.</p>')}
    </div>`;

  const uploadBtn = document.getElementById('btn-super-upload');
  const fileInput = document.getElementById('super-ticket-input');
  if (uploadBtn && fileInput) {
    uploadBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => { handleSupermarketTicketFiles(fileInput.files); fileInput.value = ''; };
  }
  const manualBtn = document.getElementById('btn-super-manual');
  if (manualBtn) manualBtn.onclick = () => openSupermarketManualModal();
  const compareBtn = document.getElementById('btn-super-compare');
  if (compareBtn) compareBtn.onclick = () => compareSupermarketsExternal();
  const translateBtn = document.getElementById('btn-super-translate');
  if (translateBtn) translateBtn.onclick = () => translateSupermarketProducts();
  const superCsvBtn = document.getElementById('btn-super-csv');
  if (superCsvBtn) superCsvBtn.onclick = () => {
    downloadCsvText(`supermercados_${new Date().toISOString().slice(0, 10)}.csv`,
      buildSupermarketsCsvText(supermarketsState.tickets || []));
    showToast('Tickets exportados a CSV');
  };
  const search = document.getElementById('super-search');
  if (search) {
    search.oninput = () => {
      supermarketsUiState.query = search.value;
      const pos = search.selectionStart;
      renderSupermarketsTab();
      const next = document.getElementById('super-search');
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch (_) {} }
    };
  }
  container.querySelectorAll('[data-super-section]').forEach(el => {
    el.ontoggle = () => { supermarketsUiState.sections[el.dataset.superSection] = el.open; };
  });
  container.querySelectorAll('[data-super-toggle]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.superToggle;
      supermarketsUiState.expandedTicketId = supermarketsUiState.expandedTicketId === id ? '' : id;
      renderSupermarketsTab();
    };
  });
  container.querySelectorAll('[data-super-delete]').forEach(btn => {
    btn.onclick = () => {
      if (supermarketsReadOnly()) return;
      const removedTicket = (supermarketsState.tickets || [])
        .find(t => t.id === btn.dataset.superDelete);
      supermarketsState = normalizeSupermarketsState({
        ...supermarketsState,
        tickets: supermarketsState.tickets.filter(t => t.id !== btn.dataset.superDelete),
        deletedTickets: [
          { id: btn.dataset.superDelete, deletedAtMillis: Date.now() },
          ...(supermarketsState.deletedTickets || [])
        ],
        updatedAtMillis: Date.now()
      });
      saveSupermarketsState(true);
      renderSupermarketsTab();
      showUndoToast('Ticket borrado', () => {
        if (supermarketsReadOnly()) return;
        // v298: restaurar solo ese ticket sobre el estado actual,
        // sin pisar altas/borrados que hayan llegado después.
        if (!removedTicket) return;
        supermarketsState = normalizeSupermarketsState({
          ...supermarketsState,
          tickets: [removedTicket, ...supermarketsState.tickets],
          deletedTickets: (supermarketsState.deletedTickets || [])
            .filter(d => d.id !== removedTicket.id),
          updatedAtMillis: Date.now()
        });
        saveSupermarketsState(true);
        renderSupermarketsTab();
        showToast('Ticket restaurado');
      });
    };
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeSupermarketsState, mergeSupermarketsStates,
    supermarketProductKey, supermarketPctChange,
    supermarketPriceChanges, supermarketRecommendations,
    supermarketBasketComparison, supermarketMonthlySpend,
    supermarketExternalCandidates, supermarketExternalSummary,
    parseSupermarketManualItems, buildSupermarketsCsvText,
    supermarketUnitPriceInfo, supermarketUnitPriceLabel
  };
}
