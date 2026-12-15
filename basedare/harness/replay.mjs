import { evaluateLearningReplay } from "./learning-replay.mjs";

// Offline review input from stdin; do not connect to an account, collector or model.
try {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 65_536) throw Error("Replay input is too large.");
    chunks.push(chunk);
  }
  const report = evaluateLearningReplay(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} catch {
  process.stderr.write("Supply a bounded, sanitized V1 observation replay with a review record. No input content is echoed.\n");
  process.exitCode = 1;
}
