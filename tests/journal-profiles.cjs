// Exercise real IndexedDB and localStorage. Each namespace starts empty.
// Reuse the same page as journal-ui to avoid overlapping browser instances.
module.exports=async page=>{
  await page.evaluate(async()=>{
    function check(b,msg){if(!b)throw Error(msg)}
    const a='hub:["https://example.test","Anna"]:',b='hub:["https://example.test","Bob"]:'
    const scope=prefix=>{logScope=prefix;Journal.switchProfile()}
    const track={name:'PrivateAlpha',rows:Core.demo().slice(0,2)}
    const uid='0000deadc0de',broken={name:'bad',rows:[[0]]}
    const legacy=[track,{...track,uid},{...track,uid},broken]
    const set=Storage.prototype.setItem
    localStorage.setItem(a+'tracks',JSON.stringify(legacy))
    Storage.prototype.setItem=function(k,v){if(k===a+'tracks')throw Error('quota');set.call(this,k,v)}
    try{
      scope(a)
      check(historyRows.length===3,'legacy visible after failed migration')
      check(localStorage.getItem(a+'tracks')===JSON.stringify(legacy),'no partial writes after failed migration')
    }finally{Storage.prototype.setItem=set}
    scope(a)
    check(historyRows.length===3&&new Set(historyRows.map(t=>t.uid)).size===3,'duplicate or missing id')
    const ids=historyRows.map(t=>t.uid).join()
    check(read('tracks',[])[3].name==='bad','damaged items preserved')
    store('draft',{...track,name:'RecoverAlpha'})
    go('log')
    const revive=$('jresume'),picker=$('pick')
    const pending=Journal.library('put',{...track,uid})
    ask('Удалить PrivateAlpha?',()=>{throw Error('obsolete confirmation')})
    scope(b)
    check(picker!==$('pick')&&picker.onchange==null&&$('pick').onchange,'old chooser detached')
    check($('shade').hidden&&!confirmFn&&!document.body.textContent.includes('PrivateAlpha'),'private name retained')
    revive.click()
    await pending
    check(historyRows.length===0&&(await Journal.library()).length===0,'different owner leaked')
    await Journal.library('put',{...track,uid,name:'PrivateBeta'},true)
    check(await Journal.archiveCounts()===2,'archive count across profiles')
    const beta=(await Journal.library())[0]
    check(beta.track.name==='PrivateBeta'&&beta.bin,'profile bin')
    localStorage.setItem(b+'tracks','[bad')
    scope(b)
    check(!Journal.add({...track})&&localStorage.getItem(b+'tracks')==='[bad','malformed journal overwritten')
    $('jraw').click()
    check(calls.pop()?.[1]==='[bad','malformed data unavailable for rescue')
    scope(a)
    check(historyRows.map(t=>t.uid).join()===ids,'migration must be stable')
    check($('jresume')&&(await Journal.library())[0].track.name==='PrivateAlpha','profile data not recovered')
    $('jresume').click()
    check(historyRows[0].name==='RecoverAlpha'&&!localStorage.getItem(a+'draft'),'draft recovery failed')
    localStorage.setItem(b+'tracks',JSON.stringify(Array.from({length:21},()=>track)))
    scope(b)
    check(historyRows.length===21&&read('tracks',[]).length===21,'legacy journal truncated')
    check(!Journal.add({...track})&&Journal.commit(historyRows.slice(1)),'legacy collection above limit cannot shrink')
    await Journal.purge()
    check(await Journal.archiveCounts()===0,'purge must include all profiles')
    for(const k of Object.keys(localStorage))if(k.startsWith(a)||k.startsWith(b))localStorage.removeItem(k)
    // Mixed valid, malformed and skipped inputs. Check the per-file result.
    scope('queue-test.')
    const files=new DataTransfer()
    const text=JSON.stringify({schema:'SkyShelf/1',track})
    for(const [name,data] of [['broken.json','{'],['first.json',text],['skip.json',text]])
      files.items.add(new File([data],name))
    $('jfile').files=files.files
    $('jfile').dispatchEvent(new Event('change'))
    const until=async test=>{
      for(let i=0;i<150;i++){if(test())return;await new Promise(resolve=>setTimeout(resolve,20))}
      throw Error('Не дождались тестовых данных')
    }
    await until(()=>$('jaccept')&&$('jimport').textContent.includes('first.json'))
    $('jaccept').click()
    await until(()=>$('jaccept')&&$('jimport').textContent.includes('skip.json'))
    $('jcancel').click()
    check(historyRows.length===1&&/Ошибка.*сохранён.*пропущен/.test($('jqueue').textContent),'batch outcomes')
    go('media')
    // JPEG with EXIF orientation 6, camera and lens. DNG-like IFD embeds
    // the same JPEG preview. All generated in RAM, without camera data.
    const c=document.createElement('canvas');c.width=48;c.height=20
    const jpg=Uint8Array.from(atob(c.toDataURL('image/jpeg').split(',')[1]),ch=>ch.charCodeAt(0))
    const tiff=tags=>{
      const bytes=new Uint8Array(14+tags.length*12),view=new DataView(bytes.buffer)
      bytes.set([73,73,42,0,8]);view.setUint16(8,tags.length,true)
      tags.forEach(([id,type,count,value],i)=>{
        const k=10+12*i
        view.setUint16(k,id,true);view.setUint16(k+2,type,true)
        view.setUint32(k+4,count,true);view.setUint32(k+8,value,true)
      })
      return bytes
    }
    const tags=tiff([[272,2,3,0x3143],[274,3,1,6],[42036,2,3,0x314c]])
    const app=new Uint8Array([255,225,0,8+tags.length,69,120,105,102,0,0])
    const parts=[jpg.slice(0,2),app,tags,jpg.slice(2)]
    const dt=new DataTransfer()
    dt.items.add(new File(parts,'x.jpg',{type:'image/jpeg'}))
    dt.items.add(new File([tiff([[513,4,1,38],[514,4,1,jpg.length]]),jpg],'x.dng'))
    dt.items.add(new File([jpg],'other.jpg',{type:'image/jpeg'}))
    $('pick').files=dt.files
    $('pick').dispatchEvent(new Event('change'))
    await until(()=>$('jcamera')&&$('photo'))
    check($('photo').width===20&&$('photo').height===48,'EXIF orientation')
    check($('jgroups').textContent.includes('+ DNG')&&$('jgroups').querySelectorAll('button').length===2,'DNG pair')
    $('jcamera').value='C1 · L1'
    $('jcamera').dispatchEvent(new Event('change'))
    check($('jcamera').value&&$('jgroups').querySelectorAll('button').length===1,'camera and lens filter')
    for(const k of Object.keys(localStorage))if(k.startsWith('queue-test.'))localStorage.removeItem(k)
    scope('')
    go('home')
  })
}
