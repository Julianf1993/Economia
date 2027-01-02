'use strict';
/* v315: vista previa del hogar + campos dudosos de nómina.
   Funciones puras: no leen ni escriben estado, no sincronizan nada.
   La vista previa se arma con los mismos totales que publica
   buildHouseholdSummary() para «Solo total», así lo que el titular
   ve acá es lo que le llega a la otra cuenta en ese nivel. En
   «Detalle completo» no se copia el detalle en la vista previa: se
   describe, porque el detalle ya es visible en cada pestaña. */

const PAYSLIP_UNCERTAIN_FIELD_LABELS = {
  periodLabel: 'Período',
  grossSalary: 'Bruto',
  netSalary: 'Neto',
  irpfRateApplied: '% IRPF',
  irpfWithheldAmount: 'IRPF retenido',
  socialSecurityAmount: 'Seg. Social',
  salarioBase: 'Salario base',
  complementos: 'Complementos',
  incentivos: 'Incentivos',
  totalNocturnidad: 'Nocturnidad',
  totalFestivos: 'Festivos',
  baseCotizacion: 'Base de cotización',
  baremoGeneral: 'Baremo'
};

function normalizeUncertainFields(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const key = String(item || '').trim();
    if (!Object.prototype.hasOwnProperty.call(PAYSLIP_UNCERTAIN_FIELD_LABELS, key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= 13) break;
  }
  return out;
}

/* Entradas dudosas con su importe ya extraído, para resaltar en la
   confirmación antes de guardar. Sin campos dudosos devuelve []. */
function uncertainPayslipEntries(candidate) {
  const fields = normalizeUncertainFields(candidate && candidate.uncertainFields);
  if (!fields.length) return [];
  const record = (candidate && candidate.record) || {};
  const breakdown = (candidate && candidate.breakdown) || {};
  return fields.map(field => {
    const raw = field in record ? record[field] : breakdown[field];
    return {
      field,
      label: PAYSLIP_UNCERTAIN_FIELD_LABELS[field],
      value: field === 'periodLabel' ? String(raw || '') : (Number(raw) || 0),
      isPercent: field === 'irpfRateApplied',
      isText: field === 'periodLabel'
    };
  });
}

function householdPreviewSummaryRows(tabKey, data, fmtEuro) {
  const eur = typeof fmtEuro === 'function' ? fmtEuro : (n => `${Number(n) || 0} €`);
  if (!data || typeof data !== 'object') return [];
  if (tabKey === 'salary') {
    return [['Total neto a ingresar', eur(data.net || 0)]];
  }
  if (tabKey === 'budget') {
    const months = Array.isArray(data.months) ? data.months : [];
    return months.map(m => [String(m.label || 'Mes'), eur(m.total || 0)]);
  }
  if (tabKey === 'payslips') {
    return [
      ['Nóminas guardadas', String(data.count || 0)],
      ['Última nómina', String(data.lastPeriod || '—')],
      ['Neto de la última', eur(data.lastNet || 0)]
    ];
  }
  if (tabKey === 'debts') {
    return [
      ['Deudas activas', String(data.count || 0)],
      ['Total pendiente', eur(data.totalRemaining || 0)],
      ['Cuota mensual total', eur(data.totalMonthly || 0)]
    ];
  }
  if (tabKey === 'savings') {
    const pct = data.totalTarget > 0
      ? Math.min(100, Math.round((data.totalSaved / data.totalTarget) * 100)) : 0;
    return [
      ['Metas de ahorro', String(data.count || 0)],
      ['Total ahorrado', eur(data.totalSaved || 0)],
      ['Objetivo total', eur(data.totalTarget || 0)],
      ['Progreso', `${pct} %`]
    ];
  }
  if (tabKey === 'calendar') {
    const tagRows = Array.isArray(data.tagCounts)
      ? data.tagCounts.map(t => [String((t && t.name) || 'Etiqueta'), Number(t && t.count) || 0])
      : [];
    const rows = tagRows
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => [name, `${count} día${count === 1 ? '' : 's'}`]);
    return [['Días marcados', String(data.markedDays || 0)], ...rows];
  }
  if (tabKey === 'supermarkets') {
    return [
      ['Tickets guardados', String(data.ticketCount || 0)],
      ['Gasto del último mes', eur(data.monthTotal || 0)],
      ['Último ticket', String(data.lastDate || '—')]
    ];
  }
  return [];
}

/* HTML de la vista previa por pestaña según niveles. Solo lectura:
   sin inputs ni botones de edición. escFn/fmtEuro se inyectan para
   poder probarlo en Node sin el resto de la app. */
function renderHouseholdPreviewHtml(levels, summary, tabs, escFn, fmtEuro) {
  const escHtml = typeof escFn === 'function' ? escFn : (s => String(s == null ? '' : s));
  const lv = levels && typeof levels === 'object' ? levels : {};
  const sum = summary && typeof summary === 'object' ? summary : {};
  const list = Array.isArray(tabs) ? tabs : [];
  const levelLabel = level => level === 'detail'
    ? 'Detalle completo' : (level === 'summary' ? 'Solo total' : 'No compartir');
  const cards = list.map(tab => {
    const level = ['none', 'summary', 'detail'].includes(lv[tab.key]) ? lv[tab.key] : 'none';
    let body = '';
    if (level === 'none') {
      body = '<p class="hh-preview-note">No ve nada de esta pestaña. En su app, esa pestaña muestra sus datos propios.</p>';
    } else if (level === 'detail') {
      body = '<p class="hh-preview-note">Ve el detalle completo de esta pestaña, igual que vos, y puede editarlo solo si su rol es editor.</p>';
    } else {
      const rows = householdPreviewSummaryRows(tab.key, sum[tab.key], fmtEuro);
      body = rows.length
        ? `<div class="hh-preview-rows">${rows.map(([label, value]) => `
            <div class="hh-preview-row"><span>${escHtml(label)}</span><strong>${escHtml(value)}</strong></div>`).join('')}</div>
           <p class="hh-preview-note">Solo le llegan estos totales. El detalle nunca sale de tu cuenta.</p>`
        : '<p class="hh-preview-note">Solo le llega el total de esta pestaña, sin el detalle.</p>';
    }
    return `
      <div class="hh-preview-card" data-preview-tab="${escHtml(tab.key)}" data-preview-level="${level}">
        <div class="hh-preview-head"><span>${escHtml(tab.label)}</span><span class="hh-preview-level">${levelLabel(level)}</span></div>
        ${body}
      </div>`;
  }).join('');
  return `
    <div class="hh-preview" role="region" aria-label="Vista previa de lo que ve la otra persona">
      <p class="hh-preview-intro">Así lo ve la otra persona con los niveles elegidos arriba, antes de guardar. Es solo una vista previa: no cambia permisos ni datos.</p>
      ${cards}
    </div>`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PAYSLIP_UNCERTAIN_FIELD_LABELS,
    normalizeUncertainFields,
    uncertainPayslipEntries,
    householdPreviewSummaryRows,
    renderHouseholdPreviewHtml
  };
}
