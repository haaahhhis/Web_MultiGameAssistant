import { emit, world, resetWorld, lastRun } from '../gateway/fake.ts';
import { clock } from './clock.ts';

type Step = { kind: 'wait'; ms: number } | { kind: 'go'; hash: string } | { kind: 'click'; target: string } | { kind: 'type'; target: string; text: string } | { kind: 'focus'; target: string; zoom: number } | { kind: 'effect'; run: () => void };
const wait = (ms: number): Step => ({ kind: 'wait', ms });
const go = (hash: string): Step => ({ kind: 'go', hash });
const click = (target: string): Step => ({ kind: 'click', target });
const type = (target: string, text: string): Step => ({ kind: 'type', target, text });
const effect = (run: () => void): Step => ({ kind: 'effect', run });
const focus = (target: string, zoom = 1.2): Step => ({ kind: 'focus', target, zoom });
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let current = -1, total = 0, seeking = false;
const post = (type: string, payload: object = {}) => parent.postMessage({ src: 'mga-demo', type, idx: current, ...payload }, location.origin);
const progress = () => post('progress', { frac: total ? Math.min(1, clock.time / total) : 0, elapsed: clock.time });
const nodeRun = (state: string, detail?: string, attempts = state === 'pending' ? 0 : 1) => ({ state, runIds: [], attempts, ...(detail ? { detail } : {}) });
function runPhase(nodes: Record<string, ReturnType<typeof nodeRun>>, state = 'running') {
  const run = lastRun.current;
  if (!run) throw new Error('流水线尚未启动');
  Object.assign(run, { nodes: { ...run.nodes, ...nodes }, state, ...(state === 'running' ? {} : { endedAt: Date.now() }) });
  emit('pipelines/run', run);
}
function incident(resolved: boolean) {
  const item = world.incidents[0];
  Object.assign(item, { status: resolved ? 'resolved' : 'open', updatedAt: Date.now(), detail: '画面停在活动公告弹窗',
    ...(resolved ? { resolution: 'agent 关闭活动公告，脚本已继续' } : {}),
    steps: resolved ? [...item.steps, { at: Date.now(), action: 'resolve', by: 'agent', ok: true, detail: '关闭公告弹窗，继续执行' }] : item.steps });
  emit('monitor/incident', item);
  Object.assign(world.interventions[0], { state: resolved ? 'resolved' : 'running', paused: !resolved,
    ...(resolved ? { endedAt: Date.now(), resolution: 'resolved', summary: '已关闭公告弹窗，脚本继续执行。' } : {}) });
  emit('intervene/changed', world.interventions[0]);
  Object.assign(world.runs[2], { state: 'running' });
  delete world.runs[2].endedAt;
  emit('runs/state', world.runs[2]);
}
const scenes: Step[][] = [
  [go('#/p/scripts'), wait(700), click('导入本地项目'), focus('#import-path'), type('#import-path', 'D:\\Scripts\\M9A'),
    type('#import-name', 'M9A'), click('导入'), wait(900), click('让 AI 总结'), wait(3000),
    // 三月七小助手 goes to the background desktop; it has run clean 5 times: the 优化脚本 offer, handed to 脚本助手
    click('.script-row:nth-of-type(3)'), wait(900), click('在后台桌面运行（不占用鼠标键盘）'), wait(2400), focus('.pack-review'), wait(2600), click('.pack-review .primary'), wait(3000)],
  [go('#/p/pipelines/morning-daily'), wait(1100), focus('.pipeline-editor'), click('定时与失败'), wait(2200), click('检查'), wait(1600), click('运行'), wait(700),
    effect(() => runPhase({ emu: nodeRun('running'), clear: nodeRun('running'), farm: nodeRun('waiting', '等待桌面资源') })), wait(2000),
    effect(() => runPhase({ emu: nodeRun('succeeded'), clear: nodeRun('waiting', '被活动公告挡住，交给干预助手处理'), farm: nodeRun('waiting', '等清体力的问题处理完') })), wait(2400),
    effect(() => runPhase({ clear: nodeRun('running', '干预助手关掉了公告，重试', 2) })), wait(1800),
    effect(() => runPhase({ clear: nodeRun('succeeded', undefined, 2), farm: nodeRun('running') })), wait(1800),
    effect(() => runPhase({ farm: nodeRun('succeeded'), done: nodeRun('succeeded') }, 'succeeded')), click('运行记录'), wait(2400),
    // every agent's timed work, the pipelines on a timetable and the daily report sit on the one 定时 page
    go('#/schedule'), wait(1000), focus('.schedule-timeline', 1.1), wait(3400)],
  [go('#/p/runs'), wait(1000), effect(() => incident(false)), focus('.incident-title'), wait(2400), click('.incident-title'), wait(2400),
    effect(() => incident(true)), wait(2400), click('监控设置'), focus('.stall-list'), wait(3400)],
  // games sit in the rail on the games page: each one's button title starts with its name
  [go('#/p/games/farecho'), click('刷新全部'), wait(900), focus('.version-hero'), wait(2600), focus('.routines', 1.15), wait(2600), focus('.game-events', 1.15), wait(2200), focus('.status-card'), wait(2200),
    click('.rail-game[title^="明日方舟：终末地："]'), focus('.version-hero'), wait(3000),
    click('.rail-game[title^="崩坏：星穹铁道："]'), focus('.version-hero'), wait(3000)],
  [go('#/chat'), wait(1400), focus('.delegation', 1.15), wait(2200), click('.delegation .exchange-line'), wait(3200),
    go('#/settings/usage'), wait(900), focus('.usage-chart-card', 1.1), wait(3000),
    // folders start folded: a link to a skill opens its own, the 技能库 opens on its first game
    go('#/p/skills/close-event-notice'), wait(1200), focus('.main', 1), wait(2600), click('技能库'), wait(1000), click('.skills-fold'), focus('.main', 1), wait(3000)],
  [go('#/settings/feishu'), wait(1200), click('重新检查'), wait(4200), click('QQ 机器人'), wait(900), click('重新检查'), wait(4200)],
];
const duration = (s: Step) => s.kind === 'wait' ? s.ms : s.kind === 'type' ? 750 + s.text.length * 60 : s.kind === 'effect' || s.kind === 'focus' ? 0 : 900;
function find(target: string): HTMLElement | undefined {
  const visible = (el: HTMLElement) => el.getClientRects().length > 0;
  try { const el = document.querySelector<HTMLElement>(target); if (el && visible(el)) return el; } catch { /* text target */ }
  const candidates = [...document.querySelectorAll<HTMLElement>('.main button,.main [role=tab],.main a,.main label'), ...document.querySelectorAll<HTMLElement>('button,[role=tab],a,label')];
  return candidates.find(el => visible(el) &&
    ((el.textContent ?? '').trim() === target || [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim() === target));
}
function ripple(rect: DOMRect) {
  const r = document.createElement('i');
  r.className = 'demo-ripple';
  r.style.left = rect.left + rect.width / 2 + 'px';
  r.style.top = rect.top + rect.height / 2 + 'px';
  document.body.appendChild(r);
  setTimeout(() => r.remove(), 700);
}
/* scrollIntoView would bubble through the iframe and drag the outer page —
   scroll only the scrollable ancestors inside this document instead */
function reveal(el: HTMLElement) {
  let node = el.parentElement;
  while (node) {
    const p = node.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (node.scrollHeight > node.clientHeight + 1) {
      if (r.top < p.top) node.scrollTop -= p.top - r.top + 12;
      else if (r.bottom > p.bottom) node.scrollTop += r.bottom - p.bottom + 12;
    }
    if (node.scrollWidth > node.clientWidth + 1) {
      if (r.left < p.left) node.scrollLeft -= p.left - r.left + 12;
      else if (r.right > p.right) node.scrollLeft += r.right - p.right + 12;
    }
    node = node.parentElement;
  }
  const r = el.getBoundingClientRect();
  const root = document.scrollingElement ?? document.documentElement;
  if (r.top < 0) root.scrollTop += r.top - 12;
  else if (r.bottom > innerHeight) root.scrollTop += r.bottom - innerHeight + 12;
}
function point(el: HTMLElement, instant: boolean) {
  reveal(el);
  if (instant) return;
  ripple(el.getBoundingClientRect());
}
async function execute(step: Step, generation: number, instant: boolean) {
  const delay = async (ms: number) => { await clock.wait(ms, generation, progress); clock.assert(generation); };
  await delay(0);
  if (step.kind === 'effect') { step.run(); return; }
  if (step.kind === 'wait') { await delay(step.ms); return; }
  if (step.kind === 'go') { location.hash = step.hash; await sleep(100); clock.assert(generation); await delay(900); return; }
  let el: HTMLElement | undefined;
  for (let attempt = 0; attempt < 40; attempt++) {
    clock.assert(generation); el = find(step.target);
    if (el && !(el as HTMLButtonElement).disabled) break;
    await sleep(50);
  }
  if (!el || (el as HTMLButtonElement).disabled) throw new Error('找不到演示操作：' + step.target);
  if (step.kind === 'focus') {
    const rect = el.getBoundingClientRect();
    post('camera', { x: (rect.left + rect.width / 2) / innerWidth, y: (rect.top + rect.height / 2) / innerHeight, zoom: step.zoom });
    return;
  }
  await delay(0); point(el, instant); await delay(600);
  if (step.kind === 'click') {
    el.click(); await sleep(100); clock.assert(generation); await delay(300);
  } else {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) throw new Error('不是输入框：' + step.target);
    el.focus({ preventScroll: true });
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
    setter.call(el, '');
    for (const char of step.text) { await delay(60); setter.call(el, el.value + char); el.dispatchEvent(new Event('input', { bubbles: true })); }
    el.dispatchEvent(new Event('change', { bubbles: true })); await delay(150);
  }
}
async function play(index: number, fraction = 0) {
  if (!Number.isInteger(index) || !scenes[index] || !Number.isFinite(fraction)) return;
  current = index; clock.reset(); const generation = clock.generation;
  const target = Math.max(0, Math.min(1, fraction)); seeking = target > 0;
  total = scenes[index].reduce((sum, step) => sum + duration(step), 0);
  clock.seekTo = target * total;
  resetWorld(); post('state'); progress();
  // Unmount the previous page so React's local state cannot leak into a replay.
  location.hash = '#/chat';
  try {
    await sleep(100); clock.assert(generation);
    sessionStorage.removeItem('adg:skills:open'); // folders a former play opened
    const first = scenes[index][0];
    if (first.kind === 'go') location.hash = first.hash;
    for (const step of scenes[index]) await execute(step, generation, clock.time < target * total);
    await clock.wait(0, generation, progress);
    clock.assert(generation); seeking = false; progress(); post('ended');
  } catch (error) {
    if (generation !== clock.generation) return;
    seeking = false; console.error('[director]', error); post('error', { message: String(error) });
  }
}
export async function startDirector() {
  // the rail marks the connection only while it is not open
  const connected = () => document.querySelector('.app .rail-footer') && !document.querySelector('.app .rail-connection');
  for (let attempt = 0; !connected(); attempt++) {
    if (attempt >= 100) throw new Error('演示界面未完成初始化');
    await sleep(50);
  }
  await sleep(0);
  addEventListener('message', e => {
    if (e.source !== parent || e.origin !== location.origin || e.data?.src !== 'mga-site') return;
    const d = e.data;
    if (d.type === 'select') void play(d.idx, d.seek ?? 0);
    else if (d.type === 'seek') void play(current < 0 ? 0 : current, d.frac);
    else if (d.type === 'pause') clock.paused = true;
    else if (d.type === 'resume') clock.paused = false;
  });
  (window as any).__mgaDemo = { select: play, seek: (f: number) => play(current < 0 ? 0 : current, f),
    pause: () => { clock.paused = true; }, play: () => { clock.paused = false; },
    state: () => ({ current, vt: clock.time, total, paused: clock.paused, seeking }) };
  post('ready');
}
