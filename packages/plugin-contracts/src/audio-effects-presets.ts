/** Data accepted by the audio-effects.presets UI slot. No native DSP code is loaded. */
export interface AudioEffectPreset {
  name: string;
  gains: readonly number[];
  effects?: Partial<{
    highpass: number; lowpass: number; drive: number; crush: number; wow: number;
    noise: number; width: number; space: number; punch: number;
  }>;
}
export interface AudioEffectPresetSlotProps {
  /** Display name including the third-party prefix, or the current built-in/custom name. */
  selectedName: string;
  applyPreset(preset: AudioEffectPreset): void;
}
