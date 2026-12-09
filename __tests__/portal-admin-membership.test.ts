import {
  effectivePortalAdminIds,
  planPortalAdminLinkRemoval,
  PORTAL_ADMIN_LAST_ADMIN,
  PORTAL_ADMIN_SELF_REVOCATION,
} from "@/lib/portal-admin-membership";

describe("administrateurs effectifs", () => {
  it("réunit User.role et harpuseroles", () => {
    expect(effectivePortalAdminIds({
      enumAdminIds: [1],
      links: [{ userId: 2, roleId: 9 }, { userId: 1, roleId: 9 }],
    })).toEqual([1, 2]);
  });
});

describe("plan de retrait PORTAL_ADMIN", () => {
  const links = [
    { userId: 7, roleId: 1 },
    { userId: 8, roleId: 1 },
  ];

  it("refuse l'auto-révocation sans proposer de retrait partiel", () => {
    expect(planPortalAdminLinkRemoval({
      operatorId: 7,
      requestedUserIds: [7, 8],
      links,
      roleIdsInScope: [1],
      enumAdminIds: [],
    })).toEqual({ ok: false, error: PORTAL_ADMIN_SELF_REVOCATION });
  });

  it("autorise le retrait d'un autre administrateur", () => {
    expect(planPortalAdminLinkRemoval({
      operatorId: 7,
      requestedUserIds: [8],
      links,
      roleIdsInScope: [1],
      enumAdminIds: [],
    })).toEqual({ ok: true, userIds: [8] });
  });

  it("refuse un plan qui ne laisserait aucun administrateur effectif", () => {
    expect(planPortalAdminLinkRemoval({
      operatorId: 1,
      requestedUserIds: [8],
      links: [{ userId: 8, roleId: 1 }],
      roleIdsInScope: [1],
      enumAdminIds: [],
    })).toEqual({ ok: false, error: PORTAL_ADMIN_LAST_ADMIN });
  });

  it("conserve un administrateur historique User.role", () => {
    expect(planPortalAdminLinkRemoval({
      operatorId: 7,
      requestedUserIds: [8],
      links: [{ userId: 8, roleId: 1 }],
      roleIdsInScope: [1],
      enumAdminIds: [7],
    })).toEqual({ ok: true, userIds: [8] });
  });
});
