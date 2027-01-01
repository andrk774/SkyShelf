'use strict'
if (syncEnabled) {
  const content=$('hubContent')
  let account=null,pending=null,busy=false,tab='flights',flights=[],files=[],routes=[],local=[],remote=[]
  const hubButton=(action,title,id='',cls='')=>
    `<button data-hub="${action}" data-i="${id}" class="${cls}">${e(title)}</button>`
  function notice(text='',warn=false){
    $('hubNotice').textContent=text
    $('hubNotice').classList.toggle('warn',warn)
    $('hubNotice').hidden=!text
  }
  function lock(value){
    busy=value
    $('hub').setAttribute('aria-busy',String(value))
    $('hub').querySelectorAll('button,input').forEach(b=>b.disabled=value)
  }
  let nextFiles=null
  let live=null,dirty=false,reconnectAt=0
  const wifiOnly=$('wifiQueue')
  wifiOnly.checked=read('wifiQueue',false)===true
  wifiOnly.onchange=()=>{store('wifiQueue',wifiOnly.checked);pulse()}
  const networkAllowed=()=>!wifiOnly.checked||typeof Sky.wifiActive==='function'&&Sky.wifiActive()===true
  const active=()=>account?.events&&page==='hub'&&!document.hidden&&networkAllowed()
  function unlink(){
    if(live){live.onclose=null;live.close();live=null}
    dirty=false
  }
  function status(text){$('hubStream').textContent=text}
  async function pulse(){
    if(!active()){
      unlink()
      status(account&&!networkAllowed()?'Ожидание Wi-Fi. Ручной просмотр доступен.':'')
      return
    }
    if(busy||pending||Date.now()<reconnectAt)return
    if(live&&!dirty)return
    // Never discard choices or replace data underneath an open editor.
    if(live&&(content.querySelector('details[open],#approve:not([hidden]),[data-diff] select option[value=phone]:checked')||
       content.contains(document.activeElement)))return
    lock(true)
    try{
      if(live){
        dirty=false
        try{await refresh(tab)}catch(error){dirty=true;throw error}
        return
      }
      const ticket=(await request('socketTicket')).ticket
      if(!active())return
      if(!/^[\w-]{32,128}$/.test(ticket))throw Error('Нет кода уведомлений.')
      const url=new URL('/api/events',account.origin)
      if(url.protocol!=='https:')throw Error('Требуется HTTPS.')
      url.protocol='wss:'
      const stream=new WebSocket(url.href)
      live=stream
      stream.onopen=()=>{if(live===stream)stream.send(JSON.stringify({ticket}))}
      stream.onmessage=event=>{
        if(live!==stream)return
        let message
        try{message=JSON.parse(event.data)}catch{return}
        if(message.type==='ready'){
          status('Уведомления включены')
          dirty=true
        }else if(message.type==='changed'&&message.resource===tab)dirty=true
      }
      stream.onclose=()=>{
        if(live!==stream)return
        live=null;reconnectAt=Date.now()+6000
        status('Переподключение к уведомлениям…')
      }
    }catch(err){
      reconnectAt=Date.now()+10000
      status('Автообновление недоступно. Повтор через 10 с.')
    }finally{lock(false)}
  }
  setInterval(pulse,1500)
  document.addEventListener('visibilitychange',pulse)
  window.addEventListener('offline',unlink)
  window.addEventListener('online',pulse)
  let epoch=0,conflicts=[],latency=0,limit=25,clock=null,paused=false
  function changeProfile(next){
    if(next===logScope)return
    if(record)stop('Смена профиля')
    logScope=next
    epoch++
    conflicts=[]
    clock=null;limit=25;nextFiles=null
    $('shade').hidden=true;confirmFn=null
    $('privacy').replaceChildren()
    if(page==='privacy')go('home')
    Journal.switchProfile()
    window.equipmentProfile?.()
  }
  function reset(){
    changeProfile('')
    unlink();reconnectAt=0
    account=null
    flights=[];files=[];routes=[];local=[];remote=[]
    $('hubSession').hidden=true
    $('hubAccount').textContent=''
    $('hubHost').textContent=''
    $('hubLogin').hidden=false
    $('hubName').value=''
    $('hubPassword').value=''
    content.innerHTML=''
  }
  $('hubAddress').value=read('hubOrigin','')
  $('hubCert').textContent=Sky.family()==='—'?
    'Для домашнего сервера Hub учитывает сертификаты центров сертификации, установленные владельцем Android. Проверяйте их у администратора.':
    'В варианте DJI SDK сертификат должен быть доверенным для системы Android.'
  function request(action,data={}){
    if(pending)throw Error('Дождитесь текущей операции.')
    return new Promise((resolve,reject)=>{
      pending={action,resolve,reject,start:performance.now()}
      try{Sky.sync(action,JSON.stringify(data))}
      catch(_){pending=null;reject(Error('Не удалось обратиться к Android.'))}
    })
  }
  window.hubReceive=(action,payload)=>{
    if(!pending || action!==pending.action)return
    const {resolve,reject,start}=pending
    latency=Math.round(performance.now()-start)
    pending=null
    try{
      if(!payload)throw Error('Выбор отменён.')
      const result=JSON.parse(payload)
      if(!result.signed)reset()
      if(result.serverDate)clock=Math.round((Date.now()-latency/2-result.serverDate)/1000)
      if(result.error)throw Object.assign(Error(result.error),{retry:result.retry})
      resolve(result.data)
    }catch(err){reject(err)}
  }
  window.hasHubSession=()=>!!account||busy
  window.hubView=()=>{
    if(account && !busy && tab==='flights')renderFlights()
  }
  async function login(){
    const origin=$('hubAddress').value.trim(),username=$('hubName').value.trim(),password=$('hubPassword').value
    if(!origin||!username||!password)throw Error('Укажите адрес, имя пользователя и пароль.')
    $('hubPassword').value=''
    notice('Подключение к серверу…')
    const user=await request('login',{origin,username,password})
    if(!user?.origin || !user.username)throw Error('Не получены данные профиля')
    changeProfile('hub:'+JSON.stringify([user.origin,user.id||user.username])+':')
    account=user
    $('hubAddress').value=user.origin
    store('hubOrigin',user.origin)
    $('hubAccount').textContent=user.username
    $('hubHost').textContent=user.origin
    $('hubSession').hidden=false
    $('hubLogin').hidden=true
    await refresh('flights')
  }

  // Track identity is based on the data, not the display name or aircraft name.
  const keys=new WeakMap()
  async function key(track){
    if(!keys.has(track)){
      const bytes=new TextEncoder().encode(Core.csv(track.rows))
      const id=await crypto.subtle.digest('SHA-256',bytes)
      keys.set(track,Array.from(new Uint8Array(id),b=>b.toString(16).padStart(2,'0')).join(''))
    }
    return keys.get(track)
  }
  function row(title,detail,button){
    return `<div class="entry"><div><b>${e(title)}</b><small>${e(detail)}</small></div>${button}</div>`
  }
  const when=ms=>new Date(ms).toLocaleString('ru-RU')
  function heading(title){
    return `<div class="row"><h2>${e(title)}</h2>${hubButton('refresh','Обновить','','text')}</div>`
  }
  async function renderFlights(){
    const currentEpoch=++epoch
    const snapshot=historyRows.slice()
    const ids=await Promise.all(snapshot.map(key))
    if(currentEpoch!==epoch || !account || tab!=='flights')return
    const known=new Set(flights.map(f=>f.id))
    local=snapshot.filter((r,i)=>!known.has(ids[i])&&ids.indexOf(ids[i])===i)
    remote=flights.filter(f=>!ids.includes(f.id))
    const latest=read('hubSuccess',null),queued=read('hubTransfers',[])
    conflicts=flights.flatMap(f=>{
      const track=snapshot[ids.indexOf(f.id)]
      return track&&f.revision&&(track.name!==f.name||(track.shared||'')!==(f.note||''))?[{f,track}]:[]
    })
    content.innerHTML=`<div class="panel">${heading('Полёты')}
      <small>Последний обмен · ${latest?e(when(latest)):'ещё не проводился'}<br>Ответ сервера · ${latency} мс${clock==null?'':' · телефон − сервер ≈ '+clock+' с'}<br>Время телефона · ${e(Intl.DateTimeFormat().resolvedOptions().timeZone)}</small>
      <details><summary>Личный журнал профиля</summary><p>В профиль на телефоне можно скопировать записи, сделанные до входа. На сервер они не отправятся.</p>${hubButton('importGuest','Копировать местные записи')}</details>
      <details id="transferOptions"><summary>Избранное и настройки</summary>
        <p>Отметьте категории. Выбранные значения заменят предыдущие на принимающей стороне. Настройки экрана действуют для всего телефона.</p>
        <label><input type="checkbox" id="sendStars"> Избранные модели · ${fav.length}</label>
        <label><input type="checkbox" id="sendTheme"> Тема, контраст и размер текста</label>
        <label><input type="checkbox" id="sendUnits"> Единицы измерения</label>
        <div class="actions">${hubButton('saveSettings','Записать на сервер')}${hubButton('loadSettings','Применить на телефоне')}</div>
      </details>
      ${queued.length?hubButton('resume','Проверить очередь · '+queued.length):''}
      ${cards([['Телефон',snapshot.length],['Сервер',flights.length],['Совпало',flights.length-remote.length]])}
      <small>Скопируйте нужные записи или объедините оба журнала. Название не влияет на сравнение. Данные не удаляются.</small>
      ${local.length||remote.length?hubButton('merge','Объединить журналы','','action'):'<p>Новых записей нет.</p>'}
      <div id="approve" hidden class="confirm"></div></div>`+
      conflicts.map(({f,track},i)=>`<div class="panel" data-diff="${i}"><h3>Различаются сведения · ${e(when(f.started_ms))}</h3>
        <small>Версия ${e(f.revision)}. Телеметрия совпадает. Выберите значение для каждой строки. Личные заметки останутся на телефоне.</small>
        ${[['Название','name',track.name,f.name],['Общая заметка','note',track.shared,f.note]].map(([label,k,a,b])=>`<label>${label}<select data-field="${k}"><option value="server">Сервер · ${e(b||'—')}</option><option value="phone">Телефон · ${e(a||'—')}</option></select></label>`).join('')}
        ${hubButton('resolve','Применить к обеим копиям',i)}
        <small>Чтобы оставить обе версии, ничего не меняйте.</small></div>`).join('')+
      (local.length?`<div class="panel"><h3>Только на телефоне</h3>
        <small>При отправке сервер получит координаты и телеметрию.</small>
        ${local.map((t,i)=>row(t.name,when(t.rows[0][0]),hubButton('push','Отправить',i))).join('')}</div>`:'')+
      (remote.length?`<div class="panel"><h3>Только на сервере</h3>
        ${remote.map((t,i)=>row(t.name,when(t.started_ms),hubButton('pull','Получить',i))).join('')}</div>`:'')+
      hubButton('journal','Открыть журнал телефона','','text')
  }
  async function settings(action){
    const localPrefs=read('appearance',{}),selected={}
    const theme=['dark','contrast','large']
    if($('sendStars').checked)selected.stars=fav.filter(name=>models.some(m=>m.name===name))
    if($('sendTheme').checked)selected.appearance=Object.fromEntries(theme.map(k=>[k,!!localPrefs[k]]))
    if($('sendUnits').checked)selected.imperial=!!localPrefs.imperial
    if(!Object.keys(selected).length)throw Error('Сначала отметьте, что перенести.')
    if(action==='saveSettings'){
      await request('saveSettings',selected)
      notice('Выбранные категории записаны на сервер.')
      return
    }
    const saved=await request('preferences'),patch={}
    let applied=0
    if('appearance' in selected&&theme.every(k=>typeof saved?.appearance?.[k]==='boolean')){
      for(const k of theme)patch[k]=saved.appearance[k]
      applied++
    }
    if('imperial' in selected&&typeof saved?.imperial==='boolean'){patch.imperial=saved.imperial;applied++}
    if(applied)window.applySharedAppearance(patch)
    if('stars' in selected&&Array.isArray(saved?.stars)){
      const names=models.filter(m=>saved.stars.includes(m.name)).map(m=>m.name)
      if(!store('stars',names))throw Error('Не удалось записать избранное.')
      fav=names
      applied++
    }
    await renderFlights()
    notice('Применено категорий · '+applied+' из '+Object.keys(selected).length+'. Отсутствующие значения пропущены.')
  }
  async function exchange(action,data){
    for(let n=0;;n++){
      if(!networkAllowed()){
        paused=true
        throw Error('Очередь приостановлена до подключения Wi-Fi.')
      }
      try{return await request(action,data)}
      catch(err){
        if(!err.retry||n>=2||!account||paused)throw err
        notice('Сеть недоступна. Повтор через '+(n+1)*2+' с…',true)
        await new Promise(done=>setTimeout(done,(n+1)*2000))
        if(paused)throw Error('Очередь приостановлена.')
      }
    }
  }
  async function push(track){
    if(!historyRows.includes(track))throw Error('Запись изменилась. Обновите список.')
    const result=await exchange('push',{name:track.name,rows:track.rows})
    if(result.id!==await key(track))throw Error('Идентификатор сохранённого полёта не совпадает. Обновите список.')
    if(!flights.some(f=>f.id===result.id))flights.unshift(result)
    keys.set(track,result.id)
  }
  async function pull(summary){
    if(historyRows.length>=20)throw Error('На телефоне уже 20 записей. Другие записи остаются на сервере.')
    const result=await exchange('pull',{id:summary.id})
    if(!Array.isArray(result.rows)||result.id!==summary.id||!result.rows.every(p=>Array.isArray(p)&&
          p.length===10&&p.every(n=>n===null||Number.isFinite(n))))throw Error('Сервер вернул неверный формат журнала.')
    let rows
    try{rows=Core.parseCsv(Core.csv(result.rows))}
    catch(_){throw Error('Проверьте формат записи на сервере.')}
    if(await key({rows})!==summary.id)throw Error('Полученный журнал отличается от выбранного. Обновите список.')
    if(record)throw Error('Сначала завершите запись на телефоне.')
    const same=historyRows.find(t=>JSON.stringify(t.rows)===JSON.stringify(rows))
    if(same){keys.set(same,result.id);return false}
    const item={name:String(result.name||'Полёт'),shared:String(result.note||''),rows,source:'Hub · '+account.origin,zone:Intl.DateTimeFormat().resolvedOptions().timeZone}
    const oldView=viewing
    if(!Journal.add(item))throw Error('Запись осталась на сервере. Проверьте свободное место.')
    keys.set(item,result.id)
    viewing=oldView>=0?oldView+1:-1
    if(page==='log')journal()
    return true
  }
  function confirmMerge(resume=false){
    const queued=read('hubTransfers',[])
    const box=$('approve')
    box.hidden=false
    const choice=(list,direction)=>{
      const order=list.map((t,i)=>({t,i,index:queued.indexOf(direction==='push'?t.uid:t.id)}))
      if(resume)order.sort((a,b)=>(a.index<0?Infinity:a.index)-(b.index<0?Infinity:b.index))
      return order.map(({t,i})=>{
      const id=direction==='push'?t.uid:t.id
      const checked=resume?queued.includes(id):direction==='push'||i<20-historyRows.length
      return `<div class="queueLine"><label><input type="checkbox" data-choice="${direction}" value="${i}" ${checked?'checked':''}> ${e(t.name)} · ${e(when(direction==='push'?t.rows[0][0]:t.started_ms))}</label>${list.length>1?'<button data-up type="button">Выше</button>':''}</div>`
    }).join('')
    }
    box.innerHTML=`<b>${e(account.username)} · ${e(account.origin)}</b>
      <p>На сервер с координатами</p>${choice(local,'push')||'—'}
      <p>В профиль на телефоне · свободно мест ${20-historyRows.length}</p>${choice(remote,'pull')||'—'}
      <small id="previewBytes"></small>
      <div class="actions">${hubButton('cancel','Отмена')}${hubButton('queue','Сохранить очередь')}${hubButton('approve','Объединить','','action')}</div>`
    for(const button of box.querySelectorAll('[data-up]'))button.onclick=()=>{
      const line=button.parentElement,prev=line.previousElementSibling
      if(prev?.classList.contains('queueLine'))prev.before(line)
    }
    box.onchange=()=>{
      const plan=proposal()
      const bytes=plan.get.reduce((v,f)=>v+(Number(f.row_bytes)||0),0)
      const estimate=plan.get.every(f=>Number.isSafeInteger(f.row_bytes))?' · около '+num(bytes/1024,1,' КиБ данных'):' · сервер не передал размер'
      $('previewBytes').textContent=`Отправить ${plan.send.length} · ${num(new Blob(plan.send.map(t=>JSON.stringify({name:t.name,rows:t.rows}))).size/1024,1,' КиБ')} данных. Получить ${plan.get.length}${estimate}. Удалений нет.`
    }
    box.onchange()
    // Keep the confirmation controls out from under the fixed navigation.
    box.querySelector('[data-hub="approve"]').scrollIntoView({block:'center',behavior:'instant'})
  }
  function proposal(){
    const chosen=(way,list)=>[...$('approve').querySelectorAll(`[data-choice="${way}"]:checked`)].map(n=>list[Number(n.value)])
    return {send:chosen('push',local),get:chosen('pull',remote)}
  }
  function saveQueue({send,get}){
    return store('hubTransfers',send.map(t=>t.uid).concat(get.map(t=>t.id)))
  }
  async function resolveFields(i){
    const {f,track}=conflicts[i]
    const box=content.querySelector(`[data-diff="${i}"]`)
    const fromPhone=k=>box.querySelector(`[data-field="${k}"]`).value==='phone'
    const name=fromPhone('name')?track.name:f.name
    const note=(fromPhone('note')?track.shared:f.note)||''
    if(!historyRows.includes(track)||record)throw Error('Журнал изменён. Обновите список.')
    const edited=await request('edit',{id:f.id,revision:f.revision,name,note})
    if(edited.id!==f.id||edited.name!==name||edited.note!==note||!historyRows.includes(track))throw Error('Обновите обе копии.')
    if(!Journal.commit(historyRows.map(t=>t===track?{...track,name,shared:note}:t)))throw Error('На сервере сохранено. Повторите загрузку сведений.')
    flights=flights.map(v=>v===f?edited:v)
    store('hubSuccess',Date.now())
    await renderFlights()
  }
  async function importGuest(){
    if(record)throw Error('Завершите запись.')
    const shared=JSON.parse(localStorage.getItem('tracks')||'[]')
    const ids=new Set(await Promise.all(historyRows.map(key)))
    let n=0
    for(const t of shared){
      if(!Journal.valid(t))continue
      const id=await key(t)
      if(!ids.has(id)&&historyRows.length<20&&Journal.add({name:t.name,rows:t.rows,source:'С телефона'})){
        n++;ids.add(id)
      }
    }
    notice('Скопировано на телефоне · '+n)
    await renderFlights()
  }
  async function transfer(action,i){
    if(record)throw Error('Сначала завершите запись полёта.')
    const batch=action==='approve'
    const {send,get}=batch?proposal():{send:action==='push'?[local[i]]:[],get:action==='pull'?[remote[i]]:[]}
    if(!send.length&&!get.length)throw Error('Выберите хотя бы одну запись.')
    if(get.length>20-historyRows.length)throw Error('Выберите меньше записей. На телефоне до 20 выездов.')
    paused=false
    if(get.length&&Sky.freeBytes instanceof Function&&Number(Sky.freeBytes())<get.reduce((sum,f)=>sum+Number(f.row_bytes||0)*3,1048576))throw Error('На устройстве мало места для очереди.')
    if(batch&&!saveQueue({send,get}))throw Error('Не удалось сохранить очередь.')
    if(batch){
      const pause=document.createElement('button')
      pause.textContent='Пауза после записи'
      pause.onclick=()=>{paused=true;pause.disabled=true}
      $('approve').replaceChildren(pause)
    }
    let sent=0,received=0,fetched=0
    try{
      for(const t of send){
        if(paused)break
        notice(`Отправка ${sent+1} из ${send.length}…`)
        await push(t);sent++
        if(batch)saveQueue({send:send.slice(sent),get})
      }
      for(const t of get){
        if(paused)break
        notice(`Получение ${fetched+1} из ${get.length}…`)
        if(await pull(t))received++
        fetched++
        if(batch)saveQueue({send:[],get:get.slice(fetched)})
      }
      if(paused){notice('Очередь приостановлена. Для продолжения проверьте очередь.');return}
      store('hubSuccess',Date.now())
      notice(`Отправлено ${sent} · Получено ${received} · Пропущено ${batch?local.length+remote.length-sent-fetched:0}`)
    }catch(err){
      throw Error(`${err.message} ${err.retry?'Можно повторить позже.':'Проверьте данные.'} Отправлено ${sent} · Получено ${received}. Обновите список перед повтором.`)
    }finally{
      if(account){
        await renderFlights()
        const skipped=[...local.map((t,i)=>[t,'push',i]),...remote.map((t,i)=>[t,'pull',i])]
        if(batch&&skipped.length){
          const note=document.createElement('details')
          note.innerHTML='<summary>Не передано · '+skipped.length+'</summary>'+skipped.map(([t,way,i])=>
            row(t.name,way==='push'?'На телефоне':'На сервере',hubButton(way,way==='push'?'Отправить':'Получить',i))).join('')
          content.prepend(note)
        }
      }
    }
  }
  function renderRoutes(){
    content.innerHTML=`<div class="panel">${heading('Планы маршрутов')}
      <p>Создайте план в веб-панели сервера. Здесь его можно посмотреть и сохранить в GPX. Команды на дрон не отправляются.</p>
      ${routes.map((r,i)=>row(r.name,`Точек · ${r.points.length}`,hubButton('route','Схема',i))).join('')||'<small>Маршрутов пока нет.</small>'}
      </div><div id="routePreview"></div>`
  }
  function routePoints(i){
    const p=routes[i].points
    if(!Array.isArray(p)||!p.length||p.length>5000||!p.every(x=>Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&
        Math.abs(x.lat)<=90&&Math.abs(x.lon)<=180))throw Error('В плане есть неверные координаты.')
    return p
  }
  function route(i){
    const coords=routePoints(i).map(p=>[null,p.lat,p.lon])
    const preview=$('routePreview')
    preview.innerHTML=`<div class="panel"><b>${e(routes[i].name)}</b>
      <canvas id="routeMap" width="720" height="322"></canvas>
      <p>${num(Core.stats(coords).meters,0,' м')} · ${coords.length} точек</p>
      ${hubButton('routeExport','Сохранить GPX',i,'action')}</div>`
    plot(coords,$('routeMap'))
    preview.scrollIntoView({block:'center'})
  }
  function routeExport(i){
    const points=routePoints(i).map(p=>`<rtept lat="${p.lat}" lon="${p.lon}"/>`).join('')
    Sky.save('gpx',`<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="SkyShelf" xmlns="http://www.topografix.com/GPX/1/1"><rte>${points}</rte></gpx>`)
  }
  function scheduledPanel(){
    if(typeof Sky.scheduledStatus!=='function')return ''
    return `<details><summary>Отправить по расписанию</summary>
      <label>Начать не ранее (местное время)<input id="hubAt" type="datetime-local"></label>
      <label><input type="checkbox" id="hubCharging"> Только на зарядке</label>
      <small>Выберите время в ближайшие 12 часов, затем файл. Android дождётся безлимитной сети. Одно задание на сеанс. Работает в фоне, пока жив процесс. При выходе, закрытии приложения или перезагрузке задание отменяется. Для немедленной отправки очистите время.</small>
      <output id="hubScheduled">${e(Sky.scheduledStatus()||'Заданий нет')}</output>
      <div class="actions">${hubButton('jobStatus','Проверить статус')}${hubButton('stopJob','Отменить задание')}</div></details>`
  }
  function renderFiles(){
    content.innerHTML=`<div class="panel">${heading('Архив')}
      <label>Скорость при отправке по частям<select id="sendSpeed">${[0,128,256,512,1024,2048,4096,8192].map(n=>`<option value="${n}" ${n===read('hubSpeed',0)?'selected':''}>${n?n+' КиБ/с':'Без ограничения'}</option>`).join('')}</select></label>
      ${scheduledPanel()}
      <p>Проверьте имя файла на адреса, фамилии и серийные номера. Выберите файл для отправки в свой архив. До 512 МиБ за один раз.</p>
      <div class="actions">${hubButton('media','Фото или видео')}${hubButton('firmware','ZIP или BIN')}</div>
      <small>Файлы сверяются по SHA-256. После обрыва выберите тот же файл. Новый сервер SkyShelf продолжит приём с подтверждённой части.</small>
      </div><div class="panel"><h3>На сервере · ${files.length}</h3>
      ${files.length>limit||nextFiles?hubButton('moreFiles','Ещё 25'):''}${files.slice(0,limit).map((f,i)=>row(f.name,`${f.kind==='media'?'Медиа':'Прошивка'} · ${num(f.size/1048576,2,' МиБ')}`,
        hubButton('download','Скачать',i))).join('')||'<p>В архиве пока нет файлов.</p>'}</div>`
  }
  function filePage(data,append){
    const items=Array.isArray(data)?data:data?.items
    if(!Array.isArray(items)||data.after&&data.after===nextFiles&&append)throw Error('Не удалось прочитать следующую страницу архива.')
    nextFiles=data.after||null
    files=append?files.concat(items):items
    limit=append?limit+25:25
    renderFiles()
  }
  async function refresh(target){
    tab=target
    $('hubSession').querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.hub===tab))
    content.innerHTML=''
    notice('Обновление списка…')
    const data=await request(tab)
    if(tab==='files'){
      filePage(data,false)
      notice()
      return
    }
    if(!Array.isArray(data))throw Error('Неизвестный формат ответа сервера.')
    if(tab==='flights'){flights=data;await renderFlights()}
    if(tab==='routes'){routes=data;renderRoutes()}

    notice()
  }
  async function act(action,i){
    if(action==='panel'){
      Sky.panel(account?account.origin:$('hubAddress').value.trim())
      return
    }
    if((action==='login'||action==='logout')&&record)throw Error('Сначала завершите запись полёта.')
    if(action==='login'){await login();return}
    if(!account)return
    switch(action){
      case 'logout':{
        const clear=$('cacheLogout').checked
        try{await request('logout');notice('Вы вышли из учётной записи.')}
        finally{reset();$('cacheLogout').checked=false;if(clear)Sky.clearPreviews?.()}
        break
      }
      case 'refresh':await refresh(tab);break
      case 'routes':case 'flights':case 'files':await refresh(action);break
      case 'journal':go('log');break
      case 'merge':confirmMerge();break
      case 'importGuest':await importGuest();break
      case 'resolve':await resolveFields(i);break
      case 'queue':if(saveQueue(proposal())){await renderFlights();notice('Очередь сохранена. Запуск только вручную.')};break
      case 'resume':confirmMerge(true);break
      case 'saveSettings':case 'loadSettings':await settings(action);break
      case 'moreFiles':
        if(nextFiles)filePage(await request('files',{after:nextFiles}),true)
        else{limit+=25;renderFiles()}
        break
      case 'cancel':$('approve').hidden=true;break
      case 'approve':case 'push':case 'pull':await transfer(action,i);break
      case 'route':route(i);break
      case 'routeExport':routeExport(i);break
      case 'jobStatus':$('hubScheduled').textContent=Sky.scheduledStatus()||'Заданий нет';break
      case 'stopJob':Sky.cancelScheduled();$('hubScheduled').textContent='Проверьте статус задания.';break
      case 'media':case 'firmware':{
        const input=$('hubAt'),plan={kind:action,speed:Number($('sendSpeed').value)}
        if(input&&!input.validity.valid)throw Error('Проверьте дату и время.')
        if(input?.value){
          const at=new Date(input.value).getTime(),delay=at-Date.now()
          if(!(delay>0&&delay<=43200000))throw Error('Укажите время в ближайшие 12 часов.')
          Object.assign(plan,{at,charging:$('hubCharging').checked})
        }
        notice('Выбор файла…')
        store('hubSpeed',plan.speed)
        const sent=await request('upload',plan)
        if(sent?.scheduled){
          $('hubScheduled').textContent=Sky.scheduledStatus()
          input.value=''
          notice('Задание передано Android. Проверьте статус в разделе расписания.')
          break
        }
        await refresh('files')
        notice('Файл отправлен. SHA-256 совпадает.')
        break
      }
      case 'download':
        notice('Сохранение и проверка файла…')
        await request('download',files[i])
        notice('Файл сохранён. SHA-256 совпадает.')
        break
    }
  }
  $('hub').addEventListener('click',async event=>{
    const b=event.target.closest('[data-hub]')
    if(!b||busy||!loaded)return
    lock(true)
    try{await act(b.dataset.hub,Number(b.dataset.i))}
    catch(err){notice(err.message,true)}
    finally{lock(false)}
  })
  $('hubPassword').addEventListener('keydown',ev=>{
    if(ev.key==='Enter')$('hubLogin').querySelector('button').click()
  })
}
