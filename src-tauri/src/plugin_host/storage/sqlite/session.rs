//! Statements and rows cannot outlive an operation; no connection escapes to a consumer.
use crate::models::plugin_host::Result;
use rusqlite::{Connection, Params, Row,OptionalExtension};

pub(crate) struct Session<'a> { pub(super) db: &'a Connection }
impl Session<'_> {
    pub(crate) fn execute(&self, sql:&str, params:impl Params)->Result<usize> {
        self.db.execute(sql,params).map_err(super::sql_error)
    }
    pub(crate) fn query<T>(&self, sql:&str, params:impl Params, map:impl FnMut(&Row<'_>)->rusqlite::Result<T>)->Result<Vec<T>> {
        let mut statement=self.db.prepare(sql).map_err(super::sql_error)?;
        let rows=statement.query_map(params,map).map_err(super::sql_error)?;
        rows.collect::<rusqlite::Result<Vec<T>>>().map_err(super::sql_error)
    }
    pub(crate) fn optional<T>(&self,sql:&str,params:impl Params,map:impl FnOnce(&Row<'_>)->rusqlite::Result<T>)->Result<Option<T>>{self.db.query_row(sql,params,map).optional().map_err(super::sql_error)}
    pub(crate) fn one<T>(&self, sql:&str, params:impl Params, map:impl FnOnce(&Row<'_>)->rusqlite::Result<T>)->Result<T> {
        self.db.query_row(sql,params,map).map_err(super::sql_error)
    }
}
