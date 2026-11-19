import os
import sys
import threading
import time
import logging

from django.apps import AppConfig

logger = logging.getLogger(__name__)
_scheduler_started = False
_scheduler_lock = threading.Lock()


def _should_start_scheduler() -> bool:
    argv = " ".join(sys.argv).lower()
    if any(cmd in argv for cmd in ("test", "makemigrations", "migrate", "collectstatic", "shell")):
        return False
    if "runserver" in argv:
        return os.environ.get("RUN_MAIN") == "true" or "--noreload" in argv
    return True


def _scheduler_loop() -> None:
    from django.db import close_old_connections
    from .live_lifecycle import reconcile_expired_live_sessions
    from .notifications_engine import process_due_campaigns

    while True:
        try:
            close_old_connections()
            reconcile_expired_live_sessions()
            process_due_campaigns()
        except Exception:
            logger.exception("Background live session & notification scheduler iteration failed.")
        finally:
            try:
                close_old_connections()
            except Exception:
                pass
        time.sleep(10)


class CommerceConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "commerce"
    verbose_name = "Course commerce"

    def ready(self):
        global _scheduler_started
        if not _should_start_scheduler():
            return
        with _scheduler_lock:
            if _scheduler_started:
                return
            _scheduler_started = True
            t = threading.Thread(target=_scheduler_loop, name="live-session-scheduler", daemon=True)
            t.start()
