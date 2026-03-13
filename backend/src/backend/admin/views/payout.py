from starlette_admin.contrib.sqla import ModelView

from backend.apps.payments.models import PayoutModel


class PayoutAdminView(ModelView):
    label = "Payouts"
    name = "Payout"
    identity = "payout"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")
    searchable_fields = ("stripe_transfer_id", "failure_reason")
    sortable_fields = ("id", "status", "amount_cents", "paid_at", "created_at")


view = PayoutAdminView(PayoutModel, icon="fa fa-money-bill-wave")
