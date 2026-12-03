import type { Context } from '@deepseek-ai/cordis';
import type { Component } from 'vue';
import StartupPage from './StartupPage.vue';

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context {
    'mono.startup-state': { getSnapshot(): { stage: string; ready: boolean } };
    'mono.startup-ui.page': { component: Component };
  }
}

export const name = 'mono.startup/page';
export const inject = ['mono.startup-state'];
export function apply(ctx: Context) {
  ctx.provide('mono.startup-ui.page', { component: StartupPage });
}
