// Plays two rounds online for real, to see that friends can: one browser runs the app and hosts a
// room, another opens the invite link. Everything between them goes over the internet, through the
// same relays the app uses. The "Put the web copy online" action runs this after every update.
//
//   npm install --no-save playwright-core
//   node tools/play-online.mjs https://zelceus.github.io/Blackjack-Game/     the real web copy
//   node tools/play-online.mjs                                               the one in dist/web
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';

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
const errors = [];
async function phone(name, url) {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, ...(url.startsWith('file:') ? {} : { serviceWorkers: 'allow' }) });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(url);
  await page.waitForFunction(() => window.__app);
  return page;
}
const tap = (page, name) => page.getByRole('button', { name }).first().tap({ timeout: 15000 });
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
  await tap(host, 'Multiplayer');
  await host.getByLabel('Your name').fill('Host');
  await tap(host, /^Online/);
  await tap(host, /^Host/);
  await host.getByText('Waiting for players').waitFor({ timeout: 30000 });
  await host.getByText('Show in the list of open rooms').tap(); // a private room
  const code = (await host.locator('.code').textContent()).replace(' ', '');
  await host.getByRole('button', { name: 'Copy invite link' }).waitFor({ timeout: 15000 });
  console.log('the app offers an invite link');

  const guest = await phone('guest', `${site}#${code}`);
  await guest.getByLabel('Your name').fill('Friend');
  await guest.locator('.dialog').getByRole('button', { name: 'Join' }).tap();
  await guest.getByRole('button', { name: 'Ready' }).waitFor({ timeout: 40000 });
  console.log('the friend got in through the link');
  await tap(guest, 'Ready');
  await wait(600);
  await tap(host, 'Start');
  await mode(host, 'cut');
  await tap(host, 'Cut');
  const both = [host, guest];
  for (let round = 1; round <= 2; round++) {
    await Promise.all(both.map((p) => p.waitForFunction((n) => window.__app.screen.mode === 'bet' && window.__app.screen.view.round === n, round, { timeout: 90000 })));
    for (const p of both) { await p.getByLabel('Add $5', { exact: true }).tap(); await tap(p, /^Deal/); }
    const end = Date.now() + 90000;
    while (Date.now() < end && await guest.evaluate((n) => window.__app.screen.view.round === n && window.__app.screen.view.phase !== 'clear', round)) {
      for (const p of both) {
        const m = await p.evaluate(() => window.__app.screen.mode);
        if (m === 'play') await p.getByRole('button', { name: 'Hold' }).tap({ timeout: 1000 }).catch(() => {});
        if (m === 'insure') await p.getByRole('button', { name: 'No thanks' }).tap({ timeout: 1000 }).catch(() => {});
      }
      await wait(100);
    }
    console.log(`round ${round} played`);
  }
  await wait(1500);
  const look = (p) => p.evaluate(() => ({
    money: window.__app.screen.view.seats.map((s) => [s.name, s.cash, s.cpu]),
    relays: window.__app.internet.relays.filter((r) => r.up).length,
    direct: [...window.__app.internet.wires.values()].some((w) => w.direct),
    sound: window.__app.sound.ctx && window.__app.sound.ctx.state,
  }));
  const [a, b] = [await look(host), await look(guest)];
  assert.deepEqual(a.money, b.money, 'both see the same money');
  assert.equal(b.money[1][0], 'Friend');
  assert.equal(b.money[1][2], false);
  assert.deepEqual(errors, []);
  console.log(`both see the same table; ${b.relays} relays connected; ${b.direct ? 'the phones talk to each other directly' : 'the relays carry the game'}; sound ${b.sound}`);
  console.log('ONLINE PLAY WORKS');
} finally {
  await browser.close();
  if (server) server.close();
}
