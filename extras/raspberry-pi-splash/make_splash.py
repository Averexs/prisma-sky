import random, math
# Regenerates the splash images: python3 make_splash.py (needs Pillow and the Poppins font).
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = '/usr/share/fonts/truetype/google-fonts/Poppins-Medium.ttf'
BANDS = ['#ff5e62', '#ff9a44', '#ffd046', '#58cc80', '#40a0ff', '#966ef0']
SUN = '#ffecbe'
STRIPES = ['#c4a344', '#9a8243', '#706242', '#464141']
def rgb(h): h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))
def mix(a, b, t): return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))

def make(W, H, path, ss=2):
    w, h = W * ss, H * ss
    unit = min(h, w * 9 / 16) if w >= h else w * 0.9   # size things off the 16:9 box (or the width, in portrait)
    hz = round(h * 0.55)                 # horizon
    R = unit * 0.26                      # rainbow outer radius
    img = Image.new('RGB', (w, h))
    px = ImageDraw.Draw(img)
    # sky: deep navy at the top to the logo's horizon purple
    top, hzc = rgb('#10143a'), rgb('#29275f')
    for y in range(hz):
        px.line([(0, y), (w, y)], fill=mix(top, hzc, (y / hz) ** 1.6))
    # water: logo navy, darker toward the bottom
    wa, wb = rgb('#181d44'), rgb('#0c1030')
    for y in range(hz, h):
        px.line([(0, y), (w, y)], fill=mix(wa, wb, (y - hz) / (h - hz)))
    # soft glow behind the rainbow
    glow = Image.new('L', (w, h), 0)
    ImageDraw.Draw(glow).ellipse([w / 2 - R * 1.9, hz - R * 1.5, w / 2 + R * 1.9, hz + R * 0.6], fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(R * 0.6))
    img = Image.composite(Image.new('RGB', (w, h), rgb('#4a3f86')), img, glow)
    px = ImageDraw.Draw(img)
    # stars (seeded, so every size matches), kept off the rainbow
    rnd = random.Random(7)
    cx = w / 2
    for _ in range(int(60 * (w * h) / (3840 * 2160) + 30)):
        x, y = rnd.uniform(0, w), rnd.uniform(0, hz - unit * 0.04)
        if math.hypot(x - cx, y - hz) < R * 1.3: continue
        r = rnd.choice([1, 1, 1.4, 1.4, 2, 2.6]) * unit / 1080 * ss * 1.2
        b = rnd.uniform(0.35, 1.0)
        c = mix(rgb('#29275f'), (255, 255, 255), b)
        px.ellipse([x - r, y - r, x + r, y + r], fill=c)
    for fx, fy, fr in [(-0.62, -0.83, 13), (0.60, -0.91, 12), (0.98, -0.62, 8), (-0.98, -0.45, 7), (0.80, -0.22, 6.5)]:
        x, y, r = cx + fx * R * 1.6, hz + fy * R * 1.4, fr * R / 410
        px.ellipse([x - r, y - r, x + r, y + r], fill='#ffffff')
    # rainbow: six bands and the sun, like the logo
    band = R * 56 / 410
    for i, col in enumerate(BANDS):
        rr = R - i * band
        px.pieslice([cx - rr, hz - rr, cx + rr, hz + rr], 180, 360, fill=col)
    rs = R - 6 * band
    px.pieslice([cx - rs, hz - rs, cx + rs, hz + rs], 180, 360, fill=SUN)
    # reflection stripes
    for (dy, hw), col in zip([(59, 307), (105, 245), (151, 184), (197, 122)], STRIPES):
        y, half, t = hz + dy * R / 410, hw * R / 410, 16 * R / 410
        px.rounded_rectangle([cx - half, y - t / 2, cx + half, y + t / 2], radius=t / 2, fill=col)
    # wordmark
    fs = round(unit * 0.082)
    font = ImageFont.truetype(FONT, fs)
    text = 'Prisma Sky'
    try: font.set_variation_by_name('SemiBold')
    except Exception: pass
    tb = px.textbbox((0, 0), text, font=font)
    tw = tb[2] - tb[0]
    ty = hz + R * 0.62
    px.text((cx - tw / 2 - tb[0], ty), text, font=font, fill='#ffffff')
    img = img.resize((W, H), Image.LANCZOS)
    img.save(path, optimize=True)
    return img

for W, H in [(1920, 1080), (1280, 720), (1280, 800), (1920, 1200), (1024, 600), (800, 480), (3840, 2160), (720, 1280), (1080, 1920)]:
    make(W, H, f'/tmp/splash/out/splash-{W}x{H}.png')
print('done')
