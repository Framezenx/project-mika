import {
  ANIME_VOICE_PRESETS,
  COMPANION_MODES,
  MEMORY_CATEGORIES,
  type AnimeVoicePreset,
  type CompanionMode,
  type AuthUser,
  type ConversationSession,
  type MemoryCategory,
  type MemoryItem,
  type UsageSummary,
  type UserPreferences,
  type VoiceSettings
} from '../../../shared/src/contracts';
import type { MikaApiClient } from '../api/MikaApiClient';
import type { ConversationStateMachine } from '../voice/ConversationStateMachine';

export interface IntelligencePanelCallbacks {
  getUser: () => AuthUser | null;
  getPreferences: () => UserPreferences;
  isBackendReachable: () => boolean;
  getSessions: () => ConversationSession[];
  getActiveSessionId: () => string | null;
  onSelectSession: (sessionId: string) => Promise<void>;
  onNewSession: (useMemory: boolean) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onSummarizeSession: (sessionId: string) => Promise<void>;
  onPreferencesUpdated: (user: AuthUser, prefs: UserPreferences) => void;
  onVoiceSettingsUpdated: (settings: VoiceSettings) => void;
  onAuthChanged: (token: string | null, user: AuthUser | null, prefs?: UserPreferences) => Promise<void>;
  onNotify: (msg: string) => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: 'Preference',
  personal_info: 'Personal Info',
  conversation_summary: 'Summary',
  ongoing_project: 'Ongoing Project',
  frequent_topic: 'Frequent Topic',
  reminder_fact: 'Reminder / Fact'
};

/**
 * Clean mobile-first drawers for History, Memory & Privacy, and Personality / Voice / Account.
 * Zero developer console or user API key setup required.
 */
export class IntelligencePanels {
  private backdrop: HTMLDivElement;
  private drawer: HTMLElement;
  private titleEl: HTMLHeadingElement;
  private bodyEl: HTMLDivElement;
  private activeTab: 'history' | 'memory' | 'mind' | null = null;
  private memoriesCache: MemoryItem[] = [];
  private usageCache: UsageSummary | null = null;
  private selectedCategory: MemoryCategory | 'all' = 'all';

  constructor(
    private readonly api: MikaApiClient,
    private readonly voiceFsm: ConversationStateMachine,
    private readonly cb: IntelligencePanelCallbacks
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'drawer-backdrop hidden';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.drawer = document.createElement('aside');
    this.drawer.className = 'settings-drawer intel-drawer';

    const header = document.createElement('div');
    header.className = 'drawer-header';
    this.titleEl = document.createElement('h2');
    this.titleEl.textContent = 'MIKA';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = 'Done';
    closeBtn.addEventListener('click', () => this.close());
    header.append(this.titleEl, closeBtn);

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'intel-drawer-body';

    this.drawer.append(header, this.bodyEl);
    this.backdrop.appendChild(this.drawer);
  }

  getElement(): HTMLDivElement {
    return this.backdrop;
  }

  isOpen(): boolean {
    return this.activeTab !== null;
  }

  close(): void {
    this.activeTab = null;
    this.backdrop.classList.add('hidden');
  }

  async openHistory(): Promise<void> {
    this.activeTab = 'history';
    this.titleEl.textContent = 'Conversations';
    this.backdrop.classList.remove('hidden');
    this.renderHistory();
  }

  async openMemory(): Promise<void> {
    this.activeTab = 'memory';
    this.titleEl.textContent = 'Memory & Privacy';
    this.backdrop.classList.remove('hidden');
    await this.refreshMemories();
    this.renderMemory();
  }

  async openMindAndVoice(): Promise<void> {
    this.activeTab = 'mind';
    this.titleEl.textContent = 'Personality, Voice & Account';
    this.backdrop.classList.remove('hidden');
    this.renderMindAndVoice();
    await this.refreshUsage();
    if (this.activeTab === 'mind') {
      this.renderMindAndVoice();
    }
  }

  refreshIfOpen(): void {
    if (this.activeTab === 'history') this.renderHistory();
    else if (this.activeTab === 'memory') this.renderMemory();
    else if (this.activeTab === 'mind') this.renderMindAndVoice();
  }

  private async refreshMemories(): Promise<void> {
    if (!this.cb.isBackendReachable()) return;
    try {
      this.memoriesCache = await this.api.listMemories();
    } catch {
      // Keep last known cache
    }
  }

  private async refreshUsage(): Promise<void> {
    if (!this.cb.isBackendReachable() || !this.cb.getUser()) {
      this.usageCache = null;
      return;
    }
    try {
      this.usageCache = await this.api.getUsage();
    } catch {
      this.usageCache = null;
    }
  }

  private renderHistory(): void {
    this.bodyEl.innerHTML = '';
    const online = this.cb.isBackendReachable();

    const actions = document.createElement('div');
    actions.className = 'panel-btn-row';

    const newNormalBtn = document.createElement('button');
    newNormalBtn.type = 'button';
    newNormalBtn.className = 'icon-btn active';
    newNormalBtn.textContent = '+ New Chat';
    newNormalBtn.addEventListener('click', async () => {
      await this.cb.onNewSession(true);
      this.close();
    });

    const newPrivateBtn = document.createElement('button');
    newPrivateBtn.type = 'button';
    newPrivateBtn.className = 'icon-btn';
    newPrivateBtn.textContent = '+ No-Memory Chat';
    newPrivateBtn.title = 'Start a conversation that does not load or save long-term memory';
    newPrivateBtn.addEventListener('click', async () => {
      await this.cb.onNewSession(false);
      this.close();
    });

    actions.append(newNormalBtn, newPrivateBtn);
    this.bodyEl.appendChild(actions);

    const sessions = this.cb.getSessions();
    const activeId = this.cb.getActiveSessionId();

    if (sessions.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'panel-muted';
      empty.textContent = online
        ? 'No saved conversations yet. Say hello to Mika to begin.'
        : 'Offline — no cached conversations available on this device yet.';
      this.bodyEl.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'panel-list';

    for (const ses of sessions) {
      const card = document.createElement('div');
      card.className = `panel-card ${ses.id === activeId ? 'selected' : ''}`;

      const top = document.createElement('div');
      top.className = 'panel-card-top';

      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'panel-card-title';
      titleBtn.textContent = ses.title;
      titleBtn.addEventListener('click', async () => {
        await this.cb.onSelectSession(ses.id);
        this.close();
      });

      const badge = document.createElement('span');
      badge.className = 'mini-pill';
      badge.textContent = ses.useMemory ? `${ses.messageCount} msgs` : 'No-Memory';

      top.append(titleBtn, badge);
      card.appendChild(top);

      if (ses.summary) {
        const sum = document.createElement('p');
        sum.className = 'panel-card-sub';
        sum.textContent = ses.summary;
        card.appendChild(sum);
      }

      const rowActions = document.createElement('div');
      rowActions.className = 'panel-card-actions';

      const sumBtn = document.createElement('button');
      sumBtn.type = 'button';
      sumBtn.className = 'text-action-btn';
      sumBtn.textContent = 'Summarize';
      sumBtn.disabled = !online || ses.messageCount === 0;
      sumBtn.title = !online
        ? 'Connect to the backend to summarize with AI'
        : ses.messageCount === 0
          ? 'Send at least one message before summarizing'
          : 'Generate an AI summary of this conversation';
      sumBtn.addEventListener('click', async () => {
        sumBtn.disabled = true;
        sumBtn.textContent = 'Summarizing...';
        await this.cb.onSummarizeSession(ses.id);
        this.renderHistory();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'text-action-btn danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        await this.cb.onDeleteSession(ses.id);
        this.renderHistory();
      });

      rowActions.append(sumBtn, delBtn);
      card.appendChild(rowActions);
      list.appendChild(card);
    }

    this.bodyEl.appendChild(list);
  }

  private renderMemory(): void {
    this.bodyEl.innerHTML = '';
    const prefs = this.cb.getPreferences();
    const online = this.cb.isBackendReachable();

    const toggleRow = document.createElement('div');
    toggleRow.className = 'setting-row';
    toggleRow.innerHTML = `<label>Persistent Memory<small>Allow Mika to remember preferences, projects & summaries across chats</small></label>`;
    const memCb = document.createElement('input');
    memCb.type = 'checkbox';
    memCb.checked = prefs.memoryEnabled;
    memCb.disabled = !online;
    memCb.addEventListener('change', async () => {
      try {
        const updated = await this.api.updatePreferences({ memoryEnabled: memCb.checked });
        this.cb.onPreferencesUpdated(updated.user, updated.preferences);
        this.cb.onNotify(memCb.checked ? 'Persistent memory enabled.' : 'Persistent memory paused.');
      } catch (err) {
        memCb.checked = !memCb.checked;
        this.cb.onNotify(err instanceof Error ? err.message : 'Could not update memory setting.');
      }
    });
    toggleRow.appendChild(memCb);
    this.bodyEl.appendChild(toggleRow);

    const retRow = document.createElement('div');
    retRow.className = 'setting-row';
    retRow.innerHTML = `<label>Memory Retention<small>Automatically prune older memories after this period</small></label>`;
    const retSel = document.createElement('select');
    retSel.className = 'mika-select';
    retSel.disabled = !online;
    for (const [days, label] of [
      [30, '30 days'],
      [90, '90 days'],
      [365, '1 year'],
      [0, 'Keep until deleted']
    ] as const) {
      const opt = document.createElement('option');
      opt.value = String(days);
      opt.textContent = label;
      if (prefs.retentionDays === days) opt.selected = true;
      retSel.appendChild(opt);
    }
    retSel.addEventListener('change', async () => {
      try {
        const updated = await this.api.updatePreferences({ retentionDays: Number(retSel.value) });
        this.cb.onPreferencesUpdated(updated.user, updated.preferences);
        this.cb.onNotify('Retention preference saved.');
      } catch (err) {
        this.cb.onNotify(err instanceof Error ? err.message : 'Failed to update retention.');
      }
    });
    retRow.appendChild(retSel);
    this.bodyEl.appendChild(retRow);

    const pending = this.memoriesCache.filter((m) => m.status === 'pending_consent');
    if (pending.length > 0) {
      const consentBox = document.createElement('div');
      consentBox.className = 'consent-box';
      consentBox.innerHTML = `<strong>Consent Required (${pending.length})</strong><p>Mika detected potentially sensitive personal information. Approve only if you want it saved.</p>`;
      for (const item of pending) {
        const row = document.createElement('div');
        row.className = 'consent-item';
        const txt = document.createElement('span');
        txt.textContent = item.content;
        const btns = document.createElement('div');
        btns.className = 'panel-card-actions';

        const approve = document.createElement('button');
        approve.type = 'button';
        approve.className = 'text-action-btn';
        approve.textContent = 'Save';
        approve.addEventListener('click', async () => {
          await this.api.updateMemory(item.id, { approveConsent: true });
          await this.refreshMemories();
          this.renderMemory();
        });

        const reject = document.createElement('button');
        reject.type = 'button';
        reject.className = 'text-action-btn danger';
        reject.textContent = 'Discard';
        reject.addEventListener('click', async () => {
          await this.api.deleteMemory(item.id);
          await this.refreshMemories();
          this.renderMemory();
        });

        btns.append(approve, reject);
        row.append(txt, btns);
        consentBox.appendChild(row);
      }
      this.bodyEl.appendChild(consentBox);
    }

    const addForm = document.createElement('form');
    addForm.className = 'memory-add-form';
    const catSelect = document.createElement('select');
    catSelect.className = 'mika-select';
    catSelect.disabled = !online;
    for (const c of MEMORY_CATEGORIES) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = CATEGORY_LABELS[c];
      catSelect.appendChild(opt);
    }
    const contentInput = document.createElement('input');
    contentInput.className = 'mika-text-input';
    contentInput.placeholder = 'Add a fact, preference, or reminder for Mika...';
    contentInput.disabled = !online;
    const addBtn = document.createElement('button');
    addBtn.type = 'submit';
    addBtn.className = 'icon-btn active';
    addBtn.textContent = 'Add';
    addBtn.disabled = !online;

    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = contentInput.value.trim();
      if (!val) return;
      try {
        await this.api.createMemory(catSelect.value as MemoryCategory, val, true);
        contentInput.value = '';
        await this.refreshMemories();
        this.renderMemory();
        this.cb.onNotify('Memory saved.');
      } catch (err) {
        this.cb.onNotify(err instanceof Error ? err.message : 'Could not save memory.');
      }
    });
    addForm.append(catSelect, contentInput, addBtn);
    this.bodyEl.appendChild(addForm);

    const filterRow = document.createElement('div');
    filterRow.className = 'chip-row';
    for (const cat of ['all', ...MEMORY_CATEGORIES] as const) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `chip-btn ${this.selectedCategory === cat ? 'active' : ''}`;
      chip.textContent = cat === 'all' ? 'All' : CATEGORY_LABELS[cat];
      chip.addEventListener('click', () => {
        this.selectedCategory = cat;
        this.renderMemory();
      });
      filterRow.appendChild(chip);
    }
    this.bodyEl.appendChild(filterRow);

    const activeItems = this.memoriesCache.filter(
      (m) => m.status === 'active' && (this.selectedCategory === 'all' || m.category === this.selectedCategory)
    );

    const list = document.createElement('div');
    list.className = 'panel-list';
    if (activeItems.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'panel-muted';
      empty.textContent = online
        ? 'No memories in this category yet.'
        : 'Offline — connect to the backend to view or edit synced memories.';
      list.appendChild(empty);
    } else {
      for (const item of activeItems) {
        const card = document.createElement('div');
        card.className = 'panel-card';
        const top = document.createElement('div');
        top.className = 'panel-card-top';
        const pill = document.createElement('span');
        pill.className = 'mini-pill';
        pill.textContent = CATEGORY_LABELS[item.category];
        const date = document.createElement('span');
        date.className = 'panel-muted-xs';
        date.textContent = new Date(item.updatedAt).toLocaleDateString();
        top.append(pill, date);

        const body = document.createElement('p');
        body.className = 'panel-card-body';
        body.textContent = item.content;

        const actions = document.createElement('div');
        actions.className = 'panel-card-actions';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'text-action-btn';
        editBtn.textContent = 'Edit';
        editBtn.disabled = !online;
        editBtn.addEventListener('click', async () => {
          const next = window.prompt('Edit memory:', item.content);
          if (!next || next.trim() === item.content) return;
          await this.api.updateMemory(item.id, { content: next.trim() });
          await this.refreshMemories();
          this.renderMemory();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'text-action-btn danger';
        delBtn.textContent = 'Delete';
        delBtn.disabled = !online;
        delBtn.addEventListener('click', async () => {
          await this.api.deleteMemory(item.id);
          await this.refreshMemories();
          this.renderMemory();
        });

        actions.append(editBtn, delBtn);
        card.append(top, body, actions);
        list.appendChild(card);
      }
    }
    this.bodyEl.appendChild(list);

    const dangerRow = document.createElement('div');
    dangerRow.className = 'panel-btn-row danger-zone';

    const clearMemBtn = document.createElement('button');
    clearMemBtn.type = 'button';
    clearMemBtn.className = 'icon-btn danger-btn';
    clearMemBtn.textContent = 'Clear All Memories';
    clearMemBtn.disabled = !online;
    clearMemBtn.addEventListener('click', async () => {
      if (!window.confirm('Delete all stored Mika memories for your account?')) return;
      await this.api.clearAllMemories();
      this.memoriesCache = [];
      this.renderMemory();
      this.cb.onNotify('All memories cleared.');
    });

    const delAcctBtn = document.createElement('button');
    delAcctBtn.type = 'button';
    delAcctBtn.className = 'icon-btn danger-btn';
    delAcctBtn.textContent = 'Delete Account & Data';
    delAcctBtn.disabled = !online;
    delAcctBtn.addEventListener('click', async () => {
      if (!window.confirm('Permanently delete your account, conversations, and memories? This cannot be undone.')) return;
      await this.api.deleteAccount();
      await this.cb.onAuthChanged(null, null);
      this.close();
      this.cb.onNotify('Account and all data permanently deleted.');
    });

    dangerRow.append(clearMemBtn, delAcctBtn);
    this.bodyEl.appendChild(dangerRow);
  }

  private renderMindAndVoice(): void {
    this.bodyEl.innerHTML = '';
    const prefs = this.cb.getPreferences();
    const voice = this.voiceFsm.getVoiceSettings();
    const user = this.cb.getUser();
    const online = this.cb.isBackendReachable();

    // Personality Section
    const pHeading = document.createElement('h3');
    pHeading.className = 'panel-section-title';
    pHeading.textContent = 'Mika Personality';
    this.bodyEl.appendChild(pHeading);

    const addSlider = (label: string, val: number, min: number, max: number, step: number, onCommit: (n: number) => void) => {
      const box = document.createElement('div');
      box.className = 'setting-slider';
      const head = document.createElement('div');
      head.className = 'setting-slider-head';
      const readout = document.createElement('span');
      readout.textContent = val.toFixed(2);
      head.innerHTML = `<span>${label}</span>`;
      head.appendChild(readout);
      const range = document.createElement('input');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = String(step);
      range.value = String(val);
      range.addEventListener('input', () => {
        readout.textContent = parseFloat(range.value).toFixed(2);
      });
      range.addEventListener('change', () => onCommit(parseFloat(range.value)));
      box.append(head, range);
      this.bodyEl.appendChild(box);
    };

    const savePersonality = async (patch: Partial<UserPreferences['personality']>) => {
      if (!online) {
        this.cb.onNotify('Offline — personality changes sync when reconnected.');
        return;
      }
      try {
        const res = await this.api.updatePreferences({ personality: patch });
        this.cb.onPreferencesUpdated(res.user, res.preferences);
      } catch (err) {
        this.cb.onNotify(err instanceof Error ? err.message : 'Failed to save personality.');
      }
    };

    const modeRow = document.createElement('div');
    modeRow.className = 'setting-row';
    modeRow.innerHTML = `<label>Companion Mode<small>Switch between affectionate GF companion, friend, coding, or work focus</small></label>`;
    const modeSel = document.createElement('select');
    modeSel.className = 'mika-select';
    modeSel.disabled = !online;
    const activeMode = prefs.personality.companionMode ?? 'girlfriend';
    for (const m of COMPANION_MODES) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.label;
      if (activeMode === m.id) opt.selected = true;
      modeSel.appendChild(opt);
    }
    modeSel.addEventListener('change', () => {
      void savePersonality({ companionMode: modeSel.value as CompanionMode });
      this.cb.onNotify(`Switched Mika mode to ${modeSel.options[modeSel.selectedIndex]?.textContent ?? modeSel.value}.`);
    });
    modeRow.appendChild(modeSel);
    this.bodyEl.appendChild(modeRow);

    addSlider('Warmth', prefs.personality.warmth, 0, 1, 0.05, (v) => void savePersonality({ warmth: v }));
    addSlider('Playfulness', prefs.personality.playfulness, 0, 1, 0.05, (v) => void savePersonality({ playfulness: v }));
    addSlider('Curiosity', prefs.personality.curiosity, 0, 1, 0.05, (v) => void savePersonality({ curiosity: v }));

    const verbRow = document.createElement('div');
    verbRow.className = 'setting-row';
    verbRow.innerHTML = `<label>Reply Length<small>Balance between crisp chat and deeper explanations</small></label>`;
    const verbSel = document.createElement('select');
    verbSel.className = 'mika-select';
    verbSel.disabled = !online;
    for (const optVal of ['concise', 'balanced', 'detailed'] as const) {
      const opt = document.createElement('option');
      opt.value = optVal;
      opt.textContent = optVal[0].toUpperCase() + optVal.slice(1);
      if (prefs.personality.verbosity === optVal) opt.selected = true;
      verbSel.appendChild(opt);
    }
    verbSel.addEventListener('change', () =>
      void savePersonality({ verbosity: verbSel.value as UserPreferences['personality']['verbosity'] })
    );
    verbRow.appendChild(verbSel);
    this.bodyEl.appendChild(verbRow);

    const followUpRow = document.createElement('div');
    followUpRow.className = 'setting-row';
    followUpRow.innerHTML = `<label>Proactive Follow-Ups<small>Let Mika ask a natural follow-up question when it fits</small></label>`;
    const followUpCb = document.createElement('input');
    followUpCb.type = 'checkbox';
    followUpCb.checked = prefs.personality.proactiveFollowUps;
    followUpCb.disabled = !online;
    followUpCb.addEventListener('change', () =>
      void savePersonality({ proactiveFollowUps: followUpCb.checked })
    );
    followUpRow.appendChild(followUpCb);
    this.bodyEl.appendChild(followUpRow);

    // Voice Output Section (Neural Anime Voice + Fallback)
    const vHeading = document.createElement('h3');
    vHeading.className = 'panel-section-title';
    vHeading.textContent = 'Anime Voice Playback';
    this.bodyEl.appendChild(vHeading);

    const engineRow = document.createElement('div');
    engineRow.className = 'setting-row';
    engineRow.innerHTML = `<label>Voice Engine<small>Neural Anime Voice uses real audio-driven lip-sync via backend</small></label>`;
    const engineSel = document.createElement('select');
    engineSel.className = 'mika-select';
    for (const [val, label] of [
      ['neural', 'Neural Anime Voice (Realistic)'],
      ['browser', 'System Browser Voice (Offline)']
    ] as const) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (voice.engine === val) opt.selected = true;
      engineSel.appendChild(opt);
    }
    engineSel.addEventListener('change', () => {
      const next = { ...this.voiceFsm.getVoiceSettings(), engine: engineSel.value as VoiceSettings['engine'] };
      this.voiceFsm.updateVoiceSettings(next);
      this.cb.onVoiceSettingsUpdated(next);
      this.renderMindAndVoice();
    });
    engineRow.appendChild(engineSel);
    this.bodyEl.appendChild(engineRow);

    if (voice.engine === 'neural') {
      const animeVoiceRow = document.createElement('div');
      animeVoiceRow.className = 'setting-row';
      animeVoiceRow.innerHTML = `<label>Anime Voice Character<small>Expressive neural voice matching Mika's active emotion</small></label>`;
      const animeSel = document.createElement('select');
      animeSel.className = 'mika-select';
      for (const preset of ANIME_VOICE_PRESETS) {
        const opt = document.createElement('option');
        opt.value = preset.id;
        opt.textContent = preset.label;
        if (voice.animeVoice === preset.id) opt.selected = true;
        animeSel.appendChild(opt);
      }
      animeSel.addEventListener('change', () => {
        const next = {
          ...this.voiceFsm.getVoiceSettings(),
          animeVoice: animeSel.value as AnimeVoicePreset
        };
        this.voiceFsm.updateVoiceSettings(next);
        this.cb.onVoiceSettingsUpdated(next);
      });
      animeVoiceRow.appendChild(animeSel);
      this.bodyEl.appendChild(animeVoiceRow);
    }

    const autoRow = document.createElement('div');
    autoRow.className = 'setting-row';
    autoRow.innerHTML = `<label>Auto-Speak Replies<small>Speak Mika's responses aloud automatically with lip-sync</small></label>`;
    const autoCb = document.createElement('input');
    autoCb.type = 'checkbox';
    autoCb.checked = voice.autoSpeakReplies;
    autoCb.addEventListener('change', () => {
      const next = { ...this.voiceFsm.getVoiceSettings(), autoSpeakReplies: autoCb.checked };
      this.voiceFsm.updateVoiceSettings(next);
      this.cb.onVoiceSettingsUpdated(next);
    });
    autoRow.appendChild(autoCb);
    this.bodyEl.appendChild(autoRow);

    const voices = this.voiceFsm.listVoices();
    const voiceRow = document.createElement('div');
    voiceRow.className = 'setting-row';
    voiceRow.innerHTML = `<label>Fallback System Voice<small>${voices.length ? `${voices.length} browser voices detected` : 'Auto-picks natural female voice'}</small></label>`;
    const voiceSel = document.createElement('select');
    voiceSel.className = 'mika-select';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'Auto (Best Youthful Female)';
    voiceSel.appendChild(defOpt);
    for (const v of voices.slice(0, 40)) {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      if (v.voiceURI === voice.voiceURI) opt.selected = true;
      voiceSel.appendChild(opt);
    }
    voiceSel.addEventListener('change', () => {
      const next = { ...this.voiceFsm.getVoiceSettings(), voiceURI: voiceSel.value };
      this.voiceFsm.updateVoiceSettings(next);
      this.cb.onVoiceSettingsUpdated(next);
    });
    voiceRow.appendChild(voiceSel);
    this.bodyEl.appendChild(voiceRow);

    addSlider('Speech Speed', voice.rate, 0.75, 1.4, 0.05, (v) => {
      const next = { ...this.voiceFsm.getVoiceSettings(), rate: v };
      this.voiceFsm.updateVoiceSettings(next);
      this.cb.onVoiceSettingsUpdated(next);
    });
    addSlider('Fallback Pitch', voice.pitch, 0.8, 1.4, 0.05, (v) => {
      const next = { ...this.voiceFsm.getVoiceSettings(), pitch: v };
      this.voiceFsm.updateVoiceSettings(next);
      this.cb.onVoiceSettingsUpdated(next);
    });

    const voiceBtns = document.createElement('div');
    voiceBtns.className = 'panel-btn-row';
    const testTts = document.createElement('button');
    testTts.type = 'button';
    testTts.className = 'icon-btn active';
    testTts.textContent = 'Test Mika Voice';
    testTts.addEventListener('click', () => {
      const res = this.voiceFsm.speakWithTTS(
        'Hey! It is me, Mika! How do I sound now? I am so excited to talk with you!'
      );
      this.cb.onNotify(res.message);
    });
    const stopTts = document.createElement('button');
    stopTts.type = 'button';
    stopTts.className = 'icon-btn';
    stopTts.textContent = 'Stop Speaking';
    stopTts.addEventListener('click', () => this.voiceFsm.stopSpeaking());
    voiceBtns.append(testTts, stopTts);
    this.bodyEl.appendChild(voiceBtns);

    // Account & Usage Section (Zero API Keys)
    const aHeading = document.createElement('h3');
    aHeading.className = 'panel-section-title';
    aHeading.textContent = 'Managed Account (No API Keys Needed)';
    this.bodyEl.appendChild(aHeading);

    const acctInfo = document.createElement('p');
    acctInfo.className = 'panel-muted';
    acctInfo.textContent = user
      ? `Signed in as ${user.displayName}${user.isGuest ? ' (Guest session)' : ` (${user.email})`}. AI inference and neural voice are handled securely by the MIKA backend.`
      : 'Not signed in yet. Sign in or continue as a managed guest.';
    this.bodyEl.appendChild(acctInfo);

    if (this.usageCache) {
      const usageCard = document.createElement('div');
      usageCard.className = 'panel-card';
      const resetStr = new Date(this.usageCache.resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      usageCard.innerHTML =
        `<div class="panel-card-top"><strong>Usage Quota</strong><span class="mini-pill">${this.usageCache.dailyMessagesUsed} / ${this.usageCache.dailyMessageLimit} today</span></div>` +
        `<p class="panel-card-sub">Rate window: ${this.usageCache.windowRequestsUsed}/${this.usageCache.windowRequestLimit} req/min • Daily quota resets at ${resetStr}.</p>`;
      this.bodyEl.appendChild(usageCard);
    }

    const authForm = document.createElement('form');
    authForm.className = 'auth-mini-form';
    const emailInput = document.createElement('input');
    emailInput.type = 'email';
    emailInput.className = 'mika-text-input';
    emailInput.placeholder = 'Email address';
    emailInput.disabled = !online;
    const passInput = document.createElement('input');
    passInput.type = 'password';
    passInput.className = 'mika-text-input';
    passInput.placeholder = 'Password (min 8 chars)';
    passInput.disabled = !online;
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'mika-text-input';
    nameInput.placeholder = 'Display name (optional)';
    nameInput.disabled = !online;

    const authBtns = document.createElement('div');
    authBtns.className = 'panel-btn-row';
    const loginBtn = document.createElement('button');
    loginBtn.type = 'button';
    loginBtn.className = 'icon-btn active';
    loginBtn.textContent = 'Sign In';
    loginBtn.disabled = !online;
    loginBtn.addEventListener('click', async () => {
      try {
        const res = await this.api.login(emailInput.value.trim(), passInput.value);
        await this.cb.onAuthChanged(res.token, res.user, res.preferences);
        await this.refreshUsage();
        this.cb.onNotify(`Welcome back, ${res.user.displayName}.`);
        this.renderMindAndVoice();
      } catch (err) {
        this.cb.onNotify(err instanceof Error ? err.message : 'Sign in failed.');
      }
    });

    const regBtn = document.createElement('button');
    regBtn.type = 'button';
    regBtn.className = 'icon-btn';
    regBtn.textContent = 'Create Account';
    regBtn.disabled = !online;
    regBtn.addEventListener('click', async () => {
      try {
        const res = await this.api.register(emailInput.value.trim(), passInput.value, nameInput.value.trim());
        await this.cb.onAuthChanged(res.token, res.user, res.preferences);
        await this.refreshUsage();
        this.cb.onNotify(`Account created for ${res.user.displayName}.`);
        this.renderMindAndVoice();
      } catch (err) {
        this.cb.onNotify(err instanceof Error ? err.message : 'Registration failed.');
      }
    });

    authBtns.append(loginBtn, regBtn);
    if (user) {
      const logoutBtn = document.createElement('button');
      logoutBtn.type = 'button';
      logoutBtn.className = 'icon-btn';
      logoutBtn.textContent = 'Sign Out';
      logoutBtn.addEventListener('click', async () => {
        try {
          if (online) await this.api.logout();
        } catch {
          // Clear local session regardless
        }
        this.usageCache = null;
        await this.cb.onAuthChanged(null, null);
        this.cb.onNotify('Signed out.');
        this.renderMindAndVoice();
      });
      authBtns.appendChild(logoutBtn);
    }

    authForm.append(emailInput, passInput, nameInput, authBtns);
    this.bodyEl.appendChild(authForm);
  }
}
