# MIKA — Modular Voice, Lip-Sync & Future AI Architecture

## 1. Implemented in Milestone 02 (`src/voice/`)
- **`VoiceActivityDetector` (`src/voice/VoiceProvider.ts`)**: Real energy-based VAD consuming Web Audio API RMS microphone amplitude with configurable sensitivity (`Settings → Mic VAD Sensitivity`) and hang-time smoothing.
- **`WebSpeechRecognitionProvider` (`src/voice/WebSpeechVoiceProvider.ts`)**: Real browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) wrapper. Never fakes transcripts—cleanly reports when unavailable.
- **`WebSpeechSynthesisProvider` (`src/voice/WebSpeechVoiceProvider.ts`)**: Real browser `window.speechSynthesis` TTS wrapper wired to `ConversationStateMachine` so Mika automatically enters `speaking` when audio starts and returns to `idle` when finished.
- **`ConversationStateMachine` (`src/voice/ConversationStateMachine.ts`)**: Coordinates `idle` → `listening` → `thinking` → `speaking` over `MikaEventBus`.

## 2. External Providers Required for Production Android Voice & AI (Milestone 03+)
Browser Web Speech APIs vary across Android WebViews and require network access on many devices. Because `ISpeechRecognitionProvider` and `ITextToSpeechProvider` are clean interfaces, you can swap in production providers without touching the animation engine:
- **Android Native STT/TTS**: `@capacitor-community/speech-recognition` and `@capacitor-community/text-to-speech` (offline/on-device Android system engines).
- **Cloud Neural Voice / Lip-Sync**: ElevenLabs, Google Cloud TTS, or Gemini Multimodal Live API (requires API key & network; feed audio playback through a Web Audio `AnalyserNode` into `AudioLipSyncDriver` for true phoneme/amplitude lip-sync).
- **AI Brain & User-Controlled Memory**: Add a `src/brain/` module that emits structured `{ type: 'EXPRESSION_CHANGE', expression }` and `{ type: 'STATE_CHANGE', state }` events to `MikaEventBus` alongside a local SQLite/IndexedDB memory store with explicit user view/edit/delete controls.
