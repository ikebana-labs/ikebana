// Disposable wallets enter simulated RAM through a private test pipe only.
import { createHash } from 'node:crypto'
import { paymentSession } from './payment_link.mjs'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import assert from 'node:assert/strict'
import { readFileSync, readSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { start, wait, stopped, halt, address, build, flash } from './board.mjs'

assert.equal(process.env.PAYMENT_DRILL, '1')
const link = process.env.PAYMENT_LINK === '1'
const mode = process.argv[2] || 'change'
const dynamic = process.env.PAYMENT_DYNAMIC === '1'
const expected = {
  ...(dynamic ? { payment: 8, wrongSeed: 5, verified: 8, changedAnchor: 3, changedInput: 4,
    wrongOwner: 1, wrongValue: 1, wrongOutpoint: 1, wrongTip: 1, wrongRecipient: 1, wrongAmount: 1, divertedChange: 1, changedIntent: 4 } : {}),
  ...(link ? { badTag: 0, wrongCase: 0, badCrc: 0, shortRead: 0, wrongLength: 0,
    alteredPczt: dynamic ? 1 : 0, cancelRead: 0, queued: 0, duringReview: 3, disconnect: 3, badAck: 8 } : {}),
  cancelMenu: 0,
  change: 8,
  sweep: 8,
  corrupt: 1,
  truncated: 1,
  oversize: 1,
  cancelAddress: 2,
  cancelAmounts: 3,
  swap: 4,
  resize: 4,
  switchCase: 4,
  cancelKey: 5,
  cancelSign: 6,
  badSignature: 7,
  timeout: 2,
}
assert.ok(Object.hasOwn(expected, mode))
const args = process.argv.slice(3)
const live = mode === 'verified'
const replay = dynamic && !live && args[2] === '--replay'
const batch = dynamic && (mode === 'payment' || live) && args[live ? 4 : 2] === '--batch'
const count = batch ? Number(args.at(-2)) : 1
const selected = batch ? Number(args.at(-1)) : 0
if (batch) assert.ok([2, 3, 4, 5].includes(count) && Number.isInteger(selected) && selected >= 0 && selected < count)
const sweep = batch || dynamic && (live || mode === 'payment') && args[live ? 4 : 2] === '--sweep'
const transfer = sweep || (dynamic && live && args[4] === '--transfer')
const disposable = transfer || (dynamic && args[live ? 4 : 2] === '--disposable')
if (mode === 'wrongSeed') assert.ok(disposable)
if (mode === 'changedAnchor') assert.ok(replay)
if (dynamic) {
  assert.ok(link && !process.env.SIM_CDC_FD && args.length === (batch ? (live ? 7 : 5) : live ? 4 + Number(disposable) : replay || disposable ? 3 : 2),
    'Expected Testnet address, amount and optional input source')
  assert.match(args[1], /^[1-9][0-9]{0,9}$/)
} else assert.equal(args.length, 0)
const labelled = process.env.PAYMENT_LABEL === '1'
if (labelled) assert.ok(dynamic && !batch && sweep)
const oracle = labelled ? build + '../../label-tools/release/examples/arm_oracle' : build + '../../../payment/target/release/examples/arm_oracle'
const host = new URL('../../host/', import.meta.url)
function inputRecord() {
  let record
  if (live) {
    const pk = wallet ? wallet.subarray(0, 40).toString('hex') : execFileSync(oracle, ['public', '0']).toString('hex')
    record = execFileSync(fileURLToPath(new URL('target/debug/bonsai-host', host)),
      [sweep ? 'sweep-input' : 'snapshot', args[2], args[3], pk], { encoding: 'utf8', timeout: 35000 })
  } else record = readFileSync(new URL('emulator-input.hex', host), 'utf8')
  if (batch) {
    const fresh = record.trim().split('\n')
    assert.equal(fresh.length, count)
    for (const [i, hex] of fresh.entries()) {
      assert.match(hex, /^[a-f0-9]{288}$/)
      const raw = Buffer.from(hex, 'hex')
      // Allow later tips while signing. Keep every mined outpoint and its block pinned.
      const old = records[i]
      assert.deepEqual(raw.subarray(0, 40), old.subarray(0, 40))
      assert.deepEqual(raw.subarray(44, 112), old.subarray(44, 112))
      const height = raw.readUInt32LE(40)
      assert.ok(height >= tip && height + 1 < tip + 120)
      if (height === tip) assert.deepEqual(raw, old)
    }
    return records[0]
  }
  assert.match(record.trim(), /^[a-f0-9]{288}$/)
  const raw = Buffer.from(record.trim(), 'hex')
  if (live) {
    assert.equal(Buffer.from(raw.subarray(0, 32)).reverse().toString('hex'), args[2].toLowerCase())
    assert.equal(raw.readUInt32LE(32), Number(args[3]))
  }
  return raw
}
const wallet = disposable ? readWallet(Buffer.alloc(72)) : null
const records = batch ? Array.from({length: count}, () => readWallet(Buffer.alloc(144))) : []
const record = batch ? records[0] : live || replay ? inputRecord() : null
function readWallet(bytes) {
  for (let offset = 0; offset < bytes.length;) {
    const n = readSync(0, bytes, offset, bytes.length - offset)
    if (!n) throw Error('Incomplete disposable wallet session')
    offset += n
  }
  return bytes
}
const inputs = batch ? records : record ? [record] : []
const source = Buffer.concat([wallet ?? Buffer.alloc(0), ...inputs.map(r => r.subarray(0, 76))])
const value = inputs.length ? inputs.reduce((sum, r) => sum + r.readUInt32LE(36), 0) : 100000
const tip = record ? record.readUInt32LE(40) : 4799900
const amount = dynamic ? Number(args[1]) : mode === 'sweep' ? 90000 : 50000
const fee = 10000 * count
const change = value - fee - amount
if (transfer) assert.equal(change === 0, sweep)
const which = Number(change !== 0)
const params = [String(which), ...args.slice(0, 2)]
if (batch) params.push('batch', String(count), String(selected))
else if (record || disposable) params.push(record && disposable ? 'wallet-snapshot' : record ? 'snapshot' : 'disposable')
function runOracle(operation, signature = Buffer.alloc(0)) {
  return execFileSync(oracle, [operation, ...params], {
    input: Buffer.concat([source, signature]), stdio: 'pipe',
  })
}
const fixture = runOracle('frame')
const recipient = fixture.subarray(0, 95).toString('ascii')
const frame = fixture.subarray(95)
assert.match(recipient, /^tutest1[a-z0-9]{88}$/)
assert.ok(frame.length <= (batch ? 1280 : 384))
if (dynamic) assert.equal(recipient, args[0])
if (labelled) assert.ok(frame.includes(Buffer.from('Ikebana | Wedgie Emulator')))
let received = 0, signature
// In client integration tests only the Python process may send the ACK.
function pythonSession(fd) {
  assert.ok(link && ['sweep', 'change'].includes(mode))
  function read(length) {
    const buf = Buffer.alloc(length)
    for (let offset = 0; offset < length;) {
      const count = readSync(fd, buf, offset, length - offset)
      assert.ok(count, 'Client disconnected')
      offset += count
    }
    return buf
  }
  const request = read(frame.length + 27)
  assert.equal(request.readUInt32LE(request.length - 4), crc32(request.subarray(0, -4)))
  const reply = Buffer.alloc(7839)
  return {
    request,
    receive(chunk) {
      reply.set(chunk, received - chunk.length)
      writeFileSync(fd, chunk)
      if (received === reply.length) return read(20)
    },
    finish() {
      signature = reply.subarray(23, -4)
    },
  }
}
const session = process.env.SIM_CDC_FD ? pythonSession(Number(process.env.SIM_CDC_FD)) :
  link && paymentSession(which, frame, bytes => {
  console.log(runOracle('verify', bytes).toString().trim())
  signature = Buffer.from(bytes)
  return true
}, batch)
const b = start(true, chunk => {
  assert.equal(phase, 8)
  received += chunk.length
  const ack = session.receive(chunk)
  if (ack) {
    if (mode === 'badAck') ack[4] ^= 1
    b.write(ack)
  }
}),
  m = b.mcu
const lcd = Buffer.alloc(240 * 240 * 2)
const spi = m.spi[1],
  send = spi.onTransmit
let snapshot, cmd,
  off = 0,
  frames = 0
spi.onTransmit = (v) => {
  if (!m.gpio[8].value) {
    cmd = v
    off = 0
  } else if (cmd === 0x2c) {
    lcd[off++] = v
    if (off === lcd.length) {
      frames++
      if (snapshot) snapshot()
    }
  }
  send(v)
}
const header = readFileSync(build + '../mp/extmod/font_petme128_8x8.h', 'utf8')
const font = header
  .split('font_petme128_8x8[] = {')[1]
  .split('};')[0]
  .replace(/\/\/[^\n]*/g, '')
  .match(/0x[0-9a-f]{2}/gi)
  .map(Number)
function line(text, y, scale = 1) {
  const x = 120 - 4 * text.length * scale
  for (let i = 0; i < text.length * 8; i++)
    for (let j = 0; j < 8; j++) {
      const ink = font[(text.charCodeAt(i >> 3) - 32) * 8 + (i & 7)] & (1 << j)
      assert.ok(
        lcd.readUInt16BE(2 * ((y + j * scale) * 240 + x + i * scale)) === (ink ? 0x0328 : 0xffff),
        'LCD mismatch at row ' + y,
      )
    }
}
wait(b, () => m.gpio[25].value === 1)
b.run(100)
const at = (name) => address(name) - 0x20000000
const sized = execFileSync('arm-none-eabi-nm', ['-S', build + 'firmware.elf'], { encoding: 'utf8' })
const size = (name) =>
  parseInt(sized.match(new RegExp('^[a-f0-9]+ ([a-f0-9]+) [a-zA-Z] ' + name + '$', 'm'))[1], 16)
const base = address('payment_stack'),
  top = base + size('payment_stack')
const input = at('payment_frame'),
  sig = at('payment_sig'),
  peak = at('bonsai_peak_bytes')
const data = new DataView(m.sram.buffer, m.sram.byteOffset, m.sram.length)
// Read the frozen VM's GC area descriptor at native entry. Each allocation
// table byte describes four 16-byte blocks. Validate against both pool bounds.
function vmMemory() {
  const start = address('__GcHeapStart'),
    end = address('__GcHeapEnd')
  const u32 = (i) => data.getUint32(i, true)
  for (let i = at('mp_state_ctx'); i < at('mp_state_ctx') + size('mp_state_ctx'); i += 4) {
    if (u32(i) !== start) continue
    const n = u32(i + 4)
    assert.ok(n > 0 && n * 64 < end - start)
    assert.ok([8, 12, 16].some((j) => u32(i + j) === end - n * 64 && u32(i + j + 4) === end))
    let used = 0
    for (const byte of m.sram.subarray(start - 0x20000000, start - 0x20000000 + n)) {
      for (let shift = 0; shift < 8; shift += 2) if ((byte >> shift) & 3) used += 16
    }
    return {
      beforeGc: start - 0x20000000,
      gcRegion: end - start,
      gcPool: n * 64,
      used,
      free: n * 64 - used,
    }
  }
  assert.fail('GC descriptor missing')
}
const marker = address('payment_phase')
const startWall = performance.now(),
  times = {},
  stack = {},
  heap = {}
let phase = 0,
  low = top
const step = m.core.executeInstruction.bind(m.core)
m.core.executeInstruction = () => {
  if ((m.core.PC & ~1) === marker) {
    const id = m.core.registers[0]
    assert.equal(id, phase + 1)
    phase = id
    if (id === 1) {
      assert.equal(data.getUint32(at('payment_case'), true), which)
      assert.equal(data.getUint32(at('payment_len'), true), frame.length)
      const receivedFrame = Buffer.from(m.sram.slice(input, input + frame.length))
      if (dynamic && ['alteredPczt', 'divertedChange'].includes(mode)) {
        assert.notDeepEqual(receivedFrame, frame)
        assert.deepEqual(receivedFrame, session.request.subarray(23, -4))
      } else assert.deepEqual(receivedFrame, frame)
      if (mode === 'corrupt') m.sram[input + 48] ^= 1
      if (mode === 'oversize' || mode === 'truncated')
        data.setUint32(at('payment_len'), mode === 'oversize' ? 385 : frame.length - 1, true)
    }
    if (dynamic && id === 5) {
      const start = at('simulation_seed')
      const seed = m.sram.subarray(start, start + 32)
      if (disposable) readWallet(seed)
      else for (let i = 0; i < seed.length; i++) seed[i] = i
      if (mode === 'wrongSeed') seed[0] ^= 1
    }
    times[id] = b.ms
    heap[id] = data.getUint32(peak, true)
    console.log(mode, 'stage', id, b.ms.toFixed(3), 'ms, arena peak', heap[id])
    if (id === 1) console.log('VM at native entry', JSON.stringify(vmMemory()))
    if (id === 6 && mode === 'cancelSign') m.gpio[21].setInputValue(false)
    if (id === 7 && mode === 'badSignature') m.sram[sig + 120] ^= 1
    if (!link && id === 8) signature = Buffer.from(m.sram.slice(sig, sig + 7812))
  }
  const cycles = step()
  if (phase && m.core.SP < low) {
    low = m.core.SP
    stack[phase] = top - low
    assert.ok(low >= base, 'payment stack overflow')
  }
  return cycles
}
function tap(pin) {
  m.gpio[pin].setInputValue(false)
  b.run(45)
  m.gpio[pin].setInputValue(true)
  b.run(115)
}
let ticks
snapshot = () => {
  if (phase === 8) ticks = Array.from({ length: 9 }, (_, i) => data.getUint32(at('phase_us') + i * 4, true))
}
tap(15)
line('A  No change', 95)
line('B  With change', 120)
b.allowLink = link && mode !== 'cancelMenu'
tap(mode === 'cancelMenu' ? 21 : which ? 17 : 15)
if (b.allowLink) {
  wait(b, () => b.connected)
  if (dynamic) {
    const identity = wallet ?? runOracle('identity')
    assert.equal(identity.length, 72)
    m.sram.set(identity, at('simulation_identity'))
    const expected = runOracle('intent')
    assert.equal(expected.length, batch ? 114 + 40 * (count - 1) : 112)
    if (batch) {
      assert.equal(expected[112], count)
      assert.equal(expected[113], selected)
      assert.deepEqual(expected.subarray(114), Buffer.concat(records.slice(1).map(r => r.subarray(0, 40))))
    }
    if (record) assert.deepEqual(expected.subarray(36, 112), record.subarray(0, 76))
    const intent = at('simulation_intent')
    m.sram.set(expected, intent)
    if (mode === 'wrongOutpoint') m.sram[intent + 36] ^= 1
    if (mode === 'wrongValue') m.sram[intent + 72] ^= 1
    if (mode === 'wrongTip') m.sram[intent + 76] ^= 1
    if (mode === 'wrongOwner') m.sram[intent + 80] ^= 1
    if (mode === 'wrongRecipient') m.sram[intent] ^= 1
    if (mode === 'wrongAmount') data.setUint32(intent + 32, amount + 1, true)
  }
  const packet = session.request
  if (mode === 'badTag') packet[3] ^= 1
  if (mode === 'wrongCase') packet[20] ^= 1
  if (mode === 'wrongLength') packet.writeUInt16LE(dynamic ? 1281 : 385, 21)
  if (mode === 'divertedChange') {
    assert.equal(which, 1)
    // Final output commitment precedes four empty metadata fields and three empty bundles.
    packet[23 + frame.length - 7 - 32] ^= 1
  }
  if (mode === 'alteredPczt') packet[75] ^= 1
  packet.writeUInt32LE(crc32(packet.subarray(0, -4)), packet.length - 4)
  if (mode === 'badCrc') packet[packet.length - 1] ^= 1
  b.write(packet.subarray(0, 7))
  b.run(5)
  if (mode === 'shortRead') m.clock.tick(16e9)
  else if (mode === 'cancelRead') m.gpio[21].setInputValue(false)
  else {
    b.write(packet.subarray(7))
    if (mode === 'queued') b.write(packet.subarray(0, 1))
  }
  b.run(140)
}
if (expected[mode] >= 2) {
  assert.equal(phase, 2)
  for (let i = 0; i < 4; i++) line(recipient.slice(i * 24, i * 24 + 24), 91 + i * 21)
  if (mode === 'timeout') m.clock.tick(121e9)
  else tap(mode === 'cancelAddress' ? 21 : 15)
}
let recheckError
if (expected[mode] >= 3) {
  assert.equal(phase, 3)
  line('Input ' + value, 49)
  line('Send ' + amount, 74)
  line('Fee ' + fee, 99)
  if (labelled) line('Ikebana | Wedgie Emulator', 174)
  if (batch) line('Input ' + (selected + 1) + ' of ' + count, 174)
  line('Change ' + change, 124)
  line('Expiry ' + (tip + 120), 149)
  line('A sign   Y cancel', 202)
  if (record && (!batch || live)) {
    try {
      const fresh = inputRecord()
      if (mode === 'changedAnchor') fresh[112] ^= 1
      assert.deepEqual(fresh, record, 'Input or chain changed before approval')
    } catch (error) {
      recheckError = error
    }
  }
  if (mode === 'changedInput') m.sram[at('simulation_intent') + 68] ^= 1
  if (mode === 'duringReview') b.write(session.request)
  if (mode === 'disconnect') b.cdc.cdcSetControlLineState(0)
  if (mode === 'resize') data.setUint32(at('payment_len'), frame.length - 1, true)
  if (mode === 'switchCase') data.setUint32(at('payment_case'), 1 - which, true)
  if (mode === 'changedIntent') m.sram[at('simulation_intent')] ^= 1
  if (mode === 'swap') m.sram[input + 45] ^= 1
  tap(recheckError || mode === 'cancelAmounts' ? 21 : 15)
}
if (mode === 'cancelKey') m.gpio[21].setInputValue(false)
const sent = !recheckError && expected[mode] === 8
const success = sent && mode !== 'badAck'
wait(b, () => [halt, halt + 2].includes(m.core.PC & ~1), expected[mode] >= 6 ? 180000 : 3000)
stopped(b, success)
if (recheckError && mode !== 'changedAnchor') throw recheckError
if (mode === 'changedAnchor') assert.match(recheckError?.message, /Input or chain changed/)
assert.equal(phase, expected[mode])
if (link) {
  assert.equal(received, sent ? 7839 : 0)
  if (sent) session.finish()
}
assert.equal(Boolean(signature), sent)
if (success) {
  line('Verified', 15, 2)
  line(which ? 'B / With change' : 'A / No change', 50)
  for (const [title, a, end, y] of [['Key', 5, 6, 80], ['Sign', 6, 7, 105], ['Verify', 7, 8, 130], ['Total', 5, 8, 155]]) {
    const us = (ticks[end] - ticks[a]) >>> 0
    assert.ok(Math.abs(us - (times[end] - times[a]) * 1000) < 5)
    line(title + ' us ' + us, y)
  }
  const wall = (performance.now() - startWall) / 1000
  if (!link) console.log(
    runOracle('verify', signature).toString().trim(),
  )
  if (disposable) console.log('Signature hash', createHash('sha256').update(signature).digest('hex'))
  if (batch) console.log('Part', signature.toString('hex'))
  else if (transfer) console.log('Transfer', runOracle('transfer', signature).toString('hex'))
  signature[0] ^= 1
  assert.throws(() =>
    runOracle('verify', signature),
  )
  const ms = (a, b) => Number((times[b] - times[a]).toFixed(3))
  assert.ok(heap[8] <= size('pool') - 4096, 'arena margin below 4 KiB')
  assert.ok(low >= base + 2048, 'stack margin below 2 KiB')
  console.log(
    JSON.stringify({
      mode,
      ...(dynamic ? { recipient, amount, fee, change, value, tip, live } : {}),
      flash: flash.length,
      frame: frame.length,
      stack,
      stackPeak: top - low,
      arenaPeak: heap[8],
      reviewMs: ms(1, 2),
      recheckMs: ms(4, 5),
      keyMs: ms(5, 6),
      signMs: ms(6, 7),
      verifyMs: ms(7, 8),
      cryptoMs: ms(5, 8),
      hostSeconds: +wall.toFixed(2),
    }),
  )
}
console.log(mode, 'PASS, SRAM cleared, flash unchanged', link ? 'USB CDC' : 'USB disabled')
