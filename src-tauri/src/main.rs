// File access for the UI without granting general filesystem permission.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::Manager;

mod lazer;
mod mapset_online;
mod project;
mod sample_trim;
mod vorbis;

#[cfg(windows)]
mod stable_editor;

#[derive(Serialize)]
struct MapsetFolder {
    name: String,
    path: String,
    saved: u64, // ms since epoch of the newest .osu in the folder
    #[serde(skip_serializing_if = "Vec::is_empty")]
    headers: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    images: Vec<String>,
    #[serde(rename = "osuNames", skip_serializing_if = "Vec::is_empty")]
    osu_names: Vec<String>,
    /// Edit externally folders only: every file's bytes, to tell when lazer has finished copying.
    #[serde(skip_serializing_if = "Option::is_none")]
    bytes: Option<u64>,
}

#[derive(Serialize)]
struct TextFile {
    name: String,
    text: String,
}

#[derive(Deserialize)]
struct DifficultyWrite {
    name: String,
    text: String,
    expected: String,
}

#[derive(Serialize)]
struct Mapset {
    files: Vec<String>,
    osu: Vec<TextFile>,
    /// Storyboard scripts, read so sample renames can reach their Sample events too.
    osb: Vec<TextFile>,
}

#[tauri::command]
fn default_songs_folder() -> Option<String> {
    // Stable's default Windows install. Other platforms pick their Songs folder once.
    let base = std::env::var_os("LOCALAPPDATA")?;
    songs_in_install(&Path::new(&base).join("osu!")).map(|songs| songs.to_string_lossy().into_owned())
}

/// The Songs folder of an osu!stable install: the one its newest user config names with
/// BeatmapDirectory, which may be moved elsewhere, or else the install's own Songs folder.
fn songs_in_install(install: &Path) -> Option<PathBuf> {
    let mut configs: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(install).ok()?.flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            name.starts_with("osu!.") && name.ends_with(".cfg") && name != "osu!.cfg"
        })
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    configs.sort_by(|a, b| b.0.cmp(&a.0));
    let named = configs.iter().find_map(|(_, config)| {
        let text = fs::read_to_string(config).ok()?;
        let value = text.lines().find_map(|line| {
            let (key, value) = line.split_once('=')?;
            key.trim().eq_ignore_ascii_case("BeatmapDirectory").then(|| value.trim().to_owned())
        })?;
        // Stable writes Windows separators; a relative path is inside the install.
        let songs = install.join(value.replace('\\', std::path::MAIN_SEPARATOR_STR));
        songs.is_dir().then_some(songs)
    });
    named.or_else(|| Some(install.join("Songs")).filter(|songs| songs.is_dir()))
}

#[tauri::command]
fn resolve_songs_folder(path: String) -> Result<String, String> {
    let root = PathBuf::from(path);
    if !root.is_absolute() || !root.is_dir() {
        return Err("That folder is unavailable. Choose your osu!stable folder or its Songs folder.".into());
    }
    let canonical = fs::canonicalize(&root).map_err(|e| e.to_string())?;
    if canonical.ancestors().any(|dir| dir.join("client.realm").is_file()) {
        return Err("Choose an osu!stable Songs folder here. Configure the osu!lazer library in its own setting.".into());
    }
    let songs = root.join("Songs");
    if songs.is_dir() {
        return Ok(songs.to_string_lossy().into_owned());
    }
    let parent_path = root.to_string_lossy().into_owned();
    if root.file_name().is_some_and(|name| name.eq_ignore_ascii_case("Songs"))
        || fs::read_dir(&root).map_err(|error| error.to_string())?.flatten()
            .any(|entry| scan_mapset(&entry.path(), false).is_some())
    {
        return Ok(parent_path);
    }
    Err("No Songs folder or mapset subfolders found. Choose the osu!stable installation or its Songs folder.".into())
}

/// Song folders ordered by their newest .osu, most recent first.
#[tauri::command]
async fn recent_mapsets(
    songs: String,
    limit: Option<usize>,
    include_headers: Option<bool>,
) -> Result<Vec<MapsetFolder>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        scan_mapsets(&songs, limit, include_headers.unwrap_or(false))
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn active_editor_file(songs: String) -> Option<String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || stable_editor::active_filename(Path::new(&songs)))
            .await
            .ok()
            .flatten()
    }
    #[cfg(not(windows))]
    {
        let _ = songs;
        None
    }
}

fn scan_mapsets(songs: &str, limit: Option<usize>, include_headers: bool) -> Result<Vec<MapsetFolder>, String> {
    let mut folders: Vec<_> = fs::read_dir(songs).map_err(|e| e.to_string())?.flatten()
        .filter_map(|entry| scan_mapset(&entry.path(), include_headers))
        .collect();
    folders.sort_by(|a, b| b.saved.cmp(&a.saved));
    if let Some(limit) = limit {
        folders.truncate(limit);
    }
    Ok(folders)
}

#[tauri::command]
async fn mapset_headers(songs: String, names: Vec<String>) -> Result<Vec<MapsetFolder>, String> {
    if names.len() > 48 || names.iter().any(|name| !is_root_filename(name)) {
        return Err("Choose up to 48 direct Songs subfolders.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        names.iter().filter_map(|name| scan_mapset(&Path::new(&songs).join(name), true)).collect()
    }).await.map_err(|error| error.to_string())
}

/// Folders lazer's File → Edit externally made: the set's copy in the temp folder, named by its
/// 64-character hash. Lazer imports and removes one when editing is finished.
fn edit_folders_in(temp: &Path) -> Vec<MapsetFolder> {
    let Ok(entries) = fs::read_dir(temp) else { return Vec::new() };
    let mut found: Vec<_> = entries.flatten()
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.len() == 64 && name.bytes().all(|byte| byte.is_ascii_hexdigit())
                && entry.file_type().is_ok_and(|kind| kind.is_dir())
        })
        .filter_map(|entry| {
            let path = entry.path();
            scan_mapset(&path, true).map(|mapset| MapsetFolder { bytes: Some(folder_size(&path)), ..mapset })
        })
        .collect();
    found.sort_by(|a, b| b.saved.cmp(&a.saved));
    found
}

/// Every temp folder lazer's Edit externally can use. Lazer mounts in .NET's Path.GetTempPath():
/// GetTempPath2W on Windows, like std::env::temp_dir(); elsewhere TMPDIR, or /tmp/ when TMPDIR is
/// unset or empty, where Rust falls back to the per-user folder on macOS and keeps an empty TMPDIR.
/// Flatpak lazer runs with TMPDIR unset and a private /tmp, kept on the host in XDG_RUNTIME_DIR.
fn lazer_temp_dirs() -> Vec<PathBuf> {
    #[allow(unused_mut)]
    let mut dirs = vec![std::env::temp_dir()];
    #[cfg(unix)]
    dirs.push(PathBuf::from("/tmp"));
    #[cfg(target_os = "linux")]
    if let Some(runtime) = std::env::var_os("XDG_RUNTIME_DIR").filter(|dir| !dir.is_empty()) {
        dirs.push(Path::new(&runtime).join(".flatpak").join("sh.ppy.osu").join("tmp"));
    }
    dirs
}

/// Edit externally folders in each existing absolute folder, newest first. A folder reached twice,
/// such as through a link, is read once; the paths stay as given (canonical Windows paths are verbatim).
fn edit_folders_in_all(dirs: &[PathBuf]) -> Vec<MapsetFolder> {
    let mut seen = HashSet::new();
    let mut found: Vec<_> = dirs.iter()
        .filter(|dir| dir.is_absolute() && fs::canonicalize(dir).is_ok_and(|real| seen.insert(real)))
        .flat_map(|dir| edit_folders_in(dir))
        .collect();
    found.sort_by_key(|folder| std::cmp::Reverse(folder.saved));
    found
}

#[tauri::command]
async fn lazer_edit_folders() -> Vec<MapsetFolder> {
    tauri::async_runtime::spawn_blocking(|| edit_folders_in_all(&lazer_temp_dirs())).await.unwrap_or_default()
}

fn scan_mapset(dir: &Path, include_headers: bool) -> Option<MapsetFolder> {
    let mut saved = None;
    let mut headers = Vec::new();
    let mut images = Vec::new();
    let mut osu_names = Vec::new();
    for file in fs::read_dir(dir).ok()?.flatten() {
        let path = file.path();
        let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or_default();
        if !extension.eq_ignore_ascii_case("osu") {
            if include_headers && matches!(extension.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp") {
                images.push(file.file_name().to_string_lossy().into_owned());
            }
            continue;
        }
        let Ok(metadata) = file.metadata() else { continue };
        if !metadata.is_file() { continue; }
        let Ok(modified) = metadata.modified() else { continue };
        let Ok(age) = modified.duration_since(UNIX_EPOCH) else { continue };
        saved = saved.max(Some(age.as_millis() as u64));
        if cfg!(windows) {
            osu_names.push(file.file_name().to_string_lossy().into_owned());
        }
        if include_headers {
            // Keep background events while avoiding the chart body.
            if let Ok(file) = fs::File::open(path) {
                let mut bytes = Vec::new();
                if file.take(8192).read_to_end(&mut bytes).is_ok() {
                    let header = String::from_utf8_lossy(&bytes).lines()
                        .take_while(|line| !matches!(line.trim(), "[TimingPoints]" | "[HitObjects]"))
                        .collect::<Vec<_>>().join("\n");
                    headers.push(header);
                }
            }
        }
    }
    Some(MapsetFolder {
        name: dir.file_name()?.to_string_lossy().into_owned(),
        path: dir.to_string_lossy().into_owned(),
        saved: saved?,
        headers,
        images,
        osu_names,
        bytes: None,
    })
}

#[tauri::command]
fn read_mapset(dir: String) -> Result<Mapset, String> {
    let mut files = Vec::new();
    let mut osu = Vec::new();
    let mut osb = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        if !entry.path().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();
        if lower.ends_with(".osu") {
            let bytes = fs::read(entry.path()).map_err(|e| format!("{name}: {e}"))?;
            // from_utf8 keeps a BOM as U+FEFF, which the parser preserves on write.
            let text = String::from_utf8(bytes).map_err(|_| format!("{name} is not UTF-8"))?;
            osu.push(TextFile { name: name.clone(), text });
        } else if lower.ends_with(".osb") {
            // A storyboard that isn't UTF-8 is left out; the app then won't rename into it.
            if let Ok(text) = String::from_utf8(fs::read(entry.path()).map_err(|e| format!("{name}: {e}"))?) {
                osb.push(TextFile { name: name.clone(), text });
            }
        }
        files.push(name);
    }
    Ok(Mapset { files, osu, osb })
}

const MAX_MEDIA_BYTES: u64 = 16 * 1024 * 1024;

/// The bytes of every file in a folder and its subfolders, as an upload would include them.
/// Links are not followed.
fn folder_size(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else { return 0 };
    entries.flatten().map(|entry| match entry.file_type() {
        Ok(kind) if kind.is_dir() => folder_size(&entry.path()),
        Ok(kind) if kind.is_file() => entry.metadata().map(|meta| meta.len()).unwrap_or(0),
        _ => 0,
    }).sum()
}

#[tauri::command]
async fn mapset_size(dir: String) -> u64 {
    tauri::async_runtime::spawn_blocking(move || folder_size(Path::new(&dir))).await.unwrap_or(0)
}

fn is_root_filename(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && !name.contains(|c: char| matches!(c, '/' | '\\' | ':'))
}

#[tauri::command]
fn read_mapset_media(dir: String, name: String) -> Result<tauri::ipc::Response, String> {
    if !is_root_filename(&name) || !is_mapset_media(&name) {
        return Err("Choose an image or sample file in the mapset folder.".into());
    }
    let root = fs::canonicalize(dir).map_err(|e| e.to_string())?;
    let path = fs::canonicalize(root.join(name)).map_err(|e| e.to_string())?;
    if path.parent() != Some(root.as_path()) {
        return Err("The media file points outside the mapset folder.".into());
    }
    Ok(tauri::ipc::Response::new(read_mapset_bytes(&path)?))
}

fn is_mapset_media(name: &str) -> bool {
    let extension = Path::new(name).extension().and_then(|value| value.to_str()).unwrap_or_default();
    matches!(extension.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "wav" | "ogg" | "mp3")
}

fn read_mapset_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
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
    Ok(bytes)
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

/// Replaces each file by writing a temp file and renaming it over the original. Renaming
/// swaps the directory entry, so a file hardlinked into osu!lazer's store is detached
/// instead of being changed underneath lazer. Mappers keep their own backups.
#[tauri::command]
fn write_difficulties(dir: String, files: Vec<DifficultyWrite>, stamp: String) -> Result<(), String> {
    let dir = PathBuf::from(dir);
    if !dir.is_absolute() || !dir.is_dir() {
        return Err("The mapset folder is unavailable.".into());
    }
    if stamp.is_empty() || !stamp.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err("Invalid write timestamp.".into());
    }
    let mut targets = HashSet::new();
    for file in &files {
        if !is_root_filename(&file.name)
            || !Path::new(&file.name).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("osu") || ext.eq_ignore_ascii_case("osb"))
        {
            return Err("Only .osu and .osb files in the mapset folder can be rewritten.".into());
        }
        let target = dir.join(&file.name);
        check_original(&target, file)?;
        let canonical = fs::canonicalize(&target).map_err(|error| error.to_string())?;
        if !targets.insert(canonical) {
            return Err(format!("Duplicate copy target: {}", file.name));
        }
    }

    for (applied, file) in files.iter().enumerate() {
        let target = dir.join(&file.name);
        if let Err(error) = replace_difficulty(&target, file, &stamp) {
            return Err(format!("{error} Updated {applied} of {} difficulties.", files.len()));
        }
    }
    Ok(())
}

fn check_original(target: &Path, file: &DifficultyWrite) -> Result<(), String> {
    if !fs::symlink_metadata(target).is_ok_and(|metadata| metadata.is_file()) {
        return Err(format!("{} is no longer a regular file in the mapset folder.", file.name));
    }
    let current = fs::read(target).map_err(|error| format!("{}: {error}", file.name))?;
    if current.as_slice() != file.expected.as_bytes() {
        return Err(format!("{} changed after the preview. Reload the mapset and review the copy again.", file.name));
    }
    Ok(())
}

fn replace_difficulty(target: &Path, file: &DifficultyWrite, stamp: &str) -> Result<(), String> {
    let temp = target.with_file_name(format!(".hitsound-{stamp}.tmp"));
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .map_err(|error| format!("{}: {error}", file.name))?;
    let saved = output.write_all(file.text.as_bytes()).map_err(|error| format!("{}: {error}", file.name));
    drop(output);
    let result = saved
        .and_then(|()| check_original(target, file))
        .and_then(|()| fs::rename(&temp, target).map_err(|error| format!("{}: {error}", file.name)));
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(lazer::Inspection::default())
        .manage(lazer::Catalog::default())
        .setup(|_app| {
            #[cfg(windows)]
            if let Some(window) = _app.get_webview_window("main") {
                window.set_decorations(false)?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            default_songs_folder,
            resolve_songs_folder,
            recent_mapsets,
            mapset_headers,
            mapset_online::online_mapset_status,
            project::latest_release,
            project::install_update,
            project::open_project_link,
            project::open_mapper_profile,
            active_editor_file,
            lazer::resolve_lazer_library,
            lazer::list_lazer_mapsets,
            lazer::open_lazer_mapset,
            lazer::read_lazer_cover,
            lazer::read_lazer_media,
            read_mapset,
            mapset_size,
            lazer_edit_folders,
            read_mapset_media,
            sample_trim::write_trimmed_sample,
            sample_trim::write_converted_sample,
            sample_trim::remove_replaced_sample,
            sample_trim::delete_unused_sample,
            vorbis::decode_vorbis,
            vorbis::encode_vorbis,
            vorbis::trim_vorbis,
            reveal_mapset_file,
            write_difficulties
        ])
        .run(tauri::generate_context!())
        .expect("failed to start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_songs_folder_named_in_stable_config() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().to_path_buf();
        fs::create_dir_all(dir.join("Songs")).unwrap();
        let moved = dir.join("Elsewhere").join("My Songs");
        fs::create_dir_all(&moved).unwrap();
        fs::write(dir.join("osu!.mapper.cfg"), format!("VolumeMusic = 80\r\nBeatmapDirectory = {}\r\n", moved.display())).unwrap();
        assert_eq!(songs_in_install(&dir), Some(moved));

        fs::write(dir.join("osu!.mapper.cfg"), "BeatmapDirectory = Elsewhere\\My Songs\r\n").unwrap();
        assert_eq!(songs_in_install(&dir).map(|path| path.canonicalize().unwrap()),
            Some(dir.join("Elsewhere").join("My Songs").canonicalize().unwrap()));
    }

    fn write_edit_folder(temp: &Path, hash: &str) {
        fs::create_dir(temp.join(hash)).unwrap();
        fs::write(temp.join(hash).join("map.osu"), "osu file format v14\n").unwrap();
    }

    #[test]
    fn finds_edit_folders_in_every_lazer_temp_folder_once() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        write_edit_folder(first.path(), &"a".repeat(64));
        write_edit_folder(second.path(), &"b".repeat(64));
        let dirs = [
            first.path().to_path_buf(),
            second.path().to_path_buf(),
            first.path().join("."),               // the same folder again
            PathBuf::from(""),                    // an empty TMPDIR: relative, so skipped
            first.path().join("missing"),
        ];
        let found = edit_folders_in_all(&dirs);
        let names: Vec<_> = found.iter().map(|mapset| mapset.name.as_str()).collect();
        assert_eq!(names.len(), 2);
        assert!(names.contains(&"a".repeat(64).as_str()) && names.contains(&"b".repeat(64).as_str()));
        // Paths keep the folder as given, not a canonical (verbatim on Windows) form.
        assert!(found.iter().all(|mapset| !mapset.path.starts_with(r"\\?\")));
        assert!(found.iter().any(|mapset| Path::new(&mapset.path).starts_with(first.path())));
    }

    #[cfg(unix)]
    #[test]
    fn reads_a_linked_temp_folder_once() {
        let real = tempfile::tempdir().unwrap();
        let links = tempfile::tempdir().unwrap();
        write_edit_folder(real.path(), &"c".repeat(64));
        let link = links.path().join("tmp");
        std::os::unix::fs::symlink(real.path(), &link).unwrap();
        assert_eq!(edit_folders_in_all(&[real.path().to_path_buf(), link]).len(), 1);
    }

    #[test]
    fn looks_where_dotnet_puts_lazer_temp_files() {
        let dirs = lazer_temp_dirs();
        assert_eq!(dirs[0], std::env::temp_dir());
        #[cfg(unix)]
        assert!(dirs.contains(&PathBuf::from("/tmp")));
        #[cfg(target_os = "linux")]
        if let Some(runtime) = std::env::var_os("XDG_RUNTIME_DIR").filter(|dir| !dir.is_empty()) {
            assert!(dirs.contains(&Path::new(&runtime).join(".flatpak/sh.ppy.osu/tmp")));
        }
        #[cfg(windows)]
        assert_eq!(dirs.len(), 1);
    }

    #[test]
    fn finds_lazer_edit_folders_by_their_hash_names() {
        let root = tempfile::tempdir().unwrap();
        let hash = "a".repeat(64);
        fs::create_dir(root.path().join(&hash)).unwrap();
        fs::write(root.path().join(&hash).join("map.osu"), "osu file format v14
").unwrap();
        // Not a hash, or a hash folder without a difficulty: ignored.
        fs::create_dir(root.path().join("osu!")).unwrap();
        fs::write(root.path().join("osu!").join("map.osu"), "").unwrap();
        fs::create_dir(root.path().join("b".repeat(64))).unwrap();
        fs::create_dir(root.path().join("g".repeat(64))).unwrap();
        fs::write(root.path().join("g".repeat(64)).join("map.osu"), "").unwrap();

        let found = edit_folders_in(root.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, hash);
        assert_eq!(found[0].bytes, Some("osu file format v14\n".len() as u64));
    }

    #[test]
    fn measures_every_file_in_the_mapset_folder() {
        let root = tempfile::tempdir().unwrap();
        fs::write(root.path().join("song.mp3"), [0u8; 100]).unwrap();
        fs::create_dir(root.path().join("sb")).unwrap();
        fs::write(root.path().join("sb").join("bg.png"), [0u8; 40]).unwrap();
        assert_eq!(folder_size(root.path()), 140);
    }

    #[test]
    fn falls_back_to_the_install_songs_folder() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().to_path_buf();
        assert_eq!(songs_in_install(&dir), None);
        fs::create_dir_all(dir.join("Songs")).unwrap();
        assert_eq!(songs_in_install(&dir), Some(dir.join("Songs")));
        // A config naming a folder that no longer exists doesn't win.
        fs::write(dir.join("osu!.mapper.cfg"), "BeatmapDirectory = D:\\gone\r\n").unwrap();
        assert_eq!(songs_in_install(&dir), Some(dir.join("Songs")));
    }

    #[test]
    fn replaces_the_difficulty_in_place_without_leaving_other_files() {
        let mapset = tempfile::tempdir().unwrap();
        fs::write(mapset.path().join("hard.osu"), "old").unwrap();
        let write = DifficultyWrite { name: "hard.osu".into(), text: "new".into(), expected: "old".into() };

        write_difficulties(mapset.path().to_string_lossy().into_owned(), vec![write], "2026-12-06T00-00-00-000Z".into()).unwrap();

        assert_eq!(fs::read_to_string(mapset.path().join("hard.osu")).unwrap(), "new");
        let names: Vec<_> = fs::read_dir(mapset.path()).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        assert_eq!(names, ["hard.osu"]);
    }
}
