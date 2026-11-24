import type { PlaybackAudioFrame } from '../../../packages/plugin-contracts/src/playback-events';

/** Explicit Float32 little-endian wire; legacy JSON sample arrays are rejected. */
export function decodeAudioFrame(value: unknown): PlaybackAudioFrame {
  const invalid = () => new Error('Invalid audio frame');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const frame = value as Record<string, unknown>;
  if (Object.keys(frame).sort().join(',') !== 'channels,sampleRate,samplesF32Le,sequence') throw invalid();
  for (const [key, maximum] of [['sequence', Number.MAX_SAFE_INTEGER], ['sampleRate', 4294967295], ['channels', 65535]] as const) {
    if (!Number.isSafeInteger(frame[key]) || (frame[key] as number) < 0 || (frame[key] as number) > maximum) throw invalid();
  }
  if (typeof frame.samplesF32Le !== 'string' || frame.samplesF32Le.length > 10924) throw invalid();
  let binary: string;
  try { binary = atob(frame.samplesF32Le); } catch { throw invalid(); }
  if (btoa(binary) !== frame.samplesF32Le || binary.length % 4 || binary.length > 8192) throw invalid();
  if (binary.length && (!frame.sampleRate || !frame.channels)) throw invalid();
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const samples = Array.from({ length: bytes.length / 4 }, (_, index) => view.getFloat32(index * 4, true));
  if (samples.some(sample => !Number.isFinite(sample))) throw invalid();
  return { sequence: frame.sequence as number, sampleRate: frame.sampleRate as number, channels: frame.channels as number, samples };
}
