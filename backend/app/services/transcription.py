import whisper
import os

# Load the model once at module level (use "base" for speed, "small"/"medium" for accuracy)
_model = None


def get_model():
    global _model
    if _model is None:
        _model = whisper.load_model("base")
    return _model


def transcribe(file_path: str) -> str:
    """
    Transcribe an audio file using OpenAI Whisper.
    Returns the full transcript as a string.
    """
    model = get_model()
    result = model.transcribe(file_path)
    return result["text"].strip()
