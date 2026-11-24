# mono.navigation-menu 导航菜单

提供菜单容器及同名菜单入口扩展位置。组件与私有样式迁入本插件，沿用原来的参数和操作回调。只拆分界面归属，不新增业务服务或数据状态。

依赖 mono.slots，通过 whenDeclared 注册到侧栏扩展位置，卸载时由 effect 撤销；重新启用后恢复注册。

本插件拥有 `mono.navigation-menu` list Slot。发现、曲库、插件管理及外部页面入口直接向该名称注册，原 navigation.primary 已删除。SidebarMainNavLink.vue 为本插件的公共按钮组件。

已同步 application、Rust 清单、desktop profile 与插件说明。桌面效果由用户验收。

验证通过：类型检查、前端生产构建、Rust 检查；真实 Slot 注册表确认挂载、操作回调、菜单子 Slot 权限、卸载及重新启用。没有新增永久测试脚本。
