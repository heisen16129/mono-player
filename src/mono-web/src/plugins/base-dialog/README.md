# mono.base.dialog 基础弹窗插件

本地组件服务 mono.base.dialog.component，包含私有基础弹窗及 Props/Emits 类型。保留遮罩、标题、关闭、拖动、滚轮处理、样式参数和 header/header-actions/default 插槽。header-actions 位于关闭按钮左侧，供业务接入开关等操作，操作时不触发弹窗拖动。默认使用覆盖整个窗口（含播放栏）的 45% 黑色遮罩，不模糊背景。只提供界面结构，各业务持有内容、打开状态和操作逻辑。

使用方声明依赖，并在自己的弹窗根部提供组件服务；内部通过 useBaseDialog 获取。图片裁剪器和界面设置入口均提供此服务，编辑封面、裁切背景通过 MediaCropDialog 复用通用弹窗；图片导出方法仍由内部编辑器保持。原共享组件与类型文件已删除，清单、profile 和说明已同步。不新增后端或 Remote。

验证通过：类型、生产构建、Rust 和七个消费者依赖／旧路径检查；实际组件渲染确认 header/default 插槽、关闭禁用、标签及尺寸参数。桌面交互待用户验收。
