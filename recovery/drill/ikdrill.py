"""Physical A-Z typing practice only. No share storage, recovery or chip calls."""
import time
from ikdrill_words import DATA, PROMPTS

KEYS = ('up','right','down','left','A','B','X','Y','press')
ABC = 'abcdefghijklmnopqrstuvwxyz'


def move(pos, key):
    row, col = divmod(pos, 7)
    if key in ('left','right'):
        return row*7 + (col + (1 if key == 'right' else -1)) % (5 if row==3 else 7)
    return col + 7*((row + (1 if key == 'down' else -1)) % (3 if col>=5 else 4))


def match(prefix):
    if not prefix:
        return ''
    tag = ':' + prefix
    pos = DATA.find(tag)
    if pos < 0:
        return None
    end = DATA.find(':', pos+1)
    if DATA.find(tag, end) >= 0:
        return ''
    return DATA[pos+1:end]


def duration(ms):
    return '%d:%02d.%d' % (ms // 60000, ms // 1000 % 60, ms // 100 % 10)


class Drill:
    def __init__(self):
        self.index = -1
        self.prefix = self.word = self.note = ''
        self.actions = self.errors = self.undos = self.cursor = 0
        self.cancel = self.stopped = False
        self.split = self.total = 0
        self.last_second = -1

    def key(self, key, now):
        if self.stopped or self.index in (-1, 66):
            if key == 'A':
                self.__init__()
                self.index = 0
                self.start = now
            return
        if self.cancel:
            if key == 'Y':
                self.stopped = True
                self.cancel = False
                self.prefix = self.word = self.note = ''
                self.total = time.ticks_diff(self.cancel_at, self.start)
            elif key == 'A':
                self.cancel = False
            return
        if key == 'Y':
            self.cancel_at = now
            self.cancel = True
            return
        if key == 'B':
            return
        self.actions += 1
        self.note = ''
        if key in KEYS[:4]:
            self.cursor = move(self.cursor,key)
            return
        if key == 'X':
            self.undos += 1
            self.prefix = self.prefix[:-1]
            self.word = match(self.prefix)
            return
        if key == 'press':
            prefix = self.prefix + ABC[self.cursor]
            word = match(prefix)
            if word is not None:
                self.prefix, self.word = prefix, word
                return
            self.note = 'No match'
        elif not self.word:
            self.note = 'Keep typing'
        elif self.word != PROMPTS[self.index]:
            self.note = 'Wrong word'
        else:
            self.index += 1
            self.prefix = self.word = ''
            self.cursor = 0
            if self.index == 33:
                self.split = time.ticks_diff(now, self.start)
            if self.index == 66:
                self.total = time.ticks_diff(now, self.start)
            return
        self.errors += 1


def tile(d, i, selected):
    from ui import INK, WHITE, GREEN_D
    x, y = 8 + 32*(i%7), 75 + 29*(i//7)
    bg, fg = (GREEN_D, WHITE) if selected else (WHITE, INK)
    d.fill_rect(x,y,30,27,bg)
    d.big_text(ABC[i].upper(),x+7,y+5,fg)


def clock(d, s, now, force=False):
    # The last row has two empty cells after Z.
    from ui import INK, MUTED, WHITE
    seconds = time.ticks_diff(now, s.start)//1000
    if not force and seconds == s.last_second:
        return
    s.last_second = seconds
    d.fill_rect(168,162,72,28,WHITE)
    d.text('%d:%02d' % (seconds//60, seconds%60),170,164,INK)
    if s.index:
        left = seconds * (66-s.index) // s.index
        d.text('~%d:%02d' % (left//60,left%60),170,178,MUTED)
    if not force:
        d.show_rect(168,162,72,28)


def draw(d, s, old=None):
    from ui import INK, WHITE, GREEN_D, RED, MUTED
    center = d.center_text
    if old is not None:
        for i in (old, s.cursor):
            tile(d,i,i==s.cursor)
            d.show_rect(8+32*(i%7),75+29*(i//7),30,27)
        return
    d.fill(WHITE)
    if s.cancel:
        center('Cancel run?', 53, RED, 2)
        center('Show partial results', 96, INK)
        center('Y  Cancel', 144, RED, 2)
        center('A  Resume', 178, GREEN_D, 2)
    elif s.index == -1:
        center('IKEBANA  /  PRACTICE', 16, GREEN_D)
        center('66 words', 49, INK, 2)
        center('Move stick and click letter', 91, INK)
        center('A confirms the full word', 108, INK)
        center('X backspace   Y cancel', 125, INK)
        center('Never enter real shares', 160, RED)
        center('A  Start', 198, GREEN_D, 2)
    elif s.stopped or s.index == 66:
        center(('STOPPED' if s.stopped else 'PRACTICE') + '   %d / 66' % s.index, 15, GREEN_D)
        center(duration(s.total), 40, INK, 3)
        center('Card 1 ' + duration(s.split if s.index>=33 else s.total), 83, INK, 2)
        if s.index>33:
            center('Card 2 ' + duration(s.total - s.split), 108, INK, 2)
        center('%d actions' % s.actions, 146, INK)
        center('%d misses   %d undos' % (s.errors, s.undos), 164, INK)
        center('A  Retry', 202, GREEN_D, 2)
    else:
        center('DUMMY   Card %d/2   Word %02d/33' % (1+s.index//33, 1+s.index%33), 5, MUTED)
        center('Copy ' + PROMPTS[s.index], 20, INK, 2)
        center(s.note or s.word or s.prefix+'_', 46,
               RED if s.note else GREEN_D if s.word else INK, 2)
        for i in range(26):
            tile(d,i,i==s.cursor)
        clock(d,s,time.ticks_ms(),True)
        center('Click letter    A confirm', 201, GREEN_D)
        center('X backspace     Y cancel', 221, INK)
    d.show()


def run():
    from lcd import LCD, Keys
    import slot
    d, keys, s = LCD(), Keys(physical=True), Drill()
    draw(d,s)
    print('IKDRILL READY')
    current = None
    armed = False
    while True:
        slot.serve()
        held = [k for k in KEYS if keys.held(k)]
        now = time.ticks_ms()
        if 0 <= s.index < 66 and not s.cancel and not s.stopped:
            clock(d,s,now)
        key = held[0] if len(held)==1 else None
        if held != current:
            current, since, fired = held, now, False
            if len(held)>1:
                armed = False
        elif time.ticks_diff(now,since) >= 18:
            if not held:
                armed = True
            elif key and armed:
                moving = key in KEYS[:4] and 0 <= s.index < 66 and not s.cancel and not s.stopped
                if not fired or (moving and time.ticks_diff(now,last) >= delay):
                    old = s.cursor if moving and not s.note else None
                    before = s.index
                    stopped = s.stopped
                    s.key(key,now)
                    draw(d,s,old)
                    last,delay = now, (120 if fired else 380)
                    fired = True
                    if not moving:
                        armed = False
                    if not stopped and s.stopped:
                        print('IKDRILL PARTIAL',s.index,s.total,s.split,s.actions,s.errors,s.undos)
                    if before == 65 and s.index == 66:
                        print('IKDRILL DONE',s.total,s.split,s.actions,s.errors,s.undos)
        time.sleep_ms(5)
