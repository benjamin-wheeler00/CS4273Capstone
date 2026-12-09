"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { fetchUploadJobs, UploadJob, uploadFileForAnalysis } from "@/lib/api";

const QueueContext = createContext<{
  jobs: UploadJob[];
  enqueue: (file: File, natureCode: string) => Promise<void>;
  error: string;
} | null>(null);

export function useProcessingQueue() {
  const context = useContext(QueueContext);
  if (!context) throw new Error("Processing queue provider is missing.");
  return context;
}

export function jobRecordUrl(job: UploadJob) {
  if (!job.result) return "/evaluate";
  const record = job.result.outputDestination.replace(/\\/g, "/").split("/").filter(Boolean).pop() || "";
  return `/records/${encodeURIComponent(job.result.dispatcherName)}/${encodeURIComponent(record)}`;
}

export function ProcessingQueueProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<UploadJob[]>([]);
  const [error, setError] = useState("");
  // Jobs this tab uploaded that no backend list has included yet. Only these are kept
  // when a list leaves them out, so jobs the backend clears automatically disappear here too.
  const unseenIds = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await fetchUploadJobs();
        if (active) {
          for (const job of next) unseenIds.current.delete(job.id);
          // A poll started before a new upload must not temporarily remove that job.
          setJobs((previous) => [...next, ...previous.filter((job) => unseenIds.current.has(job.id))]);
          setError("");
        }
      } catch {
        if (active) setError("Cannot refresh processing status. Retrying…");
      } finally {
        if (active) timer = setTimeout(poll, 2000);
      }
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, []);

  const enqueue = useCallback(async (file: File, natureCode: string) => {
    const job = await uploadFileForAnalysis(file, natureCode);
    unseenIds.current.add(job.id);
    setJobs((previous) => [...previous.filter((item) => item.id !== job.id), job]);
  }, []);
  const activeCount = jobs.filter((job) => ["queued", "processing"].includes(job.status)).length;
  return <QueueContext.Provider value={{ jobs, enqueue, error }}>
    {children}
    {jobs.length > 0 && <details className="fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-blue-200 bg-white p-3 shadow-lg print:hidden">
      <summary className="cursor-pointer text-sm font-medium text-blue-900">Processing queue · {activeCount ? `${activeCount} active` : "Finished"}</summary>
      <p className="my-2 text-xs text-gray-600">You can keep using the app or add more files.</p>
      {error && <p role="status" className="text-xs text-amber-700">{error}</p>}
      <ul className="max-h-64 space-y-3 overflow-y-auto text-sm">
        {[...jobs].reverse().map((job) => <li key={job.id}>
          <p className="truncate font-medium" title={job.filename}>{job.filename}</p>
          <p className={job.status === "failed" ? "text-red-700" : "text-gray-600"}>{job.step}</p>
          {job.error && <p className="text-xs text-red-700">{job.error}</p>}
          {job.status === "completed" && <Link href={jobRecordUrl(job)} className="text-blue-700 underline">View result</Link>}
        </li>)}
      </ul>
      <Link href="/evaluate" className="mt-3 block text-sm text-blue-700 underline">Add files / view queue</Link>
    </details>}
  </QueueContext.Provider>;
}
