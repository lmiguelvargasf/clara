from backend.admin.views.customer_profile import view


def test_customer_profile_admin_view_delete_actions_warn_about_user_deletion() -> None:
    delete_row_action = view._row_actions["delete"]
    delete_action = view._actions["delete"]

    assert (
        delete_row_action["confirmation"]
        == "Delete this customer account? This permanently deletes both the customer "
        "profile and the associated user."
    )
    assert delete_row_action["submit_btn_text"] == "Delete user and profile"
    assert delete_row_action["action_btn_class"] == "btn-danger"
    assert (
        delete_action["confirmation"]
        == "Delete the selected customer accounts? This permanently deletes each "
        "customer profile and its associated user."
    )
    assert delete_action["submit_btn_text"] == "Delete user and profile"
