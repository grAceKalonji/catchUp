from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from app.dependencies import get_current_user, require_student
from app.services.supabase_client import get_admin_client

router = APIRouter(prefix="/quizzes", tags=["quizzes"])


class SubmitAnswers(BaseModel):
    answers: dict[str, str]  # {question_id: selected_option}


@router.get("/{quiz_id}")
def get_quiz(quiz_id: str, user=Depends(get_current_user)):
    client = get_admin_client()
    data = (
        client.table("quizzes")
        .select("*, quiz_questions(*)")
        .eq("id", quiz_id)
        .maybe_single()
        .execute()
    )
    if not data.data:
        raise HTTPException(404, "Quiz not found")

    quiz = data.data
    # Hide correct answers from students
    role = user.get("user_metadata", {}).get("role") or user.get("role")
    if role == "student":
        for q in quiz.get("quiz_questions", []):
            q.pop("correct_answer", None)

    return quiz


@router.post("/{quiz_id}/submit")
def submit_quiz(quiz_id: str, body: SubmitAnswers, user=Depends(require_student)):
    client = get_admin_client()

    # Fetch questions with correct answers
    questions = (
        client.table("quiz_questions")
        .select("id, correct_answer")
        .eq("quiz_id", quiz_id)
        .execute()
    )

    if not questions.data:
        raise HTTPException(404, "Quiz not found")

    # Score
    total = len(questions.data)
    score = sum(
        1 for q in questions.data
        if body.answers.get(q["id"]) == q["correct_answer"]
    )

    # Record attempt (upsert so students can retake)
    client.table("quiz_attempts").upsert({
        "quiz_id": quiz_id,
        "student_id": user["sub"],
        "score": score,
        "total": total,
    }, on_conflict="quiz_id,student_id").execute()

    return {"score": score, "total": total, "percentage": round(score / total * 100)}
