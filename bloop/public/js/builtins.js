// Two hand-made starter apps so the desktop is alive before the first wish.
export const BUILTINS = [
  {
    title: 'Notes', emoji: '📝', hue: 48, w: 340, h: 380,
    html: `<!doctype html><html><head><style>
body{display:flex;flex-direction:column;padding:6px 14px 14px;gap:8px}
textarea{flex:1;resize:none;background:var(--soft);border:1px solid var(--line);border-radius:20px;padding:14px 16px;color:var(--ink);font:15px/1.55 inherit;outline:none;transition:box-shadow .3s}
textarea:focus{box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 22%,transparent)}
small{color:var(--dim);font-size:11px;text-align:right;padding-right:6px}
</style></head><body>
<textarea id="t" placeholder="Think out loud…"></textarea><small id="s">saved</small>
<script>
const t=document.getElementById('t'),s=document.getElementById('s');let h;
bubble.load('text').then(v=>{if(v)t.value=v;count()});
function count(){const w=t.value.trim()?t.value.trim().split(/\\s+/).length:0;s.textContent=w+' word'+(w===1?'':'s')+' · saved'}
t.addEventListener('input',()=>{s.textContent='…';clearTimeout(h);h=setTimeout(()=>{bubble.save('text',t.value);count()},350)});
</script></body></html>`,
  },
  {
    title: 'Breathe', emoji: '🌬️', hue: 190, w: 300, h: 340,
    html: `<!doctype html><html><head><style>
body{display:grid;place-items:center;text-align:center}
.o{width:min(46vw,46vh);aspect-ratio:1;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:clamp(13px,4vw,18px);
background:radial-gradient(circle at 32% 26%,#fff 0 5%,rgba(255,255,255,.25) 15%,color-mix(in srgb,var(--accent) 30%,transparent) 55%,color-mix(in srgb,var(--accent2) 55%,transparent));
box-shadow:0 0 60px color-mix(in srgb,var(--accent) 50%,transparent),inset 0 0 30px rgba(255,255,255,.4);transition:transform 4s cubic-bezier(.4,0,.2,1)}
button{margin-top:18px;border:1px solid var(--line);background:var(--soft);color:var(--ink);padding:8px 20px;border-radius:999px;font:inherit;cursor:pointer}
p{color:var(--dim);font-size:12px;margin:10px 0 0}
</style></head><body><div><div class="o" id="o">ready</div><button id="b">Begin</button><p id="p">4 in · 4 hold · 6 out</p></div>
<script>
const o=document.getElementById('o'),b=document.getElementById('b'),p=document.getElementById('p');let run=false,n=0,total=0,gen=0;
bubble.load('total').then(v=>{total=v||0;if(total)p.textContent=total+' calm breaths so far'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function loop(){const me=++gen;const run_=()=>run&&me===gen;while(run_()){o.style.transitionDuration='4s';o.style.transform='scale(1.45)';o.textContent='in';await wait(4000);if(!run_())break;
o.textContent='hold';await wait(4000);if(!run_())break;o.style.transitionDuration='6s';o.style.transform='scale(1)';o.textContent='out';await wait(6000);if(me!==gen)return;
n++;total++;bubble.save('total',total);p.textContent=n+' this session · '+total+' total';if(n===5){bubble.pop();bubble.say('Five slow breaths. Your shoulders just dropped an inch.')}}
if(me!==gen)return;o.style.transform='scale(1)';o.textContent='ready'}
b.onclick=()=>{run=!run;b.textContent=run?'Pause':'Begin';if(run)loop()};
</script></body></html>`,
  },
];
