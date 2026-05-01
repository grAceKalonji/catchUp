import jwt
import requests
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.config import get_settings

# Same UUID as frontend `devAuth.js` DEV_USER_ID — DB rows for local dev must use this teacher/student id.
DEV_BYPASS_USER_SUB = "00000000-0000-4000-8000-000000000001"

bearer_optional = HTTPBearer(auto_error=False)


def _verify_token_with_supabase(token: str, settings) -> Optional[dict]:
    """Fallback verification for projects using non-HS256 JWT signing keys."""
    try:
        resp = requests.get(
            f"{settings.supabase_url}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": settings.supabase_service_role_key,
            },
            timeout=10,
        )
    except requests.RequestException:
        return None

    if resp.status_code != 200:
        return None

    user = resp.json() or {}
    user_metadata = user.get("user_metadata") or {}
    app_metadata = user.get("app_metadata") or {}
    role = user_metadata.get("role") or app_metadata.get("role")
    return {
        "sub": user.get("id"),
        "email": user.get("email"),
        "user_metadata": user_metadata,
        "role": role,
    }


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
        fallback_user = _verify_token_with_supabase(token, settings)
        if fallback_user and fallback_user.get("sub"):
            return fallback_user
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=(
                "Invalid token: try signing out and back in. If this persists, ensure your backend "
                "auth config matches your Supabase JWT signing mode."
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
