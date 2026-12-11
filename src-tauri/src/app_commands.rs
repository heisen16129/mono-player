// Shared by runtime registration and build-time native command permissions.
macro_rules! mono_app_commands {
    ($handler:ident) => {
        $handler![
            app_update::app_update_check,
            app_update::app_update_download,
            app_update::app_update_install,
            plugin_host::commands::plugin_host_bootstrap,
            plugin_host::profile::commands::plugin_host_profile_read,
            plugin_host::profile::commands::plugin_host_profile_save,
            plugin_host::profile::reload::commands::plugin_host_reload_begin,
            plugin_host::profile::reload::commands::plugin_host_reload_commit,
            plugin_host::profile::reload::commands::plugin_host_reload_cancel,
            plugin_host::commands::plugin_host_start_page,
            plugin_host::trusted_ui_commands::plugin_host_admit_ui,
            plugin_host::trusted_ui_commands::plugin_host_read_ui,
            plugin_host::commands::plugin_host_restore_builtins,
            plugin_host::commands::plugin_host_request,
            plugin_host::commands::plugin_host_cancel,
            plugin_host::commands::plugin_host_ready,
            plugin_host::commands::plugin_host_waiting,
            plugin_host::commands::plugin_host_stop,
            plugin_host::commands::plugin_host_stopped,
        ]
    };
}
