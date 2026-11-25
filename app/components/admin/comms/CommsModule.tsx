"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ErrorState, PermissionState, Tabs } from "@/app/components/admin/ui";
import { useAdmin } from "@/app/components/admin/shell/AdminContext";
import { can, PERM } from "@/lib/admin-access";
import { fetchBootstrap, type Bootstrap } from "@/lib/admin/comms";
import CommunicationsModule from "@/app/components/admin/CommunicationsModule";
import Inbox from "./Inbox";
import BulkTab from "./BulkTab";
import SettingsTab from "./SettingsTab";

/**
 * /admin/communications: the shared inbox first, then bulk texts, the
 * existing templates and history, and (owner) settings. Each tab appears only
 * for people who may use it; the server enforces the same rules.
 */
type Tab = "inbox" | "bulk" | "templates" | "settings";

export default function CommsModule() {
  const { user } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const canRead = can(user, PERM.COMMS_READ);
  const canTemplates = can(user, PERM.COMMUNICATIONS_MANAGE);
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [error, setError] = useState("");
  const [bulkPreselect, setBulkPreselect] = useState<string[] | null>(null);
  const requested = (params.get("tab") as Tab) || (canRead ? "inbox" : "templates");

  const load = useCallback(async () => {
    if (!canRead) return;
    try {
      const b = await fetchBootstrap();
      // A malformed answer is a load error, never a crash (the Templates tab keeps working either way).
      if (!b?.can || !b?.counts || !Array.isArray(b?.lines) || !b?.sending?.manual) throw new Error("Unexpected answer");
      setBoot(b);
      setError("");
    } catch {
      setError("Couldn't load Communications.");
    }
  }, [canRead]);
  useEffect(() => {
    // Started from a callback: the loader sets state when its request returns.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // The tabs that need inbox data appear once it loads; Templates & history never depends on it.
  const tabs = [
    ...(canRead ? [{ id: "inbox", label: "Inbox", count: boot?.counts?.unread || undefined }] : []),
    ...(boot?.can?.bulk ? [{ id: "bulk", label: "Bulk texts" }] : []),
    ...(canTemplates ? [{ id: "templates", label: "Templates & history" }] : []),
    ...(boot?.can?.settings ? [{ id: "settings", label: "Settings" }] : []),
  ];
  const tab: Tab = tabs.some((t) => t.id === requested) ? requested : ((tabs[0]?.id as Tab) || "inbox");
  const setTab = (id: string) => {
    const sp = new URLSearchParams();
    sp.set("tab", id);
    router.replace(`${pathname}?${sp.toString()}`, { scroll: false });
  };

  // The inbox fills the screen (no page scroll, composer above the keyboard).
  useEffect(() => {
    const root = document.documentElement;
    if (tab === "inbox") root.dataset.cxFull = "1";
    else delete root.dataset.cxFull;
    return () => {
      delete root.dataset.cxFull;
    };
  }, [tab]);

  if (!canRead && !canTemplates) return <PermissionState section="Communications" />;
  if (canRead && error && tab !== "templates") return <ErrorState message={error} onRetry={load} />;
  if (canRead && !boot && tab !== "templates") return <p className="p-4 text-[14px] text-adm-text-2">Loading Communications…</p>;

  return (
    <div className={tab === "inbox" ? `cx-root cx-root--inbox${params.get("c") || params.get("new") ? " cx-root--thread" : ""}` : "cx-root"} data-comms>
      {tabs.length > 1 ? <Tabs items={tabs} value={tab} onChange={setTab} label="Communications" className="cx-tabs" /> : null}
      {tab === "inbox" && boot ? (
        <Inbox
          boot={boot}
          onBulkFromSelection={(ids) => {
            setBulkPreselect(ids);
            setTab("bulk");
          }}
        />
      ) : tab === "bulk" && boot ? (
        <BulkTab boot={boot} preselected={bulkPreselect} onConsumePreselected={() => setBulkPreselect(null)} />
      ) : tab === "settings" && boot ? (
        <SettingsTab boot={boot} onChanged={load} />
      ) : tab === "templates" ? (
        <CommunicationsModule />
      ) : null}
    </div>
  );
}
