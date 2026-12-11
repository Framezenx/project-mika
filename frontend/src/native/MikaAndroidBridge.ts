import { Capacitor, registerPlugin } from '@capacitor/core';

export interface MikaAndroidStatus {
  isAndroid: boolean;
  hasOverlayPermission: boolean;
  overlayActive: boolean;
  accessibilityEnabled: boolean;
}

interface MikaScreenControlNative {
  getStatus(): Promise<MikaAndroidStatus>;
  requestOverlayPermission(): Promise<{ opened: boolean }>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  startOverlay(): Promise<{ overlayActive: boolean }>;
  stopOverlay(): Promise<{ overlayActive: boolean }>;
  openApp(opts: { packageName: string }): Promise<{ launched: string }>;
  getScreenText(): Promise<{ summary: string }>;
  tapText(opts: { text: string }): Promise<{ ok: boolean }>;
  tapXY(opts: { x: number; y: number }): Promise<{ ok: boolean }>;
  swipe(opts: { direction: string }): Promise<{ ok: boolean }>;
  typeText(opts: { text: string }): Promise<{ ok: boolean }>;
  globalAction(opts: { action: string }): Promise<{ ok: boolean }>;
}

const NativePlugin = registerPlugin<MikaScreenControlNative>('MikaScreenControl');

const ACTION_TAG_REGEX = /\[ACTION:([A-Z_]+)(?:\|([^\]]+))?\]/g;

export interface ParsedAction {
  type: string;
  arg: string;
}

export function stripAndroidActionTags(text: string): { cleanText: string; actions: ParsedAction[] } {
  const actions: ParsedAction[] = [];
  const cleanText = text
    .replace(ACTION_TAG_REGEX, (_full, typeRaw: string, argRaw?: string) => {
      actions.push({ type: typeRaw.trim().toUpperCase(), arg: (argRaw ?? '').trim() });
      return '';
    })
    .replace(/\s+\n/g, '\n')
    .trim();
  return { cleanText, actions };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class MikaAndroidBridge {
  static isAndroidNative(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }

  static async getStatus(): Promise<MikaAndroidStatus> {
    if (!this.isAndroidNative()) {
      return {
        isAndroid: false,
        hasOverlayPermission: false,
        overlayActive: false,
        accessibilityEnabled: false
      };
    }
    return NativePlugin.getStatus();
  }

  static async requestOverlayPermission(): Promise<void> {
    if (!this.isAndroidNative()) return;
    await NativePlugin.requestOverlayPermission();
  }

  static async openAccessibilitySettings(): Promise<void> {
    if (!this.isAndroidNative()) return;
    await NativePlugin.openAccessibilitySettings();
  }

  static async startOverlay(): Promise<boolean> {
    if (!this.isAndroidNative()) return false;
    const res = await NativePlugin.startOverlay();
    return res.overlayActive;
  }

  static async stopOverlay(): Promise<boolean> {
    if (!this.isAndroidNative()) return false;
    const res = await NativePlugin.stopOverlay();
    return res.overlayActive;
  }

  static async openApp(packageOrAlias: string): Promise<string> {
    if (!this.isAndroidNative()) {
      throw new Error('Opening Android apps works inside the installed Android APK.');
    }
    const res = await NativePlugin.openApp({ packageName: packageOrAlias });
    return res.launched;
  }

  static async getScreenText(): Promise<string> {
    if (!this.isAndroidNative()) {
      throw new Error('Screen reading works inside the installed Android APK.');
    }
    const res = await NativePlugin.getScreenText();
    return res.summary;
  }

  static async executeActions(actions: ParsedAction[]): Promise<string[]> {
    if (actions.length === 0) return [];
    if (!this.isAndroidNative()) {
      return ['Android screen actions are queued for the installed Android APK.'];
    }

    const logs: string[] = [];
    for (const act of actions) {
      try {
        if (act.type === 'OPEN_APP' && act.arg) {
          const pkg = await NativePlugin.openApp({ packageName: act.arg });
          logs.push(`Opened ${pkg.launched}`);
        } else if (act.type === 'TAP_TEXT' && act.arg) {
          const res = await NativePlugin.tapText({ text: act.arg });
          logs.push(res.ok ? `Tapped "${act.arg}"` : `Could not find "${act.arg}" on screen`);
        } else if (act.type === 'TYPE_TEXT' && act.arg) {
          const res = await NativePlugin.typeText({ text: act.arg });
          logs.push(res.ok ? `Typed "${act.arg}"` : 'No editable input focused');
        } else if (act.type === 'SCROLL') {
          const dir = act.arg || 'down';
          await NativePlugin.swipe({ direction: dir });
          logs.push(`Scrolled ${dir}`);
        } else if (act.type === 'BACK') {
          await NativePlugin.globalAction({ action: 'back' });
          logs.push('Pressed Back');
        } else if (act.type === 'HOME') {
          await NativePlugin.globalAction({ action: 'home' });
          logs.push('Went Home');
        }
        await sleep(650);
      } catch (err) {
        logs.push(err instanceof Error ? err.message : `Action ${act.type} failed`);
      }
    }
    return logs;
  }
}
