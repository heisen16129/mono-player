import {
  computed, createApp, defineComponent, h, inject, onErrorCaptured, onUnmounted, provide, ref,
  type App, type Component, type InjectionKey, type PropType, type Slots, type VNodeRef,
} from 'vue';
import ReplacementOutlet from './ReplacementOutlet';
import { accountActionSlot, settingsActionId } from '../content/external-pages/windowSlotAnchor';
import { homeLayoutAddress } from './replacementAddress';
import { lyricsHostBackgroundOutletKey } from '../lyrics-background/outlet';
import { playerControlsOutletKey } from '../playback-bar/controlsOutlet';
import { applicationSlotOwner } from './registry';
import { appHostSlots } from './appHostSlots';
import type { PageRegistry } from './pages';
import type { SlotEntry, SlotOwner, SlotProps, SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';

interface RenderContext { registry: SlotRegistry; owner: SlotOwner }
const contextKey: InjectionKey<RenderContext> = Symbol('mono.slot.owner');

const SlotBoundary = defineComponent({
  setup(_, { slots }) {
    const failed = ref(false);
    onErrorCaptured((error, _instance, info) => { console.error('Slot contribution failed', info, error); failed.value = true; return false; });
    return () => failed.value
      ? h('section', { role: 'alert', class: 'mono-slot-fallback' }, [h('p', '此界面暂时无法显示。'), h('button', { style: { font: 'var(--smw-font-control, 600 13px/18px system-ui, sans-serif)' }, onClick: () => { failed.value = false; } }, '重新显示')])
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
  return useKeyedSlotEntryResolver(name)(entryKey);
}

/** Capture the declaring owner before the lookup moves into another slot cell. */
export function useKeyedSlotEntryResolver(name: string) {
  const context = inject(contextKey);
  if (!context) throw new Error('Slot selection requires an owning contribution');
  return (entryKey: string | (() => string | null | undefined)) => {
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
  };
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

export function createUIRenderer(registry: SlotRegistry, pages?: PageRegistry): UIRenderer {
  const DefaultRoot = createSlotRoot(registry);
  const appOwner = applicationSlotOwner(registry);
  const HostLayerOutlet = defineComponent({
    name: 'MonoAppLayerOutlet', inheritAttrs: false,
    props: { name: { type: String, required: true }, slotProps: { type: Object as PropType<SlotProps>, default: () => ({}) } },
    setup(props, { slots }) {
      const revision = ref(0);
      onUnmounted(registry.subscribe(() => { revision.value++; }));
      return () => {
        void revision.value;
        if (!appOwner || !Object.hasOwn(appHostSlots, props.name) || !registry.kindOf(props.name)) return slots.default?.();
        const rendered = cells(registry, registry.resolve(appOwner, props.name, props.slotProps), slots);
        return rendered.length
          ? (registry.kindOf(props.name) === 'list' ? rendered : rendered[0])
          : slots.default?.();
      };
    },
  });
  const ContentLayout = pages && defineComponent({
    name: 'MonoContentLayoutOutlet',
    inheritAttrs: false,
    setup(_, { slots }) {
      return () => h(ReplacementOutlet, { pages, address: homeLayoutAddress, stageBeforeMount: true }, slots);
    },
  });
  const Root = defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    const revision = ref(0);
    onUnmounted(registry.subscribe(() => { revision.value++; }));
    const root = computed(() => { void revision.value; return registry.resolveRoot()[0]; });
    // Local layout outlets still use the default layout owner. Public layers never use it.
    provide(lyricsHostBackgroundOutletKey, HostLayerOutlet);
    provide(playerControlsOutletKey, HostLayerOutlet);
    provide(contextKey, { registry, get owner() {
      const entry = root.value;
      if (!entry) throw new Error('The Mono layout has not declared its host slots');
      return entry.owner;
    } });
    return () => {
      if (!root.value && !appOwner) return null;
      const native = () => h(DefaultRoot, attrs);
      return slots.default?.({ ContentLayout, DefaultLayout: DefaultRoot, HostLayerOutlet })
        ?? (ContentLayout ? h(ContentLayout, null, { default: native }) : native());
    };
  } });
  let release: (() => void) | undefined;
  let stopped = false;
  return {
    Root,
    mount(container, configure) {
      if (stopped) throw new Error('UI renderer has stopped');
      if (release) throw new Error('UI renderer already has a root');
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

/** Render only trusted native settings/manager entries without mounting the default shell. */
export function useNativeWindowPanels(registry: SlotRegistry, accountProps: () => SlotProps = () => ({})) {
  const revision = ref(0);
  onUnmounted(registry.subscribe(() => { revision.value++; }));
  const root = computed(() => { void revision.value; return registry.resolveRoot()[0]; });
  const appOwner = applicationSlotOwner(registry);
  const settings = computed(() => {
    void revision.value;
    return appOwner && registry.has('settings.page') ? registry.resolve(appOwner, 'settings.page')[0] : undefined;
  });
  const settingsAction = computed(() => {
    if (!root.value || !registry.has('shell.navigation')) return;
    const navigation = registry.resolve(root.value.owner, 'shell.navigation')[0];
    if (!navigation || !registry.has('navigation.account')) return;
    const account = registry.resolve(navigation.owner, 'navigation.account')[0];
    if (!account || registry.kindOf(accountActionSlot) !== 'list') return;
    return registry.resolve(account.owner, accountActionSlot, accountProps()).find(entry => entry.id === settingsActionId);
  });
  const lyrics = computed(() => {
    void revision.value;
    return appOwner && registry.has('lyrics.page') ? registry.resolve(appOwner, 'lyrics.page')[0] : undefined;
  });
  const content = computed(() => {
    if (!root.value || !registry.has('shell.content')) return;
    return registry.resolve(root.value.owner, 'shell.content')[0];
  });
  const plugins = computed(() => {
    if (!content.value || !registry.has('main.page', 'page.ui-plugin-manager')) return;
    return registry.resolve(content.value.owner, 'main.page', {}, 'page.ui-plugin-manager')[0];
  });
  const outlet = (entry: typeof settings) => defineComponent({ setup: () => () =>
    entry.value ? cells(registry, [entry.value])[0] : null });
  const ContentScope = defineComponent({
    props: { owner: { type: Object as PropType<SlotOwner>, required: true } },
    setup(props, { slots }) {
      provide(contextKey, { registry, owner: props.owner });
      return () => slots.default?.();
    },
  });
  return {
    hasSettings: computed(() => Boolean(settings.value)),
    hasPlugins: computed(() => Boolean(plugins.value)),
    hasLyrics: computed(() => Boolean(lyrics.value)),
    hasSettingsAction: computed(() => Boolean(settingsAction.value)),
    SettingsAction: outlet(settingsAction), PluginsPanel: outlet(plugins),
    ContentSlots: defineComponent({ setup: (_, { slots }) => () => content.value
      ? h(ContentScope, { owner: content.value.owner, key: content.value.owner.token }, slots)
      : null }),
  };
}
