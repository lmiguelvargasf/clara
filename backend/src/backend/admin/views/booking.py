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


view = BookingAdminView(BookingModel, icon="fa fa-calendar-check")
