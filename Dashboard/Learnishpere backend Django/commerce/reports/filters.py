from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Optional

from django.utils import timezone
from django.utils.dateparse import parse_date


@dataclass
class ReportFilters:
    period: str
    start_date: Optional[date]
    end_date: Optional[date]
    start_dt: Optional[datetime]
    end_dt: Optional[datetime]
    prev_start_dt: Optional[datetime]
    prev_end_dt: Optional[datetime]
    course_id: Optional[int]
    category: str
    instructor_id: Optional[int]
    student_id: Optional[int]
    status: str

    def to_dict(self) -> dict:
        return {
            "period": self.period,
            "start_date": self.start_date.isoformat() if self.start_date else None,
            "end_date": self.end_date.isoformat() if self.end_date else None,
            "course_id": self.course_id,
            "category": self.category or None,
            "instructor_id": self.instructor_id,
            "student_id": self.student_id,
            "status": self.status or None,
        }


def _aware_range(start_d: date, end_d: date) -> tuple[datetime, datetime]:
    tz = timezone.get_current_timezone()
    start_dt = timezone.make_aware(datetime.combine(start_d, time.min), tz)
    end_dt = timezone.make_aware(datetime.combine(end_d, time.max), tz)
    return start_dt, end_dt


def parse_report_filters(request) -> tuple[Optional[ReportFilters], Optional[str]]:
    period = (request.GET.get("period") or "30d").strip().lower()
    today = timezone.localdate()

    start_d: Optional[date] = None
    end_d: Optional[date] = today

    if period == "today":
        start_d = today
    elif period == "yesterday":
        start_d = today - timedelta(days=1)
        end_d = start_d
    elif period == "7d":
        start_d = today - timedelta(days=6)
    elif period == "30d":
        start_d = today - timedelta(days=29)
    elif period == "90d":
        start_d = today - timedelta(days=89)
    elif period == "this_month":
        start_d = today.replace(day=1)
    elif period == "last_month":
        first_this = today.replace(day=1)
        end_d = first_this - timedelta(days=1)
        start_d = end_d.replace(day=1)
    elif period == "this_quarter":
        q_month = ((today.month - 1) // 3) * 3 + 1
        start_d = today.replace(month=q_month, day=1)
    elif period == "last_quarter":
        q_month = ((today.month - 1) // 3) * 3 + 1
        first_this_q = today.replace(month=q_month, day=1)
        end_d = first_this_q - timedelta(days=1)
        prev_q_month = ((end_d.month - 1) // 3) * 3 + 1
        start_d = end_d.replace(month=prev_q_month, day=1)
    elif period == "this_year":
        start_d = today.replace(month=1, day=1)
    elif period == "last_year":
        start_d = date(today.year - 1, 1, 1)
        end_d = date(today.year - 1, 12, 31)
    elif period == "all_time":
        start_d = None
        end_d = None
    elif period == "custom":
        raw_s = (request.GET.get("start_date") or "").strip()
        raw_e = (request.GET.get("end_date") or "").strip()
        start_d = parse_date(raw_s)
        end_d = parse_date(raw_e)
        if not start_d or not end_d:
            return None, "Both start_date and end_date (YYYY-MM-DD) are required for custom range."
        if start_d > end_d:
            return None, "start_date cannot be after end_date."
    else:
        period = "30d"
        start_d = today - timedelta(days=29)

    start_dt = end_dt = prev_start_dt = prev_end_dt = None
    if start_d and end_d:
        start_dt, end_dt = _aware_range(start_d, end_d)
        span_days = (end_d - start_d).days + 1
        prev_end_d = start_d - timedelta(days=1)
        prev_start_d = prev_end_d - timedelta(days=span_days - 1)
        prev_start_dt, prev_end_dt = _aware_range(prev_start_d, prev_end_d)

    def _int_param(name: str) -> Optional[int]:
        raw = (request.GET.get(name) or "").strip()
        if not raw:
            return None
        try:
            return int(raw)
        except ValueError:
            return None

    return ReportFilters(
        period=period,
        start_date=start_d,
        end_date=end_d,
        start_dt=start_dt,
        end_dt=end_dt,
        prev_start_dt=prev_start_dt,
        prev_end_dt=prev_end_dt,
        course_id=_int_param("course_id"),
        category=(request.GET.get("category") or "").strip(),
        instructor_id=_int_param("instructor_id"),
        student_id=_int_param("student_id"),
        status=(request.GET.get("status") or "").strip().lower(),
    ), None
