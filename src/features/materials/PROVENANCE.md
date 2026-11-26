# Material texture provenance

The materials feature bundles no image files. All surface textures are procedural and are built at runtime in `textures.ts`.

## How the textures are made

- Each texture layer is a small square SVG tile. Its edge is 83 to 389 user units. The tile has one filter chain: `feTurbulence` (`fractalNoise`, `stitchTiles='stitch'`), then `feColorMatrix`, then `feComponentTransfer`. The SVG is encoded as an inline `data:image/svg+xml` URL. Each data URL is about 1 KB.
- The base frequency is snapped to a whole number of cycles per tile, so the tiles join without seams.
- Each layer paints one color, with alpha taken from the noise. The colors are mixes of the user tint and fixed warm (cork) or cool (magnetic) tones.
- Lighting, falloff and the magnetic satin reflection are CSS `linear-gradient` and `radial-gradient` layers that stay fixed to the viewport.

## Authorship and license

The texture parameters, seeds and gradients are original work written for this project. They do not copy or trace any photograph, texture pack or third-party asset. `feTurbulence` is a standard SVG filter that the browser renders locally. No license from a third party applies.

## Network and size

- No remote URL, font or image is used. The SVG namespace string is only an identifier and is never fetched.
- Asset bundle size added by this feature: 0 bytes of image files. The texture source is part of the JavaScript bundle.
