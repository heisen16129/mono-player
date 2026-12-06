//! Selection is persistent; the running process pins one profile until restart.
use super::{Document, ProfileFiles};
use crate::{models::plugin_host::{HostError, Result}, plugin_host::storage_files::TaskFiles};
use serde::{Deserialize,Serialize};
use std::{io, path::{Path,PathBuf}};

#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Selection {schema_version:u32,profile:String}

pub(crate) struct ProfileCatalog {app_data:PathBuf}
include!(concat!(env!("OUT_DIR"), "/builtin_profiles.rs"));

#[cfg(windows)]
pub(crate) fn cli_profiles() -> &'static [(&'static str, &'static str)] {
    CLI
}

pub(super) fn builtin_profiles(web: bool) -> &'static [(&'static str, &'static str)] {
    if web { WEB } else { DESKTOP }
}

pub(crate) fn web_names() -> Vec<&'static str> {
    WEB.iter().map(|(name, _)| *name).collect()
}

pub(super) fn builtin_source(web: bool, name: &str) -> Result<&'static str> {
    builtin_profiles(web).iter().find_map(|(id, source)| (*id == name).then_some(*source))
        .ok_or_else(|| HostError::invalid("Unknown builtin profile"))
}
#[derive(Default)]
pub(crate) struct ActiveProfile {name:Option<String>,pub(crate) graph:Option<super::reload::Graph>,pub(crate) pending:Option<super::reload::Ticket>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ProfileSelection {pub current:String,pub selected:String,pub names:Vec<String>}

impl ActiveProfile {
    pub(crate) fn current(&self,catalog:&ProfileCatalog)->Result<String> {
        self.name.clone().map(Ok).unwrap_or_else(||catalog.selected())
    }
    pub(crate) fn pin(&mut self,catalog:&ProfileCatalog)->Result<String> {
        let name=self.current(catalog)?;self.name=Some(name.clone());Ok(name)
    }
    pub(crate) fn recover(&mut self,catalog:&ProfileCatalog)->Result<()> {
        catalog.files("all")?.write(&Document::default())?;
        catalog.persist("all")?;
        self.name=Some("all".into());self.graph=None;self.pending=None;Ok(())
    }
}
impl ProfileCatalog {
    pub(crate) fn new(app_data:PathBuf)->Self {Self{app_data}}
    fn root(&self)->PathBuf {self.app_data.join("profiles")}
    pub(crate) fn files(&self,name:&str)->Result<ProfileFiles> {ProfileFiles::named(self.app_data.clone(),name,false)}
    pub(crate) fn web_files(&self,name:&str)->Result<ProfileFiles> {ProfileFiles::named(self.app_data.clone(),name,true)}
    pub(crate) fn selected(&self)->Result<String> {
        let root=self.root();let files=TaskFiles::read_scope(root.clone()).map_err(|_|HostError::invalid("Profile selection is unavailable"))?;
        let text=match files.read_text(&root.join("selection.json"),4096) {
            Ok(text)=>text,
            Err(error) if error.kind()==io::ErrorKind::NotFound=>return Ok("all".into()),
            Err(_)=>return Err(HostError::invalid("Cannot read profile selection")),
        };
        let selection:Selection=serde_json::from_str(&text).map_err(|_|HostError::invalid("Invalid profile selection"))?;
        if selection.schema_version!=1{return Err(HostError::invalid("Unsupported profile selection version"));}
        Ok(if builtin_source(false, &selection.profile).is_ok() { selection.profile } else { "all".into() })
    }
    fn names(&self)->Result<Vec<String>> {
        Ok(DESKTOP.iter().map(|(name, _)| (*name).to_owned()).collect())
    }
    pub(crate) fn status(&self,active:&ActiveProfile)->Result<ProfileSelection> {
        Ok(ProfileSelection{current:active.current(self)?,selected:self.selected()?,names:self.names()?})
    }
    pub(crate) fn select(&self,name:&str,storage:&impl super::packages::CatalogSource,packages:Option<&Path>)->Result<()> {
        let files=self.files(name)?;let snapshot=storage.snapshot()?;
        let document=files.read_document()?;
        let profile=super::resolve(&files,&snapshot,packages,document)?;
        super::validate_selection(&profile,&snapshot)?;self.persist(name)
    }
    fn persist(&self,name:&str)->Result<()> {
        let bytes=serde_json::to_vec_pretty(&Selection{schema_version:1,profile:name.into()}).map_err(|_|HostError::invalid("Invalid profile selection"))?;
        let root=self.root();let files=TaskFiles::new(root.clone()).map_err(|_|HostError::invalid("Profile selection is unavailable"))?;
        files.replace(&root.join("selection.json"),&bytes).map_err(|_|HostError::invalid("Cannot save profile selection"))
    }
}


