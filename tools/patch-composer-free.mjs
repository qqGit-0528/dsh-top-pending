#!/usr/bin/env node
/**
 * patch-composer-free —— 让官方审批/提问面板退出 "conversation.composer" 槽竞争，
 * 使输入栏（composer fallback）在 pending 时保持渲染（聊天栏不阻塞）。
 *
 * 原理：conversation.composer 是 chain 槽位——按 priority 升序跑 select，
 * 第一个非 null 者胜出；全部 null 才渲染 fallback（官方输入栏）。
 * 官方 approval/user-questions 用 select 抢下该槽（"接管 composer"）。
 * 本补丁把它们的 select 改为恒 null（面板不再占位）；应答逻辑
 * （ctx.remote.$on("approval/request") 等）不受影响，由顶部面板插件接管展示。
 *
 * 用法：node patch-composer-free.mjs [apply|revert|check]
 *   apply  = 打补丁（幂等）  revert = 还原  check = 只看状态
 *   --root <dir> 只处理指定 dsh 安装目录（默认自动发现全部安装）
 * DSH 升级/重装后用官方 node_modules 覆盖时会丢失补丁；`start-web.sh` 每次
 * 启动前自动 apply，因此重启 web 即自动恢复。
 *
 * 目标发现顺序：
 *   1. --root / DSH_INSTALL
 *   2. ~/.local/share/node24/...（wrapper ~/.local/bin/dsh 使用的运行时）
 *   3. ~/.local/share/pi-node/ 下各 node-<ver>（pi 自带的私有运行时）
 */
import fs from 'node:fs'
import path from 'node:path'
import { MARK, TARGETS, listDshRoots, patchText, revertText } from './lib/composer-patch.mjs'

const args = process.argv.slice(2)
const mode = args.find((a) => !a.startsWith('--')) ?? 'check'
const rootArg = (() => {
  const i = args.indexOf('--root')
  if (i !== -1 && args[i + 1]) return args[i + 1]
  const eq = args.find((a) => a.startsWith('--root='))
  return eq ? eq.slice('--root='.length) : process.env.DSH_INSTALL
})()

if (!['apply', 'revert', 'check'].includes(mode)) {
  console.error(`未知模式：${mode}（可用 apply|revert|check）`)
  process.exit(2)
}

let problems = 0
const roots = listDshRoots({ root: rootArg })
if (roots.length === 0) {
  console.error('未找到任何 dsh 安装目录（可用 --root 指定）')
  process.exit(1)
}

for (const root of roots) {
  const version = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
    } catch {
      return '?'
    }
  })()
  console.log(`\n▶ ${root} (v${version})`)

  for (const t of TARGETS) {
    const file = path.join(root, 'node_modules/@deepseek-ai', t.pkg, 'lib/client.js')
    if (!fs.existsSync(file)) {
      console.log(`  [skip] ${t.pkg}: 无 lib/client.js`)
      continue
    }
    const src = fs.readFileSync(file, 'utf8')
    const patched = src.includes(MARK)

    if (mode === 'check') {
      console.log(`  [${patched ? 'ok' : 'MISS'}] ${t.pkg}: ${patched ? '已打补丁' : '未打补丁'}`)
      if (!patched) problems++
      continue
    }

    if (mode === 'apply') {
      if (patched) {
        console.log(`  [ok]   ${t.pkg}: 已是补丁态`)
        continue
      }
      const next = patchText(src, t.flag)
      if (next === null) {
        console.log(`  [warn] ${t.pkg}: 未匹配原始 select（版本变化？）`)
        problems++
        continue
      }
      fs.writeFileSync(file, next)
      console.log(`  [fixed] ${t.pkg}: select → null（输入栏释放）`)
      continue
    }

    if (mode === 'revert') {
      if (!patched) {
        console.log(`  [ok]   ${t.pkg}: 已是原态`)
        continue
      }
      const next = revertText(src, t.flag)
      if (next === null) {
        console.log(`  [warn] ${t.pkg}: 无法还原（找不到补丁行）`)
        problems++
        continue
      }
      fs.writeFileSync(file, next)
      console.log(`  [revert] ${t.pkg}: 已还原`)
    }
  }
}

if (problems !== 0) {
  console.log(`\n${problems} 项未达标 ⚠`)
  process.exit(1)
}
if (mode === 'check') console.log('\n全部已打补丁 ✅')
process.exit(0)
