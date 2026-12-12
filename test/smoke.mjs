// A quick check of a built app: it opens, reaches the game's sign-in page on the server, takes the sealed
// bundles from its own copy, and marks its requests as the app's. Needs a display (xvfb-run on Linux CI).
//
//   node test/smoke.mjs dist/linux-unpacked/asurava
//   ASURAVA_SERVER=http://127.0.0.1:8080 node test/smoke.mjs node_modules/.bin/electron .

import { _electron as electron } from 'playwright';

const [exe, ...args] = process.argv.slice(2);
if (!exe) throw new Error('usage: node test/smoke.mjs <app executable> [args]');
const server = (process.env.ASURAVA_SERVER || 'https://asurava.onrender.com').replace(/\/$/, '');

const app = await electron.launch({ executablePath: exe, args: [...args, '--no-sandbox'], env: { ...process.env }, timeout: 60_000 });
try {
  const win = await app.firstWindow();
  // The splash first, then the game's page once the server answers (it may be waking).
  await win.waitForURL((u) => u.href.startsWith(server), { timeout: 5 * 60_000 });
  await win.waitForSelector('#join-form, #join-btn', { state: 'attached', timeout: 90_000 });
  const check = await win.evaluate(async () => {
    const hello = await (await fetch('/api/hello')).json();
    const [id, info] = Object.entries(hello.bundles || {})[0] || [];
    const res = info ? await fetch(`bundles/${info.file}`) : null;
    // A sign-in with a wrong password: the server must get the request's body (it answers 401; 400 means the
    // body was lost on the way through the app).
    const login = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: 'smoke_nobody', pass: 'not-a-real-pass-1' }) });
    return { title: document.title, bundle: id, local: res?.headers.get('x-asurava-local'), status: res?.status, size: res ? (await res.arrayBuffer()).byteLength : 0, login: login.status };
  });
  console.log(JSON.stringify(check));
  if (!check.bundle || check.status !== 200) throw new Error('the page could not get a bundle');
  if (check.login !== 401 && check.login !== 429) throw new Error(`a sign-in went wrong on the way (${check.login})`);
  if (process.env.ASURAVA_EXPECT_LOCAL !== '0' && check.local !== '1') throw new Error('the bundle did not come from the app\'s own copy');
  await win.screenshot({ path: 'smoke.png' });
  console.log('smoke test passed');
} finally {
  await app.close();
}
