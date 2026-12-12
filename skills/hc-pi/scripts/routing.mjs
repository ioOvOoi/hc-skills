// 路由三件套：费用换算、按历史选模、会话压缩摘要。
// 都是纯函数，不读写文件、不发网络请求，方便主会话在不同进程里复用和单测。

const TOKEN_KEYS = ['input', 'output', 'cacheRead', 'cacheWrite'];
const PER_MILLION = 1_000_000;

// 读取单个 token 桶。缺省视为零；出现非法值返回 null，让上层把整笔费用判为未知。
function readTokens(usage, key) {
  const value = usage[key];
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value;
}

/**
 * 把 pi 的 usage 换成美元金额；任何一项费用未知时返回 null。
 * usage 形如 { input, output, cacheRead, cacheWrite, cost: { total, totalFromProvider } }，
 * rates 是每百万 token 的美元单价 { input, output, cacheRead, cacheWrite }。
 * 供应商真实账单（totalFromProvider 为真）优先；否则只用传入的 rates 重算，
 * 不拿目录估算的 cost.total 冒充账单，避免按费用比较时把估算当实际支出。
 * ponytail: 只覆盖四个文本 token 桶，图片 token 与 1h 缓存拆分不计入。
 */
export function cost(usage, rates) {
  if (!usage || typeof usage !== 'object') return null;
  const billed = usage.cost?.total;
  if (usage.cost?.totalFromProvider === true && Number.isFinite(billed) && billed >= 0) return billed;
  let total = 0;
  for (const key of TOKEN_KEYS) {
    const tokens = readTokens(usage, key);
    if (tokens === null) return null;
    if (tokens === 0) continue;
    const rate = rates?.[key];
    // 有 token 却没有有效单价时不能当零成本，否则未知模型会永远显得最便宜。
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0) return null;
    total += (tokens * rate) / PER_MILLION;
  }
  return total;
}

const PASS_RATE = 0.8; // 采样足够时，低于这个通过率的模型不再优先
const MIN_TRIES = 2; // 少于两条记录只算冷启动，不参与通过率比较

function countHistory(history, kind) {
  const stats = new Map();
  for (const entry of Array.isArray(history) ? history : []) {
    if (!entry || typeof entry.model !== 'string') continue;
    // kind 为 undefined 时统计全部类别；否则只看同类任务。
    if (kind !== undefined && kind !== null && entry.kind !== kind) continue;
    let item = stats.get(entry.model);
    if (!item) stats.set(entry.model, (item = { tries: 0, oks: 0, costSum: 0, costCount: 0 }));
    item.tries++;
    if (entry.ok) item.oks++;
    if (typeof entry.cost === 'number' && Number.isFinite(entry.cost) && entry.cost >= 0) {
      item.costSum += entry.cost;
      item.costCount++;
    }
  }
  return stats;
}

function passRate(item) {
  return item.oks / item.tries;
}

function meanCost(item) {
  // 全部尝试都没有可信费用时排在已知费用之后，不把未知当免费。
  return item.costCount ? item.costSum / item.costCount : Infinity;
}

function normalizeFailures(failures) {
  const n = typeof failures === 'number' && Number.isFinite(failures) ? Math.floor(failures) : 0;
  return Math.max(0, n);
}

/**
 * 从低到高的模型梯子上挑一个模型名。
 * models 为字符串数组；history 为 { model, kind, ok, cost } 记录；
 * kind 是任务类别（undefined 表示不限类别）；failures 是本次任务尚未写入 history 的失败次数。
 * 规则：同类历史里通过率达标且平均费用最低者优先；同类最近一次成功后回退到更便宜一档，
 * 失败次数则逐档升级，最多停在最贵一档。
 */
export function choose(models, history, kind, failures = 0) {
  if (!Array.isArray(models) || !models.length) throw Error('models 不能为空');
  const ladder = models.filter(m => typeof m === 'string' && m.trim());
  if (!ladder.length) throw Error('models 不能为空');
  const stats = countHistory(history, kind);

  const tried = ladder
    .map((model, index) => ({ model, index, stat: stats.get(model) }))
    .filter(item => item.stat);
  const qualified = tried
    .filter(item => item.stat.tries >= MIN_TRIES && passRate(item.stat) >= PASS_RATE)
    .sort((a, b) => meanCost(a.stat) - meanCost(b.stat) || a.index - b.index);

  let picked;
  if (qualified.length) picked = qualified[0];
  else if (tried.length) {
    // 没有模型达标时仍选相对最可靠的一档，避免在全部失败时退回更差的低价模型。
    picked = tried
      .slice()
      .sort((a, b) => passRate(b.stat) - passRate(a.stat) || meanCost(a.stat) - meanCost(b.stat) || a.index - b.index)[0];
  } else picked = { model: ladder[0], index: 0 };

  let index = picked.index + normalizeFailures(failures);

  // 同类最近一次成功且本轮没有新失败时回退一档；更便宜那档历史明显差就停在原处，避免来回跳。
  // 只对已采样且达标的档位回退：样本不足时回退会把刚验证过的选择拉回未验证的低价模型。
  const sameKind = (Array.isArray(history) ? history : []).filter(
    entry => entry && typeof entry.model === 'string' && (kind === undefined || kind === null || entry.kind === kind),
  );
  const latest = sameKind.at(-1);
  const verified = Boolean(picked.stat) && picked.stat.tries >= MIN_TRIES && passRate(picked.stat) >= PASS_RATE;
  if (verified && normalizeFailures(failures) === 0 && latest?.ok === true) {
    const cheaper = picked.index - 1;
    if (cheaper >= 0) {
      const stat = stats.get(ladder[cheaper]);
      if (!stat || stat.tries < MIN_TRIES || passRate(stat) >= 0.5) index = cheaper;
    }
  }

  return ladder[Math.min(index, ladder.length - 1)];
}

const LIMIT = 4000; // summarize 的硬上限，按 Unicode 代码点计
const MAX_EVIDENCE = 40; // 证据路径上限，避免派生路径把最新事件挤出预算
const PATH_FIELDS = ['path', 'file', 'evidence', 'report', 'reportPath'];

// 稳定序列化：键排序，保证同一状态每次输出一致，不受对象属性插入顺序影响。
function stableStringify(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) return 'null';
    return JSON.stringify(value);
  }
  if (seen.has(value)) return '"<循环>"';
  seen.add(value);
  let out;
  if (Array.isArray(value)) out = '[' + value.map(item => stableStringify(item, seen)).join(',') + ']';
  else {
    const keys = Object.keys(value).sort();
    out = '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key], seen)).join(',') + '}';
  }
  seen.delete(value);
  return out;
}

function textList(value) {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : [];
  if (!Array.isArray(value)) return [];
  return value.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim());
}

function unique(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

// 事件里的路径字段也算证据，省得调用方再拆一遍。
// 从最新事件往前收，保证截断时先丢旧路径而不是最近的证据。
function collectEventPaths(events) {
  const out = [];
  for (let i = events.length - 1; i >= 0; i--) for (const field of PATH_FIELDS) out.push(...textList(events[i][field]));
  return out;
}

function clipText(text, max) {
  const chars = [...text];
  if (chars.length <= max) return text;
  return chars.slice(0, Math.max(0, max - 1)).join('') + '…';
}

function render(mission, constraints, evidence, events, dropped, cut) {
  const lines = ['# 任务', mission, '', '# 约束'];
  if (constraints.length) for (const item of constraints) lines.push('- ' + item);
  else lines.push('- 无');
  if (cut.constraints) lines.push('- （约束已截断）');
  lines.push('', '# 关键证据');
  if (evidence.length) for (const item of evidence) lines.push('- ' + item);
  else lines.push('- 无');
  if (cut.evidence) lines.push('- （证据路径已截断）');
  lines.push('', '# 最新事件');
  if (dropped) lines.push(`（略去最早 ${dropped} 条事件）`);
  if (events.length) events.forEach((event, index) => lines.push(`${index + 1}. ${stableStringify(event)}`));
  else lines.push('- 无');
  return lines.join('\n');
}

/**
 * 把会话状态压成中文摘要，最多 4000 字。
 * state 取 { mission, constraints, events, evidence }：events 是对象数组（最新在后），
 * 证据路径也可放在 state.evidence 或各事件的 path/file/evidence/report 字段里。
 * 超长时先丢最早事件，再删末尾证据路径，最后缩约束与任务标题，保证输出确定且不超限。
 */
export function summarize(state) {
  const source = state && typeof state === 'object' ? state : {};
  const rawMission = typeof source.mission === 'string' && source.mission.trim() ? source.mission.trim() : '未记录';
  const constraints = textList(source.constraints);
  const events = Array.isArray(source.events) ? source.events.filter(event => event && typeof event === 'object') : [];
  const evidence = unique([
    ...textList(source.evidence),
    ...textList(source.evidencePaths),
    ...textList(source.paths),
    ...collectEventPaths(events),
  ]).slice(0, MAX_EVIDENCE);

  const fits = text => [...text].length <= LIMIT;

  const draw = (mission, keepEvents, keepEvidence, keepConstraints) =>
    render(
      mission,
      constraints.slice(0, keepConstraints),
      evidence.slice(0, keepEvidence),
      events.slice(events.length - keepEvents),
      events.length - keepEvents,
      { constraints: keepConstraints < constraints.length, evidence: keepEvidence < evidence.length },
    );

  let keepEvents = events.length;
  let keepEvidence = evidence.length;
  let keepConstraints = constraints.length;
  let text = draw(rawMission, keepEvents, keepEvidence, keepConstraints);
  // 二分找仍能装下的最大保留条数：保留越多事件字数越多，所以从高位往回收。
  const shrink = (limit, render) => {
    let lo = 0;
    let hi = limit;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(render(mid))) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  if (!fits(text)) {
    keepEvents = shrink(keepEvents, n => draw(rawMission, n, keepEvidence, keepConstraints));
    text = draw(rawMission, keepEvents, keepEvidence, keepConstraints);
  }
  if (!fits(text)) {
    keepEvidence = shrink(keepEvidence, n => draw(rawMission, keepEvents, n, keepConstraints));
    text = draw(rawMission, keepEvents, keepEvidence, keepConstraints);
  }
  if (!fits(text)) {
    keepConstraints = shrink(keepConstraints, n => draw(rawMission, keepEvents, keepEvidence, n));
    text = draw(rawMission, keepEvents, keepEvidence, keepConstraints);
  }
  if (!fits(text)) {
    // 最后才动任务标题：先算出其余部分占用的字数，把剩余预算留给它。
    const overhead = [...draw(rawMission, keepEvents, keepEvidence, keepConstraints)].length - [...rawMission].length;
    text = draw(clipText(rawMission, Math.max(0, LIMIT - overhead)), keepEvents, keepEvidence, keepConstraints);
  }
  if (!fits(text)) text = clipText(text, LIMIT);
  return text;
}
