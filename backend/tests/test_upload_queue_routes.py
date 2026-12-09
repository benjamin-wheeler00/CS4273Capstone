"""Exercise real staging, queueing, and record persistence without loading AI models."""

from datetime import timedelta
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
from threading import Event
import types
import unittest
from unittest.mock import Mock, patch

from flask import Flask


class UploadQueueRouteTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        modules = {}
        for name, attrs in {
            'ai_grader': {'grade_transcript_file': Mock()},
            'nature_codes': {'get_nature_codes_master': lambda: {'1': {'nature_code_name': 'Falls'}, '2': {'nature_code_name': 'Seizures'}}},
            'speaker_separation': {'speaker_separation': Mock()},
            'whisperx_transcriber': {'get_transcriber': Mock()},
        }.items():
            module = types.ModuleType(f'api.services.{name}')
            module.__dict__.update(attrs)
            modules[module.__name__] = module
        spec = importlib.util.spec_from_file_location('upload_test_routes', Path(__file__).parents[1] / 'api/routes/upload.py')
        self.routes = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, modules):
            spec.loader.exec_module(self.routes)
        self.routes.OUTPUT_DIR = Path(self.directory.name)
        self.routes.grade_transcript_file.side_effect = self.grade
        app = Flask(__name__)
        app.register_blueprint(self.routes.upload_bp, url_prefix='/api')
        self.client = app.test_client()
        self.release = Event()
        self.started = Event()
        self.addCleanup(self.shutdown)

    def shutdown(self):
        self.release.set()
        if self.routes._job_queue:
            self.routes._job_queue.executor.shutdown(wait=True)

    def grade(self, code, transcript_path, directory, **kwargs):
        self.started.set()
        if not self.release.wait(5):
            raise RuntimeError('Test timed out')
        result = {'detected_nature_code': code, 'grade_percentage': 100}
        path = directory / 'grades.json'
        path.write_text(json.dumps(result))
        return result, path

    def transcript(self, agent='test'):
        return dict(date='20261130', time='120000', agent_name=agent, segments=[])

    def test_missing_or_invalid_code_rejects_before_processing_or_staging(self):
        for code in ('', 'invalid', '0'):
            response = self.client.post(f'/api/upload?nature_code={code}', json=self.transcript())
            self.assertEqual(response.status_code, 400)
        self.routes.grade_transcript_file.assert_not_called()
        self.assertEqual(list(Path(self.directory.name).iterdir()), [])

    def test_mixed_batch_accepts_more_files_while_first_is_processing(self):
        first = self.client.post('/api/upload?nature_code=1', json=self.transcript())
        self.assertEqual(first.status_code, 202)
        self.assertTrue(self.started.wait(5))
        def zip_content(file, filename, directory):
            path = directory / 'transcript.json'
            path.write_text(json.dumps(self.transcript('zip-agent')))
            return dict(date='20261130', time='120001', agent_name='zip-agent', transcript_path=path), None
        self.routes.process_zip_upload = Mock(side_effect=zip_content)
        second = self.client.post('/api/upload', data={'nature_code': '2', 'file': (io.BytesIO(b'zip stub'), 'call.ZIP')})
        self.assertEqual(second.status_code, 202)
        jobs = self.client.get('/api/upload/jobs').json
        self.assertEqual([job['status'] for job in jobs], ['processing', 'queued'])
        self.assertNotIn('input_path', jobs[0])
        self.shutdown()
        jobs = self.client.get('/api/upload/jobs').json
        self.assertEqual([job['status'] for job in jobs], ['completed', 'completed'])
        self.assertEqual([call.args[0] for call in self.routes.grade_transcript_file.call_args_list], ['1', '2'])
        grades = list(Path(self.directory.name).glob('*/*/*grades.json'))
        self.assertEqual(len(grades), 2)
        for path in grades:
            self.assertEqual(json.loads(path.read_text())['nature_code_source'], 'manual')

    def test_finished_jobs_leave_the_list_once_expired_but_active_jobs_stay(self):
        with patch.object(self.routes, 'job_retention', return_value=timedelta(0)):
            self.client.post('/api/upload?nature_code=1', json=self.transcript())
            self.assertTrue(self.started.wait(5))
            self.client.post('/api/upload?nature_code=2', json=self.transcript('second'))
            jobs = self.client.get('/api/upload/jobs').json
            self.assertEqual([job['status'] for job in jobs], ['processing', 'queued'])
            self.shutdown()
            self.assertEqual(self.client.get('/api/upload/jobs').json, [])
        # The graded records themselves are kept.
        self.assertEqual(len(list(Path(self.directory.name).glob('*/*/*grades.json'))), 2)

    def test_retention_setting(self):
        key = 'UPLOAD_JOB_RETENTION_HOURS'
        cases = ((None, timedelta(hours=1)), ('0', None), ('2.5', timedelta(hours=2.5)),
                 ('soon', timedelta(hours=1)))
        for value, expected in cases:
            with self.subTest(value=value), patch.dict(os.environ):
                os.environ.pop(key, None)
                if value is not None:
                    os.environ[key] = value
                self.assertEqual(self.routes.job_retention(), expected)

    def test_bad_json_is_rejected_without_a_job_and_good_json_file_is_queued(self):
        response = self.client.post('/api/upload', data={'nature_code': '1', 'file': (io.BytesIO(b'{broken'), 'bad.json')})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.client.get('/api/upload/jobs').json, [])
        self.release.set()
        response = self.client.post('/api/upload', data={'nature_code': '1', 'file': (io.BytesIO(json.dumps(self.transcript()).encode()), 'call.JSON')})
        self.assertEqual(response.status_code, 202)
        self.shutdown()
        jobs = self.client.get('/api/upload/jobs').json
        self.assertEqual(jobs[0]['status'], 'completed', jobs)


if __name__ == '__main__':
    unittest.main()
