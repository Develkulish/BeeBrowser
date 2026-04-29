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
