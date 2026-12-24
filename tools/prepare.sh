#!/usr/bin/env bash
# Download public build/test dependencies only. Never connect to a signer.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build-tools
ref=3ce1dfa1cc090d833f27d2688ff4b81e4e7676ec
oracle=6a879331667069e13b206aef42d8713fc9011ecf
fetch() {
  local dest="$1" digest="$2" url="$3"
  mkdir -p "$(dirname "$dest")"
  if [[ ! -f "$dest" ]]; then
    local tmp
    tmp=$(mktemp)
    curl --fail --silent --show-error --location "$url" -o "$tmp"
    echo "$digest  $tmp" | shasum -a 256 -c -
    mv "$tmp" "$dest"
  fi
  echo "$digest  $dest" | shasum -a 256 -c -
}
fetch ".build-tools/bonsai-$ref/host/verify.py" 8421fa8a68ae7353267be6f1aae52f17601d63688e294fff8f613d74a0ca62dd "https://raw.githubusercontent.com/valargroup/bonsai/$ref/host/verify.py"
path=zcash_test_vectors/zip_0248_data/pq/oracle.py
fetch ".build-tools/zcash-test-vectors/$path" 9a2c736e93f7b5f4796b047f121b3a96f72d5d2347ef8d8e42bb821b77244084 "https://raw.githubusercontent.com/zcash/zcash-test-vectors/$oracle/$path"
fetch .build-tools/micropython-v1.29.0.tar.gz 8072f6ad42c0e3bbfca88ed09bf8f1106ce207a39129af920f70081b8f2fe286 https://codeload.github.com/micropython/micropython/tar.gz/refs/tags/v1.29.0
if [[ ! -d .build-tools/micropython-1.29.0 ]]; then
  tar xzf .build-tools/micropython-v1.29.0.tar.gz -C .build-tools
fi
if [[ ! -x .build-tools/recovery-env/bin/python ]]; then
  python3 -m venv .build-tools/recovery-env
fi
.build-tools/recovery-env/bin/python -m pip install --only-binary=:all: --require-hashes -r recovery/requirements.txt
export PATH="$(rustup run "${IKEBANA_RUST:-stable}" rustc --print sysroot)/bin:$PATH"
for crate in native/browser native/review-wasm review review/interop review/arm host recovery fixtures/nu8-testnet; do
    cargo fetch --locked --manifest-path "$crate/Cargo.toml"
done
