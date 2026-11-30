import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from flask import Flask
from api.routes import dispatchers


class DeleteCallTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        patcher = patch.object(dispatchers, 'OUTPUT_DIR', self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        app = Flask(__name__)
        app.register_blueprint(dispatchers.dispatchers_bp, url_prefix='/api')
        self.client = app.test_client()
        for call in ('first', 'second'):
            folder = self.root / 'dispatcher' / call
            folder.mkdir(parents=True)
            for filename in ('audio.wav', 'transcript.json', 'grades.json', 'cdr.txt'):
                (folder / filename).write_text(json.dumps({'grade_percentage': 100}))

    def test_deletes_only_the_selected_call_and_updates_record_listing(self):
        response = self.client.delete('/api/dispatchers/dispatcher/first')
        self.assertEqual(response.status_code, 200)
        self.assertFalse((self.root / 'dispatcher/first').exists())
        self.assertEqual(len(list((self.root / 'dispatcher/second').iterdir())), 4)
        self.assertEqual(self.client.get('/api/dispatchers/dispatcher').json['records'], ['second'])
        self.assertEqual(self.client.delete('/api/dispatchers/dispatcher/first').status_code, 404)

    def test_rejects_traversal_and_internal_folders_without_deleting_anything(self):
        for target in ('../dispatcher', 'dispatcher/..', '_jobs/first', 'dispatcher/_tmp',
                       'dispatcher/C:drive', 'dispatcher/%5Cfirst'):
            with self.subTest(target=target):
                self.assertIn(self.client.delete('/api/dispatchers/' + target).status_code, (400, 404))
        self.assertTrue((self.root / 'dispatcher/first/grades.json').exists())
        self.assertTrue((self.root / 'dispatcher/second/grades.json').exists())

    def test_io_failure_is_reported_and_keeps_the_call(self):
        with patch.object(dispatchers.shutil, 'rmtree', side_effect=PermissionError):
            self.assertEqual(self.client.delete('/api/dispatchers/dispatcher/first').status_code, 500)
        self.assertTrue((self.root / 'dispatcher/first').exists())


if __name__ == '__main__':
    unittest.main()
