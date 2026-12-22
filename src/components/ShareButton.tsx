import { ShareNetworkIcon } from "@phosphor-icons/react";
import { IconButton } from "@/components/ui/button";
import { shareLink } from "@/share";

export function ShareButton({ path, name }: { path: string; name: string }) {
  return (
    <IconButton label={`Share ${name}`} onClick={() => void shareLink(path, `${name} on Group 53:`)}>
      <ShareNetworkIcon size={22} weight="bold" />
    </IconButton>
  );
}
