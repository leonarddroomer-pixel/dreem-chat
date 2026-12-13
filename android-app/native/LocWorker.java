package com.dreemapps.teamchat;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.location.Location;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.CancellationTokenSource;
import com.google.android.gms.tasks.Tasks;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Calendar;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

// v60: one location reading, sent to the dreem Chat server (action locPing). Runs about every 15 minutes.
// Outside 05:00–20:00 (South African time), without permission or without a GPS fix it does nothing.
// If the server answers "stop" (person withdrew, was deactivated, or the key was replaced) it switches itself off.
public class LocWorker extends Worker {
    public LocWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        SharedPreferences sp = c.getSharedPreferences(WorkLocPlugin.PREFS, Context.MODE_PRIVATE);
        String uid = sp.getString("uid", null), key = sp.getString("key", null), url = sp.getString("url", null), org = sp.getString("org", "dreem");
        if (uid == null || key == null || url == null) return Result.success();

        int h = Calendar.getInstance(TimeZone.getTimeZone("Africa/Johannesburg")).get(Calendar.HOUR_OF_DAY);
        if (h < 5 || h >= 20) return Result.success();
        if (!WorkLocPlugin.granted(c, Manifest.permission.ACCESS_FINE_LOCATION) && !WorkLocPlugin.granted(c, Manifest.permission.ACCESS_COARSE_LOCATION)) {
            sp.edit().putString("lastResult", "no permission").apply();
            return Result.success();
        }

        Location loc = null;
        try {
            FusedLocationProviderClient fl = LocationServices.getFusedLocationProviderClient(c);
            CancellationTokenSource cts = new CancellationTokenSource();
            try {
                loc = Tasks.await(fl.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.getToken()), 60, TimeUnit.SECONDS);
            } catch (Exception e) {
                cts.cancel();
            }
            if (loc == null) loc = Tasks.await(fl.getLastLocation(), 10, TimeUnit.SECONDS);
        } catch (SecurityException e) {
            sp.edit().putString("lastResult", "no permission").apply();
            return Result.success();
        } catch (Exception e) {
            // no fix this time
        }
        if (loc == null) { sp.edit().putString("lastResult", "no GPS fix").apply(); return Result.success(); }

        HttpURLConnection con = null;
        try {
            JSONObject b = new JSONObject();
            b.put("action", "locPing"); b.put("orgId", org); b.put("uid", uid); b.put("key", key);
            b.put("lat", loc.getLatitude()); b.put("lng", loc.getLongitude()); b.put("acc", Math.round(loc.getAccuracy()));
            b.put("at", loc.getTime());
            con = (HttpURLConnection) new URL(url).openConnection();
            con.setRequestMethod("POST");
            con.setConnectTimeout(20000); con.setReadTimeout(20000);
            con.setDoOutput(true);
            con.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = con.getOutputStream()) { o.write(b.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = con.getResponseCode();
            InputStream in = code < 400 ? con.getInputStream() : con.getErrorStream();
            String txt = "";
            if (in != null) {
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[2048]; int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                txt = bo.toString("UTF-8"); in.close();
            }
            if (txt.contains("\"error\":\"stop\"")) { WorkLocPlugin.stopAll(c); return Result.success(); }
            sp.edit().putLong("last", System.currentTimeMillis()).putString("lastResult", code == 200 ? "sent" : "server " + code).apply();
            return code >= 500 ? Result.retry() : Result.success();
        } catch (Exception e) {
            sp.edit().putString("lastResult", "no signal").apply();
            return Result.retry();
        } finally {
            if (con != null) con.disconnect();
        }
    }
}
