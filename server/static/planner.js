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
  const dms=v=>{
    const n=Math.round(Math.abs(v)*3600)
    return (v<0?'−':'')+Math.floor(n/3600)+'°'+Math.floor(n/60)%60+'′'+n%60+'″'
  }
  const arc=(east,west)=>east>west?east-west:east+360-west
  function segmentDistance(x,y,[x1,y1],[x2,y2]){
    const a=x2-x1,b=y2-y1
    const k=clip(((x-x1)*a+(y-y1)*b)/(a*a+b*b||1),0,1)
    return Math.hypot(x-x1-a*k,y-y1-b*k)
  }
  // Local equirectangular projection, metre tolerance, retain pinned points.
  function simplify(points,tolerance){
    const keep=new Set([0,points.length-1])
    const stack=[[0,points.length-1]]
    while(stack.length){
      const [a,b]=stack.pop()
      const map=p=>[111195*wrap(p.lon-points[a].lon)*Math.cos(points[a].lat*Math.PI/180),111195*(p.lat-points[a].lat)]
      let best=-1,error=tolerance
      for(let i=a+1;i<b;i++){
        if(points[i].pin||points[i].title){best=i;break}
        const d=segmentDistance(...map(points[i]),[0,0],map(points[b]))
        if(d>error){best=i;error=d}
      }
      if(best>0){keep.add(best);stack.push([a,best],[best,b])}
    }
    return points.filter((p,i)=>keep.has(i))
  }
  function geometry(points){
    if(points.length<3)return ''
    const origin=points[0],latScale=111194.927
    const poly=points.map(p=>[wrap(p.lon-origin.lon)*latScale*Math.cos(origin.lat*Math.PI/180),(p.lat-origin.lat)*latScale])
    const cross=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x)
    let area=0
    for(let i=1;i<poly.length;i++){
      const a=poly[i-1],b=poly[i]
      area+=cross([0,0],a,b)
      for(let j=1;j<i-1;j++){
        const c=poly[j-1],d=poly[j]
        if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)
          return 'Пересекаются отрезки '+j+'–'+(j+1)+' и '+i+'–'+(i+1)
      }
    }
    const left=meters(origin,points[points.length-1])
    if(left>.001)return 'До замыкания '+distance(left)
    if(Math.max(...poly.map(([x,y])=>Math.hypot(x,y)))>50000)return 'Участок слишком большой для оценки площади'
    const m=Math.abs(area/2)
    return 'Площадь около '+Math.round(m)+' м² · '+(m/10000).toFixed(3)+' га'
  }
  function download(name,points,onExport) {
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
      if(p.title)el.appendChild(doc.createElementNS(ns,'name')).textContent=p.title
    }
    const text=new XMLSerializer().serializeToString(doc)
    if(onExport)return onExport(text)
    const file=new Blob([text],{type:'application/gpx+xml'})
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
    if(!routes.length)throw Error('В GPX нужен маршрут rte.')
    const name=el=>Array.from(el.children).find(c=>c.localName==='name')?.textContent.trim().slice(0,100)||''
    let choice=0
    if(routes.length>1){
      const value=prompt('Выберите номер маршрута\n'+Array.from(routes).slice(0,40).map((el,i)=>(i+1)+' · '+name(el)).join('\n'),'1')
      if(value==null)throw Error('Импорт отменён')
      choice=Number(value)-1
      if(!Number.isInteger(choice)||!routes[choice])throw Error('Такого маршрута нет')
    }
    const list=Array.from(routes[choice].getElementsByTagNameNS('*','rtept'))
    if(list.length<2||list.length>limit)throw Error('В маршруте должно быть от 2 до 500 точек.')
    const points=list.map(el=>({
      title:name(el),lat:Number((el.getAttribute('lat')||'').trim()||NaN),
      lon:Number((el.getAttribute('lon')||'').trim()||NaN)
    }))
    if(!points.every(valid))throw Error('В GPX есть некорректные координаты.')
    return {name:name(routes[choice])||file.name.slice(0,100),points}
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
    <output data-sp="cursor"></output><span class="sp-scale" data-sp="scale"></span>
  </div>
  <canvas data-sp="twin" class="sp-twin" hidden></canvas>
  <small data-sp="uncovered"></small><div class="sp-under"><span data-sp="map-title">Координатная сетка</span><button type="button" data-sp="undo">Отменить шаг</button><button type="button" data-sp="redo">Вернуть шаг</button></div>
  <div data-sp="drag-preview" hidden><span data-sp="delta"></span>
    <button type="button" data-sp="apply">Переместить</button>
    <button type="button" data-sp="drop">Отменить</button></div>
  <div class="sp-row">
    <button type="button" data-sp="recover" hidden>Вернуть черновик</button>
    <label><input type="checkbox" data-sp="locked">Только просмотр</label>
    <label><input type="checkbox" data-sp="grid" checked>Сетка</label>
    <label><input type="checkbox" data-sp="dms">Градусы, минуты, секунды</label>
  </div>
  <p data-sp="area"></p>
  <details class="sp-tools">
    <summary>Измерения, заметки и копии</summary>
    <div class="sp-row">
      <label><input type="checkbox" data-sp="measure">Измерять касаниями</label>
      <button data-sp="reset-measure" type="button">Очистить промер</button>
      <span data-sp="distance"></span>
    </div>
    <div class="sp-row">
      <label>Погрешность, м<input data-sp="epsilon" value="2" type="number" min="0"></label>
      <button type="button" data-sp="simplify">Упростить путь</button>
    </div>
    <div class="sp-row">
      <label>От точки трека<input data-sp="a" value="1" type="number" min="1"></label>
      <label>До точки трека<input data-sp="b" type="number" min="2"></label>
      <button type="button" data-sp="from-track">Взять из журнала</button>
    </div>
    <div class="sp-row">
      <label>Пометка в центре<input data-sp="note" maxlength="60"></label>
      <button data-sp="remember-view" type="button">Запомнить вид</button>
      <button data-sp="forget-views" type="button">Очистить виды</button>
    </div>
    <label>Вернуться к месту<select data-sp="views"></select></label>
    <label>Сравнить с версией по синему пунктиру<select data-sp="reference"></select></label>
    <div class="sp-row">
      <label>Примечание к выбранной версии<input data-sp="comment" maxlength="100"></label>
      <button data-sp="comment-save" type="button">Запомнить примечание</button>
    </div>
    <div class="sp-miniatures" data-sp="thumbs"></div>
    <div class="sp-row">
      <label>Точка из журнала<input data-sp="deviation" type="number" min="1" value="1"></label>
      <button data-sp="deviation-check" type="button">Расстояние до плана</button>
      <span data-sp="lateral"></span>
    </div>
    <small>Виды и подписи хранятся на этом устройстве. На сервер попадают только координаты и название плана.</small>
  </details>
  <p>Нажмите на схему, чтобы добавить точку. Для перемещения карты потяните её. Касание линии вставляет точку. Потяните маркер и подтвердите новое положение. Черновик остаётся в браузере.</p>
  <details class="sp-layer">
    <summary>Подложка карты без интернета</summary>
    <p>Загрузите изображение с севером вверху и равномерной сеткой широт и долгот WGS84. Укажите координаты краёв в градусах. Для перехода через 180° укажите долготу восточного края меньше западной. Поворот не поддерживается.</p>
    <label>Карта PNG, JPEG или WebP<input type="file" accept="image/png,image/jpeg,image/webp" data-sp="raster"></label>
    <div class="sp-bounds">
      <label>Север<input data-sp="north" inputmode="decimal" placeholder="55,78"></label>
      <label>Юг<input data-sp="south" inputmode="decimal" placeholder="55,71"></label>
      <label>Запад<input data-sp="west" inputmode="decimal" placeholder="37,5"></label>
      <label>Восток<input data-sp="east" inputmode="decimal" placeholder="37,7"></label>
    </div>
    <label>Местные карты<select data-sp="atlas"></select></label>
    <div class="sp-row">
      <button type="button" data-sp="archive-map">Сохранить в подборке</button>
      <button type="button" data-sp="use-map">Открыть</button>
      <button type="button" data-sp="pair-map">Сравнить ниже</button>
      <button type="button" data-sp="drop-map">Удалить из подборки</button>
    </div>
    <p>Подборка хранится в этом браузере отдельно от текущей карты. Для удаления используйте «Удалить из подборки».</p>
    <label>Дата съёмки карты<input type="date" data-sp="captured"></label>
    <label>Непрозрачность<input type="range" min="0" max="100" value="100" data-sp="opacity"></label>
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
    <label>Подпись<input data-sp="title" maxlength="100"></label>
    <button type="button" data-sp="add">Добавить</button>
    <button type="button" data-sp="cancel" hidden>Отмена</button>
  </div>
  <div class="sp-points" data-sp="points"></div>
  <div class="sp-row">
    <button type="button" data-sp="reverse">Обратная копия</button>
    <button type="button" data-sp="close">Замкнуть контур</button>
    <button type="button" data-sp="pin">Закрепить точку</button>
  </div>  <details class="sp-tools">
    <summary>Ориентир и части маршрута</summary>
    <label>Снимок выбранной точки на время сеанса<input data-sp="landmark" type="file" accept="image/png,image/jpeg,image/webp"></label>
    <canvas data-sp="photo" hidden></canvas>
    <p>Выберите промежуточную точку, чтобы получить два отдельных файла GPX с общей вершиной.</p>
    <div class="sp-row"><button type="button" data-sp="left-gpx">Первая часть</button><button type="button" data-sp="right-gpx">Вторая часть</button></div>
  </details>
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
    root.innerHTML=options.offline?template.replace('На сервер попадают только координаты и название плана.','В файл GPX попадают координаты и подписи.'):template
    host.replaceChildren(root)
    const ui=Object.fromEntries(Array.from(root.querySelectorAll('[data-sp]')).map(el=>[el.dataset.sp,el]))
    const canvas=ui.map,ctx=canvas.getContext('2d')
    let width=0,height=0,view={lat:0,lon:0},scale=1,layer=null,drag=null,overlay=[],pendingFit=true
    let points=[],undo=[],redo=[],pending=null,edit=-1,plans=[],active='',dirty=false,busy=false,destroyed=false,layerRevision=0
    const pictures=new WeakMap()
    let labelPositions=[],atlas=[],twin=null,pairVersion=0
    const atlasKey='collection/'+options.userId
    function fill(){
      ui.atlas.replaceChildren(...atlas.map((m,i)=>new Option(m.file.name+' · '+m.captured,String(i))))
      for(const k of ['use-map','drop-map','pair-map'])ui[k].disabled=!atlas.length
    }
    fill()
    if(options.userId)layerStore(atlasKey).then(maps=>{if(maps&&!destroyed){atlas=maps;fill()}}).catch(()=>{})
    ui['archive-map'].onclick=async()=>{
      if(!layer||!options.userId||atlas.length>=8)return notice('Сначала откройте карту. В подборке до 8 карт.')
      const {bitmap,...item}=layer
      try{
        const list=[item,...atlas]
        await layerStore(atlasKey,list);atlas=list;fill()
        notice('Карта добавлена в подборку')
      }catch{notice('Не удалось сохранить карту')}
    }
    const hideTwin=()=>{
      ++pairVersion
      if(twin)twin.bitmap.close()
      twin=null;ui.twin.hidden=true;ui['pair-map'].textContent='Сравнить ниже'
    }
    ui['drop-map'].onclick=async()=>{
      const list=atlas.filter((_,i)=>i!==+ui.atlas.value)
      try{await layerStore(atlasKey,list.length?list:null);atlas=list;hideTwin();fill()}
      catch{notice('Не удалось изменить подборку')}
    }
    ui['pair-map'].onclick=async()=>{
      if(twin)return hideTwin()
      const data=atlas[ui.atlas.value],revision=++pairVersion
      try{
        const bitmap=await raster(data.file)
        if(destroyed||revision!==pairVersion){bitmap.close();return}
        twin={...data,bitmap};ui.twin.hidden=false;ui['pair-map'].textContent='Скрыть сравнение';draw()
      }catch{notice('Не удалось сравнить карты')}
    }
    ui['use-map'].onclick=()=>{
      ui.raster.value=''
      applyLayer(atlas[ui.atlas.value],++layerRevision,true).catch(()=>notice('Не удалось открыть карту'))
    }
    ui.landmark.onchange=async()=>{
      const target=points[edit]
      if(!target)return
      try{
        const bitmap=await raster(ui.landmark.files[0])
        const c=document.createElement('canvas')
        c.width=360;c.height=Math.max(1,Math.min(480,Math.round(360*bitmap.height/bitmap.width)))
        c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height);bitmap.close()
        pictures.set(target,c);if(points[edit]===target)select(edit)
      }catch{notice('Не удалось открыть снимок')}
      ui.landmark.value=''
    }
    ui['left-gpx'].onclick=()=>download((ui.name.value||'План')+' · 1',points.slice(0,edit+1),options.onExport)
    ui['right-gpx'].onclick=()=>download((ui.name.value||'План')+' · 2',points.slice(edit),options.onExport)
    const notice=message=>{ui.notice.textContent=message}
    const draftKey=options.userId?'skyshelf.route.'+options.userId:null
    function saveDraft(){
      if(!draftKey)return
      try{
        if(!dirty)localStorage.removeItem(draftKey)
        else localStorage.setItem(draftKey,JSON.stringify({name:ui.name.value,points}))
        ui.recover.hidden=true
      }catch{notice('Недостаточно места для черновика. Сохраните GPX.')}
    }
    let ruler=[],views=[],comments={}
    if(draftKey)try{
      comments=JSON.parse(localStorage.getItem(draftKey+'.comments')||'{}')||{}
    }catch{comments={}}
    function comparePlans(){
      const selected=ui.reference.value
      ui.reference.replaceChildren(new Option('Без сравнения',''),...plans.map(r=>new Option(r.name+' · '+(comments[r.id]||''),String(r.id))))
      if(plans.some(r=>String(r.id)===selected))ui.reference.value=selected
      ui.thumbs.replaceChildren()
      for(const plan of plans.slice(0,50)){
        if(!plan.points.length)continue
        const c=document.createElement('canvas'),button=document.createElement('button')
        c.width=120;c.height=64
        const ext=extent(plan.points),x=c.getContext('2d')
        const ratio=Math.cos(ext.lat*Math.PI/180),k=Math.min(108/(ext.w*ratio||1e-8),52/(ext.h||1e-8))
        x.beginPath();x.strokeStyle='#006958';x.lineWidth=2
        plan.points.forEach(p=>x.lineTo(60+wrap(p.lon-ext.lon)*ratio*k,32-(p.lat-ext.lat)*k))
        x.stroke()
        button.type='button';button.append(c,plan.name);ui.thumbs.appendChild(button)
        button.onclick=()=>{ui.reference.value=String(plan.id);ui.reference.onchange()}
      }
      ui.reference.onchange()
    }
    ui.reference.onchange=()=>{
      ui.comment.value=comments[ui.reference.value]||''
      ui['comment-save'].disabled=!draftKey||!ui.reference.value
      draw()
    }
    ui['comment-save'].onclick=()=>{
      comments[ui.reference.value]=ui.comment.value.trim()
      try{localStorage.setItem(draftKey+'.comments',JSON.stringify(comments));comparePlans()}
      catch{notice('Не удалось запомнить примечание')}
    }
    ui['deviation-check'].onclick=()=>{
      const p=overlay[num(ui.deviation)-1]
      if(points.length<2||!valid(p)){ui.lateral.textContent='Нужны план и точка трека с GPS';return}
      const calc=q=>[111195*wrap(q.lon-p.lon)*Math.cos(p.lat*Math.PI/180),111195*(q.lat-p.lat)]
      let d=Infinity
      for(let i=1;i<points.length;i++){
        if(Math.abs(wrap(points[i-1].lon-p.lon)-wrap(points[i].lon-p.lon))>180)continue
        d=Math.min(d,segmentDistance(0,0,calc(points[i-1]),calc(points[i])))
      }
      ui.lateral.textContent=Number.isFinite(d)?'Примерно '+distance(d):'Слишком далеко от плана'
    }
    function refreshViews(){
      ui.views.replaceChildren(new Option('Выберите место',''),...views.map((v,i)=>new Option(v.title,String(i))))
    }
    try{
      if(draftKey)views=JSON.parse(localStorage.getItem(draftKey+'.views')||'[]').filter(v=>valid(v.view)&&Number.isFinite(v.scale)&&typeof v.title==='string')
    }catch{views=[]}
    refreshViews()
    ui.views.onchange=()=>{
      if(!ui.views.value)return
      const v=views[Number(ui.views.value)]
      if(v){view=point(v.view);scale=v.scale;constrain();draw()}
    }
    function saveViews(){
      if(draftKey)try{localStorage.setItem(draftKey+'.views',JSON.stringify(views))}catch{notice('Не удалось записать виды карты')}
      refreshViews();draw()
    }
    ui['remember-view'].onclick=()=>{
      if(views.length>=50)return notice('Уже сохранено 50 видов')
      views.push({view:point(view),scale,title:ui.note.value.trim()||txt(view)})
      ui.note.value='';saveViews()
    }
    ui['forget-views'].onclick=()=>{if(confirmAction('Очистить сохранённые виды карты?')){views=[];saveViews()}}
    ui['reset-measure'].onclick=()=>{ruler=[];draw()}
    ui.simplify.onclick=()=>{
      const tolerance=num(ui.epsilon)
      if(!Number.isFinite(tolerance)||tolerance<0||points.length<3)return notice('Укажите погрешность и не менее трёх точек')
      const next=simplify(points,tolerance)
      checkpoint();points=next;render()
    }
    ui['from-track'].onclick=()=>{
      const a=num(ui.a),b=num(ui.b)
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<1||b>overlay.length||a>=b||b-a>=limit)
        return notice('Выберите от 2 до 500 точек подключённого трека')
      const next=overlay.slice(a-1,b)
      if(!next.every(valid))return notice('Участок содержит пропуски GPS')
      checkpoint();points=next.map(point);render();fit()
    }
    const coordsText=p=>ui.dms.checked?dms(p.lat)+' '+dms(p.lon):txt(p)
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
        bounds={lat:(north+south)/2,lon:wrap(west+arc(east,west)/2),w:arc(east,west),h:north-south}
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
        ctx.globalAlpha=Number(ui.opacity.value)/100
        for(const x of [left-world,left,left+world])
          ctx.drawImage(bitmap,x,top,arc(east,west)*scale*ratio(),(north-south)*scale)
        ctx.globalAlpha=1
      }
      if(twin){
        const stage=ui.twin,x=stage.getContext('2d')
        stage.width=width;stage.height=height
        const world=360*scale*ratio()
        const [a,b]=project({lon:twin.west,lat:twin.north})
        for(const left of [a-world,a,a+world])x.drawImage(twin.bitmap,left,b,arc(twin.east,twin.west)*scale*ratio(),(twin.north-twin.south)*scale)
      }
      ctx.lineWidth=1;if(ui.grid.checked){grid(false);grid(true)}
      ctx.strokeStyle='#bedcdc88';ctx.beginPath()
      ctx.moveTo(width/2-6,height/2);ctx.lineTo(width/2+6,height/2)
      ctx.moveTo(width/2,height/2-6);ctx.lineTo(width/2,height/2+6);ctx.stroke()
      if(ui.overlay.checked)stroke(overlay,'#ffbc76',true)
      const ref=plans.find(r=>String(r.id)===ui.reference.value)
      if(ref)stroke(ref.points,'#80a4ff',true)
      stroke(points,'#62f4d0')
      const beyond=layer&&points.filter(p=>p.lat>layer.north||p.lat<layer.south||(p.lon-layer.west+360)%360>arc(layer.east,layer.west)).length
      ui.uncovered.textContent=beyond?'Вершин вне подложки · '+beyond+'. Эти участки отмечены розовым.':''
      if(layer&&points.length>1){
        // Mask the footprint, including both wrapped copies around ±180°.
        const {west,east,south,north}=layer
        const world=360*scale*ratio()
        const [a,b]=project({lon:west,lat:north})
        ctx.save()
        ctx.beginPath();ctx.rect(0,0,width,height)
        for(const x of [a-world,a,a+world])ctx.rect(x,b,arc(east,west)*scale*ratio(),(north-south)*scale)
        ctx.clip('evenodd')
        stroke(points,'#ff9999')
        ctx.restore()
      }
      stroke(ruler,'#de9efa',true)
      ui.distance.textContent=ruler.length?distance(ruler.reduce((sum,p,i)=>sum+(i?meters(ruler[i-1],p):0),0)):''
      ctx.fillStyle='#fff';ctx.font='bold 12px system-ui'
      views.forEach(v=>{
        const [x,y]=project(v.view)
        ctx.fillStyle='#102931d0';ctx.fillRect(x,y,ctx.measureText(v.title).width+10,19)
        ctx.fillStyle='#fff';ctx.fillText(v.title,x+5,y+14)
      })
      const preview=drag?.target?drag:pending
      if(preview)stroke([points[preview.index],preview.target],'#ffbc76',true)
      ctx.save()
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 12px system-ui'
      const placed=[]
      points.forEach((p,i)=>{
        const [a,b]=project(p)
        let x=a,y=b
        for(let n=0;n<7&&placed.some(([u,v])=>Math.hypot(x-u,y-v)<28);n++){
          x=a+32*Math.cos(n);y=b+32*Math.sin(n)
        }
        if(x!==a||y!==b){ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(x,y);ctx.strokeStyle='#fff';ctx.stroke()}
        placed.push([x,y])
        if(x<-20||y<-20||x>width+20||y>height+20)return
        ctx.beginPath();ctx.arc(x,y,i===edit?16:13,0,Math.PI*2)
        ctx.fillStyle=i===edit?'#ffbc76':p.pin?'#99c4ff':layer&&(p.lat>layer.north||p.lat<layer.south||(p.lon-layer.west+360)%360>arc(layer.east,layer.west))?'#ff9999':i===0?'white':'#67efc7';ctx.fill()
        ctx.lineWidth=2;ctx.strokeStyle='#0d2026';ctx.stroke()
        ctx.fillStyle='#0d2026';ctx.fillText(String(i+1),x,y)
      })
      labelPositions=placed
      ctx.restore()
      if(preview){
        ctx.beginPath();ctx.arc(...project(preview.target),11,0,2*Math.PI)
        ctx.strokeStyle='#ffbc76';ctx.lineWidth=3;ctx.stroke()
      }
      const pxMeter=scale/111194.927,ideal=Math.min(width/3,110)/pxMeter,base=10**Math.floor(Math.log10(ideal))
      const step=base*[10,5,2,1].find(m=>m*base<=ideal)
      ui.scale.style.width=step*pxMeter+'px'
      ui.scale.textContent=step<1?Math.round(step*100)+' см':distance(step)
      ui.cursor.textContent=coordsText(view)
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
      ui.b.value=overlay.length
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
      const [x,y]=position(ev)
      const index=busy||ui.locked.checked||ui.measure.checked?-1:labelPositions.findIndex(([a,b])=>Math.hypot(a-x,b-y)<=15)
      drag={index,id:ev.pointerId,pos:position(ev),start:point(view),moved:false,sx:scale*ratio(),sy:scale}
    }
    canvas.onpointermove=ev=>{
      const [x,y]=position(ev)
      if(!drag){const p=geo(x,y);ui.cursor.textContent=valid(p)?coordsText(p):coordsText(view);return}
      if(drag.id!==ev.pointerId)return
      const dx=x-drag.pos[0],dy=y-drag.pos[1]
      if(!drag.moved&&Math.hypot(dx,dy)<6)return
      drag.moved=true
      if(drag.index>=0){
        if(!points[drag.index]?.pin&&!ui.locked.checked&&valid(geo(x,y)))drag.target=geo(x,y)
        draw();return
      }
      view={lon:drag.start.lon-dx/drag.sx,lat:drag.start.lat+dy/drag.sy}
      constrain();draw()
    }
    canvas.onpointerup=ev=>{
      if(!drag||drag.id!==ev.pointerId)return
      const {moved,index,target}=drag
      drag=null
      if(moved&&index>=0&&target&&!busy&&!ui.locked.checked){
        pending={index,target}
        ui.delta.textContent=txt(points[index])+' → '+txt(target)+' · '+distance(meters(points[index],target))
        ui['drag-preview'].hidden=false
        draw();return
      }
      if(moved||busy)return
      const [x,y]=position(ev)
      if(ui.measure.checked){
        const p=geo(x,y)
        if(valid(p)&&ruler.length<limit){ruler.push(p);draw()}
        return
      }
      if(ui.locked.checked)return
      const hit=labelPositions.findIndex(([a,b])=>Math.hypot(x-a,y-b)<=15)
      if(hit>=0)select(hit)
      else{
        const next=points.findIndex((p,i)=>{
          if(!i)return false
          const a=project(points[i-1]),b=project(p)
          return Math.abs(a[0]-b[0])<=180*scale*ratio()&&segmentDistance(x,y,a,b)<=9
        })
        const p=geo(x,y)
        if(next<0)return changePoint(p,false)
        if(points.length>=limit||!valid(p))return notice('Эту точку нельзя вставить')
        checkpoint();points.splice(next,0,{lat:clean(p.lat),lon:clean(p.lon)});render()
      }
    }
    function drop(){pending=null;ui['drag-preview'].hidden=true}
    ui.drop.onclick=()=>{drop();draw()}
    ui.apply.onclick=()=>{
      if(!pending||busy||ui.locked.checked)return
      const {index,target}=pending
      edit=index;ui.title.value=points[index].title||''
      changePoint(target,true)
    }
    ui.grid.onchange=ui.opacity.oninput=ui.dms.onchange=draw
    ui.locked.onchange=()=>{drop();render()}
    canvas.onlostpointercapture=ev=>{if(drag&&drag.id===ev.pointerId){drag=null;draw()}}
    canvas.onpointerleave=()=>{ui.cursor.textContent=coordsText(view)}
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
      ui.redo.disabled=busy||!redo.length
      ui.close.disabled=busy||points.length<3||points.length>=limit||meters(points[0],points[points.length-1])<.001
      ui.reverse.disabled=busy||points.length<2
      ui.landmark.disabled=busy||edit<0||ui.locked.checked
      ui['left-gpx'].disabled=ui['right-gpx'].disabled=busy||edit<=0||edit>=points.length-1
      ui.pin.disabled=busy||edit<0
      ui.pin.textContent=points[edit]?.pin?'Снять закрепление':'Закрепить точку'
      if(points[edit]?.pin)ui.add.disabled=true
      ui.simplify.disabled=ui['from-track'].disabled=ui.title.disabled=busy||ui.locked.checked
      if(ui.locked.checked)for(const k of ['add','undo','redo','pin','reverse','close','save','name','new','remove','import','recover'])ui[k].disabled=true
      else ui.recover.disabled=busy
      ui['fit-map'].disabled=!layer
      ui.forget.disabled=!layer
    }
    function select(i){
      edit=i
      const photo=pictures.get(points[i])
      ui.photo.hidden=!photo
      if(photo){ui.photo.width=photo.width;ui.photo.height=photo.height;ui.photo.getContext('2d').drawImage(photo,0,0)}
      ui.title.value=i<0?'':points[i].title||''
      ui.lat.value=i<0?'':points[i].lat
      ui.lon.value=i<0?'':points[i].lon
      Array.from(ui.points.children).forEach((item,index)=>item.classList.toggle('sp-current',index===edit))
      notice('')
      actions();draw()
    }
    function render(){
      drop()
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
          btn.disabled=disabled||(ui.locked.checked&&item.childElementCount>0)
          item.appendChild(btn)
        }
        control((i+1)+(p.pin?' ◆ ':' · ')+(p.title?p.title+' · ':'')+txt(p),'Изменить точку '+(i+1),()=>{
          view=point(p);constrain();select(i)
        })
        const span=document.createElement('span')
        span.textContent=i?(segment===0?'Дубль':distance(segment)+' · Σ '+distance(length)):'Старт'
        item.appendChild(span)
        control('↑','Переместить выше',()=>move(i,i-1),i===0)
        control('↓','Переместить ниже',()=>move(i,i+1),i===points.length-1)
        control('×','Удалить точку '+(i+1),()=>{checkpoint();points.splice(i,1);render()},!!p.pin)
        return item
      })
      ui.points.replaceChildren(...items)
      ui.points.scrollTop=scroll
      ui.length.textContent=distance(length)
      ui.count.textContent='Точки · '+points.length+' / '+limit
      select(-1)
      ui.area.textContent=geometry(points)
      if(dirty)saveDraft()
    }
    function checkpoint(){
      redo=[]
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
      if(busy||ui.locked.checked||manual&&points[edit]?.pin)return
      if(!valid(p))return notice('Широта должна быть от −90 до 90°, долгота от −180 до 180°.')
      const index=manual&&edit>=0?edit:points.length
      if(index>=limit)return notice('В маршруте уже 500 точек.')
      checkpoint()
      points[index]={lat:clean(p.lat),lon:clean(p.lon),title:manual?ui.title.value.trim():''}
      render()
      if(manual)fit()
      if(index===points.length-1)ui.points.scrollTop=ui.points.scrollHeight
    }
    ui.undo.onclick=()=>{if(undo.length){redo.push(points);points=undo.pop();dirty=true;render()}}
    ui.redo.onclick=()=>{if(redo.length){undo.push(points);points=redo.pop();dirty=true;render()}}
    ui.reverse.onclick=()=>{checkpoint();points.reverse();render()}
    ui.close.onclick=()=>{checkpoint();points.push(point(points[0]));render();fit()}
    ui.pin.onclick=()=>{if(edit>=0){checkpoint();points[edit]={...points[edit],pin:!points[edit].pin};render()}}
    ui.add.onclick=()=>changePoint({lat:num(ui.lat),lon:num(ui.lon)},true)
    ui.cancel.onclick=()=>select(-1)
    ui.name.oninput=()=>{dirty=true;actions();saveDraft()}
    function setRoutes(routes){
      plans=routes.slice()
      if(active&&!plans.some(r=>String(r.id)===active)){
        active=''
        dirty=true
        notice(options.offline?'План удалён с устройства.':'План удалён на сервере. Можно сохранить текущие точки заново.')
      }
      ui.plans.replaceChildren(new Option('Новый маршрут',''),
        ...plans.map(r=>new Option(r.name+' · '+r.points.length,String(r.id))))
      ui.plans.value=active
      comparePlans()
      actions()
    }
    let awaiting=''
    const confirmAction=message=>{
      if(!options.offline)return confirm(message)
      if(awaiting===message){awaiting='';return true}
      awaiting=message
      notice(message+' Для подтверждения повторите действие.')
      setTimeout(()=>{awaiting=''},4000)
      return false
    }
    const discard=()=>!dirty||confirmAction('Сбросить несохранённые изменения маршрута?')
    function loadRoute(route){
      const next=route||{name:'',points:[]}
      points=next.points.map(p=>({...point(p),title:String(p.title||'').slice(0,100),pin:!!p.pin}))
      ui.name.value=next.name
      active=next.id==null?'':String(next.id)
      dirty=!!route&&!active
      ui.plans.value=active
      undo=[];redo=[]
      render();fit();saveDraft()
    }
    if(draftKey){
      try{ui.recover.hidden=!localStorage.getItem(draftKey)}catch{}
      ui.recover.onclick=()=>{
        if(!discard())return
        try{
          const data=JSON.parse(localStorage.getItem(draftKey))
          if(!Array.isArray(data.points)||data.points.length>limit||!data.points.every(valid))throw Error()
          loadRoute(data)
          points=data.points
          render()
          notice('Черновик восстановлен на этом устройстве')
        }catch{notice('Не удалось восстановить черновик')}
      }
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
      const local=points.slice()
      const saved=await options.onSave(name,points.map(point))
      if(destroyed)return
      setRoutes([saved,...plans.filter(r=>r.id!==saved.id)])
      loadRoute({...saved,points:local})
      notice(options.offline?'План сохранён на устройстве.':'Маршрут сохранён на сервере.')
    })
    ui.remove.onclick=()=>run(async()=>{
      if(!active||!confirmAction(options.offline?'Удалить план с устройства?':'Удалить сохранённый маршрут с сервера? Точки останутся в редакторе.'))return
      const id=active
      await options.onDelete(id)
      if(destroyed)return
      setRoutes(plans.filter(r=>String(r.id)!==id))
    })
    ui.export.onclick=()=>download(ui.name.value.trim()||'Маршрут SkyShelf',points,options.onExport)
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
      ui.captured.value=data.captured||''
      const age=(Date.now()-Date.parse(data.captured))/86400000
      ui['map-title'].textContent=data.file.name+(data.captured?' · '+data.captured:'')+(age>365?' · старше года':'')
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
      const data={file:ui.raster.files[0]||(layer&&layer.file),captured:ui.captured.value}
      edges.forEach(edge=>data[edge]=num(ui[edge]))
      const {north,south,west,east}=data
      if(!valid({lat:north,lon:west})||!valid({lat:south,lon:east})||north<=south||arc(east,west)<=0||east===west)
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
      ui.raster.value='';ui.captured.value=''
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
      observer.disconnect();hideTwin()
      if(layer)layer.bitmap.close()
      root.remove()
    }
    return {setRoutes,setOverlay,destroy}
  }
  return {mount}
})()
