import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { loadGLBModel, loadGLBWithAnimations } from '../engine/assetLoader';
import { batchStatic } from '../engine/batchStatic';
import { BoxCollider, WalkBounds, makeBoxFromCenter } from './collision';
import { HubHaunt, HubVoices } from './hubHaunt';
import { Interactable } from './interactable';
import { Photograph } from './photoSystem';

export interface HubCallbacks {
  onTakeDisc: () => void;
  onCrossMirror: () => void;
  onInspectBoard?: () => void;
  hasDisc: () => boolean;
  getDiscColor: () => DiscColor;
  voices: HubVoices;
}

/**
 * Site-19 Annex 093 Hub (1974).
 * Quiet, atmospheric containment room with SCP-093 color-resonance mechanics:
 * - Untouched SCP-093 rests in raw cinnabar red on the pedestal
 * - Taking SCP-093 shifts the disc to the player's randomly assigned personal color
 *   (Cerulean Blue / Verdant Green / Deep Violet / Amber Yellow)
 * - Placing the disc onto the containment mirror plays an activation animation before crossing
 */
export class HubScene {
  public readonly scene = new THREE.Scene();
  public readonly colliders: BoxCollider[] = [];
  public readonly walkBounds: WalkBounds = { minX: -2.58, maxX: 2.58, minZ: -2.42, maxZ: 2.45 };
  public readonly interactables: Interactable[] = [];
  public readonly spawnPos = new THREE.Vector3(0.0, 0.0, 1.55);
  public readonly spawnYaw = 0;

  private static readonly LOBBY_SPAWNS: readonly [number, number, number][] = [
    [0.0, 0.0, 1.55],
    [-1.05, 0.0, 1.45],
    [1.05, 0.0, 1.65],
    [-0.65, 0.0, 0.58],
    [0.52, 0.0, 0.42],
  ];

  public getSpawnPosition(slot = 1): THREE.Vector3 {
    const idx = Math.max(0, Math.min(HubScene.LOBBY_SPAWNS.length - 1, slot - 1));
    const [x, y, z] = HubScene.LOBBY_SPAWNS[idx];
    return new THREE.Vector3(x, y, z);
  }

  private playerModel: THREE.Group | null = null;
  private playerMixer: THREE.AnimationMixer | null = null;
  private lastHubElapsed = 0;
  private pedestalDisc: THREE.Object3D | null = null;
  private discMeshes: THREE.Mesh[] = [];
  private enclosureGroup = new THREE.Group();
  private mirrorLight: THREE.PointLight | null = null;
  private discLight: THREE.PointLight | null = null;
  private activeDiscColor: DiscColor | null = null;
  private requiredCanonColor: DiscColor | null = null;
  private requiredCanonStage = 1;
  private discPromptItem: Interactable | null = null;
  private mirrorPromptItem: Interactable | null = null;
  private placedDiscGroup = new THREE.Group();
  private placedDiscMat: THREE.MeshStandardMaterial | null = null;
  private placedDiscLight: THREE.PointLight | null = null;
  private mirrorRippleMesh: THREE.Mesh | null = null;
  private mirrorRippleMat: THREE.ShaderMaterial | null = null;
  private portalActivation = 0;
  private loaded = false;
  private haunt: HubHaunt;
  private roomLights: Array<{ light: THREE.PointLight; base: number }> = [];
  private stage = 0;
  private hemi = new THREE.HemisphereLight(0x4a5552, 0x0b0a09, 0.36);
  private cb: HubCallbacks;

  constructor(cb: HubCallbacks) {
    this.cb = cb;
    this.scene.background = new THREE.Color(0x050606);
    this.scene.fog = new THREE.FogExp2(0x050606, 0.045);

    this.setupLighting();
    this.buildEnclosure();
    this.buildMirrorPlacementVisuals();
    this.setupColliders();
    this.setupInteractables(cb);
    this.haunt = new HubHaunt(cb.voices, this.interactables, this.colliders);
    this.scene.add(this.haunt.group);
  }

  public get wrongness(): number {
    return this.haunt.wrongness;
  }

  /** How many colours have already been through. The room remembers each of them. */
  public setStage(stage: number, photos: Photograph[]): void {
    this.stage = stage;
    this.haunt.reset(stage, photos);
  }

  public discTaken(): void {
    this.haunt.discTaken();
  }

  private setupLighting(): void {
    this.scene.add(this.hemi);

    const addPt = (color: number, intensity: number, dist: number, x: number, y: number, z: number) => {
      const l = new THREE.PointLight(color, intensity, dist, 1.9);
      l.position.set(x, y, z);
      this.scene.add(l);
      this.roomLights.push({ light: l, base: intensity });
      return l;
    };

    addPt(0xc2e6c8, 6.2, 8.5, 0.85, 2.95, -0.7); // dim overhead fluorescent
    addPt(0xffb458, 11.0, 9.0, 0.11, 2.08, -0.3); // bare hanging tungsten work-lamp
    addPt(0xffbe68, 3.2, 4.2, 1.95, 1.15, 0.72); // desk lamp
    this.mirrorLight = addPt(0x529ad4, 6.8, 6.8, -0.22, 1.55, -1.8); // anomaly mirror glow
    this.discLight = addPt(0xff3018, 3.6, 4.4, -0.22, 1.12, -1.3); // SCP-093 disc glow (shifts on intake!)
    addPt(0x36d66e, 3.5, 4.5, 1.62, 1.25, -0.08); // CRT phosphor glow
    addPt(0xff2214, 2.4, 3.6, 1.94, 2.5, -2.25); // bulkhead warning lamp

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x060707, roughness: 0.96 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.26;
    this.scene.add(ground);
  }

  private buildEnclosure(): void {
    const concrete = new THREE.MeshStandardMaterial({ color: 0x191b18, roughness: 0.96, flatShading: true });
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(5.88, 3.5, 0.24), concrete);
    frontWall.position.set(0, 1.75, 2.74);
    this.enclosureGroup.add(frontWall);

    const leftTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.15, 1.95), concrete);
    leftTop.position.set(-2.82, 2.42, 1.78);
    this.enclosureGroup.add(leftTop);

    const rightTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.55, 2.75), concrete);
    rightTop.position.set(2.82, 2.22, 1.38);
    this.enclosureGroup.add(rightTop);

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.24, 5.75), concrete);
    ceiling.position.set(0, 3.52, 0.0);
    this.enclosureGroup.add(ceiling);

    this.enclosureGroup.visible = false;
    this.scene.add(this.enclosureGroup);
  }

  /**
   * 3D SCP-093 disc adhered to the mirror glass + expanding liquid-portal ripple overlay
   * shown during the lobby CD/disc placement animation before crossing into the portal.
   */
  private buildMirrorPlacementVisuals(): void {
    // Mirror glass front surface in hub.glb is at (-0.22, 1.42, -2.125), 1.58m x 2.30m
    this.placedDiscMat = new THREE.MeshStandardMaterial({
      color: DISC_COLORS.blue.hex,
      emissive: DISC_COLORS.blue.hex,
      emissiveIntensity: 1.35,
      roughness: 0.3,
      metalness: 0.18,
    });
    const discBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.088, 0.022, 24),
      this.placedDiscMat
    );
    discBody.rotation.x = Math.PI / 2;
    this.placedDiscGroup.add(discBody);

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.022, 0.036, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    innerRing.position.z = 0.013;
    this.placedDiscGroup.add(innerRing);

    this.placedDiscLight = new THREE.PointLight(DISC_COLORS.blue.hex, 0, 5.2, 1.7);
    this.placedDiscLight.position.set(0, 0, 0.14);
    this.placedDiscGroup.add(this.placedDiscLight);

    this.placedDiscGroup.position.set(-0.22, 1.48, -2.108);
    this.placedDiscGroup.visible = false;
    this.scene.add(this.placedDiscGroup);

    this.mirrorRippleMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uColor: { value: new THREE.Color(DISC_COLORS.blue.hex) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uProgress;
        uniform vec3 uColor;
        void main() {
          if (uProgress <= 0.001) discard;
          vec2 center = vec2(0.5, 0.526);
          vec2 delta = (vUv - center) * vec2(1.0, 1.46);
          float dist = length(delta);

          // Expanding activation wave radiating from the placed disc
          float front = uProgress * 1.15;
          float waveEdge = exp(-pow((dist - front) * 11.0, 2.0)) * (1.0 - uProgress * 0.25);
          float innerActive = smoothstep(front + 0.06, front - 0.12, dist);
          float ripples = (sin(dist * 34.0 - uTime * 7.5) * 0.5 + 0.5) * innerActive;
          float coreGlow = exp(-dist * 5.2) * (0.45 + 0.55 * uProgress);

          // Soft rectangular edge mask so glow stays cleanly inside mirror frame
          float edgeX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
          float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
          float frameMask = edgeX * edgeY;

          vec3 hotCol = mix(uColor, vec3(0.95, 0.98, 1.0), clamp(waveEdge * 0.8 + coreGlow * 0.45, 0.0, 1.0));
          float alpha = (waveEdge * 0.85 + ripples * 0.34 * uProgress + coreGlow * 0.6 + innerActive * uProgress * 0.28) * frameMask;
          gl_FragColor = vec4(hotCol, clamp(alpha, 0.0, 0.96));
        }
      `,
    });
    this.mirrorRippleMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.54, 2.26), this.mirrorRippleMat);
    this.mirrorRippleMesh.position.set(-0.22, 1.42, -2.116);
    this.mirrorRippleMesh.visible = false;
    this.scene.add(this.mirrorRippleMesh);
  }

  private setupColliders(): void {
    this.colliders.push(makeBoxFromCenter(-0.22, 1.4, -2.16, 2.15, 2.8, 0.6));
    this.colliders.push(makeBoxFromCenter(-0.22, 0.6, -1.38, 0.9, 1.2, 0.76));
    this.colliders.push(makeBoxFromCenter(0.88, 0.4, 0.82, 0.84, 0.9, 0.72));
    this.colliders.push(makeBoxFromCenter(-2.12, 0.5, 1.05, 1.05, 1.1, 1.95));
    this.colliders.push(makeBoxFromCenter(-2.18, 0.45, -2.08, 0.62, 0.9, 0.62));
    this.colliders.push(makeBoxFromCenter(2.08, 1.1, -1.56, 1.05, 2.2, 1.05));
    this.colliders.push(makeBoxFromCenter(2.12, 0.7, 0.18, 1.0, 1.4, 1.65));
    this.colliders.push(makeBoxFromCenter(1.28, 0.45, 0.45, 0.48, 0.9, 0.48));
  }

  private setupInteractables(cb: HubCallbacks): void {
    this.discPromptItem = {
      id: 'hub_disc',
      label: 'E · TAKE IT',
      position: new THREE.Vector3(-0.22, 1.12, -1.39),
      size: [0.30, 0.08, 0.31],
      radius: 1.75,
      enabled: () => !cb.hasDisc(),
      onInteract: cb.onTakeDisc,
    };
    this.interactables.push(this.discPromptItem);

    this.mirrorPromptItem = {
      id: 'hub_mirror',
      label: 'E · PRESS THE DISC TO THE GLASS',
      position: new THREE.Vector3(-0.22, 1.42, -2.14),
      size: [1.58, 2.30, 0.14],
      radius: 2.15,
      onInteract: cb.onCrossMirror,
    };
    this.interactables.push(this.mirrorPromptItem);
    this.interactables.push({
      id: 'hub_corkboard',
      label: 'E · EXAMINE FILES & PHOTOGRAPHS',
      position: new THREE.Vector3(-2.61, 1.66, -0.58),
      size: [0.16, 1.36, 2.24],
      radius: 1.95,
      enabled: () => !!this.cb.onInspectBoard,
      onInteract: () => this.cb.onInspectBoard?.(),
    });
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    const [hub, playerAsset] = await Promise.all([
      loadGLBModel('./models/hub.glb', true),
      loadGLBWithAnimations('./models/player.glb', true),
    ]);
    const player = playerAsset.scene;
    this.playerModel = player;
    this.playerModel.position.set(-0.78, 0, 1.38);
    player.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.frustumCulled = false;
        if (m.name.includes('PAC_HeldDisc')) {
          const mat = Array.isArray(m.material) ? m.material[0].clone() : m.material.clone();
          if (mat instanceof THREE.MeshStandardMaterial) {
            mat.emissiveMap = null;
            mat.color.setHex(0xd82c18);
            mat.emissive.setHex(0xd82c18);
            mat.emissiveIntensity = 0.85;
          }
          m.material = mat;
        }
      }
    });
    if (playerAsset.animations.length > 0) {
      this.playerMixer = new THREE.AnimationMixer(player);
      const idleClip = playerAsset.animations.find((a) => a.name === 'Idle') ?? playerAsset.animations[0];
      if (idleClip) {
        this.playerMixer.clipAction(idleClip).play();
      }
    }

    hub.traverse((obj) => {
      if (obj.name.includes('AC_SCP093_Disc')) {
        this.pedestalDisc = obj;
        obj.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            // Clone material and clear emissiveMap so we can tint SCP-093's stone hue cleanly per player!
            const prep = (mat: THREE.Material) => {
              const c = mat.clone();
              if (c instanceof THREE.MeshStandardMaterial) {
                c.emissiveMap = null;
              }
              return c;
            };
            if (Array.isArray(m.material)) {
              m.material = m.material.map(prep);
            } else if (m.material) {
              m.material = prep(m.material);
            }
            this.discMeshes.push(m);
          }
        });
      }
    });

    this.scene.add(hub);
    this.scene.add(player);
    batchStatic(this.scene, this);
    this.loaded = true;
    this.applyDiscColorVisuals();
  }

  /**
   * Apply the player's SCP-093 resonance color (or null for untouched raw cinnabar red).
   */
  public setDiscColor(color: DiscColor | null): void {
    this.activeDiscColor = color;
    if (this.discPromptItem) {
      this.discPromptItem.label = 'E · TAKE IT';
    }
    this.refreshMirrorPrompt();
    this.applyDiscColorVisuals();
  }

  public setRequiredCanonColor(requiredColor: DiscColor | null, stageNumber = 1): void {
    this.requiredCanonColor = requiredColor;
    this.requiredCanonStage = stageNumber;
    this.refreshMirrorPrompt();
  }

  private refreshMirrorPrompt(): void {
    if (!this.mirrorPromptItem) return;
    if (!this.activeDiscColor) {
      this.mirrorPromptItem.label = 'E · MIRROR';
      return;
    }
    if (this.requiredCanonColor && this.activeDiscColor !== this.requiredCanonColor) {
      this.mirrorPromptItem.label = `${DISC_COLORS[this.requiredCanonColor].shortLabel} FIRST (${this.requiredCanonStage}/5)`;
      return;
    }
    this.mirrorPromptItem.label = 'E · PRESS THE DISC TO THE GLASS';
  }

  public resetMirrorPlacement(): void {
    this.portalActivation = 0;
    this.placedDiscGroup.visible = false;
    if (this.placedDiscLight) this.placedDiscLight.intensity = 0;
    if (this.mirrorRippleMesh) this.mirrorRippleMesh.visible = false;
    if (this.mirrorRippleMat) this.mirrorRippleMat.uniforms.uProgress.value = 0;
    this.applyDiscColorVisuals();
  }

  public setMirrorPlacedDisc(color: DiscColor, visible: boolean): void {
    const hex = DISC_COLORS[color].hex;
    this.placedDiscGroup.visible = visible;
    if (this.placedDiscMat) {
      this.placedDiscMat.color.setHex(hex);
      this.placedDiscMat.emissive.setHex(hex);
    }
    if (this.placedDiscLight) {
      this.placedDiscLight.color.setHex(hex);
      this.placedDiscLight.intensity = visible ? 6.5 : 0;
    }
  }

  public setMirrorPortalActivation(progress: number, color: DiscColor, elapsed: number): void {
    this.portalActivation = THREE.MathUtils.clamp(progress, 0, 1);
    const hex = DISC_COLORS[color].hex;
    if (this.mirrorRippleMesh && this.mirrorRippleMat) {
      this.mirrorRippleMesh.visible = this.portalActivation > 0.001;
      this.mirrorRippleMat.uniforms.uProgress.value = this.portalActivation;
      this.mirrorRippleMat.uniforms.uTime.value = elapsed;
      this.mirrorRippleMat.uniforms.uColor.value.setHex(hex);
    }
    if (this.mirrorLight) {
      this.mirrorLight.color.setHex(hex);
      this.mirrorLight.intensity = 7.2 + this.portalActivation * 16.0;
    }
    if (this.placedDiscLight && this.placedDiscGroup.visible) {
      this.placedDiscLight.intensity = 6.5 + this.portalActivation * 8.5;
    }
  }

  private applyDiscColorVisuals(): void {
    const hex = this.activeDiscColor ? DISC_COLORS[this.activeDiscColor].hex : 0xd82c18;
    const lightHex = this.activeDiscColor ? DISC_COLORS[this.activeDiscColor].hex : 0xff3018;

    if (this.discLight) {
      this.discLight.color.setHex(lightHex);
    }
    if (this.mirrorLight) {
      // Tint mirror glow authentically to the active test color (no more forced 65% Blue bias!)
      if (this.activeDiscColor) {
        this.mirrorLight.color.setHex(hex);
      } else {
        this.mirrorLight.color.setHex(0x8ba2b6);
      }
    }

    for (const mesh of this.discMeshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.color.setHex(hex);
          mat.emissive.setHex(hex);
          mat.emissiveIntensity = this.activeDiscColor ? 0.85 : 0.42;
        }
      }
    }
  }

  public setTitleMode(isTitle: boolean): void {
    this.enclosureGroup.visible = !isTitle;
    if (this.playerModel) this.playerModel.visible = isTitle;
    // Prevent showing TWO SCP-093 discs simultaneously on the Title Screen (player holds one already!)
    if (this.pedestalDisc) this.pedestalDisc.visible = !isTitle && !this.cb.hasDisc();
  }

  public setPedestalDiscVisible(visible: boolean): void {
    if (this.pedestalDisc) this.pedestalDisc.visible = visible;
    if (this.discLight) this.discLight.intensity = visible ? 3.8 : 0.9;
  }

  public update(elapsed: number, isTitle: boolean, camera?: THREE.PerspectiveCamera): void {
    const dt = Math.min(0.05, Math.max(0, elapsed - this.lastHubElapsed));
    this.lastHubElapsed = elapsed;
    if (this.playerMixer && isTitle && dt > 0) {
      this.playerMixer.update(dt);
    }
    if (this.mirrorLight && this.portalActivation <= 0.001) {
      this.mirrorLight.intensity = 6.5 + Math.sin(elapsed * 1.4) * 0.7;
    }
    if (this.discLight && this.pedestalDisc?.visible) {
      this.discLight.intensity = 3.6 + Math.sin(elapsed * 2.2) * 0.55;
    }
    if (!isTitle && camera) {
      this.haunt.update(dt, elapsed, camera);
      // Every time back, a little less light, and the tubes a little less sure of themselves
      const keep = Math.max(0.22, 1 - this.stage * 0.17);
      this.hemi.intensity = 0.36 * keep;
      const flicker = this.stage > 0 && Math.sin(elapsed * 27) * Math.sin(elapsed * 5.3 + this.stage) > 0.72 ? 0.35 : 1;
      for (let i = 0; i < Math.min(3, this.roomLights.length); i++) {
        const entry = this.roomLights[i];
        entry.light.intensity = entry.base * keep * (i === 0 ? flicker : 1);
      }
    }
    if (isTitle && camera) {
      const a = 0.48 + Math.sin(elapsed * 0.11) * 0.25;
      camera.position.set(Math.sin(a) * 5.2, 2.25, Math.cos(a) * 5.2 + 0.4);
      camera.lookAt(-0.18, 1.26, -0.58);
      camera.rotateY(0.3); // the room sits to the right, clear of the menu
    }
  }
}
