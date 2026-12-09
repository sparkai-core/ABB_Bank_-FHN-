"""Ensure the admin account exists with a known bootstrap password."""

from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.config import get_settings
from app.db import get_supabase


def main():
    settings = get_settings()
    sb = get_supabase()
    email = settings.admin_bootstrap_email.lower()
    password = settings.admin_bootstrap_password
    existing = sb.table("profiles").select("id").eq("email", email).limit(1).execute().data
    if existing:
        user_id = existing[0]["id"]
        sb.auth.admin.update_user_by_id(user_id, {"password": password})
        sb.table("profiles").update({
            "name": settings.admin_bootstrap_name,
            "role": "admin",
            "status": "active",
            "must_reset": True,
        }).eq("id", user_id).execute()
        print(f"Updated admin {email} (must reset on next login)")
        return
    created = sb.auth.admin.create_user({
        "email": email,
        "password": password,
        "email_confirm": True,
        "user_metadata": {"name": settings.admin_bootstrap_name},
    })
    sb.table("profiles").upsert({
        "id": created.user.id,
        "email": email,
        "name": settings.admin_bootstrap_name,
        "role": "admin",
        "status": "active",
        "must_reset": True,
    }).execute()
    print(f"Created admin {email}")


if __name__ == "__main__":
    main()
