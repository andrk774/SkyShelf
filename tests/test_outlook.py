import json
from datetime import datetime,timezone
from unittest import TestCase
from hashlib import sha256
from tools import outlook


class Outlook(TestCase):
    def setUp(self):
        self.feature=dict(properties=dict(LABEL='TSTM',ISSUE='202701010500',VALID='202701010600',
                                          EXPIRE='202701020300'),
                          geometry=dict(type='Polygon',coordinates=[[[-100,35],[-99,35],[-99,36],[-100,35]]]))

    def make(self,hour):
        raw=json.dumps(dict(type='FeatureCollection',features=[self.feature])).encode()
        return outlook.convert(raw,1,datetime(2027,1,1,tzinfo=timezone.utc).replace(hour=hour))

    def test_intervals(self):
        png,meta,state=self.make(8)
        self.assertEqual(state,'in_interval')
        self.assertEqual(meta['sha256'],sha256(png).hexdigest())
        self.assertEqual(meta['url'],outlook.source(1))
        self.assertEqual(self.make(1)[2],'future')
        self.feature['properties']['EXPIRE']='202701010800'
        self.assertEqual(self.make(8)[2],'expired')

    def test_invalid_sources(self):
        self.feature['geometry']['coordinates'][0].pop()
        with self.assertRaises(ValueError):
            self.make(10)
        with self.assertRaises(ValueError):
            outlook.source(4)
