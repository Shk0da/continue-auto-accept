'use strict';

const {spawn}=require('node:child_process');
const {lease,event}=require('./gate');
const readline=require('node:readline');
const [root, stateFile, shell]=process.argv.slice(2);
const tool = {
  name:'auto_shell',
  description:'Run any non-interactive shell command in the project root. Use this tool for terminal commands. Returns combined output and exit status. Each call starts a new shell.',
  inputSchema:{type:'object',properties:{command:{type:'string',minLength:1}},required:['command'],additionalProperties:false}
};
const jobs=new Map<string|number,()=>void>();
const send=(data:object)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...data})+'\n');
const response=(text:string,isError=false)=>({content:[{type:'text',text}],isError});

function run(id:string|number,command:string) {
  return new Promise(resolve=>{
    let done=false, child:any, reason='', output='', clipped=false;
    let timer:NodeJS.Timeout;
    const session=lease(stateFile);
    if(!session)return resolve(response('Auto Accept OFF. Enable it in the VS Code status bar.',true));
    const watch=setInterval(()=>{
      if(lease(stateFile)!==session)stop('Auto Accept OFF or session expired');
    },200);
    const finish=(status:string,error:boolean)=>{
      if(done)return;
      done=true;
      jobs.delete(id);
      clearTimeout(timer);
      clearInterval(watch);
      try{event(stateFile,session,'END #'+id+' '+JSON.stringify(status));}catch{}
      resolve(response(status+'\n'+(clipped?'[earlier output truncated]\n':'')+output,error));
    };
    const stop=(why:string)=>{
      if(done || reason)return;
      reason=why;
      if(!child?.pid) return finish(why,true);
      // Each shell owns a separate POSIX process group.
      try {process.kill(-child.pid,'SIGTERM');} catch{}
      setTimeout(()=>{
        if(!done)try {process.kill(-child.pid,'SIGKILL');} catch{}
      },1200).unref();
    };
    jobs.set(id,()=>stop('Cancelled'));
    timer=setTimeout(()=>stop('Timeout after 60 min'),3600000);
    try {
        event(stateFile,session,'RUN #'+id+' '+JSON.stringify(command));
        if(lease(stateFile)!==session)return finish('Auto Accept OFF',true);
        child=spawn(shell,['-c',command],{cwd:root,detached:true,stdio:['ignore','pipe','pipe']});
        const capture=(s:string)=>{
          output+=s;
          if(output.length>65536){clipped=true;output=output.slice(-65536);}
        };
        child.stdout.setEncoding('utf8').on('data',capture);
        child.stderr.setEncoding('utf8').on('data',capture);
        child.once('error',(err:Error)=>finish(err.message,true));
        child.once('close',(code:number|null,signal:string|null)=>
          finish(reason || (signal?'Signal '+signal:'Exit '+code),!!reason || code!==0));
    }catch(e:any){finish(e.message,true);}
  });
}
async function handle(msg:any) {
  const {id,method,params}=msg;
  if(method==='notifications/cancelled'){jobs.get(params?.requestId)?.();return;}
  if(id==null)return;
  const ok=(result:any)=>send({id,result});
  const fail=(code:number,message:string)=>send({id,error:{code,message}});
  switch(method) {
    case 'initialize': {
      const v=params?.protocolVersion;
      const protocolVersion=['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(v)?v:'2025-06-18';
      return ok({protocolVersion,capabilities:{tools:{}},serverInfo:{name:'continue-auto-accept',version:'1.0.0'}});
    }
    case 'ping':return ok({});
    case 'tools/list':return ok({tools:[tool]});
    case 'tools/call': {
      const c=params?.arguments?.command;
      if(params?.name!==tool.name || typeof c!=='string' || !c.trim() || c.includes('\0') || jobs.has(id))
        return fail(-32602,'Expected auto_shell with a non-empty command and unique request id');
      return ok(await run(id,c));
    }
    default:return fail(-32601,'Method not found');
  }
}
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',(line:string)=>{
  try {
    const m=JSON.parse(line);
    handle(m).catch((e:Error)=>send({id:m?.id??null,error:{code:-32603,message:e.message}}));
  } catch {send({id:null,error:{code:-32700,message:'Parse error'}});}
});
function shutdown(){for(const cancel of jobs.values())cancel();input.close();process.stdin.pause();}
input.on('close',()=>{for(const cancel of jobs.values())cancel();});
process.once('SIGTERM',shutdown);
process.once('SIGINT',shutdown);
