import type { SpectrumBand } from '../../packages/plugin-contracts/src/audio-spectrum';

export function spectrumByte(level: number): number {
  // Folia's display uses Web Audio's default -100 to -30 dB byte scale.
  const db = 20 * Math.log10(level * 0.21);
  return Math.round(Math.max(0, Math.min(255, (db + 100) * 255 / 70)));
}

export function vocalBandLevel(bands: readonly SpectrumBand[]): number | undefined {
  let weightedLevel = 0;
  let width = 0;
  for (const band of bands) {
    const overlap = Math.max(0, Math.min(3500, band.highHz) - Math.max(1000, band.lowHz));
    weightedLevel += spectrumByte(band.level) * overlap;
    width += overlap;
  }
  return width ? ((weightedLevel / width) / 255) ** 1.5 * 255 : undefined;
}
