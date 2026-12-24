# Dependency and provenance record

[DEPENDENCIES.csv](DEPENDENCIES.csv) lists crates.io, npm and PyPI packages
by component, locked version, source archive integrity and declared license.
It includes optional and platform-specific lockfile entries. Run
`python3 tools/m1-deps.py` after fetching all lockfiles and building native.
See [CONTRIBUTING.md](CONTRIBUTING.md) for the compiler and build environment.

## Source and notices

* The device build verifies the original crates.io archives in [native/build.sh](native/build.sh).
  zpq-blake2-160 0.4.0 uses stack-buffer.patch and ui-progress.patch with
  the local ui-poll crate. blake2 0.10.6 uses blake2-inlining.patch.
  Browser crates are unpatched. See [distributed notices](web/NOTICES.txt)
  and [Apache 2.0](APACHE-2.0.txt).
* The public fixture and verifier follow [valargroup/bonsai](https://github.com/valargroup/bonsai/tree/3ce1dfa1cc090d833f27d2688ff4b81e4e7676ec)
  (Apache 2.0). ZIP 248 vectors use the [Zcash oracle](https://github.com/zcash/zcash-test-vectors/tree/6a879331667069e13b206aef42d8713fc9011ecf/zcash_test_vectors/zip_0248_data/pq)
  (MIT or Apache 2.0). Neither upstream Python program is bundled.
  The read-only protocol subset in host/lookup.proto identifies the
  lightwallet-protocol revision and corresponding schema files.
* MicroPython 1.29.0 (MIT), pyelftools 0.33 (public domain) and ar 1.0.1 (Apache 2.0)
  are build tools. [Preparation](tools/m1-prepare.sh) checks the interpreter
  source and verifier hashes. Optional emulation uses rp2040js 1.4.0 (MIT)
  and [Wedgie dev](https://github.com/clawdbotatg/wedgie-dev/tree/423468f799969bee0f51f51830d42a4dccc3cb17)
  under [MIT](WEDGIE-DEPENDENCY-LICENSE.txt). These tools are external.
* The dictionary retains [SatoshiLabs' license](recovery/drill/WORDLIST-LICENSE).
  See [model credits](model/README.md), [case license](model/CASE-LICENSE.txt),
  [renderer notices](web/MODEL-LICENSE.txt) and web/fonts for the Wedgie
  bitmap font and the DM Sans and Pixelify Sans licenses.

## Scope by date

The original public-vector port, display and demo-key work existed before
the M1 implementation pass. [Original snapshot](evidence/m1-original.json)
records source and build digests for 14e27889dc5e. The [later baseline](evidence/m1-baseline.sha256)
records c157b6d5e22f before this pass. The web demo, Testnet builder,
chain checks, offline recovery prototype and dummy drill also predate
this pass. No funded start date or retroactive billing is assumed.

This pass adds the instrumented benchmark and results, PCZT profile and
interop checks, ARM probe, reproducibility changes, distribution records,
and partial drill timing. [Current hashes](SHA256SUMS.txt) cover the
application. MANIFEST.sha256 in the source archive covers all included
files except itself. Third-party licenses continue to apply.
