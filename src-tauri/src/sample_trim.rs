use super::{is_root_filename, read_mapset_bytes, MAX_MEDIA_BYTES};
use percent_encoding::percent_decode_str;
use serde::Deserialize;
use std::borrow::Cow;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use tauri::ipc::{InvokeBody, Request};

#[tauri::command]
pub(super) fn write_trimmed_sample(request: Request<'_>) -> Result<(), String> {
    let header = |key| request.headers().get(key).and_then(|value| value.to_str().ok())
        .ok_or("The sample request is missing file information.");
    let dir = percent_decode_str(header("x-hsu-dir")?).decode_utf8().map_err(|error| error.to_string())?;
    let name = percent_decode_str(header("x-hsu-file")?).decode_utf8().map_err(|error| error.to_string())?;
    let original_length = header("x-hsu-original-length")?.parse::<usize>().map_err(|error| error.to_string())?;
    let bytes = sample_request_bytes(&request, 2 * MAX_MEDIA_BYTES)?;
    if original_length == 0 || original_length >= bytes.len() {
        return Err("The trimmed sample data is incomplete.".into());
    }
    let (original, trimmed) = bytes.split_at(original_length);
    save_sample_trim(Path::new(dir.as_ref()), &name, original, trimmed)
}

pub(super) fn sample_request_bytes<'a>(request: &'a Request<'_>, limit: u64) -> Result<Cow<'a, [u8]>, String> {
    match request.body() {
        InvokeBody::Raw(bytes) if bytes.len() as u64 <= limit => Ok(Cow::Borrowed(bytes)),
        InvokeBody::Json(value) if value.as_array().is_some_and(|array| array.len() as u64 <= limit) => {
            Vec::<u8>::deserialize(value).map(Cow::Owned).map_err(|error| error.to_string())
        }
        _ => Err("The sample data is invalid or too large.".into()),
    }
}

fn save_sample_trim(dir: &Path, name: &str, original: &[u8], trimmed: &[u8]) -> Result<(), String> {
    if !dir.is_absolute() || !is_root_filename(name) {
        return Err("Choose a sample in an editable mapset folder.".into());
    }
    if !is_sample_of(name, original) || !is_sample_of(name, trimmed) {
        return Err("The repair must keep the sample's WAV or Ogg format.".into());
    }

    let root = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    let target = root.join(name);
    let check_original = || check_unchanged(&root, &target, original);
    let permissions = check_original()?;
    check_song_files(&root, name, &target)?;

    let mut output = tempfile::Builder::new().prefix(".hitsound-").suffix(".tmp").tempfile_in(&root)
        .map_err(|error| error.to_string())?;
    output.write_all(trimmed)
        .and_then(|()| output.as_file().set_permissions(permissions))
        .and_then(|()| output.as_file().sync_all()).map_err(|error| error.to_string())?;
    check_original()?;
    // Replacing the directory entry detaches a hardlink to an exported lazer sample.
    output.persist(&target).map(|_| ()).map_err(|error| format!("Could not replace {name}. {error}"))
}

/// Whether `bytes` are a WAV or Ogg file matching `name`'s extension and within the size limit.
fn is_sample_of(name: &str, bytes: &[u8]) -> bool {
    let extension = Path::new(name).extension().and_then(|ext| ext.to_str()).unwrap_or_default();
    bytes.len() as u64 <= MAX_MEDIA_BYTES
        && if extension.eq_ignore_ascii_case("wav") {
            bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE")
        } else {
            extension.eq_ignore_ascii_case("ogg") && bytes.starts_with(b"OggS")
        }
}

/// Checks the sample is still a regular file directly in the mapset folder with the bytes the
/// app read, and returns its permissions.
fn check_unchanged(root: &Path, target: &Path, original: &[u8]) -> Result<fs::Permissions, String> {
    let metadata = fs::symlink_metadata(target).map_err(|error| error.to_string())?;
    if !metadata.is_file() || fs::canonicalize(target).map_err(|error| error.to_string())?.parent() != Some(root) {
        return Err("The sample is no longer a regular file in the mapset folder.".into());
    }
    if read_mapset_bytes(target)? != original {
        return Err("The sample changed. Reload the mapset and try again.".into());
    }
    Ok(metadata.permissions())
}

fn header_text<'a>(request: &'a Request<'_>, key: &str) -> Result<Cow<'a, str>, String> {
    let value = request.headers().get(key).and_then(|value| value.to_str().ok())
        .ok_or("The sample request is missing file information.")?;
    percent_decode_str(value).decode_utf8().map_err(|error| error.to_string())
}

/// Splits a request body of the original sample followed by its new bytes.
fn split_request<'a>(request: &'a Request<'_>) -> Result<(Cow<'a, [u8]>, usize), String> {
    let original_length = header_text(request, "x-hsu-original-length")?.parse::<usize>().map_err(|error| error.to_string())?;
    let bytes = sample_request_bytes(request, 2 * MAX_MEDIA_BYTES)?;
    if original_length == 0 || original_length > bytes.len() {
        return Err("The sample data is incomplete.".into());
    }
    Ok((bytes, original_length))
}

/// Writes a sample converted to another format under its new name, beside the original. The
/// original stays until the difficulties point at the new file; see `remove_replaced_sample`.
#[tauri::command]
pub(super) fn write_converted_sample(request: Request<'_>) -> Result<(), String> {
    let dir = header_text(&request, "x-hsu-dir")?;
    let name = header_text(&request, "x-hsu-file")?;
    let output = header_text(&request, "x-hsu-output")?;
    let (bytes, split) = split_request(&request)?;
    let (original, converted) = bytes.split_at(split);
    save_converted_sample(Path::new(dir.as_ref()), &name, &output, original, converted)
}

fn save_converted_sample(dir: &Path, name: &str, output: &str, original: &[u8], converted: &[u8]) -> Result<(), String> {
    if !dir.is_absolute() || !is_root_filename(name) || !is_root_filename(output) || name.eq_ignore_ascii_case(output) {
        return Err("Choose a sample in an editable mapset folder.".into());
    }
    if !is_sample_of(output, converted) {
        return Err(format!("The converted data isn't a valid file for {output}."));
    }
    let root = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    let target = root.join(name);
    let permissions = check_unchanged(&root, &target, original)?;
    check_song_files(&root, name, &target)?;
    let destination = root.join(output);
    if fs::symlink_metadata(&destination).is_ok() {
        return Err(format!("{output} already exists, so it was left alone."));
    }
    let mut file = tempfile::Builder::new().prefix(".hitsound-").suffix(".tmp").tempfile_in(&root)
        .map_err(|error| error.to_string())?;
    file.write_all(converted)
        .and_then(|()| file.as_file().set_permissions(permissions))
        .and_then(|()| file.as_file().sync_all()).map_err(|error| error.to_string())?;
    // Never replaces a file that appeared meanwhile.
    file.persist_noclobber(&destination).map(|_| ())
        .map_err(|error| format!("Could not write {output}. {error}"))
}

/// Deletes a sample after its converted replacement is in place and the difficulties use it.
#[tauri::command]
pub(super) fn remove_replaced_sample(request: Request<'_>) -> Result<(), String> {
    let dir = header_text(&request, "x-hsu-dir")?;
    let name = header_text(&request, "x-hsu-file")?;
    let replacement = header_text(&request, "x-hsu-replacement")?;
    let original = sample_request_bytes(&request, MAX_MEDIA_BYTES)?;
    remove_sample_file(Path::new(dir.as_ref()), &name, &replacement, &original)
}

fn remove_sample_file(dir: &Path, name: &str, replacement: &str, original: &[u8]) -> Result<(), String> {
    if !dir.is_absolute() || !is_root_filename(name) || !is_root_filename(replacement) || name.eq_ignore_ascii_case(replacement) {
        return Err("Choose a sample in an editable mapset folder.".into());
    }
    let root = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    if !fs::symlink_metadata(root.join(replacement)).is_ok_and(|metadata| metadata.is_file()) {
        return Err(format!("{name} was kept because its replacement {replacement} is missing."));
    }
    let target = root.join(name);
    check_unchanged(&root, &target, original)?;
    check_song_files(&root, name, &target)?;
    fs::remove_file(&target).map_err(|error| format!("Could not remove {name}. {error}"))
}

/// Deletes a sample nothing uses, once the app has checked no difficulty or storyboard names it.
#[tauri::command]
pub(super) fn delete_unused_sample(request: Request<'_>) -> Result<(), String> {
    let dir = header_text(&request, "x-hsu-dir")?;
    let name = header_text(&request, "x-hsu-file")?;
    let original = sample_request_bytes(&request, MAX_MEDIA_BYTES)?;
    delete_sample_file(Path::new(dir.as_ref()), &name, &original)
}

fn delete_sample_file(dir: &Path, name: &str, original: &[u8]) -> Result<(), String> {
    let extension = Path::new(name).extension().and_then(|ext| ext.to_str()).unwrap_or_default().to_ascii_lowercase();
    if !dir.is_absolute() || !is_root_filename(name) || !matches!(extension.as_str(), "wav" | "ogg" | "mp3") {
        return Err("Choose a sample in an editable mapset folder.".into());
    }
    let root = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    let target = root.join(name);
    check_unchanged(&root, &target, original)?;
    check_song_files(&root, name, &target)?;
    fs::remove_file(&target).map_err(|error| format!("Could not delete {name}. {error}"))
}

fn check_song_files(root: &Path, name: &str, target: &Path) -> Result<(), String> {
    let mut has_difficulty = false;
    let name = name.to_lowercase();
    for entry in fs::read_dir(root).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("osu")) || !path.is_file() { continue; }
        has_difficulty = true;
        let difficulty = fs::File::open(path).map_err(|error| error.to_string())?;
        let mut general = false;
        for line in BufReader::new(difficulty).lines() {
            let line = line.map_err(|error| error.to_string())?;
            let line = line.trim().trim_start_matches('\u{feff}');
            if line.starts_with('[') {
                if general || line == "[HitObjects]" { break; }
                general = line.eq_ignore_ascii_case("[General]");
            }
            if !general { continue; }
            if let Some((_, value)) = line.split_once(':').filter(|(key, _)| key.trim().eq_ignore_ascii_case("AudioFilename")) {
                let song = value.trim().trim_matches('"').replace('\\', "/");
                if song.trim_start_matches("./").to_lowercase() == name
                    || fs::canonicalize(root.join(song)).is_ok_and(|path| path == target) {
                    return Err("The mapset's song file cannot be trimmed as a hitsound.".into());
                }
            }
        }
    }
    if !has_difficulty { return Err("The folder has no .osu difficulties.".into()); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    const ORIGINAL: &[u8] = b"RIFF....WAVEoriginal";
    const TRIMMED: &[u8] = b"RIFF....WAVEtrim";

    fn mapset(root: &Path) -> PathBuf {
        let mapset = root.join("Mapset");
        fs::create_dir(&mapset).unwrap();
        fs::write(mapset.join("Hard.osu"), "osu file format v14\n\n[General]\nAudioFilename: ./Song.WAV\n").unwrap();
        mapset
    }

    #[test]
    fn replaces_only_the_mapset_entry_and_detaches_a_hardlink() {
        let root = tempfile::tempdir().unwrap();
        let mapset = mapset(root.path());
        let original = root.path().join("stored.wav");
        fs::write(&original, ORIGINAL).unwrap();
        fs::hard_link(&original, mapset.join("clap.wav")).unwrap();

        save_sample_trim(&mapset, "clap.wav", ORIGINAL, TRIMMED).unwrap();
        assert_eq!(fs::read(mapset.join("clap.wav")).unwrap(), TRIMMED);
        assert_eq!(fs::read(original).unwrap(), ORIGINAL);
        assert_eq!(fs::read_dir(&mapset).unwrap().count(), 2);
    }

    const OGG: &[u8] = b"OggS converted";

    #[test]
    fn writes_a_converted_sample_beside_the_original_without_overwriting() {
        let root = tempfile::tempdir().unwrap();
        let mapset = mapset(root.path());
        fs::write(mapset.join("clap.wav"), ORIGINAL).unwrap();

        save_converted_sample(&mapset, "clap.wav", "clap.ogg", ORIGINAL, OGG).unwrap();
        assert_eq!(fs::read(mapset.join("clap.ogg")).unwrap(), OGG);
        assert_eq!(fs::read(mapset.join("clap.wav")).unwrap(), ORIGINAL);

        // An existing output is never replaced, and the bytes must match the new extension.
        assert!(save_converted_sample(&mapset, "clap.wav", "clap.ogg", ORIGINAL, OGG).unwrap_err().contains("already"));
        assert!(save_converted_sample(&mapset, "clap.wav", "other.ogg", ORIGINAL, TRIMMED).is_err());
        assert!(save_converted_sample(&mapset, "clap.wav", "../escape.ogg", ORIGINAL, OGG).is_err());
        assert!(save_converted_sample(&mapset, "clap.wav", "x.ogg", TRIMMED, OGG).unwrap_err().contains("changed"));
        assert!(!mapset.join("x.ogg").exists());
    }

    #[test]
    fn removes_a_replaced_sample_only_when_its_replacement_exists_and_it_is_unchanged() {
        let root = tempfile::tempdir().unwrap();
        let mapset = mapset(root.path());
        fs::write(mapset.join("clap.wav"), ORIGINAL).unwrap();

        assert!(remove_sample_file(&mapset, "clap.wav", "clap.ogg", ORIGINAL).unwrap_err().contains("replacement"));
        fs::write(mapset.join("clap.ogg"), OGG).unwrap();
        assert!(remove_sample_file(&mapset, "clap.wav", "clap.ogg", TRIMMED).unwrap_err().contains("changed"));
        assert!(remove_sample_file(&mapset, "clap.wav", "clap.wav", ORIGINAL).is_err());
        assert!(mapset.join("clap.wav").exists());

        remove_sample_file(&mapset, "clap.wav", "clap.ogg", ORIGINAL).unwrap();
        assert!(!mapset.join("clap.wav").exists());
        assert!(mapset.join("clap.ogg").exists());
    }

    #[test]
    fn deletes_an_unused_sample_only_while_it_is_unchanged_and_not_the_song() {
        let root = tempfile::tempdir().unwrap();
        let mapset = mapset(root.path());
        fs::write(mapset.join("song.wav"), ORIGINAL).unwrap();
        fs::write(mapset.join("spare.wav"), ORIGINAL).unwrap();

        assert!(delete_sample_file(&mapset, "song.wav", ORIGINAL).unwrap_err().contains("song file"));
        assert!(delete_sample_file(&mapset, "spare.wav", TRIMMED).unwrap_err().contains("changed"));
        assert!(delete_sample_file(&mapset, "Hard.osu", ORIGINAL).is_err());
        assert!(delete_sample_file(&mapset, "../spare.wav", ORIGINAL).is_err());
        assert!(mapset.join("spare.wav").exists());

        delete_sample_file(&mapset, "spare.wav", ORIGINAL).unwrap();
        assert!(!mapset.join("spare.wav").exists());
        assert!(mapset.join("song.wav").exists());
    }

    #[test]
    fn rejects_the_song_and_a_changed_sample() {
        let root = tempfile::tempdir().unwrap();
        let mapset = mapset(root.path());
        fs::write(mapset.join("song.wav"), ORIGINAL).unwrap();
        fs::write(mapset.join("clap.wav"), TRIMMED).unwrap();

        assert!(save_sample_trim(&mapset, "song.wav", ORIGINAL, TRIMMED).unwrap_err().contains("song file"));
        assert!(save_sample_trim(&mapset, "clap.wav", ORIGINAL, TRIMMED).unwrap_err().contains("changed"));
        assert_eq!(fs::read(mapset.join("song.wav")).unwrap(), ORIGINAL);
        assert_eq!(fs::read(mapset.join("clap.wav")).unwrap(), TRIMMED);
    }
}
