// One record per camera channel / capture mode. Keep the manufacturer's
// dimensions separate from published values and pitch-based calculations.
// Sync the offline copy with: node tools/sync-sensors.cjs
'use strict'
const SkySensors=(()=>{
  const dji='https://www.dji.com/'
  const support=slug=>dji+'support/product/'+slug
  const specs=slug=>dji+slug+'/specs'
  const enterprise=slug=>'https://enterprise.dji.com/'+slug+'/specs'
  const help=(id,cn=false)=>'https://support.dji.com/help/content?customId=0170000'+id+'&spaceId=17&'+(cn?'lang=zh-CN&re=CN':'lang=en&re=US')
  const article=id=>'https://pmc.ncbi.nlm.nih.gov/articles/PMC'+id+'/'
  const doi=id=>'https://doi.org/'+id
  const dc=slug=>'https://dronecompare.org/dji-'+slug+'/'
  const attribution='Для строк со ссылкой DroneCompare (dronecompare.org) использованы данные о шаге пикселя по лицензии CC BY 4.0. Размеры рассчитаны в SkyShelf.'
  const licence='https://creativecommons.org/licenses/by/4.0/'
  const labels={
    dji:'Размеры DJI', paper:'Данные публикации', grid:'Расчёт по данным DJI',
    estimate:'Оценка по стороннему источнику', disputed:'Расхождение источников', missing:'Размеры не подтверждены'
  }
  const channels=[],other={}
  const devices=new Map()
  // pixels is the output photograph or the native detector grid, never interpolated IR.
  function add(name,channel,format,pixels,source,info={},mode='Фото'){
    const model='DJI '+name
    const row={model,channel,format,pixels,mode,kind:'missing',...info}
    row.sources=[...new Set([source,...(info.refs||[])])]
    delete row.refs
    if(row.pitch){
      const [w,h]=pixels.split('×').map(Number)
      row.mm=[w,h].map(n=>Math.round(n*row.pitch*1000)/1e6)
    }
    if(!devices.has(model))devices.set(model,[])
    devices.get(model).push(row)
    channels.push(row)
  }
  const official=(w,h,...refs)=>({mm:[w,h],kind:'dji',refs})
  const paper=(w,h,...refs)=>({mm:[w,h],kind:'paper',refs})
  const grid=(pitch,...refs)=>({pitch,kind:'grid',refs})
  const estimate=(pitch,url)=>({pitch,kind:'estimate',refs:[url]})
  const thermal=(name,source,pitch=12,pixels='640×512',info=grid(pitch))=>
    add(name,'Тепловизор','ИК',pixels,source,info,'Штатное разрешение')
  const main='Основная',wide='Широкоугольная',medium='Средняя телекамера',tele='Телекамера'
  const small='1/2,3″',half='1/2″',large='1″',mft='4/3',inch13='1/1,3″',inch15='1/1,5″'
  const p12='4000×3000',p20='5472×3648',h20='5280×3956',p48='8064×6048',p50='8192×6144',p100='12288×8192'

  // Keep each optical path separate, including telephoto and stitched cameras.
  add('Mini 2',main,small,p12,support('mini-2'),paper(6.17,4.65,doi('10.31026/j.eng.2025.08.03')))
  for(const [name,slug] of [['Mini 2 SE','mini-2-se'],['Mini 4K','mini-4k'],['Mini SE','mini-se']]){
    add(name,main,small,p12,name==='Mini 4K'?specs('mini-2-se'):support(slug),estimate(1.55,dc(slug)))
  }
  add('Mavic Mini',main,small,p12,support('mavic-mini'),{
    ...paper(6.17,4.55,doi('10.3390/rs16224176'),doi('10.3390/jimaging7070118')),
    note:'Для снимка 4000 × 3000 из работы 2024 года. В публикации 2021 года указаны 6,48 × 4,86 мм. Сверьте режим и калибровку.'})
  add('Mini 3',main,inch13,p48,support('mini-3'),grid(1.197))
  add('Mini 3 Pro',main,inch13,p48,support('mini-3-pro'),{
    ...grid(1.197,doi('10.5194/isprs-archives-XLIX-B2-2026-1075-2026')),
    note:'В статье приведены округлённые размеры 9,65 × 7,2 мм. Здесь использован шаг из справки DJI.'})
  add('Mini 4 Pro',main,inch13,p48,support('mini-4-pro'),{
    ...estimate(1.2,dc('mini-4-pro')),refs:[dc('mini-4-pro'),dji+'mini-4-pro'],note:'Шаг 2,4 мкм после объединения четырёх пикселей не применим к снимку 48 Мп.'})
  add('Mini 4 Pro',main,inch13,'4032×3024',support('mini-4-pro'),paper(9.7,7.3,doi('10.3390/heritage7110290')),'Фото 12 Мп')
  add('Mini 5 Pro',main,large,p50,specs('mini-5-pro'),estimate(1.6,dc('mini-5-pro')))
  add('Spark','FC1102',small,'3968×2976',support('spark'),paper(6.17,4.56,article(9460411)))
  add('Mavic Air',main,small,'4056×3040',support('mavic-air'),estimate(1.5,doi('10.3390/drones4020013')))
  add('Mavic Air 2',main,half,'8000×6000',support('mavic-air-2'),paper(6.4,4.8,'https://arxiv.org/pdf/2303.02962#page=13'))
  add('Air 2S','FC3411',large,p20,support('air-2s'),paper(13.2,8.8,doi('10.5194/isprs-annals-XI-2-2026-553-2026')))
  for(const name of ['Air 3','Air 3S']){
    const slug=name==='Air 3'?'air-3':'air-3s'
    if(name==='Air 3')add(name,wide,inch13,p48,specs(slug),estimate(1.2,dc(slug)))
    else add(name,wide,large,p50,specs(slug),estimate(1.6,dc(slug)))
    add(name,medium,inch13,p48,specs(slug),estimate(1.2,dc(slug)))
  }
  add('Mavic Pro','FC220',small,p12,support('mavic'),paper(6.16,4.55,doi('10.3390/agriengineering7010017')))
  add('Mavic Pro Platinum',main,small,p12,dji+'mavic/info',estimate(1.55,dc('mavic-pro-platinum')))
  add('Mavic 2 Pro','Hasselblad L1D-20c',large,p20,support('mavic-2'),paper(13.2,8.8,article(12074269)))
  add('Mavic 2 Zoom','Зум',small,p12,support('mavic-2'),paper(6.17,4.55,doi('10.5194/isprs-archives-XLIII-B2-2020-399-2020')))
  for(const [name,slug] of [['Mavic 3','mavic-3'],['Mavic 3 Pro','mavic-3-pro']]){
    const source=support(slug)
    add(name,'Hasselblad L2D-20c',mft,h20,source,{...paper(17.3,13,article(12611857)),
      note:'Данные основной камеры Mavic 3 по обозначению модуля. У телекамер другие сенсоры.'})
    if(name==='Mavic 3 Pro')add(name,medium,inch13,p48,source,estimate(1.2,dc(slug)))
    add(name,tele,half,p12,source,estimate(1.6,dc(slug)))
  }
  add('Mavic 3 Classic','Hasselblad',mft,h20,support('mavic-3-classic'),estimate(3.3,dc('mavic-3-classic')))
  const m4=specs('mavic-4-pro')
  add('Mavic 4 Pro','Hasselblad',mft,p100,m4)
  add('Mavic 4 Pro',medium,inch13,p48,m4,estimate(1.2,dc('mavic-4-pro')))
  add('Mavic 4 Pro',tele,inch15,p50,m4,estimate(1,dc('mavic-4-pro')))
  add('O3 Air Unit',main,'1/1,7″','',support('o3-air-unit'),{},'Видео')
  for(const name of ['O4 Air Unit','O4 Wide Air Unit','O4 Air Unit Pro']){
    add(name,main,name.endsWith('Pro')?inch13:half,'3840×2880',specs('o4-air-unit'),{},'Видео 4K 4∶3')
  }
  add('FPV',main,small,'3840×2160',support('dji-fpv'),{
    ...grid(1.55),note:'Только кадр 16∶9 при условии считывания 1∶1. Полная площадь сенсора неизвестна.'},'Фото 16∶9')
  add('Avata',main,'1/1,7″',p12,support('avata'))
  add('Avata 2',main,inch13,p12,specs('avata-2'))
  for(const name of ['Neo','Neo 2']){
    const slug=name==='Neo'?'neo':'neo-2'
    add(name,main,half,p12,specs(slug),estimate(name==='Neo'?1.55:1.5,dc(slug)))
  }
  add('Flip',main,inch13,p48,specs('flip'),estimate(1.2,dc('flip')))
  add('Lito 1',main,half,'8000×6000',specs('lito-1'))
  add('Lito X1',main,inch13,p48,specs('lito-x1'),estimate(1.2,dc('lito-x1')))
  for(const [name,slug] of [['Avata 360','avata-360'],['Osmo 360','360'],['Osmo 360 II','360-2']]){
    for(const side of ['A','B'])add(name,'Модуль '+side,'1/1,1″','',specs(slug),{
      note:'Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы.'},'Панорама')
  }

  add('Phantom 3 Standard',main,small,p12,support('phantom-3-standard'),{
    ...estimate(1.624,doi('10.3390/rs12050876')),
    note:'Расчёт по шагу пикселя из раздела 3.2 статьи. Точные границы активной области не подтверждены.'
  })
  add('Phantom 3 Advanced','FC300S',small,p12,support('phantom-3-adv'),{
    kind:'disputed',refs:[doi('10.53093/mephoj.1176847')],
    note:'В таблице 1 указаны 6,317 × 4,738 мм. Для кадра 4000 × 3000 при указанном там же шаге 1,56 мкм получается 6,24 × 4,68 мм. Границы активной области не уточнены.'
  })
  add('Phantom 3 Professional','FC300X',small,p12,support('phantom-3-pro'),paper(6.16,4.62,article(6749681)))
  add('Phantom 3 4K',main,small,p12,'https://dl.djicdn.com/downloads/phantom_3_4k/20170711/Phantom_3_4K_User_Manual_EN.pdf#page=55')
  add('Phantom 3 SE',main,small,p12,'https://dl.djicdn.com/downloads/phantom_3/User%20Manual/Phantom_3_SE_User_Manual_v1.0_en.pdf#page=45')
  add('Phantom 4',main,small,p12,support('phantom-4'),paper(6.17,4.60,article(10384031)))
  add('Phantom 4 Advanced',main,large,p20,support('phantom-4-adv'),{
    ...paper(13.2,8.8,article(9803766)),
    note:'DJI подтверждает, что здесь установлена та же камера, что и на Phantom 4 Pro. Размеры приведены по статье о Phantom 4 Pro.'
  })
  add('Phantom 4 Pro',main,large,p20,support('phantom-4-pro'),paper(13.2,8.8,article(9803766)))
  add('Phantom 4 Pro V2.0',main,large,p20,support('phantom-4-pro-v2'),paper(13.2,8.8,article(11783052)))
  add('Phantom 4 RTK','Основная · FC6310R',large,p20,support('phantom-4-rtk'),paper(13.2,8.8,article(8662460)))

  const osmoPro=dji+'osmo-pro-and-raw'
  add('Inspire 1','Zenmuse X3',small,p12,support('inspire-1'),official(6.17,4.55,dji+'zenmuse-x3'))
  add('Zenmuse X3',main,small,p12,dji+'zenmuse-x3',official(6.17,4.55,support('inspire-1')))
  add('Osmo','Zenmuse X3 · FC350H',small,p12,support('osmo'),{
    ...official(6.17,4.55,dji+'zenmuse-x3',doi('10.24850/j-tyca-13-05-04')),
    note:'Размеры приведены по спецификации Zenmuse X3. Для версии FC350H DJI отдельно указывает только формат.'
  })
  add('Osmo+','X3 Zoom · FC350Z',small,p12,support('osmo-plus'))
  add('Osmo+','X3 Zoom · FC350Z',small,'3840×2160',support('osmo-plus'),
    paper(6.17,3.47,'https://vfxcamdb.com/dji-osmo-plus/'),'Видео 16∶9')
  for(const [camera,inspire,osmo] of [['X5','Inspire 1 Pro','Osmo Pro'],['X5R','Inspire 1 RAW','Osmo RAW']]){
    const name='Zenmuse '+camera,source=dji+'zenmuse-'+camera.toLowerCase()
    add(name,main,mft,'4608×3456',source,official(17.3,13,osmoPro))
    add(inspire,name,mft,'4608×3456',source,official(17.3,13))
    add(osmo,name,mft,'4608×3456',osmoPro,official(17.3,13,source))
  }
  add('Zenmuse X4S',main,large,p20,dji+'zenmuse-x4s',
    paper(13.2,8.8,doi('10.5194/isprs-archives-XLII-2-W13-531-2019')))
  add('Zenmuse X5S',main,mft,h20,support('zenmuse-x5s'),paper(17.3,13,doi('10.5194/isprs-archives-XLII-2-W13-531-2019')),'Фото 4∶3')
  add('Zenmuse X5S',main,mft,'5280×2970',support('zenmuse-x5s'),{
    ...paper(17.3,9.7,article(9460823)),note:'В статье приведены размеры области кадра 16∶9. Для полного кадра 4∶3 они неприменимы.'
  },'Фото 16∶9')
  add('Zenmuse X7',main,'Super 35','6016×4008',support('zenmuse-x7'),official(23.5,15.7))
  add('Zenmuse X7',main,'Super 35','',support('zenmuse-x7'),official(23.5,12.5),'Видео · максимальная область')
  add('Zenmuse Z3','Зум',small,p12,specs('zenmuse-z3'))
  add('Zenmuse Z30','Зум','1/2,8″','1920×1080','https://dl.djicdn.com/downloads/Z30/20190906/Z30_User_Manual_EN.pdf#page=14',estimate(2.9,doi('10.3390/rs14194954')))
  add('Inspire 3','Zenmuse X9-8K Air','Полный кадр','8192×5456',specs('inspire-3'),estimate(4.39,dc('inspire-3')))
  add('Ronin 4D','Zenmuse X9-6K','Полный кадр','6008×3168',support('ronin-4d'),official(35.7,18.8,dji+'ronin-4d'),'Видео 6K')
  add('Ronin 4D','Zenmuse X9-8K','Полный кадр','8192×4320',support('ronin-4d'),official(36,19,dji+'ronin-4d'),'Видео 8K')
  const ronin=dji+'ronin-4d'
  for(const [model,pixels,w,h,sw,sh] of [['X9-6K','5632×3168',33.5,18.8,22.8,12.8],['X9-8K','7680×4320',33.8,19,23.1,13]]){
    add('Ronin 4D','Zenmuse '+model,'Полный кадр',pixels,ronin,official(w,h),'Видео 16∶9')
    add('Ronin 4D','Zenmuse '+model,'Super 35','',ronin,official(sw,sh),'Видео 16∶9')
  }
  add('Ronin 4D','Zenmuse X9-6K','Полный кадр','6008×2512',ronin,official(35.7,14.9),'Видео 2,39∶1')
  add('Ronin 4D','Zenmuse X9-6K','Super 35','',ronin,official(24.3,10.2),'Видео 2,39∶1')
  add('Ronin 4D','Zenmuse X9-6K','Super 35','',dji+'ronin-4d',official(24.3,12.8),'Видео 17∶9')
  add('Ronin 4D','Zenmuse X9-8K','Super 35','',dji+'ronin-4d',official(24.5,13),'Видео 17∶9')

  // Промышленные дроны. Для тепловизоров указана исходная сетка детектора.
  const m2eSource=support('mavic-2-enterprise')
  const m2eaSource=support('mavic-2-enterprise-advanced')
  add('Mavic 2 Enterprise','Камера с зумом',small,p12,m2eSource)
  add('Mavic 2 Enterprise Dual','Видимый свет',small,'4056×3040',m2eSource,paper(6.17,4.55,doi('10.3390/drones6100277')))
  thermal('Mavic 2 Enterprise Dual',m2eSource,12,'160×120',{
    ...grid(12),note:'DJI увеличивает снимок до 640×480 или 640×360. Для расчёта взята сетка детектора 160×120.'
  })
  add('Mavic 2 Enterprise Advanced','Видимый свет',half,'8000×6000',m2eaSource,
    {kind:'disputed',refs:[article(10384031),doi('10.5194/isprs-archives-XLVI-5-W1-2022-251-2022')],
      note:'В первой работе указаны 6,4 × 3,6 мм для снимка 4∶3. Шаг пикселя из второй работы даёт около 6,49 × 4,87 мм. Область считывания не уточнена.'})
  thermal('Mavic 2 Enterprise Advanced',m2eaSource)

  const m3Enterprise=enterprise('mavic-3-enterprise')
  const m3Sensors=help('7368',true)
  add('Mavic 3E',wide,mft,h20,m3Enterprise,official(17.4,13,m3Sensors))
  add('Mavic 3E',tele,half,p12,m3Enterprise,official(6.4,4.8,m3Sensors))
  add('Mavic 3T',wide,half,'8000×6000',m3Enterprise,official(6.4,4.8,m3Sensors))
  add('Mavic 3T',tele,half,p12,m3Enterprise,official(6.4,4.8,m3Sensors))
  thermal('Mavic 3T',m3Enterprise,12,'640×512',official(7.68,6.144,m3Sensors))
  const m3taSpecs='https://enterprise.dji.com/fr/mobile/mavic-3-enterprise/specs'
  add('Mavic 3TA',wide,half,'8000×6000',m3taSpecs)
  add('Mavic 3TA',tele,half,p12,m3taSpecs)
  thermal('Mavic 3TA',m3taSpecs,8)

  const m3Multi='https://ag.dji.com/mavic-3-m/specs'
  add('Mavic 3M','Видимый свет (RGB)',mft,h20,m3Multi,official(17.4,13,m3Sensors))
  for(const band of ['Зелёный · 560 нм','Красный · 650 нм','Красный край · 730 нм','Ближний ИК · 860 нм']){
    add('Mavic 3M',band,'1/2,8″','2592×1944',m3Multi,official(5.2,3.9,m3Sensors))
  }
  for(const band of ['Видимый свет (RGB)','Синий · 450 нм','Зелёный · 560 нм','Красный · 650 нм',
    'Красный край · 730 нм','Ближний ИК · 840 нм']){
    add('P4 Multispectral',band,'1/2,9″','1600×1300',help('1205'),{
      ...official(4.96,3.72,help('1204')),
      note:'DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации.'
    })
  }

  const m30Specs=enterprise('matrice-30')
  for(const name of ['Matrice 30','Matrice 30T']){
    const pitchSource=dc(name==='Matrice 30'?'matrice-30':'matrice-30t')
    add(name,wide,half,p12,m30Specs,estimate(1.6,pitchSource))
    add(name,'Камера с зумом',half,'8000×6000',m30Specs,estimate(0.8,pitchSource))
  }
  thermal('Matrice 30T',m30Specs)

  const dock2Specs=enterprise('dock-2')
  const dock2Manual='https://dl.djicdn.com/downloads/DJI_Dock_2/User_Manual/20260312/DJI_Dock_2_user_manual_en.pdf#page=15'
  add('Matrice 3D',wide,mft,h20,dock2Specs,grid(3.3,dock2Manual))
  add('Matrice 3D',tele,half,p12,dock2Specs)
  add('Matrice 3TD',wide,'1/1,32″',p48,dock2Specs)
  add('Matrice 3TD',tele,half,p12,dock2Specs)
  thermal('Matrice 3TD',dock2Specs)

  const m4Comparison='https://enterprise-insights.dji.com/blog/dji-matrice-4-enterprise-efficiency-and-accuracy-comparison-zenmuse-p1'
  const dock3Cameras='https://enterprise.dji.com/dock-3'
  for(const name of ['Matrice 4E','Matrice 4T','Matrice 4D','Matrice 4TD']){
    const source=enterprise(name.endsWith('D')?'dock-3':'matrice-4-series')
    if(name.includes('4T')){
      add(name,wide,inch13,p48,source)
    }else{
      add(name,wide,mft,h20,source,name==='Matrice 4E'?grid(3.3,m4Comparison):{
        ...grid(3.3,m4Comparison,dock3Cameras),
        note:'DJI указывает, что серия 4D получила камеры серии 4. Для широкоугольной камеры 4D взят шаг пикселя 4E при одинаковом разрешении.'
      })
    }
    const pitchSource=dc('matrice-4-enterprise')
    add(name,medium,inch13,p48,source,name==='Matrice 4E'?estimate(1.22,pitchSource):{})
    add(name,tele,inch15,p50,source,name==='Matrice 4E'?estimate(1.07,pitchSource):{})
    if(name.includes('4T')) thermal(name,source)
  }
  add('Matrice 4T','Телекамера · 40 мм',inch15,'4096×3072',enterprise('matrice-4-series'),{
    ...paper(8.29,6.23,doi('10.58286/33964')),
    note:'В работе указан кадр 4096 × 3072. Переносить размеры на другие режимы без проверки нельзя.'
  },'Фото из исследования')
  for(const name of ['Matrice 5T','Matrice 5TD']){
    const source=enterprise(name==='Matrice 5T'?'matrice-5t':'dock-4')
    add(name,wide,'1/0,98″',p50,source)
    add(name,medium,'1/1,28″',p50,source)
    add(name,tele,inch15,p50,source)
    thermal(name,source,8,'1280×1024')
  }

  // Сменные полезные нагрузки Zenmuse.
  const p1Specs=enterprise('zenmuse-p1')
  add('Zenmuse P1',main,'Полный кадр','8192×5460',p1Specs,official(35.9,24))
  add('Zenmuse P1',main,'Полный кадр','3840×2160',p1Specs,{
    ...official(34,19),note:'DJI приводит максимальную область видеозаписи. Режим 4K доступен с объективом 35 мм.'
  },'Видео · максимальная область')

  const h20Specs=enterprise('zenmuse-h20-series')
  const h20Sensors=help('8067')
  const h20Thermal=official(7.68,6.144,h20Sensors)
  for(const name of ['Zenmuse H20','Zenmuse H20T']){
    add(name,wide,small,'4056×3040',h20Specs,official(6.29,4.71,h20Sensors))
    add(name,'Камера с зумом','1/1,7″','5184×3888',h20Specs,official(7.41,5.56,h20Sensors))
  }
  thermal('Zenmuse H20T',h20Specs,12,'640×512',h20Thermal)
  const h20nSpecs=enterprise('zenmuse-h20n')
  add('Zenmuse H20N',wide,'1/2,7″','1920×1080',h20nSpecs,official(5.76,3.24,h20Sensors))
  add('Zenmuse H20N','Камера с зумом','1/1,8″','2688×1512',h20nSpecs,official(7.79,4.38,h20Sensors))
  for(const channel of ['Широкоугольный тепловизор','Длиннофокусный тепловизор']){
    add('Zenmuse H20N',channel,'ИК','640×512',h20nSpecs,h20Thermal,'Штатное разрешение')
  }
  const h30Specs=enterprise('zenmuse-h30-series')
  for(const name of ['Zenmuse H30','Zenmuse H30T']){
    add(name,wide,inch13,p48,h30Specs)
    add(name,'Камера с зумом','1/1,8″','7328×5496',h30Specs)
  }
  add('Zenmuse H30T',wide,inch13,'4032×3024',h30Specs,estimate(2.4,doi('10.26240/heal.ntua.33781')),'Фото 12 Мп')
  thermal('Zenmuse H30T',h30Specs,12,'1280×1024')

  add('Zenmuse L1','Картографическая RGB',large,p20,support('zenmuse-l1'),official(13.13,8.76,help('3639',true)))
  add('Zenmuse L2','Картографическая RGB',mft,h20,enterprise('zenmuse-l2'),grid(3.3,'https://enterprise.dji.com/zenmuse-l2'))
  for(const number of [1,2]){
    add('Zenmuse L3','Картографическая RGB № '+number,mft,p100,enterprise('zenmuse-l3'))
  }
  for(const name of ['Zenmuse XT','Zenmuse XT2']){
    const source=name==='Zenmuse XT'?specs('zenmuse-xt'):support('zenmuse-xt2')
    for(const pixels of ['640×512','336×256']){
      add(name,'Тепловизор','ИК',pixels,source,grid(17),'Версия '+pixels)
    }
  }
  add('Zenmuse XT2','Видимый свет','1/1,7″','',support('zenmuse-xt2'),{},'Фото 12 Мп')
  add('Osmo Action',main,small,p12,support('osmo-action'),estimate(1.5345,doi('10.5194/isprs-archives-XLIII-B2-2020-63-2020')))
  add('Action 2',main,'1/1,7″',p12,support('dji-action-2'))
  add('Osmo Action 3',main,'1/1,7″',p12,support('osmo-action-3'))
  add('Osmo Action 4',main,inch13,'3648×2736',specs('osmo-action-4'))
  add('Osmo Action 5 Pro',main,inch13,'7296×5472',specs('osmo-action-5-pro'))
  add('Osmo Action 6',main,'1/1,1″','7168×5376',specs('osmo-action-6'))
  add('Osmo Nano',main,inch13,'6880×5160',specs('nano'))
  add('Osmo Pocket',main,small,p12,specs('osmo-pocket'))
  add('Pocket 2',main,'1/1,7″','9216×6912',specs('pocket-2'))
  add('Osmo Pocket 3',main,large,'3840×2160',specs('osmo-pocket-3'),{},'Фото 16∶9')
  add('Osmo Pocket 4',main,large,'7680×4320',specs('osmo-pocket-4'),{},'Фото 16∶9')
  add('Osmo Pocket 4P',wide,large,'7680×4320',specs('osmo-pocket-4p'),{},'Фото 16∶9')
  add('Osmo Pocket 4P',medium,'1/1,28″','',specs('osmo-pocket-4p'))

  // No fixed shooting sensor. Navigation and obstacle sensors are out of scope.
  for(const name of ['Inspire 2','Matrice 100','Matrice 200','Matrice 200 V2','Matrice 210','Matrice 210 V2',
    'Matrice 210 RTK','Matrice 210 RTK V2','Matrice 300 RTK','Matrice 350 RTK','Matrice 400','Matrice 600','Matrice 600 Pro']){
    other['DJI '+name]='Сменный подвес. В справочнике матриц выберите установленную камеру Zenmuse.'
  }
  for(const name of ['Osmo Mobile','Osmo Mobile 2'])other['DJI '+name]='Стабилизатор. Размер определяет выбранная камера смартфона.'
  for(const name of ['A2','A3','N3'])other['DJI Lightbridge 2 + '+name]='Комплект управления и передачи видео без собственной съёмочной камеры.'

  const rowsFor=name=>devices.get(name)||[]
  const number=(n,places=3)=>String(Number(n.toFixed(places))).replace('.',',')
  const areaText=n=>n<0.01?number(n,6):number(n,2)
  function size(row){
    if(!row.mm)return row.kind==='disputed'?'Данные расходятся':'Нет размеров в мм'
    const [w,h]=row.mm
    const value=n=>row.format===mft&&Number.isInteger(n)?n.toFixed(1).replace('.',','):number(n,row.pitch&&row.format!=='ИК'?2:3)
    return (row.pitch?'≈ ':'')+value(w)+' × '+value(h)+' мм'
  }
  const describe=row=>[row.channel,row.mode,row.format,row.pixels&&row.pixels.replace('×',' × ')+' пикс.'].filter(Boolean).join(' · ')
  function sourceLabel(url){
    const {hostname,pathname}=new URL(url)
    if(hostname==='doi.org')return 'DOI '+pathname.slice(1)
    if(hostname==='pmc.ncbi.nlm.nih.gov')return pathname.split('/')[2]
    if(hostname==='dronecompare.org')return 'DroneCompare'
    if(hostname==='arxiv.org')return 'arXiv · рис. 6'
    if(hostname==='vfxcamdb.com')return 'VFX Camera Database'
    if(hostname==='support.dji.com')return 'DJI · '+new URL(url).searchParams.get('customId')
    if(hostname==='dl.djicdn.com')return 'DJI · PDF'
    if(hostname==='enterprise-insights.dji.com')return 'DJI · исследование'
    return 'DJI · характеристики'
  }
  function detail(row,link){
    const pitch=row.pitch?' · шаг '+number(row.pitch,4)+' мкм':''
    const note=row.note||(!row.mm?'Для этой камеры проверенных размеров в миллиметрах нет.':'')
    return `<div class="sensorData"><p>${describe(row)}</p><b>${size(row)}</b>
      <div>${labels[row.kind]}${pitch}</div>${note?'<p>'+note+'</p>':''}
      <div class="sensorRefs">${row.sources.map(url=>link(url,sourceLabel(url))).join(' ')}</div></div>`
  }
  const method='Сравниваются указанные области съёмки. Знак ≈ означает расчёт по шагу квадратного пикселя и разрешению без пересчёта масштаба. Кадр может занимать часть матрицы. Дюймовый формат не определяет точную ширину и высоту. Для измерений по снимку нужна калибровка.'
  function metric(a,b){
    const area=([w,h])=>w*h
    const ratio=area(a)/area(b)
    const scale=Math.min(136/Math.max(a[0],b[0]),106/Math.max(a[1],b[1]))
    const rect=([w,h],cx,color)=>`<rect x="${cx-w*scale/2}" y="${58-h*scale/2}" width="${w*scale}" height="${h*scale}" rx="1" fill="${color}" fill-opacity=".32" stroke="${color}"/>`
    return `<svg viewBox="0 0 312 142" role="img" aria-label="Области A и B в одном масштабе">
      ${rect(a,78,'#5ef2cc')}${rect(b,234,'#ffd08c')}
      <g text-anchor="middle" fill="#fff" font-size="13"><text x="78" y="131">A · ${areaText(area(a))} мм²</text>
      <text x="234" y="131">B · ${areaText(area(b))} мм²</text></g></svg>
      <b>${Math.abs(ratio-1)<1e-10?'Площади по указанным размерам равны':(ratio>1?'Отношение площадей A / B':'Отношение площадей B / A')+' ≈ '+number(Math.max(ratio,1/ratio),3)}</b>`
  }
  function mount(root,link,initial=[]){
    const names=[...devices.keys()].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))
    const defaults=initial[0]==='DJI Mavic 3T'?['DJI Mavic 3T','DJI Mavic 3E']:['DJI Mavic 3E','DJI Mavic 3T']
    const selections=[]
    const options=items=>items.map((title,i)=>`<option value="${i}">${title}</option>`).join('')
    root.innerHTML=`<div class="sensorPair"></div><div class="sensorResult" role="status"></div>
      <p>${method}</p><p class="sensorCredit">${attribution} ${link(licence,'Лицензия CC BY 4.0')}</p>`
    const result=root.querySelector('.sensorResult')
    function render(){
      const mm=selections.map(s=>s.read())
      const manual=selections.some(s=>!s.current().mm)
      const approx=selections.some(s=>s.current().pitch)
      const note=(manual?'Есть ручные данные. ':'')+(approx?'Сравнение по оценке. ':'')
      result.innerHTML=mm.every(Boolean)?note+metric(...mm):'Для сравнения площадей нужны обе пары размеров в миллиметрах.'
    }
    for(const [i,letter] of ['A','B'].entries()){
      const section=document.createElement('div')
      section.innerHTML=`<label>${letter} · Модель или камера<select>${options(names.map(name=>name.slice(4)))}</select></label>
        <label>${letter} · Камера и режим<select></select></label><div class="sensorCard"></div>
        <div class="sensorCustom" hidden>Свой замер, от 0,01 до 100 мм
        <div><label>Ширина<input inputmode="decimal" maxlength="10" placeholder="мм"></label>
        <label>Высота<input inputmode="decimal" maxlength="10" placeholder="мм"></label></div>
        <p>Ручные значения действуют до смены камеры и не сохраняются.</p></div>`
      root.querySelector('.sensorPair').appendChild(section)
      const [device,mode]=section.querySelectorAll('select')
      const custom=section.querySelector('.sensorCustom')
      const inputs=[...section.querySelectorAll('input')]
      const group=()=>rowsFor(names[device.value])
      const current=()=>group()[mode.value]
      device.selectedIndex=names.indexOf(devices.has(initial[i])?initial[i]:defaults[i])
      function changeMode(){
        const row=current()
        section.querySelector('.sensorCard').innerHTML=detail(row,link)
        custom.hidden=!!row.mm
        inputs.forEach(input=>{input.value=''})
      }
      function changeDevice(){
        mode.innerHTML=options(group().map(r=>[r.channel,r.mode,r.format,r.pixels].filter(Boolean).join(' · ')))
        mode.disabled=group().length===1
        changeMode()
      }
      changeDevice()
      device.onchange=()=>{changeDevice();render()}
      mode.onchange=()=>{changeMode();render()}
      inputs.forEach(input=>{input.oninput=render})
      selections.push({current,read(){
        if(current().mm)return current().mm
        const values=inputs.map(input=>{
          const s=input.value.trim()
          return /^\d{1,3}([.,]\d{1,6})?$/.test(s)?Number(s.replace(',','.')):NaN
        })
        return values.every(n=>n>=0.01&&n<=100)?values:null
      }})
    }
    render()
  }
  return {channels,other,rowsFor,labels,size,detail,describe,method,attribution,licence,mount}
})()
if(typeof module==='object'&&module.exports)module.exports=SkySensors
