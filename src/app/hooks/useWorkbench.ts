"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DetectedFile } from "@/core/contracts/file";
import {
  jobError,
  type JobError,
  type JobProgress,
  type JobResult,
} from "@/core/contracts/job";
import type { OperationId } from "@/core/contracts/operation";
import { detectBlob } from "@/core/detect/detect";
import { blobUrl, revoke } from "@/lib/download";
import {
  JobRejected,
  WorkerClient,
  createProcessingWorker,
} from "@/lib/workerClient";

interface Loaded {
  readonly file: File;
  readonly detected: DetectedFile;
  readonly previewUrl: string;
}

export type WorkbenchState =
  | {
      readonly status: "idle";
      readonly rejection?: JobError;
      readonly rejectedName?: string;
    }
  | { readonly status: "detecting" }
  | ({ readonly status: "ready"; readonly notice?: string } & Loaded)
  | ({
      readonly status: "processing";
      readonly progress: JobProgress;
      readonly operation: OperationId;
    } & Loaded)
  | ({
      readonly status: "done";
      readonly result: JobResult;
      readonly resultUrl: string;
    } & Loaded)
  | ({ readonly status: "failed"; readonly error: JobError } & Loaded);

/**
 * The workbench state machine:
 *   idle → detecting → ready → processing → done | failed
 *                        ↑__________________________|
 */
export function useWorkbench() {
  const [state, setState] = useState<WorkbenchState>({ status: "idle" });
  const generation = useRef(0);
  const clientRef = useRef<WorkerClient | null>(null);
  const urlsRef = useRef<{ preview: string | null; result: string | null }>({
    preview: null,
    result: null,
  });

  const getClient = useCallback(
    () => (clientRef.current ??= new WorkerClient(createProcessingWorker)),
    [],
  );

  const setResultUrl = useCallback((url: string | null) => {
    revoke(urlsRef.current.result);
    urlsRef.current.result = url;
  }, []);
  const setPreviewUrl = useCallback((url: string | null) => {
    revoke(urlsRef.current.preview);
    urlsRef.current.preview = url;
  }, []);

  useEffect(() => {
    const urls = urlsRef.current;
    const epoch = generation;
    return () => {
      epoch.current++;
      clientRef.current?.dispose();
      clientRef.current = null;
      revoke(urls.preview);
      revoke(urls.result);
    };
  }, []);

  const selectFile = useCallback(
    async (file: File) => {
      const id = ++generation.current;
      clientRef.current?.cancel();
      setResultUrl(null);
      setPreviewUrl(null);
      setState({ status: "detecting" });
      const detection = await detectBlob(file, file.name);
      if (id !== generation.current) return;
      if (!detection.ok) {
        setState({
          status: "idle",
          rejection: detection.error,
          rejectedName: file.name,
        });
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      setPreviewUrl(previewUrl);
      setState({ status: "ready", file, detected: detection.file, previewUrl });
    },
    [setPreviewUrl, setResultUrl],
  );

  const run = useCallback(
    async (operation: OperationId, params: unknown) => {
      if (
        state.status !== "ready" &&
        state.status !== "done" &&
        state.status !== "failed"
      )
        return;
      const id = ++generation.current;
      const loaded: Loaded = {
        file: state.file,
        detected: state.detected,
        previewUrl: state.previewUrl,
      };
      setResultUrl(null);
      setState({
        status: "processing",
        operation,
        progress: { stage: "decoding", fraction: 0 },
        ...loaded,
      });
      try {
        const bytes = await loaded.file.arrayBuffer();
        if (id !== generation.current) return;
        const result = await getClient().run(
          {
            operation,
            params,
            input: {
              bytes,
              name: loaded.file.name,
              format: loaded.detected.format,
            },
          },
          {
            onProgress: (progress) =>
              setState((s) =>
                s.status === "processing" ? { ...s, progress } : s,
              ),
          },
        );
        if (id !== generation.current) return;
        const resultUrl = blobUrl(result.bytes, result.mime);
        setResultUrl(resultUrl);
        setState({ status: "done", result, resultUrl, ...loaded });
      } catch (err) {
        if (id !== generation.current) return;
        const error =
          err instanceof JobRejected
            ? err.error
            : jobError("INTERNAL", String(err));
        if (error.code === "CANCELLED") {
          setState({
            status: "ready",
            notice: "Processing cancelled. Your settings are kept.",
            ...loaded,
          });
        } else {
          setState({ status: "failed", error, ...loaded });
        }
      }
    },
    [state, getClient, setResultUrl],
  );

  const cancel = useCallback(() => clientRef.current?.cancel(), []);

  const backToSettings = useCallback(() => {
    setState((s) =>
      s.status === "done" || s.status === "failed"
        ? {
            status: "ready",
            file: s.file,
            detected: s.detected,
            previewUrl: s.previewUrl,
          }
        : s,
    );
    setResultUrl(null);
  }, [setResultUrl]);

  /** Contextual action: continue with the processed output as the new input (e.g. convert, then resize). */
  const continueWithResult = useCallback(() => {
    if (state.status !== "done") return;
    const { result } = state;
    void selectFile(
      new File([result.bytes], result.filename, { type: result.mime }),
    );
  }, [state, selectFile]);

  const reset = useCallback(() => {
    generation.current++;
    clientRef.current?.cancel();
    setResultUrl(null);
    setPreviewUrl(null);
    setState({ status: "idle" });
  }, [setPreviewUrl, setResultUrl]);

  return {
    state,
    selectFile,
    run,
    cancel,
    backToSettings,
    continueWithResult,
    reset,
  };
}
