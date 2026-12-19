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

DATABASE_URL: str = os.getenv("DATABASE_URL", "").strip()
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
USE_MOCK_AI: bool = os.getenv("USE_MOCK_AI", "false").lower() == "true"
COOKIE_SECURE: bool = os.getenv("COOKIE_SECURE", "false").lower() == "true"

# Channel integration (Flipkart Marketplace Seller API — includes Shopsy sellers)
CHANNEL_MODE: str = os.getenv("CHANNEL_MODE", "fixture").strip().lower() or "fixture"
FLIPKART_APP_ID: str = os.getenv("FLIPKART_APP_ID", "").strip()
FLIPKART_APP_SECRET: str = os.getenv("FLIPKART_APP_SECRET", "").strip()
FLIPKART_BASE_URL: str = (
    os.getenv("FLIPKART_BASE_URL", "https://api.flipkart.net").strip().rstrip("/")
    or "https://api.flipkart.net"
)
FLIPKART_WEBHOOK_SECRET: str = os.getenv("FLIPKART_WEBHOOK_SECRET", "").strip()

SESSION_SECRET: str = os.getenv("SESSION_SECRET", "").strip()
if len(SESSION_SECRET) < 16:
    SESSION_SECRET = secrets.token_hex(32)


def get_ai_mode() -> str:
    if USE_MOCK_AI:
        return "mock_forced"
    if not GEMINI_API_KEY:
        return "mock_no_key"
    return "live"


def get_channel_mode() -> str:
    if CHANNEL_MODE == "live" and FLIPKART_APP_ID and FLIPKART_APP_SECRET:
        return "live"
    return "fixture"
