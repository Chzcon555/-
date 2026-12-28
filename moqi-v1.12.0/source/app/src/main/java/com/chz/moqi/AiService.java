package com.chz.moqi;

import android.app.Service;
import android.content.Intent;
import android.os.IBinder;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class AiService extends Service {
    public static final String ACTION_START = "com.chz.moqi.START";
    private static final int FGS_ID = 4242;
    private static int active = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        Notifier.ensureChannels(this);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;
        String id = intent.getStringExtra("id");
        final String url = intent.getStringExtra("url");
        final String headers = intent.getStringExtra("headers");
        final String body = intent.getStringExtra("body");
        final String chain = intent.getStringExtra("chain");
        String title = intent.getStringExtra("title");
        if (id == null) return START_NOT_STICKY;

        TaskStore.Task t = TaskStore.get(id);
        if (t == null) t = TaskStore.create(id, title);
        synchronized (AiService.class) { active++; }
        try {
            startForeground(FGS_ID, Notifier.progress(this, title));
        } catch (Exception ignored) {}

        final TaskStore.Task task = t;
        new Thread(new Runnable() {
            @Override
            public void run() {
                if (chain != null && chain.length() > 0) runChain(task, chain);
                else runSingle(task, url, headers, body);
            }
        }).start();
        return START_NOT_STICKY;
    }

    /* ---------- 单次请求 ---------- */
    private void runSingle(TaskStore.Task t, String url, String headers, String body) {
        long started = SystemClock.elapsedRealtime();
        try {
            String out = exec(t, url, headers, body);
            if (out == null || out.trim().isEmpty()) throw new IOException("模型没有返回内容");
            t.text = out;
            t.status = "done";
        } catch (Exception e) {
            fail(t, e);
        } finally {
            finish(t, started);
        }
    }

    /* ---------- 多阶段：写 → 审 → 改（→ 再审 → 再改） ---------- */
    private void runChain(TaskStore.Task t, String chainJson) {
        long started = SystemClock.elapsedRealtime();
        try {
            JSONArray stages = new JSONArray(chainJson);
            if (stages.length() == 0) throw new IOException("任务为空");
            t.stages = stages.length();
            String[] outs = new String[stages.length()];
            for (int i = 0; i < stages.length(); i++) {
                if (t.cancel) throw new IOException("已取消");
                JSONObject s = stages.getJSONObject(i);
                String name = s.optString("name", "阶段 " + (i + 1));
                t.stage = i + 1;
                t.stageName = name;
                t.text = "";
                String body = applyPlaceholders(s.optString("body"), outs);
                String out = exec(t, s.optString("url"), s.optString("headers"), body);
                out = out == null ? "" : out.trim();
                if (out.isEmpty()) throw new IOException("模型没有返回内容");
                outs[i] = out;
                if (i == 0) t.draft = out;
                if (name.indexOf("审") >= 0) t.review = out;
                t.text = out;
            }
            t.text = outs[outs.length - 1];
            t.stage = stages.length();
            t.status = "done";
        } catch (Exception e) {
            fail(t, e);
        } finally {
            finish(t, started);
        }
    }

    private String exec(TaskStore.Task t, String url, String headers, String body) throws IOException {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(30000);
            c.setReadTimeout(300000);
            c.setDoOutput(true);
            c.setRequestProperty("Accept", "text/event-stream, application/json");
            c.setRequestProperty("User-Agent", "MoQi/1.1 (Android)");
            try {
                JSONObject h = new JSONObject(headers == null ? "{}" : headers);
                JSONArray keys = h.names();
                if (keys != null) {
                    for (int i = 0; i < keys.length(); i++) {
                        String k = keys.getString(i);
                        c.setRequestProperty(k, h.optString(k));
                    }
                }
            } catch (Exception ignored) {}

            byte[] payload = body == null ? new byte[0] : body.getBytes("UTF-8");
            c.setFixedLengthStreamingMode(payload.length);
            OutputStream os = c.getOutputStream();
            os.write(payload);
            os.flush();
            os.close();
            t.conn = c;
            if (t.cancel) throw new IOException("已取消");

            int code = c.getResponseCode();
            if (code < 200 || code >= 300) {
                String err = readAll(c.getErrorStream());
                throw new IOException("HTTP " + code + (err == null ? "" : "：" + trim(err, 400)));
            }

            String ct = c.getContentType();
            if (ct != null && ct.toLowerCase().contains("event-stream")) {
                return readSse(c, t);
            } else {
                return parseWhole(readAll(c.getInputStream()));
            }
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException(describe(e));
        } finally {
            if (c != null) c.disconnect();
            t.conn = null;
        }
    }

    private void fail(TaskStore.Task t, Exception e) {
        if (t.cancel) {
            t.status = "error";
            t.error = "已取消";
        } else {
            t.status = "error";
            String m = describe(e);
            if (t.stageName != null && t.stageName.length() > 0 && t.stages > 1) {
                m = "「" + t.stageName + "」" + m;
            }
            t.error = m;
        }
    }

    private void finish(TaskStore.Task t, long started) {
        t.ts = System.currentTimeMillis();
        long cost = SystemClock.elapsedRealtime() - started;
        if ("done".equals(t.status) && (t.text == null || t.text.trim().isEmpty())) {
            t.status = "error";
            t.error = "模型没有返回内容（用时 " + (cost / 1000) + " 秒）";
        }
        try { TaskStore.saveResult(this, t); } catch (Exception ignored) {}
        if ("done".equals(t.status)) {
            String name = t.title == null ? "作品" : t.title;
            String head = t.stages > 1 ? "《" + name + "》已完稿" : "《" + name + "》已写完";
            Notifier.result(this, head, t.text == null ? "" : t.text);
        } else if (!"已取消".equals(t.error)) {
            Notifier.result(this, "墨栖 · 写作中断", t.error == null ? "请求失败" : t.error);
        }
        boolean last;
        synchronized (AiService.class) {
            active--;
            last = active <= 0;
        }
        if (last) {
            try { stopForeground(true); } catch (Exception ignored) {}
            stopSelf();
        }
    }

    /* ---------- 占位符 ---------- */
    private String applyPlaceholders(String body, String[] outs) {
        String s = body == null ? "" : body;
        for (int i = 0; i < outs.length; i++) {
            if (outs[i] != null) s = s.replace("__OUT" + i + "__", jsonEscape(outs[i]));
        }
        if (outs.length > 0 && outs[outs.length - 1] != null) {
            s = s.replace("__PREV__", jsonEscape(outs[outs.length - 1]));
        }
        return s;
    }

    private static String jsonEscape(String s) {
        StringBuilder sb = new StringBuilder(s.length() + 32);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.toString();
    }

    /* ---------- 响应解析 ---------- */
    private String readSse(HttpURLConnection c, TaskStore.Task t) throws IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"));
        StringBuilder full = new StringBuilder();
        String line;
        while ((line = r.readLine()) != null) {
            if (t.cancel) { try { c.disconnect(); } catch (Exception ignored) {} break; }
            line = line.trim();
            if (line.isEmpty()) continue;
            if (line.startsWith(":")) continue;
            if (line.startsWith("data:")) line = line.substring(5).trim();
            else if (line.startsWith("event:") || line.startsWith("id:") || line.startsWith("retry:")) continue;
            if (line.equals("[DONE]")) break;
            if (line.startsWith("{")) {
                try {
                    JSONObject o = new JSONObject(line);
                    if (o.has("error")) {
                        JSONObject e = o.optJSONObject("error");
                        throw new IOException(e != null ? e.optString("message") : o.optString("error"));
                    }
                    String d = extractDelta(o);
                    if (d != null && d.length() > 0) {
                        full.append(d);
                        t.text = full.toString();
                    }
                } catch (IOException e) {
                    throw e;
                } catch (Exception ignored) {}
            }
        }
        return full.toString();
    }

    private String parseWhole(String all) throws IOException {
        if (all == null || all.trim().isEmpty()) throw new IOException("服务器返回了空内容");
        try {
            JSONObject o = new JSONObject(all);
            if (o.has("error")) {
                JSONObject e = o.optJSONObject("error");
                throw new IOException(e != null ? e.optString("message") : o.optString("error"));
            }
            String d = extractDelta(o);
            if (d == null || d.isEmpty()) d = extractMessage(o);
            if (d == null) throw new IOException("看不懂的返回格式：" + trim(all, 200));
            return d;
        } catch (IOException e) {
            throw e;
        } catch (Exception e) {
            throw new IOException("返回不是合法 JSON：" + trim(all, 200));
        }
    }

    private String extractDelta(JSONObject o) {
        JSONArray ch = o.optJSONArray("choices");
        if (ch == null) return null;
        JSONObject c0 = ch.optJSONObject(0);
        if (c0 == null) return null;
        JSONObject d = c0.optJSONObject("delta");
        if (d != null) {
            String s = contentOf(d);
            if (s != null) return s;
        }
        return contentOf(c0);
    }

    private String extractMessage(JSONObject o) {
        JSONArray ch = o.optJSONArray("choices");
        if (ch == null) return null;
        JSONObject c0 = ch.optJSONObject(0);
        if (c0 == null) return null;
        return contentOf(c0);
    }

    private String contentOf(JSONObject o) {
        if (o == null) return null;
        Object c = o.opt("content");
        if (c instanceof String) return (String) c;
        if (c instanceof JSONArray) {
            JSONArray arr = (JSONArray) c;
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject part = arr.optJSONObject(i);
                if (part == null) continue;
                if (part.has("text")) sb.append(part.optString("text"));
            }
            return sb.length() > 0 ? sb.toString() : null;
        }
        if (o.has("text")) return o.optString("text");
        return null;
    }

    private String describe(Exception e) {
        String m = e.getMessage();
        if (m == null) m = e.getClass().getSimpleName();
        if (m.contains("UnknownHost")) return "域名解析失败，检查接口地址或网络";
        if (m.contains("timed out") || m.contains("timeout")) return "连接超时，换个网络再试";
        if (m.contains("SSL") || m.contains("Cert")) return "证书错误，检查接口地址";
        return m;
    }

    private static String trim(String s, int n) {
        if (s == null) return "";
        s = s.replace("\n", " ").trim();
        return s.length() > n ? s.substring(0, n) + "…" : s;
    }

    private String readAll(InputStream in) {
        if (in == null) return null;
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (bos.size() > 2 * 1024 * 1024) break;
            }
            in.close();
            return new String(bos.toByteArray(), "UTF-8");
        } catch (Exception e) {
            return null;
        }
    }
}
