"use client";

import Link from "next/link";
import type { Dispatcher } from "@/types/dispatcher";

interface Props {
  dispatcher: Dispatcher;
  startDate?: string;
  endDate?: string;
}

function callDate(name: string) {
  const match = /^(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(name);
  if (!match) return "Unknown date";
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(+year, +month - 1, +day, +hour, +minute, +second);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleString();
}

export default function DispatcherOverview({ dispatcher, startDate, endDate }: Props) {
  const query = new URLSearchParams();
  if (startDate) query.set("startDate", startDate);
  if (endDate) query.set("endDate", endDate);
  const suffix = query.size ? `?${query}` : "";
  const records = [...(dispatcher.records || [])].sort((a, b) => b.name.localeCompare(a.name));
  const rows = records.map((record) => {
    const grade = record.transcriptFile ? dispatcher.grades?.[record.transcriptFile]?.grade_percentage : undefined;
    return { record, grade: typeof grade === "number" && Number.isFinite(grade) ? grade : null };
  });
  const grades = rows.flatMap((row) => row.grade === null ? [] : [row.grade]);
  const overallGrade = grades.length ? grades.reduce((total, grade) => total + grade, 0) / grades.length : null;
  const gradeColor = (grade: number) => grade >= 80 ? "text-green-700" : grade >= 50 ? "text-amber-700" : "text-red-700";

  return <div className="container mx-auto space-y-6 p-6">
    <Link href={`/records${suffix}`} className="text-sm text-blue-700 hover:underline">← Back to Dispatchers</Link>
    <header>
      <h1 className="text-3xl font-bold">{dispatcher.name}</h1>
      <p className="mt-1 text-gray-600">Call history</p>
      {(startDate || endDate) && <p className="mt-1 text-sm text-gray-500">{startDate ? `From ${startDate}` : "All dates"}{endDate ? ` through ${endDate}` : " onward"}</p>}
    </header>
    <div className="flex flex-wrap gap-4">
      <section aria-label="Overall dispatcher grade" className="min-w-56 rounded-xl border bg-gray-50 p-5">
        <h2 className="text-sm font-medium text-gray-600">Overall Grade</h2>
        <p className={`mt-1 text-3xl font-bold ${overallGrade === null ? "text-gray-500" : gradeColor(overallGrade)}`}>{overallGrade === null ? "Not graded" : `${overallGrade.toFixed(1)}%`}</p>
        <p className="mt-1 text-sm text-gray-500">Average of {grades.length} graded call{grades.length === 1 ? "" : "s"}{startDate || endDate ? " in this date range" : ""}</p>
      </section>
      <section aria-label="Total calls" className="min-w-40 rounded-xl border bg-gray-50 p-5">
        <h2 className="text-sm font-medium text-gray-600">Call Records</h2>
        <p className="mt-1 text-3xl font-bold">{records.length}</p>
      </section>
    </div>
    <section aria-labelledby="dispatcher-calls-heading">
      <h2 id="dispatcher-calls-heading" className="mb-3 text-xl font-semibold">Calls</h2>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Calls for {dispatcher.name}, newest first</caption>
          <thead className="border-b bg-gray-50 text-gray-600">
            <tr><th scope="col" className="px-4 py-3">Date and Time</th><th scope="col" className="px-4 py-3">Nature Code</th><th scope="col" className="px-4 py-3">Grade</th><th scope="col" className="px-4 py-3">Call</th></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map(({ record, grade }) => <tr key={record.name} className="hover:bg-gray-50">
              <td className="whitespace-nowrap px-4 py-3">{callDate(record.name)}</td>
              <td className="px-4 py-3">{record.name.split("_").slice(2).join("_") || "Unknown"}</td>
              <td className={`whitespace-nowrap px-4 py-3 font-semibold ${grade === null ? "text-gray-500" : gradeColor(grade)}`}>{grade === null ? "Not graded" : `${grade.toFixed(1)}%`}</td>
              <td className="px-4 py-3"><Link href={`/records/${encodeURIComponent(dispatcher.id)}/${encodeURIComponent(record.name)}${suffix}`} aria-label={`View call ${record.name}`} className="whitespace-nowrap text-blue-700 hover:underline">View call</Link></td>
            </tr>)}
            {!rows.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-500">No calls found{startDate || endDate ? " in this date range" : ""}.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  </div>;
}
