/* Economy visual enhancements. Safe DOM-only presentation layer. */
(() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  let scheduled = false;
  function buildTodayCard() {
    const host = $('#tab-resumen');
    if (!host || $('.home-today-card', host)) return;
    if (typeof computeHomeSummaryData !== 'function') return;
    let data;
    try { data = computeHomeSummaryData(); } catch (_) { return; }
    const now = new Date();
    const iso = [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
    const day = calendarState?.days?.[iso] || {};
    const tags = Array.isArray(calendarState?.tags) ? calendarState.tags : [];
    const dayTags = (Array.isArray(day.tagIds) ? day.tagIds : []).map(id => tags.find(t => t.id === id)).filter(Boolean);
    const payday = data.nextPayday || null;
    const dues = Array.isArray(data.upcoming) ? data.upcoming.filter(x => x.isDebt).slice(0,2) : [];
    const mark = dayTags.map(t=>t.name).join(' · ') || (day.note ? day.note : 'Sin marca en calendario');
    const latest = data.latestPayslip;
    const card = document.createElement('article');
    card.className = 'home-today-card';
    card.innerHTML = '<div><div class="home-today-kicker">Hoy · '+esc(now.toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'}))+'</div><h3>Tu día financiero</h3><p>'+esc(mark)+'</p><div class="home-today-meta">'+
      '<span>'+(payday ? 'Cobro · '+esc(payday.dateLabel) : (latest ? 'Último cobro registrado' : 'Cobro sin registrar'))+'</span>'+
      '<span>'+ (dues.length ? esc(dues.length+' vencimiento(s) próximo(s)') : 'Sin vencimientos próximos') +'</span></div></div>'+
      '<div><strong>'+(latest ? esc(formatEuro(latest.amount)) : '—')+'</strong><p>último neto</p></div>';
    const wrap = $('.home-wrap', host) || host;
    wrap.insertBefore(card, wrap.firstChild);
  }
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      buildTodayCard();
      document.querySelectorAll('.home-donut-wrap').forEach(wrap => {
        if (wrap.dataset.visualBound) return;
        wrap.dataset.visualBound='1';
        const select = ev => {
          const seg = ev.target.closest('[data-donut-idx]');
          if (!seg) return;
          const idx = Number(seg.dataset.donutIdx);
          const slices = typeof computeHomeSummaryData === 'function' ? computeHomeSummaryData().slices : [];
          const slice = slices?.[idx];
          if (slice) wrap.style.setProperty('--donut-active-color',slice.color);
          wrap.classList.add('has-selection');
        };
        wrap.addEventListener('click',select);
        wrap.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){select(ev);}});
      });
      document.querySelectorAll('.card, .debt-card, .payslip-card, .home-card').forEach(el=>el.classList.add('visual-lift'));
      document.querySelectorAll('#tab-ahorros [class*="progress"], #tab-ahorros [role="progressbar"]').forEach(track=>{
        if(track.dataset.visualMarkers) return;
        track.dataset.visualMarkers='1';
        const marks=document.createElement('div'); marks.className='visual-progress-markers';
        marks.innerHTML='<span>25%</span><span>50%</span><span>75%</span>';
        track.insertAdjacentElement('afterend',marks);
      });
    });
  }
  const start=()=> {
    const root=$('main.container') || document.body;
    new MutationObserver(decorate).observe(root,{subtree:true,childList:true});
    document.addEventListener('click',ev=>{
      if(ev.target.closest('.tab-btn,[data-tab]')) setTimeout(decorate,80);
    });
    decorate();
  };
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})();
