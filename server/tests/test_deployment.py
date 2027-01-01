"""Offline tests. No daemon, database, downloads, or live accounts."""
from contextlib import redirect_stdout
import datetime
import io
import os
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import unittest
from unittest.mock import patch, Mock
from server import deploy, setup


class Deployment(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.base = Path(work.name)
        self.output = io.StringIO()
        quiet = redirect_stdout(self.output)
        quiet.__enter__()
        self.addCleanup(quiet.__exit__, None, None, None)
        no_engine = patch.object(deploy, 'docker', side_effect=AssertionError('unexpected docker command'))
        no_engine.start()
        self.addCleanup(no_engine.stop)

    def test_address(self):
        self.assertTrue(deploy.change_plan(self.base, '127.0.0.1', 9443)[2])
        self.assertEqual(list(self.base.iterdir()), [])
        setup.prepare(self.base, '127.0.0.1', 9443)
        first = deploy.settings(self.base)
        with patch.object(deploy, 'assert_available') as check:
            deploy.relocate(self.base, '192.168.1.8', 9543)
            check.assert_called_once_with('192.168.1.8', 9543)
        actual = deploy.settings(self.base)
        self.assertEqual(actual, dict(first, SKY_HOST='192.168.1.8', SKY_PORT='9543'))
        self.assertNotIn(first['SKY_PASSWORD'], self.output.getvalue())
        with self.assertRaises(ValueError):
            deploy.relocate(self.base, '8.8.8.8', 8443)
        self.assertEqual(deploy.settings(self.base), actual)

    def test_port(self):
        with socket.socket() as other:
            other.bind(('127.0.0.1', 0))
            other.listen()
            with self.assertRaisesRegex(SystemExit, 'порт'):
                deploy.assert_available('127.0.0.1', other.getsockname()[1])
        for port in (1, 1023, 65536):
            with self.assertRaises(ValueError):
                deploy.port_number(port)

    def test_interfaces(self):
        mock_if = Mock(stdout='[{"addr_info":[{"local":"192.168.1.2"},{"local":"192.0.2.4"}]}]')
        with patch.object(deploy.platform, 'system', return_value='Linux'), \
                patch.object(subprocess, 'run', return_value=mock_if), \
                patch.object(socket, 'getaddrinfo', return_value=[]):
            self.assertEqual(deploy.interfaces(), ['127.0.0.1', '192.168.1.2'])

    def test_preflight(self):
        for stderr, description in [('Permission denied', 'прав'), ('connection refused', 'службу')]:
            with patch.object(subprocess, 'run', return_value=Mock(returncode=1, stderr=stderr)), \
                    self.assertRaisesRegex(SystemExit, description):
                setup.preflight('127.0.0.1')

    def test_archives(self):
        def fake(*args, **kwargs):
            if args[0] == 'info' or args[:2] == ('image', 'inspect'):
                return 'linux/aarch64'
            if args[0] == 'compose':
                return 'db:17\napp:1\ndb:17'
            if args[:2] == ('image', 'save'):
                Path(args[3]).write_bytes(b'tar')
            else:
                self.assertEqual(args[:2], ('image', 'load'))
        self.assertEqual(deploy.architecture('linux/x86_64'), 'linux/amd64')
        with self.assertRaises(SystemExit):
            deploy.architecture('linux/i386')
        bundle = self.base / 'bundle'
        with patch.object(deploy, 'docker', side_effect=fake) as cli:
            deploy.export_images(bundle)
            deploy.import_images(bundle)
            (bundle / 'images.tar').write_bytes(b'bad')
            cli.reset_mock()
            with self.assertRaises(SystemExit):
                deploy.import_images(bundle)
            cli.assert_not_called()

    def test_nut_signals(self):
        with patch.dict(deploy.os.environ, UPSNAME='desk@localhost', NOTIFYTYPE='LOWBATT'), patch.object(deploy,'docker',return_value='db') as cli, patch.object(deploy,'wait_for_writers') as drain:
            deploy.ups_event('other',True)
            deploy.ups_event('desk@localhost',False)
            deploy.os.environ['NOTIFYTYPE']='ONLINE'
            deploy.ups_event('desk@localhost',True)
            cli.assert_not_called()
            deploy.os.environ['NOTIFYTYPE']='FSD'
            deploy.ups_event('desk@localhost',True)
            self.assertEqual([c.args[-1] for c in cli.call_args_list if c.args[1]=='stop'],['proxy','app','backup','db'])
            self.assertEqual(drain.call_count, 2)

    def test_busy_database_stays_online(self):
        for results in (['', 'db', '1', '0', '', '', 'db', '1', '1'], ['', 'db', 'unknown']):
            with patch.object(deploy, 'docker', side_effect=results) as cli, \
                    patch.object(deploy.time, 'monotonic', side_effect=[0, 1, 2, 4, 33]), \
                    patch.object(deploy.time, 'sleep'), self.assertRaisesRegex(SystemExit, 'записей'):
                deploy.shutdown()
            stopped = [c.args[-1] for c in cli.call_args_list if c.args[1] == 'stop']
            self.assertNotIn('db', stopped)

    def test_shutdown(self):
        with patch.object(deploy, 'docker', return_value='') as cli:
            deploy.shutdown()
            self.assertEqual([c.args[-1] for c in cli.call_args_list if c.args[1]=='stop'], ['proxy', 'app', 'backup', 'db'])
            deploy.writable()
            self.assertIn('/backups/', cli.call_args.args[-1])

    @patch('server.deploy.http.client.HTTPSConnection')
    @patch('server.deploy.ssl.SSLContext')
    def test_probe(self, ctx, connection):
        probe = lambda: deploy.probe('192.168.1.11', 8443, 'local.crt')
        cert = dict(notAfter='Jan  1 00:00:00 2001 GMT')
        ctx.return_value.get_ca_certs.return_value = [cert]
        client = connection.return_value
        client.sock.getpeercert.return_value = cert
        client.getresponse.return_value = Mock(status=200, read=Mock(return_value=b'{"ok":true}'))
        probe()
        client.request.assert_called_once_with('GET', '/health')
        self.assertIn('истекает', self.output.getvalue())
        for cause, message in [(ssl.SSLError(), 'сертификат'), (ConnectionError(), 'Нет соединения')]:
            client.connect.side_effect = cause
            with self.assertRaisesRegex(SystemExit, message):
                probe()

    def backup_plan(self, *args, **env):
        return subprocess.run(['sh', str(deploy.ROOT / 'server/backup.sh'), *args], text=True, check=True,
                              capture_output=True, env=dict(PATH=os.environ['PATH'], SKY_BACKUPS=str(self.base),
                                                            **env)).stdout.strip()

    def test_calendar(self):
        self.assertEqual('72000', self.backup_plan('--next-time', '0', SKY_BACKUP_TIME='01:00',
                                                   SKY_BACKUP_TZ='Asia/Yekaterinburg'))
        for t, z in [('24:00', 'UTC'), ('12:31', '../UTC'), ('09:60', 'UTC')]:
            with self.assertRaises(subprocess.CalledProcessError):
                self.backup_plan('--next-time', '0', SKY_BACKUP_TIME=t, SKY_BACKUP_TZ=z)

    def test_rotation(self):
        for day in ['20200204', '20200203', '20200121', '20200120', '20191220']:
            file = self.base / ('skyshelf-' + day + '-000000-12345678.dump')
            file.touch()
            Path(str(file)+'.counts').touch()
            point = datetime.datetime.strptime(day, '%Y%m%d').replace(tzinfo=datetime.timezone.utc).timestamp()
            os.utime(file, (point, point))
        plan = self.backup_plan('--rotation-plan', SKY_WEEKLY='2', SKY_MONTHLY='3')
        self.assertEqual([line.split()[0] for line in plan.splitlines()], ['keep','expire','keep','expire','keep'])
        self.assertEqual(self.backup_plan('--rotation-plan').count('keep '), 1)
        self.assertEqual(len(list(self.base.iterdir())), 10)


    def test_before(self):
        from server import recovery
        for day in ['20200204', '20200203', '20200202']:
            file = self.base / ('skyshelf-' + day + '-000000-12345678.dump')
            file.write_bytes(b'test')
            Path(str(file)+'.counts').write_text('flights=1')
            if day != '20200203':
                Path(str(file)+'.sha256').write_text(deploy.digest(file))
        self.assertEqual(recovery.before(self.base, '2020-02-04T00:10:00+05:00'), file)
        file.write_bytes(b'bad')
        for bad in ['2020-02-01T00:00:00Z', '2020-02-02T00:00:00Z', '2020-02-03T00:00:00']:
            with self.assertRaises(ValueError):
                recovery.before(self.base, bad)

    def test_project(self):
        from server import recovery
        from uuid import uuid4
        owner = uuid4()
        for kind, key in [('route',str(uuid4())),('flight','d'*64)]:
            src, dst = Mock(), Mock()
            src.execute.return_value.fetchone.return_value = (owner, key)
            dst.execute.return_value.fetchone.side_effect = [(1,), None, (1,), None, (1,), (1,), None]
            recovery.transfer(src, dst, kind, owner, key, False)
            self.assertTrue(all(call.args[0].startswith('SELECT ') for call in dst.execute.call_args_list))
            recovery.transfer(src, dst, kind, owner, key, True)
            self.assertIn('INSERT INTO '+kind+'s', dst.execute.call_args_list[-2].args[0])
            self.assertIn('UPDATE accounts SET '+kind+'s', dst.execute.call_args_list[-1].args[0])
            for _ in range(2):
                with self.assertRaises(ValueError):
                    recovery.transfer(src,dst,kind,owner,key,True)
            src.execute.return_value.fetchone.return_value = None
            with self.assertRaises(ValueError):
                recovery.transfer(src,dst,kind,owner,key,True)

    def test_invalid_checksum_stops_before_database(self):
        file = self.base / 'backup.dump'
        file.write_bytes(b'bad')
        Path(str(file)+'.sha256').write_text('d'*64)
        result = subprocess.run(['sh',str(deploy.ROOT/'server/restore.sh'),file.name],text=True,capture_output=True,
                                env=dict(PATH=os.environ['PATH'],SKY_BACKUPS=str(self.base)))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Контрольная сумма', result.stderr)


    def test_status(self):
        observations = ['{"Service":"app","State":"running","Health":"healthy"}',
                        '{"Service":"db","State":"starting"}']
        for report in ['['+','.join(observations)+']', '\n'.join(observations)]:
            self.output.truncate(0)
            self.output.seek(0)
            with patch.object(deploy, 'docker', return_value=report):
                deploy.status()
            self.assertIn('app · running/healthy', self.output.getvalue())
            self.assertIn('db · starting', self.output.getvalue())
            self.assertIn('backup · нет контейнера', self.output.getvalue())
        with patch.object(deploy, 'docker', return_value='') as cli:
            deploy.db_report()
            sql = cli.call_args.args[-1]
            self.assertNotIn('client_addr', sql)
            self.assertNotIn('query ', sql)
            self.assertIn('over_80_percent', sql)

