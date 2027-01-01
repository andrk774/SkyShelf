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
  const air=slug=>'https://www.airpixels.com/drones/dji-'+slug
  const x3Dimensions=dji+'fr/mobile/zenmuse-x3'
  const z3Sensor=dji+'media-center/announcements/dji-introduces-first-integrated-aerial-zoom-camera'
  const attribution='Для строк со ссылкой DroneCompare (dronecompare.org) использованы данные о шаге пикселя или площади сенсора по лицензии CC BY 4.0. Размеры рассчитаны в SkyShelf.'
  const licence='https://creativecommons.org/licenses/by/4.0/'
  const labels={
    dji:'Размеры DJI', paper:'Данные публикации', grid:'Расчёт по данным DJI',
    estimate:'Расчёт по сторонним данным', nominal:'Справочная оценка', related:'Оценка по родственной камере',
    disputed:'Расхождение источников', missing:'Размеры не подтверждены'
  }
  const channels=[],other={}
  const devices=new Map()
  // Keep the readout of each module separate from stitched or upscaled output.
  const approximate=row=>!!row.pitch||['nominal','related'].includes(row.kind)
  const basis=row=>[labels[row.kind],row.scope].filter(Boolean).join(' · ')
  function add(name,channel,format,pixels,source,info={},mode='Фото'){
    const model='DJI '+name
    const row={model,channel,format,pixels,mode,kind:'missing',...info}
    row.sources=[...new Set([source,...(info.refs||[])])]
    delete row.refs
    if(row.pitch){
      if(!row.scope)row.scope=format==='ИК'?'Сетка детектора':'Сетка кадра'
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
  const estimate=(pitch,...refs)=>({pitch,kind:'estimate',refs})
  const nominal=(w,h,slug,note='В базе Air Pixels указаны номинальные размеры. Метод измерения не приведён.')=>
    ({mm:[w,h],kind:'nominal',refs:[air(slug)],note})
  const related=(w,h,note,...refs)=>({mm:[w,h],kind:'related',note,refs})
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
  const wide50=slug=>({
    ...estimate(1.6,dc(slug)),
    note:'При шаге 1,6 мкм площадь сетки получается 128,85 мм². В той же базе DroneCompare указано 116 мм². Область считывания не подтверждена.'
  })
  add('Mini 5 Pro',main,large,p50,specs('mini-5-pro'),wide50('mini-5-pro'))
  add('Spark','FC1102',small,'3968×2976',support('spark'),paper(6.17,4.56,article(9460411)))
  add('Mavic Air',main,small,'4056×3040',support('mavic-air'),estimate(1.5,doi('10.3390/drones4020013')))
  add('Mavic Air 2',main,half,'8000×6000',support('mavic-air-2'),paper(6.4,4.8,'https://arxiv.org/pdf/2303.02962#page=13'))
  add('Air 2S','FC3411',large,p20,support('air-2s'),paper(13.2,8.8,doi('10.5194/isprs-annals-XI-2-2026-553-2026')))
  for(const name of ['Air 3','Air 3S']){
    const slug=name==='Air 3'?'air-3':'air-3s'
    if(name==='Air 3')add(name,wide,inch13,p48,specs(slug),estimate(1.2,dc(slug)))
    else add(name,wide,large,p50,specs(slug),wide50(slug))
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
  add('Mavic 4 Pro','Hasselblad',mft,p100,m4,{
    ...estimate(1.45,'https://www.techinsights.com/blog/dji-mavic-4-pro-main-camera-sensor-omnivision-100-mp-device-essentials-folder'),
    note:'TechInsights указала шаг пикселя после разборки основной камеры OmniVision. Оценка для кадра 100 Мп без масштабирования. Полные границы сенсора неизвестны.'
  })
  add('Mavic 4 Pro',medium,inch13,p48,m4,estimate(1.2,dc('mavic-4-pro')))
  add('Mavic 4 Pro',tele,inch15,p50,m4,{
    ...estimate(1,dc('mavic-4-pro')),
    note:'При шаге 1 мкм площадь сетки равна 50,33 мм². DroneCompare указывает 55 мм². Границы кадра неизвестны.'
  })
  add('O3 Air Unit',main,'1/1,7″','',support('o3-air-unit'),{
    ...related(7.6,5.7,'PCMag и Oscar Liang связывают модуль с Avata. Номинал взят из Air Pixels для Avata. Область видеозаписи O3 неизвестна.',
      'https://www.pcmag.com/news/diy-drones-get-an-upgrade-with-dji-o3-air-unit-camera',
      'https://oscarliang.com/dji-o3-air-unit/',air('avata')),scope:'Сенсор'
  },'Видео')
  for(const name of ['O4 Air Unit','O4 Wide Air Unit','O4 Air Unit Pro']){
    const pro=name.endsWith('Pro')
    add(name,main,pro?inch13:half,'3840×2880',specs('o4-air-unit'),pro?{
      ...related(9.6,7.2,'В обзоре PetaPixel указан тот же модуль, что у Avata 2. Размеры взяты из Air Pixels для Avata 2. Кроп записи 4K не измерен.',
        'https://petapixel.com/2025/01/13/djis-o4-air-unit-pro-for-fpv-drones-promises-much-better-image-quality/',air('avata-2')),scope:'Сенсор'
    }:{
      refs:['https://blog.dronetrader.com/dji-o4-air-unit/','https://oscarliang.com/dji-o4-wide-air-unit/'],
      note:'Для Standard и Wide отмечен общий сенсор. Размеры версии Pro к ним неприменимы. Для 4K нужен шаг пикселя с привязкой к области считывания.'
    },'Видео 4K 4∶3')
  }
  add('FPV',main,small,'3840×2160',support('dji-fpv'),{
    ...grid(1.55),note:'Только кадр 16∶9 при условии считывания 1∶1. Полная площадь сенсора неизвестна.'},'Фото 16∶9')
  add('Avata',main,'1/1,7″',p12,support('avata'),{
    ...nominal(7.6,5.7,'avata'),scope:'Сенсор',
    note:'Air Pixels приводит справочный размер сенсора. В FAQ DJI указан шаг Quad Bayer 1,6 мкм. Для выходного кадра 12 Мп соответствие 1∶1 не подтверждено.'
  })
  add('Avata 2',main,inch13,p12,specs('avata-2'),nominal(9.6,7.2,'avata-2'))
  for(const name of ['Neo','Neo 2']){
    const slug=name==='Neo'?'neo':'neo-2'
    add(name,main,half,p12,specs(slug),name==='Neo'?estimate(1.55,dc(slug)):{
      ...estimate(1.5,dc(slug)),
      note:'При шаге 1,5 мкм площадь сетки равна 27 мм². DroneCompare указывает 29 мм². Границы кадра неизвестны.'
    })
  }
  add('Flip',main,inch13,p48,specs('flip'),estimate(1.2,dc('flip')))
  const litoArea=29 // mm², rounded in DroneCompare. Assume a 4:3 active rectangle.
  add('Lito 1',main,half,'8000×6000',specs('lito-1'),{
    kind:'nominal',refs:[dc('lito-1')],mm:[Math.sqrt(litoArea*4/3),Math.sqrt(litoArea*3/4)],scope:'Оценка по площади',
    note:'DroneCompare приводит площадь 29 мм². Стороны рассчитаны при условии, что вся активная область имеет пропорции 4∶3, как фото 48 Мп. Шаг пикселя неизвестен.'
  })
  add('Lito X1',main,inch13,p48,specs('lito-x1'),estimate(1.2,dc('lito-x1')))
  for(const [name,slug] of [['Avata 360','avata-360'],['Osmo 360','360'],['Osmo 360 II','360-2']]){
    const known=slug!=='360-2'
    const info=known?{
      ...grid(2.4,slug==='360'?dji+'360':dji+'avata-360/faq'),scope:'Сетка одного модуля',
      note:'В режиме 8K для одного квадратного модуля указано 4000 пикселей по высоте. Шаг 2,4 мкм относится к видеорежиму. Размер сшитой панорамы в расчёте не используется.'
    }:{
      ...related(9.6,9.6,'ZOL сообщает о сохранении характеристик сенсоров Osmo 360. Для ориентира приведена сетка первого поколения при шаге 2,4 мкм. Число строк до сшивки у II поколения отдельно не подтверждено.',
        'https://dcdv.zol.com.cn/1231/12315677.html','https://www.techradar.com/cameras/360-cameras/dji-osmo-360-ii-review',dji+slug,dji+'360'),scope:'Сетка предыдущего поколения'
    }
    for(const side of ['A','B'])add(name,'Модуль '+side,'1/1,1″',known?'4000×4000':'',specs(slug),info,'Панорама 8K')
  }

  add('Phantom 3 Standard','FC300C',small,p12,support('phantom-3-standard'),{
    ...estimate(1.624,doi('10.3390/rs12050876'),doi('10.3390/land10070673'),'https://arxiv.org/pdf/2203.11447#page=4'),
    note:'Шаг из раздела 3.2 первой работы даёт 6,496 × 4,872 мм. В других работах указаны 6,17 × 4,56 и 6,17 × 4,55 мм. Точные границы активной области не подтверждены.'
  })
  add('Phantom 3 Advanced','FC300S',small,p12,support('phantom-3-adv'),{
    ...paper(6.16,4.62,doi('10.3390/rs11030265'),doi('10.3390/drones4030049'),doi('10.53093/mephoj.1176847')),
    note:'Первые две работы дают одинаковые размеры для Phantom 3 Advanced и FC300S. В третьей работе таблица 1 указывает 6,317 × 4,738 мм, а её шаг 1,56 мкм даёт 6,24 × 4,68 мм. Эти значения исключены из сравнения.'
  })
  add('Phantom 3 Professional','FC300X',small,p12,support('phantom-3-pro'),paper(6.16,4.62,article(6749681)))
  add('Phantom 3 4K',main,small,p12,'https://dl.djicdn.com/downloads/phantom_3_4k/20170711/Phantom_3_4K_User_Manual_EN.pdf#page=55',{
    ...paper(6.317,4.738,doi('10.3390/rs11030248')),scope:'Фокальная плоскость',
    note:'Авторы указывают эти размеры для Phantom 3 4K. Шаг 1,57 мкм для кадра 4000 × 3000 даёт 6,28 × 4,71 мм. Границы снимка не уточнены.'
  })
  add('Phantom 3 SE','FC300SE',small,p12,'https://dl.djicdn.com/downloads/phantom_3/User%20Manual/Phantom_3_SE_User_Manual_v1.0_en.pdf#page=45',{
    kind:'nominal',mm:[6.3,4.7],scope:'Сенсор',
    refs:['https://www.djzphoto.com/blog/2018/12/5/dji-drone-quick-specs-amp-comparison-page',
      'https://www.litchiutilities.com/fov.php','https://commons.wikimedia.org/wiki/File:Barrio_Butarque.jpg'],
    note:'DJZ Photography и Litchi Utilities указывают одинаковый номинал без методики измерения. В Litchi профиль объединён с Phantom 4. Фокусное расстояние из EXIF не определяет границы кадра.'
  })
  add('Phantom 4',main,small,p12,support('phantom-4'),paper(6.17,4.60,article(10384031)))
  add('Phantom 4 Advanced',main,large,p20,support('phantom-4-adv'),{
    ...paper(13.2,8.8,article(9803766)),
    note:'DJI подтверждает, что здесь установлена та же камера, что и на Phantom 4 Pro. Размеры приведены по статье о Phantom 4 Pro.'
  })
  add('Phantom 4 Pro',main,large,p20,support('phantom-4-pro'),paper(13.2,8.8,article(9803766)))
  add('Phantom 4 Pro V2.0',main,large,p20,support('phantom-4-pro-v2'),paper(13.2,8.8,article(11783052)))
  add('Phantom 4 RTK','Основная · FC6310R',large,p20,support('phantom-4-rtk'),paper(13.2,8.8,article(8662460)))

  const osmoPro=dji+'osmo-pro-and-raw'
  add('Inspire 1','Zenmuse X3',small,p12,support('inspire-1'),official(6.17,4.55,x3Dimensions))
  add('Zenmuse X3',main,small,p12,x3Dimensions,official(6.17,4.55,support('inspire-1')))
  add('Osmo','Zenmuse X3 · FC350H',small,p12,support('osmo'),{
    ...official(6.17,4.55,x3Dimensions,doi('10.24850/j-tyca-13-05-04')),
    note:'Размеры приведены по спецификации Zenmuse X3. Для версии FC350H DJI отдельно указывает только формат.'
  })
  add('Osmo+','X3 Zoom · FC350Z',small,p12,support('osmo-plus'),{
    ...related(6.17,4.55,'По данным The Verge, в Osmo+ установлен сенсор исходной Osmo. Размеры приведены по Zenmuse X3. Ширину FC350Z также подтверждает база OpenSfM.',
      'https://www.theverge.com/circuitbreaker/2016/8/25/12639676/dji-osmo-plus-handheld-stabilized-camera-optical-zoom',x3Dimensions,
      'https://github.com/mapillary/OpenSfM/commit/891e10cb018590c583d9706c3055a7e2a0f4c2f1'),scope:'Сенсор'
  })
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
  add('Zenmuse Z3','Зум',small,p12,specs('zenmuse-z3'),{
    ...official(6.17,4.55,z3Sensor,support('inspire-1'),x3Dimensions),scope:'Сенсор',
    note:'DJI подтверждает общий сенсор Sony у Z3 и штатной камеры Inspire 1. Размеры взяты из спецификации Zenmuse X3. Если пресс-релиз DJI от 14 июля 2016 года не открывается, выберите на сайте регион США.'
  })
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
  add('Mavic 2 Enterprise','Камера с зумом',small,p12,m2eSource,
    related(6.17,4.55,'Newsshooter указывает ту же камеру, что у Mavic 2 Zoom. Размеры приведены по таблице 2 исследования Zoom.',
      'https://www.newsshooter.com/2018/10/29/dji-mavic-2-enterprise/',doi('10.5194/isprs-archives-XLIII-B2-2020-399-2020')))
  add('Mavic 2 Enterprise Dual','Видимый свет',small,'4056×3040',m2eSource,paper(6.17,4.55,doi('10.3390/drones6100277')))
  thermal('Mavic 2 Enterprise Dual',m2eSource,12,'160×120',{
    ...grid(12),note:'DJI увеличивает снимок до 640×480 или 640×360. Для расчёта взята сетка детектора 160×120.'
  })
  add('Mavic 2 Enterprise Advanced','Видимый свет',half,'8000×6000',m2eaSource,
    {...estimate(0.8,'https://drdrone.ca/blogs/drone-news-drone-help-blog/mavic2-enterprise-advanced-review',
       'https://www.sony.com.cn/content/sonyportal/zh-cn/cms/newscenter/techonology/2018/20180723-1.html',air('mavic-2-enterprise-advanced'),
       article(10384031),doi('10.5194/isprs-archives-XLVI-5-W1-2022-251-2022')),
      note:'DrDrone указывает Sony IMX586. Расчёт по шагу Sony совпадает с Air Pixels. Размер 6,4 × 3,6 мм из первой статьи имеет пропорции 16∶9. Оценка 6,49 × 4,87 мм из второй воспроизводится по округлённому эквивалентному фокусному расстоянию. Модель сенсора DJI не подтвердила.'})
  thermal('Mavic 2 Enterprise Advanced',m2eaSource)

  const m3Enterprise=enterprise('mavic-3-enterprise')
  const m3Sensors=help('7368',true)
  add('Mavic 3E',wide,mft,h20,m3Enterprise,official(17.4,13,m3Sensors))
  add('Mavic 3E',tele,half,p12,m3Enterprise,official(6.4,4.8,m3Sensors))
  add('Mavic 3T',wide,half,'8000×6000',m3Enterprise,official(6.4,4.8,m3Sensors))
  add('Mavic 3T',tele,half,p12,m3Enterprise,official(6.4,4.8,m3Sensors))
  thermal('Mavic 3T',m3Enterprise,12,'640×512',official(7.68,6.144,m3Sensors))
  const m3taSpecs='https://enterprise.dji.com/fr/mobile/mavic-3-enterprise/specs'
  const visible3ta=related(6.4,4.8,'Heliguy указывает те же камеры видимого света, что у Mavic 3T. Размеры взяты из таблицы DJI для 3T. Тепловизоры у моделей разные.',
    'https://www.heliguy.com/blogs/posts/dji-mavic-3-thermal-advanced-vs-dji-mavic-3-thermal/',m3Sensors)
  add('Mavic 3TA',wide,half,'8000×6000',m3taSpecs,visible3ta)
  add('Mavic 3TA',tele,half,p12,m3taSpecs,visible3ta)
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
  add('Matrice 3D',tele,half,p12,dock2Specs,nominal(6.4,4.8,'matrice-3d'))
  add('Matrice 3TD',wide,'1/1,32″',p48,dock2Specs,nominal(9.6,7.2,'matrice-3td',
    'Air Pixels приводит 9,6 × 7,2 мм и формат 1/1,3″. У DJI указан формат 1/1,32″. Номинальную оценку нужно уточнить по модулю.'))
  add('Matrice 3TD',tele,half,p12,dock2Specs,nominal(6.4,4.8,'matrice-3td'))
  thermal('Matrice 3TD',dock2Specs)

  const m4Comparison='https://enterprise-insights.dji.com/blog/dji-matrice-4-enterprise-efficiency-and-accuracy-comparison-zenmuse-p1'
  const dock3Cameras='https://enterprise.dji.com/dock-3'
  for(const name of ['Matrice 4E','Matrice 4T','Matrice 4D','Matrice 4TD']){
    const slug=name.toLowerCase().replace(' ','-')
    const source=enterprise(name.endsWith('D')?'dock-3':'matrice-4-series')
    if(name.includes('4T')){
      add(name,wide,inch13,p48,source,nominal(9.6,7.2,slug))
    }else{
      add(name,wide,mft,h20,source,name==='Matrice 4E'?grid(3.3,m4Comparison):{
        ...grid(3.3,m4Comparison,dock3Cameras),
        note:'DJI указывает, что серия 4D получила камеры серии 4. Для широкоугольной камеры 4D взят шаг пикселя 4E при одинаковом разрешении.'
      })
    }
    const pitchSource=dc('matrice-4-enterprise')
    add(name,medium,inch13,p48,source,name==='Matrice 4E'?{
      ...estimate(1.22,pitchSource,air(slug)),
      note:'Шаг из DroneCompare даёт оценку для кадра 48 Мп. Air Pixels приводит номинальные 9,6 × 7,2 мм. Разницу с другими моделями серии следует проверить калибровкой.'
    }:nominal(9.6,7.2,slug))
    add(name,tele,inch15,p50,source,name==='Matrice 4E'?estimate(1.07,pitchSource):nominal(8.8,6.6,slug))
    if(name.includes('4T')) thermal(name,source)
  }
  add('Matrice 4T','Телекамера · 40 мм',inch15,'4096×3072',enterprise('matrice-4-series'),{
    ...paper(8.29,6.23,doi('10.58286/33964')),
    note:'В работе указан кадр 4096 × 3072. Переносить размеры на другие режимы без проверки нельзя.'
  },'Фото из исследования')
  for(const name of ['Matrice 5T','Matrice 5TD']){
    const source=enterprise(name==='Matrice 5T'?'matrice-5t':'dock-4')
    const manual5t='https://terra-1-g.djicdn.com/6189933d30024fc1b331bffe4fe41837/matrice-5t/UM/20261120/DJI_Matrice_5T_User_Manual_v1.0_en.pdf#page=107'
    const visible={
      refs:name==='Matrice 5T'?[dc('matrice-5t'),manual5t]:[dc('matrice-5td')],
      note:'У трёх видимых каналов одинаковое разрешение и разные оптические форматы. Шаг 8 мкм относится только к тепловизору.'
    }
    add(name,wide,'1/0,98″',p50,source,visible)
    add(name,medium,'1/1,28″',p50,source,visible)
    add(name,tele,inch15,p50,source,visible)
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
  const h30Manual='https://dl.djicdn.com/downloads/zenmuse_h30_series/20240802/Zenmuse_H30_Series_User_Manual_v1.0_en.pdf#page=5'
  for(const name of ['Zenmuse H30','Zenmuse H30T']){
    const reference='matrice-400-h30t'
    const dimensions=(w,h,note)=>name==='Zenmuse H30T'?nominal(w,h,reference,note):
      related(w,h,'Для H30 и H30T указаны общие характеристики видимых каналов. Оценка по H30T. '+note,h30Manual,air(reference))
    add(name,wide,inch13,p48,h30Specs,dimensions(9.6,7.2,'Размеры из справочника Air Pixels для 48 Мп.'))
    add(name,'Камера с зумом','1/1,8″','7328×5496',h30Specs,dimensions(7.18,5.32,
      'Пропорции из Air Pixels немного отличаются от 4∶3. Границы кадра 40 Мп неизвестны.'))
  }
  add('Zenmuse H30T',wide,inch13,'4032×3024',h30Specs,{
    ...estimate(2.4,doi('10.26240/heal.ntua.33781')),
    note:'Шаг 2,4 мкм для фото 12 Мп сверили по фрагменту дипломной работы в поисковой выдаче. Полный текст работы был недоступен.'
  },'Фото 12 Мп')
  thermal('Zenmuse H30T',h30Specs,12,'1280×1024')

  add('Zenmuse L1','Картографическая RGB',large,p20,support('zenmuse-l1'),official(13.13,8.76,help('3639',true)))
  add('Zenmuse L2','Картографическая RGB',mft,h20,enterprise('zenmuse-l2'),grid(3.3,'https://enterprise.dji.com/zenmuse-l2'))
  for(const number of [1,2]){
    add('Zenmuse L3','Картографическая RGB № '+number,mft,p100,enterprise('zenmuse-l3'),{
      refs:['https://terra-1-g.djicdn.com/6189933d30024fc1b331bffe4fe41837/zenmuse-l3/white_paper/20260818/Zenmuse_L3_Operational_White_Paper_v1.0.pdf#page=18'],
      note:'DJI описывает раздельное считывание 12K и объединение 2 × 2 для 6K. Совпадение разрешения с Mavic 4 Pro не подтверждает совпадение шага пикселя.'
    })
  }
  for(const name of ['Zenmuse XT','Zenmuse XT2']){
    const source=name==='Zenmuse XT'?specs('zenmuse-xt'):support('zenmuse-xt2')
    for(const pixels of ['640×512','336×256']){
      add(name,'Тепловизор','ИК',pixels,source,grid(17),'Версия '+pixels)
    }
  }
  add('Zenmuse XT2','Видимый свет','1/1,7″',p12,support('zenmuse-xt2'),{
    ...estimate(1.9,article(10383833)),note:'Шаг и разрешение видимого канала взяты из таблицы 4. У обоих вариантов тепловизора шаг 17 мкм.'
  },'Фото 12 Мп')
  add('Osmo Action',main,small,p12,support('osmo-action'),estimate(1.5345,doi('10.5194/isprs-archives-XLIII-B2-2020-63-2020')))
  for(const [name,slug] of [['Action 2','dji-action-2'],['Osmo Action 3','osmo-action-3']]){
    add(name,main,'1/1,7″',p12,support(slug),{
      refs:['https://www.gizmochina.com/2022/09/15/dji-osmo-action-3-new-improved-waterproof-design-long-battery-life-launched/'],
      note:'По данным Gizmochina, у Action 2 и Action 3 общий сенсор. DJI указывает формат 1/1,7″ и снимок 4000 × 3000. Шаг активной сетки неизвестен.'
    })
  }
  add('Osmo Action 4',main,inch13,'3648×2736',specs('osmo-action-4'),{
    ...grid(2.4,dji+'osmo-action-4','https://www.redsharknews.com/dji-osmo-action-4-just-announced-with-2.5hr-battery-life-and-a-whole-new-sensor'),note:'DJI приводит эквивалентный шаг 2,4 мкм. Оценка для снимка 10 Мп при соответствии одного выходного пикселя одному объединённому.'
  })
  add('Osmo Action 5 Pro',main,inch13,'7296×5472',specs('osmo-action-5-pro'),{
    ...estimate(1.2,'https://dcdv.zol.com.cn/900/9006719.html','https://www.gsmarena.com/xiaomi_14_pro-12643.php',dji+'osmo-action-5-pro'),
    note:'ZOL указывает тот же сенсор, что у основной камеры Xiaomi 14 Pro. Для фото принят шаг из спецификации GSMArena. Эквивалентные 2,4 мкм из описания DJI к 40 Мп не применялись.'
  })
  add('Osmo Action 6',main,'1/1,1″','7168×5376',specs('osmo-action-6'),{
    note:'Фото 4∶3 занимает часть квадратной матрицы. Для отдельной оценки видеорежима выберите 4K Custom.'
  })
  add('Osmo Action 6',main,'1/1,1″','3840×3840',specs('osmo-action-6'),{
    ...grid(2.4,support('osmo-action-6'),dji+'osmo-action-6'),
    note:'Оценка квадратного видео при считывании 1∶1 по объединённым пикселям. Стабилизация и изменение масштаба могут менять охват.'
  },'Видео 4K Custom')
  add('Osmo Nano',main,inch13,'6880×5160',specs('nano'),{
    ...estimate(1.197,'https://technode.com/2025/09/24/dji-unveils-52g-osmo-nano-wearable-camera-with-compact-magnetic-design-and-flexible-viewing-angles/',
      'https://www.airphotography.ca/dji-osmo-nano-review-small-wearable-pov-action-camera/',
      'https://www.ovt.com/wp-content/uploads/2023/09/OV50H-PB-v1.1-WEB.pdf#page=2'),
    scope:'Сетка фото',
    note:'TechNode и Air Photography называют OV50H. DJI модель сенсора не подтвердила. У OV50H область изображения 9,844 × 7,431 мм. Оценка выше относится только к фото 35 Мп при считывании 1∶1.'
  })
  add('Osmo Nano',main,inch13,'3840×2880',specs('nano'),{
    ...grid(2.4,dji+'nano'),note:'Условная оценка при считывании 1∶1. В сноске 6 DJI указаны 4K, 30 кадров/с, D-Log M и ISO 100. Пропорции тестового кадра, кроп и масштабирование неизвестны.'
  },'Видео 4K 4∶3 · 30 к/с')
  add('Osmo Pocket',main,small,p12,specs('osmo-pocket'),estimate(1.55,
    'https://www.cined.com/dji-osmo-pocket-tiny-3-axis-stabilized-camera-with-4k-60fps-recording/',
    'https://www.heliguy.com/blogs/posts/first-look-at-dji-osmo-pocket/'))
  add('Pocket 2',main,'1/1,7″','9216×6912',specs('pocket-2'),{
    ...estimate(0.8,'https://www.igeekphone.com/dji-pocket-2-review-ptz-4k-camera-in-your-pocket/',
      'https://www.asus.com/mobile-handhelds/phones/zenfone/zenfone-8/techspec/',
      'https://www.digitalcameraworld.com/reviews/dji-pocket-2-review'),
    note:'iGeekPhone предполагает, что установлен IMX686. ASUS указывает для этого сенсора шаг 0,8 мкм в режиме 64 Мп. Шаг 1,6 мкм относится к 16 Мп. DJI модель сенсора не подтвердила.'
  })
  add('Osmo Pocket 3',main,large,'3840×2160',specs('osmo-pocket-3'),{
    ...estimate(3.2,'https://baijiahao.baidu.com/s?id=1780780489012908277','https://dcdv.zol.com.cn/1122/11220381.html'),
    note:'ZOL приводит эквивалентный шаг. Оценка только для кадра 16∶9 без цифрового зума и изменения масштаба.'
  },'Фото 16∶9')
  add('Osmo Pocket 4',main,large,'7680×4320',specs('osmo-pocket-4'),{
    refs:[dji+'osmo-pocket-4p/faq'],
    note:'Для кадра 16∶9 неизвестны границы считывания. В сравнении с Pocket 4 DJI указывает, что у Pocket 4P новый сенсор.'
  },'Фото 16∶9')
  const pocket4p=(w,h)=>({
    ...paper(w,h,'https://www.cined.com/camera-database/?camera=Osmo-Pocket-4P'),scope:'Сенсор 4∶3',
    note:'CineD приводит размеры сенсора целиком. Границы отдельного кадра 16∶9 не указаны.'
  })
  add('Osmo Pocket 4P',wide,large,'7680×4320',specs('osmo-pocket-4p'),pocket4p(13.11,9.83),'Фото 16∶9')
  add('Osmo Pocket 4P',medium,'1/1,28″','',specs('osmo-pocket-4p'),pocket4p(10.07,7.56))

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
    const value=n=>row.format===mft&&Number.isInteger(n)?n.toFixed(1).replace('.',','):number(n,approximate(row)&&row.format!=='ИК'?2:3)
    return (approximate(row)?'≈ ':'')+value(w)+' × '+value(h)+' мм'
  }
  const describe=row=>[row.channel,row.mode,row.format,row.pixels&&row.pixels.replace('×',' × ')+' пикс.'].filter(Boolean).join(' · ')
  function sourceLabel(url){
    const {hostname,pathname}=new URL(url)
    if(hostname==='doi.org')return 'DOI '+pathname.slice(1)
    if(hostname==='pmc.ncbi.nlm.nih.gov')return pathname.split('/')[2]
    if(hostname==='dronecompare.org')return 'DroneCompare'
    if(hostname==='arxiv.org')return 'arXiv · '+pathname.split('/').pop()
    if(hostname==='vfxcamdb.com')return 'VFX Camera Database'
    if(url===z3Sensor)return 'DJI · пресс-релиз (США)'
    if(url===x3Dimensions)return 'DJI · Zenmuse X3'
    if(hostname==='support.dji.com')return 'DJI · '+new URL(url).searchParams.get('customId')
    if(hostname==='dl.djicdn.com'||hostname==='terra-1-g.djicdn.com')return 'DJI · PDF'
    if(hostname==='enterprise-insights.dji.com')return 'DJI · исследование'
    if(hostname.endsWith('.dji.com'))return 'DJI · характеристики'
    return hostname.replace(/^www\./,'')
  }
  function detail(row,link){
    const pitch=row.pitch?' · шаг '+number(row.pitch,4)+' мкм':''
    const note=row.note||(!row.mm?'Для этой камеры проверенных размеров в миллиметрах нет.':'')
    return `<div class="sensorData"><p>${describe(row)}</p><b>${size(row)}</b>
      <div>${basis(row)}${pitch}</div>${note?'<p>'+note+'</p>':''}
      <details class="sensorRefs"><summary>Источники (${row.sources.length})</summary>${row.sources.map(url=>link(url,sourceLabel(url))).join(' ')}</details></div>`
  }
  const method='Знак ≈ отмечает расчёты и справочные оценки. Размер сетки кадра получен по шагу пикселя при условии считывания без изменения масштаба. Кадр может занимать лишь часть матрицы. Дюймовый формат не определяет точные размеры. Для измерений по снимку нужна калибровка.'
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
      const manual=selections.some(s=>s.manual())
      const approx=selections.some(s=>!s.manual()&&s.current()&&approximate(s.current()))
      const note=(manual?'Есть ручные данные. ':'')+(approx?'Сравнение по оценке. ':'')
      result.innerHTML=mm.every(Boolean)?note+metric(...mm):'Для сравнения площадей нужны обе пары размеров в миллиметрах.'
    }
    for(const [i,letter] of ['A','B'].entries()){
      const section=document.createElement('div')
      section.innerHTML=`<label>${letter} · Модель или камера<select>${options(names.map(name=>name.slice(4)))}</select></label>
        <label>${letter} · Камера и режим<select></select></label><div class="sensorCard"></div>
        <button type="button" class="sensorManual" hidden></button>
        <div class="sensorCustom" hidden>Свой замер, от 0,01 до 100 мм
        <div><label>Ширина<input inputmode="decimal" maxlength="10" placeholder="мм"></label>
        <label>Высота<input inputmode="decimal" maxlength="10" placeholder="мм"></label></div>
        <p class="sensorError" role="status" hidden>Введите число от 0,01 до 100 мм, до 6 знаков после запятой.</p>
        <p>Ручные значения действуют до смены камеры и не сохраняются.</p></div>`
      root.querySelector('.sensorPair').appendChild(section)
      const [device,mode]=section.querySelectorAll('select')
      const custom=section.querySelector('.sensorCustom')
      const inputs=[...section.querySelectorAll('input')]
      const group=()=>rowsFor(names[device.value])
      const current=()=>group()[mode.value]
      const toggle=section.querySelector('.sensorManual')
      const error=section.querySelector('.sensorError')
      const placeholder=initial[i]===null?'Выберите камеру':other[initial[i]]
      if(placeholder){
        device.add(new Option(initial[i]?.slice(4)||placeholder,''),0)
        device.value=''
      }else device.value=String(names.indexOf(devices.has(initial[i])?initial[i]:defaults[i]))
      function setManual(active){
        custom.hidden=!active
        toggle.textContent=active?'Вернуть оценку':'Ввести свой замер'
        toggle.setAttribute('aria-expanded',String(active))
        error.hidden=true
        inputs.forEach(input=>{input.value='';input.removeAttribute('aria-invalid')})
      }
      toggle.onclick=()=>{
        setManual(custom.hidden)
        render()
        if(!custom.hidden)inputs[0].focus()
      }
      function changeMode(){
        const row=current()
        const card=section.querySelector('.sensorCard')
        if(row)card.innerHTML=detail(row,link)
        else card.textContent=placeholder
        toggle.hidden=!row||!approximate(row)
        setManual(!!row&&!row.mm)
      }
      function changeDevice(){
        mode.innerHTML=options(group().map(r=>[r.channel,r.mode,r.format,r.pixels].filter(Boolean).join(' · ')))
        if(!group().length)mode.add(new Option('Выберите камеру',''))
        mode.disabled=group().length<2
        changeMode()
      }
      changeDevice()
      device.onchange=()=>{changeDevice();render()}
      mode.onchange=()=>{changeMode();render()}
      inputs.forEach(input=>{input.oninput=render})
      selections.push({current,manual:()=>!custom.hidden,read(){
        if(!current())return null
        if(custom.hidden)return current().mm
        const values=inputs.map(input=>{
          const s=input.value.trim()
          const n=/^\d{1,3}([.,]\d{1,6})?$/.test(s)?Number(s.replace(',','.')):NaN
          const valid=n>=0.01&&n<=100
          input.setAttribute('aria-invalid',String(!!s&&!valid))
          return valid?n:null
        })
        error.hidden=!inputs.some(input=>input.getAttribute('aria-invalid')==='true')
        return values.every(Boolean)?values:null
      }})
    }
    render()
  }
  return {channels,other,rowsFor,labels,approximate,basis,size,detail,describe,method,attribution,licence,mount}
})()
if(typeof module==='object'&&module.exports)module.exports=SkySensors
