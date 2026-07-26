# Offline Browser RAG Lab

This static application downloads a compatible WebLLM generation model, parses
two to five local TXT, Markdown, text-PDF, or DOCX files, embeds them with
Transformers.js, persists the result in IndexedDB, and performs retrieval plus
generation without an application server.

## Versions

- Node.js 24.13.1
- pnpm 10.31.0
- Vite 8.1.5
- vite-plugin-pwa 1.3.0
- workbox-window 7.4.1
- @mlc-ai/web-llm 0.2.84
- @huggingface/transformers 4.2.0
- pdfjs-dist 6.1.200
- mammoth 1.12.0

## Build

```bash
pnpm install
pnpm test
pnpm build
pnpm preview
```

Open the preview URL in a current WebGPU-capable browser.

## Provision and verify

1. Confirm the capability check reports WebGPU and storage support.
2. Select the smaller Qwen model and click **Download and load model**.
3. Select `sample-docs/refunds.md` and `sample-docs/support.md`.
4. Click **Create local index**.
5. Ask: `When is priority support available?`
6. Expect `support.md` among the top matches and an answer stating that
   priority support is available Monday through Friday. Retrieved source
   markers remain visible even if the model omits an inline citation.

The interface reports model-download progress, origin storage estimates,
whether persistent storage was granted, document/chunk counts, retrieval
scores, and model errors.

## Failure and recovery

Before provisioning the model, disable networking and click **Download and
load model**. The app must report that a connection is required instead of
claiming readiness.

For the offline success test:

1. Restore networking and complete model plus document provisioning.
2. In browser developer tools, enable Offline network throttling.
3. Hard-reload the page.
4. Ask the same question again.
5. Verify that the answer and citations return and that the Network panel
   records no successful external requests.

The nine parser and retrieval tests pass, including real PDF and DOCX
extraction. The production bundle precaches the PDF worker, application bundle,
model worker, ONNX WASM runtime, styles, manifest, and navigation shell. A
network-disabled hard reload was completed in Brave on macOS 26 with the Qwen
2.5 0.5B model, without a persistent-storage grant.

## Cleanup

Click **Delete documents and vectors** to clear the application index. Remove
the downloaded models and service-worker cache with the browser's site-data
controls for the preview origin.
