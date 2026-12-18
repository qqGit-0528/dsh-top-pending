import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MARK, TARGETS, patchText, revertText, listDshRoots } from '../lib/composer-patch.mjs'

/** DSH ≤ 0.2.1 官方 approval 包中的真实行（格式化多行、tab 缩进）。 */
const APPROVAL_LINE =
  '\t\t\t\tselect: ({ pendingInteraction }) => pendingInteraction instanceof PendingApproval ? pendingInteraction : null,'

/** DSH ≤ 0.2.1 官方 user-questions 包中的真实行。 */
const QUESTION_LINE =
  '\t\t\t\tselect: ({ pendingInteraction }) => pendingInteraction instanceof PendingQuestion ? pendingInteraction : null,'

/**
 * DSH ≥ 0.2.2 官方 approval 包压缩后的真实片段：整个 bundle 只有 5 行，
 * `select` 位于行中，前后都是 `,` 连接的属性。
 */
const MIN_APPROVAL =
  'name:`conversation.composer`,priority:1,select:({pendingInteraction})=>pendingInteraction instanceof PendingApproval?pendingInteraction:null,locale:NS,inject:()=>({resolveReason:()=>{}})'

/** DSH ≥ 0.2.2 官方 user-questions 包压缩后的真实片段。 */
const MIN_QUESTION =
  'select:({pendingInteraction})=>pendingInteraction instanceof PendingQuestion?pendingInteraction:null,locale:NS,store:questionDraftStore'

/** 用目标行的真实形状包一层上下文，模拟格式化 bundle（0.2.1）。 */
function wrap(line) {
  return ['\t\t\tctx.slots.inject("conversation.composer", () => ctx.slots.register({', line, '\t\t\t}, Panel));', ''].join(
    '\n',
  )
}

test('patchText 命中 0.2.1 格式化 approval 行并保留缩进与尾逗号', () => {
  const out = patchText(wrap(APPROVAL_LINE), 'PendingApproval')
  assert.ok(out)
  assert.match(out, /^\t{4}select: \(\) => null \/\* dsh-composer-free \*\/,$/m)
  assert.doesNotMatch(out, /instanceof PendingApproval/)
  assert.match(out, /ctx\.slots\.inject\("conversation\.composer"/)
})

test('patchText 命中 0.2.1 格式化 user-questions 行', () => {
  const out = patchText(wrap(QUESTION_LINE), 'PendingQuestion')
  assert.ok(out)
  assert.match(out, /\t{4}select: \(\) => null \/\* dsh-composer-free \*\/,$/m)
})

test('patchText 命中 0.2.2 压缩单行 approval 片段（回归：旧正则锚定行首行尾会失配）', () => {
  const out = patchText(MIN_APPROVAL, 'PendingApproval')
  assert.ok(out, '0.2.2 minified bundle 必须能匹配')
  assert.match(out, /^name:`conversation\.composer`,priority:1,select: \(\) => null \/\* dsh-composer-free \*\/,locale:NS,/)
  assert.doesNotMatch(out, /instanceof PendingApproval/)
  assert.doesNotMatch(out, /,,/, '替换后不能出现双逗号（非法对象字面量）')
})

test('patchText 命中 0.2.2 压缩单行 user-questions 片段', () => {
  const out = patchText(MIN_QUESTION, 'PendingQuestion')
  assert.ok(out)
  assert.match(out, /^select: \(\) => null \/\* dsh-composer-free \*\/,locale:NS,store:questionDraftStore$/)
  assert.doesNotMatch(out, /,,/)
})

test('patchText 不误伤其它实例判断（两种排版都不碰）', () => {
  const formatted =
    '\t\tselect: ({ pendingInteraction }) => pendingInteraction instanceof PendingPlan ? pendingInteraction : null,'
  assert.equal(patchText(wrap(formatted), 'PendingApproval'), null)
  assert.equal(
    patchText('select:({pendingInteraction})=>pendingInteraction instanceof PendingPlan?pendingInteraction:null,', 'PendingApproval'),
    null,
  )
})

test('patchText 对已补丁源码返回 null（幂等保护）', () => {
  const once = patchText(wrap(APPROVAL_LINE), 'PendingApproval')
  assert.equal(patchText(once, 'PendingApproval'), null)
  assert.equal(patchText(patchText(MIN_APPROVAL, 'PendingApproval'), 'PendingApproval'), null)
})

/** 还原后的规范形态：官方语义的格式化表达式插回原位置。 */
function expectReverted(src, flag) {
  return src.replace(
    new RegExp(`select:\\(\\{pendingInteraction\\}\\)=>pendingInteraction instanceof ${flag}\\?pendingInteraction:null`),
    `select: ({ pendingInteraction }) => pendingInteraction instanceof ${flag} ? pendingInteraction : null`,
  )
}

test('revertText 往返 0.2.1 格式化源码逐字还原', () => {
  const original = wrap(APPROVAL_LINE)
  const back = revertText(patchText(original, 'PendingApproval'), 'PendingApproval')
  assert.equal(back, original)
})

test('revertText 往返 0.2.2 压缩源码：还原为等价的格式化表达式（不保留 minify 排版）', () => {
  const back = revertText(patchText(MIN_APPROVAL, 'PendingApproval'), 'PendingApproval')
  assert.equal(back, expectReverted(MIN_APPROVAL, 'PendingApproval'))
  assert.doesNotMatch(back, /dsh-composer-free/)
  // 语义等价：还原后的源码仍能被补丁重新命中（否则说明表达式被改坏了）
  assert.ok(patchText(back, 'PendingApproval'))
  assert.equal(
    revertText(patchText(MIN_QUESTION, 'PendingQuestion'), 'PendingQuestion'),
    expectReverted(MIN_QUESTION, 'PendingQuestion'),
  )
})

test('revertText 兼容 0.2.1 时代旧补丁排版（null 后自带逗号）', () => {
  const legacy = wrap('\t\t\t\tselect: () => null, /* dsh-composer-free */')
  assert.equal(
    revertText(legacy, 'PendingApproval'),
    wrap(
      '\t\t\t\tselect: ({ pendingInteraction }) => pendingInteraction instanceof PendingApproval ? pendingInteraction : null,',
    ),
  )
})

test('revertText 在无补丁时返回 null', () => {
  assert.equal(revertText(wrap(APPROVAL_LINE), 'PendingApproval'), null)
  assert.equal(revertText(MIN_APPROVAL, 'PendingApproval'), null)
})

test('MARK 出现在补丁结果中且 TARGETS 与官方包一致', () => {
  assert.ok(patchText(wrap(QUESTION_LINE), 'PendingQuestion').includes(MARK))
  assert.ok(patchText(MIN_QUESTION, 'PendingQuestion').includes(MARK))
  assert.deepEqual(
    TARGETS.map((t) => t.pkg),
    ['dsh-client-ui-approval', 'dsh-client-ui-user-questions'],
  )
})

test('listDshRoots 显式 root 直通、去重且只返回存在目录', () => {
  assert.deepEqual(listDshRoots({ home: '/tmp/nonexistent-home', root: '/tmp/x' }), ['/tmp/x'])
  assert.deepEqual(listDshRoots({ home: '/tmp/nonexistent-home' }), [])
})

/**
 * 构造一份最小 dsh 安装 fixture。
 *
 * @param {'minified' | 'formatted'} style 目标 bundle 排版（0.2.2+ / 0.2.1）
 * @returns {{ root: string, files: Record<string, string>, originals: Record<string, string> }}
 */
function makeFixture(style = 'minified') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-patch-'))
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version: '0.2.2-test' }))
  const files = {}
  const originals = {}
  for (const t of TARGETS) {
    const dir = path.join(root, 'node_modules/@deepseek-ai', t.pkg, 'lib')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'client.js')
    const src =
      style === 'minified'
        ? `name:\`conversation.composer\`,priority:1,select:({pendingInteraction})=>pendingInteraction instanceof ${t.flag}?pendingInteraction:null,locale:NS\n`
        : wrap(
            `\t\t\t\tselect: ({ pendingInteraction }) => pendingInteraction instanceof ${t.flag} ? pendingInteraction : null,`,
          )
    fs.writeFileSync(file, src)
    files[t.pkg] = file
    originals[t.pkg] = src
  }
  return { root, files, originals }
}

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'patch-composer-free.mjs')

/** 运行 CLI，返回退出码与合并输出。 */
function runCli(...args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out: stdout }
  } catch (err) {
    return { code: err.status, out: `${err.stdout ?? ''}${err.stderr ?? ''}` }
  }
}

for (const style of ['minified', 'formatted']) {
  test(`CLI: apply → check → revert 全流程（${style} bundle）`, () => {
    const { root, files, originals } = makeFixture(style)

    const miss = runCli('check', '--root', root)
    assert.equal(miss.code, 1)
    assert.match(miss.out, /MISS/)

    const applied = runCli('apply', '--root', root)
    assert.equal(applied.code, 0, applied.out)
    for (const [pkg, file] of Object.entries(files)) {
      const patched = fs.readFileSync(file, 'utf8')
      assert.ok(patched.includes(MARK), `${pkg} 应已打补丁`)
      assert.doesNotMatch(patched, /,,/, `${pkg} 补丁后不能有双逗号`)
    }

    const ok = runCli('check', '--root', root)
    assert.equal(ok.code, 0, ok.out)

    const reverted = runCli('revert', '--root', root)
    assert.equal(reverted.code, 0, reverted.out)
    for (const [pkg, file] of Object.entries(files)) {
      const back = fs.readFileSync(file, 'utf8')
      const flag = TARGETS.find((t) => t.pkg === pkg).flag
      assert.ok(!back.includes(MARK), `${pkg} 应已还原`)
      assert.equal(back, expectReverted(originals[pkg], flag), `${pkg} 还原为官方等价表达式`)
    }
  })
}

test('CLI: 未知模式退出码 2', () => {
  const { root } = makeFixture()
  assert.equal(runCli('bogus', '--root', root).code, 2)
})
