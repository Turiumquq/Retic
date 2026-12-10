//! The few Windows calls the setup needs: read the registry, find the desktop, round the frameless window.

use std::ffi::c_void;
use std::path::PathBuf;
use std::ptr::null_mut;

use windows_sys::Win32::Graphics::Dwm::{DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DwmSetWindowAttribute};
use windows_sys::Win32::System::Com::CoTaskMemFree;
use windows_sys::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_SZ, RegGetValueW};
use windows_sys::Win32::UI::Shell::{FOLDERID_Desktop, SHGetKnownFolderPath};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

/// A string value under HKEY_CURRENT_USER, or None.
pub fn read_hkcu(key: &str, value: &str) -> Option<String> {
    let (key, value) = (wide(key), wide(value));
    let mut bytes = 0u32;
    let read = |buf: *mut c_void, bytes: &mut u32| unsafe {
        RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr(), RRF_RT_REG_SZ, null_mut(), buf, bytes)
    };
    if read(null_mut(), &mut bytes) != 0 {
        return None;
    }
    let mut buf = vec![0u16; (bytes as usize).div_ceil(2)];
    if read(buf.as_mut_ptr().cast(), &mut bytes) != 0 {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..len]))
}

/// The user's desktop folder (right even when OneDrive has taken it over).
pub fn desktop_dir() -> Option<PathBuf> {
    let mut path = null_mut();
    if unsafe { SHGetKnownFolderPath(&FOLDERID_Desktop, 0, null_mut(), &mut path) } < 0 {
        unsafe { CoTaskMemFree(path.cast()) };
        return None;
    }
    let len = (0..).take_while(|&i| unsafe { *path.add(i) } != 0).count();
    let dir = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(path, len) });
    unsafe { CoTaskMemFree(path.cast()) };
    Some(PathBuf::from(dir))
}

/// Rounded corners for the frameless window on Windows 11 (a no-op on Windows 10).
pub fn round_corners(hwnd: *mut c_void) {
    let pref = DWMWCP_ROUND;
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&raw const pref).cast(),
            size_of_val(&pref) as u32,
        )
    };
}
