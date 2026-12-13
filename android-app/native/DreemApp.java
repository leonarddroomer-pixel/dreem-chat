package com.dreemapps.teamchat;

import android.app.Application;
import android.content.Context;

// v61: the app's own Application class – it starts before anything else (also before Firebase, WorkManager and
// the screen), so the crash reporter catches errors that happen at start-up too.
public class DreemApp extends Application {
    @Override
    protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        CrashReport.install(this);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        CrashReport.sendPending(this);
    }
}
