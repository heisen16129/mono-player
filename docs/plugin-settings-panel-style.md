# Mono 插件设置面板样式规范

以 Mono 自带的「偏好设置」和「歌词样式」作为实现参考。插件负责设置组件与交互，Mono 提供插槽和主题变量。

## 1. 面板布局

```text
背景类型                              ▾

[ 跟随主页 | 通用 ]

[ 暗角                 ● ] [ 几何背景          ● ]
[ 加入封面颜色                                 ● ]

封面颜色不透明度    ━━━━━━━●───      75%  ↺
```

| 区域 | 做法 |
| --- | --- |
| 折叠卡片 | 标题与一句说明左对齐，右侧箭头表示展开状态，整行可点。圆角 10px、描边 1px、卡片间距 8px；不用厚阴影。 |
| 分段选择 | 用于互斥、数量少的模式。同组按钮等宽、贴合排列，选中用主题选中色块。不要为每个选项再套独立卡片。 |
| 滑条 | 每个参数占整行，顺序为「标签 → 滑轨 → 数值 → 重置」。参考行高至少 42px，数值右对齐并使用等宽数字；按参数定义显示精度。 |
| 开关 | 同组开关共用一个两列网格，按从左到右排列；参考间距 8px。最后一排只有一个开关时，该开关横跨两列。同组开关放在同一个网格里。 |
| 条件项 | 模式专属参数留在同一卡内，例如开启「加入封面颜色」后显示封面颜色不透明度。隐藏不等于清除已保存的值。 |

尺寸是参考，不是固定面板宽度。空间不足时，先收窄滑轨和内边距；文字放不下时允许换行，必要时开关降为单列。保持设置区只有宿主的一层滚动，不让卡片撑宽侧栏。

## 2. 配色跟随 Mono

| 用途 | CSS 变量 |
| --- | --- |
| 卡片底色 | `--smw-bg-panel` |
| 滑条行、未选按钮、关闭的开关底色 | `--smw-bg-input` |
| 细边框和分段分隔线 | `--smw-border` |
| 标题、标签、开关文字和数值 | `--smw-text-primary` |
| 说明、折叠箭头和未激活的图标 | `--smw-text-secondary` |
| 选中态、悬停态底色 | `--smw-bg-selected`、`--smw-bg-hover` |
| 滑条填充、滑块、开启的开关圆点、键盘焦点 | `--smw-button-primary` |
| 独立弹窗底色 | `--smw-bg-workspace` |

**文字也要换主题。** 浅色主题不留白字，深色主题不写死黑字；截图中的蓝色只是当前主题的强调色。配色只作用于面板控件，不修改歌词、频谱、封面取色或动效场景本身。颜色选择器优先复用 `mono.color-picker`，在 Client 依赖中声明该服务，不在插件里另造一套。

## 3. 控件绘制参数

滑轨、滑块、重置图标和开关圆点由插件组件用 CSS 绘制。滑条继续使用原生 `input[type="range"]`，保留方向键操作和范围约束。其余控件使用原生 `button`，由属性表达展开、选中、开启和禁用状态。

| 控件 | 尺寸与排布 | 状态与绘制 |
| --- | --- | --- |
| 折叠卡片 | 10px 圆角，1px 描边，卡片间距 8px。标题按钮最小高度 40px，正文内边距约 11px。 | 标题整行可点。箭头为 7px × 7px，右边和下边各画 1.5px 细线，颜色用 `--smw-icon-muted`。收起向右，展开向下。 |
| 分段按钮 | 每项等宽，最小高度 35px。整组圆角 8px，项间只保留一条 1px 分隔线。 | 默认使用控件底色，选中使用选中底色和粗字重。按钮可键盘聚焦，焦点线画在按钮内侧。 |
| 下拉框 | 触发按钮最小高度 36px，圆角 8px。弹出菜单圆角 10px。 | 菜单沿用窗口主题，选中项使用选中底色和勾选标记。支持方向键选择及 Esc 关闭。 |
| 滑条 | 行高至少 42px，圆角 8px。四列是标签 65–100px、滑轨占剩余空间、数值 46px、重置键 24px。 | 8px 高的描边圆轨，15px 圆形滑块。以 `clamp(0, (value - min) / (max - min), 1) × 100%` 计算填充位置，左段用主题强调色，右段用面板底色。 |
| 圆形重置键 | 24px × 24px，1px 描边，内部用约 11px 的回转箭头。 | 悬停时描边用强调色。数值已经等于默认值时可将按钮设为禁用，并保留可读名称。 |
| 圆点开关 | 两列等宽，间距 8px。单独占据最后一排的开关撑满整行。按钮最小高度 39px，圆角 8px，右侧放直径 8px 的圆点。 | 开启时按钮用选中底色、圆点用强调色。关闭时按钮用控件底色、圆点用次级文字色。用 `aria-checked` 表达状态。 |

卡片、标签栏和弹出菜单使用 `var(--smw-overlay-radius, 10px)`。分段按钮、圆点开关、滑条行和下拉触发器使用 `var(--button-radius, 8px)`。插件在自己的组件样式里读取这些 Mono 主题变量。圆形滑块、重置键和开关圆点使用圆形。

滑条的 `min`、`max`、`step`、默认值及显示精度取自插件自己的参数定义。下面用 Mono 的封面颜色不透明度演示，范围 `0–1`、步进 `0.05`、默认值 `0.75`，显示为百分比。卡片宽度低于约 320px 时先压缩滑条列间距，低于约 260px 时将开关改为单列。焦点统一使用 2px 的主题强调描边。

## 4. Vue 组件示例

以下示例采用 Mono 通用背景的字段、文案和默认值。组件接收已保存配置和写入回调。`save` 成功时先更新传入的 `config`，失败时抛出错误。拖动期间用 `preview` 回调传递临时值，传入 `undefined` 清除预览。把示例中的字段名、按钮文案和回调接到插件自己的配置即可。

```vue
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId } from 'vue';

type Settings = {
  backgroundMode: 'home' | 'common';
  vignette: boolean;
  geometric: boolean;
  coverColors: boolean;
  coverOpacity: number;
};
const props = defineProps<{
  config: Settings;
  writable: boolean;
  save: (patch: Partial<Settings>) => Promise<void>;
  preview?: (value?: number) => void;
}>();

const opacityRange = { min: 0, max: 1, step: 0.05, defaultValue: 0.75 };
const modes = [{ value: 'home', label: '跟随主页' }, { value: 'common', label: '通用' }] as const;
const switches = [
  { key: 'vignette', label: '暗角' },
  { key: 'geometric', label: '几何背景' },
  { key: 'coverColors', label: '加入封面颜色' },
] as const;
const id = useId();
const open = ref(true);
const saving = ref(false);
const failed = ref(false);
const draft = ref<number>();
const value = computed(() => draft.value ?? props.config.coverOpacity);
const fill = computed(() =>
  Math.max(0, Math.min(100, (value.value - opacityRange.min) / (opacityRange.max - opacityRange.min) * 100)) + '%');

function cancelPreview() {
  if (draft.value === undefined) return;
  draft.value = undefined;
  props.preview?.();
}
onBeforeUnmount(cancelPreview);

function toggle() {
  if (open.value) cancelPreview();
  open.value = !open.value;
}

function previewRange(event: Event) {
  draft.value = (event.target as HTMLInputElement).valueAsNumber;
  props.preview?.(draft.value);
}

async function savePatch(patch: Partial<Settings>, slider?: HTMLInputElement) {
  if (!props.writable || saving.value) return;
  saving.value = true;
  failed.value = false;
  try {
    await props.save(patch);
  } catch {
    failed.value = true;
  } finally {
    cancelPreview();
    if (slider) slider.value = String(props.config.coverOpacity);
    saving.value = false;
  }
}

function commitRange(event: Event) {
  const slider = event.target as HTMLInputElement;
  void savePatch({ coverOpacity: slider.valueAsNumber }, slider);
}
</script>

<template>
  <section class="settings-card">
    <button class="heading" type="button" :aria-expanded="open" :aria-controls="id + '-body'" @click="toggle">
      背景类型 <span class="arrow" aria-hidden="true"></span>
    </button>
    <fieldset :id="id + '-body'" v-show="open" class="body" :disabled="!writable || saving">
      <div class="segments" role="group" aria-label="背景类型">
        <button v-for="mode in modes" :key="mode.value" type="button"
          :aria-pressed="config.backgroundMode === mode.value" @click="savePatch({ backgroundMode: mode.value })">{{ mode.label }}</button>
      </div>

      <div v-if="config.backgroundMode === 'common'" class="switches">
        <button v-for="item in switches" :key="item.key" type="button" role="switch"
          :aria-checked="config[item.key]" @click="savePatch({ [item.key]: !config[item.key] })">
          {{ item.label }} <span class="dot" aria-hidden="true"></span>
        </button>
      </div>

      <div v-if="config.backgroundMode === 'common' && config.coverColors" class="range-row">
        <label :for="id + '-cover-opacity'">封面颜色不透明度</label>
        <input :id="id + '-cover-opacity'" type="range" :min="opacityRange.min" :max="opacityRange.max" :step="opacityRange.step"
          :value="value" :style="{ '--track-fill': fill }" @input="previewRange" @change="commitRange"
          @pointercancel="cancelPreview" @keydown.esc.stop="cancelPreview" @blur="!saving && cancelPreview()">
        <output :for="id + '-cover-opacity'">{{ Math.round(value * 100) }}%</output>
        <button class="reset" type="button" aria-label="重置封面颜色不透明度" title="重置封面颜色不透明度"
          :disabled="value === opacityRange.defaultValue" @click="savePatch({ coverOpacity: opacityRange.defaultValue })">
          <span class="reset-arrow" aria-hidden="true"></span>
        </button>
      </div>

      <p v-if="failed" role="status">保存失败，已恢复原值。</p>
    </fieldset>
  </section>
</template>

<style scoped>
.settings-card {
  container-type: inline-size;
  min-width: 0;
  border: 1px solid var(--smw-border);
  border-radius: var(--smw-overlay-radius, 10px);
  background: var(--smw-bg-panel);
  color: var(--smw-text-primary);
  font: 12px/1.35 var(--smw-font-sans, system-ui), sans-serif;
}
.settings-card button { font: inherit; color: inherit; cursor: pointer; }
.settings-card :focus-visible { outline: 2px solid var(--smw-button-primary); outline-offset: 2px; }
.settings-card :disabled { cursor: default; }
.settings-card button:disabled { opacity: .55; }
.settings-card button:not(:disabled):hover { background: var(--smw-bg-hover); }
.settings-card button[aria-pressed="true"],
.settings-card button[aria-checked="true"] { background: var(--smw-bg-selected); }

.settings-card .heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 40px;
  padding: 8px 11px;
  border: 0;
  border-radius: var(--smw-overlay-radius, 10px);
  background: transparent;
  text-align: left;
  font-weight: 700;
}
.arrow {
  flex: 0 0 auto;
  box-sizing: content-box;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid var(--smw-icon-muted, var(--smw-text-secondary));
  border-bottom: 1.5px solid var(--smw-icon-muted, var(--smw-text-secondary));
  transform: rotate(-45deg);
}
[aria-expanded="true"] .arrow { transform: rotate(45deg); }
.body { display: grid; gap: 9px; min-inline-size: 0; margin: 0; padding: 0 11px 11px; border: 0; }

.segments {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
}
.segments button {
  min-height: 35px;
  padding: 5px 3px;
  border: 0;
  background: var(--smw-bg-input);
  overflow-wrap: anywhere;
}
.segments button + button { border-inline-start: 1px solid var(--smw-border); }
.segments button[aria-pressed="true"] { font-weight: 700; }
.segments button:focus-visible { outline-offset: -2px; }

.range-row, .switches button {
  min-width: 0;
  border: 1px solid var(--smw-border);
  border-radius: var(--button-radius, 8px);
  background: var(--smw-bg-input);
}
.range-row {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(65px, 100px) minmax(0, 1fr) 46px 24px;
  align-items: center;
  gap: 9px;
  min-height: 42px;
  padding: 8px 10px;
}
.range-row input {
  appearance: none;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 8px;
  margin: 0;
  border: 1px solid var(--smw-border);
  border-radius: 999px;
  background: linear-gradient(to right, var(--smw-button-primary) 0 var(--track-fill),
    var(--smw-bg-panel) var(--track-fill) 100%);
}
.range-row input::-webkit-slider-thumb {
  appearance: none;
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.range-row input::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border: 0;
  border-radius: 50%;
  background: var(--smw-button-primary);
}
.range-row output { text-align: end; font-variant-numeric: tabular-nums; }

.settings-card .reset {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--smw-border);
  border-radius: 50%;
  background: var(--smw-bg-input);
  color: var(--smw-text-secondary);
}
.settings-card .reset:not(:disabled):hover { border-color: var(--smw-button-primary); }
.reset-arrow {
  position: relative;
  box-sizing: border-box;
  width: 11px;
  height: 11px;
  border: 1px solid currentColor;
  border-left-color: transparent;
  border-radius: 50%;
}
.reset-arrow::before {
  content: '';
  position: absolute;
  inset: -2px auto auto -1px;
  width: 4px;
  height: 4px;
  border-bottom: 1px solid currentColor;
  border-left: 1px solid currentColor;
}

.switches { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.switches > button:last-child:nth-child(odd) { grid-column: 1 / -1; }
.switches button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 39px;
  padding: 6px 11px;
  text-align: start;
}
.dot { flex: 0 0 8px; height: 8px; border-radius: 50%; background: var(--smw-text-secondary); }
[aria-checked="true"] .dot { background: var(--smw-button-primary); }

@container (max-width: 320px) {
  .range-row { grid-template-columns: minmax(58px, 88px) minmax(24px, 1fr) 37px 24px; gap: 6px; padding-inline: 6px; }
}
@container (max-width: 260px) {
  .body { padding-inline: 8px; }
  .switches { grid-template-columns: minmax(0, 1fr); }
}
</style>
```

## 5. 交互与接入

- **折叠与选择**：折叠按钮设置 `aria-expanded`；分段按钮设置 `aria-pressed`；开关使用 `role="switch"` 和 `aria-checked`。用标签或状态属性表达状态，不只靠颜色。数值输入和重置按钮提供各自的可读名称。
- **预览与保存**：滑条拖动时只更新临时预览，完成操作后再保存；取消拖动回到上次配置。行尾重置只恢复该项。切换模式、保存失败、重新打开时，面板显示的值要与实际配置一致。
- **组件与插槽**：用对应宿主已有的挂载入口，插件只交付自己的面板或卡片；不往宿主页面任意插 DOM，不增加专门识别某个插件的分支。非歌词插件按自己的场景参考 [UI 插槽](plugin-ui-slots.md)。
- **歌词样式接入**：在 Mono 的歌词渲染器注册契约中，`animationSettingsComponent` 接收自定义动画面板，`animationSettingsFields` 声明该面板接管的字段。宿主据此只显示一份控件。参见 [Mono 歌词渲染器契约](../src/mono-web/src/plugins/lyrics-renderers/types/lyricsRenderer.ts)。

## 6. 提交前检查

- [ ] 浅色和深色主题都能读清标题、说明和数值；切换主题不用重开面板。
- [ ] 正常宽度下开关是双列，滑条仍占整行；窄栏下不溢出、不挡重置。
- [ ] 键盘能折叠、切换、拖动和重置，焦点可见；未知或不可写状态不会误存。
- [ ] 同一个字段只出现一次；拖动预览、保存、重开和单项重置都检查过。
- [ ] 有实时效果的面板，分别检查设置预览和实际使用入口；预览通过不代表实际渲染通过。

## 7. Mono 实现参考

- 偏好设置的分段按钮、圆点开关和窄栏布局。 [偏好设置控件样式](../src/mono-web/src/plugins/ui-settings/preferenceControls.css)
- 主题下拉菜单、键盘导航和选中标记。 [设置下拉组件](../src/components/settings/SettingsOptionSelect.vue)
- 歌词背景和字体的缩略图、控件分组与单项复位。 [背景面板](../src/mono-web/src/plugins/settings-lyrics-ui/components/LyricsBackgroundSettings.vue) · [字体面板](../src/mono-web/src/plugins/settings-lyrics-ui/components/LyricsFontSettings.vue) · [歌词设置滑条](../src/mono-web/src/plugins/settings-lyrics-ui/components/LyricsSettingSlider.vue)
- 折叠箭头、主题配色和设置页注册。 [折叠样式](../src/mono-web/src/plugins/ui-settings/settingsFolds.css) · [主题变量](../src/mono-web/src/plugins/theme-ui/styles/theme-tokens.css) · [设置页注册](../src/mono-web/src/plugins/ui-settings/registerTab.ts)
