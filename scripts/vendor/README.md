# Vendored three.js bundle

`site/vendor/three.min.js` is three.js r187 plus `OrbitControls`, bundled and minified with esbuild,
so the site needs no CDN and no build step at deploy time. To regenerate it:

```bash
cd scripts/vendor
npm init -y && npm install three@0.187.0 esbuild@0.24
npx esbuild three-entry.js --bundle --minify --format=esm --legal-comments=none --outfile=../../site/vendor/three.min.js
```

three.js is MIT licensed (see `site/vendor/LICENSE-three.txt`).
