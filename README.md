# PDF Studio

Convert PDF to images (PNG, JPG, WEBP) and images to PDF, entirely in the browser. No files are uploaded.

- Download single pages or all pages as a ZIP
- Reorder images, choose page size and margin, export a PDF
- Edit images: crop, eraser, pen, brightness, contrast, black & white, rotate, flip

## Run locally
    python3 -m http.server 8000

Plain HTML, CSS and JavaScript; no build step. Libraries are bundled in `vendor/`: PDF.js, pdf-lib, JSZip (licences alongside).
