# 墨栖（MoQi）v1.12.0 — 源码与构建说明

本仓库中的 `moqi-v1.12.0/` 是「墨栖」Android 应用的**脱敏源码与图标资源包**（versionName `1.12.0`，versionCode `15`，包名 `com.chz.moqi`）。应用为单机运行：用户在应用内自行填写大模型 API Key，全部数据保存在本机，无服务端、无账号、无埋点。

> 仓库根目录的其他目录属于无关项目，请勿改动或覆盖。

## 目录结构

```text
moqi-v1.12.0/
└── source/
    ├── build.sh                       # 手工构建脚本（aapt2 → javac → d8 → zipalign → apksigner）
    ├── moqi-v1.12.0-icons.zip         # 12 个编译必需的图标 PNG，保留 app/src/main/res/ 原始路径
    └── app/src/main/
        ├── AndroidManifest.xml        # 权限、Service、版本号
        ├── java/com/chz/moqi/         # MainActivity / Bridge / AiService / TaskStore / Notifier
        ├── res/                       # 文本资源；解压图标包后补齐 PNG
        └── assets/                    # WebView 前端：index.html、app.css、js/（19 个 JS 文件）
```

> 当前仓库**未包含已打包的 APK**，仅提供源码与图标资源包；按下面的步骤即可构建出 `moqi-v1.12.0.apk`。

## 从源码构建

1. **先解压图标包（构建前必做，否则 `aapt2` 会因图标资源缺失而失败）**：

   ```bash
   cd moqi-v1.12.0/source
   unzip -o moqi-v1.12.0-icons.zip -d .
   ```

   解压后会在 `app/src/main/res/` 下补齐 12 个 PNG（详见下表）。

2. **准备构建环境**：Android SDK 位于 `/opt/android-sdk`，需包含 `build-tools/34.0.0`（`aapt2`、`d8`、`zipalign`、`apksigner`）与 `platforms/android-34/android.jar`；另需 `javac`、`zip`、`keytool`。`minSdkVersion=24`，`targetSdkVersion=33`。

3. **通过环境变量提供签名口令（不要写入仓库）**：

   ```bash
   export MOQI_KEYSTORE_PASS="你的签名口令"
   # 可选：MOQI_KEYSTORE_PATH（默认 ./moqi.keystore）、MOQI_KEYSTORE_ALIAS（默认 release）
   ```

   脚本检测到 `MOQI_KEYSTORE_PASS` 为空会直接报错退出；若指定的 keystore 不存在，会用该口令新生成一份。

4. **执行构建**：

   ```bash
   ./build.sh 1.12.0 15
   ```

   成功时产出 `moqi-v1.12.0.apk`，并打印 `apksigner verify` 与 `sha256sum` 结果。

## 图标资源清单（12 个，均为编译必需）

| 文件 | 数量 | 源码引用位置 |
|---|---|---|
| `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png` 与 `ic_launcher_round.png` | 10 | `AndroidManifest.xml` 的 `android:icon`、`android:roundIcon` |
| `res/drawable-nodpi/ic_fg.png` | 1 | `res/mipmap-anydpi-v26/ic_launcher.xml`、`ic_launcher_round.xml` 的 `foreground` |
| `res/drawable-nodpi/ic_stat.png` | 1 | `Notifier.java` 中两处 `setSmallIcon(R.drawable.ic_stat)` |

若只想做最小可编译验证，保留任一密度的 2 个启动图标 + `ic_fg.png` + `ic_stat.png`（共 4 个）即可；正式出包请使用全部 5 个密度。

## 脱敏与安全说明

- **未包含**：签名私钥 `moqi.keystore`、签名描述文件 `*.apk.idsig`、测试脚本与回归日志、下载页（含分享链接与二维码）、预览截图、交接文档与 `SHA256SUMS.txt`。
- **凭据**：源码中无内嵌 API Key / Token；`01-core.js` 的默认 `apiKey` 为空串，运行时由用户自行填写。`build.sh` 已将原硬编码签名口令与别名替换为环境变量，`dname` 已改为通用值。
- **签名兼容性**：原发布 APK 的签名证书主体中带有组织/地区字段（属证书公开信息，不含私钥）。若使用新 keystore 重新签名，Android 将视为不同签名者，**无法覆盖安装旧版**，需卸载重装。
- **包名**：`com.chz.moqi` 保持原样，不改名以避免与既有安装冲突。

## 给自动化工具与智能体的提示

- 本项目**没有 Gradle**，走上述 `aapt2 → javac → d8 → zipalign → apksigner` 手工链；不要自行引入 Gradle 包装器。
- 前端 19 个 JS 全部挂载在全局对象 `MQ` 上，无模块系统；修改时注意不要覆盖同名属性。
- 改动 `AndroidManifest.xml` 版本号或替换图标后，需重新构建并核对新 APK 的 SHA-256 与签名。
- 不要把签名口令、私钥、API Key 或分享凭证提交到本仓库。
