// v60b crash check: drives the app's WebView on the virtual phone (Chrome DevTools protocol) and calls each
// WorkLoc function the agree screen uses, one by one, printing the result. A crash shows in the crash buffer after.
import { execSync } from "node:child_process";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
const pg = pages.find(p => /dreem-chat/.test(p.url)) || pages[0];
console.log("PAGE", pg && pg.url);
const ws = new WebSocket(pg.webSocketDebuggerUrl);
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
let id = 0; const waiting = {};
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && waiting[d.id]) { waiting[d.id](d); delete waiting[d.id]; } };
const ev = (expr, ms = 20000) => new Promise(res => {
  const n = ++id; waiting[n] = res;
  ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression: expr, awaitPromise: true, returnByValue: true } }));
  setTimeout(() => { if (waiting[n]) { delete waiting[n]; res({ timeout: true }); } }, ms);
});
const step = async (name, expr, ms) => {
  const r = await ev(`(async () => { try { return JSON.stringify(await (${expr})); } catch (e) { return "ERROR " + (e && (e.message || e)); } })()`, ms);
  console.log("STEP", name, "=>", r.timeout ? "TIMEOUT (app gone?)" : JSON.stringify(r.result && r.result.result && r.result.result.value));
};
await step("plugins", "Object.keys(window.Capacitor.Plugins)");
await step("status", "window.Capacitor.Plugins.WorkLoc.status()");
for (const p of ["ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION", "ACCESS_BACKGROUND_LOCATION"]) { try { execSync(`adb shell pm grant com.dreemapps.teamchat android.permission.${p}`); console.log("granted", p); } catch (e) { console.log("grant failed", p, String(e.message).slice(0, 120)); } }
await step("status after grant", "window.Capacitor.Plugins.WorkLoc.status()");
await step("askLocation", "window.Capacitor.Plugins.WorkLoc.askLocation()");
await step("askBackground", "window.Capacitor.Plugins.WorkLoc.askBackground()");
await step("start", "window.Capacitor.Plugins.WorkLoc.start({ uid: 'TESTcrashcheck01', key: 'k'.repeat(40), url: 'https://api-996759068285.africa-south1.run.app', org: 'dreem' })");
await sleep(25000);
await step("status after start", "window.Capacitor.Plugins.WorkLoc.status()");
await step("store helpers", "import('./js/store.js').then(S => ({ avail: S.bgLocAvailable(), native: S.isNativeApp() }))");
await step("stop", "window.Capacitor.Plugins.WorkLoc.stop()");
await step("testCrash (crash reporter test – the app should close now)", "window.Capacitor.Plugins.WorkLoc.testCrash()", 5000);
ws.close();
process.exit(0);
