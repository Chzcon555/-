#!/usr/bin/env bash
# 直接用 Android build-tools 构建 APK（不依赖 Gradle 联网下载插件）
set -e
PROJ="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-/path/to/your/android-sdk}"
BT="$SDK/build-tools/34.0.0"
AJ="$SDK/platforms/android-34/android.jar"
SRC="$PROJ/app/src/main"
OUT="$PROJ/build_out"

rm -rf "$OUT" && mkdir -p "$OUT/gen" "$OUT/obj" "$OUT/dex"

echo "[1/6] 编译资源 aapt2 compile ..."
"$BT/aapt2" compile --dir "$SRC/res" -o "$OUT/res.zip"

echo "[2/6] 链接资源 aapt2 link ..."
"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$AJ" \
  --manifest "$SRC/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  --java "$OUT/gen" \
  --auto-add-overlay \
  --min-sdk-version 21 --target-sdk-version 34 \
  --version-code 1 --version-name 0.1

echo "[3/6] 编译 Java ..."
javac -source 8 -target 8 -encoding UTF-8 \
  -cp "$AJ" \
  -d "$OUT/obj" \
  "$OUT/gen/com/leiting/fakemodel/R.java" \
  "$SRC/java/com/leiting/fakemodel/MainActivity.java" 2>/dev/null

echo "[4/6] 生成 dex ..."
"$BT/d8" --lib "$AJ" --min-api 21 --output "$OUT/dex" $(find "$OUT/obj" -name '*.class')

echo "[5/6] 打包 dex + assets ..."
cd "$OUT/dex" && zip -q "$OUT/base.apk" classes.dex
cd "$SRC" && zip -q -r "$OUT/base.apk" assets

echo "[6/6] 对齐 + 签名 ..."
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
if [ ! -f "$PROJ/debug.keystore" ]; then
  keytool -genkeypair -keystore "$PROJ/debug.keystore" -alias leiting \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass android -keypass android \
    -dname "CN=LeitingFakeModel, OU=Toy, O=Toy, C=CN" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$PROJ/debug.keystore" --ks-pass pass:android \
  --key-pass pass:android --out "$OUT/leiting_fake_model.apk" "$OUT/aligned.apk"

cp "$OUT/leiting_fake_model.apk" "$PROJ/雷霆假装模型_v0.5.apk"
echo "BUILD_DONE"
ls -lh "$PROJ/雷霆假装模型_v0.5.apk"
"$BT/apksigner" verify --print-certs "$PROJ/雷霆假装模型_v0.5.apk" | head -5
