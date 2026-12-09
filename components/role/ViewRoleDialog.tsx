"use client";

import { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Eye, Loader2 } from "lucide-react";
import { ViewRoleContent } from './ViewRoleContent';
import { getHarpRoleByIdWithUsers } from '@/lib/actions/harprole-actions';

interface ViewRoleDialogProps {
  roleId: number;
  roleName: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface RoleData {
  id: number;
  role: string;
  descr: string;
  slug: string | null;
  harpuseroles: Array<{
    user: {
      id: number;
      netid: string | null;
      nom: string | null;
      prenom: string | null;
      email: string | null;
    };
  }>;
  harproleenv: Array<{
    envsharp: {
      id: number;
      env: string;
      harptypenv: { typenv: string } | null;
      harpscope: { code: string } | null;
    };
  }>;
}

/**
 * Fenêtre de consultation d'un rôle.
 * Le bandeau, les informations générales, les onglets et Fermer restent visibles.
 * La croix générique est masquée ici, sans modifier le composant Dialog partagé.
 *
 * @param roleId - Identifiant du rôle
 * @param roleName - Libellé affiché dans le bandeau
 * @param open - Ouverture contrôlée
 * @param onOpenChange - Notification d'ouverture ou de fermeture
 */
export function ViewRoleDialog({ roleId, roleName, open: controlledOpen, onOpenChange }: ViewRoleDialogProps) {
  const [roleData, setRoleData] = useState<RoleData | null>(null);
  const [loading, setLoading] = useState(false);
  const [internalOpen, setInternalOpen] = useState(false);
  
  const isControlled = controlledOpen !== undefined || onOpenChange !== undefined;
  const open = isControlled ? (controlledOpen ?? false) : internalOpen;
  const setOpen = isControlled ? (onOpenChange || (() => {})) : setInternalOpen;

  const closeDialog = () => {
    setOpen(false);
  };

  const refreshRole = useCallback(async () => {
    const data = await getHarpRoleByIdWithUsers(roleId);
    if (data) {
      setRoleData(data as RoleData);
    }
  }, [roleId]);

  useEffect(() => {
    if (!open) {
      setRoleData(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    getHarpRoleByIdWithUsers(roleId)
      .then((data) => {
        if (!cancelled) {
          setRoleData(data as RoleData | null);
        }
      })
      .catch((error) => {
        console.error("Erreur lors du chargement du rôle:", error);
        if (!cancelled) {
          setRoleData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, roleId]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <DialogTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 sm:h-8 sm:w-8 p-0 border-orange-300 hover:bg-orange-50"
            title="Voir"
          >
            <Eye className="h-3 w-3 sm:h-4 sm:w-4" />
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="flex h-[85vh] max-h-[85vh] w-[60vw] max-w-[60vw] flex-col gap-0 overflow-hidden p-0 [&>button]:hidden">
        <DialogHeader className="shrink-0 space-y-0">
          <DialogTitle className="bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-2 text-base text-white">
            Rôle {roleName.toUpperCase()}
          </DialogTitle>
          {roleData && (
            <DialogDescription className="bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-1 text-xs text-white">
              {roleData.descr}
            </DialogDescription>
          )}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-hidden px-3 py-2">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
            </div>
          ) : roleData ? (
            <ViewRoleContent role={roleData} onUsersChanged={refreshRole} layout="dialog" />
          ) : (
            <div className="py-6 text-center text-sm text-muted-foreground">
              Erreur lors du chargement des données
            </div>
          )}
        </div>
        <div className="flex shrink-0 justify-end border-t border-border px-3 py-2">
          <Button
            type="button"
            onClick={closeDialog}
            variant="outline"
            size="sm"
            className="h-8 bg-slate-50 text-slate-700 shadow-sm hover:bg-slate-100 hover:text-slate-900 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            Fermer
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
