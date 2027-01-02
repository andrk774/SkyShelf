'use strict'
const $=id=>document.getElementById(id)
const escapeHtml=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const e=escapeHtml
const btn=(act,label,arg='',cls='',disabled=false)=>`<button data-act="${act}" data-id="${e(arg)}" class="${cls}" ${disabled?'disabled':''}>${e(label)}</button>`
const tag=(label,warn=false)=>`<span class="tag ${warn?'warn':''}">${e(label)}</span>`
const num=(v,n=0,unit='')=>{
  if(!Number.isFinite(v))return '—'
  const convert=window.deskUnit?.(unit.trim())
  return convert?(v*convert.factor).toFixed(n)+' '+convert.label:v.toFixed(n)+unit
}
const measureCard=(name,v,n=0,unit='м')=>{
  const convert=window.deskUnit?.(unit)
  return [name+', '+(convert?.label||unit),num(Number.isFinite(v)?v*(convert?.factor||1):null,n)]
}
const cards=items=>'<div class="stats">'+items.map(([name,v,warn])=>`<div class="${warn?'low':''}">${name}<b>${e(v)}</b></div>`).join('')+'</div>'
let logScope=''
const scopedKey=key=>['tracks','draft','journalProfile','journalRoutes','journalPositions','journalEdits','journalClips','hubSuccess','hubTransfers','hubSkip','hubLabels'].includes(key)?logScope+key:key
const store=(key,value)=>{try{localStorage.setItem(scopedKey(key),JSON.stringify(value));return true}catch(_){toast('Мало места. Экспортируйте журнал и удалите старые записи.');return false}}
const read=(k,def)=>{try{return JSON.parse(localStorage.getItem(scopedKey(k)))||def}catch(_){return def}}
const pages=[
 ['home','Обзор','M3 10l9-7 9 7v10H3z M9 20v-7h6v7'],
 ['models','Модели','M8 8l8 8M8 16l8-8 M8 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M8 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
 ['log','Журнал','M5 3h14v18H5z M9 8h6M9 12h6M9 16h3'],
 ['media','Медиа','M3 4h18v16H3z M3 16l5-5 5 5 3-3 5 5 M17 8a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0'],
 ['updates','Версии','M20 10a8 8 0 1 0-2 8 M20 4v6h-6 M12 7v6l3 2']
]
const syncEnabled=typeof Sky.canSync==='function' && Sky.canSync()===true
if(syncEnabled)pages.push(['hub','Сервер','M4 4h16v6H4z M4 14h16v6H4z M7 7h2 M7 17h2'])
let models=[],products=[],firmware=[],selected,group='Все',page='home',loaded=false
let fav=read('stars',[]),check=[],compare=false,pair=[],toastTimer,confirmFn
let link={family:'—',status:'Автономная версия'}, lastHash=''
const appPages={'DJI GO':'dji-go-3','DJI GO 4':'dji-go-4','DJI Fly':'dji-fly','DJI Mimo':'dji-mimo','DJI Pilot':'dji-pilot'}
const checklist=['Проверьте корпус и пропеллеры','Снимите фиксатор подвеса','Проверьте батарею и карту памяти','Проверьте погоду и разрешения на полёт','Сверьте точку возврата в штатном приложении']
function toast(t) {
  window.deskNotice?.(t)
  $('toast').textContent=t; $('toast').hidden=false
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,4000)
}
function ask(text,fn,label) {
  const ok=$('shade').querySelector('[data-act=yes]')
  const destructive=/^(Удалить|Перенести|Снять бронь|Начать осмотр заново)/.test(text)
  ok.textContent=label||(/^Удалить/.test(text)?'Удалить':/^Перенести/.test(text)?'В корзину':/^Открыть/.test(text)?'Открыть':'Продолжить')
  ok.className=destructive?'danger':'action'
  confirmFn=fn; $('dialog').textContent=text; $('shade').hidden=false
  $('shade').querySelector('button').focus()
}
function go(where) {
  if(page==='hub' && where!=='hub')$('hubPassword').value=''
  if(where!=='training')document.body.classList.remove('showcase')
  window.deskVisit?.(where,page)
  page=where
  document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!==where)
  $('nav').innerHTML=pages.map(([p,name,path])=>`<button class="${p===where?'active':''}" data-act="${p}" aria-current="${p===where?'page':'false'}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg>${name}</button>`).join('')
  const v=$('preview').querySelector('video')
  if(v && page!=='media')v.pause()
  if(page==='media')window.refreshMediaFolder?.()
  if(page==='media'&&media[fileIndex]&&!$('preview').hasChildNodes())showMedia(fileIndex)
  if(page==='research')window.researchView()
  if(page==='equipment')window.equipmentView()
  if(page==='training')window.trainingView()
  if(page==='privacy')PublicReport.open()
  if(page==='desk')window.deskView()
  if(page==='home')home()
  if(page==='models')catalog()
  if(page==='log')journal()
  if(page==='updates'&&!$('archive').children.length)archive($('product').value?'':defaultProduct())
  if(page==='info')info()
  if(page==='hub')window.hubView()
  window.scrollTo(0,where==='models'?window.deskListTop||0:0)
}
function info(refresh=true){
  if(refresh)window.showCompatibility?.()
  $('version').innerHTML=`<b>SkyShelf 1.2.0 · ${link.family==='—'?(syncEnabled?'Hub':'Автономно'):'MSDK '+e(link.family)}</b>
  <p>${e(link.family==='—'&&syncEnabled?'Сервер подключается по вашему выбору':link.status)}. Каталог содержит ${models.length} записей и ${products.length} разделов архива.</p>
  <p>Для связи с Phantom 3 используйте сборку SDK 4.18. Для Mini 3 и Mini 4 Pro нужна сборка SDK 5.21.0. Каждой нужен ключ DJI своего пакета.</p>
  ${syncEnabled?btn('hub','Мой сервер','','action'):''}
  ${btn('url','DJI Developer','https://developer.dji.com/mobile-sdk/')}`
}
function unknownDevice(data=link){
  return data.connected&&(!data.model||Core.simple(data.model)!==Core.simple(selected.name))
}
function home(){
  const m=selected
  const unknown=unknownDevice()
  $('model').textContent=unknown?link.model||'Модель не определена':m.name
  $('badges').innerHTML=tag(m.sdk==='—'?'SDK не подтверждён':'MSDK '+m.sdk)+(m.app==='—'?'':tag(m.app))
  const launch=['DJI Fly','DJI GO 4','DJI GO'].includes(m.app)
  $('details').innerHTML=`<div class="panel"><b>Совместимость</b>
    <p>${e(m.note)}</p>
    <details><summary>Что такое MSDK?</summary><p>SDK — набор средств разработки. MSDK — его мобильная версия. Для связи с устройством требуются подходящая сборка, ключ и поддерживаемый пульт.</p></details>
    <div class="actions">${launch?btn('dji','Открыть '+m.app,m.app):''}${btn('url','Источник DJI',m.url)}</div>
    ${appPages[m.app]?btn('url','Загрузить '+m.app+' с сайта DJI','https://www.dji.com/downloads/djiapp/'+appPages[m.app],'text'):''}
    </div>`
  if(unknown){
    const pending=!link.model||/\b(series|unknown)\b/i.test(link.model)
    $('badges').innerHTML=tag(pending?'Модель не определена':'Вне каталога',true)
    $('details').innerHTML='<div class="panel">Не удалось точно определить модель подключённого устройства. Проверьте название в приложении DJI.</div>'
  }
  checks()
  dashboard()
}
function checks(){
  $('checklist').innerHTML=checklist.map((v,i)=>`<label class="${check[i]?'done':''}"><input type="checkbox" data-step="${i}" ${check[i]?'checked':''}>${v}</label>`).join('')
}
let prev=''
function dashboard(){
  const ok=link.available && selected.sdk.includes(link.family)
  const signal=link.connected
  const notice=link.family==='—'?'Без подключения к дрону':!link.available?link.status:
       !ok?'Выберите модель для SDK '+link.family:link.status
  const state=JSON.stringify([ok,signal,notice,link.model,link.camera,link.gimbal,link.recording,selected.name,!!record])
  if(state!==prev||!$('connection').textContent){
    $('connection').innerHTML=signal?btn('video','Видео с камеры','','action') :
      ok?btn('connect','Подключить пульт','','action'):btn('log','Посмотреть демо','','action')
    $('live').innerHTML=signal?`<h2>Данные устройства</h2><div class="panel">
      <div class="row"><b>${e(link.model||'Подключено')}</b>${tag(link.recording?'● REC':'Связь есть')}</div>
      <div id="metrics" aria-live="off"></div>
      <button data-act="snapshot" class="text">Озвучить сводку</button><output id="spokenSummary" role="status"></output>
      <div class="actions">${btn('cmd','Фото','photo','',!link.camera||link.recording)}
      ${btn('cmd',link.recording?'Стоп':'Запись',link.recording?'stop':'record','',!link.camera)}</div>
      <div class="actions">${btn('cmd','По центру','center','',!link.gimbal)}${btn('cmd','Вниз','down','',!link.gimbal)}</div>
      ${btn('track',record?'Завершить журнал':'Записать телеметрию','','action')}
      <div id="instruments"></div><div id="coords"></div></div>`:
      `<div class="panel"><b>${e(notice)}</b><p>${ok?'Разрешите доступ при запросе Android. Первичная регистрация требует сети.':
      'Телеметрия, камера и подвес требуют совместимой сборки с ключом DJI.'}</p>
      <div class="actions">${selected.sdk.split('+').filter(n=>n!=='—'&&n!==link.family).map(n=>btn('switch','Открыть SkyShelf SDK '+n,n)).join('')}</div>
      ${btn('info','Как подключиться' ,'','text')}</div>`
    if(signal){
      const disabled=[...$('live').querySelectorAll('[data-act=cmd]:disabled')]
      if(disabled.length){
        const reasons=disabled.map(b=>b.textContent+' · '+(['center','down'].includes(b.dataset.id)?'нужен доступный подвес':!link.camera?'нужна доступная камера':'сначала завершите запись видео'))
        $('metrics').insertAdjacentHTML('afterend','<details><summary>ⓘ Почему кнопки недоступны?</summary>'+reasons.map(s=>'<p>'+e(s)+'</p>').join('')+'</details>')
      }
    }
    prev=state
  }
  if(signal){
    $('metrics').innerHTML=cards([['АКБ, %',num(link.battery),Number.isFinite(link.battery)&&link.battery<25],['Батарея, В',num(link.voltage,2)],['Нагрев, °C',num(link.temp,1)],measureCard('Высота',link.altitude,1),measureCard('Скорость',link.speed,1,'м/с'),['Спутники',num(link.satellites)],['Подвес, °',num(link.pitch)],['Камера',link.camera?'Есть':'—'],['Подвес',link.gimbal?'Есть':'—']])
    const cell=Array.isArray(link.cells)?link.cells.filter(Number.isFinite):[]
    const motion=link.airborne===true?'В воздухе':link.airborne===false?'На земле':''
    const motors=link.motors===true?'Моторы включены':link.motors===false?'Моторы выключены':''
    $('instruments').innerHTML=[motion,motors,link.mode].filter(Boolean).map(x=>tag(x)).join('')+
      cards([['Курс',num(link.heading,0,'°')],measureCard('До дома',link.homeDistance),['Оценка, мин',num(Number.isFinite(link.remaining)?link.remaining/60:null,1)]])+
      (link.firmware?'<p>Версия · '+e(link.firmware)+'</p>':'')+
      (Number.isFinite(link.cycles)?'<p>Счётчик разрядов · '+num(link.cycles)+'</p>':'')+
      (cell.length?'<p>Ячейки, В · '+cell.map(c=>num(c,3)).join(' / ')+'</p><small>Разница · '+num(1000*(Math.max(...cell)-Math.min(...cell)))+' мВ</small>':'')
    $('coords').innerHTML=Core.gps(link)?btn('map',num(link.lat,5)+', '+num(link.lon,5)+'','','text'):'<small>Координаты недоступны</small>'
  }
}
function openMap(lat,lon){
  if(syncEnabled)Sky.maps(lat,lon)
  else ask('Открыть карты и передать координаты внешнему приложению? Оно может использовать интернет.',()=>Sky.maps(lat,lon))
}
function sensorLink(url,label){
  const host=new URL(url).hostname
  if(host.endsWith('.dji.com')||host==='dl.djicdn.com'||host==='terra-1-g.djicdn.com')return btn('url',label,url,'text')
  return `<span>${e(label)} · ${e(url)}</span>`
}
function closeSensors(){
  $('sensorTool').open=false
  $('sensorView').replaceChildren()
}
function showSensors(names){
  SkySensors.mount($('sensorView'),sensorLink,names)
  $('sensorTool').open=true
}
function setModel(m){
  if(m===selected)return
  selected=m
  check=[]
  prev=''
  store('selected',m.name)
  $('product').value=''
  $('archive').replaceChildren()
  closeSensors()
  pair=[]
  compare=false
}
$('sensorTool').ontoggle=()=>{
  if($('sensorTool').open&&!$('sensorView').children.length)showSensors([unknownDevice()?null:selected?.name])
}
function cameraSummary(name){
  const rows=SkySensors.rowsFor(name)
  if(!rows.length)return e(SkySensors.other[name]||'')
  return rows.map(r=>`<div>${e(r.channel)} · ${e(r.mode)} · ${e(SkySensors.size(r))} · ${e(SkySensors.basis(r))}</div>`).join('')
}
function catalog() {
  const query=$('search').value
  const term=Core.simple(query)
  const q=Core.find(models,query,group,fav)
  const extra=[]
  if(term){
    // A channel may also be a standalone camera. Keep both results, while
    // distinguishing module codes such as FC300S from FC300SE.
    const matches=new Set(SkySensors.channels.filter(r=>{
      const channel=Core.simple(r.channel)
      return Core.simple(r.model).includes(term)||(/^fc\d+[a-z]+$/.test(term)?channel.endsWith(term):channel.includes(term))
    }).map(r=>r.model))
    for(const m of Core.find(models,'',group,fav)){
      if(matches.has(m.name)&&!q.includes(m))q.push(m)
    }
    if(group==='Все'){
      for(const name of matches)if(!models.some(m=>m.name===name))extra.push(name)
    }
  }
  $('filters').innerHTML=['Все','★','4','5','Без SDK'].map(s=>btn('filter',s==='★'?'★ Мои':/^[45]$/.test(s)?'SDK '+s:s,s,s===group?'active':'')).join('')
  $('found').textContent='Найдено · '+(q.length+extra.length)
  $('comparison').innerHTML=compare?`<div class="panel"><b>${pair.length===2?'Сравнение':'Выберите две модели'}</b>
    ${pair.map(i=>`<p>${e(models[i].name)} · ${e(models[i].app)} · SDK ${e(models[i].sdk)}</p>${pair.length===2?`<small>${e(models[i].note)}</small>${cameraSummary(models[i].name)}`:''}`).join('')}
    ${btn('compare','Закрыть сравнение','','text')}</div>`:''
  $('list').innerHTML=q.map(m=>{
    const i=models.indexOf(m)
    return `<div class="panel"><div class="row"><b>${e(m.name)}</b>
      <button class="star" aria-label="Избранное, ${e(m.name)}" aria-pressed="${fav.includes(m.name)}" data-act="star" data-id="${i}">${fav.includes(m.name)?'★':'☆'}</button></div>
      ${tag(m.sdk==='—'?'SDK не подтверждён':'MSDK '+m.sdk,m.sdk==='—')}${m.app!=='—'?tag(m.app):''}
      <p>${e(m.note)}</p>${SkySensors.rowsFor(m.name).length?btn('sensor','Матрицы',i,'text'):''}
      ${compare?btn('pair',pair.includes(i)?'Убрать':'Сравнить',i,'action'):
        btn('select',m===selected&&!unknownDevice()?'К обзору':link.connected?'Подключено другое устройство':'Выбрать',i,'action',link.connected&&(m!==selected||unknownDevice()))}</div>`
  }).join('')+extra.map(name=>`<div class="panel"><b>${e(name)}</b>
    <p>Только в справочнике камер</p>${btn('sensorOnly','Матрицы',name,'action')}</div>`).join('')||'<div class="panel">Ничего не найдено. Измените фильтр или запрос.<button data-act="clearSearch">Сбросить поиск</button></div>'
}
function defaultProduct(){
  return unknownDevice()?null:selected.name
}
function archive(name) {
  const q=Core.simple($('product').value)
  const list=products.filter(m=>Core.simple(m.n).includes(q))
  const find=name&&list.find(m=>Core.simple(m.n)===Core.simple(name))
  $('archive').innerHTML=(!find&&name!==''?'<option value="">Выберите устройство</option>':'')+
    list.map(m=>`<option value="${products.indexOf(m)}" ${m===find?'selected':''}>${e(m.n)}</option>`).join('')
  $('archive').hidden=!list.length
  releases()
}
function releases(){
  const m=products[$('archive').value]
  if(!m){
    $('releases').innerHTML=$('archive').hidden?'<div class="panel">Ничего не найдено. '+btn('clearProduct','Сбросить поиск')+'</div>':
      '<p>Выберите устройство в архиве. Для некоторых моделей доступны только общие страницы DJI.</p>'
    return
  }
  const local=firmware.filter(f=>Core.simple(f.name)===Core.simple(m.n)).reverse()
  $('releases').innerHTML=`<div class="panel"><b>${e(m.n)}</b>
    <p>Локальный снимок архива. Перед обновлением проверьте текущую версию на сайте DJI. Приложение не записывает прошивку на устройство.</p>
    ${btn('url','Загрузки DJI',m.u,'action')}
    ${m.f.map(([t,u])=>btn('url',t,u,'text')).join('')}</div>
    ${local.length?'<h2>Проверенные файлы · '+local.length+'</h2>':''}
    ${local.map(f=>`<div class="panel">${tag('v'+f.version)} ${e(f.date)}<p>${e(f.note)}</p><small>${e(f.android)}</small>
      <details><summary>SHA-256 и архив</summary><p>ZIP <code>${e(f.zip)}</code></p><p>BIN <code>${e(f.bin)}</code></p>${btn('url','Архив DJI',f.url,'text')}</details></div>`).join('')}
    ${m.h.length?'<h2>Записи о версиях</h2><div class="panel">'+m.h.map(([d,v,t,u])=>`<div class="entry">${tag(v)} ${e(d)}<p>${e(t)}</p>${btn('url','Документ DJI',u,'text')}</div>`).join('')+'</div>':''}
    ${m.p.length?'<h2>Документы</h2><div class="panel">'+m.p.map(([t,u])=>btn('url',t,u,'text')).join('')+'</div>':''}`
}
window.checkedFile=hex=>{
  const matches=Core.hashMatch(firmware,hex)
  $('hash').innerHTML=`<p>${matches.length?matches.map(f=>'Совпадение · '+e(f.name)+' '+e(f.version)+(hex===f.bin?' BIN':' ZIP')).join('<br>'):'Совпадений в локальном каталоге нет.'}</p>
    <code>${e(hex)}</code><small>Сверка с локальной копией не подтверждает цифровую подпись или совместимость.</small>`
}


let historyRows=read('tracks',[]),record=null,viewing=-1
const demo={name:'Демонстрация · учебный маршрут',rows:Core.demo()}
function begin(){
  if(record){stop();return}
  if(!link.connected){toast('Сначала подключите устройство');return}
  if(historyRows.length>=20){toast('Освободите место в журнале. Лимит — 20 записей.');return}
  Journal.beginTrack()
}
function sample(){Journal.sample()}
function stop(reason){Journal.stop(reason)}
function plot(rows,c=$('route'),opt={}){
  const ctx=c.getContext('2d')
  const valid=rows.filter(r=>r[1]!=null)
  c.setAttribute('aria-label','Маршрут · точек с координатами '+valid.length+' из '+rows.length+' · скачков '+(opt.jumps?.length||0))
  c.setAttribute('role','img')
  const palette=window.chartPalette?.()
  ctx.fillStyle='#102931';ctx.fillRect(0,0,720,322)
  ctx.strokeStyle='#23434a';ctx.lineWidth=1
  ctx.beginPath()
  for(let x=0;x<720;x+=40){ctx.moveTo(x,0);ctx.lineTo(x,322)}
  for(let y=0;y<322;y+=40){ctx.moveTo(0,y);ctx.lineTo(720,y)}
  ctx.stroke()
  if(!valid.length){
    c.coords=[]
    ctx.fillStyle='#e4fffa';ctx.font='28px sans-serif';ctx.fillText('Нет координат GPS',55,150)
    return
  }
  const lon=valid[0][2],lat=valid[0][1],scale=Math.cos(lat*Math.PI/180)
  const xy=rows.map(p=>p[1]==null?null:[(((p[2]-lon)+540)%360-180)*scale,lat-p[1]])
  const x=xy.filter(Boolean).map(p=>p[0]),y=xy.filter(Boolean).map(p=>p[1])
  const w=Math.max(...x)-Math.min(...x),h=Math.max(...y)-Math.min(...y)
  const k=Math.min(610/(w||1e-9),232/(h||1e-9))
  const mx=Math.min(...x)+w/2,my=Math.min(...y)+h/2
  const coords=xy.map(p=>p&&[360+(p[0]-mx)*k,161+(p[1]-my)*k])
  c.coords=coords
  const jumps=new Set(opt.jumps)
  coords.forEach((p,i)=>{
    if(!p||!coords[i-1]||opt.br?.has(i)||(opt.br&&rows[i][0]-rows[i-1][0]>5000))return
    const speed=rows[i][4]
    ctx.strokeStyle=jumps.has(i)?'#ff7878':!opt.speeds?'#58e6ba':speed==null?'#96a2a6':speed<2?'#6bbaff':speed<8?'#58e6ba':'#ffe075'
    if(palette){
      const kind=jumps.has(i)?3:!opt.speeds?1:speed==null?4:speed<2?0:speed<8?1:2
      ctx.strokeStyle=palette[kind]
      ctx.setLineDash([[8,4],[],[2,3],[10,3,2,3],[3,6]][kind])
    }
    ctx.beginPath();ctx.lineWidth=5;ctx.moveTo(...coords[i-1]);ctx.lineTo(...p);ctx.stroke()
  })
  ctx.setLineDash([])
  const ok=coords.filter(Boolean)
  for (const [p,r,color] of [[ok[0],12,'#fff'],[opt.at==null?ok[ok.length-1]:coords[opt.at],10,'#ffae61']]) {
    if(!p)continue
    ctx.beginPath();ctx.arc(p[0],p[1],r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()
  }
  ctx.fillStyle='#b5dbd8';ctx.font='21px sans-serif';ctx.fillText('С ↑',22,36)
}
function current(){return record||historyRows[viewing]||demo}
function summary(t){Journal.summary(t)}
function journal(){Journal.render()}
let media=[],fileIndex=-1,image=null,angle=0
function restore(){Journal.applyEdit();Journal.drawPhoto()}
function draw(){Journal.drawPhoto()}
function showMedia(i){
  const f=media[i]
  $('preview').querySelector('video')?.pause()
  fileIndex=i;image=null
  $('edit').hidden=true
  $('album').innerHTML=media.map((v,j)=>btn('file',(j+1)+(v.video?' · Видео':' · Фото'),j,i===j?'active':'')).join('')
  $('preview').innerHTML=`<details class="filename"><summary>${e(f.name)}</summary><p>${e(f.name)}</p></details>`
  if(f.video){
    const v=document.createElement('video')
    v.controls=true;v.playsInline=true;v.src=f.url;v.preload='metadata'
    v.onerror=()=>toast('Видеоформат не поддерживается устройством')
    v.onloadedmetadata=()=>{
      if(!v.isConnected||!Number.isFinite(v.duration))return
      $('preview').insertAdjacentHTML('beforeend',`<div class="actions">${btn('mark','Начало','start')}${btn('mark','Конец','end')}</div><p id="times"></p>${btn('clip','Экспорт MP4','','action')}<small>Выберите момент на шкале и нажмите «Начало» или «Конец». Начало копии будет с ближайшего предыдущего ключевого кадра.</small>`)
      v.first=0;v.last=v.duration;Journal.timeline(v,f)
    }
    $('preview').appendChild(v)
  }else{
    const img=new Image()
    img.onload=()=>{
      if(!media[i]||f!==media[i]||i!==fileIndex)return
      image=img; $('edit').hidden=false; $('preview').insertAdjacentHTML('beforeend','<canvas id="photo"></canvas>')
      Journal.photo(f)
    }
    img.onerror=()=>toast('Не удалось прочитать фото')
    img.src=f.url
  }
}
$('pick').onchange=ev=>{
  const files=Array.from(ev.target.files).slice(0,12)
  if(!files.length)return
  media.forEach(f=>URL.revokeObjectURL(f.url))
  media=files.map(f=>({file:f,name:f.name,url:URL.createObjectURL(f),video:f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)}))
  Journal.preparePhotos(media).catch(()=>toast('Не удалось открыть подборку'))
}
$('edit').oninput=draw
function savePhoto(){Journal.saveImage('jpg')}

$('search').oninput=catalog
$('product').oninput=()=>archive('')
$('archive').onchange=releases
$('checklist').onchange=ev=>{check[ev.target.dataset.step]=ev.target.checked; checks()}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-act]')
  if(!b||b.disabled||!loaded)return
  const a=b.dataset.act,id=b.dataset.id,i=Number(id)
  if(pages.some(p=>p[0]===a)||['info','research','training','equipment','desk','privacy'].includes(a)){go(a);return}
  switch(a){
    case 'switch':Sky.companion(id,selected.name);break
    case 'import':$('jfile').click();break
    case 'connect': Sky.connect();break
    case 'cmd': if(link.connected)Sky.command(id);break
    case 'video': if(link.connected)Sky.video();break
    case 'dji': Sky.launchDJI(id);break
    case 'url':
      if(!syncEnabled)ask('Открыть сайт '+new URL(id).hostname+' во внешнем браузере? Для этого может потребоваться интернет.',()=>Sky.open(id),'Открыть')
      else Sky.open(id)
      break
    case 'verify': Sky.firmware();break
    case 'reset': check=[];checks();break
    case 'snapshot':{
      const summary=[...$('metrics').querySelectorAll('.stats>div')].map(n=>n.firstChild.textContent+' '+n.lastChild.textContent)
      $('spokenSummary').textContent='На '+new Date().toLocaleTimeString('ru-RU')+' · '+summary.join(' · ')
      break
    }
    case 'clearProduct':$('product').value='';archive(defaultProduct());$('product').focus();break
    case 'clearSearch':group='Все';$('search').value='';catalog();$('search').focus();break
    case 'filter': group=id;catalog();break
    case 'star': {
      const name=models[i].name
      fav=fav.includes(name)?fav.filter(s=>s!==name):fav.concat(name)
      store('stars',fav);catalog();break
    }
    case 'sensorOnly':
    case 'sensor':
      showSensors([a==='sensorOnly'?id:models[i].name])
      $('sensorTool').scrollIntoView({block:'start'})
      break
    case 'compare':compare=!compare;pair=[];closeSensors();catalog();break
    case 'pair':
      if(pair.includes(i))pair=pair.filter(n=>n!==i)
      else pair=pair.slice(-1).concat(i)
      catalog()
      closeSensors()
      if(pair.length===2){
        const names=pair.map(n=>models[n].name)
        if(names.every(name=>SkySensors.rowsFor(name).length))showSensors(names)
        window.scrollTo(0,0)
      }
      break
    case 'select':
      if(link.connected&&(models[i]!==selected||unknownDevice()))break
      setModel(models[i])
      go('home');break
    case 'map':if(Core.gps(link))openMap(link.lat,link.lon);break
    case 'lastmap':{
      const point=current().rows.slice().reverse().find(p=>p[1]!=null)
      if(point)openMap(point[1],point[2]);break
    }
    case 'track':begin();break
    case 'export':{
      const t=current()
      if(t!==demo)Journal.exportTrack(t,id)
      break
    }
    case 'show':{
      const top=$('tracks').scrollTop,filter=$('jfilters')
      const values=filter?[...filter.querySelectorAll('input,select')].map(f=>[f.id,f.value,f.checked]):[]
      window.deskRemember?.(historyRows[i]);viewing=i;journal()
      if(filter&&$('jfilters')){
        $('jfilters').open=filter.open
        for(const [key,v,checked] of values){
          $(key).value=v
          if($(key).type==='checkbox')$(key).checked=checked
        }
        $('jfilters').dispatchEvent(new Event('input'))
        $('tracks').scrollTop=top
      }
      window.scrollTo(0,0);break
    }
    case 'remove':
      ask('Перенести «'+(historyRows[i]?.name||'Без названия')+'» в корзину?',()=>Journal.remove(i));break
    case 'purge':
      if(syncEnabled && window.hasHubSession()){toast('Сначала выйдите из учётной записи сервера');break}
      window.deskPurge(()=>{
        if(syncEnabled&&window.hasHubSession())return toast('Сначала выйдите из учётной записи сервера')
        Promise.resolve(window.Journal?.purge?.()).then(()=>{Sky.forgetMediaFolder?.();localStorage.clear();location.reload()}).catch(()=>toast('Не удалось очистить архив'))
    });break
    case 'yes':{const apply=confirmFn;confirmFn=null;$('shade').hidden=true;apply?.();break}
    case 'cancel':$('shade').hidden=true;confirmFn=null;break
    case 'file':showMedia(i);break
    case 'jpeg':savePhoto();break
    case 'rotate':angle=(angle+1)%4;draw();break
    case 'restore':restore();break
    case 'mark':{
      const v=$('preview').querySelector('video')
      v.setBounds(id==='start'?v.currentTime:v.first,id==='end'?v.currentTime:v.last);break
    }
    case 'clip':{
      const v=$('preview').querySelector('video')
      if(v.last<=v.first){toast('Конец должен быть позже начала');break}
      v.pause()
      if(typeof Sky.clipAudio==='function')Sky.clipAudio(fileIndex,Math.round(v.first*1000),Math.round(v.last*1000),+$('jsound').value)
      else Sky.clip(fileIndex,Math.round(v.first*1000),Math.round(v.last*1000))
      break
    }
  }
})
window.useModel=name=>{
  const m=models.find(item=>item.name===name)
  if(m&&!link.connected){setModel(m);go('home')}
}
window.readTrack=text=>{
  if(record||historyRows.length>=20){toast('Нет места для новой записи');return}
  try{
    const data={name:'Импорт SkyShelf',source:'CSV',rows:Core.parseCsv(text)}
    if(Journal.add(data))go('log')
  }catch(_){toast('Файл не соответствует CSV SkyShelf')}
}
window.pauseSky=()=>{if(record)stop('Приложение свёрнуто')}
window.backSky=()=>{
  if(!$('shade').hidden){$('shade').hidden=true;confirmFn=null}
  else if(page!=='home')go('home')
  else Sky.quit()
}
window.onSky=data=>{
  const changed=!!link.connected!==!!data.connected
  const newModel=link.model!==data.model
  const oldLink=link
  link=data
  window.equipmentUpdate?.(data,oldLink)
  if(!loaded)return
  if(record&&(!link.connected||newModel))stop(link.connected?'Смена модели':'Обрыв связи')
  const wasUnknown=unknownDevice(oldLink)
  if((changed||newModel)&&link.connected&&link.model){
    const match=models.find(m=>Core.simple(m.name)===Core.simple(link.model))
    if(match && match!==selected){
      setModel(match)
      if(page==='research')window.researchView()
    }
  }
  if(page==='desk'&&(changed||newModel||oldLink.camera!==link.camera||oldLink.gimbal!==link.gimbal))window.deskConnection()
  if(changed||newModel){
    if(unknownDevice()||wasUnknown){
      check=[]
      closeSensors()
      $('product').value=''
      $('archive').replaceChildren()
    }
    if(page==='updates'&&!$('archive').children.length)archive($('product').value?'':defaultProduct())
    if(page==='equipment')window.refreshConnection()
    if(page==='models')catalog()
    if(page==='home')home()
  }
  $('status').textContent=link.connected?'На связи':link.family==='—'?(syncEnabled?'Hub':'Автономно'):'SDK '+link.family
  $('status').classList.toggle('ok',!!link.connected)
  if(page==='home')dashboard()
  if(page==='info')info(false)
  if(page==='log'&&changed)journal()
  if(record)sample()
}
Promise.all(['models','updates','firmware'].map(name=>fetch(name+'.json').then(r=>r.json()))).then(result=>{
  ;[models,products,firmware]=result
  const initial=Sky.model()||read('selected',Sky.family()==='5'?'DJI Mini 4 Pro':'DJI Phantom 3 Advanced')
  const connected=link.connected&&link.model&&models.find(m=>Core.simple(m.name)===Core.simple(link.model))
  selected=connected||models.find(m=>m.name===initial)||models[0]
  const beginView=()=>{
    loaded=true;go(window.startSection||window.startShortcut?.()||window.deskInitial?.()||'home');window.onSky(link)
  }
  if(window.deskView)beginView()
  else document.addEventListener('DOMContentLoaded',beginView,{once:true})
}).catch(()=>{$('model').textContent='Ошибка загрузки каталога. Перезапустите приложение.'})
