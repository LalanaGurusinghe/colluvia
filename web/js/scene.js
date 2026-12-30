// The 3D map: puts together the land, the weather, one column per division, the lights and the camera.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { EffectComposer } from '../vendor/post/EffectComposer.js';
import { RenderPass } from '../vendor/post/RenderPass.js';
import { UnrealBloomPass } from '../vendor/post/UnrealBloomPass.js';
import { OutputPass } from '../vendor/post/OutputPass.js';
import { loadLand, buildLand, X, Z } from './land.js';
import { makeField, makeRain, CloudPass, KEEP } from './weather.js';

const LEVEL = ['#94a6a2', '#e3b505', '#e2711d', '#b3202a'].map(c => new THREE.Color(c)), TALL = 3.5;
const LOOK = {
  day: { sky: ['#f1f6f4', '#bdd1d1'], sun: '#fff5e6', sunPower: 3.0, hemi: ['#e6f2f6', '#8a9a80'], hemiPower: 1.25, env: 0.55, deep: '#1f6f86', shallow: '#7fc4bd', lit: '#ffffff', shade: '#8fa5ae', rain: [0.08, 0.3, 0.42, 0.5], ink: '#17302c', glow: 0.12, disc: 0.12, bloom: 0.1, over: 0.97, ground: 0.2, ramp: [[0, '#ffffff'], [0.25, '#d9a3ca'], [0.5, '#a03f86'], [0.75, '#4d123c']] },
  night: { sky: ['#13222b', '#34525a'], sun: '#a8c8ea', sunPower: 1.7, hemi: ['#6d97a8', '#1b2a27'], hemiPower: 0.95, env: 0.4, deep: '#0b3547', shallow: '#2c7480', lit: '#a9bfce', shade: '#33475a', rain: [0.62, 0.8, 0.9, 0.42], ink: '#dcebe7', glow: 1.15, disc: 0.75, bloom: 0.42, over: 0.72, ground: 0.45, ramp: [[0, '#7f9691'], [0.25, '#a5699d'], [0.5, '#dd62b6'], [0.75, '#ff9bd6']] },
};
const TIER = { high: { ratio: 1.75, steps: 26, cloud: 0.5, shadow: 4096, samples: 4 }, medium: { ratio: 1.15, steps: 15, cloud: 0.34, shadow: 2048, samples: 2 }, light: { ratio: 1, shadow: 1024 } };

function gradient(stops, w, h, down) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), f = g.createLinearGradient(0, 0, down ? 0 : w, down ? h : 0); stops.forEach(([a, k]) => f.addColorStop(a, k)); g.fillStyle = f; g.fillRect(0, 0, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export async function createScene({ canvas, labels, divisions, onPick, onLost, onTier, reduced, look = 'day', graphics = 'auto' }) {
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); onLost(); });
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const L = await loadLand(divisions), field = makeField(divisions, L.box);
  const U = { time: { value: 0 }, wetOn: { value: 1 }, field: { value: field.tex }, deep: { value: new THREE.Color() }, shallow: { value: new THREE.Color() }, sun: { value: new THREE.Vector3(-9, 9.5, -4).normalize() }, cloudLit: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() }, ground: { value: 0.2 }, ramp: { value: null }, glow: { value: 0 }, disc: { value: 0 }, thin: { value: 1 }, ink: { value: new THREE.Color() } };

  const scene = new THREE.Scene(), world = new THREE.Group(); scene.add(world);
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 120), controls = new OrbitControls(camera, canvas), HOME = { t: new THREE.Vector3(0, 0, 0.4), r: 39, phi: 0.92, theta: -0.42 };
  Object.assign(controls, { enableDamping: !reduced, dampingFactor: 0.07, minDistance: 7, maxDistance: 54, minPolarAngle: 0.05, maxPolarAngle: 1.36, enablePan: false, zoomSpeed: 0.7, autoRotateSpeed: 0.45 });
  const place = v => { controls.target.copy(v.t); camera.position.setFromSphericalCoords(v.r, v.phi, v.theta).add(v.t); }, view = () => { const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)); return { t: controls.target.clone(), r: s.radius, phi: s.phi, theta: s.theta }; };
  place(reduced ? HOME : { ...HOME, r: 52, phi: 0.5, theta: -1.15 });

  const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); scene.add(hemi, sun);
  sun.position.copy(U.sun.value).multiplyScalar(26); sun.castShadow = true; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 5, far: 48 });
  const land = buildLand(L, U); world.add(land.group);

  // ---- columns, discs, and rings where a warning really went up -------------------------------
  const N = divisions.length, spot = divisions.map(d => new THREE.Vector3(X(d.lon), L.at(d.lon, d.lat), Z(d.lat)));
  const risk = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage), rose = new THREE.InstancedBufferAttribute(new Float32Array(N), 1), level = new Uint8Array(N);
  const now = risk.array, goal = new Float32Array(N), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), tall = v => 0.05 + v * TALL;
  const cap = Array.from({ length: 7 }, (_, i) => new THREE.Vector2(0.095 - 0.035 * (1 - Math.cos(i / 6 * Math.PI / 2)), 1 + 0.035 * Math.sin(i / 6 * Math.PI / 2)));
  const cg = new THREE.LatheGeometry([new THREE.Vector2(0.095, 0), ...cap, new THREE.Vector2(0, 1.035)], 20); cg.setAttribute('risk', risk);
  const grow = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float risk; varying float vR, vY;').replace('#include <begin_vertex>', `#include <begin_vertex>\nfloat tall = .05 + risk * ${TALL}; vR = risk; vY = min(1., position.y); transformed.y = position.y <= 1. ? position.y * tall : tall + position.y - 1.;`); };
  const cm = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.05 });
  cm.onBeforeCompile = s => {
    Object.assign(s.uniforms, U); grow(s);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vR, vY; uniform sampler2D ramp; uniform float glow, thin;')
      .replace('#include <color_fragment>', 'vec3 tint = texture2D(ramp, vec2(vR, .5)).rgb; diffuseColor.rgb = tint;')
      .replace('#include <emissivemap_fragment>', 'float edge = pow(1. - abs(dot(normalize(normal), normalize(vViewPosition))), 2.5); totalEmissiveRadiance += tint * glow * (.12 + smoothstep(.05, .7, vR)) * (.25 + .75 * vY) + mix(tint, vec3(1.), .5) * edge * .12;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. - .88 * thin;');        // tells the cloud layer to stay thin in front of the data
  };
  const columns = new THREE.InstancedMesh(cg, cm, N); columns.castShadow = columns.receiveShadow = true;
  columns.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); columns.customDepthMaterial.onBeforeCompile = grow;
  const dm = new THREE.MeshStandardMaterial({ roughness: 0.4 });
  dm.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float disc, thin;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * disc;').replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1. - .75 * thin;'); };
  const discs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.19, 0.21, 0.07, 28), dm, N); discs.castShadow = discs.receiveShadow = true;
  const hits = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.21, 0.21, 1, 6).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ visible: false }), N);
  const rg = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2); rg.setAttribute('rose', rose);
  const rings = new THREE.InstancedMesh(rg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, ...KEEP, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, uniforms: U,
    vertexShader: 'attribute float rose; varying vec2 v; varying float on; void main(){ v = uv * 2. - 1.; on = rose; gl_Position = rose > 0. ? projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.) : vec4(2., 2., 2., 1.); }',
    fragmentShader: 'varying vec2 v; varying float on; uniform float time; uniform vec3 ink; void main(){ float d = length(v), a = 0.; for (int i = 0; i < 2; i++){ float f = fract(time * .35 + float(i) * .5); a += (1. - smoothstep(0., .055, abs(d - .25 - f * .7))) * (1. - f); } gl_FragColor = vec4(ink, a * .85);\n#include <colorspace_fragment>\n }' }), N);
  for (const m of [columns, discs, hits, rings]) { m.frustumCulled = false; world.add(m); }
  spot.forEach((p, i) => { columns.setMatrixAt(i, M.compose(p, Q, V.set(1, 1, 1))); rings.setMatrixAt(i, M.compose(V.copy(p).setY(p.y + 0.06), Q, new THREE.Vector3(1, 1, 1))); });
  rings.renderOrder = 1; columns.renderOrder = discs.renderOrder = 2;
  const placeHits = () => { spot.forEach((p, i) => hits.setMatrixAt(i, M.compose(p, Q, V.set(1, tall(now[i]) + 0.25, 1)))); hits.instanceMatrix.needsUpdate = true; hits.boundingSphere = null; };
  function placeDiscs() { spot.forEach((p, i) => { const s = level[i] ? 1 : 0.7; discs.setMatrixAt(i, M.compose(V.copy(p).setY(p.y + 0.03), Q, new THREE.Vector3(s, 1, s))); discs.setColorAt(i, LEVEL[level[i]]); }); discs.instanceMatrix.needsUpdate = discs.instanceColor.needsUpdate = true; }

  // ---- a glass rain gauge around the chosen division: the full tube is 100% -------------------
  const gauge = new THREE.Group(), GT = tall(1), glass = (g, order) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...KEEP, uniforms: U,
    vertexShader: 'varying vec3 n, e; varying float y; void main(){ vec4 q = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); e = normalize(-q.xyz); y = uv.y; gl_Position = projectionMatrix * q; }',
    fragmentShader: 'varying vec3 n, e; varying float y; uniform vec3 cloudLit, ink; void main(){ vec3 m = normalize(n); float f = pow(1. - abs(dot(m, e)), 1.8), shine = smoothstep(.06, 0., abs(m.x + .55)) * .75 + smoothstep(.03, 0., abs(m.x - .7)) * .4; gl_FragColor = vec4(mix(cloudLit, ink, f * .5), clamp(.02 + f * .55 + shine * .8, 0., .85));\n#include <colorspace_fragment>\n }' })); m.renderOrder = order; return m; };
  gauge.add(glass(new THREE.LatheGeometry([[0.2, 0], [0.2, GT], [0.25, GT + 0.12]].map(p => new THREE.Vector2(...p)), 40), 4));
  const tickM = new THREE.MeshBasicMaterial({ color: '#17302c' });
  for (const f of [0.25, 0.5, 0.75, 1]) { const t = new THREE.Mesh(new THREE.TorusGeometry(0.2, f % 0.5 ? 0.006 : 0.011, 6, 40).rotateX(Math.PI / 2), tickM); t.position.y = tall(f); t.renderOrder = 4; gauge.add(t); }
  const foot = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.34, 44).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#17302c', depthTest: false, transparent: true })); foot.position.y = 0.07; foot.renderOrder = 1; gauge.add(foot); world.add(gauge);

  const rain = makeRain(divisions, L, U, 7000); world.add(rain);

  // ---- day or night ---------------------------------------------------------------------------
  const pm = new THREE.PMREMGenerator(renderer);
  let P, overcast = 0;
  function setLook(name) {
    P = LOOK[name];
    scene.background?.dispose(); scene.background = gradient([[0, P.sky[0]], [1, P.sky[1]]], 4, 256, true);
    const sky = new THREE.Scene(), ball = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, map: gradient([[0, P.sky[0]], [0.5, P.sky[0]], [0.56, P.sky[1]], [1, P.hemi[1]]], 4, 128, true) })), lamp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(P.sun).multiplyScalar(name === 'day' ? 14 : 6) }));
    lamp.position.copy(U.sun.value).multiplyScalar(8); sky.add(ball, lamp); scene.environment?.dispose(); scene.environment = pm.fromScene(sky, 0.02).texture;
    scene.environmentIntensity = P.env; hemi.color.set(P.hemi[0]); hemi.groundColor.set(P.hemi[1]); sun.color.set(P.sun);
    U.deep.value.set(P.deep); U.shallow.value.set(P.shallow); U.cloudLit.value.set(P.lit); U.cloudShade.value.set(P.shade); U.rainColour.value.set(...P.rain); U.ground.value = P.ground; U.glow.value = P.glow; U.disc.value = P.disc; U.ink.value.set(P.ink);
    U.ramp.value?.dispose(); U.ramp.value = gradient(P.ramp, 256, 1); land.borders.material.color.set(P.ink); tickM.color.set(P.ink); foot.material.color.set(P.ink);
    if (bloom) { bloom.strength = P.bloom; bloom.threshold = P.over; }
    light(); dirty = true;
  }
  const light = () => { sun.intensity = P.sunPower * (1 - overcast * 0.5); hemi.intensity = P.hemiPower * (1 - overcast * 0.12); };

  // ---- picture quality ------------------------------------------------------------------------
  let composer, bloom, tier, size = { w: 1, h: 1 }, free = { left: 0, right: 0, top: 0, bottom: 0 };
  function setTier(name) {
    tier = name; const T = TIER[name];
    composer?.passes.forEach(p => p.dispose?.()); composer?.dispose(); composer = bloom = null;
    renderer.setPixelRatio(Math.min(devicePixelRatio, T.ratio));
    sun.shadow.mapSize.set(T.shadow, T.shadow); sun.shadow.map?.dispose(); sun.shadow.map = null; renderer.shadowMap.needsUpdate = true;
    if (T.steps) {
      const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: T.samples, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
      composer = new EffectComposer(renderer, target); composer.setPixelRatio(renderer.getPixelRatio());
      composer.addPass(new RenderPass(scene, camera)); composer.addPass(new CloudPass(camera, U, T.steps, T.cloud));
      composer.addPass(bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), P?.bloom ?? 0.1, 0.5, P?.over ?? 1)); composer.addPass(new OutputPass());
    }
    U.thin.value = composer ? 1 : 0; rings.material.blendDstAlpha = composer ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;     // the mask is only for the cloud layer
    onTier?.(name); times = []; since = performance.now(); resize();
  }

  // ---- labels ---------------------------------------------------------------------------------
  const tag = (cls, html = '') => { const e = document.createElement('span'); e.className = cls; e.innerHTML = html; labels.append(e); return e; };
  const districts = [...new Set(divisions.map(d => d.district))].map(name => {
    const m = divisions.filter(d => d.district === name), lon = m.reduce((a, d) => a + d.lon, 0) / m.length, lat = m.reduce((a, d) => a + d.lat, 0) / m.length;
    return { el: tag('place', name), at: new THREE.Vector3(X(lon), L.at(lon, lat) + 0.1, Z(lat)) };
  });
  const marks = [0.5, 1].map(f => [tag('mark', f * 100 + '%'), f]), chosen = tag('tag'), hovered = tag('tag hover');
  let sel = 0, over = -1; const O = new THREE.Vector3();
  function put(el, v, dx, dy, px = 0) {
    O.copy(v).project(camera);
    const x = (O.x + 1) / 2 * size.w + px, y = (1 - O.y) / 2 * size.h, ok = O.z < 1 && x > free.left + 6 && x < size.w - free.right - 6 && y > free.top + 30 && y < size.h - free.bottom - 10;
    el.style.visibility = ok ? 'visible' : 'hidden';
    if (ok) el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(${dx},${dy})`;
    return ok ? [x, y] : null;
  }
  const words = i => `${divisions[i].name}<b>${level[i] === 3 ? 'Red' : goal[i] >= 0.01 ? Math.round(goal[i] * 100) + '%' : 'under 1%'}</b>`;
  function drawLabels() {
    const side = V.setFromMatrixColumn(camera.matrixWorld, 0).clone(), s = put(chosen, V.copy(spot[sel]).setY(spot[sel].y + tall(now[sel])).addScaledVector(side, 0.32), '0', '-50%');
    if (over >= 0 && over !== sel) put(hovered, V.copy(spot[over]).setY(spot[over].y + tall(now[over]) + 0.14), '-50%', '-100%'); else hovered.style.visibility = 'hidden';
    const used = [];
    for (const [el, f] of marks) { const p = put(el, V.copy(spot[sel]).setY(spot[sel].y + tall(f)).addScaledVector(side, -0.28), '-100%', '-50%'); if (p) used.push(p); }
    for (const d of districts) {
      const p = put(d.el, d.at, '-50%', '0');
      if (!p) continue;
      if ((s && p[0] > s[0] - 60 && p[0] < s[0] + 190 && Math.abs(p[1] - s[1]) < 26) || used.some(q => Math.abs(q[0] - p[0]) < 74 && Math.abs(q[1] - p[1]) < 17)) d.el.style.visibility = 'hidden'; else used.push(p);
    }
  }

  // ---- picking --------------------------------------------------------------------------------
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(); let down = null;
  function find(e) { const b = canvas.getBoundingClientRect(); mouse.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(mouse, camera); return ray.intersectObject(hits)[0]?.instanceId ?? -1; }
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || e.buttons) return; const i = find(e); if (i !== over) { over = i; canvas.classList.toggle('over', i >= 0); if (i >= 0) hovered.innerHTML = words(i); dirty = true; } });
  canvas.addEventListener('pointerleave', () => { over = -1; dirty = true; });
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; fly = null; });
  canvas.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { const i = find(e); if (i >= 0) onPick(i); } down = null; });
  canvas.addEventListener('wheel', () => { fly = null; }, { passive: true });

  // ---- camera moves and the frame loop --------------------------------------------------------
  let dirty = true, fly = null, weather = !reduced, visible = true, rise = reduced ? 1 : 0, last = performance.now(), times = [], since = performance.now();
  const smooth = x => x * x * (3 - 2 * x);
  function go(v, time = 1.1) {
    const a = view(), b = { t: v.t ?? a.t, r: Math.min(controls.maxDistance, Math.max(controls.minDistance, v.r ?? a.r)), phi: Math.min(controls.maxPolarAngle, Math.max(0.06, v.phi ?? a.phi)), theta: v.theta ?? a.theta };
    b.theta = a.theta + Math.atan2(Math.sin(b.theta - a.theta), Math.cos(b.theta - a.theta));
    if (reduced) { place(b); dirty = true; } else fly = { a, b, f: 0, time };
  }
  function resize(space) {
    if (space) free = { left: 0, right: 0, top: 0, bottom: 0, ...space };
    size = { w: canvas.clientWidth, h: canvas.clientHeight };
    renderer.setSize(size.w, size.h, false); composer?.setSize(size.w, size.h);
    camera.aspect = size.w / size.h; camera.fov = (size.w - free.left - free.right) / (size.h - free.top - free.bottom) < 1.05 ? 38 : 28;
    camera.setViewOffset(size.w, size.h, (free.right - free.left) / 2, (free.bottom - free.top) / 2, size.w, size.h); camera.updateProjectionMatrix(); dirty = true;
  }
  controls.addEventListener('change', () => { dirty = true; });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; last = performance.now(); }).observe(canvas);

  function frame(t) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) { last = t; return; }
    const real = Math.min(0.5, (t - last) / 1000), dt = Math.min(0.05, real), alive = weather; last = t;
    if (graphics === 'auto' && tier !== 'light' && alive && t > since + 4000) {                     // judge by the typical frame, so one stutter does not count
      times.push(real);
      if (times.length === 60 || (times.length > 4 && times.length * times[0] > 4)) { const mid = times.sort((x, y) => x - y)[times.length >> 1]; times = []; if (mid > 0.034) setTier(tier === 'high' ? 'medium' : 'light'); }
    }
    if (rise < 1) { rise = Math.min(1, rise + real / 1.8); world.scale.y = Math.max(0.02, smooth(rise)); dirty = renderer.shadowMap.needsUpdate = true; }
    let moving = false; const k = reduced ? 1 : 1 - Math.exp(-dt * 7);
    for (let i = 0; i < N; i++) { const d = goal[i] - now[i]; if (Math.abs(d) > 0.0008) { now[i] += d * k; moving = true; } else now[i] = goal[i]; }
    if (moving) { risk.needsUpdate = true; placeHits(); dirty = renderer.shadowMap.needsUpdate = true; }
    if (field.moving) { field.step(reduced ? 1 : 1 - Math.exp(-dt * 5)); overcast = Math.min(1, field.mean * 2.4) * U.wetOn.value; light(); dirty = true; }
    if (fly) { fly.f = Math.min(1, fly.f + real / fly.time); const e = smooth(fly.f), { a, b } = fly; place({ t: a.t.clone().lerp(b.t, e), r: a.r + (b.r - a.r) * e, phi: a.phi + (b.phi - a.phi) * e, theta: a.theta + (b.theta - a.theta) * e }); if (fly.f === 1) fly = null; dirty = true; }
    controls.update();
    if (alive) { U.time.value += dt; dirty = true; }
    if (!dirty) return;
    dirty = false; if (composer) composer.render(dt); else renderer.render(scene, camera);
    drawLabels();
  }

  setTier(graphics === 'auto' ? 'high' : graphics); setLook(look); placeDiscs(); placeHits();
  requestAnimationFrame(frame);
  if (!reduced) go(HOME, 2.4);

  return {
    setDay({ up, today, rain: mm, next }) { goal.set(up); level.set(today); rose.array.forEach((_, i) => { rose.array[i] = next && next[i] > today[i] ? 1 : 0; }); rose.needsUpdate = true; placeDiscs(); field.set(mm); chosen.innerHTML = words(sel); if (over >= 0) hovered.innerHTML = words(over); renderer.shadowMap.needsUpdate = dirty = true; },
    select(i, look_ = true) { sel = i; gauge.position.copy(spot[i]); chosen.innerHTML = words(i); dirty = true; if (look_) go({ t: spot[i].clone().lerp(HOME.t, 0.35).setY(1.2), r: Math.min(21, view().r), phi: 1.02 }); },
    camera(what) { const v = view(); go({ left: { theta: v.theta - 0.6 }, right: { theta: v.theta + 0.6 }, near: { r: v.r * 0.72 }, far: { r: v.r * 1.38 }, top: { ...HOME, phi: 0.06, theta: 0 }, home: HOME }[what], what === 'home' || what === 'top' ? 1.2 : 0.6); },
    spin(on) { controls.autoRotate = on && !reduced; },
    showWeather(on) { weather = on && !reduced; U.wetOn.value = on ? 1 : 0; overcast = Math.min(1, field.mean * 2.4) * U.wetOn.value; light(); dirty = true; },
    setLook, setGraphics(g) { graphics = g; setTier(g === 'auto' ? 'high' : g); }, resize, get tier() { return tier; }, stats: () => renderer.info.render, still(t) { weather = false; U.time.value = t; dirty = true; },
  };
}
