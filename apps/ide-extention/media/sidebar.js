"use strict";(()=>{var C=["unknown","tracked","never","paused"];function q(e){return typeof e=="object"&&e!==null}function D(e){return q(e)?typeof e.connected=="boolean"&&(e.email===null||typeof e.email=="string")&&(e.project===null||typeof e.project=="string")&&C.includes(e.permission)&&typeof e.paused=="boolean"&&typeof e.queuePending=="number"&&typeof e.filesActive=="number"&&Array.isArray(e.recentMoments):!1}function L(e){return!q(e)||e.type!=="state"||!D(e.snapshot)?null:{type:"state",snapshot:e.snapshot}}var T=acquireVsCodeApi(),s=null,y=new Map,b=new Set,p=new Map,m=!1,f=0,v=!0,h=!0,k=!0,A="mx.snoozed";function I(){try{return JSON.parse(localStorage.getItem(A)??"{}")}catch{return{}}}function B(e){let t=I()[e];return typeof t=="number"&&t>Date.now()}function H(e){let t=I();t[e]=Date.now()+20*36e5,localStorage.setItem(A,JSON.stringify(t))}var _=document.getElementById("root");function o(e){T.postMessage(e)}function d(e){return e.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}function E(e){return new Date(e).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}var $='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',M='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',O='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',P='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',N={build_in_public:"BIP",resource_growth:"resource",community_engagement:"community",education_value:"education",authority_opinion:"opinion"};function w(){if(!s?.inbox)return[];let e=new Map;for(let t of s.inbox.drafts)B(t.id)||(e.get(t.candidate_id)??e.set(t.candidate_id,[]).get(t.candidate_id)).push(t);return[...e.entries()].map(([t,a])=>{let n=a[0];return{candidateId:t,type:n.post_candidates?.type??"unknown",category:n.category??n.post_candidates?.category??null,facts:n.post_candidates?.facts??[],drafts:[...a].sort((r,i)=>r.variant-i.variant)}})}function z(e){return`<span class="mx-dot ${e==="low"?"on":e==="medium"?"warn":"err"}" title="${e} risk"></span>`}function S(e,t){let a=y.get(e.candidateId)??1,n=e.drafts.find(u=>u.variant===a)??e.drafts[0];if(!n)return"";let r=n.status==="ready",i=e.category?N[e.category]??e.category:null,g=p.get(n.id),c=`<article class="mx-draft" data-draft="${n.id}" data-cand="${e.candidateId}">
    <div class="mx-draft-meta">
      ${z(n.risk)}
      <span class="mx-type">${d(e.type)}</span>
      ${i?`<span class="mx-cat ${e.category==="build_in_public"?"bip":""}">${d(i)}</span>`:""}
      <span class="mx-chars ${n.chars_weighted>280?"over":""}">${n.chars_weighted}/280</span>
      ${n.duplicate_warning?'<span class="mx-dupe" title="very similar to another open draft">dupe?</span>':""}
    </div>`;if(e.drafts.length>1){c+='<div class="mx-variants" role="tablist">';for(let u of e.drafts)c+=`<button class="mx-variant ${u.variant===n.variant?"active":""}" data-variant="${u.variant}" data-cand="${e.candidateId}" role="tab">v${u.variant}${u.status==="ready"?" \u2713":""}</button>`;c+="</div>"}if(c+=`<p class="mx-text">${d(n.text)}</p>`,e.facts.length>0){let u=b.has(e.candidateId);c+=`<button class="mx-facts-toggle" data-cand="${e.candidateId}">${u?"\u25BE":"\u25B8"} source facts (${e.facts.length})</button>`,u&&(c+='<ul class="mx-facts">'+e.facts.map(j=>`<li>${d(j)}</li>`).join("")+"</ul>")}return g&&(c+=`<div class="mx-refine">
      <div class="mx-refine-kinds">
        <button class="mx-kind ${g==="fact_context"?"active":""}" data-kind="fact_context" data-draft="${n.id}">fact/context</button>
        <button class="mx-kind ${g==="style_angle"?"active":""}" data-kind="style_angle" data-draft="${n.id}">style/angle</button>
      </div>
      <textarea class="mx-refine-input" data-draft="${n.id}" rows="2" maxlength="500" placeholder="${g==="fact_context"?"missing fact ya context likho \u2014 verified fact ki tarah treat hoga":"angle ya tone correction \u2014 facts nahi badlenge"}"></textarea>
      <div class="mx-refine-actions">
        <button class="mx-btn primary sm mx-refine-save" data-draft="${n.id}">save note</button>
        <button class="mx-btn ghost sm mx-regen" data-draft="${n.id}" title="regenerate with saved notes \u2014 llm cost applies">regen${n.refinement_count>0?` (${n.refinement_count})`:""}</button>
        <button class="mx-btn ghost sm mx-refine-cancel" data-draft="${n.id}">cancel</button>
      </div>
    </div>`),c+='<div class="mx-draft-actions">',r?c+=`<button class="mx-act ok done mx-approve" data-draft="${n.id}" title="approved \u2014 dashboard queue mein hai, wahan se post karo" aria-label="approved">${$}</button>`:c+=`<button class="mx-act ok mx-approve" data-draft="${n.id}" title="approve \u2014 dashboard queue mein chala jayega (${d(s?.keys.approve??"a")})" aria-label="approve">${$}</button>`,c+=`
    <button class="mx-act mx-refine-open" data-draft="${n.id}" title="add note \u2014 fact ya angle correction (${d(s?.keys.refine??"f")})" aria-label="add note">${O}</button>
    <button class="mx-act danger mx-reject" data-draft="${n.id}" title="reject (${d(s?.keys.reject??"r")})" aria-label="reject">${M}</button>
  </div>`,t.triage&&(c+=`<div class="mx-triage-hint">keys: ${d(s?.keys.approve??"a")} approve \xB7 ${d(s?.keys.reject??"r")} reject \xB7 ${d(s?.keys.variant??"v")} variant \xB7 ${d(s?.keys.snooze??"s")} snooze \xB7 esc exit</div>`),c+"</article>"}function R(){if(!s)return"";let e=s.inbox,t=w(),a=`<div class="mx-inbox-head">
    <span class="mx-card-title">review inbox</span>
    ${e?`<span class="mx-count">${t.length}</span>`:""}
    <button class="mx-iconbtn mx-triage-toggle ${m?"active":""}" title="triage mode \u2014 one card at a time" aria-label="triage mode">\u25B8</button>
    <button class="mx-iconbtn mx-refresh" title="refresh inbox" aria-label="refresh">\u27F3</button>
    <button class="mx-iconbtn mx-inbox-toggle" aria-label="toggle review inbox">${h?"\u25BE":"\u25B8"}</button>
  </div>`;if(!h)return a;if(s.inboxError)a+=`<div class="mx-empty">inbox ${d(s.inboxError)} \u2014 will retry</div>`;else if(!e)a+='<div class="mx-empty">loading inbox\u2026</div>';else if(t.length===0)a+='<div class="mx-empty">inbox zero \u2014 nothing to review. drafts appear here when the pipeline processes your moments.</div>';else if(m){let n=t[Math.min(f,t.length-1)];a+=`<div class="mx-triage-pos">${Math.min(f,t.length-1)+1} / ${t.length}</div>`+S(n,{triage:!0})}else{let n={};for(let i of t)n[i.type]=(n[i.type]??0)+1;let r=Object.entries(n).find(([,i])=>i>=3);r&&(a+=`<div class="mx-hint">type balance: ${r[1]}\xD7 ${d(r[0])} in queue \u2014 mixing types reads better</div>`),a+=t.map(i=>S(i,{triage:!1})).join("")}return a}function W(){if(!s?.inbox)return"";let e=s.inbox.pending_assets,t=`<div class="mx-inbox-head mx-shots-head">
    <span class="mx-card-title">screenshots</span>
    <span class="mx-count">${e.length}</span>
    <button class="mx-iconbtn mx-shots-toggle" aria-label="toggle screenshots">${v?"\u25BE":"\u25B8"}</button>
  </div>`;if(!v)return t;if(e.length===0)return t+'<div class="mx-empty">no screenshots pending \u2014 capture one with ctrl+alt+s at a milestone</div>';t+='<div class="mx-shots">';for(let a of e){let n=s.assetUrls[a.id],r=a.qa_at?a.qa_secrets?'<span class="mx-qa err">secret risk</span>':'<span class="mx-qa ok">qa pass</span>':'<span class="mx-qa pend">scan pending</span>';t+=`<div class="mx-shot" data-asset="${a.id}">
      ${n?`<img class="mx-thumb" src="${d(n)}" alt="screenshot" loading="lazy" />`:`<div class="mx-thumb mx-thumb-off">${a.qa_secrets?"hidden":"scanning\u2026"}</div>`}
      <div class="mx-shot-meta">
        ${r}
        <span class="t">${E(a.created_at)}</span>
        ${a.qa_notes?`<span class="mx-qa-notes" title="${d(a.qa_notes)}">notes</span>`:""}
      </div>
      <div class="mx-shot-actions">
        <button class="mx-act ok mx-shot-approve" data-asset="${a.id}" title="approve screenshot" aria-label="approve screenshot">${$}</button>
        <button class="mx-act danger mx-shot-reject" data-asset="${a.id}" title="reject screenshot \u2014 deletes after 24h" aria-label="reject screenshot">${M}</button>
      </div>
    </div>`}return t+"</div>"}function U(){if(!s)return"";let e=s.candidates??[],t=s.screenshotMode,a=t==="auto_upload"?"auto-upload":t==="candidate_review"?"candidates":t==="off"?"off":"not set",n=`<div class="mx-inbox-head">
    <span class="mx-card-title">candidates</span>
    <span class="mx-count">${e.length}</span>
    <button class="mx-btn ghost sm mx-shotmode" title="screenshot consent: ${a} \u2014 click to change">cam: ${a}</button>
    <button class="mx-iconbtn mx-cands-toggle" aria-label="toggle candidates">${k?"\u25BE":"\u25B8"}</button>
  </div>`;if(!k)return n;if(e.length===0)return n+'<div class="mx-empty">no candidates \u2014 automatic triggers capture here first when consent is on</div>';n+='<div class="mx-shots">';for(let r of e)n+=`<div class="mx-shot" data-cand="${r.id}">
      ${r.imageUri?`<img class="mx-thumb" src="${d(r.imageUri)}" alt="candidate" loading="lazy" />`:'<div class="mx-thumb mx-thumb-off">local</div>'}
      <div class="mx-shot-meta">
        <span class="mx-qa pend">${d(r.trigger)}</span>
        <span class="t">${E(r.capturedAt)}</span>
        ${r.pairedCandidateId?'<span class="mx-pair" title="before/after pair">pair</span>':""}
      </div>
      <div class="mx-shot-actions">
        <button class="mx-act ok mx-cand-approve" data-cand="${r.id}" title="approve + upload \u2014 one step, no second review" aria-label="approve and upload">${$}</button>
        <button class="mx-act danger mx-cand-discard" data-cand="${r.id}" title="discard \u2014 deleted locally, nothing uploaded" aria-label="discard">${M}</button>
      </div>
    </div>`;return n+"</div>"}function l(){if(!s){_.innerHTML=`
      <div class="mx-header"><span class="mx-name">marketingX</span></div>
      <div class="mx-card"><div class="mx-skel" style="width:70%"></div><div class="mx-skel" style="width:45%"></div></div>`;return}let e=s,t=e.permission==="tracked"&&!e.paused,n=`
    <div class="mx-header">
      <span class="mx-name">marketingX</span>
      <span class="mx-dot ${e.connected?t?"on":e.paused||e.permission==="paused"?"paused":"off":"off"}" title="${t?"tracking":"not tracking"}"></span>
    </div>`;if(!e.connected){n+=`
      <button class="mx-btn primary" id="mx-signin">sign in</button>
      <div class="mx-empty">sign in with your email \u2014 nothing is captured while signed out.</div>`,_.innerHTML=n,document.getElementById("mx-signin")?.addEventListener("click",()=>o({type:"requestSignIn"}));return}if(e.permission==="unknown"&&e.project)n+=`
      <div class="mx-card">
        <div class="mx-card-title">setup required</div>
        <div class="mx-empty">choose whether "${d(e.project)}" can be tracked. nothing is captured until you decide.</div>
        <button class="mx-btn primary" id="mx-setup">choose tracking permission</button>
      </div>`;else{let r=e.permission==="tracked"?e.paused?`paused${e.pauseReason?` \u2014 ${e.pauseReason}`:""}`:"tracking":e.permission==="never"?"never tracked":"off";if(n+=`
      <div class="mx-card mx-capture">
        <div class="mx-trackrow">
          <span class="mx-label">${r}</span>
          <button class="mx-switch" id="mx-toggle" role="switch" aria-checked="${t}" aria-label="toggle tracking" ${e.permission!=="tracked"&&e.permission!=="paused"?"disabled":""}></button>
        </div>
        ${e.queuePending>0||e.authExpired?`<div class="mx-health">
          ${e.queuePending>0?`<span class="mx-health-item warn" title="moments waiting to sync">${e.queuePending} queued</span>`:""}
          ${e.authExpired?'<span class="mx-health-item err">auth expired \u2014 sign in again</span>':""}
        </div>`:""}
        ${e.permission==="never"?'<button class="mx-btn ghost" id="mx-enable">enable tracking anyway</button>':""}
      </div>`,n+=R(),n+=U(),n+=W(),e.recentMoments.length>0){n+=`<details class="mx-moments-wrap"><summary>recent moments (${e.recentMoments.length})</summary><div class="mx-moments">`;for(let i of[...e.recentMoments].reverse().slice(0,5))n+=`<div class="mx-moment"><span class="d"></span>${d(i.type)}<span class="t">${E(i.at)}</span></div>`;n+="</div></details>"}}n+=`
    <div class="mx-footer">
      <span class="mx-email">${d(e.email??"")}</span>
      <button class="mx-iconbtn" id="mx-note" title="write note (ctrl+alt+n)" aria-label="write note">\u270E</button>
      <button class="mx-iconbtn" id="mx-signout" title="sign out" aria-label="sign out">${P}</button>
    </div>`,_.innerHTML=n,G(e)}function X(){let e=w();if(e.length===0)return null;let t=e[Math.min(f,e.length-1)],a=y.get(t.candidateId)??1;return(t.drafts.find(n=>n.variant===a)??t.drafts[0])?.id??null}function x(){let e=w();f<e.length-1&&f++,l()}function G(e){document.getElementById("mx-setup")?.addEventListener("click",()=>o({type:"requestConsent"})),document.getElementById("mx-toggle")?.addEventListener("click",()=>o({type:"togglePause"})),document.getElementById("mx-enable")?.addEventListener("click",()=>o({type:"requestConsent"})),document.getElementById("mx-note")?.addEventListener("click",()=>o({type:"requestNote"})),document.getElementById("mx-signout")?.addEventListener("click",()=>o({type:"signOut"})),document.querySelector(".mx-refresh")?.addEventListener("click",()=>o({type:"refreshInbox"})),document.querySelector(".mx-triage-toggle")?.addEventListener("click",()=>{m=!m,f=0,l()}),document.querySelector(".mx-shots-toggle")?.addEventListener("click",()=>{v=!v,l()}),document.querySelector(".mx-inbox-toggle")?.addEventListener("click",()=>{h=!h,l()}),document.querySelector(".mx-cands-toggle")?.addEventListener("click",()=>{k=!k,l()});for(let t of Array.from(document.querySelectorAll(".mx-cand-approve")))t.addEventListener("click",()=>o({type:"approveCandidate",id:t.dataset.cand}));for(let t of Array.from(document.querySelectorAll(".mx-cand-discard")))t.addEventListener("click",()=>o({type:"discardCandidate",id:t.dataset.cand}));for(let t of Array.from(document.querySelectorAll(".mx-shotmode")))t.addEventListener("click",()=>o({type:"changeScreenshotMode"}));for(let t of Array.from(document.querySelectorAll(".mx-variant")))t.addEventListener("click",()=>{y.set(t.dataset.cand,Number(t.dataset.variant)),l()});for(let t of Array.from(document.querySelectorAll(".mx-facts-toggle")))t.addEventListener("click",()=>{let a=t.dataset.cand;b.has(a)?b.delete(a):b.add(a),l()});for(let t of Array.from(document.querySelectorAll(".mx-approve")))t.addEventListener("click",()=>{o({type:"approveDraft",id:t.dataset.draft}),m&&x()});for(let t of Array.from(document.querySelectorAll(".mx-reject")))t.addEventListener("click",()=>{o({type:"rejectDraft",id:t.dataset.draft}),m&&x()});for(let t of Array.from(document.querySelectorAll(".mx-openinx")))t.addEventListener("click",()=>o({type:"openInX",id:t.dataset.draft}));for(let t of Array.from(document.querySelectorAll(".mx-regen")))t.addEventListener("click",()=>{if(!t.dataset.confirmed){t.dataset.confirmed="1",t.textContent="confirm regen?",setTimeout(()=>l(),2500);return}o({type:"regenerateDraft",id:t.dataset.draft})});for(let t of Array.from(document.querySelectorAll(".mx-refine-open")))t.addEventListener("click",()=>{let a=t.dataset.draft;p.has(a)?p.delete(a):p.set(a,"fact_context"),l()});for(let t of Array.from(document.querySelectorAll(".mx-kind")))t.addEventListener("click",()=>{p.set(t.dataset.draft,t.dataset.kind),l()});for(let t of Array.from(document.querySelectorAll(".mx-refine-cancel")))t.addEventListener("click",()=>{p.delete(t.dataset.draft),l()});for(let t of Array.from(document.querySelectorAll(".mx-refine-save")))t.addEventListener("click",()=>{let a=t.dataset.draft,r=document.querySelector(`.mx-refine-input[data-draft="${a}"]`)?.value.trim()??"";if(r.length<3)return;let i=p.get(a)??"fact_context";o({type:"refineDraft",id:a,kind:i,text:r}),p.delete(a)});for(let t of Array.from(document.querySelectorAll(".mx-shot-approve")))t.addEventListener("click",()=>o({type:"reviewAsset",id:t.dataset.asset,action:"approve"}));for(let t of Array.from(document.querySelectorAll(".mx-shot-reject")))t.addEventListener("click",()=>o({type:"reviewAsset",id:t.dataset.asset,action:"reject"}))}document.addEventListener("keydown",e=>{if(!m||!s)return;let t=e.target;if(t.tagName==="TEXTAREA"||t.tagName==="INPUT")return;let a=X(),n=e.key.toLowerCase();if(e.key==="Escape"){m=!1,l();return}if(a)if(n===s.keys.approve)o({type:"approveDraft",id:a}),x();else if(n===s.keys.reject)o({type:"rejectDraft",id:a}),x();else if(n===s.keys.snooze)H(a),x();else if(n===s.keys.variant){let r=w(),i=r[Math.min(f,r.length-1)],g=y.get(i.candidateId)??1,c=i.drafts.find(u=>u.variant!==g)?.variant??g;y.set(i.candidateId,c),l()}else n===s.keys.refine&&(p.has(a)||p.set(a,"fact_context"),l())});window.addEventListener("message",e=>{let t=L(e.data);t&&t.type==="state"&&(s=t.snapshot,l())});o({type:"ready"});})();
