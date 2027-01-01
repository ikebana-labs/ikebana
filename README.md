# Ikebana

Ikebana Lab and Ikebana Signer bring the public Zcash Bonsai signature test to a browser and a physical Wedgie (RP2040).

[Try the demo](https://ikebana-lab.vercel.app/) · [Roadmap](https://ikebana-lab.vercel.app/roadmap.html) · [Hardware measurements](benchmark/RESULTS.md)

**Experimental, Testnet only. Never fund a demo address or enter a real seed.**
The browser can simulate a payment review and build an unsigned request. The website installer does not include payment signing. Mainnet and production recovery are unavailable.

## Confirmed Zcash Testnet transactions

The RP2040 emulator signed these transactions with Bonsai. Signing a live Testnet payment on a physical Wedgie is still pending.

- **1 January 2027 · [Lost-device recovery](https://testnet.zecblock.com/tx/5b2ef61778b293121924443d1dd8e87c8030883a95381501cad4e1e02ffc43fc)** · Block 4,811,069. With the original simulated chip unavailable, two backup cards and the surviving usage ledger enabled a sweep to a fresh emulated Wedgie. The replacement received 0.1249 TAZ after a 0.0001 TAZ fee. Two services verified the old address was empty. All three replacement card pairs restored the new address after restart. Both devices ran on one Mac. [Recovery procedure](recovery/README.md#lost-wedgie-recovery-on-testnet)
- **1 January 2027 · [Two-input key rotation](https://testnet.zecblock.com/tx/976b50c887694f7b9b8ea9edf7126e83d91eca79882c6ffbc06267aae85bd02b)** · Block 4,810,307. Two deposits totaling 0.1248 TAZ moved to a new key in one transaction. The new address received 0.1246 TAZ after the 0.0002 TAZ network fee. Two services verified the old address was empty. After a restart, all three backup card pairs restored the new address on the same Mac. [Rotation procedure](recovery/README.md#funded-rotation-on-testnet)
- **31 December 2026 · [First Bonsai payment](https://testnet.zecblock.com/tx/9f0c01143304226ebd5675f312861e7a88b453bff4ae42e3f729e9bea8d243bc)** · Block 4,805,439. The recipient received 12,345 zatoshis and the sender received 12,477,655 in change. [Payment procedure](recovery/README.md#two-wallet-testnet-transfer)

## Run locally

Use Node 24 and Python 3. From this directory run

```sh
node --test tests/web*.test.mjs
python3 -m http.server 8139 --bind 127.0.0.1 --directory apps/web
```

Open [localhost](http://127.0.0.1:8139/) and select Browser demo. No USB device is needed.

## Manual website deployment

Run `make deploy-web` from the repository root to check the generated files, run the web tests and publish only `apps/web` to its linked Vercel production project. This requires an authenticated Vercel CLI and a project already linked in `apps/web`. Use `make check-deploy` for checks without publishing.

Direct HTML, CSS and JavaScript edits need no build. For changes to the shared theme, 3D model or signer UI, run `make build` first with the [build prerequisites](CONTRIBUTING.md). This regenerates the assets and packages the pinned signer locally. Changes to native modules or WebAssembly require their [separate builds](CONTRIBUTING.md). Review any new signer version before changing the release pin.

Publishing the website makes the packaged signer available. To update an unfunded spare, select **Connect Wedgie** on the website, review the update and approve it on the device.

## Source map

- [apps/web](apps/web/) contains the static site and pinned installer. Serve only this directory.
- [apps/signer](apps/signer/) builds the device app from the MicroPython modules and [native code](native/). [Shared theme](apps/shared/theme.json) drives the device, site and [model](model/).
- [review](review/) checks a restricted unsigned payment format. [host](host/) provides separate Testnet tools.
- [benchmark](benchmark/) contains physical results for the dedicated benchmark build. Browser timing is simulated.
- [recovery](recovery/) contains offline recovery tests and a Testnet emulator. It cannot restore a physical device demo key.

See [build instructions](CONTRIBUTING.md), [Lab](docs/lab.md), [security](SECURITY.md) and [dependencies](docs/dependencies.md). Original code is [MIT licensed](LICENSE). Third-party notices and licenses apply to their respective components.
