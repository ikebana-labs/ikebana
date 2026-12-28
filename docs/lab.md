# Ikebana Lab and Ikebana Signer

[Production](https://ikebana-lab.vercel.app/) · 24 December 2026 · signer `263c08f9071d`

The Ikebana identity covers the lab website, model and device. Bonsai is the Zcash signature scheme. The launcher retains the module name `bonsai` for installer compatibility. Slot ownership and the Testnet record format are unchanged. EVM integration is planned.

## Changing colors

Edit [theme.json](../apps/shared/theme.json), then run `sh tools/theme.sh` from the repository root. The script regenerates the site assets, 3D model and local signer build, then checks the display colors. It uses the project's existing sharp, esbuild and mpy-cross tools. It does not install or publish anything.

- **brand.pine** controls the logo, green stripes, A key, primary actions, active stages, live timers, checkmarks and progress bars. Use six-digit hex values including the leading #. The signer converts colors to RGB565 at build time.
- **brand.poppy** and **brand.stripe** control the orange and middle stripes. **brand.ink**, **brand.cream** and **brand.trace** provide the dark text and startup colors.
- **lcd** sets screen neutrals and warnings. **web**, **model** and **fallback** cover the page, 3D materials and CSS device. Firmware-owned screens retain their stock palette.

Keep changes in the template. The generated CSS, SVGs, LCD palette, model bundle and signer modules are overwritten on rebuild. The browser installer remains pinned to its reviewed version until packaged separately. Check the signer version and upgrade allowlist before deploying.

## Recovery practice in the local build

Choose **Tools → Recovery practice** in the browser, or move the joystick
left on the home screen of signer build `7b184494f8b6`. Both use the
same 66 fixed prompts. The browser accepts keyboard input. The device
uses the stick and its click, A to confirm, X to delete and Y twice to
exit early. Never enter backup words. Neither interface recovers a wallet.
After building, run `.build-tools/recovery-env/bin/python tests/signer-practice.py`
and `IKEBANA_SMOOTH=1 node apps/signer/emulate.mjs`.

## Lab tools

- [Signer](https://ikebana-lab.vercel.app/#signer) runs the public fixture with throttled WebAssembly and offers an isolated Trust M simulation. The “What is Wedgie?” dialog links to [wedgie.dev](https://wedgie.dev/) and explains two reasons to build one: inspecting the parts during assembly, and how little it takes — buy the parts, 3D-print the open-source case, and follow the published instructions. [Ledger documented tampering in its reseller channel](https://support.ledger.com/article/Update-on-the-Hardware-Implant-Incident-Investigation), and [Tibane Labs examined a hidden cellular modem](https://www.tibane.net/research/ledger-nano-x-implant). Opening it does not initiate a USB request.
- [Builder](https://ikebana-lab.vercel.app/#builder) decodes Testnet recipients, constructs one unsigned v7 request with a synthetic input, and checks canonical PCZT bytes. A match establishes consistency with the entered data. It cannot establish spendability. No chain lookup, transaction signing or broadcast.
- [Developers](https://ikebana-lab.vercel.app/#developers) links both reference vectors to the builder and documents PCZT fields, architecture, limitations and planned work.

## Build and verify

Complete the [native build](../CONTRIBUTING.md) first, including copying the checked modules into `apps/signer/`. Use the same working directory for the following commands.

```sh
npm ci --prefix model
npm install --prefix .build-tools --no-save sharp@0.32.6
export NODE_PATH="$PWD/.build-tools/node_modules"
python3 tools/assets.py
bash native/review-wasm/build.sh
sh tools/theme.sh
(cd dist/ikebana-signer-smooth && shasum -a 256 -c SHA256SUMS.txt)
python3 tools/web_package.py
node --test tests/web*.test.mjs
```

The installer checks the approved package hashes and version. Review any changes before publishing. No installation or USB connection is needed to build.
