import * as THREE from 'three';
import { UncleanGiantRig } from './horrorModels';

/**
 * Set an articulated bone's rotation relative to its captured bind-pose Euler.
 * Local axes inside `unclean_giant.glb` (after glTF Y-up conversion):
 *   +X = anatomical Right, +Y = Up, -Z = Forward
 *   rot.x > 0 -> lift arm UP / throw head BACK / splay fingers OPEN
 *   rot.x < 0 -> pitch arm DOWN / look DOWN / curl fingers into CLAW
 *   rot.y > 0 -> turn toward anatomical Left (world +X when bodyPivot.rotY = PI)
 *   rot.z     -> roll / crooked head cant / wrist twist
 */
export function setBoneDelta(
  rig: UncleanGiantRig,
  part: THREE.Object3D | null,
  dx: number,
  dy = 0,
  dz = 0
): void {
  if (!part) return;
  const base = rig.restRot.get(part);
  if (base) {
    part.rotation.set(base.x + dx, base.y + dy, base.z + dz);
  } else {
    part.rotation.set(dx, dy, dz);
  }
}

export function setBonePosDelta(
  rig: UncleanGiantRig,
  part: THREE.Object3D | null,
  dx: number,
  dy: number,
  dz: number
): void {
  if (!part) return;
  const base = rig.restPos.get(part);
  if (base) {
    part.position.set(base.x + dx, base.y + dy, base.z + dz);
  }
}

export interface HorrorSpasmState {
  /** Crooked sudden broken-neck head roll angle (radians). */
  neckSnapRoll: number;
  /** Sudden jagged yaw micro-snap (radians). */
  neckSnapYaw: number;
  /** High-frequency Jacob's Ladder / Silent Hill seizure intensity (0..1). */
  seizure: number;
  /** Asymmetric ragged respiration wave (-1..1). */
  breath: number;
  /** Independent arrhythmic skeletal finger twitches (-1..1). */
  fingerTwitchL: number;
  fingerTwitchR: number;
}

/**
 * Non-linear psychological horror motion generator:
 * - Sudden snapped-neck cants that freeze motionless, then violently shudder
 * - Irregular Jacob's Ladder / Silent Hill 28Hz seizure bursts
 * - Asymmetric ragged asthmatic breathing (slow tense inhale -> sudden collapse)
 * - Arrhythmic skeletal claw twitches
 */
export function computeHorrorSpasm(elapsed: number, intensity: number, seed = 0): HorrorSpasmState {
  const k = THREE.MathUtils.clamp(intensity, 0, 1);

  // 1. Sudden crooked neck-snap cycle (holds still -> snaps sharply -> freezes at wrong angle -> snaps back)
  const period = THREE.MathUtils.lerp(5.2, 2.5, k);
  const cyc = (elapsed + seed * 3.17) % period;
  const slot = Math.floor((elapsed + seed * 3.17) / period);
  const dir = Math.sin(slot * 12.9898 + seed * 4.1) >= 0 ? 1 : -1;
  const mag = (0.20 + 0.36 * k) * (0.75 + 0.35 * Math.abs(Math.sin(slot * 7.31)));

  let snapEnv = 0;
  if (cyc < 0.09) {
    // Fast bone-crack snap INTO the crooked angle with slight overshoot
    const u = cyc / 0.09;
    snapEnv = Math.sin(u * Math.PI * 0.65) * 1.12;
  } else if (cyc < 0.95 + k * 0.65) {
    // Eerie motionless freeze at the grotesque crooked angle
    snapEnv = 1.0 + Math.sin(elapsed * 26.0) * 0.03 * k;
  } else if (cyc < 1.18 + k * 0.65) {
    // Sharp snap back
    const u = (cyc - (0.95 + k * 0.65)) / 0.23;
    snapEnv = Math.max(0, 1.0 - u * u);
  }
  const neckSnapRoll = dir * mag * snapEnv;
  const neckSnapYaw = -dir * mag * 0.28 * snapEnv;

  // 2. Jacob's Ladder / Silent Hill high-frequency head/flesh vibration bursts
  const burstPeriod = THREE.MathUtils.lerp(4.6, 1.55, k);
  const bCyc = (elapsed * 1.15 + seed * 5.41) % burstPeriod;
  const burstDur = 0.16 + k * 0.24;
  let seizure = 0;
  if (bCyc < burstDur) {
    seizure = Math.sin((bCyc / burstDur) * Math.PI) * (0.32 + 0.68 * k);
  }
  // At extreme dread/alert/lunge (> 0.72), continuous trembling vibration kicks in
  if (k > 0.72) {
    seizure = Math.max(seizure, ((k - 0.72) / 0.28) * 0.75);
  }

  // 3. Asymmetric ragged respiration (slow trembling inhale, sharp heavy collapse)
  const bPhase = (elapsed * (0.34 + k * 0.28) + seed) % 1.0;
  let breath: number;
  if (bPhase < 0.68) {
    const u = bPhase / 0.68;
    breath = Math.pow(u, 1.55) * 2.0 - 1.0 + Math.sin(elapsed * 14.0) * 0.05 * u;
  } else {
    const u = (bPhase - 0.68) / 0.32;
    breath = 1.0 - Math.pow(u, 0.55) * 2.0;
  }

  // 4. Independent arrhythmic finger twitches (spasmodic skeletal grasping impulses)
  const ftL = Math.pow(Math.max(0, Math.sin(elapsed * 2.3 + seed) * Math.sin(elapsed * 6.7 + seed * 2.1)), 3.0);
  const ftR = Math.pow(Math.max(0, Math.sin(elapsed * 2.7 + seed + 1.9) * Math.sin(elapsed * 7.4 + seed * 1.3)), 3.0);

  return {
    neckSnapRoll,
    neckSnapYaw,
    seizure,
    breath,
    fingerTwitchL: ftL * (0.35 + 0.65 * k),
    fingerTwitchR: ftR * (0.35 + 0.65 * k),
  };
}

/**
 * Biomechanical 4-stage heavy crawl curve for a single arm:
 *   0.00..0.32 -> REACH (lift shoulder, extend forward, splay spider fingers wide!)
 *   0.32..0.44 -> SLAM  (fast heavy downward smash, fingers dig/curl into dirt!)
 *   0.44..0.82 -> DRAG  (planted claw pulls colossal torso forward with wrenching heave!)
 *   0.82..1.00 -> PEEL  (exhausted limp recovery peeling off the mud)
 */
interface CrawlArmSample {
  /** Arm forward reach & lift (-1 pulled back .. +1 reached high forward). */
  lift: number;
  /** Forward swing along arm arc (-1 behind .. +1 far ahead). */
  reach: number;
  /** Elbow extension (0 bent .. 1 hyper-extended reaching). */
  extend: number;
  /** Finger state: >0 splayed wide open reaching, <0 curled/dug into earth! */
  fingerOpen: number;
  /** Sharp spike 0..1 right at palm slam impact! */
  impact: number;
  /** Pull force 0..1 while arm is planted dragging the torso! */
  pullLoad: number;
}

function sampleCrawlArm(phaseRad: number): CrawlArmSample {
  const u = (((phaseRad / (Math.PI * 2)) % 1) + 1) % 1;
  if (u < 0.32) {
    const t = u / 0.32;
    const ease = 1 - Math.pow(1 - t, 2.2);
    return {
      lift: Math.sin(t * Math.PI * 0.78),
      reach: -0.75 + ease * 1.75,
      extend: 0.25 + ease * 0.75,
      fingerOpen: 0.2 + ease * 0.85,
      impact: 0,
      pullLoad: 0,
    };
  }
  if (u < 0.44) {
    // Fast heavy SLAM downward!
    const t = (u - 0.32) / 0.12;
    const slam = t * t * t;
    const imp = Math.exp(-Math.pow((t - 0.88) / 0.18, 2));
    return {
      lift: (1 - slam) * 0.64 - slam * 0.52,
      reach: 1.0 - slam * 0.08,
      extend: 1.0 - slam * 0.22,
      fingerOpen: 1.05 * (1 - slam) - 0.85 * slam,
      impact: imp,
      pullLoad: slam * 0.4,
    };
  }
  if (u < 0.82) {
    // Heavy wrenching DRAG pulling ruptured torso forward!
    const t = (u - 0.44) / 0.38;
    const heave = Math.sin(t * Math.PI);
    return {
      lift: -0.52 + t * 0.14,
      reach: 0.92 - t * 1.65,
      extend: 0.78 - t * 0.62,
      fingerOpen: -0.85 + t * 0.25,
      impact: 0,
      pullLoad: heave,
    };
  }
  // Exhausted limp PEEL off the mud
  const t = (u - 0.82) / 0.18;
  return {
    lift: -0.38 + t * 0.38,
    reach: -0.73 - t * 0.02,
    extend: 0.16 + t * 0.09,
    fingerOpen: -0.60 + t * 0.80,
    impact: 0,
    pullLoad: 0,
  };
}

function syncShaderUniforms(
  mat: THREE.ShaderMaterial | null,
  elapsed: number,
  breath: number,
  twitch: number
): void {
  if (!mat) return;
  if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsed;
  if (mat.uniforms.uBreath) mat.uniforms.uBreath.value = breath;
  if (mat.uniforms.uTwitch) mat.uniforms.uTwitch.value = twitch;
}

// =============================================================================
// 1. BLUE TEST — THE WATCHING COLOSSUS (Escalating Weeping-Angel Terror!)
// =============================================================================
export interface WatcherStalkParams {
  elapsed: number;
  pitchDown: number;
  headYaw: number;
  headTilt: number;
  stareDread: number;
  staggerT: number;
  staggerDir: number;
  advanceStep: number;
  closeKill: number;
}

export function animateGiantWatcherStalk(
  rig: UncleanGiantRig,
  mat: THREE.ShaderMaterial | null,
  p: WatcherStalkParams
): void {
  const { elapsed, pitchDown, headYaw, headTilt, stareDread, staggerT, staggerDir, advanceStep, closeKill } = p;
  const intensity = Math.max(stareDread, closeKill, staggerT * 0.9, Math.min(0.65, advanceStep * 0.18));
  const sp = computeHorrorSpasm(elapsed, intensity, 1.37);

  const recoil = staggerT > 0 ? Math.sin(Math.pow(staggerT, 0.55) * Math.PI) : 0;
  const convulse = staggerT > 0 ? Math.sin(elapsed * 30.0) * staggerT : 0;
  const vib = sp.seizure * Math.sin(elapsed * 62.0);
  const vib2 = sp.seizure * Math.cos(elapsed * 53.0);

  syncShaderUniforms(mat, elapsed, sp.breath * (0.65 + intensity * 0.55), Math.max(sp.seizure, recoil * 0.85));

  // Escalating asymmetric frozen-horror pose index every time it advances unseen!
  const poseIdx = Math.min(3, advanceStep % 4);
  // [torsoPitch, torsoRoll, armLPitch, armLYaw, armLF, armRPitch, armRYaw, armRF, fingerSplay, headExtraCant]
  const poses: Array<[number, number, number, number, number, number, number, number, number, number]> = [
    [-0.04,  0.04, -0.68,  0.18, -0.35, -0.58, -0.22, -0.42,  0.08,  0.08], // Step 0: hunched distant silhouette
    [-0.09, -0.08, -0.38,  0.38, -0.52, -0.78, -0.14, -0.22,  0.34, -0.32], // Step 1: twisted spine, one arm lifted, crooked neck
    [-0.14,  0.09, -0.14,  0.52, -0.58, -0.18, -0.50, -0.56,  0.62,  0.40], // Step 2: praying-mantis wide looming reach
    [-0.18, -0.08,  0.04,  0.44, -0.65, -0.02, -0.42, -0.62,  0.88, -0.46], // Step 3: towering directly overhead reaching down!
  ];
  const [tp, tr, aLP, aLY, aLF, aRP, aRY, aRF, fSplay, hCant] = poses[poseIdx];

  // Body pivot recoil & close-kill lunge surge (never over-pitch forward into the floor!)
  rig.bodyPivot.rotation.set(
    -recoil * 0.28,
    Math.PI + convulse * 0.08,
    staggerDir * recoil * 0.16
  );
  rig.bodyPivot.position.set(
    convulse * 0.45,
    -recoil * 1.15 - closeKill * 0.85,
    -recoil * 2.5 + closeKill * 2.2
  );

  // Torso: heavy ragged breathing heave + asymmetric hunch + violent hit arch
  setBoneDelta(
    rig,
    rig.torso,
    tp + sp.breath * (0.032 + stareDread * 0.025) + recoil * 0.28 - closeKill * 0.10,
    convulse * 0.09,
    tr + sp.breath * 0.018 + staggerDir * recoil * 0.14
  );

  // Crane-like neck leans slowly closer as stare dread mounts, whips violently back when shot!
  const neckPitch = -pitchDown * 0.34 - stareDread * 0.12 - closeKill * 0.16 + recoil * 0.52 + sp.breath * 0.035;
  setBoneDelta(
    rig,
    rig.neck,
    neckPitch,
    headYaw * 0.45 + sp.neckSnapYaw * 0.55 + vib * 0.07,
    (hCant * 0.42 + sp.neckSnapRoll * 0.50) * (1 - recoil) + staggerDir * recoil * 0.25 + vib2 * 0.09
  );

  // Head: locks eerily onto player, cants to unnatural angles, vibrates like Jacob's Ladder at high dread!
  setBoneDelta(
    rig,
    rig.head,
    -pitchDown * 0.48 - closeKill * 0.14 + recoil * 0.68 + vib2 * 0.09,
    headYaw * 0.62 + convulse * 0.32 + vib * 0.14,
    headTilt + hCant * 0.56 + sp.neckSnapRoll * 0.58 + staggerDir * recoil * 0.42 + vib * 0.16
  );

  // Colossal arms: asymmetrical haunting silhouette, flailing outward in pain when shot, wrapping forward on kill!
  const sway = Math.sin(elapsed * 0.65) * 0.055;
  const killWrap = closeKill * 0.55;
  setBoneDelta(
    rig,
    rig.armLU,
    aLP + recoil * 0.72 + sway + closeKill * 0.48,
    aLY + recoil * 0.38 - killWrap * 0.42,
    0.08 + recoil * 0.30 + sp.breath * 0.03
  );
  setBoneDelta(
    rig,
    rig.armLF,
    aLF - recoil * 0.46 + closeKill * 0.35,
    0.06 + killWrap * 0.28,
    Math.sin(elapsed * 0.9) * 0.04
  );
  setBoneDelta(
    rig,
    rig.armLH,
    -0.25 + stareDread * 0.32 + closeKill * 0.38 - recoil * 0.55,
    0.12 - closeKill * 0.20,
    -0.24 + Math.sin(elapsed * 1.1) * 0.08 + vib * 0.18
  );

  setBoneDelta(
    rig,
    rig.armRU,
    aRP + recoil * 0.68 - sway + closeKill * 0.46,
    aRY - recoil * 0.38 + killWrap * 0.42,
    -0.08 - recoil * 0.30 - sp.breath * 0.03
  );
  setBoneDelta(
    rig,
    rig.armRF,
    aRF - recoil * 0.42 + closeKill * 0.32,
    -0.06 - killWrap * 0.28,
    -Math.sin(elapsed * 0.85) * 0.04
  );
  setBoneDelta(
    rig,
    rig.armRH,
    -0.22 + stareDread * 0.30 + closeKill * 0.40 - recoil * 0.52,
    -0.12 + closeKill * 0.20,
    0.24 - Math.sin(elapsed * 1.05) * 0.08 - vib * 0.18
  );

  // Spider fingers: splay wide open toward player as dread/kill rises, clench violently in pain when shot!
  const openL = (fSplay + stareDread * 0.55 + closeKill * 0.65) * 0.55 - recoil * 0.95 + sp.fingerTwitchL * 0.38;
  const openR = (fSplay + stareDread * 0.55 + closeKill * 0.65) * 0.55 - recoil * 0.95 + sp.fingerTwitchR * 0.38;
  setBoneDelta(rig, rig.armLFingers, openL, 0, vib * 0.10);
  setBoneDelta(rig, rig.armRFingers, openR, 0, -vib * 0.10);
  setBoneDelta(rig, rig.armLThumb, openL * 0.65, -openL * 0.35, 0);
  setBoneDelta(rig, rig.armRThumb, openR * 0.65, openR * 0.35, 0);

  // Trailing viscera sways slowly and whips on hit stagger
  setBoneDelta(
    rig,
    rig.viscera,
    0.08 + Math.sin(elapsed * 0.8) * 0.06 - recoil * 0.35,
    Math.sin(elapsed * 0.55) * 0.14 + convulse * 0.28,
    staggerDir * recoil * 0.20
  );
}

// =============================================================================
// 2. WEIGHTED BIOMECHANICAL CRAWL (Green Test, Violet North, Crawler/Yellow!)
// =============================================================================
export interface CrawlParams {
  elapsed: number;
  phase: number;
  aggro: number;
  rear: number;
  staggerT: number;
  headYaw: number;
  headPitch: number;
  elasticStretch?: number;
  seed?: number;
}

/**
 * Animates a heavy, earth-shaking, bone-wrenching crawl across all 14 joints.
 * Returns `{ heave, impact }` so worlds can synchronize vertical lurch & camera shake!
 */
export function animateGiantCrawl(
  rig: UncleanGiantRig,
  mat: THREE.ShaderMaterial | null,
  p: CrawlParams
): { heave: number; impact: number } {
  const { elapsed, phase, aggro, rear, staggerT, headYaw, headPitch, elasticStretch = 0.42, seed = 0 } = p;
  const intensity = THREE.MathUtils.clamp(Math.max(aggro, rear * 0.85, staggerT), 0, 1);
  const sp = computeHorrorSpasm(elapsed, intensity, seed);

  const L = sampleCrawlArm(phase);
  const R = sampleCrawlArm(phase + Math.PI);
  const impact = Math.max(L.impact, R.impact);
  const heave = Math.max(L.pullLoad, R.pullLoad);
  const recoil = staggerT > 0 ? Math.sin(Math.pow(staggerT, 0.55) * Math.PI) : 0;
  const vib = sp.seizure * Math.sin(elapsed * 60.0);
  const vib2 = sp.seizure * Math.cos(elapsed * 52.0);

  syncShaderUniforms(mat, elapsed, sp.breath * (0.55 + intensity * 0.5), Math.max(sp.seizure, impact * 0.45, recoil * 0.9));

  // Heavy asymmetrical torso roll, yaw-wrench & pitching heave as each arm slams and drags!
  const roll = (L.lift - R.lift) * 0.14 * (1 - rear * 0.5) + staggerT * Math.sin(elapsed * 22) * 0.18;
  const yawTwist = (R.reach - L.reach) * 0.12 * (1 - rear * 0.6);
  const pitchTorso =
    (-0.08 + heave * 0.14 - impact * 0.08) * (1 - rear) +
    rear * (0.34 + Math.sin(elapsed * 3.4) * 0.06) +
    recoil * 0.35 +
    sp.breath * 0.025;
  setBoneDelta(rig, rig.torso, pitchTorso, yawTwist, roll);

  // Crane-like neck lunges forward during drag, throws back when rearing or staggered!
  const neckPitch =
    (-0.14 + heave * 0.16 - aggro * 0.16) * (1 - rear * 0.5) +
    rear * 0.18 +
    recoil * 0.48 +
    headPitch * 0.40;
  const neckYaw = headYaw * 0.45 - yawTwist * 0.55 + sp.neckSnapYaw * 0.7 + vib * 0.08;
  const neckRoll = -roll * 0.6 + sp.neckSnapRoll * 0.55 + vib2 * 0.10;
  setBoneDelta(rig, rig.neck, neckPitch, neckYaw, neckRoll);

  // Head tracks target with predatory crooked snaps and Jacob's Ladder tremor
  setBoneDelta(
    rig,
    rig.head,
    headPitch * 0.65 - aggro * 0.10 + recoil * 0.62 + impact * 0.09 + vib2 * 0.10,
    headYaw * 0.65 + (staggerT > 0 ? Math.sin(elapsed * 24) * 0.32 * staggerT : 0) + vib * 0.15,
    sp.neckSnapRoll * 0.72 + (aggro > 0.4 ? Math.sin(elapsed * 3.6 + seed) * 0.16 : 0) + vib * 0.16
  );

  // Left & Right 5-segment spider arms (Upper -> Fore -> Hand -> Fingers & Thumb)
  const lunge = aggro * 0.35;
  const driveArm = (
    u: THREE.Object3D | null,
    f: THREE.Object3D | null,
    h: THREE.Object3D | null,
    fin: THREE.Object3D | null,
    th: THREE.Object3D | null,
    s: CrawlArmSample,
    side: -1 | 1,
    ft: number
  ): void => {
    // Upper arm: stays LOW along the ground/reeds during crawl (never pointing vertically into the sky!)
    const uPitch =
      (-0.34 + s.lift * 0.28 - s.pullLoad * 0.14 - lunge * 0.10) * (1 - rear) +
      rear * (0.28 + s.lift * 0.22) +
      recoil * 0.18;
    const uYaw = -side * (s.reach * 0.24 + rear * 0.20 + recoil * 0.22);
    const uRoll = side * (s.lift * 0.14 + rear * 0.16);
    setBoneDelta(rig, u, uPitch, uYaw, uRoll);
    if (u) {
      // Keep parent upper-arm scale uniform (1,1,1) to eliminate non-uniform affine shear on child forearm!
      u.scale.set(1, 1, 1);
    }

    // Forearm: stays bent downward dragging over the earth, capped elongation (no 35m sideways twig!)
    const fPitch =
      (-0.46 + s.extend * 0.22 - s.pullLoad * 0.20) * (1 - rear) +
      rear * (-0.42 + s.lift * 0.20) -
      recoil * 0.22;
    setBoneDelta(rig, f, fPitch, side * s.pullLoad * 0.14, -side * s.lift * 0.10);
    if (f) {
      const stretchF = 0.96 + Math.min(0.14, Math.max(0, s.extend) * elasticStretch * 0.35 + lunge * 0.10);
      f.scale.set(1, 1, stretchF);
    }

    // Wrist/Palm: cocks back before slam, flattens on impact, twists predatorily when rearing
    const hPitch = THREE.MathUtils.clamp((s.fingerOpen > 0 ? 0.16 * s.fingerOpen : -0.18) * (1 - rear) + rear * (-0.28 + s.lift * 0.18), -0.28, 0.14);
    const hRoll = side * (-0.16 + s.lift * 0.20 + vib * 0.10);
    setBoneDelta(rig, h, hPitch, -side * s.reach * 0.10, hRoll);

    // 7 Spider Fingers: splay WIDE reaching, DIG/CURL violently into dirt on slam & drag!
    const finAngle = (s.fingerOpen * 0.62) * (1 - rear * 0.4) + rear * (0.45 - s.pullLoad * 0.85) + ft * 0.32 - recoil * 0.75;
    setBoneDelta(rig, fin, finAngle, 0, side * vib * 0.10);
    setBoneDelta(rig, th, finAngle * 0.65, side * finAngle * 0.32, 0);
  };

  driveArm(rig.armLU, rig.armLF, rig.armLH, rig.armLFingers, rig.armLThumb, L, -1, sp.fingerTwitchL);
  driveArm(rig.armRU, rig.armRF, rig.armRH, rig.armRFingers, rig.armRThumb, R, 1, sp.fingerTwitchR);

  // Trailing viscera drags & whips opposite the torso yaw twist!
  setBoneDelta(
    rig,
    rig.viscera,
    0.12 - heave * 0.22 - rear * 0.45,
    -yawTwist * 1.45 + Math.sin(phase - 0.8) * 0.22,
    -roll * 0.8
  );

  return { heave, impact };
}

// =============================================================================
// 3. VIOLET TEST — EXPRESSWAY BELLOW & HYPER-ELASTIC CLAW REACH
// =============================================================================
export interface ExpresswayClimaxParams {
  elapsed: number;
  bellowNorm: number; // 1 during bellow, 0 after
  reach: number;      // 0..1 elastic lunge down to the asphalt
  staggerT: number;   // 0..1 when shot
}

export function animateGiantExpresswayClimax(
  rig: UncleanGiantRig,
  mat: THREE.ShaderMaterial | null,
  p: ExpresswayClimaxParams
): void {
  const { elapsed, bellowNorm, reach, staggerT } = p;
  const intensity = Math.max(bellowNorm, reach, staggerT);
  const sp = computeHorrorSpasm(elapsed, Math.max(0.55, intensity), 7.13);
  const recoil = staggerT > 0 ? Math.sin(Math.pow(staggerT, 0.55) * Math.PI) : 0;
  const vib = (bellowNorm * 0.85 + sp.seizure) * Math.sin(elapsed * 58.0);
  const vib2 = (bellowNorm * 0.85 + sp.seizure) * Math.cos(elapsed * 49.0);

  syncShaderUniforms(mat, elapsed, sp.breath * 0.9, Math.min(1, bellowNorm * 0.85 + sp.seizure + recoil * 0.9));

  const r = reach * (1 - THREE.MathUtils.clamp(staggerT * 0.68, 0, 0.68));

  // Torso: restrained back-arch during sky bellow (max +0.08 so viscera never plunges through overpass!), then hunches over ledge
  const torsoPitch = bellowNorm * 0.08 - (1 - bellowNorm) * (0.18 + r * 0.24) + recoil * 0.22 + sp.breath * 0.035;
  setBoneDelta(
    rig,
    rig.torso,
    torsoPitch,
    (1 - bellowNorm) * r * 0.16 + vib * 0.06,
    bellowNorm * Math.sin(elapsed * 14.0) * 0.05 + recoil * Math.sin(elapsed * 22.0) * 0.14
  );

  // Neck & Head: ONLY the crane-like neck & eyeless head throw skyward screaming silently, then SNAP down onto the squad!
  const neckX = bellowNorm * 0.52 - (1 - bellowNorm) * (0.16 + r * 0.24) + recoil * 0.42;
  const headX = bellowNorm * 0.58 - (1 - bellowNorm) * (0.18 + r * 0.20) + recoil * 0.48;
  setBoneDelta(rig, rig.neck, neckX, vib * 0.09, sp.neckSnapRoll * 0.45 + vib2 * 0.08);
  setBoneDelta(
    rig,
    rig.head,
    headX + vib2 * 0.08,
    (1 - bellowNorm) * Math.sin(elapsed * 1.4) * 0.14 + vib * 0.16,
    sp.neckSnapRoll * 0.62 + (staggerT > 0 ? Math.sin(elapsed * 24) * 0.36 * staggerT : 0) + vib * 0.14
  );

  // Right arm: drapes heavily & asymmetrically DOWN over the bridge edge during bellow, then extends elastically onto the street!
  const rArmPitch = bellowNorm * -0.36 + (1 - bellowNorm) * (-0.30 - r * 0.48) + recoil * 0.32;
  const rForePitch = bellowNorm * -0.32 + (1 - bellowNorm) * (-0.18 - r * 0.32);
  setBoneDelta(
    rig,
    rig.armRU,
    rArmPitch,
    bellowNorm * -0.18 + (1 - bellowNorm) * (0.12 * Math.sin(elapsed * 2.1)),
    bellowNorm * -0.12 + Math.sin(elapsed * 3.4) * 0.07 * r
  );
  setBoneDelta(rig, rig.armRF, rForePitch, bellowNorm * -0.10, Math.cos(elapsed * 2.8) * 0.12 * r);
  if (rig.armRU) rig.armRU.scale.set(1, 1, 1.0);
  if (rig.armRF) rig.armRF.scale.set(1, 1, 1.0 + r * 0.72);

  // Right spider hand & fingers: frantic predatory grasping & clawing right toward the fleeing player!
  const grasp = Math.sin(elapsed * 4.8) * 0.45 + sp.fingerTwitchR * 0.45;
  setBoneDelta(rig, rig.armRH, -0.22 + grasp * 0.35, 0, Math.sin(elapsed * 2.6) * 0.28 * r);
  setBoneDelta(rig, rig.armRFingers, bellowNorm * -0.65 + (1 - bellowNorm) * (0.28 + grasp * 0.65) - recoil * 0.7, 0, vib * 0.12);
  setBoneDelta(rig, rig.armRThumb, bellowNorm * -0.45 + (1 - bellowNorm) * (0.22 + grasp * 0.45), 0.25 * grasp, 0);

  // Left arm: planted/clamped firmly DOWN gripping the highway parapet throughout (zero YMCA arms!)
  setBoneDelta(
    rig,
    rig.armLU,
    bellowNorm * -0.52 + (1 - bellowNorm) * (-0.46 - Math.sin(elapsed * 1.7) * 0.08) + recoil * 0.25,
    bellowNorm * 0.24 + (1 - bellowNorm) * 0.20,
    bellowNorm * 0.12
  );
  setBoneDelta(rig, rig.armLF, -0.45 - Math.sin(elapsed * 1.7) * 0.08, 0, 0);
  setBoneDelta(rig, rig.armLH, -0.25, 0, -0.15);
  setBoneDelta(rig, rig.armLFingers, -0.68 + sp.fingerTwitchL * 0.35, 0, 0);
  setBoneDelta(rig, rig.armLThumb, -0.45, 0, 0);

  // Counter-pitch viscera upward so entrails stay flat atop the overpass road deck instead of poking beneath it!
  setBoneDelta(rig, rig.viscera, 0.38 - torsoPitch, Math.sin(elapsed * 1.3) * 0.14, 0);
}

// =============================================================================
// 4. PEERING / LISTENING FACE & LUNGE (Green Shelter Door & Yellow Walkway Face!)
// =============================================================================
export interface PeeringFaceParams {
  elapsed: number;
  headYaw: number;
  headPitch: number;
  lunge: number; // 0 listening/peering -> 1 blinding predatory lunge
  alert: number;
}

export function animateGiantPeeringFace(
  rig: UncleanGiantRig,
  mat: THREE.ShaderMaterial | null,
  p: PeeringFaceParams
): void {
  const { elapsed, headYaw, headPitch, lunge, alert } = p;
  const sp = computeHorrorSpasm(elapsed, Math.max(alert * 0.75, lunge), 4.71);
  const vib = (sp.seizure * 0.6 + lunge * 0.95) * Math.sin(elapsed * 64.0);
  const vib2 = (sp.seizure * 0.6 + lunge * 0.95) * Math.cos(elapsed * 54.0);

  syncShaderUniforms(mat, elapsed, sp.breath * (0.7 + lunge * 0.6), Math.max(sp.seizure * 0.75, lunge));

  // Torso hunkers low & leans subtly forward, surging on lunge (never plunges past camera!)
  setBoneDelta(rig, rig.torso, -0.06 - lunge * 0.14 + sp.breath * 0.035, Math.sin(elapsed * 0.45) * 0.06, Math.sin(elapsed * 0.38) * 0.05);

  // Neck cranes unnaturally forward & cants side-to-side like a blind animal listening to your breath
  const listenCant = Math.sin(elapsed * 0.62) * 0.26 * (1 - lunge);
  setBoneDelta(
    rig,
    rig.neck,
    -0.08 - lunge * 0.14 + headPitch * 0.42,
    headYaw * 0.48 + sp.neckSnapYaw * 0.55 + vib * 0.06,
    listenCant * 0.48 + sp.neckSnapRoll * 0.50 + vib2 * 0.08
  );
  setBoneDelta(
    rig,
    rig.head,
    headPitch * 0.58 + lunge * 0.14 + vib2 * 0.10,
    headYaw * 0.65 + vib * 0.14,
    listenCant + sp.neckSnapRoll * 0.68 + vib * 0.16
  );

  // Creeping claws at the edges of its posture -> sweep violently inward with splayed fingers on lunge!
  const creep = Math.sin(elapsed * 1.1) * 0.12;
  setBoneDelta(rig, rig.armLU, -0.28 + creep + lunge * 0.58, 0.34 - lunge * 0.48, 0.14);
  setBoneDelta(rig, rig.armLF, -0.45 + lunge * 0.55, 0.22 - lunge * 0.32, 0);
  setBoneDelta(rig, rig.armLH, 0.12 + lunge * 0.35, 0, -0.28);
  setBoneDelta(rig, rig.armLFingers, 0.15 + lunge * 0.75 + sp.fingerTwitchL * 0.45, 0, vib * 0.12);
  setBoneDelta(rig, rig.armLThumb, 0.12 + lunge * 0.55, -0.25 * lunge, 0);

  setBoneDelta(rig, rig.armRU, -0.28 - creep + lunge * 0.58, -0.34 + lunge * 0.48, -0.14);
  setBoneDelta(rig, rig.armRF, -0.45 + lunge * 0.55, -0.22 + lunge * 0.32, 0);
  setBoneDelta(rig, rig.armRH, 0.12 + lunge * 0.35, 0, 0.28);
  setBoneDelta(rig, rig.armRFingers, 0.15 + lunge * 0.75 + sp.fingerTwitchR * 0.45, 0, -vib * 0.12);
  setBoneDelta(rig, rig.armRThumb, 0.12 + lunge * 0.55, 0.25 * lunge, 0);

  setBoneDelta(rig, rig.viscera, 0.10, Math.sin(elapsed * 0.9) * 0.16, 0);
}
