/* ============================================================ La Natura · rete condivisa tra i telefoni (usata da entrambe le modalità) */
"use strict";
const ME_KEY="kalinda-online-me", SEEN_KEY="kalinda-seen-", MKEY="kalinda-misura-";
function lsGet(k){try{const t=localStorage.getItem(k);return t?JSON.parse(t):null}catch(e){return null}}
function lsSet(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
const DEV=(()=>{let d=lsGet("kalinda-dev");if(!d){d=Math.random().toString(36).slice(2,10);lsSet("kalinda-dev",d)}return d})();
const CONF=window.KALINDA_CONFIG||{};
const ONLINE_OK=!!(CONF.firebase&&CONF.firebase.databaseURL);
const ROOM_ALPH="ABCDEFGHJKLMNPRSTUVWXYZ";
const LOCAL_ROOM={essenziale:"LOCALE",guidata:"LOCALG"};
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));

let NET=null, ME=null, LIVE=null, UNSUB=null, BUSY=false;

/* ------------------------------------------------------------ un telefono solo: lo stato vive nella memoria del dispositivo */
const LocalNet={kind:"local",cb:null,
 key(room){return "kalinda-local-"+room},
 async get(room){return lsGet(this.key(room))},
 async create(room,st){lsSet(this.key(room),st);return true},
 subscribe(room,cb){this.cb=cb;const s=lsGet(this.key(room));Promise.resolve().then(()=>cb(s));return()=>{this.cb=null}},
 async transact(room,f){const cur=lsGet(this.key(room));if(!cur)return null;const n=f(cur);if(n===undefined)return null;lsSet(this.key(room),n);
  const cb=this.cb;if(cb)Promise.resolve().then(()=>cb(clone(n)));return n},
 onConn(cb){cb(true)}};

/* ------------------------------------------------------------ più telefoni: Firebase Realtime Database */
async function firebaseNet(){
 const base=CONF.sdk||"https://www.gstatic.com/firebasejs/10.12.2/";
 const A=await import(base+"firebase-app.js"),D=await import(base+"firebase-database.js");
 const db=D.getDatabase(A.initializeApp(CONF.firebase));
 const R=room=>D.ref(db,"games/"+room+"/s");
 return {kind:"online",
  async get(room){const s=await D.get(R(room));const v=s.val();return v?JSON.parse(v):null},
  async create(room,st){await D.set(R(room),JSON.stringify(st));return true},
  subscribe(room,cb){return D.onValue(R(room),s=>{const v=s.val();cb(v?JSON.parse(v):null)},e=>{console.error(e);ui.conn=false;render()})},
  async transact(room,f){const res=await D.runTransaction(R(room),cur=>{if(cur==null)return null;const n=f(JSON.parse(cur));return n===undefined?undefined:JSON.stringify(n)});
   const v=res.committed&&res.snapshot.val();return v?JSON.parse(v):null},
  onConn(cb){D.onValue(D.ref(db,".info/connected"),s=>cb(!!s.val()))}}}
async function getNet(mode){if(mode==="local")return LocalNet;
 if(NET&&NET.kind==="online")return NET;
 if(!ONLINE_OK)throw new Error("Il gioco online non è ancora configurato (manca la configurazione di Firebase in config.js).");
 const n=await firebaseNet();n.onConn(c=>{if(ui.conn!==c){ui.conn=c;if(LIVE)render()}});return n}

/* ------------------------------------------------------------ chi sono e chi gioca */
function myTeams(){return ME?ME.teams||[]:[]}
function mine(t){return myTeams().includes(t)}
function saveMe(){if(ME&&ME.mode==="online")lsSet(ME_KEY,ME)}
function nickOf(ti){const d=S&&S.claims&&S.claims[ti];const p=d&&S.players&&S.players[d];return p?p.nick:""}
function seen(){return new Set(lsGet(SEEN_KEY+ME.room)||[])}
function markSeen(ids){const s=seen();ids.forEach(i=>s.add(i));lsSet(SEEN_KEY+ME.room,[...s])}
function freshNews(){if(!S||!ME)return [];const s=seen();return (S.news||[]).filter(n=>!s.has(n.id))}
function addNews(st,d){st.opened[d.p]=st.opened[d.p]||st.round;st.revealed[d.p]=true;st.seq=(st.seq||0)+1;const id="n"+st.seq;
 (st.news=st.news||[]).push({id,p:d.p,teams:d.teams||[],collab:!!d.collab,why:d.why||"",r:st.round});return id}

/* soprannomi buffi, maschili e femminili con l'aggettivo accordato */
const NICK_M=["Quasar","Buco Nero","Neutrino","Fotone","Asteroide","Satellite","Meteorite","Pianeta Nano","Gigante Rosso","Spettrografo","Astrolabio","Bosone","Pulsar","Telescopio"];
const NICK_F=["Nebulosa","Cometa","Supernova","Nana Bianca","Galassia","Stella Cadente","Aurora","Eclissi","Lente","Cefeide","Costellazione","Orbita"];
const ADJ=[["Distratto","Distratta"],["Assonnato","Assonnata"],["Curioso","Curiosa"],["Ballerino","Ballerina"],["Brontolone","Brontolona"],["Impaziente","Impaziente"],["Timido","Timida"],["Spettinato","Spettinata"],["Goloso","Golosa"],["Confuso","Confusa"],["Entusiasta","Entusiasta"],["Sbadato","Sbadata"],["Canterino","Canterina"],["Ritardatario","Ritardataria"],["Permaloso","Permalosa"],["Starnutente","Starnutente"]];
function randomNick(){const f=rnd(2)===2,L=f?NICK_F:NICK_M;return L[rnd(L.length)-1]+" "+ADJ[rnd(ADJ.length)-1][f?1:0]}

/* una modifica allo stato condiviso, applicata sull'ultima versione: due telefoni non si pestano i piedi */
async function act(f){if(BUSY)return null;BUSY=true;let r=null;
 try{r=await NET.transact(ME.room,st=>{S=st;if(f(st)===false)return undefined;st._v=(st._v||0)+1;return st})}catch(e){console.error(e)}
 BUSY=false;S=r?r:clone(LIVE);if(r)LIVE=clone(r);route();return r}

/* ------------------------------------------------------------ avviso quando tocca a voi, schermo acceso */
let AC=null;
function unlockAudio(){try{if(!AC){const C=window.AudioContext||window.webkitAudioContext;if(C)AC=new C()}if(AC&&AC.state==="suspended")AC.resume()}catch(e){}}
function chime(){try{if(navigator.vibrate&&(!navigator.userActivation||navigator.userActivation.hasBeenActive))navigator.vibrate([120,80,120]);if(!AC)return;const t=AC.currentTime;
 [[660,0],[880,.16]].forEach(([f,d])=>{const o=AC.createOscillator(),g=AC.createGain();o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(0,t+d);g.gain.linearRampToValueAtTime(.25,t+d+.02);g.gain.exponentialRampToValueAtTime(.001,t+d+.45);o.connect(g);g.connect(AC.destination);o.start(t+d);o.stop(t+d+.5)})}catch(e){}}
let WL=null;
async function wake(){try{if(navigator.wakeLock&&!WL&&document.visibilityState==="visible"){WL=await navigator.wakeLock.request("screen");WL.addEventListener("release",()=>{WL=null})}}catch(e){}}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&ME)wake()});
document.addEventListener("click",()=>{unlockAudio();wake()},true);

/* ------------------------------------------------------------ disegno: tiene il fuoco e il testo dei campi quando lo stato cambia */
let lastScreen=null;
function paint(html){const a=document.activeElement,id=a&&a.id&&a.tagName==="INPUT"?a.id:null,val=id?a.value:null,s=id?a.selectionStart:null;
 document.getElementById("app").innerHTML=html;
 if(id){const e=document.getElementById(id);if(e){e.value=val;e.focus();try{e.setSelectionRange(s,s)}catch(x){}}}
 if(ui.screen!==lastScreen){window.scrollTo(0,0);lastScreen=ui.screen}}

function spinner(t){return `<div class="spin" style="border-top-color:${t?t.color:"var(--ac)"}"></div>`}
function inviteURL(){const p=location.pathname.replace(/[^/]*$/,"");return location.origin+p+"?p="+ME.room}
function connLine(){return (ui.conn?"":`<p class="sm" style="margin:6px 0 0;color:var(--ko)">Connessione persa: riprovo da solo…</p>`)+(ui.err?`<p class="sm" style="margin:6px 0 0;color:var(--ko)">${esc(ui.err)}</p>`:"")}
function meBadge(){return ME&&ME.mode==="online"?myTeams().map(i=>`<span class="pill me" title="${esc(nickOf(i))}">${dot(S.teams[i])} ${esc(nickOf(i))}</span>`).join(""):""}
