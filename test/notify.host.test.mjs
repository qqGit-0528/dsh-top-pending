/**
 * dsh-top-pending 宿主侧纯函数测试（node:test）。
 *
 * 覆盖：配置收敛、PowerShell toast 脚本拼装（base64 传参 / AUMID / XML 转义）、
 * 题干解析、同源校验、WSL 路径换算、错误清理。
 * 不启动 PowerShell、不依赖宿主上下文。
 *
 * 运行：node --test test/notify.host.test.mjs
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { __test } from '../index.js'

const {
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
  cut,
} = __test

const b64 = (value) => Buffer.from(value, 'utf8').toString('base64')

test('正常启动静默，通知未开启时不探测，故障仍告警，诊断模式显示路径', () => {
  const output = []
  const logger = { log: s => output.push(['log',s]), warn: s => output.push(['warn',s]) }
  const ready = () => ({ available: true })
  __test.reportToastStartup(false, false, logger, assert.fail)
  __test.reportToastStartup(true, false, logger, ready)
  assert.deepEqual(output, [])
  __test.reportToastStartup(true, false, logger, () => ({ available: false, reason: 'offline' }))
  assert.deepEqual(output.pop(), ['warn','[dsh-top-pending] windows toast unavailable：offline'])
  __test.reportToastStartup(true, true, logger, ready)
  assert.match(output.pop()[1], /ready config=.+/)
})

test('sanitizeConfig：缺省值、布尔收敛、未知字段丢弃', () => {
  assert.deepEqual(sanitizeConfig(null), { mode: 'off', windows: false, events: { ...DEFAULT_EVENTS } })
  assert.deepEqual(sanitizeConfig({ windows: true }), { mode: 'windows', windows: true, events: { ...DEFAULT_EVENTS } })
  assert.deepEqual(sanitizeConfig({ windows: 'yes' }).windows, false, '非布尔 windows 不认')
  assert.deepEqual(
    sanitizeConfig({ windows: true, events: { approval: false, question: true, completion: true, extra: true } }),
    { mode: 'windows', windows: true, events: { approval: false, question: true, plan: true, completion: true } },
    'plan 缺省为 true；extra 被丢弃',
  )
  assert.deepEqual(
    sanitizeConfig({ mode: 'browser', windows: true }),
    { mode: 'browser', windows: false, events: { ...DEFAULT_EVENTS } },
    'mode 优先于旧 windows 字段',
  )
  assert.deepEqual(sanitizeConfig([]).events, { ...DEFAULT_EVENTS }, '数组输入按空对象处理')
  assert.deepEqual(sanitizeConfig({ events: 'x' }).events, { ...DEFAULT_EVENTS }, 'events 非对象时按默认')
})

test('buildToastScript：中文走 base64、AUMID 与 XML 转义都在', () => {
  const title = 'DSH · 需要授权'
  const body = '工具 "bash" & <危险>'
  const script = buildToastScript({ title, body })

  assert.match(script, new RegExp(`\\$AppId='${APP_ID}'`))
  assert.ok(script.includes(b64(title)), '标题应以 base64 嵌入（避免命令行转义）')
  assert.ok(script.includes(b64(body)), '正文应以 base64 嵌入')
  assert.doesNotMatch(script, /需要授权/, '脚本里不应出现原始中文标题')
  assert.match(script, /\[System\.Security\.SecurityElement\]::Escape/)
  assert.match(script, /CreateToastNotifier\(\$AppId\)\.Show\(\$toast\)/)
  assert.match(script, /ToastGeneric/)
  assert.match(script, /AppUserModelId/)
  assert.match(script, /IconUri/)
  assert.match(script, /icon\.png/, 'IconUri 必须指向 png（Windows 会忽略 .ico）')
  assert.match(script, /\$src=''/, '没有图标来源时 $src 为空，运行时不会复制/贴图')
  assert.ok(script.length < 20_000, '脚本本身应远低于 -EncodedCommand 的长度上限')
})

test('buildToastScript：图标来源会生成 appLogoOverride 与 UNC 复制', () => {
  const source = '\\\\wsl.localhost\\PiCodex\\home\\jay\\icon.png'
  const script = buildToastScript({ title: 't', body: 'b', iconSource: source })
  assert.ok(script.includes(source), 'UNC 源路径应原样进脚本（单引号 PS 字符串）')
  assert.match(script, /appLogoOverride/)
  assert.match(script, /hint-crop="circle"/)
  assert.match(script, /Copy-Item -LiteralPath \$src -Destination \$icon -Force/)
  assert.match(script, /file:\/\/\//, 'appLogoOverride 的 src 应是 file:/// 形式')
})

test('buildToastScript：点击跳转注册 dsh-focus 协议并生成 action', () => {
  const focus = '\\\\wsl.localhost\\PiCodex\\home\\jay\\focus.ps1'
  const launchUrl = 'http://127.0.0.1:3080/?token=secret'
  const script = buildToastScript({ title: 't', body: 'b', focusSource: focus, launchUrl })

  assert.ok(script.includes(b64(launchUrl)), '启动 URL 走 base64，不裸拼进脚本')
  assert.match(script, /HKCU:\\Software\\Classes\\dsh-focus/)
  assert.match(script, /URL Protocol/)
  assert.match(script, /focus\.ps1/)
  assert.match(script, /dsh-focus:\?title=/)
  assert.match(script, /activationType="protocol"/)
  assert.match(script, /回到 DSH/)
  assert.match(script, /EscapeDataString/)
  assert.match(script, /\$focusT=/, '会话标题以 base64 传入，用于选中当前标签页')
})

test('buildToastScript：focusTitle 进入 dsh-focus 参数（选中当前会话标签页）', () => {
  const focus = '\\\\wsl.localhost\\PiCodex\\home\\jay\\focus.ps1'
  const script = buildToastScript({
    title: 't',
    body: 'b',
    focusSource: focus,
    launchUrl: 'http://127.0.0.1:3080/',
    focusTitle: 'Windows 通知图标与跳转问题',
  })
  assert.ok(script.includes(b64('Windows 通知图标与跳转问题')))
  assert.match(script, /\$focusArg='dsh-focus:\?title='\+\[Uri\]::EscapeDataString\(\$focusT\)\+'&url='\+\[Uri\]::EscapeDataString\(\$urlT\)/)
})

test('buildToastScript：没有 focus/URL 时不注册协议、不挂 action', () => {
  const script = buildToastScript({ title: 't', body: 'b' })
  assert.match(script, /\$focusSrc=''/)
  assert.match(script, /\$focusArg=''/)
  assert.match(script, /<actions>/, 'actions 片段在脚本里存在，但由 $focusArg 运行时决定')
})

test('buildToastScript：XML 特殊字符不会破坏模板', () => {
  const script = buildToastScript({ title: '<&>"\'', body: '\'</toast><script>' })
  assert.doesNotMatch(script, /<text><\/toast>/, '正文不得原样拼进 XML')
  assert.ok(script.includes(b64('\'</toast><script>')), '正文仍以 base64 形式存在')
})

test('cleanPowerShellError：剥掉 CLIXML 进度噪音', () => {
  const raw = '#< CLIXML\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><Obj S="progress">正在准备模块</Obj></Objs>\n真正的错误'
  const cleaned = cleanPowerShellError(raw, 1)
  assert.equal(cleaned, '真正的错误')
  assert.equal(cleanPowerShellError('', 2), 'powershell 退出码 2')
  assert.ok(cleanPowerShellError('x'.repeat(1000), 1).length <= 400)
})

test('parseQuestionText：从 ask_user_question 的原始 arguments 取第一题', () => {
  const args = JSON.stringify({ questions: [{ id: 'q1', question: '先做哪一个？' }, { id: 'q2', question: '第二个' }] })
  assert.equal(parseQuestionText(args), '先做哪一个？')
  assert.equal(parseQuestionText('{"question":"单题形态"}'), '单题形态')
  assert.equal(parseQuestionText('not json'), '')
  assert.equal(parseQuestionText(null), '')
  assert.equal(parseQuestionText('{"questions":[]}'), '')
})

test('trustedRequest：只放行本机同源请求', () => {
  const ok = {
    headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080', 'sec-fetch-site': 'same-origin' },
  }
  assert.equal(trustedRequest(ok), true)
  assert.equal(trustedRequest({ headers: { host: 'localhost:3080' } }), true, '无 Origin 的本机请求放行')
  assert.equal(trustedRequest({ headers: { host: '127.0.0.1:3080', origin: 'http://evil.example' } }), false, '跨源')
  assert.equal(trustedRequest({ headers: { host: '127.0.0.1:3080', 'sec-fetch-site': 'cross-site' } }), false, 'Sec-Fetch-Site 跨站')
  assert.equal(trustedRequest({ headers: { host: '192.168.1.5:3080' } }), false, '非回环地址')
  assert.equal(trustedRequest({ headers: { host: '127.0.0.1:3080', origin: '不是 URL' } }), false, 'Origin 非法')
  assert.equal(trustedRequest(null), false)
})

test('windowsIconSource：WSL 下给出 UNC PNG 路径，非 WSL 返回空', () => {
  const saved = process.env.WSL_DISTRO_NAME
  try {
    process.env.WSL_DISTRO_NAME = 'PiCodex'
    const source = windowsIconSource()
    assert.match(source, /^\\\\wsl\.localhost\\PiCodex\\/, 'WSL 路径应映射到 wsl.localhost 的 UNC')
    assert.match(source, /icon\.png$/)
    delete process.env.WSL_DISTRO_NAME
    assert.equal(windowsIconSource(), '', '非 WSL 且非 win32 时没有可用图标')
  } finally {
    if (saved === undefined) delete process.env.WSL_DISTRO_NAME
    else process.env.WSL_DISTRO_NAME = saved
  }
})

test('cut：单行化与截断', () => {
  assert.equal(cut('a\n b\tc', 10), 'a b c')
  assert.equal(cut('1234567890', 5), '1234…')
  assert.equal(cut(null, 5), '')
})

test('foregroundMatches：可见 + 聚焦 + 会话匹配 + 未过期才跳过系统弹窗', () => {
  const now = 1_000_000
  const at = { visible: true, focused: true, sessionId: 's1', at: now }
  assert.equal(foregroundMatches(at, 's1', now), true)
  assert.equal(foregroundMatches(at, 's2', now), false, '别的会话仍要弹')
  assert.equal(foregroundMatches({ ...at, focused: false }, 's1', now), false, '失焦要弹')
  assert.equal(foregroundMatches({ ...at, visible: false }, 's1', now), false, '不可见要弹')
  assert.equal(foregroundMatches({ ...at, at: now - 31_000 }, 's1', now), false, '上报过期要弹')
  assert.equal(foregroundMatches(null, 's1', now), false)
})
