'use strict'
const $=id=>document.getElementById(id)
const escapeHtml=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const e=escapeHtml
const btn=(act,label,arg='',cls='',disabled=false)=>`<button data-act="${act}" data-id="${e(arg)}" class="${cls}" ${disabled?'disabled':''}>${e(label)}</button>`
const tag=(label,warn=false)=>`<span class="tag ${warn?'warn':''}">${e(label)}</span>`
const num=(v,n=0,unit='')=>Number.isFinite(v)?v.toFixed(n)+unit:'—'
const cards=items=>'<div class="stats">'+items.map(([name,v,warn])=>`<div class="${warn?'low':''}">${name}<b>${e(v)}</b></div>`).join('')+'</div>'
const store=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true}catch(_){toast('Мало места. Экспортируйте журнал и удалите старые записи.');return false}}
const read=(k,def)=>{try{return JSON.parse(localStorage.getItem(k))||def}catch(_){return def}}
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
  $('toast').textContent=t; $('toast').hidden=false
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,4000)
}
function ask(text,fn) {
  confirmFn=fn; $('dialog').textContent=text; $('shade').hidden=false
  $('shade').querySelector('button').focus()
}
function go(where) {
  if(page==='hub' && where!=='hub')$('hubPassword').value=''
  page=where
  document.querySelectorAll('main>section').forEach(s=>s.hidden=s.id!==where)
  $('nav').innerHTML=pages.map(([p,name,path])=>`<button class="${p===where?'active':''}" data-act="${p}" aria-current="${p===where?'page':'false'}"><svg viewBox="0 0 24 24"><path d="${path}"/></svg>${name}</button>`).join('')
  const v=$('preview').querySelector('video')
  if(v && page!=='media')v.pause()
  if(page==='home')home()
  if(page==='models')catalog()
  if(page==='log')journal()
  if(page==='updates')archive(selected.name)
  if(page==='info')info()
  if(page==='hub')window.hubView()
  window.scrollTo(0,0)
}
function info(){
  $('version').innerHTML=`<b>SkyShelf 1.1.1 · ${link.family==='—'?(syncEnabled?'Hub':'Автономно'):'MSDK '+e(link.family)}</b>
  <p>${e(link.family==='—'&&syncEnabled?'Сервер подключается по вашему выбору':link.status)}. Каталог содержит ${models.length} записей и ${products.length} разделов архива.</p>
  <p>Для связи с Phantom 3 используйте сборку SDK 4.18. Для Mini 3 и Mini 4 Pro нужна сборка SDK 5.21.0. Каждой нужен ключ DJI своего пакета.</p>
  ${syncEnabled?btn('hub','Мой сервер','','action'):''}
  ${btn('url','DJI Developer','https://developer.dji.com/mobile-sdk/')}`
}
function home(){
  const m=selected
  $('model').textContent=m.name
  $('badges').innerHTML=tag(m.sdk==='—'?'SDK не подтверждён':'MSDK '+m.sdk)+(m.app==='—'?'':tag(m.app))
  const launch=['DJI Fly','DJI GO 4','DJI GO'].includes(m.app)
  $('details').innerHTML=`<div class="panel"><b>Совместимость</b>
    <p>${e(m.note)}</p>
    <div class="actions">${launch?btn('dji','Открыть '+m.app,m.app):''}${btn('url','Источник DJI',m.url)}</div>
    ${appPages[m.app]?btn('url','Загрузить '+m.app+' с сайта DJI','https://www.dji.com/downloads/djiapp/'+appPages[m.app],'text'):''}
    </div>`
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
      <div id="metrics"></div>
      <div class="actions">${btn('cmd','Фото','photo','',!link.camera||link.recording)}
      ${btn('cmd',link.recording?'Стоп':'Запись',link.recording?'stop':'record','',!link.camera)}</div>
      <div class="actions">${btn('cmd','По центру','center','',!link.gimbal)}${btn('cmd','Вниз','down','',!link.gimbal)}</div>
      ${btn('track',record?'Завершить журнал':'Записать телеметрию','','action')}
      <div id="instruments"></div><div id="coords"></div></div>`:
      `<div class="panel"><b>${e(notice)}</b><p>${ok?'Разрешите доступ при запросе Android. Первичная регистрация требует сети.':
      'Телеметрия, камера и подвес требуют совместимой сборки с ключом DJI.'}</p>
      <div class="actions">${selected.sdk.split('+').filter(n=>n!=='—'&&n!==link.family).map(n=>btn('switch','Открыть SkyShelf SDK '+n,n)).join('')}</div>
      ${btn('info','Как подключиться' ,'','text')}</div>`
    prev=state
  }
  if(signal){
    $('metrics').innerHTML=cards([['АКБ, %',num(link.battery),link.battery<25],['Батарея, В',num(link.voltage,2)],['Нагрев, °C',num(link.temp,1)],['Высота, м',num(link.altitude,1)],['Скорость, м/с',num(link.speed,1)],['Спутники',num(link.satellites)],['Подвес, °',num(link.pitch)],['Камера',link.camera?'Есть':'—'],['Подвес',link.gimbal?'Есть':'—']])
    const cell=Array.isArray(link.cells)?link.cells.filter(Number.isFinite):[]
    const motion=link.airborne===true?'В воздухе':link.airborne===false?'На земле':''
    const motors=link.motors===true?'Моторы включены':link.motors===false?'Моторы выключены':''
    $('instruments').innerHTML=[motion,motors,link.mode].filter(Boolean).map(x=>tag(x)).join('')+
      cards([['Курс',num(link.heading,0,'°')],['До дома, м',num(link.homeDistance)],['Оценка, мин',num(link.remaining/60,1)]])+
      (link.firmware?'<p>Версия · '+e(link.firmware)+'</p>':'')+
      (Number.isFinite(link.cycles)?'<p>Счётчик разрядов · '+num(link.cycles)+'</p>':'')+
      (cell.length?'<p>Ячейки, В · '+cell.map(c=>num(c,3)).join(' / ')+'</p><small>Разница · '+num(1000*(Math.max(...cell)-Math.min(...cell)))+' мВ</small>':'')
    $('coords').innerHTML=Core.gps(link)?btn('map',num(link.lat,5)+', '+num(link.lon,5)+'','','text'):'<small>Координаты недоступны</small>'
  }
}
function catalog() {
  const q=Core.find(models,$('search').value,group,fav)
  $('filters').innerHTML=['Все','★','4','5','Без SDK'].map(s=>btn('filter',s==='★'?'★ Мои':/^[45]$/.test(s)?'SDK '+s:s,s,s===group?'active':'')).join('')
  $('found').textContent='Найдено · '+q.length
  $('comparison').innerHTML=compare?`<div class="panel"><b>Выберите две модели</b>
    ${pair.map(i=>`<p>${e(models[i].name)} · ${e(models[i].app)} · SDK ${e(models[i].sdk)}</p>${pair.length===2?`<small>${e(models[i].note)}</small>`:''}`).join('')}
    ${btn('compare','Закрыть сравнение','','text')}</div>`:''
  $('list').innerHTML=q.map(m=>{
    const i=models.indexOf(m)
    return `<div class="panel"><div class="row"><b>${e(m.name)}</b>
      <button class="star" aria-label="Избранное, ${e(m.name)}" aria-pressed="${fav.includes(m.name)}" data-act="star" data-id="${i}">${fav.includes(m.name)?'★':'☆'}</button></div>
      ${tag(m.sdk==='—'?'SDK не подтверждён':'MSDK '+m.sdk,m.sdk==='—')}${m.app!=='—'?tag(m.app):''}
      <p>${e(m.note)}</p>${compare?btn('pair',pair.includes(i)?'Убрать':'Сравнить',i,'action'):btn('select',m===selected?'К обзору':'Выбрать',i,'action')}</div>`
  }).join('')||'<div class="panel">Ничего не найдено. Измените фильтр или запрос.</div>'
}
function archive(name) {
  const q=Core.simple($('product').value)
  const list=products.filter(m=>Core.simple(m.n).includes(q))
  const find=list.find(m=>Core.simple(m.n)===Core.simple(name))
  $('archive').innerHTML=(!find&&name?'<option value="">Выберите устройство</option>':'')+
    list.map(m=>`<option value="${products.indexOf(m)}" ${m===find?'selected':''}>${e(m.n)}</option>`).join('')
  $('archive').hidden=!list.length
  releases()
}
function releases(){
  const m=products[$('archive').value]
  if(!m){$('releases').innerHTML='<p>Выберите устройство в архиве. Для некоторых моделей доступны только общие страницы DJI.</p>';return}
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
  record={name:link.model||'Устройство DJI',rows:[]}
  viewing=-1;sample();dashboard();journal()
}
function sample(){
  if(!record||!link.connected)return
  const now=Date.now(),rows=record.rows
  if(rows.length && now-rows[rows.length-1][0]<950)return
  rows.push(Core.point(link,now))
  if(rows.length%10===0&&!store('draft',record)){stop();return}
  if(rows.length>=3600){stop();return}
  if(page==='log')summary(record)
}
function stop(){
  if(!record)return
  const track=record
  record=null
  localStorage.removeItem('draft')
  historyRows.unshift(track)
  if(store('tracks',historyRows))toast('Запись сохранена на телефоне')
  else toast('Журнал заполнен. Экспортируйте запись до закрытия приложения.')
  viewing=0
  if(page==='log')journal()
  if(page==='home')dashboard()
}
function plot(rows,c=$('route')){
  const ctx=c.getContext('2d')
  const valid=rows.filter(r=>r[1]!=null)
  ctx.fillStyle='#102931';ctx.fillRect(0,0,720,322)
  ctx.strokeStyle='#23434a';ctx.lineWidth=1
  ctx.beginPath()
  for(let x=0;x<720;x+=40){ctx.moveTo(x,0);ctx.lineTo(x,322)}
  for(let y=0;y<322;y+=40){ctx.moveTo(0,y);ctx.lineTo(720,y)}
  ctx.stroke()
  if(!valid.length){ctx.fillStyle='#e4fffa';ctx.font='28px sans-serif';ctx.fillText('Нет координат GPS',55,150);return}
  const lon=valid[0][2],lat=valid[0][1],scale=Math.cos(lat*Math.PI/180)
  const xy=rows.map(p=>p[1]==null?null:[(((p[2]-lon)+540)%360-180)*scale,lat-p[1]])
  const x=xy.filter(Boolean).map(p=>p[0]),y=xy.filter(Boolean).map(p=>p[1])
  const w=Math.max(...x)-Math.min(...x),h=Math.max(...y)-Math.min(...y)
  const k=Math.min(610/(w||1e-9),232/(h||1e-9))
  const mx=Math.min(...x)+w/2,my=Math.min(...y)+h/2
  const coords=xy.map(p=>p&&[360+(p[0]-mx)*k,161+(p[1]-my)*k])
  ctx.strokeStyle='#58e6ba';ctx.lineWidth=5;ctx.beginPath()
  coords.forEach((p,i)=>{ if(p){ if(!coords[i-1])ctx.moveTo(...p);else ctx.lineTo(...p) } })
  ctx.stroke()
  const ok=coords.filter(Boolean)
  for (const [p,r,color] of [[ok[0],12,'#fff'],[ok[ok.length-1],8,'#ffae61']]) {
    ctx.beginPath();ctx.arc(p[0],p[1],r,0,2*Math.PI);ctx.fillStyle=color;ctx.fill()
  }
  ctx.fillStyle='#b5dbd8';ctx.font='21px sans-serif';ctx.fillText('С ↑',22,36)
}
function current(){return record||historyRows[viewing]||demo}
function summary(t,count=t.rows.length){
  const rows=t.rows.slice(0,count),st=Core.stats(rows),last=rows[rows.length-1]
  $('summary').innerHTML=cards([['Время, с',num(st.duration)],['Трек, м',num(st.meters)],['Пик, м',num(st.alt,1)],
     ['Скорость max',num(st.speed,1,' м/с')],['Точек',rows.length],['АКБ в конце',num(last&&last[5],0,'%')]])
  plot(rows)
}
function journal(){
  const t=current(),mock=t===demo
  const has=t.rows.some(p=>p[1]!=null)
  $('tracking').innerHTML=`<div class="panel">
    ${tag(record?'Идёт запись':mock?'Демо · вымышленные данные':'Сохранено на телефоне',mock)}
    <h3>${e(t.name)}</h3><canvas id="route" width="720" height="322"></canvas>
    <small>Схема пути · белая точка — старт, оранжевая — последняя позиция</small>
    ${record||t.rows.length<2?'':'<label>Путь во времени <input type="range" id="seek" min="1" max="'+t.rows.length+'" value="'+t.rows.length+'"></label>'}
    <div id="summary"></div>
    ${mock?'':`<div class="actions">${btn('export','CSV','csv')}${btn('export','GPX','gpx','',!has)}${btn('lastmap','Карта','','',!has)}</div>`}
    ${!record&&!mock?btn('remove','Удалить запись',viewing,'text'):''}
    ${link.connected||record?btn('track',record?'Завершить запись':'Начать запись','','action'):''}
    <small>Запись с пульта работает при открытом приложении. При сворачивании или разрыве связи она завершается. Экспорт может содержать координаты.</small>
    </div>`
  summary(t)
  if($('seek'))$('seek').oninput=ev=>summary(t,Number(ev.target.value))
  $('tracks').innerHTML=record?'':`<h2>Мои записи · ${historyRows.length}</h2>`+
    historyRows.map((r,i)=>btn('show',r.name+' · '+new Date(r.rows[0][0]).toLocaleString('ru-RU'),i,'action')).join('')+
    btn('import','Импорт CSV SkyShelf')+
    (!mock?btn('show','Учебный пример',-1,'text'):'')+
    (!historyRows.length?'<p>Сюда попадут записи телеметрии SkyShelf. Импорт закрытых журналов DJI не поддерживается.</p>':'')
}
let media=[],fileIndex=-1,image=null,angle=0
function restore(){
  angle=0
  ;['brightness','contrast','saturate'].forEach(k=>$(k).value=100)
  draw()
}
function draw(){
  const canvas=$('photo')
  if(!canvas||!image)return
  const scale=Math.min(1,2560/Math.max(image.naturalWidth,image.naturalHeight))
  const w=Math.round(image.naturalWidth*scale),h=Math.round(image.naturalHeight*scale)
  canvas.width=angle%2?h:w; canvas.height=angle%2?w:h
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(angle*Math.PI/2)
  ctx.filter=['brightness','contrast','saturate'].map(k=>k+'('+$(k).value+'%)').join(' ')
  ctx.drawImage(image,-w/2,-h/2,w,h)
}
function showMedia(i){
  const f=media[i]
  fileIndex=i;image=null
  $('edit').hidden=true
  $('album').innerHTML=media.map((v,j)=>btn('file',(j+1)+(v.video?' · Видео':' · Фото'),j,i===j?'active':'')).join('')
  $('preview').innerHTML=`<small>${e(f.name)}</small>`
  if(f.video){
    const v=document.createElement('video')
    v.controls=true;v.playsInline=true;v.src=f.url;v.preload='metadata'
    v.onerror=()=>toast('Видеоформат не поддерживается устройством')
    v.onloadedmetadata=()=>{
      if(!v.isConnected||!Number.isFinite(v.duration))return
      $('preview').insertAdjacentHTML('beforeend',`<div class="actions">${btn('mark','Начало','start')}${btn('mark','Конец','end')}</div><p id="times"></p>${btn('clip','Экспорт MP4','','action')}<small>Выберите момент на шкале и нажмите «Начало» или «Конец». Начало копии будет с ближайшего предыдущего ключевого кадра.</small>`)
      v.first=0;v.last=v.duration;times(v)
    }
    $('preview').appendChild(v)
  }else{
    const img=new Image()
    img.onload=()=>{
      if(!media[i]||f!==media[i]||i!==fileIndex)return
      image=img; $('edit').hidden=false; $('preview').insertAdjacentHTML('beforeend','<canvas id="photo"></canvas>')
      restore()
    }
    img.onerror=()=>toast('Не удалось прочитать фото')
    img.src=f.url
  }
}
function times(v){$('times').textContent=num(v.first,2)+' — '+num(v.last,2)+' с'}
$('pick').onchange=ev=>{
  const files=Array.from(ev.target.files).slice(0,12)
  if(!files.length)return
  media.forEach(f=>URL.revokeObjectURL(f.url))
  media=files.map(f=>({name:f.name,url:URL.createObjectURL(f),video:f.type.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name)}))
  showMedia(0)
}
$('edit').oninput=draw
function savePhoto(){
  const value=$('photo').toDataURL('image/jpeg',.91).split(',')[1]
  if(!value||value.length>12582912)toast('Слишком большой снимок')
  else Sky.save('jpg',value)
}


$('search').oninput=catalog
$('product').oninput=()=>archive('')
$('archive').onchange=releases
$('checklist').onchange=ev=>{check[ev.target.dataset.step]=ev.target.checked; checks()}
document.addEventListener('click',ev=>{
  const b=ev.target.closest('[data-act]')
  if(!b||b.disabled||!loaded)return
  const a=b.dataset.act,id=b.dataset.id,i=Number(id)
  if(pages.some(p=>p[0]===a)||a==='info'){go(a);return}
  switch(a){
    case 'switch':Sky.companion(id,selected.name);break
    case 'import':Sky.importTrack();break
    case 'connect': Sky.connect();break
    case 'cmd': if(link.connected)Sky.command(id);break
    case 'video': if(link.connected)Sky.video();break
    case 'dji': Sky.launchDJI(id);break
    case 'url': Sky.open(id);break
    case 'verify': Sky.firmware();break
    case 'reset': check=[];checks();break
    case 'filter': group=id;catalog();break
    case 'star': {
      const name=models[i].name
      fav=fav.includes(name)?fav.filter(s=>s!==name):fav.concat(name)
      store('stars',fav);catalog();break
    }
    case 'compare':compare=!compare;pair=[];catalog();break
    case 'pair':
      if(pair.includes(i))pair=pair.filter(n=>n!==i)
      else pair=pair.slice(-1).concat(i)
      catalog();if(pair.length===2)window.scrollTo(0,0)
      break
    case 'select':
      selected=models[i];check=[];prev='';store('selected',selected.name)
      $('product').value=''
      go('home');break
    case 'map':if(Core.gps(link))Sky.maps(link.lat,link.lon);break
    case 'lastmap':{
      const point=current().rows.slice().reverse().find(p=>p[1]!=null)
      if(point)Sky.maps(point[1],point[2]);break
    }
    case 'track':begin();break
    case 'export':{
      const t=current()
      if(t!==demo)Sky.save(id, id==='csv'?Core.csv(t.rows):Core.gpx(t.rows))
      break
    }
    case 'show':viewing=i;journal();window.scrollTo(0,0);break
    case 'remove':
      ask('Удалить выбранную запись с телефона?',()=>{
        historyRows.splice(i,1);store('tracks',historyRows);viewing=-1;journal()
      });break
    case 'purge':
      if(syncEnabled && window.hasHubSession()){toast('Сначала выйдите из учётной записи сервера');break}
      ask('Удалить журнал, избранное и настройки SkyShelf? Файлы экспорта сохранятся.',()=>{
      record=null;localStorage.clear();location.reload()
    });break
    case 'yes':$('shade').hidden=true;confirmFn();confirmFn=null;break
    case 'cancel':$('shade').hidden=true;confirmFn=null;break
    case 'file':showMedia(i);break
    case 'jpeg':savePhoto();break
    case 'rotate':angle=(angle+1)%4;draw();break
    case 'restore':restore();break
    case 'mark':{
      const v=$('preview').querySelector('video')
      if(id==='start')v.first=v.currentTime;else v.last=v.currentTime
      times(v);break
    }
    case 'clip':{
      const v=$('preview').querySelector('video')
      if(v.last<=v.first){toast('Конец должен быть позже начала');break}
      v.pause()
      Sky.clip(fileIndex,Math.round(v.first*1000),Math.round(v.last*1000))
      break
    }
  }
})
window.useModel=name=>{
  const m=models.find(item=>item.name===name)
  if(m&&!link.connected){selected=m;check=[];store('selected',m.name);go('home')}
}
window.readTrack=text=>{
  if(record||historyRows.length>=20){toast('Нет места для новой записи');return}
  try{
    const data={name:'Импорт SkyShelf',rows:Core.parseCsv(text)}
    const all=[data,...historyRows]
    if(!store('tracks',all))return
    historyRows=all;viewing=0;go('log')
  }catch(_){toast('Файл не соответствует CSV SkyShelf')}
}
window.pauseSky=()=>{if(record)stop()}
window.backSky=()=>{
  if(!$('shade').hidden){$('shade').hidden=true;confirmFn=null}
  else if(page!=='home')go('home')
  else Sky.quit()
}
window.onSky=data=>{
  const changed=!!link.connected!==!!data.connected
  const newModel=link.model!==data.model
  link=data
  if(!loaded)return
  if(record&&(!link.connected||newModel))stop()
  if(link.connected && newModel && link.model){
    const match=models.find(m=>Core.simple(m.name)===Core.simple(link.model))
    if(match && match!==selected) {
      selected=match;check=[];prev=''
      store('selected',match.name)
      if(page==='home')home()
    }
  }
  $('status').textContent=link.connected?'На связи':link.family==='—'?(syncEnabled?'Hub':'Автономно'):'SDK '+link.family
  $('status').classList.toggle('ok',!!link.connected)
  if(page==='home')dashboard()
  if(page==='info')info()
  if(page==='log'&&changed)journal()
  if(record)sample()
}
Promise.all(['models','updates','firmware'].map(name=>fetch(name+'.json').then(r=>r.json()))).then(result=>{
  ;[models,products,firmware]=result
  const initial=Sky.model()||read('selected',Sky.family()==='5'?'DJI Mini 4 Pro':'DJI Phantom 3 Advanced')
  selected=models.find(m=>m.name===initial)||models[0]
  const draft=read('draft',null)
  if(draft&&draft.rows.length) {
    historyRows.unshift(draft)
    if(store('tracks',historyRows))localStorage.removeItem('draft')
  }
  loaded=true;go('home');window.onSky(link)
}).catch(()=>{$('model').textContent='Ошибка загрузки каталога. Перезапустите приложение.'})
