/**
 * Configure the static Atlas Search discovery indexes used by search.
 *
 * Usage:
 *   node scripts/configure-atlas-discovery-indexes.mjs
 *   node scripts/configure-atlas-discovery-indexes.mjs --apply
 *
 * This creates or updates the default Atlas Search indexes used by discovery
 * and search. Synonym support is intentionally deferred.
 */

import "dotenv/config";
import mongoose from "mongoose";

const APPLY = process.argv.includes("--apply");

function textField() {
  return {
    type: "string",
    analyzer: "lucene.standard",
    store: false,
    indexOptions: "positions",
  };
}

function autocompleteField() {
  return [
    textField(),
    {
      type: "autocomplete",
      analyzer: "lucene.standard",
      tokenization: "edgeGram",
      minGrams: 2,
      maxGrams: 15,
    },
  ];
}

function documentField(fields) {
  return { type: "document", fields };
}

function objectIdField() {
  return { type: "objectId" };
}

function booleanField() {
  return { type: "boolean" };
}

function dateField() {
  return { type: "date" };
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

async function waitForSearchIndex(collection, name, previousVersion = null) {
  const deadline = Date.now() + 5 * 60 * 1000;

  while (Date.now() < deadline) {
    let target = null;
    for await (const index of collection.listSearchIndexes()) {
      if (index.name === name) {
        target = index;
        break;
      }
    }

    const currentVersion = target?.latestDefinitionVersion?.version ?? null;
    const versionAdvanced =
      previousVersion === null ||
      (currentVersion !== null && currentVersion > previousVersion);

    if (versionAdvanced && target?.status === "FAILED") {
      const details = target.statusDetail
        ?.map((detail) => detail.message || detail.stagedIndex?.message)
        .filter(Boolean)
        .join("; ");
      throw new Error(
        `Atlas Search index ${collection.collectionName}.${name} failed to build: ${details || "unknown error"}`
      );
    }
    if (
      versionAdvanced &&
      target?.status === "READY" &&
      target.queryable !== false
    ) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  throw new Error(`Timed out waiting for Atlas Search index ${collection.collectionName}.${name}.`);
}

const EXISTING_INDEX_DEFINITIONS = {
  posts: {
    mappings: {
      dynamic: false,
      fields: {
        content: textField(),
        contentRef: documentField({ title: textField() }),
        entities: documentField({ title: textField() }),
        pollOptions: documentField({ text: textField() }),
      },
    },
  },
  wheels: {
    mappings: {
      dynamic: false,
      fields: {
        title: autocompleteField(),
        description: textField(),
        data: documentField({
          text: textField(),
          option: textField(),
          label: textField(),
        }),
      },
    },
  },
  unifiedlists: {
    mappings: {
      dynamic: false,
      fields: {
        name: textField(),
        description: textField(),
        items: documentField({
          name: textField(),
          word: textField(),
        }),
      },
    },
  },
};

async function run() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set.");
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;

  try {
    if (APPLY) {
      // Drop topicpages.default if present to free up an M0 slot (3 max)
      const topicColl = db.collection("topicpages");
      for await (const idx of topicColl.listSearchIndexes()) {
        if (idx.name === "default") {
          console.log("Dropping topicpages.default to free up M0 slot...");
          await topicColl.dropSearchIndex("default");
          console.log("Dropped topicpages.default.");
          break;
        }
      }
    }

    const indexOrder = ["posts", "wheels", "unifiedlists"];
    for (const collectionName of indexOrder) {
      const definition = EXISTING_INDEX_DEFINITIONS[collectionName];
      const collection = db.collection(collectionName);
      const existing = [];
      for await (const index of collection.listSearchIndexes()) {
        if (index.name === "default") existing.push(index);
      }

      if (APPLY) {
        const unchangedAndReady =
          existing.length > 0 &&
          existing[0].status === "READY" &&
          existing[0].queryable !== false &&
          stableStringify(existing[0].latestDefinition) ===
            stableStringify(definition);
        console.log(
          `Apply ${collectionName}.default: ` +
            (unchangedAndReady
              ? "unchanged"
              : existing.length
                ? "update"
                : "create")
        );
        if (unchangedAndReady) continue;

        const previousVersion =
          existing[0]?.latestDefinitionVersion?.version ?? null;
        if (existing.length) {
          await collection.updateSearchIndex("default", definition);
        } else {
          await collection.createSearchIndex({
            name: "default",
            type: "search",
            definition,
          });
        }
        await waitForSearchIndex(
          collection,
          "default",
          existing.length ? previousVersion : null
        );
      } else {
        console.log(
          `Plan ${collectionName}.default: ` +
            (existing.length ? "update" : "create")
        );
      }
    }

  } finally {
    await mongoose.disconnect();
  }
}

try {
  await run();
} catch (error) {
  console.error("Atlas discovery configuration failed:", error);
  process.exitCode = 1;
}
