import unittest

from tools.incident import classify


class IncidentTest(unittest.TestCase):
    def test_chronology(self):
        logs = ['E AndroidRuntime: Process: com.other.skyshelf, PID: 4',
                'I am_crash: [0,11,app.skyshelf.v5:aux,123,java.lang.Error]',
                'F DEBUG: >>> system_server <<<']
        self.assertIn('app.skyshelf.v5:aux', classify(logs, True))
        self.assertIn('system_server', classify(reversed(logs), False))

    def test_unknown(self):
        self.assertIn('не определена', classify(['Process: app.skyshelf.other, PID: 3'], False))
        self.assertIn('эмулятора завершился', classify([], True))
        self.assertIn('app.skyshelf', classify(['>>> app.skyshelf <<<'], False))
