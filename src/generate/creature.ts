import { z } from "zod";

import { randomBag, randomByWeight, randomInArray } from "../util/index.ts";
import { visitPixels } from "./sprites.ts";

import headPosesJson from "../data/head-poses.json" with { type: "json" };
import partsJson from "../data/parts.json" with { type: "json" };

type Point = [x: number, y: number];

const SLOTS = [
  "body",
  "neck",
  "legs",
  "tail",
  "wings",
  "arms",
  "head",
  "horn",
  "crest",
  "fin",
] as const;
type Slot = (typeof SLOTS)[number];

const POSES = [
  "normal",
  "dash",
  "bite1",
  "bite2",
  "bite3",
  "chew",
  "swallow",
  "hurt",
  "jump",
] as const;
type Pose = (typeof POSES)[number];

const slotSchema = z.enum(SLOTS);
const poseSchema = z.enum(POSES);
const pointSchema = z.tuple([z.int(), z.int()]);
const colourSchema = z.string().regex(/^#[0-9a-f]{6}( #[0-9a-f]{6}){11}$/);

const jointsSchema = z.partialRecord(
  slotSchema,
  z.strictObject({
    at: pointSchema,
    type: z.string(),
    chance: z.number().min(0).max(1).default(1),
    unless: slotSchema.optional(),
  }),
);

const pieceSchema = z.strictObject({
  sx: z.int(),
  sy: z.int(),
  w: z.int(),
  h: z.int(),
  x: z.int(),
  y: z.int(),
  /** horns/crests: true if they paint behind the head. other stuff: true if it paints last */
  back: z.literal(true).optional(),
  /** tools also keep the colours in the sheet instead of being recoloured */
  unpaletted: z.literal(true).optional(),
});
export type Piece = z.infer<typeof pieceSchema>;

const partsSchema = z.strictObject({
  sheetColours: colourSchema,
  palettes: z.array(colourSchema).min(1),
  frames: z.record(
    z.string(),
    z.strictObject({
      weight: z.int().positive(),
      habitat: z.enum(["land", "water"]),
      joints: jointsSchema,
      /** no need to order horns and crests, they're always either before or after head */
      order: z.array(slotSchema.exclude(["horn", "crest"])),
    }),
  ),
  parts: z.record(
    slotSchema,
    z.record(
      z.string(),
      z.strictObject({
        fits: z.array(z.string()).min(1),
        joints: jointsSchema.default({}),
        pieces: z.array(pieceSchema).min(1),
      }),
    ),
  ),
});

const { sheetColours, palettes, frames, parts } = partsSchema.parse(partsJson);

const headPosesSchema = z.strictObject({
  weights: z.record(poseSchema, z.int().nonnegative()),
  /** normal pose is in parts.json and not head-poses.json */
  parts: z.partialRecord(
    slotSchema,
    z.record(z.string(), z.partialRecord(poseSchema, z.array(pieceSchema).min(1))),
  ),
  /** offsets for weird heads */
  nudges: z.array(
    z.strictObject({
      slot: slotSchema,
      part: z.string(),
      heads: z.array(z.string()).min(1),
      poses: z.array(poseSchema).optional(),
      by: pointSchema,
    }),
  ),
});

const headPoses = headPosesSchema.parse(headPosesJson);

const frameWeights = Object.fromEntries(
  Object.entries(frames).map(([name, frame]) => [name, frame.weight]),
);

export function makeCreature() {
  const frame = frames[randomByWeight(frameWeights)]!;
  const pose = randomByWeight(headPoses.weights);

  const joints = { ...frame.joints };
  const placed: Partial<Record<Slot, { name: string; pieces: Piece[] }>> = {};
  const piecesOf = (slot: Slot) => placed[slot]?.pieces ?? [];

  for (const slot of SLOTS) {
    const joint = joints[slot];
    if (!joint || (joint.unless && placed[joint.unless]) || Math.random() >= joint.chance) continue;

    const options = Object.entries(parts[slot]).filter(([, part]) =>
      part.fits.includes(joint.type),
    );
    // tails are tried in random order until one fits the torso
    const candidates = randomBag(options, slot === "tail" ? options.length : 1);
    const torso = [...piecesOf("legs"), ...piecesOf("body")];
    for (const [name, part] of candidates) {
      const at = slot === "tail" ? fitTail(torso, part.pieces, joint.at) : joint.at;
      if (!at) continue;

      // human heads don't turn in these bites, so their horns stay in place
      const isStill =
        placed.head?.name.startsWith("Primate/Human") && (pose === "bite2" || pose === "bite3");
      const partPose = isStill ? "normal" : pose;

      const pieces = headPoses.parts[slot]?.[name]?.[partPose] ?? part.pieces;
      const [nudgeX, nudgeY] = findNudge(slot, name, partPose, placed.head?.name);
      placed[slot] = {
        name,
        pieces: pieces.map((p) => ({ ...p, x: p.x + at[0] + nudgeX, y: p.y + at[1] + nudgeY })),
      };
      for (const child of SLOTS) {
        const next = part.joints[child];
        if (next) joints[child] = { ...next, at: [next.at[0] + at[0], next.at[1] + at[1]] };
      }
      break;
    }
  }

  const front = (slot: Slot) => piecesOf(slot).filter((p) => !p.back);
  const back = (slot: Slot) => piecesOf(slot).filter((p) => p.back);

  const pieces: Piece[] = [];
  for (const slot of frame.order) {
    if (slot === "head") {
      pieces.push(...front("horn"), ...front("crest"), ...front("head"));
      pieces.push(...back("horn"), ...back("crest"));
    } else {
      pieces.push(...front(slot));
    }
  }
  pieces.push(...frame.order.flatMap(back));

  const palette = randomInArray(palettes).split(" ");
  return {
    habitat: frame.habitat,
    pieces,
    colours: new Map(sheetColours.split(" ").map((colour, i) => [colour, palette[i] ?? colour])),
  };
}

function findNudge(slot: Slot, part: string, pose: Pose, head = ""): Point {
  for (const nudge of headPoses.nudges) {
    if (nudge.slot !== slot || nudge.part !== part || !nudge.heads.includes(head)) continue;
    if (!nudge.poses || nudge.poses.includes(pose)) return nudge.by;
  }
  return [0, 0];
}

// how far the tail is allowed to slide from the joint
const TAIL_REACH = 11;
// a tail whose best position scores worse than this looks broken
const TAIL_WORST_SCORE = 8;

// cursed scorer for finding best tail placement
function fitTail(torso: Piece[], tail: Piece[], joint: Point): Point | undefined {
  const edgeMap = (pieces: Piece[]) => {
    const map = new Map<string, boolean>();
    visitPixels(pieces, (x, y, rgb) => {
      map.set(`${x},${y}`, (rgb >> 16) + ((rgb >> 8) & 255) + (rgb & 255) > 260);
    });
    return map;
  };

  const torsoSkin = edgeMap(torso);
  const root = [...edgeMap(tail)]
    .map(([key, skin]) => ({ x: Number(key.split(",")[0]), y: Number(key.split(",")[1]), skin }))
    .filter(({ x }) => x === -1)
    .toSorted((a, b) => a.y - b.y);
  const top = root[0]?.y ?? 0;

  let best: { score: number; p: Point } | undefined;
  for (let x = joint[0] - TAIL_REACH; x <= joint[0] + TAIL_REACH; x++) {
    for (let y = joint[1] - top - TAIL_REACH; y <= joint[1] - top; y++) {
      // torso pixels right behind the root
      const behind = root.map((r) => torsoSkin.get(`${x},${y + r.y}`));
      const bare = behind.filter((skin) => skin === undefined).length;
      const outlined = root.filter((r, i) => r.skin && behind[i] === false).length;
      // how far the back rises above the tail
      let step = 0;
      while (step < 12 && torsoSkin.has(`${x},${y + top - 1 - step}`)) step++;
      // torso hidden by the tail
      const hidden = root.flatMap((r) => [1, 2, 3, 4].map((d) => `${x - d},${y + r.y}`));
      const covered = hidden.filter((key) => torsoSkin.has(key)).length;

      const distance = Math.abs(x - joint[0]) + Math.abs(y + top - joint[1]);
      const score = bare * 6 + step * 1.5 + outlined * 0.7 + covered * 0.25 + distance * 0.05;
      if (score < (best?.score ?? TAIL_WORST_SCORE)) best = { score, p: [x, y] };
    }
  }
  return best?.p;
}
