// Runs only in the isolated GitHub Actions demo window.
const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const action = (name, ...args) => vscode.commands.executeCommand(name, ...args);
const photo = async name => {
  await wait(1200);
  execFileSync('import',['-window','root','-trim','+repage',path.join(process.env.PHOTO,name+'.png')]);
};
exports.activate = () => {};
exports.run = async function(){
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  if (!process.env.GITHUB_ACTIONS || root!==path.join(process.env.RUNNER_TEMP,'demo')) throw Error('Requires ephemeral demo project');
  const ext = vscode.extensions.getExtension('local-tools.continue-auto-accept');
  await ext.activate();
  const file = path.join(root,'example.py');
  fs.writeFileSync(file,'from pathlib import Path\n\nprint(Path.cwd().name)\n');
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
  await wait(2500);
  await action('notifications.clearAll');
  await photo('off');
  const pending = action('continueAutoAccept.toggle');
  await photo('confirm');
  execFileSync('xdotool',['key','Return']);
  await Promise.race([pending,wait(5000)]);
  if (!fs.existsSync(path.join(root,'.continue/mcpServers/continue-auto-accept.yaml'))) throw Error('Not enabled');
  await action('notifications.clearAll');
  await action('continueAutoAccept.log');
  await photo('on');
  await action('continueAutoAccept.toggle');
};
