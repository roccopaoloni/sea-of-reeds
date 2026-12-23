import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { PS1_SNAP_GLSL } from '../engine/ps1Materials';
import { worldFx } from '../engine/worldFx';

const _wbPos = new THREE.Vector3();
const _wbTo = new THREE.Vector3();
const _wbDir = new THREE.Vector3();

let wallBlobProtoPromise: Promise<THREE.Group> | null = null;

function bakeTintAttribute(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.geometry.attributes.aTint) return;
    const src = m.geometry.attributes.color as THREE.BufferAttribute | undefined;
    const n = m.geometry.attributes.position.count;
    const out = new Float32Array(n * 3).fill(1);
    if (src) {
      for (let i = 0; i < n; i++) {
        out[i * 3] = src.getX(i);
        out[i * 3 + 1] = src.getY(i);
        out[i * 3 + 2] = src.getZ(i);
      }
    }
    m.geometry.setAttribute('aTint', new THREE.BufferAttribute(out, 3));
  });
}

function loadWallBlobProto(): Promise<THREE.Group> {
  if (!wallBlobProtoPromise) {
    wallBlobProtoPromise = loadGLBModel('./models/green_wall_blob.glb', false).then((g) => {
      bakeTintAttribute(g);
      return g;
    });
  }
  return wallBlobProtoPromise;
}

const FALLBACK_FLESH_TEX = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([145, 118, 104, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
})();

const FALLBACK_TAR_TEX = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([56, 26, 12, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
})();

function createWallBlobMaterial(
  fogColor: THREE.Color,
  mapTex: THREE.Texture | null,
  fogDensity: number,
  isTar: boolean
): THREE.ShaderMaterial {
  const tex = mapTex ?? (isTar ? FALLBACK_TAR_TEX : FALLBACK_FLESH_TEX);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;

  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uMap: { value: tex },
      uFogColor: { value: fogColor.clone() },
      uFogDensity: { value: fogDensity },
      uCower: { value: 0 },
      uPain: { value: 0 },
      uOoze: { value: 0 },
      uIsTar: { value: isTar ? 1.0 : 0.0 },
      uRoomLight: { value: 1.0 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uCower;
      uniform float uPain;
      uniform float uOoze;
      uniform float uIsTar;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vUv = uv;
        vTint = aTint;
        vec3 p = position;
        // Heavy ragged wet peristaltic heave across sagging amalgam flesh + oozing squeeze pulse
        float breath = sin(uTime * 1.75) * 0.5 + 0.5;
        float squeezeWave = sin(p.z * 14.0 + uTime * 7.5) * uOoze * 0.022;
        float heave = (0.014 + uCower * 0.011 + uPain * 0.020) * (1.0 - uIsTar * 0.52);
        float ripple = sin(p.y * 8.0 - uTime * 2.6 + p.x * 5.2) * cos(p.z * 7.2 + uTime * 2.1);
        p += normal * (ripple * heave + breath * 0.010 * (1.0 - uIsTar * 0.55) + squeezeWave);

        // Agonized stepped tremor when shined on or stared at
        float snapT = floor(uTime * 18.0);
        float tremble = (uCower * 0.007 + uPain * 0.026) * (1.0 - uIsTar * 0.72);
        p.x += sin(snapT * 19.3 + p.y * 12.0) * tremble;
        p.y += cos(snapT * 23.1 + p.x * 11.0) * tremble * 0.6;

        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 mv = viewMatrix * wp;
        vNV = normalize(normalMatrix * normal);
        vDist = -mv.z;
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        ${PS1_SNAP_GLSL}
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uMap;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uCower;
      uniform float uPain;
      uniform float uOoze;
      uniform float uIsTar;
      uniform float uRoomLight;
      uniform vec3 uLampPos;
      uniform vec3 uLampDir;
      uniform float uLamp;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vN;
      varying vec3 vNV;
      varying vec3 vWorldPos;
      varying vec3 vViewDir;
      varying float vDist;
      void main() {
        vec3 n = normalize(vN);
        vec3 nv = normalize(vNV);
        vec3 vd = normalize(vViewDir);
        float key = clamp(dot(n, normalize(vec3(-0.22, 0.76, -0.60))), 0.0, 1.0);
        float fill = clamp(dot(n, normalize(vec3(0.45, 0.20, 0.55))), 0.0, 1.0);
        float rim = pow(1.0 - clamp(dot(nv, vd), 0.0, 1.0), 2.4);

        // Slow viscous downward ooze creep (faster on tar drips & while actively oozing out!)
        float dripRate = (0.016 + uIsTar * 0.036 + uOoze * 0.065);
        vec2 uvSample = vUv + vec2(0.0, -uTime * dripRate);
        vec3 texRaw = texture2D(uMap, uvSample).rgb;
        // Linearize sRGB texture so bruised tallow & dark amber tar retain deep visceral contrast
        vec3 texLin = pow(max(texRaw, vec3(0.001)), vec3(2.05));
        vec3 base = texLin * vTint * (uIsTar > 0.5 ? 0.92 : 1.08);

        // Dim clinical bunker ambient synced to room overhead lamp + controlled high-contrast flashlight reveal
        vec3 roomFill = vec3(0.46, 0.50, 0.44) * (0.14 + key * 0.44 + fill * 0.12) * uRoomLight;
        vec3 light = uFogColor * 0.30 + roomFill;
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.94, dot(-ldir, uLampDir));
        float lampAtten = min(1.35, 5.2 / (2.4 + ld * ld * 0.26));
        float lampHit = uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * lampAtten;
        light += vec3(0.95, 0.80, 0.58) * lampHit;

        // Slick wet mucus/tar specular sheen — world-space half vector (fixes view/world mismatch!)
        vec3 worldViewDir = normalize(cameraPosition - vWorldPos);
        float specPow = uIsTar > 0.5 ? 36.0 : 24.0;
        float wet = pow(clamp(dot(nv, normalize(vec3(-0.18, 0.84, 0.50) + vd)), 0.0, 1.0), specPow);
        float lampSpec = pow(clamp(dot(n, normalize(ldir + worldViewDir)), 0.0, 1.0), specPow) * lampHit;
        vec3 col = base * light;
        col += vec3(0.32, 0.18, 0.08) * (wet * (0.18 + uIsTar * 0.24) * uRoomLight + lampSpec * (0.30 + uIsTar * 0.22));
        // Subtle bloody/amber subsurface rim translucency when shined on or straining out of the socket
        vec3 sssCol = uIsTar > 0.5 ? vec3(0.32, 0.13, 0.04) : vec3(0.36, 0.12, 0.08);
        col += sssCol * rim * (0.08 * uRoomLight + uPain * 0.26 + lampHit * 0.18 + uOoze * 0.14);

        float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.55));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.90));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Quiet, broken human fragments leaking out of the wall amalgam. */
const BROKEN_WHISPERS: string[] = [
  '…turn the lamp off… please…',
  '…don’t look at me…',
  '…it’s warm in the wall…',
  '…is that Treven…',
  '…too bright… close the hatch…',
  '…still room… don’t count…',
  '…Lisstieria… don’t go up the ladder…',
  '…three shots… why are we still talking…',
];

interface OozeDrop {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vy: number;
  baseScale: number;
  splashTimer: number;
  waitTimer: number;
}

export interface WallBlobUpdateResult {
  muffledTick: boolean;
  mumbleTick: boolean;
  whisperLine: string | null;
  screechTick: boolean;
  cower: number;
  pain: number;
  proximity: number;
}

/**
 * The Pitiful Wall-Trapped Amalgam in Green's Underground Bunker:
 * - Centered directly on the Ethernet wall port (local Y = 1.26m above bunker floor).
 * - Before touching the port: a small pulsing dark-amber tar plug already bulges & drips from the socket.
 * - On trigger: visibly ruptures & oozes straight OUT OF the Ethernet socket in 4 stages:
 *     1) Tar sphincter balloons out of the hole
 *     2) Viscous amber runnels pour down the concrete wall to pool on the floor
 *     3) Pinched amalgamated torso squeezes/extrudes outward through the port & sags under gravity
 *     4) Drooping skull & gaunt arms unfurl and immediately try to cover its faces from sight & light.
 */
export class WallBlob {
  public readonly group = new THREE.Group();
  private rootWrap = new THREE.Group();
  private fleshMat: THREE.ShaderMaterial;
  private tarMat: THREE.ShaderMaterial;
  private glowLight: THREE.PointLight;

  private portPlugNode: THREE.Object3D | null = null;
  private dripCurtainNode: THREE.Object3D | null = null;
  private bodyNode: THREE.Object3D | null = null;
  /** Unscaled sibling pivot mirroring bodyNode position/rotation so child head & arms never pancake-flatten! */
  private limbRig: THREE.Group | null = null;
  private headNode: THREE.Object3D | null = null;
  private armLNode: THREE.Object3D | null = null;
  private armRNode: THREE.Object3D | null = null;
  private armExtraNode: THREE.Object3D | null = null;
  private restPos = new Map<THREE.Object3D, THREE.Vector3>();
  private restRot = new Map<THREE.Object3D, THREE.Euler>();
  private oozeDrops: OozeDrop[] = [];

  public emerged = false;
  public emergeProgress = 0; // 0 = pulsing inside port, 1 = fully herniated half-out of port
  public cower = 0; // 0..1 shame/hiding when looked at
  public pain = 0; // 0..1 agony when shined on with lantern
  private mumbleCooldown = 2.8;
  private muffledCooldown = 3.5;
  private screechCooldown = 0;
  private whisperIdx = 0;
  private wasLit = false;

  constructor(fogColor: THREE.Color, fogDensity = 0.022) {
    this.fleshMat = createWallBlobMaterial(fogColor, null, fogDensity, false);
    this.tarMat = createWallBlobMaterial(fogColor, null, fogDensity, true);
    this.group.add(this.rootWrap);
    // Always visible so the small dark pulsing tar plug inside the Ethernet port is physically present pre-trigger!
    this.rootWrap.visible = true;

    // Warm dark-amber light seated right inside the Ethernet port breach (Y = 1.26)
    this.glowLight = new THREE.PointLight(0x7c320c, 0, 4.4, 1.9);
    this.glowLight.position.set(0, 1.24, -0.42);
    this.group.add(this.glowLight);

    // Pool of 10 animated dripping glossy amber tar droplets falling from the port & sagging flesh
    const dropGeo = new THREE.SphereGeometry(0.026, 7, 6);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0x3b1a07,
      emissive: 0x180702,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.12,
    });
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(dropGeo, dropMat);
      m.visible = false;
      m.frustumCulled = false;
      this.group.add(m);
      this.oozeDrops.push({
        mesh: m,
        x: 0,
        y: 1.24,
        z: -0.06,
        vy: 0,
        baseScale: 0.72 + (i % 4) * 0.22,
        splashTimer: 0,
        waitTimer: 0.25 + i * 0.42,
      });
    }

    loadWallBlobProto()
      .then((proto) => {
        const clone = proto.clone(true);
        let fleshMap: THREE.Texture | null = null;
        let tarMap: THREE.Texture | null = null;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          const isTar =
            m.name.startsWith('WallBlob_PortPlug') ||
            m.name.startsWith('WallBlob_DripCurtain') ||
            m.name.startsWith('WallBlob_Collar');
          if (isTar && std?.map && !tarMap) tarMap = std.map;
          else if (!isTar && std?.map && !fleshMap) fleshMap = std.map;
        });
        if (fleshMap) {
          const fm = fleshMap as THREE.Texture;
          fm.wrapS = THREE.RepeatWrapping;
          fm.wrapT = THREE.RepeatWrapping;
          fm.magFilter = THREE.NearestFilter;
          fm.minFilter = THREE.NearestFilter;
          fm.generateMipmaps = false;
          fm.needsUpdate = true;
          this.fleshMat.uniforms.uMap.value = fm;
        }
        if (tarMap) {
          const tm = tarMap as THREE.Texture;
          tm.wrapS = THREE.RepeatWrapping;
          tm.wrapT = THREE.RepeatWrapping;
          tm.magFilter = THREE.NearestFilter;
          tm.minFilter = THREE.NearestFilter;
          tm.generateMipmaps = false;
          tm.needsUpdate = true;
          this.tarMat.uniforms.uMap.value = tm;
        }

        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          if (m.name.startsWith('WallBlob_PortPlug') || m.name.startsWith('WallBlob_Collar')) {
            m.material = this.tarMat;
            this.portPlugNode = m;
          } else if (m.name.startsWith('WallBlob_DripCurtain')) {
            m.material = this.tarMat;
            this.dripCurtainNode = m;
          } else {
            m.material = this.fleshMat;
            if (m.name.startsWith('WallBlob_Body')) this.bodyNode = m;
            else if (m.name.startsWith('WallBlob_HeadMain')) this.headNode = m;
            else if (m.name.startsWith('WallBlob_ArmL')) this.armLNode = m;
            else if (m.name.startsWith('WallBlob_ArmR')) this.armRNode = m;
            else if (m.name.startsWith('WallBlob_ArmExtra')) this.armExtraNode = m;
          }
        });

        // Parent head & arms under an unscaled sibling pivot (limbRig) that mirrors bodyNode's position/rotation,
        // while offsetting each limb by bodyNode's scale (sx, sy, sz) so limbs stay anchored without pancake squashing!
        clone.updateMatrixWorld(true);
        if (this.bodyNode && this.bodyNode.parent) {
          const rig = new THREE.Group();
          rig.position.copy(this.bodyNode.position);
          rig.rotation.copy(this.bodyNode.rotation);
          this.bodyNode.parent.add(rig);
          rig.updateMatrixWorld(true);
          for (const child of [this.headNode, this.armLNode, this.armRNode, this.armExtraNode]) {
            if (child) rig.attach(child);
          }
          this.limbRig = rig;
        }
        for (const node of [
          this.portPlugNode,
          this.dripCurtainNode,
          this.bodyNode,
          this.headNode,
          this.armLNode,
          this.armRNode,
          this.armExtraNode,
        ]) {
          if (node) {
            this.restPos.set(node, node.position.clone());
            this.restRot.set(node, node.rotation.clone());
          }
        }

        this.rootWrap.add(clone);
        this.applyPoseFromProgress(0);
      })
      .catch(() => {
        /* ignore load errors */
      });
  }

  public triggerEmerge(): void {
    if (this.emerged) return;
    this.emerged = true;
    this.rootWrap.visible = true;
    this.mumbleCooldown = 0.2;
    this.screechCooldown = 2.6; // Let the multi-stage port ooze-out play before light screech triggers
  }

  public setRoomLight(level: number): void {
    const v = THREE.MathUtils.clamp(level, 0.08, 1.2);
    this.fleshMat.uniforms.uRoomLight.value = v;
    this.tarMat.uniforms.uRoomLight.value = v;
  }

  public snapEmerged(): void {
    this.emerged = true;
    this.emergeProgress = 1;
    this.rootWrap.visible = true;
    this.applyPoseFromProgress(0);
  }

  public reset(): void {
    this.emerged = false;
    this.emergeProgress = 0;
    this.cower = 0;
    this.pain = 0;
    this.wasLit = false;
    this.mumbleCooldown = 2.8;
    this.muffledCooldown = 3.5;
    this.screechCooldown = 0;
    this.rootWrap.visible = true;
    this.glowLight.intensity = 0;
    for (const d of this.oozeDrops) {
      d.mesh.visible = false;
      d.splashTimer = 0;
      d.waitTimer = 0.3 + Math.random() * 1.4;
    }
    this.applyPoseFromProgress(0);
  }

  private updateOozeDroplets(dt: number, inBunker: boolean): void {
    if (!inBunker) {
      for (const d of this.oozeDrops) d.mesh.visible = false;
      return;
    }
    const activeCount = !this.emerged ? 2 : this.emergeProgress < 0.95 ? 10 : 5;
    for (let i = 0; i < this.oozeDrops.length; i++) {
      const d = this.oozeDrops[i];
      if (i >= activeCount) {
        d.mesh.visible = false;
        continue;
      }
      if (d.waitTimer > 0) {
        d.waitTimer -= dt;
        d.mesh.visible = false;
        continue;
      }
      if (d.splashTimer > 0) {
        d.splashTimer -= dt;
        const s = 1.0 - d.splashTimer / 0.24;
        d.mesh.position.set(d.x, 0.012, d.z);
        d.mesh.scale.set(d.baseScale * (1.2 + s * 1.4), d.baseScale * (0.28 * (1 - s * 0.7)), d.baseScale * (1.2 + s * 1.4));
        d.mesh.visible = d.splashTimer > 0;
        if (d.splashTimer <= 0) {
          d.waitTimer = !this.emerged
            ? 1.8 + Math.random() * 2.4
            : this.emergeProgress < 0.92
              ? 0.08 + Math.random() * 0.28
              : 0.65 + Math.random() * 1.65;
        }
        continue;
      }

      if (!d.mesh.visible) {
        // Spawn directly from the Ethernet port lip (pre/early) or hanging torso/drip underside (mid/late)
        const fromBody = this.emerged && this.emergeProgress > 0.42 && i % 2 === 1;
        d.x = (Math.random() - 0.5) * (fromBody ? 0.46 : 0.14);
        d.y = fromBody ? 0.90 + Math.random() * 0.26 : 1.18 + Math.random() * 0.08;
        d.z = fromBody ? -(0.22 + Math.random() * 0.34) : -(0.04 + Math.random() * 0.08);
        d.vy = -0.18 - Math.random() * 0.22;
        d.mesh.visible = true;
      }

      // Viscous release accelerating into gravity fall
      d.vy -= 4.8 * dt;
      d.y += d.vy * dt;
      const stretch = THREE.MathUtils.clamp(1.1 + Math.abs(d.vy) * 0.55, 1.0, 2.8);
      d.mesh.position.set(d.x, Math.max(0.014, d.y), d.z);
      d.mesh.scale.set(d.baseScale * 0.75, d.baseScale * stretch, d.baseScale * 0.75);

      if (d.y <= 0.02) {
        d.splashTimer = 0.24;
      }
    }
  }

  private applyPoseFromProgress(elapsed: number): void {
    const p = this.emergeProgress;
    // Stage 1: Port rupture sac swells directly out of the 0.14m Ethernet wall socket (0.00 -> 0.32)
    const plugT = THREE.MathUtils.smoothstep(p, 0.0, 0.32);
    // Stage 2: Viscous tar drips & runnels stream downward from port (1.26m) down to the floor (0.12 -> 0.64)
    const dripT = THREE.MathUtils.smoothstep(p, 0.12, 0.64);
    // Stage 3: Compressed amalgam torso squeezes/extrudes outward through the Ethernet port hole (0.22 -> 0.84)
    const bodyT = THREE.MathUtils.smoothstep(p, 0.22, 0.84);
    // Stage 4: Head & gaunt arms unfurl last from the emerging mass (0.54 -> 1.00)
    const limbsT = THREE.MathUtils.smoothstep(p, 0.54, 1.0);

    const prePulse = Math.sin(elapsed * 2.4) * 0.04;
    const oozeActive = this.emerged && p < 0.98 ? Math.sin(p * Math.PI) : 0.0;
    this.fleshMat.uniforms.uOoze.value = oozeActive;
    this.tarMat.uniforms.uOoze.value = oozeActive;

    // 1. Port Plug: ALWAYS present at tiny pulsing blister inside socket pre-trigger; balloons into torn collar!
    if (this.portPlugNode) {
      this.portPlugNode.visible = true;
      const pulse = this.emerged ? Math.sin(elapsed * (3.2 + oozeActive * 5.0)) * (0.03 + oozeActive * 0.05) : prePulse;
      const sx = THREE.MathUtils.lerp(0.28, 1.0, plugT) + pulse;
      const sy = THREE.MathUtils.lerp(0.28, 1.0, plugT) + pulse * 0.8;
      const sz = THREE.MathUtils.lerp(0.26, 1.0, plugT) + pulse * 1.1;
      this.portPlugNode.scale.set(sx, sy, sz);
    }

    // 2. Drip Curtain: Pivoted at port (Y = 1.26) — stretches DOWNWARD along concrete wall to pool on floor!
    if (this.dripCurtainNode) {
      this.dripCurtainNode.visible = this.emerged && dripT > 0.005;
      if (this.dripCurtainNode.visible) {
        const widthGrow = 0.28 + 0.72 * THREE.MathUtils.smoothstep(dripT, 0.0, 0.75);
        const depthGrow = 0.22 + 0.78 * THREE.MathUtils.smoothstep(dripT, 0.15, 1.0);
        this.dripCurtainNode.scale.set(widthGrow, Math.max(0.015, dripT), depthGrow);
      }
    }

    // 3. Amalgam Body: Pivoted at port (0, 1.26, 0) — squeezes narrow out of the socket, then bloats & sags!
    let bodySx = 1;
    let bodySy = 1;
    let bodySz = 1;
    if (this.bodyNode) {
      const rp = this.restPos.get(this.bodyNode)!;
      const rr = this.restRot.get(this.bodyNode)!;
      this.bodyNode.visible = this.emerged && bodyT > 0.005;
      if (this.bodyNode.visible) {
        const wallSquash = 1.0 - this.cower * 0.14 - this.pain * 0.13;
        const tugCycle = Math.sin(elapsed * (1.8 + this.cower * 1.6 + this.pain * 3.2));
        const retreatStrain = p >= 0.92 ? Math.max(0, tugCycle) * (0.035 + this.cower * 0.075 + this.pain * 0.085) : 0;

        // Starts tightly pinched inside the 0.14m Ethernet socket, expands radially ONLY after protruding!
        const bulge = THREE.MathUtils.smoothstep(bodyT, 0.15, 1.0);
        bodySx = THREE.MathUtils.lerp(0.16, 1.0, bulge) + this.pain * 0.035 * Math.sin(elapsed * 26);
        bodySy = THREE.MathUtils.lerp(0.16, 1.0, bulge) - this.cower * 0.04;
        bodySz = Math.max(0.02, bodyT * (wallSquash - retreatStrain));
        this.bodyNode.scale.set(bodySx, bodySy, bodySz);

        const heave = Math.sin(elapsed * 1.75) * 0.018 * bodyT;
        const spasm = this.pain * Math.sin(elapsed * 29.0) * 0.028;
        // Gravity sag as it clears the port + recoils slightly back toward wall when cowering/pained
        this.bodyNode.position.set(
          rp.x + spasm * 0.65,
          rp.y - (this.cower * 0.05 + this.pain * 0.04) * bodyT + heave,
          rp.z + (this.cower * 0.09 + this.pain * 0.08 + retreatStrain * 0.22) * bodyT
        );
        this.bodyNode.rotation.set(
          rr.x + (this.cower * 0.16 + this.pain * 0.12) * bodyT + heave * 1.1,
          rr.y + this.cower * 0.12 * Math.sin(elapsed * 0.9) * bodyT + spasm * 1.3,
          rr.z + Math.sin(elapsed * 1.1) * 0.035 * bodyT + spasm
        );
      }
      if (this.limbRig) {
        this.limbRig.visible = this.bodyNode.visible;
        this.limbRig.position.copy(this.bodyNode.position);
        this.limbRig.rotation.copy(this.bodyNode.rotation);
        this.limbRig.scale.set(1, 1, 1);
      }
    }

    // 4. Primary Weeping Head & Emaciated Arms: unfurl out of the emerging chest mass in Stage 4!
    // Each limb's attachment point tracks (rp.x * bodySx, rp.y * bodySy, rp.z * bodySz) while its own scale stays uniform.
    if (this.headNode) {
      const rp = this.restPos.get(this.headNode)!;
      const rr = this.restRot.get(this.headNode)!;
      this.headNode.visible = this.emerged && limbsT > 0.02;
      this.headNode.position.set(rp.x * bodySx, rp.y * bodySy, rp.z * bodySz);
      const hs = THREE.MathUtils.lerp(0.28, 1.0, limbsT);
      this.headNode.scale.setScalar(hs);
      const idleDroop = 0.22 + Math.sin(elapsed * 1.55) * 0.06 + (1.0 - limbsT) * 0.55;
      const shameTurn = this.cower * 0.58 + this.pain * 0.34;
      const painJolt = this.pain * Math.sin(elapsed * 33.0) * 0.24;
      const painRoll = this.pain * Math.cos(elapsed * 27.0) * 0.22;
      this.headNode.rotation.set(
        rr.x + idleDroop + this.cower * 0.34 - this.pain * 0.18 + painJolt * 0.5,
        rr.y + shameTurn + painJolt,
        rr.z + 0.16 + this.cower * 0.26 + painRoll
      );
    }

    const armScale = THREE.MathUtils.lerp(0.22, 1.0, limbsT);
    if (this.armLNode) {
      const rp = this.restPos.get(this.armLNode)!;
      const rr = this.restRot.get(this.armLNode)!;
      this.armLNode.visible = this.emerged && limbsT > 0.02;
      this.armLNode.position.set(rp.x * bodySx, rp.y * bodySy, rp.z * bodySz);
      this.armLNode.scale.setScalar(armScale);
      const idleSway = Math.sin(elapsed * 1.7) * 0.07;
      const tuck = (1.0 - limbsT) * 0.85;
      const lift = -0.18 + tuck + this.cower * 1.24 + this.pain * 0.32 + Math.sin(elapsed * 24) * 0.12 * this.pain;
      const coverIn = this.cower * 0.52 + this.pain * 0.24 + tuck * 0.35;
      this.armLNode.rotation.set(rr.x + lift + idleSway, rr.y - coverIn, rr.z + this.cower * 0.34);
    }
    if (this.armRNode) {
      const rp = this.restPos.get(this.armRNode)!;
      const rr = this.restRot.get(this.armRNode)!;
      this.armRNode.visible = this.emerged && limbsT > 0.02;
      this.armRNode.position.set(rp.x * bodySx, rp.y * bodySy, rp.z * bodySz);
      this.armRNode.scale.setScalar(armScale);
      const idleSway = Math.cos(elapsed * 1.55) * 0.07;
      const tuck = (1.0 - limbsT) * 0.85;
      const lift = -0.14 + tuck + this.cower * 1.30 + this.pain * 0.34 + Math.cos(elapsed * 26) * 0.12 * this.pain;
      const coverIn = this.cower * 0.54 + this.pain * 0.26 + tuck * 0.35;
      this.armRNode.rotation.set(rr.x + lift + idleSway, rr.y + coverIn, rr.z - this.cower * 0.34);
    }
    if (this.armExtraNode) {
      const rp = this.restPos.get(this.armExtraNode)!;
      const rr = this.restRot.get(this.armExtraNode)!;
      this.armExtraNode.visible = this.emerged && limbsT > 0.05;
      this.armExtraNode.position.set(rp.x * bodySx, rp.y * bodySy, rp.z * bodySz);
      this.armExtraNode.scale.setScalar(armScale);
      const twitch = Math.sin(elapsed * (3.5 + this.pain * 16.0)) * (0.10 + this.pain * 0.28);
      this.armExtraNode.rotation.set(rr.x + this.cower * 0.42 + twitch, rr.y + 0.22 * this.cower, rr.z + twitch * 0.6);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    lanternOn: boolean,
    inBunker: boolean
  ): WallBlobUpdateResult {
    this.fleshMat.uniforms.uTime.value = elapsed;
    this.tarMat.uniforms.uTime.value = elapsed;

    this.group.getWorldPosition(_wbPos);
    // Focus aim point at Ethernet port / chest height (Y = +1.26) just in front of the wall socket!
    const focusY = _wbPos.y + 1.26;
    const focusZ = _wbPos.z - 0.42;
    const dist = Math.hypot(playerPos.x - _wbPos.x, playerPos.z - focusZ);
    const proximity = inBunker ? THREE.MathUtils.clamp(1 - (dist - 1.1) / 5.2, 0, 1) : 0;

    let muffledTick = false;
    let mumbleTick = false;
    let whisperLine: string | null = null;
    let screechTick = false;

    this.updateOozeDroplets(dt, inBunker);

    // Before touching the Ethernet port: pulsing dark tar blister + faint muffled wet babbling behind concrete
    if (!this.emerged) {
      this.glowLight.intensity = inBunker ? 0.12 + Math.sin(elapsed * 2.4) * 0.04 : 0;
      this.applyPoseFromProgress(elapsed);
      if (inBunker && dist < 4.8) {
        this.muffledCooldown -= dt;
        if (this.muffledCooldown <= 0) {
          this.muffledCooldown = 5.4 + Math.random() * 3.8;
          muffledTick = true;
        }
      }
      return { muffledTick, mumbleTick, whisperLine, screechTick, cower: 0, pain: 0, proximity: proximity * 0.35 };
    }

    // Multi-stage organic ooze-out directly from the Ethernet port over ~3.8 seconds!
    this.emergeProgress = Math.min(1, this.emergeProgress + dt / 3.8);

    // Check if the player is looking at it, and if their lantern beam is hitting it!
    camera.getWorldDirection(_wbDir);
    _wbTo.set(_wbPos.x - camera.position.x, focusY - camera.position.y, focusZ - camera.position.z);
    const camDist = _wbTo.length();
    const aimDot = camDist > 0.05 ? _wbTo.divideScalar(camDist).dot(_wbDir) : 0;

    const lookingAt = inBunker && camDist < 7.2 && aimDot > 0.72 && this.emergeProgress > 0.55;
    const litByLantern = inBunker && lanternOn && camDist < 6.4 && aimDot > 0.80 && this.emergeProgress > 0.65;

    this.cower = THREE.MathUtils.lerp(this.cower, lookingAt || litByLantern ? 1.0 : 0.0, Math.min(1, dt * (lookingAt ? 4.4 : 1.8)));
    this.pain = THREE.MathUtils.lerp(this.pain, litByLantern ? 1.0 : 0.0, Math.min(1, dt * (litByLantern ? 6.5 : 2.6)));

    this.fleshMat.uniforms.uCower.value = this.cower;
    this.fleshMat.uniforms.uPain.value = this.pain;
    this.tarMat.uniforms.uCower.value = this.cower;
    this.tarMat.uniforms.uPain.value = this.pain;

    // Screech when a light shines directly on it!
    this.screechCooldown = Math.max(0, this.screechCooldown - dt);
    if (litByLantern && (!this.wasLit || this.screechCooldown <= 0)) {
      if (this.screechCooldown <= 0) {
        screechTick = true;
        this.screechCooldown = 3.2 + Math.random() * 1.4;
        this.mumbleCooldown = Math.max(this.mumbleCooldown, 3.8);
      }
    }
    this.wasLit = litByLantern;

    // Pitiful wet unintelligible mumbling + occasional nonsensical fragments when not actively screeching
    if (inBunker && this.emergeProgress >= 0.85 && !litByLantern) {
      this.mumbleCooldown -= dt;
      if (this.mumbleCooldown <= 0) {
        mumbleTick = true;
        if (this.whisperIdx === 0 || Math.random() < 0.65) {
          whisperLine = BROKEN_WHISPERS[this.whisperIdx % BROKEN_WHISPERS.length];
          this.whisperIdx++;
        }
        this.mumbleCooldown = this.cower > 0.5 ? 3.2 + Math.random() * 2.0 : 4.8 + Math.random() * 2.8;
      }
    }

    // Subtle sickly amber glow inside the ruptured Ethernet socket
    const glowEase = THREE.MathUtils.smoothstep(this.emergeProgress, 0.0, 0.45);
    this.glowLight.intensity = 0.14 + glowEase * (0.42 + this.pain * (0.85 + Math.sin(elapsed * 22) * 0.32));

    this.applyPoseFromProgress(elapsed);

    return {
      muffledTick,
      mumbleTick,
      whisperLine,
      screechTick,
      cower: this.cower,
      pain: this.pain,
      proximity,
    };
  }
}
