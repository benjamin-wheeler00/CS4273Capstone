/* frontend/src/components/DispatcherDetailsPage.tsx -------------------------------------------------------------------------------------------------------------------------------------------

  This file contains the DispatcherDetailsPage component for displaying detailed information about a specific dispatcher.
  It fetches dispatcher records, grades, and other relevant data, and renders the DispatcherDetails component.

 -------------------------------------------------------------------------------------------------------------------------------------------*/

"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

import { Dispatcher } from "@/types/dispatcher";
import DispatcherDetails from "@/components/dispatcherDetails";
import {
  fetchDispatcherRecords,
  fetchDispatcherRecordDetails,
  fetchGradeFile,
} from "@/lib/api";

/*-------------------------------------------------------------------------------------------------------------------------------------------
 Define the props for the DispatcherDetailsPage component, including dispatcher name, record name, and optional date filters.
 ------------------------------------------------------------------------------------------------------------------------------------------- */
interface DispatcherDetailsPageProps {
  dispatcherName: string;
  recordName?: string;
  startDate?: string;
  endDate?: string;
}

/*-------------------------------------------------------------------------------------------------------------------------------------------
 DispatcherDetailsPage component that fetches and displays detailed information about a specific dispatcher.
 It handles loading state, error handling, and renders the DispatcherDetails component with the fetched data.
 ------------------------------------------------------------------------------------------------------------------------------------------- */
const DispatcherDetailsPage = ({
  dispatcherName,
  recordName,
  startDate,
  endDate,
}:

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define the props for the DispatcherDetailsPage component, including dispatcher name, record name, and optional date filters.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
 DispatcherDetailsPageProps) => {
  const router = useRouter();
  const [dispatcher, setDispatcher] = useState<Dispatcher | null>(null);
  const [loading, setLoading] = useState(true);

  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
    useEffect hook to load dispatcher details when the component mounts or when the dispatcher name or date filters change.
    It fetches dispatcher records, grades, and other relevant data, and updates the state accordingly.
  -------------------------------------------------------------------------------------------------------------------------------------------------------*/
  useEffect(() => {

    /*-------------------------------------------------------------------------------------------------------------------------------------------------------
      Function to load dispatcher details, including records, grades, and other relevant data.
      It handles loading state, error handling, and updates the dispatcher state with the fetched data.
    -------------------------------------------------------------------------------------------------------------------------------------------------------*/
    const loadDispatcher = async () => {
      setLoading(true);
      try {
        // Fetch the list of record names for the specified dispatcher within the optional date range.
        const recordNames = await fetchDispatcherRecords(dispatcherName, {
          startDate,
          endDate,
        });

        /*-------------------------------------------------------------------------------------------------------------------------------------------------------
          Fetch detailed information for each record, including transcript files, audio files, and grade files.
          It filters out any records that fail to load and constructs the dispatcher object with the fetched data.
        -------------------------------------------------------------------------------------------------------------------------------------------------------*/
        const records = (
          await Promise.all(
            recordNames.map(async (currentRecordName) => {
              try {
                return await fetchDispatcherRecordDetails(
                  dispatcherName,
                  currentRecordName
                );
              } catch (error) {
                console.warn(
                  `Failed to load record ${currentRecordName} for dispatcher ${dispatcherName}:`,
                  error
                );
                return null;
              }
            })
          )
        ).filter((record): record is NonNullable<typeof record> => record !== null);

        // Filter out records that failed to load and construct the dispatcher object with the fetched data.
        const transcriptFiles = records
          .map((record) => record.transcriptFile)
          .filter((file): file is string => Boolean(file));

        // Filter out records that failed to load and construct the dispatcher object with the fetched data.
        const audioFiles = records
          .map((record) => record.audioFile)
          .filter((file): file is string => Boolean(file));

        // Filter out records that failed to load and construct the dispatcher object with the fetched data.
        const gradeFiles = records
          .map((record) => record.gradeFile)
          .filter((file): file is string => Boolean(file));

        // Filter out records that failed to load and construct the dispatcher object with the fetched data.
        const grades: Dispatcher["grades"] = {};

        // Fetch the grade files for each record and store them in the grades object.
        await Promise.all(
          records.map(async (record) => {
            // Filter out records that failed to load and construct the dispatcher object with the fetched data.
            if (!record.gradeFile || !record.transcriptFile) {
              return;
            }
            
            try {
              grades[record.transcriptFile] = await fetchGradeFile(
                record.gradeFile
              );
            } catch (error) {
              console.warn(
                `Failed to load grade file ${record.gradeFile}:`,
                error
              );
            }
          })
        );

        // Filter out records that failed to load and construct the dispatcher object with the fetched data.
        const gradedTranscripts = transcriptFiles.filter(
          (filename) => grades?.[filename]
        );

        // Calculate the overall grade for the dispatcher based on the grades of the individual transcripts.
        const totalGrade = gradedTranscripts.reduce((sum, filename) => {
          return sum + (grades?.[filename]?.grade_percentage || 0);
        }, 0);

        // Calculate the overall grade for the dispatcher based on the grades of the individual transcripts.
        const overallGrade =
          gradedTranscripts.length > 0
            ? totalGrade / gradedTranscripts.length
            : 0;

        // Update the dispatcher state with the fetched data, including overall grade, number of records, number of transcripts, number of grades, and the list of records.
        setDispatcher({
          id: dispatcherName,
          name: dispatcherName,
          overallGrade,
          numRecords: recordNames.length,
          numTranscripts: transcriptFiles.length,
          numGrades: gradeFiles.length,
          files: {
            transcriptFiles,
            audioFiles,
          },
          records,
          grades,
        });
      } catch (error) {
        console.error("Failed loading dispatcher details:", error);
        router.push("/records");
      } finally {
        setLoading(false);
      }
    };

    loadDispatcher();
  }, [dispatcherName, endDate, router, startDate]);

  if (loading) {
    return (
      <div className="container mx-auto p-6">
        <p>Loading...</p>
      </div>
    );
  }

  if (!dispatcher) {
    return (
      <div className="container mx-auto p-6">
        <p>Dispatcher not found.</p>
        <Link href="/records" className="text-blue-500 hover:underline">
          Back to Dispatchers
        </Link>
      </div>
    );
  }
  /*-------------------------------------------------------------------------------------------------------------------------------------------------------
   Render the DispatcherDetails component with the fetched dispatcher data, including dispatcher name, record name, and optional date filters.
  -------------------------------------------------------------------------------------------------------------------------------------------------------*/
  return (
    <DispatcherDetails
      dispatcher={dispatcher}
      onDispatcherChange={setDispatcher}
      initialRecordName={recordName}
      startDate={startDate}
      endDate={endDate}
    />
  );
};

export default DispatcherDetailsPage;
