# ASURAVA, the app

ASURAVA is played in its own app, for Windows, Mac and Linux. In a browser, https://asurava.onrender.com shows
a page to download it.

| Computer | Download | Opening it the first time |
| --- | --- | --- |
| Windows 10 or later | [ASURAVA-Windows.exe](https://github.com/dsamithmendis/asurava-client/releases/latest/download/ASURAVA-Windows.exe) | Windows may say it protected your PC: choose **More info**, then **Run anyway**. |
| Mac with Apple silicon | [ASURAVA-Mac.dmg](https://github.com/dsamithmendis/asurava-client/releases/latest/download/ASURAVA-Mac.dmg) | Drag ASURAVA to Applications and open it. When macOS says it can't check the app, open **System Settings → Privacy & Security**, scroll down and choose **Open Anyway**. |
| Linux, 64-bit | [ASURAVA-Linux.AppImage](https://github.com/dsamithmendis/asurava-client/releases/latest/download/ASURAVA-Linux.AppImage) | `chmod +x ASURAVA-Linux.AppImage`, then open it. |

Those steps are there because the app isn't signed with a paid Apple or Microsoft certificate yet.

## How it works

The app is a window onto the game's server (Electron). The page, the sign-in and the game itself come from the
server every time, so the app always plays the newest game and nobody has to update it for a game change.

- **It marks its requests.** Every request to the server, the game's WebSocket included, carries
  `X-Asurava-Client: asurava/<version> (<platform>-<arch>)`. With `ASURAVA_APP_ONLY=1`, the server gives the
  game only to requests marked that way; a browser gets the download page, and sign-in, the game connection and
  the content are refused. That keeps players to the app. It is not what protects the game: the rules and the
  state stay on the server, and the content opens only with keys the server releases, a part of the isle at a
  time, to a signed-in device.
- **It carries the content.** The game's art, sounds and models are in sealed bundles (`base.v1.bin` and so
  on, 60 MB together). The build fetches them from the server and the app answers the page's requests for them
  from its own copy, so a player downloads them once, with the app. A bundle that is newer than the app's copy
  (a new version number) comes from the server as usual. The copies are sealed: without the server's keys they
  are noise.
- **It waits for the server.** The server sleeps when nobody plays (Render's free plan) and takes up to a
  minute to wake; the app shows a page saying so and connects as soon as it can.

| File | What it is |
| --- | --- |
| `main.js` | the app: the window, the header, the bundles from its own copy, waiting for the server |
| `splash.html` | the page shown while it connects |
| `scripts/fetch-bundles.mjs` | fetches the sealed bundles into `bundles/` (checked against the server's checksums) |
| `scripts/after-pack.cjs` | signs the Mac app "ad hoc" (Apple silicon runs nothing unsigned) |
| `test/smoke.mjs` | opens a built app and checks it reaches the game, takes the bundles from its copy and signs in |
| `.github/workflows/release.yml` | builds all three, smoke-tests each, publishes the release |
| `build/icon.png` | the icon (the YAKAWORKS emblem) |

## Making a release

1. Set the version in `package.json` (say `1.0.1`), commit and push.
2. On GitHub: **Actions → release → Run workflow** (or push the tag `v1.0.1`).

The workflow builds on GitHub's Windows, Mac and Linux machines, opens each build to check it, and publishes
the release `v1.0.1` (it makes the tag). The download links always point at the latest release.

Re-release when the game's content changes a lot (new bundle versions); until then the app fetches only the
changed bundles from the server, which works, just with a longer first load.

## Running it from the source

```sh
npm install
node scripts/fetch-bundles.mjs                         # optional: without it, the bundles come from the server
npm start                                              # the app, on https://asurava.onrender.com
ASURAVA_SERVER=http://localhost:8080 npm start         # on a server of your own (asurava serve -app-only ...)
npx electron-builder --publish never                   # the installer for this computer, in dist/
```

The game, its engine and its server are in the (private) game repository.
