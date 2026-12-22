import { toast } from "sonner";

export async function shareLink(path: string, text: string) {
  const link = new URL(path, location.origin);
  link.searchParams.set("s", Math.random().toString(36).slice(2, 7));
  const url = link.toString();
  if (navigator.share) {
    try {
      await navigator.share({ url, text });
      return;
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link");
  }
}
