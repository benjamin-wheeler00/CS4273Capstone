"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Pencil,
  Search,
} from "lucide-react";
import { Dispatcher, DispatcherRecord, FileParts } from "@/types/dispatcher";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import PlayerController, { PlayerControllerHandle } from "./PlayerController/PlayerController";
import exportRecord, { PrintCallRecord, TranscriptData } from "./PrintRecord";
import {
  deleteCall,
  fetchDispatcherRecordDetails,
  fetchGradeFile,
  fetchNatureCodeGradeTemplate,
  fetchNatureCodeOptions,
  putBackendFile,
  regradeRecord,
} from "@/lib/api";
import ProgressModal from "./ProgressModal";

/* =========================
  Types
========================= */

interface DispatcherDetailsProps {
  dispatcher: Dispatcher;
  onDispatcherChange: React.Dispatch<React.SetStateAction<Dispatcher | null>>;
  initialRecordName?: string;
  startDate?: string;
  endDate?: string;
}

interface DispatcherPageEntry {
  dispatcherId: string;
  transcriptFilename: string;
  uploadOrder: number;
}

interface EditableQuestionGrade {
  code: string;
  label: string;
  status: string;
  reasoning?: string;
  manually_overridden?: boolean;
  overridden_at?: string;
}

interface CallListItem {
  index: number;
  dispatcherName: string;
  transcriptFilename: string;
  audioFilename?: string;
  gradePercentage?: number;
  detectedNatureCode?: string;
  nature: string;
  natureCodes: string[];
  filenameNatureCodes: string[];
  formattedDateTime: string;
  searchText: string;
}

interface EditableGradeData {
  grade_percentage: number;
  detected_nature_code: string;
  nature_code_name?: string;
  nature_code_reasoning?: string;
  grades: Record<string, EditableQuestionGrade>;
}

interface GradeSaveResponse {
  new_grade?: number;
  filename?: string;
  record_dir?: string;
  renamed_files?: Record<string, string>;
}

interface PersistedGradeResult {
  response: GradeSaveResponse;
  transcriptFilename: string;
}

type IdNameLike = {
  id?: unknown;
  name?: unknown;
};

/* =========================
  Helpers
========================= */

const getFileParts = (filename: string | undefined): FileParts => {
  if (!filename) {
    return {
      name: "[name]",
      dateTime: new Date(2000, 0, 1, 0, 0, 0),
      nature: "[nature]",
      description: "[desc]",
      extension: "[ext]"
    } as FileParts;
  }

  const lastDotIndex = filename.lastIndexOf(".");
  if (lastDotIndex === -1) {
    throw new Error("Invalid filename: missing extension");
  }

  const namePart = filename.slice(0, lastDotIndex);
  const extension = filename.slice(lastDotIndex + 1);

  const parts = namePart.split("_");

  if (parts.length < 4) {
    throw new Error("Invalid filename: not enough parts");
  }

  const name = parts[0];
  const dateStr = parts[1];
  const timeStr = parts[2];
  const nature = parts[3];
  const description = parts.length > 4 ? parts.slice(4).join("_") : "";

  // Parse date (YYYYMMDD) and time (HHMMSS)
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(4, 6)) - 1; // JS months are 0-based
  const day = Number(dateStr.slice(6, 8));

  const hours = Number(timeStr.slice(0, 2));
  const minutes = Number(timeStr.slice(2, 4));
  const seconds = Number(timeStr.slice(4, 6));

  const dateTime = new Date(year, month, day, hours, minutes, seconds);

  return {
    name,
    dateTime,
    nature,
    description,
    extension
  } as FileParts;
}

const buildFallbackPages = (dispatcher: Dispatcher): DispatcherPageEntry[] => {
  const records = dispatcher.records || [];
  const grades = dispatcher.grades || {};

  return records
    .filter((record) => record.transcriptFile && grades[record.transcriptFile])
    .map((record, i) => ({
      dispatcherId: dispatcher.id,
      transcriptFilename: record.transcriptFile as string,
      uploadOrder: i,
    }));
};

const calculateOverallGrade = (
  files: string[],
  grades: Dispatcher["grades"]
): number | null => {
  const safeGrades = grades || {};
  const graded = files.filter((f) => safeGrades[f]);

  if (graded.length === 0) return null;

  const total = graded.reduce(
    (sum, f) => sum + safeGrades[f].grade_percentage,
    0
  );

  return total / graded.length;
};

const getQuestionStatusClassName = (status?: string): string => {
  switch ((status || "").trim().toLowerCase()) {
    // Grading Key:
    // 1 = Asked Correctly (100%)
    // 2 = Not Asked (0%)
    // 3 = Asked Incorrectly (0%)
    // 4 = Not As Scripted (50% - partial credit)
    // 5 = N/A (exclude from calculation)
    // 6 = Obvious (100% - full credit)
    // RC = Recorded Correctly (exclude from calculation)

    // Full credit
    case "asked correctly":
      return "text-green-600 font-semibold";
    case "obvious":
      return "text-blue-600 font-semibold";

    // No credit
    case "not asked":
    case "asked incorrectly":
      return "text-red-600 font-semibold";

    // Partial credit
    case "not as scripted":
      return "text-yellow-600 font-semibold";

    // Everything else exlcuded      
    default:
      return "text-gray-600 font-medium";
  }
};

const GRADE_KEY: Record<string, string> = {
  "1": "Asked Correctly",
  "2": "Not Asked",
  "3": "Asked Incorrectly",
  "4": "Not As Scripted",
  "5": "Not Applicable",
  "6": "Obvious",
  RC: "Recorded Correctly",
};

const paginationButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

const printButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-sky-300 bg-sky-100 px-4 py-2 text-sm font-medium text-sky-800 shadow-sm transition-colors hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

const regradeButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-green-300 bg-green-100 px-4 py-2 text-sm font-medium text-green-800 shadow-sm transition-colors hover:bg-green-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

const formatDateRangePart = (dateValue?: string): string | null => {
  if (!dateValue) {
    return null;
  }

  const [year, month, day] = dateValue.split("-");
  if (!year || !month || !day) {
    return null;
  }

  return `${Number(month)}/${Number(day)}/${year}`;
};

const safeGetFileParts = (filename: string | undefined): FileParts | null => {
  if (!filename) {
    return null;
  }

  try {
    return getFileParts(filename);
  } catch {
    return null;
  }
};

const getNatureFromRecordName = (recordName?: string): string | null => {
  if (!recordName) {
    return null;
  }

  const parts = recordName.split("_");
  if (parts.length < 3) {
    return null;
  }

  return parts.slice(2).join("_");
};

const formatCallDateTime = (fileParts: FileParts | null): string => {
  if (!fileParts) {
    return "Unknown time";
  }

  return `${fileParts.dateTime.toLocaleDateString()}, ${fileParts.dateTime.toLocaleTimeString(
    [],
    {
      hour: "numeric",
      minute: "2-digit",
    }
  )}`;
};

const formatElapsedTime = (ms: number | null) => {
  if (!ms || ms < 0) return "00:00";

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
      .toString()
      .padStart(2, "0")}`;
  }

  return `${minutes.toString().padStart(2, "0")}:${seconds
    .toString()
    .padStart(2, "0")}`;
};

const cloneGradeData = (
  grade: EditableGradeData | null
): EditableGradeData | null => {
  if (!grade) {
    return null;
  }

  return {
    ...grade,
    grades: Object.fromEntries(
      Object.entries(grade.grades || {}).map(([key, question]) => [
        key,
        { ...question },
      ])
    ),
  };
};

const normalizeTextValue = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }

  if (value && typeof value === "object") {
    const maybeIdName = value as IdNameLike;
    if (typeof maybeIdName.id === "string") {
      return maybeIdName.id;
    }
    if (typeof maybeIdName.name === "string") {
      return maybeIdName.name;
    }
  }

  return "";
};

const normalizeGradeCode = (value: unknown): string => {
  const code = String(value ?? "").trim();
  return GRADE_KEY[code] ? code : "2";
};

const getDisplayStatus = (question: EditableQuestionGrade | undefined): string => {
  if (!question) {
    return "";
  }

  const normalizedStatus = normalizeTextValue(question.status);
  if (normalizedStatus) {
    return normalizedStatus;
  }

  return GRADE_KEY[normalizeGradeCode(question.code)] || "";
};


const getRecordNameFromOutputDestination = (outputDestination?: string): string => {
  if (!outputDestination) {
    return "";
  }

  const pathParts = outputDestination
    .replace(/\\/g, "/")
    .split("/")
    .filter(Boolean);

  return pathParts[pathParts.length - 1] || "";
};

/* =========================
   Component
========================= */

const DispatcherDetails = ({
  dispatcher,
  onDispatcherChange,
  initialRecordName,
  startDate,
  endDate,
}: DispatcherDetailsProps) => {
  const router = useRouter();
  const [isDeletingCall, setIsDeletingCall] = useState(false);
  const [deleteCallError, setDeleteCallError] = useState("");

  /* -------- State -------- */
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isEditingGrades, setIsEditingGrades] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState<string | null>(null);
  const [gradeData, setGradeData] = useState<EditableGradeData | null>(null);
  const [originalGradeData, setOriginalGradeData] = useState<EditableGradeData | null>(null);
  const [gradeSaveMessage, setGradeSaveMessage] = useState("");
  const [isGradeSaving, setIsGradeSaving] = useState(false);
  const [isNatureCodesLoading, setIsNatureCodesLoading] = useState(false);
  const [isNatureCodeTemplateLoading, setIsNatureCodeTemplateLoading] = useState(false);
  const [natureCodeOptions, setNatureCodeOptions] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [transcriptNeedsRegrade, setTranscriptNeedsRegrade] = useState(false);
  const [transcriptSaveMessage, setTranscriptSaveMessage] = useState("");
  const [isTranscriptSaving, setIsTranscriptSaving] = useState(false);
  const [isCallListOpen, setIsCallListOpen] = useState(false);
  const [callSearchQuery, setCallSearchQuery] = useState("");
  const [natureFilter, setNatureFilter] = useState("all");
  const [isRegrading, setIsRegrading] = useState(false);
  const [regradeProgress, setRegradeProgress] = useState(0);
  const [regradeStep, setRegradeStep] = useState("");
  const [regradeStartedAt, setRegradeStartedAt] = useState<number | null>(null);
  const [regradeElapsedNow, setRegradeElapsedNow] = useState<number>(Date.now());
  const playerControllerRef = useRef<PlayerControllerHandle | null>(null);

  const renderJustification = (text: string) => text.split(/(\b(?:\d+:)?\d{1,3}:[0-5]\d(?:\.\d+)?\b|\b\d+(?:\.\d+)?\s*(?:seconds?|secs?|s)\b)/gi).map((part, index) => {
    if (!/^(?:\d+:)?\d{1,3}:[0-5]\d(?:\.\d+)?$|^\d+(?:\.\d+)?\s*(?:seconds?|secs?|s)$/i.test(part)) return part;
    const seconds = part.includes(":") ? part.split(":").reduce((total, value) => total * 60 + Number(value), 0) : parseFloat(part);
    return <button key={index} type="button" onClick={() => playerControllerRef.current?.seekTo(seconds)} aria-label={`Jump to ${part} in transcript`} className="rounded px-0.5 font-medium text-blue-700 underline decoration-dotted underline-offset-2 hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-500">{part}</button>;
  });

  useEffect(() => {
    if (!isRegrading) return;

    const intervalId = window.setInterval(() => {
      setRegradeElapsedNow(Date.now());
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isRegrading]);

  /* -------- Derived Data -------- */
  const activePages = useMemo(
    () => buildFallbackPages(dispatcher),
    [dispatcher]
  );

  useEffect(() => {
    if (!activePages.length) return setCurrentIndex(0);

    if (!initialRecordName) {
      setCurrentIndex(0);
      return;
    }

    const idx = activePages.findIndex((page) => {
      const record = dispatcher.records?.find(
        (candidate) => candidate.transcriptFile === page.transcriptFilename
      );
      return record?.name === initialRecordName;
    });

    setCurrentIndex(idx >= 0 ? idx : 0);
  }, [activePages, dispatcher.records, initialRecordName]);

  const safeIndex =
    activePages.length > 0
      ? Math.min(currentIndex, activePages.length - 1)
      : 0;
  const currentPage = activePages[safeIndex];
  const activeDispatcher = dispatcher;
  const records = useMemo(
    () => activeDispatcher.records || [],
    [activeDispatcher.records]
  );
  const transcripts = useMemo(
    () => activeDispatcher.files?.transcriptFiles || [],
    [activeDispatcher.files?.transcriptFiles]
  );
  const grades = useMemo(
    () => activeDispatcher.grades || {},
    [activeDispatcher.grades]
  );
  const recordByTranscript = new Map<string, DispatcherRecord>(
    records
      .filter((record): record is DispatcherRecord & { transcriptFile: string } =>
        Boolean(record.transcriptFile)
      )
      .map((record) => [record.transcriptFile, record])
  );

  const currentTranscript = currentPage?.transcriptFilename;
  const currentGrade = currentTranscript
    ? grades[currentTranscript]
    : undefined;
  const questionGrades = currentGrade?.grades || currentGrade?.per_question || {};
  const detectedNatureCodeValue =
    normalizeTextValue(
      gradeData?.detected_nature_code ?? currentGrade?.detected_nature_code ?? ""
    );
  const natureCodeReasoning =
    typeof gradeData?.nature_code_reasoning === "string"
      ? gradeData.nature_code_reasoning
      : typeof currentGrade?.nature_code_reasoning === "string"
        ? currentGrade.nature_code_reasoning
        : "";
  const hasDetectedNatureCodeOption = natureCodeOptions.some(
    (protocol) => protocol.id === detectedNatureCodeValue
  );
  const activeDispatcherName = normalizeTextValue(activeDispatcher.name) || activeDispatcher.id;

  const currentRecord = currentTranscript
    ? recordByTranscript.get(currentTranscript)
    : undefined;
  const matchedAudio = currentRecord?.audioFile;
  const currentFileParts = safeGetFileParts(currentTranscript);
  const matchedAudioFileParts = safeGetFileParts(matchedAudio);
  const regradeElapsedTime = formatElapsedTime(
    regradeStartedAt ? regradeElapsedNow - regradeStartedAt : null
  );

  const callListItems = useMemo<CallListItem[]>(
    () =>
      activePages.map((page, index) => {
        const record = records.find(
          (dispatcherRecord) =>
            dispatcherRecord.transcriptFile === page.transcriptFilename
        );
        const grade = grades[page.transcriptFilename];
        const transcriptParts = safeGetFileParts(page.transcriptFilename);
        const audioParts = safeGetFileParts(record?.audioFile);
        const detectedNatureCode = normalizeTextValue(
          grade?.detected_nature_code ?? ""
        );
        const filenameNatureCodes = Array.from(
          new Set(
            [
              transcriptParts?.nature,
              audioParts?.nature,
              getNatureFromRecordName(record?.name),
            ].filter((nature): nature is string => Boolean(nature))
          )
        );
        const natureCodes = Array.from(
          new Set(
            [
              ...filenameNatureCodes,
              detectedNatureCode,
            ].filter((nature): nature is string => Boolean(nature))
          )
        );
        const nature = natureCodes[0] || "Unknown";
        const formattedDateTime = formatCallDateTime(transcriptParts || audioParts);
        const searchText = [
          activeDispatcherName,
          page.transcriptFilename,
          record?.audioFile,
          record?.name,
          ...natureCodes,
          formattedDateTime,
          typeof grade?.grade_percentage === "number"
            ? `${grade.grade_percentage}`
            : "",
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return {
          index,
          dispatcherName: activeDispatcherName,
          transcriptFilename: page.transcriptFilename,
          audioFilename: record?.audioFile,
          gradePercentage: grade?.grade_percentage,
          detectedNatureCode,
          nature,
          natureCodes: natureCodes.length ? natureCodes : ["Unknown"],
          filenameNatureCodes:
            filenameNatureCodes.length ? filenameNatureCodes : ["Unknown"],
          formattedDateTime,
          searchText,
        };
      }),
    [activeDispatcherName, activePages, grades, records]
  );

  const natureOptions = useMemo(
    () =>
      Array.from(new Set(callListItems.flatMap((item) => item.filenameNatureCodes)))
        .filter((nature) => nature !== "Unknown")
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
    [callListItems]
  );

  useEffect(() => {
    if (natureFilter !== "all" && !natureOptions.includes(natureFilter)) {
      setNatureFilter("all");
    }
  }, [natureFilter, natureOptions]);

  useEffect(() => {
    setCallSearchQuery("");
    setNatureFilter("all");
  }, [dispatcher.id, endDate, startDate]);

  const normalizedCallSearchQuery = callSearchQuery.trim().toLowerCase();
  const filteredCallListItems = callListItems.filter((item) => {
    const matchesNature =
      natureFilter === "all" || item.natureCodes.includes(natureFilter);
    const matchesSearch =
      !normalizedCallSearchQuery ||
      item.searchText.includes(normalizedCallSearchQuery);

    return matchesNature && matchesSearch;
  });

  const selectCall = (index: number) => {
    setCurrentIndex(index);
    setIsCallListOpen(false);
  };
  const canMovePrevious = activePages.length > 0 && safeIndex > 0;
  const canMoveNext =
    activePages.length > 0 && safeIndex < activePages.length - 1;

  const overallGrade = calculateOverallGrade(transcripts, grades);
  const formattedStartDate = formatDateRangePart(startDate);
  const formattedEndDate = formatDateRangePart(endDate);
  const headerTitle =
    formattedStartDate && formattedEndDate
      ? `${activeDispatcherName} (${formattedStartDate} - ${formattedEndDate})`
      : activeDispatcherName;
  const backQuery = new URLSearchParams();

  if (startDate) {
    backQuery.set("startDate", startDate);
  }

  if (endDate) {
    backQuery.set("endDate", endDate);
  }

  const dispatcherHref = `/records/${encodeURIComponent(activeDispatcher.id)}`;
  const backHref = backQuery.toString()
    ? `${dispatcherHref}?${backQuery.toString()}`
    : dispatcherHref;

  const persistCurrentGrades = async (
    options?: {
      showMessage?: boolean;
      closeEditor?: boolean;
      refreshAfterSave?: boolean;
    }
  ): Promise<PersistedGradeResult> => {
    if (!currentTranscript || !currentGrade || !gradeData) {
      throw new Error("No current grade is available to save.");
    }

    const gradeFilename =
      currentRecord?.gradeFile ||
      currentTranscript.replace(/_transcript\.json$/i, "_grades.json");
    const nextQuestions = Object.fromEntries(Object.entries(gradeData.grades || questionGrades).map(([key, question]) => {
      const original = originalGradeData?.grades[key];
      const changed = !original || question.code !== original.code || question.label !== original.label || (question.reasoning || "") !== (original.reasoning || "");
      return [key, changed ? { ...question, manually_overridden: true, overridden_at: new Date().toISOString() } : question];
    }));
    const replacementPayload = {
      ...currentGrade,
      ...gradeData,
      grades: nextQuestions,
      ...(currentGrade?.per_question ? { per_question: nextQuestions } : {}),
    };

    const response = await putBackendFile<GradeSaveResponse>(
      gradeFilename,
      replacementPayload
    );
    const renamedFiles = response.renamed_files || {};
    const nextTranscript = renamedFiles[currentTranscript] || currentTranscript;

    if (options?.showMessage ?? true) {
      setGradeSaveMessage("Grades saved.");
    }

    if (options?.closeEditor ?? true) {
      setIsEditingGrades(false);
      setEditingQuestion(null);
    }

    if (options?.refreshAfterSave ?? true) {
      const refreshedRecordName =
        getRecordNameFromOutputDestination(response.record_dir) ||
        currentRecord?.name ||
        "";

      if (refreshedRecordName) {
        await refreshRecordState(
          refreshedRecordName,
          options?.showMessage ?? true ? "Grades saved." : undefined
        );
      }
    }

    return {
      response,
      transcriptFilename: nextTranscript,
    };
  };

  const refreshRecordState = async (
    recordName: string,
    successMessage?: string
  ) => {
    const refreshedRecord = await fetchDispatcherRecordDetails(
      activeDispatcher.id,
      recordName
    );

    if (!refreshedRecord.transcriptFile || !refreshedRecord.gradeFile) {
      throw new Error("Refreshed record is missing transcript or grade file.");
    }

    const refreshedTranscriptFile = refreshedRecord.transcriptFile;
    const refreshedGrade = await fetchGradeFile(refreshedRecord.gradeFile);
    const previousRecordName = currentRecord?.name;
    const previousTranscript = currentTranscript;
    const nextRecords = (dispatcher.records || []).map((record) => {
      if (
        record.name === previousRecordName ||
        record.transcriptFile === previousTranscript
      ) {
        return refreshedRecord;
      }

      return record;
    });

    const nextTranscriptFiles = nextRecords
      .map((record) => record.transcriptFile)
      .filter((file): file is string => Boolean(file));
    const nextAudioFiles = nextRecords
      .map((record) => record.audioFile)
      .filter((file): file is string => Boolean(file));
    const nextGrades = { ...(dispatcher.grades || {}) };

    if (previousTranscript && previousTranscript !== refreshedRecord.transcriptFile) {
      delete nextGrades[previousTranscript];
    }

    nextGrades[refreshedTranscriptFile] = refreshedGrade;

    onDispatcherChange({
      ...dispatcher,
      overallGrade: calculateOverallGrade(nextTranscriptFiles, nextGrades) ?? 0,
      records: nextRecords,
      files: {
        transcriptFiles: nextTranscriptFiles,
        audioFiles: nextAudioFiles,
      },
      grades: nextGrades,
    });

    if (successMessage) {
      setGradeSaveMessage(successMessage);
    }
  };

  const handleEditButtonClick = async () => {
    if (!isEditingTranscript) {
      setTranscriptSaveMessage("");
      setIsEditingTranscript(true);
      return;
    }

    setIsTranscriptSaving(true);
    setTranscriptSaveMessage("");

    try {
      const saved = await playerControllerRef.current?.saveTranscriptChanges();
      if (saved) {
        setTranscriptSaveMessage("Transcript saved.");
      } else {
        setTranscriptSaveMessage("Failed to save transcript.");
      }
    } catch (error) {
      console.error("Error saving transcript:", error);
      setTranscriptSaveMessage("Failed to save transcript.");
    } finally {
      setIsTranscriptSaving(false);
      setIsEditingTranscript(false);
    }
  };

  const handleGradesEditButtonClick = async () => {
    if (!isEditingGrades) {
      setGradeSaveMessage("");
      setOriginalGradeData(cloneGradeData(gradeData));
      setIsEditingGrades(true);
      return;
    }

    if (!currentTranscript || !currentGrade || !gradeData) {
      return;
    }

    setIsGradeSaving(true);
    setGradeSaveMessage("");

    try {
      await persistCurrentGrades({
        showMessage: true,
        closeEditor: true,
      });
    } catch (error) {
      console.error("Error saving grades:", error);
      setGradeSaveMessage("Failed to save grades.");
    } finally {
      setIsGradeSaving(false);
    }
  };

  const handleRegrade = async () => {
    if (!currentTranscript || !currentRecord?.name || !gradeData) {
      setGradeSaveMessage("No record is available to regrade.");
      return;
    }

    setIsRegrading(true);
    setRegradeProgress(10);
    setRegradeStep("Saving transcript...");
    const startedAt = Date.now();
    setRegradeStartedAt(startedAt);
    setRegradeElapsedNow(startedAt);
    setGradeSaveMessage("");
    setTranscriptSaveMessage("");

    try {
      const transcriptPayload = playerControllerRef.current?.getTranscriptData();
      if (transcriptPayload) {
        await putBackendFile(currentTranscript, transcriptPayload);
      }

      setRegradeProgress(30);
      setRegradeStep("Saving grades...");
      const saveResult = await persistCurrentGrades({
        showMessage: false,
        closeEditor: true,
        refreshAfterSave: false,
      });

      const recordName =
        getRecordNameFromOutputDestination(saveResult.response.record_dir) ||
        currentRecord.name;

      setRegradeProgress(60);
      setRegradeStep("Regrading call...");
      const regradeResponse = await regradeRecord(activeDispatcher.id, recordName);

      setRegradeProgress(85);
      setRegradeStep("Refreshing record...");
      const refreshedRecordName =
        getRecordNameFromOutputDestination(regradeResponse.outputDestination) ||
        recordName;
      await refreshRecordState(refreshedRecordName);

      setTranscriptNeedsRegrade(false);
      setRegradeProgress(100);
      setRegradeStep("Regrade complete.");
    } catch (error) {
      console.error("Error regrading record:", error);
      setGradeSaveMessage("Failed to regrade call.");
    } finally {
      window.setTimeout(() => {
        setIsRegrading(false);
        setRegradeProgress(0);
        setRegradeStep("");
        setRegradeStartedAt(null);
      }, 400);
    }
  };

  const handleCancelGradesEdit = () => {
    setGradeData(cloneGradeData(originalGradeData));
    setGradeSaveMessage("");
    setIsEditingGrades(false);
      setEditingQuestion(null);
  };

  useEffect(() => {
    if (!currentGrade) {
      setGradeData(null);
      setOriginalGradeData(null);
      setIsEditingGrades(false);
      setEditingQuestion(null);
      return;
    }

    const sourceQuestions = currentGrade.grades || currentGrade.per_question || {};
    const initialGradeData = {
      grade_percentage: currentGrade.grade_percentage,
      detected_nature_code: normalizeTextValue(currentGrade.detected_nature_code),
      nature_code_name: normalizeTextValue(currentGrade.nature_code_name),
      grades: Object.fromEntries(
        Object.entries(sourceQuestions).map(([key, question]) => {
          const typedQuestion = question as EditableQuestionGrade;
          return [key, { ...typedQuestion }];
        })
      ),
    } satisfies EditableGradeData;

    setGradeData(cloneGradeData(initialGradeData));
    setOriginalGradeData(cloneGradeData(initialGradeData));
  }, [currentGrade, currentTranscript]);

  useEffect(() => {
    setGradeSaveMessage("");
    setTranscriptSaveMessage("");
    setTranscriptNeedsRegrade(false);
  }, [currentTranscript]);

  useEffect(() => {
    let isMounted = true;

    const loadNatureCodes = async () => {
      setIsNatureCodesLoading(true);

      try {
        const options = await fetchNatureCodeOptions();
        if (isMounted) {
          setNatureCodeOptions(options);
        }
      } catch (error) {
        console.error("Error loading nature codes:", error);
        if (isMounted) {
          setGradeSaveMessage("Failed to load nature codes.");
        }
      } finally {
        if (isMounted) {
          setIsNatureCodesLoading(false);
        }
      }
    };

    loadNatureCodes();

    return () => {
      isMounted = false;
    };
  }, []);

  const handleGradeChange = (field: string, value: string | number) => {
    setGradeData((previous) => {
      if (!previous) {
        return previous;
      }

      if (field === "grade_percentage") {
        const numericValue =
          typeof value === "number" ? value : Number(value);
        return {
          ...previous,
          grade_percentage: Number.isFinite(numericValue)
            ? numericValue
            : previous.grade_percentage,
        };
      }

      if (field === "detected_nature_code") {
        return { ...previous, detected_nature_code: String(value) };
      }

      if (field.startsWith("question_")) {
        const questionId = field.replace("question_", "");
        const nextGrades = { ...(previous.grades || {}) };
        const gradeCode = String(value);

        if (nextGrades[questionId]) {
          const normalizedCode = normalizeGradeCode(gradeCode);
          nextGrades[questionId] = {
            ...nextGrades[questionId],
            code: normalizedCode,
            status: GRADE_KEY[normalizedCode] || nextGrades[questionId].status,
          };
        }

        return { ...previous, grades: nextGrades };
      }

      return previous;
    });
  };

  const handleDetectedNatureCodeChange = async (natureCodeId: string) => {
    if (!gradeData) {
      return;
    }

    setGradeSaveMessage("");

    if (!natureCodeId) {
      setGradeData((previous) =>
        previous
          ? {
              ...previous,
              detected_nature_code: "",
              nature_code_name: "",
            }
          : previous
      );
      return;
    }

    if (
      gradeData.detected_nature_code === natureCodeId &&
      Object.keys(gradeData.grades || {}).length > 0
    ) {
      return;
    }

    setIsNatureCodeTemplateLoading(true);

    try {
      const template = await fetchNatureCodeGradeTemplate(natureCodeId);
      setGradeData((previous) =>
        previous
          ? {
              ...previous,
              detected_nature_code: template.detected_nature_code,
              nature_code_name: template.nature_code_name || "",
              grades: Object.fromEntries(
                Object.entries(template.grades || {}).map(([key, question]) => [
                  key,
                  { ...question },
                ])
              ),
            }
          : previous
      );
    } catch (error) {
      console.error("Error loading nature code template:", error);
      setGradeSaveMessage("Failed to load questions for that nature code.");
    } finally {
      setIsNatureCodeTemplateLoading(false);
    }
  };

  const handleQuestionLabelChange = (questionId: string, value: string) => {
    setGradeData((previous) => {
      if (!previous) {
        return previous;
      }

      const nextGrades = { ...(previous.grades || {}) };
      if (nextGrades[questionId]) {
        nextGrades[questionId] = {
          ...nextGrades[questionId],
          label: value,
        };
      }

      return { ...previous, grades: nextGrades };
    });
  };

  const handleAddQuestion = () => {
    setGradeData((previous) => {
      if (!previous) {
        return previous;
      }

      const questionId = `custom_${Date.now()}`;
      return {
        ...previous,
        grades: {
          ...(previous.grades || {}),
          [questionId]: {
            code: "2",
            label: "New Question",
            status: "Not Asked",
            reasoning: "",
          },
        },
      };
    });
  };

  const handleDeleteQuestion = (questionId: string) => {
    setGradeData((previous) => {
      if (!previous) {
        return previous;
      }

      const nextGrades = { ...(previous.grades || {}) };
      delete nextGrades[questionId];
      return { ...previous, grades: nextGrades };
    });
  };


  const buildPrintRecord = async (transcriptFilename: string): Promise<PrintCallRecord | null> => {
  const grade = grades[transcriptFilename];
  if (!grade) return null;

  const fileParts = getFileParts(transcriptFilename);
  const qGrades = grade.grades || grade.per_question || {};
  const record = recordByTranscript.get(transcriptFilename);

  let transcriptData: TranscriptData | null = null;
  try {
    const { fetchBackendFile } = await import("@/lib/api");
    transcriptData = await fetchBackendFile<TranscriptData>(transcriptFilename);
  } catch {
    console.warn("Could not load transcript for print:", transcriptFilename);
  }

  return {
    transcriptFilename,
    gradeFilename: record?.gradeFile,
    audioFilename: record?.audioFile,
    dispatcherName: activeDispatcherName,
    dateTime: fileParts.dateTime,
    nature: fileParts.nature,
    gradePercentage: grade.grade_percentage,
    detectedNatureCode: grade.detected_nature_code,
    questionGrades: qGrades,
    transcriptData,
  };
};

const handleDeleteCall = async () => {
  if (!currentRecord || isDeletingCall || isRegrading || isGradeSaving || isTranscriptSaving) return;
  if (!window.confirm(`Delete call "${currentRecord.name}"? This permanently deletes its audio, transcript, grades, and other call files. This cannot be undone.`)) return;
  setIsDeletingCall(true);
  setDeleteCallError("");
  try {
    await deleteCall(activeDispatcher.id, currentRecord.name);
    router.replace(backHref);
    router.refresh();
  } catch (error) {
    setDeleteCallError(error instanceof Error ? error.message : "Could not delete the call.");
    setIsDeletingCall(false);
  }
};

const handlePrintCurrent = async () => {
  if (!currentTranscript) return;
  const record = await buildPrintRecord(currentTranscript);
  if (record) exportRecord([record]);
};

const handlePrintAll = async () => {
  const allTranscripts = transcripts.filter((t) => grades[t]);
  const printRecords = (await Promise.all(allTranscripts.map(buildPrintRecord)))
    .filter((r): r is PrintCallRecord => r !== null);
  if (printRecords.length) exportRecord(printRecords);
};

  /* =========================
     UI
  ========================= */

  return (
    <div className="container mx-auto p-6">
      {/* Header */}
      <div className="mb-6">
        <Link href={backHref} className="text-blue-500 hover:underline">
          ← Back to Dispatcher
        </Link>

        <h1 className="text-3xl font-bold mt-4">
          {headerTitle}
        </h1>

        {overallGrade !== null && (
          <p className="text-blue-600 font-semibold">
            Overall Grade: {overallGrade.toFixed(1)}%
          </p>
        )}

        <p className="text-gray-500">
          Dispatcher ID: {activeDispatcher.id}
        </p>

        <div className="mt-4 flex items-center justify-between gap-4 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
                        <div className="relative">
              <button
                type="button"
                onClick={() => setIsCallListOpen((open) => !open)}
                disabled={activePages.length === 0}
                className={paginationButtonClassName}
                aria-expanded={isCallListOpen}
                aria-controls="dispatcher-call-list"
              >
                <ListFilter className="mr-2 h-4 w-4" aria-hidden="true" />
                All Calls
                <ChevronDown
                  className={`ml-2 h-4 w-4 transition-transform ${
                    isCallListOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isCallListOpen && (
                <div
                  id="dispatcher-call-list"
                  className="absolute left-0 top-full z-20 mt-2 w-[min(88vw,32rem)] rounded-md border border-slate-200 bg-white shadow-lg"
                >
                  <div className="space-y-3 border-b border-slate-200 p-3">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                      <input
                        type="search"
                        value={callSearchQuery}
                        onChange={(event) =>
                          setCallSearchQuery(event.target.value)
                        }
                        placeholder="Search calls..."
                        className="h-9 w-full rounded-md border border-slate-300 bg-white py-1 pl-9 pr-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="call-nature-filter"
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Nature code
                      </label>
                      <select
                        id="call-nature-filter"
                        value={natureFilter}
                        onChange={(event) =>
                          setNatureFilter(event.target.value)
                        }
                        className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      >
                        <option value="all">All nature codes</option>
                        {natureOptions.map((nature) => (
                          <option key={nature} value={nature}>
                            {nature}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto p-2">
                    {filteredCallListItems.length === 0 ? (
                      <p className="px-3 py-4 text-sm text-slate-500">
                        No calls match those filters.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {filteredCallListItems.map((item) => {
                          const isSelected = item.index === safeIndex;

                          return (
                            <button
                              key={`${item.dispatcherName}-${item.transcriptFilename}-${item.index}`}
                              type="button"
                              onClick={() => selectCall(item.index)}
                              className={`w-full rounded-md border px-3 py-2 text-left text-sm transition ${
                                isSelected
                                  ? "border-blue-500 bg-blue-50"
                                  : "border-transparent hover:bg-slate-50"
                              }`}
                              aria-current={isSelected ? "true" : undefined}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-slate-900">
                                    {item.formattedDateTime}
                                  </p>
                                  <p className="truncate text-xs text-slate-500">
                                    {item.transcriptFilename}
                                  </p>
                                </div>
                                {typeof item.gradePercentage === "number" && (
                                  <span className="shrink-0 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700">
                                    {item.gradePercentage.toFixed(1)}%
                                  </span>
                                )}
                              </div>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700">
                                  {item.nature}
                                </span>
                                {item.detectedNatureCode &&
                                  item.detectedNatureCode !== item.nature && (
                                    <span className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs text-sky-700">
                                      {item.detectedNatureCode}
                                    </span>
                                  )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
            
            <button
              onClick={() => setCurrentIndex((i) => Math.max(i - 1, 0))}
              disabled={!canMovePrevious}
              className={paginationButtonClassName}
            >
              <ChevronLeft className="mr-2 h-4 w-4" aria-hidden="true" />
              Previous Call
            </button>

            <span className="text-sm font-medium text-slate-700">
              {activePages.length === 0
                ? "0 / 0"
                : `${safeIndex + 1} / ${activePages.length}`}
            </span>

            <button
              onClick={() =>
                setCurrentIndex((i) =>
                  Math.min(i + 1, activePages.length - 1)
                )
              }
              disabled={!canMoveNext}
              className={paginationButtonClassName}
            >
              Next Call
              <ChevronRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handlePrintCurrent}
              disabled={!currentTranscript || !currentGrade}
              className={printButtonClassName}
            >
              Print This Call
            </button>
            <button
              type="button"
              onClick={handleDeleteCall}
              disabled={!currentRecord || isDeletingCall || isRegrading || isGradeSaving || isTranscriptSaving}
              className="inline-flex items-center justify-center rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 shadow-sm hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isDeletingCall ? "Deleting..." : "Delete Call"}
            </button>
            {deleteCallError && <p role="alert" className="text-sm text-red-700">{deleteCallError}</p>}
            {transcripts.filter((t) => grades[t]).length > 1 && (
              <button
                onClick={handlePrintAll}
                className={printButtonClassName}
              >
                Print All Calls
              </button>
            )}
          </div>
        </div>
      </div>

      <Card className="mb-6 gap-3 py-4">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0">
              <CardTitle>Call Grading</CardTitle>
              <details className="group mt-1">
                <summary className="cursor-pointer list-none">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-block h-2.5 w-2.5 shrink-0 rotate-[-45deg] border-r-2 border-b-2 border-gray-400 transition-transform group-open:rotate-45"
                    />
                    <span>
                      Nature Code:{" "}
                      {currentFileParts?.nature ||
                        currentGrade?.detected_nature_code ||
                        "Unknown"}
                    </span>
                  </div>
                </summary>
                <CardDescription className="ml-5 mt-1 whitespace-pre-line">
                  {natureCodeReasoning || "No reasoning found."}
                </CardDescription>
              </details>
              <CardDescription className="break-all">
                {currentRecord?.gradeFile ||
                  (currentTranscript
                    ? currentTranscript.replace(/_transcript\.json$/i, "_grades.json")
                    : "")}
              </CardDescription>
            </div>
            <div className="flex flex-col items-end gap-2">
              {isEditingGrades && <div className="flex gap-2">
                <button type="button" onClick={handleCancelGradesEdit} disabled={isGradeSaving || isRegrading || isNatureCodeTemplateLoading} className={paginationButtonClassName}>Cancel</button>
                <button type="button" onClick={handleGradesEditButtonClick} disabled={isGradeSaving || isRegrading || isNatureCodeTemplateLoading} className={paginationButtonClassName}>{isGradeSaving ? "Saving..." : "Save changes"}</button>
              </div>}
              {gradeSaveMessage ? (
                <p
                  className={`text-sm ${
                    gradeSaveMessage.toLowerCase().includes("failed")
                      ? "text-red-600"
                      : "text-green-600"
                  }`}
                >
                  {gradeSaveMessage}
                </p>
              ) : null}
            </div>
          </CardHeader>
        {currentGrade && <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-blue-600">Grade: {currentGrade.grade_percentage}% {isEditingGrades && <span className="text-sm text-amber-700">Unsaved changes; score updates on save</span>}</p>
                  <button type="button" onClick={handleRegrade} disabled={isRegrading || isGradeSaving || isTranscriptSaving || isNatureCodeTemplateLoading} aria-describedby={transcriptNeedsRegrade ? "transcript-regrade-notice" : undefined} className={transcriptNeedsRegrade ? `${regradeButtonClassName.replace(/green/g, "amber")} ring-2 ring-amber-400 ring-offset-2` : regradeButtonClassName}>{isRegrading ? "Regrading..." : "Regrade with AI"}</button>
                </div>
                {transcriptNeedsRegrade && <p id="transcript-regrade-notice" role="status" className="text-sm font-medium text-amber-800">Transcript edited. Regrade with AI to update the results.</p>}
                {Object.values(currentGrade.grades || currentGrade.per_question || {}).some((question) => question.manually_overridden) && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">This result includes manual overrides. Individual questions show their grading source.</p>}
                <label className="block text-sm lg:max-w-xl">Nature code
                  <select value={detectedNatureCodeValue} onChange={(e) => { setIsEditingGrades(true); void handleDetectedNatureCodeChange(e.target.value); }} disabled={isNatureCodesLoading || isNatureCodeTemplateLoading || isGradeSaving || isRegrading} className="mt-1 w-full rounded border border-gray-300 px-3 py-2">
                    <option value="">Select a nature code</option>
                    {!hasDetectedNatureCodeOption && detectedNatureCodeValue && <option value={detectedNatureCodeValue}>Current: {detectedNatureCodeValue}</option>}
                    {natureCodeOptions.map((protocol) => <option key={protocol.id} value={protocol.id}>{protocol.id}: {protocol.name}</option>)}
                  </select>
                </label>
                {isNatureCodeTemplateLoading && <p role="status">Loading question set...</p>}
        </CardContent>}
      </Card>

      {/* Main Grid */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">

        {/* Transcript */}
        <Card className="flex min-w-0 flex-col gap-3 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <CardTitle>Question Grades</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-1 min-h-0 flex-col">
            {currentGrade ? (
              <div className="flex flex-1 min-h-0 flex-col space-y-4">
                <p className="text-sm text-gray-500">Expand a justification to review it. Use the pencil to edit; click a timestamp to jump to the transcript.</p>
                <button type="button" onClick={() => { setIsEditingGrades(true); handleAddQuestion(); }} disabled={isGradeSaving || isRegrading || isNatureCodeTemplateLoading} className={paginationButtonClassName}>Add question</button>
                <div className="space-y-1.5">
                  {Object.entries(gradeData?.grades || questionGrades).map(([key, question]) => {
                    const disabled = isGradeSaving || isRegrading || isNatureCodeTemplateLoading;
                    const beginEdit = () => { setEditingQuestion(key); setIsEditingGrades(true); setGradeSaveMessage(""); };
                    const original = originalGradeData?.grades[key];
                    const changed = !original || question.code !== original.code || question.label !== original.label || (question.reasoning || "") !== (original.reasoning || "");
                    return <div key={key} className="space-y-1 rounded-md border border-gray-200 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-sm"><span className="font-medium">{question.label}</span><span className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${changed || question.manually_overridden ? "border-amber-200 bg-amber-100 text-amber-800" : "border-blue-200 bg-blue-50 text-blue-700"}`}>{changed ? "Manual edit (unsaved)" : question.manually_overridden ? "Manually overridden" : "AI graded"}</span></div>
                        {editingQuestion !== key && (
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs ${getQuestionStatusClassName(getDisplayStatus(question))}`}>{getDisplayStatus(question)}</span>
                          <button type="button" onClick={beginEdit} disabled={disabled} aria-label={`Edit answer and justification for ${question.label}`} title="Edit answer and justification" className="rounded-md border border-gray-200 p-1 text-gray-500 hover:bg-gray-100 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"><Pencil size={14} aria-hidden="true" /></button>
                        </div>
                        )}
                      </div>
                      {editingQuestion === key ? <div className="space-y-3">
                        <label className="block text-sm">Question<input autoFocus value={question.label} onChange={(e) => handleQuestionLabelChange(key, e.target.value)} disabled={disabled} className="mt-1 w-full rounded border p-2" /></label>
                        <label className="block text-sm">Answer<select value={normalizeGradeCode(question.code) || "2"} onChange={(e) => handleGradeChange(`question_${key}`, e.target.value)} disabled={disabled} className="mt-1 w-full rounded border p-2">{Object.entries(GRADE_KEY).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
                        <label className="block text-sm">Justification<textarea rows={4} value={question.reasoning || ""} onChange={(e) => { const reasoning = e.target.value; setGradeData((previous) => previous ? { ...previous, grades: { ...previous.grades, [key]: { ...previous.grades[key], reasoning } } } : previous); }} disabled={disabled} className="mt-1 w-full rounded border p-2" /></label>
                        <div className="flex justify-between"><button type="button" onClick={() => handleDeleteQuestion(key)} disabled={disabled} className="text-sm text-red-600">Delete question</button><button type="button" onClick={() => setEditingQuestion(null)} disabled={disabled} className={paginationButtonClassName}>Done</button></div>
                      </div> : <>

                        <details className="group text-sm">
                          <summary className="flex cursor-pointer list-none items-center gap-1 rounded py-0.5 text-xs text-gray-500 focus-visible:ring-2 focus-visible:ring-blue-500"><ChevronRight size={14} className="transition-transform group-open:rotate-90" aria-hidden="true" />Justification</summary>
                          <div className="ml-5 space-y-2">
                            <p className="whitespace-pre-line text-gray-600">{renderJustification(question.reasoning?.trim() || "No justification provided.")}</p>
                            <button type="button" onClick={beginEdit} disabled={disabled} className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs text-blue-700 hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-blue-500"><Pencil size={12} aria-hidden="true" />Edit justification</button>
                          </div>
                        </details>
                      </>}
                    </div>;
                  })}
                </div>
              </div>
            ) : (
              <p className="text-gray-500">
                No transcript/grade available
              </p>
            )}
          </CardContent>
        </Card>

        {/* Audio */}
        <Card className="flex min-w-0 flex-col gap-3 py-4 lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)] lg:max-h-[calc(100dvh-2rem)]">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0">
              <CardTitle>Audio and Transcript</CardTitle>
              <div>Timestamp: {formatCallDateTime(matchedAudioFileParts)}</div>
              <CardDescription className="break-all">{matchedAudio}</CardDescription>
              <CardDescription className="break-all">{currentTranscript}</CardDescription>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button
                type="button"
                onClick={handleEditButtonClick}
                disabled={!currentTranscript || isTranscriptSaving || isRegrading}
                className={paginationButtonClassName}
              >
                {isTranscriptSaving
                  ? "Saving..."
                  : isEditingTranscript
                    ? "Save Edits"
                    : "Edit Transcript"}
              </button>
              {transcriptSaveMessage ? (
                <p
                  className={`text-sm ${
                    transcriptSaveMessage.toLowerCase().includes("failed")
                      ? "text-red-600"
                      : "text-green-600"
                  }`}
                >
                  {transcriptSaveMessage}
                </p>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="flex flex-1 min-h-0 flex-col">

            {currentTranscript ? (
              <div className="flex flex-1 min-h-0 flex-col">
                <PlayerController
                  ref={playerControllerRef}
                  transcriptFile={currentTranscript}
                  audioFile={matchedAudio}
                  editable={isEditingTranscript && !isRegrading}
                  onTranscriptChange={() => setTranscriptNeedsRegrade(true)}
                  dispatcherName={activeDispatcherName}
                />
              </div>
            ) : (
              <p className="text-gray-500">No audio available</p>
            )}
          </CardContent>
        </Card>

      </div>
      <ProgressModal
        title="Regrading File"
        oneFile={true}
        isOpen={isRegrading}
        progress={regradeProgress}
        currentStep={regradeStep}
        elapsedTime={regradeElapsedTime}
        showProgressBar={false}
      />
    </div>
  );
};

export default DispatcherDetails;
