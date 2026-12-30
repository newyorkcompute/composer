const fs = require("node:fs");
const path = require("node:path");
const { app, autoUpdater, safeStorage } = require("electron");
const { version, config } = require("./package.json");

const log = (text) => fs.appendFileSync(config.log, `${version} ${text}\n`);
app.setPath("userData", path.join(path.dirname(config.log), "user-data"));

app.whenReady().then(() => {
  log("started");
  // Composer saves API keys this way. If macOS asks for the login password, this waits for the answer.
  if (fs.existsSync(config.secret)) {
    log("secret asked");
    try {
      log(`secret ${safeStorage.decryptString(fs.readFileSync(config.secret)) === "kept" ? "read" : "wrong"}`);
    } catch (error) {
      log(`secret failed: ${error.message}`);
    }
  } else {
    fs.writeFileSync(config.secret, safeStorage.encryptString("kept"));
    log("secret saved");
  }
  if (version !== "1.0.0") {
    log("done");
    app.exit();
    return;
  }
  autoUpdater.on("update-available", () => log("update found"));
  autoUpdater.on("update-downloaded", () => {
    log("update ready");
    autoUpdater.quitAndInstall();
  });
  autoUpdater.on("error", (error) => {
    log(`error: ${error.message}`);
    app.exit();
  });
  autoUpdater.setFeedURL({ url: config.feed });
  autoUpdater.checkForUpdates();
});
app.on("window-all-closed", () => {});
