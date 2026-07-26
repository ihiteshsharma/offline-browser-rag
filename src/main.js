import { pipeline } from "@huggingface/transformers";
import {
  CreateWebWorkerMLCEngine,
  prebuiltAppConfig,
} from "@mlc-ai/web-llm";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerURL from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import { registerSW } from "virtual:pwa-register";

import {
  buildGroundedPrompt,
  chunkSections,
  topK,
} from "./retrieval.js";
import { parseDocument } from "./document-parser.js";
import "./style.css";

GlobalWorkerOptions.workerSrc = pdfWorkerURL;

const DB_NAME = "offline-browser-rag";
const EMBEDDING_MODEL = "onnx-community/all-MiniLM-L6-v2-ONNX";
const MODEL_ALLOWLIST = new Set([
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC",
  "Llama-3.2-1B-Instruct-q4f16_1-MLC",
]);

const elements = Object.fromEntries(
  [
    "capabilities",
    "storage",
    "model",
    "provision",
    "model-progress",
    "model-status",
    "documents",
    "index",
    "index-status",
    "question",
    "ask",
    "retrieval",
    "answer",
    "clear",
  ].map((id) => [id, document.getElementById(id)]),
);

let engine;
let embedder;

registerSW({ immediate: true });
showCapabilities();

elements.provision.addEventListener("click", provisionModel);
elements.index.addEventListener("click", indexDocuments);
elements.ask.addEventListener("click", answerQuestion);
elements.clear.addEventListener("click", clearIndex);

async function showCapabilities() {
  const webGPU = "gpu" in navigator;
  const storage = "storage" in navigator;
  elements.capabilities.textContent =
    webGPU && storage
      ? "WebGPU and persistent browser storage APIs are available."
      : "This lab requires WebGPU and browser storage support.";
  elements.capabilities.classList.toggle("error", !(webGPU && storage));

  if (storage) {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    elements.storage.textContent =
      `Origin storage: ${formatBytes(usage)} used of approximately ${formatBytes(quota)}.`;
  }
}

async function provisionModel() {
  try {
    const model = elements.model.value;
    if (!MODEL_ALLOWLIST.has(model)) throw new Error("Unsupported model selection.");
    if (!navigator.onLine) {
      throw new Error("Connect once to provision uncached model assets.");
    }

    setBusy(elements.provision, true);
    elements["model-status"].textContent = "Preparing model download…";
    const progress = ({ progress = 0, text = "Loading model…" }) => {
      elements["model-progress"].value = progress;
      elements["model-status"].textContent = text;
    };

    if (engine) {
      await engine.reload(model);
    } else {
      engine = await CreateWebWorkerMLCEngine(
        new Worker(new URL("./model-worker.js", import.meta.url), {
          type: "module",
        }),
        model,
        {
          appConfig: { ...prebuiltAppConfig, cacheBackend: "indexeddb" },
          initProgressCallback: progress,
        },
      );
    }

    const persistent = await navigator.storage.persist();
    await put("meta", { key: "generationModel", value: model });
    elements["model-progress"].value = 1;
    elements["model-status"].textContent =
      `Ready: ${model}. Persistent storage ${persistent ? "granted" : "not granted"}.`;
  } catch (error) {
    elements["model-status"].textContent = error.message;
  } finally {
    setBusy(elements.provision, false);
  }
}

async function indexDocuments() {
  try {
    const files = [...elements.documents.files];
    if (files.length < 2 || files.length > 5) {
      throw new Error("Choose between two and five documents.");
    }
    if (files.some((file) => !/\.(txt|md|pdf|docx)$/i.test(file.name))) {
      throw new Error("Only TXT, Markdown, PDF, and DOCX files are supported.");
    }

    setBusy(elements.index, true);
    elements["index-status"].textContent = "Reading documents locally…";
    const sections = [];
    for (const file of files) sections.push(...await parseDocument(file));
    const chunks = chunkSections(sections);

    elements["index-status"].textContent = "Loading the embedding model…";
    embedder ??= await pipeline("feature-extraction", EMBEDDING_MODEL, {
      device: "wasm",
      dtype: "q4",
      progress_callback: ({ status, file }) => {
        elements["index-status"].textContent =
          `${status}${file ? `: ${file}` : ""}`;
      },
    });

    const output = await embedder(
      chunks.map(({ text }) => text),
      { pooling: "mean", normalize: true },
    );
    const vectors = output.tolist();
    await replaceChunks(
      chunks.map((chunk, index) => ({
        ...chunk,
        embedding: vectors[index],
      })),
    );
    await put("meta", { key: "embeddingModel", value: EMBEDDING_MODEL });
    elements["index-status"].textContent =
      `Indexed ${chunks.length} chunks from ${files.length} files.`;
  } catch (error) {
    elements["index-status"].textContent = error.message;
  } finally {
    setBusy(elements.index, false);
  }
}

async function answerQuestion() {
  try {
    const question = elements.question.value.trim();
    if (!question) throw new Error("Enter a question.");
    const provisioned = await get("meta", "generationModel");
    if (!provisioned) {
      throw new Error("Provision a generation model before asking a question.");
    }
    if (!engine) {
      elements.answer.textContent = "Restoring the cached generation model…";
      engine = await CreateWebWorkerMLCEngine(
        new Worker(new URL("./model-worker.js", import.meta.url), {
          type: "module",
        }),
        provisioned.value,
        {
          appConfig: { ...prebuiltAppConfig, cacheBackend: "indexeddb" },
        },
      );
    }

    const chunks = await getAllChunks();
    if (!chunks.length) throw new Error("Index documents before asking a question.");
    embedder ??= await pipeline("feature-extraction", EMBEDDING_MODEL, {
      device: "wasm",
      dtype: "q4",
    });
    const query = await embedder(question, {
      pooling: "mean",
      normalize: true,
    });
    const matches = topK(query.tolist()[0], chunks, 3);
    elements.retrieval.innerHTML = matches
      .map(
        ({ source, ordinal, score }) =>
          `<span>${escapeHTML(source)}#${ordinal} · ${score.toFixed(3)}</span>`,
      )
      .join("");

    const prompt = buildGroundedPrompt(question, matches);
    const stream = await engine.chat.completions.create({
      messages: [{ role: "user", content: prompt }],
      temperature: 0.1,
      max_tokens: 300,
      stream: true,
    });
    elements.answer.textContent = "";
    for await (const chunk of stream) {
      elements.answer.textContent += chunk.choices[0]?.delta.content ?? "";
    }
  } catch (error) {
    elements.answer.textContent = error.message;
  }
}

async function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("chunks", { keyPath: "id" });
      request.result.createObjectStore("meta", { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function put(storeName, value) {
  const database = await openDatabase();
  await transactionDone(database, storeName, "readwrite", (store) => store.put(value));
  database.close();
}

async function get(storeName, key) {
  const database = await openDatabase();
  const value = await requestResult(
    database.transaction(storeName).objectStore(storeName).get(key),
  );
  database.close();
  return value;
}

async function replaceChunks(chunks) {
  const database = await openDatabase();
  await transactionDone(database, "chunks", "readwrite", (store) => {
    store.clear();
    chunks.forEach((chunk) => store.put(chunk));
  });
  database.close();
}

async function getAllChunks() {
  const database = await openDatabase();
  const chunks = await requestResult(
    database.transaction("chunks").objectStore("chunks").getAll(),
  );
  database.close();
  return chunks;
}

async function clearIndex() {
  const database = await openDatabase();
  await Promise.all([
    transactionDone(database, "chunks", "readwrite", (store) => store.clear()),
    transactionDone(database, "meta", "readwrite", (store) => store.clear()),
  ]);
  database.close();
  elements["index-status"].textContent = "Local documents and vectors deleted.";
  elements.answer.textContent = "The answer will appear here.";
  elements.retrieval.textContent = "";
}

function transactionDone(database, storeName, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    operation(transaction.objectStore(storeName));
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function setBusy(button, busy) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
}

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  return `${(bytes / 1024 ** index).toFixed(1)} ${units[index]}`;
}

function escapeHTML(value) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[
        character
      ],
  );
}
