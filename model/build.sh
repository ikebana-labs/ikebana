#!/bin/sh
set -eu
cd "$(dirname "$0")"
./node_modules/.bin/esbuild device.js --bundle --format=esm --minify --loader:.bin=binary --outfile=../web/model.mjs
