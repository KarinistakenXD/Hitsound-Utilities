// File access for the UI without granting general filesystem permission.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::Manager;

#[derive(Serialize)]
struct MapsetFolder {
    name: String,
    path: String,
    saved: u64, // ms since epoch of the newest .osu in the folder
}

#[derive(Serialize, Deserialize)]
struct TextFile {
    name: String,
    text: String,
}

#[derive(Serialize)]
struct Mapset {
    files: Vec<String>,
    osu: Vec<TextFile>,
}

#[tauri::command]
fn default_songs_folder() -> Option<String> {
    // Stable's default install. Other platforms run stable through Wine with no fixed
    // location, so the user picks the folder once.
    let base = std::env::var_os("LOCALAPPDATA")?;
    let songs = Path::new(&base).join("osu!").join("Songs");
    songs.is_dir().then(|| songs.to_string_lossy().into_owned())
}

#[tauri::command]
fn resolve_songs_folder(path: String) -> Result<String, String> {
    let root = PathBuf::from(path);
    if !root.is_absolute() || !root.is_dir() {
        return Err("That folder is unavailable. Choose your osu!stable folder or its Songs folder.".into());
    }
    let canonical = fs::canonicalize(&root).map_err(|e| e.to_string())?;
    if canonical.ancestors().any(|dir| dir.join("client.realm").is_file()) {
        return Err("osu!lazer storage is not supported. Choose your osu!stable Songs folder.".into());
    }
    let songs = root.join("Songs");
    if songs.is_dir() {
        return Ok(songs.to_string_lossy().into_owned());
    }
    let parent_path = root.to_string_lossy().into_owned();
    if root.file_name().is_some_and(|name| name.eq_ignore_ascii_case("Songs"))
        || !recent_mapsets(parent_path.clone(), 1)?.is_empty()
    {
        return Ok(parent_path);
    }
    Err("No Songs folder or mapset subfolders found. Choose the osu!stable installation or its Songs folder.".into())
}

/// Song folders ordered by their newest .osu, most recent first. Saving in the editor
/// rewrites the .osu, so the first entry is normally the mapset being worked on.
#[tauri::command]
fn recent_mapsets(songs: String, limit: usize) -> Result<Vec<MapsetFolder>, String> {
    let mut folders = Vec::new();
    for entry in fs::read_dir(&songs).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Ok(files) = fs::read_dir(&path) else { continue };
        let saved = files
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e.eq_ignore_ascii_case("osu")))
            .filter_map(|f| f.metadata().ok()?.modified().ok())
            .filter_map(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .max();
        if let Some(saved) = saved {
            folders.push(MapsetFolder {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                saved,
            });
        }
    }
    folders.sort_by(|a, b| b.saved.cmp(&a.saved));
    folders.truncate(limit);
    Ok(folders)
}

#[tauri::command]
fn read_mapset(dir: String) -> Result<Mapset, String> {
    let mut files = Vec::new();
    let mut osu = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        if !entry.path().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.to_lowercase().ends_with(".osu") {
            let bytes = fs::read(entry.path()).map_err(|e| format!("{name}: {e}"))?;
            // from_utf8 keeps a BOM as U+FEFF, which the parser preserves on write.
            let text = String::from_utf8(bytes).map_err(|_| format!("{name} is not UTF-8"))?;
            osu.push(TextFile { name: name.clone(), text });
        }
        files.push(name);
    }
    Ok(Mapset { files, osu })
}

const MAX_MEDIA_BYTES: u64 = 16 * 1024 * 1024;

fn is_root_filename(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(|c: char| matches!(c, '/' | '\\' | ':'))
}

#[tauri::command]
fn read_mapset_media(dir: String, name: String) -> Result<tauri::ipc::Response, String> {
    let extension = Path::new(&name)
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !is_root_filename(&name)
        || !matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "webp" | "wav" | "ogg")
    {
        return Err("Choose an image or sample file in the mapset folder.".into());
    }
    let root = fs::canonicalize(dir).map_err(|e| e.to_string())?;
    let path = fs::canonicalize(root.join(name)).map_err(|e| e.to_string())?;
    if path.parent() != Some(root.as_path()) {
        return Err("The media file points outside the mapset folder.".into());
    }
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_MEDIA_BYTES {
        return Err("Media must be a file no larger than 16 MiB.".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|e| e.to_string())?
        .take(MAX_MEDIA_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_MEDIA_BYTES {
        return Err("Media exceeds 16 MiB.".into());
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn reveal_mapset_file(dir: String, name: Option<String>) -> Result<(), String> {
    if name.as_deref().is_some_and(|name| !is_root_filename(name)) {
        return Err("Choose a file in the mapset folder.".into());
    }
    let dir = PathBuf::from(dir);
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("The mapset folder is unavailable.".into());
    }
    let canonical_dir = fs::canonicalize(&dir).map_err(|e| e.to_string())?;
    let file = name.map(|name| dir.join(name)).unwrap_or_else(|| dir.clone());
    let can_reveal = file.is_file() && fs::canonicalize(&file)
        .is_ok_and(|path| path.parent() == Some(canonical_dir.as_path()));
    use std::process::Command;

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsString;
        use std::os::windows::process::CommandExt;
        if can_reveal {
            let mut argument = OsString::from("/select,\"");
            argument.push(file.as_os_str());
            argument.push("\"");
            if Command::new("explorer.exe").raw_arg(argument).spawn().is_ok() {
                return Ok(());
            }
        }
        Command::new("explorer.exe").arg(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(target_os = "macos")]
    {
        if can_reveal && Command::new("open").arg("-R").arg(file).status().is_ok_and(|status| status.success()) {
            return Ok(());
        }
        Command::new("open").arg(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = can_reveal; // The selected-file API varies by desktop, so open the folder.
        Command::new("xdg-open").arg(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
}

/// Backs up the current files, then replaces each one by writing a temp file and renaming
/// it over the original. Renaming swaps the directory entry, so a file hardlinked into
/// osu!lazer's store is detached instead of being changed underneath lazer.
/// Returns the backup folder.
#[tauri::command]
fn write_difficulties(
    app: tauri::AppHandle,
    dir: String,
    files: Vec<TextFile>,
    stamp: String,
) -> Result<String, String> {
    let dir = PathBuf::from(dir);
    let mapset = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let backup = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("backups")
        .join(mapset)
        .join(stamp);
    fs::create_dir_all(&backup).map_err(|e| e.to_string())?;

    for file in &files {
        let name = Path::new(&file.name).file_name().ok_or("bad file name")?;
        fs::copy(dir.join(name), backup.join(name)).map_err(|e| format!("backup {}: {e}", file.name))?;
    }
    for file in &files {
        let target = dir.join(&file.name);
        let temp = dir.join(format!("{}.tmp", file.name));
        fs::write(&temp, &file.text).map_err(|e| format!("{}: {e}", file.name))?;
        fs::rename(&temp, &target).map_err(|e| format!("{}: {e}", file.name))?;
    }
    Ok(backup.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            default_songs_folder,
            resolve_songs_folder,
            recent_mapsets,
            read_mapset,
            read_mapset_media,
            reveal_mapset_file,
            write_difficulties
        ])
        .run(tauri::generate_context!())
        .expect("failed to start");
}
