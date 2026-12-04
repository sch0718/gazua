#!/bin/bash
# 분야 흐름 단타(연습 전용)를 평일 장중 5분마다 판정하는 에이전트를 설치해요. 실주문은 없어요.
# 선택 설정은 ~/.config/gazua/sector.env(SECTOR_* 값)에 둬요. 없어도 돼요.
set -euo pipefail
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$SCRIPT_DIR/../../.." && pwd)
NODE=$(command -v node) || { echo 'Node 22.13 이상이 필요해요' >&2; exit 1; }
CONFIG_HOME=${XDG_CONFIG_HOME:-$HOME/.config}
LABEL=com.gazua.sector
LOG="$HOME/Library/Logs/gazua/sector.log"
DEST="$HOME/Library/LaunchAgents"
[[ -f "$REPO/cli/dist/gazua.mjs" ]] || { echo 'CLI를 먼저 빌드해 주세요: corepack pnpm --filter gazua-cli build' >&2; exit 1; }
mkdir -p "$DEST" "$(dirname "$LOG")"
cat > "$DEST/$LABEL.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>--env-file-if-exists=$CONFIG_HOME/gazua/sector.env</string>
    <string>$REPO/cli/dist/gazua.mjs</string>
    <string>sector</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>XDG_CONFIG_HOME</key><string>$CONFIG_HOME</string><key>TZ</key><string>Asia/Seoul</string></dict>
  <key>StartInterval</key><integer>300</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
PLIST
plutil -lint "$DEST/$LABEL.plist"
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID" "$DEST/$LABEL.plist"
echo "5분 간격으로 평일 장중에 판정해요. 로그: $LOG"
