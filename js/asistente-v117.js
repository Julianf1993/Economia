/* Asistente interno v126 (fechas relativas y rangos en Calendario; base v124: memoria de conversación, conversión y corrección de tipeo): órdenes en español sobre los datos reales de la app, parser local mejorado e IA opcional con clave propia.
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
  const BUDGET_WORDS = new Set(('comida supermercado mercado alquiler renta hipoteca servicios luz agua gas internet wifi telefono movil transporte nafta combustible gasolina gimnasio gym salud farmacia medico ropa ocio suscripciones seguro seguros impuestos expensas colegio escuela mascota restaurante delivery cafe peluqueria limpieza hogar supermercado verduleria carniceria panaderia transporte colectivo subte taxi uber combustible peaje estacionamiento').split(' '));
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
    const WHEN_RE = '(?:hoy|manana|pasado manana|en \\d{1,3} (?:dias?|semanas?)|(?:el )?(?:proximo |proxima |siguiente |este |esta )?(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:el )?\\d{1,2}(?:\\/\\d{1,2}(?:\\/\\d{4})?| de [a-z]+(?: de \\d{4})?)?)';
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
    if (m && /(vacaciones|festivo|feriado|cobro|vencimiento|trabajado|nocturnidad|libre|descanso|calendario)/.test(m[1])) {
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
    const text = wordsToNumbers(norm(raw).replace(/[¿?¡!]/g, '').replace(/\.$/, ''));
    if (text) {
      const followUp = parseFollowUp(text, ctx);
      if (followUp) return followUp;
    }
    return applyTypoCorrection(parseAssistantCommandInner(raw, now, ctx), ctx);
  }

  /* Varias órdenes: separadas por ; , «y», «luego», «después» si lo que sigue
     empieza con un verbo o consulta conocida. */
  const CMD_START = /^(agrega|agregar|agregale|anade|anadir|crea|crear|creame|mete|meter|metele|pone|poner|pon|elimina|eliminar|borra|borrar|quita|quitar|saca|cambia|cambiar|modifica|sube|subi|subir|baja|bajar|pasa|suma|sumar|sumale|aporta|marca|marcar|cuanto|cuanta|cuando|que|cual|resumen|ayuda|subilo|subila|subile|bajalo|bajala|bajale|borralo|borrala|eliminalo|eliminala|quitalo|quitala|ponelo|ponela|dejalo|dejala|cambialo|cambiala|pasalo|pasala|convertilo|convertila|restale|en (dolares|pesos))\b/;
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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseAssistantCommand, parseAssistantCommands, splitCommands, parseWhen, parseWhenRange, MAX_RANGE_DAYS, wordsToNumbers, parseAmountToken, resolveByName, exactByName, findByName, existingSections, editDistance, typoThreshold, typoCandidates, correctTypoName, convertAmount, parseFollowUp, lastFromCmd, normalizeSection };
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
      case 'help': return { message: 'Puedo agregar, modificar y eliminar conceptos, metas y deudas, marcar días y responder consultas. Probá con los ejemplos de abajo.' };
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
          message: `No tengo un tipo de cambio cargado para ${cmd.currency === 'USD' ? 'dólares' : 'pesos'}: cargalo en el conversor de Inicio («Euros a pesos y dólares») y te convierto ${eur(cmd.amount)} sin inventar el tipo.` };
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
          cat.subItems.push({ id: uid('sub'), name: 'General', values: (cat.values || []).slice(0, monthsLen()) });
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
          budgetSnapshot();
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
        return { message: 'Te llevé a esa sección; cerrá el asistente para verla.' };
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

  /* ---------- IA opcional con clave propia (solo local) ---------- */
  const AI_KEY = 'economia-asistente-ia-v120';
  const loadAiConfig = () => { try { return JSON.parse(localStorage.getItem(AI_KEY) || '{}'); } catch (_) { return {}; } };
  const saveAiConfig = cfg => { try { localStorage.setItem(AI_KEY, JSON.stringify(cfg)); } catch (_) {} };
  const ALLOWED_AI_TYPES = ['budget_add','budget_set','budget_delta','budget_delete','budget_subitem_add',
    'goal_create','goal_add','goal_delete','goal_set','debt_add','debt_delete','debt_set','debt_delta','debt_pay','calendar_mark','query'];
  function validateAiActions(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 5).filter(a => a && ALLOWED_AI_TYPES.includes(a.type)).map(a => ({
      type: a.type,
      name: a.name ? cleanName(String(a.name)) : undefined,
      category: a.category ? cleanName(String(a.category)) : undefined,
      tag: a.tag ? cleanName(String(a.tag)) : undefined,
      iso: /^\d{4}-\d{2}-\d{2}$/.test(a.iso || '') ? a.iso : undefined,
      isos: Array.isArray(a.isos) ? a.isos.filter(iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '')).slice(0, MAX_RANGE_DAYS) : undefined,
      query: ['libre','patrimonio','cobro','deudas','ahorro','mayor','resumen','vacaciones','falta_meta','pagar_primero'].includes(a.query) ? a.query : undefined,
      amount: Number.isFinite(Number(a.amount)) ? Math.abs(Number(a.amount)) : undefined,
      cuota: Number.isFinite(Number(a.cuota)) ? Math.abs(Number(a.cuota)) : 0,
      delta: Number.isFinite(Number(a.delta)) ? Number(a.delta) : undefined
    })).filter(a => a.type !== 'calendar_mark' || (a.iso && a.tag));
  }
  async function askAi(text) {
    const cfg = loadAiConfig();
    if (!cfg.apiKey) return null;
    const names = {
      categorias: (financeState?.categories || []).map(c => c.name),
      metas: (savingsGoals || []).map(g => g.name),
      deudas: (debts || []).map(d => d.name),
      etiquetas: (calendarState?.tags || []).map(t => t.name)
    };
    const today = new Date().toISOString().slice(0, 10);
    const resp = await fetch(cfg.endpoint || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model || 'gpt-4o-mini', temperature: 0,
        messages: [
          { role: 'system', content: `Convertí la orden en español a JSON {"actions":[...]} usando solo estos tipos: ${ALLOWED_AI_TYPES.join(', ')}. Campos: name, amount, cuota, delta, category, tag, iso (YYYY-MM-DD) o isos (lista YYYY-MM-DD, máximo 62, para rangos de calendar_mark), query (libre|patrimonio|cobro|deudas|ahorro|mayor|resumen|vacaciones|falta_meta|pagar_primero). Hoy es ${today}. Nombres existentes: ${JSON.stringify(names)}. No inventes importes: si falta un dato, devolvé {"actions":[]}. Solo JSON.` },
          { role: 'user', content: text }
        ]
      })
    });
    if (!resp.ok) throw new Error(`IA ${resp.status}`);
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const json = JSON.parse(content.replace(/^```(?:json)?|```$/g, '').trim());
    return validateAiActions(json.actions);
  }

  /* Sugerencias según datos, sin repetir lo ya visible en Inicio. */
  function buildSuggestions() {
    const bySection = { presupuesto: null, ahorro: null, deudas: null, calendario: null };
    try {
      const data = typeof computeHomeSummaryData === 'function' ? computeHomeSummaryData() : null;
      const goals = (savingsGoals || []).filter(g => (Number(g.targetAmount) || 0) > (Number(g.currentAmount) || 0));
      if (goals.length) {
        const g = goals.sort((a, b) => ((b.currentAmount || 0) / b.targetAmount) - ((a.currentAmount || 0) / a.targetAmount))[0];
        bySection.ahorro = `¿Cuánto falta para la meta ${g.name}?`;
      }
      if ((debts || []).some(d => (Number(d.remainingAmount) || 0) > 0.005)) bySection.deudas = '¿Qué me conviene pagar primero?';
      if (data?.slices?.length > 1) bySection.presupuesto = '¿Qué categoría es mayor?';
      bySection.calendario = '¿Cuándo son las vacaciones?';
      if (data && data.free < 0) bySection.presupuesto = 'Resumen del mes';
    } catch (_) {}
    const out = [bySection.presupuesto, bySection.ahorro, bySection.deudas, bySection.calendario].filter(Boolean);
    return [...new Set(out.length ? out : ['¿Cuánto tengo libre?', '¿Cuándo cobro?'])].slice(0, 4);
  }

  /* ---------- Panel ---------- */
  const EXAMPLES = ['Agregá Comida 300', 'Marcá del 30 al 2 como Vacaciones', 'Marcá el próximo lunes como Festivo',
    'Cambiá Alquiler a 700', 'Creá meta Viaje 2000', 'Sumá 100 a Viaje',
    'Agregá Tarjeta 500 cuota 50', 'Pagá 100 de Tarjeta', '¿Cuánto tengo libre?'];
  let lastUndo = null;

  function openAssistant() {
    document.getElementById('v117-assistant-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'v117-assistant-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Asistente');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1250;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:1rem';
    overlay.innerHTML = `
      <div style="background:var(--bg-card);color:var(--text-main);border:1px solid var(--border);border-radius:var(--radius-lg,16px);width:min(540px,100%);max-height:82vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:var(--shadow-md)">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:.8rem .9rem;border-bottom:1px solid var(--border)">
          <strong>✨ Asistente</strong> <small style="color:var(--text-muted);font-weight:400">v126</small>
          <button type="button" class="btn btn-ghost" id="v117-close">Cerrar</button>
        </div>
        <div id="v117-log" style="overflow-y:auto;padding:.8rem .9rem;display:grid;gap:.55rem;font-size:.92rem">
          <p style="margin:0;color:var(--text-muted)">Decime qué agregar, modificar o eliminar y lo hago; podés pedir varias cosas separadas por «y». Después podés seguir con «subilo 50», «borralo» o «¿y en dólares?». Antes de borrar te pido confirmación.</p>
        </div>
        <div style="padding:.4rem .9rem;display:flex;flex-wrap:wrap;gap:.35rem">
          ${[...buildSuggestions(), ...EXAMPLES].filter((v,i,a)=>a.indexOf(v)===i).slice(0,8).map(e => `<button type="button" class="btn btn-ghost" data-v117-example="${escHtml(e)}" style="font-size:.78rem;padding:.3rem .55rem">${escHtml(e)}</button>`).join('')}
        </div>
        <details style="padding:.2rem .9rem .5rem;font-size:.8rem;color:var(--text-muted)">
          <summary style="cursor:pointer">🤖 IA real (opcional, con tu clave)</summary>
          <p style="margin:.45rem 0">Sin clave, el asistente entiende órdenes en español sin enviar nada a ningún servidor. Si pegás tu clave de OpenAI (compatible), queda guardada <strong>solo en este dispositivo</strong> y se usa únicamente cuando el asistente local no entiende tu orden: en ese caso se envía tu mensaje y los nombres de tus categorías, metas, deudas y etiquetas (sin importes) al proveedor que configures, que puede cobrarte por uso. Las acciones que proponga pasan por las mismas confirmaciones de borrado.</p>
          <div style="display:grid;gap:.4rem">
            <input id="v120-ai-key" class="input" type="password" autocomplete="off" placeholder="Clave de API (sk-…)" aria-label="Clave de API" />
            <input id="v120-ai-model" class="input" type="text" autocomplete="off" placeholder="Modelo (gpt-4o-mini)" aria-label="Modelo de IA" />
            <input id="v120-ai-endpoint" class="input" type="url" autocomplete="off" placeholder="Endpoint (https://api.openai.com/v1/chat/completions)" aria-label="Endpoint de IA" />
            <div style="display:flex;gap:.45rem">
              <button type="button" class="btn btn-ghost" id="v120-ai-save">Guardar clave</button>
              <button type="button" class="btn btn-ghost" id="v120-ai-clear">Borrar clave</button>
              <span id="v120-ai-status" aria-live="polite"></span>
            </div>
          </div>
        </details>
        <div style="display:flex;gap:.5rem;padding:.7rem .9rem;border-top:1px solid var(--border)">
          <input id="v117-input" class="input" type="text" autocomplete="off" enterkeyhint="send"
            placeholder="Ej.: agregá Comida 300" aria-label="Orden para el asistente" style="flex:1;min-width:0" />
          <button type="button" class="btn btn-primary" id="v117-send">Enviar</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    /* v124: memoria corta de esta sesión del panel (se pierde al cerrarlo). */
    let sessionLast = null;
    const trackResult = result => {
      if (!result) return result;
      if ('last' in result) sessionLast = result.last;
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
    const close = () => overlay.remove();
    const addMsg = (text, mine = false) => {
      const p = document.createElement('p');
      p.style.cssText = `margin:0;padding:.55rem .7rem;border-radius:12px;max-width:92%;${mine
        ? 'justify-self:end;background:var(--primary);color:#fff'
        : 'justify-self:start;background:var(--bg-subtle);border:1px solid var(--border)'}`;
      p.textContent = text;
      log.appendChild(p);
      log.scrollTop = log.scrollHeight;
      return p;
    };
    const addActions = (buttons) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:.45rem;justify-self:start';
      buttons.forEach(({ label, danger, onClick }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = danger ? 'btn btn-primary' : 'btn btn-ghost';
        if (danger) b.style.background = 'var(--rose)';
        b.textContent = label;
        b.onclick = () => { row.remove(); onClick(); };
        row.appendChild(b);
      });
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
    };
    const showResult = result => {
      if (!result) return;
      if (result.confirm) {
        addMsg(result.confirm);
        addActions([
          { label: 'Sí, eliminar', danger: true, onClick: () => showResult(result.run()) },
          { label: 'Cancelar', onClick: () => addMsg('Cancelado, no toqué nada.') }
        ]);
        return;
      }
      addMsg(result.message);
      if (result.choices && result.choices.length) {
        addActions(result.choices.map(c => ({ label: c.label, onClick: () => {
          let r; try { r = execTracked(c.cmd); } catch (_) { addMsg('Algo falló; no toqué nada.'); return; }
          showResult(r);
        } })));
      }
      if (result.undo) {
        lastUndo = result.undo;
        addActions([{ label: '↺ Deshacer', onClick: () => { try { lastUndo(); } catch (_) {} lastUndo = null; addMsg('Deshecho.'); } }]);
      }
    };
    const runCommands = cmds => {
      const messages = [];
      const undos = [];
      const step = i => {
        if (i >= cmds.length) {
          if (messages.length) addMsg(messages.join('\n'));
          if (undos.length) addActions([{ label: undos.length > 1 ? '↺ Deshacer todo' : '↺ Deshacer', onClick: () => {
            undos.reverse().forEach(u => { try { u(); } catch (_) {} }); addMsg('Deshecho.');
          } }]);
          return;
        }
        let result;
        try { result = execTracked(cmds[i]); }
        catch (_) { messages.push('Algo falló en una de las órdenes; sigo con el resto.'); step(i + 1); return; }
        if (result?.choices && result.choices.length) {
          if (messages.length) { addMsg(messages.join('\n')); messages.length = 0; }
          addMsg(result.message);
          addActions(result.choices.map(c => ({ label: c.label, onClick: () => {
            let r; try { r = execTracked(c.cmd); } catch (_) { messages.push('Algo falló; no toqué nada.'); step(i + 1); return; }
            if (r?.confirm) {
              addMsg(r.confirm);
              addActions([
                { label: 'Sí, eliminar', danger: true, onClick: () => { const rr = r.run(); if (rr?.message) messages.push(rr.message); if (rr?.undo) undos.push(rr.undo); step(i + 1); } },
                { label: 'Cancelar', onClick: () => { messages.push('Cancelado, no toqué eso.'); step(i + 1); } }
              ]);
              return;
            }
            if (r?.message) messages.push(r.message);
            if (r?.undo) undos.push(r.undo);
            step(i + 1);
          } })));
          return;
        }
        if (result?.confirm) {
          if (messages.length) { addMsg(messages.join('\n')); messages.length = 0; }
          addMsg(result.confirm);
          addActions([
            { label: 'Sí, eliminar', danger: true, onClick: () => { const r = result.run(); if (r?.message) messages.push(r.message); if (r?.undo) undos.push(r.undo); step(i + 1); } },
            { label: 'Cancelar', onClick: () => { messages.push('Cancelado, no toqué eso.'); step(i + 1); } }
          ]);
          return;
        }
        if (result?.message) messages.push(result.message);
        if (result?.undo) undos.push(result.undo);
        step(i + 1);
      };
      step(0);
    };
    const send = async () => {
      const text = input.value.trim();
      if (!text) return;
      addMsg(text, true);
      input.value = '';
      let fx = null;
      try { fx = JSON.parse(localStorage.getItem('economia-currency-converter-v1') || 'null'); } catch (_) {}
      const ctx = { categories: financeState?.categories || [], goals: savingsGoals || [], debts: debts || [],
        last: sessionLast, fx };
      const cmds = parseAssistantCommands(text, new Date(), ctx);
      if (cmds.length && cmds.every(c => c.type !== 'unknown')) { runCommands(cmds); input.focus(); return; }
      if (loadAiConfig().apiKey) {
        addMsg('No lo entendí en local; se lo pregunto a tu IA…');
        try {
          const actions = await askAi(text);
          if (actions && actions.length) { runCommands(actions); input.focus(); return; }
          addMsg('Tu IA tampoco pudo convertirlo en una acción segura. Probá con un ejemplo.');
        } catch (_) { addMsg('No pude usar tu IA (clave, modelo o conexión). Revisá los ajustes de IA de abajo.'); }
        input.focus(); return;
      }
      runCommands(cmds.length ? cmds : [{ type: 'unknown' }]);
      input.focus();
    };
    const aiCfg = loadAiConfig();
    const aiStatus = overlay.querySelector('#v120-ai-status');
    if (aiCfg.apiKey) aiStatus.textContent = 'Clave guardada en este dispositivo.';
    overlay.querySelector('#v120-ai-model').value = aiCfg.model || '';
    overlay.querySelector('#v120-ai-endpoint').value = aiCfg.endpoint || '';
    overlay.querySelector('#v120-ai-save').onclick = () => {
      const key = overlay.querySelector('#v120-ai-key').value.trim();
      if (!key) { aiStatus.textContent = 'Pegá una clave primero.'; return; }
      saveAiConfig({ apiKey: key,
        model: overlay.querySelector('#v120-ai-model').value.trim() || 'gpt-4o-mini',
        endpoint: overlay.querySelector('#v120-ai-endpoint').value.trim() || 'https://api.openai.com/v1/chat/completions' });
      overlay.querySelector('#v120-ai-key').value = '';
      aiStatus.textContent = 'Clave guardada solo en este dispositivo.';
    };
    overlay.querySelector('#v120-ai-clear').onclick = () => {
      try { localStorage.removeItem(AI_KEY); } catch (_) {}
      aiStatus.textContent = 'Clave borrada.';
    };
    overlay.querySelector('#v117-send').onclick = send;
    input.addEventListener('keydown', e => { if (e.key === 'Enter') send(); });
    overlay.querySelectorAll('[data-v117-example]').forEach(b => {
      b.onclick = () => { input.value = b.dataset.v117Example; send(); };
    });
    overlay.querySelector('#v117-close').onclick = close;
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    setTimeout(() => input.focus(), 30);
  }

  let scheduled = false;
  function ensureButton() {
    const actions = document.querySelector('.toolbar-actions');
    if (!actions || document.getElementById('btn-assistant')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-btn';
    btn.id = 'btn-assistant';
    btn.title = 'Asistente: pedile cambios en español';
    btn.setAttribute('aria-label', 'Abrir asistente');
    btn.style.cssText = 'font-size:1rem;line-height:1';
    btn.textContent = '✨';
    btn.onclick = openAssistant;
    actions.insertBefore(btn, document.getElementById('btn-global-search') || document.getElementById('btn-more-menu') || null);
  }
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; try { ensureButton(); } catch (_) {} });
  }
  const start = () => {
    new MutationObserver(decorate).observe(document.body, { subtree: true, childList: true });
    decorate();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
