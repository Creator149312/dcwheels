/**
 * HomepageFeedsWrapper.js
 * 
 * Simplified wrapper for homepage feed.
 * Removed tabs as per user request to focus on the Global Feed only.
 */

'use client';

import { useState } from 'react';
import { useSession, signIn } from 'next-auth/react';
import GlobalSpinFeed from '@components/GlobalSpinFeed';
import InfiniteFeedStream from '@components/feed/InfiniteFeedStream';

export default function HomepageFeedsWrapper({ 
  initialGlobalFeed = [],
  initialGlobalCursor = null,
}) {
  const { data: session, status } = useSession();
  const [activeFeed, setActiveFeed] = useState('global');
  const [visitedFeeds, setVisitedFeeds] = useState(() => new Set(['global']));

  const selectFeed = (feed) => {
    setActiveFeed(feed);
    setVisitedFeeds((previous) => previous.has(feed) ? previous : new Set(previous).add(feed));
  };

  return (
    <div className="space-y-2 px-0">
      <div role="tablist" aria-label="Home feeds" className="flex border-b border-border">
        {[
          { id: 'global', label: 'Explore' },
          { id: 'for-you', label: 'For You' },
        ].map((feed) => (
          <button
            key={feed.id}
            type="button"
            role="tab"
            aria-selected={activeFeed === feed.id}
            onClick={() => selectFeed(feed.id)}
            className={`flex-1 border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
              activeFeed === feed.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {feed.label}
          </button>
        ))}
      </div>

      {visitedFeeds.has('global') && (
        <div role="tabpanel" hidden={activeFeed !== 'global'}>
          <GlobalSpinFeed
            initialItems={initialGlobalFeed}
            initialCursor={initialGlobalCursor}
            showTitle={false}
          />
        </div>
      )}

      {visitedFeeds.has('for-you') && (
        <div role="tabpanel" hidden={activeFeed !== 'for-you'}>
          {status === 'loading' ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">Loading your feed…</p>
          ) : session?.user ? (
            <InfiniteFeedStream
              key={`for-you-${session.user.id || session.user.email}`}
              endpoint="/api/feed/for-you"
              cacheScope={`for-you-${session.user.id || session.user.email}`}
              emptyMessage="Follow creators or Communities to see their public activity here."
            />
          ) : (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-semibold text-foreground">Sign in to personalize your feed.</p>
              <p className="mt-1 text-xs text-muted-foreground">Follow creators and Communities to shape what appears here.</p>
              <button
                type="button"
                onClick={() => signIn()}
                className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Sign in
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
