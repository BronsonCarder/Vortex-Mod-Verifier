'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('path');
const {FORMAT,plan,apply,inverse,preview}=require('../extension/patch');
const {importCorrections}=require('../extension/import');
const rule=(type,id)=>({type,reference:{id,idHint:id,versionMatch:'*'}});
const order=(modId,targetId,expected,value)=>({kind:'set-order',modId,targetId,expected,value,reason:'Test ordering'});
const enabled=(expected,value)=>({kind:'set-enabled',modId:'a',profileId:'p',expected,value,reason:'Test profile'});
const overrides=(expected,value)=>({kind:'set-overrides',modId:'a',expected,value,reason:'Test override'});
const patch=(...operations)=>({format:FORMAT,schemaVersion:1,gameId:'kotor',operations});
function fixture(){
 const root=path.resolve('game');
 const state={persistent:{mods:{kotor:{a:{state:'installed',rules:[],fileOverrides:[path.join(root,'Override','x.tpc')]},b:{state:'installed',rules:[]},c:{state:'installed',rules:[]},collection:{state:'installed',type:'collection'}}},profiles:{p:{gameId:'kotor',modState:{a:{enabled:true}}}}},settings:{profiles:{activeProfileId:'p'},gameMode:{discovered:{kotor:{path:root}}}}};
 const mods=state.persistent.mods.kotor;
 const calls={dispatch:0,backups:[],dialogs:0};
 const api={getState:()=>state,store:{dispatch:fn=>{calls.dispatch++;fn();}}};
 const actions={
  addModRule:(g,m,r)=>()=>{mods[m].rules.push(r);},
  removeModRule:(g,m,r)=>()=>{mods[m].rules=mods[m].rules.filter(x=>JSON.stringify(x)!==JSON.stringify(r));},
  setFileOverride:(g,m,v)=>()=>{mods[m].fileOverrides=v;},
  setModsEnabled:async(api,p,ids,v)=>{state.persistent.profiles[p].modState[ids[0]].enabled=v;},
  setDeploymentNecessary:()=>()=>{}
 };
 const backup=async p=>{calls.backups.push(JSON.parse(JSON.stringify(p)));assert.equal(calls.dispatch,0);return 'backup.json';};
 return {state,mods,api,actions,calls,backup};
}
test('valid patch is read-only until apply and supports preview',()=>{
 const {state}=fixture();const p=patch(order('a','b',null,rule('before','b')),overrides(['Override/x.tpc'],['Override/y.tpc']),enabled(true,false));
 const before=JSON.stringify(state),result=plan(state,p);
 assert.equal(result.operations.length,3);assert.ok(preview(result).includes('+ Override/y.tpc'));assert.equal(JSON.stringify(state),before);
 assert.equal(inverse(result).operations[0].value,true);
});
test('reject stale, wrong game, duplicate, unsupported and unsafe operations',()=>{
 const {state}=fixture();
 for(const p of [patch(enabled(false,true)),{...patch(enabled(true,false)),gameId:'skyrimse'},patch(enabled(true,false),enabled(true,false)),patch({...enabled(true,false),extra:'bad'}),patch(overrides(['Override/x.tpc'],['../bad'])),patch(overrides(['Override/x.tpc'],['C:/bad'])),patch(overrides(['Override/x.tpc'],['[redacted]'])),patch(order('a','collection',null,rule('before','collection'))),patch(order('a','a',null,rule('before','a')))])assert.throws(()=>plan(state,p));
});
test('reject direct cycles and ambiguous rules',()=>{
 const {state,mods}=fixture();mods.b.rules=[rule('before','c')];mods.c.rules=[rule('before','a')];
 assert.throws(()=>plan(state,patch(order('a','b',null,rule('before','b')))),/cycle/);
 mods.a.rules=[{...rule('before','b'),extra:{name:'complex'}}];
 assert.throws(()=>plan(state,patch(order('a','b',null,rule('after','b')))),/complex/);
});
test('apply then undo round trip',async()=>{
 const {state,mods,api,actions,calls,backup}=fixture();const p=patch(order('a','b',null,rule('before','b')),overrides(['Override/x.tpc'],['Override/y.tpc']),enabled(true,false));
 const result=await apply(api,actions,p,backup);
 assert.equal(result.applied,true);assert.equal(mods.a.rules[0].type,'before');assert.equal(state.persistent.profiles.p.modState.a.enabled,false);
 assert.equal(await apply(api,actions,calls.backups[0],async()=> 'redo.json').then(r=>r.applied),true);
 assert.equal(mods.a.rules.length,0);assert.equal(state.persistent.profiles.p.modState.a.enabled,true);assert.equal(path.basename(mods.a.fileOverrides[0]),'x.tpc');
});
test('backup failure and cancellation cause zero writes',async()=>{
 const {api,actions,calls}=fixture();const p=patch(order('a','b',null,rule('before','b')));
 await assert.rejects(apply(api,actions,p,async()=>{throw Error('disk');}),/disk/);
 assert.equal((await apply(api,actions,p,async()=>undefined)).applied,false);assert.equal(calls.dispatch,0);
});
test('stale state after backup is rejected',async()=>{
 const {api,actions,mods,calls}=fixture();const p=patch(order('a','b',null,rule('before','b')));
 await assert.rejects(apply(api,actions,p,async()=>{mods.a.rules.push(rule('after','b'));return 'backup';}),/Stale/);assert.equal(calls.dispatch,0);
});
test('partial failure automatically restores verified operations',async()=>{
 const {api,actions,mods,backup}=fixture();actions.setFileOverride=()=>()=>{throw Error('injected');};
 const p=patch(order('a','b',null,rule('before','b')),overrides(['Override/x.tpc'],['Override/y.tpc']));
 await assert.rejects(apply(api,actions,p,backup),/Applied operations rolled back/);assert.equal(mods.a.rules.length,0);assert.equal(path.basename(mods.a.fileOverrides[0]),'x.tpc');
});
test('failed rule replacement restores original rule',async()=>{
 const {api,actions,mods,backup}=fixture();mods.a.rules=[rule('before','b')];
 const original=actions.addModRule;actions.addModRule=(g,m,r)=>r.type==='after'?()=>{throw Error('injected');}:original(g,m,r);
 await assert.rejects(apply(api,actions,patch(order('a','b',rule('before','b'),rule('after','b'))),backup),/rolled back/);
 assert.equal(mods.a.rules[0].type,'before');
});
test('import cancellation never saves backup or mutates configuration',async()=>{
 const {api,actions,calls}=fixture();api.selectFile=async()=> 'patch.json';api.showDialog=async()=>({action:'Cancel'});
 const result=await importCorrections(api,{actions,readPatch:async()=>patch(enabled(true,false)),saveBackup:async()=>{throw Error('unexpected backup');}});
 assert.equal(result,false);assert.equal(calls.dispatch,0);
});
test('confirmed import applies and presents undo location',async()=>{
 const {api,actions,calls,state,backup}=fixture();api.selectFile=async()=> 'patch.json';
 api.showDialog=async(type,title,body)=>{calls.dialogs++;if(type==='question'){assert.ok(body.message.includes('true → false'));return {action:'Apply corrections'};}assert.equal(body.message,'backup.json');return {action:'OK'};};
 assert.equal(await importCorrections(api,{actions,readPatch:async()=>patch(enabled(true,false)),saveBackup:backup}),true);
 assert.equal(calls.dialogs,2);assert.equal(state.persistent.profiles.p.modState.a.enabled,false);
});

test('automatic deployment blocks import before mutation',async()=>{
 const {state,api,actions,calls,backup}=fixture();state.settings.automation={deploy:true};
 await assert.rejects(apply(api,actions,patch(enabled(true,false)),backup),/automatic deployment/);
 assert.equal(calls.dispatch,0);assert.equal(calls.backups.length,0);
});
test('missing Vortex action blocks apply before backup',async()=>{
 const {api,actions,calls,backup}=fixture();delete actions.setModsEnabled;
 await assert.rejects(apply(api,actions,patch(enabled(true,false)),backup),/required actions/);
 assert.equal(calls.dispatch,0);assert.equal(calls.backups.length,0);
});
