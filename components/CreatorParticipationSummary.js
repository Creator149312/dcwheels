import { Bookmark, MessageCircle, Share2, Sparkles, Users, Vote, RotateCw } from "lucide-react";

const METRICS = [
  { key: "followers", label: "Followers", icon: Users },
  { key: "votes", label: "Poll votes", icon: Vote },
  { key: "quizCompletions", label: "Quiz completions", icon: Sparkles },
  { key: "spins", label: "Wheel spins", icon: RotateCw },
  { key: "replies", label: "Replies", icon: MessageCircle },
  { key: "saves", label: "Wheel saves", icon: Bookmark },
  { key: "shares", label: "Shares", icon: Share2 },
];

export default function CreatorParticipationSummary({ stats }) {
  return (
    <section className="mt-5 border-y border-border py-4" aria-label="Creator participation">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
        {METRICS.map(({ key, label, icon: Icon }) => (
          <div key={key} className="flex items-center gap-2">
            <Icon size={16} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <dt className="truncate text-xs text-muted-foreground">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums text-foreground">
                {(stats?.[key] || 0).toLocaleString()}
              </dd>
            </div>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Shares and quiz completions are tracked from this release; earlier activity is not backfilled.
      </p>
    </section>
  );
}