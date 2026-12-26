/* In-browser fake ADG gateway. Task/session state is simulated;
   game information and images come from the public API snapshot. */
import { Requests, Notifications, Pipeline, taskMessage, relayMessage } from '@adg/protocol';
import snapshot from '../../data/demo-games.json';
import { clock } from '../scenarios/clock.ts';
import type { GameRoutine, UsageRow, RequestMethod, RequestParams, RequestResult, NotificationMethod, NotificationParams } from '@adg/protocol';

export interface RpcCall { method: string; params?: any }
/* params AND results compile-time typed; runtime zod check under ?validate=1 */
type Handler<M extends RequestMethod = RequestMethod> = (params: RequestParams<M>, push: <N extends NotificationMethod>(m: N, p: NotificationParams<N>) => void) => RequestResult<M> | Promise<RequestResult<M>>;

const VALIDATE = new URLSearchParams(location.search).has('validate');
const later = (run: () => void, ms: number) => clock.schedule(run, ms);

/* capabilities the plugins actually gate on — derived from every Requests entry's `capability` */
/* 测试版功能 (实时模式, 实时操作 and the page that turns them on) are left out, as they are in the app until someone turns them on */
const TEST_ONLY = new Set(['beta', 'live-mode', 'live-control']);
const CAPABILITIES = [...new Set(Object.values(Requests as Record<string, { capability: string | null }>).map(r => r.capability).filter(Boolean))].filter(id => !TEST_ONLY.has(id!)).map(id => ({ id: id!, version: 1 }));

const OPT_REPLY = '脚本包有 2 处改动（草稿，等你确认）；卡住时间按日志节奏调成 60 秒；存了技能「清体力前先关活动公告」。';

/** A 日常 / 周常 a script's log ticks off: `minutesAgo` it did, absent: not yet in this period. */
function ticked(id: string, name: string, period: 'daily' | 'weekly', script: string, log: string, minutesAgo?: number): GameRoutine {
  return { id, name, period, from: 'script:' + script, links: [`${script} 日志「${log}」`],
    ...(minutesAgo === undefined ? {} : { done: { at: Date.now() - minutesAgo * 60e3, by: 'log' as const, detail: log, script } }) };
}

/* ----- world state ----- */
export const world = {
  sessions: [
    { id: 's-home', title: 'MultiGameAssistant', updatedAt: Date.now() - 60e3, running: false, blank: false, live: false, home: 'main' },
    { id: 's-scripts', title: '优化脚本：三月七小助手', updatedAt: Date.now() - 300e3, running: false, blank: false, live: false, role: 'scripts', requestedBy: 'MultiGameAssistant', home: 'scripts' },
    { id: 's-daily', title: '排每天早上的日常', updatedAt: Date.now() - 3600e3, running: false, blank: false, live: false, cwd: 'D:\\MGA\\workspace', role: 'pipelines', requestedBy: '你', home: 'pipelines' },
    { id: 's-emu', title: '看模拟器是否在运行', updatedAt: Date.now() - 7200e3, running: false, blank: false, live: false },
    // an agent keeps one conversation: the diagnosis waiting on an approval goes on in 干预助手's own
    { id: 's-iv', title: '干预助手', updatedAt: Date.now() - 200e3, running: false, blank: false, live: false, role: 'intervene', home: 'intervene' },
    { id: 's-game', title: '游戏信息：崩坏：星穹铁道', updatedAt: Date.now() - 400e3, running: false, blank: false, live: false, role: 'games', requestedBy: '定时', home: 'games' },
  ] as any[],
  scripts: [
    { id: 'emu-daily', name: 'MAA', packId: 'maa', source: { kind: 'local' as const, path: 'D:\\MGA\\tools\\emu-daily' }, current: 'local', dir: 'D:\\MGA\\tools\\emu-daily', versions: [{ version: '1.2.0', dir: 'D:\\MGA\\tools\\emu-daily', installedAt: Date.now() - 30 * 864e5, current: true }], channels: {}, addedAt: Date.now() - 30 * 864e5, enabled: true, summary: { state: 'done' as const, at: Date.now() - 20 * 864e5, text: '模拟器上的每日任务，自动领取奖励。' } },
    { id: 'desk-daily', name: 'MaaEnd', packId: 'maaend', source: { kind: 'local' as const, path: 'D:\\MGA\\tools\\desk-daily' }, current: 'local', dir: 'D:\\MGA\\tools\\desk-daily', versions: [{ version: '1.0.4', dir: 'D:\\MGA\\tools\\desk-daily', installedAt: Date.now() - 60 * 864e5, current: true }], channels: {}, addedAt: Date.now() - 60 * 864e5, enabled: true, summary: { state: 'done' as const, at: Date.now() - 20 * 864e5, text: '桌面上的每日任务合集。' } },
    { id: 'daily-helper', name: '三月七小助手', packId: 'march7th', optimize: { runs: 5, due: 'runs' as const }, source: { kind: 'local' as const, path: 'D:\\Scripts\\March7thAssistant' }, current: 'local', dir: 'D:\\Scripts\\March7thAssistant', versions: [{ version: '1.1.0', dir: 'D:\\Scripts\\March7thAssistant', installedAt: Date.now() - 10 * 864e5, current: true }], channels: {}, addedAt: Date.now() - 10 * 864e5, enabled: true, summary: { state: 'done' as const, at: Date.now() - 20 * 864e5, text: '配置驱动的桌面自动化脚本。' } },
  ] as any[],
  runs: [
    { id: 'run-1', scriptId: 'emu-daily', scriptName: 'MAA', taskId: 'daily', taskTitle: '日常任务', params: {}, state: 'succeeded', startedAt: Date.now() - 5000e3, endedAt: Date.now() - 4800e3, command: ['MAA.exe', '--task', 'daily'], resources: ['adb'], tags: [], warnings: [], kind: 'task', outcome: '成功' },
    { id: 'run-2', scriptId: 'desk-daily', scriptName: 'MaaEnd', taskId: 'clear', taskTitle: '清体力', params: {}, state: 'succeeded', startedAt: Date.now() - 4800e3, endedAt: Date.now() - 4600e3, command: ['MaaEnd.exe', '--task', 'clear'], resources: ['backdesk'], background: true, tags: [], warnings: [], kind: 'task', outcome: '成功' },
    { id: 'run-3', scriptId: 'daily-helper', scriptName: '三月七小助手', taskId: 'farm', taskTitle: '材料速刷', params: {}, state: 'failed', startedAt: Date.now() - 1200e3, endedAt: Date.now() - 1100e3, command: ['March7thAssistant.exe', '--task', 'farm'], resources: ['backdesk'], background: true, tags: ['unknown-screen'], warnings: [], kind: 'task', outcome: '遇到了不认识的界面' },
    { id: 'run-4', scriptId: 'desk-daily', scriptName: 'MaaEnd', taskId: 'claim', taskTitle: '领奖励', params: {}, state: 'running', startedAt: Date.now() - 100e3, command: ['MaaEnd.exe', '--task', 'claim'], resources: ['backdesk'], background: true, tags: [], warnings: [], kind: 'task' },
  ] as any[],
  incidents: [
    {
      id: 'inc-1', runId: 'run-3', scriptId: 'daily-helper', scriptName: '三月七小助手', taskId: 'farm', taskTitle: '材料速刷',
      kind: 'error' as const, severity: 'error' as const, tag: 'unknown-screen',
      title: '三月七小助手 · 材料速刷：出错 — 遇到了不认识的界面',
      detail: '出错：遇到了不认识的界面',
      lines: ['[09:00:12] 第 2 次作战完成', '[09:00:14] 第 3 次作战开始', '[09:00:21] 出错：遇到了不认识的界面'],
      status: 'open' as const, createdAt: Date.now() - 900e3, updatedAt: Date.now() - 900e3,
      steps: [
        { at: Date.now() - 890e3, action: 'restart' as const, by: 'rule' as const, ok: false, detail: '按脚本包的办法重新运行' },
        { at: Date.now() - 880e3, action: 'intervene' as const, by: 'rule' as const, ok: true, detail: '截图，交给 agent 处理' },
      ],
      screenshot: false,
    },
    {
      id: 'inc-0', runId: 'run-2', scriptId: 'desk-daily', scriptName: 'MaaEnd', taskId: 'clear', taskTitle: '清体力',
      kind: 'stalled' as const, severity: 'warning' as const, tag: 'link-lost',
      title: 'MaaEnd · 清体力：断线',
      detail: '连接中断，长时间没有新日志',
      lines: ['[08:12:04] 正在结算…', '[08:19:51] 无新日志'],
      status: 'resolved' as const, resolution: '自动重跑成功', createdAt: Date.now() - 20000e3, updatedAt: Date.now() - 19000e3,
      steps: [
        { at: Date.now() - 19900e3, action: 'restart' as const, by: 'rule' as const, ok: true, detail: '按脚本包的办法重新运行' },
      ],
      screenshot: false,
    },
  ] as any[],
  interventions: [
    { id: 'iv-1', incidentId: 'inc-1', runId: 'run-3', sessionId: 's-iv', title: '干预：三月七小助手 · 材料速刷', mode: 'act' as const, state: 'running' as const, paused: true, startedAt: Date.now() - 880e3 },
  ] as any[],
  pipeline: Pipeline.parse({
    id: 'morning-daily', name: '每天早上的日常',
    nodes: [
      { id: 'emu', kind: 'script-task', title: 'MAA · 日常任务', scriptId: 'emu-daily', taskId: 'daily', params: {}, position: { x: 60, y: 60 } },
      { id: 'clear', kind: 'script-task', title: 'MaaEnd · 清体力', scriptId: 'desk-daily', taskId: 'clear', params: {}, position: { x: 60, y: 190 } },
      { id: 'farm', kind: 'script-task', title: '三月七小助手 · 材料速刷', scriptId: 'daily-helper', taskId: 'farm', params: {}, position: { x: 60, y: 320 } },
      { id: 'done', kind: 'notify', title: '发消息', text: '日常都跑完了', position: { x: 360, y: 190 } },
    ],
    edges: ['emu', 'clear', 'farm'].map((f: string) => ({ from: f, to: 'done', when: 'always' })),
    schedule: { enabled: true, times: ['06:30'], days: [], catchUpMinutes: 30 },
  }),
  /* work the main agent handed on, and 监控's hand-off to 干预助手 */
  handOffs: [
    { id: 'h-opt', fromSession: 's-home', callId: 'd1', by: 'MultiGameAssistant', to: 'scripts', toSession: 's-scripts', title: '优化脚本：三月七小助手',
      task: '最近 5 次都跑通了：按这些运行重新总结脚本包，调卡住时间，把走通的步骤存成技能。', state: 'done' as const,
      reply: OPT_REPLY, startedAt: Date.now() - 420e3, endedAt: Date.now() - 300e3 },
    { id: 'h-iv', fromSession: 's-home', by: '监控', to: 'intervene', toSession: 's-iv', title: '三月七小助手 · 材料速刷：遇到了不认识的界面',
      task: '脚本停在一个不认识的界面，看看画面，能处理就处理。', state: 'running' as const, startedAt: Date.now() - 200e3 },
  ] as any[],
  /* the homepage canvas's pipeline, as the app draws it */
  early: Pipeline.parse({
    id: 'early-daily', name: '早间日常',
    nodes: [
      { id: 'maa', kind: 'script-task', title: 'MAA · 日常', scriptId: 'emu-daily', taskId: 'daily', params: {}, position: { x: 140, y: 40 } },
      { id: 'm7d', kind: 'script-task', title: '三月七 · 日常', scriptId: 'daily-helper', taskId: 'daily', params: {}, position: { x: 140, y: 260 } },
      { id: 'm7s', kind: 'script-task', title: '三月七 · 清体力', scriptId: 'daily-helper', taskId: 'clear', params: {}, position: { x: 440, y: 260 } },
      { id: 'agent', kind: 'agent', title: '查活动进度', prompt: '进游戏看看各活动还有哪些没做完，记下快结束的', waitForAll: true, position: { x: 440, y: 40 } },
      { id: 'feishu', kind: 'notify', title: '发飞书', text: '早间日常跑完了，附上各游戏进度', position: { x: 740, y: 150 } },
    ],
    edges: [
      { from: 'maa', to: 'agent', when: 'always' }, { from: 'm7d', to: 'm7s', when: 'always' }, { from: 'm7s', to: 'agent', when: 'always' },
      { from: 'agent', to: 'feishu', when: 'always' },
    ],
    schedule: { enabled: true, times: ['09:00'], days: [1, 2, 3, 4, 5], catchUpMinutes: 30 },
  }),
  /* scripts set to run on the background desktop (后台桌面) */
  background: ['desk-daily'] as string[],
  /* 日常 · 周常 as the script packs list them, ticked off by the scripts' own logs */
  routines: {
    farecho: [
      ticked('base', '基建换班', 'daily', 'MAA', '完成任务: 基建换班', 62), ticked('sanity', '理智作战', 'daily', 'MAA', '完成任务: 理智作战', 48),
      ticked('recruit', '自动公招', 'daily', 'MAA', '完成任务: 自动公招', 44), ticked('credit', '信用收支', 'daily', 'MAA', '完成任务: 信用收支', 41),
      ticked('award', '领取奖励', 'daily', 'MAA', '完成任务: 领取奖励', 38), ticked('annihilation', '剿灭作战', 'weekly', 'MAA', '本周剿灭已完成'),
    ],
    frostland: [
      { id: 'own-daily', name: '每日事务', period: 'daily' as const, from: 'own', links: [], done: { at: Date.now() - 30 * 60e3, by: 'user' as const } },
      { id: 'own-weekly', name: '每周事务', period: 'weekly' as const, from: 'own', links: [] },
    ],
    startrail: [
      ticked('daily-training', '每日实训', 'daily', '三月七小助手', '每日实训已完成', 55), ticked('power', '清体力', 'daily', '三月七小助手', '清体力'),
      ticked('echo-of-war', '历战余响', 'weekly', '三月七小助手', '历战余响本周奖励次数已用完', 50), ticked('divergent', '差分宇宙', 'weekly', '三月七小助手', '差分宇宙固定次数已全部完成'),
    ],
  } as Record<string, GameRoutine[]>,
  feishu: { appId: 'cli_a1b2c3d4e5f60718', enabled: true, connected: true, bot: 'MGA 助手', users: [{ openId: 'ou_demo', name: '演示用户' }] },
};

/* session event fixtures (valid SessionEvent records) */
let seq = 0;
const ev = (type: string, extra: any = {}) => ({ type, seq: seq++, time: Date.now() - (60 - seq) * 1000, turn: 1, step: 1, timing: { tokenChunks: 4 }, ...extra });
const text = (t: string) => [{ type: 'text' as const, text: t }];
export const sessionEvents: Record<string, any[]> = {
  's-home': [
    ev('turn/start'),
    ev('user/message', { messageId: 'h1', content: text('三月七小助手这周都跑通了，帮我优化一下脚本'), origin: { kind: 'user', human: true } }),
    ev('step/start', { step: 1 }),
    ev('assistant/message', { messageId: 'h2', content: [{ type: 'other', kind: 'tool-call', callId: 'd1', name: 'agent_delegate', arguments: '{"agent":"脚本助手","task":"优化脚本：三月七小助手"}' }] }),
    ev('tool/call', { callId: 'd1', name: 'agent_delegate', arguments: '{"agent":"脚本助手","task":"优化脚本：三月七小助手"}' }),
    ev('tool/result', { callId: 'd1', isError: false, content: text('已交给「脚本助手」') }),
    ev('assistant/message', { messageId: 'h3', content: text('交给「脚本助手」了，它做完会回到这里。') }),
    ev('step/end', { step: 1 }),
    ev('turn/end', { reason: { kind: 'completed' } }),
    ev('turn/start', { turn: 2 }),
    ev('user/message', { turn: 2, messageId: 'h4', content: text(relayMessage({ agent: '脚本助手', asker: '你', title: '优化脚本：三月七小助手', ok: true, reply: OPT_REPLY })), origin: { kind: 'handoff', human: false } }),
    ev('step/start', { turn: 2, step: 1 }),
    ev('assistant/message', { turn: 2, messageId: 'h5', content: text('优化好了：脚本包有 2 处改动等你确认，卡住时间调成 60 秒，还存了一个技能「清体力前先关活动公告」。') }),
    ev('step/end', { turn: 2, step: 1 }),
    ev('turn/end', { turn: 2, reason: { kind: 'completed' } }),
  ],
  's-scripts': [
    ev('turn/start'),
    ev('user/message', { messageId: 'o1', content: text(taskMessage('MultiGameAssistant', '优化脚本：三月七小助手', '最近 5 次都跑通了：按这些运行重新总结脚本包，调卡住时间，把走通的步骤存成技能。', true)), origin: { kind: 'handoff', human: false } }),
    ev('step/start', { step: 1 }),
    ev('assistant/message', { messageId: 'o2', content: text(OPT_REPLY) }),
    ev('step/end', { step: 1 }),
    ev('turn/end', { reason: { kind: 'completed' } }),
  ],
  's-iv': [
    ev('turn/start'),
    ev('user/message', { messageId: 'v1', content: text(taskMessage('监控', 'MaaEnd · 清体力：断线', '连接中断，长时间没有新日志；自动重跑已经成功，确认一下还要不要处理。', true)), origin: { kind: 'handoff', human: false } }),
    ev('step/start', { step: 1 }),
    ev('assistant/message', { messageId: 'v2', content: text('看过了：重跑后清体力已经完成，不用再处理。') }),
    ev('step/end', { step: 1 }),
    ev('turn/end', { reason: { kind: 'completed' } }),
    ev('turn/start', { turn: 2 }),
    ev('user/message', { turn: 2, messageId: 'm1', content: text(taskMessage('监控', '三月七小助手 · 材料速刷：遇到了不认识的界面', '昨晚的日常为什么失败？脚本停在一个不认识的界面，看看画面，能处理就处理。', true)), origin: { kind: 'handoff', human: false } }),
    ev('step/start', { turn: 2, step: 1 }),
    ev('assistant/message', { turn: 2, messageId: 'm2', content: [{ type: 'other', kind: 'tool-call', callId: 'c1', name: 'read_log', arguments: '{"path":"logs/run.log"}' }] }),
    ev('tool/call', { turn: 2, callId: 'c1', name: 'read_log', arguments: '{"path":"logs/run.log"}' }),
    ev('tool/result', { turn: 2, callId: 'c1', isError: false, content: text('[09:00:21] 模拟器卡在启动页，等待超时') }),
    ev('assistant/message', { turn: 2, messageId: 'm2b', content: text('模拟器卡在启动页，需要重启才能恢复。') }),
    ev('step/end', { turn: 2, step: 1 }),
    ev('step/start', { turn: 2, step: 2 }),
    ev('tool/call', { turn: 2, callId: 'c2', name: 'pwsh', arguments: '{\"cmd\":\"Restart-Emulator\"}' }),
    ev('approval/asked', { turn: 2, approvalId: 'ap-1', toolName: 'pwsh', callId: 'c2', reason: '需要你的批准：重启模拟器' }),
  ],
  's-daily': [
    ev('turn/start'),
    ev('user/message', { messageId: 'm1', content: text('把日常跑一下'), origin: { kind: 'user', human: true } }),
    ev('step/start', { step: 1 }),
    ev('assistant/message', { messageId: 'm2', content: text('已排进今天 06:30 的流水线，3 个任务，预计 4 分钟。') }),
    ev('step/end', { step: 1 }),
    ev('turn/end', { reason: { kind: 'completed' } }),
  ],
  's-emu': [
    ev('turn/start'),
    ev('user/message', { messageId: 'm1', content: text('看看模拟器现在是不是在运行'), origin: { kind: 'user', human: true } }),
    ev('step/start', { step: 1 }),
    ev('assistant/message', { messageId: 'm2', content: text('查过了：没有找到模拟器进程，现在没在运行。') }),
    ev('step/end', { step: 1 }),
    ev('turn/end', { reason: { kind: 'completed' } }),
  ],
  's-game': [
    ev('turn/start'),
    ev('system/message', { text: '游戏信息读取会话' }),
    ev('assistant/message', { messageId: 'm2', content: text('API 活动信息：' + snapshot.activities.filter(a => a.game === 'startrail').slice(0, 3).map(a => a.name).join('、') + '。这里只演示读取流程，不读取真实游戏进度。') }),
    ev('turn/end', { reason: { kind: 'completed' } }),
  ],
};

/* each script's stall time is learned from its own successful runs */
const monitorSettings = {
  defaultStallSeconds: 60, notifyWarnings: true, screenshot: false, keepScreenshotDays: 3, intervene: 'act' as const, interventionsPerDay: 200,
  scriptStall: {
    'emu-daily': { seconds: 150, by: 'learned' as const, samples: [92, 118, 131, 140, 126], at: Date.now() - 2 * 864e5 },
    'desk-daily': { seconds: 90, by: 'learned' as const, samples: [48, 61, 70, 55, 66], at: Date.now() - 3 * 864e5 },
    'daily-helper': { seconds: 60, by: 'agent' as const, samples: [], at: Date.now() - 864e5, note: '加载关卡时最多安静 50 秒' },
  },
};
/* 技能: script packs, game packs and skills downloaded from the 技能库, the user's own and the core ones */
const skill = (name: string, description: string, extra: object = {}) => ({ name, description, source: 'hub', provider: 'runtime', path: 'D:\\MGA\\skills\\' + name, modelInvocable: true, userInvocable: true, ...extra });
const demoSkills = [
  skill('maa', 'MAA 怎么装、有哪些任务、运行前改哪些设置。', { kind: 'script-pack', pack: 'maa', owner: { scripts: ['emu-daily'], games: ['farecho'] } }),
  skill('maaend', 'MaaEnd 怎么装、有哪些任务、运行前改哪些设置。', { kind: 'script-pack', pack: 'maaend', owner: { scripts: ['desk-daily'], games: ['frostland'] } }),
  skill('march7th', '三月七小助手怎么装、有哪些任务、运行前改哪些设置。', { kind: 'script-pack', pack: 'march7th', owner: { scripts: ['daily-helper'], games: ['startrail'] } }),
  skill('farecho', '明日方舟的活动从 PRTS 读，游戏里怎么看活动进度。', { kind: 'game-pack', owner: { games: ['farecho'] } }),
  skill('frostland', '明日方舟：终末地的活动从 SRA 公共 API 读。', { kind: 'game-pack', owner: { games: ['frostland'] } }),
  skill('startrail', '崩坏：星穹铁道的活动从 SRA 公共 API 和 B 站游戏 WIKI 读。', { kind: 'game-pack', owner: { games: ['startrail'] } }),
  skill('startrail-events', '进入活动页，按剩余天数查看各活动的进度。', { owner: { games: ['startrail'] } }),
  skill('farecho-base-shift', '基建换班前先看干员心情，避免排班冲突。', { owner: { games: ['farecho'] } }),
  skill('frostland-weekly', '终末地每周任务的入口和领取顺序。', { owner: { games: ['frostland'] } }),
  skill('maa-copilot', '用 MAA 自动战斗打指定关卡。', { owner: { scripts: ['emu-daily'], games: ['farecho'] } }),
  skill('close-event-notice', '清体力前先关闭活动公告弹窗，再继续执行。', { source: 'custom', owner: { scripts: ['daily-helper'], games: ['startrail'] }, removable: true }),
  skill('pipeline-planning', '把多个脚本任务排成流水线，处理资源冲突。', { source: 'custom', removable: true }),
  skill('script-analysis', '读懂一个陌生脚本，写出脚本包和使用说明。', { source: 'bundled' }),
  skill('intervene-basics', '脚本卡住或出错时，先确认还要不要处理，再看画面动手。', { source: 'bundled' }),
];
/* what the 技能库 has: the ones downloaded here */
const HUB_REPO = 'MultiGameAssistant/skills';
const hubItem = (name: string, title: string, kind: 'game' | 'script' | 'general', extra: object = {}) => ({
  name, title, description: demoSkills.find(k => k.name === name)?.description ?? title, kind, games: [] as string[], scripts: [] as string[], repo: HUB_REPO, author: 'MultiGameAssistant',
  path: name, hash: name + '-3', version: '1.2.0', history: [{ version: '1.1.0' }, { version: '1.0.0' }],
  installed: { at: Date.now() - 6 * 864e5, update: false, version: '1.2.0' }, ...extra,
});
const hubItems = [
  hubItem('maa', 'MAA', 'script', { pack: 'script', games: ['farecho'], scripts: ['maa'] }),
  hubItem('maaend', 'MaaEnd', 'script', { pack: 'script', games: ['frostland'], scripts: ['maaend'] }),
  hubItem('march7th', '三月七小助手', 'script', { pack: 'script', games: ['startrail'], scripts: ['march7th'] }),
  hubItem('farecho', '明日方舟', 'game', { pack: 'game', game: 'farecho', sra: ['ak'], games: ['farecho'] }),
  hubItem('frostland', '明日方舟：终末地', 'game', { pack: 'game', game: 'frostland', sra: ['end'], games: ['frostland'] }),
  hubItem('startrail', '崩坏：星穹铁道', 'game', { pack: 'game', game: 'startrail', sra: ['sr'], games: ['startrail'] }),
  hubItem('startrail-events', 'startrail-events', 'game', { games: ['startrail'] }),
  hubItem('farecho-base-shift', 'farecho-base-shift', 'game', { games: ['farecho'] }),
  hubItem('frostland-weekly', 'frostland-weekly', 'game', { games: ['frostland'] }),
  hubItem('maa-copilot', 'maa-copilot', 'script', { games: ['farecho'], scripts: ['maa'] }),
];
/* timed tasks on 定时: at set times one agent is handed one piece of work in plain words */
const timetable = (times: string[], days: number[] = []) => ({ enabled: true, times, days, catchUpMinutes: 30 });
const demoTasks = [
  { id: 'task-news', agent: 'games', title: '看新版本和公告', prompt: '看各个游戏最近一天的新版本、维护和重要公告，有变化的用一两句话说明，没有就说没有。', schedule: timetable(['12:30']),
    lastRun: { id: 'tr-1', taskId: 'task-news', trigger: { kind: 'schedule' as const }, state: 'done' as const, outcome: '昨天没有新版本和维护公告。', startedAt: Date.now() - 864e5, endedAt: Date.now() - 864e5 + 90e3 } },
  { id: 'task-updates', agent: 'scripts', title: '检查脚本有没有新版本', prompt: '检查已安装的脚本有没有新版本，有的话说明更新了什么；先不要安装。', schedule: timetable(['08:00'], [1, 2, 3, 4, 5]) },
  { id: 'task-night', agent: 'intervene', title: '汇总夜里的异常', prompt: '汇总最近 12 小时运行里出过的异常：哪些已经自动处理了，哪些还要我管、该怎么做。', schedule: timetable(['07:30']) },
];
/* the QQ official bot, connected beside Feishu */
const qqChecks = [{ id: 'config', label: 'AppID 和 AppSecret', ok: true }, { id: 'bot', label: '机器人信息', ok: true, detail: 'MGA 助手' }, { id: 'ws', label: 'WebSocket 连接', ok: true }, { id: 'users', label: '已允许用户', ok: true }];
const qqView = () => ({ settings: { enabled: true, appId: '102458731', allowedUsers: [{ openId: 'D3A1F07C9B2E4D61', name: '演示用户', addedAt: Date.now() - 2 * 864e5 }] }, secretConfigured: true, pending: [] });
export const lastRun: { current: any } = { current: null };
const initialWorld = structuredClone(world);
const initialEvents = structuredClone(sessionEvents);
const followed = new Set<string>();
export function resetWorld() {
  Object.assign(world, structuredClone(initialWorld));
  for (const key of Object.keys(sessionEvents)) delete sessionEvents[key];
  Object.assign(sessionEvents, structuredClone(initialEvents));
  followed.clear();
  lastRun.current = null;
  emit('approval/resolved', { approvalId: 'ap-1', outcome: 'rejected' });
}
export { ev, text };

/** The next time the local clock reads hh:mm (on that weekday, when given). */
function nextClock(hour: number, minute: number, weekday?: number) {
  const at = new Date();
  at.setHours(hour, minute, 0, 0);
  while (at.getTime() <= Date.now() || (weekday !== undefined && at.getDay() !== weekday)) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** The script page's 启动游戏: PC game scripts can run on the background desktop. */
function launchView(scriptId: string) {
  if (scriptId === 'emu-daily') return { settings: { mode: 'auto' as const, androidPackage: 'com.hypergryph.arknights' }, game: { name: '明日方舟', androidPackage: 'com.hypergryph.arknights', selfLaunch: '脚本会自己在模拟器里打开游戏' }, uses: { adb: true, desktop: false } };
  return { settings: { mode: 'auto' as const, background: world.background.includes(scriptId) }, game: { name: scriptId === 'desk-daily' ? '明日方舟：终末地' : '崩坏：星穹铁道', selfLaunch: '脚本会自己启动游戏' }, uses: { adb: false, desktop: true },
    ...(scriptId === 'daily-helper' ? { background: { support: 'yes' as const, resolution: '1920x1080' } } : {}) };
}
/** 设置 → 后台桌面: set up, signed in, one run in it. */
const backdesk = () => ({
  state: 'ready' as const, text: '后台桌面正在运行，窗口已隐藏', settings: { width: 1920, height: 1080 }, session: 3, windowVisible: false, setupDone: true, noPassword: false, runs: 1, logFile: 'D:\\MGA\\logs\\backdesk.log',
});
/** 设置 → 用量: a week of made-up calls, busiest in the hours the daily pipelines run. */
const USED = [
  { agent: 'main', sub: false, provider: 'deepseek', model: 'deepseek-chat', hour: 9, calls: 14, input: 46e3, output: 9e3, cacheRead: 390e3 },
  { agent: 'intervene', sub: true, provider: 'claude', model: 'claude-sonnet', hour: 9, calls: 9, input: 38e3, output: 6e3, cacheRead: 210e3 },
  { agent: 'games', sub: false, provider: 'deepseek', model: 'deepseek-chat', hour: 12, calls: 11, input: 52e3, output: 8e3, cacheRead: 260e3 },
  { agent: 'scripts', sub: true, provider: 'deepseek', model: 'deepseek-chat', hour: 20, calls: 12, input: 61e3, output: 11e3, cacheRead: 300e3 },
  { agent: 'pipelines', sub: false, provider: 'qwen', model: 'qwen-max', hour: 21, calls: 4, input: 17e3, output: 3e3, cacheRead: 82e3 },
];
const DAY_LOAD = [0.7, 1.1, 0.6, 1.3, 0.9, 1.5, 1];
function usageReport(since: number, until: number) {
  const rows: UsageRow[] = [];
  for (const day = new Date(since); day.getTime() < until; day.setDate(day.getDate() + 1)) {
    USED.forEach((u, i) => {
      const at = new Date(day); at.setHours(u.hour, 0, 0, 0);
      const load = DAY_LOAD[(day.getDate() + i * 2) % DAY_LOAD.length]!;
      const n = (v: number) => Math.round(v * load);
      if (at.getTime() <= until) rows.push({ hour: at.getTime(), agent: u.agent, sub: u.sub, provider: u.provider, model: u.model, calls: Math.max(1, n(u.calls)), input: n(u.input), output: n(u.output), cacheRead: n(u.cacheRead), cacheWrite: 0, reasoning: 0 });
    });
  }
  return { since, until, rows, agents: [{ id: 'main', name: 'MultiGameAssistant' }, { id: 'intervene', name: '干预助手' }, { id: 'games', name: '游戏助手' }, { id: 'scripts', name: '脚本助手' }, { id: 'pipelines', name: '编排助手' }], sessions: 12, pending: 0, missing: 0 };
}
const usagePrices = { currency: '¥', models: { 'deepseek/deepseek-chat': { input: 2, output: 8, cacheRead: 0.2 }, 'claude/claude-sonnet': { input: 21, output: 105, cacheRead: 2.1 }, 'qwen/qwen-max': { input: 2.4, output: 9.6 } } };

/* ----- responders ----- */
const ok = <T>(r: T) => r;
const handlers: { [M in RequestMethod]?: Handler<M> } = {
  'initialize': () => ok({
    protocolVersion: 1,
    server: { name: 'adg-demo', version: '1.0.0-demo' },
    capabilities: CAPABILITIES,
  }),
  'sessions/list': () => ok({ items: world.sessions }),
  'roles/list': () => ok({ items: [
    { id: 'intervene', name: '干预助手', description: '脚本出错、卡住时处理', order: 1 },
    { id: 'games', name: '游戏助手', description: '读游戏活动和资讯、写日报、添加游戏', order: 2 },
    { id: 'scripts', name: '脚本助手', description: '安装和介绍脚本、检查脚本包、合并技能', order: 3 },
    { id: 'pipelines', name: '编排助手', description: '新建、修改流水线和它们的定时，运行流水线', order: 4 },
  ] }),
  'agents/home': (p) => ok({ sessionId: world.sessions.find(s => s.home === p.agentId)?.id ?? 's-home' }),
  'sessions/lastReplies': (p) => ok({ items: p.sessionIds.map(id => {
    const said = (sessionEvents[id] ?? []).filter(e => e.type === 'assistant/message').flatMap(e => e.content).filter((c: any) => c.type === 'text').at(-1);
    return { sessionId: id, text: said ? said.text.slice(0, 80) : null };
  }) }),
  'handoffs/list': (p) => ok({ items: world.handOffs.filter(h => h.fromSession === p.sessionId || h.toSession === p.sessionId) }),
  'handoffs/get': (p) => ok(world.handOffs.find(h => h.id === p.id) ?? world.handOffs[0]),
  'reminders/list': (p) => ok({ items: [
    { id: 'rem-weekly', agent: 'main', sessionId: 's-home', title: '领周常奖励', prompt: '提醒我把各游戏的周常奖励领了', rule: '每周日 20:00', repeats: true, next: nextClock(20, 0, 0) },
    { id: 'rem-events', agent: 'games', sessionId: 's-game', title: '看活动进度', prompt: '进游戏看看各活动还有哪些没做完', rule: '每天 09:40', repeats: true, next: nextClock(9, 40) },
  ].filter(r => p.agent === undefined || r.agent === p.agent) }),
  'reminders/remove': () => ok({}),
  'instances/others': () => ok({ others: [] }),
  'notify/notices': () => ok({ items: [] }),
  'models/agentModels': () => ok({ agents: {}, subAgents: null, subAgentsOf: {}, fallbacks: { agents: [{ provider: 'claude', model: 'claude-sonnet' }, { provider: 'ollama', model: 'qwen3:8b' }], subAgents: [{ provider: 'qwen', model: 'qwen-max' }] } }),
  'models/setFallbacks': () => ok({}),
  'models/setAgentModel': () => ok({}),
  'about/info': () => ok({ edition: 'other' as const }),
  'providers/balance': () => ok({ balance: null }),
  'skillhub/list': () => ok({ items: hubItems, repos: [{ repo: HUB_REPO, branch: 'main' }], errors: [], fetchedAt: Date.now() - 3600e3 }),
  'skills/focus': () => ok({ scripts: [], games: [] }),
  'scripts/mcp': () => ok({ servers: [], skills: [] }),
  'tasks/list': (p) => ok({ items: demoTasks.filter(t => p.agent === undefined || t.agent === p.agent) }),
  'scripts/icon': () => ok({}),
  'scripts/guide': () => ok({ guide: null }),
  'packs/history': () => ok({ items: [] }),
  'games/icon': () => ok({}),
  'games/android/app': () => ok({}),
  'scripts/settings': () => ok({ apiBase: 'https://api.github.com', downloadMirror: '', mirrorFallback: true, tokenRef: 'GITHUB_TOKEN', includePrereleases: false, cdkRef: 'MIRRORCHYAN_CDK', autoUpdate: 'ask' as const, tokenConfigured: false, cdkConfigured: false }),
  'sessions/create': () => {
    const s = { id: 's-' + Math.random().toString(36).slice(2, 8), title: null, updatedAt: Date.now(), running: false, blank: true, live: false, cwd: 'D:\\MGA\\workspace' };
    world.sessions.unshift(s);
    pushAll('sessions/changed', {});
    return ok({ sessionId: s.id });
  },
  'session/open': (p, push) => {
    const events = sessionEvents[p.sessionId] ?? [];
    if (p.sessionId === 's-iv') {
      // unresolved approval re-announces itself to whoever opens the session
      push('approval/requested', { approvalId: 'ap-1', sessionId: 's-iv', toolName: 'pwsh', callId: 'c2', reason: '需要你的批准：重启模拟器' });
    }
    return ok({
      subscriptionId: 'sub-demo', cursor: events.length, hasMore: false,
      title: world.sessions.find(s => s.id === p.sessionId)?.title ?? null,
      header: { id: p.sessionId, createdAt: Date.now() - 3600e3, cwd: 'D:\\MGA\\workspace', agentPreset: 'standard' },
      events, queued: [], live: null,
    });
  },
  'session/history': (p: any) => ok({ events: (sessionEvents[p.sessionId] ?? []).slice(0, p.throughSeq ?? 0), hasMore: false }),
  'session/model': () => ok({ lastUsed: { provider: 'demo', model: 'demo-1' }, next: null }),
  'session/selectModel': (p) => ok({ selected: { provider: p.provider ?? 'demo', model: p.model ?? 'demo-1' } }),
  'session/cancel': () => ok({ accepted: true } as any),
  'session/compact': () => ok({ compacted: true, message: '已压缩' }),
  'scripts/jobs': () => ok({ items: [] }),
  'session/prompt': () => ok({ accepted: true } as any),
  'session/close': () => ok({} as any),
  'sessions/archive': (p: any) => ok({ sessionIds: [p.sessionId] }),
  'scripts/list': () => ok({ scripts: world.scripts, packs: [], known: [], setups: [], toolsDir: 'D:\\MGA\\tools' } as any),
  'scripts/get': (p: any) => ok(world.scripts.find(s => s.id === p.id) ?? world.scripts[0]),
  'scripts/import': (p: any, push) => {
    const s: any = { id: 'm9a', name: p.name || 'M9A', source: { kind: 'local' as const, path: p.path }, current: 'local', dir: p.path, versions: [], channels: {}, addedAt: Date.now(), enabled: true };
    world.scripts.push(s);
    push('scripts/changed', {});
    return ok(s);
  },
  'configs/profiles': () => ok({ current: 'main', items: [{ id: 'main', name: '大号', createdAt: Date.now() - 20 * 864e5 }, { id: 'alt', name: '小号', createdAt: Date.now() - 6 * 864e5 }] }),
  'configs/launch': (p) => ok(launchView(p.scriptId)),
  'configs/launch/set': (p) => { if (p.background === true) world.background.push(p.scriptId); else if (p.background === false) world.background = world.background.filter(id => id !== p.scriptId); return ok(launchView(p.scriptId)); },
  'backdesk/status': () => ok(backdesk()),
  'usage/report': (p) => ok(usageReport(p.since, p.until ?? Date.now())),
  'usage/prices': () => ok(usagePrices),
  'usage/prices/set': (p) => ok(p),
  // the beginner's tour has been seen: it would cover the page
  'uiState/get': () => ok({ values: { 'tour.main': '1', 'tour.games': '1' } }),
  'uiState/set': () => ok({ values: { 'tour.main': '1', 'tour.games': '1' } }),
  'games/routine/set': (p, push) => {
    const routine = world.routines[p.game]?.find(r => r.id === p.routine);
    if (routine && p.done) routine.done = { at: Date.now(), by: 'user' as const }; else if (routine) delete routine.done;
    push('games/changed', {});
    return ok({});
  },
  'configs/status': (p) => ok({ importedAt: Date.now() - 10 * 864e5, dir: 'D:\\MGA\\configs\\' + p.scriptId, profile: { id: 'main', name: '大号' }, files: [{ file: 'config.yaml', local: true, original: true, changed: false }], drift: [] }),
  'scripts/optimize': (p) => ok(p.decision === 'run' ? { sessionId: 's-scripts' } : {}),
  'scripts/summarize': (p, push) => {
    const sc = world.scripts.find((x: any) => x.id === p.id);
    if (sc) {
      sc.summary = { state: 'running', at: Date.now(), sessionId: 's-sum' };
      later(() => push('scripts/changed', { id: p.id }), 50);
      later(() => { sc.summary = { state: 'done', at: Date.now(), sessionId: 's-sum', text: 'M9A 是重返未来：1999 的日常助手，可自动完成每日荒原、意志解析和奖励领取。导入后不移动原目录，选好任务就能加入每天定时运行的流水线。（本页为模拟演示）' }; push('scripts/changed', { id: p.id }); }, 2200);
    }
    return ok({ sessionId: 's-sum' });
  },
  'scripts/install': () => ok({ jobId: 'job-1', scriptId: 'daily-helper' }),
  'scripts/update': () => ok({ upToDate: false, jobId: 'job-2' }),
  'scripts/settings/set': () => ok({ apiBase: 'https://api.github.com', downloadMirror: '', mirrorFallback: true, tokenRef: 'GITHUB_TOKEN', includePrereleases: false, cdkRef: 'MIRRORCHYAN_CDK', autoUpdate: 'ask' as const }),
  'pipelines/list': () => ok({ items: [world.pipeline, world.early].map(p => ({ id: p.id, name: p.name, nodes: p.nodes.length, draft: false, schedule: p.schedule })) }),
  'pipelines/get': (p: any) => ok(p.id === world.early.id ? world.early : world.pipeline),
  'pipelines/save': (p) => { Object.assign(world.pipeline, p.pipeline); return ok({ pipeline: world.pipeline, check: { ok: true, issues: [], serialized: [] } }); },
  'pipelines/check': (p) => p.pipeline.id === world.early.id ? ok({ ok: true, issues: [], serialized: [], estimateMinutes: 49 }) : ok({ ok: true, issues: [{ level: 'info' as const, message: '「MaaEnd·清体力」和「三月七小助手·材料速刷」都要用后台桌面的鼠标键盘，会自动排队依次运行。' }], serialized: [{ a: 'clear', b: 'farm', resource: 'backdesk' }], estimateMinutes: 4 }),
  'pipelines/run': (p, push) => {
    const pending = { state: 'pending' as const, runIds: [], attempts: 0 };
    const run: any = { id: 'prun-' + Date.now(), pipelineId: world.pipeline.id, pipelineName: world.pipeline.name, trigger: { kind: 'manual' as const }, state: 'running' as const, startedAt: Date.now(), nodes: Object.fromEntries(world.pipeline.nodes.map((n: any) => [n.id, { ...pending }])) };
    lastRun.current = run;
    push('pipelines/run', run);
    return ok(run);
  },
  'pipelines/runs': () => ok({ items: lastRun.current ? [lastRun.current] : [] }),
  'pipelines/cancel': () => ok({} as any),
  'runs/list': () => ok({ items: world.runs }),
  'runs/start': (p) => { const r = { id: 'run-' + Date.now(), scriptId: p.scriptId, scriptName: '三月七小助手', taskId: p.taskId, taskTitle: '材料速刷', params: p.params ?? {}, state: 'running' as const, startedAt: Date.now(), command: ['March7thAssistant.exe', '--task', p.taskId], resources: ['desktop'], tags: [], warnings: [], kind: 'task' as const }; world.runs.push(r); return ok(r); },
  'runs/stop': () => ok({}),
  'monitor/settings': () => ok(monitorSettings),
  'monitor/settings/set': () => ok(monitorSettings),
  'monitor/incidents': () => ok({ items: world.incidents }),
  'monitor/act': () => ok(world.incidents[0] ?? {} as any),
  'monitor/screenshot': () => ok({ mime: 'image/png' as const, data: '' }),
  'runs/tasks': (p: any) => ok({ tasks: [
    { id: 'daily', title: '每日任务', input: 'desktop' as const, utterances: ['跑日常'], params: {} },
    { id: 'farm', title: '材料速刷', input: 'desktop' as const, utterances: ['刷材料'], params: {} },
    { id: 'clear', title: '清体力', input: 'desktop' as const, utterances: ['清体力'], params: {} },
    { id: 'claim', title: '领奖励', input: 'desktop' as const, utterances: ['领奖励'], params: {} },
  ] as any, runnable: true }),
  'runs/logs': (p: any) => ok({ lines: [
    { runId: p.runId ?? 'run-3', at: Date.now() - 2000e3, source: 'script' as const, text: '[09:00:02] 第 1 次作战完成' },
    { runId: p.runId ?? 'run-3', at: Date.now() - 1900e3, source: 'script' as const, text: '[09:00:12] 第 2 次作战完成' },
    { runId: p.runId ?? 'run-3', at: Date.now() - 1800e3, source: 'script' as const, text: '[09:00:21] 出错：遇到了不认识的界面' },
  ] as any }),
  'sessions/archived': () => ok({ sessionIds: [] } as any),
  'schedule/status': () => ok({ settings: { autostart: false, autostartPipelines: [], autostartDelaySeconds: 0, skipIfRanToday: true, firstStartOnly: false, wakeToRun: false, powerCountdownSeconds: 60 }, autostart: { available: false, registered: false }, autostarted: false, wake: { available: false, registered: false }, power: { awake: false }, upcoming: [{ pipelineId: world.pipeline.id, pipelineName: world.pipeline.name, at: Date.now() + 12 * 3600e3 }], history: [] } as any),
  'schedule/settings/set': () => ok({} as any),
  'schedule/power': () => ok({ awake: false } as any),
  'packs/drafts': () => ok({ items: [] } as any),
  'guard/grants': () => ok({ items: [], blocked: 0 } as any),
  'schedule/power/cancel': () => ok({} as any),
  'games/catalog': () => ok({ games: snapshot.games.map(g => ({ sra: g.sra, name: g.name, followed: g.builtin || followed.has(g.sra), ...(g.builtin ? { pack: g.id } : {}) })) }),
  'games/discover': () => ok({ items: [] } as any),
  'games/follow': (p, push) => { if (p.follow) followed.add(p.sra); else followed.delete(p.sra); push('games/changed', {}); return ok({}); },
  'games/evidence': () => ok({ items: [] } as any),
  'games/image': async (p) => {
    const image = snapshot.images[p.url as keyof typeof snapshot.images];
    if (!image) throw new Error('图片不在 API 快照中');
    const response = await fetch(new URL('../' + image.path, location.href));
    if (!response.ok) throw new Error('图片加载失败');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return { mediaType: image.mediaType, data: btoa(binary) };
  },
  'games/mirrorchyan': () => ok({ items: [], from: 'mirrorchyan' } as any),
  'skillhub/preview': (p) => ok({ content: `# ${p.name}\n\n${demoSkills.find(k => k.name === p.name)?.description ?? ''}` }),
  'skills/get': (p: any) => { const skill = demoSkills.find(k => k.name === p.name) ?? demoSkills[0]!; return ok({ ...skill, content: `# ${skill.name}\n\n${skill.description}` } as any); },
  'intervene/takeover': () => ok({} as any),
  'intervene/release': () => ok({} as any),
  'emulators/status': () => ok({ items: [] } as any),
  'emulators/start': () => ok({} as any),
  'emulators/stop': () => ok({} as any),
  'emulators/settings/set': () => ok({} as any),
  'permissions/get': () => ok({ mode: 'standard', areas: {}, recent: [] } as any),
  'permissions/set': () => ok({} as any),
  'persona/get': () => ok({ items: [] } as any),
  'persona/set': () => ok({} as any),
  'compaction/get': () => ok({ enabled: false } as any),
  'compaction/set': () => ok({} as any),
  'intervene/list': () => ok({ items: world.interventions }),
  'games/list': () => {
    const games = snapshot.games.filter(g => g.builtin || followed.has(g.sra));
    return ok({ games: games.map(g => ({ ...g, sra: [g.sra], routines: world.routines[g.id] ?? [], resets: { daily: nextClock(4, 0), weekly: nextClock(4, 0, 1) } })), activities: snapshot.activities.filter(a => games.some(g => g.id === a.game)), settings: { report: { enabled: true, at: '09:00', games: [], soonDays: 3, ai: true }, followed: [...followed] }, report: { next: Date.now() + 14 * 3600e3 } } as any);
  },
  'notify/conversations': () => ok({ items: [] } as any),
  'games/refresh': (p, push) => { push('games/changed', {}); return ok({ results: snapshot.games.filter(g => (!p.game || g.id === p.game) && (g.builtin || followed.has(g.sra))).map(g => ({ game: g.id, ok: g.refreshed.ok, count: snapshot.activities.filter(a => a.game === g.id).length, detail: 'API 图片快照；构建前刷新' })) }); },
  'games/read': () => ok({ sessionId: 's-game' }),
  'games/report/preview': () => ok({ title: '今日活动日报（演示）', text: snapshot.games.filter(g => g.builtin || followed.has(g.sra)).map(g => g.name + '：' + snapshot.activities.filter(a => a.game === g.id).slice(0, 3).map(a => a.name).join('、')).join('\n') }),
  'games/report/send': () => ok({ channels: ['飞书（演示）'], text: '演示日报，不发送真实消息。' }),
  'notify/status': () => ok({ channels: [{ id: 'feishu', name: '飞书', state: 'ready' as const, recipients: 1, checks: [{ id: 'config', label: '凭证已配置', ok: true }, { id: 'bot', label: '机器人信息', ok: true, detail: 'MGA 助手' }, { id: 'ws', label: '长连接', ok: true }, { id: 'users', label: '已允许用户', ok: true }] }, { id: 'qq', name: 'QQ', state: 'ready' as const, recipients: 1, checks: qqChecks }] }),
  'feishu/settings': () => ok({ settings: { enabled: true, appId: world.feishu.appId, domain: 'feishu' as const, allowedUsers: [{ openId: 'ou_demo', name: '演示用户', addedAt: Date.now() - 30 * 864e5 }], otherApprovals: true }, secretConfigured: true, pending: [] }),
  'feishu/settings/set': () => ok({ settings: { enabled: true, appId: world.feishu.appId, domain: 'feishu' as const, allowedUsers: [{ openId: 'ou_demo', name: '演示用户', addedAt: Date.now() - 30 * 864e5 }], otherApprovals: true }, secretConfigured: true, pending: [] }),
  'feishu/users/allow': (p) => ok({ settings: { enabled: true, appId: world.feishu.appId, domain: 'feishu' as const, allowedUsers: [{ openId: 'ou_demo', name: '演示用户', addedAt: Date.now() - 30 * 864e5 }, { openId: p.openId, name: p.name, addedAt: Date.now() }], otherApprovals: true }, secretConfigured: true, pending: [] }),
  'qqbot/settings': () => ok(qqView()),
  'qqbot/settings/set': () => ok(qqView()),
  'qqbot/users/allow': () => ok(qqView()),
  'qqbot/users/remove': () => ok(qqView()),
  'qqbot/check': () => ok({ checks: qqChecks }),
  'feishu/check': () => ok({ checks: [{ id: 'config', label: '凭证已配置', ok: true }, { id: 'bot', label: '机器人信息', ok: true, detail: 'MGA 助手' }, { id: 'ws', label: '长连接', ok: true }, { id: 'users', label: '已允许用户', ok: true }] }),
  'providers/list': () => ok({ revision: 1, providers: [{ id: 'demo', displayName: '演示模型', models: [{ id: 'demo-1', name: '演示模型 v1' }], api: 'openai-completions', baseURL: 'http://demo.local/v1', declared: true, active: true, credential: { kind: 'apiKey', configured: true, writable: true } }], writable: false, protocols: ['openai-completions'], taken: ['demo'] } as any),
  'models/catalog': () => ok({
    default: { provider: 'demo', model: 'demo-1' },
    groups: [
      { id: 'demo', name: '演示模型', models: [{ id: 'demo-1', name: '演示模型 v1', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-chat', name: 'DeepSeek V3', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'claude', name: 'Claude', models: [{ id: 'claude-sonnet', name: 'Claude Sonnet', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'chatgpt', name: 'ChatGPT', models: [{ id: 'gpt-4o', name: 'GPT-4o', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'gemini', name: 'Gemini', models: [{ id: 'gemini-pro', name: 'Gemini Pro', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'qwen', name: '通义千问', models: [{ id: 'qwen-max', name: 'Qwen Max', efforts: [{ id: 'none', name: '无' }] }] },
      { id: 'ollama', name: '本机 Ollama', models: [{ id: 'qwen3:8b', name: 'qwen3:8b', efforts: [{ id: 'none', name: '无' }] }] },
    ],
    failures: [],
  }),
  'models/setDefault': () => ok({}),
  'skills/list': () => ok({ skills: demoSkills }),
  'credentials/describe': () => ok({ items: {} }),
  'credentials/set': () => ok({}),
  'approval/respond': (p: any, push) => {
    push('approval/resolved', { approvalId: p.approvalId ?? 'ap-1', outcome: 'allowed-once' });
    const tail = [
      ev('approval/decided', { turn: 2, approvalId: 'ap-1', outcome: 'allowed-once' }),
      ev('tool/result', { turn: 2, step: 2, callId: 'c2', isError: false, content: text('模拟器已重启，日常任务重跑成功。') }),
      ev('assistant/message', { turn: 2, step: 2, messageId: 'm3', content: text('模拟器卡在启动页，已重启并重跑成功。下次遇到同样的情况我会直接这样处理，要把这次的做法存成技能吗？') }),
      ev('step/end', { turn: 2, step: 2 }),
      ev('turn/end', { turn: 2, reason: { kind: 'completed' } }),
    ];
    tail.forEach((e, i) => later(() => { sessionEvents['s-iv'].push(e); push('session/event', { subscriptionId: 'sub-demo', event: e } as any); }, 400 + i * 700));
    return ok({});
  },
};

/* ----- socket ----- */
let pushAll: (m: string, p: any) => void = () => {};

export class FakeGatewaySocket extends EventTarget {
  static OPEN = 1;
  readyState = 1;
  constructor(public url: string) {
    super();
    pushAll = (method, params) => this.#notify(method, params);
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }
  send(data: string) {
    let msg: any;
    try { msg = JSON.parse(data); } catch { return; }
    const { id, method, params } = msg;
    const h = (handlers as Record<string, Handler>)[method];
    queueMicrotask(async () => {
      if (!h) {
        console.warn('[fake-gw] unknown method:', method);
        this.#deliver({ jsonrpc: '2.0', id, error: { code: -32601, message: 'unknown method ' + method } });
        return;
      }
      try {
        const result = await h(params ?? {}, (m: any, p: any) => this.#notify(m, p));
        if (VALIDATE && id !== undefined) {
          const schema = (Requests as any)[method]?.result;
          if (schema) {
            const r = schema.safeParse(result);
            if (!r.success) console.error('[validate]', method, r.error.issues.map((i: any) => i.path.join('.') + ': ' + i.message));
          }
        }
        if (id !== undefined) this.#deliver({ jsonrpc: '2.0', id, result });
      } catch (e) {
        if (id !== undefined) this.#deliver({ jsonrpc: '2.0', id, error: { code: -32000, message: String(e) } });
      }
    });
  }
  close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
  addEventListener(t: string, l: any) { super.addEventListener(t, l); }
  #deliver(msg: any) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(msg) }));
  }
  #notify(method: string, params: any) {
    if (VALIDATE) {
      const schema = (Notifications as any)[method];
      if (schema) {
        const r = schema.safeParse(params);
        if (!r.success) console.error('[validate]', method, r.error.issues.map((i: any) => i.path.join('.') + ': ' + i.message));
      }
    }
    this.#deliver({ jsonrpc: '2.0', method, params });
  }
}

/** Push a notification to all open sockets (director uses this). */
export function emit(method: string, params: any) { pushAll(method, params); }
