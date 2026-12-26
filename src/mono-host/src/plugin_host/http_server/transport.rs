//! Common HTTP bind, peer policy, routing, and shutdown for native and isolated workers.
use axum::{extract::{ConnectInfo,Request},http::StatusCode,middleware::{self,Next},response::IntoResponse,Router};
use std::{net::{IpAddr,Ipv4Addr,SocketAddr,TcpListener},sync::{Arc,atomic::{AtomicBool,Ordering}}};
use tokio::{runtime::Handle,sync::oneshot};

#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub enum Scope { Loopback, Lan }
impl Scope {
    pub fn parse(host:&str)->Result<Self,String>{
        match host {
            "127.0.0.1"=>Ok(Self::Loopback),
            "0.0.0.0"=>Ok(Self::Lan),
            _=>Err("HTTP listener must bind to loopback or LAN".into()),
        }
    }
    pub fn host(self)->&'static str {match self{Self::Loopback=>"127.0.0.1",Self::Lan=>"0.0.0.0"}}
    fn address(self)->Ipv4Addr{match self{Self::Loopback=>Ipv4Addr::LOCALHOST,Self::Lan=>Ipv4Addr::UNSPECIFIED}}
    pub fn allows(self,peer:IpAddr)->bool{match self{Self::Loopback=>peer.is_loopback(),Self::Lan=>local_lan_peer(peer)}}
}

pub struct Bound {
    listener: tokio::net::TcpListener,
    pub port:u16,
    scope:Scope,
}
impl Bound {
    pub fn bind(scope:Scope,port:u16,runtime:&Handle)->Result<Self,String>{
        let socket=TcpListener::bind((scope.address(),port)).map_err(|error|format!("HTTP listener failed on {}:{port}: {error}",scope.host()))?;
        let port=socket.local_addr().map_err(|error|error.to_string())?.port();
        socket.set_nonblocking(true).map_err(|error|error.to_string())?;
        let listener={let _enter=runtime.enter();tokio::net::TcpListener::from_std(socket).map_err(|error|error.to_string())?};
        Ok(Self{listener,port,scope})
    }
    /// Register routes directly in the socket's owning process. No request
    /// bodies, response streams, or audio bytes cross the central Host gateway.
    pub fn serve(self,routes:Router,runtime:&Handle,on_stop:impl FnOnce()+Send+'static)->Listener {
        let scope=self.scope;
        let router=routes.layer(middleware::from_fn(move|ConnectInfo(peer):ConnectInfo<SocketAddr>,request:Request,next:Next|async move{
            if scope.allows(peer.ip()){next.run(request).await}else{StatusCode::FORBIDDEN.into_response()}
        }));
        let (shutdown,stopped)=oneshot::channel();
        let alive=Arc::new(AtomicBool::new(true));let live=alive.clone();
        let port=self.port;
        runtime.spawn(async move {
            if let Err(error)=axum::serve(self.listener,router.into_make_service_with_connect_info::<SocketAddr>())
                .with_graceful_shutdown(async{let _=stopped.await;}).await{
                eprintln!("[mono-http-server] {error}");
            }
            live.store(false,Ordering::Release);on_stop();
        });
        Listener{port,alive,_shutdown:shutdown}
    }
}
pub struct Listener {pub port:u16,alive:Arc<AtomicBool>,_shutdown:oneshot::Sender<()>}
impl Listener {pub fn alive(&self)->bool{self.alive.load(Ordering::Acquire)}}

pub fn virtual_adapter(name:&str)->bool{
    let name=name.to_ascii_lowercase();
    ["tun","tap","vpn","wsl","virtual","veth","docker","wireguard","loopback","vmware","vbox","tailscale","zerotier"]
        .iter().any(|kind|name.contains(kind))
}
fn local_lan_peer(peer:IpAddr)->bool{
    let IpAddr::V4(peer)=peer else{return false};
    if peer.is_loopback(){return true;}
    if !peer.is_private(){return false;}
    if_addrs::get_if_addrs().unwrap_or_default().into_iter().any(|interface|{
        if virtual_adapter(&interface.name){return false;}
        let if_addrs::IfAddr::V4(addr)=interface.addr else{return false};
        addr.ip.is_private()&&(u32::from(addr.ip)&u32::from(addr.netmask))==(u32::from(peer)&u32::from(addr.netmask))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_internet_peer_on_common_transport(){
        assert!(Scope::Loopback.allows("127.0.0.1".parse().unwrap()));
        assert!(!Scope::Loopback.allows("192.168.1.5".parse().unwrap()));
        assert!(Scope::Lan.allows("127.0.0.1".parse().unwrap()));
        assert!(!Scope::Lan.allows("8.8.8.8".parse().unwrap()));
        assert!(Scope::parse("192.168.2.1").is_err());
    }
}
