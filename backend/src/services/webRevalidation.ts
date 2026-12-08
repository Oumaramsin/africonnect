/*
 * Rafraîchissement des pages publiques du site web après un changement de traiteur ou de plat.
 *
 * Les pages /traiteur et /traiteur/<id> du site sont mises en cache (ISR) pour être rapides. Sans
 * ce signal, un nouveau traiteur, un plat ajouté ou un traiteur suspendu n'apparaissaient qu'après
 * l'expiration du cache, et seulement à la visite suivante. L'API prévient donc le site, qui
 * régénère ces pages à la prochaine visite (route POST /revalidate du site, protégée par un secret).
 *
 * Réglages : WEB_REVALIDATE_SECRET (identique côté API et côté site) et, si besoin,
 * WEB_REVALIDATE_URL (par défaut FRONTEND_URL + "/revalidate"). Sans secret, rien n'est envoyé.
 * L'envoi part en arrière-plan : il ne retarde ni ne fait échouer la requête de l'utilisateur.
 */

const REVALIDATE_TIMEOUT_MS = 5000;

let warnedMissingConfig = false;

const getRevalidateUrl = (): string | null => {
  const explicit = process.env.WEB_REVALIDATE_URL?.trim();
  if (explicit) return explicit;
  const frontend = process.env.FRONTEND_URL?.trim().replace(/\/+$/, "");
  return frontend ? `${frontend}/revalidate` : null;
};

/** Demande au site de régénérer la liste des traiteurs et les fiches traiteur. */
export const refreshPublicTraiteurPages = (): void => {
  const secret = process.env.WEB_REVALIDATE_SECRET?.trim();
  const url = getRevalidateUrl();
  if (!secret || !url) {
    if (!warnedMissingConfig) {
      warnedMissingConfig = true;
      console.warn(
        "[site web] WEB_REVALIDATE_SECRET ou FRONTEND_URL absent : les pages traiteurs du site se mettront à jour à l'expiration de leur cache.",
      );
    }
    return;
  }

  void fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-revalidate-secret": secret },
    body: JSON.stringify({ scope: "traiteur" }),
    signal: AbortSignal.timeout(REVALIDATE_TIMEOUT_MS),
  })
    .then((res) => {
      if (!res.ok) console.warn(`[site web] rafraîchissement des pages traiteurs refusé (${res.status})`);
    })
    .catch((err) => console.warn("[site web] rafraîchissement des pages traiteurs impossible:", String(err)));
};
