// Extracts readable article from current page using a lightweight Readability-like algorithm.
// Called via webview.executeJavaScript() — must be a single self-contained function expression.
(function () {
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
    // strip remaining junk inside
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
    // remove empty
    best.querySelectorAll('*').forEach(el => {
      if (!el.hasChildNodes() && !['IMG','HR','BR'].includes(el.tagName)) el.remove()
    })
    const title = (document.querySelector('meta[property="og:title"]')?.content)
               || document.title || ''
    const author = (document.querySelector('meta[name="author"]')?.content)
                || (document.querySelector('meta[property="article:author"]')?.content)
                || ''
    const siteName = (document.querySelector('meta[property="og:site_name"]')?.content)
                  || location.hostname
    const wordCount = (best.innerText || '').trim().split(/\s+/).length
    const minutes = Math.max(1, Math.round(wordCount / 220))
    return {
      ok: true,
      title, author, siteName,
      url: location.href,
      readMinutes: minutes,
      wordCount,
      html: best.innerHTML
    }
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) }
  }
})()
