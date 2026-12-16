import * as THREE from 'three';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  nearest = true,
  mipmapped = false
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (nearest) {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = mipmapped ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter;
    tex.generateMipmaps = mipmapped;
  }
  tex.userData.__cachedAsset = true;
  tex.needsUpdate = true;
  return tex;
}

export interface BluePS1Textures {
  plainsGround: THREE.CanvasTexture;
  barrenDirt: THREE.CanvasTexture;
  grassBlade: THREE.CanvasTexture;
  concreteWall: THREE.CanvasTexture;
  concreteFloor: THREE.CanvasTexture;
  concreteCeiling: THREE.CanvasTexture;
  steelDoor: THREE.CanvasTexture;
  meltedBrown: THREE.CanvasTexture;
  woodCrate: THREE.CanvasTexture;
  cerealBox: THREE.CanvasTexture;
  blanket: THREE.CanvasTexture;
  paleSkin: THREE.CanvasTexture;
  clippingPaper: THREE.CanvasTexture;
}

const doorStencilCache = new Map<string, THREE.CanvasTexture>();

export function createDoorStencilTexture(label: string): THREE.CanvasTexture {
  const existing = doorStencilCache.get(label);
  if (existing) return existing;
  const tex = makeCanvasTex(
    64,
    32,
    (ctx, w, h) => {
      const rnd = mulberry32(label.charCodeAt(0) * 131 + label.charCodeAt(label.length - 1) * 17);
      ctx.fillStyle = '#2a2d2a';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(18, 20, 18, 0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      // Faded institutional stencil lettering
      ctx.fillStyle = '#c4beaa';
      ctx.font = 'bold 17px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w * 0.5, h * 0.53);
      // Grime scuffs & age speckles
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = rnd() > 0.55 ? 'rgba(20,22,19,0.42)' : 'rgba(90,52,24,0.22)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 1);
      }
    },
    1,
    1
  );
  doorStencilCache.set(label, tex);
  return tex;
}

let cachedBlueTextures: BluePS1Textures | null = null;

export function createBluePS1Textures(): BluePS1Textures {
  if (cachedBlueTextures) return cachedBlueTextures;
  // 1. Lowland steppe ground (mipmapped to eliminate distant nearest-neighbor shimmer on wide plains!)
  const plainsGround = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(101);
      ctx.fillStyle = '#485249';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 3600; i++) {
        const x = (rnd() * w) | 0;
        const y = (rnd() * h) | 0;
        const v = rnd();
        ctx.fillStyle = v < 0.3 ? '#343c35' : v < 0.7 ? '#535d51' : '#6a7260';
        ctx.fillRect(x, y, 2, 1 + ((rnd() * 3) | 0));
      }
    },
    140,
    140,
    true,
    true
  );

  // 2. Raw dug dirt / shaft earth
  const barrenDirt = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(202);
      ctx.fillStyle = '#2b241d';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) {
        const x = (rnd() * w) | 0;
        const y = (rnd() * h) | 0;
        const v = rnd();
        ctx.fillStyle = v < 0.35 ? '#1c1712' : v < 0.75 ? '#352b21' : '#4a3d30';
        ctx.fillRect(x, y, 2, 2);
      }
      // Subtle horizontal strata & scratch marks (primitive digging)
      for (let i = 0; i < 34; i++) {
        ctx.fillStyle = 'rgba(12, 9, 7, 0.35)';
        ctx.fillRect(0, (rnd() * h) | 0, w, 1 + ((rnd() * 2) | 0));
      }
    },
    6,
    6,
    true,
    true
  );

  // 3. Tall grass/weed blade clump alpha card (64x64 fine natural wild reeds)
  const grassBlade = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(303);
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < 24; i++) {
        const bx = 4 + rnd() * (w - 8);
        const bh = 18 + rnd() * 42;
        const lean = (rnd() - 0.5) * 20;
        const grad = ctx.createLinearGradient(bx, h, bx + lean, h - bh);
        grad.addColorStop(0, '#2a322c');
        grad.addColorStop(0.5, '#4c574c');
        grad.addColorStop(1, '#6f7868');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.1 + rnd() * 1.1;
        ctx.beginPath();
        ctx.moveTo(bx, h);
        ctx.quadraticCurveTo(bx + lean * 0.45, h - bh * 0.55, bx + lean, h - bh);
        ctx.stroke();
      }
    },
    1,
    1
  );

  // 4. Stark 1950s brutalist poured-concrete bunker wall with vertical damp leaks & base grime
  const concreteWall = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(404);
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#444845');
      grad.addColorStop(0.55, '#545852');
      grad.addColorStop(0.85, '#3b3e39');
      grad.addColorStop(1, '#20221f');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Poured formwork panel seams
      ctx.fillStyle = 'rgba(18, 20, 18, 0.45)';
      ctx.fillRect(0, 62, w, 2);
      ctx.fillRect(63, 0, 1, h);

      // Gritty grain
      for (let i = 0; i < 3600; i++) {
        const x = (rnd() * w) | 0;
        const y = (rnd() * h) | 0;
        const d = rnd() > 0.5 ? 'rgba(255,255,245,0.06)' : 'rgba(10,12,10,0.12)';
        ctx.fillStyle = d;
        ctx.fillRect(x, y, 2, 2);
      }
      // Damp vertical water leaks from ceiling
      for (let i = 0; i < 12; i++) {
        const x = (rnd() * w) | 0;
        const len = 24 + rnd() * 75;
        ctx.fillStyle = 'rgba(24, 22, 16, 0.28)';
        ctx.fillRect(x, 0, 2 + ((rnd() * 3) | 0), len);
      }
    },
    1,
    1,
    true,
    true
  );

  // 5. Concrete corridor floor tiles (scuffed, dark damp seams)
  const concreteFloor = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(505);
      ctx.fillStyle = '#383a36';
      ctx.fillRect(0, 0, w, h);
      const step = 32;
      for (let ty = 0; ty < h; ty += step) {
        for (let tx = 0; tx < w; tx += step) {
          const shade = 48 + ((rnd() * 14) | 0);
          ctx.fillStyle = `rgb(${shade},${shade + 1},${shade - 2})`;
          ctx.fillRect(tx + 1, ty + 1, step - 2, step - 2);
        }
      }
      for (let i = 0; i < 2400; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(220,218,204,0.05)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 2);
      }
    },
    2,
    14,
    true,
    true
  );

  // 6. Concrete ceiling
  const concreteCeiling = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(606);
      ctx.fillStyle = '#2d302e';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(180,185,180,0.06)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 2);
      }
    },
    2,
    14,
    true,
    true
  );

  // 7. Heavy institutional painted steel bunker door (flush, weathered, zero goofy cartoons)
  const steelDoor = makeCanvasTex(
    64,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(707);
      ctx.fillStyle = '#3d4342';
      ctx.fillRect(0, 0, w, h);
      // Recessed institutional panels
      ctx.strokeStyle = '#252928';
      ctx.lineWidth = 2;
      ctx.strokeRect(7, 10, w - 14, 46);
      ctx.strokeRect(7, 64, w - 14, 54);
      // Rust along bottom kickplate & edges
      for (let i = 0; i < 1400; i++) {
        const x = (rnd() * w) | 0;
        const y = (rnd() * h) | 0;
        if (y > 95 && rnd() > 0.45) {
          ctx.fillStyle = 'rgba(92, 42, 20, 0.35)';
        } else {
          ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(200,210,205,0.06)';
        }
        ctx.fillRect(x, y, 2, 2);
      }
    },
    1,
    1
  );

  // 8. Canon brown melted-plastic Unclean residue (viscous, glossy, dark amber-brown streaks)
  const meltedBrown = makeCanvasTex(
    128,
    128,
    (ctx, w, h) => {
      const rnd = mulberry32(808);
      ctx.fillStyle = '#261308';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 180; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const r = 6 + rnd() * 20;
        const g = ctx.createRadialGradient(x, y, 1, x, y, r);
        g.addColorStop(0, rnd() > 0.35 ? 'rgba(84, 42, 14, 0.55)' : 'rgba(18, 8, 3, 0.72)');
        g.addColorStop(1, 'rgba(30, 14, 5, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      // Vertical melted drips
      for (let i = 0; i < 55; i++) {
        const x = (rnd() * w) | 0;
        const y0 = (rnd() * h * 0.5) | 0;
        const len = 25 + ((rnd() * 85) | 0);
        ctx.fillStyle = rnd() > 0.4 ? 'rgba(105, 56, 18, 0.42)' : 'rgba(16, 7, 2, 0.55)';
        ctx.fillRect(x, y0, 2 + ((rnd() * 4) | 0), len);
      }
    },
    2,
    2,
    false // smooth glossy liquid look!
  );

  const woodCrate = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(909);
      ctx.fillStyle = '#4e3b27';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2c1f13';
      for (let y = 0; y < h; y += 16) ctx.fillRect(0, y, w, 2);
      for (let i = 0; i < 700; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(210,185,140,0.08)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 5, 1);
      }
    },
    1,
    1
  );

  // Canon "Cereal" box (squiggly unreadable language on video feed!)
  const cerealBox = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#8b7e5c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#5a2b22';
      ctx.fillRect(4, 4, w - 8, 18);
      // Squiggly unreadable glyph lines
      ctx.strokeStyle = '#e2d8bd';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 13);
      for (let x = 14; x < w - 10; x += 5) {
        ctx.lineTo(x, 10 + ((x * 7) % 7));
      }
      ctx.stroke();
      ctx.fillStyle = '#3b372b';
      ctx.fillRect(14, 30, 36, 22);
    },
    1,
    1
  );

  const blanket = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(1111);
      ctx.fillStyle = '#49473c';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 1200; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(0,0,0,0.14)' : 'rgba(210,205,190,0.08)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 2);
      }
    },
    2,
    2
  );

  // 9. Mottled cadaverous pale/bruised skin for Room R2's palm-up hand
  const paleSkin = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(1313);
      ctx.fillStyle = '#9e978f';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        const x = rnd() * w;
        const y = rnd() * h;
        const r = 4 + rnd() * 14;
        const g = ctx.createRadialGradient(x, y, 1, x, y, r);
        g.addColorStop(0, rnd() > 0.45 ? 'rgba(84, 78, 96, 0.35)' : 'rgba(62, 34, 22, 0.28)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = rnd() > 0.5 ? 'rgba(30,26,28,0.12)' : 'rgba(215,210,202,0.09)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 2);
      }
    },
    1,
    1
  );

  // 10. Aged yellowed newspaper clipping (power-of-two 64x64 for WebGL 1 potato GPU compatibility)
  const clippingPaper = makeCanvasTex(
    64,
    64,
    (ctx, w, h) => {
      const rnd = mulberry32(1414);
      ctx.fillStyle = '#c9be9e';
      ctx.fillRect(0, 0, w, h);
      // Headline block
      ctx.fillStyle = '#25211a';
      ctx.fillRect(6, 6, w - 12, 5);
      ctx.fillRect(6, 13, w - 20, 3);
      // Unreadable column squiggles
      ctx.fillStyle = 'rgba(38, 34, 26, 0.72)';
      for (let y = 21; y < h - 6; y += 5) {
        ctx.fillRect(6, y, 22 - ((rnd() * 6) | 0), 2);
        ctx.fillRect(34, y, 24 - ((rnd() * 6) | 0), 2);
      }
      // Age foxing & dirt smudges
      for (let i = 0; i < 280; i++) {
        ctx.fillStyle = rnd() > 0.6 ? 'rgba(72, 52, 28, 0.22)' : 'rgba(0,0,0,0.08)';
        ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, 2, 2);
      }
    },
    1,
    1
  );

  cachedBlueTextures = {
    plainsGround,
    barrenDirt,
    grassBlade,
    concreteWall,
    concreteFloor,
    concreteCeiling,
    steelDoor,
    meltedBrown,
    woodCrate,
    cerealBox,
    blanket,
    paleSkin,
    clippingPaper,
  };
  return cachedBlueTextures;
}
