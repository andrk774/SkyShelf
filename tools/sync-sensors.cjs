// Keep the standalone offline handbook usable as a single local file.
'use strict'
const fs=require('node:fs'),path=require('node:path')
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8').trimEnd()
const asset=ext=>read('app/src/main/assets/sensors.'+ext)
const target=path.resolve(__dirname,'../docs/hardware.html')
const html=fs.readFileSync(target,'utf8')
const block=/<!-- sensors:begin -->[\s\S]*?<!-- sensors:end -->/
if(!block.test(html))throw Error('Missing sensor block in docs/hardware.html')
const next=html.replace(block,()=>`<!-- sensors:begin -->
<style>
${asset('css')}
</style>
<script>
${asset('js')}
</script>
<!-- sensors:end -->`)
if(process.argv.includes('--check')){
  if(next!==html)throw Error('Run node tools/sync-sensors.cjs and commit docs/hardware.html')
}else fs.writeFileSync(target,next)
// The Markdown report remains readable on GitHub without downloading the HTML.
const data=require('../app/src/main/assets/sensors')
const rows=data.channels.slice().sort((a,b)=>a.model.localeCompare(b.model,'en',{numeric:true}))
const models=require('../app/src/main/assets/models.json')
const mainRows=rows.filter(r=>models.some(m=>m.name===r.model))
const count=list=>new Set(list.map(r=>r.model)).size
const missing=rows.filter(r=>!r.mm)
const approx=rows.filter(data.approximate).length
const direct=rows.length-missing.length-approx
const lines=[
  '# Матрицы камер DJI',
  '',
  'В Android откройте **Модели → Сравнить матрицы камер**. На компьютере скачайте [справочник](hardware.html) и откройте раздел «Матрицы камер». Выберите модель, объектив и режим для каждой стороны. Для сменного подвеса выберите саму камеру. Страница работает без интернета. Сеть нужна для перехода к источникам.',
  '',
  `Справочник охватывает ${count(rows)} моделей. Всего строк по каналам и режимам — ${rows.length}. Одна и та же камера может входить в разные комплекты. Из ${models.length} позиций [каталога приложения](../MODELS.md) у ${count(mainRows)} указаны съёмочные камеры. Ещё ${Object.keys(data.other).length} позиций относятся к платформам и устройствам без фиксированной камеры. Размеры или оценки есть для ${mainRows.filter(r=>r.mm).length} из ${mainRows.length} строк по моделям приложения. Датчики обзора для навигации не рассматриваются.`,
  '',
  `**${direct} строк** содержат размеры из спецификаций и публикаций. В **${approx}** строках есть оценка, ещё для **${missing.length}** строк по ${count(missing)} моделям [пары размеров пока нет](#где-ещё-нужны-данные). В опубликованных размерах отдельно учитываются режимы съёмки. У одной матрицы таких режимов может быть несколько.`,
  '',
  '| Основание | Строк |',
  '| --- | ---: |',
  ...Object.entries(data.labels).map(([key,title])=>`| ${title} | ${rows.filter(r=>r.kind===key).length} |`),
  '',
  '[Сверка 93 оценок и 16 пробелов](sensor-audit.md) содержит расчёты и ограничения по каждому режиму.',
  '',
  data.method,
  '',
  'Величины в публикациях относятся к конкретному аппарату или кадру из исследования. Для расчёта ширины и высоты число элементов по каждой оси умножается на шаг в микрометрах и делится на 1000. Для термокамер используется сетка детектора без программного увеличения разрешения. Если размеров нет, введите оба значения в миллиметрах. Для проверки оценки нажмите «Ввести свой замер». Смена камеры, режима или нажатие «Вернуть оценку» сбрасывает ручной ввод. Он не изменяет каталог.',
  '',
  'Справочные оценки взяты из базы для конкретного объектива или рассчитаны по указанной в ней площади и пропорциям кадра. Для оценок по родственной камере указано основание переноса. Если в карточке написано «Сенсор 4∶3», указан размер всего сенсора даже при выборе фото 16∶9. При неизвестной области считывания нельзя использовать эти размеры для измерений по снимку.',
  '',
  data.attribution+' [Условия лицензии]('+data.licence+').',
  '',
  '## Как читать сравнение',
  '',
  'У Mavic 3T две камеры видимого света дают разное число пикселей при одинаковых размерах сенсора. У Mavic 2 Zoom и Phantom 3 Professional кадры по 4000 × 3000, но в публикациях приведены разные размеры. Разницу в сотые доли миллиметра нельзя считать преимуществом без учёта точности исходных данных.',
  '',
  '## Как разобраны два расхождения',
  '',
  '**Phantom 3 Advanced.** В [разделе 2.2.3 первой работы](https://doi.org/10.3390/rs11030265) названа модель, во [второй работе](https://doi.org/10.3390/drones4030049) указана FC300S. Обе дают 6,16 × 4,62 мм. В [таблице 1 другой публикации](https://doi.org/10.53093/mephoj.1176847) размеры отличаются даже от оценки по указанному там шагу. В сравнении использована согласованная пара из первых двух работ.',
  '',
  '**Mavic 2 Enterprise Advanced.** Для видимого канала взят шаг IMX586 по данным Sony с оговоркой, что модуль определён сторонним обзором. При 8000 × 6000 и 0,8 мкм получается 6,4 × 4,8 мм и диагональ 8 мм. Прямоугольник 6,4 × 3,6 мм имеет другие пропорции. Диагональ полного кадра 36 × 24 мм, умноженная на 4,5 / 24, даёт около 8,11 мм. При пропорциях 4∶3 это объясняет вторую оценку 6,49 × 4,87 мм. Округлённый эквивалент фокусного расстояния не устанавливает точную границу сенсора. Источники приведены в строке камеры.',
  '',
  '## Размеры по моделям',
  '',
  '| Модель | Камера и режим | Формат | Кадр, пикс. | Размеры | Основание и источники |',
  '| --- | --- | --- | --- | --- | --- |'
]
for(const r of rows){
  const refs=r.sources.map((url,i)=>`[${i+1}](${url})`).join(' ')
  const pitch=r.pitch?' · '+String(r.pitch).replace('.',',')+' мкм':''
  lines.push(`| ${r.model.slice(4)} | ${r.channel} · ${r.mode} | ${r.format} | ${r.pixels||'—'} | ${data.size(r)} | ${data.basis(r)}${pitch} ${refs}${r.note?' · '+r.note:''} |`)
}
lines.push('','## Где ещё нужны данные','')
lines.push('Здесь перечислены каналы без числовой пары. Для них нужен документ на конкретный модуль с шириной и высотой активной области либо с шагом пикселя и сеткой считывания до обрезки, объединения и масштабирования. Во всех строках со знаком ≈ также нужна независимая проверка для точных измерений.','')
for(const model of new Set(missing.map(r=>r.model))){
  const gaps=missing.filter(r=>r.model===model).map(r=>r.channel+' ('+r.mode+')')
  lines.push(`- **${model}** · ${gaps.join(', ')}`)
}
lines.push('','## Устройства без фиксированной съёмочной камеры','')
for(const note of new Set(Object.values(data.other))){
  lines.push('- '+note+' '+Object.keys(data.other).filter(n=>data.other[n]===note).join(', ')+'.')
}
lines.push('','## Обновление справочника','',
  'Данные хранятся в [sensors.js](../app/src/main/assets/sensors.js). После проверки источников выполните `node tools/sync-sensors.cjs`, затем `node tests/sensors.cjs`. Проверка `node tools/sync-sensors.cjs --check` отслеживает расхождения между приложением, HTML и этой таблицей.','')
const report=path.resolve(__dirname,'../docs/cameras.md')
if(process.argv.includes('--check')){
  if(fs.readFileSync(report,'utf8')!==lines.join('\n'))throw Error('Run node tools/sync-sensors.cjs and commit docs/cameras.md')
}else fs.writeFileSync(report,lines.join('\n'))
