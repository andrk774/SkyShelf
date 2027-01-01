"""Read public Maven metadata. Do not change dependency pins automatically."""
from pathlib import Path
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
BASE='https://repo.maven.apache.org/maven2/com/dji/'
def newer(version, meta):
    def parts(s):
        return tuple(map(int,s.split('.')))
    candidates=[]
    for node in ET.fromstring(meta).findall('./versioning/versions/version'):
        value=node.text or ''
        if re.fullmatch(r'\d+(?:\.\d+){1,4}',value) and parts(value)>parts(version):
            candidates.append(value)
    return max(candidates,key=parts,default=None)


def main():
    declared=(ROOT/'app/build.gradle').read_text()
    artifacts=re.findall(r"Implementation 'com.dji:([\w-]+):([\d.]+)'",declared)
    if not artifacts:
        raise SystemExit('Не найдено зависимостей DJI')
    print('### Официальные компоненты DJI\n')
    for name,version in artifacts:
        url=BASE+name+'/'
        with urllib.request.urlopen(url+'maven-metadata.xml',timeout=25) as stream:
            found=newer(version,stream.read(512*1024))
        if found:
            link=f'{url}{found}/{name}-{found}.aar'
            with urllib.request.urlopen(urllib.request.Request(link,method='HEAD'),timeout=25):
                print(f'- [ ] Проверить [{name} {found}]({link}) на замену {version}. Сверить ABI и страницы 16 КБ.')
        else:
            print(f'- [{name} {version}]({url}) · более свежего стабильного выпуска нет.')
if __name__=='__main__':
    main()
