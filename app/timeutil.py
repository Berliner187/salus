from datetime import date, datetime, timedelta, timezone

from . import config


def parse_apple_dt(value, default=None):
    """'2024-01-01 10:00:00 +0300' -> aware datetime (UTC)."""
    if not value:
        return default
    s = value.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S %z", "%Y-%m-%d %H:%M:%S%z", "%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%d %H:%M:%S"):
        try:
            dt = datetime.strptime(s, fmt)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=config.TZ)
            return dt.astimezone(timezone.utc)
        except ValueError:
            continue
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=config.TZ)
        return dt.astimezone(timezone.utc)
    except ValueError:
        return default


def to_local_naive(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt
    return dt.astimezone(config.TZ).replace(tzinfo=None, microsecond=0)


def to_local(dt):
    """Aware datetime in service TZ."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=config.TZ)
    return dt.astimezone(config.TZ)


def iso_local(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=config.TZ)
    return dt.astimezone(config.TZ).isoformat(timespec="seconds")


def parse_local_iso(value):
    """Accepts YYYY-MM-DD or YYYY-MM-DDTHH:MM[:SS] (in service TZ). Returns naive local datetime."""
    if not value:
        return None
    s = str(value).strip()
    try:
        if len(s) == 10:
            d = date.fromisoformat(s)
            return datetime(d.year, d.month, d.day)
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is not None:
            dt = dt.astimezone(config.TZ).replace(tzinfo=None)
        return dt.replace(microsecond=0)
    except ValueError:
        return None


def parse_date(value):
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def date_range(from_date: date, to_date: date):
    d = from_date
    while d <= to_date:
        yield d
        d += timedelta(days=1)


def epoch_of(dt_naive):
    """Naive local datetime -> epoch seconds treating it as service TZ."""
    if dt_naive is None:
        return None
    aware = dt_naive.replace(tzinfo=config.TZ)
    return int(aware.timestamp())


def local_from_epoch(epoch):
    if epoch is None:
        return None
    return datetime.fromtimestamp(epoch, tz=config.TZ).replace(tzinfo=None)


def default_period(days=30):
    today = datetime.now(config.TZ).date()
    return today - timedelta(days=days - 1), today
