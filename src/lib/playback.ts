import type { Event as Execution } from "@/lib/compose";
import type { Layer, Snapshot } from "@/core/layers";
export type Mode = "Live" | "Fast" | "Instant";
export type Frame = {
  state: Snapshot;
  index: number;
  region?: Layer;
  insertion?: number;
  step: number;
};
export type Transport = { mode: Mode; paused: boolean; skip: boolean };
export const defaults = (): Mode =>
  matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "Instant"
    : localStorage.getItem("forge.mode") === "Fast"
      ? "Fast"
      : localStorage.getItem("forge.mode") === "Instant"
        ? "Instant"
        : "Live";

// The queue contains recorded facts only. Playback never invokes a document engine.
export class Playback {
  private position?: { x: number; y: number };
  private index = 0;
  private active = false;
  private frame?: Frame;
  private step = 0;
  private cursor: HTMLElement;
  private raf = 0;
  private ended = false;
  private events: Execution[] = [];
  private releaseDrop?: () => void;
  // Live insertion waits for the visual drop. Replay only feeds recorded events.
  async drop(event: Extract<Execution, { type: "region" }>) {
    if (this.ended || this.controls.skip || this.controls.mode === "Instant") {
      this.push(event);
      return;
    }
    await new Promise<void>((done) => {
      this.releaseDrop = done;
      this.push(event);
    });
  }
  constructor(
    private root: HTMLElement,
    private controls: Transport,
    private show: (f: Frame) => void,
    private finish: () => void,
  ) {
    this.cursor = root.querySelector<HTMLElement>("[data-pointer]")!;
  }
  push(event: Execution) {
    this.events.push(event);
    if (!this.active) void this.play();
  }
  dispose() {
    this.ended = true;
    this.releaseDrop?.();
    delete this.cursor.dataset.click;
    cancelAnimationFrame(this.raf);
    this.cursor.hidden = true;
    this.cursor.querySelector("img")?.remove();
  }
  private tick(duration: number, paint?: (p: number) => void) {
    return new Promise<void>((done) => {
      let elapsed = 0,
        previous = performance.now();
      const draw = (now: number) => {
        if (this.ended) return done();
        const { mode, paused, skip } = this.controls;
        if (skip || mode === "Instant") return done();
        if (!paused) {
          elapsed += Math.min(70, now - previous) * (mode === "Fast" ? 3 : 1);
          const t = duration ? Math.min(1, elapsed / duration) : 1;
          paint?.(t * t * (3 - 2 * t));
          if (t >= 1) return done();
        }
        previous = now;
        this.raf = requestAnimationFrame(draw);
      };
      this.raf = requestAnimationFrame(draw);
    });
  }
  private async move(
    target: HTMLElement | null,
    duration: number,
    drag?: HTMLImageElement,
  ) {
    if (
      !target ||
      this.ended ||
      this.controls.skip ||
      this.controls.mode === "Instant"
    )
      return;
    target.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: "instant",
    });
    const start =
      this.position ??
      this.center(
        this.root.querySelector("[data-testid=command]") ?? this.root,
      );
    await this.tick(duration, (p) => {
      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = start.x + (rect.x + rect.width / 2 - start.x) * p;
      const y =
        start.y +
        (rect.y + rect.height / 2 - start.y) * p -
        Math.sin(p * Math.PI) * Math.min(75, Math.abs(rect.x - start.x) * 0.14);
      this.position = { x, y };
      this.cursor.hidden = false;
      this.cursor.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      if (drag) {
        const w = Math.min(155, innerWidth * 0.28);
        const endWidth = Math.min(
          rect.width,
          (rect.height * drag.naturalWidth) / (drag.naturalHeight || 1),
        );
        drag.style.width = w + (endWidth - w) * p ** 3 + "px";
        drag.style.transform =
          "translate(-50%,-50%) rotate(" + -7 * (1 - p) + "deg)";
      }
    });
  }
  private center(el: Element) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  private async click() {
    if (this.ended || this.controls.skip || this.controls.mode === "Instant")
      return;
    this.cursor.dataset.click = "true";
    await this.tick(175);
    delete this.cursor.dataset.click;
  }
  private async play() {
    this.active = true;
    try {
      while (!this.ended && this.index < this.events.length) {
        const event = this.events[this.index++];
        await this.tick(0);
        if (this.ended) return;
        const find = (s: string) => this.root.querySelector<HTMLElement>(s);
        if (event.type === "start") {
          this.frame = { state: event.state, index: 0, step: 0 };
          this.show(this.frame);
          await this.tick(220);
        } else if (event.type === "focus" && this.frame) {
          const { index } = event.change;
          if (event.change.step.mode !== "new") {
            await this.move(find('[data-thumb="' + index + '"]'), 630);
            await this.click();
          }
          if (this.ended) return;
          this.frame = {
            state: this.frame.state,
            index: Math.min(index, this.frame.state.pages.length - 1),
            step: ++this.step,
          };
          this.show(this.frame);
          await this.tick(400);
        } else if (event.type === "region" && this.frame) {
          const insert = event.change.step.mode === "new";
          this.frame = {
            ...this.frame,
            insertion: undefined,
            region: insert ? undefined : event.layer,
          };
          this.show(this.frame);
          await this.tick(180);
          const source = this.root
            .closest("#workbench")
            ?.querySelector<HTMLImageElement>(
              '[data-source="' + CSS.escape(event.change.source) + '"] img',
            );
          if (
            source &&
            this.controls.mode !== "Instant" &&
            !this.controls.skip
          ) {
            await this.move(source, 650);
            await this.click();
            if (this.ended) return;
            const drag = source.cloneNode() as HTMLImageElement;
            drag.dataset.sourceId = event.change.source;
            drag.style.width = source.getBoundingClientRect().width + "px";
            drag.style.transform = "translate(-50%,-50%)";
            if (insert) {
              this.frame = { ...this.frame, insertion: event.change.index };
              this.show(this.frame);
            }
            drag.dataset.drag = "true";
            this.cursor.prepend(drag);
            await this.tick(120);
            await this.move(
              find(insert ? "[data-gap]" : "[data-region]"),
              1100,
              drag,
            );
            await this.click();
            drag.remove();
          }
          if (insert) {
            this.releaseDrop?.();
            this.releaseDrop = undefined;
          }
        } else if (event.type === "commit") {
          this.frame = {
            state: event.state,
            index: event.change.index,
            step: this.step,
          };
          this.show(this.frame);
          await this.tick(480);
        } else if (event.type === "compress" && this.frame) {
          this.frame = { ...this.frame, step: ++this.step };
          this.show(this.frame);
          await this.move(find("[data-compression]"), 550);
          await this.click();
        } else if (event.type === "completed" && this.frame) {
          this.show({ ...this.frame, state: event.state, step: ++this.step });
          this.cursor.hidden = true;
          this.finish();
        }
      }
    } finally {
      this.active = false;
    }
  }
}
