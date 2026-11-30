/**
 * @jest-environment jsdom
 */
jest.mock("@/actions/issue-launcher-token", () => ({
  issueTargetBoundLauncherToken: jest.fn(),
  issuePortalAdminServerLaunchToken: jest.fn(),
  issueFreeSshLauncherToken: jest.fn(),
  issueLocalToolLauncherToken: jest.fn(),
  issueAvailabilityToken: jest.fn(),
}));

import { getLauncherPortForUser, resolveLauncherPort } from "@/lib/mylaunch";

type HealthSpec = unknown | "fail" | "nouser";

/**
 * Installe un fetch qui répond selon le port sondé.
 *
 * @param byPort - Réponse /health par port. Absent ou "fail" : port muet.
 */
function installHealth(byPort: Record<number, HealthSpec>) {
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const port = Number(new URL(String(input)).port);
    const spec = byPort[port];
    if (spec === undefined || spec === "fail") {
      return { ok: false, json: async () => ({}) } as Response;
    }
    if (spec === "nouser") {
      return { ok: true, json: async () => ({ status: "ok" }) } as Response;
    }
    return { ok: true, json: async () => ({ user: spec }) } as Response;
  }) as jest.Mock;
}

describe("resolveLauncherPort", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("attribue le port 8940 à hitomba", () => {
    expect(getLauncherPortForUser("hitomba")).toBe(8940);
  });

  it("choisit le port décalé quand un autre utilisateur occupe le port préféré", async () => {
    installHealth({
      8940: "autre",
      8941: "hitomba",
    });

    const result = await resolveLauncherPort("hitomba");

    expect(result).toEqual({ port: 8941, health: { user: "hitomba" } });
    expect(sessionStorage.getItem("harp_launcher_port")).toBe("8941");
  });

  it("retourne null si aucun launcher ne correspond au NetID", async () => {
    installHealth({ 8940: "autre", 8765: "bob" });

    const result = await resolveLauncherPort("hitomba");

    expect(result).toBeNull();
    expect(sessionStorage.getItem("harp_launcher_port")).toBeNull();
  });

  it("ignore un port en cache appartenant à un autre utilisateur", async () => {
    sessionStorage.setItem("harp_launcher_port", "8945");
    installHealth({
      8945: "autre",
      8940: "hitomba",
    });

    const result = await resolveLauncherPort("hitomba");

    expect(result).toEqual({ port: 8940, health: { user: "hitomba" } });
    expect(sessionStorage.getItem("harp_launcher_port")).toBe("8940");
  });

  it("refuse un health sans champ user", async () => {
    installHealth({ 8940: "nouser" });

    expect(await resolveLauncherPort("hitomba")).toBeNull();
    expect(sessionStorage.getItem("harp_launcher_port")).toBeNull();
  });

  it("refuse un health.user numérique ou objet", async () => {
    installHealth({ 8940: 8940 });
    expect(await resolveLauncherPort("hitomba")).toBeNull();

    installHealth({ 8940: { name: "hitomba" } });
    expect(await resolveLauncherPort("hitomba")).toBeNull();
    expect(sessionStorage.getItem("harp_launcher_port")).toBeNull();
  });

  it("normalise le domaine Windows et la casse", async () => {
    installHealth({ 8940: "hitomba" });

    const result = await resolveLauncherPort("  DOMAINE\\HITOMba  ");

    expect(result).toEqual({ port: 8940, health: { user: "hitomba" } });
  });

  it("refuse un NetID absent ou vide sans appeler fetch", async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    expect(await resolveLauncherPort(undefined)).toBeNull();
    expect(await resolveLauncherPort(null)).toBeNull();
    expect(await resolveLauncherPort("")).toBeNull();
    expect(await resolveLauncherPort("   ")).toBeNull();
    expect(await resolveLauncherPort("DOMAINE\\")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retourne null si plusieurs launchers correspondent au même NetID", async () => {
    installHealth({
      8940: "hitomba",
      8943: "HITOMba",
    });

    expect(await resolveLauncherPort("hitomba")).toBeNull();
    expect(sessionStorage.getItem("harp_launcher_port")).toBeNull();
  });

  it("autorise l'unique launcher correspondant parmi plusieurs utilisateurs", async () => {
    installHealth({
      8940: "autre",
      8942: "hitomba",
      8765: "bob",
    });

    const result = await resolveLauncherPort("hitomba");

    expect(result).toEqual({ port: 8942, health: { user: "hitomba" } });
    expect(sessionStorage.getItem("harp_launcher_port")).toBe("8942");
  });
});
