/* v159: clima junto a los turnos del calendario.
   Capa visual aditiva con Open-Meteo (sin clave) para Barcelona:
   no pide ubicación ni permisos, no modifica cálculos, datos del
   calendario ni sincronización. Si la API falla, simplemente no
   se muestra clima o se conserva una caché reciente. */
(() => {
  'use strict';

  const LOCATION = { name: 'Barcelona', latitude: 41.3874, longitude: 2.1686 };
  const TIME_ZONE = 'Europe/Madrid';
  const CACHE_KEY = 'economia-calendar-weather-v159-barcelona';
  const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
  const CACHE_MAX_STALE_MS = 24 * 60 * 60 * 1000;
  const RETRY_MS = 15 * 60 * 1000;
  const API_URL = 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${LOCATION.latitude}&longitude=${LOCATION.longitude}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    + `&timezone=${encodeURIComponent(TIME_ZONE)}&past_days=7&forecast_days=16`;

  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const finiteOrNull = value => {
    const n = Number(value);
    return value !== null && value !== '' && Number.isFinite(n) ? n : null;
  };

  function weatherInfo(code) {
    const c = Number(code);
    if (c === 0) return { kind: 'sun', label: 'Despejado' };
    if (c === 1) return { kind: 'partly', label: 'Mayormente despejado' };
    if (c === 2) return { kind: 'partly', label: 'Parcialmente nublado' };
    if (c === 3) return { kind: 'cloud', label: 'Nublado' };
    if (c === 45 || c === 48) return { kind: 'fog', label: 'Niebla' };
    if ([51, 53, 55].includes(c)) return { kind: 'drizzle', label: 'Llovizna' };
    if ([56, 57].includes(c)) return { kind: 'drizzle', label: 'Llovizna helada' };
    if ([61, 63, 65].includes(c)) return { kind: 'rain', label: 'Lluvia' };
    if ([66, 67].includes(c)) return { kind: 'rain', label: 'Lluvia helada' };
    if ([71, 73, 75, 77].includes(c)) return { kind: 'snow', label: 'Nieve' };
    if ([80, 81, 82].includes(c)) return { kind: 'rain', label: 'Chubascos' };
    if ([85, 86].includes(c)) return { kind: 'snow', label: 'Chubascos de nieve' };
    if (c === 95) return { kind: 'storm', label: 'Tormenta' };
    if (c === 96 || c === 99) return { kind: 'storm', label: 'Tormenta con granizo' };
    return { kind: 'cloud', label: 'Clima variable' };
  }

  function sanitizeDay(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const code = finiteOrNull(raw.code);
    const max = finiteOrNull(raw.max);
    const min = finiteOrNull(raw.min);
    if (code === null || max === null || min === null) return null;
    const rainRaw = finiteOrNull(raw.rain);
    return {
      code: Math.round(code),
      max: Math.round(max),
      min: Math.round(min),
      rain: rainRaw === null ? null : Math.max(0, Math.min(100, Math.round(rainRaw)))
    };
  }

  function sanitizeDays(raw) {
    const days = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return days;
    Object.entries(raw).slice(0, 40).forEach(([iso, value]) => {
      if (!ISO_RE.test(iso)) return;
      const day = sanitizeDay(value);
      if (day) days[iso] = day;
    });
    return days;
  }

  function parseOpenMeteo(data) {
    const daily = data && typeof data === 'object' ? data.daily : null;
    if (!daily || !Array.isArray(daily.time)) return {};
    const codes = Array.isArray(daily.weather_code) ? daily.weather_code : daily.weathercode;
    const maxes = daily.temperature_2m_max;
    const mins = daily.temperature_2m_min;
    const rains = daily.precipitation_probability_max;
    if (!Array.isArray(codes) || !Array.isArray(maxes) || !Array.isArray(mins)) return {};
    const days = {};
    daily.time.slice(0, 40).forEach((iso, index) => {
      if (!ISO_RE.test(String(iso || ''))) return;
      const day = sanitizeDay({
        code: codes[index],
        max: maxes[index],
        min: mins[index],
        rain: Array.isArray(rains) ? rains[index] : null
      });
      if (day) days[iso] = day;
    });
    return days;
  }

  function weatherText(day) {
    const info = weatherInfo(day.code);
    const rain = day.rain === null ? '' : ` · lluvia ${day.rain}%`;
    return `${info.label} · ${day.max}°/${day.min}°${rain}`;
  }

  function weatherIconSvg(kind) {
    const cloud = '<path d="M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.2 12 3.5 3.5 0 0 0 7 18Z"/>';
    const paths = {
      sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
      partly: '<circle cx="8" cy="8" r="2.7"/><path d="M8 2.8v1.7M2.8 8h1.7M4.3 4.3l1.2 1.2M11.7 4.3l-1.2 1.2"/><path d="M9 20h8a3.7 3.7 0 0 0 .5-7.36A5.4 5.4 0 0 0 7.2 14 3.2 3.2 0 0 0 9 20Z"/>',
      cloud,
      fog: cloud + '<path d="M5 21h14M7 17.8h10"/>',
      drizzle: cloud + '<path d="M8 20.2h.01M12 21h.01M16 20.2h.01"/>',
      rain: cloud + '<path d="m8.5 19-1 2.2M12.5 19l-1 2.2M16.5 19l-1 2.2"/>',
      snow: cloud + '<path d="M8 20.4h.01M12 21.2h.01M16 20.4h.01"/>',
      storm: cloud + '<path d="m12.6 16.8-2.2 3h2l-1.2 2.4 3.4-3.7h-2.1l1-1.7z"/>'
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[kind] || paths.cloud}</svg>`;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { weatherInfo, sanitizeDay, sanitizeDays, parseOpenMeteo, weatherText, API_URL };
  }
  if (typeof document === 'undefined') return;

  let weatherByDate = {};
  let cacheFetchedAt = 0;
  let cacheLoaded = false;
  let fetchPromise = null;
  let lastAttemptAt = 0;
  let observer = null;
  let scheduled = false;

  function readCache() {
    if (cacheLoaded) return;
    cacheLoaded = true;
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      const fetchedAt = finiteOrNull(raw?.fetchedAt);
      const days = sanitizeDays(raw?.days);
      if (fetchedAt && Date.now() - fetchedAt <= CACHE_MAX_STALE_MS && Object.keys(days).length) {
        weatherByDate = days;
        cacheFetchedAt = fetchedAt;
      }
    } catch (_) {}
  }

  function saveCache(days) {
    cacheFetchedAt = Date.now();
    weatherByDate = days;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ fetchedAt: cacheFetchedAt, days }));
    } catch (_) {}
  }

  function localIso(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function visibleDatesAreInForecastRange(cells) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 7);
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 15);
    const startIso = localIso(start);
    const endIso = localIso(end);
    return cells.some(cell => {
      const iso = cell.dataset.calDate || '';
      return iso >= startIso && iso <= endIso;
    });
  }

  async function fetchWeather() {
    if (fetchPromise) return fetchPromise;
    if (Date.now() - lastAttemptAt < RETRY_MS && cacheFetchedAt) return null;
    if (!cacheFetchedAt && Date.now() - lastAttemptAt < RETRY_MS) return null;
    lastAttemptAt = Date.now();
    fetchPromise = (async () => {
      let timer = null;
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (controller) timer = setTimeout(() => controller.abort(), 8000);
        const response = await fetch(API_URL, {
          headers: { Accept: 'application/json' },
          signal: controller?.signal
        });
        if (!response.ok) return null;
        const days = parseOpenMeteo(await response.json());
        if (!Object.keys(days).length) return null;
        saveCache(days);
        return days;
      } catch (_) {
        return null;
      } finally {
        if (timer) clearTimeout(timer);
        fetchPromise = null;
      }
    })();
    return fetchPromise;
  }

  function calendarIsVisible(section) {
    return Boolean(section)
      && !section.classList.contains('hidden')
      && !document.body.classList.contains('app-gated')
      && !document.body.classList.contains('app-lock-active');
  }

  function decorateCell(cell, day) {
    const badges = cell.querySelector('.cal-day-badges');
    if (!badges) return false;
    const info = weatherInfo(day.code);
    const signature = `${day.code}:${day.max}:${day.min}:${day.rain ?? ''}`;
    let weather = badges.querySelector(':scope > .cal-weather');
    if (!weather) {
      weather = document.createElement('span');
      weather.className = 'cal-weather';
      weather.setAttribute('aria-hidden', 'true');
      badges.prepend(weather);
    }
    if (weather.dataset.signature !== signature) {
      weather.dataset.signature = signature;
      weather.className = `cal-weather is-${info.kind}`;
      weather.innerHTML = `${weatherIconSvg(info.kind)}<strong>${day.max}°</strong><span class="cal-weather-min">/${day.min}°</span>`;
    }
    cell.classList.add('has-weather');
    if (!cell.dataset.calWeatherBaseTitle) cell.dataset.calWeatherBaseTitle = cell.title || '';
    const title = `${cell.dataset.calWeatherBaseTitle} · Clima en ${LOCATION.name}: ${weatherText(day)}`;
    if (cell.title !== title) cell.title = title;
    if (cell.getAttribute('aria-label') !== title) cell.setAttribute('aria-label', title);
    return true;
  }

  function clearCellWeather(cell) {
    cell.querySelector('.cal-day-badges > .cal-weather')?.remove();
    cell.classList.remove('has-weather');
    if (cell.dataset.calWeatherBaseTitle) {
      cell.title = cell.dataset.calWeatherBaseTitle;
      cell.removeAttribute('aria-label');
      delete cell.dataset.calWeatherBaseTitle;
    }
  }

  function decorateInspectedDay(section) {
    const panel = section.querySelector('.cal-inspected-day-panel');
    if (!panel) return;
    const iso = panel.querySelector('[data-cal-edit-row]')?.dataset.calEditRow || '';
    const day = weatherByDate[iso];
    let detail = panel.querySelector(':scope > .cal-weather-detail');
    if (!day) {
      detail?.remove();
      return;
    }
    const info = weatherInfo(day.code);
    const signature = `${iso}:${day.code}:${day.max}:${day.min}:${day.rain ?? ''}`;
    if (!detail) {
      detail = document.createElement('div');
      detail.className = 'cal-weather-detail';
      panel.querySelector('.cal-inspected-day-head')?.insertAdjacentElement('afterend', detail);
    }
    if (detail.dataset.signature !== signature) {
      detail.dataset.signature = signature;
      detail.innerHTML = `<span class="cal-weather-detail-icon is-${info.kind}">${weatherIconSvg(info.kind)}</span>`
        + `<span><strong>${info.label}</strong><small>${LOCATION.name} · ${day.max}° / ${day.min}°${day.rain === null ? '' : ` · lluvia ${day.rain}%`}</small></span>`;
    }
  }

  function decorateNow() {
    const section = document.getElementById('tab-calendario');
    if (!calendarIsVisible(section)) return;
    const cells = Array.from(section.querySelectorAll('.cal-day-cell[data-cal-date]'));
    if (!cells.length) return;

    readCache();
    const cacheIsFresh = cacheFetchedAt && Date.now() - cacheFetchedAt < CACHE_TTL_MS;
    if (!cacheIsFresh && visibleDatesAreInForecastRange(cells)) {
      fetchWeather().then(days => { if (days) scheduleDecorate(); });
    }

    if (observer) observer.disconnect();
    try {
      let decorated = 0;
      cells.forEach(cell => {
        const day = weatherByDate[cell.dataset.calDate];
        if (day && decorateCell(cell, day)) decorated += 1;
        else clearCellWeather(cell);
      });
      decorateInspectedDay(section);

      const grid = section.querySelector('.cal-days-grid');
      let source = section.querySelector(':scope .cal-weather-source');
      if (decorated > 0 && grid) {
        if (!source) {
          source = document.createElement('div');
          source.className = 'cal-weather-source';
          grid.insertAdjacentElement('afterend', source);
        }
        const text = `Clima en ${LOCATION.name} · Open-Meteo`;
        if (source.textContent !== text) source.textContent = text;
      } else {
        source?.remove();
      }
    } finally {
      if (observer) {
        observer.observe(section, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
      }
    }
  }

  function scheduleDecorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { decorateNow(); } catch (_) {}
    });
  }

  function start() {
    const section = document.getElementById('tab-calendario');
    if (!section) return;
    observer = new MutationObserver(scheduleDecorate);
    observer.observe(section, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    scheduleDecorate();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
