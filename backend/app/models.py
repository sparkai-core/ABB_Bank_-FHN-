from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field


class LoginBody(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class PasswordResetBody(BaseModel):
    password: str = Field(min_length=8, max_length=128)


class CreateUserBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    role: Literal["admin", "analyst", "viewer"] = "analyst"
    password: str | None = Field(default=None, min_length=8, max_length=128)


class DecisionBody(BaseModel):
    choice: Literal["accept", "query", "reject"]
    note: str = ""


class ConfirmLineBody(BaseModel):
    code: str = Field(min_length=1, max_length=40)


class ManualRateBody(BaseModel):
    rate: float = Field(ge=0)
    reason: str = Field(min_length=1, max_length=500)


class EditLineBody(BaseModel):
    qty: float | None = None
    unit: str | None = None
    contractor_rate: float | None = None


class GapBody(BaseModel):
    required: bool


class ColumnMapBody(BaseModel):
    header_at: int = Field(ge=0)
    header_map: dict[str, int]
    sheet: str | None = None


class SettingsBody(BaseModel):
    value: dict[str, Any]
