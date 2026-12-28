"""Fixed prompts only. Compiled into bonsai_view with PRACTICE supplied by build.py."""
def practice(d, keys):
    import slot
    import lcd
    index = depth = cursor = 0
    cancel = False
    armed = False
    redraw = True
    repeat = None
    note = ""
    start = time.ticks_ms()
    while True:
        slot.serve()
        if redraw:
            d.fill(ui.WHITE)
            # PRACTICE_TINTS
            center = d.center_text
            if cancel:
                center("Stop practice?", 60, ui.INK, 2)
                center("A Resume", 125, ui.GREEN_D, 2)
                center("Y Exit", 165, ui.RED, 2)
            elif index == 66:
                center("66 words", 62, ui.GREEN_D, 2)
                center("%d:%02d" % (elapsed // 60, elapsed % 60), 112, ui.INK, 2)
                center("Y Home", 180, ui.INK, 2)
            else:
                word, needed = PRACTICE[index]
                center("DUMMY   Card %d/2   Word %02d/33" % (index//33+1, index%33+1), 5, ui.MUTED)
                center("Copy " + word, 22, ui.INK, 2)
                center(note or (word if depth >= needed else word[:depth]+"_"), 48, ui.RED if note else ui.GREEN_D, 2)
                for i in range(26):
                    x, y = 8+32*(i%7), 74+29*(i//7)
                    if i == cursor:
                        d.fill_rect(x,y,30,27,ui.GREEN_D)
                    d.big_text(chr(65+i),x+7,y+5,ui.WHITE if i == cursor else ui.INK)
                center("Click letter    A confirm", 200, ui.GREEN_D)
                center("X delete   Y exit", 220, ui.INK)
            d.show()
            redraw = False
        time.sleep_ms(20)
        pressed = keys.pressed()
        held = [k for k in ("A","B","X","Y","left","right","up","down","press") if keys.held(k)]
        if not held:
            repeat = None
            armed = True
            continue
        if len(held) != 1:
            repeat = None
            armed = False
            continue
        key = held[0]
        now = time.ticks_ms()
        if armed and key in pressed:
            armed = False
            if not cancel and key in ("left","right","up","down"):
                repeat = key
                deadline = time.ticks_add(now, 380)
        elif key == repeat and time.ticks_diff(now, deadline) >= 0:
            deadline = time.ticks_add(now, 120)
        else:
            continue
        note = ""
        redraw = True
        if key == "Y":
            if cancel or index == 66:
                return
            cancel = True
        elif cancel:
            if key == "A":
                cancel = False
        elif index < 66:
            if key == "A" and depth >= needed:
                index += 1
                cursor = depth = 0
                if index == 66:
                    elapsed = time.ticks_diff(time.ticks_ms(),start)//1000
            elif key == "X" and depth:
                depth -= 1
            elif key == "press" and depth < len(word) and chr(97+cursor) == word[depth]:
                depth += 1
            elif key == "press":
                note = "Try again"
            elif key == "A":
                note = "Keep typing"
            elif key in ("left","right","up","down"):
                cursor = move(cursor,key)
