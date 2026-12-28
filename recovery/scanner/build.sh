#!/bin/sh
set -eu
cd "$(dirname "$0")"
app=../target/Scanner.app
mkdir -p "$app/Contents/MacOS"
cp Info.plist "$app/Contents/"
swiftc -O -swift-version 5 Scan.swift -o "$app/Contents/MacOS/Scan" -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
codesign --force --sign - "$app"
