//! Retic setup: its own window (ui/), with the electron-builder NSIS installer embedded and run
//! silently (/S /currentuser /D=<dir>). NSIS still does the real work: files, Start-menu and
//! desktop shortcuts, uninstall entry. Uninstalling uses the NSIS uninstaller.
//!
//! Without WebView2 the window can't be drawn: the embedded installer runs with its own wizard.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod sys;

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::window::Color;
use tauri::{AppHandle, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

#[cfg(payload)]
const PAYLOAD: Option<&[u8]> = Some(include_bytes!(env!("RETIC_PAYLOAD")));
#[cfg(not(payload))]
const PAYLOAD: Option<&[u8]> = None;

const VERSION: &str = env!("RETIC_VERSION");
/// electron-builder's install GUID (`guid` in electron-builder.yml): the registry keys are named by it.
const GUID: &str = "45024e17-36a8-5a6e-a7ff-d917430386ad";
const APP_EXE: &str = "Retic.exe";
const INSTALL_DIR_NAME: &str = "Retic";
const SHORTCUT: &str = "Retic.lnk";

/// The embedded installer is running: the window must not close under it.
static INSTALLING: AtomicBool = AtomicBool::new(false);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    version: &'static str,
    installed: Option<Installed>,
    default_dir: String,
    /// Desktop shortcut checkbox: on for a first install, else as it was.
    shortcut: bool,
    demo: bool,
}

#[derive(Serialize)]
struct Installed {
    version: String,
    dir: String,
}

/// A per-user install, from NSIS's registry entries. A recorded folder without Retic in it
/// (drive letter changed, folder deleted) counts as not installed.
fn installed() -> Option<Installed> {
    let dir = sys::read_hkcu(&format!(r"Software\{GUID}"), "InstallLocation")?.trim_matches('"').to_string();
    let version = sys::read_hkcu(&format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{GUID}"), "DisplayVersion")
        .unwrap_or_default();
    Path::new(&dir).join(APP_EXE).is_file().then_some(Installed { version, dir })
}

fn desktop_shortcut() -> Option<PathBuf> {
    sys::desktop_dir().map(|d| d.join(SHORTCUT))
}

#[tauri::command]
fn info() -> Info {
    let installed = installed();
    let shortcut = installed.is_none() || desktop_shortcut().is_some_and(|p| p.exists());
    let default_dir = std::env::var_os("LOCALAPPDATA")
        .map(|d| Path::new(&d).join("Programs").join(INSTALL_DIR_NAME).display().to_string())
        .unwrap_or_default();
    Info { version: VERSION, installed, default_dir, shortcut, demo: PAYLOAD.is_none() }
}

/// Called once the page has painted, so the window never flashes blank.
#[tauri::command]
fn ready(window: WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

#[tauri::command]
fn minimize(window: WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// Choose the install folder; a folder not named Retic gets a Retic folder inside, like NSIS's Browse.
#[tauri::command]
async fn pick_folder(window: WebviewWindow, current: String) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title("选择安装位置").set_parent(&window);
    if let Some(parent) = Path::new(&current).parent().filter(|p| p.is_dir()) {
        dialog = dialog.set_directory(parent);
    }
    let mut dir = dialog.pick_folder().await?.path().to_path_buf();
    if !dir.file_name().is_some_and(|n| n.eq_ignore_ascii_case(INSTALL_DIR_NAME)) {
        dir.push(INSTALL_DIR_NAME);
    }
    Some(dir.display().to_string())
}

/// Run the embedded installer. No dir (update / reinstall): NSIS keeps the existing folder.
#[tauri::command]
async fn install(dir: Option<String>) -> Result<(), String> {
    INSTALLING.store(true, Ordering::SeqCst);
    let result = tauri::async_runtime::spawn_blocking(move || run_installer(dir.as_deref())).await;
    INSTALLING.store(false, Ordering::SeqCst);
    result.map_err(|e| e.to_string())?
}

fn run_installer(dir: Option<&str>) -> Result<(), String> {
    let Some(payload) = PAYLOAD else {
        // Demo build: wait, then report success.
        std::thread::sleep(Duration::from_millis(5000));
        return Ok(());
    };
    with_payload(payload, |exe| {
        let mut cmd = Command::new(exe);
        cmd.args(["/S", "/currentuser"]);
        // NSIS wants /D= last and unquoted even with spaces; Command::arg would quote it.
        if let Some(dir) = dir {
            cmd.raw_arg(format!("/D={dir}"));
        }
        match cmd.status().map_err(|e| format!("无法运行安装包：{e}"))?.code() {
            Some(0) => Ok(()),
            Some(code) => Err(format!("安装程序返回错误代码 {code}")),
            None => Err("安装程序意外退出".into()),
        }
    })
}

/// Write the embedded installer to a temp folder for `f`, then delete it.
fn with_payload<T>(payload: &[u8], f: impl FnOnce(&Path) -> Result<T, String>) -> Result<T, String> {
    let tmp = std::env::temp_dir().join(format!("ReticSetup-{}", std::process::id()));
    std::fs::create_dir_all(&tmp).map_err(|e| format!("无法创建临时文件夹：{e}"))?;
    let exe = tmp.join("retic-installer.exe");
    let result = std::fs::write(&exe, payload).map_err(|e| format!("无法解出安装包：{e}")).and_then(|()| f(&exe));
    let _ = std::fs::remove_dir_all(&tmp);
    result
}

/// Finish: launch Retic or just close. Unticked shortcut: remove the one NSIS created.
#[tauri::command]
fn finish(app: AppHandle, launch: bool, shortcut: bool) {
    if PAYLOAD.is_some() {
        if !shortcut && let Some(lnk) = desktop_shortcut() {
            let _ = std::fs::remove_file(lnk);
        }
        if launch && let Some(installed) = installed() {
            let dir = PathBuf::from(installed.dir);
            let _ = Command::new(dir.join(APP_EXE)).current_dir(dir).spawn();
        }
    }
    app.exit(0);
}

fn main() {
    if tauri::webview_version().is_err() {
        if let Some(payload) = PAYLOAD {
            let _ = with_payload(payload, |exe| Command::new(exe).status().map(|_| ()).map_err(|e| e.to_string()));
        }
        return;
    }

    tauri::Builder::default()
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Retic 安装程序")
                .inner_size(780.0, 460.0)
                .resizable(false)
                .maximizable(false)
                .decorations(false)
                .shadow(true)
                .center()
                .visible(false)
                .background_color(Color(16, 15, 15, 255))
                // WebView data in temp: the setup leaves no folder in %LOCALAPPDATA%.
                .data_directory(std::env::temp_dir().join("ReticSetup").join("WebView2"))
                .build()?;
            if let Ok(hwnd) = window.hwnd() {
                sys::round_corners(hwnd.0);
            }
            // A frameless window created hidden lays out as if it had a title bar until shown;
            // toggling maximizable refreshes the frame while hidden, so nothing jumps on show.
            let _ = window.set_maximizable(true);
            let _ = window.set_maximizable(false);
            // If the page never reports ready, show anyway after 3 s.
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(3));
                if !window.is_visible().unwrap_or(true) {
                    let _ = window.show();
                }
            });
            Ok(())
        })
        .on_window_event(|_, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && INSTALLING.load(Ordering::SeqCst)
            {
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![info, ready, minimize, quit, pick_folder, install, finish])
        .run(tauri::generate_context!())
        .expect("failed to start setup");
}
