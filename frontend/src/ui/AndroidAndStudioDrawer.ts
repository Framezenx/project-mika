import type { MikaApiClient } from '../api/MikaApiClient';
import { MikaAndroidBridge } from '../native/MikaAndroidBridge';

export class AndroidAndStudioDrawer {
  private backdrop: HTMLDivElement;
  private titleEl: HTMLHeadingElement;
  private bodyEl: HTMLDivElement;

  constructor(
    private readonly api: MikaApiClient,
    private readonly onAskMika: (prompt: string) => void,
    private readonly onNotify: (msg: string) => void
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'drawer-backdrop hidden';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    const drawer = document.createElement('aside');
    drawer.className = 'settings-drawer intel-drawer';

    const header = document.createElement('div');
    header.className = 'drawer-header';
    this.titleEl = document.createElement('h2');
    this.titleEl.textContent = 'MIKA Studio';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = 'Done';
    closeBtn.addEventListener('click', () => this.close());
    header.append(this.titleEl, closeBtn);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'intel-drawer-body';

    drawer.append(header, this.bodyEl);
    this.backdrop.appendChild(drawer);
  }

  getElement(): HTMLDivElement {
    return this.backdrop;
  }

  isOpen(): boolean {
    return !this.backdrop.classList.contains('hidden');
  }

  close(): void {
    this.backdrop.classList.add('hidden');
  }

  async openAndroidControl(): Promise<void> {
    this.titleEl.textContent = 'Android Screen Control';
    this.backdrop.classList.remove('hidden');
    await this.renderAndroidControl();
  }

  async openYoutubeStudio(): Promise<void> {
    this.titleEl.textContent = 'YouTube Auto-Editor';
    this.backdrop.classList.remove('hidden');
    await this.renderYoutubeStudio();
  }

  private async renderAndroidControl(): Promise<void> {
    this.bodyEl.innerHTML = '<p class="panel-muted">Checking Android native permissions...</p>';
    const st = await MikaAndroidBridge.getStatus();
    this.bodyEl.innerHTML = '';

    const statusCard = document.createElement('div');
    statusCard.className = 'panel-card';
    statusCard.innerHTML = st.isAndroid
      ? `<div class="panel-card-top"><strong>Android Native Mode</strong><span class="mini-pill">Active</span></div>
         <p class="panel-card-sub">Overlay Permission: <strong>${st.hasOverlayPermission ? 'Granted' : 'Not granted'}</strong> • System Bubble: <strong>${st.overlayActive ? 'Running' : 'Off'}</strong> • Screen Control: <strong>${st.accessibilityEnabled ? 'Enabled' : 'Off'}</strong></p>`
      : `<div class="panel-card-top"><strong>Browser Preview Mode</strong><span class="mini-pill">Web</span></div>
         <p class="panel-card-sub">System-wide floating bubble and screen control activate automatically once you install the built Android APK on your phone.</p>`;
    this.bodyEl.appendChild(statusCard);

    const permRow = document.createElement('div');
    permRow.className = 'panel-btn-row';

    const overlayPermBtn = document.createElement('button');
    overlayPermBtn.type = 'button';
    overlayPermBtn.className = 'icon-btn';
    overlayPermBtn.textContent = '1. Allow Floating Overlay';
    overlayPermBtn.disabled = !st.isAndroid;
    overlayPermBtn.addEventListener('click', async () => {
      await MikaAndroidBridge.requestOverlayPermission();
      this.onNotify('Enable Display over other apps for MIKA, then return.');
    });

    const accessPermBtn = document.createElement('button');
    accessPermBtn.type = 'button';
    accessPermBtn.className = 'icon-btn';
    accessPermBtn.textContent = '2. Enable Screen Control';
    accessPermBtn.disabled = !st.isAndroid;
    accessPermBtn.addEventListener('click', async () => {
      await MikaAndroidBridge.openAccessibilitySettings();
      this.onNotify('Turn on MIKA Screen Control under Accessibility.');
    });

    permRow.append(overlayPermBtn, accessPermBtn);
    this.bodyEl.appendChild(permRow);

    const bubbleRow = document.createElement('div');
    bubbleRow.className = 'panel-btn-row';

    const toggleBubbleBtn = document.createElement('button');
    toggleBubbleBtn.type = 'button';
    toggleBubbleBtn.className = 'icon-btn active';
    toggleBubbleBtn.textContent = st.overlayActive ? 'Stop System Floating Bubble' : 'Start System Floating Bubble';
    toggleBubbleBtn.disabled = !st.isAndroid;
    toggleBubbleBtn.addEventListener('click', async () => {
      try {
        if (st.overlayActive) {
          await MikaAndroidBridge.stopOverlay();
          this.onNotify('System floating bubble stopped.');
        } else {
          await MikaAndroidBridge.startOverlay();
          this.onNotify('Mika is now floating over all Android apps!');
        }
        await this.renderAndroidControl();
      } catch (err) {
        this.onNotify(err instanceof Error ? err.message : 'Could not toggle overlay.');
      }
    });

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'icon-btn';
    refreshBtn.textContent = 'Refresh Status';
    refreshBtn.addEventListener('click', () => void this.renderAndroidControl());

    bubbleRow.append(toggleBubbleBtn, refreshBtn);
    this.bodyEl.appendChild(bubbleRow);

    const quickTitle = document.createElement('h3');
    quickTitle.className = 'panel-section-title';
    quickTitle.textContent = 'Quick Android Actions';
    this.bodyEl.appendChild(quickTitle);

    const quickRow = document.createElement('div');
    quickRow.className = 'panel-btn-row';

    const openYtBtn = document.createElement('button');
    openYtBtn.type = 'button';
    openYtBtn.className = 'icon-btn';
    openYtBtn.textContent = 'Open YouTube';
    openYtBtn.disabled = !st.isAndroid;
    openYtBtn.addEventListener('click', async () => {
      try {
        await MikaAndroidBridge.openApp('youtube');
      } catch (err) {
        this.onNotify(err instanceof Error ? err.message : 'Failed to open YouTube.');
      }
    });

    const openCapCutBtn = document.createElement('button');
    openCapCutBtn.type = 'button';
    openCapCutBtn.className = 'icon-btn';
    openCapCutBtn.textContent = 'Open CapCut';
    openCapCutBtn.disabled = !st.isAndroid;
    openCapCutBtn.addEventListener('click', async () => {
      try {
        await MikaAndroidBridge.openApp('capcut');
      } catch (err) {
        this.onNotify(err instanceof Error ? err.message : 'CapCut not installed.');
      }
    });

    quickRow.append(openYtBtn, openCapCutBtn);
    this.bodyEl.appendChild(quickRow);

    const tip = document.createElement('p');
    tip.className = 'panel-muted';
    tip.textContent =
      'Once Screen Control is enabled in Android Accessibility Settings, just tell Mika in chat: "Open YouTube", "Tap Search", "Scroll down", or "Go home" and she will execute it automatically.';
    this.bodyEl.appendChild(tip);
  }

  private async renderYoutubeStudio(): Promise<void> {
    this.bodyEl.innerHTML = '<p class="panel-muted">Checking backend FFmpeg video engine...</p>';
    let ffmpegAvailable = false;
    let ffmpegVersion = 'Backend offline';
    try {
      const st = await this.api.getToolsStatus();
      ffmpegAvailable = st.ffmpegAvailable;
      ffmpegVersion = st.ffmpegVersion;
    } catch {
      ffmpegVersion = 'Connect to backend to use FFmpeg YouTube rendering.';
    }

    this.bodyEl.innerHTML = '';

    const statusCard = document.createElement('div');
    statusCard.className = 'panel-card';
    statusCard.innerHTML = `<div class="panel-card-top"><strong>FFmpeg Video Engine</strong><span class="mini-pill">${ffmpegAvailable ? 'Ready' : 'Setup Needed'}</span></div>
      <p class="panel-card-sub">${ffmpegVersion}</p>`;
    this.bodyEl.appendChild(statusCard);

    const form = document.createElement('form');
    form.className = 'memory-add-form';

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'video/*';
    fileInput.className = 'mika-text-input';

    const modeSelect = document.createElement('select');
    modeSelect.className = 'mika-select';
    for (const [val, label] of [
      ['shorts_9_16', 'YouTube Shorts (Auto Crop 9:16 1080x1920)'],
      ['trim', 'Trim Clip (Start & Duration)'],
      ['speed_1_5x', 'Dynamic 1.5x Speed Boost'],
      ['compress_yt', 'Optimize & Compress 1080p for YouTube'],
      ['extract_mp3', 'Extract Clean Audio (MP3)']
    ] as const) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      modeSelect.appendChild(opt);
    }

    const timingRow = document.createElement('div');
    timingRow.className = 'panel-btn-row';
    const startInput = document.createElement('input');
    startInput.type = 'number';
    startInput.min = '0';
    startInput.placeholder = 'Start sec (optional)';
    startInput.className = 'mika-text-input';
    startInput.style.flex = '1';

    const durInput = document.createElement('input');
    durInput.type = 'number';
    durInput.min = '0';
    durInput.placeholder = 'Duration sec (optional)';
    durInput.className = 'mika-text-input';
    durInput.style.flex = '1';
    timingRow.append(startInput, durInput);

    const renderBtn = document.createElement('button');
    renderBtn.type = 'submit';
    renderBtn.className = 'icon-btn active';
    renderBtn.textContent = 'Render Video with Mika';
    renderBtn.disabled = !ffmpegAvailable;

    const resultBox = document.createElement('div');
    resultBox.className = 'panel-card hidden';

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const file = fileInput.files?.[0];
      if (!file) {
        this.onNotify('Pick a video file first.');
        return;
      }
      renderBtn.disabled = true;
      renderBtn.textContent = 'Rendering with FFmpeg...';
      try {
        const res = await this.api.editYoutubeVideo(file, {
          mode: modeSelect.value,
          startSec: Number(startInput.value || 0),
          durationSec: Number(durInput.value || 0)
        });
        const dlUrl = this.api.resolveUrl(res.downloadPath);
        const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
        resultBox.classList.remove('hidden');
        resultBox.innerHTML = `<div class="panel-card-top"><strong>Render Complete!</strong><span class="mini-pill">${mb} MB</span></div>
          <p class="panel-card-sub">${res.fileName}</p>
          <a class="icon-btn active" href="${dlUrl}" download="${res.fileName}" target="_blank" rel="noopener" style="text-decoration:none;">Download Edited File</a>`;
        this.onNotify('YouTube edit rendered!');
      } catch (err) {
        this.onNotify(err instanceof Error ? err.message : 'Render failed.');
      } finally {
        renderBtn.disabled = !ffmpegAvailable;
        renderBtn.textContent = 'Render Video with Mika';
      }
    });

    form.append(fileInput, modeSelect, timingRow, renderBtn);
    this.bodyEl.append(form, resultBox);

    const aiTitle = document.createElement('h3');
    aiTitle.className = 'panel-section-title';
    aiTitle.textContent = 'AI YouTube Growth Assistant';
    this.bodyEl.appendChild(aiTitle);

    const aiRow = document.createElement('div');
    aiRow.className = 'panel-btn-row';

    const metaBtn = document.createElement('button');
    metaBtn.type = 'button';
    metaBtn.className = 'icon-btn';
    metaBtn.textContent = 'Write Viral Title & Tags';
    metaBtn.addEventListener('click', () => {
      this.close();
      this.onAskMika('Write 5 viral YouTube titles, a punchy description, and 15 SEO tags for my next video — ask me the topic first!');
    });

    const scriptBtn = document.createElement('button');
    scriptBtn.type = 'button';
    scriptBtn.className = 'icon-btn';
    scriptBtn.textContent = 'Write 60s Shorts Script';
    scriptBtn.addEventListener('click', () => {
      this.close();
      this.onAskMika('Write a high-retention 60-second YouTube Shorts script with hook, pacing cuts, and call-to-action — ask me what the video is about!');
    });

    aiRow.append(metaBtn, scriptBtn);
    this.bodyEl.appendChild(aiRow);
  }
}
