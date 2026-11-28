'use strict';
const path=require('path');
const {activeGame,overridePath}=require('./snapshot');
const FORMAT='vortex-mod-verifier.patch';
const own=(o,k)=>o&&Object.prototype.hasOwnProperty.call(o,k)?o[k]:undefined;
const fail=m=>{throw new Error(m);};
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const eq=(a,b)=>stable(a)===stable(b);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keys=(o,allowed)=>object(o)&&Object.keys(o).every(k=>allowed.includes(k));
const id=v=>typeof v==='string'&&v.length>0&&v.length<=512&&!/[\x00-\x1f]/.test(v)&&v!=='[redacted]'&&!['__proto__','constructor','prototype'].includes(v);
const order=r=>r&&['before','after'].includes(r.type);
const simple=(r,target)=>r===null||keys(r,['type','reference'])&&order(r)&&keys(r.reference,['id','idHint','versionMatch','archiveId'])&&r.reference.id===target&&(r.reference.idHint===undefined||r.reference.idHint===target)&&(r.reference.versionMatch===undefined||r.reference.versionMatch==='*')&&(r.reference.archiveId===undefined||id(r.reference.archiveId));
const relOK=s=>typeof s==='string'&&s.length<=1024&&s!=='[redacted]'&&!/[\\:\x00-\x1f<>?"*|]/.test(s)&&s.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[ .]$/.test(p));
const pathList=a=>Array.isArray(a)&&a.length<=20000&&a.every(relOK)&&new Set(a.map(p=>p.toLowerCase())).size===a.length;
const sortPaths=a=>[...a].sort((x,y)=>x.localeCompare(y));
function ruleMatches(r,target){return order(r)&&(r.reference?.id===target||r.reference?.idHint===target);}
function listRules(m){return Array.isArray(m.rules)?m.rules:[];}
function rawOverrides(m){return Array.isArray(m.fileOverrides)?m.fileOverrides:[];}
function read(state,game,op){
  const mods=own(state.persistent?.mods,game);
  const mod=own(mods,op.modId);
  if(!mod||mod.state!=='installed'||mod.type==='collection')fail('Not an installed ordinary mod: '+op.modId);
  if(op.kind==='set-order'){
    const target=own(mods,op.targetId);
    if(!target||target.state!=='installed'||target.type==='collection'||op.targetId===op.modId)fail('Invalid rule target: '+op.targetId);
    const matches=listRules(mod).filter(r=>ruleMatches(r,op.targetId));
    if(matches.length>1||!simple(matches[0]??null,op.targetId))fail('Ambiguous or complex existing rule: '+op.modId+' → '+op.targetId);
    return matches[0]??null;
  }
  if(op.kind==='set-overrides'){
    const root=own(state.settings?.gameMode?.discovered,game)?.path;
    if(typeof root!=='string'||!path.isAbsolute(root))fail('Game root unavailable.');
    const values=rawOverrides(mod).map(p=>overridePath(p,root));
    if(!pathList(values))fail('Existing overrides include unknown, duplicate or unsafe paths.');
    return sortPaths(values);
  }
  if(op.kind==='set-enabled'){
    const p=own(state.persistent?.profiles,op.profileId);
    const enabled=own(p?.modState,op.modId)?.enabled;
    if(!p||p.gameId!==game||op.profileId!==state.settings?.profiles?.activeProfileId||typeof enabled!=='boolean')fail('Only explicit enabled states in the active profile are supported.');
    return enabled;
  }
  fail('Unsupported operation.');
}
function normalize(op){
  if(!object(op)||!id(op.modId)||typeof op.reason!=='string'||op.reason.length>1000)fail('Invalid operation or reason.');
  const common=['kind','modId','expected','value','reason'];
  if(op.kind==='set-order'){
    if(!keys(op,[...common,'targetId'])||!id(op.targetId)||!simple(op.expected,op.targetId)||!simple(op.value,op.targetId))fail('Invalid or unsupported order rule.');
  }else if(op.kind==='set-overrides'){
    if(!keys(op,common)||!pathList(op.expected)||!pathList(op.value))fail('Invalid override list: only unique game-relative paths are accepted.');
    op={...op,expected:sortPaths(op.expected),value:sortPaths(op.value)};
  }else if(op.kind==='set-enabled'){
    if(!keys(op,[...common,'profileId'])||!id(op.profileId)||typeof op.expected!=='boolean'||typeof op.value!=='boolean')fail('Invalid enabled-state operation.');
  }else fail('Unsupported operation: '+op.kind);
  if(eq(op.expected,op.value))fail('No-op operation: '+op.modId);
  return op;
}
function cycles(mods,ops){
  const graph=new Map(Object.keys(mods).map(k=>[k,new Set()]));
  const changes=new Map(ops.filter(o=>o.kind==='set-order').map(o=>[JSON.stringify([o.modId,o.targetId]),o]));
  let unresolved=0;
  const add=(source,r)=>{
    if(!order(r)||r.ignored)return;
    const t=r.reference?.id;
    if(!graph.has(t)){unresolved++;return;}
    const [a,b]=r.type==='before'?[source,t]:[t,source];graph.get(a).add(b);
  };
  for(const [source,m] of Object.entries(mods)){
    if(m.type==='collection')continue;
    for(const r of listRules(m)){
      if(order(r)&&changes.has(JSON.stringify([source,r.reference?.id])))continue;
      add(source,r);
    }
  }
  for(const o of changes.values())add(o.modId,o.value);
  const degree=new Map([...graph.keys()].map(k=>[k,0]));
  for(const edges of graph.values())for(const b of edges)degree.set(b,degree.get(b)+1);
  const queue=[...degree].filter(([,v])=>v===0).map(([k])=>k);
  for(let i=0;i<queue.length;i++)for(const b of graph.get(queue[i])){degree.set(b,degree.get(b)-1);if(degree.get(b)===0)queue.push(b);}
  return {cyclic:queue.length!==graph.size,unresolved};
}
function plan(state,patch){
  if(!keys(patch,['format','schemaVersion','gameId','operations'])||patch.format!==FORMAT||patch.schemaVersion!==1||!id(patch.gameId)||!Array.isArray(patch.operations)||!patch.operations.length||patch.operations.length>500)fail('Invalid patch format or operation count.');
  const game=patch.gameId;
  if(activeGame(state)!==game)fail('Switch Vortex to the patch game first.');
  if(state.settings?.automation?.deploy===true)fail('Turn off automatic deployment in Vortex settings before importing corrections.');
  if(Object.keys(state.session?.base?.purges||{}).length||Object.keys(state.session?.base?.toolsRunning||{}).length)fail('Close running tools and finish any purge before applying.');
  const seen=new Set(),ops=patch.operations.map(normalize);
  for(const o of ops){
    const k=JSON.stringify([o.kind,o.modId,o.targetId||o.profileId||'']);
    if(seen.has(k))fail('Duplicate operation: '+o.modId);seen.add(k);
    if(!eq(read(state,game,o),o.expected))fail('Stale patch: '+o.modId+' ('+o.kind+')');
  }
  const warnings=[];
  if(ops.some(o=>o.kind==='set-order')){
    const mods=own(state.persistent?.mods,game);
    if(cycles(mods,[]).cyclic||cycles(mods,ops).cyclic)fail('Existing or proposed explicit order cycle.');
    if(cycles(mods,ops).unresolved)warnings.push('Some existing rules have unresolved or fuzzy targets; Vortex must perform its own conflict checks.');
  }
  if(ops.some(o=>o.kind==='set-overrides'))warnings.push('Override ownership and file existence are not yet verified. Review the paths; no files are deleted.');
  if(ops.some(o=>o.kind==='set-enabled'))warnings.push('Changing enabled mods may affect saves and dependencies. Review Vortex warnings before deployment.');
  return {gameId:game,operations:ops,warnings};
}
function inverse(p){return {format:FORMAT,schemaVersion:1,gameId:p.gameId,operations:[...p.operations].reverse().map(o=>({...o,expected:o.value,value:o.expected,reason:'Undo: '+o.reason.slice(0,990)}))};}
function preview(p){
  const lines=p.operations.map(o=>o.kind==='set-order'?o.modId+' → '+o.targetId+': '+(o.expected?.type||'none')+' → '+(o.value?.type||'none')+'\n'+o.reason:o.kind==='set-enabled'?o.modId+': '+o.expected+' → '+o.value+'\n'+o.reason:o.modId+': file overrides '+o.expected.length+' → '+o.value.length+'\n'+o.expected.filter(x=>!o.value.includes(x)).map(x=>'- '+x).concat(o.value.filter(x=>!o.expected.includes(x)).map(x=>'+ '+x)).join('\n')+'\n'+o.reason);
  return lines.join('\n\n')+(p.warnings.length?'\n\nWarnings:\n'+p.warnings.join('\n'):'');
}
function requireActions(actions,p,api){
  const names=new Set(['setDeploymentNecessary']);
  for(const o of p.operations){
    if(o.kind==='set-order'){if(o.expected||o.value)names.add('removeModRule');if(o.expected||o.value)names.add('addModRule');}
    if(o.kind==='set-overrides')names.add('setFileOverride');
    if(o.kind==='set-enabled')names.add('setModsEnabled');
  }
  if(!api.store||typeof api.store.dispatch!=='function'||[...names].some(n=>typeof actions[n]!=='function'))fail('This Vortex build does not expose all required actions.');
}
async function change(api,actions,game,o){
  const dispatch=a=>api.store.dispatch(a);
  if(o.kind==='set-order'){
    if(o.expected)dispatch(actions.removeModRule(game,o.modId,o.expected));
    if(o.value)dispatch(actions.addModRule(game,o.modId,o.value));
  }else if(o.kind==='set-overrides'){
    const root=own(api.getState().settings?.gameMode?.discovered,game)?.path;
    dispatch(actions.setFileOverride(game,o.modId,o.value.map(s=>path.join(root,...s.split('/')))));
  }else await actions.setModsEnabled(api,o.profileId,[o.modId],o.value,{allowAutoDeploy:false});
}
// Back up the complete inverse before first mutation. Recheck after all async UI/IO.
async function apply(api,actions,patch,saveBackup){
  const p=plan(api.getState(),patch);requireActions(actions,p,api);
  const backup=await saveBackup(inverse(p));
  if(!backup) return {applied:false};
  const fresh=plan(api.getState(),patch);
  if(!eq(p.operations,fresh.operations))fail('Patch changed while saving backup.');
  const completed=[];
  let current;
  try{
    for(const o of fresh.operations){
      if(activeGame(api.getState())!==fresh.gameId||api.getState().settings?.automation?.deploy===true||!eq(read(api.getState(),fresh.gameId,o),o.expected))fail('State changed during apply: '+o.modId);
      current=o;
      await change(api,actions,fresh.gameId,o);
      if(!eq(read(api.getState(),fresh.gameId,o),o.value))fail('Vortex did not accept change: '+o.modId);
      completed.push(o);current=undefined;
    }
    api.store.dispatch(actions.setDeploymentNecessary(fresh.gameId,true));
    return {applied:true,backup};
  }catch(err){
    const failures=[];
    for(const o of [...completed,...(current?[current]:[])].reverse()){
      try{
        const actual=read(api.getState(),fresh.gameId,o);
        if(eq(actual,o.expected))continue;
        // A remove-then-add can fail in the intermediate null state.
        if(!eq(actual,o.value)&&!(o.kind==='set-order'&&actual===null))fail('Unexpected concurrent state');
        await change(api,actions,fresh.gameId,{...o,expected:actual,value:o.expected});
        if(!eq(read(api.getState(),fresh.gameId,o),o.expected))fail('Rollback verification failed');
      }catch(e){failures.push(o.modId+': '+e.message);}
    }
    try{api.store.dispatch(actions.setDeploymentNecessary(fresh.gameId,true));}catch(e){failures.push('Deployment flag: '+e.message);}
    fail(err.message+(failures.length?' | Rollback incomplete: '+failures.join('; '):' | Applied operations rolled back.')+' | Backup: '+backup);
  }
}
module.exports={FORMAT,plan,inverse,preview,apply};
