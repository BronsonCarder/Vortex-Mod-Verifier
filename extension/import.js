'use strict';
const fs=require('fs');
const path=require('path');
const os=require('os');
const {plan,preview,apply}=require('./patch');
const LIMIT=8*1024*1024;
async function readPatch(file){
  const handle=await fs.promises.open(file,'r');
  try{
    const info=await handle.stat();
    if(!info.isFile()||info.size>LIMIT)throw new Error('Patch must be a regular JSON file no larger than 8 MB.');
    const buffer=Buffer.alloc(LIMIT+1);
    let n=0;
    while(n<buffer.length){const r=await handle.read(buffer,n,buffer.length-n,null);if(!r.bytesRead)break;n+=r.bytesRead;}
    if(n>LIMIT)throw new Error('Patch is too large.');
    return JSON.parse(buffer.subarray(0,n).toString('utf8').replace(/^\uFEFF/,''));
  }finally{await handle.close();}
}
async function saveBackup(patch){
  const base=path.join(process.env.APPDATA||path.join(os.homedir(),'.config'),'Vortex','ModVerifierBackups');
  await fs.promises.mkdir(base,{recursive:true,mode:0o700});
  const dir=await fs.promises.mkdtemp(path.join(base,'undo-'));
  const target=path.join(dir,'VortexUndo.json');
  const handle=await fs.promises.open(target,'wx',0o600);
  try{await handle.writeFile(JSON.stringify(patch,null,2)+'\n','utf8');await handle.sync();}
  finally{await handle.close();}
  return target;
}
async function importCorrections(api,deps={}){
  let selected;
  try{selected=await api.selectFile({title:'Select a Vortex correction or undo patch',filters:[{name:'JSON patch',extensions:['json']}]});}
  catch(e){if(['UserCanceled','ProcessCanceled'].includes(e?.name))return false;throw e;}
  if(!selected)return false;
  const patch=await (deps.readPatch||readPatch)(selected);
  const p=plan(api.getState(),patch);
  const result=await api.showDialog('question','Review configuration changes',{
    text:'Game: '+p.gameId+' | '+p.operations.length+' change(s). A local inverse patch will be saved before applying. Deployment is not requested by this extension. Review all changes carefully.',
    message:preview(p),options:{wrap:true,translated:false}
  },[{label:'Cancel',default:true},{label:'Apply corrections'}]);
  if(result?.action!=='Apply corrections')return false;
  const actions=deps.actions||require('vortex-api').actions;
  const outcome=await apply(api,actions,patch,deps.saveBackup||saveBackup);
  if(outcome.applied)await api.showDialog('info','Configuration updated',{
    text:'Changes verified in Vortex state. Review Vortex conflict and dependency warnings before deployment. To undo, open Import / Undo and select the backup below.',
    message:outcome.backup,options:{wrap:true,translated:false}
  },[{label:'OK'}]);
  return outcome.applied;
}
module.exports={importCorrections,readPatch,saveBackup};
