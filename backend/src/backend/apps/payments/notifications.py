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


def _render_html_note_blocks(note_blocks: list[tuple[str, str]]) -> str:
    if not note_blocks:
        return ""

    return "".join(
        '<div style="margin-top: 12px; padding: 16px; '
        "background-color: #fafaf9; border: 1px solid #e7e5e4; "
        'border-radius: 14px;">'
        '<p style="margin: 0 0 6px; font-size: 11px; line-height: 1.4; '
        'letter-spacing: 0.08em; text-transform: uppercase; color: #78716c;">'
        f"{html.escape(label, quote=True)}</p>"
        '<p style="margin: 0; font-size: 14px; line-height: 1.6; '
        f'color: #1c1917;">{html.escape(value, quote=True)}</p>'
        "</div>"
        for label, value in note_blocks
    )


def _compact_note_blocks(
    note_blocks: list[tuple[str, str | None]],
) -> list[tuple[str, str]]:
    compacted: list[tuple[str, str]] = []
    for label, value in note_blocks:
        if value is None:
            continue
        compacted.append((label, value))
    return compacted


def _render_html_email(
    *,
    title: str,
    intro: str,
    details: list[tuple[str, str]],
    note_blocks: list[tuple[str, str]],
    cta_label: str,
    cta_url: str,
) -> str:
    detail_rows: list[str] = []
    for index, (label, value) in enumerate(details):
        border_style = (
            "border-bottom: 1px solid #e7e5e4;" if index < len(details) - 1 else ""
        )
        detail_rows.append(
            "<tr>"
            '<td style="padding: 12px 0; width: 120px; vertical-align: top; '
            "font-size: 13px; line-height: 1.5; color: #78716c; "
            f'{border_style}">'
            f"{html.escape(label, quote=True)}</td>"
            '<td style="padding: 12px 0; vertical-align: top; font-size: 14px; '
            "line-height: 1.6; color: #1c1917; "
            f'{border_style}">'
            f"{html.escape(value, quote=True)}</td>"
            "</tr>"
        )

    details_html = "".join(detail_rows)
    note_blocks_html = _render_html_note_blocks(note_blocks)
    escaped_url = html.escape(cta_url, quote=True)
    return (
        '<html><body style="margin: 0; padding: 32px 16px; '
        "background-color: #f5f5f4; font-family: Arial, sans-serif; "
        'color: #1c1917;">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">'
        '<tr><td align="center">'
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
        'style="max-width: 560px; background-color: #ffffff; border: 1px solid '
        '#e7e5e4; border-radius: 20px;">'
        '<tr><td style="padding: 32px;">'
        '<p style="margin: 0 0 10px; font-size: 11px; line-height: 1.4; '
        'letter-spacing: 0.08em; text-transform: uppercase; color: #78716c;">'
        "Clara</p>"
        '<h1 style="margin: 0 0 12px; font-size: 28px; line-height: 1.2; '
        f'font-weight: 600; color: #111827;">{html.escape(title, quote=True)}</h1>'
        '<p style="margin: 0 0 24px; font-size: 15px; line-height: 1.6; '
        f'color: #44403c;">{html.escape(intro, quote=True)}</p>'
        '<div style="padding: 20px; background-color: #fafaf9; '
        'border: 1px solid #e7e5e4; border-radius: 16px;">'
        '<p style="margin: 0 0 8px; font-size: 11px; line-height: 1.4; '
        'letter-spacing: 0.08em; text-transform: uppercase; color: #78716c;">'
        "At a glance</p>"
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0">'
        f"{details_html}</table></div>"
        f"{note_blocks_html}"
        '<p style="margin: 24px 0 0;">'
        f'<a href="{escaped_url}" style="display: inline-block; padding: 12px 18px; '
        "background-color: #111827; border-radius: 999px; color: #ffffff; "
        'text-decoration: none; font-size: 14px; font-weight: 600;">'
        f"{html.escape(cta_label, quote=True)}</a></p>"
        '<p style="margin: 18px 0 0; font-size: 12px; line-height: 1.6; '
        'color: #78716c;">If the button does not open, use this link:<br>'
        f'<a href="{escaped_url}" style="color: #44403c;">{escaped_url}</a></p>'
        "</td></tr></table></td></tr></table></body></html>"
    )


def _render_text_email(
    *,
    title: str,
    intro: str,
    details: list[tuple[str, str]],
    note_blocks: list[tuple[str, str]],
    cta_label: str,
    cta_url: str,
) -> str:
    sections = [
        title,
        "",
        intro,
        "",
        "At a glance",
        *(f"- {label}: {value}" for label, value in details),
    ]
    if note_blocks:
        sections.extend(
            [
                "",
                "Notes",
                *(f"- {label}: {value}" for label, value in note_blocks),
            ]
        )
    sections.extend(
        [
            "",
            f"{cta_label}: {cta_url}",
            "",
            "If the link does not open, copy and paste it into your browser.",
        ]
    )
    return "\n".join(sections) + "\n"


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
            ("Address", address),
            (
                "Paid",
                _format_money(
                    amount_cents=booking.gross_amount_cents,
                    currency=booking.currency,
                ),
            ),
        ]
        cleaner_details = [
            ("Customer", customer_name),
            ("When", schedule),
            ("Address", address),
            (
                "Payout",
                _format_money(
                    amount_cents=booking.cleaner_payout_cents,
                    currency=booking.currency,
                ),
            ),
        ]
        cleaner_note_blocks = _compact_note_blocks(
            [
                ("Access details", _normalize_text(booking.address_instructions)),
                (
                    "Cleaning brief",
                    _normalize_text(booking.mission_brief)
                    or _normalize_text(booking.notes),
                ),
            ]
        )

        customer_subject = "Your Clara cleaning is confirmed"
        customer_intro = (
            "Your booking is confirmed. Here are the only details you should "
            "need before the visit."
        )
        cleaner_subject = "You have a new Clara booking"
        cleaner_intro = (
            "A new cleaning has been assigned to you. Review the essentials "
            "before the visit."
        )

        return (
            _EmailMessage(
                recipient_email=customer_user.email,
                subject=customer_subject,
                html_body=_render_html_email(
                    title=customer_subject,
                    intro=customer_intro,
                    details=customer_details,
                    note_blocks=[],
                    cta_label="View booking details",
                    cta_url=customer_detail_url,
                ),
                text_body=_render_text_email(
                    title=customer_subject,
                    intro=customer_intro,
                    details=customer_details,
                    note_blocks=[],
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
                    note_blocks=cleaner_note_blocks,
                    cta_label="View assigned booking",
                    cta_url=cleaner_detail_url,
                ),
                text_body=_render_text_email(
                    title=cleaner_subject,
                    intro=cleaner_intro,
                    details=cleaner_details,
                    note_blocks=cleaner_note_blocks,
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
