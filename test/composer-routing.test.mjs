import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'

test('门禁只让出同会话、同审批、同调用的输入栏；顶部撤销后恢复', t => run(t))

async function run(t) {
  if (!existsSync(new URL('../../dsh-sandbox-gate/lib/client.js', import.meta.url))) return t.skip('联测需要同级 dsh-sandbox-gate 源码')
  const modules = new Map()
  globalThis.window = new EventTarget()
  window.__ModuleLoader__ = { load: def => modules.set(def.id, def) }
  await import('../lib/client.js')
  await import('../../dsh-sandbox-gate/lib/client.js')
  const publish = modules.get('dsh-top-pending').factory().__test.gatePublisher(window)
  const gate = modules.get('dsh-sandbox-gate').factory(() => ({}))
  const selectors = new Set()
  let dispose
  gate.apply({ effect() {}, slots: {
    inject(name, mount) { if (name === 'conversation.composer') dispose = mount() },
    register({ select }) { selectors.add(select); return () => selectors.delete(select) },
  } })
  const p = { sessionId: 's', key: 'a', callId: 'c', kind: 'approval', reason: 'Sandbox gate [x]', answerable: true }
  const route = (pendingInteraction = p, sessionId = 's') => {
    assert.equal(selectors.size, 1)
    return [...selectors][0]({ pendingInteraction, sessionId })
  }
  assert.equal(route(), p)
  publish('s', p)
  assert.equal(route(), null)
  const first = [...selectors][0]
  publish('s', p)
  assert.ok(selectors.has(first))
  assert.equal(route(p, 'other'), p)
  assert.equal(route({ ...p, key: 'b' }).key, 'b')
  assert.equal(route({ ...p, callId: 'd' }).callId, 'd')
  assert.equal(route({ ...p, reason: 'ordinary' }), null)
  publish('s', { ...p, answerable: false })
  assert.equal(route(), p)
  publish('s', p)
  publish()
  assert.equal(route(), p)
  dispose()
  publish('s', p)
  assert.equal(selectors.size, 0)
}
