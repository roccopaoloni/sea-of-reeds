import type { ToyFx } from './violetToys';
import * as THREE from 'three';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import { slab, speckle, surface, swatch } from './level';
import { OuterDistrict, VioletOuterCity } from './violetOuterCity';

export interface BlankCityCallbacks {
  onDiscoverBlankHouse: () => void;
  onDiscoverBlankShop: () => void;
  onReadCivicNotice: () => void;
  onExamineHollowWall: () => void;
  onExamineSubwayDeadEnd: () => void;
  onUsePhoneBooth: () => void;
  onInspectRouteMap: () => void;
  onBlankWallKnock: (pos: THREE.Vector3) => void;
  onEnterXeaPlaza: () => void;
  onEnterDowntown?: () => void;
  onCityEvent?: (id: string, pos?: THREE.Vector3) => void;
  toys?: ToyFx;
}

/**
 * Violet Outer City Exploration District ("Vesper Avenue & 4th Street" — South of the Raised Expressway).
 *
 * Gives players 3–5 minutes of eerie, pure liminal mid-century city exploration BEFORE reaching the
 * X.E.A. Plaza & 4 streamlined cars:
 *  - Looks completely like a frozen 1950s downtown neighborhood from the street (limestone stoops,
 *    brownstone facades, neon awnings, streetlamps, bus shelter, phone booth, subway entrance).
 *  - Looking inside or stepping inside reveals shockingly BLANK, untextured chalk-white interiors
 *    with featureless block furniture, stairways rising into solid ceilings, blank route maps,
 *    a subway staircase ending in solid concrete, and a cracked plaster wall opening onto pitch-black void.
 *  - Zero out-of-place monsters (no Overwatcher Eye, no Hollow Militia) — pure unsettling SCP-093 dread!
 *
 * Non-overlapping floor elevations (zero street/floor Z-fighting):
 *  - Asphalt roadways: top at y = 0.00
 *  - Sidewalks:        top at y = 0.06
 *  - Blank interiors:  top at y = 0.065 (strictly outside sidewalk bounds)
 *  - Subway stairwell: descends smoothly from y = 0.00 (X = 46.5) to y = -1.45 (X = 51.5)
 */
export class VioletBlankCity {
  public readonly root = new THREE.Group();
  public readonly colliders: BoxCollider[] = [];
  public readonly interactables: Interactable[] = [];

  private cb: BlankCityCallbacks;
  private blankHouseFound = false;
  private blankShopFound = false;
  private blankKnockDone = false;
  private hollowWallChecked = false;
  private subwayChecked = false;
  private phoneChecked = false;
  private routeMapChecked = false;
  private noticeRead = false;
  private xeaPlazaReached = false;
  private downtownReached = false;
  public district: OuterDistrict | 'plaza' = 'residential';
  /** New vast outer city south of the old arrival block (Z 84..274): residential -> midtown -> downtown. */
  public outerCity!: VioletOuterCity;
  private shopFigure: THREE.Group | null = null;
  private lobbyFigure: THREE.Group | null = null;
  private blankLights: Array<{ light: THREE.PointLight; x: number; z: number }> = [];

  constructor(_fogColor: THREE.Color, cb: BlankCityCallbacks) {
    this.cb = cb;

    // Uncanny raw chalk-plaster blank interior materials — built from memory, never painted!
    const blankWallMat = new THREE.MeshStandardMaterial({
      color: 0xc8c5be, // matte chalk-white raw plaster
      roughness: 0.96,
      metalness: 0.0,
    });
    const blankFloorMat = new THREE.MeshStandardMaterial({
      color: 0xb8b5ae, // matte pale raw plaster floor
      roughness: 0.95,
      metalness: 0.0,
    });
    const blankPropMat = new THREE.MeshStandardMaterial({
      color: 0xd0cdc6, // featureless molded white block furniture
      roughness: 0.92,
      metalness: 0.0,
    });
    const blankShadowMat = new THREE.MeshStandardMaterial({
      color: 0x9b9892, // subtle recessed plaster relief
      roughness: 0.94,
      metalness: 0.0,
    });
    // Shared unpainted diorama interior materials (reused across all peerable storefront windows!)
    const dioramaMats = [
      new THREE.MeshBasicMaterial({ color: 0x9e9b95, side: THREE.BackSide }),
      new THREE.MeshBasicMaterial({ color: 0x8f8c86, side: THREE.BackSide }),
      new THREE.MeshBasicMaterial({ color: 0xa8a59e, side: THREE.BackSide }),
    ];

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
    const brickMat = surface(
      swatch(64, 64, 94, (c, w, h, r) => {
        speckle('#573c42', ['#452e34', '#694a50'], 0.95)(c, w, h, r);
        c.fillStyle = '#2b1e23';
        for (let y = 0; y < h; y += 8) {
          c.fillRect(0, y, w, 1);
          const off = (y / 8) % 2 === 0 ? 0 : 8;
          for (let x = off; x < w; x += 16) c.fillRect(x, y, 1, 8);
        }
      })
    );
    const alleyAsphaltMat = surface(
      swatch(64, 64, 93, speckle('#24222a', ['#1b1920', '#2d2b35'], 1.1))
    );
    const sidewalkMat = surface(
      swatch(64, 64, 95, (c, w, h, r) => {
        speckle('#56545c', ['#494750', '#63606b'], 0.7)(c, w, h, r);
        c.fillStyle = '#383640';
        for (let y = 0; y < h; y += 32) c.fillRect(0, y, w, 1);
        for (let x = 0; x < w; x += 32) c.fillRect(x, 0, 1, h);
      })
    );
    const subwayTileMat = surface(
      swatch(64, 64, 96, (c, w, h, r) => {
        speckle('#596b64', ['#485852', '#6a7d75'], 0.6)(c, w, h, r);
        c.fillStyle = '#2c3834';
        for (let y = 0; y < h; y += 12) c.fillRect(0, y, w, 1);
        for (let x = 0; x < w; x += 24) c.fillRect(x, 0, 1, h);
      })
    );
    const brassMat = new THREE.MeshStandardMaterial({ color: 0x8f7a4d, roughness: 0.36, metalness: 0.72 });
    const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e1d26, roughness: 0.55, metalness: 0.35 });
    const subwayGreenMat = new THREE.MeshStandardMaterial({ color: 0x264438, roughness: 0.62, metalness: 0.35 });
    const awningMat = new THREE.MeshStandardMaterial({ color: 0x3b2c4c, roughness: 0.85 });
    const phoneRedMat = new THREE.MeshStandardMaterial({ color: 0x5c242c, roughness: 0.48, metalness: 0.3 });
    const windowGlassMat = new THREE.MeshStandardMaterial({
      color: 0x9aa4c2,
      roughness: 0.14,
      metalness: 0.12,
      transparent: true,
      opacity: 0.28,
    });

    // Build the full multi-block Outer City neighborhood south of the expressway + underpass facades
    this.buildArrivalBlockAndStreetFurniture(
      limestoneMat,
      brownstoneMat,
      brickMat,
      darkTrimMat,
      brassMat,
      phoneRedMat,
      windowGlassMat,
      blankWallMat,
      blankFloorMat,
      blankPropMat,
      blankShadowMat,
      dioramaMats
    );
    // Vast new outer city south of the arrival block: residential -> midtown -> downtown core.
    // (Replaces the old single residential row; the arrival block above stays untouched.)
    this.outerCity = new VioletOuterCity({
      onCityEvent: (id, pos) => this.cb.onCityEvent?.(id, pos),
      toys: this.cb.toys,
    });
    this.root.add(this.outerCity.root);
    for (const c of this.outerCity.colliders) this.colliders.push(c);
    for (const it of this.outerCity.interactables) this.interactables.push(it);
    this.buildWestFourthStreetAndBuildings(
      limestoneMat,
      brownstoneMat,
      alleyAsphaltMat,
      sidewalkMat,
      darkTrimMat,
      brassMat,
      windowGlassMat,
      blankWallMat,
      blankFloorMat,
      blankPropMat,
      blankShadowMat,
      dioramaMats
    );
    this.buildEastFourthStreetAndSubway(
      limestoneMat,
      brickMat,
      alleyAsphaltMat,
      sidewalkMat,
      subwayTileMat,
      subwayGreenMat,
      darkTrimMat,
      brassMat,
      awningMat,
      windowGlassMat,
      blankWallMat,
      blankFloorMat,
      blankPropMat,
      blankShadowMat,
      dioramaMats
    );
    this.buildUnderpassAndXeaInfillFacades(
      limestoneMat,
      brownstoneMat,
      darkTrimMat,
      brassMat,
      windowGlassMat,
      blankPropMat,
      dioramaMats
    );

    this.setupInteractables();
    // Collect BlankCity PointLights (excluding outerCity which culls its own) for 24m proximity culling so lightBudget never starves!
    this.root.updateMatrixWorld(true);
    const wp = new THREE.Vector3();
    this.root.traverse((o) => {
      if (!(o instanceof THREE.PointLight)) return;
      let p: THREE.Object3D | null = o.parent;
      while (p) {
        if (p === this.outerCity.root) return;
        p = p.parent;
      }
      o.getWorldPosition(wp);
      this.blankLights.push({ light: o, x: wp.x, z: wp.z });
    });
  }

  /**
   * Articulated featureless blank silhouette (shoulders, tapered coat torso, neck, tilted ovoid head,
   * hanging upper/lower arms & grounded feet) so its silent 180-degree turns are unmistakably chilling!
   */
  private buildBlankSilhouette(mat: THREE.Material, shadowMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    // Shoes / ankles grounded cleanly at y = 0
    for (const sx of [-0.095, 0.095]) {
      const foot = slab(shadowMat, sx, 0.045, 0.04, 0.11, 0.09, 0.24, 1);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.72, 8), mat);
      leg.position.set(sx, 0.42, 0);
      g.add(foot, leg);
    }
    // Tapered coat lower body & upper torso
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.24, 0.76, 10), mat);
    coat.position.set(0, 0.82, 0);
    coat.scale.set(1.0, 1.0, 0.66);
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.16, 0.46, 10), mat);
    chest.position.set(0, 1.24, 0);
    chest.scale.set(1.06, 1.0, 0.62);
    // Broad structured shoulders + collar shadow
    const shoulders = slab(mat, 0, 1.44, 0, 0.48, 0.11, 0.21, 1);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.08, 8), shadowMat);
    collar.position.set(0, 1.50, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.064, 0.13, 8), mat);
    neck.position.set(0, 1.57, 0);
    g.add(coat, chest, shoulders, collar, neck);
    // Hanging motionless arms (slight forward bend toward +Z so facing direction reads clearly!)
    for (const sx of [-1, 1]) {
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.046, 0.36, 7), mat);
      upper.position.set(sx * 0.255, 1.26, 0.01);
      upper.rotation.z = sx * 0.07;
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.36, 7), mat);
      lower.position.set(sx * 0.275, 0.92, 0.055);
      lower.rotation.x = -0.18;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.044, 7, 6), shadowMat);
      hand.position.set(sx * 0.275, 0.73, 0.085);
      g.add(upper, lower, hand);
    }
    // Elongated wiped-blank head slightly tilted forward (+Z = facing direction)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 10), mat);
    head.position.set(0, 1.72, 0.025);
    head.scale.set(0.84, 1.24, 0.92);
    head.rotation.set(0.08, 0, 0.06);
    g.add(head);
    return g;
  }

  /**
   * Splits an exterior wall segment along Z or X cleanly around rectangular window openings
   * (sill below, lintel above, solid piers left/right) so peerable windows actually look INTO rooms!
   */
  private addSplitWallX(
    wallMat: THREE.Material,
    xCenter: number,
    thickness: number,
    zMin: number,
    zMax: number,
    yMin: number,
    yMax: number,
    windows: Array<{ z: number; w: number; y0: number; y1: number }>
  ): void {
    const g = this.root;
    const sorted = [...windows].sort((a, b) => a.z - b.z);
    let zCur = zMin;
    const totalH = yMax - yMin;
    const midY = (yMin + yMax) * 0.5;
    for (const win of sorted) {
      const wz0 = Math.max(zMin, win.z - win.w * 0.5);
      const wz1 = Math.min(zMax, win.z + win.w * 0.5);
      if (wz0 > zCur + 0.01) {
        g.add(slab(wallMat, xCenter, midY, (zCur + wz0) * 0.5, thickness, totalH, wz0 - zCur, 2));
      }
      if (win.y0 > yMin + 0.01) {
        g.add(slab(wallMat, xCenter, (yMin + win.y0) * 0.5, (wz0 + wz1) * 0.5, thickness, win.y0 - yMin, wz1 - wz0, 2));
      }
      if (yMax > win.y1 + 0.01) {
        g.add(slab(wallMat, xCenter, (win.y1 + yMax) * 0.5, (wz0 + wz1) * 0.5, thickness, yMax - win.y1, wz1 - wz0, 2));
      }
      zCur = Math.max(zCur, wz1);
    }
    if (zMax > zCur + 0.01) {
      g.add(slab(wallMat, xCenter, midY, (zCur + zMax) * 0.5, thickness, totalH, zMax - zCur, 2));
    }
  }

  private addSplitWallZ(
    wallMat: THREE.Material,
    zCenter: number,
    thickness: number,
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    windows: Array<{ x: number; w: number; y0: number; y1: number }>
  ): void {
    const g = this.root;
    const sorted = [...windows].sort((a, b) => a.x - b.x);
    let xCur = xMin;
    const totalH = yMax - yMin;
    const midY = (yMin + yMax) * 0.5;
    for (const win of sorted) {
      const wx0 = Math.max(xMin, win.x - win.w * 0.5);
      const wx1 = Math.min(xMax, win.x + win.w * 0.5);
      if (wx0 > xCur + 0.01) {
        g.add(slab(wallMat, (xCur + wx0) * 0.5, midY, zCenter, wx0 - xCur, totalH, thickness, 2));
      }
      if (win.y0 > yMin + 0.01) {
        g.add(slab(wallMat, (wx0 + wx1) * 0.5, (yMin + win.y0) * 0.5, zCenter, wx1 - wx0, win.y0 - yMin, thickness, 2));
      }
      if (yMax > win.y1 + 0.01) {
        g.add(slab(wallMat, (wx0 + wx1) * 0.5, (win.y1 + yMax) * 0.5, zCenter, wx1 - wx0, yMax - win.y1, thickness, 2));
      }
      xCur = Math.max(xCur, wx1);
    }
    if (xMax > xCur + 0.01) {
      g.add(slab(wallMat, (xCur + xMax) * 0.5, midY, zCenter, xMax - xCur, totalH, thickness, 2));
    }
  }

  /** Smooth ground height for the Outer City & X.E.A. Avenue (prevents floor clipping & supports subway stairs). */
  public getGroundHeight(x: number, z: number): number {
    // New outer city (Z > 82.5): roads 0.0, sidewalks 0.06, enterable interiors 0.10, plaza subway stairwell slope.
    if (z > 82.5) return this.outerCity.groundHeightAt(x, z);
    // East 4th St Subway Staircase descends smoothly from y=0.0 at X=46.4 down to y=-1.45 at X=51.8
    if (x > 46.2 && x < 54.5 && z > 51.6 && z < 56.4) {
      const t = THREE.MathUtils.clamp((x - 46.4) / 5.2, 0, 1);
      return -1.45 * t;
    }
    // X.E.A. Plaza apron
    if (z < -13.0 && z > -22.2 && Math.abs(x) <= 16.4) {
      return 0.08;
    }
    // Main Vesper Avenue sidewalks (outside road X: -8.2..+8.2, outside 4th St road Z: 49.5..58.5)
    if (Math.abs(x) > 8.2 && Math.abs(x) <= 16.4 && (z < 48.0 || z > 60.0)) {
      return 0.06;
    }
    // 4th Street sidewalks
    if (Math.abs(x) > 16.4 && Math.abs(x) < 47.0 && ((z >= 47.9 && z <= 49.5) || (z >= 58.5 && z <= 60.1))) {
      return 0.06;
    }
    // Blank building interiors
    if (Math.abs(x) > 16.4 && (z < 47.9 || z > 60.1 || x < -46.0)) {
      return 0.065;
    }
    return 0.0;
  }

  // -------------------------------------------------------------------------
  // 1. ARRIVAL BLOCK (Z = +60 .. +78): Vesper Apartments Blank Lobby,
  //    Peerable Corner Pharmacy, Phone Booth, Bus Stop & South Civic Block
  // -------------------------------------------------------------------------
  private buildArrivalBlockAndStreetFurniture(
    limestone: THREE.Material,
    brownstone: THREE.Material,
    brick: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    phoneRed: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material,
    dioramaMats: THREE.Material[]
  ): void {
    const g = this.root;

    // --- A. SOUTH-WEST CORNER: "400 VESPER APARTMENTS" (Enterable Blank Lobby, X: -27.5..-16.5, Z: +60.5..+74.5) ---
    const ax0 = -16.5;
    const ax1 = -27.5;
    const az0 = 60.5;
    const az1 = 74.5;
    const acx = (ax0 + ax1) * 0.5;
    const acz = (az0 + az1) * 0.5;
    const aw = ax0 - ax1;
    const ad = az1 - az0;
    const H = 3.9;

    // Handsome brownstone exterior facing East (+X) onto Vesper Ave:
    // Split north segment around peerable lobby window at Z=63.4 (Z: 62.1..64.7, Y: 0.80..2.70) so you see straight inside!
    this.addSplitWallX(brownstone, ax0, 0.45, 60.5, 66.3, 0.0, 4.2, [{ z: 63.4, w: 2.6, y0: 0.80, y1: 2.70 }]);
    g.add(slab(brownstone, ax0, 2.1, 71.6, 0.45, 4.2, 5.8, 2));
    g.add(slab(brownstone, ax0, 3.45, 67.5, 0.45, 1.5, 2.6, 2));
    g.add(slab(brownstone, acx, 9.5, acz, aw, 11.2, ad, 3)); // tall apartment stories above
    // Brass canopy & dim porch light
    g.add(slab(trim, ax0 + 0.9, 2.85, 67.5, 1.8, 0.16, 3.2, 1));
    g.add(slab(brass, ax0 + 0.3, 2.68, 67.5, 0.08, 0.24, 1.3, 1));
    // Peerable lobby front window at Z=63.4 + frame trim
    const aptWin = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.9), glass);
    aptWin.position.set(ax0 + 0.06, 1.75, 63.4);
    aptWin.rotation.y = Math.PI * 0.5;
    g.add(aptWin);
    g.add(slab(trim, ax0 + 0.14, 2.74, 63.4, 0.22, 0.12, 2.76, 1));
    g.add(slab(trim, ax0 + 0.14, 0.76, 63.4, 0.22, 0.12, 2.76, 1));

    // STARK BLANK CHALK-WHITE APARTMENT LOBBY INTERIOR (floor top at y = 0.065)
    g.add(slab(bFloor, acx, -0.015, acz, aw, 0.16, ad, 2));
    g.add(slab(bWall, acx, H + 0.08, acz, aw, 0.16, ad, 2));
    g.add(slab(bWall, acx, H * 0.5, az0, aw, H, 0.24, 2));
    g.add(slab(bWall, acx, H * 0.5, az1, aw, H, 0.24, 2));
    g.add(slab(bWall, ax1, H * 0.5, acz, 0.24, H, ad, 2));

    const aptIntL = new THREE.PointLight(0xe4decb, 2.4, 13, 1.4);
    aptIntL.position.set(-21.5, 3.3, acz);
    g.add(aptIntL);

    // Blank white mailbox bank on North wall (no numbers, no keyholes!)
    g.add(slab(bShadow, -21.8, 1.45, az0 + 0.26, 2.6, 1.25, 0.22, 1));
    for (let mx = -22.8; mx <= -20.8; mx += 0.5) {
      g.add(slab(bProp, mx, 1.45, az0 + 0.39, 0.42, 1.12, 0.04, 1));
    }
    // Blank white molded elevator doors on West wall (seamless flat white rectangles — no buttons!)
    g.add(slab(bShadow, ax1 + 0.16, 1.32, acz, 0.06, 2.55, 2.1, 1));
    g.add(slab(bProp, ax1 + 0.20, 1.32, acz - 0.50, 0.04, 2.45, 0.94, 1));
    g.add(slab(bProp, ax1 + 0.20, 1.32, acz + 0.50, 0.04, 2.45, 0.94, 1));
    // Blank white lobby sofa & potted cube-plant
    g.add(slab(bProp, -21.5, 0.42, az1 - 1.15, 2.5, 0.56, 0.92, 1));
    g.add(slab(bShadow, -21.5, 0.82, az1 - 0.78, 2.5, 0.56, 0.18, 1));
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.58, 10), bShadow);
    pot.position.set(-18.6, 0.36, az1 - 1.0);
    const bush = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), bProp);
    bush.position.set(-18.6, 0.92, az1 - 1.0);
    g.add(pot, bush);

    // Motionless articulated blank white figure standing silently in the far south-west corner of the lobby
    const lfig = this.buildBlankSilhouette(bProp, bShadow);
    lfig.position.set(-25.8, 0.065, az1 - 1.6);
    lfig.rotation.y = Math.PI * 0.35;
    g.add(lfig);
    this.lobbyFigure = lfig;

    this.colliders.push(
      makeBoxFromCenter(ax0, 2, 63.4, 0.55, 4, 5.8),
      makeBoxFromCenter(ax0, 2, 71.6, 0.55, 4, 5.8),
      makeBoxFromCenter(acx, 2, az0, aw, 4, 0.35),
      makeBoxFromCenter(acx, 2, az1, aw, 4, 0.35),
      makeBoxFromCenter(ax1, 2, acz, 0.35, 4, ad),
      makeBoxFromCenter(-21.5, 0.6, az1 - 1.15, 2.6, 1.2, 1.0)
    );

    // --- B. SOUTH-EAST CORNER: "PHARMACY & NEWSSTAND" (Peerable Empty Blank Shell, X: +16.5..+27.5, Z: +60.5..+74.5) ---
    // Upper stories (Y: 3.6..15.2) + rear core (X: 19.0..27.5, Y: 0..3.6) + side end caps + split front facade around windows!
    g.add(slab(brick, 22.0, 9.4, 67.5, 11.0, 11.6, 14.0, 3));
    g.add(slab(brick, 23.25, 1.8, 67.5, 8.5, 3.6, 14.0, 3));
    g.add(slab(brick, 17.75, 1.8, 60.68, 2.5, 3.6, 0.36, 2));
    g.add(slab(brick, 17.75, 1.8, 74.32, 2.5, 3.6, 0.36, 2));
    this.addSplitWallX(brick, 16.68, 0.36, 60.5, 74.5, 0.0, 3.6, [
      { z: 64.0, w: 3.0, y0: 0.58, y1: 2.72 },
      { z: 70.5, w: 3.0, y0: 0.58, y1: 2.72 },
    ]);
    for (const [wi, wz] of [64.0, 70.5].entries()) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.3, 2.3, 3.2), dioramaMats[wi % dioramaMats.length]);
      box.position.set(17.9, 1.65, wz);
      g.add(box);
      g.add(slab(bProp, 18.1, 0.45, wz, 0.9, 0.78, 1.4, 1)); // Featureless blank shop counter inside
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.14), glass);
      pane.position.set(16.54, 1.65, wz);
      pane.rotation.y = -Math.PI * 0.5;
      g.add(pane);
      g.add(slab(trim, 16.46, 2.76, wz, 0.16, 0.14, 3.2, 1));
      g.add(slab(trim, 16.46, 0.54, wz, 0.16, 0.14, 3.2, 1));
    }
    this.colliders.push(makeBoxFromCenter(22.0, 3, 67.5, 11.2, 6, 14.2));

    // --- C. STREET FURNITURE ON VESPER AVE ARRIVAL BLOCK ---
    // 1. 1950s Glass & Red/Steel Phone Booth on East sidewalk (X = +12.4, Z = +63.6)
    g.add(slab(phoneRed, 12.4, 0.06, 63.6, 1.05, 0.12, 1.05, 1)); // floor base (NOT chest-height!)
    g.add(slab(phoneRed, 12.4, 2.36, 63.6, 1.08, 0.16, 1.08, 1)); // roof cap
    for (const [px, pz] of [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]]) {
      g.add(slab(phoneRed, 12.4 + px, 1.22, 63.6 + pz, 0.08, 2.3, 0.08, 1));
    }
    g.add(slab(trim, 12.4, 1.22, 64.06, 0.92, 2.25, 0.08, 1)); // back panel
    g.add(slab(brass, 12.4, 1.38, 63.96, 0.24, 0.36, 0.12, 1)); // payphone box
    const boothLight = new THREE.PointLight(0xd9ba82, 1.5, 5.5, 1.6);
    boothLight.position.set(12.4, 2.15, 63.6);
    g.add(boothLight);
    this.colliders.push(makeBoxFromCenter(12.4, 1.2, 63.6, 1.12, 2.4, 1.12));

    // 2. Mid-Century Bus Stop Shelter with BLANK White Route Map on West sidewalk (X = -12.4, Z = +63.6)
    g.add(slab(trim, -12.4, 2.38, 63.6, 1.5, 0.10, 3.2, 1)); // roof
    g.add(slab(trim, -13.1, 1.22, 63.6, 0.08, 2.32, 3.1, 1)); // back wall
    g.add(slab(bWall, -13.02, 1.48, 63.6, 0.04, 0.95, 1.65, 1)); // COMPLETELY BLANK white route map!
    g.add(slab(limestone, -12.65, 0.48, 63.6, 0.52, 0.08, 2.4, 1)); // bench
    this.colliders.push(makeBoxFromCenter(-12.85, 1.2, 63.6, 0.72, 2.4, 3.2));

    // 3. Open residential continuation south into the new residential row (Z 82..145)
    //    Only two stone gate pillars remain where the old balustrade stood.
    for (const sgn of [-1, 1]) {
      g.add(slab(limestone, sgn * 15.7, 1.05, 77.0, 1.15, 2.1, 1.15, 2));
      g.add(slab(brass, sgn * 15.7, 2.18, 77.0, 1.3, 0.16, 1.3, 1));
      this.colliders.push(makeBoxFromCenter(sgn * 15.7, 1.3, 77.0, 1.25, 2.6, 1.25));
    }
  }

  // -------------------------------------------------------------------------
  // 2. WEST 4TH STREET DETOUR (X: -16.4..-56.0, Z: +39.0..+67.0)
  //    - 402 Vesper Row (Enterable Blank Townhouse w/ Stairs-to-Ceiling & Knocking Knobless Door)
  //    - 404–408 Peerable Blank Townhouse Row
  //    - 406 Mercer Flat (Cracked Theater-Scenery Rear Wall over Pitch-Black Void!)
  // -------------------------------------------------------------------------
  private buildWestFourthStreetAndBuildings(
    limestone: THREE.Material,
    brownstone: THREE.Material,
    asphalt: THREE.Material,
    sidewalk: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material,
    dioramaMats: THREE.Material[]
  ): void {
    const g = this.root;

    // West 4th Street asphalt (X: -46.2..-16.42, Z: 49.5..58.5, top y=0.00) & sidewalks (top y=0.06)
    g.add(slab(asphalt, -31.31, -0.12, 54.0, 29.78, 0.24, 9.0, 2));
    // Bridge the 8.2m gap between Vesper Ave (X=-8.2) and West 4th St (X=-16.42) with zero coplanar edge overlap!
    g.add(slab(asphalt, -12.31, -0.12, 54.0, 8.18, 0.24, 11.96, 2));
    g.add(slab(sidewalk, -31.31, -0.07, 48.74, 29.78, 0.26, 1.48, 2));
    g.add(slab(sidewalk, -31.31, -0.07, 59.26, 29.78, 0.26, 1.48, 2));

    // Streetlamps along West 4th St (single sparse sodium PointLight to respect lightBudget)
    for (const [li, lx] of [-24.0, -38.5].entries()) {
      g.add(slab(trim, lx, 2.8, 48.3, 0.14, 5.6, 0.14, 1));
      g.add(slab(trim, lx, 5.55, 49.2, 0.14, 0.12, 1.8, 1));
      if (li === 1) {
        const lp = new THREE.PointLight(0xd4b68c, 2.4, 16, 1.5);
        lp.position.set(lx, 5.1, 51.0);
        g.add(lp);
      }
    }

    // --- BUILDING W1: "402 VESPER ROW" (Enterable Blank Townhouse, X: -29.5..-17.0, Z: 39.0..47.9) ---
    const x0 = -17.0;
    const x1 = -29.5;
    const z0 = 39.0;
    const z1 = 47.9;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const w = x0 - x1;
    const d = z1 - z0;
    const H = 3.85;

    // Impressive limestone townhouse front facing South (+Z) onto West 4th Street (door open at X: -24.0..-22.2)
    // Split east segment around peerable front display window at X=-19.6 (X: -20.5..-18.7, Y: 0.78..2.53)!
    g.add(slab(limestone, -26.75, 2.2, z1, 5.5, 4.4, 0.45, 2));
    this.addSplitWallZ(limestone, z1, 0.45, -22.2, -17.0, 0.0, 4.4, [{ x: -19.6, w: 1.8, y0: 0.78, y1: 2.53 }]);
    g.add(slab(limestone, -23.1, 3.48, z1, 2.0, 1.85, 0.45, 2));
    g.add(slab(limestone, cx, 7.6, cz, w, 6.4, d, 3)); // stately upper floors
    g.add(slab(trim, -23.1, 2.76, z1 + 0.55, 2.8, 0.16, 1.1, 1)); // porch canopy
    g.add(slab(brass, -23.1, 2.58, z1 + 0.28, 0.58, 0.22, 0.08, 1)); // brass plaque "402"
    // Front display window looking straight into the blank townhouse!
    const w1Win = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.75), glass);
    w1Win.position.set(-19.6, 1.65, z1 + 0.06);
    g.add(w1Win);
    g.add(slab(trim, -19.6, 2.57, z1 + 0.14, 1.96, 0.12, 0.22, 1));
    g.add(slab(trim, -19.6, 0.74, z1 + 0.14, 1.96, 0.12, 0.22, 1));
    // Ajar front entrance door swung inward
    const door = slab(trim, -22.25, 1.24, z1 - 0.55, 1.15, 2.46, 0.08, 1);
    door.rotation.y = -0.62;
    g.add(door);

    // STARK BLANK CHALK-WHITE INTERIOR (top at y = 0.065)
    g.add(slab(bFloor, cx, -0.015, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H + 0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H * 0.5, z0, w, H, 0.24, 2));
    g.add(slab(bWall, x0, H * 0.5, cz, 0.24, H, d, 2));
    g.add(slab(bWall, x1, H * 0.5, cz, 0.24, H, d, 2));

    const intL1 = new THREE.PointLight(0xe6dfd0, 2.6, 14, 1.35);
    intL1.position.set(-23.2, 3.3, cz);
    g.add(intL1);

    // Blank Dining Table + 4 Chairs + Blank Plates
    g.add(slab(bProp, -19.8, 0.84, 43.2, 1.9, 0.08, 1.05, 1));
    for (const [lx, lz] of [[-20.65, 42.75], [-18.95, 42.75], [-20.65, 43.65], [-18.95, 43.65]]) {
      g.add(slab(bShadow, lx, 0.44, lz, 0.08, 0.76, 0.08, 1));
    }
    for (const px of [-20.25, -19.35]) {
      const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.025, 12), bShadow);
      plate.position.set(px, 0.895, 43.2);
      g.add(plate);
      g.add(slab(bProp, px, 0.50, 42.35, 0.44, 0.06, 0.44, 1));
      g.add(slab(bProp, px, 0.78, 42.15, 0.44, 0.56, 0.06, 1));
      g.add(slab(bProp, px, 0.50, 44.05, 0.44, 0.06, 0.44, 1));
      g.add(slab(bProp, px, 0.78, 44.25, 0.44, 0.56, 0.06, 1));
    }
    // Blank Couch & Blank Box-TV
    g.add(slab(bProp, -26.4, 0.40, 45.8, 2.3, 0.52, 0.88, 1));
    g.add(slab(bShadow, -26.4, 0.78, 46.18, 2.3, 0.52, 0.18, 1));
    g.add(slab(bProp, -26.4, 0.58, 42.2, 1.05, 0.92, 0.62, 1));
    g.add(slab(bShadow, -26.4, 0.66, 42.53, 0.72, 0.52, 0.04, 1));
    // Blank Picture Frames on North wall
    for (const fx of [-19.8, -23.0, -26.2]) {
      g.add(slab(bShadow, fx, 2.1, z0 + 0.18, 0.88, 1.12, 0.04, 1));
      g.add(slab(bProp, fx, 2.1, z0 + 0.21, 0.74, 0.98, 0.02, 1));
    }
    // Uncanny Staircase to Nowhere: 11 blank white steps rising straight into the solid white ceiling!
    for (let s = 0; s < 11; s++) {
      const sy = 0.22 + s * 0.28;
      const sx = -23.2 - s * 0.44;
      g.add(slab(s % 2 === 0 ? bProp : bShadow, sx, sy, 40.0, 0.46, 0.28, 1.1, 1));
    }
    // Knobless Blank Door molded seamlessly into North wall at Z = 39.15
    g.add(slab(bShadow, -21.2, 1.24, z0 + 0.16, 1.04, 2.32, 0.05, 1));

    // North-west infill wall closing gap between 402 Vesper Row (X=-29.5) and Mercer Flat (X=-46.2)
    // Split around the two peerable diorama windows so players see the stark blank interiors through the glass!
    g.add(slab(brownstone, -37.85, 7.9, 43.4, 16.7, 9.0, 9.0, 3)); // upper floors Y: 3.4..12.4
    g.add(slab(brownstone, -37.85, 1.7, 42.35, 16.7, 3.4, 6.9, 3)); // rear core behind dioramas Z: 38.9..45.8
    this.addSplitWallZ(brownstone, 47.72, 0.36, -46.2, -29.5, 0.0, 3.4, [
      { x: -41.5, w: 2.4, y0: 0.70, y1: 2.60 },
      { x: -33.5, w: 2.4, y0: 0.70, y1: 2.60 },
    ]);
    for (const [wi, wx] of [-33.5, -41.5].entries()) {
      const pbox = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.1, 1.8), dioramaMats[wi % dioramaMats.length]);
      pbox.position.set(wx, 1.65, 46.7);
      g.add(pbox);
      g.add(slab(bProp, wx, 0.50, 46.6, 0.65, 0.82, 0.65, 1));
      const wpane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.9), glass);
      wpane.position.set(wx, 1.65, 47.86);
      g.add(wpane);
      g.add(slab(trim, wx, 2.64, 47.92, 2.65, 0.14, 0.16, 1));
      g.add(slab(trim, wx, 0.66, 47.92, 2.65, 0.14, 0.16, 1));
    }

    // --- BUILDING W2: SOUTH SIDE OF WEST 4TH ST — "404–408 PEERABLE TOWNHOUSE ROW" (X: -46.2..-27.5, Z: 60.1..68.1) ---
    g.add(slab(limestone, -36.85, 8.1, 64.1, 18.7, 9.4, 8.0, 3)); // upper floors Y: 3.4..12.8
    g.add(slab(limestone, -36.85, 1.7, 65.35, 18.7, 3.4, 5.5, 3)); // rear core behind dioramas Z: 62.6..68.1
    this.addSplitWallZ(limestone, 60.28, 0.36, -46.2, -27.5, 0.0, 3.4, [
      { x: -42.8, w: 2.35, y0: 0.65, y1: 2.65 },
      { x: -36.8, w: 2.35, y0: 0.65, y1: 2.65 },
      { x: -30.8, w: 2.35, y0: 0.65, y1: 2.65 },
    ]);
    for (const [wi, wx] of [-30.8, -36.8, -42.8].entries()) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.2, 2.2), dioramaMats[wi % dioramaMats.length]);
      box.position.set(wx, 1.65, 61.5);
      g.add(box);
      if (wi === 0) {
        g.add(slab(bProp, wx, 0.45, 61.5, 0.52, 0.76, 0.52, 1)); // Lone chair facing the blank wall
      } else if (wi === 1) {
        g.add(slab(bProp, wx, 0.36, 61.6, 1.6, 0.52, 0.95, 1)); // Featureless white bed block
      } else {
        // Motionless articulated silhouette standing in the corner of the blank room facing the window!
        const winFig = this.buildBlankSilhouette(bShadow, trim);
        winFig.position.set(wx + 0.42, 0.55, 61.9);
        winFig.rotation.y = Math.PI;
        g.add(winFig);
      }
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.0), glass);
      pane.position.set(wx, 1.65, 60.14);
      pane.rotation.y = Math.PI;
      g.add(pane);
      g.add(slab(trim, wx, 2.70, 60.08, 2.55, 0.14, 0.16, 1));
      g.add(slab(trim, wx, 0.60, 60.08, 2.55, 0.14, 0.16, 1));
    }

    // --- BUILDING W3: "406 MERCER FLAT" — CRACKED HOLLOW SCENERY OVER PITCH-BLACK VOID! (X: -56.4..-46.2, Z: 48.5..59.5) ---
    const fx0 = -46.2;
    const fx1 = -56.4;
    const fz0 = 49.0;
    const fz1 = 59.0;
    const fcx = (fx0 + fx1) * 0.5;
    const fcz = (fz0 + fz1) * 0.5;
    const fw = fx0 - fx1;
    const fd = fz1 - fz0;

    g.add(slab(brownstone, fx0, 2.0, 50.9, 0.45, 4.0, 3.8, 2));
    g.add(slab(brownstone, fx0, 2.0, 57.1, 0.45, 4.0, 3.8, 2));
    g.add(slab(brownstone, fx0, 3.35, fcz, 0.45, 1.3, 2.5, 2));
    g.add(slab(brownstone, fcx, 7.6, fcz, fw, 7.2, fd, 3));
    g.add(slab(brass, fx0 + 0.26, 2.65, fcz, 0.06, 0.22, 0.52, 1)); // "406"
    const fDoorL = new THREE.PointLight(0xffd296, 2.6, 9.5, 1.5);
    fDoorL.position.set(fx0 + 0.6, 2.4, fcz);
    g.add(fDoorL);

    g.add(slab(bFloor, fcx, -0.015, fcz, fw, 0.16, fd, 2));
    g.add(slab(bWall, fcx, H + 0.08, fcz, fw, 0.16, fd, 2));
    g.add(slab(bWall, fcx, H * 0.5, fz0, fw, H, 0.24, 2));
    g.add(slab(bWall, fcx, H * 0.5, fz1, fw, H, 0.24, 2));
    // Shattered back scenery plaster wall leaving a huge jagged void gap showing the city is HOLLOW!
    g.add(slab(bWall, fx1 + 0.5, H * 0.5, fz0 + 1.55, 0.18, H, 3.1, 2));
    g.add(slab(bWall, fx1 + 0.5, H * 0.5, fz1 - 1.55, 0.18, H, 3.1, 2));
    g.add(slab(bWall, fx1 + 0.5, 3.35, fcz, 0.18, 1.0, 3.8, 2));
    // Pitch-black abyssal void box behind the hollow plaster wall
    const voidBox = new THREE.Mesh(
      new THREE.BoxGeometry(5.5, 6.2, 9.8),
      new THREE.MeshBasicMaterial({ color: 0x030205, side: THREE.BackSide, fog: false })
    );
    voidBox.position.set(fx1 - 2.3, 2.4, fcz);
    g.add(voidBox);
    // Blank nursery blocks inside 406
    g.add(slab(bProp, -50.2, 0.40, 50.5, 2.0, 0.56, 1.15, 1)); // Blank bed
    g.add(slab(bShadow, -49.5, 0.74, 50.5, 0.44, 0.16, 0.85, 1)); // Blank pillow
    g.add(slab(bProp, -52.8, 0.62, 57.6, 1.35, 1.12, 0.68, 1)); // Blank dresser
    g.add(slab(bProp, -53.2, 0.48, 51.0, 1.12, 0.82, 0.68, 1)); // Blank crib near the hollow void!
    const flatL = new THREE.PointLight(0xe0dacb, 2.2, 12, 1.4);
    flatL.position.set(-50.5, 3.2, fcz);
    g.add(flatL);

    // Colliders for West 4th St, Townhouse 402, Peerable Row & Mercer Flat 406
    this.colliders.push(
      // Townhouse 402 (door open X: -24.0..-22.2 at Z=47.9)
      makeBoxFromCenter(-26.75, 2, z1, 5.5, 4, 0.55),
      makeBoxFromCenter(-19.6, 2, z1, 5.2, 4, 0.55),
      makeBoxFromCenter(cx, 2, z0, w, 4, 0.35),
      makeBoxFromCenter(x0, 2, cz, 0.35, 4, d),
      makeBoxFromCenter(x1, 2, cz, 0.35, 4, d),
      makeBoxFromCenter(-19.8, 0.6, 43.2, 2.0, 1.2, 1.2),
      makeBoxFromCenter(-26.4, 0.6, 45.8, 2.4, 1.2, 0.95),
      makeBoxFromCenter(-25.4, 1.5, 40.0, 4.8, 3.0, 1.15),
      // North infill & South peerable row
      makeBoxFromCenter(-37.85, 2.5, 47.8, 16.7, 5, 0.6),
      makeBoxFromCenter(-36.85, 2.5, 60.2, 18.7, 5, 0.6),
      // Mercer Flat 406 (door open Z: 52.8..55.2 at X=-46.2)
      makeBoxFromCenter(fx0, 2, 50.9, 0.55, 4, 3.8),
      makeBoxFromCenter(fx0, 2, 57.1, 0.55, 4, 3.8),
      makeBoxFromCenter(fcx, 2, fz0, fw, 4, 0.35),
      makeBoxFromCenter(fcx, 2, fz1, fw, 4, 0.35),
      makeBoxFromCenter(fx1 + 0.3, 2, fcz, 0.5, 4, fd),
      makeBoxFromCenter(-50.2, 0.5, 50.5, 2.1, 1.0, 1.2),
      makeBoxFromCenter(-52.8, 0.6, 57.6, 1.45, 1.2, 0.75)
    );
  }

  // -------------------------------------------------------------------------
  // 3. EAST 4TH STREET DETOUR (X: +16.4..+56.0, Z: +39.0..+67.0)
  //    - Vesper Mercantile & Luncheonette (Enterable Blank Storefront + Turning Blank Shopkeeper!)
  //    - Civic Bench w/ Situation X-550 Lockdown Notice & Peerable Storefronts
  //    - "Downtown Line" Subway Staircase Descending Directly Into a Solid Blank Concrete Wall!
  // -------------------------------------------------------------------------
  private buildEastFourthStreetAndSubway(
    limestone: THREE.Material,
    brick: THREE.Material,
    asphalt: THREE.Material,
    sidewalk: THREE.Material,
    subwayTile: THREE.Material,
    subwayGreen: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    awning: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material,
    dioramaMats: THREE.Material[]
  ): void {
    const g = this.root;

    // East 4th Street asphalt (X: +16.42..+46.4, Z: 49.5..58.5, top y=0.00) & sidewalks (top y=0.06)
    g.add(slab(asphalt, 31.41, -0.12, 54.0, 29.98, 0.24, 9.0, 2));
    // Bridge the 8.2m gap between Vesper Ave (X=+8.2) and East 4th St (X=+16.42) with zero coplanar edge overlap!
    g.add(slab(asphalt, 12.31, -0.12, 54.0, 8.18, 0.24, 11.96, 2));
    g.add(slab(sidewalk, 31.41, -0.07, 48.74, 29.98, 0.26, 1.48, 2));
    g.add(slab(sidewalk, 31.41, -0.07, 59.26, 29.98, 0.26, 1.48, 2));

    for (const [li, lx] of [24.0, 39.0].entries()) {
      g.add(slab(trim, lx, 2.8, 48.3, 0.14, 5.6, 0.14, 1));
      g.add(slab(trim, lx, 5.55, 49.2, 0.14, 0.12, 1.8, 1));
      if (li === 1) {
        const lp = new THREE.PointLight(0xd4b68c, 2.4, 16, 1.5);
        lp.position.set(lx, 5.1, 51.0);
        g.add(lp);
      }
    }

    // --- BUILDING E1: "VESPER MERCANTILE & LUNCHEONETTE" (X: +17.0..+29.6, Z: 39.0..47.9) ---
    const x0 = 17.0;
    const x1 = 29.6;
    const z0 = 39.0;
    const z1 = 47.9;
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const w = x1 - x0;
    const d = z1 - z0;
    const H = 3.9;

    // Corner storefront facing South (+Z) onto East 4th St (wide open doorway X: +22.0..+24.4)
    // Split both storefront segments cleanly around the two display windows so the blank shelves & stools are visible from outside!
    this.addSplitWallZ(limestone, z1, 0.45, 17.0, 22.0, 0.0, 4.4, [{ x: 19.5, w: 3.2, y0: 0.60, y1: 2.75 }]);
    this.addSplitWallZ(limestone, z1, 0.45, 24.4, 29.6, 0.0, 4.4, [{ x: 27.0, w: 3.2, y0: 0.60, y1: 2.75 }]);
    g.add(slab(limestone, 23.2, 3.5, z1, 2.6, 1.8, 0.45, 2));
    g.add(slab(limestone, cx, 7.8, cz, w, 6.8, d, 3));
    // Mid-century angled storefront awning & brass fascia
    const awn = slab(awning, cx, 3.0, z1 + 0.85, w - 0.5, 0.14, 1.75, 1);
    awn.rotation.x = 0.24;
    g.add(awn);
    g.add(slab(brass, cx, 3.34, z1 + 0.28, 6.2, 0.34, 0.08, 1));
    for (const wx of [19.5, 27.0]) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.15), glass);
      pane.position.set(wx, 1.68, z1 + 0.06);
      g.add(pane);
      g.add(slab(trim, wx, 2.79, z1 + 0.14, 3.32, 0.12, 0.22, 1));
      g.add(slab(trim, wx, 0.56, z1 + 0.14, 3.32, 0.12, 0.22, 1));
    }

    // STARK BLANK STOREFRONT & LUNCHEONETTE INTERIOR (top at y = 0.065)
    g.add(slab(bFloor, cx, -0.015, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H + 0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H * 0.5, z0, w, H, 0.24, 2));
    g.add(slab(bWall, x0, H * 0.5, cz, 0.24, H, d, 2));
    g.add(slab(bWall, x1, H * 0.5, cz, 0.24, H, d, 2));

    const shopL1 = new THREE.PointLight(0xe4decb, 2.6, 15, 1.35);
    shopL1.position.set(23.5, 3.4, cz);
    g.add(shopL1);

    // Blank white shelving stocked with dozens of featureless unlabeled white blocks & cylinders!
    for (const sx of [17.7, 20.6]) {
      g.add(slab(bShadow, sx, 1.20, 43.2, 0.54, 2.2, 5.4, 1));
      for (const shelfY of [0.64, 1.22, 1.78]) {
        for (let bz = 40.8; bz <= 45.5; bz += 0.64) {
          if (Math.round(bz * 10) % 2 === 0) {
            g.add(slab(bProp, sx + 0.08, shelfY, bz, 0.24, 0.34, 0.28, 1));
          } else {
            const can = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.28, 8), bProp);
            can.position.set(sx + 0.08, shelfY - 0.02, bz);
            g.add(can);
          }
        }
      }
    }

    // Blank luncheonette counter + 4 blank stools + blank coffee mugs + blank block cash register!
    g.add(slab(bProp, 26.8, 0.58, 42.6, 0.96, 1.04, 5.2, 1));
    g.add(slab(bShadow, 26.75, 1.30, 44.4, 0.48, 0.42, 0.54, 1)); // Blank register
    for (const sz of [40.8, 42.0, 43.2, 44.4]) {
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.08, 10), bProp);
      stool.position.set(25.7, 0.64, sz);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.56, 8), bShadow);
      leg.position.set(25.7, 0.34, sz);
      g.add(stool, leg);
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 8), bShadow);
      mug.position.set(26.45, 1.16, sz);
      g.add(mug);
    }

    // Uncanny Articulated Blank White Shopkeeper behind the counter — silently turns 180° when you look away!
    const fig = this.buildBlankSilhouette(bProp, bShadow);
    fig.position.set(28.2, 0.065, 42.6);
    fig.rotation.y = -Math.PI * 0.5;
    g.add(fig);
    this.shopFigure = fig;

    // North-East infill building with peerable blank windows (X: 29.6..46.4, Z: 39.0..47.9)
    g.add(slab(brick, 38.0, 8.1, 43.4, 16.8, 9.4, 9.0, 3)); // upper floors Y: 3.4..12.8
    g.add(slab(brick, 38.0, 1.7, 42.25, 16.8, 3.4, 6.7, 3)); // rear core behind dioramas Z: 38.9..45.6
    this.addSplitWallZ(brick, 47.72, 0.36, 29.6, 46.4, 0.0, 3.4, [
      { x: 34.2, w: 2.4, y0: 0.65, y1: 2.65 },
      { x: 41.8, w: 2.4, y0: 0.65, y1: 2.65 },
    ]);
    for (const [wi, wx] of [34.2, 41.8].entries()) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.0), dioramaMats[wi % dioramaMats.length]);
      box.position.set(wx, 1.65, 46.6);
      g.add(box);
      g.add(slab(bProp, wx - 0.5, 0.68, 46.6, 0.45, 1.1, 0.35, 1));
      g.add(slab(bProp, wx + 0.5, 0.68, 46.6, 0.45, 1.1, 0.35, 1));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.0), glass);
      pane.position.set(wx, 1.65, 47.86);
      g.add(pane);
      g.add(slab(trim, wx, 2.70, 47.92, 2.6, 0.14, 0.16, 1));
      g.add(slab(trim, wx, 0.60, 47.92, 2.6, 0.14, 0.16, 1));
    }

    // --- BUILDING E2: SOUTH SIDE OF EAST 4TH ST — CIVIC BENCH & PEERABLE BOOKSHOP/TAILOR (X: 27.5..46.4, Z: 60.1..68.1) ---
    g.add(slab(limestone, 36.95, 7.9, 64.1, 18.9, 9.0, 8.0, 3)); // upper floors Y: 3.4..12.4
    g.add(slab(limestone, 36.95, 1.7, 65.25, 18.9, 3.4, 5.7, 3)); // rear core behind dioramas Z: 62.4..68.1
    this.addSplitWallZ(limestone, 60.28, 0.36, 27.5, 46.4, 0.0, 3.4, [
      { x: 32.0, w: 2.6, y0: 0.65, y1: 2.65 },
      { x: 39.5, w: 2.6, y0: 0.65, y1: 2.65 },
    ]);
    for (const [wi, wx] of [32.0, 39.5].entries()) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 2.0), dioramaMats[(wi + 1) % dioramaMats.length]);
      box.position.set(wx, 1.65, 61.4);
      g.add(box);
      // Blank white shelf of blank books
      g.add(slab(bShadow, wx, 1.25, 62.0, 2.2, 1.6, 0.36, 1));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), glass);
      pane.position.set(wx, 1.65, 60.14);
      pane.rotation.y = Math.PI;
      g.add(pane);
      g.add(slab(trim, wx, 2.70, 60.08, 2.8, 0.14, 0.16, 1));
      g.add(slab(trim, wx, 0.60, 60.08, 2.8, 0.14, 0.16, 1));
    }
    // Civic Bench + Situation X-550 Lockdown Notice leaflet
    g.add(slab(limestone, 34.0, 0.42, 59.1, 2.1, 0.52, 0.62, 1));
    g.add(slab(bWall, 34.0, 0.70, 59.1, 0.42, 0.02, 0.52, 1)); // Notice paper on bench!

    // --- LANDMARK E3: "DOWNTOWN LINE" SUBWAY STAIRCASE TO NOWHERE (X: +46.4..+54.0, Z: +51.6..+56.4) ---
    // Wrought-iron green subway surround railings & glowing vintage white entrance globes
    g.add(slab(subwayGreen, 50.0, 0.65, 51.5, 7.6, 1.25, 0.14, 1));
    g.add(slab(subwayGreen, 50.0, 0.65, 56.5, 7.6, 1.25, 0.14, 1));
    g.add(slab(subwayGreen, 53.8, 0.65, 54.0, 0.14, 1.25, 5.1, 1));
    for (const gz of [51.5, 56.5]) {
      g.add(slab(subwayGreen, 46.4, 1.55, gz, 0.14, 3.1, 0.14, 1));
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xf4f0dc })
      );
      globe.position.set(46.4, 3.25, gz);
      g.add(globe);
    }
    const subL = new THREE.PointLight(0xe6efce, 3.0, 12, 1.4);
    subL.position.set(49.2, 2.4, 54.0);
    g.add(subL);
    // 7 Tiled Subway Steps descending cleanly down to y = -1.45... straight into a SOLID BLANK CONCRETE WALL!
    for (let s = 0; s < 7; s++) {
      const sx = 46.8 + s * 0.74;
      const sy = -0.20 * (s + 1);
      g.add(slab(subwayTile, sx, sy - 0.18, 54.0, 0.78, 0.36, 4.8, 1));
    }
    // Tiled stairwell side walls & lower landing floor (rear enclosure walls rise cleanly up to support ceiling!)
    g.add(slab(subwayTile, 50.0, -0.7, 51.5, 7.6, 3.2, 0.24, 2));
    g.add(slab(subwayTile, 50.0, -0.7, 56.5, 7.6, 3.2, 0.24, 2));
    g.add(slab(subwayTile, 51.0, 1.0, 51.5, 5.4, 1.8, 0.28, 2)); // anchored north enclosure wall up to ceiling
    g.add(slab(subwayTile, 51.0, 1.0, 56.5, 5.4, 1.8, 0.28, 2)); // anchored south enclosure wall up to ceiling
    g.add(slab(subwayTile, 52.6, -1.62, 54.0, 2.4, 0.34, 4.8, 1));
    // THE UNCANNY DEAD-END: Seamless flat blank concrete wall completely sealing the bottom of the subway stairs!
    g.add(slab(bWall, 53.45, 0.05, 54.0, 0.36, 3.9, 4.9, 2));
    g.add(slab(subwayTile, 51.0, 1.92, 54.0, 5.4, 0.28, 5.3, 2)); // Concrete ceiling anchored cleanly onto side walls & dead-end wall
    // Side walls framing the East end of 4th St around the subway entrance
    g.add(slab(brick, 50.0, 4.5, 49.2, 7.6, 9.0, 4.4, 2));
    g.add(slab(brick, 50.0, 4.5, 58.8, 7.6, 9.0, 4.4, 2));

    this.colliders.push(
      // Mercantile E1 (door open X: 22.0..24.4 at Z=47.9)
      makeBoxFromCenter(19.5, 2, z1, 5.0, 4, 0.55),
      makeBoxFromCenter(27.0, 2, z1, 5.2, 4, 0.55),
      makeBoxFromCenter(cx, 2, z0, w, 4, 0.35),
      makeBoxFromCenter(x0, 2, cz, 0.35, 4, d),
      makeBoxFromCenter(x1, 2, cz, 0.35, 4, d),
      makeBoxFromCenter(17.7, 1.1, 43.2, 0.65, 2.2, 5.5),
      makeBoxFromCenter(20.6, 1.1, 43.2, 0.65, 2.2, 5.5),
      makeBoxFromCenter(26.8, 0.6, 42.6, 1.1, 1.2, 5.3),
      // East 4th St North/South infill & bench
      makeBoxFromCenter(38.0, 2.5, 47.8, 16.8, 5, 0.6),
      makeBoxFromCenter(36.95, 2.5, 60.2, 18.9, 5, 0.6),
      makeBoxFromCenter(34.0, 0.4, 59.1, 2.2, 0.9, 0.7),
      // Widened subway stairwell side colliders (width=8.0, center X=50.0, minY=-2.0) & dead-end wall at X=53.45
      makeBoxFromCenter(50.0, 1.25, 49.5, 8.0, 6.5, 4.0),
      makeBoxFromCenter(50.0, 1.25, 58.5, 8.0, 6.5, 4.0),
      makeBoxFromCenter(53.45, 0.5, 54.0, 0.6, 6, 5.4)
    );
  }

  // -------------------------------------------------------------------------
  // 4. EXPRESSWAY UNDERPASS APPROACH (Z: +24..+48) & X.E.A. FLANK INFILL
  // -------------------------------------------------------------------------
  private buildUnderpassAndXeaInfillFacades(
    limestone: THREE.Material,
    brownstone: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    glass: THREE.Material,
    bProp: THREE.Material,
    dioramaMats: THREE.Material[]
  ): void {
    const g = this.root;

    // Downtown commercial canyon lining the underpass approach (Z: +26..+39):
    // taller office towers, dark charcoal window grids, split peerable blank storefront dioramas & awnings.
    const towerMats = [
      new THREE.MeshStandardMaterial({ color: 0x3b3744, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ color: 0x423835, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ color: 0x303b3e, roughness: 0.92 }),
    ];
    const darkGlass = new THREE.MeshStandardMaterial({ color: 0x0e1018, roughness: 0.24, metalness: 0.22 });
    const awnMats = [
      new THREE.MeshStandardMaterial({ color: 0x4f2e32, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ color: 0x2c4246, roughness: 0.88 }),
    ];
    for (const sgn of [-1, 1]) {
      const fx = sgn * 16.5;
      const baseMat = sgn < 0 ? limestone : brownstone;
      // Upper 4-storey street wall (Y: 3.4..12.4) + rear core behind dioramas (|X|: 18.8..27.5, Y: 0..3.4)
      g.add(slab(baseMat, sgn * 22.0, 7.9, 32.5, 11.0, 9.0, 13.0, 3));
      g.add(slab(baseMat, sgn * 23.15, 1.7, 32.5, 8.7, 3.4, 13.0, 3));
      g.add(slab(baseMat, sgn * 17.65, 1.7, 26.18, 2.3, 3.4, 0.36, 2));
      g.add(slab(baseMat, sgn * 17.65, 1.7, 38.82, 2.3, 3.4, 0.36, 2));
      // Street-facing facade split cleanly around both peerable showroom windows!
      this.addSplitWallX(baseMat, sgn * 16.68, 0.36, 26.0, 39.0, 0.0, 3.4, [
        { z: 29.2, w: 2.6, y0: 0.65, y1: 2.65 },
        { z: 35.8, w: 2.6, y0: 0.65, y1: 2.65 },
      ]);
      // Taller office storeys rising above the 4-storey street wall
      const upH = 12.4 + (sgn < 0 ? 9.6 : 12.8);
      g.add(slab(towerMats[sgn < 0 ? 0 : 1], sgn * 22.4, (12.4 + upH) * 0.5, 32.0, 9.2, upH - 12.4, 11.8, 2));
      g.add(slab(towerMats[2], sgn * 21.8, upH + 1.1, 31.2, 5.0, 2.2, 6.0, 2));
      // Window grids on the avenue-facing upper facade
      const towerFace = sgn * 17.78;
      for (const wz of [28.0, 30.9, 33.8, 36.5]) {
        for (let wy = 14.2; wy < upH - 1.2; wy += 2.35) {
          g.add(slab(darkGlass, towerFace, wy, wz, 0.10, 1.35, 1.75, 1));
          g.add(slab(trim, towerFace - sgn * 0.05, wy + 0.78, wz, 0.18, 0.14, 2.0, 1));
        }
      }
      // Ground-floor showroom cutouts: stark raw-plaster blank rooms, featureless shelves & awnings
      for (const [wi, wz] of [29.2, 35.8].entries()) {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 2.2, 2.8),
          dioramaMats[(wi + (sgn > 0 ? 1 : 0)) % dioramaMats.length]
        );
        box.position.set(sgn * 17.85, 1.65, wz);
        g.add(box);
        // Featureless shop fittings clearly visible through the glass
        g.add(slab(bProp, sgn * 18.0, 0.32, wz, 0.9, 0.52, 1.4, 1));
        g.add(slab(trim, sgn * 18.1, 1.55, wz - 1.02, 0.55, 1.55, 0.28, 1));
        for (let k = 0; k < 3; k++) {
          g.add(slab(bProp, sgn * 17.82, 0.88 + k * 0.42, wz - 1.02, 0.32, 0.28, 0.42, 1));
        }
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), glass);
        pane.position.set(fx + sgn * 0.06, 1.65, wz);
        pane.rotation.y = sgn < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
        g.add(pane);
        g.add(slab(trim, fx - sgn * 0.06, 2.70, wz, 0.14, 0.16, 2.8, 1));
        g.add(slab(brass, fx - sgn * 0.06, 0.60, wz, 0.14, 0.16, 2.8, 1));
        // Boxy fabric awning and faded sign band above each storefront
        g.add(slab(awnMats[wi], fx - sgn * 0.34, 3.10, wz, 0.72, 0.14, 2.9, 1));
        g.add(slab(awnMats[wi], fx - sgn * 0.68, 2.92, wz, 0.08, 0.38, 2.9, 1));
        g.add(slab(trim, fx - sgn * 0.11, 3.62, wz, 0.16, 0.52, 3.15, 1));
        g.add(slab(brass, fx - sgn * 0.17, 3.62, wz, 0.08, 0.24, 2.3, 1));
      }
      // Single dim sodium underpass light on the West side to keep PointLight budget tight
      if (sgn < 0) {
        const underL = new THREE.PointLight(0xd9b07a, 2.6, 22, 1.45);
        underL.position.set(0.0, 5.4, 36.0);
        g.add(underL);
      }
    }

    // X.E.A. North Sidewalk Flanking Infill Facades (cleanly sealing Z: -24.8..-19.0 at X = ±16.5)
    for (const sgn of [-1, 1]) {
      g.add(slab(limestone, sgn * 21.5, 6.5, -21.8, 10.0, 13.0, 6.4, 2));
    }

    // Colliders for Expressway Concrete Piers (X = ±10.5, Z = +36.0) & Underpass Facades
    this.colliders.push(
      makeBoxFromCenter(-10.5, 3, 36.0, 2.6, 7, 3.4),
      makeBoxFromCenter(10.5, 3, 36.0, 2.6, 7, 3.4),
      makeBoxFromCenter(-16.5, 3, 36.0, 0.9, 7, 24.0),
      makeBoxFromCenter(16.5, 3, 36.0, 0.9, 7, 24.0)
    );
  }

  private setupInteractables(): void {
    this.interactables.push(
      {
        id: 'v_blank_house_room',
        label: 'E · INSPECT BLANK INTERIOR',
        position: new THREE.Vector3(-21.2, 1.2, 43.2),
        size: [1.8, 1.6, 1.8],
        radius: 2.5,
        enabled: () => !this.blankHouseFound,
        onInteract: () => {
          this.blankHouseFound = true;
          this.cb.onDiscoverBlankHouse();
        },
      },
      {
        id: 'v_blank_shop_shelves',
        label: 'E · INSPECT BLANK SHELVES',
        position: new THREE.Vector3(21.4, 1.25, 43.2),
        size: [1.6, 2.0, 2.4],
        radius: 2.5,
        enabled: () => !this.blankShopFound,
        onInteract: () => {
          this.blankShopFound = true;
          this.cb.onDiscoverBlankShop();
        },
      },
      {
        id: 'v_civic_notice',
        label: 'E · READ LOCKDOWN NOTICE',
        position: new THREE.Vector3(34.0, 0.85, 59.1),
        size: [0.8, 0.9, 0.6],
        radius: 2.1,
        enabled: () => true,
        onInteract: () => {
          this.noticeRead = true;
          this.cb.onReadCivicNotice();
        },
      },
      {
        id: 'v_blank_flat_void',
        label: 'E · EXAMINE HOLLOW WALL',
        position: new THREE.Vector3(-55.4, 1.35, 54.0),
        size: [0.8, 2.4, 3.0],
        radius: 2.6,
        enabled: () => !this.hollowWallChecked,
        onInteract: () => {
          this.hollowWallChecked = true;
          this.cb.onExamineHollowWall();
        },
      },
      {
        id: 'v_subway_deadend',
        label: 'E · EXAMINE SEALED SUBWAY',
        position: new THREE.Vector3(53.0, -0.35, 54.0),
        size: [0.9, 2.4, 3.2],
        radius: 2.6,
        enabled: () => !this.subwayChecked,
        onInteract: () => {
          this.subwayChecked = true;
          this.cb.onExamineSubwayDeadEnd();
        },
      },
      {
        id: 'v_phone_booth',
        label: 'E · PICK UP PAYPHONE',
        position: new THREE.Vector3(12.4, 1.38, 63.6),
        size: [0.9, 1.4, 0.9],
        radius: 2.1,
        enabled: () => !this.phoneChecked,
        onInteract: () => {
          this.phoneChecked = true;
          this.cb.onUsePhoneBooth();
        },
      },
      {
        id: 'v_bus_route_map',
        label: 'E · EXAMINE ROUTE MAP',
        position: new THREE.Vector3(-12.9, 1.48, 63.6),
        size: [0.5, 1.2, 1.8],
        radius: 2.2,
        enabled: () => !this.routeMapChecked,
        onInteract: () => {
          this.routeMapChecked = true;
          this.cb.onInspectRouteMap();
        },
      }
    );
  }

  public get hasExploredCity(): boolean {
    return (
      this.blankHouseFound ||
      this.blankShopFound ||
      this.noticeRead ||
      this.hollowWallChecked ||
      this.subwayChecked ||
      this.phoneChecked ||
      this.routeMapChecked
    );
  }

  public get hasReachedXeaPlaza(): boolean {
    return this.xeaPlazaReached;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    opts: { active: boolean; climaxActive: boolean; escortDeployed: boolean }
  ): number {
    if (!opts.active) {
      for (let i = 0; i < this.blankLights.length; i++) this.blankLights[i].light.visible = false;
      this.outerCity.setAllLightsOff();
      return 0;
    }

    // Proximity-cull BlankCity interior/side-street PointLights (>24m off) so WebGL lightBudget never starves downtown!
    for (let i = 0; i < this.blankLights.length; i++) {
      const bl = this.blankLights[i];
      const dx = playerPos.x - bl.x;
      const dz = playerPos.z - bl.z;
      bl.light.visible = dx * dx + dz * dz < 24 * 24;
    }

    let extraDread = 0;

    // 1. Auto-discover blank townhouse inside 402 Vesper Row
    if (!this.blankHouseFound && playerPos.x < -17.4 && playerPos.x > -29.2 && playerPos.z > 39.2 && playerPos.z < 46.8) {
      this.blankHouseFound = true;
      this.cb.onDiscoverBlankHouse();
    }
    // Subtle knock behind the knobless molded north door once player walks toward the rear of 402 Vesper Row
    if (this.blankHouseFound && !this.blankKnockDone && playerPos.x < -18.5 && playerPos.x > -28.0 && playerPos.z > 39.2 && playerPos.z < 42.6) {
      this.blankKnockDone = true;
      this.cb.onBlankWallKnock(new THREE.Vector3(-21.2, 1.35, 39.15));
    }

    // 2. Auto-discover blank storefront inside Vesper Mercantile & silently turn the blank shopkeeper when unseen!
    const inShop = playerPos.x > 17.3 && playerPos.x < 29.4 && playerPos.z > 39.2 && playerPos.z < 46.8;
    if (!this.blankShopFound && inShop) {
      this.blankShopFound = true;
      this.cb.onDiscoverBlankShop();
    }
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);

    for (const fig of [this.shopFigure, this.lobbyFigure]) {
      if (!fig) continue;
      const d = playerPos.distanceTo(fig.position);
      if (d < 16) {
        const toFig = fig.position.clone().add(new THREE.Vector3(0, 1.5, 0)).sub(playerPos).normalize();
        const playerLooking = camDir.dot(toFig) > 0.50;
        if (!playerLooking) {
          fig.rotation.y = Math.atan2(playerPos.x - fig.position.x, playerPos.z - fig.position.z);
        }
        if (d < 9) {
          extraDread = Math.max(extraDread, THREE.MathUtils.clamp(1 - d / 10, 0.14, 0.42));
        }
      }
    }

    // 3. Creeping uncanny dread near the hollow cracked scenery wall in 406 Mercer Flat
    const distVoid = Math.hypot(playerPos.x - -55.4, playerPos.z - 54.0);
    if (distVoid < 8.0) {
      extraDread = Math.max(extraDread, THREE.MathUtils.clamp(1 - distVoid / 8.5, 0.18, 0.52));
    }

    // 4. Creeping uncanny dread descending the dead-end subway stairs
    if (playerPos.x > 46.4 && playerPos.z > 51.4 && playerPos.z < 56.6) {
      extraDread = Math.max(extraDread, 0.36);
    }

    // 4b. Vast outer city (residential -> midtown -> downtown): animated props, enterables, peekers, city events
    const outerDread = this.outerCity.update(dt, elapsed, playerPos, camera);
    if (outerDread > extraDread) extraDread = outerDread;

    // 5. Mandatory district progression: Residential (Z >= 49) -> Downtown (Z 18..49) -> X.E.A. Plaza (Z < 18)
    if (!this.downtownReached && playerPos.z < 49.0 && playerPos.z > 17.0 && Math.abs(playerPos.x) < 16.4) {
      this.downtownReached = true;
      this.cb.onEnterDowntown?.();
    }
    this.district =
      playerPos.z >= 186.0
        ? 'residential'
        : playerPos.z >= 138.0
          ? 'midtown'
          : playerPos.z < 18.0 && Math.abs(playerPos.x) < 16.4
            ? 'plaza'
            : 'downtown';

    // 5. Notify once player emerges from under the raised expressway into X.E.A. Plaza with the 4 streamlined cars!
    if (!this.xeaPlazaReached && !opts.climaxActive && playerPos.z < 18.0 && Math.abs(playerPos.x) < 16.0) {
      this.xeaPlazaReached = true;
      this.cb.onEnterXeaPlaza();
    }

    return extraDread;
  }
}
