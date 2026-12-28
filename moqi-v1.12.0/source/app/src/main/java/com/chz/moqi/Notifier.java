package com.chz.moqi;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

public class Notifier {
    public static final String CH_PROGRESS = "moqi_progress";
    public static final String CH_RESULT = "moqi_result";

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel p = new NotificationChannel(CH_PROGRESS, "后台写作", NotificationManager.IMPORTANCE_LOW);
        p.setDescription("正在后台生成时显示的进度");
        p.enableVibration(false);
        p.setSound(null, null);
        nm.createNotificationChannel(p);

        NotificationChannel r = new NotificationChannel(CH_RESULT, "写作完成提醒", NotificationManager.IMPORTANCE_DEFAULT);
        r.setDescription("AI 写完或任务完成后提醒你");
        nm.createNotificationChannel(r);
    }

    private static PendingIntent openApp(Context ctx) {
        Intent i = new Intent(ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(ctx, 88, i, flags);
    }

    public static Notification progress(Context ctx, String title) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, CH_PROGRESS)
                : new Notification.Builder(ctx);
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("墨栖正在后台写作")
                .setContentText(title == null ? "写好后会通知你" : title)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openApp(ctx));
        if (Build.VERSION.SDK_INT >= 21) b.setProgress(0, 0, true);
        return b.build();
    }

    public static void result(Context ctx, String title, String text) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, CH_RESULT)
                : new Notification.Builder(ctx);
        String body = text == null ? "" : text.replace("\n", " ").trim();
        if (body.length() > 60) body = body.substring(0, 60) + "…";
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title == null ? "墨栖 · 写完了" : title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(text == null ? "" : text))
                .setAutoCancel(true)
                .setContentIntent(openApp(ctx));
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        int nid = Math.abs((title == null ? "moqi" : title).hashCode()) % 100000;
        if (nm != null) nm.notify(nid, b.build());
    }
}
