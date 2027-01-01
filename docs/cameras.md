# Матрицы камер DJI

В Android откройте **Модели → Сравнить матрицы камер**. На компьютере скачайте [справочник](hardware.html) и откройте раздел «Матрицы камер». Выберите модель, объектив и режим для каждой стороны. Для сменного подвеса выберите саму камеру. Страница работает без интернета. Сеть нужна для перехода к источникам.

Справочник охватывает 106 моделей. Всего строк по каналам и режимам — 184. Одна и та же камера может входить в разные комплекты. Из 82 позиций [каталога приложения](../MODELS.md) у 64 указаны съёмочные камеры. Ещё 18 позиций относятся к платформам и устройствам без фиксированной камеры. Размеры или оценки есть для 82 из 107 строк по моделям приложения. Датчики обзора для навигации не рассматриваются.

| Основание | Строк |
| --- | ---: |
| Размеры DJI | 49 |
| Данные публикации | 23 |
| Расчёт по данным DJI | 21 |
| Оценка по стороннему источнику | 32 |
| Расхождение источников | 2 |
| Размеры не подтверждены | 57 |

Сравниваются указанные области съёмки. Знак ≈ означает расчёт по шагу квадратного пикселя и разрешению без пересчёта масштаба. Кадр может занимать часть матрицы. Дюймовый формат не определяет точную ширину и высоту. Для измерений по снимку нужна калибровка.

Величины в публикациях относятся к конкретному аппарату или кадру из исследования. Для расчёта ширины и высоты число элементов по каждой оси умножается на шаг в микрометрах и делится на 1000. Для термокамер используется сетка детектора без программного увеличения разрешения. Ввод собственного замера действует только до смены камеры. Он не изменяет каталог.

Для строк со ссылкой DroneCompare (dronecompare.org) использованы данные о шаге пикселя по лицензии CC BY 4.0. Размеры рассчитаны в SkyShelf. [Условия лицензии](https://creativecommons.org/licenses/by/4.0/).

## Как читать сравнение

У Mavic 3T две камеры видимого света дают разное число пикселей при одинаковых размерах сенсора. У Mavic 2 Zoom и Phantom 3 Professional кадры по 4000 × 3000, но в публикациях приведены разные размеры. Разницу в сотые доли миллиметра нельзя считать преимуществом без учёта точности исходных данных.

## Размеры по моделям

| Модель | Камера и режим | Формат | Кадр, пикс. | Размеры | Основание и источники |
| --- | --- | --- | --- | --- | --- |
| Action 2 | Основная · Фото | 1/1,7″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/dji-action-2) |
| Air 2S | FC3411 · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/air-2s) [2](https://doi.org/10.5194/isprs-annals-XI-2-2026-553-2026) |
| Air 3 | Широкоугольная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/air-3/specs) [2](https://dronecompare.org/dji-air-3/) |
| Air 3 | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/air-3/specs) [2](https://dronecompare.org/dji-air-3/) |
| Air 3S | Широкоугольная · Фото | 1″ | 8192×6144 | ≈ 13,11 × 9,83 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://www.dji.com/air-3s/specs) [2](https://dronecompare.org/dji-air-3s/) |
| Air 3S | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/air-3s/specs) [2](https://dronecompare.org/dji-air-3s/) |
| Avata | Основная · Фото | 1/1,7″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/avata) |
| Avata 2 | Основная · Фото | 1/1,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/avata-2/specs) |
| Avata 360 | Модуль A · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/avata-360/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Avata 360 | Модуль B · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/avata-360/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Flip | Основная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/flip/specs) [2](https://dronecompare.org/dji-flip/) |
| FPV | Основная · Фото 16∶9 | 1/2,3″ | 3840×2160 | ≈ 5,95 × 3,35 мм | Расчёт по данным DJI · 1,55 мкм [1](https://www.dji.com/support/product/dji-fpv) · Только кадр 16∶9 при условии считывания 1∶1. Полная площадь сенсора неизвестна. |
| Inspire 1 | Zenmuse X3 · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,55 мм | Размеры DJI [1](https://www.dji.com/support/product/inspire-1) [2](https://www.dji.com/zenmuse-x3) |
| Inspire 1 Pro | Zenmuse X5 · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/zenmuse-x5) |
| Inspire 1 RAW | Zenmuse X5R · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/zenmuse-x5r) |
| Inspire 3 | Zenmuse X9-8K Air · Фото | Полный кадр | 8192×5456 | ≈ 35,96 × 23,95 мм | Оценка по стороннему источнику · 4,39 мкм [1](https://www.dji.com/inspire-3/specs) [2](https://dronecompare.org/dji-inspire-3/) |
| Lito 1 | Основная · Фото | 1/2″ | 8000×6000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/lito-1/specs) |
| Lito X1 | Основная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/lito-x1/specs) [2](https://dronecompare.org/dji-lito-x1/) |
| Matrice 3D | Широкоугольная · Фото | 4/3 | 5280×3956 | ≈ 17,42 × 13,05 мм | Расчёт по данным DJI · 3,3 мкм [1](https://enterprise.dji.com/dock-2/specs) [2](https://dl.djicdn.com/downloads/DJI_Dock_2/User_Manual/20260312/DJI_Dock_2_user_manual_en.pdf#page=15) |
| Matrice 3D | Телекамера · Фото | 1/2″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-2/specs) |
| Matrice 3TD | Широкоугольная · Фото | 1/1,32″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-2/specs) |
| Matrice 3TD | Телекамера · Фото | 1/2″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-2/specs) |
| Matrice 3TD | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 7,68 × 6,144 мм | Расчёт по данным DJI · 12 мкм [1](https://enterprise.dji.com/dock-2/specs) |
| Matrice 4D | Широкоугольная · Фото | 4/3 | 5280×3956 | ≈ 17,42 × 13,05 мм | Расчёт по данным DJI · 3,3 мкм [1](https://enterprise.dji.com/dock-3/specs) [2](https://enterprise-insights.dji.com/blog/dji-matrice-4-enterprise-efficiency-and-accuracy-comparison-zenmuse-p1) [3](https://enterprise.dji.com/dock-3) · DJI указывает, что серия 4D получила камеры серии 4. Для широкоугольной камеры 4D взят шаг пикселя 4E при одинаковом разрешении. |
| Matrice 4D | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 4D | Телекамера · Фото | 1/1,5″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 4E | Широкоугольная · Фото | 4/3 | 5280×3956 | ≈ 17,42 × 13,05 мм | Расчёт по данным DJI · 3,3 мкм [1](https://enterprise.dji.com/matrice-4-series/specs) [2](https://enterprise-insights.dji.com/blog/dji-matrice-4-enterprise-efficiency-and-accuracy-comparison-zenmuse-p1) |
| Matrice 4E | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | ≈ 9,84 × 7,38 мм | Оценка по стороннему источнику · 1,22 мкм [1](https://enterprise.dji.com/matrice-4-series/specs) [2](https://dronecompare.org/dji-matrice-4-enterprise/) |
| Matrice 4E | Телекамера · Фото | 1/1,5″ | 8192×6144 | ≈ 8,77 × 6,57 мм | Оценка по стороннему источнику · 1,07 мкм [1](https://enterprise.dji.com/matrice-4-series/specs) [2](https://dronecompare.org/dji-matrice-4-enterprise/) |
| Matrice 4T | Широкоугольная · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-4-series/specs) |
| Matrice 4T | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-4-series/specs) |
| Matrice 4T | Телекамера · Фото | 1/1,5″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-4-series/specs) |
| Matrice 4T | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 7,68 × 6,144 мм | Расчёт по данным DJI · 12 мкм [1](https://enterprise.dji.com/matrice-4-series/specs) |
| Matrice 4T | Телекамера · 40 мм · Фото из исследования | 1/1,5″ | 4096×3072 | 8,29 × 6,23 мм | Данные публикации [1](https://enterprise.dji.com/matrice-4-series/specs) [2](https://doi.org/10.58286/33964) · В работе указан кадр 4096 × 3072. Переносить размеры на другие режимы без проверки нельзя. |
| Matrice 4TD | Широкоугольная · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 4TD | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 4TD | Телекамера · Фото | 1/1,5″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 4TD | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 7,68 × 6,144 мм | Расчёт по данным DJI · 12 мкм [1](https://enterprise.dji.com/dock-3/specs) |
| Matrice 5T | Широкоугольная · Фото | 1/0,98″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-5t/specs) |
| Matrice 5T | Средняя телекамера · Фото | 1/1,28″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-5t/specs) |
| Matrice 5T | Телекамера · Фото | 1/1,5″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/matrice-5t/specs) |
| Matrice 5T | Тепловизор · Штатное разрешение | ИК | 1280×1024 | ≈ 10,24 × 8,192 мм | Расчёт по данным DJI · 8 мкм [1](https://enterprise.dji.com/matrice-5t/specs) |
| Matrice 5TD | Широкоугольная · Фото | 1/0,98″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-4/specs) |
| Matrice 5TD | Средняя телекамера · Фото | 1/1,28″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-4/specs) |
| Matrice 5TD | Телекамера · Фото | 1/1,5″ | 8192×6144 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/dock-4/specs) |
| Matrice 5TD | Тепловизор · Штатное разрешение | ИК | 1280×1024 | ≈ 10,24 × 8,192 мм | Расчёт по данным DJI · 8 мкм [1](https://enterprise.dji.com/dock-4/specs) |
| Matrice 30 | Широкоугольная · Фото | 1/2″ | 4000×3000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://enterprise.dji.com/matrice-30/specs) [2](https://dronecompare.org/dji-matrice-30/) |
| Matrice 30 | Камера с зумом · Фото | 1/2″ | 8000×6000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 0,8 мкм [1](https://enterprise.dji.com/matrice-30/specs) [2](https://dronecompare.org/dji-matrice-30/) |
| Matrice 30T | Широкоугольная · Фото | 1/2″ | 4000×3000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://enterprise.dji.com/matrice-30/specs) [2](https://dronecompare.org/dji-matrice-30t/) |
| Matrice 30T | Камера с зумом · Фото | 1/2″ | 8000×6000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 0,8 мкм [1](https://enterprise.dji.com/matrice-30/specs) [2](https://dronecompare.org/dji-matrice-30t/) |
| Matrice 30T | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 7,68 × 6,144 мм | Расчёт по данным DJI · 12 мкм [1](https://enterprise.dji.com/matrice-30/specs) |
| Mavic 2 Enterprise | Камера с зумом · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/mavic-2-enterprise) |
| Mavic 2 Enterprise Advanced | Видимый свет · Фото | 1/2″ | 8000×6000 | Данные расходятся | Расхождение источников [1](https://www.dji.com/support/product/mavic-2-enterprise-advanced) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC10384031/) [3](https://doi.org/10.5194/isprs-archives-XLVI-5-W1-2022-251-2022) · В первой работе указаны 6,4 × 3,6 мм для снимка 4∶3. Шаг пикселя из второй работы даёт около 6,49 × 4,87 мм. Область считывания не уточнена. |
| Mavic 2 Enterprise Advanced | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 7,68 × 6,144 мм | Расчёт по данным DJI · 12 мкм [1](https://www.dji.com/support/product/mavic-2-enterprise-advanced) |
| Mavic 2 Enterprise Dual | Видимый свет · Фото | 1/2,3″ | 4056×3040 | 6,17 × 4,55 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-2-enterprise) [2](https://doi.org/10.3390/drones6100277) |
| Mavic 2 Enterprise Dual | Тепловизор · Штатное разрешение | ИК | 160×120 | ≈ 1,92 × 1,44 мм | Расчёт по данным DJI · 12 мкм [1](https://www.dji.com/support/product/mavic-2-enterprise) · DJI увеличивает снимок до 640×480 или 640×360. Для расчёта взята сетка детектора 160×120. |
| Mavic 2 Pro | Hasselblad L1D-20c · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-2) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12074269/) |
| Mavic 2 Zoom | Зум · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,55 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-2) [2](https://doi.org/10.5194/isprs-archives-XLIII-B2-2020-399-2020) |
| Mavic 3 | Hasselblad L2D-20c · Фото | 4/3 | 5280×3956 | 17,3 × 13,0 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-3) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12611857/) · Данные основной камеры Mavic 3 по обозначению модуля. У телекамер другие сенсоры. |
| Mavic 3 | Телекамера · Фото | 1/2″ | 4000×3000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://www.dji.com/support/product/mavic-3) [2](https://dronecompare.org/dji-mavic-3/) |
| Mavic 3 Classic | Hasselblad · Фото | 4/3 | 5280×3956 | ≈ 17,42 × 13,05 мм | Оценка по стороннему источнику · 3,3 мкм [1](https://www.dji.com/support/product/mavic-3-classic) [2](https://dronecompare.org/dji-mavic-3-classic/) |
| Mavic 3 Pro | Hasselblad L2D-20c · Фото | 4/3 | 5280×3956 | 17,3 × 13,0 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-3-pro) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12611857/) · Данные основной камеры Mavic 3 по обозначению модуля. У телекамер другие сенсоры. |
| Mavic 3 Pro | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/support/product/mavic-3-pro) [2](https://dronecompare.org/dji-mavic-3-pro/) |
| Mavic 3 Pro | Телекамера · Фото | 1/2″ | 4000×3000 | ≈ 6,4 × 4,8 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://www.dji.com/support/product/mavic-3-pro) [2](https://dronecompare.org/dji-mavic-3-pro/) |
| Mavic 3E | Широкоугольная · Фото | 4/3 | 5280×3956 | 17,4 × 13,0 мм | Размеры DJI [1](https://enterprise.dji.com/mavic-3-enterprise/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3E | Телекамера · Фото | 1/2″ | 4000×3000 | 6,4 × 4,8 мм | Размеры DJI [1](https://enterprise.dji.com/mavic-3-enterprise/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3M | Видимый свет (RGB) · Фото | 4/3 | 5280×3956 | 17,4 × 13,0 мм | Размеры DJI [1](https://ag.dji.com/mavic-3-m/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3M | Зелёный · 560 нм · Фото | 1/2,8″ | 2592×1944 | 5,2 × 3,9 мм | Размеры DJI [1](https://ag.dji.com/mavic-3-m/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3M | Красный · 650 нм · Фото | 1/2,8″ | 2592×1944 | 5,2 × 3,9 мм | Размеры DJI [1](https://ag.dji.com/mavic-3-m/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3M | Красный край · 730 нм · Фото | 1/2,8″ | 2592×1944 | 5,2 × 3,9 мм | Размеры DJI [1](https://ag.dji.com/mavic-3-m/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3M | Ближний ИК · 860 нм · Фото | 1/2,8″ | 2592×1944 | 5,2 × 3,9 мм | Размеры DJI [1](https://ag.dji.com/mavic-3-m/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3T | Широкоугольная · Фото | 1/2″ | 8000×6000 | 6,4 × 4,8 мм | Размеры DJI [1](https://enterprise.dji.com/mavic-3-enterprise/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3T | Телекамера · Фото | 1/2″ | 4000×3000 | 6,4 × 4,8 мм | Размеры DJI [1](https://enterprise.dji.com/mavic-3-enterprise/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3T | Тепловизор · Штатное разрешение | ИК | 640×512 | 7,68 × 6,144 мм | Размеры DJI [1](https://enterprise.dji.com/mavic-3-enterprise/specs) [2](https://support.dji.com/help/content?customId=01700007368&spaceId=17&lang=zh-CN&re=CN) |
| Mavic 3TA | Широкоугольная · Фото | 1/2″ | 8000×6000 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/fr/mobile/mavic-3-enterprise/specs) |
| Mavic 3TA | Телекамера · Фото | 1/2″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/fr/mobile/mavic-3-enterprise/specs) |
| Mavic 3TA | Тепловизор · Штатное разрешение | ИК | 640×512 | ≈ 5,12 × 4,096 мм | Расчёт по данным DJI · 8 мкм [1](https://enterprise.dji.com/fr/mobile/mavic-3-enterprise/specs) |
| Mavic 4 Pro | Hasselblad · Фото | 4/3 | 12288×8192 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/mavic-4-pro/specs) |
| Mavic 4 Pro | Средняя телекамера · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/mavic-4-pro/specs) [2](https://dronecompare.org/dji-mavic-4-pro/) |
| Mavic 4 Pro | Телекамера · Фото | 1/1,5″ | 8192×6144 | ≈ 8,19 × 6,14 мм | Оценка по стороннему источнику · 1 мкм [1](https://www.dji.com/mavic-4-pro/specs) [2](https://dronecompare.org/dji-mavic-4-pro/) |
| Mavic Air | Основная · Фото | 1/2,3″ | 4056×3040 | ≈ 6,08 × 4,56 мм | Оценка по стороннему источнику · 1,5 мкм [1](https://www.dji.com/support/product/mavic-air) [2](https://doi.org/10.3390/drones4020013) |
| Mavic Air 2 | Основная · Фото | 1/2″ | 8000×6000 | 6,4 × 4,8 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-air-2) [2](https://arxiv.org/pdf/2303.02962#page=13) |
| Mavic Mini | Основная · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,55 мм | Данные публикации [1](https://www.dji.com/support/product/mavic-mini) [2](https://doi.org/10.3390/rs16224176) [3](https://doi.org/10.3390/jimaging7070118) · Для снимка 4000 × 3000 из работы 2024 года. В публикации 2021 года указаны 6,48 × 4,86 мм. Сверьте режим и калибровку. |
| Mavic Pro | FC220 · Фото | 1/2,3″ | 4000×3000 | 6,16 × 4,55 мм | Данные публикации [1](https://www.dji.com/support/product/mavic) [2](https://doi.org/10.3390/agriengineering7010017) |
| Mavic Pro Platinum | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,2 × 4,65 мм | Оценка по стороннему источнику · 1,55 мкм [1](https://www.dji.com/mavic/info) [2](https://dronecompare.org/dji-mavic-pro-platinum/) |
| Mini 2 | Основная · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,65 мм | Данные публикации [1](https://www.dji.com/support/product/mini-2) [2](https://doi.org/10.31026/j.eng.2025.08.03) |
| Mini 2 SE | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,2 × 4,65 мм | Оценка по стороннему источнику · 1,55 мкм [1](https://www.dji.com/support/product/mini-2-se) [2](https://dronecompare.org/dji-mini-2-se/) |
| Mini 3 | Основная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,65 × 7,24 мм | Расчёт по данным DJI · 1,197 мкм [1](https://www.dji.com/support/product/mini-3) |
| Mini 3 Pro | Основная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,65 × 7,24 мм | Расчёт по данным DJI · 1,197 мкм [1](https://www.dji.com/support/product/mini-3-pro) [2](https://doi.org/10.5194/isprs-archives-XLIX-B2-2026-1075-2026) · В статье приведены округлённые размеры 9,65 × 7,2 мм. Здесь использован шаг из справки DJI. |
| Mini 4 Pro | Основная · Фото | 1/1,3″ | 8064×6048 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 1,2 мкм [1](https://www.dji.com/support/product/mini-4-pro) [2](https://dronecompare.org/dji-mini-4-pro/) [3](https://www.dji.com/mini-4-pro) · Шаг 2,4 мкм после объединения четырёх пикселей не применим к снимку 48 Мп. |
| Mini 4 Pro | Основная · Фото 12 Мп | 1/1,3″ | 4032×3024 | 9,7 × 7,3 мм | Данные публикации [1](https://www.dji.com/support/product/mini-4-pro) [2](https://doi.org/10.3390/heritage7110290) |
| Mini 4K | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,2 × 4,65 мм | Оценка по стороннему источнику · 1,55 мкм [1](https://www.dji.com/mini-2-se/specs) [2](https://dronecompare.org/dji-mini-4k/) |
| Mini 5 Pro | Основная · Фото | 1″ | 8192×6144 | ≈ 13,11 × 9,83 мм | Оценка по стороннему источнику · 1,6 мкм [1](https://www.dji.com/mini-5-pro/specs) [2](https://dronecompare.org/dji-mini-5-pro/) |
| Mini SE | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,2 × 4,65 мм | Оценка по стороннему источнику · 1,55 мкм [1](https://www.dji.com/support/product/mini-se) [2](https://dronecompare.org/dji-mini-se/) |
| Neo | Основная · Фото | 1/2″ | 4000×3000 | ≈ 6,2 × 4,65 мм | Оценка по стороннему источнику · 1,55 мкм [1](https://www.dji.com/neo/specs) [2](https://dronecompare.org/dji-neo/) |
| Neo 2 | Основная · Фото | 1/2″ | 4000×3000 | ≈ 6 × 4,5 мм | Оценка по стороннему источнику · 1,5 мкм [1](https://www.dji.com/neo-2/specs) [2](https://dronecompare.org/dji-neo-2/) |
| O3 Air Unit | Основная · Видео | 1/1,7″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/o3-air-unit) |
| O4 Air Unit | Основная · Видео 4K 4∶3 | 1/2″ | 3840×2880 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/o4-air-unit/specs) |
| O4 Air Unit Pro | Основная · Видео 4K 4∶3 | 1/1,3″ | 3840×2880 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/o4-air-unit/specs) |
| O4 Wide Air Unit | Основная · Видео 4K 4∶3 | 1/2″ | 3840×2880 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/o4-air-unit/specs) |
| Osmo | Zenmuse X3 · FC350H · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,55 мм | Размеры DJI [1](https://www.dji.com/support/product/osmo) [2](https://www.dji.com/zenmuse-x3) [3](https://doi.org/10.24850/j-tyca-13-05-04) · Размеры приведены по спецификации Zenmuse X3. Для версии FC350H DJI отдельно указывает только формат. |
| Osmo 360 | Модуль A · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/360/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Osmo 360 | Модуль B · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/360/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Osmo 360 II | Модуль A · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/360-2/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Osmo 360 II | Модуль B · Панорама | 1/1,1″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/360-2/specs) · Разрешение сшитой панорамы не определяет число пикселей отдельной матрицы. |
| Osmo Action | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,14 × 4,6 мм | Оценка по стороннему источнику · 1,5345 мкм [1](https://www.dji.com/support/product/osmo-action) [2](https://doi.org/10.5194/isprs-archives-XLIII-B2-2020-63-2020) |
| Osmo Action 3 | Основная · Фото | 1/1,7″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/osmo-action-3) |
| Osmo Action 4 | Основная · Фото | 1/1,3″ | 3648×2736 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-action-4/specs) |
| Osmo Action 5 Pro | Основная · Фото | 1/1,3″ | 7296×5472 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-action-5-pro/specs) |
| Osmo Action 6 | Основная · Фото | 1/1,1″ | 7168×5376 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-action-6/specs) |
| Osmo Nano | Основная · Фото | 1/1,3″ | 6880×5160 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/nano/specs) |
| Osmo Pocket | Основная · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-pocket/specs) |
| Osmo Pocket 3 | Основная · Фото 16∶9 | 1″ | 3840×2160 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-pocket-3/specs) |
| Osmo Pocket 4 | Основная · Фото 16∶9 | 1″ | 7680×4320 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-pocket-4/specs) |
| Osmo Pocket 4P | Широкоугольная · Фото 16∶9 | 1″ | 7680×4320 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-pocket-4p/specs) |
| Osmo Pocket 4P | Средняя телекамера · Фото | 1/1,28″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/osmo-pocket-4p/specs) |
| Osmo Pro | Zenmuse X5 · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/osmo-pro-and-raw) [2](https://www.dji.com/zenmuse-x5) |
| Osmo RAW | Zenmuse X5R · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/osmo-pro-and-raw) [2](https://www.dji.com/zenmuse-x5r) |
| Osmo+ | X3 Zoom · FC350Z · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/osmo-plus) |
| Osmo+ | X3 Zoom · FC350Z · Видео 16∶9 | 1/2,3″ | 3840×2160 | 6,17 × 3,47 мм | Данные публикации [1](https://www.dji.com/support/product/osmo-plus) [2](https://vfxcamdb.com/dji-osmo-plus/) |
| P4 Multispectral | Видимый свет (RGB) · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| P4 Multispectral | Синий · 450 нм · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| P4 Multispectral | Зелёный · 560 нм · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| P4 Multispectral | Красный · 650 нм · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| P4 Multispectral | Красный край · 730 нм · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| P4 Multispectral | Ближний ИК · 840 нм · Фото | 1/2,9″ | 1600×1300 | 4,96 × 3,72 мм | Размеры DJI [1](https://support.dji.com/help/content?customId=01700001205&spaceId=17&lang=en&re=US) [2](https://support.dji.com/help/content?customId=01700001204&spaceId=17&lang=en&re=US) · DJI указывает 4,96 × 3,72 мм для каждого сенсора. Умножение сетки 1600×1300 на шаг 3 мкм даёт 4,8 × 3,9 мм. Здесь приведены размеры из спецификации. |
| Phantom 3 4K | Основная · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://dl.djicdn.com/downloads/phantom_3_4k/20170711/Phantom_3_4K_User_Manual_EN.pdf#page=55) |
| Phantom 3 Advanced | FC300S · Фото | 1/2,3″ | 4000×3000 | Данные расходятся | Расхождение источников [1](https://www.dji.com/support/product/phantom-3-adv) [2](https://doi.org/10.53093/mephoj.1176847) · В таблице 1 указаны 6,317 × 4,738 мм. Для кадра 4000 × 3000 при указанном там же шаге 1,56 мкм получается 6,24 × 4,68 мм. Границы активной области не уточнены. |
| Phantom 3 Professional | FC300X · Фото | 1/2,3″ | 4000×3000 | 6,16 × 4,62 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-3-pro) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC6749681/) |
| Phantom 3 SE | Основная · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://dl.djicdn.com/downloads/phantom_3/User%20Manual/Phantom_3_SE_User_Manual_v1.0_en.pdf#page=45) |
| Phantom 3 Standard | Основная · Фото | 1/2,3″ | 4000×3000 | ≈ 6,5 × 4,87 мм | Оценка по стороннему источнику · 1,624 мкм [1](https://www.dji.com/support/product/phantom-3-standard) [2](https://doi.org/10.3390/rs12050876) · Расчёт по шагу пикселя из раздела 3.2 статьи. Точные границы активной области не подтверждены. |
| Phantom 4 | Основная · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,6 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-4) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC10384031/) |
| Phantom 4 Advanced | Основная · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-4-adv) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC9803766/) · DJI подтверждает, что здесь установлена та же камера, что и на Phantom 4 Pro. Размеры приведены по статье о Phantom 4 Pro. |
| Phantom 4 Pro | Основная · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-4-pro) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC9803766/) |
| Phantom 4 Pro V2.0 | Основная · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-4-pro-v2) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC11783052/) |
| Phantom 4 RTK | Основная · FC6310R · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/support/product/phantom-4-rtk) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC8662460/) |
| Pocket 2 | Основная · Фото | 1/1,7″ | 9216×6912 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/pocket-2/specs) |
| Ronin 4D | Zenmuse X9-6K · Видео 6K | Полный кадр | 6008×3168 | 35,7 × 18,8 мм | Размеры DJI [1](https://www.dji.com/support/product/ronin-4d) [2](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-8K · Видео 8K | Полный кадр | 8192×4320 | 36 × 19 мм | Размеры DJI [1](https://www.dji.com/support/product/ronin-4d) [2](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-6K · Видео 16∶9 | Полный кадр | 5632×3168 | 33,5 × 18,8 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-6K · Видео 16∶9 | Super 35 | — | 22,8 × 12,8 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-8K · Видео 16∶9 | Полный кадр | 7680×4320 | 33,8 × 19 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-8K · Видео 16∶9 | Super 35 | — | 23,1 × 13 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-6K · Видео 2,39∶1 | Полный кадр | 6008×2512 | 35,7 × 14,9 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-6K · Видео 2,39∶1 | Super 35 | — | 24,3 × 10,2 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-6K · Видео 17∶9 | Super 35 | — | 24,3 × 12,8 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Ronin 4D | Zenmuse X9-8K · Видео 17∶9 | Super 35 | — | 24,5 × 13 мм | Размеры DJI [1](https://www.dji.com/ronin-4d) |
| Spark | FC1102 · Фото | 1/2,3″ | 3968×2976 | 6,17 × 4,56 мм | Данные публикации [1](https://www.dji.com/support/product/spark) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC9460411/) |
| Zenmuse H20 | Широкоугольная · Фото | 1/2,3″ | 4056×3040 | 6,29 × 4,71 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20-series/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20 | Камера с зумом · Фото | 1/1,7″ | 5184×3888 | 7,41 × 5,56 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20-series/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20N | Широкоугольная · Фото | 1/2,7″ | 1920×1080 | 5,76 × 3,24 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20n/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20N | Камера с зумом · Фото | 1/1,8″ | 2688×1512 | 7,79 × 4,38 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20n/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20N | Широкоугольный тепловизор · Штатное разрешение | ИК | 640×512 | 7,68 × 6,144 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20n/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20N | Длиннофокусный тепловизор · Штатное разрешение | ИК | 640×512 | 7,68 × 6,144 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20n/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20T | Широкоугольная · Фото | 1/2,3″ | 4056×3040 | 6,29 × 4,71 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20-series/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20T | Камера с зумом · Фото | 1/1,7″ | 5184×3888 | 7,41 × 5,56 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20-series/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H20T | Тепловизор · Штатное разрешение | ИК | 640×512 | 7,68 × 6,144 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-h20-series/specs) [2](https://support.dji.com/help/content?customId=01700008067&spaceId=17&lang=en&re=US) |
| Zenmuse H30 | Широкоугольная · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-h30-series/specs) |
| Zenmuse H30 | Камера с зумом · Фото | 1/1,8″ | 7328×5496 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-h30-series/specs) |
| Zenmuse H30T | Широкоугольная · Фото | 1/1,3″ | 8064×6048 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-h30-series/specs) |
| Zenmuse H30T | Камера с зумом · Фото | 1/1,8″ | 7328×5496 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-h30-series/specs) |
| Zenmuse H30T | Широкоугольная · Фото 12 Мп | 1/1,3″ | 4032×3024 | ≈ 9,68 × 7,26 мм | Оценка по стороннему источнику · 2,4 мкм [1](https://enterprise.dji.com/zenmuse-h30-series/specs) [2](https://doi.org/10.26240/heal.ntua.33781) |
| Zenmuse H30T | Тепловизор · Штатное разрешение | ИК | 1280×1024 | ≈ 15,36 × 12,288 мм | Расчёт по данным DJI · 12 мкм [1](https://enterprise.dji.com/zenmuse-h30-series/specs) |
| Zenmuse L1 | Картографическая RGB · Фото | 1″ | 5472×3648 | 13,13 × 8,76 мм | Размеры DJI [1](https://www.dji.com/support/product/zenmuse-l1) [2](https://support.dji.com/help/content?customId=01700003639&spaceId=17&lang=zh-CN&re=CN) |
| Zenmuse L2 | Картографическая RGB · Фото | 4/3 | 5280×3956 | ≈ 17,42 × 13,05 мм | Расчёт по данным DJI · 3,3 мкм [1](https://enterprise.dji.com/zenmuse-l2/specs) [2](https://enterprise.dji.com/zenmuse-l2) |
| Zenmuse L3 | Картографическая RGB № 1 · Фото | 4/3 | 12288×8192 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-l3/specs) |
| Zenmuse L3 | Картографическая RGB № 2 · Фото | 4/3 | 12288×8192 | Нет размеров в мм | Размеры не подтверждены [1](https://enterprise.dji.com/zenmuse-l3/specs) |
| Zenmuse P1 | Основная · Фото | Полный кадр | 8192×5460 | 35,9 × 24 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-p1/specs) |
| Zenmuse P1 | Основная · Видео · максимальная область | Полный кадр | 3840×2160 | 34 × 19 мм | Размеры DJI [1](https://enterprise.dji.com/zenmuse-p1/specs) · DJI приводит максимальную область видеозаписи. Режим 4K доступен с объективом 35 мм. |
| Zenmuse X3 | Основная · Фото | 1/2,3″ | 4000×3000 | 6,17 × 4,55 мм | Размеры DJI [1](https://www.dji.com/zenmuse-x3) [2](https://www.dji.com/support/product/inspire-1) |
| Zenmuse X4S | Основная · Фото | 1″ | 5472×3648 | 13,2 × 8,8 мм | Данные публикации [1](https://www.dji.com/zenmuse-x4s) [2](https://doi.org/10.5194/isprs-archives-XLII-2-W13-531-2019) |
| Zenmuse X5 | Основная · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/zenmuse-x5) [2](https://www.dji.com/osmo-pro-and-raw) |
| Zenmuse X5R | Основная · Фото | 4/3 | 4608×3456 | 17,3 × 13,0 мм | Размеры DJI [1](https://www.dji.com/zenmuse-x5r) [2](https://www.dji.com/osmo-pro-and-raw) |
| Zenmuse X5S | Основная · Фото 4∶3 | 4/3 | 5280×3956 | 17,3 × 13,0 мм | Данные публикации [1](https://www.dji.com/support/product/zenmuse-x5s) [2](https://doi.org/10.5194/isprs-archives-XLII-2-W13-531-2019) |
| Zenmuse X5S | Основная · Фото 16∶9 | 4/3 | 5280×2970 | 17,3 × 9,7 мм | Данные публикации [1](https://www.dji.com/support/product/zenmuse-x5s) [2](https://pmc.ncbi.nlm.nih.gov/articles/PMC9460823/) · В статье приведены размеры области кадра 16∶9. Для полного кадра 4∶3 они неприменимы. |
| Zenmuse X7 | Основная · Фото | Super 35 | 6016×4008 | 23,5 × 15,7 мм | Размеры DJI [1](https://www.dji.com/support/product/zenmuse-x7) |
| Zenmuse X7 | Основная · Видео · максимальная область | Super 35 | — | 23,5 × 12,5 мм | Размеры DJI [1](https://www.dji.com/support/product/zenmuse-x7) |
| Zenmuse XT | Тепловизор · Версия 640×512 | ИК | 640×512 | ≈ 10,88 × 8,704 мм | Расчёт по данным DJI · 17 мкм [1](https://www.dji.com/zenmuse-xt/specs) |
| Zenmuse XT | Тепловизор · Версия 336×256 | ИК | 336×256 | ≈ 5,712 × 4,352 мм | Расчёт по данным DJI · 17 мкм [1](https://www.dji.com/zenmuse-xt/specs) |
| Zenmuse XT2 | Тепловизор · Версия 640×512 | ИК | 640×512 | ≈ 10,88 × 8,704 мм | Расчёт по данным DJI · 17 мкм [1](https://www.dji.com/support/product/zenmuse-xt2) |
| Zenmuse XT2 | Тепловизор · Версия 336×256 | ИК | 336×256 | ≈ 5,712 × 4,352 мм | Расчёт по данным DJI · 17 мкм [1](https://www.dji.com/support/product/zenmuse-xt2) |
| Zenmuse XT2 | Видимый свет · Фото 12 Мп | 1/1,7″ | — | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/support/product/zenmuse-xt2) |
| Zenmuse Z3 | Зум · Фото | 1/2,3″ | 4000×3000 | Нет размеров в мм | Размеры не подтверждены [1](https://www.dji.com/zenmuse-z3/specs) |
| Zenmuse Z30 | Зум · Фото | 1/2,8″ | 1920×1080 | ≈ 5,57 × 3,13 мм | Оценка по стороннему источнику · 2,9 мкм [1](https://dl.djicdn.com/downloads/Z30/20190906/Z30_User_Manual_EN.pdf#page=14) [2](https://doi.org/10.3390/rs14194954) |

## Где ещё нужны данные

- **DJI Action 2** · Основная (Фото)
- **DJI Avata** · Основная (Фото)
- **DJI Avata 2** · Основная (Фото)
- **DJI Avata 360** · Модуль A (Панорама), Модуль B (Панорама)
- **DJI Lito 1** · Основная (Фото)
- **DJI Matrice 3D** · Телекамера (Фото)
- **DJI Matrice 3TD** · Широкоугольная (Фото), Телекамера (Фото)
- **DJI Matrice 4D** · Средняя телекамера (Фото), Телекамера (Фото)
- **DJI Matrice 4T** · Широкоугольная (Фото), Средняя телекамера (Фото), Телекамера (Фото)
- **DJI Matrice 4TD** · Широкоугольная (Фото), Средняя телекамера (Фото), Телекамера (Фото)
- **DJI Matrice 5T** · Широкоугольная (Фото), Средняя телекамера (Фото), Телекамера (Фото)
- **DJI Matrice 5TD** · Широкоугольная (Фото), Средняя телекамера (Фото), Телекамера (Фото)
- **DJI Mavic 2 Enterprise** · Камера с зумом (Фото)
- **DJI Mavic 2 Enterprise Advanced** · Видимый свет (Фото)
- **DJI Mavic 3TA** · Широкоугольная (Фото), Телекамера (Фото)
- **DJI Mavic 4 Pro** · Hasselblad (Фото)
- **DJI O3 Air Unit** · Основная (Видео)
- **DJI O4 Air Unit** · Основная (Видео 4K 4∶3)
- **DJI O4 Air Unit Pro** · Основная (Видео 4K 4∶3)
- **DJI O4 Wide Air Unit** · Основная (Видео 4K 4∶3)
- **DJI Osmo 360** · Модуль A (Панорама), Модуль B (Панорама)
- **DJI Osmo 360 II** · Модуль A (Панорама), Модуль B (Панорама)
- **DJI Osmo Action 3** · Основная (Фото)
- **DJI Osmo Action 4** · Основная (Фото)
- **DJI Osmo Action 5 Pro** · Основная (Фото)
- **DJI Osmo Action 6** · Основная (Фото)
- **DJI Osmo Nano** · Основная (Фото)
- **DJI Osmo Pocket** · Основная (Фото)
- **DJI Osmo Pocket 3** · Основная (Фото 16∶9)
- **DJI Osmo Pocket 4** · Основная (Фото 16∶9)
- **DJI Osmo Pocket 4P** · Широкоугольная (Фото 16∶9), Средняя телекамера (Фото)
- **DJI Osmo+** · X3 Zoom · FC350Z (Фото)
- **DJI Phantom 3 4K** · Основная (Фото)
- **DJI Phantom 3 Advanced** · FC300S (Фото)
- **DJI Phantom 3 SE** · Основная (Фото)
- **DJI Pocket 2** · Основная (Фото)
- **DJI Zenmuse H30** · Широкоугольная (Фото), Камера с зумом (Фото)
- **DJI Zenmuse H30T** · Широкоугольная (Фото), Камера с зумом (Фото)
- **DJI Zenmuse L3** · Картографическая RGB № 1 (Фото), Картографическая RGB № 2 (Фото)
- **DJI Zenmuse XT2** · Видимый свет (Фото 12 Мп)
- **DJI Zenmuse Z3** · Зум (Фото)

## Устройства без фиксированной съёмочной камеры

- Сменный подвес. В справочнике матриц выберите установленную камеру Zenmuse. DJI Inspire 2, DJI Matrice 100, DJI Matrice 200, DJI Matrice 200 V2, DJI Matrice 210, DJI Matrice 210 V2, DJI Matrice 210 RTK, DJI Matrice 210 RTK V2, DJI Matrice 300 RTK, DJI Matrice 350 RTK, DJI Matrice 400, DJI Matrice 600, DJI Matrice 600 Pro.
- Стабилизатор. Размер определяет выбранная камера смартфона. DJI Osmo Mobile, DJI Osmo Mobile 2.
- Комплект управления и передачи видео без собственной съёмочной камеры. DJI Lightbridge 2 + A2, DJI Lightbridge 2 + A3, DJI Lightbridge 2 + N3.

## Обновление справочника

Данные хранятся в [sensors.js](../app/src/main/assets/sensors.js). После проверки источников выполните `node tools/sync-sensors.cjs`, затем `node tests/sensors.cjs`. Проверка `node tools/sync-sensors.cjs --check` отслеживает расхождения между приложением, HTML и этой таблицей.
