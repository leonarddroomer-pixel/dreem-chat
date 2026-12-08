// v49: Irrigation module. Manager plans the week by hand (any start time, each block its own hours);
// the waterman ticks Done / Not run / Other on his phone. Who sees it = members of the chosen chat group.
// Data (inside the account folder): irrSetup/main {pumps, limits, blocks, chatId}; irrRuns/{id} {week, date, d, s, hrs, block, status, act, …}.
import { ORG_ID } from "./config.js";
import * as S from "./store.js";
import {
  doc, collection, query, where, onSnapshot, setDoc, updateDoc, deleteDoc, addDoc, writeBatch, getDocs, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const col = n => collection(S.db, "orgs", ORG_ID, n), dref = (n, id) => doc(S.db, "orgs", ORG_ID, n, id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- dates ----------
const pad = n => (n < 10 ? "0" : "") + n;
const ymd = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const monday = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return ymd(x); };
const hm = m => pad(Math.floor(m / 60) % 24) + ":" + pad(m % 60);
const toMin = t => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const hrs = h => (Math.round(h * 10) / 10) + " h";
const todayStr = () => ymd(new Date());

const T = {
  en: { title: "Irrigation", plan: "Plan week", today: "Today", week: "Week", sum: "Summary", done: "Done", notRun: "Not run", other: "Other h", ranH: "Ran hours:",
    add: "Add block", close: "close", pumpOn: "pump on", endDay: "End of day: close all, pump off", nothing: "Nothing planned for this day.", of: "of",
    doneW: "done", missed: "missed", toCome: "to come", ran: "ran", days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], blocks: "blocks", lang: "AF" },
  af: { title: "Besproeiing", plan: "Beplan week", today: "Vandag", week: "Week", sum: "Opsomming", done: "Klaar", notRun: "Nie geloop", other: "Ander u", ranH: "Ure geloop:",
    add: "Voeg blok by", close: "toe", pumpOn: "pomp aan", endDay: "Einde van dag: alles toe, pomp af", nothing: "Niks beplan vir hierdie dag nie.", of: "van",
    doneW: "klaar", missed: "gemis", toCome: "nog", ran: "geloop", days: ["Ma", "Di", "Wo", "Do", "Vr", "Sa", "So"], blocks: "blokke", lang: "EN" }
};

// ---------- state ----------
let setup = null, runs = [], week = monday(new Date()), unsubRuns = null, unsubSetup = null, redraw = () => {};
let mode = null, sel = null, dayIdx = null, addingAt = null, lang = (() => { try { return localStorage.getItem("irr-lang") || "en"; } catch { return "en"; } })();
const L = () => T[lang];

export function irrStart(onUpdate) {
  irrStop(); redraw = onUpdate || (() => {});
  unsubSetup = onSnapshot(dref("irrSetup", "main"), s => { setup = s.exists() ? s.data() : null; watchWeek(); redraw("setup"); }, () => { setup = null; redraw("setup"); });
}
export function irrStop() { if (unsubSetup) unsubSetup(); if (unsubRuns) unsubRuns(); unsubSetup = unsubRuns = null; setup = null; runs = []; }
function watchWeek() {
  if (unsubRuns) { unsubRuns(); unsubRuns = null; }
  if (!irrOn()) { runs = []; return; }
  const w = week;
  unsubRuns = onSnapshot(query(col("irrRuns"), where("week", "==", w)), s => { if (w !== week) return; runs = s.docs.map(d => ({ id: d.id, ...d.data() })); redraw("runs"); },
    e => { console.warn("irrRuns", e.code); runs = []; redraw("runs"); });
}
// The tab shows for the owner / managers, and for members of the irrigation chat group.
export const irrChatId = () => setup?.chatId || "";
export const irrOn = () => !!S.state.me && (S.isManager() || (!!setup?.chatId && S.state.chats.some(c => c.id === setup.chatId && (c.members || []).includes(S.state.user.uid))));
const canPlan = () => S.isManager();
const ensure = () => { if (!unsubRuns && setup && irrOn()) watchWeek(); };

// ---------- data writes ----------
const blk = code => (setup?.blocks || []).find(b => b.code === code);
const flowOf = code => Number(blk(code)?.flow || 0);
function newRun(dIdx, s, block, h) {
  return addDoc(col("irrRuns"), { week, date: addDays(week, dIdx), d: dIdx, s, hrs: h, block, status: "", act: null,
    createdBy: S.state.user.uid, createdAt: serverTimestamp() });
}
const setRun = (r, patch) => updateDoc(dref("irrRuns", r.id), { ...patch, by: S.state.user.uid, at: serverTimestamp() });
const delRun = r => deleteDoc(dref("irrRuns", r.id));
export async function irrSeed(p) { // owner / managers, once: pumps, limits and blocks from the planner workbook
  if (!S.isManager()) throw new Error("Managers only");
  await setDoc(dref("irrSetup", "main"), { pumps: p.pumps, limits: p.limits, blocks: p.blocks, updatedAt: serverTimestamp(), by: S.state.user.uid }, { merge: true });
  return p.blocks.length;
}
const setChat = id => setDoc(dref("irrSetup", "main"), { chatId: id, updatedAt: serverTimestamp(), by: S.state.user.uid }, { merge: true });
async function copyLastWeek() {
  const prev = addDays(week, -7);
  const s = await getDocs(query(col("irrRuns"), where("week", "==", prev)));
  const b = writeBatch(S.db);
  s.docs.forEach(x => { const r = x.data(); b.set(doc(col("irrRuns")), { week, date: addDays(week, r.d), d: r.d, s: r.s, hrs: r.hrs, block: r.block, status: "", act: null, createdBy: S.state.user.uid, createdAt: serverTimestamp() }); });
  await b.commit(); return s.size;
}
// Post a short line in the irrigation group so everyone in it sees what happened.
function post(text) {
  const c = S.state.chats.find(x => x.id === setup?.chatId);
  if (c && !c.archived) try { S.sendText(c, text); } catch (e) { console.warn(e); }
}

// ---------- checks: pump max/min, filter/pipe max flow, max blocks open ----------
function segments(dayRuns) {
  const pts = [...new Set(dayRuns.flatMap(r => [r.s, r.s + r.hrs * 60]))].sort((a, b) => a - b), out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], open = dayRuns.filter(r => r.s <= a && r.s + r.hrs * 60 >= b && r.status !== "missed");
    if (!open.length) continue;
    const flow = Math.round(open.reduce((t, r) => t + flowOf(r.block), 0) * 10) / 10, msgs = [];
    (setup?.pumps || []).forEach(p => {
      const f = open.filter(r => (blk(r.block)?.pump || p.id) === p.id).reduce((t, r) => t + flowOf(r.block), 0);
      if (!f) return;
      if (p.max && f > p.max + 0.01) msgs.push(`${p.name}: ${Math.round(f)} m³/h, over max ${p.max}`);
      if (p.min && f < p.min - 0.01) msgs.push(`${p.name}: ${Math.round(f)} m³/h, under min ${p.min}`);
    });
    (setup?.limits || []).forEach(l => {
      const on = open.filter(r => (blk(r.block)?.limits || []).includes(l.id));
      if (!on.length) return;
      const f = on.reduce((t, r) => t + flowOf(r.block), 0);
      if (l.max && f > l.max + 0.01) msgs.push(`${l.name}: ${Math.round(f)} m³/h, max ${l.max}`);
      if (l.maxOpen && on.length > l.maxOpen) msgs.push(`${l.name}: ${on.length} blocks open, max ${l.maxOpen}`);
    });
    out.push({ a, b, flow, msgs });
  }
  return out;
}
const dayRuns = d => runs.filter(r => r.d === d).sort((a, b) => a.s - b.s || a.block.localeCompare(b.block));
const starts = d => [...new Set(dayRuns(d).map(r => r.s))];
const mark = r => r.status === "done" ? " ✓" : r.status === "missed" ? " ✗" : r.status === "part" ? " ½" : "";

// ---------- screens ----------
export function irrBanner(chatId) {
  ensure();
  if (!setup || chatId !== setup.chatId) return "";
  const t = runs.filter(r => r.date === todayStr());
  if (!t.length) return `<div class="irr-ban" id="irrBan">💧 ${esc(L().title)} – ${esc(L().nothing)} ›</div>`;
  return `<div class="irr-ban" id="irrBan">💧 <b>${esc(L().today)}</b>: ${t.length} ${L().blocks} · ${t.filter(r => r.status).length} ${L().of} ${t.length} ${L().doneW} ›</div>`;
}

export function drawIrr(m, ctx) {
  injectCss(); ensure();
  const isMgr = canPlan();
  if (!mode) mode = isMgr && ctx.wide ? "plan" : "day";
  if (dayIdx === null) dayIdx = Math.max(0, Math.min(6, (new Date().getDay() + 6) % 7));
  const l = L();
  if (!setup?.blocks?.length) {
    m.innerHTML = `<div class="pad small">${isMgr ? "The block list is not loaded yet." : "Irrigation is not set up yet."}</div>`; return;
  }
  const tabs = (isMgr ? [["plan", l.plan], ["day", l.today], ["sum", l.sum]] : [["day", l.today], ["week", l.week], ["sum", l.sum]]);
  const wkLabel = `${parse(week).getDate()} ${parse(week).toLocaleDateString("en-ZA", { month: "short" })} – ${parse(addDays(week, 6)).getDate()} ${parse(addDays(week, 6)).toLocaleDateString("en-ZA", { month: "short" })}`;
  let body = "";
  if (mode === "plan" && isMgr) body = planHtml();
  else if (mode === "sum") body = sumHtml();
  else if (mode === "week") body = weekHtml();
  else body = dayHtml();
  m.innerHTML = `<div class="irr">
    <div class="irr-top"><div class="irr-wk"><button data-iw="-1" aria-label="Previous week">‹</button><b>${esc(wkLabel)}</b><button data-iw="1" aria-label="Next week">›</button></div>
      <button class="irr-lang" id="irrLang">${l.lang}</button></div>
    <div class="irr-tabs">${tabs.map(([k, t]) => `<button data-im="${k}" class="${mode === k ? "on" : ""}">${esc(t)}</button>`).join("")}</div>
    ${body}</div>`;
  wire(m, ctx);
}

function dayChips() {
  const l = L();
  return `<div class="irr-days">${l.days.map((n, i) => { const c = dayRuns(i).length, dt = addDays(week, i);
    return `<button data-iday="${i}" class="${i === dayIdx ? "on" : ""} ${dt === todayStr() ? "td" : ""}">${n}<small>${parse(dt).getDate()}${c ? " · " + c : ""}</small></button>`; }).join("")}</div>`;
}

// Waterman (and manager "Today"): one day, start by start, big buttons.
function dayHtml() {
  const l = L(), dr = dayRuns(dayIdx), ss = starts(dayIdx);
  const done = dr.filter(r => r.status).length, segs = segments(dr);
  let html = dayChips() + `<div class="irr-prog">${done} ${l.of} ${dr.length} ${l.doneW}</div>`;
  if (!dr.length) return html + `<div class="pad small">${l.nothing}</div>` + (canPlan() ? `<div class="pad"><button class="btn sec" data-im="plan">${esc(l.plan)}</button></div>` : "");
  ss.forEach((s, i) => {
    const rs = dr.filter(r => r.s === s), prevEnd = dr.filter(r => r.s < s).reduce((mx, r) => Math.max(mx, r.s + r.hrs * 60), 0);
    const sg = segs.find(x => x.a === s), warn = segs.filter(x => x.a >= s && (i === ss.length - 1 || x.a < ss[i + 1])).flatMap(x => x.msgs);
    html += `<div class="irr-card"><div class="irr-ch"><span class="irr-t">${hm(s)}</span><span class="small">${i === 0 || prevEnd < s ? l.pumpOn + " " + hm(s - 30) + " · " : ""}${sg ? sg.flow + " m³/h" : ""}</span></div>
      ${canPlan() && warn.length ? `<div class="irr-warn">${[...new Set(warn)].map(esc).join("<br>")}</div>` : ""}
      ${rs.map(r => `<div class="irr-run">
        <div class="irr-rh"><b>${esc(r.block)}</b><span>→ ${l.close} ${hm(r.s + r.hrs * 60)}
          ${!r.status && r.createdBy === S.state.user.uid && !canPlan() ? `<button class="irr-sm" data-rh="${r.id}" data-v="-0.5">−</button><button class="irr-sm" data-rh="${r.id}" data-v="0.5">+</button>` : ""}
          ${!r.status ? `<button class="irr-x" data-rdel="${r.id}" aria-label="Remove block">×</button>` : ""}</span></div>
        <div class="irr-bt"><button data-ist="${r.id}" data-v="done" class="${r.status === "done" ? "on g" : ""}">✓ ${l.done}</button>
          <button data-ist="${r.id}" data-v="missed" class="${r.status === "missed" ? "on r" : ""}">✗ ${l.notRun}</button>
          <button data-ist="${r.id}" data-v="part" class="${r.status === "part" ? "on o" : ""}">${l.other}</button></div>
        ${r.status === "part" ? `<div class="irr-act">${l.ranH} <button data-act="${r.id}" data-v="-0.5">−</button><b>${hrs(r.act || 0)}</b><button data-act="${r.id}" data-v="0.5">+</button></div>` : ""}
      </div>`).join("")}
      <div class="irr-add"><button data-add="${s}">+ ${l.add}</button>${addingAt === dayIdx + "_" + s ? addChips(rs) : ""}</div></div>`;
  });
  return html + `<div class="irr-end">${l.endDay}</div>`;
}
function addChips(rs) {
  return `<div class="irr-chips">${(setup.blocks || []).filter(b => !rs.some(r => r.block === b.code)).map(b => `<button data-ab="${esc(b.code)}">${esc(b.code)}</button>`).join("")}</div>`;
}

function weekHtml() {
  const l = L();
  return `<div class="irr-wlist">${l.days.map((n, i) => {
    const dr = dayRuns(i), dt = addDays(week, i), past = dt <= todayStr();
    const ok = dr.filter(r => r.status === "done" || r.status === "part").length, miss = dr.filter(r => r.status === "missed").length;
    const cnt = !dr.length ? "" : past ? `${ok}/${dr.length} ✓${miss ? `  ${miss} ✗` : ""}` : `${dr.length} ${l.blocks}`;
    return `<div class="irr-wd ${dt === todayStr() ? "td" : ""}" data-gd="${i}"><div class="irr-wh"><b>${n} ${parse(dt).getDate()}</b><span class="${miss ? "r" : past ? "g" : ""}">${cnt}</span></div>
      ${starts(i).map(s => `<div class="irr-wl"><b>${hm(s)}</b><span>${dr.filter(r => r.s === s).map(r => esc(r.block) + " →" + hm(r.s + r.hrs * 60) + mark(r)).join(" · ")}</span></div>`).join("")
      || `<span class="small">–</span>`}</div>`; }).join("")}</div>`;
}

function sumRows() {
  const codes = [...new Set(runs.map(r => r.block))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return codes.map(code => {
    const rs = runs.filter(r => r.block === code).sort((a, b) => a.d - b.d || a.s - b.s), hs = rs.map(r => r.hrs);
    const done = rs.filter(r => r.status === "done"), part = rs.filter(r => r.status === "part"), miss = rs.filter(r => r.status === "missed"), come = rs.filter(r => !r.status);
    const h = done.reduce((t, r) => t + r.hrs, 0) + part.reduce((t, r) => t + (r.act || 0), 0);
    const notes = miss.map(r => "missed " + T.en.days[r.d]).concat(part.map(r => `ran ${r.act || 0} of ${r.hrs} h ${T.en.days[r.d]}`));
    return { code, planned: hs.every(x => x === hs[0]) ? `${rs.length} × ${hs[0]} h` : hs.join(" + ") + " h", ran: done.length + part.length, miss: miss.length, come: come.length,
      h, m3: Math.round(h * flowOf(code)), notes: notes.join(", ") };
  });
}
function sumHtml() {
  const l = L(), rows = sumRows();
  if (!rows.length) return `<div class="pad small">${l.nothing}</div>`;
  const tot = rows.reduce((t, r) => ({ ran: t.ran + r.ran, miss: t.miss + r.miss, h: t.h + r.h, m3: t.m3 + r.m3 }), { ran: 0, miss: 0, h: 0, m3: 0 });
  return `<div class="irr-tot">${runs.length} planned · ${tot.ran} ran · ${tot.miss} missed · ${hrs(tot.h)} · ${tot.m3} m³</div>
    <div class="irr-tw"><table class="irr-tab"><thead><tr><th>Block</th><th>Planned</th><th>Ran</th><th>Missed</th><th>To come</th><th>Hours</th><th>m³</th><th>Note</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><b>${esc(r.code)}</b></td><td>${r.planned}</td><td>${r.ran}</td><td class="${r.miss ? "r" : ""}">${r.miss || "–"}</td><td>${r.come || "–"}</td><td>${hrs(r.h)}</td><td>${r.m3}</td><td class="r">${esc(r.notes)}</td></tr>`).join("")}
    </tbody></table></div>`;
}

// Manager: week grid (any start time, each block its own close time) + editor for the chosen start.
function planHtml() {
  const l = L();
  const groups = S.state.chats.filter(c => c.type === "group" && !c.archived);
  let grid = `<div class="irr-bar"><label>Shows in chat group <select id="irrChat"><option value="">– none (only managers) –</option>${groups.map(c => `<option value="${c.id}" ${c.id === setup.chatId ? "selected" : ""}>${esc(S.chatTitle(c))}</option>`).join("")}</select></label>
    <button class="irr-b2" id="irrCopy">Copy last week</button></div><div class="irr-gw"><div class="irr-grid">`;
  for (let d = 0; d < 7; d++) {
    const dr = dayRuns(d), segs = segments(dr), ss = starts(d), dt = addDays(week, d);
    grid += `<div class="irr-col ${dt === todayStr() ? "td" : ""}"><div class="irr-dh">${l.days[d]} ${parse(dt).getDate()}</div>`;
    ss.forEach((s, i) => {
      const rs = dr.filter(r => r.s === s), sg = segs.find(x => x.a === s);
      const warn = [...new Set(segs.filter(x => x.a >= s && (i === ss.length - 1 || x.a < ss[i + 1])).flatMap(x => x.msgs))];
      const on = sel && sel.d === d && sel.s === s;
      grid += `<button class="irr-sc ${on ? "sel" : ""} ${warn.length ? "w" : ""}" data-sel="${d}_${s}"><span class="irr-sh"><b>${hm(s)}</b><small>${sg ? sg.flow + " m³/h" : ""}</small></span>
        ${rs.map(r => `<span class="irr-sr"><span>${esc(r.block)}</span><span class="${r.status === "done" ? "g" : r.status === "missed" ? "r" : r.status === "part" ? "o" : ""}">→${hm(r.s + r.hrs * 60)}${mark(r)}</span></span>`).join("")}
        ${warn.length ? `<span class="irr-w">${warn.map(esc).join("<br>")}</span>` : ""}</button>`;
    });
    grid += `<button class="irr-ns" data-ns="${d}">+ Start time</button></div>`;
  }
  grid += `</div></div>`;
  return grid + editorHtml();
}
function editorHtml() {
  if (!sel) return `<div class="pad small">Tap a start time to change it, or “+ Start time” on a day to add one.</div>`;
  const rs = dayRuns(sel.d).filter(r => r.s === sel.s), segs = segments(dayRuns(sel.d));
  return `<div class="irr-ed"><div class="irr-eh"><b>${L().days[sel.d]} ${parse(addDays(week, sel.d)).getDate()} · start</b>
      <input type="time" id="irrTime" step="1800" value="${hm(sel.s)}"><span class="small">pump on ${hm(sel.s - 30)}</span>
      <button class="irr-x" id="irrDelS" title="Delete this start">🗑</button></div>
    ${rs.map(r => `<div class="irr-er"><div><b>${esc(r.block)}</b><small>open ${hm(r.s)} → close ${hm(r.s + r.hrs * 60)} · ${flowOf(r.block)} m³/h${mark(r)}</small></div>
      <button data-rh="${r.id}" data-v="-0.5" aria-label="Less time">−</button><b class="irr-h">${hrs(r.hrs)}</b><button data-rh="${r.id}" data-v="0.5" aria-label="More time">+</button>
      <button class="irr-x" data-rdel="${r.id}" aria-label="Remove block">×</button></div>`).join("") || `<div class="small">No blocks yet – add them below.</div>`}
    <div class="small" style="margin-top:10px">Add a block at ${hm(sel.s)} (2 h – change with − / +):</div>${addChips(rs).replace(/data-ab=/g, "data-pab=")}
    <div class="small" style="margin-top:10px"><b>Pump flow this day</b></div>
    ${segs.map(g => `<div class="irr-seg ${g.msgs.length ? "w" : ""}"><span>${hm(g.a)}–${hm(g.b)}</span><span class="irr-sb"><i style="width:${Math.min(100, Math.round(g.flow / 1.1))}%"></i></span><b>${g.flow}</b></div>`).join("")}</div>`;
}

// ---------- taps ----------
function wire(m, ctx) {
  const q = (s, f) => m.querySelectorAll(s).forEach(e => e.onclick = ev => { ev.stopPropagation(); f(e, ev); });
  const err = e => ctx.toast(e.message || String(e));
  q("[data-im]", e => { mode = e.dataset.im; ctx.render(); });
  q("[data-iw]", e => { week = addDays(week, 7 * Number(e.dataset.iw)); sel = null; runs = []; watchWeek(); ctx.render(); });
  q("#irrLang", () => { lang = lang === "en" ? "af" : "en"; try { localStorage.setItem("irr-lang", lang); } catch {} ctx.render(); });
  q("[data-iday]", e => { dayIdx = Number(e.dataset.iday); addingAt = null; ctx.render(); });
  q("[data-gd]", e => { dayIdx = Number(e.dataset.gd); mode = "day"; ctx.render(); });
  const byId = id => runs.find(r => r.id === id);
  q("[data-ist]", e => {
    const r = byId(e.dataset.ist), v = e.dataset.v, nv = r.status === v ? "" : v;
    const patch = { status: nv }; if (nv === "part") patch.act = r.act || Math.max(0.5, r.hrs - 1);
    setRun(r, patch).catch(err);
    const day = L().days[r.d] + " " + parse(r.date).getDate();
    if (nv === "missed") post(`💧 ${day}: ${r.block} not run (${hm(r.s)}) – Nie geloop`);
    if (nv === "done") { const rest = runs.filter(x => x.d === r.d && x.s === r.s && x.id !== r.id); if (rest.length && rest.every(x => x.status === "done")) post(`💧 ${day} ${hm(r.s)} start done ✓ ${[r, ...rest].map(x => x.block).join(", ")}`); else if (!rest.length) post(`💧 ${day} ${hm(r.s)}: ${r.block} done ✓`); }
  });
  q("[data-act]", e => { const r = byId(e.dataset.act); const a = Math.max(0.5, Math.min(24, (r.act || 0) + Number(e.dataset.v)));
    setRun(r, { act: a }).catch(err); clearTimeout(wire._p); wire._p = setTimeout(() => post(`💧 ${L().days[r.d]} ${parse(r.date).getDate()}: ${r.block} ran ${a} of ${r.hrs} h`), 4000); });
  q("[data-rh]", e => { const r = byId(e.dataset.rh); setRun(r, { hrs: Math.max(0.5, Math.min(24, r.hrs + Number(e.dataset.v))) }).catch(err); });
  q("[data-rdel]", e => { const r = byId(e.dataset.rdel); if (r && !r.status) delRun(r).catch(err); });
  q("[data-add]", e => { const k = dayIdx + "_" + e.dataset.add; addingAt = addingAt === k ? null : k; ctx.render(); });
  q("[data-ab]", e => { const s = Number(addingAt.split("_")[1]); newRun(dayIdx, s, e.dataset.ab, 2).catch(err); addingAt = null;
    post(`💧 ${L().days[dayIdx]} ${parse(addDays(week, dayIdx)).getDate()}: ${e.dataset.ab} added at ${hm(s)}`); });
  // planner
  q("[data-sel]", e => { const [d, s] = e.dataset.sel.split("_").map(Number); sel = { d, s }; ctx.render(); });
  q("[data-ns]", e => {
    const d = Number(e.dataset.ns), ex = starts(d), last = dayRuns(d).reduce((mx, r) => Math.max(mx, r.s + r.hrs * 60), 0);
    let s = ex.length ? Math.min(last, 22 * 60) : 8 * 60; while (ex.includes(s)) s += 30;
    sel = { d, s, fresh: true }; ctx.render();
  });
  q("[data-pab]", e => { newRun(sel.d, sel.s, e.dataset.pab, 2).catch(err); });
  const ti = m.querySelector("#irrTime");
  if (ti) ti.onchange = () => {
    const ns = toMin(ti.value); if (isNaN(ns)) return;
    const rs = dayRuns(sel.d).filter(r => r.s === sel.s);
    Promise.all(rs.map(r => setRun(r, { s: ns }))).catch(err); sel = { d: sel.d, s: ns }; ctx.render();
  };
  q("#irrDelS", () => { const rs = dayRuns(sel.d).filter(r => r.s === sel.s);
    if (rs.some(r => r.status)) return ctx.toast("Some blocks here are already ticked – remove the others one by one.");
    if (!rs.length || confirm(`Delete the ${hm(sel.s)} start (${rs.length} blocks)?`)) { rs.forEach(r => delRun(r).catch(err)); sel = null; ctx.render(); } });
  const ch = m.querySelector("#irrChat"); if (ch) ch.onchange = () => setChat(ch.value).then(() => ctx.toast(ch.value ? "Irrigation now shows in that group." : "Only managers see irrigation now.")).catch(err);
  q("#irrCopy", async () => {
    if (runs.length && !confirm("This week already has blocks. Add last week's on top?")) return;
    try { const n = await copyLastWeek(); ctx.toast(n ? `Copied ${n} blocks from last week.` : "Last week was empty."); } catch (e) { err(e); }
  });
}

let cssDone = false;
function injectCss() {
  if (cssDone) return; cssDone = true;
  const st = document.createElement("style");
  st.textContent = `
.irr{padding-bottom:90px}.irr .small{color:var(--mut);font-size:13px}
.irr-top{display:flex;justify-content:space-between;align-items:center;padding:10px 12px 4px}
.irr-wk{display:flex;align-items:center;gap:8px}.irr-wk button{width:36px;height:36px;border:1px solid var(--line);background:#fff;border-radius:8px;font-size:18px}
.irr-lang{height:34px;padding:0 12px;border:1px solid var(--g2);background:#fff;color:var(--g);border-radius:17px;font-weight:700}
.irr-tabs{display:flex;gap:6px;padding:6px 12px}.irr-tabs button{flex:1;height:40px;border:1px solid var(--line);background:#fff;border-radius:8px;font-weight:600;color:var(--g)}
.irr-tabs button.on{background:var(--g2);color:#fff;border-color:var(--g2)}
.irr-days{display:flex;gap:4px;padding:6px 12px;overflow-x:auto}.irr-days button{flex:1;min-width:44px;border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 2px;font-weight:700;display:flex;flex-direction:column;align-items:center}
.irr-days button small{font-weight:400;font-size:11px;color:var(--mut)}.irr-days button.td{border-color:#1f5f99}.irr-days button.on{background:#1f5f99;color:#fff}.irr-days button.on small{color:#dce9f5}
.irr-prog{padding:6px 16px;font-weight:600;color:var(--mut)}
.irr-card{background:#fff;margin:8px 12px;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.irr-ch{display:flex;justify-content:space-between;align-items:baseline;padding:8px 14px;background:#eef3f8}.irr-t{font-size:22px;font-weight:800}
.irr-warn{background:#fdebdd;color:#9a3412;font-size:13px;font-weight:600;padding:6px 14px}
.irr-run{padding:10px 14px;border-top:1px solid #eee}.irr-rh{display:flex;justify-content:space-between;align-items:center;gap:6px}.irr-rh b{font-size:18px}.irr-rh span{color:var(--mut);display:flex;align-items:center;gap:6px}
.irr-bt{display:flex;gap:6px;margin-top:8px}.irr-bt button{flex:1;height:46px;border:1px solid #c9cec6;background:#fff;border-radius:8px;font-weight:700;font-size:14px}
.irr-bt .on.g{background:#2e7d4f;border-color:#2e7d4f;color:#fff}.irr-bt .on.r{background:#c2410c;border-color:#c2410c;color:#fff}.irr-bt .on.o{background:#b45309;border-color:#b45309;color:#fff}
.irr-act{display:flex;align-items:center;gap:10px;margin-top:8px}.irr-act button{width:46px;height:40px;border:1px solid #c9cec6;background:#fff;border-radius:8px;font-size:18px}.irr-act b{min-width:44px;text-align:center}
.irr-x{width:32px;height:32px;border:0;background:#f2f3f0;border-radius:6px;color:#666;font-size:15px}.irr-sm{width:30px;height:30px;border:1px solid #c9cec6;background:#fff;border-radius:6px}
.irr-add{padding:8px 14px 12px;border-top:1px solid #eee}.irr-add>button{width:100%;height:40px;border:1px dashed #aeb5aa;background:none;border-radius:8px;color:#1f5f99;font-weight:700}
.irr-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px}.irr-chips button{height:34px;padding:0 10px;border:1px solid #c9cec6;background:#fff;border-radius:17px}
.irr-end{text-align:center;color:var(--mut);font-size:13px;padding:8px}
.irr-wlist{padding:6px 12px;display:flex;flex-direction:column;gap:8px}.irr-wd{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px 14px;cursor:pointer}.irr-wd.td{border:2px solid #1f5f99;background:#eef3f8}
.irr-wh{display:flex;justify-content:space-between}.irr-wl{display:flex;gap:10px;font-size:13px;line-height:19px}.irr-wl b{width:42px;flex:none}
.irr .g{color:#2e7d4f;font-weight:600}.irr .r{color:#c2410c;font-weight:600}.irr .o{color:#b45309;font-weight:600}
.irr-tot{padding:8px 16px;font-weight:600}.irr-tw{overflow-x:auto;padding:0 12px}.irr-tab{border-collapse:collapse;width:100%;min-width:620px;background:#fff;font-size:13px}
.irr-tab th,.irr-tab td{padding:6px 8px;border-bottom:1px solid #eee;text-align:left}.irr-tab th{color:var(--mut);font-size:12px}
.irr-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:6px 12px}.irr-bar select{height:36px;border-radius:8px;border:1px solid #c9cec6;margin-left:6px;max-width:220px}
.irr-b2{height:36px;padding:0 12px;border:1px solid #c9cec6;background:#fff;border-radius:8px}
.irr-gw{overflow-x:auto;padding:4px 12px}.irr-grid{display:grid;grid-template-columns:repeat(7,minmax(120px,1fr));gap:6px;min-width:880px}
.irr-col{background:#ebede7;border-radius:10px;padding:6px 5px;display:flex;flex-direction:column;gap:5px}.irr-col.td{background:#e3eef7}.irr-dh{font-weight:700;padding:2px 3px}
.irr-sc{display:flex;flex-direction:column;gap:1px;text-align:left;background:#fff;border:1px solid #dce0d8;border-radius:8px;padding:6px 7px;font:inherit;font-size:12px;cursor:pointer}
.irr-sc.sel{border:2px solid #1f5f99}.irr-sc.w{border-color:#e8a27a}.irr-sh{display:flex;justify-content:space-between;font-size:14px}.irr-sh small{font-size:11px;color:var(--mut)}
.irr-sr{display:flex;justify-content:space-between;gap:4px}.irr-sr span:first-child{font-weight:600}
.irr-w{background:#fdebdd;color:#9a3412;font-weight:600;font-size:11px;border-radius:4px;padding:3px 4px;margin-top:3px}
.irr-ns{height:30px;border:1px dashed #aeb5aa;background:none;border-radius:6px;font-size:12px;color:var(--mut)}
.irr-ed{background:#fff;border:1px solid #dce0d8;border-radius:12px;margin:10px 12px;padding:12px 14px}
.irr-eh{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:8px}.irr-eh input{height:36px;font-size:16px;border:1px solid #c9cec6;border-radius:8px;padding:0 8px}
.irr-er{display:flex;align-items:center;gap:6px;border:1px solid #eee;border-radius:8px;padding:6px 8px;margin-top:6px}.irr-er>div{flex:1;min-width:0;display:flex;flex-direction:column}.irr-er small{color:var(--mut)}
.irr-er>button{width:34px;height:34px;border:1px solid #c9cec6;background:#fff;border-radius:6px;font-size:16px}.irr-er .irr-x{border:0}.irr-h{min-width:40px;text-align:center}
.irr-seg{display:flex;align-items:center;gap:8px;font-size:13px;margin-top:3px}.irr-seg span:first-child{width:96px;color:var(--mut)}.irr-sb{flex:1;height:10px;background:#eef0ec;border-radius:5px;overflow:hidden}
.irr-sb i{display:block;height:100%;background:#5b9bd5}.irr-seg.w .irr-sb i{background:#e07a3f}.irr-seg.w b{color:#9a3412}
.irr-ban{background:#e3eef7;color:#1f5f99;padding:8px 14px;font-size:14px;cursor:pointer;border-bottom:1px solid #cfe0ef}`;
  document.head.appendChild(st);
}
