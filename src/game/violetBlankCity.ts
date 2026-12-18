import * as THREE from 'three';
import { BoxCollider, makeBoxFromCenter } from './collision';
import { Interactable } from './interactable';
import { slab, speckle, surface, swatch } from './level';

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
  public district: 'residential' | 'downtown' | 'plaza' = 'residential';
  private shopFigure: THREE.Group | null = null;
  private lobbyFigure: THREE.Group | null = null;

  constructor(_fogColor: THREE.Color, cb: BlankCityCallbacks) {
    this.cb = cb;

    // Shared faded mid-century interior materials — muted real-world colors, never chalk-white!
    const blankWallMat = new THREE.MeshStandardMaterial({
      color: 0x8a9687, // faded institutional sage wallpaper
      roughness: 0.94,
      metalness: 0.0,
    });
    const blankFloorMat = new THREE.MeshStandardMaterial({
      color: 0x6b5140, // worn dark hardwood / old linoleum
      roughness: 0.90,
      metalness: 0.0,
    });
    const blankPropMat = new THREE.MeshStandardMaterial({
      color: 0xa9987c, // aged cream enamel & varnished birch furniture
      roughness: 0.86,
      metalness: 0.0,
    });
    const blankShadowMat = new THREE.MeshStandardMaterial({
      color: 0x4d453f, // dark walnut / stained trim
      roughness: 0.88,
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
      blankShadowMat
    );
    this.buildResidentialDistrict(
      alleyAsphaltMat,
      sidewalkMat,
      darkTrimMat,
      brassMat,
      windowGlassMat,
      blankWallMat,
      blankFloorMat,
      blankPropMat,
      blankShadowMat
    );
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
      blankShadowMat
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
      blankShadowMat
    );
    this.buildUnderpassAndXeaInfillFacades(
      limestoneMat,
      brownstoneMat,
      darkTrimMat,
      brassMat,
      windowGlassMat,
      blankPropMat
    );

    this.setupInteractables();
  }

  /** Smooth ground height for the Outer City & X.E.A. Avenue (prevents floor clipping & supports subway stairs). */
  public getGroundHeight(x: number, z: number): number {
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
  // 1A. SOUTH RESIDENTIAL ROW (Z = +82 .. +145): detached 1950s houses,
  //     hedges, streetlamps and one real enterable mid-century family home.
  //     This is the mandatory first leg of the crossing.
  // -------------------------------------------------------------------------
  private buildResidentialDistrict(
    _asphalt: THREE.Material,
    sidewalk: THREE.Material,
    trim: THREE.Material,
    brass: THREE.Material,
    glass: THREE.Material,
    bWall: THREE.Material,
    bFloor: THREE.Material,
    bProp: THREE.Material,
    bShadow: THREE.Material
  ): void {
    const g = this.root;
    const road = new THREE.MeshStandardMaterial({ color: 0x26232e, roughness: 0.93, metalness: 0.04 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x342c35, roughness: 0.84 });
    const windowDark = new THREE.MeshStandardMaterial({ color: 0x1d202b, roughness: 0.24, metalness: 0.22 });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x344436, roughness: 0.95 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3225, roughness: 0.74 });
    const warmPaper = new THREE.MeshStandardMaterial({ color: 0xb39d78, roughness: 0.9 });
    const mintWall = new THREE.MeshStandardMaterial({ color: 0x708a7c, roughness: 0.93 });
    const roseWall = new THREE.MeshStandardMaterial({ color: 0x82666d, roughness: 0.93 });
    const tealProp = new THREE.MeshStandardMaterial({ color: 0x3e6468, roughness: 0.7 });
    const mustardProp = new THREE.MeshStandardMaterial({ color: 0x9c7e43, roughness: 0.78 });
    const siding = [
      new THREE.MeshStandardMaterial({ color: 0x647568, roughness: 0.86 }), // sage clapboard
      new THREE.MeshStandardMaterial({ color: 0x8a7a5f, roughness: 0.86 }), // faded butter
      new THREE.MeshStandardMaterial({ color: 0x75565b, roughness: 0.86 }), // dusty rose brick
      new THREE.MeshStandardMaterial({ color: 0x586670, roughness: 0.86 }), // slate blue
    ];

    // Continue Vesper Avenue south from the old Z=82 road edge through the new residential row
    g.add(slab(road, 0, -0.12, 113.9, 16.4, 0.24, 64.2, 2));
    for (const sx of [-12.3, 12.3]) {
      g.add(slab(sidewalk, sx, -0.07, 113.9, 8.2, 0.26, 64.2, 2));
    }
    // Faded lane dashes down the residential street
    for (let lz = 87; lz < 143; lz += 7.5) {
      g.add(slab(warmPaper, 0, 0.012, lz, 0.14, 0.02, 2.2, 1));
    }

    // Close the far south end with a fog-bound boundary wall & colliders
    g.add(slab(trim, 0, 1.35, 146.0, 36.0, 2.7, 1.0, 2));
    this.colliders.push(
      makeBoxFromCenter(-32.2, 2.5, 114, 0.9, 6, 66),
      makeBoxFromCenter(32.2, 2.5, 114, 0.9, 6, 66),
      makeBoxFromCenter(0, 2.5, 146.2, 48, 6, 1.2)
    );

    // Hedges seal the gaps between houses (and the seam behind the old arrival block)
    const hedgeSpans: Array<[number, number]> = [
      [75.2, 84.8],
      [96.2, 99.3],
      [110.7, 113.8],
      [125.2, 128.3],
      [139.7, 145.2],
    ];
    for (const sgn of [-1, 1]) {
      for (const [z0, z1] of hedgeSpans) {
        const len = z1 - z0;
        const mid = (z0 + z1) * 0.5;
        g.add(slab(hedgeMat, sgn * 16.8, 0.9, mid, 0.75, 1.8, len, 2));
        this.colliders.push(makeBoxFromCenter(sgn * 16.8, 1.5, mid, 1.05, 3.0, len + 0.2));
      }
    }

    const houseCenters = [90.5, 105.0, 119.5, 134.0];
    const baseH = 5.8;

    for (const sgn of [-1, 1]) {
      for (let hi = 0; hi < houseCenters.length; hi++) {
        const hz = houseCenters[hi];
        const hx = sgn * 23.5;
        const sMat = siding[(hi + (sgn > 0 ? 1 : 0)) % siding.length];
        const enterable = sgn < 0 && hi === 1;

        if (!enterable) {
          // Solid clapboard house body
          g.add(slab(sMat, hx, baseH * 0.5, hz, 13.95, baseH, 11.15, 2));
          // Gabled/hip roof cap
          const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 8.4, 2.6, 4), roofMat);
          roof.rotation.y = Math.PI / 4;
          roof.scale.set(1.18, 1.0, 0.96);
          roof.position.set(hx, baseH + 1.25, hz);
          g.add(roof);
          this.colliders.push(makeBoxFromCenter(hx, 2.7, hz, 14.3, 5.6, 11.5));

          // Facade windows + trim on the avenue-facing side
          const faceX = sgn * 16.49;
          for (const wz of [hz - 2.9, hz + 2.9]) {
            for (const wy of [1.75, 4.05]) {
              g.add(slab(windowDark, faceX, wy, wz, 0.10, 1.15, 1.85, 1));
              g.add(slab(trim, sgn * 16.42, wy + 0.63, wz, 0.14, 0.12, 2.08, 1));
              g.add(slab(trim, sgn * 16.42, wy - 0.63, wz, 0.14, 0.12, 2.08, 1));
            }
          }
          // Front door, stoop, canopy and dim porch lamp
          g.add(slab(woodMat, sgn * 16.47, 1.25, hz, 0.12, 2.35, 1.08, 1));
          g.add(slab(brass, sgn * 16.38, 1.22, hz + 0.34, 0.06, 0.10, 0.10, 1));
          g.add(slab(warmPaper, sgn * 15.5, 0.14, hz, 1.75, 0.26, 2.75, 1));
          g.add(slab(trim, sgn * 15.55, 2.66, hz, 1.9, 0.13, 2.75, 1));
          const porch = new THREE.PointLight(0xffc68c, 1.15, 7.5, 1.6);
          porch.position.set(sgn * 15.1, 2.42, hz);
          g.add(porch);
        } else {
          // === ENTERABLE FAMILY HOME (West side, Z 99.4..110.6): REAL COLORED 1950s ROOMS ===
          const openHalf = 4.75;
          const doorHalf = 0.86;
          // Floor + shell
          g.add(slab(woodMat, hx, -0.015, hz, 13.95, 0.16, 11.15, 2));
          g.add(slab(sMat, -30.5, baseH * 0.5, hz, 0.34, baseH, 11.2, 2));
          g.add(slab(sMat, hx, baseH * 0.5, hz - 5.6, 13.95, baseH, 0.34, 2));
          g.add(slab(sMat, hx, baseH * 0.5, hz + 5.6, 13.95, baseH, 0.34, 2));
          g.add(slab(sMat, -16.52, baseH * 0.5, hz - (doorHalf + openHalf * 0.5), 0.32, baseH, openHalf, 2));
          g.add(slab(sMat, -16.52, baseH * 0.5, hz + (doorHalf + openHalf * 0.5), 0.32, baseH, openHalf, 2));
          g.add(slab(sMat, -16.52, 4.15, hz, 0.32, 3.3, doorHalf * 2.0, 2));
          const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 8.4, 2.6, 4), roofMat);
          roof.rotation.y = Math.PI / 4;
          roof.scale.set(1.18, 1.0, 0.96);
          roof.position.set(hx, baseH + 1.25, hz);
          g.add(roof);

          // Interior colored walls (sage + dusty-rose wallpaper feature), ceiling and warm dim lamps
          g.add(slab(mintWall, -30.29, 1.55, hz, 0.06, 3.05, 10.75, 2));
          g.add(slab(roseWall, -30.23, 1.42, hz + 1.4, 0.04, 2.8, 3.6, 2));
          g.add(slab(mintWall, hx, 1.55, hz - 5.42, 13.45, 3.05, 0.06, 2));
          g.add(slab(mintWall, hx, 1.55, hz + 5.42, 13.45, 3.05, 0.06, 2));
          g.add(slab(warmPaper, hx, 3.08, hz, 13.7, 0.12, 10.9, 1));
          const homeL1 = new THREE.PointLight(0xffd7a2, 2.2, 10, 1.45);
          homeL1.position.set(-21.0, 2.55, 102.0);
          const homeL2 = new THREE.PointLight(0xffc78e, 1.7, 8.5, 1.5);
          homeL2.position.set(-26.0, 2.3, 108.0);
          g.add(homeL1, homeL2);

          // Ajar wooden front door + brass handle
          const fdoor = slab(woodMat, -16.16, 1.25, hz + 0.74, 0.10, 2.45, 1.05, 1);
          fdoor.rotation.y = -0.92;
          g.add(fdoor);
          g.add(slab(brass, -15.62, 1.22, hz + 0.72, 0.08, 0.10, 0.10, 1));
          g.add(slab(warmPaper, -15.5, 0.14, hz, 1.75, 0.26, 2.75, 1));
          g.add(slab(trim, -15.55, 2.68, hz, 1.9, 0.13, 2.75, 1));
          const homePorch = new THREE.PointLight(0xffc68c, 1.35, 8, 1.55);
          homePorch.position.set(-14.9, 2.4, hz);
          g.add(homePorch);
          // Upper-storey + lower front windows of the family home
          for (const wz of [hz - 2.9, hz + 2.9]) {
            g.add(slab(windowDark, -16.36, 4.05, wz, 0.10, 1.15, 1.85, 1));
            g.add(slab(trim, -16.30, 4.68, wz, 0.14, 0.12, 2.08, 1));
          }
          for (const wz of [hz - 3.35, hz + 3.35]) {
            g.add(slab(windowDark, -16.36, 1.75, wz, 0.10, 1.15, 1.55, 1));
            g.add(slab(trim, -16.30, 2.38, wz, 0.14, 0.12, 1.78, 1));
          }
          g.add(slab(trim, -16.30, 2.72, hz, 0.14, 0.14, 2.1, 1));

          // Retro kitchen along the back (west) wall, north half
          g.add(slab(warmPaper, -29.8, 0.48, 101.0, 0.72, 0.94, 3.25, 2));
          g.add(slab(mustardProp, -29.74, 0.98, 101.0, 0.82, 0.08, 3.35, 1));
          g.add(slab(bShadow, -29.40, 1.16, 100.6, 0.08, 0.14, 1.0, 1)); // sink basin strip
          g.add(slab(trim, -29.40, 1.36, 101.1, 0.08, 0.20, 0.36, 1)); // faucet
          g.add(slab(tealProp, -29.78, 1.12, 102.9, 0.82, 1.92, 0.86, 2)); // vintage teal refrigerator
          g.add(slab(brass, -29.35, 1.30, 103.24, 0.06, 0.34, 0.06, 1));
          g.add(slab(woodMat, -21.4, 0.78, 101.15, 1.85, 0.08, 1.05, 1)); // kitchen table
          for (const [tx, tz] of [[-22.1, 100.35], [-20.7, 100.35], [-22.1, 101.95], [-20.7, 101.95]]) {
            g.add(slab(woodMat, tx, 0.32, tz, 0.42, 0.62, 0.42, 1));
            g.add(slab(mustardProp, tx, 0.70, tz + (tz < 101.15 ? -0.18 : 0.18), 0.42, 0.5, 0.07, 1));
          }
          const kitchenPendant = new THREE.PointLight(0xffd69a, 1.3, 7, 1.6);
          kitchenPendant.position.set(-21.4, 2.35, 101.15);
          g.add(kitchenPendant);

          // Living room: dusty-rose rug, teal couch, walnut coffee table, dead TV console
          g.add(slab(roseWall, -23.8, 0.085, 107.6, 3.4, 0.03, 2.5, 1));
          g.add(slab(tealProp, -24.0, 0.42, 109.65, 2.65, 0.52, 0.88, 2));
          g.add(slab(tealProp, -24.0, 0.79, 109.99, 2.65, 0.52, 0.20, 2));
          g.add(slab(mustardProp, -25.0, 0.64, 109.55, 0.42, 0.34, 0.42, 1)); // throw cushion
          g.add(slab(woodMat, -24.0, 0.40, 107.55, 1.55, 0.08, 0.75, 1));
          for (const [lx, lz] of [[-24.65, 107.25], [-23.35, 107.25], [-24.65, 107.85], [-23.35, 107.85]]) {
            g.add(slab(bShadow, lx, 0.20, lz, 0.06, 0.34, 0.06, 1));
          }
          g.add(slab(tealProp, -23.75, 0.50, 107.5, 0.34, 0.12, 0.5, 1)); // magazine
          g.add(slab(woodMat, -29.9, 0.42, 107.5, 0.55, 0.74, 1.7, 2)); // TV console
          g.add(slab(bShadow, -29.85, 1.12, 107.5, 0.55, 0.86, 1.32, 2)); // dead CRT TV
          g.add(slab(windowDark, -29.56, 1.14, 107.5, 0.06, 0.64, 1.04, 1));
          // Floor lamp beside couch
          g.add(slab(trim, -28.7, 0.72, 109.25, 0.08, 1.44, 0.08, 1));
          g.add(slab(warmPaper, -28.7, 1.54, 109.25, 0.46, 0.36, 0.46, 1));

          // House colliders (door gap stays open at Z 104.15..105.85 on X=-16.5)
          this.colliders.push(
            makeBoxFromCenter(-30.5, 2.5, hz, 0.58, 5, 11.4),
            makeBoxFromCenter(hx, 2.5, hz - 5.6, 14.2, 5, 0.58),
            makeBoxFromCenter(hx, 2.5, hz + 5.6, 14.2, 5, 0.58),
            makeBoxFromCenter(-16.52, 2.5, hz - (doorHalf + openHalf * 0.5), 0.58, 5, openHalf),
            makeBoxFromCenter(-16.52, 2.5, hz + (doorHalf + openHalf * 0.5), 0.58, 5, openHalf),
            makeBoxFromCenter(-29.8, 1.0, 101.0, 0.92, 2.0, 3.45),
            makeBoxFromCenter(-29.78, 1.2, 102.9, 0.95, 2.2, 0.98),
            makeBoxFromCenter(-24.0, 0.62, 109.65, 2.8, 1.25, 1.0),
            makeBoxFromCenter(-24.0, 0.42, 107.55, 1.65, 0.8, 0.85),
            makeBoxFromCenter(-21.4, 0.55, 101.15, 1.95, 1.05, 1.25)
          );
        }
      }
    }

    // Streetlamps, trees and a few mailboxes along the residential row
    for (const [lx, lz] of [[-9.2, 92.0], [9.2, 108.5], [-9.2, 124.0], [9.2, 140.0]]) {
      g.add(slab(trim, lx, 2.85, lz, 0.14, 5.7, 0.14, 1));
      const armDir = lx < 0 ? 1 : -1;
      g.add(slab(trim, lx + armDir * 0.65, 5.55, lz, 1.5, 0.12, 0.12, 1));
      g.add(slab(warmPaper, lx + armDir * 1.2, 5.43, lz, 0.42, 0.12, 0.28, 1));
      const sl = new THREE.PointLight(0xffc98c, 2.0, 16, 1.5);
      sl.position.set(lx + armDir * 1.2, 5.2, lz);
      g.add(sl);
    }
    for (const sgn of [-1, 1]) {
      for (const tz of [97.75, 112.25, 126.75, 142.45]) {
        const tx = sgn * 15.0;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 4.2, 8), woodMat);
        trunk.position.set(tx, 2.1, tz);
        const crown = new THREE.Mesh(new THREE.SphereGeometry(1.65, 9, 7), hedgeMat);
        crown.scale.set(0.9, 1.15, 0.95);
        crown.position.set(tx, 4.9, tz);
        g.add(trunk, crown);
      }
      for (const mz of [88.2, 106.0, 121.0, 136.0]) {
        g.add(slab(bShadow, sgn * 13.9, 0.92, mz, 0.22, 0.26, 0.42, 1));
        g.add(slab(trim, sgn * 13.9, 0.39, mz, 0.09, 1.0, 0.09, 1));
      }
      // Scattered bench / stoop clutter uses already-varied interior colors, never chalk white.
      g.add(slab(trim, sgn * 14.6, 0.24, 116.2, 0.8, 0.36, 2.2, 1));
    }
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
    bShadow: THREE.Material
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

    // Handsome brownstone exterior facing East (+X) onto Vesper Ave (doorway open at Z: 66.3..68.7)
    g.add(slab(brownstone, ax0, 2.1, 63.4, 0.45, 4.2, 5.8, 2));
    g.add(slab(brownstone, ax0, 2.1, 71.6, 0.45, 4.2, 5.8, 2));
    g.add(slab(brownstone, ax0, 3.45, 67.5, 0.45, 1.5, 2.6, 2));
    g.add(slab(brownstone, acx, 9.5, acz, aw, 11.2, ad, 3)); // tall apartment stories above
    // Brass canopy & inviting warm entry light
    g.add(slab(trim, ax0 + 0.9, 2.85, 67.5, 1.8, 0.16, 3.2, 1));
    g.add(slab(brass, ax0 + 0.3, 2.68, 67.5, 0.08, 0.24, 1.3, 1));
    const aptPorchLight = new THREE.PointLight(0xffd596, 2.8, 10, 1.5);
    aptPorchLight.position.set(ax0 + 1.0, 2.6, 67.5);
    g.add(aptPorchLight);
    // Peerable lobby front window at Z=63.4
    const aptWin = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.9), glass);
    aptWin.position.set(ax0 + 0.26, 1.75, 63.4);
    aptWin.rotation.y = Math.PI * 0.5;
    g.add(aptWin);

    // STARK BLANK CHALK-WHITE APARTMENT LOBBY INTERIOR (floor top at y = 0.065)
    g.add(slab(bFloor, acx, -0.015, acz, aw, 0.16, ad, 2));
    g.add(slab(bWall, acx, H + 0.08, acz, aw, 0.16, ad, 2));
    g.add(slab(bWall, acx, H * 0.5, az0, aw, H, 0.24, 2));
    g.add(slab(bWall, acx, H * 0.5, az1, aw, H, 0.24, 2));
    g.add(slab(bWall, ax1, H * 0.5, acz, 0.24, H, ad, 2));

    const aptIntL = new THREE.PointLight(0xffdfb4, 3.2, 13, 1.3);
    aptIntL.position.set(-22.0, 3.3, acz);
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

    // Motionless blank white figure standing silently in the far south-west corner of the lobby
    const lfig = new THREE.Group();
    lfig.position.set(-25.8, 0.065, az1 - 1.6);
    lfig.rotation.y = Math.PI * 0.35;
    const lt = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 1.48, 10), bProp);
    lt.position.y = 0.74;
    lt.scale.set(1.0, 1, 0.65);
    const lh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), bProp);
    lh.position.y = 1.66;
    lh.scale.set(0.84, 1.22, 0.9);
    lfig.add(lt, lh);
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

    // --- B. SOUTH-EAST CORNER: "PHARMACY & NEWSSTAND" (Peerable Empty White Shell, X: +16.5..+27.5, Z: +60.5..+74.5) ---
    g.add(slab(brick, 22.0, 7.6, 67.5, 11.0, 15.2, 14.0, 3));
    for (const [wi, wz] of [64.0, 70.5].entries()) {
      // Peerable aged corner-shop room cutout facing West onto Vesper Ave (muted painted walls, never white)
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 2.3, 3.2),
        new THREE.MeshBasicMaterial({ color: wi === 0 ? 0x99856d : 0x74877c, side: THREE.BackSide })
      );
      box.position.set(17.7, 1.65, wz);
      g.add(box);
      g.add(slab(bProp, 18.0, 0.45, wz, 0.9, 0.78, 1.4, 1)); // Old shop counter inside
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.15), glass);
      pane.position.set(16.46, 1.65, wz);
      pane.rotation.y = -Math.PI * 0.5;
      g.add(pane);
      g.add(slab(trim, 16.44, 2.80, wz, 0.14, 0.16, 3.3, 1));
      g.add(slab(trim, 16.44, 0.52, wz, 0.14, 0.16, 3.3, 1));
    }
    this.colliders.push(makeBoxFromCenter(22.0, 3, 67.5, 11.2, 6, 14.2));

    // --- C. STREET FURNITURE ON VESPER AVE ARRIVAL BLOCK ---
    // 1. 1950s Glass & Red/Steel Phone Booth on East sidewalk (X = +12.4, Z = +63.6)
    g.add(slab(phoneRed, 12.4, 1.26, 63.6, 1.05, 0.12, 1.05, 1)); // roof
    g.add(slab(phoneRed, 12.4, 2.36, 63.6, 1.08, 0.16, 1.08, 1)); // cap
    for (const [px, pz] of [[-0.48, -0.48], [0.48, -0.48], [-0.48, 0.48], [0.48, 0.48]]) {
      g.add(slab(phoneRed, 12.4 + px, 1.22, 63.6 + pz, 0.08, 2.3, 0.08, 1));
    }
    g.add(slab(trim, 12.4, 1.26, 64.06, 0.92, 2.25, 0.08, 1)); // back panel
    g.add(slab(brass, 12.4, 1.38, 63.96, 0.24, 0.36, 0.12, 1)); // payphone box
    const boothLight = new THREE.PointLight(0xffe2ad, 1.8, 5.5, 1.6);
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
    bShadow: THREE.Material
  ): void {
    const g = this.root;

    // West 4th Street asphalt (X: -46.2..-16.42, Z: 49.5..58.5, top y=0.00) & sidewalks (top y=0.06)
    g.add(slab(asphalt, -31.31, -0.12, 54.0, 29.78, 0.24, 9.0, 2));
    g.add(slab(sidewalk, -31.31, -0.07, 48.74, 29.78, 0.26, 1.48, 2));
    g.add(slab(sidewalk, -31.31, -0.07, 59.26, 29.78, 0.26, 1.48, 2));

    // Streetlamps along West 4th St
    for (const lx of [-24.0, -38.5]) {
      g.add(slab(trim, lx, 2.8, 48.3, 0.14, 5.6, 0.14, 1));
      g.add(slab(trim, lx, 5.55, 49.2, 0.14, 0.12, 1.8, 1));
      const lp = new THREE.PointLight(0xd2b8ff, 3.0, 15, 1.4);
      lp.position.set(lx, 5.1, 51.0);
      g.add(lp);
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
    g.add(slab(limestone, -26.75, 2.2, z1, 5.5, 4.4, 0.45, 2));
    g.add(slab(limestone, -19.6, 2.2, z1, 5.2, 4.4, 0.45, 2));
    g.add(slab(limestone, -23.1, 3.48, z1, 2.0, 1.85, 0.45, 2));
    g.add(slab(limestone, cx, 7.6, cz, w, 6.4, d, 3)); // stately upper floors
    g.add(slab(trim, -23.1, 2.76, z1 + 0.55, 2.8, 0.16, 1.1, 1)); // porch canopy
    g.add(slab(brass, -23.1, 2.58, z1 + 0.28, 0.58, 0.22, 0.08, 1)); // brass plaque "402"
    const porchLight = new THREE.PointLight(0xffd699, 3.2, 10, 1.5);
    porchLight.position.set(-23.1, 2.55, z1 + 0.85);
    g.add(porchLight);
    // Front display window looking inside
    const w1Win = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.75), glass);
    w1Win.position.set(-19.6, 1.65, z1 + 0.26);
    g.add(w1Win);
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

    const intL1 = new THREE.PointLight(0xffd9ad, 3.2, 12, 1.3);
    intL1.position.set(-20.2, 3.3, cz);
    const intL2 = new THREE.PointLight(0xf5d2a4, 3.0, 12, 1.3);
    intL2.position.set(-26.4, 3.3, cz);
    g.add(intL1, intL2);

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
    g.add(slab(brownstone, -37.85, 6.2, 43.4, 16.7, 12.4, 9.0, 3));
    for (const wx of [-33.5, -41.5]) {
      const pbox = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 2.1, 1.8),
        new THREE.MeshBasicMaterial({ color: wx < 0 ? 0x8b7b67 : 0x758a80, side: THREE.BackSide })
      );
      pbox.position.set(wx, 1.65, 47.0);
      g.add(pbox);
      g.add(slab(bProp, wx, 0.50, 46.8, 0.65, 0.82, 0.65, 1));
      const wpane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.9), glass);
      wpane.position.set(wx, 1.65, 47.92);
      g.add(wpane);
      g.add(slab(trim, wx, 2.66, 47.94, 2.65, 0.14, 0.14, 1));
      g.add(slab(trim, wx, 0.64, 47.94, 2.65, 0.14, 0.14, 1));
    }

    // --- BUILDING W2: SOUTH SIDE OF WEST 4TH ST — "404–408 PEERABLE TOWNHOUSE ROW" (X: -46.2..-27.5, Z: 60.1..68.0) ---
    g.add(slab(limestone, -36.85, 6.4, 64.1, 18.7, 12.8, 8.0, 3));
    const whColors = [0x8a7c68, 0x7d727e, 0x8d8262];
    for (const [wi, wx] of [-30.8, -36.8, -42.8].entries()) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.5, 2.2, 2.2),
        new THREE.MeshBasicMaterial({ color: whColors[wi], side: THREE.BackSide })
      );
      box.position.set(wx, 1.65, 61.2);
      g.add(box);
      if (wi === 0) {
        g.add(slab(bProp, wx, 0.45, 61.3, 0.52, 0.76, 0.52, 1)); // Lone chair facing the blank wall
      } else if (wi === 1) {
        g.add(slab(bProp, wx, 0.36, 61.4, 1.6, 0.52, 0.95, 1)); // Featureless white bed block
      } else {
        // Motionless white silhouette standing in the corner of the blank room!
        const sT = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 1.44, 8), bShadow);
        sT.position.set(wx + 0.55, 0.78, 61.7);
        const sH = new THREE.Mesh(new THREE.SphereGeometry(0.125, 8, 8), bShadow);
        sH.position.set(wx + 0.55, 1.65, 61.7);
        g.add(sT, sH);
      }
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.0), glass);
      pane.position.set(wx, 1.65, 60.08);
      pane.rotation.y = Math.PI;
      g.add(pane);
      g.add(slab(trim, wx, 2.72, 60.06, 2.55, 0.14, 0.14, 1));
      g.add(slab(trim, wx, 0.58, 60.06, 2.55, 0.14, 0.14, 1));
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
    const flatL = new THREE.PointLight(0xf0cfa4, 2.7, 12, 1.35);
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
    bShadow: THREE.Material
  ): void {
    const g = this.root;

    // East 4th Street asphalt (X: +16.42..+46.4, Z: 49.5..58.5, top y=0.00) & sidewalks (top y=0.06)
    g.add(slab(asphalt, 31.41, -0.12, 54.0, 29.98, 0.24, 9.0, 2));
    g.add(slab(sidewalk, 31.41, -0.07, 48.74, 29.98, 0.26, 1.48, 2));
    g.add(slab(sidewalk, 31.41, -0.07, 59.26, 29.98, 0.26, 1.48, 2));

    for (const lx of [24.0, 39.0]) {
      g.add(slab(trim, lx, 2.8, 48.3, 0.14, 5.6, 0.14, 1));
      g.add(slab(trim, lx, 5.55, 49.2, 0.14, 0.12, 1.8, 1));
      const lp = new THREE.PointLight(0xdcc8ff, 3.0, 15, 1.4);
      lp.position.set(lx, 5.1, 51.0);
      g.add(lp);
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
    g.add(slab(limestone, 19.5, 2.2, z1, 5.0, 4.4, 0.45, 2));
    g.add(slab(limestone, 27.0, 2.2, z1, 5.2, 4.4, 0.45, 2));
    g.add(slab(limestone, 23.2, 3.5, z1, 2.6, 1.8, 0.45, 2));
    g.add(slab(limestone, cx, 7.8, cz, w, 6.8, d, 3));
    // Mid-century angled storefront awning & brass fascia
    const awn = slab(awning, cx, 3.0, z1 + 0.85, w - 0.5, 0.14, 1.75, 1);
    awn.rotation.x = 0.24;
    g.add(awn);
    g.add(slab(brass, cx, 3.34, z1 + 0.28, 6.2, 0.34, 0.08, 1));
    for (const wx of [19.5, 27.0]) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 2.15), glass);
      pane.position.set(wx, 1.68, z1 + 0.25);
      g.add(pane);
    }

    // STARK BLANK STOREFRONT & LUNCHEONETTE INTERIOR (top at y = 0.065)
    g.add(slab(bFloor, cx, -0.015, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H + 0.08, cz, w, 0.16, d, 2));
    g.add(slab(bWall, cx, H * 0.5, z0, w, H, 0.24, 2));
    g.add(slab(bWall, x0, H * 0.5, cz, 0.24, H, d, 2));
    g.add(slab(bWall, x1, H * 0.5, cz, 0.24, H, d, 2));

    const shopL1 = new THREE.PointLight(0xffe0b0, 3.4, 12, 1.3);
    shopL1.position.set(20.5, 3.4, cz);
    const shopL2 = new THREE.PointLight(0xf2d5aa, 3.2, 12, 1.3);
    shopL2.position.set(26.5, 3.4, cz);
    g.add(shopL1, shopL2);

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

    // Uncanny Blank White Shopkeeper behind the counter — silently turns to stare when you aren't looking!
    const fig = new THREE.Group();
    fig.position.set(28.2, 0.065, 42.6);
    fig.rotation.y = -Math.PI * 0.5;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.48, 10), bProp);
    torso.position.y = 0.74;
    torso.scale.set(1.0, 1, 0.65);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 10), bProp);
    head.position.y = 1.66;
    head.scale.set(0.84, 1.22, 0.9);
    fig.add(torso, head);
    g.add(fig);
    this.shopFigure = fig;

    // North-East infill building with peerable blank windows (X: 29.6..46.4, Z: 39.0..47.9)
    g.add(slab(brick, 38.0, 6.4, 43.4, 16.8, 12.8, 9.0, 3));
    for (const [wi, wx] of [34.2, 41.8].entries()) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 2.2, 2.0),
        new THREE.MeshBasicMaterial({ color: wi === 0 ? 0x7a8a84 : 0x978270, side: THREE.BackSide })
      );
      box.position.set(wx, 1.65, 46.9);
      g.add(box);
      g.add(slab(bProp, wx - 0.5, 0.68, 46.8, 0.45, 1.1, 0.35, 1));
      g.add(slab(bProp, wx + 0.5, 0.68, 46.8, 0.45, 1.1, 0.35, 1));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.0), glass);
      pane.position.set(wx, 1.65, 47.92);
      g.add(pane);
    }

    // --- BUILDING E2: SOUTH SIDE OF EAST 4TH ST — CIVIC BENCH & PEERABLE BOOKSHOP/TAILOR (X: 27.5..46.4, Z: 60.1..68.0) ---
    g.add(slab(limestone, 36.95, 6.2, 64.1, 18.9, 12.4, 8.0, 3));
    for (const [wi, wx] of [32.0, 39.5].entries()) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 2.2, 2.0),
        new THREE.MeshBasicMaterial({ color: wi === 0 ? 0x8c7a62 : 0x777f8b, side: THREE.BackSide })
      );
      box.position.set(wx, 1.65, 61.1);
      g.add(box);
      // Blank white shelf of blank books
      g.add(slab(bShadow, wx, 1.25, 61.8, 2.2, 1.6, 0.36, 1));
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), glass);
      pane.position.set(wx, 1.65, 60.08);
      pane.rotation.y = Math.PI;
      g.add(pane);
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
    // Tiled stairwell side walls & lower landing floor
    g.add(slab(subwayTile, 50.0, -0.7, 51.5, 7.6, 3.2, 0.24, 2));
    g.add(slab(subwayTile, 50.0, -0.7, 56.5, 7.6, 3.2, 0.24, 2));
    g.add(slab(subwayTile, 52.6, -1.62, 54.0, 2.4, 0.34, 4.8, 1));
    // THE UNCANNY DEAD-END: Seamless flat blank concrete wall completely sealing the bottom of the subway stairs!
    g.add(slab(bWall, 53.45, 0.2, 54.0, 0.36, 3.9, 4.9, 2));
    g.add(slab(subwayTile, 50.8, 1.9, 54.0, 5.6, 0.3, 5.2, 2)); // Concrete ceiling overhang above lower steps
    // Side walls framing the East end of 4th St around the subway entrance
    g.add(slab(brick, 49.5, 4.5, 49.2, 6.4, 9.0, 4.4, 2));
    g.add(slab(brick, 49.5, 4.5, 58.8, 6.4, 9.0, 4.4, 2));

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
      // Subway stairwell walls & dead-end blank concrete wall at X = 53.4
      makeBoxFromCenter(49.5, 2, 49.5, 6.6, 5, 4.0),
      makeBoxFromCenter(49.5, 2, 58.5, 6.6, 5, 4.0),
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
    bProp: THREE.Material
  ): void {
    const g = this.root;

    // Downtown commercial canyon lining the underpass approach (Z: +26..+39):
    // taller office towers, dense window grids, painted shop interiors, shelving and awnings.
    const towerMats = [
      new THREE.MeshStandardMaterial({ color: 0x4f4a59, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x57483f, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x3f5052, roughness: 0.9 }),
    ];
    const darkGlass = new THREE.MeshStandardMaterial({ color: 0x171b26, roughness: 0.22, metalness: 0.25 });
    const awnMats = [
      new THREE.MeshStandardMaterial({ color: 0x6b3f42, roughness: 0.85 }),
      new THREE.MeshStandardMaterial({ color: 0x3d5b5e, roughness: 0.85 }),
    ];
    for (const sgn of [-1, 1]) {
      const fx = sgn * 16.5;
      g.add(slab(sgn < 0 ? limestone : brownstone, sgn * 22.0, 6.2, 32.5, 11.0, 12.4, 13.0, 3));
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
      // Ground-floor showroom cutouts: aged painted rooms, shelves and fabric awnings
      const roomCols = sgn < 0 ? [0x8f7c66, 0x73877e] : [0x7d6a76, 0x947f64];
      for (const [wi, wz] of [29.2, 35.8].entries()) {
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(2.2, 2.2, 2.8),
          new THREE.MeshBasicMaterial({ color: roomCols[wi], side: THREE.BackSide })
        );
        box.position.set(sgn * 17.6, 1.65, wz);
        g.add(box);
        // Shop fittings visible through the glass
        g.add(slab(bProp, sgn * 17.8, 0.32, wz, 0.9, 0.52, 1.4, 1));
        g.add(slab(trim, sgn * 17.9, 1.55, wz - 1.02, 0.55, 1.55, 0.28, 1));
        for (let k = 0; k < 3; k++) {
          g.add(slab(bProp, sgn * 17.62, 0.88 + k * 0.42, wz - 1.02, 0.32, 0.28, 0.42, 1));
        }
        const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), glass);
        pane.position.set(fx - sgn * 0.04, 1.65, wz);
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
      // Subtle warm sodium underpass glow under the elevated South Expressway
      const underL = new THREE.PointLight(0xbfa4e8, 2.4, 18, 1.4);
      underL.position.set(sgn * 7.5, 5.4, 36.0);
      g.add(underL);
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
    _dt: number,
    _elapsed: number,
    playerPos: THREE.Vector3,
    camera: THREE.Camera,
    opts: { active: boolean; climaxActive: boolean; escortDeployed: boolean }
  ): number {
    if (!opts.active) return 0;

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

    // 4. Mandatory district progression: Residential (Z >= 49) -> Downtown (Z 18..49) -> X.E.A. Plaza (Z < 18)
    if (!this.downtownReached && playerPos.z < 49.0 && playerPos.z > 17.0 && Math.abs(playerPos.x) < 16.4) {
      this.downtownReached = true;
      this.cb.onEnterDowntown?.();
    }
    this.district = playerPos.z < 18.0 && Math.abs(playerPos.x) < 16.4
      ? 'plaza'
      : playerPos.z < 49.0
        ? 'downtown'
        : 'residential';

    // 5. Notify once player emerges from under the raised expressway into X.E.A. Plaza with the 4 streamlined cars!
    if (!this.xeaPlazaReached && !opts.climaxActive && playerPos.z < 18.0 && Math.abs(playerPos.x) < 16.0) {
      this.xeaPlazaReached = true;
      this.cb.onEnterXeaPlaza();
    }

    return extraDread;
  }
}
