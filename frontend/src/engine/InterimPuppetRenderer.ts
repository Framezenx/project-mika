import type {
  CharacterParameters,
  CharacterSettings,
  LayerLoadReport,
  RendererStatus
} from '../types/character';
import type { ICharacterRenderer } from './CharacterRenderer';
import { MIKA_RIG } from './mikaRigCalibration';
import { clamp } from '../core/SpringSolver';

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  phase: number;
  alpha: number;
}

const RUNTIME_PART_NAMES = [
  '13_twin_tails',
  '16_front_bangs',
  '08_crossbody_strap'
] as const;

type RuntimePartKey = (typeof RUNTIME_PART_NAMES)[number];

/**
 * Milestone 02 Interim Layered 2D Puppet Renderer (Simulated).
 *
 * Uses the transparent full-character PNG (`mika-relaxed-transparent.png`) plus
 * separated hair/accessory accent layers (`public/assets/character/parts/*.png`),
 * shoulder-pivoted full arms, calibrated facial expressions (including laughing arcs
 * and angry narrowed lids), hair/strap secondary physics, and robust asset error handling.
 */
export class InterimPuppetRenderer implements ICharacterRenderer {
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;

  private rawImage: HTMLImageElement | null = null;
  private bodyCanvas: HTMLCanvasElement | null = null;
  private leftArmCanvas: HTMLCanvasElement | null = null;
  private rightArmCanvas: HTMLCanvasElement | null = null;
  private extraParts = new Map<RuntimePartKey, HTMLImageElement>();
  private isLoaded = false;
  private loadError: string | null = null;

  private particles: Particle[] = [];
  private status: RendererStatus;

  constructor(
    private readonly transparentImageUrl = './assets/mika-relaxed-transparent.png',
    private readonly partsBaseUrl = './assets/character/parts',
    live2dReason = 'Using Milestone 02 interim layered 2D puppet renderer until Live2D Cubism Core & rigged .moc3 model are added.'
  ) {
    this.status = {
      backend: 'interim-puppet',
      label: 'Interim 2D Layered Puppet (Simulated)',
      isSimulated: true,
      live2dCoreDetected: false,
      live2dModelDetected: false,
      reason: live2dReason
    };

    for (let i = 0; i < 20; i++) {
      this.particles.push({
        x: Math.random(),
        y: Math.random(),
        r: 1.1 + Math.random() * 2.2,
        vy: 0.009 + Math.random() * 0.018,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.14 + Math.random() * 0.28
      });
    }
  }

  async mount(container: HTMLElement): Promise<RendererStatus> {
    this.container = container;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mika-canvas';
    this.ctx = this.canvas.getContext('2d');
    container.innerHTML = '';
    container.appendChild(this.canvas);
    this.resize();

    await this.loadCharacterAssets();
    return this.getStatus();
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load asset: ${url}`));
      img.src = url;
    });
  }

  private async loadCharacterAssets(): Promise<void> {
    const failedAssets: string[] = [];
    let loadedCount = 0;

    try {
      const baseImg = await this.loadImage(this.transparentImageUrl);
      this.rawImage = baseImg;
      this.extractArmLayers(baseImg);
      this.isLoaded = true;
      loadedCount++;
    } catch (err) {
      this.loadError = err instanceof Error ? err.message : 'Failed to load MIKA artwork.';
      failedAssets.push(this.transparentImageUrl);
    }

    // Load optional independent hair/strap accent layers for secondary parallax motion
    await Promise.all(
      RUNTIME_PART_NAMES.map(async (name) => {
        const url = `${this.partsBaseUrl}/${name}.png`;
        try {
          const img = await this.loadImage(url);
          this.extraParts.set(name, img);
          loadedCount++;
        } catch {
          failedAssets.push(url);
        }
      })
    );

    const layerReport: LayerLoadReport = {
      mode: this.extraParts.size > 0 ? 'layered-parts' : 'single-transparent-fallback',
      loadedCount,
      totalRequested: 1 + RUNTIME_PART_NAMES.length,
      failedAssets
    };
    this.status.layerReport = layerReport;
  }

  private extractArmLayers(img: HTMLImageElement): void {
    const w = img.naturalWidth;
    const h = img.naturalHeight;

    const tracePoly = (c: CanvasRenderingContext2D, poly: readonly (readonly [number, number])[]) => {
      c.beginPath();
      poly.forEach(([nx, ny], idx) => {
        if (idx === 0) c.moveTo(nx * w, ny * h);
        else c.lineTo(nx * w, ny * h);
      });
      c.closePath();
    };

    const cutArm = (poly: readonly (readonly [number, number])[]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      if (g) {
        g.save();
        tracePoly(g, poly);
        g.clip();
        g.drawImage(img, 0, 0);
        g.restore();
      }
      return c;
    };

    this.leftArmCanvas = cutArm(MIKA_RIG.leftHand.polygon);
    this.rightArmCanvas = cutArm(MIKA_RIG.rightHand.polygon);

    const body = document.createElement('canvas');
    body.width = w;
    body.height = h;
    const bg = body.getContext('2d');
    if (bg) {
      bg.drawImage(img, 0, 0);
      bg.save();
      bg.globalCompositeOperation = 'destination-out';
      tracePoly(bg, MIKA_RIG.leftHand.erasePolygon);
      bg.fill();
      tracePoly(bg, MIKA_RIG.rightHand.erasePolygon);
      bg.fill();
      bg.restore();
    }
    this.bodyCanvas = body;
  }

  resize(): void {
    if (!this.canvas || !this.container) return;
    const rect = this.container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  render(params: CharacterParameters, settings: CharacterSettings, elapsedSec: number): void {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    ctx.clearRect(0, 0, cw, ch);
    this.drawStudioBackdrop(ctx, cw, ch, params, settings, elapsedSec);

    if (this.loadError) {
      ctx.fillStyle = '#fca5a5';
      ctx.font = `${14 * dpr}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`Asset Error: ${this.loadError}`, cw / 2, ch / 2);
      return;
    }

    if (!this.isLoaded || !this.rawImage) {
      ctx.fillStyle = 'rgba(216, 198, 255, 0.78)';
      ctx.font = `${14 * dpr}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Loading MIKA character layers...', cw / 2, ch / 2);
      return;
    }

    const aspect = this.rawImage.naturalWidth / this.rawImage.naturalHeight;
    const isCompact = settings.layoutMode === 'compact';
    const drawH = ch * (isCompact ? 1.12 : 0.94);
    const drawW = drawH * aspect;
    const baseX = (cw - drawW) * 0.5;
    const baseY = isCompact ? ch * 0.04 : ch * 0.055;

    const breathOff = params.ParamBreath - 0.5;
    const scaleY = 1 + breathOff * 0.015;
    const scaleX = 1 - breathOff * 0.004;
    const swayX = (params.ParamBodyAngleX * 1.15 + params.ParamAngleX * 0.40) * dpr;
    const swayY = (params.ParamAngleY * -0.45 - params.ParamBodyAngleY * 1.1 - breathOff * 4.8) * dpr;
    const tiltRad = params.ParamAngleZ * 0.0035 + params.ParamBodyAngleZ * 0.0018;

    const pivotX = baseX + drawW * MIKA_RIG.hipsAnchor.x;
    const pivotY = baseY + drawH * MIKA_RIG.hipsAnchor.y;

    ctx.save();
    ctx.translate(pivotX + swayX, pivotY + swayY);
    ctx.rotate(tiltRad);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-pivotX, -pivotY);

    const drawArm = (armSrc: HTMLCanvasElement, pivot: { x: number; y: number }, val: number, outwardSign: number) => {
      const px = baseX + drawW * pivot.x;
      const py = baseY + drawH * pivot.y;
      const rot = val * 0.24 * outwardSign;
      const liftY = -Math.max(0, val) * drawH * 0.008;
      ctx.save();
      ctx.translate(px, py + liftY);
      ctx.rotate(rot);
      ctx.translate(-px, -py);
      if (settings.lavenderRimLight) {
        ctx.shadowColor = `rgba(182, 146, 255, ${0.24 + params.ParamSparkle * 0.2})`;
        ctx.shadowBlur = 20 * dpr;
      }
      ctx.drawImage(armSrc, baseX, baseY, drawW, drawH);
      ctx.restore();
    };

    // 1. Secondary twin-tails subtle parallax sway behind torso/neck
    const twinTails = this.extraParts.get('13_twin_tails');
    if (twinTails) {
      ctx.save();
      ctx.translate(params.ParamHairBack * 2.8 * dpr, Math.abs(params.ParamHairBack) * 1.2 * dpr);
      ctx.drawImage(twinTails, baseX, baseY, drawW, drawH);
      ctx.restore();
    }

    // 2. Right arm behind torso
    if (this.rightArmCanvas) {
      drawArm(this.rightArmCanvas, MIKA_RIG.rightHand.pivot, params.ParamHandR, -1);
    }

    // 3. Main body & head silhouette
    const bodySrc = this.bodyCanvas ?? this.rawImage;
    if (settings.lavenderRimLight) {
      ctx.save();
      ctx.shadowColor = `rgba(182, 146, 255, ${0.30 + params.ParamSparkle * 0.22})`;
      ctx.shadowBlur = 26 * dpr;
      ctx.shadowOffsetY = 4 * dpr;
      ctx.drawImage(bodySrc, baseX, baseY, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(bodySrc, baseX, baseY, drawW, drawH);
    }

    // 4. Left arm in front of torso
    if (this.leftArmCanvas) {
      drawArm(this.leftArmCanvas, MIKA_RIG.leftHand.pivot, params.ParamHandL, 1);
    }

    // 5. Calibrated facial expressions (blush, eyes, brows, mouth)
    this.drawCheekBlush(ctx, baseX, baseY, drawW, drawH, params);
    this.drawSimulatedEyes(ctx, baseX, baseY, drawW, drawH, params);
    this.drawSimulatedBrows(ctx, baseX, baseY, drawW, drawH, params);
    this.drawSimulatedMouth(ctx, baseX, baseY, drawW, drawH, params);

    // 6. Subtle front bangs hair physics overlay
    const frontBangs = this.extraParts.get('16_front_bangs');
    if (frontBangs && Math.abs(params.ParamHairFront) > 0.04) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.translate(params.ParamHairFront * 2.0 * dpr, 0);
      ctx.drawImage(frontBangs, baseX, baseY, drawW, drawH);
      ctx.restore();
    }

    // 7. Expressive sparkles for excited/laughing/curious
    if (params.ParamSparkle > 0.1) {
      this.drawSparkles(ctx, baseX, baseY, drawW, drawH, params.ParamSparkle, elapsedSec);
    }

    ctx.restore();
  }

  private drawStudioBackdrop(
    ctx: CanvasRenderingContext2D,
    cw: number,
    ch: number,
    params: CharacterParameters,
    settings: CharacterSettings,
    elapsedSec: number
  ): void {
    const grad = ctx.createRadialGradient(cw * 0.5, ch * 0.34, cw * 0.04, cw * 0.5, ch * 0.45, Math.max(cw, ch) * 0.78);
    const glowBoost = settings.lavenderRimLight ? 0.24 + params.ParamSparkle * 0.09 : 0.10;
    grad.addColorStop(0, `rgba(154, 118, 245, ${glowBoost})`);
    grad.addColorStop(0.45, 'rgba(34, 24, 62, 0.78)');
    grad.addColorStop(1, 'rgba(11, 9, 20, 1)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    for (const p of this.particles) {
      const py = ((p.y - elapsedSec * p.vy) % 1 + 1) % 1;
      const px = p.x + Math.sin(elapsedSec * 0.7 + p.phase) * 0.015;
      const twinkle = 0.55 + 0.45 * Math.sin(elapsedSec * 1.9 + p.phase);
      ctx.beginPath();
      ctx.fillStyle = `rgba(212, 186, 255, ${p.alpha * twinkle})`;
      ctx.arc(px * cw, py * ch, p.r * (cw / 420), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCheekBlush(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    dw: number,
    dh: number,
    params: CharacterParameters
  ): void {
    const extraBlush = clamp((params.ParamCheek - 0.25) * 0.92, 0, 0.78);
    if (extraBlush <= 0.02) return;

    for (const c of [MIKA_RIG.leftCheek, MIKA_RIG.rightCheek]) {
      const cx = bx + dw * c.cx;
      const cy = by + dh * c.cy;
      const rx = dw * c.rx;
      const ry = dh * c.ry;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      rg.addColorStop(0, `rgba(255, 128, 162, ${extraBlush * 0.65})`);
      rg.addColorStop(0.65, `rgba(255, 145, 178, ${extraBlush * 0.26})`);
      rg.addColorStop(1, 'rgba(255, 145, 178, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSimulatedEyes(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    dw: number,
    dh: number,
    params: CharacterParameters
  ): void {
    const isAngry = params.ParamBrowLAngle > 0.55 && params.ParamBrowLY < -0.35;
    const eyes = [
      { spec: MIKA_RIG.leftEye, open: params.ParamEyeLOpen, smile: params.ParamEyeLSmile, sign: 1 },
      { spec: MIKA_RIG.rightEye, open: params.ParamEyeROpen, smile: params.ParamEyeRSmile, sign: -1 }
    ];

    for (const { spec, open, smile, sign } of eyes) {
      const cx = bx + dw * spec.cx;
      const cy = by + dh * spec.cy;
      const rx = dw * spec.rx;
      const ry = dh * spec.ry;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(spec.tiltRad);

      if (open > 0.45) {
        const gx = params.ParamEyeBallX * rx * 0.24;
        const gy = -params.ParamEyeBallY * ry * 0.22;
        ctx.fillStyle = `rgba(255, 255, 255, ${clamp((open - 0.45) * 0.9, 0, 0.72)})`;
        ctx.beginPath();
        ctx.arc(gx - rx * 0.14, gy - ry * 0.22, rx * 0.12, 0, Math.PI * 2);
        ctx.fill();
      }

      const closeRatio = clamp(1 - open, 0, 1);
      if (closeRatio > 0.03) {
        const coverHeight = ry * 2.35 * closeRatio;
        ctx.beginPath();
        ctx.ellipse(0, -ry * 1.12 + coverHeight * 0.5, rx * 1.1, coverHeight * 0.62, 0, 0, Math.PI * 2);
        ctx.fillStyle = MIKA_RIG.skinHex;
        ctx.fill();

        const lashY = -ry * 0.95 + coverHeight * 0.88;
        ctx.beginPath();
        if (smile > 0.7 && closeRatio > 0.65) {
          // Joyful laughing curved arc (^ ^)
          ctx.moveTo(-rx * 0.95, lashY + ry * 0.15);
          ctx.quadraticCurveTo(0, lashY - ry * 0.65, rx * 0.95, lashY + ry * 0.15);
        } else if (isAngry) {
          // Sharp furrowed upper lid
          const slope = ry * 0.36 * sign;
          ctx.moveTo(-rx * 0.95, lashY - slope);
          ctx.lineTo(rx * 0.95, lashY + slope);
        } else {
          const curveDip = smile > 0.45 && closeRatio > 0.65 ? -ry * 0.42 : ry * 0.26;
          ctx.moveTo(-rx * 0.95, lashY);
          ctx.quadraticCurveTo(0, lashY + curveDip, rx * 0.95, lashY);
        }
        ctx.strokeStyle = MIKA_RIG.lashHex;
        ctx.lineWidth = Math.max(1.8, dw * 0.0046);
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawSimulatedBrows(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    dw: number,
    dh: number,
    params: CharacterParameters
  ): void {
    const brows = [
      { spec: MIKA_RIG.leftBrow, yOff: params.ParamBrowLY, angle: params.ParamBrowLAngle, sign: 1 },
      { spec: MIKA_RIG.rightBrow, yOff: params.ParamBrowRY, angle: params.ParamBrowRAngle, sign: -1 }
    ];

    for (const { spec, yOff, angle, sign } of brows) {
      const intensity = clamp(Math.abs(yOff) + Math.abs(angle), 0, 1);
      if (intensity < 0.14) continue;

      const cx = bx + dw * spec.cx;
      const cy = by + dh * (spec.cy - yOff * 0.009);
      const hw = dw * spec.halfW;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle * 0.26 * sign);
      ctx.strokeStyle = `rgba(54, 38, 45, ${clamp(intensity * 0.65, 0, 0.78)})`;
      ctx.lineWidth = Math.max(1.5, dw * 0.0034);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-hw * 0.72, 0);
      ctx.quadraticCurveTo(0, -hw * 0.14, hw * 0.72, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSimulatedMouth(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    dw: number,
    dh: number,
    params: CharacterParameters
  ): void {
    const cx = bx + dw * MIKA_RIG.mouth.cx;
    const cy = by + dh * MIKA_RIG.mouth.cy;
    const rx = dw * MIKA_RIG.mouth.rx;
    const ry = dh * MIKA_RIG.mouth.ry;

    const openY = clamp(params.ParamMouthOpenY, 0, 1);
    const form = clamp(params.ParamMouthForm, -1, 1);

    ctx.save();
    ctx.translate(cx, cy);

    ctx.fillStyle = MIKA_RIG.skinHex;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * 1.18, ry * 1.24, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = MIKA_RIG.lashHex;
    ctx.lineWidth = Math.max(1.4, dw * 0.0029);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (openY < 0.12) {
      const curveY = form * ry * 0.65;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.78, -curveY * 0.25);
      ctx.quadraticCurveTo(0, curveY, rx * 0.78, -curveY * 0.25);
      ctx.stroke();
    } else {
      const wScale = form < -0.2 ? 0.74 : 0.86 + form * 0.24;
      const hScale = clamp(openY * 1.28, 0.26, 1.22);
      const mw = rx * wScale;
      const mh = ry * hScale;

      ctx.beginPath();
      if (form >= -0.05) {
        ctx.moveTo(-mw, -mh * 0.35);
        ctx.quadraticCurveTo(0, -mh * (0.55 - form * 0.15), mw, -mh * 0.35);
        ctx.quadraticCurveTo(mw * 0.92, mh * 0.98, 0, mh * 1.02);
        ctx.quadraticCurveTo(-mw * 0.92, mh * 0.98, -mw, -mh * 0.35);
      } else {
        ctx.ellipse(0, 0, mw * 0.76, mh * 0.9, 0, 0, Math.PI * 2);
      }
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, -mh, 0, mh);
      fillGrad.addColorStop(0, MIKA_RIG.mouthDeepHex);
      fillGrad.addColorStop(0.45, MIKA_RIG.mouthInnerHex);
      fillGrad.addColorStop(1, '#f4b7ae');
      ctx.fillStyle = fillGrad;
      ctx.fill();
      ctx.stroke();

      // Subtle upper teeth highlight when laughing / wide smile
      if (openY > 0.55 && form > 0.6) {
        ctx.fillStyle = 'rgba(255, 252, 250, 0.9)';
        ctx.beginPath();
        ctx.roundRect(-mw * 0.62, -mh * 0.32, mw * 1.24, mh * 0.28, 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawSparkles(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    dw: number,
    dh: number,
    intensity: number,
    elapsedSec: number
  ): void {
    const spots = [
      { x: 0.26, y: 0.11, s: 1.0, phase: 0 },
      { x: 0.71, y: 0.14, s: 0.85, phase: 1.7 },
      { x: 0.68, y: 0.26, s: 0.65, phase: 3.1 }
    ];

    for (const sp of spots) {
      const pulse = 0.55 + 0.45 * Math.sin(elapsedSec * 4.2 + sp.phase);
      const sx = bx + dw * sp.x;
      const sy = by + dh * sp.y + Math.sin(elapsedSec * 1.8 + sp.phase) * 3.5;
      const r = dw * 0.017 * sp.s * pulse;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = `rgba(232, 212, 255, ${intensity * pulse * 0.9})`;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(r * 0.18, -r * 0.18, r, 0);
      ctx.quadraticCurveTo(r * 0.18, r * 0.18, 0, r);
      ctx.quadraticCurveTo(-r * 0.18, r * 0.18, -r, 0);
      ctx.quadraticCurveTo(-r * 0.18, -r * 0.18, 0, -r);
      ctx.fill();
      ctx.restore();
    }
  }

  getStatus(): RendererStatus {
    return { ...this.status };
  }

  dispose(): void {
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
    this.ctx = null;
    this.container = null;
  }
}
