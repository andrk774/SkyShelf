// Local screenshots only. No device, account, network access or additional npm packages.
'use strict'
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const assets=path.resolve(__dirname,'../app/src/main/assets')
const origin='https://appassets.androidplatform.net/'
const out=process.env.SHOTS&&path.resolve(process.env.SHOTS)
const baseline=process.env.VISUAL_BASELINE&&path.resolve(process.env.VISUAL_BASELINE)
const file='visual-review.json'
const profile={os:process.platform,arch:process.arch,viewport:{width:390,height:844},locale:'ru-RU',timezoneId:'UTC',scale:1,
  catalogue:crypto.createHash('sha256').update(fs.readFileSync(path.join(assets,'models.json'))).digest('hex')}
const views=[
  ['home','home'],['models','models'],['log','log'],['tools','desk'],
  ['dark','home','dark'],['contrast','home','contrast'],['tablet','models','',1024,768]
]
const old=baseline?JSON.parse(fs.readFileSync(path.join(baseline,file),'utf8')):null
if(out){
  fs.mkdirSync(out,{recursive:true})
  assert(!baseline||fs.realpathSync(baseline)!==fs.realpathSync(out),'SHOTS и VISUAL_BASELINE должны различаться')
}
function save(name,bytes){
  if(out)fs.writeFileSync(path.join(out,name),bytes)
}
function timing(current,previous){
  if(!previous)return 'no-baseline'
  return current.p50>previous.p50*1.25+15&&current.p90>previous.p90*1.15?'slower':'stable'
}
async function benchmark(page){
  const values=await page.evaluate(async()=>{
    const frame=()=>new Promise(requestAnimationFrame)
    const times=[]
    for(let i=0;i<8;i++){
      go('home')
      await frame()
      const begin=performance.now()
      document.querySelector('#nav [data-act=models]').click()
      const list=document.querySelector('#list')
      if(list.children.length!==models.length||list.offsetHeight<1)throw Error('Каталог показан не полностью')
      const layout=performance.now()-begin
      // The first frame gives the browser an opportunity to paint the list.
      await frame()
      await frame()
      times.push({layout,shown:performance.now()-begin})
    }
    return {times,count:models.length}
  })
  const times=values.times.slice(1)
  const stats=key=>{
    const a=times.map(t=>t[key]).sort((a,b)=>a-b)
    return {p50:a[Math.ceil(a.length*.5)-1],p90:a[Math.ceil(a.length*.9)-1]}
  }
  return {count:values.count,first:values.times[0],times,layout:stats('layout'),shown:stats('shown')}
}

// Run inside Chromium. Decode both PNGs using its built-in decoder and compare actual rendered pixels.
async function comparePixels({actual,previous,mark}){
  async function raster(encoded){
    const binary=Uint8Array.from(atob(encoded),v=>v.charCodeAt(0))
    const bmp=await createImageBitmap(new Blob([binary],{type:'image/png'}))
    const el=document.createElement('canvas')
    el.width=bmp.width;el.height=bmp.height
    const ctx=el.getContext('2d')
    ctx.drawImage(bmp,0,0)
    bmp.close()
    return {el,ctx,pixels:ctx.getImageData(0,0,el.width,el.height).data}
  }
  const a=await raster(actual),b=await raster(previous)
  const {width,height}=a.el
  if(width!==b.el.width||height!==b.el.height)throw Error('Разрешение эталонного изображения изменилось')
  let changed=0
  const areas=[]
  for(let row=0;row<6;row++)for(let col=0;col<3;col++){
    const x0=Math.floor(width*col/3),x1=Math.floor(width*(col+1)/3)
    const y0=Math.floor(height*row/6),y1=Math.floor(height*(row+1)/6)
    let left=x1,right=x0,top=y1,bottom=y0,n=0
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
      const i=(y*width+x)*4
      if(Math.abs(a.pixels[i]-b.pixels[i])<=24&&Math.abs(a.pixels[i+1]-b.pixels[i+1])<=24&&
        Math.abs(a.pixels[i+2]-b.pixels[i+2])<=24)continue
      n++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
    }
    changed+=n
    if(n<Math.max(20,(x1-x0)*(y1-y0)*.005))continue
    const target=document.elementFromPoint((left+right)/2,(top+bottom)/2)?.closest('header,nav,[id],.hero,.panel')
    areas.push({cell:row*3+col+1,area:target?.id||target?.className||target?.tagName||'body',
      pixels:n,bounds:[left,top,right,bottom]})
    a.ctx.strokeStyle='#ff284a';a.ctx.lineWidth=3
    a.ctx.strokeRect(left,top,right-left+1,bottom-top+1)
  }
  return {changed,areas,marked:mark&&areas.length?a.el.toDataURL().split(',')[1]:null}
}

// Use a second screenshot with transparent glyphs to sample the real composited background,
// including gradients and translucent panels. Never use the anti-aliased edges as text colours.
async function auditDocument(background){
  const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(background),v=>v.charCodeAt(0))],{type:'image/png'}))
  const canvas=document.createElement('canvas')
  canvas.width=bitmap.width;canvas.height=bitmap.height
  const ctx=canvas.getContext('2d')
  ctx.drawImage(bitmap,0,0);bitmap.close()
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data
  const lum=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    .reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0)
  const issues=[]
  let tested=0
  const identify=el=>{
    const parts=[]
    while(el){
      if(el.id){parts.unshift('#'+CSS.escape(el.id));break}
      const i=el.parentElement?[...el.parentElement.children].indexOf(el)+1:1
      parts.unshift(el.localName+':nth-child('+i+')')
      el=el.parentElement
    }
    return parts.join(' > ')
  }
  const cursor=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  let node
  while((node=cursor.nextNode())){
    const text=node.textContent.trim()
    if(!text)continue
    const el=node.parentElement
    if(el.closest('script,style,select,option,button:disabled,[hidden],[aria-hidden=true],details:not([open]) > :not(summary)'))continue
    const style=getComputedStyle(el)
    if(style.visibility!=='visible')continue
    const range=document.createRange()
    range.selectNodeContents(node)
    const rgb=style.color.match(/[.\d]+/g)?.map(Number)
    if(!rgb||!style.color.startsWith('rgb'))continue
    const size=parseFloat(style.fontSize)
    const required=size>=24||size>=18.667&&parseInt(style.fontWeight)>=700?3:4.5
    let worst=Infinity,point
    for(const rect of range.getClientRects()){
      if(!rect.width||!rect.height||rect.bottom<0||rect.top>=innerHeight)continue
      for(const f of [.15,.5,.85]){
        const x=Math.floor(rect.left+rect.width*f),y=Math.floor((rect.top+rect.bottom)/2)
        if(x<0||x>=canvas.width||y<0||y>=canvas.height||document.elementFromPoint(x,y)!==el)continue
        const i=(y*canvas.width+x)*4,bg=[pixels[i],pixels[i+1],pixels[i+2]]
        const fg=bg.map((b,j)=>b+(rgb[j]-b)*(rgb[3]??1))
        const l=lum(fg),r=lum(bg),ratio=(Math.max(l,r)+.05)/(Math.min(l,r)+.05)
        if(ratio<worst){worst=ratio;point=[x,y]}
      }
    }
    if(Number.isFinite(worst))tested++
    if(worst<required)issues.push({rule:'contrast',selector:identify(el),text:text.slice(0,55),
      ratio:Number(worst.toFixed(2)),required,point})
  }
  for(const el of document.querySelectorAll('button,input,select,textarea,img')){
    if(!el.getClientRects().length||el.closest('[hidden],[aria-hidden=true],details:not([open]) > :not(summary)'))continue
    if(typeof el.checkVisibility==='function'&&!el.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue
    const name=el.getAttribute('aria-label')||el.getAttribute('title')||
      (el.getAttribute('aria-labelledby')||'').split(/\s+/).map(k=>document.getElementById(k)?.textContent||'').join('').trim()||
      [...(el.labels||[])].map(label=>label.innerText.trim()).join('')||
      (el.tagName==='BUTTON'?el.innerText.trim():'')
    if(el.tagName==='IMG'?!el.hasAttribute('alt'):!name)issues.push({rule:'name',selector:identify(el)})
  }
  return {tested,issues,overflow:document.documentElement.scrollWidth>innerWidth}
}
const capture=async p=>(await p.screenshot({animations:'disabled',caret:'hide'})).toString('base64')
async function inspect(p){
  const style=await p.addStyleTag({content:'body,body *{-webkit-text-fill-color:transparent!important;text-shadow:none!important}'})
  let image
  try{image=await capture(p)}finally{await style.evaluate(s=>s.remove())}
  return p.evaluate(auditDocument,image)
}
async function show(p,section,theme){
  await p.evaluate(async({section,theme})=>{
    document.body.classList.toggle('pref-dark',theme==='dark')
    document.body.classList.toggle('pref-contrast',theme==='contrast')
    go(section)
    await document.fonts.ready
    await Promise.all([...document.images].filter(i=>i.src).map(i=>i.decode()))
    await new Promise(requestAnimationFrame)
  },{section,theme})
}
// Negative controls are deliberately transient. They must never become reference screenshots.
async function controls(p){
  const before=await capture(p)
  const target=await p.evaluateHandle(()=>{
    const panel=document.createElement('div')
    panel.style.cssText='position:fixed;top:80px;left:8px;width:250px;padding:10px;z-index:1000;background:#fff;color:#aaa'
    panel.innerHTML='<span id="lowContrast">Тест контраста</span><button id="noLabel"></button>'+
      '<details><summary>Тест</summary><button id="closedButton"></button></details>'
    document.body.appendChild(panel)
    return panel
  })
  try{
    const after=await capture(p)
    const result=await p.evaluate(comparePixels,{actual:after,previous:before})
    assert(result.areas.some(a=>a.cell===1),'Тестовое изменение не обнаружено в верхнем левом углу')
    const {issues}=await inspect(p)
    assert(issues.some(t=>t.selector==='#lowContrast'&&t.rule==='contrast'&&Math.abs(t.ratio-2.32)<.02))
    assert(issues.some(t=>t.selector==='#noLabel'&&t.rule==='name'))
    assert(!issues.some(t=>t.selector==='#closedButton'))
    assert.equal(timing({p50:160,p90:180},{p50:100,p90:120}),'slower')
    assert.equal(timing({p50:100,p90:160},{p50:100,p90:120}),'stable')
  }finally{await target.evaluate(n=>n.remove());await target.dispose()}
}
;(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined})
  try{
    const p=await browser.newPage({viewport:profile.viewport,deviceScaleFactor:profile.scale,
      locale:profile.locale,timezoneId:profile.timezoneId,colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'})
    const errors=[]
    p.on('pageerror',err=>errors.push(String(err)))
    p.setDefaultTimeout(20000)
    await p.route('**/*',route=>{
      const url=route.request().url(),name=path.basename(url)
      const dir=/^planner[.](js|css)$/.test(name)?path.resolve(__dirname,'../server/static'):assets
      if(url!==origin+name||!fs.existsSync(path.join(dir,name)))return route.abort()
      return route.fulfill({path:path.join(dir,name)})
    })
    await p.addInitScript(()=>{
      window.Sky={family:()=>'—',model:()=>null,canSync:()=>false,initialView:()=>null}
    })
    await p.goto(origin+'index.html')
    await p.waitForFunction(()=>window.deskView&&loaded)
    await controls(p)
    profile.chromium=browser.version()
    const catalogue=await benchmark(p)
    const comparable=old&&Object.keys(profile).every(k=>JSON.stringify(old.profile[k])===JSON.stringify(profile[k]))
    catalogue.trend=old&&!comparable?'different-profile':timing(catalogue.shown,old?.catalogue.shown)
    const report={profile,catalogue,comparison:old?'reference':'rerender',views:{}}
    const alerts=[]
    console.log('Catalogue',catalogue.count,'items · p50',catalogue.shown.p50.toFixed(1),'ms · p90',
      catalogue.shown.p90.toFixed(1),'ms ·',catalogue.trend)
    if(catalogue.trend==='slower')alerts.push('Открытие каталога замедлилось')
    if(catalogue.trend==='different-profile')console.warn('Профиль замера изменился. Скорость с эталоном не сравнивается.')
    for(const [name,section,theme='',width=390,height=844] of views){
      await p.setViewportSize({width,height})
      await show(p,section,theme)
      const png='review-'+name+'.png'
      let previous
      if(old)previous=fs.readFileSync(path.join(baseline,png)).toString('base64')
      else{
        previous=await capture(p)
        await show(p,section,theme)
      }
      const actual=await capture(p)
      save(png,Buffer.from(actual,'base64'))
      const {changed,areas,marked}=await p.evaluate(comparePixels,{actual,previous,mark:!!out})
      if(marked)save('diff-'+name+'.png',Buffer.from(marked,'base64'))
      const checks=await inspect(p)
      report.views[name]={width,height,changed,areas,...checks}
      assert(checks.tested>3,name+' · недостаточно текста для проверки')
      assert(!checks.overflow,name+' · содержимое выходит за правый край')
      console.log(name,checks.tested,'text nodes ·',checks.issues.length,'issues ·',areas.length,'changed areas')
      if(areas.length){
        console.log(JSON.stringify(areas))
        alerts.push(name+' · области изменения '+areas.map(a=>a.cell).join(', '))
      }
      for(const issue of checks.issues)console.log(name,JSON.stringify(issue))
      if(checks.issues.length)alerts.push(name+' · замечаний по доступности '+checks.issues.length)
    }
    save(file,JSON.stringify(report,null,2)+'\n')
    assert.deepEqual(errors,[])
    if(alerts.length)console.warn(alerts.join('\n'))
    if(process.env.VISUAL_STRICT==='1')assert.deepEqual(alerts,[])
    console.log('Visual review OK ·',report.comparison,'·',views.length,'views')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
