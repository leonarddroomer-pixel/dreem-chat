// App logic for dreem Team Chat: auth, staff, chats, messages.
// No DOM code here, so the same module can be reused in a native (Capacitor) build.
import { firebaseConfig, STAFF_EMAIL_DOMAIN, DEFAULT_COMPANIES, VAPID_KEY, API_URL, ORG_ID } from "./config.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth, connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, onAuthStateChanged, updatePassword, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager,
  doc, getDoc, setDoc, updateDoc, collection, query, where, orderBy, limit,
  onSnapshot, serverTimestamp, writeBatch, arrayUnion, arrayRemove, getDocs, startAfter, deleteDoc
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

// Developer testing only: open the app with ?emu=1 to use local Firebase emulators.
const EMU = new URLSearchParams(location.search).has("emu") && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});
export const db = initializeFirestore(app, EMU ? {} : {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
if (EMU) { connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true }); connectFirestoreEmulator(db, "127.0.0.1", 8080); }

const TS = { serverTimestamps: "estimate" };
export const state = { user: null, me: null, staff: {}, chats: [], prefs: { lastRead: {} } };
const subs = [];
const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(what) { listeners.forEach(fn => fn(what)); }

// Sign-in email per staff member. Staff IDs only have to be unique inside one account, so other accounts
// get the account ID in front; dreem keeps the original form so existing sign-ins keep working.
export const emailFor = staffId => {
  const id = String(staffId).trim().toLowerCase();
  return `${ORG_ID === "dreem" ? id : ORG_ID + "--" + id}@${STAFF_EMAIL_DOMAIN}`;
};
const cleanId = s => String(s || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
export const isOwner = () => state.me?.role === "owner";
// v58: is a product switched on for this account? (orgs/{org}.modules; missing = on). Only the owner changes it.
export const hasModule = k => (state.modules || {})[k] !== false;
export async function setModule(k, on) {
  const m = { ...(state.modules || {}), [k]: !!on };
  await updateDoc(doc(db, "orgs", ORG_ID), { modules: m, modulesAt: serverTimestamp(), modulesBy: state.user.uid });
  state.modules = m;
}
// Managers (and the owner) can see everyone's to-do list.
export const isManager = () => isOwner() || state.me?.role === "manager";
export const canCreateGroups = () => isOwner() || !!state.me?.canCreateGroups;

// ---------- setup and sign-in ----------
export async function isSetUp() {
  const s = await getDoc(doc(db, "orgs", ORG_ID, "meta", "setup"));
  return s.exists();
}

export async function loginNames() {
  const snap = await getDocs(collection(db, "orgs", ORG_ID, "loginNames"));
  return snap.docs.map(d => ({ staffId: d.id, ...d.data() }))
    .filter(x => x.active !== false).sort((a, b) => a.name.localeCompare(b.name));
}

export async function setupOwner({ name, staffId, pin }) {
  staffId = cleanId(staffId);
  if (!name || !staffId || !/^\d{6}$/.test(pin)) throw new Error("Name, staff ID and a 6-digit PIN are needed.");
  const cred = await createUserWithEmailAndPassword(auth, emailFor(staffId), pin);
  const uid = cred.user.uid;
  const b = writeBatch(db);
  b.set(doc(db, "orgs", ORG_ID, "meta", "setup"), { ownerUid: uid, at: serverTimestamp() });
  DEFAULT_COMPANIES.forEach(c => b.set(doc(db, "orgs", ORG_ID, "companies", c.id), { name: c.name, addons: {}, createdAt: serverTimestamp() }));
  b.set(doc(db, "orgs", ORG_ID, "staff", uid), {
    name, staffId, role: "owner", canCreateGroups: true, active: true,
    companyIds: DEFAULT_COMPANIES.map(c => c.id), siteId: null, createdAt: serverTimestamp()
  });
  b.set(doc(db, "orgs", ORG_ID, "loginNames", staffId), { name, active: true });
  await b.commit();
}

export async function signIn(staffId, pin) {
  await signInWithEmailAndPassword(auth, emailFor(cleanId(staffId)), pin);
}
export async function signOutNow() { stopAll(); await signOut(auth); }
export async function changeMyPin(pin) {
  if (!/^\d{6}$/.test(pin)) throw new Error("PIN must be 6 digits.");
  await updatePassword(auth.currentUser, pin);
}

export function watchAuth(cb) {
  return onAuthStateChanged(auth, async user => {
    stopAll();
    state.user = user; state.me = null; state.chats = []; state.staff = {};
    if (!user) return cb(null);
    let meSnap;
    try { meSnap = await getDoc(doc(db, "orgs", ORG_ID, "staff", user.uid)); } catch (e) { return cb({ error: e }); }
    if (!meSnap.exists() || meSnap.data().active === false) { await signOut(auth); return cb({ error: new Error("This account is not active.") }); }
    state.me = { uid: user.uid, ...meSnap.data() };
    // v58 (12 Dec 2026): products per account (orgs/{org}.modules – chat / clock); a missing switch counts as on.
    // The owner always gets in, so he can switch a product back on.
    let mods = {}; try { mods = (await getDoc(doc(db, "orgs", ORG_ID))).data()?.modules || {}; } catch (e) { /* offline: assume on */ }
    state.modules = mods;
    if (mods.chat === false && state.me.role !== "owner") { await signOut(auth); return cb({ error: new Error("dreem Chat is not switched on for this account. Ask the owner.") }); }
    startAll();
    cb(state.me);
  });
}

function stopAll() { while (subs.length) { try { subs.pop()(); } catch (e) {} } }

function startAll() {
  const uid = state.user.uid;
  subs.push(onSnapshot(doc(db, "orgs", ORG_ID, "staff", uid), s => { if (s.exists()) { state.me = { uid, ...s.data() }; emit("me"); } }));
  subs.push(onSnapshot(collection(db, "orgs", ORG_ID, "staff"), snap => {
    state.staff = {}; snap.forEach(d => state.staff[d.id] = { uid: d.id, ...d.data() }); emit("staff");
  }));
  subs.push(onSnapshot(doc(db, "orgs", ORG_ID, "prefs", uid), s => { state.prefs = s.exists() ? s.data() : { lastRead: {} }; state.prefs.lastRead ||= {}; emit("prefs"); }));
  const q = isOwner() ? query(collection(db, "orgs", ORG_ID, "chats")) : query(collection(db, "orgs", ORG_ID, "chats"), where("members", "array-contains", uid));
  subs.push(onSnapshot(q, TSsnap => {
    const prev = new Map(state.chats.map(c => [c.id, c.lastAt]));
    state.chats = TSsnap.docs.map(d => ({ id: d.id, ...d.data(TS) }))
      .sort((a, b) => (tsMs(b.lastAt) || tsMs(b.createdAt)) - (tsMs(a.lastAt) || tsMs(a.createdAt)));
    const fresh = state.chats.filter(c => !c.archived && prev.size && tsMs(c.lastAt) > tsMs(prev.get(c.id)) && c.lastFrom !== uid);
    emit("chats");
    if (fresh.length) emit({ type: "incoming", chats: fresh });
  }));
}

export const tsMs = t => (t && t.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : 0);
// v30: change your own sent message (text, or a photo/file caption) within EDIT_MINUTES, like WhatsApp.
export const EDIT_MINUTES = 15;
export const canEdit = (chat, m) => !!(m && state.user && m.from === state.user.uid && chat && !chat.archived
  && ["text", "image", "file"].includes(m.type || "text") && !m.taskId && !m.fwd && !m.pending
  && Date.now() - tsMs(m.at) < EDIT_MINUTES * 60000);
export async function editMessage(chat, m, text, isLast) {
  text = String(text || "").trim();
  if (!text && (m.type || "text") === "text") throw new Error("Type the new message, or tap ✕ to keep the old one.");
  if (!canEdit(chat, m)) throw new Error(`Messages can only be changed in the first ${EDIT_MINUTES} minutes.`);
  if (text === (m.text || "")) return;
  const b = writeBatch(db);
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id, "messages", m.id), { text: text.slice(0, 4000), editedAt: serverTimestamp() });
  // Keep the chat list preview right when the changed message is the newest one.
  if (isLast && chat.lastFrom === state.user.uid) b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: text.slice(0, 120) });
  await b.commit();
}

// ---------- chats ----------
export function chatTitle(c) {
  if (c.type === "self") return "📌 My reminders";
  if (c.type === "direct") {
    // v54: someone else's private chat (owner view) shows both names, so it never looks like my own chat.
    if (!(c.members || []).includes(state.user.uid)) return c.members.map(m => (state.staff[m]?.name || "?").split(" ")[0]).join(" ↔ ");
    const other = c.members.find(m => m !== state.user.uid) || state.user.uid;
    return state.staff[other]?.name || "Direct chat";
  }
  return c.name || "Group";
}
export const isMine = c => (c.members || []).includes(state.user.uid);
// v54: only chats I am in count as unread (the owner's view of other people's chats never shows a badge).
export const isUnread = c => isMine(c) && !c.archived && c.lastAt && c.lastFrom !== state.user.uid && tsMs(c.lastAt) > (state.prefs.lastRead?.[c.id] || 0);
export const isChatAdmin = c => isOwner() || (c.admins || []).includes(state.user.uid);

export async function markRead(chatId) {
  const uid = state.user.uid, now = Date.now();
  const c = state.chats.find(x => x.id === chatId);
  // Skip the write if nothing new arrived since we last marked this chat read.
  if (c && (c.readBy?.[uid] || 0) >= tsMs(c.lastAt) && (state.prefs.lastRead?.[chatId] || 0) >= tsMs(c.lastAt)) return;
  await setDoc(doc(db, "orgs", ORG_ID, "prefs", uid), { lastRead: { [chatId]: now } }, { merge: true });
  if (c && c.members.includes(uid)) await updateDoc(doc(db, "orgs", ORG_ID, "chats", chatId), { ["readBy." + uid]: now });
}
// Read status of one of my messages: "sent" (on server), "read" (every other member has opened the chat since).
export function readState(chat, msg) {
  if (msg.pending) return "pending";
  const others = chat.members.filter(m => m !== state.user.uid);
  const t = tsMs(msg.at);
  const readers = others.filter(m => (chat.readBy?.[m] || 0) >= t);
  return { read: readers.length, of: others.length };
}

export async function openDirect(otherUid) {
  const uid = state.user.uid;
  const id = "dm_" + [uid, otherUid].sort().join("_");
  const ref = doc(db, "orgs", ORG_ID, "chats", id);
  const existing = state.chats.find(c => c.id === id);
  if (!existing) {
    const other = state.staff[otherUid];
    const companyId = (state.me.companyIds || []).find(c => (other?.companyIds || []).includes(c)) || state.me.companyIds?.[0] || null;
    await setDoc(ref, {
      type: "direct", members: [uid, otherUid].sort(), admins: [], companyId, siteId: null,
      createdBy: uid, createdAt: serverTimestamp(), lastAt: null, lastText: "", lastFrom: null
    }, { merge: true });
  }
  return id;
}

export async function createGroup({ name, companyId, memberUids, adminUids }) {
  if (!canCreateGroups()) throw new Error("You are not allowed to create groups.");
  const uid = state.user.uid;
  const members = [...new Set([uid, ...memberUids])];
  const admins = [...new Set([uid, ...(adminUids || [])])].filter(a => members.includes(a));
  const ref = doc(collection(db, "orgs", ORG_ID, "chats"));
  await setDoc(ref, {
    type: "group", name: name.trim(), members, admins, companyId, siteId: null,
    createdBy: uid, createdAt: serverTimestamp(), lastAt: null, lastText: "", lastFrom: null
  });
  return ref.id;
}
// Owner archives a group: it disappears from everyone's chat list and nobody can post in it,
// but all messages, photos and to-do history are kept (the owner can still open it and restore it).
export const archiveGroup = (chatId, on) => updateDoc(doc(db, "orgs", ORG_ID, "chats", chatId),
  { archived: !!on, archivedAt: on ? serverTimestamp() : null, archivedBy: state.user.uid });
export const renameGroup = (id, name) => updateDoc(doc(db, "orgs", ORG_ID, "chats", id), { name: name.trim() });
export const addMember = (id, u) => updateDoc(doc(db, "orgs", ORG_ID, "chats", id), { members: arrayUnion(u) });
export const removeMember = (id, u) => updateDoc(doc(db, "orgs", ORG_ID, "chats", id), { members: arrayRemove(u), admins: arrayRemove(u) });
export const makeAdmin = (id, u) => updateDoc(doc(db, "orgs", ORG_ID, "chats", id), { admins: arrayUnion(u) });
export const removeAdmin = (id, u) => updateDoc(doc(db, "orgs", ORG_ID, "chats", id), { admins: arrayRemove(u) });

// ---------- messages ----------
const PAGE = 40;
export function watchMessages(chatId, cb) {
  const q = query(collection(db, "orgs", ORG_ID, "chats", chatId, "messages"), orderBy("at", "desc"), limit(PAGE));
  return onSnapshot(q, { includeMetadataChanges: true }, snap => {
    cb(snap.docs.map(d => ({ id: d.id, pending: d.metadata.hasPendingWrites, ...d.data(TS) })).reverse(), snap.size === PAGE ? snap.docs[snap.docs.length - 1] : null);
  });
}
export async function olderMessages(chatId, cursor) {
  if (!cursor) return { list: [], cursor: null };
  const q = query(collection(db, "orgs", ORG_ID, "chats", chatId, "messages"), orderBy("at", "desc"), startAfter(cursor), limit(PAGE));
  const snap = await getDocs(q);
  return { list: snap.docs.map(d => ({ id: d.id, ...d.data(TS) })).reverse(), cursor: snap.size === PAGE ? snap.docs[snap.docs.length - 1] : null };
}
// Short summary of a message, for reply quotes, forwarding and sharing.
export function msgSnippet(m) {
  if (!m) return "";
  if (m.type === "voice") return "🎤 Voice note" + (m.transcript ? ": " + m.transcript : "");
  if (m.type === "image") return "📷 Photo" + (m.text ? ": " + m.text : "");
  if (m.type === "file") return "📎 " + (m.name || "File") + (m.text ? ": " + m.text : "");
  return m.text || "";
}
// Reply quote stored on the new message (like WhatsApp): who said it and a short copy of what they said.
export const replyRef = m => m ? { id: m.id, from: m.from || "", type: m.type || "text", text: msgSnippet(m).slice(0, 200) } : null;
export function sendText(chat, text, reply = null) {
  text = text.trim();
  if (!text) return;
  const uid = state.user.uid;
  const b = writeBatch(db);
  const ref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
  b.set(ref, {
    from: uid, text: text.slice(0, 4000), type: "text", at: serverTimestamp(),
    companyId: chat.companyId || null, siteId: chat.siteId || null, ...(reply ? { reply: replyRef(reply) } : {})
  });
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: text.slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  // Not awaited: Firestore shows it at once and sends when there is signal; then the server pushes it.
  b.commit().then(() => { emit({ type: "sent" }); notifyServer(chat.id, ref.id); }).catch(e => emit({ type: "error", error: e }));
}
// v45: send later. scheduled/{id} {chatId, from, text, reply?, sendAt, createdAt}; the server's 5-minute cron posts it
// as a normal message from the sender at sendAt (then deletes this record). Only the sender sees or cancels it.
export function scheduleText(chat, text, sendAt, reply = null) {
  text = String(text || "").trim(); if (!text) return Promise.resolve();
  return setDoc(doc(collection(db, "orgs", ORG_ID, "scheduled")), { chatId: chat.id, from: state.user.uid, text: text.slice(0, 4000),
    sendAt: sendAt instanceof Date ? sendAt : new Date(sendAt), createdAt: serverTimestamp(), ...(reply ? { reply: replyRef(reply) } : {}) });
}
export function watchScheduled(cb) {
  return onSnapshot(query(collection(db, "orgs", ORG_ID, "scheduled"), where("from", "==", state.user.uid)),
    s => cb(s.docs.map(d => ({ id: d.id, ...d.data(TS) }))), () => cb([]));
}
export const cancelScheduled = id => deleteDoc(doc(db, "orgs", ORG_ID, "scheduled", id));
// Next Monday 07:00 (or today 07:00 if it is Monday before 07:00), in the phone's time.
export function nextMonday7(from = new Date()) {
  const d = new Date(from); d.setHours(7, 0, 0, 0);
  const add = (8 - d.getDay()) % 7; d.setDate(d.getDate() + (add === 0 && from >= d ? 7 : add));
  return d;
}
export const isWeekend = (d = new Date()) => d.getDay() === 0 || d.getDay() === 6;
// v45: undo for a bought / not needed tick.
export const setBuyOpen = item => updateDoc(doc(db, "orgs", ORG_ID, "buy", item.id), { status: "open", doneAt: null, doneBy: null, doneName: null });
// Voice note stored inside the message (small Opus/AAC recording as a data URL, max ~3 minutes).
export const MAX_VOICE_CHARS = 900000;
export function sendVoice(chat, dataUrl, seconds, reply = null) {
  if (!dataUrl || dataUrl.length > MAX_VOICE_CHARS) throw new Error("Voice note is too long. Keep it under 3 minutes.");
  const uid = state.user.uid;
  const b = writeBatch(db);
  const ref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
  b.set(ref, {
    from: uid, type: "voice", audio: dataUrl, seconds: Math.round(seconds), text: "", at: serverTimestamp(),
    companyId: chat.companyId || null, siteId: chat.siteId || null, ...(reply ? { reply: replyRef(reply) } : {})
  });
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: "🎤 Voice note (" + fmtSecs(seconds) + ")", lastAt: serverTimestamp(), lastFrom: uid });
  b.commit().then(() => { emit({ type: "sent" }); notifyServer(chat.id, ref.id); }).catch(e => emit({ type: "error", error: e }));
}
// Forward a copy of a message into another chat (photos/files keep the same stored copy).
export function forwardMessage(chat, m) {
  const uid = state.user.uid;
  const b = writeBatch(db);
  const ref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
  const base = { from: uid, fwd: true, at: serverTimestamp(), companyId: chat.companyId || null, siteId: chat.siteId || null };
  let d;
  if (m.type === "voice") d = { type: "voice", audio: m.audio, seconds: m.seconds || 0, text: "", ...(m.transcript ? { transcript: m.transcript } : {}) };
  else if (m.type === "image" || m.type === "file") d = { type: m.type, url: m.url, name: m.name || "file", size: m.size || 0, w: m.w || 0, h: m.h || 0, mime: m.mime || "", text: m.text || "" };
  else d = { type: "text", text: (m.text || "").slice(0, 4000) };
  b.set(ref, { ...base, ...d });
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: ("↪ " + msgSnippet(m)).slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  b.commit().then(() => { emit({ type: "sent" }); notifyServer(chat.id, ref.id); }).catch(e => emit({ type: "error", error: e }));
}
export const fmtSecs = s => Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0");

// ---------- staff admin (owner) ----------
export async function addStaff({ name, staffId, pin, companyIds, role, canCreateGroups }) {
  if (!isOwner()) throw new Error("Only the owner can add staff.");
  staffId = cleanId(staffId);
  if (!name || !staffId || !/^\d{6}$/.test(pin)) throw new Error("Name, staff ID and a 6-digit PIN are needed.");
  // A second app instance creates the login without signing the owner out.
  const tmp = initializeApp(firebaseConfig, "tmp-" + Date.now());
  let uid;
  try {
    const tmpAuth = getAuth(tmp);
    if (EMU) connectAuthEmulator(tmpAuth, "http://127.0.0.1:9099", { disableWarnings: true });
    const cred = await createUserWithEmailAndPassword(tmpAuth, emailFor(staffId), pin);
    uid = cred.user.uid;
  } finally { await deleteApp(tmp).catch(() => {}); }
  const b = writeBatch(db);
  b.set(doc(db, "orgs", ORG_ID, "staff", uid), {
    name: name.trim(), staffId, role: role || "member", canCreateGroups: !!canCreateGroups,
    active: true, companyIds, siteId: null, createdAt: serverTimestamp()
  });
  b.set(doc(db, "orgs", ORG_ID, "loginNames", staffId), { name: name.trim(), active: true });
  await b.commit();
  return uid;
}
export async function updateStaff(uid, patch) {
  const b = writeBatch(db);
  b.update(doc(db, "orgs", ORG_ID, "staff", uid), patch);
  // Location Policy: a deactivated person's last position is deleted.
  if (patch.active === false) b.delete(doc(db, "orgs", ORG_ID, "locations", uid));
  const s = state.staff[uid];
  if (s && ("active" in patch || "name" in patch)) {
    b.set(doc(db, "orgs", ORG_ID, "loginNames", s.staffId), { name: patch.name ?? s.name, active: patch.active ?? s.active }, { merge: true });
  }
  await b.commit();
}
export async function companies() {
  const snap = await getDocs(collection(db, "orgs", ORG_ID, "companies"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ---------- tasks (to-do list) ----------
// A task can be made from any message. Closing it posts "done" back into the chat it came from.
export const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
// Portfolios (v29): the owner's to-dos are split into these. Personal is always private (only its owner sees it).
export const PORTFOLIOS = [["fire", "dreemFIRE"], ["fruit", "dreemFRUIT"], ["admin", "Admin"], ["personal", "Personal"], ["other", "Other"]];
// v68: dreemFRUIT is split into areas. Each area is its own portfolio value (rules check it); who sees all of an
// area is set by the owner in meta/todoAreas.see = { field: [uids], office: [...], packshed: [...] }.
export const AREAS = [["field", "Field"], ["office", "Office"], ["packshed", "Packshed"]];
export const isArea = p => AREAS.some(a => a[0] === p);
export const pfMain = p => isArea(p) ? "fruit" : (p || "other");
export const PF_ALL = [["fire", "dreemFIRE"], ["fruit", "dreemFRUIT – general"], ...AREAS.map(([k, l]) => [k, "dreemFRUIT · " + l]), ["admin", "Admin"], ["personal", "Personal"], ["other", "Other"]];
export const portfolioName = p => isArea(p) ? "dreemFRUIT · " + AREAS.find(a => a[0] === p)[1] : (PORTFOLIOS.find(x => x[0] === p) || ["other", "Other"])[1];
export function watchTodoAreas(cb) { return onSnapshot(doc(db, "orgs", ORG_ID, "meta", "todoAreas"), s => cb((s.exists() && s.data().see) || {}), () => cb({})); }
export const saveTodoAreas = see => setDoc(doc(db, "orgs", ORG_ID, "meta", "todoAreas"), { see, updatedAt: serverTimestamp(), by: state.user.uid });
export const portfolioFor = companyId => companyId === "dreemfire" ? "fire" : companyId === "dreemfruit" ? "fruit" : "other";
// Who sees which to-dos (v29):
// - the owner sees all; everyone sees to-dos they are part of (people: made it, it is theirs, named on it);
// - plus the owner's grid todoVis/{me}.see = { assigneeUid: [portfolios] } – never private ones.
// One query per (person, portfolio) so the database rules can check each one.
export function watchTasks(cb) {
  const uid = state.user.uid, col = collection(db, "orgs", ORG_ID, "tasks");
  const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data(TS) }));
  if (isOwner()) { state.todoSee = null; return onSnapshot(query(col), snap => cb(rows(snap))); }
  const parts = new Map(); let subs = [];
  const all = () => { const m = new Map(); parts.forEach(l => l.forEach(t => m.set(t.id, t))); cb([...m.values()]); };
  const listen = (key, q) => onSnapshot(q, snap => { parts.set(key, rows(snap)); all(); }, e => { console.warn("tasks", key, e.code); parts.delete(key); all(); });
  const own = listen("own", query(col, where("people", "array-contains", uid)));
  const vis = onSnapshot(doc(db, "orgs", ORG_ID, "todoVis", uid), s => {
    subs.forEach(u => u()); subs = [];
    [...parts.keys()].filter(k => k !== "own").forEach(k => parts.delete(k));
    const see = (s.exists() && s.data().see) || {};
    state.todoSee = see;
    for (const [a, pfs] of Object.entries(see)) for (const p of pfs || []) if (p !== "personal" && a !== uid)
      subs.push(listen(a + "/" + p, query(col, where("assignee", "==", a), where("private", "==", false), where("portfolio", "==", p))));
    all();
  }, () => { state.todoSee = {}; });
  // v68: every to-do in the dreemFRUIT areas the owner ticked me for (meta/todoAreas).
  let asubs = [];
  const areas = watchTodoAreas(see => {
    asubs.forEach(u => u()); asubs = [];
    [...parts.keys()].filter(k => k.startsWith("area/")).forEach(k => parts.delete(k));
    state.myAreas = AREAS.map(a => a[0]).filter(a => (see[a] || []).includes(uid));
    for (const a of state.myAreas) asubs.push(listen("area/" + a, query(col, where("portfolio", "==", a), where("private", "==", false))));
    all();
  });
  return () => { own(); vis(); areas(); subs.forEach(u => u()); asubs.forEach(u => u()); };
}
// Owner: change a to-do's portfolio (also confirms an AI-suggested one).
export const setTaskPortfolio = (task, p) => updateDoc(doc(db, "orgs", ORG_ID, "tasks", task.id), { portfolio: p, private: p === "personal" || task.source === "email", pfCheck: false });
// Owner: the "who sees whose to-dos" grid.
export function watchTodoVis(cb) {
  return onSnapshot(collection(db, "orgs", ORG_ID, "todoVis"), snap => cb(Object.fromEntries(snap.docs.map(d => [d.id, d.data().see || {}]))));
}
export const setTodoVis = (viewer, see) => setDoc(doc(db, "orgs", ORG_ID, "todoVis", viewer), { see, updatedAt: serverTimestamp(), by: state.user.uid });
// Named to-do lists (e.g. Orchard, Packhouse, Workshop, dreemFIRE office). Tasks can belong to one list.
export function watchLists(cb) {
  return onSnapshot(collection(db, "orgs", ORG_ID, "lists"), snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name))));
}
export async function createList(name, companyId) {
  name = String(name || "").trim(); if (!name) throw new Error("Give the list a name.");
  const ref = doc(collection(db, "orgs", ORG_ID, "lists"));
  await setDoc(ref, { name: name.slice(0, 60), companyId: companyId || null, siteId: null, createdBy: state.user.uid, createdAt: serverTimestamp() });
  return ref.id;
}
export const setTaskList = (task, listId) => updateDoc(doc(db, "orgs", ORG_ID, "tasks", task.id), { listId: listId || null });
// v32: one responsible person (assignee) per to-do, plus optional "involved" people who see it, get told and can reply,
// but only the responsible person, the person who made it, or the owner can tick it off.
export const canTick = t => !!(t && state.user && (isOwner() || t.assignee === state.user.uid || t.createdBy === state.user.uid || (isFamily() && (t.people || []).includes(state.user.uid))));
// v48: family / outside people (staff.kind "family"): only their own to-dos, lists the owner shares, buy lists he gives
// them and chats. To-dos they give to staff wait for the owner's OK (task.approval).
export const isFamily = () => state.me?.kind === "family";
export const ownerUid = () => Object.values(state.staff).find(p => p?.role === "owner")?.uid || "";
export async function setInvolved(t, involved) {
  if (!canTick(t)) throw new Error("Only the responsible person or the person who made it can change this.");
  const inv = [...new Set(involved)].filter(u => u && u !== t.assignee);
  const added = inv.filter(u => !(t.involved || []).includes(u));
  await updateDoc(doc(db, "orgs", ORG_ID, "tasks", t.id), { involved: inv, people: [...new Set([t.createdBy, t.assignee, ...inv])] });
  if (added.length) callApi("taskPush", { taskId: t.id, only: added }).catch(() => {});
}
// v59: the owner may change any to-do – the words, who is responsible, the date and who else is involved.
// The new responsible person is told by push; the old one drops off unless they made it or stay involved.
export async function ownerEditTask(t, { text, assignee, due, involved }) {
  if (!isOwner()) throw new Error("Only the owner can change someone else's to-do.");
  text = String(text || "").trim(); if (!text) throw new Error("Write what needs to be done.");
  const inv = [...new Set(involved || [])].filter(u => u && u !== assignee);
  const keep = (t.people || []).filter(u => u !== t.assignee && u !== t.createdBy && !(t.involved || []).includes(u)); // e.g. shared-list people
  const people = [...new Set([t.createdBy, assignee, ...inv, ...keep])];
  await updateDoc(doc(db, "orgs", ORG_ID, "tasks", t.id), {
    text: text.slice(0, 500), assignee, due: due || "", involved: inv, people,
    editedAt: serverTimestamp(), editedBy: state.user.uid
  });
  const told = [...new Set([assignee !== t.assignee ? assignee : null, ...inv.filter(u => !(t.involved || []).includes(u))])].filter(u => u && u !== state.user.uid);
  if (told.length) callApi("taskPush", { taskId: t.id, only: told }).catch(() => {});
}
export async function createTask({ chat, msgId, text, assignee, due, listId, portfolio, involved, email }) {
  const uid = state.user.uid, fam = isFamily(), own = ownerUid();
  text = text.trim(); if (!text) throw new Error("Write what needs to be done.");
  // v48: a to-do from a family / outside person for a staff member goes to the owner first for his OK.
  let approval = null;
  if (fam && assignee !== uid && assignee !== own) {
    if (!state.me.giveTodos) throw new Error("You can give to-dos to yourself or " + (state.staff[own]?.name || "the owner") + ".");
    approval = { state: "wait", ask: assignee, askName: state.staff[assignee]?.name || "", by: uid }; assignee = own; involved = [];
  }
  // v48: lists the owner shares (lists.shareWith) – everyone it is shared with sees the to-dos on it.
  let shared = [];
  if (listId) { try { shared = (await getDoc(doc(db, "orgs", ORG_ID, "lists", listId))).data()?.shareWith || []; } catch (e) {} }
  const b = writeBatch(db);
  const ref = doc(collection(db, "orgs", ORG_ID, "tasks"));
  const companyId = chat?.companyId || state.me.companyIds?.[0] || null;
  // Personal only for a to-do you make for yourself; it is private.
  const pf = fam ? "personal" : portfolio === "personal" && assignee !== uid ? "other" : (portfolio || portfolioFor(companyId));
  const inv = [...new Set(involved || [])].filter(u => u && u !== assignee);
  b.set(ref, {
    text: text.slice(0, 500), assignee, createdBy: uid, people: [...new Set([uid, assignee, ...inv, ...shared])], involved: inv, ...(approval ? { approval } : {}),
    due: due || "", status: "open", chatId: chat?.id || null, msgId: msgId || null, listId: listId || null,
    portfolio: pf, private: pf === "personal" || (!!email && assignee === uid && isOwner()),   // v64: staff email to-dos follow the "who sees whose to-dos" grid
    ...(email ? { source: "email", emailLink: String(email.link || "").slice(0, 300), emailSubject: String(email.subject || "").slice(0, 200),
      emailSummary: String(email.summary || "").slice(0, 600), emailFrom: String(email.from || "").slice(0, 200), emailThread: String(email.thread || "").slice(0, 40), emailId: String(email.gmailId || "").slice(0, 40) } : {}),
    companyId, siteId: null, block: null,
    createdAt: serverTimestamp(), doneAt: null
  });
  let mref = null;
  if (chat) {
    const who = assignee === uid ? "me" : (state.staff[assignee]?.name || "");
    const withWho = inv.length ? ` (with ${inv.map(u => u === uid ? "me" : (state.staff[u]?.name || "").split(" ")[0]).join(", ")})` : "";
    const line = `📌 To-do for ${who}${withWho}: ${text}` + (due ? (due === today() ? " (today)" : ` (by ${due})`) : "");
    mref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
    b.set(mref, { from: uid, type: "text", text: line.slice(0, 4000), at: serverTimestamp(), companyId: chat.companyId || null, siteId: null, taskId: ref.id });
    b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: line.slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  }
  await b.commit();
  // Tell the person: through the chat (push to its members), or directly if the to-do was made outside a chat.
  if (chat) notifyServer(chat.id, mref.id);
  // Someone outside the chat (or no chat at all): push straight to them.
  if ([assignee, ...inv].some(u => u !== uid && (!chat || !chat.members.includes(u)))) callApi("taskPush", { taskId: ref.id }).catch(() => {});
  return ref.id;
}
// The person it is for taps "Got it" so the sender knows it has been seen.
export const ackTask = task => updateDoc(doc(db, "orgs", ORG_ID, "tasks", task.id), { ackAt: serverTimestamp(), ackBy: state.user.uid });
export async function setTaskDone(task, done) {
  const uid = state.user.uid;
  const b = writeBatch(db);
  b.update(doc(db, "orgs", ORG_ID, "tasks", task.id), { status: done ? "done" : "open", doneAt: done ? serverTimestamp() : null, doneBy: done ? uid : null });
  const chat = task.chatId && state.chats.find(c => c.id === task.chatId);
  if (done && chat && (chat.members.includes(uid) || isOwner())) {
    const line = `✅ ${state.me.name} finished: ${task.text}`;
    b.set(doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages")), { from: uid, type: "text", text: line.slice(0, 4000), at: serverTimestamp(), companyId: chat.companyId || null, siteId: null, taskId: task.id });
    b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: line.slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  }
  await b.commit();
}

// ---------- buy list ----------
// Anyone adds what must be bought; whoever buys it ticks it off ("Bought" or "Not needed").
// v41: several buy lists. meta/buyLists.lists = {id: {name, order, def}}; buyPerms/{uid}.lists = {id: level}.
// Level 0 nothing, 1 See, 2 Add, 3 Buy (tick off), 4 Manage (edit, move, delete). A person with no cell gets
// the list's "def" level; the owner always has 4. Rules check the same thing (not only hidden in the app).
export const BUY_LEVELS = [[0, "–"], [1, "See"], [2, "Add"], [3, "Buy"], [4, "Manage"]];
export const BUY_START = { farm: { name: "dreemFRUIT farm", order: 1, def: 3 }, packshed: { name: "Packshed", order: 2, def: 3 }, fire: { name: "dreemFIRE", order: 3, def: 3 }, home: { name: "Personal / house", order: 4, def: 0 } };
export function buyLevel(listId, lists = state.buyLists, mine = state.buyMine) {
  if (isOwner()) return 4;
  if (mine && mine[listId] != null) return mine[listId];
  return (lists?.[listId]?.def) || 0;
}
export function buyListArr(lists = state.buyLists) {
  return Object.entries(lists || {}).map(([id, l]) => ({ id, ...l })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name));
}
// Shows each list the person may see: open items plus what was done in the last 14 days.
export function watchBuy(cb) {
  state.buyLists = state.buyLists || null; state.buyMine = state.buyMine || null;
  const per = {}; // listId -> {open, done, u}
  let gotLists = false, gotMine = false;
  const map = s => s.docs.map(d => ({ id: d.id, ...d.data(TS) }));
  const out = () => cb(Object.values(per).flatMap(p => p.open.concat(p.done.filter(x => x.status !== "open"))));
  const sync = () => {
    if (!gotLists || !gotMine) return;
    const want = buyListArr().filter(l => buyLevel(l.id) >= 1).map(l => l.id);
    for (const id of Object.keys(per)) if (!want.includes(id)) { per[id].u(); delete per[id]; }
    for (const id of want) if (!per[id]) {
      const p = per[id] = { open: [], done: [] };
      const base = collection(db, "orgs", ORG_ID, "buy");
      const u1 = onSnapshot(query(base, where("listId", "==", id), where("status", "==", "open")), s => { p.open = map(s); out(); }, e => console.warn("buy open", id, e));
      const u2 = onSnapshot(query(base, where("listId", "==", id), where("doneAt", ">=", new Date(Date.now() - 14 * 864e5))), s => { p.done = map(s); out(); }, e => console.warn("buy done", id, e));
      p.u = () => { u1(); u2(); };
    }
    out();
  };
  const uL = onSnapshot(doc(db, "orgs", ORG_ID, "meta", "buyLists"), s => { state.buyLists = s.exists() ? (s.data().lists || {}) : {}; gotLists = true; sync(); }, () => { state.buyLists = {}; gotLists = true; sync(); });
  const uM = onSnapshot(doc(db, "orgs", ORG_ID, "buyPerms", state.user.uid), s => { state.buyMine = s.exists() ? (s.data().lists || {}) : {}; gotMine = true; sync(); }, () => { state.buyMine = {}; gotMine = true; sync(); });
  return () => { uL(); uM(); Object.values(per).forEach(p => p.u()); };
}
// Owner: the lists and everyone's levels.
export function watchBuyPerms(cb) {
  return onSnapshot(collection(db, "orgs", ORG_ID, "buyPerms"), s => cb(Object.fromEntries(s.docs.map(d => [d.id, d.data().lists || {}]))), () => cb({}));
}
export function saveBuyLists(lists) { return setDoc(doc(db, "orgs", ORG_ID, "meta", "buyLists"), { lists, updatedAt: serverTimestamp(), updatedBy: state.user.uid }); }
export function saveBuyPerms(uid, lists) { return setDoc(doc(db, "orgs", ORG_ID, "buyPerms", uid), { lists, updatedAt: serverTimestamp(), updatedBy: state.user.uid }); }
// Owner, once: create the first lists and put every older item (no listId) on the farm list.
export async function buyStart() {
  const ref = doc(db, "orgs", ORG_ID, "meta", "buyLists");
  const cur = await getDoc(ref);
  if (!cur.exists()) await saveBuyLists(BUY_START);
  const s = await getDocs(collection(db, "orgs", ORG_ID, "buy"));
  const old = s.docs.filter(d => !d.data().listId);
  for (let i = 0; i < old.length; i += 400) {
    const b = writeBatch(db); old.slice(i, i + 400).forEach(d => b.update(d.ref, { listId: "farm" })); await b.commit();
  }
  return { made: !cur.exists(), moved: old.length };
}
// Manage level: change an item (what, qty, notes, urgent, list) or delete it.
export function updateBuy(item, ch) {
  const o = {};
  if (ch.what != null) { const w = String(ch.what).trim(); if (!w) throw new Error("Write what must be bought."); o.what = w.slice(0, 200); }
  if (ch.qty != null) o.qty = String(ch.qty).trim().slice(0, 60);
  if (ch.notes != null) o.notes = String(ch.notes).trim().slice(0, 500);
  if (ch.forr != null) o.forr = ch.forr;
  if (ch.urgent != null) o.urgent = !!ch.urgent;
  if (ch.buyer !== undefined) o.buyer = ch.buyer || null;
  if (ch.listId) o.listId = ch.listId;
  return updateDoc(doc(db, "orgs", ORG_ID, "buy", item.id), o);
}
export function deleteBuy(item) { return deleteDoc(doc(db, "orgs", ORG_ID, "buy", item.id)); }
// ---------- dreemFIRE orders to ship (v23) ----------
// ship/{key}: one row per order in "1. Ship today" of the dreemFIRE orders sheet (copied by the server every 15 min
// after the 07:00 Qoblex refresh). status open → packed (ticked here or on the hub) → gone (no longer on the sheet,
// i.e. shipped in Qoblex). meta/shipList.viewers = who sees the list (plus owner and managers).
export function watchShip(cb) {
  let unsubList = null;
  const unsubMeta = onSnapshot(doc(db, "orgs", ORG_ID, "meta", "shipList"), m => {
    const can = isManager() || (m.exists() && (m.data().viewers || []).includes(state.user?.uid));
    if (!can) { if (unsubList) { unsubList(); unsubList = null; } return cb(null); }
    if (unsubList) return;
    unsubList = onSnapshot(query(collection(db, "orgs", ORG_ID, "ship"), where("status", "in", ["open", "packed"])),
      s => cb(s.docs.map(d => ({ id: d.id, ...d.data(TS) }))), () => cb(null));
  }, () => cb(null));
  return () => { unsubMeta(); if (unsubList) unsubList(); };
}
export function setShipPacked(item, packed) {
  return updateDoc(doc(db, "orgs", ORG_ID, "ship", item.id), packed
    ? { status: "packed", packedAt: serverTimestamp(), packedBy: state.user.uid, packedName: state.me?.name || "" }
    : { status: "open", packedAt: null, packedBy: null, packedName: null });
}
export async function createBuy({ chat, msgId, what, qty, forr, urgent, notes, buyer, listId }) {
  const uid = state.user.uid;
  listId = listId || buyListArr().find(l => buyLevel(l.id) >= 2)?.id;
  if (!listId) throw new Error("You may not add to any buy list – ask Leonard.");
  what = String(what || "").trim(); if (!what) throw new Error("Write what must be bought.");
  qty = String(qty || "").trim();
  const b = writeBatch(db), ref = doc(collection(db, "orgs", ORG_ID, "buy"));
  b.set(ref, {
    what: what.slice(0, 200), qty: qty.slice(0, 60), forr: forr || "", urgent: !!urgent, notes: String(notes || "").trim().slice(0, 500),
    by: uid, byName: state.me.name, buyer: buyer || null, status: "open", listId, chatId: chat?.id || null, msgId: msgId || null,
    companyId: chat?.companyId || state.me.companyIds?.[0] || null, siteId: null, createdAt: serverTimestamp(), doneAt: null, doneBy: null
  });
  let mref = null;
  if (chat) {
    const line = `🛒 To buy: ${what}` + (qty ? ` · ${qty}` : "") + (urgent ? " (urgent)" : "") + (buyer ? ` – for ${buyer === uid ? "me" : state.staff[buyer]?.name || ""} to buy` : "");
    mref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
    b.set(mref, { from: uid, type: "text", text: line.slice(0, 4000), at: serverTimestamp(), companyId: chat.companyId || null, siteId: null, buyId: ref.id });
    b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: line.slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  }
  await b.commit();
  if (chat) notifyServer(chat.id, mref.id);
  callApi("buyPush", { buyId: ref.id }).catch(() => {});
  return ref.id;
}
// op: "bought" or "no" (not needed any more). Posts back into the chat it came from and tells the person who asked.
export async function setBuyDone(item, op) {
  const uid = state.user.uid, b = writeBatch(db);
  b.update(doc(db, "orgs", ORG_ID, "buy", item.id), { status: op === "bought" ? "bought" : "no", doneAt: serverTimestamp(), doneBy: uid, doneName: state.me.name });
  const chat = item.chatId && state.chats.find(c => c.id === item.chatId);
  if (chat && !chat.archived && (chat.members.includes(uid) || isOwner())) {
    const line = op === "bought" ? `🛒✅ ${state.me.name} bought: ${item.what}` : `🛒 Not needed any more: ${item.what} (${state.me.name})`;
    b.set(doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages")), { from: uid, type: "text", text: line.slice(0, 4000), at: serverTimestamp(), companyId: chat.companyId || null, siteId: null, buyId: item.id });
    b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: line.slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  }
  await b.commit();
  if (item.by !== uid) callApi("buyPush", { buyId: item.id }).catch(() => {});
}

// ---------- personal notes ----------
// Private to each person (nobody else, not even the owner, can read them). A note can have a reminder time;
// the server pushes it within ~5 minutes of that time (Cloud Scheduler job "dreem-chat-note-reminders").
export function watchNotes(cb) {
  const q = query(collection(db, "orgs", ORG_ID, "notes"), where("owner", "==", state.user.uid));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data(TS) }))));
}
// keep: a reminder that already went off and was not changed (stays as "reminded", not sent again).
export async function saveNote(id, { text, remindAt, keep }) {
  text = String(text || "").trim(); if (!text) throw new Error("Write something first.");
  const r = keep ? new Date(keep) : remindAt ? new Date(remindAt) : null;
  const data = { text: text.slice(0, 10000), remindAt: r, pending: !keep && !!r && r.getTime() > Date.now() - 60000, updatedAt: serverTimestamp() };
  if (!keep) data.remindedAt = null;
  if (id) await updateDoc(doc(db, "orgs", ORG_ID, "notes", id), data);
  else await setDoc(doc(collection(db, "orgs", ORG_ID, "notes")), { ...data, owner: state.user.uid, createdAt: serverTimestamp() });
}
export const deleteNote = id => deleteDoc(doc(db, "orgs", ORG_ID, "notes", id));

// v36: to-do suggestions from the owner's email (written by the server from the hub installer's Gmail reader).
export function watchEmailSug(cb) {
  if (!isOwner() && !state.me?.emailTodos) { cb([]); return () => {}; }   // v64: also staff with email to-dos switched on
  return onSnapshot(query(collection(db, "orgs", ORG_ID, "emailSug"), where("owner", "==", state.user.uid), where("status", "==", "open")),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data(TS) })).sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt))), () => cb([]));
}
export const closeEmailSug = (s, status, taskId) => updateDoc(doc(db, "orgs", ORG_ID, "emailSug", s.id), { status, doneAt: serverTimestamp(), taskId: taskId || null });
export async function addEmailSug(s, over = {}) {
  const assignee = over.assignee || s.assignee || state.user.uid, involved = over.involved || s.involved || [];
  const id = await createTask({ chat: null, text: over.text || s.text, assignee, due: over.due || s.due || "", listId: over.listId || "",
    portfolio: over.portfolio || s.portfolio || "", involved, email: { link: s.link, subject: s.subject, summary: s.summary, from: s.from, thread: s.thread, gmailId: s.gmailId || s.id } });
  await closeEmailSug(s, "added", id);
  // v46: forward the real email only to the people Leonard ticked (never automatic).
  for (const u of over.forwardTo || []) await queueEmailFwd(s, u, over.text || s.text).catch(() => {});
  return id;
}
// v65: "Done" – the job was already done before it was ticked here. Keeps a record: a private to-do for me, ticked off at once (no pushes).
export async function doneEmailSug(s) {
  const id = await createTask({ chat: null, text: s.text, assignee: state.user.uid, due: s.due || "", listId: "", portfolio: s.portfolio || "", involved: [],
    email: { link: s.link, subject: s.subject, summary: s.summary, from: s.from, thread: s.thread, gmailId: s.gmailId || s.id } });
  await setTaskDone({ id, chatId: null }, true);
  await closeEmailSug(s, "added", id);
  return id;
}
// v46: forward the original email to someone (needs their email under Admin › staff). The email reader sends it.
export async function queueEmailFwd(s, uid, text) {
  const p = state.staff[uid];
  if (!p?.email) throw new Error(`Add ${p?.name || "their"} email address under ☰ › Admin – staff first.`);
  await setDoc(doc(collection(db, "orgs", ORG_ID, "emailFwd")), { gmailId: s.gmailId || s.id, to: p.email, toName: p.name, toUid: uid, subject: String(s.subject || "").slice(0, 200),
    text: String(text || "").slice(0, 300), by: state.user.uid, status: "wait", createdAt: serverTimestamp() });
}
// v46: email rules (owner) – meta/emailRules.rules [{id, from, subject, action "never"|"assign", assignee, involved}].
export function watchEmailRules(cb) { return onSnapshot(doc(db, "orgs", ORG_ID, "meta", "emailRules"), s => cb(s.exists() ? s.data().rules || [] : []), () => cb([])); }
export const saveEmailRules = rules => setDoc(doc(db, "orgs", ORG_ID, "meta", "emailRules"), { rules: rules.slice(0, 200), updatedAt: serverTimestamp() });
export async function addEmailRule(r) {
  const cur = (await getDoc(doc(db, "orgs", ORG_ID, "meta", "emailRules"))).data()?.rules || [];
  await saveEmailRules([...cur, { id: "r" + Date.now().toString(36), from: "", subject: "", action: "never", assignee: "", involved: [], ...r }]);
}
export const emailAddr = from => (String(from || "").match(/<([^>]+)>/) || [null, String(from || "").trim()])[1].toLowerCase();
// v46: "looks done" – owner says not yet (stops asking for this to-do).
export const clearDoneHint = t => updateDoc(doc(db, "orgs", ORG_ID, "tasks", t.id), { doneHint: false });

// v36: calendar appointments. events/{id}: title, date (YYYY-MM-DD), start/end ("HH:MM" or ""), owner (who made it),
// people (who it is for, incl. the owner), note. To-dos with a due date show on the calendar too.
export function watchEvents(cb) {
  return onSnapshot(query(collection(db, "orgs", ORG_ID, "events"), where("people", "array-contains", state.user.uid)),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data(TS) }))), () => cb([]));
}
export async function saveEvent(id, { title, date, start, end, people, note }) {
  title = String(title || "").trim(); if (!title) throw new Error("Give the appointment a name.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) throw new Error("Choose a date.");
  const uid = state.user.uid;
  const data = { title: title.slice(0, 200), date, start: start || "", end: (start && end) || "", note: String(note || "").slice(0, 2000), updatedAt: serverTimestamp() };
  if (id) {
    const cur = (await getDoc(doc(db, "orgs", ORG_ID, "events", id))).data() || {};
    data.people = [...new Set([cur.owner || uid, ...(people || [])])];
    await updateDoc(doc(db, "orgs", ORG_ID, "events", id), data);
    return id;
  }
  const ref = doc(collection(db, "orgs", ORG_ID, "events"));
  await setDoc(ref, { ...data, owner: uid, people: [...new Set([uid, ...(people || [])])], companyId: state.me.companyIds?.[0] || null, createdAt: serverTimestamp() });
  if ((people || []).some(u => u !== uid)) callApi("eventPush", { eventId: ref.id }).catch(() => {});
  return ref.id;
}
export const deleteEvent = id => deleteDoc(doc(db, "orgs", ORG_ID, "events", id));
// Private link for Google / Outlook / iPhone calendar (server makes one per person).
export const calLink = () => callApi("calLink", {});

// v33: push-to-talk. The server (AI) turns one spoken command into actions; the app reads them back and runs them.
// v43: also sends the buy lists this person may add to, so "add gloves to the Packshed list" lands on the right one.
export const voiceCommand = (audio, mime) => callApi("voiceCommand", { audio, mime, buyLists: buyListArr().filter(l => buyLevel(l.id) >= 2).map(l => ({ id: l.id, name: l.name })) });
// A message from push-to-talk: the recording as a voice note, with the clean message text as its transcript
// (vc: true tells the server not to transcribe it again or suggest a to-do from it).
export function sendVoiceCmd(chat, dataUrl, seconds, text) {
  if (!dataUrl || dataUrl.length > MAX_VOICE_CHARS) throw new Error("That recording is too long. Keep it under 3 minutes.");
  const uid = state.user.uid;
  const b = writeBatch(db);
  const ref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
  b.set(ref, {
    from: uid, type: "voice", audio: dataUrl, seconds: Math.round(seconds), text: "", transcript: String(text || "").slice(0, 4000), vc: true, at: serverTimestamp(),
    companyId: chat.companyId || null, siteId: chat.siteId || null
  });
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: ("🎤 " + (text || "Voice note")).slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  return b.commit().then(() => { emit({ type: "sent" }); notifyServer(chat.id, ref.id); return ref.id; });
}

// ---------- server (push notifications, AI to-do suggestions, PIN reset) ----------
export async function callApi(action, data = {}) {
  if (!state.user) throw new Error("Not signed in");
  const token = await state.user.getIdToken();
  const r = await fetch(API_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ action, orgId: ORG_ID, ...data }) });
  const j = await r.json().catch(() => ({ ok: false, error: "Server error " + r.status }));
  if (!j.ok) throw new Error(j.error || "Server error");
  return j;
}
// Messages whose push has not gone out yet (e.g. sent with no signal) are retried when signal returns.
const pending = new Map();
async function notifyServer(chatId, msgId) {
  pending.set(msgId, chatId);
  try { await callApi("notify", { chatId, msgId }); pending.delete(msgId); } catch (e) { /* retried on "online" */ }
}
if (typeof window !== "undefined") window.addEventListener("online", () => [...pending].forEach(([m, c]) => notifyServer(c, m)));

// v47e: turn the 06:30 "Good morning" summary in 📌 My reminders off/on (server checks prefs.noMorning).
export const setMorningOff = off => setDoc(doc(db, "orgs", ORG_ID, "prefs", state.user.uid), { noMorning: !!off }, { merge: true });
// v48: the owner says yes / no to a to-do a family / outside person gave a staff member.
export async function approveTask(t, ok) {
  const a = t.approval || {}, ref = doc(db, "orgs", ORG_ID, "tasks", t.id);
  if (!ok) return updateDoc(ref, { approval: { ...a, state: "no", at: serverTimestamp() }, status: "done", doneAt: serverTimestamp(), doneBy: state.user.uid });
  const pf = portfolioFor(state.staff[a.ask]?.companyIds?.[0] || null);
  await updateDoc(ref, { assignee: a.ask, people: [...new Set([...(t.people || []), a.ask])], approval: { ...a, state: "ok", at: serverTimestamp() }, portfolio: pf === "personal" ? "other" : pf, private: false });
  callApi("taskPush", { taskId: t.id, only: [a.ask] }).catch(() => {});
}
// v48: owner shares a to-do list with people (family / outside people or staff): they see every to-do on it.
export async function shareList(listId, uids) {
  const ref = doc(db, "orgs", ORG_ID, "lists", listId), old = (await getDoc(ref)).data()?.shareWith || [];
  await updateDoc(ref, { shareWith: uids, updatedAt: serverTimestamp() });
  const add = uids.filter(u => !old.includes(u)), gone = old.filter(u => !uids.includes(u));
  const s = await getDocs(query(collection(db, "orgs", ORG_ID, "tasks"), where("listId", "==", listId)));
  for (const d of s.docs) {
    const x = d.data(); if (x.status !== "open") continue;
    const ppl = [...new Set([...(x.people || []).filter(u => !gone.includes(u) || u === x.assignee || u === x.createdBy || (x.involved || []).includes(u)), ...add])];
    if (ppl.join() !== (x.people || []).join()) await updateDoc(d.ref, { people: ppl });
  }
}
// v50: work instructions (from Piet's plans, RDT layout). Any manager writes and approves; everyone else (not family)
// reads approved ones. instrReads/{instrId}_{uid} = "I have read this".
const icol = () => collection(db, "orgs", ORG_ID, "instructions");
export function watchInstructions(cb) {
  if (isFamily()) { cb([]); return () => {}; }
  const q = isManager() ? icol() : query(icol(), where("status", "==", "approved"));
  return onSnapshot(q, s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => cb([]));
}
const ilines = v => (Array.isArray(v) ? v : String(v || "").split("\n")).map(x => String(x).trim()).filter(Boolean).slice(0, 40).map(x => x.slice(0, 600));
export async function saveInstruction(x) {
  if (!isManager()) throw new Error("Only managers can change work instructions.");
  const title = String(x.title || "").trim().slice(0, 120); if (!title) throw new Error("Give the instruction a name.");
  const d = { title, ref: String(x.ref || "").trim().slice(0, 40), activity: String(x.activity || "").trim().slice(0, 60), jobType: x.jobType || "",
    blocks: ilines(String(x.blocks || "").replace(/,/g, "\n")).map(b => b.toUpperCase().slice(0, 20)), blockNotes: x.blockNotes || {},
    season: String(x.season || "").slice(0, 20), stepsAf: ilines(x.stepsAf), stepsEn: ilines(x.stepsEn), tools: ilines(x.tools), info: ilines(x.info),
    source: String(x.source || "").slice(0, 200), status: "draft", updatedBy: state.user.uid, updatedAt: serverTimestamp() };
  if (x.id) { await updateDoc(doc(icol(), x.id), { ...d, revision: (x.revision || 1) + (x.status === "approved" ? 1 : 0) }); return x.id; }
  const ref = doc(icol()); await setDoc(ref, { ...d, revision: 1, createdBy: state.user.uid, createdAt: serverTimestamp() }); return ref.id;
}
export const approveInstruction = x => updateDoc(doc(icol(), x.id), { status: "approved", approvedBy: state.user.uid, approvedAt: serverTimestamp() });
export const deleteInstruction = id => deleteDoc(doc(icol(), id));
export const markInstrRead = x => setDoc(doc(db, "orgs", ORG_ID, "instrReads", x.id + "_" + state.user.uid), { instr: x.id, uid: state.user.uid, revision: x.revision || 1, at: serverTimestamp() });
export async function myInstrRead(x) { try { return (await getDoc(doc(db, "orgs", ORG_ID, "instrReads", x.id + "_" + state.user.uid))).data() || null; } catch (e) { return null; } }
export async function instrReadBy(id) { const s = await getDocs(query(collection(db, "orgs", ORG_ID, "instrReads"), where("instr", "==", id))); return s.docs.map(d => d.data()); }
// v53: inside the Android app (Capacitor) push goes through Android's own system. Its token is saved as "and:<token>"
// so the server sends it a visible notification (browsers get data-only messages that sw.js shows).
const nativePush = () => { try { return window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.PushNotifications || null : null; } catch (e) { return null; } };
export const isNativeApp = () => { try { return !!window.Capacitor?.isNativePlatform?.(); } catch (e) { return false; } };
let nativeTapSet = false;
async function enableNativePush(P) {
  let perm = await P.checkPermissions();
  if (perm.receive !== "granted") perm = await P.requestPermissions();
  if (perm.receive !== "granted") throw new Error("Notifications are off – allow them in the phone's Settings › Apps › dreem Chat › Notifications.");
  try { await Promise.resolve(P.createChannel({ id: "dreem", name: "Messages", description: "Chat messages and to-dos", importance: 5, visibility: 1, vibration: true })); } catch (e) {}
  if (!nativeTapSet) {
    nativeTapSet = true;
    P.addListener("pushNotificationActionPerformed", a => window.dispatchEvent(new CustomEvent("dreem-push-tap", { detail: a?.notification?.data || {} })));
  }
  const hs = [];
  const token = await new Promise((res, rej) => {
    let done = false; const fin = (f, v) => { if (!done) { done = true; f(v); } };
    Promise.resolve(P.addListener("registration", t => fin(res, t.value))).then(h => hs.push(h)); // v57: the app bridge returns the handle itself, not a promise
    Promise.resolve(P.addListener("registrationError", e => fin(rej, new Error("Push registration failed " + (e?.error || ""))))).then(h => hs.push(h));
    Promise.resolve().then(() => P.register()).catch(e => fin(rej, e));
    setTimeout(() => fin(rej, new Error("The phone gave no push token – check the internet and try again.")), 20000);
  }).finally(() => hs.forEach(h => { try { h.remove(); } catch (e) {} }));
  await setDoc(doc(db, "orgs", ORG_ID, "prefs", state.user.uid), { tokens: arrayUnion("and:" + token) }, { merge: true });
  localStorage.setItem("dreemPush", "1");
  return token;
}
// Push notifications: ask permission, get this phone's push token, save it under prefs/{uid}.tokens.
export async function enablePush() {
  const P = nativePush(); if (P) return enableNativePush(P);
  if (!("Notification" in window) || !("serviceWorker" in navigator)) throw new Error("This phone does not support notifications here. Add the app to the home screen first.");
  const p = await Notification.requestPermission();
  if (p !== "granted") throw new Error("Notifications are blocked in the phone settings.");
  const { getMessaging, getToken, isSupported } = await import("https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging.js");
  if (!(await isSupported())) throw new Error("Push is not supported in this browser.");
  const reg = await navigator.serviceWorker.ready;
  const t = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!t) throw new Error("Could not get a push token.");
  await setDoc(doc(db, "orgs", ORG_ID, "prefs", state.user.uid), { tokens: arrayUnion(t) }, { merge: true });
  localStorage.setItem("dreemPush", "1");
  return t;
}
// Refresh the token quietly on each start if push was switched on before.
export function refreshPush() {
  const P = nativePush(); if (P) { enableNativePush(P).catch(() => {}); return; } // Android app: always registered
  try { if (localStorage.getItem("dreemPush") === "1" && Notification.permission === "granted") enablePush().catch(() => {}); } catch (e) {}
}

// AI to-do suggestions: the server reads each new text message and may suggest a to-do for the sender to confirm.
// Everyone in the chat sees the suggestion (owner sees all); anyone can add it for anyone or dismiss it.
export function watchSuggestions(cb) {
  const q = isOwner() ? query(collection(db, "orgs", ORG_ID, "suggestions"), where("status", "==", "open"))
    : query(collection(db, "orgs", ORG_ID, "suggestions"), where("members", "array-contains", state.user.uid));
  return onSnapshot(q, snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(s => s.status === "open")), () => cb([]));
}
export async function acceptSuggestion(sg, edits = {}) {
  const chat = state.chats.find(c => c.id === sg.chatId);
  await createTask({ chat, msgId: sg.msgId, text: edits.text ?? sg.text, assignee: edits.assignee || sg.assignee || state.user.uid, due: edits.due || sg.due, listId: edits.listId || null });
  await updateDoc(doc(db, "orgs", ORG_ID, "suggestions", sg.id), { status: "added", by: state.user.uid });
}
export const dismissSuggestion = sg => updateDoc(doc(db, "orgs", ORG_ID, "suggestions", sg.id), { status: "no", by: state.user.uid });

// Owner sets a new PIN for someone who forgot theirs (done on the server).
export const resetPin = (uid, pin) => callApi("resetPin", { uid, pin: String(pin) });

// ---------- location (work phones; see the Location Policy) ----------
// Only the latest position per person is kept (locations/{uid}); owner and managers can see it.
const WORK_HOURS = [5, 20]; // 05:00–20:00 phone time
const inWorkHours = () => { const h = new Date().getHours(); return h >= WORK_HOURS[0] && h < WORK_HOURS[1]; };
export function shareLocation(force) {
  if (isFamily()) return Promise.resolve(null); // v48: never for family / outside people
  return new Promise((resolve, reject) => {
    if (!state.user || !navigator.geolocation) return reject(new Error("This phone can't share its location here."));
    if (!force && !inWorkHours()) return resolve(null);
    navigator.geolocation.getCurrentPosition(async pos => {
      const c = pos.coords;
      try {
        await setDoc(doc(db, "orgs", ORG_ID, "locations", state.user.uid), {
          lat: Math.round(c.latitude * 1e6) / 1e6, lng: Math.round(c.longitude * 1e6) / 1e6, acc: Math.round(c.accuracy || 0),
          at: serverTimestamp(), by: force ? "request" : "auto"
        });
        resolve(c);
      } catch (e) { reject(e); }
    }, e => reject(new Error(e.code === 1 ? "Location is blocked. Allow location for this app in the phone settings." : "Could not get a GPS fix. Try again outside.")),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  });
}
// While the app is open in work hours: send on start, when it comes back to the screen, and every 15 minutes.
let locTimer = null;
export function startLocationSharing() {
  const go = () => { if (document.visibilityState === "visible") shareLocation(false).catch(() => {}); };
  go();
  document.addEventListener("visibilitychange", go);
  clearInterval(locTimer); locTimer = setInterval(go, 15 * 60 * 1000);
}
// v60: work-phone location in the background (Android app only, Policy M-2). After the person agrees, the phone's own
// task (WorkLoc plugin) sends the position about every 15 minutes between 05:00 and 20:00, also when the app is closed.
// The server keeps only the latest position; "Stop" ends it at once (the phone's next send is refused and it switches off).
const workLoc = () => { try { return window.Capacitor?.Plugins?.WorkLoc || null; } catch (e) { return null; } };
export const bgLocAvailable = () => isNativeApp() && !!workLoc() && !isFamily();
export const bgLocAgreed = () => !!(state.me?.locConsent?.at && !state.me.locConsent.withdrawnAt);
export async function bgLocStatus() { try { return await Promise.resolve(workLoc().status()); } catch (e) { return null; } }
export const bgLocAskLocation = () => Promise.resolve(workLoc().askLocation());
export const bgLocAskBackground = () => Promise.resolve(workLoc().askBackground());
export const bgLocOpenSettings = () => Promise.resolve(workLoc().openSettings());
export async function bgLocStart(lang) {
  const r = await callApi("locConsent", { agree: true, lang: lang === "af" ? "af" : "en", device: navigator.userAgent.slice(0, 80) });
  await Promise.resolve(workLoc().start({ uid: state.user.uid, key: r.key, url: r.url || API_URL, org: ORG_ID }));
  return r;
}
export async function bgLocStop() {
  try { await Promise.resolve(workLoc()?.stop()); } catch (e) {}
  return callApi("locConsent", { agree: false });
}
export function watchLocations(cb) {
  return onSnapshot(collection(db, "orgs", ORG_ID, "locations"), snap => cb(snap.docs.map(d => ({ uid: d.id, ...d.data(TS) }))), () => cb([]));
}
// Owner/managers: ask one person (uid) or everyone ("all") to send their location now.
export const requestLocation = uid => callApi("locate", { uid });

// ---------- photos and attachments (Firebase Storage, chats/{chatId}/...) ----------
const MAX_FILE = 20 * 1024 * 1024;
let storageMod = null;
async function storage() {
  storageMod ||= await import("https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js");
  return { ...storageMod, st: storageMod.getStorage(app) };
}
// Photos are shrunk on the phone first (longest side 1600 px, JPEG) so they send fast on farm signal.
export async function shrinkPhoto(file, max = 1600, q = 0.75) {
  const img = await createImageBitmap(file).catch(() => null);
  if (!img) return { blob: file, w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, "image/jpeg", q));
  return { blob: blob && blob.size < file.size ? blob : file, w: c.width, h: c.height };
}
// v71: 📥 File it – the owner and managers send photos / documents with a note (what must happen with it) to the
// hub's "Files to sort" inbox. fileIn/{id} {by, byName, biz fruit|fire, note, files [{url, name, type, size}],
// status wait|saved|error, at}. The hub installer collects them every 10 minutes (server fileInGet / fileInDone)
// and a daily Claude task files them by the note. Photos stay separate JPGs, sharper than chat photos (2400 px).
export const canFileIn = () => isManager();
export async function sendFileIn({ biz, note, files }, onProgress) {
  if (!files.length) throw new Error("Add a photo or a file first.");
  const uid = state.user.uid, ref = doc(collection(db, "orgs", ORG_ID, "fileIn")), out = [];
  const { st, ref: sref, uploadBytesResumable, getDownloadURL } = await storage();
  for (let i = 0; i < files.length; i++) {
    const f = files[i], img = /^image\//.test(f.type || "");
    const blob = img ? (await shrinkPhoto(f, 2400, 0.82)).blob : f;
    if (blob.size > MAX_FILE) throw new Error(`${f.name || "That file"} is too big (max 20 MB).`);
    const name = img ? `photo-${i + 1}.jpg` : (f.name || "file").replace(/[^\w.\- ]/g, "_").slice(0, 80);
    const type = img ? "image/jpeg" : (f.type || "application/octet-stream");
    const r = sref(st, `orgs/${ORG_ID}/filein/${uid}/${ref.id}-${i + 1}-${name}`);
    const task = uploadBytesResumable(r, blob, { contentType: type });
    await new Promise((res, rej) => task.on("state_changed", s => onProgress && onProgress((i + s.bytesTransferred / s.totalBytes) / files.length), rej, res));
    out.push({ url: await getDownloadURL(r), name, type, size: blob.size });
  }
  await setDoc(ref, { by: uid, byName: state.me.name, biz: biz === "fire" ? "fire" : "fruit", note: String(note || "").trim().slice(0, 2000), files: out, status: "wait", at: serverTimestamp() });
  return ref.id;
}
export function watchFileIn(cb) {
  return onSnapshot(query(collection(db, "orgs", ORG_ID, "fileIn"), where("by", "==", state.user.uid)),
    s => cb(s.docs.map(d => ({ id: d.id, ...d.data(TS) })).sort((a, b) => tsMs(b.at) - tsMs(a.at)).slice(0, 8)), () => cb([]));
}
// Spoken note → text (server AI). audio = base64 without the data: prefix.
export const transcribeNote = (audio, mime) => callApi("transcribe", { audio, mime });
// kind: "image" or "file". onProgress(0..1). Caption goes in text.
export async function sendAttachment(chat, file, kind, caption = "", onProgress, reply = null) {
  const uid = state.user.uid;
  let blob = file, w = 0, h = 0;
  if (kind === "image") ({ blob, w, h } = await shrinkPhoto(file));
  if (blob.size > MAX_FILE) throw new Error("That file is too big (max 20 MB).");
  const ref = doc(collection(db, "orgs", ORG_ID, "chats", chat.id, "messages"));
  const name = (kind === "image" ? "photo.jpg" : file.name || "file").replace(/[^\w.\- ]/g, "_").slice(0, 80);
  const { st, ref: sref, uploadBytesResumable, getDownloadURL } = await storage();
  const r = sref(st, `orgs/${ORG_ID}/chats/${chat.id}/${ref.id}-${name}`);
  const task = uploadBytesResumable(r, blob, { contentType: kind === "image" ? "image/jpeg" : (file.type || "application/octet-stream") });
  await new Promise((res, rej) => task.on("state_changed", s => onProgress && onProgress(s.bytesTransferred / s.totalBytes), rej, res));
  const url = await getDownloadURL(r);
  caption = String(caption || "").trim().slice(0, 4000);
  const label = kind === "image" ? "📷 Photo" : "📎 " + name;
  const b = writeBatch(db);
  b.set(ref, { from: uid, type: kind, url, name, size: blob.size, w, h, mime: kind === "image" ? "image/jpeg" : (file.type || ""), text: caption,
    at: serverTimestamp(), companyId: chat.companyId || null, siteId: chat.siteId || null, ...(reply ? { reply: replyRef(reply) } : {}) });
  b.update(doc(db, "orgs", ORG_ID, "chats", chat.id), { lastText: (caption ? label + ": " + caption : label).slice(0, 120), lastAt: serverTimestamp(), lastFrom: uid });
  await b.commit();
  emit({ type: "sent" });
  notifyServer(chat.id, ref.id);
}

// ---------- v37: word list, repeating to-dos, team report ----------
// Word list (meta/vocab): words the AI keeps getting wrong – "heard" = what it writes, "means" = the right word.
export function watchVocab(cb) {
  return onSnapshot(doc(db, "orgs", ORG_ID, "meta", "vocab"), s => cb((s.exists() && s.data().items) || []), () => cb([]));
}
export const saveVocab = items => setDoc(doc(db, "orgs", ORG_ID, "meta", "vocab"), { items: items.slice(0, 200), updatedAt: serverTimestamp(), by: state.user.uid });
// Repeating to-dos (repeats/{id}). The server puts each one on the to-do list a few days before it is due.
export function watchRepeats(cb) {
  const col = collection(db, "orgs", ORG_ID, "repeats"), uid = state.user.uid;
  const rows = snap => snap.docs.map(d => ({ id: d.id, ...d.data(TS) }));
  if (isManager()) return onSnapshot(query(col), s => cb(rows(s)), () => cb([]));
  const parts = { a: [], c: [] }, all = () => { const m = new Map(); [...parts.a, ...parts.c].forEach(r => m.set(r.id, r)); cb([...m.values()]); };
  const u1 = onSnapshot(query(col, where("assignee", "==", uid)), s => { parts.a = rows(s); all(); }, () => {});
  const u2 = onSnapshot(query(col, where("createdBy", "==", uid)), s => { parts.c = rows(s); all(); }, () => {});
  return () => { u1(); u2(); };
}
export async function addRepeat(f) {
  const text = String(f.text || "").trim().slice(0, 500);
  if (!text) throw new Error("Type what needs to be done.");
  const pf = f.portfolio || portfolioFor(state.staff[f.assignee]?.companyIds?.[0]);
  const r = { text, assignee: f.assignee, involved: (f.involved || []).filter(u => u !== f.assignee), portfolio: pf, listId: f.listId || null,
    freq: f.freq, day: +f.day || 1, month: +f.month || 1, lead: Math.max(0, Math.min(60, +f.lead || 0)), createdBy: state.user.uid,
    companyId: state.staff[f.assignee]?.companyIds?.[0] || null, active: true, lastDue: null, createdAt: serverTimestamp() };
  await setDoc(doc(collection(db, "orgs", ORG_ID, "repeats")), r);
}
export const setRepeatActive = (id, on) => updateDoc(doc(db, "orgs", ORG_ID, "repeats", id), { active: !!on });
export const deleteRepeat = id => deleteDoc(doc(db, "orgs", ORG_ID, "repeats", id));
export const repeatWords = r => {
  const dn = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const mn = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const s = { workday: "Every working day", weekly: "Every " + dn[r.day || 1], monthly: `Every month on the ${r.day || 1}${["th", "st", "nd", "rd"][((r.day % 100) - 20) % 10] || ["th", "st", "nd", "rd"][r.day % 100] || "th"}`,
    monthEnd: "Last working day of the month", yearly: `Every year on ${r.day || 1} ${mn[r.month || 1]}` }[r.freq] || r.freq;
  return s + (r.lead ? ` · on the list ${r.lead} day${r.lead > 1 ? "s" : ""} before` : "");
};
export const canSeeReport = () => isManager() || state.me?.reports === true;
export const teamReport = (from, to) => callApi("report", { from, to });

// ---------- v38: Planner module – setup (farms, teams, blocks, job types, who may do what) ----------
// Data (all under orgs/{org}/): planFarms/{farmId} {name, hoursPerDay, saturday, sections[]},
// planTeams/{farmId}_{id} {farmId, id, name, people, section, order, active}, planBlocks/{farmId}_{code} {farmId, code, crop, cultivar, ha, section},
// jobTypes/{id} {code (clocking activity code), label, area, group, plan, team, target (man-hours per ha), perHa},
// planHist/{farmId}_{jobTypeId} {blocks: {C6a: {"2024/25": MH/ha, …}}} (from the clocking history), planPerms/{uid} {farms: {farmId: {rights, teams}}}.
export const PLAN_RIGHTS = [["view", "See plan"], ["add", "Add jobs"], ["plan", "Plan / move"], ["tick", "Tick progress"], ["history", "See history & estimates"], ["targets", "See targets"], ["setTargets", "Set targets"], ["report", "Friday report"], ["costs", "Costs"]];
const pcol = n => collection(db, "orgs", ORG_ID, n), pdoc = (n, id) => doc(db, "orgs", ORG_ID, n, id);
export function watchPlanSetup(cb) {
  const st = { farms: [], teams: [], types: [], perms: {}, ready: 0 };
  const send = () => cb({ ...st });
  const rows = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  const subs = [
    onSnapshot(pcol("planFarms"), s => { st.farms = rows(s).sort((a, b) => a.name.localeCompare(b.name)); st.ready |= 1; send(); }, () => {}),
    onSnapshot(pcol("planTeams"), s => { st.teams = rows(s).sort((a, b) => (a.order ?? 99) - (b.order ?? 99)); st.ready |= 2; send(); }, () => {}),
    onSnapshot(pcol("jobTypes"), s => { st.types = rows(s).sort((a, b) => a.label.localeCompare(b.label)); st.ready |= 4; send(); }, () => {}),
    isManager()
      ? onSnapshot(pcol("planPerms"), s => { st.perms = Object.fromEntries(s.docs.map(d => [d.id, d.data().farms || {}])); send(); }, () => {})
      : onSnapshot(pdoc("planPerms", state.user.uid), s => { st.perms = s.exists() ? { [state.user.uid]: s.data().farms || {} } : {}; send(); }, () => {})
  ];
  return () => subs.forEach(u => u());
}
// Rights of the signed-in person on a farm. Owner: everything. Managers with no row in the grid: everything (the grid can limit them).
export function planRights(setup, farmId) {
  const all = Object.fromEntries(PLAN_RIGHTS.map(([k]) => [k, true]));
  if (isOwner()) return { ...all, teams: "all" };
  const mine = setup?.perms?.[state.user.uid]?.[farmId];
  if (!mine) return isManager() ? { ...all, teams: "all" } : { teams: [] };
  return { ...(mine.rights || {}), teams: mine.teams || "all" };
}
export const planOn = setup => isManager() || Object.values(setup?.perms?.[state.user?.uid] || {}).some(f => f.rights?.view);
export const saveTeam = (farmId, t) => setDoc(pdoc("planTeams", farmId + "_" + t.id), { ...t, farmId, updatedAt: serverTimestamp() }, { merge: true });
export const saveJobType = (id, patch) => updateDoc(pdoc("jobTypes", id), { ...patch, updatedAt: serverTimestamp() });
export const savePerms = (uid, farms) => setDoc(pdoc("planPerms", uid), { farms, updatedAt: serverTimestamp(), by: state.user.uid });
export async function planBlocks(farmId) {
  const s = await getDocs(query(pcol("planBlocks"), where("farmId", "==", farmId)));
  return s.docs.map(d => d.data()).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}
export async function planHist(farmId, typeId) {
  const s = await getDoc(pdoc("planHist", farmId + "_" + typeId));
  return s.exists() ? s.data().blocks || {} : {};
}
// One-off setup from a JSON pack (owner): farm, teams, blocks, job types and history. Existing teams and job types keep their edits.
export async function planSeed(p) {
  if (!isOwner()) throw new Error("Owner only");
  const f = p.farm, ops = [];
  ops.push([pdoc("planFarms", f.id), { name: f.name, hoursPerDay: f.hoursPerDay, saturday: f.saturday, sections: f.sections }, true]);
  const have = new Set((await getDocs(pcol("planTeams"))).docs.map(d => d.id));
  p.teams.forEach(t => { if (!have.has(f.id + "_" + t.id)) ops.push([pdoc("planTeams", f.id + "_" + t.id), { ...t, farmId: f.id, active: true }, false]); });
  p.blocks.forEach(b => ops.push([pdoc("planBlocks", f.id + "_" + b.code.replace(/\//g, "-")), { ...b, farmId: f.id }, false]));
  const haveT = new Set((await getDocs(pcol("jobTypes"))).docs.map(d => d.id));
  p.jobTypes.forEach(t => { if (!haveT.has(t.id)) ops.push([pdoc("jobTypes", t.id), t, false]); });
  Object.entries(p.hist || {}).forEach(([code, blocks]) => { const t = p.jobTypes.find(x => x.code === code); if (t) ops.push([pdoc("planHist", f.id + "_" + t.id), { farmId: f.id, type: t.id, blocks }, false]); });
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(([r, d, m]) => b.set(r, d, m ? { merge: true } : {}));
    await b.commit();
  }
  return ops.length;
}

// ---------- v39: Planner jobs (job list, My week) ----------
// planJobs/{id} {farmId, title, type, blocks[], allBlocks, team, day ("" = no day yet), len (working days), people, named[],
//   anytime ("when there is time"), progress 0..4 (not yet, ¼, ½, ¾, done), status open|done, source, createdBy, …}
export function watchPlanJobs(farmId, cb) {
  return onSnapshot(query(pcol("planJobs"), where("farmId", "==", farmId)),
    s => cb(s.docs.map(d => ({ id: d.id, ...d.data(TS) }))), e => { console.warn("planJobs", e.code); cb([]); });
}
export async function savePlanJob(j) {
  const data = {
    farmId: j.farmId, title: String(j.title || "").trim().slice(0, 200), type: j.type || "", blocks: (j.blocks || []).slice(0, 60), allBlocks: !!j.allBlocks,
    team: j.team || "", day: j.day || "", len: Math.max(1, Math.min(60, +j.len || 1)), people: Math.max(0, Math.min(500, +j.people || 0)),
    named: (j.named || []).slice(0, 30), anytime: !!j.anytime, todoId: j.todoId || "", series: j.series || "", machine: String(j.machine || "").slice(0, 30), updatedAt: serverTimestamp()
  };
  if (!data.title) throw new Error("Type what the job is.");
  if (j.id) { await updateDoc(pdoc("planJobs", j.id), data); return j.id; }
  const ref = doc(pcol("planJobs"));
  await setDoc(ref, { ...data, progress: 0, status: "open", source: j.source || "typed", createdBy: state.user.uid, createdAt: serverTimestamp() });
  return ref.id;
}
export const deletePlanJob = id => deleteDoc(pdoc("planJobs", id));
// v47: which tractor / machine (from the team's machines list) does the job.
export const setPlanJobMachine = (j, machine) => updateDoc(pdoc("planJobs", j.id), { machine: String(machine || "").slice(0, 30), updatedAt: serverTimestamp() });
export const setPlanProgress = (j, p) => updateDoc(pdoc("planJobs", j.id), {
  progress: p, status: p >= 4 ? "done" : "open", doneAt: p >= 4 ? serverTimestamp() : null, doneBy: p >= 4 ? state.user.uid : null,
  progressAt: serverTimestamp(), progressBy: state.user.uid });
export const planParse = (farmId, data) => callApi("planParse", { farmId, ...data });
// How long a job should take. v43: each block uses its own history (average MH/ha of the last two finished seasons,
// from planHist) when there is one, else the job type's target. Man-hours ÷ people ÷ hours per day = days.
export function seasonOf(d = new Date()) { const y = d.getFullYear(), m = d.getMonth() + 1, s = m >= 6 ? y : y - 1; return `${s}/${String((s + 1) % 100).padStart(2, "0")}`; }
export function blockRate(hist, code) {
  const h = hist && hist[code]; if (!h) return null;
  const cur = seasonOf(), done = Object.keys(h).filter(s => s < cur).sort().slice(-2).map(s => +h[s]).filter(v => v >= 1);
  return done.length ? done.reduce((a, b) => a + b, 0) / done.length : null;
}
export function planEstimate(j, setup, blocks, farm, hist) {
  const t = setup.types.find(x => x.id === j.type);
  const bl = j.allBlocks ? blocks : blocks.filter(b => (j.blocks || []).includes(b.code));
  const ha = bl.reduce((a, b) => a + (+b.ha || 0), 0);
  if (!t || !ha) return null;
  let mh = 0, fromHist = 0;
  for (const b of bl) { const r = blockRate(hist, b.code); if (r != null) { mh += r * (+b.ha || 0); fromHist++; } else if (t.perHa && t.target) mh += t.target * (+b.ha || 0); }
  if (!mh) return null;
  const team = setup.teams.find(x => x.farmId === j.farmId && x.id === j.team);
  const ppl = +j.people || +team?.people || 0, hpd = +farm?.hoursPerDay || 9;
  const left = mh * (4 - Math.min(4, j.progress || 0)) / 4;
  return { ha, target: t.target, mh, left, ppl, hours: ppl ? mh / ppl : null, days: ppl ? mh / ppl / hpd : null, hpd, fromHist, nBlocks: bl.length,
    rate: mh / ha, needPpl: d => Math.ceil(left / (Math.max(1, d) * hpd)) };
}
// Working days a job covers from its start day (Sundays skipped; Saturdays only if the farm works them).
export function planDays(j, farm) {
  if (!j.day) return [];
  const out = [], d = new Date(j.day + "T12:00:00");
  while (out.length < (j.len || 1)) {
    const wd = d.getDay();
    if (wd !== 0 && (wd !== 6 || farm?.saturday)) out.push(d.toLocaleDateString("en-CA"));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

// ---------- v40: week planner (drag and drop, rolling over) ----------
export const movePlanJob = (j, to) => updateDoc(pdoc("planJobs", j.id), { team: to.team ?? j.team ?? "", day: to.anytime ? "" : (to.day ?? j.day ?? ""), anytime: !!to.anytime, updatedAt: serverTimestamp() });
export const rollPlanJob = (j, day, len) => updateDoc(pdoc("planJobs", j.id), { day, len, rolled: (j.rolled || 0) + 1, rolledFrom: j.rolledFrom || j.day, rolledAt: serverTimestamp(), updatedAt: serverTimestamp() });
// v43: TMS hours. planActuals/{farmId}_{date} {farmId, date, rows:[{code, type, block, mh, n}], people, file, loadedBy, loadedAt}.
// One TMS "Hours And Clocking" CSV = one or more days; loading a day again replaces it.
export function parseTms(text, types, blocks) {
  const rows = []; let i = 0, cur = [], field = "", q = false;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') q = false; else field += c; }
    else if (c === '"') q = true; else if (c === ",") { cur.push(field); field = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; cur.push(field); field = ""; if (cur.some(x => x !== "")) rows.push(cur); cur = []; }
    else field += c;
  }
  if (field || cur.length) { cur.push(field); rows.push(cur); }
  const head = (rows.shift() || []).map(h => h.replace(/^\ufeff/, "").trim());
  const col = n => head.indexOf(n), cD = col("Date"), cE = col("Employee Number"), cA = col("Allocations");
  if (cD < 0 || cA < 0) throw new Error("This doesn't look like a TMS \"Hours And Clocking\" file (no Date / Allocations columns).");
  const byCode = Object.fromEntries(types.map(x => [String(x.code).toLowerCase(), x.id]));
  const codes = new Map(blocks.map(b => [String(b.code).toLowerCase(), b.code]));
  const days = {};
  for (const r of rows) {
    const m = String(r[cD] || "").match(/^(\d{1,2})-(\d{1,2})-(\d{2,4})$/); if (!m) continue;
    const date = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const d = days[date] ||= { agg: {}, people: new Set() };
    d.people.add(r[cE]);
    for (const line of String(r[cA] || "").split(/\n/)) {
      const p = line.split(",").map(s => s.trim()); if (p.length < 4) continue;
      const hm = p[0].match(/^(\d+):(\d{2})$/); if (!hm) continue;
      const h = +hm[1] + +hm[2] / 60, place = p[2] || "", code = p[3] || "";
      const bm = place.match(/^Block\s*-\s*([^-]+?)\s*-/i), block = bm ? (codes.get(bm[1].toLowerCase()) || bm[1]) : "";
      const k = code + "|" + block, a = d.agg[k] ||= { code, type: byCode[code.toLowerCase()] || "", block, mh: 0, emp: new Set() };
      a.mh += h; a.emp.add(r[cE]);
    }
  }
  return Object.entries(days).sort().map(([date, d]) => ({ date, people: d.people.size,
    rows: Object.values(d.agg).map(a => ({ code: a.code, type: a.type, block: a.block, mh: Math.round(a.mh * 100) / 100, n: a.emp.size })) }));
}
export async function saveTms(farmId, days, file) {
  const b = writeBatch(db);
  days.forEach(d => b.set(pdoc("planActuals", farmId + "_" + d.date), { farmId, date: d.date, rows: d.rows, people: d.people, file: String(file || "").slice(0, 120), loadedBy: state.user.uid, loadedAt: serverTimestamp() }));
  await b.commit();
}
export function watchActuals(farmId, cb) {
  return onSnapshot(query(pcol("planActuals"), where("farmId", "==", farmId)), s => cb(s.docs.map(d => d.data())), () => cb([]));
}
// Actual man-hours booked on a job: same job type, its blocks (or any block for "All blocks"), from its first day.
export function jobActual(j, acts, farm) {
  if (!j.type || !acts?.length) return null;
  const from = j.rolledFrom || j.day; if (!from) return null;
  const to = (planDays(j, farm).slice(-1)[0]) || from;
  let mh = 0, n = 0;
  for (const a of acts) if (a.date >= from && a.date <= to) for (const r of a.rows) if (r.type === j.type && (j.allBlocks || (j.blocks || []).includes(r.block))) { mh += r.mh; n = Math.max(n, r.n); }
  return mh ? { mh, n } : null;
}
// v43: post a line into my own "📌 My reminders" chat (the server writes it, like the other reminders).
export const selfNote = text => callApi("selfNote", { text: String(text).slice(0, 2000) });
export const setTaskDue = (taskId, due) => updateDoc(doc(db, "orgs", ORG_ID, "tasks", taskId), { due });
