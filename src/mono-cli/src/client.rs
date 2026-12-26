use crate::{command::{Command, DownloadAction, PluginAction}, ipc::{self,RemoteClient,unavailable,pipe_exists}};
use crate::location::{self, Result};
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, BufRead, BufReader, IsTerminal, Write},
    os::windows::process::CommandExt,
    path::Path,
    process::{Command as Process, Stdio},
    time::{Duration, Instant},
};
use unicode_width::UnicodeWidthStr;
include!(concat!(env!("OUT_DIR"), "/profiles.rs"));

const HELP: &str = "\
mono-cli start [--profile NAME] [--foreground]
mono-cli status | stop | restart | logs [--follow]\nmono-cli web start [--port PORT] [--open] | stop | status
mono-cli profile list | current | select NAME
mono-cli plugins list | install PATH
mono-cli plugins enable ID [--grant PERMISSION ... | --grant-all]
mono-cli plugins disable ID | uninstall ID [--yes]
mono-cli songs list [--limit N] [--offset N]
mono-cli songs search QUERY [--limit N] [--offset N]
mono-cli songs show ID
mono-cli sources list
mono-cli search QUERY [--source ID] [--limit N]
mono-cli albums list
mono-cli playlists list | show ID
mono-cli playlists create NAME | rename ID NAME | delete ID [--yes]
mono-cli playlists add ID --song SONG | remove ID --position POSITION
mono-cli play --song ID
mono-cli play --result ID
mono-cli play --file PATH
mono-cli play --album ID_OR_NAME [--from POSITION]
mono-cli play --playlist ID [--from POSITION]
mono-cli now | pause | resume | next | prev
mono-cli playback stop
mono-cli queue list
mono-cli queue add --song ID | add --playlist ID [--next]
mono-cli queue play POSITION | move FROM TO | remove POSITION | clear
mono-cli favorites list | add ID | remove ID
mono-cli library folders | add-folder PATH | scan | scan-status JOB_ID
mono-cli library history [--limit N]
mono-cli repeat one|all
mono-cli shuffle on|off
mono-cli seek SECONDS | volume PERCENT
mono-cli downloads add --result ID [--quality QUALITY] [--dir PATH]
mono-cli downloads list | watch [ID]
mono-cli downloads pause ID | resume ID | retry ID | cancel ID
mono-cli lyrics [--follow]
Use --json to emit JSON.";

pub fn run_cli() -> i32 {
    match run() {
        Ok(()) => 0,
        Err(error) => {
            let command=std::env::args().skip(1).find(|arg|arg!="--json");
            if unavailable(error.as_ref()) && !matches!(command.as_deref(),Some("logs"|"start"|"restart"|"stop"|"status"|"profile")) {
                eprintln!("mono-cli: Mono host is not running. Run mono-cli start.");
            } else { eprintln!("mono-cli: {error}"); }
            1
        }
    }
}

fn profiles() -> Vec<&'static str> { PROFILES.to_vec() }

fn selected(root: &Path) -> Result<String> {
    let saved = match fs::read_to_string(root.join("cli-profile")) {
        Ok(saved) => saved,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok("all".into()),
        Err(error) => return Err(error.into()),
    };
    Ok(if profiles().contains(&saved.trim()) { saved.trim().into() } else { "all".into() })
}

fn run() -> Result<()> {
    let mut args = std::env::args().skip(1).collect::<Vec<_>>();
    let json_output = args.iter().position(|arg| arg == "--json").map(|index| args.remove(index)).is_some();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if args.is_empty() || matches!(args.as_slice(), ["--help" | "--version" | "help"]) {
        if args == ["--version"] { println!("mono-cli {}", env!("CARGO_PKG_VERSION")); } else { println!("{HELP}"); }
        return Ok(());
    }
    let sid = ipc::user_sid()?;
    let (location, address) = ipc::address(&sid)?;
    let root = location.root;
    let result = match args.as_slice() {
        ["start", options @ ..] => {
            let (profile, foreground) = start_options(&root, options)?;
            if foreground {
                let running = status(&address)?;
                if running["running"] != true { return start_foreground(&profile); }
                running
            } else { start(&sid, &profile)? }
        }
        ["restart"] => {
            stop_and_wait(&address)?;
            start(&sid, &selected(&root)?)?
        }
        ["stop"] => stop_and_wait(&address)?,
        ["status"] => status(&address)?,
        ["profile", "list"] => json!(profiles()),
        ["profile", "select", profile] => {
            let profile = checked_profile(profile)?;
            location::write_profile(&root, &profile)?;
            json!({"selected":profile})
        }
        ["profile", "current"] => json!({"current":status(&address)?["profile"],"selected":selected(&root)?}),
        ["logs"] => return logs(&root, false),
        ["logs", "--follow"] => return logs(&root, true),
        ["plugins", "list"] => {
            let value = exchange(&address, Command::Plugins { operation: PluginAction::List })?;
            if json_output { print_value(&value, true); }
            else {
                let rows = value.as_array().into_iter().flatten().map(|item| [
                    single_line(item["manifest"]["id"].as_str().unwrap_or_default()),
                    single_line(item["manifest"]["name"].as_str().unwrap_or_default()),
                    single_line(item["manifest"]["version"].as_str().unwrap_or_default()),
                    single_line(item["desired"].as_str().unwrap_or_default()),
                ]).collect::<Vec<_>>();
                print_table_with_headers(["插件 ID", "名称", "版本", "状态"], &rows);
            }
            return Ok(());
        }
        ["downloads", "list"] => {
            let snapshot = exchange(&address, Command::Downloads)?;
            print_downloads(&snapshot, json_output);
            return Ok(());
        }
        ["downloads", "watch"] => return watch_downloads(&address, None, json_output),
        ["downloads", "watch", id] => return watch_downloads(&address, Some(id), json_output),
        ["lyrics"] => return show_lyrics(&address, false, json_output),
        ["lyrics", "--follow"] => return show_lyrics(&address, true, json_output),
        ["library", "scan"] => return scan(&address, json_output),
        ["library", "scan-status", id] => exchange(&address, Command::ScanState { id: id.to_string() })?,
        _ => match exchange(&address, parse(&args)?) {
            Err(error) if unavailable(error.as_ref()) => return Err("CLI host is not running. Run mono-cli start.".into()),
            result => result?,
        },
    };
    if matches!(args.as_slice(), ["start", ..]) && !json_output && io::stdout().is_terminal() {
        print!(include_str!("mono-mark.txt"));
        println!("Mono Player · 已连接 {}", result["host"].as_str().unwrap_or("headless"));
        if let Some(profile) = result["profile"].as_str() {
            println!("    方案 {profile}");
        }
    } else if args.as_slice() == ["status"] && !json_output {
        if io::stdout().is_terminal() {
            print!(include_str!("mono-mark.txt"));
        }
        print_status(&result);
    } else if args.as_slice() == ["now"] && !json_output {
        print_playback(&result["playback"], result["artist"].as_str());
    } else {
        print_value(&result, json_output);
    }
    Ok(())
}

fn print_status(result: &Value) {
    if result["running"].as_bool() != Some(true) {
        println!("Mono Player · 后台未运行");
        return;
    }
    let host = result["host"].as_str().unwrap_or("headless");
    println!("Mono Player · 后台正在运行（{host}）");
    if let Some(pid) = result["pid"].as_u64() {
        println!("进程 ID   {pid}");
    }
    if let Some(profile) = result["profile"].as_str() {
        println!("启动方案  {profile}");
    }
    print_playback(&result["playback"], None);
}

fn print_playback(playback: &Value, artist: Option<&str>) {
    let state = if let Some(state) = playback["state"].as_str() {
        match state {
            "buffering" => "缓冲中",
            "playing" => "播放中",
            "paused" => "已暂停",
            "ready" => "待播放",
            _ => "未播放",
        }
    } else if playback["isBuffering"] == true {
        "缓冲中"
    } else if playback["isPlaying"] == true {
        "播放中"
    } else if playback["currentPath"].is_string() {
        "已暂停"
    } else {
        "未播放"
    };
    println!("播放状态  {state}");
    if let Some(mode) = playback["playbackMode"].as_str() {
        let label = match mode {
            "repeat" => "列表循环",
            "shuffle" => "随机播放",
            "fixed" => "单曲循环",
            _ => mode,
        };
        println!("播放模式  {label}");
    }
    if let Some(path) = playback["currentPath"].as_str() {
        let local = std::path::Path::new(path).is_absolute();
        let name = playback["title"].as_str().or_else(|| {
            local.then(|| std::path::Path::new(path).file_stem().and_then(|name| name.to_str())).flatten()
        });
        if let Some(name) = name {
            println!("当前曲目  {}", single_line(name));
        }
        if let Some(artist) = artist.filter(|artist| !artist.is_empty()) {
            println!("歌手      {}", single_line(artist));
        }
        if local {
            println!("文件路径  {}", single_line(path.strip_prefix("\\\\?\\").unwrap_or(path)));
        }
        let source = match playback["sourceType"].as_str() {
            Some("local") => "本地文件",
            Some("url") => "在线音源",
            Some(source) => source,
            None if local => "本地文件",
            None if path.starts_with("plugin://") || path.starts_with("https://") || path.starts_with("http://") => "在线音源",
            None => "未知",
        };
        println!("播放来源  {}", single_line(source));
        if let Some(position) = playback["position"].as_f64() {
            let duration = playback["duration"].as_f64().map_or_else(|| "--:--".into(), format_playback_time);
            println!("播放进度  {} / {duration}", format_playback_time(position));
        }
    }
    if playback["isMuted"] == true {
        println!("音量      静音");
    } else if let Some(volume) = playback["volume"].as_f64() {
        println!("音量      {:.0}%", volume * 100.0);
    }
    if let Some(speed) = playback["speed"].as_f64() {
        println!("倍速      {speed}x");
    }
    if playback["isCrossfading"] == true {
        println!("切歌过渡  交叉淡入淡出中");
    }
    if let Some(cache) = playback["activeCachePath"].as_str() {
        println!("缓存路径  {}", single_line(cache));
    }
    if let Some(error) = playback["lastError"].as_str() {
        println!("播放错误  {}", single_line(error));
    }
}

fn format_playback_time(seconds: f64) -> String {
    let seconds = seconds as u64;
    if seconds >= 3600 {
        format!("{}:{:02}:{:02}", seconds / 3600, seconds / 60 % 60, seconds % 60)
    } else {
        format!("{:02}:{:02}", seconds / 60, seconds % 60)
    }
}

fn checked_profile(name: &str) -> Result<String> {
    if !profiles().contains(&name) { return Err(format!("Unknown CLI profile {name}").into()); }
    Ok(name.into())
}

fn start_options(root: &Path, mut options: &[&str]) -> Result<(String, bool)> {
    let mut name = None;
    let mut foreground = false;
    while !options.is_empty() {
        match options {
            ["--profile", profile, rest @ ..] if name.is_none() => {
                name = Some(checked_profile(profile)?);
                options = rest;
            }
            ["--foreground", rest @ ..] if !foreground => { foreground = true; options = rest; }
            _ => return Err("Usage: mono-cli start [--profile NAME] [--foreground]".into()),
        }
    }
    Ok((match name { Some(name) => name, None => selected(root)? }, foreground))
}

fn parse(args: &[&str]) -> Result<Command> {
    Ok(match args {
        ["plugins", args @ ..] => Command::Plugins { operation: parse_plugins(args)? },
        ["web","status"]=>Command::WebStatus,
        ["web","stop"]=>Command::WebStop,
        ["web","start",options @ ..]=>{
            let mut port=17332;let mut open=false;let mut args=options;
            while !args.is_empty(){match args{["--port",value,rest @ ..]=>{port=value.parse::<u16>()?;if port==0{return Err("Invalid Web port".into());}args=rest;},["--open",rest @ ..]=>{open=true;args=rest;},_=>return Err("Usage: mono-cli web start [--port PORT] [--open]".into())}}
            Command::WebStart{port,open}
        },
        ["now"] => Command::Now,
        ["pause"] => Command::Pause,
        ["playback", "stop"] => Command::PlaybackStop,
        ["resume"] | ["play"] => Command::Resume,
        ["next"] => Command::Next,
        ["prev"] => Command::Previous,
        ["volume", value] => Command::Volume { percent: value.parse()? },
        ["seek", value] => Command::Seek { seconds: parse_time(value)? },
        ["queue", "list"] => Command::Queue,
        ["queue", "add", "--song", id, options @ ..] if options.is_empty() || options == ["--next"] =>
            Command::QueueAdd { song: Some(id.parse()?), playlist: None, next: !options.is_empty() },
        ["queue", "add", "--playlist", id, options @ ..] if options.is_empty() || options == ["--next"] =>
            Command::QueueAdd { song: None, playlist: Some(id.to_string()), next: !options.is_empty() },
        ["queue", "play", position] => Command::QueuePlay { position: position.parse()? },
        ["queue", "move", from, to] => Command::QueueMove { from: from.parse()?, to: to.parse()? },
        ["queue", "remove", position] => Command::QueueRemove { position: position.parse()? },
        ["queue", "clear"] => Command::QueueClear,
        ["songs", "list", options @ ..] => songs(None, options)?,
        ["songs", "search", query, options @ ..] => songs(Some(query.to_string()), options)?,
        ["songs", "show", id] => Command::Song { id: id.parse()? },
        ["sources", "list"] => Command::Sources,
        ["search", query, options @ ..] => parse_online_search(query, options)?,
        ["albums", "list"] => Command::Albums,
        ["play", "--song", id] => Command::PlaySong { id: id.parse()? },
        ["play", "--result", id] => Command::PlayResult { id: id.to_string() },
        ["downloads", "add", "--result", id, options @ ..] => parse_download(id, options)?,
        ["downloads", action @ ("pause" | "resume" | "retry" | "cancel"), id] => Command::DownloadControl {
            id: id.to_string(),
            action: match *action {
                "pause" => DownloadAction::Pause, "resume" => DownloadAction::Resume,
                "retry" => DownloadAction::Retry, _ => DownloadAction::Cancel,
            },
        },
        ["play", "--file", path] => Command::PlayFile { path: absolute_path(path)? },
        ["play", "--album", name] => Command::PlayAlbum { name: name.to_string(), from: 1 },
        ["play", "--album", name, "--from", from] => Command::PlayAlbum { name: name.to_string(), from: from.parse()? },
        ["playlists", "list"] => Command::Playlists,
        ["playlists", "show", id] => Command::Playlist { id: id.to_string() },
        ["playlists", "create", name] => Command::PlaylistCreate { name: name.to_string() },
        ["playlists", "rename", id, name] => Command::PlaylistRename { id: id.to_string(), name: name.to_string() },
        ["playlists", "delete", id, "--yes"] => Command::PlaylistDelete { id: id.to_string() },
        ["playlists", "delete", id] => {
            confirm_delete(id)?;
            Command::PlaylistDelete { id: id.to_string() }
        }
        ["playlists", "add", id, "--song", song] => Command::PlaylistAdd { id: id.to_string(), song: song.parse()? },
        ["playlists", "remove", id, "--position", position] =>
            Command::PlaylistRemove { id: id.to_string(), position: position.parse()? },
        ["favorites", "list"] => Command::Favorites,
        ["favorites", "add", id] => Command::FavoriteAdd { id: id.parse()? },
        ["favorites", "remove", id] => Command::FavoriteRemove { id: id.parse()? },
        ["library", "folders"] => Command::LibraryFolders,
        ["library", "add-folder", path] => Command::LibraryAddFolder { path: absolute_path(path)? },
        ["library", "history"] => Command::LibraryHistory { limit: 20 },
        ["library", "history", "--limit", limit] => Command::LibraryHistory { limit: limit.parse()? },
        ["repeat", mode @ ("one" | "all")] => Command::Repeat { mode: mode.to_string() },
        ["shuffle", mode @ ("on" | "off")] => Command::Shuffle { enabled: *mode == "on" },
        ["play", "--playlist", id] => Command::PlayPlaylist { id: id.to_string(), from: 1 },
        ["play", "--playlist", id, "--from", from] => Command::PlayPlaylist { id: id.to_string(), from: from.parse()? },
        _ => return Err("Unknown command or invalid arguments. Run mono-cli --help.".into()),
    })
}

fn parse_plugins(args: &[&str]) -> Result<PluginAction> {
    use PluginAction as Action;
    Ok(match args {
        ["install", path] => Action::Install { path: absolute_path(path)? },
        ["disable", id] => Action::Disable { id: id.to_string() },
        ["uninstall", id, "--yes"] => Action::Uninstall { id: id.to_string() },
        ["uninstall", id] => {
            confirm_removal(&format!("Uninstall plugin {id}?"))?;
            Action::Uninstall { id: id.to_string() }
        }
        ["enable", id, "--grant-all"] => Action::Enable { id: id.to_string(), grants: vec![], grant_all: true },
        ["enable", id, options @ ..] => {
            let mut options = options;
            let mut grants = Vec::new();
            while !options.is_empty() {
                match options {
                    ["--grant", permission, rest @ ..] => {
                        grants.push(permission.to_string());
                        options = rest;
                    }
                    _ => return Err("Usage: mono-cli plugins enable ID [--grant PERMISSION ... | --grant-all]".into()),
                }
            }
            Action::Enable { id: id.to_string(), grants, grant_all: false }
        }
        _ => return Err("Unknown plugin command. Run mono-cli --help.".into()),
    })
}

fn parse_download(id: &str, mut options: &[&str]) -> Result<Command> {
    let mut quality = None;
    let mut directory = None;
    while !options.is_empty() {
        match options {
            ["--quality", value, rest @ ..] if quality.is_none() => {
                quality = Some(value.to_string()); options = rest;
            }
            ["--dir", value, rest @ ..] if directory.is_none() => {
                directory = Some(absolute_path(value)?); options = rest;
            }
            _ => return Err("Usage: mono-cli downloads add --result ID [--quality QUALITY] [--dir PATH]".into()),
        }
    }
    Ok(Command::DownloadAdd { id: id.into(), quality, directory })
}

fn download_rows(snapshot: &Value) -> impl Iterator<Item = &Value> {
    ["downloading", "downloaded"].into_iter().flat_map(|group| snapshot[group].as_array().into_iter().flatten())
}

fn print_downloads(snapshot: &Value, json_output: bool) {
    if json_output { print_value(snapshot, true); return; }
    let rows: Vec<_> = download_rows(snapshot).map(|item| [
        single_line(item["id"].as_str().unwrap_or_default()),
        match item["progress"].as_u64() {
            Some(percent) => format!("{} {percent}%", single_line(item["status"].as_str().unwrap_or_default())),
            None => single_line(item["status"].as_str().unwrap_or_default()),
        },
        single_line(item["track"]["title"].as_str().or(item["title"].as_str()).unwrap_or_default()),
        single_line(item["filePath"].as_str().unwrap_or_default()),
    ]).collect();
    if rows.is_empty() { println!("没有下载任务"); }
    else { print_table_with_headers(["ID", "状态", "名称", "路径"], &rows); }
}

fn watch_downloads(address: &str, id: Option<&str>, json_output: bool) -> Result<()> {
    let mut previous = Value::Null;
    loop {
        let snapshot = exchange(address, Command::Downloads)?;
        let snapshot = if let Some(id) = id {
            let item = download_rows(&snapshot).find(|item| item["id"].as_str() == Some(id))
                .ok_or("Download task was not found")?.clone();
            json!({"downloading":[item]})
        } else { snapshot };
        if snapshot != previous {
            print_downloads(&snapshot, json_output);
            previous = snapshot;
        }
        if id.is_some() && download_rows(&previous).any(|item| matches!(item["status"].as_str(), Some("downloaded" | "failed"))) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(750));
    }
}

fn show_lyrics(address: &str, follow: bool, json_output: bool) -> Result<()> {
    let mut lyrics = exchange(address, Command::Lyrics)?;
    if !follow {
        if json_output { print_value(&lyrics, true); }
        else if let Some(lines) = lyrics["lines"].as_array().filter(|lines| !lines.is_empty()) {
            for line in lines { println!("{}", single_line(line["text"].as_str().unwrap_or_default())); }
        } else { println!("当前歌曲没有歌词"); }
        return Ok(());
    }
    let mut previous = None;
    let mut announced = false;
    loop {
        let now = exchange(address, Command::Now)?;
        if now["source"] != lyrics["source"] {
            lyrics = exchange(address, Command::Lyrics)?;
            previous = None;
            announced = false;
        }
        let position = now["playback"]["position"].as_f64().unwrap_or_default();
        let active = lyrics["lines"].as_array().into_iter().flatten().enumerate()
            .filter_map(|(index, line)| line["time"].as_f64().filter(|time| *time <= position).map(|time| (index, line, time)))
            .max_by(|left, right| left.2.total_cmp(&right.2)).map(|(index, line, _)| (index, line));
        if let Some((index, line)) = active {
            if previous != Some(index) {
                if json_output { println!("{}", json!({"source":lyrics["source"],"position":position,"line":line})); }
                else { println!("› {}", single_line(line["text"].as_str().unwrap_or_default())); }
                previous = Some(index);
            }
        } else {
            previous = None;
            if !announced {
                if json_output { println!("{}", json!({"source":lyrics["source"],"line":null})); }
                else if lyrics["lines"].as_array().is_none_or(Vec::is_empty) { println!("当前歌曲没有歌词"); }
                announced = true;
            }
        }
        std::thread::sleep(Duration::from_millis(400));
    }
}

fn parse_online_search(query: &str, mut options: &[&str]) -> Result<Command> {
    let mut source = None;
    let mut limit = None;
    while !options.is_empty() {
        match options {
            ["--source", value, rest @ ..] if source.is_none() => {
                source = Some(value.to_string());
                options = rest;
            }
            ["--limit", value, rest @ ..] if limit.is_none() => {
                limit = Some(value.parse()?);
                options = rest;
            }
            _ => return Err("Usage: mono-cli search QUERY [--source ID] [--limit N]".into()),
        }
    }
    Ok(Command::SearchOnline { query: query.into(), source, limit: limit.unwrap_or(20) })
}

fn absolute_path(path: &str) -> Result<String> {
    Ok(std::path::absolute(path)?.into_os_string().into_string().map_err(|_| "Path is not UTF-8")?)
}

fn scan(address: &str, json_output: bool) -> Result<()> {
    let started = exchange(address, Command::ScanStart)?;
    let id = started["jobId"].as_str().ok_or("Scan did not return a job ID")?;
    eprintln!("Scan job {id}");
    loop {
        let state = exchange(address, Command::ScanState { id: id.into() })?;
        match state["outcome"]["status"].as_str() {
            Some("running") => {
                if !json_output { eprintln!("{}", state["progress"]); }
                std::thread::sleep(Duration::from_millis(750));
            }
            Some("completed") => { print_value(&state, json_output); return Ok(()); }
            _ => return Err(state["outcome"]["error"].as_str().unwrap_or("Scan did not complete").to_owned().into()),
        }
    }
}

fn confirm_delete(id: &str) -> Result<()> {
    confirm_removal(&format!("Delete playlist {id}?"))
}

fn confirm_removal(question: &str) -> Result<()> {
    if !io::stdin().is_terminal() { return Err("Non-interactive deletion requires --yes".into()); }
    eprint!("{question} [y/N] ");
    io::stderr().flush()?;
    let mut answer = String::new();
    io::stdin().read_line(&mut answer)?;
    if answer.trim().eq_ignore_ascii_case("y") { Ok(()) } else { Err("Deletion cancelled".into()) }
}

fn songs(query: Option<String>, mut options: &[&str]) -> Result<Command> {
    let mut limit = 30;
    let mut offset = 0;
    while !options.is_empty() {
        match options {
            ["--limit", value, rest @ ..] => { limit = value.parse()?; options = rest; }
            ["--offset", value, rest @ ..] => { offset = value.parse()?; options = rest; }
            _ => return Err("Songs accepts --limit N and --offset N".into()),
        }
    }
    Ok(Command::Songs { query, limit, offset })
}

fn parse_time(value: &str) -> Result<u64> {
    let Some((minutes, seconds)) = value.split_once(':') else { return Ok(value.parse()?); };
    let minutes: u64 = minutes.parse()?;
    let seconds: u64 = seconds.parse()?;
    if seconds >= 60 { return Err("Expected minutes:seconds".into()); }
    minutes.checked_mul(60).and_then(|value| value.checked_add(seconds)).ok_or_else(|| "Seek time is too large".into())
}

fn print_value(result: &Value, as_json: bool) {
    if !as_json {
        if let (Some(sources), Some(tracks)) = (result["sources"].as_array(), result["tracks"].as_array()) {
            let current = result["currentIndex"].as_u64();
            let rows = sources.iter().enumerate().map(|(index, source)| {
                let path = source.as_str().unwrap_or_default();
                let track = tracks.iter().find(|track| {
                    if let Some(key) = path.strip_prefix("plugin://") {
                        return track["sourceProviderId"].as_str().zip(track["sourceId"].as_str())
                            .is_some_and(|(provider, id)| key == format!("{}/{}", provider.trim(), id.trim()));
                    }
                    &track["path"] == source
                });
                let title = track.and_then(|track| track["title"].as_str()).unwrap_or(path);
                let id = track.and_then(|track| track["id"].as_i64())
                    .filter(|id| *id > 0)
                    .map_or_else(|| "-".into(), |id| id.to_string());
                let marker = if current == Some(index as u64) { "*" } else { "" };
                [marker.into(), (index + 1).to_string(), id, single_line(title)]
            }).collect::<Vec<_>>();
            print_table_with_headers(["当前", "位置", "曲库 ID", "歌曲"], &rows);
            return;
        }
        if let Some(rows) = result.as_array().or_else(|| result["tracks"].as_array()).or_else(|| result["items"].as_array()) {
            let mut table = Vec::new();
            for (position, row) in rows.iter().enumerate() {
                if let Some(text) = row.as_str() { println!("{text}"); continue; }
                let track = row.get("track").unwrap_or(row);
                let artist = track["artist"].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join(", ");
                let id = row["id"].as_str().map(str::to_owned).unwrap_or_else(|| row["id"].to_string());
                let name = track["title"].as_str().or_else(|| row["name"].as_str()).unwrap_or("");
                let name = match row["providerName"].as_str() {
                    Some(provider) => format!("{} [{}]", single_line(name), single_line(provider)),
                    None => single_line(name),
                };
                table.push([(position + 1).to_string(), single_line(&id), name, single_line(&artist)]);
            }
            print_table(&table);
            return;
        }
        if result.is_null() { println!("OK"); return; }
    }
    println!("{}", serde_json::to_string_pretty(result).expect("JSON value"));
}

fn single_line(value: &str) -> String {
    value.chars().map(|character| if character.is_control() { ' ' } else { character }).collect()
}

fn print_table(rows: &[[String; 4]]) {
    print_table_with_headers(["序号", "ID", "名称", "歌手"], rows);
}

fn print_table_with_headers(headers: [&str; 4], rows: &[[String; 4]]) {
    if rows.is_empty() { return; }
    let mut widths = headers.map(UnicodeWidthStr::width);
    for row in rows {
        for (width, cell) in widths.iter_mut().zip(row) {
            *width = (*width).max(cell.width());
        }
    }
    let print_row = |cells: [&str; 4]| {
        for (index, cell) in cells.iter().enumerate() {
            print!("{cell}");
            if index < cells.len() - 1 {
                print!("{:width$}", "", width = widths[index] - cell.width() + 2);
            }
        }
        println!();
    };
    print_row(headers);
    for row in rows {
        print_row(row.each_ref().map(String::as_str));
    }
}

fn exchange(address: &str, command: Command) -> Result<Value> {
    crate::commands::dispatch(&RemoteClient { address }, command)
}

fn status(address: &str) -> Result<Value> {
    // An in-flight status can lose its reply as Desktop closes the shared host.
    // Retry only this read-only operation; never replay a mutation.
    for _ in 0..5 {
        match exchange(address, Command::Status) {
            Err(error) if error.downcast_ref::<io::Error>().is_some_and(|error|error.kind()==io::ErrorKind::UnexpectedEof) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) if unavailable(error.as_ref()) => return Ok(json!({"running":false})),
            result => return result,
        }
    }
    if !pipe_exists(address)?{return Ok(json!({"running":false}));}
    Err("Mono host did not reply to status".into())
}

fn start(sid: &str, profile: &str) -> Result<Value> {
    let (location, address) = ipc::address(sid)?;
    let running = status(&address)?;
    if running["running"] == true { return Ok(running); }
    let executable = location::player_executable()?;
    // On first launch use an ordinary user log directory, never create a
    // portable host data tree or perform SQLite migration from the CLI.
    let (log_path, log) = location::open_log(&location.root)?;
    let mut process = {
        let _guard=location::StandardHandleGuard::new()?;
        Process::new(executable).args(["--headless", "--profile", profile])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .stdin(Stdio::null()).stdout(log.try_clone()?).stderr(log).spawn()?
    };
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        // The host may have migrated the data directory on first launch.
        let (_, address) = ipc::address(sid)?;
        let running = status(&address)?;
        if running["running"] == true { return Ok(running); }
        if process.try_wait()?.is_some_and(|status|!status.success()) { return Err(format!("Mono host exited during startup. See {}", log_path.display()).into()); }
        if Instant::now() >= deadline { return Err(format!("Timed out waiting for Mono host. See {}", log_path.display()).into()); }
        std::thread::sleep(Duration::from_millis(150));
    }
}
fn start_foreground(profile: &str) -> Result<()> {
    let status = Process::new(location::player_executable()?)
        .args(["--headless", "--profile", profile, "--foreground"]).status()?;
    if !status.success() { return Err(format!("Mono host exited with {status}").into()); }
    Ok(())
}

fn stop_and_wait(address: &str) -> Result<Value> {
    let current = status(address)?;
    if current["running"] != true { return Ok(current); }
    if current["host"].as_str().is_some_and(|host| host != "headless") {
        return Err("Use mono-cli playback stop to stop the song. mono-cli stop only closes the independent headless host.".into());
    }
    match exchange(address, Command::Stop) {
        Err(error) if unavailable(error.as_ref()) => return Ok(json!({"running":false})),
        result => { result?; }
    }
    let deadline = Instant::now() + Duration::from_secs(30);
    while Instant::now() < deadline {
        if !pipe_exists(address)? { return Ok(json!({"running":false})); }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("Timed out waiting for CLI host to stop".into())
}

fn logs(root: &Path, follow: bool) -> Result<()> {
    let mut reader = BufReader::new(fs::File::open(root.join("mono-cli.log"))?);
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? != 0 { print!("{line}"); }
        else if follow { std::thread::sleep(Duration::from_millis(250)); }
        else { return Ok(()); }
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn command_parser_keeps_commands_local() {
        let command=parse(&["next"]).unwrap();
        assert_eq!(serde_json::to_value(command).unwrap(),json!({"command":"next"}));
        let command=parse(&["plugins","disable","org.test.fixture"]).unwrap();
        assert_eq!(serde_json::to_value(command).unwrap(),json!({"command":"plugins","operation":{"action":"disable","id":"org.test.fixture"}}));
        assert!(parse(&["__host","all"]).is_err());
    }
}
