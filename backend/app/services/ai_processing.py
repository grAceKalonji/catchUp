import json
import re
import requests
from app.config import get_settings

HF_API_BASE = "https://api-inference.huggingface.co/models"

SUMMARIZATION_MODEL = "facebook/bart-large-cnn"
GENERATION_MODEL    = "google/flan-t5-large"


def _hf_headers() -> dict:
    settings = get_settings()
    return {"Authorization": f"Bearer {settings.huggingface_api_key}"}


def summarize(transcript: str) -> str:
    """
    Generate a concise lecture summary using BART.
    Falls back to a truncated transcript excerpt on failure.
    """
    # BART has a max input of ~1024 tokens — truncate to ~3000 chars
    text = transcript[:3000]

    resp = requests.post(
        f"{HF_API_BASE}/{SUMMARIZATION_MODEL}",
        headers=_hf_headers(),
        json={
            "inputs": text,
            "parameters": {
                "max_length": 300,
                "min_length": 80,
                "do_sample": False,
            },
        },
        timeout=60,
    )

    if resp.status_code == 200:
        data = resp.json()
        if isinstance(data, list) and data:
            return data[0].get("summary_text", "").strip()

    # Fallback: return first 500 chars of transcript
    return transcript[:500] + "..."


def extract_key_points(transcript: str) -> list[str]:
    """
    Extract 5 key points from the lecture transcript using Flan-T5.
    """
    text = transcript[:2000]
    prompt = (
        "Extract exactly 5 key points from this lecture. "
        "Format each as a single sentence starting with a number and period (e.g. '1. ...'). "
        f"Lecture: {text}"
    )

    resp = requests.post(
        f"{HF_API_BASE}/{GENERATION_MODEL}",
        headers=_hf_headers(),
        json={
            "inputs": prompt,
            "parameters": {"max_new_tokens": 300},
        },
        timeout=60,
    )

    if resp.status_code == 200:
        data = resp.json()
        raw = ""
        if isinstance(data, list) and data:
            raw = data[0].get("generated_text", "")
        elif isinstance(data, dict):
            raw = data.get("generated_text", "")

        # Parse numbered lines
        points = re.findall(r'\d+\.\s+(.+)', raw)
        if points:
            return [p.strip() for p in points[:5]]

    # Fallback: split transcript into sentences and return first 5
    sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', transcript) if len(s.strip()) > 20]
    return sentences[:5]


def generate_quiz(transcript: str, summary: str) -> list[dict]:
    """
    Generate 5 multiple-choice questions from the lecture.
    Returns a list of dicts: {question, options, correct_answer}
    """
    # Use summary + start of transcript for context
    context = f"Summary: {summary}\n\nTranscript excerpt: {transcript[:1500]}"

    prompt = (
        "You are a teacher creating a multiple choice quiz. "
        "Based only on the lecture content below, generate 5 multiple choice questions. "
        "For each question provide exactly 4 options labeled A, B, C, D and indicate the correct answer. "
        "Format your response as JSON array like: "
        '[{"question": "...", "options": ["A. ...", "B. ...", "C. ...", "D. ..."], "correct": "A. ..."}, ...] '
        f"\n\nLecture content:\n{context}"
    )

    resp = requests.post(
        f"{HF_API_BASE}/{GENERATION_MODEL}",
        headers=_hf_headers(),
        json={
            "inputs": prompt,
            "parameters": {"max_new_tokens": 800},
        },
        timeout=90,
    )

    if resp.status_code == 200:
        data = resp.json()
        raw = ""
        if isinstance(data, list) and data:
            raw = data[0].get("generated_text", "")
        elif isinstance(data, dict):
            raw = data.get("generated_text", "")

        # Try to parse JSON from the response
        json_match = re.search(r'\[.*\]', raw, re.DOTALL)
        if json_match:
            try:
                questions = json.loads(json_match.group())
                return _normalize_questions(questions)
            except json.JSONDecodeError:
                pass

    # Fallback: generate basic questions from key points
    return _fallback_questions(transcript)


def _normalize_questions(raw: list) -> list[dict]:
    """Normalize varied JSON structures into a consistent format."""
    result = []
    for item in raw[:5]:
        question = item.get("question") or item.get("q", "")
        options = item.get("options") or item.get("choices", [])
        correct = item.get("correct") or item.get("answer") or item.get("correct_answer", "")

        if not question or not options:
            continue

        # Ensure options are plain strings
        opts = [str(o) for o in options[:4]]
        result.append({
            "question": question.strip(),
            "options": opts,
            "correct_answer": correct.strip(),
        })
    return result


def _fallback_questions(transcript: str) -> list[dict]:
    """Return placeholder questions when AI generation fails."""
    sentences = [s.strip() for s in re.split(r'(?<=[.!?])\s+', transcript) if len(s.strip()) > 30]
    questions = []
    for i, sentence in enumerate(sentences[:5]):
        questions.append({
            "question": f"Which of the following best describes: '{sentence[:80]}...'?",
            "options": [
                "A. This was a key concept discussed in the lesson",
                "B. This was not mentioned in the lesson",
                "C. This contradicts what was taught",
                "D. This is unrelated to the topic",
            ],
            "correct_answer": "A. This was a key concept discussed in the lesson",
        })
    return questions
