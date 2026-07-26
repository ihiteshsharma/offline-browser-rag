export function chunkText(text, source, size = 180, overlap = 30) {
  if (size <= overlap || overlap < 0) {
    throw new Error("chunk size must be greater than overlap");
  }

  const words = text.trim().split(/\s+/).filter(Boolean);
  const chunks = [];
  for (let start = 0, ordinal = 0; start < words.length; start += size - overlap) {
    const body = words.slice(start, start + size);
    if (!body.length) break;
    chunks.push({
      id: `${source}:${ordinal}`,
      source,
      ordinal,
      text: body.join(" "),
    });
    ordinal += 1;
    if (start + size >= words.length) break;
  }
  return chunks;
}

export function chunkSections(sections, size = 180, overlap = 30) {
  return sections.flatMap(({ source, locator, text }) =>
    chunkText(
      text,
      locator === "document" ? source : `${source}#${locator}`,
      size,
      overlap,
    ),
  );
}

export function cosineSimilarity(left, right) {
  if (left.length !== right.length || left.length === 0) {
    throw new Error("vectors must have the same non-zero dimensions");
  }

  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] ** 2;
    rightNorm += right[index] ** 2;
  }
  if (leftNorm === 0 || rightNorm === 0) {
    throw new Error("cannot compare a zero-length vector");
  }
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

export function topK(queryVector, chunks, limit = 3) {
  return chunks
    .map((chunk) => ({
      ...chunk,
      score: cosineSimilarity(queryVector, chunk.embedding),
    }))
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}

export function buildGroundedPrompt(question, matches) {
  const context = matches
    .map(({ source, ordinal, text }) => `[${source}#${ordinal}]\n${text}`)
    .join("\n\n");

  return `Answer only from the supplied context.
If the context is insufficient, say that the documents do not contain the answer.
Cite every supported claim using the provided [source#chunk] marker.

Context:
${context}

Question: ${question}`;
}
