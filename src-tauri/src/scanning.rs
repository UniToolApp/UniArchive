//! Scanning from inside the app. Windows Image Acquisition (WIA 2.0, part of Windows) is driven by a
//! small PowerShell script with no Windows scan dialog: the app shows its own dialog and passes the
//! settings. Pages are saved as JPEG/PNG files in a temp folder and streamed back as they arrive.
#![cfg_attr(not(windows), allow(dead_code, unused_imports))]

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Scanner {
    pub id: String,
    pub name: String,
    pub maker: String,
    pub flatbed: bool,
    pub feeder: bool,
    pub duplex: bool,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ScanOptions {
    pub device_id: String,
    /// "flatbed" | "feeder" | "duplex"
    pub source: String,
    /// "color" | "gray" | "bw"
    pub color: String,
    pub dpi: u32,
    /// Scan area in inches; 0 = the scanner's full area.
    pub width_in: f64,
    pub height_in: f64,
    /// -100..100
    pub brightness: i32,
    pub contrast: i32,
    /// Feeder: stop after this many pages (0 = until the feeder is empty).
    pub max_pages: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScanPage {
    index: u32,
    path: String,
}

/// Lets "Cancel" stop a running scan.
#[derive(Default)]
pub struct ScanState(pub Mutex<Option<tokio::sync::oneshot::Sender<()>>>);

const LIST_PS: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$m = New-Object -ComObject WIA.DeviceManager
$out = @()
foreach ($i in $m.DeviceInfos) {
  if ($i.Type -ne 1) { continue }
  $name = ''; $maker = ''
  foreach ($p in $i.Properties) { if ($p.PropertyID -eq 7) { $name = [string]$p.Value }; if ($p.PropertyID -eq 3) { $maker = [string]$p.Value } }
  $caps = 2
  try {
    $d = $i.Connect()
    foreach ($p in $d.Properties) { if ($p.PropertyID -eq 3086) { $caps = [int]$p.Value } }
  } catch { }
  $out += [pscustomobject]@{ id = $i.DeviceID; name = $name; maker = $maker; flatbed = (($caps -band 2) -ne 0); feeder = (($caps -band 1) -ne 0); duplex = (($caps -band 4) -ne 0) }
}
ConvertTo-Json -InputObject @($out) -Compress
"#;

const SCAN_PS: &str = r#"
param([string]$DeviceId, [string]$Source, [string]$Color, [int]$Dpi, [double]$WidthIn, [double]$HeightIn, [int]$Brightness, [int]$Contrast, [int]$MaxPages, [string]$OutDir)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
function Set-Prop($props, [int]$id, $value) {
  foreach ($p in $props) {
    if ($p.PropertyID -ne $id) { continue }
    if ($p.IsReadOnly) { return }
    $v = $value
    try { if ($p.SubType -eq 1) { $v = [Math]::Max($p.SubTypeMin, [Math]::Min($p.SubTypeMax, $v)) } } catch { }
    try { $p.Value = $v } catch { }
    return
  }
}
function Scale-Prop($props, [int]$id, [int]$pct) {
  foreach ($p in $props) {
    if ($p.PropertyID -ne $id -or $p.IsReadOnly) { continue }
    try {
      if ($p.SubType -ne 1) { return }
      $mid = ($p.SubTypeMin + $p.SubTypeMax) / 2; $half = ($p.SubTypeMax - $p.SubTypeMin) / 2
      $p.Value = [int][Math]::Round($mid + $half * $pct / 100)
    } catch { }
    return
  }
}
try {
  $m = New-Object -ComObject WIA.DeviceManager
  $info = $null
  foreach ($i in $m.DeviceInfos) { if ($i.DeviceID -eq $DeviceId) { $info = $i } }
  if ($null -eq $info) { Write-Output 'ERROR NOTFOUND'; exit 2 }
  $dev = $info.Connect()
  # 3088 document handling select: 1 feeder, 2 flatbed, 4 duplex (with feeder)
  $sel = 2; if ($Source -eq 'feeder') { $sel = 1 }; if ($Source -eq 'duplex') { $sel = 5 }
  Set-Prop $dev.Properties 3088 $sel
  Set-Prop $dev.Properties 3096 1
  $item = $dev.Items.Item(1)
  # 6146 intent: 1 colour, 2 greyscale, 4 text (black & white)
  $intent = 1; if ($Color -eq 'gray') { $intent = 2 }; if ($Color -eq 'bw') { $intent = 4 }
  Set-Prop $item.Properties 6146 $intent
  # 4103 data type: 3 colour, 2 greyscale, 0 black & white
  $dt = 3; if ($Color -eq 'gray') { $dt = 2 }; if ($Color -eq 'bw') { $dt = 0 }
  Set-Prop $item.Properties 4103 $dt
  Set-Prop $item.Properties 6147 $Dpi
  Set-Prop $item.Properties 6148 $Dpi
  Set-Prop $item.Properties 6149 0
  Set-Prop $item.Properties 6150 0
  if ($WidthIn -gt 0) { Set-Prop $item.Properties 6151 ([int]($WidthIn * $Dpi)) }
  if ($HeightIn -gt 0) { Set-Prop $item.Properties 6152 ([int]($HeightIn * $Dpi)) }
  if ($Brightness -ne 0) { Scale-Prop $item.Properties 6154 $Brightness }
  if ($Contrast -ne 0) { Scale-Prop $item.Properties 6155 $Contrast }
  $fmt = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'; $ext = 'jpg'
  if ($Color -eq 'bw') { $fmt = '{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}'; $ext = 'png' }
  $n = 0
  while ($true) {
    try {
      $img = $item.Transfer($fmt)
    } catch {
      $hr = '{0:X8}' -f ($_.Exception.HResult -band 0xFFFFFFFF)
      # 80210003: feeder empty (normal end of a feeder run once a page was scanned)
      if ($hr -eq '80210003' -and $n -gt 0) { break }
      Write-Output ("ERROR " + $hr + " " + $_.Exception.Message)
      exit 1
    }
    $n++
    $path = Join-Path $OutDir ("page-{0:D3}.{1}" -f $n, $ext)
    if (Test-Path $path) { Remove-Item $path -Force }
    $img.SaveFile($path)
    Write-Output ("PAGE " + $n + " " + $path)
    if ($Source -eq 'flatbed') { break }
    if ($MaxPages -gt 0 -and $n -ge $MaxPages) { break }
  }
  Write-Output 'DONE'
} catch {
  $hr = '{0:X8}' -f ($_.Exception.HResult -band 0xFFFFFFFF)
  Write-Output ("ERROR " + $hr + " " + $_.Exception.Message)
  exit 1
}
"#;

fn scan_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("scans");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn parse_scanners(json: &str) -> Result<Vec<Scanner>, String> {
    let json = json.trim();
    if json.is_empty() {
        return Ok(vec![]);
    }
    if json.starts_with('[') {
        serde_json::from_str(json).map_err(|e| e.to_string())
    } else {
        Ok(vec![serde_json::from_str(json).map_err(|e| e.to_string())?])
    }
}

/// Turn a script error line ("ERROR 80210006 …") into a short code the UI translates.
pub fn error_code(line: &str) -> String {
    let hr = line.split_whitespace().nth(1).unwrap_or("").to_uppercase();
    match hr.as_str() {
        "NOTFOUND" | "80210015" => "scanner-missing",
        "80210006" => "scanner-busy",
        "80210005" => "scanner-offline",
        "80210003" => "feeder-empty",
        "80210002" => "paper-jam",
        "8021000C" => "cover-open",
        "80210004" => "paper-problem",
        "80070015" => "scanner-not-ready",
        "800704C7" | "80210064" => "cancelled",
        _ => return format!("scan-failed: {}", line.trim_start_matches("ERROR").trim()),
    }
    .to_string()
}

#[cfg(windows)]
fn powershell() -> tokio::process::Command {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let mut c = tokio::process::Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"]);
    c.creation_flags(CREATE_NO_WINDOW);
    c
}

/// Scanners connected to this computer (WIA).
#[tauri::command]
pub async fn list_scanners() -> Result<Vec<Scanner>, String> {
    #[cfg(windows)]
    {
        let out = powershell()
            .args(["-Command", LIST_PS])
            .output()
            .await
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
        parse_scanners(&String::from_utf8_lossy(&out.stdout))
    }
    #[cfg(not(windows))]
    {
        Ok(vec![])
    }
}

/// Scan with the given settings. Emits "scan-page" { index, path } as each page arrives and returns all paths.
#[tauri::command]
pub async fn scan(app: AppHandle, state: tauri::State<'_, ScanState>, options: ScanOptions) -> Result<Vec<String>, String> {
    let dir = scan_dir(&app)?;
    // Each scan starts from an empty folder.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let _ = std::fs::remove_file(e.path());
        }
    }
    let (tx, rx) = tokio::sync::oneshot::channel();
    *state.0.lock().map_err(|e| e.to_string())? = Some(tx);
    let r = run_scan(&app, &dir, &options, rx).await;
    state.0.lock().map_err(|e| e.to_string())?.take();
    r
}

#[cfg(windows)]
async fn run_scan(app: &AppHandle, dir: &std::path::Path, o: &ScanOptions, cancel: tokio::sync::oneshot::Receiver<()>) -> Result<Vec<String>, String> {
    use tokio::io::{AsyncBufReadExt, BufReader};
    let script = dir.join("scan.ps1");
    // UTF-8 with BOM so Windows PowerShell 5 reads it correctly.
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(SCAN_PS.as_bytes());
    std::fs::write(&script, bytes).map_err(|e| e.to_string())?;
    let mut child = powershell()
        .arg("-File")
        .arg(&script)
        .args(["-DeviceId", &o.device_id, "-Source", &o.source, "-Color", &o.color])
        .args(["-Dpi", &o.dpi.clamp(75, 1200).to_string()])
        .args(["-WidthIn", &format!("{:.3}", o.width_in.max(0.0)), "-HeightIn", &format!("{:.3}", o.height_in.max(0.0))])
        .args(["-Brightness", &o.brightness.clamp(-100, 100).to_string(), "-Contrast", &o.contrast.clamp(-100, 100).to_string()])
        .args(["-MaxPages", &o.max_pages.to_string()])
        .arg("-OutDir")
        .arg(dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("no output")?;
    let mut lines = BufReader::new(stdout).lines();
    let mut pages = Vec::new();
    let mut error: Option<String> = None;
    let read = async {
        while let Ok(Some(line)) = lines.next_line().await {
            let line = line.trim().to_string();
            if let Some(rest) = line.strip_prefix("PAGE ") {
                let mut it = rest.splitn(2, ' ');
                let index: u32 = it.next().and_then(|s| s.parse().ok()).unwrap_or(0);
                let path = it.next().unwrap_or("").to_string();
                let _ = app.emit("scan-page", ScanPage { index, path: path.clone() });
                pages.push(path);
            } else if line.starts_with("ERROR") {
                error = Some(error_code(&line));
            }
        }
    };
    tokio::select! {
        _ = read => {}
        _ = cancel => {
            let _ = child.kill().await;
            return Err("cancelled".into());
        }
    }
    let status = child.wait().await.map_err(|e| e.to_string())?;
    if let Some(e) = error {
        // Pages scanned before a feeder jam are still worth keeping.
        if pages.is_empty() || e != "paper-jam" {
            return Err(e);
        }
    }
    if !status.success() && pages.is_empty() {
        return Err("scan-failed".into());
    }
    Ok(pages)
}

#[cfg(not(windows))]
async fn run_scan(_app: &AppHandle, _dir: &std::path::Path, _o: &ScanOptions, _cancel: tokio::sync::oneshot::Receiver<()>) -> Result<Vec<String>, String> {
    Err("scanner-missing".into())
}

#[tauri::command]
pub fn cancel_scan(state: tauri::State<'_, ScanState>) -> Result<(), String> {
    if let Some(tx) = state.0.lock().map_err(|e| e.to_string())?.take() {
        let _ = tx.send(());
    }
    Ok(())
}

/// Bytes of a scanned page (only files inside the scan folder).
#[tauri::command]
pub fn read_scan_page(app: AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let dir = scan_dir(&app)?.canonicalize().map_err(|e| e.to_string())?;
    let p = PathBuf::from(&path).canonicalize().map_err(|e| e.to_string())?;
    if !p.starts_with(&dir) {
        return Err("outside the scan folder".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_scanner_list() {
        let one = r#"{"id":"{6BDD1FC6}\\0001","name":"Canon LiDE 300","maker":"Canon","flatbed":true,"feeder":false,"duplex":false}"#;
        let s = parse_scanners(one).unwrap();
        assert_eq!(s.len(), 1);
        assert!(s[0].flatbed && !s[0].feeder);
        let many = r#"[{"id":"a","name":"HP ScanJet","flatbed":true,"feeder":true,"duplex":true},{"id":"b","name":"x"}]"#;
        assert_eq!(parse_scanners(many).unwrap().len(), 2);
        assert!(parse_scanners("").unwrap().is_empty());
    }

    #[test]
    fn maps_wia_errors() {
        assert_eq!(error_code("ERROR 80210003 empty"), "feeder-empty");
        assert_eq!(error_code("ERROR 8021000c cover"), "cover-open");
        assert_eq!(error_code("ERROR NOTFOUND"), "scanner-missing");
        assert!(error_code("ERROR 80004005 Unspecified").starts_with("scan-failed"));
    }
}
