# mono.library-content-layout 曲库分栏布局插件

提供前端本地服务 `mono.library-content-layout.component`。私有组件保留 panel（第二栏）和 detail（右侧详情）两个 Vue 插槽，以及现有列宽、响应式规则和第二栏动画。最左侧导航、底部播放栏和业务数据不属于本插件。

艺术家页面与曲库首页在 manifest / inject 声明依赖，通过所属插件的 usePluginContext 获取组件。没有新增组件包装、全局注册、Remote、状态副本或业务行为。

已迁移并删除原 src/components/LibraryContentLayout.vue；同步 application、Rust 内置清单、desktop profile、中文说明与英日名称。桌面效果由用户验收。

验证通过：类型检查、前端生产构建、Rust 检查、清单和消费者依赖检查；实际插件组件渲染验证 panel/detail 插槽、两栏顺序和外部 class 均正常。未新增永久测试脚本。
