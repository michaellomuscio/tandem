#!/bin/sh
# Makes a zip of Tandem to hand to someone else: the code, recipes, examples and guides,
# and the file that installs it into the Claude desktop app.
# Nothing personal goes in: no sign-ins, no routines of yours, no records (those all live
# in ~/.tandem, which is not part of this folder).
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
version="$(node -p "require('$here/package.json').version")"
out="$here/dist/tandem-$version"
rm -rf "$out" "$out.zip"
mkdir -p "$out"
cd "$here"
node tools/build-app.mjs >/dev/null
mkdir -p "$out/tools"
cp -R bin src extension recipes examples test docs package.json package-lock.json README.md OPENAI.md MANUAL.md SETUP.md LICENSE install.sh "$out/"
cp tools/connect-openai.mjs tools/postinstall.js tools/build-app.mjs tools/package.sh "$out/tools/"
cp "dist/Tandem-$version.mcpb" "$out/"
find "$out" -name '.DS_Store' -delete
(cd "$here/dist" && zip -qr "tandem-$version.zip" "tandem-$version")
rm -rf "$out"
echo "$here/dist/tandem-$version.zip"
