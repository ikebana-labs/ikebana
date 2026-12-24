// Browser-only synthetic slot. No serial, persistent state, keys or provisioning.
export const cases = ['All zero', 'Occupied', 'Changed on recheck', 'Chip error']

export function checkSlot(index, recheck=false) {
  if (!Number.isInteger(index) || index < 0 || index >= 3) return 'Check failed'
  const data = new Uint8Array(100)
  if (index === 1 || (index === 2 && recheck)) data[99] = 1
  return data.every(b=>b===0) ? 'All zero' : 'Nonzero'
}
