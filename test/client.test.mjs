/**
 * dsh-top-pending 客户端纯逻辑测试（node:test）。
 *
 * 覆盖范围：多问题批次的草稿状态机、官方应答载荷编码、分页 HTML 渲染。
 * 这里的用例直接加载 `lib/client.js` 的浏览器 bundle 工厂（stub
 * `window.__ModuleLoader__`），经 `exports.__test` 拿到与线上同一份实现，
 * 不复制逻辑、不依赖 DOM。
 *
 * 运行：node --test test/
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

let definition
globalThis.window = { __ModuleLoader__: { load: (def) => { definition = def } } }
await import(new URL('../lib/client.js', import.meta.url).href)

const t = definition.factory().__test

test('置顶窗口避让滚动区内的输入框，输入框增高不改变窗口起点', () => {
  const rect = { left: 320, top: 120, width: 960, height: 680, bottom: 800 }
  const measure = top => t.panelBounds(rect, { top, height: 800 - top }, 1280, 800)
  assert.deepEqual(measure(700), { x: 320, y: 130, w: 960, h: 560 })
  assert.deepEqual(measure(600), { x: 320, y: 130, w: 960, h: 460 })
  assert.equal(t.panelBounds(rect, null, 1280, 760).h, 620)
})

test('固定权限只显示明确的决定，区分记住与本次，计划保留原始标签', () => {
  const question = { id: 'p', intent: { kind: 'approval', approve: '允许', reject: '拒绝', remember: { approve: '一直允许', reject: '始终拒绝' } },
    options: ['拒绝', '允许', '一直允许', '始终拒绝', '无关'].map(label => ({ label })) }
  const html = t.fixedActions(question, 's')
  assert.equal(html.match(/data-act="pick"/g).length, 4)
  assert.equal(html.match(/记住决定/g).length, 2)
  assert.doesNotMatch(html, /无关|data-act="other"|data-act="skip"/)
  const label = '通过 <A> & "B"'
  const plan = { id: 'plan', intent: { kind: 'plan-review', approve: label }, options: [{ label }] }
  assert.match(t.fixedActions(plan, 's'), /通过 &lt;A&gt; &amp; &quot;B&quot;/)
  const run = action => t.encodeAnswers([plan], t.applyAct({ questions: [plan], draft: t.freshDraft([plan]) }, action).draft.answers)
  assert.deepEqual(run({ act: 'pick', label }), { answers: [{ id: 'plan', selected: [label] }] })
  assert.deepEqual(run({ act: 'other', text: '请再核对' }), { answers: [{ id: 'plan', selected: [], custom: '请再核对' }] })
})

test('放大指令保留换行和缩进，原文不作为 HTML 注入', () => {
  const command = `python3 - <<'PY'\n  print('</pre><img src=x>')\nPY`
  const full = JSON.stringify({ description: '示例', command }, null, 2)
  assert.equal(t.readerText('args', full), command)
  assert.equal(t.readerText('reason', full), full)
  assert.equal(t.readerText('args', '未解析的原文'), '未解析的原文')
  assert.equal(t.readerText('args', '{"path":"demo"}'), '{"path":"demo"}')
  const html = t.readingBlock('args', '查看完整指令', full)
  assert.match(html, /data-act="zoom"/)
  assert.match(html, /&lt;img/)
  assert.doesNotMatch(html, /<img|data-act="approval"/)
})

test('重绘后恢复外层和每张审批的详情位置，不把旧位置套给新请求', () => {
  const part = (request, top) => {
    const details = { open: top > 0 }, pre = { scrollTop: top, scrollLeft: 0 }
    return { dataset: { part: 'args' }, closest: () => ({ dataset: { request } }),
      querySelector: name => name === 'pre' ? pre : details, details, pre }
  }
  const list = (reading, scrollTop, ...parts) => {
    const body = { scrollTop: scrollTop * 2 }
    return { dataset: { reading }, scrollTop, querySelectorAll: () => parts, querySelector: () => body, body }
  }
  const saved = t.captureReading(list('ab', 123, part('a', 456), part('b', 789)))
  const a = part('a', 0), b = part('b', 0), c = part('c', 0)
  const rebuilt = list('ab', 0, a, b)
  t.restoreReading(rebuilt, saved)
  assert.equal(rebuilt.body.scrollTop, 246)
  assert.deepEqual([rebuilt.scrollTop, a.details.open, a.pre.scrollTop, b.pre.scrollTop], [123, true, 456, 789])
  const fresh = list('c', 0, c)
  t.restoreReading(fresh, saved)
  assert.equal(fresh.body.scrollTop, 0)
  assert.deepEqual([fresh.scrollTop, c.details.open, c.pre.scrollTop], [0, false, 0])
})

test('阅读位置仅跟随原审批，不跨会话、请求或调用', () => {
  const a = { sessionId: 's', kind: 'approval', pending: { key: 'a', callId: '1' } }
  assert.equal(t.readingKey(a), t.readingKey({ ...a, title: '标题更新' }))
  assert.notEqual(t.readingKey(a), t.readingKey({ ...a, sessionId: 'b' }))
  assert.notEqual(t.readingKey(a), t.readingKey({ ...a, pending: { key: 'b', callId: '1' } }))
  assert.notEqual(t.readingKey(a), t.readingKey({ ...a, pending: { key: 'a', callId: '2' } }))
})

test('展开偏好仅用于新请求，移除、重排不覆盖手动状态', () => {
  const item = key => ({ sessionId: 's', kind: 'approval', pending: { key } })
  const first = t.panelState(new Set(), [item('a'), item('b')], false, false)
  assert.equal(first.collapsed, true)
  assert.equal(t.panelState(first.keys, [item('b')], false, false).collapsed, false)
  assert.equal(t.panelState(first.keys, [item('b'), item('a')], true, true).collapsed, true)
  assert.equal(t.panelState(first.keys, [item('c')], true, true).collapsed, false)
})

test('高级设置展示分钟和 KiB，原有整数配置往返不损失精度', () => {
  assert.deepEqual(t.settingsDraft({ timeoutMs: 600000, maxInlineBytes: 65536 }),
    { timeoutMs: '10', maxInlineBytes: '64', phpBinary: '' })
  for (const [timeoutMs, maxInlineBytes] of [[5000, 1024], [600001, 65537], [3600000, 1048576]]) {
    const config = { timeoutMs, maxInlineBytes, phpBinary: 'auto' }
    assert.deepEqual(t.settingsPayload(t.settingsDraft(config)), { confirm: true, ...config })
  }
})

test('高级设置拦截空值、非法数字与越界输入', () => {
  const valid = { timeoutMs: '10', maxInlineBytes: '64', phpBinary: '' }
  for (const timeoutMs of ['', 'NaN', '0.01', '61']) assert.equal(t.settingsPayload({ ...valid, timeoutMs }), null)
  for (const maxInlineBytes of ['', 'Infinity', '0', '1025']) assert.equal(t.settingsPayload({ ...valid, maxInlineBytes }), null)
})

/** 4 条真实形状的问题（来自 payment 项目文档翻新规划的提问）。 */
const fourQuestions = () => [
  {
    id: 'scope',
    header: '翻新范围',
    question: '这一轮翻新做到哪一档？',
    options: [
      { label: '五件套全做（推荐）', description: '需求设计 / 技术设计 / 实现原理 / 裁决清单 / 3 张图。' },
      { label: '四件套，不含图', description: '四篇正文全做，图留到后续独立交付。' },
      { label: '只做需求 + 技术两篇', description: '严格按原话，其余不动。' },
    ],
  },
  {
    id: 'naming',
    header: '命名与文件',
    question: '文档命名是否对齐 rowing（含重命名）？',
    options: [
      { label: '对齐 rowing 命名（推荐）', description: '需求文档.md → 需求设计文档.md。' },
      { label: '保留现有文件名', description: '结构对齐，文件名不动。' },
    ],
  },
  {
    id: 'archive',
    header: '历史件处置',
    question: 'v0.3.0 的验收报告与旧实现计划怎么放？',
    options: [
      { label: '归档 docs/archive/（推荐）', description: '历史证据仍可追溯，但退出正式区。' },
      { label: '原位保留 + 顶部历史标注', description: '改动最小。' },
    ],
  },
  {
    id: 'multi',
    header: '多选项',
    question: '这批要同时做哪几件？（可多选）',
    multiSelect: true,
    options: [
      { label: '规则文档', description: '补规则说明。' },
      { label: '架构图', description: '补架构图。' },
    ],
  },
]

const itemOf = (questions, sessionId = 's1') => ({ sessionId, kind: 'question', title: 'payment 项目文档翻新规划', pending: { questions } })

/** 按顺序作答（单选题选项标签 / 多选题数组）。 */
const answerAll = (questions, labels) => {
  let draft = t.freshDraft(questions)
  labels.forEach((label, index) => {
    assert.equal(draft.index, index, `应停在第 ${index + 1} 题`)
    draft = Array.isArray(label)
      ? label.reduce((acc, one) => t.pickOption(acc, questions, one), draft)
      : t.pickOption(draft, questions, label)
  })
  return draft
}

test('多题批次：单选点击即前进，答案只落在该题', () => {
  const questions = fourQuestions()
  const draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', ['规则文档', '架构图']])

  assert.deepEqual(draft.answers[0], { selected: ['五件套全做（推荐）'], custom: '', skipped: false })
  assert.deepEqual(draft.answers[1].selected, ['对齐 rowing 命名（推荐）'])
  assert.deepEqual(draft.answers[3].selected, ['规则文档', '架构图'])
  assert.equal(draft.index, 3, '末题原地停留')
  assert.equal(t.firstIncomplete(draft.answers), -1)
})

test('多选切换：再次点击取消该项', () => {
  const questions = fourQuestions()
  let draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', []])
  draft = t.pickOption(draft, questions, '规则文档')
  draft = t.pickOption(draft, questions, '架构图')
  draft = t.pickOption(draft, questions, '规则文档')
  assert.deepEqual(draft.answers[3].selected, ['架构图'])
  assert.equal(draft.index, 3, '多选不改变页号')
})

test('自定义文本：单选互斥、多选可共存、可清除跳过标记', () => {
  const questions = fourQuestions()
  let draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', ['规则文档']])
  draft = t.setCustom(draft, questions, '再加一份术语表')
  assert.deepEqual(draft.answers[3], { selected: ['规则文档'], custom: '再加一份术语表', skipped: false })

  const first = t.setCustom(t.gotoIndex(draft, 0), questions, '自定义：只要两篇')
  assert.deepEqual(first.answers[0], { selected: [], custom: '自定义：只要两篇', skipped: false }, '单选自定义清空已选项')
})

test('跳过：标记 skipped 并前进；前面的缺口能被 firstIncomplete 找到', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  draft = t.skipAt(draft, questions)
  assert.deepEqual(draft.answers[0], { selected: [], custom: '', skipped: true })
  assert.equal(t.isCompleted(draft.answers[0]), true)
  assert.equal(draft.index, 1)
  assert.equal(t.firstIncomplete(draft.answers), 1, '第 2 题未答')
})

test('gotoIndex：越界收敛，不破坏草稿', () => {
  const draft = t.freshDraft(fourQuestions())
  assert.equal(t.gotoIndex(draft, 99).index, 3)
  assert.equal(t.gotoIndex(draft, -5).index, 0)
  assert.equal(draft.index, 0, '原草稿不可变')
})

test('encodeAnswers：单选/多选/自定义/跳过的官方编码', () => {
  const questions = fourQuestions()
  let draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', []])
  draft = t.pickOption(draft, questions, '架构图')
  draft = t.setCustom(t.gotoIndex(draft, 1), questions, '改名并加别名')

  const payload = t.encodeAnswers(questions, draft.answers)
  assert.deepEqual(payload.answers[0], { id: 'scope', selected: ['五件套全做（推荐）'] })
  assert.deepEqual(payload.answers[1], { id: 'naming', selected: [], custom: '改名并加别名' }, '单选自定义不带 selected')
  assert.deepEqual(payload.answers[2], { id: 'archive', selected: ['归档 docs/archive/（推荐）'] })
  assert.deepEqual(payload.answers[3], { id: 'multi', selected: ['架构图'] }, '多选自定义前的已选项保留')

  const skipped = t.encodeAnswers(questions, t.skipAt(t.freshDraft(questions), questions).answers)
  assert.deepEqual(skipped.answers[0], { id: 'scope', selected: [] })
})

test('分页渲染：题干、选项、进度、回显与「下一题」都在', () => {
  const questions = fourQuestions()
  const draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', ['规则文档']])
  const page = t.questionPage(itemOf(questions), draft)

  assert.match(page.html, /第 4 题 \/ 共 4 题/)
  assert.match(page.html, /这批要同时做哪几件？/)
  assert.match(page.html, /data-act="goto"/, '回显条可跳题')
  assert.match(page.html, /五件套全做（推荐）/, '回显里带已答内容')
  assert.match(page.html, /归档 docs\/archive\/（推荐）/)
  assert.match(page.actions, /提交/)
  assert.doesNotMatch(page.actions, /下一题/)
  assert.match(page.html, /data-picked="true">规则文档 ✓/)

  const second = t.questionPage(itemOf(questions), t.gotoIndex(draft, 1))
  assert.match(second.html, /第 2 题 \/ 共 4 题/)
  assert.match(second.actions, /下一题/)
  assert.match(second.actions, /上一题/)
  assert.match(second.actions, /data-act="next" data-session="s1">下一题/)
  assert.match(second.actions, /data-act="submit" data-session="s1">提交/, '全部答完后非末页也给提交')
})

test('分页渲染：缺口未答时末页「提交」禁用、并提示哪一题没答', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  draft = t.pickOption(draft, questions, '五件套全做（推荐）')           // 1 已答
  draft = t.skipAt(draft, questions)                                    // 2 跳过
  draft = t.gotoIndex(draft, 3)                                         // 直接跳到末页

  const page = t.questionPage(itemOf(questions), draft)
  assert.match(page.actions, /data-act="submit" data-session="s1" disabled>提交/)
  assert.match(page.html, /第 3 题还没回答/)

  // 补齐第 3、4 题后，末页提交解禁
  draft = t.gotoIndex(draft, 2)
  draft = t.pickOption(draft, questions, '归档 docs/archive/（推荐）')
  draft = t.gotoIndex(draft, 3)
  draft = t.pickOption(draft, questions, '规则文档')
  const last = t.questionPage(itemOf(questions), draft)
  assert.doesNotMatch(last.actions, /disabled>提交/)
})

test('结束后的缺口检查：跳到第一道未答题', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  draft = t.pickOption(draft, questions, '五件套全做（推荐）')
  draft = t.skipAt(draft, questions)                        // 2 跳过
  draft = t.gotoIndex(draft, 3)
  draft = t.pickOption(draft, questions, '规则文档')
  const missing = t.firstIncomplete(draft.answers)
  assert.equal(missing, 2)
  const jumped = t.gotoIndex(draft, missing)
  assert.equal(jumped.index, 2)
  assert.match(t.questionPage(itemOf(questions), jumped).html, /第 3 题 \/ 共 4 题/)
})

test('单题批次：行为与旧版一致（单选点击即答，不出现下一题）', () => {
  const questions = [fourQuestions()[1]]
  const page = t.questionPage(itemOf(questions), t.freshDraft(questions))
  assert.match(page.html, /第 1 题 \/ 共 1 题/)
  assert.doesNotMatch(page.actions, /下一题/)
  assert.match(page.actions, /提交/)
  assert.match(page.actions, /disabled>提交/, '未作答时不可提交')
  assert.doesNotMatch(page.html, /data-act="goto"/, '单题不显示回显条')

  const answered = t.pickOption(t.freshDraft(questions), questions, '保留现有文件名')
  assert.deepEqual(t.encodeAnswers(questions, answered.answers).answers, [{ id: 'naming', selected: ['保留现有文件名'] }])
})

test('自定义文本按题目隔离并进入渲染值', () => {
  const questions = fourQuestions()
  let draft = answerAll(questions, ['五件套全做（推荐）', '对齐 rowing 命名（推荐）', '归档 docs/archive/（推荐）', []])
  draft = t.setCustom(draft, questions, '自定义 A')
  const onThird = t.questionPage(itemOf(questions), t.gotoIndex(draft, 2))
  assert.doesNotMatch(onThird.html, /value="自定义 A"/, '当前页不是第 4 题')
  assert.match(onThird.html, new RegExp(`data-oi="s1" data-index="2" value=""`))
  const onFourth = t.questionPage(itemOf(questions), draft)
  assert.match(onFourth.html, /value="自定义 A"/)
})

test('批次签名变化时草稿重建（新一批提问不带旧答案）', () => {
  const questions = fourQuestions()
  const fresh = t.freshDraft(questions)
  const changed = questions.slice(0, 2)
  assert.notEqual(t.questionSig(questions), t.questionSig(changed))
  assert.equal(fresh.answers.length, 4)
  assert.equal(t.freshDraft(changed).answers.length, 2)
})

test('applyAct：多题批次的 pick/next/skip/other 映射', () => {
  const questions = fourQuestions()
  const state = { questions, draft: t.freshDraft(questions) }

  const picked = t.applyAct(state, { act: 'pick', label: '五件套全做（推荐）' })
  assert.equal(picked.submit, undefined, '多题批次选完不立即提交')
  assert.equal(picked.draft.index, 1, '单选自动前进')

  const blocked = t.applyAct({ questions, draft: picked.draft }, { act: 'next' })
  assert.equal(blocked.draft, undefined)
  assert.equal(blocked.error, true, '未作答不能下一题')

  const answered = t.applyAct({ questions, draft: picked.draft }, { act: 'pick', label: '对齐 rowing 命名（推荐）' })
  assert.equal(answered.draft.index, 2, '第二题答完自动进入第三题')
  const answered2 = t.applyAct({ questions, draft: answered.draft }, { act: 'pick', label: '归档 docs/archive/（推荐）' })
  assert.equal(answered2.draft.index, 3)
  assert.equal(t.applyAct({ questions, draft: t.gotoIndex(answered2.draft, 2) }, { act: 'next' }).draft.index, 3, '已作答时下一题可前进')

  const empty = t.applyAct(state, { act: 'other', text: '   ' })
  assert.equal(empty.draft, undefined)
  assert.equal(empty.focus, true)
  assert.equal(empty.message.length > 0, true)

  const last = t.gotoIndex(t.freshDraft(questions), 3)
  assert.equal(t.applyAct({ questions, draft: last }, { act: 'skip' }).submit, true, '末题跳过即提交')
  assert.equal(t.applyAct({ questions, draft: last }, { act: 'other', text: '自定义' }).submit, true, '末题自定义即提交')
  assert.equal(t.applyAct({ questions, draft: last }, { act: 'submit' }).submit, true)
  assert.equal(t.applyAct({ questions, draft: last }, { act: 'goto', index: 1 }).draft.index, 1)
  assert.equal(t.applyAct({ questions, draft: last }, { act: 'prev' }).draft.index, 2)
})

test('applyAct：非末题自定义文本 → 写入并前进', () => {
  const questions = fourQuestions()
  const outcome = t.applyAct({ questions, draft: t.freshDraft(questions) }, { act: 'other', text: ' 只要两篇 ' })
  assert.deepEqual(outcome.draft.answers[0], { selected: [], custom: '只要两篇', skipped: false })
  assert.equal(outcome.draft.index, 1)
  assert.equal(outcome.submit, undefined)
})

test('applyAct：单题批次保持「单选点击即答」', () => {
  const questions = [fourQuestions()[1]]
  const state = { questions, draft: t.freshDraft(questions) }
  assert.equal(t.applyAct(state, { act: 'pick', label: '保留现有文件名' }).submit, true)
  assert.equal(t.applyAct(state, { act: 'skip' }).submit, true)
  assert.equal(t.applyAct(state, { act: 'other', text: '两者都要' }).submit, true)
})

test('fulfillGaps：未答题先补回来，答满则放行', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  draft = t.pickOption(draft, questions, '五件套全做（推荐）')
  draft = t.skipAt(draft, questions) // 第 2 题跳过

  const gap = t.fulfillGaps(draft)
  assert.equal(gap.draft.index, 2)
  assert.equal(gap.error, true)
  assert.match(gap.message, /第 3 题/)

  let full = t.freshDraft(questions)
  full = t.pickOption(full, questions, '五件套全做（推荐）')
  full = t.skipAt(full, questions)
  full = t.pickOption(t.gotoIndex(full, 2), questions, '归档 docs/archive/（推荐）')
  full = t.pickOption(t.gotoIndex(full, 3), questions, '架构图')
  assert.deepEqual(t.fulfillGaps(full), {})
})

test('端到端：四个岔路口经 applyAct 走到一次整批提交', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  const acts = [
    { act: 'pick', label: '五件套全做（推荐）' },
    { act: 'pick', label: '对齐 rowing 命名（推荐）' },
    { act: 'other', text: '归档并加 README 指引' },
    { act: 'pick', label: '规则文档' },
    { act: 'pick', label: '架构图' },
    { act: 'submit' },
  ]

  let submitted = false
  for (const action of acts) {
    const outcome = t.applyAct({ questions, draft }, action)
    if (outcome.draft !== undefined) draft = outcome.draft
    if (outcome.submit === true) {
      assert.deepEqual(t.fulfillGaps(draft), {}, '不该有缺口')
      submitted = true
      break
    }
  }

  assert.equal(submitted, true)
  assert.deepEqual(t.encodeAnswers(questions, draft.answers), {
    answers: [
      { id: 'scope', selected: ['五件套全做（推荐）'] },
      { id: 'naming', selected: ['对齐 rowing 命名（推荐）'] },
      { id: 'archive', selected: [], custom: '归档并加 README 指引' },
      { id: 'multi', selected: ['规则文档', '架构图'] },
    ],
  })
})

test('渲染出的每个 data-act 都有处理分支（防“按钮点了没反应”）', () => {
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  const handled = new Set()
  for (const match of source.matchAll(/act === '([a-zA-Z]+)'/g)) handled.add(match[1])
  for (const match of source.matchAll(/case '([a-zA-Z]+)':/g)) handled.add(match[1])
  assert.ok(handled.has('submit') && handled.has('goto') && handled.has('skip'), '处理分支应含分页动作')

  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  const rendered = [t.questionPage(itemOf(questions), draft)]
  draft = t.pickOption(draft, questions, '五件套全做（推荐）')
  rendered.push(t.questionPage(itemOf(questions), draft))
  rendered.push(t.questionPage(itemOf(questions), t.gotoIndex(draft, 2)))
  rendered.push(t.questionPage(itemOf(questions), t.gotoIndex(draft, 3)))

  for (const page of rendered) {
    const acts = [...`${page.html}${page.actions}`.matchAll(/data-act="([a-zA-Z]+)"/g)].map((match) => match[1])
    assert.ok(acts.length > 0)
    for (const act of new Set(acts)) assert.ok(handled.has(act), `未处理的 data-act=${act}`)
  }
})

test('isAnswerPayload：拦住「多包一层」这类载荷形状错误（v0.2.0 的真实 bug）', () => {
  const questions = fourQuestions()
  let draft = t.freshDraft(questions)
  draft = t.pickOption(draft, questions, '五件套全做（推荐）')
  draft = t.setCustom(t.gotoIndex(draft, 1), questions, '自定义')
  const payload = t.encodeAnswers(questions, draft.answers)

  assert.equal(t.isAnswerPayload(payload), true, 'encodeAnswers 的结果就是最终载荷')
  assert.equal(t.isAnswerPayload({ answers: payload }), false, '双层包装（正是 0.2.0 中过的坑）')
  assert.equal(t.isAnswerPayload(payload.answers), false, '裸数组')
  assert.equal(t.isAnswerPayload({ answers: [{ id: 'scope' }] }), false, '缺 selected')
  assert.equal(t.isAnswerPayload({ answers: [{ selected: [] }] }), false, '缺 id')
  assert.equal(t.isAnswerPayload(null), false)
  assert.equal(t.isAnswerPayload({ answers: [{ id: 'x', selected: [], custom: 'c' }] }), true)

  // 边界回归防护：pending.answer() 只接整批载荷或审批 outcome，不得再包对象字面量
  const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /pending\.answer\(\{/, 'pending.answer 不得再包一层')
})

test('HTML 转义：题干/选项/自定义文本中的尖括号与引号不会逃逸', () => {
  const questions = [{
    id: 'x',
    header: '<b>头</b>',
    question: '是否用 <script>alert("x")</script>？',
    options: [{ label: '用 "A" & B', description: '<i>说明</i>' }],
  }]
  let draft = t.setCustom(t.freshDraft(questions), questions, '<img src=x onerror=1> "q"')
  const page = t.questionPage(itemOf(questions), draft)
  assert.doesNotMatch(page.html, /<script>/)
  assert.doesNotMatch(page.html, /<img/)
  assert.match(page.html, /&lt;script&gt;/)
  assert.match(page.html, /用 &quot;A&quot; &amp; B/)
  assert.match(page.html, /&lt;b&gt;头&lt;\/b&gt;/)
})

test('通知模式迁移：旧布尔值 → 三档模式，非法值回退 off', () => {
  assert.equal(t.normalizeNotifyMode('off', '1'), 'off', '新键优先于旧键')
  assert.equal(t.normalizeNotifyMode('windows', null), 'windows')
  assert.equal(t.normalizeNotifyMode(undefined, '1'), 'browser', "旧版 '1' 迁移为浏览器通知")
  assert.equal(t.normalizeNotifyMode(undefined, '0'), 'off')
  assert.equal(t.normalizeNotifyMode('bug', null), 'off')
  assert.equal(t.normalizeNotifyMode(null, null), 'off')
})

test('通知事件收敛：缺省按默认值，未知键丢弃', () => {
  assert.deepEqual(t.normalizeNotifyEvents(null), { ...t.DEFAULT_NOTIFY_EVENTS })
  assert.deepEqual(
    t.normalizeNotifyEvents({ approval: false, completion: true, unknown: true }),
    { approval: false, question: true, plan: true, completion: true },
  )
  assert.deepEqual(t.normalizeNotifyEvents([]), { ...t.DEFAULT_NOTIFY_EVENTS }, '数组按空对象处理')
  assert.equal(t.DEFAULT_NOTIFY_EVENTS.completion, false, '完成提示默认关闭')
})

test('notifyKeyOf：待处理类型 → 通知事件键', () => {
  assert.equal(t.notifyKeyOf({ kind: 'approval' }), 'approval')
  assert.equal(t.notifyKeyOf({ kind: 'plan-review' }), 'plan')
  assert.equal(t.notifyKeyOf({ kind: 'question' }), 'question')
  assert.equal(t.notifyKeyOf({ kind: 'unknown' }), 'question', '未知类型按提问处理')
})

// ---------- 面板挂载锚点（DSH 0.2.2 的 conversation.hero.frame 包裹）----------

/**
 * 极简 DOM：只实现 placePanelBeforeScroll 用到的接口。
 * `insertBefore` 的语义对齐浏览器——参照节点不是子节点时抛 NotFoundError。
 * @returns 造节点与取文档序的辅助对象。
 */
const fakeDom = () => {
  class FakeNode {
    /**
     * @param {string} name - 便于断言的节点名。
     */
    constructor(name) {
      this.name = name
      /** @type {FakeNode[]} */
      this.children = []
      /** @type {FakeNode | null} */
      this.parentElement = null
    }

    /**
     * @param {FakeNode} child - 追加的子节点（先从旧父节点摘下）。
     * @returns {FakeNode} child
     */
    appendChild(child) {
      if (child.parentElement !== null) child.parentElement.removeChild(child)
      this.children.push(child)
      child.parentElement = this
      return child
    }

    /**
     * @param {FakeNode} child - 待插入节点。
     * @returns {boolean} 是否摘下成功。
     */
    removeChild(child) {
      const index = this.children.indexOf(child)
      if (index < 0) return false
      this.children.splice(index, 1)
      child.parentElement = null
      return true
    }

    /**
     * @param {FakeNode} child - 新节点。
     * @param {FakeNode} reference - 参照节点，必须是本节点的子节点。
     * @returns {FakeNode} child
     */
    insertBefore(child, reference) {
      if (!this.children.includes(reference)) {
        const error = new Error("Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.")
        error.name = 'NotFoundError'
        throw error
      }
      if (child.parentElement !== null) child.parentElement.removeChild(child)
      this.children.splice(this.children.indexOf(reference), 0, child)
      child.parentElement = this
      return child
    }

    /**
     * 文档序比较：本节点在 other 之前时返回 DOCUMENT_POSITION_FOLLOWING(4)。
     * @param {FakeNode} other - 另一节点。
     * @returns {number} 与浏览器同义的位掩码（只实现用到的两位）。
     */
    compareDocumentPosition(other) {
      const order = []
      const walk = (node) => { order.push(node); for (const child of node.children) walk(child) }
      let top = this
      while (top.parentElement !== null) top = top.parentElement
      walk(top)
      const mine = order.indexOf(this)
      const theirs = order.indexOf(other)
      if (mine < 0 || theirs < 0) return 1
      return mine < theirs ? 4 : (mine > theirs ? 2 : 0)
    }
  }
  return { FakeNode }
}

test('挂载锚点：0.2.1 直连结构（scroll 是 chat 区子节点）', () => {
  const { FakeNode } = fakeDom()
  const chat = new FakeNode('chat')
  const scroll = chat.appendChild(new FakeNode('scroll'))
  const panel = new FakeNode('panel')
  const hooks = []
  const onMove = () => { hooks.push('capture'); return () => hooks.push('restore') }
  assert.equal(t.placePanelBeforeScroll(panel, scroll, onMove), true)
  assert.equal(t.placePanelBeforeScroll(panel, scroll, onMove), true)
  assert.deepEqual(hooks, ['capture', 'restore'], '无关 DOM 更新不得回写旧位置')
  assert.equal(panel.parentElement, chat)
  assert.deepEqual(chat.children.map(node => node.name), ['panel', 'scroll'], '面板在滚动区之前')
})

test('挂载锚点：0.2.2 的 hero.frame 包裹（scroll 不是 chat 区直属子节点）', () => {
  const { FakeNode } = fakeDom()
  const chat = new FakeNode('chat')
  const layer = chat.appendChild(new FakeNode('layer')) // conversation.hero.frame，display:contents
  const scroll = layer.appendChild(new FakeNode('scroll'))
  const panel = new FakeNode('panel')
  // 旧实现按 chat 区插到 scroll 之前会抛错——这正是「面板整个不出现」的根因。
  assert.throws(() => chat.insertBefore(new FakeNode('other'), scroll), /NotFoundError/)
  assert.equal(t.placePanelBeforeScroll(panel, scroll), true, '插到 scroll 的父节点里，不抛错')
  assert.equal(panel.parentElement, layer)
  assert.deepEqual(layer.children.map(node => node.name), ['panel', 'scroll'], '面板仍在滚动区之前')
})

test('挂载锚点：重复调用保持幂等，不会把面板挪到 scroll 之后', () => {
  const { FakeNode } = fakeDom()
  const chat = new FakeNode('chat')
  const layer = chat.appendChild(new FakeNode('layer'))
  const scroll = layer.appendChild(new FakeNode('scroll'))
  const panel = new FakeNode('panel')
  t.placePanelBeforeScroll(panel, scroll)
  assert.equal(t.placePanelBeforeScroll(panel, scroll), true)
  assert.deepEqual(layer.children.map(node => node.name), ['panel', 'scroll'])
  // React 把面板挪到 scroll 之后：下一次调用要把它拉回来。
  layer.appendChild(panel)
  assert.deepEqual(layer.children.map(node => node.name), ['scroll', 'panel'])
  assert.equal(t.placePanelBeforeScroll(panel, scroll), true)
  assert.deepEqual(layer.children.map(node => node.name), ['panel', 'scroll'])
})

test('挂载锚点：没有父节点时返回 false（离开会话页）', () => {
  const { FakeNode } = fakeDom()
  const panel = new FakeNode('panel')
  assert.equal(t.placePanelBeforeScroll(panel, new FakeNode('scroll')), false)
  assert.equal(t.placePanelBeforeScroll(panel, null), false)
  assert.equal(panel.parentElement, null)
})

test('依赖声明：inject 必须包含子服务 uiSession.sessionStatus', () => {
  // 回归防护（0.4.0-alpha.9 修复的真因）：DSH 0.2.3 起 sessionStatus 不再挂在
  // `uiSession` 本体上，而由 dsh-client-ui-session-status 以子服务名
  // `uiSession.sessionStatus` 注册；其构造依赖 uiSession 的 pendingInteractions，
  // 所以注册必然晚于 `uiSession`。只声明 'uiSession' 时，Cordis 会在子服务就绪前
  // 调用 apply，插件读到 undefined 后走进「不可用则禁用」分支静默退出——
  // 顶部面板与提示音消失，而弹窗容器因为先于检查启动仍然留在 DOM 里，
  // 排查时极易误判成「客户端已加载」。
  const api = definition.factory()
  assert.ok(
    api.inject.includes('uiSession.sessionStatus'),
    'inject 缺少 uiSession.sessionStatus：DSH 0.2.3+ 上插件会被静默禁用',
  )
  // 其余依赖保持不变，防止改动时顺带丢掉服务。
  for (const name of ['sessions', 'uiSession', 'slots', 'locale']) {
    assert.ok(api.inject.includes(name), `inject 缺少 ${name}`)
  }
})
