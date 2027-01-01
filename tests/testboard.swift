// testboard <name> [text]: reads or sets a private test clipboard.
import AppKit
let args = CommandLine.arguments, board = NSPasteboard(name: .init("local.sheetmusic." + args[1]))
if args.count > 2 { board.clearContents(); board.setString(args[2], forType: .string) } else { print(board.string(forType: .string) ?? "") }
