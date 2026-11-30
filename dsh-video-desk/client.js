window.__ModuleLoader__.load({
  id: 'dsh-video-desk',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const CSS = `
.vd-root { height: 100%; overflow: auto; padding: 20px 24px 48px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: 13px; }
.vd-head { display: flex; align-items: baseline; gap: 12px; margin-bottom: 4px; }
.vd-title { font-size: 18px; font-weight: 600; }
.vd-sub { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.vd-toolbar { display: flex; gap: 8px; align-items: center; margin: 14px 0 16px; flex-wrap: wrap; }
.vd-chip { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); border-radius: 999px; padding: 3px 12px; cursor: pointer; font-size: 12px; }
.vd-chip.active { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.vd-btn { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 12px; }
.vd-btn:hover { border-color: var(--dsw-alias-border-l2); }
.vd-layout { display: grid; grid-template-columns: minmax(320px, 1fr) minmax(360px, 1.1fr); gap: 18px; align-items: start; }
.vd-list { display: flex; flex-direction: column; gap: 8px; }
.vd-row { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 10px 12px; cursor: pointer; }
.vd-row:hover { border-color: var(--dsw-alias-border-l2); }
.vd-row.sel { border-color: var(--dsw-alias-brand-primary); }
.vd-rowtop { display: flex; align-items: center; gap: 10px; }
.vd-score { min-width: 34px; height: 34px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 13px; background: var(--dsw-alias-bg-layer-2); }
.vd-score.hi { color: var(--dsw-alias-state-success-primary); }
.vd-score.mid { color: var(--dsw-alias-state-warn-primary); }
.vd-score.low { color: var(--dsw-alias-state-idle-primary); }
.vd-name { font-weight: 500; line-height: 1.35; }
.vd-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 3px; }
.vd-flags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.vd-flag { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.vd-panel { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 12px; padding: 16px; }
.vd-empty { border: 1px dashed var(--dsw-alias-border-l1); border-radius: 12px; padding: 28px; text-align: center; color: var(--dsw-alias-label-secondary); line-height: 1.7; }
.vd-sec { margin-top: 16px; }
.vd-sec h4 { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); letter-spacing: .04em; }
.vd-bar { display: flex; align-items: center; gap: 8px; margin: 4px 0; font-size: 12px; }
.vd-bar span:first-child { width: 48px; color: var(--dsw-alias-label-secondary); }
.vd-track { flex: 1; height: 6px; border-radius: 3px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.vd-fill { height: 100%; background: var(--dsw-alias-brand-primary); }
.vd-fill.warn { background: var(--dsw-alias-state-warn-primary); }
.vd-line { display: flex; gap: 8px; padding: 4px 0; line-height: 1.55; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.vd-time { flex: none; color: var(--dsw-alias-brand-primary); cursor: pointer; font-variant-numeric: tabular-nums; text-decoration: none; }
.vd-time:hover { text-decoration: underline; }
.vd-claim { padding: 6px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); line-height: 1.6; }
.vd-query { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.vd-note { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; }
.vd-err { color: var(--dsw-alias-state-error-primary); }
.vd-modal { position: fixed; inset: 0; background: rgba(10, 12, 18, .45); display: flex; align-items: center; justify-content: center; z-index: 60; }
.vd-modal-card { width: 340px; max-width: 92vw; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; padding: 18px; box-shadow: 0 18px 48px rgba(0,0,0,.28); }
.vd-qr { margin: 12px auto; width: 232px; height: 232px; background: #fff; border-radius: 8px; padding: 6px; box-sizing: border-box; }
.vd-qr svg { width: 100%; height: 100%; display: block; }
.vd-input { width: 100%; box-sizing: border-box; margin: 6px 0; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; font-family: inherit; }
.vd-request { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 12px; padding: 12px; margin-bottom: 14px; }
.vd-request textarea { width: 100%; box-sizing: border-box; min-height: 54px; resize: vertical; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 13px; font-family: inherit; }
.vd-request-row { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.vd-num { width: 62px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; }
.vd-status { margin-top: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); line-height: 1.6; }
.vd-status.ok { color: var(--dsw-alias-state-success-primary); }
.vd-status.err { color: var(--dsw-alias-state-error-primary); }
.vd-status.warn { color: var(--dsw-alias-state-warn-primary); }
.vd-del { flex: none; width: 24px; height: 24px; line-height: 1; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 14px; }
.vd-del:hover { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
`

    function scoreClass(score) {
      if (score === null || score === undefined) return 'vd-score'
      if (score >= 70) return 'vd-score hi'
      if (score >= 45) return 'vd-score mid'
      return 'vd-score low'
    }

    function clock(seconds) {
      const total = Math.max(0, Math.floor(Number(seconds) || 0))
      const m = Math.floor((total % 3600) / 60)
      const s = total % 60
      return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
    }

    async function api(path, init) {
      const response = await fetch('/video-desk/api/' + path, init)
      const text = await response.text()
      let value = null
      try { value = text ? JSON.parse(text) : null } catch { value = null }
      if (!response.ok) throw new Error((value && value.error) || ('HTTP ' + response.status))
      return value
    }

    function Icon(props) {
      const size = (props && props.size) || 20
      return h('svg', { viewBox: '0 0 64 64', width: size, height: size, 'aria-hidden': true, style: { display: 'block' } },
        h('rect', { x: 4, y: 12, width: 56, height: 40, rx: 9, fill: 'none', stroke: 'currentColor', strokeWidth: 4 }),
        h('path', { d: 'M27 24.5 L41 32 L27 39.5 Z', fill: 'currentColor' }),
        h('circle', { cx: 50, cy: 20, r: 7, fill: 'var(--dsw-alias-bg-base)', stroke: 'currentColor', strokeWidth: 4 }),
        h('path', { d: 'M46.8 20 l2.4 2.4 l4.4 -4.8', fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round' }))
    }

    function ScoreBar(props) {
      return h('div', { className: 'vd-bar' },
        h('span', null, props.label),
        h('div', { className: 'vd-track' }, h('div', { className: 'vd-fill' + (props.warn ? ' warn' : ''), style: { width: Math.max(2, Math.min(100, props.value || 0)) + '%' } })),
        h('span', null, String(props.value || 0)))
    }

    function VideoDetail(props) {
      const data = props.data
      if (!data) return h('div', { className: 'vd-panel vd-note' }, props.error || '选择左侧一条视频查看细节。')
      const meta = data.meta || {}
      const scores = data.scores || {}
      return h('div', { className: 'vd-panel' },
        h('div', { className: 'vd-name', style: { fontSize: 15 } }, meta.title || '(未命名)'),
        h('div', { className: 'vd-meta' }, [meta.author, clock(meta.duration), (meta.tags || []).slice(0, 3).join(' / ')].filter(Boolean).join(' · ')),
        data.verdict ? h('div', { className: 'vd-sub', style: { marginTop: 6, color: data.verdict.tier === 'watch' ? 'var(--dsw-alias-state-success-primary)' : data.verdict.tier === 'skip' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-warn-primary)' } },
          `结论 ${data.verdict.label}：${data.verdict.reason}`) : null,
        h('div', { className: 'vd-toolbar' },
          h('a', { className: 'vd-btn', href: (data.links && data.links.video) || ('https://www.bilibili.com/video/' + meta.bvid), target: '_blank', rel: 'noreferrer' }, '在 B站打开'),
          h('button', { className: 'vd-btn', onClick: () => props.onMark('watched') }, '标记已看'),
          h('button', { className: 'vd-btn', onClick: () => props.onMark('skipped') }, '标记跳过'),
          h('button', { className: 'vd-btn', onClick: () => props.onMark('queued') }, '加入待看')
        ),
        h('div', { className: 'vd-sec' },
          h('h4', null, '评分'),
          h(ScoreBar, { label: '实用', value: scores.practical }),
          h(ScoreBar, { label: '生动', value: scores.lively }),
          h(ScoreBar, { label: '完整', value: scores.completeness }),
          h(ScoreBar, { label: '密度', value: scores.density }),
          h(ScoreBar, { label: '来源', value: scores.sourced }),
          h(ScoreBar, { label: '互动', value: scores.engagement }),
          h(ScoreBar, { label: '对口', value: scores.coverage }),
          h(ScoreBar, { label: '错信', value: (data.penalties || {}).misinfo, warn: true }),
          h(ScoreBar, { label: '过时', value: (data.penalties || {}).stale, warn: true }),
          h(ScoreBar, { label: '基础', value: (data.penalties || {}).tooBasic, warn: true }),
          h(ScoreBar, { label: '不全', value: (data.penalties || {}).incomplete, warn: true }),
          h(ScoreBar, { label: '广告', value: (data.penalties || {}).promo, warn: true })
        ),
        (data.skip || []).length ? h('div', { className: 'vd-sec' },
          h('h4', null, '可跳过（水段）'),
          (data.skip || []).map((item, index) => h('div', { className: 'vd-line', key: 'skip' + index },
            h('a', { className: 'vd-time', href: item.url || (data.links.video), target: '_blank', rel: 'noreferrer' }, item.at),
            h('span', null, item.reason === 'promo/filler' ? '推广 / 废话段' : '低信息段', ' → 可跳到 ', clock(item.end))))) : null,
        (data.highlights || []).length ? h('div', { className: 'vd-sec' },
          h('h4', null, '重点片段'),
          (data.highlights || []).map((item, index) => h('div', { className: 'vd-line', key: 'hl' + index },
            h('a', { className: 'vd-time', href: ((data.links.highlights || [])[index] || {}).url, target: '_blank', rel: 'noreferrer' }, clock(item.start)),
            h('span', null, item.text)))) : null,
        (data.claims || []).length ? h('div', { className: 'vd-sec' },
          h('h4', null, '待核查断言'),
          (data.claims || []).map((claim, index) => h('div', { className: 'vd-claim', key: 'cl' + index },
            h('a', { className: 'vd-time', href: claim.url, target: '_blank', rel: 'noreferrer' }, claim.time),
            h('span', { style: { marginLeft: 8 } }, claim.text),
            h('div', { className: 'vd-query' }, '检索词：' + claim.query)))) : null,
        h('div', { className: 'vd-sec' },
          h('h4', null, '模型点评' + (data.judge ? `（${data.judge.mode === 'custom' ? '自定义' : 'Harness 默认'} · ${data.judge.model}）` : '')),
          h('div', { className: 'vd-note' }, data.judge ? data.judge.text : '还没有点评。点下面的按钮，用当前配置的模型读一遍证据后给结论。'),
          h('button', { className: 'vd-btn', style: { marginTop: 8 }, onClick: props.onJudge, disabled: props.judgeBusy }, props.judgeBusy ? '生成中…' : (data.judge ? '重新点评' : '让模型点评'))),
        (meta.comments || []).length ? h('div', { className: 'vd-sec' },          h('h4', null, '高赞评论（口碑，不是事实依据）'),
          (meta.comments || []).slice(0, 4).map((comment, index) => h('div', { className: 'vd-line', key: 'cm' + index }, h('span', null, comment.text)))) : null
      )
    }

    function LoginModal(props) {
      const info = props.info || {}
      const label = info.state === 'ok'
        ? ('登录成功' + (info.user ? '：' + info.user : ''))
        : info.state === 'scanned'
          ? '已扫码，请在手机上点「确认登录」'
          : info.state === 'expired'
            ? '二维码已过期'
            : info.state === 'error'
              ? '登录失败'
              : '用手机 B站 App 的「扫一扫」扫码'
      const [manual, setManual] = React.useState('')
      if (info.state === 'ok') {
        return h('div', { className: 'vd-modal' },
          h('div', { className: 'vd-modal-card' },
            h('div', { className: 'vd-name', style: { fontSize: 15 } }, '登录成功' + (info.user ? '：' + info.user : '')),
            h('div', { className: 'vd-query', style: { marginTop: 8 } }, '现在可以读 AI 字幕了，关掉这个窗口就行。'),
            h('div', { className: 'vd-toolbar' },
              h('button', { className: 'vd-btn', onClick: props.onClose }, '关闭'))))
      }
      return h('div', { className: 'vd-modal' },
        h('div', { className: 'vd-modal-card' },
          h('div', { className: 'vd-name', style: { fontSize: 15 } }, label),
          info.svg
            ? h('div', { className: 'vd-qr', dangerouslySetInnerHTML: { __html: info.svg } })
            : h('div', { className: 'vd-empty' }, info.error || '正在生成二维码…'),
          h('div', { className: 'vd-query', style: { wordBreak: 'break-all' } },
            info.error ? info.error : '注意：用 B站 App 内的扫一扫，不要用手机相机或浏览器打开链接。'),
          h('div', { className: 'vd-query', style: { wordBreak: 'break-all' } }, info.url || ''),
          h('div', { className: 'vd-toolbar' },
            h('button', { className: 'vd-btn', onClick: props.onRestart }, '换一张'),
            h('button', { className: 'vd-btn', onClick: props.onClose }, '关闭')),
          h('div', { className: 'vd-sec' },
            h('div', { className: 'vd-query' }, '扫不动就在电脑浏览器登录 B站，复制 SESSDATA 粘到下面：'),
            h('input', {
              className: 'vd-input',
              value: manual,
              placeholder: 'SESSDATA=...',
              onChange: (event) => setManual(event.target.value),
            }),
            h('button', { className: 'vd-btn', onClick: () => props.onCookie(manual) }, '用 cookie 登录'))))
    }

    function Panel() {
      const [state, setState] = React.useState({ loading: true, videos: [], error: null, hasCookie: false, root: '' })
      const [selected, setSelected] = React.useState(null)
      const [detail, setDetail] = React.useState(null)
      const [detailError, setDetailError] = React.useState(null)
      const [filter, setFilter] = React.useState('all')
      const [login, setLogin] = React.useState(null)
      const [need, setNeed] = React.useState('')
      const [limitCount, setLimitCount] = React.useState(3)
      const [minutes, setMinutes] = React.useState(10)
      const [submitState, setSubmitState] = React.useState(null)
      const [modelInfo, setModelInfo] = React.useState(null)
      const [modelOpen, setModelOpen] = React.useState(false)
      const [modelForm, setModelForm] = React.useState({ mode: 'harness', baseUrl: '', model: '', apiKey: '' })
      const [modelMsg, setModelMsg] = React.useState(null)
      const [judgeBusy, setJudgeBusy] = React.useState(false)
      const [level, setLevel] = React.useState('any')

      const load = React.useCallback(async () => {
        try {
          const data = await api('library')
          setState({ loading: false, videos: data.videos || [], error: null, hasCookie: Boolean(data.hasCookie), root: data.root || '' })
          if (data.level) setLevel(data.level)
        } catch (error) {
          setState({ loading: false, videos: [], error: String(error.message || error), hasCookie: false, root: '' })
        }
      }, [])

      React.useEffect(() => { load() }, [load])

      React.useEffect(() => {
        if (!selected) { setDetail(null); return }
        let alive = true
        setDetailError(null)
        api('video?bvid=' + encodeURIComponent(selected)).then((value) => { if (alive) setDetail(value) }).catch((error) => {
          if (alive) { setDetail(null); setDetailError(String(error.message || error)) }
        })
        return () => { alive = false }
      }, [selected])

      const mark = React.useCallback(async (status) => {
        if (!selected) return
        await api('mark', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bvid: selected, status }) })
        load()
      }, [selected, load])

      const submitRequest = React.useCallback(async () => {
        const text = need.trim()
        if (!text) return
        setSubmitState({ kind: 'busy', text: '正在交给 AI…' })
        try {
          const result = await api('request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ need: text, limit: limitCount, minutes }),
          })
          if (result.woke) {
            setSubmitState({ kind: 'ok', text: `已交给 AI：最多推荐 ${result.limit} 条，预算 ${result.minutes} 分钟。它会先本地筛一遍，再只给结论。` })
            let rounds = 0
            const timer = setInterval(() => {
              rounds += 1
              load()
              if (rounds >= 36) clearInterval(timer)
            }, 5000)
          } else {
            setSubmitState({ kind: 'warn', text: `需求已记录，但没能自动唤起会话（${result.reason}）。在对话里说一句「执行视频台需求」即可。` })
          }
        } catch (error) {
          setSubmitState({ kind: 'err', text: String(error.message || error) })
        }
      }, [need, limitCount, minutes, load])

      const removeVideo = React.useCallback(async (bvid, title) => {
        if (!window.confirm(`从片库删除《${title || bvid}》？本地缓存文件会保留。`)) return
        try {
          await api('remove', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bvid }),
          })
          if (selected === bvid) setSelected(null)
          load()
        } catch (error) {
          setSubmitState({ kind: 'err', text: `删除失败：${String(error.message || error)}` })
        }
      }, [selected, load])

      const loadModel = React.useCallback(async () => {
        try {
          const info = await api('model')
          setModelInfo(info)
          setModelForm({
            mode: info.mode,
            baseUrl: info.baseUrl || '',
            model: info.modelName || '',
            apiKey: '',
          })
        } catch (error) {
          setModelMsg({ kind: 'err', text: String(error.message || error) })
        }
      }, [])

      React.useEffect(() => { loadModel() }, [loadModel])

      const saveModel = React.useCallback(async () => {
        try {
          const info = await api('model', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(modelForm),
          })
          setModelInfo(info)
          setModelMsg({ kind: 'ok', text: '已保存。点「测试」确认能通。' })
        } catch (error) {
          setModelMsg({ kind: 'err', text: String(error.message || error) })
        }
      }, [modelForm])

      const testModel = React.useCallback(async () => {
        setModelMsg({ kind: 'busy', text: '测试中…' })
        try {
          const result = await api('model/test', { method: 'POST' })
          setModelMsg(result.ok
            ? { kind: 'ok', text: `可用：${result.ms}ms · ${result.provider}/${result.model}` }
            : { kind: 'err', text: String(result.error || '调用失败') })
        } catch (error) {
          setModelMsg({ kind: 'err', text: String(error.message || error) })
        }
      }, [])

      const runJudge = React.useCallback(async () => {
        if (!selected) return
        setJudgeBusy(true)
        try {
          const result = await api('judge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bvid: selected }),
          })
          if (result.ok === false) setSubmitState({ kind: 'err', text: result.error })
          else setDetail((current) => current ? { ...current, judge: result } : current)
        } catch (error) {
          setSubmitState({ kind: 'err', text: String(error.message || error) })
        } finally {
          setJudgeBusy(false)
        }
      }, [selected])

      const startLogin = React.useCallback(async () => {
        try {
          const data = await api('login/start', { method: 'POST' })
          setLogin({ state: 'waiting', key: data.key, url: data.url, svg: data.svg, user: '', error: '' })
        } catch (error) {
          setLogin({ state: 'error', url: '', svg: '', user: '', error: String(error.message || error) })
        }
      }, [])

      const submitCookie = React.useCallback(async (cookie) => {
        if (!cookie) return
        try {
          const result = await api('login/cookie', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ cookie }),
          })
          setLogin({ state: 'ok', url: '', svg: '', user: result.user || '', error: '' })
          load()
        } catch (error) {
          setLogin((current) => current ? { ...current, state: 'error', error: String(error.message || error) } : current)
        }
      }, [load])

      React.useEffect(() => {
        if (!login || !login.key) return undefined
        if (login.state === 'ok' || login.state === 'expired' || login.state === 'error') return undefined
        const timer = setTimeout(() => {
          api('login/poll?key=' + encodeURIComponent(login.key))
            .then((result) => {
              if (result.state === 'ok' && !result.saved) {
                setLogin((current) => current ? {
                  ...current,
                  state: 'error',
                  error: `B站确认了登录，但没把凭据交回来（回调链接 ${result.hasCallbackUrl ? '有' : '无'}，Set-Cookie ${result.setCookieCount || 0} 个）。请重试，或直接用下面的 cookie 输入。`,
                } : current)
                return
              }
              setLogin((current) => current ? { ...current, state: result.state, user: result.user || current.user } : current)
              if (result.state === 'ok') load()
            })
            .catch((error) => setLogin((current) => current ? { ...current, state: 'error', error: String(error.message || error) } : current))
        }, 2000)
        return () => clearTimeout(timer)
      }, [login, load])

      const videos = state.videos.filter((video) => filter === 'all' ? true : (video.status || 'new') === filter)

      return h('div', { className: 'vd-root' },
        h('style', null, CSS),
        h('div', { className: 'vd-head' },
          h('span', { className: 'vd-title' }, '视频情报台'),
          h('span', { className: 'vd-sub' }, state.videos.length + ' 条已入库' + (state.hasCookie ? ' · 已连接 B站登录' : ' · 未连接 B站登录（AI 字幕不可读）'))),
        h('div', { className: 'vd-sub' }, state.root || ''),
        h('div', { className: 'vd-toolbar' },
          h('button', { className: 'vd-btn', onClick: load }, '刷新'),
          state.hasCookie
            ? h('button', { className: 'vd-chip active', onClick: startLogin }, '已登录 B站 · 重新扫码')
            : h('button', { className: 'vd-btn', onClick: startLogin }, '扫码登录'),
          ['all', 'new', 'queued', 'watched', 'skipped', 'reference'].map((key) => h('button', {
            key,
            className: 'vd-chip' + (filter === key ? ' active' : ''),
            onClick: () => setFilter(key),
          }, { all: '全部', new: '未处理', queued: '待看', watched: '已看', skipped: '已跳过', reference: '参考' }[key]))),
        h('div', { className: 'vd-request' },
          h('textarea', {
            value: need,
            placeholder: '想要什么就写什么，例如：找几条讲 MMD 渲染的，别太长，要能照着做的',
            onChange: (event) => setNeed(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submitRequest()
            },
          }),
          h('div', { className: 'vd-request-row' },
            h('span', { className: 'vd-sub' }, '最多推荐'),
            h('input', { className: 'vd-num', type: 'number', min: 1, max: 10, value: limitCount, onChange: (event) => setLimitCount(Number(event.target.value) || 1) }),
            h('span', { className: 'vd-sub' }, '条'),
            h('span', { className: 'vd-sub', style: { marginLeft: 8 } }, '时限'),
            h('input', { className: 'vd-num', type: 'number', min: 1, max: 60, value: minutes, onChange: (event) => setMinutes(Number(event.target.value) || 1) }),
            h('span', { className: 'vd-sub' }, '分钟'),
            h('span', { className: 'vd-sub', style: { marginLeft: 8 } }, '我的水平'),
            h('select', {
              className: 'vd-num',
              style: { width: 92 },
              value: level,
              onChange: async (event) => {
                const next = event.target.value
                setLevel(next)
                try { await api('prefs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ level: next }) }) } catch { /* keep local */ }
              },
            },
              h('option', { value: 'any' }, '不限'),
              h('option', { value: 'beginner' }, '入门'),
              h('option', { value: 'intermediate' }, '中等'),
              h('option', { value: 'advanced' }, '进阶')),
            h('button', { className: 'vd-btn', style: { marginLeft: 'auto' }, onClick: submitRequest }, '让 AI 去找（Ctrl+Enter）')),
          submitState ? h('div', { className: 'vd-status ' + (submitState.kind === 'ok' ? 'ok' : submitState.kind === 'err' ? 'err' : submitState.kind === 'warn' ? 'warn' : '') }, submitState.text) : null),
        h('div', { className: 'vd-request' },
          h('div', { className: 'vd-request-row' },
            h('span', { className: 'vd-sub' }, modelInfo
              ? `模型：${modelInfo.mode === 'custom' ? `自定义 · ${modelInfo.modelName || '未填'}` : `跟随 Harness 默认${modelInfo.harness ? ' · ' + modelInfo.harness.model : ''}`}`
              : '模型：读取中…'),
            h('button', { className: 'vd-btn', style: { marginLeft: 'auto' }, onClick: () => setModelOpen(!modelOpen) }, modelOpen ? '收起' : '更改'),
            h('button', { className: 'vd-btn', onClick: testModel }, '测试')),
          modelMsg ? h('div', { className: 'vd-status ' + (modelMsg.kind === 'ok' ? 'ok' : modelMsg.kind === 'err' ? 'err' : '') }, modelMsg.text) : null,
          modelOpen ? h('div', null,
            h('div', { className: 'vd-request-row' },
              h('select', {
                className: 'vd-num',
                style: { width: 140 },
                value: modelForm.mode,
                onChange: (event) => setModelForm({ ...modelForm, mode: event.target.value }),
              },
                h('option', { value: 'harness' }, 'Harness 默认'),
                h('option', { value: 'custom' }, '自定义 API'))),
            modelForm.mode === 'custom' ? h('div', null,
              h('input', { className: 'vd-input', placeholder: 'baseUrl，例如 https://api.deepseek.com/v1', value: modelForm.baseUrl, onChange: (event) => setModelForm({ ...modelForm, baseUrl: event.target.value }) }),
              h('input', { className: 'vd-input', placeholder: '模型名，例如 deepseek-chat', value: modelForm.model, onChange: (event) => setModelForm({ ...modelForm, model: event.target.value }) }),
              h('input', { className: 'vd-input', type: 'password', placeholder: 'API Key（留空则保留已存的）', value: modelForm.apiKey, onChange: (event) => setModelForm({ ...modelForm, apiKey: event.target.value }) })) : h('div', { className: 'vd-query' }, '不接别的 API 就用 Harness 现在选中的模型和账号，不额外花钱。'),
            h('button', { className: 'vd-btn', style: { marginTop: 6 }, onClick: saveModel }, '保存')) : null),
        state.error ? h('div', { className: 'vd-panel vd-err' }, '读取失败：' + state.error) : null,
        state.loading ? h('div', { className: 'vd-empty' }, '正在读取本地片库…') : null,
        !state.loading && videos.length === 0 ? h('div', { className: 'vd-empty' },
          '片库还是空的。',
          h('div', null, '在对话里说「帮我找几条关于 XX 的视频」，助手会用 video_search 检索、video_ingest 精读后写进这里。')) : null,
        videos.length ? h('div', { className: 'vd-layout' },
          h('div', { className: 'vd-list' }, videos.map((video) => h('div', {
            key: video.bvid,
            className: 'vd-row' + (selected === video.bvid ? ' sel' : ''),
            onClick: () => setSelected(video.bvid),
          },
            h('div', { className: 'vd-rowtop' },
              h('div', { className: scoreClass(video.score) }, video.score === null ? '—' : String(video.score)),
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', { className: 'vd-name' }, video.title || video.bvid),
                h('div', { className: 'vd-meta' }, [video.author, clock(video.duration), video.status, video.verdict].filter(Boolean).join(' · '))),
              h('button', {
                className: 'vd-del',
                title: '从片库删除',
                onClick: (event) => { event.stopPropagation(); removeVideo(video.bvid, video.title) },
              }, '×')),
            (video.flags || []).length ? h('div', { className: 'vd-flags' }, (video.flags || []).map((flag) => h('span', { className: 'vd-flag', key: flag }, flag))) : null
          ))),
          h(VideoDetail, { data: detail, error: detailError, onMark: mark, onJudge: runJudge, judgeBusy })) : null,
        login ? h(LoginModal, {
          info: login,
          onClose: () => setLogin(null),
          onRestart: startLogin,
          onCookie: submitCookie,
        }) : null
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'video-desk',
          order: 30,
          label: '视频情报台',
        }, Icon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'video-desk',
        }, Panel))
      },
    }
  },
})
