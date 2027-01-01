// Pause between durable draft and journal writes, then crash this disposable rendering process.
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const path=require('node:path'),fs=require('node:fs')
const origin='https://appassets.androidplatform.net/'
const assets=path.resolve(__dirname,'../app/src/main/assets')
;(async()=>{
  const {spawn}=require('node:child_process'),{once}=require('node:events')
  const profile=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sky-draft-'))
  let chrome,context,exit,control
  async function quit(){
    if(!chrome || chrome.exitCode!==null || chrome.signalCode!==null)return
    if(!control){chrome.kill('SIGTERM');await exit;return}
    // Wait for the browser to finish flushing its profile, including on
    // the final start. SIGTERM races the browser's own shutdown tasks.
    await control.send('Browser.close')
    assert.equal((await exit)[0],0)
  }
  async function start(){
    control=null
    chrome=spawn(process.env.CHROMIUM||chromium.executablePath(),[
      '--headless','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
      '--disable-background-networking','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
      ...(process.getuid?.()===0?['--no-sandbox']:[]),'about:blank'
    ],{stdio:['ignore','ignore','pipe']})
    exit=once(chrome,'exit')
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Temporary browser did not start')),15000)
      let log=''
      chrome.stderr.on('data',buf=>{
        log=(log+buf).slice(-4000)
        const match=log.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-f0-9-]+)/)
        if(match){clearTimeout(timer);resolve(match[1])}
      })
      chrome.once('error',reject)
      chrome.once('exit',()=>{clearTimeout(timer);reject(Error('Temporary Chromium stopped '+log.slice(-420)))})
    })
    const browser=await chromium.connectOverCDP(url)
    control=await browser.newBrowserCDPSession()
    context=browser.contexts()[0]
    await context.route('**/*',route=>{
      const url=route.request().url(),file=path.basename(url)
      const dir=/^planner\./.test(file)?path.resolve(__dirname,'../server/static'):assets
      return url===origin+file&&fs.existsSync(path.join(dir,file))
        ?route.fulfill({path:path.join(dir,file)}):route.abort()
    })
    await context.addInitScript(()=>{window.Sky={family:()=>'—',model:()=>null,canSync:()=>false}})
  }
  try{
    await start()
    async function open(){
      const p=await context.newPage()
      await p.goto(origin+'index.html')
      await p.waitForFunction(()=>typeof loaded!=='undefined'&&loaded)
      return p
    }
    const active=await open()
    await active.evaluate(()=>{
      window.onSky({connected:true,model:'Synthetic',lat:55,lon:61,battery:83,altitude:10})
      Journal.beginTrack()
    })
    const uid=await active.evaluate(()=>JSON.parse(localStorage.getItem('draft')).uid)
    assert(uid)
    // localStorage acknowledges writes before they reach disk. A clean exit
    // followed by a cold read proves this checkpoint survives a restart.
    await quit()
    await start()
    const page=await open()
    await page.evaluate(()=>go('log'))
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('draft')).uid),uid)
    await page.waitForSelector('#jresume')
    const client=await context.newCDPSession(page)
    await client.send('Debugger.enable')
    const paused=new Promise(resolve=>client.once('Debugger.paused',resolve))
    const interrupted=page.evaluate(()=>{
      const put=Storage.prototype.setItem
      Storage.prototype.setItem=function(k,v){
        if(k==='tracks'){debugger}
        return put.call(this,k,v)
      }
      document.querySelector('#jresume').click()
    }).catch(()=>{})
    let timeout
    try{
      await Promise.race([paused,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('Draft checkpoint missing')),12000)})])
    }finally{clearTimeout(timeout)}
    // Fail only the child we started, while suspended before the first durable
    // journal write. No reliance on renderer crash reporting or its debugger.
    assert(chrome.kill('SIGKILL'))
    assert.equal((await exit)[1],'SIGKILL')
    void interrupted
    await start()
    const fresh=await open()
    await fresh.evaluate(()=>go('log'))
    assert.equal(await fresh.evaluate(()=>historyRows.length),0)
    assert.equal(await fresh.evaluate(()=>JSON.parse(localStorage.getItem('draft')).uid),uid)
    await fresh.click('#jresume')
    await fresh.reload()
    await fresh.waitForFunction(()=>typeof loaded!=='undefined'&&loaded)
    assert.deepEqual(await fresh.evaluate(()=>[historyRows.length,historyRows[0].uid,historyRows[0].rows[0][5],localStorage.getItem('draft')]),[1,uid,83,null])
    console.log('Interrupted save OK · Chromium renderer stopped at journal write, recovered one draft')
  }finally{
    try{await quit()}finally{
      // On Linux, helper processes can finish writing after the main
      // process exits. Use asynchronous retries for a still-busy directory.
      await fs.promises.rm(profile,{recursive:true,force:true,maxRetries:9,retryDelay:180})
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1})
