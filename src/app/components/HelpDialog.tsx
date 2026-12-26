import type { RefObject } from "react";
import { CrossIcon } from "./icons";

const KEYS = [
  ["Search tools and actions", "Ctrl K"],
  ["Show or hide the sidebar", "Ctrl B"],
  ["Run the request", "Enter"],
  ["New line in the request", "Shift Enter"],
  ["Paste files from anywhere", "Ctrl V"],
] as const;

export function HelpDialog({
  ref,
}: {
  ref: RefObject<HTMLDialogElement | null>;
}) {
  return (
    <dialog
      aria-label="Help"
      ref={ref}
      className="panel m-auto w-[min(27rem,calc(100vw-2rem))]"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="panel-title">
        <h2>Help</h2>
        <button
          type="button"
          aria-label="Close help"
          className="forge-icon"
          onClick={() => ref.current?.close()}
        >
          <CrossIcon size={16} />
        </button>
      </div>
      <div className="help">
        <p>
          Add files, then type what you want, such as “Merge these and keep it
          below 500 KB”. You can also pick a tool. Your originals never change,
          and you can undo every step.
        </p>
        <dl>
          {KEYS.map(([what, keys]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>
                {keys.split(" ").map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <p>On a Mac, use ⌘ instead of Ctrl.</p>
      </div>
    </dialog>
  );
}
