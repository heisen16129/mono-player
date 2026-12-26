use super::model::Declaration;
use serde_json::{Value,Map};
fn specifications()->Vec<Value>{[
 include_bytes!("../../../../mono-web/src/plugins/scan-dialog/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/ui-layout/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/ui-language/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/library/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/sleep-timer/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/lyrics-page-ui/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/playback-bar/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/local-lyrics-service/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/lyrics-search/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/discover-ui/online-search/settings.json").as_slice(),
 include_bytes!("../background_media/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/downloads-ui/service/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/playback/settings.json").as_slice(),
 include_bytes!("../audio_output_service/settings.json").as_slice(),
 include_bytes!("../history_remote/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/track-table/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/track-cover/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/track-metadata/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/cover-editor/settings.json").as_slice(),
 include_bytes!("../../../../mono-web/src/plugins/track-info/settings.json").as_slice(),
].iter().map(|bytes|serde_json::from_slice(bytes).expect("compiled business settings declaration")).collect()}
pub fn defaults()->Value{let mut values=Map::new();for spec in specifications(){values.extend(spec["defaults"].as_object().expect("compiled settings object").clone());}Value::Object(values)}
pub(super) fn fields()->Map<String,Value>{serde_json::from_slice(include_bytes!("../../../contracts/src/settings-fields.json")).expect("compiled settings fields")}
pub(super) fn declaration(namespace:&str)->Option<Declaration>{if let Some(record)=super::records::get(namespace){return Some(record.declaration);}let spec=specifications().into_iter().find(|spec|spec["namespace"]==namespace)?;Some(Declaration::new(spec["defaults"].clone(),&spec["schema"]).expect("compiled business settings declaration"))}
pub(super) fn select(value:&Value,keys:&[Value])->Value{Value::Object(keys.iter().filter_map(|key|{let key=key.as_str()?;value.get(key).map(|value|(key.into(),value.clone()))}).collect())}

