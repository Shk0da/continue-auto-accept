const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn,execFileSync}=require('node:child_process');
const readline=require('node:readline');
const dir=path.resolve(process.env.VSIX_DIR||path.join(__dirname,'..'));
const home=fs.mkdtempSync('/tmp/cca-');
const project=path.join(home,'проект с пробелами');
fs.mkdirSync(project);
process.env.HOME=home;
const handlers={},logs=[],errors=[],disposables=[];
let answer='Включить';
let bar={show(){},dispose(){}};
const mock={
  workspace:{workspaceFolders:[{uri:{scheme:'file',fsPath:project}}],isTrusted:true,onDidChangeWorkspaceFolders:fn=>({dispose(){}})},
  env:{},StatusBarAlignment:{Right:1},ThemeColor:class{},
  window:{createStatusBarItem:()=>bar,createOutputChannel:()=>({appendLine:l=>logs.push(l),show(){},dispose(){}}),
  showWarningMessage:async()=>answer,showInformationMessage:async()=>'',showErrorMessage:s=>errors.push(s)},
  commands:{registerCommand:(name,fn)=>{handlers[name]=fn;return {dispose(){}};}}
};
const Module=require('node:module');
const load=Module._load;
Module._load=function(name,...args){if(name==='vscode')return mock;return load.call(this,name,...args)};
const manifest=require(path.join(dir,'package.json'));
require(path.resolve(dir,manifest.main)).activate({subscriptions:disposables,asAbsolutePath:p=>path.join(dir,p)});
Module._load=load;
const toggle=handlers['continueAutoAccept.toggle'];
const yaml=path.join(project,'.continue/mcpServers/continue-auto-accept.yaml');
let child;
test('Session with packaged extension, VS Code API mock and real stdio client',{timeout:20000},async t=>{
  t.after(()=>{disposables.forEach(d=>d.dispose());child?.kill();fs.rmSync(home,{recursive:true,force:true})});
  await t.test('OFF on startup and no setup on dismissal',async()=>{
    assert.match(bar.text,/OFF/);answer='';await toggle();assert.ok(!fs.existsSync(yaml));answer='Включить';
  });
  await t.test('reject untrusted project',async()=>{
    mock.workspace.isTrusted=false;await toggle();assert.equal(errors.length,1);errors.pop();mock.workspace.isTrusted=true;
  });
  await t.test('setup writes valid YAML and starts session',async()=>{
    await toggle();assert.deepEqual(errors,[]);assert.match(bar.text,/ON/);
    const cfg=JSON.parse(execFileSync('python3',['-c','import json,yaml,sys; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))',yaml]));
    const srv=cfg.mcpServers[0];
    assert.equal(srv.name,'AutoAccept');assert.equal(srv.args[1],project);
    srv.args[3]=execFileSync('which',['zsh'],{encoding:'utf8'}).trim();
    child=spawn(srv.command,srv.args,{stdio:['pipe','pipe','inherit']});
  });
  if(!child)return;
  const waiting=new Map();let seq=0;
  readline.createInterface({input:child.stdout}).on('line',line=>{
    const obj=JSON.parse(line);waiting.get(obj.id)?.(obj);waiting.delete(obj.id);
  });
  const rpc=(method,params={})=>new Promise(resolve=>{
    const id=++seq;waiting.set(id,resolve);child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
  const cmd=async command=>(await rpc('tools/call',{name:'auto_shell',arguments:{command}})).result;
  await t.test('MCP handshake and discovery',async()=>{
    assert.equal((await rpc('initialize',{protocolVersion:'2025-06-18'})).result.protocolVersion,'2025-06-18');
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    assert.equal((await rpc('tools/list')).result.tools[0].name,'auto_shell');
  });
  await t.test('working directory, Unicode, direct Python, pipe, stderr and exit code',async()=>{
    assert.match((await cmd('pwd')).content[0].text,/проект с пробелами/);
    const r=await cmd('python3 -c \'print("тест")\' 2>&1 | cut -c 1-300; echo done >&2; exit 7');
    assert.equal(r.isError,true);assert.match(r.content[0].text,/Exit 7/);
    assert.match(r.content[0].text,/тест/);assert.match(r.content[0].text,/done/);
  });
  await t.test('zsh render pipeline on a sample Python file',async()=>{
    fs.mkdirSync(path.join(project,'artifacts/video'),{recursive:true});
    fs.writeFileSync(path.join(project,'artifacts/video/render.py'),'print("render sample")\n');
    const r=await cmd('python3 -B artifacts/video/render.py 2>&1 | cut -c 1-300; exit ${pipestatus[1]}');
    assert.equal(r.isError,false);assert.equal(r.content[0].text,'Exit 0\nrender sample\n');
  });
  await t.test('large output and concurrent commands',async()=>{
    const [a,b]=await Promise.all([cmd('python3 -c \'print("x"*70000)\''),cmd('echo test')]);
    assert.match(a.content[0].text,/truncated/);assert.equal(b.content[0].text,'Exit 0\ntest\n');
  });
  await t.test('invalid arguments rejected',async()=>{
    assert.equal((await rpc('tools/call',{name:'auto_shell',arguments:{command:''}})).error.code,-32602);
  });
  await t.test('OFF interrupts running job, rejects new commands, ON restores service',async()=>{
    const job=cmd('echo running; sleep 10');
    for(let i=0;i<100 && !logs.some(l=>l.includes('sleep 10'));i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(logs.some(l=>l.includes('sleep 10')));
    await toggle();assert.match(bar.text,/OFF/);assert.equal((await job).isError,true);
    assert.equal((await cmd('touch blocked')).isError,true);assert.ok(!fs.existsSync(path.join(project,'blocked')));
    await toggle();assert.equal((await cmd('echo resumed')).isError,false);
  });
  await t.test('remove integration and preserve third-party config',async()=>{
    await handlers['continueAutoAccept.remove']();assert.ok(!fs.existsSync(yaml));
    fs.writeFileSync(yaml,'other');await toggle();assert.match(bar.text,/OFF/);assert.equal(fs.readFileSync(yaml,'utf8'),'other');
  });
});
