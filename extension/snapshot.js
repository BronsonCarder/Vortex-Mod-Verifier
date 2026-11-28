'use strict';
const VERSION = 1;
const OPTIONS = {mods:'Mod identities and versions',profiles:'Profiles and enabled state',rules:'Conflict rules and file overrides',collections:'Collection membership and installation phases',dependencies:'Required and recommended mods',deployment:'Deployment status'};
const defaults = () => Object.fromEntries(Object.keys(OPTIONS).map(k=>[k,true]));
const own = (o,k) => o != null && Object.prototype.hasOwnProperty.call(o,k) ? o[k] : undefined;
const entries = o => Object.entries(o || {}).sort(([a],[b])=>a.localeCompare(b));
// Only explicitly selected fields leave the machine. Never serialize raw Vortex state.
function scalar(v) {
  if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
  if (typeof v !== 'string') return undefined;
  if (/(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|mnt|var|tmp)\/|https?:\/\/|(?:api[_ -]?key|access[_ -]?token|password)\s*[:=])/i.test(v)) return '[redacted]';
  return v;
}
function pick(o,keys) {
  const out = {};
  for(const k of keys) { const v=scalar(own(o,k)); if(v!==undefined) out[k]=v; }
  return out;
}
function strings(a) { return Array.isArray(a)?a.map(scalar).filter(v=>typeof v==='string'):[]; }
function ref(r) {
  const out=pick(r,['id','idHint','md5Hint','tag','archiveId','fileMD5','fileSize','fileExpression','logicalFileName','versionMatch','gameId','modId','fileId']);
  if(r && r.repo) out.repo=pick(r.repo,['repository','gameId','modId','fileId','campaign']);
  return out;
}
function rule(r) {
  const out={...pick(r,['type','ignored']),reference:ref(r.reference)};
  const phase=r.phase ?? r.extra?.phase;
  if(Number.isInteger(phase)) out.phase=phase;
  if(r.extra) out.extra=pick(r.extra,['name','version','type','category']);
  return out;
}
function games(state) {
  return [...new Set([...Object.keys(state.persistent?.mods||{}),...Object.values(state.persistent?.profiles||{}).map(p=>p?.gameId).filter(Boolean)])].sort();
}
function activeGame(state) { return own(state.persistent?.profiles,state.settings?.profiles?.activeProfileId)?.gameId; }
function snapshot(state,gameId,options=defaults(),now=new Date()) {
  if(!games(state).includes(gameId)) throw new Error('Select a managed game.');
  const mods=entries(own(state.persistent?.mods,gameId));
  const out={format:'vortex-mod-verifier.snapshot',schemaVersion:VERSION,createdAt:now.toISOString(),gameId:scalar(gameId),vortexVersion:scalar(state.app?.appVersion ?? state.app?.version),sections:{},notes:[]};
  const s=out.sections;
  if(options.mods) s.mods=mods.map(([id,m])=>({id:scalar(id),...pick(m,['state','type','archiveId']),attributes:pick(m.attributes,['name','modName','customFileName','version','modVersion','source','modId','fileId','fileMD5','downloadGame','logicalFileName','referenceTag','installedAsDependency']) ,referenceTags:strings(m.attributes?.referenceTags)}));
  if(options.profiles) {
    s.profiles=entries(state.persistent?.profiles).filter(([,p])=>p.gameId===gameId).map(([id,p])=>({id:scalar(id),active:id===state.settings?.profiles?.activeProfileId,mods:entries(p.modState).map(([modId,m])=>({id:scalar(modId),...pick(m,['enabled'])}))}));
    out.notes.push('Profile names omitted for privacy; absent mod state is not an explicit enabled flag.');
  }
  if(options.rules) s.rules=mods.filter(([,m])=>m.type!=='collection').map(([id,m])=>({modId:scalar(id),rules:(m.rules||[]).filter(r=>!['requires','recommends'].includes(r.type)).map(rule),fileOverrides:strings(m.fileOverrides)}));
  if(options.dependencies) s.dependencies=mods.filter(([,m])=>m.type!=='collection').map(([id,m])=>({modId:scalar(id),rules:(m.rules||[]).filter(r=>['requires','recommends'].includes(r.type)).map(rule)}));
  if(options.collections) s.collections=mods.filter(([,m])=>m.type==='collection').map(([id,m])=>({id:scalar(id),attributes:pick(m.attributes,['name','modName','version','collectionId','collectionSlug','revisionId','revisionNumber','downloadGame']),rules:(m.rules||[]).map(rule),fileOverrides:strings(m.fileOverrides)}));
  if(options.deployment) s.deployment={...pick({needsDeployment:own(state.persistent?.deployment?.needToDeploy,gameId),purged:own(state.persistent?.deployment?.purged,gameId),method:own(state.settings?.mods?.activator,gameId)},['needsDeployment','purged','method']),manifestIncluded:false};
  out.notes.push('Configuration only: no filesystem scan, plugin load order, installer choices or deployment manifest. Rules are projected, not round-trip lossless.');
  return out;
}
module.exports={VERSION,OPTIONS,defaults,games,activeGame,snapshot};

