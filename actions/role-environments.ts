"use server"

import prisma from "@/lib/prisma";
import { requirePortalAdmin } from "@/lib/require-portal-admin";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const ENVIRONMENT_SELECTION_LIMIT = 100;
const AVAILABLE_ENVIRONMENT_PAGE = 50;

const roleEnvironmentsSchema = z.object({
  roleId: z.number().int().positive("Le rôle est requis"),
  envIds: z
    .array(z.number().int().positive("Identifiant d'environnement invalide"))
    .min(1, "Sélectionnez au moins un environnement")
    .max(ENVIRONMENT_SELECTION_LIMIT, "100 environnements au maximum par opération"),
});

export type RoleEnvironmentRow = {
  id: number;
  name: string;
  family: string | null;
  scope: string | null;
};

const environmentSelect = {
  id: true,
  env: true,
  harptypenv: { select: { typenv: true } },
  harpscope: { select: { code: true } },
} as const;

type EnvironmentRecord = {
  id: number;
  env: string;
  harptypenv: { typenv: string } | null;
  harpscope: { code: string } | null;
};

function uniqueEnvIds(envIds: number[]): number[] {
  return [...new Set(envIds)];
}

function invalidSelection(error: z.ZodError): { success: false; error: string } {
  return { success: false, error: error.errors[0]?.message ?? "Sélection invalide" };
}

function toRow(environment: EnvironmentRecord): RoleEnvironmentRow {
  return {
    id: environment.id,
    name: environment.env,
    family: environment.harptypenv?.typenv ?? null,
    scope: environment.harpscope?.code ?? null,
  };
}

/**
 * Associe plusieurs environnements à un rôle.
 * Réservé à PORTAL_ADMIN. Écrit uniquement les couples absents de harproleenv.
 * N'a aucun effet sur les habilitations historiques.
 *
 * @param roleId - Identifiant harproles
 * @param envIds - Identifiants envsharp à associer
 * @returns Le nombre d'associations créées, ou une erreur sans écriture partielle
 */
export async function addEnvironmentsToRole(roleId: number, envIds: number[]) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  const parsed = roleEnvironmentsSchema.safeParse({ roleId, envIds: uniqueEnvIds(envIds) });
  if (!parsed.success) {
    return invalidSelection(parsed.error);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const role = await tx.harproles.findUnique({
        where: { id: parsed.data.roleId },
        select: { id: true },
      });
      if (!role) {
        return { success: false as const, error: "Rôle introuvable" };
      }

      const environments = await tx.envsharp.findMany({
        where: { id: { in: parsed.data.envIds } },
        select: { id: true },
      });
      if (environments.length !== parsed.data.envIds.length) {
        return { success: false as const, error: "Un ou plusieurs environnements sont introuvables" };
      }

      const existing = await tx.harproleenv.findMany({
        where: { roleId: role.id, envId: { in: parsed.data.envIds } },
        select: { envId: true },
      });
      const already = new Set(existing.map((link) => link.envId));
      const toAdd = environments.filter((environment) => !already.has(environment.id));
      if (toAdd.length === 0) {
        return {
          success: false as const,
          error: "Tous les environnements sélectionnés sont déjà associés à ce rôle",
        };
      }

      const created = await tx.harproleenv.createMany({
        data: toAdd.map((environment) => ({ roleId: role.id, envId: environment.id })),
        skipDuplicates: true,
      });
      if (created.count === 0) {
        return {
          success: false as const,
          error: "Tous les environnements sélectionnés sont déjà associés à ce rôle",
        };
      }

      return {
        success: true as const,
        added: created.count,
        skipped: parsed.data.envIds.length - created.count,
      };
    });

    if (!outcome.success) {
      return outcome;
    }

    revalidatePath("/list/roles");
    const ignored = outcome.skipped > 0
      ? ` ${outcome.skipped} environnement(s) déjà associé(s) ont été ignorés.`
      : "";
    return {
      success: true,
      message: `${outcome.added} environnement(s) associé(s) au rôle.${ignored}`,
      added: outcome.added,
    };
  } catch (error) {
    console.error("Erreur lors de l'association des environnements au rôle:", error);
    return { success: false, error: "Erreur lors de l'association des environnements" };
  }
}

/**
 * Retire l'association de plusieurs environnements à un rôle.
 * Supprime uniquement les lignes harproleenv du rôle concerné.
 *
 * @param roleId - Identifiant harproles
 * @param envIds - Identifiants envsharp à dissocier
 * @returns Le nombre d'associations retirées, ou une erreur sans suppression
 */
export async function removeEnvironmentsFromRole(roleId: number, envIds: number[]) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  const parsed = roleEnvironmentsSchema.safeParse({ roleId, envIds: uniqueEnvIds(envIds) });
  if (!parsed.success) {
    return invalidSelection(parsed.error);
  }

  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const role = await tx.harproles.findUnique({
        where: { id: parsed.data.roleId },
        select: { id: true },
      });
      if (!role) {
        return { success: false as const, error: "Rôle introuvable" };
      }

      const environments = await tx.envsharp.findMany({
        where: { id: { in: parsed.data.envIds } },
        select: { id: true },
      });
      if (environments.length !== parsed.data.envIds.length) {
        return { success: false as const, error: "Un ou plusieurs environnements sont introuvables" };
      }

      const existing = await tx.harproleenv.findMany({
        where: { roleId: role.id, envId: { in: parsed.data.envIds } },
        select: { envId: true },
      });
      if (existing.length === 0) {
        return {
          success: false as const,
          error: "Aucun des environnements sélectionnés n'est associé à ce rôle",
        };
      }

      const linkedIds = existing.map((link) => link.envId);
      const deleted = await tx.harproleenv.deleteMany({
        where: { roleId: role.id, envId: { in: linkedIds } },
      });

      return {
        success: true as const,
        removed: deleted.count,
        missing: parsed.data.envIds.length - linkedIds.length,
      };
    });

    if (!outcome.success) {
      return outcome;
    }

    revalidatePath("/list/roles");
    const missing = outcome.missing > 0
      ? ` ${outcome.missing} sélection(s) n'étaient plus associées.`
      : "";
    return {
      success: true,
      message: `${outcome.removed} association(s) retirée(s).${missing}`,
      removed: outcome.removed,
    };
  } catch (error) {
    console.error("Erreur lors de la dissociation des environnements du rôle:", error);
    return { success: false, error: "Erreur lors de la dissociation des environnements" };
  }
}

/**
 * Recherche les environnements qui ne sont pas encore associés à ce rôle.
 * Réservé à PORTAL_ADMIN. La réponse est limitée aux 50 premiers résultats.
 *
 * @param roleId - Identifiant harproles
 * @param query - Texte recherché dans le nom, la famille ou le scope
 * @returns Les environnements disponibles, ou une erreur sans donnée exploitable
 */
export async function searchEnvironmentsAvailableForRole(roleId: number, query: string) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error, data: [] as RoleEnvironmentRow[] };
  }

  const parsed = z.object({
    roleId: z.number().int().positive("Le rôle est requis"),
    query: z.string().trim().max(64, "La recherche dépasse 64 caractères"),
  }).safeParse({ roleId, query });
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.errors[0]?.message ?? "Recherche invalide",
      data: [] as RoleEnvironmentRow[],
    };
  }

  try {
    const role = await prisma.harproles.findUnique({
      where: { id: parsed.data.roleId },
      select: { id: true },
    });
    if (!role) {
      return { success: false, error: "Rôle introuvable", data: [] as RoleEnvironmentRow[] };
    }

    const needle = parsed.data.query;
    const environments = await prisma.envsharp.findMany({
      where: {
        harproleenv: { none: { roleId: role.id } },
        ...(needle
          ? {
              OR: [
                { env: { contains: needle } },
                { harptypenv: { typenv: { contains: needle } } },
                { harpscope: { code: { contains: needle } } },
                { harpscope: { descr: { contains: needle } } },
              ],
            }
          : {}),
      },
      select: environmentSelect,
      orderBy: { env: "asc" },
      take: AVAILABLE_ENVIRONMENT_PAGE,
    });

    return {
      success: true,
      data: environments.map(toRow),
      capped: environments.length === AVAILABLE_ENVIRONMENT_PAGE,
    };
  } catch (error) {
    console.error("Erreur lors de la recherche des environnements disponibles:", error);
    return { success: false, error: "Erreur lors de la recherche des environnements", data: [] as RoleEnvironmentRow[] };
  }
}
