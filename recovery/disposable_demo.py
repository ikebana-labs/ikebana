"""Local demo for two manually entered cards from the disposable Testnet trial only."""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from shamir_mnemonic.share import Share
from shamir_mnemonic.wordlist import WORDLIST
from test_devices import restore

prefixes = {word[:4]: word for word in WORDLIST}


def checked_card(codes):
    if len(codes) != 33:
        raise ValueError
    text = ' '.join(prefixes[code] for code in codes)
    s = Share.from_mnemonic(text)
    if not (s.extendable and s.iteration_exponent == 1 and s.group_index == 0 and
            s.group_threshold == s.group_count == 1 and s.member_threshold == 2 and
            s.index in range(3) and len(s.value) == 32):
        raise ValueError
    return text, s.identifier, s.index


def recover(first, second):
    a, b = checked_card(first), checked_card(second)
    if a[1] != b[1] or a[2] == b[2]:
        raise ValueError
    _, address = restore([a[0], b[0]], 0, 1)
    if len(address) != 95 or not address.startswith('tutest1'):
        raise ValueError
    return address


def run():
    import tkinter as tk
    root = tk.Tk()
    root.title('Ikebana  ·  Offline demo')
    root.configure(bg='#faf9f4', padx=32, pady=28)
    root.resizable(False, False)
    # Do not send exception text, entered data or tracebacks to logs.
    root.report_callback_exception = lambda *_: root.destroy()
    def label(text, size=15, color='#12392c'):
        item = tk.Label(root, text=text, fg=color, bg='#faf9f4',
                        font=('Helvetica', size), justify='center')
        item.pack(pady=7)
        return item
    label('DISPOSABLE TESTNET ONLY   /   NEVER FUND', 14, '#943918')
    label('This Mac will reconstruct the seed. Only use new cards from this trial.\nNever enter a backup from an existing wallet.', 15)
    title = label('Restore on demo device', 24)
    status = label('Type the first four letters of each word and press Return.')
    code = label('', 26)
    code.configure(font=('Menlo', 22))
    hint = label('Backspace deletes   ·   Left goes back   ·   Esc exits', 14)
    label('No saving or clipboard. Closes after five minutes idle.', 13)
    codes = []
    current = ''
    timer = None

    def refresh():
        nonlocal timer
        if timer is not None:
            root.after_cancel(timer)
        timer = root.after(300000, root.destroy)

    def draw():
        title.configure(text=f'Card {len(codes)//33+1} of 2    ·    Word {len(codes)%33+1:02} of 33')
        code.configure(text='● ' * len(current) + '○ ' * (4-len(current)))

    def press(event):
        nonlocal current
        key = event.keysym
        refresh()
        if key == 'Escape':
            root.destroy()
            return
        if key == 'Left' and codes:
            codes.pop()
            current = ''
        elif key == 'BackSpace':
            current = current[:-1]
        elif key in ('Return', 'KP_Enter', 'space'):
            if current not in prefixes:
                status.configure(text='Unknown prefix. Retype this word.')
                current = ''
                draw()
                return
            codes.append(current)
            current = ''
            status.configure(text='Press Return after each four-letter prefix.')
            if len(codes) in (33,66):
                try:
                    checked_card(codes[-33:])
                except Exception:
                    del codes[-33:]
                    status.configure(text='Card check failed. Start this card again.')
                else:
                    if len(codes) == 33:
                        status.configure(text='First card valid. Enter a different card from this set.')
                    else:
                        try:
                            address = recover(codes[:33], codes[33:])
                        except Exception:
                            del codes[33:]
                            status.configure(text='Pair rejected. Check the set and retry card 2.')
                        else:
                            codes.clear()
                            root.unbind('<KeyPress>')
                            root.bind('<Escape>', lambda _: root.destroy())
                            title.configure(text='Recovered Testnet address')
                            status.configure(text='Compare all four lines with the physical Wedgie.')
                            code.configure(text='\n'.join(address[i:i+24] for i in range(0,95,24)))
                            hint.configure(text='Esc closes the demo')
                            return
        elif len(event.char)==1 and event.char.isascii() and event.char.isalpha() and len(current)<4:
            current += event.char.lower()
        draw()

    root.bind('<KeyPress>', press)
    draw()
    refresh()
    root.lift()
    root.focus_force()
    root.mainloop()


if __name__ == '__main__':
    run()
