# mono.folder-cover 文件夹与集合封面插件

提供本地 UI 服务 mono.folder-cover.component。FolderCover / FolderCoverContent 为私有组件。保留单图、四宫格、自定义封面、高分辨率请求、懒加载、失败处理和默认封面；继续使用所在页面已有的 artwork/default-cover provider。不新增业务请求、扫描、存储或状态副本。

工作区顶部集合、本地文件夹列表、添加到歌单弹窗声明依赖，从所属插件上下文获取组件。原 props 与事件保持不变；无额外组件包装。旧共享组件已删除，内置／应用／profile 清单与名称说明已同步。桌面效果待用户验收。

验证通过：前端类型与生产构建、Rust、三个消费者依赖检查；实际组件渲染检查四宫格、单图、默认封面 provider。未新增永久测试脚本。
