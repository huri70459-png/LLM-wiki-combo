#!/usr/bin/env python3
"""Extract full text of the comparison docx (paragraphs + tables, with style info)."""
import sys
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

path = "/home/z/my-project/download/Blueprint_Comparison_v1.0_vs_v1.1.docx"
doc = Document(path)

def iter_block_items(parent):
    from docx.oxml.ns import qn
    for child in parent.element.body.iterchildren():
        if child.tag == qn('w:p'):
            yield Paragraph(child, parent)
        elif child.tag == qn('w:tbl'):
            yield Table(child, parent)

out = []
for block in iter_block_items(doc):
    if isinstance(block, Paragraph):
        style = block.style.name if block.style else ""
        text = block.text.strip()
        if text:
            out.append(f"[{style}] {text}")
    elif isinstance(block, Table):
        out.append("[TABLE]")
        for row in block.rows:
            cells = [c.text.strip().replace("\n", " / ") for c in row.cells]
            out.append(" | ".join(cells))
        out.append("[/TABLE]")

full = "\n".join(out)
with open("/home/z/my-project/scripts/compare_dump.txt", "w", encoding="utf-8") as f:
    f.write(full)
print(f"chars={len(full)} lines={len(out)}")
# print heading outline
for line in out:
    if line.startswith("[Heading") or line.startswith("[Title"):
        print(line[:150])
