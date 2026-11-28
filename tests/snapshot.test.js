'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {snapshot,defaults,games,activeGame}=require('../extension/snapshot');
const state={app:{appVersion:'1.2.3'},settings:{profiles:{activeProfileId:'p'},mods:{activator:{kotor:'hardlink'}}},persistent:{profiles:{p:{gameId:'kotor',name:'PRIVATE',modState:{a:{enabled:true},b:{enabled:false}}},q:{gameId:'skyrimse',modState:{}}},mods:{kotor:{a:{state:'installed',attributes:{modName:'A',modId:123,version:'1',token:'SECRET',customFileName:'C:\\Users\\Private\\file.zip'},rules:[{type:'before',reference:{id:'b',secret:'SECRET'}},{type:'requires',reference:{id:'b'},ignored:true}],fileOverrides:['override/foo.2da']},b:{state:'installed'},c:{type:'collection',attributes:{collectionId:1,revisionNumber:2},rules:[{type:'requires',reference:{id:'a'},extra:{phase:3,url:'https://private.example'}}]}},skyrimse:{z:{attributes:{name:'OTHER_GAME'}}}},deployment:{needToDeploy:{kotor:false}}}};
const run=(o=defaults())=>snapshot(state,'kotor',o,new Date('2026-01-01T00:00:00Z'));
test('game discovery and active profile',()=>{assert.deepEqual(games(state),['kotor','skyrimse']);assert.equal(activeGame(state),'kotor');});
test('identities and profile flags',()=>{const s=run().sections;assert.equal(s.mods[0].attributes.modId,123);assert.equal(s.profiles[0].mods[1].enabled,false);assert.equal(s.profiles.length,1);});
test('rules, ignored dependencies, file overrides and legacy phase',()=>{const s=run().sections;assert.equal(s.rules[0].rules[0].reference.id,'b');assert.equal(s.dependencies[0].rules[0].ignored,true);assert.equal(s.rules[0].fileOverrides[0],'override/foo.2da');assert.equal(s.collections[0].rules[0].phase,3);});
test('privacy and game isolation',()=>{const j=JSON.stringify(run());for(const x of ['SECRET','PRIVATE','Users','OTHER_GAME','private.example'])assert.ok(!j.includes(x));assert.ok(j.includes('[redacted]'));});
test('section selection and missing state',()=>{assert.deepEqual(Object.keys(run({mods:true}).sections),['mods']);assert.throws(()=>snapshot({},'kotor'),/managed game/);assert.equal(run().sections.deployment.needsDeployment,false);});
test('no state mutation and deterministic serialization',()=>{const before=JSON.stringify(state);assert.deepEqual(run(),run());assert.equal(JSON.stringify(state),before);});


test('absolute deployment overrides are portable, outside paths remain private',()=>{
  const {overridePath}=require('../extension/snapshot');
  assert.equal(overridePath('D:\\Games\\KOTOR\\Override\\foo.tpc','D:\\Games\\KOTOR'),'Override/foo.tpc');
  assert.equal(overridePath('d:\\games\\kotor\\Override\\foo.tpc','D:\\Games\\KOTOR'),'Override/foo.tpc');
  assert.equal(overridePath('D:\\Games\\KOTOR2\\foo.tpc','D:\\Games\\KOTOR'),'[redacted]');
  assert.equal(overridePath('C:\\Users\\Private\\foo.tpc','D:\\Games\\KOTOR'),'[redacted]');
  assert.equal(overridePath('D:\\Games\\KOTOR\\foo.tpc',undefined),'[redacted]');
  assert.equal(overridePath('Override\\foo.tpc',undefined),'Override/foo.tpc');
  assert.equal(overridePath('../foo.tpc','D:\\Games\\KOTOR'),'[redacted]');
  assert.equal(overridePath('/home/private/game/Data/foo.esp','/home/private/game'),'Data/foo.esp');
});
test('snapshot uses discovered game root for overrides',()=>{
  const fixture=JSON.parse(JSON.stringify(state));
  fixture.settings.gameMode={discovered:{kotor:{path:'D:\\Games\\KOTOR'}}};
  fixture.persistent.mods.kotor.a.fileOverrides=['D:\\Games\\KOTOR\\Override\\foo.tpc'];
  const result=snapshot(fixture,'kotor');
  assert.equal(result.schemaVersion,2);
  assert.equal(result.sections.rules[0].fileOverrides[0],'Override/foo.tpc');
  assert.ok(!JSON.stringify(result).includes('D:\\\\Games'));
});
test('game dropdown uses known names, active first',()=>{
  const {gameChoices}=require('../extension/snapshot');
  const fixture={...state,session:{gameMode:{known:[{id:'kotor',name:'Star Wars: KOTOR'},{id:'skyrimse',name:'Skyrim SE'}]}}};
  assert.deepEqual(gameChoices(fixture),[{id:'kotor',label:'Star Wars: KOTOR',active:true},{id:'skyrimse',label:'Skyrim SE',active:false}]);
});
