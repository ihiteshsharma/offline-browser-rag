import test from "node:test";
import assert from "node:assert/strict";

import * as retrieval from "../src/retrieval.js";

const {
  buildGroundedPrompt,
  chunkText,
  cosineSimilarity,
  topK,
} = retrieval;

test("chunkText preserves overlap and source metadata", () => {
  const chunks = chunkText("one two three four five", "notes.md", 3, 1);

  assert.deepEqual(chunks, [
    { id: "notes.md:0", source: "notes.md", ordinal: 0, text: "one two three" },
    { id: "notes.md:1", source: "notes.md", ordinal: 1, text: "three four five" },
  ]);
});

test("chunkSections carries PDF and DOCX locators into citations", () => {
  assert.equal(typeof retrieval.chunkSections, "function", "chunkSections must be implemented");

  assert.deepEqual(
    retrieval.chunkSections([
      { source: "handbook.pdf", locator: "page-2", text: "support hours" },
      { source: "policy.docx", locator: "paragraph-3", text: "refund timing" },
    ]),
    [
      {
        id: "handbook.pdf#page-2:0",
        source: "handbook.pdf#page-2",
        ordinal: 0,
        text: "support hours",
      },
      {
        id: "policy.docx#paragraph-3:0",
        source: "policy.docx#paragraph-3",
        ordinal: 0,
        text: "refund timing",
      },
    ],
  );
});

test("cosineSimilarity rejects a zero vector", () => {
  assert.throws(
    () => cosineSimilarity([0, 0], [1, 0]),
    /zero-length vector/,
  );
});

test("topK returns the strongest matches in descending order", () => {
  const chunks = [
    { id: "a", embedding: [1, 0] },
    { id: "b", embedding: [0.8, 0.2] },
    { id: "c", embedding: [0, 1] },
  ];

  assert.deepEqual(
    topK([1, 0], chunks, 2).map(({ id }) => id),
    ["a", "b"],
  );
});

test("buildGroundedPrompt requires citations and an abstention path", () => {
  const prompt = buildGroundedPrompt("When is support available?", [
    {
      source: "support.md",
      ordinal: 2,
      text: "Priority support is available on weekdays.",
      score: 0.91,
    },
  ]);

  assert.match(prompt, /Answer only from the supplied context/);
  assert.match(prompt, /say that the documents do not contain the answer/);
  assert.match(prompt, /\[support\.md#2\]/);
  assert.match(prompt, /When is support available\?/);
});
