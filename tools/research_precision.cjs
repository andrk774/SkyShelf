// Read only the public arithmetic fixtures exported by the SkyShelf desk.
'use strict'
const fs = require('node:fs')
const lab = require('../app/src/main/assets/research.js')

// Default, minimum, maximum and input step in the same order as the lab controls.
const defs = {
  angle: [[350,-720,720,1],[8191,0,8191,1]],
  lens: [[4,0,255,1],[1,0,255,1],[26,0,255,1],[6.2,1,36,0.1],[12,1,36,0.1],[0.1,-0.5,0.5,0.01]],
  sensor: [[-14,-100,100,1],[25,0,100,1],[6000,0,30000,1],[0,-100,100,1],[0,-100,100,1],[0,-100,100,1]],
  threshold: [[2.3456,0,65.535,0.0001],[40,0,255,1],[40,-128,127,1]],
  card: [[2,0,20,1],[7,0,255,1]],
  raw: [[5,5,8,1],[0,0,5000,1],[16383,5001,65535,1],[1,0,4,0.25],[25,0,100,1],[3,2,6,1],[0.1,0,1,0.01],[8,0,18,1]]
}

function controls(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Нужен объект с параметрами опытов')
  for (const key of Object.keys(input)) {
    if (['empty', 'noCard', 'saturated'].includes(key)) {
      if (typeof input[key] !== 'boolean') throw Error('Для переключателя нужно true или false')
    } else if (!Object.hasOwn(defs, key)) throw Error('Неизвестный опыт')
  }
  const values = {}
  for (const [name, limits] of Object.entries(defs)) {
    const data = Object.hasOwn(input, name) ? input[name] : limits.map(item => item[0])
    if (!Array.isArray(data) || data.length !== limits.length) throw Error('Проверьте число параметров '+name)
    values[name] = data.map((v,i) => {
      const [,lo,hi,step] = limits[i]
      const units=(v-lo)/step
      if (!Number.isFinite(v) || v<lo || v>hi || Math.abs(units-Math.round(units))>1e-7)
        throw Error('Нарушен шаг или диапазон в опыте '+name+', поле '+(i+1))
      return v
    })
  }
  return values
}

function calculate(input) {
  const p=controls(input), rows=[]
  const group = label => (what,result,step,limit) => rows.push([label,what,String(result),step,limit])
  const fmt = (value,digits) => value.toFixed(digits).replace('.',',')
  const show = (values,digits) => values.map(x=>fmt(x,digits)).join(' / ')
  const exact = 'Целые коды, без округления'
  const angle=group('Угол'), [deg,code]=p.angle
  angle('Нормализованный угол',lab.wrap(deg)+'°','1°','1° в учебной шкале')
  angle('Доля оборота до нормализации',fmt(code/8191,4),'1 код','Шаг 1/8191 оборота, округление до 0,0001')
  angle('Отсчёт '+code,fmt(lab.encoder(code),4)+' рад','1 код',
        'Квант 2π/8191 ≈ 0,00077 рад. Округление до 0,0001 рад, вычисление float32')

  const optics=group('Оптика'), [id,hi,lo,wa,wb,k]=p.lens, lens=lab.lens(id,hi,lo), focal=lens.value/100
  optics('ID '+id,lens.name,'1 код',exact)
  optics('Поле EFL',fmt(focal,2)+' мм','1 код','0,01 мм на код')
  optics('Коэффициент',fmt(lens.coefficient,2),'Выбор по ID','Табличная константа с двумя знаками. Единицы неизвестны')
  for (const [tag,width] of [['A',wa],['B',wb]]) {
    const step='Ширина 0,1 мм, EFL 0,01 мм'
    if (!focal) {
      optics('Поле зрения '+tag,'Нет расчёта',step,'EFL равен нулю')
      continue
    }
    // Monotone in width and inverse focal length. Round both ends OUTWARDS.
    const lower=Math.floor(lab.fov(width-0.05,focal+0.005)*10)/10
    const upper=Math.ceil(lab.fov(width+0.05,focal-0.005)*10)/10
    optics('Поле зрения '+tag,fmt(lab.fov(width,focal),1)+'°',step,
           'При ±½ шага входов расчёт даёт '+fmt(lower,1)+'…'+fmt(upper,1)+'°. Границы наружу до 0,1°')
  }
  optics('Сдвиг в углу',fmt(k*80,1)+' пикс.','Коэффициент 0,01','Шаг 0,8 пикс., вывод до 0,1 пикс.')

  const sensor=group('Датчик')
  const [offset,noise,outlier,...refs]=p.sensor
  const s=lab.spread(input.empty?[]:lab.readings(offset,noise,outlier),refs)
  if (s) {
    sensor('Средние X / Y / Z',show(s.avg,3),'1 отсчёт','Шаг среднего 1/150 отсчёта, округление до 0,001')
    sensor('X без выброса',fmt(s.avg[0]-outlier/150,3),'1 отсчёт','Шаг среднего 1/150 отсчёта, округление до 0,001')
    sensor('Медианы X / Y / Z',show(s.median,1),'1 отсчёт','При 150 отсчётах шаг медианы 0,5')
    sensor('К нулю и вниз',s.center.join(' / ')+' и '+s.avg.map(Math.floor).join(' / '),'1 отсчёт','Усечение или округление вниз до целого')
    sensor('С опорой X / Y / Z',show(s.corrected,4),'1 отсчёт','Шаг среднего после деления 1/(150 × 65,5). Вывод до 0,0001, float32')
    sensor('Суммы квадратов',s.totals.join(' / '),'1 отсчёт','Целые квадраты отсчётов')
    sensor('Разброс целый / float32',s.integer+' / '+s.float,'1 отсчёт','Оба итога усечены до целых. float32 может терять младшие разряды')
    sensor('Первое расхождение',s.first?'Шаг '+s.first.at+' · '+s.first.intSum+' / '+s.first.floatSum:'Нет','Одна тройка','Номер шага и целые значения накопителей')
  } else sensor('Окно пусто','Нет расчёта','1 отсчёт','Среднее не определено')

  const gate=group('Порог'), audio=lab.sound(...p.threshold)
  gate('Произведение ×1000',fmt(audio.scaled,1),'0,0001','Шаг 0,1. Перед усечением используется float32 без экранного округления')
  gate('Слово',audio.word,'0,0001','Усечение до целого, единица соответствует 0,001 на входе')
  gate('Пара выходов',audio.pair.join(' / '),'Качество и порог по 1',p.threshold[1]>p.threshold[2]?exact:'Служебные коды, измерения нет')

  const card=lab.simulateCard(!input.noCard,Array(p.card[0]).fill(1).concat(0),p.card[1])
  group('Карта')('Попытки и ответ',card.attempts+' · '+card.status,'Одна попытка','Целый счётчик, максимум 20. Время не измеряется')

  const raw=group('RAW')
  const [pattern,black,white,ev,percent,width,total,shift]=p.raw
  const frames=input.saturated?lab.rawSample.map(()=>[0,0,65535,65535]):lab.rawSample
  const result=lab.raw(frames,[0,ev,2*ev],pattern,black,white)
  raw('Средние кодов',show(result.avgs,1),'1 код','У среднего двух отсчётов шаг 0,5')
  raw('Значения после отсечки',result.inputs.join(' / '),'1 код','Округление вниз до целого')
  raw('Вес при '+percent+' %',fmt(lab.weight(percent/100),4),'1 процентный пункт','Безразмерная модель. Четыре знака для сравнения')
  raw('Базовые веса',show(result.base,4),'1 код','Расчётная функция, вывод до 0,0001')
  raw('Доли кадров',show(result.weights,4),'1 код','Округление до 0,0001. После него сумма может отличаться от 1')
  raw('Вклады в первый пиксель',show(result.contributions.map(c=>c[0]),5),'1 код и 0,25 EV','Вывод до 0,00001 до усечения')
  raw('Итоговые коды',result.pixels.join(' / '),'1 код','Диапазон 1…65534. Усечение, возможна разница в единицу от округления')
  const h=lab.histogram(frames.flat(),black,white)
  raw('Тёмные / светлые',h.dark+' / '+h.bright,'1 код','Целое число отсчётов')
  raw('Проверка суммы весов',lab.blend([total,0,0],[1,0,2]).fallback?'Резервный кадр':'Нормировка','0,01','Граница на 0,10 включительно')
  for (const f of lab.exposurePlot(ev,shift))
    raw('Яркость и RGB при '+fmt(f.ev,2)+' EV',[f.brightness,...f.rgb].join(' / '),'0,25 EV','Округление до целого кода от 0 до 255')
  raw('Сдвиг мишени',shift+' пикс.','1 пикс.','Целое число пикселей')
  const grid=Array.from({length:3},(_,y)=>Array.from({length:width},(_,x)=>lab.weight((y*width+x)/(width*3-1))))
  raw('Сетка после фильтра',lab.smooth(grid).map(row=>show(row,2)).join(' · '),'Один столбец','Значения модели до 0,01. При ширине 2 фильтр пропускается')
  return rows
}

try {
  const input=JSON.parse(fs.readFileSync(0,'utf8'))
  process.stdout.write(JSON.stringify(calculate(input)))
} catch (error) {
  console.error(error.message)
  process.exitCode=1
}
