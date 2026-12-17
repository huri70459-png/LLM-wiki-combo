#!/usr/bin/env python3
"""Extract structure + content of v1.0 blueprint (docx) for comparison with v1.1."""
import json
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

SRC = "/home/z/my-project/download/Comparative_Review_and_Implementation_Blueprint.docx"
OUT = "/home/z/my-project/scripts/v10_dump.txt"

doc = Document(SRC)

# Iterate body in document order (paragraphs + tables interleaved)
def iter_block_items(parent):
    from docx.oxml.ns import qn
    for child in parent.element.body.iterchildren():
        if child.tag == qn('w:p'):
            yield Paragraph(child, parent)
        elif child.tag == qn('w:tbl'):
            yield Table(child, parent)

lines = []
tbl_count = 0
img_count = 0
for block in iter_block_items(doc):
    if isinstance(block, Paragraph):
        style = block.style.name if block.style else "Normal"
        text = block.text.strip()
        if not text:
            # check for images
            if block._element.findall('.//{http://schemas.openxmlformats.org/drawingml/2006/main}blip'):
                img_count += 1
                lines.append(f"[IMAGE #{img_count}]")
            continue
        prefix = f"[{style}] " if style not in ("Normal", "Body Text") else ""
        lines.append(prefix + text)
    elif isinstance(block, Table):
        tbl_count += 1
        lines.append(f"\n=== TABLE {tbl_count} ({len(block.rows)} rows x {len(block.columns)} cols) ===")
        for row in block.rows:
            cells = [c.text.strip().replace("\n", " / ") for c in row.cells]
            # dedupe merged cells
            dedup = []
            for c in cells:
                if not dedup or dedup[-1] != c:
                    dedup.append(c)
            lines.append(" | ".join(dedup))
        lines.append(f"=== END TABLE {tbl_count} ===\n")

with open(OUT, "w") as f:
    f.write("\n".join(lines))

print(f"Paragraph/table dump written to {OUT}")
print(f"Tables: {tbl_count}, Inline images: {img_count}")
print(f"Total lines: {len(lines)}")
