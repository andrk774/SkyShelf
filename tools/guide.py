"""Generate a standalone compatibility list from the Android app's own catalog."""
from html import escape
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
assets = root / "app/src/main/assets"
models = json.loads((assets / "models.json").read_text(encoding="utf-8"))
items = []
for model in models:
    name, app, sdk, note, url, aliases = (
        escape(model[k]) for k in ("name","app","sdk","note","url","aliases"))
    supported = "MSDK "+sdk if sdk!="—" else "Нет подтверждения SDK"
    items.append(f'''<article data-sdk="{sdk}" data-alias="{aliases}">
    <div class="badge">{supported}</div>
    <h3>{name}</h3><b>{app if app!="—" else "Приложение не указано"}</b>
    <p>{note}</p><a href="{url}" rel="noreferrer">Источник DJI</a></article>''')

page = '''<!doctype html><html lang="ru"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SkyShelf · Совместимость с DJI</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:1100px;padding:18px;color:#112930;font:16px/1.5 system-ui;background:#f1f5f4}
header{background:#102c34;color:white;border-radius:26px;padding:24px;overflow:hidden}
header svg{width:min(40%,380px);float:right;margin:10px}
header b{color:#68ebc3}h1,h3{letter-spacing:-.6px;line-height:1.2}
h3{font-size:21px;margin:12px 0 6px}h1{margin:10px 0}
a{color:#006857;font-weight:650}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:12px}
article,details{padding:18px;background:white;border:1px solid #d7e2e1;border-radius:18px}
article{display:flex;align-items:flex-start;flex-direction:column}
article a{margin-top:auto}article p{color:#435c60}details{margin:14px 0}
summary{font-weight:650;cursor:pointer}nav{display:flex;gap:10px;flex-wrap:wrap}
input,select{background:white;border:1px solid #bccfcc;border-radius:12px;padding:12px;font:inherit;max-width:100%}
input{flex:1;min-width:180px}.badge{font-size:13px;font-weight:700;color:#006556;background:#def6ed;padding:5px 10px;border-radius:8px}
[data-sdk="—"] .badge{background:#fff0d8;color:#81471a}article[hidden]{display:none}
@media(max-width:600px){header svg{float:none;width:100%;margin:0}h1{font-size:25px}}
</style>
<header>DRONE<b>SkyShelf 1.1.1 · Android</b><h1>Какую версию выбрать для DJI</h1>
<p>Найдите модель по наклейке на корпусе. Проверьте пульт, версию прошивки и ограничения DJI. Упоминание в списке SDK не гарантирует работу всех функций на конкретном устройстве.</p></header>
<details open><summary>Установка и подключение</summary>
<p>Для работы с личным сервером установите SkyShelf-1.1.1-hub.apk. Для работы без разрешения на интернет выберите SkyShelf-1.1.1-offline.apk. Нужен Android 8 или новее. Выберите один вариант. В автономной версии работают каталог, медиа, демо, архив прошивок и журнал SkyShelf. Для запуска штатного приложения DJI установите его отдельно.</p>
<p>Для связи с пультом нужен вариант с собственным ключом <a href="https://developer.dji.com/user/apps/">DJI Developer</a>. Для SDK 4 пакет app.skyshelf.v4, для SDK 5 пакет app.skyshelf.v5. Инструкции лежат в V4.md и V5.md в архиве проекта. На телефонах со страницами памяти 16 КБ возможны ограничения нативных библиотек DJI.</p>
<p>Если стоит отметка «Нет подтверждения SDK», доступна справочная карточка. Для полёта и обновлений используйте штатные средства DJI.</p></details>
<nav><input type="search" id="q" aria-label="Поиск" placeholder="Название модели или приложения">
<select id="filter" aria-label="Ветка SDK"><option value="">Все записи</option><option value="4">MSDK 4.18</option><option value="5">MSDK 5.21.0</option><option value="—">Нет подтверждения SDK</option></select></nav>
<p id="count"></p><main>CARDS</main>
<script>
const q=document.getElementById('q'), branch=document.getElementById('filter')
const norm=s=>s.toLowerCase().replace(/[^a-zа-яё0-9]/g,'')
function apply(){
 let found=0
 for(const card of document.querySelectorAll('article')){
  card.hidden=!card.dataset.sdk.includes(branch.value)||!norm(card.querySelector('h3').textContent+card.dataset.alias+card.querySelector('b').textContent).includes(norm(q.value))
  if(!card.hidden)found++
 }
 document.getElementById('count').textContent='Найдено · '+found
}
q.oninput=branch.onchange=apply
apply()
</script></html>'''
out = root / ".work"
out.mkdir(exist_ok=True)
(out / "SkyShelf-guide.html").write_text(page.replace("DRONE", (assets/"drone.svg").read_text(encoding="utf-8"))
    .replace("CARDS","".join(items)), encoding="utf-8")
