use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(try_from = "f64", into = "f64")]
pub(crate) struct MediaSeconds(f64);

impl TryFrom<f64> for MediaSeconds {
    type Error = &'static str;
    fn try_from(value: f64) -> Result<Self, Self::Error> {
        if value.is_finite() && value >= 0.0 && value <= 9_007_199_254_740_991.0 / 1000.0 {
            Ok(Self(value))
        } else {
            Err("Invalid media position")
        }
    }
}

impl From<MediaSeconds> for f64 {
    fn from(value: MediaSeconds) -> Self {
        value.0
    }
}


