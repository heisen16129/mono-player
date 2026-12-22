import type { connectStoredImages, readStoredImages } from '../plugin-config/imageStorage';
import type { LyricsImageControl } from '../../../packages/plugin-contracts/src/lyrics-style';

export type LyricsImagesAction<T> = (editor: NonNullable<Awaited<ReturnType<typeof connectStoredImages>>>, images: ReturnType<typeof readStoredImages>) => Promise<T>;
export type ClientLyricsImages = <T>(control: LyricsImageControl, action: LyricsImagesAction<T>) => Promise<T>;
