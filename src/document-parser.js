import mammoth from "mammoth/mammoth.browser.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export async function parseDocument(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();

  if (extension === "txt" || extension === "md") {
    return requireContent(file.name, [
      { source: file.name, locator: "document", text: await file.text() },
    ]);
  }
  if (extension === "pdf") return parsePdf(file);
  if (extension === "docx") return parseDocx(file);

  throw new Error(`Unsupported file type: ${file.name}`);
}

async function parsePdf(file) {
  const pdf = await getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useSystemFonts: true,
  }).promise;
  const sections = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => item.str)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) sections.push({ source: file.name, locator: `page-${pageNumber}`, text });
  }

  return requireContent(file.name, sections);
}

async function parseDocx(file) {
  const { value } = await mammoth.extractRawText({
    arrayBuffer: await file.arrayBuffer(),
  });
  const sections = value
    .split(/\n\s*\n/)
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, index) => ({
      source: file.name,
      locator: `paragraph-${index + 1}`,
      text,
    }));

  return requireContent(file.name, sections);
}

function requireContent(name, sections) {
  const content = sections.filter(({ text }) => text.trim());
  if (!content.length) throw new Error(`${name} is empty or contains no extractable text.`);
  return content;
}
