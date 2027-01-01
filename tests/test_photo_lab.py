"""All frames are synthetic and stay in memory, including the optional MP4."""
from fractions import Fraction
import io
import os
import shutil
import subprocess
import unittest
from unittest.mock import patch

try:
    import numpy as np
    from tools import photo_lab as lab
except ModuleNotFoundError as error:
    if error.name not in ('numpy', 'PIL', 'scipy'):
        raise
    raise unittest.SkipTest('Нужны numpy, Pillow и scipy') from error


class PhotoLab(unittest.TestCase):
    @staticmethod
    def pattern(h=96, w=192):
        return np.random.default_rng(123).integers(0, 256, size=(h, w, 3), dtype=np.uint8)

    def test_overlap_reverse_vertical_and_marks(self):
        scene = self.pattern()
        left, right = scene[:, :128], scene[:, 64:]
        for frames in ([left, right], [right, left]):
            clean, _, report = lab.panorama(frames)
            self.assertEqual(abs(report[0]['dx']), 64)
            self.assertGreater(report[0]['score'], .999)
            self.assertEqual(report[0]['mismatch_percent'], 0)
            np.testing.assert_array_equal(clean[:, :, :3], scene)
        clean, _, pairs = lab.panorama([scene[:64], scene[32:]])
        self.assertEqual(pairs[0]['dy'], 32)
        np.testing.assert_array_equal(clean[:, :, :3], scene)
        right = right.copy()
        right[:20, :20] = 0
        _, preview, pairs = lab.panorama([left, right])
        self.assertGreater(pairs[0]['mismatch_percent'], 2)
        self.assertTrue((preview[:, 96, :3] == [0, 236, 255]).all())
        self.assertTrue((preview[:20, 64:84, 0] > 205).mean() > .92)

    def test_refuse_weak_match(self):
        a = self.pattern()
        self.assertRaises(ValueError, lab.panorama, [a, np.zeros_like(a)])
        self.assertRaises(ValueError, lab.panorama, [a, self.pattern()[:, ::-1]])

    def test_radiance_motion_mask_and_pfm(self):
        bright = np.full((16, 20, 3), 255, np.uint8)
        dark = np.full_like(bright, 210)
        bright[:5] = 90
        dark[:5] = 30
        mask = np.zeros((16, 20), np.uint8)
        mask[:5] = 255
        clean, proof, rays = lab.hdr([bright, dark], [0, -2], mask, 0)
        self.assertGreater(rays[7, 0, 0], 2)
        np.testing.assert_allclose(rays[:5], lab.linear(bright[:5]), atol=1e-6)
        np.testing.assert_array_equal(clean[5:], proof[5:])
        self.assertTrue(np.any(clean[:5] != proof[:5]))
        out = io.BytesIO()
        lab.write_pfm(out, rays)
        header = b'PF\n20 16\n-1.0\n'
        self.assertTrue(out.getvalue().startswith(header))
        raw = np.frombuffer(out.getvalue()[len(header):], '<f4').reshape(rays.shape)
        np.testing.assert_allclose(raw[::-1], rays)
        self.assertRaises(ValueError, lab.hdr, [bright, dark], [0, 0])
        self.assertRaises(ValueError, lab.hdr, [bright, dark], [0, 1], mask[:4])

    def test_jitter_crop_and_residual(self):
        scene = self.pattern()
        offsets = [0, 4, -4, 3, -3, 0, -2, 2, 0]
        frames = [scene[:, 20+i:148+i] for i in offsets]
        preview, stats = lab.stabilize(frames, 5)
        self.assertEqual(preview.size, (128, 96))
        self.assertEqual([p[0] for p in stats['positions']], offsets)
        self.assertEqual(stats['output'], [120, 96])
        self.assertEqual(stats['crop_loss_percent'], 6.25)
        final = list(lab.stabilized_frames(frames, stats))
        self.assertEqual(len(final), len(frames))
        for image in final:
            np.testing.assert_array_equal(image, scene[:, 24:144])
        with self.assertRaises(ValueError):
            list(lab.stabilized_frames(frames[:-1], stats))

    @unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe') and hasattr(os, 'memfd_create'),
                         'Нужны FFmpeg и файловые дескрипторы в памяти')
    def test_real_ffmpeg_roundtrip(self):
        # FFmpeg gets a private, seekable RAM descriptor in place of a user file.
        fd = os.memfd_create('synthetic.mp4')
        self.addCleanup(os.close, fd)
        class Source:
            def resolve(self):
                return f'/proc/{os.getpid()}/fd/{fd}'
            def is_file(self):
                return True
        if 'libx264' not in subprocess.check_output(['ffmpeg','-v','error','-encoders'], text=True):
            self.skipTest('Нужен кодировщик libx264')
        scene = self.pattern()
        frames = [scene[:, 20+i:148+i] for i in [0, 4, -4, 0]]
        _, report = lab.stabilize(frames)
        original = subprocess.Popen
        def write_memory(args, **kwargs):
            self.assertEqual(args[-1], Source().resolve())
            return original(['-y' if v == '-n' else v for v in args], **kwargs)
        with patch.object(lab.subprocess, 'Popen', side_effect=write_memory):
            lab.encode(frames, report, Fraction(25), Source())
        w,h,fps = lab.probe(Source())
        self.assertEqual([w,h], report['output'])
        self.assertEqual(fps, 25)
        with lab.decode(Source(), w, h) as decoded:
            self.assertEqual(len(list(decoded)), 4)


if __name__ == '__main__':
    unittest.main()
