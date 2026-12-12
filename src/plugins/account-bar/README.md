# mono.account-bar 账号栏插件

显示头像和 Mono 名称。导航插件通过 navigation.account（single）插槽装配账号栏，传入 activeView、collapsed 和 locale。

名称下方声明 navigation.account-info（single）子插槽，由 mono.app-update 插件提供版本信息。账号栏不读取版本号；更新插件停用后回退显示本地化的“在线”文案。

账号栏声明 navigation.account-actions（list）子插槽。设置插件 mono.ui-settings 和主题插件 mono.theme-ui 分别注册按钮，并负责打开自己的界面；账号栏不转发功能事件。

卸载账号栏贡献时，子插槽及其按钮贡献一起撤销；重新加载后由 whenDeclared 恢复。SidebarAccountActionButton 为按钮提供共用外观。
