// Pause between durable draft and journal writes, then crash this disposable rendering process.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs')
const origin='https://appassets.androidplatform.net/'
const assets=path.resolve(__dirname,'../app/src/main/assets')
;(async()=>{
  const browser=await chromium.launch(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:'chromium'})
  try{
    const context=await browser.newContext()
    await context.route('**/*',route=>{
      const url=route.request().url(),file=path.basename(url)
      const dir=/^planner\./.test(file)?path.resolve(__dirname,'../server/static'):assets
      return url===origin+file&&fs.existsSync(path.join(dir,file))
        ?route.fulfill({path:path.join(dir,file)}):route.abort()
    })
    await context.addInitScript(()=>{window.Sky={family:()=>'—',model:()=>null,canSync:()=>false}})
    async function open(){
      const p=await context.newPage()
      await p.goto(origin+'index.html')
      await p.waitForFunction(()=>typeof loaded!=='undefined'&&loaded)
      return p
    }
    const page=await open()
    await page.evaluate(()=>{
      window.onSky({connected:true,model:'Synthetic',lat:55,lon:61,battery:83,altitude:10})
      Journal.beginTrack()
    })
    const uid=await page.evaluate(()=>JSON.parse(localStorage.getItem('draft')).uid)
    assert(uid)
    const client=await context.newCDPSession(page)
    await client.send('Debugger.enable')
    const paused=new Promise(resolve=>client.once('Debugger.paused',resolve))
    const interrupted=page.evaluate(()=>{
      const put=Storage.prototype.setItem
      Storage.prototype.setItem=function(k,v){
        if(k==='tracks'){
          debugger
          // Page.crash may be deferred until the debugger resumes. In that case
          // leave the interrupted write uncommitted even if JS gets another turn.
          throw new DOMException('Interrupted test write','AbortError')
        }
        return put.call(this,k,v)
      }
      Journal.stop()
    }).catch(()=>{})
    let timeout
    try{
      await Promise.race([paused,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Draft checkpoint missing')),12000)})])
    }finally{clearTimeout(timeout)}
    const crashed=page.waitForEvent('crash',{timeout:15000})
    client.send('Page.crash').catch(()=>{})
    const resume=setTimeout(()=>client.send('Debugger.resume').catch(()=>{}),1000)
    try {await crashed} finally {clearTimeout(resume)}
    // Once the renderer is gone, some CDP versions never resolve its pending evaluation.
    await Promise.race([page.close(),new Promise(resolve=>setTimeout(resolve,1500))])
    void interrupted
    const fresh=await open()
    await fresh.evaluate(()=>go('log'))
    assert.equal(await fresh.evaluate(()=>historyRows.length),0)
    assert.equal(await fresh.evaluate(()=>JSON.parse(localStorage.getItem('draft')).uid),uid)
    await fresh.click('#jresume')
    await fresh.reload()
    await fresh.waitForFunction(()=>typeof loaded!=='undefined'&&loaded)
    assert.deepEqual(await fresh.evaluate(()=>[historyRows.length,historyRows[0].uid,historyRows[0].rows[0][5],localStorage.getItem('draft')]),[1,uid,83,null])
    console.log('Interrupted save OK · Chromium renderer stopped at journal write, recovered one draft')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
