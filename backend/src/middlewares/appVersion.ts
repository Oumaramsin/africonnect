import type { NextFunction, Request, Response } from "express";

/*
 * Mise à jour obligatoire de l'application mobile.
 *
 * L'application envoie sa version (en-têtes X-App-Version et X-App-Platform) à chaque appel. Si elle
 * est plus ancienne que la version minimale configurée, l'API répond 426 (Upgrade Required) et
 * l'application affiche une pop-up bloquante qui renvoie vers le store. La route publique
 * GET /api/app/version permet aussi à l'application de vérifier sa version dès l'ouverture.
 *
 * Réglages (variables d'environnement, aucune obligation tant que rien n'est défini) :
 * - MOBILE_MIN_VERSION : version minimale commune (ex. « 1.0.1 ») ;
 * - MOBILE_MIN_VERSION_ANDROID / MOBILE_MIN_VERSION_IOS : version minimale propre à une plateforme ;
 * - MOBILE_STORE_URL_ANDROID / MOBILE_STORE_URL_IOS : lien vers la fiche du store.
 *
 * Le site web et les appels sans ces en-têtes ne sont jamais concernés.
 */

type MobilePlatform = "android" | "ios";

const VERSION_PATTERN = /^\d{1,4}(\.\d{1,4}){0,3}$/;
const DEFAULT_ANDROID_STORE_URL = "https://play.google.com/store/apps/details?id=com.dabari.app";

export const UPDATE_REQUIRED_MESSAGE =
  "Une nouvelle version de Dabari est disponible. Mettez à jour l'application pour continuer.";

const parsePlatform = (value: unknown): MobilePlatform | null =>
  value === "android" || value === "ios" ? value : null;

const parseVersion = (value: unknown): number[] | null => {
  if (typeof value !== "string" || !VERSION_PATTERN.test(value.trim())) return null;
  return value.trim().split(".").map(Number);
};

/** Négatif si a < b, 0 si égales, positif si a > b (« 1.2 » vaut « 1.2.0 »). */
export const compareVersions = (a: number[], b: number[]): number => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

/** Version minimale de la plateforme (variable propre, sinon commune), ou null si aucune. */
const getMinVersion = (platform: MobilePlatform): string | null => {
  const specific = process.env[`MOBILE_MIN_VERSION_${platform.toUpperCase()}`]?.trim();
  const common = process.env.MOBILE_MIN_VERSION?.trim();
  const value = specific || common || "";
  if (!value) return null;
  if (!parseVersion(value)) {
    console.warn(`[version mobile] version minimale invalide ignorée : « ${value} »`);
    return null;
  }
  return value;
};

const getStoreUrl = (platform: MobilePlatform): string | null => {
  const configured = process.env[`MOBILE_STORE_URL_${platform.toUpperCase()}`]?.trim();
  if (configured && /^https:\/\//.test(configured)) return configured;
  return platform === "android" ? DEFAULT_ANDROID_STORE_URL : null;
};

const isOutdated = (platform: MobilePlatform, version: number[]): boolean => {
  const min = getMinVersion(platform);
  return min !== null && compareVersions(version, parseVersion(min)!) < 0;
};

/** GET /api/app/version?platform=android&version=1.0.0 : version minimale et lien du store. */
export const getAppVersionInfo = (req: Request, res: Response) => {
  const platform = parsePlatform(req.query.platform);
  if (!platform) {
    return res.status(400).json({ error: "Plateforme inconnue (android ou ios attendu)." });
  }
  const version = parseVersion(req.query.version);
  res.set("Cache-Control", "no-store");
  return res.json({
    minVersion: getMinVersion(platform),
    storeUrl: getStoreUrl(platform),
    updateRequired: version ? isOutdated(platform, version) : false,
  });
};

/** Refuse (426) les appels d'une version de l'application plus ancienne que la version minimale. */
export const enforceAppVersion = (req: Request, res: Response, next: NextFunction) => {
  const platform = parsePlatform(req.get("X-App-Platform"));
  const version = parseVersion(req.get("X-App-Version"));
  if (!platform || !version || !isOutdated(platform, version)) return next();

  return res.status(426).json({
    error: UPDATE_REQUIRED_MESSAGE,
    code: "APP_UPDATE_REQUIRED",
    minVersion: getMinVersion(platform),
    storeUrl: getStoreUrl(platform),
  });
};
