"""Builds the one-page YachtPics Portal rate sheet (for print / handing to a broker).

    python3 scripts/build_rates.py            -> ./YachtPics_Portal_Subscription_Rates.pdf
    python3 scripts/build_rates.py out.pdf    -> out.pdf

The prices are typed here: keep them in step with src/lib/plans.ts
(PLANS, WEBSITE_PRICE, TEAM_PLAN, OFFICE_PLAN, EXTRA_BROKER_PRICE,
REEL_SERVICE_PRICE). Admin -> Rates shows the live numbers to check against.
Last matched: Dec 12, 2026 (Office $299 / 12 brokers, extra brokers $30).
"""
import os
import sys
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.pdfgen import canvas

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else "YachtPics_Portal_Subscription_Rates.pdf"
LOGO = os.path.join(ROOT, "public", "brand", "yachtpics-logo-dark.png")

NAVY = colors.HexColor("#0E2238")
INK = colors.HexColor("#1F2A37")
MUTE = colors.HexColor("#6B7785")
RULE = colors.HexColor("#D9DEE4")
TINT = colors.HexColor("#F4F6F8")
GOLD = colors.HexColor("#A88B4A")

W, H = letter
M = 0.75 * inch
c = canvas.Canvas(OUT, pagesize=letter)
c.setTitle("YachtPics Portal — Subscription Rates")
c.setAuthor("YachtPics")

# Header
logo_w = 2.1 * inch
logo_h = logo_w * 365 / 2400
c.drawImage(LOGO, M, H - M - logo_h + 4, width=logo_w, height=logo_h, mask="auto")
c.setFont("Helvetica", 8.5)
c.setFillColor(MUTE)
c.drawRightString(W - M, H - M - 6, "RATES  ·  DECEMBER 2026")

y = H - M - logo_h - 34
c.setFillColor(NAVY)
c.setFont("Times-Roman", 27)
c.drawString(M, y, "The YachtPics Portal")
y -= 20
c.setFont("Helvetica", 10.5)
c.setFillColor(INK)
c.drawString(M, y, "Subscription rates for yacht brokers and brokerages. Billed monthly. Cancel anytime.")
y -= 14
c.setStrokeColor(GOLD)
c.setLineWidth(1)
c.line(M, y, M + 0.6 * inch, y)

# Always free
y -= 26
c.setFillColor(TINT)
c.roundRect(M, y - 44, W - 2 * M, 58, 4, fill=1, stroke=0)
c.setFillColor(NAVY)
c.setFont("Helvetica-Bold", 9)
c.drawString(M + 14, y, "ALWAYS INCLUDED, NO PLAN NEEDED")
c.setFont("Helvetica", 10)
c.setFillColor(INK)
c.drawString(M + 14, y - 16, "Photo and video downloads for every boat YachtPics shoots.")
c.drawString(M + 14, y - 31, "Two listing reels per boat.")

# Plans table
y -= 72
c.setFillColor(NAVY)
c.setFont("Helvetica-Bold", 9)
c.drawString(M, y, "PORTAL PLANS")
c.setFont("Helvetica", 9)
c.setFillColor(MUTE)
c.drawString(M + 92, y, "Every plan includes the full Portal. Choose by the number of active boats.")

cols = [M, M + 1.35 * inch, M + 3.35 * inch, M + 5.05 * inch]
y -= 20
c.setFont("Helvetica-Bold", 8)
c.setFillColor(MUTE)
c.drawString(cols[0], y, "PLAN")
c.drawString(cols[1], y, "ACTIVE BOATS")
c.drawString(cols[2], y, "PORTAL")
c.drawString(cols[3], y, "PORTAL + WEBSITE")
y -= 7
c.setStrokeColor(RULE)
c.setLineWidth(0.7)
c.line(M, y, W - M, y)

rows = [
    ("Starter", "1 to 5", "$29", "$79"),
    ("Growth", "6 to 10", "$49", "$99"),
    ("Pro", "11 to 20", "$79", "$129"),
    ("Elite", "21 or more", "$149", "Website included"),
]
for name, boats, p1, p2 in rows:
    y -= 21
    c.setFillColor(NAVY)
    c.setFont("Times-Roman", 15)
    c.drawString(cols[0], y, name)
    c.setFillColor(INK)
    c.setFont("Helvetica", 10.5)
    c.drawString(cols[1], y, boats)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(cols[2], y, p1)
    c.setFont("Helvetica", 8.5)
    c.setFillColor(MUTE)
    c.drawString(cols[2] + c.stringWidth(p1, "Helvetica-Bold", 11) + 3, y, "/ month")
    c.setFillColor(INK)
    if p2.startswith("$"):
        c.setFont("Helvetica-Bold", 11)
        c.drawString(cols[3], y, p2)
        c.setFont("Helvetica", 8.5)
        c.setFillColor(MUTE)
        c.drawString(cols[3] + c.stringWidth(p2, "Helvetica-Bold", 11) + 3, y, "/ month")
    else:
        c.setFont("Helvetica", 10.5)
        c.drawString(cols[3], y, p2)
    y -= 9
    c.setStrokeColor(RULE)
    c.line(M, y, W - M, y)

# What the plans include
y -= 22
c.setFillColor(NAVY)
c.setFont("Helvetica-Bold", 9)
c.drawString(M, y, "WHAT EVERY PLAN INCLUDES")
left = [
    "Buyer slideshows with your branding",
    "Send to Client, with documents and video",
    "Unlimited listing reels",
    "Branded spec sheets",
]
right = [
    "Social posts and QR codes for each boat",
    "Seller Report: views, visitors, photos viewed",
    "Buyer inquiries and view alerts",
    "Your own listings and photos, not only ours",
]
c.setFont("Helvetica", 10)
yy = y - 18
for a, b in zip(left, right):
    c.setFillColor(GOLD)
    c.circle(M + 3, yy + 3, 1.6, fill=1, stroke=0)
    c.circle(M + 3.55 * inch + 3, yy + 3, 1.6, fill=1, stroke=0)
    c.setFillColor(INK)
    c.drawString(M + 12, yy, a)
    c.drawString(M + 3.55 * inch + 12, yy, b)
    yy -= 14.5
y = yy

# Brokerage plans
y -= 12
c.setFillColor(NAVY)
c.setFont("Helvetica-Bold", 9)
c.drawString(M, y, "BROKERAGE PLANS")
c.setFont("Helvetica", 9)
c.setFillColor(MUTE)
c.drawString(M + 112, y, "One subscription per location. Every boat and all assistants covered.")

y -= 20
c.setFont("Helvetica-Bold", 8)
c.setFillColor(MUTE)
c.drawString(cols[0], y, "PLAN")
c.drawString(cols[1], y, "BROKERS INCLUDED")
c.drawString(cols[2], y, "PRICE")
c.drawString(cols[3], y, "EXTRA BROKERS")
y -= 7
c.setStrokeColor(RULE)
c.setLineWidth(0.7)
c.line(M, y, W - M, y)
for name, brokers, p1, extra in [
    ("Team", "Up to 4", "$129", "$30"),
    ("Office", "Up to 12", "$299", "$30"),
]:
    y -= 21
    c.setFillColor(NAVY)
    c.setFont("Times-Roman", 15)
    c.drawString(cols[0], y, name)
    c.setFillColor(INK)
    c.setFont("Helvetica", 10.5)
    c.drawString(cols[1], y, brokers)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(cols[2], y, p1)
    c.setFont("Helvetica", 8.5)
    c.setFillColor(MUTE)
    c.drawString(cols[2] + c.stringWidth(p1, "Helvetica-Bold", 11) + 3, y, "/ month")
    c.setFillColor(INK)
    c.setFont("Helvetica-Bold", 11)
    c.drawString(cols[3], y, extra)
    c.setFont("Helvetica", 8.5)
    c.setFillColor(MUTE)
    c.drawString(cols[3] + c.stringWidth(extra, "Helvetica-Bold", 11) + 3, y, "/ month each")
    y -= 9
    c.setStrokeColor(RULE)
    c.line(M, y, W - M, y)

# Reel Service
y -= 14
box_h = 50
c.setStrokeColor(RULE)
c.setLineWidth(0.8)
c.roundRect(M, y - box_h, W - 2 * M, box_h, 4, fill=0, stroke=1)
c.setFillColor(NAVY)
c.setFont("Times-Roman", 15)
c.drawString(M + 14, y - 21, "Reel Service")
c.setFont("Helvetica-Bold", 12)
c.setFillColor(INK)
c.drawString(M + 14, y - 39, "$179")
c.setFont("Helvetica", 8.5)
c.setFillColor(MUTE)
c.drawString(M + 14 + c.stringWidth("$179", "Helvetica-Bold", 12) + 4, y - 39, "/ month per boat")
c.setFont("Helvetica", 9.5)
c.setFillColor(INK)
c.drawString(cols[1] + 22, y - 21, "We make the reels for you: up to 4 a month for that boat,")
c.drawString(cols[1] + 22, y - 34, "from its photos and any video. Includes Portal access while active.")
y -= box_h

# Notes
y -= 17
c.setFont("Helvetica", 8.5)
c.setFillColor(MUTE)
notes = [
    "New accounts start with a 14-day free trial of the full Portal. No card needed to begin.",
    "Portal + Website adds your own broker website to the plan for $50 a month. Elite includes it.",
    "Portal plans are per broker. Active boats are listings marked active and not sold. Prices in US dollars.",
    "Brokerage plans: brokers beyond the number included are $30 a month each. Assistants are never counted.",
]
for n in notes:
    c.drawString(M, y, n)
    y -= 12

# Footer
c.setStrokeColor(RULE)
c.line(M, M + 14, W - M, M + 14)
c.setFont("Helvetica", 8.5)
c.setFillColor(MUTE)
c.drawString(M, M, "portal.yachtpics.com/see")
c.drawRightString(W - M, M, "YachtPics  ·  561-602-9710  ·  charlie@yachtpics.com")
c.save()
print("ok", y)
