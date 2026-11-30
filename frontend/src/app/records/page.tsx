/* frontend/src/app/records/page.tsx ---------------------------------------------------------------------------------------------------------------------

  This file contains the Records page component for the application.
  It displays a list of dispatchers and their records.

-------------------------------------------------------------------------------------------------------------------------------------------------------*/

import { Suspense } from "react";                           // Suspense is used to handle the loading state of the DispatcherList component.
import DispatcherList from "@/components/dispatcherList";   // DispatcherList is a component that fetches and displays a list of dispatchers and their records.

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
Function that renders the Records page. It uses Suspense to handle the loading state of the DispatcherList component.
------------------------------------------------------------------------------------------------------------------------------------------------------- */
export default function Records() {
  return (
    <Suspense fallback={<div className="p-4 text-center">Loading records...</div>}>
      <DispatcherList />
    </Suspense>
  );
}
