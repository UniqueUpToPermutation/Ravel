#!/bin/bash
# Builds dist/Sheet Music.app and a zip to share.
# Set SIGN_ID="Developer ID Application: …" to sign for distribution.
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
export MACOSX_DEPLOYMENT_TARGET=11.0
# Keep this computer's folder names out of the finished app.
export RUSTFLAGS="--remap-path-prefix=$PWD=. --remap-path-prefix=$HOME=~"
targets=(aarch64-apple-darwin)
# Intel Macs too, if that target is installed (rustup target add x86_64-apple-darwin).
if [ -d "$(rustc --print sysroot)/lib/rustlib/x86_64-apple-darwin" ]; then targets+=(x86_64-apple-darwin); fi
binaries=()
for target in "${targets[@]}"; do
  cargo build --release --locked --target "$target"
  binaries+=("target/$target/release/sheet-music")
done
app="dist/Sheet Music.app"
rm -rf "$app" dist/Sheet-Music-*.zip
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
lipo -create "${binaries[@]}" -output "$app/Contents/MacOS/sheet-music"
cp assets/icon.icns "$app/Contents/Resources/"
cp web/abcjs-LICENSE.md "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Sheet Music</string>
<key>CFBundleDisplayName</key><string>Sheet Music</string>
<key>CFBundleIdentifier</key><string>local.sheet-music-app</string>
<key>CFBundleExecutable</key><string>sheet-music</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>11.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.music</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
P
if [ -n "${SIGN_ID:-}" ]; then
  codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$app"
else
  codesign --force --sign - "$app"
fi
ditto -c -k --keepParent "$app" "dist/Sheet-Music-$version.zip"
echo "Built $app for: ${targets[*]}"
