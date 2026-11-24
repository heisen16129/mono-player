# mono.spinner-icon 加载图标插件

提供前端本地组件服务 mono.spinner-icon.component；私有组件保留原 size 参数和 scoped 旋转动画，公共 SpinnerIcon.vue 仅转发参数。何时显示由业务决定，不新增请求或任务状态。

发现页、播放栏、歌曲列表声明依赖，通过 Vue provider 使用图标。显式转发播放栏 getController、表格 loadNextPage/scrollToTrack，避免包装后公开方法丢失。原共享实现已删除，四处使用已接入，应用／Rust 清单、desktop profile 与多语言说明已同步。桌面效果待用户验收。

验证通过：类型、生产构建、Rust、配置／消费者依赖；内存挂载验证 provider、首次父组件读取、播放控制器、分页、歌曲定位和卸载。未新增永久测试脚本。
