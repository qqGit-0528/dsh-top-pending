import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerChoice } from '../lib/choice/host.mjs'
import { API_PATHS } from '../lib/choice/hub.mjs'

function mount(t, ask, conflict = false) {
  let tool
  const routes = new Map()
  const agent = { id: 'live', session: { header: {} } }
  const turn = new AbortController()
  registerChoice({
    get: name => name === 'userQuestions' && ask ? { ask } : undefined,
    agents: new Map([[agent.id, agent]]), tools: { register(value) {
      if (conflict && value.name === 'ask_user_question') throw Error('already registered')
      tool = value
    } },
    connection: { fetch: { register(route) { routes.set(route.path, route.fetch) } } },
    effect(fn) { t.after(fn()) }, inject() {},
  }, { replaceAskUserQuestion: conflict })
  const pending = async () => (await (await routes.get(API_PATHS.pending)(
    new Request(`http://localhost/pending?session=${agent.id}`))).json()).requests
  return {
    agent, turn, pending,
    reportedName: async () => (await (await routes.get(API_PATHS.pending)(new Request('http://localhost/pending?session=live'))).json()).toolName,
    meta: (args, value) => tool.output.presentationMeta(args, value),
    ready: async () => {
      await t.waitFor(async () => assert.equal((await pending()).length, 1), { interval: 10, timeout: 1500 })
      return (await pending())[0]
    },
    start: args => tool.execute(args, { agent, signal: turn.signal }),
    web: (requestId, fields) => routes.get(API_PATHS.answer)(new Request('http://localhost/answer', {
      method: 'POST', body: JSON.stringify({ requestId, ...fields }),
    })),
  }
}

test('原生工具名冲突后，页面收到实际工具名，不覆盖原生问答', async t => {
  const h = mount(t, null, true)
  assert.equal(await h.reportedName(), 'let_user_choose')
})

const args = { title: '主题', detail: '说明', questions: [
  { question: '颜色？', mode: 'multi', options: [
    { label: '红', description: '暖色', preview: { kind: 'url', value: 'https://hidden.invalid/' }, hint: 'secret', correct: true },
    { label: '蓝' },
  ] },
  { question: '备注？', mode: 'fill' },
] }

test('官方问答只带文本，回答与跳过复用原始 id、测验判分、关闭弹窗', async t => {
  let request
  const h = mount(t, async req => {
    request = req
    return { answers: [{ id: 'q1', selected: ['红'] }] }
  })
  const result = await h.start({ ...args, test: true, questions: args.questions.slice(0, 1) })
  const meta = h.meta(args, result)
  assert.deepEqual(meta.answers, result.answers)
  assert.deepEqual(meta.score, result.score)
  assert.doesNotMatch(JSON.stringify(meta), /secret|hidden\.invalid/)
  assert.equal(request.agent, h.agent)
  assert.equal(request.questions[0].multiSelect, true)
  assert.match(request.questions[0].detail, /说明/)
  assert.equal(request.questions[0].options[0].description, '暖色')
  assert.doesNotMatch(JSON.stringify(request.questions), /secret|hidden|correct|preview|rootAbs/)
  assert.deepEqual(result.score, { correct: 1, total: 1 })
  assert.equal(request.signal.aborted, true)
  assert.equal(h.turn.signal.aborted, false)
  assert.deepEqual(await h.pending(), [])
  const skip = mount(t, async () => ({ answers: [{ id: 'q1', selected: [] }, { id: 'q2', selected: [], custom: '文字' }] }))
  assert.deepEqual((await skip.start(args)).answers, [
    { id: 'q1', selected: [], skipped: true }, { id: 'q2', selected: [], custom: '文字' },
  ])
})

test('非测验提交的展示数据可无损往返 JSON，不带分数或未填写的可选字段', async t => {
  const h = mount(t, null)
  const pending = h.start(args)
  const view = await h.ready()
  const answers = [{ id: 'q1', selected: ['蓝'] }, { id: 'q2', selected: [], skipped: true }]
  assert.equal((await h.web(view.id, { action: 'submit', answers })).status, 200)
  const result = await pending
  const meta = h.meta(args, result)
  assert.deepEqual(JSON.parse(JSON.stringify(meta)), meta)
  assert.deepEqual(meta, { status: 'answered', summary: result.summary, answers })
})

test('官方推荐标签去掉后缀时恢复原名，精确匹配优先', async t => {
  const h = mount(t, async () => ({ answers: [
    { id: 'q1', selected: ['A'] }, { id: 'q2', selected: ['B'] },
  ] }))
  const result = await h.start({ questions: [
    { question: 'A?', options: [{ label: 'A (Recommended)' }, { label: 'C' }] },
    { question: 'B?', options: [{ label: 'B（推荐）' }, { label: 'B' }] },
  ] })
  assert.deepEqual(result.answers.map(a => a.selected), [['A (Recommended)'], ['B']])
})

test('预览端先答，旧文字结果不得影响下一次；保留追问', async t => {
  const requests = []
  const h = mount(t, req => new Promise(resolve => requests.push({ req, resolve })))
  const first = h.start(args)
  const view = await h.ready()
  assert.equal((await h.web(view.id, { action: 'ask', question: '为什么？' })).status, 200)
  assert.deepEqual(await first, { status: 'asked', question: '为什么？' })
  assert.equal(requests[0].req.signal.aborted, true)
  const second = h.start(args)
  requests[0].resolve({ answers: [{ id: 'q1', selected: ['红'] }, { id: 'q2', selected: [] }] })
  await h.ready()
  assert.equal((await h.pending()).length, 1)
  assert.equal((await h.web(view.id, { action: 'cancel' })).status, 409)
  h.turn.abort()
  assert.equal((await second).status, 'cancelled')
  assert.equal(requests[1].req.signal.aborted, true)
})

test('文字取消结束提问；缺少服务或没有答题端时，保留网页', async t => {
  const fail = code => async () => { throw Object.assign(new Error(code), { code }) }
  assert.equal((await mount(t, fail('ASK_CANCELLED')).start(args)).status, 'cancelled')
  for (const ask of [undefined, fail('NO_PROVIDER')]) {
    const h = mount(t, ask)
    const answer = h.start(args)
    const view = await h.ready()
    await h.web(view.id, { action: 'submit', answers: [
      { id: 'q1', selected: ['蓝'], notes: [{ label: '蓝', note: '保留' }] }, { id: 'q2', custom: '备注' },
    ] })
    assert.equal((await answer).answers[0].notes[0].note, '保留')
  }
})
