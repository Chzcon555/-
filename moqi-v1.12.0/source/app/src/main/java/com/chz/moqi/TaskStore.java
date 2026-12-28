package com.chz.moqi;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

public class TaskStore {
    public static class Task {
        public String id;
        public String title;
        public String status = "running";
        public String text = "";
        public String error = "";
        public String stageName = "";
        public String draft = "";
        public String review = "";
        public int stage = 0;
        public int stages = 1;
        public long ts = System.currentTimeMillis();
        public volatile boolean cancel = false;
        public volatile HttpURLConnection conn;
    }

    private static final Map<String, Task> MAP = new ConcurrentHashMap<>();

    public static Task create(String id, String title) {
        Task t = new Task();
        t.id = id;
        t.title = title == null ? "写作任务" : title;
        MAP.put(id, t);
        return t;
    }

    public static Task get(String id) {
        return MAP.get(id);
    }

    public static String stateJson(String id) {
        Task t = MAP.get(id);
        JSONObject o = new JSONObject();
        try {
            if (t == null) {
                o.put("status", "error");
                o.put("text", "");
                o.put("error", "任务已结束或不存在");
            } else {
                o.put("status", t.status);
                o.put("text", t.text);
                o.put("error", t.error);
                o.put("stage", t.stage);
                o.put("stages", t.stages);
                o.put("stageName", t.stageName);
                o.put("draft", t.draft);
                o.put("review", t.review);
            }
        } catch (Exception ignored) {}
        return o.toString();
    }

    public static void saveResult(Context ctx, Task t) {
        try {
            File dir = new File(ctx.getFilesDir(), "tasks");
            if (!dir.exists()) dir.mkdirs();
            JSONObject o = new JSONObject();
            o.put("id", t.id);
            o.put("title", t.title);
            o.put("text", t.text);
            o.put("draft", t.draft);
            o.put("review", t.review);
            o.put("ts", t.ts);
            File f = new File(dir, t.id + ".json");
            FileOutputStream out = new FileOutputStream(f);
            out.write(o.toString().getBytes("UTF-8"));
            out.close();
            trim(ctx, 30);
        } catch (Exception ignored) {}
    }

    private static void trim(Context ctx, int keep) {
        try {
            File dir = new File(ctx.getFilesDir(), "tasks");
            File[] fs = dir.listFiles();
            if (fs == null || fs.length <= keep) return;
            List<File> list = new ArrayList<>();
            for (File f : fs) list.add(f);
            Collections.sort(list, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (int i = 0; i < list.size() - keep; i++) list.get(i).delete();
        } catch (Exception ignored) {}
    }

    public static String resultsJson(Context ctx) {
        JSONArray arr = new JSONArray();
        try {
            File dir = new File(ctx.getFilesDir(), "tasks");
            File[] fs = dir.listFiles();
            if (fs == null) return "[]";
            List<File> list = new ArrayList<>();
            for (File f : fs) if (f.getName().endsWith(".json")) list.add(f);
            Collections.sort(list, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            for (int i = 0; i < Math.min(list.size(), 10); i++) {
                String s = read(list.get(i));
                if (s == null) continue;
                try { arr.put(new JSONObject(s)); } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}
        return arr.toString();
    }

    public static void ack(Context ctx, String id) {
        try {
            File f = new File(new File(ctx.getFilesDir(), "tasks"), id + ".json");
            if (f.exists()) f.delete();
        } catch (Exception ignored) {}
    }

    private static String read(File f) {
        try {
            BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = r.readLine()) != null) sb.append(line);
            r.close();
            return sb.toString();
        } catch (Exception e) {
            return null;
        }
    }
}
