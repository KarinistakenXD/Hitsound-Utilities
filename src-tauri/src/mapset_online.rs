use std::sync::OnceLock;
use std::time::Duration;

use reqwest::{header, Client};
use serde::{Deserialize, Serialize};

const OSU_WEB: &str = "https://osu.ppy.sh";
static CLIENT: OnceLock<Option<Client>> = OnceLock::new();

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum OnlineMapsetStatus {
    Ranked,
    Approved,
    Qualified,
    Pending,
    Wip,
    Loved,
    Graveyard,
}

#[derive(Deserialize)]
struct Discussion {
    beatmapset: Beatmapset,
}

#[derive(Deserialize)]
struct Beatmapset {
    id: u32,
    status: OnlineMapsetStatus,
}

#[tauri::command]
pub async fn online_mapset_status(
    set_id: Option<u32>,
    beatmap_id: Option<u32>,
) -> Option<OnlineMapsetStatus> {
    let client = CLIENT.get_or_init(|| {
        Client::builder()
            .timeout(Duration::from_secs(6))
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(concat!("Hitsound-Utilities/", env!("CARGO_PKG_VERSION")))
            .build().ok()
    }).as_ref()?;
    let id = if let Some(id) = set_id.filter(|id| *id > 0) {
        id
    } else {
        let beatmap = beatmap_id.filter(|id| *id > 0)?;
        let response = client.get(format!("{OSU_WEB}/beatmaps/{beatmap}")).send().await.ok()?;
        if !response.status().is_redirection() { return None; }
        let location = response.headers().get(header::LOCATION)?.to_str().ok()?;
        set_from_location(location)?
    };

    // The public osu!web discussion route responds with JSON for this Accept header.
    let discussion = client.get(format!("{OSU_WEB}/beatmapsets/{id}/discussion"))
        .header(header::ACCEPT, "application/json")
        .send().await.ok()?.error_for_status().ok()?.json::<Discussion>().await.ok()?;
    (discussion.beatmapset.id == id).then_some(discussion.beatmapset.status)
}

fn set_from_location(location: &str) -> Option<u32> {
    let path = location.strip_prefix(OSU_WEB).unwrap_or(location);
    let id = path.strip_prefix("/beatmapsets/")?.split(['#', '?']).next()?;
    id.parse::<u32>().ok().filter(|id| *id > 0)
}

#[cfg(test)]
mod tests {
    use super::set_from_location;

    #[test]
    fn resolves_only_beatmapset_redirects_on_osu_web() {
        assert_eq!(set_from_location("https://osu.ppy.sh/beatmapsets/123#mania/321"), Some(123));
        assert_eq!(set_from_location("/beatmapsets/123"), Some(123));
        assert_eq!(set_from_location("https://other.example/beatmapsets/123"), None);
        assert_eq!(set_from_location("https://osu.ppy.sh/beatmapsets/0"), None);
    }
}
