import type { MikaEvent } from '../types/character';

type EventHandler<T extends MikaEvent = MikaEvent> = (event: T) => void;

/**
 * Decoupled event bus separating future AI brain / voice pipeline
 * from character animation and rendering subsystems.
 */
export class MikaEventBus {
  private listeners = new Map<string, Set<EventHandler>>();
  private wildcardListeners = new Set<EventHandler>();
  private history: MikaEvent[] = [];
  private readonly maxHistory = 60;

  on<K extends MikaEvent['type']>(
    type: K,
    handler: EventHandler<Extract<MikaEvent, { type: K }>>
  ): () => void {
    let bucket = this.listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(handler as EventHandler);
    return () => bucket?.delete(handler as EventHandler);
  }

  onAny(handler: EventHandler): () => void {
    this.wildcardListeners.add(handler);
    return () => this.wildcardListeners.delete(handler);
  }

  emit(event: MikaEvent): void {
    if (event.type !== 'AUDIO_LEVEL') {
      this.history.unshift(event);
      if (this.history.length > this.maxHistory) {
        this.history.length = this.maxHistory;
      }
    }

    const bucket = this.listeners.get(event.type);
    if (bucket) {
      for (const fn of bucket) fn(event);
    }
    for (const fn of this.wildcardListeners) fn(event);
  }

  getHistory(): readonly MikaEvent[] {
    return this.history;
  }

  clearHistory(): void {
    this.history = [];
  }
}
