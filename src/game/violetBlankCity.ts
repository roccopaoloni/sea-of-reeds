import * as THREE from 'three';
import { BoxCollider, makeBoxFromCenter, moveWithHorizontalCollisions } from './collision';
import { HollowMilitia, OverwatcherEye, SeepMass, TearsHusk } from './canonMonsters';
import { Interactable } from './interactable';
import { slab, speckle, surface, swatch } from './level';

export interface BlankCityCallbacks {
  onDiscoverBlankHouse: () => void;
  onDiscoverBlankShop: () => void;
  onReadCivicNotice: () => void;
  onBreachBlankFlat: () => void;
  onEyeLockOn: (pos: THREE.Vector3) => void;
  onMilitiaSpot: (pos: THREE.Vector3) => void;
  onBlankWallKnock: (pos: THREE.Vector3) => void;
  onHuskAttackPlayer: () => void;
  onEyeShutter?: (pos: THREE.Vector3) => void;
  onEyeShatter?: (pos: THREE.Vector3) => void;
  onHuskGurgle?: (pos: THREE.Vector3) => void;
  onHuskBlink?: (pos: THREE.Vector3) => void;
  onSeepWhisper?: (pos: THREE.Vector3) => void;
  onSeepGrab?: (pos: THREE.Vector3) => void;
  onMilitiaStep?: (pos: THREE.Vector3) => void;
  onMilitiaArcShock?: (pos: THREE.Vector3) => void;
  onMilitiaRicochet?: (pos: THREE.Vector3) => void;
}

/**
 * Violet Downtown City Expansion — Impressive Mid-Century Facades with Shockingly Blank Interiors.
 *
 * Fits cleanly into the four open street/lot bays of `violet_street.glb` with zero skyscraper overlap:
 *  - Lot 1 (West,  X -29..-16.2, Z -24.4..-19.2): "142 Vesper Row" Townhouse — handsome limestone stoop
 *    & curtains outside; stark untextured chalk-white plaster & featureless primitive furniture inside
 *    (stairs rising straight into a flat white ceiling, blank frames, knobless knocking door).
 *  - Lot 2 (West Alley, X -40..-16.2, Z -0.8..+3.8): Vesper Row Side-Street & "144 Vesper Row" Flat —
 *    blank nursery/bedroom whose far plaster wall cracks open like hollow theater scenery, leaking
 *    brown Tears seepage (SeepMass) and a breached TearsHusk stalker!
 *  - Lot 3 (East,  X +16.2..+29, Z -24.4..-17.3): "Mercantile & Provisioner" Corner Storefront —
 *    mid-century awning & display glass outside; stark blank white shelves stocked with dozens of
 *    unlabeled white blocks/cylinders inside, a blank counter figure that turns when unseen, and a
 *    patrolling OverwatcherEye gliding past the display window!
 *  - Lot 4 (East Alley, X +16.2..+39, Z +1.2..+5.8): Civic Alley & Peerable Blank Townhouse Row —
 *    glowing ground-floor windows revealing empty blank box-rooms, Situation X-550 Lockdown Notice
 *    on a civic bench, and a HollowMilitia (Blessed Militia remnant) sentinel watching from the mist.
 */
export class VioletBlankCity {
  public readonly root = new THREE.Group();
  public readonly colliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  public readonly streetEye: OverwatcherEye;
  public readonly flatHusk: TearsHusk;
  public readonly flatSeep: SeepMass;
  public readonly alleyMilitia: HollowMilitia;

  private cb: BlankCityCallbacks;
  private blankHouseFound = false;
  private blankShopFound = false;
  private blankKnockDone = false;
  private flatBreached = false;
  private militiaSpotted = false;
  private noticeRead = false;
  private shopFigure: THREE.Group | null = null;
  private flatHuskChasing = false;
  private flatHuskCooldown = 0;
  public snareSlowFactor = 1.0;
  private arcSlowTimer = 0;

  constructor(fogColor: THREE.Color, cb: BlankCityCallbacks) {
    this.cb = cb;

    // Shared uncanny BLANK matte-plaster materials — zero texture, zero wood grain, zero hardware!
    const blankWallMat = new THREE.MeshStandardMaterial({
      color: 0xeae8e4,
      roughness: 0.96,
      metalness: 0.0,
    });
    const blankFloorMat = new THREE.MeshStandardMaterial({
      color: 0xdedcd7,
      roughness: 0.94,
      metalness: 0.0,
    });
    const blankPropMat = new THREE.MeshStandardMaterial({
      color: 0xf4f3f0,
      roughness: 0.92,
      metalness: 0.0,
    });
    const blankShadowMat = new THREE.MeshStandardMaterial({
      color: 0xd0cec8,
      roughness: 0.95,
      metalness: 0.0,
    });

    // Impressive exterior mid-century materials (contrasting sharply with the blank interiors!)
    const limestoneMat = surface(
      swatch(64, 64, 91, (c, w, h, r) => {
        speckle('#6c676c', ['#5a555b', '#7b767c'], 0.8)(c, w, h, r);
        c.fillStyle = '#3c3940';
        for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 1);
        for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 1, h);
      })
    );
    const brownstoneMat = surface(
      swatch(64, 64, 92, (c, w, h, r) => {
        speckle('#4c3d46', ['#3d3038', '#5c4a55'], 0.9)(c, w, h, r);
        c.fillStyle = '#292026';
        for (let y = 0; y < h; y += 12) c.fillRect(0, y, w, 1);
      })
    );
    const alleyAsphaltMat = surface(
      swatch(64, 64, 93, speckle('#24222a', ['#1b1920', '#2d2b35'], 1.1))
    );
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x8f7a4d, roughness: 0.36, metalness: 0.72 });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e1d26, roughness: 0.55, metalness: 0.35 });
    const awningMat = new THREE.MeshStandardMaterial({ color: 0x3b2c4c, roughness: 0.85 });
    const windowGlassMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4c2,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: 0.28,
    });

    // Build all 4 open city spaces
    this.buildTownhouse142(limestoneMat, darkTrimMat, brassMat, windowGlassMat, blankWallMat, blankFloorMat, blankPropMat, blankShadowMat);
    this.buildWestAlleyAndFlat144(brownstoneMat, alleyAsphaltMat, darkTrimMat, brassMat, blankWallMat, blankFloorMat, blankPropMat, blankShadowMat);
    this.buildMercantileShop(limestoneMat, darkTrimMat, brassMat, awningMat, windowGlassMat, blankWallMat, blankFloorMat, blankPropMat, blankShadowMat);
    this.buildEastAlleyAndCivicPlaza(brownstoneMat, alleyAsphaltMat, darkTrimMat, brassMat, windowGlassMat, blankWallMat, blankPropMat);

    // Instantiate the 4 live Canon Monsters haunting Violet's downtown exploration
    // Fixed patrol route stays cleanly inside open avenue (X <= 13.8) — NEVER clips through East buildings!
    this.streetEye = new OverwatcherEye(
      [
        new THREE.Vector3(13.2, 4.1, -18.0),
        new THREE.Vector3(12.6, 4.2, -23.0),
        new THREE.Vector3(12.4, 4.0, 4.2),
        new THREE.Vector3(13.4, 4.1, -5.0),
      ],
      { speed: 2.35, beamLength: 11.5, beamRadius: 2.6 }
    );
    this.root.add(this.streetEye.group);

    this.flatSeep = new SeepMass(fogColor, { radius: 1.25, armCount: 5, fogDensity: 0.014 });
    this.flatSeep.group.position.set(-37.8, 0.02, 1.5);
    this.root.add(this.flatSeep.group);

    this.flatHusk = new TearsHusk(fogColor, { fogDensity: 0.014, scale: 1.04 });
    this.flatHusk.group.position.set(-38.5, 0.0, 1.5);
    this.flatHusk.group.rotation.y = Math.PI * 0.5;
    this.flatHusk.group.visible = false;
    this.root.add(this.flatHusk.group);

    this.alleyMilitia = new HollowMilitia();
    this.alleyMilitia.group.position.set(35.8, 0.0, 3.5);
    this.alleyMilitia.group.rotation.y = -Math.PI * 0.5;
    this.root.add(this.alleyMilitia.group);

    this.setupInteractables();
  }

  // -------------------------------------------------------------------------
  // LOT 1: "142 Vesper Row" — Impressive Townhouse, Shockingly Blank Interior
  // Coordinates: X in [-29.0..-16.2], Z in [-24.4..-19.2]
  // -------------------------------------------------------------------------
  private buildTownhouse142(
    limestone: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material
  ): void {
    const g = this.root;
    const x0 = -16.4;
    const x1 = -28.8;
    const z0 = -24.4;
    const z1 = -19.2;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const w = x0 - x1;
    const d = z1 - z0;
    const H = 3.8;

    // Impressive exterior limestone townhouse front facing East (+X) onto the main avenue
    g.add(slab(limestone, x0, 2.2, z0 + 0.9, 0.45, 4.4, 1.8, 2));
    g.add(slab(limestone, x0, 2.2, z1 - 0.9, 0.45, 4.4, 1.8, 2));
    g.add(slab(limestone, x0, 3.45, cz, 0.45, 1.9, 1.6, 2));
    // Upper stately townhouse stories above the ground floor
    g.add(slab(limestone, cx, 7.4, cz, w, 6.2, d, 3));
    // Cornice overhang & warm brass porch awning
    g.add(slab(trim, x0 + 0.55, 2.75, cz, 1.1, 0.16, 2.6, 1));
    g.add(slab(brass, x0 + 0.28, 2.58, cz, 0.08, 0.22, 0.52, 1)); // Brass plaque "142"
    // Front display window with dark exterior mullions (looks completely normal from outside!)
    g.add(slab(trim, x0 + 0.24, 1.55, z0 + 0.95, 0.12, 1.8, 1.25, 1));
    const win = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.65), glass);
    win.position.set(x0 + 0.28, 1.55, z0 + 0.95);
    win.rotation.y = Math.PI * 0.5;
    g.add(win);
    // Warm inviting porch light drawing the player's eye from the avenue
    const porchLight = new THREE.PointLight(0xffd699, 3.2, 10, 1.5);
    porchLight.position.set(x0 + 0.85, 2.55, cz);
    g.add(porchLight);
    // Ajar front entrance door swung slightly inward
    const door = slab(trim, x0 - 0.55, 1.22, cz - 0.72, 0.08, 2.44, 1.15, 1);
    door.rotation.y = 0.55;
    g.add(door);

    // STARK BLANK CHALK-WHITE INTERIOR (no wallpaper, no wood grain, no baseboards, no switches!)
    g.add(slab(bFloor, cx, -0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H + 0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H * 0.5, z0, w, H, 0.22, 2));
    g.add(slab(bWall, cx, H * 0.5, z1, w, H, 0.22, 2));
    g.add(slab(bWall, x1, H * 0.5, cz, 0.22, H, d, 2));

    // Flat stark clinical overhead interior light (exposes how eerily unfinished every surface is!)
    const intL1 = new THREE.PointLight(0xf6f4ee, 3.6, 11, 1.3);
    intL1.position.set(-20.2, 3.3, cz);
    const intL2 = new THREE.PointLight(0xf0efe8, 3.2, 11, 1.3);
    intL2.position.set(-25.8, 3.3, cz);
    g.add(intL1, intL2);

    // Blank Dining Table + 4 Blank Chairs + Blank Plates (pure white featureless primitives!)
    g.add(slab(bProp, -20.5, 0.78, -22.9, 1.9, 0.08, 1.05, 1));
    for (const [lx, lz] of [[-21.35, -23.35], [-19.65, -23.35], [-21.35, -22.45], [-19.65, -22.45]]) {
      g.add(slab(bShadow, lx, 0.38, lz, 0.08, 0.76, 0.08, 1));
    }
    for (const px of [-20.95, -20.05]) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.025, 12), bShadow);
      plate.position.set(px, 0.835, -22.9);
      g.add(plate);
      // Blank chairs
      g.add(slab(bProp, px, 0.44, -22.05, 0.44, 0.06, 0.44, 1));
      g.add(slab(bProp, px, 0.72, -21.85, 0.44, 0.56, 0.06, 1));
      g.add(slab(bProp, px, 0.44, -23.75, 0.44, 0.06, 0.44, 1));
      g.add(slab(bProp, px, 0.72, -23.95, 0.44, 0.56, 0.06, 1));
    }

    // Blank Living-Room Couch facing a Blank Featureless White Box-TV
    g.add(slab(bProp, -24.8, 0.34, -20.1, 2.3, 0.52, 0.88, 1));
    g.add(slab(bShadow, -24.8, 0.72, -19.72, 2.3, 0.52, 0.18, 1));
    g.add(slab(bProp, -24.8, 0.52, -23.6, 1.05, 0.92, 0.62, 1)); // Blank TV cabinet
    g.add(slab(bShadow, -24.8, 0.60, -23.27, 0.72, 0.52, 0.04, 1)); // Blank dead white screen!

    // Blank White Picture Frames on the walls (empty white rectangles inside white frames)
    for (const fx of [-19.5, -22.5, -25.5]) {
      g.add(slab(bShadow, fx, 2.05, z0 + 0.15, 0.88, 1.12, 0.04, 1));
      g.add(slab(bProp, fx, 2.05, z0 + 0.18, 0.74, 0.98, 0.02, 1));
    }

    // Uncanny Staircase to Nowhere: 11 blank white steps rising straight into the flat white ceiling!
    for (let s = 0; s < 11; s++) {
      const sy = 0.16 + s * 0.28;
      const sx = -23.2 - s * 0.42;
      g.add(slab(s % 2 === 0 ? bProp : bShadow, sx, sy, -23.75, 0.44, 0.28, 1.05, 1));
    }

    // Knobless Blank Door molded into the rear wall at X = -28.65 (no handle, no hinges!)
    g.add(slab(bShadow, x1 + 0.14, 1.18, cz + 0.6, 0.05, 2.32, 1.04, 1));

    // Colliders (open doorway at X = -16.4, Z in [-22.6..-21.0])
    this.colliders.push(
      makeBoxFromCenter(x0, 2, z0 + 0.9, 0.55, 4, 1.8),
      makeBoxFromCenter(x0, 2, z1 - 0.9, 0.55, 4, 1.8),
      makeBoxFromCenter(cx, 2, z0, w, 4, 0.35),
      makeBoxFromCenter(cx, 2, z1, w, 4, 0.35),
      makeBoxFromCenter(x1, 2, cz, 0.35, 4, d),
      // Dining table & couch colliders
      makeBoxFromCenter(-20.5, 0.6, -22.9, 2.0, 1.2, 1.2),
      makeBoxFromCenter(-24.8, 0.6, -20.1, 2.4, 1.2, 0.95),
      makeBoxFromCenter(-25.4, 1.5, -23.75, 4.6, 3.0, 1.1)
    );
  }

  // -------------------------------------------------------------------------
  // LOT 2: West Side-Street & Breached Blank Flat "144 Vesper Row"
  // Coordinates: Side-street X in [-28.5..-16.2], Flat X in [-40.2..-28.5], Z in [-0.9..+3.9]
  // -------------------------------------------------------------------------
  private buildWestAlleyAndFlat144(
    brownstone: THREE.Material,
    asphalt: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material
  ): void {
    const g = this.root;
    const z0 = -0.9;
    const z1 = 3.9;
    const cz = (z0 + z1) * 0.5;

    // Alley road extending West from sidewalk (-16.2) to Flat 144 (-28.5)
    g.add(slab(asphalt, -22.5, -0.08, cz, 13.5, 0.16, 5.2, 2));
    // Buzzing mid-century alley streetlamp
    g.add(slab(trim, -21.5, 2.8, z1 - 0.25, 0.14, 5.6, 0.14, 1));
    g.add(slab(trim, -21.5, 5.55, cz + 0.5, 0.14, 0.12, 1.6, 1));
    const alleyLamp = new THREE.PointLight(0xd2b8ff, 3.4, 14, 1.4);
    alleyLamp.position.set(-21.5, 5.1, cz);
    g.add(alleyLamp);

    // Exterior facade of "144 Vesper Row" facing East down the alley at X = -28.5
    const fx0 = -28.5;
    const fx1 = -40.2;
    const fcx = (fx0 + fx1) * 0.5;
    const fw = fx0 - fx1;
    const fd = z1 - z0;
    const H = 3.6;

    g.add(slab(brownstone, fx0, 2.0, z0 + 0.8, 0.45, 4.0, 1.6, 2));
    g.add(slab(brownstone, fx0, 2.0, z1 - 0.8, 0.45, 4.0, 1.6, 2));
    g.add(slab(brownstone, fx0, 3.25, cz, 0.45, 1.5, 1.7, 2));
    g.add(slab(brownstone, fcx, 6.8, cz, fw, 5.4, fd, 3));
    g.add(slab(brass, fx0 + 0.26, 2.55, cz, 0.06, 0.2, 0.48, 1)); // Brass plaque "144"
    // Warm amber seepage light spilling through the half-ajar doorway
    const doorLight = new THREE.PointLight(0xffb45c, 2.8, 9, 1.5);
    doorLight.position.set(fx0 + 0.5, 2.3, cz);
    g.add(doorLight);

    // STARK BLANK WHITE INTERIOR — except the far plaster wall is CRACKED OPEN like hollow scenery!
    g.add(slab(bFloor, fcx, -0.08, cz, fw, 0.16, fd, 2));
    g.add(slab(bWall, fcx, H + 0.08, cz, fw, 0.16, fd, 2));
    g.add(slab(bWall, fcx, H * 0.5, z0, fw, H, 0.22, 2));
    g.add(slab(bWall, fcx, H * 0.5, z1, fw, H, 0.22, 2));
    // Shattered back scenery wall leaving a jagged dark void gap in the middle!
    g.add(slab(bWall, fx1 + 0.6, H * 0.5, z0 + 0.65, 0.18, H, 1.3, 2));
    g.add(slab(bWall, fx1 + 0.6, H * 0.5, z1 - 0.65, 0.18, H, 1.3, 2));
    g.add(slab(bWall, fx1 + 0.6, 3.2, cz, 0.18, 0.9, 2.2, 2));
    // Pitch-black void behind the shattered plaster wall ("as if it's not a real city"!)
    const voidBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 4.2, 5.4),
      new THREE.MeshBasicMaterial({ color: 0x050307, side: THREE.BackSide })
    );
    voidBox.position.set(fx1 - 0.6, 1.8, cz);
    g.add(voidBox);

    // Blank bedroom / nursery blocks inside 144
    g.add(slab(bProp, -32.2, 0.34, z0 + 0.78, 2.0, 0.54, 1.15, 1)); // Blank bed block
    g.add(slab(bShadow, -31.5, 0.68, z0 + 0.78, 0.42, 0.16, 0.85, 1)); // Blank pillow block
    g.add(slab(bProp, -34.8, 0.55, z1 - 0.62, 1.25, 1.08, 0.65, 1)); // Blank dresser
    // Blank baby crib silhouette near the cracked wall
    g.add(slab(bProp, -35.8, 0.42, z0 + 0.68, 1.1, 0.78, 0.68, 1));
    // Flat interior light + eerie amber glow from the breach
    const flatLight = new THREE.PointLight(0xf2f0eb, 2.8, 10, 1.4);
    flatLight.position.set(-32.8, 3.1, cz);
    const breachGlow = new THREE.PointLight(0xc26a26, 3.0, 8.5, 1.4);
    breachGlow.position.set(-38.2, 1.4, cz);
    g.add(flatLight, breachGlow);

    // Colliders along alley walls & Flat 144 walls (doorway open at X = -28.5, Z in [0.7..2.3])
    this.colliders.push(
      makeBoxFromCenter(-22.5, 2, z0 - 0.15, 12.6, 4, 0.35),
      makeBoxFromCenter(-22.5, 2, z1 + 0.15, 12.6, 4, 0.35),
      makeBoxFromCenter(fx0, 2, z0 + 0.8, 0.5, 4, 1.6),
      makeBoxFromCenter(fx0, 2, z1 - 0.8, 0.5, 4, 1.6),
      makeBoxFromCenter(fcx, 2, z0, fw, 4, 0.32),
      makeBoxFromCenter(fcx, 2, z1, fw, 4, 0.32),
      makeBoxFromCenter(fx1 + 0.35, 2, cz, 0.4, 4, fd),
      makeBoxFromCenter(-32.2, 0.5, z0 + 0.78, 2.1, 1.0, 1.2),
      makeBoxFromCenter(-34.8, 0.6, z1 - 0.62, 1.35, 1.2, 0.75)
    );
  }

  // -------------------------------------------------------------------------
  // LOT 3: "Mercantile & Provisioner" — East Corner Blank Storefront
  // Coordinates: X in [+16.2..+29.0], Z in [-24.4..-17.3]
  // -------------------------------------------------------------------------
  private buildMercantileShop(
    limestone: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    awning: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material
  ): void {
    const g = this.root;
    const x0 = 16.4;
    const x1 = 28.8;
    const z0 = -24.4;
    const z1 = -17.3;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const w = x1 - x0;
    const d = z1 - z0;
    const H = 3.9;

    // Grand mid-century corner storefront facade facing West (-X) onto the main avenue
    g.add(slab(limestone, x0, 2.2, z0 + 1.25, 0.45, 4.4, 2.5, 2));
    g.add(slab(limestone, x0, 2.2, z1 - 1.25, 0.45, 4.4, 2.5, 2));
    g.add(slab(limestone, x0, 3.5, cz, 0.45, 1.8, 2.2, 2));
    g.add(slab(limestone, cx, 7.6, cz, w, 6.4, d, 3));
    // Mid-century angled storefront awning & brass fascia
    const awn = slab(awning, x0 - 0.85, 2.95, cz, 1.75, 0.14, d - 0.4, 1);
    awn.rotation.z = 0.24;
    g.add(awn);
    g.add(slab(brass, x0 - 0.28, 3.28, cz, 0.08, 0.34, 4.2, 1));
    // Big display windows looking straight into the eerie blank shelves!
    for (const wz of [z0 + 1.35, z1 - 1.35]) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 2.15), glass);
      pane.position.set(x0 - 0.24, 1.65, wz);
      pane.rotation.y = -Math.PI * 0.5;
      g.add(pane);
    }

    // STARK BLANK STOREFRONT INTERIOR
    g.add(slab(bFloor, cx, -0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H + 0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H * 0.5, z0, w, H, 0.22, 2));
    g.add(slab(bWall, cx, H * 0.5, z1, w, H, 0.22, 2));
    g.add(slab(bWall, x1, H * 0.5, cz, 0.22, H, d, 2));

    const shopL1 = new THREE.PointLight(0xf6f6f2, 3.8, 12, 1.3);
    shopL1.position.set(20.0, 3.4, cz);
    const shopL2 = new THREE.PointLight(0xf0f2ee, 3.4, 12, 1.3);
    shopL2.position.set(25.8, 3.4, cz);
    g.add(shopL1, shopL2);

    // Rows of blank white shelving stocked with dozens of featureless unlabeled white boxes & cans!
    for (const sz of [z0 + 0.65, z1 - 0.65]) {
      g.add(slab(bShadow, 21.8, 1.15, sz, 6.2, 2.2, 0.52, 1));
      for (let shelfY of [0.58, 1.15, 1.72]) {
        for (let bx = 19.2; bx <= 24.4; bx += 0.62) {
          if (Math.round(bx * 10) % 2 === 0) {
            g.add(slab(bProp, bx, shelfY, sz + (sz < cz ? 0.1 : -0.1), 0.26, 0.34, 0.22, 1));
          } else {
            const can = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.28, 8), bProp);
            can.position.set(bx, shelfY - 0.02, sz + (sz < cz ? 0.1 : -0.1));
            g.add(can);
          }
        }
      }
    }

    // Blank checkout counter & featureless white block register at the back
    g.add(slab(bProp, 26.2, 0.52, cz, 0.95, 1.04, 3.4, 1));
    g.add(slab(bShadow, 26.15, 1.24, cz + 0.4, 0.48, 0.42, 0.52, 1));

    // Uncanny Blank White Mannequin / Shopkeeper standing motionless behind the counter
    // (silently pivots to face the player whenever they aren't looking directly at it!)
    const fig = new THREE.Group();
    fig.position.set(27.55, 0.0, cz);
    fig.rotation.y = -Math.PI * 0.5;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.48, 10), bProp);
    torso.position.y = 0.74;
    torso.scale.set(1.0, 1, 0.65);
    fig.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 10), bProp);
    head.position.y = 1.66;
    head.scale.set(0.84, 1.22, 0.9);
    fig.add(head);
    g.add(fig);
    this.shopFigure = fig;

    // Colliders (wide doorway open at X = 16.4, Z in [-21.9..-19.8])
    this.colliders.push(
      makeBoxFromCenter(x0, 2, z0 + 1.25, 0.55, 4, 2.5),
      makeBoxFromCenter(x0, 2, z1 - 1.25, 0.55, 4, 2.5),
      makeBoxFromCenter(cx, 2, z0, w, 4, 0.35),
      makeBoxFromCenter(cx, 2, z1, w, 4, 0.35),
      makeBoxFromCenter(x1, 2, cz, 0.35, 4, d),
      makeBoxFromCenter(21.8, 1.1, z0 + 0.65, 6.3, 2.2, 0.62),
      makeBoxFromCenter(21.8, 1.1, z1 - 0.65, 6.3, 2.2, 0.62),
      makeBoxFromCenter(26.2, 0.6, cz, 1.05, 1.2, 3.5)
    );
  }

  // -------------------------------------------------------------------------
  // LOT 4: East Civic Alley, Peerable Blank Windows & Militia Silhouette
  // Coordinates: X in [+16.2..+39.0], Z in [+1.2..+5.8]
  // -------------------------------------------------------------------------
  private buildEastAlleyAndCivicPlaza(
    brownstone: THREE.Material,
    asphalt: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bProp: THREE.Material
  ): void {
    const g = this.root;
    const z0 = 1.2;
    const z1 = 5.8;
    const cz = (z0 + z1) * 0.5;

    g.add(slab(asphalt, 27.5, -0.08, cz, 23.0, 0.16, 5.2, 2));
    // Peerable illuminated blank box-windows built cleanly into the alley sides (looking in reveals blank rooms!)
    for (const wx of [21.5, 27.5]) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 2.1, 1.4),
        new THREE.MeshBasicMaterial({ color: 0xe6e4de, side: THREE.BackSide })
      );
      box.position.set(wx, 1.55, z0 - 0.68);
      g.add(box);
      g.add(slab(bProp, wx, 0.45, z0 - 0.75, 0.55, 0.8, 0.55, 1)); // Lone blank chair inside
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.9), glass);
      pane.position.set(wx, 1.55, z0 + 0.04);
      g.add(pane);
      g.add(slab(trim, wx, 2.55, z0 + 0.06, 2.3, 0.12, 0.12, 1));
      g.add(slab(trim, wx, 0.55, z0 + 0.06, 2.3, 0.12, 0.14, 1));
    }

    // Civic Bench + Situation X-550 Lockdown Notice leaflet
    g.add(slab(brownstone, 23.8, 0.36, z1 - 0.65, 2.1, 0.52, 0.62, 1));
    g.add(slab(bWall, 23.8, 0.64, z1 - 0.65, 0.42, 0.02, 0.52, 1)); // Notice paper on bench!

    // Alley streetlamps (one near bench, one eerie purple lamp over the distant Hollow Militia)
    for (const lx of [22.0, 35.5]) {
      g.add(slab(trim, lx, 2.8, z1 - 0.22, 0.14, 5.6, 0.14, 1));
      const lp = new THREE.PointLight(lx > 30 ? 0xa480ff : 0xdcc8ff, lx > 30 ? 3.8 : 2.8, 13, 1.4);
      lp.position.set(lx, 4.9, cz);
      g.add(lp);
    }
    // Back civic barrier wall at X = 39.2
    g.add(slab(brownstone, 39.2, 2.4, cz, 0.5, 4.8, 5.2, 2));
    g.add(slab(brass, 38.9, 2.4, cz, 0.08, 0.7, 2.4, 1));

    this.colliders.push(
      makeBoxFromCenter(27.5, 2, z0 - 0.15, 23.0, 4, 0.35),
      makeBoxFromCenter(27.5, 2, z1 + 0.15, 23.0, 4, 0.35),
      makeBoxFromCenter(39.2, 2, cz, 0.5, 4, 5.2),
      makeBoxFromCenter(23.8, 0.4, z1 - 0.65, 2.2, 0.9, 0.7)
    );
  }

  private setupInteractables(): void {
    this.interactables.push(
      {
        id: 'v_blank_house_room',
        label: 'E · INSPECT BLANK INTERIOR',
        position: new THREE.Vector3(-21.2, 1.15, -22.2),
        size: [1.6, 1.6, 1.6],
        radius: 2.4,
        enabled: () => !this.blankHouseFound,
        onInteract: () => {
          this.blankHouseFound = true;
          this.cb.onDiscoverBlankHouse();
        },
      },
      {
        id: 'v_blank_shop_shelves',
        label: 'E · INSPECT BLANK SHELVES',
        position: new THREE.Vector3(21.8, 1.25, -20.8),
        size: [1.2, 2.0, 2.2],
        radius: 2.4,
        enabled: () => !this.blankShopFound,
        onInteract: () => {
          this.blankShopFound = true;
          this.cb.onDiscoverBlankShop();
        },
      },
      {
        id: 'v_civic_notice',
        label: 'E · READ LOCKDOWN NOTICE',
        position: new THREE.Vector3(23.8, 0.85, 5.15),
        size: [0.8, 0.9, 0.5],
        radius: 2.0,
        enabled: () => true,
        onInteract: () => {
          this.noticeRead = true;
          this.cb.onReadCivicNotice();
        },
      },
      {
        id: 'v_blank_flat_breach',
        label: 'E · EXAMINE CRACKED WALL',
        position: new THREE.Vector3(-37.2, 1.25, 1.5),
        size: [0.6, 2.2, 1.8],
        radius: 2.4,
        enabled: () => !this.flatBreached,
        onInteract: () => {
          this.triggerFlatBreach();
        },
      }
    );
  }

  public triggerFlatBreach(): void {
    if (this.flatBreached) return;
    this.flatBreached = true;
    this.flatHusk.group.visible = true;
    this.flatHusk.active = true;
    this.flatHusk.phase = 1.0;
    this.flatHuskChasing = true;
    this.cb.onBreachBlankFlat();
  }

  public get hasExploredCity(): boolean {
    return this.blankHouseFound || this.blankShopFound || this.noticeRead || this.flatBreached;
  }

  public tryShootCityMonsters(camera: THREE.Camera): 'husk' | 'eye' | 'militia' | 'seep' | null {
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    camera.getWorldDirection(camDir);

    // 1. Breached TearsHusk — convulses violently & sprays green-brown fluid!
    if (this.flatHusk.group.visible && this.flatHusk.active) {
      const toHusk = this.flatHusk.group.position.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(camPos);
      const dist = toHusk.length();
      if (dist < 24 && toHusk.normalize().dot(camDir) > 0.86) {
        this.flatHusk.hitStagger(2.4);
        return 'husk';
      }
    }

    // 2. Overwatcher Eye — shatter & blind its optical lens for 8.5 seconds!
    if (this.streetEye.group.visible && !this.streetEye.blinded) {
      const eyePos = new THREE.Vector3();
      this.streetEye.group.getWorldPosition(eyePos);
      const toEye = eyePos.clone().sub(camPos);
      const dist = toEye.length();
      if (dist < 28 && toEye.normalize().dot(camDir) > 0.90) {
        this.streetEye.hitBlind(8.5);
        this.cb.onEyeShatter?.(eyePos);
        return 'eye';
      }
    }

    // 3. Hollow Militia — bullet ricochets off hammered-brass death-mask with sparks & knockback!
    if (this.alleyMilitia.group.visible) {
      const mPos = this.alleyMilitia.group.position.clone().add(new THREE.Vector3(0, 1.5, 0));
      const toM = mPos.clone().sub(camPos);
      const dist = toM.length();
      if (dist < 26 && toM.normalize().dot(camDir) > 0.87) {
        this.alleyMilitia.hitRicochet(camPos);
        this.cb.onMilitiaRicochet?.(mPos);
        return 'militia';
      }
    }

    // 4. Flat 144 SeepMass — forces grasping tar hands to recoil & release ankles!
    const seepPos = this.flatSeep.group.position.clone().add(new THREE.Vector3(0, 0.5, 0));
    const toSeep = seepPos.clone().sub(camPos);
    if (toSeep.length() < 16 && toSeep.normalize().dot(camDir) > 0.84) {
      this.flatSeep.hitRecoil(3.0);
      return 'seep';
    }

    return null;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    opts: { active: boolean; climaxActive: boolean; escortDeployed: boolean }
  ): number {
    this.snareSlowFactor = 1.0;
    this.arcSlowTimer = Math.max(0, this.arcSlowTimer - dt);
    if (!opts.active) return 0;

    let extraDread = 0;

    // 1. Auto-discover blank townhouse if player walks deep inside 142 Vesper Row
    if (!this.blankHouseFound && playerPos.x < -18.5 && playerPos.x > -29.0 && playerPos.z > -24.5 && playerPos.z < -19.0) {
      this.blankHouseFound = true;
      this.cb.onDiscoverBlankHouse();
    }
    // Subtle knock behind the knobless door once player walks toward the back of 142 Vesper Row
    if (this.blankHouseFound && !this.blankKnockDone && playerPos.x < -23.5 && playerPos.z > -24.5 && playerPos.z < -19.0) {
      this.blankKnockDone = true;
      this.cb.onBlankWallKnock(new THREE.Vector3(-28.6, 1.3, -21.2));
    }

    // 2. Auto-discover blank storefront inside Mercantile & silently turn the blank shopkeeper when unseen!
    const inShop = playerPos.x > 18.0 && playerPos.x < 29.0 && playerPos.z > -24.5 && playerPos.z < -17.2;
    if (!this.blankShopFound && inShop) {
      this.blankShopFound = true;
      this.cb.onDiscoverBlankShop();
    }
    if (this.shopFigure) {
      const camDir = new THREE.Vector3();
      camera.getWorldDirection(camDir);
      const toFig = this.shopFigure.position.clone().add(new THREE.Vector3(0, 1.5, 0)).sub(playerPos).normalize();
      const playerLooking = camDir.dot(toFig) > 0.52;
      if (!playerLooking && playerPos.distanceTo(this.shopFigure.position) < 15) {
        const wantYaw = Math.atan2(playerPos.x - this.shopFigure.position.x, playerPos.z - this.shopFigure.position.z);
        this.shopFigure.rotation.y = wantYaw;
      }
    }

    // 3. Overwatcher Eye patrolling East avenue & Mercantile storefront glass (with real wall LOS occlusion!)
    this.streetEye.group.visible = !opts.climaxActive;
    if (this.streetEye.group.visible) {
      const locked = this.streetEye.update(dt, elapsed, playerPos, {
        maxDetectDist: 14.5,
        canDetect: true,
        colliders: this.colliders,
      });
      if (this.streetEye.shutterClick) {
        this.cb.onEyeShutter?.(this.streetEye.group.position.clone());
      }
      if (locked) {
        this.cb.onEyeLockOn(this.streetEye.group.position.clone());
      }
      extraDread = Math.max(extraDread, this.streetEye.alert * 0.48);
    }

    // 4. Flat 144 SeepMass (ankle-snare + drowning whispers) & Breached TearsHusk quantum stalker!
    const seepRes = this.flatSeep.update(dt, elapsed, playerPos);
    if (seepRes.whisperTick) {
      this.cb.onSeepWhisper?.(this.flatSeep.group.position.clone());
    }
    if (seepRes.justGrabbed) {
      this.cb.onSeepGrab?.(this.flatSeep.group.position.clone());
    }
    if (seepRes.grabbing) {
      this.snareSlowFactor = Math.min(this.snareSlowFactor, seepRes.slowFactor);
      extraDread = Math.max(extraDread, 0.78);
    } else if (seepRes.proximity > 0.25) {
      extraDread = Math.max(extraDread, seepRes.proximity * 0.45);
    }

    const inFlat144 = playerPos.x < -28.5 && playerPos.z > -1.0 && playerPos.z < 4.0;
    if (!this.flatBreached && inFlat144 && playerPos.x < -34.2) {
      this.triggerFlatBreach();
    }
    if (this.flatHusk.group.visible && this.flatHuskChasing) {
      this.flatHuskCooldown = Math.max(0, this.flatHuskCooldown - dt);
      const hp = this.flatHusk.group.position;
      const dx = playerPos.x - hp.x;
      const dz = playerPos.z - hp.z;
      const dist = Math.hypot(dx, dz);

      if (this.flatHusk.stagger <= 0 && !opts.climaxActive) {
        // Husk stalks aggressively down the blank hallway, stopping once player escapes back to main avenue (X > -17.0)
        if (playerPos.x < -17.0 && playerPos.z > -2.0 && playerPos.z < 5.0) {
          // Canon Herval Diary "molecules detach and reattach" quantum blink-lunge (collider-safe!)
          if (this.flatHusk.tryQuantumBlink(playerPos, { minX: -39.0, maxX: -17.5, minZ: -0.35, maxZ: 3.35 }, this.colliders)) {
            this.cb.onHuskBlink?.(hp.clone());
          }
          const speed = dist < 4.8 ? 3.65 : 2.95;
          moveWithHorizontalCollisions(
            hp,
            (dx / Math.max(0.1, dist)) * speed * dt,
            (dz / Math.max(0.1, dist)) * speed * dt,
            0.35,
            1.85,
            this.colliders
          );
          hp.z = THREE.MathUtils.clamp(hp.z, -0.35, 3.35);
          this.flatHusk.stride += dt * speed * 2.8;
          this.flatHusk.group.rotation.y = Math.atan2(dx, dz);
          extraDread = Math.max(extraDread, THREE.MathUtils.clamp(1 - dist / 10.5, 0.28, 0.88));
          if (dist < 1.38 && this.flatHuskCooldown <= 0) {
            this.flatHuskCooldown = 3.5;
            this.cb.onHuskAttackPlayer();
          }
        } else {
          // Retreats slightly back into the shadow of doorway 144 and stares down the alley
          hp.x = THREE.MathUtils.lerp(hp.x, -29.2, dt * 1.1);
          this.flatHusk.group.rotation.y = Math.atan2(dx, dz);
        }
      }
      const huskRes = this.flatHusk.update(dt, elapsed, dist < 5.5 && playerPos.x < -17.0 ? 'rush' : 'stalk');
      if (huskRes.gurgled && dist < 16.0) {
        this.cb.onHuskGurgle?.(hp.clone());
      }
    }

    // 5. East Alley HollowMilitia sentinel (stays active even after escorts arrive so East Alley stays haunting!)
    this.alleyMilitia.group.visible = !opts.climaxActive;
    if (this.alleyMilitia.group.visible) {
      const distM = playerPos.distanceTo(this.alleyMilitia.group.position);
      const inEastAlley = playerPos.x > 16.2 && playerPos.z > 0.6 && playerPos.z < 6.4;
      if (!this.militiaSpotted && inEastAlley && distM < 21.5) {
        this.militiaSpotted = true;
        this.cb.onMilitiaSpot(this.alleyMilitia.group.position.clone());
      }
      const eyeAlert = this.streetEye.group.visible ? this.streetEye.alert : 0;
      const tooClose = inEastAlley && distM < 14.5;
      const mRes = this.alleyMilitia.update(dt, elapsed, playerPos, tooClose, {
        camera,
        eyeAlert: inEastAlley ? eyeAlert : 0,
        maxChaseDist: inEastAlley ? 22.0 : 0,
        colliders: this.colliders,
      });
      // Clamp Militia inside the East Civic Alley so it never clips into street buildings
      this.alleyMilitia.group.position.x = THREE.MathUtils.clamp(this.alleyMilitia.group.position.x, 17.5, 37.8);
      this.alleyMilitia.group.position.z = THREE.MathUtils.clamp(this.alleyMilitia.group.position.z, 1.8, 5.1);

      if (mRes.stepped && distM < 24.0) {
        this.cb.onMilitiaStep?.(this.alleyMilitia.group.position.clone());
      }
      if (mRes.arcShock) {
        this.arcSlowTimer = 1.65;
        this.cb.onMilitiaArcShock?.(this.alleyMilitia.group.position.clone());
      }
      if (inEastAlley && distM < 18.0) {
        extraDread = Math.max(extraDread, THREE.MathUtils.clamp(1 - distM / 18.0, 0.25, 0.86));
      }
    }

    if (this.arcSlowTimer > 0) {
      this.snareSlowFactor = Math.min(this.snareSlowFactor, 0.52);
    }

    return extraDread;
  }
}
