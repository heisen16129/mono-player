# mono.navigation-brand 导航品牌

显示品牌、名称与侧栏收起按钮。组件与私有样式归本插件管理，按钮直接调用布局服务切换折叠状态，不再向宿主转发点击。

依赖 mono.slots，通过 whenDeclared 注册到侧栏扩展位置，卸载时由 effect 撤销；重新启用后恢复注册。


已同步 application、Rust 清单、desktop profile 与插件说明。桌面效果由用户验收。

验证通过：类型检查、前端生产构建、Rust 检查；真实 Slot 注册表确认挂载、操作回调、菜单子 Slot 权限、卸载及重新启用。没有新增永久测试脚本。
