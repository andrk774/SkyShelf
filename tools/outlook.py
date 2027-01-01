"""Build SkyShelf WGS84 overlays from the official NOAA SPC day 1–3 feed."""
import argparse
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
import json
import math
from pathlib import Path
import urllib.request

from PIL import Image, ImageDraw

BOUNDS = dict(west=-126, east=-65, north=51, south=23)
COLORS = {'TSTM':'#C1E9C1','MRGL':'#66A366','SLGT':'#FFE066','ENH':'#FFA366',
          'MDT':'#E65A5A','HIGH':'#F584F5'}
LIMIT = 4 * 1024 * 1024


def source(day):
    if day not in (1,2,3):
        raise ValueError('Use day 1, 2 or 3')
    return f'https://www.spc.noaa.gov/products/outlook/day{day}otlk_cat.nolyr.geojson'


def moment(text):
    return datetime.strptime(text,'%Y%m%d%H%M').replace(tzinfo=timezone.utc)


def ring(coords):
    if len(coords)<4 or coords[0]!=coords[-1]:
        raise ValueError('Invalid ring')
    result=[]
    for lon,lat in coords:
        if not (-180<=lon<=180 and -90<=lat<=90 and math.isfinite(lon+lat)):
            raise ValueError('Outside WGS84')
        result.append(((lon-BOUNDS['west'])*30,(BOUNDS['north']-lat)*30))
    return result


def convert(raw,day,now):
    data=json.loads(raw)
    if data['type']!='FeatureCollection' or not data['features'] or len(raw)>LIMIT:
        raise ValueError('No usable features')
    image=Image.new('RGBA',(1830,840),(242,247,248,255))
    draw=ImageDraw.Draw(image)
    for x in range(30,1830,150):
        draw.line((x,0,x,840),fill='#cedadb')
    for y in range(30,840,150):
        draw.line((0,y,1830,y),fill='#cedadb')
    intervals=set()
    layers=[]
    for item in data['features']:
        attr=item['properties']
        issued,first,last=map(moment,(attr['ISSUE'],attr['VALID'],attr['EXPIRE']))
        if last<=max(first,issued):
            raise ValueError('Invalid dates')
        intervals.add((issued,first,last))
        geom=item['geometry']
        key=attr['LABEL']
        if geom['type'] not in ('Polygon','MultiPolygon') or key not in COLORS:
            raise ValueError('Unknown geometry or outlook category')
        for poly in ([geom['coordinates']] if geom['type']=='Polygon' else geom['coordinates']):
            layers.append((list(COLORS).index(key),key,poly))
    if len(intervals)!=1 or not layers:
        raise ValueError('Inconsistent forecast')
    issued,first,last=intervals.pop()
    for _,label,poly in sorted(layers,key=lambda r:r[0]):
        mask=Image.new('L',image.size)
        brush=ImageDraw.Draw(mask)
        brush.polygon(ring(poly[0]),fill=255)
        for hole in poly[1:]:
            brush.polygon(ring(hole),fill=0)
        image.paste(COLORS[label],mask=mask)
    out=BytesIO()
    image.save(out,format='PNG')
    png=out.getvalue()
    state='expired' if now>=last else 'future' if now<first else 'in_interval'
    meta=dict(BOUNDS,publisher='NOAA SPC USA D'+str(day),url=source(day),sha256=sha256(png).hexdigest(),
              published=str(issued.date()),expires=str(last.date()),issuedUTC=issued.isoformat(),
              validUTC=first.isoformat(),expiresUTC=last.isoformat(),sourceSHA256=sha256(raw).hexdigest(),
              legend=COLORS)
    return png,meta,state


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('day',type=int,choices=[1,2,3])
    parser.add_argument('directory',type=Path)
    args=parser.parse_args()
    url=source(args.day)
    with urllib.request.urlopen(url,timeout=25) as response:
        if response.geturl()!=url:
            raise ValueError('Unexpected publisher URL')
        raw=response.read(LIMIT+1)
    png,meta,state=convert(raw,args.day,datetime.now(timezone.utc))
    path=args.directory/('spc-day'+str(args.day)+'-'+meta['sourceSHA256'][:12])
    path.mkdir(parents=True,exist_ok=False)
    (path/'map.png').write_bytes(png)
    (path/'layer.json').write_text(json.dumps(meta,indent=2)+'\n',encoding='utf8')
    (path/'source.geojson').write_bytes(raw)
    print(path, state, meta['validUTC'], '…', meta['expiresUTC'], 'UTC')
    print('США. Прогноз гроз. Не определяет разрешение или безопасность полёта.')


if __name__=='__main__':
    main()
