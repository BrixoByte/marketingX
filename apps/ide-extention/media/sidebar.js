"use strict";(()=>{var p=["unknown","tracked","never","paused"];function d(e){return typeof e=="object"&&e!==null}function u(e){return d(e)?typeof e.connected=="boolean"&&(e.email===null||typeof e.email=="string")&&(e.project===null||typeof e.project=="string")&&p.includes(e.permission)&&typeof e.paused=="boolean"&&typeof e.queuePending=="number"&&typeof e.filesActive=="number"&&Array.isArray(e.recentMoments):!1}function c(e){return!d(e)||e.type!=="state"||!u(e.snapshot)?null:{type:"state",snapshot:e.snapshot}}var m=acquireVsCodeApi(),o=null,a=document.getElementById("root");function s(e){m.postMessage(e)}function i(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function g(e){return new Date(e).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}var y='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',v='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>';function x(){if(!o){a.innerHTML=`
      <div class="mx-header"><span class="mx-name">marketingX</span></div>
      <div class="mx-card"><div class="mx-skel" style="width:70%"></div><div class="mx-skel" style="width:45%"></div></div>
      <div class="mx-stats"><div class="mx-tile"><div class="mx-skel" style="width:30%;height:20px"></div></div><div class="mx-tile"><div class="mx-skel" style="width:30%;height:20px"></div></div></div>`;return}let e=o,n=e.permission==="tracked"&&!e.paused,t=`
    <div class="mx-header">
      <span class="mx-name">marketingX</span>
      <span class="mx-dot ${e.connected?n?"on":e.paused||e.permission==="paused"?"paused":e.queuePending>10?"warn":"off":"off"}" title="${n?"tracking":"not tracking"}"></span>
    </div>`;if(!e.connected){t+=`
      <button class="mx-btn primary" id="mx-signin">sign in</button>
      <div class="mx-empty">sign in with your email \u2014 we send a sign-in code, no password. nothing is captured while signed out.</div>`,a.innerHTML=t,document.getElementById("mx-signin")?.addEventListener("click",()=>s({type:"requestSignIn"}));return}if(e.permission==="unknown"&&e.project)t+=`
      <div class="mx-card">
        <div class="mx-card-title">setup required</div>
        <div class="mx-empty">choose whether "${i(e.project)}" can be tracked. nothing is captured until you decide.</div>
        <button class="mx-btn primary" id="mx-setup">choose tracking permission</button>
      </div>`;else{let l=e.permission==="tracked"?e.paused?"paused":"tracking":e.permission==="never"?"never tracked":"off";if(t+=`
      <div class="mx-card">
        <div class="mx-trackrow">
          <span class="mx-label">${l}</span>
          <button class="mx-switch" id="mx-toggle" role="switch" aria-checked="${n}" aria-label="toggle tracking" ${e.permission!=="tracked"&&e.permission!=="paused"?"disabled":""}></button>
        </div>
        <div class="mx-project">${i(e.project??"no folder open")}</div>
        ${e.permission==="never"?'<button class="mx-btn ghost" id="mx-enable">enable tracking anyway</button>':""}
      </div>

      <div class="mx-stats">
        <div class="mx-tile"><span class="mx-num">${e.queuePending}</span><span class="mx-cap">queue pending</span></div>
        <div class="mx-tile"><span class="mx-num">${e.filesActive}</span><span class="mx-cap">active files</span></div>
      </div>

      <button class="mx-btn primary" id="mx-open-note">write note</button>
      <button class="mx-btn ghost" id="mx-dashboard">${v}open dashboard</button>`,e.recentMoments.length>0){t+='<div class="mx-card"><div class="mx-card-title">recent moments</div><div class="mx-moments">';for(let r of[...e.recentMoments].reverse().slice(0,5))t+=`<div class="mx-moment"><span class="d"></span>${i(r.type)}<span class="t">${g(r.at)}</span></div>`;t+="</div></div>"}else t+='<div class="mx-empty">no moments yet \u2014 they appear when something significant happens: a commit, a long focused block, a note you write.</div>'}t+=`
    <div class="mx-footer">
      <span class="mx-email">${i(e.email??"")}</span>
      <button class="mx-iconbtn" id="mx-signout" title="sign out" aria-label="sign out">${y}</button>
    </div>`,a.innerHTML=t,h(e)}function h(e){document.getElementById("mx-setup")?.addEventListener("click",()=>s({type:"requestConsent"})),document.getElementById("mx-toggle")?.addEventListener("click",()=>s({type:"togglePause"})),document.getElementById("mx-enable")?.addEventListener("click",()=>s({type:"requestConsent"})),document.getElementById("mx-open-note")?.addEventListener("click",()=>s({type:"requestNote"})),document.getElementById("mx-dashboard")?.addEventListener("click",()=>s({type:"openDashboard"})),document.getElementById("mx-signout")?.addEventListener("click",()=>s({type:"signOut"}))}window.addEventListener("message",e=>{let n=c(e.data);n&&n.type==="state"&&(o=n.snapshot,x())});s({type:"ready"});})();
