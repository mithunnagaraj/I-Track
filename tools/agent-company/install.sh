#!/usr/bin/env bash
# Installs the generic agent-company team into ~/.claude/agents so it is available in every
# project. Existing files with the same name are backed up, never silently overwritten.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)/agents"
DEST="${HOME}/.claude/agents"
mkdir -p "$DEST"
for f in "$SRC"/*.md; do
  name="$(basename "$f")"
  if [ -e "$DEST/$name" ] && ! cmp -s "$f" "$DEST/$name"; then
    cp "$DEST/$name" "$DEST/$name.bak.$(date +%Y%m%d%H%M%S)"
    echo "backed up existing $name"
  fi
  cp "$f" "$DEST/$name"
  echo "installed $name"
done
echo "Done. In any project, ask Claude Code: \"Use the founder-ceo agent to hire a team for this repo.\""
