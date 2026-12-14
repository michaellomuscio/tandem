#!/bin/sh
# Sets up the tandem command and registers its tools with Claude Code by default.
# Use --openai for ChatGPT desktop and Codex, or --both for both setups.
# (For the Claude desktop app instead, double-click the Tandem .mcpb file: no script needed.)
set -e
here="$(cd "$(dirname "$0")" && pwd)"
say() { printf '%s\n' "$*"; }
fail() { say ""; say "Stopped: $*"; exit 1; }

usage="Usage: ./install.sh [--openai | --both]"
[ "$#" -le 1 ] || fail "$usage"
case "$1" in
  ""|--openai|--both) ;;
  -h|--help) say "$usage"; say "By default, only Claude Code is configured."; exit 0 ;;
  *) fail "$usage" ;;
esac

[ "$(uname -s)" = "Darwin" ] || fail "Tandem runs on macOS only for now."
[ -x "${TANDEM_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" ] || fail "Google Chrome is not installed. Get it from https://www.google.com/chrome/ and run this again."
command -v node >/dev/null 2>&1 || fail "Node.js is not installed. Get the LTS version from https://nodejs.org/ and run this again."
major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$major" -ge 22 ] || fail "Node.js $major is too old. Tandem needs version 22 or newer (https://nodejs.org/)."

say "Installing what Tandem needs…"
(cd "$here" && npm install --omit=dev --no-audit --no-fund >/dev/null) || fail "npm install failed. Check your internet connection and run this again."

mkdir -p "$HOME/.local/bin"
chmod +x "$here/bin/tandem.js"
cli=tandem
dest="$HOME/.local/bin/tandem"
if [ "$1" = "--openai" ] && { [ -e "$dest" ] || [ -L "$dest" ]; } && ! [ "$here/bin/tandem.js" -ef "$dest" ]; then
  say "Kept the existing tandem command. In this folder, use ./bin/tandem.js in its place."
  cli=./bin/tandem.js
else
  ln -sf "$here/bin/tandem.js" "$dest"
  say "Installed the tandem command at ~/.local/bin/tandem"
fi
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) say ""; say "One more step: your shell does not look in ~/.local/bin yet. Run this once, then open a new Terminal window:"; say "  echo 'export PATH=\"\$HOME/.local/bin:\$PATH\"' >> ~/.zshrc" ;;
esac

if [ "$1" != "--openai" ] && [ -z "$TANDEM_SKIP_CLAUDE" ]; then
  if ! command -v claude >/dev/null 2>&1; then
    say ""
    say "Claude Code was not found, so Tandem was not added to it. Scheduled routines need Claude Code."
    say "  https://claude.com/claude-code   (install it, sign in, then run this script again)"
  elif claude mcp get tandem >/dev/null 2>&1; then
    say "Claude Code already knows about Tandem."
  else
    claude mcp add --scope user tandem -- node "$here/src/mcp.js" >/dev/null && say "Added Tandem to Claude Code's tools."
  fi
fi

if [ "$1" = "--openai" ] || [ "$1" = "--both" ]; then
  say ""
  node "$here/tools/connect-openai.mjs"
  say "  $cli --openai phone       connect ChatGPT on your iPhone and check this Mac"
  say "  $cli --openai practice    try a job in the separate ChatGPT / Codex browser"
  if [ "$1" = "--openai" ]; then exit 0; fi
fi

say ""
say "Done. Next:"
say "  tandem show                 open the Tandem browser, with its panel at the side"
say "  tandem practice             try a job on a practice site, where nothing is real"
say "  open \"$here/SETUP.md\"       the short guide"
mcpb="$(ls "$here"/Tandem-*.mcpb "$here"/dist/Tandem-*.mcpb 2>/dev/null | tail -1)"
if [ -n "$mcpb" ]; then
  say ""
  say "To use Tandem in the Claude desktop app as well, double-click:"
  say "  $mcpb"
fi
