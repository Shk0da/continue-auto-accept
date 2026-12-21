'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID}=require('node:crypto');

// A private, expiring lease. No network services, no persistent ON setting.
function lease(file:string){
  try{
    const stat=fs.lstatSync(file);
    const age=Date.now()-stat.mtimeMs;
    if(!stat.isFile() || stat.uid!==process.getuid!() || (stat.mode & 0o077) || age>8000 || age< -1000)return;
    const {pid,id}=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!Number.isSafeInteger(pid) || pid<=0 || typeof id!=='string')return;
    process.kill(pid,0);
    return id;
  }catch{return;}
}
function event(file:string,id:string,msg:string){
  const dir=path.dirname(file);
  const target=path.join(dir,randomUUID()+'.event');
  fs.writeFileSync(target+'.tmp',JSON.stringify({id,msg}),{mode:0o600,flag:'wx'});
  fs.renameSync(target+'.tmp',target);
}
async function openGate(file:string,log:(msg:string)=>void, lost:()=>void) {
  const dir=path.dirname(file);
  const parent=path.dirname(dir);
  for(const p of [parent,dir]){
    fs.mkdirSync(p,{mode:0o700,recursive:true});
    const stat=fs.lstatSync(p);
    if (!stat.isDirectory() || stat.uid!==process.getuid!() || (stat.mode & 0o077))
      throw new Error('Для '+p+' требуются права 0700 и текущий владелец.');
  }
  if(lease(file))throw new Error('Проект уже включён в другом окне.');
  if(fs.existsSync(file))fs.unlinkSync(file);
  const id=randomUUID();
  fs.writeFileSync(file,JSON.stringify({id,pid:process.pid}),{mode:0o600,flag:'wx'});
  const drain=()=>{
    for(const f of fs.readdirSync(dir)){
      if(!/^[a-f0-9-]+\.event$/.test(f))continue;
      const p=path.join(dir,f);
      try{
        const data=JSON.parse(fs.readFileSync(p,'utf8'));
        if(data.id===id && typeof data.msg==='string')log(data.msg);
        fs.unlinkSync(p);
      }catch{}
    }
  };
  let enabled=true, last=Date.now();
  const timer=setInterval(()=>{
    if(!enabled)return;
    try{
      if(lease(file)!==id)throw new Error('session lost');
      if(Date.now()-last>=1200){last=Date.now();fs.utimesSync(file,new Date(),new Date());}
      drain();
    }catch{close();lost();}
  },250);
  function close(){
    if(!enabled)return;
    enabled=false;
    clearInterval(timer);
    try{if(lease(file)===id){fs.unlinkSync(file);drain();}}catch{}
  }
  return close;
}
module.exports={openGate,lease,event};
