// =========================================================
// TAB 7: CALENDARIO (DIAS, COLORES, ETIQUETAS Y NOTAS)
// =========================================================
const CALENDAR_MONTH_NAMES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];
const CALENDAR_WEEKDAY_HEADERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const CALENDAR_TAG_EMOJI_SUGGESTIONS = ['💼', '🏖️', '🎉', '🛋️', '🩺', '⚡', '🏠', '🎓', '✈️', '💶', '🚗', '⭐'];

/* Lote C: solo-ver de Calendario. Mirar sí (hoy, mes, filtros, stats,
   inspeccionar día); editar no, también desde modales y atajos. */
function calendarReadOnly() {
  return typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly('calendar');
}
function guardCalendarEdit(what = 'editar el calendario') {
  if (!calendarReadOnly()) return false;
  showToast(`Solo ver: no puedes ${what} con tu acceso.`);
  return true;
}
function getCalendarTagMap() {
  const map = new Map();
  (calendarState.tags || []).forEach(t => map.set(t.id, t));
  return map;
}

function getCalendarToolIconSvg(kind, size = 14, color = 'currentColor') {
  const paths = {
    briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/><path d="M2 13h20"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    holiday: '<path d="M12 3v3M12 18v3M4.93 4.93l2.12 2.12M16.95 16.95l2.12 2.12M3 12h3M18 12h3M4.93 19.07l2.12-2.12M16.95 7.05l2.12-2.12"/><circle cx="12" cy="12" r="3.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    rest: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><path d="M6 2v3M10 2v3M14 2v3"/>',
    medical: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 10v10h14V10"/>',
    school: '<path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
    plane: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
    euro: '<path d="M17 7.5A6.5 6.5 0 0 0 6.5 12 6.5 6.5 0 0 0 17 16.5"/><path d="M4 10h9M4 14h9"/>',
    car: '<path d="M5 17h14v-5l-2-5H7l-2 5v5Z"/><circle cx="7.5" cy="17" r="1.5"/><circle cx="16.5" cy="17" r="1.5"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
    check: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m9 12 2 2 4-4"/>',
    erase: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4L15 3a1 1 0 0 1 1.4 0l4.9 4.9a1 1 0 0 1 0 1.4L11 20H7Z"/><path d="M22 21H7"/>',
    tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z"/><line x1="7" y1="7" x2="7.01" y2="7"/>'
  };
  const body = paths[kind] || paths.tag;
  const safeColor = String(color || 'currentColor');
  return `<svg class="cal-tag-svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${esc(safeColor)}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

function resolveCalendarTagIconKind(tag) {
  if (!tag) return 'tag';
  const id = String(tag.id || '').toLowerCase();
  const name = String(tag.name || '').toLowerCase();
  const em = String(tag.emoji || '').trim();
  if (id === 'tag_worked' || /trabaj|turno|jornad/.test(name)) return 'briefcase';
  if (/nocturn|noche/.test(name) || /🌙|🌜|🌛|🌃/.test(em)) return 'moon';
  if (id === 'tag_holiday' || /festiv|feriad/.test(name)) return 'holiday';
  if (id === 'tag_vacation' || /vacac/.test(name)) return 'sun';
  if (id === 'tag_off' || /libre|descans/.test(name)) return 'rest';
  if (id === 'tag_medical' || /medic|médic|baja|salud/.test(name)) return 'medical';
  if (id === 'tag_overtime' || /extra/.test(name)) return 'bolt';
  const emMap = {
    '💼': 'briefcase', '🏖️': 'sun', '🎉': 'holiday', '🛋️': 'rest', '🩺': 'medical',
    '⚡': 'bolt', '🏠': 'home', '🎓': 'school', '✈️': 'plane', '💶': 'euro', '🚗': 'car', '⭐': 'star'
  };
  if (emMap[em]) return emMap[em];
  return 'tag';
}

function getCalendarTagIconSvg(tag, size = 14, colorOverride = null) {
  const kind = resolveCalendarTagIconKind(tag);
  const tint = colorOverride || tag?.color || 'var(--primary)';
  return getCalendarToolIconSvg(kind, size, tint);
}

const CALENDAR_HOURS_PER_DAY = 7.75;

function normalizeDateRange(startRaw, endRaw) {
  const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim()) ? String(s).trim() : '';
  let start = validIso(startRaw);
  let end = validIso(endRaw);
  if (start && end && start > end) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  return { start, end, active: Boolean(start || end) };
}

function isIsoInRange(iso, range) {
  if (!range || !range.active) return true;
  if (range.start && iso < range.start) return false;
  if (range.end && iso > range.end) return false;
  return true;
}

function formatShortIsoSpanish(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return iso || '';
  const mShort = (CALENDAR_MONTH_NAMES[parts[1] - 1] || '').slice(0, 3);
  return `${parts[2]} ${mShort} ${parts[0]}`;
}

function formatDateRangeLabel(range) {
  if (!range || !range.active) return 'Histórico completo';
  if (range.start && range.end) {
    if (range.start === range.end) return formatShortIsoSpanish(range.start);
    return `${formatShortIsoSpanish(range.start)} – ${formatShortIsoSpanish(range.end)}`;
  }
  if (range.start) return `Desde ${formatShortIsoSpanish(range.start)}`;
  return `Hasta ${formatShortIsoSpanish(range.end)}`;
}

function formatHoursSpanish(hoursVal) {
  const num = Number(hoursVal) || 0;
  const formatted = Number.isInteger(num)
    ? String(num)
    : num.toFixed(2).replace('.', ',');
  return `${formatted} h`;
}

function getWorkedAndHolidayTagIds(tags = calendarState.tags || []) {
  const workedIds = new Set();
  const holidayIds = new Set();
  const nightIds = new Set();
  tags.forEach(t => {
    if (!t || !t.id) return;
    const n = String(t.name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (t.id === 'tag_worked' || n === 'trabajado' || n === 'trabajada' || n === 'trabajados' || n === 'trabajo') workedIds.add(t.id);
    if (t.id === 'tag_holiday' || n === 'festivo' || n === 'festiva' || n === 'festivos') holidayIds.add(t.id);
    if (t.id === 'tag_night' || n.includes('nocturn') || n === 'noche' || n === 'turno noche') nightIds.add(t.id);
  });
  return { workedIds, holidayIds, nightIds };
}

function computeCalendarDayHeatmapLevel(dayObj, dayTags, dow) {
  if (!dayObj || !Array.isArray(dayTags) || dayTags.length === 0) return 0;
  let score = 0;
  let hasWorked = false;
  dayTags.forEach(t => {
    if (!t) return;
    const n = String(t.name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (t.id === 'tag_worked' || n === 'trabajado' || n === 'trabajada' || n === 'trabajados' || n === 'trabajo') hasWorked = true;
    if (n.includes('nocturn') || n.includes('noche')) score += 2;
    else if (t.id === 'tag_holiday' || n.includes('festiv')) score += 2;
    else if (n.includes('doming')) score += 1;
    else if (t.id === 'tag_overtime' || n.includes('extra') || n.includes('plus') || n.includes('complement')) score += 1;
  });
  // Sunday in Monday-first calendar (dow === 6) adds complement intensity when worked/tagged
  if (dow === 6 && (hasWorked || score > 0)) score += 1;
  if (score <= 0) return 0;
  if (score === 1) return 1;
  if (score === 2) return 2;
  return 3;
}

function getMonthPresetBounds(year, monthIdx) {
  const lastDay = new Date(year, monthIdx + 1, 0).getDate();
  return {
    start: formatIsoDateLocal(year, monthIdx, 1),
    end: formatIsoDateLocal(year, monthIdx, lastDay)
  };
}

function computeHoursBucket(daysEntries, workedIds, holidayIds, range, nightIds = new Set()) {
  let workedDays = 0;
  let holidayDays = 0;
  let bothDays = 0;
  let countableDays = 0;
  let nightDays = 0;
  let nocturnidadDays = 0;
  daysEntries.forEach(([iso, day]) => {
    if (!day || typeof day !== 'object' || !isIsoInRange(iso, range)) return;
    const tagIds = Array.isArray(day.tagIds) ? day.tagIds : [];
    const isWorked = tagIds.some(id => workedIds.has(id));
    const isHoliday = tagIds.some(id => holidayIds.has(id));
    const isNight = tagIds.some(id => nightIds.has(id));
    if (isWorked) workedDays++;
    if (isHoliday) holidayDays++;
    if (isNight) nightDays++;
    if (isWorked && isHoliday) bothDays++;
    if (isWorked || isHoliday) countableDays++;
    // v219: Nocturnidad de Sueldo = días Trabajado, Festivo o con
    // etiqueta Nocturnidad (unión, cada día cuenta una sola vez).
    if (isWorked || isHoliday || isNight) nocturnidadDays++;
  });
  return {
    workedDays,
    holidayDays,
    bothDays,
    countableDays,
    nightDays,
    nocturnidadDays,
    hours: Math.round(countableDays * CALENDAR_HOURS_PER_DAY * 100) / 100
  };
}

function computeCalendarStats(year, monthIdx, rangeStart = '', rangeEnd = '', hoursRangeStart = '', hoursRangeEnd = '') {
  const monthPrefix = `${String(year).padStart(4, '0')}-${String(monthIdx + 1).padStart(2, '0')}-`;
  const yearPrefix = `${String(year).padStart(4, '0')}-`;
  const tagRange = normalizeDateRange(rangeStart, rangeEnd);
  const hoursRange = normalizeDateRange(hoursRangeStart, hoursRangeEnd);
  const { workedIds, holidayIds } = getWorkedAndHolidayTagIds(calendarState.tags || []);

  const monthCounts = new Map();
  const yearCounts = new Map();
  const totalCounts = new Map();
  const rangeCounts = new Map();
  let totalMarkedMonth = 0;
  let totalMarkedYear = 0;
  let totalMarkedAll = 0;
  let totalMarkedRange = 0;
  let totalEntriesAll = 0;
  let totalNotesMonth = 0;

  const daysEntries = Object.entries(calendarState.days || {});
  daysEntries.forEach(([iso, day]) => {
    if (!day || typeof day !== 'object') return;
    const tagIds = Array.isArray(day.tagIds) ? day.tagIds : [];
    const hasMark = tagIds.length > 0 || Boolean(day.color);
    const hasAny = hasMark || Boolean(day.note);
    if (hasAny) totalEntriesAll++;
    if (hasMark) totalMarkedAll++;
    tagIds.forEach(tid => {
      totalCounts.set(tid, (totalCounts.get(tid) || 0) + 1);
    });

    if (isIsoInRange(iso, tagRange)) {
      if (hasMark) totalMarkedRange++;
      tagIds.forEach(tid => {
        rangeCounts.set(tid, (rangeCounts.get(tid) || 0) + 1);
      });
    }

    const inYear = iso.startsWith(yearPrefix);
    const inMonth = iso.startsWith(monthPrefix);
    if (!inYear) return;
    if (hasMark) totalMarkedYear++;
    if (inMonth) {
      if (hasMark) totalMarkedMonth++;
      if (day.note) totalNotesMonth++;
    }
    tagIds.forEach(tid => {
      yearCounts.set(tid, (yearCounts.get(tid) || 0) + 1);
      if (inMonth) monthCounts.set(tid, (monthCounts.get(tid) || 0) + 1);
    });
  });

  const hoursAll = computeHoursBucket(daysEntries, workedIds, holidayIds, { active: false, start: '', end: '' });
  const hoursFiltered = computeHoursBucket(daysEntries, workedIds, holidayIds, hoursRange);

  return {
    monthPrefix,
    yearPrefix,
    tagRange,
    hoursRange,
    monthCounts,
    yearCounts,
    totalCounts,
    rangeCounts,
    totalMarkedMonth,
    totalMarkedYear,
    totalMarkedAll,
    totalMarkedRange,
    totalEntriesAll,
    totalNotesMonth,
    hoursAll,
    hoursFiltered
  };
}

/* v253: deshacer de Calendario con instantánea previa del estado. */
function showCalendarUndoToast(message, before) {
  showUndoToast(message, () => {
    if (typeof guardCalendarEdit === 'function' && guardCalendarEdit('deshacer cambios del calendario')) return;
    calendarState = normalizeCalendarState(clone(before));
    saveCalendarState(true);
    renderCalendarTab();
    showToast('Cambio del calendario deshecho');
  });
}

function applyTagToSelectedCalendarDays(action) {
  if (guardCalendarEdit('asignar etiquetas')) return;
  const dates = Array.from(new Set(calendarUiState.selectedDates || [])).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (dates.length === 0) {
    showToast('Selecciona al menos un día primero');
    return;
  }
  const tagsMap = getCalendarTagMap();
  const validIds = new Set(tagsMap.keys());

  if (action === 'CLEAR') {
    const beforeClear = clone(calendarState);
    let removed = 0;
    dates.forEach(iso => {
      if (calendarState.days[iso]) {
        delete calendarState.days[iso];
        removed++;
      }
    });
    calendarUiState.selectedDates = [];
    if (removed > 0) saveCalendarState(true);
    renderCalendarTab();
    if (removed > 0) showCalendarUndoToast(`Marcas borradas en ${removed} día${removed === 1 ? '' : 's'}`, beforeClear);
    else showToast('Los días seleccionados no tenían marcas');
    return;
  }

  const tagId = calendarUiState.multiTagId;
  if (!tagId || !tagsMap.has(tagId)) {
    showToast('Elige una etiqueta primero');
    return;
  }
  const tagName = tagsMap.get(tagId).name;
  const beforeTagChange = clone(calendarState);
  let changed = 0;

  dates.forEach(iso => {
    const cur = calendarState.days[iso] ? clone(calendarState.days[iso]) : { tagIds: [] };
    if (!Array.isArray(cur.tagIds)) cur.tagIds = [];
    const idx = cur.tagIds.indexOf(tagId);
    if (action === 'ADD') {
      if (idx < 0) {
        cur.tagIds.push(tagId);
        changed++;
      }
    } else if (action === 'REMOVE') {
      if (idx >= 0) {
        cur.tagIds.splice(idx, 1);
        changed++;
      }
    }
    const norm = normalizeCalendarDay(cur, validIds);
    if (norm) calendarState.days[iso] = norm;
    else delete calendarState.days[iso];
  });

  calendarUiState.selectedDates = [];
  if (changed > 0) saveCalendarState(true);
  renderCalendarTab();
  if (action === 'ADD') {
    showToast(`Etiqueta «${tagName}» asignada a ${dates.length} día${dates.length === 1 ? '' : 's'}`);
  } else if (changed > 0) {
    showCalendarUndoToast(`Etiqueta «${tagName}» quitada de ${changed} día${changed === 1 ? '' : 's'}`, beforeTagChange);
  } else {
    showToast(`Etiqueta «${tagName}» quitada de 0 días`);
  }
}

function formatSpanishLongDate(isoDate) {
  const parts = String(isoDate || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  try {
    return dt.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch (_) {
    return `${parts[2]} de ${CALENDAR_MONTH_NAMES[parts[1] - 1] || ''} de ${parts[0]}`;
  }
}

function handleCalendarDayTap(isoDate) {
  if (calendarReadOnly()) {
    // Mirar el día: inspeccionar sin pintar/borrar/seleccionar.
    calendarUiState.inspectedDate = isoDate;
    renderCalendarTab();
    return;
  }
  const mode = calendarUiState.brushMode || 'EDIT';

  if (mode === 'MULTI') {
    const list = Array.isArray(calendarUiState.selectedDates) ? calendarUiState.selectedDates : [];
    const idx = list.indexOf(isoDate);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(isoDate);
    calendarUiState.selectedDates = list;
    renderCalendarTab();
    return;
  }

  calendarUiState.inspectedDate = isoDate;
  renderCalendarTab();
}

function openCalendarMonthPickerModal() {
  const root = document.getElementById('modal-root');
  let tempYear = calendarUiState.year;

  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="cal-month-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:380px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div class="modal-title">Ir a mes y año</div>
            <button class="icon-btn" id="cal-mp-close" type="button" aria-label="Cerrar">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;background:var(--bg-subtle);border:1px solid var(--border);border-radius:var(--radius-md);padding:0.35rem 0.5rem">
            <button class="icon-btn" id="cal-mp-prev-y" type="button" aria-label="Año anterior">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
            </button>
            <strong class="tabular" style="font-size:1.05rem">${tempYear}</strong>
            <button class="icon-btn" id="cal-mp-next-y" type="button" aria-label="Año siguiente">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
            </button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0.45rem">
            ${CALENDAR_MONTH_NAMES.map((mName, mIdx) => {
              const active = tempYear === calendarUiState.year && mIdx === calendarUiState.month;
              return `<button type="button" class="choice-pill ${active ? 'selected' : ''}" data-cal-pick-m="${mIdx}" style="text-transform:capitalize;min-height:44px;justify-content:center">${esc(mName.slice(0, 3))}</button>`;
            }).join('')}
          </div>
        </div>
      </div>
    `;
    document.getElementById('cal-mp-close').onclick = closeModal;
    document.getElementById('cal-month-backdrop').onclick = e => { if (e.target.id === 'cal-month-backdrop') closeModal(); };
    document.getElementById('cal-mp-prev-y').onclick = () => { tempYear = Math.max(1970, tempYear - 1); draw(); };
    document.getElementById('cal-mp-next-y').onclick = () => { tempYear = Math.min(2100, tempYear + 1); draw(); };
    root.querySelectorAll('[data-cal-pick-m]').forEach(btn => {
      btn.onclick = () => {
        calendarUiState.year = tempYear;
        calendarUiState.month = Number(btn.dataset.calPickM);
        closeModal();
        renderCalendarTab();
      };
    });
  }

  draw();
}

function openCalendarDayModal(isoDate) {
  if (guardCalendarEdit('editar días')) return;
  ensureCalendarSemanticTags();
  const root = document.getElementById('modal-root');
  const tags = calendarState.tags || [];
  const existing = calendarState.days[isoDate] || { tagIds: [], color: '', note: '' };
  let selectedTagIds = Array.isArray(existing.tagIds) ? existing.tagIds.slice() : [];
  let customColor = existing.color || '';
  let noteText = existing.note || '';

  function draw() {
    const validColors = COMPACT_COLOR_SWATCHES.filter(c => c.hex !== '#FFFFFF');
    root.innerHTML = `
      <div class="modal-backdrop" id="cal-day-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:460px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
            <div>
              <div class="modal-title" style="text-transform:capitalize">${esc(formatSpanishLongDate(isoDate))}</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">Asigna etiquetas, color propio o nota para este día</div>
            </div>
            <button class="icon-btn" id="cal-day-close" type="button" aria-label="Cerrar">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>

          <div class="field-group">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <span class="field-label" style="color:var(--text-main);font-size:0.84rem">Etiquetas del día</span>
              <button type="button" class="btn-ghost" id="cal-day-manage-tags" style="border:none;background:transparent;color:var(--primary);font-size:0.75rem;font-weight:700;cursor:pointer;padding:2px 4px">Gestionar etiquetas</button>
            </div>
            ${tags.length === 0 ? `
              <div style="font-size:0.8rem;color:var(--text-muted)">No tienes etiquetas creadas todavía. Pulsa «Gestionar etiquetas» para crear una.</div>
            ` : `
              <div class="cal-tag-chip-row">
                ${tags.map(t => {
                  const isSel = selectedTagIds.includes(t.id);
                  return `
                    <button type="button"
                      class="cal-day-tag-toggle ${isSel ? 'selected' : ''}"
                      data-cal-day-tag="${esc(t.id)}"
                      style="--tag-color:${esc(t.color)}">
                      ${getCalendarTagIconSvg(t, 14, t.color)}
                      <span>${esc(t.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            `}
          </div>

          <div class="field-group">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <span class="field-label" style="color:var(--text-main);font-size:0.84rem">Color propio del día</span>
              ${customColor ? `<button type="button" class="btn-ghost" id="cal-day-clear-color" style="border:none;background:transparent;color:var(--primary);font-size:0.75rem;font-weight:700;cursor:pointer;padding:2px 4px">Usar color de etiqueta</button>` : ''}
            </div>
            <div class="color-dots-compact">
              ${validColors.map(c => {
                const sel = customColor.toUpperCase() === c.hex.toUpperCase();
                return `<button type="button" class="color-dot ${sel ? 'selected' : ''}" title="${esc(c.name)}" style="background:${c.hex};color:${isColorLight(c.hex) ? '#0F172A' : '#FFF'}" data-cal-day-color="${c.hex}">
                  ${sel ? '<svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>' : ''}
                </button>`;
              }).join('')}
              <label class="color-wheel-label" title="Elegir cualquier color">
                <input type="color" id="cal-day-color-wheel" value="${customColor || '#4F46E5'}" aria-label="Selector libre de color del día" />
              </label>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="cal-day-note-input" style="color:var(--text-main);font-size:0.84rem">Nota opcional</label>
            <textarea class="input" id="cal-day-note-input" rows="2" maxlength="280" placeholder="Ej. Turno de noche, festivo local, 2 h extra...">${esc(noteText)}</textarea>
          </div>

          <div class="field-group">
            <button class="btn btn-tonal" id="cal-day-multi" type="button" style="width:100%">Seleccionar varios días</button>
          </div>

          <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
            ${(existing.tagIds?.length || existing.color || existing.note) ? `
              <button class="btn" id="cal-day-delete" type="button" style="color:var(--rose)">Quitar marca</button>
            ` : '<span></span>'}
            <div style="display:flex;gap:0.5rem">
              <button class="btn" id="cal-day-cancel" type="button">Cancelar</button>
              <button class="btn btn-primary" id="cal-day-save" type="button">Guardar</button>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('cal-day-close').onclick = closeModal;
    document.getElementById('cal-day-cancel').onclick = closeModal;
    document.getElementById('cal-day-backdrop').onclick = e => { if (e.target.id === 'cal-day-backdrop') closeModal(); };

    const noteEl = document.getElementById('cal-day-note-input');
    if (noteEl) noteEl.oninput = e => { noteText = e.target.value; };

    root.querySelectorAll('[data-cal-day-tag]').forEach(btn => {
      btn.onclick = () => {
        const tid = btn.dataset.calDayTag;
        const idx = selectedTagIds.indexOf(tid);
        if (idx >= 0) selectedTagIds.splice(idx, 1);
        else selectedTagIds.push(tid);
        draw();
      };
    });

    root.querySelectorAll('[data-cal-day-color]').forEach(btn => {
      btn.onclick = () => {
        customColor = btn.dataset.calDayColor;
        draw();
      };
    });

    const wheel = document.getElementById('cal-day-color-wheel');
    if (wheel) {
      wheel.onchange = e => {
        customColor = normalizeHex6(e.target.value, '#4F46E5');
        draw();
      };
    }

    const clrColor = document.getElementById('cal-day-clear-color');
    if (clrColor) {
      clrColor.onclick = () => {
        customColor = '';
        draw();
      };
    }

    const manageBtn = document.getElementById('cal-day-manage-tags');
    if (manageBtn) {
      manageBtn.onclick = () => openCalendarTagsManagerModal(() => openCalendarDayModal(isoDate));
    }

    const delBtn = document.getElementById('cal-day-delete');
    if (delBtn) {
      delBtn.onclick = () => {
        if (guardCalendarEdit('editar días')) { closeModal(); return; }
        const beforeDay = clone(calendarState);
        delete calendarState.days[isoDate];
        saveCalendarState(true);
        closeModal();
        renderCalendarTab();
        showCalendarUndoToast('Día limpiado', beforeDay);
      };
    }

    const saveCurrentDay = () => {
      const validIds = new Set((calendarState.tags || []).map(t => t.id));
      const norm = normalizeCalendarDay({
        tagIds: selectedTagIds,
        color: customColor,
        note: noteText,
        autoPayday: Boolean(existing.autoPayday && selectedTagIds.some(id => {
          const tag = (calendarState.tags || []).find(t => t.id === id);
          return tag && getCalendarSemanticType(tag) === 'type-payday';
        }))
      }, validIds);
      if (norm) calendarState.days[isoDate] = norm;
      else delete calendarState.days[isoDate];
      saveCalendarState(true);
    };

    document.getElementById('cal-day-save').onclick = () => {
      if (guardCalendarEdit('editar días')) { closeModal(); return; }
      saveCurrentDay();
      closeModal();
      renderCalendarTab();
      showToast('Día guardado');
    };

    document.getElementById('cal-day-multi').onclick = () => {
      if (guardCalendarEdit('editar días')) { closeModal(); return; }
      saveCurrentDay();
      calendarUiState.brushMode = 'MULTI';
      calendarUiState.brushTagId = null;
      calendarUiState.selectedDates = [isoDate];
      calendarUiState.inspectedDate = isoDate;
      if (!calendarUiState.multiTagId || !(calendarState.tags || []).some(t => t.id === calendarUiState.multiTagId)) {
        calendarUiState.multiTagId = selectedTagIds[0] || (calendarState.tags || [])[0]?.id || null;
      }
      closeModal();
      renderCalendarTab();
      showToast('Selección múltiple: toca los demás días');
    };
  }

  draw();
}

function openCalendarTagEditModal(existingTag = null, onDone = null) {
  if (guardCalendarEdit('editar etiquetas')) return;
  const root = document.getElementById('modal-root');
  const isEdit = Boolean(existingTag);
  let name = existingTag ? existingTag.name : '';
  let color = existingTag ? existingTag.color : getCalendarTagFallbackColor((calendarState.tags || []).length);
  let emoji = existingTag ? existingTag.emoji : '⭐';
  const validColors = COMPACT_COLOR_SWATCHES.filter(c => c.hex !== '#FFFFFF');

  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="cal-tag-edit-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:440px">
          <div class="modal-title">${isEdit ? 'Editar etiqueta' : 'Nueva etiqueta'}</div>

          <div class="field-group">
            <label class="field-label" for="cal-tag-name-input">Nombre</label>
            <input class="input" id="cal-tag-name-input" type="text" maxlength="40" placeholder="Ej. Turno tarde, Teletrabajo, Viaje..." value="${esc(name)}" />
          </div>

          <div class="field-group">
            <label class="field-label" for="cal-tag-emoji-input">Emoji opcional</label>
            <div style="display:flex;gap:0.45rem;align-items:center">
              <input class="input" id="cal-tag-emoji-input" type="text" maxlength="12" value="${esc(emoji)}" style="width:76px;text-align:center;font-size:1.1rem" />
              <div style="display:flex;flex-wrap:wrap;gap:0.3rem">
                ${CALENDAR_TAG_EMOJI_SUGGESTIONS.map(em => `
                  <button type="button" class="choice-pill ${emoji === em ? 'selected' : ''}" data-cal-emoji-pick="${esc(em)}" style="min-height:36px;padding:0.2rem 0.48rem;font-size:0.95rem">${esc(em)}</button>
                `).join('')}
              </div>
            </div>
          </div>

          <div class="field-group">
            <span class="field-label">Color de la etiqueta</span>
            <div class="color-dots-compact">
              ${validColors.map(c => {
                const sel = color.toUpperCase() === c.hex.toUpperCase();
                return `<button type="button" class="color-dot ${sel ? 'selected' : ''}" title="${esc(c.name)}" style="background:${c.hex};color:${isColorLight(c.hex) ? '#0F172A' : '#FFF'}" data-cal-tag-color="${c.hex}">
                  ${sel ? '<svg class="ico" style="width:14px;height:14px" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>' : ''}
                </button>`;
              }).join('')}
              <label class="color-wheel-label" title="Elegir cualquier color">
                <input type="color" id="cal-tag-color-wheel" value="${color}" aria-label="Color libre para etiqueta" />
              </label>
            </div>
          </div>

          <div class="modal-actions">
            <button class="btn" id="cal-tag-edit-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="cal-tag-edit-save" type="button">Guardar</button>
          </div>
        </div>
      </div>
    `;

    const nameEl = document.getElementById('cal-tag-name-input');
    const emojiEl = document.getElementById('cal-tag-emoji-input');
    if (nameEl) nameEl.oninput = e => { name = e.target.value; };
    if (emojiEl) emojiEl.oninput = e => { emoji = e.target.value; };

    document.getElementById('cal-tag-edit-cancel').onclick = () => {
      if (typeof onDone === 'function') onDone();
      else closeModal();
    };
    document.getElementById('cal-tag-edit-backdrop').onclick = e => {
      if (e.target.id === 'cal-tag-edit-backdrop') {
        if (typeof onDone === 'function') onDone();
        else closeModal();
      }
    };

    root.querySelectorAll('[data-cal-emoji-pick]').forEach(btn => {
      btn.onclick = () => {
        emoji = emoji === btn.dataset.calEmojiPick ? '' : btn.dataset.calEmojiPick;
        draw();
      };
    });

    root.querySelectorAll('[data-cal-tag-color]').forEach(btn => {
      btn.onclick = () => {
        color = btn.dataset.calTagColor;
        draw();
      };
    });

    const wheel = document.getElementById('cal-tag-color-wheel');
    if (wheel) {
      wheel.onchange = e => {
        color = normalizeHex6(e.target.value, '#4F46E5');
        draw();
      };
    }

    document.getElementById('cal-tag-edit-save').onclick = () => {
      if (guardCalendarEdit('editar etiquetas')) { closeModal(); return; }
      const cleanName = String(name || '').trim().slice(0, 40);
      if (!cleanName) {
        showToast('Escribe un nombre para la etiqueta');
        nameEl?.focus();
        return;
      }
      const cleanEmoji = String(emoji || '').trim().slice(0, 12);
      const cleanColor = normalizeHex6(color, '#4F46E5');

      if (isEdit) {
        calendarState.tags = calendarState.tags.map(t =>
          t.id === existingTag.id ? { ...t, name: cleanName, color: cleanColor, emoji: cleanEmoji } : t
        );
      } else {
        if (calendarState.tags.length >= 40) {
          showToast('Máximo 40 etiquetas permitidas');
          return;
        }
        const newTag = {
          id: `tag_${uid('cal').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}`,
          name: cleanName,
          color: cleanColor,
          emoji: cleanEmoji
        };
        calendarState.tags.push(newTag);
      }

      calendarState = normalizeCalendarState(calendarState);
      saveCalendarState(true);
      renderCalendarTab();
      if (typeof onDone === 'function') onDone();
      else closeModal();
      showToast(isEdit ? 'Etiqueta actualizada' : 'Etiqueta creada');
    };
  }

  draw();
}

function openCalendarTagsManagerModal(onCloseBack = null) {
  if (guardCalendarEdit('gestionar etiquetas')) return;
  ensureCalendarSemanticTags();
  const root = document.getElementById('modal-root');

  function draw() {
    const tags = calendarState.tags || [];
    root.innerHTML = `
      <div class="modal-backdrop" id="cal-tags-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:480px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div>
              <div class="modal-title">Etiquetas del calendario</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">Personaliza colores y nombres para marcar tus días</div>
            </div>
            <button class="icon-btn" id="cal-tags-close" type="button" aria-label="Cerrar">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>

          <div class="cal-tag-manage-list">
            ${tags.length === 0 ? `
              <div style="font-size:0.84rem;color:var(--text-muted);text-align:center;padding:0.75rem 0">No hay etiquetas todavía. Crea la primera.</div>
            ` : tags.map(t => `
              <div class="cal-tag-manage-row">
                <div style="display:flex;align-items:center;gap:0.55rem;min-width:0">
                  <span class="cal-tag-dot" style="width:12px;height:12px;background:${esc(t.color)}"></span>
                  ${getCalendarTagIconSvg(t, 15, t.color)}
                  <span style="font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.name)}</span>
                </div>
                <div style="display:flex;align-items:center;gap:0.25rem;flex-shrink:0">
                  <button type="button" class="icon-btn" data-cal-edit-tag="${esc(t.id)}" title="Editar etiqueta" aria-label="Editar ${esc(t.name)}">
                    ${PENCIL_ICON_SVG}
                  </button>
                  <button type="button" class="icon-btn" data-cal-del-tag="${esc(t.id)}" title="Eliminar etiqueta" aria-label="Eliminar ${esc(t.name)}" style="color:var(--rose)">
                    ${TRASH_ICON_SVG}
                  </button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="modal-actions" style="justify-content:space-between;flex-wrap:wrap">
            <button class="btn btn-tonal" id="cal-tags-add-btn" type="button">+ Nueva etiqueta</button>
            <button class="btn btn-primary" id="cal-tags-done-btn" type="button">Listo</button>
          </div>
        </div>
      </div>
    `;

    const finish = () => {
      if (typeof onCloseBack === 'function') onCloseBack();
      else closeModal();
    };
    document.getElementById('cal-tags-close').onclick = finish;
    document.getElementById('cal-tags-done-btn').onclick = finish;
    document.getElementById('cal-tags-backdrop').onclick = e => { if (e.target.id === 'cal-tags-backdrop') finish(); };

    document.getElementById('cal-tags-add-btn').onclick = () => {
      openCalendarTagEditModal(null, () => openCalendarTagsManagerModal(onCloseBack));
    };

    root.querySelectorAll('[data-cal-edit-tag]').forEach(btn => {
      btn.onclick = () => {
        const target = tags.find(t => t.id === btn.dataset.calEditTag);
        if (target) openCalendarTagEditModal(target, () => openCalendarTagsManagerModal(onCloseBack));
      };
    });

    root.querySelectorAll('[data-cal-del-tag]').forEach(btn => {
      btn.onclick = () => {
        const tid = btn.dataset.calDelTag;
        const target = tags.find(t => t.id === tid);
        if (!target) return;
        const beforeTagDelete = clone(calendarState);
        calendarState.tags = calendarState.tags.filter(t => t.id !== tid);
        Object.keys(calendarState.days).forEach(k => {
          const day = calendarState.days[k];
          if (day && Array.isArray(day.tagIds) && day.tagIds.includes(tid)) {
            day.tagIds = day.tagIds.filter(x => x !== tid);
            const norm = normalizeCalendarDay(day);
            if (norm) calendarState.days[k] = norm;
            else delete calendarState.days[k];
          }
        });
        if (calendarUiState.brushTagId === tid) {
          calendarUiState.brushMode = 'EDIT';
          calendarUiState.brushTagId = null;
        }
        if (calendarUiState.filterTagId === tid) {
          calendarUiState.filterTagId = null;
        }
        saveCalendarState(true);
        renderCalendarTab();
        draw();
        showUndoToast(`Etiqueta «${target.name}» eliminada`, () => {
          if (guardCalendarEdit('deshacer cambios del calendario')) return;
          calendarState = normalizeCalendarState(beforeTagDelete);
          saveCalendarState(true);
          renderCalendarTab();
          draw();
          showToast('Etiqueta restaurada');
        });
      };
    });
  }

  draw();
}

function ensureCalendarSemanticTags() {
  const before = JSON.stringify((calendarState && Array.isArray(calendarState.tags)) ? calendarState.tags : []);
  calendarState = normalizeCalendarState(calendarState);
  const after = JSON.stringify(calendarState.tags || []);
  if (before !== after) saveCalendarState(true);
}

/* v231: fecha de cobro automática. La regla se guarda con el
   calendario (nube/copia) y materializa la etiqueta Cobro en el
   mes actual y los próximos 24 meses; al abrir Calendario se
   reconcilia también el mes visible. Las marcas automáticas llevan
   autoPayday para no tocar cobros marcados a mano al cambiarla. */
function getCalendarPaydayTag() {
  return (calendarState.tags || []).find(tag => getCalendarSemanticType(tag) === 'type-payday') || null;
}

function computeCalendarPaydayIso(year, monthIdx) {
  const rule = normalizeCalendarPaydayRule(calendarState.paydayRule);
  if (rule.mode === 'off') return '';
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  let day = rule.mode === 'fixedDay' ? Math.min(rule.day, daysInMonth) : daysInMonth;
  if (rule.mode === 'lastBusinessDay') {
    const holidayIds = new Set((calendarState.tags || [])
      .filter(tag => getCalendarSemanticType(tag) === 'type-holiday')
      .map(tag => tag.id));
    while (day > 1) {
      const dow = new Date(year, monthIdx, day).getDay();
      const iso = formatIsoDateLocal(year, monthIdx, day);
      const markedHoliday = (calendarState.days[iso]?.tagIds || []).some(id => holidayIds.has(id));
      if (dow >= 1 && dow <= 5 && !markedHoliday) break;
      day--;
    }
  }
  return formatIsoDateLocal(year, monthIdx, day);
}

function removeAutoPaydayMark(iso, paydayTagId) {
  const day = calendarState.days[iso];
  if (!day?.autoPayday) return false;
  const next = { ...day, tagIds: (day.tagIds || []).filter(id => id !== paydayTagId) };
  delete next.autoPayday;
  const norm = normalizeCalendarDay(next, new Set((calendarState.tags || []).map(t => t.id)));
  if (norm) calendarState.days[iso] = norm;
  else delete calendarState.days[iso];
  return true;
}

function ensureCalendarPaydayMarks(visibleYear = null, visibleMonth = null) {
  calendarState.paydayRule = normalizeCalendarPaydayRule(calendarState.paydayRule);
  const paydayTag = getCalendarPaydayTag();
  if (!paydayTag) return false;
  let changed = false;
  if (calendarState.paydayRule.mode === 'off') {
    Object.keys(calendarState.days || {}).forEach(iso => {
      if (removeAutoPaydayMark(iso, paydayTag.id)) changed = true;
    });
    return changed;
  }
  const now = new Date();
  const months = new Map();
  for (let offset = 0; offset <= 24; offset++) {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    months.set(`${d.getFullYear()}-${d.getMonth()}`, [d.getFullYear(), d.getMonth()]);
  }
  if (Number.isInteger(visibleYear) && Number.isInteger(visibleMonth)) {
    months.set(`${visibleYear}-${visibleMonth}`, [visibleYear, visibleMonth]);
  }
  const validIds = new Set((calendarState.tags || []).map(t => t.id));
  months.forEach(([year, monthIdx]) => {
    const targetIso = computeCalendarPaydayIso(year, monthIdx);
    const prefix = `${String(year).padStart(4, '0')}-${String(monthIdx + 1).padStart(2, '0')}-`;
    Object.keys(calendarState.days || {}).forEach(iso => {
      if (iso.startsWith(prefix) && iso !== targetIso && removeAutoPaydayMark(iso, paydayTag.id)) changed = true;
    });
    const cur = calendarState.days[targetIso] ? clone(calendarState.days[targetIso]) : { tagIds: [] };
    if (!Array.isArray(cur.tagIds)) cur.tagIds = [];
    if (!cur.tagIds.includes(paydayTag.id)) {
      cur.tagIds.push(paydayTag.id);
      cur.autoPayday = true;
      changed = true;
    }
    const norm = normalizeCalendarDay(cur, validIds);
    if (norm && JSON.stringify(norm) !== JSON.stringify(calendarState.days[targetIso] || null)) {
      calendarState.days[targetIso] = norm;
      changed = true;
    }
  });
  return changed;
}

function openCalendarPaydayRuleModal() {
  if (guardCalendarEdit('configurar la fecha de cobro')) return;
  ensureCalendarSemanticTags();
  const root = document.getElementById('modal-root');
  let mode = normalizeCalendarPaydayRule(calendarState.paydayRule).mode;
  let fixedDay = normalizeCalendarPaydayRule(calendarState.paydayRule).day;

  function draw() {
    root.innerHTML = `
      <div class="modal-backdrop" id="cal-payday-backdrop">
        <div class="modal-card" role="dialog" aria-modal="true" style="max-width:440px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
            <div>
              <div class="modal-title">Fecha de cobro automática</div>
              <div style="font-size:0.78rem;color:var(--text-muted)">Se marca «Cobro» solo cada mes, sin cargarlo mes a mes.</div>
            </div>
            <button class="icon-btn" id="cal-payday-close" type="button" aria-label="Cerrar">
              <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>
          <div class="field-group" role="radiogroup" aria-label="Regla de fecha de cobro">
            <label style="display:flex;gap:0.6rem;align-items:flex-start;padding:0.65rem;border:1px solid var(--border);border-radius:var(--radius-md);cursor:pointer">
              <input type="radio" name="cal-payday-mode" value="lastBusinessDay" ${mode === 'lastBusinessDay' ? 'checked' : ''} style="margin-top:0.2rem" />
              <span><strong>Último día hábil del mes</strong><br><small style="color:var(--text-muted)">Lunes a viernes; si ese día está marcado como Festivo, pasa al hábil anterior.</small></span>
            </label>
            <label style="display:flex;gap:0.6rem;align-items:flex-start;padding:0.65rem;border:1px solid var(--border);border-radius:var(--radius-md);cursor:pointer">
              <input type="radio" name="cal-payday-mode" value="fixedDay" ${mode === 'fixedDay' ? 'checked' : ''} style="margin-top:0.2rem" />
              <span style="flex:1"><strong>Día fijo cada mes</strong><br><small style="color:var(--text-muted)">Si el mes es más corto, se usa su último día.</small></span>
              <input class="input" id="cal-payday-fixed-day" type="number" min="1" max="31" step="1" inputmode="numeric" value="${fixedDay}" aria-label="Día fijo de cobro" style="width:76px;text-align:center" ${mode === 'fixedDay' ? '' : 'disabled'} />
            </label>
            <label style="display:flex;gap:0.6rem;align-items:flex-start;padding:0.65rem;border:1px solid var(--border);border-radius:var(--radius-md);cursor:pointer">
              <input type="radio" name="cal-payday-mode" value="off" ${mode === 'off' ? 'checked' : ''} style="margin-top:0.2rem" />
              <span><strong>Sin fecha automática</strong><br><small style="color:var(--text-muted)">Solo quedan los cobros que marques a mano.</small></span>
            </label>
          </div>
          <div class="modal-actions">
            <button class="btn" id="cal-payday-cancel" type="button">Cancelar</button>
            <button class="btn btn-primary" id="cal-payday-save" type="button">Guardar</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('cal-payday-close').onclick = closeModal;
    document.getElementById('cal-payday-cancel').onclick = closeModal;
    document.getElementById('cal-payday-backdrop').onclick = e => { if (e.target.id === 'cal-payday-backdrop') closeModal(); };
    root.querySelectorAll('input[name="cal-payday-mode"]').forEach(input => {
      input.onchange = () => { mode = input.value; draw(); };
    });
    const dayInput = document.getElementById('cal-payday-fixed-day');
    if (dayInput) dayInput.oninput = e => { fixedDay = e.target.value; };
    document.getElementById('cal-payday-save').onclick = () => {
      if (guardCalendarEdit('configurar la fecha de cobro')) { closeModal(); return; }
      const day = Math.min(31, Math.max(1, Math.round(Number(fixedDay) || 1)));
      const previousRule = normalizeCalendarPaydayRule(calendarState.paydayRule);
      const nextRule = normalizeCalendarPaydayRule({ mode, day });
      if (JSON.stringify(previousRule) !== JSON.stringify(nextRule)) {
        const paydayTag = getCalendarPaydayTag();
        if (paydayTag) {
          Object.keys(calendarState.days || {}).forEach(iso => removeAutoPaydayMark(iso, paydayTag.id));
        }
        calendarState.paydayRule = nextRule;
        ensureCalendarPaydayMarks(calendarUiState.year, calendarUiState.month);
        saveCalendarState(true);
      }
      closeModal();
      renderCalendarTab();
      showToast(nextRule.mode === 'off'
        ? 'Fecha de cobro automática desactivada'
        : nextRule.mode === 'lastBusinessDay'
          ? 'Cobro automático: último día hábil de cada mes'
          : `Cobro automático: día ${nextRule.day} de cada mes`);
    };
  }
  draw();
}


function renderCalendarTab() {
  // v177: «solo total» -> panel resumen, nunca la lista (vacía) de detalle.
  if (typeof summaryTabForUiTab === 'function' && summaryTabForUiTab('CALENDARIO')) {
    const _el = document.getElementById('tab-calendario');
    if (_el) _el.innerHTML = renderHouseholdSummaryPanel(summaryTabForUiTab('CALENDARIO'));
    return;
  }
  ensureCalendarSemanticTags();
  if (!calendarReadOnly() && ensureCalendarPaydayMarks(calendarUiState.year, calendarUiState.month)) {
    saveCalendarState(true);
  }
  const container = document.getElementById('tab-calendario');
  if (!container) return;
  // v178: calendario compartido solo-ver: bloquear edición en la UI
  // (navegar meses sigue permitido).
  if (!container.dataset.calReadOnlyGuard) {
    container.dataset.calReadOnlyGuard = '1';
    container.addEventListener('click', e => {
      if (typeof isCurrentSectionReadOnly !== 'function' || !isCurrentSectionReadOnly('calendar')) return;
      const btn = e.target.closest('button, input, select, textarea, [contenteditable]');
      if (!btn) return;
      // Lote C allowlist mirar: hoy, mes (flechas y selector),
      // filtros de etiqueta/rango, stats/horas/lista, inspeccionar día.
      if (btn.closest('#btn-cal-today, .cal-month-arrow, #btn-cal-month-picker, [data-cal-filter-tag], #btn-cal-clear-filter, [data-cal-date], [data-cal-edit-row], #btn-cal-toggle-stats, #btn-cal-toggle-hours, #btn-cal-toggle-warranties, #btn-cal-weather-city, .cal-weather-city-btn, [data-cal-range-preset], [data-cal-hours-preset], #btn-cal-range-clear, #btn-cal-hours-range-clear, #cal-range-start, #cal-range-end, #cal-hours-range-start, #cal-hours-range-end')) return;
      e.preventDefault();
      e.stopPropagation();
      showToast('Solo ver: el calendario compartido no se puede editar con tu acceso.');
    }, true);
  }

  const year = calendarUiState.year;
  const month = calendarUiState.month;
  const monthName = CALENDAR_MONTH_NAMES[month] || '';
  const tags = calendarState.tags || [];
  const tagsMap = getCalendarTagMap();
  if (calendarUiState.brushMode !== 'MULTI') {
    calendarUiState.brushMode = 'EDIT';
    calendarUiState.brushTagId = null;
  }
  if (calendarUiState.filterTagId && !tagsMap.has(calendarUiState.filterTagId)) {
    calendarUiState.filterTagId = null;
  }

  if (calendarUiState.multiTagId && !tagsMap.has(calendarUiState.multiTagId)) {
    calendarUiState.multiTagId = null;
  }
  if (calendarUiState.brushMode === 'MULTI' && !calendarUiState.multiTagId && tags.length > 0) {
    calendarUiState.multiTagId = tags[0].id;
  }
  if (!Array.isArray(calendarUiState.selectedDates)) {
    calendarUiState.selectedDates = [];
  }
  const selectedSet = new Set(calendarUiState.selectedDates);

  const todayIso = todayIsoLocal();
  const nowDate = new Date();
  const currentWeekStartDate = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  currentWeekStartDate.setDate(currentWeekStartDate.getDate() - ((currentWeekStartDate.getDay() + 6) % 7));
  const currentWeekEndDate = new Date(currentWeekStartDate);
  currentWeekEndDate.setDate(currentWeekEndDate.getDate() + 6);
  const currentWeekStartIso = formatIsoDateLocal(currentWeekStartDate.getFullYear(), currentWeekStartDate.getMonth(), currentWeekStartDate.getDate());
  const currentWeekEndIso = formatIsoDateLocal(currentWeekEndDate.getFullYear(), currentWeekEndDate.getMonth(), currentWeekEndDate.getDate());
  const isCurrentMonthYear = year === nowDate.getFullYear() && month === nowDate.getMonth();
  const firstDayDate = new Date(year, month, 1);
  const startOffset = (firstDayDate.getDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const stats = computeCalendarStats(
    year,
    month,
    calendarUiState.rangeStart,
    calendarUiState.rangeEnd,
    calendarUiState.hoursRangeStart,
    calendarUiState.hoursRangeEnd
  );
  const isMultiMode = calendarUiState.brushMode === 'MULTI';
  const monthUsedTagIds = new Set();
  Object.entries(calendarState.days || {}).forEach(([iso, day]) => {
    if (!iso.startsWith(stats.monthPrefix) || !Array.isArray(day?.tagIds)) return;
    day.tagIds.forEach(id => { if (tagsMap.has(id)) monthUsedTagIds.add(id); });
  });
  if (calendarUiState.filterTagId && !monthUsedTagIds.has(calendarUiState.filterTagId)) {
    calendarUiState.filterTagId = null;
  }
  const monthUsedTags = tags.filter(tag => monthUsedTagIds.has(tag.id) && (stats.monthCounts.get(tag.id) || 0) > 0);
  const { workedIds: monthLegendWorkedIds, holidayIds: monthLegendHolidayIds } = getWorkedAndHolidayTagIds(tags);
  const monthTagHours = new Map(monthUsedTags.map(tag => {
    const taggedDays = Object.entries(calendarState.days || {}).filter(([iso, day]) =>
      iso.startsWith(stats.monthPrefix) && Array.isArray(day?.tagIds) && day.tagIds.includes(tag.id)
    );
    return [tag.id, computeHoursBucket(taggedDays, monthLegendWorkedIds, monthLegendHolidayIds, { active: false, start: '', end: '' }).hours];
  }));
  const cellsHtml = [];
  const { workedIds: nextWorkedTagIds } = getWorkedAndHolidayTagIds(tags);
  const nextWorkedIso = Object.entries(calendarState.days || {}).filter(([iso, day]) => iso >= todayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => nextWorkedTagIds.has(id))).sort((a, b) => a[0].localeCompare(b[0]))[0]?.[0] || null;
  const paydayTagIds = new Set(tags.filter(tag => getCalendarSemanticType(tag) === 'type-payday').map(tag => tag.id));
  const nextPaydayIso = Object.entries(calendarState.days || {}).filter(([iso, day]) => iso >= todayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => paydayTagIds.has(id))).sort((a, b) => a[0].localeCompare(b[0]))[0]?.[0] || null;
  const previousMonthDays = new Date(year, month, 0).getDate();
  for (let i = 0; i < startOffset; i++) {
    const outsideDay = previousMonthDays - startOffset + i + 1;
    cellsHtml.push(`<div class="cal-day-cell cal-day-outside-month" aria-hidden="true"><span class="cal-day-num tabular">${outsideDay}</span></div>`);
  }
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const iso = formatIsoDateLocal(year, month, dayNum);
    const dayObj = calendarState.days[iso] || null;
    const dayTags = dayObj && Array.isArray(dayObj.tagIds)
      ? dayObj.tagIds.map(id => tagsMap.get(id)).filter(Boolean)
      : [];
    const primaryColor = (dayObj && dayObj.color) || (dayTags[0] && dayTags[0].color) || '';
    const isMarked = Boolean(primaryColor || dayTags.length > 0 || (dayObj && dayObj.note));
    const isToday = iso === todayIso;
    const isNextWorked = iso === nextWorkedIso;
    const isNextPayday = iso === nextPaydayIso;
    const isCurrentWeek = iso >= currentWeekStartIso && iso <= currentWeekEndIso;
    const dow = (startOffset + dayNum - 1) % 7;
    const isWeekend = dow >= 5;
    const heatLevel = computeCalendarDayHeatmapLevel(dayObj, dayTags, dow);
    const heatClass = heatLevel > 0 ? `cal-heat-${heatLevel}` : (isMarked ? 'cal-heat-marked' : '');
    const isSelected = isMultiMode && selectedSet.has(iso);
    const inActiveRange = stats.tagRange.active && isIsoInRange(iso, stats.tagRange);
    const isDimmedByTag = Boolean(calendarUiState.filterTagId && (!dayObj || !dayObj.tagIds?.includes(calendarUiState.filterTagId)));
    const isDimmedByRange = Boolean(!isMultiMode && stats.tagRange.active && !inActiveRange);
    const isDimmed = isDimmedByTag || isDimmedByRange;
    const cellIcons = dayTags.slice(0, 3);
    const dayEventDots = dayTags.filter(tag => ['type-payday', 'type-due'].includes(getCalendarSemanticType(tag)));
    const dayTypeClasses = [];
    const dayTypeColorMap = {
      'type-night': '#8b5cf6',
      'type-holiday': '#ef4444',
      'type-payday': '#10b981',
      'type-due': '#f59e0b'
    };
    const semanticTypes = new Set(dayTags.map(tag => getCalendarSemanticType(tag)).filter(Boolean));
    if (semanticTypes.size) {
      dayTypeClasses.push(...Object.keys(dayTypeColorMap).filter(type => semanticTypes.has(type)));
    } else {
      // Color is only a fallback for custom tags that have no recognized semantic label.
      const dayTypeHex = Object.fromEntries(Object.entries(dayTypeColorMap).map(([type, color]) => [type, color.toLowerCase()]));
      Object.entries(dayTypeHex).forEach(([type, color]) => {
        if (dayTags.some(tag => String(tag.color || '').trim().toLowerCase() === color)) dayTypeClasses.push(type);
      });
    }
    // Los colores visibles salen siempre de las etiquetas guardadas, no del acento ni de su tipo semántico.
    const dayTagColors = dayTags.map(tag => normalizeHex6(tag.color, '#64748B'));
    const dayColor = dayObj?.color || dayTagColors[0] || 'var(--text-muted)';
    const dayPaintColors = dayObj?.color ? [dayObj.color] : dayTagColors;
    const dayTypeBackground = dayPaintColors.length
      ? 'linear-gradient(135deg, ' + dayPaintColors.map((color, index) => {
          const start = Math.round(index * 100 / dayPaintColors.length);
          const end = Math.round((index + 1) * 100 / dayPaintColors.length);
          return 'color-mix(in srgb, ' + color + ' 38%, var(--bg-card)) ' + start + '% ' + end + '%';
        }).join(', ') + ')'
      : '';
    const dayTypeBar = dayPaintColors.length
      ? 'linear-gradient(90deg, ' + dayPaintColors.map((color, index) => {
          const start = Math.round(index * 100 / dayPaintColors.length);
          const end = Math.round((index + 1) * 100 / dayPaintColors.length);
          return color + ' ' + start + '% ' + end + '%';
        }).join(', ') + ')'
      : '';

    const dayWarranties = (calendarState.warranties || []).filter(w => w.date === iso);
    const titleParts = [formatSpanishLongDate(iso)];
    dayWarranties.forEach(w => titleParts.push(`${w.kind === 'renovacion' ? 'Renovación' : 'Fin de garantía'}: ${w.name}`));
    if (isNextWorked) titleParts.push('Próximo día trabajado');
    if (isNextPayday) titleParts.push('Próximo cobro');
    if (dayTags.length) titleParts.push(dayTags.map(t => t.name).join(', '));
    if (heatLevel > 0) titleParts.push(`Intensidad: ${['', 'baja', 'media', 'alta'][heatLevel]}`);
    if (dayObj?.note) titleParts.push(dayObj.note);

    cellsHtml.push(`
      <button type="button"
        class="cal-day-cell ${dayTypeClasses.join(' ')} ${dayTags.length ? 'has-tag-color' : ''} ${calendarUiState.inspectedDate === iso ? 'is-inspected' : ''} ${isToday ? 'is-today' : ''} ${isNextWorked ? 'is-next-worked' : ''} ${isNextPayday ? 'is-next-payday' : ''} ${isCurrentWeek ? 'is-current-week' : ''} ${isWeekend ? 'is-weekend' : ''} ${isMarked ? 'is-marked' : ''} ${heatClass} ${inActiveRange ? 'is-in-range' : ''} ${isSelected ? 'is-selected' : ''} ${isDimmed ? 'is-dimmed' : ''}"
        data-cal-date="${iso}"
        style="--day-color:${dayColor};--day-type-background:${dayTypeBackground};--day-type-bar:${dayTypeBar}"
        aria-pressed="${isMultiMode ? (isSelected ? 'true' : 'false') : 'false'}"
        aria-label="${esc(titleParts.join(' · '))}${isToday ? ' · hoy' : ''}"
        title="${esc(titleParts.join(' · '))}">
        <div class="cal-day-num-row">
          <span class="cal-day-num tabular">${dayNum}</span>
          ${isSelected ? '<span class="cal-select-check" aria-hidden="true">✓</span>' : (dayObj?.note ? '<span class="cal-note-dot" title="Tiene nota"></span>' : '')}
          ${isToday ? '<span class="cal-today-dot" aria-hidden="true"></span>' : ''}
          ${isWeekend ? '<span class="cal-weekend-mark" aria-label="Fin de semana" title="Fin de semana">·</span>' : ''}
          ${isNextPayday ? '<span class="cal-next-payday-text" aria-label="Próximo cobro">PRÓXIMO COBRO</span>' : ''}
        </div>
        <div class="cal-day-badges">
          ${cellIcons.length > 0 ? `<div class="cal-day-emoji-row">${cellIcons.map(t => `<span class="cal-day-icon-chip">${getCalendarTagIconSvg(t, 11, 'var(--primary)')}</span>`).join('')}</div>` : ''}
          ${dayWarranties.length ? `<span class="cal-warranty-badge" aria-hidden="true" title="${esc(dayWarranties.map(w => w.name).join(', '))}">${dayWarranties.some(w => w.kind === 'renovacion') ? '🔁' : '🛡️'}</span>` : ''}
        </div>
        ${dayEventDots.length ? `<span class="cal-day-event-dots" aria-hidden="true">${dayEventDots.map(tag => {
          const type = getCalendarSemanticType(tag);
          const fallback = type === 'type-payday' ? '#10b981' : '#f59e0b';
          return `<i style="--event-dot-color:${esc(normalizeHex6(tag.color, fallback))}" title="${esc(tag.name)}"></i>`;
        }).join('')}</span>` : ''}
      </button>
    `);
  }

  const trailingCells = (7 - ((startOffset + daysInMonth) % 7)) % 7;
  for (let i = 1; i <= trailingCells; i++) {
    cellsHtml.push(`<div class="cal-day-cell cal-day-outside-month" aria-hidden="true"><span class="cal-day-num tabular">${i}</span></div>`);
  }

  const { workedIds: weekWorkedIds, holidayIds: weekHolidayIds } = getWorkedAndHolidayTagIds(tags);
  const allCalendarDayEntries = Object.entries(calendarState.days || {});
  const weekRowsHtml = [];
  for (let offset = 0, weekIndex = 0; offset < cellsHtml.length; offset += 7, weekIndex++) {
    const weekStart = new Date(year, month, 1 - startOffset + weekIndex * 7);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const startIso = formatIsoDateLocal(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate());
    const endIso = formatIsoDateLocal(weekEnd.getFullYear(), weekEnd.getMonth(), weekEnd.getDate());
    const weekHours = computeHoursBucket(allCalendarDayEntries, weekWorkedIds, weekHolidayIds, {
      active: true, start: startIso, end: endIso
    }).hours;
    weekRowsHtml.push(`
      <div class="cal-week-row">
        <div class="cal-week-days">${cellsHtml.slice(offset, offset + 7).join('')}</div>
        <span class="cal-week-hours-pill" title="Total de horas registradas esta semana"><small>Horas</small><strong>${formatHoursSpanish(weekHours)}</strong></span>
      </div>
    `);
  }

  const todayHolidayIso = todayIsoLocal();
  const visibleHolidayIds = new Set((calendarState.tags || [])
    .filter(tag => tag && (tag.id === 'tag_holiday' || /festiv|feriad/i.test(String(tag.name || ''))))
    .map(tag => tag.id));
  const nextHolidayEntry = Object.entries(calendarState.days || {}).filter(([iso, day]) =>
    iso >= todayHolidayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => visibleHolidayIds.has(id))
  ).sort((a, b) => a[0].localeCompare(b[0]))[0] || null;
  const vacationTagIds = new Set((calendarState.tags || [])
    .filter(tag => tag && (tag.id === 'tag_vacation' || /vacac/i.test(String(tag.name || ''))))
    .map(tag => tag.id));
  const nextVacationEntry = Object.entries(calendarState.days || {}).filter(([iso, day]) =>
    iso >= todayHolidayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => vacationTagIds.has(id))
  ).sort((a, b) => a[0].localeCompare(b[0]))[0] || null;
  const vacationCountdownHtml = (() => {
    if (!nextVacationEntry) return '<div class="cal-next-holiday cal-vacation-countdown"><span class="cal-next-holiday-icon">🏖️</span><span><strong>Vacaciones</strong><small>Marcá días como «Vacaciones» y acá ves cuánto falta.</small></span></div>';
    const [vy, vm, vd] = nextVacationEntry[0].split('-').map(Number);
    const [ty, tm, td] = todayHolidayIso.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(vy, vm - 1, vd) - Date.UTC(ty, tm - 1, td)) / 86400000);
    const title = diffDays <= 0 ? '¡Estás de vacaciones!' : diffDays === 1 ? '¡Mañana empiezan tus vacaciones!' : `Faltan ${diffDays} días para tus vacaciones`;
    return '<div class="cal-next-holiday cal-vacation-countdown"><span class="cal-next-holiday-icon">🏖️</span><span><strong>' + esc(title) + '</strong><small>' + esc(formatSpanishLongDate(nextVacationEntry[0])) + '</small></span></div>';
  })();
  const paydayCountdownHtml = (() => {
    if (!nextPaydayIso) return '<div class="cal-next-holiday cal-payday-countdown"><span class="cal-next-holiday-icon">💶</span><span><strong>Cobro</strong><small>Marcá un día como «Cobro» o configurá la fecha automática y acá ves cuánto falta.</small></span></div>';
    const [py, pm, pd] = nextPaydayIso.split('-').map(Number);
    const [ty, tm, td] = todayHolidayIso.split('-').map(Number);
    const diffDays = Math.round((Date.UTC(py, pm - 1, pd) - Date.UTC(ty, tm - 1, td)) / 86400000);
    const title = diffDays <= 0 ? '¡Hoy cobrás!' : diffDays === 1 ? '¡Mañana cobrás!' : `Faltan ${diffDays} días para cobrar`;
    return '<div class="cal-next-holiday cal-payday-countdown"><span class="cal-next-holiday-icon">💶</span><span><strong>' + esc(title) + '</strong><small>' + esc(formatSpanishLongDate(nextPaydayIso)) + '</small></span></div>';
  })();
  const nextHolidayHtml = nextHolidayEntry ? (() => {
    const holidayTag = (nextHolidayEntry[1].tagIds || []).map(id => tagsMap.get(id)).find(tag => tag && visibleHolidayIds.has(tag.id));
    return '<div class="cal-next-holiday"><span class="cal-next-holiday-icon">☀️</span><span><strong>Próximo festivo</strong><small>' + esc(formatShortIsoSpanish(nextHolidayEntry[0])) + (holidayTag?.name ? ' · ' + esc(holidayTag.name) : '') + '</small></span></div>';
  })() : '';
  const inspectedDate = calendarUiState.inspectedDate && calendarUiState.inspectedDate.startsWith(stats.monthPrefix) ? calendarUiState.inspectedDate : null;
  if (!inspectedDate) calendarUiState.inspectedDate = null;
  const inspectedDay = inspectedDate ? (calendarState.days[inspectedDate] || { tagIds: [], note: '' }) : null;
  const inspectedTags = inspectedDay ? (inspectedDay.tagIds || []).map(id => tagsMap.get(id)).filter(Boolean) : [];
  const inspectedDayPanelHtml = inspectedDate ? `
    <div class="cal-inspected-day-panel" aria-live="polite">
      <div class="cal-inspected-day-head">
        <div><strong>${esc(formatSpanishLongDate(inspectedDate))}</strong><span>${inspectedTags.length ? `${inspectedTags.length} etiqueta${inspectedTags.length === 1 ? '' : 's'}` : 'Sin etiquetas'}</span></div>
        ${calendarReadOnly() ? '<span class="subtle-meta-text">Solo ver</span>' : `<button type="button" class="cal-inspected-edit" data-cal-edit-row="${inspectedDate}">Editar día</button>`}
      </div>
      <div class="cal-inspected-tag-row">
        ${inspectedTags.length ? inspectedTags.map(tag => `<span class="cal-inspected-tag" style="--tag-color:${esc(tag.color)}">${getCalendarTagIconSvg(tag, 13, tag.color)}<span>${esc(tag.name)}</span></span>`).join('') : '<span class="cal-inspected-empty">Este día no tiene etiquetas asignadas.</span>'}
      </div>
      ${inspectedDay.note ? `<div class="cal-inspected-note">${esc(inspectedDay.note)}</div>` : ''}
    </div>
  ` : '';
  const activeFilterTag = calendarUiState.filterTagId ? tagsMap.get(calendarUiState.filterTagId) : null;
  const calChevronSvg = '<svg class="cal-collapse-chevron" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>';
  const statsOpen = Boolean(calendarUiState.statsExpanded);
  const hoursOpen = Boolean(calendarUiState.hoursExpanded);
  const tagRangeLabel = formatDateRangeLabel(stats.tagRange);
  const hoursRangeLabel = formatDateRangeLabel(stats.hoursRange);
  const activeHoursData = stats.hoursRange.active ? stats.hoursFiltered : stats.hoursAll;
  const { workedIds: monthWorkedTagIds } = getWorkedAndHolidayTagIds(tags);
  const monthDaysEntries = Object.entries(calendarState.days || {}).filter(([iso]) => iso.startsWith(stats.monthPrefix));
  const freeTagIds = new Set(tags.filter(tag => {
    const name = String(tag?.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return tag?.id === 'tag_off' || tag?.id === 'tag_vacation' || tag?.id === 'tag_holiday' || /libre|descans|vacac|festiv/.test(name);
  }).map(tag => tag.id));
  const freeDaysThisMonth = monthDaysEntries.filter(([, day]) => Array.isArray(day?.tagIds) && day.tagIds.some(id => freeTagIds.has(id))).length;
  const monthHours = computeHoursBucket(monthDaysEntries, monthWorkedTagIds, getWorkedAndHolidayTagIds(tags).holidayIds, { active: false, start: '', end: '' });
  const workedDaysThisMonth = monthHours.countableDays;
  const streakToday = new Date();
  streakToday.setHours(0, 0, 0, 0);
  const streakTodayIso = formatIsoDateLocal(streakToday.getFullYear(), streakToday.getMonth(), streakToday.getDate());
  const workedDaySet = new Set(Object.entries(calendarState.days || {})
    .filter(([iso, day]) => Array.isArray(day?.tagIds)
      && day.tagIds.some(id => monthWorkedTagIds.has(id)))
    .map(([iso]) => iso));
  let workedStreak = 0;
  const streakStart = workedDaySet.has(streakTodayIso) ? 0 : 1;
  for (let offset = streakStart; offset < 366; offset++) {
    const date = new Date(streakToday);
    date.setDate(date.getDate() - offset);
    const iso = formatIsoDateLocal(date.getFullYear(), date.getMonth(), date.getDate());
    if (!workedDaySet.has(iso)) break;
    workedStreak++;
  }
  const selectedMultiTag = calendarUiState.multiTagId ? tagsMap.get(calendarUiState.multiTagId) : null;
  // v251: garantías y renovaciones (vencimientos enlazados al calendario).
  const warranties = normalizeCalendarWarranties(calendarState.warranties);
  const warrantiesOpen = Boolean(calendarUiState.warrantiesExpanded);
  const warrantyDaysLeft = w => {
    const [wy, wm, wd] = w.date.split('-').map(Number);
    const [ty, tm, td] = todayIso.split('-').map(Number);
    return Math.round((Date.UTC(wy, wm - 1, wd) - Date.UTC(ty, tm - 1, td)) / 86400000);
  };
  const nextWarranty = warranties.find(w => warrantyDaysLeft(w) >= 0) || null;
  const warrantiesSummary = nextWarranty
    ? `${nextWarranty.name} · ${warrantyDaysLeft(nextWarranty) === 0 ? 'hoy' : warrantyDaysLeft(nextWarranty) === 1 ? 'mañana' : `en ${warrantyDaysLeft(nextWarranty)} días`}`
    : (warranties.length ? 'sin vencimientos próximos' : 'sin cargar');
  const warrantiesHtml = `
      <div class="cal-collapse-card flat-section ${warrantiesOpen ? 'is-open' : ''}">
        <button type="button" class="cal-collapse-head" id="btn-cal-toggle-warranties" aria-expanded="${warrantiesOpen ? 'true' : 'false'}">
          <div class="cal-collapse-title-wrap">
            <span class="cal-collapse-title">🛡️ Garantías y renovaciones</span>
          </div>
          <div class="cal-collapse-right">
            ${warrantiesOpen ? '' : `<span class="subtle-meta-text">${esc(warrantiesSummary)}</span>`}
            ${calChevronSvg}
          </div>
        </button>
        ${warrantiesOpen ? `
          <div class="cal-collapse-body">
            ${warranties.length ? `<div class="cal-warranties-list">${warranties.map(w => {
              const left = warrantyDaysLeft(w);
              const soon = left >= 0 && left <= w.remindDays;
              return `<div class="cal-warranty-row ${left < 0 ? 'is-expired' : soon ? 'is-soon' : ''}">
                <span class="cal-warranty-main">
                  <strong>${w.kind === 'renovacion' ? '🔁' : '🛡️'} ${esc(w.name)}</strong>
                  <small>${w.kind === 'renovacion' ? 'Renueva' : 'Garantía hasta'} el ${esc(formatSpanishLongDate(w.date))} · ${left < 0 ? `vencida hace ${Math.abs(left)} día${Math.abs(left) === 1 ? '' : 's'}` : left === 0 ? '¡hoy!' : left === 1 ? 'mañana' : `faltan ${left} días`}${w.remindDays ? ` · aviso ${w.remindDays} días antes` : ''}${w.note ? ` · ${esc(w.note)}` : ''}</small>
                </span>
                ${calendarReadOnly() ? '' : `<button type="button" class="btn btn-ghost" data-cal-warranty-del="${esc(w.id)}" aria-label="Eliminar ${esc(w.name)}">🗑</button>`}
              </div>`;
            }).join('')}</div>`
            : '<p style="font-size:0.86rem;color:var(--text-muted);line-height:1.5;margin:0">Cargá el fin de garantía de una compra grande o una renovación anual (seguro, ITV…) y queda marcada en el calendario con su cuenta atrás.</p>'}
            ${calendarReadOnly() ? '<p style="font-size:0.84rem;color:var(--text-muted);margin:.6rem 0 0">Solo ver: no se puede editar con tu acceso.</p>' : `
            <div class="cal-warranty-form">
              <div class="cal-warranty-form-row">
                <input class="input" id="cal-warranty-name" type="text" maxlength="80" placeholder="Ej. Heladera, seguro del coche, ITV" aria-label="Nombre" />
                <select class="input" id="cal-warranty-kind" aria-label="Tipo" style="flex:0 1 150px">
                  <option value="garantia">🛡️ Garantía</option>
                  <option value="renovacion">🔁 Renovación</option>
                </select>
              </div>
              <div class="cal-warranty-form-row">
                <label style="display:grid;gap:.2rem;font-size:.8rem;color:var(--text-muted);flex:1;min-width:140px">Vence el
                  <input class="input" id="cal-warranty-date" type="date" aria-label="Fecha de vencimiento" /></label>
                <label style="display:grid;gap:.2rem;font-size:.8rem;color:var(--text-muted);flex:0 1 160px">Avisar antes
                  <select class="input" id="cal-warranty-remind" aria-label="Avisar días antes">
                    <option value="0">Sin aviso</option>
                    <option value="7">7 días</option>
                    <option value="15">15 días</option>
                    <option value="30" selected>30 días</option>
                    <option value="60">60 días</option>
                    <option value="90">90 días</option>
                  </select></label>
              </div>
              <div class="cal-warranty-form-row">
                <input class="input" id="cal-warranty-note" type="text" maxlength="200" placeholder="Nota (opcional): dónde, nº de póliza…" aria-label="Nota opcional" />
                <button type="button" class="btn btn-primary" id="btn-cal-warranty-add" style="flex:0 0 auto">Añadir</button>
              </div>
            </div>`}
          </div>` : ''}
      </div>
  `;


  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:1.15rem">
      <div class="cal-grid-card primary-surface allow-popover-overflow">
        <div class="cal-top-row">
          <div style="display:flex;align-items:center;gap:0.2rem;min-width:0">
            <h2 style="font-size:1.05rem;font-weight:800;margin:0;color:var(--text-main)">Calendario personal</h2>
          </div>
          <div class="cal-header-actions">
            <span class="subtle-meta-text tabular">${stats.totalMarkedMonth} este mes</span>
            <span class="cal-free-days-pill" title="Días marcados como libre, descanso, vacaciones o festivo">${freeDaysThisMonth} libres</span>
            ${!isCurrentMonthYear ? '<button class="btn btn-tonal cal-today-visible" type="button" id="btn-cal-today">Hoy</button>' : ''}
            <div class="overflow-menu-wrap">
              <button type="button" class="overflow-menu-btn" data-overflow-toggle="cal-actions" aria-label="Opciones del calendario" aria-haspopup="true" aria-expanded="false">
                <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
              </button>
              <div class="overflow-menu-popover" data-overflow-menu="cal-actions" role="menu">
                <button class="overflow-menu-item" type="button" id="btn-cal-payday-rule" role="menuitem">Fecha de cobro automática</button>
                <button class="overflow-menu-item" type="button" id="btn-cal-weather-city" role="menuitem">Ciudad del clima</button>
                <button class="overflow-menu-item" type="button" id="btn-cal-manage-tags" role="menuitem">Gestionar etiquetas</button>
                <button class="overflow-menu-item is-danger" type="button" id="btn-cal-clear-all" role="menuitem" ${stats.totalEntriesAll === 0 ? 'disabled' : ''}>Borrar todo el calendario</button>
              </div>
            </div>
          </div>
        </div>

        <div class="cal-month-bar">
          <button class="icon-btn cal-month-arrow" type="button" id="btn-cal-prev-month" aria-label="Mes anterior">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z"/></svg>
          </button>
          <button class="cal-month-title-btn" type="button" id="btn-cal-month-picker" title="Elegir mes y año">
            ${esc(monthName)} ${year}
          </button>
          <button class="icon-btn cal-month-arrow" type="button" id="btn-cal-next-month" aria-label="Mes siguiente">
            <svg class="ico" viewBox="0 0 24 24" fill="currentColor"><path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z"/></svg>
          </button>
        </div>
        <div class="cal-month-summary-pills" aria-label="Resumen del mes">
          <span class="cal-month-summary-pill is-worked">Trabajados <strong class="tabular">${workedDaysThisMonth}</strong>${monthHours.hours > 0 ? `<small>${monthHours.hours.toLocaleString('es-ES', { maximumFractionDigits: 2 })} h</small>` : ''}</span>
          <span class="cal-month-summary-pill cal-work-streak" title="Días consecutivos con etiqueta de trabajo">Racha <strong class="tabular">${workedStreak}</strong> días</span>
        </div>

        ${vacationCountdownHtml}
        ${paydayCountdownHtml}
        ${nextHolidayHtml}
        <div class="cal-weekdays">
          <div class="cal-weekdays-days">${CALENDAR_WEEKDAY_HEADERS.map(d => `<div class="cal-weekday">${d}</div>`).join('')}</div>
          <span class="cal-weekday cal-week-hours-heading">Horas</span>
        </div>
        <div class="cal-days-grid">
          ${weekRowsHtml.join('')}
        </div>
        ${inspectedDayPanelHtml}
        ${monthUsedTags.length ? `
          <div class="cal-type-legend" aria-label="Etiquetas utilizadas en este mes">
            ${monthUsedTags.map(tag => `<button type="button" class="cal-type-legend-chip cal-tag-legend-chip ${calendarUiState.filterTagId === tag.id ? 'active' : ''}" data-cal-filter-tag="${esc(tag.id)}" data-day-count="${stats.monthCounts.get(tag.id) || 0}" aria-pressed="${calendarUiState.filterTagId === tag.id ? 'true' : 'false'}" style="--tag-color:${esc(tag.color || '#64748B')}" title="Resaltar días: ${esc(tag.name)}">${getCalendarTagIconSvg(tag, 13, tag.color || '#64748B')}<span>${esc(tag.name)}</span><small class="cal-type-legend-count">${stats.monthCounts.get(tag.id) || 0}</small><small class="cal-type-legend-hours" title="Horas registradas en días con esta etiqueta">${(monthTagHours.get(tag.id) || 0).toLocaleString('es-ES', { maximumFractionDigits: 2 })} h</small></button>`).join('')}
          </div>
        ` : ''}

        ${isMultiMode ? `
          <div class="cal-multi-bar" role="region" aria-label="Selección múltiple de días">
            <div class="cal-multi-top">
              <strong class="tabular" style="font-size:0.84rem;color:var(--text-main)">
                ${selectedSet.size} día${selectedSet.size === 1 ? '' : 's'} seleccionado${selectedSet.size === 1 ? '' : 's'}
              </strong>
              <div class="cal-multi-shortcuts">
                <button type="button" class="cal-mini-btn" id="btn-cal-multi-month">Todo el mes</button>
                <button type="button" class="cal-mini-btn" id="btn-cal-multi-weekdays">L–V</button>
                <button type="button" class="cal-mini-btn" id="btn-cal-multi-clear" ${selectedSet.size === 0 ? 'disabled' : ''}>Limpiar</button>
                <button type="button" class="cal-mini-btn" id="btn-cal-multi-done">Listo</button>
              </div>
            </div>
            ${tags.length > 0 ? `
              <div class="cal-paint-strip" role="listbox" aria-label="Etiqueta a aplicar">
                ${tags.map(t => {
                  const sel = calendarUiState.multiTagId === t.id;
                  return `
                    <button type="button"
                      class="cal-paint-chip ${sel ? 'active' : ''}"
                      data-cal-multi-tag="${esc(t.id)}"
                      style="--chip-color:${esc(t.color)}">
                      ${getCalendarTagIconSvg(t, 14, t.color)}
                      <span>${esc(t.name)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : `
              <div style="font-size:0.78rem;color:var(--text-muted)">Crea una etiqueta para poder asignarla en bloque.</div>
            `}
            <div class="cal-multi-actions">
              <button type="button" class="btn btn-primary" id="btn-cal-multi-apply" style="min-height:38px;padding:0.3rem 0.85rem;font-size:0.8rem" ${(selectedSet.size === 0 || !selectedMultiTag) ? 'disabled' : ''}>
                Asignar${selectedMultiTag ? ` «${esc(selectedMultiTag.name)}»` : ''}
              </button>
              <button type="button" class="btn" id="btn-cal-multi-remove-tag" style="min-height:38px;padding:0.3rem 0.75rem;font-size:0.8rem" ${(selectedSet.size === 0 || !selectedMultiTag) ? 'disabled' : ''}>
                Quitar etiqueta
              </button>
              <button type="button" class="btn cal-btn-danger" id="btn-cal-multi-erase" style="min-height:38px;padding:0.3rem 0.75rem;font-size:0.8rem" ${selectedSet.size === 0 ? 'disabled' : ''}>
                Borrar marcas
              </button>
            </div>
          </div>
        ` : ''}
      </div>

      ${warrantiesHtml}

      <div class="cal-collapse-card flat-section ${hoursOpen ? 'is-open' : ''}">
        <button type="button" class="cal-collapse-head" id="btn-cal-toggle-hours" aria-expanded="${hoursOpen ? 'true' : 'false'}">
          <div class="cal-collapse-title-wrap">
            <span class="cal-collapse-title">Conteo de horas</span>
          </div>
          <div class="cal-collapse-right">
            ${hoursOpen ? '' : `<span class="subtle-meta-text tabular">${stats.hoursRange.active ? esc(formatHoursSpanish(activeHoursData.hours)) + ' en tramo' : 'histórico ' + esc(formatHoursSpanish(activeHoursData.hours))}</span>`}
            ${calChevronSvg}
          </div>
        </button>
        ${hoursOpen ? `
          <div class="cal-collapse-body">
            <div class="cal-hours-hero">
              <div style="font-size:0.76rem;font-weight:700;color:var(--text-muted)">
                Horas contabilizadas · ${esc(hoursRangeLabel)}
              </div>
              <div class="cal-hours-value tabular">${esc(formatHoursSpanish(activeHoursData.hours))}</div>
              <div style="font-size:0.78rem;font-weight:600;color:var(--text-muted)" class="tabular">
                ${activeHoursData.countableDays} día${activeHoursData.countableDays === 1 ? '' : 's'} × 7,75 h
              </div>
              <div class="cal-hours-breakdown">
                <span class="cal-hours-pill tabular">${getCalendarToolIconSvg('briefcase', 13, 'var(--primary)')} Trabajados: ${activeHoursData.workedDays}</span>
                <span class="cal-hours-pill tabular">${getCalendarToolIconSvg('holiday', 13, 'var(--rose)')} Festivos: ${activeHoursData.holidayDays}</span>
                ${activeHoursData.bothDays > 0 ? `<span class="cal-hours-pill tabular">Ambos (cuentan 1×): ${activeHoursData.bothDays}</span>` : ''}
              </div>
            </div>

            <div class="cal-range-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <span style="font-size:0.78rem;font-weight:800;color:var(--text-main)">Filtrar tramo de horas</span>
                ${stats.hoursRange.active ? `<button type="button" class="cal-mini-btn" id="btn-cal-hours-range-clear">Ver todo</button>` : ''}
              </div>
              <div class="cal-range-row">
                <div class="cal-range-field">
                  <label for="cal-hours-range-start">Desde</label>
                  <input type="date" id="cal-hours-range-start" value="${esc(calendarUiState.hoursRangeStart || '')}" />
                </div>
                <div class="cal-range-field">
                  <label for="cal-hours-range-end">Hasta</label>
                  <input type="date" id="cal-hours-range-end" value="${esc(calendarUiState.hoursRangeEnd || '')}" />
                </div>
              </div>
              <div class="cal-range-presets">
                <button type="button" class="cal-mini-btn ${!stats.hoursRange.active ? 'active' : ''}" data-cal-hours-preset="ALL">Todo</button>
                <button type="button" class="cal-mini-btn" data-cal-hours-preset="THIS_MONTH">Este mes</button>
                <button type="button" class="cal-mini-btn" data-cal-hours-preset="PREV_MONTH">Mes ant.</button>
                <button type="button" class="cal-mini-btn" data-cal-hours-preset="THIS_YEAR">Año ${year}</button>
                ${stats.tagRange.active ? `<button type="button" class="cal-mini-btn" data-cal-hours-preset="COPY_TAG_RANGE">Mismo tramo</button>` : ''}
              </div>
            </div>
          </div>
        ` : ''}
      </div>

      <div class="cal-collapse-card flat-section ${statsOpen ? 'is-open' : ''}">
        <button type="button" class="cal-collapse-head" id="btn-cal-toggle-stats" aria-expanded="${statsOpen ? 'true' : 'false'}">
          <div class="cal-collapse-title-wrap">
            <span class="cal-collapse-title">Resumen por etiqueta</span>
          </div>
          <div class="cal-collapse-right">
            <span class="subtle-meta-text tabular">${stats.tagRange.active ? `${stats.totalMarkedRange} días marcados en tramo` : `histórico ${stats.totalMarkedAll} días marcados`}</span>
            ${calChevronSvg}
          </div>
        </button>
        ${statsOpen ? `
          <div class="cal-collapse-body">
            <div class="cal-range-box">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <span style="font-size:0.78rem;font-weight:800;color:var(--text-main)">Filtrar por tramo de fechas</span>
                ${stats.tagRange.active ? `<button type="button" class="cal-mini-btn" id="btn-cal-range-clear">Ver todo</button>` : ''}
              </div>
              <div class="cal-range-row">
                <div class="cal-range-field">
                  <label for="cal-range-start">Desde</label>
                  <input type="date" id="cal-range-start" value="${esc(calendarUiState.rangeStart || '')}" />
                </div>
                <div class="cal-range-field">
                  <label for="cal-range-end">Hasta</label>
                  <input type="date" id="cal-range-end" value="${esc(calendarUiState.rangeEnd || '')}" />
                </div>
              </div>
              <div class="cal-range-presets">
                <button type="button" class="cal-mini-btn ${!stats.tagRange.active ? 'active' : ''}" data-cal-range-preset="ALL">Todo</button>
                <button type="button" class="cal-mini-btn" data-cal-range-preset="THIS_MONTH">Este mes</button>
                <button type="button" class="cal-mini-btn" data-cal-range-preset="PREV_MONTH">Mes ant.</button>
                <button type="button" class="cal-mini-btn" data-cal-range-preset="THIS_YEAR">Año ${year}</button>
              </div>
            </div>

            ${calendarUiState.filterTagId ? `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                <span style="font-size:0.76rem;color:var(--text-muted)">Resaltando «${esc(activeFilterTag?.name || '')}» en el calendario</span>
                <button type="button" class="btn" id="btn-cal-clear-filter" style="min-height:36px;padding:0.25rem 0.65rem;font-size:0.76rem">Ver todos</button>
              </div>
            ` : `
              <div style="font-size:0.75rem;color:var(--text-muted)">Toca una categoría para resaltar sus días en el calendario.</div>
            `}
            ${tags.length === 0 ? `
              <div style="font-size:0.84rem;color:var(--text-muted)">Crea etiquetas para ver el recuento total, por tramo, mensual y anual.</div>
            ` : `
              <div class="cal-stats-grid">
                ${tags.map(t => {
                  const allCount = stats.totalCounts.get(t.id) || 0;
                  const rangeCount = stats.rangeCounts.get(t.id) || 0;
                  const yCount = stats.yearCounts.get(t.id) || 0;
                  const primaryCount = stats.tagRange.active ? rangeCount : allCount;
                  const primaryLabel = stats.tagRange.active
                    ? `${rangeCount === 1 ? 'día' : 'días'} en tramo`
                    : `${allCount === 1 ? 'día' : 'días'} en el histórico`;
                  const subText = stats.tagRange.active
                    ? `${allCount} en el histórico`
                    : `${yCount} en ${year}`;
                  const isActive = calendarUiState.filterTagId === t.id;
                  return `
                    <button type="button"
                      class="cal-stat-tile ${isActive ? 'active' : ''}"
                      data-cal-filter-tag="${esc(t.id)}"
                      style="--tile-color:${esc(t.color)}">
                      <div class="cal-stat-head">
                        <span style="display:inline-flex;align-items:center;gap:0.35rem;min-width:0">
                          ${getCalendarTagIconSvg(t, 14, t.color)}
                          <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.name)}</span>
                        </span>
                      </div>
                      <div class="cal-stat-count tabular">${primaryCount} <span style="font-size:0.75rem;font-weight:600;color:var(--text-muted)">${primaryLabel}</span></div>
                      <div class="cal-stat-sub tabular">${subText}</div>
                    </button>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        ` : ''}
      </div>

    </div>
  `;

  if (window.__monthSlideDirection) { animateMonthChange(container, window.__monthSlideDirection); window.__monthSlideDirection = 0; }
  document.getElementById('btn-cal-prev-month').onclick = () => {
    if (calendarUiState.month === 0) {
      calendarUiState.month = 11;
      calendarUiState.year = Math.max(1970, calendarUiState.year - 1);
    } else {
      calendarUiState.month--;
    }
    window.__monthSlideDirection = -1;
    renderCalendarTab();
  };

  document.getElementById('btn-cal-next-month').onclick = () => {
    if (calendarUiState.month === 11) {
      calendarUiState.month = 0;
      calendarUiState.year = Math.min(2100, calendarUiState.year + 1);
    } else {
      calendarUiState.month++;
    }
    window.__monthSlideDirection = 1;
    renderCalendarTab();
  };

  const todayBtn = document.getElementById('btn-cal-today');
  if (todayBtn) {
    todayBtn.onclick = () => {
      const n = new Date();
      calendarUiState.year = n.getFullYear();
      calendarUiState.month = n.getMonth();
      renderCalendarTab();
    };
  }

  document.getElementById('btn-cal-month-picker').onclick = openCalendarMonthPickerModal;
  document.getElementById('btn-cal-payday-rule').onclick = () => openCalendarPaydayRuleModal();
  document.getElementById('btn-cal-manage-tags').onclick = () => openCalendarTagsManagerModal();
  const clearAllBtn = document.getElementById('btn-cal-clear-all');
  if (clearAllBtn) {
    clearAllBtn.onclick = () => {
      if (Object.keys(calendarState.days || {}).length === 0) return;
      showConfirmDialog({
        title: 'Borrar todo el calendario',
        message: 'Se borrarán todos los días marcados, colores y notas de todos los meses. Tus etiquetas personalizadas y tus garantías/renovaciones se conservarán.',
        confirmLabel: 'Borrar todo',
        isDestructive: true,
        onConfirm: () => {
          if (typeof saveSafetySnapshot === 'function') saveSafetySnapshot('antes de borrar todo el calendario');
          const beforeClearAll = clone(calendarState);
          calendarState.days = {};
          calendarUiState.filterTagId = null;
          calendarUiState.selectedDates = [];
          saveCalendarState(true);
          renderCalendarTab();
          showCalendarUndoToast('Todos los días del calendario han sido borrados', beforeClearAll);
        }
      });
    };
  }

  const multiMonthBtn = document.getElementById('btn-cal-multi-month');
  if (multiMonthBtn) {
    multiMonthBtn.onclick = () => {
      const next = new Set(calendarUiState.selectedDates || []);
      for (let d = 1; d <= daysInMonth; d++) next.add(formatIsoDateLocal(year, month, d));
      calendarUiState.selectedDates = Array.from(next).sort();
      renderCalendarTab();
    };
  }
  const multiWeekdaysBtn = document.getElementById('btn-cal-multi-weekdays');
  if (multiWeekdaysBtn) {
    multiWeekdaysBtn.onclick = () => {
      const next = new Set(calendarUiState.selectedDates || []);
      for (let d = 1; d <= daysInMonth; d++) {
        const dow = new Date(year, month, d).getDay();
        if (dow >= 1 && dow <= 5) next.add(formatIsoDateLocal(year, month, d));
      }
      calendarUiState.selectedDates = Array.from(next).sort();
      renderCalendarTab();
    };
  }
  const multiClearBtn = document.getElementById('btn-cal-multi-clear');
  if (multiClearBtn) {
    multiClearBtn.onclick = () => {
      calendarUiState.selectedDates = [];
      renderCalendarTab();
    };
  }
  const multiDoneBtn = document.getElementById('btn-cal-multi-done');
  if (multiDoneBtn) {
    multiDoneBtn.onclick = () => {
      calendarUiState.brushMode = 'EDIT';
      calendarUiState.selectedDates = [];
      renderCalendarTab();
    };
  }
  container.querySelectorAll('[data-cal-multi-tag]').forEach(btn => {
    btn.onclick = () => {
      calendarUiState.multiTagId = btn.dataset.calMultiTag;
      renderCalendarTab();
    };
  });
  const multiApplyBtn = document.getElementById('btn-cal-multi-apply');
  if (multiApplyBtn) multiApplyBtn.onclick = () => applyTagToSelectedCalendarDays('ADD');
  const multiRemoveTagBtn = document.getElementById('btn-cal-multi-remove-tag');
  if (multiRemoveTagBtn) multiRemoveTagBtn.onclick = () => applyTagToSelectedCalendarDays('REMOVE');
  const multiEraseBtn = document.getElementById('btn-cal-multi-erase');
  if (multiEraseBtn) multiEraseBtn.onclick = () => applyTagToSelectedCalendarDays('CLEAR');

  const toggleWarrantiesBtn = document.getElementById('btn-cal-toggle-warranties');
  if (toggleWarrantiesBtn) {
    toggleWarrantiesBtn.onclick = () => {
      calendarUiState.warrantiesExpanded = !calendarUiState.warrantiesExpanded;
      renderCalendarTab();
    };
  }
  const addWarrantyBtn = document.getElementById('btn-cal-warranty-add');
  if (addWarrantyBtn) {
    addWarrantyBtn.onclick = () => {
      if (guardCalendarEdit('añadir garantías o renovaciones')) return;
      const name = String(document.getElementById('cal-warranty-name')?.value || '').trim();
      const date = String(document.getElementById('cal-warranty-date')?.value || '');
      if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        showToast('Escribí el nombre y la fecha de vencimiento');
        return;
      }
      const next = normalizeCalendarWarranty({
        id: uid('war'), name, date,
        kind: document.getElementById('cal-warranty-kind')?.value,
        remindDays: Number(document.getElementById('cal-warranty-remind')?.value) || 0,
        note: document.getElementById('cal-warranty-note')?.value || ''
      });
      if (!next) { showToast('Revisá el nombre y la fecha'); return; }
      calendarState.warranties = normalizeCalendarWarranties([...(calendarState.warranties || []), next]);
      saveCalendarState(true);
      renderCalendarTab();
      showToast(`«${next.name}» guardada: vence el ${formatShortIsoSpanish(next.date)}`);
    };
  }
  container.querySelectorAll('[data-cal-warranty-del]').forEach(btn => {
    btn.onclick = () => {
      if (guardCalendarEdit('eliminar garantías o renovaciones')) return;
      const beforeWarranty = clone(calendarState);
      calendarState.warranties = (calendarState.warranties || [])
        .filter(w => w.id !== btn.dataset.calWarrantyDel);
      saveCalendarState(true);
      renderCalendarTab();
      showCalendarUndoToast('Eliminada', beforeWarranty);
    };
  });
  const toggleHoursBtn = document.getElementById('btn-cal-toggle-hours');
  if (toggleHoursBtn) {
    toggleHoursBtn.onclick = () => {
      calendarUiState.hoursExpanded = !calendarUiState.hoursExpanded;
      renderCalendarTab();
    };
  }

  const toggleStatsBtn = document.getElementById('btn-cal-toggle-stats');
  if (toggleStatsBtn) {
    toggleStatsBtn.onclick = () => {
      calendarUiState.statsExpanded = !calendarUiState.statsExpanded;
      renderCalendarTab();
    };
  }

  const rangeStartEl = document.getElementById('cal-range-start');
  if (rangeStartEl) {
    rangeStartEl.onchange = e => {
      calendarUiState.rangeStart = e.target.value || '';
      renderCalendarTab();
    };
  }
  const rangeEndEl = document.getElementById('cal-range-end');
  if (rangeEndEl) {
    rangeEndEl.onchange = e => {
      calendarUiState.rangeEnd = e.target.value || '';
      renderCalendarTab();
    };
  }
  const rangeClearBtn = document.getElementById('btn-cal-range-clear');
  if (rangeClearBtn) {
    rangeClearBtn.onclick = () => {
      calendarUiState.rangeStart = '';
      calendarUiState.rangeEnd = '';
      renderCalendarTab();
    };
  }
  container.querySelectorAll('[data-cal-range-preset]').forEach(btn => {
    btn.onclick = () => {
      const p = btn.dataset.calRangePreset;
      if (p === 'ALL') {
        calendarUiState.rangeStart = '';
        calendarUiState.rangeEnd = '';
      } else if (p === 'THIS_MONTH') {
        const b = getMonthPresetBounds(year, month);
        calendarUiState.rangeStart = b.start;
        calendarUiState.rangeEnd = b.end;
      } else if (p === 'PREV_MONTH') {
        const pm = month === 0 ? 11 : month - 1;
        const py = month === 0 ? year - 1 : year;
        const b = getMonthPresetBounds(py, pm);
        calendarUiState.rangeStart = b.start;
        calendarUiState.rangeEnd = b.end;
      } else if (p === 'THIS_YEAR') {
        calendarUiState.rangeStart = `${year}-01-01`;
        calendarUiState.rangeEnd = `${year}-12-31`;
      }
      renderCalendarTab();
    };
  });

  const hoursRangeStartEl = document.getElementById('cal-hours-range-start');
  if (hoursRangeStartEl) {
    hoursRangeStartEl.onchange = e => {
      calendarUiState.hoursRangeStart = e.target.value || '';
      renderCalendarTab();
    };
  }
  const hoursRangeEndEl = document.getElementById('cal-hours-range-end');
  if (hoursRangeEndEl) {
    hoursRangeEndEl.onchange = e => {
      calendarUiState.hoursRangeEnd = e.target.value || '';
      renderCalendarTab();
    };
  }
  const hoursRangeClearBtn = document.getElementById('btn-cal-hours-range-clear');
  if (hoursRangeClearBtn) {
    hoursRangeClearBtn.onclick = () => {
      calendarUiState.hoursRangeStart = '';
      calendarUiState.hoursRangeEnd = '';
      renderCalendarTab();
    };
  }
  container.querySelectorAll('[data-cal-hours-preset]').forEach(btn => {
    btn.onclick = () => {
      const p = btn.dataset.calHoursPreset;
      if (p === 'ALL') {
        calendarUiState.hoursRangeStart = '';
        calendarUiState.hoursRangeEnd = '';
      } else if (p === 'THIS_MONTH') {
        const b = getMonthPresetBounds(year, month);
        calendarUiState.hoursRangeStart = b.start;
        calendarUiState.hoursRangeEnd = b.end;
      } else if (p === 'PREV_MONTH') {
        const pm = month === 0 ? 11 : month - 1;
        const py = month === 0 ? year - 1 : year;
        const b = getMonthPresetBounds(py, pm);
        calendarUiState.hoursRangeStart = b.start;
        calendarUiState.hoursRangeEnd = b.end;
      } else if (p === 'THIS_YEAR') {
        calendarUiState.hoursRangeStart = `${year}-01-01`;
        calendarUiState.hoursRangeEnd = `${year}-12-31`;
      } else if (p === 'COPY_TAG_RANGE') {
        calendarUiState.hoursRangeStart = calendarUiState.rangeStart;
        calendarUiState.hoursRangeEnd = calendarUiState.rangeEnd;
      }
      renderCalendarTab();
    };
  });

  const clearFilterBtn = document.getElementById('btn-cal-clear-filter');
  if (clearFilterBtn) {
    clearFilterBtn.onclick = () => {
      calendarUiState.filterTagId = null;
      renderCalendarTab();
    };
  }

  container.querySelectorAll('[data-cal-date]').forEach(btn => {
    btn.onclick = () => handleCalendarDayTap(btn.dataset.calDate);
  });

  container.querySelectorAll('[data-cal-filter-tag]').forEach(btn => {
    btn.onclick = () => {
      const tid = btn.dataset.calFilterTag;
      calendarUiState.filterTagId = calendarUiState.filterTagId === tid ? null : tid;
      renderCalendarTab();
    };
  });
    container.querySelectorAll('[data-cal-edit-row]').forEach(btn => {
    btn.onclick = () => {
      if (calendarReadOnly()) {
        calendarUiState.inspectedDate = btn.dataset.calEditRow;
        renderCalendarTab();
        return;
      }
      openCalendarDayModal(btn.dataset.calEditRow);
    };
  });


}


