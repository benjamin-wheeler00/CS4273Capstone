/* frontend/src/app/records/[name]/page.tsx ----------------------------------------------------------------------------------------------------------------

  This file contains the Dispatcher Detail page component for the application.
   It displays the details of a specific dispatcher based on the name parameter.
   The page uses Suspense to handle the loading state of the DispatcherDetailsPage component.

-------------------------------------------------------------------------------------------------------------------------------------------------------*/
"use client";

import React, { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";

import DispatcherDetailsPage from "@/components/DispatcherDetailsPage";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Function that renders the content of the Dispatcher Detail page.
  It retrieves the dispatcher name and date range from the URL parameters.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
function DispatcherDetailContent() {
  const params = useParams();
  const searchParams = useSearchParams();

  const dispatcherName = params.name as string;
  const startDate = searchParams.get("startDate") || undefined;
  const endDate = searchParams.get("endDate") || undefined;

  /*------------------------------------------------------------------------------------------------------------------------------------------------------- 
    Render the DispatcherDetailsPage component with the retrieved parameters.
  -------------------------------------------------------------------------------------------------------------------------------------------------------*/
  return (
    <DispatcherDetailsPage
      dispatcherName={dispatcherName}
      startDate={startDate}
      endDate={endDate}
    />
  );
}

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Function that renders the Dispatcher Detail page.
  It uses Suspense to handle the loading state of the DispatcherDetailContent component.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
export default function DispatcherDetailPage() {
  return (
    <Suspense fallback={<div className="container mx-auto p-6"><p>Loading...</p></div>}>
      <DispatcherDetailContent />
    </Suspense>
  );
}
