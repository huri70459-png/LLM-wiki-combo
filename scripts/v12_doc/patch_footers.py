#!/usr/bin/env python3
"""Post-process footers for WPS compatibility (per docx skill toc.md):
1. Remove empty <w:pgNumType/> from section properties.
2. Patch footer PAGE fields: first footerReference (front matter) -> \\* ROMAN,
   second (body) -> \\* arabic. Never use \\* decimal.
"""
import re
import shutil
import sys
import zipfile
import tempfile
import os

DOCX = sys.argv[1] if len(sys.argv) > 1 else "/home/z/my-project/download/Comparative_Review_and_Implementation_Blueprint.docx"

tmpdir = tempfile.mkdtemp()
with zipfile.ZipFile(DOCX) as z:
    z.extractall(tmpdir)

doc_path = os.path.join(tmpdir, "word", "document.xml")
with open(doc_path, encoding="utf-8") as f:
    doc = f.read()

# 1. Remove empty pgNumType (docx-js emits it even when unset)
doc = doc.replace("<w:pgNumType/>", "")

# 2. Collect footerReference rIds in document order
ref_ids = re.findall(r'<w:footerReference[^>]*r:id="(rId\d+)"', doc)
print("footerReference ids in order:", ref_ids)

with open(doc_path, "w", encoding="utf-8") as f:
    f.write(doc)

# Map rId -> footer file via document rels
rels_path = os.path.join(tmpdir, "word", "_rels", "document.xml.rels")
with open(rels_path, encoding="utf-8") as f:
    rels = f.read()
rid_to_target = dict(re.findall(r'<Relationship[^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"', rels))

# First distinct footer file (in reference order) = front matter (ROMAN), second = body (arabic)
seen, ordered_files = [], []
for rid in ref_ids:
    tgt = rid_to_target.get(rid)
    if tgt and tgt not in seen:
        seen.append(tgt)
        ordered_files.append(os.path.join(tmpdir, "word", tgt))
print("footer files (ordered):", ordered_files)

def patch_footer(path, fmt):
    with open(path, encoding="utf-8") as f:
        xml = f.read()
    new_xml, n = re.subn(
        r'(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)',
        r'\g<1> PAGE \\* ' + fmt + r' \\* MERGEFORMAT \g<2>',
        xml,
    )
    with open(path, "w", encoding="utf-8") as f:
        f.write(new_xml)
    return n

if len(ordered_files) >= 1:
    n = patch_footer(ordered_files[0], "ROMAN")
    print(f"patched {ordered_files[0]} with ROMAN ({n} field)")
if len(ordered_files) >= 2:
    n = patch_footer(ordered_files[1], "arabic")
    print(f"patched {ordered_files[1]} with arabic ({n} field)")

# Repack
tmp_out = DOCX + ".tmp"
with zipfile.ZipFile(tmp_out, "w", zipfile.ZIP_DEFLATED) as zout:
    for root, _, files in os.walk(tmpdir):
        for name in files:
            full = os.path.join(root, name)
            arc = os.path.relpath(full, tmpdir)
            zout.write(full, arc)
shutil.move(tmp_out, DOCX)
shutil.rmtree(tmpdir)
print("footer patch done:", DOCX)
