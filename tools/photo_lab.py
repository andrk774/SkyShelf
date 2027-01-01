"""Локальная лаборатория SkyShelf. Пробный просмотр панорамы, экспозиций и стабилизации."""
import argparse
import contextlib
from fractions import Fraction
import json
from pathlib import Path
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageOps
from scipy import fft, ndimage

MAX_AREA = 9_000_000
MAX_FRAMES = 3600


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def read_image(path, mask=False):
    with Image.open(path) as src:
        check(16 <= min(src.size) and src.width * src.height <= MAX_AREA, 'Разрешение вне диапазона')
        return np.asarray(ImageOps.exif_transpose(src).convert('L' if mask else 'RGB'))


def gray(frame, limit):
    image = Image.fromarray(frame).convert('L')
    scale = min(1., limit / max(image.size))
    if scale < 1:
        image = image.resize(tuple(max(2, round(v * scale)) for v in image.size), Image.Resampling.BILINEAR)
    return np.asarray(image, dtype=np.float32)


def overlap(a, b, dx, dy):
    """Offset is the world position of the top left corner of b relative to a."""
    h, w = a.shape[:2]
    x0, y0 = max(dx, 0), max(dy, 0)
    x1, y1 = min(w, dx + b.shape[1]), min(h, dy + b.shape[0])
    check(x1 > x0 and y1 > y0, 'Нужен общий участок кадров')
    return a[y0:y1, x0:x1], b[y0-dy:y1-dy, x0-dx:x1-dx]


def displacement(a, b, max_shift=None):
    """Phase correlation with zero padding. Reject weak or ambiguous matches."""
    check(a.shape == b.shape and a.ndim == 2, 'Несовместимые размеры')
    h, w = a.shape
    check(h >= 8 and w >= 8, 'Слишком узкий кадр')
    shape = (fft.next_fast_len(2*h), fft.next_fast_len(2*w))

    def spectrum(frame):
        check(frame.std() > .5, 'Недостаточно деталей для совмещения')
        fine = frame - ndimage.gaussian_filter(frame, 2.)
        return fft.rfft2(fine, s=shape)

    cross = spectrum(a) * np.conj(spectrum(b))
    corr = fft.irfft2(cross / np.maximum(np.abs(cross), 1e-7), s=shape)
    dxs = np.arange(shape[1])
    dys = np.arange(shape[0])
    dxs[dxs >= w] -= shape[1]
    dys[dys >= h] -= shape[0]
    valid = np.maximum(0, h - abs(dys[:, None])) * np.maximum(0, w - abs(dxs)) >= .2*w*h
    if max_shift is not None:
        valid &= (abs(dys[:, None]) <= h*max_shift) & (abs(dxs) <= w*max_shift)
    corr[~valid] = -1
    i, j = np.unravel_index(corr.argmax(), shape)
    dx, dy = int(dxs[j]), int(dys[i])
    peak = corr[i, j]
    corr[(abs(dys[:, None]-dy) <= 2) & (abs(dxs-dx) <= 2)] = -1
    check(peak > .02 and peak > corr.max()*1.1, 'Неоднозначное совмещение')
    x, y = overlap(a, b, dx, dy)
    confidence = float(np.mean((x-x.mean())*(y-y.mean())) / max(1e-6, x.std()*y.std()))
    check(confidence >= .35, 'Недостаточное совпадение изображений')
    return dx, dy, min(1., confidence)


def register(a, b):
    check(a.shape == b.shape, 'Размеры снимков должны совпадать')
    x, y = gray(a, 800), gray(b, 800)
    dx, dy, score = displacement(x, y)
    h, w = a.shape[:2]
    if x.shape != (h, w):
        dx, dy = round(dx*w/x.shape[1]), round(dy*h/x.shape[0])
        u, v = overlap(a, b, dx, dy)
        # Remove the remaining sub-thumbnail shift on a full-resolution patch.
        m, n = max(0, (u.shape[0]-768)//2), max(0, (u.shape[1]-768)//2)
        px, py, score = displacement(gray(u[m:m+768, n:n+768], 768),
                                     gray(v[m:m+768, n:n+768], 768), .1)
        dx += px
        dy += py
    return dx, dy, score


def panorama(images):
    """Translation-only ordered panorama. Return clean image, seam proof and pair scores."""
    check(2 <= len(images) <= 8, 'Выберите от 2 до 8 снимков')
    positions = [(0, 0)]
    matches = []
    for a, b in zip(images, images[1:]):
        dx, dy, score = register(a, b)
        check(dx or dy, 'Совпадение без сдвига. Уберите повтор снимка')
        positions.append((positions[-1][0]+dx, positions[-1][1]+dy))
        matches.append({'dx': dx, 'dy': dy, 'score': round(score, 4)})
    xs, ys = zip(*positions)
    h, w = images[0].shape[:2]
    width, height = w+max(xs)-min(xs), h+max(ys)-min(ys)
    check(width*height <= 24_000_000, 'Панорама больше 24 мегапикселей')
    output = np.zeros((height, width, 4), dtype=np.uint8)
    annotations = np.zeros((height, width), dtype=np.uint8)
    for i, (frame, (x, y)) in enumerate(zip(images, positions)):
        x -= min(xs)
        y -= min(ys)
        dst = output[y:y+h, x:x+w]
        mask = annotations[y:y+h, x:x+w]
        if i == 0:
            dst[:, :, :3] = frame
            dst[:, :, 3] = 255
            continue
        pair = matches[i-1]
        dx, dy = pair['dx'], pair['dy']
        axis = 1 if abs(dx) >= abs(dy) else 0
        delta, length = (dx, w) if axis else (dy, h)
        midpoint = (length - delta)/2
        half = max(1, min(60., (length-abs(delta))*.16))
        along = (np.arange(length, dtype=np.float32) - midpoint) * np.sign(delta)
        if not axis:
            along = along[:, None]
        overlap_mask = dst[:, :, 3] > 0
        diff = np.max(abs(dst[:, :, :3].astype(np.int16)-frame), axis=2)
        poor = overlap_mask & (diff > 46)
        pair['mismatch_percent'] = round(100*float(poor.sum())/max(1, int(overlap_mask.sum())), 2)
        mask[overlap_mask] = 1
        mask[poor] = 2
        mask[overlap_mask & (abs(along) < max(1, length/800))] = 3
        weight = np.where(overlap_mask, np.clip(.5+along/(2*half), 0, 1), 1.)[:, :, None]
        dst[:, :, :3] = dst[:, :, :3]*(1-weight)+frame*weight
        dst[:, :, 3] = 255
    preview = output.copy()
    for idx, tint, alpha in [(1, [26, 210, 115], .18), (2, [255, 18, 50], .85), (3, [0, 236, 255], 1.)]:
        area = annotations == idx
        preview[area, :3] = preview[area, :3]*(1-alpha) + np.asarray(tint)*alpha
    return output, preview, matches


def linear(rgb):
    x = rgb.astype(np.float32)/255
    return np.where(x <= .04045, x/12.92, ((x+.055)/1.055)**2.4)


def hdr(images, ev, mask=None, reference=0):
    """Recover relative scene radiance from aligned sRGB exposures."""
    check(2 <= len(images) <= 8 and len(images) == len(ev), 'Нужны снимки и поправка EV для каждого')
    check(all(np.isfinite(v) and abs(v) <= 12 for v in ev) and len(set(ev)) > 1, 'Проверьте значения EV')
    check(0 <= reference < len(images), 'Нет указанного опорного кадра')
    shape = images[0].shape
    check(all(src.shape == shape for src in images), 'Размеры кадров должны совпадать')
    sums = np.zeros(shape, dtype=np.float32)
    weights = np.zeros_like(sums)
    for src, exposure in zip(images, ev):
        # Per-channel triangular weighting avoids treating a clipped red
        # channel as a valid sample just because the green channel is dark.
        weight = np.minimum(src, 255-src).astype(np.float32)/127
        sums += weight * (linear(src) / (2.**exposure))
        weights += weight
    ref = linear(images[reference])/(2.**ev[reference])
    radiance = np.divide(sums, weights, out=ref.copy(), where=weights > 0)
    if mask is not None:
        check(mask.shape == shape[:2], 'Маска и кадр должны совпадать по размеру')
        strength = mask[:, :, None].astype(np.float32)/255
        radiance += strength*(ref-radiance)
    luminance = np.sum(radiance*np.asarray([.2126, .7152, .0722], np.float32), axis=2)
    scale = .18/max(.001, np.exp(np.log(luminance+.0001).mean()))
    mapped = np.clip(radiance * (scale/(1+scale*luminance[:, :, None])), 0, 1)
    srgb = np.where(mapped <= .0031308, 12.92*mapped, 1.055*mapped**(1/2.4)-.055)
    exported = np.round(255*srgb).astype(np.uint8)
    preview = exported.copy()
    if mask is not None:
        tint = strength*.55
        preview[:] = preview*(1-tint)+np.array([255, 50, 140])*tint
    return exported, preview, radiance


def write_pfm(stream, array):
    h, w = array.shape[:2]
    stream.write(f'PF\n{w} {h}\n-1.0\n'.encode())
    for row in array[::-1]:
        stream.write(row.astype('<f4', copy=False).tobytes())


def stabilize(frames, smoothing=8):
    """First pass. Keep one thumbnail, a proof frame and the estimated path."""
    check(.5 <= smoothing <= 120, 'Сглаживание от 0,5 до 120 кадров')
    trajectory = [(0, 0)]
    previous = None
    scores = []
    for i, frame in enumerate(frames):
        check(i < MAX_FRAMES, 'Ограничение 3600 кадров')
        current = gray(frame, 512)
        if previous is None:
            first = frame.copy()
            h, w = frame.shape[:2]
        else:
            check(first.shape == frame.shape, 'Изменился размер кадра')
            try:
                dx, dy, score = displacement(previous, current, .22)
            except ValueError as error:
                raise ValueError(f'Кадр {i+1} · {error}. Разделите ролик на сцены') from error
            x, y = trajectory[-1]
            trajectory.append((x + dx*w/current.shape[1], y + dy*h/current.shape[0]))
            scores.append(score)
        previous = current
    check(scores, 'Нужно не менее двух кадров')
    path = np.array(trajectory, dtype=float)
    target = ndimage.gaussian_filter1d(path, smoothing, axis=0, mode='nearest')
    correction = np.rint(path-target).astype(int)
    x0, y0 = correction.max(axis=0)
    x1, y1 = correction.min(axis=0) + [w, h]
    cw, ch = int(x1-x0)//2*2, int(y1-y0)//2*2
    check(min(cw, ch) >= 8, 'После обрезки нет общего участка')
    crops = ([x0, y0]-correction).tolist()
    loss = 100*(1-cw*ch/(w*h))
    x, y = crops[0]
    proof = Image.fromarray(first)
    ImageDraw.Draw(proof).rectangle((x, y, x+cw-1, y+ch-1), outline='#00ffb4', width=max(1, w//350))
    return proof, {'frames': len(crops), 'source': [w, h], 'output': [cw, ch],
                   'crop_loss_percent': round(loss, 3), 'min_score': round(min(scores), 4),
                   'positions': path.round(2).tolist(), 'crop_origins': crops}


def stabilized_frames(frames, report):
    w, h = report['output']
    n = 0
    for frame in frames:
        check(n < report['frames'] and list(frame.shape[1::-1]) == report['source'],
              'Источник изменился между проходами')
        x, y = report['crop_origins'][n]
        yield frame[y:y+h, x:x+w]
        n += 1
    check(n == report['frames'], 'Изменилось число кадров')


def probe(path):
    check(path.is_file(), 'Не найден ролик')
    data = subprocess.check_output([
        'ffprobe', '-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska',
        '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,r_frame_rate',
        '-of', 'json', str(path.resolve())])
    info = json.loads(data)['streams']
    check(info, 'Нет видеопотока')
    w, h = info[0]['width'], info[0]['height']
    check(w*h <= MAX_AREA and min(w,h) >= 16, 'Проверьте разрешение видео')
    fps = Fraction(info[0]['avg_frame_rate'])
    check(1 <= fps <= 120 and fps == Fraction(info[0]['r_frame_rate']), 'Нужна постоянная частота кадров')
    return w, h, fps


@contextlib.contextmanager
def decode(path, w, h):
    args = ['ffmpeg', '-nostdin', '-v', 'error', '-protocol_whitelist', 'file',
            '-format_whitelist', 'mov,matroska', '-threads', '2', '-noautorotate', '-i', str(path.resolve()),
            '-map', '0:v:0', '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']
    with subprocess.Popen(args, stdout=subprocess.PIPE) as proc:
        def read():
            while True:
                data = proc.stdout.read(w*h*3)
                if not data:
                    break
                check(len(data) == w*h*3, 'Неполный кадр')
                yield np.frombuffer(data, np.uint8).reshape(h, w, 3)
            check(proc.wait() == 0, 'Ошибка декодирования')
        try:
            yield read()
        finally:
            proc.stdout.close()


def encode(frames, report, fps, out):
    w, h = report['output']
    cmd = ['ffmpeg', '-nostdin', '-n', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
           '-s', f'{w}x{h}', '-r', str(fps), '-i', '-', '-an', '-c:v', 'libx264',
           '-threads', '2', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', '-f', 'mp4', str(out.resolve())]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
        for frame in stabilized_frames(frames, report):
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        check(proc.wait() == 0, 'Ошибка экспорта видео')


def arguments(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest='mode', required=True)
    pan = modes.add_parser('panorama')
    fusion = modes.add_parser('hdr')
    motion = modes.add_parser('stabilize')
    for sub in (pan, fusion, motion):
        sub.add_argument('--preview', type=Path, required=True, help='Проверочная картинка PNG')
        sub.add_argument('--out', type=Path, help='Отдельная готовая копия')
        sub.add_argument('--report', type=Path, help='Подробные расчёты JSON')
    for sub in (pan, fusion):
        sub.add_argument('images', type=Path, nargs='+')
    fusion.add_argument('--ev', type=float, nargs='+', required=True)
    fusion.add_argument('--reference', type=int, default=1, help='Номер опорного кадра от 1')
    fusion.add_argument('--mask', type=Path)
    fusion.add_argument('--linear', type=Path, help='Линейное HDR в PFM')
    motion.add_argument('clip', type=Path)
    motion.add_argument('--smoothing', type=float, default=8.)
    return parser.parse_args(argv)


def main(argv=None):
    args = arguments(argv)
    targets = [p for p in [args.preview, args.report, args.out, getattr(args, 'linear', None)] if p]
    check(len({p.resolve() for p in targets}) == len(targets) and all(not p.exists() and
          not p.is_symlink() for p in targets), 'Каждому результату нужен новый путь')
    check(args.preview.suffix.lower() == '.png', 'Предпросмотр должен иметь расширение PNG')
    check(not args.out or args.out.suffix.lower() == ('.mp4' if args.mode == 'stabilize' else '.png'),
          'Выберите PNG для фото или MP4 для видео')
    if args.mode == 'stabilize':
        w, h, fps = probe(args.clip)
        with decode(args.clip, w, h) as frames:
            preview, report = stabilize(frames, args.smoothing)
        report['fps'] = str(fps)
    else:
        check(2 <= len(args.images) <= 8, 'Выберите от 2 до 8 файлов')
        images = [read_image(p) for p in args.images]
        if args.mode == 'panorama':
            result, proof, details = panorama(images)
            report = {'matches': details, 'output': list(result.shape[1::-1])}
        else:
            mask = read_image(args.mask, True) if args.mask else None
            result, proof, radiance = hdr(images, args.ev, mask, args.reference-1)
            report = {'exposures_ev': args.ev, 'reference': args.reference, 'peak': float(radiance.max()),
                      'masked_pixels': int(np.count_nonzero(mask)) if mask is not None else 0}
        preview = Image.fromarray(proof)
    with args.preview.open('xb') as file:
        preview.save(file, format='PNG')
    if args.report:
        with args.report.open('x', encoding='utf-8') as file:
            json.dump(report, file, indent=2)
    print(json.dumps({k: v for k, v in report.items() if k not in ('positions','crop_origins')}), flush=True)
    if getattr(args, 'linear', None):
        with args.linear.open('xb') as file:
            write_pfm(file, radiance)
    if args.out:
        if args.mode == 'stabilize':
            with decode(args.clip, w, h) as frames:
                encode(frames, report, fps, args.out)
        else:
            with args.out.open('xb') as file:
                Image.fromarray(result).save(file, format='PNG')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, ZeroDivisionError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(str(exc))
