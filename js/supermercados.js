// =========================================================
// TAB: SUPERMERCADOS (v233)
// Tickets de compra (foto/PDF con Gemini o carga manual),
// aumentos en % de productos repetidos y comparación de
// precios entre supermercados con recomendación del más barato.
// El archivo del ticket nunca se guarda: solo viaja a Gemini
// para leerlo (igual que las nóminas). Lo que se guarda y
// sincroniza es el ticket ya leído: súper, fecha e ítems.
// =========================================================
let supermarketsState = { tickets: [] };
const supermarketsUiState = { expandedTicketId: '', query: '', busy: false };

function defaultSupermarketsState() { return { tickets: [] }; }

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

function normalizeSupermarketsState(raw) {
  const tickets = (raw && Array.isArray(raw.tickets) ? raw.tickets : [])
    .map(normalizeSupermarketTicket).filter(Boolean).slice(0, 120);
  tickets.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))
    || (b.createdAtMillis - a.createdAtMillis));
  return { tickets };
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

async function extractTicketFileWithGemini(file, apiKey) {
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`El archivo «${file.name}» supera el límite de 15 MB.`);
  }
  const base64 = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = () => rej(new Error(`No se pudo leer «${file.name}».`));
    r.readAsDataURL(file);
  });
  const mimeType = file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
  const prompt = `Analiza este ticket de compra de supermercado.
Devuelve EXCLUSIVAMENTE un objeto JSON válido con estos campos exactos:
- isTicket (boolean)
- store (string, nombre del supermercado)
- date (string, fecha de la compra en formato YYYY-MM-DD, "" si no se ve)
- total (number, importe total pagado en €)
- items (array con TODOS los productos del ticket, sin omitir ninguno). Cada elemento:
  { "name": string (nombre del producto tal como figura), "qty": number (cantidad, 1 si no figura; para peso usa los kg), "unitPrice": number (precio por unidad en €), "total": number (importe de la línea en €) }
No incluyas líneas de IVA, subtotales, descuentos generales ni el total como producto.`;
  const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ inlineData: { mimeType, data: base64 } }, { text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });
  if (!resp.ok) {
    const errData = await resp.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `Error HTTP ${resp.status} al analizar con Gemini.`);
  }
  const data = await resp.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(rawText);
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
    tickets: [ticket, ...supermarketsState.tickets]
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
          ${esc(ticket.store)}${ticket.date ? ` · ${esc(ticket.date)}` : ''} ·
          ${ticket.items.length} producto${ticket.items.length === 1 ? '' : 's'} ·
          total ${esc(supermarketEuro(ticket.total))}. Revisalo antes de guardarlo.</p>
        <div class="super-items-list">
          ${ticket.items.map(i => `
            <div class="super-item-row">
              <span>${esc(i.name)}${i.qty !== 1 ? ` × ${esc(String(i.qty).replace('.', ','))}` : ''}</span>
              <strong>${esc(supermarketEuro(i.unitPrice))}</strong>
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
    showToast('Configura tu API Key gratuita de Google AI Studio en Ajustes (menú ⋮) para leer tickets, o cargalo a mano.');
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

function renderSupermarketsTab() {
  const container = document.getElementById('tab-supermercados');
  if (!container) return;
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
  const query = supermarketsUiState.query.trim().toLowerCase();
  const visibleTickets = query
    ? tickets.filter(t => t.store.toLowerCase().includes(query)
        || t.items.some(i => i.name.toLowerCase().includes(query)))
    : tickets;

  const changeRow = c => `
    <div class="super-row">
      <div class="super-row-main">
        <strong>${esc(c.name)}</strong>
        <span>${esc(supermarketEuro(c.prev.unitPrice))} → ${esc(supermarketEuro(c.last.unitPrice))}
          · ${esc(c.last.store)}${c.last.date ? ` · ${esc(c.last.date)}` : ''}</span>
      </div>
      <span class="super-pct ${c.pct > 0 ? 'is-up' : 'is-down'}">${esc(supermarketPctLabel(c.pct))}</span>
    </div>`;

  container.innerHTML = `
    <div class="super-wrap">
      <div class="card">
        <div class="card-header"><span>Supermercados</span></div>
        <p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:0 0 12px">
          Subí tus tickets de compra: detecto aumentos en % de los productos que se
          repiten y te recomiendo en qué súper sale más barato cada uno.</p>
        ${readOnly ? '<p style="font-size:0.84rem;color:var(--text-muted);margin:0 0 12px">Solo ver: esta sección compartida no se puede editar con tu acceso.</p>' : ''}
        <div class="super-actions">
          <button class="btn btn-primary" id="btn-super-upload" type="button" ${readOnly || supermarketsUiState.busy ? 'disabled' : ''}>
            ${supermarketsUiState.busy ? 'Leyendo ticket…' : 'Subir ticket'}</button>
          <button class="btn btn-tonal" id="btn-super-manual" type="button" ${readOnly ? 'disabled' : ''}>Cargar a mano</button>
          <input type="file" id="super-ticket-input" accept="application/pdf,image/*" class="hidden" />
        </div>
        ${monthly ? `
          <div class="super-monthly">
            <span>Gasto en súper ${esc(monthly.lastMonth)}: <strong>${esc(supermarketEuro(monthly.lastTotal))}</strong></span>
            ${monthly.prevMonth ? `<span class="super-pct ${monthly.pct > 0 ? 'is-up' : 'is-down'}">${esc(supermarketPctLabel(monthly.pct))} vs ${esc(monthly.prevMonth)}</span>` : ''}
          </div>` : ''}
      </div>

      ${increases.length ? `
      <div class="card">
        <div class="card-header"><span>Subieron de precio</span></div>
        ${increases.map(changeRow).join('')}
      </div>` : ''}

      ${decreases.length ? `
      <div class="card">
        <div class="card-header"><span>Bajaron de precio</span></div>
        ${decreases.map(changeRow).join('')}
      </div>` : ''}

      ${recommendations.length ? `
      <div class="card">
        <div class="card-header"><span>Te conviene buscarlos en otro súper</span></div>
        ${recommendations.map(r => `
          <div class="super-row">
            <div class="super-row-main">
              <strong>${esc(r.name)}</strong>
              <span>En ${esc(r.best.store)} ${esc(supermarketEuro(r.best.unitPrice))}
                vs ${esc(supermarketEuro(r.worst.unitPrice))} en ${esc(r.worst.store)}</span>
            </div>
            <span class="super-pct is-down">${esc(supermarketPctLabel(r.pct))}</span>
          </div>`).join('')}
      </div>` : ''}

      ${basket ? `
      <div class="card">
        <div class="card-header"><span>Canasta comparable · ${basket.count} productos</span></div>
        ${basket.totals.map((t, i) => `
          <div class="super-row">
            <div class="super-row-main"><strong>${esc(t.store)}</strong>
              ${i === 0 ? '<span>El más barato para esta canasta</span>' : ''}</div>
            <span class="super-basket-total">${esc(supermarketEuro(t.total))}
              ${i > 0 ? `<small>${esc(supermarketPctLabel(supermarketPctChange(basket.totals[0].total, t.total)))}</small>` : ''}</span>
          </div>`).join('')}
      </div>` : ''}

      <div class="card">
        <div class="card-header"><span>Tickets guardados · ${tickets.length}</span></div>
        ${tickets.length ? `
          <input class="input" id="super-search" type="search" placeholder="Buscar producto o súper"
            value="${esc(supermarketsUiState.query)}" style="margin-bottom:10px" />
          ${visibleTickets.map(t => `
            <div class="super-ticket">
              <button type="button" class="super-ticket-head" data-super-toggle="${esc(t.id)}">
                <span><strong>${esc(t.store)}</strong>${t.date ? ` · ${esc(t.date)}` : ''}
                  <small>${t.items.length} producto${t.items.length === 1 ? '' : 's'}</small></span>
                <strong>${esc(supermarketEuro(t.total))}</strong>
              </button>
              ${supermarketsUiState.expandedTicketId === t.id ? `
                <div class="super-items-list">
                  ${t.items.map(i => `
                    <div class="super-item-row">
                      <span>${esc(i.name)}${i.qty !== 1 ? ` × ${esc(String(i.qty).replace('.', ','))}` : ''}</span>
                      <strong>${esc(supermarketEuro(i.unitPrice))}</strong>
                    </div>`).join('')}
                </div>
                ${readOnly ? '' : `<button type="button" class="btn btn-ghost super-delete" data-super-delete="${esc(t.id)}">Borrar ticket</button>`}
              ` : ''}
            </div>`).join('') || '<p style="font-size:0.86rem;color:var(--text-muted);margin:0">Ningún ticket coincide con la búsqueda.</p>'}
        ` : '<p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:0">Todavía no hay tickets. Subí el primero y, al repetir productos en el siguiente, acá vas a ver los aumentos en %.</p>'}
      </div>
    </div>`;

  const uploadBtn = document.getElementById('btn-super-upload');
  const fileInput = document.getElementById('super-ticket-input');
  if (uploadBtn && fileInput) {
    uploadBtn.onclick = () => fileInput.click();
    fileInput.onchange = () => { handleSupermarketTicketFiles(fileInput.files); fileInput.value = ''; };
  }
  const manualBtn = document.getElementById('btn-super-manual');
  if (manualBtn) manualBtn.onclick = () => openSupermarketManualModal();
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
      supermarketsState = normalizeSupermarketsState({
        tickets: supermarketsState.tickets.filter(t => t.id !== btn.dataset.superDelete)
      });
      saveSupermarketsState(true);
      renderSupermarketsTab();
      showToast('Ticket borrado');
    };
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeSupermarketsState, supermarketProductKey, supermarketPctChange,
    supermarketPriceChanges, supermarketRecommendations,
    supermarketBasketComparison, supermarketMonthlySpend,
    parseSupermarketManualItems
  };
}
