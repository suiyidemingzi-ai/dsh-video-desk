/**
 * Video Desk — Host implementation.
 *
 * Cheap Bilibili video intelligence:
 *  - search many videos and pre-rank them without downloading anything;
 *  - pull the real subtitle track and analyse it locally (zero model tokens);
 *  - score usefulness / information density / sourcing, flag filler, and emit
 *    skip intervals so a viewer can jump straight to the substance;
 *  - extract checkable claims for later fact-checking with the web tools.
 *
 * All data stays under one data root on this machine.
 */
import { createBili, createLoginFlow, videoUrl, stamp } from './bili.js'
import { analyze, buildSentences, preScore, withLinks } from './analyze.js'
import { createStore } from './store.js'
import { qrSvg } from './qr.js'
import { complete, describeModel, modelConfigOf, ping } from './llm.js'

const MAX_TEXT = 9000

const textOutput = {
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: { text: { type: 'string' } },
    required: ['text'],
  },
  render: (_args, value) => [{ type: 'text', text: String(value.text || '').slice(0, MAX_TEXT) }],
}

function parameters (spec) {
  const properties = {}
  const required = []
  for (const [name, definition] of Object.entries(spec)) {
    const { required: isRequired, ...schema } = definition
    properties[name] = schema
    if (isRequired) required.push(name)
  }
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

const compact = (value, max) => {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function formatNumber (value) {
  const number = Number(value) || 0
  if (number >= 100000000) return `${(number / 100000000).toFixed(1)}亿`
  if (number >= 10000) return `${(number / 10000).toFixed(1)}万`
  return String(number)
}

function dateOf (seconds) {
  if (!seconds) return '未知'
  return new Date(seconds * 1000).toISOString().slice(0, 10)
}

function pickSubtitle (player, view) {
  const lists = [player?.subtitle?.subtitles || [], view?.subtitle?.list || []]
  const preferred = ['zh-Hans', 'zh-CN', 'zh-Hant', 'zh-HK', 'ai-zh', 'ai-en']
  for (const list of lists) {
    const usable = list.filter((item) => item.subtitle_url)
    if (usable.length === 0) continue
    for (const language of preferred) {
      const found = usable.find((item) => item.lan === language)
      if (found) return found
    }
    return usable[0]
  }
  return null
}

function errorText (error) {
  return `ERROR: ${error && error.message ? error.message : String(error)}`
}

function extractBvid (value) {
  const text = String(value || '')
  const match = text.match(/BV[0-9A-Za-z]{10}/)
  return match ? match[0] : null
}

function renderDigest (result) {
  const meta = result.meta || {}
  const scores = result.scores || {}
  const lines = []
  lines.push(`《${meta.title || '(未命名)'}》 ${meta.bvid}`)
  if (meta.author) {
    const stat = meta.stat || {}
    lines.push(`${meta.author} · ${stamp(meta.duration || 0)} · ${dateOf(meta.pubdate)} · 播 ${formatNumber(stat.view)} 赞 ${formatNumber(stat.like)} 币 ${formatNumber(stat.coin)} 藏 ${formatNumber(stat.favorite)}`)
  }
  if (meta.subtitle) {
    lines.push(`字幕：${meta.subtitle.lanDoc || meta.subtitle.lan}${meta.subtitle.ai ? '（AI 生成）' : ''} · ${result.sentences} 句 / ${result.chars} 字 · 语速 ${result.charsPerMinute} 字/分`)
  }
  lines.push(`评分 ${scores.overall} | 实用 ${scores.practical} 密度 ${scores.density} 生动 ${scores.lively ?? '-'} 完整 ${scores.completeness ?? '-'} 来源 ${scores.sourced} 互动 ${scores.engagement} 对口 ${scores.coverage}`)
  if (result.verdict) lines.push(`结论：${result.verdict.label} —— ${result.verdict.reason}（水段 ${result.skipRatio ?? 0}%）`)
  const risks = result.penalties || {}
  lines.push(`扣分：错信 ${risks.misinfo ?? 0} · 过时 ${risks.stale ?? 0} · 过于基础 ${risks.tooBasic ?? 0} · 信息不全 ${risks.incomplete ?? 0} · 广告 ${risks.promo ?? 0}`)
  if (result.flags?.length) lines.push(`标签：${result.flags.join('、')}`)
  if (result.keywordHits?.length) lines.push(`关注命中：${result.keywordHits.map((hit) => `${hit.keyword}×${hit.count}`).join('、')}`)
  if (result.skip?.length) {
    lines.push('', '可跳过：')
    for (const item of result.skip) {
      const link = (result.links?.skips || []).find((skip) => skip.at === item.at)
      lines.push(`  ${item.at}–${stamp(item.end)} ${item.reason}${link ? ` → ${link.url}` : ''}`)
    }
  }
  if (result.highlights?.length) {
    lines.push('', '重点片段：')
    result.highlights.forEach((item, index) => {
      lines.push(`  ${stamp(item.start)} ${compact(item.text, 90)}`)
      const link = (result.links?.highlights || [])[index]
      if (link) lines.push(`     ${link.url}`)
    })
  }
  if (result.claims?.length) {
    lines.push('', '待核查断言（用 web_search/web_fetch 交叉验证，结论分 Confirmed/Likely/Unconfirmed/False）：')
    result.claims.slice(0, 8).forEach((claim, index) => {
      lines.push(`  ${index + 1}. [${claim.time}] ${compact(claim.text, 80)}`)
      lines.push(`     检索：${claim.query} · ${claim.url || ''}`)
    })
  }
  if (result.meta?.comments?.length) {
    lines.push('', '高赞评论（口碑，不是事实依据）：')
    for (const comment of result.meta.comments.slice(0, 4)) lines.push(`  · ${compact(comment.text, 90)}`)
  }
  lines.push('', `播放：${result.links?.video || (meta.bvid ? videoUrl(meta.bvid, 0) : '')}`)
  return lines.join('\n')
}

function formatBatchRow (analysis, tag) {
  const meta = analysis.meta || {}
  const scores = analysis.scores || {}
  const first = (analysis.highlights || [])[0]
  return [
    `${scores.overall} 分 · ${tag} · ${meta.bvid} 《${compact(meta.title, 36)}》 ${stamp(meta.duration || 0)} · ${analysis.verdict?.label || '—'}`,
    `   实用 ${scores.practical ?? '-'} 密度 ${scores.density ?? '-'} 生动 ${scores.lively ?? '-'} 完整 ${scores.completeness ?? '-'} 来源 ${scores.sourced ?? '-'} · 可跳过 ${(analysis.skip || []).length} 段 · 重点 ${first ? stamp(first.start) : '—'}${(analysis.flags || []).length ? ` · ${analysis.flags.join('/')}` : ''}`,
  ].join('\n')
}

/** Metadata plus transcript analysis without comments/storyboard, for batch screening. */
async function ingestQuietly (store, client, bvid) {
  const view = await client.view(bvid)
  const page = (view.pages && view.pages[0]) || { cid: view.cid, part: view.title }
  const player = await client.player(bvid, page.cid, view.aid)
  const subtitle = pickSubtitle(player, view)
  const meta = {
    bvid,
    title: view.title,
    author: view.owner?.name,
    mid: view.owner?.mid,
    duration: view.duration,
    pubdate: view.pubdate,
    desc: compact(view.desc, 600),
    stat: view.stat,
    tname: view.tname,
    tags: (view.tags || []).map((tag) => tag.tag_name),
    pages: (view.pages || []).length,
    url: videoUrl(bvid, 0),
    fetchedAt: new Date().toISOString(),
  }
  store.writeVideoFile(bvid, 'meta.json', meta)

  if (!subtitle) {
    store.upsertVideo(bvid, {
      title: meta.title,
      author: meta.author,
      duration: meta.duration,
      status: 'new',
      hasTranscript: false,
      score: null,
      publishedAt: meta.pubdate,
    })
    const loggedIn = Boolean(player?.login_mid)
    return { analysis: null, reason: loggedIn ? '该视频没有可读字幕轨' : '未登录 B站（AI 字幕被隐藏）' }
  }

  const lines = await client.subtitle(subtitle.subtitle_url)
  const sentences = buildSentences(lines)
  const currentConfig = store.loadConfig()
  const result = withLinks(bvid, analyze({
    title: meta.title,
    duration: meta.duration,
    sentences,
    stat: meta.stat,
    description: meta.desc,
    keywords: currentConfig.keywords || [],
    pubdate: meta.pubdate,
    level: currentConfig.level || 'any',
  }))
  result.meta = {
    bvid,
    title: meta.title,
    author: meta.author,
    duration: meta.duration,
    pubdate: meta.pubdate,
    stat: meta.stat,
    tname: meta.tname,
    tags: meta.tags,
    subtitle: {
      lan: subtitle.lan,
      lanDoc: subtitle.lan_doc,
      ai: subtitle.ai_type > 0 || String(subtitle.lan).startsWith('ai'),
    },
    comments: [],
    storyboard: null,
  }
  store.writeVideoFile(bvid, 'transcript.json', { bvid, lang: subtitle.lan, lines })
  store.writeVideoFile(bvid, 'analysis.json', result)
  store.upsertVideo(bvid, {
    title: meta.title,
    author: meta.author,
    duration: meta.duration,
    publishedAt: meta.pubdate,
    status: 'new',
    hasTranscript: true,
    score: result.scores.overall,
    scores: result.scores,
    verdict: result.verdict?.label || '',
    lively: result.scores.lively,
    skipRatio: result.skipRatio,
    flags: result.flags,
    sentences: result.sentences,
    subtitleLang: subtitle.lan,
  })
  return { analysis: result }
}

/** 2-char CJK grams plus latin words, used to match a request against a transcript. */
function needTokens (need) {
  const text = String(need || '').toLowerCase()
  const tokens = new Set()
  for (const word of text.split(/[^\p{Script=Han}a-zA-Z0-9]+/u)) if (word.length >= 2) tokens.add(word)
  const han = text.replace(/[^\p{Script=Han}]/gu, '')
  for (let i = 0; i < han.length - 1; i++) tokens.add(han.slice(i, i + 2))
  return [...tokens].slice(0, 60)
}

function relevanceOf (need, analysis) {
  const tokens = needTokens(need)
  if (tokens.length === 0) return 0
  const meta = analysis.meta || {}
  const corpus = [
    meta.title || '',
    (meta.tags || []).join(' '),
    (analysis.highlights || []).map((item) => item.text).join(' '),
  ].join(' ').toLowerCase()
  let hits = 0
  for (const token of tokens) if (corpus.includes(token)) hits++
  return Math.min(1, hits / Math.min(tokens.length, 18))
}

function formatPick (picked, index) {
  const analysis = picked.analysis
  const meta = analysis.meta || {}
  const scores = analysis.scores || {}
  const highlights = (analysis.highlights || []).slice(0, 2).map((item) => `${stamp(item.start)} ↗ ${videoUrl(meta.bvid, item.start)}`)
  const risks = []
  if ((scores.practical || 0) < 40) risks.push('实用度偏低')
  if ((analysis.penalties?.promo || 0) > 30) risks.push(`广告 ${analysis.penalties.promo}`)
  if ((analysis.flags || []).includes('promo-heavy')) risks.push('推广重')
  return [
    `${index}. ${scores.overall} 分 · ${meta.bvid} 《${compact(meta.title, 34)}》 ${meta.author} · ${stamp(meta.duration || 0)} · 相关 ${(picked.relevance * 100).toFixed(0)}%`,
    `   结论 ${analysis.verdict?.label || '—'}：实用 ${scores.practical} / 密度 ${scores.density} / 生动 ${scores.lively ?? '-'} / 互动 ${scores.engagement}${risks.length ? ` · 风险：${risks.join('、')}` : ''}`,
    highlights.length ? `   看这儿：${highlights.join(' ｜ ')}` : '',
  ].filter(Boolean).join('\n')
}

const JUDGE_SYSTEM = [
  '你是一个挑剔的视频顾问。只依据用户给出的证据摘要作答，不要补充你没看到的画面或数据。',
  '输出中文，不超过 220 字，结构固定为三段：',
  '1) 结论：值得看 / 只看片段 / 不值得，一行说清；',
  '2) 适合谁：一句话；',
  '3) 要点：最多 3 条，每条带时间戳。',
  '证据不足时直接写"证据不足"，不要编造。',
].join('\n')

function buildJudgePrompt (analysis, question) {
  const meta = analysis.meta || {}
  const scores = analysis.scores || {}
  const lines = [
    `标题：${meta.title}`,
    `UP：${meta.author} · 时长 ${stamp(meta.duration || 0)} · 播放 ${meta.stat?.view ?? '?'} · 点赞 ${meta.stat?.like ?? '?'}`,
    `本地评分：总分 ${scores.overall}（实用 ${scores.practical} / 密度 ${scores.density} / 来源 ${scores.sourced} / 互动 ${scores.engagement} / 对口 ${scores.coverage}）`,
    `扣分：广告 ${analysis.penalties?.promo ?? 0} · 含糊 ${analysis.penalties?.hedged ?? 0} · 重复 ${analysis.penalties?.duplicate ?? 0}`,
    `标签：${(analysis.flags || []).join('、') || '无'}`,
  ]
  if ((analysis.skip || []).length) {
    lines.push('被判定为水段的区间：')
    for (const item of (analysis.skip || []).slice(0, 6)) lines.push(`  ${item.at}–${stamp(item.end)} ${item.reason}`)
  }
  if ((analysis.highlights || []).length) {
    lines.push('重点片段：')
    for (const item of (analysis.highlights || []).slice(0, 6)) lines.push(`  ${stamp(item.start)} ${String(item.text).slice(0, 120)}`)
  }
  if ((analysis.claims || []).length) {
    lines.push('可核查断言：')
    for (const claim of (analysis.claims || []).slice(0, 6)) lines.push(`  ${claim.time} ${String(claim.text).slice(0, 90)}`)
  }
  if (question) lines.push('', `用户特别想知道：${question}`)
  return lines.join('\n')
}

/** Produce (and cache) one model verdict for a stored video. Shared by the tool and the panel. */
async function judgeVideo (ctx, store, bvid, question) {
  const analysis = store.readVideoFile(bvid, 'analysis.json')
  if (!analysis) throw new Error(`${bvid} 还没有证据摘要，先运行 video_ingest`)
  if (analysis.judge && !question) return { ...analysis.judge, cached: true }
  const result = await complete(ctx, store.loadConfig(), {
    system: JUDGE_SYSTEM,
    prompt: buildJudgePrompt(analysis, question),
    maxTokens: 800,
  })
  const text = String(result.text || '').trim()
  const judge = { text, at: new Date().toISOString(), model: result.model, mode: result.mode, question: question || '' }
  analysis.judge = judge
  store.writeVideoFile(bvid, 'analysis.json', analysis)
  store.upsertVideo(bvid, { judge: text.slice(0, 400), judgeModel: result.model })
  return { ...judge, cached: false }
}

function sendJson (res, status, value) {  const body = Buffer.from(JSON.stringify(value), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': body.length,
  })
  res.end(body)
}

async function readJsonBody (req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

/** Build the user message the panel submits, using the Host's own constructor when it resolves. */
async function buildUserMessage (text) {
  try {
    const module = await import('@deepseek-ai/dsh-llm')
    if (typeof module.createUserMessage === 'function') {
      return module.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
    }
  } catch {
    // Fall back to the documented message shape below.
  }
  return {
    id: `video-desk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    role: 'user',
    time: Date.now(),
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  }
}

/** Wake one live agent with the panel's request; the last registered agent is the desk's session. */
async function wakeAgent (ctx, text) {
  const agents = ctx.get('agents')
  const list = agents?.list?.() || []
  const agent = list[list.length - 1]
  if (!agent || typeof agent.followup !== 'function') return { woke: false, reason: '没有可用的会话' }
  try {
    agent.followup(await buildUserMessage(text))
    return { woke: true, reason: '' }
  } catch (error) {
    return { woke: false, reason: String(error && error.message ? error.message : error) }
  }
}

/** Serve the local desk to the in-page panel: read-only library plus status marks. */
function registerReadRoutes (ctx, store) {
  const loginFlow = () => createLoginFlow()
  let pendingLogin = null

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const path = url.pathname
      if (req.method === 'POST' && path === '/video-desk/api/login/start') {
        const started = await loginFlow().start()
        pendingLogin = { key: started.key, at: Date.now() }
        return sendJson(res, 200, { key: started.key, url: started.url, svg: qrSvg(started.url) })
      }
      if (req.method === 'GET' && path === '/video-desk/api/login/poll') {
        const key = url.searchParams.get('key') || (pendingLogin && pendingLogin.key)
        if (!key) return sendJson(res, 400, { error: 'no pending login' })
        const result = await loginFlow().poll(key)
        let saved = false
        let user = ''
        if (result.state === 'ok' && result.cookie) {
          store.saveConfig({ cookie: result.cookie, sessdata: '' })
          pendingLogin = null
          saved = true
          try {
            user = (await createBili({ cookie: result.cookie }).me()).uname || ''
          } catch {
            user = ''
          }
        }
        return sendJson(res, 200, {
          state: result.state,
          saved,
          user,
          message: result.message,
          hasCallbackUrl: result.hasCallbackUrl,
          setCookieCount: result.setCookieCount,
        })
      }
      if (req.method === 'POST' && path === '/video-desk/api/login/cookie') {
        const body = await readJsonBody(req)
        const raw = String(body.cookie || '').trim()
        if (!raw) return sendJson(res, 400, { error: '请填入 SESSDATA 的值' })
        // Accept either the full Cookie header or the bare SESSDATA value.
        const cookie = /SESSDATA=/i.test(raw) ? raw : `SESSDATA=${raw}`
        store.saveConfig({ cookie, sessdata: '' })
        let user = ''
        try {
          user = (await createBili({ cookie }).me()).uname || ''
        } catch {
          user = ''
        }
        return sendJson(res, 200, { ok: true, user })
      }
      if (req.method === 'GET' && path === '/video-desk/api/login/status') {
        const current = store.loadConfig()
        const hasCookie = Boolean(current.cookie)
        let user = ''
        if (hasCookie) {
          try {
            user = (await createBili({ cookie: current.cookie }).me()).uname || ''
          } catch {
            user = ''
          }
        }
        return sendJson(res, 200, { hasCookie, user })
      }
      if (req.method === 'POST' && path === '/video-desk/api/judge') {
        const body = await readJsonBody(req)
        const bvid = extractBvid(body.bvid)
        if (!bvid) return sendJson(res, 400, { error: 'bvid required' })
        try {
          const judge = await judgeVideo(ctx, store, bvid, body.question ? String(body.question) : '')
          return sendJson(res, 200, judge)
        } catch (error) {
          return sendJson(res, 200, { ok: false, error: String(error && error.message ? error.message : error) })
        }
      }
      if (req.method === 'POST' && path === '/video-desk/api/prefs') {
        const body = await readJsonBody(req)
        const level = ['any', 'beginner', 'intermediate', 'advanced'].includes(body.level) ? body.level : 'any'
        store.saveConfig({ level })
        return sendJson(res, 200, { ok: true, level })
      }
      if (req.method === 'GET' && path === '/video-desk/api/model') {
        const info = describeModel(store.loadConfig())
        const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
        return sendJson(res, 200, { ...info, harness: selection ? { provider: selection.provider, model: selection.model } : null })
      }
      if (req.method === 'POST' && path === '/video-desk/api/model') {
        const body = await readJsonBody(req)
        const current = modelConfigOf(store.loadConfig())
        const next = {
          mode: body.mode === 'custom' ? 'custom' : 'harness',
          baseUrl: body.baseUrl !== undefined ? String(body.baseUrl).trim() : current.baseUrl,
          model: body.model !== undefined ? String(body.model).trim() : current.model,
          apiKey: body.clearKey === true ? '' : (body.apiKey ? String(body.apiKey).trim() : current.apiKey),
          temperature: current.temperature,
          maxTokens: current.maxTokens,
        }
        store.saveConfig({ model: next })
        return sendJson(res, 200, describeModel(store.loadConfig()))
      }
      if (req.method === 'POST' && path === '/video-desk/api/model/test') {
        try {
          return sendJson(res, 200, await ping(ctx, store.loadConfig()))
        } catch (error) {
          return sendJson(res, 200, { ok: false, error: String(error && error.message ? error.message : error) })
        }
      }
      if (req.method === 'GET' && path === '/video-desk/api/library') {
        const config = store.loadConfig()
        const videos = store.listVideos().map((record) => ({
          bvid: record.bvid,
          title: record.title,
          author: record.author,
          duration: record.duration,
          score: record.score ?? null,
          scores: record.scores || null,
          verdict: record.verdict || '',
          lively: record.lively ?? null,
          skipRatio: record.skipRatio ?? null,
          flags: record.flags || [],
          status: record.status || 'new',
          note: record.note || '',
          hasTranscript: Boolean(record.hasTranscript),
          updatedAt: record.updatedAt,
        }))
        return sendJson(res, 200, {
          videos,
          root: store.root,
          hasCookie: Boolean(config.cookie),
          keywords: config.keywords || [],
          level: config.level || 'any',
        })
      }
      if (req.method === 'GET' && path === '/video-desk/api/video') {
        const bvid = url.searchParams.get('bvid') || ''
        const analysis = store.readVideoFile(bvid, 'analysis.json')
        if (!analysis) return sendJson(res, 404, { error: '该视频还没有分析结果，先让助手运行 video_ingest。' })
        return sendJson(res, 200, analysis)
      }
      if (req.method === 'POST' && path === '/video-desk/api/mark') {
        const body = await readJsonBody(req)
        if (!body.bvid) return sendJson(res, 400, { error: 'bvid required' })
        if (!store.getVideo(body.bvid)) return sendJson(res, 404, { error: 'unknown video' })
        const updated = store.upsertVideo(body.bvid, {
          ...(body.status ? { status: String(body.status) } : {}),
          ...(body.note !== undefined ? { note: String(body.note) } : {}),
        })
        return sendJson(res, 200, { ok: true, status: updated.status })
      }
      if (req.method === 'POST' && path === '/video-desk/api/remove') {
        const body = await readJsonBody(req)
        const bvid = extractBvid(body.bvid)
        if (!bvid) return sendJson(res, 400, { error: 'bvid required' })
        const library = store.loadLibrary()
        if (!library.videos[bvid]) return sendJson(res, 404, { error: 'unknown video' })
        delete library.videos[bvid]
        store.saveLibrary()
        return sendJson(res, 200, { ok: true })
      }
      if (req.method === 'POST' && path === '/video-desk/api/request') {
        const body = await readJsonBody(req)
        const need = String(body.need || '').trim()
        if (!need) return sendJson(res, 400, { error: '先写清楚你想要什么' })
        const limit = Math.min(10, Math.max(1, Number(body.limit) || 3))
        const minutes = Math.min(60, Math.max(1, Number(body.minutes) || 10))
        if (body.dryRun === true) {
          const message = await buildUserMessage(`需求：${need}`)
          return sendJson(res, 200, {
            dryRun: true,
            messageKeys: Object.keys(message || {}),
            agentCount: (ctx.get('agents')?.list?.() || []).length,
            limit,
            minutes,
          })
        }
        const text = [
          `【视频情报台 · 面板提交】我的需求：${need}`,
          `硬约束：本次筛选总共不超过 ${minutes} 分钟；最终只推荐 ${limit} 条，不要多给，也不要罗列所有候选。`,
          `执行方式：调用 video_recommend，参数 need="${need}", limit=${limit}, minutes=${minutes}；然后只写一段简短中文结论（每条一句理由 + 时间戳锚点）。`,
        ].join('\n')
        const wake = await wakeAgent(ctx, text)
        store.saveConfig({ lastRequest: { need, limit, minutes, at: new Date().toISOString() } })
        return sendJson(res, 200, { ok: true, limit, minutes, ...wake })
      }
      return sendJson(res, 404, { error: 'unknown route' })
    } catch (error) {
      return sendJson(res, 500, { error: String(error && error.message ? error.message : error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/video-desk', handler }))
}

export function apply (ctx, config = {}) {
  const store = createStore({ dataRoot: config.dataRoot })
  store.ensureDirs()

  const bili = () => {
    const current = store.loadConfig()
    const cookie = current.cookie || (current.sessdata ? `SESSDATA=${current.sessdata}` : '')
    return createBili({ cookie })
  }

  registerReadRoutes(ctx, store)

  ctx.tools.register({
    name: 'video_search',
    description: 'Search Bilibili for videos and return a cheap pre-ranked shortlist (no download, no transcript). Use this first when looking for videos about a topic; it costs nothing beyond the response. Each result carries a pre-score built from engagement and length, not from content.',
    parameters: parameters({
      keyword: { type: 'string', required: true, description: 'Search keywords, e.g. "Blender 拓扑" or "固态硬盘 选购".' },
      order: { type: 'string', enum: ['totalrank', 'click', 'pubdate', 'dm', 'stow'], description: 'Sort: totalrank (relevance, default), click (views), pubdate (newest), dm (danmaku), stow (favorites).' },
      limit: { type: 'integer', description: 'How many results to return, 1-30. Defaults to 12.' },
      minScore: { type: 'integer', description: 'Drop results whose pre-score is below this 0-100 value. Defaults to 0.' },
    }),
    output: textOutput,
    timeoutMs: 60000,
    isConcurrencySafe: () => true,
    async execute (args) {
      try {
        const limit = Math.min(30, Math.max(1, Number(args.limit) || 12))
        const results = await bili().search(args.keyword, { order: args.order || 'totalrank', limit: 30 })
        const ranked = results
          .map((item) => ({ ...item, ...preScore(item) }))
          .filter((item) => item.preScore >= (Number(args.minScore) || 0))
          .sort((a, b) => b.preScore - a.preScore)
          .slice(0, limit)
        if (ranked.length === 0) return { text: `没有搜到「${args.keyword}」的结果，换个关键词或降低 minScore。` }
        const lines = ranked.map((item, index) => {
          const engagement = item.play ? `播 ${formatNumber(item.play)} · 赞 ${formatNumber(item.like)} · 藏 ${formatNumber(item.favorites)}` : ''
          return [
            `${index + 1}. [预评 ${item.preScore}] ${item.bvid} 《${item.title}》`,
            `   ${item.author} · ${stamp(item.duration)} · ${dateOf(item.pubdate)} · ${engagement}`,
            item.why.length ? `   预评依据：${item.why.join(' / ')}` : '',
            item.description ? `   简介：${compact(item.description, 90)}` : '',
          ].filter(Boolean).join('\n')
        })
        return {
          text: [
            `搜索「${args.keyword}」· ${args.order || 'totalrank'} · 返回 ${ranked.length} 条（预评只基于元数据，不含内容判断）`,
            '',
            ...lines,
            '',
            '下一步：挑中的直接用 video_ingest 取字幕精读。',
          ].join('\n'),
        }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_ingest',
    description: 'Fetch one Bilibili video metadata and subtitle track, analyse it locally, store it in the local desk, and return an evidence digest: usefulness and density scores, filler flags, skip intervals with timestamps, highlight segments, and checkable claims. Requires a Bilibili login cookie for AI subtitles (see video_setup).',
    parameters: parameters({
      bvid: { type: 'string', required: true, description: 'BV id or a bilibili.com/video URL.' },
      force: { type: 'boolean', description: 'Re-fetch even when a stored analysis exists. Defaults to false.' },
    }),
    output: textOutput,
    timeoutMs: 120000,
    isConcurrencySafe: () => false,
    async execute (args) {
      try {
        const bvid = extractBvid(args.bvid)
        if (!bvid) return { text: 'ERROR: 没识别出 BV 号，请传 BV1... 或视频链接。' }
        if (!args.force && store.hasVideoFile(bvid, 'analysis.json')) {
          const cached = store.readVideoFile(bvid, 'analysis.json')
          return { text: `已入库（缓存）：${renderDigest(cached)}\n\n需要重新抓取请加 force: true。` }
        }
        const client = bili()
        const view = await client.view(bvid)
        const page = (view.pages && view.pages[0]) || { cid: view.cid, part: view.title }
        const player = await client.player(bvid, page.cid, view.aid)
        const subtitle = pickSubtitle(player, view)
        const meta = {
          bvid,
          title: view.title,
          author: view.owner?.name,
          mid: view.owner?.mid,
          duration: view.duration,
          pubdate: view.pubdate,
          desc: compact(view.desc, 600),
          stat: view.stat,
          tname: view.tname,
          tags: (view.tags || []).map((tag) => tag.tag_name),
          pages: (view.pages || []).length,
          url: videoUrl(bvid, 0),
          fetchedAt: new Date().toISOString(),
        }
        store.writeVideoFile(bvid, 'meta.json', meta)

        if (!subtitle) {
          store.upsertVideo(bvid, {
            title: meta.title,
            author: meta.author,
            duration: meta.duration,
            status: 'new',
            hasTranscript: false,
            score: null,
            publishedAt: meta.pubdate,
          })
          const loggedIn = Boolean(player?.login_mid)
          const list = player?.subtitle?.subtitles || []
          const langs = list.map((item) => `${item.lan}${item.subtitle_url ? '*' : ''}`).join(', ') || '空'
          return {
            text: [
              `《${meta.title}》 ${bvid} · ${meta.author} · ${stamp(meta.duration)}`,
              `字幕不可用：${loggedIn ? '该视频本身没有可读字幕轨（未开 AI 字幕 / 未上传 CC）' : '当前未登录 B站，AI 字幕对未登录客户端隐藏'}`,
              loggedIn ? '' : '解决：用 video_setup 写入 SESSDATA（一次即可，仅存本机）。',
              `诊断：player 字幕 ${list.length} 条 [${langs}] · view 字幕 ${(view?.subtitle?.list || []).length} 条 · need_login_subtitle=${player?.need_login_subtitle} · login_mid=${player?.login_mid || 0} · cid=${page.cid} · via=${player?.__via || '?'}`,
              `诊断原文：${JSON.stringify(player?.subtitle || {}).slice(0, 240)}`,
              '已保存元数据；它可以按元数据排队，但没有证据摘要。',
              `链接：${meta.url}`,
            ].filter(Boolean).join('\n'),
          }
        }

        const lines = await client.subtitle(subtitle.subtitle_url)
        const sentences = buildSentences(lines)
        const comments = await client.comments(view.aid, { limit: 15 })
        const storyboard = await client.storyboard(bvid, page.cid)
        const currentConfig = store.loadConfig()
        const result = withLinks(bvid, analyze({
          title: meta.title,
          duration: meta.duration,
          sentences,
          stat: meta.stat,
          description: meta.desc,
          keywords: currentConfig.keywords || [],
          comments,
          pubdate: meta.pubdate,
          level: currentConfig.level || 'any',
        }))
        result.meta = {
          bvid,
          title: meta.title,
          author: meta.author,
          duration: meta.duration,
          pubdate: meta.pubdate,
          stat: meta.stat,
          tname: meta.tname,
          tags: meta.tags,
          subtitle: {
            lan: subtitle.lan,
            lanDoc: subtitle.lan_doc,
            ai: subtitle.ai_type > 0 || String(subtitle.lan).startsWith('ai'),
          },
          comments: comments.slice(0, 10),
          storyboard: storyboard ? { frames: storyboard.index.length, first: storyboard.images[0] } : null,
        }
        store.writeVideoFile(bvid, 'transcript.json', { bvid, lang: subtitle.lan, lines })
        store.writeVideoFile(bvid, 'analysis.json', result)
        store.upsertVideo(bvid, {
          title: meta.title,
          author: meta.author,
          duration: meta.duration,
          publishedAt: meta.pubdate,
          status: 'new',
          hasTranscript: true,
          score: result.scores.overall,
          scores: result.scores,
          verdict: result.verdict?.label || '',
          lively: result.scores.lively,
          skipRatio: result.skipRatio,
          flags: result.flags,
          sentences: result.sentences,
          subtitleLang: subtitle.lan,
        })
        return { text: renderDigest(result) }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_batch',
    description: 'Ingest several Bilibili videos in one call: metadata plus subtitle analysis for each, all computed locally. Use it to screen a shortlist cheaply instead of one call per video. Cached videos are reused unless force is true.',
    parameters: parameters({
      bvids: { type: 'array', items: { type: 'string' }, required: true, description: 'BV ids or video URLs, 1-10 of them.' },
      force: { type: 'boolean', description: 'Re-fetch even when a stored analysis exists. Defaults to false.' },
    }),
    output: textOutput,
    timeoutMs: 300000,
    isConcurrencySafe: () => false,
    async execute (args) {
      try {
        const targets = [...new Set((args.bvids || []).map(extractBvid).filter(Boolean))].slice(0, 10)
        if (targets.length === 0) return { text: 'ERROR: 没有可识别的 BV 号。' }
        const client = bili()
        const rows = []
        const failures = []
        let streak = 0
        for (const bvid of targets) {
          try {
            if (!args.force && store.hasVideoFile(bvid, 'analysis.json')) {
              const cached = store.readVideoFile(bvid, 'analysis.json')
              rows.push(formatBatchRow(cached, '缓存'))
              continue
            }
            const outcome = await ingestQuietly(store, client, bvid)
            if (outcome.analysis) rows.push(formatBatchRow(outcome.analysis, '新读'))
            else failures.push(`${bvid}：${outcome.reason}`)
            streak = 0
          } catch (error) {
            failures.push(`${bvid}：${error.message}`)
            streak += 1
            if (streak >= 3) {
              failures.push('连续 3 条失败，疑似触发 B站风控：已提前停手，过几分钟再试。')
              break
            }
          }
        }
        const summary = rows.length
          ? [
            `批量入库 ${rows.length} 条（本地分析，未消耗模型 token）`,
            '',
            ...rows,
            '',
            failures.length ? `未能读取 ${failures.length} 条：` : '',
            ...failures.map((line) => `  · ${line}`),
          ].filter(Boolean).join('\n')
          : `没有成功入库的视频。\n${failures.join('\n')}`
        return { text: summary }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_recommend',
    description: 'Answer one shortlist request inside a hard budget: search Bilibili, screen candidates locally, and return ONLY `limit` picks with a reason each. Stops analysing when `minutes` is spent and reports what it dropped. Use this instead of letting the model browse candidate by candidate.',
    parameters: parameters({
      need: { type: 'string', required: true, description: 'What the user wants, in their own words.' },
      limit: { type: 'integer', description: 'How many videos to finally recommend, 1-10. Defaults to 3.' },
      minutes: { type: 'integer', description: 'Total screening budget in minutes, 1-60. Defaults to 10.' },
      keyword: { type: 'string', description: 'Optional explicit Bilibili search keywords; defaults to the request text.' },
    }),
    output: textOutput,
    timeoutMs: 600000,
    isConcurrencySafe: () => false,
    async execute (args) {
      try {
        const need = String(args.need || '').trim()
        if (!need) return { text: 'ERROR: 需要 need（你想要什么样的视频）。' }
        const limit = Math.min(10, Math.max(1, Number(args.limit) || 3))
        const budget = Math.min(60, Math.max(1, Number(args.minutes) || 10)) * 60000
        const deadline = Date.now() + budget
        const started = Date.now()
        const keyword = String(args.keyword || need).slice(0, 40)

        const client = bili()
        const found = await client.search(keyword, { limit: 30 })
        const pool = found
          .map((item) => ({ ...item, ...preScore(item) }))
          .sort((a, b) => b.preScore - a.preScore)
          .slice(0, 12)

        const analysed = []
        const rejected = { noSubtitle: 0, failed: 0 }
        let streak = 0
        for (const item of pool) {
          if (Date.now() > deadline - 4000) break
          try {
            const outcome = store.hasVideoFile(item.bvid, 'analysis.json')
              ? { analysis: store.readVideoFile(item.bvid, 'analysis.json') }
              : await ingestQuietly(store, client, item.bvid)
            if (outcome.analysis) analysed.push({ item, analysis: outcome.analysis, relevance: relevanceOf(need, outcome.analysis) })
            else rejected.noSubtitle++
            streak = 0
          } catch {
            rejected.failed++
            streak += 1
            if (streak >= 3) {
              rejected.stopped = true
              break
            }
          }
        }

        if (analysed.length === 0) {
          return {
            text: [
              `按「${need}」筛了 ${pool.length} 条候选，没有一条拿到可读字幕。`,
              `无字幕 ${rejected.noSubtitle} 条 · 失败 ${rejected.failed} 条 · 预算 ${Math.round(budget / 60000)} 分钟`,
              '建议换个关键词，或者放宽到"只要有元数据也行"。',
            ].join('\n'),
          }
        }

        const ranked = analysed
          .map((entry) => ({
            ...entry,
            rank: 0.55 * ((entry.analysis.scores?.overall || 0) / 100) + 0.3 * entry.relevance + 0.15 * ((entry.analysis.scores?.engagement || 0) / 100),
          }))
          .sort((a, b) => b.rank - a.rank)
          .slice(0, limit)

        for (const pick of ranked) {
          store.upsertVideo(pick.analysis.meta.bvid, { status: 'queued', recommendedFor: need })
        }

        const dropped = analysed.length - ranked.length
        return {
          text: [
            `需求：「${need}」 · 候选 ${pool.length} 条 · 实读 ${analysed.length} 条 · 用时 ${Math.round((Date.now() - started) / 1000)}s / 预算 ${Math.round(budget / 60000)} 分钟`,
            `最终只推荐 ${ranked.length} 条（已标记为"待看"）：`,
            '',
            ...ranked.map((pick, index) => formatPick(pick, index + 1)),
            '',
            `其余 ${dropped} 条已读但不是最优；另有 ${rejected.noSubtitle} 条无字幕、${rejected.failed} 条读取失败${rejected.stopped ? '（连续失败，疑似风控，已提前停手）' : ''}。`,
            '把想看的标"已看"或"跳过"即可，片库里可以直接删。',
          ].join('\n'),
        }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_judge',
    description: 'Ask the configured model for a short verdict on one stored video: worth watching or not, for whom, and the three points that matter — grounded in the locally computed digest. Uses the Harness default model unless the panel configured another OpenAI-compatible API.',
    parameters: parameters({
      bvid: { type: 'string', required: true, description: 'BV id or URL of an ingested video.' },
      question: { type: 'string', description: 'An optional specific question, e.g. "它说的渲染流程靠谱吗".' },
      force: { type: 'boolean', description: 'Ignore a cached verdict and call the model again.' },
    }),
    output: textOutput,
    timeoutMs: 180000,
    isConcurrencySafe: () => false,
    async execute (args) {
      try {
        const bvid = extractBvid(args.bvid)
        const judge = await judgeVideo(ctx, store, bvid, args.question)
        const label = judge.mode === 'custom' ? '自定义 API' : 'Harness 默认'
        return { text: `${judge.text}\n\n（${judge.cached ? '缓存 · ' : ''}${label} · ${judge.model}）` }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_read',
    description: 'Read the stored transcript of an ingested video. Pass a query to get only the lines that mention it, or from/to to read a time range. Lines are phrase-level with timestamps; use it to verify a specific statement instead of re-reading the whole transcript.',
    parameters: parameters({
      bvid: { type: 'string', required: true, description: 'BV id or URL of an ingested video.' },
      query: { type: 'string', description: 'Only return lines containing this text (case-insensitive).' },
      from: { type: 'number', description: 'Start time in seconds.' },
      to: { type: 'number', description: 'End time in seconds.' },
      limit: { type: 'integer', description: 'Maximum lines to return, 1-200. Defaults to 60.' },
    }),
    output: textOutput,
    timeoutMs: 30000,
    isConcurrencySafe: () => true,
    async execute (args) {
      try {
        const bvid = extractBvid(args.bvid)
        const transcript = store.readVideoFile(bvid, 'transcript.json')
        if (!transcript) return { text: `ERROR: ${bvid} 还没有字幕，先运行 video_ingest。` }
        const limit = Math.min(200, Math.max(1, Number(args.limit) || 60))
        const needle = args.query ? String(args.query).toLowerCase() : null
        const lines = transcript.lines.filter((line) => {
          if (args.from !== undefined && line.from < args.from) return false
          if (args.to !== undefined && line.from > args.to) return false
          if (needle && !line.text.toLowerCase().includes(needle)) return false
          return true
        })
        if (lines.length === 0) return { text: `没有匹配的行（共 ${transcript.lines.length} 行）。` }
        const shown = lines.slice(0, limit)
        return {
          text: [
            `${bvid} · 字幕 ${transcript.lang} · 共 ${transcript.lines.length} 行 · 命中 ${lines.length} 行${lines.length > limit ? `（显示前 ${limit}）` : ''}`,
            ...shown.map((line) => `[${stamp(line.from)}] ${line.text}`),
            '',
            `播放跳转：${videoUrl(bvid, shown[0].from)}`,
          ].join('\n'),
        }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_library',
    description: 'Work with the local video desk: list stored videos with scores, inspect one record, or mark a video watched/skipped/reference with a note. Nothing here touches the network.',
    parameters: parameters({
      action: { type: 'string', required: true, enum: ['list', 'get', 'mark', 'remove', 'stats'], description: 'list (score-sorted shortlist), get (one record), mark (set status/note), remove (drop from the desk), stats (counts).' },
      bvid: { type: 'string', description: 'Target video for get/mark/remove.' },
      status: { type: 'string', enum: ['new', 'queued', 'watched', 'skipped', 'reference'], description: 'For mark: the new status.' },
      note: { type: 'string', description: 'For mark: a short note kept with the record.' },
      minScore: { type: 'integer', description: 'For list: only records at or above this score.' },
      limit: { type: 'integer', description: 'For list: maximum records, 1-100. Defaults to 20.' },
    }),
    output: textOutput,
    timeoutMs: 15000,
    isConcurrencySafe: () => true,
    async execute (args) {
      try {
        const records = store.listVideos()
        if (args.action === 'stats') {
          const byStatus = {}
          for (const record of records) byStatus[record.status || 'new'] = (byStatus[record.status || 'new'] || 0) + 1
          const scored = records.filter((record) => typeof record.score === 'number')
          const average = scored.length ? Math.round(scored.reduce((sum, record) => sum + record.score, 0) / scored.length) : 0
          return {
            text: [
              `本机片库：${records.length} 条 · 已出分 ${scored.length} 条 · 平均 ${average} 分`,
              Object.entries(byStatus).map(([status, count]) => `${status}: ${count}`).join(' · ') || '（空）',
              `数据目录：${store.root}`,
            ].join('\n'),
          }
        }
        if (args.action === 'list') {
          const limit = Math.min(100, Math.max(1, Number(args.limit) || 20))
          const minScore = Number(args.minScore) || 0
          const filtered = records
            .filter((record) => (record.score || 0) >= minScore)
            .filter((record) => !args.status || (record.status || 'new') === args.status)
            .sort((a, b) => (b.score || 0) - (a.score || 0))
            .slice(0, limit)
          if (filtered.length === 0) return { text: '片库为空，或用 video_ingest 抓几条视频。' }
          return {
            text: [
              `片库 ${filtered.length}/${records.length} 条（按分数排序）`,
              ...filtered.map((record) => `${record.score ?? '-'} 分 · ${record.status || 'new'} · ${record.bvid} 《${compact(record.title, 40)}》 ${record.author || ''} ${stamp(record.duration || 0)}`),
            ].join('\n'),
          }
        }
        const bvid = extractBvid(args.bvid)
        if (!bvid) return { text: 'ERROR: 这个操作需要 bvid。' }
        const record = store.getVideo(bvid)
        if (args.action === 'get') {
          if (!record) return { text: `${bvid} 不在片库里。` }
          const analysis = store.readVideoFile(bvid, 'analysis.json')
          return { text: analysis ? renderDigest(analysis) : JSON.stringify(record, null, 2) }
        }
        if (args.action === 'mark') {
          if (!record) return { text: `${bvid} 不在片库里，先 video_ingest。` }
          const updated = store.upsertVideo(bvid, {
            ...(args.status ? { status: args.status } : {}),
            ...(args.note ? { note: args.note } : {}),
          })
          return { text: `已更新 ${bvid}：状态 ${updated.status} · 分数 ${updated.score ?? '-'}${updated.note ? ` · 备注 ${updated.note}` : ''}` }
        }
        if (args.action === 'remove') {
          if (!store.getVideo(bvid)) return { text: `${bvid} 不在片库里。` }
          const library = store.loadLibrary()
          delete library.videos[bvid]
          store.saveLibrary()
          return { text: `已从片库移除 ${bvid}（本地文件保留在 ${store.root}\\videos\\${bvid}）。` }
        }
        return { text: 'ERROR: 未知 action。' }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })

  ctx.tools.register({
    name: 'video_setup',
    description: 'Check or set the Bilibili login used to read AI/CC subtitles. The cookie is written only to this machine desk data directory and is sent only to bilibili.com. Use action=status first; without a login, most videos have no readable subtitle.',
    parameters: parameters({
      action: { type: 'string', required: true, enum: ['status', 'login', 'set-cookie', 'clear-cookie', 'add-keyword', 'remove-keyword'], description: 'status, login (shows the QR entry point), set-cookie, clear-cookie, add-keyword, remove-keyword.' },
      cookie: { type: 'string', description: 'For set-cookie: the Cookie header value, at minimum SESSDATA=...; you may paste the whole browser cookie.' },
      keyword: { type: 'string', description: 'For add-keyword/remove-keyword: a topic keyword used to tag transcripts.' },
    }),
    output: textOutput,
    timeoutMs: 30000,
    isConcurrencySafe: false,
    async execute (args) {
      try {
        const current = store.loadConfig()
        if (args.action === 'login') {
          return { text: '扫码登录在界面里：左侧栏「视频情报台」→ 顶部「扫码登录」→ 用手机 B站 扫一下并确认。登录态只存本机。' }
        }
        if (args.action === 'set-cookie') {
          if (!args.cookie || !/SESSDATA=/i.test(String(args.cookie))) return { text: 'ERROR: cookie 里至少要含 SESSDATA=...（从浏览器开发者工具复制）。' }
          store.saveConfig({ cookie: String(args.cookie).trim() })
          try {
            const nav = await bili().wbiKeys()
            return { text: `已保存 cookie（仅本机）。WBI 通道可用：img_key ${nav.imgKey.slice(0, 6)}…。建议立刻 video_ingest 一条视频验证字幕是否可读。` }
          } catch (error) {
            return { text: `cookie 已保存，但联网自检失败：${error.message}` }
          }
        }
        if (args.action === 'clear-cookie') {
          store.saveConfig({ cookie: '', sessdata: '' })
          return { text: '已清除本机保存的 B站 cookie。' }
        }
        if (args.action === 'add-keyword' || args.action === 'remove-keyword') {
          if (!args.keyword) return { text: 'ERROR: 需要 keyword。' }
          const keywords = new Set(current.keywords || [])
          if (args.action === 'add-keyword') keywords.add(String(args.keyword).trim())
          else keywords.delete(String(args.keyword).trim())
          store.saveConfig({ keywords: [...keywords] })
          return { text: `关注关键词：${[...keywords].join('、') || '（空）'}` }
        }
        const hasCookie = Boolean(current.cookie)
        const masked = hasCookie ? current.cookie.replace(/SESSDATA=([^;]{4})[^;]*/i, 'SESSDATA=$1****') : ''
        return {
          text: [
            `登录状态：${hasCookie ? '已保存 cookie' : '未登录（AI 字幕会被隐藏）'}`,
            hasCookie ? `cookie 摘要：${compact(masked, 80)}` : '用 action=set-cookie 写入 SESSDATA。',
            `关注关键词：${(current.keywords || []).join('、') || '（空）'}`,
            `数据目录：${store.root}`,
          ].join('\n'),
        }
      } catch (error) {
        return { text: errorText(error) }
      }
    },
  })
}
