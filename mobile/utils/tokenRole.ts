/**
 * Rôle indiqué dans le jeton de session (lecture locale, sans vérification de signature).
 * Simple indice pour anticiper des chargements : l'API reste seule juge des droits (le rôle est
 * relu en base à chaque requête et peut avoir changé depuis l'émission du jeton).
 */
export function readTokenRole(token: string | null | undefined): string | null {
  try {
    const payload = token?.split(".")[1];
    if (!payload) return null;
    const json = decodeURIComponent(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/"))
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join(""),
    );
    const role = JSON.parse(json)?.role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}
