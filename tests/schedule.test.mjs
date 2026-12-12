import test from 'node:test';
import assert from 'node:assert/strict';
import { exited, plan, schedule } from '../skills/hc-pi/scripts/schedule.mjs';
test('等待结束与进程退出分开判断', () => {
  assert.equal(exited({ended:true, reason:'status', status:'idle', exit_code:null}), false);
  assert.equal(exited({ended:true, reason:'exited', exit_code:1}), true);
  assert.equal(exited({ended:false, reason:'timeout'}), false);
});
const job = (name, ...dependsOn) => ({name, brief: '只读', dependsOn});
for (const [label, jobs, max = 2] of [
  ['空批次', []], ['重名', [job('a'), job('a')]], ['循环', [job('a','b'), job('b','a')]],
  ['未知上游', [job('a','x')]], ['并发为零', [job('a')], 0], ['空任务', [{name:'a', brief:' '}]],
]) test('拒绝' + label, () => assert.throws(() => plan(jobs, max)));

test('前向引用、并发上限、直接上游报告和输入顺序', async () => {
  let active = 0, peak = 0;
  const jobs = [job('c','a','b'), job('a'), job('b'), job('d')];
  const results = await schedule(jobs, 2, async ({name}, inputs) => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return {ok:true, report:name+'.md', inputs};
  });
  assert.equal(peak, 2);
  assert.deepEqual(results.map(r => r.task), ['c','a','b','d']);
  assert.deepEqual(results[0].inputs, [['a','a.md'],['b','b.md']]);
});

test('异常沿依赖链传递，独立分支继续', async () => {
  const called = [];
  const results = await schedule([job('a'),job('b','a'),job('c','b'),job('d')], 1, async ({name}) => {
    called.push(name);
    if (name === 'a') throw Error('模拟失败');
    return {ok:true, stage:'done'};
  });
  assert.deepEqual(called, ['a','d']);
  assert.deepEqual(results.map(r => r.stage), ['error','dependency','dependency','done']);
});
