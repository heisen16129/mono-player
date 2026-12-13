import {
  computed, createApp, defineComponent, h, inject, onErrorCaptured, onUnmounted, provide, ref,
  type App, type Component, type InjectionKey, type PropType, type Slots, type VNodeRef,
} from 'vue';
import type { SlotEntry, SlotOwner, SlotProps, SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';

interface RenderContext { registry: SlotRegistry; owner: SlotOwner }
const contextKey: InjectionKey<RenderContext> = Symbol('mono.slot.owner');

const SlotBoundary = defineComponent({
  setup(_, { slots }) {
    const failed = ref(false);
    onErrorCaptured((error, _instance, info) => { console.error('Slot contribution failed', info, error); failed.value = true; return false; });
    return () => failed.value
      ? h('section', { role: 'alert' }, [h('p', '此界面暂时无法显示。'), h('button', { style: { font: 'var(--smw-font-control, 600 13px/18px system-ui, sans-serif)' }, onClick: () => { failed.value = false; } }, '重新显示')])
      : slots.default?.()[0];
  },
});

const SlotCell = defineComponent({
  props: {
    entry: { type: Object as PropType<SlotEntry>, required: true },
    registry: { type: Object as PropType<SlotRegistry>, required: true },
    outlets: Object as PropType<Slots>,
    viewRef: [Function, Object] as PropType<VNodeRef>,
  },
  setup(props) {
    provide(contextKey, { registry: props.registry, owner: props.entry.owner });
    return () => h(props.entry.component as Component, { ...props.entry.bindings, ref: props.viewRef }, props.outlets);
  },
});

function cells(registry: SlotRegistry, entries: readonly SlotEntry[], outlets?: Slots, viewRef?: VNodeRef, isolate = true) {
  return entries.map(entry => isolate
    ? h(SlotBoundary, { key: entry.owner.token }, { default: () => h(SlotCell, { entry, registry, outlets, viewRef }) })
    : h(SlotCell, { key: entry.owner.token, entry, registry, outlets, viewRef }));
}

export const SlotOutlet = defineComponent({
  name: 'SlotOutlet',
  inheritAttrs: false,
  props: {
    name: { type: String, required: true },
    slotProps: { type: Object as PropType<SlotProps>, default: () => ({}) },
    entryKey: String,
    viewRef: [Function, Object] as PropType<VNodeRef>,
  },
  setup(props, { slots, attrs }) {
    const context = inject(contextKey);
    if (!context) throw new Error('SlotOutlet requires an owning slot contribution');
    const revision = ref(0);
    const unsubscribe = context.registry.subscribe(() => { revision.value++; });
    onUnmounted(unsubscribe);
    return () => {
      void revision.value;
      const entries = context.registry.resolve(context.owner, props.name, { ...attrs, ...props.slotProps }, props.entryKey);
      if (!entries.length) return slots.default?.();
      const views = cells(context.registry, entries, slots, props.viewRef);
      return context.registry.kindOf(props.name) === 'list' ? views : views[0];
    };
  },
});

/** Capture the declaring owner's authority before a named Vue slot crosses cells. */
export function useSlotOutlet() {
  const context = inject(contextKey);
  if (!context) throw new Error('Slot rendering requires an owning contribution');
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    provide(contextKey, context);
    return () => h(SlotOutlet, attrs as { name: string }, slots);
  } });
}

/** The selected keyed contribution supplies both availability and recovery identity. */
export function useKeyedSlotEntry(name: string, entryKey: string | (() => string | null | undefined)) {
  const context = inject(contextKey);
  if (!context) throw new Error('Slot selection requires an owning contribution');
  const revision = ref(0);
  let previous: SlotEntry | undefined;
  onUnmounted(context.registry.subscribe(() => { revision.value++; }));
  return computed(() => {
    void revision.value;
    const key = typeof entryKey === 'function' ? entryKey() : entryKey;
    const entry = key != null && context.registry.has(name, key) ? context.registry.resolve(context.owner, name, {}, key)[0] : undefined;
    if (entry?.owner !== previous?.owner) previous = entry;
    return previous;
  });
}

export interface UIRenderer {
  readonly Root: Component;
  mount(container: Element, configure?: (app: App) => void): () => void;
  dispose(): void;
}

/** Also usable inside an existing Vue app during the incremental migration. */
export function createSlotRoot(registry: SlotRegistry, methods: string[] = []) {
  return defineComponent({ inheritAttrs: false, setup(_, { attrs, slots, expose }) {
    const view = ref<Record<string, (...args: unknown[]) => unknown>>();
    expose(Object.fromEntries(methods.map(method => [method, (...args: unknown[]) => view.value?.[method]?.(...args)])));
    const revision = ref(0);
    const unsubscribe = registry.subscribe(() => { revision.value++; });
    onUnmounted(unsubscribe);
    // The host owns root failure recovery; contribution boundaries isolate leaves.
    return () => { void revision.value; return registry.has('root') ? cells(registry, registry.resolveRoot(attrs), slots, view, false) : null; };
  } });
}

export function createUIRenderer(registry: SlotRegistry): UIRenderer {
  let release: (() => void) | undefined;
  let stopped = false;
  return {
    Root: createSlotRoot(registry),
    mount(container, configure) {
      if (stopped) throw new Error('UI renderer has stopped');
      if (release) throw new Error('UI renderer already has a root');
      const Root = createSlotRoot(registry);
      const app = createApp({ render: () => h(SlotBoundary, null, { default: () => h(Root) }) });
      app.component('SlotOutlet', SlotOutlet);
      configure?.(app);
      let active = true;
      const unmount = () => {
        if (!active) return;
        active = false;
        try { app.unmount(); } finally { if (release === unmount) release = undefined; }
      };
      release = unmount;
      try { app.mount(container); }
      catch (error) { unmount(); throw error; }
      return unmount;
    },
    dispose() { stopped = true; release?.(); },
  };
}

/** Read bindings from a list owned by the current contribution. */
export function useOwnedListSlot(name: string) {
  const context = inject(contextKey);
  if (!context) throw new Error('Slot selection requires an owning contribution');
  const revision = ref(0);
  onUnmounted(context.registry.subscribe(() => { revision.value++; }));
  return computed(() => {
    void revision.value;
    return context.registry.kindOf(name) === 'list' ? context.registry.resolve(context.owner, name) : [];
  });
}

/** Availability follows contribution registration and withdrawal. */
export function useSlotAvailable(name: string) {
  const context = inject(contextKey);
  const revision = ref(0);
  if (context) onUnmounted(context.registry.subscribe(() => { revision.value++; }));
  return computed(() => { void revision.value; return context?.registry.has(name) ?? false; });
}
