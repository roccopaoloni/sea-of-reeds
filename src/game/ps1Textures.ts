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
  meltedBrownBump: THREE.CanvasTexture;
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

  // 8. Canon thick viscous brown goo / melted Unclean sludge (seamless heightfield -> rich albedo + matching bump map!)
  const sludgeRes = 256;
  const sludgeH = new Float32Array(sludgeRes * sludgeRes);
  {
    const rnd = mulberry32(808);
    const TAU = Math.PI * 2;
    // Generate wrapped thick vertical viscous drip lobes & bulbous globs
    const drips: Array<{ u: number; v0: number; len: number; width: number; amp: number; sway: number; phase: number }> = [];
    for (let i = 0; i < 34; i++) {
      drips.push({
        u: rnd(),
        v0: rnd(),
        len: 0.24 + rnd() * 0.52,
        width: 0.022 + rnd() * 0.036,
        amp: 0.28 + rnd() * 0.34,
        sway: (rnd() - 0.5) * 0.022,
        phase: rnd() * TAU,
      });
    }
    const globs: Array<{ u: number; v: number; ru: number; rv: number; amp: number }> = [];
    for (let i = 0; i < 48; i++) {
      const r = 0.024 + rnd() * 0.055;
      globs.push({
        u: rnd(),
        v: rnd(),
        ru: r * (0.8 + rnd() * 0.5),
        rv: r * (1.0 + rnd() * 0.8),
        amp: 0.16 + rnd() * 0.24,
      });
    }

    const wrapDelta = (d: number) => {
      let x = d - Math.floor(d + 0.5);
      if (x > 0.5) x -= 1;
      if (x < -0.5) x += 1;
      return x;
    };

    for (let py = 0; py < sludgeRes; py++) {
      const v = py / sludgeRes;
      for (let px = 0; px < sludgeRes; px++) {
        const u = px / sludgeRes;
        // Heavy gravity-sagging thick curtains / folds
        const foldWarp = 0.24 * Math.sin(u * TAU * 2 + 0.4) + 0.14 * Math.cos(u * TAU * 5 - 1.1) + 0.07 * Math.sin(u * TAU * 9);
        const sagWave = Math.sin((v + foldWarp) * TAU * 3);
        const sagWave2 = Math.sin((v * 2 - foldWarp * 1.3) * TAU * 2 + Math.cos(u * TAU * 3));
        let h = 0.36 + 0.22 * Math.pow(0.5 + 0.5 * sagWave, 0.72) + 0.11 * (0.5 + 0.5 * sagWave2);

        // Micro ripples across the thick surface
        h += 0.045 * Math.sin(u * TAU * 11 + v * TAU * 4 + Math.sin(v * TAU * 7) * 1.4);

        // Thick meandering vertical goo streams with swollen teardrop bulbs at their lower tips
        for (let i = 0; i < drips.length; i++) {
          const d = drips[i];
          const dv = (v - d.v0 + 1) % 1;
          if (dv > d.len) continue;
          const t = dv / d.len; // 0 at top -> 1 at heavy dripping tip
          const centerU = d.u + Math.sin(t * Math.PI * 2 + d.phase) * d.sway;
          const du = wrapDelta(u - centerU);
          // Slight pinch in middle, bulbous swell near the bottom tip (t ~ 0.82)
          const tipSwell = 1.0 + 0.48 * Math.exp(-Math.pow((t - 0.84) / 0.16, 2));
          const halfW = d.width * tipSwell * (t < 0.12 ? t / 0.12 : 1.0) * (t > 0.92 ? (1.0 - t) / 0.08 : 1.0);
          if (halfW <= 0.001) continue;
          const xn = du / halfW;
          if (xn * xn < 1.0) {
            const dome = Math.sqrt(1.0 - xn * xn);
            const tipBoost = 1.0 + 0.38 * Math.exp(-Math.pow((t - 0.84) / 0.18, 2));
            h += dome * d.amp * tipBoost;
          }
        }

        // Clumpy viscous blisters & trapped lumps
        for (let i = 0; i < globs.length; i++) {
          const g = globs[i];
          const du = wrapDelta(u - g.u) / g.ru;
          const dv = wrapDelta(v - g.v) / g.rv;
          const r2 = du * du + dv * dv;
          if (r2 < 1.0) {
            const s = 1.0 - r2;
            h += s * s * g.amp;
          }
        }

        sludgeH[py * sludgeRes + px] = h;
      }
    }

    // Normalize heightfield to [0, 1]
    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < sludgeH.length; i++) {
      if (sludgeH[i] < minH) minH = sludgeH[i];
      if (sludgeH[i] > maxH) maxH = sludgeH[i];
    }
    const invSpan = 1 / Math.max(0.001, maxH - minH);
    for (let i = 0; i < sludgeH.length; i++) {
      sludgeH[i] = Math.min(1, Math.max(0, (sludgeH[i] - minH) * invSpan));
    }
  }

  const meltedBrown = makeCanvasTex(
    sludgeRes,
    sludgeRes,
    (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const sample = (x: number, y: number) => sludgeH[((y + h) % h) * w + ((x + w) % w)];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const hv = sample(x, y);
          // Slope for baked gravity-lit volume + glossy oily highlight streaks on upper rounded lips
          const gx = (sample(x + 1, y) - sample(x - 1, y)) * 6.5;
          const gy = (sample(x, y + 1) - sample(x, y - 1)) * 6.5;
          const invLen = 1 / Math.sqrt(gx * gx + gy * gy + 1.0);
          const nx = -gx * invLen;
          const ny = -gy * invLen;
          const nz = invLen;

          // Top-front directional shading + strong glossy rim glint on thick rounded edges
          const diff = Math.max(0, nx * 0.25 + ny * -0.58 + nz * 0.77);
          const spec = Math.pow(Math.max(0, nx * 0.18 + ny * -0.45 + nz * 0.87), 16.0);
          const cavity = 0.28 + 0.72 * Math.pow(hv, 0.78);

          // Rich dark viscous sludge palette: near-black wet crevices -> thick earthy chocolate-amber bulges
          const rBase = 26 + hv * 74;
          const gBase = 13 + hv * 40;
          const bBase = 6 + hv * 16;

          const shade = cavity * (0.48 + 0.78 * diff);
          const r = Math.min(255, Math.max(0, Math.round(rBase * shade + spec * 135)));
          const g = Math.min(255, Math.max(0, Math.round(gBase * shade + spec * 96)));
          const b = Math.min(255, Math.max(0, Math.round(bBase * shade + spec * 56)));

          const idx = (y * w + x) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    2,
    2,
    false,
    true
  );

  const meltedBrownBump = makeCanvasTex(
    sludgeRes,
    sludgeRes,
    (ctx, w, h) => {
      const img = ctx.createImageData(w, h);
      const data = img.data;
      for (let i = 0; i < w * h; i++) {
        const v = Math.min(255, Math.max(0, Math.round(sludgeH[i] * 255)));
        data[i * 4] = v;
        data[i * 4 + 1] = v;
        data[i * 4 + 2] = v;
        data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    },
    2,
    2,
    false,
    true
  );
  meltedBrownBump.colorSpace = THREE.NoColorSpace;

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
    meltedBrownBump,
    woodCrate,
    cerealBox,
    blanket,
    paleSkin,
    clippingPaper,
  };
  return cachedBlueTextures;
}
