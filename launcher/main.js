
const {
  app,
  BrowserWindow,
  ipcMain,
  shell
} = require("electron");

const { execFile } = require("node:child_process");
const path = require("path");
const { promisify } = require("node:util");

const SERVER_CONNECT = "cfx.re/join/xmv4vx";
const execFileAsync = promisify(execFile);

async function getAppStatuses() {
  if (process.platform !== "win32") {
    throw new Error("La comprobación de aplicaciones solo está disponible en Windows.");
  }

  const requiredApps = [
    { id: "discord", name: "Discord", processName: "Discord.exe" },
    { id: "steam", name: "Steam", processName: "steam.exe" }
  ];

  const statuses = await Promise.all(requiredApps.map(async (app) => {
    const { stdout } = await execFileAsync("tasklist", [
      "/FI",
      `IMAGENAME eq ${app.processName}`,
      "/FO",
      "CSV",
      "/NH"
    ], { windowsHide: true });

    return [
      app.id,
      stdout.toLowerCase().includes(`"${app.processName.toLowerCase()}"`)
    ];
  }));

  return Object.fromEntries(statuses);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: "#090b0b",
    title: "El Parche RP Zombies",
    autoHideMenuBar: true,

    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.loadFile(
    path.join(__dirname, "src", "index.html")
  );
}

ipcMain.handle("launcher:app-status", getAppStatuses);

ipcMain.handle("launcher:play", async () => {
  const appStatuses = await getAppStatuses();
  const requiredApps = [
    { id: "discord", name: "Discord" },
    { id: "steam", name: "Steam" }
  ];
  const missingApps = requiredApps
    .filter((app) => !appStatuses[app.id])
    .map((app) => app.name);

  if (missingApps.length > 0) {
    return { ok: false, missingApps, appStatuses };
  }

  const uri = `https://${SERVER_CONNECT}`;

  await shell.openExternal(uri);

  return { ok: true, missingApps: [], appStatuses };
});

ipcMain.handle("launcher:discord", async () => {
  await shell.openExternal("https://discord.gg/BKk8nbKr6P");
});

ipcMain.handle("launcher:website", async () => {
  await shell.openExternal("https://el-parche-nine.vercel.app/");
});

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
