use std::time::Duration;

use reqwest::{header, StatusCode, Url};
use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri_plugin_updater::UpdaterExt;

const RELEASE_API: &str = "https://api.github.com/repos/KarinistakenXD/Hitsound-Utilities/releases/latest";

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectLink {
    Repository,
    Releases,
    OsuProfile,
    MagicCopy,
    HitsoundDetective,
    MappingTools,
    MapsetVerifier,
}

#[tauri::command]
pub fn open_project_link(link: ProjectLink) -> Result<(), String> {
    let url = match link {
        ProjectLink::Repository => "https://github.com/KarinistakenXD/Hitsound-Utilities",
        ProjectLink::Releases => "https://github.com/KarinistakenXD/Hitsound-Utilities/releases",
        ProjectLink::OsuProfile => "https://osu.ppy.sh/users/28330584",
        ProjectLink::MagicCopy => "https://github.com/dudehacker/Magic-Copy",
        ProjectLink::HitsoundDetective => "https://github.com/dudehacker/Hitsound-Detective",
        ProjectLink::MappingTools => "https://github.com/OliBomby/Mapping_Tools",
        ProjectLink::MapsetVerifier => "https://github.com/Naxesss/MapsetVerifier",
    };
    open::that_detached(url).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn open_mapper_profile(username: String) -> Result<(), String> {
    let url = mapper_profile_url(&username).ok_or("Invalid mapper profile name.")?;
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

fn mapper_profile_url(username: &str) -> Option<Url> {
    let username = username.trim();
    if matches!(username, "" | "." | "..") || username.chars().any(char::is_control) {
        return None;
    }
    let mut url = Url::parse("https://osu.ppy.sh/u").ok()?;
    url.path_segments_mut().ok()?.push(username);
    Some(url)
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseCheck {
    installed: String,
    latest: Option<String>,
    update_available: bool,
}

#[tauri::command]
pub async fn latest_release(app: tauri::AppHandle) -> Result<ReleaseCheck, String> {
    let response = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(concat!("Hitsound-Utilities/", env!("CARGO_PKG_VERSION")))
        .build().map_err(|error| error.to_string())?
        .get(RELEASE_API)
        .header(header::ACCEPT, "application/vnd.github+json")
        .send().await.map_err(|error| error.to_string())?;

    let installed = &app.package_info().version;
    if response.status() == StatusCode::NOT_FOUND {
        return Ok(ReleaseCheck { installed: installed.to_string(), latest: None, update_available: false });
    }
    let release = response.error_for_status().map_err(|error| error.to_string())?
        .json::<GitHubRelease>().await.map_err(|error| error.to_string())?;
    release_check(installed, &release.tag_name)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "step")]
pub enum UpdateProgress {
    Downloading { downloaded: u64, total: Option<u64> },
    Installing,
}

/// Downloads the signed update from the stable release's `latest.json`, installs it and
/// restarts. On Windows the installer closes the app itself before it replaces the files.
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, progress: Channel<UpdateProgress>) -> Result<(), String> {
    let update = app.updater().map_err(|error| error.to_string())?
        .check().await.map_err(|error| error.to_string())?
        .ok_or_else(|| "This release can't be installed from the app.".to_owned())?;
    let mut downloaded = 0u64;
    update.download_and_install(
        |chunk, total| {
            downloaded += chunk as u64;
            let _ = progress.send(UpdateProgress::Downloading { downloaded, total });
        },
        || { let _ = progress.send(UpdateProgress::Installing); },
    ).await.map_err(|error| error.to_string())?;
    app.restart()
}

fn release_check(installed: &Version, tag: &str) -> Result<ReleaseCheck, String> {
    let latest = Version::parse(tag.strip_prefix('v').unwrap_or(tag))
        .map_err(|_| "The release does not have a valid version.".to_owned())?;
    Ok(ReleaseCheck {
        installed: installed.to_string(),
        update_available: latest.cmp_precedence(installed).is_gt(),
        latest: Some(latest.to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mapper_profile_stays_on_osu_web_with_an_encoded_username() {
        assert_eq!(
            mapper_profile_url("  Peachy Sky [1]  ").unwrap().as_str(),
            "https://osu.ppy.sh/u/Peachy%20Sky%20[1]",
        );
        let escaped = mapper_profile_url("/../?next=elsewhere#name").unwrap();
        assert_eq!(escaped.host_str(), Some("osu.ppy.sh"));
        assert!(escaped.query().is_none() && escaped.fragment().is_none());
        assert_eq!(escaped.path_segments().unwrap().count(), 2);
        assert!(mapper_profile_url("..").is_none());
    }

    #[test]
    fn checks_version_precedence_instead_of_tag_text() {
        let installed = Version::parse("1.9.5").unwrap();
        assert!(release_check(&installed, "v1.10.0").unwrap().update_available);
        assert!(!release_check(&installed, "v1.9.5+rebuilt").unwrap().update_available);
        assert!(!release_check(&installed, "v1.9.4").unwrap().update_available);
        assert!(release_check(&installed, "nightly").is_err());
    }
}
