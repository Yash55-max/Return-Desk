from pathlib import Path
import os
import secrets
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"

# Load root .env.local if present (do not override explicit environment variables)
env_local = ROOT_DIR / ".env.local"
if env_local.exists():
    load_dotenv(env_local, override=False)

GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
USE_MOCK_AI: bool = os.getenv("USE_MOCK_AI", "false").lower() == "true"
COOKIE_SECURE: bool = os.getenv("COOKIE_SECURE", "false").lower() == "true"

SESSION_SECRET: str = os.getenv("SESSION_SECRET", "").strip()
if len(SESSION_SECRET) < 16:
    SESSION_SECRET = secrets.token_hex(32)


def get_ai_mode() -> str:
    if USE_MOCK_AI:
        return "mock_forced"
    if not GEMINI_API_KEY:
        return "mock_no_key"
    return "live"
