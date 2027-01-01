'use strict';
/* Stand-alone practice. Lesson content never receives the Android bridge or live telemetry. */
(() => {
  const lessons=[
    ['Роль блока','В учебном архиве модуль ведёт счёт разрядов и измеряет напряжение ячеек. Что это?','Контроллер батареи','Видеодекодер','Контроллер получает измерения отдельных ячеек. Имя файла само по себе роль не доказывает.'],
    ['Журнал с пропуском','1/5. Даны отметки 14:00:00, :01, :02, :03. Сколько интервалов?','Три','Четыре','Число интервалов на единицу меньше числа точек.'],
    ['Журнал с пропуском','2/5. Широта по секундам равна 55, 55, —, 55. Где пропуск?','На второй секунде','На первой секунде','Считаем от нуля. В третьей строке нет координаты.'],
    ['Журнал с пропуском','3/5. Нужно ли заменять пустоту координатами 0°, 0°?','Нет, отметить разрыв','Да, это начало маршрута','Подстановка добавит вымышленный участок.'],
    ['Журнал с пропуском','4/5. Есть ли координаты у обоих концов интервала :02 — :03?','Нет','Да','Для измерения длины нужны две известные точки.'],
    ['Журнал с пропуском','5/5. Что стоит указать рядом с длиной трека?','Путь известен частично','Длина точная','Вычислен только участок между соседними известными координатами.'],
    ['Сборка','main.c → main.o → app.elf → пакет обновления. Что собирает отдельные объектные файлы?','Компоновщик','Редактор текста','Компилятор переводит код, компоновщик связывает функции, упаковщик готовит файл распространения.'],
    ['Оптимизация','В сборке без оптимизации есть вызов twice(x). При оптимизации в этом месте осталось x+x. Куда делся вызов?','Код могли встроить','Функция никогда не существовала','Встраивание сохраняет вычисление, но вызов может исчезнуть.'],
    ['Комментарии','В учебном файле осталась операция сложения. Можно ли узнать авторский комментарий?','Нет, если текст не сохранён','Да, по коду инструкции','Комментарии обычно исключаются до генерации машинного кода.'],
    ['Таблица символов','Видна строка sensor_read и адрес. Что известно?','Имя и положение символа','Исходная реализация с комментариями','Таблица символов помогает ориентироваться, исходный проект она не заменяет.'],
    ['Версия','Выпуск 2024-05-06, модуль V02.01.0009. Какое значение записать в графу версии?','V02.01.0009','2024-05-06','Дата относится к выпуску, версия — к компоненту.'],
    ['Пакет','Скачан ZIP с BIN внутри. Установленная версия уже изменилась?','Нет, файл только скачан','Да, сразу после распаковки','Установленную версию сверяют отдельно в штатном приложении.'],
    ['Модель','На этикетке учебного аппарата X2-B. Точно совпадает пакет для…','X2-B','X2-A','Сопоставьте аппаратную ревизию, регион и требования производителя.'],
    ['SHA-256','Хеш совпал с записью из неизвестного источника. Что подтверждено?','Совпадение с этим образцом','Авторство производителя','Надёжность вывода зависит от источника эталона.'],
    ['Страницы памяти','Граница сегмента 12 288 байт. На какую сетку она попадает?','Только на 4 КБ','На 4 и 16 КБ','12 288 = 3 × 4096. До следующей границы 16 КБ ещё 4096 байт.'],
    ['ABI','Телефон поддерживает только arm64-v8a. Какая нативная библиотека подходит по архитектуре?','arm64-v8a','x86_64','ABI определяет двоичный интерфейс. Версию Android и выравнивание проверяют отдельно.'],
    ['SDK','Сборка прошла, APK установлен, ключ не задан. Как пометить регистрацию DJI?','Не проверена','Подтверждена','Сборка, запуск и связь проверяются по отдельности.'],
    ['Обращение в сервис','Для ошибки запуска нужен отчёт. Что удалить до отправки?','Логин, точный адрес, координаты','Версию и текст ошибки','Включайте только данные, нужные для диагностики.'],
    ['Ячейки','Напряжения 4,02 В, 3,95 В и 4,00 В. Найдите разброс.','70 мВ','7 мВ','Максимум минус минимум равен 0,07 В. По одному значению состояние батареи не определяют.'],
    ['Высоты','В журнале 30 м над точкой старта, на карте 30 м над уровнем моря. Это одна высота?','Не обязательно','Да','Без отметки старта в той же системе сравнение некорректно.'],
    ['Часы камеры','Хлопок в журнале в 12:00:05, в видео в 12:00:08. Как совместить отметку видео?','Сдвинуть на −3 с','Сдвинуть на +3 с','Часы видео опережают журнал на три секунды.'],
    ['Ошибка CSV','Строка содержит широту 120° и долготу 55°. Что проверить?','Порядок столбцов','Уровень заряда','Широта вне диапазона от −90° до +90°.'],
    ['Линия дат','Точки на экваторе имеют долготу 179° и −179°. Какой угол между ними по короткой дуге?','2°','358°','Маршрут пересекает меридиан 180°.'],
    ['Частота измерений','Замеры в 0 и 1 с. Увидим ли всплеск с 0,20 до 0,25 с?','В этих отсчётах нет','Да, в обоих','Промежуток между отсчётами больше длительности события.'],
    ['Ключевые кадры','Ключевые кадры в 0, 2 и 4 с. Копирование видео с предыдущего ключевого кадра запрошено от 3,5 с. Где начнётся копия?','На 2 с','Точно на 3,5 с','Без перекодирования может добавиться 1,5 с.'],
    ['Метаданные','Название очищено, но GPS остался в EXIF. Что сделать?','Проверить метаданные копии и убрать GPS','Только переименовать','Геометка хранится внутри файла.'],
    ['Конфликт','На телефоне исправили заголовок, на сервере — заметку. Как сохранить обе правки?','Выбрать поля раздельно','Заменить всё одной версией','Сначала сравните сведения, затем проверьте итог.'],
    ['Утрата устройства','Потерян телефон с сеансом Hub. Что сделать с доверенного устройства?','Отозвать сеанс и проверить журнал сервера','Стереть серверный журнал','После отзыва войдите на новом устройстве и выберите записи для загрузки.'],
    ['Границы Hub','Где окажется новый полёт в Offline до экспорта?','Только на телефоне','На сервере автоматически','Hub обменивается выбранными данными явно.'],
    ['Восстановление','Копия из Docker прошла проверку оглавления. Что подтвердит восстановимость?','Восстановить в отдельную БД и сверить объекты','Сразу заменить рабочую базу','Проверьте число записей и контрольные суммы файлов до переключения.'],
    ['Ошибка 409','Сервер вернул HTTP 409 при изменении записи. Что делать?','Заново прочитать версию и сравнить изменения','Повторять запись без проверки','Другое устройство могло изменить запись.'],
    ['Сжатие JPEG','При одинаковом размере кадра что обычно происходит с мелкими деталями при сильном сжатии JPEG?','Часть деталей теряется','Каждая точка остаётся точной','Сжатие с потерями упрощает тонкие линии и переходы. Повторное сохранение не вернёт исходную детализацию.'],
    ['Ошибка регистрации','Что проверить при BUNDLE_NOT_MATCH в SDK 4?','Идентификатор пакета в DJI Developer','Размер карты памяти','Идентификаторы сборок 4 и 5 различаются. Сверьте регистрацию Android-приложения и вариант сборки.'],
    ['Нет места для пакета','При распаковке учебного файла получено ENOSPC. Что делать?','Проверить свободное место и размер распаковки','Удалить единственную резервную копию','Сначала сохраните важные данные, затем освободите место под архив и распакованные файлы.'],
    ['Роль блока C08','Частота кадров, выдержка и усиление матрицы относятся к какому модулю?','Камера','Контроллер батареи','Модуль камеры хранит параметры экспозиции и формирования кадров.'],
    ['Роль блока G11','Блок хранит наклон камеры и ограничения углов осей. Какую роль подсказывает набор?','Подвес','Накопитель данных','В учебном примере углы и допустимые положения относятся к механизму подвеса.']
  ]
  const $id=id=>document.getElementById(id)
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const ids=lessons.map((_,i)=>i)
  const aliases={
    6:'C компилятор линковка ELF',7:'оптимизация GCC -O2',11:'архив образ установленная',
    12:'официальный пакет ревизия',13:'checksum контрольная сумма хеш совпадение',
    14:'4 КБ 16 КБ 16KB pageSizeCompat размер страницы памяти не поддерживается',
    15:'неподдерживаемая архитектура wrong ELF class arm64 x86 ABI',16:'SDK недоступен запуск инициализация',
    17:'приватность отчёт заявка техподдержка',18:'ячейки батарея напряжение',20:'рассинхронизация видео',
    21:'пустая карта координаты импорт CSV',22:'180 меридиан долгота',24:'обрезка клип MP4 GOP',
    25:'геометка экспорт файлы EXIF',26:'конфликт сервер журнал',27:'телефон утерян резервная копия',
    28:'Hub Offline сервер варианты APK',29:'docker compose restore backup не хватает файлов',
    30:'HTTP conflict журнал ошибок',31:'фото JPG качество JPEG артефакты',
    32:'для этой сборки не задан ключ DJI пустой ключ INVALID_APP_KEY ошибка регистрации',
    33:'недостаточно места обновление хранилище'
  }
  const roleLists={pilot:[1,2,3,4,5,17,18,19,20,21,22,23,24,25,31],dev:[0,34,35,6,7,8,9,10,11,12,13,14,15,16,29,30,32,33]}
  const valid=arr=>Array.isArray(arr)?[...new Set(arr.filter(i=>ids.includes(i)))]:[]
  const normalize=s=>s.toLowerCase().replaceAll('ё','е').trim()
  function search(q){
    const words=normalize(q).split(/\s+/)
    return ids.filter(i=>{
      const all=normalize(lessons[i].slice(0,2).join(' ')+' '+(aliases[i]||''))
      return words.every(w=>all.includes(w))
    })
  }
  function pages(offset){
    return [4096,16384].map(bytes=>({bytes,ok:offset%bytes===0,next:(bytes-offset%bytes)%bytes}))
  }
  function arc(a,b){return ((b-a)%360+540)%360-180}
  function keyframe(t){return 2*Math.floor(t/2)}
  function sampling(period){
    const pts=[]
    for(let i=0;i<=1000;i+=period)pts.push({ms:i,hit:i>=200&&i<250})
    return pts
  }
  function clean(fields){
    const sample={device:'X2-B',version:'2.1',error:'ENOSPC',gps:'55°, 12°',owner:'Учебный владелец',serial:'EXAMPLE-001'}
    const copy=Object.fromEntries(Object.entries(sample).filter(([k])=>fields.includes(k)))
    return {copy,private:['gps','owner','serial'].filter(k=>k in copy),missing:['device','version','error'].filter(k=>!(k in copy))}
  }
  const events=[
    {seconds:0,title:'Начало сеанса',battery:94,voltage:12.4,temperature:21,signal:true},
    {seconds:1,title:'Пришёл полный набор',battery:94,voltage:12.3,temperature:22,signal:true},
    {seconds:2,title:'Связь прервалась',signal:false},
    {seconds:6,title:'Связь восстановлена',battery:93,voltage:12.2,temperature:22,signal:true}
  ]
  const schemaError=()=>{throw Error('Нужен массив из 1–60 карточек или сценарий версии 1 с проверенными событиями.')}
  const plainText=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max&&!/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(v)
  const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
  const exact=(v,fields)=>object(v)&&Object.keys(v).every(k=>fields.includes(k))
  function parse(text){
    if(typeof text!=='string'||text.length>65536)schemaError()
    let data
    try{data=JSON.parse(text)}catch(_){schemaError()}
    if(Array.isArray(data))data={version:1,lessons:data}
    if(!exact(data,['version','lessons','events','course'])||data.version!==1)schemaError()
    const cards=data.lessons, timeline=data.events, course=data.course
    if(!cards&&!timeline&&!course)schemaError()
    if(cards!==undefined&&(!Array.isArray(cards)||!cards.length||cards.length>60||
      cards.some(x=>!Array.isArray(x)||x.length!==5||x.some(v=>!plainText(v,500))||normalize(x[2])===normalize(x[3]))))schemaError()
    if(course!==undefined&&(cards||!Array.isArray(course)||!course.length||course.length!==valid(course).length))schemaError()
    if(timeline!==undefined){
      if(!Array.isArray(timeline)||timeline.length<1||timeline.length>120)schemaError()
      const range=(v,a,b)=>v===undefined||Number.isFinite(v)&&v>=a&&v<=b
      for(let i=0;i<timeline.length;i++){
        const t=timeline[i]
        if(!exact(t,['seconds','title','battery','voltage','temperature','signal'])||!plainText(t.title,120)||
          !Number.isInteger(t.seconds)||t.seconds<0||t.seconds>86400||i&&t.seconds<=timeline[i-1].seconds||
          typeof t.signal!=='boolean'||!range(t.battery,0,100)||!range(t.voltage,0,1000)||!range(t.temperature,-100,200)||
          !t.signal&&[t.battery,t.voltage,t.temperature].some(v=>v!==undefined))schemaError()
      }
    }
    return {cards:cards||[],events:timeline||[],course:course||[]}
  }
  const source=[
    'static int twice(int x) {',
    '  return x+x;',
    '}',
    '// Convert a small test reading',
    'int reading(int x) {',
    '  return twice(x)+1;',
    '}'
  ].join('\n')
  if(typeof module==='object'){
    module.exports={parse,search,pages,arc,keyframe,sampling,clean,valid,lessons,events,source,roleLists}
    return
  }
  const box=t=>'<div class="tr-box">'+t+'</div>'
  const hint=t=>'<small>'+esc(t)+'</small>'
  const tag=t=>'<span class="tag">'+esc(t)+'</span>'
  const grid=(...list)=>'<div class="tr-grid">'+list.join('')+'</div>'
  const button=(id,title)=>'<button type="button" id="'+id+'">'+esc(title)+'</button>'
  const slider=(title,min,max,step,value)=>'<label>'+esc(title)+'<input type="range" id="trSlider" min="'+min+'" max="'+max+'" step="'+step+'" value="'+value+'"></label><div id="trDraw"></div>'
  const chooser=(id,title,list)=>'<label>'+esc(title)+'<select id="'+id+'">'+list.map((s,i)=>'<option value="'+i+'">'+esc(s)+'</option>').join('')+'</select></label>'
  const checks=(entries,prefix)=>entries.map(([id,name])=>'<label><input type="checkbox" data-'+prefix+'="'+id+'" checked> '+esc(name)+'</label>').join('')
  const sampleFields=[['device','Модель'],['version','Версия'],['error','Ошибка'],['gps','Координаты'],['owner','Владелец'],['serial','Серийный номер']]
  const ticket=[['Модель','A3','B3'],['Версия','1.11.20','1.10.00'],['Ошибка','Недостаточно места','Нет GPS']]
  const key='lessons-v1'
  let track=ids,pos=0,training=[],done=[],wrong=[],saved=[],failures={},recent=0,steps=events,at=0,timer=null,volatile=false
  function persist(){
    if(!store(key,{done,wrong,saved,failures,recent}))volatile=true
  }
  const repeatSet=()=>valid(wrong.concat(ids.filter(i=>failures[i]>1)))
  function counts(){
    $id('learned').textContent='Пройдено '+done.length+' из '+ids.length+' · повторить '+repeatSet().length+(volatile?' · сохранение недоступно':'')
    $id('repeated').textContent=Object.keys(failures).filter(k=>failures[k]>1).map(k=>lessons[k][0]+' × '+failures[k]).join(' · ')
  }
  function drawRows(n){
    const data=[['00','55.00','12.00'],['01','55.01','12.02'],['02','—','—'],['03','55.02','12.03']]
    return '<table><thead><tr><th>Секунда</th><th>Широта</th><th>Долгота</th></tr></thead><tbody>'+
      data.map((r,i)=>'<tr class="'+(n>2&&i===2?'tr-mark':'')+'">'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
  }
  function figure(n){
    if(n>=1&&n<=5)return drawRows(n)
    if(n>=6&&n<=9)return '<pre>'+esc(source)+'</pre>'+
      (n===6?box('<b>sample.c</b> → cc -c → <b>sample.o</b><br>sample.o + main.c → cc → <b>пример ELF</b><br>ELF + описание → ZIP')+slider('Аргумент reading(x)',0,20,1,12):
        n===7?grid(box('<b>GCC -O0</b><pre>call twice<br>add 1</pre>2 символа'),box('<b>GCC -O2</b><pre>lea 2*x+1</pre>1 символ'))+hint('Схема инструкций по результату GCC 14.2 на x86-64. Число функций видно в nm.') :
        n===8?box('Строки в объектном файле · sample.c, reading, twice'):'<pre>00000000 t twice\n0000000e T reading</pre>'+hint('Заглавная T обозначает глобальный символ в секции кода'))
    switch(n){
      case 0:return box('<b>Учебный блок B07</b>'+hint('Поля пакета')+tag('cell_mv')+tag('discharges')+tag('temperature'))
      case 10:return box('<b>Release notes · 2024-05-06</b><br>Модуль B07 · V02.01.0009')
      case 11:return box('Архив ZIP → извлечённый образ BIN → обновление производителем → сверка версии в устройстве')
      case 12:return box('Учебный каталог производителя'+hint('Регион EU, один тип устройства, разные ревизии')+grid(tag('X2-A · EU'),tag('X2-B · EU')))
      case 13:return box('Сохранённый образ → SHA-256 → совпал с опубликованным значением'+hint('Сведения о владельце источника отсутствуют'))
      case 14:return slider('Смещение начала сегмента в КиБ',0,32,1,12)
      case 15:return box('Телефон · arm64-v8a'+hint('Содержимое двух APK')+grid(tag('lib/arm64-v8a/'),tag('lib/x86_64/')))
      case 16:return box('✓ APK собран → ✓ установлен → ? запуск SDK → ? регистрация → ? подключение')
      case 17:return box('Заявка · «Не удалось запустить SDK»'+hint('Есть версия приложения, логин, адрес и координаты. Получатель запросил версию и ошибку.'))
      case 18:return grid(...[4020,3950,4000].map((v,i)=>box('Ячейка '+(i+1)+'<br><b>'+v+' мВ</b>')))
      case 19:return box('Метка A · +30 м относительно старта<br>Метка Б · 30 м над уровнем моря<br>Старт · высота неизвестна')
      case 20:return slider('Сдвиг видео в секундах',-6,6,1,0)
      case 21:return '<pre>lat,lon,satellites\n120,55,14</pre>'+hint('Диапазон широты ±90°, долготы ±180°')
      case 22:return slider('Долгота второй точки',-179,-160,1,-179)
      case 23:return slider('Период выборки в миллисекундах',50,1000,50,1000)
      case 24:return slider('Желаемое начало клипа в секундах',0,6,.5,3.5)
      case 25:return checks(sampleFields,'redact')+button('reviewFields','Проверить состав копии')+'<div id="trFields"></div>'
      case 26:return grid(chooser('trTitle','Заголовок',['Телефон · Двор','Сервер · Утро']),chooser('trNote','Заметка',['Телефон · Без заметки','Сервер · После дождя']))+
        button('merge','Собрать копию')+'<p id="mergeResult"></p>'
      case 27:return hint('Вы потеряли локальные записи от 12 и 14 марта. На доверенном устройстве сеанс уже отозван.')+
        checks([['12','12 марта · есть на сервере'],['13','13 марта · есть на телефоне'],['14','14 марта · есть на сервере']],'restore')+
        button('recover','Вернуть выбранные')+'<p id="recovered"></p>'
      case 28:return box('Offline · файл на устройстве'+hint('↓ Ручной экспорт и импорт')+'Hub · локальная копия'+hint('↕ Явная синхронизация')+'Сервер · переданные записи и файлы')
      case 29:return box('Учебная копия · 12 треков, 5 вложений'+hint('Проверяйте восстановленную копию в отдельном временном контейнере. Рабочую БД оставьте без изменений.'))+
        chooser('trRestore','Лог восстановления',['12 треков, 4 файла','12 треков, 5 файлов, 1 ошибка сверки','12 треков, 5 файлов, ошибок нет'])+
        button('verifyCopy','Сверить с описью')+'<p id="copyResult"></p>'
      case 30:return box('HTTP 409 · серверная запись обновилась'+hint('Подготовьте новую копию, сравнив заголовок и заметку.')+button('conflict','Перейти к конфликту'))
      case 31:return slider('Качество JPEG, %',5,90,5,20)
      case 34:return box('<b>Учебный блок C08</b>'+hint('Поля пакета')+tag('frame_rate')+tag('exposure_us')+tag('sensor_gain'))
      case 35:return box('<b>Учебный блок G11</b>'+hint('Поля пакета')+tag('pitch_deg')+tag('roll_deg')+tag('axis_limits'))
      case 32:return box('DJI SDK 4 · BUNDLE_NOT_MATCH'+hint('Ключ создан для app.skyshelf.v5, установлен app.skyshelf.v4.'))
      case 33:return box('ENOSPC · доступно 80 МБ, для распаковки требуется 120 МБ')
      default:return ''
    }
  }
  const svg=(label,body,width=300,height=96)=>'<svg role="img" aria-label="'+esc(label)+'" viewBox="0 0 '+width+' '+height+'">'+body+'</svg>'
  const text=(x,y,t)=>'<text x="'+x+'" y="'+y+'">'+esc(t)+'</text>'
  const dot=(x,y,color='#006857')=>'<circle cx="'+x+'" cy="'+y+'" r="4" fill="'+color+'"/>'
  const line=(x,y,right,bottom,color='#527678')=>'<path stroke-width="2" stroke="'+color+'" d="M'+x+' '+y+'L'+right+' '+bottom+'"/>'
  function diagram(n,value){
    if(n===6)return box('twice('+value+') → '+(2*value)+'<br>reading('+value+') → '+(2*value+1))
    if(n===14){
      const status=pages(value*1024)
      return svg('Две сетки страниц и выбранная граница',status.map((s,j)=>{
        const y=26+42*j,x=12+value*8.5
        let body=text(10,y-10,(s.bytes/1024)+' КиБ · '+(s.ok?'совпадает':'до границы '+s.next+' байт'))+line(12,y,284,y)
        for(let i=0;i<=32768;i+=s.bytes)body+=line(12+8.5*i/1024,y-4,12+8.5*i/1024,y+4)
        return body+dot(x,y,s.ok?'#007156':'#ba4614')
      }).join('')+text(12,91,'Смещение '+value*1024+' байт'))+hint('Рассматриваем только положение одного сегмента. Для совместимости APK нужны дополнительные проверки.')
    }
    if(n===20)return svg('Синхронизация хлопка',text(12,16,'Журнал · 5 с')+line(12,28,288,28)+dot(12+18*5,28)+
      text(12,57,'Видео · '+(8+value)+' с')+line(12,70,288,70)+dot(12+18*(8+value),70,'#b24a19'))+
      hint('Сдвиг '+value+' с · '+(value===-3?'метки совпали':'расхождение '+Math.abs(3+value)+' с'))
    if(n===22){
      const x=12+((value+360)-160)*6.9
      return svg('Участок карты вокруг 180°',text(8,17,'160° в.д.')+text(130,17,'180°')+text(235,17,'160° з.д.')+
        line(150,22,150,87,'#b24a19')+line(12,47,288,47,'#8eabab')+line(143,47,x,47,'#006857')+
        dot(143,47)+dot(x,47)+text(92,39,'179°')+text(Math.min(x,246),72,value+'°'))+
        hint('Масштаб по долготе · короткая дуга '+Math.abs(arc(179,value))+'°, прямое вычитание даёт '+Math.abs(value-179)+'°')
    }
    if(n===23){
      const points=sampling(value)
      return svg('Метки выборки и событие длительностью 50 мс',text(10,17,'Событие 200–250 мс')+
        '<path d="M12 55 H67 V27 H81 V55 H288" fill="none" stroke="#ae4416" stroke-width="2"/>'+
        points.map(s=>dot(12+s.ms*.276,s.hit?27:55)).join('')+text(8,80,'0')+text(236,80,'1000 мс'))+
        hint('Период '+value+' мс · '+(points.some(p=>p.hit)?'событие попало в выборку':'отсчёты пропустили событие'))
    }
    if(n===24){
      const start=keyframe(value)
      return svg('Предыдущий ключевой кадр',text(12,16,'Точка обрезки · '+value+' с')+
        line(12,46,288,46)+line(12+value*46,25,12+value*46,58,'#b24a19')+
        [0,2,4,6].map(t=>dot(12+t*46,46,t===start?'#bf3c00':'#006857')+text(8+t*46,74,t)).join(''))+
        hint('Копия от '+start+' с · в начале добавится '+(value-start)+' с')
    }
    return ''
  }
  // Generate a local chart once per exercise. Decode both JPEGs before enlarging the same fragment.
  function sampleCanvas(){
    const c=document.createElement('canvas')
    c.width=288;c.height=160
    const ctx=c.getContext('2d')
    const fill=ctx.createLinearGradient(0,0,288,120)
    fill.addColorStop(0,'#eaebe4');fill.addColorStop(.6,'#0b675d');fill.addColorStop(1,'#132337')
    ctx.fillStyle=fill;ctx.fillRect(0,0,c.width,c.height)
    for(let i=0;i<125;i++){
      ctx.fillStyle=['#ef701e','#142531','#f1f8ee','#026453'][i%4]
      ctx.fillRect(2*i,12+(i%5),1,86)
    }
    ctx.fillStyle='white';ctx.font='bold 11px sans-serif';ctx.fillText('A2  B3   017 / 219',104,73)
    ctx.strokeStyle='#ed7324';ctx.lineWidth=1;ctx.beginPath();ctx.arc(153,103,40,0,Math.PI*2);ctx.stroke()
    return c
  }
  async function jpegPanel(value){
    const panel=$id('trDraw'),input=sampleCanvas()
    panel.innerHTML=grid(...[95,value].map(q=>'<div><b>'+q+' %</b><canvas width="192" height="192" aria-label="Фрагмент JPEG '+q+' %"></canvas><small>Сжатие…</small></div>'))+
      hint('Один фрагмент, увеличение в 3 раза. Указан вес целого изображения 288 × 160 пикселей.')
    const targets=Array.from(panel.querySelectorAll('canvas'))
    await Promise.all(targets.map(async(out,i)=>{
      let url
      try{
        const blob=await new Promise(resolve=>input.toBlob(resolve,'image/jpeg',(i===0?95:value)/100))
        if(!blob||blob.type!=='image/jpeg')throw Error()
        url=URL.createObjectURL(blob)
        const img=new Image()
        img.src=url
        await img.decode()
        const ctx=out.getContext('2d')
        ctx.imageSmoothingEnabled=false
        ctx.drawImage(img,104,44,64,64,0,0,192,192)
        out.nextElementSibling.textContent=blob.size.toLocaleString('ru-RU')+' Б'
      }catch(_){out.nextElementSibling.textContent='JPEG недоступен в этом браузере'}
      finally{if(url)URL.revokeObjectURL(url)}
    }))
  }
  function lab(n){
    const slider=$id('trSlider')
    if(slider){
      const update=()=>n===31?jpegPanel(+slider.value):$id('trDraw').innerHTML=diagram(n,+slider.value)
      slider.oninput=update
      update()
    }
    if(n===25)$id('reviewFields').onclick=()=>{
      const r=clean(Array.from(document.querySelectorAll('[data-redact]:checked'),el=>el.dataset.redact))
      $id('trFields').innerHTML='<pre>'+esc(JSON.stringify(r.copy,null,2))+'</pre>'+
        hint(r.private.length?'Остались личные поля · '+r.private.join(', '):r.missing.length?'Добавьте для сервиса · '+r.missing.join(', '):'Копия содержит только нужные поля')
    }
    if(n===26)$id('merge').onclick=()=>{
      const title=+$id('trTitle').value,note=+$id('trNote').value
      $id('mergeResult').textContent=(title?'Утро':'Двор')+' · '+(note?'После дождя':'Без заметки')+
        (title===0&&note===1?' · обе правки сохранены':' · одна или обе правки потеряны')
    }
    if(n===27)$id('recover').onclick=()=>{
      const selected=Array.from(document.querySelectorAll('[data-restore]:checked'),x=>+x.dataset.restore)
      $id('recovered').textContent=selected.includes(13)?'13 марта уже на телефоне. Снимите лишнюю отметку.':
        selected.length===2?'На телефоне записи за 12, 13 и 14 марта':'Осталось вернуть записей · '+(2-selected.length)
    }
    if(n===29)$id('verifyCopy').onclick=()=>{
      $id('copyResult').textContent=['Не хватает файла. Найдите полную копию.','Не совпала контрольная сумма. Оставьте восстановленный набор отдельно.','Опись совпала, файлы прошли сверку.'][+$id('trRestore').value]
    }
    if(n===30)$id('conflict').onclick=()=>openSet([26,30])
  }
  function quiz(){
    const n=track[pos],l=training.length?training[n]:lessons[n]
    const host=$id('lesson')
    $id('lessonList').innerHTML=track.map((id,i)=>{
      const item=training.length?training[id]:lessons[id]
      return '<option value="'+i+'" '+(pos===i?'selected':'')+'>'+(!training.length&&done.includes(id)?'✓ ':'')+(id+1)+' · '+esc(item[0])+'</option>'
    }).join('')
    if(!l){host.innerHTML='<p>В этой подборке пока нет заданий.</p>';return}
    const correct=Math.random()<.5?0:1
    host.innerHTML='<small>Задание '+(pos+1)+' из '+track.length+(training.length?' · ваш сценарий':'')+'</small>'+
      '<progress max="'+track.length+'" value="'+(pos+1)+'"></progress><h2>'+esc(l[0])+'</h2>'+
      (!training.length?'<div class="tr-lab">'+figure(n)+'</div>':'')+
      '<p>'+esc(l[1])+'</p><div class="answers">'+[0,1].map(i=>'<button data-answer="'+i+'">'+esc(l[i===correct?2:3])+'</button>').join('')+
      '</div><output aria-live="polite"></output><div class="actions"><button id="earlier" '+(pos===0?'disabled':'')+'>Назад</button>'+
      button('later',pos+1>=track.length?'В начало':'Дальше')+'</div>'
    if(!training.length)lab(n)
    const answers=Array.from(host.querySelectorAll('[data-answer]'))
    for(const b of answers)b.onclick=()=>{
      const ok=Number(b.dataset.answer)===correct
      host.querySelector('output').textContent=(ok?'Верно. ':'Попробуйте ещё раз. ')+l[4]
      for(const answer of answers){
        answer.setAttribute('aria-pressed',String(answer===b))
        answer.disabled=ok||answer===b
      }
      if(!training.length){
        recent=n
        if(ok){
          done=valid(done.concat(n))
          wrong=wrong.filter(x=>x!==n)
          const option=$id('lessonList').selectedOptions[0]
          if(!option.textContent.startsWith('✓'))option.textContent='✓ '+option.textContent
        }else{
          failures[n]=(failures[n]||0)+1
          wrong=valid(wrong.concat(n))
          done=done.filter(x=>x!==n)
          const option=$id('lessonList').selectedOptions[0]
          option.textContent=option.textContent.replace(/^✓ /,'')
        }
        persist();counts()
      }
    }
    $id('earlier').onclick=()=>{if(pos>0){pos--;quiz()}}
    $id('later').onclick=()=>{pos=(pos+1)%track.length;quiz()}
  }
  function openSet(list,index=0,custom=[]){
    track=list;pos=index;training=custom;quiz()
  }
  function stop(){
    clearInterval(timer);timer=null
    if($id('playSteps'))$id('playSteps').textContent='Воспроизвести'
  }
  function stepView(){
    const t=steps[at]
    const number=(v,unit)=>v==null?'—':v+' '+unit
    $id('event').innerHTML=hint('Событие '+(at+1)+' из '+steps.length+' · '+t.seconds+' с')+
      '<h3>'+esc(t.title)+'</h3>'+tag(t.signal?'Связь есть':'Нет связи')+
      grid(...[['Заряд',number(t.battery,'%')],['Напряжение',number(t.voltage,'В')],['Температура',number(t.temperature,'°C')]].map(([k,v])=>box(hint(k)+'<b>'+v+'</b>')))
    $id('prevStep').disabled=at===0
    $id('nextStep').disabled=at===steps.length-1
    $id('playSteps').disabled=steps.length===1
    if(at===steps.length-1)stop()
  }
  function jump(input){
    const value=normalize(input)
    const list=search(value)
    if(value==='sdk'&&list.includes(16))list.unshift(...list.splice(list.indexOf(16),1))
    openSet(list)
  }
  let pendingTopic=''
  document.addEventListener('click',ev=>{
    const item=ev.target.closest?.('[data-act=training]')
    if(item)pendingTopic=item.dataset.topic||''
  },true)
  new MutationObserver(()=>{if($id('training').hidden)stop()}).observe($id('training'),{attributes:true,attributeFilter:['hidden']})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  window.trainingView=()=>{
    stop()
    const state=read(key,{})||{}
    done=valid(state.done);wrong=valid(state.wrong);saved=valid(state.saved)
    recent=ids.includes(state.recent)?state.recent:0
    failures={}
    for(const n of ids)if(Number.isSafeInteger(state.failures?.[n])&&state.failures[n]>0)failures[n]=state.failures[n]
    at=0;steps=events
    const el=$id('training')
    const device=!!document.querySelector('main #home')
    el.innerHTML='<div class="row"><h1>Практикум</h1>'+(device?'<button data-act="home">Выйти</button>':tag('Без сети'))+'</div>'+
      '<p>Учебные данные. Упражнения выполняются локально без команд устройству.</p>'+
      '<div class="panel"><label>Поиск урока или ошибки<input id="lessonSearch" type="search" placeholder="409, CSV, версия"></label>'+
      '<div class="actions">'+button('allLessons','Все')+button('pilot','Пилот')+button('dev','Разработчик')+button('tryAgain','Повторить')+button('diagnose','Ошибки')+'</div>'+
      '<small id="learned"></small><small id="repeated"></small>'+
      '<label>Упражнение<select id="lessonList"></select></label><div id="lesson"></div></div>'+
      '<details class="panel"><summary>Тренировка обращения в поддержку</summary>'+
      '<p>Учебный аппарат A3, версия 1.11.20. При проверке пакета не хватило места. Составьте заявку без личных данных.</p>'+
      ticket.map(([k,a,b],i)=>'<label>'+k+'<select data-ticket="'+i+'"><option value="">Выбрать</option><option>'+a+'</option><option>'+b+'</option></select></label>').join('')+
      button('ticket','Проверить заявку')+'<output id="ticketResult"></output></details>'+
      '<details class="panel"><summary>Мой набор занятий</summary><p>Выберите упражнения. В наборе сохраняется порядок списка. Скопируйте подготовленный JSON для группы.</p>'+
      lessons.map((l,i)=>'<label><input type="checkbox" data-course="'+i+'" '+(saved.includes(i)?'checked':'')+'> '+(i+1)+'. '+esc(l[0])+'</label>').join('')+
      button('course','Сохранить и открыть')+'<label>Данные набора<textarea id="courseJson" rows="3" readonly></textarea></label>'+
      '<p>Вставьте массив карточек, набор преподавателя или сценарий версии 1. Поля карточки идут в порядке «тема, вопрос, правильный ответ, второй вариант, объяснение».</p>'+
      '<label>Открыть JSON с устройства<input type="file" id="scenarioFile" accept="application/json,.json"></label>'+
      '<label>Сценарий JSON<textarea id="custom" maxlength="65536" rows="5">'+esc(JSON.stringify({version:1,lessons:[lessons[0]],events:events.slice(0,3)},null,2))+'</textarea></label>'+
      button('runCustom','Проверить и запустить')+'<output id="customError"></output></details>'+
      '<details class="panel" id="timelineLesson"><summary>Пошаговый разбор событий</summary><p>Один шаг в секунду, независимо от интервалов записи.</p>'+
      '<div id="event" aria-live="polite"></div><div class="actions">'+button('prevStep','Назад')+button('playSteps','Воспроизвести')+button('nextStep','Далее')+'</div></details>'+
      '<details class="panel"><summary>Сброс учебных данных</summary><p>Журналы, настройки и избранное сохранятся.</p>'+
      button('resetLearn','Очистить прогресс и подборку')+'<div id="resetPrompt" hidden>'+button('confirmLearn','Да, сбросить')+button('keepLearn','Отмена')+'</div></details>'
    function pick(list){$id('lessonSearch').value='';openSet(list)}
    $id('allLessons').onclick=()=>pick(ids)
    $id('pilot').onclick=()=>pick(roleLists.pilot)
    $id('dev').onclick=()=>pick(roleLists.dev)
    $id('tryAgain').onclick=()=>pick(repeatSet())
    $id('diagnose').onclick=()=>pick([32,33,30])
    $id('lessonList').onchange=ev=>{pos=Number(ev.target.value);quiz()}
    $id('lessonSearch').oninput=ev=>jump(ev.target.value)
    $id('ticket').onclick=()=>{
      const fields=[...el.querySelectorAll('[data-ticket]')]
      $id('ticketResult').textContent=fields.every((f,i)=>f.value===ticket[i][1])?'Готово · '+fields.map(f=>f.value).join(' / '):'Сверьте все три поля с условием.'
    }
    const updateCourse=()=>{$id('courseJson').value=saved.length?JSON.stringify({version:1,course:saved}):''}
    $id('course').onclick=()=>{
      const items=[...el.querySelectorAll('[data-course]:checked')].map(v=>Number(v.dataset.course))
      if(!items.length){$id('customError').textContent='Отметьте хотя бы одно задание.';return}
      saved=items;persist();counts();updateCourse();pick(saved);$id('lesson').scrollIntoView({block:'center'})
    }
    const run=()=>{
      try{
        const data=parse($id('custom').value)
        if(data.cards.length||data.course.length)$id('lessonSearch').value=''
        if(data.cards.length)openSet(data.cards.map((_,i)=>i),0,data.cards)
        else if(data.course.length)pick(data.course)
        stop()
        if(data.events.length){
          steps=data.events;at=0;stepView()
          $id('timelineLesson').open=true
        }
        $id('customError').textContent='Сценарий загружен.'
        $id(data.cards.length||data.course.length?'lesson':'timelineLesson').scrollIntoView({block:'center'})
      }catch(err){$id('customError').textContent=err.message}
    }
    $id('runCustom').onclick=run
    $id('scenarioFile').onchange=async ev=>{
      const input=ev.target,f=input.files[0]
      if(!f)return
      try{
        if(f.size>65536)throw Error()
        const text=await f.text()
        if(!input.isConnected||input.files[0]!==f)return
        $id('custom').value=text;run()
      }catch(_){if(input.isConnected)$id('customError').textContent='Не удалось открыть JSON. Лимит 64 КиБ.'}
      finally{input.value=''}
    }
    $id('prevStep').onclick=()=>{stop();if(at>0){at--;stepView()}}
    $id('nextStep').onclick=()=>{stop();if(at+1<steps.length){at++;stepView()}}
    $id('timelineLesson').ontoggle=()=>{if(!$id('timelineLesson').open)stop()}
    $id('playSteps').onclick=()=>{
      if(timer!==null){stop();return}
      if(at===steps.length-1){at=0;stepView()}
      $id('playSteps').textContent='Пауза'
      timer=setInterval(()=>{if(at<steps.length-1)at++;stepView()},1000)
    }
    $id('resetLearn').onclick=()=>{$id('resetPrompt').hidden=false}
    $id('keepLearn').onclick=()=>{$id('resetPrompt').hidden=true}
    $id('confirmLearn').onclick=()=>{
      try{localStorage.removeItem(key);volatile=false;window.trainingView()}
      catch(_){$id('learned').textContent='Не удалось сбросить данные в браузере.'}
    }
    updateCourse();counts();stepView()
    if(pendingTopic){$id('lessonSearch').value=pendingTopic;jump(pendingTopic);pendingTopic=''}
    else openSet(ids,recent)
  }
})()
