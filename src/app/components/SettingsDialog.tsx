import { usePathname } from "next/navigation";
import type { RefObject } from "react";
import { forgetRecent } from "@/lib/toolHistory";
import { CrossIcon } from "./icons";
import { ThemeToggle } from "./ThemeToggle";

const closeOutside = (e: React.MouseEvent<HTMLDialogElement>) => {
  if (e.target === e.currentTarget) e.currentTarget.close();
};

export function SettingsDialog({
  ref,
}: {
  ref: RefObject<HTMLDialogElement | null>;
}) {
  const path = usePathname();
  return (
    <dialog
      aria-label="Workspace settings"
      ref={ref}
      className="panel m-auto w-[min(25rem,calc(100vw-2rem))]"
      onClick={closeOutside}
    >
      <div className="panel-title">
        <h2>Settings</h2>
        <button
          type="button"
          aria-label="Close settings"
          className="forge-icon"
          onClick={() => ref.current?.close()}
        >
          <CrossIcon size={16} />
        </button>
      </div>
      <div className="grouped settings">
        <div>
          <span>Dark mode</span>
          <ThemeToggle />
        </div>
        <label>
          <span>
            Playback
            <small>
              Live shows each change as it happens, Fast shortens it and Instant
              goes straight to the result. The file is the same.
            </small>
          </span>
          <select
            className="mac-btn h-8 pl-3"
            aria-label="Default playback"
            key={path}
            ref={(el) => {
              if (el) el.value = localStorage.getItem("forge.mode") || "Live";
            }}
            onChange={(e) => {
              localStorage.setItem("forge.mode", e.target.value);
              window.dispatchEvent(new Event("forge-mode"));
            }}
          >
            <option>Live</option>
            <option>Fast</option>
            <option>Instant</option>
          </select>
        </label>
        <div>
          <span>
            Recent tools
            <small>
              Tool names are kept on this device. Your files aren’t.
            </small>
          </span>
          <button
            type="button"
            className="mac-btn h-8 px-3"
            onClick={forgetRecent}
          >
            Clear
          </button>
        </div>
      </div>
    </dialog>
  );
}
