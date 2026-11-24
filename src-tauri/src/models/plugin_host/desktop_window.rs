use super::{HostError,Result};
#[derive(serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Resize {pub width:f64,pub height:f64,pub preserve_center:bool}
impl Resize {
    pub(crate) fn validate(&self)->Result<()>{
        if !self.width.is_finite() || !self.height.is_finite() || !(100.0..=2000.0).contains(&self.width) || !(50.0..=1200.0).contains(&self.height){return Err(HostError::invalid("Invalid desktop window size"));}Ok(())
    }
}
