// ARCHITECTURE: load a repo's model data — one YAML per declared layer (optional),
// its Markdown companion and the package-owned schema — into the docs the
// generator, checks and queries share.
// Wiring: generate.mjs, checks.mjs, coverage.mjs, cli.mjs; the data dir and the
// per-layer Markdown file come from modev.config.json's `model` section.
// Order: one read per layer; a layer with no YAML is simply absent (a repo may
// adopt the model one layer at a time); no loader writes.
// Invariants: a row's line is its `- id:` line; a missing Markdown file is not a
// crash (the generator reports it); the schema is the package's, never a repo copy.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseYaml } from "./yaml.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = path.join(HERE, "schema.json");

/** The repo-relative YAML path for one layer. */
export function modelDataPath(config, layer) {
  return path.join(config.model.dataDir, `${layer}-model.yaml`);
}

/**
 * Load the model docs, schema and config.
 * @post `docs` has one entry per layer whose YAML exists; undefined when the repo
 *       has no model data at all.
 */
export function loadModels(root, config) {
  const docs = [];
  for (const layer of config.layers) {
    const yamlRel = modelDataPath(config, layer);
    const yamlPath = path.join(root, yamlRel);
    if (!existsSync(yamlPath)) continue;
    const text = readFileSync(yamlPath, "utf8");
    const doc = parseYaml(text);
    const lineOfId = new Map();
    text.split("\n").forEach((line, index) => {
      const match = /^\s*-\s*id:\s*"?([^"\n]+)"?/.exec(line);
      if (match) lineOfId.set(match[1], index + 1);
    });
    const markdownRel = config.modelFiles[layer];
    const markdownPath = path.join(root, markdownRel);
    docs.push({
      layer,
      yamlRel,
      markdownRel,
      text,
      doc,
      lineOfId,
      markdown: existsSync(markdownPath) ? readFileSync(markdownPath, "utf8") : undefined,
    });
  }
  if (docs.length === 0) return undefined;
  const schema = JSON.parse(readFileSync(SCHEMA, "utf8"));
  return { root, config, docs, schema };
}
