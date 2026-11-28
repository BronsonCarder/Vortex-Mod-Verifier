'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const entry=require('../extension/index');
const {defaults,OPTIONS}=require('../extension/snapshot');
function fixture(){
  const state={persistent:{mods:{kotor:{a:{state:'installed'}},skyrimse:{b:{state:'installed'}}},profiles:{p:{gameId:'kotor',modState:{a:{enabled:true}}}}},settings:{profiles:{activeProfileId:'p'}}};
  const calls={saves:0,writes:[],notifications:0};
  const api={getState:()=>state,saveFile:async()=>{calls.saves++;return 'test.json';},sendNotification:()=>calls.notifications++};
  const write=async(path,data,encoding)=>calls.writes.push({path,data:JSON.parse(data),encoding});
  return {api,calls,write,state};
}
test('registers pinned toolbar and compact dropdown dialog',()=>{
  let action,Dialog;
  class Component {constructor(){this.state={};}setState(s,cb){Object.assign(this.state,s);if(cb)cb();}}
  const React={Component,createRef:()=>({current:null}),createElement:(type,props,...children)=>({type,props:props||{},children})};
  const {api}=fixture();
  assert.equal(entry.default({api,registerAction:(...a)=>action=a,registerDialog:(_id,C)=>Dialog=C},React),true);
  assert.equal(action[0],'mod-icons');assert.equal(action[2],'export');assert.equal(action[3].pinned,true);
  const dialog=new Dialog();let opened=false;dialog.dialog.current={showModal:()=>opened=true};
  dialog.componentDidMount();action[5]();assert.equal(opened,true);
  assert.equal(dialog.state.game,'kotor');
  const tree=dialog.render();const select=tree.children.find(x=>x.type==='select');
  assert.equal(select.children.length,2);
  assert.equal(select.props.value,'kotor');
  select.props.onChange({target:{value:'skyrimse'}});
  assert.equal(dialog.state.game,'skyrimse');assert.equal(Object.keys(dialog.state.options).length,Object.keys(OPTIONS).length);
  dialog.componentWillUnmount();
});
test('exports selected game and sections',async()=>{
  const {api,calls,write}=fixture();
  assert.equal(await entry.exportConfiguration(api,'skyrimse',{mods:true},write),true);
  assert.equal(calls.writes[0].data.gameId,'skyrimse');
  assert.deepEqual(Object.keys(calls.writes[0].data.sections),['mods']);
  assert.equal(calls.writes[0].data.sections.mods[0].id,'b');
  assert.equal(calls.notifications,1);
});
test('cancel file dialog skips write and notification',async()=>{
  const {api,calls,write}=fixture();api.saveFile=async()=>undefined;
  assert.equal(await entry.exportConfiguration(api,'kotor',defaults(),write),false);assert.equal(calls.writes.length,0);assert.equal(calls.notifications,0);
});
test('legacy save dialog fallback and canceled error',async()=>{
  const {api,calls,write}=fixture();delete api.saveFile;
  api.selectFile=async(opts)=>{assert.equal(opts.create,true);return 'legacy.json';};
  assert.equal(await entry.exportConfiguration(api,'kotor',defaults(),write),true);
  assert.equal(calls.writes[0].path,'legacy.json');
  api.selectFile=async()=>{const e=new Error('cancel');e.name='UserCanceled';throw e;};
  assert.equal(await entry.exportConfiguration(api,'kotor',defaults(),write),false);assert.equal(calls.writes.length,1);
});
test('invalid game selection or empty sections cannot save',async()=>{
  const {api,calls,write}=fixture();
  await assert.rejects(entry.exportConfiguration(api,'invalid',defaults(),write),/managed game/);
  await assert.rejects(entry.exportConfiguration(api,'kotor',{},write),/at least one/);
  assert.equal(calls.saves,0);
});
test('no managed games cannot save',async()=>{
  const {api,calls,write}=fixture();api.getState=()=>({});
  await assert.rejects(entry.exportConfiguration(api,'kotor',defaults(),write),/managed game/);
  assert.equal(calls.saves,0);
});
