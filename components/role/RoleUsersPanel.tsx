"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowLeft, ArrowUpDown, Loader2, Search, UserMinus, UserPlus, X } from "lucide-react";
import { toast } from "react-toastify";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  addUsersToRole,
  removeUsersFromRole,
  searchUsersAvailableForRole,
} from "@/actions/user-roles";
import { PORTAL_ADMIN_ROLE } from "@/lib/user-roles";

function columnClass(columnId: string): string {
  if (columnId === "select") {
    return "w-10 min-w-10 max-w-10 px-2 text-center";
  }
  if (columnId === "email") {
    return "min-w-0 px-2 text-left";
  }
  return "px-2 text-left whitespace-nowrap";
}

export type RoleUserRow = {
  id: number;
  netid: string | null;
  nom: string | null;
  prenom: string | null;
  email: string | null;
};

type RoleUsersPanelProps = {
  roleId: number;
  roleName: string;
  users: RoleUserRow[];
  onUsersChanged?: () => void | Promise<void>;
  fill?: boolean;
};

type UserSortKey = "netid" | "nom" | "prenom" | "email";

function matchesUser(user: RoleUserRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [user.netid, user.nom, user.prenom, user.email].some((value) =>
    (value ?? "").toLowerCase().includes(needle)
  );
}

function toggleId(selected: number[], id: number): number[] {
  return selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
}

function toggleDisplayed(selected: number[], displayedIds: number[]): number[] {
  const allDisplayed = displayedIds.length > 0 && displayedIds.every((id) => selected.includes(id));
  if (allDisplayed) {
    return selected.filter((id) => !displayedIds.includes(id));
  }
  return [...new Set([...selected, ...displayedIds])];
}

const AVAILABLE_SEARCH_DELAY_MS = 300;

function sortHeader(label: string, onClick: () => void) {
  return (
    <Button variant="ghost" type="button" onClick={onClick} className="h-8 justify-start gap-1 px-0 text-[13px] text-white hover:bg-white/15 hover:text-white">
      {label}
      <ArrowUpDown className="h-3 w-3" />
    </Button>
  );
}

/**
 * Onglet des utilisateurs d'un rôle.
 * La vue associée et la vue disponible sont exclusives.
 * La recherche des disponibles interroge l'action serveur existante, 300 ms après la dernière frappe.
 * La dissociation de PORTAL_ADMIN reste désactivée côté serveur.
 *
 * @param roleId - Identifiant du rôle ouvert
 * @param roleName - Libellé harproles.role
 * @param users - Utilisateurs déjà associés
 * @param onUsersChanged - Recharge la fiche sans changer d'onglet
 * @param fill - Occupe la hauteur de la fenêtre et fait défiler le tableau
 */
export function RoleUsersPanel({ roleId, roleName, users, onUsersChanged, fill = false }: RoleUsersPanelProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"assigned" | "available">("assigned");
  const [assigned, setAssigned] = useState(users);
  const [assignedQuery, setAssignedQuery] = useState("");
  const [selectedAssigned, setSelectedAssigned] = useState<number[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [availableQuery, setAvailableQuery] = useState("");
  const [available, setAvailable] = useState<RoleUserRow[]>([]);
  const [availableCapped, setAvailableCapped] = useState(false);
  const [availableSearched, setAvailableSearched] = useState(false);
  const [availableSort, setAvailableSort] = useState<{ key: UserSortKey; desc: boolean }>({ key: "netid", desc: false });
  const [selectedAvailable, setSelectedAvailable] = useState<number[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [grantConfirmOpen, setGrantConfirmOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [settledQuery, setSettledQuery] = useState<string | null>(null);
  const searchGeneration = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedQuery = useRef<string | null>(null);
  const availableFrameRef = useRef<HTMLDivElement>(null);
  const portalAdminRole = roleName === PORTAL_ADMIN_ROLE;
  const assignedSignature = users
    .map((user) => [user.id, user.netid, user.nom, user.prenom, user.email].join(":"))
    .join("|");

  useEffect(() => {
    setAssigned(users);
    setSelectedAssigned([]);
  }, [assignedSignature, users]);

  const filteredAssigned = useMemo(
    () => assigned.filter((user) => matchesUser(user, assignedQuery)),
    [assigned, assignedQuery]
  );
  const sortedAvailable = useMemo(() => {
    const copy = [...available];
    copy.sort((left, right) => {
      const result = (left[availableSort.key] ?? "").localeCompare(right[availableSort.key] ?? "", "fr");
      return availableSort.desc ? -result : result;
    });
    return copy;
  }, [available, availableSort]);

  const columns = useMemo<ColumnDef<RoleUserRow>[]>(() => {
    const dataColumns: ColumnDef<RoleUserRow>[] = [
      {
        accessorKey: "netid",
        header: ({ column }) => sortHeader("Net ID", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => <div className="text-left text-[13px] font-semibold">{row.getValue("netid") || "-"}</div>,
      },
      {
        accessorKey: "nom",
        header: ({ column }) => sortHeader("Nom", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => <div className="text-left text-[13px]">{row.getValue("nom") || "-"}</div>,
      },
      {
        accessorKey: "prenom",
        header: ({ column }) => sortHeader("Prénom", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => <div className="text-left text-[13px]">{row.getValue("prenom") || "-"}</div>,
      },
      {
        accessorKey: "email",
        header: ({ column }) => sortHeader("Email", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => (
          <div className="break-all text-left text-[13px] whitespace-normal">{row.getValue("email") || "-"}</div>
        ),
      },
    ];

    return [
      {
        id: "select",
        header: () => {
          const displayedIds = filteredAssigned.map((user) => user.id);
          const allDisplayed = displayedIds.length > 0 && displayedIds.every((id) => selectedAssigned.includes(id));
          return (
            <Checkbox
              checked={allDisplayed}
              disabled={isPending || displayedIds.length === 0}
              onCheckedChange={() => setSelectedAssigned((current) => toggleDisplayed(current, displayedIds))}
              aria-label={`Sélectionner les ${displayedIds.length} résultats affichés`}
            />
          );
        },
        cell: ({ row }) => (
          <Checkbox
            checked={selectedAssigned.includes(row.original.id)}
            disabled={isPending}
            onCheckedChange={() => setSelectedAssigned((current) => toggleId(current, row.original.id))}
            aria-label={`Sélectionner ${row.original.netid ?? row.original.id}`}
          />
        ),
      },
      ...dataColumns,
    ];
  }, [filteredAssigned, isPending, selectedAssigned]);

  const table = useReactTable({
    data: filteredAssigned,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    onSortingChange: setSorting,
    state: { sorting },
  });

  const refreshAfterChange = async () => {
    await onUsersChanged?.();
    router.refresh();
  };

  const cancelSearchTimer = () => {
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
      searchTimer.current = null;
    }
  };

  const executeSearchRef = useRef<(query: string, force?: boolean) => Promise<void>>(async () => {});

  executeSearchRef.current = async (query: string, force = false) => {
    const trimmed = query.trim();
    if (!force && appliedQuery.current === trimmed) {
      setIsSearching(false);
      return;
    }
    const generation = ++searchGeneration.current;
    setIsSearching(true);
    setSelectedAvailable([]);
    setGrantConfirmOpen(false);
    try {
      const result = await searchUsersAvailableForRole(roleId, trimmed);
      if (generation !== searchGeneration.current) {
        return;
      }
      if (!result.success) {
        toast.error(result.error || "Recherche impossible");
        setAvailable([]);
        setAvailableCapped(false);
        setAvailableSearched(true);
        setSettledQuery(null);
        appliedQuery.current = null;
        return;
      }
      setAvailable(result.data);
      setAvailableCapped(Boolean(result.capped));
      setAvailableSearched(true);
      setSelectedAvailable([]);
      setSettledQuery(trimmed);
      appliedQuery.current = trimmed;
    } finally {
      if (generation === searchGeneration.current) {
        setIsSearching(false);
      }
    }
  };

  useEffect(() => {
    if (mode !== "available") {
      return;
    }
    const scroller = availableFrameRef.current?.firstElementChild;
    if (scroller instanceof HTMLElement) {
      scroller.scrollTop = 0;
    }
  }, [available, mode]);

  useEffect(() => () => {
    if (searchTimer.current !== null) {
      clearTimeout(searchTimer.current);
    }
    searchGeneration.current += 1;
  }, []);

  const scheduleSearch = (value: string) => {
    setAvailableQuery(value);
    setSelectedAvailable([]);
    setGrantConfirmOpen(false);
    cancelSearchTimer();
    const trimmed = value.trim();
    if (appliedQuery.current === trimmed) {
      setIsSearching(false);
      setSettledQuery(trimmed);
      return;
    }
    setIsSearching(true);
    searchTimer.current = setTimeout(() => {
      searchTimer.current = null;
      void executeSearchRef.current(trimmed);
    }, AVAILABLE_SEARCH_DELAY_MS);
  };

  const clearAvailableQuery = () => {
    cancelSearchTimer();
    setAvailableQuery("");
    setSelectedAvailable([]);
    setGrantConfirmOpen(false);
    void executeSearchRef.current("", true);
  };

  const openAvailable = () => {
    cancelSearchTimer();
    setMode("available");
    setAvailableQuery("");
    setSelectedAvailable([]);
    setGrantConfirmOpen(false);
    void executeSearchRef.current("", true);
  };

  const returnToAssigned = () => {
    cancelSearchTimer();
    searchGeneration.current += 1;
    setIsSearching(false);
    setMode("assigned");
  };

  const reloadAvailable = async () => {
    if (appliedQuery.current === null && !availableSearched) {
      return;
    }
    await executeSearchRef.current(appliedQuery.current ?? "", true);
  };

  const availableQueryTrimmed = availableQuery.trim();
  const availableResultsCurrent = !isSearching && settledQuery === availableQueryTrimmed;

  const associateSelection = async () => {
    if (isSearching || appliedQuery.current !== availableQuery.trim()) {
      return;
    }
    const chosen = available.filter((user) => selectedAvailable.includes(user.id));
    if (chosen.length === 0 || chosen.length !== selectedAvailable.length) {
      return;
    }
    setIsPending(true);
    setGrantConfirmOpen(false);
    try {
      const result = await addUsersToRole(roleId, chosen.map((user) => user.id), portalAdminRole);
      if (!result.success) {
        toast.error(result.error || "Association impossible");
        return;
      }
      toast.success(result.message || "Utilisateurs associés");
      setAssigned((current) => [...current, ...chosen].sort((a, b) => (a.netid ?? "").localeCompare(b.netid ?? "", "fr")));
      setAvailable((current) => current.filter((user) => !selectedAvailable.includes(user.id)));
      setSelectedAvailable([]);
      setMode("assigned");
      await reloadAvailable();
      await refreshAfterChange();
    } finally {
      setIsPending(false);
    }
  };

  const confirmDissociation = async () => {
    setIsPending(true);
    try {
      const result = await removeUsersFromRole(roleId, selectedAssigned);
      if (!result.success) {
        toast.error(result.error || "Dissociation impossible");
        return;
      }
      toast.success(result.message || "Associations retirées");
      setAssigned((current) => current.filter((user) => !selectedAssigned.includes(user.id)));
      setSelectedAssigned([]);
      setConfirmOpen(false);
      await reloadAvailable();
      await refreshAfterChange();
    } finally {
      setIsPending(false);
    }
  };

  const displayedAvailableIds = sortedAvailable.map((user) => user.id);
  const allAvailableSelected = displayedAvailableIds.length > 0
    && displayedAvailableIds.every((id) => selectedAvailable.includes(id));
  const tableFrame = fill
    ? "min-h-0 flex-1 overflow-hidden [&>div]:h-full [&>div]:overflow-auto"
    : "overflow-x-auto";
  const headClass = "sticky top-0 z-10 h-8 bg-harpOrange py-0 text-[13px] text-white";
  const cellClass = "h-8 py-0 text-[13px]";

  const toggleAvailableSort = (key: UserSortKey) => {
    setAvailableSort((current) => (
      current.key === key ? { key, desc: !current.desc } : { key, desc: false }
    ));
  };

  return (
    <div className={fill ? "flex h-full min-h-0 flex-col gap-2" : "flex flex-col gap-2"}>
      {portalAdminRole && (
        <p className="shrink-0 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-slate-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50">
          Le retrait de votre propre rôle PORTAL_ADMIN est refusé. Une sélection qui laisserait le portail sans administrateur est refusée en entier.
        </p>
      )}

      {mode === "assigned" ? (
        <>
          <p className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Associés
          </p>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={assignedQuery}
              onChange={(event) => setAssignedQuery(event.target.value)}
              placeholder="Filtrer les associés : Net ID, nom, prénom ou email"
              aria-label="Filtrer les utilisateurs associés"
              disabled={assigned.length === 0}
              className="h-8 min-w-0 flex-1 border-slate-300 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" disabled={isPending} onClick={openAvailable} className="h-8 bg-orange-500 text-white hover:bg-orange-600">
                <Search className="h-3.5 w-3.5" />
                Rechercher et associer
              </Button>
              <Button type="button" variant="destructive" size="sm" className="h-8" disabled={isPending || assigned.length === 0 || selectedAssigned.length === 0} onClick={() => setConfirmOpen(true)}>
                <UserMinus className="h-3.5 w-3.5" />
                Dissocier
              </Button>
            </div>
          </div>
          <p className="shrink-0 text-xs text-slate-700 dark:text-slate-300">
            {selectedAssigned.length} sélectionné(s) sur {filteredAssigned.length} affiché(s). La sélection globale ne porte que sur ces résultats.
          </p>
          {confirmOpen && (
            <div className="shrink-0 space-y-2 rounded-md border border-red-300 bg-red-50 p-2 dark:border-red-800 dark:bg-red-950/40">
              <p className="text-[13px] font-semibold text-slate-900 dark:text-red-50">
                Dissocier {selectedAssigned.length} utilisateur(s) du rôle {roleName} ?
              </p>
              <p className="text-xs text-slate-800 dark:text-red-100">
                Seule l&apos;association à ce rôle sera retirée. Les comptes, le rôle et les autres associations de ces utilisateurs sont conservés.
              </p>
              <p className="text-xs text-slate-800 dark:text-red-100">
                Ces utilisateurs peuvent perdre les familles, les menus et les lancements qui dépendent uniquement de ce rôle. Les habilitations accordées par leurs autres rôles restent en place.
              </p>
              {portalAdminRole && (
                <p className="text-xs text-slate-800 dark:text-red-100">
                  Si la sélection vous contient, ou si elle retire le dernier administrateur effectif, le serveur refuse toute la sélection. User.role et harpuseroles sont tous les deux pris en compte.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8" disabled={isPending} onClick={() => setConfirmOpen(false)}>
                  Annuler
                </Button>
                <Button type="button" variant="destructive" size="sm" className="h-8" disabled={isPending} onClick={confirmDissociation}>
                  {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Confirmer la dissociation
                </Button>
              </div>
            </div>
          )}
          {filteredAssigned.length === 0 ? (
            assigned.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <p className="text-[13px] text-slate-700 dark:text-slate-200">Aucun utilisateur n&apos;est associé à ce rôle.</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Recherchez des utilisateurs à associer.</p>
                <Button type="button" size="sm" disabled={isPending} onClick={openAvailable} className="h-8 bg-orange-500 text-white hover:bg-orange-600">
                  <Search className="h-3.5 w-3.5" />
                  Rechercher et associer
                </Button>
              </div>
            ) : (
              <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">
                Aucun utilisateur associé ne correspond à cette recherche.
              </p>
            )
          ) : (
            <div className={tableFrame}>
              <Table className="table-fixed text-[13px]">
                <colgroup>
                  <col className="w-10" />
                  <col className="w-[18%]" />
                  <col className="w-[16%]" />
                  <col className="w-[16%]" />
                  <col />
                </colgroup>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id} className="border-0 hover:bg-harpOrange">
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id} className={`${headClass} ${columnClass(header.column.id)}`}>
                          {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.original.id} className="hover:bg-harpSkyLight">
                      {row.getVisibleCells().map((cell) => (
                        <TableCell key={cell.id} className={`${cellClass} ${columnClass(cell.column.id)}`}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-200">
            Disponibles
          </p>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Button type="button" size="sm" className="h-8 shrink-0 bg-orange-500 text-white hover:bg-orange-600 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-700" disabled={isPending} onClick={returnToAssigned}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour aux associés
            </Button>
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={availableQuery}
                onChange={(event) => scheduleSearch(event.target.value)}
                placeholder="Rechercher un Net ID, un nom, un prénom ou un email"
                aria-label="Rechercher les utilisateurs non associés"
                maxLength={64}
                className="h-8 border-slate-300 pl-8 pr-14 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500"
              />
              <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center">
                {isSearching && <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600" aria-label="Recherche en cours" />}
                {availableQuery && (
                  <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={clearAvailableQuery} aria-label="Effacer la recherche" title="Effacer la recherche">
                    <X className="h-3.5 w-3.5 text-slate-500" />
                  </Button>
                )}
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="h-8 bg-orange-500 text-white hover:bg-orange-600"
              disabled={isPending || !availableResultsCurrent || selectedAvailable.length === 0}
              onClick={() => {
                if (portalAdminRole) {
                  setGrantConfirmOpen(true);
                  return;
                }
                void associateSelection();
              }}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Associer ({selectedAvailable.length})
            </Button>
          </div>
          <p className="shrink-0 text-xs text-slate-700 dark:text-slate-300">
            {selectedAvailable.length} sélectionné(s) sur {sortedAvailable.length} affiché(s). La sélection ne porte pas sur l&apos;ensemble des utilisateurs du portail.
          </p>
          {availableCapped && (
            <p className="shrink-0 text-xs text-amber-800 dark:text-amber-200">
              Affichage limité aux 50 premiers résultats. Affinez la recherche pour atteindre les autres utilisateurs.
            </p>
          )}
          {grantConfirmOpen && (
            <div className="shrink-0 space-y-2 rounded-md border border-orange-400 bg-orange-50 p-2 dark:border-orange-700 dark:bg-orange-950/40">
              <p className="text-[13px] font-semibold text-slate-900 dark:text-orange-50">
                Attribuer PORTAL_ADMIN à {selectedAvailable.length} utilisateur(s) ?
              </p>
              <p className="text-xs text-slate-800 dark:text-orange-100">
                Ce rôle accorde l&apos;administration du portail, toutes les familles d&apos;environnements et tous les périmètres. Les personnes concernées pourront modifier les utilisateurs, les rôles et les habilitations.
              </p>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" className="h-8" disabled={isPending} onClick={() => setGrantConfirmOpen(false)}>
                  Annuler
                </Button>
                <Button type="button" size="sm" className="h-8 bg-orange-500 text-white hover:bg-orange-600" disabled={isPending || !availableResultsCurrent} onClick={associateSelection}>
                  Confirmer l&apos;attribution de PORTAL_ADMIN
                </Button>
              </div>
            </div>
          )}
          {availableSearched && available.length === 0 && availableResultsCurrent ? (
            <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">
              {availableQueryTrimmed
                ? "Aucun utilisateur disponible ne correspond à cette recherche."
                : "Aucun utilisateur n'est disponible pour ce rôle."}
            </p>
          ) : available.length > 0 ? (
            <div ref={availableFrameRef} className={tableFrame}>
              <Table className="table-fixed text-[13px]">
                <colgroup>
                  <col className="w-10" />
                  <col className="w-[18%]" />
                  <col className="w-[16%]" />
                  <col className="w-[16%]" />
                  <col />
                </colgroup>
                <TableHeader>
                  <TableRow className="border-0 hover:bg-harpOrange">
                    <TableHead className={`${headClass} ${columnClass("select")}`}>
                      <Checkbox
                        checked={allAvailableSelected}
                        disabled={isPending || !availableResultsCurrent || displayedAvailableIds.length === 0}
                        onCheckedChange={() => setSelectedAvailable((current) => toggleDisplayed(current, displayedAvailableIds))}
                        aria-label={`Sélectionner les ${displayedAvailableIds.length} résultats affichés`}
                      />
                    </TableHead>
                    <TableHead className={`${headClass} ${columnClass("netid")}`}>{sortHeader("Net ID", () => toggleAvailableSort("netid"))}</TableHead>
                    <TableHead className={`${headClass} ${columnClass("nom")}`}>{sortHeader("Nom", () => toggleAvailableSort("nom"))}</TableHead>
                    <TableHead className={`${headClass} ${columnClass("prenom")}`}>{sortHeader("Prénom", () => toggleAvailableSort("prenom"))}</TableHead>
                    <TableHead className={`${headClass} ${columnClass("email")}`}>{sortHeader("Email", () => toggleAvailableSort("email"))}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedAvailable.map((user) => (
                    <TableRow key={user.id} className="hover:bg-harpSkyLight">
                      <TableCell className={`${cellClass} ${columnClass("select")}`}>
                        <Checkbox
                          checked={selectedAvailable.includes(user.id)}
                          disabled={isPending || !availableResultsCurrent}
                          onCheckedChange={() => setSelectedAvailable((current) => toggleId(current, user.id))}
                          aria-label={`Sélectionner ${user.netid ?? user.id}`}
                        />
                      </TableCell>
                      <TableCell className={`${cellClass} ${columnClass("netid")} font-semibold`}>{user.netid || "-"}</TableCell>
                      <TableCell className={`${cellClass} ${columnClass("nom")}`}>{user.nom || "-"}</TableCell>
                      <TableCell className={`${cellClass} ${columnClass("prenom")}`}>{user.prenom || "-"}</TableCell>
                      <TableCell className={`${cellClass} ${columnClass("email")} whitespace-normal break-all`}>{user.email || "-"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : isSearching ? (
            <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">Recherche en cours.</p>
          ) : null}
        </>
      )}
    </div>
  );
}
