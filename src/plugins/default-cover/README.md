# mono.default-cover 默认封面插件

- `components/DefaultCover.vue`：默认音符图标实现，保留 size、strokeWidth、继承颜色及原有样式。
- `index.ts`：提供 `mono.default-cover.component` 前端本地服务。
- `vue.ts`：向消费页面提供该服务；包装时转发属性、插槽和组件公开引用。
- `DefaultCover.vue`：公共显示入口，只渲染插件提供的组件，不保留第二份图标实现。

消费者在 manifest 和 inject 声明依赖，在页面根部使用 withDefaultCover。歌曲表格通过所属页面继承 provider；歌曲表格、队列、文件夹、歌词、播放栏、来源搜索和元数据预览均使用同一实现。服务注册与撤销由 Cordis 生命周期管理，没有全局组件注册或 Remote 请求。

原 src/components/DefaultCover.vue 已删除。新增内置插件已同步注册 application、Rust 清单与 desktop profile。桌面效果由用户验收。

验证：前端类型检查、生产构建、Rust 检查及配置／消费者依赖一致性检查通过。

启动故障修复：包装组件显式声明并转发 getController / lyricsAnchorOffset，挂载前返回 null，移除动态 Proxy 转发。内存组件挂载检查通过，覆盖首次渲染、父组件响应式读取、两个公开方法和卸载；类型检查与构建通过。
