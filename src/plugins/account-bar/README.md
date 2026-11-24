# mono.account-bar 账号栏插件

拥有 SidebarAccount、SidebarAccountAvatar、SidebarAccountMeta 三个私有组件，显示现有头像、Mono 名称、在线文案和设置按钮。只拆分 UI 归属，没有新增登录或账号后端业务。

导航插件声明 navigation.account（single）；本插件注册账号栏，并拥有 navigation.account-actions（list）子 Slot。主题插件继续向该子 Slot 注册按钮。导航通过 slot-props 传入 activeView、collapsed、locale 和打开设置／主题回调。

卸载账号栏贡献时，其子 Slot 和主题按钮贡献一起撤销；重新加载后由 whenDeclared 恢复。导航插件不再直接引用账号栏组件。账号栏和主题插件共用的 SidebarAccountActionButton 已归属本插件，位于插件目录顶层供两者复用。

保留原有样式、底部定位、收起悬停行为和语言更新。已加入应用清单、Rust 内置清单、desktop profile 及多语言插件说明。桌面效果由用户验收。

验证通过：前端类型与构建、Rust 检查、真实 Slot 注册表的账号参数／回调透传、主题贡献、卸载清理和重新启用恢复，以及内置配置身份检查。未新增永久测试脚本。
