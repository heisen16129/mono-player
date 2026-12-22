import { shallowReactive, type Component } from 'vue';
import type { StartupStyleSnapshot } from '../../plugins/startup-style-ui/access';

export interface StartupView {
  id: string;
  component: Component;
}

export function createStartupViews(selection: () => Promise<StartupStyleSnapshot>) {
  const views = shallowReactive(new Map<string, StartupView>());
  return {
    selection,
    register(view: StartupView) {
      if (views.has(view.id)) throw new Error('Startup view already registered: ' + view.id);
      views.set(view.id, view);
      return () => { if (views.get(view.id) === view) views.delete(view.id); };
    },
    get: (id: string) => views.get(id),
  };
}

export type StartupViews = ReturnType<typeof createStartupViews>;

declare module '@deepseek-ai/cordis/lib/types/context' {
  interface Context { 'mono.startup.views': StartupViews }
}
