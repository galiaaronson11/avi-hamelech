import bareArmUrl from '../assets/images/arm_before_bare_1796212639954.jpg';
import noVeinArmUrl from '../assets/images/arm_no_vein_1796213407198.jpg';

export const ORIGINAL_PHOTO_URL = '/assets/aistudio/DSC07969_54663300.jpeg';
export const BARE_ARM_URL = bareArmUrl;
export const NO_VEIN_ARM_URL = noVeinArmUrl;

export const CANVAS_WIDTH = 1080;
export const CANVAS_HEIGHT = 1920;

export interface LampMetrics {
  /** Bottom-center anchor of the lamp base in canvas pixels */
  pivotX: number;
  pivotY: number;
  /** Center of the bulb inside the lampshade in canvas pixels */
  bulbX: number;
  bulbY: number;
  /** Direction angle (radians) the lampshade cone points toward */
  beamAngle: number;
  /** Bounding box of the extracted lamp sprite in canvas pixels */
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
}

export interface TattooSceneAssets {
  width: number;
  height: number;
  /** Full original photograph (with lamp tattoo) rendered at 1080x1920 */
  afterCanvas: HTMLCanvasElement;
  /** Seamlessly patched bare arm (before lamp tattoo) at 1080x1920 */
  beforeCanvas: HTMLCanvasElement;
  /** Isolated fine-line lamp tattoo sprite (without ground cast shadow) */
  lampSprite: HTMLCanvasElement;
  /** Isolated original cast shadow sprite on the skin */
  shadowSprite: HTMLCanvasElement;
  metrics: LampMetrics;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    try {
      const resolved = new URL(src, window.location.href);
      if (resolved.origin !== window.location.origin) {
        img.crossOrigin = 'anonymous';
      }
    } catch {
      // Keep default same-origin credentials mode
    }
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Finds the sub-region alignment (dx, dy, scale) of `candidate` onto `reference`
 * using stable skin & tattoo landmarks outside the lamp patch (the paintbrushes jar and 222).
 */
function findBestAlignment(
  refCanvas: HTMLCanvasElement,
  candImg: HTMLImageElement,
  w: number,
  h: number
): { dx: number; dy: number; scale: number } {
  const proxyW = 270;
  const proxyH = 480;

  const refProxy = createCanvas(proxyW, proxyH);
  const refCtx = refProxy.getContext('2d')!;
  refCtx.drawImage(refCanvas, 0, 0, proxyW, proxyH);
  const refData = refCtx.getImageData(0, 0, proxyW, proxyH).data;

  const candProxy = createCanvas(proxyW, proxyH);
  const candCtx = candProxy.getContext('2d')!;

  // Landmark window covering paintbrushes jar & lower forearm skin (stable in both images)
  const rx0 = Math.floor(proxyW * 0.22);
  const rx1 = Math.floor(proxyW * 0.56);
  const ry0 = Math.floor(proxyH * 0.66);
  const ry1 = Math.floor(proxyH * 0.90);

  let bestScore = Number.POSITIVE_INFINITY;
  let bestDx = 0;
  let bestDy = 0;
  let bestScale = 1.0;

  // Aspect ratio compensation baseline
  const refAspect = w / h;
  const candAspect = candImg.naturalWidth / candImg.naturalHeight;
  const baseScaleX = candAspect / refAspect;

  for (let scaleOffset = -0.015; scaleOffset <= 0.015; scaleOffset += 0.005) {
    const sc = 1 + scaleOffset;
    const drawW = proxyW * baseScaleX * sc;
    const drawH = proxyH * sc;

    for (let dy = -6; dy <= 6; dy += 1.5) {
      for (let dx = -6; dx <= 6; dx += 1.5) {
        candCtx.clearRect(0, 0, proxyW, proxyH);
        const ox = (proxyW - drawW) * 0.5 + dx;
        const oy = (proxyH - drawH) * 0.5 + dy;
        candCtx.drawImage(candImg, ox, oy, drawW, drawH);

        const cData = candCtx.getImageData(0, 0, proxyW, proxyH).data;
        let err = 0;
        let count = 0;

        for (let y = ry0; y < ry1; y += 2) {
          for (let x = rx0; x < rx1; x += 2) {
            const idx = (y * proxyW + x) * 4;
            const dr = refData[idx] - cData[idx];
            const dg = refData[idx + 1] - cData[idx + 1];
            const db = refData[idx + 2] - cData[idx + 2];
            err += dr * dr + dg * dg + db * db;
            count++;
          }
        }

        const mse = err / Math.max(1, count);
        if (mse < bestScore) {
          bestScore = mse;
          bestDx = (dx / proxyW) * w;
          bestDy = (dy / proxyH) * h;
          bestScale = sc;
        }
      }
    }
  }

  return { dx: bestDx, dy: bestDy, scale: bestScale };
}

/**
 * Fallback bare-skin patch generator if the edited bare-arm image cannot be loaded.
 */
function synthesizeFallbackBarePatch(
  afterCtx: CanvasRenderingContext2D,
  beforeCtx: CanvasRenderingContext2D,
  w: number,
  h: number
) {
  const patchX0 = Math.floor(w * 0.30);
  const patchX1 = Math.floor(w * 0.60);
  const patchY0 = Math.floor(h * 0.37);
  const patchY1 = Math.floor(h * 0.59);

  const imgData = afterCtx.getImageData(0, 0, w, h);
  const outData = beforeCtx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const dst = outData.data;

  // Horizontally sample clean skin strips just left and right of the lamp
  for (let y = patchY0; y <= patchY1; y++) {
    const leftIdx = (y * w + (patchX0 - 8)) * 4;
    const rightIdx = (y * w + (patchX1 + 8)) * 4;
    for (let x = patchX0; x <= patchX1; x++) {
      const t = (x - patchX0) / (patchX1 - patchX0);
      const idx = (y * w + x) * 4;
      const cx = (x - w * 0.455) / (w * 0.145);
      const cy = (y - h * 0.482) / (h * 0.105);
      const mask = Math.max(0, 1 - smoothstep(0.65, 1.0, Math.hypot(cx, cy)));

      const rEst = src[leftIdx] * (1 - t) + src[rightIdx] * t;
      const gEst = src[leftIdx + 1] * (1 - t) + src[rightIdx + 1] * t;
      const bEst = src[leftIdx + 2] * (1 - t) + src[rightIdx + 2] * t;

      dst[idx] = Math.round(src[idx] * (1 - mask) + rEst * mask);
      dst[idx + 1] = Math.round(src[idx + 1] * (1 - mask) + gEst * mask);
      dst[idx + 2] = Math.round(src[idx + 2] * (1 - mask) + bEst * mask);
    }
  }

  beforeCtx.putImageData(outData, 0, 0);
}

export async function prepareTattooSceneAssets(): Promise<TattooSceneAssets> {
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  const afterImg = await loadImage(ORIGINAL_PHOTO_URL);

  const afterCanvas = createCanvas(w, h);
  const afterCtx = afterCanvas.getContext('2d')!;
  // Cover-fit original photo into exact 1080x1920
  const srcAspect = afterImg.naturalWidth / afterImg.naturalHeight;
  const dstAspect = w / h;
  let drawW = w;
  let drawH = h;
  if (srcAspect > dstAspect) {
    drawH = h;
    drawW = h * srcAspect;
  } else {
    drawW = w;
    drawH = w / srcAspect;
  }
  afterCtx.drawImage(afterImg, (w - drawW) * 0.5, (h - drawH) * 0.5, drawW, drawH);

  // Remove the blue vein on the upper forearm while preserving 100% of the lamp, 222, brushes, and sleeve
  try {
    const noVeinImg = await loadImage(NO_VEIN_ARM_URL);
    const { dx: vDx, dy: vDy, scale: vScale } = findBestAlignment(afterCanvas, noVeinImg, w, h);

    const alignedNoVein = createCanvas(w, h);
    const alignedNoVeinCtx = alignedNoVein.getContext('2d')!;
    const nvAspect = noVeinImg.naturalWidth / noVeinImg.naturalHeight;
    const nvDrawW = w * (nvAspect / (w / h)) * vScale;
    const nvDrawH = h * vScale;
    alignedNoVeinCtx.drawImage(
      noVeinImg,
      (w - nvDrawW) * 0.5 + vDx,
      (h - nvDrawH) * 0.5 + vDy,
      nvDrawW,
      nvDrawH
    );

    const vx0 = 0;
    const vx1 = Math.floor(w * 0.45);
    const vy0 = Math.floor(h * 0.21);
    const vy1 = Math.floor(h * 0.50);

    const baseData = afterCtx.getImageData(0, 0, w, h);
    const nvData = alignedNoVeinCtx.getImageData(0, 0, w, h);
    const bPx = baseData.data;
    const nPx = nvData.data;

    // Upper-left forearm vein region (below maroon sleeve, above 222 and left/above of the lamp)
    const vCx = w * 0.185;
    const vCy = h * 0.345;
    const vRx = w * 0.235;
    const vRy = h * 0.125;
    const cosA = Math.cos(-0.22);
    const sinA = Math.sin(-0.22);

    let sAR = 0, sAG = 0, sAB = 0;
    let sNR = 0, sNG = 0, sNB = 0;
    let vRingCount = 0;

    for (let y = vy0; y <= vy1; y += 2) {
      for (let x = vx0; x <= vx1; x += 2) {
        const dx = x - vCx;
        const dy = y - vCy;
        const rx = (dx * cosA - dy * sinA) / vRx;
        const ry = (dx * sinA + dy * cosA) / vRy;
        const r = Math.hypot(rx, ry);
        // Avoid sampling sleeve or lamp in perimeter ring
        const rLamp = Math.hypot((x - w * 0.445) / (w * 0.135), (y - h * 0.46) / (h * 0.085));
        if (r >= 0.92 && r <= 1.25 && y > h * 0.235 && rLamp > 1.05) {
          const idx = (y * w + x) * 4;
          sAR += bPx[idx];
          sAG += bPx[idx + 1];
          sAB += bPx[idx + 2];
          sNR += nPx[idx];
          sNG += nPx[idx + 1];
          sNB += nPx[idx + 2];
          vRingCount++;
        }
      }
    }

    const vGainR = vRingCount > 0 ? sAR / Math.max(1, sNR) : 1;
    const vGainG = vRingCount > 0 ? sAG / Math.max(1, sNG) : 1;
    const vGainB = vRingCount > 0 ? sAB / Math.max(1, sNB) : 1;

    for (let y = vy0; y <= vy1; y++) {
      for (let x = vx0; x <= vx1; x++) {
        const dx = x - vCx;
        const dy = y - vCy;
        const rx = (dx * cosA - dy * sinA) / vRx;
        const ry = (dx * sinA + dy * cosA) / vRy;
        const r = Math.hypot(rx, ry);
        if (r < 1.22) {
          // Keep original pixels near the lamp tattoo and maroon sleeve edge untouched
          const rLamp = Math.hypot((x - w * 0.445) / (w * 0.135), (y - h * 0.46) / (h * 0.085));
          const lampKeep = smoothstep(0.92, 1.20, rLamp);
          // Maroon sleeve hem slopes slightly upward from left (~0.228*H) to center (~0.212*H)
          const sleeveLimit = h * (0.230 - 0.05 * (x / w));
          const sleeveKeep = smoothstep(sleeveLimit, sleeveLimit + h * 0.016, y);

          const baseWeight = r <= 0.78 ? 1.0 : 1 - smoothstep(0.78, 1.22, r);
          const weight = baseWeight * lampKeep * sleeveKeep;
          if (weight > 0.005) {
            const idx = (y * w + x) * 4;
            const cR = Math.min(255, nPx[idx] * vGainR);
            const cG = Math.min(255, nPx[idx + 1] * vGainG);
            const cB = Math.min(255, nPx[idx + 2] * vGainB);

            bPx[idx] = Math.round(bPx[idx] * (1 - weight) + cR * weight);
            bPx[idx + 1] = Math.round(bPx[idx + 1] * (1 - weight) + cG * weight);
            bPx[idx + 2] = Math.round(bPx[idx + 2] * (1 - weight) + cB * weight);
          }
        }
      }
    }

    afterCtx.putImageData(baseData, 0, 0);
  } catch {
    // Proceed with original image if vein-free plate fails to load
  }

  // Build pixel-locked bare arm canvas
  const beforeCanvas = createCanvas(w, h);
  const beforeCtx = beforeCanvas.getContext('2d')!;
  beforeCtx.drawImage(afterCanvas, 0, 0);

  let bareLoaded = false;
  try {
    const bareImg = await loadImage(BARE_ARM_URL);
    const { dx, dy, scale } = findBestAlignment(afterCanvas, bareImg, w, h);

    const alignedBare = createCanvas(w, h);
    const alignedCtx = alignedBare.getContext('2d')!;
    const bareAspect = bareImg.naturalWidth / bareImg.naturalHeight;
    const bDrawW = w * (bareAspect / (w / h)) * scale;
    const bDrawH = h * scale;
    alignedCtx.drawImage(
      bareImg,
      (w - bDrawW) * 0.5 + dx,
      (h - bDrawH) * 0.5 + dy,
      bDrawW,
      bDrawH
    );

    // Blend bare-skin patch with 100% bare skin inside r <= 1.0 and feather strictly outside [1.0, 1.38]
    const px0 = Math.floor(w * 0.20);
    const px1 = Math.floor(w * 0.70);
    const py0 = Math.floor(h * 0.30);
    const py1 = Math.floor(h * 0.67);

    const afterData = afterCtx.getImageData(0, 0, w, h);
    const bareData = alignedCtx.getImageData(0, 0, w, h);
    const outData = beforeCtx.getImageData(0, 0, w, h);

    const aPx = afterData.data;
    const bPx = bareData.data;
    const oPx = outData.data;

    // Generous ellipse fully enclosing the entire lamp + cast shadow inside r <= 1.0
    const ellCx = w * 0.450;
    const ellCy = h * 0.485;
    const ellRx = w * 0.165;
    const ellRy = h * 0.125;

    // Sample perimeter ring strictly OUTSIDE the lamp (1.05 < r < 1.35) to match skin brightness/tint
    let sumAR = 0, sumAG = 0, sumAB = 0;
    let sumBR = 0, sumBG = 0, sumBB = 0;
    let ringCount = 0;

    for (let y = py0; y <= py1; y += 2) {
      for (let x = px0; x <= px1; x += 2) {
        const r = Math.hypot((x - ellCx) / ellRx, (y - ellCy) / ellRy);
        if (r >= 1.05 && r <= 1.35) {
          const idx = (y * w + x) * 4;
          sumAR += aPx[idx];
          sumAG += aPx[idx + 1];
          sumAB += aPx[idx + 2];
          sumBR += bPx[idx];
          sumBG += bPx[idx + 1];
          sumBB += bPx[idx + 2];
          ringCount++;
        }
      }
    }

    const gainR = ringCount > 0 ? sumAR / Math.max(1, sumBR) : 1;
    const gainG = ringCount > 0 ? sumAG / Math.max(1, sumBG) : 1;
    const gainB = ringCount > 0 ? sumAB / Math.max(1, sumBB) : 1;

    for (let y = py0; y <= py1; y++) {
      for (let x = px0; x <= px1; x++) {
        const r = Math.hypot((x - ellCx) / ellRx, (y - ellCy) / ellRy);
        if (r < 1.38) {
          const idx = (y * w + x) * 4;
          const weight = r <= 1.0 ? 1.0 : 1 - smoothstep(1.0, 1.38, r);
          const corrR = Math.min(255, bPx[idx] * gainR);
          const corrG = Math.min(255, bPx[idx + 1] * gainG);
          const corrB = Math.min(255, bPx[idx + 2] * gainB);

          oPx[idx] = Math.round(aPx[idx] * (1 - weight) + corrR * weight);
          oPx[idx + 1] = Math.round(aPx[idx + 1] * (1 - weight) + corrG * weight);
          oPx[idx + 2] = Math.round(aPx[idx + 2] * (1 - weight) + corrB * weight);
        }
      }
    }

    beforeCtx.putImageData(outData, 0, 0);
    bareLoaded = true;
  } catch {
    bareLoaded = false;
  }

  if (!bareLoaded) {
    synthesizeFallbackBarePatch(afterCtx, beforeCtx, w, h);
  }

  // Extract full lamp sprite & shadow sprite from the exact difference between afterCanvas and beforeCanvas
  const boxX = Math.floor(w * 0.300);
  const boxY = Math.floor(h * 0.375);
  const boxW = Math.floor(w * 0.300);
  const boxH = Math.floor(h * 0.215);

  const lampSprite = createCanvas(boxW, boxH);
  const lampCtx = lampSprite.getContext('2d')!;
  const lampImg = lampCtx.createImageData(boxW, boxH);

  const shadowSprite = createCanvas(boxW, boxH);
  const shadowCtx = shadowSprite.getContext('2d')!;
  const shadowImg = shadowCtx.createImageData(boxW, boxH);

  const afterBox = afterCtx.getImageData(boxX, boxY, boxW, boxH).data;
  const beforeBox = beforeCtx.getImageData(boxX, boxY, boxW, boxH).data;

  // Coordinates inside box separating the cast shadow on the left of the base
  const shadowMaxX = Math.floor(w * 0.464) - boxX;
  const shadowMinY = Math.floor(h * 0.548) - boxY;

  let baseSumX = 0;
  let baseCount = 0;
  let baseMaxY = 0;

  for (let y = 0; y < boxH; y++) {
    for (let x = 0; x < boxW; x++) {
      // Only extract ink inside the clean lamp region so far-edge skin noise stays transparent
      const gx = boxX + x;
      const gy = boxY + y;
      const rLamp = Math.hypot((gx - w * 0.450) / (w * 0.165), (gy - h * 0.485) / (h * 0.125));
      if (rLamp > 1.0) continue;

      const i = (y * boxW + x) * 4;
      const lumBefore = 0.299 * beforeBox[i] + 0.587 * beforeBox[i + 1] + 0.114 * beforeBox[i + 2];
      const lumAfter = 0.299 * afterBox[i] + 0.587 * afterBox[i + 1] + 0.114 * afterBox[i + 2];

      const diff = lumBefore - lumAfter;
      // Gentle feather threshold: captures every fine-line stroke and soft stippling without altering tone
      const inkAlpha = smoothstep(3, 15, diff);

      if (inkAlpha > 0.01) {
        // Exact multiplicative tattoo ratio (after / before) preserves 100% of original ink tone & softness
        const rRatio = Math.min(255, Math.round((255 * afterBox[i]) / Math.max(12, beforeBox[i])));
        const gRatio = Math.min(255, Math.round((255 * afterBox[i + 1]) / Math.max(12, beforeBox[i + 1])));
        const bRatio = Math.min(255, Math.round((255 * afterBox[i + 2]) / Math.max(12, beforeBox[i + 2])));
        const alphaByte = Math.round(inkAlpha * 255);

        const isCastShadow = x < shadowMaxX && y > shadowMinY;
        if (isCastShadow) {
          shadowImg.data[i] = rRatio;
          shadowImg.data[i + 1] = gRatio;
          shadowImg.data[i + 2] = bRatio;
          shadowImg.data[i + 3] = alphaByte;
        } else {
          lampImg.data[i] = rRatio;
          lampImg.data[i + 1] = gRatio;
          lampImg.data[i + 2] = bRatio;
          lampImg.data[i + 3] = alphaByte;

          // Track circular base pixels to calibrate exact bottom-center pivot
          if (y > shadowMinY - 4 && x > shadowMaxX && diff > 14) {
            baseSumX += x;
            baseCount++;
            if (y > baseMaxY) baseMaxY = y;
          }
        }
      }
    }
  }

  lampCtx.putImageData(lampImg, 0, 0);
  shadowCtx.putImageData(shadowImg, 0, 0);

  const calibratedPivotX =
    baseCount > 10 ? boxX + baseSumX / baseCount : Math.round(w * 0.516);
  const calibratedPivotY =
    baseCount > 10 ? boxY + baseMaxY : Math.round(h * 0.560);

  const metrics: LampMetrics = {
    pivotX: calibratedPivotX,
    pivotY: calibratedPivotY,
    bulbX: Math.round(w * 0.394),
    bulbY: Math.round(h * 0.451),
    // Lampshade opening aims down-left across the forearm toward the brushes jar
    beamAngle: (123 * Math.PI) / 180,
    boxX,
    boxY,
    boxW,
    boxH,
  };

  return {
    width: w,
    height: h,
    afterCanvas,
    beforeCanvas,
    lampSprite,
    shadowSprite,
    metrics,
  };
}
