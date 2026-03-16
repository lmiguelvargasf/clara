import datetime
import json
from dataclasses import dataclass, field
from decimal import Decimal

from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.sql import Executable

from backend.apps.bookings.models import BookingModel, BookingStatus
from backend.apps.payments.models import (
    PaymentModel,
    PaymentStatus,
    PayoutModel,
    PayoutStatus,
)
from backend.apps.users.models import (
    CleanerBackgroundCheckStatus,
    CleanerProfileModel,
    CustomerProfileModel,
    CustomerStatus,
    UserModel,
)

_BOOKING_ROW_LIMIT = 10
_CLEANER_ATTENTION_ROW_LIMIT = 4
_CUSTOMER_ROW_LIMIT = 5
_UPCOMING_DAYS = 7
_RECENT_DAYS = 30
_ALERT_DAYS = 7
_ALERT_CLEANER_DAYS = 14
_ALERT_LIMIT = 20
_ACTIVE_BOOKING_STATUSES = (
    BookingStatus.PENDING_PAYMENT,
    BookingStatus.CONFIRMED,
    BookingStatus.COMPLETED,
)


@dataclass(frozen=True, slots=True)
class OverviewMetricSnapshot:
    key: str
    label: str
    value_text: str
    detail: str
    tone: str
    identity: str
    animate_value: int | None = None
    animate_kind: str | None = None


@dataclass(frozen=True, slots=True)
class OverviewKPISnapshot:
    metrics: tuple[OverviewMetricSnapshot, ...]


@dataclass(frozen=True, slots=True)
class CountBreakdownSnapshot:
    label: str
    count: int
    tone: str
    ratio_percent: int


@dataclass(frozen=True, slots=True)
class BookingRowSnapshot:
    id: int
    schedule_label: str
    created_at_label: str
    context_label: str
    customer_name: str
    customer_profile_id: int
    cleaner_name: str
    cleaner_profile_id: int
    amount_label: str
    status_label: str
    status_tone: str
    payment_label: str
    payment_tone: str
    payout_label: str
    payout_tone: str
    has_photo: bool
    has_estimate: bool


@dataclass(frozen=True, slots=True)
class BookingPipelineSnapshot:
    total: int
    status_counts: tuple[CountBreakdownSnapshot, ...]
    rows: tuple[BookingRowSnapshot, ...]


@dataclass(frozen=True, slots=True)
class CleanerAttentionSnapshot:
    cleaner_profile_id: int
    cleaner_name: str
    email: str
    application_status_label: str
    application_status_tone: str
    issue_label: str
    issue_tone: str
    issue_detail: str


@dataclass(frozen=True, slots=True)
class CleanerReadinessSnapshot:
    total: int
    background_counts: tuple[CountBreakdownSnapshot, ...]
    readiness_counts: tuple[CountBreakdownSnapshot, ...]
    attention_rows: tuple[CleanerAttentionSnapshot, ...]


@dataclass(frozen=True, slots=True)
class CustomerRowSnapshot:
    customer_profile_id: int
    customer_name: str
    email: str
    status_label: str
    status_tone: str
    joined_label: str
    last_login_label: str
    activity_label: str


@dataclass(frozen=True, slots=True)
class CustomerActivitySnapshot:
    total: int
    status_counts: tuple[CountBreakdownSnapshot, ...]
    metrics: tuple[OverviewMetricSnapshot, ...]
    rows: tuple[CustomerRowSnapshot, ...]


@dataclass(frozen=True, slots=True)
class RevenueDataPoint:
    date_label: str
    gross_cents: int
    fee_cents: int


@dataclass(frozen=True, slots=True)
class RevenueTrendSnapshot:
    points: tuple[RevenueDataPoint, ...]
    labels_json: str
    gross_json: str
    fees_json: str
    total_gross_cents: int
    total_fees_cents: int
    total_gross_label: str
    total_fees_label: str


@dataclass(frozen=True, slots=True)
class PayoutHealthSnapshot:
    outstanding_count: int
    outstanding_cents: int
    outstanding_label: str
    failed_count: int
    failed_cents: int
    failed_label: str
    succeeded_count: int
    success_rate_pct: int


@dataclass(frozen=True, slots=True)
class AlertItem:
    kind: str
    message: str
    link_identity: str
    link_pk: int
    tone: str
    timestamp_label: str
    sort_key: datetime.datetime = field(compare=False)


@dataclass(frozen=True, slots=True)
class AlertsSnapshot:
    items: tuple[AlertItem, ...]


@dataclass(frozen=True, slots=True)
class ConversionStep:
    label: str
    count: int
    pct: int
    tone: str


@dataclass(frozen=True, slots=True)
class ConversionFunnelSnapshot:
    steps: tuple[ConversionStep, ...]
    top_count: int


@dataclass(frozen=True, slots=True)
class AdminDashboardSnapshot:
    generated_at: datetime.datetime
    generated_at_label: str
    overview: OverviewKPISnapshot
    bookings: BookingPipelineSnapshot
    cleaners: CleanerReadinessSnapshot
    customers: CustomerActivitySnapshot
    revenue: RevenueTrendSnapshot
    payout_health: PayoutHealthSnapshot
    alerts: AlertsSnapshot
    funnel: ConversionFunnelSnapshot


class AdminDashboardService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        now: datetime.datetime | None = None,
    ) -> None:
        self.session = session
        self.now = now or datetime.datetime.now().astimezone()
        self.today = self.now.date()
        self.upcoming_end_date = self.today + datetime.timedelta(days=_UPCOMING_DAYS)
        self.recent_cutoff = self.now - datetime.timedelta(days=_RECENT_DAYS)

    async def build_snapshot(self) -> AdminDashboardSnapshot:
        overview = await self._build_overview_snapshot()
        bookings = await self._build_booking_snapshot()
        cleaners = await self._build_cleaner_snapshot()
        customers = await self._build_customer_snapshot()
        revenue = await self._build_revenue_snapshot()
        payout_health = await self._build_payout_health_snapshot()
        alerts = await self._build_alerts_snapshot()
        funnel = _build_conversion_funnel(bookings)
        return AdminDashboardSnapshot(
            generated_at=self.now,
            generated_at_label=_format_timestamp(self.now),
            overview=overview,
            bookings=bookings,
            cleaners=cleaners,
            customers=customers,
            revenue=revenue,
            payout_health=payout_health,
            alerts=alerts,
            funnel=funnel,
        )

    async def _build_overview_snapshot(self) -> OverviewKPISnapshot:
        bookings_today = await self._count(
            select(func.count(BookingModel.id)).where(
                BookingModel.service_date == self.today
            )
        )
        upcoming_bookings = await self._count(
            select(func.count(BookingModel.id)).where(
                BookingModel.service_date > self.today,
                BookingModel.service_date <= self.upcoming_end_date,
            )
        )
        gross_booked_last_30_days = await self._sum_cents(
            select(func.coalesce(func.sum(BookingModel.gross_amount_cents), 0)).where(
                BookingModel.created_at >= self.recent_cutoff,
                BookingModel.status.in_(_ACTIVE_BOOKING_STATUSES),
            )
        )
        platform_fees_last_30_days = await self._sum_cents(
            select(func.coalesce(func.sum(BookingModel.platform_fee_cents), 0)).where(
                BookingModel.created_at >= self.recent_cutoff,
                BookingModel.status.in_(_ACTIVE_BOOKING_STATUSES),
            )
        )
        bookable_cleaners = await self._count_bookable_cleaners()
        active_customers = await self._count(
            select(func.count(CustomerProfileModel.id))
            .select_from(CustomerProfileModel)
            .join(UserModel, CustomerProfileModel.user_id == UserModel.id)
            .where(
                CustomerProfileModel.status == CustomerStatus.ACTIVE,
                UserModel.is_active.is_(True),
                UserModel.deleted_at.is_(None),
            )
        )

        metrics = (
            OverviewMetricSnapshot(
                key="bookings_today",
                label="Bookings Today",
                value_text=str(bookings_today),
                detail="Scheduled to start today",
                tone="teal",
                identity="booking",
                animate_value=bookings_today,
                animate_kind="count",
            ),
            OverviewMetricSnapshot(
                key="upcoming_bookings",
                label="Upcoming (7 Days)",
                value_text=str(upcoming_bookings),
                detail="Excluding today's visits",
                tone="sky",
                identity="booking",
                animate_value=upcoming_bookings,
                animate_kind="count",
            ),
            OverviewMetricSnapshot(
                key="gross_booked_last_30_days",
                label="Gross Booked (30 Days)",
                value_text=_format_currency(gross_booked_last_30_days),
                detail="Pending, confirmed, and completed bookings",
                tone="amber",
                identity="booking",
                animate_value=gross_booked_last_30_days,
                animate_kind="currency_cents",
            ),
            OverviewMetricSnapshot(
                key="platform_fees_last_30_days",
                label="Platform Fees (30 Days)",
                value_text=_format_currency(platform_fees_last_30_days),
                detail="Current fee share from active bookings",
                tone="rose",
                identity="booking",
                animate_value=platform_fees_last_30_days,
                animate_kind="currency_cents",
            ),
            OverviewMetricSnapshot(
                key="bookable_cleaners",
                label="Bookable Cleaners",
                value_text=str(bookable_cleaners),
                detail="Verified, active, priced, and payout-ready",
                tone="emerald",
                identity="cleaner-profile",
                animate_value=bookable_cleaners,
                animate_kind="count",
            ),
            OverviewMetricSnapshot(
                key="active_customers",
                label="Active Customers",
                value_text=str(active_customers),
                detail="Customer profiles marked active",
                tone="violet",
                identity="customer-profile",
                animate_value=active_customers,
                animate_kind="count",
            ),
        )
        return OverviewKPISnapshot(metrics=metrics)

    async def _build_booking_snapshot(self) -> BookingPipelineSnapshot:
        counts_row = (
            await self.session.execute(
                select(
                    func.count(BookingModel.id).label("total"),
                    func.count(BookingModel.id)
                    .filter(BookingModel.status == BookingStatus.PENDING_PAYMENT)
                    .label("pending_payment"),
                    func.count(BookingModel.id)
                    .filter(BookingModel.status == BookingStatus.CONFIRMED)
                    .label("confirmed"),
                    func.count(BookingModel.id)
                    .filter(BookingModel.status == BookingStatus.COMPLETED)
                    .label("completed"),
                    func.count(BookingModel.id)
                    .filter(BookingModel.status == BookingStatus.CANCELLED)
                    .label("cancelled"),
                    func.count(BookingModel.id)
                    .filter(BookingModel.status == BookingStatus.REFUNDED)
                    .label("refunded"),
                )
            )
        ).one()
        counts = counts_row._mapping
        total = _coerce_int(counts["total"])
        status_counts = _build_breakdowns(
            total=total,
            entries=(
                (
                    "Pending payment",
                    _coerce_int(counts["pending_payment"]),
                    "amber",
                ),
                ("Confirmed", _coerce_int(counts["confirmed"]), "sky"),
                ("Completed", _coerce_int(counts["completed"]), "emerald"),
                ("Cancelled", _coerce_int(counts["cancelled"]), "slate"),
                ("Refunded", _coerce_int(counts["refunded"]), "violet"),
            ),
        )

        booking_rows = await self._build_recent_booking_rows()
        return BookingPipelineSnapshot(
            total=total,
            status_counts=status_counts,
            rows=booking_rows,
        )

    async def _build_recent_booking_rows(self) -> tuple[BookingRowSnapshot, ...]:
        load_options = (
            selectinload(BookingModel.customer_profile).selectinload(
                CustomerProfileModel.user
            ),
            selectinload(BookingModel.cleaner_profile).selectinload(
                CleanerProfileModel.user
            ),
            selectinload(BookingModel.payment),
            selectinload(BookingModel.payout),
        )
        upcoming_stmt = (
            select(BookingModel)
            .options(*load_options)
            .where(
                BookingModel.service_date >= self.today,
                BookingModel.service_date <= self.upcoming_end_date,
            )
            .order_by(
                BookingModel.service_date.asc(),
                BookingModel.start_hour.asc(),
                BookingModel.id.desc(),
            )
            .limit(_BOOKING_ROW_LIMIT)
        )
        upcoming_rows = list(await self.session.scalars(upcoming_stmt))
        selected_ids = {booking.id for booking in upcoming_rows}
        remaining = _BOOKING_ROW_LIMIT - len(upcoming_rows)

        recent_rows: list[BookingModel] = []
        if remaining > 0:
            recent_stmt = (
                select(BookingModel)
                .options(*load_options)
                .order_by(BookingModel.created_at.desc(), BookingModel.id.desc())
                .limit(remaining)
            )
            if selected_ids:
                recent_stmt = recent_stmt.where(BookingModel.id.not_in(selected_ids))
            recent_rows = list(await self.session.scalars(recent_stmt))

        rows = [*upcoming_rows, *recent_rows]
        return tuple(
            self._serialize_booking_row(
                booking=booking,
                is_upcoming=booking.service_date >= self.today,
            )
            for booking in rows
        )

    async def _build_cleaner_snapshot(self) -> CleanerReadinessSnapshot:
        counts_row = (
            await self.session.execute(
                select(
                    func.count(CleanerProfileModel.id).label("total"),
                    func.count(CleanerProfileModel.id)
                    .filter(
                        CleanerProfileModel.background_check_status
                        == CleanerBackgroundCheckStatus.VERIFIED
                    )
                    .label("verified"),
                    func.count(CleanerProfileModel.id)
                    .filter(
                        CleanerProfileModel.background_check_status
                        == CleanerBackgroundCheckStatus.PENDING
                    )
                    .label("pending"),
                    func.count(CleanerProfileModel.id)
                    .filter(
                        CleanerProfileModel.background_check_status
                        == CleanerBackgroundCheckStatus.REJECTED
                    )
                    .label("rejected"),
                    func.count(CleanerProfileModel.id)
                    .filter(self._bookable_cleaner_condition())
                    .label("bookable"),
                    func.count(CleanerProfileModel.id)
                    .filter(
                        and_(
                            CleanerProfileModel.background_check_status
                            == CleanerBackgroundCheckStatus.VERIFIED,
                            CleanerProfileModel.hourly_rate_cents.is_(None),
                            UserModel.deleted_at.is_(None),
                        )
                    )
                    .label("missing_rate"),
                    func.count(CleanerProfileModel.id)
                    .filter(
                        and_(
                            CleanerProfileModel.background_check_status
                            == CleanerBackgroundCheckStatus.VERIFIED,
                            CleanerProfileModel.hourly_rate_cents.is_not(None),
                            UserModel.deleted_at.is_(None),
                            or_(
                                CleanerProfileModel.stripe_account_id.is_(None),
                                CleanerProfileModel.stripe_charges_enabled.is_(False),
                                CleanerProfileModel.stripe_payouts_enabled.is_(False),
                            ),
                        )
                    )
                    .label("missing_stripe"),
                )
                .select_from(CleanerProfileModel)
                .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
                .where(UserModel.deleted_at.is_(None))
            )
        ).one()
        counts = counts_row._mapping
        total = _coerce_int(counts["total"])
        background_counts = _build_breakdowns(
            total=total,
            entries=(
                ("Verified", _coerce_int(counts["verified"]), "emerald"),
                ("Pending review", _coerce_int(counts["pending"]), "amber"),
                ("Rejected", _coerce_int(counts["rejected"]), "rose"),
            ),
        )
        readiness_counts = _build_breakdowns(
            total=total,
            entries=(
                ("Bookable", _coerce_int(counts["bookable"]), "emerald"),
                ("Missing rate", _coerce_int(counts["missing_rate"]), "amber"),
                ("Missing Stripe", _coerce_int(counts["missing_stripe"]), "sky"),
                ("Pending review", _coerce_int(counts["pending"]), "amber"),
                ("Rejected", _coerce_int(counts["rejected"]), "rose"),
            ),
        )

        attention_rows = await self._build_cleaner_attention_rows()
        return CleanerReadinessSnapshot(
            total=total,
            background_counts=background_counts,
            readiness_counts=readiness_counts,
            attention_rows=attention_rows,
        )

    async def _build_cleaner_attention_rows(
        self,
    ) -> tuple[CleanerAttentionSnapshot, ...]:
        priority = case(
            (
                CleanerProfileModel.background_check_status
                == CleanerBackgroundCheckStatus.PENDING,
                0,
            ),
            (
                and_(
                    CleanerProfileModel.background_check_status
                    == CleanerBackgroundCheckStatus.VERIFIED,
                    CleanerProfileModel.hourly_rate_cents.is_(None),
                ),
                1,
            ),
            (
                and_(
                    CleanerProfileModel.background_check_status
                    == CleanerBackgroundCheckStatus.VERIFIED,
                    CleanerProfileModel.hourly_rate_cents.is_not(None),
                    or_(
                        CleanerProfileModel.stripe_account_id.is_(None),
                        CleanerProfileModel.stripe_charges_enabled.is_(False),
                        CleanerProfileModel.stripe_payouts_enabled.is_(False),
                    ),
                ),
                2,
            ),
            else_=99,
        ).label("priority")
        stmt = (
            select(CleanerProfileModel, priority)
            .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
            .options(selectinload(CleanerProfileModel.user))
            .where(
                UserModel.deleted_at.is_(None),
                or_(
                    CleanerProfileModel.background_check_status
                    == CleanerBackgroundCheckStatus.PENDING,
                    and_(
                        CleanerProfileModel.background_check_status
                        == CleanerBackgroundCheckStatus.VERIFIED,
                        CleanerProfileModel.hourly_rate_cents.is_(None),
                    ),
                    and_(
                        CleanerProfileModel.background_check_status
                        == CleanerBackgroundCheckStatus.VERIFIED,
                        CleanerProfileModel.hourly_rate_cents.is_not(None),
                        or_(
                            CleanerProfileModel.stripe_account_id.is_(None),
                            CleanerProfileModel.stripe_charges_enabled.is_(False),
                            CleanerProfileModel.stripe_payouts_enabled.is_(False),
                        ),
                    ),
                ),
            )
            .order_by(priority.asc(), CleanerProfileModel.created_at.asc())
            .limit(_CLEANER_ATTENTION_ROW_LIMIT)
        )
        rows = (await self.session.execute(stmt)).all()
        return tuple(
            self._serialize_cleaner_attention_row(cleaner_profile)
            for cleaner_profile, _ in rows
        )

    async def _build_customer_snapshot(self) -> CustomerActivitySnapshot:
        counts_row = (
            await self.session.execute(
                select(
                    func.count(CustomerProfileModel.id).label("total"),
                    func.count(CustomerProfileModel.id)
                    .filter(CustomerProfileModel.status == CustomerStatus.ACTIVE)
                    .label("active"),
                    func.count(CustomerProfileModel.id)
                    .filter(CustomerProfileModel.status == CustomerStatus.PENDING)
                    .label("pending"),
                    func.count(CustomerProfileModel.id)
                    .filter(CustomerProfileModel.status == CustomerStatus.SUSPENDED)
                    .label("suspended"),
                    func.count(CustomerProfileModel.id)
                    .filter(CustomerProfileModel.status == CustomerStatus.CLOSED)
                    .label("closed"),
                    func.count(CustomerProfileModel.id)
                    .filter(UserModel.created_at >= self.recent_cutoff)
                    .label("new_last_30"),
                    func.count(CustomerProfileModel.id)
                    .filter(UserModel.last_login_at >= self.recent_cutoff)
                    .label("logged_in_last_30"),
                    func.count(CustomerProfileModel.id)
                    .filter(UserModel.last_login_at.is_(None))
                    .label("never_logged_in"),
                )
                .select_from(CustomerProfileModel)
                .join(UserModel, CustomerProfileModel.user_id == UserModel.id)
                .where(UserModel.deleted_at.is_(None))
            )
        ).one()
        counts = counts_row._mapping
        total = _coerce_int(counts["total"])
        status_counts = _build_breakdowns(
            total=total,
            entries=(
                ("Active", _coerce_int(counts["active"]), "emerald"),
                ("Pending", _coerce_int(counts["pending"]), "amber"),
                ("Suspended", _coerce_int(counts["suspended"]), "rose"),
                ("Closed", _coerce_int(counts["closed"]), "slate"),
            ),
        )
        metrics = (
            OverviewMetricSnapshot(
                key="new_customers_last_30_days",
                label="New (30 Days)",
                value_text=str(_coerce_int(counts["new_last_30"])),
                detail="Created in the last 30 days",
                tone="sky",
                identity="customer-profile",
                animate_value=_coerce_int(counts["new_last_30"]),
                animate_kind="count",
            ),
            OverviewMetricSnapshot(
                key="logged_in_last_30_days",
                label="Recent Logins",
                value_text=str(_coerce_int(counts["logged_in_last_30"])),
                detail="Logged in during the last 30 days",
                tone="teal",
                identity="customer-profile",
                animate_value=_coerce_int(counts["logged_in_last_30"]),
                animate_kind="count",
            ),
            OverviewMetricSnapshot(
                key="never_logged_in",
                label="Never Logged In",
                value_text=str(_coerce_int(counts["never_logged_in"])),
                detail="Accounts still waiting for a first login",
                tone="violet",
                identity="customer-profile",
                animate_value=_coerce_int(counts["never_logged_in"]),
                animate_kind="count",
            ),
        )
        rows = await self._build_recent_customer_rows()
        return CustomerActivitySnapshot(
            total=total,
            status_counts=status_counts,
            metrics=metrics,
            rows=rows,
        )

    async def _build_recent_customer_rows(self) -> tuple[CustomerRowSnapshot, ...]:
        stmt = (
            select(CustomerProfileModel)
            .join(UserModel, CustomerProfileModel.user_id == UserModel.id)
            .options(selectinload(CustomerProfileModel.user))
            .where(UserModel.deleted_at.is_(None))
            .order_by(
                func.coalesce(UserModel.last_login_at, UserModel.created_at).desc(),
                UserModel.created_at.desc(),
                CustomerProfileModel.id.desc(),
            )
            .limit(_CUSTOMER_ROW_LIMIT)
        )
        rows = list(await self.session.scalars(stmt))
        return tuple(self._serialize_customer_row(customer) for customer in rows)

    async def _build_revenue_snapshot(self) -> RevenueTrendSnapshot:
        stmt = (
            select(
                func.date(BookingModel.created_at).label("day"),
                func.coalesce(func.sum(BookingModel.gross_amount_cents), 0).label(
                    "gross"
                ),
                func.coalesce(func.sum(BookingModel.platform_fee_cents), 0).label(
                    "fees"
                ),
            )
            .where(
                BookingModel.created_at >= self.recent_cutoff,
                BookingModel.status.in_(_ACTIVE_BOOKING_STATUSES),
            )
            .group_by(func.date(BookingModel.created_at))
            .order_by(func.date(BookingModel.created_at))
        )
        rows = (await self.session.execute(stmt)).all()
        points: list[RevenueDataPoint] = []
        for row in rows:
            day = row.day
            if isinstance(day, str):
                day = datetime.date.fromisoformat(day)
            points.append(
                RevenueDataPoint(
                    date_label=day.strftime("%b %d"),
                    gross_cents=int(row.gross),
                    fee_cents=int(row.fees),
                )
            )
        total_gross = sum(p.gross_cents for p in points)
        total_fees = sum(p.fee_cents for p in points)
        return RevenueTrendSnapshot(
            points=tuple(points),
            labels_json=json.dumps([p.date_label for p in points]),
            gross_json=json.dumps([round(p.gross_cents / 100, 2) for p in points]),
            fees_json=json.dumps([round(p.fee_cents / 100, 2) for p in points]),
            total_gross_cents=total_gross,
            total_fees_cents=total_fees,
            total_gross_label=_format_currency(total_gross),
            total_fees_label=_format_currency(total_fees),
        )

    async def _build_payout_health_snapshot(self) -> PayoutHealthSnapshot:
        payout_counts_row = (
            await self.session.execute(
                select(
                    func.count(PayoutModel.id)
                    .filter(PayoutModel.status == PayoutStatus.SUCCEEDED)
                    .label("succeeded_count"),
                    func.count(PayoutModel.id)
                    .filter(PayoutModel.status == PayoutStatus.FAILED)
                    .label("failed_count"),
                    func.coalesce(
                        func.sum(PayoutModel.amount_cents).filter(
                            PayoutModel.status == PayoutStatus.FAILED
                        ),
                        0,
                    ).label("failed_cents"),
                )
            )
        ).one()
        succeeded_count = int(payout_counts_row.succeeded_count)
        failed_count = int(payout_counts_row.failed_count)
        failed_cents = int(payout_counts_row.failed_cents)
        total_payouts = succeeded_count + failed_count
        success_rate_pct = (
            round((succeeded_count / total_payouts) * 100) if total_payouts > 0 else 100
        )

        # Outstanding = completed bookings that have no payout record yet
        outstanding_stmt = (
            select(
                func.count(BookingModel.id).label("outstanding_count"),
                func.coalesce(func.sum(BookingModel.cleaner_payout_cents), 0).label(
                    "outstanding_cents"
                ),
            )
            .outerjoin(PayoutModel, PayoutModel.booking_id == BookingModel.id)
            .where(
                BookingModel.status == BookingStatus.COMPLETED,
                PayoutModel.id.is_(None),
            )
        )
        outstanding_row = (await self.session.execute(outstanding_stmt)).one()
        return PayoutHealthSnapshot(
            outstanding_count=int(outstanding_row.outstanding_count),
            outstanding_cents=int(outstanding_row.outstanding_cents),
            outstanding_label=_format_currency(int(outstanding_row.outstanding_cents)),
            failed_count=failed_count,
            failed_cents=failed_cents,
            failed_label=_format_currency(failed_cents),
            succeeded_count=succeeded_count,
            success_rate_pct=success_rate_pct,
        )

    async def _build_alerts_snapshot(self) -> AlertsSnapshot:
        alert_cutoff = self.now - datetime.timedelta(days=_ALERT_DAYS)
        cleaner_cutoff = self.now - datetime.timedelta(days=_ALERT_CLEANER_DAYS)
        items: list[AlertItem] = []

        # Failed payments
        failed_payments_stmt = (
            select(PaymentModel)
            .options(
                selectinload(PaymentModel.booking)
                .selectinload(BookingModel.customer_profile)
                .selectinload(CustomerProfileModel.user)
            )
            .where(
                PaymentModel.status == PaymentStatus.EXPIRED,
                PaymentModel.updated_at >= alert_cutoff,
            )
            .order_by(PaymentModel.updated_at.desc())
            .limit(_ALERT_LIMIT)
        )
        for payment in await self.session.scalars(failed_payments_stmt):
            booking = payment.booking
            customer_user = booking.customer_profile.user
            customer_name = _full_name(
                customer_user.first_name, customer_user.last_name
            )
            items.append(
                AlertItem(
                    kind="payment_expired",
                    message=(
                        f"Payment expired for Booking #{booking.id} ({customer_name})"
                    ),
                    link_identity="booking",
                    link_pk=booking.id,
                    tone="amber",
                    timestamp_label=_format_timestamp(payment.updated_at.astimezone()),
                    sort_key=payment.updated_at,
                )
            )

        # Failed payouts
        failed_payouts_stmt = (
            select(PayoutModel)
            .options(
                selectinload(PayoutModel.booking)
                .selectinload(BookingModel.cleaner_profile)
                .selectinload(CleanerProfileModel.user)
            )
            .where(
                PayoutModel.status == PayoutStatus.FAILED,
                PayoutModel.updated_at >= alert_cutoff,
            )
            .order_by(PayoutModel.updated_at.desc())
            .limit(_ALERT_LIMIT)
        )
        for payout in await self.session.scalars(failed_payouts_stmt):
            booking = payout.booking
            cleaner_user = booking.cleaner_profile.user
            cleaner_name = _full_name(cleaner_user.first_name, cleaner_user.last_name)
            items.append(
                AlertItem(
                    kind="payout_failed",
                    message=f"Payout failed for Booking #{booking.id} ({cleaner_name})"
                    + (f": {payout.failure_reason}" if payout.failure_reason else ""),
                    link_identity="payout",
                    link_pk=payout.id,
                    tone="rose",
                    timestamp_label=_format_timestamp(payout.updated_at.astimezone()),
                    sort_key=payout.updated_at,
                )
            )

        # New pending-review cleaners
        pending_cleaners_stmt = (
            select(CleanerProfileModel)
            .options(selectinload(CleanerProfileModel.user))
            .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
            .where(
                CleanerProfileModel.background_check_status
                == CleanerBackgroundCheckStatus.PENDING,
                CleanerProfileModel.created_at >= cleaner_cutoff,
                UserModel.deleted_at.is_(None),
            )
            .order_by(CleanerProfileModel.created_at.desc())
            .limit(_ALERT_LIMIT)
        )
        for cleaner in await self.session.scalars(pending_cleaners_stmt):
            user = cleaner.user
            items.append(
                AlertItem(
                    kind="cleaner_pending",
                    message=(
                        f"New cleaner application: "
                        f"{_full_name(user.first_name, user.last_name)}"
                        f" ({user.email})"
                    ),
                    link_identity="cleaner-profile",
                    link_pk=cleaner.id,
                    tone="sky",
                    timestamp_label=_format_timestamp(cleaner.created_at.astimezone()),
                    sort_key=cleaner.created_at,
                )
            )

        # New customers who have never logged in
        no_login_stmt = (
            select(CustomerProfileModel)
            .options(selectinload(CustomerProfileModel.user))
            .join(UserModel, CustomerProfileModel.user_id == UserModel.id)
            .where(
                UserModel.last_login_at.is_(None),
                UserModel.created_at >= alert_cutoff,
                UserModel.deleted_at.is_(None),
            )
            .order_by(UserModel.created_at.desc())
            .limit(_ALERT_LIMIT)
        )
        for customer in await self.session.scalars(no_login_stmt):
            user = customer.user
            items.append(
                AlertItem(
                    kind="customer_no_login",
                    message=(
                        f"New customer hasn't logged in yet: "
                        f"{_full_name(user.first_name, user.last_name)}"
                        f" ({user.email})"
                    ),
                    link_identity="customer-profile",
                    link_pk=customer.id,
                    tone="violet",
                    timestamp_label=_format_timestamp(user.created_at.astimezone()),
                    sort_key=user.created_at,
                )
            )

        items.sort(key=lambda a: a.sort_key, reverse=True)
        return AlertsSnapshot(items=tuple(items[:_ALERT_LIMIT]))

    async def _count_bookable_cleaners(self) -> int:
        return await self._count(
            select(func.count(CleanerProfileModel.id))
            .select_from(CleanerProfileModel)
            .join(UserModel, CleanerProfileModel.user_id == UserModel.id)
            .where(self._bookable_cleaner_condition())
        )

    @staticmethod
    def _bookable_cleaner_condition() -> object:
        return and_(
            CleanerProfileModel.background_check_status
            == CleanerBackgroundCheckStatus.VERIFIED,
            CleanerProfileModel.hourly_rate_cents.is_not(None),
            CleanerProfileModel.stripe_account_id.is_not(None),
            CleanerProfileModel.stripe_charges_enabled.is_(True),
            CleanerProfileModel.stripe_payouts_enabled.is_(True),
            UserModel.is_active.is_(True),
            UserModel.deleted_at.is_(None),
        )

    async def _count(self, statement: Executable) -> int:
        value = await self.session.scalar(statement)
        return 0 if value is None else int(value)

    async def _sum_cents(self, statement: Executable) -> int:
        value = await self.session.scalar(statement)
        return 0 if value is None else int(value)

    def _serialize_booking_row(
        self,
        *,
        booking: BookingModel,
        is_upcoming: bool,
    ) -> BookingRowSnapshot:
        customer_user = booking.customer_profile.user
        cleaner_user = booking.cleaner_profile.user
        payment_label, payment_tone = _serialize_payment_status(booking.payment)
        payout_label, payout_tone = _serialize_payout_status(
            booking=booking,
            payout=booking.payout,
        )
        return BookingRowSnapshot(
            id=booking.id,
            schedule_label=_format_schedule(
                booking.service_date,
                start_hour=booking.start_hour,
                end_hour=booking.end_hour,
            ),
            created_at_label=_format_timestamp(booking.created_at.astimezone()),
            context_label="Upcoming" if is_upcoming else "Recent",
            customer_name=_full_name(customer_user.first_name, customer_user.last_name),
            customer_profile_id=booking.customer_profile.id,
            cleaner_name=_full_name(cleaner_user.first_name, cleaner_user.last_name),
            cleaner_profile_id=booking.cleaner_profile.id,
            amount_label=_format_currency(
                booking.gross_amount_cents,
                currency=booking.currency,
            ),
            status_label=_booking_status_label(booking.status),
            status_tone=_booking_status_tone(booking.status),
            payment_label=payment_label,
            payment_tone=payment_tone,
            payout_label=payout_label,
            payout_tone=payout_tone,
            has_photo=bool(
                booking.cleaning_photo_storage_uri
                or booking.cleaning_photo_storage_uris_json
            ),
            has_estimate=booking.cleaning_estimate_payload_json is not None,
        )

    def _serialize_cleaner_attention_row(
        self,
        cleaner_profile: CleanerProfileModel,
    ) -> CleanerAttentionSnapshot:
        user = cleaner_profile.user
        issue_label, issue_tone, issue_detail = _resolve_cleaner_issue(cleaner_profile)
        return CleanerAttentionSnapshot(
            cleaner_profile_id=cleaner_profile.id,
            cleaner_name=_full_name(user.first_name, user.last_name),
            email=user.email,
            application_status_label=_cleaner_status_label(
                cleaner_profile.background_check_status
            ),
            application_status_tone=_cleaner_status_tone(
                cleaner_profile.background_check_status
            ),
            issue_label=issue_label,
            issue_tone=issue_tone,
            issue_detail=issue_detail,
        )

    def _serialize_customer_row(
        self,
        customer_profile: CustomerProfileModel,
    ) -> CustomerRowSnapshot:
        user = customer_profile.user
        last_login_label = (
            "Never"
            if user.last_login_at is None
            else _format_timestamp(user.last_login_at.astimezone())
        )
        activity_label = (
            "Waiting for first login"
            if user.last_login_at is None
            else f"Last seen {last_login_label}"
        )
        return CustomerRowSnapshot(
            customer_profile_id=customer_profile.id,
            customer_name=_full_name(user.first_name, user.last_name),
            email=user.email,
            status_label=_customer_status_label(customer_profile.status),
            status_tone=_customer_status_tone(customer_profile.status),
            joined_label=_format_timestamp(user.created_at.astimezone()),
            last_login_label=last_login_label,
            activity_label=activity_label,
        )


def _build_conversion_funnel(
    bookings: BookingPipelineSnapshot,
) -> ConversionFunnelSnapshot:
    counts_by_label: dict[str, int] = {
        item.label: item.count for item in bookings.status_counts
    }
    pending = counts_by_label.get("Pending payment", 0)
    confirmed = counts_by_label.get("Confirmed", 0)
    completed = counts_by_label.get("Completed", 0)
    top = max(pending + confirmed + completed, 1)
    steps = (
        ConversionStep(
            label="Pending payment",
            count=pending,
            pct=round((pending / top) * 100),
            tone="amber",
        ),
        ConversionStep(
            label="Confirmed",
            count=confirmed,
            pct=round((confirmed / top) * 100),
            tone="sky",
        ),
        ConversionStep(
            label="Completed",
            count=completed,
            pct=round((completed / top) * 100),
            tone="emerald",
        ),
    )
    return ConversionFunnelSnapshot(steps=steps, top_count=top)


def _build_breakdowns(
    *,
    total: int,
    entries: tuple[tuple[str, int, str], ...],
) -> tuple[CountBreakdownSnapshot, ...]:
    snapshots: list[CountBreakdownSnapshot] = []
    for label, count, tone in entries:
        ratio = 0 if total <= 0 else round((count / total) * 100)
        snapshots.append(
            CountBreakdownSnapshot(
                label=label,
                count=count,
                tone=tone,
                ratio_percent=ratio,
            )
        )
    return tuple(snapshots)


def _coerce_int(value: object) -> int:
    if isinstance(value, bool):
        return int(value)
    return value if isinstance(value, int) else 0


def _full_name(first_name: str, last_name: str) -> str:
    return f"{first_name} {last_name}".strip()


def _format_currency(amount_cents: int, *, currency: str = "USD") -> str:
    amount = Decimal(amount_cents) / Decimal(100)
    if currency.upper() == "USD":
        return f"${amount:,.2f}"
    return f"{currency.upper()} {amount:,.2f}"


def _format_schedule(
    service_date: datetime.date,
    *,
    start_hour: int,
    end_hour: int,
) -> str:
    return (
        f"{service_date.strftime('%b')} {service_date.day} · "
        f"{start_hour:02d}:00-{end_hour:02d}:00"
    )


def _format_timestamp(value: datetime.datetime) -> str:
    return f"{value.strftime('%b')} {value.day}, {value:%H:%M}"


def _booking_status_label(status: BookingStatus) -> str:
    labels = {
        BookingStatus.PENDING_PAYMENT: "Pending payment",
        BookingStatus.CONFIRMED: "Confirmed",
        BookingStatus.COMPLETED: "Completed",
        BookingStatus.CANCELLED: "Cancelled",
        BookingStatus.REFUNDED: "Refunded",
    }
    return labels[status]


def _booking_status_tone(status: BookingStatus) -> str:
    tones = {
        BookingStatus.PENDING_PAYMENT: "amber",
        BookingStatus.CONFIRMED: "sky",
        BookingStatus.COMPLETED: "emerald",
        BookingStatus.CANCELLED: "slate",
        BookingStatus.REFUNDED: "violet",
    }
    return tones[status]


def _serialize_payment_status(
    payment: PaymentModel | None,
) -> tuple[str, str]:
    if payment is None:
        return "Unavailable", "slate"
    mapping = {
        PaymentStatus.PENDING: ("Pending", "amber"),
        PaymentStatus.SUCCEEDED: ("Succeeded", "emerald"),
        PaymentStatus.EXPIRED: ("Expired", "slate"),
        PaymentStatus.REFUNDED: ("Refunded", "violet"),
    }
    return mapping[payment.status]


def _serialize_payout_status(
    *,
    booking: BookingModel,
    payout: PayoutModel | None,
) -> tuple[str, str]:
    if payout is None:
        if booking.status is BookingStatus.COMPLETED:
            return "Awaiting transfer", "amber"
        return "Not due yet", "slate"
    mapping = {
        PayoutStatus.SUCCEEDED: ("Succeeded", "emerald"),
        PayoutStatus.FAILED: ("Failed", "rose"),
    }
    return mapping[payout.status]


def _cleaner_status_label(status: CleanerBackgroundCheckStatus) -> str:
    labels = {
        CleanerBackgroundCheckStatus.VERIFIED: "Verified",
        CleanerBackgroundCheckStatus.PENDING: "Pending review",
        CleanerBackgroundCheckStatus.REJECTED: "Rejected",
    }
    return labels[status]


def _cleaner_status_tone(status: CleanerBackgroundCheckStatus) -> str:
    tones = {
        CleanerBackgroundCheckStatus.VERIFIED: "emerald",
        CleanerBackgroundCheckStatus.PENDING: "amber",
        CleanerBackgroundCheckStatus.REJECTED: "rose",
    }
    return tones[status]


def _resolve_cleaner_issue(
    cleaner_profile: CleanerProfileModel,
) -> tuple[str, str, str]:
    if cleaner_profile.background_check_status is CleanerBackgroundCheckStatus.PENDING:
        summary = cleaner_profile.automated_identity_verification_summary
        detail = (
            summary.strip()
            if isinstance(summary, str) and summary.strip()
            else "Needs manual identity review before the cleaner can go live."
        )
        return ("Identity review", "amber", detail)
    if cleaner_profile.hourly_rate_cents is None:
        return (
            "Missing rate",
            "amber",
            "Verified cleaner still needs an hourly rate before appearing as bookable.",
        )
    if cleaner_profile.stripe_account_id is None:
        return (
            "Missing Stripe",
            "sky",
            "Stripe Connect setup has not started for this verified cleaner.",
        )
    if (
        not cleaner_profile.stripe_charges_enabled
        or not cleaner_profile.stripe_payouts_enabled
    ):
        return (
            "Stripe pending",
            "sky",
            "Stripe Connect exists, but charges or payouts are not enabled yet.",
        )
    return ("Ready", "emerald", "Cleaner is ready for bookings.")


def _customer_status_label(status: CustomerStatus) -> str:
    labels = {
        CustomerStatus.ACTIVE: "Active",
        CustomerStatus.PENDING: "Pending",
        CustomerStatus.SUSPENDED: "Suspended",
        CustomerStatus.CLOSED: "Closed",
    }
    return labels[status]


def _customer_status_tone(status: CustomerStatus) -> str:
    tones = {
        CustomerStatus.ACTIVE: "emerald",
        CustomerStatus.PENDING: "amber",
        CustomerStatus.SUSPENDED: "rose",
        CustomerStatus.CLOSED: "slate",
    }
    return tones[status]
