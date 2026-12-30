// Proves on a Mac that an app signed with our own certificate updates itself, and that it refuses an
// update signed with another one. It uses a tiny stand-in app, so it never touches an installed Composer.
//
// Usage: node apps/desktop/scripts/update-test/run.mjs <new folder> [name of one case]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
const electron = path.join(repo, "node_modules/electron/dist/Electron.app");
const work = path.resolve(process.argv[2] ?? "");
const only = process.argv[3];
if (!process.argv[2] || fs.existsSync(work)) throw new Error("Give a folder that doesn't exist yet.");
if (!fs.existsSync(electron)) throw new Error(`No Electron at ${electron}`);
fs.mkdirSync(work, { recursive: true });

const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const userKeychains = run("security", "list-keychains", "-d", "user").split("\n").map((line) => line.trim().replaceAll('"', "")).filter(Boolean);

/** Makes a certificate in a keychain of its own, and gives what codesign needs to use it. */
function makeIdentity(name) {
  const folder = path.join(work, `certificate-${name}`);
  run("bash", path.join(here, "../make-update-certificate.sh"), folder);
  const password = fs.readFileSync(path.join(folder, "password.txt"), "utf8");
  const keychain = path.join(folder, "signing.keychain-db");
  run("security", "create-keychain", "-p", password, keychain);
  run("security", "unlock-keychain", "-p", password, keychain);
  run("security", "import", path.join(folder, "certificate.p12"), "-k", keychain, "-P", password, "-T", "/usr/bin/codesign");
  run("security", "set-key-partition-list", "-S", "apple-tool:,apple:", "-s", "-k", password, keychain);
  const hash = run("security", "find-identity", "-p", "codesigning", keychain).match(/\b[0-9A-F]{40}\b/)?.[0];
  if (!hash) throw new Error("The certificate is not in its keychain.");
  return { hash, keychain };
}

function buildApp({ folder, id, version, identity, requirement, config }) {
  const app = path.join(folder, "Stand-in.app");
  fs.mkdirSync(folder, { recursive: true });
  run("ditto", electron, app);
  const plist = path.join(app, "Contents/Info.plist");
  const set = (key, type, value) => run("plutil", "-replace", key, type, value, plist);
  set("CFBundleIdentifier", "-string", id);
  set("CFBundleName", "-string", config.name);
  set("CFBundleDisplayName", "-string", config.name);
  set("CFBundleShortVersionString", "-string", version);
  set("CFBundleVersion", "-string", version);
  // The real app gets its updates over HTTPS. This one gets them from this script.
  set("NSAppTransportSecurity", "-json", '{"NSAllowsArbitraryLoads":true}');
  const source = path.join(app, "Contents/Resources/app");
  fs.mkdirSync(source);
  fs.copyFileSync(path.join(here, "stand-in-main.cjs"), path.join(source, "main.cjs"));
  fs.writeFileSync(path.join(source, "package.json"), JSON.stringify({ name: id, productName: config.name, version, main: "main.cjs", config }));
  const signature = identity ? ["--sign", identity.hash, "--keychain", identity.keychain, "--timestamp=none"] : ["--sign", "-"];
  run("codesign", "--force", "--deep", ...signature, app);
  if (requirement) run("codesign", "--force", ...signature, `-r=designated => identifier "${id}" and (${requirement})`, app);
  run("codesign", "--verify", "--deep", "--strict", app);
  return app;
}

async function runCase({ name, from, to, requirement, updates }) {
  const folder = path.join(work, name);
  const id = `com.newyorkcompute.composer.update-test.${name}`;
  const log = path.join(folder, "log.txt");
  const events = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
  const zip = path.join(folder, "update.zip");
  const server = http.createServer((request, response) => {
    if (request.url === "/update.zip") {
      response.setHeader("content-length", fs.statSync(zip).size);
      fs.createReadStream(zip).pipe(response);
      return;
    }
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/update.zip`, name: "2.0.0" }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const config = {
    name: `Composer Update Test ${name}`,
    log,
    secret: path.join(folder, "secret.bin"),
    feed: `http://127.0.0.1:${server.address().port}/`,
  };
  const newer = buildApp({ folder: path.join(folder, "new"), id, version: "2.0.0", identity: to, config });
  run("ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", newer, zip);
  const installed = buildApp({ folder: path.join(folder, "installed"), id, version: "1.0.0", identity: from, requirement, config });

  run("open", "-n", installed);
  const deadline = Date.now() + 90_000;
  const isOver = () => events().some((line) => /^2\.0\.0 (secret|done)|error/.test(line) && !line.includes("secret asked"));
  while (Date.now() < deadline && !isOver()) await sleep(250);
  await sleep(3000);
  server.close();
  server.closeAllConnections();

  const version = run("plutil", "-extract", "CFBundleShortVersionString", "raw", path.join(installed, "Contents/Info.plist")).trim();
  const relaunched = events().some((line) => line.startsWith("2.0.0 started"));
  const passed = updates ? version === "2.0.0" && relaunched : version === "1.0.0" && !relaunched && events().some((line) => line.includes("error"));
  console.log(`\n${passed ? "PASS" : "FAIL"} ${name}: installed version is now ${version}`);
  for (const line of events()) console.log(`  ${line}`);
  if (relaunched && !events().some((line) => line.startsWith("2.0.0 secret read"))) {
    console.log("  NOTE: the updated app could not read its saved key without macOS asking.");
  }
  return passed;
}

let failed = false;
try {
  const ours = makeIdentity("ours");
  const other = makeIdentity("other");
  const cases = [
    { name: "same-certificate", from: ours, to: ours, updates: true },
    { name: "no-certificate", from: null, to: null, updates: false },
    { name: "other-certificate", from: ours, to: other, updates: false },
    // How to move to an Apple certificate later: the last version signed with ours names both.
    {
      name: "named-certificate",
      from: ours,
      to: other,
      requirement: `certificate leaf = H"${ours.hash}" or certificate leaf = H"${other.hash}"`,
      updates: true,
    },
  ];
  for (const item of cases) {
    if (only && item.name !== only) continue;
    if (!(await runCase(item))) failed = true;
  }
} finally {
  // Making a keychain can add it to the ones macOS searches.
  run("security", "list-keychains", "-d", "user", "-s", ...userKeychains);
}
process.exitCode = failed ? 1 : 0;
