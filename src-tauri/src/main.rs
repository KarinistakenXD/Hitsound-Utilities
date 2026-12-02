// File access for the UI. Kept to four commands so the webview needs no general
// filesystem permission.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::fs;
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
            recent_mapsets,
            read_mapset,
            write_difficulties
        ])
        .run(tauri::generate_context!())
        .expect("failed to start");
}
