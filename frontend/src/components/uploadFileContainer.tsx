"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fetchNatureCodeOptions, NatureCodeOption } from "@/lib/api";
import { jobRecordUrl, useProcessingQueue } from "./ProcessingQueue";

interface PendingFile {
  id: string;
  file: File;
  natureCode: string;
  uploading?: boolean;
  error?: string;
}

export default function UploadFileContainer() {
  const { jobs, enqueue, error: queueError } = useProcessingQueue();
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [options, setOptions] = useState<NatureCodeOption[]>([]);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [bulkCode, setBulkCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const nextFileId = useRef(0);

  useEffect(() => {
    let active = true;
    fetchNatureCodeOptions().then((result) => { if (active) setOptions(result); })
      .catch(() => { if (active) setError("Could not load nature codes. Refresh to try again."); });
    return () => { active = false; };
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const valid = Array.from(list).filter((file) => /\.(zip|json)$/i.test(file.name));
    if (valid.length !== list.length) setError("Only ZIP and JSON files can be added.");
    // These IDs only identify local rows; they do not need browser cryptography.
    const additions = valid.map((file) => ({
      id: `pending-${++nextFileId.current}`,
      file,
      natureCode: bulkCode,
    }));
    setFiles((previous) => [...previous, ...additions]);
  };

  const submit = async () => {
    if (submittingRef.current || !files.length || files.some((file) => !file.natureCode)) return;
    submittingRef.current = true;
    setSubmitting(true);
    const batch = files.filter((file) => !file.uploading);
    setFiles((previous) => previous.map((file) => batch.some((item) => item.id === file.id) ? { ...file, uploading: true, error: undefined } : file));
    try {
      for (const item of batch) {
        try {
          await enqueue(item.file, item.natureCode);
          setFiles((previous) => previous.filter((file) => file.id !== item.id));
        } catch (cause) {
          setFiles((previous) => previous.map((file) => file.id === item.id ? { ...file, uploading: false, error: cause instanceof Error ? cause.message : "Upload failed. Try again." } : file));
        }
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return <div className="mx-auto w-full max-w-4xl space-y-5 px-6 pb-24">
    <div>
      <h2 className="text-xl font-semibold">Import calls</h2>
      <p className="mt-1 text-sm text-gray-600">Add ZIP audio packages or JSON transcripts, select each call’s nature code, then queue them. No language processing starts before you submit.</p>
    </div>
    <div className={`rounded-lg border-2 border-dashed p-8 text-center ${dragActive ? "border-blue-500 bg-blue-50" : "border-gray-300"}`}
      onDragOver={(event) => { event.preventDefault(); setDragActive(true); }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(event) => { event.preventDefault(); setDragActive(false); addFiles(event.dataTransfer.files); }}>
      <p className="font-medium">Drop more ZIP or JSON files here anytime</p>
      <button type="button" onClick={() => input.current?.click()} className="mt-3 rounded-md border px-4 py-2 text-sm hover:bg-gray-50">Browse files</button>
      <input ref={input} type="file" multiple accept=".zip,.json" className="hidden" onChange={(event) => { addFiles(event.target.files); event.target.value = ""; }} />
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {files.length > 0 && <section className="space-y-3" aria-label="Files awaiting nature code selection">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">Ready to queue ({files.length})</h3>
        <label className="text-sm">Apply nature code to all
          <select value={bulkCode} disabled={!options.length} onChange={(event) => {
            const value = event.target.value; setBulkCode(value);
            setFiles((previous) => previous.map((file) => file.uploading ? file : { ...file, natureCode: value }));
          }} className="ml-2 max-w-64 rounded border p-2">
            <option value="">Select nature code</option>
            {options.map((option) => <option key={option.id} value={option.id}>{option.id}: {option.name}</option>)}
          </select>
        </label>
      </div>
      <ul className="space-y-2">
        {files.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
          <div className="min-w-0 flex-1"><p className="break-all text-sm font-medium">{item.file.name}</p>
            <p className="text-xs text-gray-500">{item.uploading ? "Uploading to queue…" : `${(item.file.size / 1024).toFixed(1)} KB`}</p>
            {item.error && <p role="alert" className="text-sm text-red-700">{item.error}</p>}
          </div>
          <label className="text-sm">Nature code
            <select aria-label={`Nature code for ${item.file.name}`} value={item.natureCode} disabled={item.uploading || !options.length} onChange={(event) => {
              const value = event.target.value; setFiles((previous) => previous.map((file) => file.id === item.id ? { ...file, natureCode: value } : file));
            }} className="ml-2 max-w-64 rounded border p-2">
              <option value="">Select nature code</option>
              {options.map((option) => <option key={option.id} value={option.id}>{option.id}: {option.name}</option>)}
            </select>
          </label>
          <button type="button" disabled={item.uploading} onClick={() => setFiles((previous) => previous.filter((file) => file.id !== item.id))} className="text-sm text-red-700 disabled:opacity-50">Remove</button>
        </li>)}
      </ul>
      <button type="button" onClick={() => void submit()} disabled={submitting || files.some((file) => !file.natureCode) || !options.length} className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">{submitting ? "Adding files…" : `Queue ${files.length} file(s)`}</button>
      <p className="text-xs text-gray-500">Queued files keep processing when you navigate away or refresh. Files not yet queued stay on this page only.</p>
    </section>}
    <section aria-label="Processing jobs" className="space-y-3">
      <h3 className="font-semibold">Processing queue</h3>
      <p className="text-xs text-gray-500">Completed and failed jobs leave this list automatically one hour after they finish. Graded calls stay in Records.</p>
      {queueError && <p role="status" className="text-sm text-amber-700">{queueError}</p>}
      {!jobs.length && <p className="text-sm text-gray-500">No files queued yet.</p>}
      <ul className="space-y-2">
        {[...jobs].reverse().map((job) => <li key={job.id} className="rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap justify-between gap-2"><span className="break-all font-medium">{job.filename}</span><span>{job.step}</span></div>
          <p className="text-gray-600">Nature code: {options.find((option) => option.id === job.nature_code)?.name || job.nature_code}</p>
          {job.error && <p className="text-red-700">{job.error}</p>}
          {job.status === "completed" && <Link href={jobRecordUrl(job)} className="text-blue-700 underline">View graded call</Link>}
        </li>)}
      </ul>
    </section>
  </div>;
}
