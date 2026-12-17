/**
 * main.js — assembles the Blueprint v1.0 vs v1.1 comparison docx.
 * 3-section architecture: cover (no page#) / front matter (Roman) / body (Arabic from 1).
 * Reuses the review_doc helpers (DM-1 palette, R1 cover) for family consistency with the v1.0 artifacts.
 */
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, PageBreak,
  AlignmentType, PageNumber, NumberFormat, SectionType,
  TableOfContents,
} = require("docx");
const fs = require("fs");
const H = require("../review_doc/helpers");
const buildContent1 = require("./content1");
const buildContent2 = require("./content2");
const buildContent3 = require("./content3");
const buildContent4 = require("./content4");
const buildContent5 = require("./content5");

const { P, EN_FONT } = H;
const c1 = buildContent1(H);
const c2 = buildContent2(H);
const c3 = buildContent3(H);
const c4 = buildContent4(H);
const c5 = buildContent5(H);

const OUTPUT = "/home/z/my-project/download/Blueprint_Comparison_v1.0_vs_v1.1.docx";

// ---------------------------------------------------------------- page setup
const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1701, right: 1417 };

function pageHeader() {
  return new Header({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [new TextRun({
        text: "Obsidian Shell — Blueprint Version Comparison (v1.0 vs v1.1)",
        size: 18, color: "808080", font: EN_FONT,
      })],
    })],
  });
}

function romanFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 20 },
      children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080", font: EN_FONT })],
    })],
  });
}

function arabicFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "808080", font: EN_FONT })],
    })],
  });
}

// ---------------------------------------------------------------- front matter
const frontMatter = [
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 240, after: 200 },
    children: [new TextRun({
      text: "Table of Contents",
      bold: true, size: 32, color: P.headingColor,
      font: { eastAsia: "SimHei", ascii: "Times New Roman", hAnsi: "Times New Roman" },
    })],
  }),
  new TableOfContents("Table of Contents", {
    hyperlink: true,
    headingStyleRange: "1-3",
  }),
  new Paragraph({
    spacing: { before: 120 },
    children: [new TextRun({
      text: "Note: This Table of Contents is generated via field codes. To ensure page number accuracy after editing, please right-click the TOC and select \u201cUpdate Field\u201d.",
      italics: true, size: 18, color: "888888", font: EN_FONT,
    })],
  }),
  new Paragraph({ children: [new PageBreak()] }),
  ...c1.execSummary,
];

// ---------------------------------------------------------------- body
const bodyChildren = [
  ...c1.s1, ...c1.s2,
  ...c2.s3, ...c2.s4,
  ...c3.s5, ...c3.s6,
  ...c4.s7, ...c4.s8, ...c4.s9,
  ...c5.sA, ...c5.sources,
];

// ---------------------------------------------------------------- cover
const coverChildren = H.buildCoverR1({
  title: "Blueprint Version Comparison",
  subtitle: "The Obsidian Shell implementation blueprint examined across its two revisions — v1.0, the delivered artifacts, against v1.1, the revised draft",
  englishLabel: "PRODUCT ENGINEERING REVIEW",
  metaLines: [
    "Subject: Comparative Review and Implementation Blueprint, v1.0 vs v1.1",
    "Scope: Structural diff, robustness additions, regression register, consistency audit",
    "Prepared by: Z.ai Engineering",
    "Date: December 17, 2026 (internal)",
  ],
  footerLeft: "Obsidian Shell",
  footerRight: "December 2026",
  palette: {
    bg: P.bg,
    accent: P.accent,
    titleColor: P.cover.titleColor,
    subtitleColor: P.cover.subtitleColor,
    metaColor: P.cover.metaColor,
    footerColor: P.cover.footerColor,
  },
});

// ---------------------------------------------------------------- document
const doc = new Document({
  creator: "Z.ai Engineering",
  title: "Blueprint Version Comparison — v1.0 vs v1.1 (Obsidian Shell)",
  description: "Full comparison of the two revisions of the Comparative Review and Implementation Blueprint: quantitative deltas, structural map, improvements, regression register, factual consistency audit and the v1.2 merge plan.",
  styles: {
    default: {
      document: {
        run: { font: EN_FONT, size: 24, color: P.body },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei", hAnsi: "Times New Roman" }, size: 32, bold: true, color: P.headingColor },
        paragraph: { spacing: { before: 360, after: 160, line: 380 }, outlineLevel: 0 },
      },
      heading2: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei", hAnsi: "Times New Roman" }, size: 30, bold: true, color: P.headingColor },
        paragraph: { spacing: { before: 280, after: 140, line: 360 }, outlineLevel: 1 },
      },
      heading3: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei", hAnsi: "Times New Roman" }, size: 28, bold: true, color: P.headingColor },
        paragraph: { spacing: { before: 220, after: 120, line: 340 }, outlineLevel: 2 },
      },
    },
    paragraphStyles: [
      // Compact TOC entry styles so the 27-entry TOC fits a single page
      {
        id: "TOC1", name: "toc 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 22, font: EN_FONT, color: P.body },
        paragraph: { spacing: { line: 264, after: 20 } },
      },
      {
        id: "TOC2", name: "toc 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 21, font: EN_FONT, color: P.body },
        paragraph: { spacing: { line: 264, after: 20 }, indent: { left: 240 } },
      },
      {
        id: "TOC3", name: "toc 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 20, font: EN_FONT, color: P.body },
        paragraph: { spacing: { line: 264, after: 20 }, indent: { left: 480 } },
      },
    ],
  },
  sections: [
    { // Section 1: cover — margin 0, no header/footer, no page numbers
      properties: {
        page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } },
      },
      children: coverChildren,
    },
    { // Section 2: front matter (TOC + Executive Summary) — Roman numerals
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: pgSize, margin: pgMargin,
          pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN },
        },
      },
      headers: { default: pageHeader() },
      footers: { default: romanFooter() },
      children: frontMatter,
    },
    { // Section 3: body — Arabic numerals, reset to 1
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: pgSize, margin: pgMargin,
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      headers: { default: pageHeader() },
      footers: { default: arabicFooter() },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUTPUT, buf);
  console.log("WROTE", OUTPUT, buf.length, "bytes");
}).catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
