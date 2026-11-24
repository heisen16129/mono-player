# mono.empty-state 空数据提示插件

提供前端本地服务 mono.empty-state.component。私有组件接收 message、className 及 icon/action 插槽，只负责展示，不读取业务数据。公共 EmptyState.vue 入口转发属性、事件和两个插槽。

艺术家栏、发现、曲库栏、工作区、下载、歌词渲染器声明依赖，并在各自页面根部提供服务。歌词渲染器的 lyricsAnchorOffset 方法显式透传，不改变既有公开方法。

已迁移旧共享实现，接入内置模块清单与 desktop profile，并添加插件说明和英文／日文名称。无需 Remote 或后端业务接口。

验证通过：类型检查、生产构建、Rust 检查、内置配置及六个消费者依赖一致性检查；实际 SFC 服务端渲染确认 message、className、普通属性、icon/action 插槽均正确透传。没有新增永久测试脚本。桌面效果待用户验收。
