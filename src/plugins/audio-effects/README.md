# 音频效果器内置插件

ID：`mono.audio-effects`。随 Mono 编译，默认装配为 optional，可在插件管理中停用。

本插件负责播放设置的音频效果器入口、效果器弹窗、预设及自定义槽、增益曲线和启动恢复。音频效果宿主将设置卡片注册到 `settings.playback.extensions` 通用插槽；本效果器注册到宿主的 `audio-effects.panels` keyed 插槽。主 App 不再初始化音效。

插件依赖 `mono.slots`、`mono.base.dialog`、`mono.remote-client` / `mono.audio-effects-control-host-service`。启用时恢复保存的设置；停用时撤回 UI 并通过音频 worker 旁路效果，保留存储设置。前端音效请求串行，停止后拒绝新的读取/写入，原生服务在调用者授权撤销后自动旁路，避免晚到的拖动请求重新开启处理。

原生 DSP 位于 `src-tauri/src/plugin_host/mono_audio_effects/equalizer.rs` 和同目录的 `audio_effects.rs`，通过现有音频采样输出执行，不额外创建播放器。此插件不是外部安装包。

Remote API: read/update/activate/suspend. Requires services.call plus playback.read/control. No direct Tauri audio-effect commands.

## 第三方音效预设插槽

`audio-effects.presets` 是 list 插槽，在内置预设之后、自定义预设之前渲染，按 order 升序排列。当前使用已有 trusted-web UI 插件机制；不会加载第三方原生 DSP，也不支持 VST。插件需依赖 `mono.slots` 服务，使用已有插件激活上下文注册。

组件收到 `AudioEffectPresetSlotProps`（定义在 packages/plugin-contracts/src/audio-effects-presets.ts）：
- `selectedName`：当前预设显示名，第三方预设为 `第三方 · 名称`。
- `applyPreset({ name, gains, effects? })`：应用十段 ±12 dB 增益；可选效果参数缺省为中性值。无效参数拒绝应用。

注册示例（插件入口）：

```ts
import { defineComponent, h } from 'vue';
// Context 类型及 mono.slots 类型声明沿用插件项目已有配置。
export const name = 'example.audio-preset';
export const inject = ['mono.slots'];
export function apply(ctx) {
  const preset = { name: '温暖', gains: [3, 2, 1, 0, -1, -1, 0, 1, 1, 0], effects: { width: 1.1 } };
  const Button = defineComponent({
    props: ['selectedName', 'applyPreset'],
    setup(props) {
      return () => h('button', {
        type: 'button',
        'aria-pressed': props.selectedName === `第三方 · ${preset.name}`,
        onClick: () => props.applyPreset(preset),
      }, preset.name);
    },
  });
  ctx.effect(() => ctx['mono.slots'].whenDeclared('audio-effects.presets', target =>
    target.register({ kind: 'list', id: name, order: 10, component: Button })));
}
```

manifest 的模块 requires 中加入 `{ "serviceId": "mono.slots", "version": "^1.0.0" }`。使用 whenDeclared，效果器晚于第三方插件启用时也能接入。用 ctx.effect 撤回注册，停用/卸载后按钮消失。已应用的参数作为当前音效快照保留，移除按钮不会突然改变声音；整个音效插件停用仍恢复原声。预设名称应包含插件特色，避免多个插件同名。

第三方预设保持只读；拖动参数后写入用户的第一个自定义预设。音效参数写入仍通过内置效果器的授权 Remote 服务，第三方按钮仅提交参数。

播放端只保留 workers/audio_extension.rs 通用端点。独立内置插件 mono.audio-effects-host 负责挂接，Mono 效果器依赖该宿主；宿主停用后旁路。完整开发设计与阶段状态见 docs/audio-effects-plugin-architecture.md。
