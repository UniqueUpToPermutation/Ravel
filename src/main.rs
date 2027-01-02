//! Live, editable sheet music for Dreamtonics Instrument X.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]
#[cfg(not(any(target_os = "macos", windows)))]
compile_error!("Only macOS and Windows are supported so far.");

mod chat;
mod claude;
#[cfg_attr(windows, path = "clipboard_windows.rs")]
mod clipboard;
mod config;
mod export;
mod frames;
mod holder;
mod ideas;
mod link;
mod piano;
#[cfg_attr(windows, path = "process_windows.rs")]
mod process;

use link::Link;
use serde_json::{Value, json};
use std::borrow::Cow;
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::{PermissionKind, PermissionResponse, WebContext, WebViewBuilder, http::Response};

const PANEL: &str = include_str!("../panel/RavelPanel.js");

// macOS gives the web view a microphone only if the program says what for. Ravel.app says so in its Info.plist;
// a copy run from its source code has no such file, so it carries one inside. It has no bundle id on purpose:
// with one, the web view might keep its settings elsewhere, or share them with Ravel.app.
#[cfg(all(target_os = "macos", debug_assertions))]
#[used]
#[unsafe(link_section = "__TEXT,__info_plist")]
static INFO: [u8; include_bytes!("../assets/source-Info.plist").len()] = *include_bytes!("../assets/source-Info.plist");

enum Task {
    Tell(Value),
    Reply(Value, Value),
    Print,
    /// The page's question, the file's name, its kind and ending, and what goes into it.
    Save(Value, String, (&'static str, &'static str), Vec<u8>),
    Picture(String),
    Quit,
}

fn page(path: &str) -> Response<Cow<'static, [u8]>> {
    let (kind, body): (&str, &'static [u8]) = match path {
        "/" => ("text/html; charset=utf-8", include_bytes!("../web/index.html")),
        "/score.js" => ("text/javascript", include_bytes!("../web/score.js")),
        "/musicxml.js" => ("text/javascript", include_bytes!("../web/musicxml.js")),
        "/harmony.js" => ("text/javascript", include_bytes!("../web/harmony.js")),
        "/tape.js" => ("text/javascript", include_bytes!("../web/tape.js")),
        "/listen.js" => ("text/javascript", include_bytes!("../web/listen.js")),
        "/capture.js" => ("text/javascript", include_bytes!("../web/capture.js")),
        "/pitch.js" => ("text/javascript", include_bytes!("../web/pitch.js")),
        "/pitch-weights.js" => ("text/javascript", include_bytes!("../web/pitch-weights.js")),
        "/rhythm.js" => ("text/javascript", include_bytes!("../web/rhythm.js")),
        "/numerals.js" => ("text/javascript", include_bytes!("../web/numerals.js")),
        "/reduction.js" => ("text/javascript", include_bytes!("../web/reduction.js")),
        "/staves.js" => ("text/javascript", include_bytes!("../web/staves.js")),
        "/claude.js" => ("text/javascript", include_bytes!("../web/claude.js")),
        "/writing.js" => ("text/javascript", include_bytes!("../web/writing.js")),
        "/conducting.js" => ("text/javascript", include_bytes!("../web/conducting.js")),
        "/chat.js" => ("text/javascript", include_bytes!("../web/chat.js")),
        "/settings.js" => ("text/javascript", include_bytes!("../web/settings.js")),
        "/instruments.js" => ("text/javascript", include_bytes!("../web/instruments.js")),
        "/editor.js" => ("text/javascript", include_bytes!("../web/editor.js")),
        "/sketch.js" => ("text/javascript", include_bytes!("../web/sketch.js")),
        "/ideas.js" => ("text/javascript", include_bytes!("../web/ideas.js")),
        "/laid.js" => ("text/javascript", include_bytes!("../web/laid.js")),
        "/piano.pack" => ("application/octet-stream", include_bytes!("../web/piano.pack")),
        "/devices.js" => ("text/javascript", include_bytes!("../web/devices.js")),
        "/sound.js" => ("text/javascript", include_bytes!("../web/sound.js")),
        "/transport.js" => ("text/javascript", include_bytes!("../web/transport.js")),
        "/abcjs-basic-min.js" => ("text/javascript", include_bytes!("../web/abcjs-basic-min.js")),
        _ => return Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap(),
    };
    Response::builder().header("Content-Type", kind).body(Cow::Borrowed(body)).unwrap()
}

/// What the page asks for: its own files, or the recording of an idea.
fn serve(path: &str, ideas: &ideas::Ideas) -> Response<Cow<'static, [u8]>> {
    match path.strip_prefix("/recording/").and_then(|id| ideas.recording(id)) {
        Some((kind, body)) => Response::builder().header("Content-Type", kind).body(Cow::Owned(body)).unwrap(),
        None => page(path),
    }
}

/// Keeps the panel script in Instrument X's scripts folder up to date.
fn install_panel() -> Option<&'static str> {
    let folder = config::scripts_folder();
    if !folder.is_dir() {
        return Some("Instrument X's scripts folder wasn't found. Open Instrument X once, then reopen Ravel.");
    }
    // The panel's name before the app was called Ravel. With both in place, every
    // edit would be made twice.
    let old = folder.join("SheetMusicPanel.js");
    if std::fs::read(&old).is_ok_and(|text| text.starts_with(b"// Sheet Music side panel")) && std::fs::remove_file(&old).is_err() {
        return Some("The old Sheet Music panel couldn't be removed. Delete SheetMusicPanel.js from Instrument X's scripts folder, then reopen Ravel.");
    }
    let file = folder.join("RavelPanel.js");
    if std::fs::read(&file).is_ok_and(|old| old == PANEL.as_bytes()) {
        return None;
    }
    match std::fs::write(&file, PANEL) {
        Err(_) => Some("The Ravel panel couldn't be added to Instrument X's scripts folder."),
        Ok(()) if process::instrument_x().is_some() => {
            Some("The Ravel panel was updated. In Instrument X's script menu choose Rescan to use it.")
        }
        Ok(()) => None,
    }
}

/// macOS slows timers down in hidden pages and in apps without a window ("App Nap"), which
/// would stall tests. The switches are private, so release builds leave them out.
#[cfg(all(target_os = "macos", debug_assertions))]
fn keep_awake(webview: &wry::WebView) {
    use objc2::{msg_send, sel};
    use objc2_foundation::{NSActivityOptions, NSProcessInfo, ns_string};
    use wry::WebViewExtMacOS;
    // Lasts until the app quits, as nothing ends it.
    std::mem::forget(NSProcessInfo::processInfo().beginActivityWithOptions_reason(NSActivityOptions::UserInitiated, ns_string!("Running a check")));
    let settings = unsafe { webview.webview().configuration().preferences() };
    let can = |switch| -> bool { unsafe { msg_send![&settings, respondsToSelector: switch] } };
    if can(sel!(_setHiddenPageDOMTimerThrottlingEnabled:)) {
        let _: () = unsafe { msg_send![&settings, _setHiddenPageDOMTimerThrottlingEnabled: false] };
    }
    if can(sel!(_setPageVisibilityBasedProcessSuppressionEnabled:)) {
        let _: () = unsafe { msg_send![&settings, _setPageVisibilityBasedProcessSuppressionEnabled: false] };
    }
}

/// Saves what the page looks like, even with its window hidden. For tests only.
#[cfg(target_os = "macos")]
fn picture(webview: &wry::WebView, file: String) {
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{MainThreadMarker, NSDictionary, NSError, NSNumber};
    use objc2_web_kit::WKSnapshotConfiguration;
    use wry::WebViewExtMacOS;
    let page = webview.webview();
    let done = block2::RcBlock::new(move |image: *mut NSImage, _: *mut NSError| {
        let png = unsafe { image.as_ref() }
            .and_then(|i| i.TIFFRepresentation())
            .and_then(|t| NSBitmapImageRep::imageRepWithData(&t))
            .and_then(|r| unsafe { r.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) });
        match png {
            Some(png) => drop(std::fs::write(&file, png.to_vec())),
            None => println!("no picture"),
        }
    });
    // Twice as many dots as points, so pictures are sharp on any screen.
    let size = unsafe { WKSnapshotConfiguration::new(MainThreadMarker::new().unwrap()) };
    unsafe { size.setSnapshotWidth(Some(&NSNumber::new_f64(page.frame().size.width * 2.0))) };
    unsafe { page.takeSnapshotWithConfiguration_completionHandler(Some(&size), &done) };
}

#[cfg(windows)]
fn picture(_: &wry::WebView, _: String) {
    println!("Pictures only work on macOS so far.");
}

/// The menu must be kept, as its items stop working once it is dropped.
#[cfg(target_os = "macos")]
fn add_menu(proxy: tao::event_loop::EventLoopProxy<Task>) -> muda::Menu {
    use muda::{accelerator::{Accelerator, Code, Modifiers}, AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem as Item, Submenu};
    let about = AboutMetadata { version: Some(env!("CARGO_PKG_VERSION").into()), ..Default::default() };
    let settings = MenuItem::with_id("settings", "Settings…", true, Some(Accelerator::new(Modifiers::META, Code::Comma)));
    MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |e: MenuEvent| {
        if e.id == "settings" {
            let _ = proxy.send_event(Task::Tell(json!({ "t": "settings" })));
        }
    })));
    // No Undo or Select All here: the page handles those keys itself.
    let menu = Menu::with_items(&[
        &Submenu::with_items("Ravel", true, &[
            &Item::about(None, Some(about)), &Item::separator(), &settings, &Item::separator(), &Item::hide(None), &Item::hide_others(None),
            &Item::separator(), &Item::quit(None),
        ]).unwrap(),
        &Submenu::with_items("Edit", true, &[&Item::copy(None), &Item::paste(None)]).unwrap(),
        &Submenu::with_items("Window", true, &[&Item::minimize(None), &Item::fullscreen(None), &Item::close_window(None)]).unwrap(),
    ]).unwrap();
    menu.init_for_nsapp();
    menu
}

fn main() {
    if std::env::args().any(|a| a == "--holder") {
        if let Err(e) = holder::run() {
            eprintln!("{e}");
        }
        return;
    }
    // Claude's app starts this. It opens no window and installs nothing.
    if std::env::args().any(|a| a == "--mcp") {
        return claude::run();
    }

    let notice = install_panel();
    #[cfg(windows)]
    let notice = notice.or_else(|| {
        (process::instrument_x().is_none() && config::app_file().is_none())
            .then_some("Ravel couldn't find Instrument X on this computer. Open Instrument X yourself and Ravel will connect to it.")
    });
    #[allow(unused_mut)]
    let mut events = EventLoopBuilder::<Task>::with_user_event().build();
    #[cfg(target_os = "macos")]
    if config::hidden() {
        use tao::platform::macos::{ActivationPolicy, EventLoopExtMacOS};
        events.set_activation_policy(ActivationPolicy::Prohibited);
    }
    #[cfg(target_os = "macos")]
    let _menu = add_menu(events.create_proxy());

    let test = cfg!(debug_assertions).then(|| std::env::var("RAVEL_TEST").ok()).flatten();
    let window = WindowBuilder::new()
        .with_title("Ravel")
        .with_inner_size(LogicalSize::new(1320.0, 900.0))
        .with_min_inner_size(LogicalSize::new(640.0, 420.0))
        .with_visible(!config::hidden())
        .with_focused(!config::hidden())
        .build(&events)
        .expect("could not open a window");

    let teller = events.create_proxy();
    let link = Link::start(move |message| drop(teller.send_event(Task::Tell(message))));
    let asker = events.create_proxy();
    let door = claude::Door::open(move |request| drop(asker.send_event(Task::Tell(request))));
    let talker = events.create_proxy();
    let chat = chat::Chat::new(move |message| drop(talker.send_event(Task::Tell(message))));
    let conversation = chat.clone();
    let player = events.create_proxy();
    let piano = piano::Piano::new(move |message| drop(player.send_event(Task::Tell(message))));
    let ideas = std::sync::Arc::new(ideas::Ideas::new(config::ideas_folder()));
    let recordings = ideas.clone();
    let sound = std::cell::RefCell::new(Vec::new()); // a recording on its way to a file
    let saver = events.create_proxy();
    let proxy = events.create_proxy();
    // Windows would otherwise put the page's own files next to the program.
    let mut context = WebContext::new(if cfg!(windows) { std::env::var_os("LOCALAPPDATA").map(|f| std::path::Path::new(&f).join("Ravel")) } else { None });
    let builder = WebViewBuilder::new_with_web_context(&mut context);
    #[cfg(windows)]
    let builder = {
        use wry::WebViewBuilderExtWindows;
        builder.with_browser_accelerator_keys(false) // such as F5, which would reload the page
    };
    let webview = builder
        .with_incognito(test.is_some()) // tests start without saved settings
        .with_custom_protocol("ravel".into(), move |_, request| serve(request.uri().path(), &recordings))
        // The page is Ravel's own. The system still asks the user about the microphone.
        .with_permission_handler(|kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Deny,
        })
        .with_navigation_handler(|url| url.starts_with("ravel:") || (cfg!(windows) && url.starts_with("http://ravel.localhost/")))
        .with_ipc_handler(move |request| {
            let Ok(message) = serde_json::from_str::<Value>(request.body()) else { return };
            match message["do"].as_str() {
                Some("ready") => {
                    link.replay();
                    door.replay();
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
                Some("ideas") => {
                    // In turn, so that an older version never lands on a newer one.
                    drop(proxy.send_event(Task::Reply(message["id"].clone(), ideas.answer(&message))))
                }
                Some("ideas-folder") => drop(std::thread::spawn(|| {
                    let _ = std::fs::create_dir_all(config::ideas_folder());
                    chat::open(config::ideas_folder())
                })),
                Some("piano") => piano.answer(&message),
                Some("claude") => door.answer(&message),
                Some("chat-say") => {
                    let chat = chat.clone();
                    std::thread::spawn(move || chat.say(message["run"].as_u64().unwrap_or(0), message["text"].as_str().unwrap_or("")));
                }
                Some("chat-stop") => chat.stop(),
                Some("chat-end") => chat.end(),
                Some("chat-help") => drop(std::thread::spawn(chat::help)),
                Some(what @ ("chat-app" | "chat-add")) => {
                    let (proxy, add) = (proxy.clone(), what == "chat-add");
                    std::thread::spawn(move || {
                        let text = message["text"].as_str().unwrap_or("");
                        proxy.send_event(Task::Tell(if add { chat::add_to_app() } else { chat::new_chat(text) }))
                    });
                }
                Some("open") => link.open(),
                Some("show") => process::show(),
                Some("relaunch") => link.relaunch(),
                Some("print") => drop(proxy.send_event(Task::Print)),
                Some("export") => {
                    let (name, text) = (message["name"].as_str().unwrap_or("Untitled.musicxml"), message["text"].as_str().unwrap_or(""));
                    drop(proxy.send_event(Task::Save(message["id"].clone(), name.into(), ("MusicXML", "musicxml"), text.into())))
                }
                Some("save-sound") => {
                    let (id, name) = (message["id"].clone(), message["name"].as_str().unwrap_or("Ravel recording.wav"));
                    let task = match export::collect(&mut sound.borrow_mut(), &message) {
                        Ok(Some(whole)) => Task::Save(id, name.into(), ("WAV audio", "wav"), whole),
                        Ok(None) => Task::Reply(id, json!({ "ok": true })),
                        Err(reason) => Task::Reply(id, reason),
                    };
                    drop(proxy.send_event(task))
                }
                Some("log") if cfg!(debug_assertions) => println!("{}", message["text"].as_str().unwrap_or("")),
                Some("picture") if cfg!(debug_assertions) => {
                    drop(proxy.send_event(Task::Picture(message["file"].as_str().unwrap_or("").into())))
                }
                Some("quit") if cfg!(debug_assertions) => drop(proxy.send_event(Task::Quit)),
                _ => {}
            }
        })
        .with_initialization_script(test.and_then(|f| std::fs::read_to_string(f).ok()).unwrap_or_default())
        .with_url("ravel://localhost/")
        .build(&window)
        .expect("could not show the page");
    #[cfg(all(target_os = "macos", debug_assertions))]
    if config::hidden() {
        keep_awake(&webview);
    }

    events.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Task::Tell(message)) => {
                let _ = webview.evaluate_script(&format!("window.Transport&&Transport.receive({message})"));
            }
            Event::UserEvent(Task::Reply(id, result)) => {
                let _ = webview.evaluate_script(&format!("Transport.reply({id},{result})"));
            }
            Event::UserEvent(Task::Picture(file)) => picture(&webview, file),
            Event::UserEvent(Task::Save(id, name, kind, data)) => {
                let saver = saver.clone();
                export::save(&window, &name, kind, data, move |result| drop(saver.send_event(Task::Reply(id, result))));
            }
            Event::UserEvent(Task::Print) => drop(webview.print()),
            Event::UserEvent(Task::Quit) | Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                conversation.end();
                *flow = ControlFlow::Exit;
            }
            _ => {}
        }
    });
}
