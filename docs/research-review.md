# Независимая рецензия и сравнение выпусков

Инструмент работает локально на Python 3.9+. Результаты пишутся в новые файлы. Онлайн-доступ и APK не нужны. Для команды `precision` потребуется Node.js, для `check-pdf` нужен pdftotext. Команды запускаются из корня SkyShelf.

## Проверить карточку

Экспортируйте заметки из SkyShelf. Из первой команды возьмите ID и точную цитату. Передайте рецензенту исходный экспорт и укажите согласованный псевдоним автора.

```sh
python3 tools/research_review.py list export.json
python3 tools/research_review.py review export.json --id abc --author Лев --reviewer Ира --field claim --quote 'дата выпуска' --comment 'Уточнить дату' --argument 'Указана дата документа, выпуск не датирован' --out ira.json
python3 tools/research_review.py verify export.json ira.json --author Лев
```

Для второго отзыва используйте другое имя файла. В verify можно перечислить несколько отзывов. SHA-256 связывает отзыв со всеми полями карточки и цепочкой её источников. Изменение любой такой записи требует повторного рассмотрения. Смена порядка заметок допустима. Автор в экспорте отсутствует. Участники сами указывают разные имена, проверка не удостоверяет личность и не подписывает комментарий. Отзывы храните отдельно от импорта заметок.

## Сопоставить выпуски

```sh
python3 tools/research_review.py coverage --out releases.html
python3 tools/research_review.py coverage --catalog known.json --out checked.html
python3 -B -m unittest discover -s tests -p test_research_review.py
```

Откройте HTML локально. Необязательный known.json содержит массив записей с названием приложения, версией, источником и по возможности строкой кода сборки.

```json
[{"app":"DJI GO","version":"3.1.50","code":"35020844","source":"research-data.json"}]
```

Без `code` совпадение учитывается по приложению и версии. Повторные ссылки на одну позицию объединяются. Пользовательский каталог выводится отдельно. У DJI GO 3.1.50 обнаружены два кода сборки, 35020844 и 35020848. Для 27 прошивок идентификатором служит SHA-256 BIN, время сборки берётся по совпадению хеша.

### Что охватывают 19 APK

На 1 января 2027 года в [указатель PDF](../tools/research_sources.json) включены 311 строк с версией Android из 39 разных журналов DJI. У каждой строки есть номер страницы PDF, название приложения и полная версия. Для каждого документа сохранены URL и SHA-256. Обработаны только строки явного объявления версии. Условия «или выше», даты прошивок, iOS и ссылки на DJI Pilot в подсчёт не входят. Для версии GO 2.4.1 использовано [отдельное сообщение DJI](https://www.dji.com/newsroom/news/dji-releases-new-firmware-for-phantom-3-professional-advanced). В HTML доступны ссылки на страницы PDF.

| Приложение | В выборке APK | Версий в выборке | Упомянуто DJI | Из них в выборке | Всего разных версий по всем источникам |
|---|---:|---:|---:|---:|---:|
| DJI GO | 17 | 16 | 21 | 3 | 38 |
| DJI GO 4 | 1 | 1 | 33 | 1 | 33 |
| DJI Fly | 1 | 1 | 68 | 1 | 68 |
| Всего | 19 | 18 | 122 | 5 | 139 |

В последнем столбце объединены выборка, указанные источники DJI и 20 меток версий из [публичного каталога APKGold](https://dji-go-for-products-before-p4.apkgold.in/) с [его второй страницей](https://dji-go-for-products-before-p4.apkgold.in/ajax/versions.php?apk_id=4625). В объединении 121 пробел по версии. Список ограничен проверенными публикациями. Он не устанавливает весь тираж APK, число региональных сборок или их коды. Архивные названия могут отличаться от манифестов. Для получения приложения пользуйтесь официальным сайтом DJI.

Если у вас есть сохранённый PDF, команда ниже сверит хеш и заново прочитает номера версий и страниц через `pdftotext -layout` из Poppler. Подходит, например, [журнал Phantom 3 Advanced](https://dl.djicdn.com/downloads/phantom_3/20170706/Phantom+3+Advanced+Release+Notes.pdf). Для другой редакции нужен новый разбор.

```sh
python3 tools/research_review.py check-pdf Advanced.pdf
python3 tools/research_review.py check-study ../phantom3-study
```

Вторая команда опциональна. Она сверяет приложение, версию, код сборки, SHA-256 и индексы присутствия файлов по трём таблицам прежнего исследования — `android_catalog.json`, `apk_study/coverage.json` и `apk_study/files.json`. Внешние каталоги с исходным кодом, APK и BIN не читаются.

### Поддержка примеров и уведомления

На дату сверки [GitHub API](https://api.github.com/orgs/dji-sdk/repos?per_page=100) вернул `archived=false` для всех семи рассматриваемых репозиториев. В [DJI-Cloud-API-Demo](https://github.com/dji-sdk/DJI-Cloud-API-Demo#readme) и [Cloud-API-Demo-Web](https://github.com/dji-sdk/Cloud-API-Demo-Web#readme) DJI объявила прекращение поддержки с 10 апреля 2025 года. Для новых работ смотрите [документацию](https://developer.dji.com/doc/cloud-api-tutorial/en/) и [Cloud API 2](https://github.com/dji-sdk/Cloud-API-2). Автоматической взаимозаменяемости нет. [Mobile-SDK-Tutorial](https://github.com/dji-sdk/Mobile-SDK-Tutorial#readme) помечен Deprecated и отсылает к [урокам для Android и iOS](https://developer.dji.com/mobile-sdk/documentation/introduction/index.html). Старая дата отправки кода сама по себе не доказывает прекращения поддержки.

При желании сохраните JSON по ссылке GitHub API в файл `repos.json` и пересоберите отчёт. В столбце «Статус GitHub» появится признак архива из этой выгрузки. При изменении даты отправки отчёт напомнит о ручной проверке README. Заявление разработчика остаётся зафиксированным на исходную дату. Если проект отсутствует в выгрузке, его текущий статус неизвестен.

```sh
python3 tools/research_review.py coverage --repositories repos.json --out projects.html
```

Указатель в HTML связывает конкретные коды сборок со следующими источниками.

- В 19 APK отмечен [AMap Gradient](https://a.amap.com/lbs/static/unzip/Android_Map_Doc/3D/com/amap/api/maps/model/Gradient.html), в 13 ещё и GLAnimation в пространстве AutoNavi/AMap. Общие права описаны в [разделе 7 условий AMap](https://lbs.amap.com/pages/terms/). Версия SDK, лицензия конкретной поставки и отдельные условия GLAnimation не установлены.
- В разметке редактора GO 3.1.8 найден [RecyclerView из Support v7](https://android.googlesource.com/platform/frameworks/support/+/android-7.0.0_r1/v7/recyclerview/src/android/support/v7/widget/RecyclerView.java), в 3.1.83 — [AndroidX](https://android.googlesource.com/platform/frameworks/support/+/androidx-main/recyclerview/recyclerview/src/main/java/androidx/recyclerview/widget/RecyclerView.java). Заголовки эталонных файлов указывают The Android Open Source Project, 2013 и 2018 годы соответственно, и [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Соответствие имён приведено в [документации Android](https://developer.android.com/jetpack/androidx/migrate/class-mappings).
- Для остальных макетов учтено только наличие файла. Указатель выбранных компонентов не заменяет полную проверку комплекта уведомлений каждой версии.

## Изменения по выпускам Phantom 3

Разверните выпуск под таблицей `coverage`, чтобы увидеть цитаты и спорные места. Отдельная команда `changes` сохраняет ту же разбивку по пунктам в JSON.

```sh
python3 tools/research_review.py changes --out changes.json
python3 tools/research_review.py changes --pending --out decisions.json
python3 tools/research_review.py coverage --decisions decisions.json --out reviewed.html
python3 tools/research_review.py changes --decisions decisions.json --out reviewed.json
```

Перед третьей командой отредактируйте заготовку `decisions.json`. Сохраните название модели, версию, SHA-256 BIN и точный текст. Задайте `kind` из таблицы, укажите документ и страницу в `source`, приведите обоснование в `reason`. Удалите строки без решения. Для пересмотра другого пункта возьмите поля `name`, `version`, `bin` и `items[].text` из `changes.json`. Неоднозначные цитаты, повторные или устаревшие решения отклоняются. Исходная оценка сохраняется в `previous`. Содержание указанных источников проверяет рецензент.

| Тип пункта | Код | Исходный подсчёт |
|---|---|---:|
| Новая функция | `feature` | 10 |
| Исправление | `fix` | 18 |
| Явно указанная известная проблема | `issue` | 0 |
| Условие или ограничение | `condition` | 7 |
| Другое изменение | `change` | 28 |
| Спорное место | `disputed` | 2 |

Учтены 65 пунктов из сводок `firmware.json` и дополнительных упоминаний «Various bug fixes.» из `research.js` для Advanced 1.2.7 и Professional 1.2.6. Общая фраза об исправлениях даёт один пункт на выпуск. Число дефектов неизвестно. Перечень с одним общим глаголом считается одним пунктом. Независимые утверждения внутри предложения разделены вручную. У 1.8.80 отдельно посчитаны три изменения, исправление предпросмотра и условие обновления пульта.

У 1.3.20 обеих модификаций упоминание логотипа при ошибке видеовыхода оставлено спорным. Нулевое число известных проблем говорит только об отсутствии однозначных формулировок в выдержках. Новая, ещё не размеченная фраза попадёт на ручную проверку. Если сводки нет, вместо чисел показываются прочерки, в JSON поле `counts` равно `null`.

## Сопоставить обозначения модулей

```sh
python3 tools/research_review.py modules A-1.11.20 P-1.11.20 --out pair.json
python3 tools/research_review.py modules A-1.11.20 sample.json --out pair-local.json
```

Вместо каждого ключа каталога можно передать JSON с полем `blocks`. Для каждой строки нужны `id`, `version`, `size` в байтах и необязательный `sha256`. Пример строки без хеша с условным размером в один байт.

```json
{"blocks":[{"id":"VPS sonar","version":"01.00.0519","size":1}]}
```

Таблица `coverage` связывает 24 ID из 489 записей с обозначениями [справочника сообщества o-gs](https://github.com/o-gs/dji-firmware-tools/wiki/DJI-Firmwares) для P3S_FW и P3X_FW. Например, `1701`, `m1701`, `VPS sonar` и `Дальномер` обозначают одну строку. Общее название `ESC firmware` подходит четырём каналам, поэтому потребуется ID. У разных ревизий батареи и контроллеров сохраняются свои номера. Без двух хешей одинаковый размер не доказывает совпадения содержимого. Сопоставление ограничено этой таблицей и не подтверждает совместимость деталей и установку прошивок.

## Точность учебных расчётов

Для этой команды требуется Node.js 18+ с доступом к локальному `research.js`. Она запускает шесть учебных моделей SkyShelf на искусственных данных. Файл с настройками необязателен.

```sh
python3 tools/research_review.py precision --out precision.html
python3 tools/research_review.py precision --inputs inputs.json --out custom.html
```

Пример `inputs.json` со значениями по умолчанию в порядке полей вкладки «Опыты».

```json
{
  "angle":[350,8191],
  "lens":[4,1,26,6.2,12,0.1],
  "sensor":[-14,25,6000,0,0,0],
  "threshold":[2.3456,40,40],
  "card":[2,7],
  "raw":[5,0,16383,1,25,3,0.1,8],
  "empty":false,
  "noCard":false,
  "saturated":false
}
```

Можно задавать отдельные опыты. Шаг и диапазон каждого поля проверяются. Для каждого результата указаны шаг входа, разрядность или способ округления. Поле зрения сопровождается интервалом при допущении, что ширина и EFL округлены до ближайшей отметки. Границы округлены наружу до 0,1°. Шаг задания и квантование не определяют физическую точность. Отдельная проверка JPEG зависит от кодека браузера и в расчёты на ПК не входит.

Готово 52,60,144,200,214,225,226,234
