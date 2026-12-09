import { PORTAL_ADMIN_ROLE } from "@/lib/user-roles";

export { PORTAL_ADMIN_ROLE };

/** L'appelant n'a pas confirmé l'attribution du super-rôle. */
export const PORTAL_ADMIN_CONFIRM_REQUIRED =
  "L'attribution de PORTAL_ADMIN exige une confirmation explicite.";

/** L'opérateur tente de retirer sa propre association. */
export const PORTAL_ADMIN_SELF_REVOCATION =
  "Vous ne pouvez pas retirer votre propre rôle PORTAL_ADMIN.";

/** Le portail se retrouverait sans aucun administrateur effectif. */
export const PORTAL_ADMIN_LAST_ADMIN =
  "Cette opération laisserait le portail sans administrateur. Aucune association n'a été modifiée.";

/** Le contrôle relu après verrouillage ne reconnaît plus l'opérateur. */
export const PORTAL_ADMIN_RIGHTS_LOST =
  "Vos droits d'administrateur ne sont plus effectifs. Aucune modification n'a été enregistrée.";

export type PortalAdminLink = {
  userId: number;
  roleId: number;
};

/**
 * Administrateurs effectifs : User.role ou au moins une ligne harpuseroles.
 * Le comptage des seules lignes harpuseroles ne suffit pas.
 *
 * @param enumAdminIds - Utilisateurs dont User.role vaut PORTAL_ADMIN
 * @param links - Couples harpuseroles vers un harproles nommé PORTAL_ADMIN
 * @returns Identifiants distincts
 */
export function effectivePortalAdminIds(input: {
  enumAdminIds: readonly number[];
  links: readonly PortalAdminLink[];
}): number[] {
  return [...new Set([...input.enumAdminIds, ...input.links.map((link) => link.userId)])];
}

/**
 * Indique si l'opérateur est encore administrateur dans l'état verrouillé.
 *
 * @param operatorId - Identifiant de session
 * @param enumAdminIds - Administrateurs par User.role
 * @param links - Associations PORTAL_ADMIN
 * @returns true si l'une des deux sources le contient
 */
export function operatorKeepsPortalAdmin(input: {
  operatorId: number;
  enumAdminIds: readonly number[];
  links: readonly PortalAdminLink[];
}): boolean {
  return effectivePortalAdminIds(input).includes(input.operatorId);
}

/**
 * Décide le retrait d'associations PORTAL_ADMIN.
 * Une sélection qui retire l'opérateur ou le dernier administrateur effectif
 * est refusée entière : aucun identifiant n'est retourné pour suppression.
 *
 * @param operatorId - Administrateur qui demande le retrait
 * @param requestedUserIds - Utilisateurs choisis
 * @param links - Toutes les associations PORTAL_ADMIN encore présentes
 * @param roleIdsInScope - Rôles dont les liens peuvent être retirés
 * @param enumAdminIds - Administrateurs conservés par User.role
 * @returns Les utilisateurs réellement retirables, ou un refus sans liste partielle
 */
export function planPortalAdminLinkRemoval(input: {
  operatorId: number;
  requestedUserIds: readonly number[];
  links: readonly PortalAdminLink[];
  roleIdsInScope: readonly number[];
  enumAdminIds: readonly number[];
}): { ok: true; userIds: number[] } | { ok: false; error: string } {
  const scope = new Set(input.roleIdsInScope);
  const requested = new Set(input.requestedUserIds);
  const removable = input.links.filter(
    (link) => scope.has(link.roleId) && requested.has(link.userId)
  );

  if (removable.some((link) => link.userId === input.operatorId)) {
    return { ok: false, error: PORTAL_ADMIN_SELF_REVOCATION };
  }

  const removed = new Set(removable.map((link) => `${link.userId}:${link.roleId}`));
  const remainingLinks = input.links.filter(
    (link) => !removed.has(`${link.userId}:${link.roleId}`)
  );
  const remaining = effectivePortalAdminIds({
    enumAdminIds: input.enumAdminIds,
    links: remainingLinks,
  });
  if (remaining.length === 0) {
    return { ok: false, error: PORTAL_ADMIN_LAST_ADMIN };
  }

  const userIds = [...new Set(removable.map((link) => link.userId))];
  if (userIds.length === 0) {
    return { ok: false, error: "Aucun des utilisateurs sélectionnés n'est associé à ce rôle" };
  }
  return { ok: true, userIds };
}
