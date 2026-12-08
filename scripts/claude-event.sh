#!/bin/sh
# 手动给桌宠发一个 Claude hook 事件，用来测试联动（桌宠需在运行）。
# 用法: scripts/claude-event.sh <事件名> [会话 id]
#   UserPromptSubmit | PermissionRequest | Stop | StopFailure | SessionEnd ...
set -eu
event=${1:?用法: $0 <事件名> [会话 id]}
session=${2:-demo}
dir="$HOME/Library/Application Support/local.yierbubu.desktop"
[ -f "$dir/claude-bridge.json" ] || dir="${APPDATA:-}/local.yierbubu.desktop"
config="$dir/claude-bridge.json"
read_field() { python3 -c "import json,sys;print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$config" "$1"; }
token=$(read_field token)
port=$(read_field port)
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 -X POST "http://127.0.0.1:$port/yierbubu/claude" \
  -H "X-Yierbubu-Token: $token" \
  -d "{\"hook_event_name\":\"$event\",\"session_id\":\"$session\",\"cwd\":\"/tmp/demo\"}") || true
echo "$event ($session) -> HTTP $code"
