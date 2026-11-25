"use client";

import { Suspense } from "react";
import CommsModule from "@/app/components/admin/comms/CommsModule";
import { RequireSection } from "@/app/components/admin/shell/RequireSection";
import { ErrorBoundary } from "@/app/components/admin/ui";

/* No page header: the inbox needs the height, and the top bar already names the section. */
export default function Page() {
  return (
    <RequireSection id="communications">
      <div data-section="communications">
        <ErrorBoundary label="Communications">
          <Suspense fallback={null}>
            <CommsModule />
          </Suspense>
        </ErrorBoundary>
      </div>
    </RequireSection>
  );
}
