//! Finding, opening and closing Instrument X.
use crate::config;
use std::path::{Path, PathBuf};
use windows_sys::Win32::Foundation::{CloseHandle, HWND, INVALID_HANDLE_VALUE, LPARAM};
use windows_sys::Win32::System::Diagnostics::ToolHelp::*;
use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
use windows_sys::Win32::UI::WindowsAndMessaging::*;
use windows_sys::core::BOOL;

fn same(a: &Path, b: &str) -> bool {
    a.to_string_lossy().replace('/', "\\").eq_ignore_ascii_case(&b.replace('/', "\\"))
}

/// People choose where to install it, so without an override it's known by name.
fn is_wanted(path: &Path) -> bool {
    let wanted = config::app_binary();
    if wanted.is_empty() { config::is_instrument_x(path) } else { same(path, &wanted) }
}

fn path_of(pid: u32) -> Option<PathBuf> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let mut name = vec![0u16; 32768];
        let mut length = name.len() as u32;
        let ok = QueryFullProcessImageNameW(process, 0, name.as_mut_ptr(), &mut length);
        CloseHandle(process);
        (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&name[..length as usize])))
    }
}

pub fn instrument_x() -> Option<u32> {
    unsafe {
        let list = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if list == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..std::mem::zeroed() };
        let (mut found, mut more) = (None, Process32FirstW(list, &mut entry));
        while more != 0 && found.is_none() {
            let pid = entry.th32ProcessID;
            if path_of(pid).is_some_and(|path| is_wanted(&path)) {
                found = Some(pid);
            }
            more = Process32NextW(list, &mut entry);
        }
        CloseHandle(list);
        found
    }
}

unsafe extern "system" fn close_if_owned(window: HWND, pid: LPARAM) -> BOOL {
    let mut owner = 0;
    unsafe {
        GetWindowThreadProcessId(window, &mut owner);
        if owner == pid as u32 && IsWindowVisible(window) != 0 && GetWindow(window, GW_OWNER).is_null() {
            PostMessageW(window, WM_CLOSE, 0, 0);
        }
    }
    1
}

unsafe extern "system" fn raise_if_owned(window: HWND, pid: LPARAM) -> BOOL {
    let mut owner = 0;
    unsafe {
        GetWindowThreadProcessId(window, &mut owner);
        if owner != pid as u32 || IsWindowVisible(window) == 0 || !GetWindow(window, GW_OWNER).is_null() {
            return 1;
        }
        if IsIconic(window) != 0 {
            ShowWindow(window, SW_RESTORE);
        }
        SetForegroundWindow(window);
    }
    0 // found it, so stop looking
}

/// Brings it to the front.
pub fn show() {
    if !config::hidden()
        && let Some(pid) = instrument_x()
    {
        unsafe { EnumWindows(Some(raise_if_owned), pid as LPARAM) };
    }
}

/// Asks it to quit as if the user had, so it can offer to save first.
pub fn ask_to_quit() {
    if let Some(pid) = instrument_x() {
        unsafe { EnumWindows(Some(close_if_owned), pid as LPARAM) };
    }
}
