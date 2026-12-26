//! Typed playback faults. Superseded work is cancellation, never a failed
//! audio source or unavailable playback service.
use crate::models::plugin_host::{ErrorCode,HostError};
use serde_json::json;

pub(crate) type PlaybackResult<T> = std::result::Result<T,PlaybackFault>;

#[derive(Debug)]
pub(crate) struct PlaybackFault(HostError);

impl PlaybackFault {
    pub(crate) fn superseded(cause:&'static str)->Self{
        Self(HostError{code:ErrorCode::Cancelled,message:"Playback request was replaced.".into(),
            details:Some(json!({"reason":"playback-replaced","cause":cause}))})
    }
    pub(crate) fn counter(cause:&'static str,expected:u64,current:u64)->Self{
        eprintln!("[playback] request cancelled cause={cause} expected={expected} current={current}");
        Self(HostError{code:ErrorCode::Cancelled,message:"Playback request was replaced.".into(),
            details:Some(json!({"reason":"playback-replaced","cause":cause,"expected":expected.to_string(),"current":current.to_string()}))})
    }
    pub(crate) fn code(&self)->&ErrorCode{&self.0.code}
    pub(crate) fn into_host(self)->HostError{self.0}
}
impl From<HostError> for PlaybackFault{
    fn from(error:HostError)->Self{Self(error)}
}
impl From<String> for PlaybackFault{
    fn from(message:String)->Self{Self(HostError::new(ErrorCode::ServiceUnavailable,message))}
}
impl From<&str> for PlaybackFault{
    fn from(message:&str)->Self{Self::from(message.to_owned())}
}
impl std::fmt::Display for PlaybackFault{
    fn fmt(&self,f:&mut std::fmt::Formatter<'_>)->std::fmt::Result{self.0.fmt(f)}
}
impl std::error::Error for PlaybackFault{}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn replacements_keep_typed_cause_and_real_failure_is_distinct(){
        let error=PlaybackFault::counter("queue-revision",3,4).into_host();
        assert_eq!(error.code,ErrorCode::Cancelled);assert_eq!(error.code.response_code(),2);
        assert_eq!(error.details.unwrap()["cause"],"queue-revision");
        assert_eq!(PlaybackFault::from("Audio file does not exist.").into_host().code,ErrorCode::ServiceUnavailable);
    }
}
