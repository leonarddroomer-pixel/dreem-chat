# dreem Chat

Messaging-first management app for dreemFRUIT and dreemFIRE (web app, Firebase project `dreem-chat`, data in africa-south1 Johannesburg).

- `index.html`, `app.css`, `js/ui.js` – screens
- `js/store.js` – app logic (kept apart from screens so it can move into the native Android/iOS build)
- `js/config.js` – public Firebase client config
- `firestore.rules` – security rules (copy of what is published in the Firebase console)
- `sw.js` – offline cache; bump `CACHE` on every release
