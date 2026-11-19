from django.core.management.base import BaseCommand
from django.utils import timezone

from commerce.bundle_views import _sync_due_scheduled_bundles


class Command(BaseCommand):
    help = "Publish any scheduled course bundles whose scheduled_publish_at timestamp has passed."

    def handle(self, *args, **options):
        _sync_due_scheduled_bundles(now=timezone.now())
        self.stdout.write(self.style.SUCCESS("Checked and published due scheduled bundles."))
