import os
import uuid
import asyncio
import shutil
import logging
from typing import Optional

from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, BackgroundTasks
from pydantic import BaseModel
from app.dependencies import require_teacher
from app.services.supabase_client import get_admin_client
from app.services import transcription, ai_processing
from app.config import get_settings

router = APIRouter(prefix="/sessions", tags=["sessions"])
logger = logging.getLogger(__name__)

ALLOWED_AUDIO_TYPES = {
    "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave",
    "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "audio/x-aac",
    "audio/ogg", "audio/webm", "audio/flac",
}


def _content_type_base(content_type: Optional[str]) -> str:
    if not content_type:
        return ""
    return content_type.split(";", 1)[0].strip().lower()


def _effective_audio_type(content_type: Optional[str], filename: Optional[str]) -> Optional[str]:
    """Map upload Content-Type (and filename) to a normalized audio type we accept."""
    base = _content_type_base(content_type)
    if base in ALLOWED_AUDIO_TYPES:
        return base
    fn = (filename or "").lower()
    # MediaRecorder / FormData often sends application/octet-stream even for .webm.
    if base in ("", "application/octet-stream", "binary/octet-stream"):
        if fn.endswith(".webm"):
            return "audio/webm"
        if fn.endswith(".ogg") or fn.endswith(".oga"):
            return "audio/ogg"
        if fn.endswith(".mp3"):
            return "audio/mpeg"
        if fn.endswith(".wav"):
            return "audio/wav"
        if fn.endswith(".m4a") or fn.endswith(".aac"):
            return "audio/mp4"
        if fn.endswith(".mp4"):
            return "audio/mp4"
        if fn.endswith(".flac"):
            return "audio/flac"
    return None


def _response_data(resp):
    """Safely extract `.data` from Supabase responses."""
    if resp is None:
        return None
    if isinstance(resp, dict):
        return resp.get("data")
    return getattr(resp, "data", None)


class CreateSessionRequest(BaseModel):
    class_id: str
    session_date: str  # ISO date string YYYY-MM-DD
    had_absence: bool = False


class AttendanceEntry(BaseModel):
    student_id: str
    attendance_status: str  # "present" | "absent"


class AttendanceRequest(BaseModel):
    attendance: list[AttendanceEntry]


def _assert_teacher_owns_session(session_id: str, teacher_id: str) -> dict:
    client = get_admin_client()
    result = (
        client.table("sessions")
        .select("*, classes(teacher_id)")
        .eq("id", session_id)
        .maybe_single()
        .execute()
    )
    session = _response_data(result)
    if not session:
        raise HTTPException(404, "Session not found")
    if session["classes"]["teacher_id"] != teacher_id:
        raise HTTPException(403, "Access denied")
    return session


@router.post("", status_code=201)
def create_session(body: CreateSessionRequest, user=Depends(require_teacher)):
    client = get_admin_client()
    # Verify teacher owns this class
    cls = client.table("classes").select("id").eq("id", body.class_id).eq("teacher_id", user["sub"]).maybe_single().execute()
    if not _response_data(cls):
        raise HTTPException(404, "Class not found")

    data = client.table("sessions").insert({
        "class_id": body.class_id,
        "session_date": body.session_date,
        "had_absence": body.had_absence,
        "recording_status": "pending",
    }).execute()
    created = _response_data(data) or []
    if not created:
        raise HTTPException(500, "Failed to create session")
    return created[0]


@router.post("/{session_id}/attendance", status_code=201)
def save_attendance(session_id: str, body: AttendanceRequest, user=Depends(require_teacher)):
    _assert_teacher_owns_session(session_id, user["sub"])
    client = get_admin_client()

    rows = [
        {"session_id": session_id, "student_id": e.student_id, "attendance_status": e.attendance_status}
        for e in body.attendance
    ]
    # Upsert to allow re-submission
    data = client.table("attendance").upsert(rows, on_conflict="session_id,student_id").execute()

    # Update had_absence flag on session
    has_absent = any(e.attendance_status == "absent" for e in body.attendance)
    client.table("sessions").update({"had_absence": has_absent}).eq("id", session_id).execute()

    saved = _response_data(data) or []
    return {"saved": len(saved)}


@router.post("/{session_id}/recording", status_code=201)
async def upload_recording(
    session_id: str,
    file: UploadFile = File(...),
    user=Depends(require_teacher),
    settings=Depends(get_settings),
):
    _assert_teacher_owns_session(session_id, user["sub"])

    base_type = _effective_audio_type(file.content_type, file.filename)
    if not base_type:
        raise HTTPException(
            400,
            f"Unsupported file type: {file.content_type or 'unknown'} ({file.filename or 'no name'}). "
            "Use MP3, WAV, M4A, OGG, or WebM.",
        )

    # Save file locally
    os.makedirs(settings.upload_dir, exist_ok=True)
    ext = os.path.splitext(file.filename or "")[1]
    if not ext:
        ext_by_type = {
            "audio/webm": ".webm",
            "audio/mpeg": ".mp3",
            "audio/mp3": ".mp3",
            "audio/wav": ".wav",
            "audio/wave": ".wav",
            "audio/x-wav": ".wav",
            "audio/mp4": ".m4a",
            "audio/m4a": ".m4a",
            "audio/x-m4a": ".m4a",
            "audio/aac": ".aac",
            "audio/x-aac": ".aac",
            "audio/ogg": ".ogg",
            "audio/flac": ".flac",
        }
        ext = ext_by_type.get(base_type, ".mp3")
    filename = f"{session_id}_{uuid.uuid4().hex}{ext}"
    file_path = os.path.join(settings.upload_dir, filename)

    content = await file.read()
    with open(file_path, "wb") as f:
        f.write(content)

    # Record in DB
    client = get_admin_client()
    client.table("recordings").insert({
        "session_id": session_id,
        "file_path": file_path,
    }).execute()

    # Mark session recording as uploaded
    client.table("sessions").update({"recording_status": "uploaded"}).eq("id", session_id).execute()

    return {"status": "uploaded", "file": filename}


@router.post("/{session_id}/process", status_code=202)
def process_session(
    session_id: str,
    background_tasks: BackgroundTasks,
    user=Depends(require_teacher),
):
    session = _assert_teacher_owns_session(session_id, user["sub"])

    if session["recording_status"] != "uploaded":
        raise HTTPException(400, "No recording uploaded for this session")

    # Whisper requires ffmpeg to decode uploaded audio/video containers.
    if shutil.which("ffmpeg") is None:
        raise HTTPException(
            500,
            "FFmpeg is not installed on the backend machine. Install ffmpeg and restart the backend.",
        )

    # Check recording exists
    client = get_admin_client()
    rec = (
        client.table("recordings")
        .select("file_path")
        .eq("session_id", session_id)
        .order("uploaded_at", desc=True)
        .limit(1)
        .execute()
    )
    rec_data = _response_data(rec) or []
    if not rec_data:
        raise HTTPException(400, "Recording file not found")

    file_path = rec_data[0]["file_path"]

    # Create lesson packet in "processing" state
    existing = client.table("lesson_packets").select("id").eq("session_id", session_id).maybe_single().execute()
    existing_data = _response_data(existing)
    if existing_data:
        client.table("lesson_packets").update({"status": "processing"}).eq("session_id", session_id).execute()
        packet_id = existing_data["id"]
    else:
        result = client.table("lesson_packets").insert({
            "session_id": session_id,
            "status": "processing",
        }).execute()
        inserted = _response_data(result) or []
        if not inserted:
            raise HTTPException(500, "Failed to create lesson packet")
        packet_id = inserted[0]["id"]

    background_tasks.add_task(_run_pipeline, packet_id, session_id, file_path)
    return {"status": "processing", "packet_id": packet_id}


def _run_pipeline(packet_id: str, session_id: str, file_path: str):
    """Background task: transcribe → summarize → generate quiz."""
    client = get_admin_client()
    try:
        # Step 1: Transcribe
        transcript = transcription.transcribe(file_path)

        # Step 2: Summarize + key points
        summary = ai_processing.summarize(transcript)
        key_points = ai_processing.extract_key_points(transcript)

        # Step 3: Save lesson packet in pending state (review-ready but not student-visible).
        # Some deployed DBs may not yet have the optional 'draft' status migration applied.
        client.table("lesson_packets").update({
            "transcript": transcript,
            "summary": summary,
            "key_points_json": key_points,
            "status": "pending",
        }).eq("id", packet_id).execute()

        # Step 4: Generate quiz
        quiz_questions = ai_processing.generate_quiz(transcript, summary)

        quiz_result = client.table("quizzes").insert({
            "lesson_packet_id": packet_id,
            "title": "Lesson Quiz",
            "question_count": len(quiz_questions),
        }).execute()
        quiz_id = quiz_result.data[0]["id"]

        question_rows = [
            {
                "quiz_id": quiz_id,
                "question_text": q["question"],
                "options_json": q["options"],
                "correct_answer": q["correct_answer"],
            }
            for q in quiz_questions
        ]
        if question_rows:
            client.table("quiz_questions").insert(question_rows).execute()

    except Exception:
        client.table("lesson_packets").update({"status": "failed"}).eq("id", packet_id).execute()
        logger.exception("Lesson packet pipeline failed for session %s", session_id)


@router.get("/{session_id}/lesson-packet")
def get_lesson_packet(session_id: str, user=Depends(require_teacher)):
    _assert_teacher_owns_session(session_id, user["sub"])
    client = get_admin_client()
    data = client.table("lesson_packets").select("*").eq("session_id", session_id).maybe_single().execute()
    packet = _response_data(data)
    if not packet:
        raise HTTPException(404, "Lesson packet not found")
    return packet
