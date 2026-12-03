'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('path');
const os=require('os');
const {compare,wrap,persist,readSnapshot}=require('../extension/history');
const H='a'.repeat(64),J='b'.repeat(64);
const f=(path,size=10,mtimeMs=1,sha256)=>({path,size,mtimeMs,sha256,provenance:'unattributed'});
const audit=(files,extra={})=>({format:'vortex-mod-verifier.installation',schemaVersion:1,gameId:'kotor',pathCase:'insensitive',complete:true,files,finishedAt:'2026-01-01T00:00:00Z',...extra});
test('compare identifies additions, removals, content, metadata and ownership separately',()=>{
 const a=audit([f('old'),f('size'),f('hash',10,1,H),f('time',10,1,H),f('same',10,1,H),f('unknown'),f('Owner'),f('Case')]);
 const b=audit([f('new'),f('size',11),f('hash',10,1,J),f('time',10,2,H),f('same',10,1,H),f('unknown'),{...f('Owner'),provenance:'manifest-listed'},f('case')]);
 const d=compare(a,b);assert.equal(d.added.length,1);assert.equal(d.removed.length,1);assert.equal(d.changed.length,2);assert.equal(d.metadataChanged[0].contentVerified,true);assert.equal(d.ownershipChanged.length,1);assert.equal(d.renamedCase.length,1);assert.equal(d.unchangedVerified,1);assert.equal(d.unchangedUnverified,3);
});
test('incomplete scans never establish absence in incomplete side',()=>{
 const d=compare(audit([f('a')],{complete:false}),audit([f('b')],{complete:false}));
 assert.equal(d.added.length,0);assert.equal(d.removed.length,0);assert.equal(d.newlyObserved.length,1);assert.equal(d.noLongerObserved.length,1);
});
test('different games, invalid paths, duplicate keys and bad hashes rejected',()=>{
 const a=audit([f('a')]);
 for(const b of [audit([],{gameId:'skyrimse'}),audit([f('../x')]),audit([f('a'),f('A')]),audit([f('a',1,1,'bad')])])assert.throws(()=>compare(a,b));
});
test('legacy snapshots use exact case rather than assuming filesystem semantics',()=>{
 const a=audit([f('A')]);delete a.pathCase;
 const d=compare(a,audit([f('a')]));assert.equal(d.pathCase,'exact');assert.equal(d.added.length,1);
});
test('wrap adds selected stage and configuration, and persist round trips outside game',async t=>{
 const base=await fs.mkdtemp(path.join(os.tmpdir(),'vmv-history-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));
 const root=path.join(base,'game'),dir=path.join(base,'history');await fs.mkdir(root);
 const state={persistent:{mods:{kotor:{}}}};
 const data=wrap(state,'kotor',audit([f('a')]),'post-patching');
 assert.equal(data.configuration.gameId,'kotor');
 const file=await persist(data,root,undefined,dir);assert.deepEqual(await readSnapshot(file),JSON.parse(JSON.stringify(data)));
 const second=await persist(data,root,undefined,dir);assert.notEqual(second,file);
 await assert.rejects(persist(data,root,undefined,path.join(root,'history')),/outside/);
});
