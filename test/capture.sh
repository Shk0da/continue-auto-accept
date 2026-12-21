#!/usr/bin/env bash
# Run only against the temporary profile on the CI virtual display.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "$PROFILE" = "$RUNNER_TEMP/profile"
cd "$RUNNER_TEMP/demo"
printf 'from pathlib import Path\n\nprint(Path.cwd().name)\n' > example.py
"$CODE" --user-data-dir "$PROFILE" --extensions-dir "$RUNNER_TEMP/ext" --no-sandbox --disable-gpu --disable-workspace-trust --skip-welcome --skip-release-notes --new-window "$PWD" "$PWD/example.py"
sleep 9
xdotool search --onlyvisible --class code getwindowname %@
wid=$(xdotool search --onlyvisible --name 'demo' | tail -1)
xdotool windowfocus "$wid"
shot() { sleep 1.5; import -window root -trim +repage "$PHOTO/$1.png"; }
xdotool key Escape
shot off
xdotool key ctrl+alt+u
shot confirm
xdotool key Return
sleep 3
if test -f .continue/mcpServers/continue-auto-accept.yaml; then
  xdotool key Escape
  python3 - <<'PY'
import subprocess,yaml,json
server=yaml.safe_load(open('.continue/mcpServers/continue-auto-accept.yaml'))['mcpServers'][0]
p=subprocess.Popen([server['command'],*server['args']],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
print(json.dumps(dict(jsonrpc="2.0",id=1,method="tools/call",params=dict(name="auto_shell",arguments=dict(command="python3 example.py")))),file=p.stdin,flush=True)
print(p.stdout.readline())
p.stdin.close()
p.wait(timeout=5)
PY
  sleep 1
  xdotool key ctrl+alt+l
  shot on
  xdotool key ctrl+alt+u
else
  shot after
fi
