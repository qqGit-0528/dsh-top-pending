// Standalone: PLAYWRIGHT_PATH and CHROMIUM_PATH optionally select local installations.
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({ viewport: { width: 380, height: 650 } })
  page.setDefaultTimeout(3000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <div data-conversation-session="s" data-conversation-region="chat"><div data-conversation-scroll style="height:530px;position:relative">
    <div data-composer-seat style="position:absolute;bottom:0;height:65px"><input id="composer" aria-label="聊天"></div></div>
    <div id="native"><textarea aria-label="审批批注">草稿</textarea>
    <div data-approval-key="approval:1" aria-busy="false"></div></div></div>` }))
  await page.goto('http://localhost/')
  await page.evaluate(() => {
    window.__ModuleLoader__ = { load: d => { window.api = d.factory() } }
    window.fetch = async (url, init) => url.includes('sandbox-gate') ? new Promise(resolve => {
      window.sent = JSON.parse(init.body)
      window.release = () => resolve(Response.json({ ok: true }))
    }) : Response.json({})
  })
  await page.addScriptTag({ path: fileURLToPath(new URL('../lib/client.js', import.meta.url)) })
  await page.evaluate(() => {
    window.answers = []
    window.p = { sessionId: 's', key: 'approval:1', kind: 'approval', toolName: 'bash',
      reason: 'Sandbox gate [x] ' + '长'.repeat(500), callId: 'c', answerable: true,
      answer(v) { answers.push(v); this.answerable = false } }
    window.dispose = api.apply({ sessions: {}, slots: { inject(name, fn) { fn() }, register(meta, component) {
      if (meta.id === 'dsh-top-pending-probe') component({ useChat: () => ({ c: JSON.stringify({ command: 'x'.repeat(5000) }) }) })
    } }, uiSession: { sessionStatus: { getSnapshot: () => new Map([['s', { pendingInteraction: p }]]),
      subscribe(fn) { window.refresh = fn } } } })
  })
  const note = page.locator('.tp-note')
  const bottom = page.locator('#native textarea')
  assert.equal(await bottom.inputValue(), '草稿')
  assert.equal(await note.inputValue(), '草稿')
  await note.fill('新批注')
  assert.equal(await bottom.inputValue(), '新批注')
  await page.click('.tp-head'); await page.click('.tp-collapsed')
  assert.equal(await note.inputValue(), '新批注')
  await page.click('.tp-window [data-act=minimize]')
  await page.click('.tpc-pill [data-act=expand]')
  assert.equal(await note.inputValue(), '新批注')
  await page.click('#composer')
  await page.keyboard.type('chat')
  assert.equal(await page.inputValue('#composer'), 'chat')
  assert.deepEqual(await page.evaluate(() => answers), [])
  await bottom.fill('从底部')
  assert.equal(await note.inputValue(), '从底部')
  await page.waitForFunction(() => document.querySelector('.tp-body').textContent.includes('x'.repeat(5000)))
  assert.ok(await page.evaluate(() => {
    const box = document.querySelector('.tp-window').getBoundingClientRect()
    const area = document.querySelector('[data-conversation-scroll]').getBoundingClientRect()
    const seat = document.querySelector('[data-composer-seat]').getBoundingClientRect()
    return box.left >= area.left && box.right <= area.right && Math.abs(box.top - area.top - 10) < 1 && box.bottom <= seat.top - 9 &&
      Math.abs(box.left + box.right - area.left - area.right) < 2
  }))
  await page.evaluate(() => { document.querySelector('[data-composer-seat]').style.height = '120px' })
  await page.waitForFunction(() => document.querySelector('.tp-window').getBoundingClientRect().bottom <= document.querySelector('#composer').getBoundingClientRect().top - 9)
  await page.evaluate(() => {
    const field = document.querySelector('#native textarea')
    const replacement = field.cloneNode()
    replacement.value = '另一份'
    field.replaceWith(replacement)
  })
  await bottom.fill('另一份改动')
  assert.equal(await note.inputValue(), '从底部')
  await page.click('[data-outcome=rejected]')
  assert.equal(await page.evaluate(() => window.sent), undefined)
  await bottom.fill('从底部')
  await page.locator('[data-approval-key]').evaluate(el => el.setAttribute('aria-busy', 'true'))
  await page.click('[data-outcome=rejected]')
  assert.equal(await page.evaluate(() => window.sent), undefined)
  await page.locator('[data-approval-key]').evaluate(el => el.setAttribute('aria-busy', 'false'))
  await page.click('[data-outcome=rejected]')
  assert.equal(await page.evaluate(() => document.querySelector('#native').inert), true)
  await page.locator('#native').evaluate(el => {
    const replacement = el.cloneNode(true)
    replacement.inert = false
    el.replaceWith(replacement)
  })
  assert.equal(await page.evaluate(() => document.querySelector('#native').inert), true)
  assert.equal(await page.evaluate(() => sent.text), '从底部')
  await page.evaluate(() => release())
  await page.waitForFunction(() => answers.length === 1)
  assert.equal(await page.evaluate(() => document.querySelector('#native').inert), false)
  assert.deepEqual(await page.evaluate(() => answers), ['rejected'])
  await page.evaluate(() => { window.p = { ...p, key: 'approval:2', callId: 'next', answerable: true }; refresh() })
  assert.equal(await note.inputValue(), '')
  await page.evaluate(() => { window.p = { ...p, reason: 'ordinary' }; refresh() })
  assert.equal(await note.count(), 0)
  await page.click('[data-outcome=allowed-once]')
  assert.deepEqual(await page.evaluate(() => answers), ['rejected', 'allowed-once'])
  await page.evaluate(() => {
    window.p = { sessionId: 's', kind: 'plan-review', key: 'plan:1', answer: v => answers.push(v),
      questions: [{ id: 'plan', intent: { kind: 'plan-review', approve: '同意' }, question: '执行吗？', detail: '计划'.repeat(800) + '末尾', options: [{ label: '同意' }] }] }
    refresh()
  })
  assert.ok((await page.textContent('.tp-plan')).endsWith('末尾'))
  await page.fill('.tp-oi', '保留修改意见')
  await page.click('.tp-heading')
  await page.locator('.tp-collapsed button[data-act=expand]').press('Enter')
  assert.equal(await page.inputValue('.tp-oi'), '保留修改意见')
  await page.click('[data-act=other]')
  assert.deepEqual(await page.evaluate(() => answers[2]), { answers: [{ id: 'plan', selected: [], custom: '保留修改意见' }] })
  await page.evaluate(() => dispose())
  assert.deepEqual(errors, [])
  console.log('PASS: gate draft, narrow layout, decision, request isolation and ordinary approval')
} finally { await browser.close() }
