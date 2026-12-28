#!/usr/bin/env bash
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
SDK=/opt/android-sdk
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
APP="$ROOT/app/src/main"
OUT="$ROOT/build"
VER="${1:-1.0.0}"
CODE="${2:-1}"
KS_PATH="${MOQI_KEYSTORE_PATH:-$ROOT/moqi.keystore}"
KS_ALIAS="${MOQI_KEYSTORE_ALIAS:-release}"
KS_PASS="${MOQI_KEYSTORE_PASS:-}"

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex"

echo "==> aapt2 compile"
"$BT/aapt2" compile --dir "$APP/res" -o "$OUT/res.zip"

echo "==> aapt2 link"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  -A "$APP/assets" \
  --java "$OUT/gen" \
  --min-sdk-version 24 \
  --target-sdk-version 33 \
  --version-code "$CODE" \
  --version-name "$VER" \
  --auto-add-overlay

echo "==> javac"
find "$APP/java" "$OUT/gen" -name "*.java" > "$OUT/sources.txt"
javac -encoding UTF-8 --release 8 -classpath "$JAR" \
  -d "$OUT/classes" @"$OUT/sources.txt" 2>&1 | grep -v "warning: \[options\]" || true
if [ ! -f "$OUT/classes/com/chz/moqi/MainActivity.class" ]; then
  echo "javac failed"; exit 1
fi

echo "==> d8"
find "$OUT/classes" -name "*.class" > "$OUT/classes.txt"
"$BT/d8" --lib "$JAR" --min-api 24 --output "$OUT/dex" @"$OUT/classes.txt"

echo "==> package"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -u "$OUT/unsigned.apk" classes.dex)

echo "==> zipalign"
"$BT/zipalign" -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

if [ -z "$KS_PASS" ]; then
  echo "请通过环境变量 MOQI_KEYSTORE_PASS 提供签名口令（不要写入仓库）" >&2
  exit 1
fi

if [ ! -f "$KS_PATH" ]; then
  echo "==> keytool (first run)"
  keytool -genkeypair -keystore "$KS_PATH" -alias "$KS_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=MoQi, OU=Mobile, O=MoQi, L=NA, ST=NA, C=CN" >/dev/null 2>&1
fi

echo "==> sign"
"$BT/apksigner" sign --ks "$KS_PATH" --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true \
  --out "$ROOT/moqi-v$VER.apk" "$OUT/aligned.apk"

echo "==> verify"
"$BT/apksigner" verify --print-certs "$ROOT/moqi-v$VER.apk" | grep -E "SHA-256|Signer" || true
"$BT/aapt2" dump badging "$ROOT/moqi-v$VER.apk" | head -3
stat -c "%n  %s bytes" "$ROOT/moqi-v$VER.apk"
sha256sum "$ROOT/moqi-v$VER.apk"
