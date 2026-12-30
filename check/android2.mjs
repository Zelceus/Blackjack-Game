// Two real Android systems (emulators) that find each other over their (virtual) Bluetooth radios:
// one hosts, the other joins, they play, one of them loses Bluetooth and comes back.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync('shots', { recursive: true });
let n = 0;
class Phone {
  constructor(serial, name) { this.serial = serial; this.name = name; }
  adb(...a) { return execFileSync('adb', ['-s', this.serial, ...a], { maxBuffer: 1 << 26, timeout: 60000 }).toString(); }
  sh(c) { return this.adb('shell', c); }
  shot(what) { try { fs.writeFileSync(`shots/b${String(++n).padStart(2, '0')}-${this.name}-${what}.png`, execFileSync('adb', ['-s', this.serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26, timeout: 30000 })); } catch (e) { console.log('no picture', e.message.slice(0, 100)); } }
  nodes() {
    const r = spawnSync('adb', ['-s', this.serial, 'shell', 'uiautomator dump /sdcard/u.xml >/dev/null 2>&1; cat /sdcard/u.xml; rm -f /sdcard/u.xml'], { maxBuffer: 1 << 26, timeout: 40000 });
    return [...String(r.stdout).matchAll(/<node [^>]*>/g)].map(([t]) => { const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(t) || [, ''])[1].replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'"); const b = at('bounds').match(/-?\d+/g).map(Number); return { text: at('text'), desc: at('content-desc'), on: at('enabled') === 'true', x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, w: b[2] - b[0] }; });
  }
  words() { return this.nodes().map((x) => x.text || x.desc).filter(Boolean); }
  async find(re, ms = 40000) {
    const end = Date.now() + ms; let all = [];
    while (Date.now() < end) { all = this.nodes(); const hit = all.find((x) => (re.test(x.text) || re.test(x.desc)) && x.w > 0 && x.on); if (hit) return hit; await wait(400); }
    this.shot('missing');
    throw new Error(`${this.name}: not on the screen: ${re}; there is ${JSON.stringify(all.map((x) => x.text || x.desc).filter(Boolean)).slice(0, 900)}`);
  }
  async tap(re, ms) { const x = await this.find(re, ms); this.sh(`input tap ${Math.round(x.x)} ${Math.round(x.y)}`); await wait(700); return x; }
  start() { this.sh('am start -W -n app.blazinblackjack/.MainActivity'); }
}
const host = new Phone('emulator-5554', 'host'); const guest = new Phone('emulator-5556', 'guest');
const both = [host, guest];
try {
  for (const p of both) {
    p.sh('wm size 720x1440'); p.sh('wm density 300');
    p.sh('settings put secure immersive_mode_confirmations confirmed');
    p.adb('install', '-r', 'check/app.apk');
    for (const x of ['SCAN', 'ADVERTISE', 'CONNECT']) p.sh(`pm grant app.blazinblackjack android.permission.BLUETOOTH_${x}`);
    p.sh('svc bluetooth enable'); p.adb('push', 'check/photo.jpg', '/sdcard/Pictures/photo.jpg'); p.sh('content call --method scan_volume --uri content://media --arg external_primary');
    p.adb('logcat', '-c'); p.start(); await wait(6000);
  }
  console.log('bluetooth', both.map((p) => p.sh('settings get global bluetooth_on').trim()).join());
  await host.tap(/^Player icon$/); await host.tap(/^Choose a picture$/); await wait(3000); await host.tap(/^(Photo|Media|Image) taken|photo\.jpg/i); await wait(2500); await host.tap(/^Use this picture$/); await host.tap(/^Done$/);
  for (const p of both) { await p.tap(/^Multiplayer/); await p.tap(/^Bluetooth/); }
  await host.tap(/^Host/); await wait(4000); host.shot('room'); console.log('host sees', JSON.stringify(host.words()).slice(0, 500));
  await guest.tap(/^Join/); await guest.find(/Player's room|room/i, 60000); await wait(1000); guest.shot('rooms');
  const room = await guest.find(/^Player's room/, 60000); guest.sh(`input tap ${Math.round(room.x)} ${Math.round(room.y)}`);
  await guest.tap(/^Ready$/, 60000); await wait(6000); guest.shot('lobby'); host.shot('lobby');
  console.log('IN THE SAME ROOM OVER BLUETOOTH');
  await host.tap(/^Start$/); await wait(6000); host.shot('cut'); guest.shot('cut');
  await host.tap(/^Cut$/); await wait(7000);
  for (const p of both) { p.shot('bet'); await p.tap(/^Add \$25$/); await p.tap(/^Deal/); }
  await wait(7000); for (const p of both) p.shot('dealt');
  // The guest's Bluetooth goes away.
  guest.sh('svc bluetooth disable'); 
  for (let i = 0; i < 12; i++) { await wait(1500); if (host.words().some((x) => /Waiting for/.test(x))) break; }
  host.shot('hold'); guest.shot('lost'); console.log('host says', host.words().filter((x) => /Waiting|Lost|wait/.test(x)).join(' | '));
  await wait(3000); guest.sh('svc bluetooth enable');
  for (let i = 0; i < 40; i++) { await wait(1500); const w = host.words(); if (w.length && !w.some((x) => /Waiting for|Awaiting/.test(x))) break; }
  await wait(2500); host.shot('after'); guest.shot('after'); console.log('host', JSON.stringify(host.words()).slice(-500)); console.log('guest', JSON.stringify(guest.words()).slice(-500));
  // The guest closes the app and opens it again.
  guest.sh('am force-stop app.blazinblackjack'); await wait(1500); guest.start();
  await guest.find(/^Go back$/, 30000); guest.shot('offer'); await guest.tap(/^Go back$/); await wait(16000); guest.shot('back'); host.shot('back');
  console.log('guest', JSON.stringify(guest.words()).slice(-400));
  console.log('TWO ANDROIDS OK');
} catch (e) { console.log('TWO ANDROIDS FAILED', e.message); process.exitCode = 1; } finally {
  for (const p of both) { try { const log = p.adb('logcat', '-d'); console.log(p.name, 'crashes', (log.match(/FATAL EXCEPTION[\s\S]{0,900}/g) || []).filter((x) => x.includes('blazin')).join('\n---\n') || 'none'); console.log(log.split('\n').filter((l) => /BlazinBlackjack|chromium.*CONSOLE/.test(l)).slice(-14).join('\n')); } catch (e) { console.log(p.name, 'gone', e.message.slice(0, 120)); } }
}
