"""Build a standalone keyboard drill without packaging the SLIP-0039 dictionary."""
import json
from pathlib import Path
from ikdrill import PROMPTS, match

here = Path(__file__).resolve().parent
root = here.parents[1]
web = root / "apps/web"
output = root / "dist/recovery-demo.html"
prompts = [(word, next(n for n in range(1, len(word)+1) if match(word[:n]) == word))
           for word in PROMPTS]
assert len(prompts) == 66 and all(word.isalpha() and word.isascii() for word, _ in prompts)

if __name__ == "__main__":
    import sys
    data = "const prompts = " + json.dumps(prompts) + "\n"
    if "--web" in sys.argv:
        (web / "practice-prompts.js").write_text(data)
        sys.exit()
    output.parent.mkdir(exist_ok=True)
    html = (web / "practice.html").read_text()
    html = html.replace("style-src 'self'; script-src 'self'; img-src 'self';",
                        "style-src 'unsafe-inline'; script-src 'unsafe-inline';")
    for css in ("theme.css", "practice.css"):
        html = html.replace(f'<link rel="stylesheet" href="{css}">', '<style>'+ (web / css).read_text()+'</style>')
    html = html.replace('<img src="mark-primary.svg" width="26" height="26" alt="">',
                        (web / "mark-primary.svg").read_text().replace('<svg ', '<svg width="26" height="26" '))
    html = html.replace('<a href="./">Back to signer</a>', '')
    html = html.replace('<script src="practice-prompts.js"></script>', '<script>'+data+'</script>')
    html = html.replace('<script src="practice.js"></script>', '<script>'+(web / "practice.js").read_text()+'</script>')
    output.write_text(html)
    print(output.resolve())
