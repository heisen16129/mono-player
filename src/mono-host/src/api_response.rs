use serde::Serialize;

const SUCCESS_CODE: u8 = 1;
const ERROR_CODE: u8 = 0;
const DEFAULT_SUCCESS_MESSAGE: &str = "操作成功";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiResponse<T> {
    pub code: u8,
    pub message: String,
    pub data: Option<T>,
}

fn log_api_error(message: &str) {
    eprintln!("[api-response] error: {message}");
}

impl<T> ApiResponse<T> {
    pub fn success(data: T) -> Self {
        Self::success_message(DEFAULT_SUCCESS_MESSAGE, data)
    }

    pub fn success_message(message: impl Into<String>, data: T) -> Self {
        Self {
            code: SUCCESS_CODE,
            message: message.into(),
            data: Some(data),
        }
    }

    pub fn error(message: impl Into<String>) -> Self {
        Self {
            code: ERROR_CODE,
            message: message.into(),
            data: None,
        }
    }

    pub fn from_result(result: Result<T, String>) -> Self {
        match result {
            Ok(data) => Self::success(data),
            Err(error) => {
                log_api_error(&error);
                Self::error(error)
            }
        }
    }


}

impl ApiResponse<()> {
    pub fn ok() -> Self {
        Self {
            code: SUCCESS_CODE,
            message: DEFAULT_SUCCESS_MESSAGE.to_string(),
            data: None,
        }
    }

    pub fn from_empty_result(result: Result<(), String>) -> Self {
        match result {
            Ok(()) => Self::ok(),
            Err(error) => {
                log_api_error(&error);
                Self::error(error)
            }
        }
    }
}


impl ApiResponse<serde_json::Value> {
    /// Every public Remote carrier emits the same numeric code and details.
    pub fn from_host_result(result: crate::models::plugin_host::Result<serde_json::Value>) -> Self {
        match result {
            Ok(data) => Self::success(data),
            Err(error) => Self {
                code: error.code.response_code(),
                message: error.message,
                data: error.details,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::plugin_host::{ErrorCode,HostError};
    use serde_json::json;
    #[test]
    fn common_error_response_retains_numeric_code_message_and_details() {
        let mut error=HostError::new(ErrorCode::Cancelled,"fixture");
        error.details=Some(json!({"reason":"superseded"}));
        assert_eq!(serde_json::to_value(ApiResponse::from_host_result(Err(error))).unwrap(),
            json!({"code":2,"message":"fixture","data":{"reason":"superseded"}}));
        let response=ApiResponse::from_host_result(Ok(serde_json::Value::Null));
        assert_eq!(response.code,1);
        assert_eq!(response.data,Some(serde_json::Value::Null));
    }
}
