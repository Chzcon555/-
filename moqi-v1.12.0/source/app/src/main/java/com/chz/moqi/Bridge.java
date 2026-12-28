package com.chz.moqi;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class Bridge {
    private final Activity act;
    private final Context ctx;
    private final android.webkit.WebView web;

    public Bridge(Activity a, android.webkit.WebView w) {
        this.act = a; this.ctx = a; this.web = w;
    }

    private void js(final String code) {
        act.runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    /* ---------- 本地存储 ---------- */
    /* 工作台：横竖屏切换（默认竖屏，按钮强制横屏） */
    @JavascriptInterface
    public void setOrientation(final String mode) {
        try {
            final int o = "land".equals(mode) ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : "port".equals(mode) ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
            act.runOnUiThread(new Runnable() {
                public void run() {
                    try { act.setRequestedOrientation(o); } catch (Exception e) {}
                }
            });
        } catch (Exception e) {}
    }

    @JavascriptInterface
    public String loadStore() {
        try {
            File f = new File(ctx.getFilesDir(), "store.json");
            if (!f.exists()) return "";
            FileInputStream in = new FileInputStream(f);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            in.close();
            return new String(bos.toByteArray(), "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    @JavascriptInterface
    public void saveStore(String json) {
        try {
            File f = new File(ctx.getFilesDir(), "store.json");
            File tmp = new File(ctx.getFilesDir(), "store.tmp");
            FileOutputStream out = new FileOutputStream(tmp);
            out.write(json.getBytes("UTF-8"));
            out.flush();
            out.close();
            if (f.exists()) f.delete();
            tmp.renameTo(f);
        } catch (Exception ignored) {}
    }

    /* ---------- AI 任务 ---------- */
    @JavascriptInterface
    public String startTask(String url, String headers, String body, String title, boolean stream) {
        String id = "t" + System.currentTimeMillis() + Integer.toHexString((int) (Math.random() * 0xFFFFFF));
        TaskStore.create(id, title);
        Intent i = new Intent(ctx, AiService.class);
        i.putExtra("id", id);
        i.putExtra("url", url);
        i.putExtra("headers", headers);
        i.putExtra("body", body);
        i.putExtra("title", title);
        launch(id, title, i);
        return id;
    }

    /** 多阶段：写 → 审 → 改。整条链都在前台服务里跑，离开应用也能完成。 */
    @JavascriptInterface
    public String startChain(String chainJson, String title) {
        String id = "t" + System.currentTimeMillis() + Integer.toHexString((int) (Math.random() * 0xFFFFFF));
        TaskStore.create(id, title);
        Intent i = new Intent(ctx, AiService.class);
        i.putExtra("id", id);
        i.putExtra("chain", chainJson);
        i.putExtra("title", title);
        launch(id, title, i);
        return id;
    }

    private void launch(String id, String title, Intent i) {
        try {
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception e) {
            TaskStore.Task t = TaskStore.get(id);
            if (t == null) t = TaskStore.create(id, title);
            t.status = "error";
            t.error = "无法启动后台服务：" + e.getMessage();
        }
    }

    @JavascriptInterface
    public String taskState(String id) {
        return TaskStore.stateJson(id);
    }

    @JavascriptInterface
    public void cancelTask(String id) {
        TaskStore.Task t = TaskStore.get(id);
        if (t != null) {
            t.cancel = true;
            try { if (t.conn != null) t.conn.disconnect(); } catch (Exception ignored) {}
        }
    }

    @JavascriptInterface
    public String listResults() {
        return TaskStore.resultsJson(ctx);
    }

    @JavascriptInterface
    public void ackResult(String id) {
        TaskStore.ack(ctx, id);
    }

    /* ---------- 文件 ---------- */
    @JavascriptInterface
    public String exportFile(String name, String mime, String b64) {
        try {
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            String safe = name == null ? "moqi-backup.json" : name.replaceAll("[\\\\/:*?\"<>|]", "_");
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                v.put(MediaStore.Downloads.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/墨栖");
                Uri uri = ctx.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) return "保存失败：无法创建文件";
                OutputStream os = ctx.getContentResolver().openOutputStream(uri);
                os.write(data);
                os.flush();
                os.close();
                return "已保存到「下载/墨栖/" + safe + "」";
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "墨栖");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, safe);
                FileOutputStream out = new FileOutputStream(f);
                out.write(data);
                out.flush();
                out.close();
                return "已保存到 " + f.getAbsolutePath();
            }
        } catch (Exception e) {
            return "导出失败：" + e.getMessage();
        }
    }

    @JavascriptInterface
    public void pickFile() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
        try {
            act.startActivityForResult(i, MainActivity.REQ_PICK);
        } catch (Exception e) {
            toast("打不开文件选择器", false);
        }
    }

    /** 文风样本：一次可选多个 txt / md */
    @JavascriptInterface
    public void pickStyleFiles() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                "text/plain", "text/markdown", "text/x-markdown", "application/octet-stream", "text/*"});
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            act.startActivityForResult(i, MainActivity.REQ_PICK_STYLE);
        } catch (Exception e) {
            toast("打不开文件选择器", false);
        }
    }

    public void readStyleUris(final java.util.List<Uri> uris) {
        new Thread(() -> {
            try {
                org.json.JSONArray arr = new org.json.JSONArray();
                int n = 0;
                for (Uri uri : uris) {
                    if (n >= 8) break;
                    try {
                        String name = queryName(uri);
                        byte[] data = readBytes(uri, 2 * 1024 * 1024);
                        if (data == null || data.length == 0) continue;
                        String text = decode(data);
                        if (text == null || text.trim().length() == 0) continue;
                        JSONObject o = new JSONObject();
                        o.put("name", name);
                        o.put("text", text);
                        arr.put(o);
                        n++;
                    } catch (Exception ignored) {}
                }
                final String payload = arr.toString();
                js("window.__onStyleFiles && window.__onStyleFiles(" + JSONObject.quote(payload) + ")");
            } catch (Exception e) {
                toast("读取文件失败：" + e.getMessage(), true);
            }
        }).start();
    }

    private String queryName(Uri uri) {
        String name = "样本.txt";
        try {
            Cursor c = ctx.getContentResolver().query(uri, null, null, null, null);
            if (c != null) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0 && c.moveToFirst()) {
                    String s = c.getString(idx);
                    if (s != null && s.length() > 0) name = s;
                }
                c.close();
            }
        } catch (Exception ignored) {}
        return name;
    }

    private byte[] readBytes(Uri uri, int cap) throws Exception {
        InputStream in = ctx.getContentResolver().openInputStream(uri);
        if (in == null) return null;
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) {
            bos.write(buf, 0, n);
            if (bos.size() > cap) break;
        }
        in.close();
        return bos.toByteArray();
    }

    private String decode(byte[] data) {
        try {
            java.nio.charset.CharsetDecoder dec = java.nio.charset.StandardCharsets.UTF_8.newDecoder();
            dec.onMalformedInput(java.nio.charset.CodingErrorAction.REPORT);
            dec.onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT);
            return stripBom(dec.decode(java.nio.ByteBuffer.wrap(data)).toString());
        } catch (Exception e) {
            try {
                return stripBom(new String(data, "GBK"));
            } catch (Exception e2) {
                return new String(data);
            }
        }
    }

    private String stripBom(String s) {
        if (s == null) return "";
        return s.startsWith("\uFEFF") ? s.substring(1) : s;
    }

    /** 系统语音识别：先要麦克风权限，念一段，识别结果回给网页 */
    @JavascriptInterface
    public void startVoice() {
        act.runOnUiThread(() -> {
            if (act instanceof MainActivity) {
                ((MainActivity) act).startVoiceFlow();
            } else {
                toast("当前环境不支持语音输入", true);
            }
        });
    }

    @JavascriptInterface
    public String readClipboard() {
        try {
            ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip()) return "";
            ClipData clip = cm.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return "";
            CharSequence cs = clip.getItemAt(0).coerceToText(ctx);
            return cs == null ? "" : cs.toString();
        } catch (Exception e) {
            return "";
        }
    }

    public void readPicked(final Uri uri) {
        new Thread(() -> {
            try {
                String name = "backup.json";
                Cursor c = ctx.getContentResolver().query(uri, null, null, null, null);
                if (c != null) {
                    int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0 && c.moveToFirst()) name = c.getString(idx);
                    c.close();
                }
                InputStream in = ctx.getContentResolver().openInputStream(uri);
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) {
                    bos.write(buf, 0, n);
                    if (bos.size() > 24 * 1024 * 1024) break;
                }
                in.close();
                String text = new String(bos.toByteArray(), "UTF-8");
                js("window.__onImport && window.__onImport(" + JSONObject.quote(name) + "," + JSONObject.quote(text) + ")");
            } catch (Exception e) {
                toast("读取文件失败：" + e.getMessage(), true);
            }
        }).start();
    }

    /* ---------- 存储与分享 ---------- */
    /** 应用私有目录 + 缓存目录的真实占用；存储页靠它显示「已用多少」 */
    @JavascriptInterface
    public String storageStats() {
        try {
            JSONObject o = new JSONObject();
            File files = ctx.getFilesDir();
            File cache = ctx.getCacheDir();
            o.put("files", dirSize(files));
            o.put("filesN", countFiles(files));
            o.put("cache", dirSize(cache));
            o.put("cacheN", countFiles(cache));
            try {
                android.os.StatFs sf = new android.os.StatFs(Environment.getDataDirectory().getPath());
                o.put("free", sf.getAvailableBytes());
                o.put("diskTotal", sf.getTotalBytes());
            } catch (Exception ignored) {}
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    /** 只清缓存目录，store.json 与作品一个字都不动 */
    @JavascriptInterface
    public long clearCache() {
        File dir = ctx.getCacheDir();
        long before = dirSize(dir);
        deleteChildren(dir);
        long after = dirSize(dir);
        return Math.max(0, before - after);
    }

    private long dirSize(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long n = 0;
        File[] list = f.listFiles();
        if (list != null) for (File c : list) n += dirSize(c);
        return n;
    }

    private int countFiles(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return 1;
        int n = 0;
        File[] list = f.listFiles();
        if (list != null) for (File c : list) n += countFiles(c);
        return n;
    }

    private void deleteChildren(File f) {
        if (f == null || !f.isDirectory()) return;
        File[] list = f.listFiles();
        if (list == null) return;
        for (File c : list) {
            try {
                if (c.isDirectory()) { deleteChildren(c); c.delete(); }
                else c.delete();
            } catch (Exception ignored) {}
        }
    }

    /** 分享纯文本：pkg 指定就直接进那个应用（微信 com.tencent.mm），否则走系统选择器 */
    @JavascriptInterface
    public void shareText(final String text, final String title, final String pkg) {
        final String body = text == null ? "" : text;
        act.runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_TEXT, body);
                    if (title != null && title.length() > 0) {
                        i.putExtra(Intent.EXTRA_SUBJECT, title);
                        i.putExtra(Intent.EXTRA_TITLE, title);
                    }
                    if (pkg != null && pkg.length() > 0) {
                        Intent direct = new Intent(i);
                        direct.setPackage(pkg);
                        try {
                            act.startActivity(direct);
                            return;
                        } catch (Exception ignored) {
                            /* 没装微信 / 系统不允许直连：退回选择器，别把人卡在这里 */
                        }
                    }
                    Intent chooser = Intent.createChooser(i, "分享");
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(chooser);
                } catch (Exception e) {
                    toast("分享失败：" + e.getMessage(), true);
                }
            }
        });
    }

    /* ---------- 杂项 ---------- */
    @JavascriptInterface
    public void toast(final String msg, final boolean longTime) {
        act.runOnUiThread(() -> Toast.makeText(ctx, msg == null ? "" : msg, longTime ? Toast.LENGTH_LONG : Toast.LENGTH_SHORT).show());
    }

    @JavascriptInterface
    public void copy(final String text) {
        act.runOnUiThread(() -> {
            ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("墨栖", text == null ? "" : text));
            Toast.makeText(ctx, "已复制", Toast.LENGTH_SHORT).show();
        });
    }

    @JavascriptInterface
    public String info() {
        try {
            JSONObject o = new JSONObject();
            o.put("version", ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0).versionName);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("model", Build.MODEL);
            return o.toString();
        } catch (Exception e) {
            return "{\"version\":\"1.0.0\",\"sdk\":0}";
        }
    }

    @JavascriptInterface
    public void notifyNow(final String title, final String body) {
        act.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33) {
                if (ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            }
            Notifier.result(ctx, title, body);
        });
    }

    @JavascriptInterface
    public void requestNoti() {
        act.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33) {
                act.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, MainActivity.REQ_NOTI);
            } else {
                Toast.makeText(ctx, "当前系统无需单独授权", Toast.LENGTH_SHORT).show();
            }
        });
    }
}
