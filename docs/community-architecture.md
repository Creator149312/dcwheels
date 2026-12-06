# Community Architecture Decision

Status: Phases 1-6 implemented; admins curate communities, creators can associate activities with Communities, and discovery/profile engagement includes community-aware features.
Baseline date: 2026-11-02.

## Baseline

`npm run build` completed successfully before implementation. Next.js compiled the application and generated all 649 static pages. Existing React Hook dependency warnings and dynamic-route diagnostics appeared in the output; they did not fail the build. Use this result as the comparison point for later phases.

## Definitions

- **Category:** A broad discovery surface. `/anime`, `/movie`, `/game`, and `/character` remain category pages.
- **Subject:** One catalog entity, such as an anime, movie, game, or character. Existing `/{type}/{slug}` routes remain subject pages backed by `TopicPage`.
- **Community:** A curated social home for a broader fandom, such as Spider-Man. It is separate from `TopicPage` and can relate to multiple subjects.
- **Activity:** A creator-authored post, poll, wheel, list, or quiz. The creator selects at most one optional destination: a Topic Page, a Community, or neither. Topic Page activities may also store their active primary Community as a derived feed-routing field. List items remain content, not destinations.
- **Creator:** The user who authored an activity. Every activity remains attributable to its creator and profile.
- **Tag:** A cross-cutting label or facet, not a substitute for a community or subject relationship.

## Relationship Rules

1. Preserve existing category and subject routes; do not rename, redirect, or repurpose them as communities.
2. A community relates to existing subjects; it does not duplicate their catalog records or content.
3. An activity has one creator and one optional user-selected destination. Topic Page activities also store the active primary Community as a derived `communityId` for scalar Community feeds.
4. Activities without a destination remain valid and discoverable through creator and general feeds. Lists can also appear on a Topic Page when one of their items references that Topic Page's catalog entity.
5. Categories and tags do not automatically create communities.

## Curated Pilot

Start with three proposed communities, selected to test different subject relationships and existing activity formats. This is a structural pilot, not a claim that these are Spinpapa's highest-traffic fandoms.

| Community | Initial subject relationships | Existing evidence |
| --- | --- | --- |
| Naruto | Naruto anime subject; Naruto Uzumaki character subject; link other Naruto subjects only when matching catalog records exist. | Naruto anime and character entries are in category spotlight configuration. |
| One Piece | Existing One Piece anime and related subjects when present; connect existing One Piece wheels and lists as activities. | The live catalog has 25 matching subjects. |
| Pokémon | Matching anime, game, and character subjects when present; connect existing Pokémon wheels and lists as activities. | Pokémon picker wheel exists in `data/WheelData.js`. |

Before Phase 2 creates or associates records, verify each candidate subject against the live `TopicPage` collection and inspect matching activities. Missing subjects are not to be auto-created just to complete the pilot.

## Creation and Moderation

For the pilot, admins create and curate communities. Users may suggest a community, but suggestions require admin review before activation. Do not enable unrestricted user-created communities in the pilot.

Phase 2 provides draft, active, archived, and merged states; admin-only create, edit, activate, archive, and merge actions; and an idempotent pilot seeder. Pilot drafts are not inserted automatically: an admin must explicitly use **Seed pilot drafts**. The seed action does not overwrite existing records and skips identity collisions. Subject and activity associations were implemented in later phases.

## Phase 3: Community and Subject Links

`CommunitySubject` stores indexed many-to-many links between existing communities and existing `TopicPage` records. The admin manager searches and links only existing subjects, validates category compatibility, and supports unlinking. It never creates or rewrites subject records. Merging communities consolidates their subject links without duplicating subjects; duplicate links are collapsed.

The community directory is `/c`, and active communities have public `/c/{slug}` pages listing their linked subjects. `/communities` redirects to `/c`, while legacy `/communities/{slug}` paths redirect to `/c/{slug}`. Existing subject routes show links to their active communities. Draft and archived communities are not publicly visible, and merged community paths redirect to the active destination. Existing category routes, subject URLs, and subject metadata remain unchanged. No associations are pre-seeded; admins create them through the manager.

## Phase 4: Activity Associations and Feeds

Posts, wheels, and lists have optional scalar `topicPageId` and `communityId` fields. A user selects at most one destination; Topic Page activities also store their active primary Community as a derived `communityId`. Existing activity records remain valid and retain their original creator, ID, subject references, and URLs. Admins can search and link public activities without a Topic Page destination to a Community or exclude activities from a Community feed. Private or deleted linked activities remain manageable but are not returned in the public community feed. Merging communities transfers activity references to the destination without copying activity documents.

Active community pages use the shared cursor-paginated feed for public activities whose scalar `communityId` matches. Topic Page activities receive the active primary Community ID at write time, and admin changes to primary links or Community status synchronize that scalar field. The same scope powers followed Communities in For You, and client cache keys are isolated by community. Community slug/alias tags do not route activities.

Topic Page feeds show direct scalar `topicPageId` activity first. Lists also appear when their items reference the page's catalog entity. If that stage runs short, the feed continues with activity from the page's active primary Community and its linked Topic Pages; this continuation is labeled in the feed, and there is no broader category fallback. For compatibility, legacy Post/Wheel/List associations are read only when the record has no scalar taxonomy fields and no Community destination. The compatibility reads are temporary until legacy data migration. Tag, category discovery, and general search reads are not part of this feed-routing change.

Public discovery eligibility is stored as `isDiscoverable` on Posts, Wheels, and Lists. It is recalculated during document validation from substantive Post text/poll/image, at least four Wheel segments, or at least five List entity items. Feed queries use the stored flag and temporarily retain the previous criteria for records missing the field; run `scripts/backfill-discoverability.js` before removing that compatibility branch.

`CommunitySubject` tracks curated links between Communities and Topic Pages, including `isPrimary`. Topic-only activity writes derive their `communityId` from the linked active primary Community; if none is active, the activity remains Topic Page-only. Admin changes to a primary link or Community activation state resynchronize existing activities for the affected Topic Pages. Admin curation enforces normalized name/slug/alias uniqueness and surfaces a merge warning when a community shares more than 30% of its linked subjects with another active or draft community.

## Phase 5: Creator-Side Community Selection

Post, Wheel, and List authoring surfaces offer an optional selector backed by the public active-community list endpoint. The selector is available when creating and editing Posts, Wheels, and Lists, including AI-generated game/movie lists and anime-character lists. Generic List drafts retain the chosen community locally; remixing a List does not inherit its community automatically.

Write APIs independently validate submitted community IDs against active Communities. Omitted IDs leave an existing association unchanged on partial edits; an explicit empty selection clears it. Existing inactive associations may remain unchanged, but cannot be newly assigned. Creator ownership, subject references, activity IDs, and URLs remain unchanged. System Lists cannot be assigned to Communities.

## Phase 6: Discovery, For You, and Creator Participation

Category pages keep their existing TopicPage/catalog spotlight and add a separate rail of active Communities categorized for that page. Community recommendations sort by current follower count; users can follow from the rail or Community page. Creator profiles now expose a follow action using the existing Follow relation.

The home page retains its Global/Explore feed and adds a For You view. Its server endpoint derives followed creator and active Community IDs from the signed-in user, returns only matching public Posts, Wheels, and Lists, isolates cache keys by account, and disables public caching and unrelated global injections. It uses existing hot-score order; there is no machine-learning recommender or creator-only Following timeline yet.

Creator profiles show public poll votes, quiz completions, wheel spins, replies, current saves of the creator's wheels, share actions, and creator followers. Shares count explicit native-share success, copy success, or external-share activation, not impressions. Quiz completion counts begin tracking now and are deduplicated server-side per wheel and attempt; older quiz completions and shares are not backfilled. Saves currently count distinct other users who have the creator's wheel in one of their lists.

## Phase 7: Following Feed (Deferred)

Add a dedicated Following view containing public activity from creators the user follows only. Community follows remain inputs to For You and do not change the meaning of Following.

## Explicitly Out of Scope

- No schema, API, feed, UI, route, or data migration changes in Phase 1.
- No automatic conversion of all TopicPages or tags into communities.
- No duplicate copies of activities to make them appear in multiple contexts.
- No claims about community demand until first-party activity data supports them.
- No automatic Community inheritance when remixing Lists or Wheels.