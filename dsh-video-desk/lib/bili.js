/**
 * Bilibili API client: WBI signing, search, view, subtitle, comments, storyboard.
 * No third-party dependencies; uses the Host process's global fetch.
 */
import { createHash } from 'node:crypto'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const REFERER = 'https://www.bilibili.com/'

// Shared pacing gate: bursts are what trip Bilibili's risk control.
let lastRequestAt = 0
const MIN_GAP_MS = 320

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
]

const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex')

function getMixinKey (orig) {
  let out = ''
  for (const index of MIXIN_KEY_ENC_TAB) out += orig[index]
  return out.slice(0, 32)
}

/** Strip characters Bilibili's WBI sanitizer rejects before signing. */
function sanitize (value) {
  return String(value).replace(/[!'()*]/g, '')
}

export function createBili ({ cookie = '', timeoutMs = 20000 } = {}) {
  let wbiCache = null
  let buvidCache = null

  /**
   * Bilibili answers 412 without a device cookie on unsignatured endpoints, so a
   * fresh install gets its own buvid3/buvid4 pair from the public spi endpoint.
   */
  async function deviceCookie () {
    if (buvidCache) return buvidCache
    try {
      const response = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
        headers: { 'User-Agent': UA, Referer: REFERER },
        signal: AbortSignal.timeout(timeoutMs),
      })
      const json = await response.json()
      const data = json?.data || {}
      const parts = []
      if (data.b_3) parts.push(`buvid3=${data.b_3}`)
      if (data.b_4) parts.push(`buvid4=${data.b_4}`)
      if (data.b_nut) parts.push(`b_nut=${data.b_nut}`)
      buvidCache = parts.join('; ')
    } catch {
      buvidCache = ''
    }
    return buvidCache
  }

  /**
   * Anti-risk-control layer: one shared pacing gate plus bounded backoff retries.
   * Bursts are what get a client's fingerprint blocked, so every request waits for
   * a jittered minimum gap and a blocked response is retried with a fresh device
   * cookie instead of hammering the same one.
   */
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function pace () {
    const gap = MIN_GAP_MS + Math.random() * 260
    const wait = lastRequestAt + gap - Date.now()
    if (wait > 0) await sleep(wait)
    lastRequestAt = Date.now()
  }

  function buildTarget (url, { signed, params }) {
    const target = new URL(url)
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue
      search.set(key, String(value))
    }
    return { target, search }
  }

  async function sendOnce (url, { signed = false, params = {} } = {}) {
    const { target, search } = buildTarget(url, { signed, params })
    if (signed) {
      const { imgKey, subKey } = await wbiKeys()
      const mixinKey = getMixinKey(imgKey + subKey)
      search.set('wts', String(Math.round(Date.now() / 1000)))
      const entries = [...search.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      const query = entries.map(([k, v]) => `${encodeURIComponent(sanitize(k))}=${encodeURIComponent(sanitize(v))}`).join('&')
      search.set('w_rid', md5(query + mixinKey))
    }
    for (const [key, value] of search.entries()) target.searchParams.set(key, value)

    const device = await deviceCookie()
    const cookieHeader = [cookie, device].filter(Boolean).join('; ')
    const headers = {
      'User-Agent': UA,
      Referer: REFERER,
      Origin: 'https://www.bilibili.com',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    }
    if (cookieHeader) headers.Cookie = cookieHeader
    return fetch(target, { headers, signal: AbortSignal.timeout(timeoutMs) })
  }

  const RISK_CODES = new Set([-352, -412, -509, -799])

  async function requestJson (url, { signed = false, params = {}, raw = false } = {}) {
    let lastError = null
    for (let attempt = 1; attempt <= 3; attempt++) {
      await pace()
      let response
      try {
        response = await sendOnce(url, { signed, params })
      } catch (error) {
        lastError = error
        if (attempt === 3) break
        await sleep(600 * attempt + Math.random() * 600)
        continue
      }

      if (response.status === 412 || response.status === 429) {
        lastError = new Error(`Bilibili HTTP ${response.status}（风控）`)
        buvidCache = null
        if (attempt < 3) await sleep(2500 * attempt + Math.random() * 1500)
        continue
      }
      if (!response.ok) {
        throw new Error(`Bilibili HTTP ${response.status} for ${new URL(url).pathname}`)
      }

      const text = await response.text()
      if (raw) return text
      const json = JSON.parse(text)
      if (json.code === 0) return json.data ?? json.result ?? json
      if (RISK_CODES.has(json.code) && attempt < 3) {
        lastError = new Error(`Bilibili API ${json.code}: ${json.message || '风控'}`)
        buvidCache = null
        await sleep(2500 * attempt + Math.random() * 1500)
        continue
      }
      const error = new Error(`Bilibili API ${json.code}: ${json.message || 'unknown error'} (${new URL(url).pathname})`)
      error.code = json.code
      throw error
    }
    throw new Error(`${lastError ? lastError.message : 'Bilibili request failed'}（已重试 3 次；降低频率或稍后再试）`)
  }

  async function request (url, options = {}) {
    return requestJson(url, options)
  }

  async function wbiKeys () {
    if (wbiCache && Date.now() - wbiCache.at < 10 * 60 * 1000) return wbiCache
    // Unauthenticated nav answers code -101 yet still carries wbi_img, so read it without the code gate.
    const raw = await requestJson('https://api.bilibili.com/x/web-interface/nav', { raw: true })
    const data = JSON.parse(raw)?.data
    const img = data?.wbi_img?.img_url || ''
    const sub = data?.wbi_img?.sub_url || ''
    const base = (value) => value.slice(value.lastIndexOf('/') + 1).split('.')[0]
    if (!img || !sub) throw new Error('Bilibili nav returned no WBI keys; search signing cannot proceed')
    wbiCache = { imgKey: base(img), subKey: base(sub), at: Date.now() }
    return wbiCache
  }

  return {
    wbiKeys,

    /** Current account behind the configured cookie, without the -101 code gate. */
    async me () {
      const raw = await requestJson('https://api.bilibili.com/x/web-interface/nav', { raw: true })
      const json = JSON.parse(raw)
      return {
        loggedIn: json.code === 0,
        uname: json?.data?.uname || '',
        mid: json?.data?.mid || 0,
        vip: Boolean(json?.data?.vipStatus),
      }
    },

    async search (keyword, { page = 1, order = 'totalrank', duration = 0, limit = 20 } = {}) {
      const data = await request('https://api.bilibili.com/x/web-interface/wbi/search/type', {
        signed: true,
        params: {
          search_type: 'video',
          keyword,
          page,
          order,
          duration,
          page_size: 30,
        },
      })
      if (!data || !Array.isArray(data.result)) {
        throw new Error('Bilibili search returned no results page (possible anti-crawl gate); retry once later')
      }
      return data.result.slice(0, limit).map((item) => ({
        bvid: item.bvid,
        title: String(item.title || '').replace(/<[^>]+>/g, ''),
        author: item.author,
        mid: item.mid,
        duration: parseDuration(item.duration),
        pubdate: item.pubdate,
        play: item.play,
        videoReview: item.video_review,
        favorites: item.favorites,
        like: item.like,
        danmaku: item.danmaku,
        description: String(item.description || '').replace(/<[^>]+>/g, '').slice(0, 200),
        tag: item.tag,
      }))
    },

    async view (bvid) {
      const data = await request('https://api.bilibili.com/x/web-interface/view', { params: { bvid } })
      return data
    },

    async player (bvid, cid, aid) {
      const params = { bvid, cid, ...(aid ? { aid } : {}) }
      try {
        const data = await request('https://api.bilibili.com/x/player/wbi/v2', { signed: true, params })
        return { ...data, __via: 'wbi' }
      } catch (error) {
        const data = await request('https://api.bilibili.com/x/player/v2', { params })
        return { ...data, __via: `v2:${error.message}` }
      }
    },

    async subtitle (url) {
      const absolute = url.startsWith('//') ? `https:${url}` : url
      const text = await request(absolute, { raw: true })
      const json = JSON.parse(text)
      return (json.body || []).map((line) => ({
        from: Number(line.from),
        to: Number(line.to),
        text: String(line.content || '').trim(),
      }))
    },

    async comments (aid, { limit = 20 } = {}) {
      try {
        const data = await request('https://api.bilibili.com/x/v2/reply', {
          params: { type: 1, oid: aid, sort: 2, ps: limit, pn: 1 },
        })
        const replies = data?.replies || []
        return replies.slice(0, limit).map((reply) => ({
          like: reply.like,
          text: String(reply.content?.message || '').replace(/\s+/g, ' ').slice(0, 300),
        }))
      } catch {
        return []
      }
    },

    async storyboard (bvid, cid) {
      try {
        const data = await request('https://api.bilibili.com/x/player/videoshot', {
          params: { bvid, cid, index: 1 },
        })
        return {
          images: (data?.image || []).map((url) => (url.startsWith('//') ? `https:${url}` : url)),
          index: data?.index || [],
          columns: 10,
          rows: 10,
        }
      } catch {
        return null
      }
    },
  }
}

/**
 * QR-code login: the desk never asks for a password. `start()` returns the URL
 * encoded into the QR and a key; `poll()` reports the scan state and extracts the
 * login cookie from the callback URL on success.
 */
export function createLoginFlow ({ timeoutMs = 15000 } = {}) {
  const headers = {
    'User-Agent': UA,
    Referer: REFERER,
    Origin: 'https://www.bilibili.com',
    Accept: 'application/json, text/plain, */*',
  }

  async function call (url, params = {}) {
    const target = new URL(url)
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, String(value))
    const response = await fetch(target, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' })
    if (!response.ok && response.status !== 302) throw new Error(`Bilibili HTTP ${response.status} for ${target.pathname}`)
    const text = await response.text()
    const json = text ? JSON.parse(text) : {}
    if (json.code !== 0) throw new Error(`Bilibili API ${json.code}: ${json.message || 'unknown error'}`)
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie') || ''].filter(Boolean)
    return { data: json.data, setCookies }
  }

  const COOKIE_NAMES = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']

  /** Bilibili may hand the credentials in the callback URL, in Set-Cookie, or both. */
  function collectCookie (data, setCookies) {
    const found = new Map()
    const callbackUrl = data && typeof data.url === 'string' ? data.url : ''
    if (callbackUrl) {
      try {
        const params = new URL(callbackUrl).searchParams
        for (const name of COOKIE_NAMES) {
          const value = params.get(name)
          if (value) found.set(name, value)
        }
      } catch {
        // A malformed callback URL is not fatal; Set-Cookie may still carry everything.
      }
    }
    for (const header of setCookies) {
      const pair = String(header).split(';')[0]
      const index = pair.indexOf('=')
      if (index <= 0) continue
      const name = pair.slice(0, index).trim()
      const value = pair.slice(index + 1).trim()
      if (COOKIE_NAMES.includes(name) && value) found.set(name, value)
    }
    return COOKIE_NAMES.filter((name) => found.has(name)).map((name) => `${name}=${found.get(name)}`).join('; ')
  }

  return {
    async start () {
      const { data } = await call('https://passport.bilibili.com/x/passport-login/web/qrcode/generate')
      if (!data || !data.url || !data.qrcode_key) throw new Error('Bilibili QR generate returned no url/key')
      return { url: data.url, key: data.qrcode_key }
    },

    async poll (key) {
      const { data, setCookies } = await call('https://passport.bilibili.com/x/passport-login/web/qrcode/poll', { qrcode_key: key })
      const code = Number(data?.code ?? -1)
      const state = code === 0 ? 'ok' : code === 86101 ? 'waiting' : code === 86090 ? 'scanned' : code === 86038 ? 'expired' : 'waiting'
      const cookie = state === 'ok' ? collectCookie(data, setCookies) : ''
      return {
        state,
        message: data?.message || '',
        cookie,
        hasCallbackUrl: Boolean(data && data.url),
        setCookieCount: setCookies.length,
        user: '',
      }
    },
  }
}

export function parseDuration (value) {
  if (typeof value === 'number') return value
  const text = String(value || '')
  const parts = text.split(':').map((part) => Number(part))
  if (parts.some((part) => Number.isNaN(part))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] || 0
}

export function videoUrl (bvid, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return `https://www.bilibili.com/video/${bvid}`
  return `https://www.bilibili.com/video/${bvid}?t=${Math.max(0, Math.floor(seconds))}`
}

export function stamp (seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`
}
