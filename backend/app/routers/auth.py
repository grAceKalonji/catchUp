from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, EmailStr
from app.services.supabase_client import get_admin_client

router = APIRouter(prefix="/auth", tags=["auth"])


class SignUpRequest(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    role: str  # "teacher" or "student"
    school_name: Optional[str] = None


@router.post("/signup", status_code=201)
def signup(body: SignUpRequest):
    if body.role not in ("teacher", "student"):
        raise HTTPException(400, "Role must be 'teacher' or 'student'")

    client = get_admin_client()
    resp = client.auth.admin.create_user({
        "email": body.email,
        "password": body.password,
        "email_confirm": True,
        "user_metadata": {
            "full_name": body.full_name,
            "role": body.role,
            "school_name": body.school_name,
        },
    })

    if not resp.user:
        raise HTTPException(400, "Failed to create user")

    return {"id": resp.user.id, "email": resp.user.email, "role": body.role}
