// dsh-top-pending 浏览器端：中间顶部的待处理面板。
//
// 背景：官方 approval / user-questions 面板会"接管" conversation.composer 槽
// （chain 选举胜出 → 输入栏不渲染 → 聊天栏不可用）。配合 dsh-tools 的
// patch-composer-free.mjs（让官方面板退出槽竞争）后，输入栏恢复常驻；
// 本插件在顶部展示待处理交互并提供一键应答，聊天栏保持可打字。
//
// 数据源（dsh 0.2.x）：ctx.uiSession.sessionStatus（getSnapshot + subscribe），
//   Map<sessionId, { running, pendingInteraction, completionUnread }>；
//   pendingInteraction 为 PendingApproval / PendingQuestion 实例。
//   标题经 ctx.sessions.list 的 summary.displayTitle。
// 应答：pending.answer(...)（与官方面板同一通道/审计）：
//   approval: answer('allowed-once' | 'rejected')
//   question/plan-review: answer({ answers: [{ id, selected: [label] }] })
window.__ModuleLoader__.load({
  id: 'dsh-top-pending',
  factory: (require) => {
    const React = typeof require === 'function' ? require('react') : null
    const h = React !== null ? React.createElement : () => null
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const ROOT_ID = 'dsh-top-pending'
    const STYLE_ID = 'dsh-top-pending-style'
    const DEBUG = true

    const CSS = `
#${ROOT_ID}{width:min(780px,calc(100% - 32px));margin:8px auto 10px;flex:none;
font-size:13px;line-height:1.55;color:var(--dsw-alias-label-primary,#e8e8ea);display:none;
position:relative;z-index:6}
#${ROOT_ID}[data-visible="true"]{display:block}
#${ROOT_ID} .tp-wrap{background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 94%,transparent);
border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:12px;
box-shadow:0 10px 32px rgba(0,0,0,.38);backdrop-filter:blur(12px);overflow:hidden}
#${ROOT_ID} .tp-head,#${ROOT_ID} .tp-collapsed{display:flex;align-items:center;gap:8px;
padding:7px 12px;cursor:pointer;user-select:none;
background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 14%,transparent)}
#${ROOT_ID} .tp-head:hover,#${ROOT_ID} .tp-collapsed:hover{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 22%,transparent)}
#${ROOT_ID} .tp-ico{font-size:14px}
#${ROOT_ID} .tp-count{font-weight:600;font-size:12.5px}
#${ROOT_ID} .tp-chip,#${ROOT_ID} .tp-badge{font-size:11px;padding:1px 7px;border-radius:999px;font-weight:600;
background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 22%,transparent);
color:var(--dsw-alias-state-warn-primary,#e9a13b);white-space:nowrap}
#${ROOT_ID} .tp-arrow{margin-left:8px;color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-bell{margin-left:auto;cursor:pointer;font-size:13px;padding:0 4px;line-height:1;
user-select:none;opacity:.85}
#${ROOT_ID} .tp-bell:hover{opacity:1}
#${ROOT_ID} .tp-other{display:flex;gap:6px;margin-top:8px;align-items:center}
#${ROOT_ID} .tp-oi{flex:1;min-width:0;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);
border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:7px;color:inherit;
font:inherit;font-size:12.5px;padding:5px 9px;outline:none}
#${ROOT_ID} .tp-oi:focus{border-color:var(--dsw-alias-state-warn-primary,#e9a13b)}
#${ROOT_ID} .tp-oi::placeholder{color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-os{flex:none}
#${ROOT_ID} .tp-list{max-height:min(48vh,440px);overflow:auto;display:flex;flex-direction:column}
#${ROOT_ID} .tp-card{padding:10px 12px;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1))}
#${ROOT_ID} .tp-card:first-child{border-top:none}
#${ROOT_ID} .tp-card-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}
#${ROOT_ID} .tp-session{font-size:11.5px;color:var(--dsw-alias-label-tertiary,#9a9aa2);
max-width:52%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} .tp-body{color:var(--dsw-alias-label-secondary,#b9b9c0);font-size:12.5px}
#${ROOT_ID} .tp-row{margin-top:3px;word-break:break-word}
#${ROOT_ID}:not([data-mode="bar"]){position:fixed;top:0;left:0;height:0;margin:0;z-index:990}
#${ROOT_ID} .tp-window .tp-other{flex:1 1 220px;min-width:0;margin:0}
#${ROOT_ID} .tp-window .tp-card-head{flex-wrap:wrap}
#${ROOT_ID} .tp-window .tp-actions .tp-other{max-width:100%}
#${ROOT_ID} .tp-stage{position:fixed;left:var(--tp-x,0);top:var(--tp-y,0);width:var(--tp-w,100vw);height:var(--tp-h,80dvh);display:grid;place-items:start center;pointer-events:none}
#${ROOT_ID} .tp-window{pointer-events:auto;position:relative;width:min(760px,calc(100% - 24px));max-height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;animation:none}
#${ROOT_ID} .tp-window:has(.tp-plan,.tp-reading){width:min(1100px,calc(100% - 24px))}
#${ROOT_ID} .tp-stage{grid-template:minmax(0,1fr) / minmax(0,1fr)}
#${ROOT_ID} .tp-window .tp-list{max-height:none;min-height:0;overscroll-behavior:contain;scroll-padding-bottom:66px}
#${ROOT_ID} .tp-window .tp-card:only-child .tp-body{max-height:max(110px,calc(var(--tp-h,80dvh) - 280px));overflow:auto;overscroll-behavior:contain}
#${ROOT_ID} .tp-window .tp-pop{top:46px;max-height:calc(100% - 52px);overflow:auto}
#${ROOT_ID} .tp-window .tp-card{padding:0;flex:none;min-width:0}
#${ROOT_ID} .tp-window .tp-body{padding:14px 18px;font-size:13.5px;overflow-wrap:anywhere}
#${ROOT_ID} .tp-window .tp-card-head{padding:12px 18px 0;margin:0}
#${ROOT_ID} .tp-window .tp-head{padding:10px 14px;flex:none}
#${ROOT_ID} .tp-heading{flex:1;min-width:0;text-align:left;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;font-weight:600;line-height:22px}
#${ROOT_ID} .tp-heading.tp-with-status{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 14px;white-space:normal;overflow-wrap:anywhere}
#${ROOT_ID} .tp-gate-status{font-size:12px;line-height:1.55;font-weight:500;opacity:.9;white-space:normal;overflow-wrap:anywhere}
#${ROOT_ID} button.tp-heading,#${ROOT_ID} button.tp-bell{background:none;color:inherit;border:0;cursor:pointer}
#${ROOT_ID} .tp-window .tp-actions{position:sticky;bottom:0;justify-content:flex-end;margin:0;padding:10px 16px;background:var(--dsw-alias-bg-base,#17171a);border-top:1px solid var(--dsw-alias-border-l2,#8884)}
#${ROOT_ID} .tp-window .tp-btn{padding:7px 14px;font-size:13px;overflow-wrap:anywhere;max-width:100%}
#${ROOT_ID} .tp-window .tp-note{margin:0 4%;width:92%;min-height:48px}
#${ROOT_ID} .tp-window .tp-msg:not([hidden]){padding:6px 16px}
#${ROOT_ID} .tp-window .tp-script{white-space:pre-wrap;font:13px/1.6 ui-monospace,monospace;overflow-wrap:anywhere;margin:8px 0;padding:12px;border-radius:8px;background:color-mix(in srgb,currentColor 6%,transparent)}
#${ROOT_ID} .tp-plan{white-space:pre-wrap;line-height:1.7;margin-top:12px}
#${ROOT_ID} .tp-note{box-sizing:border-box;width:100%;margin-top:6px;resize:vertical;max-height:12vh;padding:5px 8px;border:1px solid #8886;border-radius:6px;background:transparent;color:inherit;font:inherit}
#${ROOT_ID} .tp-k{color:var(--dsw-alias-label-tertiary,#9a9aa2);margin-right:4px}
#${ROOT_ID} .tp-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;
background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 8%,transparent);
padding:1px 5px;border-radius:5px;word-break:break-all}
#${ROOT_ID} .tp-detail{margin-top:4px;max-height:130px;overflow:auto;font-size:12px;
color:var(--dsw-alias-label-secondary,#b9b9c0);white-space:pre-wrap;word-break:break-word;
background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);
border-radius:8px;padding:6px 8px}
#${ROOT_ID} .tp-actions{display:flex;gap:8px;margin-top:9px;flex-wrap:wrap}
#${ROOT_ID} .tp-btn{font:inherit;font-size:12.5px;padding:4px 14px;border-radius:8px;cursor:pointer;
border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));
background:transparent;color:var(--dsw-alias-label-primary,#e8e8ea)}
#${ROOT_ID} .tp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
#${ROOT_ID} .tp-btn[data-kind="primary"]{background:var(--dsw-alias-button-info-fill,#3b82f6);
border-color:transparent;color:#fff;font-weight:600}
#${ROOT_ID} .tp-btn[data-kind="primary"]:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-button-info-fill,#3b82f6)}
#${ROOT_ID} .tp-btn[data-kind="danger"]{color:var(--dsw-alias-state-error-primary,#ef5f5f)}
#${ROOT_ID} .tp-btn[data-kind="danger"]:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#ef5f5f) 14%,transparent)}
#${ROOT_ID} .tp-btn:disabled{opacity:.5;cursor:default}
#${ROOT_ID} .tp-opt{display:block;width:100%;text-align:left;margin-top:6px;padding:6px 10px;border-radius:8px;
border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:transparent;color:inherit;
font:inherit;font-size:12.5px;cursor:pointer;word-break:break-word}
#${ROOT_ID} .tp-opt:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08));
border-color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-opt[data-picked="true"]{border-color:var(--dsw-alias-button-info-fill,#3b82f6);
background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#3b82f6) 14%,transparent)}
#${ROOT_ID} .tp-opt:disabled{opacity:.5;cursor:default}
#${ROOT_ID} .tp-opt-desc{display:block;margin-top:2px;font-size:11.5px;color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-note{margin-top:7px;font-size:12px;color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-msg{margin-top:6px;font-size:12px;color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-msg[data-error="true"]{color:var(--dsw-alias-state-error-primary,#ef5f5f)}
#${ROOT_ID} .tp-reading{position:relative;margin-top:6px}
#${ROOT_ID} .tp-reading summary{padding-right:68px;min-height:26px;line-height:26px}
#${ROOT_ID} .tp-zoom{position:absolute;right:0;top:0}
#${ROOT_ID} .tp-zoom,#${ROOT_ID} .tp-reader button{font:inherit;color:inherit;background:transparent;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;padding:2px 9px;cursor:pointer}
#${ROOT_ID} .tp-zoom:hover,#${ROOT_ID} .tp-reader button:hover{background:var(--dsw-alias-interactive-bg-hover)}
#${ROOT_ID} .tp-reader[open]{display:flex;flex-direction:column;position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(96vw,1400px);height:90dvh;max-width:96vw;max-height:94dvh;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);overflow:hidden}
#${ROOT_ID} .tp-reader::backdrop{background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 65%,transparent)}
#${ROOT_ID} .tp-reader header{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l2)}
#${ROOT_ID} .tp-reader strong{margin-right:auto}
#${ROOT_ID} .tp-reader button:disabled{opacity:.45;cursor:default}
#${ROOT_ID} .tp-reader pre{margin:0;flex:1;min-height:0;padding:16px;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.65 ui-monospace,Consolas,monospace;color:inherit}
#${ROOT_ID} .tp-details>summary{cursor:pointer;font-size:12px;color:var(--dsw-alias-label-tertiary,#9a9aa2);user-select:none}
#${ROOT_ID} .tp-details>summary:hover{color:var(--dsw-alias-label-secondary,#b9b9c0)}
#${ROOT_ID} .tp-pre{margin:5px 0 0;max-height:240px;overflow:auto;font-size:11.5px;line-height:1.45;
white-space:pre-wrap;word-break:break-word;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);
border-radius:8px;padding:7px 9px;color:var(--dsw-alias-label-secondary,#b9b9c0)}
#${ROOT_ID} .tp-qnav{display:flex;align-items:center;gap:8px;margin-bottom:5px}
#${ROOT_ID} .tp-qhead{font-size:12px;color:var(--dsw-alias-label-secondary,#b9b9c0);overflow:hidden;
text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} .tp-qtext{margin:2px 0 4px;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary,#e8e8ea);
word-break:break-word}
#${ROOT_ID} .tp-recap{display:flex;flex-direction:column;gap:1px;margin:2px 0 6px}
#${ROOT_ID} .tp-rcap{display:flex;align-items:baseline;gap:6px;padding:2px 7px;border-radius:6px;cursor:pointer;
font-size:12px;color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-rcap:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
#${ROOT_ID} .tp-rcap[data-current="true"]{color:var(--dsw-alias-label-primary,#e8e8ea);
background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#3b82f6) 12%,transparent)}
#${ROOT_ID} .tp-rcap[data-done="true"] .tp-rcap-v{color:var(--dsw-alias-state-success-primary,#4cc38a)}
#${ROOT_ID} .tp-rcap-n{flex:none;font-weight:600;min-width:12px}
#${ROOT_ID} .tp-rcap-h{flex:none;max-width:46%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} .tp-rcap-v{margin-left:auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} .tp-skip{color:var(--dsw-alias-label-tertiary,#9a9aa2)}
#${ROOT_ID} .tp-pop{position:absolute;right:10px;top:36px;z-index:30;width:264px;box-sizing:border-box;
padding:10px 11px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));
background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 98%,transparent);
box-shadow:0 14px 30px rgba(0,0,0,.5);display:flex;flex-direction:column;gap:8px}
#${ROOT_ID} .tp-pop-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary,#e8e8ea)}
#${ROOT_ID} .tp-pop-modes{display:flex;gap:5px}
#${ROOT_ID} .tp-pop-mode{flex:1;font:inherit;font-size:12px;padding:4px 6px;border-radius:7px;cursor:pointer;
border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:inherit}
#${ROOT_ID} .tp-pop-mode:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
#${ROOT_ID} .tp-pop-mode[data-on="true"]{background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#3b82f6) 22%,transparent);
border-color:var(--dsw-alias-button-info-fill,#3b82f6);font-weight:600}
#${ROOT_ID} .tp-pop-evs{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--dsw-alias-label-secondary,#b9b9c0)}
#${ROOT_ID} .tp-pop-ev{display:flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap}
#${ROOT_ID} .tp-pop-ev[data-disabled="true"]{opacity:.45;cursor:not-allowed}
#${ROOT_ID} .tp-pop-ev input{margin:0;accent-color:var(--dsw-alias-button-info-fill,#3b82f6)}
#${ROOT_ID} .tp-pop-foot{display:flex;align-items:center;gap:8px}
#${ROOT_ID} .tp-pop-status{flex:1;min-width:0;font-size:11px;line-height:1.4;
color:var(--dsw-alias-label-tertiary,#9a9aa2);word-break:break-word}
`

    const zh = {
      pending: '项待处理',
      needApprove: '需要授权',
      needChoose: '需要选择',
      planReview: '计划确认',
      approve: '授权一次',
      reject: '拒绝',
      submit: '提交',
      next: '下一题',
      prev: '上一题',
      skip: '跳过',
      unanswered: '未回答',
      open: '去会话查看',
      tool: '工具',
      runCmd: '命令',
      fileWrite: '文件',
      viewFull: '查看完整指令',
      viewFullReason: '查看完整说明',
      agentNote: '说明',
      multi: '（可多选，选好后点「下一题」或「提交」）',
      textNote: '这个问题需要文字回答，可在下方输入后发送。',
      failed: '操作失败',
      sending: '处理中…',
      expired: '该请求已失效',
      badPayload: '回答载荷形状不对（应为 { answers: [...] }）',
      otherPlaceholder: '其他 / 自定义回复…（回车继续）',
      send: '发送',
      needText: '请先输入内容',
      stepHint: '请先作答本题，或点「跳过」',
      progress: (index, total) => `第 ${index} 题 / 共 ${total} 题`,
      undoneJump: (index) => `还有问题未回答，已跳到第 ${index} 题`,
      undoneLeft: (index) => `第 ${index} 题还没回答`,
      notify: '通知',
      notifyOff: '关闭',
      notifyBrowser: '浏览器',
      notifyWindows: 'Windows 弹窗',
      notifyApproval: '审批',
      notifyQuestion: '提问',
      notifyPlan: '计划',
      notifyCompletion: '完成',
      notifyOnlyWindows: '完成提示仅 Windows 弹窗可用',
      notifyTest: '测试 Windows 弹窗',
      notifyTesting: '发送中…',
      notifySent: '已发送，去 Windows 通知中心看看',
      notifyFailed: '发送失败：',
      notifyHostMissing: '宿主侧通知未加载：重启 dsh web 后生效',
    }

    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ))

    const oneLine = (value, max) => {
      const text = String(value ?? '').replace(/\s+/g, ' ').trim()
      return text.length > max ? text.slice(0, max) + '…' : text
    }

    // 通知模式（off / browser / windows）与事件开关；纯函数，便于测试与旧数据迁移。
    const NOTIFY_MODES = new Set(['off', 'browser', 'windows'])
    const DEFAULT_NOTIFY_EVENTS = Object.freeze({ approval: true, question: true, plan: true, completion: false })

    /** 旧版是布尔值（'1'/'0'），迁移到三档模式；非法值一律回退 off。 */
    const normalizeNotifyMode = (saved, legacy) => (
      NOTIFY_MODES.has(saved) ? saved : (legacy === '1' ? 'browser' : 'off')
    )

    const normalizeNotifyEvents = (raw) => {
      const out = { ...DEFAULT_NOTIFY_EVENTS }
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const key of Object.keys(out)) if (typeof raw[key] === 'boolean') out[key] = raw[key]
      }
      return out
    }

    /** 待处理条目 → 通知事件键（plan-review 归入计划确认）。 */
    const notifyKeyOf = (item) => (
      item?.kind === 'approval' ? 'approval' : item?.kind === 'plan-review' ? 'plan' : 'question'
    )

    // ---------- 纯逻辑（无 DOM / ctx，可独立测试）----------
    // 草稿答案与官方客户端同构：{ selected, custom, skipped }。
    const blankAnswer = () => ({ selected: [], custom: '', skipped: false })
    const customText = (answer) => String(answer?.custom ?? '').trim()
    const isAnswered = (answer) => (Array.isArray(answer?.selected) && answer.selected.length > 0) || customText(answer) !== ''
    const isCompleted = (answer) => answer?.skipped === true || isAnswered(answer)
    const questionSig = (questions) => questions.map((question) => String(question?.id ?? '?')).join('|')

    /** 新草稿：每问一条空答案，停在第 1 题。 */
    const freshDraft = (questions) => ({ sig: questionSig(questions), index: 0, answers: questions.map(() => blankAnswer()) })

    /** 第一个未完成（未答且未跳过）的题号（0 起）；全部完成返回 -1。 */
    const firstIncomplete = (answers) => answers.findIndex((answer) => !isCompleted(answer))

    /**
     * 把整批草稿编码成官方应答载荷（与 dsh-client-ui-user-questions 一致）：
     * 跳过 → selected:[]；单选自定义 → selected:[] + custom；多选自定义 → selected + custom。
     */
    const encodeAnswers = (questions, answers) => ({
      answers: questions.map((question, index) => {
        const answer = answers[index] ?? blankAnswer()
        if (answer.skipped === true) return { id: question.id, selected: [] }
        const custom = customText(answer)
        const item = { id: question.id, selected: custom === '' || question.multiSelect === true ? [...answer.selected] : [] }
        if (custom !== '') item.custom = custom
        return item
      }),
    })

    /**
     * 校验整批回答是否为官方 `QuestionAnswer` 形状：`{ answers: [{ id, selected, custom? }] }`。
     * 用于在提交前拦住「多包了一层」这类形状错误：主机侧只在更深处以
     * `(intermediate value).answers.map is not a function` 报错，且那时提问已被消费。
     */
    const isAnswerPayload = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
      && Array.isArray(value.answers)
      && value.answers.every((item) => item !== null && typeof item === 'object'
        && typeof item.id === 'string' && Array.isArray(item.selected))

    /** 点选项：多选切换；单选覆盖并（非末题）自动前进。 */
    const pickOption = (draft, questions, label) => {
      const multi = questions[draft.index]?.multiSelect === true
      const answers = draft.answers.map((answer, index) => {
        if (index !== draft.index) return answer
        if (multi) {
          const selected = answer.selected.includes(label)
            ? answer.selected.filter((item) => item !== label)
            : [...answer.selected, label]
          return { ...answer, selected, skipped: false }
        }
        return { selected: [label], custom: '', skipped: false }
      })
      const advance = !multi && draft.index < questions.length - 1
      return { ...draft, answers, index: advance ? draft.index + 1 : draft.index }
    }

    /** 记录自定义文本：单选清空已选项、多选保留；清除跳过标记。 */
    const setCustom = (draft, questions, value) => {
      const multi = questions[draft.index]?.multiSelect === true
      const answers = draft.answers.map((answer, index) => index === draft.index
        ? { ...answer, selected: multi ? answer.selected : [], custom: String(value ?? ''), skipped: false }
        : answer)
      return { ...draft, answers }
    }

    /** 跳过当前题并前进（末题原地停留，由调用方决定是否提交）。 */
    const skipAt = (draft, questions) => {
      const answers = draft.answers.map((answer, index) => index === draft.index
        ? { selected: [], custom: '', skipped: true }
        : answer)
      const advance = draft.index < questions.length - 1
      return { ...draft, answers, index: advance ? draft.index + 1 : draft.index }
    }

    /** 跳到指定题号（越界收敛）。 */
    const gotoIndex = (draft, index) => ({
      ...draft,
      index: Math.max(0, Math.min(index, draft.answers.length - 1)),
    })

    /** 单条答案的可读回显。 */
    const answerLabel = (answer) => {
      if (answer?.skipped === true) return zh.skip
      const selected = Array.isArray(answer?.selected) ? answer.selected : []
      return [...selected, customText(answer)].filter((part) => part !== '').join('、')
    }

    /**
     * 一页问答的 HTML：进度与回显 → 题干 → 选项 → 自定义输入 → 翻页/提交。
     * 多题批次分页显示，单题批次与旧版一致（单选点击即答）。
     */
    const questionPage = (item, draft) => {
      const questions = Array.isArray(item.pending.questions) ? item.pending.questions : []
      if (questions.length === 0) return { html: `<div class="tp-note">${zh.textNote}</div>`, actions: '' }
      const index = Math.max(0, Math.min(draft.index, questions.length - 1))
      const question = questions[index]
      const answer = draft.answers[index] ?? blankAnswer()
      const multi = question.multiSelect === true
      const options = Array.isArray(question.options) ? question.options : []
      const sid = esc(item.sessionId)
      const rows = []

      const headBits = [`<span class="tp-chip">${esc(zh.progress(index + 1, questions.length))}</span>`]
      if (typeof question.header === 'string' && question.header.length > 0) {
        headBits.push(`<span class="tp-qhead">${esc(oneLine(question.header, 40))}</span>`)
      }
      rows.push(`<div class="tp-qnav">${headBits.join('')}</div>`)

      // 回显条：多题批次可见各题状态，点条目跳回该题。
      if (questions.length > 1) {
        rows.push(`<div class="tp-recap">${questions.map((other, i) => {
          const staged = draft.answers[i] ?? blankAnswer()
          const value = answerLabel(staged) || zh.unanswered
          const title = typeof other.header === 'string' && other.header.length > 0 ? other.header : other.question
          return `<div class="tp-rcap" data-act="goto" data-session="${sid}" data-index="${i}" data-current="${i === index}" data-done="${isCompleted(staged)}"><span class="tp-rcap-n">${i + 1}</span><span class="tp-rcap-h">${esc(oneLine(title, 26))}</span><span class="tp-rcap-v">${esc(oneLine(value, 40))}</span></div>`
        }).join('')}</div>`)
      }

      rows.push(`<div class="tp-qtext">${esc(oneLine(question.question, 400))}</div>`)
      if (typeof question.detail === 'string' && question.detail.length > 0) {
        rows.push(`<div class="tp-detail">${esc(oneLine(question.detail, 700))}</div>`)
      }
      if (options.length === 0) {
        rows.push(`<div class="tp-note">${zh.textNote}</div>`)
      } else {
        rows.push(options.map((option) => {
          const label = String(option?.label ?? '?')
          const pickedNow = multi
            ? answer.selected.includes(label)
            : (customText(answer) === '' && answer.selected.length === 1 && answer.selected[0] === label)
          const description = typeof option?.description === 'string' && option.description.length > 0
            ? `<span class="tp-opt-desc">${esc(oneLine(option.description, 160))}</span>` : ''
          return `<button class="tp-opt" data-act="pick" data-session="${sid}" data-label="${esc(label)}" data-picked="${pickedNow}">${esc(label)}${pickedNow && multi ? ' ✓' : ''}${description}</button>`
        }).join(''))
        if (multi) rows.push(`<div class="tp-note">${zh.multi}</div>`)
      }

      rows.push(`<div class="tp-other"><input class="tp-oi" data-oi="${sid}" data-index="${index}" value="${esc(answer.custom ?? '')}" placeholder="${esc(zh.otherPlaceholder)}" autocomplete="off" spellcheck="false"><button class="tp-btn tp-os" data-act="other" data-session="${sid}" data-index="${index}">${zh.send}</button></div>`)

      const allDone = firstIncomplete(draft.answers) < 0
      const buttons = []
      if (index > 0) buttons.push(`<button class="tp-btn" data-act="prev" data-session="${sid}">${zh.prev}</button>`)
      buttons.push(`<button class="tp-btn tp-skip" data-act="skip" data-session="${sid}">${zh.skip}</button>`)
      if (index < questions.length - 1) {
        buttons.push(`<button class="tp-btn" data-kind="primary" data-act="next" data-session="${sid}"${isCompleted(answer) ? '' : ' disabled'}>${zh.next} ▸</button>`)
        if (allDone) buttons.push(`<button class="tp-btn" data-kind="primary" data-act="submit" data-session="${sid}">${zh.submit}</button>`)
      } else {
        buttons.push(`<button class="tp-btn" data-kind="primary" data-act="submit" data-session="${sid}"${allDone ? '' : ' disabled'}>${zh.submit}</button>`)
      }
      if (index < questions.length - 1 && !isCompleted(answer)) {
        rows.push(`<div class="tp-note">${zh.stepHint}</div>`)
      } else if (index >= questions.length - 1 && !allDone) {
        const left = firstIncomplete(draft.answers) + 1
        rows.push(`<div class="tp-note">${esc(zh.undoneLeft(left))}</div>`)
      }

      return { html: rows.join(''), actions: buttons.join('') }
    }

    /**
     * 把一次交互折叠进草稿（纯函数，DOM 层只负责取值/落值）。
     * @returns {{ draft?: object, submit?: boolean, message?: string, error?: boolean, focus?: boolean }}
     */
    const applyAct = (state, action) => {
      const questions = state.questions
      const draft = state.draft
      const index = Math.max(0, Math.min(draft.index, Math.max(0, questions.length - 1)))
      const isLast = index >= questions.length - 1
      const single = questions.length === 1
      switch (action.act) {
        case 'goto': return { draft: gotoIndex(draft, Number(action.index)) }
        case 'prev': return { draft: gotoIndex(draft, index - 1) }
        case 'next':
          return isCompleted(draft.answers[index])
            ? { draft: gotoIndex(draft, index + 1) }
            : { message: zh.stepHint, error: true }
        case 'pick': {
          const multi = questions[index]?.multiSelect === true
          const next = pickOption(draft, questions, action.label ?? '')
          // 单题批次的单选：点击即答；多题批次总是先落在草稿上（末题由「提交」收口）。
          return single && !multi ? { draft: next, submit: true } : { draft: next }
        }
        case 'skip': {
          const next = skipAt(draft, questions)
          return single || isLast ? { draft: next, submit: true } : { draft: next }
        }
        case 'other': {
          const text = String(action.text ?? '').trim()
          if (text === '') return { message: zh.needText, error: true, focus: true }
          const next = setCustom(draft, questions, text)
          if (single || isLast) return { draft: next, submit: true }
          return { draft: gotoIndex(next, index + 1) }
        }
        case 'submit': return { submit: true }
        default: return {}
      }
    }

    /** 提交前的缺口检查：有未答题则跳过去并带提示，否则返回 {}（可提交）。 */
    const fulfillGaps = (draft) => {
      const missing = firstIncomplete(draft.answers)
      if (missing < 0) return {}
      return { draft: gotoIndex(draft, missing), message: zh.undoneJump(missing + 1), error: true }
    }

    /** Node.DOCUMENT_POSITION_FOLLOWING（浏览器常量，node:test 下没有全局 Node）。 */
    const DOCUMENT_POSITION_FOLLOWING = 4

    /**
     * 把面板放到滚动容器**之前**（渲染在滚动区之外，才不会跟着消息滚走）。
     *
     * 插入点是 `scroll.parentElement`，不是 chat 区本身：DSH 0.2.2 起
     * `conversation.hero.frame`（`.layer{display:contents}`）会给滚动区套一层 div，
     * `[data-conversation-scroll]` 不再是 `[data-conversation-region="chat"]` 的直属子节点，
     * 此时 `chat.insertBefore(panel, scroll)` 会抛 `NotFoundError`——
     * 表现为「审批 / 提问面板整个不出现」，而且异常发生在渲染路径上，看起来像插件没生效。
     * `display:contents` 的包装层不产生盒子，插在它里面的面板与直插 chat 区的位置完全一致。
     *
     * @param panel - 待定位的面板节点（`#dsh-top-pending`）。
     * @param scroll - 会话滚动容器（`[data-conversation-scroll]`）。
     * @returns 是否已位于 scroll 之前；找不到父节点时返回 false。
     */
    const placePanelBeforeScroll = (panel, scroll, onMove) => {
      const parent = scroll === null || scroll === undefined ? null : scroll.parentElement
      if (parent === null || parent === undefined) return false
      const alreadyBefore = panel.parentElement === parent
        && (panel.compareDocumentPosition(scroll) & DOCUMENT_POSITION_FOLLOWING) !== 0
      if (alreadyBefore) return true
      const afterMove = onMove?.()
      parent.insertBefore(panel, scroll)
      afterMove?.()
      return true
    }

    // 阅读状态仅属于当前请求，不按会话复用到下一条审批。
    const readingKey = item => JSON.stringify([item.sessionId, item.kind, item.pending.key, item.pending.callId])
    // 输入框位于滚动区内部，不能把滚动区下沿当作可用空间的终点。
    function panelBounds(rect, composer, width, height) {
      const y = Math.max(0, rect.top) + 10
      const bottom = Math.min(height, rect.height ? rect.bottom : height * .72)
      const limit = composer?.height > 0 && composer.top > y ? Math.min(bottom, composer.top) : bottom
      return { x: rect.width ? rect.left : 0, y, w: rect.width || width, h: Math.max(0, limit - y - 10) }
    }
    // 固定权限题不能走「其他 / 跳过」。只提供请求方声明并实际列出的决定。
    function fixedActions(question, sid) {
      const { intent, options = [] } = question
      const permission = intent.kind === 'approval'
      const allowed = [intent.reject, intent.approve, intent.remember?.reject, intent.remember?.approve].filter(x => typeof x === 'string')
      return options.filter(o => !permission || allowed.includes(o.label)).map(o => {
        const persistent = permission && (o.label === intent.remember?.approve || o.label === intent.remember?.reject)
        const kind = o.label === intent.approve ? 'primary' : o.label === intent.reject ? 'danger' : 'neutral'
        return `<button type="button" class="tp-btn" data-act="pick" data-session="${esc(sid)}" data-label="${esc(o.label)}" data-kind="${kind}" title="${esc(o.description ?? '')}">${persistent ? '记住决定 · ' : ''}${esc(o.label)}</button>`
      }).join('')
    }
    const readingBlock = (kind, label, text) =>
      `<div class="tp-reading" data-part="${kind}"><details class="tp-details"><summary>${esc(label)}</summary><pre class="tp-pre">${esc(text)}</pre></details><button type="button" class="tp-zoom" data-act="zoom" aria-label="放大${esc(label)}" aria-haspopup="dialog">放大 ↗</button></div>`

    function readerText(kind, full) {
      if (kind === 'args') {
        try {
          const args = JSON.parse(full)
          if (typeof args?.command === 'string' && args.command.length) return args.command
        } catch { /* 非 JSON 仍按原文展示 */ }
      }
      return full
    }

    const blockKey = block => JSON.stringify([block.closest('.tp-card').dataset.request, block.dataset.part])
    const findBlock = (list, key) => list && [...list.querySelectorAll('.tp-reading')].find(block => blockKey(block) === key)
    function captureReading(list) {
      const parts = new Map()
      for (const block of list.querySelectorAll('.tp-reading')) {
        const pre = block.querySelector('pre')
        parts.set(blockKey(block), { open: block.querySelector('details').open, top: pre.scrollTop, left: pre.scrollLeft })
      }
      return { key: list.dataset.reading, top: list.scrollTop, bodyTop: list.querySelector?.('.tp-body')?.scrollTop ?? 0, parts }
    }

    function restoreReading(list, saved) {
      if (!saved) return
      for (const block of list.querySelectorAll('.tp-reading')) {
        const pos = saved.parts.get(blockKey(block))
        if (!pos) continue
        block.querySelector('details').open = pos.open
        const pre = block.querySelector('pre')
        pre.scrollTop = pos.top
        pre.scrollLeft = pos.left
      }
      if (list.dataset.reading === saved.key) {
        const body = list.querySelector?.('.tp-body')
        if (body) body.scrollTop = saved.bodyTop
        list.scrollTop = saved.top
      }
    }

    const CHOICE_CSS = `
    /* DSH 0.3: only the extra projection of a tool result, never the late user-question-reply. */
    [data-chat-flow-kind="question-reply"][data-chat-node-key^="22:answered-user-question"]{display:none!important}
    .tpc-root{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto}
    .tpc-mask{position:absolute;inset:0;background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 52%,transparent);backdrop-filter:blur(2px);animation:tpc-fade var(--ds-transition-duration,160ms) ease}
    .tpc-panel{position:relative;z-index:1;display:flex;flex-direction:column;width:min(1100px,94vw);height:auto;max-height:min(860px,88vh);overflow:hidden;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 94%,transparent);box-shadow:0 10px 32px rgba(0,0,0,.38);backdrop-filter:blur(12px);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;animation:tpc-in var(--ds-transition-duration,160ms) ease;outline:none}
    @keyframes tpc-fade{from{opacity:0}to{opacity:1}}
    @keyframes tpc-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
    @media (prefers-reduced-motion: reduce){.tpc-mask,.tpc-panel{animation:none}}
    .tpc-head{display:flex;align-items:flex-start;gap:14px;padding:11px 14px 11px 16px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 10%,transparent)}
    .tpc-head-text{min-width:0;flex:1}
    .tpc-head[data-fold]{cursor:pointer}
    .tpc-dock{display:flex;align-items:center;gap:10px;width:min(780px,calc(100% - 32px));margin:8px auto;flex:none;padding:8px 14px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,#8884);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 14%,var(--dsw-alias-bg-base,#17171a));color:var(--dsw-alias-label-primary,#eee);font:inherit;cursor:pointer}
    .tpc-dock span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
    .tpc-title{margin:0;font-size:15px;line-height:22px;font-weight:600}
    .tpc-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary,#b9b9c0);font-size:12.5px;line-height:18px;white-space:pre-wrap}
    .tpc-head-right{display:flex;align-items:center;gap:10px;flex:none}
    .tpc-time{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
    .tpc-time-over{color:var(--dsw-alias-state-warn-primary)}
    .tpc-close,.tpc-fold{width:28px;height:28px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-size:18px;line-height:1;cursor:pointer}
    .tpc-close:hover,.tpc-fold:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-body{flex:1;min-height:0;overflow:auto;padding:16px 22px 20px;display:flex;flex-direction:column;gap:20px;overscroll-behavior:contain}
    .tpc-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;position:sticky;top:-16px;z-index:2;padding:4px 0 8px;background:var(--dsw-alias-bg-layer-2)}
    .tpc-tools-label{font-size:12px;color:var(--dsw-alias-label-secondary);margin-right:2px}
    .tpc-chip{height:22px;padding:0 9px;border-radius:999px;border:none;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 22%,transparent);color:var(--dsw-alias-state-warn-primary,#e9a13b);font-size:11px;font-weight:600;cursor:pointer}
    .tpc-chip:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-chip-on{background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#e9a13b) 34%,transparent)}
    .tpc-spacer{flex:1}
    .tpc-remote{padding:8px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-state-warn-primary);font-size:12px;line-height:18px}
    .tpc-q{display:flex;flex-direction:column;gap:10px}
    .tpc-qkicker{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);text-transform:uppercase;letter-spacing:.04em}
    .tpc-qhead{display:flex;align-items:flex-start;gap:6px}
    .tpc-qtitle{font-size:14px;line-height:22px;font-weight:500;white-space:pre-wrap}
    .tpc-req{color:var(--dsw-alias-state-error-primary);font-weight:600}
    .tpc-qdetail{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;margin-top:-4px}
    .tpc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px}
    .tpc-list{display:flex;flex-direction:column;gap:10px}
    .tpc-cards-confirm{display:flex;gap:12px;flex-wrap:wrap}
    .tpc-cards-confirm .tpc-card{flex:1;min-width:160px}
    @media (max-width:760px){.tpc-grid{grid-template-columns:1fr}}
    .tpc-card{display:flex;flex-direction:column;min-width:0;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 3%,transparent);cursor:pointer;overflow:hidden;transition:border-color .12s,box-shadow .12s}
    .tpc-card:hover{border-color:var(--dsw-alias-label-tertiary,#9a9aa2)}
    .tpc-card:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}
    .tpc-card.tpc-on{border-color:var(--dsw-alias-button-info-fill,#3b82f6);box-shadow:inset 0 0 0 1px var(--dsw-alias-button-info-fill,#3b82f6);background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#3b82f6) 12%,transparent)}
    .tpc-card.tpc-flat .tpc-card-head{padding:12px}
    .tpc-frame-wrap{position:relative;display:flex;justify-content:center;background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l1);overflow:auto}
    .tpc-frame-wrap.tpc-frame-wide{justify-content:flex-start}
    .tpc-frame{display:block;flex:none;width:100%;height:320px;border:0;background:transparent}
    .tpc-frame-slow{position:absolute;left:12px;right:12px;bottom:12px;display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;box-shadow:var(--dsw-elevation-prominent)}
    .tpc-frame-open{position:absolute;top:8px;right:8px;width:28px;height:28px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);cursor:pointer;font-size:14px;line-height:1}
    .tpc-frame-open:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-card-head{display:flex;align-items:flex-start;gap:10px;padding:10px 12px}
    .tpc-card-text{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
    .tpc-card-label{font-size:13px;line-height:20px;font-weight:600;overflow-wrap:anywhere}
    .tpc-card-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
    .tpc-dot{flex:none;width:16px;height:16px;margin-top:3px;border:1.5px solid var(--dsw-alias-border-l2);border-radius:50%;display:inline-flex;align-items:center;justify-content:center}
    .tpc-card.tpc-check .tpc-dot{border-radius:4px}
    .tpc-on .tpc-dot{border-color:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-on .tpc-dot::after{content:'';width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-card.tpc-check.tpc-on .tpc-dot::after{width:10px;height:10px;border-radius:2px}
    .tpc-badge{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:4px;background:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-label-primary-foreground);font-size:11px;line-height:18px;align-self:flex-start}
    .tpc-note-btn{flex:none;height:22px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,#b9b9c0);font-size:11px;line-height:18px;cursor:pointer;white-space:nowrap}
    .tpc-note-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-note-btn.tpc-note-on{border-color:var(--dsw-alias-state-warn-primary,#e9a13b);color:var(--dsw-alias-state-warn-primary,#e9a13b)}
    .tpc-note{padding:0 12px 10px;cursor:default}
    .tpc-note-input{width:100%;box-sizing:border-box;min-height:44px;resize:vertical;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);color:var(--dsw-alias-label-primary,#e8e8ea);font:inherit;font-size:12px;line-height:18px}
    .tpc-note-input:focus-visible{outline:1px solid var(--dsw-alias-state-warn-primary,#e9a13b);outline-offset:-1px}
    .tpc-source{display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l1)}
    .tpc-source-note{padding:6px 12px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
    .tpc-src{margin:0;padding:10px 12px;max-height:260px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);white-space:pre-wrap;word-break:break-word}
    .tpc-kicker{font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-tertiary,#9a9aa2);letter-spacing:.02em}
    .tpc-ver{font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary);opacity:.7;margin-right:2px;font-variant-numeric:tabular-nums}
    .tpc-ver-head{font-size:11px;margin-right:6px}
    .tpc-num-list{display:flex;flex-direction:column;gap:6px}
    .tpc-num{border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 3%,transparent);overflow:hidden}
    .tpc-num-on{border-color:var(--dsw-alias-button-info-fill,#3b82f6);background:color-mix(in srgb,var(--dsw-alias-button-info-fill,#3b82f6) 12%,transparent)}
    .tpc-num-head{display:flex;align-items:flex-start;gap:12px;padding:10px 12px;border-radius:10px;cursor:pointer}
    .tpc-num-head:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-radio{flex:none;width:16px;height:16px;margin-top:3px;border-radius:50%;border:1.5px solid var(--dsw-alias-border-l2);display:inline-flex;align-items:center;justify-content:center}
    .tpc-radio-square{border-radius:4px}
    .tpc-radio-on{border-color:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-radio-on::after{content:'';width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-radio-square.tpc-radio-on::after{width:10px;height:10px;border-radius:2px}
    .tpc-num-index{flex:none;width:14px;text-align:right;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:22px;font-variant-numeric:tabular-nums}
    .tpc-num-text{flex:1;min-width:0}
    .tpc-num-label{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary,#e8e8ea)}
    .tpc-num-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
    .tpc-num-note{padding:0 12px 10px}
    .tpc-hint-text{margin:0 12px 10px;padding:7px 10px;border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 5%,transparent);border:1px dashed var(--dsw-alias-border-l2,rgba(255,255,255,.16));color:var(--dsw-alias-label-secondary,#b9b9c0);font-size:12px;line-height:18px}
    .tpc-other-bar{display:flex;align-items:center;gap:10px;height:40px;margin:0 16px 10px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent)}
    .tpc-other-ico{color:var(--dsw-alias-label-tertiary);font-size:13px}
    .tpc-other-field{flex:1;min-width:0;height:100%;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13.5px;outline:none}
    .tpc-other-field::placeholder{color:var(--dsw-alias-label-tertiary)}
    .tpc-other-bar:not(.tpc-ask-bar){height:auto;min-height:40px;padding-block:7px;box-sizing:border-box}
    textarea.tpc-other-field{resize:none;padding:0;margin:0;line-height:20px;height:20px;max-height:min(120px,20vh);overflow-y:auto}
    .tpc-btn-left{margin-left:10px}
    .tpc-btn-on{border-color:var(--dsw-alias-state-warn-primary,#e9a13b);color:var(--dsw-alias-state-warn-primary,#e9a13b)}
    .tpc-progress{display:flex;align-items:center;gap:2px}
    .tpc-panel .tpc-foot{flex-wrap:wrap}
    .tpc-panel:has(.tpc-num-list):not(:has(.tpc-grid)){width:min(760px,94vw)}
    .tpc-step{width:24px;height:24px;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#b9b9c0);border-radius:8px;cursor:pointer;font-size:15px;line-height:1}
    .tpc-step:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-step:disabled{opacity:.35;cursor:default}
    .tpc-step-text{min-width:40px;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
    .tpc-result-body{justify-content:flex-start;gap:8px}
    .tpc-result-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 3%,transparent);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14))}
    .tpc-result-mark{width:22px;text-align:center;font-size:15px;color:var(--dsw-alias-label-tertiary)}
    .tpc-result-ok .tpc-result-mark{color:var(--dsw-alias-state-success-primary)}
    .tpc-result-bad .tpc-result-mark{color:var(--dsw-alias-state-error-primary)}
    .tpc-result-text{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
    .tpc-fill{width:100%;box-sizing:border-box;min-height:84px;resize:vertical;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);color:var(--dsw-alias-label-primary,#e8e8ea);font:inherit;font-size:13px;line-height:20px}
    .tpc-fill:focus-visible{outline:1px solid var(--dsw-alias-state-warn-primary,#e9a13b);outline-offset:-1px}
    .tpc-foot{display:flex;align-items:center;gap:10px;padding:10px 16px 12px;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 98%,transparent)}
    .tpc-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
    .tpc-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .tpc-btn{height:26px;padding:0 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:var(--dsw-alias-label-primary,#e8e8ea);font-size:12.5px;line-height:18px;cursor:pointer;white-space:nowrap}
    .tpc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-btn:disabled{opacity:.4;cursor:default}
    .tpc-primary{height:30px;padding:0 16px;border:none;border-radius:8px;background:var(--dsw-alias-button-info-fill,#3b82f6);color:#fff;font-size:12.5px;font-weight:600}
    .tpc-primary:hover:not(:disabled){filter:brightness(1.08);background:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:1001;padding:8px 14px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 98%,transparent);color:var(--dsw-alias-label-primary,#e8e8ea);font-size:12.5px;line-height:18px;box-shadow:0 14px 30px rgba(0,0,0,.5);pointer-events:none;backdrop-filter:blur(12px)}
    .tpc-min{width:28px;height:28px;border:none;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-secondary);font-size:16px;line-height:1;cursor:pointer}
    .tpc-min:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-row{display:flex;align-items:center;gap:6px;min-width:0;height:calc(24px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px))}
    @media (hover:hover){.tpc-row:hover{color:var(--dsw-alias-label-secondary)}}
    .tpc-row-icon{flex:none;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;color:inherit}
    .tpc-row-label{flex:none;color:inherit}
    .tpc-row-sep{flex:none;color:inherit;opacity:.75}
    .tpc-row-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
    .tpc-row-note{flex:none;color:var(--dsw-alias-label-tertiary);font-size:12px}
    .tpc-row-clickable{cursor:pointer}
    button.tpc-history-row{border:0;background:transparent;padding:0;width:100%;text-align:left;font-family:inherit;cursor:pointer}
    .tpc-history-row .tpc-row-title{flex:1}
    .tpc-history-body{margin:6px 0 10px;padding:0 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;font-size:var(--dsh-content-font-size,14px);color:var(--dsw-alias-label-primary);line-height:1.6;overflow-wrap:anywhere;white-space:pre-wrap;user-select:text}
    .tpc-history-body>div{padding:10px 0}
    .tpc-history-body>div+div{border-top:1px solid var(--dsw-alias-border-l2)}
    .tpc-history-caption{color:var(--dsw-alias-label-secondary);font-size:.93em}
    .tpc-history-error{color:var(--dsw-alias-state-error-primary)}
    .tpc-row[data-mode="quiz"] .tpc-row-icon{color:var(--dsw-alias-state-business-primary)}
    .tpc-pill{pointer-events:auto;cursor:pointer;position:fixed;right:18px;bottom:104px;z-index:999;display:flex;align-items:center;gap:8px;max-width:min(320px,calc(100vw - 36px));padding:8px 10px 8px 12px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:color-mix(in srgb,var(--dsw-alias-bg-base,#17171a) 94%,transparent);box-shadow:0 10px 32px rgba(0,0,0,.38);color:var(--dsw-alias-label-primary,#e8e8ea);font-size:12px;line-height:18px;box-sizing:border-box;backdrop-filter:blur(12px)}
    .tpc-pill-icon{flex:none;display:inline-flex;align-items:center;color:var(--dsw-alias-state-business-primary)}
    .tpc-pill-text{min-width:0;display:flex;flex-direction:column}
    .tpc-pill{touch-action:none;user-select:none;cursor:grab}
    .tpc-pill[data-dragging]{cursor:grabbing}
    .tpc-pill button{cursor:pointer}
    .tpc-pill-label{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:14px}
    .tpc-pill-title{max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .tpc-pill-actions{flex:none;display:flex;align-items:center;gap:6px;margin-left:2px}
    `

    const CHOICE_SETTINGS_CSS = `
    .tpc-set{display:flex;flex-direction:column;gap:16px;max-width:760px;padding:4px 0 24px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
    .tpc-set-sec{display:flex;flex-direction:column;gap:10px;min-width:0}
    .tpc-set> :not(:first-child){border-top:1px solid var(--dsw-alias-border-l2);padding-top:16px}
    .tpc-set-h{font-weight:600;font-size:14px;color:var(--dsw-alias-label-primary)}
    .tpc-set summary{cursor:pointer;padding-block:3px}
    .tpc-set details[open] summary{margin-bottom:10px}
    .tpc-set details[open] summary span{display:none}
    .tpc-set summary span{margin-inline-start:10px;font-weight:400}
    .tpc-set .tpc-set-btn,.tpc-set .tpc-set-in{min-height:32px;max-width:100%}
    .tpc-set input[type=checkbox]{accent-color:var(--dsw-alias-button-info-fill)}
    .tpc-set .tpc-set-status{overflow-wrap:anywhere}
    .tpc-set-note{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
    .tpc-set-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .tpc-set-label{min-width:132px;color:var(--dsw-alias-label-secondary)}
    .tpc-set-in{height:26px;padding:0 8px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-label-primary,#e8e8ea) 6%,transparent);color:var(--dsw-alias-label-primary,#e8e8ea);font:inherit;font-size:12.5px}
    .tpc-set-in-num{width:120px}
    .tpc-set-in-wide{width:260px}
    .tpc-set-btn{height:26px;padding:0 12px;border-radius:var(--dsw-radius-sm);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:var(--dsw-alias-label-primary,#e8e8ea);font-size:12.5px;line-height:18px;cursor:pointer}
    .tpc-set-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
    .tpc-set-btn:disabled{opacity:.5;cursor:default}
    .tpc-set-primary{border-color:var(--dsw-alias-button-info-fill,#3b82f6);color:var(--dsw-alias-button-info-fill,#3b82f6)}
    .tpc-set-status{font-size:12px;line-height:18px}
    .tpc-set-ok{color:var(--dsw-alias-state-success-primary,var(--dsw-alias-label-secondary))}
    .tpc-set-err{color:var(--dsw-alias-state-error-primary)}
    .tpc-set-ev{display:inline-flex;align-items:center;gap:5px;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary,#b9b9c0)}
    .tpc-set-ev[data-disabled="true"]{opacity:.45;cursor:not-allowed}
    .tpc-set-ev input{margin:0;accent-color:var(--dsw-alias-button-info-fill,#3b82f6)}
    `

    // ============================================================================
    // 可视化选项（原 dsh-visual-option 能力的 DOM 重写）
    //
    // 只保留数据契约与外观规格；交互层是手写 DOM，不依赖 React 组件状态。
    // 数据端：/api/dsh-top-pending/choice/{pending,answer,hold,source,settings,selftest}
    // 挂载：弹窗/胶囊/吐司直接挂 body；设置页与转录行由 React 薄壳提供容器。
    // ============================================================================

    const CHOICE_API = '/api/dsh-top-pending/choice'
    const CHOICE_STYLE_ID = 'dsh-top-pending-choice-style'
    const CHOICE_ROOT_ID = 'dsh-top-pending-choice-root'
    const CHOICE_PILL_ID = 'dsh-top-pending-choice-pill'
    const CHOICE_TOAST_ID = 'dsh-top-pending-choice-toast'
    const CHOICE_POLL_MS = 1000
    const CHOICE_FRAME_SLOW_MS = 6000
    const CHOICE_TOAST_MS = 2600
    const CHOICE_PREFS_KEY = 'dsh-top-pending:choice-prefs'
    const CHOICE_WIDTHS = ['auto', '768', '390']

    const CHOICE_ZH = {
      defaultTitle: '请选择',
      requiredHint: '请先完成必填项',
      submit: '提交',
      submitting: '提交中…',
      cancel: '放弃作答',
      dragHint: '拖动调整位置，点击展开',
      guide: '其他、填空和备注中，回车换行。跳过只影响本题，末题仍需提交。最小化保留草稿；放弃作答会结束整组。问本题只发送反问，不提交答案；同一会话 10 分钟内重发相同题组可恢复草稿，刷新后失效。原生提问只显示支持的操作。',
      close: '关闭',
      minimize: '最小化', fold: '收起到对话顶部',
      restore: '展开',
      seatKicker: '等待你的回答',
      modeAsk: '选择',
      modeMulti: '多选',
      modeConfirm: '确认',
      modeFill: '填空',
      modeQuiz: '测验',
      rowSep: '：',
      rowCancelled: '已取消',
      rowTimeout: '已超时',
      rowAnswered: '已回答', rowAsked: '已反问', rowFailed: '失败', rowDone: '已结束',
      rowConflict: '当时已有一个问题等待回答，这次没有发出新问题。',
      rowSkipped: '已跳过', rowEmpty: '未填写', rowMissing: '未保留回答内容', rowHints: '查看过提示', rowNote: '备注', rowScore: '得分',
      settingsTab: '待处理面板',
      panelTitle: '顶部待处理面板', panelHint: '审批、提问和计划确认显示在对话顶部。收起后，点待处理条即可展开。',
      panelExpand: '新请求自动展开', panelScope: '本浏览器 · 下次请求生效',
      notifyTitle: '通知与铃声', notifyHint: '更改立即生效。Windows 弹窗在页面关闭后仍可接收；浏览器通知需要保持页面打开。',
      prefsHint: '本浏览器自动保存，供独立弹窗和对话记录使用。',
      settingsTest: '交互测试', settingsSingle: '单选', settingsBatch: '多题联测',
      settingsTestHint: '在当前会话发起一次真实请求，答完即结束。',
      settingsParams: '高级设置', settingsSave: '保存高级设置',
      settingsTimeout: '等待上限（分钟）', settingsInlineBytes: '内联容量（KiB）',
      bounds: '仅本区需要保存。等待上限为 5 秒至 60 分钟，单个内联预览为 1–1024 KiB。',
      phpHelp: '留空只显示 PHP 源码。填写 auto 自动查找 PHP，也可指定可执行文件路径。',
      invalidUnits: '请检查等待时间和容量，不能留空或超出上方范围。',
      saving: '保存中…', testing: '正在发起…', unsaved: '有未保存的更改',
      settingsPhp: 'PHP 可执行文件',
      settingsPrefs: '独立式交互',
      settingsWidth: '默认预览宽度',
      settingsIcons: '对话里显示模式图标',
      settingsSaved: '已保存',
      settingsFailed: '失败',
      settingsLoadFailed: '读取设置失败',
      settingsSent: '已发送，去会话里查看',
      settingsNoSession: '先打开一个会话',
      previewWidth: '预览宽度',
      widthAuto: '适应',
      refreshAll: '刷新预览',
      openTab: '在新标签页打开',
      frameSlow: '预览加载较慢；该页面可能禁止被嵌入。',
      sourceLoading: '读取源码…',
      sourceFailed: '读取源码失败。',
      sourceNotExecuted: '源码预览（PHP 未执行）',
      phpExecuted: 'PHP 已执行',
      answeredElsewhere: '已在其他窗口回答',
      answerFailed: '提交失败，请重试',
      timeLeft: '剩余 {time}',
      expired: '等待已结束',
      note: '备注',
      hintLabel: '提示',
      ask: '问本题', resumeDraft: '恢复草稿',
      askPlaceholder: '问一句，先不选…',
      askSend: '发送并暂存草稿',
      askEmpty: '先写一句再发送',
      addNote: '＋ 备注',
      notePlaceholder: '可选备注，会一并返回给模型',
      fillPlaceholder: '输入你的回答',
      otherTitle: '其他',
      otherPlaceholder: '不在上面？写在这里',
      skip: '跳过本题',
      skipUndo: '撤销跳过',
      next: '下一题',
      prev: '上一题',
      finish: '完成',
      otherHint: '输入你的答案（其他）',
      resultKicker: '测验结果',
      resultTitle: '答对 {score} / {total}',
      resultNote: '只显示对错，不显示正确答案。',
      remotePreview: '本地页面预览只在本机打开 GUI 时可加载。',
      previewTitle: '页面预览',
    }

    const CHOICE_EN = {
      defaultTitle: 'Choose',
      requiredHint: 'Complete the required questions first.',
      submit: 'Submit',
      submitting: 'Submitting…',
      cancel: 'Discard answers',
      dragHint: 'Drag to move, click to expand',
      guide: 'Enter inserts a line break in answers and notes. Skip affects one question; submit explicitly. Minimize keeps drafts. Discard or send a question to end the batch without submitting answers. Native questions show supported actions only.',
      close: 'Close',
      minimize: 'Minimize', fold: 'Collapse to conversation header',
      restore: 'Open',
      seatKicker: 'Waiting for your answer',
      modeAsk: 'Choice',
      modeMulti: 'Multi-select',
      modeConfirm: 'Confirm',
      modeFill: 'Fill in',
      modeQuiz: 'Quiz',
      rowSep: ': ',
      rowCancelled: 'cancelled',
      rowTimeout: 'timed out',
      rowAnswered: 'answered', rowAsked: 'asked back', rowFailed: 'failed', rowDone: 'finished',
      rowConflict: 'Another question was awaiting an answer. This request was not sent.',
      rowSkipped: 'Skipped', rowEmpty: 'Blank', rowMissing: 'No answer retained', rowHints: 'Hints used', rowNote: 'Note', rowScore: 'Score',
      settingsTab: 'Top Pending',
      panelTitle: 'Top Pending', panelHint: 'Approvals, questions and plan reviews appear above chat. Select the collapsed bar to reopen it.',
      panelExpand: 'Expand new requests', panelScope: 'This browser · from the next request',
      notifyTitle: 'Notifications and sound', notifyHint: 'Changes apply immediately. Windows notifications work with the page closed. Browser notifications need an open page.',
      prefsHint: 'Saved automatically in this browser for dialogs and chat history.',
      settingsTest: 'Test a dialog', settingsSingle: 'Single choice', settingsBatch: 'Multiple questions',
      settingsTestHint: 'Fires a real request in the session you have open; it settles as soon as you answer',
      settingsParams: 'Advanced settings', settingsSave: 'Save advanced settings',
      settingsTimeout: 'Wait limit (minutes)', settingsInlineBytes: 'Inline limit (KiB)',
      bounds: 'Only this section requires saving. Wait: 5 seconds to 60 minutes. Each inline preview: 1–1024 KiB.',
      phpHelp: 'Leave blank to show PHP source only. Enter auto to detect PHP or specify an executable path.',
      invalidUnits: 'Enter a time and size within the ranges above.',
      saving: 'Saving…', testing: 'Sending…', unsaved: 'Unsaved changes',
      settingsPhp: 'PHP executable',
      settingsPrefs: 'Standalone interactions',
      settingsWidth: 'Default preview width',
      settingsIcons: 'Show mode icons in chat',
      settingsSaved: 'Saved',
      settingsFailed: 'Failed',
      settingsLoadFailed: 'Could not read settings',
      settingsSent: 'Sent — check the session',
      settingsNoSession: 'Open a session first',
      previewWidth: 'Preview width',
      widthAuto: 'Fit',
      refreshAll: 'Refresh previews',
      openTab: 'Open in new tab',
      frameSlow: 'The preview is slow to load; this page may block embedding.',
      sourceLoading: 'Loading source…',
      sourceFailed: 'Could not load the source.',
      sourceNotExecuted: 'Source preview (PHP not executed)',
      phpExecuted: 'PHP executed',
      answeredElsewhere: 'Answered in another window',
      answerFailed: 'Submit failed. Try again.',
      timeLeft: '{time} left',
      expired: 'Wait is over',
      note: 'Note',
      hintLabel: 'Hint',
      ask: 'Ask',
      askPlaceholder: 'Ask a question first…',
      askSend: 'Send and keep draft', resumeDraft: 'Restore draft',
      askEmpty: 'Write a question first',
      addNote: '+ Note',
      notePlaceholder: 'Optional note, returned with your answer',
      fillPlaceholder: 'Type your answer',
      otherTitle: 'Other',
      otherPlaceholder: 'Something else? Type it here',
      skip: 'Skip question',
      skipUndo: 'Unskip',
      next: 'Next',
      prev: 'Back',
      finish: 'Done',
      otherHint: 'Type your own answer',
      resultKicker: 'Quiz result',
      resultTitle: '{score} / {total} correct',
      resultNote: 'Right or wrong only — correct answers stay hidden.',
      remotePreview: 'Local previews only load when the GUI is opened on this host.',
      previewTitle: 'Page preview',
    }

    function choiceIsZh() {
      try {
        const lang = (document.documentElement.lang || navigator.language || '').toLowerCase()
        return lang.startsWith('zh')
      } catch {
        return true
      }
    }

    function choiceText(key, vars) {
      const dict = choiceIsZh() ? CHOICE_ZH : CHOICE_EN
      let text = dict[key] ?? key
      if (vars && typeof vars === 'object') {
        for (const [name, value] of Object.entries(vars)) text = text.split('{' + name + '}').join(String(value))
      }
      return text
    }

    function choiceLoadPrefs() {
      try {
        const raw = JSON.parse(window.localStorage.getItem(CHOICE_PREFS_KEY) || '{}')
        return {
          width: CHOICE_WIDTHS.includes(raw.width) ? raw.width : 'auto',
          icons: raw.icons !== false,
          expand: raw.expand !== false,
          pill: Number.isFinite(raw.pill?.x) && Number.isFinite(raw.pill?.y) ? raw.pill : null,
        }
      } catch {
        return { width: 'auto', icons: true, expand: true }
      }
    }

    function choiceSavePrefs(patch) {
      try {
        window.localStorage.setItem(CHOICE_PREFS_KEY, JSON.stringify({ ...CHOICE_PREFS, ...patch }))
      } catch {
        /* localStorage 不可用时只影响持久化 */
      }
      Object.assign(CHOICE_PREFS, patch)
    }

    const CHOICE_PREFS = choiceLoadPrefs()

    function panelState(previous, items, collapsed, expand) {
      const keys = new Set(items.map(i => JSON.stringify([i.sessionId, i.kind, i.pending.key ?? i.pending.callId])))
      const fresh = [...keys].some(key => !previous.has(key))
      return { keys, collapsed: fresh ? !expand : collapsed }
    }

    // 以毫秒和字节往返，旧配置即使不是整分钟或整 KiB 也不丢精度。
    const settingsDraft = config => ({ timeoutMs: String(config.timeoutMs / 60000),
      maxInlineBytes: String(config.maxInlineBytes / 1024), phpBinary: String(config.phpBinary ?? '') })
    function settingsPayload(draft) {
      const timeoutMs = Math.round(Number(draft.timeoutMs) * 60000)
      const maxInlineBytes = Math.round(Number(draft.maxInlineBytes) * 1024)
      if (!(timeoutMs >= 5000 && timeoutMs <= 3600000 && maxInlineBytes >= 1024 && maxInlineBytes <= 1048576)) return null
      return { confirm: true, timeoutMs, maxInlineBytes, phpBinary: draft.phpBinary }
    }

    /** 小工具：构建一个 DOM 节点；`text` 走 textContent，避免把用户文本当 HTML。 */
    function choiceEl(tag, props, ...children) {
      const node = document.createElement(tag)
      if (props !== undefined && props !== null) {
        for (const [key, value] of Object.entries(props)) {
          if (value === undefined || value === null || value === false) continue
          if (key === 'class') node.className = value
          else if (key === 'text') node.textContent = value
          else if (key === 'dataset') Object.assign(node.dataset, value)
          else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value)
          else if (key === 'style') node.setAttribute('style', value)
          else node.setAttribute(key, value === true ? '' : String(value))
        }
      }
      for (const child of children.flat(Infinity)) {
        if (child === undefined || child === null || child === false) continue
        node.append(child instanceof Node ? child : document.createTextNode(String(child)))
      }
      return node
    }

    function choiceFormatRemaining(totalSeconds) {
      const seconds = Math.max(0, Math.floor(totalSeconds))
      const minutes = Math.floor(seconds / 60)
      const rest = seconds % 60
      return minutes > 0 ? `${minutes}:${String(rest).padStart(2, '0')}` : `${rest}s`
    }

    function choiceIsLoopbackHost() {
      try {
        const host = window.location.hostname
        return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1'
      } catch {
        return false
      }
    }

    function choiceInitialDraft(view) {
      const draft = {}
      for (const question of view.questions) {
        draft[question.id] = { selected: [], custom: '', notes: {}, hints: {}, skipped: false }
      }
      return draft
    }

    function choiceMissingRequired(view, draft) {
      for (const question of view.questions) {
        if (!question.required) continue
        const answer = draft[question.id]
        if (!answer) return true
        if (answer.skipped === true) continue
        if (question.mode === 'fill') {
          if (!answer.custom.trim()) return true
        } else if (answer.selected.length === 0 && !String(answer.custom || '').trim()) {
          return true
        }
      }
      return false
    }

    /** 与 host 的 validateAnswers 对齐：跳过 → 空 selected + skipped；空自定义不发送。 */
    function choiceBuildAnswers(view, draft) {
      return view.questions.map((question) => {
        const answer = draft[question.id] || { selected: [], custom: '', notes: {}, skipped: false }
        if (answer.skipped === true) return { id: question.id, selected: [], skipped: true }
        if (question.mode === 'fill') return { id: question.id, selected: [], custom: answer.custom.trim() }
        const notes = Object.keys(answer.notes || {})
          .map((label) => ({ label, note: String(answer.notes[label] || '').trim() }))
          .filter((entry) => entry.note !== '')
        const hints = Object.keys(answer.hints || {}).filter((label) => answer.hints[label] === true)
        return {
          id: question.id,
          selected: [...answer.selected],
          ...(String(answer.custom || '').trim() !== '' ? { custom: answer.custom.trim() } : {}),
          ...(hints.length > 0 ? { hints } : {}),
          ...(notes.length > 0 ? { notes } : {}),
        }
      })
    }

    /** args 可能是懒读取视图（PartialArguments）：优先 value()/text()。 */
    function choiceReadArgs(args) {
      if (!args || typeof args !== 'object') return {}
      const read = (key) => {
        if (typeof args.value === 'function') {
          let value
          try {
            value = args.value(key)
          } catch {
            value = undefined
          }
          if (value !== undefined) return value
          if (typeof args.text === 'function') {
            try {
              return args.text(key)
            } catch {
              return undefined
            }
          }
          return undefined
        }
        return args[key]
      }
      return { title: read('title'), questions: read('questions'), test: read('test') }
    }

    // 只读取本次工具结果。旧版本没有结构化答案，保留原文而不猜测分隔符。
    function choiceHistory(block) {
      const args = choiceReadArgs(block.args)
      const meta = block.meta ?? {}
      const text = value => typeof value === 'string' ? value : ''
      const strings = list => Array.isArray(list) ? list.map(text).filter(Boolean) : []
      const output = Array.isArray(block.content) ? block.content.filter(c => c?.type === 'text').map(c => text(c.text)).join('\n') : ''
      const failed = !!(block.isError || block.error)
      const answers = !failed && meta.status === 'answered' && Array.isArray(meta.answers) ? meta.answers : []
      const ids = new Set()
      const byId = new Map(answers.filter(a => typeof a?.id === 'string').map(a => [a.id, a]))
      const questions = Array.isArray(args.questions) ? args.questions : []
      const rows = questions.map((q, index) => {
        let n = index + 1
        while (ids.has(`q${n}`)) n++
        const id = text(q?.id).trim() || `q${n}`
        ids.add(id)
        const a = byId.get(id)
        if (a) byId.delete(id)
        const row = { question: text(q?.question) || id, answer: '', extra: [] }
        if (!a) return row
        row.answer = a.skipped ? choiceText('rowSkipped') : [...strings(a.selected), text(a.custom)].filter(Boolean).join('\n') || choiceText('rowEmpty')
        for (const note of Array.isArray(a.notes) ? a.notes : []) {
          if (text(note?.note)) row.extra.push(`${choiceText('rowNote')} · ${text(note.label)}: ${note.note}`)
        }
        const hints = strings(a.hints)
        if (hints.length) row.extra.push(`${choiceText('rowHints')}: ${hints.join(', ')}`)
        return row
      })
      const status = failed ? 'rowFailed' : ({ answered: 'rowAnswered', asked: 'rowAsked', cancelled: 'rowCancelled', timeout: 'rowTimeout' })[meta.status] || 'rowDone'
      const complete = answers.length && !byId.size && rows.length === answers.length && rows.every(r => r.answer)
      let detail = ''
      if (failed) {
        detail = output || text(block.error?.reason) || text(block.error?.code) || choiceText(status)
        if (detail.includes('another choice is already waiting')) detail = choiceText('rowConflict') + '\n' + detail
      }
      else if (meta.status === 'asked') detail = text(meta.question) || output
      else if (!complete && !['cancelled', 'timeout'].includes(meta.status)) detail = output || text(meta.summary) || choiceText('rowMissing')
      if (!failed && meta.score && Number.isInteger(meta.score.correct) && Number.isInteger(meta.score.total)) {
        detail = [detail, `${choiceText('rowScore')}: ${meta.score.correct}/${meta.score.total}`].filter(Boolean).join('\n')
      }
      return { rows, failed, detail: detail || (!rows.length ? choiceText(status) : ''),
        title: text(args.title) || rows[0]?.question || '', mode: choiceModeOf(args),
        badge: (complete ? `${answers.filter(a => !a.skipped).length}/${rows.length} ` : '') + choiceText(status) }
    }

    function ChoiceHistory({ block, useDisclosure }) {
      const { expanded, toggle } = useDisclosure()
      const record = React.useMemo(() => choiceHistory(block), [block])
      return h('div', null,
        h('button', { type: 'button', className: 'tpc-row tpc-history-row', 'aria-expanded': expanded, onClick: toggle },
          h('span', { 'aria-hidden': true }, expanded ? '▾' : '▸'),
          CHOICE_PREFS.icons && h('span', { className: 'tpc-row-icon', 'aria-hidden': true, dangerouslySetInnerHTML: { __html: choiceModeIconSvg(record.mode) } }),
          h('span', { className: 'tpc-row-label' }, choiceText(CHOICE_MODE_LABEL[record.mode])),
          h('span', { className: 'tpc-row-title' }, record.title),
          h('span', { className: record.failed ? 'tpc-history-error' : 'tpc-row-note' }, record.badge)),
        expanded && h('div', { className: 'tpc-history-body' },
          record.failed && h('div', { className: 'tpc-history-error' }, record.detail),
          record.rows.map((r, i) => h('div', { key: i }, h('div', { className: 'tpc-history-caption' }, r.question),
            r.answer && h('div', null, r.answer), r.extra.map((line, j) => h('div', { key: j, className: 'tpc-history-caption' }, line)))),
          !record.failed && record.detail && h('div', null, record.detail)))
    }

    function choiceModeOf(args) {
      if (args && args.test === true) return 'quiz'
      const questions = args && Array.isArray(args.questions) ? args.questions : []
      const first = questions[0] || {}
      if (first.mode === 'multi' || (first.mode !== 'fill' && first.mode !== 'confirm' && first.multiSelect === true)) {
        return 'multi'
      }
      if (first.mode === 'confirm') return 'confirm'
      if (first.mode === 'fill') return 'fill'
      return 'ask'
    }

    const CHOICE_MODE_LABEL = {
      ask: 'modeAsk',
      multi: 'modeMulti',
      confirm: 'modeConfirm',
      fill: 'modeFill',
      quiz: 'modeQuiz',
    }

    /** 转录行图标：五种模式各一组 SVG 子节点（用 innerHTML 拼，内容固定可控）。 */
    function choiceModeIconSvg(mode) {
      const paths = {
        ask: '<circle cx="8" cy="8" r="6.2"/><path d="M6.3 6.1a1.8 1.8 0 1 1 2.55 1.66c-.55.24-.9.72-.9 1.33v.3"/><path d="M7.95 11.5h.1"/>',
        multi: '<rect x="2.4" y="2.6" width="3.4" height="3.4" rx="1"/><rect x="2.4" y="9.9" width="3.4" height="3.4" rx="1"/><path d="M3.4 4.3l.9.9 1.4-1.7"/><path d="M8.2 4.3h5.4"/><path d="M8.2 11.6h5.4"/>',
        confirm: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="3"/><path d="M5.3 8.2l1.9 1.9 3.6-3.9"/>',
        fill: '<rect x="1.9" y="3.2" width="12.2" height="9.6" rx="2"/><path d="M4.4 6.4h7.2"/><path d="M4.4 9.6h4.4"/>',
        quiz: '<rect x="2.1" y="2.1" width="8" height="8" rx="1.8"/><rect x="5.4" y="5.4" width="8" height="8" rx="1.8"/>',
      }
      return (
        '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        (paths[mode] || paths.ask) +
        '</svg>'
      )
    }

    /** 请求视图里的题型（测验优先，其次第一题）。 */
    /**
     * 页面通知决策（纯函数）：
     * - 前台（可见且聚焦）：只响提示音，不弹系统通知；
     * - 后台 + browser 模式：发浏览器通知；
     * - 后台 + windows 模式：页面不发，宿主 toast 负责；
     * - 其他窗口刚提示过（1.5s 内）：本轮不响。
     */
    function notifyActionOf({ mode, visible, focused, recentlyNoticed }) {
      if (mode === 'off') return 'none'
      if (recentlyNoticed === true) return 'none'
      if (visible === true && focused === true) return 'chime'
      if (mode === 'browser') return 'browser'
      return 'none'
    }

    function choiceModeOfView(view) {
      if (!view) return 'ask'
      return choiceModeOf({ test: view.test === true, questions: view.questions })
    }

    /**
     * 可视化选项的 DOM 实现。
     *
     * 状态只有一份：state.view 是 host 推来的请求快照，state.draft 是用户作答。
     * 渲染是「全量重建 + 预览节点缓存」——输入焦点与选区在重建前后保存恢复，
     * iframe/source 节点按 key 复用，所以勾选、切换题目不会让预览重新加载。
     */
    function nativeChoice(item) {
      const p = item.pending
      return {
        id: 'native:' + readingKey(item), sessionId: item.sessionId, native: p,
        title: item.title, expiresAt: null,
        questions: p.questions.map((q, i) => ({
          id: `native-${i}`, header: q.header, question: q.question, detail: q.detail,
          mode: !q.options?.length ? 'fill' : q.multiSelect ? 'multi' : 'single', required: true,
          options: (q.options || []).map(({ label, description }) => ({ label, description })),
        })),
      }
    }

    function createChoiceModule(ctx, onToolChange) {
      let nativeView = null, pollId = 0, pausedDraft, draftTimer
      // 反问不发送答案。只允许当前标签页、当前会话、相同题组显式恢复。
      const batchKey = view => JSON.stringify([sessionId, view.test, view.questions.map(q =>
        [q.id, q.mode, q.question, q.detail, q.options.map(o => [o.label, o.description])])])
      const forgetDraft = () => { clearTimeout(draftTimer); pausedDraft = undefined }
      // 同一请求也可能经 IM 的纯文字通道投递；网页以带预览的请求为先。
      function syncNative(item) {
        handleSessionChange()
        if (item?.sessionId !== sessionId) item = null
        if (nativeView?.native === item?.pending) return
        nativeView = item ? nativeChoice(item) : null
        if (state.view?.native && state.view.native !== nativeView?.native) accept(null)
        if (nativeView) void tick()
      }
      const state = {
        view: null,
        draft: {},
        step: 0,
        minimized: false,
        submitting: false,
        error: '',
        notice: '',
        result: null,
        openOther: {},
        noteOpen: {},
        askOpen: false,
        askValue: '',
        width: CHOICE_PREFS.width,
        reload: 0,
        now: Date.now(),
        offset: 0,
        toolName: 'let_user_choose',
      }

      let dialogRoot = null
      let pillRoot = null
      let toastRoot = null
      let styleEl = null
      let teardown = null
      let pollTimer = null
      let clockTimer = null
      let noticeTimer = null
      let disposed = false
      let sessionId = null
      let unsubscribeSession = null
      let holdSent = false
      let renderQueued = false
      const frameCache = new Map()
      const sourceCache = new Map()

      // ---------- 会话 ----------
      function readSessionId() {
        try {
          const current = ctx.uiSession?.adapter?.current
          const snapshot = current?.getSnapshot?.()
          if (snapshot && typeof snapshot.key === 'string' && snapshot.key !== '') return snapshot.key
        } catch {
          /* 老宿主没有这个入口 */
        }
        try {
          const el = document.querySelector('[data-conversation-session]')
          const id = el?.dataset?.conversationSession
          return typeof id === 'string' && id !== '' ? id : null
        } catch {
          return null
        }
      }

      function handleSessionChange() {
        const next = readSessionId()
        if (next === sessionId) return
        sessionId = next
        forgetDraft()
        nativeView = null
        pollId++
        schedulePoll()
        holdSent = false
        state.view = null
        state.draft = {}
        state.result = null
        state.minimized = false
        state.submitting = false
        state.error = ''
        scheduleRender()
      }

      // ---------- DOM 容器 ----------
      function ensureDom() {
        if (styleEl === null) {
          styleEl = document.createElement('style')
          styleEl.id = CHOICE_STYLE_ID
          styleEl.textContent = CHOICE_CSS + '\n' + CHOICE_SETTINGS_CSS
          document.head.append(styleEl)
        }
        if (dialogRoot === null || !dialogRoot.isConnected) {
          dialogRoot = document.getElementById(CHOICE_ROOT_ID) ?? document.createElement('div')
          dialogRoot.id = CHOICE_ROOT_ID
          document.body.append(dialogRoot)
        }
        if (pillRoot === null || !pillRoot.isConnected) {
          pillRoot = document.getElementById(CHOICE_PILL_ID) ?? document.createElement('div')
          pillRoot.id = CHOICE_PILL_ID
          pillRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:999;display:none'
          document.body.append(pillRoot)
        }
        if (toastRoot === null || !toastRoot.isConnected) {
          toastRoot = document.getElementById(CHOICE_TOAST_ID) ?? document.createElement('div')
          toastRoot.id = CHOICE_TOAST_ID
          toastRoot.style.cssText = 'position:fixed;inset:auto 0 0 0;pointer-events:none;z-index:1001;display:flex;justify-content:center;padding-bottom:28px'
          document.body.append(toastRoot)
        }
      }

      // ---------- 渲染调度 ----------
      function scheduleRender() {
        if (renderQueued || disposed) return
        renderQueued = true
        queueMicrotask(() => {
          renderQueued = false
          render()
        })
      }

      function focusKeyOf(el) {
        try {
          if (!(el instanceof HTMLElement)) return null
          const key = el.dataset?.fk
          return typeof key === 'string' && key !== '' ? key : null
        } catch {
          return null
        }
      }

      function saveFocus() {
        const active = document.activeElement
        const key = focusKeyOf(active)
        if (key === null) return null
        let selection = null
        try {
          if (typeof active.selectionStart === 'number') {
            selection = { start: active.selectionStart, end: active.selectionEnd }
          }
        } catch {
          selection = null
        }
        return { key, selection }
      }

      function restoreFocus(saved) {
        if (saved === null) return
        try {
          const target = dialogRoot?.querySelector(`[data-fk="${CSS.escape(saved.key)}"]`)
          if (!target) return
          target.focus({ preventScroll: true })
          if (saved.selection !== null && typeof target.setSelectionRange === 'function') {
            target.setSelectionRange(saved.selection.start, saved.selection.end)
          }
        } catch {
          /* 元素已不在或不可聚焦 */
        }
      }

      let dock = null
      function mountDock() {
        const scroll = document.querySelector('[data-conversation-region="chat"] [data-conversation-scroll]')
        return !!(dock && scroll && placePanelBeforeScroll(dock, scroll))
      }

      function render() {
        if (disposed) return
        ensureDom()
        const view = state.view
        dock?.remove()
        dock = null
        if (!view) {
          dialogRoot.replaceChildren()
          pillRoot.style.display = 'none'
          pillRoot.replaceChildren()
          return
        }
        if (state.minimized) {
          dialogRoot.replaceChildren()
          if (state.docked) {
            dock = choiceEl('button', { type: 'button', class: 'tpc-dock', 'aria-expanded': 'false', onclick: restore },
              '⏳', choiceEl('span', { text: view.title || view.questions[state.step]?.question }), '▸')
            if (mountDock()) {
              pillRoot.style.display = 'none'
              pillRoot.replaceChildren()
              return
            }
            dock = null
          }
          renderPill(view)
          return
        }
        if (state.result !== null) {
          pillRoot.style.display = 'none'
          pillRoot.replaceChildren()
          renderResult(view)
          return
        }
        pillRoot.style.display = 'none'
        pillRoot.replaceChildren()
        const saved = saveFocus()
        renderDialog(view)
        restoreFocus(saved)
      }

      // ---------- 预览节点（缓存复用） ----------
      function frameNode(preview, width, cacheKey) {
        const cached = frameCache.get(cacheKey)
        if (cached) return cached
        const wrap = choiceEl('div', { class: 'tpc-frame-wrap' + (width === 'auto' ? '' : ' tpc-frame-wide') })
        const iframe = choiceEl('iframe', {
          class: 'tpc-frame',
          src: preview.url,
          sandbox: preview.external ? 'allow-scripts allow-forms allow-popups allow-modals' : 'allow-scripts allow-forms allow-popups allow-modals allow-same-origin',
          referrerpolicy: 'no-referrer',
          loading: 'lazy',
          title: preview.title || choiceText('previewTitle'),
        })
        if (width !== 'auto') iframe.style.width = `${width}px`
        let slow = null
        const clearSlow = () => {
          if (slow !== null) slow.remove()
          slow = null
        }
        iframe.addEventListener('load', clearSlow, { once: true })
        wrap.append(iframe)
        const slowTimer = setTimeout(() => {
          if (iframe.dataset.loaded === '1') return
          slow = choiceEl(
            'div',
            { class: 'tpc-frame-slow' },
            choiceEl('span', { text: choiceText('frameSlow') }),
            choiceEl('button', { type: 'button', class: 'tpc-btn', text: choiceText('openTab'), onclick: () => window.open(preview.url, '_blank', 'noopener') }),
          )
          wrap.append(slow)
        }, CHOICE_FRAME_SLOW_MS)
        iframe.addEventListener('load', () => {
          iframe.dataset.loaded = '1'
          clearTimeout(slowTimer)
          clearSlow()
        }, { once: true })
        wrap.append(
          choiceEl('button', {
            type: 'button',
            class: 'tpc-frame-open',
            title: choiceText('openTab'),
            'aria-label': choiceText('openTab'),
            text: '↗',
            onclick: () => window.open(preview.url, '_blank', 'noopener'),
          }),
        )
        frameCache.set(cacheKey, wrap)
        return wrap
      }

      function sourceNode(preview, cacheKey) {
        const cached = sourceCache.get(cacheKey)
        if (cached) return cached
        const pre = choiceEl('pre', { class: 'tpc-src', text: choiceText('sourceLoading') })
        fetch(preview.url, { cache: 'no-store' })
          .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
          .then((text) => {
            pre.textContent = text
          })
          .catch(() => {
            pre.textContent = choiceText('sourceFailed')
          })
        sourceCache.set(cacheKey, pre)
        return pre
      }

      // ---------- 渲染：弹窗 ----------
      function renderDialog(view) {
        const questions = view.questions
        const index = Math.min(Math.max(state.step, 0), questions.length - 1)
        const question = questions[index]
        const answer = state.draft[question.id] || { selected: [], custom: '', notes: {}, skipped: false }
        const isLast = index === questions.length - 1
        const timed = view.expiresAt !== null && view.expiresAt !== undefined
        const remaining = timed ? Math.max(0, Math.round((view.expiresAt - (state.now + state.offset)) / 1000)) : 0
        const remote = !choiceIsLoopbackHost()
        const hasFrames = (question.options || []).some((option) => option.preview && option.preview.kind === 'frame')

        const root = choiceEl('div', { class: 'tpc-root', role: 'dialog', 'aria-modal': 'true', 'aria-label': view.title || question.question })
        root.append(choiceEl('div', { class: 'tpc-mask', 'aria-hidden': 'true' }))
        const panel = choiceEl('div', { class: 'tpc-panel', tabindex: '-1' })

        // 头部
        const head = choiceEl('div', { class: 'tpc-head', dataset: { fold: 'true' }, title: choiceText('fold'),
          onclick: e => { if (!e.target.closest('button') && !window.getSelection?.()?.toString()) minimize(true) } })
        head.append(
          choiceEl(
            'div',
            { class: 'tpc-head-text' },
            choiceEl('div', { class: 'tpc-kicker', text: question.header || view.title || choiceText('defaultTitle') }),
            choiceEl('h2', { class: 'tpc-title', id: 'tpc-choice-title', text: question.question }),
            question.detail || view.detail ? choiceEl('p', { class: 'tpc-sub', text: question.detail || view.detail }) : null,
          ),
        )
        const headRight = choiceEl('div', { class: 'tpc-head-right' })
        if (timed) {
          headRight.append(
            choiceEl('span', {
              class: 'tpc-time' + (remaining <= 0 ? ' tpc-time-over' : ''),
              dataset: { time: '1' },
              text: remaining <= 0 ? choiceText('expired') : choiceText('timeLeft', { time: choiceFormatRemaining(remaining) }),
            }),
          )
        }
        headRight.append(
          choiceEl('button', { type: 'button', class: 'tpc-fold', title: choiceText('fold'), 'aria-label': choiceText('fold'), text: '⌃', onclick: () => minimize(true) }),
          choiceEl('button', { type: 'button', class: 'tpc-min', title: choiceText('minimize'), 'aria-label': choiceText('minimize'), text: '—', onclick: () => minimize() }),
        )
        const canCancel = !view.native || view.native.dismissal === 'cancel'
        if (canCancel) headRight.append(choiceEl('button', { type: 'button', class: 'tpc-close', title: choiceText('cancel'), 'aria-label': choiceText('cancel'), text: '×', onclick: () => submit('cancel') }))
        head.append(headRight)
        panel.append(head)

        // 正文
        const body = choiceEl('div', { class: 'tpc-body' })
        if (hasFrames) {
          const tools = choiceEl('div', { class: 'tpc-tools' })
          tools.append(choiceEl('span', { class: 'tpc-tools-label', text: choiceText('previewWidth') }))
          for (const value of CHOICE_WIDTHS) {
            tools.append(
              choiceEl('button', {
                type: 'button',
                class: 'tpc-chip' + (state.width === value ? ' tpc-chip-on' : ''),
                'aria-pressed': state.width === value ? 'true' : 'false',
                text: value === 'auto' ? choiceText('widthAuto') : value,
                onclick: () => {
                  state.width = value
                  scheduleRender()
                },
              }),
            )
          }
          tools.append(choiceEl('span', { class: 'tpc-spacer' }))
          tools.append(
            choiceEl('button', {
              type: 'button',
              class: 'tpc-btn',
              text: choiceText('refreshAll'),
              onclick: () => {
                state.reload += 1
                frameCache.clear()
                sourceCache.clear()
                scheduleRender()
              },
            }),
          )
          body.append(tools)
        }
        if (remote && hasFrames) body.append(choiceEl('div', { class: 'tpc-remote', text: choiceText('remotePreview') }))

        const section = choiceEl('section', { class: 'tpc-q' })
        if (question.options.length > 0) {
          const withPreview = question.options.some((option) => option.preview)
          if (withPreview) {
            const grid = choiceEl('div', { class: 'tpc-grid' })
            for (const option of question.options) grid.append(optionCard(view, question, option, answer))
            section.append(grid)
          } else {
            const list = choiceEl('div', { class: 'tpc-num-list' })
            question.options.forEach((option, optionIndex) => list.append(numRow(view, question, option, optionIndex + 1, answer)))
            section.append(list)
          }
        }
        if (question.mode === 'fill') {
          const textarea = choiceEl('textarea', {
            class: 'tpc-fill',
            rows: '4',
            maxlength: '4000',
            placeholder: question.placeholder || choiceText('fillPlaceholder'),
            dataset: { fk: 'fill:' + question.id },
          })
          textarea.value = answer.custom
          textarea.addEventListener('input', () => setCustom(question.id, textarea.value))
          section.append(textarea)
        }
        body.append(section)
        panel.append(body)

        // 挂载后才能按实际宽度测量自动折行，单行保持与铅笔图标同一中线。
        let fitOther
        const otherOpen = state.openOther[question.id] === true
        if (otherOpen && question.mode !== 'fill') {
          const input = choiceEl('textarea', {
            class: 'tpc-other-field',
            rows: '1',
            maxlength: '4000',
            placeholder: choiceText('otherHint'),
            dataset: { fk: 'other:' + question.id },
          })
          input.value = String(answer.custom || '')
          fitOther = () => {
            input.style.height = '20px'
            input.style.height = `${Math.max(20, input.scrollHeight || 0)}px`
          }
          input.addEventListener('input', () => { fitOther(); setCustom(question.id, input.value) })
          panel.append(choiceEl('div', { class: 'tpc-other-bar' }, choiceEl('span', { class: 'tpc-other-ico', 'aria-hidden': 'true', text: '✎' }), input))
        }

        // 询问输入
        if (state.askOpen) {
          const input = choiceEl('input', {
            class: 'tpc-other-field',
            type: 'text',
            maxlength: '4000',
            placeholder: choiceText('askPlaceholder'),
            dataset: { fk: 'ask' },
          })
          input.value = state.askValue
          input.addEventListener('input', () => {
            state.askValue = input.value
          })
          input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !event.isComposing) {
              event.preventDefault()
              submit('ask')
            }
          })
          panel.append(
            choiceEl(
              'div',
              { class: 'tpc-other-bar tpc-ask-bar' },
              choiceEl('span', { class: 'tpc-other-ico', 'aria-hidden': 'true', text: '?' }),
              input,
              choiceEl('button', { type: 'button', class: 'tpc-btn tpc-primary', disabled: state.submitting, text: state.submitting ? choiceText('submitting') : choiceText('askSend'), onclick: () => submit('ask') }),
            ),
          )
        }

        // 底部
        const foot = choiceEl('div', { class: 'tpc-foot' })
        const progress = choiceEl('div', { class: 'tpc-progress' })
        progress.append(
          choiceEl('button', { type: 'button', class: 'tpc-step', 'aria-label': choiceText('prev'), text: '‹', disabled: index === 0, onclick: () => { state.step = index - 1; state.error = ''; scheduleRender() } }),
          choiceEl('span', { class: 'tpc-step-text', text: `${index + 1} / ${questions.length}` }),
          choiceEl('button', { type: 'button', class: 'tpc-step', 'aria-label': choiceText('next'), text: '›', disabled: isLast, onclick: () => { state.error = ''; state.step = index + 1; scheduleRender() } }),
        )
        if (question.mode !== 'fill') progress.append(choiceEl('button', {
            type: 'button',
            class: 'tpc-btn tpc-btn-left' + (otherOpen ? ' tpc-btn-on' : ''),
            disabled: state.submitting,
            text: choiceText('otherTitle') + (String(answer.custom || '').trim() !== '' ? ' ·' : ''),
            onclick: () => {
              state.openOther[question.id] = !otherOpen
              scheduleRender()
            },
          }))
        foot.append(progress)
        if (!view.native && pausedDraft?.key === batchKey(view)) {
          foot.append(choiceEl('button', { type: 'button', class: 'tpc-btn', text: choiceText('resumeDraft'), onclick: () => {
            if (!pausedDraft || state.submitting || pausedDraft.key !== batchKey(view)) return
            Object.assign(state, pausedDraft.saved, { error: '', askOpen: false })
            forgetDraft()
            scheduleRender()
          } }))
        }
        if (state.error) foot.append(choiceEl('span', { class: 'tpc-error', role: 'alert', text: state.error }))
        foot.append(choiceEl('span', { class: 'tpc-spacer' }))
        foot.append(choiceEl('span', { class: 'tpc-ver', text: choiceText('settingsPrefs') }))
        if (!view.native) foot.append(
          choiceEl('button', {
            type: 'button',
            class: 'tpc-btn' + (state.askOpen ? ' tpc-btn-on' : ''),
            disabled: state.submitting,
            text: choiceText('ask'),
            onclick: () => {
              state.askOpen = !state.askOpen
              if (!state.askOpen) state.askValue = ''
              scheduleRender()
            },
          }),
        )
        foot.append(
          choiceEl('button', {
            type: 'button',
            class: 'tpc-btn',
            disabled: state.submitting,
            text: answer.skipped === true ? choiceText('skipUndo') : choiceText('skip'),
            onclick: () => skipCurrent(view, question, index, isLast),
          }),
          ...(canCancel ? [choiceEl('button', { type: 'button', class: 'tpc-btn', disabled: state.submitting, text: choiceText('cancel'), onclick: () => submit('cancel') })] : []),
          choiceEl('button', {
            type: 'button',
            class: 'tpc-btn tpc-primary',
            disabled: state.submitting,
            text: state.submitting ? choiceText('submitting') : isLast ? choiceText('submit') : choiceText('next'),
            onclick: () => goNext(view, question, index, isLast),
          }),
        )
        panel.append(foot)

        root.append(panel)
        dialogRoot.replaceChildren(root)
        fitOther?.()
      }

      function optionCard(view, question, option, answer) {
        const multi = question.mode === 'multi'
        const checked = answer.selected.includes(option.label)
        const note = (answer.notes && answer.notes[option.label]) || ''
        const hintShown = Boolean(answer.hints && answer.hints[option.label])
        const key = question.id + ':' + option.label
        const editing = state.noteOpen[key] !== undefined ? state.noteOpen[key] === true : note !== ''
        const card = choiceEl('div', {
          class: 'tpc-card' + (checked ? ' tpc-on' : '') + (multi ? ' tpc-check' : '') + (option.preview ? '' : ' tpc-flat'),
          role: multi ? 'checkbox' : 'radio',
          'aria-checked': checked ? 'true' : 'false',
          tabindex: '0',
        })
        card.addEventListener('click', (event) => {
          if (event.target.closest('button, textarea, a, iframe, pre, input')) return
          toggle(question, option.label)
        })
        card.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle(question, option.label)
          }
        })
        if (option.preview && option.preview.kind === 'frame') {
          const cacheKey = [view.id, question.id, option.label, state.reload, state.width].join('|')
          card.append(frameNode(option.preview, state.width, cacheKey))
        }
        if (option.preview && option.preview.kind === 'source') {
          const cacheKey = [view.id, question.id, option.label, state.reload].join('|')
          const sourceWrap = choiceEl('div', { class: 'tpc-source' })
          sourceWrap.append(choiceEl('div', { class: 'tpc-source-note', text: option.preview.executed ? choiceText('phpExecuted') : choiceText('sourceNotExecuted') }))
          sourceWrap.append(sourceNode(option.preview, cacheKey))
          card.append(sourceWrap)
        }
        const head = choiceEl('div', { class: 'tpc-card-head' })
        const text = choiceEl('div', { class: 'tpc-card-text' })
        text.append(choiceEl('div', { class: 'tpc-card-label', text: option.label }))
        if (option.description) text.append(choiceEl('div', { class: 'tpc-card-desc', text: option.description }))
        if (option.preview && option.preview.executed) text.append(choiceEl('span', { class: 'tpc-badge', text: choiceText('phpExecuted') }))
        head.append(choiceEl('span', { class: 'tpc-dot', 'aria-hidden': 'true' }), text)
        if (option.hint) {
          head.append(
            choiceEl('button', {
              type: 'button',
              class: 'tpc-note-btn' + (hintShown ? ' tpc-note-on' : ''),
              text: choiceText('hintLabel'),
              onclick: (event) => {
                event.stopPropagation()
                toggleHint(question.id, option.label)
              },
            }),
          )
        }
        if (!view.native) head.append(
          choiceEl('button', {
            type: 'button',
            class: 'tpc-note-btn' + (note !== '' ? ' tpc-note-on' : ''),
            text: note !== '' ? choiceText('note') : choiceText('addNote'),
            onclick: (event) => {
              event.stopPropagation()
              state.noteOpen[key] = !editing
              scheduleRender()
            },
          }),
        )
        card.append(head)
        if (hintShown && option.hint) {
          card.append(
            choiceEl('div', {
              class: 'tpc-hint-text',
              text: option.hint,
              onclick: (event) => {
                event.stopPropagation()
                toggleHint(question.id, option.label)
              },
            }),
          )
        }
        if (editing) {
          const textarea = choiceEl('textarea', {
            class: 'tpc-note-input',
            rows: '2',
            maxlength: '1000',
            placeholder: choiceText('notePlaceholder'),
            dataset: { fk: 'note:' + key },
          })
          textarea.value = note
          textarea.addEventListener('input', () => setNote(question.id, option.label, textarea.value))
          textarea.addEventListener('click', (event) => event.stopPropagation())
          textarea.addEventListener('keydown', (event) => event.stopPropagation())
          card.append(choiceEl('div', { class: 'tpc-note', onclick: (event) => event.stopPropagation() }, textarea))
        }
        return card
      }

      function numRow(view, question, option, number, answer) {
        const multi = question.mode === 'multi'
        const checked = answer.selected.includes(option.label)
        const note = (answer.notes && answer.notes[option.label]) || ''
        const hintShown = Boolean(answer.hints && answer.hints[option.label])
        const key = question.id + ':' + option.label
        const editing = state.noteOpen[key] !== undefined ? state.noteOpen[key] === true : note !== ''
        const row = choiceEl('div', { class: 'tpc-num' + (checked ? ' tpc-num-on' : '') })
        const head = choiceEl('div', {
          class: 'tpc-num-head',
          role: multi ? 'checkbox' : 'radio',
          'aria-checked': checked ? 'true' : 'false',
          tabindex: '0',
        })
        head.addEventListener('click', (event) => {
          if (event.target.closest('button, textarea, input, a')) return
          toggle(question, option.label)
        })
        head.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            toggle(question, option.label)
          }
        })
        head.append(
          choiceEl('span', { class: 'tpc-radio' + (checked ? ' tpc-radio-on' : '') + (multi ? ' tpc-radio-square' : ''), 'aria-hidden': 'true' }),
          choiceEl('span', { class: 'tpc-num-index', 'aria-hidden': 'true', text: String(number) }),
        )
        const text = choiceEl('div', { class: 'tpc-num-text' })
        text.append(choiceEl('div', { class: 'tpc-num-label', text: option.label }))
        if (option.description) text.append(choiceEl('div', { class: 'tpc-num-desc', text: option.description }))
        head.append(text)
        if (option.hint) {
          head.append(
            choiceEl('button', {
              type: 'button',
              class: 'tpc-note-btn' + (hintShown ? ' tpc-note-on' : ''),
              text: choiceText('hintLabel'),
              onclick: (event) => {
                event.stopPropagation()
                toggleHint(question.id, option.label)
              },
            }),
          )
        }
        if (!view.native) head.append(
          choiceEl('button', {
            type: 'button',
            class: 'tpc-note-btn' + (note !== '' ? ' tpc-note-on' : ''),
            text: note !== '' ? choiceText('note') : choiceText('addNote'),
            onclick: (event) => {
              event.stopPropagation()
              state.noteOpen[key] = !editing
              scheduleRender()
            },
          }),
        )
        row.append(head)
        if (hintShown && option.hint) {
          row.append(choiceEl('div', { class: 'tpc-hint-text', text: option.hint, onclick: (event) => { event.stopPropagation(); toggleHint(question.id, option.label) } }))
        }
        if (editing) {
          const textarea = choiceEl('textarea', {
            class: 'tpc-note-input',
            rows: '2',
            maxlength: '1000',
            placeholder: choiceText('notePlaceholder'),
            dataset: { fk: 'note:' + key },
          })
          textarea.value = note
          textarea.addEventListener('input', () => setNote(question.id, option.label, textarea.value))
          textarea.addEventListener('keydown', (event) => event.stopPropagation())
          row.append(choiceEl('div', { class: 'tpc-num-note', onclick: (event) => event.stopPropagation() }, textarea))
        }
        return row
      }

      function renderResult(view) {
        const result = state.result
        const question = view.questions[0] || {}
        const root = choiceEl('div', { class: 'tpc-root', role: 'dialog', 'aria-modal': 'true', 'aria-label': choiceText('resultKicker') })
        root.append(choiceEl('div', { class: 'tpc-mask', 'aria-hidden': 'true' }))
        const panel = choiceEl('div', { class: 'tpc-panel tpc-panel-result', tabindex: '-1' })
        const head = choiceEl('div', { class: 'tpc-head' })
        head.append(
          choiceEl(
            'div',
            { class: 'tpc-head-text' },
            choiceEl('div', { class: 'tpc-kicker', text: choiceText('resultKicker') }),
            choiceEl('h2', { class: 'tpc-title', text: choiceText('resultTitle', { score: result.correct, total: result.total }) }),
            choiceEl('p', { class: 'tpc-sub', text: choiceText('resultNote') }),
          ),
          choiceEl('div', { class: 'tpc-head-right' }, choiceEl('button', { type: 'button', class: 'tpc-close', title: choiceText('close'), 'aria-label': choiceText('close'), text: '×', onclick: () => finishResult() })),
        )
        panel.append(head)
        const body = choiceEl('div', { class: 'tpc-body tpc-result-body' })
        for (const row of result.rows) {
          body.append(
            choiceEl(
              'div',
              { class: 'tpc-result-row tpc-result-' + row.status },
              choiceEl('span', { class: 'tpc-result-mark', 'aria-hidden': 'true', text: row.status === 'ok' ? '✓' : row.status === 'bad' ? '✗' : row.status === 'skipped' ? '—' : '·' }),
              choiceEl('span', { class: 'tpc-result-text', text: row.label }),
            ),
          )
        }
        panel.append(body)
        const foot = choiceEl('div', { class: 'tpc-foot' })
        foot.append(choiceEl('span', { class: 'tpc-spacer' }), choiceEl('button', { type: 'button', class: 'tpc-btn tpc-primary', text: choiceText('finish'), onclick: () => finishResult() }))
        panel.append(foot)
        root.append(panel)
        dialogRoot.replaceChildren(root)
      }

      function placePill(pill, pos) {
        const clamp = (n, limit) => Math.max(8, Math.min(n, limit - 8))
        const x = clamp(pos.x, window.innerWidth - pill.offsetWidth)
        const y = clamp(pos.y, window.innerHeight - pill.offsetHeight)
        Object.assign(pill.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' })
        return { x, y }
      }

      function resizePill() {
        const pill = pillRoot?.querySelector('.tpc-pill')
        if (pill && CHOICE_PREFS.pill) placePill(pill, CHOICE_PREFS.pill)
      }

      function bindPill(pill, expand = restore) {
        let drag, moved = false
        pill.addEventListener('pointerdown', e => {
          if (drag || e.button !== 0 || e.isPrimary === false) return
          moved = false
          if (e.target.closest('button')) return
          const rect = pill.getBoundingClientRect()
          drag = { id: e.pointerId, x: e.clientX, y: e.clientY, left: rect.left, top: rect.top }
          pill.setPointerCapture(e.pointerId)
        })
        pill.addEventListener('pointermove', e => {
          if (!drag || drag.id !== e.pointerId) return
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y
          if (!moved && Math.hypot(dx, dy) < 5) return
          moved = true
          pill.dataset.dragging = 'true'
          drag.position = placePill(pill, { x: drag.left + dx, y: drag.top + dy })
        })
        const finish = e => {
          if (!drag || drag.id !== e.pointerId) return
          if (drag.position) choiceSavePrefs({ pill: drag.position })
          drag = null
          delete pill.dataset.dragging
        }
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pill.addEventListener(type, finish)
        pill.addEventListener('click', e => {
          if (moved && e.detail !== 0) { moved = false; e.stopPropagation(); return }
          if (!e.target.closest('button')) expand()
        }, true)
      }

      function renderPill(view) {
        pillRoot.style.display = 'block'
        const mode = choiceModeOfView(view)
        const title = view.title || (view.questions[0] && view.questions[0].question) || ''
        const pill = choiceEl('div', { class: 'tpc-pill', role: 'status' })
        bindPill(pill)
        pill.append(
          (() => {
            const icon = choiceEl('span', { class: 'tpc-pill-icon', title: choiceText('dragHint') })
            icon.innerHTML = choiceModeIconSvg(mode)
            return icon
          })(),
          choiceEl(
            'div',
            { class: 'tpc-pill-text', title: choiceText('dragHint') },
            choiceEl('div', { class: 'tpc-pill-label', text: choiceText(CHOICE_MODE_LABEL[mode]) || choiceText('seatKicker') }),
            title ? choiceEl('div', { class: 'tpc-pill-title', text: title }) : null,
          ),
          choiceEl(
            'div',
            { class: 'tpc-pill-actions' },
            !view.native || view.native.dismissal === 'cancel' ? choiceEl('button', { type: 'button', class: 'tpc-pill-btn', text: choiceText('cancel'), onclick: (event) => { event.stopPropagation(); submit('cancel') } }) : null,
            choiceEl('button', { type: 'button', class: 'tpc-pill-btn', 'data-primary': '1', text: choiceText('restore'), onclick: (event) => { event.stopPropagation(); restore() } }),
          ),
        )
        pillRoot.replaceChildren(pill)
        if (CHOICE_PREFS.pill) placePill(pill, CHOICE_PREFS.pill)
      }

      // ---------- 交互 ----------
      function currentQuestion() {
        const view = state.view
        if (!view) return null
        const index = Math.min(Math.max(state.step, 0), view.questions.length - 1)
        return { view, index, question: view.questions[index], isLast: index === view.questions.length - 1 }
      }

      function clearRequired() {
        if (state.error !== choiceText('requiredHint')) return
        state.error = ''
        dialogRoot?.querySelector('.tpc-error')?.remove()
      }

      function toggle(question, label) {
        const base = state.draft[question.id] || { selected: [], custom: '', notes: {}, skipped: false }
        const selected = question.mode === 'multi'
          ? base.selected.includes(label) ? base.selected.filter((item) => item !== label) : [...base.selected, label]
          : [label]
        state.draft[question.id] = { ...base, selected, custom: state.view.native && question.mode === 'single' ? '' : base.custom, skipped: false }
        if (selected.length) clearRequired()
        // confirm 单题：点选即提交（与原生确认弹窗一致）
        const current = currentQuestion()
        if (question.mode === 'confirm' && current !== null && current.view.questions.length === 1) {
          void submit('submit')
          return
        }
        scheduleRender()
      }

      function setCustom(id, value) {
        if (value.trim()) clearRequired()
        const base = state.draft[id] || { selected: [], custom: '', notes: {}, skipped: false }
        const clear = state.view.native && currentQuestion()?.question.mode === 'single' && value.trim() && base.selected.length
        state.draft[id] = { ...base, ...(clear ? { selected: [] } : {}), custom: value, skipped: false }
        if (clear || base.skipped) scheduleRender()
      }

      function setNote(id, label, value) {
        const base = state.draft[id] || { selected: [], custom: '', notes: {} }
        state.draft[id] = { ...base, notes: { ...(base.notes || {}), [label]: value } }
      }

      function toggleHint(id, label) {
        const base = state.draft[id] || { selected: [], custom: '', notes: {}, hints: {}, skipped: false }
        state.draft[id] = { ...base, hints: { ...(base.hints || {}), [label]: !(base.hints && base.hints[label]) } }
        scheduleRender()
      }

      function minimize(docked = false) {
        state.docked = docked
        state.minimized = true
        scheduleRender()
      }

      function restore() {
        state.minimized = false
        scheduleRender()
      }

      function goNext(view, question, index, isLast) {
        const answer = state.draft[question.id] || { selected: [], custom: '', skipped: false }
        if (answer.skipped !== true && question.required === true) {
          const answered = question.mode === 'fill'
            ? String(answer.custom || '').trim() !== ''
            : answer.selected.length > 0 || String(answer.custom || '').trim() !== ''
          if (!answered) {
            state.error = choiceText('requiredHint')
            scheduleRender()
            return
          }
        }
        state.error = ''
        if (isLast) {
          void submit('submit')
          return
        }
        state.step = index + 1
        scheduleRender()
      }

      function skipCurrent(view, question, index, isLast) {
        const base = state.draft[question.id] || { selected: [], custom: '', notes: {}, skipped: false }
        if (base.skipped === true) {
          state.draft[question.id] = { ...base, skipped: false }
          state.error = ''
          scheduleRender()
          return
        }
        state.draft[question.id] = { selected: [], custom: '', notes: {}, skipped: true }
        state.error = ''
        if (!isLast) state.step = index + 1
        scheduleRender()
      }

      function showNotice(text) {
        state.notice = text
        if (noticeTimer !== null) clearTimeout(noticeTimer)
        if (toastRoot !== null) {
          toastRoot.replaceChildren(choiceEl('div', { class: 'tpc-toast', role: 'status', text }))
        }
        noticeTimer = setTimeout(() => {
          noticeTimer = null
          state.notice = ''
          if (toastRoot !== null) toastRoot.replaceChildren()
        }, CHOICE_TOAST_MS)
      }

      function gradeQuiz(view, answers) {
        const rows = view.questions.map((question) => {
          const picked = answers.find((entry) => entry.id === question.id)
          if (!picked || picked.skipped === true) return { label: question.question, status: 'skipped' }
          const correct = new Set((question.options || []).filter((option) => option.correct === true).map((option) => option.label))
          if (correct.size === 0) return { label: question.question, status: 'none' }
          const ok = picked.selected.length === correct.size && picked.selected.every((label) => correct.has(label))
          return { label: question.question, status: ok ? 'ok' : 'bad' }
        })
        const graded = rows.filter((row) => row.status === 'ok' || row.status === 'bad')
        return { rows, correct: graded.filter((row) => row.status === 'ok').length, total: graded.length }
      }

      async function submit(action, draftOverride) {
        const view = state.view
        if (!view || state.submitting) return
        const effectiveDraft = draftOverride || state.draft
        if (action === 'ask' && state.askValue.trim() === '') {
          state.error = choiceText('askEmpty')
          scheduleRender()
          return
        }
        if (action === 'submit' && choiceMissingRequired(view, effectiveDraft)) {
          state.error = choiceText('requiredHint')
          scheduleRender()
          return
        }
        state.submitting = true
        state.error = ''
        scheduleRender()
        try {
          if (view.native) {
            const p = view.native
            if (nativeView !== view || readSessionId() !== view.sessionId || p.answerable === false || p.withdrawn?.()) throw Error('expired')
            if (action === 'cancel' && p.dismissal === 'cancel') await p.dismiss()
            else if (action === 'submit') await p.answer(encodeAnswers(p.questions, view.questions.map(q => effectiveDraft[q.id])))
            else throw Error('unsupported')
            if (nativeView === view) nativeView = null
            if (state.view === view) accept(null)
            return
          }
          const question = view.questions[state.step]
          const prefix = `[${state.step + 1}/${view.questions.length} · ${question.id}] ${question.question.slice(0, 160)}\n`
          const askText = state.askValue.trim()
          const saved = { draft: state.draft, step: state.step, openOther: state.openOther, noteOpen: state.noteOpen }
          const response = await fetch(`${CHOICE_API}/answer`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({
              requestId: view.id,
              action,
              answers: action === 'submit' ? choiceBuildAnswers(view, effectiveDraft) : [],
              ...(action === 'ask' ? { question: prefix.length + askText.length <= 4000 ? prefix + askText : askText } : {}),
            }),
          })
          if (state.view?.id !== view.id) return
          if (response.ok) {
            pollId++
            schedulePoll()
            forgetDraft()
            if (action === 'ask') {
              pausedDraft = { key: batchKey(view), saved }
              draftTimer = setTimeout(() => { forgetDraft(); scheduleRender() }, 600000)
            }
            if (view.test === true && action === 'submit') {
              const answers = choiceBuildAnswers(view, effectiveDraft)
              state.result = gradeQuiz(view, answers)
              state.submitting = false
              scheduleRender()
              return
            }
            state.view = null
            state.draft = {}
            state.result = null
            state.submitting = false
            scheduleRender()
            return
          }
          if (response.status === 404 || response.status === 409) {
            state.view = null
            state.draft = {}
            state.submitting = false
            showNotice(choiceText('answeredElsewhere'))
            scheduleRender()
            return
          }
          state.submitting = false
          state.error = choiceText('answerFailed')
          scheduleRender()
        } catch {
          if (state.view?.id !== view.id) return
          state.submitting = false
          state.error = choiceText('answerFailed')
          scheduleRender()
        }
      }

      function finishResult() {
        state.result = null
        state.view = null
        state.draft = {}
        scheduleRender()
      }

      // ---------- 轮询与时钟 ----------
      function schedulePoll() {
        if (disposed) return
        if (pollTimer !== null) clearTimeout(pollTimer)
        pollTimer = setTimeout(() => {
          pollTimer = null
          void tick()
        }, CHOICE_POLL_MS)
      }

      async function tick() {
        if (disposed) return
        handleSessionChange()
        const serial = ++pollId
        if (sessionId !== null && document.visibilityState === 'visible') {
          try {
            const response = await fetch(`${CHOICE_API}/pending?session=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
            if (response.ok) {
              const data = await response.json()
              if (disposed || serial !== pollId) return
              if (['ask_user_question', 'let_user_choose'].includes(data?.toolName) && data.toolName !== state.toolName) {
                state.toolName = data.toolName
                onToolChange?.(data.toolName)
              }
              const rich = data?.requests?.[0]
              if (rich && nativeView && rich.questions.length === nativeView.questions.length &&
                rich.questions.every((q, i) => {
                  const source = nativeView.native.questions[i]
                  return q.id === source.id && q.question === source.question &&
                    JSON.stringify(q.options.map(o => o.label)) === JSON.stringify((source.options ?? []).map(o => o.label))
                })) nativeView.mirror = true
              // 无关题组排队，不让轮询重置已编辑的原生题，提交结束前也不切换。
              if (!state.submitting && !(state.view?.native && nativeView === state.view && !nativeView.mirror)) {
                accept(rich || (nativeView?.mirror ? null : nativeView), data?.now)
              }
            }
          } catch {
            /* host 可能在重启；继续轮询 */
          }
          if (!disposed && serial === pollId && !state.view && nativeView && !nativeView.mirror) accept(nativeView)
        }
        schedulePoll()
      }

      function accept(view, serverNow) {
        if (typeof serverNow === 'number') state.offset = serverNow - Date.now()
        if (!view) {
          if (state.result) return
          if (state.view !== null) {
            state.view = null
            state.draft = {}
            state.submitting = false
            state.error = ''
            state.minimized = false
            scheduleRender()
          }
          return
        }
        state.now = Date.now()
        if (state.view !== null && state.view.id === view.id) return
        state.view = view
        state.draft = choiceInitialDraft(view)
        state.step = 0
        state.submitting = false
        state.error = ''
        state.minimized = !!view.native && !CHOICE_PREFS.expand
        state.docked = state.minimized
        state.result = null
        state.openOther = {}
        state.noteOpen = {}
        state.askOpen = false
        state.askValue = ''
        state.width = 'auto'
        holdSent = false
        frameCache.clear()
        sourceCache.clear()
        scheduleRender()
      }

      function renderTime() {
        const view = state.view
        if (!view || state.minimized || state.result !== null) return
        const node = dialogRoot?.querySelector('[data-time="1"]')
        if (!node) return
        if (view.expiresAt === null || view.expiresAt === undefined) {
          node.textContent = ''
          return
        }
        const remaining = Math.max(0, Math.round((view.expiresAt - (state.now + state.offset)) / 1000))
        node.textContent = remaining <= 0 ? choiceText('expired') : choiceText('timeLeft', { time: choiceFormatRemaining(remaining) })
      }

      // ---------- 生命周期 ----------
      function start() {
        ensureDom()
        sessionId = readSessionId()
        try {
          const current = ctx.uiSession?.adapter?.current
          if (current && typeof current.subscribe === 'function') {
            unsubscribeSession = current.subscribe(() => handleSessionChange())
          }
        } catch {
          unsubscribeSession = null
        }
        // 用户一动就取消本次等待上限（host 改为 1 小时安全兜底）
        const hold = () => {
          if (holdSent || state.view === null) return
          if (state.view.native) {
            if (!state.minimized && !holdSent) { holdSent = true; state.view.native.engage?.() }
            return
          }
          holdSent = true
          state.view = { ...state.view, expiresAt: null, timeoutCancelled: true }
          fetch(`${CHOICE_API}/hold`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({ requestId: state.view.id }),
          }).catch(() => {})
          renderTime()
        }
        const events = ['pointermove', 'pointerdown', 'keydown', 'wheel']
        for (const name of events) window.addEventListener(name, hold, { passive: true, capture: true })

        const onKey = (event) => {
          if (event.key !== 'Escape') return
          if (state.view === null || state.result !== null || state.minimized || event.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          minimize()
        }
        window.addEventListener('keydown', onKey, true)
        window.addEventListener('resize', resizePill)

        const onVisible = () => {
          if (document.visibilityState === 'visible') void tick()
        }
        document.addEventListener('visibilitychange', onVisible)

        clockTimer = setInterval(() => {
          state.now = Date.now()
          renderTime()
        }, 1000)

        schedulePoll()
        scheduleRender()

        teardown = () => {
          disposed = true
          forgetDraft()
          if (pollTimer !== null) clearTimeout(pollTimer)
          if (clockTimer !== null) clearInterval(clockTimer)
          if (noticeTimer !== null) clearTimeout(noticeTimer)
          for (const name of events) window.removeEventListener(name, hold, { capture: true })
          window.removeEventListener('keydown', onKey, true)
          window.removeEventListener('resize', resizePill)
          document.removeEventListener('visibilitychange', onVisible)
          if (typeof unsubscribeSession === 'function') unsubscribeSession()
          dialogRoot?.remove()
          dock?.remove()
          pillRoot?.remove()
          toastRoot?.remove()
          styleEl?.remove()
        }
        return teardown
      }

      // ---------- 设置页（薄壳挂载） ----------
      async function mountSettings(el, notify) {
        const renderSettings = () => {
          const wrap = choiceEl('div', { class: 'tpc-set' })
          const section = (title, note, children) => {
            const box = choiceEl('div', { class: 'tpc-set-sec' })
            box.append(choiceEl('div', { class: 'tpc-set-h', text: title }))
            if (note) box.append(choiceEl('div', { class: 'tpc-set-note', text: note }))
            box.append(children)
            return box
          }
          const expand = choiceEl('input', { type: 'checkbox', onchange: () => choiceSavePrefs({ expand: expand.checked }) })
          expand.checked = CHOICE_PREFS.expand
          wrap.append(section(choiceText('panelTitle'), choiceText('panelHint'),
            choiceEl('label', { class: 'tpc-set-row' }, expand, choiceText('panelExpand'),
              choiceEl('span', { class: 'tpc-set-note', text: choiceText('panelScope') }))))
          const tests = choiceEl('div', { class: 'tpc-set-row' })
          const modes = [['single', choiceText('settingsSingle')], ['multi', choiceText('modeMulti')], ['confirm', choiceText('modeConfirm')], ['fill', choiceText('modeFill')], ['quiz', choiceText('modeQuiz')], ['batch', choiceText('settingsBatch')]]
          for (const [mode, label] of modes) {
            tests.append(choiceEl('button', {
              type: 'button',
              class: 'tpc-set-btn', disabled: testing,
              text: label,
              onclick: () => void runTest(mode),
            }))
          }
          const testSection = section(choiceText('settingsTest'), choiceText('settingsTestHint'), tests)
          if (testStatus) testSection.append(choiceEl('span', { role: 'status', class: 'tpc-set-status', text: testStatus }))

          const params = choiceEl('div', { class: 'tpc-set-sec' })
          const advanced = choiceEl('details', { open: advancedOpen })
          advanced.addEventListener('toggle', () => { if (advanced.isConnected) advancedOpen = advanced.open })
          const summaryStatus = choiceEl('span')
          advanced.append(choiceEl('summary', { class: 'tpc-set-h' }, choiceText('settingsParams'), summaryStatus), params)
          params.append(choiceEl('div', { class: 'tpc-set-note', text: choiceText('bounds') }))
          const row = (label, input) => {
            const line = choiceEl('label', { class: 'tpc-set-row' })
            line.append(choiceEl('span', { class: 'tpc-set-label', text: label }), input)
            return line
          }
          const timeoutInput = choiceEl('input', { class: 'tpc-set-in tpc-set-in-num', type: 'number', min: String(5/60), max: '60', step: 'any' })
          timeoutInput.value = draft.timeoutMs
          timeoutInput.addEventListener('input', () => { draft.timeoutMs = timeoutInput.value })
          const inlineInput = choiceEl('input', { class: 'tpc-set-in tpc-set-in-num', type: 'number', min: '1', max: '1024', step: 'any' })
          inlineInput.value = draft.maxInlineBytes
          inlineInput.addEventListener('input', () => { draft.maxInlineBytes = inlineInput.value })
          const phpInput = choiceEl('input', { class: 'tpc-set-in tpc-set-in-wide', type: 'text', placeholder: 'auto' })
          phpInput.value = draft.phpBinary
          phpInput.addEventListener('input', () => { draft.phpBinary = phpInput.value })
          params.append(row(choiceText('settingsTimeout'), timeoutInput), row(choiceText('settingsInlineBytes'), inlineInput), row(choiceText('settingsPhp'), phpInput))
          const saveRow = choiceEl('div', { class: 'tpc-set-row' })
          const save = choiceEl('button', { type: 'button', class: 'tpc-set-btn tpc-set-primary', text: choiceText(saving ? 'saving' : 'settingsSave'), onclick: () => void saveSettings(draft) })
          const feedback = choiceEl('span', { role: 'status' })
          const validate = () => {
            const dirty = data && Object.entries(settingsDraft(data)).some(([k,v]) => draft[k] !== v)
            const invalid = dirty && !settingsPayload(draft)
            save.disabled = !dirty || !!invalid || saving
            feedback.className = 'tpc-set-status ' + (invalid || status?.kind === 'err' ? 'tpc-set-err' : status ? 'tpc-set-ok' : '')
            feedback.textContent = invalid ? choiceText('invalidUnits') : status?.text || (dirty && !saving ? choiceText('unsaved') : '')
            summaryStatus.className = feedback.className
            summaryStatus.textContent = saving ? choiceText('saving') : feedback.textContent
          }
          for (const input of [timeoutInput, inlineInput, phpInput]) {
            input.disabled = saving || !data
            input.addEventListener('input', () => { status = null; validate() })
          }
          validate()
          saveRow.append(save, feedback)
          params.append(choiceEl('div', { class: 'tpc-set-note', text: choiceText('phpHelp') }), saveRow)

          const prefs = choiceEl('div', { class: 'tpc-set-sec' })
          prefs.append(choiceEl('div', { class: 'tpc-set-h', text: choiceText('settingsPrefs') }), choiceEl('div', { class: 'tpc-set-note', text: choiceText('prefsHint') }))
          const select = choiceEl('select', { class: 'tpc-set-in' })
          for (const [value, label] of [['auto', choiceText('widthAuto')], ['768', '768'], ['390', '390']]) {
            const option = choiceEl('option', { value, text: label })
            if (CHOICE_PREFS.width === value) option.selected = true
            select.append(option)
          }
          select.addEventListener('change', () => { choiceSavePrefs({ width: select.value }) })
          const icons = choiceEl('input', { type: 'checkbox' })
          icons.checked = CHOICE_PREFS.icons
          icons.addEventListener('change', () => { choiceSavePrefs({ icons: icons.checked }) })
          prefs.append(row(choiceText('settingsWidth'), select), row(choiceText('settingsIcons'), icons))
          prefs.append(choiceEl('div', { class: 'tpc-set-note', text: choiceText('guide') }), testSection)

          if (notify) {
            const labels = notify.labels()
            const box = choiceEl('div', { class: 'tpc-set-sec' })
            box.append(choiceEl('div', { class: 'tpc-set-h', text: choiceText('notifyTitle') }))
            box.append(choiceEl('div', { class: 'tpc-set-note', text: choiceText('notifyHint') }))
            const modes = choiceEl('div', { class: 'tpc-set-row' })
            for (const [mode, label] of [['off', labels.off], ['browser', labels.browser], ['windows', labels.windows]]) {
              const active = notify.getMode() === mode
              modes.append(choiceEl('button', {
                type: 'button',
                class: 'tpc-set-btn' + (active ? ' tpc-set-primary' : ''),
                'aria-pressed': String(active),
                text: label,
                onclick: async () => {
                  await notify.setMode(mode)
                  paint()
                },
              }))
            }
            box.append(modes)
            const events = choiceEl('div', { class: 'tpc-set-row' })
            for (const [key, label] of [['approval', labels.approval], ['question', labels.question], ['plan', labels.plan], ['completion', labels.completion]]) {
              const disabled = key === 'completion' && notify.getMode() !== 'windows'
              const item = choiceEl('label', { class: 'tpc-set-ev', dataset: { disabled: disabled ? 'true' : 'false' } })
              const input = choiceEl('input', { type: 'checkbox' })
              input.checked = notify.getEvents()[key] === true
              input.disabled = disabled
              input.addEventListener('change', () => {
                notify.setEvent(key, input.checked)
                paint()
              })
              item.append(input, document.createTextNode(label))
              events.append(item)
            }
            box.append(events)
            const testRow = choiceEl('div', { class: 'tpc-set-row' })
            testRow.append(choiceEl('button', {
              type: 'button',
              class: 'tpc-set-btn',
              text: labels.test,
              disabled: notify.getMode() !== 'windows',
              onclick: async () => {
                await notify.test()
                paint()
              },
            }))
            const availability = notify.getAvailability()
            const statusText = notify.getStatus() || (notify.getMode() === 'windows'
              ? (availability && availability.available === false ? availability.reason : '')
              : notify.getMode() === 'off' ? '' : labels.onlyWindows)
            if (statusText) testRow.append(choiceEl('span', { class: 'tpc-set-status', text: statusText }))
            box.append(testRow)
            wrap.append(box)
          }
          wrap.append(prefs, advanced)
          return wrap
        }

        let data = null
        let draft = { timeoutMs: '', maxInlineBytes: '', phpBinary: '' }
        let status = null
        let advancedOpen = false, saving = false, testing = false, testStatus = ''

        const paint = () => {
          const controls = 'input,select,button,summary'
          const active = document.activeElement
          const index = el.contains(active) ? [...el.querySelectorAll(controls)].indexOf(active) : -1
          const position = active?.type === 'text' ? [active.selectionStart, active.selectionEnd] : null
          el.replaceChildren(renderSettings())
          if (index >= 0) {
            const next = el.querySelectorAll(controls)[index]
            next?.focus({ preventScroll: true })
            if (position && next?.type === 'text') next.setSelectionRange(...position)
          }
        }

        const load = async () => {
          try {
            const response = await fetch(`${CHOICE_API}/settings`, { cache: 'no-store' })
            if (!response.ok) throw new Error(String(response.status))
            data = (await response.json()).config
            draft = settingsDraft(data)
          } catch {
            advancedOpen = true
            status = { kind: 'err', text: choiceText('settingsLoadFailed') }
          }
          paint()
        }

        const saveSettings = async (values) => {
          const body = settingsPayload(values)
          if (saving || !data || !body) return
          saving = true
          advancedOpen = true
          status = null
          paint()
          try {
            const response = await fetch(`${CHOICE_API}/settings`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              cache: 'no-store',
              body: JSON.stringify(body),
            })
            const payload = await response.json().catch(() => ({}))
            if (!response.ok || payload.ok !== true) throw new Error(payload.error || String(response.status))
            data = payload.config
            draft = settingsDraft(data)
            status = { kind: 'ok', text: choiceText('settingsSaved') }
          } catch {
            status = { kind: 'err', text: choiceText('settingsFailed') }
          }
          saving = false
          paint()
        }

        const runTest = async (mode) => {
          if (testing) return
          const current = readSessionId()
          if (!current) {
            testStatus = choiceText('settingsNoSession')
            paint()
            return
          }
          testing = true
          testStatus = choiceText('testing')
          paint()
          try {
            const response = await fetch(`${CHOICE_API}/selftest`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              cache: 'no-store',
              body: JSON.stringify({ confirm: true, sessionId: current, mode }),
            })
            const payload = await response.json().catch(() => ({}))
            if (!response.ok || payload.ok !== true) throw new Error(payload.error || String(response.status))
            testStatus = choiceText('settingsSent')
          } catch {
            testStatus = choiceText('settingsFailed')
          }
          testing = false
          paint()
        }

        await load()
        return () => {
          el.replaceChildren()
        }
      }

      // ---------- 转录行（薄壳挂载） ----------
      function mountRow(el, props) {
        try {
          const block = props?.block || {}
          const args = choiceReadArgs(block.args)
          const meta = block.meta && typeof block.meta === 'object' ? block.meta : {}
          const mode = choiceModeOf(args)
          const questions = Array.isArray(args.questions) ? args.questions : []
          const first = questions[0] || {}
          const title = typeof args.title === 'string' && args.title !== '' ? args.title : first.question || ''
          const note = meta.status === 'cancelled' ? choiceText('rowCancelled') : meta.status === 'timeout' ? choiceText('rowTimeout') : ''
          const pending = props?.phase !== 'result' && note === ''
          const row = choiceEl('div', {
            class: 'tpc-row' + (pending ? ' tpc-row-clickable' : ''),
            'data-mode': mode,
            'data-tool': props?.toolName || 'let_user_choose',
          })
          if (pending) {
            row.setAttribute('role', 'button')
            row.setAttribute('tabindex', '0')
            row.addEventListener('click', () => {
              state.minimized = false
              scheduleRender()
            })
            row.addEventListener('keydown', (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                state.minimized = false
                scheduleRender()
              }
            })
          }
          if (CHOICE_PREFS.icons) {
            const icon = choiceEl('span', { class: 'tpc-row-icon' })
            icon.innerHTML = choiceModeIconSvg(mode)
            row.append(icon)
          }
          row.append(choiceEl('span', { class: 'tpc-row-label', text: choiceText(CHOICE_MODE_LABEL[mode]) }))
          if (title) row.append(choiceEl('span', { class: 'tpc-row-sep', text: choiceText('rowSep') }), choiceEl('span', { class: 'tpc-row-title', text: title }))
          if (note) row.append(choiceEl('span', { class: 'tpc-row-note', text: note }))
          el.replaceChildren(row)
        } catch (error) {
          console.warn('[dsh-top-pending] 转录行渲染失败', error)
        }
      }

      return {
        state,
        start,
        dispose: () => { if (typeof teardown === 'function') teardown(); teardown = null },
        mountSettings,
        mountRow,
        syncNative,
        restore,
        readSessionId,
        __accept: accept,
        __poll: tick,
        bindPill, placePill, mountDock,
      }
    }
    const isGate = p => p?.kind === 'approval' && !!p.callId && typeof p.reason === 'string' && p.reason.startsWith('Sandbox gate [')
    // Only move known gate labels. Reviewer text (including any further colons) stays in the body.
    function gateExplanation(pending, text) {
      if (isGate(pending)) {
        const match = /^(沙箱门禁 · 等你确认 · (?:严格模式额外预审 · )?(?:写入范围未确定|受管写入) · (?:预审未通过|预审故障))：|^(Sandbox gate · Awaiting your decision · (?:Strict mode extra review · )?(?:Write scope uncertain|Managed write) · (?:not cleared by review|review unavailable)): /u.exec(text)
        if (match && text.slice(match[0].length).trim()) return { status: match[1] || match[2], body: text.slice(match[0].length) }
      }
      return { status: '', body: text }
    }
    function approvalReason(pending, body) {
      if (body === undefined) return ''
      const text = String(body)
      const gate = isGate(pending)
      // Only split the two fixed gate fields. Never promote reviewer-supplied lines to labels.
      const fields = gate && /^(预审触发原因：|Review trigger: )([^\n]+)\n(模型判断理由：|故障原因：|Reviewer rationale: |Review error: )([^\n]+)/u.exec(text)
      if (fields) {
        const line = (label, value) => `<div class="tp-row"><span class="tp-k">${esc(label)}</span>${esc(value)}</div>`
        const more = text.slice(fields[0].length)
        const omitted = more && !/^\n(?:如常用可信脚本，可在「设置 → 沙箱门禁|Settings → 沙箱门禁)[^\n]*$/u.test(more)
        return line(fields[1], fields[2]) + line(fields[3], oneLine(fields[4] + (omitted ? '…' : ''), 100)) + readingBlock('reason', zh.viewFullReason, text)
      }
      const compact = oneLine(text, gate ? 100 : 300)
      const summary = `<div class="tp-row"><span class="tp-k">${zh.agentNote}</span>${esc(compact)}</div>`
      return summary + (gate || text !== compact ? readingBlock('reason', zh.viewFullReason, text) : '')
    }
    // 只发布路由标识，不传递可执行的审批对象、命令或批注。
    const gatePublisher = target => {
      const routeKey = Symbol.for('dsh.top-pending.gate.v1')
      let published
      return (sid, p) => {
        const next = sid && isGate(p) && p.key && p.sessionId === sid && p.answerable
          ? JSON.stringify([sid, p.key, p.callId]) : undefined
        if (next === published) return
        published = next
        if (next) target[routeKey] = next
        else delete target[routeKey]
        target.dispatchEvent(new Event('dsh:top-pending-gate'))
      }
    }

    // 门禁在原生答复之前暂存批注。响应丢失时也可能已写入，清空重试必须覆盖旧值。
    async function sendGate(p, outcome, draft, current, post = fetch) {
      if (!['allowed-once', 'rejected'].includes(outcome) || !isGate(p) || !current() || !p.answerable) throw Error(zh.expired)
      if (draft.sending || draft.done) throw Error(zh.sending)
      const text = draft.text
      if (text.length > 2000) throw Error('批注不能超过 2000 字')
      draft.sending = true
      try {
        if (text.trim() || draft.attempted) {
          draft.attempted = true
          const { sessionId, callId, toolName, reason } = p
          const response = await post('/api/dsh-sandbox-gate/settings', {
            method: 'POST', credentials: 'same-origin', redirect: 'error',
            headers: { 'Content-Type': 'application/json', 'x-sandbox-gate': '1' },
            body: JSON.stringify({ action: 'annotation', sessionId, callId, toolName, reason, outcome, text }),
            signal: AbortSignal.timeout(15000),
          })
          const result = await response.json().catch(() => null)
          if (!response.ok || result?.ok !== true) throw Error(result?.error || '批注未确认，请重试')
        }
        if (!current() || !p.answerable || draft.text !== text) throw Error('审批或批注已变化，请重新确认')
        await p.answer(outcome)
        draft.done = true
      } finally { draft.sending = false }
    }

    function apply(ctx) {
      // 可视化选项：弹窗/轮询独立于面板数据源，先启动
      let releaseAskView
      const choice = createChoiceModule(ctx, name => {
        // 以宿主实际注册结果为准，工具名冲突时不能覆盖官方问答卡。
        releaseAskView?.()
        releaseAskView = undefined
        if (name === 'ask_user_question') {
          try { releaseAskView = registerChoiceView(name) }
          catch (error) { console.warn('[dsh-top-pending] 问答记录注册失败', error) }
        }
      })
      const stopChoice = choice.start()

      const sessionsStore = ctx.sessions?.list
      const statusSource = ctx.uiSession?.sessionStatus
      if (statusSource === undefined || statusSource === null || typeof statusSource.getSnapshot !== 'function') {
        console.warn('[dsh-top-pending] uiSession.sessionStatus 不可用，插件禁用')
        return () => { stopChoice() }
      }

      // ---------- 单例保护 ----------
      // 客户端 HMR / 重复 apply 时，旧实例若没被 dispose，会留下一个孤儿 #dsh-top-pending；
      // 多次之后就是「好几条『N 项待处理』竖条叠在一起」的样子。这里先拆旧实例
      // （它能一并清理自己的订阅与 MutationObserver），再兜底移除残留节点。
      try {
        if (typeof window.__dshTopPendingDispose === 'function') window.__dshTopPendingDispose()
      } catch { /* 旧实例清理失败不阻塞新实例 */ }
      window.__dshTopPendingDispose = undefined
      document.getElementById(ROOT_ID)?.remove()

      // ---------- DOM 基础设施 ----------
      if (document.getElementById(STYLE_ID) === null) {
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
      }
      const root = document.createElement('div')
      root.id = ROOT_ID
      root.dataset.visible = 'false'
      // 不立即挂载：render 时挂到当前会话内容区顶部（ensureMounted）；切走会话
      // 或新会话页时面板不出现（其他会话的 pending 由会话列表"待审批"标记提示）。

      // ---------- 状态 ----------
      let items = []
      let collapsed = false
      let floating = false
      let panelKeys = new Set()
      const drafts = new Map() // sessionId -> { sig, index, answers[] }（整批草稿）
      const busy = new Set()   // 正在应答的会话
      const notes = new WeakMap() // PendingApproval 实例隔离同会话的连续请求
      let noteId = 0
      let disposed = false
      const noteOf = p => {
        if (!notes.has(p)) notes.set(p, { id: String(++noteId), text: '' })
        return notes.get(p)
      }
      const announceGate = gatePublisher(window)
      const publishGate = () => {
        if (disposed || !root.isConnected || !anchor?.isConnected || root.dataset.visible !== 'true') return announceGate()
        const sid = currentSessionId()
        const p = items.find(item => item.sessionId === sid)?.pending
        const draft = isGate(p) && noteOf(p)
        const ready = draft && !draft.conflict &&
          (collapsed ? root.querySelector('[data-act="expand"]') : root.querySelector(`[data-note="${draft.id}"]`))
        announceGate(sid, ready ? p : undefined)
      }
      const nativeGate = p => {
        if (!p.key || currentSessionId() !== p.sessionId) return null
        for (const card of document.querySelectorAll('[data-approval-key]')) {
          if (card.dataset.approvalKey !== p.key) continue
          const field = card.parentElement?.querySelector(':scope > textarea[aria-label="审批批注"]')
          if (field) return { card, field }
        }
        return null
      }
      // 原生输入框由 React 控制；使用原生 setter 并派发 input，让组件同步自己的草稿。
      const mirrorNote = (field, text) => {
        if (field.value === text) return
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, text)
        field.dispatchEvent(new Event('input', { bubbles: true }))
      }
      const lockNative = (draft, native) => {
        const panel = native?.card.parentElement
        if (draft.locks && panel && !panel.inert) {
          draft.locks.add(panel)
          panel.inert = true
        }
      }
      const syncNotes = () => {
        for (const { pending: p } of items) {
          if (!isGate(p)) continue
          const native = nativeGate(p)
          if (!native) continue
          const draft = noteOf(p)
          lockNative(draft, native)
          if (draft.field !== native.field) {
            draft.field = native.field
            draft.conflict = !!(native.field.value && draft.text && native.field.value !== draft.text)
            if (draft.conflict) {
              setMsg(p.sessionId, '上下两份批注不同，请核对并统一后再提交', true)
              continue
            }
            if (native.field.value) draft.text = native.field.value
            else mirrorNote(native.field, draft.text)
          }
          const box = root.querySelector(`[data-note="${draft.id}"]`)
          if (box && box.value !== draft.text) box.value = draft.text
        }
      }
      let commandMap = {}      // callId -> argsRaw（探针组件经 useChat 填充）
      let probeTimer = 0
      const content = document.createElement('div')
      root.append(content)
      let savedReading, reader
      const rememberScroll = event => {
        const list = event.target.closest?.('.tp-list')
        if (list) savedReading = captureReading(list)
      }
      root.addEventListener('scroll', rememberScroll, true)

      // 原生模态框独立于卡片重绘；正文只写 textContent，不解析或执行命令。
      const openReader = button => {
        const block = button.closest('.tp-reading')
        const full = block.querySelector('pre').textContent
        const part = block.dataset.part
        const key = blockKey(block)
        const plain = readerText(part, full)
        const title = part === 'args' ? '完整指令' : '完整说明'
        if (reader?.dialog.open) return
        const dialog = choiceEl('dialog', { class: 'tp-reader', 'aria-label': title })
        const body = choiceEl('pre', { tabindex: '0', text: plain })
        const action = (text, onclick, label = text) => choiceEl('button', { type: 'button', text, onclick, 'aria-label': label })
        let size = 15
        const sizeLabel = choiceEl('span', { text: `${size}px`, 'aria-live': 'polite' })
        const resize = delta => {
          const ratio = Math.min(1, Math.max(0, body.scrollTop / Math.max(1, body.scrollHeight - body.clientHeight)))
          size = Math.max(12, Math.min(27, size + delta))
          sizeLabel.textContent = `${size}px`
          body.style.fontSize = `${size}px`
          body.scrollTop = ratio * (body.scrollHeight - body.clientHeight)
          smaller.disabled = size === 12
          larger.disabled = size === 27
        }
        const smaller = action('A−', () => resize(-1), '缩小字号')
        const larger = action('A+', () => resize(1), '放大字号')
        const close = action('关闭', () => dialog.close())
        const bar = choiceEl('header', {}, choiceEl('strong', { text: title }))
        if (plain !== full) {
          let raw = false
          const offsets = [0, 0]
          const toggle = action('全部参数', () => {
            offsets[Number(raw)] = body.scrollTop
            raw = !raw
            body.textContent = raw ? full : plain
            body.scrollTop = offsets[Number(raw)]
            toggle.textContent = raw ? '仅看命令' : '全部参数'
            toggle.setAttribute('aria-label', toggle.textContent)
          })
          bar.append(toggle)
        }
        bar.append(smaller, sizeLabel, larger, close)
        dialog.append(bar, body)
        dialog.addEventListener('close', () => {
          dialog.remove()
          if (reader?.dialog !== dialog) return
          reader = null
          const list = content.querySelector('.tp-list')
          findBlock(list, key)?.querySelector('.tp-zoom')?.focus({ preventScroll: true })
        }, { once: true })
        root.append(dialog)
        reader = { dialog, key, full }
        dialog.showModal()
        body.focus({ preventScroll: true })
      }
      let lastHtml = ''        // 上次渲染的 HTML：相同就跳过 DOM 重建，避免滚动与焦点抖动

      // ---------- 通知（提示音 / 浏览器通知 / Windows 原生弹窗）----------
      // 三档模式：off / browser（Web Notification）/ windows（宿主 PowerShell toast）。
      // windows 模式的事件检测在宿主侧（session/event），页面关掉也能弹、多标签不会重复；
      // 这里只负责设置面板、持久化与把配置同步给宿主。
      const NOTIFY_KEY = 'dsh-top-pending:notify' // 旧版布尔值，仅用于迁移
      const NOTIFY_MODE_KEY = 'dsh-top-pending:notify-mode'
      const NOTIFY_EVENTS_KEY = 'dsh-top-pending:notify-events'
      const NOTIFY_CONFIG_URL = '/api/dsh-top-pending/notify-config'
      const NOTIFY_TEST_URL = '/api/dsh-top-pending/notify-test'
      let notifyMode = 'off'
      let notifyEvents = { ...DEFAULT_NOTIFY_EVENTS }
      let notifyPop = false
      let notifyStatus = ''
      let hostAvailability = null // null = 未知；{ available, reason }
      let syncTimer = 0
      try {
        notifyMode = normalizeNotifyMode(localStorage.getItem(NOTIFY_MODE_KEY), localStorage.getItem(NOTIFY_KEY))
        notifyEvents = normalizeNotifyEvents(JSON.parse(localStorage.getItem(NOTIFY_EVENTS_KEY) || 'null'))
      } catch { /* localStorage 被禁用时按默认关闭处理 */ }
      let knownSessions = null // null = 尚未初始化（首次不响）

      // 跨窗口去重：同一浏览器里只让一个窗口提示/弹通知（localStorage 写入是同步的）
      const NOTICE_AT_KEY = 'dsh-top-pending:notice-at'
      const canNotice = () => {
        try {
          const last = Number(localStorage.getItem(NOTICE_AT_KEY) || '0')
          return Date.now() - last > 1500
        } catch {
          return true
        }
      }
      const markNotice = () => {
        try { localStorage.setItem(NOTICE_AT_KEY, String(Date.now())) } catch { /* ignore */ }
      }

      // 前台存在性：页面可见且聚焦时，让宿主跳过系统弹窗（用户正看着这个会话）
      const PRESENCE_URL = '/api/dsh-top-pending/presence'
      // 每个标签页一个稳定 id：宿主按窗口分别记录，避免多窗口互相覆盖
      const WINDOW_ID = (() => {
        try {
          const key = 'dsh-top-pending:window-id'
          let id = sessionStorage.getItem(key)
          if (id === null || id === '') {
            id = Math.random().toString(36).slice(2, 10)
            sessionStorage.setItem(key, id)
          }
          return id
        } catch {
          return 'unknown'
        }
      })()
      let presenceTimer = 0
      const reportPresence = () => {
        try {
          const id = currentSessionId()
          void fetch(PRESENCE_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({
              windowId: WINDOW_ID,
              visible: document.visibilityState === 'visible',
              focused: document.hasFocus(),
              sessionId: id === undefined ? '' : String(id),
            }),
          }).catch(() => {})
        } catch { /* ignore */ }
      }
      const reportPresenceSoon = () => {
        if (presenceTimer !== 0) return
        presenceTimer = setTimeout(() => {
          presenceTimer = 0
          reportPresence()
        }, 150)
      }

      /** 合成提示音（Web Audio 双音上行；无外部资源）。 */
      const chime = () => {
        try {
          const Ctx = window.AudioContext ?? window.webkitAudioContext
          if (Ctx === undefined) return
          const ac = new Ctx()
          if (ac.state === 'suspended') ac.resume().catch(() => {})
          const beep = (freq, start, dur, vol) => {
            const osc = ac.createOscillator()
            const gain = ac.createGain()
            osc.type = 'sine'
            osc.frequency.value = freq
            const t = ac.currentTime + start
            gain.gain.setValueAtTime(0.0001, t)
            gain.gain.exponentialRampToValueAtTime(vol, t + 0.02)
            gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
            osc.connect(gain)
            gain.connect(ac.destination)
            osc.start(t)
            osc.stop(t + dur + 0.05)
          }
          beep(880, 0, 0.16, 0.16)
          beep(1318.5, 0.15, 0.24, 0.13)
        } catch { /* ignore */ }
      }

      /** 系统通知（浏览器 Notification → 由 Edge/Chrome 转成 Windows 通知中心）。 */
      const systemNotify = (list) => {
        try {
          if (typeof Notification === 'undefined') return
          if (Notification.permission !== 'granted') return
          const first = list[0]
          const label = first.kind === 'approval' ? '需要授权' : first.kind === 'plan-review' ? '需要确认计划' : '需要选择'
          const more = list.length > 1 ? '（共 ' + list.length + ' 项）' : ''
          const note = new Notification('DSH · 待处理', { body: label + '：' + first.title + more, tag: 'dsh-top-pending', renotify: true })
          note.onclick = () => { try { window.focus() } catch { /* ignore */ } note.close() }
        } catch { /* ignore */ }
      }

      /** 把当前设置写回 localStorage，并（防抖）同步给宿主。 */
      const persistNotify = () => {
        try {
          localStorage.setItem(NOTIFY_MODE_KEY, notifyMode)
          localStorage.setItem(NOTIFY_EVENTS_KEY, JSON.stringify(notifyEvents))
          if (localStorage.getItem(NOTIFY_KEY) !== null) localStorage.removeItem(NOTIFY_KEY)
        } catch { /* ignore */ }
        if (syncTimer !== 0) clearTimeout(syncTimer)
        syncTimer = setTimeout(() => {
          syncTimer = 0
          void pushHostNotifyConfig()
        }, 120)
      }

      /** 宿主配置接口：旧宿主没有这条路由时把原因显示在设置面板里。 */
      const pushHostNotifyConfig = async () => {
        try {
          const response = await fetch(NOTIFY_CONFIG_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: notifyMode, windows: notifyMode === 'windows', events: notifyEvents }),
          })
          let data = null
          try { data = await response.json() } catch { /* 非 JSON 响应 */ }
          if (!response.ok || data?.ok === false) {
            hostAvailability = { available: false, reason: data?.error ?? zh.notifyHostMissing }
          } else {
            hostAvailability = data?.availability ?? null
          }
        } catch (error) {
          hostAvailability = { available: false, reason: zh.notifyHostMissing + '（' + String(error?.message ?? error) + '）' }
        }
        if (notifyPop) render()
      }

      /** 切换通知模式；切到浏览器模式时按需请求权限。 */
      const setNotifyMode = async (mode) => {
        if (!NOTIFY_MODES.has(mode)) return
        if (mode === 'browser') {
          try {
            if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission()
          } catch { /* ignore */ }
        }
        notifyMode = mode
        notifyStatus = ''
        persistNotify()
        render()
      }

      const setNotifyEvent = (key, enabled) => {
        if (!(key in notifyEvents)) return
        notifyEvents = { ...notifyEvents, [key]: enabled === true }
        persistNotify()
        render()
      }

      /** 当前会话标题：测试 toast 的「回到 DSH」要靠它选中当前标签页。 */
      const currentSessionTitle = () => {
        try {
          const id = currentSessionId()
          if (id === undefined) return ''
          const snapshot = sessionsStore?.getSnapshot?.()
          const summary = snapshot?.byId?.[id]
          return String(summary?.displayTitle || summary?.title || '')
        } catch { return '' }
      }

      /** 测试按钮：直接让宿主发一条 toast，验证 AUMID / PowerShell 链路。 */
      const testWindowsToast = async () => {
        notifyStatus = zh.notifyTesting
        render()
        try {
          const response = await fetch(NOTIFY_TEST_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ focusTitle: currentSessionTitle() }),
          })
          let data = null
          try { data = await response.json() } catch { /* 非 JSON 响应 */ }
          notifyStatus = data?.ok === true ? zh.notifySent : zh.notifyFailed + String(data?.error ?? ('HTTP ' + response.status))
        } catch (error) {
          notifyStatus = zh.notifyFailed + String(error?.message ?? error)
        }
        render()
      }

      /** 设置页与顶部铃铛读写同一份通知状态。 */
      const notifyApi = {
        getMode: () => notifyMode,
        getEvents: () => notifyEvents,
        getStatus: () => notifyStatus,
        getAvailability: () => hostAvailability,
        setMode: (mode) => setNotifyMode(mode),
        setEvent: (key, enabled) => setNotifyEvent(key, enabled),
        test: () => testWindowsToast(),
        labels: () => ({
          off: zh.notifyOff,
          browser: zh.notifyBrowser,
          windows: zh.notifyWindows,
          approval: zh.notifyApproval,
          question: zh.notifyQuestion,
          plan: zh.notifyPlan,
          completion: zh.notifyCompletion,
          test: zh.notifyTest,
          onlyWindows: zh.notifyOnlyWindows,
          hostMissing: zh.notifyHostMissing,
        }),
      }

      const bellIcon = () => (notifyMode === 'windows' ? '🪟' : notifyMode === 'off' ? '🔕' : '🔔')

      const bellTitle = () => (notifyMode === 'windows'
        ? '通知：Windows 弹窗（点击设置）'
        : notifyMode === 'browser' ? '通知：浏览器（点击设置）' : '通知已关闭（点击设置）')

      /** 设置弹层：模式三选一 + 事件开关 + 测试按钮。 */
      const notifyPopoverHtml = () => {
        if (!notifyPop) return ''
        const modeButton = (mode, label) => `<button type="button" class="tp-pop-mode" data-act="notify-mode" data-mode="${mode}" data-on="${notifyMode === mode}">${esc(label)}</button>`
        const windows = notifyMode === 'windows'
        const eventBox = (key, label, disabled) => `<label class="tp-pop-ev" data-disabled="${disabled}"><input type="checkbox" data-act="notify-event" data-event="${key}"${notifyEvents[key] ? ' checked' : ''}${disabled ? ' disabled' : ''}>${esc(label)}</label>`
        const fallback = windows
          ? (hostAvailability !== null && hostAvailability.available === false ? hostAvailability.reason : '')
          : (notifyMode === 'off' ? '' : zh.notifyOnlyWindows)
        const status = notifyStatus !== '' ? notifyStatus : fallback
        return `<div class="tp-pop" data-pop="notify">
          <div class="tp-pop-title">${zh.notify}</div>
          <div class="tp-pop-modes">${modeButton('off', zh.notifyOff)}${modeButton('browser', zh.notifyBrowser)}${modeButton('windows', zh.notifyWindows)}</div>
          <div class="tp-pop-evs">${eventBox('approval', zh.notifyApproval, false)}${eventBox('question', zh.notifyQuestion, false)}${eventBox('plan', zh.notifyPlan, false)}${eventBox('completion', zh.notifyCompletion, !windows)}</div>
          <div class="tp-pop-foot"><button type="button" class="tp-btn" data-act="notify-test"${windows ? '' : ' disabled'}>${zh.notifyTest}</button><span class="tp-pop-status">${esc(status)}</span></div>
        </div>`
      }

      /** 防抖重渲染（探针渲染频繁）。 */
      const scheduleReconcile = () => {
        if (probeTimer !== 0) return
        probeTimer = setTimeout(() => {
          probeTimer = 0
          try { reconcile() } catch { /* 忽略 */ }
        }, 120)
      }

      /**
       * 隐形探针组件（React 函数组件，返回 null 不渲染 UI）。
       * 经 session scope 标准 props 的 useChat 订阅工具调用节点，
       * 把 callId -> argsRaw 桥给 DOM 层（用于在卡片上展示完整命令/参数）。
       */
      const CommandProbe = (props) => {
        let next
        try {
          next = props.useChat((snapshot) => {
            const out = {}
            try {
              for (const node of snapshot.nodes.values()) {
                const root = node.kind === 'tool-call' ? node.data.root : undefined
                if (root !== undefined && root.callId !== undefined && typeof root.argsRaw === 'string' && !('kind' in root)) {
                  out[root.callId] = root.argsRaw
                }
              }
            } catch { /* 忽略 */ }
            return out
          })
        } catch {
          return null
        }
        if (next !== undefined && next !== null && typeof next === 'object') {
          commandMap = next
          scheduleReconcile()
        }
        return null
      }

      /** 解析文案：displayReason 可能是字符串或 locale 对象。 */
      const resolveText = (value) => {
        if (value === undefined || value === null) return undefined
        if (typeof value === 'string') return value
        try {
          const resolved = ctx.locale?.resolveText?.(value)
          if (typeof resolved === 'string') return resolved
        } catch { /* 忽略 */ }
        return undefined
      }

      /** 当前打开的会话 id（会话内容容器的 data-conversation-session）。 */
      const currentSessionId = () => {
        const el = document.querySelector('[data-conversation-session]')
        const id = el?.dataset?.conversationSession
        return typeof id === 'string' && id.length > 0 ? id : undefined
      }

      let anchor, composerAnchor
      const layout = () => {
        if (floating) {
          const pill = content.querySelector('.tpc-pill')
          if (pill && CHOICE_PREFS.pill) choice.placePill(pill, CHOICE_PREFS.pill)
          return
        }
        if (collapsed || !anchor || !items.length) return
        const area = panelBounds(anchor.getBoundingClientRect(), composerAnchor?.getBoundingClientRect(), window.innerWidth, window.innerHeight)
        for (const [key, value] of Object.entries(area)) {
          root.style.setProperty(`--tp-${key}`, `${value}px`)
        }
      }
      const bounds = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null
      window.addEventListener('resize', layout)
      const ensureMounted = () => {
        const chat = document.querySelector('[data-conversation-region="chat"]')
        const scroll = chat?.querySelector?.('[data-conversation-scroll]')
        if (!scroll || !currentSessionId()) {
          root.dataset.visible = 'false'
          return false
        }
        // React 重渲染可能把面板摘掉或挪到 scroll 之后；重新插入后顺手恢复列表滚动，
        // 避免「答完题 / 发送后列表回弹到顶部」。定位失败不能让渲染炸掉（否则面板整个不出现）。
        try {
          choice.mountDock()
          const composer = scroll.querySelector('[data-composer-seat]') ?? scroll.querySelector('[data-composer-card]')
          if (anchor !== scroll || composerAnchor !== composer) {
            bounds?.disconnect()
            anchor = scroll
            composerAnchor = composer
            bounds?.observe(scroll)
            if (composer) bounds?.observe(composer)
            layout()
          }
          if (!collapsed || floating) {
            if (root.parentElement !== document.body) document.body.append(root)
            return true
          }
          if (!placePanelBeforeScroll(root, scroll, () => {
            const list = content.querySelector('.tp-list')
            if (list && root.isConnected) savedReading = captureReading(list)
            const wasReading = reader?.dialog.open
            return () => {
              if (list) restoreReading(list, savedReading)
              if (wasReading && reader?.dialog.open && !reader.dialog.matches(':modal')) {
                reader.dialog.removeAttribute('open')
                reader.dialog.showModal()
              }
            }
          })) return false
        } catch (error) {
          console.warn('[dsh-top-pending] 面板挂载失败（DOM 锚点变化？）', error)
          return false
        }
        return true
      }

      // ---------- 数据 ----------
      const collect = () => {
        const current = currentSessionId()
        const statusSnap = statusSource.getSnapshot?.()
        const listSnap = sessionsStore?.getSnapshot?.()
        const out = []
        if (statusSnap === undefined || statusSnap === null || typeof statusSnap[Symbol.iterator] !== 'function') return out
        for (const [id, status] of statusSnap) {
          if (current === undefined || String(id) !== current) continue // 会话切换中也不能展示其他会话的命令
          const pending = status?.pendingInteraction
          if (pending === undefined || pending === null || Array.isArray(pending.review)) continue
          const fixed = pending.kind === 'question' && pending.questions?.length === 1 && pending.questions[0].intent?.kind === 'approval'
          const kind = fixed ? 'permission' : pending.kind === 'approval' ? 'approval'
            : pending.kind === 'plan-review' ? 'plan-review'
              : pending.kind === 'question' ? 'question'
                : undefined
          if (kind === undefined) continue
          const summary = listSnap?.byId?.[id]
          const title = summary?.displayTitle || summary?.title || String(id)
          out.push({ sessionId: String(id), title, kind, pending })
        }
        return out
      }

      // ---------- 渲染 ----------
      const badgeOf = (kind) => kind === 'approval' || kind === 'permission' ? zh.needApprove : kind === 'plan-review' ? zh.planReview : zh.needChoose

      const approvalBody = (pending, explanation) => {
        const rows = [approvalReason(pending, explanation.body)]
        rows.push(`<div class="tp-row"><span class="tp-k">${zh.tool}</span><span class="tp-mono">${esc(pending.toolName ?? '?')}</span></div>`)
        // 完整命令/参数：从探针收集的工具调用 argsRaw（callId 关联）取
        const argsRaw = pending.callId !== undefined ? commandMap[pending.callId] : undefined
        if (typeof argsRaw === 'string' && argsRaw.length > 0) {
          let parsed
          try { parsed = JSON.parse(argsRaw) } catch { parsed = undefined }
          const command = typeof parsed?.command === 'string' ? parsed.command : undefined
          const file = typeof parsed?.file_path === 'string' ? parsed.file_path
            : (typeof parsed?.path === 'string' ? parsed.path : undefined)
          if (command !== undefined) rows.push(`<div class="tp-row"><span class="tp-k">${zh.runCmd}</span><pre class="tp-script">${esc(command)}</pre></div>`)
          if (file !== undefined) rows.push(`<div class="tp-row"><span class="tp-k">${zh.fileWrite}</span><span class="tp-mono">${esc(file)}</span></div>`)
          let pretty
          try { pretty = parsed === undefined ? argsRaw : JSON.stringify(parsed, null, 2) } catch { pretty = argsRaw }
          if (typeof pretty !== 'string') pretty = String(pretty)
          rows.push(readingBlock('args', zh.viewFull, pretty))
        }
        return rows.join('')
      }

      /** 取该会话的整批草稿；提问批次变化（题目/数量变了）时重建。 */
      const draftOf = (item) => {
        const questions = Array.isArray(item.pending.questions) ? item.pending.questions : []
        let draft = drafts.get(item.sessionId)
        if (draft === undefined || draft.sig !== questionSig(questions) || draft.answers.length !== questions.length) {
          draft = freshDraft(questions)
          drafts.set(item.sessionId, draft)
        }
        return draft
      }

      const explanationOf = pending => {
        const full = resolveText(pending.displayReason) ?? pending.reason
        const { status, body } = gateExplanation(pending, full)
        return { body, badge: status ? `<span class="tp-gate-status">${esc(status)}</span>` : '' }
      }
      const cardOf = (item, single) => {
        const explanation = item.kind === 'approval' ? single ?? explanationOf(item.pending) : null
        const head = `<div class="tp-card-head"><span class="tp-session" title="${esc(item.title)}">${esc(oneLine(item.title, 64))}</span>${single ? '' : explanation?.badge ?? ''}</div>`
        if (item.kind === 'approval') {
          const draft = isGate(item.pending) ? noteOf(item.pending) : null
          const note = draft ? `<textarea class="tp-note" data-note="${draft.id}" maxlength="2000" rows="2" aria-label="顶部审批批注" placeholder="可选批注 · 随本次决定发送"></textarea>` : ''
          const actions = `<button class="tp-btn" data-kind="danger" data-act="approval" data-session="${esc(item.sessionId)}" data-outcome="rejected">${zh.reject}</button><button class="tp-btn" data-kind="primary" data-act="approval" data-session="${esc(item.sessionId)}" data-outcome="allowed-once">${zh.approve}</button>`
          return `<div class="tp-card${draft ? ' tp-gate' : ''}" data-request="${esc(readingKey(item))}" data-card-session="${esc(item.sessionId)}">${head}<div class="tp-body">${approvalBody(item.pending, explanation)}</div>${note}<div class="tp-actions">${actions}</div><div class="tp-msg" hidden></div></div>`
        }
        const plan = item.pending.questions?.[0]
        if (item.kind === 'permission' || (item.kind === 'plan-review' && plan?.intent?.kind === 'plan-review' && item.pending.questions.length === 1)) {
          const actions = fixedActions(plan, item.sessionId)
          const sid = esc(item.sessionId)
          const feedback = item.kind === 'permission' ? '' : `<div class="tp-other"><input class="tp-oi" data-oi="${sid}" data-index="0" value="${esc(draftOf(item).answers[0].custom ?? '')}" placeholder="填写修改意见" aria-label="修改意见"><button class="tp-btn" data-act="other" data-session="${sid}">发送意见</button></div>`
          return `<div class="tp-card" data-request="${esc(readingKey(item))}" data-card-session="${sid}">${head}<div class="tp-body"><strong>${esc(plan.question)}</strong><div class="tp-plan">${esc(plan.detail ?? '')}</div></div><div class="tp-actions">${feedback}${actions}</div><div class="tp-msg" hidden></div></div>`
        }
        const q = questionPage(item, draftOf(item))
        return `<div class="tp-card" data-card-session="${esc(item.sessionId)}">${head}<div class="tp-body">${q.html}</div><div class="tp-actions">${q.actions}</div><div class="tp-msg" hidden></div></div>`
      }

      // 包装：重渲染前保存「其他」输入框内容/焦点与列表滚动位置，渲染后恢复。
      // 列表滚动必须保住：状态订阅会频繁触发 render，旧实现每次 root.innerHTML 重建都会把
      // ".tp-list" 的 scrollTop 归零 —— 表现为「答完题 / 发送 / 回车后弹窗回弹到顶部」。
      const render = () => {
        const active = document.activeElement
        const focusedNote = root.contains(active) ? active?.dataset?.note : undefined
        const keep = active instanceof HTMLInputElement && active.classList.contains('tp-oi')
          ? { sid: active.dataset.oi, value: active.value, pos: active.selectionStart }
          : null
        const list = root.querySelector('.tp-list')
        if (list?.isConnected) savedReading = captureReading(list)
        try { renderRaw() } finally {
          syncNotes()
          publishGate()
          for (const box of root.querySelectorAll('.tp-note')) {
            if (box.dataset.note === focusedNote && box !== active) {
              box.focus({ preventScroll: true })
              box.setSelectionRange(active.selectionStart, active.selectionEnd)
            }
          }
          if (keep !== null && keep.sid !== undefined) {
            let box
            for (const node of root.querySelectorAll('.tp-oi')) {
              if (node.dataset.oi === keep.sid) { box = node; break }
            }
            if (box !== undefined) {
              box.value = keep.value
              // preventScroll：恢复焦点时别让浏览器把列表滚到输入框（那会吃掉刚保存的滚动位置）
              try { box.focus({ preventScroll: true }); box.setSelectionRange(keep.pos, keep.pos) } catch { /* 忽略 */ }
            }
          }
          const next = root.querySelector('.tp-list')
          if (next && next !== list) restoreReading(next, savedReading)
          if (reader && findBlock(next, reader.key)?.querySelector('pre')?.textContent !== reader.full) reader.dialog.close()
        }
      }

      const renderRaw = () => {
        if (items.length === 0 || !ensureMounted()) {
          root.dataset.visible = 'false'
          if (lastHtml !== '') { content.replaceChildren(); lastHtml = '' }
          if (!items.length) savedReading = null
          return
        }
        root.dataset.visible = 'true'
        root.dataset.mode = floating ? 'pill' : collapsed ? 'bar' : 'window'
        const bell = `<button type="button" class="tp-bell" data-act="notify" title="${esc(bellTitle())}">${bellIcon()}</button>`
        const label = esc(badgeOf(items[0].kind))
        const subject = esc(items[0].pending.toolName || items[0].title)
        let html
        if (floating) {
          html = `<div class="tpc-pill" title="拖动调整位置，点击展开"><span aria-hidden="true">⠿</span><div class="tpc-pill-text"><div class="tpc-pill-label">${label}</div><div class="tpc-pill-title">${subject}</div></div><button type="button" class="tpc-pill-btn" data-act="expand">展开</button></div>`
        } else if (collapsed) {
          html = `<div class="tp-wrap tp-collapsed" data-act="expand"><button type="button" class="tp-heading" data-act="expand" aria-expanded="false">⏳ ${items.length} ${zh.pending} · ${label}</button>${bell}<span class="tp-arrow">▸</span></div>`
        } else {
          const single = items.length === 1 && items[0].kind === 'approval' ? explanationOf(items[0].pending) : null
          const title = `${label} · ${subject}`
          html = `<div class="tp-stage"><section class="tp-wrap tp-window tpc-panel" role="dialog" aria-label="${label}">
            <div class="tp-head tpc-head" data-act="collapse"><button type="button" class="tp-heading${single?.badge ? ' tp-with-status' : ''}" title="收起到对话顶部">${single?.badge ? `<span>${title}</span>${single.badge}` : title}</button>${bell}<button type="button" class="tpc-min" data-act="minimize" aria-label="最小化" title="最小化">—</button><span aria-hidden="true">⌃</span></div>
            <div class="tp-list" data-reading="${esc(JSON.stringify(items.map(readingKey)))}">${items.map(item => cardOf(item, single)).join('')}</div>${notifyPopoverHtml()}</section></div>`
        }
        if (collapsed && !floating) html += notifyPopoverHtml()
        if (html === lastHtml) return
        lastHtml = html
        content.innerHTML = html
        if (floating) choice.bindPill(content.querySelector('.tpc-pill'), () => changeMode('window'))
        layout()
        for (const { pending: p } of items) {
          if (!isGate(p)) continue
          const draft = noteOf(p)
          const box = root.querySelector(`[data-note="${draft.id}"]`)
          if (!box) continue
          box.value = draft.text
          box.closest('.tp-card').inert = !!(draft.sending || draft.done)
        }
      }

      const setMsg = (sessionId, text, isError = false) => {
        // 不用 CSS.escape（部分环境/浏览器下不可用）：遍历匹配 data-card-session。
        let box
        for (const el of root.querySelectorAll('[data-card-session]')) {
          if (el.dataset.cardSession === sessionId) { box = el.querySelector('.tp-msg'); break }
        }
        if (box === null || box === undefined) return
        if (text === undefined || text.length === 0) { box.hidden = true; box.textContent = ''; return }
        box.hidden = false
        box.dataset.error = String(isError)
        box.textContent = text
      }

      const reconcile = () => {
        let next
        try { next = collect() } catch (error) { console.warn('[dsh-top-pending] collect 失败', error); next = [] }
        if (DEBUG) {
          try {
            const snap = statusSource.getSnapshot?.()
            const pendingIds = []
            if (snap) for (const [id, st] of snap) if (st?.pendingInteraction) pendingIds.push(String(id).slice(0, 22) + ':' + st.pendingInteraction.kind)
            console.log('[dsh-top-pending][debug] status=' + (snap?.size ?? -1) + ' pending=' + JSON.stringify(pendingIds) + ' items=' + next.length)
          } catch { /* 忽略 */ }
        }
        items = next
        // 通知：新的待处理出现时（首次初始化不响，避免刷新页面乱响）。
        // windows 模式的 toast 由宿主 session/event 触发，这里只负责本地提示音；
        // browser 模式才由本页发 Web Notification。
        const currentIds = new Set(items.map((i) => i.sessionId))
        if (knownSessions !== null && notifyMode !== 'off') {
          const fresh = items.filter((i) => !knownSessions.has(i.sessionId) && notifyEvents[notifyKeyOf(i)] !== false)
          if (fresh.length > 0) {
            const action = notifyActionOf({
              mode: notifyMode,
              visible: document.visibilityState === 'visible',
              focused: document.hasFocus(),
              recentlyNoticed: !canNotice(),
            })
            if (action === 'chime') {
              chime()
              markNotice()
            } else if (action === 'browser') {
              systemNotify(fresh)
              markNotice()
            }
          }
        }
        knownSessions = currentIds
        const activeId = choice.readSessionId()
        const native = items.find(i => i.kind === 'question' && i.sessionId === activeId && !i.pending.review && i.pending.questions?.length)
        choice.syncNative(native)
        items = items.filter(i => i.kind !== 'question')
        const panel = panelState(panelKeys, items, collapsed, CHOICE_PREFS.expand)
        if (!items.length || [...panel.keys].some(key => !panelKeys.has(key))) {
          floating = false; notifyPop = false; drafts.clear()
        }
        panelKeys = panel.keys
        collapsed = panel.collapsed
        const alive = new Set(items.map((i) => i.sessionId))
        for (const key of [...drafts.keys()]) if (!alive.has(key)) drafts.delete(key)
        render()
      }

      // ---------- 应答（0.2.x：pending.answer）----------
      const respondApproval = async (item, outcome) => {
        const pending = item.pending
        if (pending.answerable === false) throw new Error(zh.expired)
        if (isGate(pending)) {
          const draft = noteOf(pending)
          const native = nativeGate(pending)
          if (native?.card.getAttribute('aria-busy') === 'true') throw Error(zh.sending)
          if (native && native.field.value !== draft.text) throw Error('上下两份批注不同，请核对后再提交')
          const current = () => !disposed && !draft.conflict && pending.sessionId === currentSessionId() &&
            statusSource.getSnapshot().get(pending.sessionId)?.pendingInteraction === pending &&
            nativeGate(pending)?.card.getAttribute('aria-busy') !== 'true'
          draft.locks = new Set()
          lockNative(draft, native)
          try { await sendGate(pending, outcome, draft, current) }
          finally {
            for (const panel of draft.locks) panel.inert = false
            delete draft.locks
          }
          return
        }
        await pending.answer(outcome)
      }

      /**
       * 提交整批回答。`payload` 必须就是 encodeAnswers() 的结果本身（官方
       * QuestionAnswer：`{ answers: [{ id, selected, custom? }] }`）——此处只校验并转发，
       * 不再包一层（v0.2.0 曾多包一层，导致主机侧 `(intermediate value).answers.map`）。
       */
      const respondQuestion = async (item, payload) => {
        const pending = item.pending
        if (pending.answerable === false) throw new Error(zh.expired)
        if (!isAnswerPayload(payload)) throw new Error(zh.badPayload)
        await pending.answer(payload)
      }

      // ---------- 事件 ----------
      function changeMode(mode) {
        floating = mode === 'pill'
        collapsed = mode !== 'window'
        notifyPop = false
        render()
        root.querySelector('button[data-act="expand"], .tp-heading')?.focus({ preventScroll: true })
      }
      const onClick = async (event) => {
        if (DEBUG) console.log('[dsh-top-pending][click] handler entered, target=' + (event?.target?.tagName ?? '?') + ' cls=' + String(event?.target?.className ?? '').slice(0, 40))
        const target = event.target instanceof Element ? event.target : null
        if (target === null) return
        const el = target.closest('[data-act]')
        if (el === null || !root.contains(el)) {
          if (DEBUG) console.log('[dsh-top-pending][click] return: el=' + (el === null ? 'null' : 'ok') + ' inRoot=' + (el !== null ? root.contains(el) : 'n/a'))
          return
        }
        const act = el.dataset.act
        if (act === 'zoom') { openReader(el); return }
        if (act === 'collapse') { changeMode('bar'); return }
        if (act === 'minimize') { changeMode('pill'); return }
        if (act === 'expand') { changeMode('window'); return }
        if (act === 'notify') { notifyPop = !notifyPop; notifyStatus = ''; render(); return }
        if (act === 'notify-mode') { await setNotifyMode(String(el.dataset.mode ?? 'off')); return }
        if (act === 'notify-test') { await testWindowsToast(); return }
        if (act === 'notify-event') return // 复选框由 change 事件处理
        const sessionId = el.dataset.session
        const item = items.find((i) => i.sessionId === sessionId)
        if (item === undefined || busy.has(sessionId)) {
          if (DEBUG) console.log('[dsh-top-pending][click] return: itemFound=' + (item !== undefined) + ' busy=' + busy.has(sessionId) + ' items=' + JSON.stringify(items.map((i) => i.sessionId)) + ' want=' + sessionId)
          return
        }
        if (act === 'open') { ctx.sessions?.open?.(sessionId); return }
        if (sessionId !== currentSessionId() || statusSource.getSnapshot().get(sessionId)?.pendingInteraction !== item.pending) { reconcile(); return }
        if (item.kind === 'permission' && (act !== 'pick' || !item.pending.questions[0].options?.some(o => o.label === el.dataset.label))) return

        // ---------- 审批 ----------
        if (act === 'approval') {
          if (item.kind !== 'approval') return
          const gate = isGate(item.pending) ? noteOf(item.pending) : null
          const card = el.closest('.tp-card')
          if (gate && card.querySelector('.tp-note')?.dataset.note !== gate.id) return
          if (gate) card.inert = true
          busy.add(sessionId)
          el.disabled = true
          try { setMsg(sessionId, zh.sending) } catch (error) { console.warn('[dsh-top-pending] setMsg 失败', error) }
          try {
            await respondApproval(item, el.dataset.outcome)
            reconcile()
          } catch (error) {
            console.warn('[dsh-top-pending] approval 失败:', error)
            if (items.some(i => i.pending === item.pending)) setMsg(sessionId, `${zh.failed}：${error?.message ?? error}`, true)
            el.disabled = false
          } finally {
            busy.delete(sessionId)
            if (gate && !gate.done) {
              const field = root.querySelector(`[data-note="${gate.id}"]`)
              if (field) field.closest('.tp-card').inert = false
            }
          }
          return
        }

        // ---------- 提问（可能是一批多题：分页作答，最后整批提交）----------
        const questions = Array.isArray(item.pending.questions) ? item.pending.questions : []
        const openDraft = draftOf(item)
        let text
        if (act === 'other') {
          for (const node of root.querySelectorAll('.tp-oi')) {
            if (node.dataset.oi === sessionId) { text = node.value; break }
          }
        }
        const outcome = applyAct({ questions, draft: openDraft }, { act, label: el.dataset.label, index: el.dataset.index, text })
        if (outcome.message !== undefined) {
          try { setMsg(sessionId, outcome.message, outcome.error === true) } catch { /* 忽略 */ }
          if (outcome.focus === true) {
            for (const node of root.querySelectorAll('.tp-oi')) {
              if (node.dataset.oi === sessionId) { try { node.focus() } catch { /* 忽略 */ } break }
            }
          }
          if (outcome.submit !== true) return
        }
        if (outcome.draft !== undefined) drafts.set(sessionId, outcome.draft)
        if (outcome.submit !== true) { render(); return }

        // ---------- 提交整批答案（缺口先跳到未答的那一题）----------
        const staged = drafts.get(sessionId) ?? openDraft
        const gap = fulfillGaps(staged)
        if (gap.draft !== undefined) {
          drafts.set(sessionId, gap.draft)
          try { setMsg(sessionId, gap.message, true) } catch { /* 忽略 */ }
          render()
          return
        }
        busy.add(sessionId)
        el.disabled = true
        if (DEBUG) console.log('[dsh-top-pending][click] submit batch= ' + questions.length + '题')
        try { setMsg(sessionId, zh.sending) } catch (error) { console.warn('[dsh-top-pending] setMsg 失败', error) }
        try {
          await respondQuestion(item, encodeAnswers(questions, staged.answers))
          if (DEBUG) console.log('[dsh-top-pending][click] answer ok')
          reconcile()
        } catch (error) {
          console.warn('[dsh-top-pending] answer 失败:', error)
          try { setMsg(sessionId, `${zh.failed}：${error?.message ?? error}`, true) } catch { /* 忽略 */ }
          el.disabled = false
        } finally { busy.delete(sessionId) }
      }

      root.addEventListener('click', onClick)

      // 回车提交「其他」
      const onKeydown = (event) => {
        if (event.key === 'Escape' && !collapsed && !reader?.dialog.open && !event.isComposing) {
          event.preventDefault(); event.stopPropagation(); changeMode('pill'); return
        }
        if (event.target?.dataset?.act === 'expand' && ['Enter', ' '].includes(event.key)) {
          event.preventDefault()
          event.stopPropagation()
          event.target.click()
          root.querySelector('.tp-note, .tp-heading')?.focus({ preventScroll: true })
          return
        }
        if (event.key !== 'Enter') return
        const target = event.target instanceof Element ? event.target : null
        if (target === null || !target.classList.contains('tp-oi')) return
        event.preventDefault()
        const sid = target.dataset.oi
        let btn
        for (const node of root.querySelectorAll('[data-act="other"]')) {
          if (node.dataset.session === sid) { btn = node; break }
        }
        if (btn !== undefined) onClick({ target: btn })
      }
      root.addEventListener('keydown', onKeydown)

      // 自定义文本实时写入草稿：翻页/重渲染后不丢。
      const onNote = ({ target }) => {
        if (!(target instanceof HTMLTextAreaElement)) return
        for (const { pending: p } of items) {
          if (!isGate(p)) continue
          const draft = noteOf(p)
          const native = nativeGate(p)
          const box = root.querySelector(`[data-note="${draft.id}"]`)
          if (target !== box && target !== native?.field) continue
          if (draft.conflict && native) {
            if (target === box) draft.text = target.value
            if (native.field.value === draft.text) {
              draft.conflict = false
              setMsg(p.sessionId, '')
            }
            return
          }
          const previous = draft.text
          draft.text = target.value
          if (target === box && native && native.field.value === previous) mirrorNote(native.field, draft.text)
          if (target !== box && box && box.value !== draft.text) box.value = draft.text
        }
      }
      document.addEventListener('input', onNote)
      const onInput = (event) => {
        const target = event.target instanceof Element ? event.target : null
        if (target === null || !target.classList.contains('tp-oi')) return
        const sid = target.dataset.oi
        const item = items.find((i) => i.sessionId === sid)
        if (item === undefined) return
        const questions = Array.isArray(item.pending.questions) ? item.pending.questions : []
        drafts.set(sid, setCustom(draftOf(item), questions, target.value))
      }
      root.addEventListener('input', onInput)

      // 通知设置复选框走 change（click 里不处理 notify-event）
      const onChange = (event) => {
        const target = event.target
        if (!(target instanceof HTMLInputElement)) return
        if (target.dataset.act !== 'notify-event') return
        setNotifyEvent(String(target.dataset.event ?? ''), target.checked)
      }
      root.addEventListener('change', onChange)

      // 点击面板/设置弹层以外的区域 → 收起设置弹层
      const onDocPointerDown = (event) => {
        if (!notifyPop) return
        const target = event.target instanceof Element ? event.target : null
        if (target !== null && (target.closest('#dsh-top-pending .tp-pop') !== null || target.closest('#dsh-top-pending .tp-bell') !== null)) return
        notifyPop = false
        render()
      }
      document.addEventListener('pointerdown', onDocPointerDown, true)

      // ---------- 可视化选项：设置页与转录行（React 只做薄壳，内容由 DOM 模块渲染）----------
      const ChoiceSettings = () => {
        const ref = React.useRef(null)
        React.useEffect(() => {
          const node = ref.current
          if (!node) return undefined
          let cleanup = null
          let cancelled = false
          void choice.mountSettings(node, notifyApi).then((fn) => {
            if (cancelled) {
              if (typeof fn === 'function') fn()
            } else {
              cleanup = fn
            }
          })
          return () => {
            cancelled = true
            if (typeof cleanup === 'function') cleanup()
          }
        }, [])
        return h('div', { ref })
      }
      try {
        ctx.slots.inject('settings.section', () => ctx.slots.register(
          { name: 'settings.section', id: 'dsh-top-pending-choice', order: 66, label: () => choiceText('settingsTab') },
          ChoiceSettings,
        ))
        ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register(
          { name: 'settings.plugins.tab', id: 'dsh-top-pending-choice', order: 71, label: () => choiceText('settingsTab') },
          ChoiceSettings,
        ))
      } catch (error) {
        console.warn('[dsh-top-pending] 待处理面板设置页注册失败', error)
      }

      const ChoiceRow = (props) => {
        const ref = React.useRef(null)
        React.useEffect(() => {
          if (props.phase !== 'result' && ref.current) choice.mountRow(ref.current, props)
        })
        return props.phase === 'result' ? h(ChoiceHistory, { ...props, key: props.callId }) : h('div', { ref })
      }
      function registerChoiceView(key) {
        return ctx.slots.inject('tool.call.toolview', () => ctx.slots.register(
          { name: 'tool.call.toolview', key, locale: 'dsh-top-pending' }, ChoiceRow,
        ))
      }
      try {
        registerChoiceView('let_user_choose')
      } catch (error) {
        console.warn('[dsh-top-pending] 独立式交互转录行注册失败', error)
      }

      // ---------- 工具调用探针注册（拿完整命令/参数）----------
      try {
        if (ctx.slots?.inject !== undefined) {
          ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
            name: 'conversation.input.left',
            id: 'dsh-top-pending-probe',
            order: 999,
          }, CommandProbe))
        }
      } catch (error) {
        console.warn('[dsh-top-pending] 探针注册失败（将不显示完整命令）', error)
      }

      // [DEBUG] 调试句柄（诊断期保留，可整体移除）
      if (DEBUG) {
        try {
          window.__dshTopPendingDebug = {
            ctx,
            statusSource,
            sessionsStore,
            collect: () => collect(),
            reconcile: () => reconcile(),
            fire: (el) => onClick({ target: el }),
          }
        } catch { /* 忽略 */ }
      }

      // ---------- 订阅 ----------
      reconcile()
      const unsubscribeStatus = typeof statusSource.subscribe === 'function'
        ? statusSource.subscribe(reconcile) ?? (() => {})
        : (() => {})
      const unsubscribeList = typeof sessionsStore?.subscribe === 'function'
        ? sessionsStore.subscribe(reconcile) ?? (() => {})
        : (() => {})

      // 启动时把本页设置同步给宿主：页面关掉后宿主仍按最后一次设置发通知。
      persistNotify()

      // 多窗口 / 多浏览器时避免「一个发浏览器通知、一个发宿主弹窗」：
      // 启动后以宿主里保存的模式为准（最后同步者胜），保证所有页面一致。
      const syncFromHost = async () => {
        try {
          const response = await fetch(NOTIFY_CONFIG_URL, { cache: 'no-store' })
          if (!response.ok) return
          const data = await response.json()
          const mode = data?.config?.mode
          if (typeof mode === 'string' && NOTIFY_MODES.has(mode) && mode !== notifyMode) {
            notifyMode = mode
            try { localStorage.setItem(NOTIFY_MODE_KEY, mode) } catch { /* ignore */ }
            render()
          }
          if (data?.availability) hostAvailability = data.availability
        } catch { /* 老宿主没有 GET 时保持本地设置 */ }
      }
      void syncFromHost()

      document.addEventListener('visibilitychange', reportPresenceSoon)
      window.addEventListener('focus', reportPresenceSoon)
      window.addEventListener('blur', reportPresenceSoon)
      const presenceHeartbeat = setInterval(() => {
        if (document.visibilityState === 'visible') reportPresence()
      }, 10_000)
      reportPresence()

      // 会话切换/挂载点重建：DOM 变化时重定位；当前会话 id 变化时重渲染。
      let lastSessionId
      const observer = new MutationObserver(() => {
        const id = currentSessionId()
        if (id !== lastSessionId) {
          lastSessionId = id
          scheduleReconcile()
          return
        }
        if (items.length && root.dataset.visible !== 'true' && currentSessionId() && document.querySelector('[data-conversation-region="chat"] [data-conversation-scroll]')) render()
        else ensureMounted()
        syncNotes()
        publishGate()
      })
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-conversation-session'] })

      // ---------- 清理 ----------
      const dispose = () => {
        disposed = true
        publishGate()
        document.removeEventListener('input', onNote)
        stopChoice()
        releaseAskView?.()
        unsubscribeStatus()
        unsubscribeList()
        observer.disconnect()
        if (probeTimer !== 0) clearTimeout(probeTimer)
        if (presenceTimer !== 0) clearTimeout(presenceTimer)
        clearInterval(presenceHeartbeat)
        document.removeEventListener('visibilitychange', reportPresenceSoon)
        window.removeEventListener('focus', reportPresenceSoon)
        window.removeEventListener('blur', reportPresenceSoon)
        if (syncTimer !== 0) clearTimeout(syncTimer)
        reader?.dialog.close()
        root.removeEventListener('scroll', rememberScroll, true)
        root.removeEventListener('click', onClick)
        root.removeEventListener('keydown', onKeydown)
        root.removeEventListener('input', onInput)
        root.removeEventListener('change', onChange)
        document.removeEventListener('pointerdown', onDocPointerDown, true)
        bounds?.disconnect()
        window.removeEventListener('resize', layout)
        root.remove()
        document.getElementById(STYLE_ID)?.remove()
        if (window.__dshTopPendingDispose === dispose) window.__dshTopPendingDispose = undefined
        if (DEBUG) { try { delete window.__dshTopPendingDebug } catch { /* 忽略 */ } }
      }
      // 暴露给下一次 apply：重复挂载时先拆掉本实例，避免面板叠加。
      window.__dshTopPendingDispose = dispose
      return dispose
    }

    exports.apply = apply
    // 依赖声明：`uiSession.sessionStatus` 必须单独列出。
    // 从 DSH 0.2.3 起，状态表不再挂在 `uiSession` 本体上，而是由独立的客户端包
    // （dsh-client-ui-session-status）以子服务名 `uiSession.sessionStatus` 注册，
    // 其构造依赖 uiSession 的 pendingInteractions，因此注册必然晚于 `uiSession`。
    // 只声明 'uiSession' 时 Cordis 会提前调用 apply —— 此时读子服务得到 undefined，
    // 插件走进"不可用则禁用"的分支静默退出（顶部面板与提示音消失，而弹窗模块因为
    // 先于检查启动仍然活着，表现为"弹窗容器在、面板不在"）。显式声明子服务名后，
    // Cordis 会等它注册完成再调用 apply。
    exports.inject = ['sessions', 'uiSession', 'uiSession.sessionStatus', 'slots', 'locale']
    // 纯逻辑导出（node:test 直接验证；浏览器侧不使用）
    exports.__test = {
      isGate, sendGate, gatePublisher, settingsDraft, settingsPayload, panelState,
      readingKey, readingBlock, readerText, captureReading, restoreReading, choiceHistory, fixedActions, panelBounds, gateExplanation, approvalReason,
      blankAnswer, isAnswered, isCompleted, questionSig, freshDraft, firstIncomplete,
      encodeAnswers, isAnswerPayload, pickOption, setCustom, skipAt, gotoIndex, answerLabel, questionPage,
      applyAct, fulfillGaps, placePanelBeforeScroll,
      choiceBuildAnswers, choiceMissingRequired, choiceModeOf, choiceInitialDraft, choiceReadArgs, notifyActionOf,
      createChoiceModule,
      DEFAULT_NOTIFY_EVENTS, normalizeNotifyMode, normalizeNotifyEvents, notifyKeyOf,
    }
    return module.exports
  },
})
