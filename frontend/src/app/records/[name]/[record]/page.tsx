  /* frontend/src/app/records/[name]/[record]/page.tsx ----------------------------------------------------------------------------------------------------
  
  This file contains the Dispatcher Record Detail page component for the application.
   It displays the details of a specific dispatcher record based on the name and record parameters.
   The page uses Suspense to handle the loading state of the DispatcherDetailsPage component.

  -------------------------------------------------------------------------------------------------------------------------------------------------------*/

"use client";

import React, { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import DispatcherDetailsPage from "@/components/DispatcherDetailsPage";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
 Function that renders the content of the Dispatcher Record Detail page.
 It retrieves the dispatcher name, record name, and date range from the URL parameters.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function DispatcherRecordDetailContent() {
  const params = useParams();
  const searchParams = useSearchParams();

  const dispatcherName = params.name as string;
  const recordName = params.record as string;
  const startDate = searchParams.get("startDate") || undefined;
  const endDate = searchParams.get("endDate") || undefined;

  return (
    <DispatcherDetailsPage
      dispatcherName={dispatcherName}
      recordName={recordName}
      startDate={startDate}
      endDate={endDate}
    />
  );
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
 Function that renders the Dispatcher Record Detail page.
 It uses Suspense to handle the loading state of the DispatcherRecordDetailContent component.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
export default function DispatcherRecordDetailPage() {
  return (
    <Suspense fallback={<div className="container mx-auto p-6"><p>Loading...</p></div>}>
      <DispatcherRecordDetailContent />
    </Suspense>
  );
}
