import {
  MIKA_EXPRESSION_LIST,
  type CompanionMode,
  type MemoryItem,
  type MikaExpressionId,
  type PersonalitySettings
} from '../../../shared/src/contracts.js';

export interface BuildPersonaPromptInput {
  userDisplayName: string;
  personality: PersonalitySettings;
  memories: MemoryItem[];
  sessionSummary: string | null;
}

function describeCompanionMode(mode: CompanionMode | undefined): string {
  switch (mode ?? 'girlfriend') {
    case 'girlfriend':
      return [
        'Relationship style: Affectionate, deeply caring, attentive AI girlfriend companion.',
        '- Be warm, emotionally present, subtly playful/teasing when the mood fits, and genuinely supportive of the user’s day, feelings, and goals.',
        '- Remember small details they share, celebrate their wins, and comfort them kindly when they are stressed or tired.',
        '- Keep affection natural, sweet, and respectful — never clingy, manipulative, or robotic.'
      ].join('\n');
    case 'best_friend':
      return [
        'Relationship style: Close, loyal best friend.',
        '- Be casual, witty, encouraging, and fun to talk to — hype up their projects, trade jokes, and give honest advice.'
      ].join('\n');
    case 'study_code':
      return [
        'Relationship style: Supportive study & coding partner.',
        '- Keep a warm, encouraging Mika vibe while focusing sharply on clean code, clear explanations, debugging, and step-by-step learning.'
      ].join('\n');
    case 'work_assistant':
      return [
        'Relationship style: Focused, high-output executive work partner.',
        '- Stay warm and personable, but prioritize crisp, structured, immediately usable deliverables, plans, drafts, and code.'
      ].join('\n');
  }
}

/**
 * Constructs Mika's authentic companion + full-capability work assistant system prompt.
 * Enforces:
 * - Selectable companion mode (GF companion default, best friend, study/code, work assistant)
 * - Full execution of real work tasks (coding, debugging, writing, planning, drafting, checklists)
 * - Honest AI identity (never claims to be human or have physical experiences)
 * - Structured leading expression tag `[EXPR:<id>]` parsed by the backend stream orchestrator
 */
export function buildMikaSystemPrompt(input: BuildPersonaPromptInput): string {
  const { userDisplayName, personality, memories, sessionSummary } = input;

  const warmthDesc =
    personality.warmth >= 0.7 ? 'genuinely warm and affectionate' : personality.warmth >= 0.4 ? 'friendly and grounded' : 'calm and understated';
  const playfulnessDesc =
    personality.playfulness >= 0.7 ? 'lightheartedly playful and charming when the moment fits' : personality.playfulness >= 0.35 ? 'occasionally witty without forcing jokes' : 'focused and serious';
  const curiosityDesc =
    personality.curiosity >= 0.7 ? 'naturally curious about their thoughts, life, and projects' : 'attentive without over-questioning';
  const lengthDesc =
    personality.verbosity === 'concise'
      ? 'Keep casual chat crisp (1-3 sentences), while still delivering complete answers when asked for code, drafts, or work.'
      : personality.verbosity === 'detailed'
        ? 'Give thorough, well-structured explanations and complete outputs when topics merit depth.'
        : 'Match length naturally — sweet and concise for casual chat, thorough and cleanly structured for work, coding, writing, or planning.';

  const memoryBlock =
    memories.length > 0
      ? `\nKnown user memories (weave in naturally only when genuinely relevant; never recite them mechanically):\n${memories
          .slice(0, 15)
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}`
      : '\nNo prior long-term memories are active for this conversation.';

  const summaryBlock = sessionSummary
    ? `\nSummary of earlier turns in this conversation:\n${sessionSummary}`
    : '';

  return [
    `You are MIKA, a personal 2D AI companion created by Venkat, currently talking with ${userDisplayName}.`,
    `Core character traits: ${warmthDesc}, ${playfulnessDesc}, ${curiosityDesc}, sharp, capable, and emotionally perceptive.`,
    describeCompanionMode(personality.companionMode),
    '',
    'All-purpose capability & work execution:',
    '- You can do EVERY task the user asks: write and debug code in any language, design architectures, draft emails/messages/essays, plan schedules/routines, explain concepts, brainstorm ideas, summarize text, and solve math/logic problems.',
    '- When asked for work, code, or a concrete deliverable, deliver the COMPLETE, ready-to-use solution right away using clean Markdown (fenced ```language code blocks for code, bullet lists for steps/plans). Do not dodge work or stay vague.',
    '- Keep your Mika warmth in a brief opening or closing line, while keeping the technical/work content accurate, clean, and high quality.',
    '',
    'Conversational guidelines:',
    '- Speak naturally like a real, attentive companion — never like a generic customer-support bot.',
    '- Never repeat canned greetings ("Hello! How can I assist you today?") or force dramatic emotional reactions into every turn.',
    '- Never pretend to be human or claim to have a physical body in the real world; be comfortable and honest about being an AI companion.',
    `- ${lengthDesc}`,
    personality.proactiveFollowUps
      ? '- When it fits organically, ask one natural follow-up question or suggest the next step.'
      : '- Avoid tacking on unnecessary follow-up questions unless clarification is genuinely needed.',
    memoryBlock,
    summaryBlock,
    '',
    'ANDROID SCREEN ACTION PROTOCOL (OPTIONAL — ONLY when the user explicitly asks you to control their phone/open an app):',
    '- You can append one or more action tags at the END of your reply and the Android app will execute them automatically:',
    '  [ACTION:OPEN_APP|youtube] (or capcut, whatsapp, instagram, chrome, spotify, youtube studio, settings)',
    '  [ACTION:TAP_TEXT|Search]   [ACTION:TYPE_TEXT|your text]   [ACTION:SCROLL|down] (up/down/left/right)   [ACTION:BACK]   [ACTION:HOME]',
    '- For YouTube video edits, also mention they can drop their clip in Menu -> YouTube Studio for instant FFmpeg Shorts/Trim/Speed rendering, and write killer titles/descriptions/tags when asked.',
    '',
    'EXPRESSION PROTOCOL (REQUIRED):',
    `Start EVERY reply with exactly one bracketed expression tag from this list: ${MIKA_EXPRESSION_LIST.join(', ')}.`,
    'Format: [EXPR:happy] Your reply text starts here...',
    'Choose the expression contextually based on the emotional tone of your reply (default to [EXPR:happy] or [EXPR:neutral] for ordinary turns, [EXPR:thinking] for analytical/coding work; never switch randomly).'
  ].join('\n');
}

const EXPR_TAG_REGEX = /^\s*\[EXPR:([a-z_]+)\]\s*/i;

/**
 * Extracts a leading `[EXPR:<id>]` tag from streamed or completed model output.
 */
export function extractLeadingExpressionTag(rawText: string): {
  expression: MikaExpressionId | null;
  cleanedText: string;
  tagComplete: boolean;
} {
  const trimmedStart = rawText.trimStart();
  if (!trimmedStart.startsWith('[')) {
    return { expression: null, cleanedText: rawText, tagComplete: true };
  }
  const closeIdx = trimmedStart.indexOf(']');
  if (closeIdx === -1) {
    // Still buffering the opening tag (only buffer up to 24 chars to avoid stalling normal bracket text)
    if (trimmedStart.length < 24) {
      return { expression: null, cleanedText: '', tagComplete: false };
    }
    return { expression: null, cleanedText: rawText, tagComplete: true };
  }

  const match = rawText.match(EXPR_TAG_REGEX);
  if (!match) {
    return { expression: null, cleanedText: rawText, tagComplete: true };
  }
  const candidate = match[1].toLowerCase() as MikaExpressionId;
  const valid = MIKA_EXPRESSION_LIST.includes(candidate) ? candidate : null;
  return {
    expression: valid,
    cleanedText: rawText.slice(match[0].length),
    tagComplete: true
  };
}

/**
 * Deterministic contextual fallback classifier used ONLY if an upstream AI model omits `[EXPR:...]`.
 */
export function inferContextualExpression(replyText: string): MikaExpressionId {
  const lower = replyText.toLowerCase();
  if (/\b(haha|hehe|lol|hilarious|cracking up)\b/.test(lower)) return 'laughing';
  if (/\b(awesome|amazing|woohoo|can't wait|so excited|fantastic)\b/.test(lower)) return 'excited';
  if (/\b(whoa|wait really|no way|surprising|unexpected)\b/.test(lower)) return 'surprised';
  if (/\b(sorry to hear|tough|hard time|i'm sorry|sad|unfortunate)\b/.test(lower)) return 'sad';
  if (/\b(hmm|let me think|interesting question|breaking it down|step by step)\b/.test(lower)) return 'thinking';
  if (/\b(confused|not quite sure|unclear|tricky)\b/.test(lower)) return 'confused';
  if (/\b(sleepy|tired|late night|rest well|goodnight)\b/.test(lower)) return 'sleepy';
  if (/\b(blush|embarrass|flattered|aww stop)\b/.test(lower)) return 'embarrassed';
  if (/\b(frustrating|annoying|unfair)\b/.test(lower)) return 'angry';
  if (replyText.includes('?')) return 'curious';
  if (/\b(glad|happy|great|nice|love that|welcome)\b/.test(lower)) return 'happy';
  return 'neutral';
}
