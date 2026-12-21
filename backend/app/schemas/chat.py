from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

MODEL_ID = r"^[A-Za-z0-9._:\-]{1,100}$"
ALLOWED_IMAGE_MIME_TYPES = {
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
}


class ChatMessageIn(BaseModel):
    # Clients may only send user/assistant turns. System prompts are server-controlled
    # so a client (or injected content) cannot override the assistant's instructions.
    role: Literal["user", "assistant"]
    content: str = Field(max_length=32_000)


class ChatRequest(BaseModel):
    provider: str = Field(pattern=r"^[a-z]{2,20}$")
    model: str = Field(pattern=MODEL_ID)
    messages: list[ChatMessageIn] = Field(min_length=1, max_length=100)
    conversation_id: UUID | None = None

    # Feature 8: Live Web Research toggle
    web_search: bool = False

    # Feature 6: Extracted PDF text injected from /api/upload-pdf
    pdf_context: str | None = Field(default=None, max_length=50_000)
    pdf_filename: str | None = Field(default=None, max_length=255)

    # Feature 7: Uploaded image payload (raw base64 or data URL)
    image_base64: str | None = Field(default=None, max_length=12_000_000)
    mime_type: str | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def normalize_and_validate(self) -> "ChatRequest":
        if self.pdf_context is not None:
            cleaned_pdf = self.pdf_context.strip()
            self.pdf_context = cleaned_pdf or None

        if self.pdf_filename is not None:
            cleaned_name = self.pdf_filename.strip()
            self.pdf_filename = cleaned_name or None

        cleaned_b64 = self.image_base64.strip() if self.image_base64 else None
        cleaned_mime = self.mime_type.strip().lower() if self.mime_type else None

        self.image_base64 = cleaned_b64 or None
        self.mime_type = cleaned_mime or None

        has_image = bool(self.image_base64)
        has_mime = bool(self.mime_type)

        if has_image != has_mime:
            raise ValueError("Both image_base64 and mime_type are required together.")

        if has_mime and self.mime_type not in ALLOWED_IMAGE_MIME_TYPES:
            raise ValueError(f"Unsupported image mime_type: {self.mime_type}")

        return self
