/* Run against a local upstream Wedgie checkout with npm emulator dependencies installed.
   The generated image is in the emulator only. No USB access or real device. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const root = resolve(process.argv[2] ?? "");
const { host } = await import(pathToFileURL(resolve(root, "tools/rp2040/chip.mjs")));
const { firmware, image } = await import(pathToFileURL(resolve(root, "tools/rp2040/image.mjs")));
const F = firmware();
const appRoot = new URL(process.env.IKEBANA_SMOOTH==="1" ? "../dist/ikebana-signer-smooth/" : process.env.IKEBANA_SIGNER ? "../dist/ikebana-signer/" : "../apps/signer/", import.meta.url);
const app = JSON.parse(readFileSync(new URL("wedgie.json", appRoot))).apps[0];
const appFiles = Object.fromEntries(app.files.map(n => [n, readFileSync(new URL(n, appRoot))]));
const test = process.argv[3] ?? "boot";
const packaged = test === "release";
const once = test === "one-time";
const blocked = ["slot-nonzero","slot-changed","slot-hash-error"].includes(test);
const demoMode = blocked || ["demo", "demo-cancel", "one-time"].includes(test);
const prompt = blocked && test !== "slot-changed" ? "BONSAI_SCREEN DEMO KEY UNAVAILABLE" : once ? "BONSAI_SCREEN ONE TIME" : "BONSAI_SCREEN CREATE DEMO KEY";
if (test === "native") {
    // Raw REPL must be free; same RP2040 UF2 and module, without the app launcher.
    const script = Buffer.from(`import time
time.sleep_ms(1500)
print('NATIVE START')
import bonsai_native, bonsai, gc
gc.collect()
print('FREE',gc.mem_free())
o=bytearray(7812)
a=tuple(bytearray(n) for n in (10240,5120,3072,3072,1280,1280,1280,1280,1024,1024,1024))
ok,ms=bonsai.exercise(bonsai_native,time.ticks_ms,time.ticks_diff,o,a)
print('RESULT',ok,ms)
`);
    const e = host({fs: image(F, null, {...appFiles, "main.py": script}, ["boot.py"])});
    e.until(s => /RESULT|Traceback/.test(s), 180000, 50);
    console.log(e.out);
    assert.match(e.out, /RESULT True/);
} else {
    // Full stock firmware and app entry. Tap GPIO A, not a USB button command.
    // Frame-address reporting is emulator-only; installed app bytes are unmodified.
    let proof = "import uctypes\n" + readFileSync(new URL("bonsai_view.py", appRoot), "utf8").replaceAll(
       "        d.show()", "        d.show()\n        print('BONSAI_FRAME', uctypes.addressof(d.buffer))");
    proof = proof.replace("self.bar.to(fraction)",
        "self.bar.to(fraction)\n            print('BONSAI_PROGRESS', self.bar.p)");
    if (test === "ui-error") proof = proof.replace("self.stage = stage",
        "raise MemoryError('injected view error')");
    const scratch = mkdtempSync(resolve(tmpdir(), "bonsai-view-proof-"));
    writeFileSync(resolve(scratch, "bonsai_view.py"), proof);
    const cross = process.env.MPY_CROSS ?? resolve(new URL("../.build-tools/micropython-1.29.0/mpy-cross/build/mpy-cross", import.meta.url).pathname);
    execFileSync(cross, ["-o", resolve(scratch, "bonsai_view.mpy"), resolve(scratch, "bonsai_view.py")]);
    const extra = {};
    if (demoMode) {
        // Fake chip ONLY in the emulator; public seed 00..1f matches official ZIP 333.
        // Physical tests must use the unmodified shipped key module and real Trust M.
        const fake = `from bonsai_chip_state import m
_RealSession = Session
class Session(_RealSession):
 def __init__(self): self.checks=0
 def command(self,cmd,param,data):
  if cmd==0x30:
   import hashlib
   assert param==0xe2 and data==bytes.fromhex("110006f1d800000064")
   self.checks+=1
   print('EMULATED ZERO CHECK',self.checks)
   if ${test==="slot-hash-error"?"True":"False"}: raise OSError("sensitive frame")
   bad=self.checks>=${test==="slot-nonzero"?1:test==="slot-changed"?2:99}
   return bytes([1,0,32])+hashlib.sha256(bytes(99)+bytes([int(bad)])).digest()
  if cmd==0x0C:
   assert param==0 and data==b'\\x00\\x40'
   return bytes(range(64))
  if cmd==0x34:
   assert param==1 and data[:5]==b'\\x01\\x00\\x02\\xf1\\xd8'
   return bytes(range(32))
  assert data[:2]==b'\\xf1\\xd8'
  if cmd==1 and param==1:
   raw=b''
   for t,v in m.items(): raw+=bytes([t,len(v)])+v
   return b'\\x20'+bytes([len(raw)])+raw
  assert cmd==2
  print("EMULATED MUTATION")
  if param==0x40:
   assert len(data)==68 and data[2:4]==b'\\x00\\x00'
   print('EMULATED CHIP WRITE',0xF1D8)
   m[0xC5]=b'\\x00\\x40'
  else:
   assert param==1 and data[2:5]==b'\\x00\\x00\\x20'
   i=6
   while i<len(data):
    t,n=data[i],data[i+1]
    m[t]=data[i+2:i+2+n]
    i+=2+n
  return b''
def bus(*args,**kwargs):
 import wedgie
 print('EMULATED BUS')
 wedgie.chip_gate()
`;
        // Real stock Session code/class stays loaded. Only its chip transport
        // answers are fake; the installed slot adapter is unmodified.
        const trustm = readFileSync(resolve(root, "firmware/trustm.py"), "utf8");
        writeFileSync(resolve(scratch, "trustm.py"), trustm + "\n" + fake);
        execFileSync(cross, ["-o", resolve(scratch, "trustm.mpy"), resolve(scratch, "trustm.py")]);
        extra["modified"] = Buffer.from("1");
        extra["trustm.mpy"] = readFileSync(resolve(scratch, "trustm.mpy"));
        extra["bonsai_chip_state.py"] = Buffer.from("m={0xC0:b'\\x01',0xD0:b'\\xe1\\xfc\\x07',0xC5:b'\\x64',0xC4:b'\\x8c',0xD1:b'\\x00'}\n");
        if (once) extra["bonsai_chip_state.py"] = Buffer.from("m={0xC0:b'\\x01',0xD0:b'\\xe1\\xfc\\x07',0xC5:b'\\x40'}\n");
    }
    F.app(app, { ...appFiles, ...extra, ...(!demoMode && !packaged && {"bonsai_view.mpy": readFileSync(resolve(scratch, "bonsai_view.mpy"))}) });
    let serialTail = "";
    const e = host({fs: image(F, app.mod, extra), drive: false, onData(bytes) {
        serialTail += Buffer.from(bytes).toString("latin1");
        let at;
        while ((at = serialTail.indexOf("\n")) >= 0) {
            const line = serialTail.slice(0, at).trim();
            serialTail = serialTail.slice(at + 1);
            if (/^(BONSAI_STAGE|BONSAI_SCREEN|BONSAI_DEMO_RESULT|Bonsai demo:|BONSAI_FREE)/.test(line)) console.log(line);
        }
    }});
    for(const pin of [15,17,19,21,2,18,16,20,3]) e.chip.mcu.gpio[pin].setInputValue(true);
    e.chip.mcu.gpio[15].setInputValue(false); // A still held from an install must not sign.
    assert.ok(e.until(s => s.includes("BONSAI_SCREEN READY"), 12000, 10), e.out);
    e.chip.run(200);
    assert.ok(!e.out.includes("SIGNING FIXTURE"), "Held install button started a test");
    const frame = (name) => {
        const all = [...e.out.matchAll(/BONSAI_FRAME (\d+)/g)];
        assert.ok(all.length, e.out);
        const ptr = Number(all.at(-1)[1]);
        writeFileSync(new URL(`../dist/emulator-${name}.gs4`, import.meta.url),
            Uint8Array.from({length: 240*240/2}, (_,i) => e.chip.mcu.readUint8(ptr+i)));
    };
    function expectHome(pin) {
        const count=(e.out.match(/BONSAI_SCREEN READY/g)||[]).length;
        const offset=e.out.length;
        e.chip.mcu.gpio[pin].setInputValue(false);
        e.chip.run(480);
        e.chip.mcu.gpio[pin].setInputValue(true);
        e.chip.run(150);
        assert.equal((e.out.match(/BONSAI_SCREEN READY/g)||[]).length,count+1,e.out.slice(offset));
        assert.doesNotMatch(e.out.slice(offset),/SIGNING FIXTURE|DEMO KEY START|app crashed/);
    }
    if (!packaged && !demoMode && test !== "ui-error") frame("ready");
    e.chip.mcu.gpio[15].setInputValue(true);
    e.chip.run(200);
    if (demoMode) {
        e.chip.mcu.gpio[once ? 18 : 19].setInputValue(false);
        assert.ok(e.until(s => s.includes("EMULATED BUS"), 5000, 10), e.out);
        e.chip.mcu.gpio[once ? 18 : 19].setInputValue(true);
        e.chip.run(900);
        assert.ok(!e.out.includes(prompt), e.out);
        e.chip.mcu.gpio[15].setInputValue(false);
        assert.ok(e.until(s => s.includes(prompt), 5000, 10), e.out);
        e.chip.mcu.gpio[15].setInputValue(true);
        e.chip.run(900);
        if (blocked) {
            if(test==="slot-changed"){
                e.chip.mcu.gpio[15].setInputValue(false);
                e.chip.run(3500);
                e.chip.mcu.gpio[15].setInputValue(true);
                assert.ok(e.until(s=>s.includes("BONSAI_SCREEN DEMO KEY UNAVAILABLE"),5000,10),e.out);
            } else assert.doesNotMatch(e.out,/CREATE DEMO KEY/);
            assert.equal((e.out.match(/EMULATED ZERO CHECK/g)||[]).length,test==="slot-changed"?2:1,e.out);
            assert.doesNotMatch(e.out,/EMULATED MUTATION|BONSAI_DEMO_RESULT|ONE TIME|Traceback|sensitive frame/);
            expectHome(21);
            console.log(e.out,"PASS: slot guard stopped before any mutation; FAKE CHIP");
            process.exit(0);
        }
        if (test === "demo-cancel") {
            e.chip.mcu.gpio[21].setInputValue(false);
            e.chip.run(300);
            e.chip.mcu.gpio[21].setInputValue(true);
            e.chip.run(300);
            assert.ok(!e.out.includes("EMULATED CHIP WRITE"),e.out);
            assert.ok(!e.out.includes("BONSAI_DEMO_RESULT"),e.out);
            console.log(e.out,"PASS: physical cancellation did not provision a key (emulator fake chip)");
            process.exit(0);
        }
        e.chip.mcu.gpio[15].setInputValue(false);
        e.chip.run(3500);
        e.chip.mcu.gpio[15].setInputValue(true);
        assert.ok(e.until(s => /BONSAI_SCREEN DEMO KEY (VERIFIED|UNAVAILABLE)/.test(s),180000,10),e.out);
        console.log(e.out);
        assert.ok(!e.out.includes("BONSAI_SCREEN DEMO KEY UNAVAILABLE"),e.out);
        const demo = JSON.parse(e.out.match(/BONSAI_DEMO_RESULT (\{[^\n]+\})/)[1]);
        const expected = JSON.parse(readFileSync(new URL("./demo-public-vector.json",import.meta.url)));
        assert.equal(demo.ok,true);
        assert.equal(demo.public_key,expected.public_key);
        assert.equal(demo.network,"testnet");
        assert.ok(demo.progress_updates>20);
        assert.ok(demo.arena_used_bytes<=29696);
        if (once) {
            assert.equal(demo.source, "one-time");
            assert.ok(!e.out.includes("EMULATED CHIP WRITE"));
            assert.ok(!e.out.includes("BONSAI_SCREEN CREATE DEMO KEY"));
            expectHome(21);
            console.log("PASS: explicit transient choice, hold, correct transient ZIP 333 key, no write; FAKE CHIP");
            process.exit(0);
        }
        assert.equal((e.out.match(/EMULATED ZERO CHECK/g)||[]).length,2);
        assert.equal(demo.source, "device");
        assert.equal((e.out.match(/EMULATED CHIP WRITE/g)||[]).length,1);
        // A second physical X rederives and checks, without provisioning again.
        e.chip.run(300);
        e.chip.mcu.gpio[once ? 18 : 19].setInputValue(false);
        e.chip.run(200);
        e.chip.mcu.gpio[once ? 18 : 19].setInputValue(true);
        assert.ok(e.until(s => (s.match(/BONSAI_SCREEN DEMO KEY VERIFIED/g)||[]).length===2 || s.includes("BONSAI_SCREEN DEMO KEY UNAVAILABLE"),180000,10),e.out);
        assert.ok(!e.out.includes("BONSAI_SCREEN DEMO KEY UNAVAILABLE"),e.out);
        const results=[...e.out.matchAll(/BONSAI_DEMO_RESULT (\{[^\n]+\})/g)].map(m=>JSON.parse(m[1]));
        assert.equal(results[0].public_key,results[1].public_key);
        assert.equal((e.out.match(/EMULATED CHIP WRITE/g)||[]).length,1);
        console.log("PASS: official public key, physical hold, rederive without rewrite; FAKE CHIP, emulator only");
        process.exit(0);
    }
    e.chip.mcu.gpio[15].setInputValue(false);
    assert.ok(e.until(s => s.includes("BONSAI_SCREEN SIGNING FIXTURE"), 1000, 10), e.out);
    e.chip.mcu.gpio[15].setInputValue(true);
    if (test === "boot") {
        assert.ok(e.until(s => s.includes("BONSAI_STAGE 2/4 Signing"), 180000, 10), e.out);
        e.chip.run(1800);
        frame("signing");
    }
    assert.ok(e.until(s => /BONSAI_SCREEN (SIGNATURE VERIFIED|CHECK FAILED|TEST UNAVAILABLE)/.test(s), 180000, 10), e.out);
    console.log(e.out);
    if (test === "ui-error") {
        assert.match(e.out, /Bonsai lab: Progress display failed/);
        assert.match(e.out, /BONSAI_SCREEN TEST UNAVAILABLE/);
        assert.ok(!e.out.includes("BONSAI_RESULT"));
        console.log("PASS: UI exception caught before crossing Rust; failure is not accepted");
        process.exit(0);
    }
    assert.match(e.out,/BONSAI_SCREEN SIGNATURE VERIFIED/);
    const result = JSON.parse(e.out.match(/BONSAI_RESULT (\{[^\n]+\})/)[1]);
    assert.equal(result.ok, true);
    const live=[...e.out.matchAll(/BONSAI_TIME (\d+) (\d+)/g)].map(m=>[+m[1],+m[2]]);
    assert.deepEqual(live,[[1,result.key_ms],[2,result.sign_ms],[3,result.verify_ms]]);
    console.log("Confirmed live stage timings",live);
    assert.equal(result.sig_bytes, 7812);
    for (const n of ["key_ms", "sign_ms", "verify_ms", "hash_ms", "total_ms"])
        assert.ok(Number.isInteger(result[n]) && result[n] >= 0, `${n}: ${result[n]}`);
    assert.ok(result.key_ms > 0 && result.sign_ms > 0 && result.verify_ms > 0);
    assert.ok(result.total_ms >= result.key_ms+result.sign_ms+result.verify_ms+result.hash_ms-2);
    assert.ok(result.wall_ms >= result.total_ms && result.ui_ms > 0);
    assert.ok(result.progress_updates > 20);
    if (!packaged) {
        const positions = [...e.out.matchAll(/BONSAI_PROGRESS (\d+)/g)].map(m => Number(m[1]));
        assert.ok(new Set(positions).size > 20, "forecast bar did not move smoothly");
        assert.ok(positions.every((p,i) => i === 0 || p >= positions[i-1]), "bar went backwards");
        assert.ok(Math.max(...positions) < 144, "bar filled before reference match");
    }
    const phases = [...e.out.matchAll(/BONSAI_STAGE ([^\r\n]+)/g)].map(m => m[1]);
    assert.deepEqual(phases, ["1/4 Key setup", "2/4 Signing", "3/4 Verifying", "4/4 Fixture hash"]);
    if (!packaged) frame("result");
    expectHome(21); // Y after Verified
    if (!packaged) {
        frame("home");
        const read = name => readFileSync(new URL(`../dist/emulator-${name}.gs4`,import.meta.url));
        assert.deepEqual(read("home"),read("ready"));
    }
    expectHome(17); // B cannot exit the app either
    console.log("PASS: fixed vector, staged clocks, held-button guard, Y/B home; emulator timings only");
}
