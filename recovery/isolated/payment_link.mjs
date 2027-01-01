// One public-fixture request per CDC connection. The verifier must check
// the signature against the original payment before acknowledging delivery.
import { randomBytes } from 'node:crypto'
import { crc32 } from 'node:zlib'

export function paymentSession(which, pczt, verify, multi = false) {
  if (![0, 1].includes(which) || !Buffer.isBuffer(pczt) || !pczt.length ||
      pczt.length > (multi ? 1280 : 384) || typeof verify !== 'function') throw Error('Invalid request')
  const id = randomBytes(16)
  const request = Buffer.alloc(27 + pczt.length)
  request.write('IKP1')
  id.copy(request, 4)
  request[20] = which
  request.writeUInt16LE(pczt.length, 21)
  pczt.copy(request, 23)
  request.writeUInt32LE(crc32(request.subarray(0, -4)), request.length - 4)
  const reply = Buffer.alloc(27 + 7812)
  let offset = 0
  let closed = false, verified = false
  return {
    request,
    receive(chunk) {
      if (closed) throw Error('Closed session')
      if (!(chunk instanceof Uint8Array) || chunk.length > reply.length - offset) {
        closed = true
        throw Error('Invalid response size')
      }
      reply.set(chunk, offset)
      offset += chunk.length
      if (offset < reply.length) return null
      closed = true
      if (!reply.subarray(0, 4).equals(Buffer.from('IKS1')) ||
          !reply.subarray(4, 20).equals(id) || reply[20] !== which ||
          reply.readUInt16LE(21) !== 7812 ||
          crc32(reply.subarray(0, -4)) !== reply.readUInt32LE(offset - 4))
        throw Error('Invalid response')
      if (verify(reply.subarray(23, -4)) !== true) throw Error('Signature rejected')
      verified = true
      return Buffer.concat([Buffer.from('IKA1'), id])
    },
    finish() {
      closed = true
      if (!verified) throw Error('Incomplete response')
    },
  }
}
