import {
  DEFAULT_USER_PREFERENCES,
  type AuthUser,
  type BackendHealthStatus,
  type ChatMessage,
  type ConversationSession,
  type MemoryItem,
  type UserPreferences
} from '../../../shared/src/contracts';
import type { AnimationState, CharacterSettings, RendererStatus } from '../types/character';
import { MikaApiClient, MikaApiError } from '../api/MikaApiClient';
import { OfflineCache } from '../storage/OfflineCache';
import { MikaEventBus } from '../core/EventBus';
import { ExpressionController } from '../expression/ExpressionController';
import { AnimationController } from '../animation/AnimationController';
import { ConversationStateMachine } from '../voice/ConversationStateMachine';
import { IntelligencePanels } from './IntelligencePanels';
import { TestingScreen } from './TestingScreen';
import { AndroidAndStudioDrawer } from './AndroidAndStudioDrawer';
import { MikaAndroidBridge, stripAndroidActionTags } from '../native/MikaAndroidBridge';

type FloatMode = 'normal' | 'popup' | 'bubble';

const QUICK_PROMPTS: readonly { label: string; prompt: string }[] = [
  { label: 'Check in on me', prompt: 'Hey Mika, check in on me and let’s chat for a minute.' },
  { label: 'Help me code', prompt: 'Help me write or debug some code — what do you need from me?' },
  { label: 'Plan my day', prompt: 'Help me plan my day into a realistic, focused schedule.' },
  { label: 'Draft a message', prompt: 'Help me draft a clean, natural message or email.' }
];

const SVG_SPEAKER_ON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const SVG_SPEAKER_OFF = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`;
const SVG_FLOAT_ON = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><rect x="12" y="11" width="7" height="7" rx="1.5" fill="currentColor" fill-opacity="0.28"/></svg>`;
const SVG_FLOAT_EXPAND = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>`;
const SVG_MENU = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="19" r="1.2" fill="currentColor"/></svg>`;
const SVG_MIC = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>`;
const SVG_SEND = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>`;
const SVG_STOP = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>`;

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineMarkdown(escapedText: string): string {
  return escapedText
    .replace(/`([^`\n]+)`/g, '<code class="mika-inline-code">$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\n/g, '<br>');
}

/**
 * Safely renders assistant/user Markdown with fenced code blocks + 1-click Copy buttons.
 * All text is HTML-escaped first to prevent XSS.
 */
function renderFormattedMessage(container: HTMLElement, rawText: string): void {
  container.innerHTML = '';
  const codeBlockRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codeBlockRegex.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      const textPart = rawText.slice(lastIndex, match.index);
      const span = document.createElement('div');
      span.className = 'chat-md-segment';
      span.innerHTML = formatInlineMarkdown(escapeHtml(textPart));
      container.appendChild(span);
    }

    const lang = (match[1] || 'code').trim();
    const codeText = match[2].replace(/\n$/, '');

    const block = document.createElement('div');
    block.className = 'mika-code-block';

    const header = document.createElement('div');
    header.className = 'mika-code-header';
    const langTag = document.createElement('span');
    langTag.textContent = lang;

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mika-code-copy';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(codeText);
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1500);
      } catch {
        copyBtn.textContent = 'Select';
      }
    });

    header.append(langTag, copyBtn);

    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = codeText;
    pre.appendChild(code);

    block.append(header, pre);
    container.appendChild(block);

    lastIndex = codeBlockRegex.lastIndex;
  }

  if (lastIndex < rawText.length) {
    const tail = rawText.slice(lastIndex);
    const span = document.createElement('div');
    span.className = 'chat-md-segment';
    span.innerHTML = formatInlineMarkdown(escapeHtml(tail));
    container.appendChild(span);
  }
}

/**
 * Milestone 03 Companion Shell UI — Premium Minimalist Android & Floating Edition.
 * Zero button clutter:
 * - 3 sleek circular glass icon buttons in the top HUD (Mute/Sound, Float, Menu sheet)
 * - Clean bottom-sheet Quick Menu holding Chats, Memory, Persona/Voice, Compact, Rig/Test Lab, and Diagnostics
 * - Draggable Floating Side Pop-Up + Minimized Side Avatar Bubble
 * - Contextual quick chips (visible only on empty chat) & auto-hiding status banner
 * - Safe Markdown + 1-click code Copy inside chat bubbles
 */
export class CompanionShell {
  private appEl: HTMLDivElement;
  private stageHost: HTMLDivElement;
  private companionStageParent: HTMLDivElement;
  private bottomDock: HTMLElement;
  private floatingPopupEl: HTMLElement;
  private floatStageSlot: HTMLDivElement;
  private floatDockSlot: HTMLDivElement;
  private floatStatusDot: HTMLSpanElement;
  private floatBubbleEl: HTMLButtonElement;
  private floatBubbleDot: HTMLSpanElement;
  private floatBubbleBadge: HTMLSpanElement;
  private statusDot: HTMLSpanElement;
  private stateBadge: HTMLSpanElement;
  private offlineBannerBtn: HTMLButtonElement;
  private menuSheetBackdrop: HTMLDivElement;
  private menuConnStatusEl: HTMLSpanElement;
  private menuRendererStatusEl: HTMLSpanElement;
  private menuCompactLabelEl: HTMLSpanElement;
  private chatStreamEl: HTMLDivElement;
  private quickChipsRow: HTMLDivElement;
  private consentToastEl: HTMLDivElement;
  private activityBanner: HTMLDivElement;
  private micBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;
  private floatBtn: HTMLButtonElement;
  private chatInput: HTMLInputElement;
  private sendBtn: HTMLButtonElement;
  private stopStreamBtn: HTMLButtonElement;
  private drawerBackdrop: HTMLDivElement;
  private intelPanels: IntelligencePanels;
  private testingScreen: TestingScreen;
  private studioDrawer: AndroidAndStudioDrawer;

  private isTestingOpen = false;
  private isChatCollapsed = false;
  private floatMode: FloatMode = 'normal';
  private backendReachable = false;
  private aiVerifiedLive = false;
  private healthStatus: BackendHealthStatus | null = null;
  private user: AuthUser | null = null;
  private preferences: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
  private sessions: ConversationSession[] = [];
  private activeSessionId: string | null = null;
  private activeSessionUseMemory = true;
  private messages: ChatMessage[] = [];
  private activeAbort: AbortController | null = null;
  private lastFailedMessage: string | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    mountTarget: HTMLElement,
    private readonly bus: MikaEventBus,
    private readonly expressionCtrl: ExpressionController,
    private readonly animCtrl: AnimationController,
    private readonly voiceFsm: ConversationStateMachine,
    private readonly api: MikaApiClient,
    private readonly cache: OfflineCache,
    private readonly onStageMoved: () => void
  ) {
    this.appEl = document.createElement('div');
    this.appEl.className = 'mika-app';

    // Load cached voice settings immediately
    this.voiceFsm.updateVoiceSettings(this.cache.getVoiceSettings());
    this.preferences = this.cache.getPreferences();
    this.user = this.cache.getUser();
    this.sessions = this.cache.getCachedSessions();

    // Minimalist Top HUD: Brand Pill on left + 3 crisp circular icon buttons on right
    const topHud = document.createElement('header');
    topHud.className = 'top-hud premium-hud';

    const brandPill = document.createElement('button');
    brandPill.type = 'button';
    brandPill.className = 'brand-pill';
    brandPill.title = 'Tap to check connection status';
    brandPill.addEventListener('click', () => this.openMenuSheet());

    this.statusDot = document.createElement('span');
    this.statusDot.className = 'status-dot';
    this.statusDot.dataset.state = 'idle';

    const brandName = document.createElement('span');
    brandName.className = 'brand-name';
    brandName.textContent = 'MIKA';

    this.stateBadge = document.createElement('span');
    this.stateBadge.className = 'state-badge';
    this.stateBadge.textContent = 'Online';

    brandPill.append(this.statusDot, brandName, this.stateBadge);

    const topActions = document.createElement('div');
    topActions.className = 'top-actions premium-actions';

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'circle-icon-btn';
    this.muteBtn.setAttribute('aria-label', 'Toggle Voice Audio');
    this.muteBtn.addEventListener('click', () => {
      const cur = this.voiceFsm.getVoiceSettings();
      const next = { ...cur, autoSpeakReplies: !cur.autoSpeakReplies };
      this.voiceFsm.updateVoiceSettings(next);
      this.cache.setVoiceSettings(next);
      if (!next.autoSpeakReplies) {
        this.voiceFsm.stopSpeaking();
      }
      this.syncMuteButton();
      this.showTransientNotice(next.autoSpeakReplies ? 'Anime voice enabled' : 'Voice muted (text only)');
    });
    this.syncMuteButton();

    this.floatBtn = document.createElement('button');
    this.floatBtn.type = 'button';
    this.floatBtn.className = 'circle-icon-btn';
    this.floatBtn.innerHTML = SVG_FLOAT_ON;
    this.floatBtn.title = 'Floating Side Companion';
    this.floatBtn.setAttribute('aria-label', 'Toggle Floating Side Companion');
    this.floatBtn.addEventListener('click', () => {
      this.setFloatMode(this.floatMode === 'normal' ? 'popup' : 'normal');
    });

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'circle-icon-btn';
    menuBtn.innerHTML = SVG_MENU;
    menuBtn.title = 'Menu (Chats, Memory, Persona, Rig)';
    menuBtn.setAttribute('aria-label', 'Open Menu');
    menuBtn.addEventListener('click', () => this.openMenuSheet());

    topActions.append(this.muteBtn, this.floatBtn, menuBtn);
    topHud.append(brandPill, topActions);

    // Subtle offline/unconfigured pill — stays hidden when everything is healthy
    this.offlineBannerBtn = document.createElement('button');
    this.offlineBannerBtn.type = 'button';
    this.offlineBannerBtn.className = 'subtle-status-pill hidden';
    this.offlineBannerBtn.addEventListener('click', () => void this.initializeBackendConnection());

    // Character Stage
    this.companionStageParent = document.createElement('div');
    this.companionStageParent.className = 'character-stage';
    this.stageHost = document.createElement('div');
    this.stageHost.style.width = '100%';
    this.stageHost.style.height = '100%';
    this.companionStageParent.appendChild(this.stageHost);

    const handlePointer = (clientX: number, clientY: number) => {
      const rect = this.stageHost.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
      this.animCtrl.setPointerGaze(nx, ny);
    };

    this.stageHost.addEventListener('pointermove', (e) => handlePointer(e.clientX, e.clientY));
    this.stageHost.addEventListener('pointerdown', (e) => {
      handlePointer(e.clientX, e.clientY);
      if (this.expressionCtrl.getAnimationState() === 'idle') {
        const tapEmotions = ['happy', 'curious', 'embarrassed', 'excited', 'laughing'] as const;
        const pick = tapEmotions[Math.floor(Math.random() * tapEmotions.length)];
        this.expressionCtrl.setExpression(pick, 'stage-tap');
        this.bus.emit({ type: 'BLINK_TRIGGER', source: 'stage-tap', timestamp: Date.now() });
      }
    });

    // Bottom Dock with Translucent Chat Stream Overlay
    this.bottomDock = document.createElement('footer');
    this.bottomDock.className = 'bottom-dock premium-dock';

    this.consentToastEl = document.createElement('div');
    this.consentToastEl.className = 'consent-toast hidden';

    // Subtle iOS-style pill handle to hide/show chat without clunky text buttons
    const handleRow = document.createElement('button');
    handleRow.type = 'button';
    handleRow.className = 'chat-grabber-btn';
    handleRow.title = 'Tap to collapse or expand chat';
    handleRow.setAttribute('aria-label', 'Toggle chat visibility');
    handleRow.innerHTML = `<span class="chat-grabber-pill"></span>`;
    handleRow.addEventListener('click', () => {
      this.isChatCollapsed = !this.isChatCollapsed;
      this.chatStreamEl.classList.toggle('collapsed', this.isChatCollapsed);
      handleRow.classList.toggle('collapsed', this.isChatCollapsed);
    });

    this.chatStreamEl = document.createElement('div');
    this.chatStreamEl.className = 'chat-stream';

    // Contextual Quick Chips (automatically hidden once a conversation starts)
    this.quickChipsRow = document.createElement('div');
    this.quickChipsRow.className = 'quick-chips-row';
    for (const item of QUICK_PROMPTS) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'quick-chip';
      chip.textContent = item.label;
      chip.addEventListener('click', () => {
        if (this.activeAbort) return;
        void this.sendMessage(item.prompt);
      });
      this.quickChipsRow.appendChild(chip);
    }

    this.activityBanner = document.createElement('div');
    this.activityBanner.className = 'activity-banner hidden';
    this.activityBanner.setAttribute('role', 'status');
    this.activityBanner.setAttribute('aria-live', 'polite');

    const inputBar = document.createElement('form');
    inputBar.className = 'input-bar premium-input-bar';

    this.micBtn = document.createElement('button');
    this.micBtn.type = 'button';
    this.micBtn.className = 'mic-btn';
    this.micBtn.title = 'Voice Input';
    this.micBtn.setAttribute('aria-label', 'Toggle Listening State');
    this.micBtn.innerHTML = SVG_MIC;
    this.micBtn.addEventListener('click', () => void this.toggleListening());

    this.chatInput = document.createElement('input');
    this.chatInput.type = 'text';
    this.chatInput.className = 'chat-input';
    this.chatInput.placeholder = 'Message Mika...';
    this.chatInput.maxLength = 4000;
    this.chatInput.setAttribute('aria-label', 'Message Mika');

    this.stopStreamBtn = document.createElement('button');
    this.stopStreamBtn.type = 'button';
    this.stopStreamBtn.className = 'send-circle-btn stop-circle hidden';
    this.stopStreamBtn.innerHTML = SVG_STOP;
    this.stopStreamBtn.title = 'Stop response';
    this.stopStreamBtn.setAttribute('aria-label', 'Stop response');
    this.stopStreamBtn.addEventListener('click', () => this.cancelActiveReply());

    this.sendBtn = document.createElement('button');
    this.sendBtn.type = 'submit';
    this.sendBtn.className = 'send-circle-btn';
    this.sendBtn.innerHTML = SVG_SEND;
    this.sendBtn.title = 'Send message';
    this.sendBtn.setAttribute('aria-label', 'Send message');

    inputBar.addEventListener('submit', (e) => {
      e.preventDefault();
      if (this.activeAbort) return;
      const text = this.chatInput.value.trim();
      if (!text) return;
      this.chatInput.value = '';
      void this.sendMessage(text);
    });

    inputBar.append(this.micBtn, this.chatInput, this.stopStreamBtn, this.sendBtn);
    this.bottomDock.append(
      this.consentToastEl,
      handleRow,
      this.chatStreamEl,
      this.quickChipsRow,
      this.activityBanner,
      inputBar
    );

    // Build sleek Bottom-Sheet Quick Menu
    const menuParts = this.buildQuickMenuSheet();
    this.menuSheetBackdrop = menuParts.backdrop;
    this.menuConnStatusEl = menuParts.connStatusEl;
    this.menuRendererStatusEl = menuParts.rendererStatusEl;
    this.menuCompactLabelEl = menuParts.compactLabelEl;

    // Floating Side Pop-Up Companion Window (Draggable) + Minimized Side Bubble
    const { popup, stageSlot, dockSlot, statusDot, bubble, bubbleDot, bubbleBadge } =
      this.buildFloatingCompanionOverlay();
    this.floatingPopupEl = popup;
    this.floatStageSlot = stageSlot;
    this.floatDockSlot = dockSlot;
    this.floatStatusDot = statusDot;
    this.floatBubbleEl = bubble;
    this.floatBubbleDot = bubbleDot;
    this.floatBubbleBadge = bubbleBadge;

    this.drawerBackdrop = this.buildSettingsDrawer();
    this.studioDrawer = new AndroidAndStudioDrawer(
      this.api,
      (prompt) => void this.sendMessage(prompt),
      (msg) => this.showTransientNotice(msg)
    );

    this.testingScreen = new TestingScreen(
      this.bus,
      this.expressionCtrl,
      this.animCtrl,
      this.voiceFsm,
      this.api,
      () => this.closeTestingScreen()
    );

    this.intelPanels = new IntelligencePanels(this.api, this.voiceFsm, {
      getUser: () => this.user,
      getPreferences: () => this.preferences,
      isBackendReachable: () => this.backendReachable,
      getSessions: () => this.sessions,
      getActiveSessionId: () => this.activeSessionId,
      onSelectSession: (id) => this.loadSession(id),
      onNewSession: (useMemory) => this.startNewSession(useMemory),
      onDeleteSession: (id) => this.deleteSession(id),
      onSummarizeSession: (id) => this.summarizeSession(id),
      onPreferencesUpdated: (user, prefs) => {
        this.user = user;
        this.preferences = prefs;
        this.cache.setUser(user);
        this.cache.setPreferences(prefs);
      },
      onVoiceSettingsUpdated: (settings) => {
        this.cache.setVoiceSettings(settings);
        this.syncMuteButton();
      },
      onAuthChanged: async (token, user, prefs) => {
        this.api.setToken(token);
        this.cache.setToken(token);
        this.user = user;
        this.cache.setUser(user);
        if (prefs) {
          this.preferences = prefs;
          this.cache.setPreferences(prefs);
        }
        if (!token) {
          this.cache.clearAllUserData();
          this.sessions = [];
          this.messages = [];
          this.activeSessionId = null;
          this.renderMessages();
        } else {
          await this.syncSessionsFromBackend();
        }
      },
      onNotify: (msg) => {
        this.showTransientNotice(msg);
      }
    });

    this.appEl.append(
      topHud,
      this.offlineBannerBtn,
      this.companionStageParent,
      this.bottomDock,
      this.floatingPopupEl,
      this.floatBubbleEl,
      this.menuSheetBackdrop,
      this.drawerBackdrop,
      this.intelPanels.getElement(),
      this.studioDrawer.getElement(),
      this.testingScreen.getElement()
    );
    mountTarget.innerHTML = '';
    mountTarget.appendChild(this.appEl);

    // Keyboard accessibility: Escape closes open sheets/drawers/Test Lab
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!this.menuSheetBackdrop.classList.contains('hidden')) {
        this.closeMenuSheet();
      } else if (!this.drawerBackdrop.classList.contains('hidden')) {
        this.drawerBackdrop.classList.add('hidden');
      } else if (this.studioDrawer.isOpen()) {
        this.studioDrawer.close();
      } else if (this.intelPanels.isOpen()) {
        this.intelPanels.close();
      } else if (this.isTestingOpen) {
        this.closeTestingScreen();
      }
    });

    this.bus.on('STATE_CHANGE', () => this.refreshIndicators());
    this.bus.on('EXPRESSION_CHANGE', () => this.refreshIndicators());
    this.bus.on('VOICE_TRANSCRIPT', (ev) => {
      if (ev.text.startsWith('[Voice Error]')) {
        this.showTransientNotice(ev.text);
        return;
      }
      this.showTransientNotice(`Heard: "${ev.text}"`);
      if (ev.isFinal && ev.text.trim()) {
        void this.sendMessage(ev.text.trim());
      }
    });

    this.refreshIndicators();
    this.renderMessages();
    void this.initializeBackendConnection();
  }

  private showTransientNotice(msg: string, durationMs = 3400): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.activityBanner.textContent = msg;
    this.activityBanner.classList.remove('hidden');
    if (durationMs > 0) {
      this.toastTimer = setTimeout(() => {
        const state = this.expressionCtrl.getAnimationState();
        if (state === 'idle' && !this.activeAbort) {
          this.activityBanner.classList.add('hidden');
        }
      }, durationMs);
    }
  }

  private syncMuteButton(): void {
    const autoSpeak = this.voiceFsm.getVoiceSettings().autoSpeakReplies;
    this.muteBtn.innerHTML = autoSpeak ? SVG_SPEAKER_ON : SVG_SPEAKER_OFF;
    this.muteBtn.classList.toggle('active', autoSpeak);
    this.muteBtn.title = autoSpeak ? 'Anime Voice On (tap to mute)' : 'Voice Muted (tap to enable)';
  }

  private openMenuSheet(): void {
    this.menuSheetBackdrop.classList.remove('hidden');
  }

  private closeMenuSheet(): void {
    this.menuSheetBackdrop.classList.add('hidden');
  }

  private buildQuickMenuSheet() {
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop hidden';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) this.closeMenuSheet();
    });

    const sheet = document.createElement('div');
    sheet.className = 'quick-menu-sheet';

    const grab = document.createElement('div');
    grab.className = 'sheet-grab-bar';
    sheet.appendChild(grab);

    const grid = document.createElement('div');
    grid.className = 'quick-menu-grid';

    const makeTile = (title: string, subtitle: string, onClick: () => void) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-tile';
      const t = document.createElement('span');
      t.className = 'menu-tile-title';
      t.textContent = title;
      const s = document.createElement('span');
      s.className = 'menu-tile-sub';
      s.textContent = subtitle;
      btn.append(t, s);
      btn.addEventListener('click', () => {
        this.closeMenuSheet();
        onClick();
      });
      return { btn, t };
    };

    const chatsTile = makeTile('Conversations', 'History & new chats', () => void this.intelPanels.openHistory());
    const memoryTile = makeTile('Memory', 'What Mika remembers', () => void this.intelPanels.openMemory());
    const personaTile = makeTile('Persona & Voice', 'GF mode, anime voice, account', () =>
      void this.intelPanels.openMindAndVoice()
    );
    const compactTile = makeTile('Compact Stage', 'Toggle framing', () => {
      if (this.floatMode !== 'normal') this.setFloatMode('normal');
      const next = this.animCtrl.getSettings().layoutMode === 'fullscreen' ? 'compact' : 'fullscreen';
      this.animCtrl.updateSettings({ layoutMode: next });
      this.applyLayoutMode(next);
    });
    const rigTile = makeTile('Character & Rig', 'Eye tracking, lighting, Test Lab', () =>
      this.drawerBackdrop.classList.remove('hidden')
    );
    const floatTile = makeTile('Side Pop-Up', 'Draggable floating Mika', () =>
      this.setFloatMode(this.floatMode === 'normal' ? 'popup' : 'normal')
    );

    const androidTile = makeTile('Android Control', 'System bubble & screen tap', () => void this.studioDrawer.openAndroidControl());
    const ytTile = makeTile('YouTube Studio', 'FFmpeg Shorts, trim & tags', () => void this.studioDrawer.openYoutubeStudio());
    grid.append(chatsTile.btn, memoryTile.btn, personaTile.btn, androidTile.btn, ytTile.btn, floatTile.btn, compactTile.btn, rigTile.btn);
    sheet.appendChild(grid);

    const diagFooter = document.createElement('div');
    diagFooter.className = 'menu-diag-footer';

    const connRow = document.createElement('div');
    connRow.className = 'menu-diag-row';
    const connStatusEl = document.createElement('span');
    connStatusEl.textContent = 'Checking backend...';
    const retryLink = document.createElement('button');
    retryLink.type = 'button';
    retryLink.className = 'text-action-btn';
    retryLink.textContent = 'Reconnect';
    retryLink.addEventListener('click', () => void this.initializeBackendConnection());
    connRow.append(connStatusEl, retryLink);

    const rendererStatusEl = document.createElement('span');
    rendererStatusEl.className = 'menu-diag-sub';
    rendererStatusEl.textContent = 'Renderer: Initializing...';

    diagFooter.append(connRow, rendererStatusEl);
    sheet.appendChild(diagFooter);

    backdrop.appendChild(sheet);
    return {
      backdrop,
      connStatusEl,
      rendererStatusEl,
      compactLabelEl: compactTile.t
    };
  }

  private buildFloatingCompanionOverlay() {
    const popup = document.createElement('aside');
    popup.className = 'mika-floating-popup hidden';
    popup.setAttribute('aria-label', 'Floating Mika Side Companion');

    const header = document.createElement('div');
    header.className = 'mika-float-header';
    header.title = 'Drag to reposition Mika';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'mika-float-title';
    const statusDot = document.createElement('span');
    statusDot.className = 'status-dot';
    statusDot.dataset.state = 'idle';
    const titleText = document.createElement('span');
    titleText.innerHTML = '<strong>MIKA</strong>';
    titleWrap.append(statusDot, titleText);

    const actions = document.createElement('div');
    actions.className = 'mika-float-actions';

    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'float-ctrl-btn';
    minBtn.title = 'Minimize to side bubble';
    minBtn.textContent = '–';
    minBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setFloatMode('bubble');
    });

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'float-ctrl-btn';
    expandBtn.title = 'Back to full screen';
    expandBtn.textContent = '⤢';
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setFloatMode('normal');
    });

    actions.append(minBtn, expandBtn);
    header.append(titleWrap, actions);

    // Dragging support on popup header
    let dragging = false;
    let offsetX = 0;
    let offsetY = 0;

    header.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      dragging = true;
      const rect = popup.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      popup.style.right = 'auto';
      popup.style.bottom = 'auto';
      popup.style.left = `${rect.left}px`;
      popup.style.top = `${rect.top}px`;
      header.setPointerCapture(e.pointerId);
    });

    header.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const maxX = Math.max(8, window.innerWidth - popup.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - popup.offsetHeight - 8);
      const nextX = Math.min(maxX, Math.max(8, e.clientX - offsetX));
      const nextY = Math.min(maxY, Math.max(8, e.clientY - offsetY));
      popup.style.left = `${nextX}px`;
      popup.style.top = `${nextY}px`;
    });

    header.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      header.releasePointerCapture(e.pointerId);
    });

    const stageSlot = document.createElement('div');
    stageSlot.className = 'mika-float-stage-slot';

    const dockSlot = document.createElement('div');
    dockSlot.className = 'mika-float-dock-slot';

    popup.append(header, stageSlot, dockSlot);

    // Minimized Side Floating Avatar Bubble
    const bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'mika-float-bubble hidden';
    bubble.title = 'Open Mika Side Pop-Up';

    const avatarImg = document.createElement('img');
    avatarImg.src = './assets/mika-relaxed-transparent.png';
    avatarImg.alt = 'Mika';
    avatarImg.className = 'mika-float-bubble-img';

    const bubbleDot = document.createElement('span');
    bubbleDot.className = 'status-dot mika-float-bubble-dot';
    bubbleDot.dataset.state = 'idle';

    const bubbleBadge = document.createElement('span');
    bubbleBadge.className = 'mika-float-bubble-label';
    bubbleBadge.textContent = 'MIKA';

    bubble.append(avatarImg, bubbleDot, bubbleBadge);
    bubble.addEventListener('click', () => this.setFloatMode('popup'));

    return { popup, stageSlot, dockSlot, statusDot, bubble, bubbleDot, bubbleBadge };
  }

  private setFloatMode(mode: FloatMode): void {
    this.floatMode = mode;
    this.appEl.classList.toggle('floating-active', mode !== 'normal');
    this.floatBtn.classList.toggle('active', mode !== 'normal');
    this.floatBtn.innerHTML = mode === 'normal' ? SVG_FLOAT_ON : SVG_FLOAT_EXPAND;

    if (mode === 'popup') {
      this.floatingPopupEl.classList.remove('hidden');
      this.floatBubbleEl.classList.add('hidden');
      if (!this.isTestingOpen) {
        this.floatStageSlot.appendChild(this.stageHost);
      }
      this.floatDockSlot.appendChild(this.bottomDock);
      this.isChatCollapsed = false;
      this.chatStreamEl.classList.remove('collapsed');
    } else if (mode === 'bubble') {
      this.floatingPopupEl.classList.add('hidden');
      this.floatBubbleEl.classList.remove('hidden');
    } else {
      this.floatingPopupEl.classList.add('hidden');
      this.floatBubbleEl.classList.add('hidden');
      if (!this.isTestingOpen) {
        this.companionStageParent.appendChild(this.stageHost);
      }
      this.appEl.insertBefore(this.bottomDock, this.floatingPopupEl);
    }

    requestAnimationFrame(() => this.onStageMoved());
  }

  getStageContainer(): HTMLDivElement {
    return this.stageHost;
  }

  getTestingScreen(): TestingScreen {
    return this.testingScreen;
  }

  setRendererStatus(status: RendererStatus): void {
    this.menuRendererStatusEl.textContent = `Renderer: ${status.label}`;
    this.testingScreen.updateRendererStatus(status);
  }

  private updateConnectionIndicators(): void {
    if (!this.backendReachable || !this.healthStatus) {
      this.menuConnStatusEl.textContent = 'Offline • Local Mode';
      this.offlineBannerBtn.textContent = 'Offline • Tap to reconnect';
      this.offlineBannerBtn.className = 'subtle-status-pill offline';
      return;
    }
    if (!this.healthStatus.aiProvider.configured) {
      this.menuConnStatusEl.textContent = 'Backend Online • AI Key Pending';
      this.offlineBannerBtn.textContent = 'AI key pending on backend';
      this.offlineBannerBtn.className = 'subtle-status-pill degraded';
      return;
    }
    this.menuConnStatusEl.textContent = this.aiVerifiedLive
      ? `Online • ${this.healthStatus.aiProvider.model} (Verified)`
      : `Online • ${this.healthStatus.aiProvider.model}`;
    this.offlineBannerBtn.className = 'subtle-status-pill hidden';
  }

  async initializeBackendConnection(): Promise<void> {
    this.menuConnStatusEl.textContent = 'Checking backend...';

    let health: BackendHealthStatus;
    try {
      health = await this.api.checkHealth();
    } catch (err) {
      this.backendReachable = false;
      this.healthStatus = null;
      this.aiVerifiedLive = false;
      this.updateConnectionIndicators();

      const isCors = err instanceof MikaApiError && err.code === 'CORS_FORBIDDEN';
      this.showTransientNotice(
        isCors
          ? `CORS blocked for ${window.location.origin}. Add it to ALLOWED_ORIGINS in backend/.env.`
          : 'Offline mode — animations & cached chats work locally.',
        5000
      );

      if (this.sessions.length > 0 && !this.activeSessionId) {
        this.activeSessionId = this.sessions[0].id;
        this.messages = this.cache.getCachedMessages(this.activeSessionId);
        this.renderMessages();
      }
      return;
    }

    this.healthStatus = health;
    this.backendReachable = true;
    this.updateConnectionIndicators();
    this.testingScreen.updateBackendHealth(health);

    try {
      const savedToken = this.cache.getToken();
      if (savedToken) {
        this.api.setToken(savedToken);
        try {
          const me = await this.api.getMe();
          this.user = me.user;
          this.preferences = me.preferences;
          this.cache.setUser(me.user);
          this.cache.setPreferences(me.preferences);
        } catch (authErr) {
          if (authErr instanceof MikaApiError && authErr.code === 'NETWORK_OFFLINE') {
            throw authErr;
          }
          await this.bootstrapGuestSession();
        }
      } else {
        await this.bootstrapGuestSession();
      }

      await this.syncSessionsFromBackend();
      this.renderMessages();
    } catch (err) {
      this.showTransientNotice(
        err instanceof Error ? `Session error: ${err.message}` : 'Session initialization failed.',
        5000
      );
    }
  }

  private async bootstrapGuestSession(): Promise<void> {
    const res = await this.api.createGuestSession('Friend');
    this.api.setToken(res.token);
    this.cache.setToken(res.token);
    this.user = res.user;
    this.preferences = res.preferences;
    this.cache.setUser(res.user);
    this.cache.setPreferences(res.preferences);
  }

  private async syncSessionsFromBackend(): Promise<void> {
    if (!this.backendReachable) return;
    try {
      this.sessions = await this.api.listSessions();
      this.cache.setCachedSessions(this.sessions);
      if (this.sessions.length > 0 && !this.activeSessionId) {
        await this.loadSession(this.sessions[0].id);
      }
      this.intelPanels.refreshIfOpen();
    } catch {
      // Keep cached sessions
    }
  }

  private async loadSession(sessionId: string): Promise<void> {
    this.activeSessionId = sessionId;
    if (this.backendReachable) {
      try {
        const loaded = await this.api.getSession(sessionId);
        this.activeSessionUseMemory = loaded.session.useMemory;
        this.messages = loaded.messages;
        this.cache.setCachedMessages(sessionId, this.messages);
        this.renderMessages();
        return;
      } catch {
        // Fall through to cached messages
      }
    }
    this.messages = this.cache.getCachedMessages(sessionId);
    this.renderMessages();
  }

  private async startNewSession(useMemory: boolean): Promise<void> {
    this.cancelActiveReply();
    this.activeSessionUseMemory = useMemory;
    this.messages = [];
    this.activeSessionId = null;

    if (this.backendReachable) {
      try {
        const created = await this.api.createSession({ useMemory });
        this.activeSessionId = created.id;
        this.sessions = [created, ...this.sessions];
        this.cache.setCachedSessions(this.sessions);
      } catch {
        // Will create lazily on next send
      }
    }
    this.renderMessages();
    this.showTransientNotice(useMemory ? 'New chat started' : 'Private No-Memory chat started');
  }

  private async deleteSession(sessionId: string): Promise<void> {
    if (this.backendReachable) {
      try {
        await this.api.deleteSession(sessionId);
      } catch {
        // Ignore
      }
    }
    this.sessions = this.sessions.filter((s) => s.id !== sessionId);
    this.cache.setCachedSessions(this.sessions);
    if (this.activeSessionId === sessionId) {
      this.activeSessionId = null;
      this.messages = [];
      this.renderMessages();
    }
  }

  private async summarizeSession(sessionId: string): Promise<void> {
    if (!this.backendReachable) {
      this.showTransientNotice('Cannot summarize while offline');
      return;
    }
    try {
      const updated = await this.api.summarizeSession(sessionId);
      this.sessions = this.sessions.map((s) => (s.id === updated.id ? updated : s));
      this.cache.setCachedSessions(this.sessions);
      this.showTransientNotice('Summary updated');
    } catch (err) {
      this.showTransientNotice(err instanceof Error ? err.message : 'Summarization unavailable');
    }
  }

  private cancelActiveReply(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.voiceFsm.stopSpeaking();
    this.setStreamingUi(false);
    if (this.expressionCtrl.getAnimationState() === 'thinking') {
      this.expressionCtrl.setAnimationState('idle', 'cancel');
    }
  }

  private setStreamingUi(isStreaming: boolean): void {
    this.stopStreamBtn.classList.toggle('hidden', !isStreaming);
    this.sendBtn.classList.toggle('hidden', isStreaming);
    this.sendBtn.disabled = isStreaming;
    this.chatInput.disabled = isStreaming;
    if (!isStreaming) {
      this.chatInput.focus();
    }
  }

  private async sendMessage(text: string): Promise<void> {
    this.voiceFsm.stopListening();
    this.voiceFsm.stopSpeaking();
    this.lastFailedMessage = null;
    this.messages = this.messages.filter((m) => m.role !== 'system');

    if (!this.backendReachable) {
      this.appendSystemNotice(
        'Backend is currently unreachable. Start the MIKA backend on your PC or server for live AI replies.',
        text
      );
      this.expressionCtrl.setExpression('confused', 'offline-notice');
      return;
    }

    const tempUserMsg: ChatMessage = {
      id: `local_u_${Date.now()}`,
      sessionId: this.activeSessionId ?? 'pending',
      role: 'user',
      content: text,
      expression: null,
      createdAt: new Date().toISOString()
    };
    const streamingAssistantMsg: ChatMessage = {
      id: `local_a_${Date.now()}`,
      sessionId: this.activeSessionId ?? 'pending',
      role: 'assistant',
      content: '',
      expression: 'thinking',
      createdAt: new Date().toISOString()
    };

    this.messages.push(tempUserMsg, streamingAssistantMsg);
    this.renderMessages();

    this.expressionCtrl.setAnimationState('thinking', 'chat-stream');
    this.expressionCtrl.setExpression('thinking', 'chat-stream');
    this.setStreamingUi(true);
    this.showTransientNotice('Mika is thinking...', 0);

    const abort = new AbortController();
    this.activeAbort = abort;
    let streamCompleted = false;

    try {
      await this.api.streamChat({
        sessionId: this.activeSessionId ?? undefined,
        useMemory: this.activeSessionUseMemory,
        message: text,
        signal: abort.signal,
        onEvent: (ev) => {
          if (ev.type === 'expression') {
            streamingAssistantMsg.expression = ev.expression;
            this.expressionCtrl.setExpression(ev.expression, 'ai-context');
          } else if (ev.type === 'token') {
            streamingAssistantMsg.content += ev.delta;
            this.voiceFsm.feedStreamingTokenForSpeech(ev.delta);
            this.renderMessages();
          } else if (ev.type === 'memory_proposal') {
            this.showConsentToast(ev.item);
          } else if (ev.type === 'done') {
            streamCompleted = true;
            this.aiVerifiedLive = true;
            this.updateConnectionIndicators();
            this.voiceFsm.flushStreamingSpeech();
            streamingAssistantMsg.id = ev.message.id;
            streamingAssistantMsg.sessionId = ev.session.id;
            const parsedAct = stripAndroidActionTags(ev.message.content);
            streamingAssistantMsg.content = parsedAct.cleanText || ev.message.content;
            if (parsedAct.actions.length > 0) {
              void MikaAndroidBridge.executeActions(parsedAct.actions).then((logs) => {
                if (logs.length > 0) this.showTransientNotice(logs.join(' • '), 4200);
              });
            }
            streamingAssistantMsg.expression = ev.message.expression;
            streamingAssistantMsg.createdAt = ev.message.createdAt;
            tempUserMsg.sessionId = ev.session.id;
            this.activeSessionId = ev.session.id;

            const exists = this.sessions.some((s) => s.id === ev.session.id);
            this.sessions = exists
              ? [ev.session, ...this.sessions.filter((s) => s.id !== ev.session.id)]
              : [ev.session, ...this.sessions];
            this.cache.setCachedSessions(this.sessions);
            this.cache.setCachedMessages(ev.session.id, this.messages);
            this.renderMessages();

            if (!this.voiceFsm.isSpeaking()) {
              this.expressionCtrl.setAnimationState('idle', 'chat-done');
              this.activityBanner.classList.add('hidden');
            }
          } else if (ev.type === 'error') {
            throw new MikaApiError(ev.code, ev.message, 502, ev.retryable);
          }
        }
      });

      if (!streamCompleted) {
        throw new MikaApiError('STREAM_INCOMPLETE', 'Stream ended without a final response.', 502, true);
      }
    } catch (err) {
      const isAbort = err instanceof MikaApiError && err.code === 'ABORTED';
      if (!streamingAssistantMsg.content.trim()) {
        this.messages = this.messages.filter(
          (m) => m.id !== streamingAssistantMsg.id && (isAbort || m.id !== tempUserMsg.id)
        );
      } else if (!streamCompleted) {
        this.messages = this.messages.filter(
          (m) => m.id !== streamingAssistantMsg.id && m.id !== tempUserMsg.id
        );
      }

      if (isAbort) {
        this.showTransientNotice('Stopped');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach AI provider.';
        this.lastFailedMessage = text;
        this.appendSystemNotice(msg, text);
        this.activityBanner.classList.add('hidden');
        if (err instanceof MikaApiError && err.code === 'NETWORK_OFFLINE') {
          this.backendReachable = false;
          this.aiVerifiedLive = false;
          this.updateConnectionIndicators();
        }
      }
      this.expressionCtrl.setAnimationState('idle', 'chat-error');
      this.renderMessages();
    } finally {
      this.activeAbort = null;
      this.setStreamingUi(false);
    }
  }

  private appendSystemNotice(message: string, retryPrompt?: string): void {
    this.messages.push({
      id: `sys_${Date.now()}`,
      sessionId: this.activeSessionId ?? 'local',
      role: 'system',
      content: message,
      expression: null,
      createdAt: new Date().toISOString()
    });
    if (retryPrompt) {
      this.lastFailedMessage = retryPrompt;
    }
    this.renderMessages();
  }

  private showConsentToast(item: MemoryItem): void {
    this.consentToastEl.innerHTML = '';
    this.consentToastEl.classList.remove('hidden');

    const text = document.createElement('span');
    text.textContent = `Remember this? "${item.content}"`;

    const actions = document.createElement('div');
    actions.className = 'panel-card-actions';

    const allow = document.createElement('button');
    allow.type = 'button';
    allow.className = 'text-action-btn';
    allow.textContent = 'Save';
    allow.addEventListener('click', async () => {
      await this.api.updateMemory(item.id, { approveConsent: true });
      this.consentToastEl.classList.add('hidden');
      this.showTransientNotice('Saved to memory');
    });

    const deny = document.createElement('button');
    deny.type = 'button';
    deny.className = 'text-action-btn danger';
    deny.textContent = 'Skip';
    deny.addEventListener('click', async () => {
      await this.api.deleteMemory(item.id);
      this.consentToastEl.classList.add('hidden');
    });

    actions.append(allow, deny);
    this.consentToastEl.append(text, actions);
  }

  private renderMessages(): void {
    this.chatStreamEl.innerHTML = '';
    const recent = this.messages.slice(-14);

    // Show starter quick chips only when chat is empty so active chat stays spotless
    this.quickChipsRow.classList.toggle('hidden', recent.length > 0);

    if (recent.length === 0) {
      return;
    }

    for (const msg of recent) {
      const bubble = document.createElement('div');
      bubble.className = `chat-bubble ${msg.role}`;

      const body = document.createElement('div');
      body.className = 'chat-bubble-text';
      if (msg.content) {
        renderFormattedMessage(body, msg.content);
      } else if (msg.role === 'assistant') {
        body.textContent = '…';
      }
      bubble.appendChild(body);

      if (msg.role === 'assistant' && msg.content.trim()) {
        const meta = document.createElement('div');
        meta.className = 'chat-bubble-meta';
        if (msg.expression) {
          const exprTag = document.createElement('span');
          exprTag.className = 'mini-pill';
          exprTag.textContent = msg.expression;
          meta.appendChild(exprTag);
        }
        const speakBtn = document.createElement('button');
        speakBtn.type = 'button';
        speakBtn.className = 'text-action-btn';
        speakBtn.textContent = 'Speak';
        speakBtn.addEventListener('click', () => {
          const res = this.voiceFsm.speakWithTTS(msg.content);
          this.showTransientNotice(res.message);
        });
        meta.appendChild(speakBtn);
        bubble.appendChild(meta);
      }

      if (msg.role === 'system' && this.lastFailedMessage) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'text-action-btn';
        retryBtn.textContent = 'Retry';
        const promptToRetry = this.lastFailedMessage;
        retryBtn.addEventListener('click', () => {
          if (this.backendReachable) {
            void this.sendMessage(promptToRetry);
          } else {
            void this.initializeBackendConnection().then(() => this.sendMessage(promptToRetry));
          }
        });
        bubble.appendChild(retryBtn);
      }

      this.chatStreamEl.appendChild(bubble);
    }

    this.chatStreamEl.scrollTop = this.chatStreamEl.scrollHeight;
  }

  private async toggleListening(): Promise<void> {
    if (this.voiceFsm.isListening()) {
      this.voiceFsm.stopListening();
      return;
    }
    const res = await this.voiceFsm.startListening();
    this.showTransientNotice(res.message);
  }

  private openTestingScreen(): void {
    this.isTestingOpen = true;
    this.testingScreen.getStageSlot().appendChild(this.stageHost);
    this.testingScreen.setVisible(true);
    this.onStageMoved();
  }

  private closeTestingScreen(): void {
    this.isTestingOpen = false;
    if (this.floatMode === 'popup') {
      this.floatStageSlot.appendChild(this.stageHost);
    } else {
      this.companionStageParent.appendChild(this.stageHost);
    }
    this.testingScreen.setVisible(false);
    this.onStageMoved();
  }

  private applyLayoutMode(mode: CharacterSettings['layoutMode']): void {
    this.appEl.classList.toggle('compact-mode', mode === 'compact');
    this.menuCompactLabelEl.textContent = mode === 'compact' ? 'Full Stage' : 'Compact Stage';
    this.onStageMoved();
  }

  private refreshIndicators(): void {
    const state: AnimationState = this.expressionCtrl.getAnimationState();
    const expr = this.expressionCtrl.getExpression();
    this.statusDot.dataset.state = state;
    this.floatStatusDot.dataset.state = state;
    this.floatBubbleDot.dataset.state = state;
    this.floatBubbleBadge.textContent = expr.toUpperCase();
    this.stateBadge.textContent = state === 'idle' ? expr : state;
    this.micBtn.classList.toggle('listening', state === 'listening');

    if (state === 'listening') {
      this.activityBanner.classList.remove('hidden');
      this.activityBanner.innerHTML = `<span class="wave-bars"><span></span><span></span><span></span><span></span></span> Listening...`;
    } else if (state === 'speaking') {
      this.activityBanner.classList.remove('hidden');
      this.activityBanner.innerHTML = `<span class="wave-bars"><span></span><span></span><span></span><span></span></span> Speaking...`;
    } else if (state === 'thinking') {
      this.activityBanner.classList.remove('hidden');
      this.activityBanner.textContent = 'Mika is thinking...';
    } else if (!this.activeAbort && !this.toastTimer) {
      this.activityBanner.classList.add('hidden');
    }
  }

  private buildSettingsDrawer(): HTMLDivElement {
    const backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop hidden';
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });

    const drawer = document.createElement('aside');
    drawer.className = 'settings-drawer';

    const header = document.createElement('div');
    header.className = 'drawer-header';
    header.innerHTML = `<h2>Character & Rig Settings</h2>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = 'Done';
    closeBtn.addEventListener('click', () => backdrop.classList.add('hidden'));
    header.appendChild(closeBtn);
    drawer.appendChild(header);

    const s = this.animCtrl.getSettings();

    const addToggle = (title: string, desc: string, initial: boolean, onChange: (checked: boolean) => void) => {
      const row = document.createElement('div');
      row.className = 'setting-row';
      row.innerHTML = `<label>${title}<small>${desc}</small></label>`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = initial;
      cb.addEventListener('change', () => onChange(cb.checked));
      row.appendChild(cb);
      drawer.appendChild(row);
    };

    addToggle('Eye & Pointer Tracking', 'Mika follows touch or cursor position smoothly', s.eyeTrackingEnabled, (v) =>
      this.animCtrl.updateSettings({ eyeTrackingEnabled: v })
    );
    addToggle('Natural Auto-Blink', 'Autonomous blinking with occasional double-blinks', s.autoBlinkEnabled, (v) =>
      this.animCtrl.updateSettings({ autoBlinkEnabled: v })
    );
    addToggle('Lavender Rim Lighting', 'Soft nocturnal studio glow around Mika', s.lavenderRimLight, (v) =>
      this.animCtrl.updateSettings({ lavenderRimLight: v })
    );

    const addRange = (title: string, min: number, max: number, val: number, step: number, onChange: (n: number) => void) => {
      const box = document.createElement('div');
      box.className = 'setting-slider';
      const head = document.createElement('div');
      head.className = 'setting-slider-head';
      const readout = document.createElement('span');
      readout.textContent = val.toFixed(2);
      head.innerHTML = `<span>${title}</span>`;
      head.appendChild(readout);

      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = String(step);
      range.value = String(val);
      range.addEventListener('input', () => {
        const num = parseFloat(range.value);
        readout.textContent = num.toFixed(2);
        onChange(num);
      });
      box.append(head, range);
      drawer.appendChild(box);
    };

    addRange('Animation Speed', 0.5, 1.6, s.animationSpeed, 0.05, (v) =>
      this.animCtrl.updateSettings({ animationSpeed: v })
    );
    addRange('Breathing Intensity', 0, 1.6, s.breathingIntensity, 0.05, (v) =>
      this.animCtrl.updateSettings({ breathingIntensity: v })
    );
    addRange('Mic VAD Sensitivity', 0.03, 0.25, s.vadThreshold, 0.01, (v) => {
      this.animCtrl.updateSettings({ vadThreshold: v });
      this.voiceFsm.vad.setThreshold(v);
    });

    const openLab = document.createElement('button');
    openLab.type = 'button';
    openLab.className = 'icon-btn active';
    openLab.style.width = '100%';
    openLab.style.height = '42px';
    openLab.textContent = 'Open Character Testing Lab';
    openLab.addEventListener('click', () => {
      backdrop.classList.add('hidden');
      this.openTestingScreen();
    });
    drawer.appendChild(openLab);

    backdrop.appendChild(drawer);
    return backdrop;
  }
}
