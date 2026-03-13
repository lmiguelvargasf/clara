from starlette_admin.contrib.sqla import ModelView

from backend.apps.payments.models import PaymentModel


class PaymentAdminView(ModelView):
    label = "Payments"
    name = "Payment"
    identity = "payment"

    exclude_fields_from_create = ("created_at", "updated_at")
    exclude_fields_from_edit = ("created_at", "updated_at")
    searchable_fields = (
        "stripe_checkout_session_id",
        "stripe_payment_intent_id",
        "stripe_charge_id",
    )
    sortable_fields = ("id", "status", "amount_cents", "paid_at", "refunded_at")


view = PaymentAdminView(PaymentModel, icon="fa fa-credit-card")
