"""Direct Postgres access when DATABASE_URL is set and no service-role key is configured.

The API still checks roles in Python. The connection is the database owner, so RLS is bypassed
the same way the service-role key would.
"""

from __future__ import annotations

import re
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
import queue
from uuid import UUID

from psycopg.types.json import Json

from app.config import get_settings

_IDENT = re.compile(r"^[a-z_][a-z0-9_]*$")
_TABLES = {
    "profiles",
    "estimates",
    "estimate_lines",
    "reference_prices",
    "audit_logs",
    "app_settings",
    "files",
    "file_blobs",
}
_JSON_COLS = {"decision", "reading", "detail", "value", "user_metadata", "raw_user_meta_data", "raw_app_meta_data", "identity_data"}


def _ident(name: str) -> str:
    if not _IDENT.match(name or ""):
        raise ValueError(f"Invalid identifier: {name}")
    return name


def _adapt(column: str, value):
    if isinstance(value, str) and value == "now()":
        return None, "now()"
    if column in _JSON_COLS and isinstance(value, (dict, list)):
        return Json(value), "%s"
    return value, "%s"


def _clean(value):
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, memoryview):
        return bytes(value)
    if isinstance(value, dict):
        return {k: _clean(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_clean(v) for v in value]
    return value


def _rows(cur) -> list[dict]:
    return [{k: _clean(v) for k, v in row.items()} for row in cur.fetchall()]


_POOL_SIZE = 4
_pool: queue.LifoQueue = queue.LifoQueue(maxsize=_POOL_SIZE)


def _new_conn():
    import psycopg
    from psycopg.rows import dict_row

    return psycopg.connect(
        get_settings().database_url,
        row_factory=dict_row,
        connect_timeout=15,
        keepalives=1,
        keepalives_idle=30,
        keepalives_interval=10,
        keepalives_count=3,
    )


@contextmanager
def connect():
    conn = None
    try:
        while True:
            try:
                cand = _pool.get_nowait()
            except queue.Empty:
                break
            if not cand.closed and not cand.broken:
                conn = cand
                break
            try:
                cand.close()
            except Exception:
                pass
        if conn is None:
            conn = _new_conn()
        yield conn
    except Exception:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                pass
            if conn.closed or conn.broken:
                try:
                    conn.close()
                except Exception:
                    pass
                conn = None
        raise
    finally:
        if conn is not None:
            if conn.closed or conn.broken:
                try:
                    conn.close()
                except Exception:
                    pass
            else:
                try:
                    _pool.put_nowait(conn)
                except queue.Full:
                    try:
                        conn.close()
                    except Exception:
                        pass


def close_pool() -> None:
    while True:
        try:
            conn = _pool.get_nowait()
        except queue.Empty:
            break
        try:
            conn.close()
        except Exception:
            pass


def _run_with_retry(fn):
    import psycopg

    for attempt in range(2):
        try:
            with connect() as conn:
                return fn(conn)
        except (psycopg.OperationalError, psycopg.InterfaceError):
            if attempt == 1:
                raise


def _where(filters: dict) -> tuple[str, list]:
    clauses = []
    args = []
    for key, raw in filters.items():
        if key in {"select", "order", "limit"}:
            continue
        text = str(raw)
        if text.startswith("eq."):
            value: object = text[3:]
            if value == "true":
                value = True
            elif value == "false":
                value = False
            clauses.append(f"{_ident(key)} = %s")
            args.append(value)
        elif text.startswith("in.(") and text.endswith(")"):
            inner = text[4:-1].strip()
            items = [item.strip().strip('"') for item in inner.split(",") if item.strip()]
            if not items:
                clauses.append("false")
            else:
                clauses.append(f"{_ident(key)} = any(%s)")
                args.append(items)
        else:
            raise ValueError(f"Unsupported filter {key}")
    return (" where " + " and ".join(clauses)) if clauses else "", args


def select(table: str, params: dict | None = None) -> list[dict]:
    params = dict(params or {})
    cols = params.get("select") or "*"
    if cols != "*":
        cols = ", ".join(_ident(part.strip()) for part in cols.split(",") if part.strip())
    sql = f"select {cols} from public.{_ident(table)}"
    where, args = _where(params)
    sql += where
    order = params.get("order")
    if order:
        parts = str(order).split(".")
        column = _ident(parts[0])
        direction = "desc" if len(parts) > 1 and parts[1].lower() == "desc" else "asc"
        sql += f" order by {column} {direction}"
    if params.get("limit"):
        sql += " limit %s"
        args.append(int(params["limit"]))

    def _exec(conn):
        with conn.cursor() as cur:
            cur.execute(sql, args)
            return _rows(cur)

    return _run_with_retry(_exec)


def insert(table: str, rows: dict | list, returning: bool = True) -> list[dict]:
    payload = rows if isinstance(rows, list) else [rows]
    if not payload:
        return []
    table_name = _ident(table)
    columns = [_ident(col) for col in payload[0].keys()]
    # Postgres allows at most 65535 parameters in one statement.
    width = max(len(columns), 1)
    chunk_size = max(1, min(len(payload), 50000 // width))

    def _chunk_sql(chunk):
        values_sql = []
        args = []
        for row in chunk:
            placeholders = []
            for col in columns:
                adapted, token = _adapt(col, row.get(col))
                placeholders.append(token)
                if token == "%s":
                    args.append(adapted)
            values_sql.append("(" + ", ".join(placeholders) + ")")
        sql = f"insert into public.{table_name} ({', '.join(columns)}) values {', '.join(values_sql)}"
        if returning:
            sql += " returning *"
        return sql, args

    def _exec(conn):
        out = []
        with conn.cursor() as cur:
            for start in range(0, len(payload), chunk_size):
                sql, args = _chunk_sql(payload[start:start + chunk_size])
                cur.execute(sql, args)
                if returning:
                    out.extend(_rows(cur))
        conn.commit()
        return out

    return _run_with_retry(_exec)


def update(table: str, filters: dict, patch: dict, returning: bool = True) -> list[dict]:
    sets = []
    args = []
    for col, value in patch.items():
        adapted, token = _adapt(col, value)
        sets.append(f"{_ident(col)} = {token}")
        if token == "%s":
            args.append(adapted)
    where, where_args = _where(filters)
    sql = f"update public.{_ident(table)} set {', '.join(sets)}{where}"
    if returning:
        sql += " returning *"

    def _exec(conn):
        with conn.cursor() as cur:
            cur.execute(sql, args + where_args)
            out = _rows(cur) if returning else []
        conn.commit()
        return out

    return _run_with_retry(_exec)


def delete(table: str, filters: dict) -> None:
    where, args = _where(filters)
    if not where:
        raise ValueError("Refusing to delete without a filter")

    def _exec(conn):
        with conn.cursor() as cur:
            cur.execute(f"delete from public.{_ident(table)}{where}", args)
        conn.commit()

    _run_with_retry(_exec)


def save_blob(path: str, data: bytes, content_type: str) -> str:
    def _exec(conn):
        with conn.cursor() as cur:
            cur.execute(
                """
                insert into public.file_blobs (path, content, content_type)
                values (%s, %s, %s)
                on conflict (path) do update set content = excluded.content, content_type = excluded.content_type
                """,
                (path, data, content_type or "application/octet-stream"),
            )
        conn.commit()
        return path

    return _run_with_retry(_exec)


def load_blob(path: str) -> bytes:
    def _exec(conn):
        with conn.cursor() as cur:
            cur.execute("select content from public.file_blobs where path = %s", (path,))
            return cur.fetchone()

    row = _run_with_retry(_exec)
    if not row:
        raise FileNotFoundError(path)
    content = row["content"]
    return bytes(content) if not isinstance(content, bytes) else content


def set_password(user_id: str, password: str) -> None:
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "update auth.users set encrypted_password = crypt(%s, gen_salt('bf')), updated_at = now() where id = %s",
                (password, user_id),
            )
        conn.commit()


def ensure_known_profiles() -> int:
    """Give a profile to auth users who already uploaded a file or were created by an admin."""
    where = """
        from auth.users u
        where u.email is not null
          and not exists (select 1 from public.profiles p where p.id = u.id)
          and not exists (
            select 1 from public.audit_logs d
            where d.action = 'user.delete' and d.entity_id = u.id::text
          )
          and (
            exists (select 1 from public.estimates e where e.created_by::text = u.id::text)
            or exists (
              select 1 from public.audit_logs a
              where a.action = 'user.create' and a.entity_id = u.id::text
            )
            or exists (
              select 1 from public.audit_logs a
              where a.action = 'user.create'
                and lower(coalesce(a.detail->>'email', '')) = lower(u.email)
            )
          )
    """
    role_sql = """
               case
                 when (
                   select a.detail->>'role'
                   from public.audit_logs a
                   where a.action = 'user.create'
                     and (a.entity_id = u.id::text or lower(coalesce(a.detail->>'email', '')) = lower(u.email))
                   order by a.at desc
                   limit 1
                 ) in ('admin', 'analyst', 'viewer')
                 then (
                   select a.detail->>'role'
                   from public.audit_logs a
                   where a.action = 'user.create'
                     and (a.entity_id = u.id::text or lower(coalesce(a.detail->>'email', '')) = lower(u.email))
                   order by a.at desc
                   limit 1
                 )
                 else 'analyst'
               end
    """
    name_sql = "coalesce(nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1))"
    statements = [
        f"""
        insert into public.profiles (id, email, name, role, status, must_reset, created_by)
        select u.id, u.email, {name_sql}, {role_sql}, 'active', true,
               (select id from public.profiles where role = 'admin' order by created_at limit 1)
        {where}
        on conflict (id) do nothing
        """,
        f"""
        insert into public.profiles (id, email, name, role, status, must_reset)
        select u.id, u.email, {name_sql}, {role_sql}, 'active', true
        {where}
        on conflict (id) do nothing
        """,
        """
        insert into public.profiles (id, email, name, role, status, must_reset)
        select u.id,
               u.email,
               coalesce(nullif(u.raw_user_meta_data->>'name', ''), split_part(u.email, '@', 1)),
               'analyst',
               'active',
               true
        from auth.users u
        where u.email is not null
          and not exists (select 1 from public.profiles p where p.id = u.id)
          and not exists (
            select 1 from public.audit_logs d
            where d.action = 'user.delete' and d.entity_id = u.id::text
          )
          and (
            exists (select 1 from public.estimates e where e.created_by::text = u.id::text)
            or exists (
              select 1 from public.audit_logs a
              where a.action = 'user.create' and a.entity_id = u.id::text
            )
          )
        on conflict (id) do nothing
        """,
    ]
    last_error = None
    for sql in statements:
        try:
            with connect() as conn:
                with conn.cursor() as cur:
                    cur.execute(sql)
                    count = cur.rowcount
                conn.commit()
            return count
        except Exception as exc:
            last_error = exc
    if last_error:
        raise last_error
    return 0


def restore_audited_logins() -> list[dict]:
    """Recreate an admin-created login when the audit row remains and the auth user does not."""
    import json
    import secrets

    created: list[dict] = []
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                select distinct on (entity_id) entity_id, detail
                from public.audit_logs
                where action = 'user.create' and coalesce(entity_id, '') <> ''
                  and not exists (
                    select 1 from public.audit_logs d
                    where d.action = 'user.delete' and d.entity_id = audit_logs.entity_id
                  )
                order by entity_id, at desc
                """
            )
            audits = cur.fetchall()
            cur.execute("select id from public.profiles where role = 'admin' order by created_at limit 1")
            admin = cur.fetchone()
            admin_id = admin["id"] if admin else None
        for row in audits:
            uid = str(row["entity_id"])
            try:
                UUID(uid)
            except ValueError:
                continue
            detail = row["detail"] or {}
            if isinstance(detail, str):
                try:
                    detail = json.loads(detail)
                except json.JSONDecodeError:
                    detail = {}
            if not isinstance(detail, dict):
                continue
            email = str(detail.get("email") or "").strip().lower()
            if "@" not in email:
                continue
            role = detail.get("role") if detail.get("role") in ("admin", "analyst", "viewer") else "analyst"
            name = str(detail.get("name") or email.split("@", 1)[0])[:120]
            password = "Kapital-" + secrets.token_urlsafe(6)
            with conn.cursor() as cur:
                cur.execute(
                    "select 1 from public.profiles where id = %s::uuid or lower(email) = lower(%s)",
                    (uid, email),
                )
                if cur.fetchone():
                    continue
                cur.execute(
                    "select id from auth.users where id = %s::uuid or lower(email) = lower(%s)",
                    (uid, email),
                )
                if cur.fetchone():
                    continue
                cur.execute("SAVEPOINT restore_login")
                try:
                    cur.execute(
                        """
                        insert into auth.users (
                          instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change
                        ) values (
                          '00000000-0000-0000-0000-000000000000', %s::uuid, 'authenticated', 'authenticated',
                          %s, crypt(%s, gen_salt('bf')), now(),
                          '{"provider":"email","providers":["email"]}'::jsonb, %s::jsonb, now(), now(),
                          '', '', '', ''
                        )
                        """,
                        (uid, email, password, Json({"name": name})),
                    )
                    cur.execute(
                        """
                        insert into auth.identities (
                          id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
                        ) values (
                          gen_random_uuid(), %s::uuid, %s::jsonb, 'email', %s, now(), now(), now()
                        )
                        """,
                        (uid, Json({"sub": uid, "email": email}), uid),
                    )
                    try:
                        cur.execute("SAVEPOINT restore_profile")
                        cur.execute(
                            """
                            insert into public.profiles (id, email, name, role, status, must_reset, created_by)
                            values (%s::uuid, %s, %s, %s, 'active', true, %s)
                            """,
                            (uid, email, name, role, admin_id),
                        )
                        cur.execute("RELEASE SAVEPOINT restore_profile")
                    except Exception:
                        cur.execute("ROLLBACK TO SAVEPOINT restore_profile")
                        cur.execute(
                            """
                            insert into public.profiles (id, email, name, role, status, must_reset)
                            values (%s::uuid, %s, %s, %s, 'active', true)
                            """,
                            (uid, email, name, role),
                        )
                    cur.execute("RELEASE SAVEPOINT restore_login")
                except Exception:
                    cur.execute("ROLLBACK TO SAVEPOINT restore_login")
                    continue
            created.append({"email": email, "name": name, "role": role, "temp_password": password})
        conn.commit()
    return created


def purge_removed_files() -> None:
    """Drop line rows and stored originals whose estimate is already gone."""
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                delete from public.estimate_lines l
                where not exists (select 1 from public.estimates e where e.id = l.estimate_id)
                """
            )
            cur.execute("SAVEPOINT leftover_files")
            try:
                cur.execute(
                    """
                    delete from public.files f
                    where not exists (select 1 from public.estimates e where e.id = f.estimate_id)
                    """
                )
                cur.execute("RELEASE SAVEPOINT leftover_files")
            except Exception:
                cur.execute("ROLLBACK TO SAVEPOINT leftover_files")
            cur.execute("SAVEPOINT leftover_blobs")
            try:
                cur.execute(
                    """
                    delete from public.file_blobs b
                    where split_part(b.path, '/', 1) <> ''
                      and not exists (
                        select 1 from public.estimates e
                        where e.id::text = split_part(b.path, '/', 1)
                      )
                    """
                )
                cur.execute("RELEASE SAVEPOINT leftover_blobs")
            except Exception:
                cur.execute("ROLLBACK TO SAVEPOINT leftover_blobs")
        conn.commit()


def delete_login(user_id: str, actor_id: str, actor_email: str) -> str | None:
    """Remove a login and its profile. Returns the email, or None when the account is already gone."""
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute("select email, role from public.profiles where id = %s::uuid", (user_id,))
            profile = cur.fetchone()
            cur.execute("select email from auth.users where id = %s::uuid", (user_id,))
            auth = cur.fetchone()
            if not profile and not auth:
                return None
            email = (profile or auth)["email"]
            role = profile["role"] if profile else ""
            if role == "admin":
                cur.execute(
                    "select count(*) as n from public.profiles where role = 'admin' and id <> %s::uuid",
                    (user_id,),
                )
                if cur.fetchone()["n"] == 0:
                    raise ValueError("last-admin")
            cur.execute(
                "select id from public.profiles where role = 'admin' and id <> %s::uuid order by created_at limit 1",
                (user_id,),
            )
            keeper = cur.fetchone()
            if keeper:
                cur.execute("SAVEPOINT reassign")
                try:
                    cur.execute(
                        "update public.estimates set created_by = %s where created_by = %s::uuid",
                        (keeper["id"], user_id),
                    )
                    cur.execute(
                        "update public.profiles set created_by = %s where created_by = %s::uuid",
                        (keeper["id"], user_id),
                    )
                    cur.execute("RELEASE SAVEPOINT reassign")
                except Exception:
                    cur.execute("ROLLBACK TO SAVEPOINT reassign")
            cur.execute(
                """
                insert into public.audit_logs (actor, actor_email, action, entity, entity_id, detail)
                values (%s, %s, 'user.delete', 'profile', %s, %s)
                """,
                (actor_id, actor_email, user_id, Json({"email": email})),
            )
            for table in ("sessions", "refresh_tokens", "mfa_factors", "one_time_tokens", "identities"):
                cur.execute("SAVEPOINT extra")
                try:
                    cur.execute(f"delete from auth.{table} where user_id = %s::uuid", (user_id,))
                    cur.execute("RELEASE SAVEPOINT extra")
                except Exception:
                    cur.execute("ROLLBACK TO SAVEPOINT extra")
            cur.execute("delete from public.profiles where id = %s::uuid", (user_id,))
            cur.execute("delete from auth.users where id = %s::uuid", (user_id,))
        conn.commit()
    return email


def create_auth_user(email: str, password: str, metadata: dict | None = None) -> dict:
    meta = metadata or {}
    with connect() as conn:
        with conn.cursor() as cur:
            cur.execute("select id from auth.users where lower(email) = lower(%s)", (email,))
            existing = cur.fetchone()
            if existing:
                raise ValueError("exists")
            cur.execute(
                """
                insert into auth.users (
                  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                  confirmation_token, recovery_token, email_change_token_new, email_change
                ) values (
                  '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
                  %s, crypt(%s, gen_salt('bf')), now(),
                  '{"provider":"email","providers":["email"]}'::jsonb, %s::jsonb, now(), now(),
                  '', '', '', ''
                )
                returning id, email
                """,
                (email, password, Json(meta)),
            )
            user = cur.fetchone()
            cur.execute(
                """
                insert into auth.identities (
                  id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
                ) values (
                  gen_random_uuid(), %s, %s::jsonb, 'email', %s, now(), now(), now()
                )
                """,
                (user["id"], Json({"sub": str(user["id"]), "email": email}), str(user["id"])),
            )
        conn.commit()
    return {"id": str(user["id"]), "email": user["email"]}
