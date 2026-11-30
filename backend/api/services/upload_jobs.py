"""A disk-backed, single-worker queue for local upload processing."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
from threading import RLock
import traceback
import uuid


class UploadJobs:
    def __init__(self, directory, process):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.process = process
        self.lock = RLock()
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="upload")
        self.jobs = {}
        for path in sorted(self.directory.glob("*.json")):
            job = json.loads(path.read_text(encoding="utf-8"))
            if job["status"] == "processing":
                job.update(status="failed", step="Interrupted", error="Backend restarted during processing. Upload this file again.")
                self._save(job)
            self.jobs[job["id"]] = job
        for job in sorted(self.jobs.values(), key=lambda item: item["created_at"]):
            if job["status"] == "queued":
                self.executor.submit(self._run, job["id"])

    def _save(self, job):
        target = self.directory / f"{job['id']}.json"
        temporary = target.with_suffix(".tmp")
        temporary.write_text(json.dumps(job), encoding="utf-8")
        temporary.replace(target)

    def update(self, job_id, **changes):
        with self.lock:
            self.jobs[job_id].update(changes)
            self._save(self.jobs[job_id])

    def enqueue(self, filename, nature_code, input_path):
        with self.lock:
            job = dict(id=uuid.uuid4().hex, filename=filename, nature_code=nature_code,
                       input_path=str(input_path), status="queued", step="Queued",
                       created_at=datetime.now(timezone.utc).isoformat())
            self.jobs[job["id"]] = job
            self._save(job)
            self.executor.submit(self._run, job["id"])
            return self._public(job)

    def _run(self, job_id):
        self.update(job_id, status="processing", step="Starting")
        try:
            result = self.process(dict(self.jobs[job_id]), lambda step: self.update(job_id, step=step))
            self.update(job_id, status="completed", step="Complete", result=result)
        except Exception as error:
            traceback.print_exc()
            self.update(job_id, status="failed", step="Failed", error=str(error))

    @staticmethod
    def _public(job):
        return {key: value for key, value in job.items() if key != "input_path"}

    def list(self):
        with self.lock:
            return [self._public(job) for job in sorted(self.jobs.values(), key=lambda item: item["created_at"])]
