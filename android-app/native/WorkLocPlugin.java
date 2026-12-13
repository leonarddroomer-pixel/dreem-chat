package com.dreemapps.teamchat;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.TimeUnit;

// v60: work-phone location (Policy M-2). After the person agrees in the app, Android runs LocWorker about every
// 15 minutes, also when the app is closed or the phone restarted. The worker itself only sends between 05:00 and
// 20:00 (South African time). Only the latest position is kept on the server. stop() ends it straight away.
@CapacitorPlugin(
    name = "WorkLoc",
    permissions = {
        @Permission(alias = "location", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }),
        @Permission(alias = "background", strings = { Manifest.permission.ACCESS_BACKGROUND_LOCATION })
    }
)
public class WorkLocPlugin extends Plugin {
    static final String PREFS = "dreem_workloc";
    static final String WORK = "dreem-workloc";

    static boolean granted(Context c, String p) {
        return ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        Context c = getContext();
        SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject r = new JSObject();
        r.put("location", granted(c, Manifest.permission.ACCESS_FINE_LOCATION) || granted(c, Manifest.permission.ACCESS_COARSE_LOCATION));
        r.put("background", Build.VERSION.SDK_INT < 29 || granted(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        r.put("running", sp.getString("key", null) != null);
        r.put("uid", sp.getString("uid", ""));
        r.put("last", sp.getLong("last", 0));
        r.put("lastResult", sp.getString("lastResult", ""));
        call.resolve(r);
    }

    // Step 1: "While using the app" location.
    @PluginMethod
    public void askLocation(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) { status(call); return; }
        requestPermissionForAlias("location", call, "afterAsk");
    }

    // Step 2: "Allow all the time" (Android 10+). On Android 11+ the phone opens its settings page for this.
    @PluginMethod
    public void askBackground(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 || getPermissionState("background") == PermissionState.GRANTED) { status(call); return; }
        requestPermissionForAlias("background", call, "afterAsk");
    }

    @PermissionCallback
    private void afterAsk(PluginCall call) { status(call); }

    @PluginMethod
    public void openSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        String uid = call.getString("uid"), key = call.getString("key"), url = call.getString("url"), org = call.getString("org", "dreem");
        if (uid == null || key == null || url == null) { call.reject("uid, key and url are needed"); return; }
        Context c = getContext();
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("uid", uid).putString("key", key).putString("url", url).putString("org", org).apply();
        schedule(c);
        // One send straight away, so "Where's everyone" shows the phone without waiting 15 minutes.
        WorkManager.getInstance(c).enqueueUniqueWork(WORK + "-now", ExistingWorkPolicy.REPLACE,
            new OneTimeWorkRequest.Builder(LocWorker.class).setConstraints(netOn()).build());
        status(call);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopAll(getContext());
        status(call);
    }

    // v61: only for the crash check on the virtual phone – makes the app crash on purpose to prove the crash reporter.
    @PluginMethod
    public void testCrash(PluginCall call) {
        call.resolve();
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
            throw new RuntimeException("dreem crash-report test (virtual phone)");
        }, 500);
    }

    static Constraints netOn() {
        return new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
    }

    static void schedule(Context c) {
        PeriodicWorkRequest w = new PeriodicWorkRequest.Builder(LocWorker.class, 15, TimeUnit.MINUTES)
            .setConstraints(netOn()).build();
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, w);
    }

    static void stopAll(Context c) {
        WorkManager.getInstance(c).cancelUniqueWork(WORK);
        WorkManager.getInstance(c).cancelUniqueWork(WORK + "-now");
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }
}
