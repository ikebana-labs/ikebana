// Fixed emulator inputs. The simulated chip accepts only the expected trace.
import {createHash,createHmac} from 'node:crypto'
const label=Buffer.from('wedgie bonsai testnet wallet seed v1')
const key=Buffer.from(Array.from({length:64},(_,i)=>i))
const mac=data=>createHmac('sha256',key).update(data).digest()
export const seed=mac(Buffer.concat([mac(label),label]))
export function commandsFor(mode) {
  const open=['70000010d27600000447656e417574684170706c','']
  const meta='01010002f1d8'
  const initial='2011c00101c4018cc50164d003e1fc07d10100'
  const enrolled='2017c00101c4018cc50140d003e1fc07d101ffd30100e80121'
  const empty=[meta,initial]
  const hash=bad=>['30e20009110006f1d800000064','010020'+createHash('sha256').update(Buffer.alloc(100,bad?1:0)).digest('hex')]
  const random=n=>['0c0000020020',Buffer.from(Array.from({length:32},(_,i)=>i+n)).toString('hex')]
  const derive=['34010034010002f1d80300020020020024'+label.toString('hex')+'070000',seed.toString('hex')]
  const existing=[[meta,enrolled],derive,mode==='inconsistent'?[derive[0],'00'.repeat(32)]:derive]
  if(mode==='restart')return [open,[meta,enrolled],...existing]
  if(mode==='partial')return [open,[meta,initial.slice(0,-2)+'ff']]
  return [open,empty,empty,hash(mode==='occupied'),random(0),random(mode==='repeat'?0:32),random(160),
    open,empty,hash(mode==='changed'),['02010009f1d800002003d101ff',''],
    [meta,mode==='unprotected'?initial:initial.slice(0,-2)+'ff'],
    ['02400044f1d80000'+key.toString('hex'),''],['0201000cf1d800002006e80121d30100',''],...existing]
}
