use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum QueueSource {
    All,
    Latest,
    Recent,
    Album { name: String },
    Artist { name: Option<String> },
    Folder { path: String },
    Favorites,
    Downloads,
    Playlist { id: String },
    #[serde(skip_serializing)]
    OnlineSearch {
        #[serde(rename = "sourceId")]
        source_id: String,
        name: String,
        #[serde(rename = "resultSetId")]
        result_set_id: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct QueueOrigin {
    #[serde(flatten)]
    pub(crate) source: QueueSource,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) query: String,
}

#[derive(Clone, Copy)]
pub(crate) struct CollectionGuard {
    pub(crate) request: u64,
    pub(crate) version: Option<(u64, u64)>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn origin_uses_source_shape_and_preserves_query() {
        let value = json!({ "type": "album", "name": "新年快乐", "query": "小虎队" });
        let origin: QueueOrigin = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(origin.source, QueueSource::Album { name: "新年快乐".into() });
        assert_eq!(serde_json::to_value(origin).unwrap(), value);
    }

}
