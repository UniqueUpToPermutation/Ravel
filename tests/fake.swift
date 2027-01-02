// A stand-in Instrument X app. Runs fake.js and joins it to a private test
// clipboard, so tests never touch the real app, project or clipboard.
import AppKit
let dir = URL(fileURLWithPath: Bundle.main.bundlePath).deletingLastPathComponent().path
func file(_ name: String) -> String? { try? String(contentsOfFile: dir + "/" + name, encoding: .utf8) }
let settings = (file("settings.txt") ?? "").split(separator: "\n").map(String.init) // node, fake.js, lifetime
let board = NSPasteboard(name: .init("local.ravel." + (dir as NSString).lastPathComponent))
var seen = -1
let node = Process()
node.executableURL = URL(fileURLWithPath: settings[0])
node.arguments = [settings[1]]
node.environment = ["T": dir, "S": dir + "/scripts", "LV": "1"]
class Delegate: NSObject, NSApplicationDelegate {
  func applicationDidFinishLaunching(_ n: Notification) {
    try! node.run()
    Timer.scheduledTimer(withTimeInterval: 0.02, repeats: true) { _ in
      if board.changeCount != seen {
        let count = board.changeCount, text = board.string(forType: .string) ?? ""
        if !text.isEmpty { seen = count } // empty may mean half written, so look again
        try? text.write(toFile: dir + "/clip.txt", atomically: true, encoding: .utf8)
      }
      if let out = file("out.txt") {
        try? FileManager.default.removeItem(atPath: dir + "/out.txt")
        board.clearContents()
        board.setString(out, forType: .string)
      }
    }
    Timer.scheduledTimer(withTimeInterval: Double(settings[2])!, repeats: false) { _ in NSApp.terminate(nil) }
  }
  func applicationWillTerminate(_ n: Notification) { node.terminate() }
}
// Without a window, macOS would slow this app and its timers down.
let awake = ProcessInfo.processInfo.beginActivity(options: .userInitiated, reason: "Running a check")
let delegate = Delegate()
NSApplication.shared.setActivationPolicy(.accessory)
NSApp.delegate = delegate
NSApp.run()
