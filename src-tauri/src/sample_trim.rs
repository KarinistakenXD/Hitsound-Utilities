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
    let extension = Path::new(name).extension().and_then(|ext| ext.to_str()).unwrap_or_default();
    let valid_sample = |bytes: &[u8]| bytes.len() as u64 <= MAX_MEDIA_BYTES
        && if extension.eq_ignore_ascii_case("wav") {
            bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE")
        } else {
            extension.eq_ignore_ascii_case("ogg") && bytes.starts_with(b"OggS")
        };
    if !valid_sample(original) || !valid_sample(trimmed) {
        return Err("The repair must keep the sample's WAV or Ogg format.".into());
    }

    let root = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    let target = root.join(name);
    let check_original = || {
        let metadata = fs::symlink_metadata(&target).map_err(|error| error.to_string())?;
        if !metadata.is_file() || fs::canonicalize(&target).map_err(|error| error.to_string())?.parent() != Some(root.as_path()) {
            return Err("The sample is no longer a regular file in the mapset folder.".into());
        }
        if read_mapset_bytes(&target)? != original {
            return Err("The sample changed. Reload the mapset and try again.".into());
        }
        Ok::<_, String>(metadata.permissions())
    };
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
