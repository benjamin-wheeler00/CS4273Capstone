import json
from pathlib import Path
import tempfile
from threading import Event
import unittest

from api.services.upload_jobs import UploadJobs


class UploadJobsTests(unittest.TestCase):
    def test_append_while_processing_and_continue_after_failure(self):
        started, release = Event(), Event()
        calls = []
        def process(job, progress):
            calls.append(job["filename"])
            if job["filename"] == "first.json":
                started.set()
                self.assertTrue(release.wait(5))
                raise ValueError("Invalid first call")
            progress("Grading questions")
            return {"dispatcherName": "test", "outputDestination": "output/test/call"}
        with tempfile.TemporaryDirectory() as directory:
            queue = UploadJobs(directory, process)
            try:
                first = queue.enqueue("first.json", "1", "first.json")
                self.assertTrue(started.wait(5))
                second = queue.enqueue("second.zip", "2", "second.zip")
                jobs = {job["id"]: job for job in queue.list()}
                self.assertEqual(jobs[first["id"]]["status"], "processing")
                self.assertEqual(jobs[second["id"]]["status"], "queued")
                self.assertNotIn("input_path", jobs[first["id"]])
            finally:
                release.set()
                queue.executor.shutdown(wait=True)
            self.assertEqual(calls, ["first.json", "second.zip"])
            jobs = queue.list()
            self.assertEqual([job["status"] for job in jobs], ["failed", "completed"])
            self.assertEqual(jobs[0]["error"], "Invalid first call")
            reloaded = UploadJobs(directory, process)
            reloaded.executor.shutdown(wait=True)
            self.assertEqual(reloaded.list(), jobs)
            self.assertEqual(len(calls), 2)

    def test_restart_recovers_queued_files_without_replaying_partial_processing(self):
        with tempfile.TemporaryDirectory() as directory:
            for index, status in enumerate(("processing", "queued")):
                job = dict(id=str(index), filename=f"{index}.json", nature_code="1",
                           input_path="test.json", created_at=str(index), status=status)
                (Path(directory) / f"{index}.json").write_text(json.dumps(job))
            processed = []
            queue = UploadJobs(directory, lambda job, progress: processed.append(job["id"]) or {})
            queue.executor.shutdown(wait=True)
            self.assertEqual(processed, ["1"])
            self.assertEqual([job["status"] for job in queue.list()], ["failed", "completed"])
            self.assertIn("restarted", queue.list()[0]["error"])


if __name__ == "__main__":
    unittest.main()
