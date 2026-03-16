import asyncio
import datetime
import html
import logging
from dataclasses import dataclass
from decimal import Decimal

import resend

from backend.apps.bookings.models import BookingModel
from backend.config.base import settings

logger = logging.getLogger(__name__)


class BookingNotificationConfigurationError(RuntimeError):
    @classmethod
    def resend_not_configured(cls) -> BookingNotificationConfigurationError:
        return cls("Resend is not configured.")


@dataclass(frozen=True, slots=True)
class _EmailMessage:
    recipient_email: str
    subject: str
    html_body: str
    text_body: str
    idempotency_key: str


def _format_service_date(value: datetime.date) -> str:
    return f"{value:%A, %B} {value.day}, {value:%Y}"


def _format_hour(hour: int) -> str:
    display_hour = hour % 12 or 12
    meridiem = "AM" if hour < 12 else "PM"
    return f"{display_hour}:00 {meridiem}"


def _format_schedule(booking: BookingModel) -> str:
    return (
        f"{_format_service_date(booking.service_date)} from "
        f"{_format_hour(booking.start_hour)} to {_format_hour(booking.end_hour)}"
    )


def _format_address(booking: BookingModel) -> str:
    if booking.formatted is not None and booking.formatted.strip():
        return " ".join(booking.formatted.split())

    parts = [booking.address_line1.strip()]
    if booking.address_line2 is not None and booking.address_line2.strip():
        parts.append(booking.address_line2.strip())
    parts.append(
        f"{booking.city.strip()}, {booking.state.strip()} {booking.postal_code.strip()}"
    )
    if booking.country_code.strip().upper() != "US":
        parts.append(booking.country_code.strip().upper())
    return ", ".join(parts)


def _format_money(*, amount_cents: int, currency: str) -> str:
    amount = Decimal(amount_cents) / Decimal(100)
    if currency == "USD":
        return f"${amount:,.2f}"
    return f"{currency} {amount:,.2f}"


def _normalize_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = " ".join(value.split())
    return cleaned or None


def _render_html_email(
    *,
    title: str,
    intro: str,
    details: list[tuple[str, str]],
    cta_label: str,
    cta_url: str,
) -> str:
    details_html = "".join(
        "<li><strong>"
        f"{html.escape(label, quote=True)}:</strong> "
        f"{html.escape(value, quote=True)}</li>"
        for label, value in details
    )
    escaped_url = html.escape(cta_url, quote=True)
    return (
        '<html><body style="font-family: Arial, sans-serif; color: #111827;">'
        f"<h1>{html.escape(title, quote=True)}</h1>"
        f"<p>{html.escape(intro, quote=True)}</p>"
        f"<ul>{details_html}</ul>"
        f'<p><a href="{escaped_url}">{html.escape(cta_label, quote=True)}</a></p>'
        "<p>If the link button does not open, copy and paste this URL into your "
        f"browser: {escaped_url}</p>"
        "</body></html>"
    )


def _render_text_email(
    *,
    title: str,
    intro: str,
    details: list[tuple[str, str]],
    cta_label: str,
    cta_url: str,
) -> str:
    detail_lines = "\n".join(f"- {label}: {value}" for label, value in details)
    return f"{title}\n\n{intro}\n\n{detail_lines}\n\n{cta_label}: {cta_url}\n"


class BookingNotificationService:
    def __init__(
        self,
        *,
        api_key: str | None = None,
        from_email: str | None = None,
    ) -> None:
        self.api_key = settings.resend_api_key if api_key is None else api_key
        self.from_email = (
            settings.resend_from_email if from_email is None else from_email
        )

    def is_configured(self) -> bool:
        return bool(self.api_key and self.from_email)

    async def send_booking_confirmed_emails(self, *, booking: BookingModel) -> None:
        if not self.is_configured():
            logger.warning(
                "Skipping booking confirmation emails for booking %s because "
                "Resend is not configured.",
                booking.id,
            )
            return

        for message in self._build_messages(booking=booking):
            await asyncio.to_thread(self._send_email_message, message)

    def _build_messages(
        self, *, booking: BookingModel
    ) -> tuple[_EmailMessage, _EmailMessage]:
        customer_user = booking.customer_profile.user
        cleaner_user = booking.cleaner_profile.user
        cleaner_name = f"{cleaner_user.first_name} {cleaner_user.last_name}".strip()
        customer_name = f"{customer_user.first_name} {customer_user.last_name}".strip()
        schedule = _format_schedule(booking)
        address = _format_address(booking)
        customer_detail_url = (
            f"{settings.frontend_base_url.rstrip('/')}/bookings/{booking.id}"
        )
        cleaner_detail_url = (
            f"{settings.frontend_base_url.rstrip('/')}"
            f"/cleaner/bookings/assigned/{booking.id}"
        )

        customer_details = [
            ("Cleaner", cleaner_name),
            ("When", schedule),
            ("Where", address),
            (
                "Amount paid",
                _format_money(
                    amount_cents=booking.gross_amount_cents,
                    currency=booking.currency,
                ),
            ),
        ]
        cleaner_details = [
            ("Customer", customer_name),
            ("When", schedule),
            ("Where", address),
            (
                "Booking total",
                _format_money(
                    amount_cents=booking.gross_amount_cents,
                    currency=booking.currency,
                ),
            ),
            (
                "Your payout",
                _format_money(
                    amount_cents=booking.cleaner_payout_cents,
                    currency=booking.currency,
                ),
            ),
        ]

        for label, value in (
            ("Arrival notes", _normalize_text(booking.address_instructions)),
            ("Notes", _normalize_text(booking.notes)),
            ("Mission brief", _normalize_text(booking.mission_brief)),
        ):
            if value is None:
                continue
            customer_details.append((label, value))
            cleaner_details.append((label, value))

        customer_subject = "Your Clara cleaning is confirmed"
        customer_intro = (
            "Your booking is confirmed and Clara has received your payment. "
            "You can review the full details any time from your booking page."
        )
        cleaner_subject = "You have a new Clara booking"
        cleaner_intro = (
            "A customer has booked you for a new cleaning. Review the visit "
            "details before you head out."
        )

        return (
            _EmailMessage(
                recipient_email=customer_user.email,
                subject=customer_subject,
                html_body=_render_html_email(
                    title=customer_subject,
                    intro=customer_intro,
                    details=customer_details,
                    cta_label="View booking details",
                    cta_url=customer_detail_url,
                ),
                text_body=_render_text_email(
                    title=customer_subject,
                    intro=customer_intro,
                    details=customer_details,
                    cta_label="View booking details",
                    cta_url=customer_detail_url,
                ),
                idempotency_key=f"booking-confirmed/{booking.id}/customer",
            ),
            _EmailMessage(
                recipient_email=cleaner_user.email,
                subject=cleaner_subject,
                html_body=_render_html_email(
                    title=cleaner_subject,
                    intro=cleaner_intro,
                    details=cleaner_details,
                    cta_label="View assigned booking",
                    cta_url=cleaner_detail_url,
                ),
                text_body=_render_text_email(
                    title=cleaner_subject,
                    intro=cleaner_intro,
                    details=cleaner_details,
                    cta_label="View assigned booking",
                    cta_url=cleaner_detail_url,
                ),
                idempotency_key=f"booking-confirmed/{booking.id}/cleaner",
            ),
        )

    def _send_email_message(self, message: _EmailMessage) -> None:
        if self.api_key is None or self.from_email is None:
            raise BookingNotificationConfigurationError.resend_not_configured()

        resend.api_key = self.api_key
        params = resend.Emails.SendParams(
            to=[message.recipient_email],
            subject=message.subject,
            html=message.html_body,
            text=message.text_body,
        )
        params["from"] = self.from_email
        options = resend.Emails.SendOptions(idempotency_key=message.idempotency_key)
        resend.Emails.send(params, options)
