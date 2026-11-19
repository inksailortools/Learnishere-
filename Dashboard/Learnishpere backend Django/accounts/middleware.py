from django.contrib.auth import logout


class SessionVersionMiddleware:
    """Invalidate sessions whose stored session_version no longer matches user.session_version."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated:
            session_ver = request.session.get("user_session_version")
            user_ver = getattr(user, "session_version", 1)
            if session_ver is None:
                request.session["user_session_version"] = user_ver
            elif session_ver != user_ver:
                logout(request)
        return self.get_response(request)
