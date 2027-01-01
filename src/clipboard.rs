//! The clipboard is the only way into a running script. We borrow it for a
//! moment and then put back exactly what was there.
use crate::config;
use objc2::rc::Retained;
use objc2::runtime::ProtocolObject;
use objc2_app_kit::{NSPasteboard, NSPasteboardItem, NSPasteboardWriting};
use objc2_foundation::{NSArray, NSString, ns_string};

pub struct Loan {
    board: Retained<NSPasteboard>,
    saved: Vec<Retained<NSPasteboardItem>>,
    count: isize,
}

fn board() -> Retained<NSPasteboard> {
    let name = config::clipboard_name();
    if name.is_empty() {
        NSPasteboard::generalPasteboard()
    } else {
        NSPasteboard::pasteboardWithName(&NSString::from_str(&name))
    }
}

fn write(board: &NSPasteboard, items: &[Retained<NSPasteboardItem>]) -> isize {
    board.clearContents();
    if !items.is_empty() {
        let items: Vec<_> = items.iter().map(|i| ProtocolObject::from_ref(&**i) as &ProtocolObject<dyn NSPasteboardWriting>).collect();
        board.writeObjects(&NSArray::from_slice(&items));
    }
    board.changeCount()
}

impl Loan {
    /// Puts a message on the clipboard, or fails if its contents can't be kept safe.
    pub fn take(message: &str) -> Result<Loan, &'static str> {
        let board = board();
        let mut saved = Vec::new();
        for item in board.pasteboardItems().iter().flat_map(|items| items.iter()) {
            let (copy, mut any) = (NSPasteboardItem::new(), false);
            for kind in item.types().iter() {
                if let Some(data) = item.dataForType(&kind) {
                    any |= copy.setData_forType(&data, &kind);
                }
            }
            if !any {
                return Err("macOS isn't letting Sheet Music keep your clipboard safe while it sends the change. Allow it in System Settings > Privacy & Security > Paste from Other Apps.");
            }
            saved.push(copy);
        }
        let item = NSPasteboardItem::new();
        item.setString_forType(&NSString::from_str(message), ns_string!("public.utf8-plain-text"));
        // Asks clipboard history apps to ignore this.
        item.setString_forType(ns_string!(""), ns_string!("org.nspasteboard.TransientType"));
        let count = write(&board, &[item]);
        Ok(Loan { board, saved, count })
    }

    /// The panel's answer, if it has put one on the clipboard.
    pub fn answer(&mut self) -> Option<String> {
        let count = self.board.changeCount();
        if count == self.count {
            return None;
        }
        let text = self.board.stringForType(ns_string!("public.utf8-plain-text"))?.to_string();
        if !text.starts_with("@@IXS") {
            return None; // the user copied something; leave it alone
        }
        self.count = count;
        Some(text)
    }
}

impl Drop for Loan {
    fn drop(&mut self) {
        if self.board.changeCount() == self.count {
            write(&self.board, &self.saved);
        }
    }
}
