#!/bin/sh
set -eu
root="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
temporary="$(mktemp -d)"
iconset="$temporary/PCAnywhere.iconset"
mkdir -p "$iconset"
trap 'rm -rf "$temporary"' EXIT
sips -s format png --resampleHeightWidth 16 16 "$root/public/icon-512.png" --out "$iconset/icon_16x16.png" >/dev/null
sips -s format png --resampleHeightWidth 32 32 "$root/public/icon-512.png" --out "$iconset/icon_16x16@2x.png" >/dev/null
sips -s format png --resampleHeightWidth 32 32 "$root/public/icon-512.png" --out "$iconset/icon_32x32.png" >/dev/null
sips -s format png --resampleHeightWidth 64 64 "$root/public/icon-512.png" --out "$iconset/icon_32x32@2x.png" >/dev/null
sips -s format png --resampleHeightWidth 128 128 "$root/public/icon-512.png" --out "$iconset/icon_128x128.png" >/dev/null
sips -s format png --resampleHeightWidth 256 256 "$root/public/icon-512.png" --out "$iconset/icon_128x128@2x.png" >/dev/null
sips -s format png --resampleHeightWidth 256 256 "$root/public/icon-512.png" --out "$iconset/icon_256x256.png" >/dev/null
sips -s format png --resampleHeightWidth 512 512 "$root/public/icon-512.png" --out "$iconset/icon_256x256@2x.png" >/dev/null
sips -s format png --resampleHeightWidth 512 512 "$root/public/icon-512.png" --out "$iconset/icon_512x512.png" >/dev/null
sips -s format png --resampleHeightWidth 1024 1024 "$root/public/icon-512.png" --out "$iconset/icon_512x512@2x.png" >/dev/null
iconutil -c icns -o "$root/public/icon.icns" "$iconset"
