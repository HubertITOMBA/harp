import { auth } from "@/auth";
import prisma from "@/lib/prisma";
import { PORTAL_ADMIN_ROLE } from "@/lib/user-roles";
import {
  operatorKeepsPortalAdmin,
  type PortalAdminLink,
} from "@/lib/portal-admin-membership";

type PortalAdminTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type PortalAdminSnapshot = {
  enumAdminIds: number[];
  roleIds: number[];
  links: PortalAdminLink[];
  operatorIsAdmin: boolean;
};

/**
 * Identifiant numérique de la session, relu à chaque opération sensible.
 *
 * @returns L'identifiant User, ou null si la session ne le porte pas
 */
export async function readSessionOperatorId(): Promise<number | null> {
  const session = await auth();
  const raw = session?.user?.id;
  const operatorId = typeof raw === "string" ? Number.parseInt(raw, 10) : Number.NaN;
  if (!Number.isInteger(operatorId) || operatorId <= 0) {
    return null;
  }
  return operatorId;
}

/**
 * Sérialise les changements d'administrateurs.
 * InnoDB, en REPEATABLE READ, fait de ces SELECT FOR UPDATE des lectures courantes :
 * la transaction qui attend le verrou voit les lignes déjà validées, pas un comptage périmé.
 * L'ordre est fixe : harproles, puis user, puis harpuseroles.
 *
 * @param tx - Transaction qui portera aussi l'écriture
 * @param operatorId - Ligne user de l'opérateur, verrouillée avec les administrateurs historiques
 */
export async function lockPortalAdminMembership(tx: PortalAdminTx, operatorId: number): Promise<void> {
  await tx.$queryRaw`SELECT id FROM harproles WHERE role = ${PORTAL_ADMIN_ROLE} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM \`user\` WHERE role = ${PORTAL_ADMIN_ROLE} OR id = ${operatorId} FOR UPDATE`;
  await tx.$queryRaw`
    SELECT harpuseroles.userId, harpuseroles.roleId
    FROM harpuseroles
    INNER JOIN harproles ON harproles.id = harpuseroles.roleId
    WHERE harproles.role = ${PORTAL_ADMIN_ROLE}
    FOR UPDATE
  `;
}

/**
 * Relit les deux sources d'administration après le verrou.
 *
 * @param tx - Transaction qui tient déjà les verrous
 * @param operatorId - Opérateur à contrôler
 * @returns L'état utilisé pour autoriser ou refuser l'écriture
 */
export async function loadPortalAdminSnapshot(
  tx: PortalAdminTx,
  operatorId: number
): Promise<PortalAdminSnapshot> {
  await lockPortalAdminMembership(tx, operatorId);
  const enumAdmins = await tx.user.findMany({
    where: { role: PORTAL_ADMIN_ROLE },
    select: { id: true },
  });
  const roles = await tx.harproles.findMany({
    where: { role: PORTAL_ADMIN_ROLE },
    select: { id: true },
  });
  const roleIds = roles.map((role) => role.id);
  const links = roleIds.length === 0
    ? []
    : await tx.harpuseroles.findMany({
        where: { roleId: { in: roleIds } },
        select: { userId: true, roleId: true },
      });
  const enumAdminIds = enumAdmins.map((user) => user.id);
  return {
    enumAdminIds,
    roleIds,
    links,
    operatorIsAdmin: operatorKeepsPortalAdmin({ operatorId, enumAdminIds, links }),
  };
}
