from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import Request
from starlette.responses import Response
from starlette.status import HTTP_200_OK, HTTP_503_SERVICE_UNAVAILABLE
from starlette.templating import Jinja2Templates
from starlette_admin.views import CustomView

from backend.admin.dashboard import AdminDashboardService

_ADMIN_SESSION_UNAVAILABLE = "Admin session is unavailable."


class AdminDashboardView(CustomView):
    _ASSET_VERSION = "7"

    def __init__(self) -> None:
        super().__init__(
            label="Dashboard",
            icon="fa fa-house",
            path="/",
            template_path="dashboard.html",
            methods=["GET"],
            add_to_menu=True,
        )

    async def render(self, request: Request, templates: Jinja2Templates) -> Response:
        context: dict[str, Any] = {
            "title": self.title(request),
        }
        status_code = HTTP_200_OK
        session = request.state.session
        if not isinstance(session, AsyncSession):
            context["error_message"] = _ADMIN_SESSION_UNAVAILABLE
            status_code = HTTP_503_SERVICE_UNAVAILABLE
        else:
            route_name = request.app.state.ROUTE_NAME
            dashboard = await AdminDashboardService(session).build_snapshot()
            context["dashboard"] = dashboard
            context["dashboard_css_url"] = str(
                request.url_for(
                    f"{route_name}:statics", path="css/dashboard.css"
                ).include_query_params(v=self._ASSET_VERSION)
            )
            context["dashboard_js_url"] = str(
                request.url_for(
                    f"{route_name}:statics", path="js/dashboard.js"
                ).include_query_params(v=self._ASSET_VERSION)
            )

        return templates.TemplateResponse(
            request=request,
            name=self.template_path,
            context=context,
            status_code=status_code,
        )


class AdminDashboardPartialView(CustomView):
    """HTMX polling endpoint — returns the inner dashboard fragment only."""

    def __init__(self) -> None:
        super().__init__(
            label="Dashboard Partial",
            icon="fa fa-house",
            path="/dashboard/partial",
            template_path="dashboard_partial.html",
            methods=["GET"],
            add_to_menu=False,
            name="dashboard-partial",
        )

    async def render(self, request: Request, templates: Jinja2Templates) -> Response:
        context: dict[str, Any] = {}
        status_code = HTTP_200_OK
        session = request.state.session
        if not isinstance(session, AsyncSession):
            context["error_message"] = _ADMIN_SESSION_UNAVAILABLE
            status_code = HTTP_503_SERVICE_UNAVAILABLE
        else:
            dashboard = await AdminDashboardService(session).build_snapshot()
            context["dashboard"] = dashboard

        return templates.TemplateResponse(
            request=request,
            name=self.template_path,
            context=context,
            status_code=status_code,
        )


view = AdminDashboardView()
partial_view = AdminDashboardPartialView()
