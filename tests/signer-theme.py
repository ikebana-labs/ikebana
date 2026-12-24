"""Check the generated view and its direct SPI color without a physical device."""
import json
import runpy
from types import SimpleNamespace
from unittest.mock import Mock, patch
from pathlib import Path

theme = json.loads(Path('apps/shared/theme.json').read_text())
pine = bytes.fromhex(theme['brand']['pine'][1:])
colors = {}
lcd = SimpleNamespace(tint=lambda slot, *rgb: colors.update({slot: bytes(rgb)}))
ui = SimpleNamespace(WHITE=10, INK=1, MUTED=4, GREY=6, RED=13, GREEN=11, GREEN_D=12)
panel = Mock()
panel.fill.side_effect = lambda _: colors.clear()
with patch.dict('sys.modules', lcd=lcd, ui=ui):
    view = runpy.run_path('dist/ikebana-signer-smooth/bonsai_view.py')['View'](panel)
    view.ready()
    assert colors[2] == pine
    view.base()
    assert colors[ui.GREEN_D] == colors[ui.GREEN] == colors[2] == pine
    view.cached_bar.to(0.5)
    row = panel.spi.write.call_args.args[0]
    r, g, b = pine
    pixel = bytes([r & 248 | g >> 5, (g & 28) << 3 | b >> 3])
    assert bytes(row) == pixel * 102
print('Signer home, live text and direct RGB565 progress row match', theme['brand']['pine'])
