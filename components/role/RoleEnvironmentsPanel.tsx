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
import { ArrowLeft, ArrowUpDown, Link2, Loader2, Search, Unlink, X } from "lucide-react";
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
  addEnvironmentsToRole,
  removeEnvironmentsFromRole,
  searchEnvironmentsAvailableForRole,
} from "@/actions/role-environments";

function columnClass(columnId: string): string {
  if (columnId === "select") {
    return "w-10 min-w-10 max-w-10 px-2 text-center";
  }
  if (columnId === "name") {
    return "min-w-0 px-2 text-left";
  }
  return "px-2 text-left whitespace-nowrap";
}

export type RoleEnvironmentRow = {
  id: number;
  name: string;
  family: string | null;
  scope: string | null;
};

type RoleEnvironmentsPanelProps = {
  roleId: number;
  roleName: string;
  environments: RoleEnvironmentRow[];
  onEnvironmentsChanged?: () => void | Promise<void>;
  fill?: boolean;
};

type EnvironmentSortKey = "name" | "family" | "scope";

function matchesEnvironment(environment: RoleEnvironmentRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return true;
  }
  return [environment.name, environment.family, environment.scope].some((value) =>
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

function sortByName(left: RoleEnvironmentRow, right: RoleEnvironmentRow): number {
  return left.name.localeCompare(right.name, "fr");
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
 * Onglet des environnements d'un rôle.
 * La vue associée et la vue disponible sont exclusives.
 * La recherche des disponibles interroge l'action serveur existante, 300 ms après la dernière frappe.
 * Les associations préparées ne modifient pas les habilitations historiques.
 *
 * @param roleId - Identifiant du rôle ouvert
 * @param roleName - Libellé harproles.role
 * @param environments - Environnements déjà associés
 * @param onEnvironmentsChanged - Recharge la fiche sans changer d'onglet
 * @param fill - Occupe la hauteur de la fenêtre et fait défiler le tableau
 */
export function RoleEnvironmentsPanel({
  roleId,
  roleName,
  environments,
  onEnvironmentsChanged,
  fill = false,
}: RoleEnvironmentsPanelProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"assigned" | "available">("assigned");
  const [assigned, setAssigned] = useState(environments);
  const [assignedQuery, setAssignedQuery] = useState("");
  const [selectedAssigned, setSelectedAssigned] = useState<number[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [availableQuery, setAvailableQuery] = useState("");
  const [available, setAvailable] = useState<RoleEnvironmentRow[]>([]);
  const [availableCapped, setAvailableCapped] = useState(false);
  const [availableSearched, setAvailableSearched] = useState(false);
  const [availableSort, setAvailableSort] = useState<{ key: EnvironmentSortKey; desc: boolean }>({ key: "name", desc: false });
  const [selectedAvailable, setSelectedAvailable] = useState<number[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [settledQuery, setSettledQuery] = useState<string | null>(null);
  const searchGeneration = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedQuery = useRef<string | null>(null);
  const availableFrameRef = useRef<HTMLDivElement>(null);
  const assignedSignature = environments
    .map((environment) => [environment.id, environment.name, environment.family, environment.scope].join(":"))
    .join("|");

  useEffect(() => {
    setAssigned(environments);
    setSelectedAssigned([]);
  }, [assignedSignature, environments]);

  const filteredAssigned = useMemo(
    () => assigned.filter((environment) => matchesEnvironment(environment, assignedQuery)),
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

  const columns = useMemo<ColumnDef<RoleEnvironmentRow>[]>(() => {
    const dataColumns: ColumnDef<RoleEnvironmentRow>[] = [
      {
        accessorKey: "name",
        header: ({ column }) => sortHeader("Environnement", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => (
          <div className="break-words text-left text-[13px] font-semibold whitespace-normal">{row.getValue("name") || "-"}</div>
        ),
      },
      {
        accessorKey: "family",
        header: ({ column }) => sortHeader("Famille", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => <div className="text-left text-[13px]">{row.getValue("family") || "-"}</div>,
      },
      {
        accessorKey: "scope",
        header: ({ column }) => sortHeader("Scope", () => column.toggleSorting(column.getIsSorted() === "asc")),
        cell: ({ row }) => <div className="text-left text-[13px]">{row.getValue("scope") || "-"}</div>,
      },
    ];

    return [
      {
        id: "select",
        header: () => {
          const displayedIds = filteredAssigned.map((environment) => environment.id);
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
            aria-label={`Sélectionner ${row.original.name}`}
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
    await onEnvironmentsChanged?.();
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
    try {
      const result = await searchEnvironmentsAvailableForRole(roleId, trimmed);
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
    void executeSearchRef.current("", true);
  };

  const openAvailable = () => {
    cancelSearchTimer();
    setMode("available");
    setAvailableQuery("");
    setSelectedAvailable([]);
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
    const chosen = available.filter((environment) => selectedAvailable.includes(environment.id));
    if (chosen.length === 0 || chosen.length !== selectedAvailable.length) {
      return;
    }
    setIsPending(true);
    try {
      const result = await addEnvironmentsToRole(roleId, chosen.map((environment) => environment.id));
      if (!result.success) {
        toast.error(result.error || "Association impossible");
        return;
      }
      toast.success(result.message || "Environnements associés");
      setAssigned((current) => [...current, ...chosen].sort(sortByName));
      setAvailable((current) => current.filter((environment) => !selectedAvailable.includes(environment.id)));
      setSelectedAvailable([]);
      setMode("assigned");
      await reloadAvailable();
      await refreshAfterChange();
    } finally {
      setIsPending(false);
    }
  };

  const confirmDissociation = async () => {
    const removedIds = selectedAssigned;
    setIsPending(true);
    try {
      const result = await removeEnvironmentsFromRole(roleId, removedIds);
      if (!result.success) {
        toast.error(result.error || "Dissociation impossible");
        return;
      }
      toast.success(result.message || "Associations retirées");
      setAssigned((current) => current.filter((environment) => !removedIds.includes(environment.id)));
      setSelectedAssigned([]);
      setConfirmOpen(false);
      await reloadAvailable();
      await refreshAfterChange();
    } finally {
      setIsPending(false);
    }
  };

  const displayedAvailableIds = sortedAvailable.map((environment) => environment.id);
  const allAvailableSelected = displayedAvailableIds.length > 0
    && displayedAvailableIds.every((id) => selectedAvailable.includes(id));
  const tableFrame = fill
    ? "min-h-0 flex-1 overflow-hidden [&>div]:h-full [&>div]:overflow-auto"
    : "overflow-x-auto";
  const headClass = "sticky top-0 z-10 h-8 bg-harpOrange py-0 text-[13px] text-white";
  const cellClass = "h-8 py-0 text-[13px]";

  const toggleAvailableSort = (key: EnvironmentSortKey) => {
    setAvailableSort((current) => (
      current.key === key ? { key, desc: !current.desc } : { key, desc: false }
    ));
  };

  return (
    <div className={fill ? "flex h-full min-h-0 flex-col gap-2" : "flex flex-col gap-2"}>
      <p className="shrink-0 text-xs text-slate-600 dark:text-slate-300">
        Affectations en préparation — habilitations inchangées.
      </p>
      {mode === "assigned" ? (
        <>
          <p className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-200">
            Associés
          </p>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              value={assignedQuery}
              onChange={(event) => setAssignedQuery(event.target.value)}
              placeholder="Filtrer les associés : nom, famille ou scope"
              aria-label="Filtrer les environnements associés"
              disabled={assigned.length === 0}
              className="h-8 min-w-0 flex-1 border-slate-300 text-[13px] text-slate-900 focus:border-orange-500 focus:ring-orange-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" disabled={isPending} onClick={openAvailable} className="h-8 bg-orange-500 text-white hover:bg-orange-600">
                <Search className="h-3.5 w-3.5" />
                Rechercher et associer
              </Button>
              <Button type="button" variant="destructive" size="sm" className="h-8" disabled={isPending || assigned.length === 0 || selectedAssigned.length === 0} onClick={() => setConfirmOpen(true)}>
                <Unlink className="h-3.5 w-3.5" />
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
                Dissocier {selectedAssigned.length} environnement(s) du rôle {roleName} ?
              </p>
              <p className="text-xs text-slate-800 dark:text-red-100">
                Seule l&apos;association à ce rôle sera retirée. Les environnements eux-mêmes, le rôle et les autres associations sont conservés.
              </p>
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
                <p className="text-[13px] text-slate-700 dark:text-slate-200">Aucun environnement n&apos;est associé à ce rôle.</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">Recherchez des environnements à associer. Les habilitations actuelles restent inchangées.</p>
                <Button type="button" size="sm" disabled={isPending} onClick={openAvailable} className="h-8 bg-orange-500 text-white hover:bg-orange-600">
                  <Search className="h-3.5 w-3.5" />
                  Rechercher et associer
                </Button>
              </div>
            ) : (
              <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">
                Aucun environnement associé ne correspond à cette recherche.
              </p>
            )
          ) : (
            <div className={tableFrame}>
              <Table className="table-fixed text-[13px]">
                <colgroup>
                  <col className="w-10" />
                  <col />
                  <col className="w-[28%]" />
                  <col className="w-[18%]" />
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
                placeholder="Rechercher un nom, une famille ou un scope"
                aria-label="Rechercher les environnements non associés"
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
                void associateSelection();
              }}
            >
              <Link2 className="h-3.5 w-3.5" />
              Associer ({selectedAvailable.length})
            </Button>
          </div>
          <p className="shrink-0 text-xs text-slate-700 dark:text-slate-300">
            {selectedAvailable.length} sélectionné(s) sur {sortedAvailable.length} affiché(s). La sélection globale ne porte que sur ces résultats.
          </p>
          {availableCapped && (
            <p className="shrink-0 text-xs text-amber-800 dark:text-amber-200">
              Affichage limité aux 50 premiers résultats. Affinez la recherche pour atteindre les autres environnements.
            </p>
          )}
          {availableSearched && available.length === 0 && availableResultsCurrent ? (
            <p className="py-4 text-center text-[13px] text-slate-600 dark:text-slate-300">
              {availableQueryTrimmed
                ? "Aucun environnement disponible ne correspond à cette recherche."
                : "Aucun environnement n'est disponible pour ce rôle."}
            </p>
          ) : available.length > 0 ? (
            <div ref={availableFrameRef} className={tableFrame}>
              <Table className="table-fixed text-[13px]">
                <colgroup>
                  <col className="w-10" />
                  <col />
                  <col className="w-[28%]" />
                  <col className="w-[18%]" />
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
                    <TableHead className={`${headClass} ${columnClass("name")}`}>{sortHeader("Environnement", () => toggleAvailableSort("name"))}</TableHead>
                    <TableHead className={`${headClass} ${columnClass("family")}`}>{sortHeader("Famille", () => toggleAvailableSort("family"))}</TableHead>
                    <TableHead className={`${headClass} ${columnClass("scope")}`}>{sortHeader("Scope", () => toggleAvailableSort("scope"))}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sortedAvailable.map((environment) => (
                    <TableRow key={environment.id} className="hover:bg-harpSkyLight">
                      <TableCell className={`${cellClass} ${columnClass("select")}`}>
                        <Checkbox
                          checked={selectedAvailable.includes(environment.id)}
                          disabled={isPending || !availableResultsCurrent}
                          onCheckedChange={() => setSelectedAvailable((current) => toggleId(current, environment.id))}
                          aria-label={`Sélectionner ${environment.name}`}
                        />
                      </TableCell>
                      <TableCell className={`${cellClass} ${columnClass("name")} whitespace-normal break-words font-semibold`}>{environment.name}</TableCell>
                      <TableCell className={`${cellClass} ${columnClass("family")}`}>{environment.family || "-"}</TableCell>
                      <TableCell className={`${cellClass} ${columnClass("scope")}`}>{environment.scope || "-"}</TableCell>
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
