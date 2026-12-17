import pytest

from backend.rate_limit import DailyQuotaExceeded, RateLimiter

START = 1_766_000_000.0


class Clock:
    def __init__(self):
        self.now = START

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += max(seconds, 0.001)


@pytest.fixture
def clock():
    return Clock()


def make(tmp_path, clock, **limits):
    return RateLimiter(tmp_path / "quota.json", clock=clock, sleep=clock.sleep, **limits)


def test_waits_for_a_free_request_slot(tmp_path, clock):
    limiter = make(tmp_path, clock, rpm=2)
    limiter.acquire(1)
    limiter.acquire(1)
    assert clock.now == START
    limiter.acquire(1)
    assert clock.now >= START + 60


def test_waits_for_free_tokens_and_uses_the_real_number(tmp_path, clock):
    limiter = make(tmp_path, clock, tpm=100)
    ticket = limiter.acquire(90)
    limiter.settle(ticket, 10)
    limiter.acquire(90)
    assert clock.now == START
    limiter.acquire(50)
    assert clock.now >= START + 60


def test_a_request_above_the_token_limit_is_sent_alone(tmp_path, clock):
    limiter = make(tmp_path, clock, tpm=100)
    limiter.acquire(500)
    assert clock.now == START


def test_daily_limit_survives_a_restart_and_resets_the_next_day(tmp_path, clock):
    make(tmp_path, clock, rpd=1).acquire(1)
    limiter = make(tmp_path, clock, rpd=1)
    with pytest.raises(DailyQuotaExceeded):
        limiter.acquire(1)
    clock.now += 24 * 3600
    limiter.acquire(1)
    assert limiter.usage()["requests_per_day"] == {"used": 1, "limit": 1}


def test_check_can_end_the_wait(tmp_path, clock):
    limiter = make(tmp_path, clock, rpm=1)
    limiter.acquire(1)

    def check():
        if clock.now > START + 5:
            raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        limiter.acquire(1, check)
