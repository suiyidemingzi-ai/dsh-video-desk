/**
 * Deterministic, zero-token analysis of a transcript.
 * Everything here runs locally: sentence rebuilding, filler/ad detection,
 * usefulness scoring, skip intervals, highlight segments and claim extraction.
 */
import { stamp, videoUrl } from './bili.js'

const NUMBER_RE = /\d+(?:\.\d+)?\s*(?:%|％|倍|万|亿|千|百|元|块|秒|分钟|小时|天|周|个月|年|次|个|帧|度|页|步|kg|g|cm|mm|km|m|GB|MB|TB|W|V|Hz|fps|px|核|线程|分辨率|bit|k|K)/i
const STEP_RE = /(第一步|第二步|第三步|第四步|首先|其次|然后|接着|最后|接下来|下一步|点击|点选|选择|打开|输入|设置|拖动|拖拽|按下|安装|导入|导出|保存|复制|粘贴|执行|运行|勾选|取消勾选|调成|调整|替换|删除)/
const EVIDENCE_RE = /(根据|据[^，。]{0,8}(?:报道|统计|数据|研究|调查)|来源|引用|论文|官方|文档|实测|测试|实验|数据显示|报告|白皮书|国标|标准)/
// A claim worth verifying has a measurable quantity or an explicit comparison.
const CLAIM_NUMBER_RE = /\d+(?:\.\d+)?\s*(?:%|％|倍|万|亿|元|块|GB|MB|TB|W|Hz|fps|px|核|线程|年|个月|小时|分钟|秒|版本|版)/i
const CLAIM_COMPARE_RE = /(比[^，。]{0,12}(?:快|慢|强|弱|高|低|便宜|贵|省)|超过|低于|等于|翻倍|提升\d|下降\d|少了|多了|相当于)/
const ABSOLUTE_RE = /(最好|最强|最快|最便宜|最安全|第一|唯一|必须|绝对|百分百|100%|永远|从来|所有|全部|没有一个|一定|肯定|毫无|完全)/
const AD_RE = /(一键三连|三连|点赞|投币|收藏|关注|加群|QQ群|qq群|微信|公众号|私信|评论区|弹幕|下次一定|转发|淘宝|店铺|优惠|链接在|简介里|小黄车|带货|下单|购买|课程|训练营|扫码)/
const HEDGE_RE = /(据说|听说|网传|有人说|据说|好像|可能吧|大概|不确定)/
// Liveliness is a text-only proxy: emphasis, rhetorical questions, worked examples,
// and analogies are what make an explanation feel non-dry. Audio tone and editing
// cannot be measured here, so this dimension is deliberately conservative.
const LIVELY_RE = /(注意|千万|一定要|其实|说白了|换句话说|举个例子|比如|例如|假设|想象一下|就像|相当于|踩坑|翻车|坑|好玩|有意思|惊喜|注意看|仔细看|关键是|重点是|记住)/
const QUESTION_RE = /(为什么|怎么办|怎么|如何|是不是|对吧|有没有|为啥)/
const EXCLAIM_RE = /[！!]/
// Depth and staleness: the two things a viewer is actually harmed by.
const BASIC_RE = /(零基础|新手|入门|小白|初学|什么是|基础概念|快速了解|从零开始|一条视频讲清|新手向)/
const ADVANCED_RE = /(原理|底层|源码|实现细节|架构|调优|性能|实测|对比测试|benchmark|进阶|深入|踩坑|实战|参数|算法|协议|延迟|带宽|功耗|基准)/
const CORRECTION_RE = /(不对|错了|有误|误导|过时|早就|已经不支持|其实是错|谣言|假的|别再)/
const STALE_RE = /(?:20\d{2})\s*年?|(?:v|V)?\d+\.\d+(?:\.\d+)?\s*版|第[一二三四五六七八九十]+代/
// Overclaims only. Instructional absolutes ("必须勾选", "全部选中") are normal
// tutorial language and must not be read as unverifiable assertions.
const OVERCLAIM_RE = /(最好|最强|最快|最便宜|最安全|唯一|百分百|100%|绝对|从来没有|没有一个|秒杀|吊打|完胜|无敌)/
const CLAIM_VERB_RE = /(是|为|等于|达到|超过|比|会让|能|可以|支持|不支持)/
// Completeness: what the video promised, whether it actually covered it, and
// whether the narration stops short or trails off.
const PARTIAL_RE = /(下一期|下期|后面再讲|之后再讲|这里不展开|先跳过|略过|简单说一下|篇幅有限|不细说|暂时不讲|以后再说|这里就不讲)/
const ENDING_RE = /(这样就完成|搞定|大功告成|以上就是|总结一下|最后总结|全部完成|就做好了|就完成了|收工)/
const STEP_ORDINAL_RE = /第([一二三四五六七八九十])步/g
const CLICKBAIT_RE = /(震惊|必看|千万不要|99%|看完|揭秘|真相|死磕|吊打|封神|yyds|绝了|慎入|后悔|不看后悔|保姆级)/
const STOP = new Set(['这个', '那个', '就是', '然后', '所以', '但是', '因为', '可以', '我们', '你们', '他们', '一下', '一个', '这样', '那样', '其实', '现在', '什么', '怎么', '这里', '那里'])

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))
const saturate = (value) => clamp(value)

/** Rebuild readable sentences from phrase-level subtitle lines. */
export function buildSentences (lines) {
  const sentences = []
  let current = null
  const flush = () => {
    if (!current) return
    const text = current.text.trim()
    if (text.length > 1) sentences.push({ start: current.start, end: current.end, text })
    current = null
  }
  for (const line of lines) {
    const text = String(line.text || '').replace(/\s+/g, '')
    if (!text) continue
    if (!current) {
      current = { start: line.from, end: line.to, text }
    } else if (line.from - current.end > 1.2 || current.text.length > 60) {
      flush()
      current = { start: line.from, end: line.to, text }
    } else {
      current.text += text
      current.end = line.to
    }
    if (/[。！？!?]$/.test(current.text) || current.text.length > 90) flush()
  }
  flush()
  return sentences
}

function hitCount (sentences, re) {
  let hits = 0
  for (const sentence of sentences) if (re.test(sentence.text)) hits++
  return hits
}

function bigrams (text) {
  const clean = text.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, '')
  const set = new Set()
  for (let i = 0; i < clean.length - 1; i++) set.add(clean.slice(i, i + 2))
  return set
}

function duplicateRatio (sentences) {
  if (sentences.length < 6) return 0
  const seen = new Set()
  let duplicate = 0
  for (const sentence of sentences) {
    const key = sentence.text.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, '').slice(0, 24)
    if (key.length < 8) continue
    if (seen.has(key)) duplicate++
    else seen.add(key)
  }
  return duplicate / sentences.length
}

function engagementScore (stat) {
  if (!stat) return 0.5
  const view = Math.max(1, stat.view || 1)
  const like = (stat.like || 0) / view
  const coin = (stat.coin || 0) / view
  const fav = (stat.favorite || 0) / view
  const dm = (stat.danmaku || 0) / view
  return saturate(like * 4 + coin * 8 + fav * 5 + dm * 2)
}

function titleCoverage (title, sentences) {
  const grams = bigrams(title)
  if (grams.size === 0) return 0.5
  const text = sentences.map((sentence) => sentence.text).join('')
  let covered = 0
  for (const gram of grams) if (text.includes(gram)) covered++
  return clamp(covered / grams.size)
}

/** Group the transcript into fixed windows for skip detection. */
function windows (sentences, duration, size = 30) {
  const buckets = new Map()
  for (const sentence of sentences) {
    const index = Math.floor(sentence.start / size)
    if (!buckets.has(index)) buckets.set(index, [])
    buckets.get(index).push(sentence)
  }
  const out = []
  const count = Math.max(1, Math.ceil(duration / size))
  for (let index = 0; index < count; index++) {
    const items = buckets.get(index) || []
    out.push({ index, start: index * size, end: Math.min(duration, (index + 1) * size), items })
  }
  return out
}

export function analyze ({
  title = '',
  duration = 0,
  sentences = [],
  stat = null,
  description = '',
  keywords = [],
  comments = [],
  pubdate = 0,
  level = 'any',
} = {}) {
  const total = sentences.length
  const chars = sentences.reduce((sum, sentence) => sum + sentence.text.length, 0)
  const minutes = Math.max(1 / 60, duration / 60)
  const nowYear = new Date().getFullYear()
  const per100 = (hits) => (total === 0 ? 0 : (hits / total) * 100)

  const numbers = hitCount(sentences, NUMBER_RE)
  const steps = hitCount(sentences, STEP_RE)
  const evidence = hitCount(sentences, EVIDENCE_RE)
  const absolute = hitCount(sentences, ABSOLUTE_RE)
  const ads = hitCount(sentences, AD_RE)
  const hedges = hitCount(sentences, HEDGE_RE)

  const practical = saturate(per100(steps) / 14)
  const density = saturate(per100(numbers) / 12)
  const sourced = saturate(per100(evidence) / 8)
  const engagement = engagementScore(stat)
  const coverage = titleCoverage(title, sentences)
  const livelyHits = hitCount(sentences, LIVELY_RE)
  const questionHits = hitCount(sentences, QUESTION_RE)
  const exclaimHits = hitCount(sentences, EXCLAIM_RE)
  const livelyRaw = per100(livelyHits) * 1.0 + per100(questionHits) * 0.8 + per100(exclaimHits) * 0.6
  // Speaking rate in a comfortable band reads as engaged narration; crawling or
  // machine-gun delivery both drag the score down.
  const speechRate = chars / minutes
  const paceFit = speechRate < 120 ? 0.35 : speechRate < 180 ? 0.7 : speechRate <= 420 ? 1 : speechRate <= 520 ? 0.75 : 0.5
  const lively = saturate((livelyRaw / 26) * 0.8 + paceFit * 0.2)
  const adPenalty = saturate(per100(ads) / 12)
  const hedgePenalty = saturate(per100(hedges) / 20)
  const duplicate = duplicateRatio(sentences)
  const clickbait = CLICKBAIT_RE.test(title) ? 0.06 : 0
  const absoluteUnbacked = sentences.filter((sentence) => OVERCLAIM_RE.test(sentence.text) && !EVIDENCE_RE.test(sentence.text) && CLAIM_VERB_RE.test(sentence.text)).length
  const correctionComments = (comments || []).filter((comment) => CORRECTION_RE.test(comment.text || '')).length
  const commentCorrectionRate = comments.length > 0 ? correctionComments / comments.length : 0
  const misinfoRisk = saturate((Math.max(0, per100(absoluteUnbacked) - 1.5) / 12) * 0.55 + commentCorrectionRate * 0.75)

  // 2) Outdated material: old years/versions in the narration plus the video's own age.
  const yearMentions = (sentences.map((sentence) => sentence.text).join(' ').match(/20\d{2}/g) || [])
    .map(Number)
    .filter((year) => year >= 2010 && year <= nowYear)
  const oldYearMentions = yearMentions.filter((year) => year <= nowYear - 2).length
  const ageYears = pubdate ? (Date.now() / 1000 - pubdate) / (365 * 86400) : 0
  const staleRisk = saturate(Math.min(1, oldYearMentions / 3) * 0.55 + Math.min(1, Math.max(0, ageYears) / 2) * 0.45)

  // 3) Too basic, judged against what the viewer asked for.
  const basicHits = hitCount(sentences, BASIC_RE)
  const advancedHits = hitCount(sentences, ADVANCED_RE)
  const basicLevel = saturate((per100(basicHits) + (BASIC_RE.test(title) ? 1.5 : 0)) / (per100(basicHits) + per100(advancedHits) + 2.5))
  const tooBasicPenalty = level === 'advanced'
    ? saturate(basicLevel * 1.25)
    : level === 'intermediate'
      ? saturate((basicLevel - 0.45) * 1.8)
      : 0

  // 4) Completeness: promise vs. delivery, plus whether the walkthrough closes.
  const promisedGrams = bigrams(`${title} ${description}`.trim())
  const transcriptText = sentences.map((sentence) => sentence.text).join('')
  let promisedCovered = 0
  for (const gram of promisedGrams) if (transcriptText.includes(gram)) promisedCovered++
  const promisedCoverage = promisedGrams.size === 0 ? 0.5 : clamp(promisedCovered / promisedGrams.size)
  const partialHits = hitCount(sentences, PARTIAL_RE)
  const partialRatio = saturate(per100(partialHits) / 8)
  const tail = sentences.slice(Math.floor(sentences.length * 0.85))
  const endingComplete = tail.length > 0 && tail.some((sentence) => ENDING_RE.test(sentence.text)) ? 1 : 0.3
  const ordinals = new Set()
  for (const sentence of sentences) {
    STEP_ORDINAL_RE.lastIndex = 0
    let match
    while ((match = STEP_ORDINAL_RE.exec(sentence.text)) !== null) ordinals.add(match[1])
  }
  const ORDER = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十']
  let stepContinuity = 0.5
  if (ordinals.size > 1) {
    const indices = [...ordinals].map((value) => ORDER.indexOf(value)).filter((index) => index >= 0).sort((a, b) => a - b)
    let gaps = 0
    for (let i = 1; i < indices.length; i++) if (indices[i] - indices[i - 1] > 1) gaps++
    stepContinuity = clamp(1 - gaps / Math.max(1, indices.length - 1))
  }
  const completeness = saturate(0.45 * promisedCoverage + 0.25 * (1 - partialRatio) + 0.15 * endingComplete + 0.15 * stepContinuity)
  const incompletePenalty = saturate(1 - completeness)

  const positive = 0.32 * practical + 0.20 * density + 0.12 * sourced + 0.16 * engagement + 0.12 * coverage + 0.08 * (1 - Math.max(staleRisk, basicLevel * 0.6))
  // Penalty order is deliberate: wrong > outdated > shallow > incomplete > promotional.
  const penalty = 0.28 * misinfoRisk + 0.18 * staleRisk + 0.14 * tooBasicPenalty + 0.10 * incompletePenalty + 0.06 * adPenalty + 0.03 * hedgePenalty + 0.03 * duplicate + clickbait
  const overall = Math.round(clamp(positive - penalty) * 100)

  const flags = []
  if (total === 0) flags.push('no-transcript')
  if (per100(steps) < 2 && per100(numbers) < 2) flags.push('shallow-content')
  if (misinfoRisk >= 0.5) flags.push('misinfo-risk')
  if (staleRisk >= 0.5) flags.push('outdated')
  if (tooBasicPenalty >= 0.45) flags.push('too-basic')
  if (incompletePenalty >= 0.5) flags.push('incomplete')
  if (adPenalty > 0.35) flags.push('promo-heavy')
  if (duplicate > 0.25) flags.push('repetitive')
  if (coverage < 0.25 && total > 20) flags.push('title-off-topic')
  if (hedgePenalty > 0.4) flags.push('hedged-claims')
  if (duration > 0 && chars / minutes < 40) flags.push('low-speech-rate')
  if (CLICKBAIT_RE.test(title)) flags.push('clickbait-title')

  const skip = []
  for (const bucket of windows(sentences, duration)) {
    if (bucket.items.length === 0) continue
    const bucketAds = bucket.items.filter((sentence) => AD_RE.test(sentence.text)).length
    const bucketSignal = bucket.items.filter((sentence) => STEP_RE.test(sentence.text) || NUMBER_RE.test(sentence.text)).length
    const bucketChars = bucket.items.reduce((sum, sentence) => sum + sentence.text.length, 0)
    if (bucketSignal === 0 && (bucketAds >= 2 || bucketChars < 40)) {
      skip.push({
        start: bucket.start,
        end: bucket.end,
        reason: bucketAds >= 2 ? 'promo/filler' : 'low-information',
        at: stamp(bucket.start),
      })
    }
  }

  const scored = sentences.map((sentence) => {
    let score = 0
    if (STEP_RE.test(sentence.text)) score += 3
    if (NUMBER_RE.test(sentence.text)) score += 3
    if (EVIDENCE_RE.test(sentence.text)) score += 2
    if (ABSOLUTE_RE.test(sentence.text)) score += 1
    if (AD_RE.test(sentence.text)) score -= 4
    score += Math.min(2, sentence.text.length / 30)
    return { ...sentence, score }
  })

  const highlights = []
  for (const candidate of [...scored].sort((a, b) => b.score - a.score)) {
    if (candidate.score < 2.5) break
    const last = highlights[highlights.length - 1]
    if (last && candidate.start > last.end && candidate.start - last.end < 20) {
      last.end = Math.max(last.end, candidate.end)
      if (last.text.length < 160) last.text += ' ' + candidate.text
      continue
    }
    highlights.push({ start: candidate.start, end: candidate.end, text: candidate.text.slice(0, 160) })
    if (highlights.length >= 8) break
  }
  highlights.sort((a, b) => a.start - b.start)

  const claims = []
  const seenClaim = new Set()
  for (const sentence of sentences) {
    if (sentence.text.length < 12) continue
    const text = sentence.text
    // A claim worth verifying carries a measurable number, an explicit comparison,
    // or a hard absolute statement. Procedural narration ("第一步…") does not.
    const measurable = CLAIM_NUMBER_RE.test(text)
    const comparison = CLAIM_COMPARE_RE.test(text)
    const absolute = ABSOLUTE_RE.test(text) && /(是|为|等于|达到|属于)/.test(text)
    if (!measurable && !comparison && !absolute) continue
    if (STEP_RE.test(text) && !measurable && !comparison) continue
    const key = text.replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, '').slice(0, 20)
    if (seenClaim.has(key)) continue
    seenClaim.add(key)
    const cleaned = text.replace(/[，。！？、,]/g, ' ').trim()
    const query = cleaned.split(' ').filter((part) => part.length > 1 && !STOP.has(part)).join(' ').slice(0, 26)
    claims.push({ at: sentence.start, time: stamp(sentence.start), text: text.slice(0, 70), query })
    if (claims.length >= 10) break
  }

  const keywordHits = []
  for (const keyword of keywords) {
    if (!keyword) continue
    const count = sentences.filter((sentence) => sentence.text.includes(keyword)).length
    if (count > 0) keywordHits.push({ keyword, count })
  }

  const skipSeconds = skip.reduce((sum, item) => sum + Math.max(0, item.end - item.start), 0)
  const skipRatio = duration > 0 ? Math.min(1, skipSeconds / duration) : 0
  const practicalScore = Math.round(practical * 100)
  const livelyScore = Math.round(lively * 100)
  const verdict = (() => {
    if (total === 0) return { tier: 'unknown', label: '—', reason: '没有字幕，无法判断' }
    const misinfo = Math.round(misinfoRisk * 100)
    const stale = Math.round(staleRisk * 100)
    const tooBasic = Math.round(tooBasicPenalty * 100)
    if (misinfo >= 55) return { tier: 'skip', label: '先别信', reason: `错误信息风险 ${misinfo}：无来源的绝对化说法，或高赞评论在纠错` }
    if (practicalScore < 35) return { tier: 'skip', label: '跳过', reason: `实用 ${practicalScore} 分，既没有可操作步骤也没有具体数字` }
    if (stale >= 55) return { tier: 'skip', label: '已过时', reason: `陈旧度 ${stale}：${oldYearMentions} 处旧年份/旧版本，视频已 ${ageYears.toFixed(1)} 年` }
    if (tooBasic >= 45) return { tier: 'skip', label: '过于基础', reason: `基础度 ${tooBasic}，低于你设定的水平（${level === 'advanced' ? '进阶' : '中等'}）` }
    if (incompletePenalty >= 0.55) return { tier: 'clips', label: '信息不全', reason: `完整度 ${Math.round(completeness * 100)}：承诺的内容没讲全，或步骤有跳号、结尾没收住` }
    if (skipRatio > 0.3) return { tier: 'clips', label: '只看片段', reason: `水段占 ${Math.round(skipRatio * 100)}%，直接跳到重点` }
    if (livelyScore < 40) return { tier: 'dry', label: '干货但枯燥', reason: `实用 ${practicalScore}、生动 ${livelyScore}，适合当资料不适合当娱乐` }
    return { tier: 'watch', label: '值得看', reason: `实用 ${practicalScore}、生动 ${livelyScore}、错误风险 ${misinfo}、陈旧 ${stale}` }
  })()

  return {
    duration,
    chars,
    sentences: total,
    charsPerMinute: Math.round(chars / minutes),
    scores: {
      overall,
      practical: practicalScore,
      density: Math.round(density * 100),
      sourced: Math.round(sourced * 100),
      engagement: Math.round(engagement * 100),
      coverage: Math.round(coverage * 100),
      lively: livelyScore,
      basicLevel: Math.round(basicLevel * 100),
      completeness: Math.round(completeness * 100),
    },
    penalties: {
      misinfo: Math.round(misinfoRisk * 100),
      stale: Math.round(staleRisk * 100),
      tooBasic: Math.round(tooBasicPenalty * 100),
      incomplete: Math.round(incompletePenalty * 100),
      promo: Math.round(adPenalty * 100),
      hedged: Math.round(hedgePenalty * 100),
      duplicate: Math.round(duplicate * 100),
    },
    verdict,
    skipRatio: Math.round(skipRatio * 100),
    flags,
    skip,
    highlights,
    claims,
    keywordHits,
    stats: { numbers, steps, evidence, absolute, ads, hedges, lively: livelyHits, questions: questionHits },
  }
}

/** Attach watch links to a finished analysis. */
export function withLinks (bvid, result) {
  result.links = {
    video: videoUrl(bvid, 0),
    highlights: result.highlights.map((item) => ({ at: stamp(item.start), url: videoUrl(bvid, item.start) })),
    skips: result.skip.map((item) => ({ at: stamp(item.start), end: stamp(item.end), url: videoUrl(bvid, item.start), reason: item.reason })),
  }
  result.claims = result.claims.map((claim) => ({ ...claim, url: videoUrl(bvid, claim.at) }))
  return result
}

/** Metadata-only pre-score used by search, before any transcript is fetched. */
export function preScore (item) {
  const view = Math.max(1, item.play || 1)
  const likeRate = (item.like || 0) / view
  const coinRate = (item.coin || 0) / view
  const favRate = (item.favorites || 0) / view
  const dmRate = (item.danmaku || 0) / view
  const engagement = clamp(likeRate * 4 + coinRate * 8 + favRate * 5 + dmRate * 2)
  const popularity = clamp(Math.log10(view + 1) / 6)
  const minutes = (item.duration || 0) / 60
  const lengthFit = minutes <= 2 ? 0.2 : minutes <= 6 ? 0.55 : minutes <= 45 ? 1 : 0.7
  const clickbait = CLICKBAIT_RE.test(item.title || '') ? 0.2 : 0
  const leadGen = /(加群|qq群|扣扣裙|领取|安装包|免费|私信|主页简介|微信|扫码|课程)/i.test(item.description || '') ? 0.12 : 0
  const descBonus = (item.description || '').length > 40 ? 0.06 : 0
  const ageDays = item.pubdate ? (Date.now() / 1000 - item.pubdate) / 86400 : 999
  const recency = clamp(1 - ageDays / 400)
  const score = Math.round(clamp(0.40 * engagement + 0.22 * lengthFit + 0.13 * popularity + 0.13 * recency + descBonus - clickbait - leadGen) * 100)
  const why = []
  if (engagement > 0.5) why.push('互动率高')
  if (lengthFit >= 1) why.push('时长适中')
  if (ageDays <= 120) why.push('近期发布')
  if (leadGen) why.push('简介疑似引流')
  if (clickbait) why.push('标题党风险')
  if (minutes && minutes < 3) why.push('过短')
  return { preScore: score, why }
}
