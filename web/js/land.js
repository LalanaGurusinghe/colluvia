// The solid model of the hill country: terrain, reservoirs, sea and the cut sides of the block.
import * as THREE from 'three';

export const S = 10, LON0 = 80.6, LAT0 = 6.87, KX = Math.cos(LAT0 * Math.PI / 180) * S, LIFT = 2.1 / 2500, BASE = -1.05;   // heights drawn about 9 times taller
export const X = lon => (lon - LON0) * KX, Z = lat => -(lat - LAT0) * S;
const LAKE = 8192, FLOOR = 0.02;

function blur(a, rows, cols, r) {                               // box average through a running-sum table
  const w = cols + 1, t = new Float64Array(w * (rows + 1)), out = new Float32Array(a.length);
  for (let y = 0; y < rows; y++) for (let x = 0, s = 0; x < cols; x++) { s += a[y * cols + x]; t[(y + 1) * w + x + 1] = t[y * w + x + 1] + s; }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const x0 = Math.max(0, x - r), x1 = Math.min(cols, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(rows, y + r + 1);
    out[y * cols + x] = (t[y1 * w + x1] - t[y0 * w + x1] - t[y1 * w + x0] + t[y0 * w + x0]) / ((x1 - x0) * (y1 - y0));
  }
  return out;
}

export async function loadLand(divisions) {
  const [meta, raw] = await Promise.all([fetch('data/terrain.json').then(r => r.json()), fetch('data/terrain.bin').then(r => r.arrayBuffer())]);
  const code = new Int16Array(raw), { rows, cols, west, north, step } = meta, n = rows * cols, H = new Float32Array(n);
  for (let i = 0; i < n; i++) H[i] = code[i] < 0 ? 0 : code[i] % LAKE;
  for (const d of divisions) {                                  // level a small pad so that no column or disc sinks into a slope
    const c = (d.lon - west) / step, r = (north - d.lat) / step, cells = []; let sum = 0, inner = 0;
    for (let y = Math.max(0, Math.ceil(r - 15)); y < Math.min(rows, r + 15); y++) for (let x = Math.max(0, Math.ceil(c - 15)); x < Math.min(cols, c + 15); x++) { const q = Math.hypot(x - c, y - r), i = y * cols + x; if (q < 15 && code[i] >= 0) { cells.push([i, q]); if (q < 9) { sum += H[i]; inner++; } } }
    for (const [i, q] of cells) { const t = Math.min(1, Math.max(0, (q - 9) / 6)); H[i] += (sum / Math.max(1, inner) - H[i]) * (1 - t * t * (3 - 2 * t)); }
  }
  const box = { x0: X(west), x1: X(west + (cols - 1) * step), z0: Z(north), z1: Z(north - (rows - 1) * step) };
  const at = (lon, lat) => {
    const c = Math.min(cols - 1.001, Math.max(0, (lon - west) / step)), r = Math.min(rows - 1.001, Math.max(0, (north - lat) / step));
    const i = Math.floor(r) * cols + Math.floor(c), u = c % 1, v = r % 1;
    return FLOOR + ((H[i] * (1 - u) + H[i + 1] * u) * (1 - v) + (H[i + cols] * (1 - u) + H[i + cols + 1] * u) * v) * LIFT;
  };

  // Fine relief for lighting: normal, soft shade in valleys, and where the reservoirs are.
  const relief = new Uint8Array(n * 4), near = blur(H, rows, cols, 5), far = blur(H, rows, cols, 22), dx = 2 * step * KX, dz = 2 * step * S;
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) {
    const a = (H[y * cols + Math.min(cols - 1, x + 1)] - H[y * cols + Math.max(0, x - 1)]) * LIFT / dx, b = (H[Math.min(rows - 1, y + 1) * cols + x] - H[Math.max(0, y - 1) * cols + x]) * LIFT / dz, k = 1 / Math.hypot(a, 1, b);
    relief[i * 4] = 127.5 - a * k * 127.5; relief[i * 4 + 1] = 127.5 - b * k * 127.5;
    relief[i * 4 + 2] = 255 * Math.min(1, Math.max(0.25, 1 - Math.max(-0.12, (near[i] - H[i]) / 260) - Math.max(-0.12, (far[i] - H[i]) / 900)));
    relief[i * 4 + 3] = code[i] >= LAKE ? 255 : 0;
  }
  // Distance to the shore, for the colour of the sea and its foam.
  const d = new Float32Array(n), shore = new Uint8Array(n);
  for (let i = 0; i < n; i++) d[i] = code[i] < 0 ? 1e4 : 0;
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) { if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (y) { d[i] = Math.min(d[i], d[i - cols] + 1); if (x) d[i] = Math.min(d[i], d[i - cols - 1] + 1.41); } }
  for (let i = n - 1; i >= 0; i--) { const x = i % cols; if (x < cols - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (i + cols < n) { d[i] = Math.min(d[i], d[i + cols] + 1); if (x < cols - 1) d[i] = Math.min(d[i], d[i + cols + 1] + 1.41); } shore[i] = Math.min(255, d[i] * 4); }
  return { ...meta, box, H, code, d, at, relief, shore };
}

function texture(data, w, h, format) {
  const t = new THREE.DataTexture(data, w, h, format);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export function buildLand(L, U) {
  const { rows, cols, west, north, step, H, code, d, box } = L, group = new THREE.Group(), every = 2;
  Object.assign(U, { relief: { value: texture(L.relief, cols, rows, THREE.RGBAFormat) }, shore: { value: texture(L.shore, cols, rows, THREE.RedFormat) } });

  // ---- terrain ----
  const gr = Math.floor((rows - 1) / every) + 1, gc = Math.floor((cols - 1) / every) + 1, pos = new Float32Array(gr * gc * 3), uv = new Float32Array(gr * gc * 2), idx = new Uint32Array((gr - 1) * (gc - 1) * 6);
  for (let r = 0, i = 0; r < gr; r++) for (let c = 0; c < gc; c++, i++) {
    const k = r * every * cols + c * every;
    pos[i * 3] = X(west + c * every * step); pos[i * 3 + 1] = code[k] < 0 ? -0.05 : FLOOR + H[k] * LIFT; pos[i * 3 + 2] = Z(north - r * every * step);
    uv[i * 2] = (c * every + .5) / cols; uv[i * 2 + 1] = (r * every + .5) / rows;
  }
  for (let r = 0, k = 0; r < gr - 1; r++) for (let c = 0; c < gc - 1; c++) { const a = r * gc + c; idx[k++] = a; idx[k++] = a + gc; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = a + gc; idx[k++] = a + gc + 1; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vT; varying float vM;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvT = uv; vM = (position.y - ${FLOOR}) / ${LIFT};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vT; varying float vM; uniform sampler2D relief, field; uniform mat3 normalMatrix; uniform float wetOn; vec4 rl; float wet, lake;
      vec3 land(float h, float steep){
        vec3 c = mix(vec3(.64,.67,.57), vec3(.47,.56,.46), smoothstep(20., 350., h)); c = mix(c, vec3(.27,.43,.34), smoothstep(350., 1000., h));
        c = mix(c, vec3(.22,.38,.32), smoothstep(1000., 1700., h)); c = mix(c, vec3(.55,.56,.42), smoothstep(1900., 2350., h));
        c = mix(c, vec3(.29,.31,.26), steep * .7); return c * c * (c * .45 + .5); }`)
      .replace('#include <color_fragment>', `
        rl = texture2D(relief, vT); wet = texture2D(field, vT).r * wetOn; lake = smoothstep(.45, .6, rl.a);
        vec2 e = rl.xy * 2. - 1.; float up = sqrt(max(0., 1. - dot(e, e)));
        vec3 base = land(vM, smoothstep(.12, .5, 1. - up));
        float k = vM / 250., w = fwidth(k); base *= 1. - .2 * (1. - smoothstep(0., w * 1.3, abs(fract(k - .5) - .5))) * step(.8, k) * (1. - smoothstep(.2, .5, w));
        base *= mix(1., .62, wet); base = mix(base, vec3(.05,.20,.27), lake); diffuseColor.rgb = base * mix(.55, 1., rl.b);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(1., .5, wet * .8), .06, lake);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normalMatrix * mix(vec3(e.x, up, e.y), vec3(0., 1., 0.), lake));')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= rl.b; reflectedLight.indirectSpecular *= mix(rl.b * .4, 1., lake);');
  };
  const terrain = new THREE.Mesh(g, m); terrain.castShadow = terrain.receiveShadow = true; group.add(terrain);

  // ---- sea ----
  const sg = new THREE.PlaneGeometry(box.x1 - box.x0, box.z1 - box.z0).rotateX(-Math.PI / 2).translate((box.x0 + box.x1) / 2, 0, (box.z0 + box.z1) / 2);
  const sm = new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0 });
  sm.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vT; varying vec2 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvT = vec2(uv.x, 1. - uv.y); vP = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vT, vP; uniform sampler2D shore; uniform mat3 normalMatrix; uniform float time; uniform vec3 deep, shallow; float far_;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y); }
      float waves(vec2 p){ return noise(p * 3. + time * vec2(.35, .2)) * .6 + noise(p * 7. - time * vec2(.3, .45)) * .3 + noise(p * 17. + time * .7) * .12; }`)
      .replace('#include <color_fragment>', `far_ = texture2D(shore, vT).r * 255. / 4.;
        float swell = sin(far_ * 1.15 + time * .9 + noise(vP * 2.) * 5.), foam = smoothstep(.72, 1., swell) * (1. - smoothstep(1.5, 9., far_)) * noise(vP * 14. + time * .3) + (1. - smoothstep(.3, 1.6, far_)) * .7;
        diffuseColor.rgb = mix(mix(shallow, deep, smoothstep(0., 40., far_)), vec3(.93, .97, .96), clamp(foam, 0., .8));`)
      .replace('#include <normal_fragment_maps>', 'float c0 = waves(vP); normal = normalize(normalMatrix * normalize(vec3((c0 - waves(vP + vec2(.03, 0.))) * 1.6, 1., (c0 - waves(vP + vec2(0., .03))) * 1.6)));');
  };
  const sea = new THREE.Mesh(sg, sm); sea.receiveShadow = true; group.add(sea);

  // ---- the cut sides: soil and rock under the land, water over a sea bed ----
  const walk = [];
  for (let c = 0; c < gc; c++) walk.push([(gr - 1) * every, c * every]);
  for (let r = gr - 1; r >= 0; r--) walk.push([r * every, (gc - 1) * every]);
  for (let c = gc - 1; c >= 0; c--) walk.push([0, c * every]);
  for (let r = 0; r < gr; r++) walk.push([r * every, 0]);
  const wp = [], ws = [], wi = [];
  walk.forEach(([r, c], i) => {
    const k = r * cols + c, sea = code[k] < 0, y = sea ? 0 : FLOOR + H[k] * LIFT, x = X(west + c * step), z = Z(north - r * step), bed = sea ? -Math.min(0.62, 0.05 + d[k] * 0.012) : 9;
    for (const yy of [y, BASE]) { wp.push(x, yy, z); ws.push(y, bed); }
    if (i) { const a = i * 2; wi.push(a - 2, a - 1, a, a, a - 1, a + 1); }
  });
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('cut', new THREE.Float32BufferAttribute(ws, 2)); wg.setIndex(wi); wg.computeVertexNormals();
  const wm = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  wm.onBeforeCompile = s => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 cut; varying vec2 vC; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = cut; vW = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vC; varying vec3 vW; uniform vec3 deep, shallow;')
      .replace('#include <color_fragment>', `float s_ = vW.x + vW.z, under = vC.x - vW.y, fold = sin(s_ * .9) * .07 + sin(s_ * 2.3 + 1.) * .03;
        float band = sin((vW.y + fold) * 34.) * .5 + .5; vec3 rock = mix(vec3(.36,.38,.36), vec3(.52,.51,.46), smoothstep(.35, .65, band));
        vec3 c = mix(vec3(.20,.15,.10), vec3(.50,.36,.22), smoothstep(.03, .06, under)); c = mix(c, rock, smoothstep(.13, .19, under + fold * .5));
        if (vC.y < 1.) c = vW.y > vC.y ? mix(shallow, deep, smoothstep(0., .5, -vW.y)) : mix(vec3(.62,.55,.40), rock, smoothstep(.04, .12, vC.y - vW.y));
        if (vC.y >= 1. || vW.y <= vC.y) c = c * c; diffuseColor.rgb = c;`);
  };
  const wall = new THREE.Mesh(wg, wm); wall.receiveShadow = true; group.add(wall);

  // ---- district borders, lying on the ground ----
  const seg = [], e = west + (cols - 1) * step, so = north - (rows - 1) * step;
  for (const ring of L.lines) for (let i = 1; i < ring.length; i++) {
    const [x0, y0] = ring[i - 1], [x1, y1] = ring[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.006));
    for (let s = 0; s < n; s++) {
      const p = [s / n, (s + 1) / n].map(t => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      if (p.some(([a, b]) => a < west || a > e || b > north || b < so)) continue;
      for (const [a, b] of p) seg.push(X(a), L.at(a, b) + 0.018, Z(b));
    }
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
  const borders = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45 })); group.add(borders);

  // ---- soft shadow under the block ----
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(46, 46).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: U,
    vertexShader: 'varying vec2 v; void main(){ v = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'varying vec2 v; uniform float ground; void main(){ vec2 q = max(abs(v - vec2(1.2, .8)) - vec2(8.2, 9.2), 0.); gl_FragColor = vec4(.02, .07, .08, ground * exp(-length(q) * .75));\n#include <colorspace_fragment>\n }' }));
  sh.position.y = BASE - 0.25; group.add(sh);
  return { group, borders };
}
