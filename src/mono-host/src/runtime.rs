//! Process-wide native async scheduler. No window event loop is involved.
use std::{future::Future,sync::OnceLock};
static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
pub fn handle() -> &'static tokio::runtime::Handle {
    RUNTIME.get_or_init(|| tokio::runtime::Builder::new_multi_thread()
        .enable_all().thread_name("mono-host-async").build()
        .expect("initialize Mono host runtime")).handle()
}
pub fn spawn<F>(future:F)->tokio::task::JoinHandle<F::Output>
where F:Future+Send+'static,F::Output:Send+'static { handle().spawn(future) }
pub fn spawn_blocking<F,T>(job:F)->tokio::task::JoinHandle<T>
where F:FnOnce()->T+Send+'static,T:Send+'static { handle().spawn_blocking(job) }

pub fn block_on<F:std::future::Future>(future:F)->F::Output{handle().block_on(future)}
