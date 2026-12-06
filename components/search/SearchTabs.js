import Link from "next/link";

const TABS = [
  { key: "top", label: "Top" },
  { key: "topics", label: "Topics" },
];

const TOPIC_TYPES = ["topics", "anime", "movie", "game", "character"];

export default function SearchTabs({ q, activeType = "top" }) {
  const activeTab = TOPIC_TYPES.includes(activeType) ? "topics" : "top";
  const getSearchHref = (type) => {
    const params = new URLSearchParams({ q });
    if (type !== "top") params.set("type", type);
    return `/search?${params.toString()}`;
  };

  return (
    <div className="mb-4 md:mb-6">
      <div className="grid grid-cols-2 border-b border-border/70">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.key;
          const href = getSearchHref(tab.key);

          return (
            <Link
              key={tab.key}
              href={href}
              prefetch={true}
              scroll={false}
              className={`relative py-3 text-center text-sm font-semibold transition-colors ${
                isActive
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tab.label}</span>
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-foreground rounded-full" />
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
