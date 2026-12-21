/**
 * dsh-top-pending node half —— 顶部待处理面板的宿主侧。
 *
 * 两部分：
 * 1. 可视化选项（原 dsh-visual-option 能力）：注册阻塞式 `let_user_choose` 工具、
 *    待答请求 hub、预览服务与 /api/dsh-top-pending/choice/* 路由；浏览器端的弹窗用
 *    手写 DOM 渲染，见 lib/client.js。
 * 2. 可选的 Windows 原生通知（toast）。
 *
 * 为什么通知由宿主发：浏览器的 Notification 只在页面开着时有效，而且每个标签页都会各弹一次；
 * 宿主在 `session/event` 上监听审批 / 提问（含计划确认）/ 每轮完成，只触发一次，页面关掉也能弹。
 *
 * 链路：DSH session/event → 本文件挑事件 → PowerShell 5.1 的 WinRT toast。
 * AUMID（DSH.TopPending）在首次发送时就地注册到 HKCU，让通知署名是「DSH」而不是「Windows PowerShell」。
 * 图标：`assets/icon.ico` 由宿主复制到 `%LOCALAPPDATA%\dsh-top-pending\icon.ico`（Windows 可读路径），
 * 再登记为 AUMID 的 IconUri —— WSL 里的 `/home/...` Windows 读不到，所以必须复制而不是直接引用。
 *
 * 配置：`~/.dsh/top-pending-notify.json`，由客户端设置面板经 `/api/dsh-top-pending/notify-config`
 * 写入；宿主持久化后即使页面关掉也能按最后一次设置发通知。
 *
 * 兼容性：非 Windows 宿主（纯 Linux / 无 WSL interop）不会报错，只是 `available: false`，
 * 客户端设置面板会显示不可用原因。
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { registerChoice } from './lib/choice/host.mjs'

export const name = 'top-pending-notify'
/** 顶层注入取并集：可视化选项需要 agents / connection / tools，通知侧用可选 ctx.get('connection')。 */
export const inject = ['agents', 'connection', 'tools']

// package root: 本文件就在包根（不像多数插件在 lib/ 下），所以不能再往上一层，
// 否则 assets/icon.png 会解析到 plugins/assets/icon.png —— 图标会静默丢失。
const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const DSH_HOME = process.env.DSH_HOME ?? join(homedir(), '.dsh')
const CONFIG_PATH = join(DSH_HOME, 'top-pending-notify.json')
const ICON_PATH = join(PACKAGE_ROOT, 'assets', 'icon.png')
const APP_ID = 'DSH.TopPending'
const API = '/api/dsh-top-pending'
const POWERSHELL_WSL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'
const TOAST_TIMEOUT_MS = 15_000
const DEDUPE_TTL_MS = 20_000
const MIN_GAP_MS = 600
const MAX_BODY_BYTES = 8 * 1024
const NOTIFY_FILE = 'top-pending-notify.json'

const EVENT_KEYS = ['approval', 'question', 'plan', 'completion']
const NOTIFY_MODES = ['off', 'browser', 'windows']
const DEFAULT_EVENTS = Object.freeze({ approval: true, question: true, plan: true, completion: false })

/** 单行截断（toast 正文空间有限）。 */
function cut(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

/** 把任意输入收敛成合法配置：未知字段丢弃，缺省按 DEFAULT_EVENTS。 */
function sanitizeConfig(value) {
  const source = value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
  const eventsSource = source.events !== null && typeof source.events === 'object' && !Array.isArray(source.events)
    ? source.events
    : {}
  const events = {}
  for (const key of EVENT_KEYS) {
    events[key] = typeof eventsSource[key] === 'boolean' ? eventsSource[key] : DEFAULT_EVENTS[key]
  }
  const mode = NOTIFY_MODES.includes(source.mode)
    ? source.mode
    : (source.windows === true ? 'windows' : 'off')
  return { mode, windows: mode === 'windows', events }
}

/**
 * 前台判定：页面可见且聚焦、会话匹配、上报还在 TTL 内。
 * 命中时说明用户正看着这个会话，宿主不再发系统弹窗（页面自己会显示面板 / 提示音）。
 */
export function foregroundMatches(presence, sessionId, now = Date.now(), ttlMs = 30_000) {
  if (typeof sessionId !== 'string' || sessionId === '') return false
  const entries = presence instanceof Map
    ? [...presence.values()]
    : (presence !== null && presence !== undefined ? [presence] : [])
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.at !== 'number') continue
    if (now - entry.at > ttlMs) continue
    if (entry.visible !== true || entry.focused !== true) continue
    if (entry.sessionId === sessionId) return true
  }
  return false
}

function readConfig() {
  try {
    if (existsSync(CONFIG_PATH)) return sanitizeConfig(JSON.parse(readFileSync(CONFIG_PATH, 'utf8')))
  } catch { /* 配置损坏时按默认值继续，不阻塞插件 */ }
  return sanitizeConfig(null)
}

function writeConfig(config) {
  try {
    mkdirSync(DSH_HOME, { recursive: true })
    writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n')
  } catch { /* 只读 DSH_HOME 时静默失败：内存里的配置仍然生效直到重启 */ }
}

/** Windows 里的 PowerShell 位置（WSL 用 /mnt/c，原生 Windows 用 PATH）。 */
function powershellCommand() {
  if (process.platform === 'win32') return 'powershell.exe'
  if (existsSync(POWERSHELL_WSL)) return POWERSHELL_WSL
  return ''
}

function reportToastStartup(enabled, verbose, logger = console, probe = toastAvailability) {
  if (!enabled && !verbose) return
  const availability = probe()
  const suffix = verbose ? ' config=' + CONFIG_PATH : ''
  if (!availability.available) {
    logger.warn('[dsh-top-pending] windows toast unavailable：' + availability.reason + suffix)
  } else if (verbose) {
    logger.log('[dsh-top-pending] windows toast ready' + suffix)
  }
}

function toastAvailability() {
  const command = powershellCommand()
  if (command === '') {
    return { available: false, command: '', reason: '找不到 powershell.exe：需要 WSL 的 /mnt/c 挂载与 Windows interop' }
  }
  return { available: true, command, reason: '' }
}

/**
 * 包内静态资源的 Windows 可读来源。
 * WSL 里 /home 对 Windows 不可见，但 PowerShell 可以经 UNC 读
 * `\\wsl.localhost\<distro>\...`；原生 Windows 直接用本机路径。
 * 返回空串表示资源缺失（toast 退回默认样式 / 不注册点击处理器）。
 */
function windowsAssetSource(name) {
  try {
    const local = join(PACKAGE_ROOT, 'assets', name)
    if (!existsSync(local)) return ''
    if (process.platform === 'win32') return local
    const distro = process.env.WSL_DISTRO_NAME
    if (distro === undefined || distro === '') return ''
    return '\\\\wsl.localhost\\' + distro + local.replace(/\//g, '\\')
  } catch { return '' }
}

function windowsIconSource() {
  return windowsAssetSource('icon.png')
}

function windowsFocusSource() {
  return windowsAssetSource('focus.ps1')
}

function windowsFocusVbsSource() {
  return windowsAssetSource('focus.vbs')
}

/**
 * PowerShell 5.1 的 toast 脚本。
 * 标题/正文走 base64（UTF-8）传参，避免中文与引号在命令行/脚本里被二次转义。
 * 所有字面量都用单引号串拼起来，脚本里没有 here-string，-EncodedCommand 长度也远低于上限。
 */
function buildToastScript({ title, body, iconSource = '', focusSource = '', focusVbsSource = '', launchUrl = '', focusTitle = '' }) {
  const title64 = Buffer.from(String(title ?? ''), 'utf8').toString('base64')
  const body64 = Buffer.from(String(body ?? ''), 'utf8').toString('base64')
  const url64 = Buffer.from(String(launchUrl ?? ''), 'utf8').toString('base64')
  const focusTitle64 = Buffer.from(String(focusTitle ?? ''), 'utf8').toString('base64')
  const source = iconSource === '' ? "''" : `'${iconSource}'`
  const focusAsset = focusSource === '' ? "''" : `'${focusSource}'`
  const focusVbsAsset = focusVbsSource === '' ? "''" : `'${focusVbsSource}'`
  return [
    "$ErrorActionPreference='Stop'",
    "$ProgressPreference='SilentlyContinue'",
    '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] | Out-Null',
    '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime] | Out-Null',
    `$AppId='${APP_ID}'`,
    `$src=${source}`,
    `$focusSrc=${focusAsset}`,
    `$focusVbsSrc=${focusVbsAsset}`,
    "$dir=Join-Path $env:LOCALAPPDATA 'dsh-top-pending'",
    'New-Item -ItemType Directory -Path $dir -Force | Out-Null',
    "$icon=Join-Path $dir 'icon.png'",
    "$focus=Join-Path $dir 'focus.ps1'",
    "$focusVbs=Join-Path $dir 'focus.vbs'",
    // 图标/点击处理器从 WSL 的 UNC 路径复制到 %LOCALAPPDATA%（toast 只认 Windows 可读路径）；
    // 大小一致就跳过复制，避免每次发通知都写文件。
    "if ($src -ne '' -and (Test-Path -LiteralPath $src)) { if (-not (Test-Path -LiteralPath $icon) -or (Get-Item -LiteralPath $icon).Length -ne (Get-Item -LiteralPath $src).Length) { Copy-Item -LiteralPath $src -Destination $icon -Force } }",
    "if ($focusSrc -ne '' -and (Test-Path -LiteralPath $focusSrc)) { if (-not (Test-Path -LiteralPath $focus) -or (Get-Item -LiteralPath $focus).Length -ne (Get-Item -LiteralPath $focusSrc).Length) { Copy-Item -LiteralPath $focusSrc -Destination $focus -Force } }",
    "if ($focusVbsSrc -ne '' -and (Test-Path -LiteralPath $focusVbsSrc)) { if (-not (Test-Path -LiteralPath $focusVbs) -or (Get-Item -LiteralPath $focusVbs).Length -ne (Get-Item -LiteralPath $focusVbsSrc).Length) { Copy-Item -LiteralPath $focusVbsSrc -Destination $focusVbs -Force } }",
    '$key="HKCU:\\Software\\Classes\\AppUserModelId\\$AppId"',
    'New-Item -Path $key -Force | Out-Null',
    "New-ItemProperty -Path $key -Name 'DisplayName' -Value 'DSH' -PropertyType String -Force | Out-Null",
    // 注册 dsh-focus: 协议：点击 toast 的「回到 DSH」由它把浏览器窗口置前，失败再开新页。
    // 优先用 wscript + focus.vbs 启动（没有控制台黑框）；缺 vbs 时退回直接 powershell。
    "$proto='HKCU:\\Software\\Classes\\dsh-focus'",
    "$cmdKey=$proto + '\\shell\\open\\command'",
    'if (Test-Path -LiteralPath $focus) {',
    '  New-Item -Path $proto -Force | Out-Null',
    "  New-ItemProperty -Path $proto -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null",
    '  New-Item -Path $cmdKey -Force | Out-Null',
    '  if (Test-Path -LiteralPath $focusVbs) {',
    "    $wscript=Join-Path $env:SystemRoot 'System32\\wscript.exe'",
    "    $cmdLine='\"' + $wscript + '\" //B //Nologo \"' + $focusVbs + '\" \"' + $focus + '\" \"%1\"'",
    '  } else {',
    "    $psExe=Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'",
    "    $cmdLine='\"' + $psExe + '\" -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File \"' + $focus + '\" \"%1\"'",
    '  }',
    '  Set-Item -Path $cmdKey -Value $cmdLine',
    '}',
    "$srcUri=''",
    "if (Test-Path -LiteralPath $icon) { $srcUri='file:///'+($icon -replace '\\\\','/'); New-ItemProperty -Path $key -Name 'IconUri' -Value $icon -PropertyType String -Force | Out-Null }",
    "$img=''",
    // Win11 的 toast 不一定显示 AUMID 图标，直接把 PNG 放进通知内容（圆形裁切）更稳。
    "if ($srcUri -ne '') { $img='<image placement=\"appLogoOverride\" hint-crop=\"circle\" src=\"'+$srcUri+'\" />' }",
    `$urlT=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${url64}'))`,
    `$focusT=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${focusTitle64}'))`,
    "$focusArg=''",
    "if ($urlT -ne '' -and (Test-Path -LiteralPath $focus)) { $focusArg='dsh-focus:?title='+[Uri]::EscapeDataString($focusT)+'&url='+[Uri]::EscapeDataString($urlT) }",
    "$launchAttr=''",
    "$actions=''",
    "if ($focusArg -ne '') { $escaped=[System.Security.SecurityElement]::Escape($focusArg); $launchAttr=' launch=\"'+$escaped+'\" activationType=\"protocol\"'; $actions='<actions><action content=\"回到 DSH\" activationType=\"protocol\" arguments=\"'+$escaped+'\" /></actions>' }",
    `$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${title64}'))`,
    `$b=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${body64}'))`,
    '$xt=\'<toast duration="short"\'+$launchAttr+\'><visual><binding template="ToastGeneric">\'+$img+\'<text>\'+[System.Security.SecurityElement]::Escape($t)+\'</text><text>\'+[System.Security.SecurityElement]::Escape($b)+\'</text></binding></visual>\'+$actions+\'</toast>\'',
    '$xml=New-Object Windows.Data.Xml.Dom.XmlDocument',
    '$xml.LoadXml($xt)',
    '$toast=New-Object Windows.UI.Notifications.ToastNotification $xml',
    '[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($AppId).Show($toast)',
    "Write-Output 'TOAST_OK'",
  ].join('\r\n')
}
/** PowerShell 的 CLIXML 进度噪音对用户没有意义，只留最后一段可读错误。 */
function cleanPowerShellError(raw, code) {
  const text = String(raw ?? '')
    .replace(/#<\s*CLIXML\b[^\n]*\n?/g, ' ')
    .replace(/<Objs[\s\S]*?<\/Objs>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text === '' ? `powershell 退出码 ${code}` : cut(text, 400)
}

/** 发一条 Windows toast；永不 reject，失败以 { ok:false, error } 返回。 */
function sendToast({ title, body, launchUrl = '', focusTitle = '' }) {
  return new Promise((resolve) => {
    const availability = toastAvailability()
    if (!availability.available) return resolve({ ok: false, error: availability.reason })
    const encoded = Buffer.from(
      buildToastScript({
        title,
        body,
        iconSource: windowsIconSource(),
        focusSource: windowsFocusSource(),
        focusVbsSource: windowsFocusVbsSource(),
        launchUrl,
        focusTitle,
      }),
      'utf16le',
    ).toString('base64')
    let settled = false
    const done = (result) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    let child
    try {
      child = spawn(
        availability.command,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { stdio: ['ignore', 'pipe', 'pipe'], timeout: TOAST_TIMEOUT_MS, windowsHide: true },
      )
    } catch (error) {
      return done({ ok: false, error: String(error?.message ?? error) })
    }
    let stderr = ''
    child.stderr.on('data', (chunk) => { if (stderr.length < 4_000) stderr += chunk.toString() })
    child.on('error', (error) => done({ ok: false, error: String(error?.message ?? error) }))
    child.on('close', (code) => done(code === 0 ? { ok: true } : { ok: false, error: cleanPowerShellError(stderr, code) }))
  })
}

/** 从 ask_user_question 的原始 arguments（JSON 字符串）里取第一题题干。 */
function parseQuestionText(argumentsRaw) {
  try {
    const parsed = JSON.parse(String(argumentsRaw ?? ''))
    const list = Array.isArray(parsed?.questions) ? parsed.questions : []
    const first = list[0]
    const text = typeof first?.question === 'string' ? first.question
      : (typeof parsed?.question === 'string' ? parsed.question : '')
    return cut(text, 160)
  } catch { return '' }
}

/** 请求是否来自本机同源页面（Toast 接口只服务本机浏览器，跨站一律拒绝）。 */
function trustedRequest(req) {
  try {
    const host = String(req?.headers?.host ?? '').toLowerCase()
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false
    const origin = req?.headers?.origin
    if (typeof origin === 'string' && origin !== '') {
      try {
        if (new URL(origin).host.toLowerCase() !== host) return false
      } catch { return false }
    }
    const site = req?.headers?.['sec-fetch-site']
    if (site === 'cross-site' || site === 'same-site') return false
    return true
  } catch { return false }
}

function sendJson(res, status, payload) {
  try {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  } catch { /* 连接已断开 */ }
}

/** 读 JSON 请求体（8KB 上限；非法 JSON 返回 { error }）。 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        resolve({ error: 'body too large' })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve({ value: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') })
      } catch {
        resolve({ error: 'invalid json' })
      }
    })
    req.on('error', () => resolve({ error: 'read failed' }))
  })
}

export function apply(ctx, choiceConfig) {
  // 可视化选项（let_user_choose）先挂上：工具、提示词、hub 与 /api 路由都在这里注册
  registerChoice(ctx, choiceConfig ?? {})

  let config = readConfig()
  const presence = new Map() // windowId -> { visible, focused, sessionId, at }
  const debugLog = []
  const pushDebug = (entry) => {
    debugLog.push({ at: Date.now(), ...entry })
    if (debugLog.length > 60) debugLog.shift()
  }
  let lastSentAt = 0
  const recent = new Map()
  const subagentSessions = new Set()

  const sessionTitleOf = (session) => {
    try {
      const service = typeof ctx.get === 'function' ? ctx.get('sessionTitle') : undefined
      if (service !== undefined && service !== null && typeof service.get === 'function' && session) {
        const snapshot = service.get(session)
        const title = typeof snapshot === 'string' ? snapshot : (snapshot?.title ?? snapshot?.text)
        if (typeof title === 'string' && title.trim() !== '') return cut(title.trim(), 32)
      }
    } catch { /* 老宿主没有 sessionTitle 时走兜底字段 */ }
    try {
      const candidates = [
        session?.title,
        session?.name,
        session?.summary?.displayTitle,
        session?.summary?.title,
        session?.meta?.title,
      ]
      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim() !== '') return cut(candidate.trim(), 32)
      }
    } catch { /* 会话对象是只读代理时忽略 */ }
    return ''
  }

  /** 跨标签/跨事件的去重：同一 key 20s 内只发一次，全局最小间隔 600ms。 */
  const claimToast = (key) => {
    const now = Date.now()
    for (const [item, at] of recent) if (now - at > DEDUPE_TTL_MS) recent.delete(item)
    if (recent.has(key)) return false
    if (now - lastSentAt < MIN_GAP_MS) return false
    recent.set(key, now)
    lastSentAt = now
    return true
  }

  // 点击「回到 DSH」用的 URL：优先带登录令牌（连接服务能铸造 cookie），
  // 这样即使默认浏览器换了/没有 cookie 也能直接进；取不到就退回裸 origin。
  const currentLaunchUrl = () => {
    try {
      const connection = typeof ctx.get === 'function' ? ctx.get('connection') : undefined
      const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined
      // 0.2.x 的 webServer 只暴露 getOrigin()；老版本才有 origin 属性
      const origin = webServer !== undefined && webServer !== null
        ? (typeof webServer.getOrigin === 'function'
          ? webServer.getOrigin()
          : (typeof webServer.origin === 'string' ? webServer.origin : ''))
        : ''
      if (typeof origin !== 'string' || origin === '') return ''
      if (connection !== undefined && connection !== null && typeof connection.authenticatedUrl === 'function') {
        return connection.authenticatedUrl(origin)
      }
      return origin
    } catch { return '' }
  }

  const notify = (key, title, body, focusTitle = '', sessionId = '') => {
    if (!config.windows) { pushDebug({ notify: key, skip: 'windows-off' }); return }
    if (foregroundMatches(presence, sessionId)) { pushDebug({ notify: key, skip: 'foreground', sessionId }); return }
    if (!claimToast(key)) { pushDebug({ notify: key, skip: 'dedupe' }); return }
    const launchUrl = currentLaunchUrl()
    pushDebug({ notify: key, sent: true, launchUrl: launchUrl !== '' })
    void sendToast({ title, body, launchUrl, focusTitle }).then((result) => {
      if (!result.ok) console.warn('[dsh-top-pending] windows toast 失败：' + result.error)
    })
  }

  const rememberSubagent = (info) => {
    try {
      const id = info?.id === undefined ? '' : String(info.id)
      if (id === '' || subagentSessions.has(id)) return
      if (subagentSessions.size >= 500) {
        const keep = Array.from(subagentSessions).slice(-250)
        subagentSessions.clear()
        for (const item of keep) subagentSessions.add(item)
      }
      subagentSessions.add(id)
    } catch { /* 结构不符时忽略 */ }
  }

  const onSessionEvent = (session, event) => {
    try {
      const eventType = String(event?.type ?? '')
      const eventData = event?.data
      if (eventType === 'tool/call' || eventType === 'approval/asked' || eventType === 'turn/end') {
        pushDebug({
          event: eventType,
          tool: eventData && typeof eventData.name === 'string' ? eventData.name : undefined,
          sessionId: session?.id === undefined ? '' : String(session.id),
        })
      }
      if (!config.windows) return
      const type = eventType
      const data = eventData
      if (data === null || typeof data !== 'object') return
      const sessionId = session?.id === undefined ? '' : String(session.id)
      if (sessionId === '' || subagentSessions.has(sessionId)) return
      const title = sessionTitleOf(session)
      const prefix = title === '' ? '' : title + ' · '

      if (type === 'approval/asked' && config.events.approval) {
        const toolName = String(data.toolName ?? '工具')
        const reason = typeof data.reason === 'string' ? data.reason : ''
        notify(
          'approval:' + sessionId + ':' + String(data.id ?? ''),
          'DSH · 需要授权',
          cut(prefix + toolName + (reason === '' ? '' : '：' + reason), 180),
          title,
          sessionId,
        )
        return
      }
      if (type === 'tool/call') {
        const toolName = String(data.name ?? '')
        if ((toolName === 'ask_user_question' || toolName === 'let_user_choose') && config.events.question) {
          const isChoice = toolName === 'let_user_choose'
          const question = parseQuestionText(data.arguments)
          notify(
            'question:' + sessionId + ':' + String(data.callId ?? ''),
            isChoice ? 'DSH · 需要选择' : 'DSH · 需要回答',
            cut(prefix + (question === '' ? (isChoice ? '有一个选择需要你拍板' : '有一个问题需要你回答') : question), 180),
            title,
            sessionId,
          )
          return
        }
        if (toolName === 'exit_plan_mode' && config.events.plan) {
          notify(
            'plan:' + sessionId + ':' + String(data.callId ?? ''),
            'DSH · 计划确认',
            cut(prefix + '计划待确认', 180),
            title,
            sessionId,
          )
        }
        return
      }
      if (type === 'turn/end' && config.events.completion) {
        if (data.reason?.kind !== 'completed') return
        notify('done:' + sessionId + ':' + String(data.turn ?? ''), 'DSH · 对话完成', cut(title === '' ? '本轮已完成' : title, 180), title, sessionId)
      }
    } catch { /* 单个事件解析失败不影响其它事件 */ }
  }

  try {
    ctx.on('subagent/start', rememberSubagent)
    ctx.on('subagent/end', rememberSubagent)
    ctx.on('session/event', onSessionEvent)
  } catch (error) {
    console.warn('[dsh-top-pending] 订阅会话事件失败：' + String(error?.message ?? error))
  }

  const handleConfig = async (req, res) => {
    if (!trustedRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, config, availability: toastAvailability(), path: NOTIFY_FILE })
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readJsonBody(req)
    if (body.error !== undefined) return sendJson(res, 400, { ok: false, error: body.error })
    config = sanitizeConfig(body.value)
    writeConfig(config)
    return sendJson(res, 200, { ok: true, config, availability: toastAvailability(), path: NOTIFY_FILE })
  }

  const handleTest = async (req, res) => {
    if (!trustedRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readJsonBody(req)
    const payload = body.error === undefined ? body.value : {}
    pushDebug({ route: 'notify-test', title: payload?.title })
    const result = await sendToast({
      title: typeof payload?.title === 'string' ? payload.title : 'DSH · 通知测试',
      body: typeof payload?.body === 'string' ? payload.body : 'Windows 弹窗已接通（top-pending）',
      launchUrl: currentLaunchUrl(),
      focusTitle: typeof payload?.focusTitle === 'string' ? payload.focusTitle : '',
    })
    return sendJson(res, 200, { ok: result.ok, error: result.error ?? '' })
  }

  const handlePresence = async (req, res) => {
    if (!trustedRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readJsonBody(req)
    if (body.error !== undefined) return sendJson(res, 400, { ok: false, error: body.error })
    const value = body.value !== null && typeof body.value === 'object' ? body.value : {}
    const windowId = typeof value.windowId === 'string' && value.windowId !== ''
      ? value.windowId.slice(0, 80)
      : 'default'
    const now = Date.now()
    for (const [id, entry] of presence) {
      if (now - entry.at > 60_000) presence.delete(id)
    }
    presence.set(windowId, {
      visible: value.visible === true,
      focused: value.focused === true,
      sessionId: typeof value.sessionId === 'string' ? value.sessionId : '',
      at: now,
    })
    return sendJson(res, 200, { ok: true })
  }

  /** 只读调试：看当前配置、各窗口 presence、最近的通知决策。 */
  const handleDebug = async (req, res) => {
    if (!trustedRequest(req)) return sendJson(res, 403, { ok: false, error: 'forbidden' })
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    return sendJson(res, 200, {
      ok: true,
      now: Date.now(),
      config,
      presence: [...presence.entries()].map(([windowId, entry]) => ({ windowId, ...entry })),
      recent: debugLog.slice(-40),
    })
  }

  ctx.inject(['webServer'], (inner) => {
    inner.effect(() => inner.webServer.register({
      kind: 'exact',
      path: API + '/notify-config',
      handler: (req, res) => handleConfig(req, res),
    }), 'top-pending notify config route')
    inner.effect(() => inner.webServer.register({
      kind: 'exact',
      path: API + '/notify-test',
      handler: (req, res) => handleTest(req, res),
    }), 'top-pending notify test route')
    inner.effect(() => inner.webServer.register({
      kind: 'exact',
      path: API + '/presence',
      handler: (req, res) => handlePresence(req, res),
    }), 'top-pending presence route')
    inner.effect(() => inner.webServer.register({
      kind: 'exact',
      path: API + '/debug',
      handler: (req, res) => handleDebug(req, res),
    }), 'top-pending debug route')
    reportToastStartup(config.windows, process.env.DSH_PLUGIN_STARTUP_LOG === '1')
  })
}

/** 测试用导出（纯函数，不依赖宿主上下文）。 */
export const __test = {
  reportToastStartup,
  APP_ID,
  DEFAULT_EVENTS,
  sanitizeConfig,
  buildToastScript,
  cleanPowerShellError,
  parseQuestionText,
  trustedRequest,
  foregroundMatches,
  windowsIconSource,
  windowsFocusSource,
  windowsFocusVbsSource,
  cut,
}
