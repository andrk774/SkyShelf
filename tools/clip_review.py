#!/usr/bin/env python3
"""Offline review of a local recording. Only a new directory can receive output."""
import argparse
from array import array
from fractions import Fraction
from html import escape
import json
import math
import operator
import os
from pathlib import Path
import shutil
import subprocess
import sys
from urllib.parse import quote

MAX_FRAMES = 18000
MAX_SECONDS = 1800
WAVE_HZ = 50
PIXELS = 24 * 14 * 3


def source(path):
    # Restrict input to self-contained movie containers. No network or playlist demuxers.
    return ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm', '-i', str(path.resolve())]


def run(tool, *args):
    process = subprocess.run([tool, '-v', 'error', *args], stdin=subprocess.DEVNULL,
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if process.returncode:
        raise ValueError(process.stderr.decode('utf-8', 'replace')[-800:] or f'{tool} failed')
    return process.stdout


def encode(path, *args):
    return run('ffmpeg', '-nostdin', '-n', '-threads', '2', '-filter_threads', '1',
               '-filter_complex_threads', '1', '-copyts', *source(path), *args)


def probe(path, *args):
    return json.loads(run('ffprobe', '-threads', '2', *args, '-of', 'json', *source(path)))


def timestamps(path, track):
    entries = 'frame=best_effort_timestamp_time,duration_time,pkt_duration_time,nb_samples'
    limit = MAX_FRAMES + 2 if track == 'v:0' else 200000
    frames = probe(path, '-select_streams', track, '-show_frames', '-show_entries', entries,
                   '-read_intervals', f'%+#{limit}')['frames']
    if not frames or len(frames) >= limit - 1:
        raise ValueError('Нет кадров или превышен лимит. Выберите более короткий фрагмент.')
    if any('best_effort_timestamp_time' not in f for f in frames):
        raise ValueError('Отсутствуют метки времени кадров')
    pts = [float(f['best_effort_timestamp_time']) for f in frames]
    if not all(map(math.isfinite, pts)) or any(b <= a for a, b in zip(pts, pts[1:])):
        raise ValueError('Некорректный порядок кадров')
    return pts, frames[-1]


def end_time(pts, last, stream):
    duration = last.get('duration_time') or last.get('pkt_duration_time')
    if duration and float(duration) > 0:
        return pts[-1] + float(duration), False
    if last.get('nb_samples') and stream.get('sample_rate'):
        return pts[-1] + int(last['nb_samples']) / int(stream['sample_rate']), False
    if stream.get('duration') not in (None, 'N/A') and pts[0] + float(stream['duration']) > pts[-1]:
        return pts[0] + float(stream['duration']), False
    if len(pts) < 2:
        raise ValueError('Неизвестна длительность единственного кадра')
    return pts[-1] + (pts[-1] - pts[-2]), True


def inspect(path):
    streams = probe(path, '-show_entries',
                    'stream=codec_type,time_base,sample_rate,duration:stream_disposition=attached_pic')['streams']
    video = next((s for s in streams if s['codec_type'] == 'video'), None)
    audio = next((s for s in streams if s['codec_type'] == 'audio'), None)
    if not video or video.get('disposition', {}).get('attached_pic'):
        raise ValueError('Первая видеодорожка отсутствует или содержит только обложку')
    pts, last = timestamps(path, 'v:0')
    finish, estimate = end_time(pts, last, video)
    timing = {'video_start': pts[0], 'video_end': finish, 'estimated_end': estimate}
    if audio:
        samples, last_audio = timestamps(path, 'a:0')
        audio_end, estimated = end_time(samples, last_audio, audio)
        timing.update(audio_start=samples[0], audio_end=audio_end, estimated_end=estimate or estimated,
                      start_offset_ms=round(1000 * (samples[0]-pts[0]), 3),
                      end_offset_ms=round(1000 * (audio_end-finish), 3))
    origin = min(pts[0], timing.get('audio_start', pts[0]))
    duration = max(finish, timing.get('audio_end', finish)) - origin
    if not 0 < duration <= MAX_SECONDS:
        raise ValueError('Допустима длительность до 30 минут')
    # Quantisation by a single container tick can alternate e.g. 33 and 34 ms for CFR.
    steps = [b-a for a, b in zip(pts, pts[1:])]
    tolerance = float(Fraction(video['time_base'])) + .000002
    variable = max(steps)-min(steps) > tolerance if len(steps) >= 2 else None
    return dict(timing=timing, origin=origin, duration=round(duration, 6),
                pts=[round(n-origin, 6) for n in pts], variable=variable)


def cut(path, info, output, start, end, fade):
    if not (0 <= start < end <= info['duration'] and 0 <= fade <= (end-start)/2):
        raise ValueError('Проверьте границы и длительность плавного перехода')
    t = info['timing']
    begin, finish = start + info['origin'], end + info['origin']
    if not any(start <= p < end for p in info['pts']):
        raise ValueError('В выбранном интервале нет видеокадров')
    filters = f'start={begin:.6f}:end={finish:.6f}'
    args = ['-map', '0:v:0', '-vf', f'trim={filters},setpts=PTS-({begin:.6f})/TB',
            '-fps_mode', 'passthrough', '-enc_time_base:v', '1:1000', '-c:v', 'libvpx-vp9',
            '-deadline', 'realtime', '-cpu-used', '5', '-threads:v', '2', '-b:v', '0', '-crf', '24']
    if 'audio_start' in t:
        left = max(t['audio_start'], begin)-begin
        right = min(t['audio_end'], finish)-begin
        if right <= left or right-left+1e-6 < 2*fade:
            raise ValueError('Звук отсутствует на участке или слишком короткий для двух переходов')
        chain = f'atrim={filters},asetpts=PTS-({begin:.6f})/TB'
        if fade:
            chain += f',afade=t=in:st={left:.6f}:d={fade:.6f},afade=t=out:st={right-fade:.6f}:d={fade:.6f}'
        args += ['-map', '0:a:0', '-af', chain, '-c:a', 'libopus', '-b:a', '128k']
    elif fade:
        raise ValueError('Для перехода нужна звуковая дорожка')
    encode(path, *args, '-map_metadata', '-1', '-map_chapters', '-1', str(output))


def frames(path, folder, pts, threshold):
    target = folder / 'frames'
    target.mkdir()
    filters = ('[0:v:0]split=2[left][right];[left]scale=24:14:flags=area,format=rgb24[small];'
               '[right]scale=224:126:force_original_aspect_ratio=decrease:force_divisible_by=2[thumb]')
    # The RGB pass is at most 18,144,000 bytes. JPEGs use the same display order.
    raw = encode(path, '-filter_complex', filters, '-map', '[small]', '-fps_mode', 'passthrough',
                 '-threads', '1', '-f', 'rawvideo', 'pipe:1', '-map', '[thumb]', '-fps_mode', 'passthrough',
                 '-threads', '1', '-q:v', '4', '-start_number', '0', str(target/'%05d.jpg'))
    if len(raw) != len(pts)*PIXELS or len(list(target.glob('*.jpg'))) != len(pts):
        raise ValueError('Число кадров при декодировании изменилось')
    prev = raw[:PIXELS]
    changes = []
    for i in range(1, len(pts)):
        now = raw[i*PIXELS:(i+1)*PIXELS]
        score = sum(map(abs, map(operator.sub, now, prev))) / (255*PIXELS)
        if score >= threshold:
            changes.append({'frame': i, 'seconds': pts[i], 'score': round(score, 5)})
        prev = now
    return changes


def waveform(path, info):
    if 'audio_start' not in info['timing']:
        return []
    # Retain both channels to avoid suppressing opposite-phase signals. Insert silence for gaps.
    pcm = encode(path, '-map', '0:a:0', '-af', 'asetpts=PTS-STARTPTS,aresample=8000:async=1',
                 '-ac', '2', '-ar', '8000', '-f', 's16le', 'pipe:1')
    values = array('h')
    values.frombytes(pcm)
    if sys.byteorder == 'big':
        values.byteswap()
    size = 2*8000//WAVE_HZ
    return [round(max(map(abs, values[i:i+size]))/32768, 5) for i in range(0, len(values), size)]


def create(path, directory, start=None, end=None, fade=0, threshold=.24):
    path = path.resolve(strict=True)
    directory = directory.absolute()
    if not path.is_file() or not 0 < threshold <= 1:
        raise ValueError('Выберите файл и порог от 0 до 1, не включая 0')
    if directory.exists():
        raise FileExistsError('Выберите новую папку. Существующие файлы защищены.')
    original = inspect(path)
    directory.mkdir()
    try:
        info = original
        if start is not None or end is not None or fade:
            begin = 0 if start is None else start
            finish = original['duration'] if end is None else end
            output = directory/'clip.webm'
            cut(path, original, output, begin, finish, fade)
            info = inspect(output)
            info.update(original=original['timing'], start=begin, end=finish, fade=fade)
            path = output
        info.update(threshold=threshold, changes=frames(path, directory, info['pts'], threshold),
                    wave=waveform(path, info), wave_hz=WAVE_HZ)
        data = json.dumps(info, allow_nan=False, separators=(',', ':'))
        src = quote(Path(os.path.relpath(path, directory)).as_posix(), safe='/')
        (directory/'review.json').write_text(data+'\n', encoding='utf-8')
        (directory/'index.html').write_text(PAGE.replace('DATA_JSON', data).replace('VIDEO_URL', escape(src)),
                                            encoding='utf-8')
        return info
    except BaseException:
        # This directory was created exclusively above. Never remove a pre-existing output.
        shutil.rmtree(directory)
        raise


PAGE = r'''<!doctype html>
<html lang="ru"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' file:; media-src 'self' file:; connect-src 'none'; base-uri 'none'">
<title>SkyShelf · Разбор клипа</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0e222b;color:#f0faf7;font:16px/1.45 system-ui}
main{max-width:980px;margin:auto;padding:20px}b,output{color:#7eeacf}h1,h2{line-height:1.2;margin:12px 0}
h1{font-size:28px}h2{font-size:20px}p{color:#c0d5db}video,canvas,img{display:block;width:100%;background:#09171f;border-radius:12px}
video{max-height:43vh}canvas{height:80px;cursor:pointer;margin:5px 0}input[type=range]{width:100%;accent-color:#7eeacf}
button{font:inherit;font-weight:600;min-height:44px;padding:8px 13px;border:0;border-radius:10px;background:#7eeacf;color:#0a232b;cursor:pointer}
button:disabled{opacity:.5;cursor:auto}section{padding:16px;background:#183440;border-radius:16px;margin-top:14px}
.frames{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:12px 0}.frames button{padding:4px;font-size:14px;background:#274555;color:white}
.frames #chosen{outline:2px solid #7eeacf}.frames img{height:112px;object-fit:contain;border-radius:8px}output{display:block;font-variant-numeric:tabular-nums}
.row,label{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:10px}label{margin:0;min-height:44px}
input[type=checkbox]{width:20px;height:20px;accent-color:#7eeacf}small{color:#bed4dc}
#cuts{overflow:auto;max-height:290px;margin-bottom:12px}#cuts .row{border-top:1px solid #45616a;padding-top:8px}
@media(max-width:500px){main,section{padding:10px}.frames img{height:70px}.frames button{font-size:12px}}
</style>
<main><b>SKYSHELF · ЛОКАЛЬНЫЙ ПРОСМОТР</b><h1>Разбор клипа</h1>
<video controls preload="metadata" src="VIDEO_URL" playsinline></video>
<p hidden id="error">Браузер не открыл видео. Покадровый просмотр и график доступны отдельно.</p>
<canvas id="sound" width="1200" height="100" aria-label="Пиковая амплитуда звука. Жёлтые отметки показывают смены сцен"></canvas>
<input type="range" id="seek" min="0" step=".000001" aria-label="Время в секундах">
<output id="position"></output>
<section><h2>Соседние кадры</h2><small id="rate"></small>
<div class="frames"><button id="earlier"></button><button id="chosen"></button><button id="later"></button></div>
<small>Нажмите на соседний кадр, чтобы остановить видео и перейти к нему. Стрелки влево и вправо перемещают на один кадр.</small></section>
<section><h2>Звук относительно изображения</h2><p id="sync"></p><p id="original"></p>
<small>Плюс означает, что граница звука позже видео. Это сравнение временных меток дорожек. Содержимое реплик не анализируется.</small></section>
<section><h2>Возможные границы сцен</h2><small>Проверьте переход, затем отметьте нужные точки для экспорта.</small>
<div id="cuts"></div><button id="save" disabled>Сохранить выбранные точки</button></section></main>
<script>
'use strict'
const data=DATA_JSON
const by=id=>document.getElementById(id), video=document.querySelector('video')
const pts=data.pts,seek=by('seek'),sound=by('sound'),accepted=new Set()
let current=-1,stepping=false
seek.max=data.duration
const fmt=n=>n.toFixed(3)+' с'
const signed=n=>(n>0?'+':'')+n+' мс'
const sync=t=>t.audio_start===undefined?'Без звука':
  'Начало '+signed(t.start_offset_ms)+' · конец '+signed(t.end_offset_ms)+(t.estimated_end?' (конец оценочный)':'')
by('sync').textContent=sync(data.timing)
if(data.original)by('original').textContent='До обрезки · '+sync(data.original)
by('rate').textContent=pts.length+' кадров · '+(data.variable===null?'слишком мало кадров для оценки':
  data.variable?'переменные интервалы':'равномерные интервалы')+' · '+fmt(data.duration)
const ctx=sound.getContext('2d'),w=sound.width,h=sound.height
const x=time=>time/data.duration*w
const peak=data.wave.reduce((m,a)=>Math.max(m,a),.00001)
const background=document.createElement('canvas')
background.width=w;background.height=h
ctx.fillStyle='#7eeacf'
for(let i=0;i<data.wave.length;i++){
  const val=data.wave[i]/peak*45
  ctx.fillRect(x(data.timing.audio_start-data.origin+i/data.wave_hz),50-val,Math.max(1,x(1/data.wave_hz)),val*2)
}
ctx.fillStyle='#ffcb65'
for(const {seconds} of data.changes)ctx.fillRect(x(seconds),0,2,16)
background.getContext('2d').drawImage(sound,0,0)
function show(i,time){
  seek.value=time
  ctx.clearRect(0,0,w,h);ctx.drawImage(background,0,0)
  ctx.fillStyle='white';ctx.fillRect(x(time),0,2,h)
  by('position').textContent=fmt(time)+' · кадр '+(i+1)+' из '+pts.length+' · метка '+fmt(pts[i])
  if(current===i)return
  current=i
  for(const [id,j,title] of [['earlier',i-1,'Назад'],['chosen',i,'Выбран'],['later',i+1,'Далее']]){
    const b=by(id)
    b.disabled=j<0||j>=pts.length
    b.replaceChildren()
    if(!b.disabled){
      const img=document.createElement('img')
      img.alt='Кадр '+(j+1);img.src='frames/'+String(j).padStart(5,'0')+'.jpg'
      b.append(img,title+' · '+fmt(pts[j]))
      b.onclick=()=>jump(j)
    }else b.textContent=title
  }
}
function jump(i){
  if(i<0||i>=pts.length)return
  stepping=true
  video.pause()
  if(video.readyState){
    const end=pts[i+1]??(data.timing.video_end-data.origin)
    video.currentTime=pts[i]+Math.min(.002,(end-pts[i])/2)
  }
  show(i,pts[i])
}
function index(t){
  let lo=0,hi=pts.length
  while(lo+1<hi){const m=(lo+hi)>>1;if(pts[m]<=t+.0000001)lo=m;else hi=m}
  return lo
}
seek.oninput=()=>jump(index(Number(seek.value)))
sound.onclick=e=>jump(index(e.offsetX/sound.clientWidth*data.duration))
video.ontimeupdate=()=>{if(!video.paused)show(index(video.currentTime),video.currentTime)}
// A browser may round keyframe seeks or fail to seek a local resource.
// Never replace the exact decoded thumbnail with an approximate seek event.
video.onplay=video.onpointerdown=video.onkeydown=()=>{stepping=false}
video.onseeked=()=>{if(!stepping)show(index(video.currentTime),video.currentTime)}
video.onprogress=()=>{if(video.error)by('error').hidden=false}
video.onerror=()=>by('error').hidden=false
if(video.error)by('error').hidden=false
document.onkeydown=e=>{
  if(e.target===video||!['ArrowRight','ArrowLeft'].includes(e.key))return
  e.preventDefault();jump(current+(e.key==='ArrowRight'?1:-1))
}
for(const item of data.changes){
  const row=document.createElement('div'),b=document.createElement('button')
  const label=document.createElement('label'),box=document.createElement('input')
  row.className='row';b.textContent=fmt(item.seconds)+' · разница '+Math.round(item.score*100)+'%'
  b.onclick=()=>jump(item.frame);box.type='checkbox'
  box.onchange=()=>{
    if(box.checked)accepted.add(item.frame);else accepted.delete(item.frame)
    by('save').disabled=!accepted.size
  }
  label.append(box,'Принять точку '+fmt(item.seconds))
  row.append(b,label);by('cuts').append(row)
}
if(!data.changes.length)by('cuts').textContent='Переходов выше порога нет'
by('save').onclick=()=>{
  const chosen=data.changes.filter(a=>accepted.has(a.frame))
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify({cuts:chosen},null,2)],{type:'application/json'}))
  a.download='cuts.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
show(0,0)
</script></html>'''


def main():
    parser = argparse.ArgumentParser(description='Локальный разбор клипа SkyShelf')
    parser.add_argument('input', type=Path)
    parser.add_argument('--out', type=Path, required=True, help='новая папка результата')
    parser.add_argument('--start', type=float, help='начало в секундах')
    parser.add_argument('--end', type=float, help='конец в секундах')
    parser.add_argument('--fade', type=float, default=0, help='длительность каждого перехода звука в секундах')
    parser.add_argument('--threshold', type=float, default=.24, help='порог разницы кадров от 0 до 1')
    args = parser.parse_args()
    try:
        info = create(args.input, args.out, args.start, args.end, args.fade, args.threshold)
    except (ValueError, OSError) as error:
        parser.error(str(error))
    print(args.out/'index.html')
    print(f"Кадров · {len(info['pts'])}. Предложенных точек · {len(info['changes'])}.")


if __name__ == '__main__':
    main()
