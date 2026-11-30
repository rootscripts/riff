const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

function findCandidateDeveloperDirs() {
  const dirs = [];
  if (fs.existsSync("/Applications")) {
    const entries = fs
      .readdirSync("/Applications")
      .filter((name) => /^Xcode.*\.app$/i.test(name))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const entry of entries) {
      const devDir = path.join("/Applications", entry, "Contents", "Developer");
      if (fs.existsSync(devDir)) {
        dirs.push(devDir);
      }
    }
  }
  dirs.push(null);
  return dirs;
}

function getLatestMtimeMs(dirPath) {
  let latest = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      latest = Math.max(latest, getLatestMtimeMs(full));
    } else {
      latest = Math.max(latest, fs.statSync(full).mtimeMs);
    }
  }
  return latest;
}

function cleanDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  for (const entry of fs.readdirSync(dirPath)) {
    fs.rmSync(path.join(dirPath, entry), { recursive: true, force: true });
  }
}

function compileMacIcon() {
  const projectRoot = path.resolve(__dirname, "..");
  const iconBundle = path.join(projectRoot, "build", "Riff.icon");
  const outDir = path.join(projectRoot, "dist", "mac-icon");
  const assetsCar = path.join(outDir, "Assets.car");
  const plistOut = path.join(outDir, "assetcatalog_generated_info.plist");

  fs.mkdirSync(outDir, { recursive: true });

  if (process.platform !== "darwin") {
    return false;
  }
  if (!fs.existsSync(iconBundle)) {
    return false;
  }

  if (fs.existsSync(assetsCar)) {
    const carMtime = fs.statSync(assetsCar).mtimeMs;
    const bundleMtime = getLatestMtimeMs(iconBundle);
    if (carMtime >= bundleMtime) {
      return true;
    }
  }

  const args = [
    "actool",
    iconBundle,
    "--compile",
    outDir,
    "--output-format",
    "human-readable-text",
    "--notices",
    "--warnings",
    "--errors",
    "--output-partial-info-plist",
    plistOut,
    "--app-icon",
    "Riff",
    "--include-all-app-icons",
    "--enable-on-demand-resources",
    "NO",
    "--development-region",
    "en",
    "--target-device",
    "mac",
    "--minimum-deployment-target",
    "12.0",
    "--platform",
    "macosx"
  ];

  const candidates = findCandidateDeveloperDirs();
  for (const devDir of candidates) {
    cleanDir(outDir);
    const env = Object.assign({}, process.env);
    if (devDir) {
      env.DEVELOPER_DIR = devDir;
    }
    try {
      execFileSync("xcrun", args, { env, stdio: "pipe" });
      if (fs.existsSync(assetsCar)) {
        if (fs.existsSync(plistOut)) {
          fs.rmSync(plistOut, { force: true });
        }
        console.log("[mac-icon] Compiled Assets.car from build/Riff.icon");
        return true;
      }
    } catch (_) {}
  }

  cleanDir(outDir);
  console.log("[mac-icon] Xcode 26+ actool unavailable; using legacy icon.icns fallback");
  return false;
}

async function beforePack(context) {
  if (context && context.electronPlatformName && context.electronPlatformName !== "darwin") {
    return;
  }
  const compiled = compileMacIcon();
  if (
    !compiled &&
    context &&
    context.packager &&
    context.packager.platformSpecificBuildOptions &&
    context.packager.platformSpecificBuildOptions.extendInfo
  ) {
    delete context.packager.platformSpecificBuildOptions.extendInfo.CFBundleIconName;
  }
}

module.exports = beforePack;
module.exports.compileMacIcon = compileMacIcon;

if (require.main === module) {
  compileMacIcon();
}
