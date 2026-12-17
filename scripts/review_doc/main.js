/**
 * main.js — assembles the comparative review docx.
 * 3-section architecture: cover (no page#) / front matter (Roman) / body (Arabic from 1).
 */
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, PageBreak,
  AlignmentType, HeadingLevel, PageNumber, NumberFormat, SectionType,
  TableOfContents,
} = require("docx");
const fs = require("fs");
const H = require("./helpers");
const buildContent1 = require("./content1");
const buildContent2 = require("./content2");
const buildContent3 = require("./content3");
const buildContent4 = require("./content4");

const { P, EN_FONT } = H;
const c1 = buildContent1(H);
const c2 = buildContent2(H);
const c3 = buildContent3(H);
const c4 = buildContent4(H);

const OUTPUT = "/home/z/my-project/download/Comparative_Review_and_Implementation_Blueprint.docx";

// ---------------------------------------------------------------- page setup
const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1701, right: 1417 };

function pageHeader() {
  return new Header({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [new TextRun({
        text: "Obsidian Shell — Comparative Review & Implementation Blueprint",
        size: 18, color: "808080", font: EN_FONT,
      })],
    })],
  });
}

// Structurally distinct footers so docx-js emits two files (patcher maps them).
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
  // TOC title — deliberately NOT a Heading style (prevents self-indexing)
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 480, after: 360 },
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
    spacing: { before: 200 },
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
  ...c1.s1, ...c1.s2, ...c1.s3,
  ...c2.s4, ...c2.s5, ...c2.s6,
  ...c3.s7, ...c3.s8,
  ...c4.s9, ...c4.s10,
  ...c4.sA, ...c4.sB, ...c4.sC,
  ...c4.sources,
];

// ---------------------------------------------------------------- cover config
const coverChildren = H.buildCoverR1({
  title: "Comparative Review and Implementation Blueprint",
  subtitle: "The Obsidian Shell benchmarked against Project Brain OS (OBA-ultimate), Obsidian.md and Google NotebookLM",
  englishLabel: "PRODUCT ENGINEERING REVIEW",
  metaLines: [
    "Subject: Obsidian Shell — AI-native notes workspace",
    "Benchmarks: OBA-ultimate, Obsidian.md, NotebookLM",
    "Prepared by: Z.ai Engineering",
    "Date: December 17, 2026 (v1.0, internal)",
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
  title: "Comparative Review and Implementation Blueprint — Obsidian Shell",
  description: "Full comparative review of the Obsidian Shell against OBA-ultimate (Project Brain OS), Obsidian.md and Google NotebookLM, with a phased implementation blueprint.",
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
