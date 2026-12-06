use super::{is_mapset_media, read_mapset_bytes, Mapset, TextFile};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub(super) struct Inspection(Mutex<LazerMedia>);

#[derive(Default)]
pub(super) struct Catalog(Mutex<LazerMedia>);

#[derive(Default)]
struct LazerMedia {
    session: u32,
    store: PathBuf,
    files: BTreeMap<String, String>,
}

struct LoadedMapset {
    id: String,
    store: PathBuf,
    files: BTreeMap<String, String>,
    data: Mapset,
    reference: Option<String>,
}

#[derive(Serialize)]
pub(super) struct LazerMapset {
    id: String,
    session: u32,
    reference: Option<String>,
    #[serde(flatten)]
    data: Mapset,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: String,
    reference_hash: Option<String>,
    difficulty_hashes: BTreeSet<String>,
    files: Vec<NamedBlob>,
}

#[derive(Deserialize)]
struct NamedBlob {
    name: String,
    hash: String,
}

#[derive(Serialize)]
pub(super) struct LazerCatalog {
    session: u32,
    mapsets: Vec<CatalogMapset>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct CatalogMapset {
    id: String,
    title: String,
    artist: String,
    mapper: Option<String>,
    saved: i64,
    modes: Vec<u8>,
    search: String,
    cover_hash: Option<String>,
}

#[tauri::command]
pub(super) async fn resolve_lazer_library(app: AppHandle, folder: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        find_library(&app, folder).map(|path| path.to_string_lossy().into_owned())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub(super) async fn list_lazer_mapsets(
    app: AppHandle,
    catalog: State<'_, Catalog>,
    folder: String,
) -> Result<LazerCatalog, String> {
    let session = set_media(&catalog.0, PathBuf::new(), BTreeMap::new())?;
    let (store, mapsets) = tauri::async_runtime::spawn_blocking(move || {
        let root = find_library(&app, Some(folder))?;
        let mapsets: Vec<CatalogMapset> = read_catalog(&root, &["list"])?;
        let store = root.join("files").canonicalize().map_err(|error| error.to_string())?;
        Ok::<_, String>((store, mapsets))
    })
    .await
    .map_err(|error| error.to_string())??;
    let covers = mapsets.iter().filter_map(|row| {
        row.cover_hash.as_ref().map(|hash| (row.id.clone(), hash.clone()))
    }).collect();
    let mut current = catalog.0.lock().map_err(|error| error.to_string())?;
    if current.session != session {
        return Err("A newer lazer catalog request replaced this one.".into());
    }
    current.store = store;
    current.files = covers;
    Ok(LazerCatalog { session, mapsets })
}

#[tauri::command]
pub(super) async fn open_lazer_mapset(
    app: AppHandle,
    inspection: State<'_, Inspection>,
    folder: Option<String>,
    beatmap_id: Option<i32>,
    set_id: Option<i32>,
    local_id: Option<String>,
) -> Result<LazerMapset, String> {
    let args = match (local_id, beatmap_id, set_id) {
        (Some(id), None, None) => ["local".to_owned(), id],
        (None, Some(beatmap_id), Some(set_id)) if beatmap_id > 0 && set_id > 0 => {
            [beatmap_id.to_string(), set_id.to_string()]
        }
        _ => return Err("Select a local lazer mapset or a submitted difficulty.".into()),
    };
    let LoadedMapset { id, store, files, data, reference } = tauri::async_runtime::spawn_blocking(move || {
        let root = find_library(&app, folder)?;
        let manifest = read_catalog(&root, &args)?;
        load_mapset(&root, manifest)
    })
    .await
    .map_err(|error| error.to_string())??;

    let session = set_media(&inspection.0, store, files)?;
    Ok(LazerMapset { id, session, reference, data })
}

fn set_media(media: &Mutex<LazerMedia>, store: PathBuf, files: BTreeMap<String, String>) -> Result<u32, String> {
    let mut current = media.lock().map_err(|error| error.to_string())?;
    let session = current.session.wrapping_add(1);
    *current = LazerMedia { session, store, files };
    Ok(session)
}

#[tauri::command]
pub(super) async fn read_lazer_cover(
    catalog: State<'_, Catalog>,
    session: u32,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    read_lazer_blob(&catalog.0, session, &id).await
}

#[tauri::command]
pub(super) async fn read_lazer_media(
    inspection: State<'_, Inspection>,
    session: u32,
    name: String,
) -> Result<tauri::ipc::Response, String> {
    if !is_mapset_media(&name) {
        return Err("Choose an image or sample from the inspected mapset.".into());
    }
    read_lazer_blob(&inspection.0, session, &name).await
}

async fn read_lazer_blob(media: &Mutex<LazerMedia>, session: u32, name: &str) -> Result<tauri::ipc::Response, String> {
    let (store, hash) = {
        let current = media.lock().map_err(|error| error.to_string())?;
        let hash = current.files.get(name).filter(|_| current.session == session)
            .ok_or("This file is no longer part of the loaded lazer data.")?;
        (current.store.clone(), hash.clone())
    };
    tauri::async_runtime::spawn_blocking(move || {
        let path = blob_path(&store, &hash).ok_or("The media file is missing from lazer’s file storage.")?;
        Ok(tauri::ipc::Response::new(read_mapset_bytes(&path)?))
    })
    .await
    .map_err(|error| error.to_string())?
}

fn library(path: PathBuf) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    let root = path.canonicalize().ok()?;
    (root.join("client.realm").is_file() && root.join("files").is_dir()).then_some(root)
}

fn find_library(app: &AppHandle, folder: Option<String>) -> Result<PathBuf, String> {
    if let Some(folder) = folder {
        return library(PathBuf::from(folder))
            .ok_or_else(|| "Choose the osu!lazer data folder containing client.realm and files in Settings.".into());
    }

    let mut defaults = Vec::new();
    if let Ok(data) = app.path().data_dir() {
        defaults.push(data.join("osu"));
    }
    #[cfg(target_os = "linux")]
    if let Ok(home) = app.path().home_dir() {
        defaults.push(home.join(".var/app/sh.ppy.osu/data/osu"));
    }
    let mut libraries = defaults.into_iter().filter_map(|path| {
        let moved = fs::read_to_string(path.join("storage.ini")).ok().and_then(|config| {
            config.lines().filter_map(|line| line.split_once('=')).find_map(|(key, value)| {
                let value = value.trim();
                (key.trim().trim_start_matches('\u{feff}') == "FullPath" && !value.is_empty())
                    .then(|| PathBuf::from(value))
            })
        });
        library(moved.unwrap_or(path))
    }).collect::<BTreeSet<_>>();
    if libraries.len() > 1 {
        return Err("Several osu!lazer libraries were found. Choose the one you use in Settings.".into());
    }
    libraries.pop_first().ok_or_else(|| "Choose your osu!lazer data folder in Settings.".into())
}

fn read_catalog<T: DeserializeOwned>(root: &Path, args: &[impl AsRef<std::ffi::OsStr>]) -> Result<T, String> {
    let reader = std::env::current_exe().map_err(|error| error.to_string())?
        .with_file_name(format!("lazer-reader{}", std::env::consts::EXE_SUFFIX));
    if !reader.is_file() {
        return Err("This build does not include the osu!lazer library reader.".into());
    }
    let temp = tempfile::tempdir().map_err(|error| error.to_string())?;
    let snapshot = temp.path().join("client.realm");
    copy_catalog(&root.join("client.realm"), &snapshot)?;
    let mut command = Command::new(reader);
    command.arg(&snapshot).args(args).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(windows_sys::Win32::System::Threading::CREATE_NO_WINDOW);
    }
    let output = command.output().map_err(|error| format!("Could not launch the lazer library reader. {error}"))?;
    if !output.status.success() {
        let error = String::from_utf8_lossy(&output.stderr);
        return Err(if error.trim().is_empty() {
            "Could not read the osu!lazer catalog.".into()
        } else {
            error.trim().to_owned()
        });
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "The lazer reader returned invalid data.".into())
}

fn copy_catalog(source: &Path, snapshot: &Path) -> Result<(), String> {
    for _ in 0..2 {
        let mut input = fs::File::open(source).map_err(|error| error.to_string())?;
        let before = input.metadata().map_err(|error| error.to_string())?;
        let mut copy = fs::File::create(snapshot).map_err(|error| error.to_string())?;
        let copied = io::copy(&mut input, &mut copy).map_err(|error| error.to_string())?;
        let after = fs::metadata(source).map_err(|error| error.to_string())?;
        if copied == before.len() && copied == after.len() && before.modified().ok() == after.modified().ok() {
            return Ok(());
        }
    }
    Err("The osu!lazer catalog changed while it was being read. Try opening the mapset again.".into())
}

fn blob_path(store: &Path, hash: &str) -> Option<PathBuf> {
    if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    let path = store.join(&hash[..1]).join(&hash[..2]).join(hash).canonicalize().ok()?;
    (path.starts_with(store) && path.is_file()).then_some(path)
}

fn logical_filename(name: &str) -> Option<String> {
    let name = name.replace('\\', "/");
    (!name.contains(['\0', ':']) && name.split('/').all(|part| !matches!(part, "" | "." | "..")))
        .then_some(name)
}

fn load_mapset(root: &Path, manifest: Manifest) -> Result<LoadedMapset, String> {
    let store = root.join("files").canonicalize().map_err(|error| error.to_string())?;
    let mut files = BTreeMap::new();
    let mut osu = Vec::new();
    let mut reference = None;
    let mut remaining = manifest.difficulty_hashes;
    for file in manifest.files {
        let Some(name) = logical_filename(&file.name) else { continue };
        let Some(path) = blob_path(&store, &file.hash) else { continue };
        if files.insert(name.clone(), file.hash.clone()).is_some() {
            return Err("The lazer mapset contains duplicate filenames.".into());
        }
        if name.to_ascii_lowercase().ends_with(".osu") && remaining.remove(&file.hash) {
            let text = String::from_utf8(read_mapset_bytes(&path)?).map_err(|_| format!("{name} is not UTF-8"))?;
            if manifest.reference_hash.as_deref() == Some(file.hash.as_str()) {
                reference = Some(name.clone());
            }
            osu.push(TextFile { name, text });
        }
    }
    if manifest.reference_hash.is_some() && reference.is_none() {
        return Err("The selected difficulty is missing from lazer’s file storage.".into());
    }
    if !remaining.is_empty() {
        return Err("A difficulty is missing from lazer’s file storage.".into());
    }
    // lazer mapsets are read-only here, so their storyboards are not needed for renames.
    let data = Mapset { files: files.keys().cloned().collect(), osu, osb: Vec::new() };
    Ok(LoadedMapset { id: manifest.id, store, files, data, reference })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_blob(root: &Path, hash: &str, bytes: &[u8]) {
        let directory = root.join("files").join(&hash[..1]).join(&hash[..2]);
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join(hash), bytes).unwrap();
    }

    #[test]
    fn loads_the_reference_chart_and_keeps_only_available_safe_filenames() {
        let library = tempfile::tempdir().unwrap();
        let chart = "a".repeat(64);
        let sample = "b".repeat(64);
        let older_chart = "d".repeat(64);
        write_blob(library.path(), &chart, b"osu file format v14");
        write_blob(library.path(), &sample, b"sample");
        write_blob(library.path(), &older_chart, b"previous version");
        let manifest = Manifest {
            id: "test-mapset".into(),
            reference_hash: Some(chart.clone()),
            difficulty_hashes: BTreeSet::from([chart.clone()]),
            files: [
                ("明るい [Hard].osu", chart),
                ("samples\\clap.wav", sample.clone()),
                ("../outside.wav", sample),
                ("missing.wav", "c".repeat(64)),
                ("old.osu", older_chart),
            ].into_iter().map(|(name, hash)| NamedBlob { name: name.into(), hash }).collect(),
        };
        let loaded = load_mapset(library.path(), manifest).unwrap();
        assert_eq!(loaded.reference.as_deref(), Some("明るい [Hard].osu"));
        assert_eq!(loaded.data.osu.len(), 1);
        assert_eq!(loaded.data.osu[0].name, "明るい [Hard].osu");
        assert_eq!(loaded.data.osu[0].text, "osu file format v14");
        assert_eq!(loaded.data.files, ["old.osu", "samples/clap.wav", "明るい [Hard].osu"]);
    }

    #[test]
    fn loads_a_local_mapset_without_a_live_reference() {
        let library = tempfile::tempdir().unwrap();
        let chart = "a".repeat(64);
        write_blob(library.path(), &chart, b"osu file format v14");
        let manifest = Manifest {
            id: "local-set".into(),
            reference_hash: None,
            difficulty_hashes: BTreeSet::from([chart.clone()]),
            files: vec![NamedBlob { name: "Draft.osu".into(), hash: chart }],
        };

        let loaded = load_mapset(library.path(), manifest).unwrap();
        assert_eq!(loaded.id, "local-set");
        assert_eq!(loaded.reference, None);
        assert_eq!(loaded.data.osu[0].name, "Draft.osu");
    }

    #[test]
    fn rejects_a_mapset_whose_reference_chart_is_missing() {
        let library = tempfile::tempdir().unwrap();
        fs::create_dir(library.path().join("files")).unwrap();
        let chart = "a".repeat(64);
        let manifest = Manifest {
            id: "test-mapset".into(),
            reference_hash: Some(chart.clone()),
            difficulty_hashes: BTreeSet::from([chart.clone()]),
            files: vec![NamedBlob { name: "Hard.osu".into(), hash: chart }],
        };
        assert_eq!(load_mapset(library.path(), manifest).err().unwrap(),
            "The selected difficulty is missing from lazer’s file storage.");
    }
}
