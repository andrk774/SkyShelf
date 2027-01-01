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
      window.wifi=true
      window.WebSocket=class{
        constructor(url){this.url=url;window.channel=this;setTimeout(()=>this.onopen?.(),5)}
        send(s){window.packet=JSON.parse(s);this.onmessage({data:JSON.stringify({type:'ready'})})}
        close(){this.onclose?.()}
      }
      window.Sky={
        scheduledStatus:()=>window.job?'Отложено':'Нет заданий',cancelScheduled:()=>{window.job=null},
        family:()=>'—',model:()=>null,canSync:()=>true,wifiActive:()=>window.wifi,
        save:(type,data)=>window.exports.push({type,data}),
        panel:address=>window.calls.push(address),
        sync:(op,json)=>{
          const p=JSON.parse(json)
          window.calls.push(op)
          let data
          switch(op){
            case 'login':data={username:p.username,origin:p.origin,events:!!window.receive};break
            case 'socketTicket':data={ticket:'s'.repeat(42)};break
            case 'flights':data=window.server;break
            case 'push':
              if(JSON.stringify(p.rows)!==JSON.stringify(a.rows))throw Error('wrong flight')
              window.server.push(a);data=a;break
            case 'edit':{
              const item=window.server.find(f=>f.id===p.id)
              if(item.revision!==p.revision)throw Error('stale revision')
              Object.assign(item,{name:p.name,note:p.note,revision:p.revision+1})
              data=item
              break
            }
            case 'pull':data=window.server.find(t=>t.id===p.id);break
            case 'routes':data=[{name:'<b>Маршрут</b>',points:[{lat:10,lon:12},{lat:20,lon:13}]}];break
            case 'saveSettings':window.shared=JSON.parse(json);data={saved:Object.keys(p)};break
            case 'preferences':data=window.shared;break
            case 'files':data={items:[{name:p.after?'part2.jpg':'<img src=x>.jpg',kind:'media',size:2000}],after:p.after?null:'next'};break
            case 'upload':if(p.at){window.job=p;data={scheduled:true}}else data=true;break
            case 'download':case 'logout':data=true;break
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
    assert.equal(await page.locator('[data-hub="push"]').count(),0)
    await page.locator('#hubContent summary').first().click()
    await click('importGuest')
    await width();await shot('hub-sync')
    assert.equal(await page.locator('#hubContent img').count(),0)
    assert.equal(await page.locator('[data-hub="push"]').count(),1)
    assert.equal(await page.locator('[data-hub="pull"]').count(),1)
    await click('merge');await click('cancel')
    assert.deepEqual(await page.evaluate(()=>window.calls),['login','flights'])
    await click('merge')
    await page.uncheck('[data-choice="pull"]')
    await click('queue');await click('resume')
    assert(!await page.isChecked('[data-choice="pull"]'))
    await page.check('#wifiQueue')
    await page.evaluate(()=>{window.wifi=false})
    await click('approve')
    assert.match(await page.textContent('#hubNotice'),/Wi-Fi/)
    assert(!await page.evaluate(()=>window.calls.includes('push')))
    assert.equal(await page.evaluate(()=>read('hubTransfers',[]).length),1)
    await page.evaluate(()=>{window.wifi=true})
    await click('resume');await click('approve')
    assert.equal(await page.evaluate(()=>historyRows.length),1)
    assert.equal(await page.evaluate(()=>read('hubTransfers',null).length),0)
    assert(await page.evaluate(()=>read('hubSuccess',null)>0))
    await click('merge');await click('approve')
    assert.equal(await page.locator('[data-hub="merge"]').count(),0,await page.innerText('#hub'))
    assert.equal(await page.evaluate(()=>window.server.length),2)
    assert.equal(await page.evaluate(()=>historyRows.length),2)
    await click('refresh')
    assert.equal(await page.locator('[data-hub="merge"]').count(),0)
    await page.evaluate(()=>{
      Object.assign(window.server[0],{name:'Другое название',note:'Заметка сервера',revision:1})
      Object.assign(historyRows[0],{note:'Личное',shared:'Полевое наблюдение'})
    })
    await click('refresh')
    await page.selectOption('[data-field=note]','phone')
    await click('resolve')
    assert.equal(await page.evaluate(()=>historyRows[0].name),'Другое название')
    assert.equal(await page.evaluate(()=>window.server[0].note),'Полевое наблюдение')
    assert.equal(await page.evaluate(()=>historyRows[0].note),'Личное')
    assert.equal(await page.locator('[data-diff]').count(),0)
    await page.locator('#transferOptions summary').click()
    await click('saveSettings')
    assert.match(await page.textContent('#hubNotice'),/отметьте/)
    await page.evaluate(()=>{fav=[models[0].name]})
    await page.check('#sendStars')
    await click('saveSettings')
    assert.deepEqual(await page.evaluate(()=>Object.keys(window.shared)),['stars'])
    await page.evaluate(()=>{fav=[];window.shared.imperial=true})
    await click('loadSettings')
    assert(await page.evaluate(()=>fav[0]===models[0].name&&!read('appearance',{}).imperial))
    await click('routes');await click('route');await click('routeExport')
    const route=await page.evaluate(()=>window.exports[0])
    assert.equal(route.type,'gpx')
    assert.match(route.data,/<rtept lat="20" lon="13"/)
    await click('files');await click('moreFiles')
    assert.match(await page.textContent('#hubContent'),/part2.jpg/)
    await page.locator('details:has(#hubAt)>summary').click()
    await page.fill('#hubAt','2020-01-02T01:00')
    await click('media')
    assert.match(await page.textContent('#hubNotice'),/12 часов/)
    assert(!await page.evaluate(()=>window.job))
    await page.evaluate(()=>{const d=new Date(Date.now()+3600000);document.getElementById('hubAt').value=new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)})
    await page.check('#hubCharging')
    await click('media')
    assert(await page.evaluate(()=>window.job.kind==='media'&&window.job.charging&&window.job.at>Date.now()))
    await click('stopJob')
    assert(!await page.evaluate(()=>window.job))
    await click('media');await click('firmware');await click('download')
    assert.equal(await page.locator('#hubContent img').count(),0)
    await width()
    await click('logout')
    assert(await page.isVisible('#hubLogin'))
    assert.equal(await page.evaluate(()=>historyRows.length),1)
    await page.fill('#hubName','other')
    await page.fill('#hubPassword','test value')
    await click('login')
    assert.equal(await page.evaluate(()=>historyRows.length),0)
    assert.equal(await page.evaluate(()=>read('hubSuccess',null)),null)
    await click('logout')
    await page.evaluate(()=>{window.receive=true})
    await login()
    assert.equal(await page.evaluate(()=>historyRows.length),2)
    await page.waitForFunction(()=>window.packet&&document.getElementById('hubStream').textContent.includes('включены'))
    assert.equal(await page.evaluate(()=>window.channel.url),'wss://sky.example/api/events')
    assert.deepEqual(await page.evaluate(()=>Object.keys(window.packet)),['ticket'])
    await page.evaluate(()=>{
      window.server.push({id:'remote',name:'Видео с ПК',started_ms:1})
      channel.onmessage({data:JSON.stringify({type:'changed',resource:'flights'})})
    })
    await page.waitForFunction(()=>document.getElementById('hubContent').innerText.includes('Видео с ПК'))
    await page.evaluate(()=>{
      window.server.pop()
      channel.close()
    })
    await page.waitForFunction(()=>window.calls.filter(a=>a==='socketTicket').length>=2&&!document.getElementById('hubContent').innerText.includes('Видео с ПК'),null,{timeout:25000})
    await page.evaluate(()=>{window.expire=true})
    await click('refresh')
    assert(await page.isVisible('#hubLogin'))
    assert.match(await page.textContent('#hubNotice'),/Войдите снова/)
    assert.equal(await page.evaluate(()=>historyRows.length),1)
    assert.deepEqual(errors,[])
    console.log('Android Hub UI OK · explicit login, bidirectional merge, same-time distinct flights, no duplicates, GPX routes, file actions, session expiration, logout')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
