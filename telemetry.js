// ============================================================
//  BeeBrowser — Telemetry (privacy-friendly, opt-in)
// ============================================================
//  Usage (main process):
//      const Telemetry = require('./telemetry')
//      Telemetry.init({ appVersion, enabledGetter })
//      Telemetry.event('feature_used', { name: 'reader' })
//      Telemetry.session({ startupMs: 1234 })
//      Telemetry.crash({ process: 'main', reason, stack })
//
//  - Сервер: Supabase REST (POST /rest/v1/<table>)
//  - Зберігається лише анонімний UUID (генерується локально),
//    без імен, e-mail, IP, URL відвіданих сторінок, тощо.
//  - Якщо користувач не дав згоди — НІЧОГО не надсилається.
// ============================================================

const https = require('https')
const fs    = require('fs')
const path  = require('path')
const os    = require('os')
const crypto = require('crypto')

const SUPABASE_URL  = 'https://pyutkizxwzamklvyhfoj.supabase.co'
const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB5dXRraXp4d3phbWtsdnloZm9qIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY5NDgzMjYsImV4cCI6MjA5MjUyNDMyNn0.ntiTS7nBA5l5zalEg3qJOI_aeyPEqiW4nPiTn94H_Q0'

let APP_VERSION = '0.0.0'
let userDataDir = null
let isEnabled   = () => false      // gate from settings
let anonId      = null

function ensureAnonId () {
  if (anonId) return anonId
  try {
    const file = path.join(userDataDir, 'bee-anon-id.json')
    if (fs.existsSync(file)) {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (j && j.id) { anonId = j.id; return anonId }
    }
    anonId = crypto.randomUUID()
    fs.writeFileSync(file, JSON.stringify({ id: anonId }), 'utf8')
  } catch (_) {
    anonId = anonId || crypto.randomUUID()
  }
  return anonId
}

function osInfo () {
  return {
    os: process.platform,
    os_version: os.release(),
    arch: process.arch
  }
}

function post (table, body) {
  if (!isEnabled()) return
  try {
    const data = Buffer.from(JSON.stringify(body))
    const u = new URL(`${SUPABASE_URL}/rest/v1/${table}`)
    const req = https.request({
      method: 'POST',
      host: u.host,
      path: u.pathname + u.search,
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON,
        'Authorization': `Bearer ${SUPABASE_ANON}`,
        'Prefer': 'return=minimal',
        'Content-Length': data.length
      },
      timeout: 8000
    }, (res) => { res.on('data', () => {}); res.on('end', () => {}) })
    req.on('error', () => {})
    req.on('timeout', () => { try { req.destroy() } catch (_) {} })
    req.write(data)
    req.end()
  } catch (_) {}
}

function init ({ appVersion, userData, enabledGetter }) {
  APP_VERSION = appVersion || APP_VERSION
  userDataDir = userData || os.tmpdir()
  if (typeof enabledGetter === 'function') isEnabled = enabledGetter
  ensureAnonId()
}

function event (name, payload = {}) {
  if (!isEnabled()) return
  const o = osInfo()
  post('bee_events', {
    anon_id: ensureAnonId(),
    event: String(name).slice(0, 64),
    app_version: APP_VERSION,
    os: o.os, os_version: o.os_version, arch: o.arch,
    payload: payload || {}
  })
}

function session ({ startupMs } = {}) {
  if (!isEnabled()) return
  const o = osInfo()
  post('bee_sessions', {
    anon_id: ensureAnonId(),
    app_version: APP_VERSION,
    os: o.os,
    startup_ms: Number(startupMs) || null
  })
}

function crash ({ process: proc, reason, stack } = {}) {
  if (!isEnabled()) return
  const o = osInfo()
  post('bee_crashes', {
    anon_id: ensureAnonId(),
    app_version: APP_VERSION,
    os: o.os,
    process: String(proc || 'main').slice(0, 32),
    reason: String(reason || '').slice(0, 500),
    stack:  String(stack  || '').slice(0, 4000)
  })
}

module.exports = { init, event, session, crash }
