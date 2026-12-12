import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('本地角色未授权时在启动前退出，端口非法时不访问服务',t=>{
  const dir=mkdtempSync(join(tmpdir(),'hc-offline-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const profile=JSON.parse(readFileSync(new URL('../examples/local-worker.json',import.meta.url)));
  profile.localService.port=0;
  const map=join(dir,'map.json');
  writeFileSync(map,JSON.stringify({profiles:{local:profile}}));
  for(const [flag,stage] of [['','local-disabled'],['1','local-offline']]){
    const result=spawnSync(process.execPath,[fileURLToPath(new URL('../skills/hc-pi/scripts/hc-pi.mjs',import.meta.url)),'spawn','probe','--profile','local'],{encoding:'utf8',env:{...process.env,HC_PI_PROFILES:map,HC_ALLOW_LOCAL:flag,HC_BIN:join(dir,'missing')}});
    assert.equal(result.status,1);
    assert.equal(JSON.parse(result.stdout).stage,stage);
  }
});
