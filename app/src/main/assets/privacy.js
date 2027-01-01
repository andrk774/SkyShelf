'use strict';
/** Exports are derived from a strict set of columns; never serialize the entire track object. */
const PublicReport=(()=>{
  const C=typeof module==='object'?require('./core.js'):Core
  function build(track,mode,zone){
    if(!['owner','client','service'].includes(mode))throw Error('Выберите вариант отчёта')
    if(zone&&(!C.gps(zone)||!Number.isFinite(zone.radius)||zone.radius<1||zone.radius>50000))throw Error('Проверьте координаты зоны и радиус от 1 до 50 000 м')
    const first=track.rows[0][0], privateCopy=mode==='owner'
    let hidden=0
    const rows=track.rows.map(row=>{
      const [time,lat,lon,height,speed,battery,voltage,temp,satellites,pitch]=row
      const item=privateCopy?{utc_ms:time}:{elapsed_ms:time-first}
      if(mode==='service')return {...item,battery,voltage,temp,satellites}
      const covered=lat!=null&&zone&&C.dist([0,zone.lat,zone.lon],row)<=zone.radius
      if(covered)hidden++
      if(lat!=null&&!covered){item.lat=lat;item.lon=lon}
      return {...item,height,speed,pitch}
    })
    return {title:privateCopy?track.name:'Выезд 01',mode,
      excluded:['заметки','имя профиля','серийные номера',...privateCopy?[]:['исходное название','точная дата и время'],
        ...mode==='service'?['координаты','высота','скорость','подвес']:['показатели батареи','спутники']],
      masked: hidden,rows}
  }
  function open(){
    const el=$('privacy')
    el.innerHTML=`<h1>Копия для передачи</h1>
      <p>Здесь вы можете проверить всё содержимое отчёта. Не отправляйте исходный трек вместо подготовленной копии.</p>
      <div class="panel"><label>Запись<select id="shareTrack">${[demo,...historyRows].map((t,i)=>`<option value="${i}">${e(t.name)}</option>`).join('')}</select></label>
      <label>Для кого<select id="shareMode"><option value="service">Сервис · батарея без мест</option><option value="client">Клиент · путь без даты</option><option value="owner">Себе · исходное время и название</option></select></label>
      <details><summary>Зона скрытия координат</summary>
      <p>Удаляются только точки внутри окружности. По соседним точкам всё ещё можно предположить место. Для полного скрытия выберите «Сервис».</p>
      <label>Широта<input id="zoneLat" inputmode="decimal"></label><label>Долгота<input id="zoneLon" inputmode="decimal"></label>
      <label>Радиус, м<input id="zoneRadius" inputmode="decimal"></label>
      <button id="centerFirst">Центр по первой точке · 500 м</button></details>
      <button class="action" id="buildReport">Показать содержимое</button>
      <output role="status" id="shareWarn"></output></div>
      <div class="panel" hidden id="readyReport"><small id="reportMeta"></small>
      <textarea readonly rows="10" id="fullReport" aria-label="Содержимое отчёта"></textarea>
      <button id="saveReport">Сохранить JSON</button></div>${btn('desk','К инструментам')}`
    const selectedTrack=()=>[demo,...historyRows][+$('shareTrack').value]
    const clear=()=>{$('readyReport').hidden=true;$('fullReport').value='';$('shareWarn').textContent=''}
    el.oninput=clear
    $('centerFirst').onclick=()=>{
      clear()
      const p=selectedTrack()?.rows.find(r=>r[1]!=null)
      if(!p){$('shareWarn').textContent='Нет GPS';return}
      $('zoneLat').value=p[1];$('zoneLon').value=p[2];$('zoneRadius').value=500
    }
    $('buildReport').onclick=()=>{
      clear()
      try{
        const parts=['zoneLat','zoneLon','zoneRadius'].map(id=>$(id).value.trim().replace(',','.'))
        if(parts.some(Boolean)&&parts.some(p=>!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(p)))throw Error('Заполните три поля зоны числами или очистите их')
        const [lat,lon,radius]=parts.map(Number)
        const report=build(selectedTrack(),$('shareMode').value,parts.some(Boolean)?{lat,lon,radius}:null)
        $('reportMeta').textContent=`Скрыто точек в зоне · ${report.masked}. Исключены ${report.excluded.join(', ')}.`
        $('fullReport').value=JSON.stringify(report,null,2)
        $('readyReport').hidden=false
      }catch(err){
        const ids=['zoneLat','zoneLon','zoneRadius']
        const invalid=ids.find((id,i)=>{
          const s=$(id).value.trim().replace(',','.')
          return !/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(s)||Math.abs(+s)>[90,180,50000][i]||(i===2&&+s<1)
        })
        if(invalid)window.deskInvalid?.(invalid,err.message)
        $('shareWarn').textContent=err.message
      }
    }
    $('saveReport').onclick=()=>{if($('fullReport').value)Sky.save('json',$('fullReport').value)}
  }
  return {build,open}
})()
if(typeof module==='object')module.exports=PublicReport
