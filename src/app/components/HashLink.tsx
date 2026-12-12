import type { AnchorHTMLAttributes } from "react";

/**
 * A plain anchor for "/#section" links. Native anchors fire `hashchange`, which the tool
 * directory listens to (e.g. /#merge prefills its search); next/link updates the URL with
 * pushState and would not.
 */
export function HashLink(
  props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: `/#${string}` },
) {
  return <a {...props} />;
}
