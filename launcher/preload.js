
const {
  contextBridge,
  ipcRenderer
} = require("electron");

contextBridge.exposeInMainWorld("launcher", {

  getAppStatus: () =>
    ipcRenderer.invoke("launcher:app-status"),

  play: () =>
    ipcRenderer.invoke("launcher:play"),

  discord: () =>
    ipcRenderer.invoke("launcher:discord"),

  website: () =>
    ipcRenderer.invoke("launcher:website")

});
