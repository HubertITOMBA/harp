/**
 * @jest-environment node
 */
import { requirePortalAdmin } from "@/lib/require-portal-admin";
import prisma from "@/lib/prisma";
import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import {
  addUserRoles,
  addUsersToRole,
  removeUserRole,
  removeUsersFromRole,
  searchUsersAvailableForRole,
} from "@/actions/user-roles";

jest.mock("@/lib/require-portal-admin", () => ({
  requirePortalAdmin: jest.fn(),
}));

jest.mock("@/auth", () => ({
  auth: jest.fn(),
}));

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: {
    harproles: { findUnique: jest.fn(), findMany: jest.fn(), findFirst: jest.fn() },
    user: { findUnique: jest.fn(), findMany: jest.fn(), delete: jest.fn() },
    harpuseroles: { findMany: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  },
}));

const adminGuard = requirePortalAdmin as jest.MockedFunction<typeof requirePortalAdmin>;
const roleLookup = prisma.harproles.findUnique as jest.Mock;
const userLookup = prisma.user.findMany as jest.Mock;
const links = prisma.harpuseroles.findMany as jest.Mock;
const createMany = prisma.harpuseroles.createMany as jest.Mock;
const deleteMany = prisma.harpuseroles.deleteMany as jest.Mock;
const transaction = prisma.$transaction as jest.Mock;
const refresh = revalidatePath as jest.Mock;
const session = auth as jest.Mock;
const queryRaw = prisma.$queryRaw as jest.Mock;
const portalRoles = prisma.harproles.findMany as jest.Mock;

function sqlText(call: unknown[]): string {
  const query = call[0] as { strings?: string[] } | readonly string[];
  if (Array.isArray(query)) {
    return query.join(" ");
  }
  if (query && "strings" in query) {
    return (query.strings ?? []).join(" ");
  }
  return "";
}

describe("association multiple d'utilisateurs à un rôle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
  });

  it("refuse un visiteur non administrateur sans lire le rôle", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Accès refusé" });
    await expect(addUsersToRole(4, [8])).resolves.toEqual({ success: false, error: "Accès refusé" });
    expect(transaction).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse une sélection vide", async () => {
    await expect(addUsersToRole(4, [])).resolves.toMatchObject({ success: false });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuse un identifiant invalide", async () => {
    await expect(addUsersToRole(0, [8])).resolves.toMatchObject({ success: false });
    await expect(addUsersToRole(4, [8, -1])).resolves.toMatchObject({ success: false });
    await expect(addUsersToRole(4, [1.5])).resolves.toMatchObject({ success: false });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuse plus de 100 utilisateurs", async () => {
    const ids = Array.from({ length: 101 }, (_, index) => index + 1);
    await expect(addUsersToRole(4, ids)).resolves.toMatchObject({ success: false });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse un rôle introuvable sans écrire", async () => {
    roleLookup.mockResolvedValue(null);
    await expect(addUsersToRole(4, [8])).resolves.toEqual({ success: false, error: "Rôle introuvable" });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse si un utilisateur de la sélection n'existe pas", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }]);
    await expect(addUsersToRole(4, [8, 9])).resolves.toEqual({
      success: false,
      error: "Un ou plusieurs utilisateurs sont introuvables",
    });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse une sélection déjà entièrement associée", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }, { id: 9, netid: "b" }]);
    links.mockResolvedValue([{ userId: 8 }, { userId: 9 }]);
    await expect(addUsersToRole(4, [8, 9])).resolves.toEqual({
      success: false,
      error: "Tous les utilisateurs sélectionnés sont déjà associés à ce rôle",
    });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("crée seulement les couples absents et ignore le doublon transmis", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }, { id: 9, netid: "b" }]);
    links.mockResolvedValue([{ userId: 8 }]);
    createMany.mockResolvedValue({ count: 1 });

    const result = await addUsersToRole(4, [9, 9, 8]);

    expect(result.success).toBe(true);
    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: 9, roleId: 4 }],
      skipDuplicates: true,
    });
    expect(refresh).toHaveBeenCalledWith("/list/roles");
    expect(refresh).toHaveBeenCalledWith("/list/users/b");
    expect(refresh).not.toHaveBeenCalledWith("/list/users/a");
  });
});

describe("dissociation multiple d'utilisateurs d'un rôle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
  });

  it("refuse un non-administrateur", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Non authentifié" });
    await expect(removeUsersFromRole(4, [8])).resolves.toEqual({ success: false, error: "Non authentifié" });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("ne verrouille pas un rôle ordinaire", async () => {
    roleLookup.mockResolvedValue({ id: 4, role: "TMA_LOCAL" });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }]);
    links.mockResolvedValue([{ userId: 8 }]);
    deleteMany.mockResolvedValue({ count: 1 });
    await removeUsersFromRole(4, [8]);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("retire uniquement les couples sélectionnés", async () => {
    roleLookup.mockResolvedValue({ id: 4, role: "TMA_LOCAL" });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }, { id: 9, netid: "b" }]);
    links.mockResolvedValue([{ userId: 8 }, { userId: 9 }]);
    deleteMany.mockResolvedValue({ count: 2 });

    const result = await removeUsersFromRole(4, [8, 9]);

    expect(result.success).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { roleId: 4, userId: { in: [8, 9] } },
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it("n'écrit rien si aucun couple sélectionné n'existe", async () => {
    roleLookup.mockResolvedValue({ id: 4, role: "TMA_LOCAL" });
    userLookup.mockResolvedValue([{ id: 8, netid: "a" }]);
    links.mockResolvedValue([]);
    await expect(removeUsersFromRole(4, [8])).resolves.toEqual({
      success: false,
      error: "Aucun des utilisateurs sélectionnés n'est associé à ce rôle",
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe("protections PORTAL_ADMIN", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
    session.mockResolvedValue({ user: { id: "7" } });
    queryRaw.mockResolvedValue([]);
    portalRoles.mockResolvedValue([{ id: 1 }]);
    roleLookup.mockResolvedValue({ id: 1, role: "PORTAL_ADMIN" });
    (prisma.harproles.findFirst as jest.Mock).mockResolvedValue({ id: 1 });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 8 });
    userLookup.mockImplementation(async (args: { where?: { role?: string; id?: { in?: number[] } } }) => {
      if (args?.where?.role === "PORTAL_ADMIN") {
        return [];
      }
      return (args?.where?.id?.in ?? []).map((id) => ({ id, netid: `u${id}` }));
    });
  });

  it("refuse l'attribution multiple sans confirmation et sans écriture", async () => {
    await expect(addUsersToRole(1, [8])).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("confirmation"),
    });
    expect(createMany).not.toHaveBeenCalled();
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("refuse l'attribution unitaire de PORTAL_ADMIN à un non-administrateur", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Accès refusé" });
    await expect(addUserRoles("autre", ["PORTAL_ADMIN"], true)).resolves.toEqual({
      success: false,
      error: "Accès refusé",
    });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("attribue PORTAL_ADMIN après confirmation, verrou puis écriture", async () => {
    links.mockResolvedValue([{ userId: 7, roleId: 1 }]);
    createMany.mockResolvedValue({ count: 1 });
    const result = await addUsersToRole(1, [8], true);
    expect(result.success).toBe(true);
    expect(sqlText(queryRaw.mock.calls[0])).toContain("FOR UPDATE");
    expect(sqlText(queryRaw.mock.calls[0])).toContain("harproles");
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(createMany.mock.invocationCallOrder[0]);
    expect(createMany).toHaveBeenCalledWith({
      data: [{ userId: 8, roleId: 1 }],
      skipDuplicates: true,
    });
  });

  it("refuse l'opération si le verrou montre que l'opérateur n'est plus administrateur", async () => {
    links.mockResolvedValue([{ userId: 8, roleId: 1 }]);
    await expect(removeUsersFromRole(1, [8])).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("ne sont plus effectifs"),
    });
    expect(queryRaw).toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("refuse l'auto-révocation et ne retire pas le reste de la sélection", async () => {
    links.mockResolvedValue([{ userId: 7, roleId: 1 }, { userId: 8, roleId: 1 }]);
    await expect(removeUsersFromRole(1, [7, 8])).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("propre rôle"),
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("retire un autre administrateur après le verrou", async () => {
    links.mockResolvedValue([{ userId: 7, roleId: 1 }, { userId: 8, roleId: 1 }]);
    deleteMany.mockResolvedValue({ count: 1 });
    const result = await removeUsersFromRole(1, [8]);
    expect(result.success).toBe(true);
    expect(queryRaw.mock.invocationCallOrder[0]).toBeLessThan(deleteMany.mock.invocationCallOrder[0]);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { roleId: 1, userId: { in: [8] } },
    });
  });

  it("refuse le retrait unitaire de son propre rôle", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 7 });
    links.mockResolvedValue([{ userId: 7, roleId: 1 }, { userId: 8, roleId: 1 }]);
    await expect(removeUserRole("moi", "PORTAL_ADMIN")).resolves.toMatchObject({
      success: false,
      error: expect.stringContaining("propre rôle"),
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe("recherche des utilisateurs disponibles", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
  });

  it("refuse la recherche à un non-administrateur", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Accès refusé" });
    await expect(searchUsersAvailableForRole(4, "dupont")).resolves.toMatchObject({ success: false, data: [] });
    expect(userLookup).not.toHaveBeenCalled();
  });

  it("exclut les utilisateurs déjà associés au rôle", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    userLookup.mockResolvedValue([]);
    await searchUsersAvailableForRole(4, "dupont");
    expect(userLookup).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        harpuseroles: { none: { roleId: 4 } },
      }),
      take: 50,
    }));
  });
});
