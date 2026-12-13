# Credits

TARMAC's code, circuits, scenery, physics, audio and customization studio are original. The twelve car bodies in `public/models/` are third-party models reused under public Creative Commons licences: seven under [CC0](https://creativecommons.org/publicdomain/zero/1.0/), three under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and two under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). They are distributed here with only the runtime changes described below; the geometry is unmodified apart from the Omni's baked wheel split.

The first five bodies come from the asset set published with [LibreCorsa](https://librecorsa.org/cars). LibreCorsa's code is AGPL-3.0; its car assets keep their own licences. The Porsche, Ferrari, Omni and coupe are separate CC0 models, as are the VXR-12, E-GT and V8 '69 by tevy.dev. No LibreCorsa code, circuit, sound, livery texture set branding or logo is used.

## Licence summary

- **CC0:** 911 GT3 RS, 296 GT3, OMNI, TARMAC GT, VXR-12, E-GT, V8 '69. No attribution required; credits are provided as a courtesy.
- **CC BY 4.0:** LC26, LC25, LC-LMDH. Commercial use is allowed with attribution.
- **CC BY-NC-SA 4.0:** M4 GT3, AMG GT3. Non-commercial use only; adaptations must be shared under the same licence.
- TARMAC is distributed as a free, non-commercial project. If you intend to monetise a build, remove `public/models/bmw/` and `public/models/amg/`, or obtain separate permission from the model authors. The ten other bodies are CC0 or CC BY and can stay with the required credits.
- The AMG GT3 carries its original Red Bull Racing livery as supplied by the model author. TARMAC is not affiliated with Red Bull, Mercedes-AMG, BMW, Porsche, Ferrari or Suzuki.

---

## LC26 Prototype — `public/models/f26/f26.glb`

- **Model:** “F1 2026 concept (polygon model)”
- **Author:** Qvist Designs — https://qvistdesigns.framer.website/
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Steering wheel:** from the AM26 model by **DeX** — https://skfb.ly/pKNCK — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Upstream changes (LibreCorsa):** reoriented to metres, simplified from about 1.16M to about 165k triangles, wheels split into rim and tyre, wing flaps and suspension parts cut free, grey model painted in livery zones, AM26 steering wheel, shift lights and display fitted.
- **TARMAC changes:** paint-zone materials recoloured at runtime by the paint studio; existing wheel and steering nodes re-rigged for rotation; cockpit, bumper and chase cameras read from the embedded metadata. No mesh edits.

## LC25 Prototype — `public/models/f25/f25.glb`

- **Model:** “F1 2025 McLaren MCL39”
- **Author:** shunqi — https://sketchfab.com/3d-models/f1-2025-mclaren-mcl39-c6194270002b401bb25be7e35ab56e34
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Steering wheel:** from the AM26 model by **DeX** — https://skfb.ly/pKNCK — [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Upstream changes (LibreCorsa):** reoriented and normalised to metres on `y = 0` (wheelbase 3.5684 m), simplified from about 1.09M to about 196k triangles and meshopt-compressed, wheels split into rim and tyre with front wake deflectors on the steering pivots, rear DRS flap separated and hinged, team and sponsor textures replaced with livery zones and baked vertex AO, AM26 steering wheel fitted.
- **TARMAC changes:** paint-zone materials recoloured at runtime by the paint studio; existing wheel and steering nodes re-rigged for rotation; cockpit, bumper and chase cameras read from the embedded metadata. No mesh edits.

## LC-LMDH — `public/models/lmdh/lmdh.glb`

- **Model:** Porsche 963 LMDh hypercar (LMDh prototype)
- **Author:** kilianhoffmann13 — https://sketchfab.com/kilianhoffmann13
- **Source:** https://sketchfab.com/3d-models/porsche-963-lmdh-hypercar-d786aa263a804254aa92543dda11dba0
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- **Upstream changes (LibreCorsa):** livery, numbers and marks removed and the body repainted; air-jack animation dropped; cut from about 912k to about 90k triangles; scaled to a 3.148 m wheelbase; wheels (rim and tyre) and steering wheel separated into rig nodes.
- **TARMAC changes:** paint-zone materials recoloured at runtime by the paint studio; existing wheel nodes re-rigged for rotation; cockpit, bumper and chase cameras read from the embedded metadata. No mesh edits.

## BMW M4 GT3 Evo — `public/models/bmw/bmw.glb`

- **Model:** “2025 BMW M4 GT3 EVO G82”
- **Author:** Ddiaz Design — https://sketchfab.com/ddiaz-design
- **Source:** https://sketchfab.com/3d-models/2025-bmw-m4-gt3-evo-g82-113f83dd87064697a5ec2511d280b9d5
- **Licence:** [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- **Upstream changes (LibreCorsa):** converted from the Sketchfab source to a meshopt-compressed GLB, wheels split into rim and tyre rig nodes, wheel centres and tyre dimensions recorded in metadata.
- **TARMAC changes:** body-paint material recoloured at runtime by the paint studio; existing wheel nodes re-rigged for rotation; cockpit, bumper and chase cameras read from the embedded metadata. No mesh edits. The runtime-recoloured model is offered under the same CC BY-NC-SA 4.0 terms.

## Mercedes-AMG GT3 Evo — `public/models/amg/amg.glb`

- **Model:** Mercedes-AMG GT3 with Red Bull Racing livery
- **Base model:** Vecarz — https://sketchfab.com/3d-models/mercedes-amg-gt3-wwwvecarzcom-6a3f7e3455064721b74b7f0b66427a07
- **Livery and conversion:** VTX — https://sketchfab.com/3d-models/mercedes-amg-gt3-red-bull-racing-035f061cb6624effbc483d5f9b5ecaba
- **Licence:** [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- **Upstream changes (LibreCorsa):** converted to a meshopt-compressed GLB, wheels split into rim and tyre rig nodes, steering node separated, wheel centres and tyre dimensions recorded in metadata.
- **TARMAC changes:** wheel rig re-used for rotation; cockpit, bumper and chase cameras read from the embedded metadata. The factory livery is retained. No mesh edits.

## Porsche 911 GT3 RS (992) — `public/models/porsche/porsche.glb`

- **Model:** “Porsche 911 GT3 RS (992)”
- **Author:** WillItBlender — https://willitblender.dev
- **Source:** https://willitblender.dev/assets/631920c3-eed7-415e-a7b6-c936a14dd682
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the `Racing yellow clearcoat` body-paint material is recoloured at runtime by the paint studio; the `wheel_front_L` / `wheel_front_R` / `wheel_rear_L` / `wheel_rear_R` hub nodes are re-rigged on steering and spin pivots; cockpit, bumper and chase cameras are hand-tuned for this body. No mesh edits.

## Ferrari 296 GT3 — `public/models/ferrari/ferrari.glb`

- **Model:** “Ferrari 296 GT3”
- **Author:** WillItBlender — https://willitblender.dev
- **Source:** https://willitblender.dev/assets/ce56c392-78e3-4572-b3ab-f5b9e50d1f0c
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the model is rotated 90° at load time so its nose faces the game's forward axis; `RossoCorsa`, `StripeWhite` and `Verde` paint materials are recoloured at runtime; the loose tyre and rim meshes are grouped onto four wheel pivots; cockpit, bumper and chase cameras are hand-tuned. No mesh edits.

## Maruti Omni (Suzuki Every) — `public/models/omni/omni.glb`

- **Model:** “PSX Japanese Car” (Suzuki Every wagon)
- **Author:** PSX Retro Assets — https://psx-retro-assets.itch.io
- **Source:** https://psx-retro-assets.itch.io/psx-japanese-car
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The author asks for a comment on the asset page if it is used; this credit serves that purpose.
- **Name note:** the Suzuki Every was sold in India as the Maruti Omni. TARMAC presents this body as the Maruti Omni and credits both names.
- **TARMAC changes:** scaled to 0.92 and rotated 90° at load time; the single baked body mesh is split at runtime so its four wheel-disc islands become separate steering/spin pivots while the rest stays on the body; the model's baked paint is retained, so the livery swatches are disabled. No texture or vertex edits beyond the wheel split.

## TARMAC GT coupe — `public/models/coupe/coupe.glb`

- **Model:** “Sports Coupe (red)”
- **Author:** WillItBlender — https://willitblender.dev
- **Source:** https://willitblender.dev/assets/fdfb85f7-0b50-43f7-a1a4-4e38ffccedce
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the `paint_red` body material and `caliper` accent are recoloured at runtime; the separate wheel part meshes are grouped onto four wheel pivots; cockpit, bumper and chase cameras are hand-tuned. No mesh edits.

## TARMAC VXR-12 — `public/models/supercar/supercar.glb`

- **Model:** “Mid-Engine Supercar”
- **Author:** tevy.dev — https://tevy.dev
- **Source:** https://tevy.dev/models/supercar
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the `paint` body material is recoloured at runtime, `caliper` is used as the accent zone and caliper role, the `rim_paint` / `rim_machined` materials are recoloured by the wheel studio, and the model's wheel nodes are re-rigged on steering and spin pivots. Presented as the fictional TARMAC VXR-12. No mesh edits.

## TARMAC E-GT — `public/models/electricgt/electricgt.glb`

- **Model:** “Electric Grand Tourer”
- **Author:** tevy.dev — https://tevy.dev
- **Source:** https://tevy.dev/models/electric-gt
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the `paint` and `paint_body` materials are recoloured at runtime, `caliper` is the accent and caliper role, and the wheels are re-rigged. Uses the synthesized EV engine voice. Presented as the fictional TARMAC E-GT. No mesh edits.

## TARMAC V8 '69 — `public/models/muscle/muscle.glb`

- **Model:** “Muscle Car”
- **Author:** tevy.dev — https://tevy.dev
- **Source:** https://tevy.dev/models/muscle-car
- **Licence:** [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
- **TARMAC changes:** the `paint` / `paint_body` body material, the `stripe_body` secondary and the `caliper` accent are recoloured at runtime; the wheel nodes are re-rigged on steering and spin pivots; cockpit, bumper and chase cameras are hand-tuned. Presented as the fictional TARMAC V8 '69. No mesh edits.

---

## Fonts

**Chakra Petch** by Cadson Demak, bundled in `src/fonts/`, is licensed under the [SIL Open Font License 1.1](https://scripts.sil.org/OFL).

## Trademarks

TARMAC is not affiliated with LibreCorsa, Formula 1, the FIA, McLaren, Porsche, BMW, Mercedes-AMG, Red Bull Racing, Ferrari, Suzuki, Maruti, tevy.dev or any motorsport team. Car and circuit names are used only to identify the vehicles and layouts involved. The TARMAC circuits, paint schemes, studio and branding are original.
