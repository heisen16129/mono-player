use crate::{api_response::ApiResponse,plugin_host::history_remote::repository::search_history_domain,models::sqlite_domain::SearchHistoryUpdate,plugin_host::{storage::{domain::{Domains},sqlite::{Control}},requests::Deadline}};
use crate::context::State;

pub fn update_search_history(
    engine: State<'_, Domains>,
    action: String,
    keyword: Option<String>,
    limit: u32,
) -> ApiResponse<Vec<String>> {
    ApiResponse::from_result((|| {
        search_history_domain::update(&engine,SearchHistoryUpdate{action,keyword:keyword.unwrap_or_default(),limit},&Control::new(Deadline::after(std::time::Duration::from_secs(5)))).map_err(|error|error.to_string())
    })())
}
