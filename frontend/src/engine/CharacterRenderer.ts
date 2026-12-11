import type {
  CharacterParameters,
  CharacterSettings,
  RendererStatus
} from '../types/character';

/**
 * Modular rendering contract.
 * Any backend (Live2DCubismAdapter or InterimPuppetRenderer) implements this interface
 * so the UI, AnimationController, and ExpressionController remain 100% renderer-agnostic.
 */
export interface ICharacterRenderer {
  mount(container: HTMLElement): Promise<RendererStatus>;
  render(params: CharacterParameters, settings: CharacterSettings, elapsedSec: number): void;
  resize(): void;
  getStatus(): RendererStatus;
  dispose(): void;
}
