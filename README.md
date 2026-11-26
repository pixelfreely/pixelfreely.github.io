# PixelFreely — free image tools that run in your browser

Static site: plain HTML/CSS/vanilla JS, no build step. Seven tools (Background
Remover, AI Image Upscaler, Photo Enhancer, Image Compressor, Image Resizer,
Image Cropper, Format Converter) plus About, Privacy and Credits pages.
All image processing happens client-side; user images are never uploaded.

## Deploy-time placeholders
Before deploying, find/replace these tokens across the site:
- `jubaer-nj.github.io/pixelfreely` → the real domain (canonical URLs, sitemap, robots.txt)
- `CONTACT_EMAIL` → the real contact address (About, Privacy)
- `GITHUB_USER/REPO` → this repository (footer "Source code" link)
Then paste the real Adsterra codes into the reserved `<!-- AD SLOT: ... -->`
boxes (see AD_LAYOUT notes in the project kit).

## License
AGPL-3.0 — required because the Background Remover uses
@imgly/background-removal (AGPL-3.0). This repository must stay PUBLIC and the
footer "Source code" link must point here. See `LICENSE` and the in-site
Credits page for every library license.
