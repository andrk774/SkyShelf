"""Small, fully offline telemetry report fixtures."""
from contextlib import redirect_stdout, redirect_stderr
from io import BytesIO, StringIO
import json
from pathlib import Path
import tempfile
import unittest

from tools import telemetry_review as tool


def summary(obj):
    return tool.review(BytesIO(json.dumps(obj).encode()))


class Review(unittest.TestCase):
    def test_skyshelf_export(self):
        events = [
            [100,56.123456,61.234567,40,6,99,11,25,8,0],
            [200,None,None,41,6,98,11,25,8,0],
            [300,56.123456,None,42,6,97,11,25,8,0],
            [400,None,61.234567,42,6,97,11,25,8,0],
            [500,0,0,42,6,97,11,25,8,0]
        ]
        result = summary({'schema':'SkyShelf/1','track':dict(name='private place',rows=events)})
        self.assertEqual(result['devices'][0]['gps'],dict(valid=1,missing=1,latitude_only=1,
            longitude_only=1,invalid=1,unconfirmed=0))
        self.assertEqual(result['devices'][0]['device'],'unknown')
        self.assertIn('только широта',result['gps_notes']['latitude_only'])
        self.assertIn('только долгота',result['gps_notes']['longitude_only'])
        for value in ('56.123456','61.234567','private place'):
            self.assertNotIn(value,json.dumps(result))

    def test_connection_export(self):
        report = {'connection':'SkyShelf · MSDK 4.18 · Запуск и регистрация · INVALID_APP_KEY'}
        fallback = {'connection':'SkyShelf · MSDK — · Сборка и ключ · Код не определён'}
        result = summary([report,report,fallback])
        warning, = result['devices'][0]['warnings']
        self.assertEqual(warning, dict(sdk='4',code='INVALID_APP_KEY',state='unknown',
            observations=2,active_reports=0,clear_reports=0))
        self.assertEqual(result['unclassified'],1)

    def test_gps_edge_cases(self):
        events = [dict(gpsFix=False,lat=10,lon=15),dict(gpsPending=True,lat=50,lon=80),
                  dict(lat=True,lon=65),dict(lat=20),dict(lon=-160),dict(lat=95),dict(lat=None,lon=None)]
        gps = summary(events)['devices'][0]['gps']
        self.assertEqual(gps,dict(valid=0,invalid=2,unconfirmed=2,latitude_only=1,longitude_only=1,missing=1))

    def test_identity_lifecycle(self):
        a,b = 'PRIVATE-SN-1','PRIVATE-SN-2'
        first = dict(serialNumber=a,family=5,sdk_code='HTTP_TIMEOUT',active=True)
        second = dict(first,serialNumber=b)
        end = dict(serial=a,family='5',warning=dict(code='HTTP_TIMEOUT',state='cleared'))
        result = summary([first,second,first,end])
        self.assertNotIn(a,json.dumps(result))
        self.assertNotIn(b,json.dumps(result))
        one,two = result['devices']
        self.assertNotEqual(one['device'],two['device'])
        self.assertEqual(one['warnings'],[dict(sdk='5',code='HTTP_TIMEOUT',observations=3,
                                              active_reports=2,clear_reports=1,state='cleared')])
        self.assertEqual(two['warnings'][0]['state'],'active')
        again = summary([first,second,first,end,first])
        self.assertEqual(again['devices'][0]['warnings'][0]['state'],'active')

    def test_no_implicit_clear(self):
        first = dict(serial='test device',warnings=[dict(code=14,active=True),dict(code=20,active=True)])
        observed = dict(serial=first['serial'],lat=30)
        self.assertEqual(summary([first,observed])['devices'][0]['warnings'][0]['state'],'active')
        observed['connected']=False
        for item in summary([first,observed])['devices'][0]['warnings']:
            self.assertEqual(item['state'],'unknown')
            self.assertEqual(item['clear_reports'],0)

    def test_json_lines_opaque_codes_and_leaks(self):
        sensitive = 'private string 42.124567'
        items = [dict(sn='unitA',family=5,status='Ошибка DJI · '+sensitive),
                 dict(sn='unitA',family=5,status='Регистрация не удалась · Ошибка DJI · '+sensitive),
                 dict(sn='unitB',family=5,sdk_code=sensitive,state='active'),
                 dict(sn='unitA',family=4,status='Ошибка регистрации DJI 4 • '+sensitive),
                 dict(sn='unitA',family=4,sdk_code=sensitive,state='cleared')]
        payload = '\n'.join(map(json.dumps,items)).encode()
        result=tool.review(BytesIO(payload),jsonl=True)
        one,two=result['devices']
        self.assertEqual(one['warnings'][0]['observations'],2)
        self.assertEqual(one['warnings'][0]['code'],two['warnings'][0]['code'])
        self.assertNotEqual(one['warnings'][0]['code'],one['warnings'][1]['code'])
        self.assertEqual(result['unclassified'],1)
        for secret in ('unitA','unitB',sensitive,'42.124567'):
            self.assertNotIn(secret,json.dumps(result))

    def test_cli_output_private_and_exclusive(self):
        with tempfile.TemporaryDirectory() as folder,redirect_stderr(StringIO()) as err:
            source = Path(folder)/'private-source.jsonl'
            source.write_text('{"lat":19,"serial":"private-device"}\n{"lon":20}\n')
            out = Path(folder)/'summary.json'
            args=[str(source),'-o',str(out)]
            self.assertEqual(tool.main(args),0)
            before=out.read_bytes()
            self.assertEqual(json.loads(before)['records'],2)
            self.assertNotIn(b'private',before)
            self.assertEqual(tool.main(args),1)
            self.assertEqual(out.read_bytes(),before)
            source.write_text('{"lat":"private"')
            with redirect_stdout(StringIO()) as stdout:
                self.assertEqual(tool.main([str(source)]),1)
                self.assertFalse(stdout.getvalue())
            self.assertNotIn('private',err.getvalue())

    def test_malformed_inputs(self):
        for obj in ([],{},dict(rows=[[1,2]]),dict(warning=dict(code='bad',active='no')),
                    dict(warning=dict(code='bad',state='other')),dict(sdk_code='x',active=False,state='active')):
            with self.assertRaises(ValueError):
                summary(obj)
        with self.assertRaises(ValueError):
            tool.review(BytesIO(b'{"lat":1,"lat":2}'))
        with self.assertRaises(ValueError):
            tool.review(BytesIO(b'{"lon":NaN}'))

