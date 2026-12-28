"""Drive the generated Signer view with physical-style press/release events."""
import runpy
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path("recovery/drill").resolve()))
from test_drill import app, sequence

ticks = SimpleNamespace(ticks_ms=lambda: 1, ticks_diff=lambda a,b: a-b,
                        ticks_add=lambda a,b: a+b, sleep_ms=lambda ms: None)
ui = SimpleNamespace(WHITE=10, INK=1, MUTED=4, GREY=6, RED=13, GREEN=11, GREEN_D=12)
panel = Mock()
events = [None]
for word in app.PROMPTS:
    for n in sequence(word):
        events.extend([app.KEYS[int(n)], None])
events.append("Y")
keys = Mock()
def pressed():
    key = events.pop(0)
    keys.held.side_effect = lambda name: name == key
    return [key] if key else []

keys.pressed.side_effect = pressed
with patch.dict('sys.modules', lcd=Mock(), slot=Mock(), ui=ui, time=ticks):
    mod = runpy.run_path('dist/ikebana-signer-smooth/bonsai_view.py')
    mod['practice'](panel, keys)
labels = [c.args[0] for c in panel.center_text.call_args_list]
assert "66 words" in labels and not events
assert "Keep typing" not in labels and "Try again" not in labels
assert all("Copy "+word in labels for word in app.PROMPTS)
print("Generated signer view passed all 66 public prompts and exited to home")
