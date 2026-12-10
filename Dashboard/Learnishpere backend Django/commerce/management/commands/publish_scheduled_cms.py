from django.core.management.base import BaseCommand

from commerce.cms_services import run_due_publications


class Command(BaseCommand):
    help = "Publish all due scheduled CMS articles, website pages, homepage updates, and announcements."

    def handle(self, *args, **options):
        result = run_due_publications()
        self.stdout.write(
            self.style.SUCCESS(
                f"Scheduled CMS publisher complete: processed={result['processed']}, "
                f"succeeded={result['succeeded']}, failed={result['failed']}"
            )
        )
