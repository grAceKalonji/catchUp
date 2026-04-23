import jwt
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.config import get_settings

# Same UUID as frontend `devAuth.js` DEV_USER_ID — DB rows for local dev must use this teacher/student id.
DEV_BYPASS_USER_SUB = "00000000-0000-4000-8000-000000000001"

bearer_optional = HTTPBearer(auto_error=False)


def get_current_user(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_optional),
    settings=Depends(get_settings),
):
    # When local dev bypass is on, always use the dev user so a stale or wrong Bearer token
    # (e.g. leftover Supabase session) does not block uploads with "Invalid token".
    if settings.dev_bypass_auth:
        role = (request.headers.get("x-catchup-dev-role") or "teacher").lower()
        if role not in ("teacher", "student"):
            role = "teacher"
        return {
            "sub": DEV_BYPASS_USER_SUB,
            "user_metadata": {"role": role},
            "role": role,
        }

    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    token = credentials.credentials
    try:
        payload = jwt.decode(
            token,
            settings.supabase_jwt_secret,
            algorithms=["HS256"],
            audience="authenticated",
        )
        return payload
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                "Invalid token: try signing out and back in, or confirm backend SUPABASE_JWT_SECRET "
                "matches your Supabase project (Settings → API → JWT Secret)."
            ),
        )


def require_teacher(user=Depends(get_current_user)):
    role = user.get("user_metadata", {}).get("role") or user.get("role")
    if role != "teacher":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Teacher access required")
    return user


def require_student(user=Depends(get_current_user)):
    role = user.get("user_metadata", {}).get("role") or user.get("role")
    if role != "student":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Student access required")
    return user
