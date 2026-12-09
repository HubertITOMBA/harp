/**
 * @jest-environment node
 */
import { requirePortalAdmin } from "@/lib/require-portal-admin";
import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import {
  addEnvironmentsToRole,
  removeEnvironmentsFromRole,
  searchEnvironmentsAvailableForRole,
} from "@/actions/role-environments";

jest.mock("@/lib/require-portal-admin", () => ({
  requirePortalAdmin: jest.fn(),
}));

jest.mock("next/cache", () => ({
  revalidatePath: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: {
    harproles: { findUnique: jest.fn() },
    envsharp: { findMany: jest.fn(), delete: jest.fn() },
    harproleenv: { findMany: jest.fn(), createMany: jest.fn(), deleteMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const adminGuard = requirePortalAdmin as jest.MockedFunction<typeof requirePortalAdmin>;
const roleLookup = prisma.harproles.findUnique as jest.Mock;
const environments = prisma.envsharp.findMany as jest.Mock;
const environmentDelete = prisma.envsharp.delete as jest.Mock;
const links = prisma.harproleenv.findMany as jest.Mock;
const createMany = prisma.harproleenv.createMany as jest.Mock;
const deleteMany = prisma.harproleenv.deleteMany as jest.Mock;
const transaction = prisma.$transaction as jest.Mock;
const refresh = revalidatePath as jest.Mock;

describe("association d'environnements à un rôle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
  });

  it("refuse un visiteur non administrateur sans lire le rôle", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Accès refusé" });
    await expect(addEnvironmentsToRole(4, [8])).resolves.toEqual({ success: false, error: "Accès refusé" });
    expect(transaction).not.toHaveBeenCalled();
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse un rôle introuvable sans écrire", async () => {
    roleLookup.mockResolvedValue(null);
    await expect(addEnvironmentsToRole(4, [8])).resolves.toEqual({ success: false, error: "Rôle introuvable" });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse une sélection vide ou un identifiant invalide", async () => {
    await expect(addEnvironmentsToRole(4, [])).resolves.toMatchObject({ success: false });
    await expect(addEnvironmentsToRole(0, [8])).resolves.toMatchObject({ success: false });
    await expect(addEnvironmentsToRole(4, [8, -1])).resolves.toMatchObject({ success: false });
    await expect(addEnvironmentsToRole(4, [1.5])).resolves.toMatchObject({ success: false });
    expect(transaction).not.toHaveBeenCalled();
  });

  it("refuse plus de 100 environnements sans écriture", async () => {
    const ids = Array.from({ length: 101 }, (_, index) => index + 1);
    await expect(addEnvironmentsToRole(4, ids)).resolves.toMatchObject({ success: false });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("refuse toute la sélection si un environnement est introuvable", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }]);
    await expect(addEnvironmentsToRole(4, [8, 9])).resolves.toEqual({
      success: false,
      error: "Un ou plusieurs environnements sont introuvables",
    });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("associe un environnement", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }]);
    links.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 1 });

    const result = await addEnvironmentsToRole(4, [8]);

    expect(result.success).toBe(true);
    expect(createMany).toHaveBeenCalledWith({
      data: [{ roleId: 4, envId: 8 }],
      skipDuplicates: true,
    });
    expect(refresh).toHaveBeenCalledWith("/list/roles");
    expect(environmentDelete).not.toHaveBeenCalled();
  });

  it("associe plusieurs environnements et ignore le doublon transmis", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }, { id: 9 }]);
    links.mockResolvedValue([]);
    createMany.mockResolvedValue({ count: 2 });

    const result = await addEnvironmentsToRole(4, [9, 9, 8]);

    expect(result.success).toBe(true);
    expect(createMany).toHaveBeenCalledWith({
      data: [
        { roleId: 4, envId: 8 },
        { roleId: 4, envId: 9 },
      ],
      skipDuplicates: true,
    });
  });

  it("crée seulement les couples absents", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }, { id: 9 }]);
    links.mockResolvedValue([{ envId: 8 }]);
    createMany.mockResolvedValue({ count: 1 });

    const result = await addEnvironmentsToRole(4, [8, 9]);

    expect(result).toMatchObject({ success: true, added: 1 });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ roleId: 4, envId: 9 }],
      skipDuplicates: true,
    });
  });

  it("n'écrit rien si toute la sélection est déjà associée", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }]);
    links.mockResolvedValue([{ envId: 8 }]);
    await expect(addEnvironmentsToRole(4, [8])).resolves.toEqual({
      success: false,
      error: "Tous les environnements sélectionnés sont déjà associés à ce rôle",
    });
    expect(createMany).not.toHaveBeenCalled();
  });

  it("renvoie une erreur si Prisma échoue et ne confirme pas l'association", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }]);
    links.mockResolvedValue([]);
    createMany.mockRejectedValue(new Error("base indisponible"));
    await expect(addEnvironmentsToRole(4, [8])).resolves.toEqual({
      success: false,
      error: "Erreur lors de l'association des environnements",
    });
  });
});

describe("dissociation d'environnements d'un rôle", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
    transaction.mockImplementation(async (callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma));
  });

  it("refuse un non-administrateur", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Non authentifié" });
    await expect(removeEnvironmentsFromRole(4, [8])).resolves.toEqual({ success: false, error: "Non authentifié" });
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it("retire uniquement les associations du rôle concerné", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }, { id: 9 }]);
    links.mockResolvedValue([{ envId: 8 }, { envId: 9 }]);
    deleteMany.mockResolvedValue({ count: 2 });

    const result = await removeEnvironmentsFromRole(4, [8, 9]);

    expect(result.success).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { roleId: 4, envId: { in: [8, 9] } },
    });
    expect(environmentDelete).not.toHaveBeenCalled();
  });

  it("n'écrit rien si aucun couple sélectionné n'existe", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([{ id: 8 }]);
    links.mockResolvedValue([]);
    await expect(removeEnvironmentsFromRole(4, [8])).resolves.toEqual({
      success: false,
      error: "Aucun des environnements sélectionnés n'est associé à ce rôle",
    });
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe("recherche des environnements disponibles", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    adminGuard.mockResolvedValue({ ok: true });
  });

  it("refuse la recherche à un non-administrateur", async () => {
    adminGuard.mockResolvedValue({ ok: false, error: "Accès refusé" });
    await expect(searchEnvironmentsAvailableForRole(4, "recette")).resolves.toMatchObject({
      success: false,
      data: [],
    });
    expect(environments).not.toHaveBeenCalled();
  });

  it("exclut les environnements déjà associés au rôle", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockResolvedValue([]);
    await searchEnvironmentsAvailableForRole(4, "recette");
    expect(environments).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        harproleenv: { none: { roleId: 4 } },
      }),
      take: 50,
    }));
  });

  it("renvoie une erreur si la recherche Prisma échoue", async () => {
    roleLookup.mockResolvedValue({ id: 4 });
    environments.mockRejectedValue(new Error("base indisponible"));
    await expect(searchEnvironmentsAvailableForRole(4, "recette")).resolves.toEqual({
      success: false,
      error: "Erreur lors de la recherche des environnements",
      data: [],
    });
  });
});
