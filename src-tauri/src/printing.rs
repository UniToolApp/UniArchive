//! Printing without the browser's print dialog: the app shows its own dialog (Uni design), then
//! asks WebView2 to print the page's print stage straight to the chosen printer with the chosen settings.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Printer {
    pub name: String,
    pub is_default: bool,
    pub offline: bool,
    pub status: u32,
    pub driver: String,
    pub port: String,
    pub network: bool,
    pub color: bool,
    pub duplex: bool,
    pub papers: Vec<String>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PrintOptions {
    pub printer: Option<String>,
    pub copies: u32,
    pub collate: bool,
    /// "color" | "mono" | "default"
    pub color: String,
    /// "one" | "long" | "short" | "default"
    pub duplex: String,
    pub landscape: bool,
    /// Paper size in inches.
    pub page_width: f64,
    pub page_height: f64,
    /// Margins in inches: top, right, bottom, left.
    pub margins: [f64; 4],
    /// 0.1 – 2.0
    pub scale: f64,
    pub pages_per_side: u32,
}

/// Raw row from Win32_Printer (PowerShell JSON).
#[derive(Deserialize, Default)]
#[serde(rename_all = "PascalCase", default)]
struct CimPrinter {
    name: Option<String>,
    default: Option<bool>,
    work_offline: Option<bool>,
    printer_status: Option<u32>,
    driver_name: Option<String>,
    port_name: Option<String>,
    network: Option<bool>,
    capability_descriptions: Option<Vec<String>>,
    printer_paper_names: Option<Vec<String>>,
}

pub fn parse_printers(json: &str) -> Result<Vec<Printer>, String> {
    let json = json.trim();
    if json.is_empty() {
        return Ok(vec![]);
    }
    let rows: Vec<CimPrinter> = if json.starts_with('[') {
        serde_json::from_str(json).map_err(|e| e.to_string())?
    } else {
        vec![serde_json::from_str(json).map_err(|e| e.to_string())?]
    };
    let mut out: Vec<Printer> = rows
        .into_iter()
        .filter_map(|r| {
            let caps = r.capability_descriptions.unwrap_or_default();
            let has = |c: &str| caps.iter().any(|x| x.eq_ignore_ascii_case(c));
            Some(Printer {
                name: r.name?,
                is_default: r.default.unwrap_or(false),
                // 7 = offline in Win32_Printer.PrinterStatus.
                offline: r.work_offline.unwrap_or(false) || r.printer_status == Some(7),
                status: r.printer_status.unwrap_or(0),
                driver: r.driver_name.unwrap_or_default(),
                port: r.port_name.unwrap_or_default(),
                network: r.network.unwrap_or(false),
                color: has("Color"),
                duplex: has("Duplex"),
                papers: r.printer_paper_names.unwrap_or_default(),
            })
        })
        .collect();
    out.sort_by(|a, b| b.is_default.cmp(&a.is_default).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

/// Installed printers, the default one first.
#[tauri::command]
pub async fn list_printers() -> Result<Vec<Printer>, String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; \
            $p = @(Get-CimInstance -ClassName Win32_Printer | Select-Object Name,Default,WorkOffline,PrinterStatus,DriverName,PortName,Network,CapabilityDescriptions,PrinterPaperNames); \
            ConvertTo-Json -InputObject $p -Depth 3 -Compress";
        let out = tokio::task::spawn_blocking(move || {
            std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
        parse_printers(&String::from_utf8_lossy(&out.stdout))
    }
    #[cfg(not(windows))]
    {
        Ok(vec![])
    }
}

/// Print the current page (its print stage) with the given settings. Returns "ok", or an error text.
#[tauri::command]
pub async fn print_page(window: tauri::WebviewWindow, options: PrintOptions) -> Result<String, String> {
    #[cfg(windows)]
    {
        win::print(window, options).await
    }
    #[cfg(not(windows))]
    {
        let _ = (window, options);
        Err("unsupported".into())
    }
}

#[cfg(windows)]
mod win {
    use super::PrintOptions;
    use std::sync::{Arc, Mutex};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::PrintCompletedHandler;
    use windows_core::{Interface, HSTRING};

    type Tx = Arc<Mutex<Option<tokio::sync::oneshot::Sender<Result<String, String>>>>>;

    fn send(tx: &Tx, v: Result<String, String>) {
        if let Some(s) = tx.lock().ok().and_then(|mut g| g.take()) {
            let _ = s.send(v);
        }
    }

    pub async fn print(window: tauri::WebviewWindow, o: PrintOptions) -> Result<String, String> {
        let (sender, receiver) = tokio::sync::oneshot::channel();
        let tx: Tx = Arc::new(Mutex::new(Some(sender)));
        let tx2 = tx.clone();
        window
            .with_webview(move |wv| {
                let r: windows_core::Result<()> = (|| unsafe {
                    let core = wv.controller().CoreWebView2()?;
                    let env6: ICoreWebView2Environment6 = wv.environment().cast()?;
                    let s = env6.CreatePrintSettings()?;
                    s.SetOrientation(if o.landscape { COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE } else { COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT })?;
                    s.SetScaleFactor(o.scale.clamp(0.1, 2.0))?;
                    s.SetPageWidth(o.page_width)?;
                    s.SetPageHeight(o.page_height)?;
                    s.SetMarginTop(o.margins[0])?;
                    s.SetMarginRight(o.margins[1])?;
                    s.SetMarginBottom(o.margins[2])?;
                    s.SetMarginLeft(o.margins[3])?;
                    s.SetShouldPrintBackgrounds(true)?;
                    s.SetShouldPrintHeaderAndFooter(false)?;
                    let s2: ICoreWebView2PrintSettings2 = s.cast()?;
                    s2.SetCopies(o.copies.clamp(1, 999) as i32)?;
                    s2.SetCollation(if o.collate { COREWEBVIEW2_PRINT_COLLATION_COLLATED } else { COREWEBVIEW2_PRINT_COLLATION_UNCOLLATED })?;
                    s2.SetColorMode(match o.color.as_str() {
                        "color" => COREWEBVIEW2_PRINT_COLOR_MODE_COLOR,
                        "mono" => COREWEBVIEW2_PRINT_COLOR_MODE_GRAYSCALE,
                        _ => COREWEBVIEW2_PRINT_COLOR_MODE_DEFAULT,
                    })?;
                    s2.SetDuplex(match o.duplex.as_str() {
                        "one" => COREWEBVIEW2_PRINT_DUPLEX_ONE_SIDED,
                        "long" => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_LONG_EDGE,
                        "short" => COREWEBVIEW2_PRINT_DUPLEX_TWO_SIDED_SHORT_EDGE,
                        _ => COREWEBVIEW2_PRINT_DUPLEX_DEFAULT,
                    })?;
                    s2.SetMediaSize(COREWEBVIEW2_PRINT_MEDIA_SIZE_CUSTOM)?;
                    s2.SetPagesPerSide(match o.pages_per_side { 2 | 4 | 6 | 9 | 16 => o.pages_per_side as i32, _ => 1 })?;
                    if let Some(name) = o.printer.as_deref().filter(|n| !n.is_empty()) {
                        s2.SetPrinterName(&HSTRING::from(name))?;
                    }
                    let core16: ICoreWebView2_16 = core.cast()?;
                    let done = tx2.clone();
                    let handler = PrintCompletedHandler::create(Box::new(move |res, status| {
                        let v = match res {
                            Err(e) => Err(e.message().to_string()),
                            Ok(()) if status == COREWEBVIEW2_PRINT_STATUS_SUCCEEDED => Ok("ok".to_string()),
                            Ok(()) if status == COREWEBVIEW2_PRINT_STATUS_PRINTER_UNAVAILABLE => Err("printer-unavailable".to_string()),
                            Ok(()) => Err("print-failed".to_string()),
                        };
                        send(&done, v);
                        Ok(())
                    }));
                    core16.Print(&s, &handler)?;
                    Ok(())
                })();
                if let Err(e) = r {
                    send(&tx2, Err(e.message().to_string()));
                }
            })
            .map_err(|e| e.to_string())?;
        let _ = &tx;
        receiver.await.map_err(|_| "print-cancelled".to_string())?
    }
}

#[cfg(test)]
mod tests {
    use super::parse_printers;

    #[test]
    fn parses_powershell_printers() {
        let one = r#"{"Name":"HP LaserJet","Default":true,"WorkOffline":false,"PrinterStatus":3,"DriverName":"HP","PortName":"USB001","Network":false,"CapabilityDescriptions":["Copies","Color","Duplex"],"PrinterPaperNames":["A4","Letter"]}"#;
        let p = parse_printers(one).unwrap();
        assert_eq!(p.len(), 1);
        assert!(p[0].is_default && p[0].color && p[0].duplex && !p[0].offline);
        let many = r#"[{"Name":"zeta","Default":false,"PrinterStatus":7},{"Name":"طابعة القسم","Default":true}]"#;
        let p = parse_printers(many).unwrap();
        assert_eq!(p[0].name, "طابعة القسم");
        assert!(p[1].offline);
        assert!(parse_printers("").unwrap().is_empty());
    }
}
