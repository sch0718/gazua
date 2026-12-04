#!/bin/bash
# 에이전트만 제거하고 원장·신호 기록은 남겨요.
set -euo pipefail
LABEL=com.gazua.sector
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo '분야 단타 에이전트를 제거했어요. 원장·신호 기록은 남겨 두었어요'
