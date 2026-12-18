/**
 * 可视化选项 DOM 冒烟测试（node:test，无浏览器）。
 *
 * 用一个最小 DOM stub 跑通：start → accept(view) → 点选项 → 提交。
 * 重点是「手写 DOM 不抛错」和「答案载荷与 host 契约一致」，不是像素级校验。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase()
    this.children = []
    this.attrs = {}
    this.dataset = {}
    this.style = {}
    // 无布局引擎；重建后的浮条也需要浏览器会提供的数值尺寸。
    this.offsetWidth = 220
    this.offsetHeight = 50
    this.listeners = {}
    this.className = ''
    this.textContent = ''
    this.isConnected = true
  }
  append(...nodes) {
    for (const node of nodes) this.children.push(node)
  }
  replaceChildren(...nodes) {
    this.children = []
    this.append(...nodes)
  }
  setAttribute(key, value) {
    this.attrs[key] = String(value)
  }
  getAttribute(key) {
    return this.attrs[key] ?? null
  }
  addEventListener(type, handler) {
    ;(this.listeners[type] ??= []).push(handler)
  }
  removeEventListener(type, handler) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((item) => item !== handler)
  }
  querySelector() {
    return null
  }
  querySelectorAll() {
    return []
  }
  closest() {
    return null
  }
  remove() {
    this.isConnected = false
  }
  focus() {}
  setSelectionRange() {}
}

globalThis.Node = El
globalThis.CSS = { escape: (value) => String(value) }
const store = new Map()
const documentStub = {
  documentElement: { lang: 'zh-CN' },
  body: new El('body'),
  head: new El('head'),
  visibilityState: 'visible',
  activeElement: null,
  createElement: (tag) => new El(tag),
  createTextNode: (text) => Object.assign(new El('#text'), { textContent: String(text) }),
  getElementById: () => null,
  querySelector: () => null,
  addEventListener() {},
  removeEventListener() {},
}
globalThis.document = documentStub
Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })

const fetchCalls = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), init })
  if (String(url).includes('/pending')) {
    return { ok: true, json: async () => ({ ok: true, now: Date.now(), requests: [] }) }
  }
  if (String(url).includes('/answer') || String(url).includes('/hold')) {
    return { ok: true, json: async () => ({ ok: true }) }
  }
  if (String(url).includes('/settings')) {
    return { ok: true, json: async () => ({ ok: true, config: { timeoutMs: 600000, maxInlineBytes: 65536, phpBinary: '' } }) }
  }
  return { ok: true, json: async () => ({ ok: true }), text: async () => '' }
}

let definition
globalThis.window = {
  __ModuleLoader__: { load: (def) => { definition = def } },
  localStorage: {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  },
  location: { hostname: '127.0.0.1' },
  addEventListener() {},
  removeEventListener() {},
  open() {},
}
globalThis.window.localStorage = window.localStorage
globalThis.window.navigator = globalThis.navigator

/* React 只用于设置页/转录行薄壳；冒烟测试不渲染它们，给个最小替身即可。 */
const reactStub = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useRef: () => ({ current: null }),
  useEffect: () => {},
}

await import(new URL('../lib/client.js', import.meta.url).href)
const { createChoiceModule } = definition.factory(() => reactStub).__test

function findByClass(node, className) {
  if (!node) return null
  if (typeof node.className === 'string' && node.className.split(/\s+/).includes(className)) return node
  for (const child of node.children ?? []) {
    if (child instanceof El) {
      const found = findByClass(child, className)
      if (found) return found
    }
  }
  return null
}

function findByTag(node, tag) {
  if (!node) return null
  if (node.tagName === tag.toUpperCase()) return node
  for (const child of node.children ?? []) {
    if (child instanceof El) {
      const found = findByTag(child, tag)
      if (found) return found
    }
  }
  return null
}

const request = {
  id: 'req-smoke',
  sessionId: 's1',
  title: '选一个',
  detail: '',
  test: false,
  expiresAt: Date.now() + 600000,
  questions: [
    {
      id: 'q1',
      mode: 'single',
      header: '第一题',
      question: '哪张卡片？',
      detail: '',
      placeholder: null,
      required: true,
      options: [
        { label: '方案 A', description: '圆角', preview: null, hint: null },
        { label: '方案 B', description: '直角', preview: null, hint: null },
      ],
    },
  ],
}

const ctx = {
  uiSession: {
    adapter: {
      current: {
        getSnapshot: () => ({ key: 's1' }),
        subscribe: () => () => {},
      },
    },
  },
}

test('原生题复用新版，保留题号、换行、末题跳过和原生答复通道', async () => {
  const choice = createChoiceModule(ctx)
  const stop = choice.start()
  const sent = [], before = fetchCalls.length
  const wait = () => new Promise(resolve => setTimeout(resolve, 12))
  const root = documentStub.body.children.findLast(n => n.id === 'dsh-top-pending-choice-root')
  const click = el => el.listeners.click[0]({ target: el, stopPropagation() {} })
  try {
    const pending = { key: 'one', dismissal: 'hide', answer: payload => sent.push(payload),
      questions: [{ id: 'q', question: '说明', options: [] }, { id: 'b', question: '颜色', options: [{ label: '蓝' }] }] }
    choice.syncNative({ sessionId: 's1', kind: 'question', pending })
    await wait()
    choice.restore()
    await wait()
    const input = findByClass(root, 'tpc-fill')
    input.value = '一\n二'
    input.listeners.input[0]()
    click(findByClass(root, 'tpc-primary'))
    await wait()
    assert.equal(findByClass(root, 'tpc-note-btn'), null)
    assert.equal(findByClass(root, 'tpc-close'), null)
    click(findByClass(root, 'tpc-foot').children.find(n => n?.textContent === '跳过本题'))
    await wait()
    assert.equal(sent.length, 0)
    click(findByClass(root, 'tpc-primary'))
    await wait()
    assert.deepEqual(sent, [{ answers: [{ id: 'q', selected: [], custom: '一\n二' }, { id: 'b', selected: [] }] }])
    assert.equal(fetchCalls.slice(before).some(c => c.url.includes('/answer')), false)
  } finally { stop() }
})

test('同一文字投递只显示预览版，不同题组不覆盖原生草稿', async () => {
  const choice = createChoiceModule(ctx)
  const stop = choice.start()
  const original = globalThis.fetch
  const item = { sessionId: 's1', kind: 'question', pending: { key: 'live', questions: request.questions } }
  try {
    choice.syncNative(item)
    await choice.__poll()
    const draft = choice.state.draft
    draft['native-0'].custom = '保留我'
    let requests = [{ ...request, questions: [{ ...request.questions[0], options: [{ label: '不同选项' }] }] }]
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ requests }) })
    await choice.__poll()
    assert.equal(choice.state.draft['native-0'].custom, '保留我')
    requests = [request]
    await choice.__poll()
    assert.equal(choice.state.view.id, request.id)
    requests = []
    await choice.__poll()
    assert.equal(choice.state.view, null)
  } finally { globalThis.fetch = original; stop() }
})

test('反问只发送题目上下文；重发相同题组时手动恢复草稿', async () => {
  const choice = createChoiceModule(ctx)
  const stop = choice.start()
  const root = documentStub.body.children.findLast(n => n.id === 'dsh-top-pending-choice-root')
  const wait = () => new Promise(resolve => setTimeout(resolve, 12))
  const click = el => el.listeners.click[0]({ target: el, stopPropagation() {} })
  const button = text => findByClass(root, 'tpc-foot').children.find(n => n?.textContent === text)
  try {
    choice.__accept({ ...request, id: 'ask' })
    await wait()
    click(findByClass(root, 'tpc-num-head'))
    await wait()
    click(button('问本题'))
    await wait()
    const bar = findByClass(root, 'tpc-ask-bar')
    const input = findByTag(bar, 'input')
    input.value = '有区别吗？'
    input.listeners.input[0]()
    click(findByClass(bar, 'tpc-primary'))
    await wait()
    const body = JSON.parse(fetchCalls.findLast(c => c.url.includes('/answer')).init.body)
    assert.deepEqual(body.answers, [])
    assert.equal(body.question, '[1/1 · q1] 哪张卡片？\n有区别吗？')
    choice.__accept({ ...request, id: 'unrelated', questions: [{ ...request.questions[0], question: '另一个问题' }] })
    await wait()
    assert.equal(button('恢复草稿'), undefined)
    choice.__accept({ ...request, id: 'repeat' })
    await wait()
    assert.deepEqual(choice.state.draft.q1.selected, [])
    click(button('恢复草稿'))
    assert.deepEqual(choice.state.draft.q1.selected, ['方案 A'])
  } finally { stop() }
})

test('其他单行居中，多行增高，最小化拖动不误展开且位置受视口约束', async () => {
  const choice = createChoiceModule(ctx)
  const stop = choice.start()
  const wait = () => new Promise(resolve => setTimeout(resolve, 12))
  const root = documentStub.body.children.findLast(n => n.id === 'dsh-top-pending-choice-root')
  const tray = documentStub.body.children.findLast(n => n.id === 'dsh-top-pending-choice-pill')
  const click = el => el.listeners.click[0]({ target: el, stopPropagation() {} })
  window.innerWidth = 800; window.innerHeight = 600
  try {
    choice.__accept(request)
    await wait()
    click(findByClass(root, 'tpc-primary'))
    await wait()
    assert.ok(choice.state.error)
    click(findByClass(root, 'tpc-btn-left'))
    await wait()
    const input = findByClass(root, 'tpc-other-field')
    assert.equal(input.style.height, '20px')
    input.value = '蓝星\n月亮'; input.scrollHeight = 40; input.listeners.input[0]()
    assert.equal(input.style.height, '40px')
    assert.equal(choice.state.error, '')
    click(findByClass(root, 'tpc-min'))
    await wait()
    const pill = findByClass(tray, 'tpc-pill')
    Object.assign(pill, { offsetWidth: 220, offsetHeight: 50, getBoundingClientRect: () => ({left: 40, top: 50}), setPointerCapture() {} })
    const event = { target: pill, button: 0, pointerId: 1, clientX: 60, clientY: 70, detail: 1, stopPropagation() {} }
    pill.listeners.pointerdown[0](event)
    pill.listeners.pointermove[0]({ ...event, clientX: -10, clientY: 900 })
    pill.listeners.pointerup[0](event)
    pill.listeners.click[0](event)
    assert.equal(choice.state.minimized, true)
    assert.deepEqual([pill.style.left, pill.style.top], ['8px', '542px'])
    pill.listeners.pointerdown[0](event); pill.listeners.pointerup[0](event); pill.listeners.click[0](event)
    await wait()
    assert.equal(findByClass(root, 'tpc-other-field').value, input.value)
    click(findByClass(root, 'tpc-min'))
    await wait()
    assert.equal(findByClass(tray, 'tpc-pill').style.left, '8px')
  } finally { stop() }
})

test('DOM 冒烟：start → accept → 点选 → 提交', async () => {
  const choice = createChoiceModule(ctx)
  const stop = choice.start()
  assert.equal(typeof stop, 'function')
  try {

  choice.__accept(request, Date.now())
  await new Promise((resolve) => setTimeout(resolve, 10))

  const root = documentStub.body.children.findLast((node) => node.id === 'dsh-top-pending-choice-root')
  assert.ok(root, '弹窗根节点已挂到 body')
  const panel = findByClass(root, 'tpc-panel')
  assert.ok(panel, '生成了 tpc-panel')
  const title = findByClass(root, 'tpc-title')
  assert.equal(title.textContent, '哪张卡片？')
  const rows = []
  const collect = (node) => {
    if (typeof node.className === 'string' && node.className.split(/\s+/).includes('tpc-num')) rows.push(node)
    for (const child of node.children ?? []) if (child instanceof El) collect(child)
  }
  collect(root)
  assert.equal(rows.length, 2)

  // 点第一行：无预览时走数字行，点击 head 进入 toggle
  const firstHead = findByClass(rows[0], 'tpc-num-head')
  assert.ok(firstHead, '数字行有 head')
  firstHead.listeners.click[0]({ target: firstHead, stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.deepEqual(choice.state.draft.q1.selected, ['方案 A'])

  // 点「提交」：末题 → submit('submit')
  const submitButton = findByClass(panel, 'tpc-primary')
  assert.ok(submitButton, '存在提交按钮')
  submitButton.listeners.click[0]({ target: submitButton, stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 30))

  const answerCall = fetchCalls.findLast((call) => call.url.includes('/answer'))
  assert.ok(answerCall, '提交请求已发出')
  const body = JSON.parse(answerCall.init.body)
  assert.equal(body.requestId, 'req-smoke')
  assert.equal(body.action, 'submit')
  assert.deepEqual(body.answers, [{ id: 'q1', selected: ['方案 A'] }])
  } finally {
    stop()
  }
})
