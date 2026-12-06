import { isTopicDocSafe } from "../contentSafety.js";

const ATLAS_INDEX = "default";

const FIELD_BOOSTS = {
  post: [
    { path: "contentRef.title", boost: 12 },
    { path: "entities.title", boost: 12 },
    { path: "pollOptions.text", boost: 6 },
    { path: "content", boost: 1 },
  ],
  wheel: [
    { path: "title", boost: 12 },
    { path: "data.label", boost: 6 },
    { path: "data.text", boost: 6 },
    { path: "data.option", boost: 6 },
    { path: "description", boost: 1 },
  ],
  list: [
    { path: "name", boost: 12 },
    { path: "items.name", boost: 6 },
    { path: "items.word", boost: 6 },
    { path: "description", boost: 1 },
  ],
  topic: [
    { path: "title.default", boost: 12 },
    { path: "title.english", boost: 12 },
    { path: "title.romaji", boost: 10 },
    { path: "title.localized", boost: 10 },
    { path: "title.original", boost: 10 },
    { path: "title.native", boost: 10 },
    { path: "slug", boost: 8 },
    { path: "description", boost: 1 },
    { path: "tags", boost: 1 },
  ],
};

export function buildFeedSearchStage(query, docType, searchAfter, sortByRecent = false) {
  const fields = FIELD_BOOSTS[docType];
  if (!fields) throw new Error(`Unsupported Atlas feed search type: ${docType}`);

  const search = {
    index: ATLAS_INDEX,
    compound: {
      should: fields.map(({ path, boost }) => ({
        text: {
          query,
          path,
          score: { boost: { value: boost } },
        },
      })),
      minimumShouldMatch: 1,
    },
  };

  if (searchAfter) search.searchAfter = searchAfter;
  if (sortByRecent) search.sort = { createdAt: -1 };
  return { $search: search };
}

export async function runFeedAtlasSearch(
  model,
  query,
  docType,
  match,
  searchAfter,
  limit,
  projection = {},
  sortByRecent = false
) {
  const pipeline = [
    buildFeedSearchStage(query, docType, searchAfter, sortByRecent),
    { $match: match },
    {
      $project: {
        ...projection,
        _id: 1,
        _searchScore: { $meta: "searchScore" },
        _searchSequenceToken: { $meta: "searchSequenceToken" },
      },
    },
    { $limit: limit },
  ];

  const docs = await model.aggregate(pipeline);
  const results = docs || [];
  if (results.some((doc) => typeof doc._searchSequenceToken !== "string")) {
    throw new Error("Atlas Search did not return a continuation token for every result.");
  }
  return docType === "topic" ? results.filter(isTopicDocSafe) : results;
}

