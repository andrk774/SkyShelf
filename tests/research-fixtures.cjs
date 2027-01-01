'use strict'
const zlib=require('node:zlib')
function zip(files) {
  const blocks=[],records=[]
  let offset=0,size=0
  for(const [name,raw,method=8] of files) {
    const data=Buffer.from(raw),filename=Buffer.from(name)
    const packed=method===8?zlib.deflateRawSync(data):data
    const local=Buffer.alloc(30),central=Buffer.alloc(46)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(20,4)
    local.writeUInt16LE(method,8)
    local.writeUInt32LE(zlib.crc32(data),14)
    local.writeUInt32LE(packed.length,18)
    local.writeUInt32LE(data.length,22)
    local.writeUInt16LE(filename.length,26)
    central.writeUInt32LE(0x02014b50)
    local.copy(central,6,4)
    central.writeUInt32LE(offset,42)
    records.push(central,filename)
    blocks.push(local,filename,packed)
    size+=central.length+filename.length
    offset+=local.length+filename.length+packed.length
  }
  const e=Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50)
  e.writeUInt16LE(files.length,8)
  e.writeUInt16LE(files.length,10)
  e.writeUInt32LE(size,12)
  e.writeUInt32LE(offset,16)
  return Buffer.concat([...blocks,...records,e])
}
function bin() {
  const bytes=Buffer.alloc(178)
  bytes.writeUInt32LE(0x12345678)
  bytes.writeUInt16LE(170,6)
  bytes.writeUInt16LE(2,44)
  for(let i=0;i<2;i++) {
    const pos=64+52*i
    bytes[pos]=4
    bytes.writeUInt32LE(0x01020003,pos+4)
    bytes.writeUInt32LE(170+4*i,pos+8)
    bytes.writeUInt32LE(4,pos+12)
  }
  return bytes
}
module.exports={zip,bin}

