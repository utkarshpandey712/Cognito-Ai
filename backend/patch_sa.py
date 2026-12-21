from pathlib import Path

targets = [
    Path(r"C:\venvs\cognito-venv\Lib\site-packages\sqlalchemy\engine\processors.py"),
    Path(r"C:\venvs\cognito-venv\Lib\site-packages\sqlalchemy\engine\util.py"),
]

for p in targets:
    if not p.exists():
        continue
    lines = p.read_text(encoding="utf-8").splitlines(keepends=True)
    out = []
    skip_until_paren = False

    for line in lines:
        stripped = line.lstrip()
        if skip_until_paren:
            out.append("# " + line)
            if ")" in stripped:
                skip_until_paren = False
            continue

        if "_cy import" in stripped and stripped.startswith("from "):
            out.append("# " + line)
            if "(" in stripped and ")" not in stripped:
                skip_until_paren = True
            continue
        out.append(line)

    patched = "".join(out)

    if p.name == "util.py":
        if "from collections.abc import Mapping, Sequence" not in patched:
            patched += "\nfrom collections.abc import Mapping, Sequence\n"

        if "def _distill_params_20(" not in patched:
            patched += """
def _distill_params_20(params):
    if params is None:
        return []
    if isinstance(params, Mapping):
        return [params]
    if isinstance(params, Sequence) and not isinstance(params, (str, bytes)):
        if len(params) == 0:
            return []
        first = params[0]
        if isinstance(first, Mapping):
            return list(params)
        if isinstance(first, Sequence) and not isinstance(first, (str, bytes)):
            return list(params)
        return [params]
    return [params]
"""

        if "def _distill_raw_params(" not in patched:
            patched += """
def _distill_raw_params(params):
    if params is None:
        return []
    if isinstance(params, Mapping):
        return [params]
    if isinstance(params, Sequence) and not isinstance(params, (str, bytes)):
        return list(params)
    return [params]
"""

    p.write_text(patched, encoding="utf-8")
    print(f"Patched {p.name}")
