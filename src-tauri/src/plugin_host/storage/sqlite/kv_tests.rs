use super::Session;
use crate::models::plugin_host::{ErrorCode, Request};
use crate::plugin_host::storage::{collections, document, json as json_store};
use serde_json::{json, Value};

fn request(method: &str, params: Value) -> Request {
    Request {
        api_version: 2,
        request_id: "test".into(),
        method: format!("storage.kv.{method}"),
        params,
    }
}

#[test]
fn plugin_records_exceed_old_quotas_and_large_pages_advance() {
    let mut db = rusqlite::Connection::open_in_memory().unwrap();
    crate::plugin_host::repository::initialize(&mut db).unwrap();
    let session = Session { db: &db };
    let mut document = document::Document::default();
    for i in 0..257 {
        let set = request(
            "set",
            json!({"collection":"test","key":format!("k{i:03}"),
            "value":"x".repeat(if i == 0 { 65536 } else { 4096 })}),
        );
        collections::dispatch(&session, "a", &set).unwrap();
        document::dispatch(&mut document, &set).unwrap();
    }
    let list = request("list", json!({"collection":"test"}));
    let next = request("list", json!({"collection":"test","cursor":"k000"}));
    let stale = request(
        "set",
        json!({"collection":"test","key":"k000","value":0,"expectedRevision":null}),
    );
    for page in [
        collections::dispatch(&session, "a", &list),
        document::dispatch(&mut document, &list),
    ] {
        let page = page.unwrap();
        assert_eq!(page["nextCursor"], "k000");
        assert_eq!(page["records"][0]["value"].as_str().unwrap().len(), 65536);
    }
    for page in [
        collections::dispatch(&session, "a", &next),
        document::dispatch(&mut document, &next),
    ] {
        assert_eq!(page.unwrap()["records"][0]["key"], "k001");
    }
    assert_eq!(
        collections::dispatch(&session, "a", &stale)
            .unwrap_err()
            .code,
        ErrorCode::Conflict
    );
    assert_eq!(
        document::dispatch(&mut document, &stale).unwrap_err().code,
        ErrorCode::Conflict
    );
    assert_eq!(
        collections::dispatch(&session, "b", &list).unwrap()["records"],
        json!([])
    );

    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir_all(&root).unwrap();
    let big = "x".repeat(2 * 1024 * 1024 + 1);
    json_store::dispatch_at(
        &root,
        "a",
        &request("set", json!({"collection":"test","key":"big","value":big})),
    )
    .unwrap();
    let saved = json_store::dispatch_at(
        &root,
        "a",
        &request("get", json!({"collection":"test","key":"big"})),
    )
    .unwrap();
    assert_eq!(saved["value"].as_str().unwrap().len(), big.len());
    std::fs::remove_dir_all(root).unwrap();
}
