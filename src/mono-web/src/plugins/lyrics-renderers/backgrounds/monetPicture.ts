import type { MonetBackgroundTuning, Theme } from './folia/types';
import type { MonetBackgroundPaintReply, MonetBackgroundPaintRequest } from './folia/monetBackground.worker';

const pictures = new Map<string, Promise<Blob>>();
const pictureLimit = 8;

export function monetPictureKey(source: string, tuning: MonetBackgroundTuning, theme: Theme) {
  return JSON.stringify([
    source, theme.backgroundColor, theme.primaryColor, theme.accentColor,
    tuning.backgroundBlurPx, tuning.backgroundGrayscale, tuning.backgroundSaturation,
    tuning.backgroundWash, tuning.backgroundWashColorMode, tuning.backgroundWashCustomColor,
    tuning.backgroundOverlayOpacity, tuning.backgroundStreaksEnabled,
  ]);
}

async function paint(source: string, tuning: MonetBackgroundTuning, colors: Theme) {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = source;
  await image.decode();
  const bitmap = await createImageBitmap(image);
  let worker: Worker | undefined;
  try {
    const painter = worker = new Worker(new URL('./folia/monetBackground.worker.ts', import.meta.url), { type: 'module' });
    return await new Promise<Blob>((resolve, reject) => {
      painter.onmessage = ({ data }: MessageEvent<MonetBackgroundPaintReply>) => {
        if ('error' in data) reject(new Error(data.error));
        else resolve(data.picture);
      };
      painter.onerror = () => reject(new Error('莫奈背景处理失败'));
      painter.onmessageerror = () => reject(new Error('莫奈背景处理结果无法读取'));
      painter.postMessage({ id: 0, image: bitmap, colors, tuning, blurPx: tuning.backgroundBlurPx } satisfies MonetBackgroundPaintRequest, [bitmap]);
    });
  } finally {
    worker?.terminate();
    bitmap.close();
  }
}

export function getMonetPicture(key: string, source: string, tuning: MonetBackgroundTuning, theme: Theme, samplingSource?: (url: string) => Promise<string>) {
  const cached = pictures.get(key);
  if (cached) pictures.delete(key);
  const paintTuning = { ...tuning };
  const colors = { ...theme };
  const picture = cached ?? (samplingSource ? samplingSource(source) : Promise.resolve(source))
    .then(url => paint(url, paintTuning, colors)).catch(error => {
    if (pictures.get(key) === picture) pictures.delete(key);
    throw error;
  });
  pictures.set(key, picture);
  if (pictures.size > pictureLimit) pictures.delete(pictures.keys().next().value!);
  return picture;
}
