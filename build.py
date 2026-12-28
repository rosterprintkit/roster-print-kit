"""Joins src/core.js and src/app.html into one file that opens with a double-click."""
from pathlib import Path
here = Path(__file__).parent
page = (here / "src/app.html").read_text(encoding="utf-8")
assert page.count("/*CORE*/") == 1
out = here / "Roster Print Kit.html"
out.write_text(page.replace("/*CORE*/", (here / "src/core.js").read_text(encoding="utf-8")), encoding="utf-8")
print(out.name, out.stat().st_size, "bytes")
