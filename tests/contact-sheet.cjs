'use strict'
// The test never opens a remote URL or reads personal files.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const path=require('node:path')
const html=require('node:fs').readFileSync(path.resolve(__dirname,'../docs/contact-sheet.html'),'utf8')
const url='https://appassets.androidplatform.net/contact-sheet.html'
;(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined})
 try{
  const page=await browser.newPage({viewport:{width:930,height:710}})
  const errors=[],external=[]
  page.setDefaultTimeout(9000)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(r.url()!==url)external.push(r.url())})
  await page.addInitScript(()=>{
   const decode=window.createImageBitmap.bind(window)
   window.stats={loaded:0,closed:0,outside:0,running:0,peak:0}
   window.createImageBitmap=async(file,opts)=>{
    const s=window.stats
    const node=[...document.querySelectorAll('article')].find(n=>n.querySelector('span').textContent===file.name)
    const area=document.querySelector('#viewport').getBoundingClientRect()
    if(!node||node.getBoundingClientRect().top>=area.bottom||node.getBoundingClientRect().bottom<=area.top)s.outside++
    s.loaded++;s.running++
    s.peak=Math.max(s.peak,s.running)
    const image=await decode(file,opts)
    if(window.gate)await window.gate
    const close=image.close.bind(image)
    image.close=()=>{s.closed++;s.running--;close()}
    return image
   }
   window.populate=async(count,type='png')=>{
    const canvas=document.createElement('canvas')
    canvas.width=40;canvas.height=24
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#5dc2ac';ctx.fillRect(0,0,40,24)
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/'+type))
    const dt=new DataTransfer()
    for(let i=0;i<count;i++)dt.items.add(new File([blob],'frame-'+i+'.'+type,{type:blob.type}))
    const input=document.querySelector('#files')
    input.files=dt.files
    input.dispatchEvent(new Event('change'))
   }
  })
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({body:html,contentType:'text/html; charset=utf-8'}):r.abort())
  await page.goto(url)
  const ready=()=>page.waitForFunction(()=>document.querySelectorAll('article').length>0 &&
    document.querySelectorAll('article').length===document.querySelectorAll('canvas').length &&
    !window.stats.running)
  await page.evaluate(()=>window.populate(1500))
  await ready()
  const first=await page.evaluate(()=>{
    window.retired=document.querySelector('canvas')
    return {count:document.querySelectorAll('article').length,loaded:window.stats.loaded,
     pixel:[...retired.getContext('2d').getImageData(1,1,1,1).data]}
  })
  assert(first.count>0 && first.count<50)
  assert.equal(first.loaded,first.count)
  assert.deepEqual(first.pixel,[93,194,172,255])
  await page.evaluate(()=>{const box=document.querySelector('#viewport');box.scrollTop=box.scrollHeight})
  await page.waitForSelector('article[data-index="1499"] canvas')
  await ready()
  assert(await page.evaluate(()=>!retired.isConnected&&retired.width===0&&retired.height===0))
  const result=await page.evaluate(()=>window.stats)
  assert(result.loaded<80)
  assert.equal(result.loaded,result.closed)
  assert.equal(result.outside,0)
  assert(result.peak<=2)
  console.log('1500 photos · first view',first.loaded,'· total after jump',result.loaded,
     '· closed',result.closed,'· peak simultaneous decodes',result.peak)
  await page.click('#pause')
  assert.equal(await page.locator('canvas').count(),0)
  await page.click('#pause')
  await page.waitForSelector('article[data-index="1499"] canvas')
  await ready()
  await page.evaluate(()=>{
    window.gate=new Promise(done=>{window.unlock=done})
    return window.populate(20,'jpeg')
  })
  await page.waitForFunction(()=>window.stats.running===2)
  await page.evaluate(()=>window.populate(1,'webp'))
  await page.evaluate(()=>{window.gate=null;window.unlock()})
  await page.waitForSelector('article[data-index="0"] canvas')
  await ready()
  assert.deepEqual(await page.locator('article span').allTextContents(),['frame-0.webp'])
  await page.setInputFiles('#files',[
    {name:'<img onerror=bad>.jpg',mimeType:'image/jpeg',buffer:Buffer.from('bad')},
    {name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('ignored')}
  ])
  await page.waitForSelector('article .bad')
  assert.equal(await page.locator('article img').count(),0)
  assert((await page.locator('#issues').textContent()).includes('Ошибки · 1'))
  await page.click('#retry')
  await page.waitForSelector('article .bad')
  await page.setViewportSize({width:340,height:690})
  await page.evaluate(()=>window.populate(31))
  await ready()
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.click('#clear')
  assert.equal(await page.locator('article').count(),0)
  assert.equal(await page.locator('#files').inputValue(),'')
  assert(await page.locator('#intro').isVisible())
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('OK · stop/resume, replacement, invalid file, narrow viewport, no external requests')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
