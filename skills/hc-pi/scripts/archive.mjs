import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';

export const agent = resolve(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent'));
export const json = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
export function config(cwd) {
  const project = join(cwd, '.pi', 'hc-pi-profiles.json');
  const file = process.env.HC_PI_PROFILES || (existsSync(project) ? project : join(agent, 'hc-pi-profiles.json'));
  const profile = json(file).profiles.steward;
  if (!profile?.model) throw Error(`请先在 ${file} 配置 steward`);
  return profile;
}

export function archive(cwd, id) {
  if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id || '') || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id)) throw Error('任务编号仅限小写英文、数字、短横线和下划线');
  const project = createHash('sha256').update(cwd).digest('hex').slice(0,24);
  const root = join(agent, 'hc-tasks', project);
  const dir = join(root, id);
  mkdirSync(dir, {recursive:true, mode:0o700});
  const file = join(dir, 'state.json');
  const lock = join(dir, 'lock');
  const load = () => existsSync(file) ? json(file) : null;
  function save(state) {
    const tmp = `${file}.${randomUUID()}`;
    writeFileSync(tmp, JSON.stringify(state,null,2), {mode:0o600});
    renameSync(tmp,file);
  }
  // 锁冲突不自动抢占。进程异常退出后由恢复命令检查进程号。
  async function exclusive(action, recover=false) {
    if (recover && existsSync(lock)) {
      const pid = json(lock).pid;
      try { process.kill(pid,0); } catch (e) { if (e.code === 'ESRCH') unlinkSync(lock); else throw e; }
    }
    writeFileSync(lock,JSON.stringify({pid:process.pid}),{flag:'wx'});
    try { return await action(load(),save); } finally { unlinkSync(lock); }
  }
  function history() {
    return readdirSync(root).flatMap(name => {
      const f = join(root,name,'state.json');
      return existsSync(f) ? json(f).history || [] : [];
    });
  }
  return {dir,load,save,exclusive,history};
}
