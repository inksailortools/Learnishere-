import logging
import re
import time
import uuid
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings

logger = logging.getLogger(__name__)

ALLOWED_DOCUMENT_TYPES = {
    "application/pdf": ".pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
    "application/zip": ".zip",
}
ALLOWED_DOCUMENT_EXTENSIONS = {".pdf", ".docx", ".pptx", ".zip"}


class S3StorageError(Exception):
    def __init__(self, message: str, status_code: int = 502):
        super().__init__(message)
        self.status_code = status_code


def configured() -> bool:
    return bool(
        getattr(settings, "AWS_S3_BUCKET_NAME", "")
        and getattr(settings, "AWS_ACCESS_KEY_ID", "")
        and getattr(settings, "AWS_SECRET_ACCESS_KEY", "")
    )


def _client():
    if not configured():
        raise S3StorageError("Private AWS S3 document storage is not configured.", status_code=503)
    return boto3.client(
        "s3",
        region_name=getattr(settings, "AWS_S3_REGION", "ap-south-1") or "ap-south-1",
        aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        endpoint_url=getattr(settings, "AWS_S3_ENDPOINT_URL", None) or None,
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def sanitize_filename(filename: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", filename.strip()).strip("-.")
    return cleaned[:120] or "resource.pdf"


def validate_document_metadata(filename: str, content_type: str, file_size: int | None) -> str:
    if not isinstance(filename, str) or not filename.strip():
        raise ValueError("Provide a valid document filename.")
    lower_name = filename.strip().lower()
    if not any(lower_name.endswith(ext) for ext in ALLOWED_DOCUMENT_EXTENSIONS):
        raise ValueError("Unsupported document format. Upload a PDF, DOCX, PPTX, or ZIP learning resource.")

    normalized_type = (content_type or "application/pdf").split(";")[0].strip().lower()
    if normalized_type not in ALLOWED_DOCUMENT_TYPES:
        if lower_name.endswith(".pdf"):
            normalized_type = "application/pdf"
        else:
            raise ValueError("Invalid document content type.")

    if not isinstance(file_size, int) or isinstance(file_size, bool) or file_size <= 0:
        raise ValueError("Provide a valid positive document file size.")

    max_bytes = getattr(settings, "AWS_S3_MAX_DOCUMENT_SIZE_BYTES", 50 * 1024 * 1024)
    if file_size > max_bytes:
        max_mb = max_bytes // (1024 * 1024)
        raise ValueError(f"Document exceeds the maximum allowed size of {max_mb} MB.")

    return normalized_type


def build_s3_key(*, course_id: int | None, lesson_id: int | None, filename: str) -> str:
    course_segment = f"course-{course_id}" if course_id else "unassigned"
    lesson_segment = f"lesson-{lesson_id}" if lesson_id else "general"
    safe_name = sanitize_filename(filename)
    return f"private/courses/{course_segment}/{lesson_segment}/{uuid.uuid4().hex}-{safe_name}"


def create_presigned_upload_url(*, s3_key: str, content_type: str, ttl_seconds: int | None = None) -> dict[str, Any]:
    ttl = ttl_seconds if ttl_seconds is not None else getattr(settings, "AWS_S3_PRESIGNED_UPLOAD_TTL", 900)
    ttl = max(60, min(int(ttl), 3600))
    client = _client()
    try:
        upload_url = client.generate_presigned_url(
            ClientMethod="put_object",
            Params={
                "Bucket": settings.AWS_S3_BUCKET_NAME,
                "Key": s3_key,
                "ContentType": content_type,
            },
            ExpiresIn=ttl,
            HttpMethod="PUT",
        )
    except (BotoCoreError, ClientError) as exc:
        logger.exception("Could not generate S3 presigned upload URL for %s.", s3_key)
        raise S3StorageError("Could not generate a secure S3 upload URL.") from exc

    return {
        "upload_url": upload_url,
        "s3_key": s3_key,
        "bucket": settings.AWS_S3_BUCKET_NAME,
        "content_type": content_type,
        "expires_at": int(time.time()) + ttl,
    }


def verify_uploaded_object(s3_key: str) -> dict[str, Any]:
    client = _client()
    try:
        head = client.head_object(Bucket=settings.AWS_S3_BUCKET_NAME, Key=s3_key)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in ("404", "NoSuchKey", "NotFound"):
            raise S3StorageError("The uploaded file was not found in S3.", status_code=400) from exc
        logger.exception("S3 head_object failed for %s.", s3_key)
        raise S3StorageError("Could not verify the uploaded S3 object.") from exc
    except BotoCoreError as exc:
        logger.exception("S3 head_object failed for %s.", s3_key)
        raise S3StorageError("Could not verify the uploaded S3 object.") from exc

    return {
        "content_length": int(head.get("ContentLength") or 0),
        "content_type": str(head.get("ContentType") or "application/pdf"),
        "etag": str(head.get("ETag") or "").strip('"'),
    }


def create_presigned_download_url(
    *,
    s3_key: str,
    filename: str,
    content_type: str = "application/pdf",
    inline: bool = True,
    ttl_seconds: int | None = None,
) -> dict[str, Any]:
    ttl = ttl_seconds if ttl_seconds is not None else getattr(settings, "AWS_S3_PRESIGNED_DOWNLOAD_TTL", 900)
    ttl = max(60, min(int(ttl), 3600))
    safe_name = sanitize_filename(filename)
    disposition = "inline" if inline else "attachment"
    client = _client()
    try:
        url = client.generate_presigned_url(
            ClientMethod="get_object",
            Params={
                "Bucket": settings.AWS_S3_BUCKET_NAME,
                "Key": s3_key,
                "ResponseContentDisposition": f'{disposition}; filename="{safe_name}"',
                "ResponseContentType": content_type or "application/pdf",
            },
            ExpiresIn=ttl,
            HttpMethod="GET",
        )
    except (BotoCoreError, ClientError) as exc:
        logger.exception("Could not generate S3 presigned download URL for %s.", s3_key)
        raise S3StorageError("Could not generate a secure document access URL.") from exc

    return {
        "url": url,
        "expires_at": int(time.time()) + ttl,
        "disposition": disposition,
        "filename": safe_name,
        "content_type": content_type,
    }


def upload_private_bytes(
    *,
    s3_key: str,
    data: bytes,
    content_type: str = "application/pdf",
) -> None:
    client = _client()
    try:
        client.put_object(
            Bucket=settings.AWS_S3_BUCKET_NAME,
            Key=s3_key,
            Body=data,
            ContentType=content_type,
        )
    except (BotoCoreError, ClientError) as exc:
        logger.exception("Could not upload private S3 object %s.", s3_key)
        raise S3StorageError("Could not store the generated certificate in private storage.") from exc


def delete_object(s3_key: str) -> None:
    if not s3_key:
        return
    client = _client()
    try:
        client.delete_object(Bucket=settings.AWS_S3_BUCKET_NAME, Key=s3_key)
    except (BotoCoreError, ClientError) as exc:
        logger.exception("Could not delete S3 object %s.", s3_key)
        raise S3StorageError("Could not delete the S3 document object.") from exc

