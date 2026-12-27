from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


OUT = Path(__file__).with_name("mdac-family-autofill-onboarding.png")
W, H = 1080, 1350
BG = "#071A1C"
PANEL = "#0D2526"
INK = "#F2F3ED"
MUTED = "#A8BCB6"
GREEN = "#D0FF62"
RULE = "#294342"

FONT_DIR = Path("/System/Library/Fonts/Supplemental")


def font(name, size):
    return ImageFont.truetype(str(FONT_DIR / name), size)


regular = font("Arial.ttf", 25)
small = font("Arial.ttf", 18)
body = font("Arial.ttf", 23)
bold = font("Arial Bold.ttf", 27)
title = font("Arial Bold.ttf", 76)
number = font("Arial Bold.ttf", 29)
mono = font("Menlo.ttc", 25)
micro = font("Arial Bold.ttf", 16)

image = Image.new("RGB", (W, H), BG)
draw = ImageDraw.Draw(image)


def text(x, y, value, face, fill, spacing=5):
    draw.multiline_text((x, y), value, font=face, fill=fill, spacing=spacing)


def wrap(value, face, max_width):
    words = value.split()
    lines = []
    current = ""
    for word in words:
        trial = word if not current else f"{current} {word}"
        if draw.textbbox((0, 0), trial, font=face)[2] <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return "\n".join(lines)


# A quiet terminal-like header: the extension is a Chrome desktop tool, not a mobile app.
text(72, 54, "MDAC FAMILY AUTOFILL   /   CHROME DESKTOP", micro, GREEN)
draw.line((72, 91, 1008, 91), fill=RULE, width=2)

text(68, 121, "Each traveller.\nOne form at a time.", title, INK, spacing=-3)
text(
    74,
    315,
    "Save family details once. Prepare and review each\nMalaysia Digital Arrival Card yourself.",
    regular,
    MUTED,
    spacing=8,
)

# The five steps read like checkpoints down a single route, rather than five app cards.
steps = [
    (
        "INSTALL THE EXTENSION",
        "Download and extract the ZIP. In chrome://extensions, switch on Developer mode → Load unpacked → choose the extracted folder containing manifest.json.",
    ),
    (
        "OPEN YOUR VAULT",
        "Open the toolbar extension. Create a vault passphrase, then save the recovery key somewhere safe.",
    ),
    (
        "ADD TRAVELLERS",
        "Create one profile per person. Type and save each traveller’s passport and contact details.",
    ),
    (
        "SET UP THE TRIP",
        "Enter the trip dates, transport and accommodation details. Add everyone travelling.",
    ),
    (
        "PREPARE EACH FORM",
        "Open imigresen-online.imi.gov.my/mdac/ → Prepare form for one traveller. Review the fields; solve the CAPTCHA and submit yourself. Then choose Next traveller.",
    ),
]

row_tops = [452, 574, 692, 810, 928]
rail_x = 103
draw.line((rail_x, row_tops[0] + 17, rail_x, row_tops[-1] + 20), fill=RULE, width=3)

for i, ((heading, details), y) in enumerate(zip(steps, row_tops), start=1):
    draw.ellipse((rail_x - 20, y, rail_x + 20, y + 40), fill=BG, outline=GREEN, width=2)
    label = f"{i:02d}"
    box = draw.textbbox((0, 0), label, font=number)
    draw.text((rail_x - (box[2] - box[0]) / 2, y + 3), label, font=number, fill=GREEN)
    text(152, y - 1, heading, bold, INK)
    message = wrap(details, body, 820)
    text(152, y + 40, message, body, MUTED, spacing=4)

# Download area: show the complete URL so it can be copied from the guide.
draw.rounded_rectangle((72, 1090, 1008, 1290), radius=8, fill=PANEL, outline=RULE, width=2)
text(98, 1110, "COPY / PASTE THE SHORT LINK   ·   v0.1.0", micro, GREEN)
text(98, 1140, "MDAC-Family-Autofill-v0.1.0.zip", bold, INK)
text(98, 1193, "https://tinyurl.com/2xzp9ttd", mono, GREEN)
text(74, 1310, "Encrypted vault records  ·  CAPTCHA + submission stay with you", small, MUTED)

image.save(OUT, optimize=True)
print(f"Saved {OUT} ({image.width} × {image.height})")
