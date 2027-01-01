// ES5 only. Read the bundled catalogue without opening or changing the journal.
(function () {
  'use strict'
  var field=document.getElementById('filter'), items=document.getElementById('items')
  var count=document.getElementById('count'), models=[]
  function draw(){
    var q=field.value.toLowerCase().trim(), n=0
    items.textContent=''
    models.forEach(function(m){
      if ((m.name+' '+m.aliases).toLowerCase().indexOf(q)<0) return
      var card=document.createElement('article'), h=document.createElement('h3')
      var p=document.createElement('p')
      h.textContent=m.name
      p.textContent=m.app+' · SDK '+m.sdk+' · '+m.note
      card.className='panel'
      card.appendChild(h)
      card.appendChild(p)
      items.appendChild(card)
      n++
    })
    count.textContent='Найдено моделей · '+n
  }
  var req=new XMLHttpRequest()
  req.open('GET','models.json')
  req.onerror=function(){count.textContent='Не удалось открыть справочник'}
  req.onload=function(){
    try {
      models=JSON.parse(req.responseText)
      draw()
      field.oninput=draw
    } catch (err){req.onerror()}
  }
  req.send()
})()
