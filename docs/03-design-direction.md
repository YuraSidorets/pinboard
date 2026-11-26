# 03. Visual and interaction design direction

## Design principle

The board is the product. Controls should feel like useful tools placed around a physical workspace. Avoid oversized dashboards, decorative gradients in the UI chrome, gratuitous animation and illustrations that substitute for working objects.

## Visual reference (descriptive, not a supplied mockup)

Imagine a warm cork sheet viewed directly from above. Off-white index cards and a few yellow paper notes sit at subtly different angles. Small colored pushpin caps catch the light. Photographs have slightly uneven white margins. Thin red cotton strings run between pin centers and cast faint shadows. The same layout can become a clean, cool magnetic whiteboard with round magnets.

No perspective distortion or depth camera is needed. Keep the camera orthographic in effect, so text remains readable and coordinates predictable.

## Physical materials

| Object | Treatment |
|---|---|
| Cork | Fine irregular granules in several related tones, shallow texture, warm customizable tint. No obviously repeating large motifs. |
| Magnetic whiteboard | Smooth satin enamel, cool base tint, restrained broad reflection and subtle fine surface grain. Avoid mirror glare over text. |
| Paper | Matte surface, 1–2 px edge detail at 100% zoom, small local texture, soft cast shadow. Paper tint remains individually editable. |
| Sticky note | Slight lower-edge lift via shadow/gradient, subtle adhesive-strip suggestion, optional pale yellow default. |
| Index card | Faint ruled lines, restrained margin, paper color customization. |
| Photo card | White or tinted paper border, contained image, small caption area. Do not distort image aspect ratio. |
| Pushpin | Small cap with radial highlight, darker base and short cast shadow. Default cap about 12–16 world px; use a larger invisible hit area for usability. |
| Magnet | Round colored disk with subtle beveled edge and broad low shadow, approximately 20–24 world px. |
| Yarn | Thin matte stroke, slight color highlight, fine cast shadow, modest downward sag. Default dark red rather than neon red. |

Use consistent top-left illumination. Keep shadows subtle, especially when zoomed in. All material colors must remain recognizable after tinting. Provide an accessible visual focus/selection outline distinct from real-world shadows; show it only as needed.

Local procedural textures or original bundled image assets are allowed. Record their provenance. Keep texture assets compact (aim for tile assets below 256 KiB individually); do not fetch remote imagery. Prefer CSS and small tiles over a heavy rendering library.

## Layout

- Full-window board, edge to edge. Floating compact toolbar near the top center; board menu and name near top left; status and zoom near lower edge.
- Right-side floating inspector only when a note/string is selected or the user opens board settings. Can be dismissed. On 1280×720, the board should remain the dominant area.
- Floating UI uses a neutral, readable background and restrained shadow. Do not imitate cork texture on controls.
- Use system fonts. Note typography may use a system handwriting-style fallback for optional styling, but basic notes must remain readable. No external font requirement.
- Use tool icons with accessible names, plus labels or tooltips. Native color input plus an explicit hex field is acceptable. Do not rely solely on color to communicate active state.
- Editing mode should be obvious, with minimal interference from chrome. Long text is clipped or scrollable inside the editor rather than causing document geometry to change unexpectedly.
- At very low zoom, show simplified silhouettes if needed for performance. Text is naturally unreadable at 10%; it must become sharp and readable near 100%. Do not introduce separate semantic content levels in P0.

## Interaction details

- Selection: subtle outline around the selected card or a visible emphasis on the selected string. Highlight the first endpoint during connect mode.
- Drag: paper and fastener move together, yarn follows continuously. No arbitrary rotation or delayed movement during drag. Cursor changes to communicate the action.
- Connect: a thin preview follows the cursor, with no mutation until the second valid click. Make the next action clear via a small hint.
- Material switch: preserve layout and user colors; update automatic fasteners immediately. Avoid expensive transitions across the entire scene.
- Color controls: preview locally when appropriate, commit once on change/blur rather than flooding history with every intermediate color event.
- Error/status: concise and specific. A save failure remains visible, with export available. Do not use an always-present notification banner for normal operations.
- Reduced motion: no entrance/drag animations that impede precision. At rest, there is no animation loop.

## Visual review

Capture screenshots at 1440×900 and 1280×720 of the same demo board in cork and magnetic modes, at 100% and one close zoom. Include an active connection preview and a selected note inspector. Review for paper edges, coherent light direction, texture tiling, yarn endpoints, legibility, clipping and overlap. Compare at actual size, not only in a reduced screenshot.

This is a design direction, not a pixel-perfect reference. You can refine the visual values within these constraints without changing behavior or contracts.
