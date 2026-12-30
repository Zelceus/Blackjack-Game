// Plays two rounds online for real, to see that friends can: one browser runs the app and hosts a
// room, another opens the invite link. Everything between them goes over the internet, through the
// same relays the app uses. Along the way it looks at the pictures, too: cards have to show their
// faces, and nothing may be left lying in the corner of the screen. Player icons have to come through,
// and the friend leaves, comes back, and comes back once more after closing the page.
// The "Put the web copy online" action runs this after every update.
//
//   npm install --no-save playwright && npx playwright install webkit
//   node tools/play-online.mjs https://zelceus.github.io/Blackjack-Game/     the real web copy
//   node tools/play-online.mjs                                               the one in dist/web
//   GUEST=webkit node tools/play-online.mjs ...                              the friend has an iPhone
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { chromium, devices, webkit } from 'playwright';

const root = new URL('..', import.meta.url).pathname;
const site = process.argv[2] || 'http://localhost:9140/';
const types = { html: 'text/html', js: 'text/javascript', json: 'application/json', png: 'image/png' };
const server = process.argv[2] ? null : http.createServer((q, r) => {
  const file = `${root}dist/web/${new URL(q.url, 'http://x').pathname.slice(1) || 'index.html'}`;
  if (!fs.existsSync(file)) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': types[file.split('.').pop()] || 'application/octet-stream' });
  r.end(fs.readFileSync(file));
}).listen(9140);

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const iphone = process.env.GUEST === 'webkit'; // Safari's engine
const other = iphone ? await webkit.launch() : browser;
const errors = [];
async function phone(name, url, from = browser) {
  const context = await from.newContext(from === browser ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true } : devices['iPhone 15 landscape']);
  const page = await context.newPage();
  // Every frame: is a card or a flying chip showing in the very corner, where nothing belongs?
  await page.addInitScript(() => {
    window.__stray = [];
    const look = () => {
      for (const el of document.querySelectorAll('.flight, .table .card')) {
        const r = (el.firstElementChild || el).getBoundingClientRect();
        if (r.width && Math.abs(r.left + r.width / 2) < 12 && Math.abs(r.top + r.height / 2) < 12 && Number(getComputedStyle(el).opacity) > 0.05) window.__stray.push(el.className);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url);
  await page.waitForFunction(() => window.__app);
  return page;
}
const tap = (page, name) => page.getByRole('button', { name }).first().tap({ timeout: 15000 });
/** How much of a picture is as light as the face of a card. The back of one is mostly red. */
let paper = null;
async function light(png) {
  paper = paper || await (await browser.newContext()).newPage();
  return paper.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 215 && d[i + 2] > 190) n++;
    return n / (d.length / 4);
  }, `data:image/png;base64,${png.toString('base64')}`);
}
/** My own cards and the house's open one, as they look on the screen. */
async function facesShow(page, who) {
  await wait(900);
  const boxes = await page.evaluate(() => [...document.querySelectorAll('.actor.hand .card.up, .actor.house .card.up')].map((c) => { const r = c.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }));
  if (boxes.length < 3) return false; // the moment has passed
  const seen = [];
  for (const b of boxes) seen.push(await light(await page.screenshot({ clip: { x: b.x + b.width * 0.06, y: b.y + b.height * 0.05, width: b.width * 0.3, height: b.height * 0.8 } })));
  assert.ok(seen.every((x) => x > 0.4), `${who}: cards show their faces (${seen.map((x) => x.toFixed(2))})`);
  return true;
}
/** Choose a player icon: a plain picture in one color, as if it came from the phone. */
async function icon(page, color) {
  const data = await page.evaluate((c) => {
    const el = Object.assign(document.createElement('canvas'), { width: 1200, height: 900 });
    const g = el.getContext('2d');
    g.fillStyle = c;
    g.fillRect(0, 0, 1200, 900);
    return el.toDataURL('image/jpeg').split(',')[1];
  }, color);
  await page.locator('input[type=file]').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') });
  await tap(page, 'Use this picture');
  await tap(page, 'Done');
  return page.evaluate(() => window.__app.icons.url(window.__app.icon));
}
const faces = (page) => page.evaluate(() => window.__app.screen.seats.slice(0, 2).map((x) => (x.plate.classList.contains('faced') ? x.face.src : null)));
const seated = (page) => page.waitForFunction(() => { const a = window.__app; const s = a.screen; return a.session && a.session.state === 'playing' && s.view && !s.view.seats[1].cpu && !s.paused; }, null, { timeout: 60000 });
const mode = (page, m) => page.waitForFunction((x) => window.__app.screen.mode === x, m, { timeout: 45000 });

try {
  if (process.argv[2]) {
    const answer = await (await fetch(`${site}version.json`)).json();
    const mine = JSON.parse(fs.readFileSync(`${root}dist/web/version.json`, 'utf8'));
    assert.deepEqual(answer, mine, 'the web copy is the newest version');
    console.log(`the web copy is up, version ${answer.version}`);
  }
  // Against the real site the host is the app itself, the way it sits in the Android and iPhone apps.
  const host = await phone('host', server ? site : `file://${root}dist/index.html`);
  await tap(host, 'Player icon');
  const pictures = [await icon(host, '#c03020')];
  await tap(host, 'Multiplayer');
  await host.getByLabel('Your name').fill('Host');
  await tap(host, /^Online/);
  await tap(host, /^Host/);
  await host.getByText('Waiting for players').waitFor({ timeout: 30000 });
  await host.getByText('Show in the list of open rooms').tap(); // a private room
  const code = (await host.locator('.code').textContent()).replace(' ', '');
  await host.getByRole('button', { name: 'Copy invite link' }).waitFor({ timeout: 15000 });
  console.log('the app offers an invite link');

  const guest = await phone('guest', `${site}#${code}`, other);
  console.log(`the friend has ${iphone ? 'an iPhone, with Safari\u2019s engine,' : 'Chrome,'} version ${other.version()}`);
  await guest.getByLabel('Your name').fill('Friend');
  await guest.locator('.dialog').getByRole('button', { name: 'Join' }).tap();
  await guest.getByRole('button', { name: 'Ready' }).waitFor({ timeout: 40000 });
  console.log('the friend got in through the link');
  await tap(guest, 'Player icon');
  pictures.push(await icon(guest, '#2040c0'));
  await tap(guest, 'Ready');
  await wait(600);
  await tap(host, 'Start');
  await mode(host, 'cut');
  await tap(host, 'Cut');
  const both = [host, guest];
  const looked = new Set();
  for (let round = 1; round <= 2; round++) {
    await Promise.all(both.map((p) => p.waitForFunction((n) => window.__app.screen.mode === 'bet' && window.__app.screen.view.round === n, round, { timeout: 90000 })));
    for (const p of both) { await p.getByLabel('Add $5', { exact: true }).tap(); await tap(p, /^Deal/); }
    const end = Date.now() + 90000;
    while (Date.now() < end && await guest.evaluate((n) => window.__app.screen.view.round === n && window.__app.screen.view.phase !== 'clear', round)) {
      for (const p of both) {
        const m = await p.evaluate(() => window.__app.screen.mode);
        if (m === 'play' && !looked.has(p) && await facesShow(p, p === host ? 'host' : 'friend')) looked.add(p);
        if (m === 'play') await p.getByRole('button', { name: 'Hold' }).tap({ timeout: 1000 }).catch(() => {});
        if (m === 'insure') await p.getByRole('button', { name: 'No thanks' }).tap({ timeout: 1000 }).catch(() => {});
      }
      await wait(100);
    }
    console.log(`round ${round} played`);
  }
  const look = (p) => p.evaluate(() => ({
    money: window.__app.screen.view.seats.map((s) => [s.name, s.cash, s.cpu]),
    relays: window.__app.internet.relays.filter((r) => r.up).length,
    direct: [...window.__app.internet.wires.values()].some((w) => w.direct),
    sound: window.__app.sound.ctx && window.__app.sound.ctx.state,
  }));
  // The game goes on, and a bet reaches the friend a moment later. So look until both show the same.
  let [a, b] = [];
  for (let i = 0; i < 25; i++) {
    await wait(300);
    [a, b] = await Promise.all(both.map(look));
    if (JSON.stringify(a.money) === JSON.stringify(b.money)) break;
  }
  assert.deepEqual(a.money, b.money, 'both see the same money');
  assert.equal(b.money[1][0], 'Friend');
  assert.equal(b.money[1][2], false);
  for (const p of both) assert.deepEqual(await faces(p), pictures, 'both see both icons');
  console.log('player icons came through');

  // The friend leaves and goes back, and then has to open the page again in the middle of the game.
  await guest.getByRole('button', { name: 'Menu' }).tap();
  await tap(guest, /^Leave, and let a CPU/);
  await host.waitForFunction(() => window.__app.screen.view.seats[1].cpu, null, { timeout: 20000 });
  assert.equal(await host.evaluate(() => window.__app.screen.view.seats[1].name), 'Friend');
  await tap(guest, 'Go back');
  await seated(guest);
  console.log('left, and back in the same seat');
  await guest.goto(site);
  await guest.waitForFunction(() => window.__app);
  await guest.getByText('Go back to your game?').waitFor({ timeout: 5000 });
  await tap(guest, 'Go back');
  await seated(guest);
  await host.waitForFunction(() => !window.__app.screen.paused && !window.__app.screen.view.seats[1].cpu && window.__app.screen.missing.size === 0, null, { timeout: 20000 });
  for (let i = 0; i < 40 && (await faces(guest)).some((x) => !x); i++) await wait(250);
  assert.deepEqual(await faces(guest), pictures);
  console.log('closed the page, and back in the same seat');
  assert.deepEqual(errors, []);
  for (const p of both) assert.deepEqual(await p.evaluate(() => window.__stray), [], 'nothing in the corner');
  console.log(`cards show their faces (${looked.size} of 2 screens looked at), nothing in the corner`);
  console.log(`both see the same table; ${b.relays} relays connected; ${b.direct ? 'the phones talk to each other directly' : 'the relays carry the game'}; sound ${b.sound}`);
  console.log('ONLINE PLAY WORKS');
} finally {
  await browser.close();
  if (other !== browser) await other.close();
  if (server) server.close();
}
