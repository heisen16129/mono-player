import { defineComponent, h, ref, type PropType } from 'vue';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '../../../src/plugins/navigation';
import type {} from '../../../src/plugins/ui-slots';
import type {} from '../../../src/plugins/lyrics-renderers';
import type { LyricsRendererContext } from '../../../src/plugins/lyrics-renderers/types/lyricsRenderer';

const id = 'org.mono.example-client';
const page = 'page.' + id;
export function apply(ctx: Context) {
  const count = ref(0);
  const navigation = ctx['mono.navigation'];
  const slots = ctx['mono.slots'];
  const renderer = ctx['mono.lyrics.renderers'];
  const api = { getCount: () => count.value, increment: () => ++count.value };
  ctx.provide(id + '.counter', api);
  const open = () => navigation.open(page);
  const Page = defineComponent(() => () => h('section', { style: 'padding: 24px;' }, [
    h('h1', 'Mono Client 示例'),
    h('button', { type: 'button', onClick: api.increment }, '计数 ' + count.value),
    h('button', { type: 'button', onClick: () => navigation.open('page.discover') }, '打开发现音乐'),
  ]));
  ctx.effect(() => ctx['mono.pages'].register({ key: page, resolve: (_context, params) => ({ key: page, props: params }) }));
  ctx.effect(() => slots.whenDeclared('main.page', target => target.register({ kind: 'keyed', key: page, component: Page })));
  ctx.effect(() => slots.whenDeclared('mono.navigation-menu', target => target.register({
    kind: 'list', id, order: 90,
    component: defineComponent(() => () => h('button', { type: 'button', onClick: open }, 'Client 示例')),
  })));
  const Renderer = defineComponent({
    props: { context: { type: Object as PropType<LyricsRendererContext>, required: true } },
    setup: props => () => h('div', { style: { fontSize: props.context.fontSize + 'px', textAlign: 'center' } },
      props.context.lines[props.context.activeLyricIndex]?.text || props.context.emptyMessage),
  });
  ctx.effect(() => renderer.register({
    id: id + '.lyrics', name: 'Client 示例歌词', nameEn: 'Client sample lyrics',
    description: '显示当前歌词行', component: Renderer,
    previewComponent: defineComponent(() => () => h('p', '歌词预览')),
  }));
  const Background = defineComponent({
    props: { options: Object as PropType<Record<string, number>> },
    setup: props => () => h('div', { style: { position: 'absolute', inset: 0,
      background: 'linear-gradient(135deg, #284184, #13213a)', opacity: (props.options?.intensity ?? 75) / 100 } }),
  });
  ctx.effect(() => renderer.registerBackground({ id: id + '.background', name: 'Client 示例背景', component: Background,
    numberOptions: { intensity: { label: '强度', min: 0, max: 100, step: 1, default: 75 } } }));
}
