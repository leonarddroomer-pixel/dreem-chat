package com.dreemapps.teamchat;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import java.io.OutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

// v61: crash reporter. If the app ever closes because of an error, the error (stack trace) is saved on the phone and
// sent to the dreem Chat server (action crashLog, visible in the server logs as "CRASH" and in Firestore crashLogs).
// No signal at that moment: it is sent again the next time the app starts. Only the error, phone model, Android
// version, app version and the person's chat id (if location sharing is set up) are sent – no messages or locations.
public final class CrashReport {
    static final String URL_API = "https://api-996759068285.africa-south1.run.app";
    static final String PREFS = "dreem_crash";
    private static boolean installed = false;

    private CrashReport() {}

    static synchronized void install(final Context app) {
        if (installed) return;
        installed = true;
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try {
                StringWriter sw = new StringWriter();
                e.printStackTrace(new PrintWriter(sw));
                String txt = "thread " + t.getName() + "\n" + sw;
                if (txt.length() > 8000) txt = txt.substring(0, 8000);
                final SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                sp.edit().putString("text", txt).commit();
                final String fx = txt;
                Thread s = new Thread(() -> { if (send(app, fx)) sp.edit().clear().commit(); });
                s.start();
                s.join(4000);
            } catch (Throwable ignore) {
                // never let the reporter itself get in the way
            }
            if (prev != null) prev.uncaughtException(t, e);
        });
    }

    // Called once the app has started: sends a report that could not be sent at the time of the crash.
    static void sendPending(final Context app) {
        final SharedPreferences sp = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        final String txt = sp.getString("text", null);
        if (txt == null) return;
        new Thread(() -> { if (send(app, "(sent after restart)\n" + txt)) sp.edit().clear().apply(); }).start();
    }

    static boolean send(Context app, String txt) {
        HttpURLConnection c = null;
        try {
            String ver = "";
            try { ver = app.getPackageManager().getPackageInfo(app.getPackageName(), 0).versionName; } catch (Exception ignore) {}
            JSONObject b = new JSONObject();
            b.put("action", "crashLog");
            b.put("text", txt);
            b.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            b.put("sdk", Build.VERSION.SDK_INT);
            b.put("app", ver);
            b.put("uid", app.getSharedPreferences(WorkLocPlugin.PREFS, Context.MODE_PRIVATE).getString("uid", ""));
            c = (HttpURLConnection) new URL(URL_API).openConnection();
            c.setRequestMethod("POST");
            c.setConnectTimeout(3500);
            c.setReadTimeout(3500);
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(b.toString().getBytes(StandardCharsets.UTF_8)); }
            return c.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
