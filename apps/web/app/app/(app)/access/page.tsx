"use client";
import { useState } from "react";
import { RoleDefaults } from "@/components/access/Defaults";
import { TemplateGallery } from "@/components/access/Templates";
import { PageHeader, Tabs } from "@/components/ui";
import { useMe } from "@/lib/hooks";

/** What a role starts with, and the templates for everything in between. */
export default function RolesPage() {
  const { data: me } = useMe(); const [tab, setTab] = useState<"templates" | "roles">("templates");
  return (
    <div>
      <PageHeader title="Roles & templates" subtitle="Templates and custom roles for quick assignment, and what every Admin and Member starts with." />
      {me?.level === "super" && <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[{ key: "templates", label: "Templates & custom roles" }, { key: "roles", label: "Access of each role" }]} /></div>}
      {tab === "roles" && me?.level === "super" ? <RoleDefaults /> : <TemplateGallery />}
    </div>
  );
}
