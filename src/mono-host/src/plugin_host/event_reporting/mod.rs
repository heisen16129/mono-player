pub fn mount(app:&crate::context::HostContext,db:&impl crate::plugin_host::repository::Catalog,life:&mut super::lifecycle::Lifecycle,registry:&mut super::remote::registry::Registry,root:std::path::PathBuf)->crate::models::plugin_host::Result<super::gateway::Binding>{
    super::reporting::mount(super::reporting::Kind::Event,app,db,life,registry,root)
}
