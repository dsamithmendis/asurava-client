// Fetch the game's sealed content bundles from the server into bundles/, for the app to carry. Run before
// building the app (the release workflow does). The server may be asleep (the free plan sleeps when nobody
// plays), so the first request is retried for a few minutes while it wakes.
//
//   node scripts/fetch-bundles.mjs            # from https://asurava.onrender.com
//   ASURAVA_SERVER=http://localhost:8080 node scripts/fetch-bundles.mjs

import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'bundles');
const server = (process.env.ASURAVA_SERVER || 'https://asurava.onrender.com').replace(/\/$/, '');
const { version } = JSON.parse(await (await import('node:fs/promises')).readFile(join(root, 'package.json'), 'utf8'));
const headers = { 'X-Asurava-Client': `asurava/${version} (build)` };

async function get(path, tries) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(server + path, { headers, signal: AbortSignal.timeout(90_000) });
      if (res.ok) return res;
      if (res.status < 500 || i >= tries) throw new Error(`${path}: the server answered ${res.status}`);
    } catch (e) {
      if (i >= tries) throw e;
    }
    console.log(`waiting for ${server} (try ${i} of ${tries})…`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

const hello = await (await get('/api/hello', 18)).json();
const bundles = hello.bundles || {};
if (!Object.keys(bundles).length) throw new Error('the server lists no bundles');

await mkdir(out, { recursive: true });
for (const f of await readdir(out)) if (f.endsWith('.bin') || f === 'bundles.json') await rm(join(out, f));

let total = 0;
for (const [id, info] of Object.entries(bundles)) {
  if (!/^[a-z0-9_-]+\.v\d+\.bin$/.test(info.file)) throw new Error(`bundle ${id}: an odd file name ${info.file}`);
  const bytes = Buffer.from(await (await get(`/bundles/${info.file}`, 3)).arrayBuffer());
  const sum = createHash('sha256').update(bytes).digest('hex');
  if (info.size && bytes.length !== info.size) throw new Error(`bundle ${id}: ${bytes.length} bytes, the server said ${info.size}`);
  if (info.sha256 && sum !== info.sha256) throw new Error(`bundle ${id}: the bytes don't match the server's checksum`);
  await writeFile(join(out, info.file), bytes);
  total += bytes.length;
  console.log(`${info.file}  ${(bytes.length / 1048576).toFixed(1)} MB`);
}
await writeFile(join(out, 'bundles.json'), JSON.stringify({ server, fetched: new Date().toISOString(), bundles }, null, 2) + '\n');
console.log(`${Object.keys(bundles).length} bundles, ${(total / 1048576).toFixed(1)} MB, from ${server}`);
