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

const WHITE_FALLBACK_TEX = (() => {
  const tex = new THREE.DataTexture(new Uint8Array([215, 200, 185, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
})();

function createWallBlobMaterial(
  fogColor: THREE.Color,
  mapTex: THREE.Texture | null,
  fogDensity: number,
  isCollar: boolean
): THREE.ShaderMaterial {
  const tex = mapTex ?? WHITE_FALLBACK_TEX;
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
      uIsCollar: { value: isCollar ? 1.0 : 0.0 },
      uLampPos: worldFx.uLampPos,
      uLampDir: worldFx.uLampDir,
      uLamp: worldFx.uLamp,
    },
    vertexShader: `
      attribute vec3 aTint;
      uniform float uTime;
      uniform float uCower;
      uniform float uPain;
      uniform float uIsCollar;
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
        // Heavy ragged wet breathing heave across sagging amalgam flesh
        float breath = sin(uTime * 1.65) * 0.5 + 0.5;
        float heave = (0.016 + uCower * 0.012 + uPain * 0.022) * (1.0 - uIsCollar * 0.55);
        float ripple = sin(p.y * 7.2 - uTime * 2.4 + p.x * 4.6) * cos(p.z * 6.5 + uTime * 1.9);
        p += normal * (ripple * heave + breath * 0.012 * (1.0 - uIsCollar * 0.6));

        // Agonized stepped tremor when shined on or stared at
        float snapT = floor(uTime * 18.0);
        float tremble = (uCower * 0.008 + uPain * 0.028) * (1.0 - uIsCollar * 0.7);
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
      uniform float uIsCollar;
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
        float key = clamp(dot(n, normalize(vec3(-0.25, 0.78, -0.58))), 0.0, 1.0);
        float fill = clamp(dot(n, normalize(vec3(0.45, 0.25, 0.55))), 0.0, 1.0);
        float rim = pow(1.0 - clamp(dot(nv, vd), 0.0, 1.0), 2.3);

        // Slow oily downward mucus creep on the collar/tar folds
        vec2 uvSample = vUv + vec2(0.0, -uTime * (0.012 + uIsCollar * 0.018));
        vec3 texCol = texture2D(uMap, uvSample).rgb;
        vec3 base = texCol * vTint * 1.15;

        // Dim clinical bunker ambient + brutal flashlight reveal
        vec3 light = uFogColor * 0.48 + vec3(0.66, 0.72, 0.64) * (0.24 + key * 0.68 + fill * 0.18);
        vec3 toLamp = uLampPos - vWorldPos;
        float ld = length(toLamp);
        vec3 ldir = toLamp / max(ld, 0.001);
        float cone = smoothstep(0.76, 0.94, dot(-ldir, uLampDir));
        float lampHit = uLamp * cone * clamp(dot(n, ldir), 0.0, 1.0) * (15.5 / (4.0 + ld * ld * 0.16));
        light += vec3(1.0, 0.88, 0.68) * lampHit;

        // Slick wet mucus/tar specular sheen — flares horribly under direct light
        float wet = pow(clamp(dot(nv, normalize(vec3(-0.18, 0.84, 0.50) + vd)), 0.0, 1.0), 24.0);
        float lampSpec = pow(clamp(dot(n, normalize(ldir + vd)), 0.0, 1.0), 20.0) * lampHit;
        vec3 col = base * light;
        col += vec3(0.58, 0.36, 0.18) * (wet * (0.36 + uIsCollar * 0.25) + lampSpec * 0.55);
        col += vec3(0.42, 0.22, 0.14) * rim * (0.14 + uPain * 0.35);

        float fogF = 1.0 - exp(-pow(vDist * uFogDensity, 1.55));
        col = mix(col, uFogColor, clamp(fogF, 0.0, 0.90));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Garbled nonsensical half-words leaking out of the unintelligible wet murmuring. */
const BROKEN_WHISPERS: string[] = [
  '…mrrgh— …turn the spoon… …don’t… …hhhh…',
  '…khh… …wet salt… …no eyes, no… …coat rack…',
  '…gghh— …don’t look at… …tuesday’s milk… …can’t fit…',
  '…hhh— …put the bulb… …fold the stairs… …ugly…',
  '…mnhh… …seven teeth in the… …wall is warm… …please…',
  '…shhh… …five fingers left… …turn it off… …bread…',
  '…krrk… …mother’s sleeve… …too bright… …not a door…',
  '…hhnn— …still buttoning… …go up… …don’t count us…',
];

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
 * - Hidden behind the weeping Ethernet wall port until the player inspects/touches it.
 * - Herniates half out of the concrete wall breach, anchored by wet tar tendons so it CANNOT get out or pull back in.
 * - Knows it is a gruesome mess and does not want to be seen:
 *   - In darkness/unseen: trembles and utters wet unintelligible garbled speech with rare nonsensical fragments.
 *   - When looked at: ducks its head, curls both gaunt arms up over its faces, and tries hopelessly to squeeze back into the wall.
 *   - When a lantern shines on it: screeches in agony, convulses, scrabbles its hands over its faces, and wrenches backward against the concrete.
 */
export class WallBlob {
  public readonly group = new THREE.Group();
  private rootWrap = new THREE.Group();
  private fleshMat: THREE.ShaderMaterial;
  private collarMat: THREE.ShaderMaterial;
  private glowLight: THREE.PointLight;

  private collarNode: THREE.Object3D | null = null;
  private bodyNode: THREE.Object3D | null = null;
  private headNode: THREE.Object3D | null = null;
  private armLNode: THREE.Object3D | null = null;
  private armRNode: THREE.Object3D | null = null;
  private armExtraNode: THREE.Object3D | null = null;
  private restPos = new Map<THREE.Object3D, THREE.Vector3>();
  private restRot = new Map<THREE.Object3D, THREE.Euler>();

  public emerged = false;
  private emergeProgress = 0; // 0 = inside wall, 1 = trapped half-out
  public cower = 0; // 0..1 shame/hiding when looked at
  public pain = 0; // 0..1 agony when shined on with lantern
  private mumbleCooldown = 2.8;
  private muffledCooldown = 3.5;
  private screechCooldown = 0;
  private whisperIdx = 0;
  private wasLit = false;

  constructor(fogColor: THREE.Color, fogDensity = 0.022) {
    this.fleshMat = createWallBlobMaterial(fogColor, null, fogDensity, false);
    this.collarMat = createWallBlobMaterial(fogColor, null, fogDensity, true);
    this.group.add(this.rootWrap);
    this.rootWrap.visible = false;

    this.glowLight = new THREE.PointLight(0x7c3410, 0, 4.5, 1.9);
    this.glowLight.position.set(0, 0.85, -0.55);
    this.group.add(this.glowLight);

    loadWallBlobProto()
      .then((proto) => {
        const clone = proto.clone(true);
        let fleshMap: THREE.Texture | null = null;
        let tarMap: THREE.Texture | null = null;
        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const std = m.material as THREE.MeshStandardMaterial | undefined;
          if (m.name.startsWith('WallBlob_Collar') && std?.map) tarMap = std.map;
          else if (std?.map && !fleshMap) fleshMap = std.map;
        });
        if (fleshMap) {
          (fleshMap as THREE.Texture).wrapS = THREE.RepeatWrapping;
          (fleshMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
          this.fleshMat.uniforms.uMap.value = fleshMap;
        }
        if (tarMap) {
          (tarMap as THREE.Texture).wrapS = THREE.RepeatWrapping;
          (tarMap as THREE.Texture).wrapT = THREE.RepeatWrapping;
          this.collarMat.uniforms.uMap.value = tarMap;
        }

        clone.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.frustumCulled = false;
          if (m.name.startsWith('WallBlob_Collar')) {
            m.material = this.collarMat;
            this.collarNode = m;
          } else {
            m.material = this.fleshMat;
            if (m.name.startsWith('WallBlob_Body')) this.bodyNode = m;
            else if (m.name.startsWith('WallBlob_HeadMain')) this.headNode = m;
            else if (m.name.startsWith('WallBlob_ArmL')) this.armLNode = m;
            else if (m.name.startsWith('WallBlob_ArmR')) this.armRNode = m;
            else if (m.name.startsWith('WallBlob_ArmExtra')) this.armExtraNode = m;
          }
        });

        // Chain head & arms onto WallBlob_Body so when the torso recoils toward the wall they move cohesively!
        clone.updateMatrixWorld(true);
        if (this.bodyNode) {
          for (const child of [this.headNode, this.armLNode, this.armRNode, this.armExtraNode]) {
            if (child) this.bodyNode.attach(child);
          }
        }
        for (const node of [this.collarNode, this.bodyNode, this.headNode, this.armLNode, this.armRNode, this.armExtraNode]) {
          if (node) {
            this.restPos.set(node, node.position.clone());
            this.restRot.set(node, node.rotation.clone());
          }
        }

        this.rootWrap.add(clone);
      })
      .catch(() => {
        /* ignore load errors */
      });
  }

  public triggerEmerge(): void {
    if (this.emerged) return;
    this.emerged = true;
    this.rootWrap.visible = true;
    this.mumbleCooldown = 3.2;
    this.screechCooldown = 1.6; // Let the emerge squelch land before light screech can trigger
  }

  public snapEmerged(): void {
    this.emerged = true;
    this.emergeProgress = 1;
    this.rootWrap.visible = true;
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
    this.rootWrap.visible = false;
    this.glowLight.intensity = 0;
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
    this.collarMat.uniforms.uTime.value = elapsed;

    this.group.getWorldPosition(_wbPos);
    // Focus aim point at chest/head height just in front of the wall breach
    const focusY = _wbPos.y + 0.95;
    const focusZ = _wbPos.z - 0.45;
    const dist = Math.hypot(playerPos.x - _wbPos.x, playerPos.z - focusZ);
    const proximity = inBunker ? THREE.MathUtils.clamp(1 - (dist - 1.1) / 5.2, 0, 1) : 0;

    let muffledTick = false;
    let mumbleTick = false;
    let whisperLine: string | null = null;
    let screechTick = false;

    // Before touching the Ethernet port: faint muffled wet babbling behind the concrete wall
    if (!this.emerged) {
      this.rootWrap.visible = false;
      this.glowLight.intensity = 0;
      if (inBunker && dist < 4.8) {
        this.muffledCooldown -= dt;
        if (this.muffledCooldown <= 0) {
          this.muffledCooldown = 5.4 + Math.random() * 3.8;
          muffledTick = true;
        }
      }
      return { muffledTick, mumbleTick, whisperLine, screechTick, cower: 0, pain: 0, proximity: proximity * 0.35 };
    }

    // Emerge smoothly out of the concrete wall over ~2.3 seconds
    this.rootWrap.visible = true;
    this.emergeProgress = Math.min(1, this.emergeProgress + dt / 2.3);
    const eEase = this.emergeProgress * this.emergeProgress * (3 - 2 * this.emergeProgress);

    // Check if the player is looking at it, and if their lantern beam is hitting it!
    camera.getWorldDirection(_wbDir);
    _wbTo.set(_wbPos.x - camera.position.x, focusY - camera.position.y, focusZ - camera.position.z);
    const camDist = _wbTo.length();
    const aimDot = camDist > 0.05 ? _wbTo.divideScalar(camDist).dot(_wbDir) : 0;

    const lookingAt = inBunker && camDist < 7.2 && aimDot > 0.72;
    const litByLantern = inBunker && lanternOn && camDist < 6.4 && aimDot > 0.80 && this.emergeProgress > 0.45;

    this.cower = THREE.MathUtils.lerp(this.cower, lookingAt || litByLantern ? 1.0 : 0.0, Math.min(1, dt * (lookingAt ? 4.4 : 1.8)));
    this.pain = THREE.MathUtils.lerp(this.pain, litByLantern ? 1.0 : 0.0, Math.min(1, dt * (litByLantern ? 6.5 : 2.6)));

    this.fleshMat.uniforms.uCower.value = this.cower;
    this.fleshMat.uniforms.uPain.value = this.pain;
    this.collarMat.uniforms.uCower.value = this.cower;
    this.collarMat.uniforms.uPain.value = this.pain;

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
        // Roughly half the time, a few broken nonsensical words leak through the unintelligible babble
        if (Math.random() < 0.58) {
          whisperLine = BROKEN_WHISPERS[this.whisperIdx % BROKEN_WHISPERS.length];
          this.whisperIdx++;
        }
        this.mumbleCooldown = this.cower > 0.5 ? 4.4 + Math.random() * 2.6 : 6.2 + Math.random() * 3.8;
      }
    }

    // Subtle sickly amber glow inside the tar hernia
    this.glowLight.intensity = eEase * (0.45 + this.pain * (0.9 + Math.sin(elapsed * 22) * 0.35));

    // --- Procedural Pitiful Animations ---
    // Scale entire protrusion smoothly out of the concrete wall along Z (depth)
    const wallSquash = 1.0 - this.cower * 0.16 - this.pain * 0.14;
    // Hopeless retreat tug: tries to squeeze back into the concrete socket, catches on its own swollen bulk, slips back out!
    const tugCycle = Math.sin(elapsed * (1.8 + this.cower * 1.6 + this.pain * 3.2));
    const retreatStrain = Math.max(0, tugCycle) * (0.04 + this.cower * 0.08 + this.pain * 0.09);

    this.rootWrap.scale.set(
      0.52 + 0.48 * eEase + this.pain * 0.04 * Math.sin(elapsed * 26),
      0.58 + 0.42 * eEase - this.cower * 0.05,
      Math.max(0.06, eEase * (wallSquash - retreatStrain))
    );

    if (this.bodyNode) {
      const rp = this.restPos.get(this.bodyNode)!;
      const rr = this.restRot.get(this.bodyNode)!;
      const heave = Math.sin(elapsed * 1.65) * 0.022;
      const spasm = this.pain * Math.sin(elapsed * 29.0) * 0.032;
      // Pull torso backward (+Z toward concrete wall) & sag slightly down when cowering/pained
      this.bodyNode.position.set(
        rp.x + spasm * 0.7,
        rp.y - this.cower * 0.07 - this.pain * 0.05 + heave,
        rp.z + this.cower * 0.11 + this.pain * 0.09 + retreatStrain * 0.25
      );
      this.bodyNode.rotation.set(
        rr.x + this.cower * 0.18 + this.pain * 0.14 + heave * 1.2,
        rr.y + this.cower * 0.14 * Math.sin(elapsed * 0.9) + spasm * 1.4,
        rr.z + Math.sin(elapsed * 1.1) * 0.04 + spasm
      );
    }

    if (this.headNode) {
      const rr = this.restRot.get(this.headNode)!;
      // Droops miserably in the dark; ducks low & turns sharply away from your gaze/light!
      const idleDroop = 0.24 + Math.sin(elapsed * 1.55) * 0.06;
      const shameTurn = this.cower * 0.58 + this.pain * 0.34;
      const painJolt = this.pain * Math.sin(elapsed * 33.0) * 0.24;
      const painRoll = this.pain * Math.cos(elapsed * 27.0) * 0.22;
      this.headNode.rotation.set(
        rr.x + idleDroop + this.cower * 0.36 - this.pain * 0.18 + painJolt * 0.5,
        rr.y + shameTurn + painJolt,
        rr.z + 0.18 + this.cower * 0.28 + painRoll
      );
    }

    // Both gaunt human arms curl UP & INWARD over its primary head & chest faces to hide from sight & light!
    if (this.armLNode) {
      const rr = this.restRot.get(this.armLNode)!;
      const idleSway = Math.sin(elapsed * 1.7) * 0.07;
      const lift = -0.22 + this.cower * 1.28 + this.pain * 0.32 + Math.sin(elapsed * 24) * 0.12 * this.pain;
      const coverIn = this.cower * 0.52 + this.pain * 0.24;
      this.armLNode.rotation.set(rr.x + lift + idleSway, rr.y - coverIn, rr.z + this.cower * 0.34);
    }
    if (this.armRNode) {
      const rr = this.restRot.get(this.armRNode)!;
      const idleSway = Math.cos(elapsed * 1.55) * 0.07;
      const lift = -0.18 + this.cower * 1.34 + this.pain * 0.34 + Math.cos(elapsed * 26) * 0.12 * this.pain;
      const coverIn = this.cower * 0.54 + this.pain * 0.26;
      this.armRNode.rotation.set(rr.x + lift + idleSway, rr.y + coverIn, rr.z - this.cower * 0.34);
    }

    if (this.armExtraNode) {
      const rr = this.restRot.get(this.armExtraNode)!;
      const twitch = Math.sin(elapsed * (3.5 + this.pain * 16.0)) * (0.10 + this.pain * 0.28);
      this.armExtraNode.rotation.set(rr.x + this.cower * 0.42 + twitch, rr.y + 0.22 * this.cower, rr.z + twitch * 0.6);
    }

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
