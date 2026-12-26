/** Whether the sidebar shows icons only. Kept on this device and applied to <html> before paint. */
const KEY = "forge.nav";
const CHANGED = "forge-nav";

/** Runs in <head>, so a collapsed sidebar never opens and closes while the page loads. */
export const SIDEBAR_SCRIPT = `try{if(localStorage.getItem("${KEY}")==="rail")document.documentElement.dataset.nav="rail"}catch(e){}`;

export const isCollapsed = () =>
  document.documentElement.dataset.nav === "rail";

export function setCollapsed(rail: boolean) {
  if (rail) document.documentElement.dataset.nav = "rail";
  else delete document.documentElement.dataset.nav;
  try {
    localStorage.setItem(KEY, rail ? "rail" : "open");
  } catch {
    // Private windows can refuse storage. The choice then lasts for this page.
  }
  window.dispatchEvent(new Event(CHANGED));
}
/** Below this width the sidebar is always an icon rail, and its button opens the drawer. */
export const isRoomy = () => matchMedia("(min-width: 1200px)").matches;
export function onSidebarChange(update: () => void) {
  const wide = matchMedia("(min-width: 1200px)");
  window.addEventListener(CHANGED, update);
  wide.addEventListener("change", update);
  return () => {
    window.removeEventListener(CHANGED, update);
    wide.removeEventListener("change", update);
  };
}

const FRESH = "forge-new";
let wanted = false;
/** Asks the home workspace to start again. It answers now, or as soon as its page is shown. */
export function askForNewWorkspace() {
  wanted = true;
  window.dispatchEvent(new Event(FRESH));
}
/** For the home workspace: `start` runs once for each request. */
export function onNewWorkspace(start: () => void) {
  const answer = () => {
    if (!wanted || location.pathname !== "/") return;
    wanted = false;
    start();
  };
  answer();
  window.addEventListener(FRESH, answer);
  return () => window.removeEventListener(FRESH, answer);
}
