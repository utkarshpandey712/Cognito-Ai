import io
from pypdf import PdfReader

MAX_PDF_CHARS = 30_000


def extract_pdf_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    chunks: list[str] = []
    total = 0

    for idx, page in enumerate(reader.pages, start=1):
        text = (page.extract_text() or "").strip()
        if not text:
            continue
        block = f"\n--- Page {idx} ---\n{text}"
        if total + len(block) > MAX_PDF_CHARS:
            chunks.append(block[: MAX_PDF_CHARS - total])
            break
        chunks.append(block)
        total += len(block)

    return "".join(chunks).strip()
