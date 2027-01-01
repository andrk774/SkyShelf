'use strict'
const el = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&"'<>]/g,ch=>({'&':'&amp;','"':'&quot;',"'":'&#39;','<':'&lt;','>':'&gt;'}[ch]))
const icon = id => `<svg class="ic" aria-hidden="true"><use href="/static/icons.svg#${id}"/></svg>`
const action = (key,label,symbol='',id='',style='') =>
  `<button type="button" class="${style}" data-do="${key}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${symbol ? icon(symbol) : ''}${style.includes('round') ? '' : esc(label)}</button>`
const link = (page,label,style='text') => `<button type="button" data-page="${page}" class="${style}">${esc(label)}${icon('next')}</button>`
const format = (n,unit='',digits=1) => Number.isFinite(n) ? n.toLocaleString('ru-RU',{maximumFractionDigits:digits})+unit : '—'
const meters = n => n>=1000 ? format(n/1000,' км',2) : format(n,' м',0)
const percent = n => format(n,'%',0)
function date(t) {
  const d=new Date(t)
  return Number.isNaN(+d)?'—':d.toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})
}
function elapsed(s) {
  if(!Number.isFinite(s))return '—'
  const sec=Math.round(s)
  return sec>=3600 ? Math.floor(sec/3600)+' ч '+Math.floor(sec/60%60)+' мин' :
      sec>=60 ? Math.floor(sec/60)+' мин '+(sec%60)+' с' : sec+' с'
}
function bytes(n) {
  if(!Number.isFinite(n))return '—'
  const unit=n>0?Math.min(4,Math.floor(Math.log2(n)/10)):0
  return format(n/1024**unit,' '+['Б','КБ','МБ','ГБ','ТБ'][unit],1)
}
function cards(entries) {
  return '<div class="totals">'+entries.map(([title,value,sym])=>
    `<div><small>${sym?icon(sym):''}${esc(title)}</small><strong>${esc(value)}</strong></div>`).join('')+'</div>'
}
const pages={
  overview:'Обзор',flights:'Журнал',routes:'Маршруты',media:'Медиатека',
  firmware:'Прошивки',sessions:'Устройства',users:'Пользователи'
}
const emptyData=()=>({flights:[],files:[],routes:[],sessions:[],users:[]})
let fileRevision=null,space='family'
const spaceLabels={family:'Семья',work:'Работа'}
const inSpace=item=>(item.workspace??'family')===space
function switchSpace(){
  if(!account||space===el('space').value)return
  space=el('space').value
  try{sessionStorage.setItem('skySpace.'+account.id,space)}catch{}
  closeModal()
  planner?.destroy()
  planner=null
  el('routePlanner').replaceChildren()
  el('view').replaceChildren()
  data.flights=[]
  data.files=[]
  data.routes=[]
  fileRevision=null
  showPage(page)
  reloadAll().catch(fail)
  notice('Пространство «'+spaceLabels[space]+'»')
}
el('space').onchange=switchSpace
function versionDate(row){
  const d=new Date(row.changed_at)
  if(!Number.isFinite(+d))return 'Дата неизвестна'
  const utc=d.toISOString().slice(0,19).replace('T',' ')+' UTC'
  if(!row.source_zone)return utc+' · пояс не передан'
  try{
    const local=d.toLocaleString('ru-RU',{timeZone:row.source_zone,dateStyle:'medium',timeStyle:'medium'})
    return local+' · '+row.source_zone+' · '+utc
  }catch{return utc+' · '+row.source_zone}
}
let data=emptyData(), query='', page='overview', account, token, socket, planner, upload, previewUrl
let syncing=false, registering=false, retryTimer, noticeTimer, generation=0, dialogVersion=0
const versions={}, refreshTimers=new Map()
function scheduleRefresh(resource){
  const session=generation
  clearTimeout(refreshTimers.get(resource))
  refreshTimers.set(resource,setTimeout(()=>{
    refreshTimers.delete(resource)
    if(session===generation&&account)refresh(resource).catch(fail)
  },140))
}
const storage='skyshelf.server.session'
function recall(){try{return sessionStorage.getItem(storage)}catch{return null}}
function remember(value){try{if(value)sessionStorage.setItem(storage,value);else sessionStorage.removeItem(storage)}catch{}}
function alertText(id,text) {
  el(id).hidden=!text
  el(id).textContent=text||''
}
function notice(text) {
  clearTimeout(noticeTimer)
  alertText('notice',text)
  noticeTimer=setTimeout(()=>alertText('notice',''),4500)
}
function fail(err) {
  if(err?.name==='AbortError')return
  const target=!account?'authError':el('modal').open?'modalError':'problem'
  alertText(target,err.message || 'Не удалось выполнить запрос.')
}
const abort=()=>new DOMException('Отменено','AbortError')
function errorMessage(status,body) {
  if(typeof body?.detail==='string')return body.detail
  return ({
    401:'Проверьте логин и пароль.',403:'Недостаточно прав или приглашение недействительно.',
    404:'Запись больше не доступна.',409:'Данные уже изменились. Обновите страницу.',
    413:'Файл превышает лимит сервера.',415:'Формат не поддерживается.',
    422:'Проверьте заполненные поля и формат файла.',429:'Слишком много запросов. Повторите позже.'
  })[status]||`Не удалось выполнить запрос (${status}).`
}
function expired() {
  disconnect()
  alertText('authError','Сеанс завершён. Войдите снова.')
}
async function api(path,method='GET',body,publicAccess=false,binary=false,proof=null) {
  const session=generation
  const headers={}
  if(!publicAccess) {
    if(!token)throw abort()
    headers.Authorization='Bearer '+token
    if(path==='flights'||path==='routes'||path.endsWith('/edit')){
      headers['X-Sky-Workspace']=space
      if(method==='POST'){
        const zone=Intl.DateTimeFormat().resolvedOptions().timeZone
        if(zone)headers['X-Sky-Time-Zone']=zone
      }
    }
  }
  if(body!==undefined)headers['Content-Type']='application/json'
  if(proof)headers['X-Sky-Confirmation']=proof
  const controller=new AbortController()
  const limit=setTimeout(()=>controller.abort(),binary?1800000:45000)
  try {
    const response=await fetch('/api/'+path,{
      method,headers,body:JSON.stringify(body),cache:'no-store',
      redirect:'error',credentials:'omit',signal:controller.signal
    })
    if(session!==generation)throw abort()
    if(!publicAccess&&response.status===401){expired();throw abort()}
    if(!publicAccess&&response.status===428&&!proof){
      clearTimeout(limit)
      const details=await response.json()
      const dialog=dialogVersion
      if(!window.skyPasskeys?.available()||!details?.detail?.confirmation)
        throw Error('Для этого действия нужен браузер с поддержкой ключей доступа.')
      if(session!==generation)throw abort()
      const assertion=await window.skyPasskeys.confirm(details.detail.confirmation)
      if(session!==generation||dialog!==dialogVersion)throw abort()
      return api(path,method,body,false,binary,assertion)
    }
    if(!response.ok)throw Error(errorMessage(response.status,await response.json().catch(()=>null)))
    const result=binary?await response.blob():response.status===204?null:await response.json()
    if(session!==generation)throw abort()
    return result
  } catch(error) {
    if(session!==generation)throw abort()
    if(controller.signal.aborted)throw Error('Сервер долго не отвечает. Проверьте сеть и обновите данные.')
    if(error instanceof TypeError)throw Error('Сервер недоступен. Проверьте подключение к сети.')
    throw error
  } finally {clearTimeout(limit)}
}
function authMode(create) {
  registering=create
  window.skyPasskeys?.visible()
  el('signIn').setAttribute('aria-pressed',String(!create))
  el('signUp').setAttribute('aria-pressed',String(create))
  el('accessTitle').textContent=create?'Создать аккаунт':'Вход в SkyShelf'
  el('accessSubmit').textContent=create?'Зарегистрироваться':'Войти на сервер'
  el('password').autocomplete=create?'new-password':'current-password'
  el('password').minLength=create?10:1
  el('invite').required=create
  el('invite').disabled=!create
  for(const key of ['inviteField','nameHint','passHint'])el(key).hidden=!create
  alertText('authError','')
}
el('signIn').onclick=()=>authMode(false)
el('signUp').onclick=()=>authMode(true)
function authBusy(busy) {
  for(const b of el('accessForm').querySelectorAll('button'))b.disabled=busy
}
el('accessForm').onsubmit=async event=>{
  event.preventDefault()
  authBusy(true)
  alertText('authError','')
  const payload={username:el('username').value.trim(),password:el('password').value,device:'Браузер SkyShelf'}
  if(registering)payload.invite=el('invite').value.trim()
  try {
    const result=await api(registering?'register':'login','POST',payload,true)
    enter(result.token,result.user)
  } catch(error){fail(error)}
  finally{authBusy(false)}
}
function drawer(open) {
  el('workspace').classList.toggle('drawer',open)
  el('shade').hidden=!open
  el('menu').setAttribute('aria-expanded',String(open))
  if(open)el('nav').querySelector('button').focus()
}
function disconnect() {
  generation++
  clearTimeout(retryTimer)
  refreshTimers.forEach(timer=>clearTimeout(timer));refreshTimers.clear()
  if(socket){socket.onclose=null;socket.close();socket=null}
  remember(null)
  token=null
  if(account)try{sessionStorage.removeItem('skySpace.'+account.id)}catch{}
  space='family'
  el('space').value=space
  account=null
  data=emptyData()
  fileRevision=null
  closeModal()
  planner?.destroy()
  planner=null
  drawer(false)
  el('workspace').hidden=true
  el('gate').hidden=false
  for(const key of ['routePlanner','view','myName','avatar','myRole','tools','nav'])el(key).replaceChildren()
  alertText('problem','')
  alertText('notice','')
  authMode(false)
  el('accessForm').reset()
  el('username').focus()
}
function enter(secret,user) {
  generation++
  token=secret
  remember(secret)
  account=user
  space='family'
  try{if(sessionStorage.getItem('skySpace.'+user.id)==='work')space='work'}catch{}
  el('space').value=space
  resetIdle()
  el('myName').textContent=user.username
  el('avatar').textContent=user.username[0].toUpperCase()
  el('myRole').textContent=user.admin?'Администратор':'Пользователь'
  el('gate').hidden=true
  el('workspace').hidden=false
  el('accessForm').reset()
  el('nav').innerHTML=Object.entries(pages).filter(([k])=>k!=='users'||user.admin).map(([k,label])=>
    `<button type="button" data-page="${k}">${icon(k==='sessions'?'shield':k)}${label}</button>`).join('')
  showPage('overview')
  reloadAll().catch(fail)
  live()
}
function live() {
  clearTimeout(retryTimer)
  const session=generation
  el('linkText').textContent='Подключение…'
  el('linkDot').classList.remove('ready')
  const url=new URL('/api/events',location.href)
  url.protocol=location.protocol==='https:'?'wss:':'ws:'
  function retry() {
    if(session!==generation)return
    el('linkDot').classList.remove('ready')
    el('linkText').textContent='Ждём связь'
    retryTimer=setTimeout(async()=>{
      try {
        await api('me')
        if(session===generation)live()
      }catch{if(session===generation)retry()}
    },6000)
  }
  try{socket=new WebSocket(url)}catch{retry();return}
  const ws=socket
  ws.onopen=()=>{if(session===generation)ws.send(JSON.stringify({token}))}
  ws.onclose=event=>{
    if(session!==generation)return
    if(event.code===4401)expired()
    else retry()
  }
  ws.onmessage=event=>{
    if(session!==generation)return
    let evt
    try{evt=JSON.parse(event.data)}catch{return}
    if(evt.type==='ready'){
      el('linkDot').classList.add('ready')
      el('linkText').textContent='Синхронизация'
      reloadAll().catch(fail)
    }
    if(evt.type==='changed'&&evt.resource==='sessions')notice('Вход с нового устройства. Проверьте активные сеансы.')
    if(evt.type==='changed'&&Object.hasOwn(data,evt.resource)&&
       (evt.resource!=='users'||account.admin))scheduleRefresh(evt.resource)
  }
}
async function refresh(resource) {
  const id=versions[resource]=(versions[resource]||0)+1
  if(resource==='files'){
    const seen=new Set(), session=generation, items=[]
    const display=()=>{if(['overview','media','firmware'].includes(page))render()}
    if(fileRevision!==null){
      const delta=await api('files/changes?since='+fileRevision)
      if(session!==generation||versions[resource]!==id)return
      if(!delta.reset&&Array.isArray(delta.items)&&Array.isArray(delta.removed)){
        const changed=new Set([...delta.items,...delta.removed].map(f=>f.id))
        data.files=delta.items.filter(inSpace).concat(data.files.filter(f=>!changed.has(f.id)))
        fileRevision=delta.revision
        display()
        return
      }
    }
    fileRevision=null
    let cursor='',base
    do {
      const part=await api('files?limit=80'+(cursor?'&after='+encodeURIComponent(cursor):''))
      if(session!==generation||versions[resource]!==id)return
      if(!cursor)base=part.revision
      items.push(...(Array.isArray(part)?part:part.items))
      cursor=part.after
      if(cursor&&seen.has(cursor))throw Error('Сервер повторил страницу архива.')
      seen.add(cursor)
      data.files=items.filter(inSpace)
      display()
    }while(cursor)
    if(Number.isSafeInteger(base))fileRevision=base
    return
  }
  const result=await api(resource)
  if(versions[resource]!==id)return
  data[resource]=['flights','routes'].includes(resource)?result.filter(inSpace):result
  if(resource==='routes')planner?.setRoutes(data.routes)
  if((page==='overview'&&['flights','files'].includes(resource))||page===resource||
     resource==='files'&&['media','firmware'].includes(page))render()
}
async function reloadAll() {
  const session=generation
  alertText('problem','')
  syncing=true
  try{
    const resources=['flights','routes','files','sessions']
    if(account.admin)resources.push('users')
    await Promise.all(resources.map(refresh))
  }finally{if(session===generation)syncing=false}
}
function showPage(next,overlay) {
  if(!account||!(Object.hasOwn(pages,next))||next==='users'&&!account.admin)return
  drawer(false)
  closeModal()
  page=next
  query=''
  el('title').textContent=pages[page]
  document.title=pages[page]+' · SkyShelf'
  for(const item of el('nav').children){
    if(item.dataset.page===page)item.setAttribute('aria-current','page')
    else item.removeAttribute('aria-current')
  }
  el('tools').innerHTML=({
    overview:action('import','Импорт CSV','upload','','primary'),
    flights:action('import','Импорт CSV','upload','','primary'),
    users:action('invite','Пригласить','plus','','primary'),
    media:action('addfile','Загрузить','upload','','primary'),
    firmware:action('addfile','Загрузить','upload','','primary')
  })[page]||''
  el('view').hidden=page==='routes'
  el('routePlanner').hidden=page!=='routes'
  if(page==='routes'){
    if(!planner){
      planner=window.Planner.mount(el('routePlanner'),{
        userId:space==='work'?account.id+'.work':account.id,routes:data.routes,rows:overlay?.rows,overlayName:overlay?.name,
        onSave:async(name,points)=>{
          const result=await api('routes','POST',{name,points})
          refresh('routes').catch(fail)
          return result
        },
        onDelete:async id=>{
          await api('routes/'+encodeURIComponent(id),'DELETE')
          refresh('routes').catch(fail)
        }
      })
    }else if(overlay)planner.setOverlay(overlay.rows,overlay.name)
  }
  render()
  window.scrollTo(0,0)
}


function empty(symbol,title,subtitle,button='') {
  return `<div class="surface empty"><div class="badgeIcon">${icon(symbol)}</div><h2>${title}</h2><p>${subtitle}</p>${button}</div>`
}
function totals() {
  const sum=key=>data.flights.reduce((n,f)=>n+f[key],0)
  return cards([
    ['Полёты',format(data.flights.length),'flights'],
    ['Общее время',elapsed(sum('duration_s')),'clock'],
    ['Пройдено',meters(sum('distance_m')),'routes'],
    ['Мои файлы',bytes(data.files.reduce((n,f)=>n+f.size,0)),'folder']
  ])
}
function charge(f) {
  return [percent(f.battery_start),percent(f.battery_end)].join(' → ')
}
function historyTable(list,recent=false) {
  if(!list.length)return empty('flights','Записей пока нет','Загрузите CSV из SkyShelf на телефоне или выполните синхронизацию.',action('import','Импорт CSV','upload','','primary'))
  return `<div class="history">
    <div class="line"><h2>${recent?'Последние полёты':'Записи · '+list.length}</h2>${recent?link('flights','Все записи'):''}</div>
    ${list.map(f=>`<button type="button" class="flight" data-do="flight" data-id="${esc(f.id)}">
      <span class="flightName"><span class="badgeIcon">${icon('flights')}</span><span><b title="${esc(f.name)}">${esc(f.name)}</b><small>${f.project?esc(f.project)+' · ':''}${date(f.started_ms)}</small></span></span>
      <span class="timeSpan"><small>Время</small>${elapsed(f.duration_s)}</span>
      <span><small>Дистанция</small>${meters(f.distance_m)}</span>
      <span class="bat"><small>Заряд</small>${charge(f)}</span>
      ${icon('next')}</button>`).join('')}</div>`
}
function flightList() {
  return data.flights.slice().sort((a,b)=>b.started_ms-a.started_ms)
}
function overview() {
  const flights=flightList()
  const last=flights[0]
  const headline=last?esc(last.name):'Первый маршрут'
  const subtitle=last?`${date(last.started_ms)} · ${elapsed(last.duration_s)} · ${meters(last.distance_m)}`:
    'Добавьте точки на карту или загрузите путь из GPX. Сохранённые планы доступны на других устройствах.'
  return `<section class="skyHero">
    <div>
      <p class="kicker">${last?'Последний полёт':'Планирование'}</p>
      <h2>${headline}</h2>
      <p>${subtitle}</p>
      <div class="toolbar">${last?action('flight','Разбор полёта','flights',last.id):link('routes','Открыть карту')}
      ${last?link('routes','Маршруты'):''}</div>
    </div>
    <img src="/drone.svg" width="380" height="158" alt="">
  </section>`+totals()+(last?historyTable(flights.slice(0,5),true):
    `<section class="surface">
      <div class="line"><h2>Синхронизация с телефоном</h2>${link('sessions','Мои устройства')}</div>
      <p>В приложении SkyShelf с поддержкой сервера укажите этот адрес и войдите под тем же логином.</p>
      <p class="serverAddress"><code>${esc(location.origin)}</code></p>
      <small>${['localhost','127.0.0.1','[::1]'].includes(location.hostname)?'Этот адрес действует только на компьютере. Для телефона настройте доступный в сети HTTPS-адрес.':'Для подключения через Android используйте HTTPS и доверенный сертификат.'}</small>
    </section>`)
}
const fileType=f=>f.mime?.startsWith('video/')?'play':'media'
function archive(list) {
  if(!list.length)return empty(page,'Здесь пока пусто',page==='media'?'Загрузите фото или видеозапись с дрона.':'Добавьте файл прошивки в формате ZIP или BIN.',action('addfile','Загрузить файл','upload','','primary'))
  return `<div class="archive">${list.map(f=>{
    const firmware=f.kind==='firmware'
    return `<article class="fileCard">
      <div class="fileTitle"><span class="badgeIcon ${firmware?'peach':''}">${icon(firmware?'firmware':fileType(f))}</span>
        <div><h3 title="${esc(f.name)}">${esc(f.name)}</h3><small>${bytes(f.size)} · ${date(f.created_at)}</small></div>
      </div>
      ${firmware?`<div><small>SHA-256</small><code>${esc(f.sha256)}</code></div>`:''}
      <div class="controls">${f.has_poster?action('thumb','Превью','',f.id):''}${!firmware?action('preview','Открыть','',f.id):''}
        ${action('download','Скачать','download',f.id)}
        ${action('removeFile','Удалить файл','remove',f.id,'danger round')}</div>
    </article>`
  }).join('')}</div>`
}
function results() {
  const logs=page==='flights'
  const source=logs?flightList():data.files.filter(f=>f.kind===page)
  const term=query.trim().toLocaleLowerCase('ru')
  const list=source.filter(v=>[v.name,v.project,v.sha256,date(v.started_ms??v.created_at)].join(' ').toLocaleLowerCase('ru').includes(term))
  el('found').textContent=`Показано ${list.length} из ${source.length}`
  el('items').innerHTML=term&&!list.length?
    empty('search','Нет совпадений','Уточните запрос или очистите поиск.',action('clear','Сбросить поиск')):
    logs?historyTable(list):archive(list)
}
function panelList() {
  const heading=page==='firmware'?'Название или SHA-256':'Название, проект или дата'
  if(el('filter')?.dataset.list===page){
    if(page==='flights')el('view').querySelector('.totals').outerHTML=totals()
    results()
    return
  }
  el('view').innerHTML=`
    ${page==='flights'?totals():''}
    <div class="line"><div class="searchBox">${icon('search')}<input type="search" id="filter" data-list="${page}" aria-label="Поиск" placeholder="${heading}"></div><small id="found"></small></div>
    ${page==='firmware'?'<small>Личный архив. Сверяйте версии и контрольные суммы с данными производителя. Сервер не устанавливает обновления.</small>':''}
    <div id="items"></div>`
  el('filter').value=query
  el('filter').oninput=e=>{query=e.target.value;results()}
  results()
}
function users() {
  return `<div class="surface"><h2>Доступ к серверу</h2>
    <div class="toolbar">${action('invites','Активные приглашения')}${action('accessLog','История прав')}</div>
    <p class="spaced">Каждый пользователь видит свои полёты, файлы и маршруты. Для нового аккаунта создайте одноразовое приглашение.</p>
    <div class="members">${data.users.map(u=>`<div class="member">
      <div><b>${esc(u.username)}</b><small>${u.admin?'Администратор':'Пользователь'}</small></div>
      <div class="toolbar"><span class="stamp ${u.active?'':'stop'}">${u.active?'Есть доступ':'Заблокирован'}</span>
      ${u.storage_group?action('quota','Квота · '+({guest:'Гость',standard:'Обычная',archive:'Архивист'})[u.storage_group],'',u.id):''}
      ${!u.admin&&u.id!==account.id?action('block',u.active?'Заблокировать':'Разблокировать','',u.id,u.active?'danger':''):''}</div>
      </div>`).join('')}</div></div>`
}
function sessions() {
  return `<div class="surface"><div class="line"><h2>Активные сеансы</h2>${action('logout','Выйти','logout')}</div>
    <div class="toolbar">${action('reports','Доступные отчёты')}${action('handoffs','Передача проекта')}${action('personal','Мои данные')}${window.skyPasskeys?.available()?action('passkeys','Ключи доступа'):''}${action('keys','Клавиши')}${action('idle','Блокировка')}${account.admin?action('operations','Диагностика сервера'):''}</div>
    <p>Завершите неизвестные сеансы. Для повторного входа потребуется подтверждение личности.</p>
    <div class="members">${data.sessions.map(s=>`<div class="member">
      <div><b>${esc(s.device)}</b><small>${s.new_device?'Новое имя устройства · ':''}Вход ${date(s.created_at)} · до ${date(s.expires_at)}</small></div>
      <div class="toolbar">${action('device','Название','',s.id)}${action('zone',s.source_zone||'Часовой пояс','',s.id)}${s.current?'<span class="stamp">Этот браузер</span>':action('revoke','Завершить','',s.id,'danger')}</div>
      </div>`).join('')}</div></div>`
}
function render() {
  if(['flights','media','firmware'].includes(page)){panelList();return}
  if(page==='routes')return
  el('view').innerHTML=({overview,users,sessions})[page]()
}
let reportTimer
function closeModal() {
  clearTimeout(reportTimer)
  dialogVersion++
  if(upload){upload.abort();upload=null}
  if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}
  if(el('modal').open)el('modal').close()
  el('modalBody').replaceChildren()
  alertText('modalError','')
}
function modal(title,body,wide=false) {
  closeModal()
  el('modalTitle').textContent=title
  el('modalBody').innerHTML=body
  el('modal').classList.toggle('wide',wide)
  el('modal').showModal()
  return dialogVersion
}
function formAction(fn) {
  const version=dialogVersion
  const form=el('modalBody').querySelector('form')
  form.onsubmit=async event=>{
    event.preventDefault()
    if(version!==dialogVersion)return
    alertText('modalError','')
    const submit=form.querySelector('button[type=submit]')
    submit.disabled=true
    try {
      await fn()
      if(version===dialogVersion)closeModal()
    } catch(err){if(version===dialogVersion)fail(err)}
    finally{submit.disabled=false}
  }
}
function confirmAction(title,note,label,fn) {
  modal(title,`<form><p>${esc(note)}</p><div class="rowEnd">${action('close','Отмена')}<button type="submit" class="danger">${esc(label)}</button></div></form>`)
  formAction(fn)
}
function save(blob,name) {
  const a=document.createElement('a')
  const url=URL.createObjectURL(blob)
  a.href=url
  a.download=name.replace(/[\\/:*?"<>|]/g,'_')
  a.rel='noopener'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
function batteryPlot(f) {
  const rows=f.rows
  const measured=rows.filter(r=>r[5]!==null)
  const extrema='Минимальное напряжение '+format(f.min_voltage,' В',2)+' · Максимальная температура '+format(f.max_temp,' °C')
  if(!measured.length)return '<small>В журнале нет показаний заряда. '+extrema+'</small>'
  const first=measured[0],last=measured.at(-1),span=last[0]-first[0]
  const rate=span>=60000&&first[5]>=last[5]?format((first[5]-last[5])*60000/span,' п.п./мин',2):null
  const t0=rows[0][0],duration=rows.at(-1)[0]-t0||1
  let path='',prev=false
  for(const p of rows){
    if(p[5]===null){prev=false;continue}
    const x=(p[0]-t0)/duration*590+5,y=(100-p[5])+5
    path+=(prev?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)+'l0.01 0'
    prev=true
  }
  return `<div class="trace">
    <div class="line"><span>Заряд батареи</span><b>${charge(f)}</b></div>
    <svg viewBox="0 0 600 110" role="img" aria-label="Заряд батареи от 0 до 100 процентов по времени">
      <path class="guide" d="M5 5h590 M5 55h590 M5 105h590"/>
      <path d="${path}"/>
    </svg>
    <div class="line"><small>Старт</small><small>${elapsed(f.duration_s)}</small></div>
    <p>${extrema}</p>
    ${rate?'<p>Средняя потеря заряда · '+rate+'</p>':''}
  </div>`
}
function compareWith(selected) {
  const options=flightList().filter(f=>f.id!==selected.id)
  if(!options.length)return
  const panel=document.createElement('details')
  panel.className='comparison'
  panel.innerHTML=`<summary>Сравнить с другим полётом</summary>
    <select aria-label="Вторая запись для сравнения">${options.map((f,i)=>
      `<option value="${i}">${esc(f.name)} · ${date(f.started_ms)}</option>`).join('')}</select>
    <div></div>`
  const select=panel.querySelector('select')
  const show=()=>{
    const other=options[select.selectedIndex]
    const fields=[
      ['Время',f=>elapsed(f.duration_s)],['Путь',f=>meters(f.distance_m)],
      ['Высота макс.',f=>format(f.max_altitude_m,' м')],['Скорость макс.',f=>format(f.max_speed_ms,' м/с')],
      ['Заряд',charge],['Напряжение мин.',f=>format(f.min_voltage,' В',2)],
      ['Нагрев макс.',f=>format(f.max_temp,' °C')]
    ]
    panel.querySelector('div').innerHTML=`<table>
      <thead><tr><th>Показатель</th><th>${esc(selected.name)}<small>${date(selected.started_ms)}</small></th>
      <th>${esc(other.name)}<small>${date(other.started_ms)}</small></th></tr></thead>
      <tbody>${fields.map(([key,get])=>`<tr><th>${key}</th><td>${get(selected)}</td><td>${get(other)}</td></tr>`).join('')}</tbody>
      </table>`
  }
  select.onchange=show
  show()
  el('modalBody').lastElementChild.before(panel)
}
async function flight(id) {
  const version=modal('Запись полёта','Получаем телеметрию…',true)
  const f=await api('flights/'+encodeURIComponent(id))
  if(version!==dialogVersion)return
  if(!inSpace(f)){
    closeModal()
    await refresh('flights')
    throw Error('Запись перемещена в другое пространство.')
  }
  const gps=f.rows.some(p=>p[1]!==null)
  el('modalTitle').textContent=f.name
  el('modalBody').innerHTML=`<small>${date(f.started_ms)} · точек ${format(f.points)}</small>
    ${cards([['Длительность',elapsed(f.duration_s)],['Путь',meters(f.distance_m)],['Высота макс.',format(f.max_altitude_m,' м')],['Скорость макс.',format(f.max_speed_ms,' м/с')]])}
    ${batteryPlot(f)}
    <div class="toolbar">${action('share','Доступ к отчёту','',f.id)}${f.revision?action('rename','Изменить сведения','',f.id)+action('versions','История версий','',f.id):''}</div>
    ${gps?'':'<small>Нет координат GPS. Сохранить можно только CSV.</small>'}
    <div class="line"><div class="toolbar">${gps?action('map','Карта','location','','primary'):''}
      ${action('csv','CSV','download')}${gps?action('gpx','GPX','download'):''}</div>
      ${action('removeFlight','Удалить запись','remove',id,'danger round')}</div>`
  compareWith(f)
  const download=(kind,content,mime)=>{
    el('modalBody').querySelector('[data-do="'+kind+'"]').onclick=()=>save(new Blob([content],{type:mime}),f.name+'.'+kind)
  }
  download('csv',Core.csv(f.rows),'text/csv')
  if(gps) {
    download('gpx',Core.gpx(f.rows),'application/gpx+xml')
    el('modalBody').querySelector('[data-do=map]').onclick=()=>showPage('routes',f)
  }
}
function importCSV() {
  const version=modal('Импорт журнала',`<form>
    <label>CSV из приложения SkyShelf<input type="file" accept=".csv,text/csv" id="csvFile" required></label>
    <small>До 3600 точек. Записи с одинаковой телеметрией хранятся в одном экземпляре.</small>
    <label>Название<input required maxlength="100" id="flightName" placeholder="Например, утренний полёт"></label>
    <button type="submit" class="primary">Импортировать</button></form>`)
  el('csvFile').onchange=()=>{
    const file=el('csvFile').files[0]
    if(file)el('flightName').value=file.name.replace(/\.csv$/i,'').slice(0,100)
  }
  formAction(async()=>{
    const file=el('csvFile').files[0],name=el('flightName').value.trim()
    if(!name||file.size>1024*1024)throw Error('Введите название и выберите файл размером до 1 МБ.')
    let rows
    try{rows=Core.parseCsv(await file.text())}
    catch{throw Error('Файл не соответствует CSV SkyShelf. Проверьте заголовок, порядок времени и координаты.')}
    if(version!==dialogVersion)throw abort()
    const saved=await api('flights','POST',{name,rows})
    notice(inSpace(saved)?'Запись доступна в журнале':'Эта запись уже есть в пространстве «'+spaceLabels[saved.workspace]+'»')
    await refresh('flights')
  })
}


async function createFrame(file){
  if(!file||!file.type.match(/^(image|video)\//))return null
  const video=file.type.startsWith('video/'),node=document.createElement(video?'video':'img')
  const url=URL.createObjectURL(file)
  let timer
  try{
    await new Promise((resolve,reject)=>{
      timer=setTimeout(reject,10000)
      node.onerror=reject
      if(video){node.muted=true;node.preload='auto';node.onloadeddata=resolve}
      else node.onload=resolve
      node.src=url
    })
    const w=video?node.videoWidth:node.naturalWidth,h=video?node.videoHeight:node.naturalHeight
    if(!w||!h)return null
    const scale=Math.min(1,384/Math.max(w,h)), canvas=document.createElement('canvas')
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale))
    canvas.getContext('2d').drawImage(node,0,0,canvas.width,canvas.height)
    const jpeg=canvas.toDataURL('image/jpeg',.65).split(',')[1]
    return jpeg&&jpeg.length*.75<Math.min(file.size,65536)?jpeg:null
  }catch{return null}
  finally{clearTimeout(timer);node.removeAttribute('src');if(video)node.load();URL.revokeObjectURL(url)}
}
function addFile() {
  const kind=page
  const accept=kind==='firmware'?'.bin,.zip':'.jpg,.jpeg,.png,.webp,.heic,.mp4,.mov,.m4v,.webm'
  modal(kind==='firmware'?'Добавить прошивку':'Загрузить медиа',`<form>
    <label>Файл<input required type="file" id="uploadFile" accept="${accept}"></label>
    <small>${accept.replaceAll('.','').replaceAll(',',', ').toUpperCase()} · обычный лимит 512 МБ</small>
    ${kind==='media'?'<label><input type="checkbox" id="makePoster"> Сохранить на сервере маленькое превью фото или первого кадра видео</label>':''}
    <progress id="uploadProgress" max="100" aria-label="Загрузка" hidden></progress>
    <small id="uploadState" role="status"></small>
    <div class="rowEnd">${action('close','Отмена')}<button type="submit" class="primary">Загрузить</button></div>
  </form>`)
  formAction(async()=>{
    const form=new FormData()
    const source=el('uploadFile').files[0],makePoster=el('makePoster')?.checked
    form.append('file',source)
    const progress=el('uploadProgress'),state=el('uploadState')
    progress.hidden=false
    progress.value=0
    state.textContent='Передача файла…'
    const session=generation
    const saved=await new Promise((resolve,reject)=>{
      const req=upload=new XMLHttpRequest()
      req.open('POST','/api/files?kind='+kind)
      req.responseType='json'
      req.setRequestHeader('Authorization','Bearer '+token)
      req.setRequestHeader('X-Sky-Workspace',space)
      req.upload.onprogress=e=>{
        if(e.lengthComputable)progress.value=e.loaded/e.total*100
      }
      req.upload.onload=()=>{state.textContent='Сервер проверяет файл…'}
      req.onerror=()=>reject(Error('Передача прервана. Проверьте сеть.'))
      req.onabort=()=>reject(abort())
      req.onload=()=>{
        if(session!==generation)return reject(abort())
        if(req.status===401){expired();reject(abort())}
        else if(req.status>=200&&req.status<300)resolve(req.response)
        else reject(Error(errorMessage(req.status,req.response)))
      }
      req.onloadend=()=>{state.textContent='';progress.hidden=true;if(upload===req)upload=null}
      req.send(form)
    })
    let message='Файл доступен в архиве'
    if(saved&&!inSpace(saved))message='Файл уже есть в пространстве «'+spaceLabels[saved.workspace]+'»'
    else if(makePoster&&saved?.id){
      const jpeg=await createFrame(source)
      if(session!==generation)throw abort()
      if(jpeg){
        try{await api('files/'+encodeURIComponent(saved.id)+'/poster','POST',{jpeg})}
        catch{message='Файл сохранён. Сервер не принял превью.'}
      }else message='Файл сохранён. Не получилось создать превью меньше оригинала.'
    }
    if(session!==generation)throw abort()
    await refresh('files')
    notice(message)
  })
}
function fileById(id) {
  const file=data.files.find(f=>f.id===id)
  if(!file)throw Error('Файл уже удалён.')
  return file
}
async function preview(id) {
  const f=fileById(id)
  const version=modal(f.name,`<div id="previewBox">Получаем файл…</div>
    <small>${bytes(f.size)} · ${date(f.created_at)}</small>
    <div><small>SHA-256</small><code class="digest">${esc(f.sha256)}</code></div>
    ${action('download','Скачать оригинал','download',id,'primary')}`,true)
  if(f.size>128*1024*1024||!/^((image\/(jpeg|png|webp))|(video\/(mp4|webm|quicktime)))$/.test(f.mime)){
    el('previewBox').textContent='Для просмотра скачайте файл. Здесь доступны JPEG, PNG, WebP и совместимые с браузером видео до 128 МБ.'
    return
  }
  const blob=await api('files/'+encodeURIComponent(id),'GET',undefined,false,true)
  if(version!==dialogVersion)return
  const video=f.mime.startsWith('video/')
  const media=document.createElement(video?'video':'img')
  if(video){media.controls=true;media.playsInline=true}
  else media.alt=f.name
  media.onerror=()=>{if(version===dialogVersion)el('previewBox').textContent='Браузер не может открыть файл. Попробуйте скачать оригинал.'}
  media.src=previewUrl=URL.createObjectURL(blob)
  el('previewBox').replaceChildren(media)
}
async function invite() {
  const version=modal('Новое приглашение','Создаём одноразовый код…')
  const result=await api('invites','POST',{})
  if(dialogVersion!==version)return
  el('modalBody').innerHTML=`<label>Код регистрации<input id="inviteCode" readonly></label>
    <small>Действует до ${date(result.expires_at)}. Передайте код одному человеку по защищённому каналу. После закрытия окна код исчезнет.</small>
    <button type="button" id="copyInvite" class="primary">Скопировать код</button>`
  if(result.invite_id){
    el('modalBody').insertAdjacentHTML('beforeend','<form><label>Подпись к приглашению<input id="inviteLabel" required maxlength="100"></label><button type="submit">Сохранить и закрыть</button></form>')
    formAction(()=>api('invites/'+encodeURIComponent(result.invite_id),'PATCH',{label:el('inviteLabel').value}))
  }
  el('inviteCode').value=result.invite
  el('copyInvite').onclick=async()=>{
    el('inviteCode').select()
    try{
      await navigator.clipboard.writeText(result.invite)
      if(dialogVersion===version)el('copyInvite').textContent='Код скопирован'
    }catch{
      if(dialogVersion===version)alertText('modalError','Выделенный код можно скопировать вручную.')
    }
  }
}
function reportPreview(f) {
  return `<div class="surface"><b>${esc(f.name)}</b><p>${elapsed(f.duration_s)} · ${meters(f.distance_m)}</p></div>`
}
let idleTimer
function resetIdle(){
  clearTimeout(idleTimer)
  if(!account||sessionStorage.getItem('skyIdle')!=='on')return
  idleTimer=setTimeout(()=>{
    if(!account)return
    const old=token
    disconnect()
    alertText('authError','Сеанс закрыт после 10 минут бездействия.')
    fetch('/api/logout',{method:'POST',headers:{Authorization:'Bearer '+old},redirect:'error',credentials:'omit'}).catch(()=>{})
  },600000)
}
for(const event of ['keydown','pointerdown','wheel'])document.addEventListener(event,resetIdle,{passive:true})
const handlers={
  moveSpace:()=>{
    drawer(false)
    const target=space==='work'?'family':'work'
    const items=['flights','routes','files'].flatMap(resource=>data[resource].map(row=>({resource,row})))
    modal('Перенести в «'+spaceLabels[target]+'»',items.length?`<form>
      <p>Поиск, карта и обзор показывают записи выбранного пространства внутри вашего аккаунта. Права доступа к записям сохраняются.</p>
      <label>Из пространства «${spaceLabels[space]}»<select id="moveItem">${items.map(({row,resource},i)=>
        `<option value="${i}">${pages[row.kind||resource]} · ${esc(row.name)} · ${date(row.created_at||row.started_ms)}</option>`).join('')}</select></label>
      <button type="submit" class="primary">Перенести</button></form>`:'<p>В этом пространстве пока нет записей.</p>')
    if(items.length)formAction(async()=>{
      const {resource,row}=items[Number(el('moveItem').value)]
      await api('workspace','POST',{resource,key:row.id,source:space,target})
      if(resource==='routes'||resource==='flights'){
        planner?.destroy()
        planner=null
        el('routePlanner').replaceChildren()
        if(page==='routes')showPage('overview')
      }
      await refresh(resource)
      notice('Перенесено в «'+spaceLabels[target]+'»')
    })
  },
  zone:id=>{
    const current=data.sessions.find(item=>item.id===id)
    if(!current)return
    modal('Часовой пояс устройства',`<form><label>${esc(current.device)}
      <input id="deviceZone" maxlength="64" placeholder="Asia/Yekaterinburg" value="${esc(current.source_zone)}"></label>
      <p>Укажите зону IANA для следующих изменений из этого сеанса. Если устройство передаёт свой пояс, сервер использует его. Очистите поле, чтобы сбросить настройку.</p>
      <button type="submit" class="primary">Сохранить</button></form>`)
    formAction(async()=>{
      await api('sessions/'+encodeURIComponent(id)+'/zone','PATCH',{zone:el('deviceZone').value.trim()||null})
      await refresh('sessions')
    })
  },
  versions:async id=>{
    const version=modal('История версий','Загружаем сведения…')
    const rows=await api('flights/'+encodeURIComponent(id)+'/versions')
    if(version!==dialogVersion)return
    el('modalBody').innerHTML='<p>Последние 100 изменений. Выбранный вариант можно проверить перед сохранением.</p>'+rows.map((row,i)=>
      `<section class="entryVersion"><b>${row.conflict?'Конфликт с версией':'Версия'} ${esc(row.revision)} · ${esc(row.name)}</b>
       <small>${row.author?esc(row.author)+' · '+esc(row.device):'Старая запись · автор неизвестен · дата создания'}</small>
       <small>${esc(versionDate(row))}</small><p>${esc(row.note)}</p>
       <button type="button" data-choose="${i}">Взять за основу</button></section>`).join('')
    for(const b of el('modalBody').querySelectorAll('[data-choose]'))
      b.onclick=()=>handlers.rename(id,null,rows[Number(b.dataset.choose)]).catch(fail)
  },
  handoffs:async()=>{
    const offers=await api('handoffs')
    modal('Передача проекта',`<p>На принятие даётся 24 часа. После подтверждения полёты с координатами и общими заметками перейдут к получателю. Прежний владелец потеряет доступ на сервере. Старые разрешения на просмотр закроются. Копии на устройствах останутся.</p>
      ${offers.map(item=>`<div class="member"><div><b>${esc(item.project)}</b><small>${esc(item.sender)} → ${esc(item.recipient)} · ${item.count} записей · до ${date(item.expires_at)}</small></div>
        <div class="toolbar">${item.incoming?action('acceptProject','Принять','',item.id):''}${action('cancelProject',item.incoming?'Отклонить':'Отозвать','',item.id)}</div></div>`).join('')}
      ${data.flights.length?`<form>
        <h3>Новая передача</h3>
        <label>Название проекта<input id="handoffName" maxlength="100" required></label>
        <label>Логин получателя<input id="handoffTo" maxlength="40" required></label>
        <p>Отметьте от 1 до 50 полётов</p>
        ${flightList().map(f=>`<label><input type="checkbox" name="offerFlight" value="${esc(f.id)}"> ${esc(f.name)} · ${date(f.started_ms)}</label>`).join('')}
        <label>Ваш пароль<input type="password" id="handoffPass" autocomplete="current-password" required></label>
        <button type="submit">Предложить передачу</button></form>`:'<p>Собственных записей для передачи нет.</p>'}`)
    if(data.flights.length)formAction(async()=>{
      const flights=[...el('modalBody').querySelectorAll('[name=offerFlight]:checked')].map(n=>n.value)
      if(!flights.length||flights.length>50)throw Error('Выберите от 1 до 50 полётов.')
      const password=el('handoffPass').value
      el('handoffPass').value=''
      await api('handoffs','POST',{project:el('handoffName').value,recipient:el('handoffTo').value,flights,password})
      notice('Предложение отправлено. Передача ждёт подтверждения.')
    })
  },
  cancelProject:id=>confirmAction('Отменить передачу?', 'Все полёты останутся у владельца.', 'Подтвердить',
    ()=>api('handoffs/'+encodeURIComponent(id),'DELETE')),
  acceptProject:id=>{
    modal('Принять полёты в свой профиль?',`<form><p>После передачи бывший владелец потеряет доступ к серверным записям. Совпадающие записи заблокируют перенос.</p>
      <label>Ваш пароль<input type="password" id="receivePass" autocomplete="current-password" required></label>
      <button type="submit">Принять проект</button></form>`)
    formAction(async()=>{
      const password=el('receivePass').value
      el('receivePass').value=''
      await api('handoffs/'+encodeURIComponent(id)+'/accept','POST',{password})
      await refresh('flights')
    })
  },
  passkeys:()=>window.skyPasskeys?.manage(),
  personal:async()=>{
    const info=await api('personal')
    modal('Мои данные',`<p>Выгрузка включает ваши полёты с координатами, планы, список собственных файлов и сеансов. Оригиналы медиа скачиваются отдельно. Храните выгрузку в закрытом месте.</p>
       <label>Подтвердите пароль для выгрузки<input type="password" autocomplete="current-password" id="exportPassword"></label><button id="privateExport">Выгрузить JSON</button>
       <p>Записи в ранее созданных копиях остаются до их ротации. Базовый срок · ${esc(info.retention_days)} дн., недельных копий · ${esc(info.weekly)}, месячных · ${esc(info.monthly)}. Последняя исправная копия сохраняется. Зеркала и ручные копии хранятся по правилам владельца хранилища.</p>
       ${account.admin?'<p>Администратор не может удалить свой аккаунт этим способом.</p>':
         info.delete_at?`<p>Удаление запланировано на ${date(info.delete_at)}.</p><form><button type="submit">Отменить удаление</button></form>`:
         `<details><summary>Запланировать удаление аккаунта</summary>
         <p>В течение семи дней запрос можно отменить здесь. После этого будут удалены аккаунт, все полёты и файлы на сервере. Копии на телефонах останутся.</p>
         <form><label>Логин<input id="confirmLogin" required autocomplete="off"></label>
         <label>Текущий пароль<input type="password" required autocomplete="current-password" id="confirmPass"></label>
         <button type="submit" class="danger">Удалить через 7 дней</button></form></details>`}`)
    const activeDialog=dialogVersion
    el('privateExport').onclick=async()=>{
      const password=el('exportPassword').value
      el('exportPassword').value=''
      try{
        const doc=await api('personal/export','POST',{password})
        if(dialogVersion===activeDialog)save(new Blob([JSON.stringify(doc)],{type:'application/json'}),'SkyShelf-personal.json')
      }catch(err){if(dialogVersion===activeDialog)fail(err)}
    }
    if(!account.admin)formAction(async()=>{
      if(info.delete_at)await api('personal/deletion','DELETE')
      else {
        const body={username:el('confirmLogin').value,password:el('confirmPass').value}
        el('confirmPass').value=''
        await api('personal/deletion','POST',body)
      }
      notice(info.delete_at?'Удаление отменено':'Заявка принята. В разделе «Мои данные» можно отменить удаление.')
    })
  },
  idle:()=>{
    const active=sessionStorage.getItem('skyIdle')!=='on'
    sessionStorage.setItem('skyIdle',active?'on':'off')
    resetIdle()
    notice(active?'Выход через 10 минут бездействия в этой вкладке':'Автовыход отключён')
  },
  device:id=>{
    modal('Название этого сеанса','<form><label>Устройство<input id="deviceTitle" maxlength="80" required></label><button type="submit">Сохранить</button></form>')
    formAction(async()=>{
      await api('sessions/'+encodeURIComponent(id),'PATCH',{label:el('deviceTitle').value})
      await refresh('sessions')
    })
  },
  accessLog:async()=>{
    const log=await api('access-log')
    modal('История прав',log.map(x=>`<p>${date(x.created_at)} · ${esc(x.actor)} · ${esc(x.action)} · ${esc(x.subject)}</p>`).join('')||'Изменений нет')
  },
  invites:async()=>{
    const list=await api('invites')
    modal('Неиспользованные коды',list.map(t=>`<div class="member"><div>${esc(t.label||'Без подписи')}<small>До ${date(t.expires_at)}</small></div>${action('retire','Отозвать','',t.invite_id)}</div>`).join('')||'Активных кодов нет')
  },
  retire:async(id,b)=>{
    await api('invites/'+encodeURIComponent(id),'DELETE')
    b.closest('.member').remove()
    notice('Код отозван')
  },
  keys:()=>modal('Клавиатура','<p>Alt + 1 — обзор. Alt + 2 — полёты. Alt + 3 — маршруты. Alt + 4 — медиа. Alt + 5 — сеансы. / — поиск на текущей странице. Esc — закрыть окно. ? — эта справка.</p>'),
  operations:async()=>{
    const start=performance.now(),d=await api('operations'),last=d.last_check
    const average=(d.checks||[]).map(c=>c.restore_s).filter(Number.isFinite).slice(0,10)
    modal('Состояние сервера',cards([['PostgreSQL',bytes(d.bytes)],['Задержка',format(Math.round(performance.now()-start),' мс')],['Сеансы',d.sessions],['Загрузки',d.uploads]])+
      `<p>HTTPS · ${location.protocol==='https:'?'защищённое подключение':'локальный HTTP'}</p><p>Проверка восстановления · ${last?date(last.checked_at):'нет результатов'}</p>
       ${last?`<p>Копия · ${bytes(last.bytes)} · ${last.flight_count} полётов · ${last.file_count} файлов</p>
        <p>Свободно при проверке · ${bytes(last.free_bytes)}. Оценка следующего дампа с запасом · ${bytes(Math.ceil(d.bytes*1.2))}</p>`:''}
       <p>Схема БД ${d.schema_version} · протокол от ${d.min_protocol} · подключения к базе ${d.connections} (предел кластера ${d.max_connections}). Активных запросов дольше 2 с · ${d.slow}.</p>
       ${d.starts>=3?'<p role="alert">Проверьте перезапуски приложения. За 10 минут было запусков · '+d.starts+'</p>':''}
       <p>Время сервера · ${date(d.server_time)}. Разница часов около ${Math.round((Date.now()-Date.parse(d.server_time))/1000)} с.</p>
       <details><summary>Сверки резервных копий</summary><p>Оценка восстановления по последним сверкам · ${average.length?Math.ceil(average.reduce((x,y)=>x+y)/average.length)+' с':'нет данных'}. Журнал учитывает и уже удалённые копии.</p>
       ${(d.checks||[]).map(c=>`<p>${date(c.checked_at)} · ${bytes(c.bytes)} · ${esc(c.dump_name||'без имени')}</p>`).join('')}</details>
       <details><summary>Место по типам файлов</summary>${(d.storage||[]).map(t=>`<p>${esc(t.mime)} · ${bytes(t.bytes)}</p>`).join('')||'Нет файлов'}</details>
       <p>Квота профиля · ${bytes(d.quota)}. Лимит файла · ${bytes(d.limit)}.</p>`)
  },
  reports:async()=>{
    const renderReports=list=>list.map(r=>`<h3>${esc(r.project)}</h3>`+reportPreview(r)+`<small>До ${date(r.expires_at)}</small>`).join('')||'<p>Вам пока не предоставили доступ к отчётам.</p>'
    const items=await api('reports')
    const version=modal('Только просмотр',renderReports(items))
    async function recheck(){
      if(version!==dialogVersion)return
      el('modalBody').replaceChildren()
      try{
        const next=await api('reports')
        if(version!==dialogVersion)return
        el('modalBody').innerHTML=renderReports(next)
        reportTimer=setTimeout(recheck,15000)
      }catch(err){if(version===dialogVersion){closeModal();fail(err)}}
    }
    reportTimer=setTimeout(recheck,15000)
  },
  rename:async (id,button,chosen)=>{
    const version=dialogVersion
    const f=await api('flights/'+encodeURIComponent(id))
    if(version!==dialogVersion)return
    if(!inSpace(f))throw Error('Запись перемещена. Обновите список.')
    const draft=chosen||f
    modal('Сведения о выезде',`<form><label>Название<input required maxlength="100" id="flightName" value="${esc(draft.name)}"></label>
      <label>Общая заметка<input id="flightNote" maxlength="1000" value="${esc(draft.note)}"></label>
      ${chosen?`<p>Сейчас сохранено · ${esc(f.name)} · ${esc(f.note)}</p>`:''}
      ${action('versions','История версий','',id)}
      <p>Версия ${f.revision}. Наблюдатели увидят изменённое название.</p><button type="submit" class="primary">Сохранить</button></form>`)
    formAction(async()=>{
      await api('flights/'+encodeURIComponent(id)+'/edit','POST',{name:el('flightName').value,note:el('flightNote').value,revision:f.revision})
      await refresh('flights')
    })
  },
  share:async id=>{
    const f=data.flights.find(t=>t.id===id)
    if(!f)throw Error('Обновите список')
    const grants=(await api('observers')).filter(t=>t.flight===id)
    const extra=data.flights.filter(item=>item.id!==id)
    modal('Наблюдатели',`<p>Так выглядит отчёт для получателя</p>${reportPreview(f)}
      <small>Проверьте название на личные данные. Координаты, даты вылета, заметки и оригинал скрыты. Получатель увидит срок действия.</small>
      <form><label>Логин получателя<input id="viewer" required pattern="[a-zA-Z0-9_.\\-]{3,40}"></label>
      <label>Название проекта для получателя<input id="shareProject" maxlength="80"></label>
      ${extra.length?`<details><summary>Добавить полёты в этот проект</summary>
        <small>До 50 записей. Для повторной выдачи обновится срок просмотра каждого выбранного отчёта. Добавленные позже выезды автоматически не откроются.</small>
        ${extra.map((v,i)=>`<label><input type="checkbox" data-share-row="${i}"> ${esc(v.name)}</label>${reportPreview(v)}`).join('')}</details>`:''}
      <label>Причина доступа (видна владельцу)<input id="grantReason" maxlength="120"></label>
      <small>После отзыва открытый отчёт исчезнет при следующей сверке через 15 с. Сохранённые получателем копии и снимки экрана останутся.</small>
      <label>Доступ в днях<input id="days" required type="number" value="7" min="1" max="30"></label>
      <button class="primary" type="submit">Разрешить просмотр</button></form>
      ${grants.map((g,i)=>`<p>${esc(g.username)} · ${esc(g.project)} · ${esc(g.reason)} · до ${date(g.expires_at)} <button data-remove-viewer="${i}">Отозвать</button></p>`).join('')}`)
    formAction(async()=>{
      await api('flights/'+encodeURIComponent(id)+'/observers','POST',{username:el('viewer').value,days:Number(el('days').value),reason:el('grantReason').value,
        project:el('shareProject').value,include:[...el('modalBody').querySelectorAll('[data-share-row]:checked')].map(b=>extra[Number(b.dataset.shareRow)].id)})
      notice('Доступ предоставлен')
    })
    for(const b of el('modalBody').querySelectorAll('[data-remove-viewer]'))b.onclick=async()=>{
      try{
        await api('flights/'+encodeURIComponent(id)+'/observers/'+encodeURIComponent(grants[Number(b.dataset.removeViewer)].viewer),'DELETE')
        b.parentElement.remove()
      }catch(err){fail(err)}
    }
  },
  reload:async()=>{await reloadAll();notice('Данные обновлены')},
  close:closeModal,
  clear:()=>{query='';el('filter').value='';results()},
  logout:async()=>{
    try{
      if(socket)socket.onclose=null
      await api('logout','POST',{})
      disconnect()
    }
    catch(error){
      if(account){disconnect();alertText('authError','Вход в этом браузере закрыт. Отзовите сеанс с другого устройства, когда сервер будет доступен.')}
    }
  },
  invite,flight,import:importCSV,addfile:addFile,preview,
  thumb:async id=>{
    const f=fileById(id)
    const version=modal('Превью · '+f.name,`<div id="previewBox">Получаем превью…</div>
      <p>Оригинал · ${bytes(f.size)}</p>${action('download','Скачать оригинал','download',id,'primary')}`,true)
    const blob=await api('files/'+encodeURIComponent(id)+'/poster','GET',undefined,false,true)
    if(version!==dialogVersion)return
    const image=new Image()
    image.alt=f.name
    image.onerror=()=>{if(version===dialogVersion)el('previewBox').textContent='Не удалось прочитать миниатюру.'}
    image.src=previewUrl=URL.createObjectURL(blob)
    el('previewBox').replaceChildren(image)
  },
  download:async(id,b)=>{
    const file=fileById(id)
    b.disabled=true
    try{
      const blob=await api('files/'+encodeURIComponent(id),'GET',undefined,false,true)
      save(blob,file.name)
    }finally{b.disabled=false}
  },
  removeFile:id=>{
    const file=fileById(id)
    confirmAction('Удалить файл?',file.name+' исчезнет из серверного архива.','Удалить',async()=>{
      await api('files/'+encodeURIComponent(id),'DELETE')
      await refresh('files')
    })
  },
  removeFlight:id=>confirmAction('Удалить запись?', 'Запись на сервере будет удалена. Копии на телефонах могут снова появиться при синхронизации.','Удалить',async()=>{
    await api('flights/'+encodeURIComponent(id),'DELETE')
    await refresh('flights')
  }),
  revoke:id=>confirmAction('Завершить сеанс?','На выбранном устройстве потребуется заново войти на сервер.','Завершить',async()=>{
    await api('sessions/'+encodeURIComponent(id),'DELETE')
    await refresh('sessions')
  }),
  quota:async id=>{
    const u=data.users.find(item=>item.id===id)
    if(!u||!account.admin)return
    const version=dialogVersion
    const {groups}=await api('operations')
    if(version!==dialogVersion)return
    const names={standard:'Обычная',guest:'Гость',archive:'Архивист'}
    modal('Квота · '+u.username,`<form>
      <label>Группа хранения<select id="quotaGroup">${Object.keys(names).map(key=>
        `<option value="${key}" ${u.storage_group===key?'selected':''}>${names[key]} · ${bytes(groups[key])}</option>`).join('')}</select></label>
      <p>Меняется лимит новых загрузок. Файлы и права пользователя сохранятся.</p>
      <button type="submit">Сохранить</button></form>`)
    formAction(async()=>{
      await api('users/'+encodeURIComponent(id)+'/storage','POST',{group:el('quotaGroup').value})
      await refresh('users')
    })
  },
  block:id=>{
    const user=data.users.find(u=>u.id===id)
    if(!user||user.admin)return
    const verb=user.active?'Заблокировать':'Разблокировать'
    confirmAction(verb+' '+user.username+'?',user.active?'Действующие сеансы этого пользователя будут завершены.':'Пользователь снова сможет войти на сервер.',verb,async()=>{
      await api('users/'+encodeURIComponent(id),'PATCH',{active:!user.active})
      await refresh('users')
    })
  }
}
document.addEventListener('click',async e=>{
  const b=e.target.closest('button')
  if(!b||b.disabled||!account)return
  try{
    if(b.dataset.page)showPage(b.dataset.page)
    else if(Object.hasOwn(handlers,b.dataset.do))await handlers[b.dataset.do](b.dataset.id,b)
  }catch(err){fail(err)}
})
el('menu').onclick=()=>drawer(true)
el('shade').onclick=()=>drawer(false)
el('modal').oncancel=e=>{e.preventDefault();closeModal()}
document.addEventListener('keydown',e=>{
  if(account&&!el('modal').open&&!e.target.closest('input,textarea,select,[contenteditable]')){
    const dest=['overview','flights','routes','media','sessions'][Number(e.key)-1]
    if(e.altKey&&dest){e.preventDefault();showPage(dest);return}
    if(e.key==='?'){e.preventDefault();handlers.keys()}
    if(e.key==='/'&&el('filter')){e.preventDefault();el('filter').focus()}
  }
  if(e.key==='Escape'&&!el('modal').open&&el('workspace').classList.contains('drawer')){
    drawer(false);el('menu').focus()
  }
})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&account&&!syncing)reloadAll().catch(fail)
})
authBusy(false)
if(recall()){
  authBusy(true)
  token=recall()
  api('me').then(user=>enter(token,user)).catch(error=>{
    disconnect()
    fail(error)
  }).finally(()=>authBusy(false))
}
