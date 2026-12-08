#!/bin/sh
# A stand-in for Claude Code in the tests: it never calls a model.
if [ "$1" = "mcp" ]; then exit 0; fi
case " $* " in
  *" --input-format stream-json "*) exec node "$(dirname "$0")/fake-claude-chat.mjs" "$@";;
  *" stream-json "*) exec node "$(dirname "$0")/fake-claude-run.mjs" "$@";;
esac
echo "FAKE-CLAUDE saw: $*" | cut -c1-400
echo "fake report: nothing new today"
