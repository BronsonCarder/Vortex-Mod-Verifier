'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const MANIFEST=/^vortex\.deployment(?:\.[^/\\]+)?\.json$/i;
const MAX_FILES=250000,MAX_MANIFEST=64*1024*1024,MAX_CLAIMS=500000;
const own=(o,k)=>o&&Object.prototype.hasOwnProperty.call(o,k)?o[k]:undefined;
const portable=s=>typeof s==='string'&&s.length>0&&s.length<=4096&&!/[:\x00-\x1f<>?"*|]/.test(s)&&s.replace(/\\/g,'/').split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[ .]$/.test(x)&&!/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(x))?s.replace(/\\/g,'/'):null;
const key=s=>process.platform==='win32'?s.toLowerCase():s;
const inside=(root,p)=>{const r=path.relative(root,p);return r!==''&&!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep);};
const sameStat=(a,b)=>a.size===b.size&&a.mtimeMs===b.mtimeMs&&a.ino===b.ino&&a.dev===b.dev;
const statInfo=s=>({size:s.size,mtimeMs:s.mtimeMs});
function errorCode(e){return typeof e?.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'READ_ERROR';}
async function hashFile(file,expected){
  const handle=await fs.promises.open(file,'r');
  try{
    const a=await handle.stat();
    if(!a.isFile()||!sameStat(a,expected))throw Object.assign(Error('Changed'),{code:'CHANGED'});
    const hash=crypto.createHash('sha256');
    const buffer=Buffer.allocUnsafe(1024*1024);let n=0;
    while(n<a.size){const r=await handle.read(buffer,0,Math.min(buffer.length,a.size-n),n);if(!r.bytesRead)break;hash.update(buffer.subarray(0,r.bytesRead));n+=r.bytesRead;}
    const b=await handle.stat(),c=await fs.promises.lstat(file);
    if(n!==a.size||!sameStat(a,b)||!sameStat(a,c)||c.isSymbolicLink())throw Object.assign(Error('Changed'),{code:'CHANGED'});
    return hash.digest('hex');
  }finally{await handle.close();}
}
async function safeFile(root,rel){
  const parts=rel.split('/');let current=root;
  for(let i=0;i<parts.length;i++){
    current=path.join(current,parts[i]);
    const s=await fs.promises.lstat(current);
    if(s.isSymbolicLink()||(i===parts.length-1?!s.isFile():!s.isDirectory()))throw Object.assign(Error('Unsafe source'),{code:'UNSAFE_SOURCE'});
    if(i===parts.length-1)return {file:current,stat:s};
  }
}
async function readManifest(file,stat){
  if(stat.size>MAX_MANIFEST)throw Object.assign(Error('Large manifest'),{code:'MANIFEST_LIMIT'});
  const h=await fs.promises.open(file,'r');
  try{
    const a=await h.stat();if(!sameStat(a,stat)||!a.isFile())throw Object.assign(Error('Changed'),{code:'CHANGED'});
    const b=Buffer.alloc(a.size+1);let n=0;
    while(n<b.length){const r=await h.read(b,n,b.length-n,n);if(!r.bytesRead)break;n+=r.bytesRead;}
    if(n!==a.size||!sameStat(a,await h.stat())||!sameStat(a,await fs.promises.lstat(file)))throw Object.assign(Error('Changed'),{code:'CHANGED'});
    return JSON.parse(b.subarray(0,n).toString('utf8').replace(/^\uFEFF/,''));
  }finally{await h.close();}
}
async function scanInstallation(state,gameId,{hash=false,stagingRoot,progress=()=>{},maxFiles=MAX_FILES}={}){
  const configured=own(state.settings?.gameMode?.discovered,gameId)?.path;
  if(typeof configured!=='string'||!path.isAbsolute(configured))throw Error('Game installation path unavailable.');
  const root=await fs.promises.realpath(configured);
  if(path.parse(root).root===root||!(await fs.promises.stat(root)).isDirectory())throw Error('Refusing to scan a filesystem root or non-directory.');
  const out={format:'vortex-mod-verifier.installation',schemaVersion:1,gameId,pathCase:process.platform==='win32'?'insensitive':'exact',startedAt:new Date().toISOString(),hashAlgorithm:hash?'sha256':null,files:[],missing:[],manifests:[],issues:[],summary:{},complete:true,notes:['Unattributed does not mean obsolete: original game, manual mods and generated files are indistinguishable without a baseline.','Manifest ownership describes recorded deployment, not proof of current contents.','Paths are relative to the selected game directory; no file contents or absolute paths are exported.']};
  const issue=(rel,code)=>{out.complete=false;if(out.issues.length<1000)out.issues.push({path:rel,code});};
  let staging;
  if(typeof stagingRoot==='string'&&path.isAbsolute(stagingRoot)){
    try{staging=await fs.promises.realpath(stagingRoot);if(path.parse(staging).root===staging||!(await fs.promises.stat(staging)).isDirectory())staging=undefined;}catch{staging=undefined;}
  }
  if(staging&&(staging===root||inside(staging,root))) {issue('.','STAGING_CONTAINS_GAME');staging=undefined;}
  out.stagingComparison=!!staging;
  const sourceIds=new Map();
  for(const [id,m] of Object.entries(own(state.persistent?.mods,gameId)||{})){
    const rel=portable(m.installationPath);
    if(rel&&m.state==='installed'&&m.type!=='collection'){
      const k=key(rel);sourceIds.set(k,sourceIds.has(k)?null:id);
    }
  }
  const files=new Map(),stack=[{abs:root,rel:''}];
  let seen=0;
  walk:while(stack.length){
    const dir=stack.pop();let entries;
    try{const ds=await fs.promises.lstat(dir.abs);if(ds.isSymbolicLink()||!ds.isDirectory())throw Object.assign(Error('Directory changed'),{code:'CHANGED'});entries=await fs.promises.readdir(dir.abs,{withFileTypes:true});}catch(e){issue(dir.rel||'.',errorCode(e));continue;}
    for(const d of entries){
      if(++seen>maxFiles){issue('.', 'ENTRY_LIMIT');break walk;}
      const rel=dir.rel?dir.rel+'/'+d.name:d.name;
      if(!portable(rel)){issue(dir.rel||'.','UNPORTABLE_NAME');continue;}
      const abs=path.join(dir.abs,d.name);
      if(staging&&(abs===staging||inside(staging,abs))){issue(rel,'STAGING_INSIDE_GAME');continue;}
      try{
        const s=await fs.promises.lstat(abs);
        if(s.isSymbolicLink()){issue(rel,'LINK_SKIPPED');continue;}
        if(s.isDirectory()){stack.push({abs,rel});continue;}
        if(!s.isFile()){issue(rel,'SPECIAL_FILE_SKIPPED');continue;}
        if(files.has(key(rel))){issue(rel,'CASE_COLLISION');continue;}
        files.set(key(rel),{abs,rel,stat:s});
      }catch(e){issue(rel,errorCode(e));}
      if(seen%250===0)progress({stage:'inventory',count:seen});
    }
  }
  const deployed=new Map();let claimCount=0;
  for(const f of files.values()){
    if(!MANIFEST.test(path.basename(f.rel)))continue;
    const record={path:f.rel,entries:0,accepted:0};out.manifests.push(record);
    try{
      const m=await readManifest(f.abs,f.stat);
      if(!m||!Array.isArray(m.files)||m.gameId&&m.gameId!==gameId)throw Object.assign(Error('Invalid manifest'),{code:'INVALID_MANIFEST'});
      // Manifest lives at its deployment destination. Never trust absolute paths in JSON.
      const folder=f.rel.includes('/')?f.rel.slice(0,f.rel.lastIndexOf('/')):'';
      record.entries=m.files.length;
      for(const entry of m.files){
        if(++claimCount>MAX_CLAIMS){issue(f.rel,'CLAIM_LIMIT');break;}
        if(!entry||typeof entry!=='object'){issue(f.rel,'INVALID_MANIFEST_ENTRY');continue;}
        const rel=portable(entry.relPath),target=entry.target===undefined||entry.target===''?'':portable(entry.target);
        if(!rel||target===null){issue(f.rel,'INVALID_MANIFEST_ENTRY');continue;}
        const dest=[folder,target,rel].filter(Boolean).join('/');
        const source=portable(entry.source);
        const owner=source?sourceIds.get(key(source)):undefined;
        const v={manifest:f.rel,relPath:rel,source,modId:owner||undefined,time:typeof entry.time==='number'&&Number.isFinite(entry.time)?entry.time:undefined,merged:Array.isArray(entry.merged)&&entry.merged.length>0};
        const k=key(dest);if(!deployed.has(k))deployed.set(k,{path:dest,claims:[]});
        deployed.get(k).claims.push(v);record.accepted++;
      }
    }catch(e){record.error=errorCode(e);issue(f.rel,record.error);}
  }
  if(!out.manifests.length)out.notes.push('No deployment JSON manifests were found inside the game root; file ownership cannot be inferred.');
  let count=0;
  for(const [k,f] of files){
    const record={path:f.rel,...statInfo(f.stat),provenance:MANIFEST.test(path.basename(f.rel))?'deployment-manifest':'unattributed'};
    const claims=deployed.get(k)?.claims||[];
    if(claims.length){
      record.provenance=claims.length===1?'manifest-listed':'multiple-manifest-claims';
      record.claims=claims.map(c=>({manifest:c.manifest,modId:c.modId,recordedMtime:c.time,merged:c.merged}));
      if(claims.length===1){
        const c=claims[0];
        if(c.time!==undefined)record.mtimeDiffers=Math.abs(f.stat.mtimeMs-c.time)>2000;
        if(staging&&c.modId&&!c.merged&&c.source){
          try{
            const source=await safeFile(staging,c.source+'/'+c.relPath);
            const s=source.stat;
            record.staging={size:s.size,mtimeMs:s.mtimeMs,comparison:s.size!==f.stat.size?'different-size':s.ino&&s.ino===f.stat.ino&&s.dev===f.stat.dev?'same-file-object':'same-size-unverified'};
            if(hash&&record.staging.comparison!=='same-file-object'){
              record.sha256=await hashFile(f.abs,f.stat);
              record.staging.comparison=record.sha256===await hashFile(source.file,s)?'hash-match':'hash-different';
            }
          }catch(e){record.staging={comparison:'unavailable',code:errorCode(e)};issue(f.rel,record.staging.code);}
        }
      }
    }
    if(hash&&!record.sha256){
      try{record.sha256=await hashFile(f.abs,f.stat);}catch(e){issue(f.rel,errorCode(e));record.hashError=errorCode(e);}
    }
    out.files.push(record);
    if(++count%250===0)progress({stage:'compare',count,total:files.size});
  }
  for(const [k,d] of deployed)if(!files.has(k)){
    // Skipped links, unreadable subtrees and entry limits can hide files.
    out.missing.push({path:d.path,status:out.complete?'not-found':'not-observed',modIds:[...new Set(d.claims.map(c=>c.modId).filter(Boolean))]});
  }
  out.files.sort((a,b)=>a.path.localeCompare(b.path));out.missing.sort((a,b)=>a.path.localeCompare(b.path));
  out.summary={files:out.files.length,manifestListed:out.files.filter(f=>f.provenance==='manifest-listed'||f.provenance==='multiple-manifest-claims').length,unattributed:out.files.filter(f=>f.provenance==='unattributed').length,manifestFiles:out.manifests.length,notObserved:out.missing.length,hashed:out.files.filter(f=>f.sha256).length,issues:out.issues.length};
  out.finishedAt=new Date().toISOString();return out;
}
// Resolve the output parent, including junctions, before allowing an audit write.
async function verifyAuditDestination(target,root,staging){
  if(typeof target!=='string'||!path.isAbsolute(target)||!target.toLowerCase().endsWith('.json'))throw Error('Choose an absolute JSON output filename.');
  const parent=await fs.promises.realpath(path.dirname(target));
  const destination=path.join(parent,path.basename(target));
  for(const configured of [root,staging]){
    if(typeof configured!=='string'||!path.isAbsolute(configured))continue;
    let resolved;
    try{resolved=await fs.promises.realpath(configured);}catch(e){if(configured===root)throw e;continue;}
    const rel=path.relative(resolved,destination);
    if(rel===''||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)))throw Error('Save the audit outside the game and staging directories.');
  }
  try{await fs.promises.lstat(destination);throw Error('Audit destination already exists. Choose a new filename.');}
  catch(e){if(e.code!=='ENOENT')throw e;}
  return destination;
}
module.exports={scanInstallation,portable,verifyAuditDestination};
