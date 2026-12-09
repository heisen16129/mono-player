# mono.source-search.dialog

内置前端服务插件，拥有共用搜索弹窗、来源标签、输入框、结果列表和打开状态。
`mono.lyrics-search` 和 `mono.cover-search` 声明依赖后，通过同环境的 ctx 服务打开弹窗；搜索、分页和选择后的歌词/封面处理仍由调用方负责。

接口定义在 `types.ts`：

- `ctx['mono.source-search.dialog'].open(options)` 返回独立弹窗句柄。
- `handle.update(options)` 更新当前弹窗数据和回调，不重新挂载弹窗。
- `handle.close()` 关闭并清理该弹窗，不触发用户关闭回调。
- 用户点击关闭或遮罩时，服务先关闭弹窗，再执行 options.close。
- 调用方在组件卸载或插件 effect 清理时必须关闭自己的句柄。服务卸载会清空所有弹窗；已关闭句柄的 update 不会重新打开弹窗。

多个句柄的状态独立。显示资源由插件自身声明的 artwork Remote 授权提供，业务插件不直接导入这里的私有 Vue 组件。

接入记录：宿主内置清单、application 模块表、desktop profile、两个业务插件的依赖声明，以及设置页名称和说明均已同步。
