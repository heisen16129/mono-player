import { buildPlugin } from '../nairocy-shared/build.mjs';
await buildPlugin(new URL('./', import.meta.url));
