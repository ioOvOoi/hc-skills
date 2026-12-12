import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

process.env.PI_CODING_AGENT_DIR=mkdtempSync(join(tmpdir(),'steward-test-'));
const {run,decode}=await import('../skills/hc-pi/scripts/steward.mjs');
const {archive}=await import('../skills/hc-pi/scripts/archive.mjs');
test.after(()=>rmSync(process.env.PI_CODING_AGENT_DIR,{recursive:true,force:true}));
const p={model:'a',fallbackModels:['b'],profiles:['reader'],backends:['pi'],maxWorkers:2,rates:{a:{input:1}}};
const job={name:'audit',profile:'reader',backend:'pi',brief:'检查'};
const request={status:'delegate',summary:'需要复核',jobs:[job]};
const ready={status:'ready',summary:'结果',jobs:[]};
const io={closeSession:async()=>({ok:true}),converse:async s=>{
  s.terminal='t1';return {ok:true,usage:{input:500},content:JSON.stringify(ready)};
}};
async function setup(id){const a=archive(process.cwd(),id);await run(a,'init','原始目标',{id});return a}

test('跨调用复用、拒收升级、明确验收、压缩后保留目标',async()=>{
  const a=await setup('one');
  const ask=()=>run(a,'ask','继续',{config:p},io);
  assert.equal((await ask()).knownUSD,0.0005);
  await run(a,'reject','证据不足');
  assert.equal((await ask()).model,'b');
  await run(a,'accept','人工核对');
  assert.equal(a.history().length,2);
  await run(a,'compact','',{},io);
  assert.match(a.load().summary,/原始目标/);
  await run(a,'close','',{},io);
  await assert.rejects(ask());
});
test('有限派发，第二轮禁止递归，证据回传',async()=>{
  const a=await setup('two');let turns=0;
  const result=await run(a,'ask','交叉检查',{config:p,delegate:true},{...io,
    converse:async(s,brief,options)=>{
      if(!turns){s.terminal='t42';options.onSpawn(s.terminal);assert.equal(a.load().terminal,'t42')}
      if(turns++) assert.match(readFileSync(brief.split(' ')[1],'utf8'),/proof.md/);
      return {ok:true,content:JSON.stringify(turns===1?request:ready)};
    },dispatch:async(job,options)=>{
      assert.equal(job.profile,'reader');assert.equal(options.model,undefined);
      return {ok:true,report:'proof.md'};
    }});
  assert.equal(result.phase,'ready');assert.equal(turns,2);
  assert.throws(()=>decode(JSON.stringify(request),null));
});
test('中断不会自动重发，恢复要有依据',async()=>{
  const a=await setup('three');
  a.save({...a.load(),phase:'dispatching'});
  await assert.rejects(run(a,'ask','继续',{config:p},io));
  await assert.rejects(run(a,'recover',''));
  assert.equal((await run(a,'recover','已核对报告')).phase,'open');
  await a.exclusive(async()=>assert.rejects(a.exclusive(async()=>{}),{code:'EEXIST'}));
  assert.throws(()=>archive(process.cwd(),'../x'));
});
test('费用未知或轮数用完时暂停',async()=>{
  const a=await setup('four');
  const ask=()=>run(a,'ask','继续',{config:{...p,rates:{},budgetUSD:1}},io);
  assert.equal((await ask()).unpriced,1);
  assert.equal((await ask()).last.reason,'budget');
});
