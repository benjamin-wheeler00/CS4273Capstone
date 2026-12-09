# Standard library
import json
import os
import shutil
import zipfile
import uuid
from datetime import timedelta
from pathlib import Path
from threading import Lock

# Third-party
from flask import Blueprint, request, jsonify
from pathvalidate import sanitize_filename

# Local modules
from api.services.ai_grader import grade_transcript_file
from api.services.nature_codes import get_nature_codes_master
from api.services.upload_jobs import UploadJobs
from api.services.speaker_separation import speaker_separation
from api.services.text_handler import extract_info_from_cdr
from api.services.whisperx_transcriber import get_transcriber

upload_bp = Blueprint('upload', __name__)

# Root of output directory
OUTPUT_DIR = Path("output")
OUTPUT_DIR.mkdir(exist_ok=True)


def create_temp_upload_dir():
    """
    Create an isolated temporary folder for one upload request.
    """
    temp_dir = OUTPUT_DIR / "_tmp" / uuid.uuid4().hex
    temp_dir.mkdir(parents=True, exist_ok=True)
    return temp_dir

def extract_zip_to_temp(file, filename, temp_path):
    """
    Save an uploaded ZIP file and extract its contents to the temp folder.
    """
    zip_path = temp_path / filename
    file.save(str(zip_path))

    with zipfile.ZipFile(zip_path, "r") as zip_ref:
        zip_ref.extractall(temp_path)

def find_required_zip_file(temp_path, pattern, missing_message):
    """
    Find a required extracted file matching a glob pattern.
    """
    matches = list(temp_path.glob(pattern))
    if not matches:
        return None, missing_message

    return matches[0], None

def transcribe_audio(audio_path, temp_path):
    """
    Transcribe the extracted audio file and save the raw transcript JSON.
    """
    transcriber = get_transcriber()
    print(f"Beginning transcription of {audio_path}")
    result = transcriber.transcribe(str(audio_path))

    raw_transcript_path = temp_path / "raw_transcript.json"
    with open(raw_transcript_path, 'w', encoding='utf-8') as f:
        json.dump(result, f, indent=2, ensure_ascii=False)

    print(f"Transcription finished, saved to: {raw_transcript_path}")
    return raw_transcript_path

def process_zip_upload(file, filename, temp_path):
    """
    Extract, transcribe, and speaker-separate a ZIP upload.
    """
    print("Processing zip")
    extract_zip_to_temp(file, filename, temp_path)

    cdr_path, error = find_required_zip_file(temp_path, "*.txt", "No cdr file detected")
    if error:
        return None, error
    print(f"CDR file found: {cdr_path}")

    audio_path, error = find_required_zip_file(temp_path, "*.wav", "No audio file detected")
    if error:
        return None, error
    print(f"Audio file found: {audio_path}")

    date, time, agent_name = extract_info_from_cdr(cdr_path)
    print(f"Info extracted from CDR: Date={date}, Time={time}, Agent={agent_name}")

    raw_transcript_path = transcribe_audio(audio_path, temp_path)

    print("Separating speakers")
    transcript_path = speaker_separation(
        audio_path,
        raw_transcript_path,
        temp_path,
        dispatcher_name=agent_name,
        date_str=date,
        time_str=time,
    )
    print(f"Speaker separation finished, saved to: {transcript_path}")

    return {
        "date": date,
        "time": time,
        "agent_name": agent_name,
        "cdr_path": cdr_path,
        "audio_path": audio_path,
        "transcript_path": transcript_path,
    }, None

def process_json_upload(transcript_data, temp_path):
    """
    Save a JSON transcript body into the temp folder for the grading pipeline.
    """
    print("Processing json")
    date = transcript_data.get("date")
    time = transcript_data.get("time")
    agent_name = (
        transcript_data.get("agent_name") or
        (transcript_data.get("speakers") or [None])[0]
    )
    print(f"Info extracted from transcript: Date={date}, Time={time}, Agent={agent_name}")

    transcript_path = temp_path / "transcript.json"
    with open(transcript_path, 'w', encoding='utf-8') as f:
        json.dump(transcript_data, f, indent=2, ensure_ascii=False)

    return {
        "date": date,
        "time": time,
        "agent_name": agent_name,
        "cdr_path": None,
        "audio_path": None,
        "transcript_path": transcript_path,
    }, None

def grade_upload_transcript(transcript_path, temp_path, nature_code_id):
    """Grade using the operator-selected protocol, without AI classification."""
    nature_code_name = get_nature_codes_master()[nature_code_id].get("nature_code_name", "")
    response, grades_path = grade_transcript_file(
        nature_code_id, transcript_path, temp_path,
        nature_code_reasoning="Nature code selected manually before processing.",
    )
    response["nature_code_source"] = "manual"
    grades_path.write_text(json.dumps(response, indent=2), encoding="utf-8")
    return response, grades_path, nature_code_name


def build_destination_paths(record_data, nature_code_name, grades_path):
    """
    Build final output paths for all files produced by upload processing.
    """
    base_dir = Path(OUTPUT_DIR)
    agent_name = record_data["agent_name"]
    date = record_data["date"]
    time = record_data["time"]

    safe_agent = sanitize_filename(agent_name, replacement_text="-")
    safe_folder = sanitize_filename(f"{date}_{time}_{nature_code_name}", replacement_text="-")
    # Sanitize user-controlled components, not the already configured root path.
    dest_dir = base_dir / safe_agent / safe_folder
    dest_dir.mkdir(parents=True, exist_ok=True)

    base_name = sanitize_filename(
        f"{agent_name}_{date}_{time}_{nature_code_name}",
        replacement_text="-"
    )

    source_suffixes = {
        record_data.get("cdr_path"): "cdr",
        record_data.get("audio_path"): "audio",
        record_data.get("transcript_path"): "transcript",
        grades_path: "grades",
    }

    destination_paths = {}
    for source_path, suffix in source_suffixes.items():
        if source_path is None:
            continue

        source_path = Path(source_path)
        destination_name = sanitize_filename(
            f"{base_name}_{suffix}{source_path.suffix}",
            replacement_text="-"
        )
        destination_paths[source_path] = dest_dir / destination_name

    return dest_dir, destination_paths

def move_outputs_to_destination(source_dest_dict):
    """
    Move generated upload files to their final destination paths.
    """
    for src, dst in source_dest_dict.items():
        shutil.move(src, dst)


def cleanup_temp_dir(temp_path):
    """
    Remove the temporary upload directory.
    """
    try:
        shutil.rmtree(temp_path)
    except Exception as e:
        print(f"Failed to remove temp directory '{temp_path}': {e}")

def process_upload_job(job, progress):
    input_path = Path(job["input_path"])
    temp_path = input_path.parent
    try:
        if input_path.suffix.lower() == ".zip":
            progress("Transcribing audio and separating speakers")
            from werkzeug.datastructures import FileStorage
            with input_path.open("rb") as handle:
                record_data, error = process_zip_upload(FileStorage(handle), "archive.zip", temp_path)
        else:
            progress("Reading transcript")
            record_data, error = process_json_upload(json.loads(input_path.read_text(encoding="utf-8-sig")), temp_path)
        if error:
            raise ValueError(error)
        if not all(record_data.get(key) for key in ("date", "time", "agent_name")):
            raise ValueError("The call must include a date, time, and dispatcher name.")
        progress("Grading questions")
        response, grades_path, nature_name = grade_upload_transcript(
            record_data["transcript_path"], temp_path, job["nature_code"])
        progress("Saving record")
        dest_dir, paths = build_destination_paths(record_data, nature_name, grades_path)
        move_outputs_to_destination(paths)
        return {"outputDestination": str(dest_dir), "dispatcherName": record_data["agent_name"]}
    finally:
        cleanup_temp_dir(temp_path)


_job_queue = None
_job_lock = Lock()
DEFAULT_JOB_RETENTION_HOURS = 1


def job_retention():
    """
    How long completed and failed jobs stay in the queue after they finish, from
    UPLOAD_JOB_RETENTION_HOURS (default 1). 0 turns automatic cleanup off.
    Queued and processing jobs are never removed.
    """
    raw = os.getenv("UPLOAD_JOB_RETENTION_HOURS", str(DEFAULT_JOB_RETENTION_HOURS))
    try:
        hours = float(raw)
    except ValueError:
        print(f"Invalid UPLOAD_JOB_RETENTION_HOURS '{raw}'; using {DEFAULT_JOB_RETENTION_HOURS}.")
        hours = DEFAULT_JOB_RETENTION_HOURS
    return timedelta(hours=hours) if hours > 0 else None


def get_job_queue():
    global _job_queue
    with _job_lock:
        if _job_queue is None:
            _job_queue = UploadJobs(OUTPUT_DIR / "_jobs", process_upload_job,
                                    retention=job_retention(), staging_root=OUTPUT_DIR / "_tmp")
        return _job_queue


@upload_bp.route('/upload/jobs', methods=['GET'])
def list_upload_jobs():
    return jsonify(get_job_queue().list())


@upload_bp.route('/upload', methods=['POST'])
def upload():
    """Stage a file and return immediately; no language processing runs in this request."""
    temp_path = None
    try:
        nature_code = request.form.get("nature_code") or request.args.get("nature_code")
        if not nature_code or nature_code == "0" or nature_code not in get_nature_codes_master():
            return jsonify(error="Select a valid nature code before processing."), 400
        file = request.files.get("file")
        if file:
            filename = file.filename or ""
            extension = Path(filename).suffix.lower()
            if extension not in {".zip", ".json"}:
                return jsonify(error="Only ZIP and JSON files are supported."), 400
        elif request.is_json:
            filename, extension = "transcript.json", ".json"
        else:
            return jsonify(error="No file or JSON transcript provided."), 400
        temp_path = create_temp_upload_dir()
        input_path = temp_path / f"input{extension}"
        if file:
            file.save(input_path)
        else:
            input_path.write_text(json.dumps(request.get_json()), encoding="utf-8")
        if extension == ".json":
            data = json.loads(input_path.read_text(encoding="utf-8-sig"))
            if not isinstance(data, dict) or not isinstance(data.get("segments"), list):
                raise ValueError("JSON transcript must contain a segments array.")
        job = get_job_queue().enqueue(filename, nature_code, input_path)
        temp_path = None  # Ownership passes to the background worker.
        return jsonify(job), 202
    except (ValueError, UnicodeError) as error:
        return jsonify(error=str(error)), 400
    except Exception as error:
        return jsonify(error=str(error)), 500
    finally:
        if temp_path is not None:
            cleanup_temp_dir(temp_path)
