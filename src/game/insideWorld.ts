import * as THREE from 'three';
import { loadGLBModel } from '../engine/assetLoader';
import { LevelHost, LevelWorld, speckle, surface, swatch } from './level';

const RING = 3.65;
const WHISPERS = ['inside_1', 'inside_2', 'inside_3', 'inside_4'];

/**
 * Being absorbed. You are not dead: you are in there with everyone else. Crawl for the light, and brace when
 * it swallows, or lose what you gained.
 */
export class InsideWorld extends LevelWorld {
  public readonly spawnPos = new THREE.Vector3(0, 0, -2);
  private rings: THREE.Object3D[] = [];
  private fallbackGroup = new THREE.Group();
  private length: number;
  private cycle = 1.6;
  private squeezesDone = 0;
  private squeeze = 0;
  private swallowed = false;
  private glow: THREE.PointLight;
  private near: THREE.PointLight;
  private exit: THREE.Mesh;
  private exitMat: THREE.ShaderMaterial;
  private whisper = 1.6;
  private said = 0;
  private done = false;
  private disposed = false;

  constructor(host: LevelHost, _times: number) {
    super(host);
    // Crisp 11m organic crawl (at most 2 visceral squeezes, never a 26s QTE slog!)
    this.length = 11;
    this.space = 'throat';
    this.eyeHeight = 0.62;
    this.speedScale = 0.72;
    this.dread = 0.85;
    this.proximity = 0.72;
    this.label = 'NO SIGNAL';
    this.stamp = 'NO TAPE';
    this.readout = 'TETHER SEVERED';
    this.readoutWarn = true;
    this.scene.background = new THREE.Color(0x0d0303);
    this.scene.fog = new THREE.FogExp2(0x160504, 0.072);
    this.scene.add(new THREE.HemisphereLight(0x942e20, 0x2e0907, 1.15));
    this.near = new THREE.PointLight(0xe85a34, 4.8, 9.5, 1.35);
    this.scene.add(this.near);
    this.glow = new THREE.PointLight(0xff963c, 15, 22, 1.5);
    this.glow.position.set(0, 0.7, -this.length - 1.4);
    this.scene.add(this.glow);
    // Dark-rimmed pulsing organic backlit aperture shader (replaces flat peach circle!)
    this.exitMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSqueeze: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSqueeze;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float ang = atan(p.y, p.x);
          float r = length(p);
          float folds = sin(ang * 7.0 + uTime * 1.4) * 0.06 + sin(ang * 13.0 - uTime * 2.3) * 0.03;
          float pulse = 0.04 * sin(uTime * 3.1) - uSqueeze * 0.14;
          float rr = r + folds - pulse;
          // Bright backlit core -> warm amber halo -> dark wet fleshy sphincter rim
          float core = smoothstep(0.62, 0.12, rr);
          float halo = smoothstep(0.86, 0.36, rr);
          float rimMask = smoothstep(1.0, 0.78, rr);
          vec3 fleshRim = vec3(0.14, 0.025, 0.02) * (0.75 + 0.25 * sin(ang * 11.0 + r * 9.0));
          vec3 amberGlow = vec3(0.95, 0.56, 0.24);
          vec3 coreWhite = vec3(1.0, 0.94, 0.80);
          vec3 col = mix(fleshRim, amberGlow, halo);
          col = mix(col, coreWhite, core);
          float alpha = rimMask;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.exit = new THREE.Mesh(new THREE.CircleGeometry(1.75, 24), this.exitMat);
    this.exit.position.set(0, 0.7, -this.length - 1.8);
    this.scene.add(this.exit);

    // Immediate procedural organic fleshy rib-tunnel so the player NEVER crawls in pitch-black void while GLB loads!
    const fleshMat = surface(
      swatch(64, 64, 91, (c, w, h, r) => {
        speckle('#4b1512', ['#320b09', '#661e18', '#250706'], 1.2)(c, w, h, r);
        c.fillStyle = 'rgba(130,36,26,0.45)';
        for (let y = 0; y < h; y += 8) c.fillRect(0, y, w, 2);
      }),
      { side: THREE.BackSide, roughness: 0.78 }
    );
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x3b0f0c, roughness: 0.65 });
    const n = Math.ceil((this.length + 8) / RING);
    const cylGeo = new THREE.CylinderGeometry(1.08, 1.08, RING + 0.15, 10, 1, true);
    cylGeo.rotateX(Math.PI / 2);
    const ribGeo = new THREE.TorusGeometry(0.96, 0.085, 5, 10);
    for (let i = 0; i < n; i++) {
      const seg = new THREE.Group();
      seg.add(new THREE.Mesh(cylGeo, fleshMat));
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.z = 0;
      seg.add(rib);
      seg.position.set(0, 0.72, 2.5 - i * RING);
      seg.rotation.z = i * 1.1;
      this.fallbackGroup.add(seg);
      this.rings.push(seg);
    }
    this.scene.add(this.fallbackGroup);

    void loadGLBModel('./models/flesh_throat.glb').then((src) => {
      if (this.disposed) return;
      this.scene.remove(this.fallbackGroup);
      this.rings.length = 0;
      for (let i = 0; i < n; i++) {
        const r = src.clone(true);
        // Kill glossy grazing Fresnel pale-grey rim bands on the throat rings: deep wet crimson matte flesh!
        r.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const fixMat = (mat: THREE.Material) => {
            const cl = mat.clone() as THREE.MeshStandardMaterial;
            if (cl.isMeshStandardMaterial) {
              cl.roughness = 0.94;
              cl.metalness = 0.0;
              cl.envMapIntensity = 0.0;
              cl.color.multiply(new THREE.Color(0xd85c4c));
              cl.emissive.setHex(0x260605);
              cl.emissiveIntensity = 0.55;
            }
            cl.side = THREE.DoubleSide;
            return cl;
          };
          o.material = Array.isArray(o.material) ? o.material.map(fixMat) : fixMat(o.material);
        });
        r.position.set(0, 0.72, 2.5 - i * RING);
        r.rotation.z = i * 0.35;
        this.rings.push(r);
        this.scene.add(r);
      }
    });
  }

  public override enter(): void {
    this.host.horror.swallow(1.2);
    this.host.rig.setPistolDrawn(false);
    this.host.rig.setLanternOn(false);
  }

  public override constrain(_prev: THREE.Vector3, pos: THREE.Vector3): void {
    pos.x = THREE.MathUtils.clamp(pos.x, -0.5, 0.5);
    pos.z = THREE.MathUtils.clamp(pos.z, -this.length - 1, 0.4);
  }

  public override stand(): number | null {
    return null;
  }

  public update(dt: number, elapsed: number): void {
    const p = this.host.player;
    const holding = this.host.isDown('Space');
    this.speedScale = holding ? 0 : 0.72;

    let target = 0;
    if (this.squeezesDone < 2) {
      this.cycle -= dt;
      if (this.cycle < 0.55 && !this.swallowed) {
        this.swallowed = true;
        this.host.horror.swallow(1);
      }
      target = this.cycle < 0 && this.cycle > -1.05 ? 1 : 0;
      if (target === 1) {
        this.host.shake(0.022);
        if (!holding) {
          p.pos.z = Math.min(0.4, p.pos.z + dt * 3.8);
          this.host.glitch(0.35);
        }
      }
      if (this.cycle < -1.05) {
        this.squeezesDone++;
        this.cycle = 2.8;
        this.swallowed = false;
      }
    }
    this.squeeze = THREE.MathUtils.lerp(this.squeeze, target, Math.min(1, dt * 7));
    this.proximity = 0.55 + this.squeeze * 0.45;
    this.exitMat.uniforms.uTime.value = elapsed;
    this.exitMat.uniforms.uSqueeze.value = this.squeeze;
    this.objective =
      this.squeezesDone < 2 && (this.cycle < 0.75 || target === 1) ? 'BRACE · HOLD [SPACE]' : 'DRAG TOWARD THE LIGHT';

    this.rings.forEach((r, i) => {
      const wave = Math.max(0, Math.sin(elapsed * 1.7 + i * 0.9)) * 0.05;
      const local = this.squeeze * (0.24 + 0.1 * Math.sin(i * 1.7 + elapsed * 5));
      const s = 1 - wave - local;
      r.scale.set(s, s, 1.03);
      r.rotation.z += dt * 0.03 * (i % 2 ? 1 : -1);
    });
    this.near.position.set(p.pos.x, 0.95, p.pos.z - 1.1);
    this.near.intensity = 2.6 + Math.sin(elapsed * 4.6) * 0.8;

    this.whisper -= dt;
    if (this.whisper <= 0 && this.said < WHISPERS.length) {
      this.host.voice.line(WHISPERS[this.said++]);
      this.whisper = 5.5 + Math.random() * 3;
    }

    const left = p.pos.z + this.length;
    this.glow.intensity = THREE.MathUtils.clamp(16 - left * 0.65, 8, 16);
    if (left < 0.6 && !this.done) {
      this.done = true;
      this.host.voice.clear();
      this.host.horror.swallow(1.6);
      this.host.flash(1);
      this.host.leave('out');
    }
  }

  public override dispose(): void {
    this.disposed = true;
    super.dispose();
  }
}
