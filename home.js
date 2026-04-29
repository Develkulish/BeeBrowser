// ============================================================
//  HOME PAGE — tiles, search, clock, recent, parallax
// ============================================================

const tilesEl     = document.getElementById('tiles')
const searchForm  = document.getElementById('searchForm')
const searchInput = document.getElementById('search')

const modal   = document.getElementById('modal')
const mUrl    = document.getElementById('m-url')
const mName   = document.getElementById('m-name')
const mSave   = document.getElementById('m-save')
const mCancel = document.getElementById('m-cancel')

const recentIconsEl   = document.getElementById('recent-icons')
const recentMoreBtn   = document.getElementById('recent-more')
const recentPopup     = document.getElementById('recent-popup')
const recentPopupList = document.getElementById('recent-popup-list')
const recentPopupClose= document.getElementById('recent-popup-close')


// ------------------------------------------------------------
//  Favorites
// ------------------------------------------------------------

const defaults = [
  { name: 'Google',   url: 'https://google.com' },
  { name: 'YouTube',  url: 'https://youtube.com' },
  { name: 'GitHub',   url: 'https://github.com' },
  { name: 'Twitter',  url: 'https://twitter.com' },
  { name: 'Reddit',   url: 'https://reddit.com' },
  { name: 'Telegram', url: 'https://web.telegram.org' }
]

let favorites = JSON.parse(localStorage.getItem('favorites') || 'null') || defaults
let recentItems = []   // буде заповнено з renderer через window.__setRecent()
let modalAddMode = 'tile' // 'tile' або 'recent' (для preset URL)

function saveFavorites () {
  localStorage.setItem('favorites', JSON.stringify(favorites))
}

function faviconUrl (url) {
  try { return `https://www.google.com/s2/favicons?domain=${new URL(url).hostname}&sz=64` }
  catch { return '' }
}


// ------------------------------------------------------------
//  Render tiles
// ------------------------------------------------------------

function render () {
  tilesEl.innerHTML = ''

  favorites.forEach((fav, i) => {
    const tile = document.createElement('div')
    tile.className = 'tile'
    tile.dataset.url = fav.url
    tile.dataset.i = i
    tile.innerHTML = `
      <span class="del" data-i="${i}">×</span>
      <img src="${faviconUrl(fav.url)}" onerror="this.style.opacity=0.3" draggable="false">
      <div class="name">${escapeHtml(fav.name)}</div>
    `
    tilesEl.appendChild(tile)
  })

  const add = document.createElement('div')
  add.className = 'tile add'
  add.innerHTML = '<span class="plus">+</span>'
  add.addEventListener('click', () => openModal())
  tilesEl.appendChild(add)
}

// ------------------------------------------------------------
//  Soft lo-fi hover sound on quick-tiles (Web Audio, no assets)
// ------------------------------------------------------------
let __homeAudioCtx = null
function __homeGetCtx () {
  if (__homeAudioCtx) return __homeAudioCtx
  try {
    const C = window.AudioContext || window.webkitAudioContext
    if (!C) return null
    __homeAudioCtx = new C()
  } catch (_) { return null }
  return __homeAudioCtx
}

// -- Typing sound (soft, quiet) for the home search input --
// Setting is pushed from renderer.js via window.__setTypingSoundEnabled().
let __homeTypingOn = true
let __homeSoundsOn = true
window.__setTypingSoundEnabled = (v) => { __homeTypingOn = v !== false }
window.__setSoundsEnabled     = (v) => { __homeSoundsOn  = v !== false }
let __homeLastType = 0
function __homePlayType () {
  if (!__homeTypingOn || !__homeSoundsOn) return
  const now = performance.now()
  if (now - __homeLastType < 22) return
  __homeLastType = now
  const ctx = __homeGetCtx()
  if (!ctx) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  try {
    const o  = ctx.createOscillator()
    const g  = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.35
    const base = 780 + (Math.random() * 60 - 30)
    o.type = 'sine'
    o.connect(lp); lp.connect(g); g.connect(ctx.destination)
    const t = ctx.currentTime
    o.frequency.setValueAtTime(base, t)
    o.frequency.exponentialRampToValueAtTime(base * 0.75, t + 0.035)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.018, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05)
    o.start(t); o.stop(t + 0.06)
  } catch (_) {}
}
function __homeShouldType (e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return false
  const t = e.target; if (!t) return false
  const tag = (t.tagName || '').toLowerCase()
  if (!t.isContentEditable && tag !== 'input' && tag !== 'textarea') return false
  if (tag === 'input') {
    const ty = (t.type || 'text').toLowerCase()
    if (!['text', 'search', 'password', 'email', 'url', 'tel', 'number'].includes(ty)) return false
  }
  const k = e.key
  if (!k) return false
  if (k.length === 1) return true
  return ['Backspace', 'Delete', 'Enter', 'Tab'].includes(k)
}
document.addEventListener('keydown', e => {
  if (__homeShouldType(e)) __homePlayType()
}, true)
let __lastHoverAt = 0
function playTileHover () {
  const now = Date.now()
  if (now - __lastHoverAt < 70) return // throttle, не грати на кожен пікс. рух
  __lastHoverAt = now
  const ctx = __homeGetCtx()
  if (!ctx) return
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  try {
    const o  = ctx.createOscillator()
    const g  = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 0.4
    o.type = 'sine'
    o.connect(lp); lp.connect(g); g.connect(ctx.destination)
    const t = ctx.currentTime
    o.frequency.setValueAtTime(640, t)
    o.frequency.exponentialRampToValueAtTime(760, t + 0.06)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.022, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08)
    o.start(t); o.stop(t + 0.10)
  } catch (_) {}
}
// Делегований pointerenter (mouseover з фільтром на .tile, не add)
tilesEl.addEventListener('pointerover', e => {
  const tile = e.target.closest('.tile')
  if (!tile || tile.classList.contains('add')) return
  // тільки якщо вперше зайшли на цю плитку
  if (e.relatedTarget && tile.contains(e.relatedTarget)) return
  playTileHover()
}, true)
// Розблокувати AudioContext після першого user-gesture (вимога браузера)
document.addEventListener('pointerdown', () => { __homeGetCtx() }, { once: true })

function escapeHtml (s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}


// ------------------------------------------------------------
//  Modal
// ------------------------------------------------------------

function openModal (preset) {
  modal.classList.add('show')
  mUrl.value  = preset ? preset.url  : ''
  mName.value = preset ? preset.name : ''
  setTimeout(() => mUrl.focus(), 100)
}
function closeModal () { modal.classList.remove('show') }

function saveFavorite () {
  const url = mUrl.value.trim()
  if (!url) { mUrl.focus(); return }
  const fullUrl = /^https?:\/\//.test(url) ? url : 'https://' + url
  let host = url
  try { host = new URL(fullUrl).hostname.replace('www.', '') } catch {}
  const name = mName.value.trim() || host
  favorites.push({ name, url: fullUrl })
  saveFavorites(); render(); closeModal()
}

mSave  .addEventListener('click', saveFavorite)
mCancel.addEventListener('click', closeModal)
modal.addEventListener('click', e => { if (e.target === modal) closeModal() })

document.addEventListener('keydown', e => {
  if (modal.classList.contains('show')) {
    if (e.key === 'Escape') closeModal()
    if (e.key === 'Enter')  { e.preventDefault(); saveFavorite() }
  }
  if (recentPopup.classList.contains('show') && e.key === 'Escape') {
    recentPopup.classList.remove('show')
  }
})


// ------------------------------------------------------------
//  Tile click — open or delete
// ------------------------------------------------------------

tilesEl.addEventListener('click', e => {
  if (e.target.classList.contains('del')) {
    e.preventDefault(); e.stopPropagation()
    favorites.splice(+e.target.dataset.i, 1)
    saveFavorites(); render()
    return
  }
  const tile = e.target.closest('.tile')
  if (!tile || tile.classList.contains('add')) return
  const url = tile.dataset.url
  if (url) {
    tile.style.transform = 'translateY(-2px) scale(0.96)'
    setTimeout(() => { window.location.href = url }, 80)
  }
})


// ------------------------------------------------------------
//  Search
// ------------------------------------------------------------

searchForm.addEventListener('submit', e => {
  e.preventDefault(); e.stopPropagation()
  const q = searchInput.value.trim()
  if (!q) return false
  let target
  if      (/^https?:\/\//i.test(q))      target = q
  else if (/^[\w-]+(\.[\w-]+)+/.test(q)) target = 'https://' + q
  else                                    target = 'https://www.google.com/search?q=' + encodeURIComponent(q)
  window.location.href = target
  return false
})


// ------------------------------------------------------------
//  Clock
// ------------------------------------------------------------

function updateClock () {
  const d = new Date()
  const hh = d.getHours().toString().padStart(2, '0')
  const mm = d.getMinutes().toString().padStart(2, '0')
  document.getElementById('clock').textContent = `${hh}:${mm}`
  const h = d.getHours()
  const greet =
    h < 6  ? 'Good night' :
    h < 12 ? 'Good morning' :
    h < 18 ? 'Good afternoon' :
             'Good evening'
  document.getElementById('greeting').textContent = greet
}
updateClock()
setInterval(updateClock, 30000)


// ------------------------------------------------------------
//  Recent sites — заповнюється з renderer.js
// ------------------------------------------------------------

window.__setRecent = function (items) {
  recentItems = Array.isArray(items) ? items : []
  // унікальні по hostname для іконок
  const seen = new Set()
  const top3 = []
  for (const r of recentItems) {
    let host = ''
    try { host = new URL(r.url).hostname } catch { continue }
    if (seen.has(host)) continue
    seen.add(host)
    top3.push(r)
    if (top3.length >= 3) break
  }
  renderRecentIcons(top3)
}

function renderRecentIcons (items) {
  recentIconsEl.innerHTML = ''
  if (items.length === 0) {
    const ph = document.createElement('div')
    ph.className = 'recent-empty-hint'
    ph.textContent = 'No recent sites'
    recentIconsEl.appendChild(ph)
    return
  }
  items.forEach(r => {
    const btn = document.createElement('div')
    btn.className = 'recent-icon'
    btn.title = r.title || r.url
    btn.dataset.url = r.url
    btn.innerHTML = `<img src="${faviconUrl(r.url)}" onerror="this.style.opacity=0.3" draggable="false">`
    btn.addEventListener('click', () => {
      btn.style.transform = 'scale(0.9)'
      setTimeout(() => { window.location.href = r.url }, 60)
    })
    recentIconsEl.appendChild(btn)
  })
}

recentMoreBtn.addEventListener('click', () => {
  renderRecentPopupList()
  recentPopup.classList.add('show')
})

recentPopupClose.addEventListener('click', () => recentPopup.classList.remove('show'))

recentPopup.addEventListener('click', e => {
  if (e.target === recentPopup) recentPopup.classList.remove('show')
})

function renderRecentPopupList () {
  recentPopupList.innerHTML = ''
  if (!recentItems.length) {
    recentPopupList.innerHTML = '<div class="recent-popup-empty">No recent sites yet</div>'
    return
  }
  // унікальні по host для зрозумілого списку
  const seen = new Set()
  const list = []
  for (const r of recentItems) {
    let host = ''
    try { host = new URL(r.url).hostname } catch { continue }
    if (seen.has(host)) continue
    seen.add(host)
    list.push({ ...r, host })
    if (list.length >= 20) break
  }
  list.forEach(r => {
    const item = document.createElement('div')
    item.className = 'recent-popup-item'
    item.innerHTML = `
      <img src="${faviconUrl(r.url)}" onerror="this.style.opacity=0.2">
      <div class="recent-popup-info">
        <div class="recent-popup-name">${escapeHtml(r.title || r.host)}</div>
        <div class="recent-popup-url">${escapeHtml(r.url)}</div>
      </div>
      <button class="recent-popup-add" title="Add to quick access">+</button>
    `
    item.querySelector('.recent-popup-add').addEventListener('click', e => {
      e.stopPropagation()
      openModal({ url: r.url, name: r.title || r.host })
      recentPopup.classList.remove('show')
    })
    item.addEventListener('click', () => { window.location.href = r.url })
    recentPopupList.appendChild(item)
  })
}


// ------------------------------------------------------------
//  Parallax — бджола ледь зміщується за мишею (ніби в тумані)
// ------------------------------------------------------------

const beeWrap = document.querySelector('.bee-wrap')
const fogs = document.querySelectorAll('.bg-scene .fog')
let parallaxFrame = null
let mouseX = 0, mouseY = 0

window.addEventListener('mousemove', e => {
  mouseX = (e.clientX / window.innerWidth  - 0.5) * 2  // -1 .. 1
  mouseY = (e.clientY / window.innerHeight - 0.5) * 2
  if (parallaxFrame) return
  parallaxFrame = requestAnimationFrame(applyParallax)
})

function applyParallax () {
  parallaxFrame = null
  if (beeWrap) {
    // дуже м'яко — лише підсилює ефект ширяння
    beeWrap.style.setProperty('translate', `${mouseX * 18}px ${mouseY * 14}px`)
  }
  fogs.forEach((fog, i) => {
    const depth = (i + 1) * 10
    fog.style.setProperty('translate', `${mouseX * depth}px ${mouseY * depth}px`)
  })
}


// ------------------------------------------------------------
//  Init
// ------------------------------------------------------------

// ============================================================
//  DONATE BUTTON — приймає конфіг з renderer (через webview.executeJavaScript)
//  і повідомляє про клік через console.log('__BEE_DONATE_CLICK__'),
//  який слухає renderer.js patch.js (hookWebviewConsole).
//
//  Налаштування — у patch.js (константи DONATE_URL/TEXT/EMOJI/COLOR).
// ============================================================
;(function setupHomeDonate () {
  const btn   = document.getElementById('home-donate')
  const emoji = document.getElementById('home-donate-emoji')
  const txt   = document.getElementById('home-donate-text')
  if (!btn) return

  // Стартово приховано (показується після __beeApplyDonate)
  btn.hidden = true

  window.__beeApplyDonate = function (cfg) {
    if (!cfg || cfg.show === false) { btn.hidden = true; return }
    btn.hidden = false
    if (cfg.text)  txt.textContent = cfg.text
    if (cfg.emoji != null) {
      emoji.textContent = cfg.emoji
      emoji.style.display = cfg.emoji ? '' : 'none'
    }
    if (cfg.title) btn.title = cfg.title
    if (cfg.color) {
      btn.style.setProperty('--donate-color', cfg.color)
    }
  }

  btn.addEventListener('click', function () {
    btn.style.transform = 'scale(0.95)'
    setTimeout(function () { btn.style.transform = '' }, 120)
    // Сигналізуємо renderer'у — він відкриє external link
    try { console.log('__BEE_DONATE_CLICK__') } catch (_) {}
  })
})()


render()

// ============================================================
//  MINI MEDIA PLAYER
// ============================================================
(function () {
  const root  = document.getElementById('mini-player')
  try { console.log('[MINI-PLAYER] init, root=', !!root) } catch(_) {}
  if (!root) return
  const art   = document.getElementById('mp-art')
  const info  = document.getElementById('mp-info')
  const titEl = document.getElementById('mp-title')
  const subEl = document.getElementById('mp-sub')
  const playBtn = document.getElementById('mp-play')
  const playIcon = document.getElementById('mp-play-icon')
  const prevBtn = document.getElementById('mp-prev')
  const nextBtn = document.getElementById('mp-next')

  const ICON_PLAY  = '<path d="M8 5v14l11-7z"/>'
  const ICON_PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'

  function send (msg) {
    try { console.log('__BROWSER_HOME__' + JSON.stringify(msg)) } catch (_) {}
  }

  let current = null
  window.__setMedia = function (data) {
    try { console.log('[MINI-PLAYER] setMedia', data) } catch(_) {}
    current = data
    if (!data || !data.hasMedia) {
      root.setAttribute('hidden', '')
      return
    }
    root.removeAttribute('hidden')
    const t = (data.title || '').trim() || data.host || 'Now playing'
    const sub = [data.artist, data.album].filter(Boolean).join(' • ') || (data.host || '')
    titEl.textContent = t
    subEl.textContent = sub
    titEl.title = t
    subEl.title = sub
    if (data.artwork) {
      art.style.backgroundImage = 'url("' + String(data.artwork).replace(/"/g, '\\"') + '")'
      art.innerHTML = ''
    } else {
      art.style.backgroundImage = ''
      if (!art.querySelector('svg')) {
        art.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'
      }
    }
    playIcon.innerHTML = data.playing ? ICON_PAUSE : ICON_PLAY
  }

  playBtn.addEventListener('click', e => { e.stopPropagation(); send({ type: 'media-cmd', cmd: 'playpause' }) })
  prevBtn.addEventListener('click', e => { e.stopPropagation(); send({ type: 'media-cmd', cmd: 'prev' }) })
  nextBtn.addEventListener('click', e => { e.stopPropagation(); send({ type: 'media-cmd', cmd: 'next' }) })
  art.addEventListener('click',  () => send({ type: 'media-open' }))
  info.addEventListener('click', () => send({ type: 'media-open' }))
})()
