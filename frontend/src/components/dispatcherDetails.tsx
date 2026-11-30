/* frontend/src/components/dispatcherDetails.tsx -------------------------------------------------------------------------------------------------------------------------------------------

  This file contains the DispatcherDetails component for displaying detailed information about a specific dispatcher.
  It fetches dispatcher records, grades, and other relevant data, and renders the DispatcherDetails component.

  -------------------------------------------------------------------------------------------------------------------------------------------*/

"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListFilter,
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
  fetchDispatcherRecordDetails,
  fetchGradeFile,
  fetchNatureCodeGradeTemplate,
  fetchNatureCodeOptions,
  putBackendFile,
  regradeRecord,
} from "@/lib/api";
import ProgressModal from "./ProgressModal";


/* -------------------------------------------------------------------------------------------------------------------------------------------------------
  Define the props for the DispatcherDetails component, including dispatcher, onDispatcherChange callback, initial record name, and optional date filters.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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


/* -------------------------------------------------------------------------------------------------------------------------------------------------------
  Function to extract file parts from a given filename, including name, dateTime, nature, description, and extension.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  // Split the filename into parts based on underscores and extract the relevant information.
  const lastDotIndex = filename.lastIndexOf(".");
  if (lastDotIndex === -1) {
    throw new Error("Invalid filename: missing extension");
  }

  const namePart = filename.slice(0, lastDotIndex);       // Extract the part of the filename before the last dot (extension).
  const extension = filename.slice(lastDotIndex + 1);     // Extract the extension of the filename (the part after the last dot).

  const parts = namePart.split("_");                      // Split the name part into components based on underscores.

  if (parts.length < 4) {
    throw new Error("Invalid filename: not enough parts");
  }

  const name = parts[0];                                                // The first part of the filename is considered the name.
  const dateStr = parts[1];                                             // The second part of the filename is considered the date string (YYYYMMDD).
  const timeStr = parts[2];                                             // The third part of the filename is considered the time string (HHMMSS).
  const nature = parts[3];                                              // The fourth part of the filename is considered the nature of the call (e.g., "medical", "fire", etc.).  
  const description = parts.length > 4 ? parts.slice(4).join("_") : ""; // The remaining parts of the filename (if any) are joined together to form the description of the call.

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

/* -------------------------------------------------------------------------------------------------------------------------------------------------------
  Function to build fallback pages for a dispatcher based on their records and grades.
  It filters out records that don't have associated grades and constructs an array of DispatcherPageEntry objects.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/* -------------------------------------------------------------------------------------------------------------------------------------------------------
  Function to calculate the overall grade percentage for a dispatcher based on their transcript files and grades.
  It returns the average grade percentage or null if there are no graded transcripts.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
const calculateOverallGrade = (
  files: string[],
  grades: Dispatcher["grades"] 
): number | null => {
  const safeGrades = grades || {};                      // Use an empty object if grades is undefined or null
  const graded = files.filter((f) => safeGrades[f]);    // Filter out files that have associated grades

  if (graded.length === 0) return null;

  /* -------------------------------------------------------------------------------------------------------------------------------------------------------
    Calculate the total grade percentage by summing the grade percentages of all graded transcripts.
    Return the average grade percentage by dividing the total by the number of graded transcripts.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const total = graded.reduce(
    (sum, f) => sum + safeGrades[f].grade_percentage,
    0
  );

  return total / graded.length;
};

/* -------------------------------------------------------------------------------------------------------------------------------------------------------
  Function to get the CSS class name for a question's status based on its grading key.
  It returns a string representing the appropriate CSS class for styling the status text.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define a mapping of grading keys to their corresponding status descriptions.
  This mapping is used to interpret the grading codes and display the appropriate status for each question.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
const GRADE_KEY: Record<string, string> = {
  "1": "Asked Correctly",
  "2": "Not Asked",
  "3": "Asked Incorrectly",
  "4": "Not As Scripted",
  "5": "Not Applicable",
  "6": "Obvious",
  RC: "Recorded Correctly",
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define CSS class names for various buttons used in the DispatcherDetails component, including pagination, print, and regrade buttons.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
const paginationButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define CSS class names for various buttons used in the DispatcherDetails component, including pagination, print, and regrade buttons.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const printButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-sky-300 bg-sky-100 px-4 py-2 text-sm font-medium text-sky-800 shadow-sm transition-colors hover:bg-sky-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define CSS class names for the regrade button used in the DispatcherDetails component.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const regradeButtonClassName =
  "inline-flex items-center justify-center rounded-md border border-green-300 bg-green-100 px-4 py-2 text-sm font-medium text-green-800 shadow-sm transition-colors hover:bg-green-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 enabled:cursor-pointer";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Utility Functions
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const formatDateRangePart = (dateValue?: string): string | null => {
  if (!dateValue) {
    return null;
  }

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Split the date string (YYYY-MM-DD) into year, month, and day components.
    If any component is missing, return null. Otherwise, format the date as MM/DD/YYYY.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const [year, month, day] = dateValue.split("-");
  if (!year || !month || !day) {
    return null;
  }

  return `${Number(month)}/${Number(day)}/${year}`;
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Safely get file parts from a filename, returning null if the filename is undefined or invalid.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Get the nature of a call from the record name by splitting the name and extracting the relevant part.
  If the record name is undefined or doesn't have enough parts, return null.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const getNatureFromRecordName = (recordName?: string): string | null => {
  if (!recordName) {
    return null;
  }

  // Split the record name into parts based on underscores and extract the nature of the call.
  const parts = recordName.split("_");
  if (parts.length < 3) {
    return null;
  }

  return parts.slice(2).join("_");
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Format the call date and time from the file parts, returning a string representation of the date and time.
  If the file parts are null, return "Unknown time".
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Format the elapsed time in milliseconds into a string representation of hours, minutes, and seconds.
  If the elapsed time is null or negative, return "00:00".
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const formatElapsedTime = (ms: number | null) => {
  if (!ms || ms < 0) return "00:00";

  const totalSeconds = Math.floor(ms / 1000);              // Convert milliseconds to total seconds
  const hours = Math.floor(totalSeconds / 3600);           // Calculate the number of hours
  const minutes = Math.floor((totalSeconds % 3600) / 60);  // Calculate the number of minutes
  const seconds = totalSeconds % 60;

  // Format the elapsed time as HH:MM:SS or MM:SS depending on whether there are hours.
  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${seconds
      .toString()
      .padStart(2, "0")}`;
  }

  return `${minutes.toString().padStart(2, "0")}:${seconds
    .toString()
    .padStart(2, "0")}`;
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Clone the grade data, creating a new object with the same properties.
  If the grade is null, return null.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Normalize a text value, returning a string representation of the value.
  If the value is an object with an "id" or "name" property, return that property as a string.
  If the value is not a string or object, return an empty string.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Normalize a grade code, returning a string representation of the code.
  If the code is not found in the GRADE_KEY mapping, return "2".
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const normalizeGradeCode = (value: unknown): string => {
  const code = String(value ?? "").trim();
  return GRADE_KEY[code] ? code : "2";
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Get the display status for a question's grade, returning a string representation of the status.
  If the question is undefined, return an empty string.
  If the question has a normalized status, return that status.
  If the question's code is found in the GRADE_KEY mapping, return the corresponding status.
  Otherwise, return an empty string.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Get the display reasoning for a question's grade, returning a string representation of the reasoning.
  If the question is undefined, return an empty string.
  If the question has a reasoning property, return that reasoning.
  Otherwise, return an empty string.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  DispatcherDetails component that displays detailed information about a specific dispatcher, including their records, grades, and other relevant data.
  It handles loading state, error handling, and renders the DispatcherDetails component with the fetched data.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
const DispatcherDetails = ({
  dispatcher,
  onDispatcherChange,
  initialRecordName,
  startDate,
  endDate,
}: DispatcherDetailsProps) => {

  /* -------- State for the component, this includes all the necessary state variables for the component -------- */
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isEditingGrades, setIsEditingGrades] = useState(false);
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to update the regrade elapsed time every second while regrading is in progress.
    It sets up an interval to update the regradeElapsedNow state variable every second, and clears the interval when the component unmounts or when regrading is no longer in progress.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  useEffect(() => {
    if (!isRegrading) return;

    /*-------------------------------------------------------------------------------------------------------------------------------------------------------
      Set up an interval to update the regradeElapsedNow state variable every second while regrading is in progress.
      This allows the component to display the elapsed time for the regrading process.
    ------------------------------------------------------------------------------------------------------------------------------------------------------- */
    const intervalId = window.setInterval(() => {
      setRegradeElapsedNow(Date.now());
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isRegrading]);

  /* -------------------------------------------------------------------------------------------------------------------------------------------------------
    useMemo hook to build the active pages for the dispatcher based on their records and grades.
    It filters out records that don't have associated grades and constructs an array of DispatcherPageEntry objects.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const activePages = useMemo(
    () => buildFallbackPages(dispatcher),
    [dispatcher]
  );

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to set the current index based on the initial record name and the active pages.
    It finds the index of the page that matches the initial record name and sets the current index accordingly.
  -------------------------------------------------------------------------------------------------------------------------------------------------------*/ 
  useEffect(() => {
    if (!activePages.length) return setCurrentIndex(0);

    if (!initialRecordName) {
      setCurrentIndex(0);
      return;
    }

    /*-------------------------------------------------------------------------------------------------------------------------------------------------------
      Find the index of the page that matches the initial record name and set the current index accordingly.
      If no matching page is found, set the current index to 0.
    ------------------------------------------------------------------------------------------------------------------------------------------------------- */
    const idx = activePages.findIndex((page) => {
      const record = dispatcher.records?.find(
        (candidate) => candidate.transcriptFile === page.transcriptFilename
      );
      return record?.name === initialRecordName;
    });

    setCurrentIndex(idx >= 0 ? idx : 0);
  }, [activePages, dispatcher.records, initialRecordName]);

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    Calculate the safe index for the current page based on the active pages and the current index.
    It ensures that the current index is within the bounds of the active pages array, and returns 0 if there are no active pages.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const safeIndex =
    activePages.length > 0
      ? Math.min(currentIndex, activePages.length - 1)
      : 0;

  const currentPage = activePages[safeIndex]; // Get the current page based on the safe index and the active pages array.
  const activeDispatcher = dispatcher;        // Alias for the dispatcher prop, used for clarity in the component.

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    useMemo hooks to extract records, transcripts, and grades from the active dispatcher.
    It creates a mapping of transcript files to their corresponding dispatcher records for easy lookup.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const records = useMemo(
    () => activeDispatcher.records || [],
    [activeDispatcher.records]
  );

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    useMemo hook to extract transcript files from the active dispatcher.
    It returns an array of transcript files or an empty array if there are no transcript files.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const transcripts = useMemo(
    () => activeDispatcher.files?.transcriptFiles || [],
    [activeDispatcher.files?.transcriptFiles]
  );

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    useMemo hook to extract grades from the active dispatcher.
    It returns an object mapping transcript files to their corresponding grades or an empty object if there are no grades.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const grades = useMemo(
    () => activeDispatcher.grades || {},
    [activeDispatcher.grades]
  );

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    Create a mapping of transcript files to their corresponding dispatcher records for easy lookup.
    It filters out records that don't have associated transcript files and constructs a Map object.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const recordByTranscript = new Map<string, DispatcherRecord>(
    records
      .filter((record): record is DispatcherRecord & { transcriptFile: string } =>
        Boolean(record.transcriptFile)
      )
      .map((record) => [record.transcriptFile, record])
  );

  const currentTranscript = currentPage?.transcriptFilename; // Get the current transcript filename from the current page, if available.

  // Get the current grade for the current transcript, if available.
  const currentGrade = currentTranscript
    ? grades[currentTranscript]
    : undefined;
  const questionGrades = currentGrade?.grades || currentGrade?.per_question || {}; // Get the question grades for the current grade, if available, or use an empty object as a fallback.

  // Get the current record for the current transcript, if available.
  const detectedNatureCodeValue =
    normalizeTextValue(
      gradeData?.detected_nature_code ?? currentGrade?.detected_nature_code ?? ""
    );

  // Get the reasoning for the nature code from the grade data or current grade, if available.
  const natureCodeReasoning =
    typeof gradeData?.nature_code_reasoning === "string"
      ? gradeData.nature_code_reasoning
      : typeof currentGrade?.nature_code_reasoning === "string"
        ? currentGrade.nature_code_reasoning
        : "";

  // Check if the detected nature code value is present in the nature code options.
  const hasDetectedNatureCodeOption = natureCodeOptions.some(
    (protocol) => protocol.id === detectedNatureCodeValue
  );
  const activeDispatcherName = normalizeTextValue(activeDispatcher.name) || activeDispatcher.id; // Get the active dispatcher name, falling back to the dispatcher ID if the name is not available.

  // Get the current record for the current transcript, if available.
  const currentRecord = currentTranscript
    ? recordByTranscript.get(currentTranscript)
    : undefined;
  const matchedAudio = currentRecord?.audioFile;                // Get the matched audio file for the current record, if available.
  const currentFileParts = safeGetFileParts(currentTranscript); // Get the file parts for the current transcript, if available.
  const matchedAudioFileParts = safeGetFileParts(matchedAudio); // Get the file parts for the matched audio file, if available.

  // Calculate the elapsed time for the regrading process based on the regradeStartedAt and regradeElapsedNow state variables.
  const regradeElapsedTime = formatElapsedTime(
    regradeStartedAt ? regradeElapsedNow - regradeStartedAt : null
  );

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    useMemo hook to build the call list items for the dispatcher based on their active pages, records, and grades.
    It constructs an array of CallListItem objects that contain relevant information for each call, including transcript filename, audio filename, grade percentage, nature codes, and formatted date/time.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const callListItems = useMemo<CallListItem[]>(
    () =>
      activePages.map((page, index) => {
        const record = records.find(
          (dispatcherRecord) =>
            dispatcherRecord.transcriptFile === page.transcriptFilename
        );
        const grade = grades[page.transcriptFilename];                        // Get the grade for the current transcript, if available.
        const transcriptParts = safeGetFileParts(page.transcriptFilename);    // Get the file parts for the current transcript, if available.
        const audioParts = safeGetFileParts(record?.audioFile);               // Get the file parts for the matched audio file, if available.

        // Normalize the detected nature code from the grade, falling back to an empty string if not available.
        const detectedNatureCode = normalizeTextValue(
          grade?.detected_nature_code ?? ""
        );

        // Build a set of unique nature codes from the transcript parts, audio parts, and record name.
        const filenameNatureCodes = Array.from(
          new Set(
            [
              transcriptParts?.nature,
              audioParts?.nature,
              getNatureFromRecordName(record?.name),
            ].filter((nature): nature is string => Boolean(nature))
          )
        );

        // Build a set of unique nature codes from the filename nature codes and the detected nature code.
        const natureCodes = Array.from(
          new Set(
            [
              ...filenameNatureCodes,
              detectedNatureCode,
            ].filter((nature): nature is string => Boolean(nature))
          )
        );
        const nature = natureCodes[0] || "Unknown";                                   // Use the first nature code as the primary nature, falling back to "Unknown" if none are available.
        const formattedDateTime = formatCallDateTime(transcriptParts || audioParts);  // Format the call date and time based on the transcript or audio file parts, falling back to "Unknown time" if not available.

        // Build a search text string that includes relevant information for searching and filtering calls.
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
        
        // Return a CallListItem object for the current page, including relevant information for rendering and filtering calls.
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

  // Generate a list of unique nature options for the nature filter dropdown.
  const natureOptions = useMemo(
    () =>
      Array.from(new Set(callListItems.flatMap((item) => item.filenameNatureCodes)))
        .filter((nature) => nature !== "Unknown")
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })),
    [callListItems]
  );

  // Update the nature filter to "all" if the current nature filter is not in the available nature options.
  useEffect(() => {
    if (natureFilter !== "all" && !natureOptions.includes(natureFilter)) {
      setNatureFilter("all");
    }
  }, [natureFilter, natureOptions]);

  // Reset the call search query and nature filter when the dispatcher ID, start date, or end date changes.
  useEffect(() => {
    setCallSearchQuery("");
    setNatureFilter("all");
  }, [dispatcher.id, endDate, startDate]);

  // Filter the call list items based on the current nature filter and search query.
  const normalizedCallSearchQuery = callSearchQuery.trim().toLowerCase();

  // Filter the call list items based on the current nature filter and search query.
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
  // Check if the previous call is available.
  const canMovePrevious = activePages.length > 0 && safeIndex > 0;

  // Check if the next call is available.
  const canMoveNext =
    activePages.length > 0 && safeIndex < activePages.length - 1;

  const overallGrade = calculateOverallGrade(transcripts, grades);  // Calculate the overall grade percentage for the dispatcher based on their transcripts and grades.
  const formattedStartDate = formatDateRangePart(startDate);        // Format the start date for display in the header title, if available.
  const formattedEndDate = formatDateRangePart(endDate);            // Format the end date for display in the header title, if available.
  
  // Construct the header title based on the active dispatcher name and the formatted date range, if available.
  const headerTitle =
    formattedStartDate && formattedEndDate
      ? `${activeDispatcherName} (${formattedStartDate} - ${formattedEndDate})`
      : activeDispatcherName;

  const backQuery = new URLSearchParams();    // Create a new URLSearchParams object to build the query string for the back link.

  // Add the start date and end date to the query string if they are available.
  if (startDate) {
    backQuery.set("startDate", startDate);
  }

  if (endDate) {
    backQuery.set("endDate", endDate);
  }

  // Construct the back link URL based on the query string, defaulting to "/records" if no query parameters are present.
  const backHref = backQuery.toString()
    ? `/records?${backQuery.toString()}`
    : "/records";

  // Persist the current grades to the backend, updating the grade file and refreshing the record state if necessary.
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

    // Determine the filename for the grade file, either from the current record or by replacing the transcript filename.
    const gradeFilename =
      currentRecord?.gradeFile ||
      currentTranscript.replace(/_transcript\.json$/i, "_grades.json");

    const nextQuestions = gradeData.grades || questionGrades; // Use the updated grades from gradeData or fallback to the existing questionGrades.
    
    // Create a replacement payload for the grade file, merging the current grade data with the updated grades and any per-question data if applicable.
    const replacementPayload = {
      ...currentGrade,
      ...gradeData,
      grades: nextQuestions,
      ...(currentGrade?.per_question ? { per_question: nextQuestions } : {}),
    };

    // Send a PUT request to the backend to update the grade file with the replacement payload.
    const response = await putBackendFile<GradeSaveResponse>(
      gradeFilename,
      replacementPayload
    );
    const renamedFiles = response.renamed_files || {};                           // Get any renamed files from the response, if applicable.
    const nextTranscript = renamedFiles[currentTranscript] || currentTranscript; // Determine the next transcript filename based on any renamed files from the response.

    // Update the grade data state with the new grades and any per-question data if applicable.
    if (options?.showMessage ?? true) {
      setGradeSaveMessage("Grades saved.");
    }
    
    // Close the grades editor if the closeEditor option is true or undefined.
    if (options?.closeEditor ?? true) {
      setIsEditingGrades(false);
    }
    
    // Refresh the record state if the refreshAfterSave option is true or undefined.
    if (options?.refreshAfterSave ?? true) {
      const refreshedRecordName =
        getRecordNameFromOutputDestination(response.record_dir) ||
        currentRecord?.name ||
        "";
      // Refresh the record state with the refreshed record name and show a success message if applicable.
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

  // Refresh the record state by fetching the latest record details and updating the dispatcher state accordingly.
  const refreshRecordState = async (
    recordName: string,
    successMessage?: string
  ) => {
    // Fetch the refreshed record details from the backend using the active dispatcher ID and the provided record name.
    const refreshedRecord = await fetchDispatcherRecordDetails(
      activeDispatcher.id,
      recordName
    );

    // Check if the refreshed record has the required files.
    if (!refreshedRecord.transcriptFile || !refreshedRecord.gradeFile) {
      throw new Error("Refreshed record is missing transcript or grade file.");
    }

    const refreshedTranscriptFile = refreshedRecord.transcriptFile;          // Get the refreshed transcript filename from the refreshed record.
    const refreshedGrade = await fetchGradeFile(refreshedRecord.gradeFile);  // Fetch the refreshed grade data from the backend using the refreshed grade file.
    const previousRecordName = currentRecord?.name;                          // Get the previous record name from the current record, if available.
    const previousTranscript = currentTranscript;                            // Get the previous transcript filename from the current transcript, if available.

    // Update the records in the dispatcher state by replacing the previous record with the refreshed record.
    const nextRecords = (dispatcher.records || []).map((record) => {
      if (
        record.name === previousRecordName ||
        record.transcriptFile === previousTranscript
      ) {
        return refreshedRecord;
      }

      return record;
    });

    // Update the transcript files and audio files in the dispatcher state by filtering out any undefined values.
    const nextTranscriptFiles = nextRecords
      .map((record) => record.transcriptFile)
      .filter((file): file is string => Boolean(file));

    // Update the audio files in the dispatcher state by filtering out any undefined values.
    const nextAudioFiles = nextRecords
      .map((record) => record.audioFile)
      .filter((file): file is string => Boolean(file));

    // Update the grades in the dispatcher state by removing the previous transcript's grade and adding the refreshed grade for the refreshed transcript.
    const nextGrades = { ...(dispatcher.grades || {}) };

    if (previousTranscript && previousTranscript !== refreshedRecord.transcriptFile) {
      delete nextGrades[previousTranscript];
    }

    nextGrades[refreshedTranscriptFile] = refreshedGrade;

    /*-------------------------------------------------------------------------------------------------------------------------------------------------------
      Call the onDispatcherChange callback with the updated dispatcher state, including the overall grade, records, files, and grades.
      This updates the parent component with the latest dispatcher details after refreshing the record state.
    ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the click event for the edit button, toggling between editing and saving the transcript.
    If not currently editing, it sets the editing state to true and clears any save messages.
    If currently editing, it attempts to save the transcript changes and updates the save message accordingly.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the click event for the grades edit button, toggling between editing and saving the grades.
    If not currently editing, it sets the editing state to true and clears any save messages.
    If currently editing, it attempts to save the grades changes and updates the save message accordingly.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the click event for the regrade button, initiating the regrading process.
    It first checks if a transcript, record, and grade data are available.
    If not, it sets an error message and returns.
    Otherwise, it starts the regrading process by saving the transcript, saving the grades, and then regrading the record.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the click event for the cancel grades edit button, reverting the grades to their original values.
    It resets the grade data to the original values, clears any save messages, and sets the editing state to false.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const handleCancelGradesEdit = () => {
    setGradeData(cloneGradeData(originalGradeData));
    setGradeSaveMessage("");
    setIsEditingGrades(false);
  };

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to update the grade data when the current grade or transcript changes.
    It initializes the grade data based on the current grade and sets the original grade data for comparison.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  useEffect(() => {
    if (!currentGrade) {
      setGradeData(null);
      setOriginalGradeData(null);
      setIsEditingGrades(false);
      return;
    }

    const sourceQuestions = currentGrade.grades || currentGrade.per_question || {}; // Get the source questions from the current grade, falling back to an empty object if not available.

    /*-------------------------------------------------------------------------------------------------------------------------------------------------------
      Create an initial grade data object based on the current grade and source questions.
      It normalizes the detected nature code and nature code name, and constructs a grades object from the source questions.
    ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to clear the grade and transcript save messages when the current transcript changes.
    It resets the save messages to an empty string whenever the current transcript is updated.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  useEffect(() => {
    setGradeSaveMessage("");
    setTranscriptSaveMessage("");
  }, [currentTranscript]);

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to load the nature code options from the backend when the component mounts.
    It fetches the nature code options and updates the state accordingly, handling any errors that may occur during the fetch.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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


  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle changes to the grade data fields, updating the state accordingly.
    It supports changes to the grade percentage, detected nature code, and question grades.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle changes to the detected nature code, loading the corresponding grade template if necessary.
    It updates the grade data state with the new detected nature code and its associated questions.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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


  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle changes to the question label, updating the state accordingly.
    It updates the label for the specified question in the grade data state.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the addition of a new question to the grade data.
    It generates a unique question ID and adds a new question with default values to the grades object in the grade data state.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

  /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
    Handle the deletion of a question from the grade data.
    It removes the specified question from the grades object in the grade data state.
  ------------------------------------------------------------------------------------------------------------------------------------------------------- */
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

 /*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Build a print record for the specified transcript filename, including relevant information such as grade data, audio file, and transcript data.
  It fetches the transcript data from the backend and constructs a PrintCallRecord object for printing.
 ------------------------------------------------------------------------------------------------------------------------------------------------------- */
  const buildPrintRecord = async (transcriptFilename: string): Promise<PrintCallRecord | null> => {
  const grade = grades[transcriptFilename];
  if (!grade) return null;

  const fileParts = getFileParts(transcriptFilename);         // Get the file parts for the transcript filename, including date/time and nature code.
  const qGrades = grade.grades || grade.per_question || {};   // Get the question grades from the grade data, falling back to an empty object if not available.
  const record = recordByTranscript.get(transcriptFilename);  // Get the record associated with the transcript filename, if available.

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

/*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Handle the click event for printing the current call's transcript and grade data.
  It builds a print record for the current transcript and exports it for printing.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
const handlePrintCurrent = async () => {
  if (!currentTranscript) return;
  const record = await buildPrintRecord(currentTranscript);
  if (record) exportRecord([record]);
};

/*-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Handle the click event for printing all calls' transcripts and grade data.
  It filters the transcripts to include only those with grades, builds print records for each, and exports them for printing.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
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
          ← Back to Dispatchers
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

          <div className="flex items-center gap-3">
            <button
              onClick={handlePrintCurrent}
              disabled={!currentTranscript || !currentGrade}
              className={printButtonClassName}
            >
              Print This Call
            </button>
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

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Transcript */}
        <Card className="flex h-full flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0">
              <CardTitle>Question Grades</CardTitle>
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
              <CardDescription>
                {currentRecord?.gradeFile ||
                  (currentTranscript
                    ? currentTranscript.replace(/_transcript\.json$/i, "_grades.json")
                    : "")}
              </CardDescription>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button
                type="button"
                onClick={handleGradesEditButtonClick}
                disabled={!currentGrade || isGradeSaving}
                className={paginationButtonClassName}
              >
                {isGradeSaving
                  ? "Saving..."
                  : isEditingGrades
                    ? "Save Edits"
                    : "Edit Grades"}
              </button>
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
          <CardContent className="flex flex-1 min-h-0 flex-col">
            {currentGrade ? (
              <div className="flex flex-1 min-h-0 flex-col space-y-4">
                {isEditingGrades ? (
                  <>
                    <div className="space-y-2">
                      <label className="block text-sm font-medium">
                        Detected Nature Code
                      </label>
                      <select
                        value={detectedNatureCodeValue}
                        onChange={(e) =>
                          void handleDetectedNatureCodeChange(e.target.value)
                        }
                        disabled={isNatureCodesLoading || isNatureCodeTemplateLoading}
                        className="w-full rounded-md border border-gray-300 px-3 py-2"
                      >
                        <option value="">Select a nature code</option>
                        {!hasDetectedNatureCodeOption && detectedNatureCodeValue && (
                          <option value={detectedNatureCodeValue}>
                            Current: {detectedNatureCodeValue}
                          </option>
                        )}
                        {natureCodeOptions.map((protocol) => (
                          <option key={protocol.id} value={protocol.id}>
                            {protocol.id}: {protocol.name}
                          </option>
                        ))}
                      </select>
                      {isNatureCodeTemplateLoading ? (
                        <p className="text-sm text-gray-500">
                          Loading question set...
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-1 min-h-0 max-h-[32rem] flex-col space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block text-sm font-medium">
                          Questions
                        </label>
                        <button
                          type="button"
                          onClick={handleAddQuestion}
                          disabled={isNatureCodeTemplateLoading}
                          className="rounded bg-blue-500 px-2 py-1 text-xs text-white transition-colors hover:bg-blue-600"
                        >
                          Add Question
                        </button>
                      </div>

                      <div className="flex-1 min-h-0 space-y-2 overflow-y-auto">
                        {Object.entries(gradeData?.grades || {}).map(
                          ([key, question]) => (
                            <div
                              key={key}
                              className="flex items-center gap-2 rounded border border-gray-200 p-2"
                            >
                              <input
                                type="text"
                                value={question.label}
                                onChange={(e) =>
                                  handleQuestionLabelChange(
                                    key,
                                    e.target.value
                                  )
                                }
                                disabled={isNatureCodeTemplateLoading}
                                className="flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
                                placeholder="Question label"
                              />
                              <select
                                value={question.code || "2"}
                                onChange={(e) =>
                                  handleGradeChange(
                                    `question_${key}`,
                                    e.target.value
                                  )
                                }
                                disabled={isNatureCodeTemplateLoading}
                                className="rounded border border-gray-300 px-2 py-1 text-sm"
                              >
                                <option value="1">
                                  Asked Correctly
                                </option>
                                <option value="2">Not Asked</option>
                                <option value="3">Asked Incorrectly</option>
                                <option value="4">
                                  Not as Scripted
                                </option>
                                <option value="5">Not Applicable</option>
                                <option value="6">Obvious</option>
                                <option value="RC">Recorded Correctly</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => handleDeleteQuestion(key)}
                                disabled={isNatureCodeTemplateLoading}
                                className="rounded bg-red-500 px-2 py-1 text-xs text-white transition-colors hover:bg-red-600"
                              >
                                Delete
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCancelGradesEdit}
                        disabled={isGradeSaving || isNatureCodeTemplateLoading}
                        className={paginationButtonClassName}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-blue-600">
                        Grade: {currentGrade.grade_percentage}%
                      </p>
                      <div className="flex items-center gap-3">
                        <p className="text-sm text-gray-500">
                          Re-run AI grading using the current nature code and transcript
                        </p>
                        <button
                          type="button"
                          onClick={handleRegrade}
                          disabled={isRegrading || isGradeSaving || isTranscriptSaving}
                          className={regradeButtonClassName}
                        >
                          {isRegrading ? "Regrading..." : "Regrade"}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {Object.entries(questionGrades).map(
                        ([key, question]) => {
                          const typedQuestion = question as EditableQuestionGrade;
                          const displayStatus = getDisplayStatus(typedQuestion);
                          const reasoning = (typedQuestion.reasoning || "").trim();

                          return (
                            <details
                              key={key}
                              className="group"
                            >
                              <summary className="cursor-pointer list-none">
                                <div className="flex items-start justify-between gap-3 text-sm">
                                  <div className="flex min-w-0 items-start gap-2">
                                    <span
                                      aria-hidden="true"
                                      className="mt-1 inline-block h-2.5 w-2.5 shrink-0 rotate-[-45deg] border-r-2 border-b-2 border-gray-400 transition-transform group-open:rotate-45"
                                    />
                                    <span>{typedQuestion.label}</span>
                                  </div>
                                  <span
                                    className={getQuestionStatusClassName(
                                      displayStatus
                                    )}
                                  >
                                    {displayStatus}
                                  </span>
                                </div>
                              </summary>
                              <div className="ml-5 mt-1 whitespace-pre-line text-sm text-gray-600">
                                {reasoning ? `Reasoning: ${reasoning}` : "No reasoning provided for this question."}
                              </div>
                            </details>
                          );
                        }
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="text-gray-500">
                No transcript/grade available
              </p>
            )}
          </CardContent>
        </Card>

        {/* Audio */}
        <Card className="flex h-full flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div className="min-w-0">
              <CardTitle>Audio and Transcript</CardTitle>
              <div>Timestamp: {formatCallDateTime(matchedAudioFileParts)}</div>
              <CardDescription>{matchedAudio}</CardDescription>
              <CardDescription>{currentTranscript}</CardDescription>
            </div>
            <div className="flex flex-col items-end gap-2">
              <button
                type="button"
                onClick={handleEditButtonClick}
                disabled={!currentTranscript || isTranscriptSaving}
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

            {matchedAudio ? (
              <div className="flex flex-1 min-h-0 flex-col">
                <PlayerController
                  ref={playerControllerRef}
                  transcriptFile={currentTranscript}
                  audioFile={matchedAudio}
                  editable={isEditingTranscript}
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
