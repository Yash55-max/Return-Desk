from __future__ import annotations
from pathlib import Path
import sys
import unittest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.rate_limit import SlidingWindowRateLimiter, enforce_rate_limit, rate_limiter


class RateLimitTests(unittest.TestCase):
    def setUp(self) -> None:
        rate_limiter.reset()

    def test_sliding_window_blocks_after_limit(self) -> None:
        lim = SlidingWindowRateLimiter()
        for expected_remaining in (2, 1, 0):
            allowed, remaining, retry = lim.check("login:ip1", limit=3, window_seconds=60)
            self.assertTrue(allowed)
            self.assertEqual(remaining, expected_remaining)
            self.assertEqual(retry, 0)

        allowed, remaining, retry = lim.check("login:ip1", limit=3, window_seconds=60)
        self.assertFalse(allowed)
        self.assertEqual(remaining, 0)
        self.assertGreaterEqual(retry, 1)

        # Different key is independent
        allowed_other, _, _ = lim.check("login:ip2", limit=3, window_seconds=60)
        self.assertTrue(allowed_other)

    def test_enforce_rate_limit_returns_429_with_headers(self) -> None:
        self.assertIsNone(enforce_rate_limit(bucket="auth_login", subject="1.2.3.4", limit=2, window_seconds=60, label="sign in"))
        self.assertIsNone(enforce_rate_limit(bucket="auth_login", subject="1.2.3.4", limit=2, window_seconds=60, label="sign in"))
        res = enforce_rate_limit(bucket="auth_login", subject="1.2.3.4", limit=2, window_seconds=60, label="sign in")
        self.assertIsNotNone(res)
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.headers.get("X-RateLimit-Limit"), "2")
        self.assertEqual(res.headers.get("X-RateLimit-Remaining"), "0")
        self.assertIn("Retry-After", res.headers)


if __name__ == "__main__":
    unittest.main()
