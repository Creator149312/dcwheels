/**
 * HomepageFeedsWrapper.js
 *
 * Renders the unified Home feed. Personalization (followed communities/creators
 * and category affinities) is soft-boosted inside the single stream so the feed
 * is never empty and stays aligned with user interests.
 */

'use client';

import GlobalSpinFeed from '@components/GlobalSpinFeed';

export default function HomepageFeedsWrapper({
  initialGlobalFeed = [],
  initialGlobalCursor = null,
}) {
  return (
    <div className="space-y-0 px-0">
      <GlobalSpinFeed
        initialItems={initialGlobalFeed}
        initialCursor={initialGlobalCursor}
        showTitle={false}
      />
    </div>
  );
}
