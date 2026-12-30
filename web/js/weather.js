// Weather from the data: rain streaks and volumetric clouds, thicker where more rain fell that day.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from '../vendor/post/Pass.js';
import { X, Z } from './land.js';

export const KEEP = { blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };   // leave the cloud mask in the alpha channel alone
const LOW = 4.55, HIGH = 6.05, FW = 60, FH = 66;

function cloudNoise(n = 32) {                                   // tileable 3D puffs: two sizes of Worley noise
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, out = new Uint8Array(n ** 3), layers = [4, 9].map(c => ({ c, p: Array.from({ length: c ** 3 }, () => [rnd(), rnd(), rnd()]) }));
  for (let z = 0, i = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, i++) {
    const v = layers.map(({ c, p }) => {
      const a = [x, y, z].map(q => q / n * c), b = a.map(Math.floor); let best = 9;
      for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let h = -1; h < 2; h++) {
        const o = p[((b[2] + k + c) % c * c + (b[1] + j + c) % c) * c + (b[0] + h + c) % c];
        best = Math.min(best, (b[0] + h + o[0] - a[0]) ** 2 + (b[1] + j + o[1] - a[1]) ** 2 + (b[2] + k + o[2] - a[2]) ** 2);
      }
      return 1 - Math.min(1, Math.sqrt(best));
    });
    out[i] = 255 * Math.min(1, v[0] * 0.68 + v[1] * 0.36);
  }
  const t = new THREE.Data3DTexture(out, n, n, n);
  t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

export function makeField(divisions, box) {                     // a small map of the day's rain, eased from day to day
  const near = [], now = new Float32Array(FW * FH), goal = new Float32Array(FW * FH), px = new Uint8Array(FW * FH);
  const at = divisions.map(d => [X(d.lon), Z(d.lat)]);
  for (let r = 0; r < FH; r++) for (let c = 0; c < FW; c++) {
    const x = box.x0 + (c + .5) / FW * (box.x1 - box.x0), z = box.z0 + (r + .5) / FH * (box.z1 - box.z0);
    const w = at.map(([a, b], k) => [k, Math.exp(-((a - x) ** 2 + (b - z) ** 2) / 0.45)]).sort((p, q) => q[1] - p[1]).slice(0, 6), sum = w.reduce((s, q) => s + q[1], 0);
    near.push([w.map(([k, v]) => [k, v / Math.max(sum, 0.25)])]);
  }
  const tex = new THREE.DataTexture(px, FW, FH, THREE.RedFormat); tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.unpackAlignment = 1;
  let moving = false, mean = 0;
  return {
    tex, get mean() { return mean; }, get moving() { return moving; },
    set(mm) { let s = 0; for (let i = 0; i < goal.length; i++) { let v = 0; for (const [k, w] of near[i][0]) v += mm[k] * w; goal[i] = Math.min(1, v / 85); s += goal[i]; } moving = true; return s / goal.length; },
    step(k) {
      if (!moving) return; let far = 0, s = 0;
      for (let i = 0; i < now.length; i++) { const d = goal[i] - now[i]; now[i] += d * k; far = Math.max(far, Math.abs(d)); px[i] = now[i] * 255; s += now[i]; }
      mean = s / now.length; moving = far > 0.004; tex.needsUpdate = true;
    },
  };
}

export function makeRain(divisions, L, U, count) {
  const p = new Float32Array(count * 6), s = new Float32Array(count * 6), { x0, x1, z0, z1 } = L.box;
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const d = divisions[Math.floor(rnd() * divisions.length)], a = rnd() * 6.283, q = Math.sqrt(rnd()) * 0.17, lon = d.lon + Math.cos(a) * q, lat = d.lat + Math.sin(a) * q, v = [rnd(), rnd(), 0.8 + rnd() * 0.4];
    for (let e = 0; e < 2; e++) { p.set([X(lon), L.at(lon, lat), Z(lat)], (i * 2 + e) * 3); s.set([v[0], v[1], e ? v[2] : -v[2]], (i * 2 + e) * 3); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('seed', new THREE.BufferAttribute(s, 3));
  Object.assign(U, { area: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) }, rainColour: { value: new THREE.Vector4() } });
  const rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, ...KEEP, uniforms: U,
    vertexShader: `attribute vec3 seed; uniform sampler2D field; uniform vec4 area; uniform float time, wetOn; varying float a;
      void main(){ float amount = texture2D(field, (position.xz - area.xy) / area.zw).r; float f = fract(seed.x - time * abs(seed.z) * .55), h = max(.2, ${LOW + 0.25} - position.y), tip = step(0., seed.z);
      vec3 q = position; q.y += f * h + tip * .2; q.x -= tip * .035 + f * .25; a = smoothstep(0., .05, f) * (1. - smoothstep(.85, 1., f));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); if (seed.y > amount * wetOn) gl_Position = vec4(2., 2., 2., 1.); }`,
    fragmentShader: 'varying float a; uniform vec4 rainColour; void main(){ gl_FragColor = vec4(rainColour.rgb, a * rainColour.a);\n#include <colorspace_fragment>\n }' }));
  rain.frustumCulled = false; rain.renderOrder = 5;
  return rain;
}

export class CloudPass extends Pass {                           // marches a ray through the cloud layer for each pixel, at reduced size
  constructor(camera, U, steps, scale) {
    super();
    this.camera = camera; this.scale = scale;
    this.small = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.U = { ...U, puffs: { value: CloudPass.puffs ??= cloudNoise() }, depth: { value: null }, unproject: { value: new THREE.Matrix4() }, world: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() }, frameTex: { value: null }, cloud: { value: this.small.texture } };
    const vertexShader = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
    this.march = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.U, depthTest: false, depthWrite: false, vertexShader, fragmentShader: `
      precision highp sampler3D; varying vec2 v; uniform sampler3D puffs; uniform sampler2D depth, field; uniform mat4 unproject, world; uniform vec3 eye, sun, cloudLit, cloudShade; uniform vec4 area; uniform float time, wetOn;
      float dens(vec3 p){ vec2 q = (p.xz - area.xy) / area.zw; vec2 e = smoothstep(vec2(0.), vec2(.16), q) * smoothstep(vec2(0.), vec2(.16), 1. - q); float c = texture(field, q).r * e.x * e.y; if (c < .04) return 0.;
        float h = (p.y - ${LOW}) / ${HIGH - LOW}, shape = smoothstep(0., .16, h) * (1. - smoothstep(.35, .5 + .5 * c, h)); vec3 w = p + vec3(time * .05, 0., time * .02);
        float n = texture(puffs, w * vec3(.21, .3, .21)).r * .7 + texture(puffs, w * .62 + .3).r * .4; return clamp(n * shape - mix(.62, .26, smoothstep(.04, .8, c)), 0., 1.); }
      void main(){
        vec4 f = unproject * vec4(v * 2. - 1., 1., 1.); vec3 dir = normalize((world * vec4(f.xyz / f.w, 0.)).xyz);
        float z = texture2D(depth, v).r; vec4 h = unproject * vec4(vec3(v, z) * 2. - 1., 1.); float stop = z >= 1. ? 1e4 : length(h.xyz / h.w);
        float a = (${LOW} - eye.y) / dir.y, b = (${HIGH} - eye.y) / dir.y, t0 = max(0., min(a, b)), t1 = min(stop, max(a, b)); if (t1 <= t0) { gl_FragColor = vec4(0.); return; }
        t1 = min(t1, t0 + 9.); float dt = (t1 - t0) / float(${steps}), t = t0 + dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), T = 1.; vec3 col = vec3(0.);
        for (int i = 0; i < ${steps}; i++){ vec3 p = eye + dir * t; float d = dens(p); if (d > .005){ float s = exp(-dens(p + sun * .35) * 5.) , k = 1. - exp(-d * dt * 7.); col += T * k * mix(cloudShade, cloudLit, s); T *= 1. - k; if (T < .03) break; } t += dt; }
        float clear = 1. - .55 * smoothstep(.55, .95, abs(dir.y)); gl_FragColor = vec4(col, 1. - T) * wetOn * .62 * clear; }` }));
    this.join = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.U, depthTest: false, depthWrite: false, vertexShader,
      fragmentShader: 'varying vec2 v; uniform sampler2D frameTex, cloud; void main(){ vec2 e = .75 / vec2(textureSize(cloud, 0)); vec4 c = (texture2D(cloud, v + e) + texture2D(cloud, v - e) + texture2D(cloud, v + vec2(e.x, -e.y)) + texture2D(cloud, v + vec2(-e.x, e.y))) * .25; vec4 s = texture2D(frameTex, v); c *= s.a; gl_FragColor = vec4(s.rgb * (1. - c.a) + c.rgb, 1.); }' }));
  }
  setSize(w, h) { this.small.setSize(Math.max(4, Math.round(w * this.scale)), Math.max(4, Math.round(h * this.scale))); }
  render(renderer, write, read) {
    const u = this.U; u.depth.value = read.depthTexture; u.frameTex.value = read.texture; u.unproject.value.copy(this.camera.projectionMatrixInverse); u.world.value.copy(this.camera.matrixWorld); u.eye.value.copy(this.camera.position);
    renderer.setRenderTarget(this.small); this.march.render(renderer);
    renderer.setRenderTarget(this.renderToScreen ? null : write); this.join.render(renderer);
  }
  dispose() { this.small.dispose(); this.march.dispose(); this.join.dispose(); }
}
