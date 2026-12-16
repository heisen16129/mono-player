import { defineComponent, h } from 'vue';
import type { PageRegistry } from './pages';
import { pageReplacementAddress } from './replacementAddress';
import ReplacementOutlet from './ReplacementOutlet';
import { useKeyedSlotEntry, useSlotOutlet } from './renderer';

/** Navigation still selects the slot; the same replacement outlet selects its implementation. */
export function usePageSlotOutlet(pages: PageRegistry, name: 'main.page' | 'library.content') {
  const Slot = useSlotOutlet();
  return defineComponent({
    inheritAttrs: false,
    props: { entryKey: { type: String, required: true } },
    setup(props, { attrs, slots }) {
      const entry = useKeyedSlotEntry(name, () => props.entryKey);
      return () => {
        const original = () => h(Slot, { ...attrs, name, entryKey: props.entryKey }, slots);
        // The workspace supplies the current track collection at its own outlet.
        if (!entry.value || entry.value.bindings.workspacePageKey) return original();
        return h(ReplacementOutlet, { key: props.entryKey, pages, address: pageReplacementAddress(props.entryKey) }, {
          default: original,
        });
      };
    },
  });
}
