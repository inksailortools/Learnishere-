import csv
import io

from django.http import HttpResponse, StreamingHttpResponse
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .filters import ReportFilters
from .services import (
    get_attendance_report,
    get_notifications_report,
    get_overview_report,
    get_revenue_report,
    get_student_progress_report,
)


class _Echo:
    def write(self, value):
        return value


def _report_rows_for_export(report_type: str, filters: ReportFilters) -> tuple[str, list[str], list[list], dict]:
    if report_type == "revenue":
        data = get_revenue_report(filters, page=1, page_size=5000)
        headers = ["Course Name", "Category", "Total Orders", "Successful Orders", "Gross Revenue", "Refunds", "Net Revenue", "AOV"]
        rows = [
            [
                r["course_name"],
                r["category"],
                r["total_orders"],
                r["successful_orders"],
                r["gross_revenue"],
                r["refunds"],
                r["net_revenue"],
                r["average_order_value"],
            ]
            for r in data["course_revenue"]
        ]
        return "Revenue & Orders Report", headers, rows, data["summary"]

    if report_type == "student_progress":
        data = get_student_progress_report(filters, page=1, page_size=5000)
        headers = ["Student Name", "Email", "Course", "Enrolment Date", "Last Activity", "Lessons Completed", "Total Lessons", "Progress %", "Status", "Certificate"]
        rows = [
            [
                r["student_name"],
                r["email"],
                r["course_name"],
                r["enrolment_date"],
                r["last_activity"] or "N/A",
                r["lessons_completed"],
                r["total_lessons"],
                r["progress_pct"],
                r["course_status"],
                r["certificate_status"],
            ]
            for r in data["student_progress"]
        ]
        return "Student Progress & Completion Report", headers, rows, data["summary"]

    if report_type == "attendance":
        data = get_attendance_report(filters, page=1, page_size=5000)
        headers = ["Class Title", "Course", "Instructor", "Scheduled Date", "Status", "Eligible Students", "Present", "Absent", "Attendance Rate %"]
        rows = [
            [
                r["title"],
                r["course"],
                r["instructor"],
                r["scheduled_date"],
                r["status"],
                r["eligible_students"],
                r["present_students"],
                r["absent_students"],
                r["attendance_rate"],
            ]
            for r in data["session_performance"]
        ]
        return "Live Class & Attendance Report", headers, rows, data["summary"]

    if report_type == "notifications":
        data = get_notifications_report(filters, page=1, page_size=5000)
        headers = ["Title", "Category", "Created By", "Audience", "Recipients", "Delivered", "Failed", "Read", "Clicks", "Delivery Rate %", "Status"]
        rows = [
            [
                r["title"],
                r["category"],
                r["created_by"],
                r["audience"],
                r["total_recipients"],
                r["delivered"],
                r["failed"],
                r["read"],
                r["clicks"],
                r["delivery_rate"],
                r["status"],
            ]
            for r in data["campaigns"]
        ]
        return "Notification Delivery & Engagement Report", headers, rows, data["summary"]

    data = get_overview_report(filters)
    headers = ["Course", "Category", "Enrolments", "Revenue", "Certificates", "Completion Rate %"]
    rows = [
        [
            r["title"],
            r["category"],
            r["enrolments"],
            r["revenue"],
            r["certificates"],
            r["completion_rate"],
        ]
        for r in data["top_courses"]
    ]
    summary = {
        **data["kpis"]["financial"],
        "total_enrolments": data["kpis"]["academic"]["total_enrolments"],
        "active_students": data["kpis"]["academic"]["active_students"],
        "completed_sessions": data["kpis"]["live_classes"]["completed_sessions"],
        "average_attendance_rate": data["kpis"]["live_classes"]["average_attendance_rate"],
        "notifications_sent": data["kpis"]["communication"]["notifications_sent"],
    }
    summary.pop("comparison", None)
    return "Executive Overview Report", headers, rows, summary


def stream_csv_report(report_type: str, filters: ReportFilters) -> StreamingHttpResponse:
    title, headers, rows, _ = _report_rows_for_export(report_type, filters)
    now_iso = timezone.now().isoformat()

    def row_generator():
        writer = csv.writer(_Echo())
        yield "\ufeff"
        yield writer.writerow(["Report", title])
        yield writer.writerow(["Generated At", now_iso])
        yield writer.writerow(["Period", filters.period, filters.start_date or "", filters.end_date or ""])
        yield writer.writerow([])
        yield writer.writerow(headers)
        for r in rows:
            yield writer.writerow(r)

    resp = StreamingHttpResponse(row_generator(), content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="learnisphere-{report_type}-report.csv"'
    return resp


def generate_pdf_report(report_type: str, filters: ReportFilters) -> HttpResponse:
    title, headers, rows, summary = _report_rows_for_export(report_type, filters)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=28,
        rightMargin=28,
        topMargin=28,
        bottomMargin=32,
        title=f"LearnIsphere - {title}",
    )
    styles = getSampleStyleSheet()
    brand_style = ParagraphStyle(
        "Brand",
        parent=styles["Heading1"],
        fontSize=16,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "Sub",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#475569"),
        spaceAfter=10,
    )
    cell_style = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=8, leading=10)

    story = [
        Paragraph(f"LearnIsphere Institute · {title}", brand_style),
        Paragraph(
            f"Reporting Period: {filters.period} ({filters.start_date or 'All'} to {filters.end_date or 'Present'}) · Generated: {timezone.now().strftime('%Y-%m-%d %H:%M %Z')}",
            sub_style,
        ),
    ]

    # Summary KPI table
    kpi_items = [(str(k).replace("_", " ").title(), str(v)) for k, v in summary.items() if not isinstance(v, (dict, list))]
    if kpi_items:
        kpi_rows = [["Metric", "Value"]] + kpi_items[:12]
        kpi_tbl = Table(kpi_rows, colWidths=[220, 140])
        kpi_tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#061315")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#2bffff")),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                    ("PADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        story.append(kpi_tbl)
        story.append(Spacer(1, 14))

    # Detailed data table
    table_data = [[Paragraph(f"<b>{h}</b>", cell_style) for h in headers]]
    if rows:
        for r in rows[:250]:
            table_data.append([Paragraph(str(val), cell_style) for val in r])
    else:
        table_data.append([Paragraph("No records matched the selected filters.", cell_style)] + [""] * (len(headers) - 1))

    detail_tbl = Table(table_data, repeatRows=1)
    detail_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5e1")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(detail_tbl)

    def _footer(canvas, doc_obj):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.HexColor("#64748b"))
        canvas.drawString(28, 16, "LearnIsphere Confidential Management Report")
        canvas.drawRightString(landscape(A4)[0] - 28, 16, f"Page {doc_obj.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=_footer, onLaterPages=_footer)
    resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
    resp["Content-Disposition"] = f'attachment; filename="learnisphere-{report_type}-report.pdf"'
    return resp
