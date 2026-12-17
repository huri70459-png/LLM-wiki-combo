#!/usr/bin/env python3
"""patch_toc_pages.py — cache accurate page numbers into the docx-js TOC.

The installed docx npm version already emits a complete TOC (hyperlinks +
PAGEREF fields + _TocN bookmarks). LibreOffice renders cached field results,
so we insert the real page number (measured from the rendered PDF) as each
PAGEREF's cached result, split the merged fldChar run for Word compatibility,
and add updateFields=true so Word/WPS recompute on open.
"""
import re
import shutil
import sys
import zipfile
import tempfile
import os

DOCX = sys.argv[1]
TXT = sys.argv[2]  # pdftotext -layout output of the SAME docx rendered by soffice

ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]

def norm(s):
    return re.sub(r"\s+", " ", s).strip()

tmpdir = tempfile.mkdtemp()
with zipfile.ZipFile(DOCX) as z:
    z.extractall(tmpdir)

doc_path = os.path.join(tmpdir, "word", "document.xml")
xml = open(doc_path, encoding="utf-8").read()

# 1. ordered (anchor, heading text) pairs from the TOC hyperlink entries
pairs = re.findall(
    r'<w:hyperlink w:history="1" w:anchor="(_Toc\d+)"><w:r><w:t xml:space="preserve">([^<]+)</w:t>',
    xml)
print("TOC entries found:", len(pairs))

# 2. page text pages
pages = [norm(p) for p in open(TXT, encoding="utf-8").read().split(chr(12))]
hint_page = next(i for i, p in enumerate(pages) if "field codes" in p)  # 0-based
search_start = hint_page + 1

# 3. locate each heading (first 30 normalized chars) after the TOC pages
page_of = {}
for anchor, text in pairs:
    probe = norm(text)[:30]
    for i in range(search_start, len(pages)):
        if probe in pages[i]:
            page_of[anchor] = i + 1  # 1-based physical page
            break
missing = [a for a, _ in pairs if a not in page_of]
if missing:
    print("WARNING: headings not found on pages:", missing)

# 4. body start = page of the first body heading (first "N. " style heading after exec)
body_start = None
for anchor, text in pairs:
    if re.match(r"^0\.\s", norm(text)):
        body_start = page_of.get(anchor)
        break
print("body starts at physical page:", body_start)

def display(physical):
    if body_start and physical < body_start:
        return ROMAN[physical - 2]  # front matter starts at physical 2 -> I
    return str(physical - body_start + 1)

# 5. patch each merged PAGEREF run with a cached result
patched = 0
for anchor, text in pairs:
    if anchor not in page_of:
        continue
    num = display(page_of[anchor])
    old = (
        '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/>'
        f'<w:instrText xml:space="preserve">PAGEREF {anchor} \\h</w:instrText>'
        '<w:fldChar w:fldCharType="separate"/>'
        '<w:fldChar w:fldCharType="end"/></w:r>'
    )
    new = (
        '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>'
        f'<w:r><w:instrText xml:space="preserve">PAGEREF {anchor} \\h</w:instrText></w:r>'
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
        f'<w:r><w:t xml:space="preserve">{num}</w:t></w:r>'
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    )
    if old in xml:
        xml = xml.replace(old, new, 1)
        patched += 1
print(f"cached page numbers inserted: {patched}/{len(pairs)}")

open(doc_path, "w", encoding="utf-8").write(xml)

# 6. updateFields in settings.xml (if absent)
settings_path = os.path.join(tmpdir, "word", "settings.xml")
st = open(settings_path, encoding="utf-8").read()
if "updateFields" not in st:
    st = st.replace("<w:settings", "<w:settings", 1)
    # insert element right after the opening <w:settings ...> tag
    m = re.search(r"<w:settings[^>]*>", st)
    st = st[:m.end()] + '<w:updateFields w:val="true"/>' + st[m.end():]
    open(settings_path, "w", encoding="utf-8").write(st)
    print("added updateFields=true to settings.xml")

# 7. repack
tmp_out = DOCX + ".tmp"
with zipfile.ZipFile(tmp_out, "w", zipfile.ZIP_DEFLATED) as zout:
    for root, _, files in os.walk(tmpdir):
        for name in files:
            full = os.path.join(root, name)
            zout.write(full, os.path.relpath(full, tmpdir))
shutil.move(tmp_out, DOCX)
shutil.rmtree(tmpdir)
print("TOC page cache done:", DOCX)
