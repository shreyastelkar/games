// Two WebGL layers: `back` (aurora wallpaper + ambient soap bubbles, behind windows)
// and `front` (pets + particle effects, above windows).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const CAM_Z = 12, FOV = 50;
const TAN = Math.tan((FOV / 2) * Math.PI / 180);
export const mouse = { x: innerWidth / 2, y: innerHeight / 2, moved: 0 };
const frameCbs = [];
export const onFrame = (cb) => frameCbs.push(cb);
export const offFrame = (cb) => { const i = frameCbs.indexOf(cb); if (i >= 0) frameCbs.splice(i, 1); };

let W = innerWidth, H = innerHeight;
let back, front, camera, backScene, bgMat, bubbleGroup;
export let frontScene;
const uTime = { value: 0 };

/** px per world unit on the z=0 plane */
export const pxPerUnit = () => H / (2 * CAM_Z * TAN);
export function screenToWorld(x, y, z = 0) {
  const k = (CAM_Z - z) / CAM_Z / pxPerUnit();
  return new THREE.Vector3((x - W / 2) * k, -(y - H / 2) * k, z);
}

// ---------- wallpaper ----------
const BG_FRAG = `
precision highp float;
uniform float uTime; uniform float uVeil; uniform vec2 uRes; uniform vec2 uMouse; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
void main(){
  vec2 p=(gl_FragCoord.xy-.5*uRes)/uRes.y; float t=uTime*.045;
  vec2 q=vec2(fbm(p*1.2+vec2(t,-t)), fbm(p*1.2+vec2(5.2-t,1.3+t)));
  float n=fbm(p*1.4+q*1.7+t);
  vec3 col=mix(c1, c2, smoothstep(.3,.66,n));
  col+=c2*.25*smoothstep(.2,.8,q.y);
  col=mix(col, c3, smoothstep(.42,.78,fbm(p*2.1+q*2.2-t))*.62);
  float rays=pow(max(0., sin((p.x+p.y*.45)*5.+q.x*4.+t*3.)), 6.)*smoothstep(-.6,.6,p.y);
  col+=c3*rays*.07;
  col+=mix(c2,c3,.5)*.22*smoothstep(.55,0.,length(p-uMouse));
  col*=1.12-.3*dot(p,p);
  col+=(hash(gl_FragCoord.xy+uTime)-.5)*.018;
  gl_FragColor=vec4(col*uVeil,uVeil);
}`;

// ---------- soap bubble shader (thin-film iridescence, faked with a cosine palette) ----------
const BUB_VERT = `
uniform float uTime; uniform float uSeed; uniform float uWob;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){
  vec3 p=position;
  float w=sin(p.x*3.+uTime*1.3+uSeed)*sin(p.y*3.4+uTime*1.1+uSeed*2.)*sin(p.z*2.8+uTime*.9);
  p+=normal*w*uWob;
  vec4 mv=modelViewMatrix*vec4(p,1.);
  vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); vP=position;
  gl_Position=projectionMatrix*mv;
}`;
const BUB_FRAG = `
precision highp float;
uniform float uTime; uniform float uSeed; uniform float uAlpha; uniform vec3 uTint;
varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){
  vec3 N=normalize(vN); float f=1.-max(dot(N,vV),0.); float fres=pow(f,2.2);
  vec3 film=.5+.5*cos(6.2831*(f*1.5+vP.y*.3+vP.x*.12+uTime*.05+uSeed+vec3(0.,.33,.67)));
  vec3 col=mix(uTint, film, .72);
  vec3 L1=normalize(vec3(-.5,.7,.6)); float s1=pow(max(dot(reflect(-L1,N),vV),0.),70.);
  vec3 L2=normalize(vec3(.6,-.5,.5)); float s2=pow(max(dot(reflect(-L2,N),vV),0.),18.)*.22;
  float a=fres*.9+.035+s1+s2;
  gl_FragColor=vec4(col*(fres*1.25+.2)+vec3(s1+s2), a*uAlpha);
}`;

const bubbleGeo = new THREE.SphereGeometry(1, 40, 28);
export function makeBubbleMaterial(tint = '#bfe8ff', wob = 0.05) {
  return new THREE.ShaderMaterial({
    vertexShader: BUB_VERT, fragmentShader: BUB_FRAG, transparent: true, depthWrite: false,
    uniforms: { uTime, uSeed: { value: Math.random() * 10 }, uAlpha: { value: 1 }, uWob: { value: wob }, uTint: { value: new THREE.Color(tint) } },
  });
}

const bubbles = [];
function halfH(z) { return (CAM_Z - z) * TAN; }
function spawnBubble(b, anywhere) {
  b.z = -9 + Math.random() * 9.2;
  b.r = 0.14 + Math.pow(Math.random(), 2.2) * 0.85;
  const hh = halfH(b.z), hw = hh * (W / H);
  b.x = (Math.random() * 2 - 1) * hw;
  b.y = anywhere ? (Math.random() * 2 - 1) * hh : -hh - b.r - Math.random() * 2;
  b.vx = 0; b.vy = 0;
  b.rise = 0.1 + Math.random() * 0.28;
  b.phase = Math.random() * 6.28;
  b.grow = anywhere ? 1 : 0;
  b.alive = true;
  b.mesh.visible = true;
}
export function setDensity(n) {
  while (bubbles.length < n) {
    const mesh = new THREE.Mesh(bubbleGeo, makeBubbleMaterial());
    const b = { mesh }; bubbleGroup.add(mesh); spawnBubble(b, true); bubbles.push(b);
  }
  while (bubbles.length > n) { const b = bubbles.pop(); bubbleGroup.remove(b.mesh); b.mesh.material.dispose(); }
}

/** Try to pop an ambient bubble under screen point. Returns {x,y,r} in px or null. */
export function popAt(x, y) {
  let best = null;
  for (const b of bubbles) {
    if (!b.alive) continue;
    const k = pxPerUnit() * CAM_Z / (CAM_Z - b.z);
    const sx = W / 2 + (b.x + bubbleGroup.position.x) * k, sy = H / 2 - (b.y + bubbleGroup.position.y) * k, sr = b.r * k;
    if (Math.hypot(sx - x, sy - y) < sr + 6 && (!best || b.z > best.b.z)) best = { b, x: sx, y: sy, r: sr };
  }
  if (!best) return null;
  best.b.alive = false; best.b.mesh.visible = false; best.b.respawn = uTime.value + 2 + Math.random() * 5;
  burst(best.x, best.y, { n: Math.min(46, 10 + best.r * 0.5), speed: 60 + best.r * 2.2, hue: Math.random() * 360, ring: best.r });
  return best;
}

// ---------- particles (front layer) ----------
const MAXP = 1400;
const P = { n: 0, x: new Float32Array(MAXP), y: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP),
  life: new Float32Array(MAXP), max: new Float32Array(MAXP), size: new Float32Array(MAXP), ax: new Float32Array(MAXP), ay: new Float32Array(MAXP), ak: new Float32Array(MAXP), grav: new Float32Array(MAXP) };
let pGeo, pPos, pCol, pSize;
const tmpC = new THREE.Color();
function emit(x, y, vx, vy, life, size, hue, opt = {}) {
  let i = P.n < MAXP ? P.n++ : (Math.random() * MAXP) | 0;
  P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = P.max[i] = life; P.size[i] = size;
  P.ax[i] = opt.ax || 0; P.ay[i] = opt.ay || 0; P.ak[i] = opt.ak || 0; P.grav[i] = opt.grav ?? 60;
  tmpC.setHSL(((hue % 360) + 360) % 360 / 360, 0.95, opt.light ?? 0.72);
  pCol[i * 3] = tmpC.r; pCol[i * 3 + 1] = tmpC.g; pCol[i * 3 + 2] = tmpC.b;
}
/** Burst of droplets at a screen point (px). */
export function burst(x, y, { n = 24, speed = 160, hue = 200, spread = 60, ring = 0, size = 9, grav = 60 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, s = speed * (0.35 + Math.random() * 0.9);
    emit(x + Math.cos(a) * ring, y + Math.sin(a) * ring, Math.cos(a) * s, Math.sin(a) * s, 0.5 + Math.random() * 0.7, size * (0.4 + Math.random()), hue + (Math.random() - 0.5) * spread, { grav });
  }
}
/** Sparkle trail (used while drawing with the mouse). */
export function sparkle(x, y, hue = 190, n = 2) {
  for (let i = 0; i < n; i++) emit(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 40, -20 - Math.random() * 50, 0.6 + Math.random() * 0.6, 4 + Math.random() * 7, hue + Math.random() * 90, { grav: -30 });
}
/** Continuous vortex sucking droplets into a point. Returns stop(). */
export function vortex(getPoint, hue = 200) {
  let on = true;
  const tick = () => {
    if (!on) return;
    const { x, y, r } = getPoint();
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.283, d = r * (0.9 + Math.random() * 0.7);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      emit(px, py, -Math.sin(a) * 190, Math.cos(a) * 190, 1.1, 5 + Math.random() * 8, hue + Math.random() * 120, { ax: x, ay: y, ak: 5.5, grav: 0 });
    }
  };
  frameCbs.push(tick);
  return () => { on = false; const i = frameCbs.indexOf(tick); if (i >= 0) frameCbs.splice(i, 1); };
}

// ---------- theme ----------
const theme = { cur: ['#0d1036', '#1b6b97', '#e889cf'].map((c) => new THREE.Color(c)), target: null };
// veil = how much of the aurora wallpaper is painted (1 in a browser tab; 0 on the real desktop until summoned)
const veil = { value: 1 }; let veilTarget = 1;
export const look = { bubbleAlpha: 1 };
export function setVeil(v, instant) { veilTarget = v; if (instant) veil.value = v; }
export function setTheme(c1, c2, c3, instant) {
  theme.target = [c1, c2, c3].map((c) => new THREE.Color(c));
  if (instant) theme.cur.forEach((c, i) => c.copy(theme.target[i]));
}

// ---------- init / loop ----------
export function init() {
  camera = new THREE.PerspectiveCamera(FOV, W / H, 0.1, 100);
  camera.position.z = CAM_Z;

  back = new THREE.WebGLRenderer({ canvas: document.getElementById('back'), antialias: true, alpha: true });
  front = new THREE.WebGLRenderer({ canvas: document.getElementById('front'), antialias: true, alpha: true });
  for (const r of [back, front]) { r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(W, H, false); }
  front.setClearColor(0x000000, 0); back.setClearColor(0x000000, 0);
  

  backScene = new THREE.Scene();
  bgMat = new THREE.ShaderMaterial({
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,.999,1.); }', fragmentShader: BG_FRAG, depthTest: false, depthWrite: false,
    uniforms: { uTime, uVeil: veil, uRes: { value: new THREE.Vector2() }, uMouse: { value: new THREE.Vector2() }, c1: { value: theme.cur[0] }, c2: { value: theme.cur[1] }, c3: { value: theme.cur[2] } },
  });
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat);
  bg.frustumCulled = false; bg.renderOrder = -1;
  backScene.add(bg);
  bubbleGroup = new THREE.Group();
  backScene.add(bubbleGroup);

  frontScene = new THREE.Scene();
  frontScene.environment = new THREE.PMREMGenerator(front).fromScene(new RoomEnvironment(), 0.04).texture;
  frontScene.add(new THREE.HemisphereLight(0xffffff, 0x554488, 0.55));
  const key = new THREE.DirectionalLight(0xffffff, 1.1); key.position.set(-3, 5, 6); frontScene.add(key);

  pGeo = new THREE.BufferGeometry();
  pPos = new Float32Array(MAXP * 3); pCol = new Float32Array(MAXP * 3); pSize = new Float32Array(MAXP);
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, vertexColors: true,
    uniforms: { uDpr: { value: Math.min(devicePixelRatio, 2) } },
    vertexShader: 'attribute float aSize; uniform float uDpr; varying vec3 vC; void main(){ vC=color; gl_PointSize=aSize*uDpr; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'precision highp float; varying vec3 vC; void main(){ vec2 d=gl_PointCoord-.5; float r=length(d)*2.; if(r>1.) discard; float ring=smoothstep(.55,.9,r)*(1.-smoothstep(.9,1.,r)); float glint=smoothstep(.35,0.,length(d+vec2(.16,.16))*2.5); float a=ring*.9+glint*.9+.14*(1.-r); gl_FragColor=vec4(vC*a+glint*.5, a); }',
  });
  const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; points.renderOrder = 10;
  frontScene.add(points);

  addEventListener('resize', resize); resize();
  addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.moved = performance.now(); }, { passive: true });

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    uTime.value += dt;
    step(dt);
    for (const cb of frameCbs.slice()) cb(dt, uTime.value);
    back.render(backScene, camera);
    front.render(frontScene, camera);
  };
  requestAnimationFrame(loop);
}

function resize() {
  W = innerWidth; H = innerHeight;
  camera.aspect = W / H; camera.updateProjectionMatrix();
  back.setSize(W, H, false); front.setSize(W, H, false);
  bgMat.uniforms.uRes.value.set(W * back.getPixelRatio(), H * back.getPixelRatio());
}

function step(dt) {
  const t = uTime.value;
  veil.value += (veilTarget - veil.value) * Math.min(1, dt * 5);
  if (theme.target) theme.cur.forEach((c, i) => c.lerp(theme.target[i], 1 - Math.exp(-dt * 1.6)));
  bgMat.uniforms.uMouse.value.set((mouse.x - W / 2) / H, -(mouse.y - H / 2) / H);
  // parallax
  bubbleGroup.position.x += ((-(mouse.x / W - 0.5) * 0.7) - bubbleGroup.position.x) * dt * 2;
  bubbleGroup.position.y += (((mouse.y / H - 0.5) * 0.5) - bubbleGroup.position.y) * dt * 2;

  for (const b of bubbles) {
    if (!b.alive) { if (t > b.respawn) spawnBubble(b, false); continue; }
    const m = screenToWorld(mouse.x, mouse.y, b.z);
    const dx = b.x + bubbleGroup.position.x - m.x, dy = b.y + bubbleGroup.position.y - m.y, d = Math.hypot(dx, dy) || 1;
    const reach = b.r + 1.5;
    if (d < reach) { const f = (1 - d / reach) * 9; b.vx += (dx / d) * f * dt; b.vy += (dy / d) * f * dt; }
    b.vx *= 1 - dt * 1.4; b.vy *= 1 - dt * 1.4;
    b.x += (b.vx + Math.sin(t * 0.5 + b.phase) * 0.12) * dt;
    b.y += (b.vy + b.rise) * dt;
    b.grow = Math.min(1, b.grow + dt * 0.8);
    const hh = halfH(b.z), hw = hh * (W / H);
    if (b.y > hh + b.r + 0.5 || Math.abs(b.x) > hw + b.r + 2) spawnBubble(b, false);
    const s = b.r * (0.3 + 0.7 * b.grow) * (1 + Math.sin(t * 1.7 + b.phase) * 0.025);
    b.mesh.position.set(b.x, b.y, b.z); b.mesh.scale.setScalar(s);
    b.mesh.material.uniforms.uAlpha.value = look.bubbleAlpha * b.grow * THREE.MathUtils.clamp(1.25 + b.z * 0.07, 0.45, 1);
  }

  // particles
  const k = 1 / pxPerUnit();
  for (let i = 0; i < P.n; i++) {
    P.life[i] -= dt;
    if (P.life[i] <= 0) { // swap-remove
      const j = --P.n;
      for (const key of ['x', 'y', 'vx', 'vy', 'life', 'max', 'size', 'ax', 'ay', 'ak', 'grav']) P[key][i] = P[key][j];
      pCol[i * 3] = pCol[j * 3]; pCol[i * 3 + 1] = pCol[j * 3 + 1]; pCol[i * 3 + 2] = pCol[j * 3 + 2];
      i--; continue;
    }
    if (P.ak[i]) { P.vx[i] += (P.ax[i] - P.x[i]) * P.ak[i] * dt; P.vy[i] += (P.ay[i] - P.y[i]) * P.ak[i] * dt; }
    P.vy[i] += P.grav[i] * dt;
    P.vx[i] *= 1 - dt * 1.2; P.vy[i] *= 1 - dt * 1.2;
    P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt;
    pPos[i * 3] = (P.x[i] - W / 2) * k; pPos[i * 3 + 1] = -(P.y[i] - H / 2) * k; pPos[i * 3 + 2] = 0;
    const lf = P.life[i] / P.max[i];
    pSize[i] = P.size[i] * Math.min(1, lf * 2.2) * (0.6 + 0.4 * Math.sin(lf * 3.14));
  }
  pGeo.setDrawRange(0, P.n);
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true; pGeo.attributes.aSize.needsUpdate = true;
}
