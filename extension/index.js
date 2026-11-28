'use strict';
const fs=require('fs');
const {OPTIONS,games,activeGame,snapshot}=require('./snapshot');
const labels={kotor:'Knights of the Old Republic',kotor2:'Knights of the Old Republic II',skyrimse:'Skyrim Special / Anniversary Edition',skyrim:'Skyrim'};
const hints={kotor:'Override, modules and patcher logs',kotor2:'Override, modules and restoration mods',skyrimse:'Plugins, SKSE, generated patches and LOD',skyrim:'Plugins and generated patches'};
const actionTitle='Vortex Mod Verifier';

async function exportConfiguration(api,writeFile=fs.promises.writeFile) {
  const state=api.getState();
  const available=games(state);
  if(!available.length) throw new Error('Manage a game in Vortex before exporting.');
  const active=activeGame(state);
  const selected=available.includes(active)?active:available[0];
  // Native Vortex controls: no React imports or custom renderer dependency.
  const result=await api.showDialog('question',actionTitle,{
    text:'Select standard export sections, then choose a managed game. Configuration only; game-specific installation scans will be added later. Review the JSON before sharing.',
    checkboxes:Object.entries(OPTIONS).map(([id,text])=>({id:'section:'+id,text,value:true})),
    choices:available.map((id,i)=>({id:'game:'+i,text:(labels[id]||id)+(id===active?' (active)':'')+(hints[id]?' — future: '+hints[id]:''),value:id===selected})),
    options:{order:['text','checkboxes','choices']}
  },[{label:'Cancel'},{label:'Export',default:true}]);
  if(!result||result.action!=='Export')return false;
  const input=result.input||{};
  const chosen=available.filter((_,i)=>input['game:'+i]===true);
  if(chosen.length!==1)throw new Error('Select exactly one managed game.');
  const options=Object.fromEntries(Object.keys(OPTIONS).map(k=>[k,input['section:'+k]===true]));
  if(!Object.values(options).some(Boolean))throw new Error('Select at least one export section.');
  // Read current state after the dialog, rather than exporting an outdated capture.
  const data=snapshot(api.getState(),chosen[0],options);
  const fileOptions={title:'Export configuration snapshot',defaultPath:'VortexSnapshot.json',filters:[{name:'JSON snapshot',extensions:['json']}]};
  let target;
  try {
    if(typeof api.saveFile==='function')target=await api.saveFile(fileOptions);
    else if(typeof api.selectFile==='function')target=await api.selectFile({...fileOptions,create:true});
    else throw new Error('No compatible file save dialog is available.');
  } catch(err) {
    if(err && ['UserCanceled','ProcessCanceled'].includes(err.name))return false;
    throw err;
  }
  if(!target)return false;
  await writeFile(target,JSON.stringify(data,null,2)+'\n','utf8');
  api.sendNotification?.({type:'success',title:actionTitle,message:'Configuration snapshot exported.',displayMS:5000});
  return true;
}
function init(context) {
  let busy=false;
  const open=async()=>{
    if(busy)return;
    busy=true;
    try {await exportConfiguration(context.api);}
    catch(err){context.api.showErrorNotification?.('Vortex Mod Verifier: export failed',err,{allowReport:false});}
    finally{busy=false;}
  };
  context.registerAction('mod-icons',100,'export',{pinned:true,noCollapse:true},actionTitle,open);
  return true;
}
module.exports={default:init,exportConfiguration};
