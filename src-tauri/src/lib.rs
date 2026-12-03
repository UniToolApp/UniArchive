//! UniArchive desktop shell: window, exports, printing, scanning and the in-app updater (GitHub Releases + SHA-256).

mod printing;
mod scanning;
mod updates;

use std::path::PathBuf;

/// Folder for exported files: Documents/UniArchive.
fn export_dir() -> Result<PathBuf, String> {
    let base = dirs::document_dir()
        .or_else(dirs::home_dir)
        .ok_or("no documents folder")?;
    let dir = base.join("UniArchive");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Keep a file name safe on Windows (Arabic letters are fine, separators and reserved characters are not).
pub fn sanitize_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() { "export".into() } else { trimmed }
}

/// Write bytes to Documents/UniArchive/<name>, never overwriting: "name (2).ext" etc.
#[tauri::command]
async fn save_export(name: String, data: Vec<u8>) -> Result<String, String> {
    let dir = export_dir()?;
    let name = sanitize_name(&name);
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i..].to_string()),
        _ => (name.clone(), String::new()),
    };
    let mut path = dir.join(&name);
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    tokio::fs::write(&path, data).await.map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(scanning::ScanState::default())
        .invoke_handler(tauri::generate_handler![
            save_export,
            printing::list_printers,
            printing::print_page,
            scanning::list_scanners,
            scanning::scan,
            scanning::cancel_scan,
            scanning::read_scan_page,
            updates::check_updates,
            updates::download_update,
            updates::install_update,
            updates::updates_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running UniArchive");
}

#[cfg(test)]
mod tests {
    use super::sanitize_name;

    #[test]
    fn keeps_arabic_names() {
        assert_eq!(sanitize_name("سجل الوثائق-2026-01-01.csv"), "سجل الوثائق-2026-01-01.csv");
        assert_eq!(sanitize_name("a/b:c?.json"), "a-b-c-.json");
        assert_eq!(sanitize_name("  .. "), "export");
    }
}
