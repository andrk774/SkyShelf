'use strict'
// Optional independent checks. Run with JDK 17+ on PATH. No network access.
const {spawnSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const lab=require('../app/src/main/assets/research.js')

function javaCheck() {
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'sky-math-'))
  try {
    const file=path.join(scratch,'MathCheck.java')
    fs.writeFileSync(file, String.raw`import java.io.*;
class MathCheck {
  public static void main(String[] args) throws Exception {
    DataOutputStream out = new DataOutputStream(new BufferedOutputStream(System.out));
    float tau = (float)(2 * Math.PI);
    for (int i = 0; i < 8192; i++) {
      float v = i * (1.0f / 8191) * tau;
      if (v > (float)Math.PI) v -= tau;
      out.writeFloat(v);
    }
    for (int q = 0; q < 256; q++) {
      for (int t = -128; t <= 127; t++) {
        int code = (int)(2.3456f * 1000);
        out.writeShort(q > t ? code : 65535);
        out.writeShort(q > t ? code : 0);
      }
    }
    int[][] images = {{1024,4000,6000,12000},{2048,8000,12000,15000},{4096,16000,16000,16383}};
    double[] w = new double[3];
    for (int i = 0; i < 3; i++) {
      int avg = (images[i][1] + images[i][2]) / 2;
      if (i == 1) avg = Math.min(avg,12000);
      if (i == 2) avg = Math.max(avg,5200);
      double u = avg * (2.0 / 16383) - 1;
      w[i] = 1 - Math.pow(u,6);
    }
    for (int k = 0; k < 4; k++) {
      double value = 0;
      for (int i = 0; i < 3; i++) value += images[i][k] * w[i] / (1 << i);
      out.writeShort((int)(value * 65534 / 16383 / (w[0]+w[1]+w[2])));
    }
    out.flush();
  }
}`)
    const result=spawnSync('java',['-Xmx64m','-XX:ActiveProcessorCount=1',file],{timeout:30000})
    assert.equal(result.status,0,String(result.stderr))
    const data=result.stdout
    // Observed from instruments.py sample_angle/range_result and raw_fusion.py merge_raw.
    // Big-endian float32, then unsigned big-endian 16-bit words, in loop order.
    assert.equal(require('node:crypto').createHash('sha256').update(data).digest('hex'),
      '11a3c7f34f8424ec30a3a7cb66b2889147fda3f20a71d7eaac3998a8d930d0c6')
    let pos=0
    for(let i=0;i<8192;i++,pos+=4)assert.equal(data.readFloatBE(pos),lab.encoder(i))
    for(let i=0;i<256;i++)for(let t=-128;t<=127;t++,pos+=4) {
      assert.deepEqual([data.readUInt16BE(pos),data.readUInt16BE(pos+2)],lab.sound(2.3456,i,t).pair)
    }
    assert.deepEqual([0,2,4,6].map(offset=>data.readUInt16BE(pos+offset)),lab.raw(lab.rawSample,[8,9,10],5,0,16383).pixels)
    console.log('Independent Java · 8192 encoder values, 65536 threshold pairs and 4 RAW pixels')
  } finally {fs.rmSync(scratch,{recursive:true})}
}

async function memoryCheck() {
  const MiB=1024*1024
  let peakRead=0,read=0
  const source={size:32*MiB,slice(begin,end) {
    const bytes=Math.min(this.size,end)-begin
    peakRead=Math.max(peakRead,bytes)
    read+=bytes
    return {arrayBuffer:async()=>new ArrayBuffer(bytes)}
  }}
  const start=process.resourceUsage().maxRSS
  assert.match(await lab.compareFiles(source,source),/побайтно/)
  assert.equal(peakRead,MiB)
  assert.equal(read,64*MiB)
  const compared=process.resourceUsage().maxRSS
  const data=await lab.readFile(source)
  await lab.digest(data)
  console.log('32 MiB · max read',peakRead,'bytes · process peak RSS KiB before / compare / SHA-256',
    start,compared,process.resourceUsage().maxRSS)
}
;(async()=>{await memoryCheck();javaCheck()})().catch(error=>{console.error(error);process.exitCode=1})

