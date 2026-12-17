"""Client-side pacing for the free tier of the Gemini API, and the counters for the quota meters."""

from __future__ import annotations

import json
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

MINUTE = 60.0
# The daily quota of the Gemini API starts again at midnight Pacific time.
QUOTA_ZONE = ZoneInfo("America/Los_Angeles")


class DailyQuotaExceeded(Exception):
    """No requests are left today. Waiting does not help, so the run ends."""


class RateLimiter:
    """Waits until a request fits into the limits per minute, and counts the requests of the day.

    The daily count is stored on disk, because it must survive a restart of the backend.
    """

    def __init__(
        self,
        state_file: Path,
        rpm: int = 15,
        tpm: int = 250_000,
        rpd: int = 500,
        clock: Callable[[], float] = time.time,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.rpm, self.tpm, self.rpd = rpm, tpm, rpd
        self._state_file, self._clock, self._sleep = state_file, clock, sleep
        self._lock = threading.Lock()
        self._window: deque[list[float]] = deque()  # [time, input tokens] of the requests in the last minute
        self._day, self._today = self._load()

    def _load(self) -> tuple[str, int]:
        try:
            state = json.loads(self._state_file.read_text(encoding="utf-8"))
            return str(state["day"]), int(state["requests"])
        except (OSError, ValueError, KeyError, TypeError):
            return "", 0

    def _refresh(self, now: float) -> None:
        while self._window and self._window[0][0] <= now - MINUTE:
            self._window.popleft()
        day = datetime.fromtimestamp(now, QUOTA_ZONE).date().isoformat()
        if day != self._day:
            self._day, self._today = day, 0

    def _wait_time(self, now: float, tokens: float) -> float:
        """Seconds until a request with this many input tokens fits."""
        if len(self._window) >= self.rpm:
            return self._window[0][0] + MINUTE - now
        used = sum(entry[1] for entry in self._window)
        if used + tokens <= self.tpm or not self._window:
            return 0.0
        for sent, size in self._window:
            used -= size
            if used + tokens <= self.tpm:
                return sent + MINUTE - now
        return self._window[-1][0] + MINUTE - now

    def acquire(self, tokens: int, check: Callable[[], None] = lambda: None) -> list[float]:
        """Wait for a free slot and take it. `check` may raise to leave the wait, for example when a run is cancelled.

        Returns a ticket for `settle`.
        """
        while True:
            check()
            with self._lock:
                now = self._clock()
                self._refresh(now)
                if self._today >= self.rpd:
                    raise DailyQuotaExceeded(f"All {self.rpd} requests of today are used.")
                wait = self._wait_time(now, tokens)
                if wait <= 0:
                    ticket = [now, float(tokens)]
                    self._window.append(ticket)
                    self._today += 1
                    self._state_file.parent.mkdir(parents=True, exist_ok=True)
                    self._state_file.write_text(
                        json.dumps({"day": self._day, "requests": self._today}), encoding="utf-8"
                    )
                    return ticket
            self._sleep(min(wait, 1.0))

    def settle(self, ticket: list[float], tokens: int) -> None:
        """Replace the estimated input tokens of a request with the real number."""
        with self._lock:
            ticket[1] = float(tokens)

    def usage(self) -> dict[str, dict[str, int]]:
        with self._lock:
            self._refresh(self._clock())
            return {
                "requests_per_minute": {"used": len(self._window), "limit": self.rpm},
                "tokens_per_minute": {"used": int(sum(entry[1] for entry in self._window)), "limit": self.tpm},
                "requests_per_day": {"used": self._today, "limit": self.rpd},
            }
