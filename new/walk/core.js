/* Shared behaviour for all three designs: finding clubs, the club card, starting a page, and sign-in.
   The list itself is already in the page, so it can be read and searched before this file arrives. */
(()=>{
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const by=Object.fromEntries(CLUBS.map(k=>[k.slug,k])), items=$$(".item"), text=Object.fromEntries(CLUBS.map(k=>[k.slug,(k.name+" "+k.blurb+" "+k.room+" "+k.cat+" "+(k.mod||"")).toLowerCase()]));
/* On the real site /api/config fills these in. The preview uses the public addresses so every link still goes somewhere real. */
let CFG={account:"https://my.brophyprep.club",main:"https://brophyprep.club",live:["ai-innovation-council"]}, ME=null, MIR=false;
const siteHref=k=>MIR?`/${k.slug}/`:k.url, dash=()=>CFG.account+"/manage/", ext=()=>MIR?"":' target="_blank" rel="noopener"';

/* ---- find ---- */
const q=$("#q"), st={cat:"",per:"",site:false};
function apply(push=true){
  const words=q.value.trim().toLowerCase().split(/\s+/).filter(Boolean); let n=0;
  for(const el of items){const k=by[el.dataset.s], on=(!st.cat||k.cat===st.cat)&&(!st.per||k.per===st.per)&&(!st.site||k.url)&&words.every(w=>text[k.slug].includes(w));
    (el.closest("li")||el).hidden=!on; if(on)n++}
  const active=!!(words.length||st.cat||st.per||st.site);
  document.body.classList.toggle("finding",active);
  $$("[data-group]").forEach(g=>g.hidden=!$("li:not([hidden])",g));
  $("#count").textContent=active?`${n} of ${CLUBS.length} clubs`:`${CLUBS.length} clubs`;
  $("#none").hidden=n>0; $("#clear").hidden=!active;
  $$("[data-cat]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.cat===st.cat));
  $$("[data-per]").forEach(b=>b.setAttribute("aria-pressed",b.dataset.per===st.per));
  $$("[data-site]").forEach(b=>b.setAttribute("aria-pressed",st.site));
  if(push){const u=new URL(location);[["q",q.value.trim()],["cat",st.cat],["per",st.per],["site",st.site?"1":""]].forEach(([a,v])=>v?u.searchParams.set(a,v):u.searchParams.delete(a));history.replaceState(null,"",u)}
  dispatchEvent(new CustomEvent("found",{detail:{active,n}}));
}
const toList=()=>{const t=$("#all"), top=t.getBoundingClientRect().top; if(top<-4||top>innerHeight*.5)t.scrollIntoView({block:"start"})};
q.addEventListener("input",()=>{apply();toList()});
document.addEventListener("click",e=>{const b=e.target.closest("button,a"); if(!b)return;
  if("cat" in b.dataset){st.cat=st.cat===b.dataset.cat?"":b.dataset.cat;apply();toList()}
  else if("per" in b.dataset){st.per=b.dataset.per;apply();toList()}
  else if("site" in b.dataset){st.site=!st.site;apply();toList()}
  else if("reset" in b.dataset){st.cat=st.per="";st.site=false;q.value="";apply();q.focus()}
  else if("open" in b.dataset){e.preventDefault();open(b.dataset.open,b)}
  else if("claim" in b.dataset){e.preventDefault();claim(b.dataset.claim)}
  else if("step" in b.dataset)step(+b.dataset.step)
  else if("close" in b.dataset)dlg.close();
  else if(b.matches(".item"))open(b.dataset.s,b)});
/* "/" jumps to search. Arrow keys walk the clubs the way they sit on the screen. */
document.addEventListener("keydown",e=>{
  const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if(e.key==="/"&&!typing&&!e.ctrlKey&&!e.metaKey){e.preventDefault();q.focus();q.select();return}
  if(e.target===q&&e.key==="Escape"&&q.value){q.value="";apply();return}
  if(e.target===q&&(e.key==="ArrowDown"||e.key==="Enter")){const f=items.find(i=>i.offsetParent);if(f){e.preventDefault();f.focus()}return}
  if(dlg.open&&!typing&&(e.key==="ArrowRight"||e.key==="ArrowLeft")){step(e.key==="ArrowRight"?1:-1);return}
  const me=e.target.closest?.(".item"); if(!me||!/^Arrow/.test(e.key))return;
  const vis=items.filter(i=>i.offsetParent), i=vis.indexOf(me); let to;
  if(e.key==="ArrowRight")to=vis[i+1]; else if(e.key==="ArrowLeft")to=vis[i-1];
  else{const a=me.getBoundingClientRect(),d=e.key==="ArrowDown"?1:-1;let best=1e9;for(const v of vis){const b=v.getBoundingClientRect(),dy=(b.top-a.top)*d;if(dy<8)continue;const s=dy*3+Math.abs(b.left+b.width/2-a.left-a.width/2);if(s<best){best=s;to=v}}}
  if(to){e.preventDefault();to.focus({preventScroll:true});to.scrollIntoView({block:"nearest",inline:"nearest"})}});

/* ---- one club ---- */
const dlg=$("#dlg"), panel=$("#panel"); let cur="", from=null;
const wide=()=>panel&&getComputedStyle(panel).display!=="none";
function card(k){
  const act=k.url?`<a class="btn go" href="${esc(siteHref(k))}"${ext()}>Visit the site <span aria-hidden="true">→</span></a>`:`<button class="btn go" type="button" data-claim="${k.slug}">Run this club? Set up its page</button>`;
  return `<div class="art">${ART.big(k)}</div><div class="info"><p class="kind">${esc(k.cat)}</p><h2 id="dname" tabindex="-1">${esc(k.name)}</h2>
  <dl><div><dt>Meets</dt><dd>${esc(k.per||"Ask the moderator")}</dd></div><div><dt>Where</dt><dd>${esc(k.room||"TBD")}</dd></div>${k.mod?`<div><dt>Moderator</dt><dd>${esc(k.mod)}</dd></div>`:""}</dl>
  <p class="blurb">${esc(k.blurb)}</p><div class="acts">${act}</div><p class="addr">brophyprep.club/<b>${k.slug}</b></p></div>`}
function open(s,el){const k=by[s]; if(!k||document.documentElement.classList.contains("walking"))return; cur=s; if(el)from=el;
  items.forEach(i=>i.classList.toggle("on",i.dataset.s===s)); document.documentElement.dataset.kind=k.cat;
  if(wide()){panel.innerHTML=card(k);panel.scrollTop=0;if(el&&el.matches(".item"))$("#say").textContent=k.name+" shown beside the list";return}
  $("#dbody").innerHTML=card(k); if(!dlg.open)dlg.showModal(); dlg.scrollTop=0; $("#dbody").scrollTop=0; $("#dname").focus({preventScroll:true})}
function step(d){const vis=items.filter(i=>!(i.closest("li")||i).hidden).map(i=>i.dataset.s), i=vis.indexOf(cur); if(vis.length)open(vis[(i+d+vis.length)%vis.length])}
dlg.addEventListener("click",e=>{if(e.target===dlg)dlg.close()});
dlg.addEventListener("close",()=>{const back=from?.isConnected&&from.offsetParent?from:null;back?.focus({preventScroll:true})});

/* ---- start a page ---- */
const name=$("#name"), RES=["admin","api","login","signin","start","setup","edit","back","assets","img","www","help","about","manage","privacy","terms","docs","new1","new2","new3"]; let slug="";
function setAddr(s,taken){slug=s;$("#addr").innerHTML=`brophyprep.club/<b>${esc(s||"yourclub")}</b>${taken?' <span class="bad">is taken, pick another name</span>':""}`}
name.addEventListener("input",()=>{const hit=CLUBS.find(k=>k.name.toLowerCase()===name.value.trim().toLowerCase());
  const s=hit?hit.slug:name.value.toLowerCase().replace(/\b(club|team|the|brophy)\b/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  setAddr(s,RES.includes(s)||CLUBS.some(k=>k.slug===s&&k.url))});
function claim(s){const k=by[s]; if(!k)return; if(dlg.open){from=null;dlg.close()} name.value=k.name; setAddr(k.slug,!!k.url); $("#start").scrollIntoView(); name.focus({preventScroll:true})}
$("#f").addEventListener("submit",e=>{e.preventDefault(); location.href=dash()+"?add="+encodeURIComponent(by[slug]?slug:"")+"&kind="+$("#f input[name=w]:checked").value});

/* ---- the site notice, worded exactly as it is on the current site ---- */
const nt=$("#devnote"); if(nt){const shut=()=>{nt.classList.remove("on");setTimeout(()=>nt.remove(),300)};
  setTimeout(()=>nt.classList.add("on"),500); nt.addEventListener("click",e=>{if(e.target.closest("[data-x],a"))shut()}); addEventListener("keydown",e=>{if(e.key==="Escape"&&nt.isConnected&&!dlg.open&&e.target!==q)shut()})}

/* ---- sign-in and live settings ---- */
function setLinks(){$$("[data-signin]").forEach(a=>a.href=dash());
  (CFG.live||[]).forEach(s=>{const k=by[s]; if(k&&!k.url)k.url=(CFG.main||"")+"/"+s+"/"});
  $$("[data-visit]").forEach(a=>{const k=by[a.dataset.visit]; if(!k?.url)return; a.href=siteHref(k); if(MIR)a.removeAttribute("target")})}
function setMe(u){ME=u; $$("[data-signin] span").forEach(x=>x.textContent=u.role==="owner"||u.role==="admin"?"Admin":"My sites"); $$("[data-signin]").forEach(a=>a.title="Signed in as "+u.name)}
setLinks();
if(location.protocol!=="file:")(async()=>{try{const r=await fetch("/api/config"); if(!r.ok||!/json/.test(r.headers.get("content-type")||""))return; const c=await r.json(); CFG={...CFG,...c}; MIR=!!c.mirror; setLinks();
  const m=await(await fetch(CFG.account+"/api/whoami",{credentials:"include"})).json(); if(m.user)setMe(m.user)}catch{}})();

/* ---- links that open straight to something: ?club= ?claim= ?q= ?cat= ?per= ---- */
{const p=new URLSearchParams(location.search); q.value=p.get("q")||""; st.cat=CLUBS.some(k=>k.cat===p.get("cat"))?p.get("cat"):""; st.per=/^C[12]$/.test(p.get("per"))?p.get("per"):""; st.site=p.get("site")==="1"; apply(false);
  if(p.get("claim")&&by[p.get("claim")])setTimeout(()=>claim(p.get("claim")),50); else if(by[p.get("club")])open(p.get("club"),items.find(i=>i.dataset.s===p.get("club")));
  else if(wide()&&(q.value||st.cat||st.per||st.site)){const f=items.find(i=>!(i.closest("li")||i).hidden);if(f)open(f.dataset.s)}
  else if(wide()){const d=new Date(), day=Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,0))/864e5); open(CLUBS[day*37%CLUBS.length].slug)}}
if(panel)matchMedia("(min-width:1180px)").addEventListener("change",e=>{if(e.matches){if(dlg.open)dlg.close();open(cur||CLUBS[0].slug)}});
/* Keep the side panel on something that is actually in the list. */
if(panel)addEventListener("found",e=>{if(!e.detail.n||!wide())return;const v=items.filter(i=>!(i.closest("li")||i).hidden);if(!v.some(i=>i.dataset.s===cur))open(v[0].dataset.s)});
window.BP={open,step,apply,card,claim};
})();
