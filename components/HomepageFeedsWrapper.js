/**
 * HomepageFeedsWrapper.js
 *
 * Renders the Explore (Global) feed and, for signed-in users,
 * a For You feed tab backed by /api/feed/for-you.
 */

'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import GlobalSpinFeed from '@components/GlobalSpinFeed';
import InfiniteFeedStream from '@components/feed/InfiniteFeedStream';

export default function HomepageFeedsWrapper({
  initialGlobalFeed = [],
  initialGlobalCursor = null,
}) {
  const { status } = useSession();
  const [activeTab, setActiveTab] = useState('explore');

  return (
    <div className="space-y-0 px-0">
      {status === 'authenticated' && (
        <div className="grid grid-cols-2 border-b border-border/70">
          <button
            type="button"
            onClick={() => setActiveTab('explore')}
            className={`py-3 text-sm font-semibold transition-colors relative ${
              activeTab === 'explore'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Explore
            {activeTab === 'explore' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground rounded-full" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('for-you')}
            className={`py-3 text-sm font-semibold transition-colors relative ${
              activeTab === 'for-you'
                ? 'text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            For You
            {activeTab === 'for-you' && (
              <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground rounded-full" />
            )}
          </button>
        </div>
      )}

      {activeTab === 'for-you' && status === 'authenticated' ? (
        <InfiniteFeedStream
          key="for-you"
          endpoint="/api/feed/for-you"
          type="for-you"
          initialItems={[]}
          initialNextCursor={null}
        />
      ) : (
        <GlobalSpinFeed
          initialItems={initialGlobalFeed}
          initialCursor={initialGlobalCursor}
          showTitle={false}
        />
      )}
    </div>
  );
}
