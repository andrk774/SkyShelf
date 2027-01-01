"""Classify the first confirmed crash from disposable emulator logs, without publishing raw logs."""
import argparse
from pathlib import Path
import re

PROCESS = re.compile(r'(?:\bProcess:\s*|>>>\s*|am_crash\s*:\s*\[\d+,\s*\d+,\s*)([a-zA-Z0-9_.:-]+)')
TARGET = re.compile(r'app\.skyshelf(?:\.v[45])?(?::[\w.-]+)?$')
SYSTEM = {'system_server','zygote','zygote64','surfaceflinger'}


def classify(lines, exited):
    for line in lines:
        match = PROCESS.search(line)
        if not match:
            continue
        process = match[1]
        if TARGET.fullmatch(process):
            return 'Первый подтверждённый сбой приложения · ' + process
        if process in SYSTEM:
            return 'Первый подтверждённый сбой системного процесса Android · ' + process
    if exited:
        return 'Процесс эмулятора завершился. Подтверждения сбоя приложения нет.'
    return 'Эмулятор запущен. В доступных событиях причина сбоя не определена.'


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('log', type=Path)
    parser.add_argument('--exited', action='store_true')
    args = parser.parse_args()
    with args.log.open(errors='replace') as source:
        print(classify(source, args.exited))
