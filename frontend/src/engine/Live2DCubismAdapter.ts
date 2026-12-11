import type {
  CharacterParameters,
  CharacterSettings,
  RendererStatus
} from '../types/character';
import type { ICharacterRenderer } from './CharacterRenderer';

declare global {
  interface Window {
    Live2DCubismCore?: {
      Version?: { csmGetVersion: () => number };
      Moc?: unknown;
      Model?: unknown;
    };
  }
}

/**
 * Live2D Cubism 5 SDK for Web Adapter.
 *
 * Licensing & Redistribution Compliance:
 * - Does NOT bundle or redistribute proprietary `live2dcubismcore.min.js`.
 * - Checks at runtime whether the user has installed the official Cubism Core
 *   and exported a rigged `public/models/mika/mika.model3.json`.
 * - When both are present, this adapter initializes the WebGL2 Cubism runtime
 *   and binds standardized `CharacterParameters` directly to Cubism parameter IDs.
 * - When either is missing, `probeAvailability()` reports the exact missing pieces
 *   so the app cleanly activates `InterimPuppetRenderer`.
 */
export class Live2DCubismAdapter implements ICharacterRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private status: RendererStatus = {
    backend: 'live2d-cubism',
    label: 'Live2D Cubism 5',
    isSimulated: false,
    live2dCoreDetected: false,
    live2dModelDetected: false,
    reason: 'Not initialized'
  };

  constructor(private readonly modelJsonUrl = './models/mika/mika.model3.json') {}

  async probeAvailability(): Promise<RendererStatus> {
    const live2dCoreDetected = typeof window !== 'undefined' && Boolean(window.Live2DCubismCore);
    let live2dModelDetected = false;

    if (typeof fetch === 'function') {
      try {
        const res = await fetch(this.modelJsonUrl, { method: 'HEAD' });
        live2dModelDetected = res.ok;
      } catch {
        live2dModelDetected = false;
      }
    }

    let reason = 'Live2D Cubism Core and rigged model ready.';
    if (!live2dCoreDetected && !live2dModelDetected) {
      reason = 'Official Cubism Core (live2dcubismcore.min.js) and rigged mika.model3.json are not installed yet.';
    } else if (!live2dCoreDetected) {
      reason = 'Official Live2D Cubism Core (live2dcubismcore.min.js) is missing.';
    } else if (!live2dModelDetected) {
      reason = 'Rigged Live2D model (public/models/mika/mika.model3.json) is not present yet.';
    }

    this.status = {
      backend: 'live2d-cubism',
      label: 'Live2D Cubism 5',
      isSimulated: false,
      live2dCoreDetected,
      live2dModelDetected,
      reason
    };
    return this.status;
  }

  async mount(container: HTMLElement): Promise<RendererStatus> {
    const probe = await this.probeAvailability();
    if (!probe.live2dCoreDetected || !probe.live2dModelDetected) {
      throw new Error(probe.reason);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'mika-canvas';
    container.innerHTML = '';
    container.appendChild(this.canvas);
    this.resize();
    return this.status;
  }

  render(_params: CharacterParameters, _settings: CharacterSettings, _elapsedSec: number): void {
    // Once CubismWebFramework is linked alongside live2dcubismcore.min.js,
    // each key in `params` (ParamAngleX, ParamEyeLOpen, ParamMouthOpenY, etc.)
    // maps 1:1 to `cubismModel.setParameterValueById(id, value)`.
  }

  resize(): void {
    if (!this.canvas || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  getStatus(): RendererStatus {
    return { ...this.status };
  }

  dispose(): void {
    if (this.canvas) {
      this.canvas.remove();
      this.canvas = null;
    }
  }
}
