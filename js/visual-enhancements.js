/* Economy visual enhancements. Safe DOM-only presentation layer. */
(() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  let scheduled = false;
  function decorate() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      document.querySelectorAll('.home-donut-wrap').forEach(wrap => {
        if (wrap.dataset.visualBound) return;
        wrap.dataset.visualBound='1';
        const select = ev => {
          const seg = ev.target.closest('[data-donut-idx]');
          if (!seg) return;
          const idx = Number(seg.dataset.donutIdx);
          const slices = typeof computeHomeSummaryData === 'function' ? computeHomeSummaryData().slices : [];
          const slice = slices?.[idx];
          if (slice) {
            wrap.style.setProperty('--donut-active-color',slice.color);
            const kicker = $('#home-donut-center-kicker', wrap);
            const value = $('#home-donut-center-value', wrap);
            const pct = $('#home-donut-center-pct', wrap);
            if (kicker) kicker.textContent = slice.name;
            if (value) value.textContent = formatEuro(slice.amount);
            if (pct) pct.textContent = formatPercent(slice.pct) + '% del total';
          }
          wrap.classList.add('has-selection');
        };
        wrap.addEventListener('click',select);
        wrap.addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key===' '){select(ev);}});
      });
      document.querySelectorAll('.card, .debt-card, .payslip-card, .home-card').forEach(el=>el.classList.add('visual-lift'));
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
