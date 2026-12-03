import { buildPlugin } from './build.mjs';
for (const source of ['kugou', 'kuwo', 'qishui', 'qq']) {
  await buildPlugin(new URL(`../nairocy-${source}/`, import.meta.url));
}
