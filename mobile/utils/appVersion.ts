import Constants from "expo-constants";
import { DeviceEventEmitter, Platform } from "react-native";

/*
 * Mise à jour obligatoire : l'application envoie sa version à chaque appel (en-têtes X-App-Version
 * et X-App-Platform). L'API répond 426 si cette version est plus ancienne que la version minimale
 * configurée côté serveur ; la pop-up bloquante (components/ForceUpdateGate) s'affiche alors.
 * Pour obliger les utilisateurs à mettre à jour : augmenter « version » dans app.json pour le
 * nouveau build, puis régler MOBILE_MIN_VERSION sur l'API une fois ce build publié sur le store.
 */

export const UPDATE_REQUIRED_EVENT = "dabari_update_required";

/** Version de l'application installée (champ « version » d'app.json au moment du build). */
export const APP_VERSION: string = Constants.expoConfig?.version ?? "0.0.0";

export const APP_PLATFORM: "android" | "ios" | null =
  Platform.OS === "android" || Platform.OS === "ios" ? Platform.OS : null;

/** En-têtes de version ajoutés aux appels de l'API (aucun sur la version web). */
export function getAppVersionHeaders(): Record<string, string> {
  if (!APP_PLATFORM) return {};
  return { "X-App-Version": APP_VERSION, "X-App-Platform": APP_PLATFORM };
}

/** Prévient la pop-up de mise à jour (réponse 426 de l'API). */
export function emitUpdateRequired(): void {
  DeviceEventEmitter.emit(UPDATE_REQUIRED_EVENT);
}
