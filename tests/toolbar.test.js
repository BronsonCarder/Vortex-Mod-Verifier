'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const entry=require('../extension/index');
const {OPTIONS}=require('../extension/snapshot');
function fixture(){
  const state={persistent:{mods:{kotor:{a:{state:'installed'}},skyrimse:{b:{state:'installed'}}},profiles:{p:{gameId:'kotor',modState:{a:{enabled:true}}}}},settings:{profiles:{activeProfileId:'p'}}};
  const calls={dialogs:0,saves:0,writes:[],notifications:0};
  const api={getState:()=>state,showDialog:async(_type,_title,content)=>{
    calls.dialogs++;
    assert.equal(content.choices.filter(c=>c.value).length,1);
    assert.equal(content.choices.find(c=>c.value).id,'game:0');
    assert.equal(content.checkboxes.length,Object.keys(OPTIONS).length);
    return {action:'Export',input:{'game:1':true,'section:mods':true}};
  },saveFile:async()=>{calls.saves++;return 'test.json';},sendNotification:()=>calls.notifications++};
  const write=async(path,data,encoding)=>calls.writes.push({path,data:JSON.parse(data),encoding});
  return {api,calls,write,state};
}
test('registers native pinned Mods toolbar action',()=>{
  let args;
  assert.equal(entry.default({api:{},registerAction:(...a)=>args=a}),true);
  assert.equal(args[0],'mod-icons');assert.equal(args[2],'export');
  assert.equal(args[3].pinned,true);assert.equal(typeof args[5],'function');
});
test('exports selected game and sections through native dialog',async()=>{
  const {api,calls,write}=fixture();
  assert.equal(await entry.exportConfiguration(api,write),true);
  assert.equal(calls.writes[0].data.gameId,'skyrimse');
  assert.deepEqual(Object.keys(calls.writes[0].data.sections),['mods']);
  assert.equal(calls.writes[0].data.sections.mods[0].id,'b');
  assert.equal(calls.notifications,1);
});
test('cancel configuration skips save and write',async()=>{
  const {api,calls,write}=fixture();api.showDialog=async()=>({action:'Cancel'});
  assert.equal(await entry.exportConfiguration(api,write),false);assert.equal(calls.saves,0);assert.equal(calls.writes.length,0);
});
test('cancel file dialog skips write and notification',async()=>{
  const {api,calls,write}=fixture();api.saveFile=async()=>undefined;
  assert.equal(await entry.exportConfiguration(api,write),false);assert.equal(calls.writes.length,0);assert.equal(calls.notifications,0);
});
test('legacy save dialog fallback and canceled error',async()=>{
  const {api,calls,write}=fixture();delete api.saveFile;
  api.selectFile=async(opts)=>{assert.equal(opts.create,true);return 'legacy.json';};
  assert.equal(await entry.exportConfiguration(api,write),true);
  assert.equal(calls.writes[0].path,'legacy.json');
  api.selectFile=async()=>{const e=new Error('cancel');e.name='UserCanceled';throw e;};
  assert.equal(await entry.exportConfiguration(api,write),false);assert.equal(calls.writes.length,1);
});
test('invalid game selection or empty sections cannot save',async()=>{
  const {api,calls,write}=fixture();
  api.showDialog=async()=>({action:'Export',input:{'game:0':true,'game:1':true,'section:mods':true}});
  await assert.rejects(entry.exportConfiguration(api,write),/exactly one/);
  api.showDialog=async()=>({action:'Export',input:{'game:0':true}});
  await assert.rejects(entry.exportConfiguration(api,write),/at least one/);
  assert.equal(calls.saves,0);
});
test('no managed games fails without opening a dialog',async()=>{
  const {api,calls,write}=fixture();api.getState=()=>({});
  await assert.rejects(entry.exportConfiguration(api,write),/Manage a game/);
  assert.equal(calls.dialogs,0);
});
