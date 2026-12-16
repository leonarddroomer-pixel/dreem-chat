#!/bin/sh
# Adds the app's own iPhone settings to the generated Capacitor project. Run from ios-app/ after `npx cap add ios`.
set -e
P=ios/App/App/Info.plist
B=/usr/libexec/PlistBuddy
set_s() { $B -c "Delete :$1" "$P" 2>/dev/null || true; $B -c "Add :$1 string $2" "$P"; }
set_s CFBundleDisplayName "dreem Chat"
# Apple requires a reason for every permission the app may ask for.
set_s NSMicrophoneUsageDescription "dreem Chat uses the microphone to record voice notes."
set_s NSCameraUsageDescription "dreem Chat uses the camera to take photos to send in chats."
set_s NSPhotoLibraryUsageDescription "dreem Chat lets you choose photos to send in chats."
set_s NSPhotoLibraryAddUsageDescription "dreem Chat saves photos you choose to keep."
set_s NSLocationWhenInUseUsageDescription "dreem Chat shares this work phone's location with management while the app is open (Work Phone Location Policy M-2)."
$B -c "Delete :ITSAppUsesNonExemptEncryption" "$P" 2>/dev/null || true
$B -c "Add :ITSAppUsesNonExemptEncryption bool false" "$P"
# App-bound domain: lets the web app's offline store (service worker) work inside the iPhone app.
$B -c "Delete :WKAppBoundDomains" "$P" 2>/dev/null || true
$B -c "Add :WKAppBoundDomains array" "$P"
$B -c "Add :WKAppBoundDomains:0 string leonarddroomer-pixel.github.io" "$P"
plutil -lint "$P"
