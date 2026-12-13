#!/bin/sh
# v61: adds the app's own Android code to the generated Capacitor project. Used by both workflows (release build and
# crash check) so they always build the same app. Run from android-app/ after `npx cap add android`.
#  - DreemApp + CrashReport: crash reporter (starts first, sends errors to the server)
#  - MainActivity + WorkLocPlugin + LocWorker: work-phone location (Policy M-2)
set -e
J=android/app/src/main/java/com/dreemapps/teamchat
mkdir -p "$J"
cp native/*.java "$J/"
M=android/app/src/main/AndroidManifest.xml
sed -i 's#<application#<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    <uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" />\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n\n    <application android:name=".DreemApp"#' "$M"
grep -n "LOCATION\|DreemApp" "$M"
G=android/app/build.gradle
sed -i '0,/^dependencies {/s//dependencies {\n    implementation "androidx.work:work-runtime:2.10.0"\n    implementation "com.google.android.gms:play-services-location:21.3.0"/' "$G"
grep -n "work-runtime\|play-services-location" "$G"
P=android/app/proguard-rules.pro
cat >> "$P" <<'KEEP'

# v61b (13/12): 1.0.17 and 1.0.25 closed on start on Arrie's Samsung: the release build's shrinker (R8) removed
# WorkManager's database constructor (NoSuchMethodException WorkDatabase_Impl.<init>). Keep WorkManager, Room and our own code.
-keep class androidx.work.** { *; }
-keep class androidx.room.** { *; }
-keep class * extends androidx.room.RoomDatabase { *; }
-keep class * extends androidx.work.ListenableWorker { *; }
-keep class com.dreemapps.teamchat.** { *; }
KEEP
tail -8 "$P"
ls "$J"
