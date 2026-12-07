"""Build the Treasure Route SCORM 1.2 course packages in training-samples/.

Each course folder holds content.js; this script adds index.html, the shared player
(engine/course.js, engine/course.css) and imsmanifest.xml, then zips it.
Usage: python3 scripts/build-courses.py
"""
import json, re, shutil, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'training-samples'
ENGINE = ROOT / 'engine'
COURSES = {
    'market-owner-intro': ('TR_MARKET_OWNER_INTRO', 'introduction-to-treasure-route-market-owners-scorm12.zip'),
    'growth-partnership': ('TR_GROWTH_PARTNERSHIP_M1', 'market-vendor-growth-partnership-m1-scorm12.zip'),
    'floor-mapping-2a': ('TR_FLOOR_MAPPING_2A', 'floor-mapping-booth-tiers-dead-zones-m2a-scorm12.zip'),
    'pos-splits-kpis-3a': ('TR_POS_SPLITS_KPIS_3A', 'pos-checkouts-splits-owner-kpis-m3a-scorm12.zip'),
    'storefront-inventory': ('TR_STOREFRONT_INVENTORY', 'adding-items-to-inventory-storefront-scorm12.zip'),
    'registers-pins': ('TR_REGISTERS_PINS', 'registers-pairing-and-pins-scorm12.zip'),
    'clerk-checkout': ('TR_CLERK_CHECKOUT', 'ringing-up-a-sale-clerks-scorm12.zip'),
    'vendor-settlements': ('TR_VENDOR_SETTLEMENTS', 'vendor-settlements-month-end-scorm12.zip'),
    'vendors-agreements-rent': ('TR_VENDORS_AGREEMENTS_RENT', 'vendors-agreements-rent-scorm12.zip'),
    'storefront-basics': ('TR_STOREFRONT_BASICS', 'your-storefront-in-15-minutes-scorm12.zip'),
}

INDEX = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><link rel="stylesheet" href="course.css"></head>
<body>
<a class="skip" href="#page">Skip to the lesson</a>
<header class="top"><span class="brand">Treasure Route</span><span class="ctitle" id="ctitle"></span></header>
<div class="bar" aria-hidden="true"><span id="bar"></span></div>
<div class="wrap">
  <nav class="toc" aria-label="Course contents"><h2>Contents</h2><ol id="toc"></ol></nav>
  <main>
    <p class="step" id="step" aria-live="polite"></p>
    <div class="card" id="page"></div>
    <div class="row"><button type="button" class="btn secondary" id="back">Back</button><button type="button" class="btn" id="next">Next</button></div>
  </main>
</div>
<script src="content.js"></script><script src="course.js"></script>
</body></html>
"""

MANIFEST = """<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="{ident}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata><schema>ADL SCORM</schema><schemaversion>1.2</schemaversion></metadata>
  <organizations default="ORG">
    <organization identifier="ORG">
      <title>{title}</title>
      <item identifier="ITEM_1" identifierref="RES_1"><title>{title}</title><adlcp:masteryscore>{mastery}</adlcp:masteryscore></item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="RES_1" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/><file href="content.js"/><file href="course.js"/><file href="course.css"/>{media}
    </resource>
  </resources>
</manifest>
"""

def esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')

for folder, (ident, zname) in COURSES.items():
    d = ROOT / folder
    src = (d / 'content.js').read_text(encoding='utf-8')
    title = re.search(r"title:\s*'((?:[^'\\]|\\.)*)'", src).group(1).replace("\\'", "'")
    mastery = int(re.search(r'mastery:\s*(\d+)', src).group(1))
    for f in ('course.js', 'course.css'):
        shutil.copy(ENGINE / f, d / f)
    (d / 'index.html').write_text(INDEX.format(title=esc(title)), encoding='utf-8')
    media = sorted(f.name for f in d.iterdir() if f.suffix.lower() in ('.mp4', '.webm', '.vtt', '.png', '.jpg'))
    (d / 'imsmanifest.xml').write_text(MANIFEST.format(ident=ident, title=esc(title), mastery=mastery, media=''.join(f'<file href="{m}"/>' for m in media)), encoding='utf-8')
    with zipfile.ZipFile(ROOT / zname, 'w', zipfile.ZIP_DEFLATED) as z:
        for f in ('imsmanifest.xml', 'index.html', 'content.js', 'course.js', 'course.css', *media):
            z.write(d / f, f)
    print(json.dumps({'course': folder, 'title': title, 'mastery': mastery, 'zip': str(ROOT / zname)}))
