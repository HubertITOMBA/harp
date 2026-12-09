"use client"

import { useCallback, useEffect, useMemo, useState } from "react";
import { Shield } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RoleSubrolesPanel } from "@/components/role/RoleSubrolesPanel";
import { RoleUsersPanel, type RoleUserRow } from "@/components/role/RoleUsersPanel";
import { RoleEnvironmentsPanel, type RoleEnvironmentRow } from "@/components/role/RoleEnvironmentsPanel";
import { readRoleSubroles } from "@/actions/rbac-admin";

interface ViewRoleContentProps {
  role: {
    id: number;
    role: string;
    descr: string;
    slug: string | null;
    harpuseroles: Array<{
      user: RoleUserRow;
    }>;
    harproleenv?: Array<{
      envsharp: {
        id: number;
        env: string;
        harptypenv: { typenv: string } | null;
        harpscope: { code: string } | null;
      };
    }>;
  };
  onUsersChanged?: () => void | Promise<void>;
  layout?: "dialog" | "page";
}

/**
 * Fiche de consultation d'un rôle.
 * Le bandeau d'informations et les onglets restent hors de la zone défilante en fenêtre.
 *
 * @param role - Rôle, utilisateurs et environnements déjà chargés
 * @param onUsersChanged - Recharge optionnelle demandée par le dialogue
 * @param layout - `dialog` borne la hauteur ; `page` laisse le document défiler
 */
export function ViewRoleContent({ role, onUsersChanged, layout = "page" }: ViewRoleContentProps) {
  const [activeTab, setActiveTab] = useState("users");
  const [subroleCount, setSubroleCount] = useState<number | null>(null);
  const constrained = layout === "dialog";
  const users = useMemo(
    () => role.harpuseroles.map((link) => link.user),
    [role.harpuseroles]
  );
  const environments = useMemo<RoleEnvironmentRow[]>(
    () => (role.harproleenv ?? [])
      .map((link) => ({
        id: link.envsharp.id,
        name: link.envsharp.env,
        family: link.envsharp.harptypenv?.typenv ?? null,
        scope: link.envsharp.harpscope?.code ?? null,
      }))
      .sort((left, right) => left.name.localeCompare(right.name, "fr")),
    [role.harproleenv]
  );

  const loadSubroleCount = useCallback(async () => {
    const result = await readRoleSubroles(role.id);
    if (result.success) {
      setSubroleCount(result.data.subroles.length);
    }
  }, [role.id]);

  useEffect(() => {
    void loadSubroleCount();
  }, [loadSubroleCount]);

  const tabContentClass = constrained
    ? "mt-2 min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
    : "mt-2 data-[state=inactive]:hidden";
  const tabListClass = "!grid h-8 w-full shrink-0 grid-cols-3 gap-1 !rounded-md !bg-transparent !p-0";
  const tabTriggerClass = "!h-8 w-full rounded-md border border-slate-300 !bg-slate-100 px-1 text-[12px] font-medium !text-slate-900 !shadow-none focus-visible:!ring-orange-500 data-[state=active]:!border-orange-700 data-[state=active]:!bg-orange-600 data-[state=active]:!font-bold data-[state=active]:!text-white data-[state=active]:!shadow-none dark:!border-slate-500 dark:!bg-slate-800 dark:!text-slate-100 dark:data-[state=active]:!border-orange-400 dark:data-[state=active]:!bg-orange-600 dark:data-[state=active]:!text-white sm:text-[13px]";

  return (
    <div className={constrained ? "flex h-full min-h-0 flex-col gap-2" : "space-y-2"}>
      <section className="shrink-0 rounded-md border border-orange-200 bg-orange-50 px-3 py-1.5 dark:border-orange-800 dark:bg-orange-950/40">
        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-orange-100">
          <Shield className="h-3 w-3 text-orange-600 dark:text-orange-300" />
          Informations générales
        </p>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px]">
          <span className="font-mono font-semibold text-slate-900 dark:text-orange-50">{role.role}</span>
          <span className="text-slate-800 dark:text-orange-100">{role.descr}</span>
          {role.slug && (
            <span className="font-mono text-xs text-slate-600 dark:text-orange-200">{role.slug}</span>
          )}
        </div>
      </section>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setActiveTab(value);
          void loadSubroleCount();
        }}
        className={constrained ? "flex min-h-0 flex-1 flex-col" : "space-y-2"}
      >
        <TabsList className={tabListClass}>
          <TabsTrigger value="subroles" className={tabTriggerClass}>
            Sous-rôles ({subroleCount ?? "…"})
          </TabsTrigger>
          <TabsTrigger value="users" className={tabTriggerClass}>
            Utilisateurs ({users.length})
          </TabsTrigger>
          <TabsTrigger value="environments" className={tabTriggerClass}>
            Environnements ({environments.length})
          </TabsTrigger>
        </TabsList>
        <TabsContent value="subroles" className={tabContentClass}>
          <RoleSubrolesPanel
            roleId={role.id}
            roleName={role.role}
            fill={constrained}
            onCountChange={setSubroleCount}
          />
        </TabsContent>
        <TabsContent value="users" className={tabContentClass}>
          <RoleUsersPanel
            roleId={role.id}
            roleName={role.role}
            users={users}
            onUsersChanged={onUsersChanged}
            fill={constrained}
          />
        </TabsContent>
        <TabsContent value="environments" className={tabContentClass}>
          <RoleEnvironmentsPanel
            roleId={role.id}
            roleName={role.role}
            environments={environments}
            onEnvironmentsChanged={onUsersChanged}
            fill={constrained}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
