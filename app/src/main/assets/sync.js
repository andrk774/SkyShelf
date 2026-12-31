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
  function reset(){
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
      pending={action,resolve,reject}
      try{Sky.sync(action,JSON.stringify(data))}
      catch(_){pending=null;reject(Error('Не удалось обратиться к Android.'))}
    })
  }
  window.hubReceive=(action,payload)=>{
    if(!pending || action!==pending.action)return
    const {resolve,reject}=pending
    pending=null
    try{
      if(!payload)throw Error('Выбор отменён.')
      const result=JSON.parse(payload)
      if(!result.signed)reset()
      if(result.error)throw Error(result.error)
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
    const snapshot=historyRows.slice()
    const ids=await Promise.all(snapshot.map(key))
    if(!account || tab!=='flights')return
    const known=new Set(flights.map(f=>f.id))
    local=snapshot.filter((r,i)=>!known.has(ids[i])&&ids.indexOf(ids[i])===i)
    remote=flights.filter(f=>!ids.includes(f.id))
    content.innerHTML=`<div class="panel">${heading('Полёты')}
      ${cards([['Телефон',snapshot.length],['Сервер',flights.length],['Совпало',flights.length-remote.length]])}
      <small>Скопируйте нужные записи или объедините оба журнала. Название не влияет на сравнение. Данные не удаляются.</small>
      ${local.length||remote.length?hubButton('merge','Объединить журналы','','action'):'<p>Новых записей нет.</p>'}
      <div id="approve" hidden class="confirm"></div></div>`+
      (local.length?`<div class="panel"><h3>Только на телефоне</h3>
        <small>При отправке сервер получит координаты и телеметрию.</small>
        ${local.map((t,i)=>row(t.name,when(t.rows[0][0]),hubButton('push','Отправить',i))).join('')}</div>`:'')+
      (remote.length?`<div class="panel"><h3>Только на сервере</h3>
        ${remote.map((t,i)=>row(t.name,when(t.started_ms),hubButton('pull','Получить',i))).join('')}</div>`:'')+
      hubButton('journal','Открыть журнал телефона','','text')
  }
  async function push(track){
    if(!historyRows.includes(track))throw Error('Запись изменилась. Обновите список.')
    const result=await request('push',{name:track.name,rows:track.rows})
    if(result.id!==await key(track))throw Error('Идентификатор сохранённого полёта не совпадает. Обновите список.')
    if(!flights.some(f=>f.id===result.id))flights.unshift(result)
    keys.set(track,result.id)
  }
  async function pull(summary){
    if(historyRows.length>=20)throw Error('На телефоне уже 20 записей. Другие записи остаются на сервере.')
    const result=await request('pull',{id:summary.id})
    if(!Array.isArray(result.rows)||result.id!==summary.id||!result.rows.every(p=>Array.isArray(p)&&
          p.length===10&&p.every(n=>n===null||Number.isFinite(n))))throw Error('Сервер вернул неверный формат журнала.')
    let rows
    try{rows=Core.parseCsv(Core.csv(result.rows))}
    catch(_){throw Error('Проверьте формат записи на сервере.')}
    if(await key({rows})!==summary.id)throw Error('Полученный журнал отличается от выбранного. Обновите список.')
    if(record)throw Error('Сначала завершите запись на телефоне.')
    const same=historyRows.find(t=>JSON.stringify(t.rows)===JSON.stringify(rows))
    if(same){keys.set(same,result.id);return false}
    const item={name:String(result.name||'Полёт'),rows}
    const merged=[item,...historyRows]
    if(!store('tracks',merged))throw Error('Место на телефоне закончилось. Запись осталась на сервере.')
    keys.set(item,result.id)
    historyRows=merged
    if(viewing>=0)viewing++
    if(page==='log')journal()
    return true
  }
  function confirmMerge(){
    const box=$('approve')
    box.hidden=false
    const download=Math.min(remote.length,Math.max(0,20-historyRows.length))
    box.innerHTML=`<b>${e(account.username)} · ${e(account.origin)}</b>
      <p>Передать полёты с координатами (${local.length}) и сохранить на этом телефоне записи сервера (${download})?</p>
      ${download<remote.length?'<small>На телефоне лимит 20 полётов. Остальные останутся на сервере.</small>':''}
      <div class="actions">${hubButton('cancel','Отмена')}${hubButton('approve','Объединить','','action')}</div>`
  }
  async function transfer(action,i){
    if(record)throw Error('Сначала завершите запись полёта.')
    const send=action==='push'?[local[i]]:action==='approve'?local.slice():[]
    const get=action==='pull'?[remote[i]]:action==='approve'?remote.slice(0,Math.max(0,20-historyRows.length)):[]
    let sent=0,received=0
    try{
      for(const t of send){notice(`Отправка ${sent+1} из ${send.length}…`);await push(t);sent++}
      for(const [n,t] of get.entries()){notice(`Получение ${n+1} из ${get.length}…`);if(await pull(t))received++}
      notice(`Отправлено ${sent} · Получено ${received}`)
    }catch(err){
      throw Error(`${err.message} Отправлено ${sent} · Получено ${received}. Обновите список перед повтором.`)
    }finally{
      if(account)await renderFlights()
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
  function renderFiles(){
    content.innerHTML=`<div class="panel">${heading('Архив')}
      <p>Выберите файл для отправки в свой архив. До 512 МиБ за один раз.</p>
      <div class="actions">${hubButton('media','Фото или видео')}${hubButton('firmware','ZIP или BIN')}</div>
      <small>Файлы сверяются по SHA-256. Проверяйте источник прошивки перед использованием.</small>
      </div><div class="panel"><h3>На сервере · ${files.length}</h3>
      ${files.map((f,i)=>row(f.name,`${f.kind==='media'?'Медиа':'Прошивка'} · ${num(f.size/1048576,2,' МиБ')}`,
        hubButton('download','Скачать',i))).join('')||'<p>В архиве пока нет файлов.</p>'}</div>`
  }
  async function refresh(target){
    tab=target
    $('hubSession').querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('active',b.dataset.hub===tab))
    content.innerHTML=''
    notice('Обновление списка…')
    const data=await request(tab)
    if(!Array.isArray(data))throw Error('Неизвестный формат ответа сервера.')
    if(tab==='flights'){flights=data;await renderFlights()}
    if(tab==='routes'){routes=data;renderRoutes()}
    if(tab==='files'){files=data;renderFiles()}
    notice()
  }
  async function act(action,i){
    if(action==='panel'){
      Sky.panel(account?account.origin:$('hubAddress').value.trim())
      return
    }
    if(action==='login'){await login();return}
    if(!account)return
    switch(action){
      case 'logout':await request('logout');reset();notice('Вы вышли из учётной записи.');break
      case 'refresh':await refresh(tab);break
      case 'routes':case 'flights':case 'files':await refresh(action);break
      case 'journal':go('log');break
      case 'merge':confirmMerge();break
      case 'cancel':$('approve').hidden=true;break
      case 'approve':case 'push':case 'pull':await transfer(action,i);break
      case 'route':route(i);break
      case 'routeExport':routeExport(i);break
      case 'media':case 'firmware':
        notice('Выбор и отправка файла…')
        await request('upload',{kind:action})
        await refresh('files')
        notice('Файл отправлен. SHA-256 совпадает.')
        break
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
