import type { Context } from '@deepseek-ai/cordis';

export function apply(ctx: Context) {
  const counter = ctx.get('org.mono.example-client.counter') as { getCount(): number; increment(): number };
  ctx.provide('org.mono.example-client-peer.view', {
    getCount: () => counter.getCount(),
    increment: () => counter.increment(),
  });
}
