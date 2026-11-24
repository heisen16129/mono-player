//! mono.web-startup: configuration provider only. No routes or business execution.
use std::net::{IpAddr,Ipv4Addr,SocketAddr};
use tauri::Manager;

/// Publish validated configuration before any dependent plugin allocates resources.
pub(super) fn provide(app:&tauri::AppHandle)->Result<Config,String> {
    let config=Config::read()?;
    if !app.manage(config.clone()){return Err("Web startup configuration already provided".into());}
    Ok(config)
}
#[derive(Clone,Debug)]
pub(super) struct Config {
    pub enabled:bool,
    pub address:SocketAddr,
    pub open_browser:bool,
    pub frontend:String,
}
impl Config {
    pub fn read()->Result<Self,String> {
        Self::parse(std::env::var("MONO_WEB_ENABLED").ok().as_deref(),std::env::var("MONO_WEB_PORT").ok().as_deref(),std::env::var("MONO_WEB_OPEN").ok().as_deref(),cfg!(debug_assertions))
    }
    fn parse(enabled:Option<&str>,port:Option<&str>,open:Option<&str>,development:bool)->Result<Self,String> {
        fn flag(name:&str,value:Option<&str>)->Result<bool,String> {
            match value {None|Some("0")=>Ok(false),Some("1")=>Ok(true),_=>Err(format!("{name} must be 0 or 1"))}
        }
        let enabled=flag("MONO_WEB_ENABLED",enabled)?;
        let port=port.unwrap_or("17332").parse::<u16>().map_err(|_|"Invalid MONO_WEB_PORT")?;
        if port==0{return Err("MONO_WEB_PORT must be nonzero".into());}
        let address=SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST),port);
        Ok(Self{enabled,address,open_browser:flag("MONO_WEB_OPEN",open)?,frontend:if development{"http://localhost:1420".into()}else{format!("http://{address}")}})
    }
}






















