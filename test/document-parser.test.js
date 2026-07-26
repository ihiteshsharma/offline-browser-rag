import test from "node:test";
import assert from "node:assert/strict";

import JSZip from "jszip";

const { parseDocument } = await import("../src/document-parser.js").catch(() => ({}));

test("parseDocument reads plain text without changing its source", async () => {
  assert.equal(typeof parseDocument, "function", "parseDocument must be implemented");

  const sections = await parseDocument(
    new File(["Support is available on weekdays."], "support.md"),
  );

  assert.deepEqual(sections, [
    {
      source: "support.md",
      locator: "document",
      text: "Support is available on weekdays.",
    },
  ]);
});

test("parseDocument extracts a text PDF with a page locator", async () => {
  assert.equal(typeof parseDocument, "function", "parseDocument must be implemented");

  const sections = await parseDocument(
    new File([makePdf("Priority support is available Monday through Friday.")], "support.pdf"),
  );

  assert.deepEqual(sections, [
    {
      source: "support.pdf",
      locator: "page-1",
      text: "Priority support is available Monday through Friday.",
    },
  ]);
});

test("parseDocument extracts DOCX paragraphs with stable locators", async () => {
  assert.equal(typeof parseDocument, "function", "parseDocument must be implemented");

  const sections = await parseDocument(
    new File(
      [await makeDocx(["Priority support is available on weekdays.", "Refunds take five days."])],
      "policy.docx",
    ),
  );

  assert.deepEqual(sections, [
    {
      source: "policy.docx",
      locator: "paragraph-1",
      text: "Priority support is available on weekdays.",
    },
    {
      source: "policy.docx",
      locator: "paragraph-2",
      text: "Refunds take five days.",
    },
  ]);
});

test("parseDocument rejects unsupported and empty documents", async () => {
  assert.equal(typeof parseDocument, "function", "parseDocument must be implemented");

  await assert.rejects(
    () => parseDocument(new File(["data"], "archive.zip")),
    /Unsupported file type/,
  );
  await assert.rejects(
    () => parseDocument(new File([""], "empty.txt")),
    /empty/,
  );
});

function makePdf(text) {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf));
}

async function makeDocx(paragraphs) {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>",
  );
  zip.folder("_rels").file(
    ".rels",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>",
  );
  zip.folder("word").file(
    "document.xml",
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join("") +
      "</w:body></w:document>",
  );
  return zip.generateAsync({ type: "uint8array" });
}
