from dataclasses import dataclass

from starlette.requests import Request
from starlette_admin.fields import BaseField, BooleanField, DateTimeField, StringField


@dataclass
class UserAttributeStringField(StringField):
    user_attr: str = ""

    async def parse_obj(self, request: Request, obj: object) -> object | None:
        user = getattr(obj, "user", None)
        if user is None:
            return None
        return getattr(user, self.user_attr, None)


@dataclass
class UserAttributeBooleanField(BooleanField):
    user_attr: str = ""

    async def parse_obj(self, request: Request, obj: object) -> object | None:
        user = getattr(obj, "user", None)
        if user is None:
            return None
        return getattr(user, self.user_attr, None)


@dataclass
class UserAttributeDateTimeField(DateTimeField):
    user_attr: str = ""

    async def parse_obj(self, request: Request, obj: object) -> object | None:
        user = getattr(obj, "user", None)
        if user is None:
            return None
        return getattr(user, self.user_attr, None)


def build_user_display_fields() -> list[BaseField]:
    return [
        UserAttributeStringField(
            name="user_email",
            label="Email",
            user_attr="email",
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        ),
        UserAttributeStringField(
            name="user_first_name",
            label="First Name",
            user_attr="first_name",
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        ),
        UserAttributeStringField(
            name="user_last_name",
            label="Last Name",
            user_attr="last_name",
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        ),
        UserAttributeBooleanField(
            name="user_is_active",
            label="Is Active",
            user_attr="is_active",
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        ),
        UserAttributeDateTimeField(
            name="user_last_login_at",
            label="Last Login At",
            user_attr="last_login_at",
            exclude_from_create=True,
            exclude_from_edit=True,
            searchable=False,
            orderable=False,
        ),
    ]


def insert_user_display_fields(fields: list[BaseField]) -> list[BaseField]:
    insert_at = next(
        (idx + 1 for idx, field in enumerate(fields) if field.name == "id"), 0
    )
    user_fields = build_user_display_fields()
    return [*fields[:insert_at], *user_fields, *fields[insert_at:]]
