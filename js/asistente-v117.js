/* Asistente interno v122: órdenes en español sobre los datos reales de la app, parser local mejorado e IA opcional con clave propia.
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
  function parseWhen(when, now) {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let date = null;
    if (when === 'hoy') date = base;
    else if (when === 'manana') { date = new Date(base); date.setDate(date.getDate() + 1); }
    else if (when === 'pasado manana') { date = new Date(base); date.setDate(date.getDate() + 2); }
    else {
      const dm = when.match(/^(?:el\s+)?(\d{1,2})(?:\s*(?:\/|de)\s*(\d{1,2}|[a-z]+))?$/);
      if (!dm) return null;
      const day = Number(dm[1]); let month = base.getMonth(); let year = base.getFullYear();
      if (dm[2]) {
        month = /^\d+$/.test(dm[2]) ? Number(dm[2]) - 1 : MONTHS[dm[2]];
        if (month === undefined || month < 0 || month > 11) return null;
        if (month < base.getMonth()) year += 1;
      } else if (day < base.getDate()) { month += 1; if (month > 11) { month = 0; year += 1; } }
      date = new Date(year, month, day);
      if (date.getDate() !== day) return { invalid: `El ${day} no existe en ese mes.` };
    }
    return { iso: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` };
  }

  function parseAssistantCommand(raw, now = new Date(), ctx = {}) {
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
    if (/resumen( del mes| mensual)?$|como voy|como estoy este mes/.test(text)) return { type: 'query', query: 'resumen' };
    if (/(cuando|cuanto falta).*(vacaciones)/.test(text)) return { type: 'query', query: 'vacaciones' };
    if (/^(ayuda|que podes hacer|que puedes hacer|ejemplos?)$/.test(text)) return { type: 'help' };

    let m;
    // Calendario: «marcá mañana como Vacaciones», «marcá mañana vacaciones»,
    // «marcá vacaciones mañana», «anotá festivo el 30»
    m = text.match(/^(?:marca|marcar|pone|poner|pon|anota|anotar|mete|meter|agrega|agregar)\s+(.+?)\s+como\s+(.+)$/);
    if (m) {
      const when = parseWhen(m[1].trim(), now); const tag = cleanName(m[2]);
      if (when?.invalid) return { type: 'invalid', message: when.invalid };
      if (when?.iso && tag) return { type: 'calendar_mark', iso: when.iso, tag };
      return { type: 'unknown' };
    }
    m = text.match(/^(?:marca|marcar|pone|poner|pon|anota|anotar|mete|meter|agrega|agregar)\s+(.+)$/);
    if (m && /(vacaciones|festivo|feriado|cobro|vencimiento|trabajado|nocturnidad|libre|descanso|calendario)/.test(m[1])) {
      const rest = m[1].trim();
      // «mañana vacaciones» / «el 30 festivo»
      let mm = rest.match(/^(hoy|manana|pasado manana|el \d{1,2}(?: de [a-z]+)?|\d{1,2}(?:\/\d{1,2})?)\s+(?:como\s+|de\s+)?(.+)$/);
      if (mm) { const when = parseWhen(mm[1], now); if (when?.iso) return { type: 'calendar_mark', iso: when.iso, tag: cleanName(mm[2]) }; }
      // «vacaciones mañana» / «festivo el 30»
      mm = rest.match(/^(.+?)\s+(hoy|manana|pasado manana|el \d{1,2}(?: de [a-z]+)?)$/);
      if (mm) { const when = parseWhen(mm[2], now); if (when?.iso) return { type: 'calendar_mark', iso: when.iso, tag: cleanName(mm[1]) }; }
      return { type: 'guide', section: 'calendario', tab: 'CALENDARIO',
        message: 'Eso va en Calendario. Decime día y etiqueta, por ejemplo: «marcá mañana vacaciones» o «marcá el 30 como Festivo».' };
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


  /* Varias órdenes: separadas por ; , «y», «luego», «después» si lo que sigue
     empieza con un verbo o consulta conocida. */
  const CMD_START = /^(agrega|agregar|agregale|anade|anadir|crea|crear|creame|mete|meter|metele|pone|poner|pon|elimina|eliminar|borra|borrar|quita|quitar|saca|cambia|cambiar|modifica|sube|subi|subir|baja|bajar|pasa|suma|sumar|sumale|aporta|marca|marcar|cuanto|cuanta|cuando|que|cual|resumen|ayuda)\b/;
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
    return splitCommands(raw).map(part => parseAssistantCommand(part, now, ctx));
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
    const similar = items.filter(x => { const n = norm(x.name); return n.includes(q) || q.includes(n); });
    return { item: null, candidates: similar, ambiguous: false };
  }
  const exactByName = (list, name) => {
    const q = norm(name);
    return (list || []).find(x => x && norm(x.name) === q) || null;
  };
  const findByName = (list, name) => resolveByName(list, name).item;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseAssistantCommand, parseAssistantCommands, splitCommands, wordsToNumbers, parseAmountToken, resolveByName, exactByName, findByName, existingSections };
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
          return afterBudget(`«${existing.name}» ya existía: lo dejé en ${eur(cmd.amount)} por mes.`);
        }
        if (financeState.categories.length >= 50) return { message: 'Llegaste al máximo de 50 conceptos.' };
        budgetSnapshot();
        financeState.categories.push({ id: uid('cat'), name: cmd.name, values: allMonths(cmd.amount), subItems: [] });
        return afterBudget(`Listo: agregué «${cmd.name}» con ${eur(cmd.amount)} por mes en Presupuesto.`);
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
        return afterBudget(`Listo: «${cat.name}» quedó en ${eur(cmd.amount)} por mes.`);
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
        return afterBudget(`Listo: «${cat.name}» pasó de ${eur(current)} a ${eur(next)} por mes.`);
      }
      case 'budget_delete': {
        if (readOnly('finance')) return { message: 'Presupuesto está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(financeState.categories, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('categorías', cmd.name, found.candidates) };
        const cat = found.item;
        if (!cat) return { message: notFoundMsg('la categoría', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar «${cat.name}» de Presupuesto?`, run: () => {
          budgetSnapshot();
          financeState.categories = financeState.categories.filter(c => c.id !== cat.id);
          return afterBudget(`Eliminé «${cat.name}» de Presupuesto.`);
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
        return { message: `Listo: creé la meta «${record.name}» de ${eur(cmd.amount)}.`, undo: () => deleteGoal(record.id) };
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
          undo: () => { if (typeof undoLastSavingsAction === 'function') undoLastSavingsAction(); } };
      }
      case 'goal_delete': {
        if (readOnly('savings')) return { message: 'Ahorros está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(savingsGoals, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
        const goal = found.item;
        if (!goal) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la meta «${goal.name}» (${eur(goal.currentAmount)} acumulados)?`, run: () => {
          const snapshot = JSON.parse(JSON.stringify(goal));
          deleteGoal(goal.id);
          return { message: `Eliminé la meta «${goal.name}».`, undo: () => restoreGoal(snapshot) };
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
          undo: () => deleteDebt(record.id) };
      }
      case 'debt_delete': {
        if (readOnly('debts')) return { message: 'Deudas está en modo solo ver: no puedo modificarlo.' };
        const found = resolveByName(debts, cmd.name);
        if (found.ambiguous) return { message: ambiguousMsg('deudas', cmd.name, found.candidates) };
        const debt = found.item;
        if (!debt) return { message: notFoundMsg('la deuda', cmd.name, found.candidates) };
        return { confirm: `¿Eliminar la deuda «${debt.name}» (${eur(debt.remainingAmount)} pendientes)?`, run: () => {
          const snapshot = JSON.parse(JSON.stringify(debt));
          deleteDebt(debt.id);
          return { message: `Eliminé la deuda «${debt.name}».`, undo: () => restoreDebt(snapshot) };
        } };
      }
      case 'calendar_mark': {
        const foundTag = resolveByName(calendarState?.tags, cmd.tag);
        if (foundTag.ambiguous) return { message: ambiguousMsg('etiquetas', cmd.tag, foundTag.candidates) };
        const tag = foundTag.item;
        if (!tag) return { message: `No tenés una etiqueta «${cmd.tag}». Las tuyas: ${(calendarState?.tags || []).map(t => t.name).join(', ')}.` };
        if (!calendarState.days) calendarState.days = {};
        const prev = calendarState.days[cmd.iso] ? JSON.parse(JSON.stringify(calendarState.days[cmd.iso])) : null;
        const day = calendarState.days[cmd.iso] || { tagIds: [] };
        if (!Array.isArray(day.tagIds)) day.tagIds = [];
        if (!day.tagIds.includes(tag.id)) day.tagIds.push(tag.id);
        calendarState.days[cmd.iso] = day;
        if (typeof saveCalendarState === 'function') saveCalendarState(true);
        if (typeof renderCalendarTab === 'function') renderCalendarTab();
        const label = new Date(`${cmd.iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
        return { message: `Listo: marqué el ${label} como «${tag.name}».`, undo: () => {
          if (prev) calendarState.days[cmd.iso] = prev; else delete calendarState.days[cmd.iso];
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
        return { message: `Listo: la meta «${goal.name}» quedó en ${eur(cmd.amount)}.`, undo: () => replaceGoal(prev) };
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
        return { message: `Listo: ${verb} «${debt.name}» en ${eur(debt.remainingAmount)} pendientes.`, undo: () => replaceDebt(prev) };
      }
      default:
        return { message: 'No te entendí. Probá por ejemplo: «agregá Comida 300» (Presupuesto), «creá meta Viaje 2000» (Ahorro), «agregá Tarjeta 500 cuota 50» (Deudas), «marcá mañana vacaciones» (Calendario) o «cuánto tengo libre».' };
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
      return { message: `En ${data.monthLabel} tenés ${eur(data.free)} libres (ingreso ${eur(data.netIncome)} − presupuesto ${eur(data.budgeted)}).` };
    }
    if (query === 'patrimonio') {
      const net = Math.round((saved - debtTotal) * 100) / 100;
      return { message: `Tu patrimonio neto es ${typeof formatSignedEuro === 'function' ? formatSignedEuro(net) : eur(net)} (ahorro ${eur(saved)} − deudas ${eur(debtTotal)}).` };
    }
    if (query === 'deudas') return { message: debtTotal > 0.005 ? `Debés ${eur(debtTotal)} en total.` : 'No tenés deudas pendientes cargadas. 🎉' };
    if (query === 'ahorro') return { message: `Tenés ${eur(saved)} ahorrados en tus metas.` };
    if (query === 'falta_meta') {
      const found = resolveByName(savingsGoals, cmd.name);
      if (found.ambiguous) return { message: ambiguousMsg('metas', cmd.name, found.candidates) };
      const g = found.item;
      if (!g) return { message: notFoundMsg('la meta', cmd.name, found.candidates) };
      const falta = Math.max(0, (Number(g.targetAmount) || 0) - (Number(g.currentAmount) || 0));
      return { message: falta <= 0.005 ? `«${g.name}» ya está completa: ${eur(g.currentAmount)} de ${eur(g.targetAmount)}. 🎉`
        : `Para «${g.name}» te faltan ${eur(falta)} (llevás ${eur(g.currentAmount)} de ${eur(g.targetAmount)}).` };
    }
    if (query === 'mayor') {
      const top = data?.slices?.[0];
      if (!top) return { message: 'No tenés categorías con importe este mes.' };
      return { message: `Tu categoría mayor es «${top.name}»: ${eur(top.amount)} (${top.pct} % del presupuesto).` };
    }
    if (query === 'resumen') {
      if (!data) return { message: 'No pude armar el resumen ahora.' };
      const top = data.slices?.[0];
      return { message: `Resumen de ${data.monthLabel}: ingreso ${eur(data.netIncome)}, presupuesto ${eur(data.budgeted)}, libre ${eur(data.free)}${top ? `, mayor categoría «${top.name}» ${eur(top.amount)}` : ''}, ahorro ${eur(saved)}, deudas ${eur(debtTotal)}.` };
    }
    if (query === 'vacaciones') {
      const ids = new Set((calendarState?.tags || []).filter(t => t && (t.id === 'tag_vacation' || /vacac/i.test(String(t.name || '')))).map(t => t.id));
      const today = new Date(); const todayIso = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
      const next = Object.entries(calendarState?.days || {}).filter(([iso, day]) => iso >= todayIso && Array.isArray(day?.tagIds) && day.tagIds.some(id => ids.has(id))).sort()[0];
      if (!next) return { message: 'No tenés vacaciones marcadas. Probá: «marcá el 30 como Vacaciones».' };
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
      query: ['libre','patrimonio','cobro','deudas','ahorro','mayor','resumen','vacaciones','falta_meta'].includes(a.query) ? a.query : undefined,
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
          { role: 'system', content: `Convertí la orden en español a JSON {"actions":[...]} usando solo estos tipos: ${ALLOWED_AI_TYPES.join(', ')}. Campos: name, amount, cuota, delta, category, tag, iso (YYYY-MM-DD), query (libre|patrimonio|cobro|deudas|ahorro|mayor|resumen|vacaciones|falta_meta). Hoy es ${today}. Nombres existentes: ${JSON.stringify(names)}. No inventes importes: si falta un dato, devolvé {"actions":[]}. Solo JSON.` },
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
      if ((debts || []).some(d => (Number(d.remainingAmount) || 0) > 0.005)) bySection.deudas = '¿Cuánto debo?';
      if (data?.slices?.length > 1) bySection.presupuesto = '¿Qué categoría es mayor?';
      bySection.calendario = '¿Cuándo son las vacaciones?';
      if (data && data.free < 0) bySection.presupuesto = 'Resumen del mes';
    } catch (_) {}
    const out = [bySection.presupuesto, bySection.ahorro, bySection.deudas, bySection.calendario].filter(Boolean);
    return [...new Set(out.length ? out : ['¿Cuánto tengo libre?', '¿Cuándo cobro?'])].slice(0, 4);
  }

  /* ---------- Panel ---------- */
  const EXAMPLES = ['Agregá Comida 300', 'Cambiá Alquiler a 700', 'Creá meta Viaje 2000', 'Sumá 100 a Viaje',
    'Agregá Tarjeta 500 cuota 50', 'Pagá 100 de Tarjeta', 'Marcá mañana vacaciones', '¿Cuánto tengo libre?'];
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
          <strong>✨ Asistente</strong> <small style="color:var(--text-muted);font-weight:400">v122</small>
          <button type="button" class="btn btn-ghost" id="v117-close">Cerrar</button>
        </div>
        <div id="v117-log" style="overflow-y:auto;padding:.8rem .9rem;display:grid;gap:.55rem;font-size:.92rem">
          <p style="margin:0;color:var(--text-muted)">Decime qué agregar, modificar o eliminar y lo hago; podés pedir varias cosas separadas por «y». Antes de borrar te pido confirmación.</p>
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
          let r; try { r = execute(c.cmd); } catch (_) { addMsg('Algo falló; no toqué nada.'); return; }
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
        try { result = execute(cmds[i]); }
        catch (_) { messages.push('Algo falló en una de las órdenes; sigo con el resto.'); step(i + 1); return; }
        if (result?.choices && result.choices.length) {
          if (messages.length) { addMsg(messages.join('\n')); messages.length = 0; }
          addMsg(result.message);
          addActions(result.choices.map(c => ({ label: c.label, onClick: () => {
            let r; try { r = execute(c.cmd); } catch (_) { messages.push('Algo falló; no toqué nada.'); step(i + 1); return; }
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
      const ctx = { categories: financeState?.categories || [], goals: savingsGoals || [], debts: debts || [] };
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
