//! Remote error contract shared by every native carrier.
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[repr(u8)]
pub enum ErrorCode {
    Cancelled = 2,
    InvalidArgument = 3,
    Unsupported = 4,
    PermissionDenied = 5,
    NotFound = 6,
    Conflict = 7,
    PluginDisabled = 8,
    ServiceUnavailable = 9,
    Internal = 10,
    Timeout = 11,
}

impl ErrorCode {
    pub const fn response_code(&self) -> u8 {
        *self as u8
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RemoteError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
}

impl RemoteError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), details: None }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidArgument, message)
    }
}

// Native platform operations may forward an operating-system error message.
impl From<String> for RemoteError {
    fn from(message: String) -> Self {
        Self::new(ErrorCode::ServiceUnavailable, message)
    }
}
impl From<&str> for RemoteError {
    fn from(message: &str) -> Self {
        Self::new(ErrorCode::ServiceUnavailable, message)
    }
}

impl std::fmt::Display for RemoteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for RemoteError {}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn native_enum_matches_the_shared_web_error_contract() {
        let contract: std::collections::BTreeMap<String, u8> =
            serde_json::from_str(include_str!("../error-codes.json")).unwrap();
        let expected = [
            ErrorCode::Cancelled, ErrorCode::InvalidArgument, ErrorCode::Unsupported,
            ErrorCode::PermissionDenied, ErrorCode::NotFound, ErrorCode::Conflict,
            ErrorCode::PluginDisabled, ErrorCode::ServiceUnavailable, ErrorCode::Internal, ErrorCode::Timeout,
        ];
        assert_eq!(contract.len(), expected.len());
        for code in expected {
            let wire = serde_json::to_value(code).unwrap();
            assert_eq!(contract[wire.as_str().unwrap()], code.response_code());
            assert_eq!(serde_json::from_value::<ErrorCode>(wire.clone()).unwrap(), code);
            let payload = json!({"code":wire,"message":"fixture","details":{"reason":"example"}});
            let decoded: RemoteError = serde_json::from_value(payload.clone()).unwrap();
            assert_eq!(decoded.code, code);
            assert_eq!(serde_json::to_value(decoded).unwrap(), payload);
        }
    }

    #[test]
    fn reject_noncanonical_error_codes() {
        for code in ["ServiceUnavailable", "Internal", "UNKNOWN", "cancelled"] {
            assert!(serde_json::from_value::<RemoteError>(json!({"code":code,"message":"fixture"})).is_err());
        }
        assert!(serde_json::from_value::<RemoteError>(json!({"code":9,"message":"fixture"})).is_err());
    }
}
