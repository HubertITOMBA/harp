"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Search, Unlink } from "lucide-react";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  attachSubroleToRole,
  createSubroleAndAttach,
  detachSubroleFromRole,
  readRoleSubroles,
} from "@/actions/rbac-admin";
import { PORTAL_ADMIN_ROLE } from "@/lib/user-roles";
import { emptyRoleSubrolesMessage } from "@/lib/rbac-menu-coherence";

type FamilyLabel = {
  typenvid: number;
  typenv: string;
  descr: string | null;
};

type SubroleRow = {
  id: number;
  code: string;
  descr: string | null;
  active: boolean;
  families: FamilyLabel[];
  roles: Array<{ id: number; role: string }>;
};

type AvailableSubrole = {
  id: number;
  code: string;
  descr: string | null;
  active: boolean;
};

type RoleSubrolesPanelProps = {
  roleId: number;
  roleName: string;
  fill?: boolean;
  onCountChange?: (count: number) => void;
};

type FormMode = "associate" | "create" | null;

function matchesSubrole(subrole: SubroleRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  const families = subrole.families.map((family) => family.typenv).join(" ");
  const roles = subrole.roles.map((role) => role.role).join(" ");
  return [subrole.code, subrole.descr, families, roles].some((value) =>
    (value ?? "").toLowerCase().includes(needle)
  );
}

/**
 * Onglet des sous-rôles d'un rôle.
 * La liste associée est affichée par défaut. Les formulaires s'ouvrent à la demande.
 * Le retrait ne supprime que harprolesubrole.
 *
 * @param roleId - Identifiant du rôle ouvert
 * @param roleName - Libellé affiché
 * @param fill - Occupe la hauteur de la fenêtre et fait défiler le tableau
 * @param onCountChange - Signale le nombre réel de sous-rôles associés
 */
export function RoleSubrolesPanel({ roleId, roleName, fill = false, onCountChange }: RoleSubrolesPanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [loading, setLoading] = useState(true);
  const [subroles, setSubroles] = useState<SubroleRow[]>([]);
  const [available, setAvailable] = useState<AvailableSubrole[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<FormMode>(null);
  const [selectedId, setSelectedId] = useState("");
  const [code, setCode] = useState("");
  const [descr, setDescr] = useState("");
  const [detachId, setDetachId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const result = await readRoleSubroles(roleId);
    if (!result.success) {
      toast.error(result.error);
      setSubroles([]);
      setAvailable([]);
      return;
    }
    setSubroles(result.data.subroles);
    setAvailable(result.data.availableSubroles);
    onCountChange?.(result.data.subroles.length);
  }, [onCountChange, roleId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void load().finally(() => {
      if (!cancelled) {
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const filtered = useMemo(
    () => subroles.filter((subrole) => matchesSubrole(subrole, query)),
    [query, subroles]
  );

  function cancelForm(): void {
    setForm(null);
    setSelectedId("");
    setCode("");
    setDescr("");
  }

  function afterChange(message: string | undefined): void {
    if (message) {
      toast.success(message);
    }
    setDetachId(null);
    cancelForm();
    router.refresh();
    void load();
  }

  function associateExisting(): void {
    const subroleId = Number.parseInt(selectedId, 10);
    if (!Number.isInteger(subroleId) || subroleId <= 0) {
      toast.error("Choisissez un sous-rôle existant");
      return;
    }
    startTransition(async () => {
      const result = await attachSubroleToRole(roleId, subroleId);
      if (!result.success) {
        toast.error(result.error || "Association impossible");
        return;
      }
      afterChange(result.message);
    });
  }

  function createAndAssociate(): void {
    startTransition(async () => {
      const result = await createSubroleAndAttach(roleId, code, descr);
      if (!result.success) {
        toast.error(result.error || "Création impossible");
        return;
      }
      afterChange(result.message);
    });
  }

  function detach(subroleId: number): void {
    startTransition(async () => {
      const result = await detachSubroleFromRole(roleId, subroleId);
      if (!result.success) {
        toast.error(result.error || "Retrait impossible");
        return;
      }
      afterChange(result.message);
    });
  }

  const tableFrame = fill
    ? "min-h-0 flex-1 overflow-hidden [&>div]:h-full [&>div]:overflow-auto"
    : "overflow-x-auto";
  const headClass = "sticky top-0 z-10 h-8 bg-harpOrange py-0 text-left text-[13px] text-white";
  const cellClass = "h-8 py-1 text-left text-[13px] align-middle";

  if (loading) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
      </div>
    );
  }

  return (
    <div className={fill ? "flex h-full min-h-0 flex-col gap-2" : "flex flex-col gap-2"}>
      {roleName === PORTAL_ADMIN_ROLE && (
        <p className="shrink-0 rounded-md border border-slate-200 bg-slate-100 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
          PORTAL_ADMIN ouvre toutes les familles sans sous-rôle ni grant. Aucun sous-rôle n&apos;est créé pour représenter ce contournement.
        </p>
      )}

      {form === null ? (
        <>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filtrer les sous-rôles associés"
              aria-label="Filtrer les sous-rôles associés"
              disabled={subroles.length === 0}
              className="h-8 min-w-0 flex-1 border-slate-300 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" className="h-8 bg-orange-500 text-white hover:bg-orange-600" disabled={pending} onClick={() => setForm("associate")}>
                <Search className="h-3.5 w-3.5" />
                Rechercher et associer
              </Button>
              <Button type="button" size="sm" className="h-8 bg-orange-500 text-white hover:bg-orange-600" disabled={pending} onClick={() => setForm("create")}>
                <Plus className="h-3.5 w-3.5" />
                Créer et associer
              </Button>
            </div>
          </div>
          <p className="shrink-0 text-xs text-slate-700 dark:text-slate-300">
            {filtered.length} affiché(s) sur {subroles.length} associé(s).
          </p>
          {filtered.length === 0 ? (
            subroles.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <p className="text-[13px] text-slate-700 dark:text-slate-200">{emptyRoleSubrolesMessage(roleName)}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Recherchez un sous-rôle existant pour l&apos;associer à ce rôle.</p>
                <Button type="button" size="sm" className="h-8 bg-orange-500 text-white hover:bg-orange-600" disabled={pending} onClick={() => setForm("associate")}>
                  <Search className="h-3.5 w-3.5" />
                  Rechercher et associer
                </Button>
              </div>
            ) : (
              <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">
                Aucun sous-rôle associé ne correspond à cette recherche.
              </p>
            )
          ) : (
            <div className={tableFrame}>
              <Table className="table-fixed text-[13px]">
                <colgroup>
                  <col className="w-[16%]" />
                  <col className="w-[22%]" />
                  <col className="w-[18%]" />
                  <col />
                  <col className="w-[22%]" />
                </colgroup>
                <TableHeader>
                  <TableRow className="border-0 hover:bg-harpOrange">
                    <TableHead className={headClass}>Code</TableHead>
                    <TableHead className={headClass}>Description</TableHead>
                    <TableHead className={headClass}>État</TableHead>
                    <TableHead className={headClass}>Familles</TableHead>
                    <TableHead className={headClass}>Association</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((subrole) => {
                    const otherRoles = subrole.roles.filter((role) => role.role !== roleName);
                    return (
                      <TableRow key={subrole.id} className="hover:bg-harpSkyLight">
                        <TableCell className={`${cellClass} font-semibold break-words whitespace-normal`}>{subrole.code}</TableCell>
                        <TableCell className={`${cellClass} break-words whitespace-normal`}>{subrole.descr || "Sans description"}</TableCell>
                        <TableCell className={`${cellClass} whitespace-normal ${subrole.active ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`}>
                          {subrole.active ? "Actif" : "Inactif : ce sous-rôle n'accorde actuellement aucun accès"}
                        </TableCell>
                        <TableCell className={`${cellClass} break-words whitespace-normal`}>
                          {subrole.families.length === 0
                            ? "Aucune famille TypeEnv accordée."
                            : subrole.families.map((family) => family.typenv).join(", ")}
                          {otherRoles.length > 0 && (
                            <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">
                              Également porté par : {otherRoles.map((role) => role.role).join(", ")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className={`${cellClass} whitespace-normal`}>
                          {detachId === subrole.id ? (
                            <div className="space-y-1">
                              <p className="text-xs text-slate-700 dark:text-slate-200">
                                Retirer seulement l&apos;association avec {roleName}. Le sous-rôle et ses familles restent.
                              </p>
                              <div className="flex gap-2">
                                <Button type="button" size="sm" variant="destructive" className="h-8" disabled={pending} onClick={() => detach(subrole.id)}>
                                  {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlink className="h-3.5 w-3.5" />}
                                  Confirmer le retrait
                                </Button>
                                <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => setDetachId(null)}>
                                  Annuler
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button type="button" size="sm" variant="outline" className="h-8" disabled={pending} onClick={() => setDetachId(subrole.id)}>
                              Retirer l&apos;association
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      ) : form === "associate" ? (
        <form
          className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            associateExisting();
          }}
        >
          <select
            className="h-8 w-full rounded-md border border-slate-300 bg-background px-2 text-[13px] text-slate-900 dark:text-slate-100"
            value={selectedId}
            aria-label="Choisir un sous-rôle existant"
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Choisir un sous-rôle</option>
            {available.map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.code}{item.active ? "" : " (inactif)"}
              </option>
            ))}
          </select>
          <div className="flex shrink-0 gap-2">
            <Button type="submit" size="sm" className="h-8 bg-orange-600 text-white hover:bg-orange-700" disabled={pending}>
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Associer
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" disabled={pending} onClick={cancelForm}>
              Annuler
            </Button>
          </div>
        </form>
      ) : (
        <form
          className="flex shrink-0 flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            createAndAssociate();
          }}
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={code}
              maxLength={32}
              placeholder="Code"
              aria-label="Code du sous-rôle"
              onChange={(event) => setCode(event.target.value)}
              className="h-8 border-slate-300 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500"
            />
            <Input
              value={descr}
              maxLength={100}
              placeholder="Description"
              aria-label="Description du sous-rôle"
              onChange={(event) => setDescr(event.target.value)}
              className="h-8 border-slate-300 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500"
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="h-8 bg-orange-600 text-white hover:bg-orange-700" disabled={pending}>
              {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Créer et associer
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" disabled={pending} onClick={cancelForm}>
              Annuler
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
