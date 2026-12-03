use std::ffi::OsString;
use std::fs;
use std::os::windows::ffi::OsStringExt;
use std::path::{Path, PathBuf};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM},
    System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    },
    UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsWindowVisible,
    },
};

pub(super) fn active_filename(songs: &Path) -> Option<String> {
    if !songs.is_absolute() || !songs.file_name()?.eq_ignore_ascii_case("Songs") {
        return None;
    }
    let osu = fs::canonicalize(songs.parent()?.join("osu!.exe")).ok()?;
    let mut search = EditorWindow { osu, filename: None };
    // SAFETY: EnumWindows finishes all callbacks before this stack value goes away.
    unsafe { EnumWindows(Some(read_editor_window), &mut search as *mut EditorWindow as LPARAM) };
    search.filename
}

struct EditorWindow {
    osu: PathBuf,
    filename: Option<String>,
}

unsafe extern "system" fn read_editor_window(window: HWND, param: LPARAM) -> i32 {
    if unsafe { IsWindowVisible(window) } == 0 {
        return 1;
    }
    let mut title = [0; 512];
    let len = unsafe { GetWindowTextW(window, title.as_mut_ptr(), title.len() as i32) } as usize;
    if len == 0 || len >= title.len() - 1 {
        return 1;
    }
    let title = String::from_utf16_lossy(&title[..len]);
    let Some(filename) = editor_filename(&title) else { return 1 };

    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    let search = unsafe { &mut *(param as *mut EditorWindow) };
    if process_image(pid).as_deref() != Some(&search.osu) {
        return 1;
    }
    if search.filename.as_deref().is_some_and(|previous| previous != filename) {
        search.filename = None;
        return 0;
    }
    search.filename = Some(filename.to_owned());
    1
}

fn editor_filename(title: &str) -> Option<&str> {
    let (prefix, name) = title.split_once(" - ")?;
    let prefix = prefix.trim().to_ascii_lowercase();
    let mut version = prefix.strip_prefix("osu!")?.trim();
    for channel in ["cuttingedge", "stable", "beta"] {
        if let Some(rest) = version.strip_prefix(channel) {
            version = rest.trim();
            break;
        }
    }
    if !version.is_empty() {
        let version = version.strip_prefix('b')?;
        if !version.as_bytes().first().is_some_and(u8::is_ascii_digit)
            || !version.bytes().all(|c| c.is_ascii_digit() || c == b'.')
        {
            return None;
        }
    }
    let name = name.trim();
    (super::is_root_filename(name)
        && Path::new(name).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("osu")))
    .then_some(name)
}

fn process_image(pid: u32) -> Option<PathBuf> {
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if handle.is_null() {
        return None;
    }
    let mut image = vec![0; 32_768];
    let mut len = image.len() as u32;
    let result = unsafe { QueryFullProcessImageNameW(handle, 0, image.as_mut_ptr(), &mut len) };
    unsafe { CloseHandle(handle) };
    if result == 0 {
        return None;
    }
    fs::canonicalize(OsString::from_wide(&image[..len as usize])).ok()
}

#[cfg(test)]
mod tests {
    use super::editor_filename;

    #[test]
    fn reads_the_editor_filename_including_the_artist_separator() {
        let filename = "鈴木このみ - This game (Karin) [Piano].osu";
        for prefix in ["osu! ", "osu! b20261010.2", "osu!cuttingedge b20261010"] {
            assert_eq!(editor_filename(&format!("{prefix} - {filename}")), Some(filename));
        }
    }

    #[test]
    fn ignores_song_select_and_unrelated_or_non_filename_captions() {
        for title in [
            "osu!",
            "osu! - Artist - Song",
            "osu!lazer - Artist - Song.osu",
            "Other app - Artist - Song.osu",
            "osu! - ../Artist - Song.osu",
        ] {
            assert_eq!(editor_filename(title), None);
        }
    }
}
