#!/usr/bin/env bash
# Builds the signed APK with nothing but the command-line Android tools (no Android Studio, no Gradle).
#   PLATFORM  android.jar to compile against (API 35)
#   RESLIB    android.jar to link resources against; only needed when your aapt2 is too old to read
#             the API 35 one, in which case the API 34 one does the same job
set -euo pipefail
cd "$(dirname "$0")"
VERSION_CODE=${VERSION_CODE:-5}
VERSION_NAME=${VERSION_NAME:-1.3.1}
OUT=${OUT:-../out}
RESLIB=${RESLIB:-$PLATFORM}
SRC=app/src/main
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/classes" "$W/gen" "$W/dex" "$OUT"
DX=$(command -v d8 || command -v dalvik-exchange || command -v dx)

aapt2 compile --dir $SRC/res -o "$W/res.zip"
sed 's#<manifest #<manifest package="app.blazinblackjack" #' $SRC/AndroidManifest.xml > "$W/AndroidManifest.xml"
aapt2 link -o "$W/base.apk" -I "$RESLIB" --manifest "$W/AndroidManifest.xml" -A $SRC/assets --java "$W/gen" \
  --min-sdk-version 24 --target-sdk-version 35 --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --compile-sdk-version-code 35 --compile-sdk-version-name 15 "$W/res.zip"
javac -nowarn -source 8 -target 8 -bootclasspath "$PLATFORM" -d "$W/classes" $(find $SRC/java "$W/gen" -name '*.java') 2>&1 | grep -v -E 'Picked up|warning|^$' || true
test -f "$W/classes/app/blazinblackjack/MainActivity.class"
case "$DX" in
  *d8) d8 --release --min-api 24 --lib "$PLATFORM" --output "$W/dex" $(find "$W/classes" -name '*.class') ;;
  *) "$DX" --dex --min-sdk-version=24 --output="$W/dex/classes.dex" "$W/classes" ;;
esac
(cd "$W/dex" && zip -q -X "$W/base.apk" classes.dex)
zipalign -f -p 4 "$W/base.apk" "$W/aligned.apk"
apksigner sign --ks signing/blazin-blackjack.jks --ks-key-alias blackjack --ks-pass file:signing/password.txt \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out "$OUT/BlazinBlackjack.apk" "$W/aligned.apk"
rm -f "$OUT/BlazinBlackjack.apk.idsig"
ls -la "$OUT/BlazinBlackjack.apk"
