/* v159 + v251: clima junto a los turnos del calendario.
   Capa visual aditiva con Open-Meteo (sin clave). Ciudad configurable
   (v251): Barcelona por defecto; se puede buscar otra ciudad o usar
   la ubicación del móvil solo al tocar el botón (nunca sola). La
   ciudad elegida viaja en la nube de la cuenta y en la copia. Si la
   API falla, simplemente no se muestra clima o se conserva una
   caché reciente de esa ciudad. */
(() => {
  'use strict';

  const DEFAULT_LOCATION = { name: 'Barcelona', latitude: 41.3874, longitude: 2.1686, timezone: 'Europe/Madrid' };
  const CITY_KEY = 'economia-weather-city-v251';
  const CACHE_TTL_MS = 3 * 60 * 60 * 1000;
  const CACHE_MAX_STALE_MS = 24 * 60 * 60 * 1000;
  const RETRY_MS = 15 * 60 * 1000;

  function sanitizeWeatherCity(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const latitude = Number(raw.latitude);
    const longitude = Number(raw.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
        || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    const timezone = /^[A-Za-z_]+\/[A-Za-z_+-]+$/.test(String(raw.timezone || ''))
      ? String(raw.timezone) : 'Europe/Madrid';
    return {
      name: String(raw.name || 'Ciudad').trim().slice(0, 60) || 'Ciudad',
      latitude: Math.round(latitude * 10000) / 10000,
      longitude: Math.round(longitude * 10000) / 10000,
      timezone
    };
  }
  function buildWeatherApiUrl(location) {
    const loc = sanitizeWeatherCity(location) || DEFAULT_LOCATION;
    return 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${loc.latitude}&longitude=${loc.longitude}`
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      + `&timezone=${encodeURIComponent(loc.timezone)}&past_days=7&forecast_days=16`;
  }
  function parseGeocodingResults(data) {
    const results = data && Array.isArray(data.results) ? data.results : [];
    return results.slice(0, 6).map(r => sanitizeWeatherCity({
      name: [r?.name, r?.admin1, r?.country].filter(Boolean).join(', '),
      latitude: r?.latitude, longitude: r?.longitude, timezone: r?.timezone
    })).filter(Boolean);
  }
  const API_URL = buildWeatherApiUrl(DEFAULT_LOCATION);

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
    module.exports = { weatherInfo, sanitizeDay, sanitizeDays, parseOpenMeteo, weatherText, API_URL,
      sanitizeWeatherCity, buildWeatherApiUrl, parseGeocodingResults, DEFAULT_LOCATION };
  }
  if (typeof document === 'undefined') return;

  let weatherByDate = {};
  let cacheFetchedAt = 0;
  let cacheLoaded = false;
  let currentLocation = (() => {
    try { return sanitizeWeatherCity(JSON.parse(localStorage.getItem(CITY_KEY) || 'null')) || DEFAULT_LOCATION; }
    catch (_) { return DEFAULT_LOCATION; }
  })();
  const cacheKey = () => `economia-calendar-weather-v251-${currentLocation.latitude.toFixed(3)}-${currentLocation.longitude.toFixed(3)}`;
  let fetchPromise = null;
  let lastAttemptAt = 0;
  let observer = null;
  let scheduled = false;

  function readCache() {
    if (cacheLoaded) return;
    cacheLoaded = true;
    try {
      const raw = JSON.parse(localStorage.getItem(cacheKey()) || 'null');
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
      localStorage.setItem(cacheKey(), JSON.stringify({ fetchedAt: cacheFetchedAt, days }));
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
        const response = await fetch(buildWeatherApiUrl(currentLocation), {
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
    const title = `${cell.dataset.calWeatherBaseTitle} · Clima en ${currentLocation.name}: ${weatherText(day)}`;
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
        + `<span><strong>${info.label}</strong><small>${currentLocation.name} · ${day.max}° / ${day.min}°${day.rain === null ? '' : ` · lluvia ${day.rain}%`}</small></span>`;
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
      if (grid) {
        if (!source) {
          source = document.createElement('div');
          source.className = 'cal-weather-source';
          grid.insertAdjacentElement('afterend', source);
        }
        const label = decorated > 0
          ? `Clima en ${currentLocation.name} · Open-Meteo`
          : `Clima: ${currentLocation.name}`;
        const sig = `${label}|${currentLocation.latitude},${currentLocation.longitude}`;
        if (source.dataset.sig !== sig) {
          source.dataset.sig = sig;
          source.innerHTML = '';
          const span = document.createElement('span');
          span.textContent = label;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cal-weather-city-btn';
          btn.textContent = 'Cambiar ciudad';
          btn.onclick = openWeatherCityPicker;
          source.append(span, btn);
        }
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

  function applyWeatherCity(city) {
    const clean = sanitizeWeatherCity(city);
    if (!clean) return;
    currentLocation = clean;
    try { localStorage.setItem(CITY_KEY, JSON.stringify(clean)); } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('uiSession');
    weatherByDate = {};
    cacheFetchedAt = 0;
    cacheLoaded = false;
    lastAttemptAt = 0;
    document.querySelectorAll('#tab-calendario .cal-day-cell').forEach(clearCellWeather);
    scheduleDecorate();
  }

  function openWeatherCityPicker() {
    document.getElementById('v251-weather-city-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v251-weather-city-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Ciudad del clima');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:1rem';
    overlay.innerHTML = `<div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(480px,100%);max-height:86vh;display:flex;flex-direction:column;padding:.9rem;box-shadow:var(--shadow-md)">
      <strong>🌤️ Ciudad del clima</strong>
      <p style="margin:.45rem 0;color:var(--text-muted);font-size:.86rem">Ahora: ${currentLocation.name.replace(/</g, '&lt;')}. Buscá otra ciudad o usá tu ubicación; queda guardada en tu cuenta.</p>
      <div style="display:flex;gap:.45rem;flex-wrap:wrap">
        <input id="v251-city-query" class="input" type="search" maxlength="60" style="flex:1;min-width:160px" placeholder="Ej. Buenos Aires, Madrid, Girona" aria-label="Buscar ciudad" />
        <button type="button" class="btn btn-primary" id="v251-city-search">Buscar</button>
      </div>
      <div id="v251-city-results" style="overflow-y:auto;margin-top:.6rem;font-size:.9rem"></div>
      <div style="display:flex;gap:.5rem;justify-content:space-between;margin-top:.8rem;flex-wrap:wrap">
        <button type="button" class="btn btn-tonal" id="v251-city-geo">📍 Usar mi ubicación</button>
        <span style="display:flex;gap:.5rem">
          <button type="button" class="btn btn-ghost" id="v251-city-default">Barcelona</button>
          <button type="button" class="btn btn-ghost" id="v251-city-close">Cerrar</button>
        </span>
      </div>
    </div>`;
    document.body.appendChild(overlay);
    const resultsEl = overlay.querySelector('#v251-city-results');
    const queryEl = overlay.querySelector('#v251-city-query');
    const close = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    overlay.querySelector('#v251-city-close').onclick = close;
    overlay.querySelector('#v251-city-default').onclick = () => { applyWeatherCity(DEFAULT_LOCATION); close(); };
    overlay.querySelector('#v251-city-geo').onclick = () => {
      if (!navigator.geolocation) { resultsEl.textContent = 'Este dispositivo no ofrece ubicación.'; return; }
      resultsEl.textContent = 'Pidiendo tu ubicación…';
      navigator.geolocation.getCurrentPosition(pos => {
        applyWeatherCity({ name: 'Mi ubicación', latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid' });
        close();
      }, () => { resultsEl.textContent = 'No se pudo obtener tu ubicación. Buscá la ciudad a mano.'; },
      { timeout: 10000, maximumAge: 600000 });
    };
    const search = async () => {
      const q = queryEl.value.trim();
      if (q.length < 2) { resultsEl.textContent = 'Escribí al menos 2 letras.'; return; }
      resultsEl.textContent = 'Buscando…';
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeout = controller ? setTimeout(() => controller.abort(), 8000) : null;
      try {
        const url = 'https://geocoding-api.open-meteo.com/v1/search?name='
          + encodeURIComponent(q) + '&count=6&language=es&format=json';
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: controller ? controller.signal : undefined
        });
        if (!response.ok) throw new Error(String(response.status));
        const cities = parseGeocodingResults(await response.json());
        if (!cities.length) { resultsEl.textContent = 'No encontré esa ciudad. Probá con otro nombre.'; return; }
        resultsEl.innerHTML = '';
        cities.forEach(city => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-ghost';
          btn.style.cssText = 'display:block;width:100%;text-align:left;margin:.25rem 0';
          btn.textContent = city.name;
          btn.onclick = () => { applyWeatherCity(city); close(); };
          resultsEl.appendChild(btn);
        });
      } catch (_) {
        resultsEl.textContent = 'No se pudo buscar ahora (conexión). Probá de nuevo en un rato.';
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    };
    overlay.querySelector('#v251-city-search').onclick = search;
    queryEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    setTimeout(() => queryEl.focus(), 30);
  }

  function start() {
    const section = document.getElementById('tab-calendario');
    if (!section) return;
    observer = new MutationObserver(scheduleDecorate);
    observer.observe(section, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('click', e => {
      if (e.target.closest?.('#btn-cal-weather-city')) openWeatherCityPicker();
    });
    window.addEventListener('economia-weather-city', () => {
      try {
        const next = sanitizeWeatherCity(JSON.parse(localStorage.getItem(CITY_KEY) || 'null'));
        if (next && (next.latitude !== currentLocation.latitude
            || next.longitude !== currentLocation.longitude || next.name !== currentLocation.name)) {
          currentLocation = next;
          weatherByDate = {};
          cacheFetchedAt = 0;
          cacheLoaded = false;
          lastAttemptAt = 0;
          scheduleDecorate();
        }
      } catch (_) {}
    });
    scheduleDecorate();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
