'use strict'
// The test never opens a remote URL or reads personal files.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const html=require('node:fs').readFileSync(path.resolve(__dirname,'../docs/hardware.html'),'utf8')
const url='https://appassets.androidplatform.net/hardware.html'
;(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined})
 try{
  const page=await browser.newPage({viewport:{width:930,height:710}})
  const errors=[],external=[]
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url()!==url)external.push(r.url())})
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort())
  await page.goto(url)
  const text=selector=>page.locator(selector).innerText()
  assert.deepEqual(errors,[])
  const count=await page.locator('#drone option').count()
  assert.equal(count,19)
  const pdf=await page.evaluate(()=>[...document.links].map(a=>a.href))
  assert(pdf.some(u=>u.endsWith('pdf#page=21')))
  await page.fill('#query','DJI mini-3')
  assert.equal(await page.locator('#drone option').count(),2)
  await page.check('input[type=checkbox] >> nth=0')
  await page.selectOption('#drone',{label:'Mini 3 Pro'})
  assert.equal(await page.locator(':checked[type=checkbox]').count(),0)
  assert.match(await text('#details'),/спереди · сзади · снизу/)
  await page.selectOption('#compare','p1')
  assert.match(await text('#comparison'),/35,9 × 24 мм/)
  await page.selectOption('#compare','x7')
  assert.match(await text('#comparison'),/23,5 × 15,7 мм/)
  await page.selectOption('#compare',{label:'Mavic 3 Pro'})
  assert.match(await text('#comparison'),/4\/3/)
  assert.match(await text('#comparison'),/17,3 × 13,0 мм/)
  await page.selectOption('#compare',{label:'Mavic 2 Zoom'})
  assert.match(await text('#comparison'),/проверенных размеров в миллиметрах нет/)
  assert.doesNotMatch(await text('#comparison'),/13,2 × 8,8 мм/)
  await page.selectOption('#compare',{label:'Mavic 2 Pro'})
  assert.match(await text('#comparison'),/13,2 × 8,8 мм/)
  await page.fill('#query','unknown')
  assert.equal(await text('#details'),'')
  await page.fill('#query','')
  await page.setViewportSize({width:350,height:730})
  let drawings=0,dimensions=0
  for(let i=0;i<count;i++){
   await page.selectOption('#drone',String(i))
   const info=await text('#details')
   assert.match(info,/Рисунок DJI/)
   assert.match(info,/маркировка модели/)
   drawings+=await page.locator('.exhibit svg').count()
   dimensions+=await page.locator('#details a[href*="pmc.ncbi.nlm.nih.gov"]').count()
   assert.match(info,/Безопасность батареи DJI/)
   assert(!info.includes('undefined'))
   assert.equal(await page.locator('#details a[href*="serialno?Serial="]').count(),1)
   assert.ok(await page.locator('#details a[href*="djicdn.com"]').count()>=3)
   assert.equal(await page.locator('input[type=checkbox]').count(),i===18?1:2)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#details a[href*="djicdn.com"]')].every(a=>/^https:\/\/[\w.-]+\.djicdn\.com\/.+\.pdf#page=\d+$/i.test(a.href))))
  }
  assert.equal(drawings,17)
  assert.equal(dimensions,7)
  await page.selectOption('#drone',{label:'Mavic 2 Enterprise Advanced'})
  assert.match(await text('#details'),/7,68 × 6,144 мм/)
  await page.selectOption('#drone',{label:'Mavic 2 Pro'})
  assert.match(await text('#details'),/USB внизу/)
  assert.match(await text('#details'),/не подтверждено/)
  await page.selectOption('#drone',{label:'Mavic 3 Pro'})
  assert.match(await text('#details'),/внутри отсека батареи/)
  await page.selectOption('#drone',{label:'Phantom 3 Professional'})
  assert.match(await text('#details'),/№16 USB/)
  await page.selectOption('#drone',{label:'Mini 3 Pro'})
  assert.equal(await page.locator('.exhibit svg').count(),2)
  assert.match(await text('#details'),/MT3M3VZ/)
  await page.selectOption('#drone',{label:'Phantom 3 Professional'})
  assert.match(await text('#details'),/6,16 × 4,62 мм/)
  assert.match(await text('#details'),/W323B/)
  assert.equal(await page.locator('#packages time').count(),3)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const pageProps={pagePath:'/fr/mobile/downloads/products/phantom-3-adv'}
  const entry={version:'1.11.20',release_at:'2017-07-06',url:'https://dl.djicdn.com/downloads/phantom_3/20170706/P3A_FW_V01.11.0020.bin.zip'}
  const saved=()=>{
   const data={firmwares:[entry]}
   const props={initialProps:{pageProps,region:'FR'},initialState:{localization:{country:'FR'},
    page:{data:{components_data:[{data:{downloadsCmsDataGroup:{main:{data}}}}]}}}}
   return '<script>window.executed=true</script><img src="https://example.org/no"><script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props})+'</script>'
  }
  async function check(input,expected){
   await page.setInputFiles('#listing',{name:'page.html',mimeType:'text/html',buffer:Buffer.from(input)})
   await page.waitForFunction(s=>document.querySelector('#listingResult').textContent.includes(s),expected)
  }
  await page.locator('summary').first().click()
  await check(saved(),'совпадающей ссылкой')
  assert.equal(await page.evaluate(()=>window.executed),undefined)
  await page.selectOption('#market','RU')
  assert.equal(await text('#listingResult'),'')
  assert.equal(await page.locator('#packages time').count(),0)
  await check(saved(),'другого региона')
  await page.selectOption('#market','FR')
  pageProps.pagePath='/fr/downloads/products/phantom-3-pro'
  await check(saved(),'точного совпадения')
  await check('<script>window.executed=true</script>','Не удалось прочитать')
  for(const region of ['JP','US']){
   await page.selectOption('#area',region)
   assert.equal(await page.locator('#service time').count(),158)
   assert.match(await page.locator('#source a').getAttribute('href'),new RegExp('re='+region+'&'))
   await page.fill('#term','Phantom 4 RTK')
   assert.match(await text('#service'),/2026-12-31/)
   await page.fill('#term','')
   await page.selectOption('#country',region)
   assert.equal(await page.locator('#updates time').count(),region==='JP'?7:9)
   assert.match(await text('#updates'),region==='JP'?/01\.05\.0000/:/02\.04\.23\.20/)
  }
  for(const [country,term] of [['CA','PPK'],['EU','C1'],['GB','EASA'],['EASA','Великобритании']]){
   await page.selectOption('#country',country)
   assert.ok((await text('#updates')).includes(term))
  }
  await page.selectOption('#area','RU')
  await page.selectOption('#country','RU')
  assert.equal(await page.locator('#service time,#updates time').count(),0)
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('hardware: 19 aircraft, 316 regional service entries, 18 regional notes, no external requests')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
