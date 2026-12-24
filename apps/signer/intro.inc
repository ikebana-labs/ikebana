# Startup only. The caller still requires a release and a fresh physical press.
def _ramp(t, start, duration):
    x = max(0, min(256, (t - start) * 256 // duration))
    return x * x * (768 - 2 * x) >> 16

def intro(d):
    import lcd
    d.fill(2)
    {intro_tints}
    d.show()
    start = time.ticks_ms()
    while True:
        t = time.ticks_diff(time.ticks_ms(), start)
        d.fill_rect(0, 46, 240, 152, 2)
        if t > 170:
            w = 6 + 16 * _ramp(t, 170, 180) // 256
            h = 6 + 5 * _ramp(t, 170, 180) // 256
            d.fill_rect(120-w, 133-h, 2*w, 2*h, 9)
            d.fill_rect(114, 127, 12, 12, 2)
        size = 6 * (_ramp(t, 0, 140) - _ramp(t, 310, 150)) // 256
        if size:
            d.fill_rect(120-size, 133-size, 2*size, 2*size, 8)
        if t > 350:
            pins = _ramp(t, 350, 110)
            flow = _ramp(t, 460, 360)
            if t > 720:
                f = 256 - _ramp(t, 720, 240)
                lcd.tint(7, {trace_fade})
            for length, y, bend in ((21, 125, -19), (16, 133, 0), (6, 141, 19)):
                n = length * pins // 256
                for side in (-1, 1):
                    x = 120 + side * (22 + n)
                    if n:
                        d.fill_rect(x if side < 0 else 142, y-2, n, 4, 9)
                    if 460 < t < 960:
                        reach = (98-n) * flow // 256
                        tip = x + side * reach
                        bend_x = 120 + side * 70
                        diagonal = max(0, min(19, reach - (48-n)))
                        d.line(x, y, x+side*min(reach, 48-n), y, 7)
                        if diagonal:
                            d.line(bend_x, y, bend_x+side*diagonal, y+bend*diagonal//19, 7)
                        if diagonal == 19:
                            d.line(bend_x+side*19, y+bend, tip, y+bend, 7)
                        if flow < 256:
                            d.fill_rect(tip-1, y+bend*diagonal//19-1, 2, 2, 8)
            d.center_text("Ikebana", 164 + 9 * (256-_ramp(t,350,300)) // 256, 9, 2)
        for rows, anchor, delay, duration in LEAVES:
            k = _ramp(t, delay, duration)
            if k:
                for i in range(0, len(rows), 3):
                    x = 70 + anchor + (rows[i]-anchor) * k // 256
                    y = 116 - (70-rows[i+1]) * k // 256
                    d.hline(x, y, max(1, rows[i+2]*k//256), 9)
        radius = 13 * _ramp(t, 810, 200) // 256
        if radius:
            d.ellipse(154, 69, radius, radius, 8, True)
        d.show(46, 198)
        if t >= 1010:
            break
        time.sleep_ms(max(0, 33 - time.ticks_diff(time.ticks_ms(), start) + t))
    time.sleep_ms(200)
