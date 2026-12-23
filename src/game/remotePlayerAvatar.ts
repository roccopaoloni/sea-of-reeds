import * as THREE from 'three';
import { DISC_COLORS, DiscColor } from '../content/intake';
import { loadGLBWithAnimations } from '../engine/assetLoader';
import { GameArea, PlayerPose } from '../net/protocol';

type AnimStateName =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'CrouchIdle'
  | 'CrouchWalk'
  | 'Jump'
  | 'Climb'
  | 'Sit';

function safeNum(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * 3D remote teammate avatar built from the rigged & animated 1974 Masked Field Explorer (`public/models/player.glb`).
 * - Plays smooth crossfaded Blender skeletal animations: Idle, Walk, Run, CrouchIdle, CrouchWalk, Jump, Climb, Sit
 * - Dynamically tints `PAC_HeldDisc` cleanly to that player's unique SCP-093 color (neutral carved stone + emissive glow)
 * - Drives a real narrow-beam 1960s lantern SpotLight aimed by their look yaw/pitch when their lantern is on
 * - NaN-proof & frustum-cull-proof so remote teammates NEVER disappear leaving only their head color pip!
 */
export class RemotePlayerAvatar {
  public readonly peerId: string;
  public readonly root = new THREE.Group();
  public currentPos = new THREE.Vector3();
  public currentYaw = 0;
  public currentPitch = 0;
  public currentArea: GameArea = 'hub';
  public underground = false;
  public alive = true;
  public extracted = false;
  public slot = 1;
  public seated = false;

  private modelContainer = new THREE.Group();
  private mixer: THREE.AnimationMixer | null = null;
  private animActions = new Map<AnimStateName, THREE.AnimationAction>();
  private activeAnim: AnimStateName | null = null;
  private headBone: THREE.Object3D | null = null;
  private handLBone: THREE.Object3D | null = null;
  private handRBone: THREE.Object3D | null = null;

  private heldDiscObj: THREE.Object3D | null = null;
  private heldDiscMat: THREE.MeshStandardMaterial | null = null;
  private discLight: THREE.PointLight;

  private lanternLensMat: THREE.MeshStandardMaterial | null = null;
  private lanternPivot = new THREE.Group();
  private lanternSpot: THREE.SpotLight;
  private lanternTarget = new THREE.Object3D();
  private lanternBeamMesh: THREE.Mesh;
  private lanternBeamMat: THREE.ShaderMaterial;

  private muzzleMesh: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private muzzleTimer = 0;
  private cameraFlashLight: THREE.PointLight;
  private cameraFlashTimer = 0;

  /** Tiny diegetic radio-pack tally LED on back of shoulder (replaces floating Sims plumbob). */
  private radioLedMat: THREE.MeshBasicMaterial;
  private radioLed: THREE.Mesh;

  /** Persistent flickering battery lantern left on the floor where this teammate died. */
  private droppedLanternGroup = new THREE.Group();
  private droppedLanternLight: THREE.PointLight;
  private droppedLanternArea: GameArea | null = null;
  private droppedLanternVisible = false;
  private prevAlive = true;
  private hollow = false;
  private lastFooting = new THREE.Vector3();
  private prevLanternOn = false;
  private stepDistAccum = 0;
  private prevStepPos = new THREE.Vector3();
  private hasStepPos = false;
  private onFootstep?: (pos: THREE.Vector3, running: boolean) => void;
  private onLanternToggle?: (pos: THREE.Vector3, on: boolean) => void;

  private targetPos = new THREE.Vector3();
  private targetYaw = 0;
  private targetPitch = 0;
  private targetCrouch = 0;
  public currentCrouch = 0;
  public moveSpeed = 0;
  private grounded = true;
  private climbing = false;
  private hasPose = false;
  private lobbyHasDisc = false;
  private poseHasDisc = false;
  public lanternOn = false;
  private speaking = false;
  /** How loudly they are talking, judged by their own machine. 0 is silent. */
  public loud = 0;
  public get talking(): boolean {
    return this.speaking;
  }
  private discColor: DiscColor = 'blue';
  private tempVec = new THREE.Vector3();

  constructor(peerId: string, slot: number, color: DiscColor) {
    this.peerId = peerId;
    this.slot = slot;
    this.discColor = color;

    this.root.add(this.modelContainer);

    // Vivid colored disc glow in left hand
    this.discLight = new THREE.PointLight(DISC_COLORS[color].hex, 0, 4.2, 1.7);
    this.discLight.position.set(-0.22, 1.12, -0.35);
    this.root.add(this.discLight);

    // Right-hand 1960s battery lantern aimed by teammate's look pitch
    this.lanternPivot.position.set(0.22, 1.05, -0.32);
    this.root.add(this.lanternPivot);

    this.lanternSpot = new THREE.SpotLight(0xffcf8a, 0, 22.0, Math.PI / 5.2, 0.58, 1.6);
    this.lanternSpot.position.set(0, 0, 0);
    this.lanternTarget.position.set(0, 0, -6.0);
    this.lanternPivot.add(this.lanternSpot);
    this.lanternPivot.add(this.lanternTarget);
    this.lanternSpot.target = this.lanternTarget;

    // Subtle dusty Fresnel volumetric cone so teammates' lantern beams visibly slice through dark fog
    const beamGeo = new THREE.ConeGeometry(1.75, 7.6, 12, 1, true);
    beamGeo.translate(0, -3.8, 0);
    beamGeo.rotateX(Math.PI * 0.5);
    this.lanternBeamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffd292) },
        uOpacity: { value: 0.0 },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vN;
        varying vec3 vView;
        void main() {
          float along = smoothstep(0.0, 0.14, 1.0 - vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), 1.75);
          float edge = pow(abs(dot(normalize(vN), normalize(vView))), 1.85);
          float a = along * edge * uOpacity;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    this.lanternBeamMesh = new THREE.Mesh(beamGeo, this.lanternBeamMat);
    this.lanternBeamMesh.frustumCulled = false;
    this.lanternBeamMesh.visible = false;
    this.lanternPivot.add(this.lanternBeamMesh);

    // Brief muzzle flash when remote player fires `.38` service revolver
    this.muzzleMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffd282, transparent: true, opacity: 0.9 })
    );
    this.muzzleMesh.position.set(0.24, 1.26, -0.58);
    this.muzzleMesh.visible = false;
    this.root.add(this.muzzleMesh);

    this.muzzleLight = new THREE.PointLight(0xffb452, 0, 9.0, 2.0);
    this.muzzleLight.position.copy(this.muzzleMesh.position);
    this.root.add(this.muzzleLight);

    // Cold-white Land Camera flashbulb strobe when teammate snaps a Polaroid in the dark
    this.cameraFlashLight = new THREE.PointLight(0xeef6ff, 0, 16.0, 1.5);
    this.cameraFlashLight.position.set(0.0, 1.48, -0.42);
    this.root.add(this.cameraFlashLight);

    // Subtle 2.2cm diegetic shoulder radio-pack tally LED (visible close-up / from behind; no floating arcade plumbob!)
    const hex = DISC_COLORS[color].hex;
    this.radioLedMat = new THREE.MeshBasicMaterial({ color: hex });
    this.radioLed = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.022), this.radioLedMat);
    this.radioLed.position.set(-0.18, 1.38, 0.23);
    this.radioLed.frustumCulled = false;
    this.root.add(this.radioLed);

    // Persistent dropped flickering battery lantern left behind where this teammate died
    const dropBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.14, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x3b3d2e, roughness: 0.92, flatShading: true })
    );
    dropBody.position.set(0, 0.075, 0);
    dropBody.rotation.set(0.08, 0.35, 1.42);
    this.droppedLanternGroup.add(dropBody);

    const dropLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.02, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc470 })
    );
    dropLens.rotation.x = Math.PI * 0.5;
    dropLens.position.set(0.05, 0.075, -0.12);
    this.droppedLanternGroup.add(dropLens);

    const tarSmear = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 10),
      new THREE.MeshBasicMaterial({ color: 0x090707, transparent: true, opacity: 0.72, depthWrite: false })
    );
    tarSmear.rotation.x = -Math.PI * 0.5;
    tarSmear.position.set(0, 0.015, 0.08);
    this.droppedLanternGroup.add(tarSmear);

    this.droppedLanternLight = new THREE.PointLight(0xffb454, 0, 8, 1.7);
    this.droppedLanternLight.position.set(0.05, 0.24, -0.45);
    this.droppedLanternGroup.add(this.droppedLanternLight);
    this.droppedLanternGroup.visible = false;

    void this.loadModel();
  }

  private async loadModel(): Promise<void> {
    try {
      const { scene: model, animations } = await loadGLBWithAnimations('./models/player.glb', true);
      // player.glb faces +Z in glTF export; rotate 180 deg so local -Z matches yaw=0 forward
      model.rotation.y = Math.PI;

      model.traverse((obj) => {
        if ((obj as THREE.Bone).isBone) {
          if (obj.name === 'Head') this.headBone = obj;
          else if (obj.name === 'HandL') this.handLBone = obj;
          else if (obj.name === 'HandR') this.handRBone = obj;
        }
        if (!(obj as THREE.Mesh).isMesh) return;
        const mesh = obj as THREE.Mesh;
        // CRITICAL: SkinnedMeshes must never be frustum-culled by stale bind-pose bounds!
        mesh.frustumCulled = false;

        if (mesh.name.includes('PAC_HeldDisc')) {
          this.heldDiscObj = mesh;
          const cloned = Array.isArray(mesh.material)
            ? (mesh.material[0].clone() as THREE.MeshStandardMaterial)
            : (mesh.material.clone() as THREE.MeshStandardMaterial);
          // Strip any baked red emissiveMap so tinting blue/green/violet/yellow/red renders vivid & pure!
          cloned.emissiveMap = null;
          cloned.roughness = 0.34;
          cloned.metalness = 0.08;
          mesh.material = cloned;
          this.heldDiscMat = cloned;
        } else if (mesh.name.includes('PAC_LanternLens')) {
          const cloned = Array.isArray(mesh.material)
            ? (mesh.material[0].clone() as THREE.MeshStandardMaterial)
            : (mesh.material.clone() as THREE.MeshStandardMaterial);
          mesh.material = cloned;
          this.lanternLensMat = cloned;
        } else {
          // Keep explorer body genuinely dark-grounded so teammates disappear into pitch-black blackouts
          const enhanceMat = (m: THREE.Material) => {
            const c = m.clone();
            if (c instanceof THREE.MeshStandardMaterial && c.emissiveIntensity < 0.05) {
              c.emissive.setHex(0x000000);
              c.emissiveIntensity = 0;
            }
            return c;
          };
          mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(enhanceMat)
            : enhanceMat(mesh.material);
        }
      });

      this.modelContainer.clear();
      this.modelContainer.add(model);

      // Bind Blender skeletal AnimationClips
      if (animations.length > 0) {
        this.mixer = new THREE.AnimationMixer(model);
        const names: AnimStateName[] = [
          'Idle',
          'Walk',
          'Run',
          'CrouchIdle',
          'CrouchWalk',
          'Jump',
          'Climb',
          'Sit',
        ];
        for (const name of names) {
          const clip = animations.find((a) => a.name === name);
          if (clip) {
            const act = this.mixer.clipAction(clip);
            act.setLoop(THREE.LoopRepeat, Infinity);
            this.animActions.set(name, act);
          }
        }
        this.switchAnimation('Idle', true);
      }

      this.applyColorAndGear();
    } catch (err) {
      console.warn('[RemotePlayerAvatar] Failed to load player.glb, using fallback:', err);
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.28, 1.6, 8),
        new THREE.MeshStandardMaterial({
          color: 0x59543b,
          emissive: 0x161614,
          emissiveIntensity: 0.45,
          roughness: 0.95,
          flatShading: true,
        })
      );
      body.position.y = 0.8;
      body.frustumCulled = false;
      this.modelContainer.add(body);
    }
  }

  private switchAnimation(next: AnimStateName, immediate = false): void {
    if (this.activeAnim === next) return;
    const nextAction = this.animActions.get(next);
    if (!nextAction) return;

    const prevAction = this.activeAnim ? this.animActions.get(this.activeAnim) : null;
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (prevAction && prevAction !== nextAction && !immediate) {
      prevAction.crossFadeTo(nextAction, 0.16, false);
    } else if (prevAction && prevAction !== nextAction) {
      prevAction.stop();
    }
    this.activeAnim = next;
  }

  public setAudioCallbacks(
    onFootstep?: (pos: THREE.Vector3, running: boolean) => void,
    onLanternToggle?: (pos: THREE.Vector3, on: boolean) => void
  ): void {
    this.onFootstep = onFootstep;
    this.onLanternToggle = onLanternToggle;
  }

  public getLanternWorldBeam(outPos: THREE.Vector3, outDir: THREE.Vector3): boolean {
    if (!this.root.visible || !this.lanternOn || !this.alive || this.extracted) return false;
    this.lanternPivot.getWorldPosition(outPos);
    this.lanternTarget.getWorldPosition(outDir);
    outDir.sub(outPos).normalize();
    return true;
  }

  /** Where this player's lantern is still burning, if they are down in the area being looked at. */
  public lanternSpot3(): THREE.Vector3 | null {
    return this.droppedLanternGroup.visible ? this.droppedLanternGroup.position : null;
  }

  /** Not a player: the same suit, with nothing to tell you whose it is. */
  public setHollow(): void {
    this.radioLed.scale.setScalar(0);
    this.hollow = true;
  }

  public clearDroppedLantern(): void {
    this.droppedLanternVisible = false;
    this.droppedLanternArea = null;
    this.droppedLanternGroup.visible = false;
    this.droppedLanternLight.intensity = 0;
  }

  public setIdentity(slot: number, color: DiscColor, hasDisc: boolean, alive: boolean, extracted: boolean): void {
    const justDied = this.prevAlive && !alive && this.hasPose && this.currentArea !== 'hub';
    this.slot = slot;
    this.discColor = color;
    this.lobbyHasDisc = hasDisc;
    this.alive = alive;
    this.extracted = extracted;
    this.prevAlive = alive;
    if (justDied) {
      this.droppedLanternVisible = true;
      this.droppedLanternArea = this.currentArea;
      this.droppedLanternGroup.position.copy(this.lastFooting);
      this.droppedLanternGroup.rotation.y = this.currentYaw + 0.45;
      this.droppedLanternGroup.visible = true;
    } else if (alive) {
      this.clearDroppedLantern();
    }
    this.applyColorAndGear();
  }

  public applyPose(pose: PlayerPose): void {
    const px = safeNum(pose.x, this.targetPos.x);
    const py = safeNum(pose.y, this.targetPos.y);
    const pz = safeNum(pose.z, this.targetPos.z);

    this.currentArea = pose.area;
    this.underground = Boolean(pose.underground);
    this.targetPos.set(px, py, pz);
    this.targetYaw = safeNum(pose.yaw, this.targetYaw);
    this.targetPitch = THREE.MathUtils.clamp(safeNum(pose.pitch, this.targetPitch), -1.45, 1.45);
    this.targetCrouch = THREE.MathUtils.clamp(safeNum(pose.crouch, 0), 0, 1);
    this.moveSpeed = THREE.MathUtils.clamp(safeNum(pose.speed, 0), 0, 2.5);
    this.lanternOn = Boolean(pose.lanternOn);
    this.poseHasDisc = Boolean(pose.hasDisc);
    this.speaking = Boolean(pose.speaking);
    this.loud = this.speaking ? Math.max(0.05, Math.min(1, pose.loud ?? 0.5)) : 0;
    this.grounded = pose.grounded !== undefined ? Boolean(pose.grounded) : true;
    this.climbing = Boolean(pose.climbing || pose.shaftActive);
    this.seated = Boolean(pose.seated);

    if (this.alive && this.grounded) this.lastFooting.set(px, py, pz);
    if (!this.hasPose) {
      this.hasPose = true;
      this.lastFooting.set(px, py, pz);
      this.currentPos.copy(this.targetPos);
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
      this.currentCrouch = this.targetCrouch;
      this.root.position.copy(this.currentPos);
      this.root.rotation.y = this.currentYaw;
    }
    this.applyColorAndGear();
  }

  public triggerMuzzleFlash(): void {
    this.muzzleTimer = 0.085;
    this.muzzleMesh.visible = true;
    this.muzzleLight.intensity = 7.5;
  }

  public triggerCameraFlash(): void {
    this.cameraFlashTimer = 0.16;
    this.cameraFlashLight.intensity = 18.0;
  }

  private isHoldingVisibleDisc(): boolean {
    const has = this.lobbyHasDisc || this.poseHasDisc;
    return has && this.currentArea === 'hub';
  }

  private applyColorAndGear(): void {
    const meta = DISC_COLORS[this.discColor] ?? DISC_COLORS.blue;
    const hex = meta.hex;
    this.radioLedMat.color.setHex(hex);
    this.discLight.color.setHex(hex);

    const showDisc = this.isHoldingVisibleDisc();
    if (this.heldDiscObj) {
      this.heldDiscObj.visible = showDisc;
    }
    if (this.heldDiscMat) {
      this.heldDiscMat.color.setHex(hex);
      this.heldDiscMat.emissive.setHex(hex);
      this.heldDiscMat.emissiveIntensity = showDisc ? 1.45 : 0.0;
      this.heldDiscMat.needsUpdate = true;
    }
    this.discLight.intensity = showDisc ? 2.6 : 0.0;

    if (this.lanternLensMat) {
      this.lanternLensMat.emissive.setHex(0xd8842c);
      this.lanternLensMat.emissiveIntensity = this.lanternOn ? 1.0 : 0.0;
    }
    this.lanternSpot.intensity = this.lanternOn ? 8.2 : 0.0;
  }

  public update(
    dt: number,
    elapsed: number,
    viewerArea: GameArea,
    camera: THREE.Camera,
    isVoiceSpeaking: boolean,
    forceHidden = false
  ): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016;
    // Update persistent dropped death-lantern flicker if this teammate fell in this area
    const showDropped =
      !forceHidden && this.droppedLanternVisible && !this.alive && this.droppedLanternArea === viewerArea;
    this.droppedLanternGroup.visible = showDropped;
    if (showDropped) {
      const sputter =
        0.55 +
        0.35 * Math.sin(elapsed * 9.7 + this.slot * 2.1) +
        (Math.sin(elapsed * 29.3 + this.slot) > 0.86 ? -0.45 : 0);
      const lvl = Math.max(0.08, sputter);
      this.droppedLanternLight.intensity = 2.6 * lvl;
    } else {
      this.droppedLanternLight.intensity = 0;
    }

    // The pose keeps moving while the body is not drawn: rules and the spectator camera read it.
    // Defensive NaN recovery — ensures modelContainer can NEVER vanish permanently
    if (!Number.isFinite(this.currentPos.x) || !Number.isFinite(this.currentPos.y) || !Number.isFinite(this.currentPos.z)) {
      this.currentPos.copy(this.targetPos);
    }
    if (!Number.isFinite(this.currentYaw)) this.currentYaw = this.targetYaw;
    if (!Number.isFinite(this.currentPitch)) this.currentPitch = this.targetPitch;
    if (!Number.isFinite(this.currentCrouch)) this.currentCrouch = 0;

    // Smooth positional interpolation (snap on large teleports like shaft/elevator/spawn)
    if (this.currentPos.distanceToSquared(this.targetPos) > 49) {
      this.currentPos.copy(this.targetPos);
    } else {
      const alpha = Math.min(1, safeDt * 13.0);
      this.currentPos.lerp(this.targetPos, alpha);
    }

    // Shortest-angle yaw interpolation
    let yawDiff = this.targetYaw - this.currentYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.currentYaw += yawDiff * Math.min(1, safeDt * 14.0);
    this.currentPitch = THREE.MathUtils.lerp(this.currentPitch, this.targetPitch, Math.min(1, safeDt * 14.0));
    this.currentCrouch = THREE.MathUtils.lerp(this.currentCrouch, this.targetCrouch, Math.min(1, safeDt * 10.0));

    const visible =
      !forceHidden && this.hasPose && this.alive && !this.extracted && this.currentArea === viewerArea;
    this.root.visible = visible;
    if (!visible) {
      this.lanternSpot.intensity = 0;
      this.lanternBeamMesh.visible = false;
      this.discLight.intensity = 0;
      this.hasStepPos = false;
      return;
    }

    this.root.position.set(this.currentPos.x, this.currentPos.y, this.currentPos.z);
    this.root.rotation.y = this.currentYaw;

    // Keep modelContainer clean (skeletal animation handles crouch/bob/climb/sit — no squash hacks!)
    this.modelContainer.position.set(0, 0, 0);
    this.modelContainer.rotation.set(0, 0, 0);
    this.modelContainer.scale.set(1, 1, 1);

    // Choose skeletal animation state cleanly
    let desiredAnim: AnimStateName = 'Idle';
    if (this.seated) {
      desiredAnim = 'Sit';
    } else if (this.climbing) {
      desiredAnim = 'Climb';
    } else if (!this.grounded) {
      desiredAnim = 'Jump';
    } else if (this.currentCrouch > 0.45) {
      desiredAnim = this.moveSpeed > 0.08 ? 'CrouchWalk' : 'CrouchIdle';
    } else if (this.moveSpeed > 0.72) {
      desiredAnim = 'Run';
    } else if (this.moveSpeed > 0.08) {
      desiredAnim = 'Walk';
    } else {
      desiredAnim = 'Idle';
    }

    this.switchAnimation(desiredAnim);
    if (this.mixer) {
      const act = this.activeAnim ? this.animActions.get(this.activeAnim) : null;
      if (act) {
        if (desiredAnim === 'Walk' || desiredAnim === 'CrouchWalk') {
          act.timeScale = THREE.MathUtils.clamp(0.75 + this.moveSpeed * 1.15, 0.7, 1.5);
        } else if (desiredAnim === 'Run') {
          act.timeScale = THREE.MathUtils.clamp(0.95 + this.moveSpeed * 0.45, 0.9, 1.45);
        } else {
          act.timeScale = 1.0;
        }
      }
      this.mixer.update(safeDt);
    }

    // Track left hand bone for the glowing disc PointLight so it moves organically with animations
    const showDisc = this.isHoldingVisibleDisc();
    if (showDisc && this.handLBone) {
      this.handLBone.getWorldPosition(this.tempVec);
      this.root.worldToLocal(this.tempVec);
      this.discLight.position.copy(this.tempVec);
    }
    this.discLight.intensity = showDisc ? 2.6 : 0.0;

    // Track right hand bone for the lantern + volumetric cone so light never floats detached from hand
    const crouchDrop = this.seated ? 0.36 : this.currentCrouch * 0.30;
    if (this.handRBone) {
      this.handRBone.getWorldPosition(this.tempVec);
      this.root.worldToLocal(this.tempVec);
      if (Number.isFinite(this.tempVec.y)) {
        this.lanternPivot.position.lerp(this.tempVec, Math.min(1, safeDt * 18));
      } else {
        this.lanternPivot.position.set(0.22, 1.05 - crouchDrop, -0.32);
      }
    } else {
      this.lanternPivot.position.set(0.22, 1.05 - crouchDrop, -0.32);
    }
    this.lanternPivot.rotation.x = this.currentPitch;
    this.lanternSpot.intensity = this.lanternOn ? 8.2 : 0.0;
    this.lanternBeamMesh.visible = this.lanternOn;
    this.lanternBeamMat.uniforms.uOpacity.value = this.lanternOn ? 0.14 : 0.0;

    // 3D spatialized remote lantern switch click
    if (this.lanternOn !== this.prevLanternOn) {
      this.prevLanternOn = this.lanternOn;
      if (this.onLanternToggle) {
        this.onLanternToggle(this.currentPos, this.lanternOn);
      }
    }

    // 3D spatialized remote footsteps synced to actual horizontal distance traveled
    if (!this.hasStepPos) {
      this.prevStepPos.copy(this.currentPos);
      this.hasStepPos = true;
    } else {
      const stepDx = this.currentPos.x - this.prevStepPos.x;
      const stepDz = this.currentPos.z - this.prevStepPos.z;
      const moved = Math.hypot(stepDx, stepDz);
      this.prevStepPos.copy(this.currentPos);
      if (moved < 3.5 && this.grounded && !this.seated && !this.climbing) {
        this.stepDistAccum += moved;
        const stride = this.moveSpeed > 0.72 ? 1.72 : 1.42;
        if (this.stepDistAccum >= stride) {
          this.stepDistAccum = 0;
          if (this.onFootstep) {
            this.onFootstep(this.currentPos, this.moveSpeed > 0.72);
          }
        }
      }
    }

    // Position subtle shoulder radio-pack LED cleanly on explorer's rear-left shoulder
    this.radioLed.position.set(-0.18, 1.38 - crouchDrop, 0.23);

    // Prevent teammate mesh from clipping directly inside local camera lens (e.g. tight stairwells or car!)
    const headDistSq = camera.position.distanceToSquared(
      this.tempVec.set(this.currentPos.x, this.currentPos.y + 1.5 - crouchDrop, this.currentPos.z)
    );
    const tooCloseToCamera = headDistSq < 0.30; // < ~0.55m from local eye
    this.modelContainer.visible = !tooCloseToCamera;
    this.radioLed.visible = !tooCloseToCamera && !this.hollow;
    if (tooCloseToCamera) this.lanternBeamMesh.visible = false;

    // Muzzle flash decay
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - safeDt);
      if (this.muzzleTimer <= 0) {
        this.muzzleMesh.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }

    // Polaroid flashbulb strobe decay
    if (this.cameraFlashTimer > 0) {
      this.cameraFlashTimer = Math.max(0, this.cameraFlashTimer - safeDt);
      const t = this.cameraFlashTimer / 0.16;
      this.cameraFlashLight.intensity = t > 0 ? 18.0 * t * t : 0;
    }

    // Subtle shoulder-pack LED pulse when speaking on radio
    const activeTalk = this.speaking || isVoiceSpeaking;
    const pulseScale = activeTalk && !tooCloseToCamera ? 1.0 + Math.sin(elapsed * 14.0) * 0.35 : 0.82;
    this.radioLed.scale.setScalar(pulseScale);
  }

  public attachTo(scene: THREE.Scene): void {
    if (this.root.parent !== scene) {
      if (this.root.parent) this.root.parent.remove(this.root);
      scene.add(this.root);
    }
    if (this.droppedLanternGroup.parent !== scene) {
      if (this.droppedLanternGroup.parent) this.droppedLanternGroup.parent.remove(this.droppedLanternGroup);
      scene.add(this.droppedLanternGroup);
    }
  }

  public detach(): void {
    if (this.root.parent) {
      this.root.parent.remove(this.root);
    }
    if (this.droppedLanternGroup.parent) {
      this.droppedLanternGroup.parent.remove(this.droppedLanternGroup);
    }
  }
}
