import test from 'node:test';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

// 只替换指向临时目录下虚构 HC_BIN 的调用，保留真实的 hc-pi 子进程。
function fakeHc() {
  const fs = process.getBuiltinModule('fs');
  const child = process.getBuiltinModule('child_process');
  const exec = child.execFile;
  const { TRACE, DB, HC_BIN, HC_TERMINAL_ID } = process.env;
  child.execFile = (bin, args, options, cb) => {
    if (bin !== HC_BIN) {
      if (bin !== process.execPath) throw Error('拒绝启动 ' + bin);
      return exec(bin, args, options, cb);
    }
    fs.appendFileSync(TRACE, JSON.stringify(args) + '\n');
    const db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : {};
    const [cmd, id] = args;
    const reply = value => cb(null, JSON.stringify(value), '');
    if (cmd === 'get') return reply(db[id] || {error:{kind:'not_found'}});
    if (cmd === 'wait') return reply({status:'idle'});
    if (cmd === 'run') {
      const address = 't' + (100 + Object.keys(db).length);
      db[address] = {address, parent:HC_TERMINAL_ID, status:{state:'idle'}, file:args[args.indexOf('--session')+1]};
      fs.writeFileSync(DB, JSON.stringify(db));
      return reply({address});
    }
    if (cmd === 'label') {
      db[id].labels = Object.fromEntries(args.slice(2).map(item => item.split('=')));
      fs.writeFileSync(DB, JSON.stringify(db));
    }
    if (cmd === 'send') {
      const report = args.at(-1).split('写入文件 ')[1].split('（UTF-8')[0];
      fs.writeFileSync(report, '{"status":"ready"}');
      const usage = {input:3,output:2,cacheRead:1,cacheWrite:4,cost:{total:0.1,totalFromProvider:true}};
      for (const role of ['assistant','user','assistant'])
        fs.appendFileSync(db[args[3]].file, JSON.stringify({type:'message',message:{role,usage}}) + '\n');
    }
    reply({});
  };
  process.getBuiltinModule('module').syncBuiltinESMExports();
}

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hc-session-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  const trace = join(dir,'trace'), db = join(dir,'db'), map = join(dir,'profiles.json');
  writeFileSync(map, JSON.stringify({profiles:{steward:{}}}));
  const preload = join(dir,'fake.mjs');
  writeFileSync(preload, `(${fakeHc.toString()})()`);
  const url = new URL('../skills/hc-pi/scripts/session.mjs', import.meta.url).href;
  const call = (state, close = false, parent = 't1') => {
    const script = `import { converse, closeSession } from ${JSON.stringify(url)};
      const state = JSON.parse(process.env.STATE);
      const result = await ${close ? 'closeSession(state)' : "converse(state,'本轮任务',{model:'test',timeout:15,cwd:process.cwd(),out:process.cwd()})"};
      console.log(JSON.stringify({state,result}));`;
    const run = spawnSync(process.execPath, ['--input-type=module','-e',script], {
      cwd:dir, encoding:'utf8', timeout:10000,
      env:{...process.env, NODE_OPTIONS:`--import="${pathToFileURL(preload).href}"`, HC_BIN:join(dir,'fake-hc'),
        TRACE:trace, DB:db, HC_PI_PROFILES:map, HC_TERMINAL_ID:parent, STATE:JSON.stringify(state)},
    });
    assert.equal(run.status, 0, run.stderr);
    const data = JSON.parse(run.stdout);
    Object.assign(state, data.state);
    return data.result;
  };
  return {call, calls:() => readFileSync(trace,'utf8').trim().split('\n').map(JSON.parse.bind(JSON)),
    change(fn) { const data = JSON.parse(readFileSync(db)); fn(data); writeFileSync(db, JSON.stringify(data)); }};
}

test('同父复用且只计算本轮 assistant 用量，显式关闭才回收', t => {
  const {call,calls} = sandbox(t);
  const state = {id:'demo'};
  for (let i=0;i<2;i++) {
    const result = call(state);
    assert.equal(result.stage, 'done');
    assert.equal(result.terminal, 't100');
    assert.deepEqual(result.usage, {input:6,output:4,cacheRead:2,cacheWrite:8,cost:{total:0.2,totalFromProvider:true}});
  }
  const runs = calls().filter(([cmd]) => cmd === 'run');
  assert.equal(runs.length, 1);
  assert.ok(runs[0].includes('[Steward]demo'));
  assert.ok(runs[0].includes('test'));
  assert.equal(calls().some(([cmd]) => cmd === 'kill'), false);
  assert.equal(call(state,true).ok, true);
  assert.deepEqual(calls().slice(-2), [['kill','t100'],['rm','t100']]);
});

test('跨父和失联时从摘要重建，不能向原终端投递或回收', t => {
  const {call,calls,change} = sandbox(t);
  const state = {id:'demo'};
  call(state);
  state.summary = '先前结论';
  assert.equal(call(state,false,'t2').terminal, 't101');
  change(db => { db.t101.finished_ms = 100; });
  assert.equal(call(state,false,'t2').terminal, 't102');
  const sends = calls().filter(([cmd]) => cmd === 'send');
  assert.deepEqual(sends.map(args => args[3]), ['t100','t101','t102']);
  for (const args of sends.slice(1)) assert.match(args.at(-1), /先前结论/);
  assert.equal(new Set(calls().filter(a => a[0]==='run').map(a => a[a.indexOf('--session')+1])).size, 3);
  assert.equal(calls().some(([cmd]) => ['kill','rm'].includes(cmd)), false);
});

test('缺失或不匹配归属、忙碌状态均拒绝回收', t => {
  const {call,calls,change} = sandbox(t);
  const state = {id:'demo'};
  call(state);
  for (const key of ['dispatcher','profile','task']) {
    let old;
    change(db => { old=db.t100.labels[key]; db.t100.labels[key]='other'; });
    assert.equal(call(state,true).retained, true);
    change(db => { db.t100.labels[key]=old; });
  }
  assert.equal(call(state,true,'t2').retained, true);
  assert.equal(call(state,true,'').retained, true);
  change(db => { db.t100.status.state='working'; });
  assert.equal(call(state,true).retained, true);
  assert.equal(call(state).stage, 'busy');
  assert.deepEqual(calls().filter(([cmd]) => ['kill','rm','send'].includes(cmd)).map(a=>a[0]), ['send']);
});
