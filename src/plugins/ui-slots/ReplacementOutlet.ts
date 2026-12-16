import { computed, defineComponent, h, nextTick, onErrorCaptured, onScopeDispose, ref, shallowRef, watch, type PropType, type VNodeRef } from 'vue';
import type { PageRegistry } from './pages';

/** An address decides which single implementation is mounted; fallback slots remain lazy. */
export default defineComponent({
  name: 'ReplacementOutlet',
  props: {
    pages: { type: Object as PropType<PageRegistry>, required: true },
    address: String,
    bindings: Object as PropType<Record<string, unknown>>,
    surfaceClass: String,
    stageBeforeMount: Boolean,
    viewRef: [Function, Object] as PropType<VNodeRef>,
  },
  setup(props, { slots }) {
    const revision = ref(0);
    onScopeDispose(props.pages.subscribeReplacements(() => { revision.value++; }));
    const active = computed(() => {
      void revision.value;
      return props.address ? props.pages.resolveReplacement(props.address) : undefined;
    });
    // Retire the previous content tree and its isolated session before mounting the next.
    // The application's native layers remain mounted outside this outlet.
    const changing = ref(false);
    const current = shallowRef(active.value);
    let epoch = 0;
    onScopeDispose(() => { epoch++; });
    if (props.stageBeforeMount) watch(active, next => {
      const pending = ++epoch;
      changing.value = true;
      void nextTick(() => {
        if (pending !== epoch) return;
        current.value = next;
        changing.value = false;
      });
    });
    function fail(entry: NonNullable<typeof active.value>, error: unknown) {
      if (active.value !== entry) return;
      console.warn('Replacement failed; restoring the original outlet', entry.target, error);
      props.pages.rejectReplacement(entry);
    }
    onErrorCaptured(error => {
      const entry = props.stageBeforeMount ? current.value : active.value;
      if (!entry) return;
      fail(entry, error);
      return false;
    });
    return () => {
      if (changing.value) return h('div', { key: 'mono-shell-transition', role: 'status' }, '正在切换界面…');
      const entry = props.stageBeforeMount ? current.value : active.value;
      if (!entry) return slots.default?.();
      const view = h(entry.component, {
        ...props.bindings, key: entry.token, ref: props.viewRef,
        onFailed: (error: unknown) => fail(entry, error),
      });
      return props.surfaceClass ? h('section', { class: props.surfaceClass }, [view]) : view;
    };
  },
});
