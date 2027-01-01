//! The clipboard is the only way into a running script. We borrow it for a
//! moment and then put back exactly what was there.
use std::ptr::{null, null_mut};
use std::time::Duration;
use windows_sys::Win32::Foundation::{GlobalFree, HWND};
use windows_sys::Win32::Graphics::Gdi::{GetEnhMetaFileBits, SetEnhMetaFileBits};
use windows_sys::Win32::System::DataExchange::*;
use windows_sys::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock};
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, HWND_MESSAGE};

const TEXT: u32 = 13; // CF_UNICODETEXT
const METAFILE: u32 = 14; // CF_ENHMETAFILE

type Contents = Vec<(u32, Vec<u8>)>;

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain([0]).collect()
}

/// The open clipboard. Windows only takes data from a program with a window,
/// so this has one that is never shown.
struct Board(HWND);

impl Board {
    fn open() -> Option<Board> {
        unsafe {
            let window = CreateWindowExW(0, wide("STATIC").as_ptr(), null(), 0, 0, 0, 0, 0, HWND_MESSAGE, null_mut(), null_mut(), null());
            for _ in 0..50 {
                if OpenClipboard(window) != 0 {
                    return Some(Board(window));
                }
                std::thread::sleep(Duration::from_millis(10)); // another program has it
            }
            DestroyWindow(window);
            None
        }
    }

    fn get(&self, format: u32) -> Option<Vec<u8>> {
        unsafe {
            let data = GetClipboardData(format);
            if data.is_null() {
                return None;
            }
            if format == METAFILE {
                let mut bytes = vec![0u8; GetEnhMetaFileBits(data as _, 0, null_mut()) as usize];
                let n = GetEnhMetaFileBits(data as _, bytes.len() as u32, bytes.as_mut_ptr());
                return (n > 0).then_some(bytes);
            }
            let start = GlobalLock(data) as *const u8;
            if start.is_null() {
                return None;
            }
            let bytes = std::slice::from_raw_parts(start, GlobalSize(data)).to_vec();
            GlobalUnlock(data);
            Some(bytes)
        }
    }

    fn set(&self, format: u32, bytes: &[u8]) {
        unsafe {
            if format == METAFILE {
                SetClipboardData(format, SetEnhMetaFileBits(bytes.len() as u32, bytes.as_ptr()) as _);
                return;
            }
            let data = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            let start = GlobalLock(data) as *mut u8;
            if start.is_null() {
                return;
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), start, bytes.len());
            GlobalUnlock(data);
            if SetClipboardData(format, data).is_null() {
                GlobalFree(data);
            }
        }
    }

    fn text(&self) -> Option<String> {
        let units: Vec<u16> = self.get(TEXT)?.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
        Some(String::from_utf16_lossy(units.split(|u| *u == 0).next()?))
    }

    /// Everything on the clipboard, or nothing if some of it can't be copied.
    fn contents(&self) -> Option<Contents> {
        let (mut all, mut format, mut any) = (Vec::new(), 0, false);
        loop {
            format = unsafe { EnumClipboardFormats(format) };
            match format {
                0 => break,
                // Windows makes these again from others that are copied: bitmaps
                // and palettes from a DIB, and old metafiles from new ones.
                2 | 3 | 9 | 0x81..=0x8E => continue,
                // These mean something only to the program that put them there.
                0x80 | 0x200..=0x3FF => return None,
                _ => {
                    any = true;
                    all.extend(self.get(format).map(|bytes| (format, bytes)));
                }
            }
        }
        (!any || !all.is_empty()).then_some(all)
    }

    fn replace(&self, contents: &Contents) {
        unsafe { EmptyClipboard() };
        for (format, bytes) in contents {
            self.set(*format, bytes);
        }
    }
}

impl Drop for Board {
    fn drop(&mut self) {
        unsafe {
            CloseClipboard();
            DestroyWindow(self.0);
        }
    }
}

fn count() -> u32 {
    unsafe { GetClipboardSequenceNumber() }
}

fn text_data(text: &str) -> Vec<u8> {
    wide(text).iter().flat_map(|u| u.to_le_bytes()).collect()
}

pub struct Loan {
    saved: Contents,
    count: u32,
}

impl Loan {
    /// Puts a message on the clipboard, or fails if its contents can't be kept safe.
    pub fn take(message: &str) -> Result<Loan, &'static str> {
        let Some(board) = Board::open() else {
            return Err("Another program is using the clipboard, which changes travel through. Wait a moment, then try again.");
        };
        let Some(saved) = board.contents() else {
            return Err("Ravel can't keep what's on your clipboard safe while it sends the change. Paste it where you need it, copy some text instead, then try again.");
        };
        let mut ours = vec![(TEXT, text_data(message))];
        // Keeps this out of clipboard history and off other devices.
        for name in ["ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard"] {
            ours.push((unsafe { RegisterClipboardFormatW(wide(name).as_ptr()) }, vec![0; 4]));
        }
        board.replace(&ours);
        drop(board);
        Ok(Loan { saved, count: count() })
    }

    /// The panel's answer, if it has put one on the clipboard.
    pub fn answer(&mut self) -> Option<String> {
        if count() == self.count {
            return None;
        }
        let board = Board::open()?;
        let text = board.text()?;
        if !text.starts_with("@@IXS") {
            return None; // the user copied something; leave it alone
        }
        drop(board);
        self.count = count();
        Some(text)
    }
}

impl Drop for Loan {
    fn drop(&mut self) {
        if let Some(board) = Board::open() {
            if count() == self.count {
                board.replace(&self.saved);
            }
        }
    }
}

/// For the simulator in `tests/fake_windows.rs`, which shares this file.
#[allow(dead_code)]
pub fn read() -> Option<(u32, String)> {
    let board = Board::open()?;
    Some((count(), board.text().unwrap_or_default()))
}

#[allow(dead_code)]
pub fn write(text: &str) -> bool {
    Board::open().map(|board| board.replace(&vec![(TEXT, text_data(text))])).is_some()
}
