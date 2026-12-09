"""A disk-backed, single-worker queue for local upload processing."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
from threading import RLock
import traceback
import uuid

# Only these jobs ever expire; queued and processing jobs are always kept.
FINISHED_STATUSES = ("completed", "failed")


def _now():
    return datetime.now(timezone.utc)


class UploadJobs:
    def __init__(self, directory, process, retention=None, staging_root=None):
        """
        retention: a timedelta; completed and failed jobs are removed this long
            after they finish. None keeps them forever.
        staging_root: the folder that holds each upload's staging folder. A
            removed job's leftover staging folder (left by a restart during
            processing) is deleted only when it sits directly inside this root.
        """
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.process = process
        self.retention = retention
        self.staging_root = Path(staging_root).resolve() if staging_root else None
        self.lock = RLock()
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="upload")
        self.jobs = {}
        for path in sorted(self.directory.glob("*.json")):
            job = json.loads(path.read_text(encoding="utf-8"))
            if job["status"] == "processing":
                job.update(status="failed", step="Interrupted", finished_at=_now().isoformat(),
                           error="Backend restarted during processing. Upload this file again.")
                self._save(job)
            self.jobs[job["id"]] = job
        self._remove_expired()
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
                       created_at=_now().isoformat())
            self.jobs[job["id"]] = job
            self._save(job)
            self.executor.submit(self._run, job["id"])
            return self._public(job)

    def _run(self, job_id):
        self.update(job_id, status="processing", step="Starting")
        try:
            result = self.process(dict(self.jobs[job_id]), lambda step: self.update(job_id, step=step))
            self.update(job_id, status="completed", step="Complete", result=result,
                        finished_at=_now().isoformat())
        except Exception as error:
            traceback.print_exc()
            self.update(job_id, status="failed", step="Failed", error=str(error),
                        finished_at=_now().isoformat())

    @staticmethod
    def _finished_time(job):
        """When a finished job ended; older job files without finished_at use created_at."""
        try:
            moment = datetime.fromisoformat(job.get("finished_at") or job["created_at"])
        except (KeyError, TypeError, ValueError):
            return None
        return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)

    def _remove(self, job_id):
        job = self.jobs.pop(job_id)
        (self.directory / f"{job_id}.json").unlink(missing_ok=True)
        staging = Path(job.get("input_path", "")).parent.resolve()
        if self.staging_root and staging.parent == self.staging_root and staging.is_dir():
            shutil.rmtree(staging, ignore_errors=True)

    def _remove_expired(self):
        """Remove completed and failed jobs that finished longer ago than the retention period."""
        if self.retention is None:
            return
        with self.lock:
            cutoff = _now() - self.retention
            expired = []
            for job_id, job in self.jobs.items():
                if job["status"] not in FINISHED_STATUSES:
                    continue
                finished = self._finished_time(job)
                # An unreadable time is kept rather than guessed at.
                if finished is not None and finished <= cutoff:
                    expired.append(job_id)
            for job_id in expired:
                self._remove(job_id)

    @staticmethod
    def _public(job):
        return {key: value for key, value in job.items() if key != "input_path"}

    def list(self):
        with self.lock:
            self._remove_expired()
            return [self._public(job) for job in sorted(self.jobs.values(), key=lambda item: item["created_at"])]
