// After electron-builder lays out the Mac app, sign it "ad hoc" (with no developer identity). Apple silicon Macs
// refuse to run code with no signature or a broken one ("ASURAVA is damaged"), and the builder changes the
// Electron app it starts from, which breaks Electron's own signature. Signed ad hoc, a downloaded copy opens
// after the one-time "Open Anyway" in System Settings > Privacy & Security. A paid Apple Developer ID (and
// notarising) would remove that step: set mac.identity in package.json then, and drop this.
const { execFileSync } = require('node:child_process');
const path = require('node:path');

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log(`signed ad hoc: ${app}`);
};
