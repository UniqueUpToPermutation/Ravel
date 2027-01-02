#!/bin/bash
# Builds dist/Ravel.app and a zip to share. On Windows (in Git Bash), a zip with Ravel.exe.
# Both come with Ravel.mcpb, which adds Ravel to the Claude app when opened.
# Set SIGN_ID="Developer ID Application: …" to sign for distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)

extension() { # PROGRAM PLATFORM: fills dist/extension, which then goes into Ravel.mcpb
  rm -rf dist/extension dist/Ravel.mcpb; mkdir -p dist/extension/server
  cp "$1" dist/extension/server/
  cp docs/icon.png dist/extension/icon.png
  sed -e "s/VERSION/$version/" -e "s/PLATFORM/$2/" assets/claude-extension.json > dist/extension/manifest.json
}

case $(uname) in MINGW*|MSYS*)
  # The last flag puts Microsoft's C library inside, so nothing else needs installing.
  export RUSTFLAGS="--remap-path-prefix=$(cygpath -w "$PWD")=. --remap-path-prefix=$(cygpath -w "$HOME")=~ -C target-feature=+crt-static"
  cargo build --release --locked --target x86_64-pc-windows-msvc
  folder=dist/Ravel
  rm -rf "$folder" dist/Ravel-*-windows.zip; mkdir -p "$folder"
  cp target/x86_64-pc-windows-msvc/release/ravel.exe "$folder/Ravel.exe"
  cp web/abcjs-LICENSE.md web/pitch-LICENSE.md web/piano-LICENSE.md piano/Transkun-LICENSE.md "$folder/"
  extension target/x86_64-pc-windows-msvc/release/ravel.exe win32
  /c/Windows/System32/tar.exe -a -c -f dist/extension.zip -C dist/extension manifest.json icon.png server
  mv dist/extension.zip "$folder/Ravel.mcpb"; rm -rf dist/extension
  /c/Windows/System32/tar.exe -a -c -f "dist/Ravel-$version-windows.zip" -C dist Ravel
  echo "Built dist/Ravel-$version-windows.zip"
  exit;;
esac
export MACOSX_DEPLOYMENT_TARGET=11.0
# Keep this computer's folder names out of the finished app.
export RUSTFLAGS="--remap-path-prefix=$PWD=. --remap-path-prefix=$HOME=~"
targets=(aarch64-apple-darwin)
# Intel Macs too, if that target is installed (rustup target add x86_64-apple-darwin).
if [ -d "$(rustc --print sysroot)/lib/rustlib/x86_64-apple-darwin" ]; then targets+=(x86_64-apple-darwin); fi
binaries=()
for target in "${targets[@]}"; do
  cargo build --release --locked --target "$target"
  binaries+=("target/$target/release/ravel")
done
app="dist/Ravel.app"
rm -rf "$app" dist/Ravel-*-macos.zip
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
lipo -create "${binaries[@]}" -output "$app/Contents/MacOS/ravel"
cp assets/icon.icns "$app/Contents/Resources/"
cp web/abcjs-LICENSE.md web/pitch-LICENSE.md web/piano-LICENSE.md piano/Transkun-LICENSE.md "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Ravel</string>
<key>CFBundleDisplayName</key><string>Ravel</string>
<key>CFBundleIdentifier</key><string>local.ravel</string>
<key>CFBundleExecutable</key><string>ravel</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.music</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSMicrophoneUsageDescription</key><string>Ravel listens while you record, to write down the notes you sing. The sound stays on this computer and is saved only if you choose to.</string>
</dict></plist>
P
extension "$app/Contents/MacOS/ravel" darwin
# A signed app may use the microphone only if it says so.
cat > dist/entitlements.plist <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>com.apple.security.device.audio-input</key><true/></dict></plist>
P
sign() { # FILE [OPTIONS]
  if [ -n "${SIGN_ID:-}" ]; then
    codesign --force --options runtime --timestamp --sign "$SIGN_ID" "${@:2}" "$1"
  else
    codesign --force --sign - "${@:2}" "$1"
  fi
}
sign dist/extension/server/ravel
ditto -c -k dist/extension dist/Ravel.mcpb
cp dist/Ravel.mcpb "$app/Contents/Resources/" # for the button that adds Ravel to the Claude app
sign "$app" --entitlements dist/entitlements.plist # last, as it covers everything inside
rm -rf dist/extension dist/entitlements.plist dist/zip; mkdir dist/zip
ditto "$app" dist/zip/Ravel.app; cp dist/Ravel.mcpb dist/zip/
ditto -c -k dist/zip "dist/Ravel-$version-macos.zip"; rm -rf dist/zip
echo "Built $app and dist/Ravel.mcpb for: ${targets[*]}"
