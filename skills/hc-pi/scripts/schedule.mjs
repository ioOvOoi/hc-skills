// 先验证整张依赖图，避免执行到一半才发现循环或未知任务。
export function exited(wait) {
  // hc 的 ended 也可能只表示等待结束。空闲时进程仍在运行。
  return Boolean(wait?.ended && wait.reason !== 'status');
}

export function plan(jobs, max) {
  if (!Array.isArray(jobs) || !jobs.length || !Number.isSafeInteger(max) || max < 1) throw Error('需要非空任务数组和正整数 --max');
  const pending = new Map();
  for (const j of jobs) {
    if (typeof j?.name !== 'string' || !j.name.trim() || pending.has(j.name) || typeof j.brief !== 'string' || !j.brief.trim()) throw Error('任务名必须唯一，name 和 brief 不能为空');
    if (j.dependsOn !== undefined && !Array.isArray(j.dependsOn)) throw Error('dependsOn 必须是数组');
    pending.set(j.name, j.dependsOn || []);
  }
  const known = new Set(pending.keys());
  while (pending.size) {
    const before = pending.size;
    for (const [name, deps] of pending) {
      if (deps.some(d => !known.has(d))) throw Error(name + ' 引用了未知任务');
      if (deps.every(d => !pending.has(d))) pending.delete(name);
    }
    if (before === pending.size) throw Error('存在循环依赖');
  }
}

export async function schedule(jobs, max, run) {
  plan(jobs, max);
  const waiting = new Set(jobs), active = new Set(), done = new Map();
  async function execute(j, deps) {
    let result;
    try {
      const failed = deps.filter(d => !done.get(d).ok);
      result = failed.length ? { ok: false, stage: 'dependency', failed }
        : await run(j, deps.map(d => [d, done.get(d).report]));
    } catch (err) {
      result = { ok: false, stage: 'error', detail: String(err) };
    }
    done.set(j.name, { ...result, task: j.name });
  }
  while (waiting.size || active.size) {
    for (const j of waiting) {
      if (active.size >= max) break;
      const deps = j.dependsOn || [];
      if (!deps.every(d => done.has(d))) continue;
      waiting.delete(j);
      const task = execute(j, deps).finally(() => active.delete(task));
      active.add(task);
    }
    if (active.size) await Promise.race(active);
  }
  return jobs.map(j => done.get(j.name));
}
