import * as THREE from 'three';
import { PS1_SNAP_GLSL } from '../engine/ps1Materials';
import { worldFx } from '../engine/worldFx';

export interface ReedFieldOptions {
  count: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  heightAt: (x: number, z: number) => number;
  /** 0 = bare ground, 1 = full height. Also scales the stalks, so margins thin out naturally. */
  density: (x: number, z: number) => number;
  tint: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  stalkHeight?: number;
  seed?: number;
}

let reedTex: THREE.CanvasTexture | null = null;

/** 64x128 hand-plotted reed clump: stalks, blades and heavy seed heads. */
function makeReedTexture(): THREE.CanvasTexture {
  if (reedTex) return reedTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  let s = 4021;
  const r = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 21; i++) {
    const x0 = 8 + r() * 112;
    const lean = (r() - 0.5) * 34;
    const top = 14 + r() * 92;
    const v = 92 + Math.floor(r() * 80);
    for (let y = 255; y > top; y--) {
      const t = (255 - y) / 242;
      const k = 0.55 + 0.45 * t;
      g.fillStyle = `rgb(${Math.floor(v * k)},${Math.floor(v * 0.93 * k)},${Math.floor(v * 0.7 * k)})`;
      g.fillRect(Math.round(x0 + lean * t * t), y, t < 0.4 ? 3 : t < 0.8 ? 2 : 1, 1);
    }
    if (i % 5 < 2) {
      // Seed head: a ragged brown spindle with the bare tip of the stalk standing out of it
      const hv = 74 + Math.floor(r() * 34);
      const hx = Math.round(x0 + lean * 0.96);
      const len = 15 + Math.floor(r() * 9);
      for (let k = 0; k < len; k++) {
        const w = k < 2 || k > len - 3 ? 2 : 4;
        const j = 0.9 + r() * 0.14;
        g.fillStyle = `rgb(${Math.floor(hv * j)},${Math.floor(hv * 0.72 * j)},${Math.floor(hv * 0.5 * j)})`;
        g.fillRect(hx - (w >> 1) + (r() > 0.8 ? 1 : 0), Math.floor(top) + 2 + k, w, 1);
      }
    }
  }
  // Long dry blades folding over
  for (let i = 0; i < 20; i++) {
    const x0 = 12 + r() * 104;
    const y0 = 68 + r() * 150;
    const dir = r() > 0.5 ? 1 : -1;
    const v = 78 + Math.floor(r() * 66);
    g.fillStyle = `rgb(${v},${v},${Math.floor(v * 0.72)})`;
    const len = 18 + r() * 26;
    for (let k = 0; k < len; k++) {
      g.fillRect(Math.round(x0 + dir * k), Math.round(y0 - k * 1.1 + (k * k * 1.3) / len), 2, k < len * 0.6 ? 2 : 1);
    }
  }
  reedTex = new THREE.CanvasTexture(c);
  reedTex.magFilter = THREE.NearestFilter;
  reedTex.minFilter = THREE.NearestFilter;
  reedTex.generateMipmaps = false;
  return reedTex;
}

/**
 * Reeds taller than you are. They part around whatever is in worldFx.uPushers, which is how the player learns
 * that something else is walking through them. `flatten` lays the whole field down.
 */
export class ReedField {
  public readonly mesh: THREE.InstancedMesh;
  public readonly material: THREE.ShaderMaterial;

  constructor(o: ReedFieldOptions) {
    const H = o.stalkHeight ?? 2.35;
    const geo = new THREE.BufferGeometry();
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const rows = 4;
    for (let q = 0; q < 2; q++) {
      const base = pos.length / 3;
      for (let y = 0; y <= rows; y++) {
        for (const x of [-0.62, 0.62]) {
          const t = y / rows;
          pos.push(q === 0 ? x : 0, t * H, q === 0 ? 0 : x);
          uv.push(x < 0 ? 0 : 1, t);
        }
      }
      for (let y = 0; y < rows; y++) {
        const b = base + y * 2;
        idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
      }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);

    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        ...worldFx,
        uMap: { value: makeReedTexture() },
        uTime: { value: 0 },
        uTint: { value: o.tint.clone() },
        uFogColor: { value: o.fogColor.clone() },
        uFogDensity: { value: o.fogDensity },
        uWind: { value: 1.0 },
        uFlatten: { value: 0.0 },
        uFlatCenter: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uWind;
        uniform float uFlatten;
        uniform vec2 uFlatCenter;
        uniform vec4 uPushers[4];
        varying vec2 vUv;
        varying float vDist;
        varying vec3 vWorld;
        varying float vRand;
        void main() {
          vUv = uv;
          vec4 root = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          float h = wp.y - root.y;
          float t = uv.y;
          float bend = t * t;
          vRand = fract(sin(dot(root.xz, vec2(12.9898, 78.233))) * 43758.5453);

          float gust = sin(uTime * 1.1 + root.x * 0.11 + root.z * 0.08) * 0.5
                     + sin(uTime * 2.3 + root.x * 0.31 - root.z * 0.23) * 0.22
                     + sin(uTime * 5.1 + vRand * 40.0) * 0.06;
          vec2 off = vec2(gust, gust * 0.45) * 0.34 * bend * uWind;

          for (int i = 0; i < 4; i++) {
            vec2 d = root.xz - uPushers[i].xy;
            float l = length(d) + 0.001;
            float k = clamp(1.0 - l / max(uPushers[i].z, 0.01), 0.0, 1.0) * uPushers[i].w;
            off += (d / l) * k * bend * 1.5;
            wp.y -= h * k * 0.45 * t;
          }

          // Pressed flat, outward, as if something very large had lain down
          if (uFlatten > 0.001) {
            vec2 d = root.xz - uFlatCenter;
            float ang = atan(d.y, d.x) + (vRand - 0.5) * 0.7 + 0.35;
            float f = clamp(uFlatten * 1.35 - vRand * 0.35, 0.0, 1.0);
            off = mix(off, vec2(cos(ang), sin(ang)) * h * 0.97, f);
            wp.y = mix(wp.y, root.y + 0.05 + h * (0.05 + vRand * 0.09), f);
          }
          wp.xz += off;
          vec4 mvRoot = viewMatrix * root;
          float rootDist = -mvRoot.z;
          // Early vertex-level frustum/fog culling: collapse out-of-range reeds so zero fragments run!
          if (rootDist > 74.0 || rootDist < -2.5) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          // Smoothly taper blade height over outer 10m (64m..74m) before cull radius to eliminate hard pop-in ring!
          float distFade = 1.0 - smoothstep(64.0, 74.0, rootDist);
          wp.y = mix(root.y, wp.y, distFade);
          wp.xz = mix(root.xz, wp.xz, 0.35 + 0.65 * distFade);
          vWorld = wp.xyz;
          vec4 mv = viewMatrix * wp;
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
          ${PS1_SNAP_GLSL}
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uTint;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform vec3 uLampPos;
        uniform vec3 uLampDir;
        uniform float uLamp;
        varying vec2 vUv;
        varying float vDist;
        varying vec3 vWorld;
        varying float vRand;
        void main() {
          vec4 tx = texture2D(uMap, vUv);
          float outerFade = smoothstep(64.0, 74.0, vDist);
          float dither = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
          if (tx.a < 0.5 || dither < outerFade) discard;
          vec3 albedo = pow(tx.rgb, vec3(2.2)) * (0.72 + vRand * 0.5);
          vec3 col = albedo * uTint * (0.10 + 0.90 * vUv.y * vUv.y);
          vec3 tl = vWorld - uLampPos;
          float ld = length(tl);
          float cone = smoothstep(0.80, 0.94, dot(tl / max(ld, 0.01), uLampDir));
          col += albedo * vec3(1.0, 0.78, 0.50) * uLamp * cone * (2.6 / (1.0 + ld * ld * 0.10));
          float f = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist);
          gl_FragColor = vec4(mix(col, uFogColor, clamp(f, 0.0, 1.0)), 1.0);
        }
      `,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.material, o.count);
    this.mesh.frustumCulled = false;
    const d = new THREE.Object3D();
    let seed = o.seed ?? 7177;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    let placed = 0;
    for (let tries = 0; tries < o.count * 6 && placed < o.count; tries++) {
      const x = o.minX + rnd() * (o.maxX - o.minX);
      const z = o.minZ + rnd() * (o.maxZ - o.minZ);
      const k = o.density(x, z);
      if (k <= 0.02 || rnd() > k) continue;
      const s = (0.78 + rnd() * 0.42) * (0.55 + 0.45 * k);
      d.position.set(x, o.heightAt(x, z) - 0.06, z);
      d.rotation.set(0, rnd() * Math.PI, 0);
      d.scale.set(0.8 + rnd() * 0.5, s, 0.8 + rnd() * 0.5);
      d.updateMatrix();
      this.mesh.setMatrixAt(placed++, d.matrix);
    }
    this.mesh.count = placed;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public set flatten(v: number) {
    this.material.uniforms.uFlatten.value = v;
  }

  public update(elapsed: number, fogColor: THREE.Color, fogDensity: number): void {
    this.material.uniforms.uTime.value = elapsed;
    (this.material.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
    this.material.uniforms.uFogDensity.value = fogDensity;
  }
}
