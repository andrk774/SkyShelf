# Открытые примеры DJI и границы их применения

SkyShelf использует публичные интерфейсы для самостоятельной разработки. На страницах [DJI GO](https://www.dji.com/downloads/djiapp/dji-go-3), [DJI GO 4](https://www.dji.com/downloads/djiapp/dji-go-4) и [DJI Fly](https://www.dji.com/downloads/djiapp/dji-fly) DJI публикует приложения и сведения о совместимости. В проверенных официальных источниках нет полного исходного кода этих Android-клиентов. Состав сторонних библиотек каждого конкретного APK по этим страницам установить нельзя.

[Каталог открытых компонентов DJI](https://www.dji.com/opensource) содержит отдельные пакеты по аппаратным платформам. Например, для LC1860 перечислены BusyBox и mmc-utils, для CrystalSky — Linux и U-Boot. По этому списку нельзя делать выводы об устройстве редактора видео, алгоритмах съёмки или серверной части DJI Fly.

## Как связаны продукты, интерфейс и SDK

| Сценарий | Официальный материал | Что можно использовать |
|---|---|---|
| Старые Phantom, Inspire, Mavic и Osmo | [Android MSDK 4](https://github.com/dji-sdk/Mobile-SDK-Android), [лицензия](https://github.com/dji-sdk/Mobile-SDK-Android/blob/master/LICENSE.txt) | Примеры регистрации, подключения, камеры, подвеса и видеопотока опубликованы под MIT. Библиотека MSDK распространяется по EULA DJI. |
| Интерфейс ветки 4 | [UX SDK Android 4.16.2](https://github.com/dji-sdk/Mobile-UXSDK-Android), [лицензия](https://github.com/dji-sdk/Mobile-UXSDK-Android/blob/master/LICENSE.txt) | Демонстрационный проект доступен под MIT. Для самой библиотеки виджетов действуют условия DJI. Номер версии UX SDK может отличаться от MSDK. |
| Изменяемые виджеты | [UX SDK Beta Android](https://github.com/dji-sdk/Mobile-UXSDK-Beta-Android), [MIT](https://github.com/dji-sdk/Mobile-UXSDK-Beta-Android/blob/master/LICENSE.txt) | Доступен код модулей камеры, карты, полётных данных и обучения. В [зависимостях ядра](https://github.com/dji-sdk/Mobile-UXSDK-Beta-Android/blob/master/android-uxsdk-beta-core/build.gradle) указан MSDK 4.16.4, хотя интерфейс называется UX SDK 5.0. |
| Новые поддерживаемые аппараты | [Android MSDK 5](https://github.com/dji-sdk/Mobile-SDK-Android-V5/blob/dev-sdk-main/README_EN.md), [пример UX](https://github.com/dji-sdk/Mobile-SDK-Android-V5/tree/dev-sdk-main/SampleCode-V5/android-sdk-v5-uxsdk), [лицензия](https://github.com/dji-sdk/Mobile-SDK-Android-V5/blob/dev-sdk-main/LICENSE.txt) | Образцы V5, включая модуль интерфейса для воздушных аппаратов, опубликованы под MIT. Бинарная библиотека MSDK лицензируется отдельно. |
| Видео | [Исходники FFmpeg у DJI](https://github.com/dji-sdk/FFmpeg) | В LICENSE.txt обеих веток DJI сообщает о динамической линковке с FFmpeg под LGPL 2.1. Перед распространением учитывайте лицензии и состав фактической сборки. |
| Проверка подключения в лаборатории | [Android Bridge App](https://github.com/dji-sdk/Android-Bridge-App), [MIT](https://github.com/dji-sdk/Android-Bridge-App/blob/master/LICENSE) | Пример для отладки с физическим пультом, Android-устройством и вторым устройством или эмулятором в одной сети. Совместимость с конкретным пультом и версией SDK требует проверки. |

Это карта источников. Наличие примера не означает его включение в SkyShelf. Фактические зависимости перечислены в [app/build.gradle](app/build.gradle). Определять ветку по названию приложения DJI нельзя. В частности, для Mini 2 подходит ветка 4, для Mini 3 — ветка 5, а для Mini 2 SE публичная поддержка отдельно не подтверждена. Подробности приведены в [каталоге моделей](MODELS.md).

## Что дают публичные API

В MSDK 5 [KeyManager](https://developer.dji.com/doc/mobile-sdk-tutorial/en/Mobile-SDK/tutorials/keymanager.html) позволяет запрашивать и отслеживать доступные свойства устройства. DJI отдельно описывает [отображение видеопотока](https://developer.dji.com/doc/mobile-sdk-tutorial/en/Mobile-SDK/tutorials/video-stream/video-stream2.html) и [работу с медиафайлами](https://developer.dji.com/doc/mobile-sdk-tutorial/en/Mobile-SDK/tutorials/media-file.html). Получение живого изображения само по себе не подтверждает возможность выгрузить оригинал записи. Для каждой операции нужны проверка доступности и обработка ответа SDK.

[Образец Flight Record в MSDK 5](https://developer.dji.com/doc/mobile-sdk-tutorial/en/Mobile-SDK/tutorials/flight-record.html) показывает получение путей к журналу приложения и архиву полётного контроллера. Для анализа файлов DJI отдельно публикует [FlightRecordParsingLib](https://github.com/dji-sdk/FlightRecordParsingLib) с [описанием релиза](https://github.com/dji-sdk/FlightRecordParsingLib/blob/master/ReleaseNote.md) и [условиями для отдельных компонентов](https://github.com/dji-sdk/FlightRecordParsingLib/blob/master/LICENSE.txt). Руководство описывает формат журнала 13 и отдельный ключ приложения типа Open API. Это библиотека на C++ с обращением к сервису DJI. Из документации не следует гарантия автономного чтения всех журналов GO, GO 4 и Fly на Android. Импорт личных полётных записей для этого обзора не проводился.

## Условия использования

- При включении существенных фрагментов MIT-примеров сохраните уведомление об авторских правах и текст лицензии. Зависимости проверяйте по их собственным лицензиям.
- Для бинарных библиотек применяйте [EULA DJI](https://developer.dji.com/policies/eula/), особенно раздел 3 о предоставленных правах и ограничениях. Условия примеров не дают права публиковать оригинальные APK, их ресурсы или отдельную копию SDK.
- Для регистрации SDK используйте ключ, выданный для соответствующего приложения. Не добавляйте рабочие ключи и журналы с координатами в публичный репозиторий. Перед выпуском проверьте, какие сведения получают DJI и другие поставщики, и какие уведомления и согласия требуются.
