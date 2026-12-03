//! In-app updates from GitHub Releases.
//!
//! 1. Sources: `GET /repos/OWNER/REPO/releases?per_page=30` plus `/releases/latest`
//!    (the list can lag behind after a release, so `latest` is added if missing).
//! 2. Fallback: the public Atom feed `github.com/OWNER/REPO/releases.atom`, with the fixed
//!    download links and notes from `CHANGELOG.md` at that tag.
//! 3. Results are cached for 10 minutes.
//! 4. Downloads stream to `<app data>/updates/` and are checked against `SHA256SUMS.txt`.
//! 5. `install_update` only accepts a plain `*.exe` name from that folder.
//!
//! The repository must be public: unauthenticated requests to a private one get 404.

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

const APP: &str = "UniArchive";

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Installer {
    pub name: String,
    pub url: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub version: String,
    pub name: String,
    pub notes: String,
    pub published_at: String,
    pub url: String,
    pub installer: Option<Installer>,
    pub sums_url: Option<String>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    published_at: Option<String>,
    html_url: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

static CACHE: Mutex<Option<(Instant, String, Vec<Release>)>> = Mutex::new(None);

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("UniArchive-updater/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(describe)
}

/// Turn a reqwest error into words the UI can classify (offline, DNS, timeout, certificate…).
fn describe(e: reqwest::Error) -> String {
    let mut msg = e.to_string();
    let mut src: Option<&dyn std::error::Error> = std::error::Error::source(&e);
    while let Some(s) = src {
        msg.push_str(" | ");
        msg.push_str(&s.to_string());
        src = s.source();
    }
    if e.is_timeout() {
        format!("timed out: {msg}")
    } else if let Some(st) = e.status() {
        match st.as_u16() {
            403 | 429 => format!("403 rate limit: {msg}"),
            404 => format!("404 not found: {msg}"),
            _ => msg,
        }
    } else {
        msg
    }
}

pub fn notes_of(body: &str) -> String {
    body.split("<!-- install -->").next().unwrap_or("").trim().to_string()
}

fn installer_name(version: &str) -> String {
    format!("{APP}_{version}_x64-setup.exe")
}

fn from_gh(r: GhRelease) -> Release {
    let exe = r
        .assets
        .iter()
        .find(|a| a.name.to_lowercase().ends_with("_x64-setup.exe"))
        .or_else(|| r.assets.iter().find(|a| a.name.to_lowercase().ends_with(".exe")));
    let sums = r.assets.iter().find(|a| a.name == "SHA256SUMS.txt");
    Release {
        version: r.tag_name.trim_start_matches('v').to_string(),
        name: r.name.clone().unwrap_or_else(|| r.tag_name.clone()),
        notes: notes_of(r.body.as_deref().unwrap_or("")),
        published_at: r.published_at.unwrap_or_default(),
        url: r.html_url,
        installer: exe.map(|a| Installer { name: a.name.clone(), url: a.browser_download_url.clone(), size: a.size }),
        sums_url: sums.map(|a| a.browser_download_url.clone()),
    }
}

async fn get_json<T: for<'de> Deserialize<'de>>(c: &reqwest::Client, url: &str) -> Result<T, String> {
    c.get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(describe)?
        .error_for_status()
        .map_err(describe)?
        .json::<T>()
        .await
        .map_err(describe)
}

async fn from_api(c: &reqwest::Client, repo: &str) -> Result<Vec<Release>, String> {
    let list: Vec<GhRelease> = get_json(c, &format!("https://api.github.com/repos/{repo}/releases?per_page=30")).await?;
    let mut out: Vec<Release> = list.into_iter().filter(|r| !r.draft).map(from_gh).collect();
    if let Ok(latest) = get_json::<GhRelease>(c, &format!("https://api.github.com/repos/{repo}/releases/latest")).await {
        let l = from_gh(latest);
        if !out.iter().any(|r| r.version == l.version) {
            out.insert(0, l);
        }
    }
    Ok(out)
}

/// Very small Atom reader: enough for GitHub's releases feed.
pub fn parse_atom(xml: &str, repo: &str) -> Vec<Release> {
    fn between<'a>(s: &'a str, a: &str, b: &str) -> Option<&'a str> {
        let i = s.find(a)? + a.len();
        let j = s[i..].find(b)? + i;
        Some(&s[i..j])
    }
    let mut out = vec![];
    for chunk in xml.split("<entry>").skip(1) {
        let entry = chunk.split("</entry>").next().unwrap_or("");
        let link = between(entry, "<link rel=\"alternate\" type=\"text/html\" href=\"", "\"")
            .or_else(|| between(entry, "href=\"", "\""))
            .unwrap_or("");
        let Some(tag) = link.rsplit("/tag/").next().filter(|t| !t.is_empty() && *t != link) else { continue };
        let version = tag.trim_start_matches('v').to_string();
        let title = between(entry, "<title>", "</title>").unwrap_or(tag).to_string();
        let updated = between(entry, "<updated>", "</updated>").unwrap_or("").to_string();
        let base = format!("https://github.com/{repo}/releases/download/{tag}");
        out.push(Release {
            name: title,
            notes: String::new(),
            published_at: updated,
            url: link.to_string(),
            installer: Some(Installer { name: installer_name(&version), url: format!("{base}/{}", installer_name(&version)), size: 0 }),
            sums_url: Some(format!("{base}/SHA256SUMS.txt")),
            version,
        });
    }
    out
}

/// The `## vX.Y.Z` (or `## X.Y.Z`) section of CHANGELOG.md.
pub fn changelog_section(md: &str, version: &str) -> String {
    let mut take = false;
    let mut lines = vec![];
    for line in md.lines() {
        if line.starts_with("## ") {
            if take {
                break;
            }
            let h = line[3..].trim().trim_start_matches('[').trim_start_matches('v');
            take = h.starts_with(version);
            continue;
        }
        if take {
            lines.push(line);
        }
    }
    lines.join("\n").trim().to_string()
}

async fn from_atom(c: &reqwest::Client, repo: &str) -> Result<Vec<Release>, String> {
    let xml = c
        .get(format!("https://github.com/{repo}/releases.atom"))
        .send()
        .await
        .map_err(describe)?
        .error_for_status()
        .map_err(describe)?
        .text()
        .await
        .map_err(describe)?;
    let mut list = parse_atom(&xml, repo);
    for r in list.iter_mut().take(5) {
        let url = format!("https://raw.githubusercontent.com/{repo}/v{}/CHANGELOG.md", r.version);
        if let Ok(resp) = c.get(url).send().await {
            if let Ok(md) = resp.text().await {
                r.notes = changelog_section(&md, &r.version);
            }
        }
    }
    Ok(list)
}

#[tauri::command]
pub async fn check_updates(repo: String) -> Result<Vec<Release>, String> {
    if let Some((at, r, list)) = CACHE.lock().unwrap().as_ref() {
        if *r == repo && at.elapsed() < Duration::from_secs(600) {
            return Ok(list.clone());
        }
    }
    let c = client()?;
    let list = match from_api(&c, &repo).await {
        Ok(l) => l,
        Err(api_err) => from_atom(&c, &repo).await.map_err(|atom_err| format!("{api_err} || atom: {atom_err}"))?,
    };
    *CACHE.lock().unwrap() = Some((Instant::now(), repo, list.clone()));
    Ok(list)
}

fn updates_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("updates");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// A plain installer name: no folders, no "..", must end with .exe.
pub fn valid_installer_name(name: &str) -> bool {
    !name.is_empty()
        && !name.contains(['/', '\\', ':'])
        && !name.contains("..")
        && name.to_lowercase().ends_with(".exe")
}

pub fn expected_sum(sums: &str, file: &str) -> Option<String> {
    sums.lines().find_map(|l| {
        let mut parts = l.split_whitespace();
        let hash = parts.next()?;
        let name = parts.next()?.trim_start_matches('*');
        (name == file).then(|| hash.to_lowercase())
    })
}

#[derive(Serialize, Clone)]
struct Progress {
    received: u64,
    total: u64,
    phase: &'static str,
}

#[tauri::command]
pub async fn download_update(app: AppHandle, url: String, sums_url: Option<String>, file_name: String) -> Result<String, String> {
    if !valid_installer_name(&file_name) {
        return Err("invalid installer name".into());
    }
    if !url.starts_with("https://github.com/") && !url.starts_with("https://objects.githubusercontent.com/") {
        return Err("blocked: download must come from github.com".into());
    }
    let c = reqwest::Client::builder()
        .user_agent(concat!("UniArchive-updater/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .build()
        .map_err(describe)?;
    let dir = updates_dir(&app)?;
    let path = dir.join(&file_name);
    let resp = c.get(&url).send().await.map_err(describe)?.error_for_status().map_err(describe)?;
    let total = resp.content_length().unwrap_or(0);
    let mut file = tokio::fs::File::create(&path).await.map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut last = Instant::now();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(describe)?;
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        received += chunk.len() as u64;
        if last.elapsed() > Duration::from_millis(120) {
            let _ = app.emit("update-progress", Progress { received, total, phase: "downloading" });
            last = Instant::now();
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    let _ = app.emit("update-progress", Progress { received, total: total.max(received), phase: "verifying" });

    let actual = hex::encode(hasher.finalize());
    let sums_url = sums_url.ok_or("damaged download: no SHA256SUMS.txt in the release")?;
    let sums = c.get(sums_url).send().await.map_err(describe)?.error_for_status().map_err(describe)?.text().await.map_err(describe)?;
    match expected_sum(&sums, &file_name) {
        Some(exp) if exp == actual => Ok(file_name),
        _ => {
            let _ = std::fs::remove_file(&path);
            Err(format!("damaged download: SHA-256 mismatch (got {actual})"))
        }
    }
}

/// Arguments for the Tauri NSIS installer: passive (progress only, no questions, closes the running app
/// itself), update mode (keeps shortcuts), and relaunch UniArchive when done.
pub const INSTALLER_ARGS: &str = "/P /UPDATE /R";

/// Start the verified installer and quit so it can replace the files.
/// Launched through the Windows shell (ShellExecute), not CreateProcess: an installer that asks for
/// permission gets the normal Windows prompt instead of failing with "requires elevation" (error 740).
/// A freshly downloaded file can be briefly locked by antivirus scanning, so a few retries are made.
#[tauri::command]
pub async fn install_update(app: AppHandle, file_name: String) -> Result<(), String> {
    if !valid_installer_name(&file_name) {
        return Err("invalid installer name".into());
    }
    let path = updates_dir(&app)?.join(&file_name);
    if !path.is_file() {
        return Err("installer not found".into());
    }
    let mut last = String::new();
    for attempt in 0..6 {
        if attempt > 0 {
            tokio::time::sleep(Duration::from_millis(700)).await;
        }
        match launch_installer(&path) {
            Ok(()) => {
                // Give the installer a moment to start before the app goes away.
                tokio::time::sleep(Duration::from_millis(400)).await;
                app.exit(0);
                return Ok(());
            }
            Err(e) if e.cancelled => return Err("install cancelled".into()),
            Err(e) => last = e.message,
        }
    }
    Err(format!("could not start the installer: {last}"))
}

/// Folder with the downloaded installer, so the user can run it by hand if needed.
#[tauri::command]
pub fn updates_folder(app: AppHandle) -> Result<String, String> {
    Ok(updates_dir(&app)?.to_string_lossy().into_owned())
}

struct LaunchError {
    message: String,
    cancelled: bool,
}

#[cfg(windows)]
fn launch_installer(path: &std::path::Path) -> Result<(), LaunchError> {
    use windows::core::HSTRING;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let file = HSTRING::from(path.as_os_str());
    let args = HSTRING::from(INSTALLER_ARGS);
    let dir = HSTRING::from(path.parent().map(|p| p.as_os_str()).unwrap_or_default());
    let code = unsafe { ShellExecuteW(None, &HSTRING::from("open"), &file, &args, &dir, SW_SHOWNORMAL) }.0 as isize;
    if code > 32 {
        return Ok(());
    }
    // ShellExecute returns a small error code; 5 = access denied, which is also what a declined
    // permission prompt (ERROR_CANCELLED) surfaces as on some systems.
    let os = std::io::Error::last_os_error();
    let cancelled = os.raw_os_error() == Some(1223);
    Err(LaunchError { message: format!("code {code}: {os}"), cancelled })
}

#[cfg(not(windows))]
fn launch_installer(path: &std::path::Path) -> Result<(), LaunchError> {
    std::process::Command::new(path)
        .args(INSTALLER_ARGS.split(' '))
        .spawn()
        .map(|_| ())
        .map_err(|e| LaunchError { message: e.to_string(), cancelled: false })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notes_stop_at_install_marker() {
        assert_eq!(notes_of("جديد\n<!-- install -->\n| table |"), "جديد");
    }

    #[test]
    fn finds_sum_for_file() {
        let s = "abc123  UniArchive_1.2.0_x64-setup.exe\nfff *UniArchive_1.2.0_x64_en-US.msi\n";
        assert_eq!(expected_sum(s, "UniArchive_1.2.0_x64-setup.exe").as_deref(), Some("abc123"));
        assert_eq!(expected_sum(s, "UniArchive_1.2.0_x64_en-US.msi").as_deref(), Some("fff"));
        assert_eq!(expected_sum(s, "other.exe"), None);
    }

    #[test]
    fn installer_name_rules() {
        assert!(valid_installer_name("UniArchive_1.0.0_x64-setup.exe"));
        assert!(!valid_installer_name("../evil.exe"));
        assert!(!valid_installer_name("C:\\x.exe"));
        assert!(!valid_installer_name("x.msi"));
    }

    #[test]
    fn parses_atom_feed() {
        let xml = r#"<feed><entry><id>1</id><updated>2026-01-02T00:00:00Z</updated>
<link rel="alternate" type="text/html" href="https://github.com/o/r/releases/tag/v1.2.0"/>
<title>UniArchive v1.2.0</title></entry></feed>"#;
        let r = parse_atom(xml, "o/r");
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].version, "1.2.0");
        assert_eq!(r[0].installer.as_ref().unwrap().url, "https://github.com/o/r/releases/download/v1.2.0/UniArchive_1.2.0_x64-setup.exe");
    }

    #[test]
    fn changelog_section_by_version() {
        let md = "# Changelog\n\n## v1.1.0\n- ب\n\n## v1.0.0\n- أ\n";
        assert_eq!(changelog_section(md, "1.1.0"), "- ب");
        assert_eq!(changelog_section(md, "1.0.0"), "- أ");
    }

    /// Real HTTPS check against GitHub (run in CI smoke test with `--ignored`).
    #[tokio::test]
    #[ignore]
    async fn live_update_check() {
        let repo = std::env::var("GITHUB_REPOSITORY").unwrap_or_else(|_| "iraqi-man1/UniArchive".into());
        let r = check_updates(repo).await;
        assert!(r.is_ok(), "{r:?}");
    }
}
