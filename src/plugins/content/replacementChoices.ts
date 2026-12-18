export type ReplacementChoice = 'mono' | { pluginId: string; slotId: string; moduleId?: string };

const key = 'mono.ui.replacement-choices';

export function createReplacementChoices(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
  const choices = new Map<string, ReplacementChoice>();
  const listeners = new Set<() => void>();
  try {
    const saved = JSON.parse(storage?.getItem(key) ?? '{}') as Record<string, ReplacementChoice>;
    for (const [target, choice] of Object.entries(saved)) {
      if (choice === 'mono' || (choice && typeof choice === 'object'
        && typeof choice.pluginId === 'string' && typeof choice.slotId === 'string'
        && (choice.moduleId === undefined || typeof choice.moduleId === 'string'))) choices.set(target, choice);
    }
  } catch { /* Invalid saved choices fall back to the existing defaults. */ }
  return {
    get: (target: string) => choices.get(target),
    set(target: string, choice: ReplacementChoice) {
      const next = new Map(choices).set(target, choice);
      storage?.setItem(key, JSON.stringify(Object.fromEntries(next)));
      choices.set(target, choice);
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export type ReplacementChoices = ReturnType<typeof createReplacementChoices>;

export function replacementPluginId(choice: ReplacementChoice | undefined) {
  return typeof choice === 'object' ? choice.pluginId : undefined;
}

let choices: ReplacementChoices | undefined;
export function getReplacementChoices() {
  return choices ??= createReplacementChoices(globalThis.localStorage);
}
