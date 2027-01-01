'use strict';
(() => {
  let report
  try {report=JSON.parse(Sky.compatibility())} catch {}
  const r=report||{family:Sky.family(),version:'1.2.0',flavor:Sky.family()==='—'?(syncEnabled?'Hub':'Offline'):'MSDK '+Sky.family()}
  $('edition').textContent=r.flavor+' · '+r.version
  // Sample only an active media editor. Keep recording and playback timing intact.
  let hot=false
  function thermal(){
    if(document.hidden||page!=='media'||typeof Sky.thermalLimit!=='function')return
    const next=Sky.thermalLimit()
    if(next!==hot){
      hot=next
      toast(hot?'Нагрев телефона. Превью и графики обновляются реже.':'Обычная частота превью восстановлена.')
    }
  }
  window.previewBudget=()=>hot?1000:0
  document.addEventListener('visibilitychange',thermal)
  window.addEventListener('sky-preview',thermal)
  setInterval(thermal,5000)
  const preferences=[
    ['dark','Тёмная тема'],['contrast','Высокая контрастность'],['large','Крупный текст'],
    ['imperial','Футы и мили в час для высоты, пути и скорости'],
    ['gloves','Кнопки для перчаток'],['left','Кнопки слева'],['restore','Возвращаться на последнюю вкладку']
  ]
  let prefs=read('appearance',{}),previous, pins=read('actionPins',[]),recent=read('recentViews',[])
  const palettes={
    redGreen:['#85ccff','#fff0a3','#ef96fd','#ff965f','#d0d0d0'],
    blueYellow:['#55e8b5','#ff9daa','#f2faff','#e1a4ff','#b6c0c0'],
    mono:['#eee','#fff','#dadada','#fff','#b9b9b9']
  }
  window.chartPalette=()=>palettes[prefs.palette]||(prefs.contrast?palettes.mono:null)
  window.deskUnit=unit=>prefs.imperial&&(
    unit==='м'?{factor:1/0.3048,label:'фт'}:unit==='м/с'?{factor:1/0.44704,label:'миль/ч'}:null)
  const viewport=window.visualViewport
  if(viewport){
    const adapt=()=>{
      const inset=innerHeight-viewport.height-viewport.offsetTop
      const container=document.documentElement.style
      if(inset>76&&viewport.scale<=1.01)container.setProperty('--desk-keyboard',(inset+8)+'px')
      else container.removeProperty('--desk-keyboard')
    }
    viewport.addEventListener('resize',adapt)
    viewport.addEventListener('scroll',adapt)
  }
  const notices=[]
  window.deskNotice=text=>{
    notices.unshift({text:String(text).slice(0,800),scope:logScope,time:new Date().toLocaleTimeString('ru-RU')})
    notices.splice(10)
    if(page==='desk'&&$('deskMessages'))messages()
  }
  function messages(){
    const list=notices.filter(x=>x.scope===logScope)
    $('deskMessages').innerHTML=list.length?'<h3>Сообщения этого сеанса</h3>'+list.map(({time,text})=>
      '<details><summary>'+time+' · '+e(text.slice(0,36))+(text.length>36?'…':'')+'</summary><p>'+e(text)+'</p><button class="text" data-copy>Выделить текст</button></details>'
    ).join('')+'<button id="clearNotes" class="text">Очистить сообщения</button>':''
  }
  const viewed=()=>read(logScope+'viewedTracks',[])
  window.deskRemember=t=>{
    if(t?.uid)store(logScope+'viewedTracks',[t.uid,...viewed().filter(id=>id!==t.uid)].slice(0,5))
  }
  function recentObjects(){
    return viewed().map(id=>historyRows.findIndex(t=>t.uid===id)).filter(i=>i>=0)
      .map(i=>btn('recentTrack',historyRows[i].name,i,'text')).join('')
  }
  window.deskRelated=t=>{
    const ts=t.rows[0][0],end=t.rows[t.rows.length-1][0]
    const device=t.model&&models.find(m=>Core.simple(m.name)===Core.simple(t.model))
    const photos=media.map((f,i)=>Number.isFinite(f.meta?.time)&&f.meta.time>=ts&&f.meta.time<=end?
      btn('relatedMedia',f.name,i,'text'):'').join('')
    const related=historyRows.map((u,i)=>u!==t&&((t.project&&u.project===t.project)||(u.parent&&u.parent===t.uid)||(t.parent&&t.parent===u.uid))?
      btn('recentTrack',u.name,i,'text'):'').join('')
    const time=new Date(ts)
    return '<details><summary>Местное время и UTC</summary><p>'+e(time.toLocaleString('ru-RU'))+' · '+e(time.toISOString())+'</p></details>'+
      '<details><summary>Связанные объекты</summary><div class="actions">'+
      (device?btn('relatedModel',device.name,device.name):btn('equipment','Моя техника'))+related+'</div>'+
      (photos?'<p>Фото по интервалу EXIF. Проверьте часы камеры.</p>'+photos:'<p>Среди открытых файлов нет фото с совпадающим временем EXIF.</p>'+btn('media','Выбрать файлы'))+'</details>'
  }
  document.addEventListener('click',ev=>{
    const action=ev.target.closest('[data-act]')?.dataset
    if(action?.act==='recentTrack'&&historyRows[action.id]&&!record){
      viewing=+action.id;window.deskRemember(historyRows[viewing]);go('log')
    }
    if(action?.act==='relatedModel'){go('models');group='Все';$('search').value=action.id;catalog();window.scrollTo(0,0)}
    if(action?.act==='relatedMedia'&&media[action.id]){go('media');showMedia(+action.id)}
  })
  window.deskPurge=async confirm=>{
    const scope=logScope
    if(record)return toast('Сначала завершите запись')
    let archived='объём не определён',total=0
    try{archived=await Journal.archiveCounts()}catch{}
    if(scope!==logScope||page!=='info'||!$('shade').hidden)return
    for(let i=0;i<localStorage.length;i++){
      const k=localStorage.key(i)
      if(!k.endsWith('tracks'))continue
      try{total+=JSON.parse(localStorage.getItem(k)).length||0}catch{}
    }
    const list=historyRows.map(t=>t.name||'Без названия')
    const names=read(scope+'equipment.v1',{}).units?.map(u=>u.number+' '+u.model)||[]
    ask(['Удалить все местные данные SkyShelf для всех профилей?',
      'Записей в списках · '+total+' · в архиве и корзине · '+archived,
      'Текущий список · '+(list.join(', ')||'пусто'),
      'Техника текущего профиля · '+(names.join(', ')||'нет'),
      'Избранное · '+(fav.join(', ')||'пусто'),
      'Также удалятся черновики, настройки и карточки оборудования. Файлы экспорта сохранятся.'].join('\n'),
    ()=>{if(scope===logScope&&!record)confirm()})
  }
  window.deskInvalid=(id,message)=>{
    const field=$(id)
    field.closest('details')?.setAttribute('open','')
    field.setAttribute('aria-invalid','true')
    field.addEventListener('input',()=>field.removeAttribute('aria-invalid'),{once:true})
    field.focus()
    toast(message)
  }
  const shortcuts=[
    ['models','Поиск модели','пульт каталог сравнить избранное'],
    ['research','Лаборатория прошивок','модули аппарат совместимость архив Phantom 3 BIN ZIP сравнить'],
    ['updates','Архив DJI','версии проверить контрольная сумма SHA-256'],
    ['equipment','Техника','батарея камера подключение обслуживание осмотр подготовка диагностика телеметрия'],
    ['log','Журнал и экспорт','импорт координаты трек история копия восстановление CSV GPX'],
    ['media','Обработка фото и видео','редактировать MP4 JPEG монтаж'],
    ['training','Практикум','подсказки обучение тренировка упражнения'],
    ['info','Сведения о телефоне','ключ совместимость паспорт разрешения Android 16 КБ ABI WebView режим памяти'],
    ...(syncEnabled?[['hub','Синхронизация и восстановление','сервер архив файлы резервная копия планы обмен аккаунт']]:[]),
    ['privacy','Копия для передачи','сервис клиент отчёт конфиденциальность скрыть координаты зона'],
    ['home','Обзор','перед вылетом']
  ]
  function buttons(list) {
    return list.map(id=>shortcuts.find(s=>s[0]===id)).filter(Boolean).map(([id,name])=>btn(id,name)).join('')
  }
  function apply(){
    for(const [key] of preferences) document.body.classList.toggle('pref-'+key,!!prefs[key])
    $('pins').innerHTML=buttons(pins)
    const order=read('tabOrder',[])
    if(Array.isArray(order)) pages.sort((a,b)=>(order.includes(a[0])?order.indexOf(a[0]):99)-(order.includes(b[0])?order.indexOf(b[0]):99))
  }
  apply()
  window.applySharedAppearance=patch=>{
    const next={...prefs,...patch}
    if(!store('appearance',next))throw Error('Настройки не сохранены.')
    previous=prefs
    prefs=next
    apply()
  }
  window.deskVisit=(to,from)=>{
    if(from==='models'&&to!==from)window.deskListTop=scrollY
    if(from!==to&&shortcuts.some(s=>s[0]===from)){
      recent=[from,...recent.filter(x=>x!==from)].slice(0,4)
      store('recentViews',recent)
    }
    if(loaded&&prefs.restore&&pages.some(p=>p[0]===to))store('lastView',to)
  }
  window.startShortcut=()=>{
    const s=typeof Sky.initialView==='function'?Sky.initialView():null
    return ['log','models','training'].includes(s)?s:null
  }
  window.deskInitial=()=>{
    const saved=prefs.restore&&read('lastView','home')
    return pages.some(p=>p[0]===saved)?saved:'home'
  }
  function conditions(sdk,api,page,key){
    const isDJI=['4','5'].includes(sdk)
    return [['Сборка',isDJI?'Включает DJI SDK '+sdk:'Только локальные функции'+(syncEnabled?' и Hub':''),!isDJI],
      ['Ключ разработчика',isDJI?(key?'Задан':'Отсутствует'):'Не требуется',isDJI&&!key],
      ['Страницы памяти',!page?'Не определены':page===4096?'4 КБ · штатный режим':page===16384?
      (api>=36?'16 КБ · возможен режим совместимости':'16 КБ · для DJI нужен Android 16+'):'Неподдерживаемый размер',page!==4096&&!(page===16384&&api>=36)],
      ['Автономный запуск',r.offline?'Включён владельцем':'Не задан',r.offline]]
  }
  // SAF retains only the owner's choice of folder. Each import still uses the system picker.
  window.refreshMediaFolder=()=>{
    if(typeof Sky.checkMediaFolder!=='function')return
    if(!$('folderHint')){
      $('pick').closest('.panel').insertAdjacentHTML('beforebegin',`<div class="panel" id="folderHint">
        <h3>Папка медиа</h3>
        <p id="folderLabel" role="status">Проверяем доступ…</p>
        <div class="actions"><button id="folderPick">Выбрать папку</button>
        <button hidden id="folderClear" class="text">Забыть папку</button></div>
        <small>Android запомнит доступ на чтение для этой установки на устройстве. Файлы выбираются отдельно. Для приватности используйте выделенную папку.</small>
        </div>`)
      $('folderPick').onclick=()=>Sky.chooseMediaFolder()
      $('folderClear').onclick=()=>ask('Отозвать доступ SkyShelf к папке? Исходники останутся на месте.',()=>Sky.forgetMediaFolder(),'Забыть')
    }
    Sky.checkMediaFolder()
  }
  window.mediaFolderResult=label=>{
    if(!$('folderHint'))return
    $('folderLabel').textContent=label===null?'Папка недоступна. Проверьте носитель или выберите папку заново.':
      label?'Начинать выбор в папке «'+label+'»':'Папка не задана. Можно выбирать отдельные файлы.'
    $('folderClear').hidden=label===''
    $('folderPick').textContent=label===null?'Выбрать заново':label?'Сменить папку':'Выбрать папку'
  }
  window.discardPreview=()=>{
    if(page==='media'||!media.length)return
    $('preview').querySelectorAll('video').forEach(v=>{v.pause();v.removeAttribute('src');v.load()})
    $('preview').replaceChildren()
    image=null
    $('edit').hidden=true
  }
  let zone=Intl.DateTimeFormat().resolvedOptions().timeZone
  function updateZone(){
    const next=Intl.DateTimeFormat().resolvedOptions().timeZone
    if(next===zone||!loaded||record||document.activeElement?.matches('input,select,textarea'))return
    zone=next
    if(page==='log')journal()
    if(page==='hub')window.hubView()
    if(page==='info')window.showCompatibility()
    toast('Местное время обновлено · '+zone)
  }
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateZone()})
  setInterval(updateZone,30000)
  let apkText=''
  window.apkResult=text=>{
    apkText=String(text)
    if($('apkResult'))$('apkResult').textContent=apkText
  }
  function preflight(){
    const sdk=$('candidate').value
    const abi=sdk==='4'?/armeabi-v7a|arm64-v8a/:/arm64-v8a/
    const list=conditions(sdk,r.api,r.page,$('haveKey').checked).slice(0,3)
    list.push(['ABI',abi.test(r.abi)?'подходит':'проверьте архитектуру',!abi.test(r.abi)],
      ['Первая регистрация','нужна сеть и привязка ключа к app.skyshelf.v'+sdk,true])
    $('preflight').innerHTML=list.map(([k,v,w])=>`<p>${k} · ${tag(v,w)}</p>`).join('')
  }
  window.showCompatibility=()=>{
    const events=(r.history||[]).map(v=>v.split('\t'))
    $('compat').innerHTML=`<div class="panel"><h3>Паспорт устройства</h3>
      ${cards([['Android',r.android||'—'],['API',r.api||'—'],['Страница',r.page?r.page/1024+' КБ':'—'],['Сборка',r.flavor]])}
      <p>ABI · ${e(r.abi||'—')}<br>WebView · ${e(r.webview||'—')}<br>Пакет · ${e(r.package||'—')}<br>Исходники · ${e(r.revision||'local')}<br>Библиотеки APK · ${num(r.libs/1048576,1,' МиБ')}<br>Свободно · ${num(r.availableBytes/1048576,0,' МиБ')}</p>
      <p>WebView отображает интерфейс. ABI определяет архитектуру процессора. Страница — единица адресации памяти. Её размер не показывает объём ОЗУ.</p>
      ${Number.isFinite(r.availableBytes)&&r.availableBytes<64*1048576?'<div class="panel" role="alert"><h3>Мало места</h3><p>Осталось меньше 64 МиБ. Сохраните архив на внешнем носителе перед импортом, монтажом или обновлением.</p>'+btn('log','Экспортировать журнал')+'</div>':''}
      ${typeof Sky.clearPreviews==='function'?'<button id="clearPreviews">Очистить временные данные WebView</button>':''}
      ${report?'<button id="exportBoot">Сохранить диагностику без фото и журнала</button>':''}
      <h3>Условия запуска SDK</h3>
      ${conditions(r.family,r.api,r.page,r.key).map(([k,v,w])=>`<p>${k} · ${tag(v,w)}</p>`).join('')}
      <p>Запрос манифеста · ${r.family==='—'?'без специального режима':'pageSizeCompat enabled'}<br>Загрузчик · ${r.loaded?'выполнен':'не загружен'}<br>Выбор документов · ${r.documents===true?'доступен':r.documents===false?'нет обработчика':'не проверен'}</p>
      <p>Для пульта нужны разрешения на устройства и местоположение по запросу Android. Экспорт использует системный выбор файла.</p>
      <details><summary>Данные и разрешения</summary>
      <p>Каталог, избранное, черновики, журнал, учебные результаты и настройки находятся в профиле приложения. Архив журнала использует IndexedDB. При удалении приложения эти данные могут быть потеряны.</p>
      <p>Импорт и монтаж читают выбранные файлы. Экспорт остаётся в выбранной папке. Hub хранит переданные копии и резервные снимки на сервере. Выход из аккаунта не удаляет локальную копию.</p>
      <p>Разрешения Android для этой установки</p><ul>${(r.granted||[]).map(name=>`<li>${e(name)}</li>`).join('')||'<li>Нет сведений</li>'}</ul></details>
      ${report?'<button id="appPerms">Разрешения приложения</button>':''}
      <details id="testBuild"><summary>Перед установкой другой сборки</summary>
      <label>Версия SDK <select id="candidate"><option value="4">MSDK 4</option><option value="5">MSDK 5</option></select></label>
      <label><input type="checkbox" id="haveKey"> У меня есть ключ этой сборки</label>
      <div id="preflight"></div>
      ${typeof Sky.reviewApk==='function'?'<button id="checkApk">Проверить APK без установки</button><p>До 512 МиБ. Временная копия удаляется после проверки.</p><output id="apkResult" role="status"></output>':''}
      </details>
      ${report&&r.family!=='—'?`<p>${events.length>=2?'Было несколько сбоев. Включите автономный режим и экспортируйте журнал. ':''}Изменение вступит в силу после перезапуска процесса.</p><button id="safeNext">${r.offline?'Разрешить запуск SDK':'Всегда запускать автономно'}</button>`:''}
      <button data-act="training" data-topic="${r.page===16384?'16 КБ':'SDK'}">Разобрать ошибку</button>
      ${report&&typeof Sky.deviceLock==='function'?`<h3>Защита приложения</h3><p>Проверка владельца средствами Android после сворачивания. Снимки экрана при блокировке запрещены. Шифрование экспортированных файлов не включается.</p><button id="deviceLock">${Sky.deviceLock()?'Отключить':'Включить'} блокировку</button>`:''}
      <h3>История загрузки</h3><small>До 24 событий. События старше 30 дней очищаются при просмотре.</small>${events.map(([t,p,s])=>`<p>${e(new Date(+t).toLocaleString('ru-RU'))} · ${e(p)} · ${s==='interrupted'?'прервано при запуске':e(s)}</p>`).join('')||'<small>Сбоев не зарегистрировано</small>'}
      ${btn('log','Открыть журнал для экспорта')}</div>`
    $('candidate').onchange=$('haveKey').onchange=preflight
    preflight()
    if($('checkApk')){
      $('apkResult').textContent=apkText
      $('checkApk').onclick=()=>{window.apkResult('Выбор и чтение APK…');Sky.reviewApk()}
    }
    if($('clearPreviews'))$('clearPreviews').onclick=()=>Sky.clearPreviews()
    if($('exportBoot'))$('exportBoot').onclick=()=>{
      const {android,api,page,abi,version,revision,flavor,webview,history}=r
      const data=JSON.stringify({android,api,page,abi,version,revision,flavor,webview,history},null,2)
      ask('Сохранить сведения о системе, версии и времени сбоев запуска? Геопозиция, ключи, журнал и снимки не включены.',()=>Sky.save('json',data),'Сохранить')
    }
    if($('deviceLock'))$('deviceLock').onclick=()=>Sky.toggleLock()
    if($('appPerms'))$('appPerms').onclick=()=>Sky.permissions()
    if($('safeNext'))$('safeNext').onclick=()=>{
      if(!Sky.offlineNext(!r.offline))return toast('Не удалось изменить режим')
      r.offline=!r.offline;window.showCompatibility()
    }
  }
  const normalize=s=>s.toLowerCase().replaceAll('ё','е').trim()
  function search(){
    const words=normalize($('finder').value).split(/\s+/)
    const match=shortcuts.filter(row=>words.every(w=>normalize(row.join(' ')+' '+(window.skyLabel?.(row[1])||'')).includes(w)))
    $('matches').innerHTML=match.map(([id,label])=>`<div class="row">${btn(id,label,'','text')}<button data-pin="${id}" aria-pressed="${pins.includes(id)}" aria-label="Закрепить · ${label}">${pins.includes(id)?'★':'☆'}</button></div>`).join('')||'<p>Совпадений нет. Попробуйте другое слово.</p><button id="clearFinder">Сбросить поиск</button>'
  }
  function recommend(){
    const sdk=$('useDrone').checked,server=$('useServer').checked,online=$('useKey').checked
    const supported=!unknownDevice()&&selected.sdk!=='—'
    const model=!supported?'Поддержка SDK у этой модели не подтверждена.':`Для ${e(selected.name)} проверьте MSDK ${e(selected.sdk)} и совместимость пульта.`
    $('advice').innerHTML=`<b>${sdk&&online&&supported?'MSDK '+e(selected.sdk):server?'Hub':'Offline'}</b><p>${sdk?model+' Нужен ключ для пакета и интернет для первой регистрации. ':''}${server?'Для синхронизации нужен свой сервер HTTPS. ':''}${!sdk&&!server?'Каталог и журнал доступны без сети и ключа. ':''}Offline и Hub устанавливаются вместо друг друга при совпадении подписи. Перед заменой экспортируйте записи.</p>`
  }
  window.deskConnection=()=>{
    recommend()
    $('deskCapabilities').innerHTML=`${[['Каталог и журнал',true],['Сервер',syncEnabled],['Связь с дроном',link.connected],['Камера',link.connected&&link.camera],['Подвес',link.connected&&link.gimbal]].map(([k,a])=>`<p>${k} · ${tag(a?'доступно':'не подтверждено',!a)}</p>`).join('')}`
  }
  window.deskView=()=>{
    $('desk').innerHTML=`<h1>Инструменты</h1>
      <div class="panel"><label for="finder">Поиск по функциям</label><input id="finder" type="search" placeholder="Например, копия или батарея">
      <small>Звёздочка закрепляет до трёх действий на главной</small><div id="matches"></div></div>
      <div class="panel"><h3>Недавно открытые разделы</h3><div class="actions">${buttons(recent)}</div><div class="actions">${recentObjects()}</div></div>
      <div id="deskMessages" class="panel"></div>
      <div class="panel" id="printGuide"><h3>Какая сборка подойдёт</h3>
      ${[['useDrone','Нужна связь с дроном?'],['useServer','Нужен личный сервер?'],['useKey','Есть ключ DJI и интернет?']].map(([id,text])=>`<label><input id="${id}" type="checkbox"> ${text}</label>`).join('')}
      <div id="advice"></div>
      <h3>Термины DJI</h3>
      <p>SDK · Software Development Kit, набор средств разработки. MSDK — мобильная версия. ABI · Application Binary Interface, совместимость машинного кода с архитектурой телефона.</p>
      <p>Aircraft — аппарат. Remote Controller — пульт. Gimbal — подвес камеры. Registration failed — регистрация не удалась. No signal — нет сигнала.</p>
      <h3>Возможности сейчас</h3>
      <div id="deskCapabilities"></div>
      ${btn('info','Проверить телефон')}</div>
      <div class="panel"><h3>Отображение</h3>${preferences.map(([k,v])=>`<label><input type="checkbox" data-pref="${k}" ${prefs[k]?'checked':''}> ${v}</label>`).join('')}
      <label>Палитра графиков журнала<select id="deskPalette" data-pref="palette">
        <option value="">Обычная</option><option value="redGreen">Протанопия или дейтеранопия</option>
        <option value="blueYellow">Тританопия</option><option value="mono">Оттенки серого</option>
      </select></label><small>На графике скорости сплошная линия показывает выбранный канал, штриховая — вторую кривую. Пороги и поля ввода всегда метрические.</small>
      <button id="undo" ${previous?'':'disabled'}>Отменить изменение</button>
      <p>Выберите вкладку, которую хотите видеть первой</p><div class="actions">${pages.map(([id,n])=>`<button data-first="${id}">${n}</button>`).join('')}</div>
      <button id="printHelp">Печатная версия</button></div>
      <div class="panel"><h3>Показ экрана</h3><p>Изолированный пример без доступа к журналам, координатам и серверу.</p><button id="present">Открыть демонстрацию</button></div>`
    messages()
    $('deskPalette').value=prefs.palette||''
    $('finder').oninput=search
    $('matches').onclick=event=>{
      if(event.target.id==='clearFinder'){$('finder').value='';search();$('finder').focus()}
      const id=event.target.dataset.pin
      if(!id)return
      if(pins.length===3&&!pins.includes(id))return toast('Сначала снимите одну звёздочку')
      pins=pins.includes(id)?pins.filter(x=>x!==id):pins.concat(id)
      store('actionPins',pins);apply();search()
    }
    $('desk').onchange=event=>{
      const k=event.target.dataset.pref
      if(k){previous=prefs;prefs={...prefs,[k]:k==='palette'?event.target.value:event.target.checked};store('appearance',prefs);apply();$('undo').disabled=false}
      else recommend()
    }
    $('desk').onclick=event=>{
      if(event.target.id==='clearNotes'){
        for(let i=notices.length-1;i>=0;i--)if(notices[i].scope===logScope)notices.splice(i,1)
        messages()
      }
      if(event.target.hasAttribute('data-copy')){
        const range=document.createRange(),sel=getSelection()
        range.selectNodeContents(event.target.previousElementSibling)
        sel.removeAllRanges();sel.addRange(range)
      }
      const f=event.target.dataset.first
      if(f){store('tabOrder',[f,...pages.map(p=>p[0]).filter(id=>id!==f)]);apply();go('desk')}
    }
    $('undo').onclick=()=>{if(previous){prefs=previous;previous=null;store('appearance',prefs);apply();window.deskView()}}
    $('present').onclick=()=>{go('training');document.body.classList.add('showcase')}
    $('printHelp').onclick=()=>typeof Sky.printSheet==='function'?Sky.printSheet():window.print()
    search();window.deskConnection()
  }
})()
