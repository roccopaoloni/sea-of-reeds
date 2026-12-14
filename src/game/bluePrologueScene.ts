import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { BoxCollider, blueTerrainHeight, makeBoxFromCenter } from './collision';
import { Interactable, MemoryHotspot } from './interactable';

export const BUNKER_FLOOR_Y = -11.4;

interface FlickerLight {
  light: THREE.PointLight;
  base: number;
  amt: number;
  phase: number;
}

export interface BluePrologueCallbacks {
  onReadDocument: (docId: string) => void;
  onStartShaftTransition: (direction: 'down' | 'up') => void;
  onReturnToHub: () => void;
  onDoor7ScreechStart: () => void;
  onDoor7SlamShut: () => void;
  onInspectSealedDoor: (msg: string) => void;
  isDoor7Done: () => boolean;
}

function b2t(bx: number, by: number, bz: number): THREE.Vector3 {
  return new THREE.Vector3(bx, bz, -by);
}

/**
 * E-093 Blue Prologue ("Sea of Reeds") playable vertical slice.
 * Loads models/blue_prologue.glb (520m steppe + 37 Watchers + 11.4m shaft + 26m bunker + Room 1/2 + Door 7).
 */
export class BluePrologueScene {
  public readonly scene = new THREE.Scene();
  public readonly surfaceColliders: BoxCollider[] = [];
  public readonly bunkerColliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];
  public readonly memoryHotspots: MemoryHotspot[] = [];

  public readonly spawnPos: THREE.Vector3;
  public readonly spawnYaw = 0.08; // facing north (-Z) along the 36m tether cable

  private surfaceFogColor = new THREE.Color(0x162b44);
  private bunkerFogColor = new THREE.Color(0x020304);
  private fog: THREE.FogExp2;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private flickers: FlickerLight[] = [];

  private worldModel: THREE.Group | null = null;
  private loaded = false;

  // Door 7 horror climax animated objects
  private door7Slab: THREE.Object3D | null = null;
  private door7Figure: THREE.Object3D | null = null;
  private door7Fingers: THREE.Object3D[] = [];
  private door7RimLight: THREE.PointLight | null = null;
  private door7CorridorLamp: THREE.PointLight | null = null;
  private door7State: 'idle' | 'screech' | 'closing' | 'closed' = 'idle';
  private door7Timer = 0;
  private door7OrigPos = new THREE.Vector3();
  private door7OrigRotY = 0;
  private door7FigureOrigZ = 0;
  private door7Hinge = b2t(-0.54, 30.2, BUNKER_FLOOR_Y + 1.14);

  // Distant colossal Unclean subtle sway
  private distantUnclean: THREE.Object3D | null = null;
  private cb: BluePrologueCallbacks;

  constructor(cb: BluePrologueCallbacks) {
    this.cb = cb;
    const spawnY = blueTerrainHeight(-2.0, 33.6);
    this.spawnPos = new THREE.Vector3(-2.0, spawnY, 33.6);

    this.fog = new THREE.FogExp2(0x162b44, 0.0082);
    this.scene.fog = this.fog;
    this.scene.background = this.surfaceFogColor.clone();

    this.hemi = new THREE.HemisphereLight(0x3a6496, 0x070d14, 0.62);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0x5b96db, 1.55);
    this.sun.position.set(-48, 16, -24);
    this.scene.add(this.sun);

    this.skyDome = this.buildSkyDome();
    this.scene.add(this.skyDome);

    this.setupPointLights();
    this.setupColliders();
    this.setupInteractables();
    this.setupMemoryHotspots();
  }

  private buildSkyDome(): THREE.Mesh {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform float uTime;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 horizon = vec3(0.11, 0.21, 0.34);
          vec3 mid = vec3(0.04, 0.10, 0.20);
          vec3 zenith = vec3(0.01, 0.02, 0.05);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
          col = mix(col, zenith, smoothstep(0.18, 0.72, h));
          // Slow bruised cloud strata
          float band = sin(vWorldDir.x * 9.0 + vWorldDir.z * 5.0 + uTime * 0.03) *
                       cos(vWorldDir.z * 11.0 - vWorldDir.x * 4.0);
          col *= 1.0 + band * 0.11 * smoothstep(0.05, 0.35, h);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(390, 20, 12), mat);
    return dome;
  }

  private setupPointLights(): void {
    const addPoint = (
      color: number,
      intensity: number,
      dist: number,
      bx: number,
      by: number,
      bz: number,
      flickerAmt = 0
    ): THREE.PointLight => {
      const l = new THREE.PointLight(color, intensity, dist, 1.9);
      l.position.set(bx, bz, -by);
      this.scene.add(l);
      if (flickerAmt > 0) {
        this.flickers.push({ light: l, base: intensity, amt: flickerAmt, phase: Math.random() * 10 });
      }
      return l;
    };

    const z0 = BUNKER_FLOOR_Y;
    // Exact lighting tuned from models/blue_prologue.html
    addPoint(0x68b8f8, 14.0, 14.0, -2.3, -35.2, 2.3, 0.35);            // Entry mirror portal glow
    addPoint(0xff963c, 15.0, 12.0, -0.36, 0.22, -3.35, 0.55);          // Shaft dangling caged work-lamp
    addPoint(0x88c8f8, 4.4, 7.5, 0.0, 6.6, z0 + 2.48, 0.55);           // Dim corridor entrance lamp
    this.door7CorridorLamp = addPoint(0xffa848, 4.6, 7.5, 0.0, 22.6, z0 + 2.48, 0.75); // Far dying lamp
    addPoint(0x8cc8f8, 8.5, 8.5, 0.0, 27.8, z0 + 2.52, 0.35);          // Cold overhead spot at Door 7
    addPoint(0xffa848, 8.8, 7.8, -0.18, 14.1, z0 + 0.24, 0.22);        // Dropped D-20384 lantern
    addPoint(0xf28220, 14.0, 8.5, -3.55, 8.4, z0 + 2.25, 0.3);         // Room 1 wet sludge lamp
    addPoint(0xd86e18, 4.0, 5.5, -2.65, 8.55, z0 + 1.25, 0.15);        // Room 1 amber fill
    addPoint(0xffaa44, 11.5, 8.5, 3.22, 9.88, z0 + 1.24, 0.15);        // Room 2 warm desk lamp
    addPoint(0xffa442, 4.5, 6.5, 2.15, 8.4, z0 + 1.65, 0.1);           // Room 2 doorway spill
    this.door7RimLight = addPoint(0xb8e0ff, 6.0, 4.5, 0.68, 30.8, z0 + 1.72, 0.1); // Door 7 peering crack rim
  }

  private setupColliders(): void {
    // Surface: keep player from walking straight into the 11.4m shaft opening (must use tripod cable)
    this.surfaceColliders.push(makeBoxFromCenter(0, 0, 0, 4.1, 8.0, 4.1));
    // Entry Mirror frame collider
    this.surfaceColliders.push(makeBoxFromCenter(-2.4, 2.0, 36.0, 2.2, 4.0, 0.55));
    // Holy Union Cairn collider
    this.surfaceColliders.push(makeBoxFromCenter(6.8, 1.5, 10.2, 1.4, 3.5, 1.2));

    // Underground bunker walls & furniture (Three.js space: tz = -by, ty = bz, z0 = -11.40)
    const yMid = BUNKER_FLOOR_Y + 1.5;
    const h = 3.2;

    // Shaft back & side boundaries at bottom of shaft (tz from +1.5 to -4.2)
    this.bunkerColliders.push(makeBoxFromCenter(0, yMid, 1.55, 4.2, h, 0.5));       // south shaft wall
    this.bunkerColliders.push(makeBoxFromCenter(-1.45, yMid, -1.4, 0.4, h, 6.0));   // west dirt tunnel wall
    this.bunkerColliders.push(makeBoxFromCenter(1.45, yMid, -1.4, 0.4, h, 6.0));    // east dirt tunnel wall

    // Corridor West Wall (tx = -1.68) with doorway opening to Room 1 at tz in [-9.0, -7.8]
    this.bunkerColliders.push(makeBoxFromCenter(-1.68, yMid, -6.0, 0.3, h, 3.6));   // tz -4.2..-7.8
    this.bunkerColliders.push(makeBoxFromCenter(-1.68, yMid, -19.6, 0.3, h, 21.2)); // tz -9.0..-30.2

    // Corridor East Wall (tx = +1.68) with doorway opening to Room 2 at tz in [-9.0, -7.8]
    this.bunkerColliders.push(makeBoxFromCenter(1.68, yMid, -6.0, 0.3, h, 3.6));    // tz -4.2..-7.8
    this.bunkerColliders.push(makeBoxFromCenter(1.68, yMid, -19.6, 0.3, h, 21.2));  // tz -9.0..-30.2

    // Far North End Wall + Barricaded Shelving at Door 7 (tz = -30.2 / shelf at -29.6)
    this.bunkerColliders.push(makeBoxFromCenter(0, yMid, -29.85, 3.6, h, 0.9));

    // Room 1 (West: tx in [-5.85..-1.68], tz in [-10.8..-6.0])
    this.bunkerColliders.push(makeBoxFromCenter(-5.85, yMid, -8.4, 0.3, h, 5.0));
    this.bunkerColliders.push(makeBoxFromCenter(-3.75, yMid, -10.8, 4.4, h, 0.3));
    this.bunkerColliders.push(makeBoxFromCenter(-3.75, yMid, -6.0, 4.4, h, 0.3));
    // Room 1 overturned cot & fallen locker
    this.bunkerColliders.push(makeBoxFromCenter(-4.45, yMid, -9.35, 1.3, 1.5, 1.9));
    this.bunkerColliders.push(makeBoxFromCenter(-4.85, yMid, -6.95, 1.4, 1.2, 1.1));

    // Room 2 (East: tx in [1.68..5.85], tz in [-10.8..-6.0])
    this.bunkerColliders.push(makeBoxFromCenter(5.85, yMid, -8.4, 0.3, h, 5.0));
    this.bunkerColliders.push(makeBoxFromCenter(3.75, yMid, -10.8, 4.4, h, 0.3));
    this.bunkerColliders.push(makeBoxFromCenter(3.75, yMid, -6.0, 4.4, h, 0.3));
    // Room 2 Cot (bx = 4.95, by = 9.45 -> tx = 4.95, tz = -9.45)
    this.bunkerColliders.push(makeBoxFromCenter(4.95, yMid, -9.45, 1.15, 1.4, 2.05));
    // Room 2 Desk (bx = 3.55, by = 10.05 -> tx = 3.55, tz = -10.05)
    this.bunkerColliders.push(makeBoxFromCenter(3.55, yMid, -10.05, 1.5, 1.2, 0.85));
    // Room 2 Crates (bx = 4.85, by = 6.65 -> tx = 4.85, tz = -6.65)
    this.bunkerColliders.push(makeBoxFromCenter(4.85, yMid, -6.65, 0.85, 1.4, 0.75));
  }

  private setupInteractables(): void {
    const z0 = BUNKER_FLOOR_Y;

    // 1. Entry Mirror (Return to Site-19 Annex 093)
    const mirrorY = blueTerrainHeight(-2.4, 36.0);
    this.interactables.push({
      id: 'bp_return_mirror',
      label: 'RETURN THROUGH ENTRY MIRROR',
      sublabel: 'Step back into Site-19 Annex 093 with recovered evidence',
      position: new THREE.Vector3(-2.4, mirrorY + 1.45, 35.6),
      radius: 3.1,
      onInteract: () => this.cb.onReturnToHub(),
    });

    // 2. Holy Union Boundary Cairn (Surface Document)
    const cairnY = blueTerrainHeight(6.8, 10.2);
    this.interactables.push({
      id: 'bp_cairn',
      label: 'INSPECT HOLY UNION BOUNDARY CAIRN',
      sublabel: 'Carved 1953 concrete monolith · Unfertile Zone marker',
      position: new THREE.Vector3(6.8, cairnY + 1.45, 10.2),
      radius: 3.0,
      onInteract: () => this.cb.onReadDocument('blue_cairn_plate'),
    });

    // 3. Tripod & Tether Pulley — Descend Shaft (Surface)
    const rimY = blueTerrainHeight(0, 2.5);
    this.interactables.push({
      id: 'bp_shaft_down',
      label: 'DESCEND TETHER SHAFT (11.4m)',
      sublabel: 'Clip Class-3 harness to the taut T2 cable and drop down',
      position: new THREE.Vector3(0.0, rimY + 0.9, 2.1),
      radius: 3.8,
      onInteract: () => this.cb.onStartShaftTransition('down'),
    });

    // 4. Shaft Ladder & Tether Cable — Ascend to Surface (Underground)
    this.interactables.push({
      id: 'bp_shaft_up',
      label: 'ASCEND TETHER CABLE TO PLAINS',
      sublabel: 'Winch back up the 11.4m earthen shaft to the surface',
      position: new THREE.Vector3(0.0, z0 + 1.4, -0.4),
      radius: 3.2,
      onInteract: () => this.cb.onStartShaftTransition('up'),
    });

    // 5. Dropped D-20384 Clipboard (Mid-Corridor)
    this.interactables.push({
      id: 'bp_clipboard',
      label: 'EXAMINE DROPPED D-20384 FIELD LOG',
      sublabel: 'Torn Foundation test report beside the overturned lantern',
      position: b2t(0.35, 14.65, z0 + 0.35),
      radius: 2.6,
      onInteract: () => this.cb.onReadDocument('blue_d20384_clipboard'),
    });

    // 6. Room 2 Corkboard Newspaper Clipping (Canon Recovered Material)
    this.interactables.push({
      id: 'bp_newspaper',
      label: 'READ NEW ROME NEWSPAPER CLIPPING',
      sublabel: 'Circled in red grease pencil · Circa 1954',
      position: b2t(3.63, 10.55, z0 + 1.65),
      radius: 2.5,
      onInteract: () => this.cb.onReadDocument('blue_newspaper_clipping'),
    });

    // 7. Room 2 Survivor Bound Ledger
    this.interactables.push({
      id: 'bp_book',
      label: 'READ SURVIVOR’S BOUND LEDGER',
      sublabel: 'Water-stained notebook beside the tabletop tube radio',
      position: b2t(3.49, 9.99, z0 + 0.92),
      radius: 2.4,
      onInteract: () => this.cb.onReadDocument('blue_shelter_book'),
    });

    // 8. Sealed Doors 3, 4, 5, 6 (environmental storytelling)
    this.interactables.push({
      id: 'bp_door3',
      label: 'CHECK DOOR 3 (CHAINED)',
      position: b2t(-1.55, 16.2, z0 + 1.3),
      radius: 2.1,
      onInteract: () => this.cb.onInspectSealedDoor('Door 3 is bound shut with rusted iron chain and a brass padlock. Dead silence behind it.'),
    });
    this.interactables.push({
      id: 'bp_door5',
      label: 'PEEK THROUGH DOOR 5',
      position: b2t(-1.55, 23.8, z0 + 1.3),
      radius: 2.1,
      onInteract: () => this.cb.onInspectSealedDoor('Yellow hazard tape crosses Door 5. Only empty concrete darkness inside.'),
    });

    // 9. Door 7 Barricaded Crack
    this.interactables.push({
      id: 'bp_door7',
      label: 'INSPECT BARRICADED DOOR 7',
      sublabel: 'Heavy steel shelving toppled diagonally across the exit',
      position: b2t(0.0, 29.4, z0 + 1.45),
      radius: 3.1,
      onInteract: () => {
        if (this.door7State === 'idle') {
          this.triggerDoor7Climax();
        } else {
          this.cb.onInspectSealedDoor('Door 7 is pulled completely shut from the inside. The steel is ice-cold.');
        }
      },
    });
  }

  private setupMemoryHotspots(): void {
    const z0 = BUNKER_FLOOR_Y;
    // 1. Barren Patch Hole Rim Echo
    const rimY = blueTerrainHeight(0, 4.2);
    this.memoryHotspots.push({
      memoryId: 'mem_barren_hole',
      position: new THREE.Vector3(0.0, rimY, 4.2),
      radius: 5.5,
    });

    // 2. Corridor Dropped Lantern Echo (D-20384)
    this.memoryHotspots.push({
      memoryId: 'mem_corridor_d20384',
      position: b2t(0.0, 14.2, z0),
      radius: 4.4,
    });

    // 3. Room 2 Tube Radio Echo (1954 Survivor)
    this.memoryHotspots.push({
      memoryId: 'mem_room2_survivor',
      position: b2t(3.55, 9.2, z0),
      radius: 3.6,
    });
  }

  public async load(): Promise<void> {
    if (this.loaded) return;
    const world = await loadGLBModel('./models/blue_prologue.glb', true);
    this.worldModel = world;
    this.door7Fingers = [];

    world.traverse((obj) => {
      if (obj.name.startsWith('BP_Door7_Slab')) {
        this.door7Slab = obj;
        this.door7OrigPos.copy(obj.position);
        this.door7OrigRotY = obj.rotation.y;
      } else if (obj.name.startsWith('BP_Door7PeeringFigure')) {
        this.door7Figure = obj;
        this.door7FigureOrigZ = obj.position.z;
      } else if (obj.name.startsWith('BP_Door7Finger_')) {
        this.door7Fingers.push(obj);
      } else if (obj.name.startsWith('BP_DistantUnclean_Main_Root')) {
        this.distantUnclean = obj;
      }
    });

    // If player loaded a save where Door 7 already shut, put it in closed state
    if (this.cb.isDoor7Done()) {
      this.setDoor7ClosedInstant();
    }

    this.scene.add(world);
    this.loaded = true;
  }

  private setDoor7ClosedInstant(): void {
    this.door7State = 'closed';
    if (this.door7Figure) this.door7Figure.visible = false;
    for (const f of this.door7Fingers) f.visible = false;
    if (this.door7RimLight) this.door7RimLight.intensity = 0;
    if (this.door7Slab) {
      // Swing slab closed around hinge (-0.54, y_end=30.2 -> tz=-30.2)
      const closedOffset = new THREE.Vector3(0.54, 0, 0);
      this.door7Slab.position.copy(this.door7Hinge).add(closedOffset);
      this.door7Slab.rotation.y = 0;
    }
  }

  public triggerDoor7Climax(): void {
    if (this.door7State !== 'idle') return;
    this.door7State = 'screech';
    this.door7Timer = 0;
    this.cb.onDoor7ScreechStart();
  }

  public isDoor7Closed(): boolean {
    return this.door7State === 'closed';
  }

  public updateAtmosphereForElevation(playerY: number, cameraPos: THREE.Vector3): void {
    // Keep sky dome centered on camera
    this.skyDome.position.copy(cameraPos);

    // Smooth transition from surface (y >= -1.2) to underground bunker (y <= -6.0)
    const t = THREE.MathUtils.clamp((-1.2 - playerY) / 4.8, 0, 1);
    const bg = this.surfaceFogColor.clone().lerp(this.bunkerFogColor, t);
    (this.scene.background as THREE.Color).copy(bg);
    this.fog.color.copy(bg);
    this.fog.density = THREE.MathUtils.lerp(0.0082, 0.052, t);
    this.hemi.intensity = THREE.MathUtils.lerp(0.62, 0.03, t);
    this.sun.intensity = THREE.MathUtils.lerp(1.55, 0.0, t);
    this.skyDome.visible = t < 0.85;
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3, camera: THREE.Camera): void {
    const skyMat = this.skyDome.material as THREE.ShaderMaterial;
    skyMat.uniforms.uTime.value = elapsed;

    this.updateAtmosphereForElevation(playerPos.y, camera.position);

    for (const f of this.flickers) {
      const wave = Math.sin(elapsed * 7.5 + f.phase) * Math.sin(elapsed * 19.3 + f.phase * 2.1);
      f.light.intensity = Math.max(0.2, f.base + wave * f.amt * f.base * 0.22);
    }

    // Barely perceptible colossal horizon Unclean breathing/sway at 190m
    if (this.distantUnclean) {
      this.distantUnclean.rotation.z = Math.sin(elapsed * 0.22) * 0.015;
    }

    // Automatic horror trigger when walking deep down the corridor toward Door 7
    if (
      this.door7State === 'idle' &&
      playerPos.y < -9.5 &&
      playerPos.z < -23.8
    ) {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      // Looking roughly north (-Z) toward Door 7
      if (camDir.z < -0.55 || playerPos.z < -26.2) {
        this.triggerDoor7Climax();
      }
    }

    // Animate Door 7 Climax: 1.6s eerie pause & rim pulse during screech -> 2.4s fingers pull back & door closes -> slam!
    if (this.door7State === 'screech') {
      this.door7Timer += dt;
      if (this.door7CorridorLamp) {
        this.door7CorridorLamp.intensity = Math.sin(elapsed * 48) > 0.1 ? 6.5 : 0.2;
      }
      if (this.door7RimLight) {
        this.door7RimLight.intensity = 9.5 + Math.sin(elapsed * 14) * 2.5;
      }
      if (this.door7Timer >= 1.55) {
        this.door7State = 'closing';
        this.door7Timer = 0;
      }
    } else if (this.door7State === 'closing') {
      this.door7Timer += dt;
      const p = THREE.MathUtils.clamp(this.door7Timer / 2.3, 0, 1);
      const ease = p * p * (3 - 2 * p);

      // Fingers & gaunt head pull back into the void behind Door 7
      const retractZ = -0.38 * ease;
      if (this.door7Figure) {
        this.door7Figure.position.z = this.door7FigureOrigZ + retractZ;
        if (p > 0.72) this.door7Figure.visible = false;
      }
      for (const f of this.door7Fingers) {
        f.position.z = retractZ;
        if (p > 0.62) f.visible = false;
      }

      // Swing Door 7 slab smoothly shut around its left hinge
      if (this.door7Slab) {
        const startAngle = (20 * Math.PI) / 180;
        const curAngle = startAngle * (1 - ease);
        // In Blender: d7_center = d7_hinge + rotZ(ang) * (0.54, 0, 0)
        // Converted to Three.js (x, z, -y): (hinge.x + 0.54*cos(a), hinge.y, hinge.z - 0.54*sin(a))
        this.door7Slab.position.set(
          this.door7Hinge.x + 0.54 * Math.cos(curAngle),
          this.door7OrigPos.y,
          this.door7Hinge.z - 0.54 * Math.sin(curAngle)
        );
        this.door7Slab.rotation.y = this.door7OrigRotY * (1 - ease);
      }

      if (this.door7RimLight) {
        this.door7RimLight.intensity = 8.0 * (1 - ease);
      }

      if (p >= 1) {
        this.setDoor7ClosedInstant();
        this.cb.onDoor7SlamShut();
      }
    }
  }
}
