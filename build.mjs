// Packs the shared game into one self-contained page, then copies it into both apps.
//   node build.mjs            normal build
//   node build.mjs --readable the same without shortening the code
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { PROTOCOL } from './web/src/net/advert.js';

const readable = process.argv.includes('--readable');
const target = ['chrome64', 'safari15']; // Android 7 with an updated WebView, iOS 15

const js = await build({ entryPoints: ['web/src/main.js'], bundle: true, format: 'iife', target, charset: 'utf8', minify: !readable, write: false, legalComments: 'none', loader: { '.mp3': 'base64' } });
const css = await build({ entryPoints: ['web/style.css'], bundle: true, target, minify: !readable, write: false, loader: { '.woff2': 'dataurl', '.png': 'dataurl' } });
const code = js.outputFiles[0].text;
const style = css.outputFiles[0].text;
if (/<\/(script|style)/i.test(code) || /<\/style/i.test(style)) throw new Error('the page would end early');

const page = fs.readFileSync('web/index.html', 'utf8')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>${style}</style>`)
  .replace('<script src="app.js"></script>', () => `<script>${code}</script>`);
if (/(src|href)="(app\.js|style\.css)"/.test(page)) throw new Error('something was not packed in');

for (const dir of ['dist', 'android/app/src/main/assets', 'ios/BlazinBlackjack/Game']) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/index.html`, page);
  // The two typefaces are free to include as long as their licences travel with them.
  for (const f of ['LICENSE-Barlow.txt', 'LICENSE-GoblinOne.txt']) fs.copyFileSync(`web/fonts/${f}`, `${dir}/${f}`);
}

// A third copy for the web: any phone, iPhones included, can play it from a link or add it to its
// Home Screen. `sw.js` keeps a copy on the phone, so single player works without internet too.
const site = 'dist/web';
fs.mkdirSync(site, { recursive: true });
const head = `<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png"><link rel="apple-touch-icon" href="icon-180.png">
<meta name="theme-color" content="#0b3b28">
<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Blackjack"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<script>if('serviceWorker' in navigator&&location.protocol.indexOf('http')===0)navigator.serviceWorker.register('sw.js').catch(function(){})</script>
</head>`;
fs.writeFileSync(`${site}/index.html`, page.replace('</head>', () => head));
const stamp = createHash('sha256').update(page).digest('hex').slice(0, 10);
fs.writeFileSync(`${site}/sw.js`, fs.readFileSync('web/site/sw.js', 'utf8').replace('BUILD', stamp));
// The apps look at this to see whether the web copy is up and can share a table with them.
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
fs.writeFileSync(`${site}/version.json`, `${JSON.stringify({ version, protocol: PROTOCOL })}\n`);
fs.writeFileSync(`${site}/.nojekyll`, '');
for (const f of ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) fs.copyFileSync(`web/site/${f}`, `${site}/${f}`);
for (const f of ['LICENSE-Barlow.txt', 'LICENSE-GoblinOne.txt']) fs.copyFileSync(`web/fonts/${f}`, `${site}/${f}`);
console.log(`packed the game: ${Math.round(Buffer.byteLength(page) / 1024)} KB in one file`);
