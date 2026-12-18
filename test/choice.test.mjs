/**
 * 可视化选项（let_user_choose）纯逻辑测试（node:test）。
 *
 * 这些函数在浏览器 bundle 里也是同一份实现：client.js 的 exports.__test
 * 把它们暴露出来，这里直接验证编码与校验，不依赖 DOM。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

let definition
globalThis.window = { __ModuleLoader__: { load: (def) => { definition = def } } }
await import(new URL('../lib/client.js', import.meta.url).href)

const {
  choiceHistory,
  choiceModeOf,
  choiceInitialDraft,
  choiceMissingRequired,
  choiceBuildAnswers,
  notifyActionOf,
} = definition.factory().__test

const view = (questions, extra = {}) => ({ id: 'req-1', questions, test: false, ...extra })

test('回看按题号对齐多选、填空、备注、提示、跳过和得分，不带预览', () => {
  const questions = [{ id: 'q2', question: '颜色', options: [{ preview: { value: 'private-preview' } }] },
    { question: '补充' }, { question: '其他' }]
  const record = choiceHistory({ args: { value: k => k === 'questions' ? questions : undefined },
    meta: { status: 'answered', answers: [
      { id: 'q4', skipped: true }, { id: 'q3', custom: '答复\n第二行' },
      { id: 'q2', selected: ['红', '蓝'], hints: ['红'], notes: [{ label: '蓝', note: '喜欢' }] },
    ], score: { correct: 1, total: 3 } } })
  assert.equal(record.badge, '2/3 已回答')
  assert.deepEqual(record.rows.map(r => r.answer), ['红\n蓝', '答复\n第二行', '已跳过'])
  assert.match(record.rows[0].extra.join(' '), /喜欢.*红/)
  assert.match(record.detail, /1\/3/)
  assert.doesNotMatch(JSON.stringify(record), /private-preview/)
})

test('旧记录优先回看原文，再回退到摘要；失败不伪装成作答', () => {
  const block = { args: { title: '交互预览', questions: [{ question: '选哪个？' }] },
    meta: { status: 'answered', summary: '旧摘要' } }
  assert.equal(choiceHistory(block).detail, '旧摘要')
  const content = [{ type: 'text', text: 'User answered:\n- q1: 太阳' }]
  assert.equal(choiceHistory({ ...block, content }).detail, content[0].text)
  const failed = choiceHistory({ ...block, isError: true, error: { reason: 'another choice is already waiting' } })
  assert.equal(failed.badge, '失败')
  assert.match(failed.detail, /没有发出新问题/)
  assert.match(failed.detail, /already waiting/)
  assert.equal(failed.rows[0].answer, '')
  assert.equal(choiceHistory({ meta: { status: 'asked', question: '什么意思？' } }).detail, '什么意思？')
  assert.equal(choiceHistory({ meta: { status: 'timeout' } }).badge, '已超时')
  assert.equal(choiceHistory({ meta: { status: 'cancelled' } }).badge, '已取消')
})

test('choiceModeOf：题型判定（测验优先，其次看第一题）', () => {
  assert.equal(choiceModeOf({ test: true, questions: [{ mode: 'fill' }] }), 'quiz')
  assert.equal(choiceModeOf({ questions: [{ mode: 'multi' }] }), 'multi')
  assert.equal(choiceModeOf({ questions: [{ multiSelect: true }] }), 'multi')
  assert.equal(choiceModeOf({ questions: [{ mode: 'confirm' }] }), 'confirm')
  assert.equal(choiceModeOf({ questions: [{ mode: 'fill' }] }), 'fill')
  assert.equal(choiceModeOf({ questions: [{}] }), 'ask')
})

test('choiceInitialDraft：每题都有完整草稿字段', () => {
  const draft = choiceInitialDraft(view([{ id: 'q1' }, { id: 'q2', mode: 'fill' }]))
  assert.deepEqual(Object.keys(draft), ['q1', 'q2'])
  assert.deepEqual(draft.q1, { selected: [], custom: '', notes: {}, hints: {}, skipped: false })
})

test('choiceMissingRequired：必填、跳过与填空', () => {
  const target = view([
    { id: 'q1', required: true, mode: 'single', options: [] },
    { id: 'q2', required: true, mode: 'fill' },
  ])
  const draft = choiceInitialDraft(target)
  assert.equal(choiceMissingRequired(target, draft), true)
  draft.q1.selected = ['A']
  assert.equal(choiceMissingRequired(target, draft), true, '填空还空着')
  draft.q2.custom = '写点什么'
  assert.equal(choiceMissingRequired(target, draft), false)
  draft.q1.skipped = true
  assert.equal(choiceMissingRequired(target, draft), false, '跳过的必填题不再拦')
})

test('choiceBuildAnswers：跳过、填空、其他、备注与提示', () => {
  const target = view([
    { id: 'pick', mode: 'single', options: [{ label: 'A' }, { label: 'B' }] },
    { id: 'skip', mode: 'single', options: [{ label: 'C' }] },
    { id: 'fill', mode: 'fill' },
  ])
  const draft = choiceInitialDraft(target)
  draft.pick.selected = ['B']
  draft.pick.custom = '  补充  '
  draft.pick.notes = { B: '  这条备注  ', A: '   ' }
  draft.pick.hints = { B: true }
  draft.skip.skipped = true
  draft.fill.custom = '  文本答案  '
  const answers = choiceBuildAnswers(target, draft)
  assert.deepEqual(answers[0], {
    id: 'pick',
    selected: ['B'],
    custom: '补充',
    hints: ['B'],
    notes: [{ label: 'B', note: '这条备注' }],
  })
  assert.deepEqual(answers[1], { id: 'skip', selected: [], skipped: true })
  assert.deepEqual(answers[2], { id: 'fill', selected: [], custom: '文本答案' })
})

test('choiceBuildAnswers：空其他不写 custom，空备注被过滤', () => {
  const target = view([{ id: 'q', mode: 'single', options: [{ label: 'A' }] }])
  const draft = choiceInitialDraft(target)
  draft.q.selected = ['A']
  draft.q.custom = '   '
  draft.q.notes = { A: ' ' }
  assert.deepEqual(choiceBuildAnswers(target, draft), [{ id: 'q', selected: ['A'] }])
})

test('notifyActionOf：前台只响提示音，后台按模式分流，其他窗口已提示则静默', () => {
  assert.equal(notifyActionOf({ mode: 'off', visible: true, focused: true }), 'none')
  assert.equal(notifyActionOf({ mode: 'windows', visible: true, focused: true }), 'chime')
  assert.equal(notifyActionOf({ mode: 'browser', visible: true, focused: true }), 'chime')
  assert.equal(notifyActionOf({ mode: 'browser', visible: true, focused: false }), 'browser')
  assert.equal(notifyActionOf({ mode: 'browser', visible: false, focused: false }), 'browser')
  assert.equal(notifyActionOf({ mode: 'windows', visible: false, focused: false }), 'none')
  assert.equal(notifyActionOf({ mode: 'windows', visible: true, focused: true, recentlyNoticed: true }), 'none')
  assert.equal(notifyActionOf({ mode: 'browser', visible: true, focused: false, recentlyNoticed: true }), 'none')
})
