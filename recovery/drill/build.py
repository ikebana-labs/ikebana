"""Build MicroPython artifacts and deterministic public button script for emulator."""
import os
import random
import subprocess
from pathlib import Path
from shamir_mnemonic.wordlist import WORDLIST

os.chdir(Path(__file__).resolve().parent)
cross = '../../.build-tools/micropython-1.29.0/mpy-cross/build/mpy-cross'
cross = os.environ.get('MPY_CROSS', cross)
data = ':'.join(WORDLIST)
prompts = random.Random(66).sample(list(WORDLIST), 66)
Path('ikdrill_words.py').write_text(
    '# Public shamir-mnemonic 0.3.0 dictionary. See WORDLIST-LICENSE.\n'
    + 'DATA = %r\nPROMPTS = %r\n' % (':' + data + ':', tuple(prompts)))
for name in ['ikdrill', 'ikdrill_words']:
    subprocess.run([cross, name + '.py'], check=True)

