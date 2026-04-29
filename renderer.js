// ============================================================
//  MY BROWSER — Renderer Process
// ============================================================

const path = require('path')
const { ipcRenderer, shell } = require('electron')

const HOME_URL = 'file://' + path.join(__dirname, 'home.html').replace(/\\/g, '/')
const $ = (id) => document.getElementById(id)


// ------------------------------------------------------------
//  DOM refs
// ------------------------------------------------------------
const tabsBar           = $('tabs')
const newTabBtn         = $('new-tab')
const urlInput          = $('url')
const backBtn           = $('back')
const forwardBtn        = $('forward')
const reloadBtn         = $('reload')
const homeBtn           = $('home')
const webviewContainer  = $('webview-container')
const tintEl            = $('topbar-tint')
const dragHandle        = $('drag-handle')

const menuBtn   = $('menu-btn')
const dropdown  = $('dropdown-menu')
const overlay   = $('overlay')

const historyPanel    = $('history-panel')
const downloadsPanel  = $('downloads-panel')
const passwordsPanel  = $('passwords-panel')
const cookiesPanel    = $('cookies-panel')
const settingsPanel   = $('settings-panel')

const historyList    = $('history-list')
const downloadsList  = $('downloads-list')
const passwordsList  = $('passwords-list')
const cookiesList    = $('cookies-list')

const historySearchInput = $('history-search')
const cookiesSearchInput = $('cookies-search')
const historyClearBtn    = $('history-clear')
const downloadsClearBtn  = $('downloads-clear')
const passwordsClearBtn  = $('passwords-clear')
const cookiesClearBtn    = $('cookies-clear')

const dlBadge    = $('dl-badge')
const ddDlCount  = $('dd-dl-count')
const tabCtxMenu = $('tab-ctx-menu')
const tabsBarCtxMenu = document.getElementById('tabs-bar-ctx-menu')
const tabsBarReopenItem = document.getElementById('tabs-bar-reopen')

// Stack of recently closed tabs (most recent last)
const closedTabsStack = []
const CLOSED_STACK_LIMIT = 20

const setHomepage   = $('set-homepage')
const setSavehist   = $('set-savehist')
const setClearAll   = $('set-clear-all')
const setTheme      = $('set-theme')
const setLightFrom  = $('set-light-from')
const setDarkFrom   = $('set-dark-from')
const setZoom       = $('set-zoom')
const zoomValue     = $('zoom-value')
const scheduleRow   = $('schedule-row')


// ------------------------------------------------------------
//  State
// ------------------------------------------------------------
let tabs         = []
let activeTabId  = null
let tabCounter   = 0
let ctxMenuTabId = null
let dragSrcId    = null
let dragSrcFolderTabId = null   // drag з popover-папки
let dragSrcFolderId    = null   // drag самої папки

// ------------------------------------------------------------
//  Tab folders state & DOM refs
// ------------------------------------------------------------
const foldersBar     = document.getElementById('folders')
const folderPop      = document.getElementById('folder-pop')
const folderPopTitle = document.getElementById('folder-pop-title')
const folderPopList  = document.getElementById('folder-pop-list')
const folderPopRename = document.getElementById('folder-pop-rename')
const folderPopUnfold = document.getElementById('folder-pop-unfold')
const folderPopClose  = document.getElementById('folder-pop-close')
const limitModal     = document.getElementById('limit-modal')
const limitModalOk   = document.getElementById('limit-modal-ok')

const FOLDER_LIMIT = 25          // жорсткий верхній cap на кількість папок (ліберальний)
// Динамічна кількість папок на folders-bar:
//   • ≤ 1280px (narrow / compact mode): завжди 4
//   • > 1280px: +1 папка за кожні 120px ширини понад 1280
//   • cap = FOLDER_LIMIT (25)
// Приклади: 1280→4, 1400→5, 1520→6, 1920→9, 2560→14
function getMaxFoldersOnBar () {
  const w = window.innerWidth
  if (w <= 1280) return 4
  const extra = Math.floor((w - 1280) / 120)
  return Math.min(FOLDER_LIMIT, 4 + extra)
}
const TAB_LIMIT = 100            // ліміт загальних вкладок у браузері
const AUTO_FOLDER_AT = 10         // авто-групування коли >= 10 видимих вкладок на барі
const SMALL_WINDOW_PX = 900       // нижче цієї ширини — режим overflow з ⋯
const SMALL_VISIBLE_TABS = 4      // макс. видимих вкладок у малому вікні
let   folderCounter = 0
const folders = []                // [{ id, name, tabIds: [...], color: 'red'|'blue'|... }]
let   openFolderId = null         // id відкритої (popover) папки
let   suppressOverflowCheck = false

// Список доступних кольорів-маркерів для папок
const FOLDER_COLORS = [
  { id: 'red',    hex: '#f43f5e' },
  { id: 'orange', hex: '#f97316' },
  { id: 'yellow', hex: '#eab308' },
  { id: 'green',  hex: '#22c55e' },
  { id: 'cyan',   hex: '#06b6d4' },
  { id: 'blue',   hex: '#3b82f6' },
  { id: 'purple', hex: '#a855f7' },
  { id: 'pink',   hex: '#ec4899' }
]

function getFolderElementsSafe () {
  return foldersBar && folderPop && folderPopTitle && folderPopList
}

// SVG icon for folder (lucide-style "folder" with subtle fold)
const FOLDER_SVG = `
<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
     stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M4 6.5a2 2 0 0 1 2-2h3.4a2 2 0 0 1 1.42.59l1.18 1.18a2 2 0 0 0 1.42.59H18a2 2 0 0 1 2 2v8.64a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5z"/>
  <path d="M4 9h16" opacity="0.45"/>
</svg>`
const FOLDER_OPEN_SVG = `
<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
     stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M4 6.5a2 2 0 0 1 2-2h3.4a2 2 0 0 1 1.42.59l1.18 1.18a2 2 0 0 0 1.42.59H18a2 2 0 0 1 2 2v1.5"/>
  <path d="M3.5 19.5 5 11h16l-1.5 7a2 2 0 0 1-1.97 1.5H5.5a2 2 0 0 1-2-1.5z"/>
</svg>`


// ------------------------------------------------------------
//  Drag handle hover
// ------------------------------------------------------------
let dragHoverFrame = null
window.addEventListener('pointermove', (e) => {
  if (dragHoverFrame) return
  dragHoverFrame = requestAnimationFrame(() => {
    dragHoverFrame = null
    const r = dragHandle.getBoundingClientRect()
    const inside =
      e.clientX >= r.left && e.clientX <= r.right &&
      e.clientY >= r.top  && e.clientY <= r.bottom
    dragHandle.classList.toggle('hovered', inside)
  })
})
window.addEventListener('pointerleave', () => dragHandle.classList.remove('hovered'))

ipcRenderer.on('window-state', (e, state) => {
  document.body.classList.toggle('maximized', state === 'maximized')
})

ipcRenderer.on('open-new-tab', (e, url) => createTab(url))

// Контекстне меню сторінки (ПКМ по webview) — приходить з main
ipcRenderer.on('relay-page-context', (e, payload) => {
  ipcRenderer.send('show-page-context', payload)
})


// ------------------------------------------------------------
//  Settings
// ------------------------------------------------------------
const settings = JSON.parse(localStorage.getItem('settings') || '{}')
function saveSettings () { localStorage.setItem('settings', JSON.stringify(settings)) }

setHomepage.value   = settings.homepage || ''
setSavehist.checked = settings.saveHistory !== false

setHomepage.addEventListener('change', () => {
  settings.homepage = setHomepage.value.trim(); saveSettings()
})
setSavehist.addEventListener('change', () => {
  settings.saveHistory = setSavehist.checked; saveSettings()
})

// --- Reader Mode toggle ---
const setReaderEnabled = $('set-reader-enabled')
if (setReaderEnabled) {
  setReaderEnabled.checked = settings.readerEnabled !== false
  setReaderEnabled.addEventListener('change', () => {
    settings.readerEnabled = setReaderEnabled.checked
    saveSettings()
    updateReaderBtnVisibility()
  })
}

// --- Adblock toggle ---
const setAdblockEnabled = $('set-adblock-enabled')
const shieldWrap = $('shield-wrap')
const shieldBtn  = $('shield-btn')
const shieldTooltipSub = $('shield-tooltip-sub')
const shieldTooltipTitle = document.querySelector('.shield-tooltip-title')

let adblockBlockedCount = 0
function applyAdblockUi () {
  const on = settings.adblockEnabled !== false
  // Повністю ховаємо значок щита, якщо вимкнено в налаштуваннях
  if (shieldWrap) {
    shieldWrap.classList.toggle('disabled', !on)
    shieldWrap.classList.toggle('hidden', !on)
    shieldWrap.style.display = on ? '' : 'none'
    shieldWrap.toggleAttribute('hidden', !on)
    shieldWrap.setAttribute('aria-hidden', on ? 'false' : 'true')
  }
  if (shieldBtn) shieldBtn.classList.toggle('disabled', !on)
  if (shieldTooltipTitle) {
    const dot = shieldTooltipTitle.querySelector('.shield-tooltip-dot')
    shieldTooltipTitle.innerHTML = ''
    if (dot) shieldTooltipTitle.appendChild(dot)
    else {
      const d = document.createElement('span')
      d.className = 'shield-tooltip-dot'
      shieldTooltipTitle.appendChild(d)
    }
    const txt = document.createTextNode(
      on ? ' Ви повністю захищені від реклами' : ' Захист від реклами вимкнено'
    )
    shieldTooltipTitle.appendChild(txt)
  }
  if (shieldTooltipSub) {
    shieldTooltipSub.textContent = on
      ? `Заблоковано ${adblockBlockedCount} запитів`
      : 'Увімкніть у налаштуваннях'
  }
}
if (setAdblockEnabled) {
  setAdblockEnabled.checked = settings.adblockEnabled !== false
  setAdblockEnabled.addEventListener('change', () => {
    settings.adblockEnabled = setAdblockEnabled.checked
    saveSettings()
    ipcRenderer.send('adblock-set-enabled', settings.adblockEnabled)
    applyAdblockUi()
  })
}
// initial sync to main
ipcRenderer.send('adblock-set-enabled', settings.adblockEnabled !== false)
ipcRenderer.on('adblock-blocked', (e, payload) => {
  adblockBlockedCount = payload && payload.count || adblockBlockedCount
  if (shieldTooltipSub && settings.adblockEnabled !== false) {
    shieldTooltipSub.textContent = `Заблоковано ${adblockBlockedCount} запитів`
  }
})
applyAdblockUi()

// ============================================================
//  Telemetry (privacy-friendly, opt-in)
// ============================================================
//  Стан зберігається у settings.telemetryEnabled.
//  За замовчуванням undefined → користувач відповідає на welcome.
//  Якщо true — main process починає надсилати агреговану статистику
//  у Supabase. Жодних URL, паролів, e-mail чи IP не передається.
const setTelemetryEnabled = $('set-telemetry-enabled')
const telemetryConfirmOverlay = $('telemetry-confirm-overlay')
const telemetryConfirmOk      = $('telemetry-confirm-ok')
const telemetryConfirmCancel  = $('telemetry-confirm-cancel')

function pushTelemetryStateToMain () {
  ipcRenderer.send('telemetry-set-enabled', settings.telemetryEnabled === true)
}
function reportStartupOnce () {
  if (settings.telemetryEnabled === true && !window.__beeStartupReported) {
    window.__beeStartupReported = true
    // Невеличка затримка, щоб main вже отримав 'telemetry-set-enabled'
    setTimeout(() => ipcRenderer.send('telemetry-startup-report'), 50)
  }
}
function trackEvent (name, data) {
  try { ipcRenderer.send('telemetry-event', { name: name, data: data || {} }) } catch (_) {}
}
window.beeTrack = trackEvent

// Renderer-side crash relay
window.addEventListener('error', (e) => {
  try {
    ipcRenderer.send('telemetry-crash', {
      process: 'renderer',
      reason: e && e.message,
      stack: e && e.error && e.error.stack
    })
  } catch (_) {}
})
window.addEventListener('unhandledrejection', (e) => {
  try {
    const r = e && e.reason
    ipcRenderer.send('telemetry-crash', {
      process: 'renderer',
      reason: String((r && r.message) || r),
      stack: r && r.stack
    })
  } catch (_) {}
})

if (setTelemetryEnabled) {
  setTelemetryEnabled.checked = settings.telemetryEnabled === true
  setTelemetryEnabled.addEventListener('change', () => {
    if (!setTelemetryEnabled.checked) {
      // Спершу запитуємо підтвердження вимкнення
      setTelemetryEnabled.checked = true   // повертаємо до моменту підтвердження
      if (telemetryConfirmOverlay) telemetryConfirmOverlay.classList.add('show')
    } else {
      settings.telemetryEnabled = true
      saveSettings()
      pushTelemetryStateToMain()
      reportStartupOnce()
    }
  })
}
if (telemetryConfirmCancel) {
  telemetryConfirmCancel.addEventListener('click', () => {
    if (telemetryConfirmOverlay) telemetryConfirmOverlay.classList.remove('show')
    if (setTelemetryEnabled) setTelemetryEnabled.checked = true
    settings.telemetryEnabled = true
    saveSettings()
    pushTelemetryStateToMain()
  })
}
if (telemetryConfirmOk) {
  telemetryConfirmOk.addEventListener('click', () => {
    if (telemetryConfirmOverlay) telemetryConfirmOverlay.classList.remove('show')
    if (setTelemetryEnabled) setTelemetryEnabled.checked = false
    settings.telemetryEnabled = false
    saveSettings()
    pushTelemetryStateToMain()
  })
}
// Initial sync to main
pushTelemetryStateToMain()
reportStartupOnce()

// ============================================================
//  Auto-updater UI
// ============================================================
const updateToast       = $('update-toast')
const updateToastSub    = $('update-toast-sub')
const updateToastLater  = $('update-toast-later')
const updateToastInst   = $('update-toast-install')
const updateToastProg   = $('update-toast-progress')
const updateToastBar    = $('update-toast-bar')
let pendingUpdate = null

ipcRenderer.on('update-available', (e, info) => {
  pendingUpdate = info || {}
  if (!updateToast) return
  if (updateToastSub) {
    updateToastSub.textContent =
      'Bee Browser ' + (pendingUpdate.version || '') +
      ' is available. You have ' + (pendingUpdate.currentVersion || '') + '.'
  }
  if (updateToastProg) updateToastProg.hidden = true
  if (updateToastBar)  updateToastBar.style.width = '0%'
  if (updateToastInst) {
    updateToastInst.disabled = false
    updateToastInst.textContent = 'Install'
  }
  updateToast.hidden = false
})
ipcRenderer.on('update-progress', (e, p) => {
  if (!updateToastProg || !updateToastBar) return
  updateToastProg.hidden = false
  updateToastBar.style.width = ((p && p.pct) || 0) + '%'
})
if (updateToastLater) {
  updateToastLater.addEventListener('click', () => {
    if (updateToast) updateToast.hidden = true
  })
}
if (updateToastInst) {
  updateToastInst.addEventListener('click', async () => {
    if (!pendingUpdate) return
    updateToastInst.disabled = true
    updateToastInst.textContent = 'Downloading…'
    try {
      const res = await ipcRenderer.invoke('updater-install', {
        url: pendingUpdate.url,
        assetName: pendingUpdate.assetName
      })
      if (res && res.ok) {
        updateToastInst.textContent = res.opened === 'external' ? 'Opened' : 'Launched'
        setTimeout(() => { if (updateToast) updateToast.hidden = true }, 1500)
      } else {
        updateToastInst.textContent = 'Failed'
        updateToastInst.disabled = false
      }
    } catch (_) {
      updateToastInst.textContent = 'Failed'
      updateToastInst.disabled = false
    }
  })
}


// ---- Telegram floating frame ----
const tgWrap = $('tg-wrap')
const tgBtn = $('tg-btn')
const tgBadge = $('tg-badge')
const tgFrame = $('tg-frame')
const tgFrameDrag = $('tg-frame-drag')
const tgFramePin = $('tg-frame-pin')
const tgFrameReload = $('tg-frame-reload')
const tgFrameClose = $('tg-frame-close')
const tgOutside = $('tg-outside')
const setTelegramEnabled = $('set-telegram-enabled')

let tgVisibleUI = false
let tgPinned = false
let tgClosingTimer = null
let tgRect = null   // { x, y, w, h } of the inner BrowserView in main-window coords
let tgFrameInfo = { titlebar: 36, padding: 10, radius: 18 }

function applyTelegramUi () {
  const on = settings.telegramEnabled !== false
  if (tgWrap) tgWrap.classList.toggle('hidden', !on)
}
function setTgUnread (n) {
  if (!tgBadge) return
  if (n > 0) {
    tgBadge.textContent = n > 99 ? '99+' : String(n)
    tgBadge.classList.add('show')
    tgBadge.classList.remove('dot')
  } else {
    tgBadge.classList.remove('show')
    tgBadge.textContent = ''
  }
}

// Position the glassmorphism frame to wrap around the BrowserView rect.
function positionTgFrame (rect) {
  if (!tgFrame || !rect) return
  tgRect = { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
  const fx = Math.round(rect.x)
  const fy = Math.round(rect.y - tgFrameInfo.titlebar)
  const fw = Math.round(rect.w)
  const fh = Math.round(rect.h + tgFrameInfo.titlebar)
  tgFrame.style.left = fx + 'px'
  tgFrame.style.top = fy + 'px'
  tgFrame.style.width = fw + 'px'
  tgFrame.style.height = fh + 'px'
}

function showTgFrame () {
  if (!tgFrame) return
  if (tgClosingTimer) { clearTimeout(tgClosingTimer); tgClosingTimer = null }
  tgFrame.hidden = false
  tgFrame.classList.remove('closing')
  requestAnimationFrame(() => tgFrame.classList.add('show'))
  tgVisibleUI = true
  if (tgOutside) tgOutside.hidden = tgPinned
}
function hideTgFrame ({ silent = false } = {}) {
  if (!tgFrame || !tgVisibleUI) return
  tgVisibleUI = false
  tgFrame.classList.remove('show')
  tgFrame.classList.add('closing')
  if (tgOutside) tgOutside.hidden = true
  if (tgClosingTimer) clearTimeout(tgClosingTimer)
  tgClosingTimer = setTimeout(() => {
    tgFrame.hidden = true
    tgFrame.classList.remove('closing')
  }, 220)
  if (!silent) ipcRenderer.send('telegram-close')
}

function setPinned (val) {
  tgPinned = !!val
  if (tgFramePin) {
    tgFramePin.classList.toggle('pinned', tgPinned)
    tgFramePin.title = tgPinned ? 'Unpin' : 'Pin (keep open)'
  }
  if (tgOutside) tgOutside.hidden = tgPinned || !tgVisibleUI
}

if (tgBtn) {
  tgBtn.addEventListener('click', (ev) => {
    const r = tgBtn.getBoundingClientRect()
    if (tgVisibleUI) {
      hideTgFrame()
    } else {
      ipcRenderer.send('telegram-toggle', { x: Math.round(r.right), y: Math.round(r.bottom) })
      tgBtn.classList.add('active')
      setTimeout(() => tgBtn.classList.remove('active'), 200)
      setTgUnread(0)
    }
    ev.stopPropagation()
  })
}

if (tgOutside) {
  tgOutside.addEventListener('mousedown', (ev) => {
    ev.preventDefault(); ev.stopPropagation()
    hideTgFrame()
  })
}
if (tgFrame) {
  tgFrame.addEventListener('mousedown', (ev) => ev.stopPropagation())
}

if (tgFrameClose) tgFrameClose.addEventListener('click', () => hideTgFrame())
if (tgFrameReload) tgFrameReload.addEventListener('click', () => ipcRenderer.send('telegram-reload'))
if (tgFramePin) tgFramePin.addEventListener('click', (ev) => {
  ev.stopPropagation()
  setPinned(!tgPinned)
})

// --- Drag the frame ---
let tgDrag = null
if (tgFrameDrag) {
  tgFrameDrag.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0 || !tgRect) return
    tgDrag = { sx: ev.clientX, sy: ev.clientY, ox: tgRect.x, oy: tgRect.y }
    tgFrame.classList.add('dragging')
    ev.preventDefault()
  })
}
window.addEventListener('mousemove', (ev) => {
  if (!tgDrag || !tgRect) return
  const newRect = {
    x: tgDrag.ox + (ev.clientX - tgDrag.sx),
    y: tgDrag.oy + (ev.clientY - tgDrag.sy),
    w: tgRect.w, h: tgRect.h
  }
  positionTgFrame(newRect)
  ipcRenderer.send('telegram-set-rect', newRect)
})
window.addEventListener('mouseup', () => {
  if (!tgDrag) return
  tgDrag = null
  if (tgFrame) tgFrame.classList.remove('dragging')
})

window.addEventListener('resize', () => {
  if (tgVisibleUI && tgRect) ipcRenderer.send('telegram-set-rect', tgRect)
})

if (setTelegramEnabled) {
  setTelegramEnabled.checked = settings.telegramEnabled !== false
  setTelegramEnabled.addEventListener('change', () => {
    settings.telegramEnabled = setTelegramEnabled.checked
    saveSettings()
    applyTelegramUi()
    if (!settings.telegramEnabled) hideTgFrame()
  })
}

ipcRenderer.on('telegram-unread', (e, n) => setTgUnread(n || 0))
ipcRenderer.on('telegram-state', (e, st) => {
  if (!st) return
  if (st.frame) tgFrameInfo = st.frame
  if (st.rect) positionTgFrame(st.rect)
  if (st.visible && !tgVisibleUI) showTgFrame()
  else if (!st.visible && tgVisibleUI) hideTgFrame({ silent: true })
})

applyTelegramUi()


setClearAll.addEventListener('click', async () => {
  if (!confirm('Clear all data (history, downloads, passwords, cookies)?')) return
  localStorage.clear()
  history = []; downloads = []; passwords = []
  try { await ipcRenderer.invoke('cookies-clear-all') } catch (_) {}
  renderHistory(); renderDownloads(); renderPasswords(); renderCookies()
  updateDlBadge()
})


// ------------------------------------------------------------
//  Theme
// ------------------------------------------------------------
function applyTheme (t) {
  document.body.setAttribute('data-theme', t)
  tabs.forEach(tab => {
    if (tab.webview && tab.webview.getURL && tab.webview.getURL().includes('home.html')) {
      try {
        tab.webview.executeJavaScript(
          `document.body && document.body.setAttribute('data-theme','${t}')`
        ).catch(() => {})
      } catch (_) {}
    }
  })
}
function parseTime (t) { const [h, m] = t.split(':').map(Number); return h * 60 + m }
function evaluateAutoTheme () {
  const lf = parseTime(settings.lightFrom || '07:00')
  const df = parseTime(settings.darkFrom  || '20:00')
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  let isLight
  if (lf < df) isLight = cur >= lf && cur < df
  else         isLight = cur >= lf || cur < df
  applyTheme(isLight ? 'light' : 'dark')
}
function refreshTheme () {
  const mode = settings.themeMode || 'dark'
  if (mode === 'auto') { evaluateAutoTheme(); scheduleRow.style.display = '' }
  else { applyTheme(mode); scheduleRow.style.display = 'none' }
}
setInterval(() => {
  if ((settings.themeMode || 'dark') === 'auto') evaluateAutoTheme()
}, 60000)

setTheme.value     = settings.themeMode || 'dark'
setLightFrom.value = settings.lightFrom || '07:00'
setDarkFrom.value  = settings.darkFrom  || '20:00'
setTheme.addEventListener('change', () => { settings.themeMode = setTheme.value; saveSettings(); refreshTheme() })
setLightFrom.addEventListener('change', () => { settings.lightFrom = setLightFrom.value; saveSettings(); refreshTheme() })
setDarkFrom.addEventListener('change', () => { settings.darkFrom = setDarkFrom.value; saveSettings(); refreshTheme() })
refreshTheme()


// ------------------------------------------------------------
//  Zoom
// ------------------------------------------------------------
function applyZoomToAll () {
  const f = (settings.zoom || 100) / 100
  tabs.forEach(t => { try { t.webview.setZoomFactor(f) } catch (e) {} })
  zoomValue.textContent = (settings.zoom || 100) + '%'
}
setZoom.value = settings.zoom || 100
zoomValue.textContent = (settings.zoom || 100) + '%'
setZoom.addEventListener('input', () => {
  settings.zoom = +setZoom.value; saveSettings(); applyZoomToAll()
})


// ------------------------------------------------------------
//  Topbar tint
// ------------------------------------------------------------
function applyTint (color) { tintEl.style.backgroundColor = color || 'transparent' }

const COLOR_SCRIPT = `
  (() => {
    function ok (c) {
      if (!c || c === 'transparent') return false;
      const m = c.match(/rgba?\\(([^)]+)\\)/);
      if (!m) return true;
      const p = m[1].split(',').map(s => parseFloat(s.trim()));
      if (p.length === 4 && p[3] === 0) return false;
      return true;
    }
    const metas = document.querySelectorAll('meta[name=\"theme-color\"]');
    for (const m of metas) { if (m.content && ok(m.content)) return m.content; }
    const cands = [
      document.documentElement, document.body,
      document.querySelector('header'),
      document.querySelector('nav'),
      document.querySelector('main'),
      document.querySelector('#app'),
      document.querySelector('#root')
    ].filter(Boolean);
    for (const el of cands) {
      try { const bg = getComputedStyle(el).backgroundColor; if (ok(bg)) return bg; } catch (e) {}
    }
    return null;
  })()
`
async function refreshTint (tab) {
  if (!tab || !tab.webview) return
  try {
    const color = await tab.webview.executeJavaScript(COLOR_SCRIPT)
    tab.tintColor = color
    if (tab.id === activeTabId) applyTint(color)
  } catch (e) {}
}


// ------------------------------------------------------------
//  URL helpers
// ------------------------------------------------------------

function formatUrl (input) {
  input = input.trim()
  if (!input) return settings.homepage ? formatUrl(settings.homepage) : HOME_URL
  if (/^(https?:|file:)/.test(input)) return input
  if (/^[^\s]+\.[^\s]+$/.test(input)) return 'https://' + input
  return 'https://www.google.com/search?q=' + encodeURIComponent(input)
}

function faviconFor (url) {
  try {
    return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=32`
  } catch { return '' }
}

function escapeHtml (s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}


// ------------------------------------------------------------
//  History
// ------------------------------------------------------------
let history = JSON.parse(localStorage.getItem('history') || '[]')
function saveHistoryLs () { localStorage.setItem('history', JSON.stringify(history.slice(0, 1000))) }

function addToHistory (url, title) {
  if (settings.saveHistory === false) return
  if (!url || url.startsWith('file://') || url === 'about:blank') return
  if (history.length > 0 && history[0].url === url) {
    history[0].ts = Date.now()
    if (title) history[0].title = title
  } else {
    history = history.filter(h => h.url !== url)
    history.unshift({ url, title: title || url, ts: Date.now() })
  }
  saveHistoryLs()
  pushRecentToHomes()
  if (historyPanel.classList.contains('show')) renderHistory()
}

function renderHistory () {
  const q = historySearchInput.value.trim().toLowerCase()
  const filtered = q
    ? history.filter(h => h.url.toLowerCase().includes(q) || h.title.toLowerCase().includes(q))
    : history
  historyList.innerHTML = ''
  if (filtered.length === 0) {
    historyList.innerHTML = '<div class=\"panel-empty\">No history</div>'
    return
  }
  filtered.slice(0, 200).forEach(h => {
    const item = document.createElement('div')
    item.className = 'panel-item'
    item.innerHTML = `
      <img src=\"${faviconFor(h.url)}\" onerror=\"this.style.opacity=0.2\">
      <div class=\"panel-item-info\">
        <div class=\"panel-item-title\">${escapeHtml(h.title)}</div>
        <div class=\"panel-item-sub\">${escapeHtml(h.url)}</div>
      </div>
    `
    item.addEventListener('click', () => {
      const t = tabs.find(t => t.id === activeTabId)
      if (t) t.webview.src = h.url
      hideAllPanels()
    })
    historyList.appendChild(item)
  })
}
historySearchInput.addEventListener('input', renderHistory)
historyClearBtn.addEventListener('click', () => {
  history = []; saveHistoryLs(); renderHistory(); pushRecentToHomes()
})

function pushRecentToHomes () {
  const recent = history.slice(0, 30).map(h => ({ url: h.url, title: h.title, ts: h.ts }))
  const payload = JSON.stringify(recent).replace(/</g, '\\u003c')
  tabs.forEach(tab => {
    if (!tab.webview || !tab.webview.getURL) return
    if (tab.webview.getURL().includes('home.html')) {
      try {
        tab.webview.executeJavaScript(`window.__setRecent && window.__setRecent(${payload})`).catch(() => {})
      } catch (_) {}
    }
  })
}

// ------------------------------------------------------------
//  MEDIA — міні-плеєр на homepage
// ------------------------------------------------------------
const __mediaByTab = new Map()  // id -> { hasMedia, playing, title, artist, artwork, host }
let   __activeMediaTabId = null

function handleMediaInfo (tabId, info) {
  if (!info || typeof info !== 'object') return
  // Збагачуємо інфою про вкладку (title, favicon)
  const tab = tabs.find(t => t.id === tabId)
  if (tab) {
    if (!info.title) info.title = tab.lastTitle || ''
    if (!info.host && tab.webview && tab.webview.getURL) {
      try { info.host = new URL(tab.webview.getURL()).hostname } catch (_) {}
    }
    // Якщо немає artwork — спробуємо favicon
    if (!info.artwork) {
      try {
        const favImg = tab.tabEl && tab.tabEl.querySelector('.tab-favicon')
        if (favImg && favImg.src && !favImg.classList.contains('hidden')) info.artwork = favImg.src
      } catch (_) {}
    }
  }
  if (!info.hasMedia) {
    __mediaByTab.delete(tabId)
  } else {
    __mediaByTab.set(tabId, info)
  }
  recomputeActiveMedia()
}

// Native fallback: коли Electron каже що звук грає, але preload не прислав
// medi-info (наприклад на сторінках без MediaSession). Викликати при змінах
// audioPlaying.
function syncNativeMediaState (tabId) {
  const tab = tabs.find(t => t.id === tabId)
  if (!tab) return
  if (tab.isHomepage) return
  const existing = __mediaByTab.get(tabId)
  if (tab.audioPlaying) {
    // Якщо preload вже надіслав детальніше — лишаємо
    if (existing && existing.title) {
      existing.playing = true
      existing.hasMedia = true
    } else {
      const info = existing || { hasMedia: true, playing: true }
      info.playing = true
      info.hasMedia = true
      info.title = (existing && existing.title) || tab.lastTitle || ''
      try { info.host = new URL(tab.webview.getURL()).hostname } catch (_) {}
      try {
        const favImg = tab.tabEl && tab.tabEl.querySelector('.tab-favicon')
        if (favImg && favImg.src && !favImg.classList.contains('hidden')) info.artwork = favImg.src
      } catch (_) {}
      __mediaByTab.set(tabId, info)
    }
  } else {
    // Звук припинився — позначимо як paused (не видаляємо одразу, щоб юзер міг знов натиснути play)
    if (existing) {
      existing.playing = false
    }
  }
  recomputeActiveMedia()
}

function recomputeActiveMedia () {
  // Пріоритет: грaюча > пауза; активна вкладка має пріоритет.
  let best = null
  let bestId = null
  for (const [tid, info] of __mediaByTab.entries()) {
    if (info.playing) {
      if (!best || tid === activeTabId) { best = info; bestId = tid; if (tid === activeTabId) break }
    }
  }
  if (!best) {
    for (const [tid, info] of __mediaByTab.entries()) {
      if (!best || tid === activeTabId) { best = info; bestId = tid; if (tid === activeTabId) break }
    }
  }
  // Sticky: якщо нічого не знайшли, але раніше була активна медіа-вкладка
  // і вона ще існує — лишаємо її в paused-стані, щоб Play знову працював.
  if (!best && __activeMediaTabId != null) {
    const stickyTab = tabs.find(t => t.id === __activeMediaTabId)
    if (stickyTab) {
      bestId = __activeMediaTabId
      best = __mediaByTab.get(bestId) || {
        hasMedia: true,
        playing: false,
        title: stickyTab.lastTitle || 'Media',
        artist: '',
        artwork: '',
        host: ''
      }
      try {
        if (!best.host && stickyTab.webview && stickyTab.webview.getURL) best.host = new URL(stickyTab.webview.getURL()).hostname
        const favImg = stickyTab.tabEl && stickyTab.tabEl.querySelector('.tab-favicon')
        if (!best.artwork && favImg && favImg.src && !favImg.classList.contains('hidden')) best.artwork = favImg.src
      } catch (_) {}
    }
  }
  __activeMediaTabId = bestId
  broadcastMediaToHome(best ? Object.assign({}, best, { tabId: bestId }) : null)
  try { updateIslandMedia(best) } catch (_) {}
}

function broadcastMediaToHome (payload) {
  const json = JSON.stringify(payload)
  for (const t of tabs) {
    try {
      if (t.webview && t.webview.getURL && t.webview.getURL().includes('home.html')) {
        t.webview.executeJavaScript('window.__setMedia && window.__setMedia(' + json + ')').catch(() => {})
      }
    } catch (_) {}
  }
}

function sendMediaCommand (cmd) {
  // Важливо: play/pause не можна слати у всі вкладки — це дає подвійні toggles.
  // Обираємо рівно одну найкращу медіа-вкладку.
  const byId = (id) => tabs.find(t => t && t.id === id && t.webview)
  let target = byId(__activeMediaTabId)

  if (!target) target = tabs.find(t => t && t.webview && t.id === activeTabId && (__mediaByTab.has(t.id) || t.audioPlaying))
  if (!target) target = tabs.find(t => t && t.webview && ((__mediaByTab.get(t.id) && __mediaByTab.get(t.id).playing) || t.audioPlaying))
  if (!target) target = tabs.find(t => t && t.webview && __mediaByTab.has(t.id))
  if (!target) target = byId(activeTabId)
  if (!target || !target.webview) return

  try { target.webview.send('media-cmd', cmd) } catch (_) {}

  // Миттєво тримаємо локальний стан у синхроні; реальний стан прийде з preload.
  const info = __mediaByTab.get(target.id)
  if (info && (cmd === 'play' || cmd === 'pause')) {
    info.playing = cmd === 'play'
    __activeMediaTabId = target.id
    try { recomputeActiveMedia() } catch (_) {}
  }
  setTimeout(() => { try { recomputeActiveMedia() } catch (_) {} }, 450)
}

function activateMediaSourceTab () {
  if (__activeMediaTabId == null) return
  activateTab(__activeMediaTabId)
}

function handleHomeMessage (msg) {
  if (msg.type === 'navigate') {
    const t = tabs.find(t => t.id === activeTabId)
    if (t) t.webview.src = msg.url
  }
  else if (msg.type === 'media-cmd') sendMediaCommand(msg.cmd)
  else if (msg.type === 'media-open') activateMediaSourceTab()
}





// ------------------------------------------------------------
//  DYNAMIC ISLAND — drag-handle expands to show media + TG peek
// ------------------------------------------------------------
const dragWrap   = $('drag-wrap')
const island     = $('island')
const ilMedia    = $('island-media')
const ilTg       = $('island-tg')
const ilEq       = $('il-eq')
const ilFav      = $('il-fav')
const ilFavImg   = $('il-fav-img')
const ilPP       = $('il-playpause')
const ilPPIcon   = $('il-playpause-icon')
const ilPrev     = $('il-prev')
const ilNext     = $('il-next')
const ilTgFrom   = $('il-tg-from')
const ilTgText   = $('il-tg-text')
const ilTgCount  = $('il-tg-count')

let __ilMediaActive   = false   // плеєр зараз показується?
let __ilMediaPlaying  = false   // музика зараз грає?
let __ilTgActive      = false
let __ilTgTimer       = null
let __ilIdleTimer     = null    // таймер автоприховання плеєра при паузі/без звуку

function __ilApplyExpanded () {
  if (!dragWrap || !island) return
  const expanded = __ilMediaActive || __ilTgActive
  dragWrap.classList.toggle('expanded', expanded)
  dragWrap.classList.toggle('tg-only', __ilTgActive && !__ilMediaActive)
  dragWrap.classList.toggle('media-only', __ilMediaActive && !__ilTgActive)
  island.hidden = !expanded
  // TG-режим має пріоритет показу (peek), media лишається на фоні
  if (__ilTgActive) {
    ilTg.hidden = false
    ilMedia.hidden = true
  } else if (__ilMediaActive) {
    ilTg.hidden = true
    ilMedia.hidden = false
  } else {
    ilTg.hidden = true
    ilMedia.hidden = true
  }
}

function __ilScheduleIdleHide () {
  if (__ilIdleTimer) { clearTimeout(__ilIdleTimer); __ilIdleTimer = null }
  // Якщо нічого не грає — через 5с ховаємо плеєр повністю
  __ilIdleTimer = setTimeout(() => {
    __ilIdleTimer = null
    if (!__ilMediaPlaying) {
      __ilMediaActive = false
      __ilApplyExpanded()
    }
  }, 5000)
}
function __ilCancelIdleHide () {
  if (__ilIdleTimer) { clearTimeout(__ilIdleTimer); __ilIdleTimer = null }
}

const __IL_PLAY_PATH = '<path d="M8 5.25v13.5a.7.7 0 0 0 1.07.59l10.1-6.75a.7.7 0 0 0 0-1.18L9.07 4.66A.7.7 0 0 0 8 5.25z"/>'
const __IL_PAUSE_PATH = '<rect x="6.75" y="4.5" width="4.1" height="15" rx="1.35"/><rect x="13.15" y="4.5" width="4.1" height="15" rx="1.35"/>'
function __ilSetPlayingVisual (playing) {
  if (ilEq) ilEq.classList.toggle('playing', playing)
  if (ilPP) {
    ilPP.classList.toggle('playing', playing)
    ilPP.dataset.state = playing ? 'playing' : 'paused'
    ilPP.title = playing ? 'Pause' : 'Play'
    ilPP.setAttribute('aria-label', playing ? 'Pause' : 'Play')
  }
  if (ilPPIcon) ilPPIcon.innerHTML = playing ? __IL_PAUSE_PATH : __IL_PLAY_PATH
}

// Кеш домінантних кольорів favicon-ів за src
const __ilColorCache = new Map() // src -> {accent, accent2}
let   __ilCurrentFavSrc = ''

function __ilExtractAccent (src) {
  if (!src) return Promise.resolve(null)
  if (__ilColorCache.has(src)) return Promise.resolve(__ilColorCache.get(src))
  return new Promise((resolve) => {
    try {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
      img.onload = () => {
        try {
          const w = 16, h = 16
          const c = document.createElement('canvas')
          c.width = w; c.height = h
          const ctx = c.getContext('2d')
          ctx.drawImage(img, 0, 0, w, h)
          const data = ctx.getImageData(0, 0, w, h).data
          // bin кольорів за відтінком, ігноруємо прозорі/майже-сірі/занадто темні-світлі
          const bins = new Map()
          let fr = 0, fg = 0, fb = 0, fc = 0
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3]
            if (a < 180) continue
            const max = Math.max(r,g,b), min = Math.min(r,g,b)
            const sat = max === 0 ? 0 : (max - min) / max
            const lum = (r*0.299 + g*0.587 + b*0.114)
            // fallback середнє
            fr += r; fg += g; fb += b; fc++
            if (sat < 0.25) continue           // надто сіре
            if (lum < 30 || lum > 235) continue // надто темне/світле
            const key = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5)
            const e = bins.get(key) || { r:0, g:0, b:0, n:0 }
            e.r += r; e.g += g; e.b += b; e.n++
            bins.set(key, e)
          }
          let best = null
          for (const v of bins.values()) {
            if (!best || v.n > best.n) best = v
          }
          let r, g, b
          if (best && best.n > 2) {
            r = Math.round(best.r / best.n)
            g = Math.round(best.g / best.n)
            b = Math.round(best.b / best.n)
          } else if (fc > 0) {
            r = Math.round(fr / fc); g = Math.round(fg / fc); b = Math.round(fb / fc)
          } else {
            return resolve(null)
          }
          // трохи насичуємо/освітлюємо для кращого свічення
          const boost = (v) => Math.min(255, Math.round(v * 1.05 + 8))
          const r1 = boost(r), g1 = boost(g), b1 = boost(b)
          const r2 = Math.max(0, Math.round(r * 0.65))
          const g2 = Math.max(0, Math.round(g * 0.65))
          const b2 = Math.max(0, Math.round(b * 0.65))
          const out = {
            accent:  `rgb(${r1}, ${g1}, ${b1})`,
            accent2: `rgb(${r2}, ${g2}, ${b2})`
          }
          __ilColorCache.set(src, out)
          resolve(out)
        } catch (_) { resolve(null) }
      }
      img.onerror = () => resolve(null)
      img.src = src
    } catch (_) { resolve(null) }
  })
}

function __ilApplyFavAndColor (info) {
  const src = (info && info.artwork) ? info.artwork : ''
  if (ilFavImg) {
    if (src) {
      if (ilFavImg.src !== src) ilFavImg.src = src
      ilFavImg.style.display = ''
      if (ilFav) ilFav.classList.remove('empty')
    } else {
      ilFavImg.removeAttribute('src')
      if (ilFav) ilFav.classList.add('empty')
    }
  }
  if (src && src !== __ilCurrentFavSrc) {
    __ilCurrentFavSrc = src
    __ilExtractAccent(src).then((c) => {
      if (!c || !ilEq) return
      // застосовуємо лише якщо це все ще актуальне джерело
      if (__ilCurrentFavSrc !== src) return
      ilEq.style.setProperty('--il-accent', c.accent)
      ilEq.style.setProperty('--il-accent2', c.accent2)
      ilEq.style.setProperty('--il-accent-2', c.accent2)
    })
  } else if (!src) {
    __ilCurrentFavSrc = ''
    if (ilEq) {
      ilEq.style.removeProperty('--il-accent')
      ilEq.style.removeProperty('--il-accent-2')
      ilEq.style.removeProperty('--il-accent2')
    }
  }
}

function updateIslandMedia (info) {
  if (!island) return
  const playing = !!(info && info.hasMedia && info.playing)
  __ilMediaPlaying = playing

  if (info && info.hasMedia) {
    // показуємо плеєр
    __ilMediaActive = true
    __ilSetPlayingVisual(playing)
    __ilApplyFavAndColor(info)
    if (playing) {
      __ilCancelIdleHide()
    } else {
      __ilScheduleIdleHide()
    }
  } else {
    // взагалі немає медіа — теж даємо 5с і ховаємо
    __ilSetPlayingVisual(false)
    if (__ilMediaActive) __ilScheduleIdleHide()
  }
  __ilApplyExpanded()
}

// Кнопки плеєра. -webkit-app-region: no-drag на самих кнопках вже відрізає
// OS-level drag hit-testing, тому достатньо звичайного click-хендлера.
// Використовуємо pointerdown для миттєвого фідбеку + click як fallback.
function __ilOnControl (cmd) {
  return (e) => {
    e.preventDefault()
    e.stopPropagation()
    sendMediaCommand(cmd)
  }
}
function __ilOnPlayPause (e) {
  e.preventDefault()
  e.stopPropagation()
  const shouldPlay = !__ilMediaPlaying
  sendMediaCommand(shouldPlay ? 'play' : 'pause')
  __ilMediaPlaying = shouldPlay
  __ilSetPlayingVisual(shouldPlay)
  if (shouldPlay) __ilCancelIdleHide()
  else __ilScheduleIdleHide()
}
function __ilWireButton (btn, handler) {
  if (!btn) return
  let fired = false
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    fired = true
    handler(e)
    // скидаємо прапорець через мить, щоб click як fallback не спрацював вдруге
    setTimeout(() => { fired = false }, 350)
  })
  btn.addEventListener('click', (e) => {
    if (fired) { e.preventDefault(); e.stopPropagation(); return }
    handler(e)
  })
}
__ilWireButton(ilPP, __ilOnPlayPause)
__ilWireButton(ilNext, __ilOnControl('next'))
__ilWireButton(ilPrev, __ilOnControl('prev'))

// --- Telegram peek ---
function showTgPeek ({ from, text, count }) {
  if (!island) return
  if (settings && settings.telegramEnabled === false) return
  __ilTgActive = true
  if (ilTgFrom)  ilTgFrom.textContent  = from || 'Telegram'
  if (ilTgText)  ilTgText.textContent  = text || 'New message'
  if (ilTgCount) {
    ilTgCount.textContent = (count && count > 0) ? (count > 99 ? '99+' : String(count)) : '1'
    ilTgCount.style.display = count && count > 1 ? 'inline-flex' : 'inline-flex'
  }
  __ilApplyExpanded()
  if (dragWrap) {
    dragWrap.classList.remove('tg-flash')
    void dragWrap.offsetWidth
    dragWrap.classList.add('tg-flash')
  }
  if (__ilTgTimer) clearTimeout(__ilTgTimer)
  __ilTgTimer = setTimeout(hideTgPeek, 4500)
}
function hideTgPeek () {
  __ilTgActive = false
  if (__ilTgTimer) { clearTimeout(__ilTgTimer); __ilTgTimer = null }
  __ilApplyExpanded()
}

if (ilTg) {
  ilTg.addEventListener('click', (e) => {
    e.stopPropagation()
    hideTgPeek()
    // Відкриваємо телеграм-фрейм (як натискання на tg-btn)
    try { if (typeof tgBtn !== 'undefined' && tgBtn) tgBtn.click() } catch (_) {}
  })
}

// IPC: новий push з main про прибуття TG-повідомлення
ipcRenderer.on('telegram-message', (_e, payload) => {
  try { showTgPeek(payload || {}) } catch (_) {}
})


// ------------------------------------------------------------
//  Downloads
// ------------------------------------------------------------
let downloads = []

function updateDlBadge () {
  const active = downloads.filter(d => d.state === 'progressing').length
  if (active > 0) {
    dlBadge.textContent = active; dlBadge.classList.add('show')
    ddDlCount.textContent = active; ddDlCount.classList.add('show')
  } else {
    dlBadge.classList.remove('show'); ddDlCount.classList.remove('show')
  }
}

function renderDownloads () {
  if (downloads.length === 0) {
    downloadsList.innerHTML = '<div class=\"panel-empty\">No downloads yet</div>'
    return
  }
  downloadsList.innerHTML = ''
  downloads.forEach(d => {
    const pct = d.total > 0 ? Math.min(100, (d.received / d.total) * 100) : 0
    let stateText = '', stateCls = ''
    if (d.state === 'completed') {
      stateText = 'Completed · click to open'; stateCls = 'done'
    } else if (d.state === 'cancelled' || d.state === 'interrupted') {
      stateText = 'Failed'; stateCls = 'failed'
    } else if (d.state === 'progressing') {
      const mb = b => (b / 1048576).toFixed(1)
      stateText = d.paused
        ? 'Paused'
        : (d.total > 0 ? `${mb(d.received)} / ${mb(d.total)} MB` : `${mb(d.received)} MB`)
    }

    const showActions = d.state === 'progressing'
    const item = document.createElement('div')
    item.className = 'panel-item dl-item'
    item.innerHTML = `
      <div class=\"panel-item-info\">
        <div class=\"panel-item-title\">${escapeHtml(d.filename)}</div>
        <div class=\"dl-progress\"><div class=\"dl-progress-fill\" style=\"width:${pct}%\"></div></div>
        <div class=\"dl-state ${stateCls}\">${stateText}</div>
      </div>
      ${showActions ? `
        <div class=\"dl-actions\">
          ${d.paused
            ? `<button class=\"dl-resume\" data-id=\"${d.id}\" title=\"Resume\">▶</button>`
            : `<button class=\"dl-pause\"  data-id=\"${d.id}\" title=\"Pause\">⏸</button>`}
          <button class=\"dl-cancel\" data-id=\"${d.id}\" title=\"Cancel\">✕</button>
        </div>` : ''}
    `
    if (d.state === 'completed') {
      item.style.cursor = 'pointer'
      item.addEventListener('click', e => {
        if (!e.target.closest('.dl-actions')) shell.openPath(d.savePath)
      })
    }
    downloadsList.appendChild(item)
  })
}

ipcRenderer.on('download-started', (e, d) => {
  downloads.unshift({
    id: d.id, filename: d.filename, total: d.totalBytes,
    received: 0, state: 'progressing', savePath: d.savePath, paused: false
  })
  updateDlBadge(); renderDownloads()
  flyFileToMenu()
})

ipcRenderer.on('download-progress', (e, d) => {
  const dl = downloads.find(x => x.id === d.id)
  if (!dl) return
  dl.received = d.received
  dl.total    = d.total || dl.total
  dl.paused   = !!d.paused
  if (d.state === 'interrupted' && !d.paused) dl.state = 'interrupted'
  if (downloadsPanel.classList.contains('show')) renderDownloads()
})

ipcRenderer.on('download-done', (e, d) => {
  const dl = downloads.find(x => x.id === d.id)
  if (!dl) return
  dl.state = d.state
  dl.savePath = d.path || dl.savePath
  updateDlBadge()
  if (downloadsPanel.classList.contains('show')) renderDownloads()
})

// делегування кліків по pause/resume/cancel
downloadsList.addEventListener('click', e => {
  const pause  = e.target.closest('.dl-pause')
  const resume = e.target.closest('.dl-resume')
  const cancel = e.target.closest('.dl-cancel')
  if (pause)  { e.stopPropagation(); ipcRenderer.send('download-pause',  pause.dataset.id) }
  if (resume) { e.stopPropagation(); ipcRenderer.send('download-resume', resume.dataset.id) }
  if (cancel) { e.stopPropagation(); ipcRenderer.send('download-cancel', cancel.dataset.id) }
})

downloadsClearBtn.addEventListener('click', () => {
  downloads = downloads.filter(d => d.state === 'progressing')
  renderDownloads(); updateDlBadge()
})

// Open downloads folder buttons
const dlOpenFolderBtn = $('downloads-open-folder')
if (dlOpenFolderBtn) {
  dlOpenFolderBtn.addEventListener('click', () => {
    ipcRenderer.invoke('open-downloads-folder').catch(() => {})
  })
}
const setOpenDlBtn = $('set-open-dl')
const setDlPathInput = $('set-dl-path')
if (setOpenDlBtn) {
  setOpenDlBtn.addEventListener('click', () => {
    ipcRenderer.invoke('open-downloads-folder').catch(() => {})
  })
}
if (setDlPathInput) {
  ipcRenderer.invoke('downloads-path').then(p => { setDlPathInput.value = p || '' }).catch(() => {})
}

function flyFileToMenu () {
  const target = menuBtn.getBoundingClientRect()
  const fly = document.createElement('div')
  fly.className = 'fly-file'
  fly.textContent = '⤓'
  const startX = window.innerWidth / 2
  const startY = window.innerHeight - 80
  fly.style.left = startX + 'px'
  fly.style.top  = startY + 'px'
  document.body.appendChild(fly)
  const dx = (target.left + target.width / 2) - startX
  const dy = (target.top  + target.height / 2) - startY
  fly.style.setProperty('--dx', dx + 'px')
  fly.style.setProperty('--dy', dy + 'px')
  requestAnimationFrame(() => fly.classList.add('go'))
  setTimeout(() => {
    menuBtn.classList.add('pulse')
    setTimeout(() => menuBtn.classList.remove('pulse'), 500)
    fly.remove()
  }, 850)
}


// ------------------------------------------------------------
//  Passwords
// ------------------------------------------------------------
let passwords = JSON.parse(localStorage.getItem('passwords') || '[]')
function savePasswordsLs () { localStorage.setItem('passwords', JSON.stringify(passwords)) }

function saveCredential (cred) {
  if (!cred.host || !cred.password) return
  passwords = passwords.filter(p => !(p.host === cred.host && p.username === cred.username))
  passwords.unshift(cred)
  savePasswordsLs()
  if (passwordsPanel.classList.contains('show')) renderPasswords()
}

function renderPasswords () {
  if (passwords.length === 0) {
    passwordsList.innerHTML = '<div class=\"panel-empty\">No saved passwords yet</div>'
    return
  }
  passwordsList.innerHTML = ''
  passwords.forEach((p, i) => {
    const item = document.createElement('div')
    item.className = 'panel-item'
    item.innerHTML = `
      <img src=\"${faviconFor('https://' + p.host)}\" onerror=\"this.style.opacity=0.2\">
      <div class=\"panel-item-info\">
        <div class=\"panel-item-title\">${escapeHtml(p.host)}</div>
        <div class=\"panel-item-sub\">${escapeHtml(p.username || '(no username)')}</div>
        <div class=\"panel-item-sub\" style=\"font-family:monospace; margin-top:4px\">
          <span class=\"pwd-mask\" data-i=\"${i}\">••••••••</span>
          <button class=\"panel-clear pwd-toggle\" data-i=\"${i}\"
                  style=\"margin-left:6px; padding:0 8px; height:18px; font-size:9px\">show</button>
          <button class=\"panel-clear pwd-del\" data-i=\"${i}\"
                  style=\"margin-left:4px; padding:0 8px; height:18px; font-size:9px\">×</button>
        </div>
      </div>
    `
    passwordsList.appendChild(item)
  })
}

passwordsList.addEventListener('click', e => {
  const t = e.target
  if (t.classList.contains('pwd-toggle')) {
    const i = +t.dataset.i
    const span = passwordsList.querySelector(`.pwd-mask[data-i=\"${i}\"]`)
    if (span.textContent === '••••••••') {
      span.textContent = passwords[i].password; t.textContent = 'hide'
    } else {
      span.textContent = '••••••••'; t.textContent = 'show'
    }
  }
  if (t.classList.contains('pwd-del')) {
    passwords.splice(+t.dataset.i, 1); savePasswordsLs(); renderPasswords()
  }
})

passwordsClearBtn.addEventListener('click', () => {
  if (!confirm('Delete all saved passwords?')) return
  passwords = []; savePasswordsLs(); renderPasswords()
})


// ------------------------------------------------------------
//  Cookies
// ------------------------------------------------------------
let cookiesCache = []
async function loadCookies () {
  try { cookiesCache = await ipcRenderer.invoke('cookies-list') }
  catch (e) { cookiesCache = [] }
  renderCookies()
}
function renderCookies () {
  const q = (cookiesSearchInput.value || '').trim().toLowerCase()
  const filtered = q
    ? cookiesCache.filter(c => c.domain.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    : cookiesCache
  if (filtered.length === 0) {
    cookiesList.innerHTML = '<div class=\"panel-empty\">No cookies yet</div>'
    return
  }
  const byDomain = {}
  filtered.forEach(c => {
    const d = c.domain.replace(/^\./, '')
    if (!byDomain[d]) byDomain[d] = []
    byDomain[d].push(c)
  })
  cookiesList.innerHTML = ''
  Object.keys(byDomain).sort().forEach(domain => {
    const group = byDomain[domain]
    const item = document.createElement('div')
    item.className = 'panel-item'
    item.innerHTML = `
      <img src=\"${faviconFor('https://' + domain)}\" onerror=\"this.style.opacity=0.2\">
      <div class=\"panel-item-info\">
        <div class=\"panel-item-title\">${escapeHtml(domain)}</div>
        <div class=\"panel-item-sub\">${group.length} cookie${group.length > 1 ? 's' : ''}</div>
      </div>
      <button class=\"panel-clear ck-del\" data-domain=\"${escapeHtml(domain)}\"
              style=\"padding:0 8px; height:22px; font-size:10px\">×</button>
    `
    cookiesList.appendChild(item)
  })
}
cookiesSearchInput.addEventListener('input', renderCookies)
cookiesList.addEventListener('click', async e => {
  const btn = e.target.closest('.ck-del')
  if (!btn) return
  const domain = btn.dataset.domain
  const toRemove = cookiesCache.filter(c => c.domain.replace(/^\./, '') === domain)
  for (const c of toRemove) {
    const url = `${c.secure ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}${c.path}`
    try { await ipcRenderer.invoke('cookies-remove', { url, name: c.name }) } catch (_) {}
  }
  loadCookies()
})
cookiesClearBtn.addEventListener('click', async () => {
  if (!confirm('Delete all cookies?')) return
  try { await ipcRenderer.invoke('cookies-clear-all') } catch (_) {}
  loadCookies()
})


// ------------------------------------------------------------
//  Panels & dropdown
// ------------------------------------------------------------
function hideAllPanels () {
  historyPanel.classList.remove('show')
  downloadsPanel.classList.remove('show')
  settingsPanel.classList.remove('show')
  passwordsPanel.classList.remove('show')
  cookiesPanel.classList.remove('show')
  dropdown.classList.remove('show')
  overlay.classList.remove('show')
}
function showPanel (panel) {
  // Майстер-пароль для passwords-panel
  if (panel === passwordsPanel && !__passwordsUnlocked && hasMasterPassword()) {
    promptUnlockPasswords(() => {
      __passwordsUnlocked = true
      hideAllPanels()
      overlay.classList.add('show')
      overlay.classList.remove('overlay-plain')
      passwordsPanel.classList.add('show')
    })
    return
  }
  hideAllPanels()
  overlay.classList.add('show')
  // прозорий overlay тільки для випадаючого меню settings
  overlay.classList.remove('overlay-plain')
  panel.classList.add('show')
}
menuBtn.addEventListener('click', e => {
  e.stopPropagation()
  if (dropdown.classList.contains('show')) {
    dropdown.classList.remove('show'); overlay.classList.remove('show')
  } else {
    hideAllPanels(); overlay.classList.add('show'); overlay.classList.add('overlay-plain'); dropdown.classList.add('show')
  }
})
dropdown.addEventListener('click', e => {
  const item = e.target.closest('.dropdown-item')
  if (!item) return
  const action = item.dataset.action
  if      (action === 'downloads') { renderDownloads(); showPanel(downloadsPanel) }
  else if (action === 'history')   { renderHistory();   showPanel(historyPanel) }
  else if (action === 'passwords') { renderPasswords(); showPanel(passwordsPanel) }
  else if (action === 'cookies')   { showPanel(cookiesPanel); loadCookies() }
  else if (action === 'settings')  {
    hideAllPanels(); overlay.classList.add('show'); overlay.classList.add('overlay-plain'); settingsPanel.classList.add('show')
  }
})
overlay.addEventListener('click', () => {
  hideAllPanels(); tabCtxMenu.classList.remove('show')
})

// Кнопка-хрестик у заголовку модальних панелей
document.querySelectorAll('.panel .panel-close').forEach(btn => {
  btn.addEventListener('click', e => {
    e.stopPropagation()
    hideAllPanels()
  })
})

// Глобальні гарячі клавіші: Ctrl+H — історія, Ctrl+J — завантаження, Ctrl+P — паролі, Esc — закрити
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (historyPanel.classList.contains('show') ||
        downloadsPanel.classList.contains('show') ||
        passwordsPanel.classList.contains('show') ||
        cookiesPanel.classList.contains('show') ||
        settingsPanel.classList.contains('show') ||
        dropdown.classList.contains('show')) {
      hideAllPanels()
    }
    return
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  // Використовуємо e.code + fallback по e.key, щоб шорткати працювали на укр/англ розкладці
  const code = e.code
  const key = String(e.key || '').toLowerCase()
  // Ctrl+Shift+T — reopen last closed tab
  if (e.shiftKey) {
    if (code === 'KeyT' || key === 't' || key === 'е') { e.preventDefault(); reopenLastClosedTab() }
    return
  }
  if (code === 'KeyH' || key === 'h' || key === 'р')      { e.preventDefault(); renderHistory();   showPanel(historyPanel) }
  else if (code === 'KeyJ' || key === 'j' || key === 'о') { e.preventDefault(); renderDownloads(); showPanel(downloadsPanel) }
  else if (code === 'KeyP' || key === 'p' || key === 'з') { e.preventDefault(); renderPasswords(); showPanel(passwordsPanel) }
})

// Шорткати, що прилітають з main (працюють навіть коли фокус у webview / будь-яка розкладка)
ipcRenderer.on('global-shortcut', (_e, action) => {
  if      (action === 'history')    { renderHistory();   showPanel(historyPanel) }
  else if (action === 'downloads')  { renderDownloads(); showPanel(downloadsPanel) }
  else if (action === 'passwords')  { renderPasswords(); showPanel(passwordsPanel) }
  else if (action === 'reopen-tab') { reopenLastClosedTab() }
  else if (action === 'pip-toggle') { triggerPiPInActiveTab() }
})

// Mouse X1/X2 — back/forward для активного webview
ipcRenderer.on('mouse-nav', (_e, dir) => {
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) return
  try {
    if (dir === 'back'    && t.webview.canGoBack    && t.webview.canGoBack())    t.webview.goBack()
    if (dir === 'forward' && t.webview.canGoForward && t.webview.canGoForward()) t.webview.goForward()
  } catch (_) {}
})

// Запускає Picture-in-Picture найбільшого видимого <video> в активній вкладці.
// Працює навіть на YouTube/Vimeo, бо знімає disablePictureInPicture.
function triggerPiPInActiveTab () {
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) return
  const code = `(async () => {
    try {
      function collectVideos (root, out) {
        if (!root) return
        try { root.querySelectorAll && root.querySelectorAll('video').forEach(v => out.push(v)) } catch(_){}
        try {
          const all = root.querySelectorAll ? root.querySelectorAll('*') : []
          for (const el of all) if (el.shadowRoot) collectVideos(el.shadowRoot, out)
        } catch(_){}
      }
      const list = []
      collectVideos(document, list)
      if (!list.length) return 'no-video'
      // вибрати найбільше playing-відео, інакше найбільше
      const score = v => {
        const r = v.getBoundingClientRect()
        return (r.width*r.height) * (v.paused ? 0.4 : 1)
      }
      list.sort((a,b) => score(b) - score(a))
      const v = list[0]
      try { v.disablePictureInPicture = false } catch(_){}
      try { v.removeAttribute('disablepictureinpicture') } catch(_){}
      if (document.pictureInPictureElement === v) { await document.exitPictureInPicture(); return 'exit' }
      await v.requestPictureInPicture()
      return 'enter'
    } catch (e) { return 'err: ' + (e && e.message || e) }
  })()`
  try { t.webview.executeJavaScript(code).catch(() => {}) } catch (_) {}
}

// Закриття будь-яких спливаючих меню при кліку на вільне місце —
// включно з кліками всередині webview (ретранслюються з preload через ipc)
function closeAllPopups () {
  hideAllPanels()
  tabCtxMenu.classList.remove('show')
  tabsBarCtxMenu.classList.remove('show')
  try { document.getElementById('folders-bar-ctx-menu')?.classList.remove('show') } catch (_) {}
  try { document.getElementById('tab-overflow-menu')?.classList.remove('show') } catch (_) {}
  // Закриваємо також попап відкритої папки вкладок
  if (typeof openFolderId !== 'undefined' && openFolderId) {
    try { closeFolderPopover() } catch (_) {}
  }
}
ipcRenderer.on('webview-click', () => { closeAllPopups() })
document.addEventListener('click', e => {
  // Контекстне меню окремої вкладки — закрити, якщо клік не по самому меню чи вкладці
  if (!e.target.closest('.ctx-menu') && !e.target.closest('.tab')) {
    tabCtxMenu.classList.remove('show')
  }
  // Контекстне меню панелі вкладок — закрити, якщо клік не по ньому
  if (!e.target.closest('#tabs-bar-ctx-menu')) {
    tabsBarCtxMenu.classList.remove('show')
  }
  // Закриваємо панелі/dropdown якщо клік не по них і не по тригерах
  const insidePanel    = e.target.closest('.panel')
  const insideDropdown = e.target.closest('.dropdown')
  const onMenuBtn      = e.target.closest('#menu-btn')
  const onPanelOpener  = e.target.closest('[data-action]')
  if (!insidePanel && !insideDropdown && !onMenuBtn && !onPanelOpener) {
    hideAllPanels()
  }
})


// ------------------------------------------------------------
//  Tab context menu
// ------------------------------------------------------------
function showTabCtxMenu (x, y, id) {
  ctxMenuTabId = id
  const tab = tabs.find(t => t.id === id)
  tabCtxMenu.querySelector('[data-action=\"pin\"]')  .classList.toggle('hidden',  !!(tab && tab.pinned))
  tabCtxMenu.querySelector('[data-action=\"unpin\"]').classList.toggle('hidden', !(tab && tab.pinned))
  tabCtxMenu.style.left = x + 'px'
  tabCtxMenu.style.top  = y + 'px'
  tabCtxMenu.classList.add('show')
}
tabCtxMenu.addEventListener('click', e => {
  const item = e.target.closest('.ctx-item')
  if (!item || ctxMenuTabId === null) return
  const action = item.dataset.action
  const id = ctxMenuTabId
  if      (action === 'pin')       pinTab(id)
  else if (action === 'unpin')     unpinTab(id)
  else if (action === 'reload')    { const t = tabs.find(t => t.id === id); if (t) t.webview.reload() }
  else if (action === 'duplicate') { const t = tabs.find(t => t.id === id); if (t) createTab(t.webview.getURL()) }
  else if (action === 'close')     closeTab(id)
  tabCtxMenu.classList.remove('show')
})


// ------------------------------------------------------------
//  Tabs bar context menu (right-click on empty area of tab strip)
// ------------------------------------------------------------
function showTabsBarCtxMenu (x, y) {
  tabCtxMenu.classList.remove('show')
  tabsBarReopenItem.classList.toggle('ctx-disabled', closedTabsStack.length === 0)
  tabsBarCtxMenu.style.left = x + 'px'
  tabsBarCtxMenu.style.top  = y + 'px'
  tabsBarCtxMenu.classList.add('show')
}
tabsBar.addEventListener('contextmenu', e => {
  // Only when right-clicking the empty area, not a tab or the new-tab button
  if (e.target.closest('.tab') || e.target.closest('#new-tab')) return
  e.preventDefault(); e.stopPropagation()
  showTabsBarCtxMenu(e.clientX, e.clientY)
})
tabsBarCtxMenu.addEventListener('click', e => {
  const item = e.target.closest('.ctx-item')
  if (!item || item.classList.contains('ctx-disabled')) return
  if (item.dataset.action === 'reopen') reopenLastClosedTab()
  else if (item.dataset.action === 'new-folder') createEmptyFolder()
  tabsBarCtxMenu.classList.remove('show')
})

function reopenLastClosedTab () {
  const last = closedTabsStack.pop()
  if (!last) return
  createTab(last.url || HOME_URL)
  const created = tabs[tabs.length - 1]
  if (created) activateTab(created.id)
}


// ------------------------------------------------------------
//  Pin / unpin
// ------------------------------------------------------------
function reorderDom () {
  tabs.forEach(t => tabsBar.insertBefore(t.tabEl, newTabBtn))
}
function pinTab (id) {
  const tab = tabs.find(t => t.id === id)
  if (!tab || tab.pinned) return
  tab.pinned = true; tab.tabEl.classList.add('pinned')
  const idx = tabs.findIndex(t => t.id === id)
  tabs.splice(idx, 1); tabs.splice(tabs.filter(t => t.pinned).length, 0, tab)
  reorderDom()
  saveTabs()
}
function unpinTab (id) {
  const tab = tabs.find(t => t.id === id)
  if (!tab || !tab.pinned) return
  tab.pinned = false; tab.tabEl.classList.remove('pinned')
  const idx = tabs.findIndex(t => t.id === id)
  tabs.splice(idx, 1); tabs.splice(tabs.filter(t => t.pinned).length, 0, tab)
  reorderDom()
  saveTabs()
}


// ------------------------------------------------------------
//  Drag-and-drop tabs
// ------------------------------------------------------------
function attachDragHandlers (el, id) {
  el.draggable = true
  el.addEventListener('dragstart', e => {
    const _t = tabs.find(t => t.id === id)
    if (_t && _t.pinned) { e.preventDefault(); try { e.stopPropagation() } catch (_) {} ; return }
    dragSrcId = id; el.classList.add('dragging')
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/plain', String(id)) } catch (_) {}
    // Підсвічуємо панель папок як можливу drop-зону
    if (foldersBar) foldersBar.classList.add('drag-hint')
  })
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging')
    document.querySelectorAll('.tab.drag-over-left, .tab.drag-over-right')
      .forEach(x => x.classList.remove('drag-over-left', 'drag-over-right'))
    dragSrcId = null
    if (foldersBar) foldersBar.classList.remove('drag-hint', 'drop-target-bar')
  })
  el.addEventListener('dragover', e => {
    // Drag з папки на конкретну вкладку — повертаємо на панель біля неї
    if (dragSrcFolderTabId !== null) {
      e.preventDefault(); e.dataTransfer.dropEffect = 'move'
      const r = el.getBoundingClientRect()
      const isLeft = (e.clientX - r.left) < r.width / 2
      el.classList.toggle('drag-over-left', isLeft)
      el.classList.toggle('drag-over-right', !isLeft)
      return
    }
    if (dragSrcId === null || dragSrcId === id) return
    const src = tabs.find(t => t.id === dragSrcId)
    const dst = tabs.find(t => t.id === id)
    if (!src || !dst || src.pinned !== dst.pinned) return
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'
    const r = el.getBoundingClientRect()
    const isLeft = (e.clientX - r.left) < r.width / 2
    el.classList.toggle('drag-over-left', isLeft)
    el.classList.toggle('drag-over-right', !isLeft)
  })
  el.addEventListener('dragleave', () => {
    el.classList.remove('drag-over-left', 'drag-over-right')
  })
  el.addEventListener('drop', e => {
    e.preventDefault()
    el.classList.remove('drag-over-left', 'drag-over-right')
    // Випадок 1: drop вкладки з папки на цю вкладку панелі
    if (dragSrcFolderTabId !== null) {
      const movedId = dragSrcFolderTabId
      const r = el.getBoundingClientRect()
      const isLeft = (e.clientX - r.left) < r.width / 2
      moveTabFromFolderToBar(movedId)
      // Поставити поруч із цільовою у масиві tabs
      reorderTabs(movedId, id, isLeft)
      return
    }
    if (dragSrcId === null || dragSrcId === id) return
    const src = tabs.find(t => t.id === dragSrcId)
    const dst = tabs.find(t => t.id === id)
    if (!src || !dst || src.pinned !== dst.pinned) return
    const r = el.getBoundingClientRect()
    const isLeft = (e.clientX - r.left) < r.width / 2
    reorderTabs(dragSrcId, id, isLeft)
  })
}
function reorderTabs (srcId, dstId, before) {
  const srcIdx = tabs.findIndex(t => t.id === srcId)
  const dstIdx = tabs.findIndex(t => t.id === dstId)
  if (srcIdx === -1 || dstIdx === -1) return
  const [src] = tabs.splice(srcIdx, 1)
  const newDstIdx = tabs.findIndex(t => t.id === dstId)
  tabs.splice(before ? newDstIdx : newDstIdx + 1, 0, src)
  reorderDom()
  saveTabs()
}
//


// ------------------------------------------------------------
//  Create tab
// ------------------------------------------------------------
function createTab (url = HOME_URL) {
  try { window.beeTrack && window.beeTrack('tab_create', {}) } catch (_) {}
  // Глобальний ліміт у 100 вкладок — блокуємо створення і показуємо модалку
  if (!__restoring && tabs.length >= TAB_LIMIT) {
    showLimitModal()
    return
  }
  // Не дозволяємо створювати нові вкладки коли топбар забитий
  if (!__restoring && isToolbarFull()) {
    showLimitModal()
    return
  }
  const id = ++tabCounter
  // Homepage tabs are always unmuted and never show the audio/mute icon.
  const isHomepage = !!(url && String(url).includes('home.html'))

  const tabEl = document.createElement('div')
  tabEl.className = 'tab tab-anim-open'
  if (isHomepage) tabEl.classList.add('is-homepage')
  tabEl.dataset.id = id
  // Знімаємо клас одноразової анімації після завершення
  setTimeout(() => tabEl.classList.remove('tab-anim-open'), 450)
  tabEl.innerHTML = `
    <img class=\"tab-favicon hidden\" draggable=\"false\">
    <span class=\"tab-audio\" title=\"Mute tab\"></span>
    <span class=\"tab-title\">New Tab</span>
    <span class=\"tab-pin-mark\"></span>
    <span class=\"tab-close\">×</span>
  `
  tabEl.addEventListener('click', e => {
    if (e.target.classList.contains('tab-close')) closeTab(id)
    else if (e.target.classList.contains('tab-audio')) {
      e.stopPropagation()
      toggleTabMute(id)
    }
    else activateTab(id)
  })
  // Закриття вкладки колесом миші (середня кнопка)
  tabEl.addEventListener('auxclick', e => {
    if (e.button === 1) {
      e.preventDefault(); e.stopPropagation()
      closeTab(id)
    }
  })
  // Старіші браузери / WebContents можуть давати middle-click через mousedown
  tabEl.addEventListener('mousedown', e => {
    if (e.button === 1) { e.preventDefault() }
  })
  tabEl.addEventListener('contextmenu', e => {
    e.preventDefault(); e.stopPropagation()
    showTabCtxMenu(e.clientX, e.clientY, id)
  })
  attachDragHandlers(tabEl, id)
  tabsBar.insertBefore(tabEl, newTabBtn)
  // Звук відкриття (тільки коли користувач явно створює — не під час відновлення)
  if (!__restoring) playSound('open')
  scheduleOverflowCheck()

  const wv = document.createElement('webview')
  wv.partition = 'persist:browser'
  wv.src = url
  wv.style.display = 'none'
  wv.setAttribute('allowpopups', '')
  webviewContainer.appendChild(wv)

  // --- Audio playback indicator + mute ---
  // Electron <webview> має події media-started/paused-playing і setAudioMuted/isAudioMuted
  const updateAudioState = () => {
    const t = tabs.find(t => t.id === id)
    if (!t) return
    // Homepage: ніколи не підсвічуємо значок/стан muted — звук завжди on.
    if (t.isHomepage) {
      tabEl.classList.remove('has-audio', 'is-muted')
      return
    }
    const playing = !!t.audioPlaying
    const muted   = !!t.audioMuted
    tabEl.classList.toggle('has-audio', playing || muted)
    tabEl.classList.toggle('is-muted',  muted)
  }
  wv.addEventListener('media-started-playing', () => {
    const t = tabs.find(t => t.id === id); if (!t) return
    t.audioPlaying = true; updateAudioState()
    try { syncNativeMediaState(id) } catch (_) {}
  })
  wv.addEventListener('media-paused', () => {
    const t = tabs.find(t => t.id === id); if (!t) return
    t.audioPlaying = false; updateAudioState()
    try { syncNativeMediaState(id) } catch (_) {}
  })

  wv.addEventListener('page-title-updated', e => {
    tabEl.querySelector('.tab-title').textContent = (e.title || 'New Tab').slice(0, 20)
    const t = tabs.find(t => t.id === id)
    if (t) t.lastTitle = e.title
    saveTabs()
    try { if (t && t.audioPlaying) syncNativeMediaState(id) } catch (_) {}
  })

  wv.addEventListener('page-favicon-updated', e => {
    const ic = e.favicons && e.favicons[0]
    if (ic) {
      const img = tabEl.querySelector('.tab-favicon')
      img.src = ic; img.classList.remove('hidden')
    }
  })

  wv.addEventListener('did-navigate', e => {
    if (id === activeTabId) urlInput.value = e.url.startsWith('file://') ? '' : e.url
    const t = tabs.find(t => t.id === id)
    // Re-evaluate homepage status on every navigation (home → site or back).
    if (t) {
      const nowHome = !!(e.url && e.url.includes('home.html'))
      t.isHomepage = nowHome
      tabEl.classList.toggle('is-homepage', nowHome)
      // Ensure homepage tab is never muted
      if (nowHome) {
        try { wv.setAudioMuted(false) } catch (_) {}
        t.audioMuted = false
        tabEl.classList.remove('is-muted', 'has-audio')
      }
    }
    addToHistory(e.url, (t && t.lastTitle) || e.url)
    saveTabs()
  })

  wv.addEventListener('did-navigate-in-page', e => {
    if (id === activeTabId) urlInput.value = e.url.startsWith('file://') ? '' : e.url
    const t = tabs.find(t => t.id === id)
    if (t) refreshTint(t)
  })

  wv.addEventListener('did-finish-load', () => {
    const t = tabs.find(t => t.id === id)
    if (!t) return
    try { wv.setZoomFactor((settings.zoom || 100) / 100) } catch (e) {}
    setTimeout(() => refreshTint(t), 200)
    setTimeout(() => refreshTint(t), 1200)
    if (wv.getURL && wv.getURL().includes('home.html')) {
      const recent = JSON.stringify(history.slice(0, 30)).replace(/</g, '\\u003c')
      const theme  = document.body.getAttribute('data-theme') || 'dark'
      try {
        wv.executeJavaScript(`
          document.body && document.body.setAttribute('data-theme','${theme}');
          window.__setRecent && window.__setRecent(${recent});
        `).catch(() => {})
      } catch (_) {}
    }
  })

  wv.addEventListener('did-stop-loading', () => {
    const t = tabs.find(t => t.id === id)
    if (t) refreshTint(t)
  })

  // Ретрансляція кліків зі сторінки — закриваємо будь-які спливаючі меню браузера
  wv.addEventListener('ipc-message', ev => {
    if (ev.channel === 'webview-click') {
      try { closeAllPopups() } catch (_) {}
    }
    if (ev.channel === 'media-info') {
      try {
        const _info = ev.args && ev.args[0]
        try { console.log('[MEDIA] from tab', id, _info) } catch (_) {}
        handleMediaInfo(id, _info)
      } catch (_) {}
    }
  })

  wv.addEventListener('did-change-theme-color', e => {
    const t = tabs.find(t => t.id === id)
    if (!t) return
    if (e.themeColor) {
      t.tintColor = e.themeColor
      if (id === activeTabId) applyTint(e.themeColor)
    } else refreshTint(t)
  })

  wv.addEventListener('dom-ready', () => {
    wv.executeJavaScript(`
      (function () {
        if (window.__credsHooked) return;
        window.__credsHooked = true;
        document.addEventListener('submit', function (e) {
          try {
            const f = e.target;
            if (!f || !f.querySelector) return;
            const pwd = f.querySelector('input[type=password]');
            if (!pwd || !pwd.value) return;
            const usr = f.querySelector(
              'input[type=email], input[type=text], input[name*=user], input[name*=email], input[name*=login]'
            );
            console.log('__BROWSER_CREDS__' + JSON.stringify({
              host: location.hostname,
              username: usr ? usr.value : '',
              password: pwd.value,
              ts: Date.now()
            }));
          } catch (_) {}
        }, true);
      })();
    `).catch(() => {})
  })

  wv.addEventListener('console-message', e => {
    if (!e.message) return
    if (e.message.indexOf('__BROWSER_CREDS__') === 0) {
      try { saveCredential(JSON.parse(e.message.slice(17))) } catch (_) {}
    }
    if (e.message.indexOf('__BROWSER_HOME__') === 0) {
      try { handleHomeMessage(JSON.parse(e.message.slice(16))) } catch (_) {}
    }
  })

  wv.addEventListener('new-window', e => {
    if (e.url) createTab(e.url)
  })

  tabs.push({
    id, tabEl, webview: wv,
    tintColor: null, lastTitle: '', pinned: false,
    audioPlaying: false, audioMuted: false,
    isHomepage: isHomepage
  })

  activateTab(id)
}

// ---- Mute / unmute single tab ----
function toggleTabMute (id) {
  const t = tabs.find(t => t.id === id)
  if (!t || !t.webview) return
  // Homepage tabs are always unmuted — no UI, no toggle.
  if (t.isHomepage) return
  const next = !t.audioMuted
  try { t.webview.setAudioMuted(next) } catch (_) {}
  t.audioMuted = next
  t.tabEl.classList.toggle('is-muted', next)
  t.tabEl.classList.toggle('has-audio', next || t.audioPlaying)
}


// ------------------------------------------------------------
//  Activate / Close tab
// ------------------------------------------------------------
function activateTab (id) {
  // Якщо клік по вже активній вкладці — нічого не перезапускаємо
  if (activeTabId === id) {
    const t = tabs.find(t => t.id === id)
    if (t) {
      t.tabEl.classList.add('active')
      // Гарантуємо, що webview вже видимий (на випадок, якщо стейт зник)
      if (t.webview && t.webview.style.display === 'none') {
        t.webview.style.display = 'flex'
      }
    }
    return
  }
  const prevId = activeTabId
  activeTabId = id

  // Дві фази crossfade: нова вкладка зʼявляється під старою; стара згасає згори.
  const DURATION = 110 // ms — синхронізовано з CSS

  tabs.forEach(t => {
    const isActive = t.id === id
    t.tabEl.classList.toggle('active', isActive)
    if (isActive) {
      // Скасовуємо запланований hide, якщо він був
      if (t.__hideTimer) { clearTimeout(t.__hideTimer); t.__hideTimer = null }
      t.webview.style.display = 'flex'
      t.webview.style.zIndex = '1'        // нова — знизу
      t.webview.classList.remove('wv-fade-out')
      // restart fade-in
      t.webview.classList.remove('wv-fade-in')
      void t.webview.offsetWidth
      t.webview.classList.add('wv-fade-in')

      const u = t.webview.getURL ? t.webview.getURL() : ''
      urlInput.value = u && !u.startsWith('file://') ? u : ''
      applyTint(t.tintColor)
      refreshTint(t)
    } else if (t.id === prevId && prevId !== id) {
      // Стара активна — кладемо ЗВЕРХУ і запускаємо fade-out
      t.webview.style.zIndex = '2'
      t.webview.classList.remove('wv-fade-in')
      void t.webview.offsetWidth
      t.webview.classList.add('wv-fade-out')
      if (t.__hideTimer) clearTimeout(t.__hideTimer)
      t.__hideTimer = setTimeout(() => {
        // Якщо за час анімації її знов активували — не ховаємо
        if (activeTabId !== t.id) {
          t.webview.style.display = 'none'
          t.webview.classList.remove('wv-fade-out')
          t.webview.style.zIndex = ''
        }
        t.__hideTimer = null
      }, DURATION)
    } else {
      // Усі решта — приховані
      if (t.__hideTimer) { clearTimeout(t.__hideTimer); t.__hideTimer = null }
      t.webview.style.display = 'none'
      t.webview.classList.remove('wv-fade-in', 'wv-fade-out')
      t.webview.style.zIndex = ''
    }
  })
  saveTabs()
}

function closeTab (id) {
  const idx = tabs.findIndex(t => t.id === id)
  if (idx === -1) return
  const tab = tabs[idx]
  if (!__restoring) playSound('close')
  // Remember closed tab so it can be reopened
  try {
    let url = ''
    try { url = tab.webview && tab.webview.getURL ? tab.webview.getURL() : '' } catch (_) {}
    if (url && url !== 'about:blank') {
      closedTabsStack.push({ url, title: tab.lastTitle || '' })
      if (closedTabsStack.length > CLOSED_STACK_LIMIT) closedTabsStack.shift()
    }
  } catch (_) {}
  // Якщо tab знаходиться у папці — прибираємо звідти
  const folderOf = folders.find(f => f.tabIds.includes(id))
  if (folderOf) {
    folderOf.tabIds = folderOf.tabIds.filter(x => x !== id)
  }
  tab.tabEl.remove(); tab.webview.remove()
  tabs.splice(idx, 1)
  renderFolders()
  if (openFolderId && !folders.some(f => f.id === openFolderId)) closeFolderPopover()
  else if (openFolderId) refreshOpenPopover()

  if (activeTabId === id) {
    // Активуємо сусідню вкладку (на панелі або у відкритій папці)
    const visible = tabs.filter(t => !folders.some(f => f.tabIds.includes(t.id)))
    if (visible.length > 0) activateTab(visible[0].id)
    else if (tabs.length > 0) activateTab(tabs[0].id)
    else { applyTint(null); createTab() }
  }
  saveTabs()
  scheduleOverflowCheck()
}


// ------------------------------------------------------------
//  Tab persistence
// ------------------------------------------------------------
const STORAGE_KEY = 'bee-tabs'
let __restoring = false

function saveTabs () {
  if (__restoring) return
  const folderMeta = folders.map(f => ({
    id: f.id,
    name: f.name,
    color: f.color || null,
    empty: f.tabIds.length === 0
  }))
  const data = tabs.map(t => {
    let url = ''
    try { url = t.webview && t.webview.getURL ? t.webview.getURL() : '' } catch (_) {}
    const folderOf = folders.find(f => f.tabIds.includes(t.id))
    return {
      url: url || HOME_URL,
      title: t.lastTitle || '',
      pinned: !!t.pinned,
      active: t.id === activeTabId,
      folder: folderOf ? folderOf.name : null,
      folderColor: folderOf ? (folderOf.color || null) : null
    }
  })
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs: data, folders: folderMeta }))
}

function restoreTabs () {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return false
  let payload, data, storedFolders
  try { payload = JSON.parse(raw) } catch (_) { return false }
  if (Array.isArray(payload)) {
    data = payload
    storedFolders = []
  } else {
    data = Array.isArray(payload && payload.tabs) ? payload.tabs : []
    storedFolders = Array.isArray(payload && payload.folders) ? payload.folders : []
  }
  if (!Array.isArray(data) || data.length === 0) return false

  __restoring = true
  suppressOverflowCheck = true
  let activeId = null
  // restore folder shells first, including intentionally empty folders
  const folderMap = new Map()  // name -> folder obj
  if (Array.isArray(storedFolders)) {
    storedFolders.forEach(meta => {
      const name = (meta && meta.name ? String(meta.name) : 'Folder ' + (folders.length + 1)).slice(0, 30)
      const f = { id: ++folderCounter, name, tabIds: [], color: meta && meta.color ? meta.color : null }
      folders.push(f)
      folderMap.set(name, f)
    })
  }
  data.forEach(t => {
    createTab(t.url || HOME_URL)
    const created = tabs[tabs.length - 1]
    if (t.pinned) pinTab(created.id)
    if (t.active) activeId = created.id
    if (t.folder) {
      let f = folderMap.get(t.folder)
      if (!f) {
        f = { id: ++folderCounter, name: t.folder, tabIds: [], color: t.folderColor || null }
        folders.push(f)
        folderMap.set(t.folder, f)
      }
      if (t.folderColor && !f.color) f.color = t.folderColor
      f.tabIds.push(created.id)
      // Сховати tab з панелі — він у папці
      created.tabEl.style.display = 'none'
    }
  })
  __restoring = false
  suppressOverflowCheck = false

  renderFolders()
  if (activeId) activateTab(activeId)
  saveTabs()
  return true
}

window.addEventListener('beforeunload', saveTabs)


// ------------------------------------------------------------
//  Navigation
// ------------------------------------------------------------
function navigate () {
  const tab = tabs.find(t => t.id === activeTabId)
  if (!tab) return
  tab.webview.src = formatUrl(urlInput.value)
}
urlInput .addEventListener('keydown', e => { if (e.key === 'Enter') navigate() })
newTabBtn.addEventListener('click', () => createTab())
backBtn   .addEventListener('click', () => { const t = tabs.find(t => t.id === activeTabId); if (t && t.webview.canGoBack())    t.webview.goBack() })
forwardBtn.addEventListener('click', () => { const t = tabs.find(t => t.id === activeTabId); if (t && t.webview.canGoForward()) t.webview.goForward() })
reloadBtn .addEventListener('click', () => { const t = tabs.find(t => t.id === activeTabId); if (t) t.webview.reload() })
homeBtn   .addEventListener('click', () => { const t = tabs.find(t => t.id === activeTabId); if (t) t.webview.src = HOME_URL })


// ------------------------------------------------------------
//  Window controls
// ------------------------------------------------------------
$('win-minimize').addEventListener('click', () => ipcRenderer.send('window-minimize'))
$('win-maximize').addEventListener('click', () => ipcRenderer.send('window-maximize'))
$('win-close')   .addEventListener('click', () => ipcRenderer.send('window-close'))


// ------------------------------------------------------------
//  Bootstrap
// ------------------------------------------------------------
// Bootstrap: захищаємо від помилок при пустому/битому localStorage,
// інакше один throw в restoreTabs ламає весь UI і браузер виглядає мертвим.
try {
  if (!restoreTabs()) createTab(HOME_URL)
} catch (e) {
  console.error('[bootstrap] restoreTabs failed, resetting:', e)
  try { localStorage.removeItem(STORAGE_KEY) } catch (_) {}
  try { createTab(HOME_URL) } catch (e2) { console.error('[bootstrap] createTab failed:', e2) }
}
try { updateFoldersLayout() } catch (e) { console.error('[bootstrap] updateFoldersLayout:', e) }


// ============================================================
//  TAB FOLDERS  —  auto-collapse when tabs overflow toward drag handle
// ============================================================

let _overflowFrame = null
function scheduleOverflowCheck () {
  if (suppressOverflowCheck) return
  if (_overflowFrame) return
  _overflowFrame = requestAnimationFrame(() => {
    _overflowFrame = null
    updateFoldersLayout()
    checkAndCollapseOverflow()
  })
}

// Чи доходять вкладки на панелі до drag-handle?
function tabsOverflowDragHandle () {
  // Видимі (НЕ в папках) вкладки
  const onBar = tabs.filter(t => !folders.some(f => f.tabIds.includes(t.id)))
  if (onBar.length <= 1) return false
  const handleR = dragHandle.getBoundingClientRect()
  // Беремо праву межу останньої вкладки + кнопки "+"
  const lastEl = onBar[onBar.length - 1].tabEl
  const lastR  = lastEl.getBoundingClientRect()
  const plusR  = newTabBtn.getBoundingClientRect()
  const right  = Math.max(lastR.right, plusR.right)
  const reservedGap = Math.max(8, handleR.width * 0.18)
  // Поріг = ліва межа drag-handle мінус невеликий зазор
  return right >= (handleR.left - reservedGap)
}

// Чи лишається місце для НОВОЇ папки між drag-handle і url-input?
function foldersHaveRoomForOne () {
  const handleR = dragHandle.getBoundingClientRect()
  const urlR    = urlInput.getBoundingClientRect()
  const foldersR = foldersBar.getBoundingClientRect()
  const used = foldersR.width
  const available = urlR.left - handleR.right - 12  // зазор
  // Нова папка ~52px (іконка + лічильник + padding)
  return (available - used) >= 56
}

function updateFoldersLayout () {
  if (!foldersBar || !dragHandle || !urlInput) return
  const handleR = dragHandle.getBoundingClientRect()
  const urlR = urlInput.getBoundingClientRect()

  // 1) Folders bar — лише max-width, ширина за вмістом (інакше layout зїде)
  const availableForFolders = Math.max(0, Math.floor(urlR.left - handleR.right - 12))
  foldersBar.style.maxWidth = availableForFolders + 'px'
  foldersBar.style.width = ''  // hug-content

  // 2) Tabs bar — індикатор overflow (для fade). Ширину НЕ форсуємо —
  //    flex-1 + min-width:0 у CSS вже коректно віддають місце сусідам.
  if (tabsBar) {
    tabsBar.style.maxWidth = ''
    const isOverflow = tabsBar.scrollWidth > tabsBar.clientWidth + 2
    tabsBar.classList.toggle('is-overflowing', isOverflow)
  }

  if (openFolderId) {
    const anchor = foldersBar.querySelector('.folder[data-fid="' + openFolderId + '"]')
    if (anchor) openFolderPopover(openFolderId, anchor)
    else closeFolderPopover()
  }
}

// Чи папки впритул притиснулися до drag-handle (немає вільного місця)?
function foldersTouchDragHandle () {
  if (!foldersBar || !dragHandle) return false
  const foldersR = foldersBar.getBoundingClientRect()
  const handleR  = dragHandle.getBoundingClientRect()
  // Якщо ліва межа folders-bar потрапила під/перетинає drag-handle
  return foldersR.left <= (handleR.right + 8)
}

// Загальна перевірка: топбар повністю забитий (не можна створити ні tab, ні folder)
function isToolbarFull () {
  if (folders.length >= FOLDER_LIMIT) return true
  // Немає місця для ще однієї папки І вкладки на bar вже досягли drag-handle
  if (!foldersHaveRoomForOne() && tabsOverflowDragHandle()) return true
  // Або folders-bar безпосередньо торкається drag-handle
  if (foldersTouchDragHandle() && tabsOverflowDragHandle()) return true
  return false
}

function checkAndCollapseOverflow () {
  if (suppressOverflowCheck) return
  // У narrow-режимі compact форсується окремо (applyNarrowMode) і знімати його не можна
  const narrow = document.body.classList.contains('narrow-tabs')
  if (!tabsOverflowDragHandle()) {
    if (!narrow) {
      // Місця достатньо — знімаємо compact зі звичайних вкладок
      tabs.forEach(t => {
        if (!t.pinned && t.tabEl && !t.tabEl.classList.contains('__forced-compact-off')) {
          t.tabEl.classList.remove('compact')
        }
      })
    }
    return
  }

  // КРОК 1: спершу пробуємо compact-режим (favicon-only) для всіх непінованих
  // вкладок на bar. Це дозволяє вмістити в кілька разів більше вкладок без
  // конвертації у папку.
  const onBarAll = tabs.filter(t => !folders.some(f => f.tabIds.includes(t.id)) && t.tabEl.style.display !== 'none')
  let madeCompact = false
  for (const t of onBarAll) {
    if (!t.pinned && !t.tabEl.classList.contains('compact')) {
      t.tabEl.classList.add('compact')
      madeCompact = true
    }
  }
  if (madeCompact) {
    // дочекаємось переоцінки лейауту і перевіримо ще раз
    requestAnimationFrame(() => {
      if (!tabsOverflowDragHandle()) return  // вмістилось — гуд
      checkAndCollapseOverflow()             // ще overflow — згорнемо в папку
    })
    return
  }

  // КРОК 2: навіть compact не допомагає → стара логіка згортання у папку
  // Не можна створити нову папку — показуємо модалку
  if (folders.length >= FOLDER_LIMIT || !foldersHaveRoomForOne()) {
    showLimitModal()
    return
  }

  // Беремо ВСІ вкладки, що зараз на панелі (не в папках), крім тільки-но створеної
  // Логіка: остання створена вкладка — це нова порожня. Всі попередні згортаємо.
  const onBar = tabs.filter(t => !folders.some(f => f.tabIds.includes(t.id)))
  if (onBar.length <= 1) return
  const newest = onBar[onBar.length - 1]
  // Закріплені вкладки НІКОЛИ не згортаємо у папки
  const toCollapse = onBar.slice(0, -1).filter(t => !t.pinned)
  if (toCollapse.length === 0) return

  const folder = {
    id: ++folderCounter,
    name: 'Folder ' + (folders.length + 1),
    tabIds: toCollapse.map(t => t.id)
  }
  folders.push(folder)

  // Ховаємо ці вкладки з панелі (DOM лишається, бо webview і tab-обʼєкт треба)
  toCollapse.forEach(t => { t.tabEl.style.display = 'none' })

  renderFolders()
  updateFoldersLayout()

  // Активуємо нову порожню вкладку (newest)
  activateTab(newest.id)
  saveTabs()

  // Може ще треба згортати — повторно
  scheduleOverflowCheck()
}

// ------------------------------------------------------------
//  Render folders bar
// ------------------------------------------------------------
function renderFolders () {
  if (!getFolderElementsSafe()) return
  // Оновлюємо існуючі або створюємо нові DOM-елементи
  // Простий підхід: повний rebuild (папок небагато)
  foldersBar.innerHTML = ''
  folders.forEach(folder => {
    const el = document.createElement('div')
    el.className = 'folder'
    if (folder.color) el.classList.add('color-' + folder.color)
    el.dataset.fid = folder.id
    el.title = folder.name + '  ·  ' + folder.tabIds.length + ' tab(s)'
    el.innerHTML = (openFolderId === folder.id ? FOLDER_OPEN_SVG : FOLDER_SVG) +
                   '<span class="folder-count">' + folder.tabIds.length + '</span>'
    if (openFolderId === folder.id) el.classList.add('open')

    el.addEventListener('click', (e) => {
      e.stopPropagation()
      toggleFolderPopover(folder.id, el)
    })
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      // ПКМ: швидке переіменування
      promptRenameFolder(folder)
    })
    attachFolderDnD(el, folder)
    foldersBar.appendChild(el)
  })
  // Обмеження: на folders-bar максимум MAX_FOLDERS_ON_BAR папок; решта
  // ховаються і доступні через кнопку ☰ (tab-overflow-menu). Те саме в
  // вузькому вікні — папки компактні + обмеження залишається.
  applyFoldersBarLimit()
  updateFoldersLayout()
}

// Показати лише перші N папок на folders-bar; сховати решту.
// N обчислюється динамічно (getMaxFoldersOnBar) залежно від ширини вікна.
// Приховані папки лишаються у state (folders[]) і доступні через ☰ menu.
function applyFoldersBarLimit () {
  if (!foldersBar) return
  const max = getMaxFoldersOnBar()
  const els = foldersBar.querySelectorAll('.folder')
  els.forEach((el, i) => {
    el.style.display = i < max ? '' : 'none'
  })
  // Якщо є приховані папки — показуємо кнопку ☰ незалежно від ширини вікна
  const hasHidden = folders.length > max
  document.body.classList.toggle('show-hamburger', hasHidden)
}

// ------------------------------------------------------------
//  Popover
// ------------------------------------------------------------
function toggleFolderPopover (fid, anchorEl) {
  if (openFolderId === fid) { closeFolderPopover(); return }
  openFolderPopover(fid, anchorEl)
}

function openFolderPopover (fid, anchorEl) {
  if (!getFolderElementsSafe()) return
  const folder = folders.find(f => f.id === fid)
  if (!folder) return
  openFolderId = fid
  folderPopTitle.textContent = folder.name
  refreshOpenPopover()
  // Позиціонування під папкою (anchor може бути detached — це ОК, координати лишаються валідні)
  const anchor = anchorEl && anchorEl.isConnected
    ? anchorEl
    : foldersBar.querySelector('.folder[data-fid="' + fid + '"]')
  const r = (anchor || foldersBar).getBoundingClientRect()
  // Спершу показуємо (display), щоб дізнатися реальну ширину popover'а
  folderPop.classList.add('show')
  const popW = folderPop.offsetWidth || 320
  // Центруємо popover під клікнутою папкою
  let left = r.left + (r.width / 2) - (popW / 2)
  // Clamp по краях вікна
  const minLeft = 6
  const maxLeft = window.innerWidth - popW - 6
  left = Math.max(minLeft, Math.min(maxLeft, left))
  folderPop.style.left = left + 'px'
  folderPop.style.top  = (r.bottom + 6) + 'px'
  // Підсвічуємо активну папку без повного rebuild — щоб не зламати поточний click event
  foldersBar.querySelectorAll('.folder').forEach(el => {
    el.classList.toggle('open', Number(el.dataset.fid) === fid)
  })
}

function closeFolderPopover () {
  if (!folderPop || !foldersBar) return
  openFolderId = null
  folderPop.classList.remove('show')
  foldersBar.querySelectorAll('.folder.open').forEach(el => el.classList.remove('open'))
}

function refreshOpenPopover () {
  if (!getFolderElementsSafe()) return
  if (!openFolderId) return
  const folder = folders.find(f => f.id === openFolderId)
  if (!folder) return
  folderPopTitle.textContent = folder.name
  renderFolderMarkers(folder)
  folderPopList.innerHTML = ''
  if (folder.tabIds.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'folder-pop-empty'
    empty.textContent = 'Empty folder'
    folderPopList.appendChild(empty)
    return
  }
  folder.tabIds.forEach(tid => {
    const tab = tabs.find(t => t.id === tid)
    if (!tab) return
    const row = document.createElement('div')
    row.className = 'folder-tab'
    row.dataset.id = tid
    if (tid === activeTabId) row.classList.add('active')

    const fav = document.createElement('img')
    fav.className = 'folder-tab-favicon'
    const favSrc = tab.tabEl.querySelector('.tab-favicon')
    if (favSrc && favSrc.src && !favSrc.classList.contains('hidden')) fav.src = favSrc.src
    else fav.classList.add('hidden')
    row.appendChild(fav)

    const title = document.createElement('span')
    title.className = 'folder-tab-title'
    let titleText = tab.lastTitle || ''
    if (!titleText) {
      try { titleText = tab.webview.getURL() || 'New Tab' } catch (_) { titleText = 'New Tab' }
    }
    title.textContent = titleText
    row.appendChild(title)

    const close = document.createElement('span')
    close.className = 'folder-tab-close'
    close.textContent = '×'
    close.addEventListener('click', (e) => {
      e.stopPropagation()
      closeTab(tid)
    })
    row.appendChild(close)

    row.addEventListener('click', (e) => {
      if (e.target === close) return
      activateTab(tid)
      refreshOpenPopover()
    })

    attachFolderTabDnD(row, tid, folder)
    folderPopList.appendChild(row)
  })
}

// Закриття popover при кліку поза ним.
// ВАЖЛИВО: слухаємо click (а не mousedown) — інакше handler спрацьовує
// раніше за click по самій папці і popover закривається миттєво після відкриття.
document.addEventListener('click', (e) => {
  if (!getFolderElementsSafe()) return
  if (!openFolderId) return
  if (folderPop.contains(e.target)) return
  if (e.target.closest && e.target.closest('.folder')) return
  closeFolderPopover()
})

// Кнопки header'а
folderPopRename.addEventListener('click', () => {
  if (!openFolderId) return
  const folder = folders.find(f => f.id === openFolderId)
  if (!folder) return
  promptRenameFolder(folder)
})
folderPopUnfold.addEventListener('click', () => {
  if (!openFolderId) return
  unfoldFolderToBar(openFolderId)
})
folderPopClose.addEventListener('click', () => {
  if (!openFolderId) return
  deleteFolder(openFolderId)
})

function promptRenameFolder (folder) {
  folderPopTitle.contentEditable = 'true'
  folderPopTitle.focus()
  const range = document.createRange()
  range.selectNodeContents(folderPopTitle)
  const sel = window.getSelection()
  sel.removeAllRanges(); sel.addRange(range)
  const finish = () => {
    folderPopTitle.contentEditable = 'false'
    folderPopTitle.removeEventListener('blur', finish)
    folderPopTitle.removeEventListener('keydown', onKey)
    const newName = (folderPopTitle.textContent || '').trim().slice(0, 30) || folder.name
    folder.name = newName
    renderFolders(); saveTabs()
  }
  const onKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); folderPopTitle.blur() }
    if (e.key === 'Escape') { folderPopTitle.textContent = folder.name; folderPopTitle.blur() }
  }
  folderPopTitle.addEventListener('blur', finish)
  folderPopTitle.addEventListener('keydown', onKey)
}

function unfoldFolderToBar (fid) {
  const folder = folders.find(f => f.id === fid)
  if (!folder) return
  folder.tabIds.forEach(tid => {
    const tab = tabs.find(t => t.id === tid)
    if (tab) {
      tab.tabEl.style.display = ''
      tabsBar.insertBefore(tab.tabEl, newTabBtn)
    }
  })
  const idx = folders.findIndex(f => f.id === fid)
  if (idx !== -1) folders.splice(idx, 1)
  closeFolderPopover()
  renderFolders()
  saveTabs()
  scheduleOverflowCheck()
}

function deleteFolder (fid) {
  const folder = folders.find(f => f.id === fid)
  if (!folder) return
  // Закриваємо ВСІ вкладки папки (а не повертаємо на bar)
  const idsToClose = folder.tabIds.slice()
  // Спершу прибираємо папку зі стану і ховаємо popover, щоб
  // closeTab() під час циклу не намагався перерендерити цю саму папку
  folder.tabIds = []
  const idx = folders.findIndex(f => f.id === fid)
  if (idx !== -1) folders.splice(idx, 1)
  closeFolderPopover()
  // Закриваємо вкладки (closeTab сам прибере DOM, webview і збереже стан)
  idsToClose.forEach(tid => closeTab(tid))
  renderFolders()
  saveTabs()
  scheduleOverflowCheck()
}

// ------------------------------------------------------------
//  Drag & drop  —  folders & tabs across folders/bar
// ------------------------------------------------------------

// Папка — як drop-target для вкладок з панелі або з іншої папки
function attachFolderDnD (el, folder) {
  el.draggable = true
  el.addEventListener('dragstart', (e) => {
    dragSrcFolderId = folder.id
    el.classList.add('dragging')
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/folder', String(folder.id)) } catch (_) {}
  })
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging')
    document.querySelectorAll('.folder.drag-over-left, .folder.drag-over-right, .folder.drop-target')
      .forEach(x => x.classList.remove('drag-over-left', 'drag-over-right', 'drop-target'))
    dragSrcFolderId = null
  })
  el.addEventListener('dragover', (e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = el.getBoundingClientRect()
    const isLeft = (e.clientX - r.left) < r.width / 2
    // Якщо тягнемо ВКЛАДКУ (з панелі або іншої папки) — підсвічуємо як drop-target
    if (dragSrcId !== null || dragSrcFolderTabId !== null) {
      el.classList.add('drop-target')
      el.classList.remove('drag-over-left', 'drag-over-right')
    } else if (dragSrcFolderId !== null && dragSrcFolderId !== folder.id) {
      el.classList.toggle('drag-over-left',  isLeft)
      el.classList.toggle('drag-over-right', !isLeft)
      el.classList.remove('drop-target')
    }
  })
  el.addEventListener('dragleave', () => {
    el.classList.remove('drag-over-left', 'drag-over-right', 'drop-target')
  })
  el.addEventListener('drop', (e) => {
    e.preventDefault()
    el.classList.remove('drag-over-left', 'drag-over-right', 'drop-target')
    // 1) Кидаємо вкладку з панелі В цю папку
    if (dragSrcId !== null) {
      moveTabToFolder(dragSrcId, folder.id)
      return
    }
    // 2) Кидаємо вкладку з іншої папки В цю папку
    if (dragSrcFolderTabId !== null) {
      moveTabBetweenFolders(dragSrcFolderTabId, folder.id)
      return
    }
    // 3) Перетягування папок між собою — змінюємо порядок
    if (dragSrcFolderId !== null && dragSrcFolderId !== folder.id) {
      const r = el.getBoundingClientRect()
      const isLeft = (e.clientX - r.left) < r.width / 2
      reorderFolders(dragSrcFolderId, folder.id, isLeft)
    }
  })
}

// Дроп-зона foldersBar (порожнє місце) — для додавання вкладки в папку (буде створена нова, якщо drop на bar)
foldersBar.addEventListener('dragover', (e) => {
  if (dragSrcId === null && dragSrcFolderTabId === null) return
  // Дозволити drop тільки якщо є місце
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  foldersBar.classList.add('drop-target-bar')
})
foldersBar.addEventListener('dragleave', (e) => {
  // Знімаємо підсвітку лише коли курсор справді покинув bar
  if (!foldersBar.contains(e.relatedTarget)) {
    foldersBar.classList.remove('drop-target-bar')
  }
})
foldersBar.addEventListener('drop', (e) => {
  foldersBar.classList.remove('drop-target-bar')
  // Якщо drop потрапив на конкретну папку — її власний handler уже спрацював
  if (e.target.closest('.folder')) return
  // Перетягують вкладку з ПАНЕЛІ → створюємо нову папку з цією вкладкою
  if (dragSrcId !== null) {
    e.preventDefault()
    if (!foldersHaveRoomForOne()) { showLimitModal(); return }
    const f = { id: ++folderCounter, name: 'Folder ' + (folders.length + 1), tabIds: [] }
    folders.push(f)
    moveTabToFolder(dragSrcId, f.id)
    return
  }
  // Перетягують вкладку З ІНШОЇ папки → теж нова папка
  if (dragSrcFolderTabId !== null) {
    e.preventDefault()
    if (!foldersHaveRoomForOne()) { showLimitModal(); return }
    const f = { id: ++folderCounter, name: 'Folder ' + (folders.length + 1), tabIds: [] }
    folders.push(f)
    moveTabBetweenFolders(dragSrcFolderTabId, f.id)
  }
})

// (Створення пустої папки тепер виключно через ПКМ-меню foldersBar — див. нижче)

// Дроп вкладки на tabsBar (порожнє місце) — повернути на панель
tabsBar.addEventListener('dragover', (e) => {
  if (dragSrcFolderTabId === null) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
})
tabsBar.addEventListener('drop', (e) => {
  if (dragSrcFolderTabId === null) return
  e.preventDefault()
  moveTabFromFolderToBar(dragSrcFolderTabId)
})

// Drag всередині popover'а (вкладка папки)
function attachFolderTabDnD (row, tid, folder) {
  row.draggable = true
  row.addEventListener('dragstart', (e) => {
    dragSrcFolderTabId = tid
    row.classList.add('dragging')
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/folder-tab', String(tid)) } catch (_) {}
  })
  row.addEventListener('dragend', () => {
    row.classList.remove('dragging')
    document.querySelectorAll('.folder-tab.drag-over-top, .folder-tab.drag-over-bottom')
      .forEach(x => x.classList.remove('drag-over-top', 'drag-over-bottom'))
    dragSrcFolderTabId = null
  })
  row.addEventListener('dragover', (e) => {
    if (dragSrcFolderTabId === null || dragSrcFolderTabId === tid) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const r = row.getBoundingClientRect()
    const isTop = (e.clientY - r.top) < r.height / 2
    row.classList.toggle('drag-over-top', isTop)
    row.classList.toggle('drag-over-bottom', !isTop)
  })
  row.addEventListener('dragleave', () => {
    row.classList.remove('drag-over-top', 'drag-over-bottom')
  })
  row.addEventListener('drop', (e) => {
    e.preventDefault()
    row.classList.remove('drag-over-top', 'drag-over-bottom')
    if (dragSrcFolderTabId === null || dragSrcFolderTabId === tid) return
    // Перевпорядковуємо в МЕЖАХ цієї папки (якщо source теж належить їй)
    const srcFolder = folders.find(f => f.tabIds.includes(dragSrcFolderTabId))
    if (!srcFolder) return
    if (srcFolder.id === folder.id) {
      const r = row.getBoundingClientRect()
      const isTop = (e.clientY - r.top) < r.height / 2
      const ids = folder.tabIds
      const from = ids.indexOf(dragSrcFolderTabId)
      ids.splice(from, 1)
      const to = ids.indexOf(tid)
      ids.splice(isTop ? to : to + 1, 0, dragSrcFolderTabId)
      refreshOpenPopover()
      saveTabs()
    } else {
      // Move from another folder into THIS folder, before/after the row
      moveTabBetweenFolders(dragSrcFolderTabId, folder.id, tid)
    }
  })
}

function moveTabToFolder (tabId, folderId) {
  const folder = folders.find(f => f.id === folderId)
  const tab    = tabs.find(t => t.id === tabId)
  if (!folder || !tab) return
  // Закріплені вкладки не можна переміщати в папки
  if (tab.pinned) return
  // Якщо tab вже в якійсь папці — спершу прибираємо
  folders.forEach(f => { f.tabIds = f.tabIds.filter(id => id !== tabId) })
  folder.tabIds.push(tabId)
  tab.tabEl.style.display = 'none'
  // Якщо ця вкладка була активна — активуємо першу видиму на панелі
  const visible = tabs.filter(t => !folders.some(f => f.tabIds.includes(t.id)))
  if (activeTabId === tabId && visible.length > 0) activateTab(visible[0].id)
  else if (activeTabId === tabId) createTab(HOME_URL)
  renderFolders()
  refreshOpenPopover()
  saveTabs()
}

function moveTabBetweenFolders (tabId, dstFolderId, beforeTabId) {
  const dst = folders.find(f => f.id === dstFolderId)
  if (!dst) return
  folders.forEach(f => { f.tabIds = f.tabIds.filter(id => id !== tabId) })
  if (beforeTabId !== undefined) {
    const idx = dst.tabIds.indexOf(beforeTabId)
    dst.tabIds.splice(idx === -1 ? dst.tabIds.length : idx, 0, tabId)
  } else {
    dst.tabIds.push(tabId)
  }
  renderFolders(); refreshOpenPopover(); saveTabs()
}

function moveTabFromFolderToBar (tabId) {
  const folder = folders.find(f => f.tabIds.includes(tabId))
  if (!folder) return
  folder.tabIds = folder.tabIds.filter(id => id !== tabId)
  const tab = tabs.find(t => t.id === tabId)
  if (tab) {
    tab.tabEl.style.display = ''
    tabsBar.insertBefore(tab.tabEl, newTabBtn)
  }
  if (openFolderId && !folders.some(f => f.id === openFolderId)) closeFolderPopover()
  renderFolders(); refreshOpenPopover(); saveTabs()
  scheduleOverflowCheck()
}

function reorderFolders (srcId, dstId, before) {
  const srcIdx = folders.findIndex(f => f.id === srcId)
  if (srcIdx === -1) return
  const [src] = folders.splice(srcIdx, 1)
  const dstIdx = folders.findIndex(f => f.id === dstId)
  folders.splice(before ? dstIdx : dstIdx + 1, 0, src)
  renderFolders(); saveTabs()
}

// ------------------------------------------------------------
//  Limit warning modal
// ------------------------------------------------------------
function showLimitModal () {
  limitModal.classList.add('show')
}
limitModalOk.addEventListener('click', () => limitModal.classList.remove('show'))
limitModal.addEventListener('click', (e) => {
  if (e.target === limitModal) limitModal.classList.remove('show')
})

// ------------------------------------------------------------
//  React to window resize  —  можливо треба згорнути ще
// ------------------------------------------------------------
window.addEventListener('resize', () => {
  updateFoldersLayout()
  scheduleOverflowCheck()
})

// ============================================================
//  READER MODE
// ============================================================
const readerEl       = $('reader')
const readerBtn      = $('reader-btn')
const readerCloseBtn = $('reader-close')
const readerTitleEl  = $('reader-title')
const readerBylineEl = $('reader-byline')
const readerContent  = $('reader-content')
const readerMetaEl   = $('reader-meta')
const readerArticle  = $('reader-article')

const READER_FONT_KEY  = 'reader-fontsize'
const READER_THEME_KEY = 'reader-theme'

function getReaderFontSize () {
  const v = parseInt(localStorage.getItem(READER_FONT_KEY) || '18', 10)
  return Math.max(13, Math.min(28, isNaN(v) ? 18 : v))
}
function setReaderFontSize (px) {
  localStorage.setItem(READER_FONT_KEY, String(px))
  if (readerArticle) readerArticle.style.fontSize = px + 'px'
}
function getReaderTheme () {
  return localStorage.getItem(READER_THEME_KEY) || 'dark'
}
function setReaderTheme (t) {
  localStorage.setItem(READER_THEME_KEY, t)
  readerEl.dataset.rtheme = t
  document.querySelectorAll('.reader-theme').forEach(b => {
    b.classList.toggle('active', b.dataset.rtheme === t)
  })
}

function isArticleUrl (url) {
  if (!url) return false
  if (url.startsWith('file://')) return false
  if (url.startsWith('chrome://')) return false
  if (url.startsWith('about:')) return false
  if (url.includes('home.html')) return false
  return true
}

function setReaderButtonHidden (hidden) {
  if (!readerBtn) return
  readerBtn.classList.toggle('hidden', hidden)
  readerBtn.style.display = hidden ? 'none' : 'inline-flex'
  readerBtn.setAttribute('aria-hidden', hidden ? 'true' : 'false')
  if (hidden) {
    readerBtn.classList.remove('active')
    if (readerEl) readerEl.classList.remove('show')
  }
}

function updateReaderBtnVisibility () {
  if (!readerBtn) return
  // Можна вимкнути в налаштуваннях — ховаємо одразу
  if (settings.readerEnabled === false) {
    setReaderButtonHidden(true)
    return
  }
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) {
    setReaderButtonHidden(true)
    return
  }
  let url = ''
  try { url = t.webview.getURL() } catch (_) {}
  setReaderButtonHidden(!isArticleUrl(url))
}

const READER_EXTRACT_FN = `(function () {
  try {
    function clean (root) {
      const SEL = 'script,style,noscript,iframe,svg,canvas,form,button,input,select,textarea,nav,aside,footer,header,[role="navigation"],[role="banner"],[role="contentinfo"],.ad,.ads,.advert,.share,.comments,.comment,.sidebar,.related,.recommend,.subscribe,.newsletter,.popup,.modal,.cookie,.promo'
      root.querySelectorAll(SEL).forEach(n => n.remove())
      return root
    }
    function score (el) {
      let s = 0
      const tag = el.tagName
      if (tag === 'ARTICLE') s += 30
      if (tag === 'MAIN') s += 25
      if (tag === 'SECTION') s += 8
      if (tag === 'DIV') s += 5
      const cls = (el.className || '') + ' ' + (el.id || '')
      if (/article|content|post|entry|story|main|body/i.test(cls)) s += 25
      if (/comment|share|sidebar|nav|footer|header|menu|ad|promo/i.test(cls)) s -= 25
      const text = el.innerText || ''
      const len = text.length
      if (len < 250) s -= 10
      s += Math.min(40, Math.floor(len / 100))
      const ps = el.querySelectorAll('p').length
      s += ps * 3
      const links = el.querySelectorAll('a').length
      const linkText = Array.from(el.querySelectorAll('a')).reduce((a, l) => a + (l.innerText || '').length, 0)
      if (len > 0) s -= Math.floor((linkText / len) * 30)
      return s
    }
    const doc = document.cloneNode(true)
    clean(doc)
    const candidates = Array.from(doc.querySelectorAll('article, main, section, div'))
      .filter(el => (el.innerText || '').length > 250)
    let best = null, bestScore = -Infinity
    for (const el of candidates) {
      const s = score(el)
      if (s > bestScore) { bestScore = s; best = el }
    }
    if (!best) best = doc.body
    best.querySelectorAll('a').forEach(a => {
      try { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener') } catch(_){}
    })
    best.querySelectorAll('img').forEach(img => {
      try {
        const src = img.getAttribute('src') || img.getAttribute('data-src') || img.getAttribute('data-lazy-src')
        if (src) img.setAttribute('src', new URL(src, location.href).href)
        img.removeAttribute('srcset')
        img.removeAttribute('width'); img.removeAttribute('height')
      } catch(_){}
    })
    best.querySelectorAll('*').forEach(el => {
      if (!el.hasChildNodes() && !['IMG','HR','BR'].includes(el.tagName)) el.remove()
    })
    const titleMeta = document.querySelector('meta[property="og:title"]')
    const title = (titleMeta && titleMeta.content) || document.title || ''
    const authorMeta = document.querySelector('meta[name="author"]') || document.querySelector('meta[property="article:author"]')
    const author = authorMeta ? authorMeta.content : ''
    const siteMeta = document.querySelector('meta[property="og:site_name"]')
    const siteName = (siteMeta && siteMeta.content) || location.hostname
    const wordCount = (best.innerText || '').trim().split(/\\s+/).length
    const minutes = Math.max(1, Math.round(wordCount / 220))
    return { ok: true, title, author, siteName, url: location.href,
             readMinutes: minutes, wordCount, html: best.innerHTML }
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) }
  }
})()`

async function openReader () {
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) return
  let url = ''
  try { url = t.webview.getURL() } catch(_) {}
  if (!isArticleUrl(url)) return
  readerMetaEl.textContent = 'Extracting…'
  readerTitleEl.textContent = ''
  readerBylineEl.textContent = ''
  readerContent.textContent = ''
  setReaderTheme(getReaderTheme())
  setReaderFontSize(getReaderFontSize())
  readerEl.classList.add('show')
  readerBtn.classList.add('active')
  try {
    const r = await t.webview.executeJavaScript(READER_EXTRACT_FN)
    if (!r || !r.ok) {
      readerContent.textContent = 'Could not extract readable content from this page.'
      readerMetaEl.textContent = 'Reader'
      return
    }
    readerTitleEl.textContent = r.title || 'Untitled'
    const parts = []
    if (r.siteName) parts.push(r.siteName)
    if (r.author)   parts.push(r.author)
    parts.push((r.readMinutes || 1) + ' min read')
    readerBylineEl.textContent = parts.join(' · ')
    readerMetaEl.textContent = (r.siteName || 'Reader')
    // Use Trusted Types policy if active; safe HTML insertion
    try {
      readerContent.innerHTML = r.html
    } catch (_) {
      // Trusted Types fallback
      const div = document.createElement('div')
      div.textContent = '[blocked: cannot render HTML]'
      readerContent.appendChild(div)
    }
  } catch (err) {
    readerContent.textContent = 'Reader error: ' + (err && err.message || err)
    readerMetaEl.textContent = 'Reader'
  }
}
function closeReader () {
  readerEl.classList.remove('show')
  readerBtn && readerBtn.classList.remove('active')
}
function toggleReader () {
  if (readerEl.classList.contains('show')) closeReader()
  else openReader()
}

if (readerBtn)      readerBtn.addEventListener('click', toggleReader)
if (readerCloseBtn) readerCloseBtn.addEventListener('click', closeReader)
updateReaderBtnVisibility()

document.querySelectorAll('.reader-ctrl[data-rsize]').forEach(b => {
  b.addEventListener('click', () => {
    const cur = getReaderFontSize()
    setReaderFontSize(b.dataset.rsize === '+' ? cur + 1 : cur - 1)
  })
})
document.querySelectorAll('.reader-theme').forEach(b => {
  b.addEventListener('click', () => setReaderTheme(b.dataset.rtheme))
})

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && readerEl.classList.contains('show')) {
    closeReader()
  }
})

// ============================================================
//  CUSTOM DEVTOOLS — glassmorphism console
// ============================================================
const dtEl       = $('devtools')
const dtLog      = $('dt-log')
const dtInput    = $('dt-input')
const dtClearBtn = $('dt-clear')
const dtCloseBtn = $('dt-close')
const dtNetList  = $('dt-net-list')
const dtElements = $('dt-elements')
const dtResizer  = $('dt-resizer')

const dtState = {
  history: [],
  histIdx: -1,
  pendingEvals: new Map(),
  evalSeq: 1,
  netRows: []
}

function dtIcon (level) {
  if (level === 'error')   return '✕'
  if (level === 'warn')    return '⚠'
  if (level === 'info')    return 'ⓘ'
  if (level === 'input')   return '›'
  if (level === 'result')  return '‹'
  if (level === 'debug')   return '·'
  return '›'
}
function dtAppend (level, items, meta) {
  const row = document.createElement('div')
  row.className = 'dt-log-row'
  row.dataset.level = level
  const ic = document.createElement('span')
  ic.className = 'dt-log-icon'
  ic.textContent = dtIcon(level)
  row.appendChild(ic)
  const c = document.createElement('span')
  c.className = 'dt-log-content'
  c.textContent = items.map(it => typeof it === 'string' ? it : (it.preview || '')).join(' ')
  row.appendChild(c)
  if (meta) {
    const m = document.createElement('span')
    m.className = 'dt-log-meta'
    m.textContent = meta
    row.appendChild(m)
  }
  dtLog.appendChild(row)
  // Trim to last 800 rows for perf
  while (dtLog.children.length > 800) dtLog.removeChild(dtLog.firstChild)
  dtLog.scrollTop = dtLog.scrollHeight
}

function dtClear () {
  dtLog.innerHTML = ''
  if (dtNetList) dtNetList.innerHTML = ''
  dtState.netRows = []
}
function dtOpen () {
  dtEl.classList.add('show')
  setTimeout(() => dtInput && dtInput.focus(), 80)
  refreshDtElements()
}
function dtClose () {
  dtEl.classList.remove('show')
}
function dtToggle () {
  if (dtEl.classList.contains('show')) dtClose()
  else dtOpen()
}

if (dtClearBtn) dtClearBtn.addEventListener('click', dtClear)
if (dtCloseBtn) dtCloseBtn.addEventListener('click', dtClose)

document.querySelectorAll('.dt-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.dt-tab').forEach(t => t.classList.remove('active'))
    document.querySelectorAll('.dt-pane').forEach(p => p.classList.remove('active'))
    tab.classList.add('active')
    const name = tab.dataset.dttab
    document.querySelector('.dt-pane[data-dtpane="' + name + '"]').classList.add('active')
    if (name === 'elements') refreshDtElements()
  })
})

// Resizer
let dtDragY = null, dtDragStartH = 0
if (dtResizer) {
  dtResizer.addEventListener('mousedown', e => {
    dtDragY = e.clientY
    dtDragStartH = dtEl.offsetHeight
    document.body.style.cursor = 'ns-resize'
    e.preventDefault()
  })
}
window.addEventListener('mousemove', e => {
  if (dtDragY === null) return
  const dy = dtDragY - e.clientY
  const next = Math.max(140, Math.min(window.innerHeight - 100, dtDragStartH + dy))
  dtEl.style.height = next + 'px'
})
window.addEventListener('mouseup', () => {
  if (dtDragY !== null) {
    dtDragY = null
    document.body.style.cursor = ''
  }
})

// Eval input
function evalInActiveTab (code) {
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) {
    dtAppend('error', [{ preview: '[devtools] no active tab' }])
    return
  }
  dtAppend('input', [{ preview: code }])
  // Use webview.executeJavaScript directly — simpler than IPC roundtrip
  try {
    t.webview.executeJavaScript('(function(){ try { return (function(){"use strict"; return eval(' + JSON.stringify(code) + ');})(); } catch(e) { return "__DT_ERR__" + (e && e.stack || e); } })()', true)
      .then(v => {
        if (typeof v === 'string' && v.indexOf('__DT_ERR__') === 0) {
          dtAppend('error', [{ preview: v.slice(10) }])
        } else {
          dtAppend('result', [{ preview: dtFormatValue(v) }])
        }
      })
      .catch(e => dtAppend('error', [{ preview: String(e && e.message || e) }]))
  } catch (e) {
    dtAppend('error', [{ preview: String(e) }])
  }
}
function dtFormatValue (v) {
  if (v === null) return 'null'
  if (v === undefined) return 'undefined'
  const t = typeof v
  if (t === 'string')  return JSON.stringify(v)
  if (t === 'number' || t === 'boolean') return String(v)
  try { return JSON.stringify(v, null, 2) }
  catch (_) { return String(v) }
}

if (dtInput) {
  dtInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      const code = dtInput.value.trim()
      if (!code) return
      dtState.history.push(code)
      dtState.histIdx = dtState.history.length
      evalInActiveTab(code)
      dtInput.value = ''
    } else if (e.key === 'ArrowUp') {
      if (dtState.history.length === 0) return
      dtState.histIdx = Math.max(0, dtState.histIdx - 1)
      dtInput.value = dtState.history[dtState.histIdx] || ''
      e.preventDefault()
    } else if (e.key === 'ArrowDown') {
      if (dtState.history.length === 0) return
      dtState.histIdx = Math.min(dtState.history.length, dtState.histIdx + 1)
      dtInput.value = dtState.history[dtState.histIdx] || ''
      e.preventDefault()
    }
  })
}

// Receive console messages forwarded by devtools-preload via sendToHost
function attachDevToolsBridge (wv) {
  if (!wv || wv.__dtBridged) return
  wv.__dtBridged = true
  wv.addEventListener('ipc-message', ev => {
    if (ev.channel === 'devtools-log') {
      const data = ev.args && ev.args[0]
      if (!data) return
      try { wv.__dtBridgeActive = true } catch (_) {}
      const t = tabs.find(t => t.webview === wv)
      // Only show logs for the currently active tab
      if (t && t.id === activeTabId) {
        dtAppend(data.level, data.items || [])
      }
    }
  })
}

// Hook every existing + future tab
function bridgeAllTabs () {
  tabs.forEach(t => attachDevToolsBridge(t.webview))
}

// Also hook native console-message as a fallback for pages where preload didn't run
function attachConsoleFallback (wv) {
  if (!wv || wv.__dtConsoleFb) return
  wv.__dtConsoleFb = true
  wv.addEventListener('console-message', e => {
    if (!dtEl.classList.contains('show')) return
    const t = tabs.find(t => t.webview === wv)
    if (!t || t.id !== activeTabId) return
    // Skip credential capture marker
    if (e.message && e.message.indexOf('__BROWSER_') === 0) return
    // If preload bridge already delivered logs we'd duplicate; only show if we've seen no recent dt-log row
    // Heuristic: only show if log is empty within last 30 ms — kept simple: just show, dedup later
    const lvl = ['debug','info','warning','error'][e.level] || 'log'
    const map = { warning: 'warn' }
    const level = map[lvl] || lvl
    // Avoid duplicate: only fall back when our IPC bridge didn't fire. Track flag per tab.
    if (wv.__dtBridgeActive) return
    dtAppend(level, [{ preview: e.message }])
  })
}

// Mark bridge as active when first IPC log received for that webview
function markBridgeActive (wv) { try { wv.__dtBridgeActive = true } catch (_) {} }

// Hook tabs after they exist
const __origCreateTab = createTab
// We can't easily wrap; instead poll-and-attach after each createTab via interval+set
setInterval(() => {
  tabs.forEach(t => {
    attachDevToolsBridge(t.webview)
    attachConsoleFallback(t.webview)
  })
}, 600)

// Patch ipc-message listener to flag bridge active
document.addEventListener('DOMContentLoaded', bridgeAllTabs)

// Open from main (context menu / shortcut)
ipcRenderer.on('open-devtools', (_e, payload) => {
  dtOpen()
  if (payload && payload.wcId) {
    // try to switch to the right tab? Most cases it's the active one already.
  }
})
ipcRenderer.on('global-shortcut', (_e, action) => {
  try { window.beeTrack && window.beeTrack('shortcut', { action: action }) } catch (_) {}
  if (action === 'devtools-toggle') dtToggle()
  else if (action === 'reader-toggle') toggleReader()
})

// Refresh elements pane (lightweight DOM tree dump)
function refreshDtElements () {
  if (!dtElements) return
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) { dtElements.textContent = '(no active tab)'; return }
  const code = `(function dump(node, depth, max){
    if (depth > max) return '';
    const indent = '  '.repeat(depth);
    if (node.nodeType === 3) {
      const s = (node.textContent || '').trim();
      return s ? indent + s.slice(0, 80) + '\\n' : '';
    }
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    const id = node.id ? ' id="' + node.id + '"' : '';
    const cls = node.className && typeof node.className === 'string' ? ' class="' + node.className + '"' : '';
    let out = indent + '<' + tag + id + cls + '>\\n';
    for (const c of node.childNodes) out += dump(c, depth + 1, max);
    out += indent + '</' + tag + '>\\n';
    return out;
  })(document.documentElement, 0, 4)`
  t.webview.executeJavaScript(code).then(s => {
    dtElements.textContent = s || '(empty)'
  }).catch(e => { dtElements.textContent = 'Error: ' + e })
}

// Update reader button visibility on tab/url changes
setInterval(updateReaderBtnVisibility, 500)

// Network events from main → DevTools network pane
ipcRenderer.on('net-event', (_e, ev) => {
  if (!dtNetList) return
  // Only log for active tab (by webContentsId match if available)
  const t = tabs.find(t => t.id === activeTabId)
  if (!t || !t.webview) return
  let activeWcId = null
  try { activeWcId = t.webview.getWebContentsId() } catch (_) {}
  if (activeWcId && ev.wcId && ev.wcId !== activeWcId) return
  const row = document.createElement('div')
  row.className = 'dt-net-row'
  const status = ev.error ? 'ERR' : (ev.status || '–')
  let statusCls = 'col-status'
  if (ev.error || (ev.status && ev.status >= 400)) statusCls += ' err'
  else if (ev.status && ev.status >= 300) statusCls += ' warn'
  else if (ev.status) statusCls += ' ok'
  const sizeKb = ev.size ? (parseInt(ev.size, 10) / 1024).toFixed(1) + ' KB' : '–'
  row.innerHTML = ''
  const colMethod = document.createElement('span'); colMethod.className = 'col-method'; colMethod.textContent = ev.method || 'GET'
  const colUrl    = document.createElement('span'); colUrl.className = 'col-url';     colUrl.textContent = ev.url
  const colSt     = document.createElement('span'); colSt.className = statusCls;       colSt.textContent = String(status)
  const colType   = document.createElement('span'); colType.className = 'col-type';   colType.textContent = ev.type || ''
  const colSize   = document.createElement('span'); colSize.className = 'col-size';   colSize.textContent = sizeKb
  row.appendChild(colMethod); row.appendChild(colUrl); row.appendChild(colSt); row.appendChild(colType); row.appendChild(colSize)
  row.title = ev.error ? ('Error: ' + ev.error) : (ev.url + '\n' + (ev.ms || 0) + ' ms')
  dtNetList.appendChild(row)
  while (dtNetList.children.length > 400) dtNetList.removeChild(dtNetList.firstChild)
  dtNetList.scrollTop = dtNetList.scrollHeight
})

// Clear net log when switching tabs
;(function hookTabSwitchClear () {
  let last = null
  setInterval(() => {
    if (activeTabId !== last) {
      last = activeTabId
      if (dtNetList) dtNetList.innerHTML = ''
      updateReaderBtnVisibility()
    }
  }, 400)
})()


// ============================================================
//  TAB OVERFLOW ( ⋯ ) — small window mode + folder color markers
//  + topbar empty-space right-click menu (Create new folder)
//  + auto-fold when visible tabs >= AUTO_FOLDER_AT
// ============================================================

// ---- Folder color markers UI ----
function renderFolderMarkers (folder) {
  const wrap = document.getElementById('folder-pop-markers')
  if (!wrap) return
  wrap.innerHTML = ''
  const label = document.createElement('span')
  label.className = 'marker-label'
  label.textContent = 'Marker'
  wrap.appendChild(label)

  // "no color" swatch
  const none = document.createElement('span')
  none.className = 'marker-swatch swatch-none' + (!folder.color ? ' selected' : '')
  none.title = 'No marker'
  none.addEventListener('click', () => setFolderColor(folder.id, null))
  wrap.appendChild(none)

  FOLDER_COLORS.forEach(c => {
    const sw = document.createElement('span')
    sw.className = 'marker-swatch' + (folder.color === c.id ? ' selected' : '')
    sw.style.background = c.hex
    sw.title = c.id
    sw.addEventListener('click', () => setFolderColor(folder.id, c.id))
    wrap.appendChild(sw)
  })
}

function setFolderColor (fid, colorId) {
  const folder = folders.find(f => f.id === fid)
  if (!folder) return
  folder.color = colorId || null
  renderFolders()
  // refresh marker selection without rebuilding popover
  renderFolderMarkers(folder)
  saveTabs()
}

// ---- topbar empty-space right-click → tabs menu with "Create new folder" ----
const topbarEl = document.querySelector('.topbar')
if (topbarEl) {
  topbarEl.addEventListener('contextmenu', (e) => {
    const t = e.target
    if (t.closest('.folder')) return
    if (t.closest('.tab')) return
    if (t.closest('#new-tab')) return
    if (t.closest('#url')) return
    if (t.closest('.nav-group')) return
    if (t.closest('.window-controls')) return
    if (t.closest('.shield-wrap')) return
    if (t.closest('.menu-btn')) return
    if (t.closest('#reader-btn')) return
    e.preventDefault(); e.stopPropagation()
    showTabsBarCtxMenu(e.clientX, e.clientY)
  })
}

function createEmptyFolder () {
  if (folders.length >= FOLDER_LIMIT) {
    showLimitModal(); return
  }
  const f = {
    id: ++folderCounter,
    name: 'Folder ' + (folders.length + 1),
    tabIds: [],
    color: null
  }
  folders.push(f)
  renderFolders()
  saveTabs()
  // Відкриваємо новостворену папку щоб користувач одразу міг змінити маркер/перейменувати
  const anchor = foldersBar.querySelector('.folder[data-fid="' + f.id + '"]')
  if (anchor) openFolderPopover(f.id, anchor)
}

// ---- Auto-fold when visible tabs reach AUTO_FOLDER_AT (10) ----
function autoFoldIfNeeded () {
  if (suppressOverflowCheck || __restoring) return
  // Враховуємо тільки tabs які зараз "на барі" (не в папках) і не закріплені
  const onBar = tabs.filter(t =>
    !folders.some(f => f.tabIds.includes(t.id)) && !t.pinned
  )
  if (onBar.length < AUTO_FOLDER_AT) return
  if (folders.length >= FOLDER_LIMIT || !foldersHaveRoomForOne()) {
    showLimitModal(); return
  }
  // Згортаємо рівно перші AUTO_FOLDER_AT вкладок у нову папку
  const toCollapse = onBar.slice(0, AUTO_FOLDER_AT)
  const folder = {
    id: ++folderCounter,
    name: 'Folder ' + (folders.length + 1),
    tabIds: toCollapse.map(t => t.id),
    color: null
  }
  folders.push(folder)
  toCollapse.forEach(t => { t.tabEl.style.display = 'none' })
  // Якщо активна вкладка опинилась у папці — переключаємось на сусідню видиму
  if (toCollapse.some(t => t.id === activeTabId)) {
    const stillVisible = tabs.find(t =>
      !folders.some(f => f.tabIds.includes(t.id)) && t.id !== activeTabId
    )
    if (stillVisible) activateTab(stillVisible.id)
  }
  renderFolders()
  updateFoldersLayout()
  saveTabs()
}

// Auto-fold check на створення/закриття вкладки
const __origScheduleOverflowCheck = scheduleOverflowCheck
scheduleOverflowCheck = function () {
  __origScheduleOverflowCheck.apply(this, arguments)
  try { autoFoldIfNeeded() } catch (e) { console.error('[autofold]', e) }
}

window.addEventListener('resize', () => {
  // popover: пересунути або закрити при зміні розміру
  if (openFolderId) {
    const a = foldersBar.querySelector('.folder[data-fid="' + openFolderId + '"]')
    if (a) openFolderPopover(openFolderId, a)
  }
})


// ================================================================
//  SPLIT VIEW (multitasking)
// ================================================================
;(function setupSplitView () {
  const splitBtn      = document.getElementById('split-btn')
  const picker        = document.getElementById('split-picker')
  const selectA       = document.getElementById('split-select-a')
  const selectB       = document.getElementById('split-select-b')
  const orientBtn     = document.getElementById('split-orient-btn')
  const cancelBtn     = document.getElementById('split-cancel')
  const applyBtn      = document.getElementById('split-apply')
  const slotA         = document.getElementById('split-slot-a')
  const slotB         = document.getElementById('split-slot-b')
  const divider       = document.getElementById('split-divider')
  const wvContainer   = document.getElementById('webview-container')

  if (!splitBtn || !picker) { console.warn('[split] missing dom'); return }

  // State
  const state = {
    active: false,
    orientation: 'horizontal', // or 'vertical'
    tabIdA: null,
    tabIdB: null,
    ratio: 0.5,
    focused: 'A',
    pickerOrientation: 'horizontal'
  }

  // Inject per-slot close buttons
  function ensureCloseBtn (slot, which) {
    if (slot.querySelector('.split-slot-close')) return
    const btn = document.createElement('button')
    btn.className = 'split-slot-close'
    btn.type = 'button'
    btn.innerHTML = '×'
    btn.title = 'Close this pane'
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      exitSplit(which) // keep the OTHER pane as the active full tab
    })
    slot.appendChild(btn)
  }
  ensureCloseBtn(slotA, 'A')
  ensureCloseBtn(slotB, 'B')

  function tabsListForPicker () {
    return tabs.map(t => ({
      id: t.id,
      title: (t.lastTitle || (t.tabEl && t.tabEl.querySelector('.tab-title')?.textContent) || 'Tab ' + t.id).slice(0, 40)
    }))
  }

  function fillSelects () {
    const list = tabsListForPicker()
    const build = (sel, preferId) => {
      sel.innerHTML = ''
      list.forEach(it => {
        const opt = document.createElement('option')
        opt.value = String(it.id)
        opt.textContent = it.title
        sel.appendChild(opt)
      })
      if (preferId != null && list.some(x => x.id === preferId)) sel.value = String(preferId)
    }
    build(selectA, activeTabId)
    // pick a different tab for B by default
    const other = list.find(x => x.id !== Number(selectA.value))
    build(selectB, other ? other.id : activeTabId)
  }

  function openPicker () {
    if (state.active) {
      // toggle off when already in split
      exitSplit()
      return
    }
    if (tabs.length < 2) {
      // need at least 2 tabs to split
      try { showLimitModalLite && showLimitModalLite() } catch(_){}
      // simple fallback: shake the icon
      splitBtn.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }],
        { duration: 220 }
      )
      return
    }
    state.pickerOrientation = state.orientation
    document.body.classList.toggle('split-vertical', state.pickerOrientation === 'vertical')
    fillSelects()
    picker.hidden = false
    setTimeout(() => {
      document.addEventListener('mousedown', onDocMouseDown, { once: false })
    }, 0)
  }
  function closePicker () {
    picker.hidden = true
    document.removeEventListener('mousedown', onDocMouseDown)
    // restore body class to actual state
    document.body.classList.toggle('split-vertical', state.orientation === 'vertical' && state.active)
  }
  function onDocMouseDown (e) {
    if (picker.hidden) return
    if (picker.contains(e.target) || splitBtn.contains(e.target)) return
    closePicker()
  }

  orientBtn.addEventListener('click', () => {
    state.pickerOrientation = state.pickerOrientation === 'horizontal' ? 'vertical' : 'horizontal'
    document.body.classList.toggle('split-vertical', state.pickerOrientation === 'vertical')
  })

  cancelBtn.addEventListener('click', closePicker)

  applyBtn.addEventListener('click', () => {
    const idA = Number(selectA.value)
    const idB = Number(selectB.value)
    if (!idA || !idB) return
    if (idA === idB) {
      selectB.style.borderColor = 'rgba(220,38,38,0.7)'
      setTimeout(() => { selectB.style.borderColor = '' }, 900)
      return
    }
    enterSplit(idA, idB, state.pickerOrientation)
    closePicker()
  })

  splitBtn.addEventListener('click', openPicker)

  // ------- Enter / exit split -------
  function enterSplit (idA, idB, orientation) {
    const tA = tabs.find(t => t.id === idA)
    const tB = tabs.find(t => t.id === idB)
    if (!tA || !tB) return

    state.active = true
    state.orientation = orientation
    state.tabIdA = idA
    state.tabIdB = idB
    state.focused = 'A'
    state.ratio = 0.5

    document.body.classList.add('split-active')
    document.body.classList.toggle('split-vertical', orientation === 'vertical')
    splitBtn.classList.add('active')

    // hide ALL webviews first, clear any pending hide timers / fade classes
    tabs.forEach(t => {
      if (t.__hideTimer) { clearTimeout(t.__hideTimer); t.__hideTimer = null }
      t.webview.classList.remove('wv-fade-in', 'wv-fade-out')
      t.webview.style.zIndex = ''
      t.webview.style.display = 'none'
    })

    // move webviews into slots
    slotA.appendChild(tA.webview)
    slotB.appendChild(tB.webview)
    tA.webview.style.display = 'flex'
    tB.webview.style.display = 'flex'

    // mark both tabs as active in the strip
    tabs.forEach(t => t.tabEl.classList.toggle('active', t.id === idA || t.id === idB))
    activeTabId = idA
    setSlotFocus('A')

    applyRatio()
    saveSplit()
  }

  function exitSplit (closeWhich) {
    if (!state.active) return
    const idA = state.tabIdA
    const idB = state.tabIdB
    const tA = tabs.find(t => t.id === idA)
    const tB = tabs.find(t => t.id === idB)

    // Move webviews back to main container as absolute layers
    if (tA) { wvContainer.appendChild(tA.webview); tA.webview.style.display = 'none' }
    if (tB) { wvContainer.appendChild(tB.webview); tB.webview.style.display = 'none' }
    // ensure slot close buttons remain in slots
    ensureCloseBtn(slotA, 'A'); ensureCloseBtn(slotB, 'B')

    document.body.classList.remove('split-active', 'split-vertical')
    splitBtn.classList.remove('active')
    slotA.classList.remove('focused')
    slotB.classList.remove('focused')

    state.active = false
    state.tabIdA = null
    state.tabIdB = null

    // Decide which tab becomes active
    let nextId
    if (closeWhich === 'A')      nextId = idB || idA
    else if (closeWhich === 'B') nextId = idA || idB
    else                          nextId = activeTabId || idA

    if (nextId) {
      // force re-activation via existing logic
      activeTabId = null
      activateTab(nextId)
    }
    saveSplit()
  }

  // expose for outside (close from tab strip etc)
  window.__exitSplitView = exitSplit
  window.__isSplitActive = () => state.active
  window.__splitTabIds   = () => [state.tabIdA, state.tabIdB]

  // ------- Slot focus -------
  function setSlotFocus (which) {
    state.focused = which
    slotA.classList.toggle('focused', which === 'A')
    slotB.classList.toggle('focused', which === 'B')
    const id = which === 'A' ? state.tabIdA : state.tabIdB
    if (id) {
      activeTabId = id
      const t = tabs.find(x => x.id === id)
      if (t) {
        try {
          const u = t.webview.getURL ? t.webview.getURL() : ''
          const url = document.getElementById('url')
          if (url) url.value = u && !u.startsWith('file://') ? u : ''
        } catch(_) {}
      }
    }
  }
  slotA.addEventListener('mousedown', () => state.active && setSlotFocus('A'), true)
  slotB.addEventListener('mousedown', () => state.active && setSlotFocus('B'), true)

  // ------- Divider drag -------
  function applyRatio () {
    const r = Math.min(0.85, Math.max(0.15, state.ratio))
    if (state.orientation === 'horizontal') {
      slotA.style.flex = `${r} 1 0`
      slotB.style.flex = `${1 - r} 1 0`
    } else {
      slotA.style.flex = `${r} 1 0`
      slotB.style.flex = `${1 - r} 1 0`
    }
  }

  let dragging = false
  divider.addEventListener('mousedown', (e) => {
    if (!state.active) return
    dragging = true
    e.preventDefault()
    document.body.style.userSelect = 'none'
    document.body.style.cursor = state.orientation === 'horizontal' ? 'col-resize' : 'row-resize'
    // shield: cover webviews so iframe doesn't eat events
    const shield = document.createElement('div')
    shield.id = '__split-shield'
    shield.style.cssText = 'position:fixed;inset:0;z-index:99998;cursor:inherit;'
    document.body.appendChild(shield)
  })
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return
    const rect = wvContainer.getBoundingClientRect()
    let r
    if (state.orientation === 'horizontal') r = (e.clientX - rect.left) / rect.width
    else                                     r = (e.clientY - rect.top)  / rect.height
    state.ratio = r
    applyRatio()
  })
  window.addEventListener('mouseup', () => {
    if (!dragging) return
    dragging = false
    document.body.style.userSelect = ''
    document.body.style.cursor = ''
    const sh = document.getElementById('__split-shield')
    if (sh) sh.remove()
    saveSplit()
  })

  // ------- Patch activateTab so split-mode behaves correctly -------
  const __origActivateTab = activateTab
  window.activateTab = function (id) {
    if (state.active) {
      // If clicked tab is one of the split panes -> just refocus that slot
      if (id === state.tabIdA) { setSlotFocus('A'); return }
      if (id === state.tabIdB) { setSlotFocus('B'); return }
      // Clicked a different tab while in split: replace the focused slot with it
      const which = state.focused === 'B' ? 'B' : 'A'
      const slot  = which === 'A' ? slotA : slotB
      const oldId = which === 'A' ? state.tabIdA : state.tabIdB
      const oldTab = tabs.find(t => t.id === oldId)
      const newTab = tabs.find(t => t.id === id)
      if (!newTab) return
      if (oldTab) { wvContainer.appendChild(oldTab.webview); oldTab.webview.style.display = 'none' }
      ensureCloseBtn(slot, which)
      slot.appendChild(newTab.webview)
      newTab.webview.style.display = 'flex'
      if (which === 'A') state.tabIdA = id; else state.tabIdB = id
      // update tab strip active markers
      tabs.forEach(t => t.tabEl.classList.toggle('active', t.id === state.tabIdA || t.id === state.tabIdB))
      activeTabId = id
      setSlotFocus(which)
      saveSplit()
      return
    }
    return __origActivateTab.apply(this, arguments)
  }
  // also expose top-level so other code referencing activateTab keeps working
  activateTab = window.activateTab

  // ------- Patch closeTab so closing a split tab exits cleanly -------
  const __origCloseTab = closeTab
  window.closeTab = function (id) {
    if (state.active && (id === state.tabIdA || id === state.tabIdB)) {
      const which = id === state.tabIdA ? 'A' : 'B'
      exitSplit(which)
    }
    return __origCloseTab.apply(this, arguments)
  }
  closeTab = window.closeTab

  // ------- Persistence -------
  function saveSplit () {
    try {
      localStorage.setItem('bee-split', JSON.stringify({
        active: state.active,
        orientation: state.orientation,
        tabIdA: state.tabIdA,
        tabIdB: state.tabIdB,
        ratio: state.ratio,
        focused: state.focused
      }))
    } catch(_) {}
  }
  function restoreSplit () {
    // INTENTIONALLY DISABLED — split-view має включатись лише вручну користувачем,
    // а не автоматично при старті браузера. Залишаємо лише чистку битих ключів.
    try { localStorage.removeItem('bee-split') } catch(_) {}
  }

  // Hook URL bar / back / forward / reload to focused split pane
  // The original handlers use `tabs.find(t => t.id === activeTabId)` — since
  // we update activeTabId on slot focus, those keep working automatically.

  // Close picker on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !picker.hidden) closePicker()
  })

  // Try to restore split after initial bootstrap
  if (document.readyState === 'complete') restoreSplit()
  else window.addEventListener('load', restoreSplit)
})()


// =============================================================
//   ADDITIONS:  sounds · welcome · master-password · mouse nav
//               · compact tabs/folders on resize
// =============================================================

// ---------- 1. Soft lo-fi UI sounds (Web Audio, no asset files) ----------
//  Дизайн: дуже короткі, м'які, без різких атак. Filtered sine + lowpass +
//  експоненційний fade. Жодних високочастотних "пілікань".
let __audioCtx = null
function getAudioCtx () {
  if (__audioCtx) return __audioCtx
  try {
    const C = window.AudioContext || window.webkitAudioContext
    if (!C) return null
    __audioCtx = new C()
  } catch (_) { return null }
  return __audioCtx
}
// Спільний "м'який" пресет: sine → lowpass → gain → destination.
function _softTone ({ from, to, dur, peak = 0.07, type = 'sine', cutoff = 1800, slide = 'exp' }) {
  const ctx = getAudioCtx()
  if (!ctx) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  const o   = ctx.createOscillator()
  const g   = ctx.createGain()
  const lp  = ctx.createBiquadFilter()
  lp.type = 'lowpass'; lp.frequency.value = cutoff; lp.Q.value = 0.4
  o.type = type
  o.connect(lp); lp.connect(g); g.connect(ctx.destination)
  const now = ctx.currentTime
  o.frequency.setValueAtTime(from, now)
  if (slide === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(40, to), now + dur)
  else                 o.frequency.linearRampToValueAtTime(to, now + dur)
  // smooth attack / long-ish exp release
  g.gain.setValueAtTime(0.0001, now)
  g.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.025, dur * 0.25))
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur)
  o.start(now)
  o.stop(now + dur + 0.02)
}
function playSound (kind) {
  if (settings.soundsEnabled === false) return
  try {
    if (kind === 'open') {
      // м'який висхідний "пуф" — як крапля
      _softTone({ from: 380, to: 720, dur: 0.20, peak: 0.06, cutoff: 2200 })
    } else if (kind === 'close') {
      // м'який низхідний "тук" — глухий, без дзвону
      _softTone({ from: 520, to: 230, dur: 0.22, peak: 0.06, cutoff: 1400, type: 'triangle' })
    } else if (kind === 'hover') {
      // ледь чутне "тіп" для наведення на плитку — дуже коротке
      _softTone({ from: 620, to: 720, dur: 0.06, peak: 0.025, cutoff: 1600 })
    }
  } catch (_) {}
}
// Доступно з вкладеного home.html (renderer + webview мають окремі контексти,
// тому в home.js оголосимо власну копію — а тут лише експозиція для main UI)
window.__beePlaySound = playSound

// ---------- 2. Master password (for Passwords vault) ----------
//  We hash the password with SHA-256 (Web Crypto, available in renderer)
//  and store ONLY the hash in localStorage. No plaintext is ever persisted.
let __passwordsUnlocked = false
async function sha256Hex (s) {
  const buf = new TextEncoder().encode(s)
  const h = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('')
}
function hasMasterPassword () {
  return !!(settings.masterPwdHash && typeof settings.masterPwdHash === 'string')
}

const unlockOverlay = document.getElementById('unlock-overlay')
const unlockInput   = document.getElementById('unlock-pwd')
const unlockErr     = document.getElementById('unlock-err')
const unlockOk      = document.getElementById('unlock-ok')
const unlockCancel  = document.getElementById('unlock-cancel')
let __unlockResolve = null

function promptUnlockPasswords (onSuccess) {
  if (!unlockOverlay) { onSuccess(); return }
  __unlockResolve = onSuccess
  unlockInput.value = ''
  unlockErr.textContent = ''
  unlockOverlay.classList.add('show')
  setTimeout(() => unlockInput.focus(), 50)
}
function closeUnlock () {
  unlockOverlay.classList.remove('show')
  __unlockResolve = null
}
async function tryUnlock () {
  const v = unlockInput.value || ''
  if (!v) { unlockErr.textContent = 'Enter password'; return }
  const h = await sha256Hex(v)
  if (h === settings.masterPwdHash) {
    const cb = __unlockResolve
    closeUnlock()
    if (cb) cb()
  } else {
    unlockErr.textContent = 'Wrong password'
    unlockInput.select()
  }
}
if (unlockOk)     unlockOk.addEventListener('click', tryUnlock)
if (unlockCancel) unlockCancel.addEventListener('click', closeUnlock)
if (unlockInput)  unlockInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') tryUnlock()
  else if (e.key === 'Escape') closeUnlock()
})

// ---------- 3. First-run WELCOME overlay ----------
const welcomeOverlay = document.getElementById('welcome-overlay')
function showWelcomeIfNeeded () {
  if (settings.welcomeDone) return
  if (!welcomeOverlay) return

  const pwd1 = document.getElementById('welcome-pwd1')
  const pwd2 = document.getElementById('welcome-pwd2')
  const err  = document.getElementById('welcome-pwd-err')
  const readerSwitch = document.getElementById('welcome-reader-switch')
  const telemSwitch  = document.getElementById('welcome-telemetry-switch')
  const telemRow     = document.getElementById('welcome-telemetry-row')
  const themesWrap   = document.getElementById('welcome-themes')
  const finishBtn    = document.getElementById('welcome-finish')

  // Initial states reflect current settings
  let readerOn = settings.readerEnabled !== false
  readerSwitch.classList.toggle('on', readerOn)
  // Telemetry: default ON (opt-out на welcome). Користувач явно підтверджує
  // натисненням Get started. Якщо вимикає тут — також зберігаємо false.
  let telemetryOn = settings.telemetryEnabled !== false
  if (telemSwitch) telemSwitch.classList.toggle('on', telemetryOn)
  let chosenTheme = settings.themeMode || 'dark'
  themesWrap.querySelectorAll('.welcome-theme').forEach(el => {
    el.classList.toggle('selected', el.dataset.theme === chosenTheme)
    el.addEventListener('click', () => {
      chosenTheme = el.dataset.theme
      themesWrap.querySelectorAll('.welcome-theme').forEach(x =>
        x.classList.toggle('selected', x === el))
    })
  })
  readerSwitch.addEventListener('click', () => {
    readerOn = !readerOn
    readerSwitch.classList.toggle('on', readerOn)
  })
  if (telemSwitch) {
    const toggleTelem = () => {
      if (telemetryOn) {
        // Запит підтвердження вимкнення
        const ov = document.getElementById('telemetry-confirm-overlay')
        if (ov) {
          ov.classList.add('show')
          const ok = document.getElementById('telemetry-confirm-ok')
          const cancel = document.getElementById('telemetry-confirm-cancel')
          const onOk = () => {
            telemetryOn = false
            telemSwitch.classList.toggle('on', false)
            ov.classList.remove('show')
            ok.removeEventListener('click', onOk)
            cancel.removeEventListener('click', onCancel)
          }
          const onCancel = () => {
            ov.classList.remove('show')
            ok.removeEventListener('click', onOk)
            cancel.removeEventListener('click', onCancel)
          }
          ok.addEventListener('click', onOk)
          cancel.addEventListener('click', onCancel)
        } else {
          telemetryOn = false
          telemSwitch.classList.toggle('on', false)
        }
      } else {
        telemetryOn = true
        telemSwitch.classList.toggle('on', true)
      }
    }
    telemSwitch.addEventListener('click', toggleTelem)
  }

  finishBtn.addEventListener('click', async () => {
    err.textContent = ''
    const a = pwd1.value || ''
    const b = pwd2.value || ''
    if (a.length < 4) { err.textContent = 'Password must be at least 4 characters'; return }
    if (a !== b) { err.textContent = 'Passwords do not match'; return }
    settings.masterPwdHash = await sha256Hex(a)
    settings.readerEnabled = readerOn
    settings.themeMode = chosenTheme
    settings.telemetryEnabled = !!telemetryOn
    settings.welcomeDone = true
    saveSettings()
    // Reflect immediately
    if (typeof setReaderEnabled !== 'undefined' && setReaderEnabled)
      setReaderEnabled.checked = readerOn
    if (typeof setTheme !== 'undefined' && setTheme) setTheme.value = chosenTheme
    if (typeof setTelemetryEnabled !== 'undefined' && setTelemetryEnabled)
      setTelemetryEnabled.checked = !!telemetryOn
    if (typeof pushTelemetryStateToMain === 'function') pushTelemetryStateToMain()
    if (typeof reportStartupOnce === 'function') reportStartupOnce()
    refreshTheme()
    if (typeof updateReaderBtnVisibility === 'function') updateReaderBtnVisibility()
    welcomeOverlay.classList.remove('show')
  })

  welcomeOverlay.classList.add('show')
  setTimeout(() => pwd1.focus(), 80)
}
// Запускаємо після першого циклу bootstrap, щоб підхопилися всі обробники
setTimeout(showWelcomeIfNeeded, 50)

// ---------- 4. Master-password row in Settings ----------
// Динамічно додаємо рядок «Change master password» у settings-panel.
// ВАЖЛИВО: window.prompt()/alert() в Electron renderer повертають null /
// нічого не показують — тому тут ми використовуємо власний glassmorphism-діалог,
// аналогічний welcome/unlock overlay.
;(function injectChangeMasterRow () {
  if (!settingsPanel) return
  const list = settingsPanel.querySelector('.panel-list')
  if (!list) return
  // Modern master-password card (replaces the old plain row that fell out
  // of the overall glassmorphism aesthetic). Styled via .settings-master-card.
  const card = document.createElement('div')
  card.className = 'settings-master-card'
  card.id = 'set-master-card'
  card.innerHTML = `
    <div class="mp-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="10" width="16" height="11" rx="2.4"/>
        <path d="M8 10V7a4 4 0 0 1 8 0v3"/>
        <circle cx="12" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>
      </svg>
    </div>
    <div class="mp-text">
      <div class="mp-title">Master password</div>
      <div class="mp-sub" id="mp-card-sub"><span class="mp-status-dot" id="mp-card-dot"></span><span id="mp-card-status">Protects your Passwords vault</span></div>
    </div>
    <button class="mp-btn" id="set-change-master" type="button">Change</button>
  `
  const clearBtn = document.getElementById('set-clear-all')
  if (clearBtn && clearBtn.parentElement) {
    list.insertBefore(card, clearBtn.parentElement)
  } else {
    list.appendChild(card)
  }
  // Sync card status with current master-password state
  function syncCardStatus () {
    const dot = document.getElementById('mp-card-dot')
    const st  = document.getElementById('mp-card-status')
    const btn = document.getElementById('set-change-master')
    if (!dot || !st || !btn) return
    if (hasMasterPassword()) {
      dot.classList.remove('unset')
      st.textContent = 'Vault secured · tap Change to update'
      btn.textContent = 'Change'
    } else {
      dot.classList.add('unset')
      st.textContent = 'Not set — tap to create one'
      btn.textContent = 'Set up'
    }
  }
  syncCardStatus()
  // Expose for master-modal to refresh after save
  window.__syncMasterCardStatus = syncCardStatus

  // ---- Build modal lazily, once ----
  function buildMasterModal () {
    if (document.getElementById('master-pwd-overlay')) return
    const tpl = document.createElement('div')
    tpl.innerHTML = `
      <div class="welcome-overlay unlock" id="master-pwd-overlay">
        <div class="welcome-card" style="max-width:420px">
          <h2 class="welcome-title" id="mp-title">Change master password</h2>
          <p class="welcome-sub" id="mp-sub">Used to unlock the Passwords vault</p>
          <div class="welcome-section" id="mp-cur-row">
            <label class="welcome-label">Current password</label>
            <input type="password" class="welcome-input" id="mp-cur" autocomplete="current-password" placeholder="Current master password">
          </div>
          <div class="welcome-section">
            <label class="welcome-label">New password</label>
            <input type="password" class="welcome-input" id="mp-new1" autocomplete="new-password" placeholder="At least 4 characters">
            <input type="password" class="welcome-input" id="mp-new2" autocomplete="new-password" placeholder="Repeat new password">
            <div class="welcome-error" id="mp-err"></div>
          </div>
          <div class="welcome-actions">
            <button class="welcome-btn" id="mp-cancel">Cancel</button>
            <button class="welcome-btn welcome-btn-primary" id="mp-ok">Save</button>
          </div>
        </div>
      </div>`
    document.body.appendChild(tpl.firstElementChild)
  }

  function openMasterModal () {
    buildMasterModal()
    const overlay = document.getElementById('master-pwd-overlay')
    const cur     = document.getElementById('mp-cur')
    const n1      = document.getElementById('mp-new1')
    const n2      = document.getElementById('mp-new2')
    const err     = document.getElementById('mp-err')
    const ok      = document.getElementById('mp-ok')
    const cancel  = document.getElementById('mp-cancel')
    const curRow  = document.getElementById('mp-cur-row')
    const title   = document.getElementById('mp-title')

    const isFirst = !hasMasterPassword()
    curRow.style.display = isFirst ? 'none' : ''
    title.textContent = isFirst ? 'Set master password' : 'Change master password'
    cur.value = ''; n1.value = ''; n2.value = ''; err.textContent = ''

    overlay.classList.add('show')
    setTimeout(() => (isFirst ? n1 : cur).focus(), 60)

    function close () {
      overlay.classList.remove('show')
      ok.removeEventListener('click', save)
      cancel.removeEventListener('click', close)
      overlay.removeEventListener('click', onBg)
      document.removeEventListener('keydown', onKey)
    }
    function onBg (e) { if (e.target === overlay) close() }
    function onKey (e) {
      if (e.key === 'Escape') close()
      else if (e.key === 'Enter') save()
    }
    async function save () {
      err.textContent = ''
      if (!isFirst) {
        const h = await sha256Hex(cur.value || '')
        if (h !== settings.masterPwdHash) { err.textContent = 'Wrong current password'; cur.select(); return }
      }
      const a = n1.value || ''
      const b = n2.value || ''
      if (a.length < 4) { err.textContent = 'New password must be at least 4 characters'; return }
      if (a !== b) { err.textContent = 'Passwords do not match'; return }
      settings.masterPwdHash = await sha256Hex(a)
      saveSettings()
      __passwordsUnlocked = false
      // refresh modern master-password card status (if present)
      try { window.__syncMasterCardStatus && window.__syncMasterCardStatus() } catch (_) {}
      // ненав'язливе підтвердження — підмінюємо текст підпису на 1.5с
      const sub = document.getElementById('mp-sub')
      const old = sub.textContent
      sub.textContent = '✓ Master password updated'
      sub.style.color = 'rgba(34,197,94,0.95)'
      setTimeout(() => { sub.textContent = old; sub.style.color = ''; close() }, 900)
    }
    ok.addEventListener('click', save)
    cancel.addEventListener('click', close)
    overlay.addEventListener('click', onBg)
    document.addEventListener('keydown', onKey)
  }

  document.getElementById('set-change-master').addEventListener('click', openMasterModal)
})()

// ---------- 5. Mouse side-buttons (back/forward) on webviews ----------
//  In Electron, app-region buttons 4/5 fire 'mouseup' with button values 3 & 4.
//  We listen on document so it works over the topbar AND inside the page.
function navigateActiveBack () {
  const t = tabs.find(t => t.id === activeTabId)
  try { if (t && t.webview && t.webview.canGoBack && t.webview.canGoBack()) t.webview.goBack() } catch (_) {}
}
function navigateActiveForward () {
  const t = tabs.find(t => t.id === activeTabId)
  try { if (t && t.webview && t.webview.canGoForward && t.webview.canGoForward()) t.webview.goForward() } catch (_) {}
}
window.addEventListener('mouseup', e => {
  // Browsers commonly map: 3 = back, 4 = forward
  if (e.button === 3) { e.preventDefault(); navigateActiveBack() }
  else if (e.button === 4) { e.preventDefault(); navigateActiveForward() }
}, true)
window.addEventListener('auxclick', e => {
  if (e.button === 3) { e.preventDefault(); navigateActiveBack() }
  else if (e.button === 4) { e.preventDefault(); navigateActiveForward() }
}, true)
// Some Electron builds fire X1/X2 only as mousedown — eat default scroll-back too
window.addEventListener('mousedown', e => {
  if (e.button === 3 || e.button === 4) e.preventDefault()
}, true)

// ---------- 6. Compact folders + resize hook ----------
//  Логіка compact для самих ВКЛАДОК тепер живе в checkAndCollapseOverflow:
//  спершу пробує перевести всі вкладки в favicon-only режим, і лише якщо
//  цього недостатньо — згортає в папку. Це означає що компактний UI не
//  ламається при зменшенні вікна.
//  Тут лишаємо тільки compact для FOLDERS-bar, коли він впирається в drag-handle.
function applyFoldersCompactLayout () {
  if (!foldersBar || !dragHandle) return
  const handleR = dragHandle.getBoundingClientRect()
  const folderEls = foldersBar.querySelectorAll('.folder')
  if (!folderEls.length) return
  // Зняти compact, щоб переоцінити
  folderEls.forEach(el => el.classList.remove('compact'))
  const fr = foldersBar.getBoundingClientRect()
  if (fr.left <= handleR.right + 6) {
    folderEls.forEach(el => el.classList.add('compact'))
  }
}
// Розширюємо існуючий scheduleOverflowCheck, додаючи перевірку папок ПІСЛЯ
// основного циклу.
const __origSched2 = scheduleOverflowCheck
scheduleOverflowCheck = function () {
  __origSched2()
  requestAnimationFrame(applyFoldersCompactLayout)
}
window.addEventListener('resize', () => scheduleOverflowCheck())
setTimeout(() => scheduleOverflowCheck(), 100)


// =============================================================
//   DONATE · TYPING SOUND · SOUND TOGGLES · HAMBURGER OVERFLOW
//   (feature additions — 2026)
// =============================================================

// ---------- A. Donate URL (customize here) ----------
//
// ╔══════════════════════════════════════════════════════════╗
// ║  CONFIGURE YOUR "BUY ME A COFFEE" LINK BELOW             ║
// ║                                                          ║
// ║  Replace the username at the end of the URL with your    ║
// ║  own bmc page, e.g. 'https://buymeacoffee.com/yourname'. ║
// ║  You can also swap it for Patreon / Ko-fi / PayPal.me —  ║
// ║  the button just opens this URL in the user's browser.   ║
// ╚══════════════════════════════════════════════════════════╝
const DONATE_URL = 'https://send.monobank.ua/jar/6Z3d45oUut'

function openDonate () {
  try { shell.openExternal(DONATE_URL) } catch (e) {
    // Fallback: open inside the browser as a new tab
    try { createTab(DONATE_URL) } catch (_) {}
  }
}

// Wire up the settings donate card
;(function wireDonateCard () {
  const card = document.getElementById('set-donate-card')
  if (!card) return
  card.addEventListener('click', openDonate)
  card.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDonate() }
  })
})()

// Wire up the welcome-screen donate pill
;(function wireWelcomeDonate () {
  const b = document.getElementById('welcome-donate')
  if (!b) return
  b.addEventListener('click', openDonate)
  b.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDonate() }
  })
})()


// ---------- B. Typing sound (soft/quiet, Web Audio, no assets) ----------
//
// Very short, low-volume, filtered "tick" on each keystroke in any editable
// field (URL bar, settings inputs, welcome modal, master-password modal, etc.).
// We relay the setting to home.html so the home search bar plays the same sound.
//
// Controlled by: settings.typingSoundEnabled (default ON, can be toggled in
// Settings → "Typing sound").
let __lastType = 0
function playTypeTone () {
  if (settings.typingSoundEnabled === false) return
  if (settings.soundsEnabled === false) return // master sound switch
  const now = performance.now()
  // Throttle bursts (autorepeat, fast typers) so we never feel spammy
  if (now - __lastType < 22) return
  __lastType = now
  const ctx = getAudioCtx()
  if (!ctx) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  try {
    const o  = ctx.createOscillator()
    const g  = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.35
    // tiny jitter in pitch so repeated keys don't feel mechanical
    const base = 780 + (Math.random() * 60 - 30)
    o.type = 'sine'
    o.connect(lp); lp.connect(g); g.connect(ctx.destination)
    const t = ctx.currentTime
    o.frequency.setValueAtTime(base, t)
    o.frequency.exponentialRampToValueAtTime(base * 0.75, t + 0.035)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.018, t + 0.006) // very low peak
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
    o.start(t); o.stop(t + 0.06)
  } catch (_) {}
}
// Decide if the key event should trigger a typing sound (skip modifiers, etc.)
function __shouldTypeTone (e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  // Only react on actual editable targets in THIS document (renderer UI only;
  // webview contents have their own context and handle their own typing sfx)
  const t = e.target
  if (!t) return false
  const tag = (t.tagName || '').toLowerCase()
  const editable = t.isContentEditable
  if (!editable && tag !== 'input' && tag !== 'textarea') return false
  if (tag === 'input') {
    const ty = (t.type || 'text').toLowerCase()
    // Skip non-textual inputs (range, checkbox, radio, color, file, etc.)
    if (!['text', 'search', 'password', 'email', 'url', 'tel', 'number', 'time'].includes(ty)) return false
  }
  const k = e.key
  if (!k) return false
  // Printable single-character keys + Backspace/Delete/Enter/Space/Tab
  if (k.length === 1) return true
  if (['Backspace', 'Delete', 'Enter', 'Tab'].includes(k)) return true
  return false
}
document.addEventListener('keydown', e => {
  if (__shouldTypeTone(e)) playTypeTone()
}, true)

// Relay typing-sound setting into the home.html webview so the home search
// input plays the same muted clicks. We re-push on every home load.
function pushTypingSettingToHome (wv) {
  if (!wv || !wv.executeJavaScript) return
  try {
    wv.executeJavaScript(
      'window.__setTypingSoundEnabled && window.__setTypingSoundEnabled(' +
      (settings.typingSoundEnabled !== false) + ');' +
      'window.__setSoundsEnabled && window.__setSoundsEnabled(' +
      (settings.soundsEnabled !== false) + ');'
    ).catch(() => {})
  } catch (_) {}
}
// Hook into every webview's did-finish-load if it is the homepage
document.addEventListener('DOMContentLoaded', () => {
  // no-op: real hookup happens below via MutationObserver since createTab
  // adds webviews dynamically; but we catch existing via interval for safety.
})


// ---------- C. Sound & Typing-sound settings toggles ----------
;(function wireSoundToggles () {
  const s = document.getElementById('set-sounds-enabled')
  const t = document.getElementById('set-typing-sound')
  if (s) {
    s.checked = settings.soundsEnabled !== false
    s.addEventListener('change', () => {
      settings.soundsEnabled = s.checked
      saveSettings()
      // Also push to any home webviews for hover sounds
      tabs.forEach(tab => {
        if (tab && tab.webview && tab.webview.getURL && tab.webview.getURL().includes('home.html')) {
          pushTypingSettingToHome(tab.webview)
        }
      })
    })
  }
  if (t) {
    t.checked = settings.typingSoundEnabled !== false
    t.addEventListener('change', () => {
      settings.typingSoundEnabled = t.checked
      saveSettings()
      tabs.forEach(tab => {
        if (tab && tab.webview && tab.webview.getURL && tab.webview.getURL().includes('home.html')) {
          pushTypingSettingToHome(tab.webview)
        }
      })
    })
  }
})()

// Extend the existing did-finish-load hook: whenever a homepage finishes
// loading, also push current typing-sound / sounds-enabled state.
;(function patchHomeHook () {
  // Wrap createTab? Simpler: listen globally for did-finish-load via event delegation.
  // Electron <webview> events don't bubble to document, so we observe the
  // webview-container for added webviews and attach the listener once.
  const container = document.getElementById('webview-container')
  if (!container) return
  function attach (wv) {
    if (!wv || wv.__typingHook) return
    wv.__typingHook = true
    wv.addEventListener('did-finish-load', () => {
      try {
        if (wv.getURL && wv.getURL().includes('home.html')) {
          pushTypingSettingToHome(wv)
          // Push current media state (recompute will broadcast)
          try { recomputeActiveMedia() } catch (_) {}
        }
      } catch (_) {}
    })
  }
  // Attach to any current webviews
  container.querySelectorAll('webview').forEach(attach)
  // Observe new webview additions
  const mo = new MutationObserver(muts => {
    muts.forEach(m => {
      m.addedNodes.forEach(n => {
        if (n.tagName === 'WEBVIEW') attach(n)
        else if (n.querySelectorAll) n.querySelectorAll('webview').forEach(attach)
      })
    })
  })
  mo.observe(container, { childList: true, subtree: true })
})()


// ---------- D. Hamburger overflow (narrow window) ----------
//
// When the window is too narrow for the tab strip + folders bar to coexist
// with the drag-handle, we hide them entirely (body.narrow-tabs) and expose
// a hamburger button that opens a dropdown menu listing all tabs and folders.
// This guarantees the drag-handle always stays usable (requirement: only the
// drag-handle should move the window, tabs/folders must never overlap it).
const TAB_OVERFLOW_BTN   = document.getElementById('tab-overflow-btn')
let   __tabOverflowMenu  = null
let   __tabOverflowOpen  = false

function ensureTabOverflowMenu () {
  if (__tabOverflowMenu) return __tabOverflowMenu
  const el = document.createElement('div')
  el.className = 'tab-overflow-menu'
  el.id = 'tab-overflow-menu'
  document.body.appendChild(el)
  __tabOverflowMenu = el
  // Click-outside closes
  document.addEventListener('mousedown', (e) => {
    if (!__tabOverflowOpen) return
    if (!el.contains(e.target) && e.target !== TAB_OVERFLOW_BTN &&
        !TAB_OVERFLOW_BTN.contains(e.target)) {
      closeTabOverflow()
    }
  }, true)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && __tabOverflowOpen) closeTabOverflow()
  })
  return el
}

function renderTabOverflowMenu () {
  const el = ensureTabOverflowMenu()
  el.innerHTML = ''
  // --- TABS on bar (not in folders) ---
  const inFolders = new Set()
  folders.forEach(f => f.tabIds.forEach(id => inFolders.add(id)))
  const barTabs = tabs.filter(t => !inFolders.has(t.id))
  if (barTabs.length) {
    const title = document.createElement('div')
    title.className = 'tof-section-title'
    title.textContent = 'Tabs'
    el.appendChild(title)
    barTabs.forEach(t => {
      const row = document.createElement('div')
      row.className = 'tof-item' + (t.id === activeTabId ? ' active' : '')
      const fav = t.tabEl.querySelector('.tab-favicon')
      const favSrc = fav && fav.src && !fav.classList.contains('hidden') ? fav.src : ''
      const name = (t.lastTitle || t.tabEl.querySelector('.tab-title')?.textContent || 'New Tab')
      row.innerHTML = (favSrc
        ? '<img class="tof-favicon" src="' + favSrc.replace(/"/g, '&quot;') + '" onerror="this.style.opacity=.2">'
        : '<span class="tof-favicon" style="background:rgba(255,255,255,.1);border-radius:3px"></span>') +
        '<span class="tof-title"></span>' +
        '<span class="tof-close" title="Close tab">×</span>'
      row.querySelector('.tof-title').textContent = name
      row.addEventListener('click', (ev) => {
        if (ev.target.classList.contains('tof-close')) {
          ev.stopPropagation(); closeTab(t.id); renderTabOverflowMenu(); return
        }
        activateTab(t.id); closeTabOverflow()
      })
      el.appendChild(row)
    })
  }
  // --- FOLDERS ---
  if (folders.length) {
    const title = document.createElement('div')
    title.className = 'tof-section-title'
    title.textContent = 'Folders'
    el.appendChild(title)
    folders.forEach(f => {
      const head = document.createElement('div')
      head.className = 'tof-folder'
      head.innerHTML =
        '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5a2 2 0 0 1 2-2h3.4a2 2 0 0 1 1.42.59l1.18 1.18a2 2 0 0 0 1.42.59H18a2 2 0 0 1 2 2v8.64a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5z"/></svg>' +
        '<span class="tof-title"></span>' +
        '<span class="tof-folder-chev">›</span>'
      head.querySelector('.tof-title').textContent = f.name + ' · ' + f.tabIds.length
      const group = document.createElement('div')
      group.className = 'tof-folder-group'
      f.tabIds.forEach(tid => {
        const t = tabs.find(x => x.id === tid)
        if (!t) return
        const row = document.createElement('div')
        row.className = 'tof-item' + (t.id === activeTabId ? ' active' : '')
        const fav = t.tabEl.querySelector('.tab-favicon')
        const favSrc = fav && fav.src && !fav.classList.contains('hidden') ? fav.src : ''
        const name = t.lastTitle || 'Tab'
        row.innerHTML = (favSrc
          ? '<img class="tof-favicon" src="' + favSrc.replace(/"/g, '&quot;') + '" onerror="this.style.opacity=.2">'
          : '<span class="tof-favicon" style="background:rgba(255,255,255,.1);border-radius:3px"></span>') +
          '<span class="tof-title"></span>'
        row.querySelector('.tof-title').textContent = name
        row.addEventListener('click', () => {
          // When user activates a tab inside a folder from the hamburger menu,
          // surface it to the bar like folder popover does (same UX).
          try {
            // Temporarily unfold this tab so activateTab finds a visible tab el
            t.tabEl.style.display = ''
          } catch (_) {}
          activateTab(t.id)
          closeTabOverflow()
        })
        group.appendChild(row)
      })
      head.addEventListener('click', () => {
        head.classList.toggle('open')
        group.classList.toggle('open')
      })
      el.appendChild(head)
      el.appendChild(group)
    })
  }
  if (!barTabs.length && !folders.length) {
    const empty = document.createElement('div')
    empty.className = 'tof-empty'
    empty.textContent = 'No tabs open'
    el.appendChild(empty)
  }
}
function openTabOverflow () {
  renderTabOverflowMenu()
  ensureTabOverflowMenu().classList.add('show')
  __tabOverflowOpen = true
}
function closeTabOverflow () {
  if (!__tabOverflowMenu) return
  __tabOverflowMenu.classList.remove('show')
  __tabOverflowOpen = false
}
function toggleTabOverflow () {
  if (__tabOverflowOpen) closeTabOverflow(); else openTabOverflow()
}
if (TAB_OVERFLOW_BTN) {
  TAB_OVERFLOW_BTN.addEventListener('click', (e) => {
    e.stopPropagation(); toggleTabOverflow()
  })
}
// При вузькому вікні (<=1280px) вкладки+папки ЛИШАЮТЬСЯ видимими, але стають
// компактними (favicon-only у вкладок, без назв у папок). Додатково
// застосовуємо ліміт "максимум 4 папки на bar" і показуємо ☰ для доступу
// до всіх прихованих папок і повних назв вкладок.
const NARROW_THRESHOLD_PX = 1280
function applyNarrowMode () {
  const narrow = window.innerWidth <= NARROW_THRESHOLD_PX
  document.body.classList.toggle('narrow-tabs', narrow)
  if (narrow) {
    // Форсовано робимо всі непіновані вкладки компактними
    tabs.forEach(t => {
      if (!t.pinned && t.tabEl) t.tabEl.classList.add('compact')
    })
    // Папки — додати compact-клас для sync зі стилем
    if (foldersBar) {
      foldersBar.querySelectorAll('.folder').forEach(el => el.classList.add('compact'))
    }
  } else {
    // Повертаємо керування compact-режимом до звичайної логіки overflow
    scheduleOverflowCheck()
  }
  // Застосувати ліміт 4 папки незалежно від ширини вікна
  applyFoldersBarLimit()
  // Якщо відкрите overflow-меню — оновити
  if (__tabOverflowOpen) renderTabOverflowMenu()
}
window.addEventListener('resize', applyNarrowMode)
applyNarrowMode()
