// Instant engineering tools: hand-built, no AI wait. Drawn onto the screen from the lasso palette.
// `sys: true` tools are trusted and may read local machine info through bubble.sys(name).
const BASE = `
body{display:flex;flex-direction:column;gap:8px;padding:4px 14px 14px;font-size:13px}
textarea,input{background:var(--soft);border:1px solid var(--line);border-radius:12px;color:var(--ink);padding:8px 10px;font:12px/1.5 ui-monospace,Menlo,monospace;outline:none;width:100%}
textarea{resize:none}textarea:focus,input:focus{border-color:var(--accent)}
button{border:1px solid var(--line);background:var(--soft);color:var(--ink);border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
button:hover{background:rgba(255,255,255,.22)}
.row{display:flex;gap:6px;align-items:center}.grow{flex:1;min-height:0;overflow:auto}
.mono{font:12px/1.55 ui-monospace,Menlo,monospace}.dim{color:var(--dim)}.ok{color:#8dffc8}.bad{color:#ff9db0}.acc{color:var(--accent)}
table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:5px 8px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
th{color:var(--dim);font-weight:600;position:sticky;top:0;background:rgba(22,26,60,.95)}tbody tr{cursor:pointer}tbody tr:hover{background:var(--soft)}
#st{font-size:11px;color:var(--dim);min-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.card{background:var(--soft);border:1px solid var(--line);border-radius:14px;padding:8px 12px}
`;
const doc = (css, body, js) => `<!doctype html><html><head><style>${BASE}${css}</style></head><body>${body}<script>
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const say=(t,c)=>{const s=$('st');if(s){s.textContent=t;s.className=c||''}};
const copy=(t,label)=>{bubble.copy(t);say('copied '+(label||t).slice(0,60),'ok')};
${js}<\/script></body></html>`;

export const TOOLS = [
  {
    tool: 'json', title: 'JSON Lens', emoji: '🔎', hue: 160, w: 460, h: 520, keys: ['json'], blurb: 'tree, format, paths',
    html: doc(`details{margin-left:14px}summary{cursor:pointer}summary::marker{color:var(--dim)}.leaf{margin-left:28px;cursor:pointer;border-radius:6px;padding:0 4px}.leaf:hover{background:var(--soft)}
.string{color:#a8f0c0}.number{color:#ffd58a}.boolean{color:#ff9fd0}.object{color:var(--dim)}b{font-weight:500;color:#a9d4ff}`,
    `<textarea id="in" rows="5" placeholder='Paste JSON here…  {"hello": ["world", 42]}'></textarea>
<div class="row"><button id="fmt">Format</button><button id="min">Minify</button><button id="cp">Copy</button><span id="st"></span></div><div id="tree" class="grow mono card"></div>`,
    `let val,h;const inp=$('in'),tree=$('tree');
function node(k,v,path){if(v&&typeof v==='object'){const d=document.createElement('details'),a=Array.isArray(v),ks=Object.keys(v);d.open=path.split(/[.[]/).length<3;
const s=document.createElement('summary');s.innerHTML='<b>'+esc(k)+'</b> <span class=dim>'+(a?'['+ks.length+']':'{'+ks.length+'}')+'</span>';d.append(s);
for(const kk of ks.slice(0,400))d.append(node(kk,v[kk],a?path+'['+kk+']':path+'.'+kk));if(ks.length>400){const m=document.createElement('div');m.className='leaf dim';m.textContent='… '+(ks.length-400)+' more';d.append(m)}return d}
const r=document.createElement('div');r.className='leaf';r.innerHTML='<b>'+esc(k)+'</b>: <span class="'+(v===null?'object':typeof v)+'">'+esc(JSON.stringify(v))+'</span>';r.onclick=()=>copy(path,path);return r}
const keep=()=>{const v=inp.value;if(v.length<=200000)bubble.save('in',v);else{bubble.save('in','');say('valid, but too large to remember after closing (over 200 KB)','bad')}};
function parse(){const t=inp.value.trim();tree.innerHTML='';if(!t){val=undefined;say('');return}try{val=JSON.parse(t);tree.append(node('$',val,'$'));say((t.length/1024).toFixed(1)+' KB · valid · click a value to copy its path','ok')}
catch(e){val=undefined;say(e.message,'bad');const m=/position (\\d+)/.exec(e.message);if(m){inp.focus();inp.setSelectionRange(+m[1],+m[1]+1)}}}
inp.oninput=()=>{clearTimeout(h);h=setTimeout(()=>{parse();keep()},200)};
$('fmt').onclick=()=>{clearTimeout(h);parse();if(val!==undefined){inp.value=JSON.stringify(val,null,2);parse();keep()}};$('min').onclick=()=>{clearTimeout(h);parse();if(val!==undefined){inp.value=JSON.stringify(val);parse();keep()}};$('cp').onclick=()=>copy(inp.value,'JSON');
bubble.load('in').then(v=>{if(v){inp.value=v;parse()}});`),
  },
  {
    tool: 'regex', title: 'Regex Lab', emoji: '🧪', hue: 280, w: 460, h: 480, keys: ['regex', 'regexp'], blurb: 'live matches + groups',
    html: doc(`mark{background:color-mix(in srgb,var(--accent) 45%,transparent);color:#fff;border-radius:4px;padding:0 1px}mark:nth-of-type(even){background:color-mix(in srgb,var(--accent2) 45%,transparent)}
#out{white-space:pre-wrap;word-break:break-word}#fl{width:70px}`,
    `<div class="row"><span class="dim mono">/</span><input id="re" placeholder="(\\w+)@(\\w+)\\.com" spellcheck="false"><span class="dim mono">/</span><input id="fl" value="g" spellcheck="false"></div>
<textarea id="txt" rows="5" placeholder="Text to test against…" spellcheck="false"></textarea><div id="st"></div><div id="out" class="grow mono card"></div><div id="grp" class="mono dim" style="max-height:30%;overflow:auto"></div>`,
    `const re=$('re'),fl=$('fl'),txt=$('txt');
// Matching runs in a worker that is killed after 1s, so a catastrophically backtracking pattern cannot freeze the tool.
const src='onmessage=e=>{const{p,f,t}=e.data;let r;try{r=new RegExp(p,f.includes("g")?f:f+"g")}catch(x){postMessage({err:x.message});return}const ms=[];let m,it=0;while(it++<200000&&(m=r.exec(t))&&ms.length<2000){if(m[0]===""){r.lastIndex+=(r.unicode||r.unicodeSets)&&t.codePointAt(r.lastIndex)>65535?2:1;continue}ms.push({i:m.index,s:m[0],g:m.slice(1)})}postMessage({ms})}';
const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));let w=null,timer,seq=0;
function run(){const t=txt.value;$('grp').innerHTML='';bubble.save('s',{re:re.value,fl:fl.value,txt:t.slice(0,50000)});if(w){w.terminate();w=null}clearTimeout(timer);const me=++seq;
if(!re.value){$('out').textContent=t;say('');return}
w=new Worker(url);timer=setTimeout(()=>{if(me!==seq)return;w.terminate();w=null;$('out').textContent=t;say('stopped after 1s: this pattern backtracks catastrophically on this text','bad')},1000);
w.onerror=()=>{if(me!==seq)return;clearTimeout(timer);$('out').textContent=t;say('could not run the pattern','bad')};
w.onmessage=e=>{if(me!==seq)return;clearTimeout(timer);const d=e.data;if(d.err){say(d.err,'bad');$('out').textContent=t;return}
let html='',last=0;const g=[];d.ms.forEach((m,n)=>{html+=esc(t.slice(last,m.i))+'<mark>'+esc(m.s)+'</mark>';last=m.i+m.s.length;
if(m.g.length&&g.length<40)g.push('<span class=acc>#'+(n+1)+'</span> '+m.g.map((x,i)=>'<span class=dim>$'+(i+1)+'=</span>'+esc(x??'∅')).join('  '))});
$('out').innerHTML=html+esc(t.slice(last));$('grp').innerHTML=g.join('<br>');const n=d.ms.length;say(n+' match'+(n===1?'':'es'),n?'ok':'')};
w.postMessage({p:re.value,f:fl.value,t})}
[re,fl,txt].forEach(e=>e.oninput=run);bubble.load('s').then(s=>{if(s){re.value=s.re;fl.value=s.fl;txt.value=s.txt}run()});`),
  },
  {
    tool: 'time', title: 'Epoch', emoji: '⏱️', hue: 35, w: 400, h: 400, keys: ['epoch', 'timestamp', 'unix time'], blurb: 'timestamps ↔ dates',
    html: doc(`.big{font:600 22px ui-monospace,Menlo,monospace;color:var(--accent)}.k{color:var(--dim);font-size:11px}.v{cursor:pointer}.v:hover{color:var(--accent)}.grid{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;align-items:baseline}`,
    `<div class="card row" style="justify-content:space-between"><div><div class="k">now · click to copy</div><div class="big v" id="now"></div></div><button id="use">Use now</button></div>
<input id="in" placeholder="1796238604 · 1796238604027 · 2026-12-02T18:00Z · tomorrow 3pm" spellcheck="false"><div id="st"></div><div class="card grow"><div class="grid mono" id="out"></div></div>`,
    `const inp=$('in');setInterval(()=>$('now').textContent=Math.floor(Date.now()/1e3),500);$('now').onclick=()=>copy(String(Math.floor(Date.now()/1e3)));$('use').onclick=()=>{inp.value=Math.floor(Date.now()/1e3);run()};
function rel(ms){const d=ms-Date.now(),a=Math.abs(d),u=[[31536e6,'year'],[2592e6,'month'],[864e5,'day'],[36e5,'hour'],[6e4,'minute'],[1e3,'second']];for(const[n,l]of u)if(a>=n){const q=Math.round(a/n);return(d<0?'':'in ')+q+' '+l+(q>1?'s':'')+(d<0?' ago':'')}return'right now'}
function run(){const t=inp.value.trim();let d;if(/^-?\\d+(\\.\\d+)?$/.test(t)){const n=+t;d=new Date(Math.abs(n)<1e11?n*1e3:Math.abs(n)<1e14?n:n/1e3)}else d=new Date(t);
if(!t){$('out').innerHTML='';say('');return}if(isNaN(d)){$('out').innerHTML='';say('not a time I understand','bad');return}say(rel(+d),'ok');
const rows=[['local',d.toLocaleString([], {dateStyle:'full',timeStyle:'long'})],['UTC',d.toUTCString()],['ISO',d.toISOString()],['epoch s',Math.floor(d/1e3)],['epoch ms',+d],['day of year',Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(d.getFullYear(),0,1))/864e5)+1],['week day',d.toLocaleDateString([], {weekday:'long'})]];
$('out').innerHTML=rows.map(r=>'<span class=k>'+r[0]+'</span><span class=v>'+esc(r[1])+'</span>').join('');document.querySelectorAll('#out .v').forEach(e=>e.onclick=()=>copy(e.textContent));bubble.save('in',t)}
inp.oninput=run;bubble.load('in').then(v=>{if(v){inp.value=v;run()}});`),
  },
  {
    tool: 'decode', title: 'Decoder', emoji: '🗝️', hue: 205, w: 460, h: 480, keys: ['jwt', 'base64', 'decoder', 'url decode'], blurb: 'JWT · Base64 · URL · hex',
    html: doc(`pre{margin:4px 0 0;white-space:pre-wrap;word-break:break-all}.card{cursor:pointer}.card:hover{border-color:var(--accent)}h4{margin:0;font-size:11px;color:var(--dim);font-weight:600;text-transform:uppercase;letter-spacing:.05em}#out{display:flex;flex-direction:column;gap:8px}`,
    `<textarea id="in" rows="4" placeholder="Paste a JWT, Base64, URL-encoded string, or plain text…" spellcheck="false"></textarea><div id="st"></div><div id="out" class="grow"></div>`,
    `const inp=$('in');const b64d=s=>{s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)))};
const b64e=s=>btoa(String.fromCharCode(...new TextEncoder().encode(s)));const pretty=s=>{try{return JSON.stringify(JSON.parse(s),null,2)}catch{return s}};
function run(){const t=inp.value.trim(),o=[];if(!t){$('out').innerHTML='';say('');return}
const p=t.split('.');if(p.length===3&&/^[\\w-]+$/.test(p[0]+p[1])){try{const h=b64d(p[0]),b=b64d(p[1]),j=JSON.parse(b);let x='';if(j.exp){const left=j.exp*1e3-Date.now();x=left>0?' · expires in '+Math.round(left/6e4)+' min':' · EXPIRED '+Math.round(-left/6e4)+' min ago'}
o.push(['JWT header',pretty(h)],['JWT payload'+x,pretty(b)]);if(j.iat)o.push(['issued',new Date(j.iat*1e3).toString()])}catch{}}
if(/^[A-Za-z0-9+/_-]{8,}={0,2}$/.test(t)&&!o.length){try{o.push(['Base64 → text',pretty(b64d(t))])}catch{}}
if(/%[0-9a-f]{2}/i.test(t)){try{o.push(['URL decoded',decodeURIComponent(t)])}catch{}}
if(/^(0x)?([0-9a-f]{2}\\s?)+$/i.test(t)&&t.length>3){try{o.push(['hex → text',new TextDecoder().decode(Uint8Array.from(t.replace(/^0x|\\s/g,'').match(/../g).map(h=>parseInt(h,16))))])}catch{}}
if(/^https?:/.test(t)){try{const u=new URL(t);o.push(['URL parts',JSON.stringify({host:u.host,path:u.pathname,query:Object.fromEntries(u.searchParams),hash:u.hash||undefined},null,2)])}catch{}}
try{o.push(['text → Base64',b64e(t)])}catch{}o.push(['text → URL encoded',encodeURIComponent(t)],['length',t.length+' chars · '+new TextEncoder().encode(t).length+' bytes']);
$('out').innerHTML=o.map(([k,v])=>'<div class="card"><h4>'+esc(k)+'</h4><pre class="mono">'+esc(v)+'</pre></div>').join('');document.querySelectorAll('.card').forEach((c,i)=>c.onclick=()=>copy(o[i][1],o[i][0]));say('click any card to copy')}
inp.oninput=run;`),
  },
  {
    tool: 'ports', sys: true, title: 'Port Radar', emoji: '📡', hue: 130, w: 460, h: 440, keys: ['ports', 'port', 'listening'], blurb: 'who is listening on what',
    html: doc(`.p{font-weight:700;color:var(--accent)}.new td{animation:fl 1.5s}@keyframes fl{from{background:color-mix(in srgb,var(--accent) 40%,transparent)}}`,
    `<div class="row"><input id="q" placeholder="filter: 3000, node, postgres…" spellcheck="false"><button id="rf">↻</button></div><div id="st"></div>
<div class="grow card" style="padding:0"><table><thead><tr><th>port</th><th>process</th><th>pid</th><th>bind</th></tr></thead><tbody id="tb"></tbody></table></div>`,
    `let rows=[],seen=null;const q=$('q');function draw(){const f=q.value.toLowerCase();const r=rows.filter(x=>!f||(x.port+' '+x.cmd+' '+x.pid).toLowerCase().includes(f));
$('tb').innerHTML=r.map(x=>'<tr class="'+(seen&&!seen.has(x.port+':'+x.pid)?'new':'')+'" data-pid="'+x.pid+'" data-port="'+x.port+'"><td class="p mono">:'+x.port+'</td><td>'+esc(x.cmd)+'</td><td class="mono dim">'+x.pid+'</td><td class="mono dim">'+esc(x.host)+'</td></tr>').join('')||'<tr><td colspan=4 class=dim>nothing listening'+(f?' matches':'')+'</td></tr>';
document.querySelectorAll('tbody tr[data-pid]').forEach(t=>t.onclick=()=>copy('kill '+t.dataset.pid,'“kill '+t.dataset.pid+'” — paste in a terminal to free :'+t.dataset.port))}
async function load(){const d=await bubble.sys('ports');if(!d){say('could not read ports','bad');return}const was=seen;rows=d.ports;draw();
if(was){const fresh=rows.filter(x=>!was.has(x.port+':'+x.pid));if(fresh.length)bubble.say('Something just started listening on :'+fresh[0].port+' ('+fresh[0].cmd+').')}
seen=new Set(rows.map(x=>x.port+':'+x.pid));if(!$('st').className)say(rows.length+' listening sockets · click a row to copy its kill command')}
q.oninput=draw;$('rf').onclick=load;load();setInterval(load,5000);`),
  },
  {
    tool: 'pulse', sys: true, title: 'System Pulse', emoji: '💓', hue: 350, w: 420, h: 460, keys: ['cpu', 'memory', 'system pulse', 'top'], blurb: 'CPU, memory, top processes',
    html: doc(`canvas{width:100%;height:70px;display:block}.n{font:600 20px ui-monospace,Menlo,monospace}.bar{height:8px;border-radius:8px;background:var(--soft);overflow:hidden;margin-top:6px}.bar i{display:block;height:100%;border-radius:8px;background:linear-gradient(90deg,var(--accent),var(--accent2));transition:width .6s}.two{display:grid;grid-template-columns:1fr 1fr;gap:8px}`,
    `<div class="card"><div class="row" style="justify-content:space-between"><span class="dim">CPU</span><span class="n" id="cpu">–</span></div><canvas id="cv"></canvas></div>
<div class="two"><div class="card"><span class="dim">memory</span><div class="n" id="mem">–</div><div class="bar"><i id="mb"></i></div></div><div class="card"><span class="dim">load · cores</span><div class="n" id="ld">–</div><div class="dim" id="up" style="font-size:11px;margin-top:4px"></div></div></div>
<div class="grow card" style="padding:0"><table><thead><tr><th>process</th><th>cpu%</th><th>mem%</th><th>pid</th></tr></thead><tbody id="tb"></tbody></table></div>`,
    `const hist=[],cv=$('cv'),cx=cv.getContext('2d');let hot=0;function plot(){const w=cv.width=cv.clientWidth*2,h=cv.height=140;cx.clearRect(0,0,w,h);if(hist.length<2)return;const st=getComputedStyle(document.documentElement),a=st.getPropertyValue('--accent');
cx.beginPath();hist.forEach((v,i)=>{const x=w-(hist.length-1-i)*(w/60),y=h-4-v/100*(h-8);i?cx.lineTo(x,y):cx.moveTo(x,y)});cx.strokeStyle=a;cx.lineWidth=3;cx.lineJoin='round';cx.stroke();
cx.lineTo(w,h);cx.lineTo(w-(hist.length-1)*(w/60),h);cx.closePath();const g=cx.createLinearGradient(0,0,0,h);g.addColorStop(0,'rgba(255,120,160,.35)');g.addColorStop(1,'rgba(255,120,160,0)');cx.fillStyle=g;cx.fill()}
async function load(){const d=await bubble.sys('pulse');if(!d)return;hist.push(d.cpu);if(hist.length>60)hist.shift();$('cpu').textContent=d.cpu.toFixed(0)+'%';$('mem').textContent=d.memUsedGb.toFixed(1)+' / '+d.memTotalGb.toFixed(0)+' GB';
$('mb').style.width=(d.memUsedGb/d.memTotalGb*100)+'%';$('ld').textContent=d.load.toFixed(2)+' · '+d.cores;$('up').textContent='up '+(d.uptimeH>48?Math.round(d.uptimeH/24)+' days':d.uptimeH.toFixed(1)+' h');
$('tb').innerHTML=d.procs.map(p=>'<tr data-pid="'+p.pid+'"><td>'+esc(p.cmd)+'</td><td class="mono '+(p.cpu>80?'bad':'')+'">'+p.cpu.toFixed(1)+'</td><td class="mono">'+p.mem.toFixed(1)+'</td><td class="mono dim">'+p.pid+'</td></tr>').join('');
document.querySelectorAll('tbody tr').forEach(t=>t.onclick=()=>bubble.copy('kill '+t.dataset.pid));plot();
hot=d.cpu>85?hot+1:0;if(hot===15)bubble.say('CPU has been pinned above 85% for 30 seconds — '+d.procs[0].cmd+' is the hungriest.')}
load();setInterval(load,2000);addEventListener('resize',plot);`),
  },
  {
    tool: 'git', sys: true, title: 'Git Radar', emoji: '🌿', hue: 95, w: 500, h: 440, keys: ['git', 'repos', 'branches'], blurb: 'every repo: branch, dirty, ahead/behind',
    html: doc(`.d{color:#ffd58a;font-weight:700}.c{color:var(--dim)}.br{color:var(--accent)}`,
    `<div class="row"><input id="q" placeholder="filter repos or branches…" spellcheck="false"><button id="rf">↻</button></div><div id="st"></div>
<div class="grow card" style="padding:0"><table><thead><tr><th>repo</th><th>branch</th><th>changes</th><th>↑↓</th></tr></thead><tbody id="tb"></tbody></table></div>`,
    `let rows=[];const q=$('q');function draw(){const f=q.value.toLowerCase();const r=rows.filter(x=>!f||(x.name+' '+x.branch).toLowerCase().includes(f));
$('tb').innerHTML=r.map((x,i)=>'<tr data-i="'+rows.indexOf(x)+'"><td>'+esc(x.name)+'</td><td class="mono br">'+esc(x.branch)+'</td><td class="mono '+(x.dirty?'d':'c')+'">'+(x.dirty?x.dirty+' file'+(x.dirty>1?'s':''):'clean')+'</td><td class="mono">'+(x.ahead?'<span class=ok>↑'+x.ahead+'</span> ':'')+(x.behind?'<span class=bad>↓'+x.behind+'</span>':'')+(!x.ahead&&!x.behind?'<span class=c>–</span>':'')+'</td></tr>').join('')||'<tr><td colspan=4 class=dim>no repos found</td></tr>';
document.querySelectorAll('tbody tr[data-i]').forEach(t=>t.onclick=()=>{const x=rows[t.dataset.i];copy("cd '"+x.path.replace(/'/g,"'\\\\''")+"'",'“cd '+x.path+'”')})}
async function load(){say('scanning…');const d=await bubble.sys('git');if(!d){say('could not scan','bad');return}rows=d.repos;draw();const dirty=rows.filter(x=>x.dirty).length,un=rows.filter(x=>x.ahead).length;
say(rows.length+' repos in '+d.root+' · '+dirty+' with uncommitted work · '+un+' with unpushed commits · click to copy cd')}
q.oninput=draw;$('rf').onclick=load;load();setInterval(load,60000);`),
  },
];
