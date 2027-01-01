# Совместимость DJI с Android

В [каталоге](app/src/main/assets/models.json) 79 моделей и три комбинации Lightbridge 2 с полётными контроллерами. Название штатного приложения показывает, где DJI документирует работу с устройством. Версия SDK указывает, в какой ветке DJI описывает модель для сторонних разработчиков. Это разные сведения. Например, DJI Fly работает и с Mini 2, и с Mini 2 SE, но только Mini 2 отдельно указан в проверенной документации MSDK 4.

[Камеры и размеры матриц](docs/cameras.md) указаны отдельно для каждого объектива и режима. Наличие камеры в справочнике не подтверждает управление через SDK.

| Поле SDK | Записей | Значение |
|---|---:|---|
| 4 | 45 | Устройство или комплект указан в документации Android MSDK 4 |
| 5 | 16 | Модель или её серия есть в таблице совместимости Android MSDK 5.21.0 |
| 4+5 | 1 | Matrice 300 RTK указан в обеих ветках. Выбор зависит от пульта и прошивки |
| — | 20 | Найдена привязка к приложению DJI, отдельное подтверждение MSDK отсутствует |

Прочерк в поле приложения означает, что среди перечисленных приложений не выбрано подтверждённое для этой модели. Поиск учитывает и сокращения. Названия комплектов поставки и варианты отделки не считаются отдельными моделями. В каталог не входят отдельные камеры, очки, радиомодули и пульты. Для них проверяйте совместимость вместе с аппаратом.

## Как выбрать подключение

1. Сверьте полное название аппарата и пульта, включая SE, Pro, RTK и поколение. Например, указание RC Pro для Mini 3 Pro не распространяется на обычный DJI RC.
2. Для ветки 5 сравните версии аппарата и пульта с одной строкой [таблицы DJI 5.21.0](https://developer.dji.com/doc/mobile-sdk-tutorial/en/#supported-product-list-and-firmware-version). В карточке приведена версия из таблицы. DJI в этой таблице не объявляет её универсальным минимумом. Не изменяйте прошивку только ради совпадения с числом в карточке.
3. Для ветки 4 смотрите [способы подключения по USB и Wi-Fi](https://developer.dji.com/mobile-sdk/documentation/application-development-workflow/workflow-run.html) и руководство для своей модификации пульта. При USB-подключении нужен кабель передачи данных. У пультов со встроенным экраном отдельно уточните возможность установки сторонних приложений.
4. До подключения подтвердить доступность камеры, телеметрии и команд для конкретной связки нельзя. Карточка описывает сведения DJI. Она не подтверждает испытание в SkyShelf. Для ручных стабилизаторов полётные функции неприменимы.

## Первичные источники

- [Android MSDK 4.18](https://github.com/dji-sdk/Mobile-SDK-Android/releases/tag/v4.18), [перечень оборудования](https://developer.dji.com/mobile-sdk/documentation/introduction/product_introduction.html) и [Android API Model](https://developer.dji.com/api-reference/android-api/BaseClasses/DJIBaseProduct.html#djimodelnamestring). Таблица оборудования старше выпуска 4.18. Перечень дополнен по API, в частности для Air 2S, Mini 2, Mini SE и Osmo. Объявление модели в API не гарантирует поддержку каждой команды. Для P4 Multispectral см. также [API камеры](https://developer.dji.com/api-reference/android-api/Components/Camera/DJICamera.html).
- [Android MSDK 5](https://github.com/dji-sdk/Mobile-SDK-Android-V5/blob/dev-sdk-main/README_EN.md) и [история версий](https://developer.dji.com/doc/mobile-sdk-tutorial/en/). Серии M30 и Mavic 3 Enterprise разделены на модели по страницам [Matrice 30](https://enterprise.dji.com/matrice-30/faq) и [Mavic 3 Enterprise](https://enterprise.dji.com/mavic-3-enterprise/downloads). Указание Mavic 3 Enterprise не охватывает потребительскую серию Mavic 3.
- Страницы загрузки [DJI GO](https://www.dji.com/downloads/djiapp/dji-go-3), [DJI GO 4](https://www.dji.com/downloads/djiapp/dji-go-4), [DJI Fly](https://www.dji.com/downloads/djiapp/dji-fly) и [DJI Pilot](https://www.dji.com/downloads/djiapp/dji-pilot). Для старых Osmo и Phantom 3 использованы также описания соответствующих серий. Указано одно основное приложение, даже если DJI указывает несколько, как у Matrice 600 Pro.
- DJI Pilot 2 описан в документации [M300](https://www.dji.com/downloads/products/matrice-300), [M350](https://enterprise.dji.com/matrice-350-rtk/faq), [M400](https://enterprise.dji.com/matrice-400/faq), [Matrice 4](https://enterprise.dji.com/matrice-4-series/faq), [Dock 3 и 4D/4TD](https://enterprise.dji.com/dock-3/faq), [Matrice 5T](https://enterprise.dji.com/matrice-5t/faq) и [Mavic 3M](https://ag.dji.com/mavic-3-m/faq). Приложение может быть предустановлено на пульте.

Ссылки ведут на обновляемые страницы DJI. Версии 4.18 и 5.21.0 относятся к источникам справочника. Версии библиотек конкретной сборки SkyShelf сверяйте с [конфигурацией приложения](app/build.gradle).
