#!/bin/bash
# Makes the FileShift for Mac that people download: the last one, with the newest code in it, signed on a real Mac and checked.
# With UPLOAD=1 it takes the place of the old one on the release page; otherwise it is only tried here.
set -euo pipefail
V=$(ls code | sed -n 's/^fileshift-\(.*\)\.tar\.gz$/\1/p'); W=$(mktemp -d); mkdir -p out; A="$W/FileShift.app"
ditto -x -k dl/*Mac*.zip "$W"; tar -xzf "code/fileshift-$V.tar.gz" -C "$A/Contents/Resources/app"
plutil -replace CFBundleShortVersionString -string "$V" "$A/Contents/Info.plist"; plutil -replace CFBundleVersion -string "$V" "$A/Contents/Info.plist"
xattr -cr "$A"; codesign --force --deep --sign - "$A" 2>&1 | tail -2
codesign --verify --deep --strict "$A" && echo "signature: good"
Z="$PWD/out/FileShift-Mac-$V.zip"; ditto -c -k --sequesterRsrc --keepParent "$A" "$Z"
# what another Mac sees: the zip opened, with the mark that a browser puts on downloads
T=$(mktemp -d); ditto -x -k "$Z" "$T"; codesign --verify --deep --strict "$T/FileShift.app" && echo "after the zip: good"
xattr -w com.apple.quarantine "0081;00000000;Safari;" "$T/FileShift.app"; spctl -a -vv "$T/FileShift.app" 2>&1 | sed "s#$T/##" || true; xattr -dr com.apple.quarantine "$T/FileShift.app"
mkdir -p "$W/r"; E="$T/FileShift.app/Contents/MacOS/$(ls "$T/FileShift.app/Contents/MacOS" | head -1)"
SELFTEST="$PWD/test/selftest.cjs" FS_TEST_OUT="$W/r" FS_TEST_PROBE=1 "$E" --hidden >/dev/null 2>&1 & P=$!; for i in $(seq 60); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill -9 $P 2>/dev/null || true
grep -q '"done": true' "$W/r/result.json" && grep '"version"' "$W/r/result.json"
shasum -a 256 "$Z" | cut -d' ' -f1 | tee out/sha256.txt; stat -f %z "$Z" | tee -a out/sha256.txt
if [ "${UPLOAD:-}" = 1 ]; then R=$(gh release view --repo "$GITHUB_REPOSITORY" --json tagName -q .tagName); gh release upload "$R" "$Z" --clobber --repo "$GITHUB_REPOSITORY"; for o in $(gh release view "$R" --repo "$GITHUB_REPOSITORY" --json assets -q '.assets[].name' | grep -- '-Mac-' | grep -v "Mac-$V.zip"); do gh release delete-asset "$R" "$o" --yes --repo "$GITHUB_REPOSITORY"; done; echo uploaded; fi
rm -f "$Z"
