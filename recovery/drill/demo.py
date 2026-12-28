"""Build a standalone keyboard drill without packaging the SLIP-0039 dictionary."""
import json
from pathlib import Path
from ikdrill import PROMPTS, match

here = Path(__file__).resolve().parent
root = here.parents[1]
web = root / "apps/web"
output = root / "dist/recovery-demo.html"
output.parent.mkdir(exist_ok=True)
prompts = [(word, next(n for n in range(1, len(word)+1) if match(word[:n]) == word))
           for word in PROMPTS]
assert len(prompts) == 66 and all(word.isalpha() and word.isascii() for word, _ in prompts)
html = (here / "demo.html.in").read_text()
html = html.replace("@theme@", (web / "theme.css").read_text())
html = html.replace("@mark@", (web / "mark-primary.svg").read_text())
output.write_text(html.replace("@prompts@", json.dumps(prompts)))
print(output.resolve())
