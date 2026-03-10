import pytest
from litestar.status_codes import (
    HTTP_200_OK,
    HTTP_400_BAD_REQUEST,
    HTTP_403_FORBIDDEN,
)
from litestar.testing import AsyncTestClient

from backend.apps.users.models import UserModel, UserType
from backend.auth.jwt import jwt_auth

pytestmark = pytest.mark.integration


async def test_cleaner_can_upsert_weekly_schedule_and_render_display(
    rest_client: AsyncTestClient,
    create_user,
) -> None:
    cleaner = await create_user(
        email="cleaner-availability@example.com",
        user_type=UserType.CLEANER,
    )
    assert cleaner.cleaner_profile is not None
    cleaner_profile_id = cleaner.cleaner_profile.id
    token = jwt_auth.create_token(identifier=str(cleaner.id))
    headers = {"Authorization": f"Bearer {token}"}

    weekly_payload = [
        {
            "day_of_week": 1,
            "is_active": True,
            "start_hour": 9,
            "end_hour": 17,
        },
        {
            "day_of_week": 5,
            "is_active": True,
            "start_hour": 10,
            "end_hour": 14,
        },
    ]

    upsert_response = await rest_client.post(
        "/api/availability/weekly",
        headers=headers,
        json=weekly_payload,
    )
    assert upsert_response.status_code == HTTP_200_OK
    weekly_data = upsert_response.json()
    monday = next(item for item in weekly_data if item["day_of_week"] == 1)
    friday = next(item for item in weekly_data if item["day_of_week"] == 5)
    assert monday == {
        "day_of_week": 1,
        "day_name": "Monday",
        "is_active": True,
        "start_hour": 9,
        "end_hour": 17,
    }
    assert friday == {
        "day_of_week": 5,
        "day_name": "Friday",
        "is_active": True,
        "start_hour": 10,
        "end_hour": 14,
    }

    get_weekly_response = await rest_client.get(
        "/api/availability/weekly",
        headers=headers,
    )
    assert get_weekly_response.status_code == HTTP_200_OK
    assert len(get_weekly_response.json()) == 7

    display_response = await rest_client.get(
        (
            f"/api/availability/display/{cleaner_profile_id}"
            "?start_date=2026-03-09&end_date=2026-03-15"
        ),
        headers=headers,
    )
    assert display_response.status_code == HTTP_200_OK
    display_data = display_response.json()
    assert display_data["cleaner_id"] == cleaner_profile_id
    monday_schedule = next(
        item for item in display_data["schedule"] if item["date"] == "2026-03-09"
    )
    assert monday_schedule == {
        "date": "2026-03-09",
        "day_name": "Monday",
        "is_working": True,
        "source": "weekly",
        "start_hour": 9,
        "end_hour": 17,
        "slots": [
            {"hour": 9, "label": "9:00 AM"},
            {"hour": 10, "label": "10:00 AM"},
            {"hour": 11, "label": "11:00 AM"},
            {"hour": 12, "label": "12:00 PM"},
            {"hour": 13, "label": "1:00 PM"},
            {"hour": 14, "label": "2:00 PM"},
            {"hour": 15, "label": "3:00 PM"},
            {"hour": 16, "label": "4:00 PM"},
        ],
    }


async def test_override_replaces_weekly_schedule_until_deleted(
    rest_client: AsyncTestClient,
    create_user,
) -> None:
    cleaner = await create_user(
        email="cleaner-override@example.com",
        user_type=UserType.CLEANER,
    )
    assert cleaner.cleaner_profile is not None
    cleaner_profile_id = cleaner.cleaner_profile.id
    token = jwt_auth.create_token(identifier=str(cleaner.id))
    headers = {"Authorization": f"Bearer {token}"}

    await rest_client.post(
        "/api/availability/weekly",
        headers=headers,
        json=[
            {
                "day_of_week": 1,
                "is_active": True,
                "start_hour": 9,
                "end_hour": 17,
            }
        ],
    )

    override_response = await rest_client.post(
        "/api/availability/override",
        headers=headers,
        json={
            "date": "2026-03-09",
            "is_working": False,
        },
    )
    assert override_response.status_code == HTTP_200_OK
    override_data = override_response.json()
    assert override_data == {
        "id": override_data["id"],
        "date": "2026-03-09",
        "day_name": "Monday",
        "is_working": False,
        "start_hour": None,
        "end_hour": None,
    }

    check_response = await rest_client.get(
        f"/api/availability/check?cleaner_id={cleaner_profile_id}&date=2026-03-09",
        headers=headers,
    )
    assert check_response.status_code == HTTP_200_OK
    assert check_response.json() == {
        "cleaner_id": cleaner_profile_id,
        "date": "2026-03-09",
        "day_name": "Monday",
        "is_working": False,
        "source": "override",
        "start_hour": None,
        "end_hour": None,
        "slots": [],
    }

    delete_response = await rest_client.delete(
        f"/api/availability/override/{override_data['id']}",
        headers=headers,
    )
    assert delete_response.status_code == HTTP_200_OK
    assert delete_response.json() == {"deleted": True}

    weekly_check_response = await rest_client.get(
        f"/api/availability/check?cleaner_id={cleaner_profile_id}&date=2026-03-09",
        headers=headers,
    )
    assert weekly_check_response.status_code == HTTP_200_OK
    assert weekly_check_response.json() == {
        "cleaner_id": cleaner_profile_id,
        "date": "2026-03-09",
        "day_name": "Monday",
        "is_working": True,
        "source": "weekly",
        "start_hour": 9,
        "end_hour": 17,
        "slots": [
            {"hour": 9, "label": "9:00 AM"},
            {"hour": 10, "label": "10:00 AM"},
            {"hour": 11, "label": "11:00 AM"},
            {"hour": 12, "label": "12:00 PM"},
            {"hour": 13, "label": "1:00 PM"},
            {"hour": 14, "label": "2:00 PM"},
            {"hour": 15, "label": "3:00 PM"},
            {"hour": 16, "label": "4:00 PM"},
        ],
    }


async def test_non_cleaner_cannot_manage_availability(
    rest_client: AsyncTestClient,
    user: UserModel,
) -> None:
    token = jwt_auth.create_token(identifier=str(user.id))
    response = await rest_client.get(
        "/api/availability/weekly",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == HTTP_403_FORBIDDEN
    assert response.json()["detail"] == (
        "Availability is only available for cleaner accounts."
    )
    assert response.json()["status_code"] == HTTP_403_FORBIDDEN


async def test_override_list_rejects_invalid_date_range(
    rest_client: AsyncTestClient,
    create_user,
) -> None:
    cleaner = await create_user(
        email="cleaner-invalid-range@example.com",
        user_type=UserType.CLEANER,
    )
    token = jwt_auth.create_token(identifier=str(cleaner.id))
    response = await rest_client.get(
        "/api/availability/override?start_date=2026-03-10&end_date=2026-03-09",
        headers={"Authorization": f"Bearer {token}"},
    )

    assert response.status_code == HTTP_400_BAD_REQUEST
    assert response.json()["detail"] == (
        "end_date must be on or after start_date. "
        "Received start_date=2026-03-10, end_date=2026-03-09."
    )
