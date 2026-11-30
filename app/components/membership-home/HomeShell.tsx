"use client";

import { useEffect, type ReactNode } from "react";
import HomeMarketing from "@/app/components/sections/HomeMarketing";
import RoleEntryGate from "@/app/components/auth/RoleEntryGate";
import { useAuth } from "@/lib/useAuth";
import { hasActiveMembership } from "@/lib/auth-routing";
import { funnel, setFunnelSignedIn } from "@/lib/funnel";

/**
 * The homepage's client shell. The public page itself (children) is rendered
 * on the server, so it is in the HTML for every visitor and crawler. A
 * signed-in member gets their own short home instead (HomeMarketing, as
 * before), and staff go to their workspace (RoleEntryGate, as before).
 *
 * home_view is recorded once the account is known and the visitor is not a
 * member, so the funnel's homepage sessions are people the page is for.
 */
export default function HomeShell({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const isMember = isAuthenticated && hasActiveMembership(user);

  useEffect(() => {
    if (isLoading) return;
    delete document.documentElement.dataset.authPending;
    setFunnelSignedIn(Boolean(isAuthenticated));
    if (!isMember) funnel("home_view");
  }, [isLoading, isAuthenticated, isMember]);

  return (
    <RoleEntryGate>
      {isMember ? (
        <HomeMarketing />
      ) : (
        <div className="mh-gate">{children}</div>
      )}
    </RoleEntryGate>
  );
}
