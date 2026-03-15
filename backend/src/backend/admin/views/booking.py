from urllib.parse import urlencode

from sqlalchemy.sql import Select
from starlette.requests import Request
from starlette_admin._types import RequestAction
from starlette_admin.contrib.sqla import ModelView

from backend.apps.bookings.models import BookingModel


class BookingAdminView(ModelView):
    label = "Bookings"
    name = "Booking"
    identity = "booking"

    exclude_fields_from_create = (
        "slots",
        "payment",
        "payout",
        "created_at",
        "updated_at",
    )
    exclude_fields_from_edit = (
        "slots",
        "payment",
        "payout",
        "created_at",
        "updated_at",
    )
    searchable_fields = ("address_line1", "city", "state", "postal_code", "notes")
    sortable_fields = (
        "id",
        "status",
        "service_date",
        "start_hour",
        "end_hour",
        "gross_amount_cents",
        "created_at",
        "updated_at",
    )

    @staticmethod
    def _extract_profile_filters(request: Request) -> dict[str, int]:
        filters: dict[str, int] = {}
        for param in ("cleaner_profile_id", "customer_profile_id"):
            raw_value = request.query_params.get(param)
            if raw_value is None:
                continue
            try:
                value = int(raw_value)
            except ValueError:
                continue
            if value > 0:
                filters[param] = value
        return filters

    @classmethod
    def _apply_profile_filters(cls, request: Request, statement: Select) -> Select:
        filters = cls._extract_profile_filters(request)
        if "cleaner_profile_id" in filters:
            statement = statement.where(
                BookingModel.cleaner_profile_id == filters["cleaner_profile_id"]
            )
        if "customer_profile_id" in filters:
            statement = statement.where(
                BookingModel.customer_profile_id == filters["customer_profile_id"]
            )
        return statement

    def get_list_query(self, request: Request) -> Select:
        return self._apply_profile_filters(request, super().get_list_query(request))

    def get_count_query(self, request: Request) -> Select:
        return self._apply_profile_filters(request, super().get_count_query(request))

    async def _configs(self, request: Request) -> dict[str, object]:
        config = await super()._configs(request)
        filters = self._extract_profile_filters(request)
        if not filters:
            return config

        query = urlencode(filters)
        api_url = str(config["apiUrl"])
        separator = "&" if "?" in api_url else "?"
        config["apiUrl"] = f"{api_url}{separator}{query}"
        return config

    def _additional_js_links(
        self, request: Request, action: RequestAction
    ) -> list[str]:
        links = list(super()._additional_js_links(request, action))
        if action is not RequestAction.LIST:
            return links

        script_url = request.url_for(
            f"{request.app.state.ROUTE_NAME}:statics",
            path="js/booking-list-filters.js",
        ).include_query_params(v=1)
        links.append(str(script_url))
        return links


view = BookingAdminView(BookingModel, icon="fa fa-calendar-check")
