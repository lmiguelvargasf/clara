from starlette_admin.contrib.sqla import ModelView

from backend.apps.payments.models import StripeEventModel


class StripeEventAdminView(ModelView):
    label = "Stripe Events"
    name = "Stripe Event"
    identity = "stripe-event"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")
    exclude_fields_from_list = ("payload_json",)
    searchable_fields = ("stripe_event_id", "event_type", "stripe_account_id")
    sortable_fields = ("id", "event_type", "processed_at", "created_at")


view = StripeEventAdminView(StripeEventModel, icon="fa fa-receipt")
