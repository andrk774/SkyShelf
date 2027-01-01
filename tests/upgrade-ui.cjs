'use strict'
// Same WebView origin through a sequence of real, pinned asset versions.
const {chromium}=require('playwright')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.join(__dirname,'..')
const origin='https://appassets.androidplatform.net/'
const sources=['1dcca54ad586499bc0c10793b835bfd0fa4bc72a','c8424baf516ed381d1d5602118ac40633e36521e',null]
const sample={name:'Переход 1.1 → 1.2',rows:[[123456,51,12,10,1,90,12,25,9,-45],[124456,null,null,11,0,89,12,26,5,-43]]}
const mime={css:'text/css',html:'text/html',json:'application/json',js:'application/javascript',svg:'image/svg+xml'}
;(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||undefined})
  try {
    const p=await browser.newPage({viewport:{width:360,height:760}})
    let ref
    const errors=[]
    p.on('pageerror',err=>errors.push(err.message))
    await p.addInitScript(()=>{window.Sky={family:()=>'—',model:()=>null,canSync:()=>false}})
    await p.route('**/*',route=>{
      const name=route.request().url().slice(origin.length)
      if(!route.request().url().startsWith(origin)||!/^[\w.-]+$/.test(name))return route.abort()
      const file=(name.startsWith('planner.')?'server/static/':'app/src/main/assets/')+name
      const body=ref?execFileSync('git',['show',ref+':'+file],{cwd:root}):fs.readFileSync(path.join(root,file))
      return route.fulfill({body,contentType:mime[name.split('.').pop()]})
    })
    for (ref of sources) {
      await p.goto(origin+'index.html')
      await p.waitForFunction(()=>typeof loaded!=='undefined'&&loaded)
      if(ref===sources[0]){
        assert(await p.evaluate(t=>store('tracks',[t]),sample))
        await p.reload()
        await p.waitForFunction(()=>loaded)
      }
      const state=await p.evaluate(()=>{
        const start=performance.now()
        go('models')
        const duration=performance.now()-start
        go('log')
        return {rows:historyRows[0].rows,name:historyRows[0].name,n:historyRows.length,text:$('tracks').textContent,duration}
      })
      assert.deepEqual(state.rows,sample.rows)
      assert.equal(state.n,1)
      assert.equal(state.name,sample.name)
      assert(state.text.includes(sample.name))
      console.log(ref?.slice(0,7)||'current','· каталог, синхронная отрисовка',Math.round(state.duration),'мс')
    }
    // Browser termination between writing the track and removing the temporary copy.
    await p.evaluate(()=>localStorage.setItem('draft',JSON.stringify(historyRows[0])))
    await p.reload()
    await p.waitForFunction(()=>loaded)
    await p.evaluate(()=>go('log'))
    assert.equal(await p.evaluate(()=>historyRows.length),1)
    assert.deepEqual(errors,[])
    console.log('OK · 1.1, 1.1.1, текущая версия, перенос полёта с пропуском GPS без изменения отсчётов')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
