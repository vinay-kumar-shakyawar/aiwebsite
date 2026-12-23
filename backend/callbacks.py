"""When to call back a lead who asked for it. Pure rules: no database, no provider.

A lead who says "call me at 6" or "call me tomorrow evening" must get that call. The time is read from the call
(the provider's own callback output, or the transcript), turned into a real moment in the workspace's time zone, and
then fitted to the owner's choice:

- ``as_asked`` (default): the time the lead asked for, as long as it is between 08:00 and 21:00 local time;
  outside those hours, the next calling window.
- ``calling_window``: always inside the workspace's calling hours.

A callback asked for without any time is booked a few hours later instead of being dropped.
"""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

QUIET_START, QUIET_END = time(8, 0), time(21, 0)   # never call a lead outside these local hours, even when asked
DEFAULT_DELAY = timedelta(hours=3)                  # "call me later" with no time
MIN_DELAY = timedelta(minutes=5)                    # a time already past is placed shortly, not instantly


def zone_of(workflow):
    try:
        return ZoneInfo((workflow or {}).get("timezone") or "Asia/Kolkata")
    except Exception:
        return ZoneInfo("Asia/Kolkata")


def clock(workflow, now=None):
    """The local 'now' the transcript reader needs to turn 'tomorrow evening' into a date."""
    now = now or datetime.now(timezone.utc)
    local = now.astimezone(zone_of(workflow))
    return {"now_local": local.strftime("%A %Y-%m-%d %H:%M"), "timezone": str(zone_of(workflow))}


def parse_local(text, workflow):
    """'2026-12-22T18:00' (local, as the reader returns it) or a full ISO time -> UTC datetime, else None."""
    if not text or not isinstance(text, str):
        return None
    try:
        moment = datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=zone_of(workflow))
    return moment.astimezone(timezone.utc)


def callback_time(requested_at, now, workflow):
    """The moment to place a callback the lead asked for. Always returns a time."""
    from plivo_calls import next_calling_window_start
    at = requested_at or now + DEFAULT_DELAY
    at = max(at, now + MIN_DELAY)
    if (workflow or {}).get("callback_hours") == "calling_window":
        return next_calling_window_start(workflow, at)
    local = at.astimezone(zone_of(workflow)).time()
    if QUIET_START <= local <= QUIET_END:
        return at
    return next_calling_window_start(workflow, at)


def may_call_now(workflow, now=None):
    """True when a callback that is due may be placed now under the 'as asked' rule."""
    if (workflow or {}).get("callback_hours") == "calling_window":
        return False
    now = now or datetime.now(timezone.utc)
    local = now.astimezone(zone_of(workflow)).time()
    return QUIET_START <= local <= QUIET_END
