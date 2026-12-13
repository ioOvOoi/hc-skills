import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare, check} from '../skills/hc-pi/scripts/mode.mjs';
import {fileURLToPath} from 'node:url';

const jobs = (profile='reviewer') => ['a','b'].map(name=>({name,profile,brief:'查证'}));
test('蜂群自动追加双路审核，纯审核只跑原批次',()=>{
  const wave=prepare('swarm',jobs('reader'),{});
  assert.equal(wave.max,4);
  assert.equal(wave.jobs.length,4);
  assert.ok(wave.jobs[2].brief.includes(JSON.stringify(process.cwd())));
  for(const j of wave.jobs.slice(2)) assert.deepEqual(j.dependsOn,['a','b']);
  assert.equal(prepare('swarm',jobs(),{review:true,max:'6'}).jobs.length,2);
});
test('禁止退化、角色越界和选项覆盖',()=>{
  for(const [mode,list,options] of [['solo',jobs(),{}],['swarm',jobs(),{max:'1'}],['swarm',jobs('worker'),{review:true}],['swarm',jobs().slice(1),{}],['team',jobs(),{stage:'merge'}],['team',jobs(),{stage:'review',review:true}],['swarm',jobs().map(j=>({...j,keep:true})),{}]]) assert.throws(()=>prepare(mode,list,options));
});
test('团队独立开发目录、串行合并和双审',()=>{
  const list=jobs('worker');list[0].cwd='tests';list[1].cwd='skills';
  assert.equal(prepare('team',list,{stage:'build'}).jobs.length,2);
  list[1].cwd='tests';assert.throws(()=>prepare('team',list,{stage:'build'}));
  for(const [stage,role] of [['plan','planner'],['merge','worker']]) prepare('team',jobs(role).slice(1),{stage});
  prepare('team',jobs(),{stage:'review'});
});
test('独立终端、非空报告与回收缺一不可',()=>{
  const good=['mode','schedule'].map((terminal,i)=>({task:jobs()[i].name,terminal,ok:true,cleanup:{removed:true},stage:'done',report:fileURLToPath(new URL(`./${terminal}.test.mjs`,import.meta.url))}));
  check(jobs(),good);
  for(const change of [{task:'a'},{terminal:'mode'},{report:good[0].report},{cleanup:null},{ok:false},{stage:'blocked'}]) assert.throws(()=>check(jobs(),[good[0],{...good[1],...change}]));
});
