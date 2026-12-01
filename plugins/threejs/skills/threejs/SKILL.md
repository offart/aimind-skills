---
name: threejs
description: Three.js 3D on websites (r186). Scenes, geometry, materials, lighting, textures, loading models, animation, interaction, shaders, post-processing, performance, React Three Fiber.
---

# Three.js skills, in one package

These are the twelve Three.js skills published by the GitHub account CloudAI-X (github.com/CloudAI-X/threejs-skills) under the MIT licence. They were not written by the Three.js team. They are included here unchanged, from the repository's main branch as checked on 20 November 2026 (last change 19 October 2026), and target three.js r186.

One skill was left out, threejs-asset-pipeline, because it tells the AI to download and run packages from npm.

## How to use

- Before writing Three.js code, read the reference file for the topic at hand. Read another one only when the task reaches its topic.
- For a new scene, start with `references/threejs-fundamentals.md`.
- When a file names another skill, for example `threejs-loaders`, read `references/threejs-loaders.md`.
- `threejs-asset-pipeline` is not included. Where a file points to it, skip that pointer.

## The files

- `references/threejs-fundamentals.md`, scene setup: scenes and fog, cameras, the renderer and tone mapping, the animation loop, object hierarchies, transforms and cleanup.
- `references/threejs-geometry.md`, built-in shapes, 3D text, vertex buffers and attributes, merging, instancing, batching, point clouds and lines.
- `references/threejs-materials.md`, choosing and configuring materials, from unlit to PBR and toon, blending, environment response, and the node-material equivalents.
- `references/threejs-lighting.md`, light types and physical units, shadow maps, HDR environment lighting, light probes and lighting performance.
- `references/threejs-textures.md`, image loading, color spaces, UV channels and transforms, texture types from canvas to HDR and KTX2, render targets and texture memory.
- `references/threejs-loaders.md`, loading glTF with Draco, meshopt and KTX2, other model formats, textures, HDR and EXR environments, progress, caching, cloning and disposal.
- `references/threejs-animation.md`, keyframe, skeletal and morph-target animation, procedural motion and clip blending.
- `references/threejs-interaction.md`, picking with raycasting, camera controls, transform gizmos, drag, hover and box selection.
- `references/threejs-shaders.md`, custom GLSL vertex and fragment shaders, extending built-in materials, and the same effects with TSL on WebGPU.
- `references/threejs-postprocessing.md`, composer pass chains, built-in renderer effects and the WebGPU node pipeline, such as bloom, depth of field and ambient occlusion.
- `references/threejs-performance.md`, measuring and optimizing speed, render statistics, fewer draw calls, LOD, fill rate, shadows and CPU work per frame.
- `references/threejs-react-three-fiber.md`, three.js scenes in React with React Three Fiber and drei.

## Licence

MIT, Copyright (c) 2026 CloudAI-X. The full text is in `LICENSE`.
