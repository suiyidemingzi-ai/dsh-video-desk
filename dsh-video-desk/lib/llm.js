/**
 * Model access for the desk.
 *
 * Default: the Harness's own configured model (ctx.llm + agentDefaultModel), so a
 * user who never configured anything bills the same account the chat uses.
 * Override: any OpenAI-compatible endpoint the user configures in the panel.
 */

const DEFAULT_TIMEOUT_MS = 90000

export function modelConfigOf (config = {}) {
  const model = config.model || {}
  return {
    mode: model.mode === 'custom' ? 'custom' : 'harness',
    baseUrl: String(model.baseUrl || '').replace(/\/+$/, ''),
    apiKey: String(model.apiKey || ''),
    model: String(model.model || ''),
    temperature: Number.isFinite(model.temperature) ? model.temperature : 0.3,
    maxTokens: Number.isFinite(model.maxTokens) ? model.maxTokens : 1200,
  }
}

export function describeModel (config = {}) {
  const model = modelConfigOf(config)
  if (model.mode === 'custom') {
    return {
      mode: 'custom',
      label: model.model || '(未填模型名)',
      modelName: model.model,
      baseUrl: model.baseUrl,
      hasKey: Boolean(model.apiKey),
      detail: `${model.baseUrl || '(未填地址)'} · ${model.model || '(未填模型)'}${model.apiKey ? '' : ' · 未填 Key'}`,
    }
  }
  return { mode: 'harness', label: '跟随 Harness 默认模型', modelName: '', baseUrl: '', hasKey: true, detail: '使用 DSH 当前选中的模型与账号' }
}

/** Resolve the Harness default route, or undefined when the profile has none. */
function harnessRoute (ctx) {
  const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
  if (!selection || !selection.provider || !selection.model) return undefined
  return { provider: selection.provider, model: selection.model }
}

async function callHarness (ctx, { system, prompt, maxTokens, temperature }) {
  const llm = ctx.get('llm')
  if (!llm || typeof llm.stream !== 'function') throw new Error('Harness 没有可用的 llm 服务')
  const route = harnessRoute(ctx)
  if (!route) throw new Error('Harness 还没有选定默认模型（设置 → 模型）')
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }] }]
  let text = ''
  let usage = null
  for await (const chunk of llm.stream({
    provider: route.provider,
    model: route.model,
    messages,
    system,
    maxTokens,
    temperature,
  })) {
    if (chunk.type === 'text-delta') text += chunk.text
    else if (chunk.type === 'usage') usage = chunk.usage
    else if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
      throw new Error(`模型调用失败：${chunk.reason.failure?.message || 'unknown'}`)
    }
  }
  return { text, usage, provider: route.provider, model: route.model, mode: 'harness' }
}

async function callCustom (config, { system, prompt, maxTokens, temperature }) {
  const model = modelConfigOf(config)
  if (!model.baseUrl) throw new Error('自定义模式缺 baseUrl（例如 https://api.deepseek.com/v1）')
  if (!model.model) throw new Error('自定义模式缺模型名（例如 deepseek-chat）')
  const url = `${model.baseUrl}/chat/completions`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(model.apiKey ? { Authorization: `Bearer ${model.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: model.model,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content: prompt },
      ],
      max_tokens: maxTokens,
      temperature,
      stream: false,
    }),
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS * 2),
  })
  const raw = await response.text()
  if (!response.ok) throw new Error(`自定义 API HTTP ${response.status}：${raw.slice(0, 200)}`)
  let json
  try {
    json = JSON.parse(raw)
  } catch {
    throw new Error(`自定义 API 返回的不是 JSON：${raw.slice(0, 160)}`)
  }
  const text = json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? ''
  if (!text) throw new Error(`自定义 API 没有返回内容：${raw.slice(0, 160)}`)
  return { text, usage: json.usage || null, provider: 'custom', model: model.model, mode: 'custom' }
}

/** One non-streaming completion through the configured route. */
export async function complete (ctx, config, { system, prompt, maxTokens, temperature } = {}) {
  const model = modelConfigOf(config)
  const options = {
    system,
    prompt,
    maxTokens: maxTokens ?? model.maxTokens,
    temperature: temperature ?? model.temperature,
  }
  return model.mode === 'custom' ? callCustom(config, options) : callHarness(ctx, options)
}

/** Cheap reachability probe for the panel's "测试" button. */
export async function ping (ctx, config) {
  const started = Date.now()
  const result = await complete(ctx, config, {
    system: 'You are a health check. Reply with exactly: ok',
    prompt: 'ping',
    maxTokens: 64,
    temperature: 0,
  })
  const sample = String(result.text || '').trim()
  if (!sample) {
    return {
      ok: false,
      ms: Date.now() - started,
      mode: result.mode,
      provider: result.provider,
      model: result.model,
      error: '接口通了但返回空内容（可能是额度/过滤/模型不接受该参数）',
    }
  }
  return {
    ok: true,
    ms: Date.now() - started,
    mode: result.mode,
    provider: result.provider,
    model: result.model,
    sample: sample.slice(0, 40),
  }
}
