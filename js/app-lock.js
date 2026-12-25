/* Local device lock. WebAuthn verifies the platform authenticator; PIN and policy stay on this device. */
(function () {
  'use strict';
  const KEY = 'finanzas_local_app_lock_v1';
  const RECENT_UNLOCK_RELOAD_KEY = 'finanzas_local_unlock_reload_once_v1';
  const RECENT_UNLOCK_RELOAD_TTL_MS = 8000;
  const GOOGLE_RECOVERY_KEY = 'finanzas_local_lock_google_recovery_v1';
  const state = { cfg: null, locked: false, hiddenAt: 0, lastUnlockAt: 0, busy: false, attempts: 0, until: 0, autoAttempted: false, gestureAttempted: false, appReady: false, pendingUnlock: false, fadeTimer: null, unlockFallbackTimer: null, unlockFallbackExpired: false };
  const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const unb64 = s => Uint8Array.from(atob(String(s).replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
  const random = n => { const a=new Uint8Array(n); crypto.getRandomValues(a); return a; };
  const read = () => { try { const x=JSON.parse(localStorage.getItem(KEY)||'null'); return x&&x.enabled&&x.credentialId&&x.publicKey&&x.pinHash&&x.pinSalt?x:null; } catch (_) { return null; } };
  const write = x => { state.cfg=x; try { localStorage.setItem(KEY,JSON.stringify(x)); } catch (_) { throw new Error('No se pudo guardar el bloqueo en este dispositivo.'); } };
  const rpId = location.hostname;
  const supported = () => window.isSecureContext && !!navigator.credentials && !!window.PublicKeyCredential && !!crypto.subtle;
  function derToRaw(sig) {
    const a=new Uint8Array(sig); if(a[0]!==0x30) return a;
    let p=2; if(a[1]&0x80) p=2+(a[1]&0x7f);
    if(a[p++]!==0x02) throw new Error('Firma biométrica no válida');
    let rl=a[p++], r=a.slice(p,p+rl); p+=rl;
    if(a[p++]!==0x02) throw new Error('Firma biométrica no válida');
    let sl=a[p++], s=a.slice(p,p+sl);
    while(r.length>32&&r[0]===0) r=r.slice(1);
    while(s.length>32&&s[0]===0) s=s.slice(1);
    const out=new Uint8Array(64); out.set(r.slice(-32),32-r.slice(-32).length); out.set(s.slice(-32),64-s.slice(-32).length); return out;
  }
  async function digest(data) { return new Uint8Array(await crypto.subtle.digest('SHA-256',data)); }
  async function createCredential() {
    if(!supported()) throw new Error('Este navegador necesita HTTPS y WebAuthn para usar el bloqueo biométrico.');
    const challenge=random(32), userId=random(16);
    const cred=await navigator.credentials.create({publicKey:{
      challenge, rp:{name:'Finanzas Personales',id:rpId},
      user:{id:userId,name:'usuario-local',displayName:'Usuario de este dispositivo'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'discouraged'},
      timeout:60000,attestation:'none'
    }});
    if(!cred || !cred.response.getPublicKey) throw new Error('El navegador no permite obtener la clave pública del autenticador.');
    const pk=cred.response.getPublicKey(), alg=cred.response.getPublicKeyAlgorithm();
    if(!pk || ![-7,-257].includes(alg)) throw new Error('El autenticador no ofrece un algoritmo compatible.');
    return {credentialId:b64(cred.rawId),publicKey:b64(pk),algorithm:alg};
  }
  async function verifyBiometric() {
    const c=state.cfg; if(!c) return false;
    const challenge=random(32);
    const assertion=await navigator.credentials.get({publicKey:{
      challenge, rpId, allowCredentials:[{type:'public-key',id:unb64(c.credentialId)}],
      userVerification:'required',timeout:60000
    }});
    if(!assertion) return false;
    const clientBytes=new Uint8Array(assertion.response.clientDataJSON);
    const client=JSON.parse(new TextDecoder().decode(clientBytes));
    if(client.type!=='webauthn.get'||client.origin!==location.origin||client.crossOrigin===true||b64(unb64(client.challenge))!==b64(challenge)) throw new Error('No se pudo validar la respuesta del autenticador.');
    const authData=new Uint8Array(assertion.response.authenticatorData);
    const rpHash=await digest(new TextEncoder().encode(rpId));
    for(let i=0;i<32;i++) if(authData[i]!==rpHash[i]) throw new Error('El autenticador pertenece a otro sitio.');
    if(!(authData[32]&0x01)||!(authData[32]&0x04)) throw new Error('El dispositivo no confirmó la verificación biométrica.');
    const signed=new Uint8Array(authData.length+32), clientHash=await digest(clientBytes);
    signed.set(authData); signed.set(clientHash,authData.length);
    const key=await crypto.subtle.importKey('spki',unb64(c.publicKey),c.algorithm===-7?{name:'ECDSA',namedCurve:'P-256'}:{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
    const sig= c.algorithm===-7 ? derToRaw(assertion.response.signature) : assertion.response.signature;
    return crypto.subtle.verify(c.algorithm===-7?{name:'ECDSA',hash:'SHA-256'}:{name:'RSASSA-PKCS1-v1_5'},key,sig,signed);
  }
  async function hashPin(pin,salt,iterations) {
    const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    return b64(await crypto.subtle.deriveBits({name:'PBKDF2',salt:unb64(salt),iterations,hash:'SHA-256'},base,256));
  }
  async function makePin(pin) { const salt=b64(random(16)), iterations=310000; return {pinSalt:salt,pinHash:await hashPin(pin,salt,iterations),pinIterations:iterations}; }
  function ensureScreen() {
    let el=document.getElementById('app-lock-screen'); if(el) return el;
    el=document.createElement('section'); el.id='app-lock-screen'; el.className='app-lock-screen hidden';
    el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-label','Aplicación bloqueada');
    el.innerHTML='<div class="app-lock-card"><div class="app-lock-mark" aria-hidden="true">⌑</div><h1>Finanzas Personales</h1><p class="app-lock-subtitle">Aplicación bloqueada</p><p id="app-lock-message" aria-live="polite">Verificá tu identidad para continuar.</p><button type="button" class="btn btn-primary btn-block" id="app-lock-biometric">Desbloquear con huella</button><button type="button" class="btn btn-ghost btn-block" id="app-lock-pin-toggle">Usar PIN</button><div id="app-lock-pin-area" class="hidden"><label for="app-lock-pin">PIN de 4 dígitos</label><input id="app-lock-pin" class="input" type="password" inputmode="numeric" autocomplete="one-time-code" maxlength="4" pattern="[0-9]{4}"><button type="button" class="btn btn-primary btn-block" id="app-lock-pin-submit">Desbloquear</button></div><button type="button" class="btn btn-ghost btn-block" id="app-lock-google">Recuperar acceso con Google</button></div>';
    document.body.appendChild(el);
    el.querySelector('#app-lock-biometric').onclick=()=>unlockBio(false, 'button');
    el.addEventListener('pointerdown', e => {
      if (!state.locked || state.gestureAttempted || e.target.closest('#app-lock-pin-toggle, #app-lock-pin-submit, #app-lock-google, #app-lock-pin')) return;
      state.gestureAttempted = true;
      unlockBio(false, 'first-screen-tap');
    }, { capture: true });
    el.querySelector('#app-lock-pin-toggle').onclick=()=>{el.querySelector('#app-lock-pin-area').classList.remove('hidden');el.querySelector('#app-lock-pin').focus();};
    el.querySelector('#app-lock-pin-submit').onclick=unlockPin; el.querySelector('#app-lock-pin').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();unlockPin();}});
    el.querySelector('#app-lock-google').onclick=async()=>{ if(typeof handleGoogleSignIn==='function'){state.recoveryRequested=true;try{sessionStorage.setItem(GOOGLE_RECOVERY_KEY,String(Date.now()));}catch(_){}await handleGoogleSignIn();}else message('La recuperación con Google no está disponible en este momento.'); };
    return el;
  }
  function message(s) { const n=document.getElementById('app-lock-message'); if(n)n.textContent=s; }
  function show() {
    const el=ensureScreen();
    const wasLocked=state.locked;
    state.locked=true;
    state.pendingUnlock=false;
    state.unlockFallbackExpired = false;
    if (state.unlockFallbackTimer) { clearTimeout(state.unlockFallbackTimer); state.unlockFallbackTimer = null; }
    document.body.classList.add('app-lock-active');
    if (state.fadeTimer) { clearTimeout(state.fadeTimer); state.fadeTimer = null; }
    el.classList.remove('hidden', 'is-leaving');
    message('Verificá tu identidad para continuar.');
    if(!wasLocked) { state.autoAttempted=false; state.gestureAttempted=false; }
    // Script-initiated WebAuthn may be rejected without transient user activation.
    if(!document.hidden && !state.autoAttempted){
      state.autoAttempted=true;
      requestAnimationFrame(()=>{ if(state.locked) unlockBio(true, 'automatic-load-or-resume'); });
    }
  }
  function revealAfterAuthenticatedUnlock() {
    if (!state.pendingUnlock || !state.locked) return;
    if (state.unlockFallbackTimer) { clearTimeout(state.unlockFallbackTimer); state.unlockFallbackTimer = null; }
    state.pendingUnlock = false;
    state.locked = false;
    // Authentication is authoritative: reveal the app even if rendering or sync failed.
    try { document.body.classList.remove('app-lock-active'); } catch (_) {}
    try { window.dispatchEvent(new Event('app:unlock-start')); } catch (_) {}
    const el = document.getElementById('app-lock-screen');
    if (!el) return;
    try {
      el.classList.add('is-leaving');
      if (state.fadeTimer) clearTimeout(state.fadeTimer);
      state.fadeTimer = setTimeout(() => {
        state.fadeTimer = null;
        try {
          if (!state.locked) el.classList.add('hidden');
          el.classList.remove('is-leaving');
        } catch (_) {}
      }, 220);
    } catch (_) {
      try { el.classList.add('hidden'); el.classList.remove('is-leaving'); } catch (_) {}
    }
  }
  function completeUnlockTransition() {
    if (!state.pendingUnlock || (!state.appReady && !state.unlockFallbackExpired) || !state.locked) return;
    revealAfterAuthenticatedUnlock();
  }
  function hide() {
    if (!state.locked) return;
    state.pendingUnlock = true;
    state.unlockFallbackExpired = false;
    // Never hold a successfully authenticated user behind a stalled sync/render.
    if (state.unlockFallbackTimer) clearTimeout(state.unlockFallbackTimer);
    state.unlockFallbackTimer = setTimeout(() => {
      state.unlockFallbackTimer = null;
      state.unlockFallbackExpired = true;
      // Do not route the deadline through appReady: successful authentication
      // must always release the lock, even if app rendering/sync threw.
      revealAfterAuthenticatedUnlock();
    }, 2000);
    completeUnlockTransition();
  }
  function markAppReady() {
    state.appReady = true;
    completeUnlockTransition();
  }
  const UNLOCK_VISIBILITY_GRACE_MS = 3500;
  function rememberUnlockForPossibleReload() {
    try { sessionStorage.setItem(RECENT_UNLOCK_RELOAD_KEY, String(Date.now())); } catch (_) {}
  }
  function consumeRecentUnlockReload() {
    try {
      const raw = sessionStorage.getItem(RECENT_UNLOCK_RELOAD_KEY);
      sessionStorage.removeItem(RECENT_UNLOCK_RELOAD_KEY);
      const stamp = Number(raw);
      return Number.isFinite(stamp) && stamp > 0 && Date.now() >= stamp && Date.now() - stamp <= RECENT_UNLOCK_RELOAD_TTL_MS;
    } catch (_) { return false; }
  }
  function inUnlockGrace() { return !!state.lastUnlockAt && Date.now() - state.lastUnlockAt < UNLOCK_VISIBILITY_GRACE_MS; }
  function lockNow() { if(state.cfg?.enabled) show(); }
  function persistThrottle() { if(!state.cfg)return; state.cfg.pinAttempts=state.attempts; state.cfg.pinBlockedUntil=state.until; try{localStorage.setItem(KEY,JSON.stringify(state.cfg));}catch(_){} }
  function clearLockConfig() { try{localStorage.removeItem(KEY);}catch(_){} state.cfg=null; state.attempts=0; state.until=0; hide(); }
  function onGoogleAuthenticated() { let persisted=false; try{const t=Number(sessionStorage.getItem(GOOGLE_RECOVERY_KEY)); persisted=Number.isFinite(t)&&t>0&&Date.now()-t<10*60*1000; sessionStorage.removeItem(GOOGLE_RECOVERY_KEY);}catch(_){} if(!state.recoveryRequested&&!persisted)return; state.recoveryRequested=false; clearLockConfig(); showToast('Acceso recuperado con Google. El bloqueo local se ha desactivado; podés configurarlo de nuevo.'); }
  async function unlockBio(silent=false, trigger='manual') {
    if(state.busy||!state.cfg)return; state.busy=true;
    const btn=document.getElementById('app-lock-biometric'); if(btn)btn.disabled=true;
    try { if(await verifyBiometric()) { try{sessionStorage.removeItem(GOOGLE_RECOVERY_KEY);}catch(_){} state.attempts=0; state.until=0; state.lastUnlockAt=Date.now(); rememberUnlockForPossibleReload(); state.hiddenAt=0; hide(); } else message('No se pudo validar la huella. Probá con el PIN.'); }
    catch(e) {
      console.warn('[app-lock] WebAuthn get failed', { trigger, name: e?.name || 'UnknownError', message: e?.message || String(e), constraint: e?.constraint || null, time: new Date().toISOString() }, e);
      if(e.name!=='NotAllowedError'&&e.name!=='AbortError') { if(!silent) message(e.message||'Huella no disponible. Probá con el PIN.'); } else if(!silent) message('Huella cancelada. Podés usar el PIN.');
    }
    finally { state.busy=false; if(btn)btn.disabled=false; }
  }
  async function unlockPin() {
    if(state.pinBusy||!state.cfg)return;
    const now=Date.now(); if(now<state.until){message('Esperá '+Math.ceil((state.until-now)/1000)+' segundos para volver a intentar.');return;}
    const input=document.getElementById('app-lock-pin'), pin=String(input?.value||'');
    if(!/^\d{4}$/.test(pin)){message('Ingresá un PIN de 4 dígitos.');return;}
    state.pinBusy=true;
    try {
      const actual=await hashPin(pin,state.cfg.pinSalt,state.cfg.pinIterations);
      if(actual===state.cfg.pinHash){try{sessionStorage.removeItem(GOOGLE_RECOVERY_KEY);}catch(_){} state.attempts=0;state.until=0;state.lastUnlockAt=Date.now();rememberUnlockForPossibleReload();state.hiddenAt=0;persistThrottle();hide();}
      else { state.attempts++; const delay=state.attempts<3?0:Math.min(300000,15000*Math.pow(2,state.attempts-3)); state.until=Date.now()+delay; persistThrottle(); message(delay?'PIN incorrecto. Esperá '+Math.ceil(delay/1000)+' segundos.':'PIN incorrecto. Volvé a intentarlo.'); }
    } catch(_) { message('No se pudo comprobar el PIN.'); }
    finally { state.pinBusy=false; if(input)input.value=''; }
  }
  async function enableFromSettings() {
    if(state.busy)return; state.busy=true;
    try {
      const pin=prompt('Creá un PIN de respaldo de 4 dígitos. No lo compartas.');
      if(pin===null)return;
      if(!/^\d{4}$/.test(pin))throw new Error('El PIN debe tener exactamente 4 dígitos.');
      const pin2=prompt('Repetí el PIN de 4 dígitos.');
      if(pin2!==pin)throw new Error('Los PIN no coinciden.');
      const credential=await createCredential(), pinData=await makePin(pin);
      write({...credential,...pinData,enabled:true,timeoutSec:0,createdAt:Date.now()});
      showToast('Bloqueo con huella activado en este dispositivo.');
      renderSettingsControl();
    } catch(e) { if(e.name!=='NotAllowedError'&&e.name!=='AbortError') alert(e.message||'No se pudo activar el bloqueo.'); }
    finally { state.busy=false; }
  }
  async function disableFromSettings() {
    if(!state.cfg)return;
    let authorized=false;
    try { authorized=await verifyBiometric(); } catch(e) { if(e.name!=='NotAllowedError'&&e.name!=='AbortError') message(e.message); }
    if(!authorized){const pin=prompt('Confirmá tu PIN de respaldo para desactivar el bloqueo.');if(pin===null)return;const actual=await hashPin(pin,state.cfg.pinSalt,state.cfg.pinIterations);if(actual!==state.cfg.pinHash){alert('PIN incorrecto. El bloqueo sigue activo.');return;}}
    clearLockConfig(); renderSettingsControl(); showToast('Bloqueo desactivado.');
  }
  function renderSettingsControl() {
    const host=document.getElementById('app-lock-settings'); if(!host)return;
    const enabled=!!state.cfg;
    host.innerHTML='<div class="field-label">Bloqueo con huella</div><div class="tab-pref-row"><div style="min-width:0"><div style="font-size:.84rem;font-weight:700">Bloqueo con huella</div><div style="font-size:.73rem;color:var(--text-muted)">Protección local de este dispositivo; no se sincroniza.</div></div><button type="button" class="switch-toggle '+(enabled?'on':'')+'" id="app-lock-toggle" aria-pressed="'+(enabled?'true':'false')+'"></button></div>'+(enabled?'<div style="font-size:.78rem;color:var(--text-muted)">Bloqueo al abrir y al volver de segundo plano.</div><div class="pill-row"><button type="button" class="choice-pill '+(state.cfg.timeoutSec===0?'selected':'')+'" data-lock-time="0">Inmediato</button><button type="button" class="choice-pill '+(state.cfg.timeoutSec===60?'selected':'')+'" data-lock-time="60">1 minuto</button><button type="button" class="choice-pill '+(state.cfg.timeoutSec===300?'selected':'')+'" data-lock-time="300">5 minutos</button></div><button type="button" class="btn btn-ghost btn-block" id="app-lock-disable">Desactivar bloqueo</button>':'');
    host.querySelector('#app-lock-toggle')?.addEventListener('click',()=>enabled?disableFromSettings():enableFromSettings());
    host.querySelector('#app-lock-disable')?.addEventListener('click',disableFromSettings);
    host.querySelectorAll('[data-lock-time]').forEach(b=>b.onclick=()=>{state.cfg.timeoutSec=Number(b.dataset.lockTime);write(state.cfg);renderSettingsControl();});
  }
  window.AppLocalLock={lock:lockNow,isLocked:()=>state.locked,isRecentlyUnlocked:()=>!!state.lastUnlockAt&&Date.now()-state.lastUnlockAt<RECENT_UNLOCK_RELOAD_TTL_MS,onGoogleAuthenticated,appReady:markAppReady};
  document.addEventListener('DOMContentLoaded',()=>{
    state.cfg=read(); try{const t=Number(sessionStorage.getItem(GOOGLE_RECOVERY_KEY)); if(Number.isFinite(t)&&t>0&&Date.now()-t<10*60*1000) state.recoveryRequested=true; else sessionStorage.removeItem(GOOGLE_RECOVERY_KEY);}catch(_){}
    const recentUnlockReload = consumeRecentUnlockReload();
    if(state.cfg){
      state.attempts=Number(state.cfg.pinAttempts)||0;state.until=Number(state.cfg.pinBlockedUntil)||0;
      if (window.PublicKeyCredential?.isConditionalMediationAvailable) {
        window.PublicKeyCredential.isConditionalMediationAvailable().then(available => console.info('[app-lock] conditional mediation available:', available, available ? '(not used: credential is non-discoverable; residentKey=discouraged)' : '(not supported)')).catch(err => console.warn('[app-lock] conditional mediation capability check failed', err));
      } else console.info('[app-lock] conditional mediation not applicable: capability API unavailable');
      if (recentUnlockReload) { state.lastUnlockAt=Date.now(); state.hiddenAt=0; }
      else lockNow();
    }
    document.addEventListener('visibilitychange',()=>{
      if(!state.cfg || state.busy) return;
      /* v183: la ventana de Google tapa la página; al volver no es
         "salió de la app". Sin esto la huella caía encima del ingreso
         recién hecho y parecía que Google no había entrado. */
      try {
        const flowAt = Number(sessionStorage.getItem('finanzas_google_auth_flow_v1')) || 0;
        if (window.__googleAuthInFlight || (flowAt && Date.now() - flowAt < 3 * 60 * 1000)) {
          state.hiddenAt = 0;
          return;
        }
      } catch (_) {}
      // Android may briefly hide the page while the platform biometric sheet is shown.
      // Do not count that interruption as leaving the app or reset this lock episode.
      if(inUnlockGrace()){state.hiddenAt=0;return;}
      if(document.hidden){
        // A genuine app switch/exit must invalidate the one-shot reload bypass.
        // The SW update path sets this flag immediately before its intentional reload.
        if(!window.__appSwUpdateReloading){try{sessionStorage.removeItem(RECENT_UNLOCK_RELOAD_KEY);}catch(_){}}
        if(!state.hiddenAt)state.hiddenAt=Date.now();
      }
      else if(state.hiddenAt){
        const elapsed=(Date.now()-state.hiddenAt)/1000;
        state.hiddenAt=0;
        if(elapsed>=Number(state.cfg.timeoutSec||0)){
          state.autoAttempted=false;
          state.gestureAttempted=false;
          lockNow();
        }
      }
    });
    window.addEventListener('pagehide',()=>{
      // Do not let a stale unlock marker survive a real close/navigation.
      // Keep it only when app.js is deliberately reloading for an SW update.
      if(!window.__appSwUpdateReloading){try{sessionStorage.removeItem(RECENT_UNLOCK_RELOAD_KEY);}catch(_){}}
      if(!state.cfg || state.busy || inUnlockGrace()) return;
      // Defer the lock decision until the page becomes visible again, so the
      // configured timeout (including 1 and 5 minutes) is respected.
      if(!state.hiddenAt)state.hiddenAt=Date.now();
    });

    document.addEventListener('click',e=>{if(e.target.closest('#app-lock-settings'))return;});
    renderSettingsControl();
  });
  // Settings sheet redraws replace the host node; repopulate whenever it appears.
  let lastSettingsHost=null;
  new MutationObserver(()=>{const host=document.getElementById('app-lock-settings');if(host&&host!==lastSettingsHost){lastSettingsHost=host;renderSettingsControl();}else if(!host)lastSettingsHost=null;}).observe(document.documentElement,{childList:true,subtree:true});
})();