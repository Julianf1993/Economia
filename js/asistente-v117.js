/* Asistente interno v196 (sin carruseles; base v160 modo papel; base v159 calendario con clima; base v158 burbuja IA arrastrable que se pega al borde; base v157 historial visual de cambios; base v156 (con clave de Google en Ajustes, toda orden va primero a Gemini; el parser local solo actúa sin clave; si Gemini falla se muestra el error; base v145/v144/v139/v137/v124): órdenes en español sobre los datos reales de la app.
   v146: chat a pantalla completa, degradado según avatar, hora y separador de día, avatar animado al pensar, burbujas con acento, confirmación en tarjeta, indicador con avatar y avatar estilo imagen 3D.
   v145: dictado por voz, historial local persistente y «deshacé lo último».
   Capa aditiva: reutiliza guardado, sincronización y deshacer existentes.
   No inventa importes: si falta un dato, lo pide con ejemplos. */
(() => {
  'use strict';

  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const cap = s => { const t = String(s || '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };
  const cleanName = s => cap(String(s || '').replace(/^(el|la|los|las|un|una|de|del)\s+/i, '').replace(/[«»"']/g, '').trim().slice(0, 60));

  /* ---------- Parser (puro, testeable en Node) ---------- */
  function parseAmountToken(tok) {
    if (!tok) return null;
    let t = String(tok).replace(/[€$]/g, '').trim();
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d+,\d+$/.test(t)) t = t.replace(',', '.');
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }
  const AMT = '(\\d[\\d.]*(?:,\\d+)?)\\s*(?:€|euros?|eur)?';
  const MONTHS = { enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11 };

  const NUM_WORDS = { cero:0, un:1, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10,
    once:11, doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19, veinte:20,
    veintiuno:21, veintidos:22, veintitres:23, veinticuatro:24, veinticinco:25, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29,
    treinta:30, cuarenta:40, cincuenta:50, sesenta:60, setenta:70, ochenta:80, noventa:90, cien:100, ciento:100,
    doscientos:200, doscientas:200, trescientos:300, trescientas:300, cuatrocientos:400, cuatrocientas:400,
    quinientos:500, quinientas:500, seiscientos:600, seiscientas:600, setecientos:700, setecientas:700,
    ochocientos:800, ochocientas:800, novecientos:900, novecientas:900 };
  /* «mil quinientos», «dos mil», «cincuenta» -> dígitos, antes de parsear. */
  function wordsToNumbers(text) {
    const toks = text.split(' ');
    const out = [];
    let i = 0;
    while (i < toks.length) {
      if ((toks[i] === 'un' || toks[i] === 'una') && !['mil','millon','millones','euros','euro'].includes(toks[i+1])) { out.push(toks[i]); i++; continue; }
      if (!(toks[i] in NUM_WORDS) && toks[i] !== 'mil' && toks[i] !== 'millon' && toks[i] !== 'millones') { out.push(toks[i]); i++; continue; }
      let total = 0, current = 0, used = 0;
      while (i < toks.length) {
        const t = toks[i];
        if (t in NUM_WORDS) { current += NUM_WORDS[t]; i++; used++; }
        else if (t === 'y' && used && toks[i+1] in NUM_WORDS && NUM_WORDS[toks[i+1]] < 10) { i++; }
        else if (t === 'mil') { total += (current || 1) * 1000; current = 0; i++; used++; }
        else if (t === 'millon' || t === 'millones') { total += (current || 1) * 1000000; current = 0; i++; used++; }
        else break;
      }
      out.push(String(total + current));
    }
    return out.join(' ');
  }
  const V_ADD = '(?:agrega|agregar|agregale|agregame|anade|anadir|anadile|crea|crear|creame|creale|mete|meter|metele|meteme|pone|poner|pon|ponele|poneme|nuevo|nueva)';
  const V_DEL = '(?:elimina|eliminar|borra|borrar|borrame|quita|quitar|quitale|saca|sacar|sacale|suprime)';
  const V_SET = '(?:cambia|cambiar|cambiale|modifica|modificar|actualiza|actualizar|pone|poner|pon|ponele|deja|sube|subi|subir|subile|baja|bajar|bajale|pasa|pasar)';


  /* ---------- Enrutado por intención (v122) ----------
     Presupuesto es el último recurso, no el cajón por defecto: primero
     mandan las pistas de sección y los nombres ya existentes. */
  const BUDGET_WORDS = new Set(('netflix spotify disney hbo max youtube icloud google amazon prime comida supermercado mercado alquiler renta hipoteca servicios luz agua gas internet wifi telefono movil transporte nafta combustible gasolina gimnasio gym salud farmacia medico ropa ocio suscripciones seguro seguros impuestos expensas colegio escuela mascota restaurante delivery cafe peluqueria limpieza hogar supermercado verduleria carniceria panaderia transporte colectivo subte taxi uber combustible peaje estacionamiento').split(' '));
  const AMBIGUOUS_WORDS = new Set(('viaje vacaciones auto coche carro moto bicicleta bici casa departamento piso computadora ordenador portatil celular fondo emergencia jubilacion boda casamiento estudio universidad curso mudanza regalo fiesta cumpleanos').split(' '));
  const nameTokens = name => norm(name).split(' ').filter(Boolean);
  const hasWord = (name, set) => nameTokens(name).some(t => set.has(t));
  function ctxItems(ctx, key) {
    const list = (ctx && ctx[key]) || [];
    return list.map(x => typeof x === 'string' ? { name: x } : x).filter(x => x && x.name);
  }
  function ctxMatch(ctx, key, name) {
    const items = ctxItems(ctx, key); const q = norm(name);
    if (!q) return null;
    return items.find(x => norm(x.name) === q)
      || (q.length >= 3 ? (items.filter(x => norm(x.name).startsWith(q)).length === 1
          ? items.find(x => norm(x.name).startsWith(q)) : null) : null);
  }
  /* Secciones donde ya existe ese nombre: ['ahorro'|'deudas'|'presupuesto'] */
  function existingSections(ctx, name) {
    const out = [];
    if (ctxMatch(ctx, 'goals', name)) out.push('ahorro');
    if (ctxMatch(ctx, 'debts', name)) out.push('deudas');
    if (ctxMatch(ctx, 'categories', name)) out.push('presupuesto');
    return out;
  }
  const SECTION_LABEL = { presupuesto: 'Presupuesto', ahorro: 'Ahorro', deudas: 'Deudas' };
  function ambiguousCmd(name, options) {
    return { type: 'ambiguous', name,
      message: `«${name}» puede ir en más de una sección. ¿Dónde lo querés?`,
      options: options.map(o => ({ section: o.section, label: SECTION_LABEL[o.section], cmd: o.cmd })) };
  }
  function ambiguousAdd(name, amount, sections) {
    const all = {
      presupuesto: { section: 'presupuesto', cmd: { type: 'budget_add', name, amount } },
      ahorro: { section: 'ahorro', cmd: { type: 'goal_create', name, amount } },
      deudas: { section: 'deudas', cmd: { type: 'debt_add', name, amount, cuota: 0 } }
    };
    return ambiguousCmd(name, (sections && sections.length ? sections : ['presupuesto','ahorro','deudas']).map(k => all[k]));
  }
  function ambiguousExisting(name, sections, makeCmd) {
    return ambiguousCmd(name, sections.map(k => ({ section: k, cmd: makeCmd(k) })));
  }
  const WEEKDAYS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  const MAX_RANGE_DAYS = 62;
  const isoOf = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const addDays = (date, n) => { const d = new Date(date.getFullYear(), date.getMonth(), date.getDate()); d.setDate(d.getDate() + n); return d; };

  /* Fecha suelta relativa a `now`: hoy/mañana/pasado mañana, «en 3 días»,
     «en 2 semanas», «el próximo lunes» (estrictamente futuro: si hoy es
     lunes, es el de la semana que viene), «el lunes»/«este viernes»
     (próxima aparición, hoy incluido), «el 30», «30/12», «el 30 de
     diciembre», con año opcional («30 de diciembre de 2027»). Sin año,
     una fecha ya pasada rueda al mes/año siguiente, como hasta ahora. */
  function parseWhen(when, now) {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const text = String(when || '').trim();
    let date = null;
    if (text === 'hoy') date = base;
    else if (text === 'manana') date = addDays(base, 1);
    else if (text === 'pasado manana') date = addDays(base, 2);
    else {
      let m = text.match(/^(?:en|dentro de)\s+(\d{1,3})\s+(dias?|semanas?)$/);
      if (m) {
        const n = Number(m[1]) * (m[2].startsWith('semana') ? 7 : 1);
        if (n > 366) return { invalid: 'Eso es dentro de más de un año: decime una fecha más cercana.' };
        date = addDays(base, n);
      } else if ((m = text.match(/^(?:el\s+)?(proximo|proxima|siguiente|este|esta)?\s*(lunes|martes|miercoles|jueves|viernes|sabado|domingo)$/))) {
        const strict = m[1] === 'proximo' || m[1] === 'proxima' || m[1] === 'siguiente';
        let diff = (WEEKDAYS[m[2]] - base.getDay() + 7) % 7;
        if (strict && diff === 0) diff = 7;
        date = addDays(base, diff);
      } else {
        const dm = text.match(/^(?:el\s+)?(\d{1,2})(?:\s*(?:\/|de)\s*(\d{1,2}|[a-z]+))?(?:\s*(?:\/|de)\s*(\d{4}))?$/);
        if (!dm) return null;
        const day = Number(dm[1]); let month = base.getMonth(); let year = base.getFullYear();
        if (dm[2]) {
          month = /^\d+$/.test(dm[2]) ? Number(dm[2]) - 1 : MONTHS[dm[2]];
          if (month === undefined || month < 0 || month > 11) return null;
          if (dm[3]) year = Number(dm[3]);
          else if (month < base.getMonth() || (month === base.getMonth() && day < base.getDate())) year += 1;
        } else if (day < base.getDate()) { month += 1; if (month > 11) { month = 0; year += 1; } }
        date = new Date(year, month, day);
        if (date.getDate() !== day || date.getMonth() !== month)
          return { invalid: `El ${day} no existe en ese mes.` };
      }
    }
    return { iso: isoOf(date), date };
  }

  /* Rango inclusivo: «del 30 al 2» (cruza mes y año), «desde mañana hasta
     el viernes», «de mañana al viernes», «del próximo lunes al viernes»,
     «30 al 2». El fin se resuelve desde el inicio (un «2» tras el 30 es
     el 2 del mes siguiente; un día de semana es su próxima aparición),
     salvo mes explícito, que cruza de año si queda antes del inicio.
     Tope sano: 62 días, con mensaje claro si se pasa. */
  function parseWhenRange(when, now) {
    const text = String(when || '').trim();
    const m = text.match(/^(?:del|desde|de)\s+(.+?)\s+(?:al|hasta(?:\s+el)?|a)\s+(.+)$/)
      || text.match(/^(.+?)\s+(?:al|hasta(?:\s+el)?)\s+(.+)$/);
    if (!m) return null;
    const start = parseWhen(m[1].trim(), now);
    if (!start) return null;
    if (start.invalid) return start;
    let end = parseWhen(m[2].trim(), start.date);
    if (!end) return null;
    if (end.invalid) return end;
    if (end.iso < start.iso) {
      /* Solo puede pasar con mes explícito («30 de diciembre al 2 de
         enero» dicho en enero): el fin es del año siguiente. */
      const shifted = new Date(end.date.getFullYear() + 1, end.date.getMonth(), end.date.getDate());
      if (shifted.getDate() !== end.date.getDate()) return { invalid: 'Ese rango no cierra: revisá las fechas.' };
      end = { iso: isoOf(shifted), date: shifted };
    }
    const count = Math.round((end.date - start.date) / 86400000) + 1;
    if (count > MAX_RANGE_DAYS)
      return { invalid: `Ese rango tiene ${count} días y el máximo por orden es ${MAX_RANGE_DAYS}. Partilo en dos o marcá un tramo más corto.` };
    const isos = [];
    for (let i = 0; i < count; i++) isos.push(isoOf(addDays(start.date, i)));
    return { isos, startIso: start.iso, endIso: end.iso };
  }

  /* ---------- v124: memoria corta, conversión y tipeo (puro) ---------- */
  const SECTION_ALIASES = { presupuesto:'presupuesto', budget:'presupuesto', categoria:'presupuesto',
    ahorro:'ahorro', meta:'ahorro', goal:'ahorro', savings:'ahorro',
    deudas:'deudas', deuda:'deudas', debt:'deudas' };
  const normalizeSection = sec => SECTION_ALIASES[norm(sec)] || null;

  /* Distancia de edición con transposición (Damerau / OSA): «Comdia»→«Comida» = 1. */
  function editDistance(a, b) {
    const x = norm(a), y = norm(b);
    const m = x.length, n = y.length;
    if (!m) return n; if (!n) return m;
    const d = Array.from({ length: m + 1 }, (_, i) => [i, ...new Array(n).fill(0)]);
    for (let j = 0; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[m][n];
  }
  /* Acotada según largo: nombres cortos admiten menos error. */
  const typoThreshold = len => len <= 3 ? 0 : len <= 5 ? 1 : len <= 9 ? 2 : 3;
  const CTX_SECTION_KEYS = [['categories','presupuesto'], ['goals','ahorro'], ['debts','deudas']];
  function typoCandidates(name, ctx, allowedSections) {
    const q = norm(name); if (!q) return [];
    const out = [];
    CTX_SECTION_KEYS.forEach(([key, section]) => {
      if (allowedSections && !allowedSections.includes(section)) return;
      ctxItems(ctx, key).forEach(item => out.push({ name: item.name, section, distance: editDistance(q, item.name) }));
    });
    return out.sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name));
  }
  /* Corrección solo con candidata clara y única: exacta o prefijo único
     mandan; si no, la más cercana dentro del umbral y estrictamente más
     cerca que la segunda. Empate = ambiguo, no se actúa. */
  function correctTypoName(name, ctx, allowedSections) {
    const q = norm(name);
    if (!q || !ctx) return { status: 'none', name, candidates: [] };
    const all = [];
    CTX_SECTION_KEYS.forEach(([key, section]) => {
      if (allowedSections && !allowedSections.includes(section)) return;
      ctxItems(ctx, key).forEach(item => all.push({ name: item.name, section }));
    });
    if (!all.length) return { status: 'none', name, candidates: [] };
    const exact = all.filter(c => norm(c.name) === q);
    if (exact.length === 1) return { status: 'exact', name: exact[0].name, section: exact[0].section, candidates: exact };
    if (exact.length > 1) return { status: 'ambiguous', name, candidates: exact };
    const prefix = q.length >= 3 ? all.filter(c => norm(c.name).startsWith(q)) : [];
    if (prefix.length === 1) return { status: 'exact', name: prefix[0].name, section: prefix[0].section, candidates: prefix };
    if (prefix.length > 1) return { status: 'ambiguous', name, candidates: prefix };
    const maxDist = typoThreshold(q.length);
    if (!maxDist) return { status: 'none', name, candidates: [] };
    const ranked = typoCandidates(name, ctx, allowedSections).filter(c => c.distance <= maxDist);
    if (!ranked.length) return { status: 'none', name, candidates: [] };
    const best = ranked[0].distance;
    const tied = ranked.filter(c => c.distance === best);
    if (tied.length > 1) return { status: 'ambiguous', name, candidates: tied };
    return { status: 'corrected', name: ranked[0].name, section: ranked[0].section, distance: best, candidates: ranked };
  }
  /* Conversión con el tipo del conversor (ctx.fx); sin tipo no se inventa. */
  function convertAmount(amount, currency, fx) {
    const rate = Number(currency === 'USD' ? fx?.usdRate : fx?.arsRate) || 0;
    if (!(amount >= 0) || !(rate > 0)) return { rate: null, converted: null };
    return { rate, converted: Math.round(amount * rate * 100) / 100 };
  }
  const CURRENCY_WORDS = { dolares:'USD', dolar:'USD', usd:'USD', pesos:'ARS', peso:'ARS', ars:'ARS' };
  /* «subilo 50», «borralo», «ponelo en 700», «y en dólares?» sobre ctx.last
     {section, name, amount} (última entidad/importe de la sesión). */
  function parseFollowUp(text, ctx = {}) {
    const last = ctx.last || null;
    const lastSection = normalizeSection(last?.section);
    const needsEntity = verb => ({ type: 'needs_context',
      message: `¿${verb} qué? Todavía no tocamos ninguna categoría, meta ni deuda en esta conversación. Nombrala una vez, por ejemplo: «subí Comida 50», y después sí puedo seguir con «subilo 50».` });
    const entityCmd = (op, value) => {
      if (!last?.name || !lastSection) return needsEntity(op === 'delete' ? 'Borrar' : 'Modificar');
      const name = last.name;
      if (op === 'delete') return { type: lastSection === 'ahorro' ? 'goal_delete' : lastSection === 'deudas' ? 'debt_delete' : 'budget_delete', name, fromContext: true };
      if (op === 'set') return { type: lastSection === 'ahorro' ? 'goal_set' : lastSection === 'deudas' ? 'debt_set' : 'budget_set', name, amount: value, fromContext: true };
      if (lastSection === 'ahorro') return { type: 'goal_add', name, amount: value, fromContext: true };
      if (lastSection === 'deudas') return { type: 'debt_delta', name, delta: value, fromContext: true };
      return { type: 'budget_delta', name, delta: value, fromContext: true };
    };
    let m = text.match(new RegExp(`^(?:y\\s+)?(?:cuanto\\s+(?:es|seria|son)\\s+)?(?:en\\s+)?(dolares|dolar|usd|pesos|peso|ars)$`))
      || text.match(/^(?:y\s+)?(?:pasalo|pasala|convertilo|convertila|pasame|convertime)(?:\s+eso)?\s+a\s+(dolares|dolar|usd|pesos|peso|ars)$/);
    let explicitAmount = null;
    if (!m) {
      const em = text.match(new RegExp(`^(?:y\\s+)?(?:cuanto\\s+(?:es|son)\\s+)?${AMT}\\s*(?:euros?|eur)?\\s+en\\s+(dolares|dolar|usd|pesos|peso|ars)$`));
      if (em) { explicitAmount = parseAmountToken(em[1]); m = em; }
    }
    if (m) {
      const currency = CURRENCY_WORDS[m[m.length - 1]];
      const amount = explicitAmount ?? (Number.isFinite(Number(last?.amount)) && last?.amount !== null && last?.amount !== undefined
        ? Number(last.amount) : (Number.isFinite(Number(ctx.lastAmount)) ? Number(ctx.lastAmount) : null));
      if (amount === null) return { type: 'needs_context',
        message: '¿Qué importe convierto? Decime por ejemplo «300 en dólares» o tocá antes una categoría, meta o deuda.' };
      const { rate, converted } = convertAmount(amount, currency, ctx.fx);
      return { type: 'convert', currency, amount, rate, converted,
        section: lastSection, name: last?.name || null, fromContext: explicitAmount === null };
    }
    m = text.match(new RegExp(`^(subilo|subila|subile|bajalo|bajala|bajale|sumale|agregale|restale|quitale)\\s+(?:en\\s+)?${AMT}$`));
    if (m) {
      const sign = /^(sub|sum|agreg)/.test(m[1]) ? 1 : -1;
      return entityCmd('delta', sign * (parseAmountToken(m[2]) || 0));
    }
    m = text.match(new RegExp(`^(?:ponelo|ponela|dejalo|dejala|cambialo|cambiala|pasalo|pasala)\\s+(?:en|a)\\s+${AMT}$`));
    if (m) return entityCmd('set', parseAmountToken(m[1]));
    if (/^(borralo|borrala|eliminalo|eliminala|quitalo|quitala|sacalo|sacala)$/.test(text)
        || /^(borra|elimina|quita|saca)\s+(eso|esto)$/.test(text)) return entityCmd('delete');
    return null;
  }
  /* Última entidad/importe que deja una orden parseada (para encadenar
     «agregá Comida 300 y subilo 50»). undefined = no cambia, null = se borró. */
  function lastFromCmd(cmd, prev) {
    if (!cmd) return undefined;
    const samePrevAmount = (section, name) =>
      (prev && normalizeSection(prev.section) === section && norm(prev.name) === norm(name) && Number.isFinite(Number(prev.amount)) && prev.amount !== null)
        ? Number(prev.amount) : null;
    switch (cmd.type) {
      case 'budget_add': case 'budget_set': return { section: 'presupuesto', name: cmd.name, amount: cmd.amount };
      case 'budget_delta': { const p = samePrevAmount('presupuesto', cmd.name);
        return { section: 'presupuesto', name: cmd.name, amount: p !== null ? Math.max(0, p + cmd.delta) : Math.abs(cmd.delta) }; }
      case 'goal_create': case 'goal_set': return { section: 'ahorro', name: cmd.name, amount: cmd.amount };
      case 'goal_add': { const p = samePrevAmount('ahorro', cmd.name);
        return { section: 'ahorro', name: cmd.name, amount: p !== null ? p + cmd.amount : Math.abs(cmd.amount) }; }
      case 'debt_add': case 'debt_set': return { section: 'deudas', name: cmd.name, amount: cmd.amount };
      case 'debt_delta': { const p = samePrevAmount('deudas', cmd.name);
        return { section: 'deudas', name: cmd.name, amount: p !== null ? Math.max(0, p + cmd.delta) : Math.abs(cmd.delta) }; }
      case 'debt_pay': { const p = samePrevAmount('deudas', cmd.name);
        return { section: 'deudas', name: cmd.name, amount: p !== null ? Math.max(0, p - cmd.amount) : cmd.amount }; }
      case 'budget_delete': case 'goal_delete': case 'debt_delete': return null;
      case 'convert': return { section: cmd.section || prev?.section || null, name: cmd.name || prev?.name || null, amount: cmd.amount };
      case 'query': return cmd.query === 'falta_meta' && cmd.name
        ? { section: 'ahorro', name: cmd.name, amount: samePrevAmount('ahorro', cmd.name) } : undefined;
      default: return undefined;
    }
  }
  /* Reenruta una orden a la sección de la candidata corregida. */
  function remapCmdForSection(cmd, section, name) {
    const base = { ...cmd, name };
    switch (cmd.type) {
      case 'budget_add':
        if (section === 'ahorro') return { type: 'goal_add', name, amount: cmd.amount };
        if (section === 'deudas') return { type: 'debt_delta', name, delta: cmd.amount };
        return base;
      case 'budget_delta': case 'debt_delta':
        if (section === 'ahorro') return { type: 'goal_add', name, amount: cmd.delta };
        if (section === 'deudas') return { type: 'debt_delta', name, delta: cmd.delta };
        return { type: 'budget_delta', name, delta: cmd.delta };
      case 'goal_add':
        if (section === 'presupuesto') return { type: 'budget_delta', name, delta: cmd.amount };
        if (section === 'deudas') return cmd.amount < 0 ? { type: 'debt_delta', name, delta: cmd.amount } : { type: 'debt_pay', name, amount: cmd.amount };
        return base;
      case 'budget_set': case 'goal_set': case 'debt_set':
        return { type: section === 'ahorro' ? 'goal_set' : section === 'deudas' ? 'debt_set' : 'budget_set', name, amount: cmd.amount };
      case 'budget_delete': case 'goal_delete': case 'debt_delete':
        return { type: section === 'ahorro' ? 'goal_delete' : section === 'deudas' ? 'debt_delete' : 'budget_delete', name };
      default: return base;
    }
  }
  const TYPO_CMD_TYPES = new Set(['budget_add','budget_set','budget_delta','budget_delete',
    'goal_add','goal_set','goal_delete','debt_delta','debt_set','debt_delete']);
  function applyTypoCorrection(cmd, ctx) {
    if (!cmd || !ctx) return cmd;
    if (cmd.type === 'budget_subitem_add' || cmd.type === 'debt_pay'
        || (cmd.type === 'query' && cmd.query === 'falta_meta')) {
      const field = cmd.type === 'budget_subitem_add' ? 'category' : 'name';
      const allowed = cmd.type === 'budget_subitem_add' ? ['presupuesto']
        : cmd.type === 'debt_pay' ? ['deudas'] : ['ahorro'];
      const fix = correctTypoName(cmd[field], ctx, allowed);
      if (fix.status === 'corrected' || fix.status === 'exact')
        return { ...cmd, [field]: fix.name, ...(fix.status === 'corrected' ? { correctedFrom: cmd[field] } : {}) };
      if (fix.status === 'ambiguous') return { type: 'ambiguous', name: cmd[field],
        message: `«${cmd[field]}» se parece a ${fix.candidates.map(c => `«${c.name}»`).join(' y ')}. ¿Cuál quisiste decir? No toqué nada.`,
        options: fix.candidates.map(c => ({ section: c.section, label: `«${c.name}» (${SECTION_LABEL[c.section]})`, cmd: { ...cmd, [field]: c.name } })) };
      return cmd;
    }
    if (!TYPO_CMD_TYPES.has(cmd.type) || !cmd.name) return cmd;
    const fix = correctTypoName(cmd.name, ctx);
    if (fix.status === 'none') return cmd;
    if (fix.status === 'ambiguous') {
      const options = fix.candidates.map(c => ({ section: c.section,
        label: `«${c.name}» (${SECTION_LABEL[c.section]})`, cmd: remapCmdForSection(cmd, c.section, c.name) }));
      if (cmd.type === 'budget_add') options.push({ section: 'presupuesto',
        label: `Crear «${cmd.name}» nueva en Presupuesto`, cmd });
      return { type: 'ambiguous', name: cmd.name,
        message: `«${cmd.name}» se parece a ${fix.candidates.map(c => `«${c.name}»`).join(' y ')}. ¿Cuál quisiste decir? No toqué nada.`,
        options };
    }
    const remapped = remapCmdForSection(cmd, fix.section, fix.name);
    return fix.status === 'corrected' ? { ...remapped, correctedFrom: cmd.name } : remapped;
  }


  /* ---------- v137: parser natural, aclaración y confirmación ----------
     Orden libre: se detectan por separado intención, sección, nombre,
     importe y fecha. Nunca se asume Presupuesto: si falta la sección o
     el dato, se devuelve una aclaración con botones y no se toca nada. */
  const MUTATING_TYPES = new Set(['budget_add','budget_set','budget_delta','budget_delete','budget_subitem_add',
    'goal_create','goal_add','goal_set','goal_delete','debt_add','debt_set','debt_delta','debt_pay','debt_delete','calendar_mark']);
  const needsConfirmation = cmd => !!cmd && MUTATING_TYPES.has(cmd.type);
  const moneyLabel = v => `${Number(v || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const dateLabel = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  function describeCommand(cmd) {
    if (!cmd) return '';
    const n = cmd.name ? `«${cmd.name}»` : '';
    switch (cmd.type) {
      case 'budget_add': return `Crear o dejar en Presupuesto ${n} con ${moneyLabel(cmd.amount)} por mes`;
      case 'budget_set': return `Dejar en Presupuesto ${n} en ${moneyLabel(cmd.amount)} por mes`;
      case 'budget_delta': return `${cmd.delta >= 0 ? 'Subir' : 'Bajar'} en Presupuesto ${n} en ${moneyLabel(Math.abs(cmd.delta))}`;
      case 'budget_delete': return `Eliminar de Presupuesto ${n}`;
      case 'budget_subitem_add': return `Agregar en Presupuesto el subítem ${n} de ${moneyLabel(cmd.amount)} dentro de «${cmd.category}»`;
      case 'goal_create': return `Crear en Ahorro la meta ${n} de ${moneyLabel(cmd.amount)}`;
      case 'goal_add': return `${cmd.amount >= 0 ? 'Sumar' : 'Restar'} ${moneyLabel(Math.abs(cmd.amount))} ${cmd.amount >= 0 ? 'a' : 'de'} la meta ${n}`;
      case 'goal_set': return `Dejar el objetivo de la meta ${n} en ${moneyLabel(cmd.amount)}`;
      case 'goal_delete': return `Eliminar de Ahorro la meta ${n}`;
      case 'debt_add': return `Crear en Deudas ${n} por ${moneyLabel(cmd.amount)}${cmd.cuota ? ` con cuota de ${moneyLabel(cmd.cuota)}` : ''}`;
      case 'debt_set': return `Dejar la deuda ${n} en ${moneyLabel(cmd.amount)} pendientes`;
      case 'debt_delta': return `${cmd.delta >= 0 ? 'Subir' : 'Bajar'} la deuda ${n} en ${moneyLabel(Math.abs(cmd.delta))}`;
      case 'debt_pay': return `Pagar ${moneyLabel(cmd.amount)} de la deuda ${n}`;
      case 'debt_delete': return `Eliminar de Deudas ${n}`;
      case 'calendar_mark': {
        const isos = cmd.isos?.length ? cmd.isos : [cmd.iso];
        return isos.length > 1
          ? `Marcar en Calendario ${isos.length} días como «${cmd.tag}», del ${dateLabel(isos[0])} al ${dateLabel(isos[isos.length - 1])}`
          : `Marcar en Calendario el ${dateLabel(isos[0])} como «${cmd.tag}»`;
      }
      default: return 'Hacer ese cambio';
    }
  }

  const KEYWORD_FIXES = { agregra:'agrega', agregalee:'agregale', anadi:'anade', crea2:'crea', borar:'borra',
    eliminaa:'elimina', presuesto:'presupuesto', presupueto:'presupuesto', presupeusto:'presupuesto',
    ahorrro:'ahorro', aorro:'ahorro', deudaa:'deuda', calendariio:'calendario', caledario:'calendario',
    maniana:'manana', mananaa:'manana', vacasiones:'vacaciones', vacacione:'vacaciones', festibo:'festivo',
    cobor:'cobro', sueldoo:'sueldo', nominaa:'nomina', tarjta:'tarjeta', targeta:'tarjeta',
    cuantoo:'cuanto', cuandio:'cuando', comdia:'comida', alkiler:'alquiler', gimnacio:'gimnasio' };
  const KEYWORDS = ('agrega agregar agregale anade anadir crea crear mete meter pone poner elimina eliminar borra borrar quita quitar saca sacar cambia cambiar modifica sube subi subir baja bajar suma sumar sumale aporta marca marcar calendario presupuesto ahorro deuda deudas meta objetivo hucha categoria concepto gasto sueldo nomina nominas cobro vacaciones festivo vencimiento trabajado nocturnidad cuanto cuando donde ayuda resumen libre patrimonio tarjeta prestamo cuota subitem').split(' ');
  function canonicalizeText(raw, ctx = {}) {
    let text = norm(raw).replace(/[¿?¡!]/g, ' ').replace(/;/g, ' ; ').replace(/(\D),(\D)/g, '$1 , $2').replace(/\s+/g, ' ').trim();
    text = text.replace(/\b(por favor|porfa|che|gracias|me podes|me puedes|podes|puedes|podrias|quiero que|necesito que|haceme el favor de|hazme el favor de)\b/g, ' ');
    /* Importes con k: 2k, 2,5k, €2k, 2 k */
    text = text.replace(/(€\s*)?(\d+(?:[.,]\d+)?)\s*k\b/g, (_, _e, n) => String(Math.round(parseFloat(n.replace(',', '.')) * 1000)));
    text = text.replace(/(\d+(?:[.,]\d+)?)\s+(mil|millones|millon)\b/g, (_, n, u) => String(Math.round(parseFloat(n.replace(',', '.')) * (u === 'mil' ? 1000 : 1000000))));
    text = text.replace(/€\s*(\d[\d.]*(?:,\d+)?)/g, '$1 euros');
    const protectedNames = new Set();
    ['categories','goals','debts','tags'].forEach(k => ctxItems(ctx, k).forEach(x => nameTokens(x.name).forEach(t => protectedNames.add(t))));
    text = text.split(' ').map(tok => {
      if (KEYWORD_FIXES[tok]) return KEYWORD_FIXES[tok];
      if (tok.length < 5 || protectedNames.has(tok) || KEYWORDS.includes(tok) || /^\d/.test(tok)) return tok;
      const near = KEYWORDS.filter(k => Math.abs(k.length - tok.length) <= 1 && editDistance(tok, k) === 1);
      return near.length === 1 ? near[0] : tok;
    }).join(' ');
    return wordsToNumbers(text.replace(/\s+/g, ' ').trim());
  }

  function findAmounts(text) {
    const out = [];
    const re = /(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*(euros?|eur|€)?/g;
    let m;
    while ((m = re.exec(text))) {
      /* No confundir días sueltos de una fecha con importes: el llamador
         de Calendario trabaja antes; acá un número pelado sí es importe. */
      out.push({ value: parseAmountToken(m[1]), raw: m[0], index: m.index, end: m.index + m[0].length, explicit: !!m[2] });
    }
    return out.filter(a => a.value !== null);
  }
  function findExistingEntity(text, ctx) {
    const padded = ` ${text} `;
    const found = [];
    CTX_SECTION_KEYS.forEach(([key, section]) => ctxItems(ctx, key).forEach(item => {
      const n = norm(item.name);
      if (n && padded.includes(` ${n} `)) found.push({ name: item.name, section, len: n.length });
    }));
    found.sort((a, b) => b.len - a.len);
    return found;
  }
  const FILLER = new Set(('el la los las un una unos unas de del al a en para por con sin mi mis tu tus su este esta ese esa eso esto quiero necesito me te se lo le les que quede queda dejar dejalo dejala ponelo ponela nuevo nueva otra otro mas menos mensual mensuales mes euros euro eur').split(' '));
  function residualName(text, removePhrases = []) {
    let t = ` ${text} `;
    removePhrases.forEach(p => { t = t.replace(new RegExp(`\\b${p}\\b`, 'g'), ' '); });
    t = t.replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b|\b\d+(?:,\d+)?\b/g, ' ');
    const words = t.split(/\s+/).map(w => w.replace(/^[,.;:]+|[,.;:]+$/g, '')).filter(w => w && !FILLER.has(w));
    return cleanName(words.join(' '));
  }
  function clarify(message, understood, options) {
    return { type: 'clarify', message, understood: understood || null,
      options: (options || []).map(o => ({ label: o.label, section: o.section || null, cmd: o.cmd })) };
  }
  function operationOptions(intent, name, amount, cuota = 0) {
    const make = section => {
      if (intent === 'delete') return { type: section === 'ahorro' ? 'goal_delete' : section === 'deudas' ? 'debt_delete' : 'budget_delete', name };
      if (intent === 'set') return { type: section === 'ahorro' ? 'goal_set' : section === 'deudas' ? 'debt_set' : 'budget_set', name, amount };
      if (intent === 'delta_up' || intent === 'delta_down') {
        const delta = (intent === 'delta_up' ? 1 : -1) * amount;
        return section === 'ahorro' ? { type: 'goal_add', name, amount: delta }
          : section === 'deudas' ? { type: 'debt_delta', name, delta } : { type: 'budget_delta', name, delta };
      }
      if (intent === 'pay') return { type: 'debt_pay', name, amount };
      if (intent === 'sum') return section === 'ahorro' ? { type: 'goal_add', name, amount } : section === 'deudas' ? { type: 'debt_pay', name, amount } : { type: 'budget_delta', name, delta: amount };
      return section === 'ahorro' ? { type: 'goal_create', name, amount }
        : section === 'deudas' ? { type: 'debt_add', name, amount, cuota } : { type: 'budget_add', name, amount };
    };
    return ['presupuesto','ahorro','deudas'].map(section => ({ section, label: SECTION_LABEL[section], cmd: make(section) }));
  }
  function missingAmountClarify(intent, section, name) {
    const understood = `Entendí: ${intent === 'delete' ? 'eliminar' : intent === 'set' ? 'dejar en un importe' : 'agregar/modificar'} «${name}»${section ? ` en ${SECTION_LABEL[section]}` : ''}; falta el importe.`;
    if (!section) return clarify(`${understood} Primero decime la sección y después el importe, o escribilo completo.`, understood,
      operationOptions(intent, name, null).map(o => ({ ...o, cmd: missingAmountClarify(intent, o.section, name) })));
    return clarify(`${understood} ¿Cuánto? Tocá un importe o escribilo.`, understood,
      [50, 100, 300, 500, 1000].map(v => ({ label: moneyLabel(v), cmd: operationOptions(intent, name, v).find(o => o.section === section).cmd })));
  }

  const NAV_SECTIONS = [
    ['RESUMEN', 'Inicio', /\b(inicio|resumen|home|pantalla principal)\b/],
    ['SUELDO', 'Sueldo', /\b(sueldo|salario)\b/],
    ['PRESUPUESTO', 'Presupuesto', /\b(presupuesto)\b/],
    ['AHORROS', 'Ahorro', /\b(ahorro|ahorros|metas|huchas)\b/],
    ['DEUDAS', 'Deudas', /\b(deudas)\b/],
    ['NOMINAS', 'Nóminas', /\b(nomina|nominas|recibos)\b/],
    ['SIMULADOR', 'Simulador', /\b(simulador)\b/],
    ['CALENDARIO', 'Calendario', /\b(calendario)\b/]
  ];
  const HELP_EXAMPLES = {
    presupuesto: ['Agregá Comida 300 en Presupuesto', 'Alquiler dejalo en 700', 'Subí Gimnasio 10', 'Eliminá Netflix de Presupuesto'],
    ahorro: ['Creá meta Viaje 2000', 'Sumá 100 a la meta Viaje', '¿Cuánto falta para la meta Viaje?', 'Eliminá la meta Viaje'],
    deudas: ['Agregá deuda Tarjeta 500 cuota 50', 'Pagá 100 de Tarjeta', '¿Qué me conviene pagar primero?', '¿Cuánto debo?'],
    calendario: ['Marcá mañana vacaciones', 'Vacaciones del 30 al 2', 'El viernes pone festivo', '¿Cuándo son las vacaciones?'],
    consultas: ['¿Cuánto tengo libre?', 'Resumen del mes', '¿Qué categoría es mayor?', '¿Cuándo cobro?']
  };

  function parseNaturalCommand(text, now, ctx) {
    if (!text) return null;
    /* Ayuda por sección */
    let m = text.match(/^(ayuda|ejemplos?|que podes hacer|que puedes hacer)(?: de| en| para)?\s*(presupuesto|ahorro|deudas|calendario|consultas)?$/);
    if (m) return { type: 'help', section: m[2] || null };
    /* Navegación */
    if (/^(llevame|lleva|abri|abre|abrir|mostrame|mostra|mostrar|anda|ve|ir|quiero ver|ver)\b/.test(text) || /\b(llevame|abri|mostrame)\b/.test(text)) {
      const nav = NAV_SECTIONS.find(([, , re]) => re.test(text));
      if (nav) return { type: 'goto', tab: nav[0], label: nav[1] };
    }
    /* Consultas concretas por nombre */
    m = text.match(/(?:cuanto|cuanta)\s+(?:gasto|pago|tengo presupuestado|presupuesto)\s+(?:en|de|para)\s+(.+)$/);
    if (m) return { type: 'query', query: 'categoria', name: cleanName(m[1]) };
    m = text.match(/(?:cuanto|cuanta)\s+(?:llevo|tengo|ahorre|guarde)\s+(?:en|de)\s+(?:la\s+)?(?:meta\s+)?(.+)$/);
    if (m && !/total|ahorrado/.test(m[1])) return { type: 'query', query: 'meta', name: cleanName(m[1]) };
    m = text.match(/(?:cuanto|cuanta)\s+debo\s+(?:de|en|por)\s+(?:la\s+)?(?:deuda\s+)?(.+)$/);
    if (m) return { type: 'query', query: 'deuda', name: cleanName(m[1]) };
    if (/(cual|cuanto) es (mi )?(sueldo|neto|salario)|cuanto cobro(?! el| manana| hoy)/.test(text) && !/cuando/.test(text))
      return { type: 'query', query: 'sueldo' };

    if (/^(cuanto|cuanta|cuando|cual|que|como)\b/.test(text) && !/\b(quede|dejalo|dejala|cambia|agrega|crea|elimina|borra|subi|baja|suma|paga|marca)\b/.test(text)) return null; /* consultas conocidas: parser anterior */
    /* Calendario en cualquier orden */
    const WHEN_SRC = '(?:hoy|manana|pasado manana|en \\d{1,3} (?:dias?|semanas?)|(?:el )?(?:proximo |proxima |siguiente |este |esta )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:el )?(?<!\\d)\\d{1,2}(?!\\d)(?:\\/\\d{1,2}(?!\\d)(?:\\/\\d{4})?| de [a-z]+(?: de \\d{4})?)?)';
    const RANGE_SRC = `(?:(?:del|desde|de) ${WHEN_SRC} (?:al|hasta(?: el)?|a) (?:el )?${WHEN_SRC}|${WHEN_SRC} (?:al|hasta(?: el)?) (?:el )?${WHEN_SRC})`;
    const tagWords = ['vacaciones','festivo','feriado','cobro','vencimiento','trabajado','nocturnidad','libre','descanso'];
    const knownTags = ctxItems(ctx, 'tags').map(t => t.name);
    const tagInText = knownTags.find(t => ` ${text} `.includes(` ${norm(t)} `))
      || tagWords.find(t => new RegExp(`\\b${t}\\b`).test(text));
    const rangeMatch = text.match(new RegExp(RANGE_SRC));
    const whenMatch = rangeMatch || text.match(new RegExp(WHEN_SRC));
    const calendarIntent = /\b(marca|marcar|marcalo|marcala|anota|anotar|calendario|etiqueta)\b/.test(text)
      || (tagInText && whenMatch) || (/\b(quiero|pone|poner|pon|mete|meter|agrega|agregar)\b[^.]*\b(vacaciones|festivo|feriado)\b/.test(text) && !/\b\d{3,}(?:[.,]\d+)?\b/.test(text));
    if (calendarIntent && !/\b(cuando|cuanto falta)\b/.test(text)) {
      let tag = tagInText ? cleanName(tagInText) : null;
      const como = text.match(/\bcomo\s+(.+)$/);
      if (!tag && como) tag = cleanName(como[1].replace(new RegExp(`^${WHEN_SRC}\\s*`), ''));
      if (tag && whenMatch) {
        const range = parseWhenRange(whenMatch[0].trim(), now);
        if (range?.invalid) return { type: 'invalid', message: range.invalid };
        if (range?.isos?.length) return { type: 'calendar_mark', iso: range.isos[0], isos: range.isos, tag };
        const when = parseWhen(whenMatch[0].trim(), now);
        if (when?.invalid) return { type: 'invalid', message: when.invalid };
        if (when?.iso) return { type: 'calendar_mark', iso: when.iso, isos: [when.iso], tag };
      }
      if (tag && !whenMatch) {
        const understood = `Entendí la etiqueta «${tag}»; falta el día.`;
        return clarify(`${understood} ¿Qué día lo marco?`, understood, [
          ['Hoy', 'hoy'], ['Mañana', 'manana'], ['Próximo lunes', 'el proximo lunes']
        ].map(([label, whenText]) => { const w = parseWhen(whenText, now);
          return { label, cmd: { type: 'calendar_mark', iso: w.iso, isos: [w.iso], tag } }; }));
      }
      if (whenMatch && !tag) {
        const understood = 'Entendí el día; falta la etiqueta.';
        return clarify(`${understood} ¿Qué etiqueta pongo?`, understood,
          ['Vacaciones','Festivo','Cobro','Trabajado'].map(t => {
            const range = parseWhenRange(whenMatch[0].trim(), now);
            const when = range?.isos ? null : parseWhen(whenMatch[0].trim(), now);
            const isos = range?.isos || (when?.iso ? [when.iso] : []);
            return { label: t, cmd: { type: 'calendar_mark', iso: isos[0], isos, tag: t } };
          }));
      }
      return clarify('Eso parece de Calendario, pero me falta el día o la etiqueta. No marqué nada.',
        'Entendí: Calendario; falta día/etiqueta.',
        HELP_EXAMPLES.calendario.map(e => ({ label: e, cmd: { type: 'example', text: e } })));
    }

    if (/\bsubitem\b/.test(text)) return null; /* patrón exacto del parser anterior */
    /* Intención */
    const has = re => re.test(text);
    let intent = null;
    if (has(/\b(elimina|eliminar|borra|borrar|borrame|quita|quitar|quitale|saca|sacar|sacame|suprime|chau)\b/)) intent = 'delete';
    else if (has(/\b(paga|pagar|pagale|abona|abonar)\b/)) intent = 'pay';
    else if (has(/\b(sube|subi|subir|subile|subilo|subila|aumenta|aumentar)\b/)) intent = 'delta_up';
    else if (has(/\b(baja|bajar|bajale|bajalo|bajala|reduce|reducir|desconta|descontar)\b/)) intent = 'delta_down';
    else if (has(/\b(suma|sumar|sumale|aporta|aportar|aportale|guarda|guardar|ahorra|ahorrar)\b/)) intent = 'sum';
    else if (has(/\b(cambia|cambiar|cambiale|modifica|modificar|actualiza|actualizar|dejalo|dejala|deja|quede|pasalo|pasala)\b/)
      || /\b(pone|poner|pon|ponele|ponelo|ponela)\b[^.]*\b(en|a)\s+\d/.test(text)) intent = 'set';
    else if (has(/\b(agrega|agregar|agregale|agregame|anade|anadir|crea|crear|creame|mete|meter|metele|pone|poner|pon|ponele|nuevo|nueva|quiero|necesito|carga|cargar|cargale|anota|anotar|anotale|registra|registrar)\b/)) intent = 'add';

    const amounts = findAmounts(text);
    const cuotaMatch = text.match(/\bcuota\s+(?:de\s+)?(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)/);
    const cuota = cuotaMatch ? parseAmountToken(cuotaMatch[1]) : 0;
    const mainAmounts = cuotaMatch ? amounts.filter(a => a.index !== text.indexOf(cuotaMatch[1], cuotaMatch.index)) : amounts;
    const amount = mainAmounts.length ? mainAmounts[mainAmounts.length - 1].value : null;

    const explicitSection = /\b(presupuesto|categoria|concepto|gasto|gastos)\b/.test(text) ? 'presupuesto'
      : /\b(meta|objetivo|hucha|ahorro|ahorros|ahorra|ahorrar)\b/.test(text) ? 'ahorro'
      : /\b(deuda|deudas|prestamo|cuota)\b/.test(text) ? 'deudas' : null;
    const entities = findExistingEntity(text, ctx);
    const entity = entities.length === 1 ? entities[0] : null;

    const verbPhrases = ['agrega','agregar','agregale','agregame','anade','anadir','crea','crear','creame','mete','meter','metele','pone','poner','pon','ponele','ponelo','ponela','elimina','eliminar','borra','borrar','borrame','quita','quitar','quitale','saca','sacar','sacame','suprime','chau','paga','pagar','pagale','abona','abonar','sube','subi','subir','subile','subilo','subila','aumenta','aumentar','baja','bajar','bajale','bajalo','bajala','reduce','reducir','suma','sumar','sumale','aporta','aportar','aportale','guarda','guardar','ahorra','ahorrar','cambia','cambiar','cambiale','modifica','modificar','actualiza','actualizar','dejalo','dejala','deja','quede','pasalo','pasala','presupuesto','categoria','concepto','meta','objetivo','hucha','ahorro','ahorros','deuda','deudas','prestamo','cuota','subitem','dentro','quiero','necesito','gasto','gastos','carga','cargar','cargale','anota','anotar','anotale','registra','registrar'];
    let name = entity ? entity.name : residualName(text, verbPhrases);
    if (entity && explicitSection && intent === 'add') {
      const residual = residualName(text, verbPhrases);
      if (residual && norm(residual) !== norm(entity.name) && norm(residual).startsWith(norm(entity.name))) name = residual;
    }
    /* «300 para comida», «comida 300»: el nombre ya sale del residuo. */
    if (!entity && /\bsubitem\b/.test(text)) return null; /* lo resuelve el parser anterior */

    if (!intent) {
      if (entity && amount !== null) {
        const understood = `Entendí «${entity.name}» (${SECTION_LABEL[entity.section]}) y ${moneyLabel(amount)}; falta qué hacer.`;
        return clarify(`${understood} ¿Qué querés hacer? No toqué nada.`, understood, [
          { label: `Dejarlo en ${moneyLabel(amount)}`, cmd: operationOptions('set', entity.name, amount).find(o => o.section === entity.section).cmd },
          { label: `Sumarle ${moneyLabel(amount)}`, cmd: operationOptions('delta_up', entity.name, amount).find(o => o.section === entity.section).cmd },
          { label: 'Eliminarlo', cmd: operationOptions('delete', entity.name, amount).find(o => o.section === entity.section).cmd }
        ]);
      }
      if (name && amount !== null) {
        const understood = `Entendí «${name}» y ${moneyLabel(amount)}; falta la sección.`;
        return clarify(`${understood} ¿Dónde lo creo? No lo mandé a Presupuesto por defecto.`, understood,
          operationOptions('add', name, amount, cuota));
      }
      if (name && explicitSection) {
        const understood = `Entendí «${name}» en ${SECTION_LABEL[explicitSection]}; falta qué hacer y el importe.`;
        return clarify(`${understood} Probá un ejemplo o escribilo completo.`, understood,
          HELP_EXAMPLES[explicitSection].map(e => ({ label: e, cmd: { type: 'example', text: e } })));
      }
      if (entity) {
        const understood = `Entendí «${entity.name}» (${SECTION_LABEL[entity.section]}); falta qué hacer.`;
        return clarify(`${understood} ¿Qué querés hacer?`, understood, [
          { label: 'Sumarle 100 €', cmd: operationOptions('delta_up', entity.name, 100).find(o => o.section === entity.section).cmd },
          { label: 'Bajarle 100 €', cmd: operationOptions('delta_down', entity.name, 100).find(o => o.section === entity.section).cmd },
          { label: 'Eliminarlo', cmd: operationOptions('delete', entity.name, null).find(o => o.section === entity.section).cmd }
        ]);
      }
      return null;
    }

    if (intent === 'pay') {
      if (amount === null) return clarify('Entendí que querés pagar una deuda; falta el importe.', 'Entendí: pagar deuda; falta importe.',
        [50,100,300].map(v => ({ label: moneyLabel(v), cmd: { type: 'clarify', message: `¿De qué deuda pago ${moneyLabel(v)}?`,
          options: ctxItems(ctx,'debts').slice(0,6).map(d => ({ label: d.name, cmd: { type: 'debt_pay', name: d.name, amount: v } })) } })));
      if (!name || (/^(deuda|tarjeta)$/i.test(name) && entity?.section !== 'deudas')) {
        const debtsList = ctxItems(ctx, 'debts');
        if (debtsList.length === 1) return { type: 'debt_pay', name: debtsList[0].name, amount };
        const understood = `Entendí pagar ${moneyLabel(amount)}; falta qué deuda.`;
        return clarify(`${understood} ¿Cuál?`, understood,
          debtsList.slice(0, 6).map(d => ({ label: d.name, cmd: { type: 'debt_pay', name: d.name, amount } })));
      }
      return { type: 'debt_pay', name, amount };
    }

    if (!name) {
      const understood = `Entendí la acción${amount !== null ? ` y ${moneyLabel(amount)}` : ''}; falta el nombre.`;
      return clarify(`${understood} Decime el nombre, por ejemplo «Comida», «Viaje» o «Tarjeta». No toqué nada.`, understood,
        ['Comida','Viaje','Tarjeta'].map(n => ({ label: n, cmd: amount !== null
          ? clarify(`¿Dónde va «${n}» con ${moneyLabel(amount)}?`, `Entendí «${n}» y ${moneyLabel(amount)}; falta la sección.`, operationOptions(intent, n, amount, cuota))
          : missingAmountClarify(intent, explicitSection, n) })));
    }
    if (intent !== 'delete' && amount === null) {
      const section = explicitSection || entity?.section || (hasWord(name, BUDGET_WORDS) ? 'presupuesto' : null);
      return missingAmountClarify(intent, section, name);
    }

    /* Sección: explícita > existente > semántica clara > preguntar. */
    let section = explicitSection || entity?.section || null;
    if (!section && entities.length > 1) {
      const understood = `«${name}» existe en más de una sección.`;
      return clarify(`${understood} ¿Cuál? No toqué nada.`, understood,
        [...new Set(entities.map(e => e.section))].map(s => ({ section: s, label: SECTION_LABEL[s],
          cmd: operationOptions(intent, name, amount, cuota).find(o => o.section === s).cmd })));
    }
    if (!section) {
      if (hasWord(name, BUDGET_WORDS)) section = 'presupuesto';
      else if (/\b(tarjeta|prestamo)\b/.test(norm(name))) section = 'deudas';
    }
    if (!section) {
      const understood = `Entendí «${name}»${amount !== null ? ` y ${moneyLabel(amount)}` : ''}; falta la sección.`;
      return clarify(`${understood} ¿Dónde va? No lo mandé a Presupuesto por defecto.`, understood,
        operationOptions(intent, name, amount, cuota));
    }

    if (intent === 'delete') return operationOptions('delete', name, amount).find(o => o.section === section).cmd;
    if (intent === 'set') return operationOptions('set', name, amount).find(o => o.section === section).cmd;
    if (intent === 'delta_up' || intent === 'delta_down')
      return operationOptions(intent, name, amount).find(o => o.section === section).cmd;
    if (intent === 'sum') {
      if (section === 'ahorro') return entity?.section === 'ahorro' || ctxMatch(ctx, 'goals', name)
        ? { type: 'goal_add', name, amount }
        : clarify(`Entendí sumar ${moneyLabel(amount)} a la meta «${name}», pero esa meta no existe todavía. ¿La creo con ese objetivo?`,
            `Entendí meta «${name}» y ${moneyLabel(amount)}; no existe.`,
            [{ label: 'Crear meta', cmd: { type: 'goal_create', name, amount } }, { label: 'Cancelar', cmd: { type: 'cancel' } }]);
      if (section === 'deudas') return { type: 'debt_pay', name, amount };
      return { type: 'budget_delta', name, delta: amount };
    }
    /* add */
    const explicitCreate = cuota > 0 || /\b(crea|crear|creame|nuevo|nueva)\b/.test(text);
    if (!explicitCreate && section === 'ahorro' && entity?.section === 'ahorro' && norm(name) === norm(entity.name)) return { type: 'goal_add', name, amount };
    if (!explicitCreate && section === 'deudas' && entity?.section === 'deudas' && norm(name) === norm(entity.name)) return { type: 'debt_delta', name, delta: amount };
    return operationOptions('add', name, amount, cuota).find(o => o.section === section).cmd;
  }

  function sanitizeFallback(cmd, text, ctx) {
    if (!cmd) return cmd;
    const explicitBudget = /\b(presupuesto|categoria|concepto)\b/.test(text);
    if (['budget_add','budget_set','budget_delta','budget_delete'].includes(cmd.type)
        && !explicitBudget && !hasWord(cmd.name || '', BUDGET_WORDS) && !ctxMatch(ctx, 'categories', cmd.name)) {
      const intent = cmd.type === 'budget_delete' ? 'delete' : cmd.type === 'budget_set' ? 'set'
        : cmd.type === 'budget_delta' ? (cmd.delta >= 0 ? 'delta_up' : 'delta_down') : 'add';
      const amount = cmd.amount ?? (cmd.delta !== undefined ? Math.abs(cmd.delta) : null);
      const understood = `Entendí «${cmd.name}»${amount !== null ? ` y ${moneyLabel(amount)}` : ''}; falta la sección.`;
      return clarify(`${understood} ¿Dónde va? No lo mandé a Presupuesto por defecto.`, understood,
        operationOptions(intent, cmd.name, amount));
    }
    if (cmd.type === 'goal_add' && !/\b(meta|objetivo|hucha|ahorro)\b/.test(text) && !ctxMatch(ctx, 'goals', cmd.name)) {
      const understood = `Entendí «${cmd.name}» y ${moneyLabel(cmd.amount)}; falta la sección.`;
      return clarify(`${understood} ¿Dónde va?`, understood, operationOptions('add', cmd.name, cmd.amount));
    }
    return cmd;
  }
  function unknownClarify(raw, text, ctx) {
    const amounts = findAmounts(text);
    const entities = findExistingEntity(text, ctx);
    const understoodBits = [];
    if (entities.length) understoodBits.push(`«${entities[0].name}» (${SECTION_LABEL[entities[0].section]})`);
    if (amounts.length) understoodBits.push(moneyLabel(amounts[amounts.length - 1].value));
    const understood = understoodBits.length ? `Entendí: ${understoodBits.join(' y ')}; no entendí qué hacer.` : 'No entendí la orden.';
    return clarify(`${understood} No toqué nada. Elegí una sección y te muestro ejemplos, o escribila como «agregá Comida 300».`, understood, [
      { label: 'Presupuesto', cmd: { type: 'help', section: 'presupuesto' } },
      { label: 'Ahorro', cmd: { type: 'help', section: 'ahorro' } },
      { label: 'Deudas', cmd: { type: 'help', section: 'deudas' } },
      { label: 'Calendario', cmd: { type: 'help', section: 'calendario' } },
      { label: 'Consultas', cmd: { type: 'help', section: 'consultas' } }
    ]);
  }

  function parseAssistantCommandInner(raw, now = new Date(), ctx = {}) {
    const text = wordsToNumbers(norm(raw).replace(/[¿?¡!]/g, '').replace(/\.$/, ''));
    if (!text) return { type: 'unknown' };

    // Consultas
    if (/\b(cuanto|cuanta).*(libre|queda|sobra)\b/.test(text) || text === 'libre') return { type: 'query', query: 'libre' };
    if (/patrimonio/.test(text)) return { type: 'query', query: 'patrimonio' };
    if (/(cuando|cuanto falta).*(cobro|cobrar|nomina|sueldo)/.test(text) || /proximo cobro/.test(text)) return { type: 'query', query: 'cobro' };
    if (/(cuanto|cuanta).*(debo|deuda|deudas)/.test(text)) return { type: 'query', query: 'deudas' };
    if (/(cuanto|cuanta).*(ahorr|guardado)/.test(text)) return { type: 'query', query: 'ahorro' };
    let qm = text.match(/(?:cuanto|cuanta) falta para (?:la )?(?:meta |objetivo )?(.+)$/);
    if (qm && !/cobrar|nomina/.test(text)) return { type: 'query', query: 'falta_meta', name: cleanName(qm[1]) };
    if (/(categoria|concepto|gasto).*(mayor|mas grande|mas caro|mas alta)|que es lo que mas|en que (mas )?gasto/.test(text)) return { type: 'query', query: 'mayor' };
    if (/(que|cu[aá]l) (me )?conviene pagar primero|que pago primero|que deuda (pago|conviene)|orden.*(pagar|deudas)|pagar primero/.test(text)) return { type: 'query', query: 'pagar_primero' };
    if (/^(dame |hazme |haceme |quiero )?(un |1 )?resumen( completo| del mes| mensual| general)?$|como voy|como estoy este mes|como viene el mes/.test(text)) return { type: 'query', query: 'resumen' };
    if (/(cuando|cuanto falta).*(vacaciones)/.test(text)) return { type: 'query', query: 'vacaciones' };
    if (/^(ayuda|que podes hacer|que puedes hacer|ejemplos?)$/.test(text)) return { type: 'help' };

    let m;
    // Calendario: «marcá mañana como Vacaciones», «marcá del 30 al 2 como
    // Vacaciones», «marcá desde mañana hasta el viernes como Vacaciones»,
    // «marcá el próximo lunes como Festivo», «marcá en 3 días como Cobro»,
    // «marcá mañana vacaciones», «marcá vacaciones del 30 al 2»
    const WHEN_RE = '(?:hoy|manana|pasado manana|en \\d{1,3} (?:dias?|semanas?)|(?:el )?(?:proximo |proxima |siguiente |este |esta )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:el )?(?<!\\d)\\d{1,2}(?!\\d)(?:\\/\\d{1,2}(?!\\d)(?:\\/\\d{4})?| de [a-z]+(?: de \\d{4})?)?)';
    const RANGE_RE = `(?:(?:del|desde|de) ${WHEN_RE} (?:al|hasta(?: el)?|a) (?:el )?${WHEN_RE}|${WHEN_RE} (?:al|hasta(?: el)?) (?:el )?${WHEN_RE})`;
    const markCmd = (whenText, tagText) => {
      const tag = cleanName(tagText);
      if (!tag) return { type: 'unknown' };
      const range = parseWhenRange(whenText.trim(), now);
      if (range?.invalid) return { type: 'invalid', message: range.invalid };
      if (range?.isos?.length) return { type: 'calendar_mark', iso: range.isos[0], isos: range.isos, tag };
      const when = parseWhen(whenText.trim(), now);
      if (when?.invalid) return { type: 'invalid', message: when.invalid };
      if (when?.iso) return { type: 'calendar_mark', iso: when.iso, isos: [when.iso], tag };
      return null;
    };
    m = text.match(/^(?:marca|marcar|pone|poner|pon|anota|anotar|mete|meter|agrega|agregar)\s+(.+?)\s+como\s+(.+)$/);
    if (m) return markCmd(m[1], m[2]) || { type: 'unknown' };
    m = text.match(/^(?:marca|marcar|pone|poner|pon|anota|anotar|mete|meter|agrega|agregar)\s+(.+)$/);
    if (m && /(vacaciones|festivo|feriado|cobro|vencimiento|trabajado|nocturnidad|libre|descanso|calendario)/.test(m[1]) && !/\b\d{3,}(?:[.,]\d+)?\b/.test(m[1])) {
      const rest = m[1].trim();
      // «del 30 al 2 vacaciones» / «mañana vacaciones» / «en 3 días festivo»
      let mm = rest.match(new RegExp(`^(${RANGE_RE}|${WHEN_RE})\\s+(?:como\\s+|de\\s+)?(.+)$`));
      if (mm) { const cmd = markCmd(mm[1], mm[2]); if (cmd) return cmd; }
      // «vacaciones del 30 al 2» / «festivo el próximo lunes»
      mm = rest.match(new RegExp(`^(.+?)\\s+(${RANGE_RE}|${WHEN_RE})$`));
      if (mm) { const cmd = markCmd(mm[2], mm[1]); if (cmd) return cmd; }
      return { type: 'guide', section: 'calendario', tab: 'CALENDARIO',
        message: 'Eso va en Calendario. Decime día y etiqueta, por ejemplo: «marcá mañana vacaciones», «marcá el próximo lunes como Festivo» o un rango: «marcá del 30 al 2 como Vacaciones».' };
    }

    // Subítem: «agregá subítem Luz 80 en Servicios»
    m = text.match(new RegExp(`^${V_ADD}\\s+(?:un\\s+)?subitem\\s+(.+?)\\s+${AMT}\\s+en\\s+(.+)$`));
    if (m) return { type: 'budget_subitem_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), category: cleanName(m[3]) };

    // Sueldo/nómina/cobro: no es Presupuesto; guiar a su sección.
    if (new RegExp(`^(?:${V_ADD}|${V_SET})\\s+(?:mi\\s+|el\\s+|la\\s+)?(sueldo|nomina|cobro|salario)\\b`).test(text)) {
      return { type: 'guide', section: 'sueldo', tab: 'SUELDO',
        message: 'Eso se cambia en Sueldo, no en Presupuesto. Te llevo ahí para que lo edites con sus deducciones.' };
    }

    // Ahorro explícito: meta/ahorro/hucha/objetivo
    m = text.match(new RegExp(`^${V_ADD}\\s+(?:una\\s+)?(?:meta|objetivo|hucha|ahorro)(?:\\s+de\\s+ahorro)?\\s+(?:para\\s+)?(.+?)\\s+${AMT}$`));
    if (m) return { type: 'goal_create', name: cleanName(m[1]), amount: parseAmountToken(m[2]) };
    m = text.match(new RegExp(`^(?:quiero\\s+)?(?:ahorra|ahorrar)\\s+${AMT}\\s+para\\s+(.+)$`));
    if (m) return { type: 'goal_create', name: cleanName(m[2]), amount: parseAmountToken(m[1]) };

    // Deudas explícitas: deuda/préstamo, o cualquier alta con «cuota»
    m = text.match(new RegExp(`^${V_ADD}\\s+(?:una\\s+|un\\s+)?(?:deuda|prestamo)(?:\\s+de\\s+|\\s+)(.+?)\\s+${AMT}(?:\\s+cuota\\s+${AMT})?$`));
    if (m) return { type: 'debt_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), cuota: m[3] ? parseAmountToken(m[3]) : 0 };
    m = text.match(new RegExp(`^${V_ADD}\\s+(?:una\\s+)?(tarjeta(?:\\s+de\\s+credito)?)\\s+${AMT}(?:\\s+cuota\\s+${AMT})?$`));
    if (m) return { type: 'debt_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), cuota: m[3] ? parseAmountToken(m[3]) : 0 };
    m = text.match(new RegExp(`^${V_ADD}\\s+(.+?)\\s+${AMT}\\s+cuota\\s+${AMT}$`));
    if (m) return { type: 'debt_add', name: cleanName(m[1]), amount: parseAmountToken(m[2]), cuota: parseAmountToken(m[3]) };
    // Pagar una deuda: «pagá 100 de Tarjeta»
    m = text.match(new RegExp(`^(?:paga|pagar|pagale|abona|abonar)\\s+${AMT}\\s+(?:de|a|en)\\s+(?:la\\s+)?(?:deuda\\s+)?(.+)$`));
    if (m) return { type: 'debt_pay', amount: parseAmountToken(m[1]), name: cleanName(m[2]) };

    // Sumar/aportar: manda la sección donde ya existe el nombre
    m = text.match(new RegExp(`^(?:suma|sumar|sumale|aporta|aportar|aportale|agrega|agregale|anade|mete|metele|pone|pon)\\s+${AMT}\\s+(?:a|en)\\s+(?:la\\s+|el\\s+)?(?:(meta|objetivo|hucha|deuda|prestamo|categoria|concepto)\\s+)?(.+)$`));
    if (m) {
      const amount = parseAmountToken(m[1]); const hint = m[2]; const name = cleanName(m[3]);
      if (hint && /meta|objetivo|hucha/.test(hint)) return { type: 'goal_add', amount, name };
      if (hint && /deuda|prestamo/.test(hint)) return { type: 'debt_pay', amount, name };
      if (hint) return { type: 'budget_delta', name, delta: amount };
      const sections = existingSections(ctx, name);
      if (sections.length > 1) return ambiguousExisting(name, sections, k =>
        k === 'ahorro' ? { type: 'goal_add', amount, name }
        : k === 'deudas' ? { type: 'debt_pay', amount, name }
        : { type: 'budget_delta', name, delta: amount });
      if (sections[0] === 'presupuesto') return { type: 'budget_delta', name, delta: amount };
      if (sections[0] === 'deudas') return { type: 'debt_pay', amount, name };
      if (hasWord(name, BUDGET_WORDS)) return { type: 'budget_delta', name, delta: amount };
      return { type: 'goal_add', amount, name };
    }

    // Eliminar: explícito, existente, pista de sección, y recién después Presupuesto
    m = text.match(new RegExp(`^${V_DEL}\\s+(?:la\\s+|el\\s+)?(?:meta|objetivo|hucha)(?:\\s+de\\s+ahorro)?\\s+(.+)$`));
    if (m) return { type: 'goal_delete', name: cleanName(m[1]) };
    m = text.match(new RegExp(`^${V_DEL}\\s+(?:la\\s+|el\\s+)?(?:deuda|prestamo)\\s+(.+)$`));
    if (m) return { type: 'debt_delete', name: cleanName(m[1]) };
    m = text.match(new RegExp(`^${V_DEL}\\s+(?:el\\s+|la\\s+)?(?:(concepto|categoria)\\s+)?(.+)$`));
    if (m) {
      const explicit = !!m[1]; const name = cleanName(m[2]);
      if (explicit) return { type: 'budget_delete', name };
      const sections = existingSections(ctx, name);
      if (sections.length > 1) return ambiguousExisting(name, sections, k =>
        k === 'ahorro' ? { type: 'goal_delete', name } : k === 'deudas' ? { type: 'debt_delete', name } : { type: 'budget_delete', name });
      if (sections[0] === 'ahorro') return { type: 'goal_delete', name };
      if (sections[0] === 'deudas') return { type: 'debt_delete', name };
      if (sections[0] === 'presupuesto') return { type: 'budget_delete', name };
      if (/\b(tarjeta|prestamo|deuda)\b/.test(norm(name))) return { type: 'debt_delete', name };
      if (hasWord(name, BUDGET_WORDS)) return { type: 'budget_delete', name };
      if (hasWord(name, AMBIGUOUS_WORDS)) return ambiguousExisting(name, ['presupuesto','ahorro','deudas'], k =>
        k === 'ahorro' ? { type: 'goal_delete', name } : k === 'deudas' ? { type: 'debt_delete', name } : { type: 'budget_delete', name });
      return { type: 'budget_delete', name };
    }

    // Modificar importe: «cambiá Alquiler a 700», «poné Viaje en 2000»
    m = text.match(new RegExp(`^${V_SET}\\s+(?:el\\s+|la\\s+)?(?:(meta|objetivo|hucha|deuda|prestamo|categoria|concepto)\\s+)?(.+?)\\s+(?:a|en)\\s+${AMT}$`));
    if (m) {
      const hint = m[1]; const name = cleanName(m[2]); const amount = parseAmountToken(m[3]);
      if (hint && /meta|objetivo|hucha/.test(hint)) return { type: 'goal_set', name, amount };
      if (hint && /deuda|prestamo/.test(hint)) return { type: 'debt_set', name, amount };
      if (hint) return { type: 'budget_set', name, amount };
      const sections = existingSections(ctx, name);
      if (sections.length > 1) return ambiguousExisting(name, sections, k =>
        k === 'ahorro' ? { type: 'goal_set', name, amount } : k === 'deudas' ? { type: 'debt_set', name, amount } : { type: 'budget_set', name, amount });
      if (sections[0] === 'ahorro') return { type: 'goal_set', name, amount };
      if (sections[0] === 'deudas') return { type: 'debt_set', name, amount };
      if (sections[0] === 'presupuesto' || hasWord(name, BUDGET_WORDS)) return { type: 'budget_set', name, amount };
      if (/\b(tarjeta|prestamo|deuda)\b/.test(norm(name))) return { type: 'debt_set', name, amount };
      if (hasWord(name, AMBIGUOUS_WORDS)) return ambiguousExisting(name, ['presupuesto','ahorro','deudas'], k =>
        k === 'ahorro' ? { type: 'goal_set', name, amount } : k === 'deudas' ? { type: 'debt_set', name, amount } : { type: 'budget_set', name, amount });
      return { type: 'budget_set', name, amount };
    }

    // Subir/bajar en un importe: «subí Comida 50», «bajá Tarjeta 100»
    m = text.match(new RegExp(`^(sube|subi|subir|subile|baja|bajar|bajale)\\s+(?:el\\s+|la\\s+)?(?:(meta|objetivo|hucha|deuda|prestamo|categoria|concepto)\\s+)?(.+?)\\s+${AMT}$`));
    if (m) {
      const hint = m[2]; const name = cleanName(m[3]);
      const delta = (m[1].startsWith('sub') ? 1 : -1) * (parseAmountToken(m[4]) || 0);
      if (hint && /meta|objetivo|hucha/.test(hint)) return { type: 'goal_add', amount: delta, name };
      if (hint && /deuda|prestamo/.test(hint)) return { type: 'debt_delta', name, delta };
      if (hint) return { type: 'budget_delta', name, delta };
      const sections = existingSections(ctx, name);
      if (sections.length > 1) return ambiguousExisting(name, sections, k =>
        k === 'ahorro' ? { type: 'goal_add', amount: delta, name } : k === 'deudas' ? { type: 'debt_delta', name, delta } : { type: 'budget_delta', name, delta });
      if (sections[0] === 'ahorro') return { type: 'goal_add', amount: delta, name };
      if (sections[0] === 'deudas') return { type: 'debt_delta', name, delta };
      if (sections[0] === 'presupuesto' || hasWord(name, BUDGET_WORDS)) return { type: 'budget_delta', name, delta };
      if (hasWord(name, AMBIGUOUS_WORDS)) return ambiguousExisting(name, ['presupuesto','ahorro','deudas'], k =>
        k === 'ahorro' ? { type: 'goal_add', amount: delta, name } : k === 'deudas' ? { type: 'debt_delta', name, delta } : { type: 'budget_delta', name, delta });
      return { type: 'budget_delta', name, delta };
    }

    // Agregar genérico: «agregá Comida 300» (Presupuesto),
    // «agregá Viaje 2000» (ambiguo: pregunta), nombre existente manda.
    m = text.match(new RegExp(`^${V_ADD}\\s+(?:un\\s+|una\\s+)?(?:(concepto|categoria|gasto)\\s+)?(.+?)\\s+${AMT}$`));
    if (m) {
      const explicit = !!m[1]; const name = cleanName(m[2]); const amount = parseAmountToken(m[3]);
      if (explicit) return { type: 'budget_add', name, amount };
      const sections = existingSections(ctx, name);
      if (sections.length > 1) return ambiguousAdd(name, amount, sections);
      if (sections[0] === 'ahorro') return { type: 'goal_add', amount, name };
      if (sections[0] === 'deudas') return { type: 'debt_delta', name, delta: amount };
      if (sections[0] === 'presupuesto') return { type: 'budget_add', name, amount };
      if (hasWord(name, BUDGET_WORDS)) return { type: 'budget_add', name, amount };
      if (hasWord(name, AMBIGUOUS_WORDS)) return ambiguousAdd(name, amount);
      return { type: 'budget_add', name, amount };
    }

    return { type: 'unknown' };
  }


  function parseAssistantCommand(raw, now = new Date(), ctx = {}) {
    if (isUndoLastCommand(raw)) return { type: 'undo_last' };
    const text = canonicalizeText(raw, ctx);
    if (!text) return unknownClarify(raw, text, ctx);
    const followUp = parseFollowUp(text, ctx);
    if (followUp) return followUp;
    const natural = parseNaturalCommand(text, now, ctx);
    if (natural) return applyTypoCorrection(natural, ctx);
    const fallback = sanitizeFallback(parseAssistantCommandInner(text, now, ctx), text, ctx);
    if (!fallback || fallback.type === 'unknown') return unknownClarify(raw, text, ctx);
    return applyTypoCorrection(fallback, ctx);
  }

  /* Varias órdenes: separadas por ; , «y», «luego», «después» si lo que sigue
     empieza con un verbo o consulta conocida. */
  const CMD_START = /^(deshace|deshacer|reverti|anula|llevame|abri|mostrame|guarda|ahorra|paga|pagale|abona|vacaciones|festivo|agrega|agregar|agregale|anade|anadir|crea|crear|creame|mete|meter|metele|pone|poner|pon|elimina|eliminar|borra|borrar|quita|quitar|saca|cambia|cambiar|modifica|sube|subi|subir|baja|bajar|pasa|suma|sumar|sumale|aporta|marca|marcar|cuanto|cuanta|cuando|que|cual|resumen|ayuda|subilo|subila|subile|bajalo|bajala|bajale|borralo|borrala|eliminalo|eliminala|quitalo|quitala|ponelo|ponela|dejalo|dejala|cambialo|cambiala|pasalo|pasala|convertilo|convertila|restale|en (dolares|pesos))\b/;
  function splitCommands(raw) {
    const parts = String(raw || '').split(/\s*;\s*/).flatMap(chunk =>
      chunk.split(/\s*,\s+|\s+y\s+|\s+luego\s+|\s+despues\s+/i).reduce((acc, seg) => {
        const t = seg.trim();
        if (!t) return acc;
        if (acc.length && !CMD_START.test(norm(t))) acc[acc.length - 1] += ' y ' + t;
        else acc.push(t);
        return acc;
      }, []));
    return parts.filter(Boolean);
  }
  function parseAssistantCommands(raw, now = new Date(), ctx = {}) {
    let last = ctx.last || null;
    return splitCommands(raw).map(part => {
      const cmd = parseAssistantCommand(part, now, { ...ctx, last });
      const nextLast = lastFromCmd(cmd, last);
      if (nextLast !== undefined) last = nextLast;
      return cmd;
    });
  }

  /* Coincidencia por nombre: exacta normalizada primero. Parcial solo si el
     nombre pedido es prefijo claro (>=3 letras) de UNA sola candidata.
     Nunca al revés: pedir «PruebaMeta» no coincide con «Prueba». */
  function resolveByName(list, name) {
    const items = (list || []).filter(x => x && x.name);
    const q = norm(name);
    if (!q) return { item: null, candidates: [], ambiguous: false };
    const exact = items.filter(x => norm(x.name) === q);
    if (exact.length === 1) return { item: exact[0], candidates: exact, ambiguous: false, exact: true };
    if (exact.length > 1) return { item: null, candidates: exact, ambiguous: true, exact: true };
    const prefix = q.length >= 3 ? items.filter(x => norm(x.name).startsWith(q)) : [];
    if (prefix.length === 1) return { item: prefix[0], candidates: prefix, ambiguous: false };
    if (prefix.length > 1) return { item: null, candidates: prefix, ambiguous: true };
    const maxDist = typoThreshold(q.length);
    if (maxDist) {
      const ranked = items.map(x => ({ item: x, distance: editDistance(q, x.name) }))
        .filter(r => r.distance <= maxDist).sort((a, b) => a.distance - b.distance);
      if (ranked.length) {
        const tied = ranked.filter(r => r.distance === ranked[0].distance);
        if (tied.length === 1) return { item: tied[0].item, candidates: [tied[0].item], ambiguous: false, corrected: true };
        return { item: null, candidates: tied.map(r => r.item), ambiguous: true };
      }
    }
    const similar = items.filter(x => { const n = norm(x.name); return n.includes(q) || q.includes(n); });
    return { item: null, candidates: similar, ambiguous: false };
  }
  const exactByName = (list, name) => {
    const q = norm(name);
    return (list || []).find(x => x && norm(x.name) === q) || null;
  };
  const findByName = (list, name) => resolveByName(list, name).item;


  /* ---------- v145: «deshacé lo último» e historial del chat (puro) ----------
     La frase se detecta en local y ANTES de Gemini: deshacer nunca se
     le pide a la IA. El historial guarda solo mensajes de texto (nunca
     claves ni archivos) y la última entidad mencionada. */
  function isUndoLastCommand(raw) {
    const text = norm(raw).replace(/[¿?¡!.,;:]/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(che|por favor|porfa)\s+/, '')
      .replace(/^(quiero|podes|puedes|podrias|me podes|me puedes)\s+/, '');
    return /^(deshace|deshacer|deshacelo|deshacela|reverti|revertir|revierte|anula|anular)( (lo|la|el|eso|esto|esa|ese|ultimo|ultima|anterior|accion|cambio))*$/.test(text);
  }
  const CHAT_HISTORY_KEY = 'economia-assistant-chat-v145';
  const CHAT_HISTORY_MAX = 100;
  function sanitizeChatHistory(raw) {
    let data = raw;
    if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { data = null; } }
    const list = Array.isArray(data) ? data : (Array.isArray(data?.messages) ? data.messages : []);
    const messages = list
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .map(m => ({ role: m.role, text: m.text.slice(0, 2000),
        ts: Number.isFinite(Number(m.ts)) ? Number(m.ts) : 0 }))
      .slice(-CHAT_HISTORY_MAX);
    const rawLast = !Array.isArray(data) ? data?.last : null;
    const last = rawLast && typeof rawLast === 'object' ? {
      section: normalizeSection(rawLast.section),
      name: rawLast.name ? String(rawLast.name).slice(0, 60) : null,
      amount: rawLast.amount === null || rawLast.amount === undefined || !Number.isFinite(Number(rawLast.amount))
        ? null : Number(rawLast.amount)
    } : null;
    return { messages, last: last && (last.name || last.amount !== null) ? last : null };
  }
  function appendChatMessage(history, role, text, ts = Date.now()) {
    const state = sanitizeChatHistory(history);
    const clean = String(text || '').trim().slice(0, 2000);
    if (!clean || (role !== 'user' && role !== 'assistant')) return state;
    state.messages = [...state.messages, { role, text: clean, ts }].slice(-CHAT_HISTORY_MAX);
    return state;
  }

  /* ---------- v157: historial visual de cambios de la IA (puro) ----------
     Solo guarda qué cambió y cuándo (id, fecha/hora, descripción y
     estado), en este dispositivo. Nunca claves ni archivos: la carga
     de una nómina se registra solo por su período. El botón Deshacer
     de cada cambio vive mientras la acción siga vigente en la sesión
     (las funciones de deshacer no se pueden persistir); los cambios
     de sesiones anteriores quedan visibles pero sin deshacer. */
  const CHANGE_HISTORY_KEY = 'economia-assistant-changes-v157';
  const CHANGE_HISTORY_MAX = 100;
  function sanitizeChangeHistory(raw) {
    let data = raw;
    if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch (_) { data = null; } }
    const list = Array.isArray(data) ? data : (Array.isArray(data?.changes) ? data.changes : []);
    const seen = new Set();
    const changes = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim().slice(0, 64);
      const label = String(item.label || '').trim().slice(0, 300);
      const ts = Number(item.ts);
      if (!id || !label || !Number.isFinite(ts) || ts <= 0 || seen.has(id)) continue;
      seen.add(id);
      const undoneTs = Number(item.undoneTs);
      changes.push({
        id, label, ts,
        status: item.status === 'undone' ? 'undone' : 'active',
        undoneTs: item.status === 'undone' && Number.isFinite(undoneTs) && undoneTs > 0 ? undoneTs : null
      });
    }
    return { changes: changes.slice(-CHANGE_HISTORY_MAX) };
  }
  function appendChangeEntry(history, entry) {
    const state = sanitizeChangeHistory(history);
    const id = String(entry?.id || '').trim().slice(0, 64);
    const label = String(entry?.label || '').trim().slice(0, 300);
    const ts = Number(entry?.ts) > 0 ? Number(entry.ts) : Date.now();
    if (!id || !label || state.changes.some(c => c.id === id)) return state;
    state.changes = [...state.changes, { id, label, ts, status: 'active', undoneTs: null }]
      .slice(-CHANGE_HISTORY_MAX);
    return state;
  }
  function markChangeUndone(history, id, ts = Date.now()) {
    const state = sanitizeChangeHistory(history);
    state.changes = state.changes.map(c => c.id === id && c.status !== 'undone'
      ? { ...c, status: 'undone', undoneTs: ts } : c);
    return state;
  }

  /* ---------- Gemini (interpretación; ejecución siempre local) ----------
     Solo se le manda el mensaje y nombres existentes, nunca importes,
     saldos ni totales de los datos. Devuelve acciones de lista blanca
     que luego pasan por la misma confirmación Sí/No y deshacer. */
  const ALLOWED_AI_TYPES = ['budget_add','budget_set','budget_delta','budget_delete','budget_subitem_add',
    'goal_create','goal_add','goal_delete','goal_set','debt_add','debt_delete','debt_set','debt_delta','debt_pay',
    'calendar_mark','query','goto','message','convert','help'];
  const AI_QUERIES = ['libre','patrimonio','cobro','deudas','ahorro','mayor','resumen','vacaciones','falta_meta','pagar_primero','categoria','meta','deuda','sueldo'];
  const AI_TABS = { RESUMEN: 'Inicio', SUELDO: 'Sueldo', PRESUPUESTO: 'Presupuesto', AHORROS: 'Ahorro',
    DEUDAS: 'Deudas', NOMINAS: 'Nóminas', SIMULADOR: 'Simulador', CALENDARIO: 'Calendario' };
  const validIso = iso => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
    const d = new Date(`${iso}T12:00:00`);
    return !Number.isNaN(d.getTime()) && isoOf(d) === iso;
  };
  function validateAiActions(list) {
    if (!Array.isArray(list)) return [];
    const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? undefined : Number(v);
    return list.slice(0, 5).map(a => {
      if (!a || !ALLOWED_AI_TYPES.includes(a.type)) return null;
      const out = { type: a.type };
      if (a.name) out.name = cleanName(String(a.name));
      if (a.category) out.category = cleanName(String(a.category));
      if (a.tag) out.tag = cleanName(String(a.tag));
      const amount = num(a.amount), delta = num(a.delta), cuota = num(a.cuota);
      if (amount !== undefined) out.amount = a.type === 'goal_add' ? amount : Math.abs(amount);
      if (delta !== undefined) out.delta = delta;
      if (cuota !== undefined) out.cuota = Math.abs(cuota);
      if (validIso(a.iso)) out.iso = a.iso;
      if (Array.isArray(a.isos)) {
        const isos = [...new Set(a.isos.filter(validIso))].sort();
        if (isos.length) out.isos = isos.slice(0, MAX_RANGE_DAYS);
      }
      if (AI_QUERIES.includes(a.query)) out.query = a.query;
      if (AI_TABS[a.tab]) { out.tab = a.tab; out.label = AI_TABS[a.tab]; }
      if (['USD', 'ARS'].includes(a.currency)) out.currency = a.currency;
      if (['presupuesto', 'ahorro', 'deudas', 'calendario', 'consultas'].includes(a.section)) out.section = a.section;
      if (a.type === 'message') out.message = String(a.message || '').trim().slice(0, 600);
      const hasName = !!out.name, hasAmount = out.amount !== undefined && Math.abs(out.amount) <= 1000000;
      switch (out.type) {
        case 'budget_add': case 'budget_set': case 'goal_set': case 'debt_set':
          return hasName && hasAmount && out.amount >= 0 ? out : null;
        case 'goal_create': case 'debt_add': case 'debt_pay':
          return hasName && hasAmount && out.amount > 0 ? out : null;
        case 'goal_add':
          return hasName && hasAmount && out.amount !== 0 ? out : null;
        case 'budget_delta': case 'debt_delta':
          return hasName && out.delta !== undefined && out.delta !== 0 && Math.abs(out.delta) <= 1000000 ? out : null;
        case 'budget_subitem_add':
          return hasName && !!out.category && hasAmount && out.amount >= 0 ? out : null;
        case 'budget_delete': case 'goal_delete': case 'debt_delete':
          return hasName ? out : null;
        case 'calendar_mark':
          return !!out.tag && (out.iso || out.isos?.length) ? out : null;
        case 'query':
          return out.query && (!['categoria','meta','deuda','falta_meta'].includes(out.query) || hasName) ? out : null;
        case 'goto': return out.tab ? out : null;
        case 'message': return out.message ? out : null;
        /* Sin amount es válido: puede referirse al último importe de la
           conversación, que se completa en local sin enviarlo a Gemini. */
        case 'convert': return out.currency && (out.amount === undefined || (hasAmount && out.amount >= 0)) ? out : null;
        case 'help': return out;
        default: return null;
      }
    }).filter(Boolean);
  }
  function isComplexAssistantText(raw) {
    const text = norm(raw);
    if (!text) return false;
    if (/\b(que pasa si|conviene|recomenda|recomienda|recomendacion|analiza|analisis|explica|explicame|compara|comparacion|diferencia entre|por que|deberia|en vez de|salvo que|excepto|aunque|mientras que|sin tocar|sin cambiar|prioriza|optimiza|reparte|distribui|distribuye|segun|dependiendo|teniendo en cuenta|de forma que|para que no|antes de que|despues de que)\b/.test(text)) return true;
    if (/^si\b/.test(text) || /,\s*si\b/.test(text)) return true;
    const words = text.split(' ').filter(Boolean);
    return words.length > 24 || text.length > 170;
  }
  function shouldUseGemini(raw, cmds) {
    const list = Array.isArray(cmds) ? cmds : [];
    if (!list.length) return true;
    if (list.some(c => c?.type === 'unknown')) return true;
    if (list.some(c => c?.type === 'clarify' && /no entendi/i.test(norm(c.understood || c.message || '')))) return true;
    /* Consultas/ayuda/navegación ya resueltas en local no necesitan IA,
       aunque lleven palabras como «conviene» («pagar primero»). */
    if (list.every(c => ['query','help','goto','convert','cancel'].includes(c?.type))) return false;
    return isComplexAssistantText(raw) || list.length > 3;
  }
  /* v140: con clave de Google en Ajustes, Gemini interpreta primero
     TODA orden, sin pasar por el parser local. El parser local queda
     solo como respaldo: sin clave, o si Gemini falla/no devuelve una
     acción segura ni una aclaración. */
  const shouldUseGeminiFirst = hasGeminiKey => !!hasGeminiKey;
  function buildGeminiPrompt(text, names, today, last, history) {
    const safeNames = {
      categorias: (names?.categorias || []).slice(0, 30),
      metas: (names?.metas || []).slice(0, 30),
      deudas: (names?.deudas || []).slice(0, 30),
      etiquetas: (names?.etiquetas || []).slice(0, 30)
    };
    const lastText = last?.name ? ` Último elemento mencionado en esta conversación: «${last.name}»${last.section ? ` (${last.section})` : ''}.` : '';
    const turns = (Array.isArray(history) ? history : [])
      .filter(m => m && (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
      .slice(-4)
      .map(m => `${m.role === 'user' ? 'Usuario' : 'Asistente'}: ${String(m.text).trim().slice(0, 180)}`);
    const historyText = turns.length ? `\nConversación reciente (contexto obligatorio para resolver respuestas cortas):\n${turns.join('\n')}` : '';
    return `Convertí la orden en español rioplatense o neutro a JSON {"actions":[...],"message":""} usando solo estos tipos: ${ALLOWED_AI_TYPES.join(', ')}.
Campos según el tipo: name, amount, cuota, delta, category, tag, iso (YYYY-MM-DD), isos (lista YYYY-MM-DD, máximo 62, para rangos de calendar_mark), query (${AI_QUERIES.join('|')}), tab (${Object.keys(AI_TABS).join('|')}), currency (USD|ARS, solo para convert; omití amount si se refiere al importe anterior), section (presupuesto|ahorro|deudas|calendario|consultas, solo para help), message.
Hoy es ${today}.${lastText}${historyText}
Nombres existentes (solo nombres, sin importes): ${JSON.stringify(safeNames)}.
Ejemplo obligatorio: «Agregar coml meta de ahorro Vacaciones con un valor de 3000» (con errores de tipeo) => {"actions":[{"type":"goal_create","name":"Vacaciones","amount":3000}],"message":""}. Si la orden dice explícitamente meta/objetivo de ahorro con nombre e importe, devolvé siempre goal_create; nunca actions vacío ni pidas reformular. amount debe ser número JSON sin € ni comillas. Corregí errores de tipeo evidentes según contexto. Reglas: resolvé la orden usando la conversación reciente: si el asistente preguntó un dato (por ejemplo a qué destinar un importe) y la orden actual es la respuesta corta (por ejemplo un nombre como «Vacaciones»), completá la acción con el importe y el contexto de esa conversación, sin volver a preguntar lo ya respondido; si se preguntó el destino de un importe y la respuesta es un nombre, creá una meta de ahorro goal_create con ese nombre e importe, salvo que el contexto diga explícitamente Presupuesto o Deudas. Un nombre con importe y sin fecha nunca es calendar_mark: calendario solo si hay día, fecha o rango explícitos o se pide marcar/etiquetar. «Agregá <nombre> <importe>» sin sección: si el nombre ya existe, usá su sección; si es un propósito de ahorro (vacaciones, viaje, auto, casa, fondo), goal_create; si es un gasto recurrente claro, budget_add; si no, preguntá la sección. No inventes importes, fechas, nombres ni secciones; usá un nombre existente solo si la orden o el contexto lo menciona o es inequívoco; si falta un dato o es ambiguo, devolvé {"actions":[],"message":"pregunta breve de aclaración en español"}; message solo sirve para explicar o preguntar, nunca afirmes que ya ejecutaste un cambio ni des cifras financieras que no estén en la orden; máximo 5 acciones; solo JSON válido, sin markdown.
Orden: ${JSON.stringify(String(text || ''))}`;
  }
  function normalizeAiAction(a) {
    if (!a || typeof a !== 'object') return a;
    const aliases = { create_goal:'goal_create', goal:'goal_create', meta_create:'goal_create', crear_meta:'goal_create',
      add_goal:'goal_create', savings_goal_create:'goal_create', add_budget:'budget_add', create_budget:'budget_add',
      add_debt:'debt_add', create_debt:'debt_add', mark_calendar:'calendar_mark' };
    const rawType = String(a.type || a.action || a.tipo || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const amountRaw = a.amount ?? a.importe ?? a.valor ?? a.monto ?? a.objetivo ?? a.target;
    const amount = typeof amountRaw === 'string'
      ? Number(amountRaw.replace(/[^0-9,.-]/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'))
      : amountRaw;
    return { ...a, type: aliases[rawType] || rawType,
      name: a.name ?? a.nombre ?? a.meta ?? a.goal ?? a.titulo,
      amount,
      category: a.category ?? a.categoria,
      tag: a.tag ?? a.etiqueta,
      message: a.message ?? a.mensaje ?? a.pregunta };
  }
  function parseGeminiResponse(data) {
    const content = data?.candidates?.[0]?.content?.parts?.map(part => part?.text || '').join('') || '';
    if (!content.trim()) {
      const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'sin contenido';
      const err = new Error(`Gemini no devolvió contenido (${reason})`); err.emptyResponse = true; throw err;
    }
    let json;
    const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/g, '').trim();
    try { json = JSON.parse(cleaned); }
    catch (_) {
      const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
      try { json = JSON.parse(cleaned.slice(start, end + 1)); }
      catch (_) { const err = new Error('Gemini devolvió una respuesta no válida'); err.emptyResponse = true; throw err; }
    }
    if (Array.isArray(json)) json = { actions: json };
    if (json?.result && typeof json.result === 'object') json = json.result;
    let rawActions = json?.actions ?? json?.acciones ?? json?.action ?? json?.accion ?? [];
    if (rawActions && !Array.isArray(rawActions)) rawActions = [rawActions];
    if (!rawActions.length && json?.type) rawActions = [json];
    const actions = validateAiActions(rawActions.map(normalizeAiAction));
    const message = String(json?.message || json?.mensaje || json?.pregunta || '').trim().slice(0, 600);
    return { actions, message };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseAssistantCommand, parseAssistantCommands, splitCommands, parseWhen, parseWhenRange, MAX_RANGE_DAYS, wordsToNumbers, parseAmountToken, resolveByName, exactByName, findByName, existingSections, editDistance, typoThreshold, typoCandidates, correctTypoName, convertAmount, parseFollowUp, lastFromCmd, normalizeSection, canonicalizeText, describeCommand, needsConfirmation, HELP_EXAMPLES, ALLOWED_AI_TYPES, validateAiActions, isComplexAssistantText, shouldUseGemini, shouldUseGeminiFirst, buildGeminiPrompt, parseGeminiResponse, normalizeAiAction, isUndoLastCommand, CHAT_HISTORY_KEY, CHAT_HISTORY_MAX, sanitizeChatHistory, appendChatMessage, CHANGE_HISTORY_KEY, CHANGE_HISTORY_MAX, sanitizeChangeHistory, appendChangeEntry, markChangeUndone };
    return;
  }

  /* ---------- Ejecución sobre datos reales ---------- */
  const eur = v => (typeof formatEuro === 'function' ? formatEuro(v) : `${Number(v || 0).toFixed(2)} €`);
  const escHtml = s => (typeof esc === 'function' ? esc(s) : String(s ?? ''));
  const readOnly = key => typeof isCurrentSectionReadOnly === 'function' && isCurrentSectionReadOnly(key);
  const ambiguousMsg = (what, name, candidates) =>
    `Encontré varias ${what} parecidas a «${name}»: ${candidates.map(c => `«${c.name}»`).join(', ')}. Decime el nombre completo y lo hago.`;
  const notFoundMsg = (what, name, candidates, hint) =>
    `No encontré ${what} «${name}»${candidates && candidates.length ? ` (parecida: ${candidates.map(c => `«${c.name}»`).join(', ')}, pero no es la misma)` : ''}.${hint ? ' ' + hint : ''}`;
  const monthsLen = () => Math.max(1, financeState?.months?.length || 1);
  const allMonths = amount => new Array(monthsLen()).fill(amount);

  function budgetSnapshot() {
    if (typeof commitPendingTypingSnapshot === 'function') commitPendingTypingSnapshot();
    if (typeof pushUndoSnapshot === 'function') pushUndoSnapshot(financeState);
  }
  function afterBudget(msg) {
    if (typeof saveFinanceState === 'function') saveFinanceState();
    if (typeof renderBudgetTab === 'function') renderBudgetTab();
    return { message: msg, undo: () => { if (typeof performUndo === 'function') performUndo(); } };
  }

  function execute(cmd) {
    switch (cmd.type) {
      case 'help': {
        const sec = cmd.section && HELP_EXAMPLES[cmd.section] ? cmd.section : null;
        if (sec) return { message: `Ejemplos de ${sec === 'consultas' ? 'consultas' : SECTION_LABEL[sec] || 'Calendario'}: tocá uno o escribilo con tus datos. Antes de modificar algo te muestro qué entendí y te pido confirmación.`,
          choices: HELP_EXAMPLES[sec].map(e => ({ label: e, cmd: { type: 'example', text: e } })) };
        return { message: 'Puedo trabajar en Presupuesto, Ahorro, Deudas y Calendario, responder consultas y llevarte a una sección. Si no entiendo, te muestro qué entendí y te pido aclaración con botones; nunca ejecuto a ciegas. Elegí una sección:',
          choices: [['Presupuesto','presupuesto'],['Ahorro','ahorro'],['Deudas','deudas'],['Calendario','calendario'],['Consultas','consultas']]
            .map(([label, section]) => ({ label, cmd: { type: 'help', section } })) };
      }
      case 'clarify':
        return { message: cmd.message, choices: (cmd.options || []).map(o => ({ label: o.label, cmd: o.cmd })) };
      case 'cancel': return { message: 'Cancelado, no toqué nada.' };
      case 'message': return { message: cmd.message };
      case 'example': return { message: 'Probá escribiendo: «' + cmd.text + '».' };
      case 'invalid': return { message: cmd.message };
      case 'needs_context': return { message: cmd.message };
      case 'convert': {
        let rate = Number(cmd.rate) || 0; let rateDate = '';
        if (!(rate > 0)) {
          try {
            const fx = JSON.parse(localStorage.getItem('economia-currency-converter-v1') || '{}');
            rate = Number(cmd.currency === 'USD' ? fx.usdRate : fx.arsRate) || 0;
            rateDate = String(fx.rateDate || '');
          } catch (_) {}
        }
        const keepLast = { section: cmd.section || null, name: cmd.name || null, amount: cmd.amount };
        if (!(rate > 0)) return { last: keepLast,
          message: `No tengo un tipo de cambio cargado para ${cmd.currency === 'USD' ? 'dólares' : 'pesos'}: cargalo en el conversor de la barra superior («Euros a pesos y dólares») y te convierto ${eur(cmd.amount)} sin inventar el tipo.` };
        const converted = Math.round(cmd.amount * rate * 100) / 100;
        const formatted = new Intl.NumberFormat('es-ES', { style: 'currency', currency: cmd.currency,
          maximumFractionDigits: cmd.currency === 'ARS' ? 0 : 2 }).format(converted);
        const rateLabel = rate.toLocaleString('es-ES', { maximumFractionDigits: cmd.currency === 'USD' ? 4 : 2 });
        const dateLabel = rateDate ? ` · tipo del ${new Date(rateDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : '';
        return { last: keepLast, message: `${eur(cmd.amount)} son ${formatted} (1 € = ${rateLabel} ${cmd.currency}${dateLabel}).` };
      }
      case 'query': return answerQuery(cmd.query, cmd);
      case 'budget_add': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        if (!cmd.name || cmd.amount === null) return { message: 'Decime nombre e importe, por ejemplo: «agregá Comida 300».' };
        const existing = exactByName(financeState.categories, cmd.name);
        if (existing) {
          if (Array.isArray(existing.subItems) && existing.subItems.length) {
            return { message: `«${existing.name}» ya existe y tiene subítems: cambialo desde su editor o agregá un subítem.` };
          }
          budgetSnapshot();
          existing.values = allMonths(cmd.amount);
          return { ...afterBudget(`«${existing.name}» ya existía: lo dejé en ${eur(cmd.amount)} por mes.`), last: { section: 'presupuesto', name: existing.name, amount: cmd.amount } };
        }
        if (financeState.categories.length >= 50) return { message: 'Llegaste al máximo de 50 conceptos.' };
        budgetSnapshot();
        financeState.categories.push({ id: uid('cat'), name: cmd.name, values: allMonths(cmd.amount), subItems: [] });
        return { ...afterBudget(`Listo: agregué «${cmd.name}» con ${eur(cmd.amount)} por mes en Presupuesto.`), last: { section: 'presupuesto', name: cmd.name, amount: cmd.amount } };
      }
      case 'budget_set': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates, `Si querés crearla: «agregá ${cmd.name} ${cmd.amount ?? ''}».`) };
        if (Array.isArray(cat.subItems) && cat.subItems.length) {
          return { message: `«${cat.name}» se compone de subítems: modificá un subítem, por ejemplo «agregá subítem Luz 80 en ${cat.name}».` };
        }
        budgetSnapshot();
        cat.values = allMonths(cmd.amount);
        return { ...afterBudget(`Listo: «${cat.name}» quedó en ${eur(cmd.amount)} por mes.`), last: { section: 'presupuesto', name: cat.name, amount: cmd.amount } };
      }
      case 'budget_subitem_add': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const foundCat = resolveByName(financeState.categories, cmd.category);
        if (foundCat.ambiguous) return { message: ambiguousMsg('categorías', cmd.category, foundCat.candidates) };
        const cat = foundCat.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.category, foundCat.candidates, `Creala primero: «agregá ${cmd.category} ${cmd.amount}».`) };
        budgetSnapshot();
        if (!Array.isArray(cat.subItems)) cat.subItems = [];
        let note = '';
        if (!cat.subItems.length && (cat.values || []).some(v => Number(v) > 0.005)) {
          cat.subItems.push({ id: uid('sub'), name: 'General', values: (cat.values || []).slice(0, monthsLen()),
            monthLinks: (cat.monthLinks || []).slice(),
            doneMonths: (cat.doneMonths || []).slice(), appliedAmounts: (cat.appliedAmounts || []).slice(),
            appliedLinks: (cat.appliedLinks || []).slice() });
          cat.monthLinks = [];
          cat.doneMonths = []; cat.appliedAmounts = []; cat.appliedLinks = [];
          note = ' Conservé el importe anterior como subítem «General».';
        }
        const sub = exactByName(cat.subItems, cmd.name);
        if (sub) sub.values = allMonths(cmd.amount);
        else {
          if (cat.subItems.length >= 40) return { message: `«${cat.name}» llegó al máximo de 40 subítems.` };
          cat.subItems.push({ id: uid('sub'), name: cmd.name, values: allMonths(cmd.amount) });
        }
        if (typeof syncCategoryFromSubItems === 'function') syncCategoryFromSubItems(cat, monthsLen());
        return afterBudget(`Listo: subítem «${cmd.name}» de ${eur(cmd.amount)} en «${cat.name}».${note}`);
      }
      case 'budget_delta': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates) };
        if (Array.isArray(cat.subItems) && cat.subItems.length) return { message: `«${cat.name}» se compone de subítems: ajustá un subítem.` };
        const idx = typeof getBudgetFocusMonthIndex === 'function' ? getBudgetFocusMonthIndex() : 0;
        const current = Number(cat.values?.[idx] ?? cat.values?.[0] ?? 0) || 0;
        const next = Math.max(0, Math.round((current + cmd.delta) * 100) / 100);
        budgetSnapshot();
        cat.values = allMonths(next);
        return { ...afterBudget(`Listo: «${cat.name}» pasó de ${eur(current)} a ${eur(next)} por mes.`), last: { section: 'presupuesto', name: cat.name, amount: next } };
      }
      case 'budget_delete': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar «${cat.name}» de Presupuesto?`,
          last: { section: 'presupuesto', name: cat.name, amount: Number(cat.values?.[typeof getBudgetFocusMonthIndex === 'function' ? getBudgetFocusMonthIndex() : 0]) || 0 },
          run: () => {
          /* v226: revertir lo que los checks de este concepto movieron
             en Deudas/Ahorro antes de borrarlo (con deshacer vinculado). */
          if (typeof reverseBudgetCategoryApplications === 'function') {
            if (!reverseBudgetCategoryApplications(cat)) {
              return { message: `No eliminé «${cat.name}»: no pude revertir lo aplicado por sus checks.` };
            }
          } else {
            budgetSnapshot();
          }
          financeState.categories = financeState.categories.filter(c => c.id !== cat.id);
          return { ...afterBudget(`Eliminé «${cat.name}» de Presupuesto.`), last: null };
        } };
      }
      case 'goal_create': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const existingGoal = exactByName(savingsGoals, cmd.name);
        if (existingGoal) return { message: `Ya existe una meta llamada «${existingGoal.name}».` };
        const record = normalizeSavingsGoal({ id: uid('sav'), name: cmd.name, targetAmount: cmd.amount, currentAmount: 0, createdAtMillis: Date.now(), updatedAtMillis: Date.now() });
        savingsGoals.unshift(record);
        /* v147: igual que crearla a mano — grupo desplegado, meta visible y
           filtro en «Todas», para que se vea en Ahorro al entrar. */
        if (typeof uiPrefs !== 'undefined' && uiPrefs) {
          uiPrefs.savingsGoalsExpanded = true;
          uiPrefs.savingsFilter = 'ALL';
          if (!uiPrefs.expandedSavingsIds || typeof uiPrefs.expandedSavingsIds !== 'object') uiPrefs.expandedSavingsIds = {};
          uiPrefs.expandedSavingsIds[record.id] = true;
          if (typeof saveUiPrefs === 'function') saveUiPrefs();
        }
        saveSavingsGoals();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(record, true);
        if (typeof renderSavingsTab === 'function') renderSavingsTab();
        return { message: `Listo: creé la meta «${record.name}» de ${eur(cmd.amount)}.`, undo: () => deleteGoal(record.id), last: { section: 'ahorro', name: record.name, amount: cmd.amount } };
      }
      case 'goal_add': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates, `Creala con: «creá meta ${cmd.name} 1000».`) };
        if (typeof applySavingsMovement === 'function') applySavingsMovement(goal.id, cmd.amount);
        const updated = savingsGoals.find(g => g.id === goal.id);
        return { message: `Listo: sumé ${eur(cmd.amount)} a «${goal.name}» (ahora ${eur(updated?.currentAmount ?? 0)}).`,
          undo: () => { if (typeof undoLastSavingsAction === 'function') undoLastSavingsAction(); },
          last: { section: 'ahorro', name: goal.name, amount: Number(updated?.currentAmount) || 0 } };
      }
      case 'goal_delete': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la meta «${goal.name}» (${eur(goal.currentAmount)} acumulados)?`,
          last: { section: 'ahorro', name: goal.name, amount: Number(goal.currentAmount) || 0 }, run: () => {
          const snapshot = JSON.parse(JSON.stringify(goal));
          deleteGoal(goal.id);
          return { message: `Eliminé la meta «${goal.name}».`, undo: () => restoreGoal(snapshot), last: null };
        } };
      }
      case 'debt_add': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const existingDebt = exactByName(debts, cmd.name);
        if (existingDebt) return { message: `Ya existe una deuda llamada «${existingDebt.name}».` };
        const record = normalizeDebt({
          id: uid('debt'), name: cmd.name, remainingAmount: cmd.amount, originalAmount: cmd.amount,
          reductionAmount: cmd.cuota || 0, frequency: cmd.cuota > 0 ? 'monthly' : 'manual', payDay: 1,
          lastAppliedMonth: cmd.cuota > 0 && typeof getCurrentMonthKey === 'function' ? getCurrentMonthKey() : '',
          subDebts: [], createdAtMillis: Date.now(), updatedAtMillis: Date.now()
        });
        debts.unshift(record);
        saveDebts();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(record, true);
        if (typeof renderDebtsTab === 'function') renderDebtsTab();
        if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
        return { message: `Listo: agregué la deuda «${record.name}» de ${eur(cmd.amount)}${cmd.cuota ? ` con cuota mensual de ${eur(cmd.cuota)}` : ''}.`,
          undo: () => deleteDebt(record.id), last: { section: 'deudas', name: record.name, amount: cmd.amount } };
      }
      case 'debt_delete': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(debts, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('deudas', cmd.name, found.candidates) };
        const debt = found.item;
        if (!debt) return { message: notFoundMsg('la deuda', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la deuda «${debt.name}» (${eur(debt.remainingAmount)} pendientes)?`,
          last: { section: 'deudas', name: debt.name, amount: Number(debt.remainingAmount) || 0 }, run: () => {
          const snapshot = JSON.parse(JSON.stringify(debt));
          deleteDebt(debt.id);
          return { message: `Eliminé la deuda «${debt.name}».`, undo: () => restoreDebt(snapshot), last: null };
        } };
      }
      case 'calendar_mark': {
        if (readOnly('calendar')) return { message: 'Calendario está en modo solo ver: no puedo marcar días.' };
        const foundTag = resolveByName(calendarState?.tags, cmd.tag);
        if (foundTag.ambiguous) return { message: ambiguousMsg('etiquetas', cmd.tag, foundTag.candidates) };
        const tag = foundTag.item;
        if (!tag) return { message: `No tenés una etiqueta «${cmd.tag}». Las tuyas: ${(calendarState?.tags || []).map(t => t.name).join(', ')}.` };
        const isos = [...new Set((Array.isArray(cmd.isos) && cmd.isos.length ? cmd.isos : [cmd.iso])
          .filter(iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '')))].sort();
        if (!isos.length) return { message: 'No entendí qué día marcar. Probá: «marcá mañana vacaciones» o «marcá del 30 al 2 como Vacaciones».' };
        if (isos.length > MAX_RANGE_DAYS)
          return { message: `Ese rango tiene ${isos.length} días y el máximo por orden es ${MAX_RANGE_DAYS}. Partilo en dos.` };
        if (!calendarState.days) calendarState.days = {};
        const prevByIso = new Map(isos.map(iso => [iso,
          calendarState.days[iso] ? JSON.parse(JSON.stringify(calendarState.days[iso])) : null]));
        isos.forEach(iso => {
          const day = calendarState.days[iso] || { tagIds: [] };
          if (!Array.isArray(day.tagIds)) day.tagIds = [];
          if (!day.tagIds.includes(tag.id)) day.tagIds.push(tag.id);
          calendarState.days[iso] = day;
        });
        if (typeof saveCalendarState === 'function') saveCalendarState(true);
        if (typeof renderCalendarTab === 'function') renderCalendarTab();
        const fmtDay = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
        const message = isos.length === 1
          ? `Listo: marqué el ${fmtDay(isos[0])} como «${tag.name}».`
          : `Listo: marqué ${isos.length} días como «${tag.name}», del ${fmtDay(isos[0])} al ${fmtDay(isos[isos.length - 1])}.`;
        return { message, undo: () => {
          if (readOnly('calendar')) return;
          prevByIso.forEach((prev, iso) => {
            if (prev) calendarState.days[iso] = prev; else delete calendarState.days[iso];
          });
          if (typeof saveCalendarState === 'function') saveCalendarState(true);
          if (typeof renderCalendarTab === 'function') renderCalendarTab();
        } };
      }

      case 'ambiguous':
        return { message: cmd.message || `«${cmd.name}» puede ir en más de una sección. ¿Dónde lo querés?`,
          choices: (cmd.options || []).map(o => ({ label: o.label, cmd: o.cmd })) };
      case 'guide':
        return { message: cmd.message, choices: cmd.tab ? [{ label: `Ir a ${cmd.section === 'sueldo' ? 'Sueldo' : 'Calendario'}`, cmd: { type: 'goto', tab: cmd.tab } }] : [] };
      case 'goto':
        if (typeof switchTab === 'function') switchTab(cmd.tab);
        return { message: `Te llevé a ${cmd.label || 'esa sección'}; cerrá el asistente para verla.` };
      case 'goal_set': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates, `Creala con: «creá meta ${cmd.name} ${cmd.amount ?? ''}».`) };
        const prev = JSON.parse(JSON.stringify(goal));
        goal.targetAmount = cmd.amount; goal.updatedAtMillis = Date.now();
        saveSavingsGoals();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(goal, true);
        if (typeof renderSavingsTab === 'function') renderSavingsTab();
        return { message: `Listo: la meta «${goal.name}» quedó en ${eur(cmd.amount)}.`, undo: () => replaceGoal(prev), last: { section: 'ahorro', name: goal.name, amount: cmd.amount } };
      }
      case 'debt_set':
      case 'debt_delta':
      case 'debt_pay': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(debts, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('deudas', cmd.name, found.candidates) };
        const debt = found.item;
        if (!debt) return { message: notFoundMsg('la deuda', cmd.name, found.candidates, `Creala con: «agregá deuda ${cmd.name} ${cmd.amount ?? ''}».`) };
        const prev = JSON.parse(JSON.stringify(debt));
        const before = Number(debt.remainingAmount) || 0;
        const next = cmd.type === 'debt_set' ? cmd.amount
          : cmd.type === 'debt_pay' ? Math.max(0, before - (cmd.amount || 0))
          : Math.max(0, before + (cmd.delta || 0));
        debt.remainingAmount = Math.round(next * 100) / 100;
        if (debt.remainingAmount > (Number(debt.originalAmount) || 0)) debt.originalAmount = debt.remainingAmount;
        debt.updatedAtMillis = Date.now();
        saveDebts();
        if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(debt, true);
        if (typeof renderDebtsTab === 'function') renderDebtsTab();
        if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
        const verb = cmd.type === 'debt_pay' ? `pagué ${eur(cmd.amount)} de` : 'dejé';
        return { message: `Listo: ${verb} «${debt.name}» en ${eur(debt.remainingAmount)} pendientes.`, undo: () => replaceDebt(prev), last: { section: 'deudas', name: debt.name, amount: debt.remainingAmount } };
      }
      default:
        return { message: 'No te entendí. Probá por ejemplo: «agregá Comida 300» (Presupuesto), «creá meta Viaje 2000» (Ahorro), «agregá Tarjeta 500 cuota 50» (Deudas), «marcá del 30 al 2 como Vacaciones» (Calendario) o «cuánto tengo libre».' };
    }
  }

  function deleteGoal(id) {
    savingsGoals = savingsGoals.filter(g => g.id !== id);
    saveSavingsGoals();
    if (typeof cloudState !== 'undefined' && cloudState.user && typeof deleteSavingsGoalFromCloud === 'function') deleteSavingsGoalFromCloud(id);
    if (typeof renderSavingsTab === 'function') renderSavingsTab();
  }
  function restoreGoal(snapshot) {
    const record = normalizeSavingsGoal({ ...snapshot, updatedAtMillis: Date.now() });
    savingsGoals.unshift(record);
    saveSavingsGoals();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(record, true);
    if (typeof renderSavingsTab === 'function') renderSavingsTab();
  }
  function deleteDebt(id) {
    debts = debts.filter(d => d.id !== id);
    saveDebts();
    if (typeof cloudState !== 'undefined' && cloudState.user && typeof deleteDebtFromCloud === 'function') deleteDebtFromCloud(id);
    if (typeof renderDebtsTab === 'function') renderDebtsTab();
    if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
  }
  function restoreDebt(snapshot) {
    const record = normalizeDebt({ ...snapshot, updatedAtMillis: Date.now() });
    debts.unshift(record);
    saveDebts();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(record, true);
    if (typeof renderDebtsTab === 'function') renderDebtsTab();
    if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
  }

  function replaceGoal(snapshot) {
    const record = normalizeSavingsGoal({ ...snapshot, updatedAtMillis: Date.now() });
    savingsGoals = savingsGoals.map(g => g.id === record.id ? record : g);
    saveSavingsGoals();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleSavingsCloudSave(record, true);
    if (typeof renderSavingsTab === 'function') renderSavingsTab();
  }
  function replaceDebt(snapshot) {
    const record = normalizeDebt({ ...snapshot, updatedAtMillis: Date.now() });
    debts = debts.map(d => d.id === record.id ? record : d);
    saveDebts();
    if (typeof cloudState !== 'undefined' && cloudState.user) scheduleDebtCloudSave(record, true);
    if (typeof renderDebtsTab === 'function') renderDebtsTab();
    if (typeof refreshDebtActiveCountHeader === 'function') refreshDebtActiveCountHeader();
  }

  function answerQuery(query, cmd = {}) {
    let data = null;
    try { if (typeof computeHomeSummaryData === 'function') data = computeHomeSummaryData(); } catch (_) {}
    const saved = data?.savingsOverview?.totalSaved
      ?? (savingsGoals || []).reduce((s, g) => s + (Number(g.currentAmount) || 0), 0);
    const debtTotal = data?.debtSummary?.totalRemaining
      ?? (debts || []).reduce((s, d) => s + (Number(d.remainingAmount) || 0), 0);
    if (query === 'sueldo') {
      if (!data) return { message: 'No pude leer tu sueldo ahora.' };
      return { message: `Tu ingreso neto de ${data.monthLabel} es ${eur(data.netIncome)}.`, last: { section: null, name: null, amount: data.netIncome } };
    }
    if (query === 'categoria') {
      const found = resolveByName(financeState?.categories, cmd.name);
      if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
      const cat = found.item;
      if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates) };
      const idx = typeof getBudgetFocusMonthIndex === 'function' ? getBudgetFocusMonthIndex() : 0;
      const amount = Number(cat.values?.[idx] ?? cat.values?.[0] ?? 0) || 0;
      return { message: `En Presupuesto, «${cat.name}» tiene ${eur(amount)} por mes.`, last: { section: 'presupuesto', name: cat.name, amount } };
    }
    if (query === 'meta') {
      const found = resolveByName(savingsGoals, cmd.name);
      if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
      const g = found.item;
      if (!g) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
      return { message: `En la meta «${g.name}» llevás ${eur(g.currentAmount)} de ${eur(g.targetAmount)}.`, last: { section: 'ahorro', name: g.name, amount: Number(g.currentAmount) || 0 } };
    }
    if (query === 'deuda') {
      const found = resolveByName(debts, cmd.name);
      if (found.ambiguous) return { message: ambiguousMsg('deudas', cmd.name, found.candidates) };
      const d = found.item;
      if (!d) return { message: notFoundMsg('la deuda', cmd.name, found.candidates) };
      return { message: `De «${d.name}» te quedan ${eur(d.remainingAmount)} pendientes.`, last: { section: 'deudas', name: d.name, amount: Number(d.remainingAmount) || 0 } };
    }
    if (query === 'libre') {
      if (!data) return { message: 'No pude calcular tu libre ahora.' };
      return { message: `En ${data.monthLabel} tenés ${eur(data.free)} libres (ingreso ${eur(data.netIncome)} − presupuesto ${eur(data.budgeted)}).`, last: { section: null, name: null, amount: data.free } };
    }
    if (query === 'patrimonio') {
      const net = Math.round((saved - debtTotal) * 100) / 100;
      return { message: `Tu patrimonio neto es ${typeof formatSignedEuro === 'function' ? formatSignedEuro(net) : eur(net)} (ahorro ${eur(saved)} − deudas ${eur(debtTotal)}).`, last: { section: null, name: null, amount: net } };
    }
    if (query === 'deudas') return { message: debtTotal > 0.005 ? `Debés ${eur(debtTotal)} en total.` : 'No tenés deudas pendientes cargadas. 🎉', last: { section: 'deudas', name: null, amount: debtTotal } };
    if (query === 'ahorro') return { message: `Tenés ${eur(saved)} ahorrados en tus metas.`, last: { section: 'ahorro', name: null, amount: saved } };
    if (query === 'falta_meta') {
      const found = resolveByName(savingsGoals, cmd.name);
      if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
      const g = found.item;
      if (!g) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
      const falta = Math.max(0, (Number(g.targetAmount) || 0) - (Number(g.currentAmount) || 0));
      return { message: falta <= 0.005 ? `«${g.name}» ya está completa: ${eur(g.currentAmount)} de ${eur(g.targetAmount)}. 🎉`
        : `Para «${g.name}» te faltan ${eur(falta)} (llevás ${eur(g.currentAmount)} de ${eur(g.targetAmount)}).`,
        last: { section: 'ahorro', name: g.name, amount: falta } };
    }
    if (query === 'mayor') {
      const top = data?.slices?.[0];
      if (!top) return { message: 'No tenés categorías con importe este mes.' };
      return { message: `Tu categoría mayor es «${top.name}»: ${eur(top.amount)} (${top.pct} % del presupuesto).`, last: { section: 'presupuesto', name: top.name, amount: top.amount } };
    }
    if (query === 'pagar_primero') {
      const items = [];
      (debts || []).forEach(d => {
        const subs = (d.subDebts || []).filter(x => Number(x.remainingAmount) > 0.005);
        if (subs.length) subs.forEach(x => items.push({ name: x.name, balance: Number(x.remainingAmount) || 0,
          payment: Number(x.reductionAmount) || 0, rate: Number(d.interestRate) || 0 }));
        else if (Number(d.remainingAmount) > 0.005) items.push({ name: d.name,
          balance: Number(d.remainingAmount) || 0, payment: Number(d.reductionAmount) || 0,
          rate: Number(d.interestRate) || 0 });
      });
      if (!items.length) return { message: 'No tenés deudas pendientes cargadas, así que no hay nada que priorizar. 🎉' };
      const byRate = items.slice().sort((a, b) => b.rate - a.rate || a.balance - b.balance);
      const byBalance = items.slice().sort((a, b) => a.balance - b.balance);
      const top = byRate[0];
      const monthlyInterest = top.balance * top.rate / 1200;
      let message = `Te conviene pagar primero «${top.name}»: debe ${eur(top.balance)}` +
        (top.rate > 0 ? ` al ${String(top.rate).replace('.', ',')} % anual, el interés más alto (unos ${eur(monthlyInterest)}/mes de interés)` : ', sin interés cargado') +
        (top.payment > 0 ? `, con cuota de ${eur(top.payment)}/mes` : '') + '.';
      if (items.length > 1) {
        message += ` Orden sugerido (avalancha, mayor interés primero): ${byRate.map(x => `«${x.name}»`).join(' → ')}.`;
        if (byBalance[0].name !== top.name)
          message += ` Si preferís cerrar una rápido para motivarte (bola de nieve), la más chica es «${byBalance[0].name}» (${eur(byBalance[0].balance)}), aunque ahorrás menos interés.`;
      }
      message += ' Pagá siempre al menos la cuota de todas y destiná el extra a esa primera.';
      return { message, last: { section: 'deudas', name: top.name, amount: top.balance } };
    }
    if (query === 'resumen') {
      if (!data) return { message: 'No pude armar el resumen ahora.' };
      const top = data.slices?.[0];
      const net = Math.round((saved - debtTotal) * 100) / 100;
      const lines = [
        `📋 Resumen de ${data.monthLabel}`,
        `• Ingreso neto: ${eur(data.netIncome)} · Presupuesto: ${eur(data.budgeted)} · Libre: ${eur(data.free)}`,
        top ? `• Mayor categoría: «${top.name}» ${eur(top.amount)} (${top.pct} % del presupuesto)` : null,
        `• Ahorro: ${eur(saved)} · Deudas: ${eur(debtTotal)} · Patrimonio neto: ${typeof formatSignedEuro === 'function' ? formatSignedEuro(net) : eur(net)}`,
        data.nextPayday ? `• Próximo cobro: ${data.nextPayday.dateLabel}${data.nextPayday.diffDays > 0 ? ` (en ${data.nextPayday.diffDays} días)` : ' (hoy)'}` : null,
        data.upcoming?.[0] ? `• Próximo vencimiento: ${data.upcoming[0].title || data.upcoming[0].name || ''}${data.upcoming[0].diffDays != null ? ` (en ${data.upcoming[0].diffDays} días)` : ''}` : null,
        data.free < 0 ? '⚠️ Este mes el presupuesto supera tu ingreso: revisá la categoría mayor o bajá algún importe.' :
          '✅ El mes cierra con margen libre.'
      ].filter(Boolean);
      return { message: lines.join('\n') };
    }
    if (query === 'vacaciones') {
      const ids = new Set((calendarState?.tags || []).filter(t => t && (t.id === 'tag_vacation' || /vacac/i.test(String(t.name || '')))).map(t => t.id));
      const today = new Date(); const todayIso = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
      const next = Object.entries(calendarState?.days || {}).filter(([iso, day]) => iso >= todayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => ids.has(id))).sort()[0];
      if (!next) return { message: 'No tenés vacaciones marcadas. Probá: «marcá del 30 al 2 como Vacaciones».' };
      const diff = Math.round((new Date(next[0] + 'T12:00:00') - new Date(todayIso + 'T12:00:00')) / 86400000);
      const label = new Date(next[0] + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
      return { message: diff === 0 ? '¡Estás de vacaciones! 🏖️' : diff === 1 ? `¡Mañana empiezan tus vacaciones (${label})!` : `Faltan ${diff} días para tus vacaciones (${label}).` };
    }
    if (query === 'cobro') {
      const p = data?.nextPayday;
      if (!p) return { message: 'No tenés ningún día marcado como «Cobro» en el calendario. Marcá uno, por ejemplo: «marcá el 30 como Cobro».' };
      return { message: p.diffDays === 0 ? 'Cobrás hoy. 💶' : p.diffDays === 1 ? `Cobrás mañana (${p.dateLabel}).` : `Cobrás el ${p.dateLabel}, en ${p.diffDays} días.` };
    }
    return { message: 'No te entendí.' };
  }

  /* ---------- Gemini automático con la clave de Ajustes ----------
     Misma clave (customization.geminiApiKey) y mismo endpoint/modelo
     que Nóminas; Julian no tiene que pegar nada en el asistente. */
  const geminiApiKey = () => {
    try { return typeof customization !== 'undefined' ? String(customization?.geminiApiKey || '').trim() : ''; }
    catch (_) { return ''; }
  };
  const geminiModel = () => {
    try { return typeof GEMINI_MODEL !== 'undefined' && GEMINI_MODEL ? GEMINI_MODEL : 'gemini-3.5-flash-lite'; }
    catch (_) { return 'gemini-3.5-flash-lite'; }
  };
  async function askGemini(text, last, history) {
    const apiKey = geminiApiKey();
    if (!apiKey) return null;
    const names = {
      categorias: (financeState?.categories || []).map(c => c.name).filter(Boolean),
      metas: (savingsGoals || []).map(g => g.name).filter(Boolean),
      deudas: (debts || []).map(d => d.name).filter(Boolean),
      etiquetas: (calendarState?.tags || []).map(t => t.name).filter(Boolean)
    };
    const prompt = buildGeminiPrompt(text, names, isoOf(new Date()), last, history);
    /* v245: si el modelo principal está saturado (503), sin cuota
       (429) o no devuelve acción, se reintenta con modelos Gemini
       alternativos disponibles antes de mostrar error. */
    const models = (typeof geminiModels === 'function') ? geminiModels() : [...new Set([geminiModel(), 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'].filter(Boolean))];
    let lastErr = null;
    for (let i = 0; i < models.length; i++) {
      if (i) await new Promise(r => setTimeout(r, 650));
      try {
        const repair = i ? '\nReintento: devolvé solo el JSON pedido. Si la orden es crear una meta de ahorro con nombre e importe, la única salida válida es una acción goal_create con name y amount numérico; no devuelvas actions vacío.' : '';
        const resp = await geminiFetch({ model: models[i], apiKey, kind: 'asistente', body: {
            contents: [{ parts: [{ text: prompt + repair }] }],
            generationConfig: geminiGenerationConfig(700)
          } });
        if (!resp.ok) {
          const errData = await resp.json().catch(() => ({}));
          const err = new Error(errData?.error?.message || `HTTP ${resp.status}`);
          err.status = resp.status;
          throw err;
        }
        const result = parseGeminiResponse(await resp.json());
        if (result.actions.length || result.message) return result;
        const err = new Error('Gemini respondió sin una acción segura ni una pregunta');
        err.emptyResponse = true;
        throw err;
      } catch (err) {
        lastErr = err;
        const detail = String(err?.message || '');
        if (err?.status === 429) break; // v255: sin cascada ante cuota
        if (/api key|api_key|invalid.*key|key.*invalid/i.test(detail)) break;
        if (!err?.emptyResponse && ![400, 404, 408, 429, 500, 502, 503, 504].includes(err?.status) && err?.status) break;
      }
    }
    throw lastErr || new Error('Gemini no respondió');
  }

  /* ---------- Avatar editable (v143) ----------
     Seis bases rápidas y editor completo en SVG propio, sin imágenes
     externas. Se guarda solo en este dispositivo y se aplica al botón
     flotante, al renglón de Inicio y a todo el chat. */
  const ASSISTANT_AVATARS = [
    { id: 'popi', name: 'Popi' },
    { id: 'robot', name: 'Robot' },
    { id: 'orbe', name: 'Orbe' },
    { id: 'gato', name: 'Gato' },
    { id: 'buho', name: 'Búho' },
    { id: 'astronauta', name: 'Astronauta' }
  ];
  const AVATAR_STORAGE_KEY = 'economia-assistant-avatar-v142';
  const AVATAR_CUSTOM_STORAGE_KEY = 'economia-assistant-avatar-custom-v143';
  const AVATAR_BACKGROUNDS = {
    violeta: ['#312e81', '#7c3aed', '#ec4899'],
    oceano: ['#0f766e', '#0284c7', '#2563eb'],
    atardecer: ['#7c2d12', '#ea580c', '#facc15'],
    bosque: ['#052e16', '#15803d', '#14b8a6'],
    noche: ['#020617', '#1e293b', '#475569'],
    rosa: ['#831843', '#db2777', '#f9a8d4'],
    dorado: ['#451a03', '#b45309', '#f59e0b'],
    grafito: ['#111827', '#374151', '#6b7280']
  };
  const AVATAR_PRESETS = {
    popi: { base:'popi', hairStyle:'largo', hairColor:'#d97706', skin:'#f6c9a0', eyeStyle:'redondos', eyeColor:'#1f2937', freckles:true, noseRing:true, glasses:'sin', clothingType:'remera', clothingColor:'#111827', background:'violeta', accessory:'destello' },
    robot: { base:'robot', hairStyle:'calvo', hairColor:'#38bdf8', skin:'#f8fafc', eyeStyle:'redondos', eyeColor:'#22d3ee', freckles:false, noseRing:false, glasses:'sin', clothingType:'buzo', clothingColor:'#2563eb', background:'oceano', accessory:'ninguno' },
    orbe: { base:'orbe', hairStyle:'calvo', hairColor:'#f472b6', skin:'#c084fc', eyeStyle:'felices', eyeColor:'#ffffff', freckles:false, noseRing:false, glasses:'sin', clothingType:'remera', clothingColor:'#7c3aed', background:'noche', accessory:'destello' },
    gato: { base:'gato', hairStyle:'corto', hairColor:'#d97706', skin:'#fbbf24', eyeStyle:'redondos', eyeColor:'#1f2937', freckles:false, noseRing:false, glasses:'sin', clothingType:'buzo', clothingColor:'#0f766e', background:'bosque', accessory:'ninguno' },
    buho: { base:'buho', hairStyle:'recogido', hairColor:'#f59e0b', skin:'#0d9488', eyeStyle:'redondos', eyeColor:'#1f2937', freckles:false, noseRing:false, glasses:'sin', clothingType:'camisa', clothingColor:'#ccfbf1', background:'oceano', accessory:'ninguno' },
    astronauta: { base:'astronauta', hairStyle:'largo', hairColor:'#92400e', skin:'#f6c9a0', eyeStyle:'redondos', eyeColor:'#1f2937', freckles:true, noseRing:false, glasses:'sin', clothingType:'campera', clothingColor:'#e2e8f0', background:'noche', accessory:'estrella' }
  };
  const AVATAR_CHOICES = {
    base: [['popi','Popi'],['robot','Robot'],['orbe','Orbe'],['gato','Gato'],['buho','Búho'],['astronauta','Astronauta']],
    hairStyle: [['largo','Largo'],['corto','Corto'],['recogido','Recogido'],['calvo','Calvo']],
    eyeStyle: [['redondos','Redondos'],['felices','Felices'],['guino','Guiño'],['dormidos','Dormidos']],
    glasses: [['sin','Sin gafas'],['redondas','Redondas'],['cuadradas','Cuadradas'],['sol','De sol']],
    clothingType: [['remera','Remera'],['buzo','Buzo'],['camisa','Camisa'],['campera','Campera']],
    background: [['violeta','Violeta'],['oceano','Océano'],['atardecer','Atardecer'],['bosque','Bosque'],['noche','Noche'],['rosa','Rosa'],['dorado','Dorado'],['grafito','Grafito']],
    accessory: [['ninguno','Ninguno'],['destello','Destello'],['auriculares','Auriculares'],['gorra','Gorra'],['mono','Moño'],['estrella','Estrella']]
  };
  const AVATAR_COLORS = {
    hairColor: ['#111827','#3f2d20','#92400e','#d97706','#f59e0b','#dc2626','#ec4899','#8b5cf6','#2563eb','#14b8a6','#e5e7eb'],
    skin: ['#ffe0bd','#f6c9a0','#e8b08a','#c68642','#8d5524','#5c3836','#f8fafc','#fbbf24','#0d9488','#c084fc'],
    eyeColor: ['#1f2937','#92400e','#15803d','#2563eb','#0891b2','#7c3aed','#db2777','#ffffff'],
    clothingColor: ['#111827','#f8fafc','#dc2626','#ea580c','#f59e0b','#16a34a','#0f766e','#2563eb','#7c3aed','#db2777','#ccfbf1']
  };
  const AVATAR_FIELD_LABELS = {
    base:'Personaje', hairStyle:'Pelo', hairColor:'Color de pelo', skin:'Piel',
    eyeStyle:'Ojos', eyeColor:'Color de ojos', freckles:'Pecas', noseRing:'Aro en la nariz',
    glasses:'Gafas', clothingType:'Ropa', clothingColor:'Color de ropa',
    background:'Fondo', accessory:'Accesorio'
  };
  function sanitizeAvatarConfig(raw) {
    const base = raw && AVATAR_PRESETS[raw.base] ? raw.base : 'popi';
    const cfg = { ...AVATAR_PRESETS[base] };
    if (!raw || typeof raw !== 'object') return cfg;
    for (const [field, choices] of Object.entries(AVATAR_CHOICES)) {
      if (choices.some(([value]) => value === raw[field])) cfg[field] = raw[field];
    }
    for (const field of Object.keys(AVATAR_COLORS)) {
      if (/^#[0-9a-f]{6}$/i.test(String(raw[field] || ''))) cfg[field] = raw[field];
    }
    cfg.freckles = !!raw.freckles;
    cfg.noseRing = !!raw.noseRing;
    return cfg;
  }
  function getAssistantAvatarConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(AVATAR_CUSTOM_STORAGE_KEY) || 'null');
      if (saved) return sanitizeAvatarConfig(saved);
      const legacy = localStorage.getItem(AVATAR_STORAGE_KEY);
      if (AVATAR_PRESETS[legacy]) return { ...AVATAR_PRESETS[legacy] };
    } catch (_) {}
    return { ...AVATAR_PRESETS.popi };
  }
  function saveAssistantAvatarConfig(config) {
    const cfg = sanitizeAvatarConfig(config);
    try {
      localStorage.setItem(AVATAR_CUSTOM_STORAGE_KEY, JSON.stringify(cfg));
      localStorage.setItem(AVATAR_STORAGE_KEY, cfg.base);
    } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('assistant');
    return cfg;
  }
  function getAssistantAvatar() { return getAssistantAvatarConfig().base; }
  function setAssistantAvatar(id) {
    if (!AVATAR_PRESETS[id]) return getAssistantAvatar();
    saveAssistantAvatarConfig(AVATAR_PRESETS[id]);
    return id;
  }
  let avatarInstance = 0;
  /* v146: sombreado para dar volumen estilo imagen 3D (luz, sombra y
     brillo derivados de cada color elegido en el editor). */
  function shadeColor(hex, amount) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
    const mix = amount >= 0 ? 255 : 0, t = Math.abs(amount);
    const ch = shift => clamp(((n >> shift) & 255) + (mix - ((n >> shift) & 255)) * t);
    return `#${[16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('')}`;
  }
  function applyAssistantChatGradient(overlayEl) {
    if (!overlayEl) return;
    const cfg = getAssistantAvatarConfig();
    const bg = AVATAR_BACKGROUNDS[cfg.background] || AVATAR_BACKGROUNDS.violeta;
    overlayEl.style.setProperty('--ai-bg-1', bg[0]);
    overlayEl.style.setProperty('--ai-bg-2', bg[1]);
    overlayEl.style.setProperty('--ai-bg-3', bg[2]);
  }
  function assistantAvatarSvg(suffix, avatarId = null, configOverride = null) {
    const cfg = sanitizeAvatarConfig(configOverride || (avatarId ? AVATAR_PRESETS[avatarId] : getAssistantAvatarConfig()));
    const uid = `${cfg.base}-${String(suffix || 'x').replace(/[^a-z0-9-]/gi, '')}-${++avatarInstance}`;
    const bg = AVATAR_BACKGROUNDS[cfg.background] || AVATAR_BACKGROUNDS.violeta;
    const hair = cfg.hairColor, skin = cfg.skin, eye = cfg.eyeColor, cloth = cfg.clothingColor;
    const isHuman = cfg.base === 'popi' || cfg.base === 'astronauta';
    let back = '', head = '', face = '', hairFront = '', extras = '';

    if (cfg.hairStyle === 'largo' && isHuman) {
      back += `<path d="M16 60c1-15 3-27 8-35 3-5 8-8 14-7 8 1 12 8 13 17 .6 7 0 16-2 25H16z" fill="url(#avhair-${uid})"/>`;
    }
    if (cfg.base === 'gato') back += `<path d="M17 25l-3-13 13 7zM47 25l3-13-13 7z" fill="url(#avskin-${uid})"/><path d="M18.5 22l-1.6-6.5 6.8 3.8zM45.5 22l1.6-6.5-6.8 3.8z" fill="#fbcfe8"/>`;
    if (cfg.base === 'robot') back += `<path d="M32 7v9" stroke="#bae6fd" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="6.5" r="3.4" fill="#fde68a"/><rect x="11" y="27" width="6" height="12" rx="3" fill="#93c5fd"/><rect x="47" y="27" width="6" height="12" rx="3" fill="#93c5fd"/>`;
    if (cfg.base === 'astronauta') back += `<circle cx="32" cy="30" r="21" fill="#f8fafc"/><circle cx="32" cy="30" r="21" fill="none" stroke="#cbd5e1" stroke-width="1.6"/>`;
    if (cfg.base === 'orbe') back += `<ellipse cx="32" cy="34" rx="26" ry="9" fill="none" stroke="#67e8f9" stroke-width="2.4" transform="rotate(-14 32 34)" opacity=".85"/>`;

    if (cfg.base === 'robot') {
      head = `<rect x="17" y="15" width="30" height="35" rx="11" fill="url(#avskin-${uid})"/><rect x="21" y="21" width="22" height="20" rx="8" fill="#0f172a"/>`;
    } else if (cfg.base === 'orbe') {
      head = `<circle cx="32" cy="32" r="18" fill="url(#avskin-${uid})"/><ellipse cx="25" cy="24" rx="6" ry="3.6" fill="#fff" opacity=".5" transform="rotate(-24 25 24)"/>`;
    } else if (cfg.base === 'gato') {
      head = `<ellipse cx="32" cy="36" rx="19" ry="17" fill="url(#avskin-${uid})"/><path d="M25 21v6M32 19.5V26M39 21v6" stroke="${hair}" stroke-width="2.4" stroke-linecap="round"/>`;
    } else if (cfg.base === 'buho') {
      head = `<ellipse cx="32" cy="35" rx="19" ry="21" fill="url(#avskin-${uid})"/><circle cx="24.5" cy="30" r="8" fill="#f8fafc"/><circle cx="39.5" cy="30" r="8" fill="#f8fafc"/>`;
    } else {
      head = `<ellipse cx="32" cy="31" rx="11.5" ry="13.5" fill="url(#avskin-${uid})"/>`;
    }

    if (cfg.hairStyle === 'largo') {
      hairFront = isHuman
        ? `<path d="M20.5 29c0-9.5 5-15.5 12.5-15.5 6.5 0 10.5 5 10.5 12.5-4-4.5-8.5-6.5-12.5-5.5-4.2 1-7.5 4-10.5 8.5z" fill="url(#avhair-${uid})"/><path d="M20 30c-1 8 0 16 2 22h4c-2-7-3-14-2.5-21zM44 30c1 8 0 16-2 22h-4c2-7 3-14 2.5-21z" fill="url(#avhair-${uid})"/>`
        : `<path d="M18 27c2-8 7-12 14-12s12 4 14 12c-4-4-9-6-14-6s-10 2-14 6z" fill="url(#avhair-${uid})"/>`;
    } else if (cfg.hairStyle === 'corto') {
      hairFront = `<path d="M19 28c1-9 6-14 13-14s12 5 13 14c-3.5-4-8-6-13-6s-9.5 2-13 6z" fill="url(#avhair-${uid})"/>`;
    } else if (cfg.hairStyle === 'recogido') {
      hairFront = `<circle cx="32" cy="12" r="6" fill="url(#avhair-${uid})"/><path d="M20 28c1-8.5 5.5-13.5 12-13.5S43 19.5 44 28c-3.5-4-7.5-6-12-6s-8.5 2-12 6z" fill="url(#avhair-${uid})"/>`;
    }

    const eyeY = cfg.base === 'buho' ? 30 : cfg.base === 'gato' ? 35 : cfg.base === 'orbe' ? 31 : 31;
    const eyeLX = cfg.base === 'buho' ? 24.5 : 27.5, eyeRX = cfg.base === 'buho' ? 39.5 : 36.5;
    const eyeR = cfg.base === 'buho' ? 3.6 : 1.55;
    if (cfg.eyeStyle === 'felices') {
      face += `<path d="M${eyeLX-2.6} ${eyeY+1}c1.6-2.4 3.6-2.4 5.2 0M${eyeRX-2.6} ${eyeY+1}c1.6-2.4 3.6-2.4 5.2 0" fill="none" stroke="${eye}" stroke-width="1.9" stroke-linecap="round"/>`;
    } else if (cfg.eyeStyle === 'guino') {
      face += `<circle cx="${eyeLX}" cy="${eyeY}" r="${eyeR}" fill="${eye}"/><path d="M${eyeRX-2.6} ${eyeY}h5.2" stroke="${eye}" stroke-width="1.9" stroke-linecap="round"/>`;
    } else if (cfg.eyeStyle === 'dormidos') {
      face += `<path d="M${eyeLX-2.6} ${eyeY}c1.6 1.6 3.6 1.6 5.2 0M${eyeRX-2.6} ${eyeY}c1.6 1.6 3.6 1.6 5.2 0" fill="none" stroke="${eye}" stroke-width="1.9" stroke-linecap="round"/>`;
    } else if (isHuman) {
      /* v146: ojos grandes y brillantes estilo imagen 3D */
      const glossyEye = cx => `<ellipse cx="${cx}" cy="${eyeY}" rx="2.5" ry="3" fill="#fff"/><circle cx="${cx}" cy="${eyeY+.2}" r="1.85" fill="${eye}"/><circle cx="${cx}" cy="${eyeY+.2}" r=".95" fill="#111827"/><circle cx="${cx-.65}" cy="${eyeY-.75}" r=".62" fill="#fff"/><circle cx="${cx+.75}" cy="${eyeY+1}" r=".34" fill="#fff" opacity=".9"/><path d="M${cx-2.7} ${eyeY-1.7}c1.6-1.8 3.8-1.8 5.4 0" fill="none" stroke="#3f2d20" stroke-width="1.25" stroke-linecap="round"/>`;
      face += glossyEye(eyeLX) + glossyEye(eyeRX);
      face += `<path d="M24.2 ${eyeY-5.2}c1.8-1 3.8-1 5.6-.2M34.2 ${eyeY-5.4}c1.8-.8 3.8-.8 5.6.2" fill="none" stroke="${shadeColor(hair,-.25)}" stroke-width="1.35" stroke-linecap="round" opacity=".8"/>`;
    } else {
      face += `<circle cx="${eyeLX}" cy="${eyeY}" r="${eyeR}" fill="${eye}"/><circle cx="${eyeRX}" cy="${eyeY}" r="${eyeR}" fill="${eye}"/>`;
      face += `<circle cx="${eyeLX+.55}" cy="${eyeY-.55}" r="${Math.max(.45,eyeR*.34)}" fill="#fff"/><circle cx="${eyeRX+.55}" cy="${eyeY-.55}" r="${Math.max(.45,eyeR*.34)}" fill="#fff"/>`;
    }
    if (isHuman || cfg.base === 'orbe' || cfg.base === 'gato') {
      face += `<ellipse cx="23.8" cy="37.6" rx="3" ry="1.7" fill="#fb7185" opacity=".38"/><ellipse cx="40.2" cy="37.6" rx="3" ry="1.7" fill="#fb7185" opacity=".38"/>`;
    }
    if (cfg.base === 'gato') {
      face += `<path d="M29.5 41h5l-2.5 3z" fill="#db2777"/><path d="M32 44c-1.5 2.4-4.5 2.8-6.5 1M32 44c1.5 2.4 4.5 2.8 6.5 1" fill="none" stroke="#92400e" stroke-width="1.7" stroke-linecap="round"/><g stroke="#fef3c7" stroke-width="1.5" stroke-linecap="round"><path d="M8 39l10 2M9 46l9-1M56 39l-10 2M55 46l-9-1"/></g>`;
    } else if (cfg.base === 'buho') {
      face += `<path d="M28.5 37h7L32 42z" fill="#f59e0b"/>`;
    } else if (isHuman) {
      face += `<path d="M32 33.5c-.7 1.6-.7 2.7.2 3.7" fill="none" stroke="rgba(146,84,48,.5)" stroke-width="1.25" stroke-linecap="round"/><path d="M27.8 40.6c1.5-1 2.9-.4 4.2.5 1.3-.9 2.7-1.5 4.2-.5-1 2.2-2.5 3.2-4.2 3.2s-3.2-1-4.2-3.2z" fill="#e11d63"/><path d="M29.2 41.4c1.7.8 3.9.8 5.6 0" fill="none" stroke="#fff" stroke-width=".8" opacity=".55" stroke-linecap="round"/>`;
    } else {
      face += `<path d="M32 32v4" stroke="rgba(120,72,40,.55)" stroke-width="1.4" stroke-linecap="round"/><path d="M28 40.5c2.4 1.8 5.6 1.8 8 0" fill="none" stroke="${cfg.base==='robot' ? eye : '#9a3412'}" stroke-width="1.8" stroke-linecap="round"/>`;
    }
    if (cfg.freckles) face += `<g fill="#c2703d"><circle cx="24.8" cy="35" r=".8"/><circle cx="27" cy="36.3" r=".65"/><circle cx="39.2" cy="35" r=".8"/><circle cx="37" cy="36.3" r=".65"/></g>`;
    if (cfg.noseRing) face += `<circle cx="29.6" cy="37.2" r="2" fill="none" stroke="#e5e7eb" stroke-width="1.25"/>`;
    if (cfg.glasses === 'redondas') {
      extras += `<g fill="none" stroke="#111827" stroke-width="1.7"><circle cx="${eyeLX}" cy="${eyeY}" r="5.2"/><circle cx="${eyeRX}" cy="${eyeY}" r="5.2"/><path d="M${eyeLX+5.2} ${eyeY-1}h${eyeRX-eyeLX-10.4}M${eyeLX-5.2} ${eyeY-1}l-4-2M${eyeRX+5.2} ${eyeY-1}l4-2"/></g>`;
    } else if (cfg.glasses === 'cuadradas') {
      extras += `<g fill="none" stroke="#111827" stroke-width="1.7"><rect x="${eyeLX-5.4}" y="${eyeY-4.4}" width="10.8" height="8.8" rx="2"/><rect x="${eyeRX-5.4}" y="${eyeY-4.4}" width="10.8" height="8.8" rx="2"/><path d="M${eyeLX+5.4} ${eyeY-1}h${eyeRX-eyeLX-10.8}"/></g>`;
    } else if (cfg.glasses === 'sol') {
      extras += `<g fill="#111827"><path d="M${eyeLX-6} ${eyeY-4}h12l-1.2 7c-.4 2.4-2.2 3.8-4.8 3.8s-4.4-1.4-4.8-3.8z"/><path d="M${eyeRX-6} ${eyeY-4}h12l-1.2 7c-.4 2.4-2.2 3.8-4.8 3.8s-4.4-1.4-4.8-3.8z"/><path d="M${eyeLX+6} ${eyeY-2}h${eyeRX-eyeLX-12}" stroke="#111827" stroke-width="2"/></g>`;
    }

    let clothing = `<path d="M17 64c1.5-10 7-15 15-15s13.5 5 15 15z" fill="url(#avcloth-${uid})"/>`;
    if (cfg.clothingType === 'remera') clothing += `<path d="M27 49.5c1.5 2.6 8.5 2.6 10 0l-2 4.5h-6z" fill="rgba(255,255,255,.28)"/>`;
    if (cfg.clothingType === 'buzo') clothing += `<path d="M24 50c2-3 14-3 16 0l-3 5H27z" fill="rgba(0,0,0,.2)"/><rect x="26" y="58" width="12" height="5" rx="2" fill="rgba(255,255,255,.22)"/>`;
    if (cfg.clothingType === 'camisa') clothing += `<path d="M27 49l5 5 5-5-2 7h-6z" fill="rgba(255,255,255,.75)"/><path d="M32 56v8" stroke="rgba(0,0,0,.28)" stroke-width="1.5"/><circle cx="32" cy="59" r="1" fill="rgba(0,0,0,.4)"/><circle cx="32" cy="62.5" r="1" fill="rgba(0,0,0,.4)"/>`;
    if (cfg.clothingType === 'campera') clothing += `<path d="M25 49h14l-3 6h-8z" fill="rgba(0,0,0,.2)"/><path d="M32 55v9" stroke="rgba(255,255,255,.75)" stroke-width="2"/><circle cx="38" cy="59" r="2.4" fill="#f472b6"/>`;

    if (cfg.accessory === 'destello') extras += `<path d="M50 9l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="#fff"/>`;
    if (cfg.accessory === 'auriculares') extras += `<path d="M18 34c0-11 6-18 14-18s14 7 14 18" fill="none" stroke="#111827" stroke-width="3.4" stroke-linecap="round"/><rect x="14" y="31" width="7" height="13" rx="3.5" fill="#111827"/><rect x="43" y="31" width="7" height="13" rx="3.5" fill="#111827"/>`;
    if (cfg.accessory === 'gorra') extras += `<path d="M19 24c2-7 7-10 13-10s11 3 13 10z" fill="url(#avcloth-${uid})"/><path d="M15 25h34c1.8 0 2.5 2.4.8 3.4H16.2C14.5 27.4 15.2 25 15 25z" fill="rgba(0,0,0,.28)"/>`;
    if (cfg.accessory === 'mono') extras += `<g fill="#ec4899"><path d="M43 15L34 9v12zM43 15l9-6v12z"/><circle cx="43" cy="15" r="3" fill="#db2777"/></g>`;
    if (cfg.accessory === 'estrella') extras += `<path d="M48 42l1.4 3.4 3.6.4-2.7 2.4.8 3.6L48 50l-3.1 1.8.8-3.6-2.7-2.4 3.6-.4z" fill="#facc15" stroke="#fff" stroke-width="1"/>`;

    /* v146: volumen 3D — luz cenital, mechones con brillo, sombra de
       contacto y viñeta, derivados de los colores del editor. */
    const hairShine = cfg.hairStyle === 'calvo' ? '' :
      `<g fill="none" stroke="${shadeColor(hair,.55)}" stroke-width="1.5" stroke-linecap="round" opacity=".75"><path d="M24 17c3.5-2.6 8-3.4 12-2"/><path d="M22.5 23c1.8-3 4.4-5 7.5-6"/></g>` +
      (cfg.hairStyle === 'largo' && isHuman
        ? `<g fill="none" stroke="${shadeColor(hair,.45)}" stroke-width="1.4" stroke-linecap="round" opacity=".65"><path d="M21.5 34c-.6 6 0 12 1.6 17"/><path d="M42.5 34c.6 6 0 12-1.6 17"/></g>` : '');
    const neckShade = isHuman
      ? `<path d="M27 43.5h10l-.8 6.5c-2.6 1.6-5.8 1.6-8.4 0z" fill="${shadeColor(skin,-.22)}"/>` : '';
    const clothShine = `<path d="M21 55c3.5-3.4 7.5-5 11-5" fill="none" stroke="${shadeColor(cloth,.5)}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`;
    return `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="av-${uid}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${bg[0]}"/><stop offset=".55" stop-color="${bg[1]}"/><stop offset="1" stop-color="${bg[2]}"/>
        </linearGradient>
        <radialGradient id="avglow-${uid}" cx=".32" cy=".2" r=".95">
          <stop offset="0" stop-color="#ffffff" stop-opacity=".5"/><stop offset=".45" stop-color="#ffffff" stop-opacity=".08"/><stop offset="1" stop-color="#000000" stop-opacity=".28"/>
        </radialGradient>
        <radialGradient id="avskin-${uid}" cx=".36" cy=".28" r=".95">
          <stop offset="0" stop-color="${shadeColor(skin,.55)}"/><stop offset=".45" stop-color="${skin}"/><stop offset="1" stop-color="${shadeColor(skin,-.3)}"/>
        </radialGradient>
        <linearGradient id="avhair-${uid}" x1="0" y1="0" x2=".7" y2="1">
          <stop offset="0" stop-color="${shadeColor(hair,.5)}"/><stop offset=".45" stop-color="${hair}"/><stop offset="1" stop-color="${shadeColor(hair,-.38)}"/>
        </linearGradient>
        <linearGradient id="avcloth-${uid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${shadeColor(cloth,.42)}"/><stop offset=".5" stop-color="${cloth}"/><stop offset="1" stop-color="${shadeColor(cloth,-.35)}"/>
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="32" fill="url(#av-${uid})"/>
      <g fill="#fff" opacity=".8"><circle cx="11" cy="14" r="1.1"/><circle cx="54" cy="18" r=".9"/><circle cx="12" cy="50" r=".8"/><path d="M52 8l.7 1.8L54.5 10.5l-1.8.7L52 13l-.7-1.8-1.8-.7 1.8-.7z"/></g>
      <ellipse cx="32" cy="62.5" rx="17" ry="3.4" fill="#000" opacity=".28"/>
      ${back}${neckShade}${clothing}${clothShine}${head}${face}${hairFront}${hairShine}${extras}
      <rect width="64" height="64" rx="32" fill="url(#avglow-${uid})" pointer-events="none"/>
    </svg>`;
  }
  function avatarEditorHtml() {
    const choiceGroup = field => `
      <div class="ai-avatar-field">
        <span>${AVATAR_FIELD_LABELS[field]}</span>
        <div class="ai-avatar-chips" role="group" aria-label="${AVATAR_FIELD_LABELS[field]}">
          ${AVATAR_CHOICES[field].map(([value,label]) => field === 'background'
            ? `<button type="button" class="ai-avatar-chip is-bg" data-avatar-field="${field}" data-avatar-value="${value}" aria-pressed="false"><i style="background:linear-gradient(135deg,${AVATAR_BACKGROUNDS[value].join(',')})"></i>${label}</button>`
            : `<button type="button" class="ai-avatar-chip" data-avatar-field="${field}" data-avatar-value="${value}" aria-pressed="false">${label}</button>`).join('')}
        </div>
      </div>`;
    const colorGroup = field => `
      <div class="ai-avatar-field">
        <span>${AVATAR_FIELD_LABELS[field]}</span>
        <div class="ai-avatar-swatches" role="group" aria-label="${AVATAR_FIELD_LABELS[field]}">
          ${AVATAR_COLORS[field].map(color => `<button type="button" class="ai-avatar-swatch" data-avatar-color-field="${field}" data-avatar-value="${color}" style="--swatch:${color}" aria-label="${AVATAR_FIELD_LABELS[field]} ${color}" aria-pressed="false"></button>`).join('')}
        </div>
      </div>`;
    const toggle = field => `
      <button type="button" class="ai-avatar-toggle" data-avatar-toggle="${field}" aria-pressed="false">
        <span>${AVATAR_FIELD_LABELS[field]}</span><i aria-hidden="true"></i>
      </button>`;
    return `
      <div class="ai-avatar-editor" aria-label="Editor de avatar">
        <div class="ai-avatar-editor-top">
          <div class="ai-avatar-preview" id="v143-avatar-preview" aria-label="Vista previa del avatar"></div>
          <div>
            <strong>Editar avatar</strong>
            <p>Probá los cambios en vivo y guardá cuando te guste.</p>
            <div class="ai-avatar-editor-actions">
              <button type="button" class="ai-avatar-save" id="v143-avatar-save">Guardar avatar</button>
              <button type="button" class="ai-avatar-reset" id="v143-avatar-reset">Restablecer</button>
            </div>
          </div>
        </div>
        ${choiceGroup('base')}
        ${choiceGroup('hairStyle')}${colorGroup('hairColor')}${colorGroup('skin')}
        ${choiceGroup('eyeStyle')}${colorGroup('eyeColor')}
        <div class="ai-avatar-toggles">${toggle('freckles')}${toggle('noseRing')}</div>
        ${choiceGroup('glasses')}
        ${choiceGroup('clothingType')}${colorGroup('clothingColor')}
        ${choiceGroup('background')}${choiceGroup('accessory')}
      </div>`;
  }
  function refreshAssistantAvatars() {
    const current = getAssistantAvatar();
    applyAssistantChatGradient(document.getElementById('v117-assistant-overlay'));
    const floating = document.getElementById('btn-assistant-floating');
    if (floating) floating.innerHTML = `${assistantAvatarSvg('floating')}<span class="assistant-floating-spark" aria-hidden="true">✦</span>`;
    document.querySelectorAll('.home-assistant-avatar').forEach(el => { el.innerHTML = assistantAvatarSvg('home'); });
    document.querySelectorAll('[data-assistant-avatar-slot]').forEach(el => {
      el.innerHTML = assistantAvatarSvg(el.dataset.assistantAvatarSlot || 'chat');
    });
    document.querySelectorAll('[data-assistant-avatar-option]').forEach(el => {
      const selected = el.dataset.assistantAvatarOption === current;
      el.classList.toggle('is-selected', selected);
      el.setAttribute('aria-checked', selected ? 'true' : 'false');
    });
  }

  /* ---------- Panel ---------- */
  /* v145: pila de deshacer de la sesión (sobrevive cerrar/abrir el
     panel; no se persiste porque son funciones) e historial local. */
  const assistantUndoStack = [];
  /* Lote C: historiales por cuenta+alcance. El chat y la lista de
     cambios de un alcance (p. ej. el hogar compartido) no aparecen
     en otro (Propio u otra cuenta) ni tras bajar de nivel. */
  const scopedHistoryKey = base => {
    const scope = typeof getUiScopeKey === 'function' ? getUiScopeKey() : 'local';
    return `${base}::${scope.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  };
  const currentScopeKey = () => (typeof getUiScopeKey === 'function' ? getUiScopeKey() : 'local');
  function loadChatHistory() {
    try { return sanitizeChatHistory(localStorage.getItem(scopedHistoryKey(CHAT_HISTORY_KEY))); }
    catch (_) { return { messages: [], last: null }; }
  }
  function saveChatHistory(state) {
    try { localStorage.setItem(scopedHistoryKey(CHAT_HISTORY_KEY), JSON.stringify(sanitizeChatHistory(state))); }
    catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('assistant');
  }
  /* Lote C: al cambiar vista/cuenta/niveles el vigilante de alcance
     limpia la pila de deshacer del asistente. */
  window.__clearAssistantUndoForScope = () => { assistantUndoStack.length = 0; };
  /* v157: historial de cambios persistido en local (sin claves ni
     archivos); el deshacer en sí sigue siendo de la sesión. */
  function loadChangeHistory() {
    try { return sanitizeChangeHistory(localStorage.getItem(scopedHistoryKey(CHANGE_HISTORY_KEY))); }
    catch (_) { return { changes: [] }; }
  }
  function saveChangeHistory(state) {
    try { localStorage.setItem(scopedHistoryKey(CHANGE_HISTORY_KEY), JSON.stringify(sanitizeChangeHistory(state))); }
    catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('assistant');
  }

  function openAssistant(initialOrder = '') {
    document.getElementById('v117-assistant-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v117-assistant-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Asistente');
    overlay.className = 'ai-chat-overlay';
    overlay.dataset.uiScope = currentScopeKey();
    overlay.innerHTML = `
      <div class="ai-chat-sheet">
        <div class="ai-chat-grabber" aria-hidden="true"></div>
        <div class="ai-chat-header">
          <span class="ai-chat-header-avatar">
            <span data-assistant-avatar-slot="header">${assistantAvatarSvg('header')}</span>
            <span class="ai-chat-status-dot" aria-hidden="true"></span>
          </span>
          <div class="ai-chat-title">
            <strong>Asistente IA <small>v245</small></strong>
            <p id="v142-chat-status" aria-live="polite"></p>
          </div>
          <button type="button" class="ai-chat-avatar-btn" id="v142-avatar-toggle"
            aria-expanded="false" aria-controls="v142-avatar-picker" title="Cambiar avatar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="8.5" cy="10" r="1.6" fill="currentColor"/><circle cx="12" cy="7.5" r="1.6" fill="currentColor"/><circle cx="15.5" cy="10" r="1.6" fill="currentColor"/><path d="M12 21c4 0 7-2.2 7-5 0-1.7-1.6-2.5-3.2-2.5H14c-1.2 0-2 .8-2 1.8 0 .8-.5 1.4-1.3 1.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
            <span>Avatar</span>
          </button>
          <button type="button" class="ai-chat-clear ai-chat-history-btn" id="v157-history-toggle"
            aria-expanded="false" aria-controls="v157-change-history" aria-label="Ver historial de cambios de la IA" title="Historial de cambios">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 5.5A8.5 8.5 0 1 1 3.6 13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M3.4 4.6v4h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 8v4.4l3 1.8" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="ai-chat-clear" id="v145-clear-history" aria-label="Borrar historial del chat" title="Borrar historial">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7m4 4v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="ai-chat-close" id="v117-close" aria-label="Cerrar asistente" title="Cerrar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
          </button>
        </div>
        <section class="ai-avatar-picker" id="v142-avatar-picker" hidden aria-label="Elegir avatar del asistente">
          <div class="ai-avatar-picker-head">
            <strong>Elegí o editá tu avatar</strong>
            <span>Se guarda en este dispositivo</span>
          </div>
          <div class="ai-avatar-grid" role="radiogroup" aria-label="Avatar del asistente">
            ${ASSISTANT_AVATARS.map(a => `
              <button type="button" class="ai-avatar-option${a.id === getAssistantAvatar() ? ' is-selected' : ''}"
                role="radio" aria-checked="${a.id === getAssistantAvatar() ? 'true' : 'false'}"
                data-assistant-avatar-option="${a.id}" aria-label="Avatar ${a.name}">
                <span class="ai-avatar-option-img">${assistantAvatarSvg(`option-${a.id}`, a.id)}</span>
                <span>${a.name}</span>
                <span class="ai-avatar-check" aria-hidden="true">✓</span>
              </button>`).join('')}
          </div>
          ${avatarEditorHtml()}
        </section>
        <section class="ai-change-history" id="v157-change-history" hidden aria-label="Historial de cambios de la IA">
          <div class="ai-change-history-head">
            <strong>Historial de cambios</strong>
            <span>Solo en este dispositivo</span>
          </div>
          <div class="ai-change-history-list" id="v157-change-list"></div>
          <p class="ai-change-history-note">Podés deshacer los cambios de esta sesión mientras sigan vigentes. Los de sesiones anteriores quedan como registro.</p>
          <button type="button" class="ai-change-history-clear" id="v157-change-clear">Borrar lista</button>
        </section>
        <div id="v117-log" class="ai-chat-log" aria-live="polite"></div>
        <div class="ai-chat-composer">
          <button type="button" class="ai-chat-attach" id="v144-attach" aria-label="Adjuntar nómina en PDF o imagen" title="Adjuntar nómina (PDF o imagen)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.4 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <input type="file" id="v144-file" accept="application/pdf,image/*" multiple hidden aria-hidden="true" tabindex="-1" />
          <button type="button" class="ai-chat-mic" id="v145-mic" aria-label="Dictar por voz" aria-pressed="false" title="Dictar por voz">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
          </button>
          <input id="v117-input" type="text" autocomplete="off" enterkeyhint="send"
            placeholder="Escribe una orden…" aria-label="Orden para el asistente" />
          <button type="button" class="ai-chat-send" id="v117-send" aria-label="Enviar orden" title="Enviar">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V6M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    applyAssistantChatGradient(overlay);
    /* v145: historial persistente local (solo mensajes de texto y la
       última entidad; nunca claves ni archivos) + memoria corta. */
    let chatState = loadChatHistory();
    let sessionLast = chatState.last || null;
    let listening = false;
    let recognition = null;
    let suppressVoiceSend = false;
    let voiceHadError = false;
    let voiceFinalText = '';
    const trackResult = result => {
      if (!result) return result;
      if ('last' in result) {
        sessionLast = result.last;
        chatState = { ...chatState, last: sessionLast };
        saveChatHistory(chatState);
      }
      if (result.confirm && result.run && !result._v124tracked) {
        const origRun = result.run;
        result.run = () => trackResult(origRun());
        result._v124tracked = true;
      }
      return result;
    };
    const execTracked = cmd => trackResult(execute(cmd));
    const log = overlay.querySelector('#v117-log');
    const input = overlay.querySelector('#v117-input');
    const clearBtn = overlay.querySelector('#v145-clear-history');
    const close = () => { stopListening(true); overlay.remove(); };
    const statusEl = overlay.querySelector('#v142-chat-status');
    const setChatStatus = thinking => {
      if (!statusEl) return;
      statusEl.textContent = listening ? 'Escuchando… hablá ahora'
        : thinking ? 'Pensando…' : (geminiApiKey() ? 'En línea · Gemini' : 'Modo local');
      overlay.classList.toggle('is-thinking', !!thinking);
      overlay.classList.toggle('is-listening', !!listening);
    };
    setChatStatus(false);
    /* v146: hora en cada mensaje y separador de día (Hoy/Ayer/fecha) */
    let lastDayKey = null;
    const dayKeyOf = ts => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
    const dayLabelOf = ts => {
      const key = dayKeyOf(ts), now = Date.now();
      if (key === dayKeyOf(now)) return 'Hoy';
      if (key === dayKeyOf(now - 86400000)) return 'Ayer';
      return new Intl.DateTimeFormat('es-AR', { weekday:'long', day:'numeric', month:'long', year:'numeric' }).format(new Date(ts));
    };
    const timeLabelOf = ts => new Intl.DateTimeFormat('es-AR', { hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date(ts));
    const addDaySeparator = ts => {
      if (!ts || !Number.isFinite(ts)) return;
      const key = dayKeyOf(ts);
      if (key === lastDayKey) return;
      lastDayKey = key;
      const sep = document.createElement('div');
      sep.className = 'ai-chat-day-sep';
      sep.setAttribute('role', 'separator');
      sep.innerHTML = `<span></span>`;
      sep.firstChild.textContent = dayLabelOf(ts);
      log.appendChild(sep);
    };
    const addMsg = (text, mine = false, opts = {}) => {
      const ts = Number.isFinite(opts.ts) && opts.ts > 0 ? opts.ts : Date.now();
      if (opts.persist !== false) {
        chatState = appendChatMessage(chatState, mine ? 'user' : 'assistant', opts.persistText ?? text, ts);
        chatState = { ...chatState, last: sessionLast };
        saveChatHistory(chatState);
      }
      if (opts.separator !== false) addDaySeparator(ts);
      const row = document.createElement('div');
      row.className = `ai-chat-row ${mine ? 'is-mine' : 'is-assistant'}`;
      if (!mine) {
        const av = document.createElement('span');
        av.className = 'ai-chat-msg-avatar';
        av.dataset.assistantAvatarSlot = 'msg';
        av.innerHTML = assistantAvatarSvg('msg');
        row.appendChild(av);
      }
      const bubble = document.createElement('div');
      bubble.className = 'ai-chat-bubble';
      const body = document.createElement('span');
      body.className = 'ai-chat-text';
      body.textContent = text;
      bubble.appendChild(body);
      if (opts.time !== false) {
        const time = document.createElement('time');
        time.className = 'ai-chat-time';
        time.dateTime = new Date(ts).toISOString();
        time.textContent = timeLabelOf(ts);
        bubble.appendChild(time);
      }
      row.appendChild(bubble);
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
      return row;
    };
    /* v146: indicador de escritura con el avatar saltando */
    const addThinking = () => {
      const row = addMsg('Pensando', false, { persist: false, time: false });
      row.classList.add('is-thinking-msg');
      row.setAttribute('aria-live', 'polite');
      row.querySelector('.ai-chat-msg-avatar')?.classList.add('is-typing-avatar');
      const dots = document.createElement('span');
      dots.className = 'ai-thinking-dots';
      dots.setAttribute('aria-hidden', 'true');
      dots.innerHTML = '<span></span><span></span><span></span>';
      row.querySelector('.ai-chat-text').appendChild(dots);
      return row;
    };
    const addActions = (buttons) => {
      const row = document.createElement('div');
      row.className = 'ai-chat-actions';
      buttons.forEach(({ label, danger, onClick }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ai-chat-action' + (danger ? ' is-danger' : (label === 'Sí' ? ' is-primary' : ''));
        b.textContent = label === 'Sí' ? '✓ Sí' : (label === 'No' ? '✕ No' : label);
        b.setAttribute('aria-label', label);
        b.onclick = () => { row.remove(); onClick(); };
        row.appendChild(b);
      });
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
    };
    /* v146: confirmación como tarjeta, con el cambio en grande */
    const addConfirmation = (text, { danger = false, onYes, onNo, persist = true, highlights = [] } = {}) => {
      const clean = String(text || '').replace(/^Entendí:\s*/i, '').replace(/\s*¿Lo hago\?\s*$/i, '').trim();
      if (persist) {
        chatState = appendChatMessage(chatState, 'assistant', text);
        chatState = { ...chatState, last: sessionLast };
        saveChatHistory(chatState);
      }
      addDaySeparator(Date.now());
      const card = document.createElement('section');
      card.className = `ai-confirm-card${danger ? ' is-danger' : ''}`;
      card.setAttribute('aria-label', 'Confirmar cambio');
      card.innerHTML = `
        <div class="ai-confirm-head">
          <span class="ai-confirm-avatar" data-assistant-avatar-slot="confirm">${assistantAvatarSvg('confirm')}</span>
          <span>Confirmá el cambio</span>
          <time class="ai-chat-time" datetime="${new Date().toISOString()}">${timeLabelOf(Date.now())}</time>
        </div>
        <p class="ai-confirm-change"></p>
        <div class="ai-confirm-actions">
          <button type="button" class="ai-chat-action ${danger ? 'is-danger' : 'is-primary'}" data-confirm="yes">✓ Sí, hacelo</button>
          <button type="button" class="ai-chat-action" data-confirm="no">✕ No</button>
        </div>`;
      // v315: resaltado amarillo de fragmentos exactos (p. ej. importes
      // de nómina leídos con duda), armado con nodos de texto: nunca
      // innerHTML con datos del documento.
      const changeEl = card.querySelector('.ai-confirm-change');
      const marks = (Array.isArray(highlights) ? highlights : [])
        .map(h => String(h || '')).filter(h => h && clean.includes(h));
      if (!marks.length) {
        changeEl.textContent = clean;
      } else {
        let rest = clean;
        while (rest) {
          let bestIdx = -1;
          let bestMark = '';
          for (const mark of marks) {
            const idx = rest.indexOf(mark);
            if (idx >= 0 && (bestIdx < 0 || idx < bestIdx)) {
              bestIdx = idx;
              bestMark = mark;
            }
          }
          if (bestIdx < 0) {
            changeEl.appendChild(document.createTextNode(rest));
            break;
          }
          if (bestIdx > 0) changeEl.appendChild(document.createTextNode(rest.slice(0, bestIdx)));
          const markEl = document.createElement('mark');
          markEl.className = 'ai-uncertain';
          markEl.textContent = bestMark;
          changeEl.appendChild(markEl);
          rest = rest.slice(bestIdx + bestMark.length);
        }
      }
      const finish = yes => {
        card.classList.add('is-resolved');
        card.querySelectorAll('button').forEach(b => { b.disabled = true; });
        const picked = card.querySelector(`[data-confirm="${yes ? 'yes' : 'no'}"]`);
        if (picked) picked.classList.add('is-picked');
        if (yes) onYes && onYes(); else onNo && onNo();
      };
      card.querySelector('[data-confirm="yes"]').onclick = () => finish(true);
      card.querySelector('[data-confirm="no"]').onclick = () => finish(false);
      log.appendChild(card);
      log.scrollTop = log.scrollHeight;
      return card;
    };
    /* v145: restaurar historial al abrir (sin re-guardarlo) */
    const showWelcome = () => addMsg('Decime qué querés hacer. Si querés subir una nómina, adjuntala con el clip.', false, { persist: false });
    if (chatState.messages.length)
      chatState.messages.forEach(m => addMsg(m.text, m.role === 'user', { persist: false, ts: m.ts || undefined }));
    else showWelcome();
    log.scrollTop = log.scrollHeight;
    /* v157: historial visual de cambios. Cada acción con deshacer se
       anota en local con fecha/hora y descripción; el botón Deshacer
       de la lista solo aparece si ese cambio sigue vigente en esta
       sesión. Al deshacer por cualquier vía (lista, botón del chat o
       «deshacé lo último») la entrada queda marcada como deshecha. */
    const changeDateLabel = ts =>
      `${new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ts))} · ${timeLabelOf(ts)}`;
    const renderChangeHistory = () => {
      const listEl = overlay.querySelector('#v157-change-list');
      if (!listEl) return;
      const { changes } = loadChangeHistory();
      listEl.innerHTML = '';
      if (!changes.length) {
        const empty = document.createElement('p');
        empty.className = 'ai-change-history-empty';
        empty.textContent = 'Todavía no hice ningún cambio. Cuando me pidas uno, va a aparecer acá.';
        listEl.appendChild(empty);
        return;
      }
      [...changes].reverse().forEach(change => {
        const live = change.status !== 'undone'
          ? assistantUndoStack.find(e => e.changeId === change.id && !e.used) : null;
        const row = document.createElement('article');
        row.className = `ai-change-row${change.status === 'undone' ? ' is-undone' : ''}${live ? ' is-live' : ''}`;
        const main = document.createElement('div');
        main.className = 'ai-change-main';
        const label = document.createElement('p');
        label.className = 'ai-change-label';
        label.textContent = change.label.charAt(0).toUpperCase() + change.label.slice(1);
        const meta = document.createElement('p');
        meta.className = 'ai-change-meta';
        const when = document.createElement('time');
        when.dateTime = new Date(change.ts).toISOString();
        when.textContent = changeDateLabel(change.ts);
        meta.appendChild(when);
        const chip = document.createElement('span');
        chip.className = 'ai-change-chip';
        chip.textContent = change.status === 'undone'
          ? `Deshecho${change.undoneTs ? ` · ${changeDateLabel(change.undoneTs)}` : ''}`
          : (live ? 'Vigente' : 'Sin deshacer');
        meta.appendChild(chip);
        main.append(label, meta);
        row.appendChild(main);
        if (live) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ai-change-undo';
          btn.textContent = '↺ Deshacer';
          btn.setAttribute('aria-label', `Deshacer: ${change.label}`);
          btn.onclick = () => {
            if (runUndoEntry(live)) addMsg(`Deshecho: ${live.label}.`);
            renderChangeHistory();
          };
          row.appendChild(btn);
        }
        listEl.appendChild(row);
      });
    };
    /* v145: deshacer la última acción del asistente (botón o frase) */
    const registerUndoEntry = (items, label) => {
      if (!items || !items.length) return null;
      const entry = { items: items.slice(), label: label || 'la última acción', used: false, ts: Date.now(),
        scope: currentScopeKey(),
        changeId: `chg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` };
      assistantUndoStack.push(entry);
      if (assistantUndoStack.length > 20) assistantUndoStack.splice(0, assistantUndoStack.length - 20);
      saveChangeHistory(appendChangeEntry(loadChangeHistory(),
        { id: entry.changeId, label: entry.label, ts: entry.ts }));
      renderChangeHistory();
      return entry;
    };
    const runUndoEntry = entry => {
      if (!entry || entry.used) return false;
      // Etiquetado por alcance: si cambió vista/cuenta/niveles, este
      // deshacer ya no corresponde a los datos en pantalla.
      if (entry.scope && entry.scope !== currentScopeKey()) {
        entry.used = true;
        const idxStale = assistantUndoStack.indexOf(entry);
        if (idxStale >= 0) assistantUndoStack.splice(idxStale, 1);
        addMsg('Ese cambio era de otro alcance (vista/cuenta/nivel) y ya no se puede deshacer desde acá.', false, { persist: false });
        return false;
      }
      entry.used = true;
      const idx = assistantUndoStack.indexOf(entry);
      if (idx >= 0) assistantUndoStack.splice(idx, 1);
      [...entry.items].reverse().forEach(item => {
        try { (typeof item === 'function' ? item : item.fn)(); } catch (_) {}
      });
      if (entry.changeId) {
        saveChangeHistory(markChangeUndone(loadChangeHistory(), entry.changeId));
        renderChangeHistory();
      }
      return true;
    };
    const performUndoLast = () => {
      let entry = null;
      while (assistantUndoStack.length) {
        const candidate = assistantUndoStack[assistantUndoStack.length - 1];
        if (candidate.used || (candidate.scope && candidate.scope !== currentScopeKey())) {
          assistantUndoStack.pop(); continue;
        }
        entry = candidate; break;
      }
      if (!entry) {
        addMsg('No hay ninguna acción del asistente para deshacer en esta sesión.');
        return;
      }
      runUndoEntry(entry);
      addMsg(`Deshecho: ${entry.label}.`);
    };
    clearBtn.onclick = () => {
      if (sending || listening) return;
      if (!chatState.messages.length) {
        addMsg('El historial ya está vacío.', false, { persist: false });
        return;
      }
      addConfirmation('Borrar todo el historial de este chat. Tus datos financieros no se tocan.', { danger: true, onYes: () => {
          chatState = { messages: [], last: null };
          sessionLast = null;
          saveChatHistory(chatState);
          log.innerHTML = '';
          lastDayKey = null;
          showWelcome();
          input.focus();
        }, onNo: () => addMsg('Historial conservado.') });
    };
    let sendRef = null;
    const processResult = (result, done, undos, label) => {
      if (!result) { done(); return; }
      if (result.confirm) {
        addConfirmation(result.confirm, { danger: true,
          onYes: () => processResult(result.run(), done, undos, label),
          onNo: () => { addMsg('Cancelado, no toqué nada.'); done(); } });
        return;
      }
      if (result.message) addMsg(result.message);
      if (result.undo) undos.push({ fn: result.undo, label: label || 'la última acción' });
      if (result.choices && result.choices.length) {
        addActions(result.choices.map(c => ({ label: c.label,
          onClick: () => processCmd(c.cmd, done, undos) })));
        return;
      }
      done();
    };
    const processCmd = (cmd, done, undos) => {
      if (cmd?.type === 'undo_last') { performUndoLast(); done(); return; }
      if (cmd?.type === 'example') { input.value = cmd.text; if (sendRef) sendRef(); done(); return; }
      const label = needsConfirmation(cmd) ? describeCommand(cmd) : null;
      const scopeAtCmd = currentScopeKey();
      const run = () => {
        if (scopeAtCmd !== currentScopeKey()) {
          addMsg('Cambió el alcance (vista/cuenta/nivel) mientras confirmabas; no ejecuté nada. Pedilo de nuevo si sigue haciendo falta.');
          done();
          return;
        }
        let result;
        try { result = execTracked(cmd); }
        catch (_) { addMsg('Algo falló; no toqué nada.'); done(); return; }
        /* Ya hubo confirmación Sí/No: el confirm interno de borrado se ejecuta. */
        if (result?.confirm && needsConfirmation(cmd)) {
          try { result = result.run(); } catch (_) { addMsg('Algo falló; no toqué nada.'); done(); return; }
        }
        processResult(result, done, undos, label);
      };
      if (needsConfirmation(cmd)) {
        addConfirmation(`Entendí: ${describeCommand(cmd)}. ¿Lo hago?`, {
          danger: /delete/.test(cmd.type || ''),
          onYes: run,
          onNo: () => { addMsg('Cancelado, no toqué nada.'); done(); } });
        return;
      }
      run();
    };
    const runCommands = cmds => {
      const undos = [];
      const step = i => {
        if (i >= cmds.length) {
          if (undos.length) {
            const labels = [...new Set(undos.map(u => u.label).filter(Boolean))];
            const entry = registerUndoEntry(undos, labels.join('; '));
            addActions([{ label: undos.length > 1 ? '↺ Deshacer todo' : '↺ Deshacer', onClick: () => {
              if (runUndoEntry(entry)) addMsg('Deshecho.');
            } }]);
          }
          return;
        }
        processCmd(cmds[i], () => step(i + 1), undos);
      };
      step(0);
    };
    let sending = false;
    const sendBtn = overlay.querySelector('#v117-send');
    const runLocal = text => {
      let fx = null;
      try { fx = JSON.parse(localStorage.getItem('economia-currency-converter-v1') || 'null'); } catch (_) {}
      const ctx = { categories: financeState?.categories || [], goals: savingsGoals || [], debts: debts || [], tags: calendarState?.tags || [],
        last: sessionLast, fx };
      const cmds = parseAssistantCommands(text, new Date(), ctx);
      runCommands(cmds.length ? cmds : [{ type: 'unknown' }]);
    };
    const send = async () => {
      if (sending) return;
      const text = input.value.trim();
      if (!text) return;
      if (listening) stopListening(true);
      const priorTurns = (chatState.messages || []).slice(-4);
      addMsg(text, true);
      input.value = '';
      /* v145: «deshacé lo último» se resuelve en local, nunca va a Gemini. */
      if (isUndoLastCommand(text)) { performUndoLast(); input.focus(); return; }
      /* v140: con clave de Google en Ajustes, la orden va directo a
         Gemini, sin pasar por el parser local. El parser local solo
         actúa si no hay clave; si Gemini falla se muestra el error
         real y no se ejecuta nada (v245). Las acciones que
         devuelve Gemini ya vienen validadas contra la lista blanca y
         pasan por la misma confirmación Sí/No y deshacer de siempre. */
      if (shouldUseGeminiFirst(geminiApiKey())) {
        sending = true;
        setComposerBusy(true);
        setChatStatus(true);
        const thinking = addThinking();
        try {
          const result = await askGemini(text, sessionLast, priorTurns);
          thinking.remove();
          if (result?.actions?.length) {
            /* «¿Y en dólares?» sin importe escrito: se completa con el
               último importe de la conversación, en local. */
            const actions = result.actions.map(cmd => cmd.type === 'convert' && cmd.amount === undefined
              ? (sessionLast?.amount != null
                ? { ...cmd, amount: sessionLast.amount, section: sessionLast.section || null, name: sessionLast.name || null }
                : { type: 'message', message: 'Decime qué importe querés convertir, por ejemplo: «300 en dólares».' })
              : cmd);
            runCommands(actions); return;
          }
          if (result?.message) { addMsg(result.message); return; }
          addMsg('Gemini respondió sin una acción segura ni una pregunta. No ejecuté nada ni lo pasé al modo local. Reformulalo indicando sección e importe, por ejemplo: «Creá meta Vacaciones 3000».');
        } catch (err) {
          thinking.remove();
          const status = err?.status ? ` (${err.status})` : '';
          const detail = err?.status === 503
            ? 'el modelo está saturado por alta demanda'
            : err?.status === 429
              ? 'se alcanzó el límite gratuito de uso'
              : err?.status === 403
                ? 'la clave no tiene permiso para usar Gemini'
                : err?.status === 400
                  ? 'Google rechazó la solicitud o la clave'
                  : err?.emptyResponse
                    ? 'respondió sin una acción segura ni una pregunta, incluso tras reintentar con otros modelos'
                    : 'hubo un problema de conexión o del servicio';
          const hint = err?.status === 429
            ? ' No probé otros modelos para no gastar más cuota; esperá unos minutos y probá de nuevo.'
            : err?.status === 503
            ? ' Ya probé modelos alternativos; esperá unos minutos y probá de nuevo.'
            : (err?.status === 400 || err?.status === 403)
              ? ' Revisá la clave de Gemini en Ajustes.'
              : '';
          addMsg(`Gemini falló${status}: ${detail}.${hint} No ejecuté nada ni lo pasé al modo local.`);
        } finally {
          sending = false;
          setChatStatus(false);
          setComposerBusy(false);
          input.focus();
        }
        return;
      }
      runLocal(text);
      input.focus();
    };
    const avatarToggle = overlay.querySelector('#v142-avatar-toggle');
    const avatarPicker = overlay.querySelector('#v142-avatar-picker');
    const historyToggle = overlay.querySelector('#v157-history-toggle');
    const historyPanel = overlay.querySelector('#v157-change-history');
    const setHistoryOpen = open => {
      historyPanel.hidden = !open;
      historyToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        avatarPicker.hidden = true;
        avatarToggle.setAttribute('aria-expanded', 'false');
        renderChangeHistory();
      }
    };
    historyToggle.onclick = () => setHistoryOpen(historyPanel.hidden);
    const changeClearBtn = overlay.querySelector('#v157-change-clear');
    let changeClearArmed = false;
    changeClearBtn.onclick = () => {
      if (!loadChangeHistory().changes.length) return;
      if (!changeClearArmed) {
        changeClearArmed = true;
        changeClearBtn.textContent = '¿Seguro? Tocá de nuevo para borrar la lista';
        changeClearBtn.classList.add('is-armed');
        setTimeout(() => {
          changeClearArmed = false;
          changeClearBtn.textContent = 'Borrar lista';
          changeClearBtn.classList.remove('is-armed');
        }, 4000);
        return;
      }
      changeClearArmed = false;
      changeClearBtn.textContent = 'Borrar lista';
      changeClearBtn.classList.remove('is-armed');
      saveChangeHistory({ changes: [] });
      /* Los deshacer de la sesión siguen vivos desde el chat/frase,
         pero ya no quedan anotados en la lista. */
      assistantUndoStack.forEach(e => { e.changeId = null; });
      renderChangeHistory();
      addMsg('Lista de cambios borrada. Tus datos no se tocaron.', false, { persist: false });
    };
    avatarToggle.onclick = () => {
      const open = avatarPicker.hidden;
      avatarPicker.hidden = !open;
      avatarToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        historyPanel.hidden = true;
        historyToggle.setAttribute('aria-expanded', 'false');
        avatarPicker.querySelector('.ai-avatar-option.is-selected')?.focus();
      }
    };
    let avatarDraft = getAssistantAvatarConfig();
    const renderAvatarEditor = () => {
      const preview = overlay.querySelector('#v143-avatar-preview');
      if (preview) preview.innerHTML = assistantAvatarSvg('editor-preview', null, avatarDraft);
      overlay.querySelectorAll('[data-avatar-field]').forEach(btn => {
        const selected = avatarDraft[btn.dataset.avatarField] === btn.dataset.avatarValue;
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      overlay.querySelectorAll('[data-avatar-color-field]').forEach(btn => {
        const selected = String(avatarDraft[btn.dataset.avatarColorField]).toLowerCase() === btn.dataset.avatarValue.toLowerCase();
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
      overlay.querySelectorAll('[data-avatar-toggle]').forEach(btn => {
        const selected = !!avatarDraft[btn.dataset.avatarToggle];
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      });
    };
    renderAvatarEditor();
    overlay.querySelectorAll('[data-assistant-avatar-option]').forEach(option => {
      option.onclick = () => {
        const id = option.dataset.assistantAvatarOption;
        avatarDraft = { ...AVATAR_PRESETS[id] };
        saveAssistantAvatarConfig(avatarDraft);
        refreshAssistantAvatars();
        renderAvatarEditor();
        const chosen = ASSISTANT_AVATARS.find(a => a.id === id);
        addMsg(`Avatar cambiado a ${chosen ? chosen.name : id}. Podés editarlo abajo.`);
      };
    });
    avatarPicker.addEventListener('click', event => {
      const choice = event.target.closest('[data-avatar-field]');
      if (choice) {
        const field = choice.dataset.avatarField;
        avatarDraft = field === 'base'
          ? { ...AVATAR_PRESETS[choice.dataset.avatarValue] }
          : { ...avatarDraft, [field]: choice.dataset.avatarValue };
        renderAvatarEditor();
        return;
      }
      const color = event.target.closest('[data-avatar-color-field]');
      if (color) {
        avatarDraft = { ...avatarDraft, [color.dataset.avatarColorField]: color.dataset.avatarValue };
        renderAvatarEditor();
        return;
      }
      const toggleBtn = event.target.closest('[data-avatar-toggle]');
      if (toggleBtn) {
        const field = toggleBtn.dataset.avatarToggle;
        avatarDraft = { ...avatarDraft, [field]: !avatarDraft[field] };
        renderAvatarEditor();
      }
    });
    overlay.querySelector('#v143-avatar-save').onclick = () => {
      avatarDraft = saveAssistantAvatarConfig(avatarDraft);
      refreshAssistantAvatars();
      renderAvatarEditor();
      addMsg('Avatar guardado. Ya se ve en Inicio, en el botón flotante y en el chat.');
    };
    overlay.querySelector('#v143-avatar-reset').onclick = () => {
      avatarDraft = { ...AVATAR_PRESETS[avatarDraft.base] };
      renderAvatarEditor();
    };
    /* v144: adjuntar nómina (PDF/imagen). Va a Gemini con la clave de
       Ajustes reutilizando la extracción de Nóminas, que no guarda nada:
       se propone la carga con Sí/No y recién al confirmar se guarda.
       El archivo en sí nunca se guarda. */
    const attachBtn = overlay.querySelector('#v144-attach');
    const fileInput = overlay.querySelector('#v144-file');
    const setComposerBusy = busy => {
      if (sendBtn) sendBtn.disabled = busy;
      if (attachBtn) attachBtn.disabled = busy;
      if (micBtn) micBtn.disabled = busy;
      if (clearBtn) clearBtn.disabled = busy;
    };
    const confirmPayslipLoad = candidate => new Promise(resolve => {
      const r = candidate.record;
      const items = candidate.breakdown?.items?.length || 0;
      const duplicate = (typeof payslips !== 'undefined' ? payslips : [])
        .some(item => norm(item.periodLabel) === norm(r.periodLabel));
      // v315: importes que Gemini no leyó con seguridad, en amarillo.
      const uncertain = typeof uncertainPayslipEntries === 'function'
        ? uncertainPayslipEntries(candidate) : [];
      const uncertainParts = uncertain.map(e => e.isText
        ? `${e.label}: ${e.value}`
        : (e.isPercent
          ? `${e.label}: ${String(e.value).replace('.', ',')} %`
          : `${e.label}: ${eur(e.value)}`));
      addConfirmation([
        `Leí la nómina de ${r.periodLabel} (${r.fileName}).`,
        `• Bruto: ${eur(r.grossSalary)} · Neto: ${eur(r.netSalary)}`,
        `• IRPF: ${String(r.irpfRateApplied).replace('.', ',')} % (${eur(r.irpfWithheldAmount)}) · Seg. Social: ${eur(r.socialSecurityAmount)}`,
        items ? `• ${items} conceptos detectados.` : null,
        uncertainParts.length
          ? `⚠️ Revisá estos importes, no los leí con seguridad: ${uncertainParts.join(' · ')}`
          : null,
        duplicate ? `⚠️ Ya tenés una nómina de ${r.periodLabel}; si la cargás, quedará duplicada.` : null,
        '¿La cargo en Nóminas? El archivo no se guarda, solo los datos extraídos.'
      ].filter(Boolean).join('\n'), {
        persist: false,
        highlights: uncertainParts,
        onYes: () => resolve(true),
        onNo: () => resolve(false)
      });
    });
    const handleAttachedFiles = async files => {
      if (sending || !files.length) return;
      const scopeAtAttach = currentScopeKey();
      if (!geminiApiKey()) {
        addMsg('Para leer una nómina necesito tu clave de Google cargada en Ajustes y personalización (menú ⋮). Sin clave no puedo adjuntar archivos.');
        return;
      }
      if (readOnly('payslips')) {
        addMsg('Nóminas está en modo solo ver: no puedo cargar una nómina nueva.');
        return;
      }
      if (typeof extractPayslipFileWithGemini !== 'function' || typeof commitExtractedPayslip !== 'function') {
        addMsg('La extracción de nóminas no está disponible ahora; no toqué nada.');
        return;
      }
      sending = true;
      setComposerBusy(true);
      setChatStatus(true);
      try {
        for (const file of files) {
          const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
          const isImage = String(file.type || '').startsWith('image/');
          if (!isPdf && !isImage) {
            addMsg(`«${file.name}» no es un PDF ni una imagen, así que no lo mandé a Gemini.`);
            continue;
          }
          addMsg(`📎 ${file.name}`, true, { persistText: '📎 Archivo adjunto (nómina)' });
          const thinking = addThinking();
          let candidate = null;
          try {
            candidate = await extractPayslipFileWithGemini(file, geminiApiKey());
          } catch (err) {
            thinking.remove();
            addMsg(err?.message || 'No pude leer esa nómina; no guardé nada.');
            continue;
          }
          thinking.remove();
          if (await confirmPayslipLoad(candidate)) {
            // Revalidar alcance y solo-ver al guardar: la extracción y
            // la confirmación tardan, y el acceso pudo bajar en el medio.
            if (scopeAtAttach !== currentScopeKey() || readOnly('payslips')) {
              addMsg('Cambió el alcance o Nóminas pasó a solo ver mientras leía el archivo; no guardé la nómina.');
              continue;
            }
            const undo = commitExtractedPayslip(candidate);
            if (typeof renderPayslipsTab === 'function') renderPayslipsTab();
            addMsg(`Listo: nómina de ${candidate.record.periodLabel} cargada en Nóminas.`);
            const entry = registerUndoEntry(
              [{ fn: undo, label: `la carga de la nómina de ${candidate.record.periodLabel}` }],
              `la carga de la nómina de ${candidate.record.periodLabel}`);
            addActions([{ label: '↺ Deshacer', onClick: () => {
              if (runUndoEntry(entry)) addMsg('Deshecho: la nómina se eliminó.');
            } }]);
          } else {
            addMsg('Cancelado, no guardé la nómina ni el archivo.');
          }
        }
      } finally {
        sending = false;
        setChatStatus(false);
        setComposerBusy(false);
        input.focus();
      }
    };
    attachBtn.onclick = () => {
      if (sending) return;
      if (!geminiApiKey()) {
        addMsg('Para leer una nómina necesito tu clave de Google cargada en Ajustes y personalización (menú ⋮). Sin clave no puedo adjuntar archivos.');
        return;
      }
      fileInput.click();
    };
    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      handleAttachedFiles(files);
    });
    /* v145: dictado por voz con el reconocimiento del navegador, en
       español. Al terminar de hablar, la orden se envía sola (cualquier
       modificación sigue pidiendo Sí/No). Sin soporte, mensaje claro. */
    const micBtn = overlay.querySelector('#v145-mic');
    const updateVoiceUi = () => {
      micBtn.classList.toggle('is-listening', listening);
      micBtn.setAttribute('aria-pressed', listening ? 'true' : 'false');
      micBtn.setAttribute('aria-label', listening ? 'Detener dictado' : 'Dictar por voz');
      micBtn.title = listening ? 'Detener dictado' : 'Dictar por voz';
      input.placeholder = listening ? 'Escuchando…' : 'Pedime algo…';
      setChatStatus(false);
    };
    function stopListening(suppress = false) {
      if (suppress) suppressVoiceSend = true;
      if (recognition) { try { recognition.stop(); } catch (_) {} }
    }
    const startListening = () => {
      if (sending) return;
      if (listening || recognition) { stopListening(false); return; }
      const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Ctor) {
        addMsg('Este navegador no permite dictado por voz dentro de la app. Probá con Chrome en Android o escribí la orden.');
        return;
      }
      let rec;
      try { rec = new Ctor(); } catch (_) {
        addMsg('No pude iniciar el dictado por voz en este navegador. Escribí la orden o probá con Chrome.');
        return;
      }
      recognition = rec;
      voiceFinalText = '';
      voiceHadError = false;
      suppressVoiceSend = false;
      rec.lang = 'es-AR';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => { listening = true; updateVoiceUi(); };
      rec.onresult = event => {
        let finalText = '', interimText = '';
        for (const result of event.results) {
          const transcript = result[0]?.transcript || '';
          if (result.isFinal) finalText += transcript; else interimText += transcript;
        }
        voiceFinalText = finalText.trim();
        input.value = (finalText + interimText).trim();
      };
      rec.onerror = event => {
        voiceHadError = true;
        const messages = {
          'not-allowed': 'El navegador no tiene permiso para usar el micrófono. Activalo en los permisos del sitio y probá de nuevo.',
          'service-not-allowed': 'El dictado por voz no está permitido en este navegador. Escribí la orden o probá con Chrome.',
          'no-speech': 'No escuché nada. Tocá el micrófono y hablá cerca del teléfono.',
          'audio-capture': 'No encontré un micrófono disponible en este dispositivo.',
          'network': 'El dictado por voz necesita conexión y falló la red. Escribí la orden o reintentá.'
        };
        if (messages[event.error]) addMsg(messages[event.error]);
      };
      rec.onend = () => {
        const wasListening = listening;
        listening = false;
        recognition = null;
        updateVoiceUi();
        const text = (voiceFinalText || input.value).trim();
        const shouldSend = wasListening && !suppressVoiceSend && !voiceHadError && !!text;
        suppressVoiceSend = false;
        voiceHadError = false;
        voiceFinalText = '';
        if (shouldSend) { input.value = text; if (sendRef) sendRef(); }
        else input.focus();
      };
      try { rec.start(); } catch (_) {
        recognition = null;
        addMsg('No pude iniciar el dictado por voz. Escribí la orden o probá con Chrome.');
      }
    };
    micBtn.onclick = startListening;
    sendRef = send;
    overlay.querySelector('#v117-send').onclick = send;
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    overlay.querySelector('#v117-close').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const initial = String(initialOrder || '').trim();
    if (initial) {
      input.value = initial;
      /* La orden escrita en Inicio se procesa al abrir: Gemini primero
         si hay clave, y cualquier modificación sigue pidiendo Sí/No. */
      setTimeout(() => send(), 30);
    } else {
      setTimeout(() => input.focus(), 30);
    }
  }

  let homeAssistantDraft = '';
  let scheduled = false;

  /* v158 · Burbuja IA arrastrable: se mueve con el dedo o el ratón y
     al soltar se pega al borde izquierdo o derecho que quede más
     cerca. La posición se guarda solo en este dispositivo. Sin
     posición guardada queda donde estaba (derecha, arriba del +).
     Nunca queda sobre el botón + ni sobre la navegación inferior:
     al soltar y al girar/redimensionar se recoloca si haría falta.
     Un toque sin arrastrar sigue abriendo el chat. */
  const BUBBLE_POS_KEY = 'economia-assistant-bubble-v158';
  const BUBBLE_SIZE = 48;
  const BUBBLE_EDGE = 12;
  function loadBubblePos() {
    try {
      const raw = JSON.parse(localStorage.getItem(BUBBLE_POS_KEY) || 'null');
      if (raw && (raw.side === 'left' || raw.side === 'right') && Number.isFinite(raw.yRatio)) {
        return { side: raw.side, yRatio: Math.min(1, Math.max(0, raw.yRatio)) };
      }
    } catch (_) {}
    return null;
  }
  function saveBubblePos(pos) {
    try { localStorage.setItem(BUBBLE_POS_KEY, JSON.stringify(pos)); } catch (_) {}
    if (typeof scheduleAccountDataSync === 'function') scheduleAccountDataSync('assistant');
  }
  /* Límites verticales seguros: bajo la barra superior y por encima
     de la navegación inferior; en el borde derecho, además por
     encima del botón + para no taparlo nunca. */
  function bubbleTopLimits(side) {
    const vh = window.innerHeight || 0;
    let minTop = 72;
    let maxTop = Math.max(minTop, vh - BUBBLE_SIZE - BUBBLE_EDGE);
    const nav = document.querySelector('.main-tabs-shell');
    if (nav && getComputedStyle(nav).display !== 'none') {
      const r = nav.getBoundingClientRect();
      if (r.height > 0 && r.top > 0) maxTop = Math.min(maxTop, r.top - BUBBLE_SIZE - 10);
    }
    if (side === 'right') {
      /* v186: reservar siempre el sitio del botón + (fijo abajo a la
         derecha), aunque en ese instante no se vea (puerta de acceso
         o sin acciones), para que el avatar nunca quede encima. */
      const fabRoot = document.getElementById('fab-root');
      const fabBtn = document.getElementById('fab-main-btn');
      const r = fabBtn && fabRoot && getComputedStyle(fabRoot).display !== 'none'
        ? fabBtn.getBoundingClientRect() : null;
      if (r && r.height > 0 && r.top > 0) {
        maxTop = Math.min(maxTop, r.top - BUBBLE_SIZE - 10);
      } else {
        const fabBottom = (window.innerWidth || 0) <= 720 ? 104 : 24;
        maxTop = Math.min(maxTop, vh - fabBottom - BUBBLE_SIZE - 10 - BUBBLE_SIZE);
      }
    }
    return { minTop, maxTop: Math.max(minTop, maxTop) };
  }
  function placeBubble(btn, pos) {
    if (!pos) return;
    const { minTop, maxTop } = bubbleTopLimits(pos.side);
    const top = Math.round(minTop + pos.yRatio * (maxTop - minTop));
    btn.classList.add('is-positioned');
    btn.style.left = pos.side === 'left' ? `${BUBBLE_EDGE}px` : 'auto';
    btn.style.right = pos.side === 'right' ? `${BUBBLE_EDGE}px` : 'auto';
    btn.style.top = `${top}px`;
    btn.style.bottom = 'auto';
  }
  function makeBubbleDraggable(btn) {
    let drag = null;
    let suppressClick = false;
    btn.addEventListener('pointerdown', event => {
      if (event.button !== undefined && event.button !== 0) return;
      const rect = btn.getBoundingClientRect();
      drag = {
        id: event.pointerId, startX: event.clientX, startY: event.clientY,
        offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top,
        moved: false
      };
      try { btn.setPointerCapture(event.pointerId); } catch (_) {}
    });
    btn.addEventListener('pointermove', event => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 7) return;
      drag.moved = true;
      btn.classList.add('is-dragging', 'is-positioned');
      const vw = window.innerWidth || 0;
      /* v186: durante el arrastre también se respeta el sitio del +
         si el avatar va por la mitad derecha. */
      const dragSide = (event.clientX - drag.offsetX + BUBBLE_SIZE / 2) < vw / 2 ? 'left' : 'right';
      const { minTop, maxTop } = bubbleTopLimits(dragSide);
      const left = Math.min(Math.max(4, event.clientX - drag.offsetX), Math.max(4, vw - BUBBLE_SIZE - 4));
      const top = Math.min(Math.max(minTop, event.clientY - drag.offsetY), maxTop);
      btn.style.left = `${Math.round(left)}px`;
      btn.style.right = 'auto';
      btn.style.top = `${Math.round(top)}px`;
      btn.style.bottom = 'auto';
      event.preventDefault();
    });
    const finishDrag = event => {
      if (!drag || event.pointerId !== drag.id) return;
      const wasMoved = drag.moved;
      drag = null;
      btn.classList.remove('is-dragging');
      if (!wasMoved) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth || 0;
      const side = (rect.left + rect.width / 2) < vw / 2 ? 'left' : 'right';
      const { minTop, maxTop } = bubbleTopLimits(side);
      const top = Math.min(Math.max(minTop, rect.top), maxTop);
      const yRatio = maxTop > minTop ? (top - minTop) / (maxTop - minTop) : 0;
      const pos = { side, yRatio: Math.round(yRatio * 1000) / 1000 };
      saveBubblePos(pos);
      placeBubble(btn, pos);
    };
    btn.addEventListener('pointerup', finishDrag);
    btn.addEventListener('pointercancel', finishDrag);
    btn.addEventListener('click', event => {
      if (suppressClick) { event.preventDefault(); event.stopPropagation(); return; }
      openAssistant();
    });
    /* Teclado: flechas mueven la burbuja de borde y de altura. */
    btn.addEventListener('keydown', event => {
      const pos = loadBubblePos() || { side: 'right', yRatio: 1 };
      let handled = true;
      if (event.key === 'ArrowLeft') pos.side = 'left';
      else if (event.key === 'ArrowRight') pos.side = 'right';
      else if (event.key === 'ArrowUp') pos.yRatio = Math.max(0, pos.yRatio - 0.12);
      else if (event.key === 'ArrowDown') pos.yRatio = Math.min(1, pos.yRatio + 0.12);
      else handled = false;
      if (!handled) return;
      event.preventDefault();
      saveBubblePos(pos);
      placeBubble(btn, pos);
    });
    /* v186: si el + aparece o cambia de estado (entrar a la app,
       acciones disponibles), el avatar se recoloca fuera de su sitio. */
    if (typeof MutationObserver !== 'undefined') {
      const replaceBubble = () => { if (!drag) placeBubble(btn, loadBubblePos()); };
      const fabRoot = document.getElementById('fab-root');
      if (fabRoot) new MutationObserver(replaceBubble)
        .observe(fabRoot, { attributes: true, attributeFilter: ['class'] });
      if (document.body) new MutationObserver(replaceBubble)
        .observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => placeBubble(btn, loadBubblePos()), 120);
    });
  }
  function ensureFloatingButton() {
    if (!document.body || document.getElementById('btn-assistant-floating')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-assistant-floating';
    btn.className = 'assistant-floating-btn';
    btn.title = 'Hablar con la IA · arrastrá para moverla';
    btn.setAttribute('aria-label', 'Abrir asistente IA. Arrastrá para mover la burbuja a otro borde.');
    btn.innerHTML = `${assistantAvatarSvg('floating')}<span class="assistant-floating-spark" aria-hidden="true">✦</span>`;
    document.body.appendChild(btn);
    placeBubble(btn, loadBubblePos());
    makeBubbleDraggable(btn);
  }
  function ensureHomeOrderRow() {
    const head = document.querySelector('#tab-resumen .home-head');
    if (!head || head.querySelector('#home-assistant-order')) return;
    const form = document.createElement('form');
    form.id = 'home-assistant-order';
    form.className = 'home-assistant-order';
    form.setAttribute('role', 'search');
    form.innerHTML = `
      <button type="button" class="home-assistant-avatar" aria-label="Abrir asistente IA" title="Abrir asistente IA">${assistantAvatarSvg('home')}</button>
      <label class="sr-only" for="home-assistant-input">Orden para el asistente</label>
      <input id="home-assistant-input" type="text" autocomplete="off" enterkeyhint="send"
        placeholder="Ej.: añade Comida 30 €" />
      <button type="submit" class="home-assistant-send" aria-label="Enviar orden al asistente" title="Enviar">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>`;
    const input = form.querySelector('#home-assistant-input');
    input.value = homeAssistantDraft;
    input.addEventListener('input', () => { homeAssistantDraft = input.value; });
    form.querySelector('.home-assistant-avatar').onclick = () => openAssistant();
    form.addEventListener('submit', event => {
      event.preventDefault();
      const order = input.value.trim();
      if (!order) { openAssistant(); return; }
      homeAssistantDraft = '';
      input.value = '';
      openAssistant(order);
    });
    /* Apenas ingresa: después del saludo y antes del título/resumen,
       sin repetir ningún dato financiero. */
    const titleRow = head.querySelector('.home-head-title-row');
    head.insertBefore(form, titleRow || null);
  }
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      try { ensureHomeOrderRow(); } catch (_) {}
      // La fila de Inicio ya ofrece acceso al asistente; evitar duplicar la burbuja flotante allí.
      const homeHasAssistant = !!document.querySelector('#tab-resumen #home-assistant-order');
      const floating = document.getElementById('btn-assistant-floating');
      if (homeHasAssistant && floating) floating.remove();
      else if (!homeHasAssistant) { try { ensureFloatingButton(); } catch (_) {} }
    });
  }
  const start = () => {
    /* v156: API mínima para atajos de pantalla de inicio, gestos y
       búsqueda con IA (abrir el chat y dibujar el avatar elegido). */
    window.EconomiaAssistant = {
      open: openAssistant,
      avatarSvg: suffix => assistantAvatarSvg(suffix || 'v158')
    };
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
