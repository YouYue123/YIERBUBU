#!/bin/sh
# 手动给桌宠发一个 Claude hook 事件，用来测试联动（桌宠需在运行）。
# 用法: scripts/claude-event.sh <事件名> [会话 id] [工具名] [附加 JSON 字段]
#   scripts/claude-event.sh UserPromptSubmit
#   scripts/claude-event.sh PreToolUse demo Bash '"tool_input":{"command":"cargo test"}'
#   scripts/claude-event.sh PermissionRequest demo Bash
#   scripts/claude-event.sh Notification demo '' '"notification_type":"permission_prompt"'
#   scripts/claude-event.sh Stop
set -eu
event=${1:?用法: $0 <事件名> [会话 id] [工具名] [附加 JSON 字段]}
session=${2:-demo}
tool=${3:-}
extra=${4:-}
dir="$HOME/Library/Application Support/local.yierbubu.desktop"
[ -f "$dir/claude-bridge.json" ] || dir="${APPDATA:-}/local.yierbubu.desktop"
config="$dir/claude-bridge.json"
read_field() { python3 -c "import json,sys;print(json.load(open(sys.argv[1]))[sys.argv[2]])" "$config" "$1"; }
token=$(read_field token)
port=$(read_field port)
body="{\"hook_event_name\":\"$event\",\"session_id\":\"$session\",\"cwd\":\"/tmp/$session\""
[ -z "$tool" ] || body="$body,\"tool_name\":\"$tool\""
[ -z "$extra" ] || body="$body,$extra"
code=$(printf '%s}' "$body" | curl -s -o /dev/null -w '%{http_code}' --max-time 2 --noproxy '*' -H 'Expect:' \
  -H "X-Yierbubu-Token: $token" --data-binary @- "http://127.0.0.1:$port/yierbubu/claude") || true
echo "$event ($session) -> HTTP $code"
