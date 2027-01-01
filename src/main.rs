//! Live, editable sheet music for Dreamtonics Instrument X.
#[cfg(not(target_os = "macos"))]
compile_error!("Only macOS is supported so far.");

mod clipboard;
mod config;
mod frames;
mod holder;
mod link;
mod process;

use link::Link;
use muda::{AboutMetadata, Menu, PredefinedMenuItem as Item, Submenu};
use serde_json::{Value, json};
use std::borrow::Cow;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::{WebViewBuilder, http::Response};

const PANEL: &str = include_str!("../panel/SheetMusicPanel.js");

enum Task {
    Tell(Value),
    Reply(Value, Value),
    Print,
    Quit,
}

fn page(path: &str) -> Response<Cow<'static, [u8]>> {
    let (kind, body): (&str, &'static [u8]) = match path {
        "/" => ("text/html; charset=utf-8", include_bytes!("../web/index.html")),
        "/score.js" => ("text/javascript", include_bytes!("../web/score.js")),
        "/editor.js" => ("text/javascript", include_bytes!("../web/editor.js")),
        "/transport.js" => ("text/javascript", include_bytes!("../web/transport.js")),
        "/abcjs-basic-min.js" => ("text/javascript", include_bytes!("../web/abcjs-basic-min.js")),
        _ => return Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap(),
    };
    Response::builder().header("Content-Type", kind).body(Cow::Borrowed(body)).unwrap()
}

/// Keeps the panel script in Instrument X's scripts folder up to date.
fn install_panel() -> Option<&'static str> {
    let folder = config::scripts_folder();
    if !folder.is_dir() {
        return Some("Instrument X's scripts folder wasn't found. Open Instrument X once, then reopen Sheet Music.");
    }
    let file = folder.join("SheetMusicPanel.js");
    if std::fs::read(&file).is_ok_and(|old| old == PANEL.as_bytes()) {
        return None;
    }
    match std::fs::write(&file, PANEL) {
        Err(_) => Some("The Sheet Music panel couldn't be added to Instrument X's scripts folder."),
        Ok(()) if process::instrument_x().is_some() => {
            Some("The Sheet Music panel was updated. In Instrument X's script menu choose Rescan to use it.")
        }
        Ok(()) => None,
    }
}

fn main() {
    if std::env::args().any(|a| a == "--holder") {
        if let Err(e) = holder::run() {
            eprintln!("{e}");
        }
        return;
    }

    let notice = install_panel();
    let events = EventLoopBuilder::<Task>::with_user_event().build();
    let about = AboutMetadata { version: Some(env!("CARGO_PKG_VERSION").into()), ..Default::default() };
    // No Undo or Select All here: the page handles those keys itself.
    let menu = Menu::with_items(&[
        &Submenu::with_items("Sheet Music", true, &[
            &Item::about(None, Some(about)), &Item::separator(), &Item::hide(None), &Item::hide_others(None),
            &Item::separator(), &Item::quit(None),
        ]).unwrap(),
        &Submenu::with_items("Edit", true, &[&Item::copy(None), &Item::paste(None)]).unwrap(),
        &Submenu::with_items("Window", true, &[&Item::minimize(None), &Item::fullscreen(None), &Item::close_window(None)]).unwrap(),
    ]).unwrap();
    menu.init_for_nsapp();

    let test = cfg!(debug_assertions).then(|| std::env::var("SHEET_MUSIC_TEST").ok()).flatten();
    let window = WindowBuilder::new()
        .with_title("Sheet Music")
        .with_inner_size(LogicalSize::new(1320.0, 900.0))
        .with_min_inner_size(LogicalSize::new(640.0, 420.0))
        .with_focused(test.is_none())
        .build(&events)
        .expect("could not open a window");

    let teller = events.create_proxy();
    let link = Link::start(move |message| drop(teller.send_event(Task::Tell(message))));
    let proxy = events.create_proxy();
    let webview = WebViewBuilder::new()
        .with_custom_protocol("sheetmusic".into(), |_, request| page(request.uri().path()))
        .with_navigation_handler(|url| url.starts_with("sheetmusic:"))
        .with_ipc_handler(move |request| {
            let Ok(message) = serde_json::from_str::<Value>(request.body()) else { return };
            match message["do"].as_str() {
                Some("ready") => {
                    link.replay();
                    if let Some(text) = notice {
                        let _ = proxy.send_event(Task::Tell(json!({ "t": "notice", "text": text })));
                    }
                }
                Some("edit") => {
                    let (link, proxy) = (link.clone(), proxy.clone());
                    std::thread::spawn(move || {
                        let result = link.edit(message["ops"].clone());
                        let _ = proxy.send_event(Task::Reply(message["id"].clone(), result));
                    });
                }
                Some("refresh") => {
                    let link = link.clone();
                    std::thread::spawn(move || link.refresh());
                }
                Some("open") => link.open(),
                Some("relaunch") => link.relaunch(),
                Some("print") => drop(proxy.send_event(Task::Print)),
                Some("log") if cfg!(debug_assertions) => println!("{}", message["text"].as_str().unwrap_or("")),
                Some("quit") if cfg!(debug_assertions) => drop(proxy.send_event(Task::Quit)),
                _ => {}
            }
        })
        .with_initialization_script(test.and_then(|f| std::fs::read_to_string(f).ok()).unwrap_or_default())
        .with_url("sheetmusic://localhost/")
        .build(&window)
        .expect("could not show the page");

    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Task::Tell(message)) => {
                let _ = webview.evaluate_script(&format!("window.Transport&&Transport.receive({message})"));
            }
            Event::UserEvent(Task::Reply(id, result)) => {
                let _ = webview.evaluate_script(&format!("Transport.reply({id},{result})"));
            }
            Event::UserEvent(Task::Print) => drop(webview.print()),
            Event::UserEvent(Task::Quit) | Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                *flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
}
