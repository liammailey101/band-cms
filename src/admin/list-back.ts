import { field } from "./request-context";

/** The list's own address inside the Workspace, from a list setting's form; anything else goes back to the Workspace's start page. */
export function backTo(form: FormData) {
  const back = field(form, "back");
  // A path in the Workspace (`/staff?x=1`), or just settings for its start page (`?page=2`, or nothing).
  return /^(\/(?![/\\])|\?|#|$)[^\\\s]*$/.test(back) ? back : "";
}
