export interface SpectrumBand {
  lowHz: number;
  highHz: number;
  level: number;
}

export interface SpectrumOnset {
  id: number;
  positionSeconds: number;
  strength: number;
}

export interface SpectrumFrame {
  bands: readonly SpectrumBand[];
  onset?: SpectrumOnset;
}

export type SubscribeSpectrum = (
  options: { bandCount: number },
  listener: (bands: readonly SpectrumBand[], onset?: SpectrumOnset) => void,
) => () => void;
