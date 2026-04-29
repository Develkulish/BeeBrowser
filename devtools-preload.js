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
