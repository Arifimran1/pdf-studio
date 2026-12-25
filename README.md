# PDF Studio

Convert PDF to images (PNG, JPG, WEBP) and images to PDF, entirely in the browser. No files are uploaded.

- Download single pages or all pages as a ZIP
- Reorder images, choose page size and margin, export a PDF
- Edit images: crop, eraser, pen, brightness, contrast, black & white, rotate, flip

## Run locally
    python3 -m http.server 8000

Plain HTML, CSS and JavaScript; no build step. Libraries are bundled in `vendor/`: PDF.js, pdf-lib, JSZip (licences alongside).

## Visitor counter and analytics
- `api/visits.mjs` counts unique browsers today (Bangladesh time) and all time. It needs an Upstash Redis database connected to the Vercel project (Storage tab), which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Without it the counter stays hidden.
- Vercel Web Analytics must be enabled in the project's Analytics tab.
