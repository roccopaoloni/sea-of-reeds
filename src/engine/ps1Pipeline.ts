import * as THREE from 'three';
import { budgetLights, setLightBudgetPotato, setLightBudgetShadows } from './lightBudget';
import { ps1RuntimeConfig } from './ps1Materials';
import { GameSettings } from './settings';

/**
 * 1974 Recovered Tape / Analog Horror + PS1 Post-Processing Pipeline (Potato-PC Optimized):
 * - Low-res PS1 render target with nearest-neighbor crispness & unbiased 4x4 Bayer dithering
 * - PixelRatio=1 in PS1/Potato mode (4x-8x faster fragment shading on HiDPI laptops & integrated GPUs)
 * - Uses HalfFloatType whenever supported (even in Potato Mode at 240p = <1MB VRAM) to avoid 8-bit shadow banding!
 * - Fast 1-tap Potato Mode post shader (no multi-tap bloom/ghost/CA) for rock-solid 60fps on potato GPUs
 * - Aspect-corrected barrel distortion & vignette, moire-free scanlines, fade-safe bezel, full 5-world SCP-093 grade
 */

function createBayer4Texture(): THREE.DataTexture {
  // Unbiased 4x4 Bayer ordered dithering matrix: (m[i] + 0.5) / 16 has exact mean 0.5
  const m = [
    0, 8, 2, 10,
    12, 4, 14, 6,
    3, 11, 1, 9,
    15, 7, 13, 5,
  ];
  const data = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) {
    const v = Math.round(((m[i] + 0.5) / 16) * 255);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export class PS1Pipeline {
  public readonly renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private postScene: THREE.Scene;
  private postCam: THREE.OrthographicCamera;
  private postMat: THREE.ShaderMaterial;
  private postGeo: THREE.PlaneGeometry;
  private bayerTex: THREE.DataTexture;
  private supportsHalfFloat: boolean;
  private width = Math.max(1, window.innerWidth);
  private height = Math.max(1, window.innerHeight);
  private settings: GameSettings;

  constructor(container: HTMLElement, settings: GameSettings) {
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.updatePixelRatio();
    this.renderer.setSize(this.width, this.height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;
    this.renderer.shadowMap.enabled = settings.flashlightShadows && !settings.potatoMode;
    setLightBudgetPotato(settings.potatoMode);
    setLightBudgetShadows(this.renderer.shadowMap.enabled);
    ps1RuntimeConfig.snapEnabled = settings.ps1Enabled;
    ps1RuntimeConfig.potatoMode = settings.potatoMode;
    container.appendChild(this.renderer.domElement);

    const gl = this.renderer.getContext();
    const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.supportsHalfFloat = isWebGL2
      ? !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
      : !!gl.getExtension('EXT_color_buffer_half_float');

    this.rt = this.createRT(this.effectiveHeight());
    this.bayerTex = createBayer4Texture();

    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uBayer: { value: this.bayerTex },
        uRes: { value: new THREE.Vector2(this.rt.width, this.rt.height) },
        uAspect: { value: this.width / Math.max(1, this.height) },
        uTime: { value: 0 },
        uDither: { value: settings.ps1Enabled ? 1.0 : 0.0 },
        uScanlines: { value: settings.scanlines ? 1.0 : 0.0 },
        uVignette: { value: settings.vignette ? 1.0 : 0.0 },
        uAnalog: { value: settings.analogEffects ? 1.0 : 0.0 },
        uPotato: { value: settings.potatoMode ? 1.0 : 0.0 },
        uDread: { value: 0.0 },
        uGlitch: { value: 0.0 },
        uFlash: { value: 0.0 },
        uBlueGrade: { value: 0.0 },
        uGreenGrade: { value: 0.0 },
        uVioletGrade: { value: 0.0 },
        uYellowGrade: { value: 0.0 },
        uRedGrade: { value: 0.0 },
        uIchor: { value: 0.0 },
        uFade: { value: 0.0 },
        uExposure: { value: 1.3 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D uBayer;
        uniform vec2 uRes;
        uniform float uAspect;
        uniform float uTime;
        uniform float uDither;
        uniform float uScanlines;
        uniform float uVignette;
        uniform float uAnalog;
        uniform float uPotato;
        uniform float uDread;
        uniform float uGlitch;
        uniform float uFlash;
        uniform float uBlueGrade;
        uniform float uGreenGrade;
        uniform float uVioletGrade;
        uniform float uYellowGrade;
        uniform float uRedGrade;
        uniform float uIchor;
        uniform float uFade;
        uniform float uExposure;
        varying vec2 vUv;

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float hash11(float p) {
          p = fract(p * 0.1031);
          p *= p + 33.33;
          p *= p + p;
          return fract(p);
        }

        vec3 acesFilm(vec3 x) {
          const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        vec2 barrelDistort(vec2 uv, float amt) {
          vec2 cc = uv - 0.5;
          // Aspect-balanced radial warp so CRT corners curve evenly on 16:9 and ultrawide
          vec2 ca = vec2(cc.x * min(uAspect / 1.333, 1.35), cc.y);
          float r2 = dot(ca, ca);
          return uv + cc * r2 * amt;
        }

        void main() {
          float fadeMul = 1.0 - clamp(uFade, 0.0, 1.0);
          if (fadeMul <= 0.001) {
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }

          float analog = uAnalog;
          float dread = clamp(uDread, 0.0, 1.0);
          float glitch = clamp(uGlitch, 0.0, 1.0);

          // 1. Subtle 1974 Vidicon/CRT barrel lens warp (skipped in Potato Mode for crisp 1:1 pixels)
          vec2 uv = vUv;
          if (uPotato < 0.5 && analog > 0.5) {
            uv = barrelDistort(vUv, 0.034 + dread * 0.028 + glitch * 0.058);
            if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
              gl_FragColor = vec4(vec3(0.007, 0.009, 0.011) * fadeMul, 1.0);
              return;
            }
          }

          // 2. VHS head-switching jitter at bottom edge + dread-reactive tracking & field tears
          float lineY = floor(uv.y * uRes.y);
          float tTick = floor(uTime * 24.0);
          if (analog > 0.5) {
            float headZone = smoothstep(0.024, 0.0, uv.y);
            if (headZone > 0.001) {
              uv.x += (hash12(vec2(lineY, tTick)) - 0.5) * 0.020 * headZone;
            }
            if (dread > 0.05 || glitch > 0.02) {
              float bandPos = fract(uTime * 0.17 + hash11(floor(uTime * 0.35)) * 0.3);
              float bandMask = smoothstep(0.045 + glitch * 0.11, 0.0, abs(uv.y - bandPos));
              float bandPower = (0.0008 + dread * 0.0045 + glitch * 0.042) * bandMask;
              uv.x += sin(uv.y * 170.0 + uTime * 32.0) * bandPower;
            }
            if (glitch > 0.025) {
              float fieldShift = (mod(lineY, 2.0) - 0.5) * 0.016 * glitch;
              uv.x += fieldShift;
              float sliceHash = hash12(vec2(floor(uv.y * 42.0), floor(uTime * 30.0)));
              if (sliceHash > 1.0 - glitch * 0.50) {
                uv.x += (hash12(vec2(sliceHash * 99.0, tTick)) - 0.5) * 0.105 * glitch;
              }
              uv.y += (hash11(tTick * 1.7) - 0.5) * 0.008 * glitch;
            }
          }
          uv = clamp(uv, 0.001, 0.999);

          // 3. Sampling & NTSC Chromatic Aberration (Potato Mode = 1 tap!)
          vec4 mid = texture2D(tDiffuse, uv);
          float otherFilm = 1.0 - clamp(mid.a, 0.0, 1.0);
          vec3 lin = mid.rgb;

          if (otherFilm > 0.5) {
            lin = vec3(mid.g);
          } else if (uPotato < 0.5 && analog > 0.5) {
            vec2 fromCenter = uv - 0.5;
            float edgeDist = length(fromCenter);
            float caAmt = 0.0005 + edgeDist * 0.0014 + dread * 0.0014 + glitch * 0.014;
            vec2 caVec = vec2(caAmt, caAmt * 0.22 * sign(fromCenter.y));
            lin.r = texture2D(tDiffuse, clamp(uv + caVec, 0.001, 0.999)).r;
            lin.b = texture2D(tDiffuse, clamp(uv - caVec, 0.001, 0.999)).b;
          }

          // 4. Soft texel-aligned phosphor halation & NTSC ghost (skipped in Potato Mode for speed)
          if (uPotato < 0.5) {
            if (analog > 0.5) {
              vec3 ghost = texture2D(tDiffuse, clamp(uv - vec2(0.0045 + glitch * 0.010, 0.0), 0.001, 0.999)).rgb;
              lin = mix(lin, max(lin, ghost * 0.88), 0.12 + glitch * 0.18);
            }
            // Snap halation samples to texel grid so NearestFilter RT never produces crawling sparkle edges
            vec2 invRes = 1.0 / max(uRes, vec2(120.0));
            vec2 snapped = (floor(uv * uRes) + 0.5) * invRes;
            vec2 off = invRes * 1.5;
            vec3 b1 = texture2D(tDiffuse, clamp(snapped + vec2( off.x,  off.y), 0.001, 0.999)).rgb;
            vec3 b2 = texture2D(tDiffuse, clamp(snapped + vec2(-off.x,  off.y), 0.001, 0.999)).rgb;
            vec3 b3 = texture2D(tDiffuse, clamp(snapped + vec2( off.x, -off.y), 0.001, 0.999)).rgb;
            vec3 b4 = texture2D(tDiffuse, clamp(snapped + vec2(-off.x, -off.y), 0.001, 0.999)).rgb;
            vec3 avgBloom = (b1 + b2 + b3 + b4) * 0.25;
            float bloomLuma = dot(avgBloom, vec3(0.299, 0.587, 0.114));
            lin += avgBloom * smoothstep(0.62, 1.45, bloomLuma) * (0.24 + dread * 0.14);
          }

          // Subtle analog exposure micro-flicker + muzzle/anomaly flash
          float flicker = 1.0 + analog * (sin(uTime * 17.3) * 0.009 + (hash11(floor(uTime * 15.0)) - 0.5) * (0.014 + dread * 0.040));
          lin = lin * uExposure * flicker + vec3(uFlash * 0.95, uFlash * 0.86, uFlash * 0.72);

          // ACES filmic tone map -> sRGB with deep Silent Hill shadow floor
          vec3 srgb = pow(acesFilm(lin), vec3(1.0 / 2.2));
          srgb = clamp(srgb * smoothstep(0.0, 0.08, dot(srgb, vec3(0.299, 0.587, 0.114)) + 0.046), 0.0, 1.0);
          float luma = dot(srgb, vec3(0.299, 0.587, 0.114));

          // 5. Full 5-World SCP-093 Color Grading (Blue / Green / Violet / Yellow / Red)
          vec3 coldShadow = mix(vec3(0.95, 0.99, 1.04), vec3(0.80, 0.96, 1.20), uBlueGrade);
          coldShadow = mix(coldShadow, vec3(0.84, 1.13, 0.88), uGreenGrade);
          coldShadow = mix(coldShadow, vec3(1.05, 0.85, 1.20), uVioletGrade);
          coldShadow = mix(coldShadow, vec3(1.16, 1.01, 0.68), uYellowGrade);
          coldShadow = mix(coldShadow, vec3(1.22, 0.76, 0.72), uRedGrade);
          srgb *= mix(coldShadow, vec3(1.01, 1.01, 1.0), smoothstep(0.14, 0.84, luma));

          if (uGreenGrade > 0.005) {
            float greenDom = clamp((srgb.g - max(srgb.r, srgb.b)) * 2.4, 0.0, 1.0);
            vec3 deeperGreen = vec3(srgb.r * 0.94, min(1.0, srgb.g * (1.06 + greenDom * 0.14) + 0.008), srgb.b * 0.93);
            srgb = mix(srgb, deeperGreen, uGreenGrade * 0.58);
          }
          if (uVioletGrade > 0.005) {
            vec3 violetTint = vec3(min(1.0, srgb.r * 1.04 + 0.012), srgb.g * 0.92, min(1.0, srgb.b * 1.12 + 0.018));
            srgb = mix(srgb, violetTint, uVioletGrade * 0.55);
          }
          if (uYellowGrade > 0.005) {
            vec3 yellowTint = vec3(min(1.0, srgb.r * 1.10 + 0.015), min(1.0, srgb.g * 1.02 + 0.008), srgb.b * 0.76);
            srgb = mix(srgb, yellowTint, uYellowGrade * 0.52);
          }
          if (uRedGrade > 0.005) {
            float blueDom = clamp((srgb.b - srgb.r) * 2.2, 0.0, 1.0);
            vec3 redTint = vec3(min(1.0, srgb.r * 1.14 + 0.016), srgb.g * 0.84, srgb.b * (0.82 + blueDom * 0.36));
            srgb = mix(srgb, redTint, uRedGrade * 0.58);
          }

          // Watchers remain on stark achromatic 1974 B&W film stock
          srgb = mix(srgb, vec3(luma) * vec3(1.02, 1.0, 0.95), step(0.5, otherFilm));

          // Dread desaturation + cold contrast
          if (dread > 0.005 || glitch > 0.005) {
            float amt = clamp(dread * 0.38 + glitch * 0.45, 0.0, 0.82);
            vec3 coldGray = vec3(luma * 0.85, luma * 0.93, luma * 1.05);
            srgb = mix(srgb, coldGray, amt);
          }

          // 6. Shadow-weighted analog tape snow grain
          vec2 px = floor(uv * uRes);
          if (analog > 0.5) {
            float n1 = hash12(px + vec2(fract(uTime * 37.3) * 197.0, fract(uTime * 19.7) * 131.0)) - 0.5;
            float darkWeight = mix(0.88, 0.24, smoothstep(0.05, 0.72, luma));
            float grainAmp = (0.038 * darkWeight) + dread * 0.030 + glitch * 0.19;
            srgb = clamp(srgb + n1 * grainAmp, 0.0, 1.0);

            if (glitch > 0.22) {
              float drop = hash12(vec2(floor(uv.x * 16.0), lineY + tTick * 7.0));
              if (drop > 0.994 - glitch * 0.022) {
                srgb = mix(srgb, vec3(0.88, 0.92, 0.96), 0.68 * glitch);
              }
            }
          }

          // 7. Unbiased PS1 5-bit RGB555 Bayer ordered dithering via 4x4 DataTexture lookup
          vec3 col = srgb;
          if (uDither > 0.5) {
            float bayer = texture2D(uBayer, (px + 0.5) * 0.25).r;
            float d = (bayer - 0.5) / 31.0;
            col = clamp(col + d, 0.0, 1.0);
            col = floor(col * 31.0 + 0.5) / 31.0;
          }

          // 8. Soft, moire-resistant CRT phosphor scanlines (locked to viewport pixel rows to avoid beat bars)
          if (uScanlines > 0.5) {
            float scanWave = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.5707963);
            col *= 0.93 + 0.07 * scanWave;
          }

          // 9. Aspect-corrected Vignette + Heartbeat Dread Tunnel Vision + Tears Ichor Rim
          if (uVignette > 0.5 || dread > 0.01 || uIchor > 0.01) {
            vec2 v = vUv * 2.0 - 1.0;
            v.x *= min(uAspect * 0.62, 1.15);
            float r2 = dot(v, v);
            float hbPulse = pow(max(0.0, sin(uTime * (4.2 + dread * 3.8))), 6.0) * dread;
            float baseVig = uVignette > 0.5 ? 0.28 : 0.0;
            float dreadVig = dread * 0.30 + hbPulse * 0.20 + glitch * 0.18;
            float vig = clamp(1.0 - (baseVig + dreadVig) * r2, 0.10, 1.0);
            col *= vig;
            if (uIchor > 0.01) {
              float rim = smoothstep(0.35, 1.35, r2) * uIchor;
              col = mix(col, vec3(0.22, 0.28, 0.07), rim * 0.72);
            }
          }

          col *= fadeMul;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.postGeo = new THREE.PlaneGeometry(2, 2);
    this.postScene.add(new THREE.Mesh(this.postGeo, this.postMat));
  }

  private effectiveHeight(): number {
    if (this.settings.potatoMode) {
      return this.settings.resolutionHeight > 0 ? Math.min(240, this.settings.resolutionHeight) : 240;
    }
    return this.settings.resolutionHeight;
  }

  private updatePixelRatio(): void {
    const lowRes = this.settings.potatoMode || this.settings.ps1Enabled || this.settings.resolutionHeight > 0;
    this.renderer.setPixelRatio(lowRes ? 1 : Math.min(window.devicePixelRatio, 1.5));
  }

  private createRT(targetHeight: number): THREE.WebGLRenderTarget {
    const aspect = Math.max(0.5, this.width / Math.max(1, this.height));
    const h = targetHeight > 0 ? targetHeight : Math.max(270, Math.round(this.height));
    const w = Math.max(240, Math.round(h * aspect));
    const filter = targetHeight > 0 ? THREE.NearestFilter : THREE.LinearFilter;
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: filter,
      magFilter: filter,
      format: THREE.RGBAFormat,
      // Always use HalfFloatType when GPU supports it (240p RT is <1MB) to prevent catastrophic 8-bit dark banding
      type: this.supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      stencilBuffer: false,
    });
  }

  public applySettings(settings: GameSettings): void {
    const prevH = this.effectiveHeight();
    const prevPotato = this.settings.potatoMode;
    this.settings = settings;
    this.updatePixelRatio();
    this.renderer.shadowMap.enabled = settings.flashlightShadows && !settings.potatoMode;
    setLightBudgetPotato(settings.potatoMode);
    setLightBudgetShadows(this.renderer.shadowMap.enabled);
    ps1RuntimeConfig.snapEnabled = settings.ps1Enabled;
    ps1RuntimeConfig.potatoMode = settings.potatoMode;
    this.postMat.uniforms.uDither.value = settings.ps1Enabled ? 1.0 : 0.0;
    this.postMat.uniforms.uScanlines.value = settings.scanlines ? 1.0 : 0.0;
    this.postMat.uniforms.uVignette.value = settings.vignette ? 1.0 : 0.0;
    this.postMat.uniforms.uAnalog.value = settings.analogEffects ? 1.0 : 0.0;
    this.postMat.uniforms.uPotato.value = settings.potatoMode ? 1.0 : 0.0;
    if (prevH !== this.effectiveHeight() || prevPotato !== settings.potatoMode) {
      this.rebuildRT();
    }
  }

  private rebuildRT(): void {
    this.rt.dispose();
    this.rt = this.createRT(this.effectiveHeight());
    this.postMat.uniforms.tDiffuse.value = this.rt.texture;
    this.postMat.uniforms.uRes.value.set(this.rt.width, this.rt.height);
    this.postMat.uniforms.uAspect.value = this.width / Math.max(1, this.height);
  }

  public resize(width: number, height: number): void {
    if (width < 1 || height < 1) return;
    this.width = width;
    this.height = height;
    this.updatePixelRatio();
    this.renderer.setSize(width, height);
    this.rebuildRT();
  }

  public setHorrorState(
    dread: number,
    glitch: number,
    flash = 0,
    blueGrade = 0,
    greenGrade = 0,
    violetGrade = 0,
    yellowGrade = 0,
    redGrade = 0,
    ichor = 0
  ): void {
    this.postMat.uniforms.uDread.value = THREE.MathUtils.clamp(dread, 0, 1);
    this.postMat.uniforms.uGlitch.value = THREE.MathUtils.clamp(glitch, 0, 1);
    this.postMat.uniforms.uFlash.value = THREE.MathUtils.clamp(flash, 0, 1);
    this.postMat.uniforms.uBlueGrade.value = THREE.MathUtils.clamp(blueGrade, 0, 1);
    this.postMat.uniforms.uGreenGrade.value = THREE.MathUtils.clamp(greenGrade, 0, 1);
    this.postMat.uniforms.uVioletGrade.value = THREE.MathUtils.clamp(violetGrade, 0, 1);
    this.postMat.uniforms.uYellowGrade.value = THREE.MathUtils.clamp(yellowGrade, 0, 1);
    this.postMat.uniforms.uRedGrade.value = THREE.MathUtils.clamp(redGrade, 0, 1);
    this.postMat.uniforms.uIchor.value = THREE.MathUtils.clamp(ichor, 0, 1);
  }

  public setFade(amount: number): void {
    this.postMat.uniforms.uFade.value = THREE.MathUtils.clamp(amount, 0, 1);
  }

  public setExposure(exp: number): void {
    this.postMat.uniforms.uExposure.value = exp;
  }

  public render(scene: THREE.Scene, camera: THREE.Camera, elapsedTime: number): void {
    this.postMat.uniforms.uTime.value = elapsedTime;
    budgetLights(scene, camera);
    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(scene, camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.postScene, this.postCam);
  }

  public async warm(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    scene.updateMatrixWorld(true);
    budgetLights(scene, camera);
    const was = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.rt);
      await this.renderer.compileAsync(scene, camera);
      this.renderer.setRenderTarget(null);
      await this.renderer.compileAsync(this.postScene, this.postCam);
    } finally {
      this.renderer.setRenderTarget(was);
    }
  }

  public dispose(): void {
    this.rt.dispose();
    this.bayerTex.dispose();
    this.postGeo.dispose();
    this.postMat.dispose();
    this.renderer.dispose();
  }
}
