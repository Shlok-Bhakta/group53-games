import { useAuthActions } from "@convex-dev/auth/react";
import { Tiles } from "@/Tiles";
import { Button } from "@/components/ui/button";
import { AsyncButton } from "@/components/AsyncButton";
import { DiscordLogo } from "@/components/DiscordLogo";
import { DEV_CREW } from "../../convex/devCrew";

export function DiscordSignIn() {
  const { signIn } = useAuthActions();
  return (
    <Button
      size="xl"
      className="w-full bg-discord text-discord-ink hover:bg-discord/85"
      onClick={() => void signIn("discord", { redirectTo: window.location.href })}
    >
      <DiscordLogo size={22} /> Sign in with Discord
    </Button>
  );
}

export function SignIn() {
  const { signIn } = useAuthActions();
  return (
    <div className="flex min-h-[80dvh] flex-col justify-center gap-8">
      <div className="flex flex-col gap-1.5">
        <Tiles word="GROUP" states={["blank", "green", "blank", "yellow", "blank"]} flip label="Group" />
        <Tiles word="53" states={["green", "hit"]} flip label="53" />
      </div>
      <div>
        <h1 className="font-display text-title-lg">Group 53 Games</h1>
        {!import.meta.env.VITE_DEV_AUTH && (
          <p className="mt-3 max-w-[34ch] text-body text-muted-foreground">
            Little games for the group, built so you can mess with each other.
          </p>
        )}
      </div>
      {import.meta.env.VITE_DEV_AUTH ? (
        <div className="grid grid-cols-2 gap-3">
          {DEV_CREW.map((name) => (
            <AsyncButton key={name} size="lg" variant="secondary" onClick={() => signIn("dev", { name })}>
              {name}
            </AsyncButton>
          ))}
        </div>
      ) : (
        <DiscordSignIn />
      )}
    </div>
  );
}
