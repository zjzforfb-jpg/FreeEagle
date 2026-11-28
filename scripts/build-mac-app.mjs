import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const electronAppSrc = path.join(rootDir, 'node_modules/electron/dist/Electron.app');
const releaseDir = path.join(rootDir, 'release');
const appDest = path.join(releaseDir, 'FreeEagle.app');
const iconIcnsSrc = path.join(rootDir, 'build/icon.icns');

if (!fs.existsSync(electronAppSrc)) {
  throw new Error(`Electron.app not found at ${electronAppSrc}`);
}
if (!fs.existsSync(iconIcnsSrc)) {
  throw new Error(`icon.icns not found at ${iconIcnsSrc}`);
}

fs.mkdirSync(releaseDir, { recursive: true });
if (fs.existsSync(appDest)) {
  fs.rmSync(appDest, { recursive: true, force: true });
}

// Preserve macOS framework symlinks using cp -R
execFileSync('cp', ['-R', electronAppSrc, appDest]);

// Rename main binary Electron -> FreeEagle
const macosDir = path.join(appDest, 'Contents/MacOS');
const oldBin = path.join(macosDir, 'Electron');
const newBin = path.join(macosDir, 'FreeEagle');
if (fs.existsSync(oldBin)) {
  fs.renameSync(oldBin, newBin);
}

// Update Info.plist
const plistPath = path.join(appDest, 'Contents/Info.plist');
const plistSets = [
  ['Set :CFBundleName FreeEagle'],
  ['Set :CFBundleDisplayName FreeEagle'],
  ['Set :CFBundleExecutable FreeEagle'],
  ['Set :CFBundleIdentifier com.freeeagle.app'],
  ['Set :CFBundleIconFile icon.icns'],
  ['Set :CFBundleShortVersionString 1.3.0'],
  ['Set :CFBundleVersion 1.3.0'],
];
for (const [cmd] of plistSets) {
  try {
    execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plistPath]);
  } catch {
    const [, key, val] = cmd.split(' ');
    execFileSync('/usr/libexec/PlistBuddy', ['-c', `Add ${key} string ${val}`, plistPath]);
  }
}

// Replace app icon, add drag-icon.png for native macOS startDrag, and remove default_app.asar
const resourcesDir = path.join(appDest, 'Contents/Resources');
for (const leftover of ['electron.icns', 'default_app.asar']) {
  const p = path.join(resourcesDir, leftover);
  if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
}
fs.copyFileSync(iconIcnsSrc, path.join(resourcesDir, 'icon.icns'));
const iconPngSrc = path.join(rootDir, 'build/icon.png');
if (fs.existsSync(iconPngSrc)) {
  fs.copyFileSync(iconPngSrc, path.join(resourcesDir, 'drag-icon.png'));
}
for (const trayFile of ['trayTemplate.png', 'trayTemplate@2x.png']) {
  const src = path.join(rootDir, 'build', trayFile);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(resourcesDir, trayFile));
  }
}

// Copy app bundle payload into Contents/Resources/app
const appPayloadDir = path.join(resourcesDir, 'app');
fs.mkdirSync(appPayloadDir, { recursive: true });

fs.writeFileSync(
  path.join(appPayloadDir, 'package.json'),
  JSON.stringify(
    {
      name: 'free-eagle',
      productName: 'FreeEagle',
      version: '1.3.0',
      description: 'Local media asset manager for video editors',
      main: 'dist-electron/main.js',
    },
    null,
    2
  )
);

execFileSync('cp', ['-R', path.join(rootDir, 'dist'), path.join(appPayloadDir, 'dist')]);
execFileSync('cp', ['-R', path.join(rootDir, 'dist-electron'), path.join(appPayloadDir, 'dist-electron')]);

const nmDir = path.join(appPayloadDir, 'node_modules');
fs.mkdirSync(nmDir, { recursive: true });
execFileSync('cp', ['-R', path.join(rootDir, 'node_modules/sql.js'), path.join(nmDir, 'sql.js')]);

// Ad-hoc sign the app bundle cleanly
execFileSync('codesign', ['--force', '--deep', '--sign', '-', appDest]);
execFileSync('touch', [appDest]);

console.log(`✅ Built FreeEagle.app successfully at: ${appDest}`);
