"use server"

import prisma from "@/lib/prisma";
import { requirePortalAdmin } from "@/lib/require-portal-admin";
import { PORTAL_ADMIN_ROLE } from "@/lib/user-roles";
import {
  planPortalAdminLinkRemoval,
  PORTAL_ADMIN_CONFIRM_REQUIRED,
  PORTAL_ADMIN_RIGHTS_LOST,
} from "@/lib/portal-admin-membership";
import { loadPortalAdminSnapshot, readSessionOperatorId } from "@/lib/portal-admin-lock";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const USER_SELECTION_LIMIT = 100;
const AVAILABLE_USER_PAGE = 50;

const roleUsersSchema = z.object({
  roleId: z.number().int().positive("Le rôle est requis"),
  userIds: z
    .array(z.number().int().positive("Identifiant utilisateur invalide"))
    .min(1, "Sélectionnez au moins un utilisateur")
    .max(USER_SELECTION_LIMIT, "100 utilisateurs au maximum par opération"),
});

type RoleUserRow = {
  id: number;
  netid: string | null;
  nom: string | null;
  prenom: string | null;
  email: string | null;
};

const PORTAL_ADMIN_TX_TIMEOUT_MS = 20000;

function uniqueUserIds(userIds: number[]): number[] {
  return [...new Set(userIds)];
}

function invalidSelection(error: z.ZodError): { success: false; error: string } {
  return { success: false, error: error.errors[0]?.message ?? "Sélection invalide" };
}

function revalidateRoleUsers(netids: Array<string | null>): void {
  revalidatePath("/list/roles");
  for (const netid of netids) {
    if (netid) {
      revalidatePath(`/list/users/${netid}`);
    }
  }
}

/**
 * Ajoute un ou plusieurs rôles HARP à un utilisateur.
 * Réservé à PORTAL_ADMIN, rôles lus en base, avant toute lecture ou écriture.
 *
 * @param netid - NetID de l'utilisateur cible
 * @param roles - Noms de rôles harproles à attribuer
 * @param confirmPortalAdmin - Confirmation explicite exigée si PORTAL_ADMIN est demandé
 * @returns success, ou error sans modification de harpuseroles
 */
export async function addUserRoles(netid: string, roles: string[], confirmPortalAdmin = false) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  try {
    if (!netid || !roles || roles.length === 0) {
      return { 
        success: false, 
        error: "NetID et rôles sont requis" 
      };
    }

    if (roles.includes(PORTAL_ADMIN_ROLE) && confirmPortalAdmin !== true) {
      return { success: false, error: PORTAL_ADMIN_CONFIRM_REQUIRED };
    }

    // Vérifier que l'utilisateur existe dans la table User
    const user = await prisma.user.findUnique({
      where: { netid: netid },
      select: { id: true }
    });

    if (!user) {
      return { 
        success: false, 
        error: "Utilisateur non trouvé" 
      };
    }

    // Vérifier que les rôles existent dans harproles
    const existingRoles = await prisma.harproles.findMany({
      where: {
        role: { in: roles }
      },
      select: { id: true, role: true }
    });

    if (existingRoles.length !== roles.length) {
      return { 
        success: false, 
        error: "Un ou plusieurs rôles n'existent pas" 
      };
    }

    // Récupérer les rôles déjà attribués
    const existingUserRoles = await prisma.harpuseroles.findMany({
      where: {
        userId: user.id,
        roleId: { in: existingRoles.map(r => r.id) }
      },
      select: { roleId: true }
    });

    const existingRoleIds = new Set(existingUserRoles.map(ur => ur.roleId));
    const rolesToAdd = existingRoles.filter(role => !existingRoleIds.has(role.id));

    if (rolesToAdd.length === 0) {
      return { 
        success: false, 
        error: "Tous les rôles sélectionnés sont déjà attribués à cet utilisateur" 
      };
    }

    const membership = rolesToAdd.map(role => ({
      userId: user.id,
      roleId: role.id
    }));

    if (rolesToAdd.some((role) => role.role === PORTAL_ADMIN_ROLE)) {
      const operatorId = await readSessionOperatorId();
      if (operatorId == null) {
        return { success: false, error: "Non authentifié" };
      }
      const granted = await prisma.$transaction(async (tx) => {
        const snapshot = await loadPortalAdminSnapshot(tx, operatorId);
        if (!snapshot.operatorIsAdmin) {
          return { success: false as const, error: PORTAL_ADMIN_RIGHTS_LOST };
        }
        const created = await tx.harpuseroles.createMany({
          data: membership,
          skipDuplicates: true,
        });
        return { success: true as const, count: created.count };
      }, { timeout: PORTAL_ADMIN_TX_TIMEOUT_MS });
      if (!granted.success) {
        return granted;
      }
      if (granted.count === 0) {
        return { success: false, error: "Tous les rôles sélectionnés sont déjà attribués à cet utilisateur" };
      }
    } else {
      await prisma.harpuseroles.createMany({
        data: membership,
        skipDuplicates: true
      });
    }

    revalidatePath(`/list/users/${netid}`);
    
    return { 
      success: true, 
      message: `${rolesToAdd.length} rôle(s) ajouté(s) avec succès` 
    };
  } catch (error) {
    console.error("Erreur lors de l'ajout des rôles:", error);
    return { 
      success: false, 
      error: "Erreur lors de l'ajout des rôles" 
    };
  }
}

/**
 * Retire un rôle HARP d'un utilisateur.
 * Réservé à PORTAL_ADMIN, rôles lus en base, avant toute lecture ou écriture.
 *
 * @param netid - NetID de l'utilisateur cible
 * @param role - Nom du rôle à retirer
 * @returns success, ou error sans modification de harpuseroles
 */
export async function removeUserRole(netid: string, role: string) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  try {
    if (!netid || !role) {
      return { 
        success: false, 
        error: "NetID et rôle sont requis" 
      };
    }

    // Récupérer l'utilisateur
    const user = await prisma.user.findUnique({
      where: { netid: netid },
      select: { id: true }
    });

    if (!user) {
      return { 
        success: false, 
        error: "Utilisateur non trouvé" 
      };
    }

    // Récupérer le rôle
    const harprole = await prisma.harproles.findFirst({
      where: { role: role },
      select: { id: true }
    });

    if (!harprole) {
      return { 
        success: false, 
        error: "Rôle non trouvé" 
      };
    }

    if (role === PORTAL_ADMIN_ROLE) {
      const operatorId = await readSessionOperatorId();
      if (operatorId == null) {
        return { success: false, error: "Non authentifié" };
      }
      const revoked = await prisma.$transaction(async (tx) => {
        const snapshot = await loadPortalAdminSnapshot(tx, operatorId);
        if (!snapshot.operatorIsAdmin) {
          return { success: false as const, error: PORTAL_ADMIN_RIGHTS_LOST };
        }
        const plan = planPortalAdminLinkRemoval({
          operatorId,
          requestedUserIds: [user.id],
          links: snapshot.links,
          roleIdsInScope: snapshot.roleIds,
          enumAdminIds: snapshot.enumAdminIds,
        });
        if (!plan.ok) {
          return { success: false as const, error: plan.error };
        }
        const deleted = await tx.harpuseroles.deleteMany({
          where: { userId: { in: plan.userIds }, roleId: { in: snapshot.roleIds } },
        });
        if (deleted.count === 0) {
          return { success: false as const, error: "Ce rôle n'est pas attribué à cet utilisateur" };
        }
        return { success: true as const };
      }, { timeout: PORTAL_ADMIN_TX_TIMEOUT_MS });
      if (!revoked.success) {
        return revoked;
      }
      revalidatePath(`/list/users/${netid}`);
      return { success: true, message: "Rôle retiré avec succès" };
    }

    // Supprimer l'association
    const deleted = await prisma.harpuseroles.deleteMany({
      where: {
        userId: user.id,
        roleId: harprole.id
      }
    });

    if (deleted.count === 0) {
      return { 
        success: false, 
        error: "Ce rôle n'est pas attribué à cet utilisateur" 
      };
    }

    revalidatePath(`/list/users/${netid}`);
    
    return { 
      success: true, 
      message: "Rôle retiré avec succès" 
    };
  } catch (error) {
    console.error("Erreur lors du retrait du rôle:", error);
    return { 
      success: false, 
      error: "Erreur lors du retrait du rôle" 
    };
  }
}

/**
 * Récupérer tous les rôles HARP disponibles
 */
export async function getAllAvailableRoles() {
  try {
    const roles = await prisma.harproles.findMany({
      orderBy: {
        role: 'asc'
      },
      select: {
        id: true,
        role: true,
        descr: true
      }
    });

    return { 
      success: true, 
      data: roles 
    };
  } catch (error) {
    console.error("Erreur lors de la récupération des rôles:", error);
    return { 
      success: false, 
      error: "Erreur lors de la récupération des rôles",
      data: [] 
    };
  }
}

/**
 * Associe plusieurs utilisateurs à un rôle HARP.
 * Réservé à PORTAL_ADMIN. Écrit uniquement les couples absents de harpuseroles.
 * N'efface aucune session : les contrôles serveur relisent les rôles en base.
 *
 * @param roleId - Identifiant harproles
 * @param userIds - Identifiants User à associer
 * @param confirmPortalAdmin - Confirmation explicite exigée lorsque le rôle est PORTAL_ADMIN
 * @returns Le nombre d'associations créées, ou une erreur sans écriture partielle d'identifiants inconnus
 */
export async function addUsersToRole(roleId: number, userIds: number[], confirmPortalAdmin = false) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  const parsed = roleUsersSchema.safeParse({ roleId, userIds: uniqueUserIds(userIds) });
  if (!parsed.success) {
    return invalidSelection(parsed.error);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const role = await tx.harproles.findUnique({
        where: { id: parsed.data.roleId },
        select: { id: true, role: true },
      });
      if (!role) {
        return { success: false as const, error: "Rôle introuvable" };
      }
      if (role.role === PORTAL_ADMIN_ROLE && confirmPortalAdmin !== true) {
        return { success: false as const, error: PORTAL_ADMIN_CONFIRM_REQUIRED };
      }
      if (role.role === PORTAL_ADMIN_ROLE) {
        const operatorId = await readSessionOperatorId();
        if (operatorId == null) {
          return { success: false as const, error: "Non authentifié" };
        }
        const snapshot = await loadPortalAdminSnapshot(tx, operatorId);
        if (!snapshot.operatorIsAdmin) {
          return { success: false as const, error: PORTAL_ADMIN_RIGHTS_LOST };
        }
      }

      const users = await tx.user.findMany({
        where: { id: { in: parsed.data.userIds } },
        select: { id: true, netid: true },
      });
      if (users.length !== parsed.data.userIds.length) {
        return { success: false as const, error: "Un ou plusieurs utilisateurs sont introuvables" };
      }

      const existing = await tx.harpuseroles.findMany({
        where: { roleId: role.id, userId: { in: parsed.data.userIds } },
        select: { userId: true },
      });
      const already = new Set(existing.map((link) => link.userId));
      const toAdd = users.filter((user) => !already.has(user.id));
      if (toAdd.length === 0) {
        return {
          success: false as const,
          error: "Tous les utilisateurs sélectionnés sont déjà associés à ce rôle",
        };
      }

      const created = await tx.harpuseroles.createMany({
        data: toAdd.map((user) => ({ userId: user.id, roleId: role.id })),
        skipDuplicates: true,
      });
      if (created.count === 0) {
        return {
          success: false as const,
          error: "Tous les utilisateurs sélectionnés sont déjà associés à ce rôle",
        };
      }

      return {
        success: true as const,
        added: created.count,
        skipped: parsed.data.userIds.length - created.count,
        netids: toAdd.map((user) => user.netid),
      };
    });

    if (!outcome.success) {
      return outcome;
    }

    revalidateRoleUsers(outcome.netids);
    const ignored = outcome.skipped > 0
      ? ` ${outcome.skipped} utilisateur(s) déjà associé(s) ont été ignorés.`
      : "";
    return {
      success: true,
      message: `${outcome.added} utilisateur(s) associé(s) au rôle.${ignored}`,
      added: outcome.added,
    };
  } catch (error) {
    console.error("Erreur lors de l'association des utilisateurs au rôle:", error);
    return { success: false, error: "Erreur lors de l'association des utilisateurs" };
  }
}

/**
 * Retire l'association de plusieurs utilisateurs à un rôle.
 * Pour PORTAL_ADMIN, refuse toute la sélection si elle retire l'opérateur
 * ou le dernier administrateur effectif.
 *
 * @param roleId - Identifiant harproles
 * @param userIds - Identifiants User à dissocier
 * @returns Le nombre d'associations retirées, ou une erreur sans suppression
 */
export async function removeUsersFromRole(roleId: number, userIds: number[]) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  const parsed = roleUsersSchema.safeParse({ roleId, userIds: uniqueUserIds(userIds) });
  if (!parsed.success) {
    return invalidSelection(parsed.error);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const role = await tx.harproles.findUnique({
        where: { id: parsed.data.roleId },
        select: { id: true, role: true },
      });
      if (!role) {
        return { success: false as const, error: "Rôle introuvable" };
      }
      if (role.role === PORTAL_ADMIN_ROLE) {
        const operatorId = await readSessionOperatorId();
        if (operatorId == null) {
          return { success: false as const, error: "Non authentifié" };
        }
        const snapshot = await loadPortalAdminSnapshot(tx, operatorId);
        if (!snapshot.operatorIsAdmin) {
          return { success: false as const, error: PORTAL_ADMIN_RIGHTS_LOST };
        }
        const targets = await tx.user.findMany({
          where: { id: { in: parsed.data.userIds } },
          select: { id: true, netid: true },
        });
        if (targets.length !== parsed.data.userIds.length) {
          return { success: false as const, error: "Un ou plusieurs utilisateurs sont introuvables" };
        }
        const plan = planPortalAdminLinkRemoval({
          operatorId,
          requestedUserIds: parsed.data.userIds,
          links: snapshot.links,
          roleIdsInScope: [role.id],
          enumAdminIds: snapshot.enumAdminIds,
        });
        if (!plan.ok) {
          return { success: false as const, error: plan.error };
        }
        const deleted = await tx.harpuseroles.deleteMany({
          where: { roleId: role.id, userId: { in: plan.userIds } },
        });
        return {
          success: true as const,
          removed: deleted.count,
          missing: parsed.data.userIds.length - plan.userIds.length,
          netids: targets.filter((user) => plan.userIds.includes(user.id)).map((user) => user.netid),
        };
      }

      const users = await tx.user.findMany({
        where: { id: { in: parsed.data.userIds } },
        select: { id: true, netid: true },
      });
      if (users.length !== parsed.data.userIds.length) {
        return { success: false as const, error: "Un ou plusieurs utilisateurs sont introuvables" };
      }

      const existing = await tx.harpuseroles.findMany({
        where: { roleId: role.id, userId: { in: parsed.data.userIds } },
        select: { userId: true },
      });
      if (existing.length === 0) {
        return {
          success: false as const,
          error: "Aucun des utilisateurs sélectionnés n'est associé à ce rôle",
        };
      }

      const linkedIds = existing.map((link) => link.userId);
      const deleted = await tx.harpuseroles.deleteMany({
        where: { roleId: role.id, userId: { in: linkedIds } },
      });

      return {
        success: true as const,
        removed: deleted.count,
        missing: parsed.data.userIds.length - linkedIds.length,
        netids: users.filter((user) => linkedIds.includes(user.id)).map((user) => user.netid),
      };
    });

    if (!outcome.success) {
      return outcome;
    }

    revalidateRoleUsers(outcome.netids);
    const missing = outcome.missing > 0
      ? ` ${outcome.missing} sélection(s) n'étaient plus associées.`
      : "";
    return {
      success: true,
      message: `${outcome.removed} association(s) retirée(s).${missing}`,
      removed: outcome.removed,
    };
  } catch (error) {
    console.error("Erreur lors de la dissociation des utilisateurs du rôle:", error);
    return { success: false, error: "Erreur lors de la dissociation des utilisateurs" };
  }
}

/**
 * Recherche les utilisateurs qui ne portent pas encore ce rôle.
 * Réservé à PORTAL_ADMIN. La réponse est limitée aux 50 premiers résultats.
 *
 * @param roleId - Identifiant harproles
 * @param query - Texte recherché dans le NetID, le nom, le prénom ou l'email
 * @returns Les utilisateurs disponibles, ou une erreur sans donnée exploitable
 */
export async function searchUsersAvailableForRole(roleId: number, query: string) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error, data: [] as RoleUserRow[] };
  }

  const parsed = z.object({
    roleId: z.number().int().positive("Le rôle est requis"),
    query: z.string().trim().max(64, "La recherche dépasse 64 caractères"),
  }).safeParse({ roleId, query });
  if (!parsed.success) {
    return { success: false, error: parsed.error.errors[0]?.message ?? "Recherche invalide", data: [] as RoleUserRow[] };
  }

  try {
    const role = await prisma.harproles.findUnique({
      where: { id: parsed.data.roleId },
      select: { id: true },
    });
    if (!role) {
      return { success: false, error: "Rôle introuvable", data: [] as RoleUserRow[] };
    }

    const needle = parsed.data.query;
    const users = await prisma.user.findMany({
      where: {
        harpuseroles: { none: { roleId: role.id } },
        ...(needle
          ? {
              OR: [
                { netid: { contains: needle } },
                { nom: { contains: needle } },
                { prenom: { contains: needle } },
                { email: { contains: needle } },
              ],
            }
          : {}),
      },
      select: { id: true, netid: true, nom: true, prenom: true, email: true },
      orderBy: { netid: "asc" },
      take: AVAILABLE_USER_PAGE,
    });

    return { success: true, data: users, capped: users.length === AVAILABLE_USER_PAGE };
  } catch (error) {
    console.error("Erreur lors de la recherche des utilisateurs disponibles:", error);
    return { success: false, error: "Erreur lors de la recherche des utilisateurs", data: [] as RoleUserRow[] };
  }
}

