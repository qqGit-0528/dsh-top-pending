import test from 'node:test'
import assert from 'node:assert/strict'

let api
globalThis.window = { __ModuleLoader__: { load(def) { api = def.factory().__test } } }
await import('../lib/client.js')
const fresh = () => ({ kind: 'approval', key: 'approval:1', sessionId: 's', callId: 'c', toolName: 'bash',
  reason: 'Sandbox gate [unique] denied: check', displayReason: '展示文案', answerable: true,
  answers: [], async answer(value) { this.answers.push(value) } })
const yes = () => true
const ok = () => Response.json({ ok: true })

test('标题仅提取门禁状态，理由、换行和设置路径留在正文，普通审批原样显示', () => {
  const body = '缺少信息：需要确认\n如常用可信脚本，可在「设置 → 沙箱门禁」调整。'
  const status = '沙箱门禁 · 等你确认 · 严格模式额外预审 · 写入范围未确定 · 预审未通过'
  const full = `${status}：${body}`
  assert.deepEqual(api.gateExplanation(fresh(), full), { status, body })
  const html = api.approvalReason(fresh(), api.gateExplanation(fresh(), full).body)
  assert.ok(!html.includes(status))
  assert.ok(html.includes(`<pre class="tp-pre">${body}</pre>`))
  assert.equal(api.readerText('reason', body), body)
  assert.deepEqual(api.gateExplanation({ ...fresh(), reason: 'other' }, full), { status: '', body: full })
  for (const label of ['沙箱门禁 · 等你确认 · 受管写入 · 预审故障', 'Sandbox gate · Awaiting your decision · Write scope uncertain · not cleared by review']) {
    assert.deepEqual(api.gateExplanation(fresh(), label + (label.startsWith('Sandbox') ? ': ' : '：') + body), { status: label, body })
  }
  assert.deepEqual(api.gateExplanation(fresh(), body), { status: '', body })
})

test('触发原因、模型理由或故障分行，设置提示只在完整说明显示', () => {
  for (const [trigger, label] of [['预审触发原因：', '模型判断理由：'], ['预审触发原因：', '故障原因：'], ['Review trigger: ', 'Reviewer rationale: '], ['Review trigger: ', 'Review error: ']]) {
    const body = `${trigger}scope\n${label}<git>: commit\nSettings → 标准`
    const html = api.approvalReason(fresh(), body)
    const [preview, full] = html.split('<details')
    assert.equal(preview.match(/class="tp-row"/g).length, 2)
    assert.ok(preview.includes(trigger) && preview.includes(label) && preview.includes('&lt;git&gt;: commit'))
    assert.ok(!preview.includes('Settings') && full.includes('Settings'))
    assert.ok(!html.includes('<git>'))
    const multi = api.approvalReason(fresh(), body.replace('commit\n', 'commit\nmore\n'))
    assert.ok(multi.split('<details')[0].includes('commit…') && multi.includes('more'))
  }
})

test('普通审批、提问和缺失 callId 均不匹配门禁', () => {
  for (const change of [{ kind: 'question' }, { reason: 'ordinary' }, { callId: '' }, { reason: null }]) {
    assert.equal(api.isGate({ ...fresh(), ...change }), false)
  }
})

test('批注先确认再答复，绑定原始请求；在途和已答复不重发', async () => {
  const p = fresh(), draft = { text: '仅本次' }
  let release
  const result = api.sendGate(p, 'allowed-once', draft, yes, (url, init) => {
    assert.equal(url, '/api/dsh-sandbox-gate/settings')
    assert.equal(init.headers['x-sandbox-gate'], '1')
    assert.equal(init.credentials, 'same-origin')
    assert.deepEqual(JSON.parse(init.body), { action: 'annotation', sessionId: 's', callId: 'c', toolName: 'bash',
      reason: p.reason, text: draft.text, outcome: 'allowed-once' })
    return new Promise(resolve => { release = resolve })
  })
  await assert.rejects(api.sendGate(p, 'rejected', draft, yes, ok))
  assert.deepEqual(p.answers, [])
  release(ok()); await result
  await assert.rejects(api.sendGate(p, 'rejected', draft, yes, ok))
  assert.deepEqual(p.answers, ['allowed-once'])
})

test('空白直接答复；失败后清空必须先清门禁批注', async () => {
  const p = fresh(), draft = { text: '保留' }
  await api.sendGate(fresh(), 'rejected', { text: '  ' }, yes, assert.fail)
  for (const response of [Response.json({ ok: false }), new Response('bad'), Response.json({ ok: true }, { status: 409 })]) {
    await assert.rejects(api.sendGate(p, 'allowed-once', draft, yes, () => response))
    assert.equal(draft.text, '保留')
    assert.deepEqual(p.answers, [])
  }
  draft.text = ''
  let cleared = false
  await api.sendGate(p, 'rejected', draft, yes, (_, init) => { cleared = JSON.parse(init.body).text === ''; return ok() })
  assert.ok(cleared)
  assert.deepEqual(p.answers, ['rejected'])
})

test('过期、切换请求、批注变化、非法决定和超限不答复', async () => {
  for (const change of ['expired', 'changed', 'edited', 'invalid', 'limit']) {
    const p = fresh(), draft = { text: change === 'limit' ? 'x'.repeat(2001) : 'x' }
    let current = true
    await assert.rejects(api.sendGate(p, change === 'invalid' ? 'always' : 'rejected', draft, () => current, () => {
      if (change === 'expired') p.answerable = false
      if (change === 'changed') current = false
      if (change === 'edited') draft.text = 'y'
      return ok()
    }))
    assert.deepEqual(p.answers, [])
  }
})
