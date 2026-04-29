// Reader-mode helper — exposes window.__readerExtract() to the host via IPC.
// The actual extraction script can also be invoked by host via webview.executeJavaScript().
(() => {
  if (window.__readerHooked) return
  window.__readerHooked = true
  let ipc = null
  try { ipc = require('electron').ipcRenderer } catch(_) {}
  if (!ipc) return
  ipc.on('reader-extract', () => {
    try {
      // duplicate logic kept minimal — host normally injects reader-extract.js,
      // this is only a fallback path.
      const out = { ok: true, title: document.title, url: location.href,
                    html: '<p>Use main extractor</p>', readMinutes: 1, wordCount: 0,
                    siteName: location.hostname, author: '' }
      ipc.sendToHost('reader-result', out)
    } catch (e) {
      ipc.sendToHost('reader-result', { ok:false, error: String(e) })
    }
  })
})()
