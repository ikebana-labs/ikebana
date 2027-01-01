import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32 } from 'node:zlib'
import { paymentSession } from './payment_link.mjs'

// Synthetic payloads exercise framing only. The ARM suite uses the Rust verifier.
const pczt = Buffer.alloc(281, 7)
function response(request) {
  const packet = Buffer.alloc(7839)
  packet.write('IKS1')
  request.copy(packet, 4, 4, 21)
  packet.writeUInt16LE(7812, 21)
  checksum(packet)
  return packet
}
function checksum(packet) {
  packet.writeUInt32LE(crc32(packet.subarray(0, -4)), packet.length - 4)
}
test('fragmented response, exactly one verification and acknowledgment', () => {
  let calls = 0
  const s = paymentSession(0, pczt, bytes => {
    assert.equal(bytes.length, 7812)
    calls++
    return true
  })
  const packet = response(s.request)
  for (const byte of packet.subarray(0, -1)) assert.equal(s.receive(Buffer.of(byte)), null)
  assert.equal(calls, 0)
  assert.deepEqual(s.receive(packet.subarray(-1)),
    Buffer.concat([Buffer.from('IKA1'), s.request.subarray(4, 20)]))
  s.finish()
  assert.throws(() => s.receive(packet), /Closed/)
  assert.equal(calls, 1)
})
for (const [field, offset] of [['tag', 0], ['id', 4], ['case', 20], ['length', 21], ['crc', -1]]) {
  test('reject wrong ' + field, () => {
    const s = paymentSession(1, pczt, () => assert.fail('unexpected verification'))
    const packet = response(s.request)
    if (offset < 0) packet[23] ^= 1
    else {
      packet[offset] ^= 1
      checksum(packet)
    }
    assert.throws(() => s.receive(packet), /Invalid response/)
    assert.throws(() => s.finish())
  })
}
test('reject truncated, oversized, cross-session and failed verification responses', () => {
  const fresh = () => paymentSession(0, pczt, () => false)
  const s = fresh()
  const packet = response(s.request)
  assert.throws(() => fresh().receive(packet), /Invalid response/)
  assert.throws(() => fresh().receive(Buffer.alloc(7840)), /size/)
  const partial = fresh()
  partial.receive(packet.subarray(0, 100))
  assert.throws(() => partial.finish(), /Incomplete/)
  assert.throws(() => partial.receive(packet), /Closed/)
  assert.throws(() => s.receive(packet), /Signature rejected/)
  assert.throws(() => s.finish(), /Incomplete/)
})

test('larger PCZT frames require explicit multi-input emulation', () => {
  const open = (size, multi) => paymentSession(0, Buffer.alloc(size), () => true, multi)
  assert.throws(() => open(385), /Invalid request/)
  assert.equal(open(1280, true).request.readUInt16LE(21), 1280)
  assert.throws(() => open(1281, true), /Invalid request/)
})
