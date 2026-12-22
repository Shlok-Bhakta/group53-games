import { expect, test } from "vitest";
import { blankDraft, openDraft, retarget } from "./draft";

const mine = { cash: 50, props: [5], free: [] };
const theirs = { cash: 0, props: [39], free: [] };

test("picking someone else keeps what I give and drops what the last player gave", () => {
  const draft = { partner: 1, give: mine, get: theirs, lift: [39] };
  expect(retarget(draft, 2)).toEqual({ ...blankDraft(2), give: mine });
  expect(openDraft(draft, { with: 2, want: 11 })).toEqual({ ...blankDraft(2), give: mine, get: { ...theirs, props: [11] } });
  expect(openDraft(draft, { with: 1 })).toBe(draft);
});
