'use strict';
// Only UI labels are translated. Keep identifiers, form values, raw data and user text intact.
(() => {
  const words=new Map(`Обзор|Overview
Модели|Models
Сравнить матрицы камер|Compare camera sensors
Матрицы|Sensors
Размеры DJI|DJI dimensions
Данные публикации|Published dimensions
Расчёт по данным DJI|Calculated from DJI data
Расчёт по сторонним данным|Calculated from third-party data
Справочная оценка|Reference estimate
Оценка по родственной камере|Estimate from a related camera
Расхождение источников|Sources disagree
Данные расходятся|Sources disagree
Сетка кадра|Frame grid
Сетка фото|Photo grid
Сенсор|Sensor
Сенсор 4∶3|4∶3 sensor
Сетка детектора|Detector grid
Сетка одного модуля|Single-module grid
Сетка предыдущего поколения|Previous generation grid
Фокальная плоскость|Focal plane
Оценка по площади|Area-based estimate
Основная|Main
Широкоугольная|Wide
Телекамера|Telephoto
Средняя телекамера|Medium telephoto
Зум|Zoom
Камера с зумом|Zoom camera
Тепловизор|Thermal
Видимый свет|Visible
Видимый свет (RGB)|Visible (RGB)
Широкоугольный тепловизор|Wide thermal
Длиннофокусный тепловизор|Telephoto thermal
ИК|IR
Зелёный|Green
Красный|Red
Красный край|Red edge
Синий|Blue
Ближний ИК|Near IR
Штатное разрешение|Native resolution
Фото из исследования|Photo from study
максимальная область|Maximum area
Панорама 8K|8K panorama
Площади по указанным размерам равны|Areas are equal for these dimensions
Области A и B в одном масштабе|Areas A and B at the same scale
Сменный подвес. В справочнике матриц выберите установленную камеру Zenmuse.|Interchangeable gimbal. Select the mounted Zenmuse camera.
Стабилизатор. Размер определяет выбранная камера смартфона.|Gimbal. Sensor size depends on the phone camera.
Комплект управления и передачи видео без собственной съёмочной камеры.|Control and video link kit without a recording camera.
Размеры не подтверждены|Unverified dimensions
Журнал|Log
Медиа|Media
Версии|Releases
Сервер|Hub
Автономно|Offline
На связи|Connected
⌕ Поиск и инструменты|⌕ Search and tools
МОЁ УСТРОЙСТВО|MY AIRCRAFT
Сменить ⇄|Change ⇄
Моя техника|My gear
Прошивки DJI|DJI firmware
Практикум|Training
Посмотреть демо|View demo
Перед вылетом|Before flight
Сбросить|Reset
Проверьте корпус и пропеллеры|Check the airframe and propellers
Снимите фиксатор подвеса|Remove the gimbal guard
Проверьте батарею и карту памяти|Check the battery and memory card
Проверьте погоду и разрешения на полёт|Check weather and permission to fly
Сверьте точку возврата в штатном приложении|Confirm the home point in the official app
Совместимость|Compatibility
Что такое MSDK?|What is MSDK?
SDK — набор средств разработки. MSDK — его мобильная версия. Для связи с устройством требуются подходящая сборка, ключ и поддерживаемый пульт.|MSDK is the mobile software development kit. Connection requires a compatible app variant, key and controller.
Источник DJI|DJI source
Без подключения к дрону|Aircraft not connected
Телеметрия, камера и подвес требуют совместимой сборки с ключом DJI.|Telemetry, camera and gimbal require a compatible build with a DJI key.
Как подключиться|How to connect
SDK не подтверждён|SDK unconfirmed
Подключить пульт|Connect controller
Видео с камеры|Live camera
Данные устройства|Device data
Озвучить сводку|Read summary
Фото|Photo
Запись|Record
Стоп|Stop
Записать телеметрию|Record telemetry
Завершить журнал|End recording
Скорость|Speed
Курс|Heading
Камера|Camera
Подвес|Gimbal
Спутники|Satellites
АКБ, %|Battery, %
Батарея, В|Battery, V
Подвес, °|Gimbal, °
Нагрев, °C|Temperature, °C
В воздухе|Airborne
На земле|On the ground
Моторы включены|Motors on
Моторы выключены|Motors off
Координаты недоступны|Coordinates unavailable
Для этой сборки не задан ключ DJI|No DJI key configured for this build
Автономный режим · для DJI при страницах 16 КБ нужен Android 16 или новее|Offline mode · DJI on 16 KiB pages requires Android 16 or later
Модель, камера или приложение|Aircraft, camera or app
Только в справочнике камер|Only in the camera catalog
Подключено другое устройство|Another device is connected
Вне каталога|Not in catalog
Модель не определена|Unknown model
Ввести свой замер|Enter measurements
Вернуть оценку|Restore estimate
Модель или камера|Model or camera
Камера и режим|Camera and mode
Выберите камеру|Select a camera
Свой замер, от 0,01 до 100 мм|Measurements from 0.01 to 100 mm
Ширина|Width
Высота|Height
мм|mm
Введите число от 0,01 до 100 мм, до 6 знаков после запятой.|Enter a number from 0.01 to 100 mm with up to 6 decimal places.
Ручные значения действуют до смены камеры и не сохраняются.|Measurements are temporary and reset when you switch cameras.
Для сравнения площадей нужны обе пары размеров в миллиметрах.|Provide both sizes in millimeters to compare areas.
Нет размеров в мм|No dimensions in mm
Поиск модели|Find a model
Все|All
★ Мои|★ Favorites
Без SDK|No SDK
Сравнить|Compare
Выберите две модели|Choose two models
Закрыть сравнение|Close comparison
Убрать|Remove
К обзору|Overview
Выбрать|Select
Очистить|Clear
Ничего не найдено. Измените фильтр или запрос.|No results. Change your search or filters.
Выбрать фото и видео|Choose photos and videos
До 12 файлов с телефона. Оригиналы остаются без изменений.|Select up to 12 files. Originals remain unchanged.
Свет|Brightness
Контраст|Contrast
Насыщенность|Saturation
Повернуть ↻|Rotate ↻
Сохранить JPEG|Save JPEG
До 2560 px по длинной стороне. Копия без исходных EXIF.|Up to 2560 px on the long edge. Original EXIF is omitted.
Папка медиа|Media folder
Проверяем доступ…|Checking access…
Выбрать папку|Choose folder
Сменить папку|Change folder
Выбрать заново|Choose again
Забыть папку|Forget folder
Папка не задана. Можно выбирать отдельные файлы.|No folder set. Individual files can still be selected.
Android запомнит доступ на чтение для этой установки на устройстве. Файлы выбираются отдельно.|Android remembers read access for this installation. You still choose individual files.
Открыть CSV, GPX, JSON или NMEA|Open CSV, GPX, JSON or NMEA
Учебный пример|Sample flight
Можно выбрать до 12 файлов сразу. Проверьте каждый перед сохранением.|Select up to 12 files. Review each before saving.
Архив и корзина на устройстве|Local archive and trash
Добавить выезд вручную|Log a trip manually
Название|Name
Местное время|Local time
Заметка|Note
Добавить без датчиков|Add without sensors
Поиск и сводка|Search and summary
Поиск по тексту|Text search
Проект|Project
Выгрузить выбранные записи|Export selected logs
В корзину все незакреплённые|Move all unpinned logs to trash
Сохранить изменения|Save changes
Перенести в архив|Archive
Незавершённая запись|Unfinished log
Повреждённый черновик|Damaged draft
Сохранить|Save
Выгрузить CSV|Export CSV
Пуск|Play
Пауза|Pause
Перейти|Go to
Отсюда|From here
Досюда|To here
Создать копию участка|Copy segment
Участок CSV|Segment CSV
Маршрут|Route
Карта|Map
Дистанция|Distance
Высота|Altitude
Время|Time
Широта|Latitude
Долгота|Longitude
Контроль|Check point
Рассчитать границы|Calculate bounds
Следующий фрагмент|Next tile
Лаборатория прошивок|Firmware lab
Версии DJI|DJI releases
Проверить файл Phantom 3|Check a Phantom 3 file
Сравнить SHA-256 архива ZIP или файла BIN с известными версиями Advanced и Professional. До 256 МБ.|Compare the SHA-256 of a ZIP or BIN against known Advanced and Professional releases. Up to 256 MB.
Выбрать файл|Choose file
Архив обновлений|Release archive
Поиск в архиве|Search archive
Например, Mavic 3|For example, Mavic 3
Выберите продукт|Choose product
Выберите устройство|Choose device
Загрузки DJI|DJI downloads
Локальный снимок архива. Перед обновлением проверьте текущую версию на сайте DJI.|Local snapshot. Confirm the current version on the DJI website before updating.
Модули|Modules
Сверка|Verification
Выпуски|Releases
Комплект|Kit
Опыты|Experiments
Архив|Archive
Проверить файл|Check file
Выпуски этой модели|Releases for this model
Документы|Documents
Сравнение|Comparison
Подключение|Connection
Батареи|Batteries
Телеметрия|Telemetry
Обслуживание|Maintenance
Осмотр|Inspection
Сервис|Service
Склад|Inventory
Без сети|Offline
Уроки|Lessons
Начать|Start
Повторить|Repeat
Далее|Next
Назад|Back
Завершить|Finish
Проверить|Check
Инструменты|Tools
Поиск по функциям|Find a feature
Например, копия или батарея|Try backup or battery
Звёздочка закрепляет до трёх действий на главной|Use the star to pin up to three actions on the home screen
Недавно открытые разделы|Recently opened
Какая сборка подойдёт|Choose a build
Нужна связь с дроном?|Connect to an aircraft?
Нужен личный сервер?|Use a private server?
Есть ключ DJI и интернет?|Have a DJI key and internet access?
Термины DJI|DJI glossary · Русский
Возможности сейчас|Current capabilities
доступно|available
не подтверждено|unconfirmed
Проверить телефон|Check phone
Отображение|Display
Тёмная тема|Dark theme
Высокая контрастность|High contrast
Крупный текст|Large text
Футы и мили в час для высоты, пути и скорости|Feet and miles per hour
Кнопки для перчаток|Glove-friendly controls
Кнопки слева|Left-handed controls
Возвращаться на последнюю вкладку|Return to last tab
Палитра графиков журнала|Chart colors
Обычная|Standard
Протанопия или дейтеранопия|Protanopia or deuteranopia
Тританопия|Tritanopia
Оттенки серого|Grayscale
Отменить изменение|Undo change
Выберите вкладку, которую хотите видеть первой|Choose the first tab
Печатная версия|Print version
Показ экрана|Presentation
Открыть демонстрацию|Open demo
Изолированный пример без доступа к журналам, координатам и серверу.|Isolated sample without access to your logs, coordinates or server.
Архив DJI|DJI archive
Техника|Equipment
Журнал и экспорт|Logs and export
Обработка фото и видео|Photo and video editing
Сведения о телефоне|Phone details
Синхронизация и восстановление|Sync and recovery
Копия для передачи|Share a copy
Совпадений нет. Попробуйте другое слово.|No results. Try a different word.
Сбросить поиск|Clear search
Мой сервер|My server
Подключение к SkyShelf|Connect to SkyShelf
Войдите в свой архив. В домашней сети можно работать без интернета.|Sign in to your archive. Your home network can work without internet access.
Адрес сервера|Server address
Имя пользователя|Username
Пароль|Password
Войти|Sign in
Открыть сайт и регистрацию|Open site and register
Используйте адрес HTTPS без пути. Нужен действующий сертификат сервера.|Use an HTTPS origin without a path. A valid server certificate is required.
Выйти|Sign out
Очередь полётов и автообновление только по Wi-Fi|Only sync flights and refresh over Wi-Fi
Очистить кеш WebView при выходе. Локальные записи останутся в профиле.|Clear WebView cache at logout. Local entries remain in this profile.
Открыть веб-панель|Open web console
Полёты|Flights
Маршруты|Routes
Файлы|Files
Отправить по расписанию|Schedule upload
Начать не ранее (местное время)|Start after (local time)
Только на зарядке|Only while charging
Проверить статус|Check status
Отменить задание|Cancel upload
Фото или видео|Photo or video
ZIP или BIN|ZIP or BIN
Скачать|Download
Выше|Move up
Сохранить очередь|Save queue
Объединить|Merge
Сохранить GPX|Save GPX
О приложении|About
Данные и доступ|Data and access
Очистить локальные данные|Clear local data
Данные и разрешения|Data and permissions
Разрешения приложения|App permissions
Защита приложения|App lock
Версия SDK|SDK version
Есть|Yes
Не требуется|Not required
Сборка|Build
Страницы памяти|Memory pages
Перед установкой другой сборки|Before installing a new build
У меня есть ключ этой сборки|I have a key for this build
Проверить APK без установки|Inspect APK without installing
Разобрать ошибку|Troubleshoot
История загрузки|Startup history
Открыть журнал для экспорта|Open logs to export
Условия запуска SDK|SDK startup requirements
Отмена|Cancel
Продолжить|Continue
Удалить|Delete
Открыть|Open
Закрыть|Close`.split('\n').map(s=>s.split('|')))
  const button=document.getElementById('language')
  let english=read('language','ru')==='en'
  const original=new WeakMap()
  const labels='button,h1,h2,h3,summary,label,.sensorCustom,.sensorCustom p,.sensorResult,.sensorResult b,.sensorResult text,.sensorCard,.sensorData b,.sensorData>div,.sensorData>p:first-child,#list .panel>p,option[value],.cap,.tag,#found,#checklist label,#details p,#live p,#live b,#comparison b,#hubLogin p,#hubLogin small,#media .panel>p,#edit small,#updates .panel>p,#updates .panel>b,#tracks>small,#desk small,#desk .panel>p'
  const skip='input,textarea,code,pre,[data-id-user],.filename,#album,#hubAccount,#model,[data-choice],#jarchive .filename'
  function translate(s){
    const cameraLabel=s.match(/^([AB] · )(.+)$/)
    if(cameraLabel&&words.has(cameraLabel[2]))return cameraLabel[1]+words.get(cameraLabel[2])
    return words.get(s)||s.replace(/^Найдено · (\d+)$/,'Found · $1').replace(/^Мои записи · (\d+)$/,'My logs · $1')
      .replace(/^Источники \((\d+)\)$/,'Sources ($1)')
      .replace(/^Открыть (DJI .+|SkyShelf SDK [45])$/,'Open $1')
      .replace(/^Загрузить (DJI .+) с сайта DJI$/,'Get $1 from DJI')
      .replace(/^Избранное, (.+)$/,'Favorite, $1').replace(/^Закрепить · (.+)$/,(_,name)=>'Pin · '+(words.get(name)||name))
  }
  window.skyLabel=s=>english?translate(s):s
  function cameraText(text){
    return text.split(' · ').map(part=>words.get(part)||part
      .replace(/^Картографическая RGB/,'Mapping RGB').replace(/^Модуль /,'Module ')
      .replace(/^Фото(?= |$)/,'Photo').replace(/^Видео(?= |$)/,'Video')
      .replace(/^Версия /,'Version ').replace(/^шаг /,'pitch ')
      .replace('Есть ручные данные.','Manual measurements used.')
      .replace('Сравнение по оценке.','Includes estimates.')
      .replace('Отношение площадей','Area ratio')
      .replace(' мкм',' µm').replace(' мм',' mm').replace(' нм',' nm')
      .replace(' к/с',' fps').replace(' Мп',' MP').replace(' пикс.',' px')).join(' · ')
  }
  function render(node){
    if(!node.isConnected)return
    if(node.nodeType===3){
      const el=node.parentElement
      if(!el?.matches(labels)||el.closest(skip)||el.querySelector('input[data-choice],input[id^=jzip]'))return
      const cached=original.get(node)
      if(cached?.en===node.data){
        if(!english){node.data=cached.ru;original.delete(node)}
        return
      }
      if(!english)return
      const ru=node.data
      const en=ru.replace(ru.trim(),()=>{
        const text=translate(ru.trim())
        return el.closest('#sensorView')?cameraText(text):text
      })
      if(en!==ru){original.set(node,{ru,en});node.data=en}
      return
    }
    if(node.nodeType!==1)return
    for(const attr of ['placeholder','title','aria-label','alt']){
      const a=node.getAttributeNode(attr)
      if(!a)continue
      const cached=original.get(a)
      if(cached?.en===a.value){
        if(!english){a.value=cached.ru;original.delete(a)}
      }else if(english){
        const ru=a.value,en=translate(ru)
        if(ru!==en){original.set(a,{ru,en});a.value=en}
      }
    }
    for(const child of node.childNodes)render(child)
  }
  const observer=new MutationObserver(changes=>{
    for(const m of changes){
      if(m.type==='childList'){for(const item of m.addedNodes)render(item)}
      else render(m.target)
    }
  })
  function apply(){
    observer.disconnect()
    document.documentElement.lang=english?'en':'ru'
    button.textContent=english?'RU':'EN'
    button.setAttribute('aria-label',english?'Переключить на русский':'Switch to English')
    render(document.body)
    if(english)observer.observe(document.body,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['aria-label','placeholder','title']})
  }
  button.addEventListener('click',()=>{english=!english;store('language',english?'en':'ru');apply()})
  apply()
})()
