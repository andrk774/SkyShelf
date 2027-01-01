'use strict'
const Core = (() => {
  const simple = s => String(s).toLowerCase().replace(/osmo\s*\+/g,'osmoplus').replace(/dji|[^a-zа-яё0-9]/g, '')
    .replace(/^m(300|350)rtk$/, 'matrice$1rtk')
  function find(models, query, group, stars) {
    const q = simple(query)
    return models.filter(m =>
      (group === 'Все' || (group === '★' ? stars.includes(m.name) :
       group==='Без SDK' ? m.sdk==='—' : m.sdk.includes(group))) &&
      (!q || [m.name,m.aliases,m.app].some(v=>simple(v).includes(q))))
  }
  function gps(s) {
    return Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat)<=90 &&
      Math.abs(s.lon)<=180 && !(s.lat===0 && s.lon===0)
  }
  function point(s,time) {
    return [time, gps(s)?s.lat:null,gps(s)?s.lon:null,...['altitude','speed','battery','voltage','temp','satellites','pitch']
        .map(k=>Number.isFinite(s[k])?s[k]:null)]
  }
  const radians = Math.PI/180
  function dist(a,b) {
    if (!a || !b || a[1]==null || b[1]==null) return 0
    const x = Math.sin((a[1]-b[1])*radians/2)**2 + Math.cos(a[1]*radians)*Math.cos(b[1]*radians)*Math.sin((a[2]-b[2])*radians/2)**2
    return 12742000*Math.asin(Math.sqrt(Math.min(1,x)))
  }
  function stats(rows) {
    const n=rows.length
    const high=k=>rows.reduce((h,p)=>p[k]==null?h:h==null?p[k]:Math.max(h,p[k]),null)
    return {duration:n?Math.max(0,(rows[n-1][0]-rows[0][0])/1000):0,
      meters:rows.reduce((m,r,i)=>m+dist(rows[i-1],r),0),alt:high(3),speed:high(4)}
  }
  function csv(rows) {
    return ['timestamp_ms,lat,lon,altitude_m,speed_m_s,battery_pct,voltage_v,temp_c,satellites,pitch_deg',
      ...rows.map(p=>p.join(','))].join('\r\n')+'\r\n'
  }
  function parseCsv(text) {
    const lines=text.trim().split(/\r?\n/)
    if(lines.shift()!==csv([]).trim() || lines.length<1 || lines.length>3600)throw Error('format')
    let prev=-1
    return lines.map(line=>{
      const p=line.split(',').map(n=>{
        if(n==='')return null
        if(!/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(n)||!Number.isFinite(Number(n)))throw Error('number')
        return Number(n)
      })
      if(p.length!==10||!Number.isSafeInteger(p[0])||p[0]<=prev||p[0]>8640000000000000 ||
        ((p[1]!==null||p[2]!==null)&&!gps({lat:p[1],lon:p[2]})) ||
        (p[5]!==null&&(p[5]<0||p[5]>100))||p.slice(3).some(n=>n!==null&&Math.abs(n)>1e6))throw Error('data')
      prev=p[0]
      return p
    })
  }
  function gpx(rows) {
    let xml='<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="SkyShelf" xmlns="http://www.topografix.com/GPX/1/1"><trk>'
    let open=false
    for (const p of rows) {
      if (p[1]==null) { if (open) xml+='</trkseg>'; open=false; continue }
      if (!open) xml+='<trkseg>'
      open=true
      xml+='<trkpt lat="'+p[1]+'" lon="'+p[2]+'"><time>'+new Date(p[0]).toISOString()+'</time></trkpt>'
    }
    return xml+(open?'</trkseg>':'')+'</trk></gpx>'
  }
  function demo() {
    return Array.from({length:91},(_,i)=>{
      const t=i/90, a=t*2*Math.PI
      return [i*1000, +(51.5+0.0005*Math.sin(a)).toFixed(6), +(-0.1+0.001*(1-Math.cos(a))).toFixed(6),
        +(23*Math.sin(a/2)).toFixed(1),+(6*Math.sin(a/2)).toFixed(1),100-Math.floor(t*12),null,null,14,null]
    })
  }
  function hashMatch(records,hex) {
    return records.filter(r=>hex===r.zip||hex===r.bin)
  }
  return {simple,find,gps,point,dist,stats,csv,parseCsv,gpx,demo,hashMatch}
})()
if(typeof module==='object') module.exports=Core
