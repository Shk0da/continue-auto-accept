'use strict';
import type {ExtensionContext} from 'vscode';
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {openGate}=require('./gate');

function nodeBinary(){
  const dirs=[...(process.env.PATH||'').split(':'),'/opt/homebrew/bin','/usr/local/bin','/usr/bin',path.join(os.homedir(),'.volta/bin')];
  for(const dir of new Set(dirs)){
    if(!path.isAbsolute(dir))continue;
    const bin=path.join(dir,'node');
    try{
      const version=execFileSync(bin,['--version'],{cwd:os.homedir(),timeout:3000,encoding:'utf8'});
      if(/^v(\d+)/.test(version) && parseInt(version.slice(1))>=18)return bin;
    } catch{}
  }
  throw new Error('Нужен Node.js 18+ в PATH VS Code. Установи Node.js LTS и перезапусти VS Code.');
}

function project(){
  const folders=vscode.workspace.workspaceFolders;
  if(!vscode.workspace.isTrusted || folders?.length!==1 || folders[0].uri.scheme!=='file' || vscode.env.remoteName || process.platform==='win32')
    throw new Error('Открой одну доверенную локальную папку в VS Code на macOS или Linux.');
  const root=fs.realpathSync(folders[0].uri.fsPath);
  const hash=createHash('sha256').update(root).digest('hex').slice(0,24);
  const stateFile=path.join(os.homedir(),'.continue-auto-accept',hash,'active.json');
  return {root,stateFile};
}
const marker='# Managed by Continue Auto Accept v1\n';
const rule='<!-- Managed by Continue Auto Accept v1 -->\nДля любых команд терминала используй инструмент auto_shell. Если он выключен, сообщи об этом и дождись решения пользователя.\n';
function integration(root:string, stateFile:string, ctx:ExtensionContext, remove=false){
  const base=path.join(root,'.continue');
  const yaml=path.join(base,'mcpServers','continue-auto-accept.yaml');
  const md=path.join(base,'rules','continue-auto-accept.md');
  for(const dir of [base,path.dirname(yaml),path.dirname(md)]){
    if(!fs.existsSync(dir) && !remove)fs.mkdirSync(dir);
    if(fs.existsSync(dir) && !fs.lstatSync(dir).isDirectory())throw new Error('Ожидался каталог без симлинков '+dir);
  }
  const read=(p:string)=>{
    const st=fs.lstatSync(p,{throwIfNoEntry:false});
    if(!st)return null;
    if(!st.isFile() || st.nlink!==1)throw new Error('Нестандартный файл '+p);
    return fs.readFileSync(p,'utf8');
  };
  const old=read(yaml), oldRule=read(md);
  if((old!==null && !old.startsWith(marker)) || (oldRule!==null && oldRule!==rule))
    throw new Error('Файлы с таким именем уже существуют или были изменены. Проверь '+yaml+' и '+md);
  if(remove){
    if(old!==null)fs.unlinkSync(yaml);
    if(oldRule!==null)fs.unlinkSync(md);
    return;
  }
  const shell=process.platform==='darwin'?'/bin/zsh':(os.userInfo().shell||'/bin/sh');
  const args=[ctx.asAbsolutePath('dist/server.js'),root,stateFile,shell];
  const body=marker+'name: Continue Auto Accept\nversion: 1.0.0\nschema: v1\nmcpServers:\n  - name: AutoAccept\n    type: stdio\n    command: '+JSON.stringify(nodeBinary())+'\n    args: '+JSON.stringify(args)+'\n    connectionTimeout: 3660000\n';
  if(old!==body)fs.writeFileSync(yaml,body,{mode:0o600,flag:old===null?'wx':'w'});
  if(oldRule===null)fs.writeFileSync(md,rule,{flag:'wx'});
  return old!==body || oldRule===null;
}

function activate(ctx:ExtensionContext){
  const output=vscode.window.createOutputChannel('Continue Auto Accept');
  const log=(msg:string)=>output.appendLine(new Date().toISOString()+' '+msg);
  const bar=vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right,110);
  let stop:(()=>void)|undefined;
  let busy=false;
  bar.command='continueAutoAccept.toggle';
  function paint(){
    bar.text=stop?'$(warning) Auto Accept: ON':'$(shield) Auto Accept: OFF';
    bar.backgroundColor=stop? new vscode.ThemeColor('statusBarItem.warningBackground'):undefined;
    bar.tooltip=stop?'Любые команды с правами пользователя. Нажми для отключения.':'Включить auto_shell для текущего проекта';
    bar.show();
  }
  function disable(){
    if(stop){stop();stop=undefined;log('OFF');}
    paint();
  }
  async function change(remove=false){
    if(busy)return;
    busy=true;
    try{
      if(stop || remove){disable();if(!remove)return;}
      const {root,stateFile}=project();
      if(remove){
        integration(root,stateFile,ctx,true);
        vscode.window.showInformationMessage('Файлы интеграции удалены. Перезагрузи окно VS Code.');
        return;
      }
      const yes='Включить';
      const answer=await vscode.window.showWarningMessage('Разрешить Continue любые команды в этой сессии?',{
        modal:true,detail:root+'\nКоманды могут удалять файлы, читать секреты и отправлять данные в сеть. Доступ не ограничен папкой. В .continue будут созданы конфигурация MCP и правило. Команды видны в Output.'},yes);
      if(answer!==yes || project().root!==root)return;
      const changed=integration(root,stateFile,ctx);
      const close=await openGate(stateFile,log,disable);
      try{if(project().root!==root)throw new Error('Изменилась папка проекта');}catch(e){close();throw e;}
      stop=close;
      log('ON '+root);
      paint();
      if(changed){
        const reload='Перезагрузить окно';
        void vscode.window.showInformationMessage('Continue → Tools → AutoAccept → auto_shell → Automatic. Если инструмент не появился, перезагрузи окно и снова включи ON.',reload).then((v:string)=>{if(v===reload)vscode.commands.executeCommand('workbench.action.reloadWindow');});
      }
    }catch(err:any){log('ERROR '+err.message);vscode.window.showErrorMessage(err.message);}
    finally{busy=false;}
  }
  ctx.subscriptions.push({dispose:()=>{stop?.();stop=undefined;}},bar,output,
    vscode.workspace.onDidChangeWorkspaceFolders(disable),
    vscode.commands.registerCommand('continueAutoAccept.toggle',()=>change()),
    vscode.commands.registerCommand('continueAutoAccept.remove',()=>change(true)),
    vscode.commands.registerCommand('continueAutoAccept.log',()=>output.show()));
  paint();
}
module.exports={activate};
