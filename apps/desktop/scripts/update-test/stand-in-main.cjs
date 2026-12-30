const fs = require("node:fs");
const path = require("node:path");
const { app, autoUpdater } = require("electron");
const { version, config } = require("./package.json");

const log = (text) => fs.appendFileSync(config.log, `${version} ${text}\n`);
app.setPath("userData", path.join(path.dirname(config.log), "user-data"));

app.whenReady().then(() => {
  log("started");
  if (version !== "1.0.0") {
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
