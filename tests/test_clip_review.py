"""Local, tiny generated colour bars and a synthetic tone only."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'tools'))
import clip_review as clip


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg and ffprobe are optional')
class ClipTest(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.source = self.root/'Цвет #1.mkv'
        self.output = self.root/'result'

    def fixture(self, audio=True, delayed=False, variable=False):
        args = ['ffmpeg', '-v', 'error', '-n', '-filter_threads', '1', '-f', 'lavfi', '-i',
                'color=red:s=64x36:r=10:d=1[a];color=blue:s=64x36:r=10:d=1[b];[a][b]concat=n=2:v=1:a=0']
        if audio:
            if delayed:
                args.extend(['-itsoffset', '0.2'])
            args.extend(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=' +
                         ('1.5' if delayed else '2'), '-c:a', 'pcm_s16le'])
        if variable:
            args.extend(['-vf', "select='not(eq(n,4))'", '-fps_mode', 'vfr'])
        subprocess.run([*args, '-c:v', 'ffv1', '-threads', '1', str(self.source)], check=True)

    def test_frames_variable_rate_and_cut_candidates(self):
        self.fixture(variable=True, delayed=True)
        original = self.source.read_bytes()
        data = clip.create(self.source, self.output)
        self.assertTrue(data['variable'])
        self.assertEqual(data['pts'][3:5], [.3, .5])
        self.assertEqual([p['frame'] for p in data['changes']], [9])
        self.assertEqual(data['changes'][0]['seconds'], 1.0)
        self.assertEqual(len(list((self.output/'frames').glob('*.jpg'))), 19)
        self.assertNotEqual((self.output/'frames/00008.jpg').read_bytes(), (self.output/'frames/00009.jpg').read_bytes())
        self.assertAlmostEqual(data['timing']['start_offset_ms'], 200, delta=2)
        self.assertAlmostEqual(data['timing']['end_offset_ms'], -300, delta=2)
        self.assertGreater(max(data['wave']), .05)
        self.assertEqual(json.loads((self.output/'review.json').read_text(encoding='utf-8')), data)
        self.assertIn('%231.mkv', (self.output/'index.html').read_text(encoding='utf-8'))
        with self.assertRaises(FileExistsError):
            clip.create(self.source, self.output)
        with self.assertRaises(FileExistsError):
            clip.create(self.source, self.source)
        self.assertEqual(self.source.read_bytes(), original)

    def test_fades_and_decoded_boundaries(self):
        self.fixture()
        original = self.source.read_bytes()
        data = clip.create(self.source, self.output, .3, 1.5, .2)
        self.assertFalse(data['variable'])
        self.assertEqual(len(data['pts']), 12)
        self.assertLess(abs(data['timing']['start_offset_ms']), 20)
        self.assertLess(abs(data['timing']['end_offset_ms']), 20)
        self.assertLess(data['wave'][0], max(data['wave']) / 4)
        self.assertLess(data['wave'][-1], max(data['wave']) / 4)
        self.assertAlmostEqual(data['changes'][0]['seconds'], .7, delta=.003)
        self.assertTrue((self.output/'clip.webm').is_file())
        self.assertEqual(original, self.source.read_bytes())

    def test_measured_offsets_after_cut(self):
        self.fixture(delayed=True)
        info = clip.inspect(self.source)
        target = self.root/'out.webm'
        clip.cut(self.source, info, target, .1, 1.9, .1)
        result = clip.inspect(target)['timing']
        self.assertAlmostEqual(result['start_offset_ms'], 100, delta=15)
        self.assertAlmostEqual(result['end_offset_ms'], -200, delta=15)

    def test_controls_if_browser_installed(self):
        if not shutil.which('node') or subprocess.run(
                ['node', '-e', 'require("playwright")'], cwd=ROOT, capture_output=True).returncode:
            self.skipTest('Optional Playwright missing')
        self.fixture()
        clip.create(self.source, self.output, .1, 1.8, .1)
        js = r"""
        const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('assert')
        const root=process.argv[1]
        const binary=process.env.CHROMIUM||chromium.executablePath()
        if(!fs.existsSync(binary))process.exit(77)
        ;(async()=>{
          const browser=await chromium.launch({executablePath:binary})
          try{
            const page=await browser.newPage({viewport:{width:360,height:780}})
            page.setDefaultTimeout(8000)
            const errors=[]
            page.on('pageerror',e=>errors.push(e))
            await page.route('**/*',r=>{
              const url=new URL(r.request().url())
              const f=path.join(root,path.basename(url.pathname)==='index.html'?'':url.pathname.includes('/frames/')?'frames':'',path.basename(url.pathname))
              if(url.origin!=='https://clips.invalid'||!fs.existsSync(f))return r.abort()
              return r.fulfill({path:f})
            })
            await page.goto('https://clips.invalid/index.html')
            await page.waitForSelector('#chosen img')
            assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
            await page.click('#later')
            assert.match(await page.textContent('#position'),/кадр 2 из/)
            await page.click('#earlier')
            assert(await page.isDisabled('#earlier'))
            await page.click('#cuts button')
            assert.match(await page.textContent('#position'),/0.900/)
            await page.check('#cuts input')
            const [download]=await Promise.all([page.waitForEvent('download'),page.click('#save')])
            const record=JSON.parse(fs.readFileSync(await download.path()))
            assert.equal(record.cuts.length,1)
            assert.equal(record.cuts[0].frame,9)
            await page.uncheck('#cuts input')
            assert(await page.isDisabled('#save'))
            assert.deepEqual(errors,[])
          }finally{await browser.close()}
        })().catch(error=>{console.error(error);process.exitCode=1})
        """
        ret = subprocess.run(['node', '-e', js, str(self.output)], cwd=ROOT)
        if ret.returncode == 77:
            self.skipTest('Optional Chromium missing')
        self.assertEqual(ret.returncode, 0)

    def test_silent_video_and_invalid_fade(self):
        self.fixture(audio=False)
        data = clip.create(self.source, self.output)
        self.assertEqual(data['wave'], [])
        self.assertNotIn('start_offset_ms', data['timing'])
        with self.assertRaises(ValueError):
            clip.create(self.source, self.root/'bad', fade=.2)
        self.assertFalse((self.root/'bad').exists())
        with self.assertRaises(ValueError):
            clip.cut(self.source, data, self.root/'bad.webm', 1.5, .2, 0)


if __name__ == '__main__':
    unittest.main()
