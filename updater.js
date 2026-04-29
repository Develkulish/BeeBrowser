// ============================================================
//  BeeBrowser — Auto Updater (GitHub Releases)
// ============================================================
//  Перевіряє останній реліз у GitHub-репозиторії і, якщо знайде
//  новішу версію, надсилає в renderer подію 'update-available'
//  з URL інсталятора. Renderer показує glassmorphism-нотифікацію
//  з кнопками "Install" / "Later".
//
//  Натиск Install → завантажуємо .exe (або іншу платформну
//  artefact) у Downloads та відкриваємо його (shell.openPath).
// ============================================================

const https = require('https')
const fs    = require('fs')
const path  = require('path')
const { app, shell } = require('electron')

const REPO = 'Develkulish/BeeBrowser'
const CHECK_INTERVAL_MS = 60 * 60 * 1000  // 1h
const FIRST_CHECK_DELAY = 8 * 1000        // 8s after launch

let mainWindowRef = null
let currentVersion = '0.0.0'
let lastNotified = null

function cmpVer (a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0)
  const pb = String(b).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0, y = pb[i] || 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

function ghGet (urlStr) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr)
    const req = https.request({
      method: 'GET', host: u.host, path: u.pathname + u.search,
      headers: {
        'User-Agent': 'BeeBrowser-Updater',
        'Accept': 'application/vnd.github+json'
      },
      timeout: 10000
    }, (res) => {
      // follow redirect
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        ghGet(res.headers.location).then(resolve, reject); return
      }
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const buf = Buffer.concat(chunks)
        resolve({ status: res.statusCode, body: buf, headers: res.headers })
      })
    })
    req.on('error', reject)
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
    req.end()
  })
}

function pickAsset (assets) {
  if (!Array.isArray(assets)) return null
  const platform = process.platform
  const score = (name) => {
    const n = name.toLowerCase()
    if (platform === 'win32') {
      if (n.endsWith('.exe')) return 10
      if (n.endsWith('.msi')) return 8
    } else if (platform === 'darwin') {
      if (n.endsWith('.dmg')) return 10
      if (n.endsWith('.pkg')) return 8
    } else if (platform === 'linux') {
      if (n.endsWith('.appimage')) return 10
      if (n.endsWith('.deb')) return 8
      if (n.endsWith('.rpm')) return 7
    }
    if (n.endsWith('.zip')) return 5
    return 0
  }
  let best = null, bestScore = 0
  for (const a of assets) {
    const s = score(a.name || '')
    if (s > bestScore) { bestScore = s; best = a }
  }
  return best
}

async function checkOnce () {
  try {
    const res = await ghGet(`https://api.github.com/repos/${REPO}/releases/latest`)
    if (res.status !== 200) return
    const json = JSON.parse(res.body.toString('utf8'))
    const latest = (json.tag_name || json.name || '').toString()
    if (!latest) return
    if (cmpVer(latest, currentVersion) <= 0) return
    if (lastNotified === latest) return
    lastNotified = latest
    const asset = pickAsset(json.assets)
    if (!mainWindowRef || mainWindowRef.isDestroyed()) return
    mainWindowRef.webContents.send('update-available', {
      version: latest,
      currentVersion,
      url: asset ? asset.browser_download_url : (json.html_url || ''),
      assetName: asset ? asset.name : '',
      releaseUrl: json.html_url || '',
      notes: (json.body || '').toString().slice(0, 1500)
    })
  } catch (_) { /* silent */ }
}

function init ({ mainWindow, version }) {
  mainWindowRef = mainWindow
  currentVersion = version || app.getVersion() || '0.0.0'
  setTimeout(checkOnce, FIRST_CHECK_DELAY)
  setInterval(checkOnce, CHECK_INTERVAL_MS)
}

function downloadAndOpen (urlStr, fileName) {
  return new Promise((resolve, reject) => {
    try {
      const out = path.join(app.getPath('downloads'),
        fileName || ('BeeBrowser-update-' + Date.now() + '.bin'))
      const file = fs.createWriteStream(out)
      const go = (u) => {
        const url = new URL(u)
        https.get({
          host: url.host, path: url.pathname + url.search,
          headers: { 'User-Agent': 'BeeBrowser-Updater' }
        }, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            go(res.headers.location); return
          }
          if (res.statusCode !== 200) {
            reject(new Error('HTTP ' + res.statusCode))
            return
          }
          const total = parseInt(res.headers['content-length'] || '0', 10)
          let received = 0
          res.on('data', (c) => {
            received += c.length
            if (mainWindowRef && !mainWindowRef.isDestroyed() && total) {
              mainWindowRef.webContents.send('update-progress', {
                received, total, pct: Math.round(received * 100 / total)
              })
            }
          })
          res.pipe(file)
          file.on('finish', () => {
            file.close(() => {
              shell.openPath(out).then(() => resolve(out)).catch(reject)
            })
          })
        }).on('error', reject)
      }
      go(urlStr)
    } catch (e) { reject(e) }
  })
}

module.exports = { init, downloadAndOpen, checkOnce }
