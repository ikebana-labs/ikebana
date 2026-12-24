#!/bin/sh
# Regenerate local artwork, demo and signer. No USB, installation or publication.
set -eu
cd "$(dirname "$0")/.."
node lab/mark.cjs
sh model/build.sh
IKEBANA_SMOOTH=1 python3 lab/signer/build.py
python3 tests/signer-theme.py
node --test tests/web-lcd.test.mjs tests/web-theme.test.mjs
