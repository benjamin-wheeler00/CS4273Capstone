from datetime import datetime, timedelta, timezone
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

    def test_expiry_never_removes_queued_or_processing_jobs(self):
        started, release = Event(), Event()
        def process(job, progress):
            if job["filename"] == "fails.json":
                raise ValueError("Bad call")
            if job["filename"] == "slow.json":
                started.set()
                self.assertTrue(release.wait(5))
            return {}
        with tempfile.TemporaryDirectory() as directory:
            # Zero retention: every finished job is expired as soon as the list is read.
            queue = UploadJobs(directory, process, retention=timedelta(0))
            try:
                queue.enqueue("done.json", "1", "done.json")
                queue.enqueue("fails.json", "1", "fails.json")
                queue.enqueue("slow.json", "1", "slow.json")
                self.assertTrue(started.wait(5))
                queue.enqueue("waiting.json", "1", "waiting.json")
                self.assertEqual([(job["filename"], job["status"]) for job in queue.list()],
                                 [("slow.json", "processing"), ("waiting.json", "queued")])
                self.assertEqual(len(list(Path(directory).glob("*.json"))), 2)
            finally:
                release.set()
                queue.executor.shutdown(wait=True)
            self.assertEqual(queue.list(), [])
            self.assertEqual(list(Path(directory).glob("*.json")), [])

    def test_finished_jobs_past_retention_are_removed_automatically(self):
        old = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        recent = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        jobs = [
            dict(id="old-done", status="completed", created_at=old, finished_at=old),
            dict(id="old-failed", status="failed", created_at=old),  # no finished_at: uses created_at
            dict(id="recent-done", status="completed", created_at=recent, finished_at=recent),
            dict(id="old-queued", status="queued", created_at=old),
            dict(id="bad-time", status="completed", created_at="not a time"),
        ]
        with tempfile.TemporaryDirectory() as directory:
            for job in jobs:
                job.update(filename=f"{job['id']}.json", nature_code="1", input_path="x.json", step="")
                (Path(directory) / f"{job['id']}.json").write_text(json.dumps(job))
            release = Event()
            queue = UploadJobs(directory, lambda job, progress: release.wait(5) and {},
                               retention=timedelta(hours=1))
            try:
                remaining = {job["id"]: job["status"] for job in queue.list()}
                self.assertEqual(set(remaining), {"recent-done", "old-queued", "bad-time"})
                self.assertFalse((Path(directory) / "old-done.json").exists())
                self.assertFalse((Path(directory) / "old-failed.json").exists())
            finally:
                release.set()
                queue.executor.shutdown(wait=True)
            # The old queued job finished just now, so it is not expired.
            self.assertIn("old-queued", {job["id"] for job in queue.list()})

    def test_expiring_interrupted_job_deletes_only_its_staging_folder(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            staging_root = root / "_tmp"
            inside = staging_root / "abc123"
            outside = root / "elsewhere"
            for folder in (inside, outside):
                folder.mkdir(parents=True)
                (folder / "input.zip").write_bytes(b"zip")
            jobs_dir = root / "_jobs"
            jobs_dir.mkdir()
            for job_id, folder in (("inside", inside), ("outside", outside)):
                job = dict(id=job_id, filename="call.zip", nature_code="1", status="processing",
                           input_path=str(folder / "input.zip"), created_at=job_id)
                (jobs_dir / f"{job_id}.json").write_text(json.dumps(job))
            # Interrupted jobs are marked failed on startup and, with zero retention, expire at once.
            queue = UploadJobs(jobs_dir, lambda job, progress: {}, retention=timedelta(0),
                               staging_root=staging_root)
            queue.executor.shutdown(wait=True)
            self.assertEqual(queue.list(), [])
            self.assertFalse(inside.exists())
            self.assertTrue(staging_root.exists())
            self.assertTrue((outside / "input.zip").exists())


if __name__ == "__main__":
    unittest.main()
