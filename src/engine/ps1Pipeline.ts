import * as THREE from 'three';
import { budgetLights } from './lightBudget';
import { GameSettings } from './settings';

/**
 * 1974 Recovered Tape / Analog Horror + PS1 Post-Processing Pipeline:
 * - Low-res PS1 render target with nearest-neighbor crispness & 5-bit Bayer dithering
 * - Subtle Vidicon/CRT barrel curvature & phosphor halation bloom
 * - NTSC horizontal chroma bleed & dynamic radial chromatic aberration
 * - Authentic VHS bottom head-switching jitter & horror-reactive tracking tear bars
 * - Low-light shadow-weighted magnetic tape grain & subtle analog exposure flicker
 * - Heartbeat-pulsing tunnel vignette, horror desaturation, and muzzle/glitch flashes
 */
export class PS1Pipeline {
  public readonly renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget;
  private postScene: THREE.Scene;
  private postCam: THREE.OrthographicCamera;
  private postMat: THREE.ShaderMaterial;
  private width = window.innerWidth;
  private height = window.innerHeight;
  private settings: GameSettings;

  constructor(container: HTMLElement, settings: GameSettings) {
    this.settings = settings;
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(this.width, this.height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.rt = this.createRT(settings.ps1Enabled ? settings.resolutionHeight : 0);

    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.rt.texture },
        uRes: { value: new THREE.Vector2(this.rt.width, this.rt.height) },
        uTime: { value: 0 },
        uDither: { value: settings.ps1Enabled ? 1.0 : 0.0 },
        uScanlines: { value: settings.scanlines ? 1.0 : 0.0 },
        uVignette: { value: settings.vignette ? 1.0 : 0.0 },
        uAnalog: { value: settings.analogEffects ? 1.0 : 0.0 },
        uDread: { value: 0.0 },
        uGlitch: { value: 0.0 },
        uFlash: { value: 0.0 },
        uBlueGrade: { value: 0.0 },
        uGreenGrade: { value: 0.0 },
        uVioletGrade: { value: 0.0 },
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
        uniform vec2 uRes;
        uniform float uTime;
        uniform float uDither;
        uniform float uScanlines;
        uniform float uVignette;
        uniform float uAnalog;
        uniform float uDread;
        uniform float uGlitch;
        uniform float uFlash;
        uniform float uBlueGrade;
        uniform float uGreenGrade;
        uniform float uVioletGrade;
        uniform float uFade;
        uniform float uExposure;
        varying vec2 vUv;

        float bayer4(vec2 p) {
          int x = int(mod(p.x, 4.0));
          int y = int(mod(p.y, 4.0));
          int i = y * 4 + x;
          if (i == 0) return 0.0/16.0;  if (i == 1) return 8.0/16.0;  if (i == 2) return 2.0/16.0;  if (i == 3) return 10.0/16.0;
          if (i == 4) return 12.0/16.0; if (i == 5) return 4.0/16.0;  if (i == 6) return 14.0/16.0; if (i == 7) return 6.0/16.0;
          if (i == 8) return 3.0/16.0;  if (i == 9) return 11.0/16.0; if (i == 10) return 1.0/16.0; if (i == 11) return 9.0/16.0;
          if (i == 12) return 15.0/16.0;if (i == 13) return 7.0/16.0;  if (i == 14) return 13.0/16.0;return 5.0/16.0;
        }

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
          float r2 = dot(cc, cc);
          return uv + cc * r2 * amt;
        }

        void main() {
          float analog = uAnalog;
          float dread = clamp(uDread, 0.0, 1.0);
          float glitch = clamp(uGlitch, 0.0, 1.0);

          // 1. Subtle 1970s Vidicon/CRT barrel lens warp
          vec2 uv = barrelDistort(vUv, analog * (0.042 + dread * 0.035 + glitch * 0.06));

          // Soft dark CRT tube mask outside curved border
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
            gl_FragColor = vec4(0.01, 0.012, 0.014, 1.0);
            return;
          }

          // 2. Authentic VHS head-switching jitter at very bottom edge + horror tracking tears
          float lineY = floor(uv.y * uRes.y);
          float tTick = floor(uTime * 24.0);
          if (analog > 0.5) {
            // Bottom 2.5% VHS head-switching crease
            float headZone = smoothstep(0.028, 0.0, uv.y);
            if (headZone > 0.001) {
              float headTear = (hash12(vec2(lineY, tTick)) - 0.5) * 0.024 * headZone;
              uv.x += headTear;
            }

            // Occasional subtle rolling tracking band (intensifies sharply with dread & glitch!)
            float bandPos = fract(uTime * 0.19 + hash11(floor(uTime * 0.4)) * 0.3);
            float bandDist = abs(uv.y - bandPos);
            float bandMask = smoothstep(0.055 + glitch * 0.12, 0.0, bandDist);
            float bandPower = (0.0012 + dread * 0.005 + glitch * 0.042) * bandMask;
            uv.x += sin(uv.y * 180.0 + uTime * 35.0) * bandPower;

            // High-intensity horizontal signal tear slices during spikes (screech, R2 scare, wire twang)
            if (glitch > 0.02) {
              float sliceHash = hash12(vec2(floor(uv.y * 44.0), floor(uTime * 32.0)));
              if (sliceHash > 1.0 - glitch * 0.52) {
                float shift = (hash12(vec2(sliceHash * 99.0, tTick)) - 0.5) * 0.11 * glitch;
                uv.x += shift;
              }
              // Vertical micro-jitter
              uv.y += (hash11(tTick * 1.7) - 0.5) * 0.009 * glitch;
            }
          }
          uv = clamp(uv, 0.001, 0.999);

          // 3. Analog NTSC chromatic aberration + subtle edge fringing
          vec2 fromCenter = uv - 0.5;
          float edgeDist = length(fromCenter);
          float caAmt = analog * (0.0005 + edgeDist * 0.0016 + dread * 0.0012 + glitch * 0.014);
          vec2 caVec = vec2(caAmt, caAmt * 0.22 * sign(fromCenter.y));

          vec3 lin = vec3(0.0);
          lin.r = texture2D(tDiffuse, clamp(uv + caVec, 0.001, 0.999)).r;
          vec4 mid = texture2D(tDiffuse, uv);
          lin.g = mid.g;
          // Watchers write alpha 0: they were filmed on other stock, so no grade touches them
          float otherFilm = 1.0 - clamp(mid.a, 0.0, 1.0);

          lin.b = texture2D(tDiffuse, clamp(uv - caVec, 0.001, 0.999)).b;

          if (otherFilm > 0.5) lin = vec3(mid.g);

          // Subtle horizontal NTSC chroma smear / ghosting
          if (analog > 0.5) {
            vec3 ghost = texture2D(tDiffuse, clamp(uv - vec2(0.0055 + glitch * 0.012, 0.0), 0.001, 0.999)).rgb;
            lin = mix(lin, max(lin, ghost * 0.92), 0.16 + glitch * 0.22);
          }

          // 4. Soft phosphor halation / highlight bloom (makes fluorescents, lantern & rift glow eerily)
          vec2 texel = 1.0 / max(uRes, vec2(120.0));
          vec3 b1 = texture2D(tDiffuse, clamp(uv + vec2(texel.x * 2.0, 0.0), 0.001, 0.999)).rgb;
          vec3 b2 = texture2D(tDiffuse, clamp(uv - vec2(texel.x * 2.0, 0.0), 0.001, 0.999)).rgb;
          vec3 b3 = texture2D(tDiffuse, clamp(uv + vec2(0.0, texel.y * 2.0), 0.001, 0.999)).rgb;
          vec3 b4 = texture2D(tDiffuse, clamp(uv - vec2(0.0, texel.y * 2.0), 0.001, 0.999)).rgb;
          vec3 avgBloom = (b1 + b2 + b3 + b4) * 0.25;
          float bloomLuma = dot(avgBloom, vec3(0.299, 0.587, 0.114));
          vec3 halation = avgBloom * smoothstep(0.52, 1.35, bloomLuma) * (0.28 + dread * 0.16);
          lin += halation;

          // Subtle analog exposure micro-flicker + muzzle/anomaly flash
          float flicker = 1.0 + analog * (sin(uTime * 17.3) * 0.012 + (hash11(floor(uTime * 15.0)) - 0.5) * (0.018 + dread * 0.045));
          lin = lin * uExposure * flicker + vec3(uFlash * 0.95, uFlash * 0.86, uFlash * 0.72);

          // ACES filmic tone map -> sRGB
          vec3 srgb = pow(acesFilm(lin), vec3(1.0 / 2.2));

          // 5. Clean analog film black point & eerie blue-tape color cast (NO shadow-crushing S-curve!)
          srgb = clamp((srgb - 0.01) * 1.02, 0.0, 1.0);
          float luma = dot(srgb, vec3(0.299, 0.587, 0.114));

          // Subtle shadow cool-slate magnetic tape look + canon Blue cerulean / Green verdant / Violet dusk tinge
          vec3 coldShadow = mix(vec3(0.95, 0.99, 1.04), vec3(0.82, 0.96, 1.18), uBlueGrade);
          coldShadow = mix(coldShadow, vec3(0.84, 1.12, 0.88), uGreenGrade);
          coldShadow = mix(coldShadow, vec3(1.04, 0.86, 1.18), uVioletGrade);
          srgb *= mix(coldShadow, vec3(1.01, 1.01, 1.0), smoothstep(0.14, 0.82, luma));
          if (uGreenGrade > 0.005) {
            // Canon Green Test: deeper greens + subtle green tinge while preserving normal object colors underneath!
            float greenDominance = clamp((srgb.g - max(srgb.r, srgb.b)) * 2.4, 0.0, 1.0);
            vec3 deeperGreen = vec3(srgb.r * 0.95, min(1.0, srgb.g * (1.05 + greenDominance * 0.14) + 0.008), srgb.b * 0.94);
            srgb = mix(srgb, deeperGreen, uGreenGrade * 0.58);
          }
          if (uVioletGrade > 0.005) {
            // Canon Violet Test: bruised dusk violet cast over gray silent concrete while preserving amber/brown & CRT hues!
            vec3 violetTint = vec3(min(1.0, srgb.r * 1.03 + 0.012), srgb.g * 0.93, min(1.0, srgb.b * 1.10 + 0.018));
            srgb = mix(srgb, violetTint, uVioletGrade * 0.54);
          }

          srgb = mix(srgb, vec3(luma) * vec3(1.02, 1.0, 0.95), step(0.5, otherFilm));

          // Dread desaturation + cold sickly contrast shift
          if (dread > 0.005 || glitch > 0.005) {
            float amt = clamp(dread * 0.34 + glitch * 0.42, 0.0, 0.78);
            vec3 coldGray = vec3(luma * 0.88, luma * 0.95, luma * 1.04);
            srgb = mix(srgb, coldGray, amt);
          }

          // 6. Shadow-weighted analog tape snow grain (fine low-light ISO noise)
          vec2 px = floor(uv * uRes);
          if (analog > 0.5) {
            float n1 = hash12(px + vec2(fract(uTime * 37.3) * 197.0, fract(uTime * 19.7) * 131.0)) - 0.5;
            float darkWeight = mix(0.85, 0.28, smoothstep(0.06, 0.75, luma));
            float grainAmp = (0.042 * darkWeight) + dread * 0.026 + glitch * 0.18;
            srgb = clamp(srgb + n1 * grainAmp, 0.0, 1.0);

            // Subtle white horizontal VHS dropout flecks ONLY during strong glitch spikes
            if (glitch > 0.22) {
              float drop = hash12(vec2(floor(uv.x * 16.0), lineY + tTick * 7.0));
              if (drop > 0.995 - glitch * 0.02) {
                srgb = mix(srgb, vec3(0.86, 0.90, 0.94), 0.65 * glitch);
              }
            }
          }

          // 7. PS1 5-bit Bayer ordered dithering
          vec3 col = srgb;
          if (uDither > 0.5) {
            float d = (bayer4(px) - 0.5) / 28.0;
            col = clamp(col + d, 0.0, 1.0);
            col = floor(col * 31.0 + 0.5) / 31.0;
          }

          // 8. Scanlines (crisp phosphor lines)
          if (uScanlines > 0.5) {
            float scan = 0.91 + 0.09 * mod(px.y, 2.0);
            col *= scan;
          }

          // 9. Dynamic Vignette + Heartbeat Dread Tunnel Vision
          if (uVignette > 0.5 || dread > 0.01) {
            vec2 v = vUv * 2.0 - 1.0;
            float r2 = dot(v, v);
            float hbPulse = pow(max(0.0, sin(uTime * (4.2 + dread * 3.8))), 6.0) * dread;
            float baseVig = uVignette > 0.5 ? 0.30 : 0.0;
            float dreadVig = dread * 0.26 + hbPulse * 0.18 + glitch * 0.18;
            float vig = clamp(1.0 - (baseVig + dreadVig) * r2, 0.16, 1.0);
            col *= vig;
          }

          col *= (1.0 - clamp(uFade, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.postMat));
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
      type: THREE.HalfFloatType,
    });
  }

  public applySettings(settings: GameSettings): void {
    const resChanged =
      this.settings.resolutionHeight !== settings.resolutionHeight ||
      this.settings.ps1Enabled !== settings.ps1Enabled;
    this.settings = settings;
    this.postMat.uniforms.uDither.value = settings.ps1Enabled ? 1.0 : 0.0;
    this.postMat.uniforms.uScanlines.value = settings.scanlines ? 1.0 : 0.0;
    this.postMat.uniforms.uVignette.value = settings.vignette ? 1.0 : 0.0;
    this.postMat.uniforms.uAnalog.value = settings.analogEffects ? 1.0 : 0.0;
    if (resChanged) {
      this.rebuildRT();
    }
  }

  private rebuildRT(): void {
    const h = this.settings.ps1Enabled ? this.settings.resolutionHeight : 0;
    this.rt.dispose();
    this.rt = this.createRT(h);
    this.postMat.uniforms.tDiffuse.value = this.rt.texture;
    this.postMat.uniforms.uRes.value.set(this.rt.width, this.rt.height);
  }

  public resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.rebuildRT();
  }

  public setHorrorState(dread: number, glitch: number, flash = 0, blueGrade = 0, greenGrade = 0, violetGrade = 0): void {
    this.postMat.uniforms.uDread.value = THREE.MathUtils.clamp(dread, 0, 1);
    this.postMat.uniforms.uGlitch.value = THREE.MathUtils.clamp(glitch, 0, 1);
    this.postMat.uniforms.uFlash.value = THREE.MathUtils.clamp(flash, 0, 1);
    this.postMat.uniforms.uBlueGrade.value = THREE.MathUtils.clamp(blueGrade, 0, 1);
    this.postMat.uniforms.uGreenGrade.value = THREE.MathUtils.clamp(greenGrade, 0, 1);
    this.postMat.uniforms.uVioletGrade.value = THREE.MathUtils.clamp(violetGrade, 0, 1);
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

  /** Compile everything in `scene` before anybody has to look at it. Does not block. */
  public async warm(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    scene.updateMatrixWorld(true);
    budgetLights(scene, camera);
    const was = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.rt);
    const ready = this.renderer.compileAsync(scene, camera);
    this.renderer.setRenderTarget(was);
    await ready;
  }

  public dispose(): void {
    this.rt.dispose();
    this.postMat.dispose();
    this.renderer.dispose();
  }
}
