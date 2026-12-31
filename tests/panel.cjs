// Offline UI contract checks. The database and real WebSocket are covered separately.
const assert=require('node:assert/strict')
const path=require('node:path')
const {chromium}=require('playwright')
const Core=require('../app/src/main/assets/core.js')
const origin='https://skyshelf.test'
const staticDir=path.resolve(__dirname,'../server/static')
const assets=path.resolve(__dirname,'../app/src/main/assets')
const user={id:'me',username:'sky_owner',active:true,admin:true}
const guest={id:'2',username:'viewer',active:true,admin:false}
const now='2026-08-05T10:24:15Z'
const token='ui-only-placeholder'
const flights=[],files=[],routes=[]
const detail={
  id:'abc',name:'Утренний полёт',started_ms:Date.parse(now),distance_m:291.23,duration_s:90,
  battery_start:100,battery_end:88,max_altitude_m:23,min_voltage:11.8,max_temp:28,
  max_speed_ms:6,points:91,rows:Core.demo()
}
const sessions=[{id:'me',device:'Браузер SkyShelf',current:true,created_at:now,expires_at:now}]
const summary={...detail,rows:undefined}
async function serve(route){
  const req=route.request()
  const url=new URL(req.url()),r=url.pathname
  assert.equal(url.origin,origin,'External network request')
  if(!r.startsWith('/api/')){
    if(r==='/favicon.ico')return route.fulfill({status:204})
    const file=r==='/'?path.join(staticDir,'index.html'):path.join(r.startsWith('/static/')?staticDir:assets,path.basename(r))
    return route.fulfill({path:file,headers:{'Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' wss: ws:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"}})
  }
  const respond=json=>route.fulfill({json})
  if(r==='/api/register'){
    assert.equal(req.postDataJSON().invite,'test-invite')
    assert(!req.headers().authorization)
    return respond({token,user})
  }
  assert.equal(req.headers().authorization,'Bearer '+token)
  switch(r){
    case '/api/me':return respond(user)
    case '/api/logout':return respond({ok:true})
    case '/api/users':return respond([user,guest])
    case '/api/users/2':guest.active=req.postDataJSON().active;return respond(guest)
    case '/api/invites':return respond({invite:'example-only',expires_at:now})
    case '/api/sessions':return respond(sessions)
    case '/api/flights':
      if(req.method()==='POST'){
        assert.deepEqual(req.postDataJSON().rows,detail.rows)
        flights.push(summary)
        return respond(summary)
      }
      return respond(flights)
    case '/api/flights/abc':return respond(detail)
    case '/api/routes':
      if(req.method()==='POST'){
        const plan={...req.postDataJSON(),id:'plan',created_at:now}
        routes.push(plan);return respond(plan)
      }
      return respond(routes)
    case '/api/files':
      if(req.method()==='POST'){
        const f={id:'test',name:'<b>Снимок</b>.png',size:500,kind:'media',mime:'image/png',created_at:now,sha256:'0'.repeat(64)}
        files.push(f);return respond(f)
      }
      return respond(files)
    case '/api/files/test':files.pop();return respond({ok:true})
    default:throw Error(r)
  }
}
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined})
  try{
    const p=await browser.newPage({viewport:{width:1366,height:860},locale:'ru-RU'})
    p.setDefaultTimeout(4500)
    const errs=[]
    p.on('pageerror',err=>{errs.push(err);console.error(err)})
    p.on('console',msg=>{if(msg.type()==='error')errs.push(msg.text())})
    await p.route('**/*',serve)
    await p.addInitScript(()=>{
      window.WebSocket=class {
        constructor(url){this.url=url;window.ws=this;setTimeout(()=>this.onopen(),10)}
        send(json){this.first=JSON.parse(json);this.fire({type:'ready'})}
        fire(data){this.onmessage({data:JSON.stringify(data)})}
        close(){}
      }
    })
    const width=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const shot=async name=>{if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'sky-panel-'+name+'.png')})}
    const nav=async k=>{
      if(await p.isVisible('#menu'))await p.click('#menu')
      await p.click(`#nav [data-page="${k}"]`)
      await width()
    }
    await p.goto(origin)
    await width();await shot('login')
    await p.click('#signUp')
    await p.fill('#username',user.username)
    await p.fill('#password','example-passphrase')
    await p.fill('#invite','test-invite')
    await p.click('#accessSubmit')
    await p.waitForSelector('#linkDot.ready')
    assert.deepEqual(await p.evaluate(()=>ws.first),{token})
    await p.click('#tools [data-do=import]')
    await p.setInputFiles('#csvFile',{name:'Flight.csv',mimeType:'text/csv',buffer:Buffer.from(Core.csv(detail.rows))})
    await p.click('#modal button[type=submit]')
    await p.waitForSelector('.flight')
    await shot('dashboard')
    flights.push({...summary,id:'xyz',name:'Второй <кадр>',started_ms:Date.parse(now)-3600000})
    await p.evaluate(()=>ws.fire({type:'changed',resource:'flights'}))
    await p.waitForFunction(()=>document.querySelectorAll('.flight').length===2)
    await p.locator('.flight').first().click()
    await p.waitForSelector('.trace')
    assert.match(await p.locator('.trace').innerText(),/Средняя потеря заряда/)
    await p.click('.comparison summary')
    assert.match(await p.locator('.comparison table').innerText(),/Второй <кадр>/)
    await p.click('[data-do=map]')
    await p.waitForSelector('[data-sp=map]')
    assert(await p.isVisible('[data-sp=overlay-label]'))
    for(const lat of ['53.20','53.21']){
      await p.fill('[data-sp=lat]',lat);await p.fill('[data-sp=lon]','38.1')
      await p.click('[data-sp=add]')
    }
    await p.fill('[data-sp=name]','План')
    await p.click('[data-sp=save]')
    await p.waitForFunction(()=>document.querySelector('[data-sp=plans]').textContent.includes('План'))
    await nav('users')
    await p.click('[data-do=block]')
    await p.click('#modal button[type=submit]')
    await p.waitForSelector('.stamp.stop')
    await p.click('[data-do=invite]')
    await p.waitForSelector('#inviteCode')
    assert.equal(await p.inputValue('#inviteCode'),'example-only')
    await p.click('#modal [data-do=close]')
    await nav('media')
    await p.click('#tools [data-do=addfile]')
    await p.setInputFiles('#uploadFile',{name:'photo.png',mimeType:'image/png',buffer:Buffer.from('data')})
    await p.click('#modal button[type=submit]')
    await p.waitForSelector('.fileTitle h3')
    assert.equal(await p.locator('.fileTitle h3').textContent(),files[0].name)
    await p.click('[data-do=removeFile]')
    await p.click('#modal button[type=submit]')
    await p.waitForSelector('.empty')
    await p.reload()
    await p.waitForSelector('#linkDot.ready')
    await p.evaluate(()=>ws.fire({type:'changed',resource:'flights'}))
    await p.setViewportSize({width:360,height:760})
    await shot('mobile')
    for(const key of ['flights','routes','sessions','media','firmware','users','overview'])await nav(key)
    await nav('sessions')
    await p.click('#view [data-do=logout]')
    await p.waitForSelector('#gate')
    await width()
    assert.equal(await p.evaluate(()=>sessionStorage.length),0)
    assert(!errs.length,errs.join('\n'))
    console.log('Panel OK · session, WebSocket contract, flight import, map, route save, access, archive, mobile, logout')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
