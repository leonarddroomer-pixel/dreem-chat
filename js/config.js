// Public Firebase client config for project dreem-chat (safe to ship in app code).
export const firebaseConfig = {
  apiKey: "AIzaSyBbDCCtopsVcbiOBXsGkjCJ2Amwq5j5wJY",
  authDomain: "dreem-chat.firebaseapp.com",
  projectId: "dreem-chat",
  storageBucket: "dreem-chat.firebasestorage.app",
  messagingSenderId: "996759068285",
  appId: "1:996759068285:web:c03398a15182718ee4db14"
};
export const VAPID_KEY = "BGRCnMdHha7YLZ8CFWa7SSHP9lHL0VPfYGsl7ofcktnPxrpXDR_uREbZng2QPq43-pLQSKGDJnl0R6EOisLtrTQ";
// Staff sign in with staff ID + 6-digit PIN; Firebase sees it as email/password.
export const STAFF_EMAIL_DOMAIN = "staff.dreem-chat.app";
export const SDK = "https://www.gstatic.com/firebasejs/11.0.2";
export const DEFAULT_COMPANIES = [
  { id: "dreemfruit", name: "dreemFRUIT" },
  { id: "dreemfire", name: "dreemFIRE" }
];
