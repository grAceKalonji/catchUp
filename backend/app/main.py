from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import auth, classes, sessions, quizzes

app = FastAPI(title="catchUp API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",  # Vite dev server
        "https://catchup.vercel.app",  # Production (update with your domain)
    ],
    # Covers Vite on other ports and 127.0.0.1 (common cause of silent CORS / "network" failures).
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(classes.router)
app.include_router(sessions.router)
app.include_router(quizzes.router)


@app.get("/health")
def health():
    return {"status": "ok", "app": "catchUp"}
