'use strict'
// Optional network step for catalog maintainers. Curated public documentation only.
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const path=require('node:path'),fs=require('node:fs')
const run=promisify(execFile)
const dataFile=path.resolve(__dirname,'../app/src/main/assets/research-data.json')
const db=JSON.parse(fs.readFileSync(dataFile,'utf8'))
const links=[
  ...['Advanced','Professional'].map(k=>['P3 '+k,'https://dl.djicdn.com/downloads/phantom_3/20170706/Phantom+3+'+k+'+Release+Notes.pdf']),
  ['P3 1.5.30','https://www.dji.com/newsroom/news/dji-releases-new-firmware-for-phantom-3-professional-advanced'],
  ['Декларации','https://www.dji.com/euro-compliance'],
  ...['mini-3','mini-3-pro','mini-4-pro','mavic-3-pro','mavic-3-enterprise','phantom-4-pro','phantom-4-pro-v2','phantom-4-rtk',
      'inspire-2','matrice-30','matrice-350-rtk','goggles-3','goggles-integra'].map(k=>[k,'https://www.dji.com/support/product/'+k]),
  ...['dji-assistant-2-consumer-drones-series','assistant-dji-2-for-phantom'].map(k=>[k,'https://www.dji.com/downloads/softwares/'+k]),
  ...['dji-go-3','dji-go-4','dji-fly'].map(k=>[k,'https://www.dji.com/downloads/djiapp/'+k]),
  ['SDK 4','https://developer.dji.com/api-reference/android-api/BaseClasses/DJIBaseProduct.html'],
  ['SDK 5','https://developer.dji.com/doc/mobile-sdk-tutorial/en/']
]
const trusted=input=>{
  const u=new URL(input)
  return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.search&&
    ['www.dji.com','dl.djicdn.com','developer.dji.com'].includes(u.hostname)
}
async function inspect([name,url]) {
  const row={name,url,date:new Date().toISOString().slice(0,10),status:0}
  let dest=url
  try {
    for(let i=0;i<4;i++) {
      if(!trusted(dest))break
      const {stdout}=await run('curl',['-q','--silent','--show-error','--max-time','10','--max-filesize','5242880',
        '--output',os.devNull,'--write-out','%{response_code}\n%{redirect_url}\n%{size_download}',dest])
      const [status,next,bytes]=stdout.split('\n')
      if(status.startsWith('3')&&next) {
        dest=next
        continue
      }
      row.status=Number(status)
      if(row.status===200&&Number(bytes)>0)row.verified=dest
      break
    }
  } catch(_) {row.status=0}
  return row
}
const os=require('node:os')
;(async()=>{
  const checks=[]
  for(let i=0;i<links.length;i+=3)checks.push(...await Promise.all(links.slice(i,i+3).map(inspect)))
  for(const x of checks)console.log(x.name,x.date,x.status,x.verified&&x.verified!==x.url?'moved':'')
  if(process.argv.includes('--record')) {
    db.checks=checks
    fs.writeFileSync(dataFile,JSON.stringify(db)+'\n')
  }
  if(checks.some(x=>!x.verified))process.exitCode=1
})().catch(error=>{console.error(error);process.exitCode=1})

