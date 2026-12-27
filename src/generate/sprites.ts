import { join } from "path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";

import type { Piece } from "./creature.ts";

const image = await loadImage(join(import.meta.dirname, "../data/parts.png"));

const sheetContext = createCanvas(image.width, image.height).getContext("2d");
sheetContext.drawImage(image, 0, 0);
const sheet = sheetContext.getImageData(0, 0, image.width, image.height);

export function visitPixels(
  pieces: Piece[],
  visit: (x: number, y: number, rgb: number, piece: Piece) => void,
): void {
  for (const piece of pieces.toReversed()) {
    for (let y = 0; y < piece.h; y++) {
      for (let x = 0; x < piece.w; x++) {
        const i = ((piece.sy + y) * sheet.width + piece.sx + x) * 4;
        const [r = 0, g = 0, b = 0, alpha = 0] = sheet.data.subarray(i, i + 4);
        if (alpha > 0) visit(piece.x + x, piece.y + y, (r << 16) | (g << 8) | b, piece);
      }
    }
  }
}

export function drawPieces(
  pieces: Piece[],
  colours: Map<string, string>,
): { canvas: Canvas; left: number; top: number } {
  const left = Math.min(...pieces.map((p) => p.x));
  const top = Math.min(...pieces.map((p) => p.y));
  const canvas = createCanvas(
    Math.max(...pieces.map((p) => p.x + p.w)) - left,
    Math.max(...pieces.map((p) => p.y + p.h)) - top,
  );
  const context = canvas.getContext("2d");
  visitPixels(pieces, (x, y, rgb, piece) => {
    const colour = `#${rgb.toString(16).padStart(6, "0")}`;
    context.fillStyle = (piece.unpaletted ? undefined : colours.get(colour)) ?? colour;
    context.fillRect(x - left, y - top, 1, 1);
  });
  return { canvas, left, top };
}
