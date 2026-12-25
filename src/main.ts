import { writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { setTimeout } from "timers/promises";
import { close as flushSentry } from "@sentry/node";
import { twoot } from "twoot";

import { MASTODON_SERVER, MASTODON_TOKEN, BSKY_USERNAME, BSKY_PASSWORD } from "./env.ts";
import { makeStatus } from "./status.ts";

export const tmp = tmpdir();
export let tmpFileCounter = 0;

async function main() {
  const { canvas } = await makeStatus();

  const buffer = canvas.toBuffer("image/png");

  const resultSets = await Promise.allSettled([
    twoot(
      {
        status: "",
        media: [{ buffer }],
      },
      [
        {
          type: "mastodon",
          server: MASTODON_SERVER,
          token: MASTODON_TOKEN,
        },
        {
          type: "bsky",
          username: BSKY_USERNAME,
          password: BSKY_PASSWORD,
        },
      ],
    ),
  ]);

  for (const results of resultSets) {
    if (results.status === "rejected") {
      console.error(`Failure when twooting: ${String(results.reason)}`);
    } else {
      for (const res of results.value) {
        switch (res.type) {
          case "mastodon":
            console.log(`tooted at ${res.status.url}`);
            break;
          case "bsky":
            console.log(`skeeted at ${res.status.uri}`);
            break;
          case "error":
            console.error(`error while tooting:\n${res.message}`);
            break;
          default:
            console.error(`unexpected value:\n${JSON.stringify(res)}`);
        }
      }
    }
  }
}

const argv = process.argv.slice(2);

if (argv.includes("local")) {
  console.log("Running locally!");
  const createAndSave = async () => {
    const { canvas } = await makeStatus();

    const filename = join(tmp, `evobot_${tmpFileCounter++}.png`);

    await writeFile(filename, canvas.toBuffer("image/png"));
    console.log(`"file://${filename}\n`);
  };

  while (true) {
    await createAndSave();
    await setTimeout(1000);
  }
}

await main();
await flushSentry(2000);
