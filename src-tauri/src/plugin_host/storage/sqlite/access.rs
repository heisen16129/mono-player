use super::super::domain::catalog::TABLES;
use crate::models::sqlite_domain::OperationDeclaration;
use rusqlite::hooks::{AuthAction,AuthContext,Authorization};

pub(super) fn authorize(context:AuthContext<'_>,operation:&OperationDeclaration)->Authorization {
    if context.database_name.is_some_and(|name|name!="main") {return Authorization::Deny;}
    let permitted=match context.action {
        AuthAction::Read{table_name,..}=>table_name.eq_ignore_ascii_case("json_each") || TABLES.iter().any(|table|table.sql_name.eq_ignore_ascii_case(table_name) && operation.reads.contains(&table.id)),
        AuthAction::Insert{table_name}|AuthAction::Delete{table_name}|AuthAction::Update{table_name,..}=>
            TABLES.iter().any(|table|table.sql_name.eq_ignore_ascii_case(table_name) && operation.writes.contains(&table.id)),
        AuthAction::Select|AuthAction::Recursive=>true,
        // Compiled adapters use SQLite's scalar/aggregate functions, never extensions.
        AuthAction::Function{function_name}=>!matches!(function_name.to_ascii_lowercase().as_str(),"load_extension"|"writefile"|"readfile"),
        _=>false,
    };
    if permitted {Authorization::Allow}else{Authorization::Deny}
}
