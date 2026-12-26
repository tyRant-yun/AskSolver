const semver = /^\d+\.\d+\.\d+$/;

// Keep the public guide pinned to the published release, but give a package
// its own release-specific instructions. Historical upgrade examples remain intact.
export function packagedInstallGuide(guide, version) {
  if (!semver.test(version)) throw Error("Expected stable package version");
  const tags = [...guide.matchAll(/github\.com\/tyRant-yun\/AskSolver\/releases\/tag\/v(\d+\.\d+\.\d+)/g)]
    .map((entry) => entry[1]);
  if (new Set(tags).size !== 1) throw Error("Install guide must identify exactly one published release");
  const published = tags[0];
  for (const name of [`AskSolver-${published}-win-x64.exe`,
    `asksolver-research-${published}.zip`]) {
    if (!guide.includes(name)) throw Error("Missing release asset in install guide: " + name);
  }
  if (!guide.includes("DesktopV1") && !guide.includes(`AskSolver-${published}-win-x64-offline.exe`))
    throw Error("Missing release asset in the two-installer guide");
  return guide.replaceAll(published, version);
}
