const {chromium}=require('playwright')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const crypto=require('node:crypto')
const base=path.resolve(__dirname,'../app/src/main/assets')
const core=require(path.join(base,'core.js'))
const origin='https://appassets.androidplatform.net/'
const flight=(name,rows)=>({
 name,rows,started_ms:rows[0][0],
 id:crypto.createHash('sha256').update(core.csv(rows)).digest('hex')
})
const a=flight('Mini',[[456,11,12,1,2,83,11.2,13.7,5,-10]])
const b=flight('<img src=x>',[[456,11,12,1,2,82,11.2,13.7,5,-10]])
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined})
  try{
    const page=await browser.newPage({viewport:{width:320,height:640},locale:'ru-RU'})
    const errors=[]
    page.on('pageerror',err=>errors.push(err))
    page.setDefaultTimeout(4500)
    await page.route('**/*',route=>{
      const file=path.basename(route.request().url())
      if(route.request().url()!==origin+file||!fs.existsSync(base+'/'+file))return route.abort()
      return route.fulfill({path:base+'/'+file})
    })
    await page.addInitScript(({a,b})=>{
      window.calls=[]
      window.exports=[]
      window.server=[b]
      window.expire=false
      window.Sky={
        family:()=>'—',model:()=>null,canSync:()=>true,
        save:(type,data)=>window.exports.push({type,data}),
        panel:address=>window.calls.push(address),
        sync:(op,json)=>{
          const p=JSON.parse(json)
          window.calls.push(op)
          let data
          switch(op){
            case 'login':data={username:p.username,origin:p.origin};break
            case 'flights':data=window.server;break
            case 'push':
              if(JSON.stringify(p.rows)!==JSON.stringify(a.rows))throw Error('wrong flight')
              window.server.push(a);data=a;break
            case 'pull':data=window.server.find(t=>t.id===p.id);break
            case 'routes':data=[{name:'<b>Маршрут</b>',points:[{lat:10,lon:12},{lat:20,lon:13}]}];break
            case 'files':data=[{name:'<img src=x>.jpg',kind:'media',size:2000}];break
            case 'upload':case 'download':case 'logout':data=true;break
            default:throw Error('unexpected operation')
          }
          const envelope=window.expire?{error:'Войдите снова',signed:false}:{data,signed:op!=='logout'}
          setTimeout(()=>window.hubReceive(op,JSON.stringify(envelope)),5)
        }
      }
      localStorage.setItem('tracks',JSON.stringify([a]))
    },{a,b})
    const click=async action=>{
      await page.locator(`[data-hub="${action}"]:visible`).first().click()
      await page.waitForFunction(()=>document.getElementById('hub').getAttribute('aria-busy')!=='true')
    }
    const width=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:path.join(process.env.SHOTS,name+'.png')})}
    await page.goto(origin+'index.html')
    await page.click('nav [data-act="hub"]')
    await width();await shot('hub-login')
    assert.equal(await page.evaluate(()=>window.calls.length),0)
    const login=async()=>{
      await page.fill('#hubAddress','https://sky.example')
      await page.fill('#hubName','pilot')
      await page.fill('#hubPassword','test value')
      await click('login')
      assert.equal(await page.inputValue('#hubPassword'),'')
      assert(!await page.evaluate(()=>JSON.stringify(localStorage).includes('test value')))
    }
    await login()
    await width();await shot('hub-sync')
    assert.equal(await page.locator('#hubContent img').count(),0)
    assert.equal(await page.locator('[data-hub="push"]').count(),1)
    assert.equal(await page.locator('[data-hub="pull"]').count(),1)
    await click('merge');await click('cancel')
    assert.deepEqual(await page.evaluate(()=>window.calls),['login','flights'])
    await click('merge');await click('approve')
    assert.equal(await page.locator('[data-hub="merge"]').count(),0)
    assert.equal(await page.evaluate(()=>window.server.length),2)
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.tracks).length),2)
    await click('refresh')
    assert.equal(await page.locator('[data-hub="merge"]').count(),0)
    await click('routes');await click('route');await click('routeExport')
    const route=await page.evaluate(()=>window.exports[0])
    assert.equal(route.type,'gpx')
    assert.match(route.data,/<rtept lat="20" lon="13"/)
    await click('files');await click('media');await click('firmware');await click('download')
    assert.equal(await page.locator('#hubContent img').count(),0)
    await width()
    await click('logout')
    assert(await page.isVisible('#hubLogin'))
    await login()
    await page.evaluate(()=>{window.expire=true})
    await click('refresh')
    assert(await page.isVisible('#hubLogin'))
    assert.match(await page.textContent('#hubNotice'),/Войдите снова/)
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.tracks).length),2)
    assert.deepEqual(errors,[])
    console.log('Android Hub UI OK · explicit login, bidirectional merge, same-time distinct flights, no duplicates, GPX routes, file actions, session expiration, logout')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
