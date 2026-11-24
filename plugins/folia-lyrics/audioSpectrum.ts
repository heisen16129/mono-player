const frameSize = 2048;
const windowWeights = Float64Array.from({ length: frameSize }, (_, index) => {
  const phase = 2 * Math.PI * index / frameSize;
  return .42 - .5 * Math.cos(phase) + .08 * Math.cos(2 * phase);
});

export function foliaAudioSpectrum(samples: readonly number[]): number[] {
  const real = new Float64Array(frameSize);
  const imaginary = new Float64Array(frameSize);
  for (let index = 0, reversed = 0; index < frameSize; index++) {
    real[reversed] = (samples[index] ?? 0) * windowWeights[index];
    let bit = frameSize >> 1;
    while (reversed & bit) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;
  }

  for (let width = 2; width <= frameSize; width *= 2) {
    const half = width / 2;
    for (let offset = 0; offset < half; offset++) {
      const phase = -2 * Math.PI * offset / width;
      const cosine = Math.cos(phase);
      const sine = Math.sin(phase);
      for (let first = offset; first < frameSize; first += width) {
        const second = first + half;
        const realPart = real[second] * cosine - imaginary[second] * sine;
        const imaginaryPart = real[second] * sine + imaginary[second] * cosine;
        real[second] = real[first] - realPart;
        imaginary[second] = imaginary[first] - imaginaryPart;
        real[first] += realPart;
        imaginary[first] += imaginaryPart;
      }
    }
  }

  // Match the default Web Audio analyser's byte range used by Folia.
  return Array.from({ length: frameSize / 2 }, (_, index) => {
    const decibels = 20 * Math.log10(Math.hypot(real[index], imaginary[index]) / frameSize);
    return Math.round(Math.max(0, Math.min(255, (decibels + 100) * 255 / 70)));
  });
}

export function foliaVocalLevel(bins: Uint8Array, sampleRate: number): number {
  const binHz = sampleRate / frameSize;
  const first = Math.floor(1000 / binHz);
  const last = Math.min(bins.length - 1, Math.floor(3500 / binHz));
  if (first > last) return 0;
  let sum = 0;
  for (let index = first; index <= last; index++) sum += bins[index];
  return ((sum / (last - first + 1)) / 255) ** 1.5 * 255;
}
