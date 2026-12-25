import { createCanvas } from "@napi-rs/canvas";

import { makeCreature } from "./generate/creature.ts";
import { pickScene } from "./generate/scene.ts";
import { drawPieces } from "./generate/sprites.ts";
import { clamp } from "./util/index.ts";

const WIDTH = 384;
const HEIGHT = 216;
const SCALE = 5;
const PAD_BELOW = 8;

export async function makeStatus() {
  const { pieces, colours, habitat } = makeCreature();
  const { canvas: sprite, left, top } = drawPieces(pieces, colours);
  const { image, spot } = await pickScene(habitat);

  const cropX = clamp(spot.x - WIDTH / 2, 0, image.width - WIDTH);
  const cropY = clamp(spot.y + PAD_BELOW - HEIGHT, 0, image.height - HEIGHT);

  const canvas = createCanvas(WIDTH * SCALE, HEIGHT * SCALE);
  const context = canvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  context.scale(SCALE, SCALE);
  context.translate(-cropX, -cropY);
  context.drawImage(image, 0, 0);

  context.translate(spot.x, spot.y);
  if (spot.x > cropX + WIDTH / 2) context.scale(-1, 1);
  context.drawImage(sprite, left, top);

  return { canvas };
}
