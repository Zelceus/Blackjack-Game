// Drives the real app on a real Android system (an emulator), by what the screen reader sees.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 26 }).toString();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync('shots', { recursive: true });
let n = 0;
const shot = (name) => { fs.writeFileSync(`shots/a${String(++n).padStart(2, '0')}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 })); };
function nodes() {
  const r = spawnSync('adb', ['shell', 'uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml; rm -f /sdcard/u.xml'], { maxBuffer: 1 << 26 });
  const xml = r.stdout.toString();
  return [...xml.matchAll(/<node [^>]*>/g)].map(([t]) => { const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(t) || [, ''])[1].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'"); const b = at('bounds').match(/-?\d+/g).map(Number); return { text: at('text'), desc: at('content-desc'), id: at('resource-id'), cls: at('class'), pkg: at('package'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0], h: b[3] - b[1] }; });
}
async function find(re, ms = 25000, ok = () => true) {
  const end = Date.now() + ms;
  let all = [];
  while (Date.now() < end) { all = nodes(); const hit = all.find((x) => (re.test(x.text) || re.test(x.desc)) && x.w > 0 && ok(x)); if (hit) return hit; await wait(500); }
  shot('missing');
  throw new Error(`not on the screen: ${re}; there is ${JSON.stringify(all.map((x) => x.text || x.desc).filter(Boolean)).slice(0, 1500)}`);
}
const tapAt = (x, y) => adb('shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y)));
const tap = async (re, ms, ok) => { const x = await find(re, ms, ok); tapAt(x.x, x.y); return x; };
try {
  adb('install', '-r', 'check/app.apk');
  adb('push', 'check/photo.jpg', '/sdcard/Pictures/photo.jpg');
  adb('shell', 'content call --method scan_volume --uri content://media --arg external_primary');
  adb('shell', 'settings put secure immersive_mode_confirmations confirmed');
  adb('shell', 'wm size 720x1440'); adb('shell', 'wm density 300');
  adb('logcat', '-c');
  adb('shell', 'am start -W -n app.blazinblackjack/.MainActivity');
  await wait(6000); shot('home');
  console.log('screen', adb('shell', 'dumpsys window displays | grep -m1 cur=').trim());
  await tap(/^Player icon$/); await wait(1200); shot('icon');
  await tap(/^Choose a picture$/); await wait(4000); shot('picker');
  let p = nodes(); console.log('picker', p[0] && p[0].pkg, JSON.stringify(p.map((x) => x.text || x.desc).filter(Boolean)).slice(0, 700));
  await tap(/^(Photo taken|Media taken|Image taken)|photo\.jpg/i, 20000); await wait(3000); shot('chosen');
  await tap(/^Use this picture$/); await wait(1200); shot('saved');
  await tap(/^Done$/); await wait(800);
  // And once more, but changing one's mind: the page must be able to ask again afterwards.
  await tap(/^Player icon$/); await tap(/^Choose another$/); await wait(3500); adb('shell', 'input keyevent BACK'); await wait(2000); shot('cancelled');
  await tap(/^Choose another$/); await wait(3500); p = nodes(); console.log('picker again', p[0] && p[0].pkg); adb('shell', 'input keyevent BACK'); await wait(1500);
  await tap(/^Done$/); await wait(500);
  await tap(/^Single player/); await wait(1500); shot('solo'); await tap(/^Start$/); await wait(5500); shot('cut'); await tap(/^Cut$/); await wait(6500); shot('bet');
  await tap(/^Add \$25$/); await wait(500); await tap(/^Deal/); await wait(8000); shot('deal'); await wait(8000); shot('later');
  // Restart: the icon is still there.
  adb('shell', 'am force-stop app.blazinblackjack'); adb('shell', 'am start -W -n app.blazinblackjack/.MainActivity'); await wait(5000);
  await tap(/^Multiplayer/); await wait(1500); shot('multi');
  console.log('ANDROID OK');
} catch (e) { console.log('ANDROID FAILED', e.message); process.exitCode = 1; } finally {
  const log = adb('logcat', '-d'); console.log('crashes', (log.match(/FATAL EXCEPTION[\s\S]{0,900}/g) || []).filter((x) => x.includes('blazin')).join('\n---\n') || 'none');
  console.log('system', log.split('\n').filter((l) => /blazin|DEBUG   :|lowmemory|am_kill|SIG/.test(l) && !/Dexopt|dex2oat|PackageManager|Finsky/.test(l)).slice(0, 60).map((l) => l.slice(0, 260)).join('\n'));
  console.log('events', adb('shell', 'logcat -d -b events | grep blazin | head -40'));
  console.log('page', log.split('\n').filter((l) => /chromium.*(CONSOLE|ERROR)|BlazinBlackjack/.test(l)).slice(-12).join('\n'));
}
