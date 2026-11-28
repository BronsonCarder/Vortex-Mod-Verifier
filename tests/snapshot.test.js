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

