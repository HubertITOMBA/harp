"use server"

import { db } from "@/lib/db";
import { requirePortalAdmin } from "@/lib/require-portal-admin";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addUsersToRole } from "@/actions/user-roles";
import { PORTAL_ADMIN_CONFIRM_REQUIRED, PORTAL_ADMIN_ROLE } from "@/lib/portal-admin-membership";

const CreateUserRolesSchema = z.object({
  netid: z.string().min(1, "Le NetID est requis").max(32),
  role: z.string().min(1, "Le rôle est requis").max(32),
});

/**
 * Crée une attribution de rôle HARP à un utilisateur.
 * Réservé à PORTAL_ADMIN, rôles lus en base, avant toute lecture ou écriture.
 *
 * @param formData - NetID et rôle à attribuer
 * @returns success, ou error sans modification de harpuseroles
 */
export async function createUserRoles(formData: FormData) {
  const admin = await requirePortalAdmin();
  if (!admin.ok) {
    return { success: false, error: admin.error };
  }

  try {
    const rawData = {
      netid: formData.get("netid") as string,
      role: formData.get("role") as string,
    };

    const validatedData = CreateUserRolesSchema.parse(rawData);

    if (validatedData.role === PORTAL_ADMIN_ROLE && formData.get("confirmPortalAdmin") !== "oui") {
      return { success: false, error: PORTAL_ADMIN_CONFIRM_REQUIRED };
    }

    // Vérifier que l'utilisateur existe dans la table User
    const user = await db.user.findUnique({
      where: { netid: validatedData.netid },
      select: { id: true }
    });

    if (!user) {
      return { success: false, error: "Utilisateur non trouvé" };
    }

    // Vérifier que le rôle existe dans harproles
    const harprole = await db.harproles.findFirst({
      where: { role: validatedData.role },
      select: { id: true }
    });

    if (!harprole) {
      return { success: false, error: "Rôle non trouvé" };
    }

    // Vérifier si l'attribution existe déjà
    const existingUserRole = await db.harpuseroles.findFirst({
      where: {
        userId: user.id,
        roleId: harprole.id,
      },
    });

    if (existingUserRole) {
      return { success: false, error: "Cette attribution de rôle existe déjà" };
    }

    if (validatedData.role === PORTAL_ADMIN_ROLE) {
      const granted = await addUsersToRole(harprole.id, [user.id], true);
      if (!granted.success) {
        return { success: false, error: granted.error };
      }
      return {
        success: true,
        message: `Le rôle ${validatedData.role} a été attribué à ${validatedData.netid} avec succès`,
        netid: validatedData.netid,
        role: validatedData.role,
      };
    }

    const newUserRole = await db.harpuseroles.create({
      data: {
        userId: user.id,
        roleId: harprole.id,
      },
    });

    return { 
      success: true, 
      message: `Le rôle ${validatedData.role} a été attribué à ${validatedData.netid} avec succès`,
      netid: validatedData.netid,
      role: validatedData.role
    };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.errors[0].message 
      };
    }
    console.error("Erreur lors de la création de l'attribution de rôle:", error);
    return { 
      success: false, 
      error: "Erreur lors de la création de l'attribution de rôle" 
    };
  } finally {
    revalidatePath("/list/useroles");
  }
}

