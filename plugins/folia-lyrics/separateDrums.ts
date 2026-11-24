import { separateDrumStem } from '@folia/services/analysis/drumStem';
import { HtdemucsWgsl, type HtdemucsWgslManifest } from '@folia/services/analysis/htdemucsWgsl/runtime';
import { readFoliaModel } from './readFoliaModel';


let activeModel: HtdemucsWgsl | undefined;

export async function runPluginHtdemucs(left: Float32Array, right: Float32Array) {
  return activeModel ? activeModel.run(left, right, { slice: 'auto' }) : null;
}

export async function separateWithFoliaModel(
  song: File, weightsFile: File, duration: number | null,
  progress: (done: number, count: number) => void, keepGoing: () => boolean,
) {
  if (activeModel) throw new Error('正在分离另一首歌曲。');
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('当前 WebView 无法使用 WebGPU 运行 Folia 模型。');
  const { weights, manifest } = await readFoliaModel<HtdemucsWgslManifest>(weightsFile, 'htdemucs');

  const context = new AudioContext({ sampleRate: 44100 });
  let decoded: AudioBuffer;
  try { decoded = await context.decodeAudioData(await song.arrayBuffer()); }
  finally { await context.close(); }
  if (duration && Math.abs(decoded.duration - duration) > 2) throw new Error('音频时长与当前歌曲不符。');
  if (!keepGoing()) return null;

  const f16 = adapter.features.has('shader-f16');
  const device = await adapter.requestDevice({ requiredFeatures: f16 ? ['shader-f16'] : [] });
  let runtime: HtdemucsWgsl | undefined;
  try {
    if (!keepGoing()) return null;
    runtime = await HtdemucsWgsl.create(device, weights, manifest, { source: 0, f16 });
    if (!keepGoing()) return null;
    if (activeModel) throw new Error('正在分离另一首歌曲。');
    activeModel = runtime;
    return await separateDrumStem(decoded.getChannelData(0), decoded.getChannelData(Math.min(1, decoded.numberOfChannels - 1)), progress, keepGoing);
  } finally {
    if (activeModel === runtime) activeModel = undefined;
    runtime?.destroy();
    device.destroy();
  }
}
