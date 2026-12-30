# Blazin' Blackjack

The complete source for the Android and iPhone apps. Both show the same game, and phones of either kind can sit at the same table: over Bluetooth in the same room, or online from anywhere. There is also a web copy that runs in any phone's browser.

| Folder | What it holds |
| --- | --- |
| `web/` | The game itself: rules, CPU players, table, menus and multiplayer |
| `android/` | The Android app around it, the build script and the signing key |
| `ios/` | The iPhone app around it, as an Xcode project |
| `releases/` | What changed in each version; these notes go on the Releases page |
| `tools/` | Cuts the recorded sounds into what the game uses, and plays online for real as a check |
| `dist/web/` | The web copy, after `node build.mjs` |
| `test/` | Checks for the rules, the money and multiplayer |

## Changing the game

You need [Node.js](https://nodejs.org) 22 or newer.

```
npm install          (once)
npm test             (checks the rules, payouts and multiplayer)
node build.mjs       (packs the game, copies it into both apps, and makes the web copy)
```

Then build the app again, as below. Good places to start:

- `web/src/core/rules.js`: payouts (Match, Tie and the 7s bet), bet limits, number of decks
- `web/src/core/strategy.js`: the strategy chart. `test/strategy.test.mjs` works out every square of it from the rules, so it notices when the two don't match
- `web/src/core/cpu.js`: how the CPU players bet and play
- `web/src/ui/fire.js`: the flames around a 7s bet
- `web/src/ui/layout.js`: where everything sits, on the table and up close
- `web/src/ui/pile.js`: the shuffle and the cut
- `web/src/ui/sound.js`: how loud every sound is, and the music
- `web/src/ui/themes.js`: the card styles, each a small painter with its own colors
- `web/src/ui/party.js`: the celebration for three 7s
- `web/src/ui/icon.js` and `web/src/net/icons.js`: choosing a player icon, and passing it to the other phones
- `web/src/net/host.js`: the host's side of a shared game. `HOLD` is how long everyone waits for a lost phone
- `web/src/net/site.js`: the address of the web copy, for invite links
- `web/style.css`: colors and sizes

## Building the Android app

This is how the included APK was made, on Ubuntu:

```
sudo apt install aapt apksigner zipalign dalvik-exchange default-jdk-headless zip
PLATFORM=/path/to/android-35/android.jar RESLIB=/path/to/android-34/android.jar android/build-apk.sh
```

The two `android.jar` files come with the Android SDK, in its `platforms` folder. The result is `out/BlazinBlackjack.apk`. This is version 1.5. For the next update, put `VERSION_CODE=8 VERSION_NAME=1.6` in front, and raise the numbers each time.

Phones can only share a table when they run the same version of the app. If you change what they send each other, raise `PROTOCOL` in `web/src/net/advert.js` too, so that older versions are turned away with a clear message.

`android/app` uses the folder layout Android Studio expects, but there are no Gradle files.

**Keep `android/signing` private.** Android only accepts an update signed with this key. Anyone who has it can make an update your phone would trust, and without it you would have to uninstall the app before installing a new version. `.gitignore` already keeps it out of Git.

## When a phone drops out

The host's phone runs the one real table. When it loses touch with a player it stops the table's clock for up to thirty seconds and tells everyone who is missing. If the player isn't back by then, a CPU plays on under the same name. The player's phone keeps a note about the seat (the room and a random token that only that phone and the host know), so it can go back to it, even after the app was closed, for as long as that game lasts. If the host's phone goes away for good, the game is gone with it.

Player icons are pictures of 96 by 96 pixels and at most 4 KB. They stay on the phone they were chosen on, and travel to the others in small pieces whenever the game has nothing to say. Phones with version 1.4 or older play along without them.

## Sounds

All sounds and music were made with [Mirelo](https://mirelo.ai). `art/mirelo-sounds.mp3` and `art/mirelo-sounds-2.mp3` are the recordings with every take in them, and `tools/sounds.py` cuts them into `web/sounds`, one file for each sound. The build packs those into the game:

```
python3 tools/sounds.py art/mirelo-sounds.mp3 art/mirelo-sounds-2.mp3      (needs Python with numpy, and ffmpeg)
```

To replace one sound, put another MP3 in its place in `web/sounds` and put its length in `web/sounds/index.js`. The times of every cut are at the top of the script.

## Playing online

Online rooms work without a server of your own. Phones find each other through three free public message relays, listed in `web/src/net/relays.js`, and then try to connect directly to each other. When that isn't possible, the relays carry the whole game. Messages are locked with a key made from the room code, because anyone can listen in on a public relay. A room in the open list gives its code to everyone who has the app, so use a password or take it off the list if you want to choose who joins.

The relays are run by EMQX, HiveMQ and Mosquitto for people to try things out. They are fine for playing with friends, but nobody promises they stay up. They also use ports that some school and work networks block. Before giving the app to many people, get a relay of your own: any MQTT server that accepts secure WebSockets will do, such as Mosquitto on a small server or a hosted plan. Put its `wss://` address in `relays.js` in place of the others, and build again. Everyone needs a version with the same list.

## Putting the web copy online

The web copy lives on GitHub Pages, GitHub's free hosting: <https://zelceus.github.io/Blackjack-Game/>. It lets friends without the app play online rooms. The host's screen has a button that copies an invite link, and that link takes a friend straight to the room.

Switch the hosting on once: Settings, Pages, Source: "GitHub Actions". On GitHub's free plan this needs a public repository. After that, the action "Put the web copy online" publishes every update on `main` and plays two rounds on it to see that online play works. The apps only show the invite button while the web copy is up and has the same version, which they read from its `version.json`.

GitHub Pages only hands out files. It can't run a game server, and doesn't need to: the host's phone deals the cards, and the relays described above pass the messages on.

To use another host, put everything in `dist/web` on any web host that uses `https`, and change the address in `web/src/net/site.js`.

Open the address on a phone and hold it sideways. On an iPhone, tap Share and then Add to Home Screen to give it an icon and the full screen. After the first visit, single player works without internet. Browsers have no access to Bluetooth, so the web copy has single player and online rooms only.

## Building the iPhone app

On a Mac:

1. Open `ios/BlazinBlackjack.xcodeproj`.
2. Under Signing & Capabilities, choose your own team. If Xcode says the bundle identifier is taken, change it to something of your own.
3. Connect your iPhone and press Run.

A free Apple account is enough for your own phone. Apps installed that way stop opening after 7 days, until you run them from Xcode again.

Without a Mac: GitHub builds it, see below. That app is not signed, so it still has to be signed with an Apple ID before an iPhone will install it, for example with Sideloadly or AltStore.

The app scrambles its online messages itself. If you ever send it to the App Store, Apple will ask about encryption: answer that question yourself, it is not filled in for you.

After adding or removing iPhone source files, run `python3 ios/make_project.py` to rewrite the Xcode project.

## Releasing a new version

The Android app is signed with the private key, so it is built on your own computer. GitHub builds the iPhone app and puts everything on the Releases page.

1. Raise the version in `android/build-apk.sh`, `ios/make_project.py` (then run it), `package.json` and this file.
2. Write what changed in `releases/<version>.md`.
3. Run `node build.mjs` and `android/build-apk.sh`, and put `BlazinBlackjack.apk` and `BlazinBlackjack-web.zip` on the branch `android-build`.
4. Push to `main`. The "Build and release" action makes the iPhone app, checks that both apps hold the same game, and publishes the release.

## Typefaces

Goblin One and Barlow, both under the SIL Open Font License. The licenses are in `web/fonts` and inside both apps.
