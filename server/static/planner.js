'use strict'
// Only the explicit save/delete callbacks touch the server. Maps stay local.
window.Planner = (()=>{
  const limit=500
  const wrap=lon=>((lon%360)+540)%360-180
  const clip=(n,lo,hi)=>Math.min(hi,Math.max(n,lo))
  const valid=p=>p && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180
  const num=input=>input.value.trim()?Number(input.value.trim().replace(',','.')):NaN
  const meters=(a,b)=>Core.dist([0,a.lat,a.lon],[0,b.lat,b.lon])
  const distance=n=>n<1000?`${Math.round(n)} м`:`${(n/1000).toFixed(2)} км`
  const txt=p=>`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`
  const clean=n=>Number(n.toFixed(7))
  const point=p=>({lat:p.lat,lon:p.lon})

  // Choose the shorter enclosing arc, including routes crossing the date line.
  function extent(points) {
    const lons=points.map(p=>p.lon).sort((a,b)=>a-b)
    let gap=lons[0]+360-lons[lons.length-1],start=lons[0],top=-90,bottom=90
    for(let i=0;i<points.length;i++) {
      top=Math.max(top,points[i].lat)
      bottom=Math.min(bottom,points[i].lat)
      if(i && lons[i]-lons[i-1]>gap) {
        gap=lons[i]-lons[i-1]
        start=lons[i]
      }
    }
    return {lat:(top+bottom)/2,lon:wrap(start+(360-gap)/2),w:360-gap,h:top-bottom}
  }
  function download(name,points) {
    const ns='http://www.topografix.com/GPX/1/1'
    const doc=document.implementation.createDocument(ns,'gpx')
    const gpx=doc.documentElement
    gpx.setAttribute('version','1.1')
    gpx.setAttribute('creator','SkyShelf')
    const route=gpx.appendChild(doc.createElementNS(ns,'rte'))
    route.appendChild(doc.createElementNS(ns,'name')).textContent=name
    for(const p of points) {
      const el=route.appendChild(doc.createElementNS(ns,'rtept'))
      el.setAttribute('lat',p.lat.toFixed(7))
      el.setAttribute('lon',p.lon.toFixed(7))
    }
    const file=new Blob([new XMLSerializer().serializeToString(doc)],{type:'application/gpx+xml'})
    const link=document.createElement('a')
    link.href=URL.createObjectURL(file)
    link.download='SkyShelf-route.gpx'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),5000)
  }
  async function readRoute(file) {
    if(file.size>2097152)throw Error('Размер файла GPX не должен превышать 2 МБ.')
    const text=await file.text()
    if(/<!doctype|<!entity/i.test(text))throw Error('Директивы XML не поддерживаются.')
    const doc=new DOMParser().parseFromString(text,'application/xml')
    if(doc.documentElement.localName!=='gpx'||doc.querySelector('parsererror'))
      throw Error('Проверьте формат GPX.')
    const routes=doc.getElementsByTagNameNS('*','rte')
    if(routes.length!==1)throw Error('В GPX должен быть ровно один маршрут rte.')
    const list=Array.from(routes[0].getElementsByTagNameNS('*','rtept'))
    if(list.length<2||list.length>limit)throw Error('В маршруте должно быть от 2 до 500 точек.')
    const points=list.map(el=>({
      lat:Number((el.getAttribute('lat')||'').trim()||NaN),
      lon:Number((el.getAttribute('lon')||'').trim()||NaN)
    }))
    if(!points.every(valid))throw Error('В GPX есть некорректные координаты.')
    const title=Array.from(routes[0].children).find(el=>el.localName==='name')
    return {name:(title?title.textContent.trim():file.name).slice(0,100),points}
  }
  async function raster(file) {
    if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>12*1024*1024)
      throw Error('Выберите PNG, JPEG или WebP до 12 МБ.')
    const bitmap=await createImageBitmap(file)
    if(bitmap.width*bitmap.height>20000000||bitmap.width>8192||bitmap.height>8192) {
      bitmap.close()
      throw Error('Допустимо до 20 мегапикселей и до 8192 пикселей по каждой стороне.')
    }
    return bitmap
  }
  // A single local layer per authenticated user, separate from the server's media archive.
  function layerStore(userId,value) {
    return new Promise((resolve,reject)=>{
      if(!userId||!window.indexedDB)return reject(Error('Локальное хранилище недоступно.'))
      const open=indexedDB.open('skyshelf-local-layers',1)
      open.onupgradeneeded=()=>open.result.createObjectStore('maps')
      open.onerror=()=>reject(open.error)
      open.onsuccess=()=>{
        const db=open.result
        try {
          const tx=db.transaction('maps',value===undefined?'readonly':'readwrite')
          const maps=tx.objectStore('maps')
          const key=String(userId)
          const op=value===undefined?maps.get(key):value===null?maps.delete(key):maps.put(value,key)
          tx.oncomplete=()=>resolve(op.result)
          tx.onabort=()=>reject(tx.error)
        } catch(err){reject(err)}
        finally{db.close()}
      }
    })
  }

  const template=`
  <div class="sp-top">
    <label>Мои маршруты<select data-sp="plans"></select></label>
    <button data-sp="remove" class="sp-risk" type="button" disabled>Удалить план</button>
    <button data-sp="new" type="button">Новый</button>
  </div>
  <div class="sp-toolbar">
    <strong data-sp="length"></strong>
    <span data-sp="count"></span>
    <label data-sp="overlay-label" hidden><input type="checkbox" data-sp="overlay" checked><span></span></label>
  </div>
  <div class="sp-stage">
    <canvas data-sp="map" tabindex="0" aria-label="Карта маршрута. Стрелки перемещают карту. Плюс и минус меняют масштаб. Enter добавляет точку в центре."></canvas>
    <div class="sp-zoom">
      <button type="button" data-sp="in" aria-label="Приблизить">+</button>
      <button type="button" data-sp="out" aria-label="Отдалить">−</button>
      <button type="button" data-sp="fit" title="Показать весь маршрут" aria-label="Показать весь маршрут"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/><circle cx="12" cy="12" r="3"/></svg></button>
    </div>
    <output data-sp="cursor"></output>
  </div>
  <div class="sp-under"><span data-sp="map-title">Координатная сетка</span><button type="button" data-sp="undo">Отменить шаг</button></div>
  <p>Нажмите на схему, чтобы добавить точку. Для перемещения карты потяните её. Выберите номер точки для редактирования.</p>
  <details class="sp-layer">
    <summary>Подложка карты без интернета</summary>
    <p>Загрузите изображение с севером вверху и равномерной сеткой широт и долгот WGS84. Укажите координаты краёв в градусах. Поворот и переход через меридиан 180° не поддерживаются.</p>
    <label>Карта PNG, JPEG или WebP<input type="file" accept="image/png,image/jpeg,image/webp" data-sp="raster"></label>
    <div class="sp-bounds">
      <label>Север<input data-sp="north" inputmode="decimal" placeholder="55,78"></label>
      <label>Юг<input data-sp="south" inputmode="decimal" placeholder="55,71"></label>
      <label>Запад<input data-sp="west" inputmode="decimal" placeholder="37,5"></label>
      <label>Восток<input data-sp="east" inputmode="decimal" placeholder="37,7"></label>
    </div>
    <label><input type="checkbox" data-sp="remember">Запомнить в этом браузере</label>
    <p>Карта остаётся на устройстве. На общем компьютере не сохраняйте личные карты.</p>
    <div class="sp-row">
      <button type="button" data-sp="load">Применить</button>
      <button type="button" data-sp="fit-map">Показать карту</button>
      <button type="button" data-sp="forget">Убрать и забыть</button>
    </div>
  </details>
  <div data-sp="notice" role="status" aria-live="polite"></div>
  <div class="sp-editor">
    <label>Широта<input data-sp="lat" inputmode="decimal" placeholder="−90 … 90"></label>
    <label>Долгота<input data-sp="lon" inputmode="decimal" placeholder="−180 … 180"></label>
    <button type="button" data-sp="add">Добавить</button>
    <button type="button" data-sp="cancel" hidden>Отмена</button>
  </div>
  <div class="sp-points" data-sp="points"></div>
  <div class="sp-save">
    <label>Название маршрута<input data-sp="name" maxlength="100" autocomplete="off" placeholder="Новый маршрут"></label>
    <button class="sp-primary" type="button" data-sp="save">Сохранить</button>
  </div>
  <div class="sp-row">
    <button type="button" data-sp="export">Скачать GPX</button>
    <button type="button" data-sp="import">Открыть GPX</button>
    <input type="file" data-sp="upload" accept=".gpx,application/gpx+xml" hidden>
  </div>
  <p>План для просмотра. Расстояния рассчитаны по поверхности Земли. Маршрут не учитывает препятствия, высоту и ограничения полёта. Команды дрону не отправляются.</p>`

  function mount(host,options={}) {
    const root=document.createElement('div')
    root.className='sp-planner'
    root.innerHTML=template
    host.replaceChildren(root)
    const ui=Object.fromEntries(Array.from(root.querySelectorAll('[data-sp]')).map(el=>[el.dataset.sp,el]))
    const canvas=ui.map,ctx=canvas.getContext('2d')
    let width=0,height=0,view={lat:0,lon:0},scale=1,layer=null,drag=null,overlay=[],pendingFit=true
    let points=[],undo=[],edit=-1,plans=[],active='',dirty=false,busy=false,destroyed=false,layerRevision=0
    const notice=message=>{ui.notice.textContent=message}
    const ratio=()=>Math.max(.01,Math.cos(view.lat*Math.PI/180))
    function constrain(){
      view.lat=clip(view.lat,-90,90)
      view.lon=wrap(view.lon)
      scale=clip(scale,Math.max(width/(360*ratio()),height/180),1e7)
    }
    const project=p=>[width/2+wrap(p.lon-view.lon)*scale*ratio(),height/2-(p.lat-view.lat)*scale]
    const geo=(x,y)=>({lon:wrap(view.lon+(x-width/2)/(scale*ratio())),lat:view.lat-(y-height/2)/scale})
    function fit(mapOnly=false) {
      if(!width||!height){pendingFit=true;return}
      pendingFit=false
      const all=points.concat(ui.overlay.checked?overlay.filter(valid):[])
      let bounds
      if(all.length&&!mapOnly)bounds=extent(all)
      else if(layer) {
        const {north,south,west,east}=layer
        bounds={lat:(north+south)/2,lon:(east+west)/2,w:east-west,h:north-south}
      } else bounds={lat:0,lon:0,w:360,h:180}
      view=point(bounds)
      // A vertical or horizontal line must use the nonzero axis to choose the zoom.
      scale=(bounds.w||bounds.h)
        ? Math.min(Math.max(90,width-134)/(bounds.w*ratio()),Math.max(90,height-94)/bounds.h)
        : Math.min(width,height)/.005
      constrain();draw()
    }
    function resize(){
      width=canvas.clientWidth;height=canvas.clientHeight
      if(!width||!height)return
      const dpr=clip(window.devicePixelRatio||1,1,2)
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
      ctx.setTransform(dpr,0,0,dpr,0,0)
      if(pendingFit)fit()
      else {constrain();draw()}
    }
    function grid(horizontal){
      const units=horizontal?scale:scale*ratio()
      const ideal=(horizontal?58:100)/units
      const base=10**Math.floor(Math.log10(ideal))
      const step=base*[1,2,5,10].find(m=>m*base>=ideal)
      const half=(horizontal?height:width)/units/2
      const center=horizontal?view.lat:view.lon
      ctx.strokeStyle=layer?'#09243566':'#30515a'
      ctx.font='11px monospace'
      for(let n=Math.ceil((center-half)/step)*step;n<center+half;n+=step){
        if(horizontal&&Math.abs(n)>90)continue
        const at=horizontal?height/2-(n-center)*units:width/2+(n-center)*units
        const value=(horizontal?n:wrap(n)).toFixed(Math.max(0,-Math.floor(Math.log10(step))))+'°'
        ctx.beginPath()
        if(horizontal){ctx.moveTo(0,at);ctx.lineTo(width,at)}
        else{ctx.moveTo(at,0);ctx.lineTo(at,height)}
        ctx.stroke()
        const x=horizontal?8:at+5,y=horizontal?at-4:16
        if(y<14||y>height-32||(!horizontal&&(x<62||x>width-105)))continue
        if(layer){ctx.fillStyle='#0d2026cd';ctx.fillRect(x-2,y-11,ctx.measureText(value).width+5,15)}
        ctx.fillStyle=layer?'#fff':'#adc8ca'
        ctx.fillText(value,x,y)
      }
    }
    function stroke(list,color,dashed=false){
      const world=360*scale*ratio()
      let last=null
      ctx.beginPath()
      for(const p of list) {
        if(!valid(p)){last=null;continue}
        const [x,y]=project(p)
        if(last){
          let delta=0
          if(Math.abs(x-last[0])>world/2)delta=x>last[0]?-world:world
          ctx.moveTo(...last)
          ctx.lineTo(x+delta,y)
          if(delta){ctx.moveTo(last[0]-delta,last[1]);ctx.lineTo(x,y)}
        }
        last=[x,y]
      }
      if(dashed)ctx.setLineDash([7,4])
      ctx.strokeStyle='#0d2026b0';ctx.lineWidth=5;ctx.stroke()
      ctx.strokeStyle=color;ctx.lineWidth=2.5;ctx.stroke()
      ctx.setLineDash([])
    }
    function draw(){
      if(!width||!height||destroyed)return
      ctx.fillStyle='#122f38';ctx.fillRect(0,0,width,height)
      if(layer){
        const {west,east,south,north,bitmap}=layer
        const world=360*scale*ratio()
        const [left,top]=project({lat:north,lon:west})
        for(const x of [left-world,left,left+world])
          ctx.drawImage(bitmap,x,top,(east-west)*scale*ratio(),(north-south)*scale)
      }
      ctx.lineWidth=1;grid(false);grid(true)
      ctx.strokeStyle='#bedcdc88';ctx.beginPath()
      ctx.moveTo(width/2-6,height/2);ctx.lineTo(width/2+6,height/2)
      ctx.moveTo(width/2,height/2-6);ctx.lineTo(width/2,height/2+6);ctx.stroke()
      if(ui.overlay.checked)stroke(overlay,'#ffbc76',true)
      stroke(points,'#62f4d0')
      ctx.save()
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px system-ui'
      points.forEach((p,i)=>{
        const [x,y]=project(p)
        if(x<-20||y<-20||x>width+20||y>height+20)return
        ctx.beginPath();ctx.arc(x,y,i===edit?16:13,0,Math.PI*2)
        ctx.fillStyle=i===edit?'#ffbc76':i===0?'white':'#67efc7';ctx.fill()
        ctx.lineWidth=2;ctx.strokeStyle='#0d2026';ctx.stroke()
        ctx.fillStyle='#0d2026';ctx.fillText(String(i+1),x,y)
      })
      ctx.restore()
      ui.cursor.textContent=txt(view)
    }
    function zoom(factor,x=width/2,y=height/2){
      const before=geo(x,y)
      scale*=factor;constrain()
      const after=geo(x,y)
      view.lat+=before.lat-after.lat
      view.lon+=before.lon-after.lon
      constrain();draw()
    }
    function setOverlay(rows,title){
      overlay=(rows||[]).map(row=>({lat:row[1],lon:row[2]}))
      const label=ui['overlay-label']
      label.hidden=!overlay.some(valid)
      label.querySelector('span').textContent=title||'Трек из журнала'
      ui.overlay.checked=!label.hidden
      fit()
    }
    const position=ev=>{
      const box=canvas.getBoundingClientRect()
      return [ev.clientX-box.left,ev.clientY-box.top]
    }
    canvas.onpointerdown=ev=>{
      if(drag||ev.button!==0)return
      canvas.setPointerCapture(ev.pointerId)
      drag={id:ev.pointerId,pos:position(ev),start:point(view),moved:false,sx:scale*ratio(),sy:scale}
    }
    canvas.onpointermove=ev=>{
      const [x,y]=position(ev)
      if(!drag){const p=geo(x,y);ui.cursor.textContent=valid(p)?txt(p):txt(view);return}
      if(drag.id!==ev.pointerId)return
      const dx=x-drag.pos[0],dy=y-drag.pos[1]
      if(!drag.moved&&Math.hypot(dx,dy)<6)return
      drag.moved=true
      view={lon:drag.start.lon-dx/drag.sx,lat:drag.start.lat+dy/drag.sy}
      constrain();draw()
    }
    canvas.onpointerup=ev=>{
      if(!drag||drag.id!==ev.pointerId)return
      const {moved}=drag
      drag=null
      if(moved||busy)return
      const [x,y]=position(ev)
      const hit=points.findIndex(p=>{const [a,b]=project(p);return Math.hypot(x-a,y-b)<=15})
      if(hit>=0)select(hit)
      else changePoint(geo(x,y),false)
    }
    canvas.onlostpointercapture=ev=>{if(drag&&drag.id===ev.pointerId)drag=null}
    canvas.onpointerleave=()=>{ui.cursor.textContent=txt(view)}
    canvas.onwheel=ev=>{ev.preventDefault();if(!drag)zoom(ev.deltaY<0?1.4:1/1.4,...position(ev))}
    ui.in.onclick=()=>zoom(2)
    ui.out.onclick=()=>zoom(.5)
    ui.fit.onclick=ui.overlay.onchange=()=>fit()
    canvas.onkeydown=ev=>{
      const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
      if(ev.key==='Enter')changePoint(view,false)
      else if(['+','=','-'].includes(ev.key))zoom(ev.key==='-' ? .5 : 2)
      else if(dirs[ev.key]) {
        const [x,y]=dirs[ev.key];view=geo(width/2+x*30,height/2+y*30)
        constrain();draw()
      }else return
      ev.preventDefault()
    }

    function actions(){
      ui.add.textContent=edit<0?'Добавить':'Изменить № '+(edit+1)
      ui.cancel.hidden=edit<0
      ui.undo.disabled=busy||!undo.length
      ui.save.disabled=busy||points.length<2||(!dirty&&!!active)
      ui.save.textContent=active&&dirty?'Сохранить копию':'Сохранить'
      ui.export.disabled=busy||points.length<2
      ui.remove.disabled=busy||!active
      for(const el of [ui.add,ui.new,ui.name,ui.plans,ui.import])el.disabled=busy
      ui['fit-map'].disabled=!layer
      ui.forget.disabled=!layer
    }
    function select(i){
      edit=i
      ui.lat.value=i<0?'':points[i].lat
      ui.lon.value=i<0?'':points[i].lon
      Array.from(ui.points.children).forEach((item,index)=>item.classList.toggle('sp-current',index===edit))
      notice('')
      actions();draw()
    }
    function render(){
      const scroll=ui.points.scrollTop
      let length=0
      const items=points.map((p,i)=>{
        const item=document.createElement('div')
        const segment=i===0?0:meters(points[i-1],p)
        length+=segment
        function control(label,title,fn,disabled=false){
          const btn=document.createElement('button')
          btn.type='button'
          btn.textContent=label
          btn.title=title
          btn.setAttribute('aria-label',title)
          btn.onclick=()=>{if(!busy)fn()}
          btn.disabled=disabled
          item.appendChild(btn)
        }
        control((i+1)+' · '+txt(p),'Изменить точку '+(i+1),()=>select(i))
        const span=document.createElement('span')
        span.textContent=i?distance(segment):'Старт'
        item.appendChild(span)
        control('↑','Переместить выше',()=>move(i,i-1),i===0)
        control('↓','Переместить ниже',()=>move(i,i+1),i===points.length-1)
        control('×','Удалить точку '+(i+1),()=>{checkpoint();points.splice(i,1);render()})
        return item
      })
      ui.points.replaceChildren(...items)
      ui.points.scrollTop=scroll
      ui.length.textContent=distance(length)
      ui.count.textContent='Точки · '+points.length+' / '+limit
      select(-1)
    }
    function checkpoint(){
      if(undo.length===40)undo.shift()
      undo.push(points.slice())
      dirty=true
    }
    function move(i,j){
      checkpoint()
      const [p]=points.splice(i,1)
      points.splice(j,0,p);render()
    }
    function changePoint(p,manual){
      if(busy)return
      if(!valid(p))return notice('Широта должна быть от −90 до 90°, долгота от −180 до 180°.')
      const index=manual&&edit>=0?edit:points.length
      if(index>=limit)return notice('В маршруте уже 500 точек.')
      checkpoint()
      points[index]={lat:clean(p.lat),lon:clean(p.lon)}
      render()
      if(manual)fit()
      if(index===points.length-1)ui.points.scrollTop=ui.points.scrollHeight
    }
    ui.undo.onclick=()=>{if(undo.length){points=undo.pop();dirty=true;render()}}
    ui.add.onclick=()=>changePoint({lat:num(ui.lat),lon:num(ui.lon)},true)
    ui.cancel.onclick=()=>select(-1)
    ui.name.oninput=()=>{dirty=true;actions()}
    function setRoutes(routes){
      plans=routes.slice()
      if(active&&!plans.some(r=>String(r.id)===active)){
        active=''
        dirty=true
        notice('План удалён на сервере. Можно сохранить текущие точки заново.')
      }
      ui.plans.replaceChildren(new Option('Новый маршрут',''),
        ...plans.map(r=>new Option(r.name+' · '+r.points.length,String(r.id))))
      ui.plans.value=active
      actions()
    }
    const discard=()=>!dirty||confirm('Сбросить несохранённые изменения маршрута?')
    function loadRoute(route){
      const next=route||{name:'',points:[]}
      points=next.points.map(point)
      ui.name.value=next.name
      active=next.id==null?'':String(next.id)
      dirty=!!route&&!active
      ui.plans.value=active
      undo=[]
      render();fit()
    }
    ui.plans.onchange=()=>{
      if(discard())loadRoute(plans.find(r=>String(r.id)===ui.plans.value))
      else ui.plans.value=active
    }
    ui.new.onclick=()=>{if(discard())loadRoute()}
    async function run(fn){
      if(busy)return
      busy=true
      actions()
      try{await fn()}catch(err){notice(err.message||'Не удалось выполнить действие.')}
      finally{busy=false;actions()}
    }
    ui.save.onclick=()=>run(async()=>{
      const name=ui.name.value.trim()
      if(!name)return notice('Введите название маршрута.')
      notice('Сохранение…')
      const saved=await options.onSave(name,points.map(point))
      if(destroyed)return
      setRoutes([saved,...plans.filter(r=>r.id!==saved.id)])
      loadRoute(saved)
      notice('Маршрут сохранён на сервере.')
    })
    ui.remove.onclick=()=>run(async()=>{
      if(!active||!confirm('Удалить сохранённый маршрут с сервера? Точки останутся в редакторе.'))return
      const id=active
      await options.onDelete(id)
      if(destroyed)return
      setRoutes(plans.filter(r=>String(r.id)!==id))
    })
    ui.export.onclick=()=>download(ui.name.value.trim()||'Маршрут SkyShelf',points)
    ui.import.onclick=()=>ui.upload.click()
    ui.upload.onchange=()=>run(async()=>{
      const file=ui.upload.files[0]
      ui.upload.value=''
      if(!file)return
      const route=await readRoute(file)
      if(!destroyed&&discard())loadRoute(route)
    })

    const edges=['north','south','west','east']
    async function applyLayer(data,revision,restore){
      if(restore&&(!data||revision!==layerRevision))return
      const bitmap=await raster(data.file)
      if(destroyed||revision!==layerRevision){bitmap.close();return}
      if(layer)layer.bitmap.close()
      layer={...data,bitmap}
      ui['map-title'].textContent=data.file.name
      if(restore){
        ui.remember.checked=true
        edges.forEach(edge=>ui[edge].value=data[edge])
      }
      actions()
      if(!restore||(!points.length&&!overlay.length))fit(true)
      else draw()
    }
    ui.load.onclick=async()=>{
      const revision=++layerRevision
      const data={file:ui.raster.files[0]||(layer&&layer.file)}
      edges.forEach(edge=>data[edge]=num(ui[edge]))
      const {north,south,west,east}=data
      if(!valid({lat:north,lon:west})||!valid({lat:south,lon:east})||north<=south||west>=east)
        return notice('Проверьте границы. Севернее широта растёт, восточнее растёт долгота.')
      try{await applyLayer(data,revision,false)}
      catch(err){return notice(err.name==='Error'?err.message:'Не удалось прочитать изображение.')}
      if(destroyed||revision!==layerRevision)return
      const keep=ui.remember.checked
      notice('Карта загружена локально.')
      if(options.userId){
        try{await layerStore(options.userId,keep?data:null)}
        catch{notice('Карта открыта. Не удалось обновить локальное хранилище.')}
      }
    }
    ui['fit-map'].onclick=()=>fit(true)
    ui.forget.onclick=async()=>{
      ++layerRevision
      if(options.userId)try{await layerStore(options.userId,null)}
      catch{return notice('Не удалось очистить локальное хранилище.')}
      if(layer)layer.bitmap.close()
      layer=null
      ui.raster.value=''
      ui.remember.checked=false
      edges.forEach(edge=>ui[edge].value='')
      ui['map-title'].textContent='Координатная сетка'
      notice('Карта удалена из браузера.')
      actions();draw()
    }
    const observer=new ResizeObserver(resize)
    observer.observe(canvas)
    setRoutes(options.routes||[])
    setOverlay(options.rows,options.overlayName)
    render()
    if(options.userId)layerStore(options.userId).then(data=>applyLayer(data,0,true))
      .catch(()=>{notice('Не удалось восстановить подложку из локального хранилища.')})
    else ui.remember.disabled=true
    function destroy(){
      destroyed=true
      observer.disconnect()
      if(layer)layer.bitmap.close()
      root.remove()
    }
    return {setRoutes,setOverlay,destroy}
  }
  return {mount}
})()
