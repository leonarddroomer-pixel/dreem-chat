package com.dreemapps.teamchat;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

// v60: registers the app's own plugin (work-phone location, Policy M-2) before Capacitor starts.
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkLocPlugin.class); // must come before super.onCreate
        super.onCreate(savedInstanceState);
    }
}
