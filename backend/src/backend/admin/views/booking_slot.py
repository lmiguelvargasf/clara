from starlette_admin.contrib.sqla import ModelView

from backend.apps.bookings.models import BookingSlotModel


class BookingSlotAdminView(ModelView):
    label = "Booking Slots"
    name = "Booking Slot"
    identity = "booking-slot"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")
    sortable_fields = ("id", "service_date", "hour", "created_at", "updated_at")


view = BookingSlotAdminView(BookingSlotModel, icon="fa fa-clock")
