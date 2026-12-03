"use client";

import GrowthModule from "@/app/components/admin/growth/GrowthModule";
import { MountedSection } from "@/app/components/admin/shell/MountedSection";

/*
 * The Assistant (formerly Growth): approvals, policies, email playbooks,
 * conversation history and calendar capacity. The Kingdom agents (King
 * Arthur, Odysseus, Leonidas, Marcus), their 3D office, run and chat
 * controls were permanently removed on 2026-12-03.
 */
export default function Page() {
  return (
    <MountedSection id="assistant">
      <GrowthModule />
    </MountedSection>
  );
}
