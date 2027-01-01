'use strict'
;(() => {
  const finite=Number.isFinite
  const clamp=(n,max)=>Math.max(0,Math.min(n,max))
  const sum=values=>values.reduce((a,b)=>a+b,0)
  const last=list=>list[list.length-1]
  const day=86400000
  const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/day)
  const today=()=>{const d=new Date();return new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}
  const addDays=(date,n)=>new Date(Date.parse(date)+day*n).toISOString().slice(0,10)
  const clock=ms=>new Date(ms).toLocaleString('ru-RU')
  const dates=(start,end)=>start&&end&&start<=end&&Number.isFinite(days(start,end))
  const delta=(a,b)=>((b-a)%360+540)%360-180
  const compass=n=>['С','СВ','В','ЮВ','Ю','ЮЗ','З','СЗ'][Math.round(((n%360+360)%360)/45)%8]
  const catalog={
    altitude:['Высота от старта','м',1],speed:['По горизонтали','м/с',1],
    battery:['АКБ аппарата','%',0],voltage:['Напряжение','В',2],temp:['Батарея','°C',1],
    satellites:['Спутники','',0],pitch:['Наклон подвеса','°',0],heading:['Курс','°',0],
    homeDistance:['До дома по горизонтали','м',0]
  }
  // Public names in com.dji:dji-sdk-provided:4.18, DJISDKError and FlightMode.
  const errorGuide={
    EMPTY_APP_KEY:'Задайте ключ сборки в пользовательском gradle.properties',
    INVALID_APP_KEY:'Сверьте ключ с приложением в DJI Developer и пересоберите APK',
    APP_KEY_INVALID_PLATFORM:'Проверьте, что для ключа указана платформа Android',
    APP_KEY_NOT_EXIST:'Проверьте наличие приложения в аккаунте разработчика',
    APP_KEY_BLOCKED:'Уточните статус ключа в поддержке DJI',
    BUNDLE_NOT_MATCH:'Сравните идентификатор пакета с записью в DJI Developer',
    COULD_NOT_CONNECT_TO_INTERNET:'Проверьте доступ в интернет до подключения к сети аппарата',
    HTTP_TIMEOUT:'Проверьте сеть и повторите регистрацию позже',
    MAX_ACTIVATION_COUNT_REACHED:'Обратитесь в DJI по поводу лимита активаций',
    INVALID_METADATA:'Проверьте запись com.dji.sdk.API_KEY в манифесте своего варианта'
  }
  const modes={ATTI:'Стабилизация ориентации',GPS_ATTI:'Стабилизация с позиционированием по GPS',GPS_SPORT:'Спортивный режим с GPS',
    GO_HOME:'Возврат к домашней точке',AUTO_LANDING:'Автоматическая посадка',TRIPOD:'Штатив',MANUAL:'Ручной режим',HOVER:'Зависание',
    PANO:'Панорама',ACTIVE_TRACK:'Сопровождение объекта',CINEMATIC:'Кинематографический режим',TIME_LAPSE:'Интервальная съёмка'}
  const versions={'4':'4.18','5':'5.21.0'}
  function stage(data,sdk) {
    if(!data.available||!versions[data.family]||!sdk.includes(data.family))return 0
    if(data.connected)return 3
    return /Ожидание устройства|Подключите пульт и включите|подключения|контроллер|начать подключение/i.test(data.status)?2:1
  }
  const stages=['Сборка и ключ','Запуск и регистрация','Ожидание подключения','Ответ устройства']
  function report(data,sdk){
    const known=Object.keys(errorGuide).find(key=>String(data.status).includes(key))
    return ['SkyShelf', 'MSDK '+(versions[data.family]||'—'), stages[stage(data,sdk)],known||'Код не определён'].join(' · ')
  }
  function gpsStatus(d){
    if(finite(d.lat)!==finite(d.lon))return 'Только одна координата'
    if(d.gpsPending)return 'Получены данные до подтверждения GPS'
    if(!finite(d.lat))return 'Позиция недоступна'
    if(d.gpsFix===false)return 'Ожидаем подтверждения GPS'
    if(Math.abs(d.lat)>90||Math.abs(d.lon)>180||(!d.lat&&!d.lon))return 'Недопустимая пара'
    return d.lat.toFixed(5)+', '+d.lon.toFixed(5)
  }
  function fieldState(k,stream,data,now){
    if(!data.connected)return 'Нет связи'
    if((k==='pitch'&&data.gimbal===false)||data.unsupported?.includes(k))return 'Нет датчика'
    if(!stream)return 'Ожидание'
    if(!finite(stream.value))return 'Нет ответа'
    return now-stream.at>3000?'Устарело':''
  }
  class Monitor{
    constructor(){ this.streams={};this.total=0;this.off=null;this.data={};this.warnings=new Map() }
    add(data,now){
      if(this.data.connected&&!data.connected){
        this.off=now
        this.snapshot=Object.entries(this.streams).filter(([,s])=>finite(s.value)).map(([k,s])=>[k,s.value,now-s.at])
        this.streams={};this.angle=null
      }
      if(data.connected && this.off!==null){
        this.total+=now-this.off
        this.off=null
      }
      if(data.connected&&this.data.connected&&data.model!==this.data.model){this.streams={};this.angle=null}
      this.data=data
      const warning=String(data.status||'').match(/(?:Ошибка DJI · |Ошибка регистрации DJI 4 • |Регистрация не удалась · (?:Ошибка DJI · )?)(.*)/)
      const code=warning?warning[1].slice(0,80):null
      if(code && code!==this.active){
        this.warnings.set(code,(this.warnings.get(code)||0)+1)
        if(this.warnings.size>24)this.warnings.delete(this.warnings.keys().next().value)
      }
      this.active=code
      if(!data.connected)return
      for(const k of Object.keys(catalog)){
        const value=data[k],stamp=data.stamps?.[k]
        if(stamp==null&&!finite(value))continue
        const s=this.streams[k]||(this.streams[k]={samples:[],lo:Infinity,hi:-Infinity})
        if(stamp!=null&&stamp<=s.stamp)continue
        const at=now-(finite(data.elapsed)&&finite(stamp)?Math.max(0,data.elapsed-stamp):0)
        if(at<s.at)continue
        if(finite(value)){
          if(k==='heading')this.angle=finite(this.angle)?this.angle+delta(this.angle,value):value
          s.lo=Math.min(s.lo,value)
          s.hi=Math.max(s.hi,value)
        }
        Object.assign(s,{value,stamp,at})
        s.samples.push({at,value})
        while(s.samples.length>600||s.samples[0].at<now-60000)s.samples.shift()
      }
    }
    outage(now){return this.off===null?0:now-this.off}
  }
  function cells(values){
    if(!Array.isArray(values)||!values.length||!values.every(x=>finite(x)&&x>0))return null
    const v=values.map(n=>Math.round(n*1000)),sorted=v.slice().sort((a,b)=>a-b)
    const n=v.length,mid=(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2
    return {v,mid,min:sorted[0],max:last(sorted),spread:last(sorted)-sorted[0],dev:Math.max(...v.map(x=>Math.abs(x-mid)))}
  }
  const labels={photo:'Снимок',record:'Начало записи',stop:'Конец записи',center:'Центрирование',down:'Наклон'}
  function commandState(d){
    if(!d.connected||!Object.prototype.hasOwnProperty.call(labels,d.lastCommand))return ['Запросов нет','—','—']
    const camera=['photo','record','stop'].includes(d.lastCommand)
    return [labels[d.lastCommand]+' · передано драйверу',d.commandResponse||'Ожидаем ответ',camera?'Нет подтверждения записи файла. Проверьте накопитель вручную':'Не относится к подвесу']
  }
  const baseSteps=[
    ['Камера на столе',[
      ['Снимите пропеллеры до подачи питания','Пропеллеры'],
      ['Снимите транспортный фиксатор подвеса','Подвес и камера'],
      ['Уберите крышку объектива и накладки','Подготовка камеры'],
      ['Освободите пространство для движения камеры','Диапазон подвеса'],
      ['Исключите натяжение и пережатие кабелей','Подключение'],
      ['Проверьте доступ воздуха к вентиляции','Безопасность'],
      ['Убедитесь в фиксации защёлок батареи','Установка аккумулятора']]],
    ['Дома',[
      ['Сверьте маркировку снятых пропеллеров и посадочных мест по схеме DJI','Пропеллеры'],
      ['Осмотрите кромки каждой лопасти','Обслуживание пропеллеров'],
      ['Проверьте крепления лопастей и ступицы','Установка пропеллеров'],
      ['Проверьте свободное место на телефоне','Хранение медиа'],
      ['Сверьте комплект для съёмки','Комплектация']]],
    ['На месте',[
      ['После холода дождитесь выравнивания температуры и исчезновения конденсата до включения','Условия эксплуатации'],
      ['Осмотрите окна оптических датчиков по схеме аппарата','Обзор модели'],
      ['Сверьте погоду с требованиями модели','Условия эксплуатации',true],
      ['Сверьте временные ограничения в официальном источнике','Правила и ограничения',true],
      ['Подтвердите согласие людей на съёмку или поясните отсутствие людей','Конфиденциальность']]],
    ['Завершение',[
      ['Завершите запись и вручную проверьте сохранение ролика перед выключением','Видеозапись'],
      ['Сверьте комплект при возврате','Комплектация']]]
  ]
  function steps(index,inspection){
    return baseSteps[index][1].map(([name,section,brief],i)=>({key:index+'-'+i,name,section,brief,required:true}))
      .concat(inspection.extra.filter(x=>x.index===index))
  }
  function outcome(item,inspection,now){
    const a=inspection.answers[item.key]
    if(!a)return 'Пропущено'
    if(a.result==='Проблема')return a.result
    if(a.name!==item.name)return 'Изменено'
    if(now<a.at||now-a.at>60000*(item.brief?Math.min(inspection.ttl,inspection.brief):inspection.ttl))return 'Повторить'
    if(a.result==='Не относится'&&!a.note)return 'Нужно пояснение'
    return a.result
  }
  function inspectionFor(now){
    return {start:now,ttl:480,brief:30,answers:{},extra:[],packed:[],sources:[]}
  }
  function occupied(item,a,b){
    return item.loans.some(l=>a<=(l.returned||l.end)&&b>=l.start)
  }
  function serviceDays(list,a,b){
    const ranges=list.map(t=>[t.start>a?t.start:a,(t.end||today())<b?t.end||today():b])
      .filter(([x,y])=>dates(x,y)).sort(([x],[y])=>x.localeCompare(y))
    let through,count=0
    for(const [x,y] of ranges){
      if(through&&y<=through)continue
      count+=through&&x<=through?days(through,y):1+days(x,y)
      through=y
    }
    return count
  }
  // QR Model 2, version 4-L, byte mode, one Reed–Solomon block, fixed mask 0.
  // The only payload is the local inventory number with a SKY- prefix.
  function qrMatrix(id){
    const input=new TextEncoder().encode('SKY-'+id)
    if(input.length>78)fail('Метка слишком длинная')
    const bits=[]
    const push=(n,count)=>{for(let i=count-1;i>=0;i--)bits.push(n>>i&1)}
    push(4,4);push(input.length,8)
    input.forEach(x=>push(x,8))
    push(0,4)
    const data=[]
    for(let i=0;i<bits.length;i+=8)data.push(bits.slice(i,i+8).reduce((v,b)=>2*v+b,0))
    for(let i=0;data.length<80;i++)data.push(i%2?0x11:0xec)
    const multiply=(x,y)=>{
      let v=0
      while(y){
        if(y&1)v^=x
        x=(x<<1)^(x&0x80?0x11d:0)
        y>>=1
      }
      return v
    }
    let poly=[1],root=1
    for(let i=0;i<20;i++){
      poly=Array.from({length:poly.length+1},(_,j)=>(poly[j]||0)^multiply(poly[j-1]||0,root))
      root=multiply(root,2)
    }
    const ec=Array(20).fill(0)
    for(const x of data){
      const factor=x^ec.shift()
      ec.push(0)
      for(let j=0;j<ec.length;j++)ec[j]^=multiply(poly[j+1],factor)
    }
    bits.length=0
    data.concat(ec).forEach(x=>push(x,8))
    const matrix=Array.from({length:33},()=>Array(33).fill(null))
    for(let i=0;i<33;i++)matrix[6][i]=matrix[i][6]=1-i%2
    for(const [x,y] of [[3,3],[29,3],[3,29],[26,26]]){
      const align=x===26,radius=align?2:4
      for(let yy=Math.max(0,y-radius);yy<=Math.min(32,y+radius);yy++){
        for(let xx=Math.max(0,x-radius);xx<=Math.min(32,x+radius);xx++){
          const d=Math.max(Math.abs(x-xx),Math.abs(y-yy))
          matrix[yy][xx]=+(align?d!==1:d!==2&&d!==4)
        }
      }
    }
    const format=i=>0x77c4>>i&1
    for(let i=0;i<15;i++){
      if(i<8)matrix[i<6?i:i+1][8]=format(i)
      else matrix[8][i===8?7:14-i]=format(i)
      if(i<8)matrix[8][32-i]=format(i)
      else matrix[18+i][8]=format(i)
    }
    matrix[25][8]=1
    let offset=0,up=true
    for(let x=32;x>0;x-=2){
      if(x===6)x--
      for(let row=0;row<33;row++){
        const y=up?32-row:row
        for(let col=x;col>=x-1;col--){
          if(matrix[y][col]===null)matrix[y][col]=(bits[offset++]||0)^+((y+col)%2===0)
        }
      }
      up=!up
    }
    return matrix
  }
  function qrLabel(id){
    const squares=qrMatrix(id).map((line,y)=>line.map((v,x)=>v?'M'+x+' '+y+'h1v1h-1z':'').join('')).join('')
    return '<div class="eq-qr"><svg role="img" aria-label="QR" viewBox="-4 -4 41 41" shape-rendering="crispEdges"><path d="'+squares+'"/></svg><b>'+e(id)+'</b></div>'
  }
  function asset(number,model){
    return {number,model,added:today(),loans:[],tickets:[],hours:[],swaps:[],parts:[],archive:false,withdrawals:[]}
  }
  function availability(unit){
    if(unit.archive)return 'Архив'
    if(unit.tickets.some(t=>!t.end))return 'В сервисе'
    if(unit.loans.some(l=>!l.returned&&!l.booking))return 'Выдано'
    if(unit.loans.some(l=>l.returned===today()))return 'Сегодня возвращено'
    return occupied(unit,today(),today())?'Бронь':'Доступно'
  }
  const initial=()=>({units:[],batteries:[],inspections:{},archives:[],pins:['battery','satellites'],stock:[]})
  if(typeof module==='object'){
    module.exports={cells,Monitor,commandState,stage,report,gpsStatus,fieldState,delta,compass,steps,outcome,inspectionFor,
      official,qrMatrix,days,addDays,occupied,serviceDays,asset,availability,initial,energy,compare,maintenance,importList,tripDays,inspectTotals}
    return
  }

  const root=$('equipment')
  let key=logScope+'equipment.v1'
  let db=read(key,initial()),tab=0,phase=0,focusStep=-1,training=-1,cables=[],median=false,large=false
  let unitIndex=0,packIndex=0,live=new Monitor(),practice=null,cellHistory=[],editing=false
  const names=['Подключение','Приборы','Питание','Камера','Осмотр','Парк']
  const unit=()=>db.units[unitIndex],pack=()=>db.batteries[packIndex]
  const numOrNull=v=>v===''||!finite(+v)?null:+v
  const val=(field)=>field==null?'':String(field)
  const badge=(v,warn)=>tag(String(v),!!warn)
  const hint=t=>'<small>'+e(t)+'</small>'
  const section=(title,body)=>'<div class="panel">'+(title?'<h3>'+e(title)+'</h3>':'')+body+'</div>'
  const fold=(title,body,open=false)=>'<details '+(open?'open':'')+'><summary>'+e(title)+'</summary>'+body+'</details>'
  const button=(id,label,arg='',style='')=>`<button type="button" class="${style}" data-eq="${id}" data-arg="${e(arg)}">${e(label)}</button>`
  const field=(name,title,type='text',value='',attrs='')=>`<label>${e(title)}<input name="${name}" type="${type}" value="${e(val(value))}" ${attrs.includes('maxlength')?'':'maxlength="150"'} ${attrs}></label>`
  const number=(name,title,value='',attrs='')=>field(name,title,'number',value,'min="0" step="any" '+attrs)
  const tick=(name,title,on=false)=>`<label class="eq-tick"><input type="checkbox" name="${name}" ${on?'checked':''}>${e(title)}</label>`
  const options=(name,title,list,current,attr='')=>`<label>${e(title)}<select name="${name}" ${attr}>${list.map((s,i)=>`<option value="${i}" ${+current===i?'selected':''}>${e(s)}</option>`).join('')}</select></label>`
  const form=(name,html,label,arg='')=>`<form data-task="${name}" data-arg="${e(arg)}">${html}<button class="action" type="submit">${e(label)}</button></form>`
  const row=(left,right)=>`<div class="row"><b>${e(left)}</b>${right}</div>`
  const group=(...items)=>'<div class="eq-grid">'+items.join('')+'</div>'
  const note=t=>'<div class="eq-note">'+e(t)+'</div>'
  const linkButton=(url,label)=>btn('url',label,url,'text')
  function fail(text){throw Error(text)}
  function official(address){
    try{
      const uri=new URL(address)
      return uri.protocol==='https:'&&!uri.username&&!uri.password&&!uri.port&&
        ['www.dji.com','developer.dji.com','dl.djicdn.com','terra-1-g.djicdn.com','docs.djicdn.com','mydjiflight.dji.com','www-dl.djicdn.com'].includes(uri.hostname)
    }catch(_){return false}
  }
  const books={
    phantom3advanced:{
      pdf:'https://dl.djicdn.com/downloads/phantom_3/fr/Phantom_3_Advanced_User_Manual_v1.2_fr_160406.pdf',
      ports:['USB №16 · телефон','Micro-USB №15 · сервис'],usb:9,
      optics:'Датчики Vision Positioning снизу, №10 на схеме DJI',sensors:8,
      pages:{'0-0':16,'0-1':7,'0-2':7,'0-3':33,'0-4':7,'0-6':17,'1-0':7,'1-1':16,'1-2':16,'2-1':8,'2-2':41,'2-3':41,'3-0':32}
    },
    mini2:{
      pdf:'https://dl.djicdn.com/downloads/DJI_Mini_2/202408/DJI_Mini_2_User_Manual_FR.pdf',
      ports:['Кабель держателя · телефон','USB-C №11 · зарядка и ПК'],usb:9,
      optics:'Нижние окна оптики №4 и ИК-датчиков №5 на схеме DJI',sensors:9,
      pages:{'0-0':21,'0-1':7,'0-2':7,'0-3':26,'0-4':8,'0-6':22,'1-0':21,'1-1':21,'1-2':21,'2-1':9,'3-0':26}
    }
  }
  function ports(model){
    const book=books[Core.simple(model)]
    if(!book)return hint('Схема порта зависит от модели пульта. Откройте инструкцию и найдите подключение мобильного устройства.')
    return group(...book.ports.map((label,i)=>'<div class="eq-port">'+badge(i?'Другой порт':'Телефон ↓',i===1)+hint(label)+'</div>'))+
      linkButton(book.pdf+'#page='+book.usb,'Схема DJI · PDF на французском')
  }
  function manual(model){
    const product=products.find(m=>Core.simple(m.n)===Core.simple(model))
    const found=product?.p?.find(([title])=>/user manual|руководство пользователя/i.test(title))
    return found?.[1]||product?.u||'https://www.dji.com/downloads'
  }
  const connectionSdk=data=>data.connected&&versions[data.family]?data.family:selected.sdk
  function diagnostics(data){
    const n=stage(data,connectionSdk(data)),sdk=versions[data.family],error=String(data.status||'')
    return badge(sdk?'DJI SDK '+sdk:'Автономно')+'<ol class="eq-path">'+stages.map((s,i)=>
      '<li class="'+(i<n||n===3?'past':i===n?'here':'')+'">'+s+'</li>').join('')+'</ol>'+
      note(error)+(error.match(/certificate|ssl|сертификат/i)?note('Проверьте дату, время и часовой пояс Android. Включите автоматическую установку времени.'):'')+
      hint('Для поддержки · '+report(data,connectionSdk(data)))+
      (data===link?button('report','Сохранить обезличенную сводку','','text'):'')
  }
  function connectButton(){
    return !link.connected&&link.available&&selected.sdk.includes(link.family)?btn('connect','Подключить пульт','','action'):''
  }
  function connection(){
    if(unknownDevice())return section(link.model||'Модель не определена',
      '<div id="eqConnection">'+diagnostics(link)+'</div>'+
      hint('SDK пока не сообщил точную модель. Сверьте название устройства в приложении DJI.'))
    const wifi=/Wi-Fi/.test(selected.note)
    const usb=!wifi||/USB/.test(selected.note)
    return section(selected.name,'<div id="eqConnection">'+diagnostics(link)+'</div>'+hint(selected.note)+
      '<div id="eqConnect">'+connectButton()+'</div>'+
      linkButton(selected.url,'Совместимость по данным DJI'))+
      section('Установка и регистрация',selected.sdk==='—'?note('Поддержка SDK не подтверждена. Сверьтесь с DJI.') :
        selected.sdk.split('+').map(s=>{
          const pkg='app.skyshelf.v'+s
          const installed=Sky.hasCompanion?.(s)
          return row('SDK '+versions[s],badge(link.family===s?'Эта сборка':installed?'Установлено':installed===false?'Нет сборки':'Не проверено',installed===false))+
            '<code>'+pkg+'</code>'+button('copy','Копировать',s,'text')+
            (installed&&s!==link.family?btn('switch','Перейти в SDK '+s,s,'action'):'')+
            hint('Ключ DJI_KEY_'+s+' попадает в манифест при сборке. Задайте его в ~/.gradle/gradle.properties вне проекта. Соберите APK командой')+
            '<code>./gradlew :app:assembleMsdk'+s+'Debug</code>'
        }).join('')+
        '<p>Регистрация приложения проверяет ключ пакета через интернет. Если требуется активация самого аппарата, используйте официальное приложение DJI.</p>'+
        linkButton('https://developer.dji.com/user/apps/','DJI Developer')+
        fold('Доступ приложения','<p>Сеть нужна для первой регистрации. Права геопозиции Android нужны SDK при работе с подключениями. На Android до 9 включительно SDK запрашивает запись служебных файлов. USB даёт доступ к подключённому пульту.</p>')+
        fold('Ошибки регистрации SDK 4',Object.entries(errorGuide).map(([code,text])=>'<code>'+code+'</code>'+hint(text)).join(''))) +
      section('Порядок подключения',note('Завершите первую регистрацию через интернет до перехода в локальную сеть.')+
        (wifi?fold('По Wi-Fi','<p>'+e(selected.note)+' Выберите нужную сеть в Android, подтвердите работу без интернета и вернитесь в SkyShelf.</p>',true):'')+
        (usb&&selected.sdk!=='—'?fold('По USB','<p>Сверьте порт обмена данными по руководству. Подключите кабель данных и выберите SkyShelf при запросе Android. Если запроса нет, смените кабель, сохранив тот же порт.</p>'+
          ports(selected.name)+linkButton(manual(selected.name),'Документы модели')+
          hint('Если открывается другой клиент, в настройках Android перейдите к этому приложению, сбросьте действие по умолчанию и заново подключите USB.')+
          cables.map((ok,i)=>badge('Кабель '+(i+1)+' · '+(ok?'обнаружен':'нет ответа'),!ok)).join('')+
          group(button('cable','Android видит пульт','1'),button('cable','Нет ответа','0')),true):''))+
      section('Учебное подключение',hint('Вымышленные ситуации, без обращения к DJI')+
        group(...['Нет ключа','Проблема сети','Ждём пульт','Есть ответ'].map((s,i)=>button('train',s,i,training===i?'action':'')))+
        (training<0?'':diagnostics({available:training>0,connected:training===3,family:selected.sdk[0],status:[
          'Добавьте ключ в сборку','COULD_NOT_CONNECT_TO_INTERNET · проверьте сеть','Ожидание устройства','SDK получил ответ'][training]})))
  }
  function chart(data,title,unit='',color='#00745c'){
    const values=data.filter(finite)
    if(!values.length)return hint(title+' · нет данных')
    const low=Math.min(...values),high=Math.max(...values)
    let previous=false
    const dots=[],path=[]
    data.forEach((v,i)=>{
      if(finite(v)){
        const x=5+i*290/Math.max(1,data.length-1),y=high===low?32:56-48*(v-low)/(high-low)
        path.push((previous?'L':'M')+x.toFixed(2)+' '+y.toFixed(2))
        if(data.length<65)dots.push(`<circle cx="${x}" cy="${y}" r="2.6"/>`)
      }
      previous=finite(v)
    })
    return '<small>'+e(title)+' · '+e(low.toFixed(2))+' … '+e(high.toFixed(2))+' '+e(unit)+'</small>'+
      `<svg class="eq-chart" role="img" aria-label="${e(title)}" viewBox="0 0 300 64"><path d="${path.join(' ')}" stroke="${color}" stroke-width="2" fill="none"/><g fill="${color}">${dots.join('')}</g></svg>`
  }
  const conversion=k=>window.deskUnit?.(catalog[k][1])
  const scale=(key,value)=>value*(conversion(key)?.factor||(key==='speed'&&db.kmh?3.6:1))
  const units=k=>conversion(k)?.label||(k==='speed'&&db.kmh?'км/ч':catalog[k][1])
  const measure=(key,value)=>finite(value)?num(scale(key,value),catalog[key][2],' '+units(key)):'—'
  function demoMonitor(now){
    const m=new Monitor()
    for(let i=0;i<=60;i++){
      if(i>40&&i<48)continue
      const d={connected:i!==40,altitude:i/20-7,speed:10,heading:i===60?1:359,battery:80-i/4,
        temp:20+i*.03,voltage:14+i/100,satellites:12,pitch:0,mode:'GPS_ATTI',gimbal:true}
      if(i>56)delete d.temp
      if(i===40)delete d.battery
      m.add(d,now-(60-i)*1000)
    }
    return m
  }
  let cursor=0
  function scope(){
    const now=practice?.now??performance.now(),m=practice?.m||live,d=m.data
    const metric=k=>{
      const s=m.streams[k],state=fieldState(k,s,d,now)
      const v=s?.value
      const text=state&&state!=='Устарело'?state:measure(k,v)
      return '<div class="'+(state?'low':'')+'">'+catalog[k][0]+(k==='homeDistance'||k==='speed'?' ∑':' ●')+'<b>'+e(text)+
        (!state&&k==='heading'?' '+compass(v):'')+'</b>'+
        (s?hint((state==='Устарело'?'Устарело · ':'')+num((now-s.at)/1000,1,' с назад')):'')+'</div>'
    }
    const state=d.connected?'На связи':m.off===null?'Ожидание':'Обрыв · '+num(m.outage(now)/1000,1,' с')
    return row(state,badge('Простой · '+num((m.total+m.outage(now))/1000,1,' с'),m.off!==null))+
      '<div class="stats'+(large?' eq-large':'')+'">'+(large?db.pins.concat(Object.keys(catalog).filter(k=>!db.pins.includes(k))).slice(0,4):Object.keys(catalog)).map(metric).join('')+'</div>'+
      hint('● Поле SDK   ∑ Расчёт по данным SDK. Высота относительно старта, просвет до земли неизвестен.')+
      (d.connected?'<p>'+e(gpsStatus(d))+'</p>'+(!finite(d.homeDistance)?hint(!finite(d.lat)||!finite(d.lon)?'Расстояние недоступно без позиции':d.homeKnown===false?'Домашняя точка не подтверждена':'Нет данных о расстоянии'):''):'')+
      (d.mode?button('mode','Режим · '+d.mode,d.mode,'text'):'')
  }
  function graphs(){
    const now=practice?.now??performance.now(),m=practice?.m||live
    const entries=Object.entries(m.streams)
    if(!entries.length)return hint('Графики появятся после получения данных')
    const interval=k=>m.streams[k].samples.filter(s=>s.at>=now-60000)
    const history=entries.map(([k,s])=>row(catalog[k][0],badge(interval(k).filter(p=>now-p.at<1000).length+' Гц'))+
      hint('Мин. '+measure(k,s.lo)+' · макс. '+measure(k,s.hi))).join('')
    const source=entries[0][0],samples=interval(source)
    const gaps=samples.slice(1).map((s,i)=>Math.round(s.at-samples[i].at))
    const series=(k,color)=>{
      const points=Array(61).fill(null)
      if(m.streams[k])for(const x of interval(k))points[60-Math.floor((now-x.at)/1000)]=finite(x.value)?scale(k,x.value):null
      return chart(points,catalog[k][0],units(k),color)+hint(num(points[60-cursor],catalog[k][2],' '+units(k)))
    }
    return series('altitude','#00745c')+series('speed','#a24e13')+hint('Показание '+cursor+' с назад · последняя точка каждой секунды')+
      chart(gaps,'Интервалы за минуту · '+catalog[source][0],'мс')+
      hint('Частота доставки в панель после объединения SDK. Предел обновления панели 2 Гц.')+history
  }
  function prior(){
    const m=practice?.m||live
    return (m.snapshot?fold('Перед обрывом',m.snapshot.map(([k,v,age])=>row(catalog[k][0],badge(measure(k,v)+' · '+num(age/1000,1,' с')))).join('')):'')+
      [...m.warnings].map(([code,n])=>row(code,badge((code===m.active?'Сейчас':'Снято')+' × '+n,code===m.active))).join('')
  }
  function instruments(){
    return section('Телеметрия',group(conversion('speed')?'':button('speed',db.kmh?'Вернуть м/с':'Показать км/ч'),button('large',large?'Все приборы':'Крупные цифры'))+
      (practice?note('Учебная запись · вымышленные данные, пауза 8 с'):'')+
      '<div id="eqScope">'+scope()+'</div><div class="eq-bearing" id="eqBearing" aria-hidden="true">↑</div><div id="eqPrior">'+prior()+'</div>')+
      section('Последняя минута','<label>Секунд назад<input type="range" id="eqTime" min="0" max="60" value="'+cursor+'"></label><div id="eqGraphs">'+graphs()+'</div>'+
        button('demo',practice?'Вернуться к своим данным':'Демо с обрывом','','action'))+
      section('Режимы DJI',Object.keys(modes).map(k=>button('mode',k,k,'text')).join(''))
  }
  function powerReading(d){
    const phone=Sky.phoneBattery?.()
    return cards([['Аппарат',num(d.connected?d.battery:null,0,'%')],['Пульт',num(d.connected?d.remoteBattery:null,0,'%')],
      ['Телефон',num(phone>=0&&phone<=100?phone:null,0,'%')]])+hint('Прочерк означает отсутствие показаний. Пульт пока отсутствует в текущем потоке SDK.')
  }
  function cellPanel(values,history){
    const info=cells(values)
    const complete=last(history.filter(x=>x.cells))
    return (!info?hint('Ждём полный набор ячеек'):row('Разброс',badge(info.spread+' мВ'))+
      group(...info.v.map((v,i)=>{
        const delta=v-info.mid,name=v===info.min&&v===info.max?'Равны':v===info.min?'Мин.':v===info.max?'Макс.':''
        return '<div class="eq-cell">'+row('№ '+(i+1),badge(name,median&&Math.abs(delta)===info.dev&&delta!==0))+
          (median?(delta>0?'+':'')+delta+' мВ':num(v/1000,3,' В'))+'</div>'
      })))+(complete?hint('Полный набор · '+clock(complete.at)):'')+
      chart(history.map(h=>cells(h.cells)?.spread),'Разброс по замерам','мВ')
  }
  function cameraState(d){
    return commandState(d).map((value,i)=>row(['Запрос','Ответ SDK','Файл'][i],'<span>'+e(value)+'</span>')).join('')
  }
  function camera(){
    return section('Последняя команда','<div id="eqCamera">'+cameraState(link)+'</div>')+
      section('Предпросмотр',hint('Разметка видна только в окне на телефоне. Масштаб двумя пальцами увеличивает предпросмотр до 3× и скрывает направляющие. Двойное касание возвращает общий план.')+
        '<div class="eq-frame" role="img" aria-label="Пример границ кадра"><img src="drone.svg" alt="">'+
          (db.grid?'<div class="eq-thirds"></div>':'')+(db.portrait?'<div class="eq-crop"></div>':'')+'</div>'+
        form('guides',tick('grid','Сетка третей',db.grid)+tick('portrait','Рамка 9 × 16',db.portrait)+
          '<h3>До трёх показаний над видео</h3>'+group(...Object.entries(catalog).filter(([k])=>k!=='homeDistance').map(([k,[s]])=>tick(k,s,db.pins.includes(k)))),'Применить разметку')+
        '<div id="eqVideo">'+(link.connected?btn('video','Открыть камеру','','action'):'')+'</div>'+
        button('bench','Памятка для проверки на столе','','text'))
  }
  function applyGuides(){Sky.guides?.(!!db.grid,!!db.portrait,db.pins.join(','))}
  function energy(samples){
    let wh=0,seconds=0,gaps=0
    const power=m=>finite(m.voltage)&&finite(m.amps)?m.voltage*m.amps:null
    for(let i=1;i<samples.length;i++){
      const a=samples[i-1],b=samples[i],dt=(b.at-a.at)/1000
      if(dt<=0||dt>5||power(a)===null||power(b)===null){gaps++;continue}
      wh+=(power(a)+power(b))*dt/7200;seconds+=dt
    }
    return {wh,seconds,gaps}
  }
  function compare(a,b){
    if(!a||!b||![a.voltage,b.voltage,a.temp,b.temp,a.level,b.level].every(finite))return null
    const temp=b.temp-a.temp,level=b.level-a.level
    return {temp,level,voltage:b.voltage-a.voltage,similar:Math.abs(temp)<=2&&Math.abs(level)<=5}
  }
  function batteryHistory(b){
    const samples=b.samples,latest=last(samples),prior=samples[samples.length-2]
    const comparison=compare(prior,latest)
    const counts={}
    for(const x of samples){
      const c=cells(x.cells)
      if(c&&c.min!==c.max) c.v.forEach((n,i)=>{if(n===c.min)(counts[i+1]||(counts[i+1]=new Set())).add(x.session||x.at)})
    }
    const consumption=energy(samples)
    const intervals=samples.slice(1).map((s,i)=>{
      const prev=samples[i],r=energy([prev,s])
      return hint(clock(prev.at)+' → '+clock(s.at)+' · '+(r.gaps?'разрыв данных':num(r.wh,5,' Вт·ч')))
    })
    const measured=samples.filter(x=>finite(x.temp))
    const ranges=measured.map(x=>clock(x.at)+' · '+num(x.temp,1,' °C'))
    return cellPanel(latest?.cells,samples)+
      (ranges.length>1?fold('Температура за интервал',form('slope',options('from','От',ranges,0)+options('to','До',ranges,ranges.length-1),'Рассчитать изменение')):'')+
      (b.rate?hint(b.rate):'')+
      Object.entries(counts).map(([i,n])=>badge('№ '+i+' · минимум в сеансах · '+n.size)).join('')+
      (comparison?note((comparison.similar?'Близкие условия · Δ '+num(comparison.voltage,3,' В'):'Условия отличаются')+
        ' · Δ '+num(comparison.temp,1,' °C')+' · '+comparison.level+' п. п.')+hint('Для сравнения допускается разница до 2 °C и 5 п. п. заряда'):'')+
      (consumption.seconds?chart(samples.map((s,i)=>!i||s.at-samples[i-1].at<=5000?finite(s.amps)&&finite(s.voltage)?s.amps*s.voltage:null:null),'Мощность по точкам · пропуск при паузе более 5 с','Вт'):'')+
      (consumption.seconds?hint('Расход за '+consumption.seconds+' с · '+num(consumption.wh,4,' Вт·ч')+' · разрывов '+consumption.gaps):'')+
      (intervals.length?fold('Интервалы расхода',intervals.join('')):'')+
      fold('Для сервиса · '+b.name,button('batteryReport','Сохранить JSON','','text')+'<p>'+e(b.symptom||'Нет заметок')+'</p>'+hint('Энергия по маркировке · '+num(b.wh,1,' Вт·ч'))+
        samples.map((s,i)=>{
          const c=cells(s.cells)
          return '<div class="entry">'+e(clock(s.at))+' · '+e(s.source)+
            hint('Батарея '+num(s.temp,1,' °C')+' · воздух '+num(s.air,1,' °C')+' · заряд '+num(s.level,0,'%')+
              ' · '+num(s.voltage,3,' В')+' · '+num(s.amps,2,' А')+' · '+num(finite(s.voltage)&&finite(s.amps)?s.amps*s.voltage:null,1,' Вт'))+
            (c?hint('Ячейки · '+s.cells.join(' / ')+' В · разница с суммой '+num(finite(s.voltage)?s.voltage*1000-sum(c.v):null,0,' мВ')):'')+
            hint('Разряды · '+num(s.cycles))+(finite(s.cycles)&&finite(samples[i-1]?.cycles)&&s.cycles<samples[i-1].cycles?note('Счётчик уменьшился. Проверьте выбор батареи.'):'')+
            hint(s.note)+'</div>'
        }).join(''))
  }
  const damage=['Вздутие','Трещины','Следы протечки','Повреждённые контакты']
  const caseNames=()=>db.units.map(x=>x.number+' · '+x.model)
  const choice=(name,title,list,index)=>options(name,title,list,index,'data-choice="'+name+'"')
  let brokenCell=false
  function batteries(){
    const b=pack()
    const tracks=historyRows.filter(t=>t.rows.length).map(t=>t.name+' · '+clock(t.rows[0][0]))
    const actual=section('Источники питания','<div id="eqPower">'+powerReading(link)+'</div>')+
      section('Данные ячеек',group(button('median',median?'Напряжение':'От медианы'),button('gap',brokenCell?'Закрыть демо':'Демо пропуска'))+
        (brokenCell?note('Вымышленные данные · пропуск в третьем замере')+cellPanel([4.1,4.11],
          [[4,4.1],[4.05,4.11],null,[4.09,4.07],[4.1,4.11]].map((values,i)=>({cells:values,at:Date.now()-(4-i)*1000}))):
          '<div id="eqCells">'+cellPanel(link.connected?link.cells:null,cellHistory)+'</div>'))
    return actual+section('Паспорта батарей',(b?choice('battery','Выбрана',db.batteries.map(x=>x.name),packIndex):'')+
      fold('Добавить батарею',form('battery',field('name','Метка на корпусе','text','','required')+number('wh','Вт·ч по маркировке')+
        options('kit','Комплект',['Без комплекта',...caseNames()],unit()?unitIndex+1:0),'Создать паспорт'),!b))+
      (!b?'':section(b.name,badge(b.fault?'Только обслуживание':'В учёте',b.fault)+
        hint(b.inspected?'Осмотр · '+b.inspected+' · прошло дней '+days(b.inspected,today()):'Осмотра пока нет')+
        (b.due?badge('Проверить хранение · '+b.due,b.due<=today()):'')+
        fold('Состояние корпуса',form('damage',damage.map((d,i)=>tick('d'+i,d,b.damage?.includes(d))).join('')+
          field('symptom','Наблюдения','text',b.symptom)+field('due','Следующая проверка хранения по инструкции','date',b.due)+
          field('model','Модель для поиска инструкции','text',b.model||selected.name)+number('wh','Вт·ч по маркировке',b.wh)+
          options('kit','Комплект',['Без комплекта',...caseNames()],db.units.findIndex(x=>x.number===b.kit)+1),
          'Зафиксировать осмотр'))+
        (b.fault?note('Не используйте и не заряжайте повреждённую батарею. Следуйте указаниям производителя и обратитесь в поддержку.')+
          linkButton('https://www.dji.com/support','Поддержка DJI'):'')+
        linkButton(manual(b.model||selected.name),'Инструкция по хранению')+
        (Core.simple(b.model)==='phantom3advanced'?hint('Для штатной 4S 4480 мА·ч, 15,2 В указан рабочий диапазон −10 … +40 °C. Сверьте тип батареи. Диапазон аппарата может быть уже.')+
          linkButton(books.phantom3advanced.pdf+'#page=55','DJI · параметры батареи · FR · стр. 55'):'')+
        (b.limits?row('Рабочий диапазон по записи владельца',linkButton(b.limits.url,b.limits.min+' … '+b.limits.max+' °C')):'')+
        fold('Температуры из инструкции',form('limits',group(field('min','От, °C','number',b.limits?.min,'step="any" required'),
          field('max','До, °C','number',b.limits?.max,'step="any" required'))+
          field('url','Ссылка на руководство батареи DJI','url',b.limits?.url,'required maxlength="1024"'),'Записать пределы'))+
        (!b.fault?fold('Внести замер',form('sample',group(number('voltage','Вольты'),number('amps','Ток разряда, А'),
          field('temp','Батарея, °C','number','','step="any"'),field('air','Воздух, °C','number','','step="any"'),
          number('level','Заряд, %','','max="100"'),field('cycles','Разряды','number','','min="0"'))+
          field('cells','Ячейки в В через пробел, точка или запятая')+field('note','Примечание')+
          hint('Введите одновременные значения. Число разрядов SDK не позволяет определить количество полных циклов.'),'Сохранить замер')+
          button('capture','Записать свежие данные SDK','','text')):'')+
        batteryHistory(b)+
        fold('Записи журнала',b.tracks.map((s,i)=>{
          const id=historyRows.findIndex(x=>x.uid===s.uid&&x.rows[0][0]===s.time)
          return id<0?hint(s.caption+' · запись не в активном журнале'):button('track',s.caption,i,'text')
        }).join('')+
          (tracks.length&&!b.fault?form('assign',options('record','Запись',tracks,0),'Отметить использование'):hint('Для привязки нужна запись журнала'))))+
        section('Комплект · '+(b.kit||'без метки'),db.batteries.filter(x=>x.kit===b.kit&&!x.fault).map(x=>row(x.name,badge(num(x.wh,1,' Вт·ч')))+
          hint('Записей · '+x.tracks.length+' · за 30 дней '+x.tracks.filter(t=>t.time<=Date.now()&&Date.now()-t.time<30*day).length+
            (x.tracks.length?' · последний выезд '+clock(last(x.tracks).time)+' · прошло дней '+Math.floor((Date.now()-last(x.tracks).time)/day):''))).join('')+
          fold('Условия перевозки',form('carrier',field('company','Ссылка перевозчика','url',db.company,'required pattern="https://.+"')+
            field('checked','Дата сверки','date',db.checked,'required max="'+today()+'"'),'Сохранить условия')+hint((db.company||'')+' '+(db.checked||'')))))
  }
  const outcomes=['Пройдено','Проблема','Не относится','Пропущено']
  function inspectTotals(session,index,now){
    return steps(index,session).map(item=>({item,result:outcome(item,session,now)}))
  }
  const identifier=()=>unit()?'n.'+unit().number:'m.'+selected.name
  const currentInspection=()=>db.inspections[identifier()]||inspectionFor(Date.now())
  let renderedOutcomes=''
  function statusFingerprint(){
    const s=currentInspection()
    return inspectTotals(s,phase,Date.now()).map(x=>x.result).join()
  }
  const unitPicker=()=>unit()?choice('unit','Единица техники',caseNames(),unitIndex):button('tab','Добавить технику в парк',5,'text')
  function inspectionStep(item,index,result,session){
    const a=session.answers[item.key],target=unit()?.model||selected.name
    const finding=unit()?.tickets.find(t=>t.origin===session.start+item.key)
    const message=finding?hint('Заявка '+finding.id):a?.result==='Проблема'?
      (unit()?button('ticket','Оформить в сервис',item.key):hint('Для заявок выберите единицу техники в парке до начала проверки')):''
    const ref=session.refs?.[item.key]
    const book=books[Core.simple(target)],pageNumber=book?.pages[item.key]
    const source=ref?.url||(pageNumber?book.pdf+'#page='+pageNumber:manual(target))
    const free=item.key==='1-3'?Sky.freeBytes?.():null
    return '<div class="entry" id="eqItem'+index+'">'+
      row((index+1)+' · '+(item.required?'Обязательно':'Дополнительно'),badge(result,!['Пройдено','Не относится'].includes(result)))+
      '<h3>'+e(item.name)+'</h3>'+ (a?hint(clock(a.at)+' · '+a.person+' '+a.note):'')+
      (item.key==='0-3'?'<div class="eq-space"><span>↖</span><b>Камера</b><span>↗</span></div>'+hint('Вся зона поворота и наклона должна быть свободна'):'')+
      (item.key==='1-3'?hint(finite(free)?'Свободно в приложении · '+num(free/1e9,2,' ГБ'):'Сверьте доступное место в настройках телефона'):'')+
      (item.key==='2-1'&&book?note(book.optics):'')+
      button('speak','Озвучить',index,'text')+linkButton(source,'DJI · '+(ref?.topic||item.section||'Руководство')+
        (!ref&&pageNumber?' · FR · стр. PDF '+pageNumber:''))+
      fold('Уточнить раздел инструкции',form('reference',field('topic','Раздел и страница','text',ref?.topic||item.section,'required')+
        field('url','Ссылка на документ DJI','url',source,'required maxlength="1024"'),'Связать с шагом',index))+
      fold('Записать результат',form('answer',options('result','Итог',['Выберите результат',...outcomes],a?outcomes.indexOf(a.result)+1:0)+
        field('person','Исполнитель','text',a?.person||db.person||'Я','required')+field('note','Комментарий','text',a?.note),'Сохранить',index),focusStep===index)+
      message+(a?.result==='Проблема'?(a.second?hint('Повторно проверил · '+a.second+' · '+clock(a.signed)):
        fold('Попросить коллегу проверить',form('second',field('person','Имя коллеги','text','','required')+tick('verified','Подтверждаю замечание'),'Подтвердить',index))):'')+'</div>'
  }
  let quiz=null
  function inspections(){
    const source=currentInspection(),now=Date.now(),all=inspectTotals(source,phase,now)
    renderedOutcomes=all.map(x=>x.result).join()
    const pending=all.filter(x=>x.result!=='Пройдено'&&x.result!=='Не относится')
    const index=focusStep<0?-1:clamp(focusStep,all.length-1)
    const visible=index<0?all:[all[index]]
    const kit=source.packed.filter(x=>!x.back)
    const pilot=quiz===null?'':note(quiz===0?'Верно. На столе сначала снимают пропеллеры.':'Проверку пропустили. До включения на столе необходимо снять пропеллеры.')
    const misses=Object.create(null)
    for(const x of db.archives.filter(x=>x.id===identifier()&&x.phase===phase))for(const name of x.missed)misses[name]=(misses[name]||0)+1
    return section(unit()?.model||selected.name,unitPicker()+hint('Для каждого экземпляра сохраняется отдельная проверка. Ответы имеют срок действия. Сверяйте их после перерыва.')+
      group(...baseSteps.map(([s],i)=>button('phase',s,i,phase===i?'action':'')))+
      hint('Начало · '+clock(source.start)+(source.finish?.[phase]?' · завершено '+clock(source.finish[phase]):' · этап открыт'))+
      fold('Сроки и дополнения',form('timing',group(number('ttl','Осмотр, мин',source.ttl,'max="1440" required'),number('brief','Условия, мин',source.brief,'max="1440" required')),'Задать сроки')+
        form('step',field('name','Свой пункт на этом этапе','text','','required')+tick('required','Обязательный пункт'),'Добавить пункт'))) +
      section(baseSteps[phase][0]+' · '+(all.length-pending.length)+' из '+all.length,
        hint('Откройте загрузки модели по ссылке у шага и найдите указанный раздел в руководстве. Ссылки требуют сети.')+
        button('focus',index<0?'По одному шагу':'Все шаги',index<0?0:-1,'text')+
        '<div class="'+(index<0?'':'eq-big')+'">'+visible.map((x,i)=>inspectionStep(x.item,index<0?i:index,x.result,source)).join('')+'</div>'+
        (index<0?'':group(index?button('focus','Назад',index-1):'',index<all.length-1?button('focus','Далее',index+1):'')))+
      section('Итоги этапа',pending.map(x=>button('focus',x.result+' · '+x.item.name,all.indexOf(x),'text')).join('')+
        hint('Памятка не даёт допуска к работе. Устраните замечания и повторите проверку.')+
        button('finish','Сохранить итоги этапа',phase,'action')+
        fold('История пропусков',Object.entries(misses).map(([n,v])=>row(n,badge(v))).join('')||hint('Нет завершённых этапов с пропусками'))+
        button('print','Пустой бланк для печати','','text')+button('restart','Новый осмотр','','text'))+
      section('Комплект для съёмки',source.packed.map((x,i)=>row(x.label,button('back',x.back?'Собрано':'Взять обратно',i,x.back?'text':''))).join('')+
        form('pack',field('label','Кабель, карта или запчасть','text','','required'),'Добавить вещь')+
        group(...db.batteries.filter(x=>!x.fault&&(!x.kit||x.kit===unit()?.number)).map(x=>button('take',x.name,db.batteries.indexOf(x))))+
        hint('Осталось собрать · '+kit.map(x=>x.label).join(', ')))+
      section('Условия и документы',fold('Официальные источники',form('source',field('url','Адрес источника','url','','required pattern="https://.+"')+
        field('date','Сверено','date',today(),'required max="'+today()+'"')+
        '<label>Своя памятка для чтения без сети<textarea maxlength="4000" name="copy"></textarea></label>','Сохранить источник')+
        source.sources.map(x=>'<p>'+e(x.url)+'</p>'+badge(x.date+(x.copy?' · памятка сохранена локально':' · нужна сеть'),!x.copy)+
          (x.copy?fold('Открыть памятку','<div class="eq-copy">'+e(x.copy)+'</div>'):'')).join(''))+
        (source.sources.length?hint('Без локальной памятки · '+source.sources.filter(x=>!x.copy).length):'')+
        button('accident','Удар или попадание влаги','','text')+
        fold('Тренировка · найдите пропуск','<p>На столе сняли фиксатор, проверили вентиляцию и установили батарею. Какой шаг пропущен?</p>'+
          group(button('quiz','Снять пропеллеры',0),button('quiz','Открыть журнал',1)))+pilot)
  }
  function printContainer(){
    let sheet=$('eqSheet')
    if(!sheet){sheet=document.createElement('div');sheet.id='eqSheet';document.body.appendChild(sheet)}
    document.body.classList.add('eq-print')
    return sheet
  }
  function printSheet(transfer=null){
    const list=steps(phase,currentInspection()),sheet=printContainer()
    sheet.innerHTML='<h2>SkyShelf · '+e(baseSteps[phase][0])+'</h2><p>'+e(unit()?.model||selected.name)+' · Дата __________________</p>'+
      list.map((s,i)=>'<p>'+(i+1)+'. ☐ '+e(s.name)+'<br>Замечания _____________________________________</p>').join('')
    if(transfer==='qr')sheet.innerHTML=qrLabel(unit().number)
    else if(transfer){
      const u=unit(),f=transfer,l=last(u.loans.filter(x=>x.returned))
      sheet.innerHTML='<h2>Акт передачи · '+e(today())+'</h2><p>'+e(u.model+' · '+u.number)+'</p>'+
        (f.condition?hint('Состояние · '+(l?.condition||'—')):'')+
        (f.warranty?hint('Гарантия · '+(u.warranty||'—')):'')+
        (f.hours?hint((u.gaps?'Не менее ':'Наработка · ')+maintenance(u,today()).total+' ч'):'')+
        (f.service?u.tickets.map(t=>hint('Обслуживание · '+t.start+' — '+(t.end||'…'))).join(''):'')+
        '<p>Передал ________________________</p><p>Принял _________________________</p>'
    }
    if(Sky.printSheet)Sky.printSheet()
    else window.print()
  }
  function maintenance(u,now){
    const total=(u.baseline||0)+sum(u.hours.map(x=>x.h))
    return {total,late:!!(u.next&&u.next<=now||u.limit&&total>=u.limit),uncertain:u.gaps||false}
  }
  function tripDays(start,end){
    if(!dates(start,end))fail('Проверьте начальную и конечную даты')
    return 1+days(start,end)
  }
  function importList(text,units,numberIndex,modelIndex){
    const rows=text.trim().split(/\r?\n/)
    if(rows.length>250||!text.trim()||numberIndex===modelIndex)fail('Укажите разные столбцы и до 250 строк')
    const existing=new Set(units.map(x=>x.number.toLowerCase()))
    const add=[],review=[]
    for(const line of rows){
      const parts=line.split(/[;\t]/).map(s=>s.trim()),id=parts[numberIndex],model=parts[modelIndex]
      if(!id||!model||id.length>24||model.length>100||existing.has(id.toLowerCase())){review.push(line);continue}
      existing.add(id.toLowerCase())
      add.push(asset(id,model))
    }
    return {add,review}
  }
  const openTickets=u=>u.tickets.filter(t=>!t.end)
  const activeLoan=u=>u.loans.find(l=>!l.returned&&!l.booking)
  const rental=(lease,end)=>lease.rate*tripDays(lease.start,end)
  const idInput=(name,label)=>field(name,label,'text','','required')
  const dateInput=(name,label,value=today())=>field(name,label,'date',value,'required')
  // Only reduced local copies, in the same transaction and purge scope as their card.
  // Never put an external image URL, SVG, EXIF data or original filename in the record.
  const photoTitles={receipt:'Чек',warranty:'Гарантийный талон',inside:'Расположение в кейсе',
    returned:'Состояние при возврате',before:'До ремонта',after:'После ремонта'}
  const imageUrls=new Map()
  function imageUrl(photo){
    if(imageUrls.has(photo))return imageUrls.get(photo)
    const bytes=Uint8Array.from(atob(photo.jpeg),c=>c.charCodeAt(0))
    const url=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}))
    imageUrls.set(photo,url)
    return url
  }
  function photoPreview(u,id){
    const photo=u.photos?.[id]
    return !photo?'':'<figure class="eq-figure"><img src="'+imageUrl(photo)+'" alt="'+e(photo.title)+'">'+
      '<figcaption>'+e(photo.title)+' · '+e(clock(photo.at))+'</figcaption></figure>'
  }
  function photoControl(u,id){
    const label=photoTitles[id.split('.')[0]]
    const photo=u.photos?.[id]
    return '<div class="eq-attachment">'+photoPreview(u,id)+
      (photo?button('removePicture','Удалить копию',id,'text'):'<label>'+e(label)+
        '<input type="file" data-picture="'+e(id)+'" accept="image/jpeg,image/png,image/webp"></label>')+'</div>'
  }
  async function attach(input){
    const file=input.files[0],id=input.dataset.picture,u=unit(),owner=unitIndex
    if(!file)return
    const title=photoTitles[id.split('.')[0]]
    if(!u||!title||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024){
      toast('Выберите JPG, PNG или WebP до 8 МБ');input.value='';return
    }
    const url=URL.createObjectURL(file)
    try{
      const img=new Image()
      img.src=url
      await img.decode()
      if(!img.width||!img.height||img.width*img.height>24000000)fail('Изображение больше 24 Мп')
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1024/Math.max(img.width,img.height))
      canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
      const ctx=canvas.getContext('2d')
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height)
      const jpeg=canvas.toDataURL('image/jpeg',.82).split(',')[1]
      if(!jpeg||jpeg.length>500000)fail('Выберите снимок меньшего размера')
      if(!input.isConnected||unitIndex!==owner||u!==unit()||!input.files[0]||file!==input.files[0])return
      const total=sum(db.units.flatMap(x=>Object.values(x.photos||{})).map(x=>x.jpeg.length))
      if(total+jpeg.length>1800000)fail('Лимит фото. Удалите ненужные копии.')
      if(mutate(()=>{
        if(!u.photos)u.photos={}
        u.photos[id]={title,jpeg,at:Date.now()}
      })){
        render()
        toast('Копия добавлена. Проверьте читаемость.')
      }
    }catch(err){toast(err.name==='Error'?err.message:'Не удалось открыть изображение')}
    finally{input.value='';URL.revokeObjectURL(url)}
  }
  function attachments(u){
    const entries=Object.entries(u.photos||{})
    return section('Кейс и документы',hint('Локальные копии до 1024 пикселей. JPG, PNG или WebP до 8 МБ. Храните оригиналы отдельно.')+
      fold('Кейс',form('case',field('list','Содержимое кейса','text',u.contents),'Записать состав')+photoControl(u,'inside'))+
      fold('Документы покупки',photoControl(u,'receipt')+photoControl(u,'warranty'))+
      (entries.length?fold('Вложения для мастерской',form('bundle',hint('Отметьте только нужные изображения. Проверьте документы на личные данные.')+
        entries.map(([id,x],i)=>tick('p'+i,x.title+' · '+clock(x.at))).join(''),'Подготовить к печати')):''))
  }
  async function printBundle(f){
    const u=unit(),entries=Object.keys(u.photos||{}).filter((id,i)=>f['p'+i])
    if(!entries.length){toast('Выберите хотя бы один снимок');return}
    const sheet=printContainer()
    sheet.innerHTML='<h2>Вложения · '+e(u.number)+'</h2>'+entries.map(id=>photoPreview(u,id)).join('')
    try{
      await Promise.all(Array.from(sheet.querySelectorAll('img'),img=>img.decode()))
      if(unit()!==u||tab!==5||root.hidden||!sheet.querySelector('img'))return
      if(Sky.printSheet)Sky.printSheet()
      else window.print()
    }catch(_){toast('Не удалось открыть прикреплённую копию')}
  }
  function schedule(u){
    const pending=activeLoan(u)
    const list=u.loans.map((l,i)=>'<div class="entry">'+row(l.person,badge(l.booking?'Бронь':l.returned?'Возвращено':'Выдано'))+
      hint(l.start+' — '+(l.returned||l.end)+' · '+(l.condition||''))+
      hint('Аренда '+num(rental(l,l.returned||l.end),2,' ₽')+' · залог '+num(l.deposit,2,' ₽'))+
      (l.returned?fold('Фото возврата',photoControl(u,'returned.'+i)):'')+
      (l.booking?group(button('issue','Выдать',i),button('cancelBooking','Снять бронь',i,'text')):'')+'</div>').join('')
    return section('Выдача и бронь',pending?
      row(pending.person,badge('До '+pending.end,pending.end<today()))+
        form('returned',field('condition','Состояние при возврате','text','','required'),'Принять сегодня'):
      u.archive||openTickets(u).length?hint('Выдача приостановлена'):
      fold('Запланировать или выдать',form('loan',idInput('person','У кого будет техника')+
        group(dateInput('a','С'),dateInput('b','До включительно'))+
        group(number('rate','Тариф, ₽/день',0),number('deposit','Залог, ₽',0))+tick('booking','Только забронировать'),'Оформить'))+
      hint('Выдача начинается сегодня. Для будущих дат отметьте бронь.') )+
      section('График и история',list||hint('Выдач пока нет'))
  }
  function workshop(u){
    const pattern=new Map()
    for(const t of u.tickets){
      const signature=t.node.toLowerCase().trim()+' · '+t.issue.toLowerCase().trim()
      pattern.set(signature,1+(pattern.get(signature)||0))
    }
    const stock=db.stock.filter(p=>p.left>0)
    return section('Мастерская',row('Простой',badge(serviceDays(u.tickets,'1900-01-01',today())+' дн.'))+
      hint('Работа '+num(sum(u.tickets.map(t=>t.labor||0)),2,' ₽')+' · детали '+num(sum(u.tickets.map(t=>t.cost||0)),2,' ₽'))+
      [...pattern].filter(([,n])=>n>1).map(([s,n])=>note(s+' × '+n)).join('')+
      u.tickets.map((t,i)=>fold(t.id+' · '+t.node+' · '+(t.end?'Принято':'В работе'),
        hint(t.start+' — '+(t.end||'…')+' · '+t.issue)+hint('Комплектация · '+(t.sent||'—'))+
        fold('Фотографии дефекта',group(photoControl(u,'before.'+i),photoControl(u,'after.'+i)))+
        (t.origin?hint('Из осмотра · '+t.origin):'')+
        (t.updates||[]).map(msg=>hint(msg)).join('')+
        (t.end?hint('Приёмка · '+t.approver):form('message',idInput('text','Ответ сервиса или заметка'),'Добавить запись',i)+
          form('accept',group(number('labor','Работа, ₽',0),number('cost','Детали, ₽',0))+
            options('part','Списать 1 шт.',['Без списания',...stock.map(s=>s.part+' · '+s.lot)],0)+
            idInput('approver','Проверил на стенде')+tick('approved','Состав сверен, наземная проверка проведена'),'Принять из сервиса',i)))).join('')+
        (u.archive?'':fold('Новое обращение',form('repair',idInput('id','Номер заявки')+idInput('node','Узел')+
          idInput('issue','Признак отказа')+field('sent','Состав отправления')+
          field('start','Передано','date',today(),'required max="'+today()+'"'),'Передать в сервис'))))
  }
  function ownership(u){
    const m=maintenance(u,today())
    return section('Паспорт и обслуживание',hint(u.location||'Место хранения не задано')+
      (u.warranty?badge('Гарантия до '+u.warranty,days(today(),u.warranty)<=30):'')+
      row((m.uncertain?'Не менее ':'')+num(m.total,1,' ч'),badge(m.late?'Срок наступил':'В учёте',m.late))+
      hint('При покупке · '+num(u.baseline,1,' ч')+' · свои '+num(m.total-(u.baseline||0),1,' ч'))+
      hint('Проверка к '+(u.next||'—')+' или на '+num(u.limit,1,' ч')+' · '+(u.source||'источник срока не указан'))+
      fold('Карточка экземпляра',form('update',field('location','Полка и кейс','text',u.location)+
        field('seller','Поставщик и контакт','text',u.seller)+field('purchase','Дата покупки','date',u.purchase)+
        field('warranty','Окончание гарантии','date',u.warranty)+number('baseline','Часы на момент покупки',u.baseline)+
        tick('gaps','Есть пробелы в истории',u.gaps)+field('next','Обслужить к дате','date',u.next)+
        number('limit','Обслужить при наработке, ч',u.limit)+field('source','Источник интервалов ТО','text',u.source),'Обновить паспорт'))+
      fold('Подтвердить наработку',form('hours',number('hours','Добавить часы','','required')+idInput('source','Источник записи')+
        field('day','Дата','date',today(),'required max="'+today()+'"'),'Внести подтверждённые часы')+
        u.hours.map(x=>hint(x.day+' · '+x.h+' ч · '+x.source)).join(''))+
      fold('Замена пропеллеров',form('swap',idInput('lot','Комплект или партия')+idInput('reason','Причина замены'),'Записать замену')+
        u.swaps.map(x=>hint(x.day+' · '+x.lot+' · '+x.reason)).join(''))+
      fold('Перестановка модуля',(u.moves||[]).map(x=>hint(x.day+' · '+x.part+' · '+x.from+' → '+x.to)).join('')+
        form('move',idInput('part','Модуль и инвентарная метка')+options('target','Получатель',caseNames(),unitIndex),'Записать передачу'))+
      fold('Этикетка',qrLabel(u.number)+hint('В QR входит только SKY- и ваша метка. Используйте номер без личных данных.')+button('qr','Печатать этикетку','','action'))+
      fold('Акт передачи',form('handover',tick('condition','Последнее состояние при возврате')+tick('warranty','Срок гарантии')+
        tick('hours','Наработка')+tick('service','Даты ремонтов')+hint('В акт также войдут модель и инвентарная метка.'),'Печать или PDF'))+
      button('archive',u.archive?'Вернуть из архива':'В архив','','text'))
  }
  let month=today().slice(0,7)
  function fleet(){
    const u=unit(),a=month+'-01',b=addDays(new Date(Date.UTC(+month.slice(0,4),+month.slice(5),1)).toISOString().slice(0,10),-1)
    const todayOnly=today()<b?today():b
    const summary=db.units.map(x=>{
      const start=x.purchase||x.added||a
      const from=start>a?start:a
      const down=serviceDays(x.tickets,from,todayOnly)
      const loans=x.loans.filter(l=>!l.booking).map(l=>({start:l.start,end:l.returned}))
      const used=serviceDays(loans,from,todayOnly)
      const planned=x.loans.filter(l=>l.booking)
      const unavailable=x.tickets.concat(loans,planned,x.withdrawals||[])
      const free=Math.max(0,1+days(from,todayOnly)-serviceDays(unavailable,from,todayOnly))
      return hint(x.number+' · выдано '+used+' · ремонт '+down+' · доступно '+free+' дн.')
    }).join('')
    const due=db.units.filter(x=>activeLoan(x)?.end<today())
    return section('Мой парк',due.map(x=>note(x.number+' · просрочка · '+activeLoan(x).person+' · '+activeLoan(x).end)).join('')+
      (u?unitPicker()+badge(availability(u),availability(u)!=='Доступно'):'')+
      fold('Добавить экземпляр',form('unit',idInput('number','Инвентарная метка')+field('model','Модель или аксессуар','text',selected.name,'required'),'Добавить в парк'),!u)+
      fold('Импорт таблицы',hint('Вставьте строки без заголовка. Разделитель — табуляция или точка с запятой. По одной записи на строку.')+
        form('import','<label>Таблица<textarea name="text" maxlength="40000" required></textarea></label>'+
          group(field('number','Столбец метки','number',1,'min="1" required'),field('model','Столбец модели','number',2,'min="1" required')),'Принять новые строки'))+
        (db.review?.length?note('Дубликаты или ошибки · '+db.review.join(' / ')):'')+
      fold('Инвентаризация',form('audit',db.units.map((x,i)=>tick('u'+i,x.number+' · '+x.model,db.audit?.includes(x.number))).join(''),'Сверить наличие')+
        (db.audit?note('Нет отметки · '+db.units.filter(x=>!db.audit.includes(x.number)).map(x=>x.number).join(', ')):''))+
      (u?button('tab','Открыть осмотр',4,'action'):''))+
      (u?ownership(u)+schedule(u)+workshop(u)+attachments(u):'')+
      section('Расходники',db.stock.map((p,i)=>row(p.part+' · '+p.lot,badge('Остаток '+p.left,p.left<p.min))+
        hint('Установлено · '+db.units.filter(x=>x.parts.includes(i)).map(x=>x.number).join(', '))).join('')+
        fold('Новая партия',form('stock',idInput('part','Деталь')+idInput('lot','Партия')+
          group(field('left','В наличии','number','','min="0" required'),field('min','Минимум','number','','min="0" required')),'Добавить партию'))+
        hint('Докупить · '+db.stock.filter(x=>x.left<x.min).map(x=>x.part+' × '+(x.min-x.left)).join(', ')))+
      section('Загрузка по записям',hint('С даты покупки или добавления. День занят при любой выдаче, брони, ремонте или архивировании. Текущий месяц подсчитан по сегодня.')+form('month',field('month','Месяц','month',month,'required max="'+today().slice(0,7)+'"'),'Показать')+summary)
  }
  function saveSession(){
    return db.inspections[identifier()]||(db.inspections[identifier()]=inspectionFor(Date.now()))
  }
  function clearSign(session){if(session.finish)delete session.finish[phase]}
  function uniqueNumber(v){
    if(!v||v.length>24||db.units.some(u=>u.number.toLowerCase()===v.toLowerCase()))fail('Укажите уникальный номер до 24 символов')
  }
  let sessionId=Date.now()
  function addSample(b,m){
    m.session=sessionId
    if(!b||b.fault)fail('Проверьте состояние батареи')
    if(b.samples.length>=300)fail('В паспорте уже 300 замеров')
    if(last(b.samples)?.at>=m.at)fail('Проверьте время замера')
    if(m.cells&&(!cells(m.cells)||m.cells.length>24||m.cells.some(x=>x>10)))fail('Укажите до 24 напряжений ячеек в вольтах')
    if(!m.cells&&![m.voltage,m.temp,m.cycles,m.level].some(finite))fail('Введите хотя бы одно показание батареи')
    b.samples.push(m)
  }
  function syncCapture(d,b,now){
    if(!d.connected||!d.stamps||!finite(d.elapsed))fail('Нет свежих данных SDK')
    const keys=['cells','voltage','battery','temp','cycles'].filter(k=>finite(d.stamps[k])&&(finite(d[k])||cells(d[k])))
    if(!keys.length)fail('Ожидаем показания')
    const ref=Math.max(...keys.map(k=>d.stamps[k]))
    if(d.elapsed-ref+now-lastDelivery>3000)fail('Данные устарели')
    const get=k=>keys.includes(k)&&Math.abs(ref-d.stamps[k])<=500?d[k]:null
    const skipped=keys.filter(k=>get(k)==null)
    addSample(b,{source:'SDK '+d.family,at:Date.now(),voltage:get('voltage'),cells:get('cells'),level:get('battery'),
      temp:get('temp'),cycles:get('cycles'),note:skipped.length?'Разница более 0,5 с. Исключено · '+skipped.join(', '):''})
  }
  function createTicket(u,t){
    if(!u||u.archive||activeLoan(u))fail('Для передачи в сервис верните технику в парк')
    if(u.purchase&&t.start<u.purchase)fail('Дата ремонта раньше даты покупки')
    if(u.tickets.some(x=>x.id===t.id))fail('Такой номер уже есть')
    if(u.loans.some(l=>l.booking&&l.end>=t.start))fail('Сначала снимите будущую бронь')
    u.tickets.push(t)
  }
  function packOne(s,label){
    if(s.packed.some(x=>x.label===label))fail('Вещь уже в списке')
    if(db.batteries.some(x=>x.fault&&x.name===label))fail('Батарея отмечена неисправной')
    s.packed.push({label,back:false})
  }
  function submit(task,f,i){
    const u=unit(),b=pack()
    switch(task){
      case 'guides':{
        const pins=Object.keys(catalog).filter(k=>f[k])
        if(!pins.length||pins.length>3)fail('Выберите от одного до трёх показаний')
        Object.assign(db,{pins,grid:!!f.grid,portrait:!!f.portrait})
        break
      }
      case 'battery':
        if(db.batteries.some(x=>x.name.toLowerCase()===f.name.toLowerCase()))fail('Эта метка уже занята')
        packIndex=db.batteries.push({name:f.name,model:selected.name,wh:numOrNull(f.wh),
          kit:db.units[f.kit-1]?.number||'',samples:[],tracks:[]})-1
        break
      case 'damage':
        if(f.model!==b.model)delete b.limits
        b.damage=damage.filter((_,i)=>f['d'+i])
        Object.assign(b,{fault:!!b.damage.length,symptom:f.symptom,inspected:today(),due:f.due,
          wh:numOrNull(f.wh),model:f.model,kit:db.units[f.kit-1]?.number||''})
        if(b.fault)for(const s of Object.values(db.inspections))s.packed=s.packed.filter(x=>x.label!==b.name)
        break
      case 'limits':
        if(+f.min>=+f.max||!official(f.url))fail('Сверьте границы и укажите ссылку DJI')
        b.limits={min:+f.min,max:+f.max,url:f.url}
        break
      case 'slope':{
        const samples=b.samples.filter(x=>finite(x.temp)),a=samples[f.from],z=samples[f.to]
        if(!a||!z||a.at>=z.at)fail('Выберите начало раньше окончания')
        b.rate=clock(a.at)+' — '+clock(z.at)+' · '+num(60000*(z.temp-a.temp)/(z.at-a.at),2,' °C/мин')
        break
      }
      case 'sample':
        addSample(b,{at:Date.now(),source:'Вручную',cells:f.cells?f.cells.split(/\s+/).map(x=>Number(x.replace(',','.'))):null,
          cycles:numOrNull(f.cycles),voltage:numOrNull(f.voltage),temp:numOrNull(f.temp),amps:numOrNull(f.amps),
          air:numOrNull(f.air),level:numOrNull(f.level),note:f.note})
        break
      case 'assign':{
        const t=historyRows.filter(t=>t.rows.length)[+f.record]
        if(!t||b.fault)fail('Проверьте запись журнала')
        const name=t.name+' · '+clock(t.rows[0][0])
        if(b.tracks.some(x=>x.uid===t.uid&&x.time===t.rows[0][0]))fail('Запись уже привязана')
        b.tracks.push({uid:t.uid,time:t.rows[0][0],caption:name})
        b.tracks.sort((a,z)=>a.time-z.time)
        break
      }
      case 'carrier':db.company=f.company;db.checked=f.checked;break
      case 'timing':{
        if(+f.ttl<1||+f.brief<1||+f.brief>+f.ttl)fail('Срок условий от минуты до срока осмотра')
        const s=saveSession()
        s.ttl=+f.ttl;s.brief=+f.brief
        break
      }
      case 'step':{
        const s=saveSession()
        s.extra.push({key:'x'+s.extra.length,index:phase,name:f.name,required:!!f.required})
        clearSign(s);break
      }
      case 'reference':{
        const s=saveSession(),item=steps(phase,s)[i]
        if(!official(f.url))fail('Нужна официальная ссылка DJI по HTTPS')
        if(!s.refs)s.refs={}
        s.refs[item.key]={topic:f.topic,url:f.url}
        break
      }
      case 'answer':{
        const s=saveSession(),item=steps(phase,s)[i],result=outcomes[+f.result-1]
        if(!result)fail('Выберите результат')
        if((result==='Не относится'||result==='Проблема')&&!f.note)fail('Добавьте пояснение')
        db.person=f.person
        s.answers[item.key]={at:Date.now(),name:item.name,result,note:f.note,person:f.person}
        clearSign(s)
        break
      }
      case 'second':{
        const s=saveSession(),a=s.answers[steps(phase,s)[i].key]
        if(!f.verified||a.person.toLowerCase()===f.person.toLowerCase())fail('Нужно подтверждение другого участника')
        a.second=f.person;a.signed=Date.now()
        break
      }
      case 'source':{
        const sources=saveSession().sources,i=sources.findIndex(x=>x.url===f.url)
        const source={url:f.url,date:f.date,copy:f.copy}
        if(i<0)sources.push(source)
        else sources[i]=source
        break
      }
      case 'pack':packOne(saveSession(),f.label);break
      case 'unit':
        uniqueNumber(f.number)
        unitIndex=db.units.push(asset(f.number,f.model))-1
        break
      case 'import':{
        const {add,review}=importList(f.text,db.units,f.number-1,f.model-1)
        db.units.push(...add);db.review=review
        break
      }
      case 'audit':db.audit=db.units.filter((_,i)=>f['u'+i]).map(x=>x.number);break
      case 'move':{
        const destination=db.units[f.target]
        if(destination===u||!destination||destination.archive||u.archive)fail('Выберите другой действующий экземпляр')
        const event={from:u.number,to:destination.number,part:f.part,day:today()}
        for(const x of [u,destination]){
          if(!x.moves)x.moves=[]
          x.moves.push(event)
        }
        break
      }
      case 'update':
        if(f.purchase>today())fail('Дата покупки из будущего')
        if(f.purchase&&u.tickets.concat(u.loans).some(x=>x.start<f.purchase))fail('Записи об использовании раньше даты покупки')
        if(f.warranty&&f.purchase&&!dates(f.purchase,f.warranty))fail('Срок гарантии раньше покупки')
        if((f.next||f.limit)&&!f.source)fail('Укажите источник сроков обслуживания')
        Object.assign(u,{location:f.location,seller:f.seller,purchase:f.purchase,warranty:f.warranty,
          baseline:numOrNull(f.baseline),gaps:!!f.gaps,next:f.next,limit:numOrNull(f.limit),source:f.source})
        break
      case 'hours':
        if(+f.hours<=0||u.hours.some(x=>x.source===f.source&&x.day===f.day))fail('Нужны положительные часы и новая запись')
        u.hours.push({h:+f.hours,day:f.day,source:f.source})
        break
      case 'swap':u.swaps.push({day:today(),lot:f.lot,reason:f.reason});break
      case 'loan':
        tripDays(f.a,f.b)
        if(f.a<today()||!f.booking&&f.a!==today())fail('Проверьте дату начала или выберите бронь')
        if(u.archive||openTickets(u).length||activeLoan(u)||occupied(u,f.a,f.b))fail('Техника занята в выбранные даты')
        u.loans.push({person:f.person,start:f.a,end:f.b,rate:+f.rate,deposit:+f.deposit,booking:!!f.booking})
        break
      case 'returned':{
        const l=activeLoan(u)
        if(!l||today()<l.start)fail('Проверьте дату выдачи')
        l.returned=today();l.condition=f.condition
        break
      }
      case 'repair':createTicket(u,{id:f.id,node:f.node,issue:f.issue,sent:f.sent,start:f.start});break
      case 'message':{
        const t=u.tickets[i]
        ;(t.updates||(t.updates=[])).push(today()+' · '+f.text)
        break
      }
      case 'accept':{
        const t=u.tickets[i]
        if(!f.approved||t.end||today()<t.start)fail('Проверьте комплект и подтвердите приёмку')
        if(+f.part>0){
          const part=db.stock.filter(p=>p.left>0)[f.part-1]
          if(!part)fail('Недостаточно деталей')
          part.left--
          u.parts.push(db.stock.indexOf(part))
          t.part=part.part+' · '+part.lot
        }
        Object.assign(t,{end:today(),approver:f.approver,cost:+f.cost,labor:+f.labor})
        break
      }
      case 'case':u.contents=f.list;break
      case 'stock':
        if(db.stock.some(p=>p.lot===f.lot&&p.part===f.part))fail('Партия уже есть')
        db.stock.push({part:f.part,lot:f.lot,left:+f.left,min:+f.min});break
      case 'month':
        if(!/^\d{4}-(0[1-9]|1[012])$/.test(f.month)||f.month>today().slice(0,7)||f.month<'1900-01')fail('Выберите прошедший или текущий месяц')
        month=f.month;break
      default:fail('Форма устарела')
    }
  }
  function mutate(fn){
    const backup=JSON.stringify(db),oldUnit=unitIndex,oldBattery=packIndex
    try{
      fn()
      if(!store(key,db))fail('Не удалось сохранить изменения')
    }catch(err){
      db=JSON.parse(backup)
      unitIndex=oldUnit;packIndex=oldBattery
      toast(err.message)
      return false
    }
    editing=false
    return true
  }
  function run(action,arg){
    const i=+arg,u=unit()
    switch(action){
      case 'tab':tab=i;window.scrollTo(0,0);break
      case 'report':
        Sky.save('json',JSON.stringify({connection:report(link,connectionSdk(link))}));return
      case 'batteryReport':{
        const b=pack()
        ask('В отчёт войдут метка батареи, даты, замеры и ваши заметки. Сохранить локальный JSON?',()=>{
          if(pack()===b)Sky.save('json',JSON.stringify({name:b.name,wh:b.wh,inspected:b.inspected,symptom:b.symptom,damage:b.damage,samples:b.samples}))
        })
        return
      }
      case 'copy':
        if(Sky.copyPackage)Sky.copyPackage(arg)
        else navigator.clipboard?.writeText('app.skyshelf.v'+arg).then(()=>toast('Скопировано'),()=>toast('Выделите имя пакета вручную'))
        return
      case 'cable':cables.push(!!i);break
      case 'train':training=i;break
      case 'speed':if(!mutate(()=>{db.kmh=!db.kmh}))return;break
      case 'large':large=!large;break
      case 'mode':toast(modes[arg.replace(/ /g,'_')]||'Нет описания этого режима. Сверьтесь с документацией модели.');return
      case 'demo':{
        const now=performance.now();practice=practice?null:{m:demoMonitor(now),now}
        break
      }
      case 'median':median=!median;break
      case 'gap':brokenCell=!brokenCell;break
      case 'track':{
        if(record){toast('Сначала завершите активную запись');return}
        const item=pack().tracks[i]
        const index=historyRows.findIndex(t=>t.uid===item.uid&&t.rows[0][0]===item.time)
        if(index<0){toast('Запись отсутствует в активном журнале');return}
        viewing=index
        go('log');return
      }
      case 'capture':
        if(!mutate(()=>syncCapture(link,pack(),performance.now())))return
        break
      case 'bench':tab=4;phase=0;focusStep=-1;window.scrollTo(0,0);break
      case 'phase':phase=i;focusStep=-1;break
      case 'focus':focusStep=i;break
      case 'quiz':quiz=i;break
      case 'accident':
        ask('После удара или попадания влаги прекратите использование. Не включайте и не заряжайте устройство до осмотра специалистом. Открыть поддержку DJI?',()=>Sky.open('https://www.dji.com/support'))
        return
      case 'speak':
        if(Sky.readStep)Sky.readStep(steps(phase,currentInspection())[i].name)
        else toast('Озвучивание доступно в приложении Android')
        return
      case 'removePicture':
        ask('Удалить локальную копию снимка из карточки?',()=>{if(mutate(()=>{delete u.photos[arg]}))render()})
        return
      case 'qr':printSheet('qr');return
      case 'print':printSheet();return
      case 'restart':
        ask('Начать осмотр заново? Ответы всех этапов будут сброшены. Ваши пункты, вещи и заявки сохранятся.',()=>{
          if(mutate(()=>{
            const old=saveSession()
            db.inspections[identifier()]={...old,start:Date.now(),answers:{},finish:{},packed:old.packed.map(x=>({...x,back:false}))}
          }))render()
        });return
      case 'finish':
        if(!mutate(()=>{
          const s=saveSession(),end=Date.now(),all=inspectTotals(s,phase,end)
          if(s.finish?.[phase])fail('Итоги уже сохранены')
          if(all.some(x=>['Повторить','Изменено','Нужно пояснение'].includes(x.result)))fail('Повторно проверьте устаревшие пункты')
          if(all.some(x=>x.result==='Проблема'&&!s.answers[x.item.key]?.second))fail('Попросите коллегу перепроверить замечания')
          if(!s.finish)s.finish={}
          s.finish[phase]=end
          db.archives.push({id:identifier(),phase,end,start:s.start,missed:all.filter(x=>x.result==='Пропущено').map(x=>x.item.name)})
        }))return
        break
      case 'take':
        if(!mutate(()=>packOne(saveSession(),db.batteries[i].name)))return
        break
      case 'back':
        if(!mutate(()=>{const x=saveSession().packed[i];x.back=!x.back}))return
        break
      case 'ticket':
        if(!mutate(()=>{
          const s=saveSession(),a=s.answers[arg]
          if(!a||a.result!=='Проблема'||u.tickets.some(t=>t.origin===s.start+arg))fail('Проверьте замечание')
          createTicket(u,{id:'ОСМ-'+Date.now().toString(36),origin:s.start+arg,node:a.name,issue:a.note,start:today()})
        }))return
        toast('Создана заявка в разделе «Парк»')
        break
      case 'cancelBooking':
        ask('Снять бронь?',()=>{if(mutate(()=>{if(u.loans[i].booking)u.loans.splice(i,1)}))render()})
        return
      case 'issue':
        if(!mutate(()=>{
          const l=u.loans[i]
          if(!l.booking||openTickets(u).length||u.archive||activeLoan(u)||today()<l.start||today()>l.end)fail('Проверьте статус и даты брони')
          l.booking=false;l.start=today()
        }))return
        break
      case 'archive':
        if(!mutate(()=>{
          if(openTickets(u).length||activeLoan(u)||u.loans.some(l=>l.booking))fail('Завершите ремонт, выдачу и бронирование')
          if(!u.withdrawals)u.withdrawals=[]
          if(u.archive){
            if(last(u.withdrawals))last(u.withdrawals).end=today()
          }else u.withdrawals.push({start:today()})
          u.archive=!u.archive
        }))return
        break
      default:return
    }
    render()
    if(action==='focus'||action==='phase')$('eqItem'+Math.max(0,focusStep))?.scrollIntoView({block:'center'})
  }
  function clearDocument(){
    document.body.classList.remove('eq-print')
    $('eqSheet')?.remove()
  }
  new MutationObserver(()=>{
    if(root.hidden)clearDocument()
  }).observe(root,{attributes:true,attributeFilter:['hidden']})
  function render(){
    clearDocument()
    const expanded=tab===5?Array.from(root.querySelectorAll('details[open]'),el=>el.querySelector('summary').textContent):[]
    for(const url of imageUrls.values())URL.revokeObjectURL(url)
    imageUrls.clear()
    editing=false
    root.innerHTML=row('Моя техника',btn('home','К обзору','','text'))+
      '<div class="eq-tabs">'+names.map((s,i)=>button('tab',s,i,tab===i?'active':'')).join('')+'</div>'+
      '<div id="eqBody">'+[connection,instruments,batteries,camera,inspections,fleet][tab]()+'</div>'+
      hint('Данные раздела хранятся локально в этой сборке приложения. Сброс данных SkyShelf удаляет их.')
    if(expanded.length)for(const el of root.querySelectorAll('details'))if(expanded.includes(el.querySelector('summary').textContent))el.open=true
    refreshLive()
  }
  root.addEventListener('click',event=>{
    const target=event.target.closest('[data-eq]')
    if(!target)return
    const {eq,arg}=target.dataset
    const next=()=>run(eq,arg)
    if(editing&&!['print','copy','mode','speak'].includes(eq))ask('Есть несохранённые поля. Продолжить без сохранения?',next)
    else next()
  })
  root.addEventListener('submit',event=>{
    event.preventDefault()
    const formNode=event.target,{task,arg}=formNode.dataset
    const data=Object.fromEntries([...new FormData(formNode)].map(([k,v])=>[k,v.trim()]))
    if(Array.from(formNode.elements).some(x=>x.required&&!x.value.trim())){toast('Заполните обязательные поля');return}
    if(task==='bundle'){editing=false;printBundle(data);return}
    if(task==='handover'){editing=false;printSheet(data);return}
    if(!mutate(()=>submit(task,data,+arg)))return
    if(task==='guides')applyGuides()
    render()
    if(task==='answer')$('eqItem'+arg)?.scrollIntoView({block:'center'})
    toast('Сохранено')
  })
  root.addEventListener('input',ev=>{
    if(ev.target.id==='eqTime'){cursor=+ev.target.value;$('eqGraphs').innerHTML=graphs()}
    else if(ev.target.closest('form'))editing=true
  })
  root.addEventListener('change',ev=>{
    if(ev.target.dataset.picture){
      if(editing){ev.target.value='';toast('Сначала сохраните заполненные поля');return}
      attach(ev.target);return
    }
    const {choice}=ev.target.dataset
    if(!choice)return
    const n=+ev.target.value
    const next=()=>{
      if(choice==='unit'){unitIndex=n;focusStep=-1}
      if(choice==='battery')packIndex=n
      render()
    }
    if(editing){
      ev.target.value=choice==='unit'?unitIndex:packIndex
      ask('Сменить карточку без сохранения полей?',next)
    }else next()
  })
  let lastDelivery=0,lastCellStamp=null,lastStatus='',lastCommand='',lastLive=0
  function refreshLive(){
    if(root.hidden||document.hidden||!selected)return
    const paint=(id,html)=>{
      const box=$(id)
      if(!box||box.rendered===html)return
      box.rendered=html
      box.innerHTML=html
    }
    const nextStatus=JSON.stringify([link.status,link.available,link.family,link.connected])
    if(tab===0&&lastStatus!==nextStatus){
      paint('eqConnection',diagnostics(link));lastStatus=nextStatus
      paint('eqConnect',connectButton())
    }
    if(tab===3)paint('eqVideo',link.connected?btn('video','Открыть камеру','','action'):'')
    if(tab===1){
      paint('eqScope',scope())
      paint('eqGraphs',graphs())
      if(lastLive!==lastDelivery||practice){paint('eqPrior',prior());lastLive=lastDelivery}
      const bearing=$('eqBearing'),m=practice?.m||live
      if(bearing){
        bearing.hidden=!!fieldState('heading',m.streams.heading,m.data,practice?.now??performance.now())
        if(!bearing.hidden)bearing.style.transform='rotate('+m.angle+'deg)'
      }
    }
    if(tab===2){
      paint('eqPower',powerReading(link))
      if(!brokenCell)paint('eqCells',cellPanel(link.connected?link.cells:null,cellHistory))
    }
    if(tab===4&&!editing&&renderedOutcomes!==statusFingerprint()){
      render()
      return
    }
    if(tab===3&&lastCommand!==JSON.stringify(commandState(link))){
      paint('eqCamera',cameraState(link));lastCommand=JSON.stringify(commandState(link))
    }
  }
  window.equipmentProfile=()=>{
    if(key===logScope+'equipment.v1')return
    clearDocument()
    for(const url of imageUrls.values())URL.revokeObjectURL(url)
    imageUrls.clear()
    root.replaceChildren()
    key=logScope+'equipment.v1'
    db=read(key,initial())
    editing=false;phase=unitIndex=packIndex=tab=cursor=0
    quiz=practice=lastCellStamp=null
    focusStep=training=-1
    cellHistory=[];cables=[];live=new Monitor()
    applyGuides()
    if(!root.hidden)render()
  }
  window.equipmentView=render
  window.refreshConnection=()=>{if(tab===0)render()}
  window.equipmentUpdate=(data,old)=>{
    lastDelivery=performance.now()
    if(data.connected&&!old?.connected)sessionId=Date.now()
    live.add(data,lastDelivery)
    if(!data.connected||old?.model!==data.model){cellHistory=[];lastCellStamp=null}
    const stamp=data.stamps?.cells
    if(data.connected&&finite(stamp)&&stamp!==lastCellStamp){
      cellHistory.push({cells:cells(data.cells)?data.cells:null,at:Date.now()-Math.max(0,data.elapsed-stamp)})
      if(cellHistory.length>60)cellHistory.shift()
      lastCellStamp=stamp
    }
    let marker=$('eqRec')
    if(!marker){
      marker=document.createElement('span')
      marker.id='eqRec';marker.textContent='● REC';marker.setAttribute('role','status')
      $('status').before(marker)
    }
    marker.hidden=!data.connected||!data.recording
  }
  applyGuides()
  setInterval(refreshLive,500)
})()
