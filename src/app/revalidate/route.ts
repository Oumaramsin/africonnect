import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";

/*
 * Rafraîchissement à la demande des pages publiques mises en cache (ISR), appelé par l'API après un
 * changement de traiteur ou de plat (backend/src/services/webRevalidation.ts). Les pages concernées
 * sont régénérées à la visite suivante, au lieu d'attendre l'expiration de leur cache.
 *
 * Protégé par le secret partagé WEB_REVALIDATE_SECRET (même valeur côté API) : sans lui, n'importe
 * qui pourrait forcer des régénérations en boucle. Hors de /api, qui est relayé vers l'API.
 */

export const dynamic = "force-dynamic";

const secretMatches = (received: string | null): boolean => {
  const expected = process.env.WEB_REVALIDATE_SECRET?.trim();
  if (!expected || !received) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

export async function POST(request: Request) {
  if (!secretMatches(request.headers.get("x-revalidate-secret"))) {
    return Response.json({ error: "Non autorisé." }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { scope?: unknown } | null;
  if (body?.scope !== "traiteur") {
    return Response.json({ error: "Périmètre inconnu." }, { status: 400 });
  }

  // Liste des traiteurs et toutes les fiches traiteur (régénérées une à une à leur prochaine visite)
  revalidatePath("/traiteur");
  revalidatePath("/traiteur/[traiteurId]", "page");
  return Response.json({ revalidated: true });
}
