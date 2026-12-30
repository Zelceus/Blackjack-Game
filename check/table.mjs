import { execFileSync, spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync('shots', { recursive: true });
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 26, timeout: 60000 }).toString();
const nodes = () => [...String(spawnSync('adb', ['shell', 'uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml; rm -f /sdcard/u.xml'], { maxBuffer: 1 << 26, timeout: 40000 }).stdout).matchAll(/<node [^>]*>/g)].map(([t]) => { const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(t) || [, ''])[1]; const b = at('bounds').match(/-?\d+/g).map(Number); return { text: at('text') || at('content-desc'), x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0] }; });
const tap = async (re) => { for (let i = 0; i < 40; i++) { const x = nodes().find((v) => re.test(v.text) && v.w > 0); if (x) { adb('shell', `input tap ${Math.round(x.x)} ${Math.round(x.y)}`); return; } await wait(500); } throw new Error('no ' + re); };
const log = fs.openSync('/tmp/logcat.txt', 'w');
try {
  adb('shell', 'settings put secure immersive_mode_confirmations confirmed'); adb('shell', 'wm size 720x1440'); adb('shell', 'wm density 300');
  adb('install', '-r', process.argv[2]); adb('logcat', '-c'); spawn('adb', ['logcat'], { stdio: ['ignore', log, log] }).unref();
  adb('shell', 'am start -W -n app.blazinblackjack/.MainActivity'); await wait(6000);
  await tap(/^Single player/); await wait(800); await tap(/^Start$/);
  const from = Date.now();
  for (let i = 0; i < 14; i++) { await wait(2500); let ok = 'alive'; try { adb('shell', 'echo hi'); fs.writeFileSync(`shots/${process.argv[3]}-${String(i).padStart(2, '0')}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26, timeout: 30000 })); } catch (e) { ok = e.message.slice(0, 120); } console.log(Math.round((Date.now() - from) / 1000), 's', ok, 'emulator running:', spawnSync('pgrep', ['-f', 'qemu-system']).status === 0); if (ok !== 'alive') break; }
} catch (e) { console.log('FAILED', e.message); }
const lines = fs.readFileSync('/tmp/logcat.txt', 'utf8').split('\n'); console.log(lines.slice(-60).map((l) => l.slice(0, 220)).join('\n'));
process.exit(0);
