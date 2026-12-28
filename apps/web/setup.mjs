export const version='7b184494f8b6'
export const filter={usbVendorId:0x2e8a,usbProductId:0x0005}
export function classify(h) {
  if(h.type!=='hello'||h.name!=='wedgie'||h.board!=='RP2040 Pico'||
     h.version!=='0.3.92'||h.open!==false||h.sealed!==true)
    throw Error('Use a locked RP2040 Pico with Wedgie firmware 0.3.92. This page can’t update firmware.')
  if(!Array.isArray(h.carts)||!Array.isArray(h.apps)||h.apps.length!==h.carts.length||
     h.carts.length>1 || (h.slot!=null && h.slot!==1))
    throw Error('Can’t identify a single app slot. Check your Wedgie and reconnect.')
  if(!h.carts.length) {
    if(h.running!=null) throw Error('Unexpected application state. No changes made.')
    return 'install'
  }
  const cart=h.carts[0]
  if(typeof cart?.mod!=='string'||!/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(cart.mod)||
     cart.mod!==h.apps[0] || (h.running!=null && h.running!==cart.mod))
    throw Error('The installed app and device status don’t match. Reconnect Wedgie.')
  if(cart.mod!=='bonsai') {
    if(cart.v!=null && (typeof cart.v!=='string'||!/^[a-zA-Z0-9._+-]{1,64}$/.test(cart.v)))
      throw Error('Can’t identify the installed version. No changes made.')
    return 'replace'
  }
  if(h.carts[0].v!==version) {
    if(!['5c8635315995','2836d588b2bd','89a1873e92a8','14e27889dc5e','1ce77b0465e0','74703cdabd94','5796e1966151','b693c93c74be','3ce4564b75b7','47c38aa63532','0111985ea595','c157b6d5e22f','87af154cdcb7','120a20cd5207','3da8b3ceca94','6b42476ff9fd','316f502f0813','fcd7647e4fc7','693beb55b6c1','4a9d9bd867b4','263c08f9071d'].includes(h.carts[0].v))
      throw Error('This Ikebana Signer version can’t be updated here.')
    return 'update'
  }
  if(h.running!=='bonsai') throw Error('Ikebana Signer is installed. Start it on Wedgie, then reconnect.')
  return 'ready'
}
