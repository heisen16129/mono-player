//! Selection is persistent; the running process pins one profile until restart.
use super::{Document, ProfileFiles};
use crate::{models::plugin_host::{ErrorCode, HostError, Result}, plugin_host::storage_files::TaskFiles};
use serde::{Deserialize,Serialize};
use std::{io, path::{Path,PathBuf}};

pub(super) fn validate_name(name:&str)->Result<()> {
    if name.is_empty() || name.len()>32 || !name.as_bytes()[0].is_ascii_lowercase()
        || !name.bytes().all(|byte|byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"_-".contains(&byte))
        || !crate::plugin_host::manifest::valid_path(name) {
        return Err(HostError::invalid("Profile names must start with a lowercase letter and contain only a-z, 0-9, _ or - (32 characters maximum)"));
    }
    Ok(())
}
#[derive(Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Selection {schema_version:u32,profile:String}

pub(crate) struct ProfileCatalog {app_data:PathBuf}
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
        catalog.files("desktop")?.write(&Document::default())?;
        catalog.persist("desktop")?;
        self.name=Some("desktop".into());self.graph=None;self.pending=None;Ok(())
    }
}
impl ProfileCatalog {
    pub(crate) fn new(app_data:PathBuf)->Self {Self{app_data}}
    fn root(&self)->PathBuf {self.app_data.join("profiles")}
    pub(crate) fn files(&self,name:&str)->Result<ProfileFiles> {ProfileFiles::named(self.app_data.clone(),name)}
    pub(crate) fn selected(&self)->Result<String> {
        let root=self.root();let files=TaskFiles::read_scope(root.clone()).map_err(|_|HostError::invalid("Profile selection is unavailable"))?;
        let text=match files.read_text(&root.join("selection.json"),4096) {
            Ok(text)=>text,
            Err(error) if error.kind()==io::ErrorKind::NotFound=>return Ok("desktop".into()),
            Err(_)=>return Err(HostError::invalid("Cannot read profile selection")),
        };
        let selection:Selection=serde_json::from_str(&text).map_err(|_|HostError::invalid("Invalid profile selection"))?;
        if selection.schema_version!=1{return Err(HostError::invalid("Unsupported profile selection version"));}
        validate_name(&selection.profile)?;Ok(selection.profile)
    }
    fn names(&self)->Result<Vec<String>> {
        let root=self.root();let files=TaskFiles::read_scope(root.clone()).map_err(|_|HostError::invalid("Profile catalog is unavailable"))?;
        let mut names=vec!["desktop".into()];
        let entries=match files.entries(&root) {
            Ok(entries)=>entries,
            Err(error) if error.kind()==io::ErrorKind::NotFound=>return Ok(names),
            Err(_)=>return Err(HostError::invalid("Cannot list profiles")),
        };
        for entry in entries {
            let entry=entry.map_err(|_|HostError::invalid("Cannot read profile directory"))?;
            let name=entry.file_name().to_string_lossy().into_owned();
            if name=="desktop" || validate_name(&name).is_err(){continue;}
            if files.inspect(&entry.path()).is_ok_and(|meta|meta.is_dir() && !meta.file_type().is_symlink()) && files.is_file(&entry.path().join("cordis.patch.json")) {names.push(name);}
            if names.len()>32{return Err(HostError::invalid("Profile catalog exceeds 32 profiles"));}
        }
        names.sort();Ok(names)
    }
    pub(crate) fn status(&self,active:&ActiveProfile)->Result<ProfileSelection> {
        Ok(ProfileSelection{current:active.current(self)?,selected:self.selected()?,names:self.names()?})
    }
    pub(crate) fn create(&self,name:&str,document:Document,storage:&impl super::packages::CatalogSource,packages:Option<&Path>)->Result<()> {
        validate_name(name)?;
        let names=self.names()?;
        if names.iter().any(|existing|existing==name){return Err(HostError::new(ErrorCode::Conflict,"Profile already exists"));}
        if names.len()>=32{return Err(HostError::invalid("Profile catalog is full"));}
        let files=self.files(name)?;let snapshot=storage.snapshot()?;let profile=super::resolve(&files,&snapshot,packages,document)?;
        super::validate_selection(&profile,&snapshot)?;files.create(&profile.document)
    }
    pub(crate) fn select(&self,name:&str,storage:&impl super::packages::CatalogSource,packages:Option<&Path>)->Result<()> {
        let files=self.files(name)?;let snapshot=storage.snapshot()?;let profile=super::resolve(&files,&snapshot,packages,files.read()?)?;
        super::validate_selection(&profile,&snapshot)?;self.persist(name)
    }
    fn persist(&self,name:&str)->Result<()> {
        validate_name(name)?;
        let bytes=serde_json::to_vec_pretty(&Selection{schema_version:1,profile:name.into()}).map_err(|_|HostError::invalid("Invalid profile selection"))?;
        let root=self.root();let files=TaskFiles::new(root.clone()).map_err(|_|HostError::invalid("Profile selection is unavailable"))?;
        files.replace(&root.join("selection.json"),&bytes).map_err(|_|HostError::invalid("Cannot save profile selection"))
    }
}


