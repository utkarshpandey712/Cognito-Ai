from fastapi import APIRouter, File, HTTPException, UploadFile

from app.services.pdf_service import extract_pdf_text

router = APIRouter(tags=["files"])


@router.post("/upload-pdf")
async def upload_pdf(file: UploadFile = File(...)):
    is_pdf = (file.content_type == "application/pdf") or (
        (file.filename or "").lower().endswith(".pdf")
    )
    if not is_pdf:
        raise HTTPException(status_code=400, detail="Only PDF files are allowed.")

    pdf_bytes = await file.read()
    extracted_text = extract_pdf_text(pdf_bytes)
    if not extracted_text:
        raise HTTPException(
            status_code=422,
            detail="PDF se text nahi nikla (scanned PDF ke liye OCR/vision flow chahiye).",
        )

    return {
        "filename": file.filename or "document.pdf",
        "chars": len(extracted_text),
        "pdf_context": extracted_text,
    }
