"use client"

import { useState } from 'react'
import { Button } from "@/components/ui/button";
import { Trash2, Loader2 } from "lucide-react";
import { removeUserRole } from '@/actions/user-roles';
import { PORTAL_ADMIN_ROLE } from '@/lib/user-roles';
import { useRouter } from 'next/navigation';
import { toast } from "react-toastify";

interface RemoveRoleButtonProps {
  netid: string;
  role: string;
}

/**
 * Retire une association de rôle depuis la fiche utilisateur.
 * PORTAL_ADMIN affiche les refus possibles avant l'appel serveur.
 *
 * @param netid - NetID de l'utilisateur affiché
 * @param role - Nom du rôle à retirer
 */
export function RemoveRoleButton({ netid, role }: RemoveRoleButtonProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const portalAdminRole = role === PORTAL_ADMIN_ROLE;

  const handleRemove = async () => {
    setIsPending(true);
    try {
      const result = await removeUserRole(netid, role);
      if (result.success) {
        toast.success(result.message);
        setConfirmOpen(false);
        router.refresh();
      } else {
        toast.error(result.error || "Erreur lors du retrait du rôle");
      }
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-2">
      {confirmOpen && (
        <div className="rounded-md border border-red-300 bg-red-50 p-2 space-y-2 text-left">
          <p className="text-xs font-semibold text-slate-900">
            Retirer le rôle {role} de {netid} ?
          </p>
          <p className="text-xs text-slate-800">
            Seule l&apos;association à ce rôle sera retirée. Le compte et les autres rôles restent.
          </p>
          {portalAdminRole && (
            <p className="text-xs text-slate-800">
              Vous ne pouvez pas retirer votre propre rôle PORTAL_ADMIN. Le dernier administrateur effectif, y compris par User.role, ne peut pas perdre ses droits. Le serveur refuse l&apos;opération sans modification.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => setConfirmOpen(false)}>
              Annuler
            </Button>
            <Button type="button" variant="destructive" size="sm" disabled={isPending} onClick={handleRemove}>
              Confirmer le retrait
            </Button>
          </div>
        </div>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={() => setConfirmOpen(true)}
        disabled={isPending}
        className="text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200"
      >
        {isPending ? (
          <>
            <Loader2 className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2 animate-spin" />
            <span className="hidden sm:inline">Retrait...</span>
          </>
        ) : (
          <>
            <Trash2 className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
            <span className="hidden sm:inline">Retirer</span>
          </>
        )}
      </Button>
    </div>
  );
}
