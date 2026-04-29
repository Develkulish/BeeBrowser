// ============================================================
//  preload.js — міст до Electron API
// ============================================================
const { contextBridge, ipcRenderer, shell } = require('electron')
const path = require('path')

contextBridge.exposeInMainWorld('api', {
  ipc: {
    send:   (ch, data) => ipcRenderer.send(ch, data),
    on:     (ch, fn)   => ipcRenderer.on(ch, fn),
    invoke: (ch, data) => ipcRenderer.invoke(ch, data)
  },
  shell: {
    open: (url) => shell.openExternal(url)
  },
  path
})
