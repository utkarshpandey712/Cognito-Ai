# Run from the project root in PowerShell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements-dev.txt
pytest -v
Write-Host "`nNext: start the database (docker compose up -d db redis), then 'alembic upgrade head', then 'uvicorn app.main:app --reload --no-access-log'"
