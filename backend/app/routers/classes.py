from typing import Optional

from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from app.dependencies import require_teacher
from app.services.supabase_client import get_admin_client

router = APIRouter(prefix="/classes", tags=["classes"])


class CreateClassRequest(BaseModel):
    class_name: str
    subject: str
    period: Optional[str] = None


class EnrollRequest(BaseModel):
    student_id: str


@router.post("", status_code=201)
def create_class(body: CreateClassRequest, user=Depends(require_teacher)):
    client = get_admin_client()
    data = client.table("classes").insert({
        "teacher_id": user["sub"],
        "class_name": body.class_name,
        "subject": body.subject,
        "period": body.period,
    }).execute()
    return data.data[0]


@router.get("")
def list_classes(user=Depends(require_teacher)):
    client = get_admin_client()
    data = client.table("classes").select("*").eq("teacher_id", user["sub"]).execute()
    return data.data


@router.get("/{class_id}")
def get_class(class_id: str, user=Depends(require_teacher)):
    client = get_admin_client()
    data = client.table("classes").select("*").eq("id", class_id).eq("teacher_id", user["sub"]).maybe_single().execute()
    if not data.data:
        raise HTTPException(404, "Class not found")
    return data.data


@router.post("/{class_id}/enroll", status_code=201)
def enroll_student(class_id: str, body: EnrollRequest, user=Depends(require_teacher)):
    client = get_admin_client()
    # Verify teacher owns this class
    cls = client.table("classes").select("id").eq("id", class_id).eq("teacher_id", user["sub"]).maybe_single().execute()
    if not cls.data:
        raise HTTPException(404, "Class not found")

    data = client.table("enrollments").insert({
        "class_id": class_id,
        "student_id": body.student_id,
    }).execute()
    return data.data[0]
