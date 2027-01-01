'use strict'
// The 20 active tracks are the user's explicit sync selection. The local library
// and recycle bin use IndexedDB and are never read by the Hub client.
const Journal=(()=>{
  const C=typeof module==='object'?require('./core.js'):Core
  const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(6)),n=>n.toString(16).padStart(2,'0')).join('')
  const key=k=>typeof scopedKey==='function'?scopedKey(k):k
  const fields=['Время, мс','Широта','Долгота','Высота, м','Скорость, м/с','Батарея, %','Напряжение, В','Температура, °C','Спутники','Подвес, °']
  const headers=C.csv([]).trim().split(',')
  const gap=(rows,i,breaks)=>i>0&&(rows[i][0]-rows[i-1][0]>5000||breaks.has(i))
  const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone
  const stamp=t=>new Date(t).toLocaleString('ru-RU')
  const stampTrack=t=>new Date(t.rows[0][0]).toLocaleString('ru-RU',{timeZone:t.zone||zone()})
  const size=t=>new Blob([JSON.stringify(t)]).size
  const chk=(id,title,v=false)=>`<label><input type="checkbox" id="${id}" ${v?'checked':''}> ${title}</label>`
  const input=(id,title,value='',type='text',more='')=>`<label>${title}<input id="${id}" type="${type}" value="${e(value)}" ${more}></label>`
  const options=(list,v)=>list.map(([id,label])=>`<option value="${e(id)}" ${String(v)===String(id)?'selected':''}>${e(label)}</option>`).join('')
  const select=(id,title,list,v)=>`<label>${title}<select id="${id}">${options(list,v)}</select></label>`
  const button=(id,title,cls='')=>`<button id="${id}" class="${cls}">${title}</button>`
  const error=err=>toast(err.message||'Недостаточно места')
  function valid(t){
    try {
      if(!t||typeof t.name!=='string'||!Array.isArray(t.rows)||!t.rows.length||t.rows.length>3600)return false
      if(t.zone)stampTrack(t)
      if(t.waypoints!=null&&(!Array.isArray(t.waypoints)||t.waypoints.length>500||t.waypoints.some(p=>
        !Array.isArray(p?.coords)||p.coords.length!==2||!C.gps({lat:p.coords[0],lon:p.coords[1]})||typeof p.name!=='string')))return false
      if(['site','tags','note','project','shared','trip'].some(k=>t[k]!=null&&typeof t[k]!=='string'))return false
      if(t.breaks!=null&&(!Array.isArray(t.breaks)||!t.breaks.every(i=>Number.isInteger(i)&&i>0&&i<t.rows.length)))return false
      if(t.marks!=null&&(!Array.isArray(t.marks)||t.marks.some(m=>!m||!Number.isInteger(m.i)||m.i<0||m.i>=t.rows.length||typeof m.text!=='string')))return false
      if(t.uid&&!/^[a-f0-9]{12}$/.test(t.uid))return false
      return t.rows.every((p,i)=>Array.isArray(p)&&p.length===10&&p.every(n=>n===null||Number.isFinite(n))
        &&Number.isSafeInteger(p[0])&&p[0]>=0&&p[0]<=8640000000000000&&(!i||p[0]>t.rows[i-1][0])
        &&((p[1]===null&&p[2]===null)||C.gps({lat:p[1],lon:p[2]})))
    }catch{return false}
  }
  function archiveCounts(){return library('count')}
  function library(action='list',track,bin=false){
    const owner=key('tracks')
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('skyshelf-flights',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('archive',{keyPath:['owner','id']}).createIndex('owner','owner')
      req.onerror=()=>reject(req.error)
      req.onsuccess=()=>{
        const db=req.result
        try{
          const write=action!=='list'&&action!=='count'
          const tx=db.transaction('archive',write?'readwrite':'readonly')
          const s=tx.objectStore('archive')
          const op=action==='count'?s.count():action==='list'?s.index('owner').getAll(owner):
            action==='remove'?s.delete([owner,track.uid]):action==='clear'?s.clear():s.put({owner,id:track.uid,track,bin})
          tx.oncomplete=()=>resolve(op.result)
          tx.onabort=()=>reject(tx.error||Error('Запись в архив прервана'))
        }catch(err){reject(err)}
        finally{db.close()}
      }
    })
  }
  let localPlanner
  function closePlanner(){localPlanner?.destroy();localPlanner=null}
  async function purge(){
    closePlanner()
    volatileDrafts.clear()
    await library('clear')
    await new Promise((resolve,reject)=>{
      const req=indexedDB.deleteDatabase('skyshelf-local-layers')
      req.onsuccess=resolve
      req.onerror=()=>reject(req.error)
      req.onblocked=()=>reject(Error('Закройте карту и повторите очистку'))
    })
  }
  function planner(t){
    if(!window.Planner)return
    const box=document.createElement('details')
    box.className='panel'
    box.innerHTML='<summary>Планы без интернета</summary><small>Планы и подложки сохраняются только на устройстве. Дрон не получает команд.</small><div id="jplanner"></div>'
    $('tracking').appendChild(box)
    box.ontoggle=()=>{
      if(!box.open||localPlanner||!box.isConnected)return
      const g=generation
      localPlanner=window.Planner.mount($('jplanner'),{
        userId:key('tracks'),rows:split(t),overlayName:t.name,routes:read('journalRoutes',[]),offline:true,
        onSave:async(name,points)=>{
          const route={id:uid(),name,points}
          if(g!==generation||!store('journalRoutes',[route,...read('journalRoutes',[])]))throw Error('Не удалось сохранить план')
          return route
        },
        onDelete:async id=>{
          if(g!==generation||!store('journalRoutes',read('journalRoutes',[]).filter(r=>r.id!==id)))throw Error('Не удалось удалить план')
        },
        onExport:text=>{if(g===generation)Sky.save('gpx',text)}
      })
      geoPanel($('jplanner'))
    }
  }
  const wrapLon=x=>((x+180)%360+360)%360-180
  function geoCheck(ok,text='Проверьте формат и координаты карты'){
    if(!ok)throw Error(text)
  }
  function validBounds(b){
    const {north,south,west,east}=b
    geoCheck([north,south,west,east].every(Number.isFinite)&&north<=90&&south>=-90&&north>south&&
      Math.abs(west)<=180&&Math.abs(east)<=180&&east!==west&&Math.abs(east-west)<360)
    return b
  }
  // North-up raster in geographic coordinates. A third point is independent
  // of the fit, so its residual remains meaningful.
  function calibrate(a,b,test){
    for(const p of [a,b,test])geoCheck([p.x,p.y,p.lat,p.lon].every(Number.isFinite)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1&&
      Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180,'Укажите три точки и их координаты')
    geoCheck(Math.abs(b.x-a.x)>.01&&Math.abs(b.y-a.y)>.01,'Разнесите первые две метки по диагонали')
    const w=wrapLon(b.lon-a.lon)/(b.x-a.x),h=(a.lat-b.lat)/(b.y-a.y)
    geoCheck(w>0&&w<180&&h>0,'Проверьте порядок координат и направление на север')
    const lat=y=>a.lat+(a.y-y)*h,lon=x=>wrapLon(a.lon+(x-a.x)*w)
    const error=C.dist([0,test.lat,test.lon],[0,lat(test.y),lon(test.x)])
    return {...validBounds({north:lat(0),south:lat(1),west:lon(0),east:lon(1)}),error}
  }
  function geotiff(buffer){
    geoCheck(buffer.byteLength>=8&&buffer.byteLength<=16*1024*1024)
    const view=new DataView(buffer),le=view.getUint16(0)===0x4949
    const u16=k=>view.getUint16(k,le),u32=k=>view.getUint32(k,le)
    geoCheck((le||u16(0)===0x4d4d)&&u16(2)===42,'Нужен классический TIFF')
    const pos=u32(4),n=u16(pos),fields={}
    geoCheck(n<=512&&pos+2+n*12<=buffer.byteLength)
    for(let i=0;i<n;i++){
      const k=pos+2+i*12,id=u16(k),type=u16(k+2),count=u32(k+4)
      if(![256,257,258,259,262,273,274,277,278,279,284,317,33550,33922,34264,34735].includes(id))continue
      const size=({3:2,4:4,12:8})[type]
      geoCheck(size&&count>0&&count<=16384&&!fields[id])
      const at=count*size<=4?k+8:u32(k+8)
      geoCheck(at+size*count<=buffer.byteLength)
      fields[id]=Array.from({length:count},(_,j)=>size===2?u16(at+j*2):size===4?u32(at+j*4):view.getFloat64(at+j*8,le))
    }
    const get=(key,d)=>fields[key]?.[0]??d
    const W=get(256),H=get(257),keys=fields[34735],geo={}
    geoCheck(W>0&&H>0&&W<=8192&&H<=8192&&W*H<=4000000,'Допустимо до 4 мегапикселей')
    geoCheck(keys&&keys.length>=4+4*keys[3],'Нет каталога GeoTIFF')
    for(let i=4;i<4+4*keys[3];i+=4)if(!keys[i+1]&&keys[i+2]===1)geo[keys[i]]=keys[i+3]
    geoCheck(geo[1024]===2&&geo[2048]===4326&&[1,2].includes(geo[1025]??1)&&
      (geo[2054]??9102)===9102&&!fields[34264]&&fields[33550]?.length>=2&&fields[33922]?.length===6,
      'Нужен WGS84 EPSG 4326 без поворота, с шагом и одной опорной точкой')
    const [dx,dy]=fields[33550],[i,j,,x,y]=fields[33922],shift=geo[1025]===2?.5:0
    const left=x-(i+shift)*dx,north=y+(j+shift)*dy
    geoCheck(dx>0&&dy>0&&dx*W<360&&Math.abs(left)<=540)
    const bounds=validBounds({north,south:north-dy*H,west:wrapLon(left),east:wrapLon(left+dx*W)})
    const bands=get(277,1),rows=get(278,H),starts=fields[273],sizes=fields[279],kind=get(262)
    geoCheck(get(259,1)===1&&get(274,1)===1&&get(284,1)===1&&get(317,1)===1&&
      (bands===3&&kind===2||bands===1&&[0,1].includes(kind))&&fields[258]?.every(n=>n===8)&&
      rows>0&&starts?.length===Math.ceil(H/rows)&&sizes?.length===starts.length,
      'Поддерживаются полосы без сжатия, 8 бит, RGB или серый')
    const pixels=new Uint8ClampedArray(W*H*4)
    let cursor=0
    starts.forEach((offset,index)=>{
      const length=W*Math.min(rows,H-index*rows)*bands
      geoCheck(length===sizes[index]&&offset+length<=buffer.byteLength)
      for(let p=offset;p<offset+length;p+=bands){
        const r=view.getUint8(p),gray=kind===0?255-r:r
        pixels[cursor++]=gray
        pixels[cursor++]=bands===3?view.getUint8(p+1):gray
        pixels[cursor++]=bands===3?view.getUint8(p+2):gray
        pixels[cursor++]=255
      }
    })
    return {bounds,pixels,W,H}
  }
  function layerInfo(data){
    const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))
       &&new Date(s).toISOString().slice(0,10)===s
    geoCheck(date(data.published)&&date(data.expires)&&data.expires>=data.published,'Проверьте даты публикации и окончания действия')
    const url=new URL(data.url)
    geoCheck(url.protocol==='https:'&&!url.username&&!url.password&&url.hostname.length<=90&&
      typeof data.publisher==='string'&&/^[\p{L}\p{N} ._-]{1,60}$/u.test(data.publisher)&&
      /^[a-f0-9]{64}$/.test(data.sha256),'Проверьте издателя, адрес HTTPS и SHA-256')
    let range=data.published+' — '+data.expires
    if(data.validUTC||data.expiresUTC){
      const stamp=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\+00:00$/.test(s)&&Number.isFinite(Date.parse(s))
      geoCheck(stamp(data.issuedUTC)&&stamp(data.validUTC)&&stamp(data.expiresUTC)&&
        data.issuedUTC.startsWith(data.published)&&data.expiresUTC.startsWith(data.expires)&&
        data.validUTC<data.expiresUTC&&data.issuedUTC<data.expiresUTC,'Проверьте период в UTC')
      const display=s=>s.slice(0,16).replace('T',' ')
      range='выпуск '+display(data.issuedUTC)+' · '+display(data.validUTC)+' — '+display(data.expiresUTC)+' UTC'
    }
    return {bounds:validBounds(data),label:data.publisher+' · '+url.hostname+' · '+range}
  }

  // Read an ordinary SQLite rowid table one page at a time. No SQL execution.
  // Follow the overflow chain only for the tile the user is viewing.
  async function* tileReader(file){
    const fail='Поддерживается MBTiles с таблицей tiles и изображениями PNG или JPEG'
    const header=new Uint8Array(await file.slice(0,100).arrayBuffer())
    geoCheck(new TextDecoder().decode(header.subarray(0,16))==='SQLite format 3\0',fail)
    const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
    const raw=view(header).getUint16(16),size=raw===1?65536:raw,usable=size-header[20]
    geoCheck(size>=512&&size<=65536&&!(size&(size-1))&&usable>=480&&view(header).getUint32(56)===1,fail)
    async function page(index){
      geoCheck(index>=1&&index*size<=file.size,fail)
      const b=new Uint8Array(await file.slice((index-1)*size,index*size).arrayBuffer())
      geoCheck(b.length===size,fail)
      return b
    }
    function variable(b,state){
      let val=0
      for(let i=0;i<9;i++){
        const x=b[state.pos++]
        geoCheck(x!=null,fail)
        val=val*(i===8?256:128)+(i===8?x:x&127)
        if(x<128||i===8)return val
      }
    }
    function record(b){
      const state={pos:0},end=variable(b,state)
      let start=end
      geoCheck(end<=b.length&&end<=256,fail)
      const values=[]
      while(state.pos<end){
        const tag=variable(b,state)
        const width=tag<12?[0,1,2,3,4,6,8,8,0,0,0,0][tag]:Math.floor((tag-12)/2)
        geoCheck(start+width<=b.length,fail)
        const part=b.subarray(start,start+width)
        if(tag>=12)values.push(tag%2?new TextDecoder().decode(part):part)
        else if(tag===0)values.push(null)
        else if(tag===8||tag===9)values.push(tag-8)
        else {
          geoCheck(tag<=6,fail)
          values.push(part.reduce((v,byte)=>v*256+byte,part[0]>=128?-1:0))
        }
        start+=width
      }
      return values
    }
    async function* rows(index,parents=[]){
      geoCheck(parents.length<16&&!parents.includes(index),fail)
      const b=await page(index),v=view(b),off=index===1?100:0
      const inner=b[off]===5,n=v.getUint16(off+3)
      geoCheck((inner||b[off]===13)&&n*2<=usable,fail)
      for(let i=0;i<n;i++){
        const at=v.getUint16(off+(inner?12:8)+i*2)
        if(inner){yield* rows(v.getUint32(at),[...parents,index]);continue}
        const ptr={pos:at},length=variable(b,ptr)
        variable(b,ptr)
        geoCheck(length>0&&length<=2*1024*1024,fail)
        const max=usable-35,min=Math.floor((usable-12)*32/255)-23
        const part=min+(length-min)%(usable-4)
        let count=length<=max?length:part<=max?part:min
        geoCheck(ptr.pos+count<=usable,fail)
        const data=new Uint8Array(length)
        data.set(b.subarray(ptr.pos,ptr.pos+count))
        if(count<length){
          let next=v.getUint32(ptr.pos+count)
          const seen=new Set()
          while(count<length){
            geoCheck(!seen.has(next),fail);seen.add(next)
            const extra=await page(next),take=Math.min(length-count,usable-4)
            data.set(extra.subarray(4,4+take),count);count+=take
            next=view(extra).getUint32(0)
          }
          geoCheck(!next,fail)
        }
        yield record(data)
      }
      if(inner)yield* rows(v.getUint32(off+8),[...parents,index])
    }
    let root,entries=0
    for await(const [type,name,,index] of rows(1)){
      geoCheck(++entries<128,fail)
      if(name==='tiles'&&type==='table'){root=index;break}
    }
    geoCheck(root>1,fail)
    for await(const [z,x,tms,bytes] of rows(root)){
      const n=2**z
      geoCheck([z,x,tms].every(Number.isInteger)&&z>=0&&z<=24&&x>=0&&x<n&&tms>=0&&tms<n&&
        bytes instanceof Uint8Array&&(bytes[0]===137&&bytes[1]===80||bytes[0]===255&&bytes[1]===216),fail)
      const lat=k=>Math.atan(Math.sinh((2*k/n-1)*Math.PI))*180/Math.PI
      yield {z,x,tms,bytes,bounds:{north:lat(tms+1),south:lat(tms),west:x/n*360-180,east:(x+1)/n*360-180}}
    }
  }

  function geoPanel(host){
    const q=k=>host.querySelector('[data-sp="'+k+'"]')
    const box=document.createElement('details')
    host.querySelector('.sp-bounds').before(box)
    box.innerHTML='<summary>Привязка и справочные слои</summary><p>Для PNG, JPEG или WebP выберите изображение выше. Поставьте на нём две метки по диагонали и третью для проверки. Укажите широту и долготу всех трёх.</p>'+
      '<canvas id="jrefmap" hidden></canvas><div class="jfields">'+
      [1,2,3].map(i=>'<div>'+button('jpt'+i,i===3?'Контроль':'Опора '+i)+input('jplat'+i,'Широта')+input('jplon'+i,'Долгота')+'</div>').join('')+
      '</div>'+button('jcalibrate','Рассчитать границы')+
      '<p>Или откройте GeoTIFF WGS84 до 16 МБ либо растровый MBTiles. Используется один фрагмент за раз.</p>'+
      '<input type="file" accept="*/*" id="jgeofile">'+button('jtile','Следующий фрагмент')+
      '<p>Для справочного слоя выберите изображение выше и паспорт JSON с издателем и датами. Проверьте адрес у издателя. Происхождение данных автоматически не подтверждается.</p>'+
      '<input type="file" accept="*/*" id="jpassport"><p role="status" id="jgeoout"></p>'
    const canvas=$('jrefmap'),ctx=canvas.getContext('2d'),status=$('jgeoout')
    const age=document.createElement('small')
    q('map-title').after(age)
    function checkAge(){
      const dates=q('map-title').textContent.match(/(\d{4}-\d\d-\d\d) — (\d{4}-\d\d-\d\d)/)
      const today=new Date().toISOString().slice(0,10)
      age.textContent=!dates?'':today<dates[1]?'Ещё не действует':today>dates[2]?'Срок истёк':'В пределах указанного срока'
    }
    const observer=new MutationObserver(checkAge)
    observer.observe(q('map-title'),{childList:true})
    const old=localPlanner.destroy
    localPlanner.destroy=()=>{observer.disconnect();old()}
    let points=[],active=0,base,tiles,ticket=0
    const out=text=>{status.textContent=text}
    const run=fn=>async()=>{
      const id=++ticket
      try{await fn(id)}catch(err){if(host.isConnected&&ticket===id)out(err.message)}
    }
    function fill(bounds){
      for(const key of ['north','south','west','east'])q(key).value=Number(bounds[key].toFixed(10))
    }
    function paint(){
      ctx.putImageData(base,0,0)
      points.forEach((p,i)=>{
        const x=p.x*canvas.width,y=p.y*canvas.height
        ctx.beginPath();ctx.arc(x,y,12,0,2*Math.PI)
        ctx.fillStyle=i===2?'#ffbc76':'#67efc7';ctx.fill()
        ctx.strokeStyle='black';ctx.stroke()
        ctx.fillStyle='black';ctx.font='16px system-ui';ctx.fillText(i+1,x-5,y+5)
      })
    }
    $('jtile').disabled=true
    q('raster').onchange=run(async id=>{
      points=[];active=0;base=null;canvas.hidden=true
      const file=q('raster').files[0]
      geoCheck(file&&file.size<=12*1024*1024,'Сначала выберите изображение до 12 МБ')
      const bitmap=await createImageBitmap(file)
      try{
        if(ticket!==id||!host.isConnected)return
        const scale=Math.min(1,960/Math.max(bitmap.width,bitmap.height))
        canvas.width=Math.max(1,bitmap.width*scale);canvas.height=Math.max(1,bitmap.height*scale)
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);base=ctx.getImageData(0,0,canvas.width,canvas.height)
        canvas.hidden=false;out('Поставьте метку 1')
      }finally{bitmap.close()}
    })
    canvas.onclick=ev=>{
      const rect=canvas.getBoundingClientRect()
      points[active]={x:(ev.clientX-rect.left)/rect.width,y:(ev.clientY-rect.top)/rect.height}
      paint();active=(active+1)%3;out(points.filter(Boolean).length===3?'Введите координаты меток':'Поставьте метку '+(active+1))
    }
    for(let i=1;i<=3;i++)$('jpt'+i).onclick=()=>{active=i-1;out('Поставьте метку '+i)}
    $('jcalibrate').onclick=run(()=>{
      const read=id=>$(id).value.trim()?Number($(id).value.trim().replace(',','.')):NaN
      const result=calibrate(...[1,2,3].map(i=>({...points[i-1],lat:read('jplat'+i),lon:read('jplon'+i)})))
      fill(result);out('Погрешность контрольной метки · '+num(result.error,1,' м')+'. Проверьте границы и нажмите «Применить».')
    })
    async function apply(file,bounds,id){
      if(ticket!==id||!host.isConnected)return
      const transfer=new DataTransfer()
      transfer.items.add(file)
      q('raster').files=transfer.files
      fill(bounds);canvas.hidden=true;base=null;points=[];q('captured').value=''
      await q('load').onclick()
      if(ticket===id&&host.isConnected)out(q('notice').textContent)
    }
    async function applyCanvas(c,name,bounds,id){
      const png=await new Promise(resolve=>c.toBlob(resolve,'image/png'))
      geoCheck(png&&png.size<=12*1024*1024,'Слишком большое изображение')
      await apply(new File([png],name+'.png',{type:'image/png'}),bounds,id)
    }
    async function tile(id){
      const current=tiles
      const item=await current.next()
      if(!host.isConnected||ticket!==id)return
      if(item.done){$('jtile').disabled=true;out('Набор просмотрен');return}
      const {bytes,z,x,tms,bounds}=item.value
      const image=await createImageBitmap(new Blob([bytes]))
      try{
        geoCheck(image.width<=2048&&image.height<=2048,'Фрагмент больше 2048 пикселей')
        const c=document.createElement('canvas'),ctx=c.getContext('2d')
        c.width=image.width;c.height=image.height
        // Convert each row from spherical Mercator to geographic latitude.
        for(let y=0;y<c.height;y++){
          const lat=bounds.north-(y+.5)/c.height*(bounds.north-bounds.south)
          const merc=(Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI+1)*2**z/2
          const row=Math.min(c.height-1,Math.max(0,Math.floor((tms+1-merc)*c.height)))
          ctx.drawImage(image,0,row,c.width,1,0,y,c.width,1)
        }
        // The planner uses west==east for empty spans.
        if(z===0)bounds.east=179.999999999
        await applyCanvas(c,'TMS '+z+' · '+x+' · '+tms,bounds,id)
      }finally{image.close()}
    }
    $('jtile').onclick=run(tile)
    $('jgeofile').onchange=run(async id=>{
      const f=$('jgeofile').files[0];$('jgeofile').value=''
      if(!f)return
      $('jtile').disabled=true;tiles=null
      if(/\.mbtiles$/i.test(f.name)){
        tiles=tileReader(f);$('jtile').disabled=false;return tile(id)
      }
      geoCheck(f.size<=16*1024*1024,'GeoTIFF до 16 МБ')
      const {W,H,bounds,pixels}=geotiff(await f.arrayBuffer())
      const c=document.createElement('canvas')
      c.width=W;c.height=H;c.getContext('2d').putImageData(new ImageData(pixels,W,H),0,0)
      await applyCanvas(c,f.name,bounds,id)
    })
    $('jpassport').onchange=run(async id=>{
      const descriptor=$('jpassport').files[0],file=q('raster').files[0]
      $('jpassport').value=''
      geoCheck(descriptor&&descriptor.size<=16384&&file&&file.size<=12*1024*1024,'Выберите изображение, затем паспорт до 16 КБ')
      const data=JSON.parse(await descriptor.text()),meta=layerInfo(data)
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))
      geoCheck(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')===data.sha256,'Изображение не соответствует паспорту')
      await apply(new File([file],meta.label,{type:file.type}),meta.bounds,id)
    })
  }

  const volatileDrafts=new Map()
  let batch=null,damaged=[],generation=0,failed=null,timer,malformed=false
  // The active profile changes on explicit login and on session expiry.
  // A late file chooser or database callback must never mutate its successor.
  function loadActive(){
    let raw
    try{
      raw=JSON.parse(localStorage.getItem(key('tracks'))??'[]')
      if(!Array.isArray(raw))throw Error('Нет массива полётов')
      malformed=false
    }catch{malformed=true;raw=[]}
    damaged=[];historyRows=[]
    const ids=new Set()
    let migrated=false
    for(const t of raw){
      if(!valid(t)){damaged.push(t);continue}
      if(!t.uid||ids.has(t.uid)){t.uid=uid();migrated=true}
      ids.add(t.uid);historyRows.push(t)
    }
    // Never truncate a legacy collection, even if it exceeds the active limit.
    if(migrated&&!store('tracks',historyRows.concat(damaged)))
      toast('Не удалось обновить номера. Исходный журнал оставлен на устройстве')
  }
  function rescueMalformed(){
    if(!malformed)return
    const g=generation
    $('jdraft').insertAdjacentHTML('beforeend','<div class="panel"><h3>Не удалось прочитать журнал</h3>'+
      '<p>Исходные данные на устройстве защищены от замены. Сначала сохраните их для восстановления.</p>'+
      button('jraw','Сохранить исходный текст')+button('jresetRaw','Начать новый журнал','danger')+'</div>')
    $('jraw').onclick=()=>{if(g===generation)Sky.save('txt',localStorage.getItem(key('tracks'))||'')}
    $('jresetRaw').onclick=()=>ask('Удалить повреждённый журнал этого профиля? Сначала сохраните исходный текст.',()=>{
      if(g===generation&&store('tracks',[])){loadActive();journal()}
    })
  }
  function switchProfile(){
    closePlanner()
    batch=null
    generation++
    clearInterval(timer)
    failed=volatileDrafts.get(key('draft'))||null
    loadActive()
    window.clipInfo=null
    // Detach the input itself so a delayed chooser result belongs only to
    // the old element. A held FileList must not survive a profile change.
    const picker=$('pick'),next=picker.cloneNode(false)
    next.onchange=picker.onchange
    picker.value='';picker.onchange=null
    picker.replaceWith(next)
    $('preview').querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src')})
    $('toast').textContent='';$('toast').hidden=true
    $('dialog').textContent=''
    $('shade').hidden=true;confirmFn=null
    viewing=-1
    $('tracks').replaceChildren()
    $('tracking').replaceChildren()
    $('preview').replaceChildren()
    $('edit').hidden=true
    $('album').replaceChildren()
    $('mediaNote').replaceChildren()
    media.forEach(f=>URL.revokeObjectURL(f.url))
    media=[];image=null;fileIndex=-1
    if(page==='log')journal()
  }
  function commit(next){
    if(malformed){toast('Сначала восстановите повреждённый журнал');return false}
    if(next.length>20&&next.length>=historyRows.length){toast('Перенесите часть выездов в местный архив. В активном списке до 20 записей');return false}
    if(!store('tracks',next.concat(damaged)))return false
    historyRows=next
    return true
  }
  function add(track){
    if(record||!valid(track))return false
    if(!track.uid)track.uid=uid()
    if(historyRows.some(t=>t.uid===track.uid)){toast('Такая запись уже открыта');return false}
    if(!commit([track,...historyRows]))return false
    viewing=0
    return true
  }
  function beginTrack(){
    if(malformed||failed||localStorage.getItem(key('draft'))!=null){toast('Сначала разберите черновик в журнале');go('log');return}
    const name=link.model||'Устройство DJI'
    record={uid:uid(),name,model:name,rows:[],elapsed:[],breaks:[],source:'Телеметрия',zone:zone(),
      version:'1.2.0 · '+(link.family||'DJI'),start:Date.now(),zero:performance.now(),savedAt:0}
    viewing=-1;sample();dashboard();journal()
  }
  function sample(){
    if(!record||!link.connected||record.paused)return
    const r=record, n=r.rows.length,elapsed=Math.round(performance.now()-r.zero)
    if(n&&elapsed-r.elapsed[n-1]<950)return
    const now=Date.now(),drift=now-(r.start+elapsed)
    if(n&&(r.resume||Math.abs(drift-(r.drift||0))>2500))r.breaks.push(n)
    r.drift=drift;r.resume=false
    r.elapsed.push(elapsed)
    r.rows.push(C.point(link,r.start+elapsed))
    if(n===0||(n+1)%10===0){
      r.savedAt=elapsed
      if(!store('draft',r))return stop('Мало места')
    }
    if(n+1>=3600)return stop('Лимит в 3600 точек')
    if(page==='log'&&$('summary')){
      summary(r)
      live(r)
    }
  }
  function live(r){
    if(!$('jlive'))return
    const left=3600-r.rows.length
    $('jlive').textContent=(r.paused?'Пауза · ':'')+'Черновик сохранён '+Math.floor((performance.now()-r.zero-r.savedAt)/1000)+' с назад · осталось '+left+' точек'
    $('jlive').className=left<=100?'jwarn':''
  }
  function stop(reason='Вручную'){
    if(!record)return
    const t=record
    record=null
    t.reason=reason
    store('draft',t)
    if(add(t)){
      localStorage.removeItem(key('draft'))
      toast('Запись сохранена · '+reason)
    }else{
      failed=t;volatileDrafts.set(key('draft'),t);viewing=-1
      toast('Запись не сохранена в журнал. Выгрузите черновик перед выходом')
    }
    if(page==='log')journal()
    if(page==='home')dashboard()
  }
  function draft(){
    const t=failed||read('draft',null)
    if(!t&&localStorage.getItem(key('draft'))==null)return
    const box=$('jdraft')
    const ok=valid(t)
    box.innerHTML=`<div class="panel"><h3>${ok?'Незавершённая запись':'Повреждённый черновик'}</h3>
      ${ok?`<p>${e(t.name)} · ${t.rows.length} точек</p>${[t.rows[0],t.rows[t.rows.length-1]].map(p=>`<small>${stamp(p[0])} · ${num(p[1],6)}, ${num(p[2],6)}</small>`).join('')}
      ${button('jresume','Сохранить')}${button('jrescue','Выгрузить CSV')}` : ''}
      ${button('jdrop','Убрать','text')}</div>`
    const g=generation
    const clear=()=>{
      if(g!==generation)return
      localStorage.removeItem(key('draft'));volatileDrafts.delete(key('draft'));failed=null;journal()
    }
    if(ok){
      $('jresume').onclick=()=>{
        if(g!==generation||!box.isConnected)return
        if(t.uid&&historyRows.some(item=>item.uid===t.uid&&JSON.stringify(item.rows)===JSON.stringify(t.rows)))clear()
        else if(add({...t,reason:t.reason||'Восстановлено'}))clear()
      }
      $('jrescue').onclick=()=>Sky.save('csv',C.csv(t.rows))
    }
    $('jdrop').onclick=()=>ask('Удалить черновик «'+(ok?t.name:'Повреждённая запись')+'» без восстановления?',clear)
  }
  function remove(i,bin=true){
    const t=historyRows[i]
    if(!t||record)return
    if(t.pin&&bin)return toast('Сначала снимите закрепление записи')
    const g=generation
    library('put',t,bin).then(()=>{
      if(g!==generation||record||!historyRows.includes(t))return
      if(commit(historyRows.filter(a=>a!==t))){viewing=-1;journal()}
    }).catch(error)
  }
  async function showLibrary(){
    const host=$('jarchive'),g=generation
    if(!host)return
    try{
      const items=await library()
      if(!host.isConnected||g!==generation)return
      host.innerHTML=items.length?'':'<small>Архив и корзина пусты</small>'
      for(const {track:t,bin} of items){
        if(!valid(t)){host.insertAdjacentHTML('beforeend','<p>Повреждённая запись</p>');continue}
        const el=document.createElement('div')
        el.innerHTML=`<p>${bin?'Корзина':'Архив'} · ${e(t.name)} · ${stampTrack(t)}</p><button>Вернуть в журнал</button> <button class="text">Удалить навсегда</button>`
        el.firstElementChild.nextElementSibling.onclick=()=>{
          if(g===generation&&host.isConnected&&add(t)){library('remove',t).catch(error);journal();window.scrollTo(0,0)}
        }
        el.lastElementChild.disabled=!!t.pin
        el.lastElementChild.onclick=()=>ask('Удалить «'+t.name+'» навсегда?',()=>{
          if(host.isConnected)library('remove',t).then(()=>el.remove()).catch(error)
        })
        host.appendChild(el)
      }
    }catch(err){if(host.isConnected)error(err)}
  }

  const day=t=>new Date(t.rows[0][0]).toLocaleDateString('sv-SE',{timeZone:t.zone||zone()})
  const group=k=>[...new Set(historyRows.map(t=>t[k]).filter(Boolean))].sort().map(s=>[s,s])
  function metadata(t){
    const suggestions=(id,k,title)=>input(id,title,t[k]||'','text','list="'+id+'List" maxlength="100"')+
      '<datalist id="'+id+'List">'+options(group(k))+'</datalist>'
    $('jmeta').innerHTML='<summary>Название, проект и метки</summary><div class="jfields">'+
      input('jname','Заголовок',t.name,'text','maxlength="100"')+suggestions('jsite','site','Объект съёмки')+
      suggestions('jproject','project','Проект')+suggestions('jtrip','trip','Общий выезд')+
      input('jtags','Метки через запятую',t.tags||'')+
      input('jnote','Заметка',t.note||'')+input('jshared','Общая заметка выезда',t.shared||'')+
      chk('jpin','Закрепить и защитить',t.pin)+chk('jbench','Наземный тест',t.bench)+'</div>'+
      button('jedit','Сохранить изменения','action')+button('jshelve','Перенести в архив')+
      '<small>Названия, заметки и метки хранятся локально. На сервер передаётся название при отправке записи.</small>'
    $('jtrip').onchange=()=>{$('jshared').value=historyRows.find(a=>a.trip===$('jtrip').value)?.shared||''}
    $('jshelve').onclick=()=>remove(viewing,false)
    $('jedit').onclick=()=>{
      const t2={...t,pin:$('jpin').checked,bench:$('jbench').checked}
      for(const k of ['name','project','site','tags','note','trip','shared'])t2[k]=$('j'+k).value.trim().slice(0,500)
      if(!t2.name)return window.deskInvalid('jname','Укажите заголовок')
      const next=historyRows.map(a=>a===t?t2:t2.trip&&t2.trip===a.trip?{...a,shared:t2.shared}:a)
      if(commit(next)){journal();toast('Изменения сохранены')}
    }
  }
  const median=values=>{
    const a=values.slice().sort((a,b)=>a-b),n=a.length
    return n?(a[(n-1)>>1]+a[n>>1])/2:null
  }
  function estimate(){
    try{
      let used=0
      for(let i=0;i<localStorage.length;i++){
        const k=localStorage.key(i)
        used+=k.length+localStorage.getItem(k).length
      }
      // Conservative UTF-16 quota and allowance for both a draft and its copy.
      return Math.max(0,Math.min(3600,Math.floor((2500000-used-4096)/512)))
    }catch{return 0}
  }
  // Only the current file is read. A failed conversion never discards
  // the rest of the selection or silently accepts another file's mapping.
  function updateBatch(){
    const host=$('jqueue'),q=batch
    if(!host||!q)return
    host.innerHTML='<div class="panel"><h3>Импорт · '+q.index+' из '+q.files.length+'</h3>'+
      q.files.map((f,i)=>'<small>'+e(f.name)+' · '+e(q.results[i]||(i===q.index?'проверка':'ожидает'))+'</small>').join('')+
      button('jendQueue',q.index===q.files.length?'Закрыть итоги':'Остановить очередь','text')+'</div>'
    $('jendQueue').onclick=()=>{batch=null;host.replaceChildren();$('jimport').replaceChildren()}
    if(q.busy||q.index>=q.files.length)return
    const f=q.files[q.index]
    q.busy=true
    const readToken=q.readToken={}
    function finish(result){
      if(q!==batch||q.readToken!==readToken||!host.isConnected)return
      q.results.push(result);q.index++;q.busy=false
      $('jimport').replaceChildren()
      if(result==='сохранён')journal()
      else updateBatch()
    }
    Promise.resolve().then(()=>{
      if(f.size>4*1024*1024)throw Error('Превышен предел 4 МБ')
      return f.text()
    }).then(text=>{
      if(q!==batch||q.readToken!==readToken)return
      if(!host.isConnected){q.busy=false;updateBatch();return}
      preview(text,f.name,finish)
    }).catch(err=>finish('Ошибка · '+err.message))
  }
  function list(){
    $('tracks').innerHTML='<div id="jdraft"></div><h2>Мои записи · '+historyRows.length+'</h2>'+
      (damaged.length?'<p class="jwarn">Повреждённых записей · '+damaged.length+'. Они сохранены отдельно</p>':'')+
      '<small>Оценка места для новой записи · до '+(historyRows.length===20?0:estimate())+' с при 1 Гц. Реальная квота зависит от устройства.</small>'+
      '<div class="actions">'+btn('import','Открыть CSV, GPX, JSON или NMEA')+
      (current()!==demo?btn('show','Учебный пример',-1,'text'):'')+'</div>'+
      '<small>Можно выбрать до 12 файлов сразу. Проверьте каждый перед сохранением.</small><input id="jfile" multiple type="file" accept="*/*" hidden><div id="jqueue"></div><div id="jimport"></div>'+
      '<details class="panel"><summary>Архив и корзина на устройстве</summary><p>Активные записи можно отправить на сервер вручную. Архив остаётся на устройстве. Для просмотра верните запись в активный список.</p><div id="jarchive"></div></details>'+
      '<details class="panel"><summary>Добавить выезд вручную</summary><div class="jfields">'+
      input('jmanualName','Название')+input('jmanualTime','Местное время','','datetime-local')+input('jmanualNote','Заметка')+
      '</div>'+button('jmanual','Добавить без датчиков')+'</details>'+
      (historyRows.length?'<details class="panel" id="jfilters"><summary>Поиск и сводка</summary><div class="jfields">'+
      input('jquery','Поиск по тексту')+
      select('jfolder','Проект',[['','Все'],...group('project')])+
      select('jtag','Метка',[['','Все'],...[...new Set(historyRows.flatMap(tags))].map(s=>[s,s])])+
      select('jsession','Выезд',[['','Все'],...group('trip')])+
      select('jmissing','Нет показаний',[['','Все'],['1','GPS'],['6','Напряжение']])+
      input('jfrom','От','','date')+input('jto','До','','date')+
      input('jlat','Широта центра','','text','inputmode="decimal"')+input('jlon','Долгота центра','','text','inputmode="decimal"')+input('jradius','Радиус в км','','text','inputmode="decimal"')+
      chk('jown','Без импорта')+chk('jhide','Скрыть тесты')+chk('jbytes','Крупные сверху')+
      '</div><div id="jtotals"></div></details><div id="jlist"></div>':
      '<p>Здесь появятся ваши полёты. Закрытые форматы журналов DJI не поддерживаются.</p>')
    draft();rescueMalformed()
    const g=generation
    if(batch){batch.busy=false;updateBatch()}
    $('jfile').onchange=async ev=>{
      if(g!==generation||!ev.target.isConnected)return
      const files=Array.from(ev.target.files),f=files[0];ev.target.value=''
      if(!f)return
      if(files.length>12)return toast('Выберите до 12 файлов')
      $('jqueue').replaceChildren();$('jimport').replaceChildren()
      batch=files.length>1?{files,index:0,results:[]}:null
      if(batch)return updateBatch()
      if(f.size>4*1024*1024)return toast('Откройте текстовый файл до 4 МБ')
      try{
        const text=await f.text()
        if(g===generation&&ev.target.isConnected)preview(text,f.name)
      }catch(err){if(g===generation)error(err)}
    }
    $('jarchive').parentElement.ontoggle=ev=>{if(ev.target.open)showLibrary()}
    $('jmanual').onclick=()=>{
      const tm=new Date($('jmanualTime').value).getTime(),name=$('jmanualName').value.trim()
      if(!name)return window.deskInvalid('jmanualName','Укажите название')
      if(!Number.isFinite(tm)||tm<0)return window.deskInvalid('jmanualTime','Укажите время после 1970 года')
      if(add({name,source:'Вручную',zone:zone(),note:$('jmanualNote').value.trim(),rows:[C.point({},tm)]}))journal()
    }
    if(historyRows.length){
      $('tracks').insertAdjacentHTML('beforeend','<details class="panel"><summary>Архив ZIP с оглавлением</summary>'+
        historyRows.map((t,i)=>chk('jzip'+i,e(t.name))).join('')+button('jzipSave','Выгрузить выбранные записи')+'</details>')
      $('jzipSave').onclick=archiveSelected
    }
    if($('jfilters')){
      $('jfilters').oninput=filter;filter()
      $('tracks').insertAdjacentHTML('beforeend',button('jbulk','В корзину все незакреплённые','text'))
      $('jbulk').onclick=()=>{
        const a=historyRows.filter(t=>!t.pin),g=generation
        if(!a.length)return toast('Все записи закреплены')
        ask('Перенести в корзину незакреплённые записи · '+a.length+'?\n'+a.map(t=>'• '+t.name).join('\n'),async()=>{
          try{
            await Promise.all(a.map(t=>library('put',t,true)))
            if(g===generation&&!record&&commit(historyRows.filter(t=>!a.includes(t)))){
              viewing=-1;journal()
            }
          }catch(err){error(err)}
        })
      }
    }
  }
  function tags(t){return (t.tags||'').split(',').map(a=>a.trim()).filter(Boolean)}
  function filter(){
    const q=$('jquery').value.toLowerCase(),k=$('jmissing').value
    const days=new Map(),models=new Map()
    const coordinateIds=['jlat','jlon','jradius']
    const [lat,lon,r]=coordinateIds.map((id,i)=>{
      const field=$(id),s=field.value.trim().replace(',','.')
      const ok=/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s)&&Number.isFinite(+s)&&(i===2?+s>0:Math.abs(+s)<=[90,180][i])
      field.setAttribute('aria-invalid',String(!!s&&!ok))
      return ok?+s:NaN
    })
    const invalid=coordinateIds.some(id=>$(id).getAttribute('aria-invalid')==='true')
    const rows=historyRows.map((t,i)=>({t,i,bytes:size(t),date:day(t)})).filter(({t,date})=>{
      if(invalid)return false
      if(q&&![t.name,t.site,t.note,t.shared,t.tags,t.model,t.uid].join(' ').toLowerCase().includes(q))return false
      if($('jfrom').value>date||($('jto').value&&date>$('jto').value))return false
      if($('jfolder').value&&t.project!==$('jfolder').value||$('jsession').value&&t.trip!==$('jsession').value)return false
      if($('jtag').value&&!tags(t).includes($('jtag').value))return false
      if($('jown').checked&&t.source!=='Телеметрия'&&t.source!=='Вручную'||$('jhide').checked&&t.bench)return false
      if(k&&t.rows.some(p=>p[k]!==null))return false
      if(Number.isFinite(r)){
        const first=t.rows.find(p=>p[1]!=null)
        if(!first||!Number.isFinite(lat+lon)||C.dist([0,lat,lon],first)>r*1000)return false
      }
      return true
    }).sort((a,b)=>Number(!!b.t.pin)-Number(!!a.t.pin)||($('jbytes').checked?b.bytes-a.bytes:b.date.localeCompare(a.date)))
    const shapes=new Map()
    let last=''
    $('jlist').innerHTML=rows.map(({t,i,bytes,date})=>{
      const st=analyse(t),model=t.model||'Без модели'
      if(!days.has(date))days.set(date,[0,0])
      const dayTotal=days.get(date);dayTotal[0]++;dayTotal[1]+=st.duration
      if(!models.has(model))models.set(model,[])
      if(t.rows.some(p=>p[1]!=null))models.get(model).push(st.path)
      const hash=JSON.stringify(t.rows),same=shapes.get(hash)
      shapes.set(hash,t)
      const label=last===date||$('jbytes').checked?'':'<h3>'+date+'</h3>'
      last=date
      const detail=[t.note,t.shared,t.site,t.tags].filter(Boolean).join(' · ')
      const at=detail.toLowerCase().indexOf(q)
      const info=q&&at>=0?e(detail.slice(Math.max(0,at-25),at))+'<mark>'+e(detail.slice(at,at+q.length))+'</mark>'+e(detail.slice(at+q.length,at+q.length+25)):e(detail.slice(0,65))
      return label+'<button class="jline" data-act="show" data-id="'+i+'"><canvas width="720" height="322" id="jpic'+i+'"></canvas><span>'+
        (t.pin?'★ ':'')+e(t.name)+'<small>'+e(t.source||'Ранее')+' · '+stampTrack(t)+' · '+num(st.path,0,' м')+
        ' · '+Math.ceil(bytes/1024)+' КБ<br>'+info+(same?'<br>Совпадение · '+e(t.model||t.name)+' и '+e(same.model||same.name)+' · '+stampTrack(same)+' · '+num(analyse(same).path,0,' м'):'')+'</small></span></button>'
    }).join('')||'<p>'+(invalid?'Проверьте координаты и положительный радиус. Допустимы точка и запятая.':'По этим условиям записей нет')+'</p>'+button('jresetFilter','Сбросить фильтры')
    if($('jresetFilter'))$('jresetFilter').onclick=()=>{
      for(const f of $('jfilters').querySelectorAll('input,select')){
        if(f.type==='checkbox')f.checked=false
        else f.value=''
      }
      filter()
    }
    rows.forEach(({t,i})=>plot(split(t),$('jpic'+i)))
    $('jtotals').innerHTML=[...days].map(([d,[n,s]])=>'<small>'+d+' · '+n+' записей · '+num(s,1,' с')+'</small>').join('')+
      [...models].filter(([,a])=>a.length).map(([m,a])=>'<small>'+e(m)+' · медиана '+num(median(a),0,' м')+' · '+num(Math.min(...a),0,' м')+'–'+num(Math.max(...a),0,' м')+'</small>').join('')
  }
  function split(t){
    const breaks=new Set(t.breaks)
    return t.rows.flatMap((p,i)=>gap(t.rows,i,breaks)?[[p[0],null,null],p]:[p])
  }
  function slice(t,a,b){
    const u={...t,rows:t.rows.slice(a,b+1),uid:uid(),parent:t.uid,name:t.name+' · фрагмент'}
    for(const k of ['elapsed','elevation','course'])if(Array.isArray(t[k]))u[k]=t[k].slice(a,b+1)
    u.breaks=(t.breaks||[]).filter(i=>i>a&&i<=b).map(i=>i-a)
    u.marks=(t.marks||[]).filter(m=>m.i>=a&&m.i<=b).map(m=>({...m,i:m.i-a}))
    return u
  }
  // GPS coverage counts only intervals with valid coordinates at both ends.
  function analyse(t,threshold=60,sats=8,noise=1,windowSec=5){
    const {rows}=t,n=rows.length,breaks=new Set(t.breaks)
    const duration=(rows[n-1][0]-rows[0][0])/1000
    const intervals=[0,0,0,0],stages=[0,0,0],jumps=[],cross=[],missing=[],gpsSpeed=[null],vertical=[null],distance=[0]
    const valid=rows.filter(p=>p[1]!=null),origin=valid[0],anchor=rows[0][3]
    let known=0,raw=0,path=0,path3d=0,up=0,down=0,low=0,farthest=null,max=-1,baseline=anchor,w=0
    for(let i=0;i<n;i++){
      const p=rows[i],prev=rows[i-1]
      if(p[1]!=null){
        const radius=C.dist(p,origin)
        if(radius>max){max=radius;farthest=i}
      }
      if(!i)continue
      const dt=(p[0]-prev[0])/1000,d=C.dist(prev,p),jump=gap(rows,i,breaks)
      intervals[dt<=1?0:dt<=2?1:dt<=5?2:3]++
      if(!jump&&prev[8]!=null&&prev[8]<sats)low+=dt
      gpsSpeed.push(null)
      if(!jump&&p[1]!=null&&prev[1]!=null){
        known+=dt;raw+=d
        gpsSpeed[i]=d/dt
        if(d/dt>threshold)jumps.push(i)
        else{
          path+=d
          path3d+=p[3]!=null&&prev[3]!=null?Math.hypot(d,p[3]-prev[3]):d
        }
      }else missing.push([i,dt])
      distance.push(path)
      let v=null
      if(jump||prev[3]==null||p[3]==null){baseline=p[3];w=i}
      else{
        while(w<i-1&&p[0]-rows[w][0]>windowSec*1000)w++
        v=(p[3]-rows[w][3])*1000/(p[0]-rows[w][0])
        stages[v>0.3?0:v<-.3?1:2]+=dt
        if(Math.abs(p[3]-baseline)>=noise){
          up+=Math.max(0,p[3]-baseline);down+=Math.max(0,baseline-p[3]);baseline=p[3]
        }
        if(anchor!=null){
          if(prev[3]<anchor&&p[3]>=anchor)cross.push([i,'↑'])
          if(prev[3]>anchor&&p[3]<=anchor)cross.push([i,'↓'])
        }
      }
      vertical.push(v)
    }
    return {duration,path,raw,path3d,distance,up,down,known,coverage:duration?known/duration*100:null,jumps,
      intervals,stages,low,missing,gpsSpeed,vertical,cross,farthest,max:max<0?null:max,
      direct:valid.length>=2?C.dist(origin,valid[valid.length-1]):null,
      moving:median(rows.map(p=>p[4]).filter(v=>v>=.5)),
      bounds:!valid.length?null:[1,2].flatMap(k=>[Math.min(...valid.map(p=>p[k])),Math.max(...valid.map(p=>p[k]))]),
      full:fields.map((_,k)=>100*rows.filter(p=>p[k]!=null).length/n)}
  }


  function summary(t){
    const st=analyse(t),base=C.stats(t.rows),last=t.rows[t.rows.length-1]
    $('summary').innerHTML=cards([['Время, с',num(st.duration)],measureCard('Путь',st.path),measureCard('Пик',base.alt,1),
      ['Скорость max',num(base.speed,1,' м/с')],['Точек',t.rows.length],['АКБ в конце',num(last[5],0,'%')]])+
      '<small>GPS на обоих концах отрезка · '+num(st.coverage,1,'%')+' времени. Паузы больше 5 с и скачки быстрее 60 м/с исключены из пути.</small>'+(record?'':window.deskRelated?.(t)||'')
    plot(split(t))
    return st
  }
  function spatial(t,radius){
    const br=new Set(t.breaks),near=[],revisits=[]
    let first=-1,max=0
    const finish=end=>{
      if(first>=0&&t.rows[end][0]-t.rows[first][0]>=3000)near.push([first,end,max])
      first=-1;max=0
    }
    for(let i=0;i<t.rows.length;i++){
      const p=t.rows[i]
      if(gap(t.rows,i,br))finish(i-1)
      if(p[1]==null||p[4]==null||p[4]>1){finish(i-1);continue}
      if(first<0)first=i
      const d=C.dist(t.rows[first],p)
      if(d>radius){finish(i-1);first=i}
      else max=Math.max(max,d)
    }
    finish(t.rows.length-1)
    // Repeated visits to a GPS cell separated by at least 20 seconds.
    const cells=new Map()
    for(let i=0;i<t.rows.length;i++){
      const p=t.rows[i]
      if(p[1]==null)continue
      const group=[Math.round(p[1]*111195/radius),Math.round(p[2]*111195*Math.cos(p[1]*Math.PI/180)/radius)].join(',')
      const j=cells.get(group)
      if(j!=null&&p[0]-t.rows[j][0]>=20000&&C.dist(p,t.rows[j])<=radius)revisits.push([j,i])
      cells.set(group,i)
    }
    return {near,revisits}
  }
  function courseDelta(t,i){
    const p=t.rows[i],a=t.rows[i-1],heading=t.course?.[i]
    if(!a||heading==null||p[4]<1||C.dist(a,p)<2||gap(t.rows,i,new Set(t.breaks)))return null
    const rad=Math.PI/180,x=Math.sin((p[2]-a[2])*rad)*Math.cos(p[1]*rad)
    const y=Math.cos(a[1]*rad)*Math.sin(p[1]*rad)-Math.sin(a[1]*rad)*Math.cos(p[1]*rad)*Math.cos((p[2]-a[2])*rad)
    return (Math.atan2(x,y)/rad-heading+540)%360-180
  }
  // Compare ordered bends, not nearest points. Reject missing turns or GPS
  // breaks instead of silently assigning the next circuit of a repeated loop.
  function bends(t,distance){
    if(t.breaks?.length||t.rows.some((p,i)=>i&&p[0]-t.rows[i-1][0]>5000))return null
    const indices=[0],signs=[]
    let prev
    for(let i=1;i<t.rows.length;i++){
      const a=t.rows[i-1],b=t.rows[i]
      if(b[1]==null||a[1]==null||distance[i]===distance[i-1]&&C.dist(a,b)>1)return null
      if(distance[i]-distance[indices[indices.length-1]]<2&&i!==t.rows.length-1)continue
      const p=t.rows[indices[indices.length-1]]
      if(C.dist(p,b)<2)continue
      const angle=Math.atan2(b[1]-p[1],((b[2]-p[2]+540)%360-180)*Math.cos(p[1]*Math.PI/180))
      const change=prev==null?0:(angle-prev+3*Math.PI)%(2*Math.PI)-Math.PI
      if(Math.abs(change)>=Math.PI/4)signs.push([indices[indices.length-1],Math.abs(change)>Math.PI*.87?0:Math.sign(change)])
      prev=angle
      indices.push(i)
    }
    return signs
  }
  function compareIndex(t,other,at,anchor,reference,byPath){
    const a=byPath?analyse(t).distance:t.rows.map(p=>p[0])
    const b=byPath?analyse(other).distance:other.rows.map(p=>p[0])
    if(byPath&&(!a[a.length-1]||!b[b.length-1]))return -1
    if(byPath==='turns'){
      const x=bends(t,a),y=bends(other,b)
      if(!x?.length||x.length!==y?.length||x.some((p,i)=>p[1]!==y[i][1]))return -1
      const left=[0,...x.map(p=>p[0]),a.length-1],right=[0,...y.map(p=>p[0]),b.length-1]
      const end=left.findIndex((v,i)=>i&&v>=at),start=end-1
      const fraction=(a[at]-a[left[start]])/(a[left[end]]-a[left[start]])
      const target=b[right[start]]+fraction*(b[right[end]]-b[right[start]])
      let best=right[start]
      for(let i=best+1;i<=right[end];i++)if(Math.abs(b[i]-target)<Math.abs(b[best]-target))best=i
      return best
    }
    const target=byPath?a[at]/a[a.length-1]*b[b.length-1]:a[at]-a[anchor]+b[reference]
    if(target<b[0]||target>b[b.length-1])return -1
    return b.reduce((best,v,i)=>Math.abs(v-target)<Math.abs(b[best]-target)?i:best,0)
  }
  function envelope(xs,values,width){
    const result=new Map()
    values.forEach((v,i)=>{
      if(v==null)return
      const x=Math.round((width-1)*xs[i]/(xs[xs.length-1]||1))
      const [lo,hi]=result.get(x)||[v,v]
      result.set(x,[Math.min(v,lo),Math.max(v,hi)])
    })
    return result
  }
  function graph(t,st){
    const rows=t.rows,n=rows.length,start=rows[0][0],br=new Set(t.breaks)
    const time=i=>(rows[i][0]-start)/1000
    const buttonAt=(i,label)=>'<button data-sample="'+i+'">'+label+' · '+num(time(i),1,' с')+'</button>'
    const saved=read('journalPositions',{})
    let at=Math.max(0,Math.min(n-1,saved[t.uid]??n-1)),a=0,b=n-1
    const factor=i=>window.deskUnit?.([3,12].includes(i)?'м':[4,10,11].includes(i)?'м/с':'')?.factor||1
    const units=fields.map((f,i)=>factor(i)===1?f:f.replace(/м(\/с)?$/,i===3?'фт':'миль/ч'))
    $('janalysis').innerHTML=
      '<label>Путь во времени <input type="range" id="seek" min="1" max="'+n+'" value="'+(at+1)+'"></label>'+
      '<div class="jfields">'+select('jchannel','На графике',[...units.slice(3).map((s,i)=>[i+3,s]),[10,'GPS, '+(factor(10)===1?'м/с':'миль/ч')],[11,'Изменение высоты за 5 с, '+(factor(11)===1?'м/с':'миль/ч')],[12,'Высота по расстоянию']],3)+'</div>'+
      '<canvas id="jchart" role="img" width="720" height="176"></canvas><small id="jchartText"></small><p id="jcursor"></p>'+
      '<div class="actions">'+button('jprev','−1')+button('jplay','Пуск')+button('jnext','+1')+
      '<select aria-label="Темп просмотра" id="jrate">'+options([.5,1,2,4,8].map(r=>[r,'×'+r]),1)+'</select></div>'+
      '<details><summary>Участок, события и закладки</summary><div class="jfields">'+input('jsecond','К секунде',0,'number','step=".1" min="0"')+
      button('jgo','Перейти')+'</div><div id="jnear"></div><div class="actions">'+button('ja','Отсюда')+button('jb','Досюда')+button('jall','Целиком')+'</div>'+
      '<p id="jrange"></p>'+(t===demo?'':button('jcopy','Создать копию участка')+button('jcsv','Участок CSV')+
      '<div class="jfields">'+input('jbookmark','Закладка у курсора')+button('jaddmark','Добавить')+'</div><div id="jmarks"></div>')+
      '<div id="jpeaks"></div></details>'+
      '<details><summary>Качество сигнала и динамика</summary><div class="jfields">'+
      input('jsats','Низкий сигнал, менее спутников',8,'number','min="0" max="200"')+chk('jsmooth','Среднее по 3 точкам')+
      chk('jspeeds','Раскрасить по скорости')+'</div><small>Синий до 2, зелёный 2–8, жёлтый от 8 м/с, серый без измерения</small>'+
      '<div id="jdetail"></div></details>'
    const details=()=>{
      st=analyse(t,60,+$('jsats').value)
      $('jdetail').innerHTML='<p>Путь до фильтра · '+num(st.raw,1,' м')+' · после '+num(st.path,1,' м')+
        ' · с высотой '+num(st.path3d,1,' м')+' · по прямой '+num(st.direct,1,' м')+'</p>'+
        (st.farthest==null?'':buttonAt(st.farthest,'Удаление '+num(st.max,0,' м')))+
        '<p>Скачки GPS · '+st.jumps.length+'</p>'+st.jumps.slice(0,15).map(i=>buttonAt(i,num(st.gpsSpeed[i],1,' м/с'))).join('')+
        '<p>Пробелы GPS · '+st.missing.length+'</p>'+st.missing.slice(0,15).map(([i,d])=>buttonAt(i,'Пропуск '+num(d,1,' с'))).join('')+
        '<p>Интервалы до 1, 2, 5 с и больше · '+st.intervals.join(' / ')+'</p>'+
        '<p>Медиана при движении от 0,5 м/с · '+num(st.moving,1,' м/с')+' · слабый сигнал '+num(st.low,1,' с')+'</p>'+
        '<p>Набор и сброс с порогом 1 м · '+num(st.up,0,' м')+' / '+num(st.down,0,' м')+'</p>'+
        '<p>Подъём, снижение, ровный ход в пределах ±0,3 м/с · '+st.stages.map(v=>num(v,1)).join(' / ')+' с</p>'+
        '<p>Возврат к начальной высоте · '+st.cross.length+'</p>'+st.cross.slice(0,15).map(([i,dir])=>buttonAt(i,dir)).join('')+
        (st.bounds?'<p>Диапазон широт и долгот · '+st.bounds.map(v=>num(v,6)).join(' / ')+'</p>':'')+
        st.full.slice(1).map((f,i)=>tag(units[i+1]+' · '+num(f,1,'%'),f<80)).join('')
    }
    details()
    $('jsats').oninput=details
    const route=$('route'),chart=$('jchart'),ctx=chart.getContext('2d')
    let xs,values
    const compare=document.createElement('details')
    compare.innerHTML='<summary>Сравнить треки и найти остановки</summary><div class="jfields">'+
      select('jother','Второй трек',[['','Выберите'],...historyRows.map((h,j)=>[j,h.name]).filter(([j])=>historyRows[j]!==t)])+
      select('jmode','Совместить',[[0,'По отметкам'],[1,'По доле пути'],[2,'По порядку поворотов от 45°']])+
      input('jbase','Нулевая точка здесь',1,'number','min="1"')+input('jref','Нулевая точка второго трека',1,'number','min="1"')+
      '</div><p id="jmatchStats"></p><div class="jfields">'+input('jcircle','Радиус остановки или повторного прохода, м',8,'number','min="1" max="1000"')+
      button('jspatial','Проверить')+'</div><div id="jvisits"></div><p>Разброс GPS на выбранном участке</p><canvas id="jscatter" width="720" height="322"></canvas>'
    $('janalysis').appendChild(compare)
    const match=()=>{
      const other=historyRows[$('jother').value]
      if(!other){$('jmatchStats').textContent='';return}
      const anchor=+$('jbase').value-1,ref=+$('jref').value-1
      const mode=$('jmode').value
      const j=mode==='0'&&(!rows[anchor]||!other.rows[ref])?-1:compareIndex(t,other,at,anchor,ref,mode==='2'?'turns':mode==='1')
      const p=other.rows[j],r=rows[at]
      $('jmatchStats').textContent=p?'Вторая запись · точка '+(j+1)+' · высота '+num(p[3],1,' м')+' · скорость '+num(p[4],1,' м/с')+
        ' · расстояние между точками '+(r[1]!=null&&p[1]!=null?num(C.dist(r,p),1,' м'):'—'):'Нет совпадающей позиции'
    }
    for(const k of ['jother','jmode','jbase','jref'])$(k).oninput=match
    let highlighted=[]
    $('jspatial').onclick=()=>{
      const radius=$('jcircle').valueAsNumber
      if(!Number.isFinite(radius)||radius<1||radius>1000)return toast('Укажите радиус от 1 до 1000 м')
      const {near,revisits}=spatial(t,radius)
      highlighted=revisits.flat();seek(at)
      $('jvisits').innerHTML='<p>До 1 м/с не менее 3 с · '+near.length+'</p>'+
        near.slice(0,30).map(([i,j,r])=>buttonAt(i,num(time(j)-time(i),1,' с')+' · радиус '+num(r,1,' м'))).join('')+
        '<p>Повторные посещения ячеек с паузой от 20 с · '+revisits.length+'</p>'+
        revisits.slice(0,30).map(([i,j])=>'<div class="actions">'+buttonAt(i,'Сначала')+buttonAt(j,'Повтор')+'</div>').join('')
    }
    function channel(){
      const k=+$('jchannel').value
      xs=rows.map((_,i)=>k===12?st.distance[i]:time(i))
      values=k===10?st.gpsSpeed:k===11?st.vertical:rows.map(p=>p[k===12?3:k])
      const valid=values.filter(Number.isFinite),lo=Math.min(...valid),hi=Math.max(...valid)
      let flat=0,events=[]
      values.forEach((v,i)=>{
        if(v==null||i===0||v!==values[i-1]||gap(rows,i,br))flat=i
        if(i-flat===9)events.push([flat,'Плато ≥ 10'])
        if(v===hi||v===lo)events.push([i,v===hi?'Макс.':'Мин.'])
      })
      $('jpeaks').innerHTML='<p>Экстремумы и неизменные показания · '+events.length+'</p>'+
        (events.length?'<select aria-label="События графика" id="jselectpeak">'+options([['','К моменту'],...events.map(([i,l])=>[i,l+' '+num(values[i]*factor(k),2)+' · '+num(time(i),2,' с')])])+'</select>':'')
      if(events.length)$('jselectpeak').onchange=ev=>seek(+ev.target.value)
      if($('jsmooth').checked)values=values.map((v,i,all)=>v==null||!i||i===n-1||all[i-1]==null||all[i+1]==null||gap(rows,i,br)||gap(rows,i+1,br)?v:(v+all[i-1]+all[i+1])/3)
      seek(at)
    }
    function seek(i){
      at=Math.max(0,Math.min(n-1,i))
      $('seek').value=at+1
      const row=rows[at]
      match()
      $('jcursor').textContent=num(time(at),2,' с')+' · '+row.slice(1).map((v,j)=>units[j+1]+' '+num(v==null?null:v*factor(j+1),j<2?6:1)).join(' · ')+
        (t.course?' · Δ курса '+num(courseDelta(t,at),1,'°'):'')+(t.elevation?' · высота GPX '+num(t.elevation[at],1,' м'):'')+' · GPS '+num(st.gpsSpeed[at],2,' м/с')+' · Δh '+num(st.vertical[at],2,' м/с')
      $('jprev').disabled=!at;$('jnext').disabled=at===n-1
      if(t.uid){saved[t.uid]=at;store('journalPositions',saved)}
      const wpts=$('jwpt')?.checked?t.waypoints:[]
      const routeRows=wpts.length?[...rows,...wpts.flatMap(p=>[[0,null,null],[0,...p.coords]])]:rows
      plot(routeRows,route,{at,br,speeds:$('jspeeds').checked,jumps:st.jumps})
      if(highlighted.length){
        const pen=route.getContext('2d')
        for(const i of highlighted){
          pen.strokeStyle='#fcafff';pen.lineWidth=3
          const pos=route.coords[i]
          if(pos){pen.beginPath();pen.arc(...pos,12,0,Math.PI*2);pen.stroke()}
        }
      }
      if(wpts.length){
        const x=route.getContext('2d')
        wpts.forEach((p,i)=>{
          const [a,b]=route.coords[n+i*2+1]
          x.fillStyle='#fff';x.fillRect(a-7,b-7,14,14)
          x.fillText(String(i+1),a+10,b)
        })
      }
      const valid=values.filter(Number.isFinite)
      const palette=window.chartPalette?.()
      const k=+$('jchannel').value
      const range=valid.length?'мин. '+num(Math.min(...valid)*factor(k),1)+' · макс. '+num(Math.max(...valid)*factor(k),1)+' · пропусков '+(n-valid.length):'нет показаний'
      const label=$('jchannel').selectedOptions[0].textContent+(k===12?(factor(k)===1?', м':', фт'):'')+' · '+range
      chart.setAttribute('aria-label',label)
      $('jchartText').textContent=label
      ctx.fillStyle='#102931';ctx.fillRect(0,0,720,176)
      ctx.font='22px sans-serif';ctx.fillStyle='#eee'
      if(!valid.length){ctx.fillText('Нет показаний',24,90);return}
      const speeds=+$('jchannel').value===4||+$('jchannel').value===10
      const both=speeds?[...valid,...st.gpsSpeed.filter(Number.isFinite),...rows.map(p=>p[4]).filter(Number.isFinite)]:valid
      const max=Math.max(...both),min=Math.min(...both)
      const x=j=>20+680*xs[j]/(xs[n-1]||1),y=v=>135-105*(v-min)/(max-min||1)
      ctx.fillStyle='#183d43';ctx.fillRect(x(a),0,x(b)-x(a),176)
      ctx.fillStyle='#db6749'
      for(let j=1;j<n;j++){
        if(values[j]!=null&&values[j-1]!=null&&!gap(rows,j,br))continue
        ctx.fillRect(x(j-1),0,Math.max(1,x(j)-x(j-1)),9)
        if(x(j)-x(j-1)>56)ctx.fillText(num(time(j)-time(j-1),1,' с'),x(j-1),27)
      }
      if(speeds){
        const second=+$('jchannel').value===4?st.gpsSpeed:rows.map(p=>p[4])
        ctx.strokeStyle=palette?.[0]||'#ffbc76';ctx.lineWidth=2;ctx.beginPath();ctx.setLineDash([9,4])
        second.forEach((v,j)=>{
          if(v==null)return
          if(!j||second[j-1]==null||gap(rows,j,br))ctx.moveTo(x(j),y(v))
          else ctx.lineTo(x(j),y(v))
        })
        ctx.stroke()
        ctx.setLineDash([]);ctx.fillStyle=palette?.[0]||'#ffbc76';ctx.fillText(+$('jchannel').value===4?'GPS':'Прибор',286,165)
      }
      ctx.beginPath();ctx.strokeStyle=palette?.[1]||'#67efc7';ctx.lineWidth=3
      values.forEach((v,j)=>{
        if(v==null)return
        if(!j||values[j-1]==null||gap(rows,j,br))ctx.moveTo(x(j),y(v))
        else ctx.lineTo(x(j),y(v))
      })
      ctx.stroke()
      if(n>chart.clientWidth&&chart.clientWidth>1){
        const bins=envelope(xs,values,chart.clientWidth)
        ctx.beginPath()
        for(const [column,[lo,hi]] of bins){
          const at=20+680*column/(chart.clientWidth-1)
          if(lo!==hi){ctx.moveTo(at,y(lo));ctx.lineTo(at,y(hi))}
        }
        ctx.stroke()
      }
      for(const [value,colour] of [[Math.min(...valid),'#80adff'],[Math.max(...valid),'#ff7575']]){
        const j=values.indexOf(value)
        ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x(j),y(value),8,0,2*Math.PI);ctx.fill()
      }
      ctx.fillStyle='#e1fcf5'
      ctx.fillText(num(min*factor(k),1)+' – '+num(max*factor(k),1),20,164)
      ctx.fillText(num(xs[at],1,+$('jchannel').value===12?' м':' с'),510,164)
      ctx.fillStyle='#ffae61';ctx.fillRect(x(at)-1,6,3,137)
      if(values[at]!=null){ctx.beginPath();ctx.arc(x(at),y(values[at]),7,0,Math.PI*2);ctx.fill()}
    }
    chart.onclick=ev=>{
      const x=(ev.offsetX/chart.clientWidth*720-20)/680*xs[n-1]
      seek(xs.reduce((best,val,i)=>Math.abs(val-x)<Math.abs(xs[best]-x)?i:best,0))
    }
    route.onclick=ev=>{
      let dist=Infinity,chosen=at
      route.coords?.forEach((p,i)=>{
        if(!p||i>=n)return
        const d=Math.hypot(p[0]-720*ev.offsetX/route.clientWidth,p[1]-322*ev.offsetY/route.clientHeight)
        if(d<dist){dist=d;chosen=i}
      })
      seek(chosen)
    }
    $('jchannel').onchange=$('jsmooth').onchange=$('jspeeds').onchange=channel
    $('seek').oninput=ev=>seek(ev.target.value-1)
    $('jprev').setAttribute('aria-label','Предыдущая точка записи')
    $('jnext').setAttribute('aria-label','Следующая точка записи')
    $('jprev').onclick=()=>seek(at-1)
    $('jnext').onclick=()=>seek(at+1)
    $('jgo').onclick=()=>{
      const s=Number($('jsecond').value),i=rows.findIndex((_,i)=>time(i)>=s)
      const j=i<0?n-1:i
      $('jnear').innerHTML=j&&time(j)>s?buttonAt(j-1,'До')+buttonAt(j,'После'):''
      seek(j)
    }
    $('janalysis').onclick=ev=>{if(ev.target.dataset.sample!=null)seek(+ev.target.dataset.sample)}
    $('jplay').onclick=()=>{
      if(timer){clearInterval(timer);timer=null;$('jplay').textContent='Пуск';return}
      if(at===n-1)seek(0)
      const play=$('jplay')
      let last=performance.now(),s=time(at)
      play.textContent='Пауза'
      timer=setInterval(()=>{
        if(!play.isConnected||page!=='log'||at===n-1){clearInterval(timer);timer=null;play.textContent='Пуск';return}
        const now=performance.now()
        s+=(now-last)*Number($('jrate').value)/1000;last=now
        let j=at
        while(j<n-1&&time(j+1)<=s)j++
        if(j!==at)seek(j)
      },80)
    }
    function range(){
      const section=slice(t,a,b)
      const m=analyse(section)
      const scatter=$('jscatter')
      scatter.coords=[]
      plot(section.rows.flatMap(p=>[p,[0,null,null]]),scatter)
      const pen=scatter.getContext('2d')
      pen.fillStyle='#8cf5e4'
      for(const pos of scatter.coords||[])if(pos){pen.beginPath();pen.arc(...pos,4,0,Math.PI*2);pen.fill()}
      $('jrange').textContent=num(time(a),1)+' – '+num(time(b),1,' с')+' · '+num(m.duration,1,' с')+' · '+num(m.path,1,' м')+' · набор '+num(m.up,1,' м')
      seek(at)
    }
    $('ja').onclick=()=>{a=at;b=Math.max(b,a);range()}
    $('jb').onclick=()=>{b=at;a=Math.min(a,b);range()}
    $('jall').onclick=()=>{a=0;b=n-1;range()}
    if(t.waypoints?.length){
      const box=document.createElement('div')
      box.innerHTML=chk('jwpt','Отметки GPX · '+t.waypoints.length,true)+'<div id="jwptList"></div>'
      $('janalysis').prepend(box)
      $('jwptList').textContent=t.waypoints.map((p,i)=>(i+1)+' · '+p.name+' ('+p.coords.join(', ')+')').join(' · ')
      $('jwpt').onchange=()=>{$('jwptList').hidden=!$('jwpt').checked;seek(at)}
    }
    if(t!==demo){
      $('jcopy').onclick=()=>{if(add(slice(t,a,b)))journal()}
      $('jcsv').onclick=()=>exportTrack(slice(t,a,b),'csv')
      const marks=()=>{$('jmarks').innerHTML=(t.marks||[]).map(m=>buttonAt(m.i,e(m.text))).join('')}
      $('jaddmark').onclick=()=>{
        const text=$('jbookmark').value.trim().slice(0,140)
        if(!text)return
        const m=[...(t.marks||[]),{i:at,text}]
        const prev=t.marks
        t.marks=m
        if(commit(historyRows)){$('jbookmark').value='';marks()}
        else t.marks=prev
      }
      marks()
    }
    channel();range()
  }
  function render(){
    closePlanner()
    clearInterval(timer);timer=null
    const t=current(),mock=t===demo,has=t.rows.some(p=>p[1]!=null)
    if(!mock&&!t.uid)t.uid=uid()
    $('tracking').innerHTML='<div class="panel">'+tag(record?'Запись':mock?'Демо · вымышленные данные':t.source||'Сохранено на телефоне',mock)+
      (t.reason?tag(t.reason):'')+'<h3>'+e(t.name)+'</h3>'+
      (mock?'':'<small>№ '+e(t.uid)+' · '+stampTrack(t)+' · '+e(t.zone||zone())+' · '+e(t.version||'')+(t.parent?' · источник № '+e(t.parent):'')+'</small>')+
      '<canvas id="route" width="720" height="322"></canvas><small>Белый маркер — старт, оранжевый — выбранная точка</small>'+
      '<div id="summary"></div>'+(record?'<p id="jlive"></p>'+button('jpause',record.paused?'Продолжить':'Пауза журнала'):'<div id="janalysis"></div>')+
      (mock?'':'<div class="actions">'+btn('export','CSV','csv')+btn('export','GPX','gpx','',!has)+btn('lastmap','Карта','','',!has)+'</div>')+
      (!record&&!mock?'<details id="jmeta"></details><details id="jformats"></details>'+btn('remove','В корзину',viewing,'text'):'')+
      (link.connected||record?btn('track',record?'Завершить запись':'Начать запись','','action'):'')+
      '<small>Запись завершается при сворачивании приложения или разрыве связи. Выгрузка может содержать координаты.</small></div>'
    const st=summary(t)
    $('tracks').replaceChildren()
    if(!record&&!mock){
      $('tracking').insertAdjacentHTML('beforeend',button('jreturn','Вернуться к записи в списке','text'))
      $('jreturn').onclick=()=>$('jpic'+viewing)?.closest('button').focus()
    }
    if(record){
      live(t)
      $('jpause').onclick=()=>{
        t.paused=!t.paused
        if(!t.paused)t.resume=true
        store('draft',t);journal()
      }
    }else{
      graph(t,st);planner(t)
      if(!mock){metadata(t);formats(t)}
      list()
    }
  }


  function table(text){
    text=text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n')
    const header=text.split('\n',1)[0].replace(/"(?:[^"]|"")*"/g,'')
    const sep=[',',';','\t'].sort((a,b)=>header.split(b).length-header.split(a).length)[0]
    const records=[]
    let row=[],value='',quoted=false,after=false,line=1,first=1
    for(let i=0;i<=text.length;i++){
      const c=text[i]??'\n'
      if(quoted){
        if(c==='"'){
          if(text[i+1]==='"'){value+='"';i++}
          else {quoted=false;after=true}
        }else{value+=c;if(c==='\n')line++}
      }else if(c===sep||c==='\n'){
        if(row.length>100||records.length>72001)throw Error('Допустимо до 100 столбцов и 72 000 строк')
        row.push(value.trim());value='';after=false
        if(c==='\n'){
          if(row.length>1||row[0])records.push({line:first,row})
          first=++line;row=[]
        }
      }else if(c==='"'&&!value&&!after)quoted=true
      else if(after||c==='"')throw Error('Строка '+line+', столбец '+(row.length+1)+' · кавычки')
      else value+=c
    }
    if(quoted)throw Error('Строка '+first+', столбец '+(row.length+1)+' · незакрытая кавычка')
    if(records.length<2)throw Error('Нужны заголовок и хотя бы одна строка данных')
    const head=records.shift().row
    const aliases=[['time','timestamp','date','utc','время'],['latitude','широта'],['longitude','lng','долгота'],['alt','altitude','высота'],['speed','скорость']]
    const map=headers.map((h,k)=>head.findIndex(c=>[h,...(aliases[k]||[])].includes(c.toLowerCase())))
    const s=records[0].row[map[0]]||''
    const unit=/^\d{9,10}(\.\d+)?$/.test(s)&&head[map[0]]!=='timestamp_ms'?'s':s.includes('-')?'iso':'ms'
    return {head,records,map,unit,sep}
  }
  const number=v=>/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(v)?Number(v.replace(',','.')):NaN
  function timestamp(v,unit,offset=''){
    if(unit!=='iso')return number(v)*(unit==='s'?1000:1)
    if(!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?$/i.test(v))return NaN
    const date=new Date(v.slice(0,10)+'T00:00:00Z')
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==v.slice(0,10))return NaN
    if(!/(Z|[+-]\d\d:\d\d)$/i.test(v)){
      if(!/^[+-](?:0\d|1[0-4]):[0-5]\d$/.test(offset))throw Error('Укажите смещение UTC для местного времени')
      v+=offset
    }
    return Date.parse(v.replace(' ','T'))
  }
  function convert(data,config={}){
    const {map,unit,offset,feet,mph,blank,sort}={...data,...config}
    if(map[0]<0)throw Error('Выберите столбец времени')
    if((map[1]<0)!==(map[2]<0))throw Error('Широта и долгота нужны вместе')
    const used=map.filter(i=>i>=0)
    if(new Set(used).size!==used.length)throw Error('Один столбец выбран несколько раз')
    const errors=[],accepted=[],times=new Map()
    for(const {row,line} of data.records){
      let col=0
      try{
        if(row.length!==data.head.length)throw Error('Число ячеек отличается от заголовка')
        const p=map.map((j,k)=>{
          col=j
          const v=row[j]
          if(k&&(!v||v===blank||/^n\/a$/i.test(v)))return null
          const n=k?number(v):timestamp(v,unit,offset)
          if(!Number.isFinite(n)||k===0&&(!Number.isSafeInteger(n)||n<0||n>8640000000000000)||k===1&&Math.abs(n)>90||
            k===2&&Math.abs(n)>180||k===5&&(n<0||n>100)||k>2&&Math.abs(n)>1e6)throw Error('Некорректное значение')
          return k===3&&feet?n*.3048:k===4&&mph?n*.44704:n
        })
        col=map[2]
        if((p[1]!=null||p[2]!=null)&&!C.gps({lat:p[1],lon:p[2]}))throw Error('Нужна пара координат')
        col=map[0]
        if(times.has(p[0]))throw Error('Время повторяет строку '+times.get(p[0]))
        if(!sort&&accepted.length&&accepted[accepted.length-1][0]>p[0])throw Error('Нарушен порядок времени')
        times.set(p[0],line)
        accepted.push(p)
      }catch(err){errors.push({line,row,reason:'Строка '+line+', столбец '+(col+1)+' ('+data.head[col]+') · '+err.message})}
    }
    const rows=sort?accepted.slice().sort((a,b)=>a[0]-b[0]):accepted
    return {rows,errors,moved:rows.filter((p,i)=>accepted[i]!==p).length}
  }
  function gpxRead(text){
    if(/<!doctype|<!entity/i.test(text))throw Error('XML с директивами не поддерживается')
    const doc=new DOMParser().parseFromString(text,'application/xml')
    if(doc.querySelector('parsererror')||doc.documentElement.localName!=='gpx')throw Error('Проверьте XML файла GPX')
    const children=(el,name)=>Array.from(el.children).filter(c=>c.localName===name)
    const rows=[],breaks=[],elevation=[],waypoints=[]
    const coords=el=>{
      const lat=number(el.getAttribute('lat')||''),lon=number(el.getAttribute('lon')||'')
      if(!C.gps({lat,lon}))throw Error('Проверьте координаты GPX')
      return [lat,lon]
    }
    for(const seg of doc.getElementsByTagNameNS('*','trkseg')){
      const list=children(seg,'trkpt')
      if(list.length&&rows.length)breaks.push(rows.length)
      for(const el of list){
        const get=k=>children(el,k)[0]?.textContent.trim()
        const tm=timestamp(get('time')||'','iso')
        if(!Number.isSafeInteger(tm)||tm<0||rows.length&&rows[rows.length-1][0]>=tm)throw Error('Точка GPX № '+(rows.length+1)+' · требуется возрастающее время с зоной')
        const extra=headers.slice(3).map(h=>el.getElementsByTagNameNS('urn:skyshelf:1',h)[0]?.textContent)
        const p=[tm,...coords(el),...extra.map(v=>v==null?null:number(v))]
        const height=get('ele')==null?null:number(get('ele'))
        if(height!==null&&!Number.isFinite(height)||p.some(v=>v!=null&&!Number.isFinite(v)))throw Error('Неверное измерение GPX')
        rows.push(p);elevation.push(height)
      }
    }
    if(doc.getElementsByTagNameNS('*','wpt').length>500)throw Error('Допустимо до 500 отметок GPX')
    for(const el of doc.getElementsByTagNameNS('*','wpt'))waypoints.push({coords:coords(el),name:children(el,'name')[0]?.textContent||'Точка'})
    if(!rows.length)throw Error('Для журнала требуется трек GPX с временем')
    return {rows,breaks,elevation,waypoints}
  }
  function segments(t){
    const out=[],br=new Set(t.breaks)
    t.rows.forEach((p,i)=>{
      if(p[1]==null)return
      if(!i||t.rows[i-1][1]==null||gap(t.rows,i,br))out.push([])
      out[out.length-1].push(i)
    })
    return out
  }
  function gpxWrite(t){
    const wpts=(t.waypoints||[]).map(p=>'<wpt lat="'+p.coords[0]+'" lon="'+p.coords[1]+'"><name>'+e(p.name).replace(/&#39;/g,'&apos;')+'</name></wpt>').join('')
    const parts=segments(t).map(s=>'<trkseg>'+s.map(i=>{
      const p=t.rows[i]
      return '<trkpt lat="'+p[1]+'" lon="'+p[2]+'">'+(t.elevation?.[i]==null?'':'<ele>'+t.elevation[i]+'</ele>')+
        '<time>'+new Date(p[0]).toISOString()+'</time><extensions>'+headers.slice(3).map((k,j)=>p[j+3]==null?'':'<s:'+k+'>'+p[j+3]+'</s:'+k+'>').join('')+
        '</extensions></trkpt>'
    }).join('')+'</trkseg>').join('')
    return '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="SkyShelf" xmlns="http://www.topografix.com/GPX/1/1" xmlns:s="urn:skyshelf:1">'+wpts+'<trk>'+parts+'</trk></gpx>'
  }
  function geoWrite(t){
    return JSON.stringify({type:'FeatureCollection',features:segments(t).map(s=>({
      type:'Feature',properties:{times:s.map(i=>new Date(t.rows[i][0]).toISOString())},
      geometry:{type:s.length===1?'Point':'LineString',coordinates:s.length===1?[t.rows[s[0]][2],t.rows[s[0]][1]]:s.map(i=>[t.rows[i][2],t.rows[i][1]])}
    }))})
  }
  function jsonRead(text){
    const obj=JSON.parse(text)
    if(obj.type==='FeatureCollection'||obj.type==='Feature'){
      const rows=[],breaks=[]
      for(const f of obj.features||[obj]){
        if(!['LineString','Point'].includes(f.geometry?.type))throw Error('Ожидается GeoJSON с линиями или точками')
        if(rows.length)breaks.push(rows.length)
        const coords=f.geometry.type==='Point'?[f.geometry.coordinates]:f.geometry.coordinates
        coords.forEach(([lon,lat],i)=>{
          const tm=timestamp(f.properties?.times?.[i]||'','iso')
          if(!C.gps({lat,lon})||!Number.isFinite(tm))throw Error('GeoJSON требует координаты и массив времени properties.times')
          rows.push(C.point({lat,lon},tm))
        })
      }
      return {rows,breaks,source:'GeoJSON'}
    }
    if(obj.schema!=='SkyShelf/1')throw Error('Неизвестная версия пакета SkyShelf')
    const t=obj.track
    if(!valid(t))throw Error('Повреждена запись в пакете')
    const track={rows:t.rows,breaks:t.breaks,marks:t.marks,source:'JSON',pin:false,bench:!!t.bench}
    for(const k of ['name','site','tags','note','model','version','zone','trip','shared','project','reason'])if(typeof t[k]==='string')track[k]=t[k]
    for(const k of ['course','elapsed'])if(Array.isArray(t[k])&&t[k].every(v=>v===null||Number.isFinite(v)))track[k]=t[k]
    if(Array.isArray(t.waypoints)&&t.waypoints.length<=500&&t.waypoints.every(p=>Array.isArray(p?.coords)&&p.coords.length===2&&C.gps({lat:p.coords[0],lon:p.coords[1]})&&typeof p.name==='string'))track.waypoints=t.waypoints
    if(Array.isArray(t.elevation)&&t.elevation.every(v=>v===null||Number.isFinite(v)))track.elevation=t.elevation
    return track
  }
  function preview(text,name,done){
    const host=$('jimport'),s=text.trimStart()
    host.innerHTML='<div class="panel"><h3>'+e(name)+'</h3><div id="joptions"></div><div id="jcheck"></div>'+button('jcancel','Закрыть','text')+'</div>'
    $('jcancel').onclick=()=>done?done('пропущен'):host.replaceChildren()
    if(done)$('jcancel').textContent='Пропустить и продолжить'
    const show=(track,errors=[],moved=0)=>{
      const {rows}=track
      const count=Math.ceil(rows.length/3600)
      const first=rows.slice(0,5)
      if(!rows.length&&!errors.length)throw Error('Файл не содержит записей')
      $('jcheck').innerHTML='<p>Точек · '+rows.length+' · частей по 3600 · '+count+' · переставлено строк · '+moved+'</p>'+
        (first.length?'<p>'+stamp(first[0][0])+' → '+stamp(rows[rows.length-1][0])+'</p><div class="jpreview"><table><tr>'+fields.map(h=>'<th>'+e(h)+'</th>').join('')+'</tr>'+
          first.map(p=>'<tr>'+p.map(v=>'<td>'+e(v??'—')+'</td>').join('')+'</tr>').join('')+'</table></div><canvas id="jmini" width="720" height="322"></canvas>':'')+
        (errors.length?'<p class="jwarn">Ошибок · '+errors.length+'</p>'+errors.slice(0,5).map(err=>'<small>'+e(err.reason)+'</small>').join('')+
          button('jbad','Сохранить отклонённые строки')+chk('jskip','Импортировать только проверенные строки'):'')+
        (count?button('jaccept','Записать в журнал','action'):'')
      if(errors.length)$('jbad').onclick=()=>Sky.save('json',JSON.stringify(errors))
      if(!count)return
      plot(split({...track,rows:rows.slice(0,3600)}),$('jmini'))
      $('jaccept').onclick=()=>{
        if(!host.isConnected)return
        if(record)return toast('Сначала завершите запись')
        if(errors.length&&!$('jskip').checked)return toast('Подтвердите пропуск ошибочных строк')
        const id=uid()
        const parts=Array.from({length:count},(_,i)=>{
          const part=count===1?track:slice(track,i*3600,i*3600+3599)
          return {...part,uid:uid(),name:track.name+(count>1?' · '+(i+1)+'/'+count:''),trip:count>1?'Импорт '+id:track.trip}
        })
        if(!parts.every(valid))return toast('Ошибка данных, проверьте координаты и время')
        if(commit([...parts,...historyRows])){viewing=0;if(done)done('сохранён');else journal();window.scrollTo(0,0)}
      }
    }
    if(s.startsWith('$')){
      const {rows,course,errors}=parseNmea(text)
      return show({name,source:'NMEA',rows,course},errors)
    }
    if(s.startsWith('<'))return show({name,source:'GPX',...gpxRead(text)})
    if(s.startsWith('{'))return show({name,...jsonRead(text)})
    const data=table(text),profile=read('journalProfile',{})
    if(JSON.stringify(profile.head)===JSON.stringify(data.head))Object.assign(data,profile)
    const columns=[[-1,'Не задано'],...data.head.map((h,i)=>[i,h+' · '+data.records[0].row[i]])]
    $('joptions').innerHTML='<p>Разделитель · '+e(data.sep==='\t'?'табуляция':data.sep)+'</p><div class="jfields">'+
      fields.map((h,k)=>select('jcol'+k,h,columns,data.map[k])).join('')+
      select('junit','Формат времени',[['ms','Unix, мс'],['s','Unix, секунды'],['iso','ISO 8601']],data.unit)+
      input('joffset','Смещение UTC, например +05:00',data.offset||'')+input('jblank','Пустое значение',data.blank||'N/A')+
      chk('jfeet','Высота в футах',data.feet)+chk('jmph','Скорость в милях/ч',data.mph)+chk('jsort','Сортировать по времени')+
      '</div>'+button('jprofile','Запомнить формат')
    const config=()=>({head:data.head,map:fields.map((_,k)=>+$('jcol'+k).value),unit:$('junit').value,offset:$('joffset').value,
      blank:$('jblank').value,feet:$('jfeet').checked,mph:$('jmph').checked})
    $('jprofile').onclick=()=>{if(store('journalProfile',config()))toast('Формат сохранён')}
    $('joptions').oninput=()=>{
      try{
        const settings=config()
        const {rows,errors,moved}=convert(data,{...settings,sort:$('jsort').checked})
        show({name,rows,source:'CSV',note:settings.offset?'Местное время UTC'+settings.offset:''},errors,moved)
      }catch(err){$('jcheck').textContent=err.message}
    }
    $('joptions').oninput()
  }
  function stem(t){
    const model=String(t.model||t.name||'SkyShelf').replace(/[^a-zA-Zа-яА-ЯёЁ0-9_-]+/g,'_').slice(0,48)
    return model+'-'+day(t)+'-'+t.uid
  }
  // ZIP method 0 (stored), UTF-8 names. Input paths are generated internally.
  function zip(entries){
    const enc=new TextEncoder(),parts=[],directory=[]
    let offset=0,total=0
    const crcTable=Array.from({length:256},(_,v)=>{
      for(let i=0;i<8;i++)v=v&1?0xedb88320^(v>>>1):v>>>1
      return v
    })
    function header(fields){
      const bytes=new Uint8Array(fields.reduce((n,[len])=>n+len,0))
      const view=new DataView(bytes.buffer)
      let pos=0
      for(const [len,value] of fields){
        if(len===2)view.setUint16(pos,value,true)
        else view.setUint32(pos,value,true)
        pos+=len
      }
      return bytes
    }
    for(const [name,text] of entries){
      const path=enc.encode(name),bytes=enc.encode(text)
      let crc=0xffffffff
      for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255]
      const common=[[2,20],[2,2048],[2,0],[2,0],[2,33],[4,~crc],[4,bytes.length],[4,bytes.length],[2,path.length],[2,0]]
      const local=header([[4,0x04034b50],...common])
      const central=header([[4,0x02014b50],[2,20],...common,[2,0],[2,0],[2,0],[4,0],[4,offset]])
      parts.push(local,path,bytes);directory.push(central,path)
      offset+=local.length+path.length+bytes.length
      total+=central.length+path.length
      if(total+offset+22>9437184)throw Error('ZIP больше 9 МБ. Выберите меньше записей')
    }
    const end=header([[4,0x06054b50],[2,0],[2,0],[2,entries.length],[2,entries.length],[4,total],[4,offset],[2,0]])
    const result=new Uint8Array(total+offset+22)
    let i=0
    for(const bytes of [...parts,...directory,end]){result.set(bytes,i);i+=bytes.length}
    let str=''
    for(i=0;i<result.length;i+=8192)str+=String.fromCharCode(...result.subarray(i,i+8192))
    return btoa(str)
  }
  function workbook(t){
    const ns='http://schemas.openxmlformats.org/'
    const rel=ns+'officeDocument/2006/relationships'
    const main=ns+'spreadsheetml/2006/main'
    const relationships=(type,target)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>'
    const contents='<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
      '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    const sheet='<worksheet xmlns="'+main+'"><sheetData>'+[[...headers,'site'],...t.rows.map(r=>[...r,t.site||''])].map((row,i)=>
      '<row r="'+(i+1)+'">'+row.map((v,j)=>{
        const address=String.fromCharCode(65+j)+(i+1)
        if(v==null)return ''
        if(typeof v==='number')return '<c r="'+address+'" t="n"><v>'+v+'</v></c>'
        return '<c r="'+address+'" t="inlineStr"><is><t>'+e(String(v).replace(/[\x00-\x08\x0b-\x1f]/g,''))+'</t></is></c>'
      }).join('')+'</row>').join('')+'</sheetData></worksheet>'
    const book='<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="SkyShelf" sheetId="1" r:id="rId1"/></sheets></workbook>'
    return zip([['[Content_Types].xml',contents],['_rels/.rels',relationships('officeDocument','xl/workbook.xml')],
      ['xl/workbook.xml',book],['xl/_rels/workbook.xml.rels',relationships('worksheet','worksheets/sheet1.xml')],['xl/worksheets/sheet1.xml',sheet]])
  }
  async function archiveSelected(){
    const chosen=historyRows.filter((_,i)=>$('jzip'+i)?.checked)
    if(!chosen.length)return toast('Выберите записи для архива')
    const start=$('jzipSave'),g=generation
    if(start.disabled)return
    $('jzipSteps')?.remove()
    start.insertAdjacentHTML('afterend','<div id="jzipSteps"><p role="status"></p>'+button('jstopZip','Отменить подготовку')+'</div>')
    const status=$('jzipSteps').firstElementChild,stop=$('jstopZip')
    const slow=chosen.length>2||chosen.reduce((n,t)=>n+t.rows.length,0)>2000
    let canceled=false
    start.disabled=true
    stop.onclick=()=>{canceled=true;stop.disabled=true}
    async function step(text){
      status.textContent=text
      await new Promise(resolve=>setTimeout(resolve,40))
      if(g!==generation||!status.isConnected)return false
      if(canceled||page!=='log'){
        status.textContent='Подготовка отменена. Файлы не сохранены.'
        return false
      }
      return true
    }
    try{
      const index=chosen.map(t=>({name:t.name,file:stem(t)+'.json',points:t.rows.length}))
      const parts=[['index.json',JSON.stringify(index)]]
      for(const [i,t] of chosen.entries()){
        if(slow&&!await step('Подготовка · '+(i+1)+' из '+chosen.length+' · '+t.name))return
        parts.push([index[i].file,JSON.stringify({schema:'SkyShelf/1',track:t})])
      }
      if(slow&&!await step('Упаковка архива ZIP'))return
      const bytes=zip(parts)
      if(slow&&!await step('Подготовлено · '+chosen.length+' записей'))return
      Sky.save('zip',bytes)
      status.textContent='Передано на сохранение. Подтвердите выбор файла в системе.'
    }catch(err){status.textContent='Архив не создан';error(err)}
    finally{start.disabled=false;stop.remove()}
  }
  function parseNmea(text){
    const rows=[],course=[],errors=[]
    function coord(raw,hemi,lat){
      if(!raw||!(lat?['N','S']:['E','W']).includes(hemi))throw Error('Проверьте полушарие и координаты')
      const n=number(raw),deg=Math.floor(n/100),minutes=n-deg*100
      if(minutes>=60||n<0)throw Error('Ошибка минут')
      return (deg+minutes/60)*(['S','W'].includes(hemi)?-1:1)
    }
    text.split(/\r?\n/).forEach((line,i)=>{
      if(!line.trim())return
      try{
        const [record,checksum]=line.trim().split('*'),p=record.split(',')
        if(!/^\$[A-Z]{2}RMC$/.test(p[0]))throw Error('Поддерживается только запись RMC')
        if(checksum!=null&&(!/^[a-f0-9]{2}$/i.test(checksum)||parseInt(checksum,16)!==[...record.slice(1)].reduce((a,c)=>a^c.charCodeAt(0),0)))
          throw Error('Не сходится контрольная сумма')
        if(p[2]!=='A'||!/^\d{6}(?:\.\d+)?$/.test(p[1])||!/^\d{6}$/.test(p[9]))throw Error('Нет достоверных координат, даты или времени')
        const d=p[9],h=p[1]
        const tm=timestamp((+d.slice(4)>=80?'19':'20')+d.slice(4)+'-'+d.slice(2,4)+'-'+d.slice(0,2)+'T'+h.slice(0,2)+':'+h.slice(2,4)+':'+h.slice(4)+'Z','iso')
        const lat=coord(p[3],p[4],true),lon=coord(p[5],p[6],false)
        if(!C.gps({lat,lon})||!Number.isFinite(tm)||rows.length&&rows[rows.length-1][0]>=tm)throw Error('Ошибка координат или порядка времени')
        rows.push(C.point({lat,lon,speed:number(p[7])*1852/3600},tm))
        const heading=number(p[8])
        course.push(heading>=0&&heading<=360?heading:null)
      }catch(err){errors.push({line:i+1,row:[line],reason:'Строка '+(i+1)+' · '+err.message})}
    })
    return {rows,course,errors}
  }
  function exportTrack(t,type){
    try{
      let text
      if(type==='xlsx')text=workbook(t)
      else if(type==='csv'){
        text=C.csv(t.rows)
        const data=C.parseCsv(text)
        if(JSON.stringify(data)!==JSON.stringify(t.rows))throw Error('Ошибка проверки CSV')
      }else if(type==='gpx'){
        text=gpxWrite(t)
        if(JSON.stringify(gpxRead(text).rows)!==JSON.stringify(t.rows.filter(p=>p[1]!=null)))throw Error('Ошибка проверки GPX')
      }else if(type==='geojson')text=geoWrite(t)
      else if(type==='json')text=JSON.stringify({schema:'SkyShelf/1',track:t})
      else if(type==='kml'){
        text='<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+
          t.rows.filter(p=>p[1]!=null).map(p=>'<Placemark><TimeStamp><when>'+new Date(p[0]).toISOString()+'</when></TimeStamp><Point><coordinates>'+p[2]+','+p[1]+'</coordinates></Point></Placemark>').join('')+
          '</Document></kml>'
      }
      if(typeof Sky.saveNamed==='function'&&t.uid)Sky.saveNamed(type,text,stem(t))
      else Sky.save(type,text)
    }catch(err){error(err)}
  }
  function formats(t){
    const point=t.rows.find(p=>p[1]!=null)
    const sample=point?'Координаты без принудительного округления · '+point[1]+', '+point[2]+' · при округлении до 5 знаков смещение составило бы '+num(C.dist(point,[0,+point[1].toFixed(5),+point[2].toFixed(5)]),3,' м'):'Нет координат'
    $('jformats').innerHTML='<summary>Другие форматы и состав выгрузки</summary><p>'+sample+'</p>'+
      '<p>JSON сохраняет запись с метками. CSV содержит только измерения. GPX пропускает отсчёты без GPS и хранит датчики в расширениях. GeoJSON и KML оставляют координаты и время.</p>'+
      '<div class="actions">'+['json','geojson','kml','xlsx'].map(k=>button('j'+k,k.toUpperCase())).join('')+
      button('jholes','Без GPS · CSV')+'</div><div class="jfields">'+fields.map((h,i)=>chk('jfield'+i,h,true)).join('')+'</div>'+button('jcustom','CSV по выбранным полям')
    for(const k of ['json','geojson','kml','xlsx'])$('j'+k).onclick=()=>exportTrack(t,k)
    $('jholes').onclick=()=>Sky.save('csv',C.csv(t.rows.filter(p=>p[1]==null)))
    $('jcustom').onclick=()=>{
      const use=(_,i)=>$('jfield'+i).checked
      if(!fields.some(use))return toast('Выберите хотя бы один столбец')
      Sky.save('csv',[headers,...t.rows].map(p=>p.filter(use).join(',')).join('\r\n')+'\r\n')
    }
  }


  // Read only EXIF IFDs, with offsets bounded by the APP1 payload. Never decode
  // private maker notes or send image data outside the device.
  function exif(buffer){
    const bytes=new DataView(buffer)
    if(bytes.byteLength<4||bytes.getUint16(0)!==0xffd8)return {}
    for(let pos=2;pos+10<bytes.byteLength;){
      const code=bytes.getUint16(pos),len=bytes.getUint16(pos+2)
      if(code===0xffda||code===0xffd9||len<2||pos+2+len>bytes.byteLength)return {}
      if(code!==0xffe1||bytes.getUint32(pos+4)!==0x45786966){pos+=len+2;continue}
      if(len<16)return {}
      const d=new DataView(buffer,pos+10,len-8)
      const little=d.getUint16(0)===0x4949,u16=n=>d.getUint16(n,little),u32=n=>d.getUint32(n,little)
      if(u16(2)!==42)return {}
      const tags={}
      function readIfd(offset){
        if(!offset||offset+2>d.byteLength)return
        for(let i=0;i<Math.min(512,u16(offset));i++){
          const k=offset+2+i*12
          if(k+12>d.byteLength)break
          const id=u16(k),type=u16(k+2),count=u32(k+4)
          if(!count||count>256)continue
          const value=u32(k+8)
          if(type===2){
            const at=count<=4?k+8:value
            if(at+count<=d.byteLength)tags[id]=new TextDecoder().decode(new Uint8Array(buffer,d.byteOffset+at,count)).replace(/\0/g,'').trim()
          }
          if(type===3&&count===1)tags[id]=u16(k+8)
          if(type===4&&count===1)tags[id]=value
          if(type===5&&count===1&&value+8<=d.byteLength&&u32(value+4))tags[id]=u32(value)/u32(value+4)
        }
      }
      readIfd(u32(4));readIfd(tags[0x8769])
      const date=String(tags[0x9003]||tags[0x0132]||'').replace(/^(\d{4}):(\d\d):(\d\d) /,'$1-$2-$3T')
      const offset=tags[0x9011]||tags[0x9010]||''
      const time=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(date)?Date.parse(date+offset):NaN
      return {camera:tags[0x0110],lens:tags[0xa434],time,offset,iso:tags[0x8827],shutter:tags[0x829a],focal:tags[0x920a]}
    }
    return {}
  }
  function nearest(time,tracks){
    let best=null
    tracks.forEach((t,j)=>t.rows.forEach((p,i)=>{
      const delta=p[0]-time
      if(Number.isFinite(delta)&&(!best||Math.abs(delta)<Math.abs(best.delta)))best={delta,i,j}
    }))
    return best
  }
  const mediaId=f=>f.hash||JSON.stringify([f.name,f.file.size,f.file.lastModified])
  const distanceThumb=(a,b)=>a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0)/a.length
  // Largest axis-aligned rectangle contained in a rotated rectangle, |angle| <= 45°.
  function insideRect(w,h,theta){
    const sin=Math.abs(Math.sin(theta)),cos=Math.cos(theta)
    if(sin<1e-8)return [w,h]
    const lo=Math.min(w,h),hi=Math.max(w,h)
    if(lo<=2*sin*cos*hi){
      const a=lo/(2*sin),b=lo/(2*cos)
      return w>=h?[a,b]:[b,a]
    }
    return [(w*cos-h*sin)/(cos*cos-sin*sin),(h*cos-w*sin)/(cos*cos-sin*sin)]
  }
  function dngJpeg(buffer){
    const d=new DataView(buffer)
    if(d.byteLength<8)return null
    const little=d.getUint16(0)===0x4949
    const u16=i=>d.getUint16(i,little),u32=i=>d.getUint32(i,little)
    if(u16(2)!==42)return null
    let pos=u32(4)
    for(let j=0;j<6&&pos&&pos+2<d.byteLength;j++){
      const n=u16(pos),end=pos+2+n*12
      if(end+4>d.byteLength)break
      const tags={}
      for(let i=pos+2;i<end;i+=12){
        if(u32(i+4)===1)tags[u16(i)]=u16(i+2)===3?u16(i+8):u32(i+8)
      }
      const start=tags[513]||tags[273],len=tags[514]||tags[279]
      if(len>4&&start&&start+len<=d.byteLength&&d.getUint16(start)===0xffd8)return buffer.slice(start,start+len)
      pos=u32(end)
    }
    return null
  }
  async function preparePhotos(items){
    for(const f of items){
      if(!/\.dng$/i.test(f.name))continue
      const thumb=dngJpeg(await f.file.slice(0,8388608).arrayBuffer())
      if(items!==media)return
      if(thumb){
        URL.revokeObjectURL(f.url)
        f.url=URL.createObjectURL(new Blob([thumb],{type:'image/jpeg'}));f.dng=true
        f.pair=items.find(o=>o.name.toLowerCase().replace(/\.jpe?g$/,'')===f.name.toLowerCase().replace(/\.dng$/,'')&&Math.abs(f.file.lastModified-o.file.lastModified)<60000)
      }
    }
    if(items!==media)return
    showMedia(0)
    await inspectPhotos(items)
  }
  function focusScore(data,x,y){
    const {width:w,height:h,data:d}=data
    const a=Math.max(1,Math.min(w-1,Math.round(x*w))),b=Math.max(1,Math.min(h-1,Math.round(y*h)))
    let sum=0,n=0
    for(let j=Math.max(1,b-8);j<Math.min(h,b+8);j++)for(let i=Math.max(1,a-8);i<Math.min(w,a+8);i++){
      const k=(j*w+i)*4+1
      sum+=Math.abs(d[k]-d[k-4])+Math.abs(d[k]-d[k-w*4]);n++
    }
    return sum/(2*n||1)
  }
  function comparePhotos(list){
    const box=document.createElement('div')
    box.id='jcomparePhoto';box.setAttribute('role','dialog');box.setAttribute('aria-label','Сравнение снимков')
    box.innerHTML='<div class="jfields">'+button('jclosePhoto','Закрыть')+input('jzoom','Увеличение',1,'range','min="1" max="6" step=".1"')+
      input('jzoomX','По горизонтали',50,'range')+input('jzoomY','По вертикали',50,'range')+'</div><div class="jtwins"></div>'
    $('mediaNote').appendChild(box)
    $('jclosePhoto').onclick=()=>box.remove()
    $('jclosePhoto').focus()
    for(const f of list){
      const div=document.createElement('div'),img=new Image()
      img.src=f.url;img.alt=f.name;div.appendChild(img);box.lastElementChild.appendChild(div)
    }
    box.oninput=()=>{
      for(const img of box.querySelectorAll('img')){
        img.style.transformOrigin=$('jzoomX').value+'% '+$('jzoomY').value+'%'
        img.style.transform='scale('+$('jzoom').value+')'
      }
    }
  }
  // Warp a convex quadrilateral to a rectangle using inverse projective mapping.
  function rectify(canvas,points){
    const w=canvas.width,h=canvas.height
    const [a,b,c,d]=points.map(([x,y])=>[x*w,y*h])
    const A=b[0]-c[0],B=d[0]-c[0],C=a[0]-b[0]+c[0]-d[0]
    const D=b[1]-c[1],E=d[1]-c[1],F=a[1]-b[1]+c[1]-d[1]
    const det=A*E-B*D
    if(Math.abs(det)<1)return false
    const g=(C*E-B*F)/det,k=(A*F-C*D)/det
    if(Math.min(1+g,1+k,1+g+k)<=0)return false
    const norm=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
    const W=Math.min(2560,Math.max(1,Math.round(Math.max(norm(a,b),norm(c,d)))))
    const H=Math.min(2560,Math.max(1,Math.round(Math.max(norm(a,d),norm(b,c)))))
    const ctx=canvas.getContext('2d')
    const src=ctx.getImageData(0,0,w,h).data,dest=ctx.createImageData(W,H)
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const u=x/W,v=y/H,den=1+g*u+k*v
      const sx=Math.floor(((b[0]*(1+g)-a[0])*u+(d[0]*(1+k)-a[0])*v+a[0])/den)
      const sy=Math.floor(((b[1]*(1+g)-a[1])*u+(d[1]*(1+k)-a[1])*v+a[1])/den)
      if(sx<0||sx>=w||sy<0||sy>=h)continue
      const i=(sy*w+sx)*4,j=(y*W+x)*4
      for(let t=0;t<4;t++)dest.data[j+t]=src[i+t]
    }
    canvas.width=W;canvas.height=H;ctx.putImageData(dest,0,0)
    return true
  }

  function stacks(files){
    const groups=[]
    files.forEach(f=>{
      if(!f.pixels||f.pair?.pixels)return
      const group=groups.find(([first])=>distanceThumb(first.pixels,f.pixels)<15)
      if(group)group.push(f);else groups.push([f])
    })
    return groups
  }
  function thumbnail(source,w=120,h=75){
    const c=document.createElement('canvas');c.width=w;c.height=h
    const x=c.getContext('2d')
    x.drawImage(source,0,0,w,h)
    return c
  }
  async function inspectPhotos(files){
    $('mediaNote').replaceChildren()
    for(const f of files){
      if(f.video)continue
      if(files!==media)return
      try{
        f.meta=exif(await f.file.slice(0,1024*1024).arrayBuffer())
        if(f.file.size<=32*1024*1024&&crypto.subtle){
          const sum=await crypto.subtle.digest('SHA-256',await f.file.arrayBuffer())
          f.hash=Array.from(new Uint8Array(sum),n=>n.toString(16).padStart(2,'0')).join('')
        }
        const img=new Image()
        img.src=f.url
        await img.decode()
        f.thumb=thumbnail(img)
        f.pixels=thumbnail(img,12,8).getContext('2d').getImageData(0,0,12,8).data
        if(files===media&&f===media[fileIndex]&&$('jexif'))photoMeta(f)
      }catch{ /* unsupported preview, keep original file accessible */ }
    }
    if(files!==media||!files.some(f=>f.thumb))return
    const groups=stacks(files)
    const albums=read('journalEdits',{}).albums||[]
    const chooseAlbum=()=>[['','Все альбомы'],...albums.map((a,i)=>[i,a.name])]
    $('mediaNote').innerHTML='<details class="panel" open><summary>Подборка · '+groups.length+' групп по цвету</summary>'+
      '<div class="jfields">'+select('jorder','Порядок',[['stack','Похожие'],['date','По дате EXIF'],['pick','Отобранные'],['focus','По резкости области']])+
      select('jcamera','Камера и объектив',[['','Все'],...[...new Set(files.filter(f=>f.meta?.camera).map(f=>[f.meta.camera,f.meta.lens].filter(Boolean).join(' · ')))].map(s=>[s,s])])+
      select('jalbum','Мой альбом',chooseAlbum())+input('jalbumName','Имя альбома')+button('jalbumSave','Добавить отобранные')+
      button('jcompare','Сравнить два отобранных')+
      '</div><div id="jgroups"></div><div class="jfields">'+input('jinterval','Секунд на кадр',.2,'number','step=".1" min=".1" max="5"')+
      button('jsequence','Видео из подборки WebM')+'</div><small>До 60 секунд. Используются оригиналы видимой подборки по порядку сверху вниз, с кадрированием 16 × 9.</small>'+button('jcontact','Лист миниатюр в JPEG')+
      '<small>Группы приблизительны. Точные копии проверяются по содержимому у файлов до 32 МБ.</small></details>'
    const refresh=()=>{
      let order=groups
      if($('jorder').value==='date')order=[files.filter(f=>f.thumb).sort((a,b)=>(a.meta.time||Infinity)-(b.meta.time||Infinity))]
      if($('jorder').value==='pick')order=[files.filter(f=>f.thumb&&f.chosen)]
      if($('jorder').value==='focus')order=[files.filter(f=>f.thumb).sort((a,b)=>(b.focus||0)-(a.focus||0))]
      const camera=$('jcamera').value
      const album=albums[$('jalbum').value]
      if(album)order=order.map(g=>g.filter(f=>album.items.includes(photoKeys(f))))
      const filtered=order.map(g=>g.filter(f=>!camera||camera===[f.meta.camera,f.meta.lens].filter(Boolean).join(' · '))).filter(g=>g.length)
      $('jgroups').replaceChildren()
      for(const group of filtered){
        const line=document.createElement('div')
        line.className='jthumb'
        for(const f of group){
          const i=files.indexOf(f),b=document.createElement('button')
          b.dataset.act='file';b.dataset.id=i
          const same=f.hash&&files.findIndex(o=>f.hash===o.hash)
          b.append(f.thumb,(f.chosen?'★ ':'')+'Фото '+(i+1)+(same!=null&&same!==i?' · копия '+(same+1):''))
          if(files.some(o=>o.pair===f))b.append(' + DNG')
          if(f.focus!=null)b.append(' · '+num(f.focus,1))
          line.appendChild(b)
        }
        $('jgroups').appendChild(line)
      }
      $('jsequence').disabled=!filtered.length
      $('jsequence').onclick=()=>{
        const interval=$('jinterval').valueAsNumber
        if(!(interval>=.1&&interval<=5))return toast('Интервал от 0,1 до 5 с')
        encode(filtered.flat().map(f=>({f,a:0,b:interval})),{},$('jsequence'))
      }
      $('jcontact').disabled=!filtered.length
      $('jcontact').onclick=()=>{
        const all=filtered.flat()
        const c=document.createElement('canvas')
        c.width=960;c.height=220*Math.ceil(all.length/3)
        const x=c.getContext('2d')
        x.fillStyle='#102931';x.fillRect(0,0,c.width,c.height)
        x.font='16px sans-serif';x.fillStyle='#fff'
        all.forEach((f,i)=>{
          const col=320*(i%3),r=220*Math.floor(i/3)
          x.drawImage(f.thumb,col+12,r+6,296,178)
          x.fillText(f.name,col+12,r+205,296)
        })
        Sky.save('jpg',c.toDataURL('image/jpeg',.91).split(',')[1])
      }
    }
    $('jalbumSave').onclick=()=>{
      const name=$('jalbumName').value.trim().slice(0,80)
      const items=files.filter(f=>f.chosen).map(photoKeys)
      if(!name||!items.length)return toast('Введите имя и отберите кадры')
      let album=albums.find(a=>a.name===name)
      if(!album){album={name,items:[]};albums.push(album)}
      album.items=[...new Set([...album.items,...items])]
      if(store('journalEdits',{...read('journalEdits',{}),albums})){
        $('jalbum').innerHTML=options(chooseAlbum(),albums.indexOf(album));refresh()
      }
    }
    $('jcompare').onclick=()=>{
      const chosen=files.filter(f=>f.chosen)
      if(chosen.length!==2)return toast('Отметьте два кадра для сравнения')
      comparePhotos(chosen)
    }
    $('jorder').onchange=$('jcamera').onchange=$('jalbum').onchange=refresh
    refresh()
  }
  function photoMeta(f){
    const m=f.meta||{}
    const near=nearest(m.time,historyRows)
    $('jexif').textContent=[m.camera,m.lens,m.iso?'ISO '+m.iso:'',m.shutter?num(m.shutter,5,' с'):'',m.focal?num(m.focal,1,' мм'):'',
      Number.isFinite(m.time)?stamp(m.time)+(m.offset?' · UTC'+m.offset:' · принята зона устройства'):'Нет времени EXIF'].filter(Boolean).join(' · ')
    if(near){
      $('jexif').insertAdjacentHTML('beforeend',button('jmatch','К записи «'+e(historyRows[near.j].name)+'» · Δ '+num(near.delta/1000,1,' с')))
      $('jmatch').onclick=()=>{
        if(record)return toast('Завершите запись')
        const match=nearest(m.time,historyRows)
        if(!match)return
        viewing=match.j;go('log');$('seek').value=match.i+1;$('seek').oninput({target:$('seek')})
      }
    }
  }
  const sliders=['brightness','contrast','saturate']
  function colour(data,shadow,light,wb){
    for(let i=0;i<data.length;i+=4){
      const l=(data[i]*.299+data[i+1]*.587+data[i+2]*.114)/255
      const d=shadow*(1-l)**3+light*l**3
      for(let c=0;c<3;c++)data[i+c]=data[i+c]*wb[c]+d
    }
  }
  function photoKeys(f){return JSON.stringify([f.name,f.file.size,f.file.lastModified])}
  function adjust(){
    return {angle,...Object.fromEntries(sliders.map(k=>[k,+$(k).value])),flip:$('jmirror').checked,vertical:$('jflip').checked,
      shadow:+$('jshadow').value,light:+$('jlight').value,wb:$('photo').wb||[1,1,1],arrow:$('photo').arrow||null,
      brush:$('photo').brush||[],quad:$('photo').quad||null,
      straighten:+$('jtilt').value,inside:$('jinside').checked,aspect:$('jaspect').value,cx:+$('jcx').value,cy:+$('jcy').value,caption:$('jcaption').value}
  }
  function applyEdit(x={}){
    angle=x.angle||0
    for(const k of sliders)$(k).value=x[k]??100
    $('photo').brush=x.brush||[];$('photo').quad=x.quad||null
    $('jshadow').value=x.shadow||0;$('jlight').value=x.light||0
    $('photo').wb=x.wb||[1,1,1];$('photo').arrow=x.arrow||null
    $('jtilt').value=x.straighten||0;$('jinside').checked=!!x.inside
    $('jmirror').checked=!!x.flip;$('jflip').checked=!!x.vertical
    $('jaspect').value=x.aspect||'0';$('jcx').value=x.cx??50;$('jcy').value=x.cy??50
    $('jcaption').value=x.caption||''
  }
  function drawPhoto(original=false,save=true){
    const c=$('photo'),f=media[fileIndex]
    if(!c||!image||!f)return
    const max=Math.max(image.naturalWidth,image.naturalHeight)
    const scale=Math.min(1,2560/max)
    const w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale))
    let W=angle%2?h:w,H=angle%2?w:h
    const edit=adjust(),ratio=Number(edit.aspect),theta=edit.straighten*Math.PI/180
    $('jdegrees').textContent=num(edit.straighten,1,'°')
    if(edit.inside&&theta){
      const rect=insideRect(W,H,theta)
      W=Math.max(1,Math.floor(rect[0]));H=Math.max(1,Math.floor(rect[1]))
    }
    c.width=ratio?Math.max(1,Math.min(W,Math.round(H*ratio))):W
    c.height=ratio?Math.max(1,Math.min(H,Math.round(W/ratio))):H
    const ctx=c.getContext('2d')
    ctx.save()
    ctx.translate(W/2-(W-c.width)*edit.cx/100,H/2-(H-c.height)*edit.cy/100)
    ctx.scale(edit.flip?-1:1,edit.vertical?-1:1)
    ctx.rotate(angle*Math.PI/2+theta)
    if(!original)ctx.filter=sliders.map(k=>k+'('+edit[k]+'%)').join(' ')
    ctx.drawImage(image,-w/2,-h/2,w,h)
    ctx.restore()
    if(!original&&(edit.light||edit.shadow||edit.wb.some(n=>n!==1))){
      const raw=ctx.getImageData(0,0,c.width,c.height)
      colour(raw.data,edit.shadow,edit.light,edit.wb)
      ctx.putImageData(raw,0,0)
    }
    if(edit.quad&&!rectify(c,edit.quad)){c.quad=null;toast('Углы должны идти по часовой стрелке от левого верхнего')}
    if(!original&&edit.brush.length){
      ctx.save()
      ctx.globalCompositeOperation='source-atop'
      for(const [x,y,r,dark] of edit.brush){
        const px=x*c.width,py=y*c.height,radius=Math.max(1,r*Math.min(c.width,c.height))
        const gradient=ctx.createRadialGradient(px,py,0,px,py,radius)
        gradient.addColorStop(0,dark?'#00000033':'#ffffff33')
        gradient.addColorStop(1,dark?'#00000000':'#ffffff00')
        ctx.fillStyle=gradient;ctx.fillRect(px-radius,py-radius,radius*2,radius*2)
      }
      ctx.restore()
    }
    if(!original&&edit.arrow){
      const [[x,y],[u,v]]=edit.arrow.map(([a,b])=>[a*c.width,b*c.height])
      const a=Math.atan2(v-y,u-x),r=Math.max(8,Math.min(c.width,c.height)*.05)
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v)
      for(const d of [-.55,.55]){ctx.moveTo(u,v);ctx.lineTo(u-r*Math.cos(a+d),v-r*Math.sin(a+d))}
      ctx.strokeStyle='#ffe55c';ctx.lineWidth=r/4;ctx.stroke()
    }
    if(!original&&edit.caption){
      ctx.font='bold '+Math.max(10,Math.round(c.width*.04))+'px sans-serif'
      ctx.fillStyle='#102931bf';ctx.fillRect(0,c.height*.89,c.width,c.height*.11)
      ctx.fillStyle='white';ctx.fillText(edit.caption,c.width*.025,c.height*.965,c.width*.95)
    }
    $('jdims').textContent=(f.dng?'Миниатюра DNG · ':'')+image.naturalWidth+' × '+image.naturalHeight+' → '+c.width+' × '+c.height+(max>2560?' · экспорт с уменьшением':'')
    $('jdims').className=max>2560?'jwarn':''
    if(save){
      const edits=read('journalEdits',{}),id=f.editId
      if(JSON.stringify(f.edit)!==JSON.stringify(edit)){
        if(f.edit)f.undo=[...(f.undo||[]),f.edit].slice(-24)
        f.edit=edit
        store('journalEdits',{...edits,[id]:edit})
      }
      $('jundoPhoto').disabled=!f.undo?.length
    }
    if($('jhist').open){
      const x=thumbnail(c,200,150).getContext('2d')
      const data=x.getImageData(0,0,200,150).data
      const bins=Array(64).fill(0)
      for(let i=0;i<data.length;i+=4)bins[Math.floor((.299*data[i]+.587*data[i+1]+.114*data[i+2])/4)]++
      const h=$('jhistogram').getContext('2d')
      h.clearRect(0,0,320,80);h.fillStyle='#67efc7'
      bins.forEach((v,i)=>h.fillRect(i*5,80,4,-v*76/Math.max(...bins)))
    }
    if(!original&&$('jclipWarn').checked){
      const raw=ctx.getImageData(0,0,c.width,c.height)
      for(let i=0;i<raw.data.length;i+=4)if(raw.data[i]>=254||raw.data[i+1]>=254||raw.data[i+2]>=254){
        raw.data[i]=255;raw.data[i+1]=0;raw.data[i+2]=120
      }
      ctx.putImageData(raw,0,0)
    }
    if($('jgrid').checked){
      ctx.strokeStyle='#fffe';ctx.lineWidth=Math.max(1,c.width/1000)
      for(const n of [1/3,2/3]){
        ctx.beginPath();ctx.moveTo(c.width*n,0);ctx.lineTo(c.width*n,c.height);ctx.moveTo(0,c.height*n);ctx.lineTo(c.width,c.height*n);ctx.stroke()
      }
    }
  }
  function saveImage(type,estimate=false){
    const c=$('photo')
    const grid=$('jgrid').checked,warning=$('jclipWarn').checked
    if(grid||warning){$('jgrid').checked=$('jclipWarn').checked=false;drawPhoto(false,false)}
    let output=c
    if(type==='jpg'){
      output=document.createElement('canvas');output.width=c.width;output.height=c.height
      const ctx=output.getContext('2d')
      ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(c,0,0)
    }
    const encoded=output.toDataURL(type==='jpg'?'image/jpeg':'image/png',Number($('jquality').value)/100).split(',')[1]
    if(grid||warning){$('jgrid').checked=grid;$('jclipWarn').checked=warning;drawPhoto(false,false)}
    if(!encoded||encoded.length>12582912)return toast('Размер больше 9 МБ. Уменьшите область или качество')
    if(estimate)$('jsize').textContent='Примерно '+Math.ceil(encoded.length*.75/1024)+' КБ'
    else Sky.save(type,encoded)
  }
  function photo(f){
    f.editId=photoKeys(f)
    $('preview').insertAdjacentHTML('beforeend','<p id="jdims"></p><small id="jexif"></small><div class="actions">'+button('original','Удерживать для сравнения')+
      button('jundoPhoto','Отменить шаг')+'</div>'+chk('jpick','Отобрать кадр',f.chosen)+
      '<details id="jhist"><summary>Гистограмма яркости</summary><canvas id="jhistogram" width="320" height="80"></canvas></details>'+
      '<details><summary>Кадрирование, отражение и подпись</summary><div class="jfields">'+
      select('jaspect','Пропорции',[[0,'Исходные'],[1,'Квадрат'],[4/3,'4 × 3'],[16/9,'16 × 9'],[9/16,'9 × 16']])+
      input('jcx','Положение по ширине',50,'range')+input('jcy','Положение по высоте',50,'range')+
      chk('jmirror','Слева направо')+chk('jflip','Сверху вниз')+chk('jgrid','Сетка третей')+input('jcaption','Подпись копии','','text','maxlength="180"')+
      input('jtilt','Поворот',0,'range','min="-45" max="45" step=".1"')+'<span id="jdegrees"></span>'+chk('jinside','Убрать пустые углы')+
      '</div></details><details><summary>Свет и образцы цвета</summary><div class="jfields">'+
      input('jshadow','Тени',0,'range','min="-90" max="90"')+input('jlight','Светлые области',0,'range','min="-90" max="90"')+
      chk('jclipWarn','Показать пересвет розовым')+
      button('jlook','Запомнить цвет')+button('jlookApply','Применить цвет')+button('jlookBatch','Цвет на отобранные')+'</div></details>'+
      '<div class="jfields">'+select('jtool','Касание фото',[['','Просмотр'],['balance','Серая точка'],['level','Горизонт по двум точкам'],['arrow','Стрелка по двум точкам'],['sharp','Резкость участка'],['corners','Перспектива · 4 угла'],['brush','Светлая кисть'],['darken','Тёмная кисть']])+
      '</div><small id="jtoolNote"></small><details><summary>Другие параметры экспорта</summary><div class="jfields">'+input('jquality','Качество JPEG, %',91,'range','min="20" max="100"')+
      button('jestimate','Оценить размер')+button('jpng','Сохранить PNG')+'</div><small id="jsize"></small></details>')
    photoMeta(f)
    $('jpick').onchange=()=>{f.chosen=$('jpick').checked;$('jorder')?.onchange()}
    $('jhist').ontoggle=()=>{if(f===media[fileIndex])drawPhoto(false,false)}
    $('jpng').onclick=()=>saveImage('png')
    $('jestimate').onclick=()=>saveImage('jpg',true)
    $('jquality').oninput=()=>{$('jsize').textContent=''}
    const style=()=>{
      const {brightness,contrast,saturate,shadow,light,wb}=adjust()
      return {brightness,contrast,saturate,shadow,light,wb}
    }
    $('jlook').onclick=()=>{if(store('journalEdits',{...read('journalEdits',{}),preset:style()}))toast('Цвет сохранён')}
    $('jlookApply').onclick=()=>{
      const x=read('journalEdits',{}).preset
      if(!x)return toast('Сначала запомните цвет')
      applyEdit({...adjust(),...x});drawPhoto()
    }
    $('jlookBatch').onclick=()=>{
      const chosen=media.filter(g=>g.chosen)
      if(!chosen.length)return toast('Сначала отберите фотографии')
      const edits=read('journalEdits',{})
      for(const g of chosen)edits[photoKeys(g)]={...edits[photoKeys(g)],...style()}
      if(store('journalEdits',edits)){
        for(const g of chosen)g.edit=edits[photoKeys(g)]
        toast('Обновлено кадров · '+chosen.length)
      }
    }
    let first,corners=[]
    $('jtool').onchange=()=>{
      first=null;corners=[]
      $('jtoolNote').textContent=$('jtool').value==='corners'?'Отметьте четыре угла по часовой стрелке от верхнего левого':''
      $('photo').style.touchAction=['brush','darken'].includes($('jtool').value)?'none':'auto'
    }
    $('photo').onpointermove=ev=>{if(ev.buttons&&['brush','darken'].includes($('jtool').value))$('photo').onclick(ev)}
    $('photo').onclick=ev=>{
      const c=$('photo'),ctx=c.getContext('2d'),tool=$('jtool').value
      if(!tool)return
      const rect=c.getBoundingClientRect(),k=Math.min(rect.width/c.width,rect.height/c.height)
      const x=(ev.clientX-rect.left-rect.width/2)/k+c.width/2,y=(ev.clientY-rect.top-rect.height/2)/k+c.height/2
      if(x<0||y<0||x>=c.width||y>=c.height)return
      if(tool==='balance'){
        if($('jclipWarn').checked||$('jgrid').checked)return toast('Скройте пересвет и сетку перед выбором')
        const [r,g,b]=ctx.getImageData(x,y,1,1).data
        if(Math.min(r,g,b)<10)return toast('Точка слишком тёмная')
        c.wb=[r,g,b].map((v,i)=>Math.max(.25,Math.min(4,(c.wb?.[i]||1)*(r+g+b)/3/v)))
      }else if(tool==='sharp'){
        for(const g of media)if(g.thumb){
          const c2=g.thumb
          g.focus=focusScore(c2.getContext('2d').getImageData(0,0,c2.width,c2.height),x/c.width,y/c.height)
        }
        $('jtoolNote').textContent='Средний перепад яркости · '+num(f.focus,2)
        if($('jorder')){$('jorder').value='focus';$('jorder').onchange()}
      }else if(tool==='corners'){
        corners.push([x/c.width,y/c.height])
        $('jtoolNote').textContent='Углов · '+corners.length+' из 4'
        if(corners.length<4)return
        c.quad=corners;corners=[]
      }else if(tool==='brush'||tool==='darken'){
        c.brush=[...(c.brush||[]),[x/c.width,y/c.height,.075,tool==='darken']].slice(-160)
        drawPhoto();return
      }else if(!first){
        first=[x,y];$('jtoolNote').textContent='Отметьте вторую точку';return
      }else{
        if(tool==='level'){
          const tilt=(Math.atan2(y-first[1],x-first[0])*180/Math.PI+270)%180-90
          $('jtilt').value=Number($('jtilt').value)-tilt
          $('jinside').checked=true
        }else c.arrow=[[first[0]/c.width,first[1]/c.height],[x/c.width,y/c.height]]
        first=null;$('jtoolNote').textContent=''
      }
      $('jtool').value='';drawPhoto()
    }
    for(const id of ['jshadow','jlight','jclipWarn','jtilt','jinside','jaspect','jcx','jcy','jmirror','jflip','jgrid','jcaption'])$(id).oninput=()=>drawPhoto()
    $('original').onpointerdown=ev=>{ev.target.setPointerCapture(ev.pointerId);drawPhoto(true,false)}
    $('original').onlostpointercapture=()=>drawPhoto(false,false)
    $('jundoPhoto').onclick=()=>{const old=f.undo.pop();f.edit=null;applyEdit(old);drawPhoto()}
    applyEdit(f.edit||read('journalEdits',{})[f.editId]);drawPhoto()
  }


  let ticket=0
  function parseSrt(text){
    const seconds=v=>{
      const p=v.replace(',','.').split(':').map(Number)
      return p[0]*3600+p[1]*60+p[2]
    }
    const blocks=text.replace(/\r/g,'').trim().split(/\n\s*\n/)
    return blocks.map(block=>{
      const m=block.match(/^(?:\d+\n)?(\d+:\d\d:\d\d[,.]\d{3})\s*-->\s*(\d+:\d\d:\d\d[,.]\d{3})[^\n]*\n([\s\S]+)$/)
      if(!m||seconds(m[1])>=seconds(m[2]))throw Error('Проверьте временные метки SRT')
      return {start:seconds(m[1]),end:seconds(m[2]),text:m[3]}
    })
  }
  function cropRect(w,h,W,H,position=.5){
    const ratio=W/H
    const cw=Math.min(w,h*ratio),ch=Math.min(h,w/ratio)
    return [(w-cw)*position,(h-ch)/2,cw,ch]
  }
  function wave(samples,width){
    return Array.from({length:width},(_,i)=>{
      const a=Math.floor(samples.length*i/width),b=Math.floor(samples.length*(i+1)/width)
      let max=0
      for(let j=a;j<b;j++)max=Math.max(max,Math.abs(samples[j]))
      return max
    })
  }
  function fade(t,length,seconds){
    return seconds?Math.min(1,Math.max(0,t)/seconds,Math.max(0,length-t)/seconds):1
  }
  function loadVideo(src){
    return new Promise((resolve,reject)=>{
      const v=document.createElement('video')
      v.playsInline=true;v.preload='auto';v.muted=true
      v.onloadeddata=()=>resolve(v)
      v.onerror=()=>reject(Error('Не удалось декодировать часть видео'))
      v.src=src
    })
  }
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  let encoding=false
  async function encode(sources,options,trigger){
    if(encoding)return toast('Уже идёт запись копии')
    if(!globalThis.MediaRecorder||!MediaRecorder.isTypeSupported('video/webm')||!HTMLCanvasElement.prototype.captureStream)
      return toast('Сохранение WebM недоступно в этом браузере')
    if(!sources.length)return toast('Нет кадров для записи')
    trigger.disabled=true;encoding=true
    const before=trigger.textContent
    const canvas=document.createElement('canvas')
    canvas.width=options.portrait?360:640
    canvas.height=options.portrait?640:360
    const ctx=canvas.getContext('2d')
    const stream=canvas.captureStream(24)
    let audio,recorder,fail,total=0,bytes=0
    const chunks=[],loaded=[]
    function check(){
      if(fail)throw fail
      if(!trigger.isConnected||page!=='media'||document.hidden)throw Error('Запись копии прервана при выходе из редактора')
    }
    try{
      if(options.audio){
        audio=new AudioContext()
        await audio.resume()
        const destination=audio.createMediaStreamDestination()
        stream.addTrack(destination.stream.getAudioTracks()[0])
        options.destination=destination
      }
      for(const source of sources){
        check()
        const el=source.f.video?await loadVideo(source.f.url):new Image()
        loaded.push(el)
        if(!source.f.video){el.src=source.f.url;await el.decode()}
        const a=source.a||0,b=source.b??el.duration
        if(!Number.isFinite(b)||a>=b)throw Error('Неизвестная длительность части')
        total+=b-a
        if(total>60)throw Error('Для локальной копии выберите до 60 секунд')
        if(source.f.video&&a>0)await new Promise((resolve,reject)=>{
          el.onseeked=resolve;el.onerror=()=>reject(Error('Ошибка выбора кадра'));el.currentTime=a
        })
        Object.assign(source,{el,a,b})
      }
      const finish=new Promise(resolve=>{
        recorder=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:750000})
        recorder.ondataavailable=ev=>{
          chunks.push(ev.data);bytes+=ev.data.size
          if(bytes>9437184)fail=Error('Копия превысила 9 МБ. Сократите видео')
        }
        recorder.onerror=()=>{fail=Error('Не удалось записать WebM')}
        recorder.onstop=resolve
      })
      recorder.start(500)
      const videoTrack=stream.getVideoTracks()[0]
      let elapsed=0
      for(const {el,f,a,b} of sources){
        const w=f.video?el.videoWidth:el.naturalWidth,h=f.video?el.videoHeight:el.naturalHeight
        const rect=cropRect(w,h,canvas.width,canvas.height,options.position??.5)
        let gain
        if(audio&&f.video){
          gain=audio.createGain()
          gain.gain.value=options.fade?0:1
          audio.createMediaElementSource(el).connect(gain).connect(options.destination)
          el.muted=false
        }
        if(f.video)await el.play()
        const started=performance.now()
        do{
          check()
          if(performance.now()-started>(b-a+8)*1000)throw Error('Декодирование заняло слишком много времени')
          const t=f.video?Math.max(0,el.currentTime-a):(performance.now()-started)/1000
          if(gain)gain.gain.setTargetAtTime(fade(t,b-a,options.fade),audio.currentTime,.01)
          ctx.fillStyle='#102931';ctx.fillRect(0,0,canvas.width,canvas.height)
          ctx.drawImage(el,...rect,0,0,canvas.width,canvas.height)
          if(options.track){
            const s=(elapsed+t+options.shift)*1000
            const p=nearest(options.track.rows[0][0]+s,[options.track])
            const row=p&&Math.abs(p.delta)<=1000?options.track.rows[p.i]:null
            ctx.fillStyle='#102931d0';ctx.fillRect(0,canvas.height-42,canvas.width,42)
            ctx.fillStyle='white';ctx.font='19px sans-serif'
            ctx.fillText(row?'Высота '+num(row[3],1,' м')+' · скорость '+num(row[4],1,' м/с'):'Пропуск записи',12,canvas.height-15)
          }
          videoTrack.requestFrame?.()
          trigger.textContent='Копия · '+Math.min(100,Math.round(100*(elapsed+t)/total))+'%'
          if(t>=b-a||el.ended)break
          await sleep(30)
        }while(true)
        if(f.video)el.pause()
        elapsed+=b-a
      }
      // Force the final frame through the asynchronous encoder even for a
      // single still or a short clip on a busy phone.
      for(let i=0;i<3;i++){
        videoTrack.requestFrame?.()
        await sleep(70)
      }
      recorder.stop();await finish;check()
      if(!bytes)throw Error('Не удалось записать ни одного кадра')
      const file=new Blob(chunks,{type:'video/webm'})
      const reader=new FileReader()
      const value=await new Promise((resolve,reject)=>{
        reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file)
      })
      check()
      Sky.save('webm',value)
    }catch(err){error(err)}
    finally{
      if(recorder?.state==='recording')recorder.stop()
      for(const el of loaded)if(el.tagName==='VIDEO'){el.pause();el.removeAttribute('src');el.load()}
      stream.getTracks().forEach(t=>t.stop())
      if(audio)audio.close()
      encoding=false;trigger.disabled=false;trigger.textContent=before
    }
  }
  function movieTools(v,f,project){
    const box=document.createElement('details')
    box.innerHTML='<summary>Записать копию WebM</summary><small>Локальная перезапись в реальном времени до 60 с и 9 МБ. Кадр заполняет область с обрезкой краёв. Оставьте вкладку открытой. Вторая видеодорожка и субтитры не записываются.</small>'+
      '<div class="jfields">'+select('jmaterial','Исходник',[['clip','Выделенный участок'],['cuts','Сохранённые фрагменты по порядку'],['all','Все видео в порядке выбора']])+
      chk('jvertical','Вертикальный кадр 9 × 16')+input('jpan','Положение кадра',50,'range')+
      chk('jprint','Наложить высоту и скорость из выбранного журнала')+
      chk('jkeepAudio','Исходный звук браузера')+input('jfade','Затухание каждого фрагмента, с',.3,'number','min="0" max="3" step=".1"')+
      '</div><canvas id="jcrop"></canvas>'+button('jencode','Создать WebM','action')+
      button('jwave','Показать форму звука')+'<canvas id="jwaveform" width="640" height="120" hidden></canvas><small>Форма звука доступна при поддержке декодирования аудио и размере файла до 16 МБ.</small>'
    $('preview').appendChild(box)
    let lastCrop=-Infinity
    function previewFrame(event){
      if(!v.isConnected||!box.open||v.readyState<2)return
      if(event?.type==='timeupdate'&&!v.paused&&performance.now()-lastCrop<(window.previewBudget?.()||0))return
      lastCrop=performance.now()
      const c=$('jcrop'),portrait=$('jvertical').checked
      c.width=portrait?180:320;c.height=portrait?320:180
      c.getContext('2d').drawImage(v,...cropRect(v.videoWidth,v.videoHeight,c.width,c.height,+$('jpan').value/100),0,0,c.width,c.height)
    }
    box.ontoggle=$('jvertical').oninput=$('jpan').oninput=previewFrame
    v.addEventListener('timeupdate',previewFrame)
    $('jwave').onclick=async()=>{
      if(f.file.size>16777216||v.duration>180)return toast('Для просмотра выберите короткий файл до 16 МБ и 3 минут')
      const ctx=new AudioContext()
      try{
        const buffer=await ctx.decodeAudioData(await f.file.arrayBuffer())
        if(!v.isConnected)return
        const c=$('jwaveform'),x=c.getContext('2d')
        c.hidden=false;x.fillStyle='#67efc7'
        wave(buffer.getChannelData(0),640).forEach((level,i)=>x.fillRect(i,60-59*level,1,Math.max(1,118*level)))
        c.onclick=ev=>{v.currentTime=v.duration*ev.offsetX/c.clientWidth}
      }catch{toast('Браузер не смог извлечь звук')}
      finally{ctx.close()}
    }
    $('jencode').onclick=()=>{
      v.pause()
      const mode=$('jmaterial').value
      const parts=mode==='all'?media.filter(g=>g.video).map(f=>({f})):mode==='cuts'?project.cuts.map(item=>({...item,f})):[{f,a:v.first,b:v.last}]
      const track=$('jprint').checked?historyRows[$('jtrackSync').value]:null
      if($('jprint').checked&&!track)return toast('Выберите трек в разделе субтитров')
      if(track&&mode!=='clip')return toast('Для синхронного наложения выберите один участок')
      const duration=+$('jfade').value
      if(duration<0||duration>3)return toast('Укажите затухание от 0 до 3 с')
      encode(parts,{portrait:$('jvertical').checked,position:+$('jpan').value/100,track,shift:v.first+Number($('joffsetTrack').value),
        audio:$('jkeepAudio').checked,fade:duration},$('jencode'))
    }
  }

  function timeline(v,f){
    const projects=read('journalClips',{}),id=mediaId(f)
    const project=projects[id]||{cuts:[],chapters:[]}
    v.volume=projects.volume??1
    v.onvolumechange=()=>{if(v.isConnected)store('journalClips',{...read('journalClips',{}),volume:v.volume})}
    const out=$('preview')
    out.insertAdjacentHTML('beforeend','<p id="jvideo"></p><small id="jcodec"></small><div class="jthumb" id="jfilm"></div>'+
      '<div class="jfields">'+input('jin','Начало, с',0,'number','step=".001" min="0"')+input('jout','Конец, с',v.duration,'number','step=".001" min="0"')+
      select('jtempo','Скорость',[.25,.5,1,1.5,2].map(s=>[s,s+'×']),1)+
      select('jsound','Звук в копии',[[-2,'Автоматически'],[-1,'Без звука']],-2)+chk('jloop','Повтор выделения')+
      button('jplayCut','Посмотреть участок')+'</div><div class="actions">'+button('jleft','← 1 с')+button('jright','1 с →')+button('jundoCut','Отменить')+
      button('jframe','Кадр JPEG')+'</div><details open><summary>Фрагменты и главы</summary><div class="jfields">'+input('jlabel','Название')+
      button('jcut','Добавить фрагмент')+button('jchapter','Глава здесь')+'</div><div id="jcuts"></div><div id="jchapters"></div></details>'+
      '<details><summary>Субтитры и журнал</summary><div class="jfields">'+
      input('jsrt','Файл SRT','','file','accept="*/*"')+input('joffsetSrt','Сдвиг субтитров, с',0,'number','step=".1"')+
      select('jtrackSync','Трек',[['','Нет'],...historyRows.map((a,i)=>[i,a.name])])+input('joffsetTrack','Начало ролика от старта трека, с',0,'number','step=".1"')+
      '</div><p id="jvtrack"></p></details>')
    v.insertAdjacentHTML('afterend','<p id="jsub"></p>')
    const history=[]
    let single=false,cues=[],request,fps=0,dragging=null
    const extras=document.createElement('details')
    extras.innerHTML='<summary>Второй ракурс и кадры</summary>'+
      '<div class="jfields">'+select('jsecondVideo','Сравнить с',[['','Скрыть'],...media.map((g,i)=>g.video&&g!==f?[i,g.name]:null).filter(Boolean)])+
      input('jshiftVideo','Сдвиг второго ракурса, с',0,'number','step=".01"')+
      button('jbackFrame','Кадр назад')+button('jnextFrame','Кадр вперёд')+
      '</div><small>Шаг ориентировочный по частоте кадров. При переменной частоте уточните позицию вручную.</small>'+
      '<div id="jgaps"></div><div id="jscenes"></div>'
    out.appendChild(extras)
    const gaps=[]
    let last
    for(const m of media.filter(g=>g.video)){
      const n=m.name.match(/^(.*?)([0-9]+)[.][^.]+$/)
      if(n&&last&&n[1]===last[1]&&+n[2]>+last[2]+1)gaps.push('Возможный пропуск после '+last[0]+' перед '+n[0])
      last=n
    }
    $('jgaps').textContent=gaps.join(' · ')
    const pair=document.createElement('div')
    pair.className='jpair'
    v.before(pair);pair.appendChild(v)
    let second
    function sync(){
      if(!second||!v.isConnected||!Number.isFinite(second.duration))return
      const target=v.currentTime+(Number($('jshiftVideo').value)||0)
      if(target<0||target>=second.duration){second.pause();return}
      second.playbackRate=v.playbackRate
      if(Math.abs(second.currentTime-target)>.12)second.currentTime=target
      if(v.paused)second.pause()
      else if(second.paused)second.play().catch(()=>{})
    }
    $('jsecondVideo').onchange=()=>{
      if(second){second.pause();second.remove();second=null}
      const index=$('jsecondVideo').value
      if(index==='')return
      second=document.createElement('video')
      second.muted=true;second.playsInline=true;second.src=media[index].url
      second.onloadedmetadata=sync
      pair.appendChild(second)
    }
    v.onpause=v.onplay=v.onseeked=$('jshiftVideo').oninput=sync
    for(const [id,step] of [['jnextFrame',1],['jbackFrame',-1]])$(id).onclick=()=>{
      if(!fps)return toast('Частота кадров неизвестна')
      v.pause();v.currentTime=Math.min(v.duration,Math.max(0,v.currentTime+step/fps))
    }
    $('jvtrack').insertAdjacentHTML('afterend','<canvas id="jvgraph" width="720" height="140" hidden></canvas>')
    const overview=document.createElement('canvas')
    overview.id='joverview';overview.width=720;overview.height=322;overview.hidden=true
    pair.appendChild(overview)
    function update(){
      const length=v.last-v.first
      $('jin').value=v.first.toFixed(3);$('jout').value=v.last.toFixed(3)
      $('times').textContent=num(v.first,3)+' – '+num(v.last,3,' с')+' · длительность '+num(length,3,' с')
      $('jundoCut').disabled=!history.length
      const nonce=++ticket
      $('jvideo').textContent='Ищу ближайший ключевой кадр…'
      window.clipInfo=(token,data)=>{
        if(token!==nonce||!v.isConnected)return
        if(!data||!Number.isFinite(data.start)){$('jvideo').textContent='Проверка ключевого кадра недоступна. Копия может начаться раньше.';return}
        fps=Number(data.fps)||0
        const extra=Math.max(0,v.first-data.start)
        $('jvideo').textContent='Начало копии '+num(data.start,3,' с')+' · добавится '+num(extra,3,' с')+
          ' · ориентировочно '+num((v.last-data.start)/v.duration*f.file.size/1048576,2,' МБ')
        $('jcodec').textContent=[data.variable?'Возможная переменная частота по '+data.sampled+' кадрам':'',data.mime,v.videoWidth+' × '+v.videoHeight,num(data.fps,1,' кадр/с')].join(' · ')
        const audio=$('jsound')
        audio.innerHTML=options([[-2,'Автоматически'],[-1,'Без звука'],...(data.audio||[]).map(a=>[a.index,(a.language||'Дорожка')+' · '+a.index+' · '+a.mime])],audio.value)
      }
      clearTimeout(request)
      if(typeof Sky.inspectClip==='function')request=setTimeout(()=>{if(v.isConnected)Sky.inspectClip(fileIndex,Math.round(v.first*1000),nonce)},100)
      else window.clipInfo(nonce,null)
    }
    function bounds(a,b,remember=true){
      if(!Number.isFinite(a+b)||a<0||b>v.duration+.00051||Math.round(b*1000)<=Math.round(a*1000)){
        toast('Проверьте начало и конец в пределах ролика');update();return
      }
      if(remember){history.push([v.first,v.last]);if(history.length>40)history.shift()}
      v.first=a;v.last=Math.min(v.duration,b)
      update()
    }
    v.setBounds=bounds
    $('jin').onchange=$('jout').onchange=()=>bounds($('jin').valueAsNumber,$('jout').valueAsNumber)
    $('jundoCut').onclick=()=>bounds(...history.pop(),false)
    const shift=delta=>bounds(v.first+delta,v.last+delta)
    $('jleft').onclick=()=>shift(-Math.min(1,v.first))
    $('jright').onclick=()=>shift(Math.min(1,v.duration-v.last))
    $('jtempo').onchange=()=>{v.playbackRate=+$('jtempo').value}
    $('jplayCut').onclick=()=>{single=true;v.currentTime=v.first;v.play().catch(error)}
    $('jframe').onclick=()=>{
      if(v.readyState<2||!v.videoWidth)return toast('Дождитесь кадра')
      const value=thumbnail(v,v.videoWidth,v.videoHeight).toDataURL('image/jpeg',.95).split(',')[1]
      if(value&&value.length<=12582912)Sky.save('jpg',value)
      else toast('Кадр слишком большой')
    }
    function text(){
      if(!v.isConnected)return
      const sec=v.currentTime-$('joffsetSrt').valueAsNumber
      $('jsub').textContent=cues.find(c=>c.start<=sec&&c.end>sec)?.text||''
      const j=$('jtrackSync').value,track=j===''?null:historyRows[j]
      const s=v.currentTime+$('joffsetTrack').valueAsNumber
      const chart=$('jvgraph')
      overview.hidden=chart.hidden=!track
      const near=track&&nearest(track.rows[0][0]+s*1000,[track])
      if(near){
        const rows=track.rows
        const dt=rows[rows.length-1][0]-rows[0][0]||1
        const alt=rows.map(p=>p[3]).filter(Number.isFinite),hi=Math.max(...alt),lo=Math.min(...alt)
        const ctx=chart.getContext('2d')
        ctx.clearRect(0,0,720,140)
        const x=i=>700*(rows[i][0]-rows[0][0])/dt+10
        ctx.beginPath();ctx.strokeStyle=window.chartPalette?.()?.[1]||'#67efc7';ctx.lineWidth=3
        const br=new Set(track.breaks)
        rows.forEach((p,i)=>{
          if(p[3]==null)return
          const y=124-(p[3]-lo)*105/(hi-lo||1)
          if(!i||rows[i-1][3]==null||gap(rows,i,br))ctx.moveTo(x(i),y)
          else ctx.lineTo(x(i),y)
        })
        ctx.stroke()
        const validTime=Math.abs(near.delta)<=1000
        if(validTime){ctx.fillStyle='#ffbc76';ctx.fillRect(x(near.i)-2,0,4,140)}
        overview.hidden=!validTime||!rows.some(p=>p[1]!=null)
        if(!overview.hidden)plot(rows,overview,{at:near.i,br})
      }
      $('jvtrack').textContent=!track?'':!near||Math.abs(near.delta)>1000?'Нет отсчёта рядом':
        num(s,2,' с')+' · высота '+num(track.rows[near.i][3],1,' м')+' · скорость '+num(track.rows[near.i][4],1,' м/с')
    }
    window.dispatchEvent(new Event('sky-preview'))
    let lastGraph=-Infinity
    v.ontimeupdate=()=>{
      if(!v.isConnected)return
      sync()
      if(v.currentTime>=v.last&&!v.paused){
        if($('jloop').checked)v.currentTime=v.first
        else if(single){single=false;v.pause()}
      }
      if(v.paused||performance.now()-lastGraph>=(window.previewBudget?.()||0)){
        text()
        lastGraph=performance.now()
      }
    }
    v.onended=()=>{if(v.isConnected&&$('jloop').checked){v.currentTime=v.first;v.play().catch(error)}}
    $('jtrackSync').onchange=$('joffsetTrack').oninput=$('joffsetSrt').oninput=text
    $('jsrt').onchange=async ev=>{
      const file=ev.target.files[0]
      if(!file)return
      if(file.size>524288)return toast('Файл SRT должен быть меньше 512 КБ')
      try{cues=parseSrt(await file.text());text()}catch(err){error(err)}
    }
    function show(){
      for(const group of ['cuts','chapters']){
        const list=$('j'+group)
        list.replaceChildren()
        project[group].forEach((item,i)=>{
          const row=document.createElement('div')
          row.className='actions'
          row.innerHTML='<button>'+e(item.label)+' · '+num(item.a,2)+(group==='cuts'?' – '+num(item.b,2):'')+' с</button><button aria-label="Убрать">×</button>'
          row.firstElementChild.onclick=()=>{
            v.currentTime=item.a
            if(group==='cuts')bounds(item.a,item.b)
          }
          row.lastElementChild.onclick=()=>{project[group].splice(i,1);save()}
          if(group==='cuts'){
            function reorder(from,to){
              if(from==null||from===to||to<0||to>=project.cuts.length)return
              const [item]=project.cuts.splice(from,1)
              project.cuts.splice(to,0,item)
              dragging=null;save()
            }
            row.draggable=true
            row.ondragstart=ev=>{dragging=i;ev.dataTransfer.setData('text/plain',String(i))}
            row.ondragend=()=>{dragging=null}
            row.ondragover=ev=>ev.preventDefault()
            row.ondrop=ev=>{ev.preventDefault();reorder(dragging,i)}
            for(const [arrow,n] of [['↑',-1],['↓',1]]){
              const b=document.createElement('button')
              b.textContent=arrow;b.disabled=!project.cuts[i+n];b.onclick=()=>reorder(i,i+n)
              row.appendChild(b)
            }
          }
          list.appendChild(row)
        })
      }
    }
    function save(){project.name=f.name;project.duration=v.duration;store('journalClips',{...read('journalClips',{}),[id]:project});show()}
    $('jcut').onclick=()=>{project.cuts.push({a:v.first,b:v.last,label:$('jlabel').value||'Фрагмент'});save()}
    $('jchapter').onclick=()=>{project.chapters.push({a:v.currentTime,label:$('jlabel').value||'Глава'});save()}
    show();update();movieTools(v,f,project)
    const frame=document.createElement('video')
    frame.muted=true;frame.preload='auto'
    let index=0,previous
    const close=()=>{frame.removeAttribute('src');frame.load()}
    frame.onloadeddata=()=>{if(v.isConnected)frame.currentTime=v.duration/16;else close()}
    frame.onseeked=()=>{
      if(!v.isConnected||index>=8)return close()
      const t=frame.currentTime
      const pixels=thumbnail(frame,16,9).getContext('2d').getImageData(0,0,16,9).data
      if(previous&&distanceThumb(previous,pixels)>45){
        const scene=document.createElement('button')
        scene.textContent='Возможная смена сцены · '+num(t,2,' с')
        scene.onclick=()=>{v.currentTime=t;project.chapters.push({a:t,label:'Смена сцены'});save();scene.remove()}
        $('jscenes').appendChild(scene)
      }
      previous=pixels
      const b=document.createElement('button')
      b.append(thumbnail(frame),num(t,1,' с'))
      b.onclick=()=>{v.currentTime=t}
      $('jfilm').appendChild(b)
      if(++index>=8)close()
      else frame.currentTime=v.duration*(index+.5)/8
    }
    frame.src=f.url
  }
  return {calibrate,geotiff,tileReader,layerInfo,archiveCounts,beginTrack,sample,stop,render,summary,remove,add,commit,valid,switchProfile,purge,
    exportTrack,zip,insideRect,dngJpeg,preparePhotos,focusScore,cropRect,fade,wave,colour,parseNmea,inspectPhotos,photo,applyEdit,drawPhoto,saveImage,timeline,
    analyse,spatial,courseDelta,compareIndex,envelope,slice,table,convert,timestamp,gpxRead,gpxWrite,geoWrite,jsonRead,exif,nearest,stacks,parseSrt,library}
})()
if(typeof module==='object')module.exports=Journal
else {
  window.Journal=Journal
  Journal.switchProfile()
}

