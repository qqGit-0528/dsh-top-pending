# dsh-top-pending

DSH Web 的**顶部待处理面板**：审批和计划确认窗口在对话导航栏下方水平居中，高度随聊天输入框的位置调整，长内容在窗口内滚动。点窗口标题收成对话区顶部一行，点「−」最小化为可拖动浮条；两种收起方式都不会答复请求。提问窗口也支持这两种收起方式。

同时内置**独立式交互**（原 `dsh-visual-option` 能力）：模型用 `let_user_choose` 让用户「看着选」——
选项可以带网页、本地文件、内联 HTML / PHP 预览，支持多题分步、备注、提示与测验。

## 设置 → 待处理面板

- **顶部待处理面板**：新请求默认自动展开。关掉后仍显示待处理条，点击或聚焦后按回车展开。偏好保存在本浏览器，下次请求生效。
- **通知与铃声**：与顶部铃铛同步，切换即生效。选 Windows 弹窗后可直接测试通知。
- **独立式交互**：预览宽度和对话图标自动保存在本浏览器。下方可测试单选、多选、确认、填空、测验和多题联测；测试会在当前会话发起真实请求。
- **高级设置**：默认折叠。等待上限默认 10 分钟，单个内联预览默认 64 KiB，PHP 路径留空时仅展示源码。点击「保存高级设置」才会写入宿主，原有毫秒、字节配置无需迁移。

## 与 dsh-sandbox-gate 联动（可选）

`dsh-top-pending` 负责展示和答复，`dsh-sandbox-gate` 负责审批策略。两者可以独立使用。搭配使用时，顶部面板接手同一条门禁审批；收起窗口不会授权，顶部入口不可用时门禁恢复原卡。

「查看完整说明」和「查看完整指令」旁的「放大」可打开只读阅读窗。长脚本默认按原始换行显示；点「全部参数」查看完整参数，A− / A+ 调字号，Esc 或「关闭」返回原审批卡。放大和关闭都不会答复审批。

搭配支持批注的 `dsh-sandbox-gate` 时，顶部可以填写最多 2000 字的批注，再选「拒绝」或「授权一次」。长命令请展开核对全文。留空直接答复，批注不会改变权限。发送失败时请核对后重试；清空后重试会先清除可能已保存的批注。

门禁侧自 0.5.0-alpha.3 起支持让出输入栏。旧版可能同时显示两张卡，批注不一致时请先核对。草稿不跨标签页或刷新保存。

## 原理与配套

官方 `dsh-client-ui-approval` / `dsh-client-ui-user-questions` 会把面板注册进 `conversation.composer` 槽位。该槽位是 **chain 选举**：按 priority 升序跑 `select`，第一个非 null 者胜出；**官方面板胜出时，输入栏（fallback）不渲染 → 聊天栏不可用**。

如需在官方审批和提问时保持输入栏可用，请先安装插件并确认顶部入口可用，再从 [GitHub 源码](https://github.com/qqGit-0528/dsh-top-pending) 根目录运行可选工具。**该工具修改指定 DSH 安装中的官方客户端文件，影响共享该安装的各配置；npm 安装不会自动执行。** 先备份，确认版本匹配后再应用。将下方路径替换为实际 DSH 包目录。

```sh
node tools/patch-composer-free.mjs check --root "DSH安装目录"
node tools/patch-composer-free.mjs apply --root "DSH安装目录"
```

应用后重启 Web 并刷新。升级后需重新检查；卸载插件前或顶部入口失效时，请把 `apply` 换成 `revert` 还原并重启，避免失去官方答复入口。

## 安装

```sh
dsh plugin --profile web add dsh-top-pending@0.5.1
# 重启 dsh web
```

## 功能

- **审批**：显示工具名 / 命令 / 目标文件 / 智能体说明；[拒绝] [授权一次]。
- **门禁联动**：搭配 `dsh-sandbox-gate` 0.10.0，分行显示预审触发原因与模型判断理由或故障原因。设置提示保留在完整说明里。
- **原生提问**：使用独立式交互窗口，保留原生答复与记录。没有预览、备注和反问；只能隐藏的原生题提供最小化，不提供放弃作答。
- **多题批次**：左右箭头翻页，「跳过本题」只标记当前题，末题仍需手动提交。
- **自定义回复**：「其他」支持回车换行，文本写入官方
  `custom` 字段——单选时与选项互斥，多选时可与选项共存。
- **计划确认**：显示计划正文，支持发送修改意见；选项点击即答。
- **收起**：点标题栏收起为一行（"⏳ N 项待处理"）；新一批交互到来时自动展开。
- 只显示当前会话的待处理项，切换会话后更新。
- **通知（可选，点标题栏铃铛设置）**：三档模式——关闭 / 浏览器通知 / Windows 原生弹窗；
  审批、提问、计划确认、完成可分别勾选。见下节。

## 独立式交互（let_user_choose）

模型需要用户拍板时调用 `let_user_choose`，浏览器弹出带预览的选择窗，用户作答后工具返回结构化结果。

**回看回答**：点开「已调用工具」，再点带三角的交互标题。新记录按题显示答案、备注、已查看提示的选项和得分，旧记录按保留的原文或摘要显示。未完成的请求可展开看错误原因。历史记录只读，不重新加载预览、提交答案或补发消息。原生 `ask_user_question` 保留 DSH 自带的问答记录。

- **题目**：1–8 题，一屏一题、进度可回跳；单选 / 多选 / 填空 / 确认四种模式，末题提交整批。
- **选项**：可带 `url`（网页）、`path`（本地文件，经宿主只读服务）、`html` / `php`（内联源码，
  `php` 仅在配置了 `phpBinary` 时执行，否则显示源码）。有预览时用卡片网格，无预览时用数字行。
- **作答**：每题可选「其他」写自定义答案；每个选项可加备注（随答案返回）；选项可带 `hint`，
  用户点开才显示并记录 `hints`；每题可跳过（`skipped: true`）。
- **测验**：请求带 `test: true` 且选项标了 `correct` 时，提交后只显示对错与得分，不提前泄露答案。
- **等待**：默认 10 分钟超时；用户一旦有鼠标 / 键盘 / 滚轮交互就取消本次时限（宿主改为 1 小时
  安全兜底）。最小化后请求继续等待；拖动浮条图标或标题可移动，位置记在本浏览器，轻点展开。
- **其他出口**：`Esc` 或「−」最小化；「×」与「放弃作答」结束整组，不提交答案。「问本题」发出反问后结束此次请求；同标签页、同会话 10 分钟内重发相同题组可点「恢复草稿」。切换会话、刷新页面或提交另一组独立式交互会清除该草稿。
- **归属**：要求主会话调用（子智能体不能向用户要选择）；同一会话同时只挂一个请求。

## Windows 原生通知（可选）

默认关闭。铃铛 → 选「Windows 弹窗」即可启用；第一次用建议点「测试 Windows 弹窗」验证链路。

- **由宿主侧触发**：监听 `session/event` —— 审批（`approval/asked`）、提问（`tool/call` 的
  `ask_user_question` / `let_user_choose`）、计划确认（`exit_plan_mode`）、完成
  （`turn/end`，仅 `completed`）。
  页面可见且聚焦、并且正看着对应会话时**不再发系统弹窗**（客户端经 presence 上报）；
  提示音也只在可见且聚焦的窗口播放，同一浏览器的其他窗口不会重复响。
  因此**页面关掉也能弹**；多标签页打开时也只发一次（宿主去重，20s 相同事件 + 600ms 全局间隔）。
  子智能体会话不弹；「完成提示」默认关闭。
- **发送实现**：Windows PowerShell 5.1 + WinRT Toast。WSL 下经
  `/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe` 调用（要求 WSL interop 与
  `/mnt/c` 挂载）；原生 Windows 直接走 PATH 里的 `powershell.exe`。
- **署名与图标**：AUMID 为 `DSH.TopPending`，首次发送时自动注册到
  `HKCU\Software\Classes\AppUserModelId\DSH.TopPending`（显示名「DSH」）。图标用
  **`assets/icon.png`**（Windows 的 `IconUri` 只认 PNG，`.ico` 会被忽略）：发送时由 PowerShell
  从 WSL UNC（`\\wsl.localhost\<distro>\...`）复制到 `%LOCALAPPDATA%\dsh-top-pending\icon.png`，
  同时以 `<image placement="appLogoOverride" hint-crop="circle">` 直接放进 toast 内容
  （Win11 的 toast 不保证显示 AUMID 图标，appLogoOverride 更稳）。
- **点击跳转**：toast 带「回到 DSH」按钮（`dsh-focus:` 自定义协议）。点击时先用 UI Automation
  按**会话标题**选中对应浏览器标签页再置前窗口（窗口标题只显示当前激活标签页，只按标题匹配在
  你切到别的标签后会失效）；拿不到会话标题时只聚焦窗口、不乱切标签页。找不到才用
  `connection.authenticatedUrl(origin)` 生成的**带登录令牌** URL 兜底打开，不会卡在认证页。
  只在窗口最小化时才 `SW_RESTORE`，最大化窗口用 `SW_SHOW`（避免「点一下浏览器变回小窗」）。
  处理器 `assets/focus.ps1` / `focus.vbs` 复制到 `%LOCALAPPDATA%\dsh-top-pending\`，协议注册在
  `HKCU\Software\Classes\dsh-focus`，用 `wscript.exe` 启动（无黑框）。
  注意：toast **本体**点击需要注册 COM 激活器，当前只做按钮（本体点击可能无反应）。
- **配置持久化**：`~/.dsh/top-pending-notify.json`（客户端设置面板写入）。页面关掉后宿主仍按
  最后一次设置发通知；重启 `dsh web` 后恢复。
- **接口**：`GET/POST /api/dsh-top-pending/notify-config`、`POST /api/dsh-top-pending/notify-test`；
  只接受本机同源请求（回环 Host + Origin 校验 + `Sec-Fetch-Site`）。
- **不可用时**：非 WSL / 无 PowerShell 的宿主在设置弹层里显示原因，不会报错，其它功能照常。

## 实现要点

- 客户端为手写 bundle（`window.__ModuleLoader__.load`），无构建步骤；宿主负责 Windows 通知与独立式交互服务。
- 数据源：`ctx.uiSession.sessionStatus`（快照 + `subscribe`）→ 每会话的 `pendingInteraction`
  （`PendingApproval` / `PendingQuestion`）；卡片标题取 `ctx.sessions.list` 的 `summary.displayTitle`。
- 应答：`pending.answer(...)` —— 与官方面板同一通道（有审计）。审批 outcome 为
  `'allowed-once' | 'rejected'`；提问为 `{ answers: [{ id, selected, custom? }] }`，**整批一次提交**，
  编码与 `dsh-client-ui-user-questions` 逐字对齐（跳过 → `selected: []`；单选自定义 → 空 `selected` + `custom`）。
  提交前用 `isAnswerPayload()` 校验形状——「多包一层」这类错误会在面板上以清晰文案拦下，
  而不是在主机侧深处抛 TypeError（那时提问已被消费）。
- 代码结构：草稿状态机、应答编码、分页 HTML、通知配置收敛都是 bundle 顶层的纯函数，DOM 层只负责
  取值 / 落值 / 渲染；`exports.__test` 暴露这些纯函数给 `test/` 下的 `node:test` 用例（浏览器侧不使用）。
- 渲染稳定性：`.tp-list` 滚动位置在重渲染 / 重新挂载后恢复，输入焦点恢复用
  `focus({ preventScroll: true })`，HTML 与上次一致时跳过 DOM 重建——避免「答完题/发送后回弹到顶部」。
- 单例保护：`apply` 开头先 dispose 上一实例（`window.__dshTopPendingDispose`）并移除残留
  `#dsh-top-pending`，客户端 HMR 重复 apply 时不会叠加面板。
- 局限：依赖上述 DSH 客户端 API 与少量 DOM 契约（`[data-conversation-region="chat"]`、
  `[data-conversation-scroll]`、`[data-conversation-session]`），DSH 升级若变更需适配。
- 可视化选项：宿主层在 `lib/choice/`（参数归一化 / hub / 预览服务），浏览器层是 `lib/client.js` 内的
  手写 DOM 模块——弹窗、胶囊、吐司直接挂 `document.body`；设置页与对话转录行只用一个 React 薄壳
  提供容器，内容仍由 DOM 渲染。弹窗重绘时会保存/恢复输入焦点与选区，并按 key 复用 iframe / 源码
  节点，所以勾选或切题不会让预览重新加载。
- 挂载锚点：展开窗与浮条挂在 `document.body`；收起横条插在 `[data-conversation-scroll]` 的**父节点**里、滚动区之前（渲染在滚动区之外，
  不随消息滚走）。DSH 0.2.2 起 `conversation.hero.frame`（`.layer{display:contents}`，品牌水印层）
  会给滚动区套一层 div，滚动区不再是 chat 区的直属子节点——按旧写法 `chat.insertBefore(panel, scroll)`
  会抛 `NotFoundError`，表现为「面板整个不出现」。`display:contents` 不产生盒子，插在包装层里的
  位置与直插 chat 区完全一致。

## 开发与测试

```sh
node --test test/client.test.mjs test/notify.host.test.mjs test/choice.test.mjs test/choice-dom.test.mjs
node test/choice-selfcheck.mjs   # 可视化选项宿主层自检（44 项，含完整 HTTP 链路）
```

覆盖：多题分页状态机、动作 → 草稿映射、官方应答编码、分页 HTML（含缺口拦截与转义）、
挂载锚点（0.2.1 直连结构 / 0.2.2 的 `hero.frame` 包裹 / 幂等 / 离开会话页）；
通知模式迁移 / 事件收敛；宿主侧配置收敛、toast 脚本拼装（base64 传参 / AUMID / XML 转义）、
题干解析、同源校验、WSL 路径换算。

## 版本

`CHANGELOG.md` 记录各版本改动；版本源为 `package.json`。

## 致谢

可视化选项的宿主数据契约与外观规格来自 [dsh-visual-option](https://github.com/JinSuperOfficial/dsh-visual-option)
（MIT，© 2026 JinSuperOfficial）；本包把它重写为手写 DOM，并保留其 MIT 许可声明（`lib/choice/LICENSE`）。
