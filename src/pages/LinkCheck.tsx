import { useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { CheckIcon, CopyIcon } from "@phosphor-icons/react";
import { api } from "../../convex/_generated/api";
import { ListRow } from "@/components/ListRow";
import { Section } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { inAppBrowser, platform, useStandalone } from "@/install";
import { ago, useNow } from "@/lib/time";
import { DiscordSignIn } from "@/pages/SignIn";

export const LINK_CHECK_PATH = "/link-check";

const VISITS_KEY = "link-check-visits";
const VISITS_KEPT = 8;

type Visit = { where: string; at: number };

let recorded: Visit[] | null = null;

function recordVisit(where: string): Visit[] {
  if (recorded) return recorded;
  const visit = { where, at: Date.now() };
  try {
    const before = JSON.parse(localStorage.getItem(VISITS_KEY) ?? "[]") as Visit[];
    recorded = [visit, ...before].slice(0, VISITS_KEPT);
    localStorage.setItem(VISITS_KEY, JSON.stringify(recorded));
  } catch {
    recorded = [visit];
  }
  return recorded;
}

export function LinkCheck() {
  const standalone = useStandalone();
  const where = standalone ? "Installed app" : inAppBrowser ? "In-app browser" : "Browser";
  const [visits] = useState(() => recordVisit(where));
  const now = useNow(10_000);
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me);
  const [copied, setCopied] = useState(false);

  const signedIn = isLoading || me === undefined ? "Checking" : (me?.name ?? "No");
  const facts = [
    { title: "Opened in", value: where },
    { title: "Phone", value: { ios: "iPhone", android: "Android", desktop: "Desktop" }[platform] },
    { title: "Signed in", value: signedIn },
  ];
  const report = [
    ...facts.map((f) => `${f.title}: ${f.value}`),
    `Visits: ${visits.map((v) => `${v.where} ${new Date(v.at).toISOString()}`).join(", ")}`,
    navigator.userAgent,
  ].join("\n");

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-7 px-5 pb-10 pt-[calc(var(--safe-top)+40px)]">
      <h1 className="font-display text-title">Link check</h1>
      <Section title="This browser">
        {facts.map((f) => (
          <ListRow key={f.title} title={f.title} trailing={<span className="shrink-0 text-muted-foreground">{f.value}</span>} />
        ))}
      </Section>
      <Section title="Visits">
        {visits.map((v) => (
          <ListRow
            key={v.at}
            title={v.where}
            trailing={<span className="shrink-0 text-muted-foreground">{ago(now - v.at, { seconds: true })}</span>}
          />
        ))}
      </Section>
      <div className="flex flex-col gap-3">
        {!isLoading && !isAuthenticated && <DiscordSignIn />}
        <Button size="xl" variant="secondary" onClick={() => void navigator.clipboard.writeText(report).then(() => setCopied(true))}>
          {copied ? <CheckIcon /> : <CopyIcon />}
          {copied ? "Copied" : "Copy results"}
        </Button>
      </div>
    </main>
  );
}
