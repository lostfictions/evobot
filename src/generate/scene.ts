import { join } from "path";
import { loadImage } from "@napi-rs/canvas";
import { z } from "zod";

import { randomInArray } from "../util/index.ts";

import scenesJson from "../data/panoramas/scenes.json" with { type: "json" };
const panoDir = join(import.meta.dirname, "../data/panoramas");

const scenesSchema = z
  .array(
    z.strictObject({
      image: z.string(),
      type: z.enum(["land", "water"]),
      /** position to place bottom center of sprite */
      spots: z.array(z.strictObject({ x: z.int(), y: z.int() })).min(1),
    }),
  )
  .min(1);

const scenes = scenesSchema.parse(scenesJson);

export async function pickScene(type: "land" | "water") {
  const scene = randomInArray(scenes.filter((s) => s.type === type));
  const path = join(panoDir, scene.image);
  return { name: scene.image, image: await loadImage(path), spot: randomInArray(scene.spots) };
}
