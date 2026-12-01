#!/usr/bin/env python3
"""Render a Hebrew carousel (1080x1350 PNG slides plus one PDF) from slides.json and brand.json.

Usage: python render.py slides.json brand.json OUT_DIR

Three looks, chosen in brand.json: "light", "dark" or "color" (the brand colour fills the slide).
Only Pillow is needed. Right-to-left order is done here (a small bidi pass) and Pillow's BASIC
layout draws the already-ordered text, so the result is the same with or without libraqm.
Text marked **like this** is emphasised: accent colour on light and dark, a marker on color.
"""
import json
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1350
M = 90  # side margin
RIGHT = W - M
HERE = os.path.dirname(os.path.abspath(__file__))
FONT_PATH = os.path.join(HERE, "..", "fonts", "Heebo-Variable.ttf")

# ---------------------------------------------------------------- colour

NAMED = {
    "כחול": "#2B59C3", "blue": "#2B59C3", "ירוק": "#1E7F5C", "green": "#1E7F5C",
    "אדום": "#C8323C", "red": "#C8323C", "סגול": "#6B45C9", "purple": "#6B45C9",
    "ורוד": "#D6457E", "pink": "#D6457E", "כתום": "#E0662A", "orange": "#E0662A",
    "צהוב": "#E3B21C", "yellow": "#E3B21C", "טורקיז": "#13889A", "teal": "#13889A",
    "שחור": "#1A1D21", "black": "#1A1D21", "זהב": "#B8892E", "gold": "#B8892E",
}


def hex_rgb(h):
    h = NAMED.get(str(h).strip().lower(), str(h)).strip().lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    try:
        return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return hex_rgb("#2B59C3")


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def lum(c):
    def ch(v):
        v /= 255
        return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(v) for v in c)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# ---------------------------------------------------------------- fonts

_fonts = {}


def font(size, weight):
    key = (int(size), weight)
    if key not in _fonts:
        f = ImageFont.truetype(FONT_PATH, int(size), layout_engine=ImageFont.Layout.BASIC)
        try:
            f.set_variation_by_axes([weight])
        except Exception:
            pass
        _fonts[key] = f
    return _fonts[key]


# ---------------------------------------------------------------- bidi

MIRROR = {"(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«"}


def kind(c):
    o = ord(c)
    if 0x0590 <= o <= 0x05FF or 0xFB1D <= o <= 0xFB4F or 0x0600 <= o <= 0x06FF:
        return "R"
    if c.isalpha() or c.isdigit():
        return "L"
    return "N"


def visual(chars):
    """chars: list of (char, style) in logical order, paragraph direction RTL.
    Returns the list in visual (left to right) order."""
    if not chars:
        return []
    kinds = [kind(c) for c, _ in chars]
    n, i = len(kinds), 0
    while i < n:
        if kinds[i] != "N":
            i += 1
            continue
        j = i
        while j < n and kinds[j] == "N":
            j += 1
        before = kinds[i - 1] if i > 0 else "R"
        after = kinds[j] if j < n else "R"
        k = before if before == after else "R"
        for t in range(i, j):
            kinds[t] = k
        i = j
    runs = []
    for (c, s), k in zip(chars, kinds):
        if runs and runs[-1][0] == k:
            runs[-1][1].append((c, s))
        else:
            runs.append([k, [(c, s)]])
    out = []
    for k, run in reversed(runs):
        if k == "R":
            out.extend((MIRROR.get(c, c), s) for c, s in reversed(run))
        else:
            out.extend(run)
    return out


# ---------------------------------------------------------------- rich text

def parse(text):
    words = []
    for i, part in enumerate(re.split(r"\*\*", text or "")):
        for w in part.split():
            words.append((w, i % 2 == 1))
    return words


def wrap(words, f, max_w):
    lines, cur = [], []
    for w in words:
        trial = cur + [w]
        if cur and f.getlength(" ".join(x for x, _ in trial)) > max_w:
            lines.append(cur)
            cur = [w]
        else:
            cur = trial
    if cur:
        lines.append(cur)
    return lines


def balance(words, f, max_w, lines):
    n = len(lines)
    if n < 2:
        return lines
    lo, hi = max(f.getlength(w) for w, _ in words), max_w
    best = lines
    while hi - lo > 4:
        mid = (lo + hi) / 2
        trial = wrap(words, f, mid)
        if len(trial) <= n:
            best, hi = trial, mid
        else:
            lo = mid
    return best


def fit(text, sizes, weight, max_w, max_lines, even=False):
    words = parse(text)
    for s in sizes:
        f = font(s, weight)
        lines = wrap(words, f, max_w)
        if len(lines) <= max_lines and all(f.getlength(" ".join(x for x, _ in l)) <= max_w for l in lines):
            return f, s, (balance(words, f, max_w, lines) if even else lines)
    f = font(sizes[-1], weight)
    return f, sizes[-1], wrap(words, f, max_w)


def draw_lines(d, lines, f, size, y, color, B, lh=1.2, x_right=RIGHT):
    """Right-aligned lines. Emphasis: accent text, or a marker behind on the color look."""
    for line in lines:
        segs = []
        for c, s in visual(line_chars(line)):
            if segs and segs[-1][1] == s:
                segs[-1][0] += c
            else:
                segs.append([c, s])
        gap = size * 0.1 if B["marker"] is not None else 0
        width = sum(f.getlength(t) for t, _ in segs) + gap * max(0, len(segs) - 1)
        x = x_right - width
        for j, (t, s) in enumerate(segs):
            if j:
                x += gap
            tw = f.getlength(t)
            if s and B["marker"] is not None and t.strip():
                pad = size * 0.07
                d.rounded_rectangle((x - pad, y + size * 0.14, x + tw + pad, y + size * 1.1), radius=size * 0.12, fill=B["marker"])
            d.text((x, y), t, font=f, fill=(B["emph"] if s else color))
            x += tw
        y += size * lh
    return y


def line_chars(line):
    chars = []
    for i, (w, e) in enumerate(line):
        if i:
            chars.append((" ", e and line[i - 1][1]))
        chars.extend((c, e) for c in w)
    return chars


# ---------------------------------------------------------------- pictures

def load_pic(path, base):
    if not path:
        return None
    p = path if os.path.isabs(path) else os.path.join(base, path)
    if not os.path.exists(p):
        print(f"picture not found, skipped: {p}")
        return None
    return Image.open(p).convert("RGBA")


def cover_fit(pic, w, h):
    """Crop to fill w x h."""
    r = max(w / pic.width, h / pic.height)
    pic = pic.resize((max(w, round(pic.width * r)), max(h, round(pic.height * r))), Image.LANCZOS)
    l, t = (pic.width - w) // 2, (pic.height - h) // 2
    return pic.crop((l, t, l + w, t + h))


def rounded(pic, r):
    mask = Image.new("L", pic.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, pic.width - 1, pic.height - 1), radius=r, fill=255)
    pic = pic.copy()
    pic.putalpha(mask)
    return pic


# ---------------------------------------------------------------- chrome

def progress(d, n, total, B):
    gap = 10
    seg = (W - 2 * M - gap * (total - 1)) / total
    for i in range(total):
        x0 = M + i * (seg + gap)  # visual left to right; slide 1 is the rightmost (RTL)
        idx = total - i
        d.rounded_rectangle((x0, 62, x0 + seg, 70), radius=4, fill=B["accent_ui"] if idx <= n else B["track"])


def footer(img, d, n, total, B):
    f = font(36, 700)
    handle = B["handle"]
    hw = f.getlength(handle)
    x = RIGHT - hw
    d.text((x, 1240), handle, font=f, fill=B["ink"])
    if B.get("logo_img") is not None:
        logo = B["logo_img"].copy()
        logo.thumbnail((58, 58))
        img.alpha_composite(logo, (int(x - 18 - logo.width), 1238 + (58 - logo.height) // 2))
    if n < total:
        g = font(34, 500)
        label = visual([(c, False) for c in "החליקו"])
        t = "".join(c for c, _ in label)
        d.text((M + 62, 1242), t, font=g, fill=B["muted"])
        cy = 1262
        d.line((M, cy, M + 44, cy), fill=B["muted"], width=4)
        d.line((M, cy, M + 16, cy - 14), fill=B["muted"], width=4)
        d.line((M, cy, M + 16, cy + 14), fill=B["muted"], width=4)


def canvas(B):
    img = Image.new("RGBA", (W, H), B["bg"] + (255,))
    return img, ImageDraw.Draw(img)


# ---------------------------------------------------------------- slides

def cover(s, B, n, total):
    img, d = canvas(B)
    progress(d, n, total, B)
    pic = load_pic(s.get("image"), B["base"])
    top = 150
    if pic is not None:
        p = rounded(cover_fit(pic, W - 2 * M, 470), 26)
        img.alpha_composite(p, (M, 130))
        top = 660
    tf, ts, tlines = fit(s.get("title", ""), [148, 136, 124, 112, 100, 88, 78], 900, W - 2 * M, 4 if pic is None else 3, even=True)
    sf, ss, slines = fit(s.get("sub", ""), [56, 52, 48, 44], 400, W - 2 * M - 40, 2)
    block = len(tlines) * ts * 1.08 + (40 + len(slines) * ss * 1.35 if s.get("sub") else 0)
    y = top + max(0, (1190 - top - block) * (0.55 if pic is None else 0.4))
    y = draw_lines(d, tlines, tf, ts, y, B["ink"], B, lh=1.08)
    if s.get("sub"):
        draw_lines(d, slines, sf, ss, y + 40, B["muted"], B, lh=1.35)
    footer(img, d, n, total, B)
    return img


def step(s, B, n, total, k):
    img, d = canvas(B)
    progress(d, n, total, B)
    pic = load_pic(s.get("image"), B["base"])
    # The step numeral sits whole inside the frame, under the progress strip and on the
    # text's right edge (owner 30.11: "הספרה נחתכת" about the old bleeding numeral).
    nf = font(330, 900)
    num = str(k)
    nx0, ny0, nx1, ny1 = d.textbbox((0, 0), num, font=nf)
    num_h = ny1 - ny0
    tf, ts, tlines = fit(s.get("title", ""), [104, 96, 88, 80, 72, 64], 800, W - 2 * M - 60, 3, even=True)
    title_h = len(tlines) * ts * 1.1
    gap_num, gap_title = 56, 44
    room = 1180 - (130 + num_h + gap_num + title_h + gap_title)
    body_h = 0
    if s.get("text"):
        bf, bs, blines = fit(s["text"], [58, 54, 50, 46, 42], 400, W - 2 * M, 8)
        body_h = len(blines) * bs * 1.45
    elif s.get("list"):
        items = s["list"][:4]
        for size in (56, 52, 48, 44, 40):
            lf = font(size, 400)
            need = sum(len(wrap(parse(t), lf, W - 2 * M - 60)) * size * 1.4 + 30 for t in items)
            if need < room:
                break
        body_h = need - 30
    group = num_h + gap_num + title_h + gap_title + body_h
    # Without a picture the whole group (numeral, title, body) is centred between the
    # progress strip and the footer, so no slide opens on an empty top half.
    top = 130 if pic is not None else max(130, 110 + (1190 - 110 - group) / 2)
    d.text((RIGHT - nx1, top - ny0), num, font=nf, fill=B["numeral"])
    y = top + num_h + gap_num
    y = draw_lines(d, tlines, tf, ts, y, B["ink"], B, lh=1.1)
    y += gap_title
    if s.get("text"):
        y = draw_lines(d, blines, bf, bs, y, B["body"], B, lh=1.45)
    elif s.get("list"):
        for t in items:
            d.rounded_rectangle((RIGHT - 22, y + size * 0.5, RIGHT, y + size * 0.5 + 8), radius=4, fill=B["accent_ui"])
            y = draw_lines(d, wrap(parse(t), lf, W - 2 * M - 60), lf, size, y, B["body"], B, lh=1.4, x_right=RIGHT - 46)
            y += 30
    if pic is not None:
        top = int(y) + 24
        room = 1190 - top
        if room > 180:
            p = pic.copy()
            p.thumbnail((W - 2 * M, room))
            p = rounded(p, 22)
            img.alpha_composite(p, (RIGHT - p.width, top))
        else:
            print("no room left for the picture on this step, shorten the text")
    footer(img, d, n, total, B)
    return img


def end(s, B, n, total):
    img, d = canvas(B)
    progress(d, n, total, B)
    tf, ts, tlines = fit(s.get("title", ""), [116, 104, 94, 84, 76], 900, W - 2 * M, 3, even=True)
    sf, ss, slines = fit(s.get("sub", ""), [50, 46, 42], 400, W - 2 * M - 40, 3)
    hf = font(64, 800)
    block = len(tlines) * ts * 1.08 + 40 + len(slines) * ss * 1.35 + 150
    y = max(200, (1190 - block) / 2 + 40)
    y = draw_lines(d, tlines, tf, ts, y, B["ink"], B, lh=1.08)
    if s.get("sub"):
        y = draw_lines(d, slines, sf, ss, y + 40, B["muted"], B, lh=1.35)
    handle = B["handle"]
    hx = RIGHT - hf.getlength(handle)
    d.text((hx, y + 70), handle, font=hf, fill=B["accent_ui"])
    # The handle is already big here, so the footer handle is not repeated under it.
    if B.get("logo_img") is not None:
        logo = B["logo_img"].copy()
        logo.thumbnail((84, 84))
        img.alpha_composite(logo, (int(hx - 24 - logo.width), int(y + 70 + (84 - logo.height) / 2)))
    return img


# ---------------------------------------------------------------- brand

def load_brand(path):
    raw = json.load(open(path, encoding="utf-8")) if path and os.path.exists(path) else {}
    accent = hex_rgb(raw.get("accent", "#2B59C3"))
    look = str(raw.get("look", "light")).lower()
    white, black = (255, 255, 255), (22, 25, 29)
    if look == "dark":
        bg, ink = (20, 24, 31), (242, 244, 247)
        if contrast(accent, bg) < 3:
            accent = mix(accent, white, 0.35)
        B = {"bg": bg, "ink": ink, "body": mix(ink, bg, 0.1), "muted": mix(ink, bg, 0.42),
             "accent_ui": accent, "emph": accent, "marker": None, "track": mix(ink, bg, 0.82),
             "numeral": accent}
    elif look == "color":
        bg = accent
        ink = white if contrast(white, bg) >= contrast(black, bg) else black
        B = {"bg": bg, "ink": ink, "body": ink, "muted": mix(ink, bg, 0.3),
             "accent_ui": ink, "emph": bg if ink == white else white, "marker": ink,
             "track": mix(ink, bg, 0.7), "numeral": ink}
    else:
        bg, ink = white, (26, 29, 33)
        if contrast(accent, bg) < 3:
            accent = mix(accent, black, 0.35)
        B = {"bg": bg, "ink": ink, "body": mix(ink, bg, 0.12), "muted": mix(ink, bg, 0.45),
             "accent_ui": accent, "emph": accent, "marker": None, "track": mix(ink, bg, 0.88),
             "numeral": accent}
    B["handle"] = raw.get("handle", "@my.business")
    B["base"] = os.path.dirname(os.path.abspath(path)) if path else os.getcwd()
    B["logo_img"] = load_pic(raw.get("logo"), B["base"])
    return B


def main():
    if len(sys.argv) < 4:
        sys.exit("usage: render.py slides.json brand.json OUT_DIR")
    data = json.load(open(sys.argv[1], encoding="utf-8"))
    B = load_brand(sys.argv[2])
    out = sys.argv[3]
    os.makedirs(out, exist_ok=True)
    slides = data["slides"]
    if not 3 <= len(slides) <= 10:
        sys.exit(f"need 3 to 10 slides, got {len(slides)}")
    total, k, images = len(slides), 0, []
    for i, s in enumerate(slides, 1):
        t = s.get("type")
        if t == "cover":
            img = cover(s, B, i, total)
        elif t == "end":
            img = end(s, B, i, total)
        else:
            k += 1
            img = step(s, B, i, total, k)
        rgb = img.convert("RGB")
        p = os.path.join(out, f"slide-{i:02d}.png")
        rgb.save(p, optimize=True)
        images.append(rgb)
        print(p)
    pdf = os.path.join(out, "carousel.pdf")
    try:
        Image.init()  # registers the JPEG writer the PDF plugin needs
        images[0].save(pdf, save_all=True, append_images=images[1:], resolution=150)
        print(pdf)
    except Exception as e:
        print(f"no PDF ({e!r}); the PNG slides are ready")


if __name__ == "__main__":
    main()
