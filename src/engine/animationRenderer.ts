import type { TattooSceneAssets } from './tattooExtractor';

export type CompareMode = 'animate' | 'before' | 'after';

export interface SceneConfig {
  hopCount: 3 | 4 | 5;
  lightIntensity: number; // 0.3 to 1.5
  lightWarmth: number; // 0 (soft neutral) to 1 (deep golden amber)
  ambientDim: number; // 0 to 0.72
  viewMode: CompareMode;
}

export const TIMELINE = {
  BARE_END: 1.05,
  HOPS_END: 4.05,
  STICK_END: 4.88,
  LIGHT_ON: 5.26,
  TOTAL_DURATION: 7.4,
} as const;

export interface BounceEvent {
  time: number;
  energy: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

interface HopWaypoint {
  x: number;
  y: number;
  arcH: number;
}

function buildWaypoints(
  w: number,
  h: number,
  targetX: number,
  targetY: number,
  hopCount: 3 | 4 | 5
): HopWaypoint[] {
  if (hopCount === 3) {
    return [
      { x: w * 1.14, y: h * 0.62, arcH: h * 0.145 },
      { x: w * 0.78, y: h * 0.635, arcH: h * 0.11 },
      { x: w * 0.61, y: h * 0.59, arcH: h * 0.068 },
      { x: targetX, y: targetY, arcH: 0 },
    ];
  }
  if (hopCount === 5) {
    return [
      { x: w * 1.15, y: h * 0.61, arcH: h * 0.15 },
      { x: w * 0.91, y: h * 0.648, arcH: h * 0.125 },
      { x: w * 0.75, y: h * 0.628, arcH: h * 0.095 },
      { x: w * 0.635, y: h * 0.598, arcH: h * 0.068 },
      { x: w * 0.562, y: h * 0.574, arcH: h * 0.042 },
      { x: targetX, y: targetY, arcH: 0 },
    ];
  }
  // Default 4 hops
  return [
    { x: w * 1.14, y: h * 0.615, arcH: h * 0.148 },
    { x: w * 0.85, y: h * 0.645, arcH: h * 0.115 },
    { x: w * 0.695, y: h * 0.614, arcH: h * 0.082 },
    { x: w * 0.582, y: h * 0.582, arcH: h * 0.046 },
    { x: targetX, y: targetY, arcH: 0 },
  ];
}

export function getBounceTimes(hopCount: 3 | 4 | 5): BounceEvent[] {
  const hopsDur = TIMELINE.HOPS_END - TIMELINE.BARE_END;
  const events: BounceEvent[] = [];
  // Weight earlier hops slightly longer than final quick hop
  const weights = Array.from({ length: hopCount }, (_, i) => 1 - i * 0.12);
  const weightSum = weights.reduce((a, b) => a + b, 0);

  let acc = TIMELINE.BARE_END;
  for (let i = 0; i < hopCount; i++) {
    acc += (weights[i] / weightSum) * hopsDur;
    events.push({
      time: acc,
      energy: 1 - i * 0.16,
    });
  }
  return events;
}

// Reusable scratch canvas for soft-masked light illumination
let lightScratchCanvas: HTMLCanvasElement | null = null;
let maskScratchCanvas: HTMLCanvasElement | null = null;

function getScratchCanvas(w: number, h: number, which: 'light' | 'mask'): HTMLCanvasElement {
  if (which === 'light') {
    if (!lightScratchCanvas || lightScratchCanvas.width !== w || lightScratchCanvas.height !== h) {
      lightScratchCanvas = document.createElement('canvas');
      lightScratchCanvas.width = w;
      lightScratchCanvas.height = h;
    }
    return lightScratchCanvas;
  }
  if (!maskScratchCanvas || maskScratchCanvas.width !== w || maskScratchCanvas.height !== h) {
    maskScratchCanvas = document.createElement('canvas');
    maskScratchCanvas.width = w;
    maskScratchCanvas.height = h;
  }
  return maskScratchCanvas;
}

// Deterministic floating dust motes inside the volumetric beam
const DUST_MOTES = Array.from({ length: 18 }, (_, i) => ({
  seed: i * 1.6180339,
  dist: 0.16 + ((i * 37) % 80) / 100,
  angleOffset: (((i * 53) % 100) / 100 - 0.5) * 0.56,
  size: 1.6 + (i % 4) * 0.9,
  speed: 0.35 + (i % 5) * 0.14,
}));

export function renderAnimationFrame(
  ctx: CanvasRenderingContext2D,
  assets: TattooSceneAssets,
  timeSec: number,
  config: SceneConfig
) {
  const { width: w, height: h, metrics } = assets;

  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Instant static inspection modes
  if (config.viewMode === 'before') {
    ctx.drawImage(assets.beforeCanvas, 0, 0);
    ctx.restore();
    return;
  }
  if (config.viewMode === 'after') {
    ctx.drawImage(assets.afterCanvas, 0, 0);
    ctx.restore();
    return;
  }

  const t = clamp(timeSec, 0, TIMELINE.TOTAL_DURATION);

  // Gentle cinematic studio camera push across the sequence (subtle 1.0 -> 1.022)
  const camProgress = easeInOutCubic(t / TIMELINE.TOTAL_DURATION);
  const camScale = 1 + camProgress * 0.022;
  const camFocusX = w * 0.45;
  const camFocusY = h * 0.52;

  ctx.translate(camFocusX, camFocusY);
  ctx.scale(camScale, camScale);
  ctx.translate(-camFocusX, -camFocusY);

  // 1. Base Layer: Bare arm or settled after arm
  const stickBlend =
    t < 4.35
      ? 0
      : t < TIMELINE.STICK_END
        ? easeInOutCubic((t - 4.35) / (TIMELINE.STICK_END - 4.35))
        : 1;

  ctx.drawImage(assets.beforeCanvas, 0, 0);
  if (stickBlend > 0.001) {
    ctx.save();
    ctx.globalAlpha = stickBlend;
    ctx.drawImage(assets.afterCanvas, 0, 0);
    ctx.restore();
  }

  // 2. Hopping & Sticking Lamp Layer (visible from BARE_END until completely blended into afterCanvas)
  const targetX = metrics.pivotX;
  const targetY = metrics.pivotY;

  if (t >= TIMELINE.BARE_END && stickBlend < 0.999) {
    const waypoints = buildWaypoints(w, h, targetX, targetY, config.hopCount);
    const bounceEvents = getBounceTimes(config.hopCount);

    let lampX = targetX;
    let lampY = targetY;
    let groundX = targetX;
    let groundY = targetY;
    let airHeight = 0;
    let scaleX = 1;
    let scaleY = 1;
    let rot = 0;
    let shadowSlide = 0; // 0 = directly under hopping lamp, 1 = settled to left tattoo shadow

    if (t < TIMELINE.HOPS_END) {
      // Find active hop segment
      let prevTime: number = TIMELINE.BARE_END;
      let segIdx = 0;
      for (let i = 0; i < bounceEvents.length; i++) {
        if (t <= bounceEvents[i].time) {
          segIdx = i;
          break;
        }
        prevTime = bounceEvents[i].time;
        segIdx = i;
      }

      const segEnd = bounceEvents[segIdx].time;
      const u = clamp((t - prevTime) / Math.max(0.001, segEnd - prevTime), 0, 1);
      const p0 = waypoints[segIdx];
      const p1 = waypoints[segIdx + 1];

      // Small anticipation squash at start of bounce 1+
      const hasAntic = segIdx > 0;
      const anticFrac = hasAntic ? 0.15 : 0;

      if (u < anticFrac) {
        const a = u / anticFrac;
        const squash = Math.sin(a * Math.PI);
        lampX = p0.x;
        lampY = p0.y;
        groundX = p0.x;
        groundY = p0.y;
        airHeight = 0;
        scaleY = 1 - 0.16 * squash;
        scaleX = 1 / Math.sqrt(scaleY);
        rot = -0.05 * squash;
      } else {
        const flyU = (u - anticFrac) / (1 - anticFrac);
        // Smooth horizontal progress
        const horizU = easeInOutCubic(flyU);
        groundX = lerp(p0.x, p1.x, horizU);
        groundY = lerp(p0.y, p1.y, horizU);

        // Parabolic vertical arc
        const parabola = 4 * flyU * (1 - flyU);
        airHeight = p0.arcH * parabola;
        lampX = groundX;
        lampY = groundY - airHeight;

        // Vertical velocity sign for stretch & forward tilt
        const vyNorm = (1 - 2 * flyU); // +1 at launch, 0 at apex, -1 at landing
        const stretch = Math.abs(vyNorm) * 0.13;
        scaleY = 1 + stretch;
        scaleX = 1 / Math.sqrt(scaleY);

        // Lean left into the jump on takeoff, level at apex, nose down slightly on descent
        rot = lerp(-0.18, 0.08, flyU);
      }
    } else {
      // Landing squash & damped spring settle onto skin (HOPS_END -> STICK_END)
      const settleT = clamp((t - TIMELINE.HOPS_END) / 0.55, 0, 1);
      const decay = Math.exp(-settleT * 6.5);
      const osc = Math.cos(settleT * Math.PI * 3.2);
      scaleY = 1 - 0.19 * decay * osc;
      scaleX = 1 / Math.sqrt(Math.max(0.75, scaleY));
      rot = -0.04 * decay * Math.sin(settleT * Math.PI * 2.2);
      shadowSlide = easeOutCubic(clamp((t - TIMELINE.HOPS_END) / 0.45, 0, 1));
      lampX = targetX;
      lampY = targetY;
      groundX = targetX;
      groundY = targetY;
      airHeight = 0;
    }

    const spriteOpacity = 1 - stickBlend;

    // 2a. Dynamic ground cast shadow on the forearm skin
    const heightNorm = clamp(airHeight / (h * 0.15), 0, 1);
    const shadowAlpha = lerp(0.20, 0.06, heightNorm) * spriteOpacity;
    const shadowRx = w * lerp(0.052, 0.074, heightNorm);
    const shadowRy = h * lerp(0.0085, 0.013, heightNorm);
    const shadowOffsetX = lerp(-w * 0.028, -w * 0.068, shadowSlide) - airHeight * 0.16;
    const shadowOffsetY = lerp(4, 2, shadowSlide) + airHeight * 0.04;

    ctx.save();
    ctx.globalAlpha = shadowAlpha;
    ctx.fillStyle = 'rgba(28, 16, 12, 1)';
    ctx.filter = `blur(${Math.round(lerp(5, 16, heightNorm))}px)`;
    ctx.beginPath();
    ctx.ellipse(
      groundX + shadowOffsetX,
      groundY + shadowOffsetY,
      shadowRx,
      shadowRy,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    // Also smoothly fade in the real tattooed shadow sprite during settle
    if (shadowSlide > 0.05 && spriteOpacity > 0.01) {
      ctx.save();
      ctx.globalAlpha = shadowSlide * spriteOpacity;
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(assets.shadowSprite, metrics.boxX, metrics.boxY);
      ctx.restore();
    }

    // 2b. Subtle skin adhesion ripple ring right as the lamp sticks onto the arm
    if (t >= TIMELINE.HOPS_END && t < TIMELINE.HOPS_END + 0.48) {
      const rU = (t - TIMELINE.HOPS_END) / 0.48;
      const rippleAlpha = (1 - rU) * 0.22;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 226, 185, ${rippleAlpha})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(
        targetX - w * 0.01,
        targetY - 2,
        w * (0.04 + rU * 0.085),
        h * (0.009 + rU * 0.018),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // 2c. Draw the hopping/settling fine-line lamp tattoo sprite using multiply so it preserves exact real tattoo ink on skin
    ctx.save();
    ctx.globalAlpha = spriteOpacity;
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate(lampX, lampY);
    ctx.rotate(rot);
    ctx.scale(scaleX, scaleY);

    // Draw sprite aligned so metrics.pivotX/Y maps to (0, 0)
    ctx.drawImage(
      assets.lampSprite,
      metrics.boxX - metrics.pivotX,
      metrics.boxY - metrics.pivotY
    );
    ctx.restore();
  }

  // 3. Cute Pixar Head-Nod Anticipation right before CLICK (4.88s -> 5.26s)
  if (t >= TIMELINE.STICK_END && t < TIMELINE.LIGHT_ON) {
    const nodU = (t - TIMELINE.STICK_END) / (TIMELINE.LIGHT_ON - TIMELINE.STICK_END);
    const nodWave = Math.sin(nodU * Math.PI);
    const nodScaleY = 1 - 0.038 * nodWave;
    const nodScaleX = 1 / Math.sqrt(nodScaleY);
    const nodAngle = -0.024 * nodWave;

    if (nodWave > 0.01) {
      ctx.save();
      // Briefly reveal bare skin under lamp & shadow and draw the nodding whole lamp
      ctx.beginPath();
      ctx.ellipse(w * 0.45, h * 0.485, w * 0.155, h * 0.115, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(assets.beforeCanvas, 0, 0);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(assets.shadowSprite, metrics.boxX, metrics.boxY);
      ctx.restore();

      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.translate(targetX, targetY);
      ctx.rotate(nodAngle);
      ctx.scale(nodScaleX, nodScaleY);
      ctx.drawImage(
        assets.lampSprite,
        metrics.boxX - metrics.pivotX,
        metrics.boxY - metrics.pivotY
      );
      ctx.restore();
    }
  }

  // 4. Incandescent Light Turning On From Inside the Lamp (5.26s -> 7.40s)
  if (t >= TIMELINE.LIGHT_ON) {
    const lightElapsed = t - TIMELINE.LIGHT_ON;

    // Realistic tungsten bulb ignition curve with tiny filament flicker at 0.08s
    let power = easeOutCubic(clamp(lightElapsed / 0.28, 0, 1));
    if (lightElapsed > 0.05 && lightElapsed < 0.14) {
      power *= 0.62 + 0.38 * Math.abs(Math.sin((lightElapsed - 0.05) * 48));
    }
    // Gentle organic incandescent breathing once lit
    const breathe = 1 + 0.025 * Math.sin(lightElapsed * 4.2) + 0.012 * Math.sin(lightElapsed * 9.7);
    const intensity = clamp(power * config.lightIntensity * breathe, 0, 1.8);

    const bulbX = metrics.bulbX;
    const bulbY = metrics.bulbY;
    const beamAngle = metrics.beamAngle;
    const coneHalfAngle = 0.50; // ~28.6 deg half-spread
    const beamLen = h * 0.54;

    // Color temperature interpolation (warmth 0 = 4200K cream -> 1 = 2300K rich amber gold)
    const coreR = 255;
    const coreG = Math.round(lerp(245, 224, config.lightWarmth));
    const coreB = Math.round(lerp(220, 152, config.lightWarmth));

    const beamR = 255;
    const beamG = Math.round(lerp(232, 186, config.lightWarmth));
    const beamB = Math.round(lerp(185, 92, config.lightWarmth));

    // 4a. Ambient Studio Dimming (makes the lamp genuinely illuminate the arm!)
    const dimAmount = clamp(power * config.ambientDim, 0, 0.78);
    if (dimAmount > 0.005) {
      ctx.save();
      const vig = ctx.createRadialGradient(
        bulbX,
        bulbY + h * 0.12,
        w * 0.12,
        bulbX,
        bulbY + h * 0.12,
        h * 0.78
      );
      vig.addColorStop(0, `rgba(12, 14, 24, ${dimAmount * 0.72})`);
      vig.addColorStop(0.55, `rgba(10, 12, 22, ${dimAmount * 0.94})`);
      vig.addColorStop(1, `rgba(6, 7, 14, ${Math.min(0.88, dimAmount * 1.15)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }

    // 4b. Re-illuminate the actual skin & paintbrushes inside the light cone!
    // Build feathered beam mask on scratch canvas
    const maskCanvas = getScratchCanvas(w, h, 'mask');
    const maskCtx = maskCanvas.getContext('2d')!;
    maskCtx.clearRect(0, 0, w, h);

    // Draw multi-layered soft cone into maskCtx
    maskCtx.save();
    maskCtx.translate(bulbX, bulbY);
    maskCtx.rotate(beamAngle);

    // Clip to slightly wider cone with soft radial + angular feathering via layered cones
    const coneSteps = [
      { spread: coneHalfAngle * 1.18, alpha: 0.22 },
      { spread: coneHalfAngle * 0.95, alpha: 0.35 },
      { spread: coneHalfAngle * 0.72, alpha: 0.45 },
      { spread: coneHalfAngle * 0.46, alpha: 0.48 },
    ];

    for (const step of coneSteps) {
      const grad = maskCtx.createRadialGradient(0, 0, 8, 0, 0, beamLen);
      grad.addColorStop(0, `rgba(255,255,255,${step.alpha})`);
      grad.addColorStop(0.35, `rgba(255,255,255,${step.alpha * 0.92})`);
      grad.addColorStop(0.75, `rgba(255,255,255,${step.alpha * 0.42})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');

      maskCtx.fillStyle = grad;
      maskCtx.beginPath();
      maskCtx.moveTo(-14, -8);
      maskCtx.arc(0, 0, beamLen, -step.spread, step.spread);
      maskCtx.closePath();
      maskCtx.fill();
    }
    maskCtx.restore();

    // Composite lit original arm skin inside the cone mask over the dimmed scene
    const lightCanvas = getScratchCanvas(w, h, 'light');
    const lightCtx = lightCanvas.getContext('2d')!;
    lightCtx.clearRect(0, 0, w, h);
    lightCtx.globalCompositeOperation = 'source-over';
    lightCtx.drawImage(assets.afterCanvas, 0, 0);

    // Warm golden tint on the lit skin
    lightCtx.globalCompositeOperation = 'soft-light';
    lightCtx.fillStyle = `rgba(${beamR}, ${beamG}, ${beamB}, ${clamp(0.45 * intensity, 0, 0.85)})`;
    lightCtx.fillRect(0, 0, w, h);

    // Mask lit arm by feathered beam cone
    lightCtx.globalCompositeOperation = 'destination-in';
    lightCtx.drawImage(maskCanvas, 0, 0);

    ctx.save();
    ctx.globalAlpha = clamp(0.85 * power + 0.15 * intensity, 0, 1);
    ctx.drawImage(lightCanvas, 0, 0);
    ctx.restore();

    // 4c. Atmospheric Volumetric Light Beam (screen blend)
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.translate(bulbX, bulbY);
    ctx.rotate(beamAngle);

    const volLayers = [
      { spread: coneHalfAngle * 0.96, len: beamLen * 0.96, alpha: 0.20 * intensity },
      { spread: coneHalfAngle * 0.58, len: beamLen * 0.82, alpha: 0.24 * intensity },
      { spread: coneHalfAngle * 0.26, len: beamLen * 0.62, alpha: 0.22 * intensity },
    ];

    for (const layer of volLayers) {
      const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, layer.len);
      grad.addColorStop(0, `rgba(${coreR}, ${coreG}, ${coreB}, ${clamp(layer.alpha * 1.4, 0, 0.9)})`);
      grad.addColorStop(0.28, `rgba(${beamR}, ${beamG}, ${beamB}, ${clamp(layer.alpha, 0, 0.85)})`);
      grad.addColorStop(0.75, `rgba(${beamR}, ${beamG}, ${beamB}, ${clamp(layer.alpha * 0.28, 0, 0.5)})`);
      grad.addColorStop(1, `rgba(${beamR}, ${beamG}, ${beamB}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.arc(0, 0, layer.len, -layer.spread, layer.spread);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 4d. Bright Incandescent Bulb Core & Inner Lampshade Rim Reflection
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    // Tilted ellipse matching the lampshade opening
    ctx.translate(bulbX, bulbY);
    ctx.rotate(0.23);
    const bulbHalo = ctx.createRadialGradient(0, -3, 2, 0, 0, w * 0.068);
    bulbHalo.addColorStop(0, `rgba(255, 253, 244, ${clamp(0.96 * intensity, 0, 1)})`);
    bulbHalo.addColorStop(0.22, `rgba(${coreR}, ${coreG}, ${coreB}, ${clamp(0.88 * intensity, 0, 1)})`);
    bulbHalo.addColorStop(0.55, `rgba(${beamR}, ${beamG}, ${beamB}, ${clamp(0.42 * intensity, 0, 0.8)})`);
    bulbHalo.addColorStop(1, `rgba(${beamR}, ${beamG}, ${beamB}, 0)`);

    ctx.fillStyle = bulbHalo;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.068, h * 0.028, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tight filament hot-spot right at the bulb glass
    const filament = ctx.createRadialGradient(0, -4, 1, 0, -4, w * 0.024);
    filament.addColorStop(0, `rgba(255, 255, 255, ${clamp(0.98 * power, 0, 1)})`);
    filament.addColorStop(0.5, `rgba(255, 244, 200, ${clamp(0.72 * intensity, 0, 0.95)})`);
    filament.addColorStop(1, 'rgba(255, 220, 140, 0)');
    ctx.fillStyle = filament;
    ctx.beginPath();
    ctx.arc(0, -4, w * 0.024, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4e. Subtle drifting warm dust motes inside the lit air cone
    if (power > 0.35) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const mote of DUST_MOTES) {
        const drift = (lightElapsed * mote.speed + mote.seed) % 1;
        const dist = lerp(0.08, 0.72, (mote.dist + drift * 0.18) % 0.75) * beamLen;
        const ang =
          beamAngle +
          mote.angleOffset +
          Math.sin(lightElapsed * 1.4 + mote.seed) * 0.05;
        const mx = bulbX + Math.cos(ang) * dist;
        const my = bulbY + Math.sin(ang) * dist;
        const moteAlpha =
          Math.sin(lightElapsed * 2.2 + mote.seed * 3) * 0.5 + 0.5;
        ctx.fillStyle = `rgba(${coreR}, ${coreG}, ${coreB}, ${
          moteAlpha * 0.36 * power * clamp(intensity, 0.4, 1.3)
        })`;
        ctx.beginPath();
        ctx.arc(mx, my, mote.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  ctx.restore();
}
