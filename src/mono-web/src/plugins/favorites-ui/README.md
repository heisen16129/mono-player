# mono.favorites-manager 收藏管理

通过 `mono.favorite` 提供收藏操作和状态，通过 `mono.favorites.page` 提供收藏页面及打开入口。歌曲列表、播放栏和右键菜单的收藏操作通过插槽注册。

按钮操作由本插件的 useActions.ts 处理，通过播放器数据仓库调用收藏服务；取消收藏时同步收藏页面的播放队列。表格、播放栏和右键菜单只传入歌曲及显示状态，不提供收藏操作回调。

注册使用 whenDeclared 和 effect，随插件卸载撤销。
