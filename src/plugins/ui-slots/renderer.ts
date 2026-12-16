import {
  computed, createApp, defineComponent, h, inject, onErrorCaptured, onUnmounted, provide, ref,
  type App, type Component, type InjectionKey, type PropType, type Slots, type VNodeRef,
} from 'vue';
import ReplacementOutlet from './ReplacementOutlet';
import { accountActionSlot, settingsActionId } from '../content/external-pages/windowSlotAnchor';
import { windowShellAddress } from './replacementAddress';
import { lyricsHostBackgroundSlot } from '../lyrics-background/outlet';
import type { PageRegistry } from './pages';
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

export function createUIRenderer(registry: SlotRegistry, pages?: PageRegistry): UIRenderer {
  const DefaultRoot = createSlotRoot(registry);
  const Root = defineComponent({ inheritAttrs: false, setup(_, { attrs, slots }) {
    const revision = ref(0);
    onUnmounted(registry.subscribe(() => { revision.value++; }));
    const hostOverlays = computed(() => {
      void revision.value;
      const owner = registry.resolveRoot()[0]?.owner;
      return owner ? ['shell.notifications', 'shell.settings-overlays'].flatMap(name =>
        registry.has(name) ? registry.resolve(owner, name) : []) : [];
    });
    return () => [
      pages ? h(ReplacementOutlet, { pages, address: windowShellAddress, stageBeforeMount: true }, {
        default: () => h(DefaultRoot, attrs, slots),
      }) : h(DefaultRoot, attrs, slots),
      // Host notifications and settings dialogs outlive a window replacement.
      ...(attrs.ready !== false ? cells(registry, hostOverlays.value) : []),
    ];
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
  const settings = computed(() => root.value && registry.has('settings.page')
    ? registry.resolve(root.value.owner, 'settings.page')[0] : undefined);
  const settingsAction = computed(() => {
    if (!root.value || !registry.has('shell.navigation')) return;
    const navigation = registry.resolve(root.value.owner, 'shell.navigation')[0];
    if (!navigation || !registry.has('navigation.account')) return;
    const account = registry.resolve(navigation.owner, 'navigation.account')[0];
    if (!account || registry.kindOf(accountActionSlot) !== 'list') return;
    return registry.resolve(account.owner, accountActionSlot, accountProps()).find(entry => entry.id === settingsActionId);
  });
  const windowControls = computed(() => root.value && registry.has('shell.window-controls')
    ? registry.resolve(root.value.owner, 'shell.window-controls', { class: 'floating-window-controls' })[0] : undefined);
  const lyrics = computed(() => root.value && registry.has('lyrics.page')
    ? registry.resolve(root.value.owner, 'lyrics.page')[0] : undefined);
  const LyricsBackgroundOutlet = defineComponent({
    inheritAttrs: false,
    props: { slotProps: { type: Object as PropType<SlotProps>, default: () => ({}) } },
    setup(props) {
      return () => {
        const owner = root.value?.owner;
        if (!owner || !registry.has(lyricsHostBackgroundSlot)) return null;
        return cells(registry, registry.resolve(owner, lyricsHostBackgroundSlot, props.slotProps))[0] ?? null;
      };
    },
  });
  const plugins = computed(() => {
    if (!root.value || !registry.has('shell.content') || !registry.has('main.page', 'page.ui-plugin-manager')) return;
    const content = registry.resolve(root.value.owner, 'shell.content')[0];
    return content ? registry.resolve(content.owner, 'main.page', {}, 'page.ui-plugin-manager')[0] : undefined;
  });
  const playlistDialogs = computed(() => root.value && registry.kindOf('shell.overlay') === 'list'
    ? registry.resolve(root.value.owner, 'shell.overlay').filter(entry =>
      entry.id === 'mono.playlist.add.dialog' || entry.id === 'mono.playlist.edit.dialog' || entry.id === 'mono.playlist.cover-crop.dialog')
    : []);
  const outlet = (entry: typeof settings) => defineComponent({ setup: () => () =>
    entry.value ? cells(registry, [entry.value])[0] : null });
  return {
    hasSettings: computed(() => Boolean(settings.value)),
    hasPlugins: computed(() => Boolean(plugins.value)),
    hasLyrics: computed(() => Boolean(lyrics.value)),
    hasSettingsAction: computed(() => Boolean(settingsAction.value)),
    SettingsAction: outlet(settingsAction), SettingsPanel: outlet(settings), PluginsPanel: outlet(plugins), WindowControls: outlet(windowControls),
    LyricsPanel: outlet(lyrics), LyricsBackgroundOutlet,
    hasPlaylistDialogs: computed(() => playlistDialogs.value.length === 3),
    PlaylistDialogs: defineComponent({ setup: () => () => cells(registry, playlistDialogs.value) }),
  };
}
