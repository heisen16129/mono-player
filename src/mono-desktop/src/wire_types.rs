//! Desktop-specific wire models use the same Mono error contract as Host and CLI.
pub use mono_ipc_protocol::{ErrorCode, RemoteError as HostError};
pub type Result<T>=std::result::Result<T,HostError>;
pub mod desktop_window{use super::{HostError,Result};#[derive(serde::Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub struct Resize{pub width:f64,pub height:f64,pub preserve_center:bool}impl Resize{pub fn validate(&self)->Result<()>{if !self.width.is_finite()||!self.height.is_finite()||!(100.0..=2000.0).contains(&self.width)||!(50.0..=1200.0).contains(&self.height){return Err(HostError::invalid("Invalid desktop window size"));}Ok(())}}}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_validation_and_os_errors_use_canonical_codes(){
        let size=desktop_window::Resize{width:1.0,height:100.0,preserve_center:false};
        let error=size.validate().unwrap_err();
        assert_eq!(error.code,ErrorCode::InvalidArgument);
        assert_eq!(serde_json::to_value(error).unwrap()["code"],"INVALID_ARGUMENT");
        let error=HostError::from("fixture");
        assert_eq!(error.code,ErrorCode::ServiceUnavailable);
        assert_eq!(serde_json::to_value(error).unwrap()["code"],"SERVICE_UNAVAILABLE");
    }
}
