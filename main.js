// ============================================================
//  MY BROWSER — Main Process
// ============================================================

const { app, BrowserWindow, BrowserView, session, ipcMain, shell, Menu, clipboard } = require('electron')
const path = require('path')
const fs   = require('fs')

// ------------------------------------------------------------
//  Telemetry & Auto-updater (privacy-friendly, opt-in)
// ------------------------------------------------------------
const Telemetry = require('./telemetry')
const Updater   = require('./updater')

// Renderer повідомляє нам про стан згоди користувача (settings.telemetryEnabled).
// За замовчуванням — вимкнено, поки користувач не відповість на welcome.
let telemetryEnabled = false
ipcMain.on('telemetry-set-enabled', (e, val) => { telemetryEnabled = !!val })
ipcMain.handle('telemetry-state', () => ({ enabled: telemetryEnabled }))
ipcMain.on('telemetry-event', (e, payload = {}) => {
  try { Telemetry.event(payload.name || 'unknown', payload.data || {}) } catch (_) {}
})

// Crash hooks (main process)
const APP_START_T = Date.now()
process.on('uncaughtException', (err) => {
  try { Telemetry.crash({ process: 'main', reason: err && err.message, stack: err && err.stack }) } catch (_) {}
})
process.on('unhandledRejection', (reason) => {
  try { Telemetry.crash({ process: 'main', reason: String(reason && reason.message || reason), stack: reason && reason.stack }) } catch (_) {}
})

// Updater IPC: install requested by renderer
ipcMain.handle('updater-install', async (e, payload) => {
  try {
    const url = payload && payload.url
    const name = payload && payload.assetName
    if (!url) return { ok: false, error: 'no-url' }
    if (/\.(exe|msi|dmg|pkg|appimage|deb|rpm|zip)$/i.test(url)) {
      const p = await Updater.downloadAndOpen(url, name)
      return { ok: true, path: p }
    }
    // Fallback — open release page
    shell.openExternal(url)
    return { ok: true, opened: 'external' }
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) }
  }
})
ipcMain.handle('updater-check-now', () => Updater.checkOnce())

// ------------------------------------------------------------
//  Performance flags
// ------------------------------------------------------------
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
app.commandLine.appendSwitch('enable-features',
  'VaapiVideoDecoder,CanvasOopRasterization,UseSkiaRenderer')
app.commandLine.appendSwitch('enable-quic')
app.commandLine.appendSwitch('ignore-gpu-blocklist')
app.commandLine.appendSwitch('enable-aggressive-domstorage-flushing')

// ------------------------------------------------------------
//  Custom userData
// ------------------------------------------------------------
//  ВАЖЛИВО: app.getPath('appData') може кидати або повертати дивні
//  значення до app.whenReady() в нових Electron. Загортаємо в try/catch
//  і робимо повноцінний fallback, інакше main process крашиться відразу
//  на старті, і навіть перевстановлення не допомагає (бо нова інсталяція
//  знов читає те саме битий стан / падає з тієї ж помилки).
let customUserData
try {
  const base = app.getPath('appData') || path.join(require('os').homedir(), 'AppData', 'Roaming')
  customUserData = path.join(base, 'MyBrowser', 'userdata')
} catch (e) {
  // крайній fallback — тимчасова папка, аби додаток хоч стартував
  customUserData = path.join(require('os').tmpdir(), 'MyBrowser-userdata')
}

// Гарантовано створюємо ВСІ батьківські папки. Якщо папка існує, але
// є биті файли (Local State, Preferences) — Chromium сам їх перестворить.
try {
  fs.mkdirSync(customUserData, { recursive: true })
} catch (e) {
  console.error('[MyBrowser] cannot create userData dir:', e)
}

// Sanity-check: якщо лишився пошкоджений Local State від попередньої
// інсталяції, він блокує старт Chromium. Видаляємо лише якщо файл є,
// але невалідний JSON — це безпечно, Chromium його перестворить.
try {
  const lsPath = path.join(customUserData, 'Local State')
  if (fs.existsSync(lsPath)) {
    const raw = fs.readFileSync(lsPath, 'utf8')
    try { JSON.parse(raw) } catch (_) {
      fs.unlinkSync(lsPath)
      console.warn('[MyBrowser] removed corrupted Local State')
    }
  }
} catch (_) {}

try { app.setPath('userData', customUserData) } catch (e) {
  console.error('[MyBrowser] setPath userData failed:', e)
}

let mainWindow


// ------------------------------------------------------------
//  PiP preload
// ------------------------------------------------------------
// У встановленій збірці шлях може бути або resources/app/pip-preload.js (asar:false),
// або resources/pip-preload.js (extraResources fallback). Обираємо перший існуючий.
const PIP_PRELOAD_PATH = (() => {
  // Combined preload: PiP button + DevTools hooks + Reader helper.
  const candidates = [
    path.join(__dirname, 'webview-preload.js'),
    path.join(process.resourcesPath || '', 'webview-preload.js'),
    path.join(process.resourcesPath || '', 'app', 'webview-preload.js'),
    // Fallbacks if combined file is missing
    path.join(__dirname, 'pip-preload.js'),
    path.join(process.resourcesPath || '', 'pip-preload.js'),
    path.join(process.resourcesPath || '', 'app', 'pip-preload.js')
  ]
  return candidates.find(p => {
    try { return fs.existsSync(p) } catch (_) { return false }
  }) || candidates[0]
})()

function registerPipPreload (ses) {
  if (ses.__pipPreloadRegistered) return
  ses.__pipPreloadRegistered = true
  const existing = ses.getPreloads()
  if (!existing.includes(PIP_PRELOAD_PATH)) {
    ses.setPreloads([...existing, PIP_PRELOAD_PATH])
  }
}

// ------------------------------------------------------------
//  Session config
// ------------------------------------------------------------
//
//  Маскуємо UA під справжній Chrome для більшості сайтів.
//  Інакше ChatGPT, Spotify, Notion, Figma, Discord, YouTube Studio
//  та інші серверно детектять "Electron/..." і ховають частину UI
//  або повністю ламають верстку.
//
//  ВИНЯТКИ (там лишаємо чистий Electron UA):
//   * accounts.google.com / *.google.com OAuth — інакше «This browser
//     or app may not be secure» і блок логіну.
//   * accounts.youtube.com — той самий потік логіну Google.
//
function buildChromeUA (electronUA) {
  // Витягуємо версію Chrome з нативного UA Electron, щоб client hints
  // (sec-ch-ua) збігалися з UA — інакше антифрод сайтів спрацьовує.
  const m = /Chrome\/([\d.]+)/.exec(electronUA || '')
  const chromeVer = m ? m[1] : '134.0.0.0'
  const major = chromeVer.split('.')[0]
  const platform = process.platform === 'darwin'
    ? 'Macintosh; Intel Mac OS X 10_15_7'
    : process.platform === 'linux'
      ? 'X11; Linux x86_64'
      : 'Windows NT 10.0; Win64; x64'
  const ua = `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer} Safari/537.36`
  const chUA = `"Chromium";v="${major}", "Not(A:Brand";v="24", "Google Chrome";v="${major}"`
  const chPlatform = process.platform === 'darwin' ? '"macOS"'
                   : process.platform === 'linux'  ? '"Linux"'
                   : '"Windows"'
  return { ua, chUA, chPlatform, major }
}

// Хости, для яких ЛИШАЄМО рідний Electron UA (логін Google).
function shouldKeepElectronUA (urlStr) {
  try {
    const h = new URL(urlStr).hostname
    return (
      h === 'accounts.google.com' ||
      h === 'accounts.youtube.com' ||
      h.endsWith('.accounts.google.com') ||
      h === 'oauth2.googleapis.com'
    )
  } catch (_) { return false }
}

// ------------------------------------------------------------
//  Built-in Adblock
// ------------------------------------------------------------
//  Простий, але дієвий блокувальник реклами/трекерів за списком хостів.
//  Список хостингів реклами/аналітики (subset з популярних блок-листів:
//  EasyList, AdGuard, uBlock filters). Працює як hostname-suffix matcher.
const ADBLOCK_HOSTS = [
  // Google ads / tracking
  'doubleclick.net','googlesyndication.com','googleadservices.com',
  'googletagmanager.com','googletagservices.com','google-analytics.com',
  'pagead2.googlesyndication.com','adservice.google.com','partner.googleadservices.com',
  // Facebook / Meta tracking
  'connect.facebook.net','facebook.com/tr','fbcdn.net/tr',
  // Major ad networks
  'adnxs.com','adsystem.com','amazon-adsystem.com','adsrvr.org',
  'criteo.com','criteo.net','outbrain.com','taboola.com',
  'pubmatic.com','rubiconproject.com','openx.net','openx.com',
  'casalemedia.com','adform.net','smartadserver.com','adsafeprotected.com',
  'moatads.com','scorecardresearch.com','quantserve.com','quantcount.com',
  'bluekai.com','demdex.net','everesttech.net','mathtag.com',
  'mediaplex.com','revsci.net','rfihub.com','rlcdn.com',
  'serving-sys.com','sitescout.com','turn.com','yieldmo.com',
  'zedo.com','adroll.com','adition.com','advertising.com',
  // Analytics & trackers
  'hotjar.com','mixpanel.com','amplitude.com','segment.com','segment.io',
  'fullstory.com','heap.io','heapanalytics.com','mouseflow.com',
  'newrelic.com','optimizely.com','crazyegg.com','clicktale.net',
  'chartbeat.com','chartbeat.net','parsely.com','perimeterx.net',
  // YouTube ads (specific paths handled below as well)
  'youtube.com/api/stats/ads','youtube.com/pagead','youtube.com/ptracking'
]

const ADBLOCK_URL_PATTERNS = [
  /\/pagead\//i,
  /\/doubleclick\//i,
  /googleads\.g\.doubleclick\.net/i,
  /\/api\/stats\/ads/i,
  /\/youtubei\/v1\/log_event/i,
  /\/ptracking\?/i,
  /googlesyndication/i,
  /[?&]ad_type=/i
]

let adblockEnabled = true
let adblockBlockedCount = 0

function isAdblockHit (url) {
  if (!adblockEnabled) return false
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase()
    for (const h of ADBLOCK_HOSTS) {
      if (host === h || host.endsWith('.' + h) || (h.includes('/') && (host + u.pathname).includes(h))) {
        return true
      }
    }
    for (const re of ADBLOCK_URL_PATTERNS) {
      if (re.test(url)) return true
    }
  } catch (_) {}
  return false
}

ipcMain.handle('adblock-get-state', () => ({ enabled: adblockEnabled, blocked: adblockBlockedCount }))
ipcMain.on('adblock-set-enabled', (e, val) => { adblockEnabled = !!val })

function configureSession (ses) {
  if (ses.__configured) return
  ses.__configured = true

  registerPipPreload(ses)

  // Adblock filter + network monitor inflight tracking — обидва в одному
  // onBeforeRequest, бо Electron дозволяє лише один listener на сесію.
  const __inflight = new Map()
  ses.__netInflight = __inflight
  ses.webRequest.onBeforeRequest((details, cb) => {
    if (isAdblockHit(details.url)) {
      adblockBlockedCount++
      if (mainWindow) mainWindow.webContents.send('adblock-blocked', { count: adblockBlockedCount })
      return cb({ cancel: true })
    }
    try {
      __inflight.set(details.id, { url: details.url, method: details.method,
        type: details.resourceType, started: Date.now() })
    } catch (_) {}
    cb({})
  })

  const electronUA = ses.getUserAgent()
  const { ua: chromeUA, chUA, chPlatform, major } = buildChromeUA(electronUA)

  // Глобальний дефолт — Chrome UA. Це робить більшість сайтів
  // (ChatGPT, Spotify Web, Notion, Figma, Discord) щасливими.
  try { ses.setUserAgent(chromeUA) } catch (_) {}

  // Перехоплюємо КОЖЕН запит і коригуємо UA + client hints.
  //  - для Google-логіну повертаємо Electron UA (інакше блок),
  //  - для решти підставляємо узгоджений Chrome UA та sec-ch-ua,
  //    щоб antibot/feature-detection бачили валідний Chrome.
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const headers = details.requestHeaders || {}
    if (shouldKeepElectronUA(details.url)) {
      headers['User-Agent'] = electronUA
      // Видаляємо client hints — нехай Chromium виставить дефолтні.
      delete headers['sec-ch-ua']
      delete headers['Sec-CH-UA']
      delete headers['sec-ch-ua-mobile']
      delete headers['Sec-CH-UA-Mobile']
      delete headers['sec-ch-ua-platform']
      delete headers['Sec-CH-UA-Platform']
    } else {
      headers['User-Agent'] = chromeUA
      headers['sec-ch-ua'] = chUA
      headers['sec-ch-ua-mobile'] = '?0'
      headers['sec-ch-ua-platform'] = chPlatform
    }
    cb({ requestHeaders: headers })
  })

  ses.setPermissionRequestHandler((wc, perm, cb) => {
    const allowed = ['clipboard-read', 'clipboard-sanitized-write', 'fullscreen',
                     'pointerLock', 'media', 'notifications', 'geolocation',
                     'midi', 'midiSysex']
    cb(allowed.includes(perm))
  })

  // -- Network monitor for our custom DevTools panel --
  if (!ses.__netMonitor) {
    ses.__netMonitor = true
    const inflight = ses.__netInflight || new Map()
    ses.webRequest.onCompleted((details) => {
      const meta = inflight.get(details.id) || {}
      inflight.delete(details.id)
      if (!mainWindow) return
      mainWindow.webContents.send('net-event', {
        wcId: details.webContentsId,
        url: details.url,
        method: meta.method || details.method,
        status: details.statusCode,
        type: meta.type || details.resourceType,
        size: details.responseHeaders && (details.responseHeaders['content-length'] || details.responseHeaders['Content-Length']),
        ms: Date.now() - (meta.started || Date.now())
      })
    })
    ses.webRequest.onErrorOccurred((details) => {
      inflight.delete(details.id)
      if (!mainWindow) return
      mainWindow.webContents.send('net-event', {
        wcId: details.webContentsId,
        url: details.url,
        method: details.method,
        status: 0,
        type: details.resourceType,
        error: details.error
      })
    })
  }
}

// ------------------------------------------------------------
//  Downloads
// ------------------------------------------------------------
const activeDownloads = new Map()  // id -> DownloadItem

function attachDownloadHandler (ses) {
  if (ses.__downloadHandlerAttached) return
  ses.__downloadHandlerAttached = true

  ses.on('will-download', (event, item) => {
    const id       = Date.now() + '-' + Math.random().toString(36).slice(2, 8)
    const filename = item.getFilename()
    const total    = item.getTotalBytes()
    const savePath = path.join(app.getPath('downloads'), filename)

    item.setSavePath(savePath)
    activeDownloads.set(id, item)

    if (mainWindow) {
      mainWindow.webContents.send('download-started',
        { id, filename, totalBytes: total, savePath })
    }

    item.on('updated', (e, state) => {
      if (!mainWindow) return
      mainWindow.webContents.send('download-progress', {
        id, state,
        received: item.getReceivedBytes(),
        total,
        paused: item.isPaused()
      })
    })

    item.once('done', (e, state) => {
      activeDownloads.delete(id)
      if (!mainWindow) return
      mainWindow.webContents.send('download-done',
        { id, state, path: savePath })
    })
  })
}

// ------------------------------------------------------------
//  Download IPC controls
// ------------------------------------------------------------
ipcMain.on('download-pause', (e, id) => {
  const it = activeDownloads.get(id); if (it) try { it.pause() } catch (_) {}
})
ipcMain.on('download-resume', (e, id) => {
  const it = activeDownloads.get(id); if (it && it.canResume()) try { it.resume() } catch (_) {}
})
ipcMain.on('download-cancel', (e, id) => {
  const it = activeDownloads.get(id); if (it) try { it.cancel() } catch (_) {}
})
ipcMain.handle('open-downloads-folder', () => {
  return shell.openPath(app.getPath('downloads'))
})
ipcMain.handle('show-item-in-folder', (e, p) => {
  if (p) shell.showItemInFolder(p)
})
ipcMain.handle('downloads-path', () => app.getPath('downloads'))

// ------------------------------------------------------------
//  Cookies API
// ------------------------------------------------------------
ipcMain.handle('cookies-list', async () => {
  const ses = session.fromPartition('persist:browser')
  const cookies = await ses.cookies.get({})
  return cookies.map(c => ({
    name: c.name, value: c.value, domain: c.domain, path: c.path,
    expirationDate: c.expirationDate || null,
    secure: !!c.secure, httpOnly: !!c.httpOnly
  }))
})
ipcMain.handle('cookies-clear-all', async () => {
  const ses = session.fromPartition('persist:browser')
  await ses.clearStorageData({ storages: ['cookies'] })
  return true
})
ipcMain.handle('cookies-remove', async (e, { url, name }) => {
  const ses = session.fromPartition('persist:browser')
  await ses.cookies.remove(url, name)
  return true
})

ipcMain.handle('userdata-path', () => customUserData)

// ------------------------------------------------------------
//  Page context menu (right-click on webview)
// ------------------------------------------------------------
ipcMain.on('page-context', (e, payload) => {
  if (!mainWindow) return
  const { x, y, linkURL, srcURL, pageURL, isVideo, isImage,
          selectionText, hasSelection, mediaType } = payload || {}

  const wcId = e.sender.id
  const targetURL = linkURL || srcURL || pageURL

  const template = []

  if (linkURL) {
    template.push(
      { label: 'Open in new tab',
        click: () => mainWindow.webContents.send('open-new-tab', linkURL) },
      { label: 'Open in new window',
        click: () => openNewWindow(linkURL) },
      { type: 'separator' },
      { label: 'Copy link address',
        click: () => clipboard.writeText(linkURL) },
      { label: 'Download link',
        click: () => {
          // Імітуємо завантаження посилання — Chromium download manager
          try {
            const wc = require('electron').webContents.fromId(wcId)
            if (wc) wc.downloadURL(linkURL)
          } catch (_) {}
        }
      },
      { type: 'separator' }
    )
  }

  if (isImage && srcURL) {
    template.push(
      { label: 'Open image in new tab',
        click: () => mainWindow.webContents.send('open-new-tab', srcURL) },
      { label: 'Save image',
        click: () => {
          try {
            const wc = require('electron').webContents.fromId(wcId)
            if (wc) wc.downloadURL(srcURL)
          } catch (_) {}
        }
      },
      { label: 'Copy image address',
        click: () => clipboard.writeText(srcURL) },
      { type: 'separator' }
    )
  }

  if (isVideo && srcURL) {
    template.push(
      { label: 'Save video',
        click: () => {
          try {
            const wc = require('electron').webContents.fromId(wcId)
            if (wc) wc.downloadURL(srcURL)
          } catch (_) {}
        }
      },
      { label: 'Copy video address',
        click: () => clipboard.writeText(srcURL) },
      { type: 'separator' }
    )
  }

  if (hasSelection && selectionText) {
    template.push(
      { label: 'Copy', role: 'copy' },
      { label: 'Search Google for "' + selectionText.slice(0, 30) + '"',
        click: () => mainWindow.webContents.send('open-new-tab',
          'https://www.google.com/search?q=' + encodeURIComponent(selectionText)) },
      { type: 'separator' }
    )
  }

  template.push(
    { label: 'Back',    click: () => { try { const wc = require('electron').webContents.fromId(wcId); wc && wc.canGoBack && wc.canGoBack() && wc.goBack() } catch (_) {} } },
    { label: 'Forward', click: () => { try { const wc = require('electron').webContents.fromId(wcId); wc && wc.canGoForward && wc.canGoForward() && wc.goForward() } catch (_) {} } },
    { label: 'Reload',  click: () => { try { const wc = require('electron').webContents.fromId(wcId); wc && wc.reload() } catch (_) {} } },
    { type: 'separator' },
    { label: 'View page source',
      click: () => mainWindow.webContents.send('open-new-tab', 'view-source:' + (pageURL || '')) },
    { label: 'Inspect / Developer console',
      click: () => {
        try {
          const wc = require('electron').webContents.fromId(wcId)
          if (wc) {
            // Send to our custom in-app glassmorphism console
            if (mainWindow) mainWindow.webContents.send('open-devtools', { wcId, x, y })
          }
        } catch (_) {}
      }
    }
  )

  const menu = Menu.buildFromTemplate(template)
  menu.popup({ window: mainWindow })
})

// ------------------------------------------------------------
//  Secondary windows (Open in new window)
// ------------------------------------------------------------
function openNewWindow (url) {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0a0a14',
    webPreferences: {
      webviewTag: true,
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false
    }
  })
  // Завантажуємо ту ж оболонку, але з URL у параметрі
  win.loadFile('index.html', { search: 'startUrl=' + encodeURIComponent(url) })
}

// ------------------------------------------------------------
//  Telegram floating panel (BrowserView attached to main window)
// ------------------------------------------------------------
let telegramView = null
let telegramUnread = 0
let telegramVisible = false
// Geometry of the inner web area (the BrowserView), in main-window coords.
// The renderer draws a glassmorphism frame around this rect.
const TG_FRAME = { titlebar: 36, padding: 10, radius: 18 }
let telegramRect = { x: 0, y: 0, w: 380, h: 580 } // inner web area

function sendTgState () {
  if (!mainWindow || mainWindow.isDestroyed()) return
  mainWindow.webContents.send('telegram-state', {
    visible: telegramVisible,
    unread: telegramUnread,
    rect: telegramRect,
    frame: TG_FRAME
  })
}

function ensureTelegramView () {
  if (telegramView && !telegramView.webContents.isDestroyed()) return telegramView

  telegramView = new BrowserView({
    webPreferences: {
      partition: 'persist:telegram',
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  })
  telegramView.setBackgroundColor('#17212b')
  telegramView.webContents.loadURL('https://web.telegram.org/a/')

  const updateUnread = (title) => {
    const m = (title || '').match(/^\((\d+)\)/)
    const n = m ? parseInt(m[1], 10) : 0
    const grew = n > telegramUnread
    if (n !== telegramUnread) {
      const prev = telegramUnread
      telegramUnread = n
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('telegram-unread', n)
      }
      // Якщо лічильник виріс і вікно TG зараз приховане — показати peek
      if (grew && !telegramVisible && mainWindow && !mainWindow.isDestroyed()) {
        // Тягнемо ім'я останнього чату/повідомлення з DOM Telegram Web
        const probe = `(() => {
          try {
            const t = (document.title || '').replace(/^\\(\\d+\\)\\s*/, '');
            // Telegram Web A: список чатів — div[role="button"] з .ListItem-button усередині
            const items = document.querySelectorAll('.chat-list .ListItem, .chat-list .Chat, .chats-container .ListItem');
            for (const it of items) {
              if (it.querySelector('.Badge, .badge, .unread')) {
                const name = it.querySelector('.title, .fullName, .ListItem-button .title');
                const last = it.querySelector('.subtitle, .last-message, .ListItem-button .subtitle');
                return {
                  from: name ? (name.innerText || '').trim() : t,
                  text: last ? (last.innerText || '').trim().slice(0, 80) : ''
                };
              }
            }
            return { from: t || 'Telegram', text: '' };
          } catch (_) { return { from: 'Telegram', text: '' }; }
        })()`
        telegramView.webContents.executeJavaScript(probe).then(info => {
          try {
            mainWindow.webContents.send('telegram-message', {
              from:  (info && info.from)  || 'Telegram',
              text:  (info && info.text)  || 'New message',
              count: n - prev
            })
          } catch (_) {}
        }).catch(() => {
          try {
            mainWindow.webContents.send('telegram-message', {
              from: 'Telegram', text: 'New message', count: n - prev
            })
          } catch (_) {}
        })
      }
    }
  }
  telegramView.webContents.on('page-title-updated', (e, title) => updateUnread(title))
  telegramView.webContents.on('did-finish-load', () => {
    updateUnread(telegramView.webContents.getTitle())
    // Lightly tweak page background so rounded corners blend
    telegramView.webContents.insertCSS(`
      html, body { background: #17212b !important; }
    `).catch(() => {})
  })
  telegramView.webContents.setWindowOpenHandler(({ url }) => {
    if (!/web\.telegram\.org/.test(url)) {
      shell.openExternal(url)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })
  return telegramView
}

function applyTelegramBounds () {
  if (!telegramView || !mainWindow || mainWindow.isDestroyed()) return
  const cb = mainWindow.getContentBounds()
  // Clamp inside the main window content area
  const w = Math.min(telegramRect.w, cb.width  - TG_FRAME.padding * 2)
  const h = Math.min(telegramRect.h, cb.height - TG_FRAME.titlebar - TG_FRAME.padding * 2)
  const x = Math.max(TG_FRAME.padding, Math.min(telegramRect.x, cb.width  - w - TG_FRAME.padding))
  const y = Math.max(TG_FRAME.titlebar, Math.min(telegramRect.y, cb.height - h - TG_FRAME.padding))
  telegramRect = { x, y, w, h }
  telegramView.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) })
  telegramView.setAutoResize({ width: false, height: false, horizontal: false, vertical: false })
}

function defaultTelegramPos () {
  if (!mainWindow) return
  const cb = mainWindow.getContentBounds()
  telegramRect.w = 380
  telegramRect.h = Math.min(580, cb.height - TG_FRAME.titlebar - TG_FRAME.padding * 2 - 20)
  // anchor under the topbar near the right edge (close to TG icon)
  telegramRect.x = Math.max(TG_FRAME.padding, cb.width - telegramRect.w - 80)
  telegramRect.y = TG_FRAME.titlebar + 8
}

function showTelegram (anchor) {
  if (!mainWindow || mainWindow.isDestroyed()) return
  ensureTelegramView()
  if (anchor && typeof anchor.x === 'number') {
    // open near the icon if not pinned/positioned yet
    const cb = mainWindow.getContentBounds()
    telegramRect.w = telegramRect.w || 380
    telegramRect.h = telegramRect.h || 580
    telegramRect.x = Math.min(cb.width - telegramRect.w - TG_FRAME.padding,
                              Math.max(TG_FRAME.padding, anchor.x - telegramRect.w + 40))
    telegramRect.y = Math.max(TG_FRAME.titlebar + 4, anchor.y + 8)
  } else if (!telegramRect.x && !telegramRect.y) {
    defaultTelegramPos()
  }
  if (mainWindow.getBrowserViews().indexOf(telegramView) === -1) {
    mainWindow.addBrowserView(telegramView)
  }
  applyTelegramBounds()
  telegramVisible = true
  sendTgState()
}

function hideTelegram () {
  if (!telegramView || !mainWindow || mainWindow.isDestroyed()) {
    telegramVisible = false
    sendTgState()
    return
  }
  try { mainWindow.removeBrowserView(telegramView) } catch (_) {}
  telegramVisible = false
  sendTgState()
}

ipcMain.on('telegram-toggle', (e, anchor) => {
  if (telegramVisible) hideTelegram()
  else showTelegram(anchor)
})
ipcMain.on('telegram-open', (e, anchor) => showTelegram(anchor))
ipcMain.on('telegram-close', () => hideTelegram())
ipcMain.on('telegram-set-rect', (e, rect) => {
  if (!rect) return
  telegramRect = {
    x: Number(rect.x) || telegramRect.x,
    y: Number(rect.y) || telegramRect.y,
    w: Math.max(280, Number(rect.w) || telegramRect.w),
    h: Math.max(360, Number(rect.h) || telegramRect.h)
  }
  if (telegramVisible) applyTelegramBounds()
  sendTgState()
})
ipcMain.on('telegram-reload', () => {
  if (telegramView && !telegramView.webContents.isDestroyed()) telegramView.webContents.reload()
})
ipcMain.handle('telegram-state', () => ({
  unread: telegramUnread,
  visible: telegramVisible,
  rect: telegramRect,
  frame: TG_FRAME
}))

// ------------------------------------------------------------
//  Window
// ------------------------------------------------------------
function createWindow () {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1300,
    minHeight: 900,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#0a0a14',
    show: false,
    webPreferences: {
      webviewTag: true,
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  })
  
  mainWindow.loadFile('index.html')
  mainWindow.once('ready-to-show', () => mainWindow.show())

  mainWindow.on('maximize',   () => mainWindow.webContents.send('window-state', 'maximized'))
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window-state', 'normal'))
  mainWindow.on('resize', () => { if (telegramVisible) applyTelegramBounds() })

  ipcMain.removeAllListeners('window-minimize')
  ipcMain.removeAllListeners('window-maximize')
  ipcMain.removeAllListeners('window-close')
  ipcMain.on('window-minimize', () => mainWindow.minimize())
  ipcMain.on('window-maximize', () => {
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()
  })
  ipcMain.on('window-close', () => mainWindow.close())
}

// ------------------------------------------------------------
//  App lifecycle
// ------------------------------------------------------------
app.on('web-contents-created', (e, contents) => {
  if (contents.session) {
    configureSession(contents.session)
    attachDownloadHandler(contents.session)
  }

  // Застосовуємо UA та реєструємо preload для будь-якого <webview>
  contents.on('will-attach-webview', (ev, webPreferences, params) => {
    const partition = webPreferences.partition || (params && params.partition) || 'persist:browser'
    const ses = session.fromPartition(partition)
    configureSession(ses)
    attachDownloadHandler(ses)
    if (!webPreferences.preload) {
      webPreferences.preload = PIP_PRELOAD_PATH
    }
  })

  contents.setWindowOpenHandler(({ url }) => {
    if (mainWindow) mainWindow.webContents.send('open-new-tab', url)
    return { action: 'deny' }
  })

  // Глобальні шорткати браузера, що працюють навіть коли фокус
  // у webview або при українській/російській розкладці.
  // Використовуємо input.code (фізична клавіша), а не input.key.
  contents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return
    // F12 — toggle our custom DevTools (no modifiers)
    if ((input.code === 'F12' || input.key === 'F12') && !input.alt && !input.control && !input.meta && !input.shift) {
      if (mainWindow) {
        ev.preventDefault()
        mainWindow.webContents.send('global-shortcut', 'devtools-toggle')
      }
      return
    }
    if (!(input.control || input.meta) || input.alt) return
    const code = input.code
    const key = String(input.key || '').toLowerCase()
    let action = null
    if (input.shift) {
      if (code === 'KeyT' || key === 't' || key === 'е') action = 'reopen-tab'
      else if (code === 'KeyP' || key === 'p' || key === 'з') action = 'pip-toggle'
      else if (code === 'KeyI' || key === 'i' || key === 'ш') action = 'devtools-toggle'
      else if (code === 'KeyJ' || key === 'j' || key === 'о') action = 'devtools-toggle'
      else if (code === 'KeyR' || key === 'r' || key === 'к') action = 'reader-toggle'
    } else {
      if      (code === 'KeyH' || key === 'h' || key === 'р') action = 'history'
      else if (code === 'KeyJ' || key === 'j' || key === 'о') action = 'downloads'
      else if (code === 'KeyP' || key === 'p' || key === 'з') action = 'passwords'
    }
    if (action && mainWindow) {
      ev.preventDefault()
      mainWindow.webContents.send('global-shortcut', action)
    }
  })

  // Mouse side-buttons (X1/X2) — back/forward для активного webview.
  // Працює навіть коли курсор всередині сторінки.
  contents.on('input-event', (ev, input) => {
    if (!input || input.type !== 'mouseDown') return
    // Electron присвоює button = 'browserBack' / 'browserForward' для X1/X2
    if (input.button === 'browserBack') {
      if (mainWindow) mainWindow.webContents.send('mouse-nav', 'back')
    } else if (input.button === 'browserForward') {
      if (mainWindow) mainWindow.webContents.send('mouse-nav', 'forward')
    }
  })

  // Контекстне меню сторінки — ловимо у renderer через JS у webview;
  // тут залишаємо запасний шлях через 'context-menu' Electron-евент
  contents.on('context-menu', (ev, params) => {
    if (!mainWindow) return
    mainWindow.webContents.send('relay-page-context', {
      wcId: contents.id,
      x: params.x, y: params.y,
      linkURL: params.linkURL,
      srcURL: params.srcURL,
      pageURL: params.pageURL,
      isVideo: params.mediaType === 'video',
      isImage: params.mediaType === 'image',
      selectionText: params.selectionText,
      hasSelection: !!params.selectionText,
      mediaType: params.mediaType
    })
  })
})

// Renderer просить нас показати меню для конкретного wcId
ipcMain.on('show-page-context', (e, payload) => {
  // Прокидаємо як нативне меню
  if (!mainWindow) return
  // Reuse 'page-context' code by emitting on a fake sender:
  // простіше зробити окрему функцію
  showContextMenuForWc(payload)
})

function showContextMenuForWc (payload) {
  const { wcId, x, y, linkURL, srcURL, pageURL, isVideo, isImage,
          selectionText, hasSelection } = payload || {}
  const { webContents } = require('electron')
  const wc = webContents.fromId(wcId)

  const template = []

  if (linkURL) {
    template.push(
      { label: 'Open link in new tab',
        click: () => mainWindow.webContents.send('open-new-tab', linkURL) },
      { label: 'Open link in new window',
        click: () => openNewWindow(linkURL) },
      { label: 'Download link',
        click: () => { try { wc && wc.downloadURL(linkURL) } catch (_) {} } },
      { label: 'Copy link',
        click: () => clipboard.writeText(linkURL) },
      { type: 'separator' }
    )
  }

  if (isImage && srcURL) {
    template.push(
      { label: 'Open image in new tab',
        click: () => mainWindow.webContents.send('open-new-tab', srcURL) },
      { label: 'Save image',
        click: () => { try { wc && wc.downloadURL(srcURL) } catch (_) {} } },
      { label: 'Copy image address',
        click: () => clipboard.writeText(srcURL) },
      { type: 'separator' }
    )
  }

  if (isVideo && srcURL) {
    template.push(
      { label: 'Save video',
        click: () => { try { wc && wc.downloadURL(srcURL) } catch (_) {} } },
      { label: 'Copy video address',
        click: () => clipboard.writeText(srcURL) },
      { type: 'separator' }
    )
  }

  if (hasSelection && selectionText) {
    template.push(
      { label: 'Copy', role: 'copy' },
      { label: 'Search Google',
        click: () => mainWindow.webContents.send('open-new-tab',
          'https://www.google.com/search?q=' + encodeURIComponent(selectionText)) },
      { type: 'separator' }
    )
  }

  template.push(
    { label: 'Back',    enabled: !!(wc && wc.canGoBack && wc.canGoBack()),
      click: () => { try { wc.goBack() } catch (_) {} } },
    { label: 'Forward', enabled: !!(wc && wc.canGoForward && wc.canGoForward()),
      click: () => { try { wc.goForward() } catch (_) {} } },
    { label: 'Reload',  click: () => { try { wc && wc.reload() } catch (_) {} } },
    { type: 'separator' },
    { label: 'Developer console',
      click: () => {
        try {
          if (!wc) return
          if (mainWindow) mainWindow.webContents.send('open-devtools', { wcId, x, y })
        } catch (_) {}
      }
    }
  )

  Menu.buildFromTemplate(template).popup({ window: mainWindow })
}

app.whenReady().then(() => {
  configureSession(session.defaultSession)
  configureSession(session.fromPartition('persist:browser'))
  attachDownloadHandler(session.defaultSession)
  attachDownloadHandler(session.fromPartition('persist:browser'))
  createWindow()

  // Telemetry init (gated by user consent — actual sending only happens
  // once renderer reports telemetryEnabled = true).
  try {
    Telemetry.init({
      appVersion: app.getVersion(),
      userData: customUserData,
      enabledGetter: () => telemetryEnabled
    })
  } catch (_) {}

  // Записуємо session/startup тільки після того, як renderer
  // повідомить про згоду. Слухаємо разовий сигнал.
  ipcMain.once('telemetry-startup-report', () => {
    try { Telemetry.session({ startupMs: Date.now() - APP_START_T }) } catch (_) {}
  })

  // Auto-updater
  try { Updater.init({ mainWindow, version: app.getVersion() }) } catch (_) {}

  // Renderer-process crash relays
  ipcMain.on('telemetry-crash', (e, payload = {}) => {
    try {
      Telemetry.crash({
        process: payload.process || 'renderer',
        reason: payload.reason, stack: payload.stack
      })
    } catch (_) {}
  })

  app.on('render-process-gone', (e, wc, details) => {
    try {
      Telemetry.crash({
        process: 'renderer',
        reason: (details && details.reason) || 'render-process-gone',
        stack: ''
      })
    } catch (_) {}
  })
  app.on('child-process-gone', (e, details) => {
    try {
      Telemetry.crash({
        process: (details && details.type) || 'child',
        reason: (details && details.reason) || 'child-process-gone',
        stack: ''
      })
    } catch (_) {}
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
