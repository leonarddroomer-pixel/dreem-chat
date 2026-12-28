// Screens for dreem Chat. Logic lives in store.js; this file only draws and handles taps.
import * as S from "./store.js";
import { irrStart, irrStop, irrOn, drawIrr, irrBanner, irrChatId } from "./irr.js";

const $app = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = n => String(n || "?").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
const h = html => { $app.innerHTML = html; };
let view = { name: "boot" };
let showArchived = false;
let showOthers = false; // v54: owner – list of other people's chats
let tasks = [], unsubTasks = null, taskScope = "mine", lists = [], unsubLists = null, listSel = "all", pfSel = "all";
// Drawn icons (emoji look different on every phone).
const ICON_MIC = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>`;
const ICON_SEND = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10.2 15 12 3.4 13.8z"/></svg>`;
const ICON_CLIP = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 6.5v10a4.5 4.5 0 0 1-9 0V5a3 3 0 0 1 6 0v10.5a1.5 1.5 0 0 1-3 0V6.5H9v9a3 3 0 0 0 6 0V5a4.5 4.5 0 0 0-9 0v11.5a6 6 0 0 0 12 0v-10h-1.5z"/></svg>`;
let unsubMsgs = null, suggestions = [], unsubSug = null, buys = [], unsubBuy = null, notes = [], unsubNotes = null;
let replyTo = null, fwdMsg = null, ships = null, unsubShip = null, editing = null;
// v36: email suggestions (owner) and calendar.
let emailSugs = [], sugPick = {}, unsubEmail = null, events = [], unsubEv = null, todoView = "list", calMode = "week", calDay = null;
// v38: Planner module (setup first; the week planner follows).
let plan = { farms: [], teams: [], types: [], perms: {} }, unsubPlan = null, planFarm = null, planDirty = false;
let instrs = [], unsubInstr = null; // v50: work instructions
const BUYFOR = ["Packshed", "Farm", "Workshop", "Office", "Cleaning", "Other"];

function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3000);
}
// v45: a toast with an Undo button for about 4 seconds. onUndo runs if tapped; onGo runs when the time is up (optional).
function undoBar(msg, onUndo, onGo, ms = 4000) {
  let el = document.getElementById("undo");
  if (el && el._go) { clearTimeout(el._t); const g = el._go; el._go = null; g(); }
  if (!el) { el = document.createElement("div"); el.id = "undo"; document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(msg)}</span><button>Undo</button>`; el.hidden = false;
  el._go = onGo || (() => {});
  el.querySelector("button").onclick = () => { clearTimeout(el._t); el._go = null; el.hidden = true; try { onUndo(); } catch (e) { toast(friendly(e)); } };
  el._t = setTimeout(() => { el.hidden = true; const g = el._go; el._go = null; if (g) g(); }, ms);
}
// If the app is closed or hidden while something waits, do it straight away (a message is never lost).
function flushUndo() { const el = document.getElementById("undo"); if (el && el._go) { clearTimeout(el._t); const g = el._go; el._go = null; el.hidden = true; g(); } }
document.addEventListener("visibilitychange", () => { if (document.hidden) flushUndo(); });
window.addEventListener("pagehide", flushUndo);
const holdWeekend = () => { try { return localStorage.getItem("dc-holdwe") === "on"; } catch (e) { return false; } };
const whenLabel = d => d.toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
let scheduled = [], unsubSched = null, pendingShare = null;
function friendly(e) {
  const c = e?.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "Wrong name or PIN.";
  if (c.includes("email-already-in-use")) return "That staff ID is already in use.";
  if (c.includes("network")) return "No signal. Try again when you are online.";
  if (c.includes("permission-denied")) return "You are not allowed to do that.";
  if (c.includes("too-many-requests")) return "Too many tries. Wait a few minutes.";
  return e?.message || "Something went wrong.";
}
function when(ms) {
  if (!ms) return "";
  const d = new Date(ms), now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}
const offlineBar = () => navigator.onLine ? "" : `<div class="offline">Offline – messages will send when signal returns</div>`;
window.addEventListener("online", () => render()); window.addEventListener("offline", () => render());

// ---------- start ----------
async function boot() {
  S.watchAuth(async me => {
    if (unsubMsgs) { unsubMsgs(); unsubMsgs = null; }
    if (unsubTasks) { unsubTasks(); unsubTasks = null; tasks = []; }
    if (unsubLists) { unsubLists(); unsubLists = null; lists = []; }
    if (unsubSug) { unsubSug(); unsubSug = null; suggestions = []; }
    if (unsubBuy) { unsubBuy(); unsubBuy = null; buys = []; }
    if (unsubNotes) { unsubNotes(); unsubNotes = null; notes = []; }
    if (unsubShip) { unsubShip(); unsubShip = null; ships = null; }
    if (unsubEmail) { unsubEmail(); unsubEmail = null; emailSugs = []; }
    if (unsubEv) { unsubEv(); unsubEv = null; events = []; }
    if (unsubPlan) { unsubPlan(); unsubPlan = null; plan = { farms: [], teams: [], types: [], perms: {} }; }
    irrStop();
    if (unsubPJ) { unsubPJ(); unsubPJ = null; pjFarm = null; pjobs = []; pBlkFarm = null; pBlocks = []; }
    if (me && !me.error) {
      unsubEmail = S.watchEmailSug(l => { emailSugs = l; if (view.name === "home" && view.tab === "todo") render(); });
      unsubPlan = S.watchPlanSetup(x => { const was = S.planOn(plan); plan = x; if (view.name === "home" && (view.tab === "plan" || was !== S.planOn(plan))) render(); else if (view.name.startsWith("plan") && !planDirty) render(); });
      // v49: irrigation module (setup + this week's runs).
      irrStart(what => { if (view.name === "home" && (view.tab === "irr" || what === "setup")) render(); else if (view.name === "chat" && view.id === irrChatId()) drawIrrBanner(); drawSide(); });
      unsubEv = S.watchEvents(l => { events = l; if (view.name === "home" && view.tab === "todo" && todoView === "cal") render(); });
      unsubShip = S.watchShip(l => { ships = l; if (view.name === "home" && view.tab === "todo") render(); });
      unsubTasks = S.watchTasks(list => { tasks = list; if (view.name === "home") render(); else if (view.name === "chat") drawMessages(lastList); });
      unsubLists = S.watchLists(l => { lists = S.isFamily() ? l.filter(x => (x.shareWith || []).includes(S.state.user.uid)) : l; if (view.name === "home") render(); });
      unsubBuy = S.watchBuy(l => { buys = l; if (view.name === "home") render(); });
      unsubNotes = S.watchNotes(l => { notes = l; if (view.name === "home" && view.tab === "notes") render(); });
      if (!unsubInstr) unsubInstr = S.watchInstructions(l => { instrs = l; if (view.name === "instrs") drawInstrs(); });
      unsubSug = S.watchSuggestions(l => { suggestions = l; if (view.name === "chat") drawMessages(lastList); });
      if (unsubSched) unsubSched();
      unsubSched = S.watchScheduled(l => { scheduled = l; drawSchedBar(); });
      view = { name: "home", tab: "chats" }; askNotify(); S.startLocationSharing(); if (S.bgLocAvailable()) setTimeout(bgLocCheck, 3000);
      if (new URLSearchParams(location.search).has("locate")) { history.replaceState({}, "", "./"); answerLocate(); }
      // Home-screen shortcut "Talk" (long-press the app icon on Android) opens straight into push-to-talk.
      if (new URLSearchParams(location.search).has("share")) { history.replaceState({}, "", "./"); const sh = await readShare(); if (sh && (sh.text || sh.files.length)) { view = { name: "shareTo", share: sh }; return render(); } }
      if (new URLSearchParams(location.search).has("talk")) { history.replaceState({}, "", "./"); setTimeout(startTalk, 300); }
      else setTimeout(talkQueueRun, 4000);
      return render();
    }
    if (me?.error) toast(friendly(me.error));
    let setUp = true;
    try { setUp = await S.isSetUp(); } catch (e) { /* offline: assume set up */ }
    view = setUp ? { name: "login" } : { name: "setup" };
    render();
  });
  S.onChange(what => {
    if (what?.type === "incoming") return notifyIncoming(what.chats);
    if (what?.type === "error") return toast(friendly(what.error));
    if (what?.type === "sent") return sound("sent");
    drawSide();
    if (view.name === "home" || (view.name === "info" && what === "chats")) render();
    if (view.name === "chat") {
      // A new chat may not be in the list yet when it opens; draw it as soon as it arrives.
      if (!document.getElementById("tx")) render();
      else if (what === "staff" || what === "chats") { drawChatHeader(); drawMessages(lastList); }
    }
  });
}

// v37: redrawing the same screen (e.g. after ticking a to-do) keeps the list where it was.
let lastKey = "";
function render() {
  const key = [view.name, view.tab || "", view.id || "", todoView].join("|");
  const keepTop = key === lastKey ? (document.getElementById("m")?.scrollTop || 0) : 0;
  ({ setup: drawSetup, login: drawLogin, home: drawHome, chat: drawChat, newGroup: drawNewGroup,
     info: drawInfo, forward: drawForward, map: drawMap, newTask: drawNewTask, newBuy: drawNewBuy, note: drawNote, addStaff: drawAddStaff, editStaff: drawEditStaff, me: drawMe, vis: drawVis, areas: drawAreas, involve: drawInvolve, event: drawEvent, vocab: drawVocab, repeats: drawRepeats, report: drawReport, planTeams: drawPlanTeams, planTypes: drawPlanTypes, planBlocks: drawPlanBlocks, planPerms: drawPlanPerms, planJob: drawPlanJob, planAdd: drawPlanAdd, buyPerms: drawBuyPerms, shareTo: drawShareTo, emailRules: drawEmailRules, listShare: drawListShare, instrs: drawInstrs, instr: drawInstr, instrEdit: drawInstrEdit, workLoc: drawWorkLoc, fileIn: drawFileIn }[view.name] || (() => {}))();
  if (keepTop) { const m2 = document.getElementById("m"); if (m2) m2.scrollTop = keepTop; }
  lastKey = key;
  drawSide();
}
function go(v) { if (rec && v.name !== "chat") { rec.cancel = true; rec.mr.stop(); } if (unsubMsgs && v.name !== "chat") { unsubMsgs(); unsubMsgs = null; } view = v; render(); }
window.addEventListener("popstate", () => {
  if (view.name === "info" && wide()) return go({ name: "chat", id: view.id, tab: "chats" }); // PC: back from group info returns to the chat
  if (view.name !== "home" && S.state.me) go({ name: "home", tab: view.tab || "chats" });
});
function push(v) { history.pushState({}, ""); go(v); }

// ---------- first run: owner ----------
function drawSetup() {
  h(`<header><h1>Set up dreem Chat</h1></header><main class="pad">
    <p>First-time setup. This makes you the <b>owner</b> (top-level admin) of the app.</p>
    <label>Your name</label><input id="n" type="text" autocomplete="name">
    <label>Staff ID (short, e.g. leonard)</label><input id="i" type="text" autocapitalize="none">
    <label>6-digit PIN</label><input id="p" type="password" inputmode="numeric" maxlength="6">
    <button class="btn" id="go">Create owner</button><div class="err" id="e"></div></main>`);
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    try { await S.setupOwner({ name: val("n"), staffId: val("i"), pin: val("p") }); }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}
const val = id => document.getElementById(id).value.trim();

// ---------- sign in: pick name, enter PIN ----------
async function drawLogin() {
  h(`<header><h1>dreem Chat – sign in</h1></header>${offlineBar()}<main id="m"><div class="pad small">Loading names…</div></main>`);
  let names = [];
  try { names = await S.loginNames(); } catch (e) { document.getElementById("m").innerHTML = `<div class="pad err">${esc(friendly(e))}</div>`; return; }
  document.getElementById("m").innerHTML = `<div class="sect">Tap your name</div>` +
    names.map(x => `<div class="row" data-id="${esc(x.staffId)}" data-n="${esc(x.name)}"><div class="av">${esc(initials(x.name))}</div><div class="t"><div class="n">${esc(x.name)}</div></div></div>`).join("");
  document.querySelectorAll("[data-id]").forEach(r => r.onclick = () => drawPin(r.dataset.id, r.dataset.n));
}
function drawPin(staffId, name) {
  let pin = "";
  h(`<header><button id="bk">←</button><h1>${esc(name)}</h1></header><main class="pad">
    <div class="small" style="text-align:center">Enter your 6-digit PIN</div>
    <div class="pin" id="pv">○○○○○○</div>
    <div class="keys">${[1,2,3,4,5,6,7,8,9,"",0,"⌫"].map(k => `<button data-k="${k}">${k}</button>`).join("")}</div>
    <div class="err" id="e" style="text-align:center"></div></main>`);
  document.getElementById("bk").onclick = () => go({ name: "login" });
  const show = () => document.getElementById("pv").textContent = "●".repeat(pin.length) + "○".repeat(6 - pin.length);
  document.querySelectorAll("[data-k]").forEach(b => b.onclick = async () => {
    const k = b.dataset.k;
    if (k === "⌫") pin = pin.slice(0, -1); else if (k !== "" && pin.length < 6) pin += k;
    show();
    if (pin.length === 6) {
      try { await S.signIn(staffId, pin); }
      catch (e) { pin = ""; show(); document.getElementById("e").textContent = friendly(e); }
    }
  });
}

// ---------- home: chats / people / admin ----------
// The tab bar is shown on the home screen and inside a chat (tap a tab to jump straight there).
function tabsBar(tab) {
  const me = S.state.me, myOpen = tasks.filter(t => t.assignee === me.uid && t.status === "open").length;
  const unread = S.state.chats.filter(S.isUnread).length;
  const toBuy = buys.filter(x => x.status === "open").length;
  const tabs = [["chats", "Chats"], ["todo", "To-do" + (myOpen ? ` (${myOpen})` : "")], ["buy", "Buy" + (toBuy ? ` (${toBuy})` : "")], ["notes", "Notes"], ["people", "People"]]; // Admin is under ☰
  if (S.planOn(plan)) tabs.splice(4, 0, ["plan", "Planner"]);
  if (irrOn()) tabs.splice(tabs.length - 1, 0, ["irr", "💧"]);
  return `<div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? "on" : ""}">${l}${k === "chats" && unread ? ` (${unread})` : ""}</button>`).join("")}</div>`;
}
function wireTabs() { document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => go({ name: "home", tab: b.dataset.t })); }
function drawHome() {
  const tab = view.tab || "chats", me = S.state.me;
  const unread = S.state.chats.filter(S.isUnread).length;
  document.title = unread ? `(${unread}) dreem Chat` : "dreem Chat";
  const wideTitle = { chats: "dreem Chat", todo: "To-do", buy: "Buy list", notes: "Notes", people: "People", admin: "Admin", plan: "Planner", irr: "Irrigation" }[tab];
  h(`<header><h1>${wide() ? wideTitle : "dreem Chat"}</h1><button id="upd" title="Update the app">⟳</button><button id="meBtn" title="Me">☰</button></header>
    ${tabsBar(tab)}
    ${offlineBar()}<main id="m"></main>
    ${["chats", "todo", "people"].includes(tab) ? `<button class="fab" id="fab" title="New to-do">＋</button>` : ""}
    <button class="ptt" id="ptt" title="Talk: send a message or add a to-do by voice" aria-label="Talk">${PTT_ICON}</button>`);
  document.getElementById("ptt").onclick = startTalk;
  wireTabs();
  document.getElementById("meBtn").onclick = () => push({ name: "me" });
  document.getElementById("upd").onclick = forceUpdate;
  const fab = document.getElementById("fab"); if (fab) fab.onclick = () => push({ name: "newTask", tab: "todo", text: "" });
  const m = document.getElementById("m");
  if (tab === "chats") {
    // Archived groups are hidden; the owner can open them from the "Archived groups" row at the bottom.
    if (wide()) { m.innerHTML = `<div class="pick"><div class="pk-i">💬</div><b>dreem Chat</b><div class="small">Choose a chat on the left, or start one from <b>People</b>.</div></div>`; return; }
    m.innerHTML = chatListHtml("");
    wireChatList(m, tab);
  } else if (tab === "todo") {
    drawTodo(m);
  } else if (tab === "buy") {
    drawBuy(m);
  } else if (tab === "notes") {
    drawNotes(m);
  } else if (tab === "plan") {
    drawPlan(m);
  } else if (tab === "irr") {
    if (!irrOn()) { m.innerHTML = `<div class="pad small">Irrigation is not shared with you.</div>`; return; }
    drawIrr(m, { toast, render, wide: wide() });
  } else if (tab === "people") {
    const people = Object.values(S.state.staff).filter(p => p.active && p.uid !== me.uid).sort((a, b) => a.name.localeCompare(b.name));
    m.innerHTML = (S.canCreateGroups() ? `<div class="pad" style="padding-bottom:0"><button class="btn sec" id="ng">👥 New group</button></div>` : "") + (S.isManager() ? `<div class="pad"><button class="btn" id="wm">📍 Where's everyone</button></div>` : "") + people.map(p => `<div class="row" data-u="${p.uid}"><div class="av">${esc(initials(p.name))}</div><div class="t"><div class="n">${esc(p.name)}</div><div class="s">${esc((p.companyIds || []).join(", "))}</div></div></div>`).join("") || `<div class="pad small">No other people yet.</div>`;
    const wm = document.getElementById("wm"); if (wm) wm.onclick = () => push({ name: "map", tab });
    const ng = document.getElementById("ng"); if (ng) ng.onclick = () => push({ name: "newGroup", tab });
    m.querySelectorAll("[data-u]").forEach(r => r.onclick = async () => {
      try { const id = await S.openDirect(r.dataset.u); push({ name: "chat", id, tab: "chats" }); } catch (e) { toast(friendly(e)); }
    });
  } else if (tab === "admin") {
    const all = Object.values(S.state.staff).sort((a, b) => a.name.localeCompare(b.name));
    m.innerHTML = `<div class="pad"><button class="btn" id="add">Add a person</button><button class="btn sec" id="vis">👁 Who sees whose to-dos</button><button class="btn sec" id="tar">🏷 dreemFRUIT areas – who sees what</button><button class="btn sec" id="bpa">🛒 Who may use which buy list</button><button class="btn sec" id="mds">⟳ Sync responsibilities from Master Data</button></div><div class="sect">Staff (${all.length})</div>` +
      all.map(p => `<div class="row" data-u="${p.uid}"><div class="av">${esc(initials(p.name))}</div><div class="t"><div class="n">${esc(p.name)}${p.active ? "" : '<span class="tag">inactive</span>'}</div>
        <div class="s">${esc(p.staffId)} · ${esc(p.role)}${p.canCreateGroups ? " · can create groups" : ""} · ${esc((p.companyIds || []).join(", "))}</div></div></div>`).join("");
    document.getElementById("add").onclick = () => push({ name: "addStaff", tab });
    document.getElementById("vis").onclick = () => push({ name: "vis", tab });
    document.getElementById("tar").onclick = () => push({ name: "areas", tab });
    document.getElementById("bpa").onclick = () => push({ name: "buyPerms", tab });
    document.getElementById("mds").onclick = async ev => {
      ev.target.disabled = true; toast("Reading the Master Data sheet…");
      try { const r = await S.callApi("syncDuties"); toast(`Matched ${r.matched.length}` + (r.unmatched.length ? ` · not in Master Data: ${r.unmatched.join(", ")}` : "")); }
      catch (e) { toast(friendly(e)); }
      ev.target.disabled = false;
    };
    m.querySelectorAll("[data-u]").forEach(r => r.onclick = () => push({ name: "editStaff", uid: r.dataset.u, tab }));
  }
}

// Chat list rows (phone Chats tab and PC sidebar). q filters by name.
function chatListHtml(q) {
  const me = S.state.me, ql = q.trim().toLowerCase();
  const arch = S.state.chats.filter(c => c.archived);
  // v47e: the owner no longer sees other people's 📌 My reminders chats in the list (only his own).
  // v54: my list shows only chats I am in. The owner sees other people's chats on a separate "👁 Others' chats" view.
  const base = S.state.chats.filter(c => !c.archived && !(c.type === "self" && !S.isMine(c)));
  const others = base.filter(c => !S.isMine(c));
  if (!others.length) showOthers = false;
  let list = showOthers ? others : base.filter(S.isMine).concat(showArchived ? arch : []);
  if (ql) list = list.filter(c => S.chatTitle(c).toLowerCase().includes(ql));
  const openId = view.name === "chat" || view.name === "info" ? view.id : null;
  const othersTop = showOthers ? `<div class="row arch" data-so="0"><div class="av">←</div><div class="t"><div class="n">Back to my chats</div><div class="s">👁 Others' chats – read only for private chats</div></div></div>` : "";
  return othersTop + (list.length ? list.map(c => {
    const un = S.isUnread(c), title = S.chatTitle(c);
    const notMember = !c.members.includes(me.uid);
    const last = c.lastText ? (c.lastFrom === me.uid ? "You: " : c.type === "group" ? (S.state.staff[c.lastFrom]?.name?.split(" ")[0] || "") + ": " : "") + c.lastText : (c.type === "group" ? "New group" : "New chat");
    return `<div class="row ${un ? "unread" : ""} ${c.id === openId ? "sel" : ""}" data-c="${c.id}"><div class="av">${c.type === "group" ? "👥" : esc(initials(title))}</div>
      <div class="t"><div class="n">${esc(title)}${c.archived ? '<span class="tag">archived</span>' : ""}${notMember ? '<span class="tag">owner view</span>' : ""}</div><div class="s">${esc(last)}</div></div>
      <div class="when">${when(S.tsMs(c.lastAt))}<br>${un ? '<span class="dot"></span>' : ""}</div></div>`;
  }).join("") : ql ? `<div class="pad small">No chat called “${esc(q)}”.</div>` : `<div class="pad small">No chats yet. Go to <b>People</b> to message someone${S.canCreateGroups() ? ", or tap ＋ to make a group" : ""}.</div>`)
    + (!ql && !showOthers && others.length ? `<div class="row arch" data-so="1"><div class="av">👁</div><div class="t"><div class="n">Others' chats (${others.length})</div><div class="s">Chats you are not in – owner view</div></div></div>` : "")
    + (!ql && !showOthers && S.isOwner() && arch.length ? `<div class="row arch" data-sa="1"><div class="av">🗄</div><div class="t"><div class="n">${showArchived ? "Hide" : "Show"} archived groups (${arch.length})</div></div></div>` : "");
}
function wireChatList(el, tab) {
  el.querySelectorAll("[data-c]").forEach(r => r.onclick = () => wide() ? go({ name: "chat", id: r.dataset.c, tab: "chats" }) : push({ name: "chat", id: r.dataset.c, tab }));
  const sa = el.querySelector("[data-sa]"); if (sa) sa.onclick = () => { showArchived = !showArchived; render(); };
  el.querySelectorAll("[data-so]").forEach(r => r.onclick = () => { showOthers = r.dataset.so === "1"; render(); });
}

// ---------- PC / wide screen: WhatsApp Desktop style ----------
// Left: icon strip (tabs, ⟳, ☰) + chat list with search. Right (#app): the open chat or tab. Phones never see this.
const wideMq = window.matchMedia("(min-width: 900px)");
const wide = () => wideMq.matches && !!S.state.me;
wideMq.addEventListener?.("change", () => render());
let sideQ = "";
function drawSide() {
  let side = document.getElementById("side");
  if (!wide()) { if (side) side.remove(); document.body.classList.remove("wide"); return; }
  document.body.classList.add("wide");
  if (!side) {
    side = document.createElement("div"); side.id = "side";
    side.innerHTML = `<nav class="rail" id="rail"></nav><div class="clist"><div class="ch"><b>Chats</b><button id="sNew" title="New group">＋</button></div>
      <div class="sq"><input id="sq" type="search" placeholder="Search chats" autocomplete="off"></div><div class="sl" id="sl"></div></div>`;
    document.body.insertBefore(side, $app);
    const sq = side.querySelector("#sq"); sq.value = sideQ;
    sq.oninput = () => { sideQ = sq.value; drawSideList(); };
    sq.onkeydown = e => { if (e.key === "Enter") side.querySelector("#sl [data-c]")?.click(); if (e.key === "Escape") { sq.value = sideQ = ""; drawSideList(); } };
    side.querySelector("#sNew").onclick = () => push({ name: "newGroup", tab: "chats" });
  }
  side.querySelector("#sNew").hidden = !S.canCreateGroups();
  const me = S.state.me, tab = view.name === "home" ? (view.tab || "chats") : (view.name === "chat" || view.name === "info" ? "chats" : view.tab);
  const myOpen = tasks.filter(t => t.assignee === me.uid && t.status === "open").length;
  const unread = S.state.chats.filter(S.isUnread).length, toBuy = buys.filter(x => x.status === "open").length;
  const items = [["chats", "💬", "Chats", unread], ["todo", "✅", "To-do", myOpen], ["buy", "🛒", "Buy", toBuy], ["notes", "📝", "Notes", 0], ["people", "👥", "People", 0]];
  if (S.planOn(plan)) items.splice(4, 0, ["plan", "📅", "Planner", 0]);
  if (irrOn()) items.splice(items.length - 1, 0, ["irr", "💧", "Irrigation", 0]);
  side.querySelector("#rail").innerHTML = `<div class="logo" title="dreem Chat">d</div>` + items.map(([k, i, l, n]) =>
    `<button data-st="${k}" class="${k === tab ? "on" : ""}" title="${l}"><span class="ri">${i}</span><span class="rl">${l}</span>${n ? `<span class="rb">${n > 99 ? "99+" : n}</span>` : ""}</button>`).join("")
    + `<button data-sx="talk" class="rtalk" title="Talk: send a message or add a to-do by voice"><span class="ri">${PTT_ICON}</span><span class="rl">Talk</span></button>`
    + `<div class="sp"></div><button data-sx="upd" title="Update the app"><span class="ri">⟳</span><span class="rl">Update</span></button><button data-sx="me" title="Me / settings"><span class="ri">☰</span><span class="rl">Me</span></button>`;
  side.querySelectorAll("[data-st]").forEach(b => b.onclick = () => go({ name: "home", tab: b.dataset.st }));
  side.querySelector('[data-sx="upd"]').onclick = forceUpdate;
  side.querySelector('[data-sx="talk"]').onclick = startTalk;
  side.querySelector('[data-sx="me"]').onclick = () => push({ name: "me", tab });
  document.title = unread ? `(${unread}) dreem Chat` : "dreem Chat";
  drawSideList();
}
function drawSideList() {
  const sl = document.getElementById("sl"); if (!sl) return;
  const top = sl.scrollTop;
  sl.innerHTML = chatListHtml(sideQ); wireChatList(sl, "chats"); sl.scrollTop = top;
}

// ---------- a chat ----------
let cursor = null, older = [];
// v49: a "💧 Today's irrigation" bar at the top of the irrigation group; tap it to open the Irrigation tab.
function drawIrrBanner() {
  const el = document.getElementById("irrB"); if (!el || view.name !== "chat") return;
  el.innerHTML = irrBanner(view.id);
  const b = el.querySelector("#irrBan"); if (b) b.onclick = () => go({ name: "home", tab: "irr" });
}
// v54: someone else's one-to-one chat (owner view) is read only.
const othersDm = c => c.type === "direct" && !S.isMine(c);
function drawChat() {
  const c = S.state.chats.find(x => x.id === view.id);
  if (!c) { h(`<header><button id="bk">←</button><h1>Loading…</h1></header><main></main>`); document.getElementById("bk").onclick = () => history.back(); return; }
  h(`<header><button id="bk">←</button><h1 id="ct"></h1>${c.type === "group" ? '<button id="inf" title="Group info">ⓘ</button>' : ""}</header>
    ${tabsBar("chats")}
    <div id="irrB">${irrBanner(c.id)}</div>
    ${offlineBar()}<div class="msgs" id="ms"></div>
    <div class="attach" id="att" hidden><button data-pick="fcam">📷 Take photo</button><button data-pick="fimg">🖼️ Photo from phone</button><button data-pick="fdoc">📄 Document</button></div>
    <div class="upbar" id="upb" hidden><div id="upf"></div></div>
    <input type="file" id="fcam" accept="image/*" capture="environment" hidden><input type="file" id="fimg" accept="image/*" multiple hidden><input type="file" id="fdoc" hidden>
    ${c.archived ? `<div class="archbar">🗄 This group is archived – read only.${S.isOwner() ? " Restore it under ⓘ." : ""}</div>` : ""}
    ${othersDm(c) ? `<div class="archbar">👁 This is ${esc(S.chatTitle(c).replace(" ↔ ", " and "))}'s private chat – you can read it, not write in it.</div>` : ""}
    <div class="rbar" id="rbar" hidden></div>
    <div class="compose" id="cmp" ${c.archived || othersDm(c) ? "hidden" : ""}><button id="clip" class="x" title="Photo or file">${ICON_CLIP}</button><textarea id="tx" rows="1" placeholder="Message"></textarea><button id="sl" class="x" title="Send later" hidden>⏰</button><button id="sd" title="Voice note">${ICON_MIC}</button></div>
    <div class="schbar" id="schb" hidden></div>
    <div class="compose rec" id="rec" hidden><button id="rx" class="x" title="Cancel">✕</button><div class="rt"><span class="rdot"></span><span id="rtm">0:00</span><span class="small">Recording – tap ➤ to send</span></div><button id="rs" title="Send voice note">${ICON_SEND}</button></div>`);
  drawChatHeader();
  wireTabs();
  drawIrrBanner();
  document.getElementById("bk").onclick = () => history.back();
  if (wide()) { document.getElementById("bk").hidden = true; setTimeout(() => document.getElementById("tx")?.focus(), 0); }
  // Photos and files: 📎 → camera / gallery / document. Text in the message box is sent as the caption.
  const att = document.getElementById("att");
  document.getElementById("clip").onclick = () => { att.hidden = !att.hidden; };
  att.querySelectorAll("[data-pick]").forEach(b => b.onclick = () => { att.hidden = true; document.getElementById(b.dataset.pick).click(); });
  ["fcam", "fimg", "fdoc"].forEach(id => document.getElementById(id).onchange = e => {
    const files = [...e.target.files]; e.target.value = "";
    sendFiles(files, id === "fdoc");
  });
  // Paste (Ctrl+V / long-press › Paste) or drag a photo, screenshot or file into the chat: same preview as 📎.
  document.getElementById("tx").addEventListener("paste", e => {
    const files = [...(e.clipboardData?.items || [])].filter(i => i.kind === "file").map(i => i.getAsFile()).filter(Boolean);
    if (!files.length) return; // plain text pastes as normal
    e.preventDefault();
    sendFiles(files.map((f, i) => f.name && f.name !== "image.png" ? f : new File([f], `pasted-${Date.now()}-${i + 1}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type })), true);
  });
  const msEl = document.getElementById("ms");
  ["dragover", "drop"].forEach(t => msEl.addEventListener(t, e => {
    if (c.archived || !e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    if (t === "drop") sendFiles([...e.dataTransfer.files], true);
  }));
  async function sendFiles(files, asDoc) {
    if (!files.length) return;
    if (!navigator.onLine) return toast("No signal – photos and files need signal to send.");
    const cur = S.state.chats.find(x => x.id === view.id), txe = document.getElementById("tx");
    const items = files.map(f => ({ f, kind: asDoc && !/^image\//.test(f.type) ? "file" : "image" }));
    // Preview with a description box per photo/file (like WhatsApp); anything already typed fills the first box.
    const capts = await describeFiles(items, txe.value);
    if (!capts) return;
    txe.value = ""; txe.style.height = "";
    const rp = replyFor(); setReply(null);
    const bar = document.getElementById("upb"), fill = document.getElementById("upf");
    for (const [i, it] of items.entries()) {
      bar.hidden = false; fill.style.width = "0%";
      try { await S.sendAttachment(cur, it.f, it.kind, capts[i] || "", p => { fill.style.width = Math.round(p * 100) + "%"; }, i === 0 ? rp : null); }
      catch (err) { toast(friendly(err)); }
    }
    bar.hidden = true;
  }
  const inf = document.getElementById("inf"); if (inf) inf.onclick = () => push({ name: "info", id: c.id, tab: view.tab });
  const tx = document.getElementById("tx");
  const send = () => {
    const cur = S.state.chats.find(x => x.id === view.id), ed = editFor();
    if (ed) { // v30: saving a change to my own message
      const last = lastList[lastList.length - 1]?.id === ed.id;
      S.editMessage(cur, ed, tx.value, last).then(() => toast("Message changed")).catch(e => toast(friendly(e)));
      setEdit(null); tx.value = ""; tx.style.height = ""; sd.blur(); return;
    }
    if (!tx.value.trim()) return;
    const text = tx.value, rp = replyFor();
    const restore = () => { if (view.name === "chat" && view.id === cur.id) { const x = document.getElementById("tx"); if (x) { x.value = text; x.dispatchEvent(new Event("input")); x.focus(); } } else toast("Not sent"); };
    setReply(null); tx.value = ""; tx.style.height = ""; sd.blur(); tx.focus();
    // v45: weekend hold (☰ setting) – sent Saturday/Sunday goes out Monday 07:00.
    if (holdWeekend() && S.isWeekend()) {
      const at = S.nextMonday7();
      S.scheduleText(cur, text, at, rp).then(() => undoBar("Will go " + whenLabel(at), () => { const s = scheduled.filter(x => x.chatId === cur.id && x.text === text.trim()).pop(); if (s) S.cancelScheduled(s.id); restore(); }, null, 5000)).catch(e => toast(friendly(e)));
      return;
    }
    // v45: Undo – the message waits about 4 seconds before it really goes.
    undoBar("Sending…", restore, () => S.sendText(cur, text, rp));
  };
  // v45: ⏰ send later
  const sl = document.getElementById("sl");
  sl.onclick = () => {
    const text = tx.value.trim(); if (!text) return;
    const cur = S.state.chats.find(x => x.id === view.id), now = new Date();
    const tom = new Date(now); tom.setDate(tom.getDate() + 1); tom.setHours(7, 0, 0, 0);
    const opts = [["Monday 07:00", S.nextMonday7()], ["Tomorrow 07:00", tom], ["In 1 hour", new Date(now.getTime() + 3600e3)]];
    const ov = document.createElement("div"); ov.className = "slov";
    const loc = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    ov.innerHTML = `<div class="slbox"><b>Send later</b>${opts.map(([l, d], i) => `<button class="btn sec" data-o="${i}">${l} <span class="small">· ${whenLabel(d)}</span></button>`).join("")}
      <label class="small">Or pick a time</label><input type="datetime-local" id="slt" value="${loc(tom)}" style="width:100%;padding:8px">
      <button class="btn" id="slg">Send at this time</button><button class="btn sec" id="slx">Cancel</button></div>`;
    document.body.appendChild(ov);
    const go = async d => {
      if (!(d > new Date())) return toast("Pick a time in the future");
      ov.remove();
      try { await S.scheduleText(cur, text, d, replyFor()); setReply(null); tx.value = ""; tx.style.height = ""; setBtn(); toast("⏰ Will go " + whenLabel(d)); } catch (e) { toast(friendly(e)); }
    };
    ov.querySelectorAll("[data-o]").forEach(b => b.onclick = () => go(opts[+b.dataset.o][1]));
    ov.querySelector("#slg").onclick = () => go(new Date(ov.querySelector("#slt").value));
    ov.querySelector("#slx").onclick = () => ov.remove();
  };
  const sd = document.getElementById("sd");
  const setBtn = () => { const has = !!tx.value.trim(); sd.innerHTML = has ? ICON_SEND : ICON_MIC; sd.title = has ? "Send" : "Voice note"; sl.hidden = !has; };
  sd.onclick = () => tx.value.trim() ? (send(), setBtn()) : startVoice();
  tx.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer:fine)").matches) { e.preventDefault(); send(); setBtn(); } });
  tx.addEventListener("input", () => { tx.style.height = ""; tx.style.height = Math.min(tx.scrollHeight, 120) + "px"; setBtn(); });
  if (editing && editing.chatId !== view.id) editing = null;
  if (editing) { tx.value = editing.msg.text || ""; setBtn(); }
  showReply();
  wireSwipe(document.getElementById("ms"));
  older = []; cursor = null;
  if (unsubMsgs) unsubMsgs();
  unsubMsgs = S.watchMessages(c.id, (list, cur) => { if (!older.length) cursor = cur; drawMessages(list); S.markRead(c.id).catch(() => {}); });
  drawSchedBar();
  // v45: something shared into the app from WhatsApp etc. (Android share menu) – text into the box, files to the preview.
  if (pendingShare && pendingShare.chatId === c.id) {
    const sh = pendingShare; pendingShare = null;
    if (sh.text) { tx.value = sh.text; tx.dispatchEvent(new Event("input")); }
    if (sh.files.length) sendFiles(sh.files, !sh.files.every(f => /^image\//.test(f.type)));
  }
}
// v45: "⏰ N waiting" under the messages – my scheduled messages in this chat, each with ✕ to cancel.
function drawSchedBar() {
  const el = document.getElementById("schb"); if (!el || view.name !== "chat") return;
  const mine = scheduled.filter(x => x.chatId === view.id).sort((a, b) => S.tsMs(a.sendAt) - S.tsMs(b.sendAt));
  el.hidden = !mine.length;
  el.innerHTML = mine.map(x => `<div>⏰ <b>${esc(whenLabel(new Date(S.tsMs(x.sendAt))))}</b> · ${esc(x.text.slice(0, 60))} <button class="mini" data-xs="${x.id}">✕ Cancel</button></div>`).join("");
  el.querySelectorAll("[data-xs]").forEach(b => b.onclick = async () => { try { await S.cancelScheduled(b.dataset.xs); toast("Cancelled – not sent"); } catch (e) { toast(friendly(e)); } });
}
// v46: email rules (owner). Each rule: sender and/or subject words → never a to-do, or who is responsible / involved.
let emailRules = null, unsubRules = null;
function drawEmailRules() {
  if (!S.isOwner()) return history.back();
  if (!unsubRules) unsubRules = S.watchEmailRules(r => { emailRules = r; if (view.name === "emailRules") drawEmailRules(); });
  const people = Object.values(S.state.staff).filter(p => p && p.active).sort((a, b) => a.name.localeCompare(b.name));
  const nm = u => S.state.staff[u]?.name || "?", rules = emailRules || [];
  h(`<header><button id="bk">←</button><h1>📧 Email rules</h1></header><main class="pad">
    <div class="small">Rules work on new emails. A rule matches when the sender contains the text you give (an address or a part such as <b>@kaapagri.co.za</b>) and/or the subject contains your words. Nothing is ever forwarded by a rule – you tick that yourself on the to-do.</div>
    ${rules.length ? rules.map(r => `<div class="check" style="gap:8px;align-items:flex-start"><div style="flex:1"><b>${r.from ? "From: " + esc(r.from) : ""}${r.from && r.subject ? " · " : ""}${r.subject ? "Subject: " + esc(r.subject) : ""}</b>
      <div class="small">${r.action === "never" ? "🚫 Never make a to-do" : "→ " + esc(nm(r.assignee)) + " responsible" + ((r.involved || []).length ? ", " + esc(r.involved.map(nm).join(", ")) + " involved" : "")}</div></div><button class="mini no" data-rd="${esc(r.id)}">Delete</button></div>`).join("") : `<div class="pad small">No rules yet.</div>`}
    <h3 style="margin:14px 0 4px">Add a rule</h3>
    <label>Sender contains</label><input id="rf" type="text" placeholder="e.g. noreply@bank.co.za or @kaapagri.co.za">
    <label>Subject contains (optional)</label><input id="rs" type="text" placeholder="e.g. statement">
    <label>Then</label><select id="ra"><option value="never">🚫 Never make a to-do</option><option value="assign">Make the to-do for…</option></select>
    <div id="raw" hidden><label>Responsible</label><select id="rr">${people.map(p => `<option value="${p.uid}">${esc(p.name)}</option>`).join("")}</select>
      <label>Also involved</label><div class="invl" id="ri">${people.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}">${esc(p.name.split(" ")[0])}</label>`).join("")}</div></div>
    <button class="btn" id="rgo">Add rule</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  const ra = document.getElementById("ra"); ra.onchange = () => { document.getElementById("raw").hidden = ra.value !== "assign"; };
  document.querySelectorAll("[data-rd]").forEach(b => b.onclick = async () => { if (!confirm("Delete this rule?")) return; try { await S.saveEmailRules(rules.filter(r => r.id !== b.dataset.rd)); } catch (e) { toast(friendly(e)); } });
  document.getElementById("rgo").onclick = async () => {
    const from = val("rf").toLowerCase(), subject = val("rs");
    if (!from && !subject) return (document.getElementById("e").textContent = "Fill in the sender or the subject words.");
    const r = { from, subject, action: ra.value };
    if (ra.value === "assign") { r.assignee = document.getElementById("rr").value; r.involved = [...document.querySelectorAll("#ri input:checked")].map(i => i.value).filter(u => u !== r.assignee); }
    try { await S.addEmailRule(r); toast("Rule added"); } catch (e) { document.getElementById("e").textContent = friendly(e); }
  };
}
// v45: Android share menu → sw.js keeps the shared text/files in cache "dreem-share" and opens ./?share=1.
async function readShare() {
  try {
    const c = await caches.open("dreem-share"), m = await c.match("./_share/meta"); if (!m) return null;
    const meta = await m.json(), files = [];
    for (const i of meta.files || []) { const r = await c.match("./_share/" + i); if (r) { const b = await r.blob(); files.push(new File([b], decodeURIComponent(r.headers.get("x-name") || "file"), { type: b.type })); } }
    await caches.delete("dreem-share");
    return { text: [meta.title, meta.text, meta.url].filter(Boolean).join("\n"), files };
  } catch (e) { return null; }
}
function drawShareTo() {
  const sh = view.share; if (!sh) return go({ name: "home", tab: "chats" });
  const chats = S.state.chats.filter(c => !c.archived).sort((a, b) => S.tsMs(b.lastAt) - S.tsMs(a.lastAt));
  h(`<header><button id="bk">←</button><h1>Share to…</h1></header><main>
    <div class="pad small">${sh.files.length ? sh.files.length + " file" + (sh.files.length > 1 ? "s" : "") : ""}${sh.files.length && sh.text ? " and " : ""}${sh.text ? "text: " + esc(sh.text.slice(0, 80)) : ""}</div>
    <div class="pad" style="padding-top:0"><input id="shq" placeholder="Search chats" style="width:100%;padding:10px"></div><div id="shl"></div></main>`);
  const list = q => { document.getElementById("shl").innerHTML = chats.filter(c => !q || S.chatTitle(c).toLowerCase().includes(q)).map(c => `<div class="check" data-sh="${c.id}" style="cursor:pointer"><b>${esc(S.chatTitle(c))}</b></div>`).join("") || `<div class="pad small">No chat found.</div>`;
    document.querySelectorAll("[data-sh]").forEach(e => e.onclick = () => { pendingShare = { ...sh, chatId: e.dataset.sh }; go({ name: "chat", id: e.dataset.sh, tab: "chats" }); }); };
  list(""); document.getElementById("shq").oninput = e => list(e.target.value.trim().toLowerCase());
  document.getElementById("bk").onclick = () => go({ name: "home", tab: "chats" });
}
function drawChatHeader() {
  const c = S.state.chats.find(x => x.id === view.id), el = document.getElementById("ct");
  if (c && el) el.textContent = S.chatTitle(c);
}
let lastList = [];
function drawMessages(list) {
  lastList = list;
  const ms = document.getElementById("ms"); if (!ms) return;
  // Don't redraw while someone is listening to a voice note (it would stop playback).
  if (vplay.audio && !vplay.audio.paused) return;
  const atBottom = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 80;
  const c = S.state.chats.find(x => x.id === view.id), me = S.state.me.uid;
  let day = "", out = cursor ? `<button class="more" id="more">Load older messages</button>` : "";
  for (const m of older.concat(list)) {
    const ms_ = S.tsMs(m.at), d = ms_ ? new Date(ms_).toDateString() : day;
    if (d !== day) { day = d; out += `<div class="day">${when(ms_) && /:/.test(when(ms_)) ? "Today" : when(ms_)}</div>`; }
    const mine = m.from === me;
    const cap = m.text ? `<div class="cap">${esc(m.text)}</div>` : "";
    const body = m.type === "voice" ? `<div class="vn" data-vn="${m.id}"><button class="vp" aria-label="Play">▶</button><div class="vbar"><div></div></div><span class="vt">${S.fmtSecs(m.seconds || 0)}</span></div>${m.transcript ? `<div class="vtx">📝 ${esc(m.transcript)}</div>` : ""}`
      : m.type === "image" ? `<a href="${esc(m.url)}" target="_blank" rel="noopener"><img class="ph" src="${esc(m.url)}" loading="lazy" alt="Photo" ${m.w ? `width="${m.w}" height="${m.h}"` : ""}></a>${cap}`
      : m.type === "file" ? `<a class="file" href="${esc(m.url)}" target="_blank" rel="noopener">📄 ${esc(m.name)}<span class="small"> · ${Math.max(1, Math.round((m.size || 0) / 1024))} KB</span></a>${cap}`
      : esc(m.text);
    const fwd = m.fwd ? `<div class="fwd">↪ Forwarded</div>` : "";
    const quote = m.reply ? `<div class="rq" data-jump="${esc(m.reply.id)}"><b>${esc(nameOf(m.reply.from))}</b><span>${esc(m.reply.text)}</span></div>` : "";
    out += `<div class="b ${mine ? "me" : ""}" data-mid="${m.id}">${!mine && c?.type === "group" ? `<div class="who">${esc(S.state.staff[m.from]?.name || "")}</div>` : ""}${fwd}${quote}${body}
      ${taskLine(m)}${doneLine(m)}<div class="meta">${m.editedAt ? '<span class="edt">edited</span> ' : ""}${ms_ ? new Date(ms_).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""} ${mine && c ? ticks(c, m) : ""}</div></div>`;
    // AI suggestion: shown to everyone in the chat; anyone can add it (for anyone, via "Change") or dismiss it.
    const sg = suggestions.find(x => x.msgId === m.id);
    if (sg) out += `<div class="sug ${mine ? "" : "them"}" data-sg="${sg.id}"><div>💡 Suggested to-do for <b>${esc(sg.assignee ? (sg.assignee === me ? "me" : S.state.staff[sg.assignee]?.name || "?") : "?")}</b>${sg.due && sg.due !== S.today() ? " by " + esc(sg.due) : " today"}${sg.block ? " · " + esc(sg.block) : ""}:<br>${esc(sg.text)}</div>
      <div class="sbtn"><button data-a="add">Add to-do</button><button data-a="edit">Change</button><button data-a="no">No</button></div></div>`;
  }
  ms.innerHTML = out;
  ms.querySelectorAll("[data-sg] button").forEach(b => b.onclick = async ev => {
    ev.stopPropagation();
    const sg = suggestions.find(x => x.id === b.closest("[data-sg]").dataset.sg); if (!sg) return;
    try {
      if (b.dataset.a === "add") { await S.acceptSuggestion(sg); toast("Added to the to-do list"); }
      else if (b.dataset.a === "no") await S.dismissSuggestion(sg);
      else push({ name: "newTask", chatId: view.id, msgId: sg.msgId, text: sg.text, assignee: sg.assignee, due: sg.due, sgId: sg.id, tab: "chats" });
    } catch (e) { toast(friendly(e)); }
  });
  // v62: "looks done" reminders carry their to-dos – tick off (or keep open) right in the message.
  ms.querySelectorAll("[data-dtd]").forEach(b => b.onclick = async ev => {
    ev.stopPropagation(); const t = tasks.find(x => x.id === b.dataset.dtd); if (!t) return; b.disabled = true;
    try { await S.setTaskDone(t, true); undoBar("Done ✓ " + t.text.slice(0, 40), () => S.setTaskDone(t, false)); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  ms.querySelectorAll("[data-dtn]").forEach(b => b.onclick = async ev => {
    ev.stopPropagation(); const t = tasks.find(x => x.id === b.dataset.dtn); if (!t) return; b.disabled = true;
    try { await S.clearDoneHint(t); toast("Kept open"); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  ms.querySelectorAll("[data-ackm]").forEach(b => b.onclick = async ev => {
    ev.stopPropagation(); b.disabled = true;
    try { await S.ackTask(tasks.find(x => x.id === b.dataset.ackm)); toast("👍 Marked as seen"); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  ms.querySelectorAll("[data-vn]").forEach(el => el.querySelector(".vp").onclick = ev => { ev.stopPropagation(); playVoice(el, older.concat(lastList).find(x => x.id === el.dataset.vn)); });
  ms.querySelectorAll("[data-mid]").forEach(el => el.onclick = e => {
    const j = e.target.closest("[data-jump]");
    if (j) return jumpTo(ms, j.dataset.jump);
    if (e.target.closest(".vn") || e.target.closest("a")) return;
    const msg = older.concat(lastList).find(x => x.id === el.dataset.mid); if (!msg) return;
    const open = el.nextElementSibling?.classList.contains("mact");
    ms.querySelectorAll(".mact").forEach(x => x.remove());
    if (open) return;
    const cur = S.state.chats.find(x => x.id === view.id);
    const bar = document.createElement("div"); bar.className = "mact";
    bar.innerHTML = (S.canEdit(cur, msg) ? `<button data-x="e">✏️ Edit</button>` : "") + (cur?.archived ? "" : `<button data-x="r">↩ Reply</button>`) + `<button data-x="f">↪ Forward</button><button data-x="s">📤 WhatsApp / share</button>`
      + (msg.taskId ? "" : `<button data-x="t">📌 Add to to-do list</button><button data-x="b">🛒 Add to buy list</button>`);
    const said = msg.type === "voice" ? (msg.transcript || "Voice note – ") : msg.text;
    const prep = prepShare(msg); // fetch the photo / voice note now so the phone's share sheet opens straight away
    const on = (x, f) => { const b = bar.querySelector(`[data-x="${x}"]`); if (b) b.onclick = ev => { ev.stopPropagation(); f(); }; };
    on("r", () => { bar.remove(); setReply(msg); });
    on("e", () => { bar.remove(); setEdit(msg); });
    on("f", () => { fwdMsg = msg; push({ name: "forward", from: view.id, tab: "chats" }); });
    on("s", () => { bar.remove(); shareOut(msg, prep); });
    on("t", () => push({ name: "newTask", chatId: view.id, msgId: msg.id, text: msg.type === "voice" && !msg.transcript ? "Voice note – " : said, tab: "chats" }));
    on("b", () => push({ name: "newBuy", chatId: view.id, msgId: msg.id, text: msg.type === "voice" && !msg.transcript ? "" : said, tab: "chats" }));
    el.after(bar);
  });
  const more = document.getElementById("more");
  if (more) more.onclick = async () => {
    const r = await S.olderMessages(view.id, cursor); older = r.list.concat(older); cursor = r.cursor; const h0 = ms.scrollHeight; drawMessages(lastList); ms.scrollTop = ms.scrollHeight - h0;
  };
  if (atBottom || !drawMessages._done) ms.scrollTop = ms.scrollHeight;
  drawMessages._done = true;
}

// ---------- reply, forward, share ----------
const nameOf = uid => uid === "system" ? "📌 Reminder" : uid === S.state.me?.uid ? "You" : S.state.staff[uid]?.name || "";
const replyFor = () => replyTo && replyTo.chatId === view.id ? replyTo.msg : null;
const editFor = () => editing && editing.chatId === view.id ? editing.msg : null;
function setReply(msg) {
  replyTo = msg ? { chatId: view.id, msg } : null;
  if (msg) editing = null;
  showReply();
  if (msg) document.getElementById("tx")?.focus();
}
// v30: edit my own message – the old text goes into the message box with an "Editing" bar; ➤ saves, ✕ cancels.
function setEdit(msg) {
  const tx = document.getElementById("tx"), had = !!editFor();
  editing = msg ? { chatId: view.id, msg } : null;
  if (msg) replyTo = null;
  showReply();
  if (!tx) return;
  if (msg) { tx.value = msg.text || ""; tx.dispatchEvent(new Event("input")); tx.focus(); tx.setSelectionRange(tx.value.length, tx.value.length); }
  else if (had) { tx.value = ""; tx.dispatchEvent(new Event("input")); }
}
function showReply() {
  const el = document.getElementById("rbar"); if (!el) return;
  const e = editFor();
  if (e) {
    el.hidden = false;
    el.innerHTML = `<div class="rq ed"><b>✏️ Editing your message</b><span>${esc(S.msgSnippet(e).slice(0, 200))}</span></div><button id="rbx" title="Cancel editing">✕</button>`;
    el.querySelector("#rbx").onclick = () => setEdit(null);
    return;
  }
  const m = replyFor();
  if (!m) { el.hidden = true; el.innerHTML = ""; return; }
  el.hidden = false;
  el.innerHTML = `<div class="rq"><b>${esc(nameOf(m.from))}</b><span>${esc(S.msgSnippet(m).slice(0, 200))}</span></div><button id="rbx" title="Cancel reply">✕</button>`;
  el.querySelector("#rbx").onclick = () => setReply(null);
}
// Tap a reply quote → scroll to the original message and flash it.
function jumpTo(ms, id) {
  const t = [...ms.querySelectorAll("[data-mid]")].find(x => x.dataset.mid === id);
  if (!t) return toast('That message is further back – tap "Load older messages" at the top.');
  t.scrollIntoView({ block: "center", behavior: "smooth" });
  t.classList.add("flash"); setTimeout(() => t.classList.remove("flash"), 1600);
}
// Swipe a message to the right to reply (like WhatsApp).
function wireSwipe(ms) {
  if (!ms) return;
  let sw = null;
  ms.addEventListener("touchstart", e => {
    const b = e.target.closest(".b[data-mid]");
    sw = b && e.touches.length === 1 ? { b, x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, lock: null } : null;
  }, { passive: true });
  ms.addEventListener("touchmove", e => {
    if (!sw) return;
    const dx = e.touches[0].clientX - sw.x, dy = e.touches[0].clientY - sw.y;
    if (sw.lock === null && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) sw.lock = Math.abs(dx) > Math.abs(dy) * 1.5 && dx > 0 ? "x" : "y";
    if (sw.lock !== "x") return;
    sw.dx = Math.max(0, Math.min(dx, 90)); sw.b.style.transform = `translateX(${sw.dx}px)`;
  }, { passive: true });
  const end = () => {
    if (!sw) return;
    const { b, dx } = sw; sw = null;
    b.style.transition = "transform .15s"; b.style.transform = ""; setTimeout(() => (b.style.transition = ""), 170);
    const c = S.state.chats.find(x => x.id === view.id);
    if (dx > 60 && !c?.archived) { const msg = older.concat(lastList).find(x => x.id === b.dataset.mid); if (msg) { navigator.vibrate?.(15); setReply(msg); } }
  };
  ms.addEventListener("touchend", end); ms.addEventListener("touchcancel", end);
}
function drawForward() {
  const m = fwdMsg;
  if (!m) return go({ name: "home", tab: "chats" });
  const chats = S.state.chats.filter(c => !c.archived).sort((a, b) => S.tsMs(b.lastAt) - S.tsMs(a.lastAt));
  h(`<header><button id="bk">←</button><h1>Forward to…</h1></header><main>
    <div class="fwdp">↪ ${esc(S.msgSnippet(m).slice(0, 200))}</div>
    <div class="sect">Tick one or more chats</div>
    ${chats.map(c => `<label class="check fc"><input type="checkbox" data-c="${c.id}"><span style="flex:1">${esc(S.chatTitle(c))}</span></label>`).join("")}
    <div class="pad"><button class="btn" id="fw">Forward</button><div class="err" id="e"></div></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("fw").onclick = () => {
    const ids = [...document.querySelectorAll("[data-c]:checked")].map(x => x.dataset.c);
    if (!ids.length) return (document.getElementById("e").textContent = "Tick at least one chat.");
    try { ids.forEach(id => S.forwardMessage(S.state.chats.find(c => c.id === id), m)); }
    catch (e) { return (document.getElementById("e").textContent = friendly(e)); }
    fwdMsg = null;
    toast(ids.length === 1 ? "Forwarded" : `Forwarded to ${ids.length} chats`);
    go(ids.length === 1 ? { name: "chat", id: ids[0], tab: "chats" } : { name: "chat", id: view.from, tab: "chats" });
  };
}
// Share out of the app (WhatsApp, email…) with the phone's share sheet. Photos and voice notes go as files.
function prepShare(m) {
  const src = m.type === "voice" ? m.audio : (m.type === "image" || m.type === "file") ? m.url : null;
  if (!src) return Promise.resolve(null);
  const p = fetch(src).then(r => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(bl => {
    const ext = m.type === "voice" ? (/mp4|aac|m4a/.test(bl.type) ? "m4a" : /ogg/.test(bl.type) ? "ogg" : "webm") : "";
    const name = m.type === "voice" ? "voice-note." + ext : (m.name || (m.type === "image" ? "photo.jpg" : "file"));
    return new File([bl], name, { type: bl.type || m.mime || "application/octet-stream" });
  }).catch(() => null);
  return p;
}
async function shareOut(m, prep) {
  const text = m.type === "voice" ? (m.transcript || "") : (m.text || "");
  const file = prep ? await prep : null;
  if (file && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share(text ? { files: [file], text } : { files: [file] }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  if (m.type !== "text" && !file) {
    if (!text) return toast(m.type === "voice" ? "This phone can't share voice notes – try the app on your phone." : "Couldn't attach it here – tap the photo/file to open it, then use the phone's share button.");
    toast("Only the text could be shared, not the " + (m.type === "voice" ? "voice note" : m.type === "image" ? "photo" : "file") + ".");
  }
  if (!text) return;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; } }
  window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
}

// Ticks on my messages: 🕓 waiting for signal · ✓ sent · grey ✓✓ read by some (groups) · blue ✓✓ read by everyone.
function ticks(c, m) {
  const r = S.readState(c, m);
  if (r === "pending") return `<span title="Waiting for signal">🕓</span>`;
  if (!r.of || !r.read) return `<span title="Sent">✓</span>`;
  if (r.read < r.of) return `<span class="tk" title="Read by ${r.read} of ${r.of}">✓✓ ${r.read}/${r.of}</span>`;
  return `<span class="tk rd" title="Read">✓✓</span>`;
}

// Photo/file preview: one "Describe this photo" box per item. Resolves with the descriptions, or null on Cancel.
function describeFiles(items, first) {
  return new Promise(resolve => {
    const urls = items.map(it => it.kind === "image" ? URL.createObjectURL(it.f) : null);
    const pv = document.createElement("div"); pv.className = "pv";
    pv.innerHTML = `<header><button id="pvx">✕</button><h1>Send ${items.length} ${items.every(i => i.kind === "image") ? (items.length > 1 ? "photos" : "photo") : (items.length > 1 ? "files" : "file")}</h1></header>
      <main>${items.map((it, i) => `<div class="pvi">${urls[i] ? `<img src="${urls[i]}" alt="">` : `<div class="pvf">📄 ${esc(it.f.name || "file")}</div>`}
        <textarea data-i="${i}" rows="2" placeholder="${it.kind === "image" ? "Describe this photo (e.g. block, what it shows, who must act)…" : "Add a description…"}">${i === 0 ? esc(first || "") : ""}</textarea></div>`).join("")}</main>
      <div class="pvb"><button class="btn sec" id="pvc">Cancel</button><button class="btn" id="pvs">Send</button></div>`;
    document.body.appendChild(pv);
    const done = v => { urls.forEach(u => u && URL.revokeObjectURL(u)); pv.remove(); resolve(v); };
    pv.querySelector("#pvx").onclick = pv.querySelector("#pvc").onclick = () => done(null);
    pv.querySelector("#pvs").onclick = () => done([...pv.querySelectorAll("textarea")].map(t => t.value.trim()));
    const t0 = pv.querySelector("textarea"); if (t0 && matchMedia("(pointer:fine)").matches) t0.focus();
  });
}

// Under a "📌 To-do for…" message: the person it is for taps "Got it"; the sender sees "✓ seen".
// v62: a "looks done" reminder lists its to-dos (m.doneTasks = [{id, text}]); each gets Mark as done / Not yet, or shows what happened.
function doneLine(m) {
  if (!Array.isArray(m.doneTasks) || !m.doneTasks.length) return "";
  return `<div class="dtl">${m.doneTasks.map(d => {
    const t = tasks.find(x => x.id === d.id), txt = esc((t && t.text) || d.text || "");
    if (!t) return `<div class="dtr"><span>${txt}</span><span class="small">not in your list</span></div>`;
    if (t.status === "done") return `<div class="dtr ok"><span>✓ ${txt}</span><span class="small">done</span></div>`;
    if (!t.doneHint) return `<div class="dtr"><span>${txt}</span><span class="small">kept open</span></div>`;
    return `<div class="dtr"><span>${txt}</span>${S.canTick(t) ? `<span><button class="mini" data-dtd="${t.id}">✅ Mark as done</button><button class="mini no" data-dtn="${t.id}">Not yet</button></span>` : ""}</div>`;
  }).join("")}</div>`;
}

function taskLine(m) {
  if (!m.taskId) return "";
  const t = tasks.find(x => x.id === m.taskId), me = S.state.me.uid;
  if (!t || t.status !== "open" || t.createdBy === t.assignee) return "";
  if (!t.ackAt) return t.assignee === me ? `<button class="ackb" data-ackm="${t.id}">👍 Got it</button>` : `<div class="small unseen">Not seen yet</div>`;
  return `<div class="small seen">✓ Seen by ${esc(S.state.staff[t.assignee]?.name || "")}</div>`;
}

// Our own voice-note player (the phone's built-in one shows a spinner and "--:--" on iPhone).
// The recording is only turned into sound when ▶ is tapped; one note plays at a time.
const vplay = { audio: null, id: null, url: null };
async function playVoice(el, m) {
  if (!m || !m.audio) return;
  const btn = el.querySelector(".vp"), bar = el.querySelector(".vbar > div"), tm = el.querySelector(".vt");
  if (vplay.id === m.id && vplay.audio) { if (vplay.audio.paused) vplay.audio.play(); else vplay.audio.pause(); return; }
  if (vplay.audio) { vplay.audio.pause(); URL.revokeObjectURL(vplay.url); document.querySelectorAll(".vn .vp").forEach(b => b.textContent = "▶"); }
  btn.textContent = "…";
  try {
    const blob = await (await fetch(m.audio)).blob();
    vplay.url = URL.createObjectURL(blob); vplay.id = m.id; vplay.audio = new Audio(vplay.url);
    const a = vplay.audio, total = m.seconds || 0;
    a.onplay = () => { btn.textContent = "❚❚"; };
    a.onpause = () => { btn.textContent = "▶"; };
    a.ontimeupdate = () => { const d = isFinite(a.duration) && a.duration > 0 ? a.duration : total || 1; bar.style.width = Math.min(100, a.currentTime / d * 100) + "%"; tm.textContent = S.fmtSecs(a.currentTime); };
    a.onended = () => { btn.textContent = "▶"; bar.style.width = "0%"; tm.textContent = S.fmtSecs(total); vplay.id = null; vplay.audio = null; URL.revokeObjectURL(vplay.url); drawMessages(lastList); };
    await a.play();
  } catch (e) { btn.textContent = "▶"; toast("This phone can't play that voice note."); }
}

// Voice notes: tap 🎤 to record, ✕ to cancel, ➤ to send. Max 3 minutes.
// v35: one microphone stream shared by voice notes and push-to-talk. On iPhone (home-screen app) every new
// getUserMedia asks for permission again, so the stream is kept for 3 minutes after use (or until the app goes to the
// background); other phones release it straight away.
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let micStream = null, micTimer = null;
async function getMic() {
  clearTimeout(micTimer);
  if (micStream && micStream.getAudioTracks().some(t => t.readyState === "live")) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  return micStream;
}
function dropMic() { clearTimeout(micTimer); micStream?.getTracks().forEach(t => t.stop()); micStream = null; }
function releaseMic() { clearTimeout(micTimer); if (!IOS) return dropMic(); micTimer = setTimeout(dropMic, 3 * 60000); }
document.addEventListener("visibilitychange", () => { if (document.hidden && !rec && !talk) dropMic(); });

let rec = null;
async function startVoice() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("This phone's browser can't record here. Add the app to the home screen and try again.");
  let stream;
  try { stream = await getMic(); }
  catch (e) { return toast("Microphone blocked. Allow the microphone for this app in the phone settings."); }
  const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "";
  const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
  const chunks = [], t0 = Date.now();
  rec = { mr, stream, chunks, t0, cancel: false };
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  mr.onstop = async () => {
    releaseMic();
    clearInterval(rec?.tick);
    document.getElementById("rec")?.setAttribute("hidden", ""); document.getElementById("cmp")?.removeAttribute("hidden");
    const r = rec; rec = null;
    if (!r || r.cancel || !chunks.length) return;
    const secs = (Date.now() - t0) / 1000;
    if (secs < 1) return toast("Hold on a bit longer – that was too short.");
    const blob = new Blob(chunks, { type: mr.mimeType || type || "audio/webm" });
    const url = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    try { S.sendVoice(S.state.chats.find(x => x.id === view.id), url, secs, replyFor()); setReply(null); } catch (e) { toast(friendly(e)); }
  };
  mr.start(1000);
  document.getElementById("cmp").setAttribute("hidden", ""); document.getElementById("rec").removeAttribute("hidden");
  const tm = document.getElementById("rtm");
  rec.tick = setInterval(() => { const s = (Date.now() - t0) / 1000; tm.textContent = S.fmtSecs(s); if (s >= 180) mr.stop(); }, 250);
  document.getElementById("rx").onclick = () => { if (rec) { rec.cancel = true; mr.stop(); } };
  document.getElementById("rs").onclick = () => mr.state !== "inactive" && mr.stop();
}

// ---------- push-to-talk (v33) ----------
// Red button → record → the server's AI works out what to do ("send to Brian …", "add to Natasha's to-do …",
// "add milk to the buy list", "remind me at 3 …") → the phone reads it back and does it after 5 seconds unless
// Cancel is tapped. Messages go as a voice note with the clean text underneath. Nothing runs if the AI is unsure.
const PTT_ICON = `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 1 0-7 0v6A3.5 3.5 0 0 0 12 15Zm6-3.5a6 6 0 0 1-12 0H4.2a7.8 7.8 0 0 0 6.9 7.7V22h1.8v-2.8a7.8 7.8 0 0 0 6.9-7.7Z"/></svg>`;
let talk = null;
function talkUI(html) {
  let el = document.getElementById("pttv");
  if (!el) { el = document.createElement("div"); el.id = "pttv"; document.body.appendChild(el); }
  el.innerHTML = html;
  return el;
}
function talkClose() {
  if (talk) { clearInterval(talk.tick); clearTimeout(talk.timer); try { if (talk.mr?.state === "recording") { talk.mr.onstop = null; talk.mr.stop(); } talk.ac?.close(); } catch (e) {} if (talk.stream) releaseMic(); }
  try { speechSynthesis.cancel(); } catch (e) {}
  talk = null; document.getElementById("pttv")?.remove();
  setTimeout(talkQueueRun, 1500); // next recording that was saved with no signal
}
// v35: no signal → the recording is kept on the phone and worked out (read back + 5 s) when the signal returns.
const TALKQ = "dreemTalkQueue";
const talkQueue = () => { try { return JSON.parse(localStorage.getItem(TALKQ) || "[]"); } catch (e) { return []; } };
function talkSave(rec) {
  const q = talkQueue(); q.push({ ...rec, at: Date.now() });
  try { localStorage.setItem(TALKQ, JSON.stringify(q.slice(-10))); return true; } catch (e) { return false; }
}
async function talkQueueRun() {
  if (talk || !navigator.onLine || !S.state.me) return;
  const q = talkQueue(); if (!q.length) return;
  const item = q.shift(); try { localStorage.setItem(TALKQ, JSON.stringify(q)); } catch (e) {}
  talk = { rec: { dataUrl: item.dataUrl, secs: item.secs }, saved: item.at };
  talkUI(`<div class="pt-box"><div class="pt-mic busy">${PTT_ICON}</div><div class="pt-h">Signal is back</div><div class="pt-s">Working out what you said at ${new Date(item.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}…</div><div class="pt-btns"><button class="pt-no" id="ptx">Cancel</button></div></div>`);
  document.getElementById("ptx").onclick = talkClose;
  try { const r = await S.voiceCommand(item.dataUrl.split(",")[1], item.mime); if (talk) talkConfirm(r); }
  catch (e) { talkSave(item); talkClose(); }
}
window.addEventListener("online", () => setTimeout(talkQueueRun, 3000));
// v37: read-back can be switched off (☰, or the tick box on the "About to do this" screen); saved per phone.
const readBack = () => { try { return localStorage.getItem("dc-readback") !== "off"; } catch (e) { return true; } };
const setReadBack = on => { try { localStorage.setItem("dc-readback", on ? "on" : "off"); } catch (e) {} };
function say(text, then) {
  let done = false; const fin = () => { if (!done) { done = true; then && then(); } };
  try {
    if (!window.speechSynthesis || !text || !readBack()) return fin();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = "en-ZA"; u.rate = 1.05;
    u.onend = fin; u.onerror = fin;
    speechSynthesis.speak(u);
    setTimeout(fin, Math.min(20000, 1500 + text.length * 75)); // some phones never fire onend
  } catch (e) { fin(); }
}
async function startTalk() {
  if (talk) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("This phone's browser can't record here. Add the app to the home screen and try again.");
  try { speechSynthesis?.speak(new SpeechSynthesisUtterance("")); } catch (e) {} // unlock speech on iPhone (needs the tap)
  talk = { phase: "rec" };
  talkUI(`<div class="pt-box"><div class="pt-mic rec">${PTT_ICON}</div><div class="pt-h">Listening…</div><div class="pt-s" id="ptm">0:00</div>
    <div class="pt-hint">Say for example:<br>“Send to Brian: the truck will be late”<br>“Add to Natasha's to-do: order boxes by Friday”<br>“Add gloves to the buy list” · “Remind me at 3 to phone Simon”</div>
    <div class="pt-btns"><button class="pt-no" id="ptx">Cancel</button><button class="pt-yes" id="pts">Done</button></div></div>`);
  document.getElementById("ptx").onclick = talkClose;
  let stream;
  try { stream = await getMic(); }
  catch (e) { talkClose(); return toast("Microphone blocked. Allow the microphone for this app in the phone settings."); }
  if (!talk) { releaseMic(); return; }
  talk.stream = stream;
  const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "";
  const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
  const chunks = [], t0 = Date.now();
  talk.mr = mr;
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  // Stop by itself after ~1.8 s of quiet once you have spoken (hands-free); Done also stops it.
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(); talk.ac = ac;
    const an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize); let base = 0, n = 0, spoke = false, quiet = Date.now();
    talk.tick = setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += (v - 128) * (v - 128);
      const rms = Math.sqrt(sum / buf.length) / 128, now = Date.now(), el = document.getElementById("ptm");
      if (el) el.textContent = S.fmtSecs((now - t0) / 1000);
      if (now - t0 < 500) { base += rms; n++; return; }
      const thr = Math.max(0.03, (base / Math.max(1, n)) * 2.5);
      if (rms > thr) { spoke = true; quiet = now; } else if (spoke && now - quiet > 1800 && mr.state === "recording") mr.stop();
      if (!spoke && now - t0 > 9000 && mr.state === "recording") { talk.empty = true; mr.stop(); }
      if (now - t0 > 60000 && mr.state === "recording") mr.stop();
    }, 100);
  } catch (e) { talk.tick = setInterval(() => { const el = document.getElementById("ptm"); if (el) el.textContent = S.fmtSecs((Date.now() - t0) / 1000); if (Date.now() - t0 > 60000 && mr.state === "recording") mr.stop(); }, 250); }
  document.getElementById("pts").onclick = () => mr.state === "recording" && mr.stop();
  mr.onstop = async () => {
    if (!talk) return;
    clearInterval(talk.tick); releaseMic(); talk.stream = null; try { talk.ac?.close(); } catch (e) {}
    const secs = (Date.now() - t0) / 1000;
    if (talk.empty || !chunks.length || secs < 1) { say("I didn't hear anything."); talkClose(); return toast("Didn't hear anything – try again."); }
    const blob = new Blob(chunks, { type: mr.mimeType || type || "audio/webm" });
    const dataUrl = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    talk.rec = { dataUrl, secs };
    const keep = () => { const ok = talkSave({ dataUrl, secs, mime: blob.type }); say(ok ? "No signal. I saved it and will do it when the signal is back." : "No signal, and there is no room to save it."); talkUI(`<div class="pt-box"><div class="pt-h">No signal</div><div class="pt-s">${ok ? "Saved on the phone. When the signal is back (with the app open) it will be worked out and read back to you." : "No room on the phone to keep it – try again when you have signal."}</div><div class="pt-btns"><button class="pt-yes" id="ptx">OK</button></div></div>`); document.getElementById("ptx").onclick = talkClose; if (talk) talk.timer = setTimeout(talkClose, 4000); };
    if (!navigator.onLine) return keep();
    talkUI(`<div class="pt-box"><div class="pt-mic busy">${PTT_ICON}</div><div class="pt-h">Working it out…</div><div class="pt-btns"><button class="pt-no" id="ptx">Cancel</button></div></div>`);
    document.getElementById("ptx").onclick = talkClose;
    try {
      const r = await S.voiceCommand(dataUrl.split(",")[1], blob.type);
      if (talk) talkConfirm(r);
    } catch (e) { if (!navigator.onLine || /network|fetch|unavailable|offline/i.test(String(e?.message || e))) { if (talk) keep(); return; } if (talk) { say("Sorry, that didn't work."); talkUI(`<div class="pt-box"><div class="pt-h">That didn't work</div><div class="pt-s">${esc(friendly(e))}</div><div class="pt-btns"><button class="pt-no" id="ptx">Close</button><button class="pt-yes" id="ptr">Try again</button></div></div>`); document.getElementById("ptx").onclick = talkClose; document.getElementById("ptr").onclick = () => { talkClose(); startTalk(); }; } }
  };
  mr.start(500);
}
const talkLine = a => {
  const nm = u => u === S.state.me.uid ? "me" : S.state.staff[u]?.name || "?";
  if (a.type === "message") return `💬 <b>To ${esc(a.chatId ? S.chatTitle(S.state.chats.find(c => c.id === a.chatId) || {}) : nm(a.person))}:</b> ${esc(a.text)}`;
  if (a.type === "todo") return `📌 <b>To-do for ${esc(nm(a.assignee))}</b>${a.involved?.length ? " (with " + esc(a.involved.map(nm).join(", ")) + ")" : ""}: ${esc(a.text)}${a.due ? ` · <span class="small">by ${esc(a.due)}</span>` : ""}`;
  if (a.type === "buy") return `🛒 <b>Buy list${a.list && S.state.buyLists?.[a.list] ? " – " + esc(S.state.buyLists[a.list].name) : ""}:</b> ${esc(a.what)}${a.qty ? " × " + esc(a.qty) : ""}${a.urgent ? " (urgent)" : ""}`;
  if (a.type === "note") return `📝 <b>Note${a.remindAt ? " – remind " + esc(a.remindAt.replace("T", " ")) : ""}:</b> ${esc(a.text)}`;
  return "";
};
function talkConfirm(r) {
  const acts = (r.actions || []).filter(a => ["message", "todo", "buy", "note"].includes(a.type));
  if (!acts.length) {
    say(r.unclear || "Sorry, I didn't understand what to do.");
    talkUI(`<div class="pt-box"><div class="pt-h">Not sure what to do</div><div class="pt-s">${esc(r.unclear || "")}</div>${r.transcript ? `<div class="pt-tx">“${esc(r.transcript)}”</div>` : ""}<div class="pt-btns"><button class="pt-no" id="ptx">Close</button><button class="pt-yes" id="ptr">Try again</button></div></div>`);
    document.getElementById("ptx").onclick = talkClose; document.getElementById("ptr").onclick = () => { talkClose(); startTalk(); };
    return;
  }
  talk.acts = acts; talk.r = r;
  talkShow(true);
}
// The "About to do this" screen. auto = read back + 5-second countdown; after an edit it waits for "Do it now".
function talkShow(auto) {
  const r = talk.r, acts = talk.acts;
  talkUI(`<div class="pt-box"><div class="pt-h">About to do this</div><div class="pt-list">${acts.map(a => `<div class="pt-act">${talkLine(a)}</div>`).join("")}</div>
    ${r.transcript && auto ? `<div class="pt-tx">You said: “${esc(r.transcript)}”</div>` : ""}<div class="pt-cd" id="ptc">${auto ? (readBack() ? "Reading it back…" : "") : "Changed – tap Do it now"}</div>
    <label class="pt-rb"><input type="checkbox" id="ptrb" ${readBack() ? "checked" : ""}> 🔊 Read it back to me</label>
    <div class="pt-btns"><button class="pt-no big" id="ptx">Cancel</button><button class="pt-no" id="pte">✏️ Edit</button><button class="pt-yes" id="pty">Do it now</button></div></div>`);
  document.getElementById("ptx").onclick = () => { say("Cancelled."); talkClose(); toast("Cancelled – nothing was sent"); };
  document.getElementById("pty").onclick = talkRun;
  document.getElementById("pte").onclick = talkEdit;
  document.getElementById("ptrb").onchange = e => { setReadBack(e.target.checked); if (!e.target.checked) try { speechSynthesis.cancel(); } catch (x) {} };
  if (!auto) return;
  say(r.say || "Doing it now.", () => {
    if (!talk || talk.running || talk.editing) return;
    let left = 5; const el = document.getElementById("ptc");
    const step = () => { if (!talk || talk.running || talk.editing) return; if (left <= 0) return talkRun(); if (el) el.textContent = `Doing it in ${left}… tap Cancel to stop`; left--; talk.timer = setTimeout(step, 1000); };
    step();
  });
}
// v37: fix words the AI got wrong before anything is sent (the countdown stops).
function talkEdit() {
  if (!talk) return;
  talk.editing = true; clearTimeout(talk.timer); try { speechSynthesis.cancel(); } catch (e) {}
  const field = a => a.type === "buy" ? "what" : "text";
  const label = a => a.type === "message" ? "💬 Message" : a.type === "todo" ? "📌 To-do" : a.type === "buy" ? "🛒 Buy list" : "📝 Note";
  talkUI(`<div class="pt-box"><div class="pt-h">Change the words</div><div class="pt-list">${talk.acts.map((a, i) => `<div class="pt-act"><div class="small"><b>${label(a)}</b></div><textarea class="pt-ed" data-i="${i}" rows="3">${esc(a[field(a)] || "")}</textarea></div>`).join("")}</div>
    <div class="pt-btns"><button class="pt-no" id="ptx">Cancel</button><button class="pt-yes" id="pts">Done</button></div></div>`);
  document.getElementById("ptx").onclick = () => { talkClose(); toast("Cancelled – nothing was sent"); };
  document.getElementById("pts").onclick = () => {
    document.querySelectorAll(".pt-ed").forEach(t => { const a = talk.acts[+t.dataset.i], v = t.value.trim(); if (v) a[field(a)] = v; });
    talk.editing = false; talkShow(false);
  };
}
async function talkRun() {
  if (!talk || talk.running) return;
  talk.running = true; clearTimeout(talk.timer);
  const out = [], sent = [];
  // Messages first, so a to-do for someone in that chat can be linked to it ("📌 To-do for …" appears there).
  const order = [...talk.acts.filter(a => a.type === "message"), ...talk.acts.filter(a => a.type !== "message")];
  for (const a of order) {
    try {
      if (a.type === "message") {
        const chatId = a.chatId || await S.openDirect(a.person);
        const chat = S.state.chats.find(c => c.id === chatId) || { id: chatId };
        const msgId = await S.sendVoiceCmd(chat, talk.rec.dataUrl, talk.rec.secs, a.text);
        sent.push({ chat, msgId });
        out.push("✓ Sent to " + (S.chatTitle(chat) || "the chat"));
      } else if (a.type === "todo") {
        const link = sent.find(x => (x.chat.members || []).includes(a.assignee));
        await S.createTask({ chat: link ? link.chat : null, msgId: link ? link.msgId : null, text: a.text, assignee: a.assignee, due: a.due || "", listId: "", portfolio: a.portfolio || "", involved: a.involved || [] });
        out.push("✓ To-do added for " + (a.assignee === S.state.me.uid ? "you" : S.state.staff[a.assignee]?.name || "?"));
      } else if (a.type === "buy") {
        await S.createBuy({ chat: null, what: a.what, qty: a.qty || "", forr: a.forr || "", urgent: !!a.urgent, notes: "", buyer: a.buyer || "", listId: a.list && S.buyLevel(a.list) >= 2 ? a.list : undefined });
        out.push("✓ Added to the buy list");
      } else if (a.type === "note") {
        await S.saveNote(null, { text: a.text, remindAt: a.remindAt || "" });
        out.push(a.remindAt ? "✓ Reminder set" : "✓ Note saved");
      }
    } catch (e) { out.push("✗ " + friendly(e)); }
  }
  const bad = out.some(x => x.startsWith("✗"));
  say(bad ? "Something didn't work. Have a look." : "Done.");
  talkUI(`<div class="pt-box"><div class="pt-h">${bad ? "Partly done" : "Done"}</div><div class="pt-list">${out.map(x => `<div class="pt-act">${esc(x)}</div>`).join("")}</div><div class="pt-btns"><button class="pt-yes" id="ptx">OK</button></div></div>`);
  document.getElementById("ptx").onclick = talkClose;
  if (!bad) talk.timer = setTimeout(talkClose, 2500);
}

// v37: print the open to-dos shown (own window, so the browser adds no address bar text). Grouped by person when
// more than one person is in the list; tick boxes, due date, from / with, and a "Checked by" line.
// ---------- v60: work-phone location in the background (Android app, Policy M-2) ----------
// First time on a work phone: the agree screen (English / Afrikaans). After "I agree": allow location, then
// "Allow all the time", and the phone's own task sends the position about every 15 min, 05:00–20:00.
const LOC_TXT = {
  en: { t: "📍 Work-phone location", p: "This is a company work phone. To find people when needed, for safety and to plan work, this phone shares its location with the owner and managers:",
    l: ["about every 15 minutes, only between 05:00 and 20:00 – also when the app is closed", "only the latest position is kept – no route history", "never outside working hours and never for private matters", "you can see this setting and stop it here at any time (☰ › 📍 Work-phone location)"],
    pol: "Work Phone Location Policy (M-2). Questions: the Information Officer, Leonard Droomer.", ok: "✅ I agree", no: "Not now", sw: "Afrikaans" },
  af: { t: "📍 Ligging van die werksfoon", p: "Dit is 'n maatskappy-werksfoon. Om mense te kry wanneer nodig, vir veiligheid en om werk te beplan, deel hierdie foon sy ligging met die eienaar en bestuurders:",
    l: ["omtrent elke 15 minute, slegs tussen 05:00 en 20:00 – ook wanneer die toep toe is", "slegs die laaste posisie word gehou – geen roete-geskiedenis nie", "nooit buite werksure nie en nooit vir private sake nie", "jy kan hierdie instelling enige tyd hier sien en stop (☰ › 📍 Work-phone location)"],
    pol: "Beleid oor Ligging van Werksfone (M-2). Vrae: die Inligtingsbeampte, Leonard Droomer.", ok: "✅ Ek stem in", no: "Nie nou nie", sw: "English" }
};
let locLang = "en";
async function bgLocCheck() {
  if (!S.bgLocAvailable()) return;
  const ss = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set = k => { try { sessionStorage.setItem(k, "1"); } catch (e) {} };
  if (S.bgLocAgreed()) {
    const st = await S.bgLocStatus();
    if (st && !st.running) { try { await S.bgLocStart(S.state.me.locConsent.lang); } catch (e) {} } // e.g. after reinstalling the app
    if (st && (!st.location || !st.background) && !ss("dc-bgl-warn")) { set("dc-bgl-warn"); toast("📍 Location isn't fully allowed – ☰ › 📍 Work-phone location to fix it"); }
    return;
  }
  if (ss("dc-bgl-asked")) return;
  set("dc-bgl-asked");
  if (view.name === "home") push({ name: "workLoc" });
}
async function drawWorkLoc() {
  if (!S.bgLocAvailable()) return history.back();
  const T = LOC_TXT[locLang], agreed = S.bgLocAgreed(), st = await S.bgLocStatus() || {};
  const when = st.last ? new Date(st.last).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "not yet";
  h(`<header><button id="bk">←</button><h1>${T.t}</h1></header><main class="pad">
    <div style="text-align:right"><button class="mini" id="wlang">${T.sw}</button></div>
    <p>${T.p}</p><ul>${T.l.map(x => `<li>${esc(x)}</li>`).join("")}</ul><p class="small">${T.pol}</p>
    ${agreed ? `<div style="padding:10px;margin:10px 0;border:1px solid #cfe3d4;border-radius:10px;background:#f3faf5"><b>${st.running ? "ON" : "Starting…"}</b> · last sent: ${esc(when)}${st.lastResult ? " (" + esc(st.lastResult) + ")" : ""}
      <div class="small">Agreed ${esc(S.state.me.locConsent.at ? new Date(S.tsMs(S.state.me.locConsent.at)).toLocaleDateString() : "")}</div></div>
      ${!st.location ? `<button class="btn" id="wfix1">Allow location</button>` : ""}
      ${st.location && !st.background ? `<button class="btn" id="wfix2">Last step: choose "Allow all the time"</button><div class="small">Without it the phone can only share while the app is open.</div>` : ""}
      <button class="btn red" id="wstop" style="margin-top:14px">Stop sharing my location</button>`
    : `<button class="btn" id="wok">${T.ok}</button><button class="btn sec" id="wno">${T.no}</button>`}
    <div class="err" id="e"></div></main>`);
  const err = t => { document.getElementById("e").textContent = t; };
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("wlang").onclick = () => { locLang = locLang === "en" ? "af" : "en"; drawWorkLoc(); };
  const no = document.getElementById("wno"); if (no) no.onclick = () => history.back();
  const askBg = async () => {
    let s2 = await S.bgLocAskBackground().catch(() => null);
    if (s2 && !s2.background) { toast('Choose "Allow all the time" on the next screen'); await S.bgLocOpenSettings().catch(() => {}); }
  };
  const ok = document.getElementById("wok");
  if (ok) ok.onclick = async () => {
    ok.disabled = true;
    try {
      const s1 = await S.bgLocAskLocation();
      if (!s1?.location) { ok.disabled = false; err("Location is blocked for dreem Chat. Tap again and choose \"Allow\", or allow it in the phone settings."); return; }
      await S.bgLocStart(locLang);
      toast("Thank you – location sharing is on");
      await askBg();
      drawWorkLoc();
    } catch (e) { ok.disabled = false; err(friendly(e)); }
  };
  const f1 = document.getElementById("wfix1"); if (f1) f1.onclick = async () => { const s1 = await S.bgLocAskLocation().catch(() => null); if (!s1?.location) await S.bgLocOpenSettings().catch(() => {}); drawWorkLoc(); };
  const f2 = document.getElementById("wfix2"); if (f2) f2.onclick = async () => { await askBg(); drawWorkLoc(); };
  const stop = document.getElementById("wstop");
  if (stop) stop.onclick = async () => {
    if (!confirm("Stop sharing this phone's location? Management will no longer see where this work phone is.")) return;
    try { await S.bgLocStop(); toast("Location sharing stopped"); history.back(); } catch (e) { err(friendly(e)); }
  };
}

// v59: printing. A new window + print() froze some phones (Eric, 12/12: he had to switch the phone off). On phones and
// inside the Android app the page now opens in an overlay with "Print" and "Close", so there is always a way out;
// on computers it still opens its own window (no address bar text on the paper).
function printOut(html) {
  const phone = S.isNativeApp() || matchMedia("(pointer: coarse)").matches || matchMedia("(display-mode: standalone)").matches;
  if (!phone) {
    const w = window.open("", "_blank"); if (!w) return toast("Allow pop-ups for this app to print");
    w.document.write(html); w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 300);
    return;
  }
  document.getElementById("prOv")?.remove();
  const ov = document.createElement("div"); ov.id = "prOv";
  ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:#fff;display:flex;flex-direction:column";
  ov.innerHTML = `<div style="display:flex;gap:8px;padding:8px;border-bottom:1px solid #ddd;background:#f4f4f4">
    <button class="btn" id="prGo" style="flex:1;margin:0">🖨 Print / save as PDF</button><button class="btn sec" id="prX" style="flex:0 0 auto;width:auto;margin:0">✕ Close</button></div>
    <iframe id="prF" title="Print preview" style="flex:1;border:0;width:100%;background:#fff"></iframe>`;
  document.body.appendChild(ov);
  const f = ov.querySelector("#prF"); f.srcdoc = html;
  ov.querySelector("#prX").onclick = () => ov.remove();
  ov.querySelector("#prGo").onclick = () => {
    if (S.isNativeApp()) return toast("Printing doesn't work inside the phone app yet – open dreem Chat on a computer to print.");
    try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast("This phone can't print from here – use a computer."); }
  };
}
function printTodos(list, title) {
  const nm = u => S.state.staff[u]?.name || "?", td = S.today();
  const by = {}; list.forEach(t => (by[t.assignee] ||= []).push(t));
  const groups = Object.keys(by).sort((a, b) => nm(a).localeCompare(nm(b)));
  const rows = ts => ts.slice().sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9"))).map(t => `<tr><td class="bx">☐</td><td>${esc(t.text)}${(t.involved || []).length ? `<div class="s">with ${esc(t.involved.map(nm).join(", "))}</div>` : ""}</td><td class="${t.due && t.due < td ? "late" : ""}">${esc(t.due || "")}${t.due && t.due < td ? " (late)" : ""}</td><td>${t.createdBy !== t.assignee ? esc(nm(t.createdBy)) : ""}</td></tr>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:13px Arial,sans-serif;margin:18px;color:#111} h1{font-size:18px;margin:0 0 2px} h2{font-size:15px;margin:16px 0 4px;color:#1f5130}
    .m{color:#666;font-size:12px;margin-bottom:8px} table{width:100%;border-collapse:collapse} th,td{border-bottom:1px solid #ccc;padding:6px 4px;text-align:left;vertical-align:top}
    th{font-size:11px;color:#555} .bx{width:22px;font-size:16px} .late{color:#b42318;font-weight:bold} .s{color:#666;font-size:11px} .sig{margin-top:28px;font-size:12px}
    @page{margin:12mm} h2{page-break-after:avoid} tr{page-break-inside:avoid}</style></head><body>
    <h1>${esc(title)}</h1><div class="m">dreem Chat · printed ${new Date().toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · ${list.length} open</div>
    ${groups.map(g => `${groups.length > 1 ? `<h2>${esc(nm(g))} (${by[g].length})</h2>` : ""}<table><tr><th></th><th>To-do</th><th>By</th><th>From</th></tr>${rows(by[g])}</table>`).join("") || "<p>Nothing open.</p>"}
    <div class="sig">Checked by: ______________________ &nbsp; Date: ____________</div></body></html>`;
  printOut(html);
}

// ---------- calendar (v36) ----------
// Lives inside the To-do tab (📋 List / 📅 Calendar). Shows to-dos by due date (for the person picked in the list's
// picker; mine = mine + the ones I'm involved in) and my appointments. Week view (default) and month view.
const calToggle = () => `<div class="chips vw"><button data-vw="list" class="${todoView === "list" ? "on" : ""}">📋 List</button><button data-vw="cal" class="${todoView === "cal" ? "on" : ""}">📅 Calendar</button>${wide() && todoPeople().length ? `<button data-vw="people" class="${todoView === "people" ? "on" : ""}">👥 Per person</button>` : ""}</div>`;
const wireCalToggle = m => m.querySelectorAll("[data-vw]").forEach(b => b.onclick = () => { todoView = b.dataset.vw; render(); });
const ymd = d => d.toLocaleDateString("en-CA");
const addDays = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const monday = s => { const d = new Date(s + "T12:00:00"); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return ymd(d); };
function drawCal(m) {
  const me = S.state.me, td = S.today();
  if (!calDay) calDay = td;
  const mineTasks = taskScope === "mine" ? tasks.filter(t => t.assignee === me.uid || (t.involved || []).includes(me.uid))
    : taskScope === "all" ? tasks : tasks.filter(t => t.assignee === taskScope);
  const open = mineTasks.filter(t => t.status === "open" && t.due);
  const evOn = d => events.filter(e => e.date === d).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  const tdOn = d => open.filter(t => t.due && (t.due === d || (d === td && t.due < td)));
  const who = u => (S.state.staff[u]?.name || "?").split(" ")[0];
  const evLine = e => `<div class="cev" data-ev="${e.id}"><span class="ct">${e.start ? esc(e.start) + (e.end ? "–" + esc(e.end) : "") : "all day"}</span> ${esc(e.title)}${e.people.length > 1 ? `<span class="small"> · ${esc(e.people.filter(u => u !== me.uid).map(who).join(", "))}</span>` : ""}</div>`;
  const tdLine = t => `<div class="ctd ${t.due && t.due < td ? "late" : ""}"><input type="checkbox" data-tk="${t.id}" ${S.canTick(t) ? "" : "disabled"}> ${esc(t.text)}${t.assignee !== me.uid ? `<span class="small"> · ${esc(who(t.assignee))}</span>` : ""}${t.due && t.due < td ? '<span class="small"> · overdue</span>' : ""}</div>`;
  const dayName = d => new Date(d + "T12:00:00").toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  let body = "", title = "";
  if (calMode === "week") {
    const a = monday(calDay);
    title = `${new Date(a + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short" })} – ${new Date(addDays(a, 6) + "T12:00:00").toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`;
    for (let i = 0; i < 7; i++) {
      const d = addDays(a, i), ev = evOn(d), tt = tdOn(d);
      body += `<div class="cday ${d === td ? "today" : ""}"><div class="cdh"><b>${esc(dayName(d))}${d === td ? " · Today" : ""}</b><button class="mini" data-new="${d}" title="New appointment">＋</button></div>
        ${ev.map(evLine).join("")}${tt.map(tdLine).join("")}${!ev.length && !tt.length ? '<div class="small cnone">–</div>' : ""}</div>`;
    }
  } else {
    const first = calDay.slice(0, 8) + "01", a = monday(first);
    title = new Date(first + "T12:00:00").toLocaleDateString([], { month: "long", year: "numeric" });
    body = `<div class="cgrid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => `<div class="cgh">${x}</div>`).join("")}`;
    for (let i = 0; i < 42; i++) {
      const d = addDays(a, i); if (i >= 35 && d.slice(0, 7) !== first.slice(0, 7)) break;
      const ev = evOn(d), tt = open.filter(t => t.due === d);
      body += `<div class="cgc ${d.slice(0, 7) !== first.slice(0, 7) ? "off" : ""} ${d === td ? "today" : ""}" data-day="${d}"><div class="cgn">${+d.slice(8)}</div>
        ${ev.slice(0, 2).map(e => `<div class="cgi ev">${esc((e.start ? e.start + " " : "") + e.title)}</div>`).join("")}${tt.slice(0, 2).map(t => `<div class="cgi">✓ ${esc(t.text)}</div>`).join("")}${ev.length + tt.length > 4 ? `<div class="cgi more">+${ev.length + tt.length - 4}</div>` : ""}</div>`;
    }
    body += `</div>`;
  }
  const seeable = S.isOwner() ? Object.values(S.state.staff).filter(p => p.active && p.uid !== me.uid).map(p => p.uid) : Object.keys(S.state.todoSee || {}).filter(u => u !== me.uid);
  m.innerHTML = calToggle() + (seeable.length ? `<div class="pad" style="padding-bottom:0"><select id="sc"><option value="mine">My calendar</option>${seeable.filter(u => S.state.staff[u]).sort((x, y) => S.state.staff[x].name.localeCompare(S.state.staff[y].name)).map(u => `<option value="${u}" ${taskScope === u ? "selected" : ""}>${esc(S.state.staff[u].name)}'s to-dos</option>`).join("")}</select></div>` : "")
    + `<div class="cbar"><button class="mini" id="cp">◀</button><b>${esc(title)}</b><button class="mini" id="cn">▶</button><span style="flex:1"></span>
      <button class="mini ${calMode === "week" ? "on" : ""}" id="cw">Week</button><button class="mini ${calMode === "month" ? "on" : ""}" id="cm">Month</button><button class="mini" id="ct">Today</button></div>`
    + `<div class="cal ${calMode === "week" ? "wk" : "mo"}">${body}</div>
    <div class="pad"><button class="btn sec" id="ne">＋ New appointment</button><button class="btn sec" id="cl">🔗 Show this in Google / Outlook / iPhone calendar</button><div id="clb"></div></div>`;
  wireCalToggle(m);
  const sc = document.getElementById("sc"); if (sc) sc.onchange = () => { taskScope = sc.value; render(); };
  document.getElementById("cp").onclick = () => { calDay = calMode === "week" ? addDays(calDay, -7) : addDays(calDay.slice(0, 8) + "01", -1).slice(0, 8) + "01"; render(); };
  document.getElementById("cn").onclick = () => { calDay = calMode === "week" ? addDays(calDay, 7) : addDays(calDay.slice(0, 8) + "28", 7).slice(0, 8) + "01"; render(); };
  document.getElementById("cw").onclick = () => { calMode = "week"; render(); };
  document.getElementById("cm").onclick = () => { calMode = "month"; render(); };
  document.getElementById("ct").onclick = () => { calDay = td; render(); };
  document.getElementById("ne").onclick = () => push({ name: "event", tab: "todo", date: calMode === "week" && calDay >= td ? calDay : td });
  m.querySelectorAll("[data-new]").forEach(b => b.onclick = () => push({ name: "event", tab: "todo", date: b.dataset.new }));
  m.querySelectorAll("[data-ev]").forEach(r => r.onclick = () => push({ name: "event", tab: "todo", id: r.dataset.ev }));
  m.querySelectorAll("[data-day]").forEach(c => c.onclick = () => { calDay = c.dataset.day; calMode = "week"; render(); });
  m.querySelectorAll("[data-tk]").forEach(cb => cb.onchange = async () => { const t = tasks.find(x => x.id === cb.dataset.tk), on = cb.checked; try { await S.setTaskDone(t, on); if (on) undoBar("Done ✓", () => S.setTaskDone(t, false)); } catch (e) { toast(friendly(e)); cb.checked = !cb.checked; } });
  document.getElementById("cl").onclick = async ev => {
    ev.target.disabled = true;
    try {
      const r = await S.calLink(); if (!r.ok) throw new Error(r.error || "Could not make the link");
      const web = r.url.replace(/^https:/, "webcal:");
      document.getElementById("clb").innerHTML = `<div class="calink"><div class="small">Your private calendar link (don't share it – anyone with it can see your to-dos and appointments):</div>
        <input readonly value="${esc(r.url)}" onclick="this.select()"><button class="mini" id="clc">Copy</button>
        <div class="small"><b>iPhone:</b> <a href="${esc(web)}">tap here</a> › Subscribe.<br><b>Google Calendar</b> (on a computer): Other calendars ＋ › From URL › paste › Add calendar.<br><b>Outlook:</b> Add calendar › Subscribe from web › paste › Import.<br>It updates by itself (Google can take a few hours).</div></div>`;
      document.getElementById("clc").onclick = () => navigator.clipboard?.writeText(r.url).then(() => toast("Link copied"), () => toast("Select the link and copy it"));
    } catch (e) { toast(friendly(e)); ev.target.disabled = false; }
  };
}
function drawEvent() {
  const me = S.state.me, e = view.id ? events.find(x => x.id === view.id) : null;
  if (view.id && !e) { history.back(); return; }
  const mine = !e || e.owner === me.uid || S.isOwner();
  const people = Object.values(S.state.staff).filter(p => p && p.active && p.uid !== me.uid).sort((a, b) => a.name.localeCompare(b.name));
  const inp = 'style="width:100%;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px"';
  h(`<header><button id="bk">←</button><h1>${e ? "Appointment" : "New appointment"}</h1></header><main class="pad">
    <label>What</label><input id="et" ${inp} value="${esc(e?.title || "")}" placeholder="e.g. Meeting with Simon, delivery from Kaap Agri" ${mine ? "" : "disabled"}>
    <label>Date</label><input id="ed" type="date" ${inp} value="${esc(e?.date || view.date || S.today())}" ${mine ? "" : "disabled"}>
    <div style="display:flex;gap:8px"><div style="flex:1"><label>From (empty = all day)</label><input id="es" type="time" ${inp} value="${esc(e?.start || "")}" ${mine ? "" : "disabled"}></div>
    <div style="flex:1"><label>Until</label><input id="ee" type="time" ${inp} value="${esc(e?.end || "")}" ${mine ? "" : "disabled"}></div></div>
    <label>With (they see it in their calendar and get told)</label><div class="invl" id="ep">${people.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}" ${(e?.people || []).includes(p.uid) ? "checked" : ""} ${mine ? "" : "disabled"}>${esc(p.name)}</label>`).join("")}</div>
    <label>Note</label><textarea id="en" rows="3" ${inp} ${mine ? "" : "disabled"}>${esc(e?.note || "")}</textarea>
    ${e && !mine ? `<div class="small">Made by ${esc(S.state.staff[e.owner]?.name || "?")} – only they can change it.</div>` : ""}
    ${mine ? `<button class="btn" id="go">Save</button>${e ? '<button class="btn sec" id="del">🗑 Delete</button>' : ""}` : ""}<div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  if (!mine) return;
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    try {
      await S.saveEvent(e?.id, { title: document.getElementById("et").value, date: document.getElementById("ed").value, start: document.getElementById("es").value, end: document.getElementById("ee").value,
        people: [...document.querySelectorAll("#ep input:checked")].map(i => i.value), note: document.getElementById("en").value });
      toast("Saved"); calDay = document.getElementById("ed").value; history.back();
    } catch (er) { document.getElementById("e").textContent = friendly(er); ev.target.disabled = false; }
  };
  const del = document.getElementById("del");
  if (del) del.onclick = async () => { if (!confirm("Delete this appointment?")) return; try { await S.deleteEvent(e.id); toast("Deleted"); history.back(); } catch (er) { toast(friendly(er)); } };
}

// ---------- to-do list ----------
// People whose to-do list I may see besides my own (owner: everyone; others: the owner's grid), A–Z.
function todoPeople() {
  const me = S.state.me;
  if (!me) return [];
  return (S.isOwner() ? Object.values(S.state.staff).filter(p => p.active && p.uid !== me.uid).map(p => p.uid) : Object.keys(S.state.todoSee || {}).filter(u => u !== me.uid))
    .filter(u => S.state.staff[u]).sort((a, b) => S.state.staff[a].name.localeCompare(S.state.staff[b].name));
}
// v41 (computer only): 👥 Per person – one column per person, each a long list of their open to-dos (late first, then by date).
function drawPeopleCols(m) {
  const me = S.state.me, td = S.today(), nm = u => S.state.staff[u]?.name || "?";
  const who = [me.uid, ...todoPeople()];
  const col = u => {
    const l = tasks.filter(t => t.status === "open" && t.assignee === u).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")));
    const late = l.filter(t => t.due && t.due < td).length;
    return `<div class="pcol"><div class="pc-h"><b>${esc(u === me.uid ? "Me (" + nm(u) + ")" : nm(u))}</b> <span class="small">${l.length} open${late ? ` · <span class="lt">${late} late</span>` : ""}</span></div>
      <div class="pc-l">${l.map(t => {
        const lt = t.due && t.due < td, by = t.createdBy !== u ? nm(t.createdBy).split(" ")[0] : "";
        return `<label class="pc-r ${lt ? "late" : ""}"><input type="checkbox" data-tk="${t.id}" ${S.canTick(t) ? "" : 'disabled title="Only the responsible person can tick this off"'}><span><span class="pc-t">${esc(t.text)}</span><span class="small">${t.due === td ? "Today" : lt ? "Overdue · " + esc(t.due) : esc(t.due || "")}${by ? " · from " + esc(by) : ""}${t.private ? " · 🔒" : ""}</span></span></label>`;
      }).join("") || '<div class="small pc-e">Nothing open 🎉</div>'}</div></div>`;
  };
  m.innerHTML = calToggle() + `<div class="pcols">${who.map(col).join("")}</div>`;
  wireCalToggle(m);
  m.querySelectorAll("[data-tk]").forEach(cb => cb.onchange = async () => {
    const t = tasks.find(x => x.id === cb.dataset.tk);
    try { const on = cb.checked; await S.setTaskDone(t, on); if (on) undoBar("Done ✓ " + t.text.slice(0, 40), () => S.setTaskDone(t, false)); } catch (e) { toast(friendly(e)); cb.checked = !cb.checked; }
  });
}
function drawTodo(m) {
  if (todoView === "people" && !(wide() && todoPeople().length)) todoView = "list";
  if (todoView === "people") return drawPeopleCols(m);
  if (todoView === "cal") return drawCal(m);
  if (listSel === "ship" && ships) return drawShip(m);
  if (listSel === "ship") listSel = "all";
  const me = S.state.me, td = S.today(), own = S.isOwner();
  // Whose list: mine, one person I may see, or everyone I may see (owner: everyone; others: the owner's grid).
  const seeable = (own ? Object.values(S.state.staff).filter(p => p.active && p.uid !== me.uid).map(p => p.uid) : Object.keys(S.state.todoSee || {}).filter(u => u !== me.uid))
    .filter(u => S.state.staff[u]).sort((a, b) => S.state.staff[a].name.localeCompare(S.state.staff[b].name));
  if (taskScope !== "mine" && taskScope !== "all" && !seeable.includes(taskScope)) taskScope = "mine";
  if (taskScope === "all" && !seeable.length) taskScope = "mine";
  let scoped = taskScope === "all" ? tasks : tasks.filter(t => t.assignee === (taskScope === "mine" ? me.uid : taskScope));
  // Portfolios (owner's own list): dreemFIRE / dreemFRUIT / Personal / Other, plus "To check" for AI-suggested ones.
  const showPf = own && taskScope === "mine";
  const pfOf = t => t.portfolio || "other";
  if (showPf && pfSel === "check") scoped = scoped.filter(t => t.pfCheck && t.status === "open");
  else if (showPf && pfSel === "fruit") scoped = scoped.filter(t => S.pfMain(pfOf(t)) === "fruit");
  else if (showPf && pfSel === "fruitgen") scoped = scoped.filter(t => pfOf(t) === "fruit");
  else if (showPf && pfSel !== "all") scoped = scoped.filter(t => pfOf(t) === pfSel);
  const toCheck = own ? tasks.filter(t => t.assignee === me.uid && t.pfCheck && t.status === "open").length : 0;
  if (listSel === "none") scoped = scoped.filter(t => !t.listId);
  else if (listSel !== "all") scoped = scoped.filter(t => t.listId === listSel);
  const listName = id => lists.find(l => l.id === id)?.name || "";
  const open = scoped.filter(t => t.status === "open").sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
  // Everyone's list: grouped by person, A–Z, each person's to-dos by due date.
  const nameOf = t => S.state.staff[t.assignee]?.name || "?";
  const openHtml = () => {
    if (taskScope !== "all") return open.map(row).join("");
    const by = {};
    open.forEach(t => (by[nameOf(t)] ||= []).push(t));
    return Object.keys(by).sort((a, b) => a.localeCompare(b)).map(n => `<div class="who-h">${esc(n)} (${by[n].length})</div>` + by[n].map(row).join("")).join("");
  };
  const done = scoped.filter(t => t.status === "done").sort((a, b) => S.tsMs(b.doneAt) - S.tsMs(a.doneAt)).slice(0, 20);
  // v32: to-dos I'm involved in (someone else responsible) – shown under my own list.
  const involvedIn = taskScope === "mine" && pfSel === "all" ? tasks.filter(t => t.status === "open" && t.assignee !== me.uid && (t.involved || []).includes(me.uid)).sort((a, b) => (a.due || "9").localeCompare(b.due || "9")) : [];
  const row = t => {
    const late = t.status === "open" && t.due && t.due < td, who = S.state.staff[t.assignee]?.name || "", by = S.state.staff[t.createdBy]?.name || "";
    const inv = (t.involved || []).map(u => u === me.uid ? "you" : (S.state.staff[u]?.name || "?").split(" ")[0]);
    return `<div class="check task ${late ? "late" : ""} ${t.status}"><input type="checkbox" data-tk="${t.id}" ${t.status === "done" ? "checked" : ""} ${S.canTick(t) ? "" : 'disabled title="Only the responsible person can tick this off"'}>
      <div style="flex:1"><div>${esc(t.text)}${S.isArea(t.portfolio) ? `<span class="tag">${esc(S.AREAS.find(a => a[0] === t.portfolio)[1])}</span>` : ""}</div>${t.approval?.state === "wait" ? `<div class="small" style="color:#8a4b0f">⏳ Waiting for ${esc((S.state.staff[S.ownerUid()]?.name || "the owner").split(" ")[0])}'s OK – for ${esc(t.approval.askName || "")}</div>` : t.approval?.state === "no" ? `<div class="small" style="color:#b4540a">✗ Not approved</div>` : ""}<div class="small">${t.listId && listSel === "all" ? `<span class="tag" style="margin:0 4px 0 0">${esc(listName(t.listId))}</span>` : ""}${t.due === td ? "Today" : late ? "Overdue · " + esc(t.due) : esc(t.due)}${t.assignee !== me.uid ? " · for " + esc(who) : ""}${t.createdBy !== me.uid ? " · from " + esc(by) : ""}${inv.length ? " · with " + esc(inv.join(", ")) : ""}${t.emailLink && (t.assignee === me.uid || S.isOwner()) ? ` · <a href="${esc(t.emailLink)}" target="_blank" rel="noopener">📧 email</a>` : ""}${t.status === "open" && t.createdBy !== t.assignee ? (t.ackAt ? ' · <span class="seen">✓ seen</span>' : ' · <span class="unseen">not seen yet</span>') : ""}</div>
        ${t.emailSummary ? `<details class="esum"><summary>📧 About the email</summary><div class="small">${esc(String(t.emailFrom || "").replace(/<.*>/, "").trim())}${t.emailSubject ? " · “" + esc(t.emailSubject) + "”" : ""}</div><div style="white-space:pre-wrap">${esc(t.emailSummary)}</div></details>` : ""}
        ${t.status === "open" && t.doneHint && S.canTick(t) ? `<div class="dhint">✅ Looks done – you replied on the email${t.doneHint.replied ? " (" + esc(t.doneHint.replied) + ")" : ""}. <button class="mini" data-dhy="${t.id}">Tick off</button>${S.isOwner() ? `<button class="mini no" data-dhn="${t.id}">Not yet</button>` : ""}</div>` : ""}</div>
      ${t.status === "open" && t.assignee === me.uid && t.createdBy !== me.uid && !t.ackAt ? `<button class="mini" data-ack="${t.id}">Got it</button>` : ""}
      ${(t.people || []).some(u => u !== me.uid) ? `<button class="mini rpl" data-rpl="${t.id}" title="Reply about this to-do">💬</button>` : ""}
      ${t.status === "open" && S.canTick(t) && !t.private ? `<button class="mini rpl" data-inv="${t.id}" title="${S.isOwner() ? "Change this to-do (words, who, date, who else)" : "Who else is involved"}">${S.isOwner() ? "✏️" : "👥"}</button>` : ""}
      ${showPf && t.status === "open" ? `<div class="pfbox ${t.pfCheck ? "chk" : ""}">${t.pfCheck ? '<span class="small">AI:</span>' : ""}<select data-pf="${t.id}" title="Portfolio">${S.PF_ALL.map(([k, l]) => `<option value="${k}" ${pfOf(t) === k ? "selected" : ""}>${l}</option>`).join("")}</select>${t.pfCheck ? `<button class="mini" data-pfok="${t.id}" title="Yes, this portfolio">✓</button>` : ""}</div>` : ""}</div>`;
  };
  const nm = u => S.state.staff[u]?.name || "?";
  // v48: to-dos family / outside people gave staff – waiting for the owner's OK.
  const appr = S.isOwner() ? tasks.filter(t => t.status === "open" && t.approval?.state === "wait") : [];
  const apprHtml = appr.length ? `<div class="sect">⏳ To-dos waiting for your OK (${appr.length})</div>` + appr.map(t => `<div class="esug"><div><b>${esc(nm(t.createdBy))}</b> wants to give <b>${esc(t.approval.askName || nm(t.approval.ask))}</b>: ${esc(t.text)}${t.due ? ` <span class="small">(by ${esc(t.due)})</span>` : ""}</div><div class="es-b"><button class="mini" data-apy="${t.id}">✓ OK – give it</button><button class="mini no" data-apn="${t.id}">✗ No</button></div></div>`).join("") : "";
  // v36: suggestions from the owner's email, waiting to be confirmed.
  // v66: quick picks on each card – the people I give to-dos to most + business, so ✓ Add needs no Change screen.
  const keyPeople = (() => { const c = {}; tasks.forEach(t => { if (t.createdBy === me.uid && t.assignee && t.assignee !== me.uid && S.state.staff[t.assignee]?.active) c[t.assignee] = (c[t.assignee] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a]).slice(0, 4); })();
  // v67: when the email came in and when the app suggested it (SAST).
  const sugWhen = s => { const f = (ms, t) => ms ? new Date(ms).toLocaleString("en-ZA", { weekday: "short", day: "numeric", month: "short", ...(t ? { hour: "2-digit", minute: "2-digit" } : {}), timeZone: "Africa/Johannesburg" }) : "";
    const em = Date.parse(s.date || "") || 0, sg = S.tsMs(s.createdAt), d = x => new Date(x + 7200000).toISOString().slice(0, 10);
    return [em ? "📨 email " + f(em, 1) : "", sg && (!em || d(sg) !== d(em)) ? "💡 suggested " + f(sg, 1) : ""].filter(Boolean).join(" · "); };
  const pickOf = s => ({ assignee: s.assignee || me.uid, portfolio: s.portfolio || "", ...(sugPick[s.id] || {}) });
  const pkPeople = s => { const p = pickOf(s); return [p.assignee, ...(p.assignee === (s.assignee || me.uid) ? s.involved || [] : [])]; };
  const quick = s => { const p = pickOf(s), ppl = [...new Set([me.uid, ...keyPeople, p.assignee])].filter(u => S.state.staff[u]);
    return `<div class="es-q">${ppl.map(u => `<button class="qk${p.assignee === u ? " on" : ""}" data-qa="${s.id}" data-u="${u}">${u === me.uid ? "Me" : esc(nm(u).split(" ")[0])}</button>`).join("")}<span class="qsep"></span>${[...S.AREAS.map(a => a[0]), "fruit", "fire", "admin"].map(k => `<button class="qk${p.portfolio === k ? " on" : ""}" data-qp="${s.id}" data-p="${k}">${esc(S.isArea(k) ? S.AREAS.find(a => a[0] === k)[1] : S.portfolioName(k))}</button>`).join("")}</div>`; };
  const mail = taskScope === "mine" && (own || me.emailTodos) && emailSugs.length ? `<div class="sect">📧 From your email – check these (${emailSugs.length})</div>` + emailSugs.slice(0, 30).map(s => `<div class="esug">
      <div class="es-t">${esc(s.text)}</div>
      ${sugWhen(s) ? `<div class="small es-w">${esc(sugWhen(s))}</div>` : ""}
      <div class="small">${esc(String(s.from || "").replace(/<.*>/, "").trim())} · “${esc(s.subject || "")}”${s.due ? " · by " + esc(s.due) : ""} · ${esc(S.portfolioName(s.portfolio))}${s.link ? ` · <a href="${esc(s.link)}" target="_blank" rel="noopener">open email</a>` : ""}</div>
      ${s.assignee && s.assignee !== me.uid ? `<div class="small">→ ${esc(nm(s.assignee))}${(s.involved || []).length ? " · with " + esc(s.involved.map(u => u === me.uid ? "you" : nm(u).split(" ")[0]).join(", ")) : ""} <span class="tag">rule</span></div>` : ""}
      ${s.summary ? `<details class="esum"><summary>Summary</summary><div style="white-space:pre-wrap">${esc(s.summary)}</div></details>` : ""}
      ${quick(s)}
      ${own && pkPeople(s).some(u => u && u !== me.uid) ? `<label class="small"><input type="checkbox" data-esf="${s.id}"> 📧 Also forward the email to ${esc(pkPeople(s).filter(u => u && u !== me.uid).map(u => nm(u).split(" ")[0]).join(", "))}</label>` : ""}
      <div class="es-b"><button class="mini" data-esa="${s.id}">✓ Add</button><button class="mini" data-esd="${s.id}" title="Already done – keep it as done">✅ Done</button><button class="mini" data-esc="${s.id}">✏️ Change</button><button class="mini no" data-esn="${s.id}">✗ No</button>${own ? `<button class="mini no" data-esv="${s.id}" title="Never make to-dos from this sender">🚫 Never from sender</button>` : ""}</div></div>`).join("") : "";
  m.innerHTML = calToggle() + apprHtml + mail + (seeable.length ? `<div class="pad" style="padding-bottom:0"><select id="sc"><option value="mine">My to-do list</option>${seeable.map(u => `<option value="${u}" ${taskScope === u ? "selected" : ""}>${esc(nm(u))}'s to-dos</option>`).join("")}<option value="all" ${taskScope === "all" ? "selected" : ""}>Everyone I can see</option></select></div>` : "") +
    (showPf ? `<div class="chips pfc"><button data-pfs="all" class="${pfSel === "all" ? "on" : ""}">All</button>${S.PORTFOLIOS.map(([k, l]) => `<button data-pfs="${k}" class="${pfSel === k || (k === "fruit" && (S.isArea(pfSel) || pfSel === "fruitgen")) ? "on" : ""}">${k === "personal" ? "🔒 " : ""}${l}</button>`).join("")}${toCheck ? `<button data-pfs="check" class="${pfSel === "check" ? "on" : ""} chk">To check (${toCheck})</button>` : ""}</div>` : "") +
    (showPf && (pfSel === "fruit" || pfSel === "fruitgen" || S.isArea(pfSel)) ? `<div class="chips pfc pfa">${[["fruit", "All dreemFRUIT"], ...S.AREAS, ["fruitgen", "General"]].map(([k, l]) => `<button data-pfs="${k}" class="${pfSel === k ? "on" : ""}">${l}</button>`).join("")}</div>` : "") +
    `<div class="chips"><button data-ls="all" class="${listSel === "all" ? "on" : ""}">All</button>${lists.map(l => `<button data-ls="${l.id}" class="${listSel === l.id ? "on" : ""}">${esc(l.name)}</button>`).join("")}<button data-ls="none" class="${listSel === "none" ? "on" : ""}">No list</button>${shipChip()}${S.canCreateGroups() ? `<button id="nl">＋ New list</button>` : ""}${S.isOwner() && lists.some(l => l.id === listSel) ? `<button id="lsh" title="Who else sees this list">👥 Share “${esc(listName(listSel))}”${(lists.find(l => l.id === listSel).shareWith || []).length ? ` (${lists.find(l => l.id === listSel).shareWith.length})` : ""}</button>` : ""}</div>` +
    `<div class="pad tdbar" style="padding-bottom:4px;padding-top:4px"><button class="btn sec" id="nt" style="margin-top:6px">＋ New to-do</button><button class="btn sec" id="tpr" title="Print this list">🖨 Print</button><button class="btn sec" id="trp" title="To-dos that come back every week or month">🔁 Repeating</button>${S.canFileIn() ? `<button class="btn sec" id="tfi" title="Photo or document to the hub's Files to sort inbox">📥 File it</button>` : ""}</div>` +
    `<div class="sect">Open (${open.length})</div>` + (openHtml() || `<div class="pad small">Nothing open. Tap a message in a chat to add it here.</div>`) +
    (involvedIn.length ? `<div class="sect">Involved – someone else is responsible (${involvedIn.length})</div>` + involvedIn.map(row).join("") : "") +
    (done.length ? `<div class="sect">Done</div>` + done.map(row).join("") : "");
  const sc = document.getElementById("sc"); if (sc) sc.onchange = () => { taskScope = sc.value; render(); };
  m.querySelectorAll("[data-pfs]").forEach(b => b.onclick = () => { pfSel = b.dataset.pfs; render(); });
  wireCalToggle(m);
  const lsh = document.getElementById("lsh"); if (lsh) lsh.onclick = () => push({ name: "listShare", tab: "todo", listId: listSel });
  const tOf = id => tasks.find(x => x.id === id);
  m.querySelectorAll("[data-apy]").forEach(b => b.onclick = async () => { b.disabled = true; try { await S.approveTask(tOf(b.dataset.apy), true); toast("Given – they have been told"); } catch (e) { toast(friendly(e)); b.disabled = false; } });
  m.querySelectorAll("[data-apn]").forEach(b => b.onclick = async () => { b.disabled = true; try { await S.approveTask(tOf(b.dataset.apn), false); toast("Not given"); } catch (e) { toast(friendly(e)); b.disabled = false; } });
  document.getElementById("trp").onclick = () => push({ name: "repeats", tab: "todo" });
  const tfi = document.getElementById("tfi"); if (tfi) tfi.onclick = () => push({ name: "fileIn", tab: "todo" });
  document.getElementById("tpr").onclick = () => printTodos(open, taskScope === "mine" ? "My to-do list" : taskScope === "all" ? "Everyone's to-dos" : (S.state.staff[taskScope]?.name || "") + "'s to-dos");
  const sugOf = id => emailSugs.find(x => x.id === id);
  m.querySelectorAll("[data-esa]").forEach(b => b.onclick = async () => {
    const s = sugOf(b.dataset.esa), fw = m.querySelector(`[data-esf="${s.id}"]`)?.checked, p = pickOf(s), inv = pkPeople(s).slice(1);
    const over = { assignee: p.assignee, portfolio: p.portfolio, involved: inv, ...(fw ? { forwardTo: [p.assignee, ...inv].filter(u => u && u !== me.uid) } : {}) };
    b.disabled = true;
    try { await S.addEmailSug(s, over); delete sugPick[s.id]; toast(p.assignee !== me.uid && !fw ? "Added for " + nm(p.assignee).split(" ")[0] : fw ? "Added – the email will be forwarded" : "Added to the to-do list"); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  m.querySelectorAll("[data-esd]").forEach(b => b.onclick = async () => { b.disabled = true; try { const s = sugOf(b.dataset.esd); await S.doneEmailSug({ ...s, portfolio: pickOf(s).portfolio }); toast("Marked done – it is under Done"); } catch (e) { toast(friendly(e)); b.disabled = false; } });
  m.querySelectorAll("[data-esv]").forEach(b => b.onclick = async () => {
    const s = sugOf(b.dataset.esv), addr = S.emailAddr(s.from);
    if (!confirm(`Never make to-dos from ${addr}? (Change it under ☰ › 📧 Email rules)`)) return;
    try { await S.addEmailRule({ from: addr, action: "never" }); await S.closeEmailSug(s, "no"); toast("Rule saved – no more to-dos from " + addr); } catch (e) { toast(friendly(e)); }
  });
  m.querySelectorAll("[data-esn]").forEach(b => b.onclick = async () => { try { await S.closeEmailSug(sugOf(b.dataset.esn), "no"); } catch (e) { toast(friendly(e)); } });
  m.querySelectorAll("[data-esc]").forEach(b => b.onclick = () => { const s = sugOf(b.dataset.esc), p = pickOf(s); push({ name: "newTask", tab: "todo", text: s.text, due: s.due || "", portfolio: p.portfolio, emailSugId: s.id, assignee: p.assignee === me.uid ? "" : p.assignee, involved: pkPeople(s).slice(1) }); });
  m.querySelectorAll("[data-qa]").forEach(b => b.onclick = () => { const s = sugOf(b.dataset.qa); sugPick[s.id] = { ...pickOf(s), assignee: b.dataset.u }; render(); });
  m.querySelectorAll("[data-qp]").forEach(b => b.onclick = () => { const s = sugOf(b.dataset.qp); sugPick[s.id] = { ...pickOf(s), portfolio: b.dataset.p }; render(); });
  m.querySelectorAll("[data-rpl]").forEach(b => b.onclick = () => replyToTask(tasks.find(x => x.id === b.dataset.rpl)));
  m.querySelectorAll("[data-dhy]").forEach(b => b.onclick = async () => { const t = tasks.find(x => x.id === b.dataset.dhy); try { await S.setTaskDone(t, true); undoBar("Done ✓ " + t.text.slice(0, 40), () => S.setTaskDone(t, false)); } catch (e) { toast(friendly(e)); } });
  m.querySelectorAll("[data-dhn]").forEach(b => b.onclick = async () => { try { await S.clearDoneHint(tasks.find(x => x.id === b.dataset.dhn)); } catch (e) { toast(friendly(e)); } });
  m.querySelectorAll("[data-inv]").forEach(b => b.onclick = () => push({ name: "involve", taskId: b.dataset.inv, tab: "todo" }));
  m.querySelectorAll("[data-pf]").forEach(sel => sel.onchange = async () => {
    try { await S.setTaskPortfolio(tasks.find(x => x.id === sel.dataset.pf), sel.value); toast("Moved to " + S.portfolioName(sel.value)); } catch (e) { toast(friendly(e)); }
  });
  m.querySelectorAll("[data-pfok]").forEach(b => b.onclick = async () => {
    const t = tasks.find(x => x.id === b.dataset.pfok);
    try { await S.setTaskPortfolio(t, t.portfolio || "other"); } catch (e) { toast(friendly(e)); }
  });
  document.getElementById("nt").onclick = () => push({ name: "newTask", tab: "todo", text: "", listId: ["all", "none"].includes(listSel) ? "" : listSel, portfolio: showPf && !["all", "check", "fruitgen"].includes(pfSel) ? pfSel : showPf && pfSel === "fruitgen" ? "fruit" : "" });
  m.querySelectorAll("[data-ls]").forEach(b => b.onclick = () => { listSel = b.dataset.ls; render(); });
  const nl = document.getElementById("nl");
  if (nl) nl.onclick = async () => {
    const name = prompt("Name of the new to-do list (e.g. Orchard, Packhouse, Workshop):");
    if (!name) return;
    try { listSel = await S.createList(name, me.companyIds?.[0]); toast("List created"); render(); } catch (e) { toast(friendly(e)); }
  };
  m.querySelectorAll("[data-ack]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await S.ackTask(tasks.find(x => x.id === b.dataset.ack)); toast("👍 Marked as seen"); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  m.querySelectorAll("[data-tk]").forEach(cb => cb.onchange = async () => {
    const t = tasks.find(x => x.id === cb.dataset.tk);
    try { const on = cb.checked; await S.setTaskDone(t, on); if (on) undoBar("Done ✓ " + t.text.slice(0, 40), () => S.setTaskDone(t, false)); } catch (e) { toast(friendly(e)); cb.checked = !cb.checked; }
  });
}
// dreemFIRE orders to ship: a separate list (not counted with the to-dos). Ticking = packed; the order drops off
// by itself once Qoblex shows it shipped (next refresh of the orders sheet).
const shipChip = () => ships ? `<button data-ls="ship" class="${listSel === "ship" ? "on" : ""}">📦 Orders to ship (${ships.filter(x => x.status === "open").length})</button>` : "";
function drawShip(m) {
  const td = S.today(), days = d => d ? Math.round((new Date(td + "T12:00:00") - new Date(d + "T12:00:00")) / 864e5) : null;
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.order).localeCompare(String(b.order), undefined, { numeric: true });
  const open = ships.filter(x => x.status === "open").sort(byDate), packed = ships.filter(x => x.status === "packed").sort(byDate);
  const row = x => {
    const n = days(x.date);
    return `<div class="check task ${x.status === "packed" ? "done" : n > 14 ? "late" : ""}"><input type="checkbox" data-sp="${x.id}" ${x.status === "packed" ? "checked" : ""}>
      <div style="flex:1"><div><b>${esc(x.order)}</b> · ${esc(x.customer)}</div>
      <div class="small">${esc(x.date)}${n !== null ? ` · ${n} day${n === 1 ? "" : "s"} old` : ""} · ${x.paid === "Paid" ? "paid" : '<span class="unseen">not paid</span>'} · ${x.invoiced === "Yes" ? "invoiced" : '<span class="unseen">not invoiced</span>'}${x.shipped === "Part" ? " · part shipped" : ""}${x.status === "packed" ? ` · <span class="seen">packed${x.packedName ? " by " + esc(x.packedName) : ""}</span>` : ""}</div></div></div>`;
  };
  m.innerHTML = `<div class="chips"><button data-ls="all">← To-dos</button>${shipChip()}</div>
    <div class="pad small" style="padding-top:4px">From the dreemFIRE orders sheet (Qoblex, ${esc(ships[0]?.sheetDate || "this morning")}). Tick when packed; ship it in Qoblex as usual – it drops off the list after the next refresh.</div>
    <div class="sect">To pack (${open.length})</div>${open.map(row).join("") || '<div class="pad small">Nothing to pack. 🎉</div>'}
    ${packed.length ? `<div class="sect">Packed – waiting to show shipped in Qoblex (${packed.length})</div>` + packed.map(row).join("") : ""}`;
  m.querySelectorAll("[data-ls]").forEach(b => b.onclick = () => { listSel = b.dataset.ls; render(); });
  m.querySelectorAll("[data-sp]").forEach(cb => cb.onchange = async () => {
    try { await S.setShipPacked(ships.find(x => x.id === cb.dataset.sp), cb.checked); if (cb.checked) toast("Packed ✓"); }
    catch (e) { toast(friendly(e)); cb.checked = !cb.checked; }
  });
}
// ---------- v50: work instructions (RDT layout: supervisor instruction + production manager check) ----------
const instrFor = j => instrs.find(i => i.status === "approved" && i.jobType && i.jobType === j.type
  && (!(i.blocks || []).length || j.allBlocks || (j.blocks || []).some(b => i.blocks.includes(String(b).toUpperCase()))));
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-pi]"); if (!b) return; e.preventDefault(); e.stopPropagation(); push({ name: "instr", id: b.dataset.pi }); }, true);
function drawInstrs() {
  const mgr = S.isManager();
  const list = instrs.slice().sort((a, b) => (a.status === b.status ? 0 : a.status === "approved" ? 1 : -1) || String(a.activity || "").localeCompare(b.activity || "") || String(a.title).localeCompare(b.title));
  h(`<header><button id="bk">←</button><h1>📘 Work instructions</h1></header><main>
    <div class="pad"><input id="iq" type="search" placeholder="Search: pruning, thinning, C6A…">${mgr ? `<button class="btn sec" id="inew" style="margin-top:8px">＋ New instruction</button>` : ""}</div>
    ${list.map(i => `<div class="row" data-io="${i.id}" data-txt="${esc([i.title, i.activity, i.ref, (i.blocks || []).join(" "), i.season].join(" ").toLowerCase())}"><div class="t"><div class="n">${esc(i.title)}${i.status !== "approved" ? ` <span class="tag" style="background:#fdf1e4;color:#8a4b0f">Draft – needs a manager's OK</span>` : ""}</div>
      <div class="s">${esc([i.activity, (i.blocks || []).join(", ") || "All blocks", i.season, i.ref].filter(Boolean).join(" · "))}</div></div></div>`).join("") || `<div class="pad small">No instructions yet.${mgr ? " Tap ＋ New instruction, or send Piet's report to Claude to draft them." : ""}</div>`}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  const iq = document.getElementById("iq");
  iq.oninput = () => { const q = iq.value.toLowerCase().trim(); document.querySelectorAll("[data-io]").forEach(r => r.hidden = !!q && !q.split(/\s+/).every(w => r.dataset.txt.includes(w))); };
  document.querySelectorAll("[data-io]").forEach(r => r.onclick = () => push({ name: "instr", id: r.dataset.io }));
  const nw = document.getElementById("inew"); if (nw) nw.onclick = () => push({ name: "instrEdit", id: "" });
}
function instrSteps(i, lang) { const a = i.stepsAf || [], e = i.stepsEn || []; return lang === "en" ? (e.length ? e : a) : (a.length ? a : e); }
async function drawInstr() {
  const i = instrs.find(x => x.id === view.id); if (!i) return history.back();
  const mgr = S.isManager(), lang = view.lang || (i.stepsAf?.length ? "af" : "en"), both = i.stepsAf?.length && i.stepsEn?.length;
  const ty = plan.types.find(t => t.id === i.jobType), bn = Object.entries(i.blockNotes || {});
  const L = lang === "af" ? { steps: "Werksbeskrywing", tools: "Gereedskap", info: "Algemene inligting", blocks: "Boorde", notes: "Per boord" } : { steps: "Operation description", tools: "Tools required", info: "General information", blocks: "Blocks", notes: "Per block" };
  h(`<header><button id="bk">←</button><h1>📘 ${esc(i.title)}</h1></header><main class="pad">
    ${i.status !== "approved" ? `<div class="dhint" style="background:#fdf1e4">Draft – supervisors only see it once a manager has approved it.${mgr ? ` <button class="mini" id="iap">✓ Approve</button>` : ""}</div>` : ""}
    ${both ? `<div class="chips" style="padding-left:0"><button data-lg="af" class="${lang === "af" ? "on" : ""}">Afrikaans</button><button data-lg="en" class="${lang === "en" ? "on" : ""}">English</button></div>` : ""}
    <div class="small">${esc([i.ref && "Ref " + i.ref, i.activity, ty?.label, i.season, "rev " + (i.revision || 1), i.source && "Source: " + i.source].filter(Boolean).join(" · "))}</div>
    <div class="small"><b>${L.blocks}:</b> ${esc((i.blocks || []).join(", ") || "All")}</div>
    ${bn.length ? `<div class="sect" style="padding-left:0">${L.notes}</div>${bn.map(([b, n]) => `<div><b>${esc(b)}</b>: ${esc(n)}</div>`).join("")}` : ""}
    <div class="sect" style="padding-left:0">${L.steps}</div><ol style="margin:0;padding-left:22px">${instrSteps(i, lang).map(s => `<li style="margin-bottom:6px">${esc(s)}</li>`).join("")}</ol>
    ${(i.tools || []).length ? `<div class="sect" style="padding-left:0">${L.tools}</div><ul style="margin:0;padding-left:22px">${i.tools.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
    ${(i.info || []).length ? `<div class="sect" style="padding-left:0">${L.info}</div><ul style="margin:0;padding-left:22px">${i.info.map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:14px">${i.status === "approved" ? `<button class="btn" id="ird" disabled>…</button>` : ""}<button class="btn sec" id="ipr">🖨 Print (instruction + check sheet)</button>
      ${mgr ? `<button class="btn sec" id="ied">✏️ Change</button>` : ""}${S.isOwner() ? `<button class="btn red" id="idl">Delete</button>` : ""}</div>
    ${mgr ? `<div class="sect" style="padding-left:0">Read by</div><div class="small" id="irl">…</div>` : ""}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.querySelectorAll("[data-lg]").forEach(b => b.onclick = () => { view.lang = b.dataset.lg; drawInstr(); });
  const ap = document.getElementById("iap"); if (ap) ap.onclick = async () => { ap.disabled = true; try { await S.approveInstruction(i); toast("Approved – supervisors can see it now"); } catch (e) { toast(friendly(e)); ap.disabled = false; } };
  const ed = document.getElementById("ied"); if (ed) ed.onclick = () => push({ name: "instrEdit", id: i.id });
  const dl = document.getElementById("idl"); if (dl) dl.onclick = async () => { if (!confirm("Delete this instruction?")) return; try { await S.deleteInstruction(i.id); history.back(); } catch (e) { toast(friendly(e)); } };
  document.getElementById("ipr").onclick = () => printInstr(i, lang);
  const rd = document.getElementById("ird");
  if (rd) { const me = await S.myInstrRead(i); const cur = me && (me.revision || 1) >= (i.revision || 1);
    rd.textContent = cur ? "✓ You have read this" : me ? "✓ I have read this new version" : "✓ I have read this"; rd.disabled = !!cur;
    rd.onclick = async () => { rd.disabled = true; try { await S.markInstrRead(i); rd.textContent = "✓ You have read this"; toast("Thank you – saved"); } catch (e) { toast(friendly(e)); rd.disabled = false; } }; }
  const rl = document.getElementById("irl");
  if (rl) { try { const r = await S.instrReadBy(i.id); rl.innerHTML = r.length ? r.map(x => `${esc(S.state.staff[x.uid]?.name || "?")} <span class="small">(${x.at?.toDate ? x.at.toDate().toLocaleDateString("en-ZA") : ""}${(x.revision || 1) < (i.revision || 1) ? ", older version" : ""})</span>`).join("<br>") : "Nobody yet."; } catch (e) { rl.textContent = ""; } }
}
function printInstr(i, lang) {
  const steps = instrSteps(i, lang), af = lang === "af", f = curFarm(), ty = plan.types.find(t => t.id === i.jobType);
  const L = af ? ["Werksinstruksie", "Werksinstruksie: Kontrole", "Verw. no", "Datum", "Boord", "Toesighouer", "Aktiwiteit", "Begin tyd", "Eind tyd", "# Mense", "Teiken", "Werksbeskrywing", "Algemene inligting", "Gereedskap", "Opmerkings", "Kontrole 1", "Kontrole 2", "Kontrole 3", "Algemene opmerking", "Produksiebestuurder"] :
    ["Work Instruction", "Work Instruction: Check", "Ref no", "Date", "Block", "Supervisor", "Activity", "Start time", "End time", "# People", "Target", "Operation description", "General information", "Tools required", "Comments", "Check 1", "Check 2", "Check 3", "General comment", "Production manager"];
  const head = `<table class="h"><tr><th>${L[2]}</th><td>${esc(i.ref || "")}</td><th>${L[3]}</th><td></td></tr><tr><th>${L[4]}</th><td>${esc((i.blocks || []).join(", ") || "")}</td><th>${L[5]}</th><td></td></tr><tr><th>${L[6]}</th><td>${esc(i.activity || ty?.label || "")}</td><th>${L[9]}</th><td></td></tr><tr><th>${L[7]}</th><td></td><th>${L[10]}</th><td></td></tr><tr><th>${L[8]}</th><td></td><th></th><td></td></tr></table>`;
  const notes = Object.entries(i.blockNotes || {});
  printOut(`<!doctype html><title>${esc(i.title)}</title><style>@page{size:A4;margin:14mm}body{font:12px system-ui;margin:0}h2{font-size:16px;margin:0 0 8px}table{border-collapse:collapse;width:100%;margin-bottom:10px}td,th{border:1px solid #888;padding:5px;text-align:left;vertical-align:top}table.h th{width:16%;background:#f1f1f1}.pg{page-break-after:always}.ln{border-bottom:1px solid #999;height:22px}.c{width:13%}</style>
    <div class="pg"><h2>${L[0]}: ${esc(f?.name || "")} – ${esc(i.title)}</h2>${head}
    <h3>${L[11]}</h3><ol>${steps.map(s => `<li>${esc(s)}</li>`).join("")}</ol>
    ${notes.length ? `<h3>${af ? "Per boord" : "Per block"}</h3>${notes.map(([b, n]) => `<div><b>${esc(b)}</b>: ${esc(n)}</div>`).join("")}` : ""}
    ${(i.info || []).length ? `<h3>${L[12]}</h3><ol>${i.info.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
    ${(i.tools || []).length ? `<h3>${L[13]}</h3><ol>${i.tools.map(s => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}
    <h3>${L[14]}</h3><div class="ln"></div><div class="ln"></div><div class="ln"></div>
    <p class="small">Rev ${i.revision || 1}${i.source ? " · " + esc(i.source) : ""}</p></div>
    <div><h2>${L[1]}: ${esc(i.title)}</h2>${head}
    <table><tr><th>${L[11]}</th><th class="c">${L[15]}</th><th class="c">${L[16]}</th><th class="c">${L[17]}</th></tr>${steps.map(s => `<tr><td>${esc(s)}</td><td></td><td></td><td></td></tr>`).join("")}</table>
    <h3>${L[18]}</h3><div class="ln"></div><div class="ln"></div><p>${L[19]}: ______________________ &nbsp; ${L[3]}: ____________</p></div>`);
}
function drawInstrEdit() {
  if (!S.isManager()) return history.back();
  const i = view.id ? instrs.find(x => x.id === view.id) : { title: "", blocks: [], stepsAf: [], stepsEn: [], tools: [], info: [], blockNotes: {} };
  if (!i) return history.back();
  const types = plan.types.filter(t => t.plan);
  const ta = (id, v, rows = 5, ph = "") => `<textarea id="${id}" rows="${rows}" placeholder="${esc(ph)}" style="width:100%;font:inherit;padding:8px;border:1px solid #ccc;border-radius:8px">${esc((v || []).join("\n"))}</textarea>`;
  h(`<header><button id="bk">←</button><h1>${view.id ? "Change instruction" : "New instruction"}</h1></header><main class="pad">
    <label>Name</label><input id="it" value="${esc(i.title)}" placeholder="e.g. Summer pruning – bearing blocks">
    <div style="display:flex;gap:8px;flex-wrap:wrap"><div style="flex:1 1 140px"><label>Ref no</label><input id="ir" value="${esc(i.ref || "")}" placeholder="e.g. SS-B1A-2026"></div>
      <div style="flex:1 1 140px"><label>Season</label><input id="is" value="${esc(i.season || "")}" placeholder="e.g. 2026/27"></div></div>
    <label>Activity</label><input id="ia" value="${esc(i.activity || "")}" placeholder="e.g. Summer prune">
    <label>Planner job type (shows 📘 on these jobs)</label>${types.length ? `<select id="iy"><option value="">–</option>${types.map(t => `<option value="${t.id}" ${t.id === i.jobType ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>` : `<input id="iy" value="${esc(i.jobType || "")}" placeholder="open the Planner once to pick from the list">`}
    <label>Blocks (comma between them; empty = all blocks)</label><input id="ib" value="${esc((i.blocks || []).join(", "))}" placeholder="e.g. B1A, F6">
    <label>Steps – Afrikaans (one per line)</label>${ta("i1", i.stepsAf, 6)}
    <label>Steps – English (one per line)</label>${ta("i2", i.stepsEn, 6)}
    <label>Per block (one per line, e.g. "C6A: about 49 shoots per tree")</label><textarea id="in" rows="4" style="width:100%;font:inherit;padding:8px;border:1px solid #ccc;border-radius:8px">${esc(Object.entries(i.blockNotes || {}).map(([b, n]) => b + ": " + n).join("\n"))}</textarea>
    <label>Tools required (one per line)</label>${ta("io", i.tools, 4, "Pruning shears + saws\nLadders\nAlcohol – disinfect\nTree sealer")}
    <label>General information (one per line)</label>${ta("ii", i.info, 3, "1 person per row")}
    <label>Source</label><input id="ic" value="${esc(i.source || "")}" placeholder="e.g. Piet – visit 05/10/2026">
    <div class="small" style="margin-top:8px">Saving makes it a draft again – a manager must approve it before supervisors see it.</div>
    <button class="btn" id="isv">Save</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("isv").onclick = async ev => {
    ev.target.disabled = true;
    const bn = {}; val("in").split("\n").forEach(l => { const m = l.match(/^\s*([^:]{1,20}):\s*(.+)$/); if (m) bn[m[1].trim().toUpperCase()] = m[2].trim().slice(0, 400); });
    try {
      const id = await S.saveInstruction({ ...i, id: view.id || "", title: val("it"), ref: val("ir"), season: val("is"), activity: val("ia"), jobType: document.getElementById("iy").value, blocks: val("ib"),
        stepsAf: val("i1"), stepsEn: val("i2"), blockNotes: bn, tools: val("io"), info: val("ii"), source: val("ic") });
      toast("Saved as a draft – a manager must approve it"); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}
// v48: owner picks who else sees a to-do list (family / outside people first). They see every to-do on it.
function drawListShare() {
  const l = lists.find(x => x.id === view.listId); if (!l || !S.isOwner()) return history.back();
  const own = S.state.user.uid, cur = l.shareWith || [];
  const ppl = Object.values(S.state.staff).filter(p => p && p.active && p.uid !== own).sort((a, b) => (a.kind === "family" ? 0 : 1) - (b.kind === "family" ? 0 : 1) || a.name.localeCompare(b.name));
  h(`<header><button id="bk">←</button><h1>Share “${esc(l.name)}”</h1></header><main class="pad">
    <div class="small">Tick who else sees every to-do on this list (and can tick them off). Family / outside people only ever see the lists you share with them.</div>
    <div class="invl" id="lsp" style="margin-top:10px">${ppl.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}" ${cur.includes(p.uid) ? "checked" : ""}>${esc(p.name)}${p.kind === "family" ? " 🏠" : ""}</label>`).join("")}</div>
    <button class="btn" id="lss">Save</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("lss").onclick = async ev => {
    ev.target.disabled = true;
    try { await S.shareList(l.id, [...document.querySelectorAll("#lsp input:checked")].map(i => i.value)); toast("Saved"); history.back(); }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}
function drawNewTask() {
  const me = S.state.me, chat = view.chatId && S.state.chats.find(c => c.id === view.chatId);
  // Anyone can be given the to-do: people in this chat first, then everyone else.
  const inChat = u => chat && chat.members.includes(u) ? 0 : 1;
  const fam = S.isFamily(), own = S.ownerUid();
  const people = Object.values(S.state.staff).filter(p => p && p.active && (!fam || me.giveTodos || p.uid === me.uid || p.uid === own)).sort((a, b) => inChat(a.uid) - inChat(b.uid) || a.name.localeCompare(b.name));
  const other = view.assignee || (chat?.type === "direct" ? chat.members.find(u => u !== me.uid) : me.uid);
  h(`<header><button id="bk">←</button><h1>New to-do</h1></header><main class="pad">
    <label>What needs to be done</label><textarea id="tt" rows="3" style="width:100%;font:inherit;padding:10px;border:1px solid #ccc;border-radius:8px">${esc(view.text || "")}</textarea>
    ${fam && me.giveTodos ? `<div class="small" style="margin-top:6px">A to-do for anyone other than you or ${esc(S.state.staff[own]?.name || "the owner")} first goes to ${esc((S.state.staff[own]?.name || "the owner").split(" ")[0])} for an OK.</div>` : ""}
    <label>Responsible – one person who owns the outcome</label><select id="ta">${people.map(p => `<option value="${p.uid}" ${p.uid === other ? "selected" : ""}>${esc(p.uid === me.uid ? "Me (" + p.name + ")" : p.name)}</option>`).join("")}</select>
    <label>Also involved (optional) – they see it, get told and can reply</label><div class="invl" id="ti">${people.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}" ${(view.involved || []).includes(p.uid) ? "checked" : ""}>${esc(p.uid === me.uid ? "Me" : p.name.split(" ")[0])}</label>`).join("")}</div>
    ${!S.isOwner() && !fam ? `<label>dreemFRUIT area (optional)</label><select id="tp"><option value="">None / not dreemFRUIT</option>${S.AREAS.map(([k, l]) => `<option value="${k}" ${view.portfolio === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}
    ${S.isOwner() ? `<label>Portfolio</label><select id="tp"><option value="">Auto (from the business)</option>${S.PF_ALL.map(([k, l]) => `<option value="${k}" ${view.portfolio === k ? "selected" : ""}>${l}${k === "personal" ? " – only you see it (your own to-dos)" : ""}</option>`).join("")}</select>` : ""}
    <label>List</label><select id="tl"><option value="">No list</option>${lists.map(l => `<option value="${l.id}" ${view.listId === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
    <label>Repeat</label><select id="rp"><option value="">Just once</option><option value="workday">Every working day</option><option value="weekly">Every week</option><option value="monthly">Every month on a date</option><option value="monthEnd">Last working day of the month</option><option value="yearly">Every year</option></select>
    <div id="rpo" hidden><div id="rpw"><label>Day</label><select id="rpd"></select></div><div id="rpm"><label>Month</label><select id="rpmo">${["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].map((x, i) => `<option value="${i + 1}">${x}</option>`).join("")}</select></div>
      <label>Put it on the to-do list how many days before?</label><input id="rpl" type="number" min="0" max="60" value="3" style="width:100%;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px">
      <div class="small">It shows on the to-do list (and gets a push) that many days before, with the due date. The next one comes after that.</div></div>
    <div id="tdw"><label>By when</label><input id="td" type="date" value="${esc(view.due || "")}" style="width:100%;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px"></div>
    ${view.emailSugId ? `<div class="check" style="padding:10px 0;border:0"><input type="checkbox" id="tfw"><label for="tfw" style="margin:0">📧 Also forward the email to the responsible / involved people (not you)</label></div>` : ""}
    <button class="btn" id="go">Add to to-do list</button><div class="err" id="e"></div>
    ${chat ? `<div class="small" style="margin-top:10px">A note is posted in the chat, and a "finished" message when it is ticked off.</div>` : ""}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  const rpS = document.getElementById("rp"), rpD = document.getElementById("rpd");
  const rpSet = () => {
    const f = rpS.value, wdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    document.getElementById("rpo").hidden = !f; document.getElementById("tdw").hidden = !!f;
    document.getElementById("rpw").hidden = !(f === "weekly" || f === "monthly" || f === "yearly");
    document.getElementById("rpm").hidden = f !== "yearly";
    const want = f === "weekly" ? wdays.map((d, i) => [i + 1, d]) : Array.from({ length: 31 }, (_, i) => [i + 1, String(i + 1)]);
    if (rpD.dataset.k !== (f === "weekly" ? "w" : "d")) { rpD.innerHTML = want.map(([v, l]) => `<option value="${v}">${l}</option>`).join(""); rpD.dataset.k = f === "weekly" ? "w" : "d"; }
    document.getElementById("go").textContent = f ? "Save repeating to-do" : "Add to to-do list";
  };
  rpS.onchange = rpSet;
  if (view.repeat) { rpS.value = "monthEnd"; rpSet(); }
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    if (rpS.value) {
      try {
        await S.addRepeat({ text: document.getElementById("tt").value, assignee: document.getElementById("ta").value, involved: [...document.querySelectorAll("#ti input:checked")].map(i => i.value),
          portfolio: document.getElementById("tp")?.value || "", listId: document.getElementById("tl").value, freq: rpS.value, day: rpD.value, month: document.getElementById("rpmo").value, lead: document.getElementById("rpl").value });
        toast("Saved – it will show on the to-do list before each due date"); history.back();
      } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
      return;
    }
    const sug = view.emailSugId && emailSugs.find(x => x.id === view.emailSugId);
    const f = { text: document.getElementById("tt").value, assignee: document.getElementById("ta").value, due: document.getElementById("td").value, listId: document.getElementById("tl").value, portfolio: document.getElementById("tp")?.value || "", involved: [...document.querySelectorAll("#ti input:checked")].map(i => i.value) };
    if (sug && document.getElementById("tfw")?.checked) f.forwardTo = [f.assignee, ...f.involved].filter(u => u && u !== me.uid);
    try { if (sug) await S.addEmailSug(sug, f); else await S.createTask({ chat, msgId: view.msgId, ...f }); if (view.sgId) S.dismissSuggestion({ id: view.sgId }).catch(() => {}); toast(fam && f.assignee !== me.uid && f.assignee !== own ? "Sent to " + (S.state.staff[own]?.name || "the owner").split(" ")[0] + " for an OK" : "Added to the to-do list"); history.back(); }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

// v31: reply about a to-do. Opens the chat it came from (or a direct chat with the other person) with the
// to-do quoted in the reply bar, like replying to a message in WhatsApp. ➤ sends it as a normal reply (with push).
async function replyToTask(t) {
  if (!t) return;
  const me = S.state.me.uid;
  const src = t.chatId && S.state.chats.find(c => c.id === t.chatId && !c.archived && (c.members.includes(me) || S.isOwner()));
  let chatId = src ? src.id : null;
  try {
    if (!chatId) {
      const other = t.createdBy !== me ? t.createdBy : t.assignee !== me ? t.assignee : (t.people || []).find(u => u !== me);
      if (!other) return toast("This to-do is only yours.");
      chatId = await S.openDirect(other);
    }
  } catch (e) { return toast(friendly(e)); }
  replyTo = { chatId, msg: { id: t.msgId || "task_" + t.id, from: t.createdBy, type: "text", text: "📌 To-do: " + t.text + (t.due ? ` (by ${t.due})` : "") } };
  editing = null;
  push({ name: "chat", id: chatId, tab: "chats" });
}

// v32: change who else is involved in a to-do (responsible person, the person who made it, or the owner).
function drawInvolve() {
  const t = tasks.find(x => x.id === view.taskId);
  if (!t) { history.back(); return; }
  const me = S.state.me.uid;
  const people = Object.values(S.state.staff).filter(p => p && p.active && p.uid !== t.assignee).sort((a, b) => a.name.localeCompare(b.name));
  // v59: the owner may also change the words, who is responsible and the date.
  const own = S.isOwner(), all = Object.values(S.state.staff).filter(p => p && p.active).sort((a, b) => a.name.localeCompare(b.name));
  h(`<header><button id="bk">←</button><h1>${own ? "Change this to-do" : "Who's involved"}</h1></header><main class="pad">
    ${own ? `<label>To-do</label><textarea id="ttx" rows="3" style="width:100%;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px">${esc(t.text)}</textarea>
    <label>Responsible – one person who owns the outcome</label><select id="tas">${all.map(p => `<option value="${p.uid}" ${p.uid === t.assignee ? "selected" : ""}>${esc(p.uid === me ? "Me (" + p.name + ")" : p.name)}</option>`).join("")}</select>
    <label>Due date (empty = no date)</label><input id="tdu" type="date" value="${esc(t.due || "")}" style="width:100%;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px">
    <div class="small" style="margin:4px 0 8px">Made by ${esc(t.createdBy === me ? "you" : S.state.staff[t.createdBy]?.name || "?")}. A new responsible person gets a notification.</div>`
    : `<div class="small" style="margin-bottom:8px">${esc(t.text)}</div>
    <div><b>Responsible:</b> ${esc(t.assignee === me ? "You" : S.state.staff[t.assignee]?.name || "?")}</div>`}
    <label>Also involved – they see it, get told and can reply, but only the responsible person ticks it off</label>
    <div class="invl" id="ti">${people.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}" ${(t.involved || []).includes(p.uid) ? "checked" : ""}>${esc(p.uid === me ? "Me" : p.name)}</label>`).join("")}</div>
    <button class="btn" id="go">Save</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    const inv = [...document.querySelectorAll("#ti input:checked")].map(i => i.value);
    try {
      if (S.isOwner()) await S.ownerEditTask(t, { text: document.getElementById("ttx").value, assignee: document.getElementById("tas").value, due: document.getElementById("tdu").value, involved: inv });
      else await S.setInvolved(t, inv);
      toast("Saved"); history.back();
    }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

// ---------- who sees whose to-dos (owner only, v29) ----------
// Rows = the person looking, columns = whose to-dos. For the owner's column you pick portfolios (never Personal);
// for everyone else one tick = all their to-dos. Everyone always sees to-dos they are part of, whatever is ticked here.
let visGrid = null, unsubVis = null;
function drawVis() {
  if (!S.isOwner()) return go({ name: "home", tab: "todo" });
  if (!unsubVis) unsubVis = S.watchTodoVis(g => { visGrid = g; if (view.name === "vis" && !visDirty) drawVis(); });
  const staff = Object.values(S.state.staff).filter(p => p.active).sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : a.name.localeCompare(b.name)));
  const ownerUid = S.state.me.uid, viewers = staff.filter(p => p.uid !== ownerUid);
  const OWN_PF = S.PORTFOLIOS.filter(([k]) => k !== "personal"), ALL = OWN_PF.map(([k]) => k);
  const g = visGrid ? JSON.parse(JSON.stringify(visGrid)) : {};
  const first = n => esc(String(n).split(" ")[0]);
  const cell = (v, col) => {
    if (v.uid === col.uid) return `<td class="na">–</td>`;
    const have = (g[v.uid] || {})[col.uid] || [];
    if (col.uid === ownerUid) return `<td class="own">${OWN_PF.map(([k, l]) => `<label title="${esc(v.name)} sees your ${l} to-dos"><input type="checkbox" data-v="${v.uid}" data-c="${col.uid}" data-p="${k}" ${have.includes(k) ? "checked" : ""}>${l.replace("dreem", "")}</label>`).join("")}</td>`;
    return `<td><input type="checkbox" data-v="${v.uid}" data-c="${col.uid}" ${have.length ? "checked" : ""} title="${esc(v.name)} sees ${esc(col.name)}'s to-dos"></td>`;
  };
  h(`<header><button id="bk">←</button><h1>Who sees whose to-dos</h1></header><main>
    <div class="pad small">Tick what each person (row) may see. Everyone always sees to-dos they are part of – ones they made, ones that are theirs and ones they are named on. Your 🔒 Personal to-dos are never shown to anyone.</div>
    <div class="visw"><table class="vis"><thead><tr><th>Can see →</th>${staff.map(c => `<th>${c.uid === ownerUid ? "You" : first(c.name)}</th>`).join("")}<th></th></tr></thead>
    <tbody>${viewers.map(v => `<tr><th>${esc(v.name)}${v.role === "manager" ? '<div class="small">manager</div>' : ""}</th>${staff.map(c => cell(v, c)).join("")}
      <td class="qk"><button class="mini" data-all="${v.uid}" title="Everyone except you">All staff</button><button class="mini" data-none="${v.uid}">None</button></td></tr>`).join("")}</tbody></table></div>
    <div class="pad"><button class="btn" id="vs">Save</button><div class="small" id="vmsg"></div></div></main>`);
  document.getElementById("bk").onclick = () => { visDirty = false; history.back(); };
  const box = document.querySelector(".vis");
  box.addEventListener("change", () => { visDirty = true; document.getElementById("vmsg").textContent = "Not saved yet"; });
  box.querySelectorAll("[data-all]").forEach(b => b.onclick = () => { box.querySelectorAll(`input[data-v="${b.dataset.all}"]:not([data-p])`).forEach(i => i.checked = true); visDirty = true; });
  box.querySelectorAll("[data-none]").forEach(b => b.onclick = () => { box.querySelectorAll(`input[data-v="${b.dataset.none}"]`).forEach(i => i.checked = false); visDirty = true; });
  document.getElementById("vs").onclick = async ev => {
    ev.target.disabled = true;
    try {
      for (const v of viewers) {
        const see = {};
        box.querySelectorAll(`input[data-v="${v.uid}"]:checked`).forEach(i => {
          const c = i.dataset.c;
          see[c] = i.dataset.p ? [...(see[c] || []), i.dataset.p] : ALL.slice();
        });
        const before = JSON.stringify(Object.keys((visGrid || {})[v.uid] || {}).sort().map(k => [k, ((visGrid[v.uid][k]) || []).slice().sort()]));
        const after = JSON.stringify(Object.keys(see).sort().map(k => [k, see[k].slice().sort()]));
        if (before !== after) await S.setTodoVis(v.uid, see);
      }
      visDirty = false; toast("Saved – it applies straight away"); drawVis();
    } catch (e) { toast(friendly(e)); ev.target.disabled = false; }
  };
}
let visDirty = false;
// v71: 📥 File it – photos / documents + a typed or spoken note → the hub's "Files to sort" inbox (owner + managers).
let fiFiles = [], fiBiz = null, fiList = [], unsubFi = null, fiRec = null, fiNote = "";
function drawFileIn() {
  if (!S.canFileIn()) return go({ name: "home", tab: "todo" });
  if (!unsubFi) unsubFi = S.watchFileIn(l => { fiList = l; if (view.name === "fileIn") fiDrawList(); });
  if (!fiBiz) fiBiz = (S.state.me.companyIds || []).includes("dreemfire") && !(S.state.me.companyIds || []).includes("dreemfruit") ? "fire" : "fruit";
  h(`<header><button id="bk">←</button><h1>📥 File it</h1></header><main class="pad">
    <div class="small">Take photos of a document (or pick files) and say what must happen with it. It goes to the hub's "Files to sort" inbox, and Claude files it by your note every day.</div>
    <label style="display:block;margin-top:10px">Which business</label>
    <div class="chips">${[["fruit", "dreemFRUIT"], ["fire", "dreemFIRE"]].map(([k, l]) => `<button data-fb="${k}" class="${fiBiz === k ? "on" : ""}">${l}</button>`).join("")}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">
      <label class="btn sec" style="margin:0">📷 Take photo<input type="file" accept="image/*" capture="environment" id="fcam" hidden></label>
      <label class="btn sec" style="margin:0">📎 Choose files<input type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.csv" id="fpick" hidden></label>
    </div>
    <div id="fthumbs" style="display:flex;flex-wrap:wrap;gap:6px"></div>
    <label style="display:block;margin-top:10px">What must happen with it?</label>
    <textarea id="fnote" rows="4" style="width:100%" placeholder="e.g. FNB loan statement – file under Finance and update the loans sheet">${esc(fiNote)}</textarea>
    <div style="display:flex;gap:8px;align-items:center;margin-top:6px"><button class="btn sec" id="fmic" style="margin:0">🎤 Speak the note</button><span class="small" id="fmics"></span></div>
    <button class="btn" id="fsend" style="margin-top:12px">Send to the hub inbox</button><div class="small" id="fmsg"></div>
    <div class="sect" style="margin-top:14px">Sent recently</div><div id="flist"></div></main>`);
  document.getElementById("bk").onclick = () => { fiStopRec(true); history.back(); };
  document.querySelectorAll("[data-fb]").forEach(b => b.onclick = () => { fiBiz = b.dataset.fb; document.querySelectorAll("[data-fb]").forEach(x => x.classList.toggle("on", x === b)); });
  const note = document.getElementById("fnote"); note.oninput = () => { fiNote = note.value; };
  const add = inp => { fiFiles.push(...inp.files); inp.value = ""; fiThumbs(); };
  document.getElementById("fcam").onchange = e => add(e.target);
  document.getElementById("fpick").onchange = e => add(e.target);
  document.getElementById("fmic").onclick = () => fiRec ? fiStopRec(false) : fiStartRec();
  document.getElementById("fsend").onclick = async ev => {
    const msg = document.getElementById("fmsg");
    if (!fiFiles.length) return toast("Take a photo or choose a file first.");
    if (!fiNote.trim()) return toast("Say what must happen with it (type or 🎤).");
    ev.target.disabled = true;
    try {
      await S.sendFileIn({ biz: fiBiz, note: fiNote, files: fiFiles }, p => { msg.textContent = `Sending… ${Math.round(p * 100)}%`; });
      fiFiles = []; fiNote = ""; toast("Sent – it will be in the hub inbox within 10 minutes"); drawFileIn();
    } catch (e) { msg.textContent = ""; toast(friendly(e)); ev.target.disabled = false; }
  };
  fiThumbs(); fiDrawList();
}
function fiThumbs() {
  const box = document.getElementById("fthumbs"); if (!box) return;
  box.innerHTML = fiFiles.map((f, i) => `<div style="position:relative;width:76px;height:76px;border:1px solid #dfe6e0;border-radius:8px;overflow:hidden;background:#f5f7f5;display:flex;align-items:center;justify-content:center;font-size:11px;text-align:center">
    ${/^image\//.test(f.type) ? `<img src="${URL.createObjectURL(f)}" style="width:100%;height:100%;object-fit:cover" alt="">` : `📄<br>${esc((f.name || "file").slice(0, 18))}`}
    <button data-frm="${i}" aria-label="Remove" style="position:absolute;top:2px;right:2px;width:22px;height:22px;border-radius:11px;border:0;background:#0009;color:#fff;padding:0">✕</button></div>`).join("")
    + (fiFiles.length ? `<div class="small" style="align-self:center">${fiFiles.length} file${fiFiles.length > 1 ? "s" : ""}</div>` : "");
  box.querySelectorAll("[data-frm]").forEach(b => b.onclick = () => { fiFiles.splice(+b.dataset.frm, 1); fiThumbs(); });
}
function fiDrawList() {
  const box = document.getElementById("flist"); if (!box) return;
  const st = x => x.status === "saved" ? "✅ In the hub inbox" : x.status === "error" ? "⚠️ " + esc(x.error || "Could not save") : "⏳ On its way to the hub";
  box.innerHTML = fiList.length ? fiList.map(x => `<div class="pad" style="border-bottom:1px solid #eef2ef;padding:8px 0">
    <div>${esc(x.note || "(no note)")}</div><div class="small">${x.biz === "fire" ? "dreemFIRE" : "dreemFRUIT"} · ${(x.files || []).length} file${(x.files || []).length === 1 ? "" : "s"} · ${st(x)}${x.at ? " · " + new Date(S.tsMs(x.at)).toLocaleString("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}</div></div>`).join("")
    : `<div class="small">Nothing sent yet.</div>`;
}
async function fiStartRec() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("This phone can't record here – type the note instead.");
  let stream; try { stream = await getMic(); } catch (e) { return toast("Microphone blocked. Allow the microphone for this app in the phone settings."); }
  const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "";
  const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
  const chunks = [], t0 = Date.now();
  // v72: measure the loudness while recording – a recording with no speech is never sent (the AI would make words up).
  let ac = null, an = null, buf = null;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); an = ac.createAnalyser(); an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an); buf = new Float32Array(an.fftSize); } catch (e) { ac = null; }
  fiRec = { mr, cancel: false, peak: ac ? 0 : 1, ac,
    lvl: ac ? setInterval(() => { an.getFloatTimeDomainData(buf); let s2 = 0; for (const v of buf) s2 += v * v; const rms = Math.sqrt(s2 / buf.length); if (fiRec && rms > fiRec.peak) fiRec.peak = rms; }, 100) : 0,
    tick: setInterval(() => { const s = document.getElementById("fmics"); if (s) s.textContent = `● Recording ${Math.round((Date.now() - t0) / 1000)} s – tap again to stop`; if (Date.now() - t0 > 120000) fiStopRec(false); }, 500) };
  const btn = document.getElementById("fmic"); if (btn) btn.textContent = "⏹ Stop";
  mr.ondataavailable = e => e.data.size && chunks.push(e.data);
  mr.onstop = async () => {
    releaseMic(); const r = fiRec; clearInterval(r?.tick); clearInterval(r?.lvl); try { r?.ac?.close(); } catch (e) {} fiRec = null;
    const b = document.getElementById("fmic"), s = document.getElementById("fmics");
    if (b) b.textContent = "🎤 Speak the note";
    if (!r || r.cancel || !chunks.length) { if (s) s.textContent = ""; return; }
    if (r.peak < 0.02) { if (s) s.textContent = "Didn't hear anything – try again closer to the phone, or type it."; return; }
    if (s) s.textContent = "Writing it down…";
    try {
      const blob = new Blob(chunks, { type: mr.mimeType || type || "audio/webm" });
      const data = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
      const out = await S.transcribeNote(data, blob.type);
      const t = String(out?.text || "").trim();
      if (!t) { if (s) s.textContent = "Didn't catch that – try again or type it."; return; }
      fiNote = (fiNote.trim() ? fiNote.trim() + " " : "") + t;
      const n = document.getElementById("fnote"); if (n) n.value = fiNote;
      if (s) s.textContent = "✓ Added – check and change it if needed.";
    } catch (e) { if (s) s.textContent = ""; toast(friendly(e)); }
  };
  mr.start();
}
function fiStopRec(cancel) { if (!fiRec) return; fiRec.cancel = cancel; try { fiRec.mr.stop(); } catch (e) {} }
// v68: who sees ALL the to-dos of each dreemFRUIT area (Field / Office / Packshed). Anyone may still give a to-do
// to an area; they then see only the ones they are part of. You (owner) always see everything.
let areaSee = null, unsubAreas = null, areaDirty = false;
function drawAreas() {
  if (!S.isOwner()) return go({ name: "home", tab: "todo" });
  if (!unsubAreas) unsubAreas = S.watchTodoAreas(g => { areaSee = g; if (view.name === "areas" && !areaDirty) drawAreas(); });
  const ppl = Object.values(S.state.staff).filter(p => p.active && p.role !== "owner" && p.kind !== "family").sort((a, b) => a.name.localeCompare(b.name));
  const g = areaSee || {};
  h(`<header><button id="bk">←</button><h1>dreemFRUIT areas</h1></header><main>
    <div class="pad small">Tick who sees <b>all</b> the to-dos in each area. Anyone can still give a to-do to any area – they then only see the ones they made or are part of. You always see everything; 🔒 private to-dos (Personal, your own email ones) stay private.</div>
    <div class="visw"><table class="vis"><thead><tr><th>Sees all →</th>${S.AREAS.map(([, l]) => `<th>${l}</th>`).join("")}</tr></thead>
    <tbody>${ppl.map(p => `<tr><th>${esc(p.name)}${p.role === "manager" ? '<div class="small">manager</div>' : ""}</th>${S.AREAS.map(([k]) => `<td><input type="checkbox" data-u="${p.uid}" data-a="${k}" ${(g[k] || []).includes(p.uid) ? "checked" : ""}></td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <div class="pad"><button class="btn" id="as">Save</button><div class="small" id="amsg"></div></div></main>`);
  document.getElementById("bk").onclick = () => { areaDirty = false; history.back(); };
  const box = document.querySelector(".vis");
  box.addEventListener("change", () => { areaDirty = true; document.getElementById("amsg").textContent = "Not saved yet"; });
  document.getElementById("as").onclick = async ev => {
    ev.target.disabled = true;
    const see = Object.fromEntries(S.AREAS.map(([k]) => [k, [...box.querySelectorAll(`input[data-a="${k}"]:checked`)].map(i => i.dataset.u)]));
    try { await S.saveTodoAreas(see); areaDirty = false; toast("Saved – it applies straight away"); drawAreas(); } catch (e) { toast(friendly(e)); ev.target.disabled = false; }
  };
}

// ---------- buy list ----------
// v41: several lists; what a person may do depends on their level on that list (S.buyLevel).
let buySel = "all", buyPermGrid = null, unsubBuyPerms = null, buyDirty = false;
function drawBuy(m) {
  const nm = u => S.state.staff[u]?.name || "";
  const day = ts => { const t = S.tsMs(ts); return t ? new Date(t).toLocaleDateString([], { day: "numeric", month: "short" }) : ""; };
  const lists = S.buyListArr().filter(l => S.buyLevel(l.id) >= 1), lname = id => S.state.buyLists?.[id]?.name || "";
  if (buySel !== "all" && !lists.some(l => l.id === buySel)) buySel = "all";
  const mine = buys.filter(x => buySel === "all" || x.listId === buySel);
  const open = mine.filter(x => x.status === "open").sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || S.tsMs(a.createdAt) - S.tsMs(b.createdAt));
  const done = mine.filter(x => x.status !== "open").sort((a, b) => S.tsMs(b.doneAt) - S.tsMs(a.doneAt)).slice(0, 40);
  const canAdd = lists.some(l => S.buyLevel(l.id) >= 2);
  const line = x => `<div style="flex:1;min-width:0"><div><b>${esc(x.what)}</b>${x.qty ? " · " + esc(x.qty) : ""}${x.urgent ? '<span class="tag urg">urgent</span>' : ""}${buySel === "all" && lists.length > 1 ? `<span class="tag">${esc(lname(x.listId))}</span>` : ""}</div>
    <div class="small">${[x.forr, x.byName || nm(x.by), day(x.createdAt), x.buyer ? "to buy: " + nm(x.buyer) : "", x.notes].filter(Boolean).map(esc).join(" · ")}</div></div>`;
  const btns = x => { const lv = S.buyLevel(x.listId); return (lv >= 3 ? `<button class="mini" data-bb="${x.id}">Bought ✓</button><button class="mini no" data-bn="${x.id}">Not needed</button>` : "") + (lv >= 4 || (x.by === S.state.user.uid && lv >= 2) ? `<button class="mini" data-be="${x.id}" title="Change">✏️</button>` : ""); };
  if (S.state.buyLists == null || S.state.buyMine == null) { m.innerHTML = `<div class="pad small">Loading…</div>`; return; }
  if (!lists.length) { m.innerHTML = `<div class="pad small">You don't have a buy list yet. Ask Leonard to give you one.</div>` + (S.isOwner() ? `<div class="pad"><button class="btn" id="bst">Set up the buy lists</button></div>` : ""); const bs = document.getElementById("bst"); if (bs) bs.onclick = () => push({ name: "buyPerms", tab: "buy" }); return; }
  m.innerHTML = (lists.length > 1 ? `<div class="chips"><button data-bl="all" class="${buySel === "all" ? "on" : ""}">All</button>${lists.map(l => { const n = buys.filter(x => x.listId === l.id && x.status === "open").length; return `<button data-bl="${l.id}" class="${buySel === l.id ? "on" : ""}">${esc(l.name)}${n ? ` (${n})` : ""}</button>`; }).join("")}${S.isOwner() ? `<button id="bpm" title="Who may use which list">⚙️</button>` : ""}</div>` : "")
    + (canAdd ? `<div class="pad" style="padding-bottom:4px"><button class="btn sec" id="nb">＋ Add something to buy</button></div>` : "")
    + `<div class="sect">Still to buy (${open.length})</div>` +
    (open.map(x => `<div class="check buy${x.urgent ? " urg" : ""}">${line(x)}<div class="bb">${btns(x)}</div></div>`).join("")
      || `<div class="pad small">Nothing on the list.${canAdd ? ' Tap ＋, or tap a message in a chat and choose "Add to buy list".' : ""}</div>`) +
    (done.length ? `<div class="sect">Done (last 14 days)</div>` + done.map(x => `<div class="check buy done">${line(x)}<div class="small" style="text-align:right;flex:none">${x.status === "bought" ? "Bought" : "Not needed"}<br>${esc(x.doneName || nm(x.doneBy))} · ${day(x.doneAt)}</div></div>`).join("") : "");
  m.querySelectorAll("[data-bl]").forEach(b => b.onclick = () => { buySel = b.dataset.bl; render(); });
  const pm = document.getElementById("bpm"); if (pm) pm.onclick = () => push({ name: "buyPerms", tab: "buy" });
  const nb = document.getElementById("nb"); if (nb) nb.onclick = () => push({ name: "newBuy", tab: "buy", text: "", listId: buySel !== "all" ? buySel : "" });
  m.querySelectorAll("[data-be]").forEach(b => b.onclick = () => push({ name: "newBuy", tab: "buy", buyId: b.dataset.be }));
  const act = (sel, op) => m.querySelectorAll(sel).forEach(b => b.onclick = async () => {
    const x = buys.find(y => y.id === (b.dataset.bb || b.dataset.bn)); if (!x) return;
    if (op === "no" && !confirm(`Take "${x.what}" off the list – not needed any more?`)) return;
    b.disabled = true;
    try { await S.setBuyDone(x, op); undoBar(op === "bought" ? "Bought ✓ " + x.what : "Taken off the list", () => S.setBuyOpen(x)); } catch (e) { toast(friendly(e)); b.disabled = false; }
  });
  act("[data-bb]", "bought"); act("[data-bn]", "no");
}
function drawNewBuy() {
  const me = S.state.me, chat = view.chatId && S.state.chats.find(c => c.id === view.chatId);
  const item = view.buyId && buys.find(x => x.id === view.buyId);
  if (view.buyId && !item) return history.back();
  const lvl = item ? S.buyLevel(item.listId) : 0, manage = lvl >= 4;
  const lists = S.buyListArr().filter(l => S.buyLevel(l.id) >= 2 || (item && l.id === item.listId));
  const pick = item ? item.listId : (view.listId && lists.some(l => l.id === view.listId) ? view.listId : lists[0]?.id);
  const people = Object.values(S.state.staff).filter(p => p && p.active).sort((a, b) => a.name.localeCompare(b.name));
  let forr = item?.forr || "";
  h(`<header><button id="bk">←</button><h1>${item ? "Change buy item" : "Add to buy list"}</h1></header><main class="pad">
    ${lists.length > 1 || item ? `<label>Which buy list</label><select id="bl" ${item && !manage ? "disabled" : ""}>${lists.map(l => `<option value="${l.id}" ${l.id === pick ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>` : ""}
    <label>What must be bought</label><input id="bw" type="text" value="${esc(item ? item.what : view.text || "")}" placeholder="e.g. hairnets, blue plasters, 20 L Cratewash">
    <label>How many</label><input id="bq" type="text" value="${esc(item?.qty || "")}" placeholder="e.g. 2 boxes">
    <label>For</label><div class="chips" style="padding:0">${BUYFOR.map(f => `<button data-f="${f}" class="${f === forr ? "on" : ""}">${f}</button>`).join("")}</div>
    <div class="check" style="padding:10px 0;border:0"><input type="checkbox" id="bu" ${item?.urgent ? "checked" : ""}><label for="bu" style="margin:0">Urgent – needed today / tomorrow</label></div>
    <label>Who buys it</label><select id="bb"><option value="">Anyone</option>${people.map(p => `<option value="${p.uid}" ${item?.buyer === p.uid ? "selected" : ""}>${esc(p.uid === me.uid ? "Me (" + p.name + ")" : p.name)}</option>`).join("")}</select>
    <label>Notes (shop, size, brand, what is left …)</label><textarea id="bn" rows="2" style="width:100%;font:inherit;padding:10px;border:1px solid #ccc;border-radius:8px">${esc(item?.notes || "")}</textarea>
    <button class="btn" id="go">${item ? "Save" : "Add to the buy list"}</button>${item ? `<button class="btn sec" id="del" style="margin-top:8px">🗑 Delete it</button>` : ""}<div class="err" id="e"></div>
    ${item ? "" : `<div class="small" style="margin-top:10px">${chat ? 'A note is posted in this chat, and a "bought" message when it is ticked off. ' : ""}The person who buys it gets a notification${chat ? "" : " (if nobody is chosen, the people who buy for that list are told about urgent items)"}.</div>`}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { forr = forr === b.dataset.f ? "" : b.dataset.f; document.querySelectorAll("[data-f]").forEach(x => x.classList.toggle("on", x.dataset.f === forr)); });
  const listOf = () => document.getElementById("bl")?.value || pick;
  if (!lists.length) { document.getElementById("e").textContent = "You may not add to any buy list – ask Leonard."; document.getElementById("go").disabled = true; }
  const del = document.getElementById("del");
  if (del) del.onclick = async () => { if (!confirm(`Delete "${item.what}" from the buy list?`)) return; try { await S.deleteBuy(item); toast("Deleted"); history.back(); } catch (e) { toast(friendly(e)); } };
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    try {
      const o = { what: val("bw"), qty: val("bq"), forr, urgent: document.getElementById("bu").checked, notes: document.getElementById("bn").value, buyer: document.getElementById("bb").value };
      if (item) { await S.updateBuy(item, { ...o, listId: manage ? listOf() : undefined }); toast("Saved"); }
      else { const bid = await S.createBuy({ chat, msgId: view.msgId, ...o, listId: listOf() }); if (chat) toast("Added to the buy list"); else undoBar("Added to the buy list", () => S.deleteBuy({ id: bid })); }
      history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}
// Owner: the buy lists (name, level for people with no tick) and a grid people × lists.
function drawBuyPerms() {
  if (!S.isOwner()) return go({ name: "home", tab: "buy" });
  if (!unsubBuyPerms) unsubBuyPerms = S.watchBuyPerms(g => { buyPermGrid = g; if (view.name === "buyPerms" && !buyDirty) drawBuyPerms(); });
  const lists = S.buyListArr(), ownerUid = S.state.me.uid;
  const staff = Object.values(S.state.staff).filter(p => p.active && p.uid !== ownerUid).sort((a, b) => a.name.localeCompare(b.name));
  const g = buyPermGrid || {};
  const opt = (sel, withDef, def) => (withDef ? `<option value="" ${sel == null ? "selected" : ""}>(${S.BUY_LEVELS.find(([n]) => n === def)?.[1] || "–"})</option>` : "") + S.BUY_LEVELS.map(([n, l]) => `<option value="${n}" ${sel === n ? "selected" : ""}>${l}</option>`).join("");
  h(`<header><button id="bk">←</button><h1>Who may use which buy list</h1></header><main>
    ${!lists.length ? `<div class="pad"><div class="small">There are no buy lists yet. This makes dreemFRUIT farm, Packshed, dreemFIRE and Personal / house, and puts everything already on the buy list on dreemFRUIT farm.</div><button class="btn" id="bst">Make the first buy lists</button></div>` : `
    <div class="pad small"><b>See</b> = sees the whole list · <b>Add</b> = also adds · <b>Buy</b> = also ticks off "Bought / Not needed" and gets the notifications · <b>Manage</b> = also changes, moves and deletes items. You always have Manage. A cell in brackets uses the list's normal level.</div>
    <div class="sect">Lists</div>
    <div class="pad">${lists.map(l => `<div class="check" style="gap:8px"><input type="text" data-ln="${l.id}" value="${esc(l.name)}" style="flex:1"><label class="small" style="margin:0">Normal level</label><select data-ld="${l.id}">${opt(l.def || 0, false)}</select></div>`).join("")}
      <div class="check" style="gap:8px"><input type="text" id="nln" placeholder="New list name, e.g. Workshop" style="flex:1"><button class="mini" id="nla">＋ Add list</button></div></div>
    <div class="sect">People</div>
    <div class="visw"><table class="vis"><thead><tr><th></th>${lists.map(l => `<th>${esc(l.name)}</th>`).join("")}</tr></thead>
    <tbody>${staff.map(p => `<tr><th>${esc(p.name)}${p.role === "manager" ? '<div class="small">manager</div>' : ""}</th>${lists.map(l => `<td><select data-pu="${p.uid}" data-pl="${l.id}">${opt((g[p.uid] || {})[l.id] ?? null, true, l.def || 0)}</select></td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <div class="pad"><button class="btn" id="bps">Save</button><div class="small" id="bmsg"></div></div>`}</main>`);
  document.getElementById("bk").onclick = () => { buyDirty = false; history.back(); };
  const st = document.getElementById("bst");
  if (st) st.onclick = async () => { st.disabled = true; try { const r = await S.buyStart(); toast(`Buy lists made – ${r.moved} items put on dreemFRUIT farm`); } catch (e) { toast(friendly(e)); st.disabled = false; } };
  if (!lists.length) return;
  const mark = () => { buyDirty = true; document.getElementById("bmsg").textContent = "Not saved yet"; };
  document.querySelector("main").addEventListener("change", mark);
  document.getElementById("nla").onclick = async () => {
    const n = val("nln"); if (!n) return;
    const id = n.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "list" + Date.now();
    if (S.state.buyLists[id]) return toast("There is already a list like that");
    try { await S.saveBuyLists({ ...S.state.buyLists, [id]: { name: n.slice(0, 40), order: lists.length + 1, def: 0 } }); toast("List added – tick who may use it"); } catch (e) { toast(friendly(e)); }
  };
  document.getElementById("bps").onclick = async ev => {
    ev.target.disabled = true;
    try {
      const nl = {};
      for (const l of lists) nl[l.id] = { name: (document.querySelector(`[data-ln="${l.id}"]`).value.trim() || l.name).slice(0, 40), order: l.order ?? 99, def: +document.querySelector(`[data-ld="${l.id}"]`).value };
      if (JSON.stringify(nl) !== JSON.stringify(Object.fromEntries(lists.map(l => [l.id, { name: l.name, order: l.order ?? 99, def: l.def || 0 }])))) await S.saveBuyLists(nl);
      for (const p of staff) {
        const o = {};
        document.querySelectorAll(`[data-pu="${p.uid}"]`).forEach(s => { if (s.value !== "") o[s.dataset.pl] = +s.value; });
        if (JSON.stringify(o) !== JSON.stringify(g[p.uid] || {})) await S.saveBuyPerms(p.uid, o);
      }
      buyDirty = false; toast("Saved – it applies straight away"); drawBuyPerms();
    } catch (e) { toast(friendly(e)); ev.target.disabled = false; }
  };
}

// ---------- personal notes ----------
// Private notes and reminders. Upcoming reminders first (soonest at the top), then the rest, newest first.
const fmtWhen = ms => new Date(ms).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
function drawNotes(m) {
  const now = Date.now(), rm = n => S.tsMs(n.remindAt);
  const up = notes.filter(n => rm(n) && n.pending).sort((a, b) => rm(a) - rm(b));
  const rest = notes.filter(n => !(rm(n) && n.pending)).sort((a, b) => S.tsMs(b.updatedAt) - S.tsMs(a.updatedAt));
  const card = n => {
    const t = rm(n), first = n.text.split("\n")[0], more = n.text.slice(first.length).trim();
    return `<div class="row note" data-n="${n.id}"><div class="t"><div class="n">${esc(first.slice(0, 120))}</div>
      ${more ? `<div class="s">${esc(more.slice(0, 140))}</div>` : ""}
      ${t ? `<div class="small ${n.pending ? (t < now ? "late" : "rem") : ""}">⏰ ${n.pending ? "" : "reminded · "}${esc(fmtWhen(t))}</div>` : ""}</div></div>`;
  };
  m.innerHTML = `<div class="pad" style="padding-bottom:4px"><button class="btn sec" id="nn">＋ New note</button>
      <div class="small" style="margin-top:6px">🔒 Only you can see your notes. Add a reminder time and your phone gets a notification then.</div></div>` +
    (up.length ? `<div class="sect">Reminders (${up.length})</div>` + up.map(card).join("") : "") +
    (rest.length ? `<div class="sect">Notes</div>` + rest.map(card).join("") : "") +
    (notes.length ? "" : `<div class="pad small">No notes yet.</div>`);
  document.getElementById("nn").onclick = () => push({ name: "note", tab: "notes" });
  m.querySelectorAll("[data-n]").forEach(r => r.onclick = () => push({ name: "note", id: r.dataset.n, tab: "notes" }));
}
function drawNote() {
  const n = view.id ? notes.find(x => x.id === view.id) : null;
  const t = n && S.tsMs(n.remindAt);
  const local = ms => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  h(`<header><button id="bk">←</button><h1>${n ? "Note" : "New note"}</h1>${n ? '<button id="del" title="Delete">🗑</button>' : ""}</header><main class="pad">
    <textarea id="nx" rows="8" style="width:100%;font:inherit;padding:10px;border:1px solid #ccc;border-radius:8px" placeholder="Write a note…">${esc(n?.text || "")}</textarea>
    <label>⏰ Remind me (optional)</label>
    <div style="display:flex;gap:8px"><input id="nr" type="datetime-local" value="${t ? local(t) : ""}" style="flex:1;padding:10px;font:inherit;border:1px solid #ccc;border-radius:8px"><button class="btn sec" id="nc" style="width:auto;margin:0">Clear</button></div>
    <div class="chips" style="padding:6px 0"><button data-q="60">In 1 hour</button><button data-q="tm8">Tomorrow 08:00</button><button data-q="mon8">Monday 08:00</button></div>
    ${n && t && !n.pending ? `<div class="small">Reminded ${esc(fmtWhen(t))}. Pick a new time to be reminded again.</div>` : ""}
    <button class="btn" id="go">Save</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  const nr = document.getElementById("nr");
  document.getElementById("nc").onclick = () => { nr.value = ""; };
  document.querySelectorAll("[data-q]").forEach(b => b.onclick = () => {
    const d = new Date(), q = b.dataset.q;
    if (q === "60") d.setTime(d.getTime() + 3600000);
    else { if (q === "tm8") d.setDate(d.getDate() + 1); else d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(8, 0, 0, 0); }
    nr.value = local(d.getTime());
  });
  const del = document.getElementById("del");
  if (del) del.onclick = async () => { if (!confirm("Delete this note?")) return; try { await S.deleteNote(n.id); toast("Note deleted"); history.back(); } catch (e) { toast(friendly(e)); } };
  document.getElementById("go").onclick = async ev => {
    if (nr.value && new Date(nr.value).getTime() < Date.now() - 60000 && !(t && local(t) === nr.value)) { document.getElementById("e").textContent = "That reminder time has already passed."; return; }
    ev.target.disabled = true;
    try {
      const same = n && t && local(t) === nr.value && !n.pending;
      await S.saveNote(n?.id, { text: document.getElementById("nx").value, remindAt: same ? null : nr.value || null, keep: same ? t : null });
      toast("Saved"); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
  if (!n) setTimeout(() => document.getElementById("nx")?.focus(), 50);
}

// ---------- new group ----------
async function drawNewGroup() {
  const me = S.state.me;
  const comps = (await S.companies()).filter(c => S.isOwner() || (me.companyIds || []).includes(c.id));
  const people = Object.values(S.state.staff).filter(p => p.active && p.uid !== me.uid).sort((a, b) => a.name.localeCompare(b.name));
  h(`<header><button id="bk">←</button><h1>New group</h1></header><main>
    <div class="pad"><label>Group name</label><input id="gn" type="text" placeholder="e.g. Packhouse QC">
    <label>Business</label><select id="gc">${comps.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></div>
    <div class="sect">Members (tick) · Admin</div>
    ${people.map(p => `<div class="check"><input type="checkbox" data-m="${p.uid}"><span style="flex:1">${esc(p.name)}</span><label class="small" style="margin:0"><input type="checkbox" data-a="${p.uid}"> admin</label></div>`).join("")}
    <div class="pad"><button class="btn" id="mk">Create group</button><div class="err" id="e"></div></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("mk").onclick = async ev => {
    const name = val("gn"); if (!name) return (document.getElementById("e").textContent = "Give the group a name.");
    const members = [...document.querySelectorAll("[data-m]:checked")].map(x => x.dataset.m);
    const admins = [...document.querySelectorAll("[data-a]:checked")].map(x => x.dataset.a);
    ev.target.disabled = true;
    try { const id = await S.createGroup({ name, companyId: document.getElementById("gc").value, memberUids: members, adminUids: admins }); go({ name: "chat", id, tab: "chats" }); }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

// ---------- group info: members and admins ----------
function drawInfo() {
  const c = S.state.chats.find(x => x.id === view.id); if (!c) return history.back();
  const canEdit = S.isChatAdmin(c), staff = S.state.staff;
  const members = c.members.map(u => staff[u]).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  const others = Object.values(staff).filter(p => p.active && !c.members.includes(p.uid)).sort((a, b) => a.name.localeCompare(b.name));
  h(`<header><button id="bk">←</button><h1>${esc(c.name)}</h1></header><main>
    ${canEdit ? `<div class="pad"><label>Group name</label><input id="gn" type="text" value="${esc(c.name)}"><button class="btn sec" id="rn">Rename</button></div>` : ""}
    <div class="sect">${members.length} members</div>
    ${members.map(p => { const adm = (c.admins || []).includes(p.uid);
      return `<div class="row"><div class="av">${esc(initials(p.name))}</div><div class="t"><div class="n">${esc(p.name)}${adm ? '<span class="tag">admin</span>' : ""}${p.role === "owner" ? '<span class="tag">owner</span>' : ""}</div></div>
      ${canEdit && p.uid !== S.state.me.uid ? `<button class="btn sec" style="width:auto;margin:0;padding:6px 10px" data-adm="${p.uid}" data-on="${adm ? 1 : 0}">${adm ? "Remove admin" : "Make admin"}</button>
      <button class="btn red" style="width:auto;margin:0;padding:6px 10px" data-rm="${p.uid}">Remove</button>` : ""}</div>`; }).join("")}
    ${canEdit && others.length ? `<div class="sect">Add people</div>` + others.map(p => `<div class="row" data-add="${p.uid}"><div class="av">＋</div><div class="t"><div class="n">${esc(p.name)}</div></div></div>`).join("") : ""}
    ${S.isOwner() ? `<div class="small pad">As owner you are admin of every group, even when you are not a member.</div>
      <div class="pad"><button class="btn ${c.archived ? "sec" : "red"}" id="arc">${c.archived ? "♻ Restore group" : "🗄 Archive group"}</button>
      <div class="small">Archiving hides the group from everyone and stops new messages. All messages, photos and to-dos are kept, and you can restore it any time.</div></div>` : ""}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  const act = async p => { try { await p; } catch (e) { toast(friendly(e)); } };
  const rn = document.getElementById("rn"); if (rn) rn.onclick = () => act(S.renameGroup(c.id, val("gn"))).then(() => toast("Renamed"));
  document.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => confirm("Remove from group?") && act(S.removeMember(c.id, b.dataset.rm)));
  document.querySelectorAll("[data-adm]").forEach(b => b.onclick = () => act(b.dataset.on === "1" ? S.removeAdmin(c.id, b.dataset.adm) : S.makeAdmin(c.id, b.dataset.adm)));
  document.querySelectorAll("[data-add]").forEach(b => b.onclick = () => act(S.addMember(c.id, b.dataset.add)));
  const arc = document.getElementById("arc");
  if (arc) arc.onclick = async () => {
    if (!c.archived && !confirm(`Archive "${c.name}"? It disappears from everyone's chats and nobody can post in it. You can restore it later.`)) return;
    try { await S.archiveGroup(c.id, !c.archived); toast(c.archived ? "Group restored" : "Group archived"); go({ name: "home", tab: "chats" }); } catch (e) { toast(friendly(e)); }
  };
}

// ---------- admin: add / edit staff ----------
async function drawAddStaff() {
  const comps = await S.companies();
  h(`<header><button id="bk">←</button><h1>Add a person</h1></header><main class="pad">
    <label>Name</label><input id="n" type="text">
    <label>Staff ID (short, no spaces – used to sign in)</label><input id="i" type="text" autocapitalize="none">
    <label>6-digit PIN</label><input id="p" type="tel" inputmode="numeric" maxlength="6">
    <label>Business</label>${comps.map(c => `<div class="check" style="padding-left:0"><input type="checkbox" data-co="${c.id}" checked> ${esc(c.name)}</div>`).join("")}
    <label>Role</label><select id="r"><option value="member">Member</option><option value="manager">Manager</option></select>
    <div class="check" style="padding-left:0"><input type="checkbox" id="cg"> Can create groups</div>
    <button class="btn" id="go">Add</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("go").onclick = async ev => {
    ev.target.disabled = true;
    try {
      await S.addStaff({ name: val("n"), staffId: val("i"), pin: val("p"), role: document.getElementById("r").value,
        canCreateGroups: document.getElementById("cg").checked, companyIds: [...document.querySelectorAll("[data-co]:checked")].map(x => x.dataset.co) });
      toast("Added. They can sign in now."); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}
async function drawEditStaff() {
  const p = S.state.staff[view.uid]; if (!p) return history.back();
  const comps = await S.companies(), own = p.role === "owner";
  h(`<header><button id="bk">←</button><h1>${esc(p.name)}</h1></header><main class="pad">
    <div class="small">Staff ID: ${esc(p.staffId)}</div>
    <label>Name</label><input id="n" type="text" value="${esc(p.name)}">
    ${p.mdDuties ? `<label>From Master Data (${esc(p.personCode || "")})</label><div class="small">${esc(p.mdDuties)}</div>` : ""}
    <label>Email address (for emails you forward to them from a to-do)</label><input id="sem" type="email" value="${esc(p.email || "")}" placeholder="name@dreemfruit.com">
    <div class="check" style="padding-left:0"><input type="checkbox" id="etd" ${p.emailTodos ? "checked" : ""}> 📧 Suggest to-dos from their company email (read from the mail vault; only they see the suggestions)</div>
    <label>Extra responsibilities (the AI gives matching to-dos to this person)</label><input id="du" type="text" maxlength="200" placeholder="e.g. Packshed, packing, QC" value="${esc(p.duties || "")}">
    <label>Business</label>${comps.map(c => `<div class="check" style="padding-left:0"><input type="checkbox" data-co="${c.id}" ${(p.companyIds || []).includes(c.id) ? "checked" : ""}> ${esc(c.name)}</div>`).join("")}
    ${own ? "" : `<label>Role</label><select id="r"><option value="member">Member</option><option value="manager" ${p.role === "manager" ? "selected" : ""}>Manager</option></select>
    <div class="check" style="padding-left:0"><input type="checkbox" id="cg" ${p.canCreateGroups ? "checked" : ""}> Can create groups</div>
    <div class="check" style="padding-left:0"><input type="checkbox" id="rpx" ${p.reports ? "checked" : ""}> Can see the team report (managers always can)</div>
    <div class="sect" style="padding-left:0">Family / outside the business</div>
    <div class="check" style="padding-left:0"><input type="checkbox" id="fam" ${p.kind === "family" ? "checked" : ""}> Family or outside person – sees only their own to-dos, the to-do lists you share with them (To-do › list › 👥 Share), the buy lists you give them, and chats. No planner, no work lists, location never shared.</div>
    <div class="check" style="padding-left:0"><input type="checkbox" id="gtd" ${p.giveTodos ? "checked" : ""}> May give to-dos to staff – each one waits for your OK</div>`}
    <button class="btn" id="sv">Save</button>
    ${own ? "" : `<button class="btn red" id="ac">${p.active ? "Deactivate (blocks sign-in)" : "Reactivate"}</button>`}
    ${own ? "" : `<label>Forgot their PIN? Set a new 6-digit PIN</label><input id="np" type="password" inputmode="numeric" maxlength="6"><button class="btn sec" id="rp">Set new PIN</button>`}
    <div class="small" style="margin-top:14px">People can also change their own PIN under ☰.</div>
    <div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("sv").onclick = async () => {
    const patch = { name: val("n"), email: val("sem").trim().toLowerCase().slice(0, 120), emailTodos: document.getElementById("etd").checked, duties: val("du").slice(0, 200), companyIds: [...document.querySelectorAll("[data-co]:checked")].map(x => x.dataset.co) };
    if (!own) { patch.role = document.getElementById("r").value; patch.canCreateGroups = document.getElementById("cg").checked; patch.reports = document.getElementById("rpx").checked; patch.kind = document.getElementById("fam").checked ? "family" : ""; patch.giveTodos = document.getElementById("gtd").checked; }
    try { await S.updateStaff(p.uid, patch); toast("Saved"); history.back(); } catch (e) { document.getElementById("e").textContent = friendly(e); }
  };
  const rp = document.getElementById("rp");
  if (rp) rp.onclick = async () => {
    const pin = val("np"); if (!/^\d{6}$/.test(pin)) return toast("The PIN must be 6 digits.");
    rp.disabled = true;
    try { await S.resetPin(p.uid, pin); toast("New PIN set – tell " + p.name); document.getElementById("np").value = ""; } catch (e) { toast(friendly(e)); }
    rp.disabled = false;
  };
  const ac = document.getElementById("ac");
  if (ac) ac.onclick = async () => { try { await S.updateStaff(p.uid, { active: !p.active }); toast("Saved"); history.back(); } catch (e) { toast(friendly(e)); } };
}

// ---------- me ----------
function drawMe() {
  const me = S.state.me;
  h(`<header><button id="bk">←</button><h1>${esc(me.name)}</h1></header><main class="pad">
    <div class="small">Staff ID: ${esc(me.staffId)} · ${esc(me.role)}</div>
    <label>New 6-digit PIN</label><input id="p" type="password" inputmode="numeric" maxlength="6">
    <button class="btn sec" id="cp">Change my PIN</button>
    ${S.isOwner() ? `<button class="btn sec" id="adm">⚙️ Admin – staff</button>` : ""}
    ${S.isOwner() ? `<div class="small" style="margin:10px 0 4px">Products on this account (staff can only use a product that is on):</div>
    <button class="btn sec" id="mchat" data-k="chat">${S.hasModule("chat") ? "💬 dreem Chat is ON – tap to switch off" : "💬 dreem Chat is OFF – tap to switch on"}</button>
    <button class="btn sec" id="mclock" data-k="clock">${S.hasModule("clock") ? "⏱ dreem Clock is ON – tap to switch off" : "⏱ dreem Clock is OFF – tap to switch on"}</button>` : ""}
    ${S.canSeeReport() ? `<button class="btn sec" id="rpt">📊 Team report</button>` : ""}
    ${S.isFamily() ? "" : `<button class="btn sec" id="ins">📘 Work instructions</button>`}
    ${S.isManager() ? `<button class="btn sec" id="voc">📖 Word list for the AI</button>` : ""}
    <button class="btn sec" id="nt">Turn on notifications</button>
    <button class="btn sec" id="snd">${soundsOn() ? "🔔 Sounds on – tap to turn off" : "🔕 Sounds off – tap to turn on"}</button>
    ${S.isOwner() ? `<button class="btn sec" id="erl">📧 Email rules – never / who is responsible</button>` : ""}
    <button class="btn sec" id="mrn">${S.state.prefs.noMorning ? "📌 Morning summary in My reminders is OFF – tap to turn on" : "📌 Morning summary in My reminders is ON – tap to turn off"}</button>
    <button class="btn sec" id="hwe">${holdWeekend() ? "⏰ Weekend messages wait for Monday 07:00 – tap to turn off" : "⏰ Weekend messages go straight away – tap to hold them for Monday 07:00"}</button>
    <button class="btn sec" id="rbk">${readBack() ? "🔊 Talk button reads back – tap to turn off" : "🔇 Talk button doesn't read back – tap to turn on"}</button>
    ${S.bgLocAvailable() ? `<button class="btn sec" id="bgl">${S.bgLocAgreed() ? "📍 Work-phone location is ON (every 15 min, 05:00–20:00) – tap for details" : "📍 Work-phone location is OFF – tap to set it up"}</button>` : ""}
    <button class="btn sec" id="sl">📍 Share my location now</button>
    <div class="small" style="margin:6px 0 10px">This is a work phone: while the app is open between 05:00 and 20:00 it shares its location with management, and managers can ask for it (see the Location Policy).</div>
    <button class="btn sec" id="up2">⟳ Update the app</button><div class="small" id="ver" style="text-align:center;margin-top:6px"></div>
    <button class="btn red" id="so">Sign out</button><div class="err" id="e"></div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  const adm = document.getElementById("adm"); if (adm) adm.onclick = () => go({ name: "home", tab: "admin" });
  const bgl = document.getElementById("bgl"); if (bgl) bgl.onclick = () => push({ name: "workLoc" });
  // v58: switch a product on or off for the whole account (owner only; the owner always keeps access).
  document.querySelectorAll("#mchat,#mclock").forEach(bt => bt.onclick = async () => {
    const k = bt.dataset.k, on = !S.hasModule(k), nm = k === "chat" ? "dreem Chat" : "dreem Clock";
    if (!on && !confirm(`Switch ${nm} off for everyone except you? Their data stays; they just can't open it until you switch it on again.`)) return;
    try { await S.setModule(k, on); toast(`${nm} ${on ? "on" : "off"}`); render(); } catch (e) { toast(friendly(e)); }
  });
  document.getElementById("cp").onclick = async () => { try { await S.changeMyPin(val("p")); toast("PIN changed"); } catch (e) { document.getElementById("e").textContent = friendly(e.code?.includes("requires-recent-login") ? { message: "Sign out and in again, then change your PIN." } : e); } };
  document.getElementById("nt").onclick = () => askNotify(true);
  const rpt = document.getElementById("rpt"); if (rpt) rpt.onclick = () => push({ name: "report" });
  const voc = document.getElementById("voc"); if (voc) voc.onclick = () => push({ name: "vocab" });
  const ins = document.getElementById("ins"); if (ins) ins.onclick = () => push({ name: "instrs" });
  document.getElementById("snd").onclick = ev => {
    const on = !soundsOn();
    try { localStorage.setItem("dc-sounds", on ? "on" : "off"); } catch (e) {}
    ev.target.textContent = on ? "🔔 Sounds on – tap to turn off" : "🔕 Sounds off – tap to turn on";
    if (on) sound("sent");
  };
  const erl = document.getElementById("erl"); if (erl) erl.onclick = () => push({ name: "emailRules", tab: view.tab });
  document.getElementById("mrn").onclick = async ev => { const off = !S.state.prefs.noMorning; try { await S.setMorningOff(off); ev.target.textContent = off ? "📌 Morning summary in My reminders is OFF – tap to turn on" : "📌 Morning summary in My reminders is ON – tap to turn off"; toast(off ? "No more morning summary message" : "Morning summary back on"); } catch (e) { toast(friendly(e)); } };
  document.getElementById("hwe").onclick = ev => { const on = !holdWeekend(); try { localStorage.setItem("dc-holdwe", on ? "on" : "off"); } catch (e) {} ev.target.textContent = on ? "⏰ Weekend messages wait for Monday 07:00 – tap to turn off" : "⏰ Weekend messages go straight away – tap to hold them for Monday 07:00"; };
  document.getElementById("rbk").onclick = ev => { const on = !readBack(); setReadBack(on); ev.target.textContent = on ? "🔊 Talk button reads back – tap to turn off" : "🔇 Talk button doesn't read back – tap to turn on"; };
  document.getElementById("sl").onclick = answerLocate;
  document.getElementById("up2").onclick = forceUpdate;
  caches.keys().then(k => { const v = k.find(x => x.startsWith("dreem-chat-")); document.getElementById("ver").textContent = v ? "Version " + v.replace("dreem-chat-", "") : ""; }).catch(() => {});
  document.getElementById("so").onclick = () => S.signOutNow();
}

// ---------- update button: fetch the newest version now ----------
async function forceUpdate() {
  if (!navigator.onLine) return toast("No signal – try again when you are online.");
  toast("Updating…");
  try {
    const r = await navigator.serviceWorker?.getRegistration();
    if (r) await r.update();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("dreem-chat-")).map(k => caches.delete(k)));
  } catch (e) { /* reload anyway */ }
  location.reload();
}

// ---------- notifications (while the app is open or in the background) ----------
// force = the person tapped "Turn on notifications": ask permission and register this phone for push.
function askNotify(force) {
  if (!force) return S.refreshPush();
  toast("Turning on notifications…");
  S.enablePush().then(() => toast("Notifications on for this phone")).catch(e => toast(e.message));
}
// Sounds (made in the app, no sound files): a soft "pop" when my message reaches the server, a two-note chime
// when a message comes in while the app is open (quieter in the chat that is open). On/off under ☰ (this phone only).
let actx = null;
const soundsOn = () => { try { return localStorage.getItem("dc-sounds") !== "off"; } catch (e) { return true; } };
document.addEventListener("pointerdown", () => {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch (e) {}
}, { capture: true });
function sound(kind) {
  if (!soundsOn() || !actx || document.hidden) return;
  try {
    const notes = kind === "sent" ? [[880, 0, 0.07, 0.12]] : kind === "here" ? [[660, 0, 0.09, 0.08]] : [[784, 0, 0.12, 0.16], [1047, 0.13, 0.16, 0.16]];
    for (const [f, at, len, vol] of notes) {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + at;
      o.type = "sine"; o.frequency.setValueAtTime(f, t);
      if (kind === "sent") o.frequency.exponentialRampToValueAtTime(f * 1.5, t + len);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(actx.destination); o.start(t); o.stop(t + len + 0.02);
    }
  } catch (e) {}
}
function notifyIncoming(chats) {
  for (const c of chats) {
    // "Away" = window hidden OR another window/app in front (on a PC a window behind Outlook still counts as visible).
    const away = document.hidden || !document.hasFocus();
    if (view.name === "chat" && view.id === c.id && !away) { sound("here"); continue; }
    sound("in");
    const who = S.state.staff[c.lastFrom]?.name || "";
    const title = c.type === "group" ? `${S.chatTitle(c)} – ${who}` : who;
    if (navigator.vibrate) navigator.vibrate(120);
    if ("Notification" in window && Notification.permission === "granted" && away) {
      navigator.serviceWorker?.ready.then(r => r.showNotification(title, { body: c.lastText, tag: c.id, icon: "icon-192.png", data: { chat: c.id } }))
        .catch(() => new Notification(title, { body: c.lastText }));
    } else if (view.name !== "chat" || view.id !== c.id) toast(`${title}: ${c.lastText}`);
  }
}
navigator.serviceWorker?.addEventListener("message", e => {
  if (!S.state.me) return;
  if (e.data?.locate) return answerLocate();
  if (e.data?.chat) push({ name: "chat", id: e.data.chat, tab: "chats" });
});
// v53: a notification tapped in the Android app
window.addEventListener("dreem-push-tap", e => {
  const d = e.detail || {};
  if (!S.state.me) return;
  if (d.type === "locate") return answerLocate();
  if (d.chatId) push({ name: "chat", id: d.chatId, tab: "chats" });
});

// ---------- location ----------
function answerLocate() {
  toast("Getting your location…");
  S.shareLocation(true).then(() => toast("📍 Location sent")).catch(e => toast(e.message));
}
// Leaflet map (loaded only when a manager opens the map). Satellite photos so blocks are easy to see.
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return loadLeaflet._p ||= new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"; js.onload = () => res(window.L); js.onerror = () => { loadLeaflet._p = null; rej(new Error("Map could not load – no signal?")); };
    document.head.appendChild(js);
  });
}
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : when(ms); };
let unsubLoc = null;
function drawMap() {
  h(`<header><button id="bk">←</button><h1>Where's everyone</h1></header>
    <div id="map"></div>
    <div class="pad" style="padding-bottom:4px"><button class="btn" id="ra">Ask everyone for their location</button></div>
    <main id="ll"></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("ra").onclick = async ev => {
    ev.target.disabled = true;
    try { const r = await S.requestLocation("all"); toast(r.pushed ? `Asked ${r.pushed} phone(s) – positions appear here as they answer` : "No phones have notifications on yet"); } catch (e) { toast(friendly(e)); }
    ev.target.disabled = false;
  };
  let map = null, layer = null, locs = [], first = true;
  const draw = () => {
    const ll = document.getElementById("ll"); if (!ll) return;
    const staff = Object.values(S.state.staff).filter(p => p.active).sort((a, b) => a.name.localeCompare(b.name));
    ll.innerHTML = staff.map(p => {
      const l = locs.find(x => x.uid === p.uid), t = l && S.tsMs(l.at), old = t && Date.now() - t > 3600000;
      return `<div class="row"><div class="av">${esc(initials(p.name))}</div><div class="t"><div class="n">${esc(p.name)}</div>
        <div class="s ${old ? "old" : ""}">${l ? `${ago(t)} · ±${l.acc} m · <a href="https://maps.google.com/?q=${l.lat},${l.lng}" target="_blank" rel="noopener">Open in Maps</a>` : "No location yet"}</div></div>
        ${p.uid === S.state.me.uid ? "" : `<button class="mini" data-rq="${p.uid}">Ask</button>`}</div>`;
    }).join("");
    ll.querySelectorAll("[data-rq]").forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { const r = await S.requestLocation(b.dataset.rq); toast(r.pushed ? "Asked – the position appears when they tap the alert" : "That phone has notifications off"); } catch (e) { toast(friendly(e)); }
    });
    if (!map || !window.L) return;
    layer.clearLayers();
    const pts = [];
    for (const l of locs) {
      const p = S.state.staff[l.uid]; if (!p || !p.active) continue;
      const t = S.tsMs(l.at), old = t && Date.now() - t > 3600000;
      L.circle([l.lat, l.lng], { radius: Math.min(l.acc || 0, 300), weight: 1, color: old ? "#999" : "#1e88e5", fillOpacity: .1 }).addTo(layer);
      L.marker([l.lat, l.lng], { icon: L.divIcon({ className: "pin" + (old ? " old" : ""), html: esc(p.name.split(" ")[0]), iconSize: null }) })
        .bindPopup(`<b>${esc(p.name)}</b><br>${ago(t)} · ±${l.acc} m`).addTo(layer);
      pts.push([l.lat, l.lng]);
    }
    if (first && pts.length) { first = false; pts.length > 1 ? map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 }) : map.setView(pts[0], 16); }
  };
  if (unsubLoc) unsubLoc();
  unsubLoc = S.watchLocations(l => { if (view.name !== "map") { unsubLoc && unsubLoc(); unsubLoc = null; return; } locs = l; draw(); });
  draw();
  loadLeaflet().then(L => {
    if (view.name !== "map") return;
    map = L.map("map", { zoomControl: true }).setView([-32.95, 19.15], 12);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Imagery © Esri" }).addTo(map);
    layer = L.layerGroup().addTo(map); draw();
  }).catch(e => { const m = document.getElementById("map"); if (m) m.innerHTML = `<div class="pad small">${esc(e.message)}</div>`; });
}

boot();

// ---------- v37: repeating to-dos ----------
let repeats = [], unsubRep = null;
function drawRepeats() {
  if (!unsubRep) unsubRep = S.watchRepeats(l => { repeats = l; if (view.name === "repeats") drawRepeats(); });
  const me = S.state.me.uid, nm = u => u === me ? "You" : S.state.staff[u]?.name || "?";
  const canEdit = r => S.isOwner() || r.createdBy === me;
  const list = repeats.slice().sort((a, b) => (b.active - a.active) || nm(a.assignee).localeCompare(nm(b.assignee)) || a.text.localeCompare(b.text));
  h(`<header><button id="bk">←</button><h1>🔁 Repeating to-dos</h1></header><main id="m">
    <div class="pad"><button class="btn" id="nr">＋ New repeating to-do</button>
    <div class="small" style="margin-top:6px">Each one is put on the person's to-do list a few days before it is due, so it is where they look every day – not only on the calendar.</div></div>
    ${list.map(r => `<div class="row" style="align-items:flex-start;${r.active ? "" : "opacity:.55"}"><div class="t"><div class="n">${esc(r.text)}</div>
      <div class="s">${esc(nm(r.assignee))} · ${esc(S.repeatWords(r))}${r.lastDue ? " · last: " + esc(r.lastDue) : ""}${r.active ? "" : " · stopped"}</div>
      ${canEdit(r) ? `<div style="margin-top:6px"><button class="mini" data-rpa="${r.id}">${r.active ? "⏸ Stop" : "▶ Start again"}</button> <button class="mini no" data-rpx="${r.id}">🗑 Delete</button></div>` : ""}</div></div>`).join("") || `<div class="pad small">No repeating to-dos yet.</div>`}</main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("nr").onclick = () => push({ name: "newTask", tab: "todo", text: "", repeat: true });
  document.querySelectorAll("[data-rpa]").forEach(b => b.onclick = async () => { const r = repeats.find(x => x.id === b.dataset.rpa); try { await S.setRepeatActive(r.id, !r.active); } catch (e) { toast(friendly(e)); } });
  document.querySelectorAll("[data-rpx]").forEach(b => b.onclick = async () => { if (!confirm("Delete this repeating to-do? To-dos already on the list stay.")) return; try { await S.deleteRepeat(b.dataset.rpx); } catch (e) { toast(friendly(e)); } });
}

// ---------- v37: word list for the AI (owner and managers) ----------
let vocab = null, unsubVoc = null;
function drawVocab() {
  if (!unsubVoc) unsubVoc = S.watchVocab(l => { const first = vocab === null; vocab = l; if (view.name === "vocab" && first) drawVocab(); });
  const items = vocab || [];
  h(`<header><button id="bk">←</button><h1>📖 Word list</h1></header><main class="pad">
    <div class="small">Words the AI keeps getting wrong when it writes down what people say (names, slang, farm or shop words). Left: what it writes or what people say. Right: what it means / how to write it. Used by the red talk button, voice notes and to-do suggestions.</div>
    <div id="vl">${items.map((x, i) => vrow(x, i)).join("")}</div>
    <button class="btn sec" id="va">＋ Add a word</button>
    <button class="btn" id="vs">Save</button><div class="err" id="e"></div></main>`);
  function vrow(x, i) { return `<div class="vrow" style="display:flex;gap:6px;margin-top:8px"><input data-vh placeholder="e.g. Natalja" value="${esc(x.heard || "")}" style="flex:1"><span style="align-self:center">=</span><input data-vm placeholder="e.g. Natasha" value="${esc(x.means || "")}" style="flex:1"><button class="mini no" data-vx="${i}" title="Remove">✕</button></div>`; }
  const wireX = () => document.querySelectorAll("[data-vx]").forEach(b => b.onclick = () => b.closest(".vrow").remove());
  wireX();
  document.getElementById("bk").onclick = () => history.back();
  document.getElementById("va").onclick = () => { document.getElementById("vl").insertAdjacentHTML("beforeend", vrow({}, Date.now())); wireX(); document.querySelector("#vl .vrow:last-child [data-vh]").focus(); };
  document.getElementById("vs").onclick = async ev => {
    const list = [...document.querySelectorAll("#vl .vrow")].map(r => ({ heard: r.querySelector("[data-vh]").value.trim().slice(0, 60), means: r.querySelector("[data-vm]").value.trim().slice(0, 80) })).filter(x => x.heard && x.means);
    ev.target.disabled = true;
    try { await S.saveVocab(list); toast("Saved – the AI uses it from now on"); history.back(); } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

// ---------- v37: team report (owner, managers, people allowed in Admin) ----------
let repPeriod = "week", repData = null;
function repRange(p) {
  const t = S.today(), d = new Date(t + "T12:00:00"), f = x => x.toLocaleDateString("en-CA");
  const dow = (d.getDay() + 6) % 7; // 0 = Monday
  if (p === "week") { const a = new Date(d); a.setDate(d.getDate() - dow); return [f(a), t]; }
  if (p === "lastweek") { const a = new Date(d); a.setDate(d.getDate() - dow - 7); const b = new Date(a); b.setDate(a.getDate() + 6); return [f(a), f(b)]; }
  if (p === "month") return [t.slice(0, 8) + "01", t];
  const a = new Date(d); a.setDate(d.getDate() - 29); return [f(a), t];
}
async function drawReport() {
  const periods = [["week", "This week"], ["lastweek", "Last week"], ["month", "This month"], ["30", "Last 30 days"]];
  h(`<header><button id="bk">←</button><h1>📊 Team report</h1></header><main id="m">
    <div class="chips">${periods.map(([k, l]) => `<button data-rp="${k}" class="${repPeriod === k ? "on" : ""}">${l}</button>`).join("")}<button id="rpp">🖨 Print</button></div>
    <div id="rpb" class="pad small">Working it out…</div></main>`);
  document.getElementById("bk").onclick = () => history.back();
  document.querySelectorAll("[data-rp]").forEach(b => b.onclick = () => { repPeriod = b.dataset.rp; repData = null; drawReport(); });
  document.getElementById("rpp").onclick = () => repData && printReport(repData);
  const [from, to] = repRange(repPeriod);
  try { if (!repData || repData.from !== from || repData.to !== to) repData = await S.teamReport(from, to); }
  catch (e) { const b = document.getElementById("rpb"); if (b) b.textContent = friendly(e); return; }
  const b = document.getElementById("rpb"); if (!b || view.name !== "report") return;
  b.className = ""; b.innerHTML = reportHtml(repData, false);
}
function reportHtml(r, forPrint) {
  const late = p => p.done ? Math.round(p.doneLate / p.done * 100) : 0;
  const flag = p => p.overdue >= 3 || p.notSeen >= 3 || (p.done >= 3 && late(p) >= 50);
  const num = (n, bad) => `<td style="text-align:right${bad ? ";color:#c62828;font-weight:600" : ""}">${n}</td>`;
  const ppl = r.people.filter(p => p.given || p.received || p.done || p.open || p.msgs || p.involvedIn);
  const tbl = `<table class="rpt"><thead><tr><th>Person</th><th>Gave others</th><th>Got from others</th><th>Involved in</th><th>Done</th><th>Done late</th><th>Avg days to finish</th><th>Open</th><th>Overdue</th><th>Not "Got it"</th><th>Messages</th></tr></thead><tbody>${ppl.map(p => `<tr><td>${flag(p) ? "⚠️ " : ""}${esc(p.name)}</td>${num(p.given)}${num(p.received)}${num(p.involvedIn)}${num(p.done)}${num(p.doneLate + (p.done ? ` (${late(p)}%)` : ""), p.done >= 3 && late(p) >= 50)}${num(p.avgDays ?? "–")}${num(p.open)}${num(p.overdue, p.overdue >= 3)}${num(p.notSeen, p.notSeen >= 3)}${num(p.msgs)}</tr>`).join("")}</tbody></table>`;
  const pairs = r.pairs.length ? `<table class="rpt"><thead><tr><th>From</th><th>To</th><th>To-dos given</th></tr></thead><tbody>${r.pairs.map(x => `<tr><td>${esc(x.from)}</td><td>${esc(x.to)}</td>${num(x.n)}</tr>`).join("")}</tbody></table>` : `<div class="small">Nobody gave anyone a to-do in this period.</div>`;
  const inv = r.involved.length ? `<table class="rpt"><thead><tr><th>Made by</th><th>Brought in</th><th>To-dos</th></tr></thead><tbody>${r.involved.map(x => `<tr><td>${esc(x.from)}</td><td>${esc(x.to)}</td>${num(x.n)}</tr>`).join("")}</tbody></table>` : `<div class="small">Nobody was brought in on someone else's to-do.</div>`;
  const od = r.people.filter(p => p.overdueList.length || p.notSeenList.length).map(p => `<h4 style="margin:12px 0 4px">${esc(p.name)}</h4>` +
    p.overdueList.map(t => `<div class="small">⏰ <b>${esc(t.due)}</b> ${esc(t.text)}${t.from ? " – from " + esc(t.from) : ""}</div>`).join("") +
    p.notSeenList.filter(t => !p.overdueList.some(o => o.text === t.text)).map(t => `<div class="small">👀 not "Got it": ${esc(t.text)}${t.from ? " – from " + esc(t.from) : ""}</div>`).join("")).join("") || `<div class="small">Nothing overdue. 👍</div>`;
  return `<div class="${forPrint ? "" : "pad"}"><div class="small">${esc(r.from)} to ${esc(r.to)}. Counts are for to-dos made or finished in this period; Open and Overdue are as of today. ⚠️ = 3+ overdue, 3+ not "Got it", or half or more finished late. Private to-dos are left out.</div>
    <h3>Each person</h3><div style="overflow-x:auto">${tbl}</div>
    <h3>Who gives to-dos to whom</h3>${pairs}
    <h3>Who brings whom in</h3>${inv}
    <h3>Overdue and not seen</h3>${od}</div>`;
}
function printReport(r) {
  printOut(`<!doctype html><html><head><title>Team report ${esc(r.from)} – ${esc(r.to)}</title><style>body{font:12px system-ui,sans-serif;margin:16px}h1{font-size:18px;margin:0 0 6px}h3{font-size:14px;margin:16px 0 6px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:3px 5px;text-align:left}th{background:#eee}.small{color:#444}@page{margin:12mm}</style></head><body><h1>dreem Team report</h1>${reportHtml(r, true)}<p style="margin-top:20px">Checked by: ____________________ &nbsp; Date: ____________</p></body></html>`);
}

// ---------- v38: Planner – home and setup screens ----------
const curFarm = () => plan.farms.find(f => f.id === planFarm) || plan.farms[0] || null;
const farmPick = () => plan.farms.length > 1 ? `<select id="pfm" style="margin-left:8px">${plan.farms.map(f => `<option value="${f.id}" ${f.id === curFarm()?.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}<option value="">All farms</option></select>` : "";
function wireFarmPick() { const e = document.getElementById("pfm"); if (e) e.onchange = () => { planFarm = e.value; render(); }; }
let planSub = null, planTodoPf = "fruit", rolledKey = "", planWeek = 0, pjobs = [], unsubPJ = null, pjFarm = null, pBlocks = [], pBlkFarm = null, planTeamSel = "mine", pjDraft = null;
// v43: per-block history (planHist, managers / "See history") and TMS hours (planActuals) for estimates, budget and reports.
let histCache = {}, histOK = false, acts = [], unsubAct = null, actFarm = null;
function histFor(f, type) {
  if (!histOK || !type) return null;
  const k = f.id + "_" + type;
  if (!(k in histCache)) { histCache[k] = null; S.planHist(f.id, type).then(h => { histCache[k] = h; if (view.tab === "plan" && !planDirty) render(); }).catch(() => {}); }
  return histCache[k];
}
function ensureActs(f, r) {
  if (!(r.history || r.report) || actFarm === f.id) return;
  if (unsubAct) unsubAct();
  actFarm = f.id; unsubAct = S.watchActuals(f.id, l => { acts = l; if (view.name === "home" && view.tab === "plan" && !planDirty) render(); });
}
function ensurePlanData(f) {
  if (pjFarm !== f.id) {
    if (unsubPJ) unsubPJ();
    pjFarm = f.id; pjobs = [];
    unsubPJ = S.watchPlanJobs(f.id, l => { pjobs = l; if (view.name === "home" && view.tab === "plan" && !planDirty) render(); });
  }
  if (pBlkFarm !== f.id) { pBlkFarm = f.id; S.planBlocks(f.id).then(b => { pBlocks = b; if (view.name === "home" && view.tab === "plan") render(); }).catch(() => {}); }
}
const typeOf = id => plan.types.find(t => t.id === id);
// v69: man-hour estimates only for job types marked "one-off" (pruning, thinning…). Picking and other jobs that go
// through a block several times get no estimate – the clocked hours (TMS) show instead.
const estOf = (j, f) => typeOf(j.type)?.oneOff ? S.planEstimate(j, plan, pBlocks, f, histFor(f, j.type)) : null;
const teamOf = (f, id) => plan.teams.find(t => t.farmId === f.id && t.id === id);
function jobName(j) {
  const t = typeOf(j.type), where = j.allBlocks ? "All blocks" : (j.blocks || []).join(", ");
  return esc(j.title || [t?.label, where].filter(Boolean).join(" · "));
}
function estText(j, f, r) {
  const e = estOf(j, f);
  const a = r.history ? S.jobActual(j, acts, f) : null;
  const act = a ? ` · TMS so far: ${Math.round(a.mh)} MH` : "";
  if (!e) return a ? act.slice(3) : "";
  if (!e.days) return r.history ? `≈ ${Math.round(e.mh)} man-hours${act}` : "";
  const d = e.days < 0.75 ? (e.hours <= 5 ? "half a day" : "about 1 day") : `about ${Math.round(e.days * 2) / 2} day${e.days >= 1.25 ? "s" : ""}`;
  const src = e.fromHist ? (e.fromHist === e.nBlocks ? "own block history" : `${e.fromHist} of ${e.nBlocks} blocks from own history`) : `${e.target} MH/ha`;
  const need = (j.len || 1) > 0 && e.left ? ` · to finish in ${j.len || 1} day${(j.len || 1) > 1 ? "s" : ""}: ${e.needPpl(j.len || 1)} people` : "";
  return r.history ? `≈ ${Math.round(e.mh)} MH (${Math.round(e.rate)} MH/ha × ${e.ha.toFixed(2)} ha, ${src}) ÷ ${e.ppl} people ÷ ${e.hpd} h = ${d}${need}${act}` : `Should take ${d}`;
}
const PROG = ["Not yet", "¼", "½", "¾", "Done"];
function weekDates(f) {
  const t = new Date(S.today() + "T12:00:00"); t.setDate(t.getDate() + (t.getDay() === 0 ? 1 : -((t.getDay() + 6) % 7)) + planWeek * 7); // Sunday shows the coming week
  const out = []; for (let i = 0; i < (f.saturday ? 6 : 5); i++) { const d = new Date(t); d.setDate(t.getDate() + i); out.push(d.toLocaleDateString("en-CA")); }
  return out;
}
const dayLabel = d => new Date(d + "T12:00:00").toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short" });

function drawPlan(m) {
  const f = curFarm();
  if (!f) {
    m.innerHTML = `<div class="pad"><h2 style="margin:0 0 6px">Planner</h2><div class="small">The planner has not been set up yet.${S.isOwner() ? " Claude loads the farm, teams, blocks and job types for you." : " Ask the owner to set it up."}</div></div>`;
    return;
  }
  ensurePlanData(f);
  const r = S.planRights(plan, f.id);
  histOK = !!(r.history || S.isManager()); ensureActs(f, r);
  if (!planSub) planSub = wide() && r.plan ? "grid" : "week";
  if (planSub === "grid" && !wide()) planSub = "week";
  healPlanDone(r);   // v70: before roll-over, so finished to-dos don't roll on
  if (r.plan) rollOver(f);
  const subs = [...(wide() && r.view ? [["grid", "Week planner"]] : []), ["week", "My week"], ["list", "Job list"], ...(r.history || r.report ? [["hours", "Hours & report"]] : []), ["setup", "Setup"], ["instr", "📘 Instructions"]];
  m.innerHTML = `<div class="pad" style="padding-bottom:0"><div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px"><h2 style="margin:0">Planner</h2>${farmPick() || `<span class="small" style="margin-left:8px">${esc(f.name)}</span>`}</div></div>
    <div class="chips">${subs.map(([k, l]) => `<button data-ps="${k}" class="${planSub === k ? "on" : ""}">${l}</button>`).join("")}</div><div id="pbody"></div>`;
  wireFarmPick();
  m.querySelectorAll("[data-ps]").forEach(b => b.onclick = () => { if (b.dataset.ps === "instr") return push({ name: "instrs" }); planSub = b.dataset.ps; render(); });
  const pb = document.getElementById("pbody");
  if (planSub === "grid") { pb.style.maxWidth = "none"; m.style.maxWidth = "none"; }
  if (planSub === "grid") drawPlanGrid(pb, f, r);
  else if (planSub === "week") drawPlanWeek(pb, f, r);
  else if (planSub === "list") drawPlanList(pb, f, r);
  else if (planSub === "hours") drawPlanHours(pb, f, r);
  else drawPlanSetup(pb, f, r);
}

// ---------- v43: Hours & report – TMS hours, Friday week report, season view ----------
let tmsDraft = null;
function drawPlanHours(pb, f, r) {
  const days = weekDates(f), from = days[0], to = days[days.length - 1], hpd = +f.hoursPerDay || 9;
  const wk = acts.filter(a => a.date >= from && a.date <= to);
  const lbl = id => typeOf(id)?.label || id;
  const jobs = pjobs.filter(j => !j.anytime && j.day && S.planDays(j, f).some(d => d >= from && d <= to) || (j.rolledFrom && j.rolledFrom <= to && j.day >= from));
  const jrows = jobs.map(j => ({ j, e: estOf(j, f), a: S.jobActual(j, acts, f) }));
  const byType = {};
  wk.forEach(a => a.rows.forEach(x => { const k = x.type || x.code, o = byType[k] ||= { k, label: x.type ? lbl(x.type) : x.code, mh: 0, blocks: new Set(), onJob: 0 }; o.mh += x.mh; if (x.block) o.blocks.add(x.block); }));
  jrows.forEach(({ a, j }) => { if (a && byType[j.type]) byType[j.type].onJob += a.mh; });
  const tRows = Object.values(byType).sort((a, b) => b.mh - a.mh), tTot = tRows.reduce((s, x) => s + x.mh, 0);
  const cur = S.seasonOf(), prev = (() => { const y = +cur.slice(0, 4) - 1; return `${y}/${String((y + 1) % 100).padStart(2, "0")}`; })();
  const haOf = c => +pBlocks.find(b => b.code === c)?.ha || 0;
  const seasonStart = cur.slice(0, 4) + "-06-01";
  const season = plan.types.filter(x => x.plan).map(x => {
    const h = histFor(f, x.id) || {};
    let curMh = 0, prevMh = 0, prevHa = 0;
    for (const [b, s] of Object.entries(h)) { const ha = haOf(b); if (s[cur]) curMh += s[cur] * ha; if (s[prev]) { prevMh += s[prev] * ha; prevHa += ha; } }
    const tms = acts.filter(a => a.date >= seasonStart).reduce((s, a) => s + a.rows.filter(y => y.type === x.id).reduce((q, y) => q + y.mh, 0), 0);
    const budget = x.target && prevHa ? x.target * prevHa : 0;
    return { x, curMh, prevMh, prevHa, tms, budget };
  }).filter(s => s.curMh || s.prevMh || s.tms).sort((a, b) => b.prevMh - a.prevMh);
  const n = v => Math.round(v).toLocaleString("en-ZA");
  pb.innerHTML = `<div class="pad">
    ${S.isManager() ? `<div style="background:#fff;border:1px solid #e1e7e2;border-radius:12px;padding:10px 12px;margin-bottom:10px">
      <b>📥 TMS hours</b> <span class="small">– the "Hours And Clocking" CSV from TMS (Brian emails it). Loading a day again replaces it.</span>
      <div style="margin-top:6px"><input type="file" id="tmsf" accept=".csv,text/csv" multiple></div>
      ${tmsDraft ? `<div class="small" style="margin-top:6px">${tmsDraft.days.map(d => `<b>${dayLabel(d.date)}</b>: ${d.people} people, ${n(d.rows.reduce((s, x) => s + x.mh, 0))} h on ${new Set(d.rows.map(x => x.code)).size} activities${d.rows.some(x => !x.type) ? ` (not matched to a job type: ${[...new Set(d.rows.filter(x => !x.type).map(x => x.code))].map(esc).join(", ")})` : ""}`).join("<br>")}</div>
        <button class="btn" id="tmss" style="margin-top:6px">Save ${tmsDraft.days.length} day${tmsDraft.days.length > 1 ? "s" : ""}</button> <button class="btn sec" id="tmsc">Cancel</button>` : ""}
      <div class="small" style="margin-top:6px">Loaded: ${acts.length ? acts.map(a => a.date).sort().slice(-8).map(dayLabel).join(", ") + (acts.length > 8 ? ` (+${acts.length - 8} earlier)` : "") : "nothing yet"}</div></div>` : ""}
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0">
      <button class="mini" id="hwp" aria-label="Previous week">‹</button><b>Week report: ${dayLabel(from)} – ${dayLabel(to)}</b><button class="mini" id="hwn" aria-label="Next week">›</button>
      <button class="mini" id="hpr" style="margin-left:auto">🖨 Print</button></div>
    <div id="hrep">
    <div class="sect" style="margin:0">Planned jobs (${jrows.length})</div>
    <table class="vis" style="width:100%;font-size:13px"><thead><tr><th style="text-align:left">Job</th><th>Team</th><th>Estimate MH</th><th>TMS MH</th><th>How far</th></tr></thead><tbody>
      ${jrows.map(({ j, e, a }) => `<tr><td style="text-align:left">${jobName(j)}${j.rolled ? ' <span class="small" style="color:#b4540a">rolled on</span>' : ""}</td><td>${esc(teamOf(f, j.team)?.name || "")}</td><td>${e ? n(e.mh) : "–"}</td><td style="${a && e && a.mh > e.mh ? "color:#b4540a;font-weight:700" : ""}">${a ? n(a.mh) : "–"}</td><td>${j.status === "done" ? "✓ Done" : PROG[j.progress || 0]}</td></tr>`).join("") || `<tr><td colspan="5" class="small">No jobs planned this week.</td></tr>`}
      ${jrows.length ? `<tr><th style="text-align:left">Total</th><th></th><th>${n(jrows.reduce((s, x) => s + (x.e?.mh || 0), 0))}</th><th>${n(jrows.reduce((s, x) => s + (x.a?.mh || 0), 0))}</th><th>${jrows.filter(x => x.j.status === "done").length} done</th></tr>` : ""}</tbody></table>
    <div class="sect">TMS hours this week by activity ${wk.length ? `(${wk.length} day${wk.length > 1 ? "s" : ""} loaded, ${n(tTot)} h)` : ""}</div>
    ${tRows.length ? `<table class="vis" style="width:100%;font-size:13px"><thead><tr><th style="text-align:left">Activity</th><th>Hours</th><th>On planned jobs</th><th style="text-align:left">Blocks</th></tr></thead><tbody>
      ${tRows.map(x => `<tr><td style="text-align:left">${esc(x.label)}</td><td>${n(x.mh)}</td><td>${x.onJob ? n(x.onJob) : "–"}</td><td style="text-align:left">${[...x.blocks].sort().map(esc).join(", ")}</td></tr>`).join("")}</tbody></table>`
      : `<div class="small">No TMS hours loaded for this week yet.</div>`}
    <div class="sect">Season ${cur} so far</div>
    <div class="small" style="margin-bottom:4px">Ledger = the Labour Ledger history (up to when it was loaded); TMS = hours loaded here since 1 June. "Normal season" = target MH/ha × the hectares the job was done on last season.</div>
    <table class="vis" style="width:100%;font-size:13px"><thead><tr><th style="text-align:left">Job type</th><th>Last season MH</th><th>Normal season MH</th><th>This season (ledger)</th><th>TMS loaded</th><th>Used</th></tr></thead><tbody>
      ${season.map(s => { const used = s.budget ? (s.curMh + s.tms) / s.budget : 0; return `<tr><td style="text-align:left">${esc(s.x.label)}</td><td>${s.prevMh ? n(s.prevMh) : "–"}</td><td>${s.budget ? n(s.budget) : "–"}</td><td>${s.curMh ? n(s.curMh) : "–"}</td><td>${s.tms ? n(s.tms) : "–"}</td><td style="${used > 1 ? "color:#b4540a;font-weight:700" : ""}">${s.budget ? Math.round(used * 100) + "%" : ""}</td></tr>`; }).join("") || `<tr><td colspan="6" class="small">Loading the history…</td></tr>`}</tbody></table>
    </div></div>`;
  document.getElementById("hwp").onclick = () => { planWeek--; render(); };
  document.getElementById("hwn").onclick = () => { planWeek++; render(); };
  document.getElementById("hpr").onclick = () => {
    printOut(`<!doctype html><title>Week report ${from}</title><style>body{font:13px system-ui;margin:20px}table{border-collapse:collapse;width:100%;margin-bottom:12px}td,th{border:1px solid #bbb;padding:4px 6px;text-align:center}.sect{font-weight:700;margin:12px 0 4px}.small{font-size:11px;color:#555}</style><h2>${esc(f.name)} – week ${dayLabel(from)} to ${dayLabel(to)}</h2>${document.getElementById("hrep").innerHTML}<p class="small">Printed ${new Date().toLocaleString("en-ZA")}</p>`);
  };
  const inp = document.getElementById("tmsf");
  if (inp) inp.onchange = async () => {
    try {
      let all = [];
      for (const file of inp.files) all = all.concat(S.parseTms(await file.text(), plan.types, pBlocks));
      if (!all.length) throw new Error("No days found in that file.");
      tmsDraft = { days: all, file: [...inp.files].map(x => x.name).join(", ") }; planDirty = true; render();
    } catch (e) { toast(friendly(e)); }
  };
  const sv = document.getElementById("tmss");
  if (sv) sv.onclick = async () => { sv.disabled = true; try { await S.saveTms(f.id, tmsDraft.days, tmsDraft.file); toast(`Saved ${tmsDraft.days.length} day(s) of TMS hours`); tmsDraft = null; planDirty = false; render(); } catch (e) { toast(friendly(e)); sv.disabled = false; } };
  const cc = document.getElementById("tmsc"); if (cc) cc.onclick = () => { tmsDraft = null; planDirty = false; render(); };
}

function drawPlanSetup(pb, f, r) {
  const teams = plan.teams.filter(t => t.farmId === f.id && t.active !== false);
  const types = plan.types.filter(t => t.plan), withT = types.filter(t => t.target);
  pb.innerHTML = `<div class="pad"><div class="small" style="margin-bottom:6px">${f.hoursPerDay || 9} h working day · Saturday ${f.saturday ? "used when work rolls over" : "off"}</div>
    <button class="btn sec" id="pt1">👥 Teams (${teams.length})</button>
    <button class="btn sec" id="pt2">🏷 Job types and targets (${types.length} · ${withT.length} with a target)</button>
    <button class="btn sec" id="pt3">🌳 Blocks</button>
    ${S.isOwner() ? `<button class="btn sec" id="pt4">🔐 Who may do what</button>` : ""}
    <div class="small" style="margin-top:10px">Your rights here: ${S.PLAN_RIGHTS.filter(([k]) => r[k]).map(([, l]) => l).join(", ") || "none"}${r.teams === "all" ? " · all teams" : r.teams?.length ? " · " + r.teams.length + " team(s)" : ""}.</div></div>`;
  document.getElementById("pt1").onclick = () => push({ name: "planTeams", tab: "plan" });
  document.getElementById("pt2").onclick = () => push({ name: "planTypes", tab: "plan" });
  document.getElementById("pt3").onclick = () => push({ name: "planBlocks", tab: "plan" });
  const p4 = document.getElementById("pt4"); if (p4) p4.onclick = () => push({ name: "planPerms", tab: "plan" });
}

function jobCard(j, f, r, opts = {}) {
  const tm = teamOf(f, j.team), canTick = r.tick && (r.teams === "all" || (r.teams || []).includes(j.team));
  const est = estText(j, f, r), named = (j.named || []).map(u => S.state.staff[u]?.name?.split(" ")[0]).filter(Boolean).join(", ");
  const sub = [tm?.name, j.people ? j.people + " people" : "", named, opts.note].filter(Boolean).join(" · ");
  return `<div class="pjob" style="background:#fff;border:1px solid #e1e7e2;border-radius:12px;padding:10px 12px;margin:0 12px 8px;${j.status === "done" ? "opacity:.6" : ""}">
    <div ${r.plan ? `data-pj="${j.id}" style="cursor:pointer"` : ""}><div style="font-weight:700">${jobName(j)}</div>${instrFor(j) ? `<button class="mini" data-pi="${instrFor(j).id}" style="margin:4px 0">📘 Instruction</button>` : ""}
    ${sub ? `<div class="small">${esc(sub)}</div>` : ""}${est ? `<div class="small" style="color:#33433a">${esc(est)}</div>` : ""}</div>
    ${canTick ? `<div role="group" aria-label="How far" style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin-top:8px">${PROG.map((l, i) => `<button class="mini" data-pp="${j.id}" data-v="${i}" style="height:38px;${(j.progress || 0) === i ? (i === 4 ? "background:#1f6b3f;color:#fff;border-color:#1f6b3f" : "background:#e3f1e6;border-color:#1f6b3f;font-weight:700") : ""}">${l}</button>`).join("")}</div>`
      : (j.progress ? `<div class="small" style="margin-top:4px">${PROG[j.progress]}</div>` : "")}</div>`;
}
function wireJobs(root) {
  root.querySelectorAll("[data-pj]").forEach(e => e.onclick = () => push({ name: "planJob", tab: "plan", jobId: e.dataset.pj }));
  root.querySelectorAll("[data-pp]").forEach(b => b.onclick = async () => {
    const j = pjobs.find(x => x.id === b.dataset.pp); if (!j) return;
    try {
      await S.setPlanProgress(j, +b.dataset.v);
      const t = j.todoId && tasks.find(x => x.id === j.todoId);
      if (t && (+b.dataset.v === 4) !== (t.status === "done")) await S.setTaskDone(t, +b.dataset.v === 4).catch(() => {});
    } catch (e) { toast(friendly(e)); }
  });
}

function drawPlanWeek(pb, f, r) {
  const today = S.today(), days = weekDates(f);
  const all = plan.teams.filter(t => t.farmId === f.id && t.active !== false);
  const mine = r.teams === "all" ? all : all.filter(t => (r.teams || []).includes(t.id));
  const shown = planTeamSel === "mine" ? mine.map(t => t.id) : [planTeamSel];
  const inTeams = j => shown.includes(j.team) || (!j.team && planTeamSel === "mine" && r.teams === "all");
  const jobs = pjobs.filter(inTeams);
  const onDay = d => jobs.filter(j => !j.anytime && S.planDays(j, f).includes(d));
  // Not finished and past its last day: shows on today ("rolled on") until ticked Done.
  const late = jobs.filter(j => j.status !== "done" && !j.anytime && j.day && (S.planDays(j, f).slice(-1)[0] || j.day) < today);
  const any = jobs.filter(j => j.anytime && j.status !== "done");
  let html = `<div class="pad" style="display:flex;align-items:center;gap:8px;padding-bottom:6px">
      <button class="mini" id="pwp" aria-label="Previous week">‹</button><b style="flex:1;text-align:center">${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}</b><button class="mini" id="pwn" aria-label="Next week">›</button></div>
    <div class="pad" style="padding-top:0"><select id="pts" aria-label="Team"><option value="mine">${r.teams === "all" ? "All teams" : "My teams"}</option>${mine.map(t => `<option value="${t.id}" ${planTeamSel === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>`;
  for (const d of days) {
    const list = onDay(d), isT = d === today, extra = isT ? late.filter(j => !list.includes(j)) : [];
    if (!list.length && !extra.length && !isT) continue;
    html += `<div class="sect">${dayLabel(d)}${isT ? " · today" : ""}</div>`;
    html += list.map(j => jobCard(j, f, r)).join("") + extra.map(j => jobCard(j, f, r, { note: "rolled on – not finished" })).join("");
    if (!list.length && !extra.length) html += `<div class="pad small">Nothing planned today.</div>`;
  }
  if (!days.some(d => onDay(d).length)) html += `<div class="pad small">Nothing planned this week yet.${r.add ? " Add jobs on the Job list, or plan one below." : ""}</div>`;
  html += `<div class="sect">This week – no set day (${any.length})</div>` + (any.map(j => jobCard(j, f, r)).join("") || `<div class="pad small">Nothing for this week without a day.</div>`);
  if (r.add) html += `<div class="pad"><button class="btn" id="pnj">＋ Plan a job</button></div>`;
  pb.innerHTML = html;
  document.getElementById("pwp").onclick = () => { planWeek--; render(); };
  document.getElementById("pwn").onclick = () => { planWeek++; render(); };
  document.getElementById("pts").onchange = e => { planTeamSel = e.target.value; render(); };
  const nj = document.getElementById("pnj"); if (nj) nj.onclick = () => push({ name: "planJob", tab: "plan", jobId: "", team: planTeamSel === "mine" ? (mine.length === 1 ? mine[0].id : "") : planTeamSel, day: days.includes(today) ? today : days[0] });
  wireJobs(pb);
}

let pRec = null;
function drawPlanList(pb, f, r) {
  const open = pjobs.filter(j => j.status !== "done");
  const undated = open.filter(j => !j.day && !j.anytime).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  const any = open.filter(j => j.anytime);
  pb.innerHTML = (r.add ? `<div class="pad">
      <div class="small" style="margin-bottom:6px">Say or type every job you see on the drive-around. They wait here until you put them on a team and a day.</div>
      <textarea id="pjt" rows="3" placeholder="e.g. summer prune C6a and C6b, fix fence at G8, fertilise replants all blocks when there is time" style="width:100%;box-sizing:border-box;font:inherit;padding:10px;border:1px solid #ccc;border-radius:8px"></textarea>
      <div style="display:flex;gap:8px;margin-top:6px"><button class="btn" id="pja" style="flex:1;margin:0">Add jobs</button><button class="btn red" id="pjr" style="flex:0 0 auto;margin:0;min-width:110px">${pRec ? "■ Stop" : "● Record"}</button></div>
      <div class="small" id="pjm" style="margin-top:6px"></div></div>` : "") +
    `<div class="sect">Not on a day yet (${undated.length})</div>` + (undated.map(j => jobCard(j, f, r)).join("") || `<div class="pad small">Nothing waiting.</div>`) +
    `<div class="sect">This week – no set day (${any.length})</div>` + (any.map(j => jobCard(j, f, r)).join("") || `<div class="pad small">Nothing for this week without a day.</div>`);
  wireJobs(pb);
  if (!r.add) return;
  const msg = t => { const e = document.getElementById("pjm"); if (e) e.textContent = t; };
  const ta = document.getElementById("pjt"); ta.addEventListener("input", () => { planDirty = !!ta.value; });
  document.getElementById("pja").onclick = async ev => {
    const text = ta.value.trim(); if (!text) return ta.focus();
    ev.target.disabled = true; msg("Reading your jobs…");
    try { const res = await S.planParse(f.id, { text }); planDirty = false; pjDraft = { jobs: res.jobs, transcript: res.transcript, source: "typed", raw: text }; push({ name: "planAdd", tab: "plan" }); }
    catch (e) { msg(friendly(e)); ev.target.disabled = false; }
  };
  document.getElementById("pjr").onclick = async ev => {
    if (pRec) { pRec.mr.stop(); return; }
    let stream; try { stream = await getMic(); } catch (e) { return msg("Microphone blocked – allow it in the phone settings."); }
    const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find(t => MediaRecorder.isTypeSupported(t)) || "";
    const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
    const chunks = [], t0 = Date.now();
    pRec = { mr }; ev.target.textContent = "■ Stop"; msg("Listening… say the jobs, then tap Stop.");
    const cap = setTimeout(() => mr.state === "recording" && mr.stop(), 180000);
    mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    mr.onstop = async () => {
      clearTimeout(cap); releaseMic(); pRec = null;
      const b = document.getElementById("pjr"); if (b) b.textContent = "● Record";
      if (!chunks.length || Date.now() - t0 < 1200) return msg("That was too short – try again.");
      msg("Working out the jobs…");
      const blob = new Blob(chunks, { type: mr.mimeType || type || "audio/webm" });
      const b64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.readAsDataURL(blob); });
      try { const res = await S.planParse(f.id, { audio: b64, mime: blob.type }); pjDraft = { jobs: res.jobs, transcript: res.transcript, source: "voice" }; push({ name: "planAdd", tab: "plan" }); }
      catch (e) { msg(friendly(e)); }
    };
    mr.start(1000);
  };
}

function drawPlanAdd() {
  const f = curFarm(); if (!f || !pjDraft) return history.back();
  const teams = plan.teams.filter(t => t.farmId === f.id && t.active !== false), types = plan.types.filter(t => t.plan).sort(typeSort);
  const jobs = pjDraft.jobs.length ? pjDraft.jobs : [{ title: pjDraft.raw || pjDraft.transcript || "", type: "", blocks: [], allBlocks: false, team: "", day: "", anytime: false }];
  h(`${planHead("Check the jobs")}<main class="pad" id="ptm">
    ${pjDraft.transcript ? `<div class="small" style="margin-bottom:8px"><b>${pjDraft.source === "voice" ? "Heard" : "Read"}:</b> ${esc(pjDraft.transcript)}</div>` : ""}
    <div id="pal">${jobs.map((j, i) => `<div class="padd" data-i="${i}" style="border:1px solid #e1e7e2;border-radius:12px;padding:10px;margin-bottom:10px;background:#fff">
      <label class="small"><input type="checkbox" data-k="on" checked> Add this job</label>
      <input data-k="title" value="${esc(j.title)}" style="width:100%;box-sizing:border-box;margin:6px 0" aria-label="Job">
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <select data-k="type" aria-label="Job type"><option value="">Job type…</option>${types.map(t => `<option value="${t.id}" ${t.id === j.type ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>
        <select data-k="team" aria-label="Team"><option value="">Team…</option>${teams.map(t => `<option value="${t.id}" ${t.id === j.team ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
        <input data-k="day" type="date" value="${esc(j.day || "")}" aria-label="Day">
      </div>
      <input data-k="blocks" value="${esc(j.allBlocks ? "All blocks" : (j.blocks || []).join(", "))}" placeholder="Blocks, e.g. C6a, C6b – or All blocks" style="width:100%;box-sizing:border-box;margin-top:6px" aria-label="Blocks">
      <label class="small" style="display:block;margin-top:6px"><input type="checkbox" data-k="anytime" ${j.anytime ? "checked" : ""}> This week – no set day</label></div>`).join("")}</div>
    <button class="btn" id="pas">Save jobs</button><div class="err" id="e"></div></main>`);
  planBack(); dirtyOn(document.getElementById("ptm"));
  const codes = Object.fromEntries(pBlocks.map(b => [b.code.toLowerCase(), b.code]));
  document.getElementById("pas").onclick = async ev => {
    ev.target.disabled = true;
    try {
      let n = 0;
      for (const c of document.querySelectorAll(".padd")) {
        const g = k => c.querySelector(`[data-k=${k}]`); if (!g("on").checked) continue;
        const bt = g("blocks").value.trim(), allB = /^all\b|alle\b/i.test(bt);
        const blocks = allB ? [] : bt.split(/[,\s]+/).map(x => codes[x.toLowerCase()]).filter(Boolean);
        const team = g("team").value, tm = teamOf(f, team), type = g("type").value;
        const j = { farmId: f.id, title: g("title").value, type, team, day: g("day").value, anytime: g("anytime").checked, blocks, allBlocks: allB, people: tm?.people || 0, source: pjDraft.source };
        const e = estOf(j, f); j.len = e?.days ? Math.max(1, Math.ceil(e.days - 0.1)) : 1;
        await S.savePlanJob(j); n++;
      }
      planDirty = false; pjDraft = null; toast(n ? `Saved ${n} job${n > 1 ? "s" : ""}` : "Nothing saved"); planSub = "list"; history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

function drawPlanJob() {
  const f = curFarm(); if (!f) return history.back();
  const r = S.planRights(plan, f.id), old = view.jobId ? pjobs.find(x => x.id === view.jobId) : null;
  if (view.jobId && !old) return history.back();
  if (!(old ? r.plan : r.add)) return history.back();
  const j = old || { farmId: f.id, title: "", type: "", blocks: [], allBlocks: false, team: view.team || "", day: view.day || "", len: 1, people: teamOf(f, view.team)?.people || 0, named: [], anytime: false };
  const teams = plan.teams.filter(t => t.farmId === f.id && t.active !== false), types = plan.types.filter(t => t.plan).sort(typeSort);
  const people = Object.values(S.state.staff).filter(p => p && p.active).sort((a, b) => a.name.localeCompare(b.name));
  h(`${planHead(old ? "Job" : "Plan a job")}<main class="pad" id="ptm">
    <label>What</label><input id="jt" value="${esc(j.title)}" placeholder="e.g. Summer prune C6a, C6b">
    <label>Job type</label><select id="jy"><option value="">–</option>${types.map(t => `<option value="${t.id}" ${t.id === j.type ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>
    <label>Team</label><select id="jm"><option value="">–</option>${teams.map(t => `<option value="${t.id}" ${t.id === j.team ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>
    <label>Blocks</label><label class="small"><input type="checkbox" id="jab" ${j.allBlocks ? "checked" : ""}> All blocks</label>
    <div id="jbl" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${pBlocks.map(b => `<label class="chk" style="margin:0"><input type="checkbox" value="${esc(b.code)}" ${(j.blocks || []).includes(b.code) ? "checked" : ""}>${esc(b.code)}</label>`).join("") || `<span class="small">Loading blocks…</span>`}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <div style="flex:1 1 140px"><label>Start day</label><input id="jd" type="date" value="${esc(j.day || "")}"></div>
      <div style="flex:1 1 90px"><label>Days</label><input id="jl" type="number" min="1" max="60" value="${j.len || 1}"></div>
      <div style="flex:1 1 90px"><label>People</label><input id="jp" type="number" min="0" max="500" value="${j.people || 0}"></div></div>
    <label class="small" style="display:block;margin-top:8px"><input type="checkbox" id="jan" ${j.anytime ? "checked" : ""}> This week – no set day (the team does it some time this week)</label>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
      <div style="flex:1 1 160px"><label>🔁 Repeat${j.series ? ` <span class="small">(this job is part of a repeating series)</span>` : ""}</label><select id="jrp"><option value="">Does not repeat</option><option value="day">Every working day</option><option value="week">Every week</option><option value="2week">Every 2 weeks</option><option value="month">Every month</option></select></div>
      <div style="flex:1 1 140px" id="jruw" hidden><label>Until</label><input id="jru" type="date"></div></div>
    <div id="jes" class="small" style="margin:8px 0;padding:8px 10px;background:#eef6f0;border-radius:8px"></div>
    <details ${(j.named || []).length ? "open" : ""}><summary class="small">Special job – name people (optional)</summary><div class="invl" id="jn">${people.map(p => `<label class="chk"><input type="checkbox" value="${p.uid}" ${(j.named || []).includes(p.uid) ? "checked" : ""}>${esc(p.name.split(" ")[0])}</label>`).join("")}</div></details>
    <button class="btn" id="jsv">Save</button>${old ? `<button class="btn red" id="jdl">Delete job</button>` : ""}<div class="err" id="e"></div></main>`);
  planBack(); dirtyOn(document.getElementById("ptm"));
  const read = () => ({ ...j, title: val("jt"), type: document.getElementById("jy").value, team: document.getElementById("jm").value, allBlocks: document.getElementById("jab").checked,
    blocks: [...document.querySelectorAll("#jbl input:checked")].map(i => i.value), day: document.getElementById("jd").value, len: +document.getElementById("jl").value || 1,
    people: +document.getElementById("jp").value || 0, anytime: document.getElementById("jan").checked, named: [...document.querySelectorAll("#jn input:checked")].map(i => i.value) });
  const upd = () => { const t = estText(read(), f, r); document.getElementById("jes").textContent = t || "Pick a job type with a target, blocks and people to see how long it should take."; };
  document.getElementById("jm").onchange = () => { const tm = teamOf(f, document.getElementById("jm").value); if (tm && !+document.getElementById("jp").value) document.getElementById("jp").value = tm.people || 0; upd(); };
  document.getElementById("ptm").addEventListener("change", upd); upd();
  // v47e: repeating jobs – copies are made now, one per date, up to the "until" date (max 60), linked by `series`.
  const rp = document.getElementById("jrp"), ru = document.getElementById("jru");
  rp.onchange = () => { document.getElementById("jruw").hidden = !rp.value; if (rp.value && !ru.value) { const d = new Date((document.getElementById("jd").value || S.today()) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + (rp.value === "month" ? 182 : rp.value === "day" ? 27 : 56)); ru.value = d.toISOString().slice(0, 10); } };
  const repDates = (start, kind, until) => {
    const out = [], d = new Date(start + "T12:00:00Z"), work = x => { const w = x.getUTCDay(); return w >= 1 && w <= 5 || (w === 6 && f.saturday); };
    const step = () => { if (kind === "day") { do d.setUTCDate(d.getUTCDate() + 1); while (!work(d)); } else if (kind === "month") { const dom = +start.slice(8, 10); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(Math.min(dom, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); } else d.setUTCDate(d.getUTCDate() + (kind === "2week" ? 14 : 7)); };
    for (step(); out.length < 60 && d.toISOString().slice(0, 10) <= until; step()) out.push(d.toISOString().slice(0, 10));
    return out;
  };
  document.getElementById("jsv").onclick = async ev => {
    ev.target.disabled = true;
    try {
      const x = read(); if (!x.title) { const t = typeOf(x.type); x.title = [t?.label, x.allBlocks ? "all blocks" : x.blocks.join(", ")].filter(Boolean).join(" ") ; }
      const kind = rp.value;
      if (kind && (!x.day || x.anytime)) throw new Error("Pick a start day to repeat the job (not 'this week – no set day').");
      if (kind && !ru.value) throw new Error("Pick until when it repeats.");
      const id = await S.savePlanJob(x);
      if (kind) {
        const series = x.series || id, dates = repDates(x.day, kind, ru.value);
        if (!x.series) await S.savePlanJob({ ...x, id, series });
        for (const d of dates) await S.savePlanJob({ ...x, id: undefined, day: d, series, source: "repeat" });
        toast(`Saved + ${dates.length} repeat${dates.length === 1 ? "" : "s"}${dates.length === 60 ? " (60 is the most at once)" : ""}`);
      } else toast("Saved");
      planDirty = false; history.back();
    }
    catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
  const dl = document.getElementById("jdl");
  if (dl) dl.onclick = async () => {
    if (!confirm("Delete this job?")) return;
    try {
      const later = old.series ? pjobs.filter(x => x.series === old.series && x.id !== old.id && x.status !== "done" && (x.day || "") > (old.day || "")) : [];
      await S.deletePlanJob(old.id);
      if (later.length && confirm(`Also delete the ${later.length} later repeat${later.length === 1 ? "" : "s"} of this job?`)) for (const x of later) await S.deletePlanJob(x.id);
      planDirty = false; history.back();
    } catch (e) { toast(friendly(e)); }
  };
}
const AREA_ORDER = { Field: 0, "Field support": 1, Packshed: 2, Overheads: 3, Development: 4 };
const typeSort = (a, b) => (AREA_ORDER[a.area] ?? 9) - (AREA_ORDER[b.area] ?? 9) || a.label.localeCompare(b.label);
function planHead(title) { return `<header><button id="bk">←</button><h1>${title}</h1></header>`; }
function planBack() { document.getElementById("bk").onclick = () => { planDirty = false; history.back(); }; }
function dirtyOn(root) { root.querySelectorAll("input,select").forEach(e => e.addEventListener("input", () => { planDirty = true; })); }

function drawPlanTeams() {
  const f = curFarm(); if (!f) return history.back();
  const can = S.isManager();
  const teams = plan.teams.filter(t => t.farmId === f.id).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const secs = f.sections || [];
  const row = (t, i) => `<div class="prow" data-id="${esc(t.id)}" ${can ? `draggable="true"` : ""} style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:8px 0;border-bottom:1px solid #eee">${can ? `<span title="Drag up or down" style="cursor:grab;color:#9aa69e;font-size:18px">⠿</span>` : ""}
      <input data-k="name" value="${esc(t.name)}" style="flex:2 1 150px" ${can ? "" : "disabled"} aria-label="Team name">
      <label class="small" style="display:flex;align-items:center;gap:4px">People <input data-k="people" type="number" min="0" max="500" value="${t.people || 0}" style="width:64px" ${can ? "" : "disabled"}></label>
      <input data-k="machines" value="${esc((t.machines || []).join(", "))}" placeholder="Tractors / machines (optional), e.g. Tractor 1, Tractor 2" style="flex:3 1 220px" ${can ? "" : "disabled"} aria-label="Tractors or machines of this team">
      <select data-k="section" ${can ? "" : "disabled"} aria-label="Section">${secs.map(x => `<option value="${x.id}" ${x.id === t.section ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
      <label class="small"><input data-k="active" type="checkbox" ${t.active !== false ? "checked" : ""} ${can ? "" : "disabled"}> in use</label>
      ${can ? `<button class="mini" data-up="${i}" aria-label="Move up">↑</button><button class="mini" data-dn="${i}" aria-label="Move down">↓</button>` : ""}</div>`;
  h(`${planHead("Teams · " + esc(f.name))}<main class="pad" id="ptm">
    <div class="small">The rows of the week planner. Teams change a lot – the plan only counts people; name people only for special jobs. Add the team's tractors or machines (comma between them) to give each job its own tractor.</div>
    <div id="tl">${teams.map(row).join("")}</div>
    ${can ? `<button class="btn sec" id="ta">＋ Add a team</button><button class="btn" id="ts">Save</button>` : ""}<div class="err" id="e"></div></main>`);
  planBack(); dirtyOn(document.getElementById("ptm"));
  if (!can) return;
  const list = document.getElementById("tl");
  const move = (i, d) => { const rows = [...list.children]; const j = i + d; if (j < 0 || j >= rows.length) return; if (d < 0) list.insertBefore(rows[i], rows[j]); else list.insertBefore(rows[j], rows[i]); planDirty = true; rewire(); };
  const rewire = () => { [...list.children].forEach((r, i) => { const u = r.querySelector("[data-up]"), dn = r.querySelector("[data-dn]"); if (u) u.onclick = () => move(i, -1); if (dn) dn.onclick = () => move(i, 1); }); };
  rewire();
  // v47c: drag rows up and down (Save keeps the new order).
  let drow = null;
  list.addEventListener("dragstart", e => { drow = e.target.closest(".prow"); if (!drow || e.target.matches("input,select")) { drow = null; return; } e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "row"); drow.style.opacity = ".5"; });
  list.addEventListener("dragover", e => { if (!drow) return; e.preventDefault(); const over = e.target.closest(".prow"); if (!over || over === drow) return; const r = over.getBoundingClientRect(); list.insertBefore(drow, e.clientY < r.top + r.height / 2 ? over : over.nextSibling); });
  list.addEventListener("dragend", () => { if (drow) { drow.style.opacity = ""; planDirty = true; rewire(); } drow = null; });
  document.getElementById("ta").onclick = () => { list.insertAdjacentHTML("beforeend", row({ id: "t" + Date.now().toString(36), name: "", people: 0, section: secs[0]?.id, active: true }, list.children.length)); dirtyOn(list.lastElementChild); rewire(); list.lastElementChild.querySelector("[data-k=name]").focus(); };
  document.getElementById("ts").onclick = async ev => {
    ev.target.disabled = true;
    try {
      const rows = [...list.children];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i], g = k => r.querySelector(`[data-k=${k}]`);
        const name = g("name").value.trim().slice(0, 40); if (!name) continue;
        await S.saveTeam(f.id, { id: r.dataset.id, name, people: Math.max(0, Math.min(500, +g("people").value || 0)), section: g("section").value, active: g("active").checked, order: i,
          machines: g("machines").value.split(",").map(s => s.trim().slice(0, 30)).filter(Boolean).slice(0, 20) });
      }
      planDirty = false; toast("Saved"); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

let ptShowAll = false;
function drawPlanTypes() {
  const f = curFarm(); if (!f) return history.back();
  const r = S.planRights(plan, f.id), can = !!r.setTargets && S.isManager(), seeT = !!r.targets;
  const teams = plan.teams.filter(t => t.farmId === f.id && t.active !== false);
  const list = plan.types.filter(t => ptShowAll || t.plan).sort((a, b) => (b.plan - a.plan) || typeSort(a, b));
  h(`${planHead("Job types and targets")}<main class="pad" id="ptm">
    <div class="small">Job types are the clocking activity codes (RDT), so clocked hours match the planned jobs by themselves. Target = man-hours per hectare; it starts at the average of the last two seasons.</div>
    <label class="small" style="display:block;margin:8px 0"><input type="checkbox" id="pall" ${ptShowAll ? "checked" : ""}> Show leave, allowances and other codes that are not planned</label>
    <div style="overflow-x:auto"><table class="rpt"><thead><tr><th>Job</th><th>Clocking code</th><th>Plan it</th><th>Usual team</th><th title="Jobs done once per block (pruning, thinning). Jobs that go through a block several times (picking) get no estimate.">One-off – show estimate</th>${seeT ? "<th>Target MH/ha</th>" : ""}</tr></thead><tbody>
    ${list.map(t => `<tr data-id="${esc(t.id)}"><td><input data-k="label" value="${esc(t.label)}" style="min-width:170px" ${can ? "" : "disabled"}></td><td class="small">${esc(t.code)}</td>
      <td><input data-k="plan" type="checkbox" ${t.plan ? "checked" : ""} ${can ? "" : "disabled"} aria-label="Plan it"></td>
      <td><select data-k="team" ${can ? "" : "disabled"}><option value="">–</option>${teams.map(x => `<option value="${x.id}" ${x.id === t.team ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></td>
      <td><input data-k="oneOff" type="checkbox" ${t.oneOff ? "checked" : ""} ${can ? "" : "disabled"} aria-label="One-off – show estimate"></td>
      ${seeT ? `<td>${t.perHa ? `<input data-k="target" type="number" min="0" max="5000" value="${t.target ?? ""}" style="width:80px" ${can ? "" : "disabled"}>` : `<span class="small">per job</span>`}</td>` : ""}</tr>`).join("")}
    </tbody></table></div>
    ${can ? `<button class="btn" id="tsv">Save</button>` : ""}<div class="err" id="e"></div></main>`);
  planBack(); dirtyOn(document.getElementById("ptm"));
  document.getElementById("pall").onchange = e => { if (planDirty && !confirm("Leave without saving?")) { e.target.checked = !e.target.checked; return; } planDirty = false; ptShowAll = e.target.checked; drawPlanTypes(); };
  const sv = document.getElementById("tsv");
  if (sv) sv.onclick = async ev => {
    ev.target.disabled = true;
    try {
      for (const tr of document.querySelectorAll("tbody tr")) {
        const t = plan.types.find(x => x.id === tr.dataset.id), g = k => tr.querySelector(`[data-k=${k}]`);
        const patch = { label: g("label").value.trim().slice(0, 60) || t.label, plan: g("plan").checked, team: g("team").value || null, oneOff: g("oneOff").checked };
        if (g("target")) patch.target = g("target").value === "" ? null : Math.max(0, Math.min(5000, Math.round(+g("target").value)));
        if (patch.label !== t.label || patch.plan !== t.plan || patch.team !== (t.team || null) || patch.oneOff !== !!t.oneOff || ("target" in patch && patch.target !== (t.target ?? null))) await S.saveJobType(t.id, patch);
      }
      planDirty = false; toast("Saved"); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

async function drawPlanBlocks() {
  const f = curFarm(); if (!f) return history.back();
  h(`${planHead("Blocks · " + esc(f.name))}<main class="pad"><div class="small">From the farm's block list (Master Data – Farm › Plantings). Change blocks there.</div><div id="bl" class="small" style="margin-top:8px">Loading…</div></main>`);
  planBack();
  try {
    const bl = await S.planBlocks(f.id), sec = Object.fromEntries((f.sections || []).map(x => [x.id, x.name]));
    const tot = bl.reduce((a, b) => a + (+b.ha || 0), 0);
    const el = document.getElementById("bl"); if (!el) return;
    el.className = ""; el.innerHTML = `<div class="small" style="margin-bottom:6px">${bl.length} blocks · ${tot.toFixed(2)} ha</div><div style="overflow-x:auto"><table class="rpt"><thead><tr><th>Block</th><th>Crop</th><th>Cultivar</th><th>ha</th><th>Section</th></tr></thead><tbody>${bl.map(b => `<tr><td><b>${esc(b.code)}</b></td><td>${esc(b.crop || "")}</td><td>${esc(b.cultivar || "")}</td><td>${(+b.ha).toFixed(2)}</td><td>${esc(sec[b.section] || "")}</td></tr>`).join("")}</tbody></table></div>`;
  } catch (e) { const el = document.getElementById("bl"); if (el) el.textContent = friendly(e); }
}

function drawPlanPerms() {
  if (!S.isOwner()) return history.back();
  const f = curFarm(); if (!f) return history.back();
  const people = Object.values(S.state.staff).filter(p => p && p.active && p.role !== "owner").sort((a, b) => a.name.localeCompare(b.name));
  const teams = plan.teams.filter(t => t.farmId === f.id && t.active !== false);
  const cur = uid => plan.perms[uid]?.[f.id] || null;
  h(`${planHead("Who may do what · " + esc(f.name))}<main class="pad" id="ptm">
    <div class="small">Tick what each person may do on this farm, and on which teams they may plan and tick. Managers with no ticks yet can do everything; once you tick a manager, only the ticks count. Members see nothing until ticked.</div>
    <div style="overflow-x:auto;margin-top:8px"><table class="rpt"><thead><tr><th>Person</th>${S.PLAN_RIGHTS.map(([, l]) => `<th style="white-space:normal;min-width:64px">${l}</th>`).join("")}<th>Teams</th></tr></thead><tbody>
    ${people.map(p => { const c = cur(p.uid), rg = c?.rights || {}; const tm = c?.teams || "all"; return `<tr data-u="${p.uid}"><td><b>${esc(p.name)}</b><div class="small">${esc(p.role)}${!c && p.role === "manager" ? " · all (no ticks yet)" : ""}</div></td>
      ${S.PLAN_RIGHTS.map(([k, l]) => `<td style="text-align:center"><input type="checkbox" data-r="${k}" ${rg[k] ? "checked" : ""} aria-label="${esc(p.name)}: ${l}"></td>`).join("")}
      <td><details><summary class="small">${tm === "all" ? "All teams" : tm.length + " team(s)"}</summary><label class="small" style="display:block"><input type="checkbox" data-all ${tm === "all" ? "checked" : ""}> All teams</label>${teams.map(t => `<label class="small" style="display:block"><input type="checkbox" data-t="${t.id}" ${tm !== "all" && tm.includes(t.id) ? "checked" : ""}> ${esc(t.name)}</label>`).join("")}</details></td></tr>`; }).join("")}
    </tbody></table></div>
    <button class="btn" id="psv">Save</button><div class="err" id="e"></div></main>`);
  planBack(); dirtyOn(document.getElementById("ptm"));
  document.getElementById("psv").onclick = async ev => {
    ev.target.disabled = true;
    try {
      for (const tr of document.querySelectorAll("tbody tr")) {
        const uid = tr.dataset.u, rights = {};
        tr.querySelectorAll("[data-r]").forEach(c => { if (c.checked) rights[c.dataset.r] = true; });
        const allT = tr.querySelector("[data-all]").checked, tsel = [...tr.querySelectorAll("[data-t]:checked")].map(c => c.dataset.t);
        const was = cur(uid), any = Object.keys(rights).length > 0;
        if (!any && !was) continue;
        const farms = { ...(plan.perms[uid] || {}) };
        farms[f.id] = { rights, teams: allT ? "all" : tsel };
        await S.savePerms(uid, farms);
      }
      planDirty = false; toast("Saved"); history.back();
    } catch (e) { document.getElementById("e").textContent = friendly(e); ev.target.disabled = false; }
  };
}

// ---------- v40: week planner on the computer (teams × days, drag and drop, rolling over) ----------
const TYPE_COL = { Field: ["#e3f1e6", "#1f6b3f"], "Field support": ["#e7eefb", "#244a8f"], Packshed: ["#fbe6ee", "#8f2d55"], Development: ["#f6f0d8", "#6b5a10"], Overheads: ["#eceeed", "#3c4a42"] };
function nextWork(d, f) {
  const x = new Date(d + "T12:00:00");
  while (x.getDay() === 0 || (x.getDay() === 6 && !f.saturday)) x.setDate(x.getDate() + 1);
  return x.toLocaleDateString("en-CA");
}
// Option C: unfinished work moves on by itself to the next working day on its team (what is left of it).
// v43: then, per team, later jobs that no longer fit (more people needed than the team has) move on one working day
// at a time (at most 10), so the week stays doable. Jobs already started, done or "when there is time" never move.
// A note goes into the person's own "📌 My reminders" chat with what moved and which days are still too full.
// v70: a planner job made from a to-do is done when its to-do was ticked off anywhere (to-do list, hub, email
// reminder). Mark those jobs done here, so they leave the plan and never roll over.
const healedPJ = new Set();
function healPlanDone(r) {
  if (!r.tick && !r.plan) return;
  for (const j of pjobs) {
    if (j.status === "done" || !j.todoId || healedPJ.has(j.id)) continue;
    const t = tasks.find(x => x.id === j.todoId);
    if (!t || t.status !== "done") continue;
    healedPJ.add(j.id); j.status = "done"; j.progress = 4;
    S.setPlanProgress(j, 4).catch(() => healedPJ.delete(j.id));
  }
}
async function rollOver(f) {
  const key = S.today() + "|" + f.id + "|" + pjobs.length;
  if (rolledKey === key || !pjobs.length) return;
  rolledKey = key;
  const today = S.today(), to = nextWork(today, f), moved = [], local = new Map(pjobs.map(j => [j.id, { ...j }]));
  for (const j of pjobs) {
    if (j.status === "done" || j.anytime || !j.day) continue;
    const last = S.planDays(j, f).slice(-1)[0] || j.day;
    if (last >= today) continue;
    const left = Math.max(1, Math.ceil((j.len || 1) * (4 - (j.progress || 0)) / 4));
    try { await S.rollPlanJob(j, to, left); moved.push(j); Object.assign(local.get(j.id), { day: to, len: left, justRolled: true }); } catch (e) { break; }
  }
  if (!moved.length) return;
  const shifted = [], full = [], step = d => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + 1); return nextWork(x.toLocaleDateString("en-CA"), f); };
  for (const tm of plan.teams.filter(x => x.farmId === f.id && x.active !== false && +x.people > 0)) {
    const cap = +tm.people, load = {};
    const js = [...local.values()].filter(j => j.team === tm.id && j.status !== "done" && !j.anytime && j.day && S.planDays(j, f).slice(-1)[0] >= today)
      .sort((a, b) => (b.justRolled ? 1 : 0) - (a.justRolled ? 1 : 0) || (a.day < today ? -1 : 0) - (b.day < today ? -1 : 0) || a.day.localeCompare(b.day) || S.tsMs(a.createdAt) - S.tsMs(b.createdAt));
    for (const j of js) {
      const ppl = +j.people || 0, fixed = j.justRolled || j.day < today || ppl > cap || !ppl;
      let start = j.day, n = 0;
      const fits = s => S.planDays({ ...j, day: s }, f).every(d => (load[d] || 0) + ppl <= cap);
      if (!fixed) while (!fits(start) && n < 10) { start = step(start); n++; }
      if (!fixed && n && fits(start)) { shifted.push([j, start]); j.day = start; }
      S.planDays(j, f).forEach(d => { load[d] = (load[d] || 0) + ppl; });
    }
    Object.entries(load).filter(([, v]) => v > cap).sort().forEach(([d, v]) => full.push(`${tm.name} ${dayLabel(d)}: needs ${v}, has ${cap}`));
  }
  for (const [j, day] of shifted) { try { await S.movePlanJob(j, { team: j.team, day, anytime: false }); } catch (e) {} }
  toast(`${moved.length} unfinished job${moved.length > 1 ? "s" : ""} rolled on to ${dayLabel(to)}` + (shifted.length ? ` · ${shifted.length} later job${shifted.length > 1 ? "s" : ""} moved on` : ""));
  const nm = j => j.title || typeOf(j.type)?.label || "job";
  const note = [`📅 Planner – ${f.name}: ${moved.length} unfinished job${moved.length > 1 ? "s" : ""} rolled on to ${dayLabel(to)}: ${moved.map(nm).join(", ")}.`,
    shifted.length ? `To make room, moved on: ${shifted.map(([j, d]) => `${nm(j)} → ${dayLabel(d)}`).join(", ")}.` : "",
    full.length ? `⚠️ Still too full: ${full.join("; ")}. Move a job or add people.` : ""].filter(Boolean).join("\n");
  S.selfNote(note).catch(() => {});
}
function teamLoad(f, teamId, day) {
  return pjobs.filter(j => j.team === teamId && j.status !== "done" && !j.anytime && S.planDays(j, f).includes(day)).reduce((a, j) => a + (+j.people || 0), 0);
}
function miniCard(j, f, r, mach) {
  const t = typeOf(j.type), col = TYPE_COL[t?.area] || TYPE_COL.Overheads, e = estOf(j, f);
  const where = j.allBlocks ? "All blocks" : (j.blocks || []).join(", ");
  const done = j.status === "done", prog = j.progress ? ["", "¼", "½", "¾", "✓"][j.progress] : "";
  return `<div class="pgc" ${r.plan ? `draggable="true" data-drag="job:${j.id}"` : ""} data-pj="${j.id}" title="${esc(j.title)}" style="background:#fff;border:1px solid ${j.rolled && !done ? "#e0a96d" : "#dfe6e0"};border-radius:8px;padding:5px 7px;margin-bottom:5px;cursor:pointer;font-size:12px;line-height:1.3;${done ? "opacity:.55" : ""}">
    <div style="display:flex;gap:4px;align-items:center"><span style="font-size:10px;font-weight:600;padding:1px 6px;border-radius:10px;background:${col[0]};color:${col[1]};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">${esc(t?.label || "Job")}</span>${prog ? `<b style="margin-left:auto;color:#1f6b3f">${prog}</b>` : ""}${r.tick ? `<button data-pdone="${j.id}" title="${done ? "Done – click to open it again" : "Mark done"}" aria-label="${done ? "Open again" : "Mark done"}" style="margin-left:${prog ? "4px" : "auto"};flex:0 0 auto;width:22px;height:22px;padding:0;border-radius:6px;border:1px solid #1f6b3f;background:${done ? "#1f6b3f" : "#fff"};color:${done ? "#fff" : "#1f6b3f"};font-weight:700;cursor:pointer;line-height:1">✓</button>` : ""}</div>
    <div style="font-weight:700;margin-top:2px">${j.series ? `<span title="Repeating job">🔁</span> ` : ""}${esc(j.title)}${instrFor(j) ? ` <span data-pi="${instrFor(j).id}" title="Open the work instruction" style="cursor:pointer">📘</span>` : ""}</div>
    ${mach && mach.length ? `<select data-pm="${j.id}" ${r.plan ? "" : "disabled"} aria-label="Tractor" style="font-size:11px;padding:1px 3px;margin:2px 0;max-width:100%;${j.machine ? "" : "color:#8a4b0f"}"><option value="">🚜 which tractor?</option>${[...new Set([...mach, ...(j.machine ? [j.machine] : [])])].map(m => `<option ${m === j.machine ? "selected" : ""}>${esc(m)}</option>`).join("")}</select>` : j.machine ? `<div style="font-size:11px">🚜 ${esc(j.machine)}</div>` : ""}
    <div style="color:#4a5a50">${[where && where !== j.title ? where : "", j.people ? j.people + " ppl" : "", (j.len || 1) > 1 ? j.len + " days" : "", e?.days && r.history ? "≈" + Math.round(e.mh) + " MH" : ""].filter(Boolean).map(esc).join(" · ")}${j.rolled && !done ? ` · <span style="color:#b4540a">rolled on</span>` : ""}</div></div>`;
}
// v43: labour budget – estimated man-hours still to do on each day (what is left of each job, spread over its
// remaining days) against what the teams can do (people × hours per day).
function mhBudget(f, days, rows, have) {
  const today = S.today(), hpd = +f.hoursPerDay || 9, need = Object.fromEntries(days.map(d => [d, 0]));
  let unknown = 0;
  for (const j of pjobs) {
    if (j.status === "done" || j.anytime || !j.day || !rows.some(t => t.id === j.team)) continue;
    const ds = S.planDays(j, f).filter(d => d >= today); if (!ds.length) continue;
    const e = estOf(j, f);
    if (!e) { if (typeOf(j.type)?.oneOff && ds.some(d => d in need)) unknown++; continue; }
    ds.forEach(d => { if (d in need) need[d] += e.left / ds.length; });
  }
  const future = days.filter(d => d >= today), tot = future.reduce((a, d) => a + need[d], 0), cap = have * hpd * future.length;
  const back = pjobs.filter(j => j.status !== "done" && (!j.day || j.anytime)).reduce((a, j) => a + (estOf(j, f)?.left || 0), 0);
  return { need, hpd, tot, cap, short: tot - cap, morePpl: future.length && tot > cap ? Math.ceil((tot - cap) / (hpd * future.length)) : 0, unknown, back };
}
function drawPlanGrid(pb, f, r) {
  const today = S.today(), days = weekDates(f);
  const all = plan.teams.filter(t => t.farmId === f.id && t.active !== false).sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  const myTeams = r.teams === "all" ? all : all.filter(t => (r.teams || []).includes(t.id));
  const rows = [...myTeams, ...(r.teams === "all" ? [{ id: "", name: "No team", people: 0 }] : [])];
  const open = pjobs.filter(j => j.status !== "done");
  const have = myTeams.reduce((a, t) => a + (+t.people || 0), 0);
  const cap = days.map(d => { const need = pjobs.filter(j => !j.anytime && j.status !== "done" && rows.some(t => t.id === j.team) && S.planDays(j, f).includes(d)).reduce((a, j) => a + (+j.people || 0), 0); return { d, need }; });
  const waiting = open.filter(j => !j.day && !j.anytime);
  const bud = r.history ? mhBudget(f, days, rows, have) : null;
  const pfs = [["fruit", "dreemFRUIT"], ["fire", "dreemFIRE"], ["mine", "Mine – all"], ["all", "Everyone's"]];
  const linked = new Set(pjobs.map(j => j.todoId).filter(Boolean));
  const todos = tasks.filter(t => t.status !== "done" && !linked.has(t.id) && (planTodoPf === "all" || (planTodoPf === "mine" ? t.assignee === S.state.me.uid : S.pfMain(t.portfolio) === planTodoPf)))
    .sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9"))).slice(0, 60);
  const cols = `grid-template-columns:120px minmax(0,1.25fr) repeat(${days.length},minmax(0,1fr))`;
  let html = `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 12px">
      <button class="mini" id="pwp" aria-label="Previous week">‹</button><b>${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}</b><button class="mini" id="pwn" aria-label="Next week">›</button>
      ${planWeek ? `<button class="mini" id="pw0">This week</button>` : ""}
      <button class="mini" id="pwpr" title="Print this week's plan">🖨 Print week</button>
      <span class="small" style="margin-left:auto">${r.plan ? "Drag jobs and to-dos onto a team and day. Click an empty spot in a box to type jobs in. Click a job to change it." : "You can see the plan; ask the owner for 'Plan / move' to change it."}</span></div>
    ${bud && bud.tot ? `<div style="margin:0 12px 8px;padding:8px 12px;border-radius:10px;background:${bud.short > 0 ? "#fdf1e4" : "#eef6f0"};font-size:13px">
      <b>Labour budget</b> – rest of this week: about <b>${Math.round(bud.tot)}</b> man-hours of planned work, the teams can do <b>${Math.round(bud.cap)}</b>.
      ${bud.short > 0 ? `<b style="color:#8a4b0f">You need about ${bud.morePpl} more ${bud.morePpl === 1 ? "person" : "people"} every day</b> (or move ${Math.round(bud.short)} MH to next week).` : `About ${Math.round(-bud.short)} MH spare – room for jobs from the list.`}
      ${bud.back ? ` · Job list still waiting: ≈ ${Math.round(bud.back)} MH (${Math.round(bud.back / (bud.hpd * Math.max(1, have)) * 10) / 10} days for all teams).` : ""}
      ${bud.unknown ? ` · ${bud.unknown} job${bud.unknown > 1 ? "s" : ""} without an estimate.` : ""}</div>` : ""}
    <div style="display:flex;gap:10px;align-items:flex-start;padding:0 12px 12px">
      <aside style="flex:0 0 240px;display:flex;flex-direction:column;gap:8px">
        <div style="background:#fff;border:1px solid #e1e7e2;border-radius:12px;padding:10px">
          <b>Job list</b> <span class="small">· ${waiting.length} not on a day</span>
          ${r.add ? `<div style="display:flex;gap:4px;margin:6px 0"><input id="pgq" placeholder="Type a job…" style="flex:1;min-width:0;padding:7px;font-size:13px"><button class="mini" id="pgqa">Add</button></div>` : ""}
          <div class="pgdrop" data-drop="list|" style="min-height:40px;max-height:300px;overflow:auto">${waiting.map(j => miniCard(j, f, r)).join("") || `<div class="small">Nothing waiting.</div>`}</div>
        </div>
        <div style="background:#fff;border:1px solid #e1e7e2;border-radius:12px;padding:10px">
          <div style="display:flex;align-items:center;gap:6px"><b>To-do list</b><select id="pgtf" style="margin-left:auto;font-size:12px;padding:4px">${pfs.map(([k, l]) => `<option value="${k}" ${planTodoPf === k ? "selected" : ""}>${l}</option>`).join("")}</select></div>
          <div class="small" style="margin:4px 0 6px">Drag one onto a day – it gets that date and stays one to-do.</div>
          <div style="max-height:320px;overflow:auto">${todos.map(t => `<div ${r.plan ? `draggable="true" data-drag="todo:${t.id}"` : ""} style="display:flex;gap:6px;align-items:flex-start;border:1px solid #e1e7e2;border-radius:8px;padding:5px 7px;margin-bottom:5px;font-size:12px;cursor:grab"><input type="checkbox" data-ptk="${t.id}" ${S.canTick(t) ? `title="Tick off – done"` : `disabled title="Only the responsible person or who gave it can tick it off"`} style="margin:2px 0 0;flex:0 0 auto;cursor:pointer"><div style="min-width:0"><b>${esc(t.text)}</b><div style="color:${t.due && t.due < today ? "#b4540a" : "#4a5a50"}">${esc(nameOf(t.assignee) || "")}${t.due ? " · " + esc(t.due) : ""}</div></div></div>`).join("") || `<div class="small">No open to-dos here.</div>`}</div>
        </div>
      </aside>
      <section style="flex:1 1 auto;min-width:0;overflow:auto;max-height:calc(100vh - 150px);border-radius:8px">
        <div style="display:grid;${cols};gap:4px;min-width:860px">
          <div style="position:sticky;top:0;z-index:3;background:#fff"></div><div style="position:sticky;top:0;z-index:3;background:#f7f3e6;border-bottom:2px solid #1f6b3f;font-size:12px;font-weight:700;padding:5px 4px" title="The team's jobs for the week – no set day. Drag one onto a day only when it must happen that day.">This week</div>${days.map(d => `<div style="position:sticky;top:0;z-index:3;background:${d === today ? "#eef6f0" : "#fff"};border-bottom:2px solid #1f6b3f;font-size:12px;font-weight:700;padding:5px 4px;${d === today ? "color:#1f6b3f" : ""}">${dayLabel(d)}${d === today ? " · today" : ""}</div>`).join("")}
          <div class="small" style="align-self:end">People needed<br>of ${have}</div><div></div>
          ${cap.map(c => `<div style="background:#fff;border:1px solid #e1e7e2;border-radius:8px;padding:5px 7px;font-size:12px"><b style="color:${c.need > have ? "#b4540a" : "#1d2b22"}">${c.need}</b> / ${have}${c.need > have ? ` <span style="color:#b4540a">· ${c.need - have} short</span>` : ""}${bud && c.d >= today && bud.need[c.d] ? `<div style="color:${bud.need[c.d] > have * bud.hpd ? "#b4540a" : "#4a5a50"}">≈ ${Math.round(bud.need[c.d])} / ${have * bud.hpd} MH</div>` : ""}</div>`).join("")}`;
  // v47: one line per job – each team gets as many lines as its busiest day (+1 empty line to add another job).
  const ord = (a, b) => (a.createdAt?.toMillis?.() ?? (+new Date(a.createdAt) || 0)) - (b.createdAt?.toMillis?.() ?? (+new Date(b.createdAt) || 0));
  for (const t of rows) {
    const byDay = Object.fromEntries(days.map(d => [d, pjobs.filter(j => j.team === t.id && !j.anytime && S.planDays(j, f).includes(d)).sort(ord)]));
    const n = Math.min(12, Math.max(1, ...days.map(d => byDay[d].length) ) + (r.add || r.plan ? 1 : 0)), mach = t.machines || [];
    html += `<div ${t.id && S.isManager() ? `class="pgteam" draggable="true" data-tdrag="${esc(t.id)}" title="Drag up or down to change the order" ` : ""}style="grid-row:span ${n};padding:6px 4px;font-size:13px;border-top:2px solid #dfe6e0;${t.id && S.isManager() ? "cursor:grab" : ""}"><b>${t.id && S.isManager() ? `<span style="color:#9aa69e">⠿</span> ` : ""}${esc(t.name)}</b>${t.id ? `<div class="small">${t.people || 0} people</div>` : ""}${mach.length ? `<div class="small">🚜 ${mach.map(esc).join(", ")}</div>` : ""}</div>`;
    const over = Object.fromEntries(days.map(d => { const load = t.id ? teamLoad(f, t.id, d) : 0; return [d, t.id && load > (+t.people || 0) ? load : 0]; }));
    for (let i = 0; i < n; i++) {
      if (i === 0) {   // v69: "This week" – the team's jobs with no set day, first column
        const any = open.filter(j => j.anytime && j.team === t.id);
        html += `<div class="pgdrop" data-drop="${esc(t.id)}|any" style="grid-row:span ${n};min-height:58px;border-radius:8px;padding:4px;border-top:2px solid #dfe6e0;background:#f7f3e6">${any.map(j => miniCard(j, f, r, mach)).join("")}</div>`;
      }
      for (const d of days) {
        const j = byDay[d][i], last = i === n - 1;
        html += `<div class="pgdrop" data-drop="${esc(t.id)}|${d}" style="min-height:${j ? 34 : 22}px;border-radius:6px;padding:3px;${i === 0 ? "border-top:2px solid #dfe6e0;" : ""}background:${over[d] ? "#fdf1e4" : d === today ? "#eef6f0" : "#eef1ef"}">${j ? miniCard(j, f, r, mach) : ""}${last && over[d] ? `<div style="font-size:11px;color:#8a4b0f">needs ${over[d]}, has ${t.people}</div>` : ""}</div>`;
      }
    }
  }
  html += `</div></section></div>`;
  pb.innerHTML = html;
  document.getElementById("pwp").onclick = () => { planWeek--; render(); };
  document.getElementById("pwn").onclick = () => { planWeek++; render(); };
  const w0 = document.getElementById("pw0"); if (w0) w0.onclick = () => { planWeek = 0; render(); };
  document.getElementById("pgtf").onchange = e => { planTodoPf = e.target.value; render(); };
  // v47c: drag a team name up or down to change the order of the rows (managers; saved as planTeams.order).
  let tdrag = "";
  pb.querySelectorAll("[data-tdrag]").forEach(el => {
    el.addEventListener("dragstart", e => { tdrag = el.dataset.tdrag; e.dataTransfer.setData("text/plain", "team:" + tdrag); e.dataTransfer.effectAllowed = "move"; e.stopPropagation(); });
    el.addEventListener("dragover", e => { if (!tdrag) return; e.preventDefault(); el.style.boxShadow = "inset 0 3px 0 #1f6b3f"; });
    el.addEventListener("dragleave", () => { el.style.boxShadow = ""; });
    el.addEventListener("drop", async e => {
      if (!tdrag) return; e.preventDefault(); e.stopPropagation(); el.style.boxShadow = "";
      const from = tdrag, to = el.dataset.tdrag; tdrag = ""; if (from === to) return;
      const list = plan.teams.filter(x => x.farmId === f.id).sort((a, b) => (a.order ?? 99) - (b.order ?? 99)).map(x => x.id);
      list.splice(list.indexOf(from), 1); list.splice(list.indexOf(to), 0, from);
      try { for (let i = 0; i < list.length; i++) { const tm = plan.teams.find(x => x.farmId === f.id && x.id === list[i]); if (tm && tm.order !== i) await S.saveTeam(f.id, { id: tm.id, order: i }); } toast("Order saved"); }
      catch (err) { toast(friendly(err)); }
    });
    el.addEventListener("dragend", () => { tdrag = ""; });
  });
  // v47: pick the tractor / machine for a job.
  pb.querySelectorAll("[data-pm]").forEach(sel => {
    sel.addEventListener("click", e => e.stopPropagation()); sel.addEventListener("mousedown", e => e.stopPropagation());
    sel.onchange = async () => { const j = pjobs.find(x => x.id === sel.dataset.pm); if (!j) return; try { await S.setPlanJobMachine(j, sel.value); } catch (e) { toast(friendly(e)); } };
  });
  // v47: tick a to-do off straight from the planner's to-do list (Undo for ~4 s).
  pb.querySelectorAll("[data-ptk]").forEach(cb => {
    cb.addEventListener("mousedown", e => e.stopPropagation());
    cb.onchange = async () => {
      const t = tasks.find(x => x.id === cb.dataset.ptk); if (!t) return;
      try { await S.setTaskDone(t, true); undoBar("Done ✓ " + t.text.slice(0, 40), () => S.setTaskDone(t, false)); }
      catch (e) { toast(friendly(e)); cb.checked = false; }
    };
  });
  // v47: print the week plan (teams × "This week" + days), landscape, in its own window.
  document.getElementById("pwpr").onclick = () => {
    const cell = js => js.map(j => {
      const ty = typeOf(j.type), where = j.allBlocks ? "All blocks" : (j.blocks || []).join(", ");
      const bits = [j.machine ? "🚜 " + j.machine : "", ty?.label, where && where !== j.title ? where : "", j.people ? j.people + " ppl" : "", (j.len || 1) > 1 ? j.len + " days" : ""].filter(Boolean).map(esc).join(" · ");
      return `<div class="j${j.status === "done" ? " d" : ""}"><span class="bx">${j.status === "done" ? "✓" : ""}</span><b>${esc(j.title)}</b>${bits ? `<div class="s">${bits}</div>` : ""}</div>`;
    }).join("");
    let rowsHtml = "";
    for (const t of rows) {
      const tds = days.map(d => `<td>${cell(pjobs.filter(j => j.team === t.id && !j.anytime && S.planDays(j, f).includes(d)))}</td>`).join("");
      const any = open.filter(j => j.anytime && j.team === t.id);
      if (!t.id && !pjobs.some(j => !j.team && (j.anytime || days.some(d => S.planDays(j, f).includes(d))))) continue;
      rowsHtml += `<tr><th>${esc(t.name)}${t.id ? `<div class="s">${t.people || 0} people</div>` : ""}</th><td>${cell(any)}</td>${tds}</tr>`;
    }
    printOut(`<!doctype html><title>Week plan ${days[0]}</title><style>@page{size:A4 landscape;margin:10mm}body{font:11px system-ui;margin:0}h2{margin:0 0 6px;font-size:16px}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{border:1px solid #999;padding:3px;vertical-align:top;text-align:left}thead th{background:#eee}tbody th{width:90px}.j{margin-bottom:4px;padding-bottom:3px;border-bottom:1px dotted #ccc}.j:last-child{border-bottom:0}.d{color:#777}.bx{display:inline-block;width:10px;height:10px;border:1px solid #333;margin-right:4px;font-size:9px;line-height:10px;text-align:center}.s{font-size:10px;color:#555}.foot{margin-top:8px;font-size:10px;color:#555}</style>
      <h2>${esc(f.name)} – week plan ${dayLabel(days[0])} – ${dayLabel(days[days.length - 1])}</h2>
      <table><thead><tr><th style="width:90px">Team</th><th>This week</th>${days.map(d => `<th>${dayLabel(d)}</th>`).join("")}</tr></thead><tbody>${rowsHtml}</tbody></table>
      ${waiting.length ? `<p><b>Job list – not on a day yet:</b> ${waiting.map(j => esc(j.title)).join(" · ")}</p>` : ""}
      <div class="foot">Checked by: ______________________ &nbsp; Printed ${new Date().toLocaleString("en-ZA")}</div>`);
  };
  pb.querySelectorAll("[data-pj]").forEach(e => e.onclick = () => r.plan && push({ name: "planJob", tab: "plan", jobId: e.dataset.pj }));
  // v70: ✓ on each card = done (or open again) without leaving the week view; a linked to-do follows.
  pb.querySelectorAll("[data-pdone]").forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const j = pjobs.find(x => x.id === b.dataset.pdone); if (!j) return;
    const nd = j.status !== "done"; b.disabled = true;
    try {
      await S.setPlanProgress(j, nd ? 4 : 0);
      const t = j.todoId && tasks.find(x => x.id === j.todoId);
      if (t && nd !== (t.status === "done")) await S.setTaskDone(t, nd).catch(() => {});
      toast(nd ? "Done ✓" : "Open again");
    } catch (err) { toast(friendly(err)); b.disabled = false; }
  });
  const qa = document.getElementById("pgqa");
  if (qa) {
    const q = document.getElementById("pgq");
    q.addEventListener("input", () => { planDirty = !!q.value; });
    const add = async () => {
      const text = q.value.trim(); if (!text) return;
      qa.disabled = true; qa.textContent = "…";
      try { const res = await S.planParse(f.id, { text }); planDirty = false; pjDraft = { jobs: res.jobs, transcript: res.transcript, source: "typed", raw: text }; push({ name: "planAdd", tab: "plan" }); }
      catch (e) { toast(friendly(e)); qa.disabled = false; qa.textContent = "Add"; }
    };
    qa.onclick = add; q.onkeydown = e => { if (e.key === "Enter") add(); };
  }
  // v45: click an empty part of a team/day cell (or "This week") and type jobs straight in – one per line.
  if (r.add) pb.querySelectorAll(".pgdrop").forEach(cell => cell.addEventListener("click", e => {
    if (e.target.closest(".pgc") || cell.querySelector("textarea") || cell.dataset.drop.startsWith("list")) return;
    const [team, day] = cell.dataset.drop.split("|");
    const ta = document.createElement("textarea"); ta.rows = 2; ta.placeholder = "Type jobs, one per line · Enter saves · Esc cancels";
    ta.style.cssText = "width:100%;font:inherit;font-size:12px;padding:5px;border:1px solid #1f6b3f;border-radius:6px;box-sizing:border-box";
    cell.appendChild(ta); ta.focus(); planDirty = true;
    const done = () => { planDirty = false; ta.remove(); render(); };
    const save = async () => {
      const lines = ta.value.split(/\n/).map(s => s.trim()).filter(Boolean); if (!lines.length) return done();
      ta.disabled = true;
      try { for (const title of lines) await S.savePlanJob({ farmId: f.id, title, team, day: day === "any" ? "" : day, anytime: day === "any", len: 1, people: 0, source: "typed" }); toast(`Added ${lines.length} job${lines.length > 1 ? "s" : ""}`); }
      catch (err) { toast(friendly(err)); }
      done();
    };
    ta.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); save(); } else if (ev.key === "Escape") done(); });
    ta.addEventListener("blur", () => { if (!ta.disabled) (ta.value.trim() ? save() : done()); });
  }));
  if (!r.plan) return;
  pb.querySelectorAll("[data-drag]").forEach(el => el.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", el.dataset.drag); e.dataTransfer.effectAllowed = "move"; }));
  pb.querySelectorAll(".pgdrop").forEach(cell => {
    cell.addEventListener("dragover", e => { e.preventDefault(); cell.style.boxShadow = "inset 0 0 0 2px #1f6b3f"; });
    cell.addEventListener("dragleave", () => { cell.style.boxShadow = ""; });
    cell.addEventListener("drop", async e => {
      e.preventDefault(); cell.style.boxShadow = "";
      const [kind, id] = (e.dataTransfer.getData("text/plain") || "").split(":"), [team, day] = cell.dataset.drop.split("|");
      try {
        if (kind === "job") {
          const j = pjobs.find(x => x.id === id); if (!j) return;
          if (team === "list") await S.movePlanJob(j, { team: j.team, day: "", anytime: false });
          else await S.movePlanJob(j, day === "any" ? { team, anytime: true } : { team, day, anytime: false });
        } else if (kind === "todo" && team !== "list") {
          const t = tasks.find(x => x.id === id); if (!t) return;
          const tm = teamOf(f, team);
          await S.savePlanJob({ farmId: f.id, title: t.text, team, day: day === "any" ? "" : day, anytime: day === "any", len: 1, people: tm?.people || 0, todoId: t.id, source: "todo" });
          if (day !== "any") await S.setTaskDue(t.id, day).catch(() => {});
          toast("Planned – the to-do now has that date");
        }
      } catch (err) { toast(friendly(err)); }
    });
  });
}
