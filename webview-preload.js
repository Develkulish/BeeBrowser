// ============================================================
//  webview-preload.js — INLINED combined preload (PiP + DevTools + Reader)
//  Все вшито інлайном, бо у webview sandbox require('fs') недоступний.
// ============================================================

// ===== PiP preload =====
// ============================================================
//  PiP preload — запускається у КОЖНІЙ вкладці перед сторінкою
// ============================================================

(() => {
  if (window.__pipInjected) return
  window.__pipInjected = true

  // Trusted Types fallback (YouTube CSP). Має існувати ще до будь-якого innerHTML.
  try {
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
      if (!window.trustedTypes.defaultPolicy) {
        window.trustedTypes.createPolicy('default', {
          createHTML: (s) => s,
          createScript: (s) => s,
          createScriptURL: (s) => s
        })
      }
    }
  } catch (_) {}


  // Ретранслюємо клік по сторінці у головний renderer,
  // щоб закривати спливаючі меню браузера.
  try {
    const { ipcRenderer } = require('electron')
    document.addEventListener('mousedown', () => {
      try { ipcRenderer.sendToHost('webview-click') } catch (_) {}
    }, true)
  } catch (_) {}

  try {
    const chromeVersion = (typeof process !== 'undefined' && process.versions && process.versions.chrome) || '140.0.0.0'
    const chromeMajor = String(chromeVersion).split('.')[0]
    const brands = [
      { brand: 'Chromium', version: chromeMajor },
      { brand: 'Google Chrome', version: chromeMajor },
      { brand: 'Not-A.Brand', version: '99' }
    ]
    const chromeShim = { runtime: {}, app: {} }
    const uaData = {
      brands,
      mobile: false,
      platform: 'Windows',
      getHighEntropyValues: async (hints = []) => {
        const values = {
          architecture: 'x86',
          bitness: '64',
          mobile: false,
          model: '',
          platform: 'Windows',
          platformVersion: '10.0.0',
          uaFullVersion: chromeVersion,
          wow64: false,
          fullVersionList: brands.map((item) => ({ ...item, version: item.version === chromeMajor ? chromeVersion : item.version }))
        }
        return hints.reduce((acc, key) => {
          if (key in values) acc[key] = values[key]
          return acc
        }, {})
      }
    }

    Object.defineProperty(navigator, 'webdriver', {
      configurable: true,
      get: () => undefined
    })
    Object.defineProperty(navigator, 'userAgentData', {
      configurable: true,
      get: () => uaData
    })
    Object.defineProperty(window, 'chrome', {
      configurable: true,
      get: () => chromeShim
    })

    // Google перевіряє ці поля для виявлення "не-браузерів" (Electron, headless).
    try {
      Object.defineProperty(navigator, 'languages', {
        configurable: true,
        get: () => ['en-US', 'en']
      })
    } catch (_) {}
    try {
      Object.defineProperty(navigator, 'hardwareConcurrency', {
        configurable: true,
        get: () => 8
      })
    } catch (_) {}
    try {
      Object.defineProperty(navigator, 'deviceMemory', {
        configurable: true,
        get: () => 8
      })
    } catch (_) {}
    // Підробляємо стандартний набір PDF-плагінів справжнього Chrome.
    try {
      const pluginsArr = [
        { name: 'PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
        { name: 'Chrome PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
        { name: 'Chromium PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
        { name: 'Microsoft Edge PDF Viewer', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
        { name: 'WebKit built-in PDF', filename: 'internal-pdf-viewer', description: 'Portable Document Format' }
      ]
      Object.defineProperty(navigator, 'plugins', {
        configurable: true,
        get: () => pluginsArr
      })
      Object.defineProperty(navigator, 'mimeTypes', {
        configurable: true,
        get: () => [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' }]
      })
    } catch (_) {}
    // navigator.permissions.query повертає 'denied' для notifications в Electron => Google детектить.
    try {
      const origQuery = navigator.permissions && navigator.permissions.query
      if (origQuery) {
        navigator.permissions.query = function (parameters) {
          if (parameters && parameters.name === 'notifications') {
            return Promise.resolve({ state: Notification.permission, onchange: null })
          }
          return origQuery.call(navigator.permissions, parameters)
        }
      }
    } catch (_) {}
    // WebGL vendor / renderer для справжнього GPU.
    try {
      const getParameter = WebGLRenderingContext.prototype.getParameter
      WebGLRenderingContext.prototype.getParameter = function (param) {
        if (param === 37445) return 'Intel Inc.'
        if (param === 37446) return 'Intel(R) Iris(TM) Graphics 6100'
        return getParameter.call(this, param)
      }
      if (window.WebGL2RenderingContext) {
        const getParameter2 = WebGL2RenderingContext.prototype.getParameter
        WebGL2RenderingContext.prototype.getParameter = function (param) {
          if (param === 37445) return 'Intel Inc.'
          if (param === 37446) return 'Intel(R) Iris(TM) Graphics 6100'
          return getParameter2.call(this, param)
        }
      }
    } catch (_) {}
  } catch (_) {}

  function init () {
    const style = document.createElement('style')
    style.textContent = `
      .__pip-btn {
        position: fixed;
        z-index: 2147483647;
        width: 42px; height: 42px;
        border-radius: 10px;
        background: rgba(15,15,20,0.78);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border: 1px solid rgba(255,255,255,0.2);
        color: #fff;
        cursor: pointer;
        display: flex; align-items: center; justify-content: center;
        opacity: 0;
        transform: translateY(-4px) scale(.95);
        transition: opacity .2s ease, transform .2s ease, background .2s ease;
        pointer-events: none;
        box-shadow: 0 8px 24px rgba(0,0,0,.5);
      }
      .__pip-btn.visible { opacity: 1; transform: translateY(0) scale(1); pointer-events: auto; }
      .__pip-btn:hover { background: rgba(25,25,35,.98); transform: translateY(0) scale(1.06); }
      .__pip-btn svg { width: 22px; height: 22px; }
      .__pip-btn.active { background: rgba(80,140,255,.9); border-color: rgba(140,180,255,.7); }
    `
    document.head.appendChild(style)

    const SVG_NS = 'http://www.w3.org/2000/svg'
    function makePipSvg () {
      const svg = document.createElementNS(SVG_NS, 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '2')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('stroke-linejoin', 'round')
      const r1 = document.createElementNS(SVG_NS, 'rect')
      r1.setAttribute('x','2'); r1.setAttribute('y','4')
      r1.setAttribute('width','20'); r1.setAttribute('height','16'); r1.setAttribute('rx','2')
      const r2 = document.createElementNS(SVG_NS, 'rect')
      r2.setAttribute('x','12'); r2.setAttribute('y','12')
      r2.setAttribute('width','8'); r2.setAttribute('height','6')
      r2.setAttribute('rx','1'); r2.setAttribute('fill','currentColor')
      svg.appendChild(r1); svg.appendChild(r2)
      return svg
    }

    const tracked = new Map()

    function isVisible (video) {
      if (!video.isConnected) return false
      // YouTube/Vimeo вимикають PiP — примусово вмикаємо
      try { if (video.disablePictureInPicture) video.disablePictureInPicture = false } catch (_) {}
      try { video.removeAttribute('disablepictureinpicture') } catch (_) {}
      const r = video.getBoundingClientRect()
      if (r.width < 200 || r.height < 130) return false
      if (document.fullscreenElement && document.fullscreenElement !== video) return false
      return true
    }

    function attach (video) {
      if (tracked.has(video)) return
      if (!(video instanceof HTMLVideoElement)) return
      try { video.disablePictureInPicture = false } catch (_) {}
      try { video.removeAttribute('disablepictureinpicture') } catch (_) {}

      const btn = document.createElement('button')
      btn.className = '__pip-btn'
      btn.appendChild(makePipSvg())
      btn.title = 'Picture in Picture'
      btn.setAttribute('aria-label', 'Picture in Picture')

      btn.addEventListener('click', async (e) => {
        e.preventDefault(); e.stopPropagation()
        try {
          if (document.pictureInPictureElement === video) {
            await document.exitPictureInPicture()
            btn.classList.remove('active')
          } else {
            await video.requestPictureInPicture()
            btn.classList.add('active')
          }
        } catch (err) { console.warn('[PiP] click failed:', err) }
      }, true)

      video.addEventListener('leavepictureinpicture',
        () => btn.classList.remove('active'))
      video.addEventListener('enterpictureinpicture',
        () => btn.classList.add('active'))

      document.body.appendChild(btn)
      tracked.set(video, btn)
    }

    function scan () {
      document.querySelectorAll('video').forEach(attach)
    }

    let lastX = -1, lastY = -1, hideTimer = null

    function update () {
      let any = false
      for (const [video, btn] of tracked) {
        if (!isVisible(video)) { btn.classList.remove('visible'); continue }
        const r = video.getBoundingClientRect()
        const over = lastX >= r.left && lastX <= r.right
                  && lastY >= r.top  && lastY <= r.bottom
        btn.style.top  = Math.max(8, r.top + 12) + 'px'
        btn.style.left = (r.left + r.width - 54) + 'px'
        const bRect = btn.getBoundingClientRect()
        const overBtn = lastX >= bRect.left && lastX <= bRect.right
                     && lastY >= bRect.top  && lastY <= bRect.bottom
        if (over || overBtn) { btn.classList.add('visible'); any = true }
      }
      if (any) {
        clearTimeout(hideTimer)
        hideTimer = setTimeout(() => {
          for (const btn of tracked.values()) btn.classList.remove('visible')
        }, 2200)
      }
    }

    document.addEventListener('mousemove', (e) => {
      lastX = e.clientX; lastY = e.clientY
      update()
    }, true)
    document.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)

    scan()

    const obs = new MutationObserver((muts) => {
      let added = false
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue
          if (n.tagName === 'VIDEO') { attach(n); added = true }
          else if (n.querySelectorAll) {
            n.querySelectorAll('video').forEach((v) => { attach(v); added = true })
          }
        }
      }
      if (added) update()
    })
    obs.observe(document.documentElement, { childList: true, subtree: true })

    setInterval(scan, 2000)

    console.log('[PiP] preload ready, videos found:', tracked.size)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true })
  } else {
    init()
  }
})()

// ===== DevTools preload =====
// =====================================================================
//  DevTools console preload — runs in every webview before page scripts.
//  Hooks console.* + global errors and forwards to host renderer via IPC.
// =====================================================================
(() => {
  if (window.__devtoolsHooked) return
  window.__devtoolsHooked = true

  let ipc = null
  try { ipc = require('electron').ipcRenderer } catch (_) {}
  if (!ipc) return

  function safeStringify (val, depth) {
    depth = depth || 0
    try {
      if (val === null) return { type: 'null', preview: 'null' }
      if (val === undefined) return { type: 'undefined', preview: 'undefined' }
      const t = typeof val
      if (t === 'string')  return { type: 'string',  preview: JSON.stringify(val) }
      if (t === 'number')  return { type: 'number',  preview: String(val) }
      if (t === 'boolean') return { type: 'boolean', preview: String(val) }
      if (t === 'function') return { type: 'function', preview: `ƒ ${val.name || 'anonymous'}()` }
      if (t === 'symbol')  return { type: 'symbol', preview: val.toString() }
      if (val instanceof Error) {
        return { type: 'error', preview: (val.stack || (val.name + ': ' + val.message)) }
      }
      if (val instanceof Element) {
        const id = val.id ? '#' + val.id : ''
        const cls = val.className && typeof val.className === 'string'
          ? '.' + val.className.trim().split(/\s+/).join('.') : ''
        return { type: 'element', preview: `<${val.tagName.toLowerCase()}${id}${cls}>` }
      }
      if (Array.isArray(val)) {
        if (depth > 1) return { type: 'array', preview: `Array(${val.length})` }
        const items = val.slice(0, 50).map(v => safeStringify(v, depth + 1).preview)
        const more = val.length > 50 ? `, …${val.length - 50} more` : ''
        return { type: 'array', preview: `[${items.join(', ')}${more}]` }
      }
      if (t === 'object') {
        if (depth > 1) return { type: 'object', preview: '{…}' }
        const keys = Object.keys(val).slice(0, 20)
        const parts = keys.map(k => `${k}: ${safeStringify(val[k], depth + 1).preview}`)
        const more = Object.keys(val).length > 20 ? `, …${Object.keys(val).length - 20} more` : ''
        const ctor = (val.constructor && val.constructor.name && val.constructor.name !== 'Object')
          ? val.constructor.name + ' ' : ''
        return { type: 'object', preview: `${ctor}{${parts.join(', ')}${more}}` }
      }
      return { type: t, preview: String(val) }
    } catch (e) {
      return { type: 'error', preview: '[unserializable: ' + e.message + ']' }
    }
  }

  function send (level, args) {
    try {
      const items = Array.from(args).map(a => safeStringify(a))
      ipc.sendToHost('devtools-log', {
        level, items, ts: Date.now(), url: location.href
      })
    } catch (_) {}
  }

  // Hook console
  const orig = {}
  ;['log','info','warn','error','debug'].forEach(k => {
    orig[k] = console[k] ? console[k].bind(console) : function () {}
    console[k] = function () {
      try { send(k, arguments) } catch (_) {}
      try { orig[k].apply(null, arguments) } catch (_) {}
    }
  })

  // Global errors
  window.addEventListener('error', (e) => {
    send('error', [`${e.message}\n  at ${e.filename}:${e.lineno}:${e.colno}`])
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    send('error', ['Unhandled promise rejection:', r])
  })

  // Listen for eval requests from host
  ipc.on('devtools-eval', (_e, payload) => {
    const { id, code } = payload || {}
    let result, error = null
    try {
      // eslint-disable-next-line no-eval
      result = (0, eval)(code)
    } catch (e) {
      error = (e && e.stack) || String(e)
    }
    const reply = { id, error }
    if (!error) {
      try {
        if (result && typeof result.then === 'function') {
          result.then(v => {
            reply.result = safeStringify(v)
            ipc.sendToHost('devtools-eval-result', reply)
          }).catch(err => {
            reply.error = (err && err.stack) || String(err)
            ipc.sendToHost('devtools-eval-result', reply)
          })
          return
        }
        reply.result = safeStringify(result)
      } catch (e) {
        reply.error = String(e)
      }
    }
    ipc.sendToHost('devtools-eval-result', reply)
  })
})()

// ===== Reader preload =====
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

// ============================================================
//  MEDIA TRACKER — повідомляє хост про відтворення медіа
//  (для міні-плеєра на homepage)
// ============================================================
(() => {
  if (window.__mediaTrackerInjected) return
  window.__mediaTrackerInjected = true
  let ipc
  try { ipc = require('electron').ipcRenderer } catch (_) { return }

  const __mediaActionHandlers = Object.create(null)
  try {
    const ms = navigator.mediaSession
    if (ms && ms.setActionHandler && !ms.__beeActionWrapped) {
      const origSetActionHandler = ms.setActionHandler.bind(ms)
      ms.setActionHandler = function (action, handler) {
        __mediaActionHandlers[action] = typeof handler === 'function' ? handler : null
        return origSetActionHandler(action, handler)
      }
      ms.__beeActionWrapped = true
    }
  } catch (_) {}
  function runMediaAction (action) {
    try {
      const fn = __mediaActionHandlers[action]
      if (typeof fn !== 'function') return false
      Promise.resolve(fn({ action })).catch(() => {})
      return true
    } catch (_) { return false }
  }

  const state = {
    playing: false,
    title: '',
    artist: '',
    album: '',
    artwork: '',
    hasMedia: false,
    canPause: false,
    canNext: false,
    canPrev: false
  }

  function snapshotFromMediaSession () {
    try {
      const ms = navigator.mediaSession
      if (!ms) return false
      const md = ms.metadata
      if (md) {
        state.title  = md.title  || state.title
        state.artist = md.artist || state.artist
        state.album  = md.album  || state.album
        const arts = md.artwork || []
        if (arts.length) {
          // беремо найбільше або останнє
          state.artwork = arts[arts.length - 1].src || ''
        }
        state.hasMedia = !!(state.title || state.artist)
      }
      const ps = ms.playbackState
      if (ps === 'playing') state.playing = true
      else if (ps === 'paused') state.playing = false
      return true
    } catch (_) { return false }
  }

  function snapshotFromMediaEl () {
    try {
      const els = Array.from(document.querySelectorAll('audio, video'))
      const playing = els.find(e => !e.paused && !e.ended && e.currentTime > 0 && e.readyState > 2)
      if (playing) {
        state.playing = true
        state.hasMedia = true
        if (!state.title) state.title = document.title || ''
        return playing
      }
      // нічого не грає, але є paused елементи з тривалістю
      const paused = els.find(e => e.duration > 0 && e.currentTime > 0)
      if (paused) {
        state.playing = false
        state.hasMedia = true
        if (!state.title) state.title = document.title || ''
        return paused
      }
    } catch (_) {}
    return null
  }

  let lastSent = ''
  function send () {
    snapshotFromMediaSession()
    snapshotFromMediaEl()
    if (!state.hasMedia) {
      const payload = JSON.stringify({ hasMedia: false })
      if (payload !== lastSent) {
        lastSent = payload
        try { ipc.sendToHost('media-info', { hasMedia: false }) } catch (_) {}
      }
      return
    }
    try {
      const ms = navigator.mediaSession
      // Електрон не дає прямо читати handlers — припустимо, що pause/next/prev доступні
      state.canPause = true
      state.canNext = true
      state.canPrev = true
    } catch (_) {}
    const payload = JSON.stringify(state)
    if (payload !== lastSent) {
      lastSent = payload
      try { ipc.sendToHost('media-info', Object.assign({}, state, { url: location.href, host: location.hostname })) } catch (_) {}
    }
  }

  // Хук медіа-елементів
  function hookEl (el) {
    if (!el || el.__mtHooked) return
    el.__mtHooked = true
    ;['play','pause','playing','ended','timeupdate','loadedmetadata','emptied'].forEach(ev => {
      el.addEventListener(ev, () => {
        if (ev === 'play' || ev === 'playing') state.playing = true
        else if (ev === 'pause' || ev === 'ended') state.playing = false
        send()
      }, true)
    })
  }
  function hookAll () {
    document.querySelectorAll('audio, video').forEach(hookEl)
  }

  // Переслідуємо динамічно додані
  try {
    const mo = new MutationObserver(() => hookAll())
    mo.observe(document.documentElement, { childList: true, subtree: true })
  } catch (_) {}

  // Періодичний snapshot (на випадок Spotify/SoundCloud з MediaSession без подій)
  setInterval(send, 1500)

  document.addEventListener('DOMContentLoaded', () => { hookAll(); send() })
  window.addEventListener('load', () => { hookAll(); send() })

  // Команди від хоста
  function clickFirst (selectors, root) {
    const r = root || document
    for (const s of selectors) {
      try {
        const el = r.querySelector(s)
        if (el) { el.click(); return true }
      } catch (_) {}
    }
    return false
  }
  function dispatchKey (key, target) {
    const code = key === ' ' ? 'Space' : key
    const targets = target ? [target] : [document.activeElement, document.body, document.documentElement, document, window]
    for (const t of targets) {
      if (!t || !t.dispatchEvent) continue
      try {
        t.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
        t.dispatchEvent(new KeyboardEvent('keyup', { key, code, bubbles: true, cancelable: true }))
      } catch (_) {}
    }
  }
  // Збирає всі <audio>/<video> з document + same-origin iframes
  function collectAllMediaEls () {
    const out = []
    try {
      document.querySelectorAll('audio,video').forEach(el => out.push(el))
    } catch (_) {}
    try {
      document.querySelectorAll('iframe').forEach(f => {
        try {
          if (f.contentDocument) {
            f.contentDocument.querySelectorAll('audio,video').forEach(el => out.push(el))
          }
        } catch (_) { /* cross-origin */ }
      })
    } catch (_) {}
    return out
  }
  // Найкращий кандидат — спершу той що грає, інакше з найбільшим currentTime
  function bestMediaEl () {
    const els = collectAllMediaEls()
    let playing = els.find(e => !e.paused && !e.ended && e.readyState > 2)
    if (playing) return playing
    let best = null
    for (const e of els) {
      if (!e || !isFinite(e.duration) || e.duration <= 0) continue
      if (!best || e.currentTime > best.currentTime) best = e
    }
    return best
  }
  // Запускає click по найбільш ймовірному play/pause-кнопці у same-origin iframes теж
  function clickInAllRoots (selectors) {
    if (clickFirst(selectors, document)) return true
    try {
      const iframes = document.querySelectorAll('iframe')
      for (const f of iframes) {
        try {
          if (f.contentDocument && clickFirst(selectors, f.contentDocument)) return true
        } catch (_) {}
      }
    } catch (_) {}
    return false
  }
  function isPlayingNow () {
    const el = bestMediaEl()
    if (el) return !el.paused && !el.ended
    try {
      const ps = navigator.mediaSession && navigator.mediaSession.playbackState
      if (ps === 'playing') return true
      if (ps === 'paused') return false
    } catch (_) {}
    return !!state.playing
  }
  function clickPlayPauseFallback (wantPause) {
    const pauseSelectors = [
      'button[aria-label*="Pause" i]', 'button[title*="Pause" i]', '[data-testid="control-button-pause"]',
      '[data-testid="control-button-playpause"]', '.ytp-play-button', '.playControl', '.playControls__play'
    ]
    const playSelectors = [
      'button[aria-label*="Play" i]', 'button[title*="Play" i]', '[data-testid="control-button-play"]',
      '[data-testid="control-button-playpause"]', '.ytp-play-button', '.playControl', '.playControls__play'
    ]
    if (clickInAllRoots(wantPause ? pauseSelectors : playSelectors)) return true
    dispatchKey('MediaPlayPause')
    if (/youtube\.com|youtu\.be/i.test(location.hostname || '')) dispatchKey('k')
    else dispatchKey(' ')
    return true
  }
  function clickNextFallback () {
    if (clickInAllRoots([
      '[data-testid="control-button-skip-forward"]', '[data-testid="next-button"]', '.ytp-next-button',
      '.skipControl__next', '.playControls__next', 'button[aria-label*="Next" i]', 'button[title*="Next" i]'
    ])) return true
    dispatchKey('MediaTrackNext')
    if (/youtube\.com|youtu\.be/i.test(location.hostname || '')) dispatchKey('N')
    return true
  }
  function clickPrevFallback () {
    if (clickInAllRoots([
      '[data-testid="control-button-skip-back"]', '[data-testid="previous-button"]', '.ytp-prev-button',
      '.skipControl__previous', '.playControls__prev', 'button[aria-label*="Previous" i]', 'button[title*="Previous" i]'
    ])) return true
    dispatchKey('MediaTrackPrevious')
    if (/youtube\.com|youtu\.be/i.test(location.hostname || '')) dispatchKey('P')
    return true
  }
  function runElementPlayPause (wantPause) {
    const el = bestMediaEl()
    if (!el) return false
    try {
      if (wantPause) {
        el.pause()
        setTimeout(() => { try { if (!el.paused) clickPlayPauseFallback(true) } catch (_) {} }, 120)
      } else {
        const p = el.play()
        if (p && p.catch) p.catch(() => clickPlayPauseFallback(false))
        setTimeout(() => { try { if (el.paused) clickPlayPauseFallback(false) } catch (_) {} }, 180)
      }
      return true
    } catch (_) { return false }
  }
  ipc.on('media-cmd', (_e, cmd) => {
    try {
      if (cmd === 'playpause' || cmd === 'play' || cmd === 'pause') {
        const wantPause = cmd === 'pause' || (cmd === 'playpause' && isPlayingNow())
        const action = wantPause ? 'pause' : 'play'
        if (!runMediaAction(action)) {
          if (!runElementPlayPause(wantPause)) clickPlayPauseFallback(wantPause)
        }
        state.playing = !wantPause
        try { if (navigator.mediaSession) navigator.mediaSession.playbackState = wantPause ? 'paused' : 'playing' } catch (_) {}
      } else if (cmd === 'next') {
        if (!runMediaAction('nexttrack')) clickNextFallback()
      } else if (cmd === 'prev') {
        if (!runMediaAction('previoustrack')) clickPrevFallback()
      }
      // Кілька кадрів — фіналити стан і відіслати оновлення
      setTimeout(send, 60)
      setTimeout(send, 220)
      setTimeout(send, 700)
    } catch (_) {}
  })
})()
