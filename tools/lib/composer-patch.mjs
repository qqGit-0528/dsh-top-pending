/**
 * composer-free 补丁的纯逻辑：把官方 approval / user-questions 的
 * `conversation.composer` 槽 `select` 改成恒 null，让输入栏（fallback）常驻。
 *
 * 与文件 IO 分离，方便 `node:test` 直接覆盖（见 `tools/test/composer-patch.test.mjs`）。
 */
import fs from 'node:fs'
import path from 'node:path'

/** 补丁标记：用于幂等判断与还原。 */
export const MARK = '/* dsh-composer-free */'

/** 需要处理的官方客户端包及其实例类型。 */
export const TARGETS = [
  { pkg: 'dsh-client-ui-approval', flag: 'PendingApproval' },
  { pkg: 'dsh-client-ui-user-questions', flag: 'PendingQuestion' },
]

/**
 * 官方 `select` 表达式的两种既有排版，共用一条表达式级正则匹配：
 *
 * - 格式化多行（DSH ≤ 0.2.1，tab 缩进、行尾逗号）：
 *   `select: ({ pendingInteraction }) => pendingInteraction instanceof PendingApproval ? pendingInteraction : null,`
 * - 压缩单行（DSH ≥ 0.2.2，整个 bundle 被压成 5 行，无空格）：
 *   `select:({pendingInteraction})=>pendingInteraction instanceof PendingApproval?pendingInteraction:null,locale:NS`
 *
 * 因此不再锚定行首行尾（旧实现要求缩进开头 + 逗号结尾，0.2.2 起必然失配），
 * 只匹配到 `null` 为止；原有的尾逗号留在匹配段之外被保留。
 *
 * @param {string} flag 实例类型名（`PendingApproval` / `PendingQuestion`）
 * @returns {RegExp}
 */
function selectPattern(flag) {
  return new RegExp(
    'select:[ \\t]*\\(\\{[ \\t]*pendingInteraction[ \\t]*\\}\\)[ \\t]*=>[ \\t]*' +
      'pendingInteraction[ \\t]*instanceof[ \\t]+' +
      flag +
      '\\b[ \\t]*\\?[ \\t]*pendingInteraction[ \\t]*:[ \\t]*null',
    'g',
  )
}

/**
 * 把原始 `select` 表达式替换为 `() => null`（恒不接管 composer 槽）。
 *
 * @param {string} src 客户端 bundle 源码
 * @param {string} flag 实例类型名（`PendingApproval` / `PendingQuestion`）
 * @returns {string | null} 替换后的源码；未匹配到原始表达式时返回 `null`
 */
export function patchText(src, flag) {
  const re = selectPattern(flag)
  if (!re.test(src)) return null
  return src.replace(selectPattern(flag), () => `select: () => null ${MARK}`)
}

/**
 * 把补丁行还原为官方原始 `select` 表达式（统一还原成格式化多行写法，两种排版都能跑）。
 *
 * 兼容两种补丁排版：
 * - `select: () => null /* mark *\/,`（当前实现：mark 紧跟 null，原文逗号保留在 mark 之后）
 * - `select: () => null, /* mark *\/`（0.2.1 时代的旧实现：替换串自带逗号）
 *
 * @param {string} src 客户端 bundle 源码（含补丁）
 * @param {string} flag 实例类型名
 * @returns {string | null} 还原后的源码；找不到补丁段时返回 `null`
 */
export function revertText(src, flag) {
  const original =
    `select: ({ pendingInteraction }) => pendingInteraction instanceof ${flag} ? pendingInteraction : null`
  const legacy = new RegExp(
    'select:[ \\t]*\\(\\)[ \\t]*=>[ \\t]*null[ \\t]*,[ \\t]*' + escapeRe(MARK),
    'g',
  )
  const current = new RegExp('select:[ \\t]*\\(\\)[ \\t]*=>[ \\t]*null[ \\t]*' + escapeRe(MARK), 'g')
  if (src.match(legacy)) return src.replace(legacy, () => `${original},`)
  if (src.match(current)) return src.replace(current, () => original)
  return null
}

/**
 * 列出候选 dsh 安装目录：显式指定优先，其次 node24（wrapper 使用的运行时），
 * 最后 pi-node 私有运行时下的各版本。只返回真实存在的目录。
 *
 * @param {{ home?: string, root?: string }} [opts]
 * @returns {string[]} 去重后的安装目录（保持优先级顺序）
 */
export function listDshRoots({ home = process.env.HOME, root } = {}) {
  if (root) return [root]
  const { existsSync, readdirSync } = fs
  const roots = []
  const node24 = path.join(home, '.local/share/node24/lib/node_modules/@deepseek-ai/dsh')
  if (existsSync(node24)) roots.push(node24)
  const piBase = path.join(home, '.local/share/pi-node')
  if (existsSync(piBase)) {
    for (const d of readdirSync(piBase).sort()) {
      if (!d.startsWith('node-')) continue
      const p = path.join(piBase, d, 'lib/node_modules/@deepseek-ai/dsh')
      if (existsSync(p)) roots.push(p)
    }
  }
  return [...new Set(roots)]
}

/** 转义正则元字符。 */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}
